-- 職員どうしの「相性」（同じ時間に入れたくない組み合わせ）
-- Supabase の SQL Editor に貼り付けて、一度だけ実行してください（何度実行しても大丈夫です）。
--
-- 考え方
-- - 相性は人間関係にかかわる情報なので、管理者だけが見て書ける（職員の専用URLからは読めない）
-- - strength: must＝必ず重ねない（ルール）、prefer＝なるべく重ねない（できれば避ける）
-- - 職員を退職扱いにしても組み合わせは残す（戻したときにそのまま使える）。自動作成では在籍者だけを見る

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
