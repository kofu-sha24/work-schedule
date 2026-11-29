/**
 * Python のテストで使う「デモ施設・2027年1月・サンプルの希望・初期値の必要人数」の入力を作る。
 *   npx tsx scripts/export-demo-problem.ts > tests/fixtures/demo-2027-01.json
 */
import { withMonthlyTargets } from "../src/lib/calendar";
import { demoFacility } from "../src/lib/demo-data";
import { makePeriod } from "../src/lib/period";
import { defaultSettings } from "../src/lib/rules";
import { buildSampleRequests } from "../src/lib/sample-requests";
import { buildSolveRequest } from "../src/lib/solve-client";
import { defaultCareModel } from "../src/lib/care-demand";

const period = makePeriod(2027, 1);
const requests = buildSampleRequests(period, demoFacility.staff);
// 提出日時は実行するたびに変わるので固定する
Object.values(requests).forEach((r) => {
  if (r.submittedAt) r.submittedAt = "2026-12-10T00:00:00.000Z";
});
const body = buildSolveRequest({
  period,
  // 勤務日数の目安は、その月の土日祝の数を公休にしたときの値
  staff: withMonthlyTargets(demoFacility.staff, period, null),
  units: demoFacility.units,
  requests,
  fixed: {},
  settings: defaultSettings(demoFacility.units),
  careModel: defaultCareModel(demoFacility.units),
});
console.log(JSON.stringify(body, null, 1));
