-- Personal share links (N5)
--
-- Anyone can register at /share. They are emailed a confirm link; once they
-- confirm, they get their own link (/s/<code>) and handbill, and only then
-- does the link work. Until then the row is pending, and registering the same
-- email again replaces its name, so a stranger cannot fix someone else's name.
-- Only the SHA-256 of a confirm token is stored, as for partners (N3).
--
-- A family who reaches the free kit through a confirmed sharer's link is saved
-- with that sharer. Sales, the two-sale rule and money come in later parts.
-- If a sharer is removed, their families stay, without a sharer.
--
-- Safe to re-run; run after 20261219_church_families.sql.

begin;

create table if not exists public.sharers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$'),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  email text not null unique check (email = lower(btrim(email)) and char_length(email) between 3 and 254),
  partner_id uuid references public.partners(id) on delete set null,
  confirm_token_hash text unique check (confirm_token_hash is null or confirm_token_hash ~ '^[0-9a-f]{64}$'),
  confirm_expires_at timestamptz,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  check (confirm_token_hash is null or confirmed_at is null)
);

create index if not exists sharers_newest on public.sharers(created_at desc, id desc);
create index if not exists sharers_by_partner on public.sharers(partner_id) where partner_id is not null;

alter table public.sharers enable row level security;
revoke all on public.sharers from anon, authenticated;
grant all on public.sharers to service_role;

alter table public.campaign_votes
  add column if not exists sharer_id uuid references public.sharers(id) on delete set null;

create index if not exists campaign_votes_by_sharer on public.campaign_votes(sharer_id) where sharer_id is not null;

notify pgrst, 'reload schema';

commit;
