-- 段階5で追加: 管理者が職員の代わりに希望を入れる
-- Supabase の SQL Editor に貼り付けて、一度だけ実行してください（何度実行しても大丈夫です）。
--
-- 考え方
-- - 希望を入れた人（本人か管理者か）を entered_by に残し、画面で区別できるようにする
-- - 管理者も表を直接は書き換えない。admin_submit_request 関数の中で管理者かどうかと値の形を確かめてから書く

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
