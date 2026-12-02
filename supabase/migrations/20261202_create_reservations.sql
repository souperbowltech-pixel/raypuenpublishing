-- Book reservations from puenpublishing.com while card payments are in test mode
--
-- Until Stripe is switched to live, a parent cannot pay on the site. The book
-- pages show a "Reserve your copy" form in place of the buy box, and every
-- reservation lands here. Ray reads them in /admin and can download them as CSV.
--
-- One row per parent and book: reserving the same book again with the same
-- email updates that row (name, copies) instead of adding a duplicate.
-- notified_at is for the email sent when ordering opens; it stays null until then.
--
-- Only the server writes and reads this table (service role). Row level
-- security is on with no policies, so the public anon key can do neither.
--
-- Safe to re-run.

create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  email text not null check (char_length(email) between 3 and 254),
  book text not null check (book in ('geezy-book-1', 'neighborhood-book-1')),
  copies integer not null check (copies between 1 and 10),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  notified_at timestamptz,
  constraint reservations_email_book_key unique (email, book)
);

-- The admin list reads newest first, a page at a time, with the id breaking ties.
create index if not exists idx_reservations_created_at_id
  on public.reservations (created_at desc, id desc);

alter table public.reservations enable row level security;

-- Belt and braces next to RLS: the public keys get no grant at all.
revoke all on public.reservations from anon, authenticated;
