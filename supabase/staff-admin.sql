-- 職員とユニットを管理画面から追加・変更する（「職員」タブ）
-- Supabase の SQL Editor に貼り付けて、一度だけ実行してください（何度実行しても大丈夫です）。
--
-- 考え方
-- - 職員は消さずに「退職」（retired_at）にする。前の月の勤務表や公平性の集計を残すため
-- - 役職（position）は自由に書ける欄。ユニットリーダーかどうか（is_unit_leader）は配置基準のために別に持つ
-- - 書けるのは管理者だけ（RLS）。職員を消す権限は渡さない。ユニットは消せる（在籍者がいないことは画面で確かめる）
-- - 退職した人の専用URLは使えなくする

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
