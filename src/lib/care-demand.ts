import { presentAt } from "./rules";
import type { ScheduleCells } from "./shifts";
import type { Staff, Unit } from "./types";

/**
 * 介助の量から「その時間帯に何人いれば回るか（必要人数）」を出す。
 * 段階4の「手薄な時間帯」の画面と、自動作成の減点の両方で使う。
 *
 * 分数はデモ用の仮の値で、施設ごとに画面から直せる。
 */

export interface CareTask {
  id: string;
  label: string;
  /** 開始・終了（その日の0時からの分） */
  start: number;
  end: number;
  /** 入所者1人あたりの介助の時間（分） */
  minutesPerResident: number;
  /** 入浴のように、決まった曜日だけ行う介助か */
  bathing?: boolean;
}

export interface CareModel {
  tasks: CareTask[];
  /** 職員が介助に使える時間の割合（記録・見守り・申し送りなどを除いた残り） */
  efficiency: number;
  /** 1人が1週間に入浴する回数 */
  bathsPerWeek: number;
  /** ユニットごとの入浴の曜日（0=日〜6=土） */
  bathDays: Record<string, number[]>;
  /** 日中（この時間の間）は、介助がなくても見守りに最低1人いる */
  watchStart: number;
  watchEnd: number;
}

const h = (hour: number, minute = 0) => hour * 60 + minute;

export const defaultTasks: CareTask[] = [
  { id: "wake", label: "起床介助（着替え・洗面・排泄）", start: h(6), end: h(8), minutesPerResident: 6 },
  { id: "breakfast", label: "朝食（配膳・食事介助・口腔ケア）", start: h(7, 30), end: h(9), minutesPerResident: 8 },
  { id: "toilet-am", label: "排泄介助（午前）", start: h(9, 30), end: h(10, 30), minutesPerResident: 5 },
  { id: "lunch", label: "昼食（配膳・食事介助・口腔ケア）", start: h(11, 30), end: h(13), minutesPerResident: 8 },
  { id: "toilet-pm", label: "排泄介助（午後）", start: h(13), end: h(14), minutesPerResident: 5 },
  { id: "bath", label: "入浴介助", start: h(14), end: h(16), minutesPerResident: 30, bathing: true },
  { id: "snack", label: "おやつ・水分補給", start: h(15), end: h(15, 30), minutesPerResident: 3 },
  { id: "dinner", label: "夕食（配膳・食事介助・口腔ケア）", start: h(17, 30), end: h(19), minutesPerResident: 8 },
  { id: "bedtime", label: "就寝介助（着替え・排泄・口腔ケア）", start: h(18, 30), end: h(21), minutesPerResident: 6 },
];

/** ユニットごとに入浴の曜日をずらす（週4日。浴室を譲り合う想定） */
export function defaultBathDays(units: Unit[]): Record<string, number[]> {
  const result: Record<string, number[]> = {};
  units.forEach((u, i) => {
    const skip = [(i % 3) + 1, (i % 3) + 4];
    result[u.id] = [1, 2, 3, 4, 5, 6].filter((w) => !skip.includes(w));
  });
  return result;
}

export function defaultCareModel(units: Unit[]): CareModel {
  return {
    tasks: defaultTasks,
    efficiency: 0.8,
    bathsPerWeek: 2,
    bathDays: defaultBathDays(units),
    watchStart: h(7),
    watchEnd: h(20),
  };
}

/** 画面に出す時間帯（6時〜22時、30分刻み） */
export const HEAT_START = h(6);
export const HEAT_END = h(22);
export const HEAT_STEP = 30;

export function heatSlots(start = HEAT_START, end = HEAT_END, step = HEAT_STEP): number[] {
  const slots: number[] = [];
  for (let m = start; m < end; m += step) slots.push(m);
  return slots;
}

/** 2つの時間帯が重なる長さ（分） */
function overlap(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart));
}

/**
 * あるユニットの、ある曜日・時間帯（slot）の介助の量（職員の分）。
 * 介助は開始〜終了の間に均等に散らばると考え、slot と重なる割合だけ数える。
 */
export function careLoad(model: CareModel, unit: Unit, weekday: number, slotStart: number, slotMinutes = HEAT_STEP): number {
  let load = 0;
  model.tasks.forEach((t) => {
    if (t.end <= t.start) return;
    let share = 1;
    if (t.bathing) {
      const days = model.bathDays[unit.id] ?? [];
      if (!days.includes(weekday)) return;
      // 入浴の日に入る人の割合（週2回・週4日なら半分）
      share = Math.min(1, model.bathsPerWeek / days.length);
    }
    const total = unit.residents * share * t.minutesPerResident;
    load += (total * overlap(t.start, t.end, slotStart, slotStart + slotMinutes)) / (t.end - t.start);
  });
  return load;
}

/** 必要人数（小数第1位まで）。日中は見守りのために最低1人 */
export function requiredStaff(model: CareModel, unit: Unit, weekday: number, slotStart: number, slotMinutes = HEAT_STEP): number {
  const load = careLoad(model, unit, weekday, slotStart, slotMinutes);
  const byLoad = load / (slotMinutes * model.efficiency);
  const watch = slotStart >= model.watchStart && slotStart < model.watchEnd ? 1 : 0;
  return Math.round(Math.max(byLoad, watch) * 10) / 10;
}

/** 介助の人数に数える職員（介護職員。看護職員は医療の仕事が中心なので数えない） */
export function isCareWorker(s: Staff) {
  return s.role === "介護職員";
}

/** その時間にいる人数。unitId を省くと施設全体（遊軍を含む） */
export function staffedCount(cells: ScheduleCells, staff: Staff[], day: number, minute: number, unitId?: string): number {
  return staff.filter((s) => isCareWorker(s) && (unitId === undefined || s.unitId === unitId) && presentAt(cells, s.id, day, minute)).length;
}

export type Level = "short" | "tight" | "ok" | "none";

/** 配置人数と必要人数の差で色分けする。足りない＝赤、余裕が0.5人未満＝黄、それ以上＝緑 */
export function levelOf(staffed: number, required: number): Level {
  if (required <= 0) return "none";
  const diff = staffed - required;
  if (diff < -0.05) return "short";
  if (diff < 0.5) return "tight";
  return "ok";
}

const STORE_KEY = "work-schedule:care-model";

/** 介助の設定はこのブラウザに保存する（施設ごとに直せるようにするため） */
export function loadCareModel(units: Unit[]): CareModel {
  const base = defaultCareModel(units);
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<CareModel>;
    return {
      ...base,
      ...saved,
      tasks: Array.isArray(saved.tasks) ? saved.tasks : base.tasks,
      bathDays: { ...base.bathDays, ...(saved.bathDays ?? {}) },
    };
  } catch {
    return base;
  }
}

export function storeCareModel(model: CareModel | null) {
  try {
    if (model) window.localStorage.setItem(STORE_KEY, JSON.stringify(model));
    else window.localStorage.removeItem(STORE_KEY);
  } catch {
    // 保存できなくても画面はそのまま使える
  }
}
