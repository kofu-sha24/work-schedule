-- 勤務日数の目安を月ごとに決める
-- Supabase の SQL Editor に貼り付けて、一度だけ実行してください（何度実行しても大丈夫です）。
--
-- 考え方
-- - 常勤: その月の日数 − その月の公休数。公休数は月ごとに勤務表の画面で決める（schedules.days_off）
--   決めていない月（null）は、その月の土日と祝日の数を使う（アプリ側で計算）
-- - 非常勤: 週の勤務日数（staff.weekly_days）× その月の日数 ÷ 7
-- - これまでの target_days（1か月の目安）は残すが、使わない。weekly_days が空の人は target_days から近い値を出す

alter table public.staff add column if not exists weekly_days integer;
alter table public.staff drop constraint if exists staff_weekly_days_range;
alter table public.staff add constraint staff_weekly_days_range check (weekly_days is null or weekly_days between 1 and 6);

-- いま登録されている人は、これまでの「1か月の目安」から週の日数を出しておく（例: 12日 → 週3日、21日 → 週5日）
update public.staff
  set weekly_days = least(6, greatest(1, round(target_days * 7 / 30.0)))
  where weekly_days is null;

alter table public.schedules add column if not exists days_off integer;
alter table public.schedules drop constraint if exists schedules_days_off_range;
alter table public.schedules add constraint schedules_days_off_range check (days_off is null or days_off between 0 and 20);
