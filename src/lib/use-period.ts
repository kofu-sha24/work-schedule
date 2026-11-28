"use client";

import { useEffect, useState } from "react";
import { targetPeriod, type Period } from "./period";

/**
 * 希望を受け付けている対象月を返す。
 * ページはビルド時に作られるため、日付はブラウザ側で計算する。
 * 最初の描画では null を返す。
 */
export function useTargetPeriod(): Period | null {
  const [period, setPeriod] = useState<Period | null>(null);
  useEffect(() => {
    setPeriod(targetPeriod());
  }, []);
  return period;
}
