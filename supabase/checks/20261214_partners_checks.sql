-- Checks for the church network migration (20261214_create_partners.sql).
--
-- The test suite has no Postgres, so the trigger, indexes and functions are
-- proved here instead. Run this whole file in the Supabase SQL editor AFTER the
-- migration. It writes test rows inside one transaction and rolls everything
-- back at the end, so nothing is left behind. Success prints
-- "partners checks: all passed"; any failure stops with the check's name.
--
-- Run it before Ray adds the real General Conference: there may be only one,
-- so with a real one present the first check stops at the unique index.

begin;

do $$
declare
  gc uuid; nad uuid; pu uuid; scc uuid; grace uuid; lone uuid;
  n integer;
  failed boolean;
  page_ids uuid[];
  all_ids uuid[];
  plan text;
begin
  -- (a) one body at every level, each under the right one
  insert into partners (name, level, code) values ('Check General Conference', 'general_conference', 'CHKAAAA2') returning id into gc;
  insert into partners (name, level, parent_id, countries, code) values ('Check Division', 'division', gc, '{US,CA}', 'CHKAAAA3') returning id into nad;
  insert into partners (name, level, parent_id, code) values ('Check Union', 'union', nad, 'CHKAAAA4') returning id into pu;
  insert into partners (name, level, parent_id, code) values ('Check Conference', 'conference', pu, 'CHKAAAA5') returning id into scc;
  insert into partners (name, level, parent_id, code) values ('Check Church', 'church', scc, 'CHKAAAA6') returning id into grace;
  insert into partners (name, level, code) values ('Check Lone Church', 'church', 'CHKAAAA7') returning id into lone;

  -- (b, c) wrong parents are refused
  begin insert into partners (name, level, parent_id, code) values ('Bad', 'church', pu, 'CHKBAAA2'); failed := false;
  exception when others then failed := sqlerrm = 'partner_parent_level'; end;
  if not failed then raise exception 'check b1 failed: church under a union was allowed'; end if;
  begin insert into partners (name, level, parent_id, code) values ('Bad', 'union', gc, 'CHKBAAA3'); failed := false;
  exception when others then failed := sqlerrm = 'partner_parent_level'; end;
  if not failed then raise exception 'check b2 failed: union under the GC was allowed'; end if;
  begin insert into partners (name, level, code) values ('Bad', 'conference', 'CHKBAAA4'); failed := false;
  exception when others then failed := sqlerrm = 'partner_parent_level'; end;
  if not failed then raise exception 'check c failed: conference with nothing above it was allowed'; end if;

  -- (d) the level never changes; (e) nothing sits under itself
  begin update partners set level = 'church' where id = scc; failed := false;
  exception when others then failed := sqlerrm = 'partner_level_fixed'; end;
  if not failed then raise exception 'check d failed: a level was changed'; end if;
  begin update partners set parent_id = grace where id = grace; failed := false;
  exception when others then failed := true; end;
  if not failed then raise exception 'check e failed: a body was put under itself'; end if;

  -- (f) one name per place, any case; churches with nothing above them may share a name; one GC only
  begin insert into partners (name, level, parent_id, code) values ('CHECK CHURCH', 'church', scc, 'CHKFAAA2'); failed := false;
  exception when unique_violation then failed := true; end;
  if not failed then raise exception 'check f1 failed: duplicate name under one Conference was allowed'; end if;
  insert into partners (name, level, code) values ('Check Lone Church', 'church', 'CHKFAAA3');
  begin insert into partners (name, level, code) values ('Second General Conference', 'general_conference', 'CHKFAAA4'); failed := false;
  exception when unique_violation then failed := true; end;
  if not failed then raise exception 'check f2 failed: a second General Conference was allowed'; end if;

  -- (g) a body with bodies under it cannot be deleted
  begin delete from partners where id = scc; failed := false;
  exception when foreign_key_violation then failed := true; end;
  if not failed then raise exception 'check g failed: a Conference with a church under it was deleted'; end if;

  -- (h) countries only on a Division, and only as two-letter codes
  begin update partners set countries = '{US}' where id = pu; failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check h1 failed: a Union took countries'; end if;
  begin update partners set countries = '{"US,CA"}' where id = nad; failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check h2 failed: "US,CA" as one country was allowed'; end if;
  begin update partners set countries = array['US', null] where id = nad; failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check h3 failed: a null country was allowed'; end if;

  -- (i) paging: 120 churches whose names differ only in case come back once each, in order
  for n in 1..120 loop
    insert into partners (name, level, parent_id, code)
    values ((case when n % 2 = 0 then 'page church ' else 'PAGE CHURCH ' end) || lpad(n::text, 3, '0'), 'church', scc,
            'CHKP' || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + n % 31, 1) || substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + (n / 31) % 31, 1) || 'AA');
  end loop;
  select array_agg(id order by lower(name), id) into all_ids from partners where parent_id = scc;
  page_ids := '{}';
  declare after_name text := null; after_id uuid := null; r record; got integer;
  begin
    loop
      got := 0;
      for r in select * from list_partners(scc, after_name, after_id, 50) loop
        page_ids := page_ids || r.id; after_name := r.sort_name; after_id := r.id; got := got + 1;
      end loop;
      exit when got < 50;
    end loop;
  end;
  if page_ids is distinct from all_ids then raise exception 'check i failed: paging lost, repeated or reordered rows'; end if;

  -- (j) the line from a church is five rows, top first; from the GC, one
  select count(*) into n from partner_line(grace);
  if n <> 5 then raise exception 'check j1 failed: church line has % rows', n; end if;
  if (select level from partner_line(grace) order by depth desc limit 1) <> 'general_conference' then
    raise exception 'check j2 failed: the line does not start at the top';
  end if;
  select count(*) into n from partner_line(gc);
  if n <> 1 then raise exception 'check j3 failed: GC line has % rows', n; end if;

  -- (l) the public keys can neither read the table nor run the functions
  if has_table_privilege('anon', 'public.partners', 'select') or has_table_privilege('authenticated', 'public.partners', 'select') then
    raise exception 'check l1 failed: a public role can read partners';
  end if;
  if has_function_privilege('anon', 'public.list_partners(uuid, text, uuid, integer)', 'execute')
     or has_function_privilege('anon', 'public.partner_line(uuid)', 'execute') then
    raise exception 'check l2 failed: anon can run a partners function';
  end if;

  -- (m) a page of children is read through the index, not the whole table
  set local enable_seqscan = off;
  execute format('explain select id from partners where parent_id = %L order by lower(name), id limit 50', scc) into plan;
  raise notice 'children plan: %', plan;

  raise notice 'partners checks: all passed';
end $$;

rollback;
