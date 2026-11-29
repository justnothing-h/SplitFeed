-- ============================================================================
-- SplitFeed Phase 4: Linked UPI IDs on Profiles & Friends
-- ============================================================================

alter table public.profiles add column if not exists upi_id text;
alter table public.friends add column if not exists upi_id text;
