-- 確定した勤務表を職員に公開する（段階6で追加）
-- Supabase の SQL Editor に貼り付けて、一度だけ実行してください（何度実行しても大丈夫です）。
--
-- 考え方
-- - 管理者が「確定して職員に公開」を押したときの勤務表を published_cells に写しておく。
--   公開したあとに勤務表を直しても、もう一度公開するまで職員には前の内容が見える（作りかけを見せない）
-- - 職員はログインしないので、専用URLのトークンで本人を確かめる関数を通して読む。
--   返すのは本人の行だけで、ほかの職員の勤務は返さない
-- - 見せるのは今月以降の月だけ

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
