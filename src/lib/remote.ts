"use client";

import { weeklyDaysFromMonthly } from "./calendar";
import { makePeriod } from "./period";
import { sanitizeRow, type PublishedShifts } from "./schedule-store";
import { getSupabase } from "./supabase";
import type { DayRequest, Employment, Qualification, Role, ShiftRequest, Staff, StaffPair, Unit } from "./types";

/** 専用URLから分かる、職員本人の情報 */
export interface TokenStaff {
  id: string;
  name: string;
  unitId: string;
  role: Role;
  employment: Employment;
  canNightShift: boolean;
  /** 所属ユニットの名前（ユニット以外の所属は空） */
  unitName?: string;
}

/** 管理者向けの職員情報（専用URLのトークンつき） */
export interface AdminStaff extends Staff {
  accessToken: string;
}

const TOKEN_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidToken(token: string) {
  return TOKEN_PATTERN.test(token);
}

export async function fetchStaffByToken(token: string): Promise<TokenStaff | null> {
  if (!isValidToken(token)) return null;
  const { data, error } = await getSupabase().rpc("get_staff_by_token", { p_token: token });
  if (error) throw error;
  const row = (data as Record<string, unknown>[] | null)?.[0];
  if (!row) return null;
  return {
    id: row.id as string,
    name: row.name as string,
    unitId: row.unit_id as string,
    role: row.role as Role,
    employment: row.employment as Employment,
    canNightShift: row.can_night_shift as boolean,
    unitName: (row.unit_name as string | null) ?? undefined,
  };
}

export async function fetchRequestByToken(
  token: string,
  staffId: string,
  period: string,
): Promise<ShiftRequest | undefined> {
  const { data, error } = await getSupabase().rpc("get_request_by_token", {
    p_token: token,
    p_period: period,
  });
  if (error) throw error;
  const row = (data as Record<string, unknown>[] | null)?.[0];
  if (!row) return undefined;
  return {
    staffId,
    period,
    days: toDays(row.days),
    comment: (row.comment as string) ?? "",
    submittedAt: (row.submitted_at as string | null) ?? null,
  };
}

/** 提出して、サーバーが記録した提出日時を返す */
export async function submitByToken(
  token: string,
  period: string,
  days: Record<number, DayRequest>,
  comment: string,
): Promise<string> {
  const { data, error } = await getSupabase().rpc("submit_request", {
    p_token: token,
    p_period: period,
    p_days: days,
    p_comment: comment,
  });
  if (error) throw error;
  return data as string;
}

export async function fetchAdminData(period: string): Promise<{
  staff: AdminStaff[];
  units: Unit[];
  pairs: StaffPair[];
  requests: Record<string, ShiftRequest>;
}> {
  const supabase = getSupabase();
  const [staffResult, unitResult, requestResult, pairResult] = await Promise.all([
    supabase.from("staff").select("*").order("sort_order"),
    supabase.from("units").select("*").order("sort_order").order("id"),
    supabase.from("shift_requests").select("*").eq("period", period),
    supabase.from("staff_pairs").select("*").order("created_at"),
  ]);
  if (staffResult.error) throw staffResult.error;
  if (unitResult.error) throw unitResult.error;
  if (requestResult.error) throw requestResult.error;

  const units: Unit[] = (unitResult.data ?? []).map((r) => ({ id: r.id, name: r.name, residents: r.residents }));
  // 相性の表は後から足したので、SQL をまだ実行していないときは空として扱う（ほかの画面は使えるように）
  const pairs: StaffPair[] = pairResult.error
    ? []
    : (pairResult.data ?? []).map((r) => ({ id: r.id, a: r.staff_a, b: r.staff_b, strength: r.strength === "must" ? "must" : "prefer", note: r.note ?? "" }));

  const staff: AdminStaff[] = (staffResult.data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    unitId: r.unit_id,
    role: r.role as Role,
    employment: r.employment as Employment,
    qualification: r.qualification as Qualification,
    isUnitLeader: r.is_unit_leader,
    canNightShift: r.can_night_shift,
    // 週の勤務日数は後から足した列。まだなければ、前の「月の目安」から近い値を出す
    weeklyDays: r.weekly_days ?? weeklyDaysFromMonthly(r.target_days),
    position: r.position ?? "",
    retired: Boolean(r.retired_at),
    accessToken: r.access_token,
  }));
  const requests: Record<string, ShiftRequest> = {};
  (requestResult.data ?? []).forEach((r) => {
    requests[r.staff_id] = {
      staffId: r.staff_id,
      period: r.period,
      days: toDays(r.days),
      comment: r.comment ?? "",
      submittedAt: r.submitted_at,
      enteredBy: r.entered_by === "admin" ? "admin" : "staff",
    };
  });
  return { staff, units, pairs, requests };
}

/** 管理者が職員の代わりに希望を入れる。入れた日時を返す */
export async function submitByAdmin(
  staffId: string,
  period: string,
  days: Record<number, DayRequest>,
  comment: string,
): Promise<string> {
  const { data, error } = await getSupabase().rpc("admin_submit_request", {
    p_staff_id: staffId,
    p_period: period,
    p_days: days,
    p_comment: comment,
  });
  if (error) throw error;
  return data as string;
}

export async function isCurrentUserAdmin(): Promise<boolean> {
  const { data, error } = await getSupabase().rpc("is_admin");
  if (error) throw error;
  return data === true;
}

function toDays(value: unknown): Record<number, DayRequest> {
  const result: Record<number, DayRequest> = {};
  if (value && typeof value === "object") {
    Object.entries(value as Record<string, string>).forEach(([k, v]) => {
      if (v === "off" || v === "unavailable" || v === "noNight") result[Number(k)] = v;
    });
  }
  return result;
}

/** Supabase のエラーを、画面に出せる日本語にする */
export function errorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = String((error as { message: unknown }).message);
    if (/fetch|network/i.test(message)) return "サーバーにつながりませんでした。通信状況を確認してください。";
    return message;
  }
  return "エラーが起きました。時間をおいてもう一度お試しください。";
}

/** 専用URLの持ち主の、公開済みの勤務（今月以降）を返す */
export async function fetchPublishedShiftsByToken(token: string): Promise<PublishedShifts[]> {
  const { data, error } = await getSupabase().rpc("get_published_shifts", { p_token: token });
  if (error) throw error;
  return ((data as Record<string, unknown>[] | null) ?? []).flatMap((row) => {
    const m = /^(\d{4})-(\d{2})$/.exec(row.period as string);
    if (!m) return [];
    return [{ period: makePeriod(Number(m[1]), Number(m[2])), shifts: sanitizeRow(row.shifts), publishedAt: row.published_at as string }];
  });
}
