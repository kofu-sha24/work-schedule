import { describe, expect, it } from "vitest";
import { computeFairness, gapOf } from "./fairness";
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
  targetDays: 21,
};
const staff: Staff[] = [
  { ...base, id: "a", name: "A" },
  { ...base, id: "b", name: "B" },
  { ...base, id: "c", name: "C", employment: "非常勤", canNightShift: false, targetDays: 10 },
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
  const result = computeFairness(cells, staff, requests, period);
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
