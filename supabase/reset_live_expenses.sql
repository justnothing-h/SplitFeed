-- ============================================================================
-- SplitFeed: Reset ALL Live Expense Values to ₹0
-- Preserves all user profiles (9) and friend links (16).
-- Clears expenses, splits, immutable audit logs, and notifications cleanly.
-- Run this in Supabase SQL Editor:
--   https://supabase.com/dashboard/project/ttfeucxpmtjqatqzhmjs/sql/new
-- ============================================================================

begin;

-- Temporarily pause append-only trigger so FK cleanup & reset can complete cleanly
alter table public.expense_audit_logs disable trigger trg_audit_immutable_update;

delete from public.expense_notifications;
delete from public.expense_audit_logs;
delete from public.expense_splits;
delete from public.expenses;

alter table public.expense_audit_logs enable trigger trg_audit_immutable_update;

commit;

-- Verify counts (only profiles & friends should remain non-zero)
select
  (select count(*) from public.profiles) as profiles_count,
  (select count(*) from public.friends) as friends_count,
  (select count(*) from public.expenses) as expenses_count,
  (select count(*) from public.expense_splits) as splits_count,
  (select count(*) from public.expense_audit_logs) as audit_logs_count,
  (select count(*) from public.expense_notifications) as notifications_count;
