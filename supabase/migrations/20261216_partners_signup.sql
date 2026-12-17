-- Sign up links for the church network (N2)
--
-- Every body's code becomes a public link: /join/<code>. A body one level down
-- registers itself through it and lands under the link's owner. Bodies that
-- register themselves are 'pending'; Ray's own entries are 'confirmed'. A
-- pending body's link works at once, but nothing is paid to it until it is
-- confirmed (the confirm click and the shares come in later parts).
--
-- list_partners and partner_line now also return code and status, so the admin
-- page can show each body's link. Their return type changes, so they are
-- dropped and made again. Safe to re-run; run after 20261214_create_partners.sql.

begin;

alter table public.partners
  add column if not exists status text not null default 'confirmed'
    check (status in ('confirmed', 'pending'));

drop function if exists public.list_partners(uuid, text, uuid, integer);
create function public.list_partners(
  p_parent uuid, p_after_name text default null, p_after_id uuid default null, p_limit integer default 50
)
returns table (
  id uuid, name text, level text, parent_id uuid, countries text[],
  contact_name text, contact_email text, created_at timestamptz, child_count bigint, sort_name text,
  code text, status text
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
             (select count(*) from public.partners c where c.parent_id = p.id), lower(p.name), p.code, p.status
        from public.partners p
       where p.parent_id is null
         and (p_after_name is null or (lower(p.name), p.id) > (p_after_name, p_after_id))
       order by lower(p.name), p.id
       limit page;
  else
    return query
      select p.id, p.name, p.level, p.parent_id, p.countries, p.contact_name, p.contact_email, p.created_at,
             (select count(*) from public.partners c where c.parent_id = p.id), lower(p.name), p.code, p.status
        from public.partners p
       where p.parent_id = p_parent
         and (p_after_name is null or (lower(p.name), p.id) > (p_after_name, p_after_id))
       order by lower(p.name), p.id
       limit page;
  end if;
end $$;

drop function if exists public.partner_line(uuid);
create function public.partner_line(p_id uuid)
returns table (
  id uuid, name text, level text, parent_id uuid, countries text[],
  contact_name text, contact_email text, created_at timestamptz, child_count bigint, depth integer,
  code text, status text
)
language sql stable set search_path = public as $$
  with recursive line as (
    select p.*, 0 as depth from public.partners p where p.id = p_id
    union all
    select p.*, line.depth + 1 from public.partners p join line on p.id = line.parent_id where line.depth < 5
  )
  select l.id, l.name, l.level, l.parent_id, l.countries, l.contact_name, l.contact_email, l.created_at,
         (select count(*) from public.partners c where c.parent_id = l.id), l.depth, l.code, l.status
    from line l
   order by l.depth desc
$$;

revoke all on function public.list_partners(uuid, text, uuid, integer), public.partner_line(uuid)
  from public, anon, authenticated;
grant execute on function public.list_partners(uuid, text, uuid, integer), public.partner_line(uuid)
  to service_role;

-- The functions' shapes changed: tell the API layer to read them again now.
notify pgrst, 'reload schema';

commit;
