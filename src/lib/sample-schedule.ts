import { monthlyTarget } from "./calendar";
import type { Period } from "./period";
import { weekdayOf } from "./period";
import type { ScheduleCells, ShiftCode } from "./shifts";
import type { Staff } from "./types";

/**
 * デモ用の「手で作ったような」勤務表。
 * 夜勤に入れる常勤職員は「夜→明→休→早→遅→日→休」の7日周期を、人ごとにずらして回す。
 * 希望休は考えていないので、チェック機能で警告が出る様子を見られる。
 * （本当の自動作成は段階3で作る）
 */
const ROTATION: ShiftCode[] = ["night", "after", "off", "early", "late", "day", "off"];

export function buildSampleSchedule(staff: Staff[], period: Period, offsets: Record<string, number>): ScheduleCells {
  const cells: ScheduleCells = {};
  staff.forEach((s) => {
    const row: Record<number, ShiftCode> = {};
    for (let d = 1; d <= period.daysInMonth; d++) {
      const w = weekdayOf(period, d);
      const weekday = w !== 0 && w !== 6;
      if (s.id in offsets && s.canNightShift) {
        row[d] = ROTATION[(d - 1 + offsets[s.id]) % ROTATION.length];
      } else if (s.role === "介護職員") {
        // 夜勤に入らない非常勤: 平日の日勤を週3日
        row[d] = weekday && w % 2 === 1 ? "day" : "off";
      } else {
        // 看護職員・その他の職種: 平日の日勤
        row[d] = weekday ? "day" : "off";
      }
    }
    cells[s.id] = row;
  });
  return cells;
}

/**
 * デモ施設で、夜勤が毎日2人以上になり、日中もおおむね埋まるずらし方。
 * 総当たりで探した値。それでも日中の空きが少し残り、チェック機能が赤で知らせる。
 */
export const demoRotationOffsets: Record<string, number> = {
  s01: 6, s02: 5, s03: 4, s25: 3,
  s05: 4, s06: 3, s07: 2, s26: 1,
  s09: 0, s10: 6, s11: 5, s27: 4, s12: 3,
  s13: 4, s14: 3, s15: 2, s28: 1,
  s20: 0,
};

/**
 * デモ用の「前の月」の勤務表。
 * buildSampleSchedule と同じ回し方で、勤務日数が目安を超える人は、早番・日勤・遅番を間引いて目安に合わせる
 * （夜勤と明けは残す）。土日や夜勤の偏りは、回し方のずれからそのまま生まれる。
 */
export function buildPastSampleSchedule(staff: Staff[], period: Period, offsets: Record<string, number>): ScheduleCells {
  const cells = buildSampleSchedule(staff, period, offsets);
  staff.forEach((s) => {
    const row = cells[s.id];
    const worked = Object.values(row).filter((c) => c !== "off").length;
    const excess = worked - monthlyTarget(s, period, null);
    if (excess <= 0) return;
    const removable = Object.keys(row)
      .map(Number)
      .filter((d) => row[d] === "early" || row[d] === "day" || row[d] === "late");
    // 月の中で散らばるように、等間隔で休みにする
    const step = removable.length / Math.min(excess, removable.length);
    for (let i = 0; i < Math.min(excess, removable.length); i++) row[removable[Math.floor(i * step)]] = "off";
  });
  return cells;
}
