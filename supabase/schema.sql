-- Dukan app database. Supabase > SQL Editor mein poora paste karke ek baar Run karein.
-- Saari padhai-likhai neeche ke functions se hoti hai; tables seedhe khule nahi hain.

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text, name text not null default '',
  role text not null default 'staff' check (role in ('malik','staff')),
  active boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.shop (
  id int primary key default 1 check (id = 1),
  name text not null default 'Meri Dukan', address text not null default '', phone text not null default '',
  footer text not null default 'Dhanyavaad! Phir aaiyega.',
  low_stock int not null default 2 check (low_stock >= 0),
  paper int not null default 58 check (paper in (58,80))
);
insert into public.shop default values;

create table public.products (
  id bigint generated always as identity primary key,
  name text not null check (btrim(name) <> ''), category text not null default '',
  active boolean not null default true, created_at timestamptz not null default now(), uid uuid unique
);
create sequence public.barcode_seq start 20000001;
create table public.variants (
  id bigint generated always as identity primary key,
  product_id bigint not null references public.products(id),
  size text not null default '', colour text not null default '',
  barcode text not null check (btrim(barcode) <> ''),
  price numeric(10,2) not null check (price > 0),
  qty int not null default 0 check (qty >= 0),
  active boolean not null default true
);
create unique index variants_barcode on public.variants (barcode) where active;
create unique index variants_combo on public.variants (product_id, lower(size), lower(colour)) where active;
-- Kharid ka daam alag table mein, taaki staff tak kabhi na pahunche.
create table public.costs (
  variant_id bigint primary key references public.variants(id), cost numeric(10,2) not null check (cost >= 0)
);
create table public.bills (
  id bigint generated always as identity primary key,
  uid uuid not null unique, created_at timestamptz not null default now(),
  customer text not null default '', phone text not null default '',
  subtotal numeric(12,2) not null, discount numeric(12,2) not null default 0,
  total numeric(12,2) not null check (total >= 0),
  credit numeric(12,2) not null default 0, -- badle mein aaye purane maal ki keemat
  pay text not null check (pay in ('CASH','UPI')),
  staff_id uuid, staff_name text not null default ''
);
create index bills_at on public.bills (created_at desc);
create table public.bill_items (
  id bigint generated always as identity primary key,
  bill_id bigint not null references public.bills(id), variant_id bigint not null references public.variants(id),
  name text not null, size text not null, colour text not null, barcode text not null,
  qty int not null check (qty > 0), price numeric(10,2) not null,
  returned int not null default 0, check (returned between 0 and qty)
);
create index bill_items_bill on public.bill_items (bill_id);
create index bill_items_variant on public.bill_items (variant_id);
create table public.bill_item_costs (
  item_id bigint primary key references public.bill_items(id), cost numeric(10,2) not null
);
create table public.returns (
  id bigint generated always as identity primary key,
  uid uuid not null unique, bill_id bigint not null references public.bills(id),
  created_at timestamptz not null default now(),
  value numeric(12,2) not null, refund numeric(12,2) not null, -- refund = haath mein wapas diya paisa
  new_bill_id bigint references public.bills(id),
  pay text not null check (pay in ('CASH','UPI')), staff_id uuid, staff_name text not null default ''
);
create index returns_bill on public.returns (bill_id);
create table public.return_items (
  id bigint generated always as identity primary key,
  return_id bigint not null references public.returns(id), item_id bigint not null references public.bill_items(id),
  qty int not null check (qty > 0), value numeric(12,2) not null
);
create table public.stock_moves (
  id bigint generated always as identity primary key, uid uuid unique,
  variant_id bigint not null references public.variants(id), delta int not null,
  reason text not null, staff_name text not null default '', created_at timestamptz not null default now()
);
create index stock_moves_variant on public.stock_moves (variant_id, id desc);

-- ---------- Kaun kya kar sakta hai ----------
create function public.on_signup() returns trigger language plpgsql security definer set search_path = public as $$
declare first boolean;
begin
  perform pg_advisory_xact_lock(4201);
  first := not exists (select 1 from profiles);
  insert into profiles(id, email, name, role, active)
  values (new.id, new.email, left(coalesce(new.raw_user_meta_data->>'name',''),60),
          case when first then 'malik' else 'staff' end, first);
  return new;
end $$;
create trigger on_signup after insert on auth.users for each row execute function public.on_signup();

create function public.is_active() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and active) $$;
create function public.is_malik() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and active and role = 'malik') $$;

create function public._me() returns public.profiles language plpgsql stable security definer set search_path = public as $$
declare p profiles;
begin
  select * into p from profiles where id = auth.uid() and active;
  if p.id is null then raise exception 'Aapka login abhi chalu nahi hai. Malik se chalu karwaiye.'; end if;
  return p;
end $$;
create function public._need_malik() returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not is_malik() then raise exception 'Ye sirf malik dekh ya badal sakta hai.'; end if;
end $$;

create function public.my_profile() returns json language sql stable security definer set search_path = public as
$$ select json_build_object('id',id,'name',name,'email',email,'role',role,'active',active) from profiles where id = auth.uid() $$;

create function public.get_shop() returns json language plpgsql stable security definer set search_path = public as $$
begin perform _me(); return (select row_to_json(s) from shop s); end $$;

create function public.save_shop(p jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  perform _need_malik();
  update shop set name = left(btrim(p->>'name'),60), address = left(btrim(p->>'address'),160), phone = left(btrim(p->>'phone'),30),
    footer = left(btrim(p->>'footer'),160), low_stock = (p->>'low_stock')::int, paper = (p->>'paper')::int where id = 1;
end $$;

create function public.get_staff() returns json language plpgsql stable security definer set search_path = public as $$
begin
  perform _need_malik();
  return (select coalesce(json_agg(json_build_object('id',id,'name',name,'email',email,'role',role,'active',active) order by created_at),'[]') from profiles);
end $$;
create function public.set_staff(p_id uuid, p_role text, p_active boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  perform _need_malik();
  if p_id = auth.uid() then raise exception 'Apna khud ka access yahan se nahi badal sakte.'; end if;
  update profiles set role = p_role, active = p_active where id = p_id;
end $$;

-- ---------- Stock ----------
create function public.get_stock() returns json language plpgsql stable security definer set search_path = public as $$
declare m boolean;
begin
  perform _me(); m := is_malik();
  return (select coalesce(json_agg(json_build_object(
      'id',p.id,'name',p.name,'category',p.category,
      'variants',(select coalesce(json_agg(json_build_object('id',v.id,'size',v.size,'colour',v.colour,'barcode',v.barcode,
          'price',v.price,'qty',v.qty,'cost',case when m then c.cost end) order by v.id),'[]')
        from variants v left join costs c on c.variant_id = v.id where v.product_id = p.id and v.active)
    ) order by p.id desc),'[]') from products p where p.active);
end $$;

create function public.save_product(p_id bigint, p_name text, p_category text, p_variants jsonb, p_uid uuid default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare me profiles; m boolean; pid bigint := p_id; r jsonb; vid bigint; code text; n int; keep bigint[] := '{}';
begin
  me := _me(); m := is_malik();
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

create function public.archive_product(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
begin
  perform _need_malik();
  if exists (select 1 from variants where product_id = p_id and active and qty > 0) then
    raise exception 'Is item ka stock bacha hai. Pehle stock 0 kijiye.'; end if;
  update variants set active = false where product_id = p_id;
  update products set active = false where id = p_id;
end $$;

create function public.adjust_stock(p_uid uuid, p_variant bigint, p_delta int, p_reason text) returns int
language plpgsql security definer set search_path = public as $$
declare me profiles; q int;
begin
  me := _me();
  perform pg_advisory_xact_lock(hashtextextended(p_uid::text,0));
  select qty into q from variants where id = p_variant and active for update;
  if q is null then raise exception 'Ye size ab list mein nahi hai.'; end if;
  if exists (select 1 from stock_moves where uid = p_uid) then return q; end if;
  if p_delta = 0 then raise exception 'Kitna badalna hai, likhiye.'; end if;
  if q + p_delta < 0 then raise exception 'Stock mein sirf % piece hain.', q; end if;
  update variants set qty = qty + p_delta where id = p_variant returning qty into q;
  insert into stock_moves(uid,variant_id,delta,reason,staff_name) values (p_uid,p_variant,p_delta,left(coalesce(nullif(btrim(p_reason),''),'Badlaav'),80),me.name);
  return q;
end $$;
create function public.get_moves(p_variant bigint) returns json language plpgsql stable security definer set search_path = public as $$
begin
  perform _me();
  return (select coalesce(json_agg(x),'[]') from (select id,delta,reason,staff_name,created_at from stock_moves where variant_id = p_variant order by id desc limit 50) x);
end $$;

-- ---------- Bill ----------
create function public._bill(me public.profiles, p_uid uuid, p_items jsonb, p_discount numeric, p_credit numeric, p_pay text, p_customer text, p_phone text)
returns bigint language plpgsql security definer set search_path = public as $$
declare sub numeric := 0; bid bigint; r record; iid bigint;
begin
  if coalesce(jsonb_array_length(p_items),0) = 0 then raise exception 'Bill khaali hai.'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) x where coalesce((x->>'qty')::int,0) <= 0) then raise exception 'Piece ki ginti galat hai.'; end if;
  -- Hamesha id ke kram mein lock, taaki do counter ek doosre ko na rokein.
  perform 1 from variants where id in (select (x->>'variant_id')::bigint from jsonb_array_elements(p_items) x) order by id for update;
  for r in select w.vid, w.n, v.price, v.qty, v.size, v.colour, v.active, p.name
      from (select (x->>'variant_id')::bigint vid, sum((x->>'qty')::int)::int n from jsonb_array_elements(p_items) x group by 1) w
      left join variants v on v.id = w.vid left join products p on p.id = v.product_id loop
    if r.active is not true then raise exception 'Bill ka ek item ab list mein nahi hai.'; end if;
    if r.qty < r.n then raise exception '% % % ke sirf % piece bache hain.', r.name, r.size, r.colour, r.qty; end if;
    sub := sub + r.price * r.n;
  end loop;
  if coalesce(p_discount,0) < 0 or p_discount > sub then raise exception 'Discount bill se zyada nahi ho sakta.'; end if;
  insert into bills(uid,customer,phone,subtotal,discount,total,credit,pay,staff_id,staff_name)
  values (p_uid,left(btrim(coalesce(p_customer,'')),60),left(btrim(coalesce(p_phone,'')),20),sub,coalesce(p_discount,0),sub-coalesce(p_discount,0),p_credit,p_pay,me.id,me.name)
  returning id into bid;
  for r in select w.vid, w.n, w.o, v.price, v.size, v.colour, v.barcode, p.name, c.cost
      from (select (x->>'variant_id')::bigint vid, sum((x->>'qty')::int)::int n, min(ord) o from jsonb_array_elements(p_items) with ordinality t(x,ord) group by 1) w
      join variants v on v.id = w.vid join products p on p.id = v.product_id left join costs c on c.variant_id = v.id order by w.o loop
    insert into bill_items(bill_id,variant_id,name,size,colour,barcode,qty,price)
    values (bid,r.vid,r.name,r.size,r.colour,r.barcode,r.n,r.price) returning id into iid;
    if r.cost is not null then insert into bill_item_costs values (iid,r.cost); end if;
    update variants set qty = qty - r.n where id = r.vid;
    insert into stock_moves(variant_id,delta,reason,staff_name) values (r.vid,-r.n,'Bill #'||bid,me.name);
  end loop;
  return bid;
end $$;

create function public.make_bill(p_uid uuid, p_items jsonb, p_discount numeric, p_total numeric, p_pay text, p_customer text, p_phone text)
returns bigint language plpgsql security definer set search_path = public as $$
declare me profiles; bid bigint;
begin
  me := _me();
  perform pg_advisory_xact_lock(hashtextextended(p_uid::text,0));
  select id into bid from bills where uid = p_uid;
  if bid is not null then return bid; end if; -- button do baar dab gaya
  bid := _bill(me,p_uid,p_items,p_discount,0,p_pay,p_customer,p_phone);
  if (select total from bills where id = bid) <> p_total then
    raise exception 'Kisi kapde ka daam abhi badla hai. Naya total dekhkar dobara bill banaiye.'; end if;
  return bid;
end $$;

create function public.get_bills(p_search text, p_before bigint) returns json language plpgsql stable security definer set search_path = public as $$
declare s text := btrim(coalesce(p_search,''));
begin
  perform _me();
  return (select coalesce(json_agg(x),'[]') from (
    select b.id, b.created_at, b.customer, b.phone, b.total, b.pay, b.staff_name,
      (select sum(qty) from bill_items where bill_id = b.id) pieces,
      (select sum(returned) from bill_items where bill_id = b.id) returned
    from bills b where (p_before is null or b.id < p_before)
      and (s = '' or b.id::text = ltrim(s,'#') or (length(s) >= 4 and strpos(b.phone,s) > 0) or strpos(lower(b.customer),lower(s)) > 0)
    order by b.id desc limit 50) x);
end $$;

create function public.get_bill(p_id bigint) returns json language plpgsql stable security definer set search_path = public as $$
begin
  perform _me();
  return (select json_build_object('id',b.id,'created_at',b.created_at,'customer',b.customer,'phone',b.phone,'subtotal',b.subtotal,
      'discount',b.discount,'total',b.total,'credit',b.credit,'pay',b.pay,'staff_name',b.staff_name,
      'returned_value',(select coalesce(sum(value),0) from returns where bill_id = b.id),
      'from_bill',(select bill_id from returns where new_bill_id = b.id),
      'items',(select json_agg(json_build_object('id',i.id,'variant_id',i.variant_id,'product_id',v.product_id,'name',i.name,'size',i.size,'colour',i.colour,
          'qty',i.qty,'price',i.price,'returned',i.returned) order by i.id) from bill_items i join variants v on v.id = i.variant_id where i.bill_id = b.id),
      'returns',(select coalesce(json_agg(json_build_object('id',r.id,'created_at',r.created_at,'value',r.value,'refund',r.refund,'new_bill_id',r.new_bill_id,'pay',r.pay) order by r.id),'[]') from returns r where r.bill_id = b.id))
    from bills b where b.id = p_id);
end $$;

-- p_items: [{item_id, qty, to_variant|null}]. to_variant ho to size/item badla, warna paise wapas.
-- p_payable: grahak ko kitna dena hai (minus matlab dukan degi). Screen se match na ho to ruk jata hai.
create function public.make_return(p_uid uuid, p_bill bigint, p_items jsonb, p_pay text, p_payable numeric)
returns json language plpgsql security definer set search_path = public as $$
declare me profiles; b bills; old returns; r record; it bill_items; cum numeric; prev numeric; v numeric; rid bigint; nb bigint;
  val numeric := 0; back numeric := 0; cred numeric := 0; lst numeric := 0; nitems jsonb := '[]'; nsub numeric; pay numeric;
begin
  me := _me();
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

-- ---------- Malik ka hisaab ----------
create function public.get_report(p_from date, p_to date) returns json language plpgsql stable security definer set search_path = public as $$
declare a timestamptz := p_from::timestamp at time zone 'Asia/Kolkata'; z timestamptz := (p_to+1)::timestamp at time zone 'Asia/Kolkata';
begin
  perform _need_malik();
  return (
    with b as (select *, (created_at at time zone 'Asia/Kolkata')::date d from bills where created_at >= a and created_at < z),
    rt as (select *, (created_at at time zone 'Asia/Kolkata')::date d from returns where created_at >= a and created_at < z),
    sold as (select b.d, i.name, i.qty n, i.price*i.qty*b.total/b.subtotal rev, c.cost*i.qty cost from b join bill_items i on i.bill_id = b.id left join bill_item_costs c on c.item_id = i.id),
    back as (select rt.d, i.name, -ri.qty n, -ri.value rev, -c.cost*ri.qty cost from rt join return_items ri on ri.return_id = rt.id join bill_items i on i.id = ri.item_id left join bill_item_costs c on c.item_id = i.id),
    l as (select * from sold union all select * from back),
    money as (select pay, total-credit amt from b union all select pay, -refund from rt)
    select json_build_object(
      'bills',(select count(*) from b), 'sales',(select coalesce(sum(total),0) from b), 'returns',(select coalesce(sum(value),0) from rt),
      'discount',(select coalesce(sum(discount),0) from b),
      'cash',(select coalesce(sum(amt),0) from money where pay='CASH'), 'upi',(select coalesce(sum(amt),0) from money where pay='UPI'),
      'pieces',(select coalesce(sum(n),0) from l),
      'profit',(select round(coalesce(sum(rev-cost),0),2) from l where cost is not null),
      'no_cost',(select coalesce(sum(n),0) from l where cost is null),
      'days',(select coalesce(json_agg(x),'[]') from (select g::date d, coalesce(round(sum(l.rev),2),0) net, coalesce(round(sum(l.rev-l.cost),2),0) profit
          from generate_series(p_from,p_to,interval '1 day') g left join l on l.d = g::date group by 1 order by 1) x),
      'top',(select coalesce(json_agg(x),'[]') from (select name, sum(n) n, round(sum(rev),2) net from l group by name having sum(n) > 0 order by sum(n) desc, name limit 8) x)));
end $$;

create function public.get_backup() returns json language plpgsql stable security definer set search_path = public as $$
begin
  perform _need_malik();
  return json_build_object(
    'Stock',(select coalesce(json_agg(x),'[]') from (select p.name naam,p.category,v.size,v.colour,v.barcode,v.price daam,c.cost kharid,v.qty stock from variants v join products p on p.id=v.product_id left join costs c on c.variant_id=v.id where v.active order by p.name,v.id) x),
    'Bill',(select coalesce(json_agg(x),'[]') from (select id bill_no,created_at samay,customer grahak,phone,subtotal,discount,total,credit badle_ka_credit,pay,staff_name staff from bills order by id) x),
    'Bill items',(select coalesce(json_agg(x),'[]') from (select i.bill_id bill_no,i.name naam,i.size,i.colour,i.barcode,i.qty piece,i.price daam,i.returned wapas,c.cost kharid from bill_items i left join bill_item_costs c on c.item_id=i.id order by i.id) x),
    'Wapsi',(select coalesce(json_agg(x),'[]') from (select id,bill_id bill_no,created_at samay,value keemat,refund paise_wapas,new_bill_id naya_bill,pay,staff_name staff from returns order by id) x),
    'Stock badlaav',(select coalesce(json_agg(x),'[]') from (select m.created_at samay,p.name naam,v.size,v.colour,m.delta badlaav,m.reason wajah,m.staff_name staff from stock_moves m join variants v on v.id=m.variant_id join products p on p.id=v.product_id order by m.id) x));
end $$;

create function public.ping() returns text language sql stable as $$ select 'ok' $$;

-- ---------- Taale ----------
do $$ declare t text; begin
  foreach t in array array['profiles','shop','products','variants','costs','bills','bill_items','bill_item_costs','returns','return_items','stock_moves'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
revoke all on sequence public.barcode_seq from anon, authenticated;
-- Sirf live stock update ke liye, isme kharid ka daam nahi hota.
grant select on public.variants to authenticated;
create policy live_stock on public.variants for select to authenticated using (public.is_active());
alter publication supabase_realtime add table public.variants;

do $$ declare f record; begin
  for f in select p.oid::regprocedure sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('on_signup','is_active','is_malik','_me','_need_malik','my_profile','get_shop','save_shop','get_staff','set_staff','get_stock','save_product',
        'archive_product','adjust_stock','get_moves','_bill','make_bill','get_bills','get_bill','make_return','get_report','get_backup','ping') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname not in ('on_signup','_me','_need_malik','_bill') then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;
grant execute on function public.ping() to anon;
