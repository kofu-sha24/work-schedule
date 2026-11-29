"use client";

import { DAYS_OFF_RANGE } from "./calendar";
import { makePeriod, type Period } from "./period";
import { getSupabase, isSupabaseEnabled } from "./supabase";
import { shiftOrder, type Schedule, type ScheduleCells, type ShiftCode } from "./shifts";

/**
 * 勤務表の読み書き。
 * デモモードはブラウザ（localStorage）、本番モードは Supabase の schedules 表に保存する。
 */

const KEY_PREFIX = "work-schedule:schedule:";

interface StoredSchedule {
  cells: unknown;
  updatedAt: string | null;
  publishedCells?: unknown;
  publishedAt?: string | null;
  daysOff?: number | null;
}

function emptySchedule(period: string): Schedule {
  return { period, cells: {}, updatedAt: null, publishedCells: null, publishedAt: null, daysOff: null };
}

function readLocal(period: string): Schedule {
  try {
    const raw = window.localStorage.getItem(KEY_PREFIX + period);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredSchedule;
      return {
        period,
        cells: sanitize(parsed.cells),
        updatedAt: parsed.updatedAt ?? null,
        publishedCells: parsed.publishedAt ? sanitize(parsed.publishedCells) : null,
        publishedAt: parsed.publishedAt ?? null,
        daysOff: sanitizeDaysOff(parsed.daysOff),
      };
    }
  } catch {
    // 読めないときは空の勤務表から始める
  }
  return emptySchedule(period);
}

function writeLocal(s: Schedule) {
  try {
    const stored: StoredSchedule = { cells: s.cells, updatedAt: s.updatedAt, publishedCells: s.publishedCells, publishedAt: s.publishedAt, daysOff: s.daysOff };
    window.localStorage.setItem(KEY_PREFIX + s.period, JSON.stringify(stored));
  } catch {
    throw new Error("このブラウザでは保存できませんでした");
  }
}

function fromRow(period: string, row: Record<string, unknown> | null | undefined): Schedule {
  if (!row) return emptySchedule(period);
  const publishedAt = (row.published_at as string | null) ?? null;
  return {
    period,
    cells: sanitize(row.cells),
    updatedAt: (row.updated_at as string | null) ?? null,
    publishedCells: publishedAt ? sanitize(row.published_cells) : null,
    publishedAt,
    daysOff: sanitizeDaysOff(row.days_off),
  };
}

export async function loadSchedule(period: string): Promise<Schedule> {
  if (!isSupabaseEnabled) return readLocal(period);
  const { data, error } = await getSupabase()
    .from("schedules")
    .select("*")
    .eq("period", period)
    .maybeSingle();
  if (error) throw error;
  return fromRow(period, data);
}

/** 保存して、保存日時を返す */
export async function saveSchedule(period: string, cells: ScheduleCells): Promise<string> {
  const updatedAt = new Date().toISOString();
  if (!isSupabaseEnabled) {
    writeLocal({ ...readLocal(period), cells, updatedAt });
    return updatedAt;
  }

  const { data, error } = await getSupabase()
    .from("schedules")
    .upsert({ period, cells, updated_at: updatedAt })
    .select("updated_at")
    .single();
  if (error) throw error;
  return data.updated_at as string;
}

function sanitizeDaysOff(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= DAYS_OFF_RANGE[0] && value <= DAYS_OFF_RANGE[1] ? value : null;
}

/**
 * その月の公休数を保存する（null で「土日祝の数」に戻す）。勤務表の保存とは別に、すぐ保存する。
 * 勤務表をまだ保存していない月でも保存できる（勤務表は空のまま）。
 */
export async function saveDaysOff(period: string, daysOff: number | null): Promise<void> {
  if (daysOff !== null && sanitizeDaysOff(daysOff) === null) throw new Error(`公休数は${DAYS_OFF_RANGE[0]}〜${DAYS_OFF_RANGE[1]}日で入れてください`);
  if (!isSupabaseEnabled) {
    writeLocal({ ...readLocal(period), daysOff });
    return;
  }
  const { error } = await getSupabase().from("schedules").upsert({ period, days_off: daysOff }, { onConflict: "period" });
  if (error) throw error;
}

/**
 * 保存して、その内容を職員に公開する（確定）。公開日時を返す。
 * 公開した内容は別に写しておくので、あとで勤務表を直しても、もう一度公開するまで職員には前の内容が見える。
 */
export async function publishSchedule(period: string, cells: ScheduleCells): Promise<string> {
  const at = new Date().toISOString();
  if (!isSupabaseEnabled) {
    writeLocal({ ...readLocal(period), cells, updatedAt: at, publishedCells: cells, publishedAt: at });
    return at;
  }
  const { data, error } = await getSupabase()
    .from("schedules")
    .upsert({ period, cells, updated_at: at, published_cells: cells, published_at: at })
    .select("published_at")
    .single();
  if (error) throw error;
  return data.published_at as string;
}

/** 対象月より前の月（新しい順に count か月分）。公平性を何か月かまとめて見るときに使う */
export function previousPeriods(period: Period, count: number): Period[] {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(period.year, period.month - 2 - i, 1);
    return makePeriod(d.getFullYear(), d.getMonth() + 1);
  });
}

export interface PastSchedule {
  period: Period;
  cells: ScheduleCells;
  daysOff?: number | null;
}

/** 前の月までの、保存済みの勤務表を読む（保存がない月は入れない）。古い順に返す */
export async function loadPastSchedules(period: Period, count: number): Promise<PastSchedule[]> {
  const periods = previousPeriods(period, count).reverse();
  if (periods.length === 0) return [];
  if (!isSupabaseEnabled) {
    return periods
      .map((p) => {
        const s = readLocal(p.key);
        return { period: p, cells: s.cells, daysOff: s.daysOff };
      })
      .filter((s) => Object.keys(s.cells).length > 0);
  }
  const { data, error } = await getSupabase()
    .from("schedules")
    .select("*")
    .in(
      "period",
      periods.map((p) => p.key),
    );
  if (error) throw error;
  const byKey = new Map((data ?? []).map((row) => [row.period as string, row as Record<string, unknown>]));
  return periods
    .filter((p) => byKey.has(p.key))
    .map((p) => ({ period: p, cells: sanitize(byKey.get(p.key)!.cells), daysOff: sanitizeDaysOff(byKey.get(p.key)!.days_off) }))
    .filter((s) => Object.keys(s.cells).length > 0);
}

/** デモ用: 前の月の勤務表をまとめて入れる */
export function storePastSchedulesForDemo(schedules: PastSchedule[]) {
  const at = new Date().toISOString();
  schedules.forEach((s) => writeLocal({ period: s.period.key, cells: s.cells, updatedAt: at, publishedCells: s.cells, publishedAt: at, daysOff: s.daysOff ?? null }));
}

export interface PublishedShifts {
  period: Period;
  shifts: Record<number, ShiftCode>;
  publishedAt: string;
}

/** デモ用: このブラウザに公開済みの勤務表から、ある職員の今月以降の勤務を読む */
export function loadPublishedForStaffLocal(staffId: string, today: Date = new Date()): PublishedShifts[] {
  const result: PublishedShifts[] = [];
  for (let i = 0; i < 3; i++) {
    const d = new Date(today.getFullYear(), today.getMonth() + i, 1);
    const period = makePeriod(d.getFullYear(), d.getMonth() + 1);
    const s = readLocal(period.key);
    if (s.publishedAt && s.publishedCells) result.push({ period, shifts: s.publishedCells[staffId] ?? {}, publishedAt: s.publishedAt });
  }
  return result;
}

/** 公開済みの勤務の1行（日付 → 勤務の種類）を、知っている値だけにそろえる */
export function sanitizeRow(value: unknown): Record<number, ShiftCode> {
  return sanitize({ row: value }).row ?? {};
}

/** 保存データから、知らない値を取り除く */
function sanitize(value: unknown): ScheduleCells {
  const result: ScheduleCells = {};
  if (!value || typeof value !== "object") return result;
  Object.entries(value as Record<string, unknown>).forEach(([staffId, row]) => {
    if (!row || typeof row !== "object") return;
    const clean: Record<number, ShiftCode> = {};
    Object.entries(row as Record<string, unknown>).forEach(([day, code]) => {
      const d = Number(day);
      if (Number.isInteger(d) && d >= 1 && d <= 31 && shiftOrder.includes(code as ShiftCode)) clean[d] = code as ShiftCode;
    });
    result[staffId] = clean;
  });
  return result;
}

/**
 * 保存前の下書き。
 * 勤務表を直すたびにこのブラウザに書いておき、タブを移ったり閉じたりしても作業が消えないようにする。
 * 「保存する」を押したら消す。
 */
const DRAFT_PREFIX = "work-schedule:draft:";

export function loadDraft(period: string): ScheduleCells | null {
  try {
    const raw = window.localStorage.getItem(DRAFT_PREFIX + period);
    return raw ? sanitize(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function storeDraft(period: string, cells: ScheduleCells | null) {
  try {
    if (cells) window.localStorage.setItem(DRAFT_PREFIX + period, JSON.stringify(cells));
    else window.localStorage.removeItem(DRAFT_PREFIX + period);
  } catch {
    // 書けなくても画面はそのまま使える（ページを閉じるときの確認は残る）
  }
}
