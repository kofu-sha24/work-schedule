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

export function computeFairness(cells: ScheduleCells, staff: Staff[], requests: Record<string, ShiftRequest>, period: Period): FairnessSummary {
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

/** 平均から2回以上多い・少ないときに印を付ける */
export const FAIRNESS_GAP = 2;

export function gapOf(value: number, average: number): "high" | "low" | null {
  if (value - average >= FAIRNESS_GAP) return "high";
  if (average - value >= FAIRNESS_GAP) return "low";
  return null;
}
