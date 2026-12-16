-- Checks for the sign up links migration (20261216_partners_signup.sql).
--
-- Run this whole file in the Supabase SQL editor AFTER the migration. It writes
-- test rows inside one transaction and rolls everything back at the end, so
-- nothing is left behind. Success prints "partners signup checks: all passed";
-- any failure stops with the check's name. Like the 20261214 checks, run it
-- before Ray adds the real General Conference.

begin;

do $$
declare
  gc uuid; nad uuid; pu uuid;
  failed boolean;
  r record;
begin
  -- (a) a body added without a status is confirmed; a pending one keeps it
  insert into partners (name, level, code) values ('Check General Conference', 'general_conference', 'CHKSAAA2') returning id into gc;
  insert into partners (name, level, parent_id, code, status) values ('Check Division', 'division', gc, 'CHKSAAA3', 'pending') returning id into nad;
  insert into partners (name, level, parent_id, code, status) values ('Check Union', 'union', nad, 'CHKSAAA4', 'pending') returning id into pu;
  if (select status from partners where id = gc) <> 'confirmed' then raise exception 'check a1 failed: default status is not confirmed'; end if;
  if (select status from partners where id = nad) <> 'pending' then raise exception 'check a2 failed: pending was not kept'; end if;

  -- (b) no other status is accepted
  begin update partners set status = 'paid' where id = nad; failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check b failed: an unknown status was allowed'; end if;

  -- (c) both functions return the code and status
  select * into r from list_partners(nad, null, null, 50) limit 1;
  if r.code <> 'CHKSAAA4' or r.status <> 'pending' then raise exception 'check c1 failed: list_partners lacks code or status'; end if;
  select * into r from partner_line(pu) order by depth asc limit 1;
  if r.code <> 'CHKSAAA4' or r.status <> 'pending' then raise exception 'check c2 failed: partner_line lacks code or status'; end if;
  if (select count(*) from partner_line(pu)) <> 3 then raise exception 'check c3 failed: the line from a Union is not three rows'; end if;

  -- (d) the public keys still cannot read the table or run the functions
  if has_table_privilege('anon', 'public.partners', 'select') or has_table_privilege('authenticated', 'public.partners', 'select') then
    raise exception 'check d1 failed: a public role can read partners';
  end if;
  if has_function_privilege('anon', 'public.list_partners(uuid, text, uuid, integer)', 'execute')
     or has_function_privilege('anon', 'public.partner_line(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.list_partners(uuid, text, uuid, integer)', 'execute')
     or has_function_privilege('authenticated', 'public.partner_line(uuid)', 'execute') then
    raise exception 'check d2 failed: a public role can run a partners function';
  end if;

  -- (e) every row from before this migration (Ray's own entries) is confirmed
  if exists (select 1 from partners where status is null) then
    raise exception 'check e failed: a row has no status';
  end if;

  raise notice 'partners signup checks: all passed';
end $$;

rollback;
