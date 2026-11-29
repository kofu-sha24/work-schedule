/** 雇用形態 */
export type Employment = "常勤" | "非常勤";

/** 資格。配置基準のチェックに使う */
export type Qualification =
  | "看護師"
  | "准看護師"
  | "介護福祉士"
  | "実務者研修"
  | "初任者研修"
  | "無資格"
  | "管理栄養士"
  | "社会福祉士"
  | "介護支援専門員"
  | "理学療法士";

/**
 * 職種。
 * 介護職員と看護職員は「入所者3人につき1人以上」の配置基準に数える。
 * それ以外の職種は日勤が中心で、配置基準の人数には数えない。
 */
export type Role = "介護職員" | "看護職員" | "管理栄養士" | "生活相談員" | "介護支援専門員" | "機能訓練指導員";

export const ROLES: Role[] = ["介護職員", "看護職員", "管理栄養士", "生活相談員", "介護支援専門員", "機能訓練指導員"];
export const QUALIFICATIONS: Qualification[] = [
  "介護福祉士",
  "実務者研修",
  "初任者研修",
  "無資格",
  "看護師",
  "准看護師",
  "管理栄養士",
  "社会福祉士",
  "介護支援専門員",
  "理学療法士",
];

export interface Unit {
  id: string;
  name: string;
  /** 入所者数 */
  residents: number;
}

export interface Staff {
  id: string;
  name: string;
  unitId: string;
  role: Role;
  employment: Employment;
  qualification: Qualification;
  /** ユニットリーダーかどうか（ユニットごとに常勤で1人） */
  isUnitLeader: boolean;
  /** 夜勤に入れるかどうか */
  canNightShift: boolean;
  /**
   * 週の勤務日数（非常勤の目安に使う。1〜6）。
   * 1か月の勤務日数の目安は月ごとに計算する（calendar.ts の monthlyTarget）。常勤は「月の日数 − 公休数」
   */
  weeklyDays: number;
  /** 役職（例: ユニットリーダー、主任）。なければ空 */
  position?: string;
  /** 退職した人は true。今後の勤務表や希望の提出には出さない（前の月の記録は残す） */
  retired?: boolean;
}

/**
 * 一緒に入れたくない職員の組み合わせ（相性）。
 * 2人の勤務時間が重ならないようにする。must は必ず守る（赤）、prefer はなるべく守る（黄）。
 * 人間関係の情報なので、管理者だけが見る。
 */
export interface StaffPair {
  id: string;
  a: string;
  b: string;
  strength: "must" | "prefer";
  /** 理由のメモ（任意。管理者だけが見る） */
  note: string;
}

export interface Facility {
  name: string;
  /** 画面のタイトルに使う短い名前 */
  shortName: string;
  type: "ユニット型特養";
  units: Unit[];
  staff: Staff[];
}

/**
 * 1日ごとの希望。
 * - off: 希望休（できれば休みたい。自動作成ではなるべく守る）
 * - unavailable: 勤務不可（必ず休み。自動作成では必ず守る）
 * - noNight: 夜勤不可（日勤なら入れる）
 */
export type DayRequest = "off" | "unavailable" | "noNight";

export interface ShiftRequest {
  staffId: string;
  /** 対象月（例: "2027-01"） */
  period: string;
  /** キーは日付（1〜31） */
  days: Record<number, DayRequest>;
  comment: string;
  /** 提出日時（ISO文字列）。未提出の下書きは null */
  submittedAt: string | null;
  /** 入れた人。本人が専用URLから出したか、管理者が代わりに入れたか（古いデータにはない） */
  enteredBy?: "staff" | "admin";
}
