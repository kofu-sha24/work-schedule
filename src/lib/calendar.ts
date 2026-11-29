import type { Period } from "./period";
import type { Staff } from "./types";

/**
 * 暦と、月ごとの勤務日数の目安。
 * - 常勤: その月の日数 − その月の公休数
 * - 非常勤: 週の勤務日数 × その月の日数 ÷ 7（四捨五入）
 * 公休数は月ごとに管理者が決める。決めていない月は「土日と祝日の数」を使う。
 */

/** 春分・秋分の日（1980〜2099年に使える近似式。国立天文台の発表とこの期間は一致する） */
function equinoxDay(year: number, base: number) {
  return Math.floor(base + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}

/** n 番目の月曜日（weekday: 0=日曜） */
function nthWeekday(year: number, month: number, n: number, weekday = 1) {
  const first = new Date(year, month - 1, 1).getDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}

/** 祝日法の祝日（振替休日・国民の休日を含む）。その月の日付の一覧を返す */
export function japaneseHolidays(year: number, month: number): number[] {
  const fixed = (y: number): [number, number][] => [
    [1, 1],
    [1, nthWeekday(y, 1, 2)], // 成人の日
    [2, 11],
    [2, 23], // 天皇誕生日
    [3, equinoxDay(y, 20.8431)], // 春分の日
    [4, 29],
    [5, 3],
    [5, 4],
    [5, 5],
    [7, nthWeekday(y, 7, 3)], // 海の日
    [8, 11], // 山の日
    [9, nthWeekday(y, 9, 3)], // 敬老の日
    [9, equinoxDay(y, 23.2488)], // 秋分の日
    [10, nthWeekday(y, 10, 2)], // スポーツの日
    [11, 3],
    [11, 23],
  ];
  // 前後の月にまたがる振替休日も扱えるよう、その年の祝日を日付（年初からの通し）で持つ
  const key = (m: number, d: number) => new Date(year, m - 1, d).getTime();
  const holidays = new Set(fixed(year).map(([m, d]) => key(m, d)));
  const isHoliday = (t: number) => holidays.has(t);
  const DAY = 86_400_000;
  const added: number[] = [];
  // 国民の休日: 祝日にはさまれた平日
  holidays.forEach((t) => {
    const next = t + DAY;
    if (isHoliday(t + 2 * DAY) && !isHoliday(next) && new Date(next).getDay() !== 0) added.push(next);
  });
  added.forEach((t) => holidays.add(t));
  // 振替休日: 日曜の祝日の後の、最初の祝日でない日
  [...holidays].forEach((t) => {
    if (new Date(t).getDay() !== 0) return;
    let d = t + DAY;
    while (isHoliday(d)) d += DAY;
    holidays.add(d);
  });
  return [...holidays]
    .map((t) => new Date(t))
    .filter((d) => d.getFullYear() === year && d.getMonth() === month - 1)
    .map((d) => d.getDate())
    .sort((a, b) => a - b);
}

/** その月の土日と祝日の日数（重なりは1日と数える）。公休数の初めの値に使う */
export function defaultDaysOff(period: Period): number {
  const holidays = new Set(japaneseHolidays(period.year, period.month));
  let count = 0;
  for (let d = 1; d <= period.daysInMonth; d++) {
    const w = new Date(period.year, period.month - 1, d).getDay();
    if (w === 0 || w === 6 || holidays.has(d)) count++;
  }
  return count;
}

/** 公休数が決まっていない月は、土日と祝日の数を使う */
export function effectiveDaysOff(period: Period, daysOff: number | null | undefined): number {
  return daysOff ?? defaultDaysOff(period);
}

/** その月の勤務日数の目安 */
export function monthlyTarget(staff: Pick<Staff, "employment" | "weeklyDays">, period: Period, daysOff: number | null | undefined): number {
  if (staff.employment === "常勤") return Math.max(0, period.daysInMonth - effectiveDaysOff(period, daysOff));
  return Math.round((staff.weeklyDays * period.daysInMonth) / 7);
}

/** 目安を計算済みの職員（勤務表のチェック・自動作成・公平性で使う） */
export type PlannedStaff = Staff & { targetDays: number };

export function withMonthlyTargets(staff: Staff[], period: Period, daysOff: number | null | undefined): PlannedStaff[] {
  return staff.map((s) => ({ ...s, targetDays: monthlyTarget(s, period, daysOff) }));
}

/** 公休数として入れられる範囲 */
export const DAYS_OFF_RANGE = [0, 20] as const;

/** 以前の「1か月の目安」から、近い週の勤務日数を出す（データの移しかえ用） */
export function weeklyDaysFromMonthly(monthly: number | null | undefined): number {
  if (typeof monthly !== "number" || !Number.isFinite(monthly)) return 5;
  return Math.min(6, Math.max(1, Math.round((monthly * 7) / 30)));
}
