-- "Ordering is open": one email to every parent who reserved a book
--
-- While card payments were in test mode, parents reserved instead of buying,
-- in two places: the Reserve form (public.reservations) and the Christmas
-- campaign (public.campaign_votes.reserved_quantity, NC Book 1). When live
-- payments open, Ray presses a button on /admin and each of those parents gets
-- one email. This outbox merges both lists into one row per email address, so
-- nobody is written to twice, and a parent already emailed is never emailed
-- again however often the list is prepared.
--
-- Sending follows the campaign outbox (20261122): rows are leased with
-- skip locked, retried with backoff, and given up after 5 attempts. A row whose
-- send started but whose outcome was never recorded (the server died between
-- the email and the database) is parked as "unknown" and never sent again by
-- itself: Ray checks it by hand, because a blind retry could email twice.
--
-- Only the server reads and writes (service role). Safe to re-run.

begin;

create table if not exists public.ordering_notices (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(trim(email)) and char_length(email) between 3 and 254),
  first_name text not null check (char_length(first_name) between 1 and 100),
  -- Book key to copies, e.g. {"neighborhood-book-1": 2}.
  books jsonb not null check (jsonb_typeof(books) = 'object'),
  created_at timestamptz not null default now(),
  attempts integer not null default 0 check (attempts between 0 and 5),
  next_attempt_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  sent_at timestamptz,
  -- 'in-flight' while a send runs; the provider's reason after a failed one.
  last_failure text,
  check ((lease_token is null) = (lease_until is null))
);

create index if not exists ordering_notices_due on public.ordering_notices(next_attempt_at, id)
  where sent_at is null and attempts < 5;

alter table public.ordering_notices enable row level security;
revoke all on public.ordering_notices from anon, authenticated;
grant all on public.ordering_notices to service_role;

-- Everyone who reserved and has not withdrawn, one row per email and book.
-- The campaign keeps a real first name, so it is preferred for the greeting;
-- the Reserve form keeps a full name, of which only the first word is used.
create or replace view public.ordering_notice_sources as
  select email, first_name, book, copies, preference from (
    select lower(trim(email)) as email, split_part(trim(name), ' ', 1) as first_name, book, copies, 1 as preference
      from public.reservations
    union all
    select email, first_name, 'neighborhood-book-1', reserved_quantity, 0
      from public.campaign_votes
      where reserved_quantity is not null and revoked_at is null
  ) s;
revoke all on public.ordering_notice_sources from anon, authenticated;
grant select on public.ordering_notice_sources to service_role;

-- Fill the outbox from both lists. A row that has never been tried is brought
-- up to date (books added, a withdrawn reservation removed); a row already
-- tried or sent is left exactly as it is, so a retry always sends the same
-- message under the same provider key. Returns how many rows are waiting.
create or replace function public.prepare_ordering_notices()
returns integer language plpgsql set search_path = public as $$
declare waiting integer;
begin
  -- Withdrawn before any attempt: never email them.
  delete from public.ordering_notices o
    where o.sent_at is null and o.attempts = 0 and o.lease_token is null
      and not exists (select 1 from public.ordering_notice_sources s where s.email = o.email);

  with per_book as (
    -- The larger figure when one parent reserved the same book in both places.
    select email, book, max(copies) as copies from public.ordering_notice_sources group by email, book
  ),
  names as (
    select distinct on (email) email, first_name from public.ordering_notice_sources
      order by email, preference, first_name
  ),
  per_email as (
    select p.email, n.first_name, jsonb_object_agg(p.book, p.copies) as books
      from per_book p join names n using (email) group by p.email, n.first_name
  )
  insert into public.ordering_notices (email, first_name, books)
    select email, first_name, books from per_email
  on conflict (email) do update
    set books = excluded.books, first_name = excluded.first_name
    where public.ordering_notices.sent_at is null
      and public.ordering_notices.attempts = 0
      and public.ordering_notices.lease_token is null;

  select count(*) into waiting from public.ordering_notices
    where sent_at is null and attempts < 5 and coalesce(last_failure, '') <> 'in-flight';
  return waiting;
end $$;

-- Up to p_limit due rows (at most 5: a batch must finish inside one request).
-- A row is only claimed while its parent is still in a source list. A row left
-- 'in-flight' by a send that never reported back is not claimed again.
create or replace function public.claim_ordering_notices(p_limit integer default 5)
returns setof jsonb language plpgsql set search_path = public as $$
declare job public.ordering_notices;
begin
  for job in select o.* from public.ordering_notices o
    where o.sent_at is null and o.attempts < 5 and o.next_attempt_at <= now()
      and (o.lease_until is null or o.lease_until < now())
      and coalesce(o.last_failure, '') <> 'in-flight'
      and exists (select 1 from public.ordering_notice_sources s where s.email = o.email)
    order by o.next_attempt_at, o.id limit greatest(1, least(coalesce(p_limit, 5), 5))
    for update of o skip locked
  loop
    update public.ordering_notices set lease_token = gen_random_uuid(),
      lease_until = now() + interval '2 minutes', attempts = attempts + 1, last_failure = 'in-flight'
      where id = job.id returning * into job;
    return next jsonb_build_object('id', job.id, 'lease', job.lease_token, 'attempts', job.attempts,
      'email', job.email, 'firstName', job.first_name, 'books', job.books);
  end loop;
end $$;

create or replace function public.finish_ordering_notice(p_id uuid, p_lease uuid, p_sent boolean, p_failure text default null)
returns boolean language plpgsql set search_path = public as $$
declare touched integer; sent_to text;
begin
  update public.ordering_notices set
    sent_at = case when p_sent then now() else null end,
    last_failure = case when p_sent then null else left(coalesce(nullif(p_failure, 'in-flight'), 'error'), 40) end,
    next_attempt_at = case when p_sent then next_attempt_at else now() + make_interval(mins => (power(2, attempts))::integer) end,
    lease_token = null, lease_until = null
    where id = p_id and lease_token = p_lease and sent_at is null
    returning email into sent_to;
  get diagnostics touched = row_count;
  if touched = 1 and p_sent then
    update public.reservations set notified_at = now() where lower(trim(email)) = sent_to and notified_at is null;
  end if;
  return touched = 1;
end $$;

-- Counts for /admin. "unknown": a send started and never reported back.
create or replace function public.ordering_notice_summary()
returns jsonb language sql set search_path = public as $$
  select jsonb_build_object(
    'waiting', (select count(*) from public.ordering_notices
      where sent_at is null and attempts < 5 and coalesce(last_failure, '') <> 'in-flight'),
    'sent', (select count(*) from public.ordering_notices where sent_at is not null),
    'failed', (select count(*) from public.ordering_notices
      where sent_at is null and attempts >= 5 and coalesce(last_failure, '') <> 'in-flight'),
    'unknown', (select count(*) from public.ordering_notices
      where sent_at is null and last_failure = 'in-flight' and lease_until < now()));
$$;

-- The addresses Ray has to follow up by hand: gave up, or outcome unknown.
create or replace function public.ordering_notice_problems()
returns setof jsonb language sql set search_path = public as $$
  select jsonb_build_object('email', email, 'reason', last_failure, 'attempts', attempts)
    from public.ordering_notices
    where sent_at is null and (
      (attempts >= 5 and coalesce(last_failure, '') <> 'in-flight')
      or (last_failure = 'in-flight' and lease_until < now()))
    order by email limit 200;
$$;

revoke all on function public.prepare_ordering_notices(), public.claim_ordering_notices(integer),
  public.finish_ordering_notice(uuid, uuid, boolean, text), public.ordering_notice_summary(),
  public.ordering_notice_problems()
  from public, anon, authenticated;
grant execute on function public.prepare_ordering_notices(), public.claim_ordering_notices(integer),
  public.finish_ordering_notice(uuid, uuid, boolean, text), public.ordering_notice_summary(),
  public.ordering_notice_problems()
  to service_role;

commit;
