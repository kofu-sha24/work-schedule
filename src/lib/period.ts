/**
 * 対象月まわりの計算。
 * 希望は「翌月分」を前月15日までに集める想定。
 * 16日以降は翌月分の締切が過ぎているので、翌々月分を受け付ける。
 */

export interface Period {
  /** "2027-01" の形 */
  key: string;
  year: number;
  /** 1〜12 */
  month: number;
  daysInMonth: number;
  /** 提出締切（対象月の前月15日） */
  deadline: Date;
}

export function targetPeriod(today: Date = new Date()): Period {
  const offset = today.getDate() <= 15 ? 1 : 2;
  const first = new Date(today.getFullYear(), today.getMonth() + offset, 1);
  return makePeriod(first.getFullYear(), first.getMonth() + 1);
}

export function makePeriod(year: number, month: number): Period {
  const daysInMonth = new Date(year, month, 0).getDate();
  const deadline = new Date(year, month - 2, 15);
  return {
    key: `${year}-${String(month).padStart(2, "0")}`,
    year,
    month,
    daysInMonth,
    deadline,
  };
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

/** その日の曜日（0=日曜） */
export function weekdayOf(period: Period, day: number): number {
  return new Date(period.year, period.month - 1, day).getDay();
}

export function weekdayLabel(weekday: number): string {
  return WEEKDAYS[weekday];
}

export function formatDate(date: Date): string {
  return `${date.getMonth() + 1}月${date.getDate()}日（${WEEKDAYS[date.getDay()]}）`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}
