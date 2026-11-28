"use client";

import { getSupabase, isSupabaseEnabled } from "./supabase";
import { shiftOrder, type Schedule, type ScheduleCells, type ShiftCode } from "./shifts";

/**
 * 勤務表の読み書き。
 * デモモードはブラウザ（localStorage）、本番モードは Supabase の schedules 表に保存する。
 */

const KEY_PREFIX = "work-schedule:schedule:";

export async function loadSchedule(period: string): Promise<Schedule> {
  if (!isSupabaseEnabled) {
    try {
      const raw = window.localStorage.getItem(KEY_PREFIX + period);
      if (raw) {
        const parsed = JSON.parse(raw) as { cells: unknown; updatedAt: string | null };
        return { period, cells: sanitize(parsed.cells), updatedAt: parsed.updatedAt };
      }
    } catch {
      // 読めないときは空の勤務表から始める
    }
    return { period, cells: {}, updatedAt: null };
  }

  const { data, error } = await getSupabase()
    .from("schedules")
    .select("cells, updated_at")
    .eq("period", period)
    .maybeSingle();
  if (error) throw error;
  return { period, cells: sanitize(data?.cells), updatedAt: data?.updated_at ?? null };
}

/** 保存して、保存日時を返す */
export async function saveSchedule(period: string, cells: ScheduleCells): Promise<string> {
  const updatedAt = new Date().toISOString();
  if (!isSupabaseEnabled) {
    try {
      window.localStorage.setItem(KEY_PREFIX + period, JSON.stringify({ cells, updatedAt }));
    } catch {
      throw new Error("このブラウザでは保存できませんでした");
    }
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
