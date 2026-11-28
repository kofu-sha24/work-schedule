-- 勤務表づくり: デモ施設のデータ（架空）
-- schema.sql を実行したあとに、SQL Editor で実行してください。何度実行しても同じ状態になります。

insert into public.units (id, name, residents) values
  ('u1', 'ひまわり', 10),
  ('u2', 'さくら', 10),
  ('u3', 'もみじ', 10),
  ('u4', 'つばき', 10)
on conflict (id) do update set name = excluded.name, residents = excluded.residents;

insert into public.staff (id, name, unit_id, role, employment, qualification, is_unit_leader, can_night_shift, target_days, sort_order) values
  ('s01', '青木 美咲', 'u1', '介護職員', '常勤', '介護福祉士', true, true, 21, 1),
  ('s02', '石井 大輔', 'u1', '介護職員', '常勤', '介護福祉士', false, true, 21, 2),
  ('s03', '上田 さくら', 'u1', '介護職員', '常勤', '実務者研修', false, true, 21, 3),
  ('s04', '江口 和子', 'u1', '介護職員', '非常勤', '初任者研修', false, false, 12, 4),
  ('s05', '大西 健太', 'u2', '介護職員', '常勤', '介護福祉士', true, true, 21, 5),
  ('s06', '加藤 由美', 'u2', '介護職員', '常勤', '介護福祉士', false, true, 21, 6),
  ('s07', '木村 翔', 'u2', '介護職員', '常勤', '初任者研修', false, true, 21, 7),
  ('s08', '久保 真理', 'u2', '介護職員', '非常勤', '無資格', false, false, 10, 8),
  ('s09', '小林 直子', 'u3', '介護職員', '常勤', '介護福祉士', true, true, 21, 9),
  ('s10', '佐藤 亮', 'u3', '介護職員', '常勤', '介護福祉士', false, true, 21, 10),
  ('s11', '鈴木 彩', 'u3', '介護職員', '常勤', '実務者研修', false, true, 21, 11),
  ('s12', '田中 恵子', 'u3', '介護職員', '非常勤', '介護福祉士', false, true, 14, 12),
  ('s13', '中村 拓也', 'u4', '介護職員', '常勤', '介護福祉士', true, true, 21, 13),
  ('s14', '西田 優花', 'u4', '介護職員', '常勤', '介護福祉士', false, true, 21, 14),
  ('s15', '野口 誠', 'u4', '介護職員', '常勤', '初任者研修', false, true, 21, 15),
  ('s16', '橋本 明美', 'u4', '介護職員', '非常勤', '初任者研修', false, false, 12, 16),
  ('s17', '林 紀子', 'nurse', '看護職員', '常勤', '看護師', false, false, 21, 17),
  ('s18', '藤田 聡', 'nurse', '看護職員', '常勤', '看護師', false, false, 21, 18),
  ('s19', '松本 陽子', 'nurse', '看護職員', '非常勤', '准看護師', false, false, 12, 19),
  ('s20', '山口 隆', 'float', '介護職員', '常勤', '介護福祉士', false, true, 21, 20),
  ('s21', '森 早苗', 'other', '管理栄養士', '常勤', '管理栄養士', false, false, 21, 21),
  ('s22', '吉田 浩二', 'other', '生活相談員', '常勤', '社会福祉士', false, false, 21, 22),
  ('s23', '渡辺 里美', 'other', '介護支援専門員', '常勤', '介護支援専門員', false, false, 21, 23),
  ('s24', '和田 修', 'other', '機能訓練指導員', '非常勤', '理学療法士', false, false, 12, 24)
on conflict (id) do update set
  name = excluded.name,
  unit_id = excluded.unit_id,
  role = excluded.role,
  employment = excluded.employment,
  qualification = excluded.qualification,
  is_unit_leader = excluded.is_unit_leader,
  can_night_shift = excluded.can_night_shift,
  target_days = excluded.target_days,
  sort_order = excluded.sort_order;
