import { describe, expect, it } from "vitest";
import { careLoad, defaultCareModel, levelOf, requiredStaff, staffedCount, type CareModel } from "./care-demand";
import type { Staff, Unit } from "./types";

const unit: Unit = { id: "u1", name: "テスト", residents: 10 };
const h = (hour: number, minute = 0) => hour * 60 + minute;

function model(over: Partial<CareModel> = {}): CareModel {
  return {
    tasks: [],
    efficiency: 1,
    bathsPerWeek: 2,
    bathDays: { u1: [1, 4] },
    watchStart: h(7),
    watchEnd: h(20),
    ...over,
  };
}

describe("careLoad", () => {
  it("介助の時間を、時間帯と重なる割合で配る", () => {
    // 10人 × 6分 = 60分を 6:00〜8:00 の4コマに配ると、1コマ15分
    const m = model({ tasks: [{ id: "a", label: "起床", start: h(6), end: h(8), minutesPerResident: 6 }] });
    expect(careLoad(m, unit, 1, h(6))).toBeCloseTo(15);
    expect(careLoad(m, unit, 1, h(7, 30))).toBeCloseTo(15);
    expect(careLoad(m, unit, 1, h(8))).toBe(0);
  });

  it("入浴は決まった曜日だけ、入る人の割合をかけて数える", () => {
    const bath = { id: "b", label: "入浴", start: h(14), end: h(15), minutesPerResident: 30, bathing: true };
    const m = model({ tasks: [bath] });
    // 週2回・週2日なら全員が入る: 10人 × 30分 = 300分を2コマに
    expect(careLoad(m, unit, 1, h(14))).toBeCloseTo(150);
    expect(careLoad(m, unit, 2, h(14))).toBe(0);
    // 週4日なら半分ずつ
    const m4 = model({ tasks: [bath], bathDays: { u1: [1, 2, 4, 5] } });
    expect(careLoad(m4, unit, 1, h(14))).toBeCloseTo(75);
  });
});

describe("requiredStaff", () => {
  it("日中は介助がなくても見守りに1人、夜は0人", () => {
    expect(requiredStaff(model(), unit, 1, h(10))).toBe(1);
    expect(requiredStaff(model(), unit, 1, h(21))).toBe(0);
  });

  it("介助の量 ÷（30分 × 介助に使える割合）で人数を出す", () => {
    const m = model({
      efficiency: 0.5,
      tasks: [{ id: "a", label: "食事", start: h(12), end: h(13), minutesPerResident: 6 }],
    });
    // 60分を2コマに → 1コマ30分。30分 ÷（30分 × 0.5）= 2人
    expect(requiredStaff(m, unit, 1, h(12))).toBe(2);
  });

  it("デモの設定では、朝食と入浴の時間が手厚く必要になる", () => {
    const m = defaultCareModel([unit, { id: "u2", name: "b", residents: 10 }]);
    const bathDay = m.bathDays.u1[0];
    expect(requiredStaff(m, unit, bathDay, h(7, 30))).toBeGreaterThan(1.5);
    expect(requiredStaff(m, unit, bathDay, h(15))).toBeGreaterThan(2);
    expect(requiredStaff(m, unit, bathDay, h(10))).toBe(1);
  });
});

describe("staffedCount / levelOf", () => {
  const staff: Staff[] = [
    { id: "a", name: "A", unitId: "u1", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: false, canNightShift: true, targetDays: 21 },
    { id: "n", name: "N", unitId: "nurse", role: "看護職員", employment: "常勤", qualification: "看護師", isUnitLeader: false, canNightShift: false, targetDays: 21 },
    { id: "f", name: "F", unitId: "float", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: false, canNightShift: true, targetDays: 21 },
  ];

  it("看護職員は介助の人数に数えず、施設全体では遊軍も数える", () => {
    const cells = { a: { 1: "early" as const }, n: { 1: "day" as const }, f: { 1: "day" as const } };
    expect(staffedCount(cells, staff, 1, h(10), "u1")).toBe(1);
    expect(staffedCount(cells, staff, 1, h(10))).toBe(2);
  });

  it("前日の夜勤は翌朝まで数える", () => {
    const cells = { a: { 1: "night" as const, 2: "after" as const } };
    expect(staffedCount(cells, staff, 2, h(6), "u1")).toBe(1);
    expect(staffedCount(cells, staff, 2, h(10), "u1")).toBe(0);
  });

  it("足りない・ぎりぎり・余裕ありを分ける", () => {
    expect(levelOf(1, 1.7)).toBe("short");
    expect(levelOf(2, 1.7)).toBe("tight");
    expect(levelOf(3, 1.7)).toBe("ok");
    expect(levelOf(0, 0)).toBe("none");
  });
});
