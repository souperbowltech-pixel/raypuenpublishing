-- Checks for the one click confirm migration (20261218_partners_confirm.sql).
--
-- Run this whole file in the Supabase SQL editor AFTER the migration. It writes
-- test rows inside one transaction and rolls everything back at the end, so
-- nothing is left behind. Success prints "partners confirm checks: all passed";
-- any failure stops with the check's name. It works whether or not Ray has
-- already added the real General Conference (only one may exist).

begin;

do $$
declare
  gc uuid; nad uuid; ied uuid; pu uuid;
  failed boolean;
  h1 text := repeat('a', 64);
  h2 text := repeat('b', 64);
begin
  select id into gc from partners where level = 'general_conference';
  if gc is null then
    insert into partners (name, level, code) values ('Check General Conference', 'general_conference', 'CHKCAAA2') returning id into gc;
  end if;
  insert into partners (name, level, parent_id, code, status, confirm_token_hash, confirm_expires_at)
    values ('Check Division', 'division', gc, 'CHKCAAA3', 'pending', h1, now() + interval '30 days') returning id into nad;

  -- (a) a token can be used by one body only
  begin
    insert into partners (name, level, parent_id, code, status, confirm_token_hash)
      values ('Check Division Two', 'division', gc, 'CHKCAAA4', 'pending', h1);
    failed := false;
  exception when unique_violation then failed := true; end;
  if not failed then raise exception 'check a failed: two bodies share a confirm token'; end if;

  -- (b) a confirmed body cannot hold a token
  begin update partners set status = 'confirmed' where id = nad; failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check b failed: a confirmed body kept its token'; end if;

  -- (c) confirming clears the token in the same update
  update partners set status = 'confirmed', confirmed_at = now(), confirm_token_hash = null, confirm_expires_at = null where id = nad;
  if (select confirm_token_hash from partners where id = nad) is not null then raise exception 'check c failed: token not cleared'; end if;

  -- (d) only a hash shape is stored, never a raw token
  begin
    insert into partners (name, level, parent_id, code, status, confirm_token_hash)
      values ('Check Union', 'union', nad, 'CHKCAAA5', 'pending', 'CF-not-a-hash');
    failed := false;
  exception when check_violation then failed := true; end;
  if not failed then raise exception 'check d failed: a raw token was accepted'; end if;

  -- (e) moving a pending body under another parent clears its token; other edits keep it
  insert into partners (name, level, parent_id, code) values ('Check Division Three', 'division', gc, 'CHKCAAA7') returning id into ied;
  insert into partners (name, level, parent_id, code, status, confirm_token_hash, confirm_expires_at)
    values ('Check Union', 'union', nad, 'CHKCAAA6', 'pending', h2, now() + interval '30 days') returning id into pu;
  update partners set contact_name = 'Someone' where id = pu;
  if (select confirm_token_hash from partners where id = pu) is null then raise exception 'check e1 failed: an edit cleared the token'; end if;
  update partners set parent_id = ied where id = pu;
  if (select confirm_token_hash from partners where id = pu) is not null then raise exception 'check e2 failed: a move kept the token'; end if;

  -- (f) the public keys still cannot read the table or run the new function
  if has_table_privilege('anon', 'public.partners', 'select') or has_table_privilege('authenticated', 'public.partners', 'select') then
    raise exception 'check f1 failed: a public role can read partners';
  end if;
  if has_function_privilege('anon', 'public.partners_clear_confirm_on_move()', 'execute')
     or has_function_privilege('authenticated', 'public.partners_clear_confirm_on_move()', 'execute') then
    raise exception 'check f2 failed: a public role can run the move trigger function';
  end if;

  -- (g) no confirmed row anywhere still holds a token
  if exists (select 1 from partners where status = 'confirmed' and confirm_token_hash is not null) then
    raise exception 'check g failed: a confirmed row holds a token';
  end if;

  raise notice 'partners confirm checks: all passed';
end $$;

rollback;
