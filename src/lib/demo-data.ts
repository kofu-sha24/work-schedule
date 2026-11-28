import type { Facility, Staff } from "./types";

/**
 * デモ用の架空施設。
 * ユニット型特養・4ユニット・入所者40人を想定している。
 * 調理は外部委託を想定し、調理員はこの施設の勤務表には含めない
 * （委託先の会社が自社でシフトを組むため）。
 * 施設長・医師（嘱託）・事務員も勤務表の対象外としている。
 * 実在の施設・人物とは関係ありません。
 */
const staff: Staff[] = [
  // ひまわりユニット
  { id: "s01", name: "青木 美咲", unitId: "u1", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: true, canNightShift: true, targetDays: 21 },
  { id: "s02", name: "石井 大輔", unitId: "u1", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  { id: "s03", name: "上田 さくら", unitId: "u1", role: "介護職員", employment: "常勤", qualification: "実務者研修", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  { id: "s25", name: "内田 涼", unitId: "u1", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  { id: "s04", name: "江口 和子", unitId: "u1", role: "介護職員", employment: "非常勤", qualification: "初任者研修", isUnitLeader: false, canNightShift: false, targetDays: 12 },
  // さくらユニット
  { id: "s05", name: "大西 健太", unitId: "u2", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: true, canNightShift: true, targetDays: 21 },
  { id: "s06", name: "加藤 由美", unitId: "u2", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  { id: "s07", name: "木村 翔", unitId: "u2", role: "介護職員", employment: "常勤", qualification: "初任者研修", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  { id: "s26", name: "岡本 千尋", unitId: "u2", role: "介護職員", employment: "常勤", qualification: "実務者研修", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  { id: "s08", name: "久保 真理", unitId: "u2", role: "介護職員", employment: "非常勤", qualification: "無資格", isUnitLeader: false, canNightShift: false, targetDays: 10 },
  // もみじユニット
  { id: "s09", name: "小林 直子", unitId: "u3", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: true, canNightShift: true, targetDays: 21 },
  { id: "s10", name: "佐藤 亮", unitId: "u3", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  { id: "s11", name: "鈴木 彩", unitId: "u3", role: "介護職員", employment: "常勤", qualification: "実務者研修", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  { id: "s27", name: "清水 誠一", unitId: "u3", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  { id: "s12", name: "田中 恵子", unitId: "u3", role: "介護職員", employment: "非常勤", qualification: "介護福祉士", isUnitLeader: false, canNightShift: true, targetDays: 14 },
  // つばきユニット
  { id: "s13", name: "中村 拓也", unitId: "u4", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: true, canNightShift: true, targetDays: 21 },
  { id: "s14", name: "西田 優花", unitId: "u4", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  { id: "s15", name: "野口 誠", unitId: "u4", role: "介護職員", employment: "常勤", qualification: "初任者研修", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  { id: "s28", name: "高橋 舞", unitId: "u4", role: "介護職員", employment: "常勤", qualification: "初任者研修", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  { id: "s16", name: "橋本 明美", unitId: "u4", role: "介護職員", employment: "非常勤", qualification: "初任者研修", isUnitLeader: false, canNightShift: false, targetDays: 12 },
  // 看護（施設全体）
  { id: "s17", name: "林 紀子", unitId: "nurse", role: "看護職員", employment: "常勤", qualification: "看護師", isUnitLeader: false, canNightShift: false, targetDays: 21 },
  { id: "s18", name: "藤田 聡", unitId: "nurse", role: "看護職員", employment: "常勤", qualification: "看護師", isUnitLeader: false, canNightShift: false, targetDays: 21 },
  { id: "s19", name: "松本 陽子", unitId: "nurse", role: "看護職員", employment: "非常勤", qualification: "准看護師", isUnitLeader: false, canNightShift: false, targetDays: 12 },
  // 遊軍（どのユニットにも入る）
  { id: "s20", name: "山口 隆", unitId: "float", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  // その他の職種（日勤中心。配置基準の3:1には数えない）
  { id: "s21", name: "森 早苗", unitId: "other", role: "管理栄養士", employment: "常勤", qualification: "管理栄養士", isUnitLeader: false, canNightShift: false, targetDays: 21 },
  { id: "s22", name: "吉田 浩二", unitId: "other", role: "生活相談員", employment: "常勤", qualification: "社会福祉士", isUnitLeader: false, canNightShift: false, targetDays: 21 },
  { id: "s23", name: "渡辺 里美", unitId: "other", role: "介護支援専門員", employment: "常勤", qualification: "介護支援専門員", isUnitLeader: false, canNightShift: false, targetDays: 21 },
  { id: "s24", name: "和田 修", unitId: "other", role: "機能訓練指導員", employment: "非常勤", qualification: "理学療法士", isUnitLeader: false, canNightShift: false, targetDays: 12 },
];

export const demoFacility: Facility = {
  name: "特別養護老人ホーム みどりの丘（架空）",
  shortName: "みどりの丘",
  type: "ユニット型特養",
  units: [
    { id: "u1", name: "ひまわり", residents: 10 },
    { id: "u2", name: "さくら", residents: 10 },
    { id: "u3", name: "もみじ", residents: 10 },
    { id: "u4", name: "つばき", residents: 10 },
  ],
  staff,
};

/** サイトのタイトル（「施設名 シフト」）。施設を変えればタイトルも変わる */
export const siteTitle = `${demoFacility.shortName} シフト`;

/** 所属の表示名。ユニット以外の所属（看護・遊軍）も含む */
export function groupName(unitId: string): string {
  if (unitId === "nurse") return "看護";
  if (unitId === "float") return "遊軍";
  if (unitId === "other") return "その他の職種";
  const unit = demoFacility.units.find((u) => u.id === unitId);
  return unit ? `${unit.name}ユニット` : unitId;
}

export const groupOrder = [...demoFacility.units.map((u) => u.id), "nurse", "float", "other"];

export function findStaff(id: string): Staff | undefined {
  return demoFacility.staff.find((s) => s.id === id);
}
