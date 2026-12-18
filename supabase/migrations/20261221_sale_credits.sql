-- Sale credits (N6)
--
-- For every paid book order, who brought it and what each one earned: the
-- church line (church, Conference, Union, and one top share: the Division for
-- its own countries, otherwise the GC) and the sharer. Only confirmed bodies
-- earn; a missing or pending level's share stays with the company.
--
-- Rates are per copy and set by Ray. They start at Ray's 11 Dec figures; the
-- sharer rate is empty until he decides it. Each credit keeps the rate used at
-- the time, so changing a rate never rewrites past sales. An empty rate gives
-- a credit with no amount: recorded, not owed.
--
-- One row per order and role, so a repeated Stripe webhook never counts twice.
-- A failed credit makes Stripe retry the webhook, so a short outage loses nothing.
--
-- Safe to re-run; run after 20261220_sharers.sql.

begin;

create table if not exists public.credit_rates (
  role text primary key check (role in ('church', 'conference', 'union', 'top', 'sharer')),
  cents_per_copy integer check (cents_per_copy is null or cents_per_copy between 0 and 10000),
  updated_at timestamptz not null default now()
);

insert into public.credit_rates (role, cents_per_copy) values
  ('church', 250), ('conference', 50), ('union', 10), ('top', 10), ('sharer', null)
on conflict (role) do nothing;

create table if not exists public.sale_credits (
  id uuid primary key default gen_random_uuid(),
  stripe_session_id text not null,
  role text not null check (role in ('church', 'conference', 'union', 'top', 'sharer')),
  partner_id uuid references public.partners(id) on delete set null,
  sharer_id uuid references public.sharers(id) on delete set null,
  copies integer not null check (copies between 1 and 1000),
  cents_per_copy integer check (cents_per_copy is null or cents_per_copy between 0 and 10000),
  amount_cents integer check (amount_cents is null or amount_cents >= 0),
  sale_number integer check (sale_number is null or sale_number >= 1),
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  created_at timestamptz not null default now(),
  unique (stripe_session_id, role),
  -- A sharer credit names no body; a body's credit names no sharer. Either may
  -- later be empty, when that body or sharer is removed.
  check (role = 'sharer' or sharer_id is null),
  check (role <> 'sharer' or partner_id is null)
);

create index if not exists sale_credits_by_partner on public.sale_credits(partner_id, created_at desc) where partner_id is not null;
create index if not exists sale_credits_by_sharer on public.sale_credits(sharer_id, created_at desc) where sharer_id is not null;
create index if not exists sale_credits_newest on public.sale_credits(created_at desc, id desc);
-- Two orders for one sharer at once cannot both take the same sale number: the
-- second write fails, Stripe retries it, and it is numbered again.
create unique index if not exists sale_credits_sharer_number on public.sale_credits(sharer_id, sale_number) where role = 'sharer';

alter table public.credit_rates enable row level security;
alter table public.sale_credits enable row level security;
revoke all on public.credit_rates, public.sale_credits from anon, authenticated;
grant all on public.credit_rates, public.sale_credits to service_role;

notify pgrst, 'reload schema';

commit;
