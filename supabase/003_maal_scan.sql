-- Maal aaya: naya barcode scan karke seedha stock mein.
-- schema.sql aur 002_din_band.sql ke baad, Supabase > SQL Editor mein poora paste karke ek baar Run karein. Purana data waisa hi rehta hai.

create function public.receive_new(p_uid uuid, p_barcode text, p_name text, p_size text, p_colour text, p_price numeric, p_cost numeric, p_qty int)
returns bigint language plpgsql security definer set search_path = public as $$
declare me profiles; m boolean; vid bigint; pid bigint; old text;
  code text := btrim(coalesce(p_barcode,'')); nam text := btrim(coalesce(p_name,'')); siz text := btrim(coalesce(p_size,'')); col text := btrim(coalesce(p_colour,''));
  daam numeric := round(p_price,2); kharid numeric := round(p_cost,2);
begin
  me := _me(); m := is_malik();
  perform pg_advisory_xact_lock(4203); -- do phone ek saath wahi naya barcode na bana dein
  select variant_id into vid from stock_moves where uid = p_uid;
  if vid is not null then return vid; end if; -- pehli baar mein hi jud chuka tha
  if code = '' then raise exception 'Barcode khaali hai.'; end if;
  if p_qty is null or p_qty <= 0 or p_qty > 99999 then raise exception 'Kitne piece aaye, sahi likhiye.'; end if;
  select id into vid from variants where barcode = code and active for update;
  if vid is null then
    if nam = '' then raise exception 'Kapde ka naam likhiye.'; end if;
    -- 'NaN' har number se bada mana jata hai, isliye upar ki seema use bhi rokti hai.
    if daam is null or daam <= 0 or daam > 9999999 then raise exception 'Bikri daam 0 se zyada aur sahi likhiye.'; end if;
    if m and (kharid < 0 or kharid > 9999999) then raise exception 'Kharid daam sahi likhiye.'; end if;
    select id into pid from products where active and lower(btrim(name)) = lower(nam) order by id limit 1 for update;
    if pid is null then insert into products(name) values (nam) returning id into pid; end if;
    select barcode into old from variants where product_id = pid and active and lower(size) = lower(siz) and lower(colour) = lower(col);
    if old is not null then raise exception '% % % pehle se doosre barcode (%) se hai. Size ya colour alag likhiye.', nam, siz, col, old; end if;
    insert into variants(product_id,size,colour,barcode,price,qty) values (pid,siz,col,code,daam,0) returning id into vid;
    if m and kharid is not null then insert into costs values (vid,kharid); end if;
  end if;
  update variants set qty = qty + p_qty where id = vid;
  insert into stock_moves(uid,variant_id,delta,reason,staff_name) values (p_uid,vid,p_qty,'Naya maal',me.name);
  return vid;
exception when unique_violation then
  -- Usi pal kisi ne "Bina barcode wala item" ya "Badlein" se yahi jod diya.
  raise exception 'Ye barcode ya size abhi kisi aur ne joda hai. Dobara dabaiye.';
end $$;

-- ---------- Taale ----------
revoke all on function public.receive_new(uuid,text,text,text,text,numeric,numeric,int) from public, anon, authenticated;
grant execute on function public.receive_new(uuid,text,text,text,text,numeric,numeric,int) to authenticated;
