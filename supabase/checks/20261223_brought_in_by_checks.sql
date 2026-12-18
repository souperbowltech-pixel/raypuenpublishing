-- Checks for the sharers-bring-in-churches migration (20261223_brought_in_by.sql).
--
-- Run this whole file in the Supabase SQL editor AFTER the migration. It writes
-- test rows inside one transaction and rolls everything back at the end, so
-- nothing is left behind. Success prints "brought in by checks: all passed";
-- any failure stops with the check's name.

begin;

do $$
declare
  ch uuid; s uuid;
  r record;
  failed boolean;
  far_from timestamptz := '2099-03-01T00:00:00Z';
  far_to timestamptz := '2099-04-01T00:00:00Z';
begin
  insert into sharers (code, name, email, confirmed_at) values ('CHKBIAA2', 'Check Bringer', 'check.bringer@example.invalid', now()) returning id into s;
  insert into partners (name, level, code, status, brought_in_by) values ('Check Brought Church', 'church', 'CHKBIAA3', 'pending', s) returning id into ch;

  -- (a) the admin list shows who brought the church in
  select * into r from list_partners(null, null, null, 200) where id = ch;
  if not found then raise exception 'check a1 failed: the church is not listed'; end if;
  if r.brought_in_by_name is distinct from 'Check Bringer' then raise exception 'check a2 failed: brought in by not shown'; end if;

  -- (b) a stand-in credit names the sharer and no body; a body credit cannot be a stand-in
  insert into sale_credits (stripe_session_id, role, sharer_id, copies, cents_per_copy, amount_cents, created_at)
    values ('cs_bi_1', 'stand_in', s, 2, 50, 100, far_from + interval '1 day');
  begin
    insert into sale_credits (stripe_session_id, role, partner_id, sharer_id, copies) values ('cs_bi_2', 'stand_in', ch, s, 1);
    failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check b1 failed: a stand-in credit named a body'; end if;
  begin
    insert into sale_credits (stripe_session_id, role, partner_id, sharer_id, copies) values ('cs_bi_3', 'church', ch, s, 1);
    failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check b2 failed: a church credit named a sharer'; end if;
  begin
    insert into sale_credits (stripe_session_id, role, copies) values ('cs_bi_4', 'member', 1);
    failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check b3 failed: an unknown role accepted'; end if;

  -- (c) the statement shows the stand-in credit as the sharer's own stand-in row,
  -- apart from their commission, so books are not counted twice
  insert into sale_credits (stripe_session_id, role, sharer_id, copies, sale_number, created_at)
    values ('cs_bi_1', 'sharer', s, 2, 1, far_from + interval '1 day');
  select * into r from credit_statement(far_from, far_to) where sharer_id = s and kind = 'stand_in';
  if not found then raise exception 'check c1 failed: no stand-in row for the sharer'; end if;
  if r.owed_cents <> 100 or r.books <> 2 or r.orders <> 1 then raise exception 'check c2 failed: stand-in totals wrong'; end if;
  select * into r from credit_statement(far_from, far_to) where sharer_id = s and kind = 'sharer';
  if not found or r.books <> 2 then raise exception 'check c3 failed: commission row wrong'; end if;

  -- (c4) a sharer credit cannot name a body
  begin
    insert into sale_credits (stripe_session_id, role, partner_id, sharer_id, copies) values ('cs_bi_5', 'sharer', ch, s, 1);
    failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check c4 failed: a sharer credit named a body'; end if;

  -- (c5) the public keys cannot run the changed functions
  if has_function_privilege('anon', 'public.list_partners(uuid, text, uuid, integer)', 'execute')
     or has_function_privilege('authenticated', 'public.list_partners(uuid, text, uuid, integer)', 'execute')
     or has_function_privilege('anon', 'public.credit_statement(timestamptz, timestamptz)', 'execute') then
    raise exception 'check c5 failed: a public role can run a changed function';
  end if;
  if (select count(*) from pg_constraint where conrelid = 'public.sale_credits'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%(role %') <> 3 then
    raise exception 'check c6 failed: sale_credits does not hold exactly the three role checks';
  end if;

  -- (d) removing the sharer keeps the church, with no one recorded
  delete from sharers where id = s;
  if (select brought_in_by from partners where id = ch) is not null then raise exception 'check d failed: the church still points at a removed sharer'; end if;

  raise notice 'brought in by checks: all passed';
end $$;

rollback;
