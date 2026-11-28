-- 勤務表づくり: 勤務表を保存する表（段階2で追加）
-- schema.sql を実行済みのプロジェクトで、SQL Editor に貼り付けて一度だけ実行してください。
-- これから新しく作る場合は schema.sql に同じ内容が入っているので不要です。

create table if not exists public.schedules (
  period text primary key check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  -- {"s01": {"1": "early", "2": "night"}, ...} の形。職員ID → 日付 → 勤務の種類
  cells jsonb not null default '{}'::jsonb check (jsonb_typeof(cells) = 'object'),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

grant select, insert, update on public.schedules to authenticated;
revoke all on public.schedules from anon;

alter table public.schedules enable row level security;

drop policy if exists "admins read schedules" on public.schedules;
create policy "admins read schedules" on public.schedules
  for select to authenticated using (public.is_admin());

drop policy if exists "admins insert schedules" on public.schedules;
create policy "admins insert schedules" on public.schedules
  for insert to authenticated with check (public.is_admin());

drop policy if exists "admins update schedules" on public.schedules;
create policy "admins update schedules" on public.schedules
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
