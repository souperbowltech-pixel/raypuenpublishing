-- Checks for the personal share links migration (20261220_sharers.sql).
--
-- Run this whole file in the Supabase SQL editor AFTER the migration. It writes
-- test rows inside one transaction and rolls everything back at the end, so
-- nothing is left behind. Success prints "sharers checks: all passed"; any
-- failure stops with the check's name. It works whether or not Ray has already
-- added the real General Conference.

begin;

do $$
declare
  gc uuid; nad uuid; pu uuid; conf uuid; ch uuid; s uuid; v uuid;
  failed boolean;
begin
  select id into gc from partners where level = 'general_conference';
  if gc is null then
    insert into partners (name, level, code) values ('Check General Conference', 'general_conference', 'CHKHAAA2') returning id into gc;
  end if;
  insert into partners (name, level, parent_id, code) values ('Check Division', 'division', gc, 'CHKHAAA3') returning id into nad;
  insert into partners (name, level, parent_id, code) values ('Check Union', 'union', nad, 'CHKHAAA4') returning id into pu;
  insert into partners (name, level, parent_id, code) values ('Check Conference', 'conference', pu, 'CHKHAAA5') returning id into conf;
  insert into partners (name, level, parent_id, code) values ('Check Church', 'church', conf, 'CHKHAAA6') returning id into ch;

  insert into sharers (code, name, email, partner_id, confirm_token_hash, confirm_expires_at)
    values ('CHKSHAR2', 'Check Sharer', 'check.sharer@example.invalid', ch, repeat('e', 64), now() + interval '30 days')
    returning id into s;

  -- (a) one row per email
  begin
    insert into sharers (code, name, email) values ('CHKSHAR3', 'Check Again', 'check.sharer@example.invalid');
    failed := false;
  exception when unique_violation then failed := true; end;
  if not failed then raise exception 'check a failed: an email was registered twice'; end if;

  -- (b) emails in lower case only, codes in the code alphabet only, names of 2 to 60
  begin insert into sharers (code, name, email) values ('CHKSHAR4', 'Check Case', 'Check.Case@Example.invalid'); failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check b1 failed: a mixed case email was accepted'; end if;
  begin insert into sharers (code, name, email) values ('chk-1', 'Check Code', 'check.code@example.invalid'); failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check b2 failed: a malformed code was accepted'; end if;
  begin insert into sharers (code, name, email) values ('CHKSHAR5', 'A', 'check.name@example.invalid'); failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check b3 failed: a one letter name was accepted'; end if;

  -- (c) a confirmed sharer cannot hold a confirm token
  begin update sharers set confirmed_at = now() where id = s; failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check c failed: a confirmed sharer kept its token'; end if;
  update sharers set confirmed_at = now(), confirm_token_hash = null, confirm_expires_at = null where id = s;

  -- (d) a kit request can carry its sharer; removing the church or the sharer keeps the request
  insert into campaign_votes (submission_id, fingerprint, character, first_name, email, source, sharer_id)
    values (gen_random_uuid(), repeat('d', 64), 'sunny', 'Check', 'check.family.s@example.invalid', 'direct', s)
    returning id into v;
  delete from partners where id = ch;
  if (select partner_id from sharers where id = s) is not null then raise exception 'check d1 failed: the sharer still points at a removed church'; end if;
  delete from sharers where id = s;
  if not exists (select 1 from campaign_votes where id = v) then raise exception 'check d2 failed: the family was removed with its sharer'; end if;
  if (select sharer_id from campaign_votes where id = v) is not null then raise exception 'check d3 failed: the family still points at a removed sharer'; end if;

  -- (e) row security is on, and the public keys can neither read nor write sharers
  if not (select relrowsecurity from pg_class where oid = 'public.sharers'::regclass) then
    raise exception 'check e1 failed: row level security is off on sharers';
  end if;
  if has_table_privilege('anon', 'public.sharers', 'select') or has_table_privilege('authenticated', 'public.sharers', 'select')
     or has_table_privilege('anon', 'public.sharers', 'insert') or has_table_privilege('authenticated', 'public.sharers', 'insert')
     or has_table_privilege('anon', 'public.sharers', 'update') or has_table_privilege('authenticated', 'public.sharers', 'update')
     or has_table_privilege('anon', 'public.sharers', 'delete') or has_table_privilege('authenticated', 'public.sharers', 'delete') then
    raise exception 'check e2 failed: a public role can read or change sharers';
  end if;

  raise notice 'sharers checks: all passed';
end $$;

rollback;
