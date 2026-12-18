-- Families credited to a church (N4)
--
-- A family who reaches the free kit through a church's own link (/c/<code>,
-- the QR on its handbill) is saved with that church on its kit request. The
-- shares on its orders come in a later part (N6); this records who brought it.
-- If a church is removed, its families stay, without a church.
--
-- Safe to re-run; run after 20261218_partners_confirm.sql.

begin;

alter table public.campaign_votes
  add column if not exists partner_id uuid references public.partners(id) on delete set null;

create index if not exists campaign_votes_by_partner on public.campaign_votes(partner_id) where partner_id is not null;

notify pgrst, 'reload schema';

commit;
