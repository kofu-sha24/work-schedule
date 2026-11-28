import type { DayRequest } from "@/lib/types";

export const requestLabels: Record<DayRequest, { label: string; short: string; className: string; help: string }> = {
  off: {
    label: "希望休",
    short: "休",
    className: "bg-off text-off-ink",
    help: "できれば休みたい日。なるべく希望どおりにします",
  },
  unavailable: {
    label: "勤務不可",
    short: "不可",
    className: "bg-ng text-ng-ink",
    help: "どうしても働けない日。必ず休みにします",
  },
  noNight: {
    label: "夜勤不可",
    short: "夜×",
    className: "bg-night text-night-ink",
    help: "日勤なら入れるが、夜勤には入れない日",
  },
};
