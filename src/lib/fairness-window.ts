"use client";

import { useEffect, useState } from "react";
import { FAIRNESS_WINDOWS, type FairnessWindow } from "./fairness";

/**
 * 公平性を何か月まとめて見るか（今月だけ・3か月・6か月）。
 * 公平性の画面で選び、自動作成も同じ月数で持ち越しを数える。このブラウザに覚えておく。
 */
const KEY = "work-schedule:fairness-window";
export const DEFAULT_FAIRNESS_WINDOW: FairnessWindow = 3;

export function loadFairnessWindow(): FairnessWindow {
  try {
    const v = Number(window.localStorage.getItem(KEY));
    if ((FAIRNESS_WINDOWS as readonly number[]).includes(v)) return v as FairnessWindow;
  } catch {
    // 読めなければ決まりの値
  }
  return DEFAULT_FAIRNESS_WINDOW;
}

export function useFairnessWindow(): [FairnessWindow, (w: FairnessWindow) => void] {
  const [value, setValue] = useState<FairnessWindow>(DEFAULT_FAIRNESS_WINDOW);
  useEffect(() => setValue(loadFairnessWindow()), []);
  return [
    value,
    (w) => {
      setValue(w);
      try {
        window.localStorage.setItem(KEY, String(w));
      } catch {
        // 覚えられなくても、この画面では使える
      }
    },
  ];
}
