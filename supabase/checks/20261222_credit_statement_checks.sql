-- Checks for the monthly statement migration (20261222_credit_statement.sql).
--
-- Run this whole file in the Supabase SQL editor AFTER the migration. It writes
-- test rows inside one transaction and rolls everything back at the end, so
-- nothing is left behind. Success prints "credit statement checks: all passed";
-- any failure stops with the check's name.

begin;

do $$
declare
  ch uuid; s uuid;
  r record;
  far_from timestamptz := '2099-01-01T00:00:00Z';
  far_to timestamptz := '2099-02-01T00:00:00Z';
begin
  insert into partners (name, level, code) values ('Check Statement Church', 'church', 'CHKSTAA2') returning id into ch;
  insert into sharers (code, name, email, confirmed_at) values ('CHKSTAA3', 'Check Statement Sharer', 'check.statement@example.invalid', now()) returning id into s;

  -- Two orders for the church (one priced, one not) and one sharer order, all in a far month.
  insert into sale_credits (stripe_session_id, role, partner_id, copies, cents_per_copy, amount_cents, created_at)
    values ('cs_stmt_1', 'church', ch, 2, 250, 500, far_from + interval '1 day'),
           ('cs_stmt_2', 'church', ch, 1, null, null, far_from + interval '2 days');
  insert into sale_credits (stripe_session_id, role, sharer_id, copies, sale_number, created_at)
    values ('cs_stmt_3', 'sharer', s, 3, 1, far_from + interval '3 days');
  -- One just outside the month, which must not count.
  insert into sale_credits (stripe_session_id, role, partner_id, copies, cents_per_copy, amount_cents, created_at)
    values ('cs_stmt_4', 'church', ch, 9, 250, 2250, far_to);

  -- (a) the church: two orders, three books, $5.00 owed, one book with no amount
  select * into r from credit_statement(far_from, far_to) where partner_id = ch;
  if not found then raise exception 'check a failed: no row for the church'; end if;
  if r.kind <> 'church' or r.orders <> 2 or r.books <> 3 or r.owed_cents <> 500 or r.unpriced_books <> 1 then
    raise exception 'check a failed: church totals wrong (% orders, % books, % cents, % unpriced)', r.orders, r.books, r.owed_cents, r.unpriced_books;
  end if;

  -- (b) the sharer: one order, three books, nothing owed yet, three books with no amount
  select * into r from credit_statement(far_from, far_to) where sharer_id = s;
  if not found then raise exception 'check b failed: no row for the sharer'; end if;
  if r.kind <> 'sharer' or r.orders <> 1 or r.books <> 3 or r.owed_cents <> 0 or r.unpriced_books <> 3 or r.name <> 'Check Statement Sharer' then
    raise exception 'check b failed: sharer totals wrong';
  end if;

  -- (c) only two earners in that month
  if (select count(*) from credit_statement(far_from, far_to)) <> 2 then raise exception 'check c failed: wrong number of rows'; end if;

  -- (d) a removed church still counts, as removed
  delete from partners where id = ch;
  if not exists (select 1 from credit_statement(far_from, far_to) where kind = 'removed' and owed_cents = 500) then
    raise exception 'check d failed: a removed body dropped out of the totals';
  end if;

  -- (d2) a removed sharer still counts, as a sharer with no name
  delete from sharers where id = s;
  if not exists (select 1 from credit_statement(far_from, far_to) where kind = 'sharer' and sharer_id is null and name is null and books = 3) then
    raise exception 'check d2 failed: a removed sharer dropped out of the totals';
  end if;

  -- (e) the public keys cannot run it
  if has_function_privilege('anon', 'public.credit_statement(timestamptz, timestamptz)', 'execute')
     or has_function_privilege('authenticated', 'public.credit_statement(timestamptz, timestamptz)', 'execute') then
    raise exception 'check e failed: a public role can run credit_statement';
  end if;

  raise notice 'credit statement checks: all passed';
end $$;

rollback;
