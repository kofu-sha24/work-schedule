import { describe, expect, it } from "vitest";
import { makePeriod } from "./period";
import { checkSchedule, coverageBySlot, defaultSettings, fullTimeEquivalent, overlapOnDay, workDays, type IssueKind } from "./rules";
import type { ScheduleCells, ShiftCode } from "./shifts";
import type { PlannedStaff } from "./calendar";
import type { ShiftRequest, Unit } from "./types";

// 2ユニット・各2人＋夜勤に入れない非常勤1人の小さな施設で確かめる
const units: Unit[] = [
  { id: "u1", name: "A", residents: 10 },
  { id: "u2", name: "B", residents: 10 },
];
const base = { role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: false, canNightShift: true, weeklyDays: 5, targetDays: 21 } as const;
const staff: PlannedStaff[] = [
  { ...base, id: "a1", name: "A1", unitId: "u1" },
  { ...base, id: "a2", name: "A2", unitId: "u1" },
  { ...base, id: "b1", name: "B1", unitId: "u2" },
  { ...base, id: "b2", name: "B2", unitId: "u2" },
  { ...base, id: "p1", name: "P1", unitId: "u1", employment: "非常勤", canNightShift: false, targetDays: 10 },
];
const period = makePeriod(2027, 1); // 31日
const settings = defaultSettings(units); // 夜勤は1人以上

/** 1日分の勤務を並べて書くための補助 */
function day(cells: ScheduleCells, d: number, assign: Record<string, ShiftCode>) {
  Object.entries(assign).forEach(([id, code]) => {
    cells[id] = { ...(cells[id] ?? {}), [d]: code };
  });
  return cells;
}

function kinds(cells: ScheduleCells, requests: Record<string, ShiftRequest> = {}) {
  return checkSchedule({ cells, staff, units, requests, period, settings }).map((i) => `${i.kind}:${i.day ?? "-"}:${i.staffId ?? i.unitId ?? "-"}`);
}

function has(list: string[], kind: IssueKind, d: number | "-", who: string) {
  return list.includes(`${kind}:${d}:${who}`);
}

describe("defaultSettings", () => {
  it("ユニット数と入所者数から基準の数字を出す", () => {
    const s = defaultSettings([...units, { id: "u3", name: "C", residents: 10 }, { id: "u4", name: "D", residents: 10 }]);
    expect(s.nightMin).toBe(2); // 2ユニットごとに1人
    expect(s.requiredFte).toBe(14); // 40人 ÷ 3 の切り上げ
  });
});

describe("coverageBySlot（30分刻みの人数）", () => {
  it("早番と遅番で 7:00〜20:00 がすき間なく埋まる", () => {
    const cells = day({}, 2, { a1: "early", a2: "late" });
    const counts = coverageBySlot(cells, staff, 2, settings, "u1");
    expect(counts.every((c) => c >= 1)).toBe(true);
    // 11:00〜16:00 は2人
    expect(counts[(11 * 60 - settings.dayStart) / 30]).toBe(2);
  });

  it("前日の夜勤は翌朝10:00まで数え、明けの日の10:00以降は数えない", () => {
    const cells = day(day({}, 1, { a1: "night" }), 2, { a1: "after" });
    const counts = coverageBySlot(cells, staff, 2, settings, "u1");
    expect(counts[0]).toBe(1); // 7:00
    expect(counts[(9 * 60 + 30 - settings.dayStart) / 30]).toBe(1); // 9:30
    expect(counts[(10 * 60 - settings.dayStart) / 30]).toBe(0); // 10:00
  });

  it("介護・看護以外の職種は数えない", () => {
    const dietitian: PlannedStaff = { ...base, id: "x", name: "X", unitId: "u1", role: "管理栄養士" };
    const cells = day({}, 3, { x: "day" });
    expect(coverageBySlot(cells, [dietitian], 3, settings, "u1").every((c) => c === 0)).toBe(true);
  });
});

describe("checkSchedule（必ず守るもの）", () => {
  it("日中に職員がいないユニットを見つける", () => {
    const cells = day({}, 5, { a1: "early", b1: "day" });
    const list = kinds(cells);
    expect(has(list, "unitUncovered", 5, "u1")).toBe(true); // 16:00〜20:00 が空く
    expect(has(list, "unitUncovered", 5, "u2")).toBe(true); // 7:00〜9:00 と 18:00〜20:00 が空く
  });

  it("夜勤の人数が足りない日を見つける", () => {
    const list = kinds(day({}, 7, { a1: "night" }));
    expect(has(list, "nightShort", 7, "-")).toBe(false);
    expect(has(list, "nightShort", 8, "-")).toBe(true);
  });

  it("夜勤の翌日が明けでないとエラー", () => {
    const list = kinds(day(day({}, 10, { a1: "night" }), 11, { a1: "day" }));
    expect(has(list, "nightNotFollowedByAfter", 10, "a1")).toBe(true);
  });

  it("月末の夜勤は翌月にまたがるのでエラーにしない", () => {
    const list = kinds(day({}, 31, { a1: "night" }));
    expect(has(list, "nightNotFollowedByAfter", 31, "a1")).toBe(false);
  });

  it("前日が夜勤でない明けはエラー", () => {
    const list = kinds(day({}, 12, { a1: "after" }));
    expect(has(list, "afterWithoutNight", 12, "a1")).toBe(true);
  });

  it("夜勤に入れない職員の夜勤はエラー", () => {
    const list = kinds(day({}, 4, { p1: "night" }));
    expect(has(list, "nightNotAllowed", 4, "p1")).toBe(true);
  });

  it("勤務不可の日の勤務はエラー、休みなら問題なし", () => {
    const requests: Record<string, ShiftRequest> = {
      a2: { staffId: "a2", period: period.key, days: { 6: "unavailable", 7: "unavailable" }, comment: "", submittedAt: "2026-12-01T00:00:00Z" },
    };
    const list = kinds(day(day({}, 6, { a2: "day" }), 7, { a2: "off" }), requests);
    expect(has(list, "workedOnUnavailable", 6, "a2")).toBe(true);
    expect(has(list, "workedOnUnavailable", 7, "a2")).toBe(false);
  });
});

describe("checkSchedule（なるべく守るもの）", () => {
  it("希望休・夜勤不可は警告になる。未提出の下書きは見ない", () => {
    const requests: Record<string, ShiftRequest> = {
      b1: { staffId: "b1", period: period.key, days: { 3: "off", 9: "noNight" }, comment: "", submittedAt: "2026-12-01T00:00:00Z" },
      b2: { staffId: "b2", period: period.key, days: { 3: "off" }, comment: "", submittedAt: null },
    };
    const cells = day(day(day({}, 3, { b1: "early", b2: "early" }), 9, { b1: "night" }), 10, { b1: "after" });
    const issues = checkSchedule({ cells, staff, units, requests, period, settings });
    const ignored = issues.find((i) => i.kind === "requestedOffIgnored" && i.staffId === "b1");
    expect(ignored?.severity).toBe("warning");
    expect(issues.some((i) => i.kind === "requestedOffIgnored" && i.staffId === "b2")).toBe(false);
    expect(issues.some((i) => i.kind === "nightOnNoNightDay" && i.day === 9)).toBe(true);
  });

  it("6連勤目で警告する（5連勤までは問題なし）", () => {
    const cells: ScheduleCells = {};
    for (let d = 1; d <= 5; d++) day(cells, d, { a1: "day" });
    expect(kinds(cells).some((k) => k.startsWith("tooManyConsecutive"))).toBe(false);
    day(cells, 6, { a1: "day" });
    expect(has(kinds(cells), "tooManyConsecutive", 6, "a1")).toBe(true);
  });

  it("夜勤明けの翌日が休みでないと警告", () => {
    const cells = day(day(day({}, 1, { a1: "night" }), 2, { a1: "after" }), 3, { a1: "early" });
    expect(has(kinds(cells), "noRestAfterNight", 3, "a1")).toBe(true);
  });

  it("全マスが埋まったときだけ、勤務日数の目安とのずれを見る", () => {
    const cells: ScheduleCells = {};
    for (let d = 1; d <= 30; d++) day(cells, d, { p1: d % 2 === 0 ? "day" : "off" });
    expect(kinds(cells).some((k) => k.startsWith("targetDaysOff"))).toBe(false); // 31日が未入力
    day(cells, 31, { p1: "day" });
    expect(workDays(cells, "p1", period)).toBe(16);
    expect(has(kinds(cells), "targetDaysOver", "-", "p1")).toBe(true); // 目安10日より6日多い
    const issue = checkSchedule({ cells, staff, units, requests: {}, period, settings }).find((i) => i.kind === "targetDaysOver");
    expect(issue?.severity).toBe("error");
  });
});

describe("fullTimeEquivalent（常勤換算）", () => {
  it("実働時間の合計を常勤1人の月の時間で割る", () => {
    const cells: ScheduleCells = {};
    for (let d = 1; d <= 21; d++) day(cells, d, { a1: "day", a2: "day" });
    expect(fullTimeEquivalent(cells, staff, period, settings)).toBeCloseTo(2);
  });
});

describe("一緒に入れない組み合わせ", () => {
  it("勤務時間の重なりを、前日の夜勤の続きも含めて数える", () => {
    const cells = day(day({}, 1, { a1: "early", a2: "late" }), 2, {});
    expect(overlapOnDay(cells, "a1", "a2", 1)).toBe(5 * 60); // 早番7〜16時と遅番11〜20時
    const night = day(day({}, 1, { a1: "night" }), 2, { a1: "after", a2: "early" });
    expect(overlapOnDay(night, "a1", "a2", 2)).toBe(3 * 60); // 夜勤明けの朝7〜10時
    const touch = day({}, 1, { a1: "early", a2: "night" });
    expect(overlapOnDay(touch, "a1", "a2", 1)).toBe(0); // 16時ちょうどで入れ替わる
  });

  it("必ず避ける組み合わせは赤、なるべく避ける組み合わせは黄", () => {
    const cells = day({}, 3, { a1: "day", a2: "day" });
    const run = (strength: "must" | "prefer") =>
      checkSchedule({ cells, staff, units, requests: {}, period, settings, pairs: [{ id: "p", a: "a1", b: "a2", strength, note: "" }] }).filter(
        (i) => i.kind === "pairOverlap",
      );
    expect(run("must").map((i) => [i.day, i.severity])).toEqual([[3, "error"]]);
    expect(run("prefer").map((i) => [i.day, i.severity])).toEqual([[3, "warning"]]);
  });
});
