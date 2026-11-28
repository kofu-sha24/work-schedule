import { demoFacility } from "./demo-data";
import type { Period } from "./period";
import type { DayRequest, ShiftRequest } from "./types";

/**
 * 管理者画面のデモ用に、職員の約7割が提出済みの状態を作る。
 * 乱数は固定のシードで作るので、毎回同じ結果になる。
 */
export function buildSampleRequests(period: Period): Record<string, ShiftRequest> {
  let seed = 20261128;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };

  const now = new Date();
  const result: Record<string, ShiftRequest> = {};
  demoFacility.staff.forEach((s, index) => {
    // 3割くらいは未提出のままにする
    if (index % 3 === 2 && index > 4) return;
    const days: Record<number, DayRequest> = {};
    const offCount = s.employment === "常勤" ? 3 + Math.floor(random() * 3) : 6 + Math.floor(random() * 5);
    for (let i = 0; i < offCount; i++) {
      const day = 1 + Math.floor(random() * period.daysInMonth);
      days[day] = random() < 0.2 ? "unavailable" : "off";
    }
    if (s.canNightShift && random() < 0.3) {
      const day = 1 + Math.floor(random() * period.daysInMonth);
      if (!days[day]) days[day] = "noNight";
    }
    // 提出日時は「今」から数日前までのどこか
    const submitted = new Date(now.getTime() - Math.floor(random() * 6 * 86_400_000) - 3_600_000);
    result[s.id] = {
      staffId: s.id,
      period: period.key,
      days,
      comment: index === 0 ? "月末は家族の用事があるため、できれば連休にしたいです。" : "",
      submittedAt: submitted.toISOString(),
    };
  });
  return result;
}
