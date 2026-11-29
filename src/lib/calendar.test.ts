import { describe, expect, it } from "vitest";
import { defaultDaysOff, japaneseHolidays, monthlyTarget, weeklyDaysFromMonthly, withMonthlyTargets } from "./calendar";
import { makePeriod } from "./period";

describe("祝日", () => {
  it("決まった日・ハッピーマンデー・春分と秋分", () => {
    expect(japaneseHolidays(2027, 1)).toEqual([1, 11]);
    expect(japaneseHolidays(2027, 2)).toEqual([11, 23]);
    expect(japaneseHolidays(2026, 11)).toEqual([3, 23]);
    expect(japaneseHolidays(2026, 12)).toEqual([]);
  });
  it("振替休日（日曜の祝日の次の平日）", () => {
    // 2026年5月3日は日曜 → 5月6日が振替休日
    expect(japaneseHolidays(2026, 5)).toEqual([3, 4, 5, 6]);
    // 2027年3月21日（春分の日）は日曜 → 22日が振替休日
    expect(japaneseHolidays(2027, 3)).toEqual([21, 22]);
  });
  it("国民の休日（祝日にはさまれた日）", () => {
    // 2026年9月: 敬老の日21日と秋分の日23日にはさまれた22日
    expect(japaneseHolidays(2026, 9)).toEqual([21, 22, 23]);
  });
});

describe("月ごとの勤務日数の目安", () => {
  it("公休数の初めの値は土日と祝日の数", () => {
    expect(defaultDaysOff(makePeriod(2027, 1))).toBe(12); // 土日10日＋元日・成人の日
    expect(defaultDaysOff(makePeriod(2026, 12))).toBe(8);
  });
  it("常勤は月の日数 − 公休数。公休数を決めた月はそれを使う", () => {
    const fullTime = { employment: "常勤" as const, weeklyDays: 5 };
    expect(monthlyTarget(fullTime, makePeriod(2027, 1), null)).toBe(19);
    expect(monthlyTarget(fullTime, makePeriod(2027, 1), 9)).toBe(22);
    expect(monthlyTarget(fullTime, makePeriod(2027, 2), 8)).toBe(20);
  });
  it("非常勤は週の勤務日数から、月の長さに合わせる", () => {
    const partTime = { employment: "非常勤" as const, weeklyDays: 3 };
    expect(monthlyTarget(partTime, makePeriod(2027, 1), null)).toBe(13); // 3×31/7
    expect(monthlyTarget(partTime, makePeriod(2027, 2), null)).toBe(12); // 3×28/7
    // 非常勤は公休数に左右されない
    expect(monthlyTarget(partTime, makePeriod(2027, 1), 5)).toBe(13);
  });
  it("職員の一覧に目安を付ける", () => {
    const planned = withMonthlyTargets([{ id: "a", name: "A", unitId: "u1", role: "介護職員", employment: "常勤", qualification: "介護福祉士", isUnitLeader: false, canNightShift: true, weeklyDays: 5 }], makePeriod(2027, 2), null);
    expect(planned[0].targetDays).toBe(18);
  });
  it("以前の月の目安から週の日数を出す", () => {
    expect(weeklyDaysFromMonthly(12)).toBe(3);
    expect(weeklyDaysFromMonthly(21)).toBe(5);
    expect(weeklyDaysFromMonthly(undefined)).toBe(5);
  });
});
