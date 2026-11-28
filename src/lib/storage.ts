"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { ShiftRequest } from "./types";

/**
 * 希望データの保存先。
 * 今はブラウザの localStorage に保存する（アカウント不要ですぐ試せるように）。
 * 次の段階で Supabase に置き換える予定なので、読み書きはこのファイルに閉じ込めている。
 */

const KEY_PREFIX = "work-schedule:requests:";
const listeners = new Set<() => void>();
const cache = new Map<string, { raw: string | null; value: Record<string, ShiftRequest> }>();
const EMPTY: Record<string, ShiftRequest> = {};

function storageKey(period: string) {
  return KEY_PREFIX + period;
}

function readRaw(period: string): string | null {
  try {
    return window.localStorage.getItem(storageKey(period));
  } catch {
    return null;
  }
}

/** 対象月の希望をすべて読む（キーは職員ID） */
export function loadRequests(period: string): Record<string, ShiftRequest> {
  const raw = readRaw(period);
  const hit = cache.get(period);
  if (hit && hit.raw === raw) return hit.value;
  let value: Record<string, ShiftRequest> = {};
  if (raw) {
    try {
      value = JSON.parse(raw) as Record<string, ShiftRequest>;
    } catch {
      value = {};
    }
  }
  cache.set(period, { raw, value });
  return value;
}

function writeAll(period: string, all: Record<string, ShiftRequest>) {
  try {
    window.localStorage.setItem(storageKey(period), JSON.stringify(all));
  } catch {
    // 保存できない環境（プライベートブラウズなど）では何もしない
  }
  listeners.forEach((l) => l());
}

export function saveRequest(request: ShiftRequest) {
  const all = { ...loadRequests(request.period), [request.staffId]: request };
  writeAll(request.period, all);
}

export function replaceAllRequests(period: string, all: Record<string, ShiftRequest>) {
  writeAll(period, all);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key?.startsWith(KEY_PREFIX)) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** 対象月の希望を購読する。別タブでの更新も反映される */
export function useRequests(period: string): Record<string, ShiftRequest> {
  const getSnapshot = useCallback(() => loadRequests(period), [period]);
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);
}
