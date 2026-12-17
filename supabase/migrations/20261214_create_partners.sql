-- The church network: one row per church body, each under the body above it
--
-- Every sale will later be credited up a line of five levels: General
-- Conference (world), Division (e.g. North America, US and Canada), Union,
-- Conference, and the local church or school. This table holds the bodies and
-- who sits above whom. Ray adds and edits them by hand on /admin/partners;
-- sign-up links (which also write here) come later.
--
-- A parent must be exactly the level above, so a loop is impossible. The one
-- exception Ray asked for: a church may have no Conference above it (a church
-- of another denomination). A level never changes once saved.
--
-- countries is the Division's territory as two-letter codes ({US,CA}). It is
-- data, not code, so a new Division needs no release. Empty on other levels.
--
-- code is a random public handle for the links to come; it is never guessed
-- from the name.
--
-- Only the server reads and writes (service role). Safe to re-run until
-- 20261216_partners_signup.sql has run; after that, run only 20261216 again
-- (it changes the two functions' return shape, which this file cannot replace).

begin;

create table if not exists public.partners (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and char_length(name) between 2 and 120),
  level text not null check (level in ('general_conference', 'division', 'union', 'conference', 'church')),
  parent_id uuid references public.partners(id) on delete restrict,
  countries text[] not null default '{}'
    -- Every element exactly two capital letters: the joined text has that shape
    -- and its length adds up, so 'US,CA' as one element or a null cannot slip in.
    check (
      array_position(countries, null) is null
      and array_to_string(countries, ',') ~ '^([A-Z]{2}(,[A-Z]{2})*)?$'
      and char_length(array_to_string(countries, '')) = 2 * cardinality(countries)
    ),
  code text not null unique check (code ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$'),
  contact_name text check (contact_name is null or char_length(contact_name) between 1 and 100),
  contact_email text check (contact_email is null or char_length(contact_email) between 3 and 254),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint partners_countries_division_only check (level = 'division' or cardinality(countries) = 0)
);

-- One name per level under the same parent, whatever the letter case. Churches
-- with nothing above them may share a name: two "Grace Community Church"es in
-- different towns are not the same place.
create unique index if not exists partners_unique_name
  on public.partners (parent_id, level, lower(name)) where parent_id is not null;

-- There is one General Conference: every line ends there.
create unique index if not exists partners_one_general_conference
  on public.partners ((true)) where level = 'general_conference';

-- Search by part of a name, without reading the whole table.
create extension if not exists pg_trgm with schema extensions;
create index if not exists partners_name_trgm
  on public.partners using gin (name extensions.gin_trgm_ops);

-- The admin page lists a body's children by name, a page at a time.
create index if not exists partners_children_by_name
  on public.partners (parent_id, lower(name), id);

-- The parent rule, enforced here as well as in the app, so no writer can skip it.
create or replace function public.partners_check_parent()
returns trigger language plpgsql set search_path = public as $$
declare
  expected text := case new.level
    when 'division' then 'general_conference'
    when 'union' then 'division'
    when 'conference' then 'union'
    when 'church' then 'conference'
  end;
  parent_level text;
begin
  if tg_op = 'UPDATE' and new.level <> old.level then
    raise exception 'partner_level_fixed' using errcode = 'P0001';
  end if;
  if new.parent_id is null then
    if new.level in ('general_conference', 'church') then
      new.updated_at := now();
      return new;
    end if;
    raise exception 'partner_parent_level' using errcode = 'P0001';
  end if;
  if new.level = 'general_conference' then
    raise exception 'partner_parent_level' using errcode = 'P0001';
  end if;
  select level into parent_level from public.partners where id = new.parent_id;
  -- A missing parent is left to the foreign key, which names it plainly.
  if parent_level is not null and parent_level <> expected then
    raise exception 'partner_parent_level' using errcode = 'P0001';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists partners_check_parent on public.partners;
create trigger partners_check_parent
  before insert or update on public.partners
  for each row execute function public.partners_check_parent();

-- One page of a body's children (or of the top, for p_parent null), by name,
-- each with how many bodies sit directly under it. One query, not one per row.
-- sort_name is the key the next page starts after, lowered by Postgres itself.
create or replace function public.list_partners(
  p_parent uuid, p_after_name text default null, p_after_id uuid default null, p_limit integer default 50
)
returns table (
  id uuid, name text, level text, parent_id uuid, countries text[],
  contact_name text, contact_email text, created_at timestamptz, child_count bigint, sort_name text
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
             (select count(*) from public.partners c where c.parent_id = p.id), lower(p.name)
        from public.partners p
       where p.parent_id is null
         and (p_after_name is null or (lower(p.name), p.id) > (p_after_name, p_after_id))
       order by lower(p.name), p.id
       limit page;
  else
    return query
      select p.id, p.name, p.level, p.parent_id, p.countries, p.contact_name, p.contact_email, p.created_at,
             (select count(*) from public.partners c where c.parent_id = p.id), lower(p.name)
        from public.partners p
       where p.parent_id = p_parent
         and (p_after_name is null or (lower(p.name), p.id) > (p_after_name, p_after_id))
       order by lower(p.name), p.id
       limit page;
  end if;
end $$;

-- A body and the line above it, top first (at most five rows).
create or replace function public.partner_line(p_id uuid)
returns table (
  id uuid, name text, level text, parent_id uuid, countries text[],
  contact_name text, contact_email text, created_at timestamptz, child_count bigint, depth integer
)
language sql stable set search_path = public as $$
  with recursive line as (
    select p.*, 0 as depth from public.partners p where p.id = p_id
    union all
    select p.*, line.depth + 1 from public.partners p join line on p.id = line.parent_id where line.depth < 5
  )
  select l.id, l.name, l.level, l.parent_id, l.countries, l.contact_name, l.contact_email, l.created_at,
         (select count(*) from public.partners c where c.parent_id = l.id), l.depth
    from line l
   order by l.depth desc
$$;

alter table public.partners enable row level security;
revoke all on public.partners from anon, authenticated;
grant all on public.partners to service_role;

revoke all on function public.list_partners(uuid, text, uuid, integer), public.partner_line(uuid),
  public.partners_check_parent() from public, anon, authenticated;
grant execute on function public.list_partners(uuid, text, uuid, integer), public.partner_line(uuid)
  to service_role;

commit;
