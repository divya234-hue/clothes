-- Staff ki rok: staff sirf bill banaye aur stock dekhe ya jode. Baaki sab sirf malik.
-- 003_maal_scan.sql ke baad, Supabase > SQL Editor mein poora paste karke ek baar Run karein. Purana data waisa hi rehta hai.
-- Functions ke naam, parameters aur grants wahi hain. Rok ke alawa hisaab ki har line pehle jaisi hai.

-- Stock kisne badla: naam do logon ka ek ho sakta hai, isliye login ki id bhi. Purani lines mein khaali rahegi.
-- default ki wajah se receive_new, save_product aur bill bhi ise khud bharte hain.
alter table public.stock_moves add column if not exists staff_id uuid;
alter table public.stock_moves alter column staff_id set default auth.uid();

create or replace function public._need_malik() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not is_malik() then raise exception 'Ye sirf malik kar sakte hain.'; end if;
end $$;

-- ---------- Sirf malik ----------
-- cancel_cash_entry, get_closes, get_report, get_backup, get_staff, set_staff, save_shop aur archive_product pehle se _need_malik se bandh hain.
create or replace function public.get_bills(p_search text, p_before bigint) returns json language plpgsql stable security definer set search_path = public as $$
declare s text := btrim(coalesce(p_search,''));
begin
  perform _me(); perform _need_malik();
  return (select coalesce(json_agg(x),'[]') from (
    select b.id, b.created_at, b.customer, b.phone, b.total, b.pay, b.staff_name,
      (select sum(qty) from bill_items where bill_id = b.id) pieces,
      (select sum(returned) from bill_items where bill_id = b.id) returned
    from bills b where (p_before is null or b.id < p_before)
      and (s = '' or b.id::text = ltrim(s,'#') or (length(s) >= 4 and strpos(b.phone,s) > 0) or strpos(lower(b.customer),lower(s)) > 0)
    order by b.id desc limit 50) x);
end $$;

create or replace function public.make_return(p_uid uuid, p_bill bigint, p_items jsonb, p_pay text, p_payable numeric)
returns json language plpgsql security definer set search_path = public as $$
declare me profiles; b bills; old returns; r record; it bill_items; cum numeric; prev numeric; v numeric; rid bigint; nb bigint;
  val numeric := 0; back numeric := 0; cred numeric := 0; lst numeric := 0; nitems jsonb := '[]'; nsub numeric; pay numeric;
begin
  me := _me(); perform _need_malik();
  perform pg_advisory_xact_lock(hashtextextended(p_uid::text,0));
  select * into old from returns where uid = p_uid;
  if old.id is not null then return json_build_object('return_id',old.id,'new_bill_id',old.new_bill_id); end if;
  select * into b from bills where id = p_bill for update;
  if b.id is null then raise exception 'Ye bill nahi mila.'; end if;
  if coalesce(jsonb_array_length(p_items),0) = 0 then raise exception 'Kya wapas aaya, chuniye.'; end if;
  perform 1 from variants where id in (
    select i.variant_id from bill_items i where i.bill_id = p_bill
    union select (x->>'to_variant')::bigint from jsonb_array_elements(p_items) x where x->>'to_variant' is not null) order by id for update;
  select coalesce(sum(price*returned),0) into cum from bill_items where bill_id = p_bill;
  select coalesce(sum(value),0) into prev from returns where bill_id = p_bill;
  insert into returns(uid,bill_id,value,refund,pay,staff_id,staff_name) values (p_uid,p_bill,0,0,p_pay,me.id,me.name) returning id into rid;
  for r in select (x->>'item_id')::bigint iid, (x->>'qty')::int n, (x->>'to_variant')::bigint tov from jsonb_array_elements(p_items) with ordinality t(x,o) order by o loop
    select * into it from bill_items where id = r.iid and bill_id = p_bill;
    if it.id is null or r.n is null or r.n <= 0 then raise exception 'Wapsi ka item galat hai.'; end if;
    if it.returned + r.n > it.qty then raise exception '% % pehle hi wapas ho chuka hai.', it.name, it.size; end if;
    cum := cum + it.price * r.n;
    v := round(cum * b.total / b.subtotal, 2) - prev; prev := prev + v; val := val + v;
    update bill_items set returned = returned + r.n where id = it.id;
    update variants set qty = qty + r.n where id = it.variant_id;
    insert into stock_moves(variant_id,delta,reason,staff_name) values (it.variant_id,r.n,'Wapsi, bill #'||p_bill,me.name);
    insert into return_items(return_id,item_id,qty,value) values (rid,it.id,r.n,v);
    if r.tov is null then back := back + v;
    else cred := cred + v; lst := lst + it.price * r.n; nitems := nitems || jsonb_build_object('variant_id',r.tov,'qty',r.n); end if;
  end loop;
  pay := -back;
  if jsonb_array_length(nitems) > 0 then
    select sum(va.price * (x->>'qty')::int) into nsub from jsonb_array_elements(nitems) x join variants va on va.id = (x->>'variant_id')::bigint;
    -- Purane bill ka discount naye par bhi, taaki same daam ke size badlav par kuch dena na pade.
    nb := _bill(me,gen_random_uuid(),nitems,least(lst-cred,nsub),cred,p_pay,b.customer,b.phone);
    pay := pay + (select total from bills where id = nb) - cred;
  end if;
  if pay <> p_payable then raise exception 'Hisaab badal gaya hai. Bill dobara kholkar dekhiye.'; end if;
  update returns set value = val, refund = back, new_bill_id = nb where id = rid;
  return json_build_object('return_id',rid,'new_bill_id',nb);
end $$;

create or replace function public.get_moves(p_variant bigint) returns json language plpgsql stable security definer set search_path = public as $$
begin
  perform _me(); perform _need_malik();
  return (select coalesce(json_agg(x),'[]') from (select id,delta,reason,staff_name,created_at from stock_moves where variant_id = p_variant order by id desc limit 50) x);
end $$;

create or replace function public.add_cash_entry(p_uid uuid, p_kind text, p_category text, p_note text, p_amount numeric, p_pay text) returns bigint
language plpgsql security definer set search_path = public as $$
declare me profiles; eid bigint; amt numeric := round(p_amount,2);
begin
  me := _me(); perform _need_malik();
  if p_kind is null or p_kind not in ('kharcha','nikala','dala') then raise exception 'Entry ka prakaar galat hai.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_uid::text,0));
  select id into eid from cash_entries where uid = p_uid;
  if eid is not null then return eid; end if; -- pehli baar mein hi save ho chuka tha
  -- 'NaN' har number se bada mana jata hai, isliye upar ki seema use bhi rokti hai.
  if amt is null or amt <= 0 or amt > 99999999 then raise exception 'Rakam 0 se zyada aur sahi likhiye.'; end if;
  if p_kind = 'kharcha' and (p_pay is null or p_pay not in ('CASH','UPI')) then raise exception 'Cash ya UPI chuniye.'; end if;
  insert into cash_entries(uid,kind,category,note,amount,pay,staff_id,staff_name)
  values (p_uid, p_kind, case when p_kind = 'kharcha' then coalesce(nullif(left(btrim(p_category),40),''),'Doosra') else '' end,
    left(btrim(coalesce(p_note,'')),120), amt, case when p_kind = 'kharcha' then p_pay else 'CASH' end, me.id, me.name) returning id into eid;
  return eid;
end $$;

create or replace function public.get_cash_entries() returns json language plpgsql stable security definer set search_path = public as $$
begin
  perform _me(); perform _need_malik();
  return (select coalesce(json_agg(x),'[]') from (select id,kind,category,note,amount,pay,staff_name,created_at,cancelled
    from cash_entries where close_id is null order by id desc) x);
end $$;

create or replace function public.close_day(p_uid uuid, p_counted numeric, p_opening numeric, p_note text) returns json
language plpgsql security definer set search_path = public as $$
declare me profiles; c day_closes; opn numeric; cnt numeric := round(p_counted,2); pehla boolean; aaj timestamptz; cash numeric;
begin
  me := _me(); perform _need_malik();
  perform pg_advisory_xact_lock(4202); -- do phone ek saath din band na karein
  select * into c from day_closes where uid = p_uid;
  if c.id is null then
    if cnt is null or cnt < 0 or cnt > 99999999 then raise exception 'Cash ki ginti sahi likhiye.'; end if;
    select counted into opn from day_closes order by id desc limit 1;
    pehla := not found;
    if pehla then
      opn := round(p_opening,2);
      if opn is null or opn < 0 or opn > 99999999 then raise exception 'Galle mein pehle se kitna cash tha, sahi likhiye.'; end if;
    end if;
    aaj := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
    insert into day_closes(uid,opening,expected,counted,diff,note,staff_id,staff_name)
    values (p_uid,opn,0,cnt,0,left(btrim(coalesce(p_note,'')),160),me.id,me.name) returning * into c;
    -- Nishaan lagana aur jodna ek hi statement mein: jo bill abhi ban raha hai wo ya to dono mein aata hai, ya agle close mein.
    with b as (update bills set close_id = c.id where close_id is null returning pay, total-credit amt, created_at),
      r as (update returns set close_id = c.id where close_id is null returning pay, -refund amt, created_at),
      e as (update cash_entries set close_id = c.id where close_id is null
        returning pay, case when cancelled then 0 when kind = 'dala' then amount else -amount end amt, created_at)
    select coalesce(sum(amt),0) into cash from (select * from b union all select * from r union all select * from e) x
      where pay = 'CASH' and (not pehla or created_at >= aaj);
    update day_closes set expected = opn + cash, diff = cnt - (opn + cash) where id = c.id returning * into c;
  end if;
  return json_build_object('saved',true,'id',c.id,'opening',c.opening,'expected',c.expected,'counted',c.counted,'diff',c.diff);
end $$;

-- ---------- Staff ke liye thoda khula ----------
-- Staff sirf apna banaya aur aaj ka bill dekhe (print aur WhatsApp ke liye). Bill hai hi nahi, ye bhi use alag se nahi batate.
create or replace function public.get_bill(p_id bigint) returns json language plpgsql stable security definer set search_path = public as $$
begin
  perform _me();
  if not is_malik() and not exists (select 1 from bills where id = p_id and staff_id = auth.uid()
      and (created_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date) then
    perform _need_malik();
  end if;
  return (select json_build_object('id',b.id,'created_at',b.created_at,'customer',b.customer,'phone',b.phone,'subtotal',b.subtotal,
      'discount',b.discount,'total',b.total,'credit',b.credit,'pay',b.pay,'staff_name',b.staff_name,
      'returned_value',(select coalesce(sum(value),0) from returns where bill_id = b.id),
      'from_bill',(select bill_id from returns where new_bill_id = b.id),
      'items',(select json_agg(json_build_object('id',i.id,'variant_id',i.variant_id,'product_id',v.product_id,'name',i.name,'size',i.size,'colour',i.colour,
          'qty',i.qty,'price',i.price,'returned',i.returned) order by i.id) from bill_items i join variants v on v.id = i.variant_id where i.bill_id = b.id),
      'returns',(select coalesce(json_agg(json_build_object('id',r.id,'created_at',r.created_at,'value',r.value,'refund',r.refund,'new_bill_id',r.new_bill_id,'pay',r.pay) order by r.id),'[]') from returns r where r.bill_id = b.id))
    from bills b where b.id = p_id);
end $$;

-- Staff sirf naya item banaye.
create or replace function public.save_product(p_id bigint, p_name text, p_category text, p_variants jsonb, p_uid uuid default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare me profiles; m boolean; pid bigint := p_id; r jsonb; vid bigint; code text; n int; keep bigint[] := '{}';
begin
  me := _me(); m := is_malik();
  if p_id is not null then perform _need_malik(); end if;
  if jsonb_array_length(p_variants) = 0 then raise exception 'Kam se kam ek size daaliye.'; end if;
  if pid is null and p_uid is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_uid::text,0));
    select id into pid from products where uid = p_uid;
    if pid is not null then return pid; end if; -- pehli baar mein hi save ho chuka tha
  end if;
  if pid is null then
    insert into products(name, category, uid) values (btrim(p_name), btrim(coalesce(p_category,'')), p_uid) returning id into pid;
  else
    update products set name = btrim(p_name), category = btrim(coalesce(p_category,'')) where id = pid and active;
    if not found then raise exception 'Ye item ab list mein nahi hai.'; end if;
  end if;
  select coalesce(array_agg((x->>'id')::bigint),'{}') into keep from jsonb_array_elements(p_variants) x where x->>'id' is not null;
  if exists (select 1 from variants where product_id = pid and active and qty > 0 and not id = any(keep)) then
    raise exception 'Jis size ka stock bacha hai use hata nahi sakte. Pehle stock 0 kijiye.';
  end if;
  update variants set active = false where product_id = pid and active and not id = any(keep);
  for r in select * from jsonb_array_elements(p_variants) loop
    vid := (r->>'id')::bigint; code := nullif(btrim(coalesce(r->>'barcode','')),'');
    if vid is null then
      n := coalesce((r->>'qty')::int, 0);
      while code is null loop
        code := nextval('barcode_seq')::text;
        if exists (select 1 from variants where barcode = code) then code := null; end if;
      end loop;
      insert into variants(product_id,size,colour,barcode,price,qty)
      values (pid, btrim(coalesce(r->>'size','')), btrim(coalesce(r->>'colour','')), code, (r->>'price')::numeric, n) returning id into vid;
      if n > 0 then insert into stock_moves(variant_id,delta,reason,staff_name) values (vid,n,'Naya maal',me.name); end if;
    else
      update variants set size = btrim(coalesce(r->>'size','')), colour = btrim(coalesce(r->>'colour','')),
        barcode = coalesce(code, barcode), price = (r->>'price')::numeric where id = vid and product_id = pid and active;
      if not found then raise exception 'Ye size ab list mein nahi hai. List refresh kijiye.'; end if;
    end if;
    if m and r->>'cost' is not null then
      insert into costs values (vid,(r->>'cost')::numeric) on conflict (variant_id) do update set cost = excluded.cost;
      -- Jo bik chuka par daam nahi pata tha, uska munafa ab sahi ho jaye.
      insert into bill_item_costs select i.id,(r->>'cost')::numeric from bill_items i where i.variant_id = vid on conflict do nothing;
    end if;
  end loop;
  return pid;
exception
  when unique_violation then
    if sqlerrm like '%variants_barcode%' then raise exception 'Ye barcode kisi aur kapde par pehle se hai.';
    else raise exception 'Ek hi size aur colour do baar likha hai.'; end if;
  when check_violation then raise exception 'Naam, daam (0 se zyada) aur stock theek se bhariye.';
end $$;

-- Staff stock badhaye. Ghataye sirf utna jitna isi kapde mein aaj khud joda, taaki galat scan hat sake.
create or replace function public.adjust_stock(p_uid uuid, p_variant bigint, p_delta int, p_reason text) returns int
language plpgsql security definer set search_path = public as $$
declare me profiles; q int; apna bigint;
begin
  me := _me();
  perform pg_advisory_xact_lock(hashtextextended(p_uid::text,0));
  select qty into q from variants where id = p_variant and active for update;
  if q is null then raise exception 'Ye size ab list mein nahi hai.'; end if;
  if exists (select 1 from stock_moves where uid = p_uid) then return q; end if;
  if p_delta = 0 then raise exception 'Kitna badalna hai, likhiye.'; end if;
  if p_delta < 0 and not is_malik() then
    if p_uid is null then raise exception 'App refresh karke dobara koshish kijiye.'; end if;
    -- Joda hua (scan, naya barcode, naya item) minus pehle ghataya hua. Bill ki lines mein uid nahi hota, wo yahan nahi ginti.
    select coalesce(sum(delta),0) into apna from stock_moves where variant_id = p_variant and staff_id = me.id and (delta > 0 or uid is not null)
      and (created_at at time zone 'Asia/Kolkata')::date = (now() at time zone 'Asia/Kolkata')::date;
    if apna + p_delta < 0 then perform _need_malik(); end if;
  end if;
  if q + p_delta < 0 then raise exception 'Stock mein sirf % piece hain.', q; end if;
  update variants set qty = qty + p_delta where id = p_variant returning qty into q;
  insert into stock_moves(uid,variant_id,delta,reason,staff_name) values (p_uid,p_variant,p_delta,left(coalesce(nullif(btrim(p_reason),''),'Badlaav'),80),me.name);
  return q;
end $$;
