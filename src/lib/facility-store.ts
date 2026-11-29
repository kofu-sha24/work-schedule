"use client";

import { useSyncExternalStore } from "react";
import { weeklyDaysFromMonthly } from "./calendar";
import { demoFacility } from "./demo-data";
import { getSupabase, isSupabaseEnabled } from "./supabase";
import { QUALIFICATIONS, ROLES, type Staff, type StaffPair, type Unit } from "./types";

/**
 * 職員とユニットの読み書き（「職員情報」タブ）。
 * デモモードはブラウザ（localStorage）に、最初はデモ施設の定義を写して保存する。
 * 本番モードは Supabase の staff・units 表に書く（管理者だけが書ける）。
 */

const KEY = "work-schedule:facility";
const listeners = new Set<() => void>();
let cache: { raw: string | null; value: DemoFacility } | null = null;

export interface DemoFacility {
  units: Unit[];
  staff: Staff[];
}

const INITIAL: DemoFacility = { units: demoFacility.units, staff: demoFacility.staff };

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** デモモードの職員とユニット（退職した人も含む） */
export function loadDemoFacility(): DemoFacility {
  const raw = readRaw();
  if (cache && cache.raw === raw) return cache.value;
  let value = INITIAL;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as DemoFacility;
      if (Array.isArray(parsed.units) && Array.isArray(parsed.staff)) value = { units: parsed.units.map(cleanUnit), staff: parsed.staff.map(cleanStaff) };
    } catch {
      value = INITIAL;
    }
  }
  cache = { raw, value };
  return value;
}

function writeDemo(next: DemoFacility) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    throw new Error("このブラウザでは保存できませんでした");
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY || e.key === PAIRS_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** デモモードの職員とユニットを購読する。サーバーでの描画ではデモ施設の定義を返す */
export function useDemoFacility(): DemoFacility {
  return useSyncExternalStore(subscribe, loadDemoFacility, () => INITIAL);
}

/** デモモード: 最初の状態に戻す */
export function resetDemoFacility() {
  try {
    window.localStorage.removeItem(KEY);
    window.localStorage.removeItem(PAIRS_KEY);
  } catch {
    // 消せなくても画面はそのまま
  }
  listeners.forEach((l) => l());
}

function newId(prefix: string) {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "") : Math.random().toString(36).slice(2);
  return `${prefix}_${random.slice(0, 10)}`;
}

/** 入力を確かめる。問題があれば日本語のメッセージを返す */
export function validateStaff(s: Staff, units: Unit[]): string | null {
  if (!s.name.trim()) return "名前を入れてください";
  if (s.name.trim().length > 30) return "名前は30文字までにしてください";
  if ((s.position ?? "").length > 30) return "役職は30文字までにしてください";
  if (!ROLES.includes(s.role)) return "職種を選んでください";
  if (!QUALIFICATIONS.includes(s.qualification)) return "資格を選んでください";
  if (!["nurse", "float", "other"].includes(s.unitId) && !units.some((u) => u.id === s.unitId)) return "所属を選んでください";
  if (!Number.isInteger(s.weeklyDays) || s.weeklyDays < 1 || s.weeklyDays > 6) return "週の勤務日数は1〜6日で入れてください";
  if (s.canNightShift && s.role !== "介護職員") return "夜勤に入れるのは介護職員だけです（このアプリの決まり）";
  return null;
}

export function validateUnit(u: Unit): string | null {
  if (!u.name.trim()) return "ユニットの名前を入れてください";
  if (u.name.trim().length > 20) return "ユニットの名前は20文字までにしてください";
  if (!Number.isInteger(u.residents) || u.residents < 0 || u.residents > 30) return "入居者数は0〜30人で入れてください";
  return null;
}

function cleanStaff(s: Staff & { targetDays?: number }): Staff {
  // 以前のデモ（月の目安 targetDays で保存したもの）も読めるようにする
  const { targetDays, ...rest } = s;
  const weeklyDays = Number.isFinite(rest.weeklyDays) ? rest.weeklyDays : weeklyDaysFromMonthly(targetDays);
  return { ...rest, weeklyDays, name: s.name.trim(), position: (s.position ?? "").trim(), retired: Boolean(s.retired) };
}

function cleanUnit(u: Unit): Unit {
  return { ...u, name: u.name.trim() };
}

/** 職員を追加・更新する。新しい人は id を空にして渡す。保存した職員を返す */
export async function saveStaff(input: Staff, units: Unit[]): Promise<Staff> {
  const problem = validateStaff(input, units);
  if (problem) throw new Error(problem);
  const s = cleanStaff({ ...input, id: input.id || newId("s") });
  if (!isSupabaseEnabled) {
    const current = loadDemoFacility();
    const exists = current.staff.some((x) => x.id === s.id);
    writeDemo({ ...current, staff: exists ? current.staff.map((x) => (x.id === s.id ? s : x)) : [...current.staff, s] });
    return s;
  }
  const row = {
    id: s.id,
    name: s.name,
    unit_id: s.unitId,
    role: s.role,
    employment: s.employment,
    qualification: s.qualification,
    is_unit_leader: s.isUnitLeader,
    can_night_shift: s.canNightShift,
    weekly_days: s.weeklyDays,
    position: s.position ?? "",
  };
  const { error } = input.id
    ? await getSupabase().from("staff").update(row).eq("id", s.id)
    : await getSupabase()
        .from("staff")
        .insert({ ...row, sort_order: Date.now() % 1_000_000_000 });
  if (error) throw error;
  return s;
}

/** 退職にする（retired = true）か、在籍に戻す */
export async function setRetired(staffId: string, retired: boolean): Promise<void> {
  if (!isSupabaseEnabled) {
    const current = loadDemoFacility();
    writeDemo({ ...current, staff: current.staff.map((x) => (x.id === staffId ? { ...x, retired } : x)) });
    return;
  }
  const { error } = await getSupabase()
    .from("staff")
    .update({ retired_at: retired ? new Date().toISOString() : null })
    .eq("id", staffId);
  if (error) throw error;
}

/** ユニットを追加・更新する。新しいユニットは id を空にして渡す */
export async function saveUnit(input: Unit, order: number): Promise<Unit> {
  const problem = validateUnit(input);
  if (problem) throw new Error(problem);
  const u = cleanUnit({ ...input, id: input.id || newId("u") });
  if (!isSupabaseEnabled) {
    const current = loadDemoFacility();
    const exists = current.units.some((x) => x.id === u.id);
    writeDemo({ ...current, units: exists ? current.units.map((x) => (x.id === u.id ? u : x)) : [...current.units, u] });
    return u;
  }
  const { error } = await getSupabase().from("units").upsert({ id: u.id, name: u.name, residents: u.residents, sort_order: order });
  if (error) throw error;
  return u;
}

/** ユニットを消す。在籍している人がいるユニットは消せない（呼ぶ前に画面でも確かめる） */
export async function deleteUnit(unitId: string, staff: Staff[]): Promise<void> {
  if (staff.some((s) => s.unitId === unitId && !s.retired)) throw new Error("このユニットには在籍している職員がいるので消せません。先に所属を変えてください");
  if (!isSupabaseEnabled) {
    const current = loadDemoFacility();
    writeDemo({ ...current, units: current.units.filter((u) => u.id !== unitId) });
    return;
  }
  const { error } = await getSupabase().from("units").delete().eq("id", unitId);
  if (error) throw error;
}

/* ---------- 一緒に入れたくない組み合わせ（相性） ---------- */

const PAIRS_KEY = "work-schedule:pairs";
let pairsCache: { raw: string | null; value: StaffPair[] } | null = null;
const NO_PAIRS: StaffPair[] = [];

function cleanPair(p: StaffPair): StaffPair {
  return { id: p.id, a: p.a, b: p.b, strength: p.strength === "must" ? "must" : "prefer", note: (p.note ?? "").trim().slice(0, 100) };
}

export function loadDemoPairs(): StaffPair[] {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(PAIRS_KEY);
  } catch {
    raw = null;
  }
  if (pairsCache && pairsCache.raw === raw) return pairsCache.value;
  let value = NO_PAIRS;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as StaffPair[];
      if (Array.isArray(parsed)) value = parsed.map(cleanPair);
    } catch {
      value = NO_PAIRS;
    }
  }
  pairsCache = { raw, value };
  return value;
}

function writeDemoPairs(next: StaffPair[]) {
  try {
    window.localStorage.setItem(PAIRS_KEY, JSON.stringify(next));
  } catch {
    throw new Error("このブラウザでは保存できませんでした");
  }
  listeners.forEach((l) => l());
}

export function useDemoPairs(): StaffPair[] {
  return useSyncExternalStore(subscribe, loadDemoPairs, () => NO_PAIRS);
}

/** 同じ2人の組み合わせかどうか（順番は問わない） */
export function samePair(p: { a: string; b: string }, q: { a: string; b: string }) {
  return (p.a === q.a && p.b === q.b) || (p.a === q.b && p.b === q.a);
}

export function validatePair(p: StaffPair, existing: StaffPair[]): string | null {
  if (!p.a || !p.b) return "2人を選んでください";
  if (p.a === p.b) return "違う2人を選んでください";
  if (existing.some((q) => q.id !== p.id && samePair(p, q))) return "この2人の組み合わせはもう登録されています";
  if ((p.note ?? "").length > 100) return "メモは100文字までにしてください";
  return null;
}

/** 組み合わせを追加・更新する。新しいものは id を空にして渡す */
export async function savePair(input: StaffPair, existing: StaffPair[]): Promise<StaffPair> {
  const problem = validatePair(input, existing);
  if (problem) throw new Error(problem);
  const p = cleanPair({ ...input, id: input.id || newId("p") });
  if (!isSupabaseEnabled) {
    const current = loadDemoPairs();
    const exists = current.some((x) => x.id === p.id);
    writeDemoPairs(exists ? current.map((x) => (x.id === p.id ? p : x)) : [...current, p]);
    return p;
  }
  const { error } = await getSupabase().from("staff_pairs").upsert({ id: p.id, staff_a: p.a, staff_b: p.b, strength: p.strength, note: p.note });
  if (error) throw error;
  return p;
}

export async function deletePair(id: string): Promise<void> {
  if (!isSupabaseEnabled) {
    writeDemoPairs(loadDemoPairs().filter((p) => p.id !== id));
    return;
  }
  const { error } = await getSupabase().from("staff_pairs").delete().eq("id", id);
  if (error) throw error;
}
