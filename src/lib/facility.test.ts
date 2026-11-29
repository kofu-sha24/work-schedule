import { describe, expect, it } from "vitest";
import { demoFacility, groupName, groupOrderOf } from "./demo-data";
import { validateStaff, validateUnit } from "./facility-store";

const units = demoFacility.units;
const base = demoFacility.staff[0];

describe("職員とユニットの入力チェック", () => {
  it("正しい入力は通る", () => {
    expect(validateStaff({ ...base, position: "主任" }, units)).toBeNull();
  });
  it("名前が空、所属が無い、目安が範囲外ならはじく", () => {
    expect(validateStaff({ ...base, name: " " }, units)).toMatch("名前");
    expect(validateStaff({ ...base, unitId: "nowhere" }, units)).toMatch("所属");
    expect(validateStaff({ ...base, weeklyDays: 7 }, units)).toMatch("週の勤務日数");
  });
  it("介護職員以外は夜勤に入れない", () => {
    expect(validateStaff({ ...base, role: "看護職員", canNightShift: true }, units)).toMatch("夜勤");
  });
  it("ユニットの名前と入居者数を確かめる", () => {
    expect(validateUnit({ id: "", name: "すみれ", residents: 10 })).toBeNull();
    expect(validateUnit({ id: "", name: "", residents: 10 })).toMatch("名前");
    expect(validateUnit({ id: "", name: "すみれ", residents: 99 })).toMatch("入居者");
  });
});

describe("所属の名前と並び", () => {
  const added = [...units, { id: "u_new", name: "すみれ", residents: 10 }];
  it("足したユニットも名前と並びに入る", () => {
    expect(groupName("u_new", added)).toBe("すみれユニット");
    expect(groupOrderOf(added)).toEqual(["u1", "u2", "u3", "u4", "u_new", "nurse", "float", "other"]);
  });
  it("消したユニットは「所属なし」", () => {
    expect(groupName("u_gone", units)).toBe("所属なし");
    expect(groupName("nurse", units)).toBe("看護");
  });
});
