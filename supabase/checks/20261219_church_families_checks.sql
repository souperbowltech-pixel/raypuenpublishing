-- Checks for the church families migration (20261219_church_families.sql).
--
-- Run this whole file in the Supabase SQL editor AFTER the migration. It writes
-- test rows inside one transaction and rolls everything back at the end, so
-- nothing is left behind. Success prints "church families checks: all passed";
-- any failure stops with the check's name. It works whether or not Ray has
-- already added the real General Conference.

begin;

do $$
declare
  gc uuid; nad uuid; pu uuid; conf uuid; ch uuid; v uuid;
begin
  select id into gc from partners where level = 'general_conference';
  if gc is null then
    insert into partners (name, level, code) values ('Check General Conference', 'general_conference', 'CHKFAAA2') returning id into gc;
  end if;
  insert into partners (name, level, parent_id, code) values ('Check Division', 'division', gc, 'CHKFAAA3') returning id into nad;
  insert into partners (name, level, parent_id, code) values ('Check Union', 'union', nad, 'CHKFAAA4') returning id into pu;
  insert into partners (name, level, parent_id, code) values ('Check Conference', 'conference', pu, 'CHKFAAA5') returning id into conf;
  insert into partners (name, level, parent_id, code) values ('Check Church', 'church', conf, 'CHKFAAA6') returning id into ch;

  -- (a) a kit request can carry its church
  insert into campaign_votes (submission_id, fingerprint, character, first_name, email, source, partner_id)
    values (gen_random_uuid(), repeat('c', 64), 'sunny', 'Check', 'check.family@example.invalid', 'church', ch)
    returning id into v;
  if (select partner_id from campaign_votes where id = v) <> ch then raise exception 'check a failed: church not saved'; end if;

  -- (b) removing the church keeps the family, without a church
  delete from partners where id = ch;
  if not exists (select 1 from campaign_votes where id = v) then raise exception 'check b1 failed: the family was removed with its church'; end if;
  if (select partner_id from campaign_votes where id = v) is not null then raise exception 'check b2 failed: the family still points at a removed church'; end if;

  -- (c) the public keys still cannot read kit requests
  if has_table_privilege('anon', 'public.campaign_votes', 'select') or has_table_privilege('authenticated', 'public.campaign_votes', 'select') then
    raise exception 'check c failed: a public role can read campaign_votes';
  end if;

  raise notice 'church families checks: all passed';
end $$;

rollback;
