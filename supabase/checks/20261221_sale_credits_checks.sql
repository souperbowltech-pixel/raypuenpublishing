-- Checks for the sale credits migration (20261221_sale_credits.sql).
--
-- Run this whole file in the Supabase SQL editor AFTER the migration. It writes
-- test rows inside one transaction and rolls everything back at the end, so
-- nothing is left behind. Success prints "sale credits checks: all passed";
-- any failure stops with the check's name. It works whether or not Ray has
-- already added the real General Conference.

begin;

do $$
declare
  ch uuid; s uuid;
  failed boolean;
begin
  -- (a) Ray's 11 Dec rates are there, the sharer's not yet set
  if (select cents_per_copy from credit_rates where role = 'church') is distinct from 250
     or (select cents_per_copy from credit_rates where role = 'conference') is distinct from 50
     or (select cents_per_copy from credit_rates where role = 'union') is distinct from 10
     or (select cents_per_copy from credit_rates where role = 'top') is distinct from 10
     or (select cents_per_copy from credit_rates where role = 'sharer') is not null then
    raise notice 'note: the rates differ from the 11 Dec figures (fine if Ray changed them)';
  end if;
  if (select count(*) from credit_rates) <> 5 then raise exception 'check a failed: credit_rates does not hold five roles'; end if;

  insert into partners (name, level, code) values ('Check Church', 'church', 'CHKCRAA3') returning id into ch;
  insert into sharers (code, name, email, confirmed_at) values ('CHKCRAA4', 'Check Sharer', 'check.credit@example.invalid', now()) returning id into s;

  -- (b) one row per order and role
  insert into sale_credits (stripe_session_id, role, partner_id, copies, cents_per_copy, amount_cents, country)
    values ('cs_check_1', 'church', ch, 2, 250, 500, 'US');
  begin
    insert into sale_credits (stripe_session_id, role, partner_id, copies) values ('cs_check_1', 'church', ch, 2);
    failed := false;
  exception when unique_violation then failed := true; end;
  if not failed then raise exception 'check b failed: an order was credited twice for one role'; end if;

  -- (c) a sharer credit names no body, and a body's credit no sharer
  begin
    insert into sale_credits (stripe_session_id, role, partner_id, sharer_id, copies) values ('cs_check_2', 'sharer', ch, s, 1);
    failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check c1 failed: a sharer credit named a body'; end if;
  begin
    insert into sale_credits (stripe_session_id, role, partner_id, sharer_id, copies) values ('cs_check_3', 'church', ch, s, 1);
    failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check c2 failed: a body credit named a sharer'; end if;
  insert into sale_credits (stripe_session_id, role, sharer_id, copies, sale_number) values ('cs_check_4', 'sharer', s, 1, 1);

  -- (d) removing the body or the sharer keeps the credit, without them
  delete from partners where id = ch;
  delete from sharers where id = s;
  if (select count(*) from sale_credits where stripe_session_id in ('cs_check_1', 'cs_check_4')) <> 2 then
    raise exception 'check d1 failed: a credit was removed with its body or sharer';
  end if;
  if exists (select 1 from sale_credits where stripe_session_id in ('cs_check_1', 'cs_check_4') and (partner_id is not null or sharer_id is not null)) then
    raise exception 'check d2 failed: a credit still points at a removed body or sharer';
  end if;

  -- (e) bad values are refused
  begin insert into sale_credits (stripe_session_id, role, copies) values ('cs_check_5', 'church', 0); failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check e1 failed: zero copies accepted'; end if;
  begin insert into sale_credits (stripe_session_id, role, copies, country) values ('cs_check_6', 'church', 1, 'usa'); failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check e2 failed: a malformed country accepted'; end if;

  -- (e2) a sharer cannot take one sale number twice; a rate outside 0 to $100, or an unknown role, is refused
  insert into sharers (code, name, email, confirmed_at) values ('CHKCRAA5', 'Check Two', 'check.credit2@example.invalid', now()) returning id into s;
  insert into sale_credits (stripe_session_id, role, sharer_id, copies, sale_number) values ('cs_check_7', 'sharer', s, 1, 1);
  begin insert into sale_credits (stripe_session_id, role, sharer_id, copies, sale_number) values ('cs_check_8', 'sharer', s, 1, 1); failed := false;
  exception when unique_violation then failed := true; end;
  if not failed then raise exception 'check e3 failed: one sale number was given twice'; end if;
  begin update credit_rates set cents_per_copy = 10001 where role = 'church'; failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check e4 failed: a rate over $100 accepted'; end if;
  begin insert into credit_rates (role, cents_per_copy) values ('member', 1); failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check e5 failed: an unknown role accepted'; end if;

  -- (f) row security on, and the public keys can neither read nor write
  if not (select relrowsecurity from pg_class where oid = 'public.sale_credits'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.credit_rates'::regclass) then
    raise exception 'check f1 failed: row level security is off';
  end if;
  if has_table_privilege('anon', 'public.sale_credits', 'select') or has_table_privilege('authenticated', 'public.sale_credits', 'select')
     or has_table_privilege('anon', 'public.credit_rates', 'select') or has_table_privilege('authenticated', 'public.credit_rates', 'update')
     or has_table_privilege('anon', 'public.sale_credits', 'insert') or has_table_privilege('authenticated', 'public.sale_credits', 'insert') then
    raise exception 'check f2 failed: a public role can read or change credits or rates';
  end if;

  raise notice 'sale credits checks: all passed';
end $$;

rollback;
