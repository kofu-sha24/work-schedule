import { withMonthlyTargets, type PlannedStaff } from "./calendar";
import type { Period } from "./period";
import { weekdayOf } from "./period";
import { shiftTypes, type ScheduleCells, type ShiftCode } from "./shifts";
import type { ShiftRequest, Staff } from "./types";

/**
 * 公平性の集計。職員ごとに、負担になりやすい勤務の回数と、希望が通った割合を数える。
 * 夜勤と土日は、同じ立場の人（夜勤に入る常勤の介護職員）どうしで平均と比べる。
 */

export interface FairnessRow {
  staffId: string;
  workDays: number;
  targetDays: number;
  nights: number;
  /** 土日に早番・日勤・遅番・夜勤で入った日数（明けは数えない） */
  weekends: number;
  early: number;
  late: number;
  /** 一番長い連勤（明けも勤務日として数える） */
  longestStreak: number;
  /** 提出された希望休の数と、そのうち休みになった数 */
  wishes: number;
  wishesGranted: number;
  /** 比べる相手のグループに入っているか */
  isPeer: boolean;
}

export interface FairnessSummary {
  rows: FairnessRow[];
  peerCount: number;
  nightAvg: number;
  weekendAvg: number;
  nightRange: [number, number];
  weekendRange: [number, number];
  wishes: number;
  wishesGranted: number;
}

const WEEKEND_SHIFTS: ShiftCode[] = ["early", "day", "late", "night"];

/** 夜勤と土日を比べる相手: 夜勤に入る常勤の介護職員 */
export function isFairnessPeer(s: Staff) {
  return s.role === "介護職員" && s.employment === "常勤" && s.canNightShift;
}

export function computeFairness(cells: ScheduleCells, staff: PlannedStaff[], requests: Record<string, ShiftRequest>, period: Period): FairnessSummary {
  const rows = staff.map((s): FairnessRow => {
    const row = cells[s.id] ?? {};
    let workDays = 0;
    let nights = 0;
    let weekends = 0;
    let early = 0;
    let late = 0;
    let streak = 0;
    let longestStreak = 0;
    for (let d = 1; d <= period.daysInMonth; d++) {
      const code = row[d];
      const working = code ? shiftTypes[code].isWorkDay : false;
      if (working) workDays++;
      streak = working ? streak + 1 : 0;
      longestStreak = Math.max(longestStreak, streak);
      if (code === "night") nights++;
      if (code === "early") early++;
      if (code === "late") late++;
      const w = weekdayOf(period, d);
      if ((w === 0 || w === 6) && code && WEEKEND_SHIFTS.includes(code)) weekends++;
    }
    const request = requests[s.id]?.submittedAt ? requests[s.id] : undefined;
    const offDays = Object.entries(request?.days ?? {})
      .filter(([, kind]) => kind === "off")
      .map(([d]) => Number(d));
    const filledWishes = offDays.filter((d) => row[d] !== undefined);
    return {
      staffId: s.id,
      workDays,
      targetDays: s.targetDays,
      nights,
      weekends,
      early,
      late,
      longestStreak,
      wishes: filledWishes.length,
      wishesGranted: filledWishes.filter((d) => row[d] === "off").length,
      isPeer: isFairnessPeer(s),
    };
  });

  return summarize(rows);
}

/** 平均から2回以上多い・少ないときに印を付ける */
export const FAIRNESS_GAP = 2;

export function gapOf(value: number, average: number): "high" | "low" | null {
  if (value - average >= FAIRNESS_GAP) return "high";
  if (average - value >= FAIRNESS_GAP) return "low";
  return null;
}

/** 何か月かまとめて見るときの、1か月分の勤務表 */
export interface MonthCells {
  period: Period;
  cells: ScheduleCells;
  /** その月の公休数（決めていなければ null＝土日祝の数） */
  daysOff?: number | null;
}

/** まとめて見る月数の選択肢 */
export const FAIRNESS_WINDOWS = [1, 3, 6] as const;
export type FairnessWindow = (typeof FAIRNESS_WINDOWS)[number];

/**
 * 何か月かの勤務表をまとめて集計する。
 * 回数は合計し、最長の連勤は月ごとの最長のうち一番長いもの（月をまたぐ連勤は数えない）。
 * 希望休は対象月（months の最後）の分だけを数える（前の月の希望は読み込まないため）。
 */
export function computeFairnessOverMonths(
  months: MonthCells[],
  staff: Staff[],
  requests: Record<string, ShiftRequest>,
): FairnessSummary {
  const last = months.length - 1;
  // 勤務日数の目安は月ごとに違う（月の日数と公休数による）ので、月ごとに計算して足す
  const summaries = months.map((m, i) => computeFairness(m.cells, withMonthlyTargets(staff, m.period, m.daysOff), i === last ? requests : {}, m.period));
  const rows = staff.map((s, idx): FairnessRow => {
    const per = summaries.map((sum) => sum.rows[idx]);
    const total = (key: "workDays" | "nights" | "weekends" | "early" | "late") => per.reduce((a, r) => a + r[key], 0);
    return {
      staffId: s.id,
      workDays: total("workDays"),
      targetDays: per.reduce((a, r) => a + r.targetDays, 0),
      nights: total("nights"),
      weekends: total("weekends"),
      early: total("early"),
      late: total("late"),
      longestStreak: Math.max(0, ...per.map((r) => r.longestStreak)),
      wishes: per[last]?.wishes ?? 0,
      wishesGranted: per[last]?.wishesGranted ?? 0,
      isPeer: isFairnessPeer(s),
    };
  });
  return summarize(rows);
}

function summarize(rows: FairnessRow[]): FairnessSummary {
  const peers = rows.filter((r) => r.isPeer);
  const avg = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
  const range = (values: number[]): [number, number] => (values.length ? [Math.min(...values), Math.max(...values)] : [0, 0]);
  return {
    rows,
    peerCount: peers.length,
    nightAvg: avg(peers.map((r) => r.nights)),
    weekendAvg: avg(peers.map((r) => r.weekends)),
    nightRange: range(peers.map((r) => r.nights)),
    weekendRange: range(peers.map((r) => r.weekends)),
    wishes: rows.reduce((sum, r) => sum + r.wishes, 0),
    wishesGranted: rows.reduce((sum, r) => sum + r.wishesGranted, 0),
  };
}

/** 前の月までの持ち越し。平均より多かった回数（少なければマイナス） */
export interface Carry {
  nights: number;
  weekends: number;
}

/**
 * 1か月で取り戻す回数の上限。
 * 取り戻しきれない人がいると「最大と最小の差」の減点がどう組んでも変わらなくなり、ほかの人をそろえる手がかりまで消えてしまう。
 * 残った偏りは、次の月にまた持ち越して少しずつ取り戻す。
 */
export const CARRY_LIMIT = 2;

/**
 * 前の月までに、夜勤と土日の出勤が同じ立場の人の平均よりどれだけ多かったか（少なかったか）を数える。
 * 月ごとに「その月に勤務表がある同じ立場の人」の平均と比べて足し合わせるので、途中で入った人も不利にならない。
 * 自動作成は、これを足した回数がそろうように組む。
 */
export function computeCarry(past: MonthCells[], staff: Staff[]): Record<string, Carry> {
  const sums: Record<string, Carry> = {};
  past.forEach((m) => {
    const summary = computeFairness(m.cells, withMonthlyTargets(staff, m.period, m.daysOff), {}, m.period);
    const present = summary.rows.filter((r) => r.isPeer && Object.keys(m.cells[r.staffId] ?? {}).length > 0);
    if (present.length < 2) return;
    const nightAvg = present.reduce((a, r) => a + r.nights, 0) / present.length;
    const weekendAvg = present.reduce((a, r) => a + r.weekends, 0) / present.length;
    present.forEach((r) => {
      const c = (sums[r.staffId] ??= { nights: 0, weekends: 0 });
      c.nights += r.nights - nightAvg;
      c.weekends += r.weekends - weekendAvg;
    });
  });
  // 0.5 はプラスもマイナスも0から遠いほうへ丸める（多い人と少ない人を同じ幅で扱う）
  const clamp = (v: number) => Math.max(-CARRY_LIMIT, Math.min(CARRY_LIMIT, Math.sign(v) * Math.round(Math.abs(v))));
  const result: Record<string, Carry> = {};
  Object.entries(sums).forEach(([id, c]) => {
    const carry = { nights: clamp(c.nights), weekends: clamp(c.weekends) };
    if (carry.nights !== 0 || carry.weekends !== 0) result[id] = carry;
  });
  return result;
}
