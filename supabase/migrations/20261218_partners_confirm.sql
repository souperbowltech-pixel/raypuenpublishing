-- One click confirm for the church network (N3)
--
-- A body that signs up through a link is 'pending'. The body above it gets an
-- email with a confirm link; Ray can also confirm from /admin/partners.
--
-- Only the SHA-256 of the link's token is stored, so reading this table cannot
-- confirm anything. A token is used once and lasts 30 days; after that Ray
-- confirms by hand. Only a pending body can carry one, and moving a body under
-- another parent clears it.
--
-- Safe to re-run; run after 20261216_partners_signup.sql.

begin;

alter table public.partners
  add column if not exists confirm_token_hash text unique
    check (confirm_token_hash is null or confirm_token_hash ~ '^[0-9a-f]{64}$'),
  add column if not exists confirm_expires_at timestamptz,
  add column if not exists confirmed_at timestamptz;

alter table public.partners drop constraint if exists partners_token_only_when_pending;
alter table public.partners add constraint partners_token_only_when_pending
  check (confirm_token_hash is null or status = 'pending');

-- A confirm link is for the body above at the time of the sign up. If Ray moves
-- a pending body under another parent, the old link stops working, so nobody
-- vouches for a place they were never asked about.
create or replace function public.partners_clear_confirm_on_move()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.parent_id is distinct from old.parent_id then
    new.confirm_token_hash := null;
    new.confirm_expires_at := null;
  end if;
  return new;
end $$;

revoke all on function public.partners_clear_confirm_on_move() from public, anon, authenticated;

drop trigger if exists partners_clear_confirm_on_move on public.partners;
create trigger partners_clear_confirm_on_move
  before update of parent_id on public.partners
  for each row execute function public.partners_clear_confirm_on_move();

notify pgrst, 'reload schema';

commit;
