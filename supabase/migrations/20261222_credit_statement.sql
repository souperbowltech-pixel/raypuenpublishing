-- Monthly statement (N7)
--
-- What each church body and each sharer earned between two moments: one row
-- per earner, grouped here so a month of any size is one query. Ray pays from
-- it at first (Stripe deposits come later). A credit whose body or sharer was
-- removed is grouped as one "removed" row per kind, so the totals still add up.
--
-- Safe to re-run; run after 20261221_sale_credits.sql.

begin;

create or replace function public.credit_statement(p_from timestamptz, p_to timestamptz)
returns table (
  kind text, partner_id uuid, sharer_id uuid, name text, email text,
  orders bigint, books bigint, owed_cents bigint, unpriced_books bigint
)
language sql stable set search_path = public as $$
  select
    case when c.role = 'sharer' then 'sharer' else coalesce(p.level, 'removed') end as kind,
    c.partner_id, c.sharer_id,
    coalesce(p.name, s.name) as name,
    coalesce(p.contact_email, s.email) as email,
    count(distinct c.stripe_session_id) as orders,
    sum(c.copies) as books,
    coalesce(sum(c.amount_cents), 0) as owed_cents,
    coalesce(sum(c.copies) filter (where c.amount_cents is null), 0) as unpriced_books
  from sale_credits c
  left join partners p on p.id = c.partner_id
  left join sharers s on s.id = c.sharer_id
  where c.created_at >= p_from and c.created_at < p_to
  group by 1, c.partner_id, c.sharer_id, p.name, s.name, p.contact_email, s.email
  -- A full, fixed order: the statement is read a page at a time, so ties must never swap between pages.
  order by owed_cents desc, name nulls last, kind, c.partner_id nulls last, c.sharer_id nulls last
$$;

revoke all on function public.credit_statement(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.credit_statement(timestamptz, timestamptz) to service_role;

notify pgrst, 'reload schema';

commit;
