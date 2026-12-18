-- Sharers bring in churches (N9)
--
-- A confirmed sharer can sign a church up through their own link
-- (/join/s/<code>). The church sits with no Conference above it, pending until
-- Ray confirms it, and records who brought it in. On its sales that sharer
-- stands in for the missing Conference: a 'stand_in' credit at the Conference
-- rate. The Union and top shares of such a church stay with the company
-- (Huzaifah, 18 Dec: Conference only, until Ray says otherwise).
--
-- Safe to re-run; run after 20261222_credit_statement.sql.

begin;

alter table public.partners
  add column if not exists brought_in_by uuid references public.sharers(id) on delete set null;
create index if not exists partners_by_bringer on public.partners(brought_in_by) where brought_in_by is not null;

-- sale_credits gains the 'stand_in' role. Its old checks were created without
-- names, so they are found and dropped here, and replaced by named ones.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
     where conrelid = 'public.sale_credits'::regclass and contype = 'c'
       and (pg_get_constraintdef(oid) like '%(role %')
  loop
    execute format('alter table public.sale_credits drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.sale_credits
  add constraint sale_credits_role_known
    check (role in ('church', 'conference', 'union', 'top', 'sharer', 'stand_in')),
  add constraint sale_credits_sharer_roles
    check (role in ('sharer', 'stand_in') or sharer_id is null),
  add constraint sale_credits_body_roles
    check (role not in ('sharer', 'stand_in') or partner_id is null);

-- The statement shows a sharer's stand-in credits as their own row (kind
-- 'stand_in'), so books are never counted twice for one sharer and one order.
create or replace function public.credit_statement(p_from timestamptz, p_to timestamptz)
returns table (
  kind text, partner_id uuid, sharer_id uuid, name text, email text,
  orders bigint, books bigint, owed_cents bigint, unpriced_books bigint
)
language sql stable set search_path = public as $$
  select
    case when c.role in ('sharer', 'stand_in') then c.role else coalesce(p.level, 'removed') end as kind,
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

-- The admin list shows who brought each church in. Its shape changes, so it is made again.
drop function if exists public.list_partners(uuid, text, uuid, integer);
create function public.list_partners(
  p_parent uuid, p_after_name text default null, p_after_id uuid default null, p_limit integer default 50
)
returns table (
  id uuid, name text, level text, parent_id uuid, countries text[],
  contact_name text, contact_email text, created_at timestamptz, child_count bigint, sort_name text,
  code text, status text, brought_in_by_name text
)
language plpgsql stable set search_path = public as $$
declare
  page integer := least(greatest(coalesce(p_limit, 50), 1), 200);
begin
  -- Two plain branches, because "is not distinct from" can never use the
  -- (parent_id, lower(name), id) index and would read the whole table.
  if p_parent is null then
    return query
      select p.id, p.name, p.level, p.parent_id, p.countries, p.contact_name, p.contact_email, p.created_at,
             (select count(*) from public.partners c where c.parent_id = p.id), lower(p.name), p.code, p.status,
             (select s.name from public.sharers s where s.id = p.brought_in_by)
        from public.partners p
       where p.parent_id is null
         and (p_after_name is null or (lower(p.name), p.id) > (p_after_name, p_after_id))
       order by lower(p.name), p.id
       limit page;
  else
    return query
      select p.id, p.name, p.level, p.parent_id, p.countries, p.contact_name, p.contact_email, p.created_at,
             (select count(*) from public.partners c where c.parent_id = p.id), lower(p.name), p.code, p.status,
             (select s.name from public.sharers s where s.id = p.brought_in_by)
        from public.partners p
       where p.parent_id = p_parent
         and (p_after_name is null or (lower(p.name), p.id) > (p_after_name, p_after_id))
       order by lower(p.name), p.id
       limit page;
  end if;
end $$;

revoke all on function public.list_partners(uuid, text, uuid, integer), public.credit_statement(timestamptz, timestamptz)
  from public, anon, authenticated;
grant execute on function public.list_partners(uuid, text, uuid, integer), public.credit_statement(timestamptz, timestamptz)
  to service_role;

notify pgrst, 'reload schema';

commit;
