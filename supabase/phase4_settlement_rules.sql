-- ============================================================================
-- SplitFeed Phase 4: Cash Settlement Ownership Enforcement
-- Only the person being paid (payee / creditor) can record a Cash settlement.
-- ============================================================================

create or replace function public.create_expense_with_splits(
  p_title text,
  p_category text,
  p_expense_type text,
  p_expense_date date,
  p_expense_time text,
  p_total_paise integer,
  p_split_mode text,
  p_paid_by_is_you boolean,
  p_paid_by_friend_id uuid default null,
  p_recipient_is_you boolean default null,
  p_recipient_friend_id uuid default null,
  p_splits jsonb default '[]'::jsonb,
  p_expense_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_expense_id uuid;
  v_paid_by_user_id uuid;
  v_recipient_user_id uuid;
  v_split_sum integer := 0;
  v_item jsonb;
  v_item_is_you boolean;
  v_item_friend_id uuid;
  v_item_user_id uuid;
  v_item_amount integer;
  v_is_edit boolean := false;
  v_old_total_paise integer;
  v_old_title text;
  v_actor_name text;
  v_action text;
  v_summary text;
  v_notif_title text;
  v_notif_msg text;
  v_audit_id uuid;
  v_time_label text;
  v_target_uid uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_total_paise is null or p_total_paise <= 0 then
    raise exception 'total_paise must be positive';
  end if;

  if p_expense_type not in ('solo', 'split', 'settlement') then
    raise exception 'Invalid expense_type: %', p_expense_type;
  end if;

  -- Ownership of a Cash settlement belongs solely to the person being paid (payee)
  if p_expense_type = 'settlement'
     and p_paid_by_is_you is true
     and coalesce(p_title, '') ilike '%(Cash)%' then
    raise exception 'Ownership of a cash payment belongs solely to the person being paid.';
  end if;

  if p_expense_type <> 'settlement' then
    select coalesce(sum((elem ->> 'amount_paise')::integer), 0)
    into v_split_sum
    from jsonb_array_elements(coalesce(p_splits, '[]'::jsonb)) as elem;

    if v_split_sum <> p_total_paise then
      raise exception 'Split sum (%) does not match total_paise (%)', v_split_sum, p_total_paise;
    end if;
  end if;

  select coalesce(p.display_name, 'Friend') into v_actor_name
  from public.profiles p
  where p.id = v_uid;

  v_time_label := coalesce(
    nullif(btrim(p_expense_time), ''),
    to_char(now() at time zone 'Asia/Kolkata', 'FMHH12:MI AM')
  );

  if p_paid_by_is_you then
    v_paid_by_user_id := v_uid;
  elsif p_paid_by_friend_id is not null then
    select f.linked_user_id into v_paid_by_user_id
    from public.friends f
    where f.id = p_paid_by_friend_id;
  end if;

  if p_recipient_is_you is true then
    v_recipient_user_id := v_uid;
  elsif p_recipient_friend_id is not null then
    select f.linked_user_id into v_recipient_user_id
    from public.friends f
    where f.id = p_recipient_friend_id;
  end if;

  if p_expense_id is not null then
    select e.total_paise, e.title
    into v_old_total_paise, v_old_title
    from public.expenses e
    where e.id = p_expense_id
      and public.is_expense_participant(e.id, v_uid);

    if not found then
      raise exception 'Expense not found or access denied';
    end if;

    v_is_edit := true;

    update public.expenses
    set
      title = btrim(p_title),
      category = p_category,
      expense_type = p_expense_type,
      expense_date = p_expense_date,
      expense_time = p_expense_time,
      total_paise = p_total_paise,
      split_mode = p_split_mode,
      paid_by_user_id = v_paid_by_user_id,
      paid_by_friend_id = case when p_paid_by_is_you then null else p_paid_by_friend_id end,
      recipient_user_id = v_recipient_user_id,
      recipient_friend_id = case when p_recipient_is_you is true then null else p_recipient_friend_id end
    where id = p_expense_id
    returning id into v_expense_id;

    delete from public.expense_splits where expense_id = v_expense_id;
  else
    insert into public.expenses (
      created_by, title, category, expense_type, expense_date, expense_time,
      total_paise, split_mode,
      paid_by_user_id, paid_by_friend_id,
      recipient_user_id, recipient_friend_id
    ) values (
      v_uid, btrim(p_title), p_category, p_expense_type, p_expense_date, p_expense_time,
      p_total_paise, p_split_mode,
      v_paid_by_user_id, case when p_paid_by_is_you then null else p_paid_by_friend_id end,
      v_recipient_user_id, case when p_recipient_is_you is true then null else p_recipient_friend_id end
    )
    returning id into v_expense_id;
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_splits, '[]'::jsonb))
  loop
    v_item_is_you := coalesce((v_item ->> 'is_you')::boolean, false);
    v_item_friend_id := nullif(v_item ->> 'friend_id', '')::uuid;
    v_item_amount := (v_item ->> 'amount_paise')::integer;

    if v_item_is_you then
      v_item_user_id := v_uid;
      v_item_friend_id := null;
    else
      v_item_user_id := null;
      if v_item_friend_id is not null then
        select f.linked_user_id into v_item_user_id
        from public.friends f
        where f.id = v_item_friend_id;
      end if;
    end if;

    insert into public.expense_splits (expense_id, user_id, friend_id, amount_paise)
    values (v_expense_id, v_item_user_id, v_item_friend_id, v_item_amount);
  end loop;

  -- Append Immutable Activity Audit Log
  if p_expense_type = 'settlement' then
    v_action := 'settled';
    v_summary := 'Settled by ' || v_actor_name || ' (' || public.format_paise_inr(p_total_paise) || ') at ' || v_time_label;
    v_notif_title := '🤝 Settlement Recorded';
    v_notif_msg := v_actor_name || ' recorded a settlement of ' || public.format_paise_inr(p_total_paise) || ' (' || btrim(p_title) || ').';
  elsif v_is_edit then
    v_action := 'edited';
    v_summary := 'Edited by ' || v_actor_name || ' from ' || public.format_paise_inr(v_old_total_paise) || ' to ' || public.format_paise_inr(p_total_paise) || ' at ' || to_char(now() at time zone 'Asia/Kolkata', 'FMHH12:MI AM');
    v_notif_title := '✏️ Split Edited';
    v_notif_msg := v_actor_name || ' edited "' || btrim(p_title) || '" from ' || public.format_paise_inr(v_old_total_paise) || ' to ' || public.format_paise_inr(p_total_paise) || '.';
  else
    v_action := 'created';
    v_summary := 'Created by ' || v_actor_name || ' (' || public.format_paise_inr(p_total_paise) || ') at ' || v_time_label;
    v_notif_title := '⚡ New Split Added';
    v_notif_msg := v_actor_name || ' added "' || btrim(p_title) || '" for ' || public.format_paise_inr(p_total_paise) || '.';
  end if;

  if p_expense_type <> 'solo' then
    insert into public.expense_audit_logs (
      expense_id, expense_snapshot_id, actor_user_id, actor_name,
      action, summary_text, old_total_paise, new_total_paise
    ) values (
      v_expense_id, v_expense_id, v_uid, v_actor_name,
      v_action, v_summary, v_old_total_paise, p_total_paise
    )
    returning id into v_audit_id;

    -- Notify all other linked participants
    for v_target_uid in
      select distinct u_id
      from (
        select s.user_id as u_id from public.expense_splits s where s.expense_id = v_expense_id and s.user_id is not null
        union
        select v_paid_by_user_id as u_id
        union
        select v_recipient_user_id as u_id
      ) participants
      where u_id is not null and u_id <> v_uid
    loop
      insert into public.expense_notifications (
        recipient_user_id, actor_user_id, actor_name,
        expense_id, audit_log_id, action, title, message, amount_paise
      ) values (
        v_target_uid, v_uid, v_actor_name,
        v_expense_id, v_audit_id, v_action, v_notif_title, v_notif_msg, p_total_paise
      );
    end loop;
  end if;

  return jsonb_build_object(
    'expense_id', v_expense_id,
    'total_paise', p_total_paise,
    'audit_id', v_audit_id,
    'status', 'ok'
  );
end;
$$;
