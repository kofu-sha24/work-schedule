-- 勤務表づくり: テーブルと権限の設定
-- Supabase の SQL Editor に貼り付けて、一度だけ実行してください。
--
-- 考え方
-- - 職員はログインしない。職員ごとの推測できない専用URL（access_token）で本人を確認する
-- - 職員は表を直接読み書きできない。下の3つの関数だけを通して、自分の希望だけを読み書きできる
-- - 管理者は Supabase Auth でログインし、admins 表に登録された人だけが全員分を見られる

create extension if not exists pgcrypto;

-- ユニット
create table if not exists public.units (
  id text primary key,
  name text not null,
  residents integer not null check (residents >= 0)
);

-- 職員
create table if not exists public.staff (
  id text primary key,
  name text not null,
  unit_id text not null,
  role text not null check (role in ('介護職員', '看護職員', '管理栄養士', '生活相談員', '介護支援専門員', '機能訓練指導員')),
  employment text not null check (employment in ('常勤', '非常勤')),
  qualification text not null,
  is_unit_leader boolean not null default false,
  can_night_shift boolean not null default false,
  target_days integer not null default 20,
  sort_order integer not null default 0,
  -- 職員ごとの専用URLに使う。推測できないランダムな値
  access_token uuid not null unique default gen_random_uuid()
);

-- 管理者（Supabase Auth のユーザーのうち、管理画面を見てよい人）
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

-- 希望
create table if not exists public.shift_requests (
  staff_id text not null references public.staff (id) on delete cascade,
  period text not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  -- {"10": "off", "15": "unavailable"} の形。キーは日付、値は希望の種類
  days jsonb not null default '{}'::jsonb check (jsonb_typeof(days) = 'object'),
  comment text not null default '' check (char_length(comment) <= 500),
  submitted_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (staff_id, period)
);

-- ログイン中のユーザーが管理者かどうか
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- 表への権限。ログインした人には読む権限だけを渡し、実際に読める行は下の RLS で絞る。
-- （新しい Supabase のプロジェクトでは、表の権限が自動では付かないため明示する）
grant select on public.units, public.staff, public.shift_requests, public.admins to authenticated;
revoke all on public.units, public.staff, public.shift_requests, public.admins from anon;

-- 行レベルセキュリティ（RLS）: 許可したものだけ読める
alter table public.units enable row level security;
alter table public.staff enable row level security;
alter table public.admins enable row level security;
alter table public.shift_requests enable row level security;

drop policy if exists "admins read units" on public.units;
create policy "admins read units" on public.units
  for select to authenticated using (public.is_admin());

drop policy if exists "admins read staff" on public.staff;
create policy "admins read staff" on public.staff
  for select to authenticated using (public.is_admin());

drop policy if exists "admins read requests" on public.shift_requests;
create policy "admins read requests" on public.shift_requests
  for select to authenticated using (public.is_admin());

drop policy if exists "read own admin row" on public.admins;
create policy "read own admin row" on public.admins
  for select to authenticated using (user_id = auth.uid());

-- ここから、職員が専用URLから使う関数

-- 専用URLの持ち主を返す（見つからなければ0行）
create or replace function public.get_staff_by_token(p_token uuid)
returns table (
  id text,
  name text,
  unit_id text,
  role text,
  employment text,
  can_night_shift boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.name, s.unit_id, s.role, s.employment, s.can_night_shift
  from public.staff s
  where s.access_token = p_token;
$$;

-- 専用URLの持ち主の、対象月の希望を返す
create or replace function public.get_request_by_token(p_token uuid, p_period text)
returns table (days jsonb, comment text, submitted_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select r.days, r.comment, r.submitted_at
  from public.shift_requests r
  join public.staff s on s.id = r.staff_id
  where s.access_token = p_token and r.period = p_period;
$$;

-- 専用URLの持ち主として、対象月の希望を提出する（出し直しは上書き）
create or replace function public.submit_request(
  p_token uuid,
  p_period text,
  p_days jsonb,
  p_comment text
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff_id text;
  v_key text;
  v_value text;
  v_now timestamptz := now();
begin
  select id into v_staff_id from public.staff where access_token = p_token;
  if v_staff_id is null then
    raise exception 'このURLは無効です' using errcode = 'P0001';
  end if;

  if p_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception '対象月の形式が正しくありません' using errcode = 'P0001';
  end if;

  if jsonb_typeof(p_days) <> 'object' then
    raise exception '希望の形式が正しくありません' using errcode = 'P0001';
  end if;

  for v_key, v_value in select key, value #>> '{}' from jsonb_each(p_days) loop
    if v_key !~ '^([1-9]|[12][0-9]|3[01])$' then
      raise exception '日付が正しくありません: %', v_key using errcode = 'P0001';
    end if;
    if v_value not in ('off', 'unavailable', 'noNight') then
      raise exception '希望の種類が正しくありません: %', v_value using errcode = 'P0001';
    end if;
  end loop;

  insert into public.shift_requests (staff_id, period, days, comment, submitted_at, updated_at)
  values (v_staff_id, p_period, p_days, left(coalesce(p_comment, ''), 500), v_now, v_now)
  on conflict (staff_id, period) do update
    set days = excluded.days,
        comment = excluded.comment,
        submitted_at = excluded.submitted_at,
        updated_at = excluded.updated_at;

  return v_now;
end;
$$;

-- 関数を呼べる人を絞る
revoke execute on function public.get_staff_by_token(uuid) from public;
revoke execute on function public.get_request_by_token(uuid, text) from public;
revoke execute on function public.submit_request(uuid, text, jsonb, text) from public;
revoke execute on function public.is_admin() from public;
grant execute on function public.get_staff_by_token(uuid) to anon, authenticated;
grant execute on function public.get_request_by_token(uuid, text) to anon, authenticated;
grant execute on function public.submit_request(uuid, text, jsonb, text) to anon, authenticated;
grant execute on function public.is_admin() to authenticated;

-- ここから段階2で追加（勤務表の保存）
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

-- ここから段階5で追加（管理者による希望の代理入力）。内容は supabase/admin-requests.sql と同じ
alter table public.shift_requests
  add column if not exists entered_by text not null default 'staff'
  check (entered_by in ('staff', 'admin'));

-- 本人の提出（専用URL）。出し直したら entered_by を 'staff' に戻す
create or replace function public.submit_request(
  p_token uuid,
  p_period text,
  p_days jsonb,
  p_comment text
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_staff_id text;
  v_key text;
  v_value text;
  v_now timestamptz := now();
begin
  select id into v_staff_id from public.staff where access_token = p_token;
  if v_staff_id is null then
    raise exception 'このURLは無効です' using errcode = 'P0001';
  end if;

  if p_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception '対象月の形式が正しくありません' using errcode = 'P0001';
  end if;

  if jsonb_typeof(p_days) <> 'object' then
    raise exception '希望の形式が正しくありません' using errcode = 'P0001';
  end if;

  for v_key, v_value in select key, value #>> '{}' from jsonb_each(p_days) loop
    if v_key !~ '^([1-9]|[12][0-9]|3[01])$' then
      raise exception '日付が正しくありません: %', v_key using errcode = 'P0001';
    end if;
    if v_value not in ('off', 'unavailable', 'noNight') then
      raise exception '希望の種類が正しくありません: %', v_value using errcode = 'P0001';
    end if;
  end loop;

  insert into public.shift_requests (staff_id, period, days, comment, submitted_at, updated_at, entered_by)
  values (v_staff_id, p_period, p_days, left(coalesce(p_comment, ''), 500), v_now, v_now, 'staff')
  on conflict (staff_id, period) do update
    set days = excluded.days,
        comment = excluded.comment,
        submitted_at = excluded.submitted_at,
        updated_at = excluded.updated_at,
        entered_by = 'staff';

  return v_now;
end;
$$;

-- 管理者が職員の代わりに希望を入れる
create or replace function public.admin_submit_request(
  p_staff_id text,
  p_period text,
  p_days jsonb,
  p_comment text
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_value text;
  v_now timestamptz := now();
begin
  if not public.is_admin() then
    raise exception '管理者だけが使えます' using errcode = 'P0001';
  end if;

  if not exists (select 1 from public.staff where id = p_staff_id) then
    raise exception '職員が見つかりません' using errcode = 'P0001';
  end if;

  if p_period !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then
    raise exception '対象月の形式が正しくありません' using errcode = 'P0001';
  end if;

  if jsonb_typeof(p_days) <> 'object' then
    raise exception '希望の形式が正しくありません' using errcode = 'P0001';
  end if;

  for v_key, v_value in select key, value #>> '{}' from jsonb_each(p_days) loop
    if v_key !~ '^([1-9]|[12][0-9]|3[01])$' then
      raise exception '日付が正しくありません: %', v_key using errcode = 'P0001';
    end if;
    if v_value not in ('off', 'unavailable', 'noNight') then
      raise exception '希望の種類が正しくありません: %', v_value using errcode = 'P0001';
    end if;
  end loop;

  insert into public.shift_requests (staff_id, period, days, comment, submitted_at, updated_at, entered_by)
  values (p_staff_id, p_period, p_days, left(coalesce(p_comment, ''), 500), v_now, v_now, 'admin')
  on conflict (staff_id, period) do update
    set days = excluded.days,
        comment = excluded.comment,
        submitted_at = excluded.submitted_at,
        updated_at = excluded.updated_at,
        entered_by = 'admin';

  return v_now;
end;
$$;

revoke execute on function public.admin_submit_request(text, text, jsonb, text) from public;
revoke execute on function public.admin_submit_request(text, text, jsonb, text) from anon;
grant execute on function public.admin_submit_request(text, text, jsonb, text) to authenticated;

-- ここから段階6（publish.sql と同じ内容）
alter table public.schedules
  add column if not exists published_cells jsonb
  check (published_cells is null or jsonb_typeof(published_cells) = 'object');
alter table public.schedules add column if not exists published_at timestamptz;

-- 専用URLの持ち主の、公開済みの勤務（今月以降）を返す
create or replace function public.get_published_shifts(p_token uuid)
returns table (period text, shifts jsonb, published_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select sc.period, coalesce(sc.published_cells -> s.id, '{}'::jsonb), sc.published_at
  from public.staff s
  join public.schedules sc on sc.published_at is not null
  where s.access_token = p_token
    and sc.period >= to_char(now() at time zone 'Asia/Tokyo', 'YYYY-MM')
  order by sc.period;
$$;

revoke execute on function public.get_published_shifts(uuid) from public;
grant execute on function public.get_published_shifts(uuid) to anon, authenticated;

-- ここから「職員」タブ（staff-admin.sql と同じ内容）
alter table public.units add column if not exists sort_order integer not null default 0;

alter table public.staff add column if not exists position text not null default '';
alter table public.staff add column if not exists retired_at timestamptz;

alter table public.staff drop constraint if exists staff_name_length;
alter table public.staff add constraint staff_name_length check (char_length(name) between 1 and 30);
alter table public.staff drop constraint if exists staff_position_length;
alter table public.staff add constraint staff_position_length check (char_length(position) <= 30);
alter table public.staff drop constraint if exists staff_target_days_range;
alter table public.staff add constraint staff_target_days_range check (target_days between 0 and 31);
alter table public.units drop constraint if exists units_name_length;
alter table public.units add constraint units_name_length check (char_length(name) between 1 and 20);
alter table public.units drop constraint if exists units_residents_range;
alter table public.units add constraint units_residents_range check (residents between 0 and 30);

-- 管理者が書けるようにする
grant insert, update on public.staff to authenticated;
grant insert, update, delete on public.units to authenticated;

drop policy if exists "admins insert staff" on public.staff;
create policy "admins insert staff" on public.staff
  for insert to authenticated with check (public.is_admin());

drop policy if exists "admins update staff" on public.staff;
create policy "admins update staff" on public.staff
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admins insert units" on public.units;
create policy "admins insert units" on public.units
  for insert to authenticated with check (public.is_admin());

drop policy if exists "admins update units" on public.units;
create policy "admins update units" on public.units
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admins delete units" on public.units;
create policy "admins delete units" on public.units
  for delete to authenticated using (
    public.is_admin()
    and not exists (select 1 from public.staff s where s.unit_id = units.id and s.retired_at is null)
  );

-- 専用URLの持ち主を返す。退職した人は返さない。ユニットの名前も返す（画面から名前を変えられるため）
drop function if exists public.get_staff_by_token(uuid);
create function public.get_staff_by_token(p_token uuid)
returns table (
  id text,
  name text,
  unit_id text,
  unit_name text,
  role text,
  employment text,
  can_night_shift boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.name, s.unit_id, u.name, s.role, s.employment, s.can_night_shift
  from public.staff s
  left join public.units u on u.id = s.unit_id
  where s.access_token = p_token and s.retired_at is null;
$$;

revoke execute on function public.get_staff_by_token(uuid) from public;
grant execute on function public.get_staff_by_token(uuid) to anon, authenticated;

-- 退職した人の希望は受け付けない（本人の提出も、管理者の代理入力も）
create or replace function public.reject_retired_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.staff where id = new.staff_id and retired_at is not null) then
    raise exception 'この職員は退職扱いのため、希望を受け付けられません' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists reject_retired_request on public.shift_requests;
create trigger reject_retired_request
  before insert or update on public.shift_requests
  for each row execute function public.reject_retired_request();

-- ここから「相性」（staff-pairs.sql と同じ内容）

create table if not exists public.staff_pairs (
  id text primary key,
  staff_a text not null references public.staff(id) on delete cascade,
  staff_b text not null references public.staff(id) on delete cascade,
  strength text not null default 'prefer' check (strength in ('must', 'prefer')),
  note text not null default '' check (char_length(note) <= 100),
  created_at timestamptz not null default now(),
  check (staff_a <> staff_b)
);

-- 同じ2人の組み合わせを二重に登録しない（A-B と B-A も同じとみなす）
create unique index if not exists staff_pairs_unique_pair
  on public.staff_pairs (least(staff_a, staff_b), greatest(staff_a, staff_b));

alter table public.staff_pairs enable row level security;

revoke all on public.staff_pairs from anon;
grant select, insert, update, delete on public.staff_pairs to authenticated;

drop policy if exists "admins read pairs" on public.staff_pairs;
create policy "admins read pairs" on public.staff_pairs
  for select to authenticated using (public.is_admin());

drop policy if exists "admins insert pairs" on public.staff_pairs;
create policy "admins insert pairs" on public.staff_pairs
  for insert to authenticated with check (public.is_admin());

drop policy if exists "admins update pairs" on public.staff_pairs;
create policy "admins update pairs" on public.staff_pairs
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admins delete pairs" on public.staff_pairs;
create policy "admins delete pairs" on public.staff_pairs
  for delete to authenticated using (public.is_admin());

-- ここから「月ごとの勤務日数の目安」（monthly-target.sql と同じ内容）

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
