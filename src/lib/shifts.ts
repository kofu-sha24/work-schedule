/**
 * 勤務の種類。
 * 時刻は「その日の0時からの分」で持つ。夜勤は翌朝まで続くので、24時（1440分）を超える。
 */
export type ShiftCode = "early" | "day" | "late" | "night" | "after" | "off";

export interface ShiftType {
  code: ShiftCode;
  /** 表に出す1文字 */
  symbol: string;
  label: string;
  /** 勤務の開始（分）。休みは null */
  start: number | null;
  /** 勤務の終了（分）。夜勤は 34:00 = 2040 のように24時を超える */
  end: number | null;
  /** 実働時間（休憩を除く）。常勤換算に使う */
  workHours: number;
  /** 勤務日として数えるか（連勤・勤務日数の計算に使う） */
  isWorkDay: boolean;
  className: string;
}

const h = (hour: number, minute = 0) => hour * 60 + minute;

export const shiftTypes: Record<ShiftCode, ShiftType> = {
  early: { code: "early", symbol: "早", label: "早番 7:00〜16:00", start: h(7), end: h(16), workHours: 8, isWorkDay: true, className: "bg-shift-early text-shift-early-ink" },
  day: { code: "day", symbol: "日", label: "日勤 9:00〜18:00", start: h(9), end: h(18), workHours: 8, isWorkDay: true, className: "bg-shift-day text-shift-day-ink" },
  late: { code: "late", symbol: "遅", label: "遅番 11:00〜20:00", start: h(11), end: h(20), workHours: 8, isWorkDay: true, className: "bg-shift-late text-shift-late-ink" },
  // 夜勤は16時間拘束・休憩2時間で、2日分（夜＋明）の勤務として扱う。時間は夜の日に8時間、明けの日に6時間で振り分ける
  night: { code: "night", symbol: "夜", label: "夜勤 16:00〜翌10:00", start: h(16), end: h(24 + 10), workHours: 8, isWorkDay: true, className: "bg-night text-night-ink" },
  after: { code: "after", symbol: "明", label: "夜勤明け 〜10:00", start: null, end: null, workHours: 6, isWorkDay: true, className: "bg-shift-after text-shift-after-ink" },
  off: { code: "off", symbol: "休", label: "休み", start: null, end: null, workHours: 0, isWorkDay: false, className: "bg-background text-muted" },
};

export const shiftOrder: ShiftCode[] = ["early", "day", "late", "night", "after", "off"];

/** 勤務表のデータ。cells[職員ID][日付] = 勤務の種類。入っていないマスは未入力 */
export type ScheduleCells = Record<string, Record<number, ShiftCode>>;

export interface Schedule {
  period: string;
  cells: ScheduleCells;
  updatedAt: string | null;
  /** 職員に公開した内容と日時。公開していなければ null */
  publishedCells: ScheduleCells | null;
  publishedAt: string | null;
  /** その月の公休数。決めていなければ null（土日祝の数を使う） */
  daysOff: number | null;
}
