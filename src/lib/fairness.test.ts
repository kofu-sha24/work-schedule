import { describe, expect, it } from "vitest";
import { computeCarry, computeFairness, computeFairnessOverMonths, gapOf } from "./fairness";
import { withMonthlyTargets } from "./calendar";
import { makePeriod } from "./period";
import type { ScheduleCells } from "./shifts";
import type { Staff } from "./types";

// 2027年1月: 1日は金曜、2日・3日が土日
const period = makePeriod(2027, 1);

const base: Omit<Staff, "id" | "name"> = {
  unitId: "u1",
  role: "介護職員",
  employment: "常勤",
  qualification: "介護福祉士",
  isUnitLeader: false,
  canNightShift: true,
  weeklyDays: 5,
};
const staff: Staff[] = [
  { ...base, id: "a", name: "A" },
  { ...base, id: "b", name: "B" },
  { ...base, id: "c", name: "C", employment: "非常勤", canNightShift: false, weeklyDays: 2 },
];

describe("computeFairness", () => {
  const cells: ScheduleCells = {
    a: { 1: "night", 2: "after", 3: "off", 4: "early", 5: "early", 6: "late", 7: "day", 8: "day", 9: "night", 10: "after" },
    b: { 2: "day", 3: "late", 4: "off", 9: "night", 10: "after" },
    c: { 2: "off", 3: "day" },
  };
  const requests = {
    a: { staffId: "a", period: period.key, days: { 3: "off" as const, 4: "off" as const }, comment: "", submittedAt: "2026-12-01T00:00:00Z" },
    b: { staffId: "b", period: period.key, days: { 2: "off" as const }, comment: "", submittedAt: null },
  };
  const result = computeFairness(cells, withMonthlyTargets(staff, period, null), requests, period);
  const a = result.rows.find((r) => r.staffId === "a")!;
  const b = result.rows.find((r) => r.staffId === "b")!;

  it("夜勤・早番・遅番・勤務日数・連勤を数える", () => {
    expect(a.nights).toBe(2);
    expect(a.early).toBe(2);
    expect(a.late).toBe(1);
    expect(a.workDays).toBe(9);
    expect(a.longestStreak).toBe(7);
  });

  it("土日は明けを数えず、勤務に入った日だけ数える", () => {
    // a: 2日（土）は明け、3日（日）は休み、9日（土）は夜勤、10日（日）は明け
    expect(a.weekends).toBe(1);
    // b: 2日（土）日勤、3日（日）遅番、9日（土）夜勤
    expect(b.weekends).toBe(3);
  });

  it("希望休は提出済みのものだけ、通った割合を数える", () => {
    expect(a.wishes).toBe(2);
    expect(a.wishesGranted).toBe(1);
    expect(b.wishes).toBe(0);
  });

  it("夜勤と土日は、夜勤に入る常勤の介護職員どうしで比べる", () => {
    expect(result.peerCount).toBe(2);
    expect(result.nightAvg).toBe(1.5);
    expect(result.nightRange).toEqual([1, 2]);
    expect(result.weekendRange).toEqual([1, 3]);
  });
});

describe("gapOf", () => {
  it("平均から2回以上離れたら印を付ける", () => {
    expect(gapOf(6, 4)).toBe("high");
    expect(gapOf(2, 4)).toBe("low");
    expect(gapOf(5, 4)).toBeNull();
  });
});

describe("何か月かまとめた集計と持ち越し", () => {
  const dec = makePeriod(2026, 12); // 12月5日・6日が土日
  const nov = makePeriod(2026, 11); // 11月7日・8日が土日
  const past = [
    // 11月: a は土日に2日・夜勤2回、b は0
    { period: nov, cells: { a: { 3: "night", 4: "after", 7: "day", 8: "night", 9: "after" }, b: { 7: "off", 8: "off", 10: "day" } } as ScheduleCells },
    // 12月: a は土日に1日、b は0。夜勤は同じ
    { period: dec, cells: { a: { 5: "day", 6: "off" }, b: { 5: "off", 6: "off" } } as ScheduleCells },
  ];

  it("回数を月ごとに足し、目安も月数分にする", () => {
    const jan = { period, cells: { a: { 2: "day" }, b: { 2: "day", 3: "day" } } as ScheduleCells };
    const sum = computeFairnessOverMonths([...past, jan], staff, {});
    const a = sum.rows.find((r) => r.staffId === "a")!;
    const b = sum.rows.find((r) => r.staffId === "b")!;
    expect(a.weekends).toBe(2 + 1 + 1);
    expect(b.weekends).toBe(0 + 0 + 2);
    expect(a.nights).toBe(2);
    // 目安は月ごと: 11月 30−11、12月 31−8、1月 31−12（公休は土日祝の数）
    expect(a.targetDays).toBe(19 + 23 + 19);
    // 非常勤（週2日）は月の日数から: 9 + 9 + 9
    expect(sum.rows.find((r) => r.staffId === "c")!.targetDays).toBe(9 + 9 + 9);
  });

  it("月ごとに決めた公休数を目安に使う", () => {
    const jan = { period, cells: {} as ScheduleCells, daysOff: 10 };
    const sum = computeFairnessOverMonths([{ ...past[1], daysOff: 9 }, jan], staff, {});
    expect(sum.rows.find((r) => r.staffId === "a")!.targetDays).toBe(31 - 9 + (31 - 10));
  });

  it("前の月までに平均より多かった分を、プラスで持ち越す", () => {
    const carry = computeCarry(past, staff);
    // 土日: 11月は a=2, b=0（平均1）、12月は a=1, b=0（平均0.5）→ a は +1.5、b は -1.5
    expect(carry.a.weekends).toBe(2);
    expect(carry.b.weekends).toBe(-2);
    // 夜勤: 11月 a=2, b=0 → a +1, b -1
    expect(carry.a.nights).toBe(1);
    expect(carry.b.nights).toBe(-1);
    // 同じ立場でない人（非常勤）は持ち越さない
    expect(carry.c).toBeUndefined();
  });

  it("勤務表がない月は比べない", () => {
    const onlyA = [{ period: nov, cells: { a: { 7: "day" } } as ScheduleCells }];
    expect(computeCarry(onlyA, staff)).toEqual({});
  });
});
