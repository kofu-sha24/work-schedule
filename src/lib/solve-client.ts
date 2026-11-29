import type { PlannedStaff } from "./calendar";
import type { Period } from "./period";
import { weekdayOf } from "./period";
import { requiredStaff, type CareModel } from "./care-demand";
import type { Carry } from "./fairness";
import { daySlots, type RuleSettings } from "./rules";
import { shiftOrder, shiftTypes, type ScheduleCells, type ShiftCode } from "./shifts";
import type { ShiftRequest, StaffPair, Unit } from "./types";

/**
 * 自動作成の API（api/solve.py）とのやりとり。
 * 勤務の種類とルールの設定は画面側の定義（shifts.ts / rules.ts）を送り、Python 側と食い違わないようにしている。
 */

export interface SolveInput {
  period: Period;
  staff: PlannedStaff[];
  units: Unit[];
  requests: Record<string, ShiftRequest>;
  fixed: ScheduleCells;
  settings: RuleSettings;
  /** 介助の量から出す必要人数。渡すと、必要人数を下回る時間帯を減点する */
  careModel?: CareModel;
  /** 前の月までの持ち越し（夜勤・土日の出勤が平均より何回多かったか）。渡すと、何か月かを通してそろうように組む */
  carry?: Record<string, Carry>;
  /** 一緒に入れたくない組み合わせ。勤務時間が重ならないように組む */
  pairs?: StaffPair[];
}

export interface Conflict {
  kind: "unitCoverage" | "nightCount" | "unavailable" | "fixed" | "workDaysMax" | "pair";
  /** 月全体の条件（勤務日数の上限）は null */
  day: number | null;
  staffId: string | null;
  unitId: string | null;
  message: string;
}

export type SolveResult =
  | { status: "ok"; optimal: boolean; penalty: number; shortage?: number; seconds: number; cells: ScheduleCells }
  | { status: "infeasible"; seconds: number; conflicts: Conflict[] }
  | { status: "timeout"; seconds: number }
  | { status: "error"; message: string };

export function buildSolveRequest(input: SolveInput) {
  const { period, staff, units, requests, fixed, settings, careModel, carry, pairs } = input;
  const slots = daySlots(settings);
  // ユニットごとの必要人数（0.1人単位）。日中の時間帯だけ送る
  const demand = careModel
    ? Object.fromEntries(
        units.map((u) => [
          u.id,
          Array.from({ length: period.daysInMonth }, (_, i) =>
            slots.map((minute) => Math.round(requiredStaff(careModel, u, weekdayOf(period, i + 1), minute) * 10)),
          ),
        ]),
      )
    : undefined;
  return {
    days: period.daysInMonth,
    weekdays: Array.from({ length: period.daysInMonth }, (_, i) => weekdayOf(period, i + 1)),
    units: units.map((u) => ({ id: u.id, name: u.name })),
    staff: staff.map((s) => ({
      id: s.id,
      name: s.name,
      unitId: s.unitId,
      role: s.role,
      employment: s.employment,
      canNightShift: s.canNightShift,
      targetDays: s.targetDays,
    })),
    // 提出済みの希望だけを使う（下書きは使わない）
    requests: Object.fromEntries(
      Object.values(requests)
        .filter((r) => r.submittedAt && staff.some((s) => s.id === r.staffId))
        .map((r) => [r.staffId, r.days]),
    ),
    fixed,
    shifts: Object.fromEntries(
      shiftOrder.map((code) => {
        const t = shiftTypes[code];
        return [code, { start: t.start, end: t.end, symbol: t.symbol, isWorkDay: t.isWorkDay }];
      }),
    ),
    settings: {
      dayStart: settings.dayStart,
      dayEnd: settings.dayEnd,
      slotMinutes: settings.slotMinutes,
      nightMin: settings.nightMin,
      maxConsecutive: settings.maxConsecutive,
      targetDaysTolerance: settings.targetDaysTolerance,
    },
    demand,
    pairs: (pairs ?? [])
      .filter((p) => staff.some((s) => s.id === p.a) && staff.some((s) => s.id === p.b))
      .map((p) => ({ a: p.a, b: p.b, strength: p.strength })),
    carry: carry ? Object.fromEntries(Object.entries(carry).filter(([id]) => staff.some((s) => s.id === id))) : undefined,
  };
}

export async function requestAutoSchedule(input: SolveInput): Promise<SolveResult> {
  let res: Response;
  try {
    res = await fetch("/api/solve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildSolveRequest(input)),
    });
  } catch {
    return { status: "error", message: "自動作成のサーバーにつながりませんでした" };
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { status: "error", message: `自動作成のサーバーから正しい返事がありませんでした（${res.status}）` };
  }
  const result = body as SolveResult;
  if (result.status === "ok") {
    // 返ってきた値を、知っている勤務の種類だけにそろえる
    const cells: ScheduleCells = {};
    Object.entries(result.cells ?? {}).forEach(([id, row]) => {
      cells[id] = {};
      Object.entries(row).forEach(([day, code]) => {
        if (shiftOrder.includes(code as ShiftCode)) cells[id][Number(day)] = code as ShiftCode;
      });
    });
    return { ...result, cells };
  }
  if (result.status === "infeasible" || result.status === "timeout" || result.status === "error") return result;
  return { status: "error", message: "自動作成のサーバーから正しい返事がありませんでした" };
}
