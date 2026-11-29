import type { Period } from "./period";
import { shiftTypes, type ScheduleCells, type ShiftCode } from "./shifts";
import type { PlannedStaff } from "./calendar";
import type { ShiftRequest, Staff, StaffPair, Unit } from "./types";

/**
 * 勤務表のルールチェック。
 * 画面から切り離した純粋な関数にしてあり、自動テストで確かめている（rules.test.ts）。
 * 段階3の自動作成でも、同じチェックで結果を検証する。
 */

export interface RuleSettings {
  /** 日中として人数を数える時間帯（分）。この間、各ユニットに常時1人以上いること */
  dayStart: number;
  dayEnd: number;
  /** 人数を数える刻み（分） */
  slotMinutes: number;
  /** 1日に必要な夜勤の人数（ユニット型は2ユニットごとに1人） */
  nightMin: number;
  /** 連勤の上限（日） */
  maxConsecutive: number;
  /** 常勤の職員が1か月に働く時間（常勤換算の分母） */
  fullTimeMonthlyHours: number;
  /** 介護・看護職員の常勤換算で必要な人数（入所者3人につき1人） */
  requiredFte: number;
  /** 勤務日数の目安からのずれを何日まで許すか */
  targetDaysTolerance: number;
}

export function defaultSettings(units: Unit[]): RuleSettings {
  const residents = units.reduce((sum, u) => sum + u.residents, 0);
  return {
    dayStart: 7 * 60,
    dayEnd: 20 * 60,
    slotMinutes: 30,
    nightMin: Math.ceil(units.length / 2),
    maxConsecutive: 5,
    fullTimeMonthlyHours: 8 * 21,
    requiredFte: Math.ceil(residents / 3),
    targetDaysTolerance: 2,
  };
}

/** error: 必ず守るもの（基準・勤務不可）。warning: なるべく守るもの */
export type Severity = "error" | "warning";

export type IssueKind =
  | "unitUncovered"
  | "nightShort"
  | "nightNotFollowedByAfter"
  | "afterWithoutNight"
  | "workedOnUnavailable"
  | "nightNotAllowed"
  | "requestedOffIgnored"
  | "nightOnNoNightDay"
  | "tooManyConsecutive"
  | "noRestAfterNight"
  | "targetDaysOver"
  | "pairOverlap"
  | "targetDaysOff";

export interface Issue {
  kind: IssueKind;
  severity: Severity;
  day: number | null;
  staffId: string | null;
  unitId: string | null;
  message: string;
}

/** 介護・看護職員かどうか（配置基準の人数に数える職種） */
export function isCareStaff(staff: Staff) {
  return staff.role === "介護職員" || staff.role === "看護職員";
}

/**
 * ある職員が、その日の各時間帯（slot）に施設にいるかどうか。
 * 前日の夜勤が翌朝まで続く分も含める。
 */
export function presentAt(cells: ScheduleCells, staffId: string, day: number, minute: number): boolean {
  const today = cells[staffId]?.[day];
  if (today) {
    const t = shiftTypes[today];
    if (t.start !== null && t.end !== null && minute >= t.start && minute < Math.min(t.end, 24 * 60)) return true;
  }
  const yesterday = cells[staffId]?.[day - 1];
  if (yesterday) {
    const y = shiftTypes[yesterday];
    if (y.start !== null && y.end !== null && y.end > 24 * 60 && minute < y.end - 24 * 60) return true;
  }
  return false;
}

/** ある日の勤務の時間（月の初めからの分）。休みと明けは null（明けの時間は前日の夜勤に含まれる） */
function shiftInterval(code: ShiftCode | undefined, day: number): [number, number] | null {
  if (!code) return null;
  const t = shiftTypes[code];
  if (t.start === null || t.end === null) return null;
  return [(day - 1) * 1440 + t.start, (day - 1) * 1440 + t.end];
}

/**
 * 2人の勤務時間がその日に重なるか。前日の夜勤が翌朝まで続く分も見る。
 * 重なった時間（分）を返す。重ならなければ 0
 */
export function overlapOnDay(cells: ScheduleCells, a: string, b: string, day: number): number {
  const ia = [shiftInterval(cells[a]?.[day], day), shiftInterval(cells[a]?.[day - 1], day - 1)];
  const ib = [shiftInterval(cells[b]?.[day], day), shiftInterval(cells[b]?.[day - 1], day - 1)];
  const dayStart = (day - 1) * 1440;
  const dayEnd = day * 1440;
  let total = 0;
  ia.forEach((x) =>
    ib.forEach((y) => {
      if (!x || !y) return;
      // その日（0時〜24時）の中で重なる分だけを数える（前日分は前日に数える）
      const from = Math.max(x[0], y[0], dayStart);
      const to = Math.min(x[1], y[1], dayEnd);
      if (to > from) total += to - from;
    }),
  );
  return total;
}

/** 日中の時間帯の区切り（分）の一覧 */
export function daySlots(settings: RuleSettings): number[] {
  const slots: number[] = [];
  for (let m = settings.dayStart; m < settings.dayEnd; m += settings.slotMinutes) slots.push(m);
  return slots;
}

/**
 * その日の時間帯ごとの人数。unitId を渡すとそのユニットの職員だけ数える。
 * 段階4の「手薄な時間帯ヒートマップ」でもこの関数を使う。
 */
export function coverageBySlot(
  cells: ScheduleCells,
  staff: Staff[],
  day: number,
  settings: RuleSettings,
  unitId?: string,
): number[] {
  const members = staff.filter((s) => isCareStaff(s) && (unitId === undefined || s.unitId === unitId));
  return daySlots(settings).map((minute) => members.filter((s) => presentAt(cells, s.id, day, minute)).length);
}

export function formatMinutes(minute: number) {
  const hh = Math.floor(minute / 60);
  const mm = String(minute % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

/** 勤務日数（夜勤と明けはそれぞれ1日と数える） */
export function workDays(cells: ScheduleCells, staffId: string, period: Period): number {
  let count = 0;
  for (let d = 1; d <= period.daysInMonth; d++) {
    const code = cells[staffId]?.[d];
    if (code && shiftTypes[code].isWorkDay) count++;
  }
  return count;
}

export function countShift(cells: ScheduleCells, staffId: string, period: Period, code: ShiftCode): number {
  let count = 0;
  for (let d = 1; d <= period.daysInMonth; d++) if (cells[staffId]?.[d] === code) count++;
  return count;
}

/** 介護・看護職員の常勤換算（月の実働時間の合計 ÷ 常勤1人の月の時間） */
export function fullTimeEquivalent(cells: ScheduleCells, staff: Staff[], period: Period, settings: RuleSettings) {
  let hours = 0;
  staff.filter(isCareStaff).forEach((s) => {
    for (let d = 1; d <= period.daysInMonth; d++) {
      const code = cells[s.id]?.[d];
      if (code) hours += shiftTypes[code].workHours;
    }
  });
  return hours / settings.fullTimeMonthlyHours;
}

export function checkSchedule(input: {
  cells: ScheduleCells;
  /** その月の勤務日数の目安を計算済みの職員（withMonthlyTargets） */
  staff: PlannedStaff[];
  units: Unit[];
  requests: Record<string, ShiftRequest>;
  period: Period;
  settings: RuleSettings;
  /** 一緒に入れたくない組み合わせ */
  pairs?: StaffPair[];
}): Issue[] {
  const { cells, staff, units, requests, period, settings, pairs = [] } = input;
  const issues: Issue[] = [];
  const nameOf = (id: string) => staff.find((s) => s.id === id)?.name ?? id;
  const unitName = (id: string) => units.find((u) => u.id === id)?.name ?? id;
  const slots = daySlots(settings);

  for (let day = 1; day <= period.daysInMonth; day++) {
    // 各ユニットに日中常時1人以上
    units.forEach((unit) => {
      const counts = coverageBySlot(cells, staff, day, settings, unit.id);
      const gaps = slots.filter((_, i) => counts[i] === 0);
      if (gaps.length > 0) {
        const from = gaps[0];
        const to = gaps[gaps.length - 1] + settings.slotMinutes;
        issues.push({
          kind: "unitUncovered",
          severity: "error",
          day,
          staffId: null,
          unitId: unit.id,
          message: `${unitName(unit.id)}ユニットに職員がいない時間があります（${formatMinutes(from)}〜${formatMinutes(to)}のうち${gaps.length * settings.slotMinutes}分）`,
        });
      }
    });

    // 一緒に入れたくない2人の勤務時間が重なっていないか
    pairs.forEach((p) => {
      const a = staff.find((s) => s.id === p.a);
      const b = staff.find((s) => s.id === p.b);
      if (!a || !b) return;
      const minutes = overlapOnDay(cells, a.id, b.id, day);
      if (minutes > 0) {
        issues.push({
          kind: "pairOverlap",
          severity: p.strength === "must" ? "error" : "warning",
          day,
          staffId: a.id,
          unitId: a.unitId,
          message: `${a.name}さんと${b.name}さんの勤務時間が重なっています（${Math.round((minutes / 60) * 10) / 10}時間・一緒に入れない組み合わせ）`,
        });
      }
    });

    // 夜勤の人数
    const nightCount = staff.filter((s) => cells[s.id]?.[day] === "night").length;
    if (nightCount < settings.nightMin) {
      issues.push({
        kind: "nightShort",
        severity: "error",
        day,
        staffId: null,
        unitId: null,
        message: `夜勤が${nightCount}人です（${settings.nightMin}人以上必要）`,
      });
    }
  }

  staff.forEach((s) => {
    const row = cells[s.id] ?? {};
    const request = requests[s.id]?.submittedAt ? requests[s.id] : undefined;
    let streak = 0;

    for (let day = 1; day <= period.daysInMonth; day++) {
      const code = row[day];
      const prev = row[day - 1];
      const push = (kind: IssueKind, severity: Severity, message: string) =>
        issues.push({ kind, severity, day, staffId: s.id, unitId: s.unitId, message: `${nameOf(s.id)}: ${message}` });

      if (code === "night" && day < period.daysInMonth && row[day + 1] !== "after") {
        push("nightNotFollowedByAfter", "error", "夜勤の翌日が「明」になっていません");
      }
      if (code === "after" && day > 1 && prev !== "night") {
        push("afterWithoutNight", "error", "前日が夜勤ではないのに「明」になっています");
      }
      if (code === "night" && !s.canNightShift) {
        push("nightNotAllowed", "error", "夜勤に入れない職員に夜勤が入っています");
      }

      const wish = request?.days[day];
      if (wish === "unavailable" && code && code !== "off") {
        push("workedOnUnavailable", "error", "勤務不可の日に勤務が入っています");
      }
      if (wish === "off" && code && code !== "off") {
        push("requestedOffIgnored", "warning", "希望休の日に勤務が入っています");
      }
      if (wish === "noNight" && code === "night") {
        push("nightOnNoNightDay", "warning", "夜勤不可の日に夜勤が入っています");
      }

      if (prev === "after" && code && code !== "off") {
        push("noRestAfterNight", "warning", "夜勤明けの翌日が休みになっていません");
      }

      streak = code && shiftTypes[code].isWorkDay ? streak + 1 : 0;
      if (streak === settings.maxConsecutive + 1) {
        push("tooManyConsecutive", "warning", `${settings.maxConsecutive}日を超える連勤です`);
      }
    }

    // 勤務日数の目安（全マスが入っているときだけ見る）
    const filled = Object.keys(row).length >= period.daysInMonth;
    if (filled) {
      const days = workDays(cells, s.id, period);
      const over = days - s.targetDays > settings.targetDaysTolerance;
      if (over || s.targetDays - days > settings.targetDaysTolerance) {
        // 多すぎるのは必ず直す（契約より大幅に多く働かせない）。少ないのはなるべく直す
        issues.push({
          kind: over ? "targetDaysOver" : "targetDaysOff",
          severity: over ? "error" : "warning",
          day: null,
          staffId: s.id,
          unitId: s.unitId,
          message: `${nameOf(s.id)}: 勤務日数が${days}日です（目安${s.targetDays}日）`,
        });
      }
    }
  });

  return issues;
}
