-- Din band karna: kharcha aur roz ki cash ginti.
-- schema.sql ke baad, Supabase > SQL Editor mein poora paste karke ek baar Run karein. Purana data waisa hi rehta hai.

create table public.day_closes (
  id bigint generated always as identity primary key,
  uid uuid not null unique,
  opening numeric(12,2) not null, expected numeric(12,2) not null, counted numeric(12,2) not null check (counted >= 0),
  diff numeric(12,2) not null, -- counted - expected: minus matlab cash kam nikla
  note text not null default '', staff_id uuid, staff_name text not null default '',
  closed_at timestamptz not null default now()
);
create table public.cash_entries (
  id bigint generated always as identity primary key,
  uid uuid not null unique,
  kind text not null check (kind in ('kharcha','nikala','dala')), -- nikala/dala: malik ne galle se liya ya dala, munafe par asar nahi
  category text not null default '', note text not null default '',
  amount numeric(12,2) not null check (amount > 0),
  pay text not null check (pay in ('CASH','UPI')),
  staff_id uuid, staff_name text not null default '', created_at timestamptz not null default now(),
  cancelled boolean not null default false, close_id bigint references public.day_closes(id),
  check (kind = 'kharcha' or pay = 'CASH')
);
create index cash_entries_at on public.cash_entries (created_at);
alter table public.bills add column close_id bigint references public.day_closes(id);
alter table public.returns add column close_id bigint references public.day_closes(id);
create index bills_open on public.bills (id) where close_id is null;
create index returns_open on public.returns (id) where close_id is null;
create index cash_entries_open on public.cash_entries (id) where close_id is null;

-- ---------- Kharcha aur cash ----------
create function public.add_cash_entry(p_uid uuid, p_kind text, p_category text, p_note text, p_amount numeric, p_pay text) returns bigint
language plpgsql security definer set search_path = public as $$
declare me profiles; eid bigint; amt numeric := round(p_amount,2);
begin
  me := _me();
  if p_kind is null or p_kind not in ('kharcha','nikala','dala') then raise exception 'Entry ka prakaar galat hai.'; end if;
  if p_kind <> 'kharcha' then perform _need_malik(); end if;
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

create function public.cancel_cash_entry(p_id bigint) returns void language plpgsql security definer set search_path = public as $$
declare e cash_entries;
begin
  perform _need_malik();
  select * into e from cash_entries where id = p_id for update;
  if e.id is null then raise exception 'Ye entry nahi mili.'; end if;
  if e.cancelled then return; end if;
  if e.close_id is not null then raise exception 'Is entry ka din band ho chuka hai, ab cancel nahi hogi.'; end if;
  update cash_entries set cancelled = true where id = p_id;
end $$;

create function public.get_cash_entries() returns json language plpgsql stable security definer set search_path = public as $$
declare m boolean;
begin
  perform _me(); m := is_malik();
  return (select coalesce(json_agg(x),'[]') from (select id,kind,category,note,amount,pay,staff_name,created_at,cancelled
    from cash_entries where close_id is null and (m or staff_id = auth.uid()) order by id desc) x);
end $$;

-- ---------- Din band ----------
-- Staff ko sirf {saved:true} milta hai. Kitna hona chahiye tha aur farak sirf malik ko.
create function public.close_day(p_uid uuid, p_counted numeric, p_opening numeric, p_note text) returns json
language plpgsql security definer set search_path = public as $$
declare me profiles; c day_closes; opn numeric; cnt numeric := round(p_counted,2); pehla boolean; aaj timestamptz; cash numeric;
begin
  me := _me();
  perform pg_advisory_xact_lock(4202); -- do phone ek saath din band na karein
  select * into c from day_closes where uid = p_uid;
  if c.id is null then
    if cnt is null or cnt < 0 or cnt > 99999999 then raise exception 'Cash ki ginti sahi likhiye.'; end if;
    select counted into opn from day_closes order by id desc limit 1;
    pehla := not found;
    if pehla then
      if not is_malik() then raise exception 'Pehli baar din band sirf malik kar sakta hai.'; end if;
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
  if not is_malik() then return json_build_object('saved',true); end if;
  return json_build_object('saved',true,'id',c.id,'opening',c.opening,'expected',c.expected,'counted',c.counted,'diff',c.diff);
end $$;

create function public.get_closes() returns json language plpgsql stable security definer set search_path = public as $$
begin
  perform _need_malik();
  return (select coalesce(json_agg(x),'[]') from (select id,opening,expected,counted,diff,note,staff_name,closed_at from day_closes order by id desc limit 60) x);
end $$;

-- ---------- Hisaab aur backup mein kharcha ----------
create or replace function public.get_report(p_from date, p_to date) returns json language plpgsql stable security definer set search_path = public as $$
declare a timestamptz := p_from::timestamp at time zone 'Asia/Kolkata'; z timestamptz := (p_to+1)::timestamp at time zone 'Asia/Kolkata';
begin
  perform _need_malik();
  return (
    with b as (select *, (created_at at time zone 'Asia/Kolkata')::date d from bills where created_at >= a and created_at < z),
    rt as (select *, (created_at at time zone 'Asia/Kolkata')::date d from returns where created_at >= a and created_at < z),
    sold as (select b.d, i.name, i.qty n, i.price*i.qty*b.total/b.subtotal rev, c.cost*i.qty cost from b join bill_items i on i.bill_id = b.id left join bill_item_costs c on c.item_id = i.id),
    back as (select rt.d, i.name, -ri.qty n, -ri.value rev, -c.cost*ri.qty cost from rt join return_items ri on ri.return_id = rt.id join bill_items i on i.id = ri.item_id left join bill_item_costs c on c.item_id = i.id),
    l as (select * from sold union all select * from back),
    money as (select pay, total-credit amt from b union all select pay, -refund from rt),
    p as (select round(coalesce(sum(rev-cost),0),2) amt from l where cost is not null),
    k as (select coalesce(sum(amount),0) amt from cash_entries where kind = 'kharcha' and not cancelled and created_at >= a and created_at < z)
    select json_build_object(
      'bills',(select count(*) from b), 'sales',(select coalesce(sum(total),0) from b), 'returns',(select coalesce(sum(value),0) from rt),
      'discount',(select coalesce(sum(discount),0) from b),
      'cash',(select coalesce(sum(amt),0) from money where pay='CASH'), 'upi',(select coalesce(sum(amt),0) from money where pay='UPI'),
      'pieces',(select coalesce(sum(n),0) from l),
      'profit',(select amt from p), 'kharcha',(select amt from k), 'net_profit',(select p.amt - k.amt from p, k),
      'no_cost',(select coalesce(sum(n),0) from l where cost is null),
      'days',(select coalesce(json_agg(x),'[]') from (select g::date d, coalesce(round(sum(l.rev),2),0) net, coalesce(round(sum(l.rev-l.cost),2),0) profit
          from generate_series(p_from,p_to,interval '1 day') g left join l on l.d = g::date group by 1 order by 1) x),
      'top',(select coalesce(json_agg(x),'[]') from (select name, sum(n) n, round(sum(rev),2) net from l group by name having sum(n) > 0 order by sum(n) desc, name limit 8) x)));
end $$;

create or replace function public.get_backup() returns json language plpgsql stable security definer set search_path = public as $$
begin
  perform _need_malik();
  return json_build_object(
    'Stock',(select coalesce(json_agg(x),'[]') from (select p.name naam,p.category,v.size,v.colour,v.barcode,v.price daam,c.cost kharid,v.qty stock from variants v join products p on p.id=v.product_id left join costs c on c.variant_id=v.id where v.active order by p.name,v.id) x),
    'Bill',(select coalesce(json_agg(x),'[]') from (select id bill_no,created_at samay,customer grahak,phone,subtotal,discount,total,credit badle_ka_credit,pay,staff_name staff from bills order by id) x),
    'Bill items',(select coalesce(json_agg(x),'[]') from (select i.bill_id bill_no,i.name naam,i.size,i.colour,i.barcode,i.qty piece,i.price daam,i.returned wapas,c.cost kharid from bill_items i left join bill_item_costs c on c.item_id=i.id order by i.id) x),
    'Wapsi',(select coalesce(json_agg(x),'[]') from (select id,bill_id bill_no,created_at samay,value keemat,refund paise_wapas,new_bill_id naya_bill,pay,staff_name staff from returns order by id) x),
    'Stock badlaav',(select coalesce(json_agg(x),'[]') from (select m.created_at samay,p.name naam,v.size,v.colour,m.delta badlaav,m.reason wajah,m.staff_name staff from stock_moves m join variants v on v.id=m.variant_id join products p on p.id=v.product_id order by m.id) x),
    'Kharcha',(select coalesce(json_agg(x),'[]') from (select id,created_at samay,kind kya,category,note,amount rakam,pay,staff_name staff,case when cancelled then 'haan' else '' end cancel,close_id din_band_no from cash_entries order by id) x),
    'Din band',(select coalesce(json_agg(x),'[]') from (select id din_band_no,closed_at samay,opening pehle_se,expected hona_chahiye,counted ginti,diff farak,note,staff_name staff from day_closes order by id) x));
end $$;

-- ---------- Taale ----------
do $$ declare t text; f record; begin
  foreach t in array array['cash_entries','day_closes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
  for f in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('add_cash_entry','cancel_cash_entry','get_cash_entries','close_day','get_closes') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
