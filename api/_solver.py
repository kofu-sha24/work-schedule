"""
勤務表の自動作成（OR-Tools の CP-SAT ソルバーを使う）。

- 赤のルール（配置基準・勤務不可など）は「必ず守る条件」として入れる。
- 黄のルール（希望休・連勤など）は「破ると減点」にして、減点の合計が一番少ない表を選ぶ。
- 組めないときは、どの条件どうしがぶつかっているかを探して返す。

ルールの中身は画面側のチェック（src/lib/rules.ts）と同じにしている。
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any

from ortools.sat.python import cp_model

SHIFT_CODES = ["early", "day", "late", "night", "after", "off"]
REQUEST_KINDS = {"off", "unavailable", "noNight"}
CARE_ROLES = {"介護職員", "看護職員"}
# 早番・遅番・夜勤に入るのは介護職員だけとする（看護職員とその他の職種は日勤か休み）。
# ただし管理者が手で固定したマスはこの限りではない
ROTATING_ROLE = "介護職員"

# 減点の重み。大きいほど優先して守る
WEIGHTS = {
    "requestedOff": 20,  # 希望休
    "noNightDay": 15,  # 夜勤不可の日に夜勤
    "consecutive": 8,  # 連勤の上限を超える
    "restAfterNight": 6,  # 夜勤明けの翌日が休みでない
    "targetDaysOver": 5,  # 勤務日数が目安より許容幅を超えて少ない（1日ごと）。多い側は必ず守る条件
    "targetDays": 1,  # 勤務日数の目安からのずれ（許容幅の中でも、なるべく目安に近づける）
    "targetDaysAbove": 4,  # 勤務日数が目安より多い（1日ごと）。上限の中でも、目安より多く入れるのは控えめに
    "nightFairness": 3,  # 常勤の夜勤回数の最大と最小の差
    "nightShare": 10,  # 夜勤の回数が、勤務日数に応じた割り当て分から1回を超えてずれる（1回ごと）
    "weekendFairness": 5,  # 常勤の土日出勤の最大と最小の差
    "extraNight": 2,  # 必要人数より多い夜勤
    "weekendOther": 1,  # その他の職種の土日勤務
    "pairOverlap": 12,  # 「なるべく一緒に入れない」2人の勤務時間が重なる（重なる勤務の組ごと）
}
# 介助の量から出した必要人数を下回ったときの減点（0.1人・30分あたり）。
# ほかの減点は10倍して足すので、1人・30分足りないと 3 点分になる
SHORTAGE_WEIGHT_PER_TENTH = 3

MAX_STAFF = 80
MAX_UNITS = 12


class InputError(ValueError):
    """入力の形が正しくないとき"""


@dataclass
class Problem:
    days: int
    weekdays: list[int]
    units: list[dict[str, Any]]
    staff: list[dict[str, Any]]
    requests: dict[str, dict[int, str]]
    fixed: dict[str, dict[int, str]]
    shifts: dict[str, dict[str, Any]]
    settings: dict[str, int]
    # ユニットごとの必要人数（0.1人単位の整数）。demand[unitId][日-1][時間帯] 。時間帯は settings の日中の区切り
    demand: dict[str, list[list[int]]] | None = None
    # 前の月までの持ち越し。夜勤・土日の出勤が、同じ立場の人の平均より何回多かったか（少なければマイナス）
    carry: dict[str, dict[str, int]] = field(default_factory=dict)
    # 一緒に入れたくない組み合わせ。[{"a": 職員ID, "b": 職員ID, "strength": "must" | "prefer"}]
    pairs: list[dict[str, str]] = field(default_factory=list)


def _int(value: Any, name: str, low: int, high: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int) or not (low <= value <= high):
        raise InputError(f"{name} の値が正しくありません")
    return value


def _str(value: Any, name: str, max_len: int = 64) -> str:
    if not isinstance(value, str) or not (0 < len(value) <= max_len):
        raise InputError(f"{name} の値が正しくありません")
    return value


def _day_map(raw: Any, name: str, days: int, allowed: set[str], staff_ids: set[str]) -> dict[str, dict[int, str]]:
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise InputError(f"{name} の形が正しくありません")
    result: dict[str, dict[int, str]] = {}
    for staff_id, row in raw.items():
        if staff_id not in staff_ids or not isinstance(row, dict):
            raise InputError(f"{name} に知らない職員が入っています")
        clean: dict[int, str] = {}
        for day, value in row.items():
            try:
                d = int(day)
            except (TypeError, ValueError):
                raise InputError(f"{name} の日付が正しくありません") from None
            if not (1 <= d <= days) or value not in allowed:
                raise InputError(f"{name} の値が正しくありません")
            clean[d] = value
        result[staff_id] = clean
    return result


def parse_problem(data: Any) -> Problem:
    """画面から届いたJSONを確かめて、Problem にする"""
    if not isinstance(data, dict):
        raise InputError("入力の形が正しくありません")
    days = _int(data.get("days"), "days", 28, 31)

    weekdays = data.get("weekdays")
    if not isinstance(weekdays, list) or len(weekdays) != days:
        raise InputError("weekdays の値が正しくありません")
    weekdays = [_int(w, "weekdays", 0, 6) for w in weekdays]

    units_raw = data.get("units")
    if not isinstance(units_raw, list) or not (1 <= len(units_raw) <= MAX_UNITS):
        raise InputError("units の値が正しくありません")
    units = [{"id": _str(u.get("id"), "units.id"), "name": _str(u.get("name"), "units.name")} for u in units_raw]

    staff_raw = data.get("staff")
    if not isinstance(staff_raw, list) or not (1 <= len(staff_raw) <= MAX_STAFF):
        raise InputError("staff の値が正しくありません")
    staff = []
    for s in staff_raw:
        if not isinstance(s, dict):
            raise InputError("staff の形が正しくありません")
        staff.append(
            {
                "id": _str(s.get("id"), "staff.id"),
                "name": _str(s.get("name"), "staff.name"),
                "unitId": _str(s.get("unitId"), "staff.unitId"),
                "role": _str(s.get("role"), "staff.role"),
                "employment": _str(s.get("employment"), "staff.employment"),
                "canNightShift": bool(s.get("canNightShift")),
                "targetDays": _int(s.get("targetDays"), "staff.targetDays", 0, 31),
            }
        )
    staff_ids = {s["id"] for s in staff}
    if len(staff_ids) != len(staff):
        raise InputError("職員のIDが重なっています")

    shifts_raw = data.get("shifts")
    if not isinstance(shifts_raw, dict) or set(shifts_raw) != set(SHIFT_CODES):
        raise InputError("shifts の値が正しくありません")
    shifts: dict[str, dict[str, Any]] = {}
    for code in SHIFT_CODES:
        t = shifts_raw[code]
        start, end = t.get("start"), t.get("end")
        if (start is None) != (end is None):
            raise InputError("shifts の時刻が正しくありません")
        if start is not None:
            start = _int(start, "shifts.start", 0, 48 * 60)
            end = _int(end, "shifts.end", start + 1, 48 * 60)
        shifts[code] = {"start": start, "end": end, "symbol": _str(t.get("symbol"), "shifts.symbol", 4), "isWorkDay": bool(t.get("isWorkDay"))}

    st = data.get("settings")
    if not isinstance(st, dict):
        raise InputError("settings の値が正しくありません")
    settings = {
        "dayStart": _int(st.get("dayStart"), "dayStart", 0, 24 * 60),
        "dayEnd": _int(st.get("dayEnd"), "dayEnd", 0, 24 * 60),
        "slotMinutes": _int(st.get("slotMinutes"), "slotMinutes", 5, 240),
        "nightMin": _int(st.get("nightMin"), "nightMin", 0, MAX_STAFF),
        "maxConsecutive": _int(st.get("maxConsecutive"), "maxConsecutive", 1, 31),
        "targetDaysTolerance": _int(st.get("targetDaysTolerance"), "targetDaysTolerance", 0, 31),
    }
    if settings["dayStart"] >= settings["dayEnd"]:
        raise InputError("dayStart と dayEnd の値が正しくありません")

    slot_count = len(range(settings["dayStart"], settings["dayEnd"], settings["slotMinutes"]))
    demand = _demand(data.get("demand"), days, slot_count, {u["id"] for u in units})

    return Problem(
        days=days,
        weekdays=weekdays,
        units=units,
        staff=staff,
        requests=_day_map(data.get("requests"), "requests", days, REQUEST_KINDS, staff_ids),
        fixed=_day_map(data.get("fixed"), "fixed", days, set(SHIFT_CODES), staff_ids),
        shifts=shifts,
        settings=settings,
        demand=demand,
        carry=_carry(data.get("carry"), staff_ids),
        pairs=_pairs(data.get("pairs"), staff_ids),
    )


def _pairs(raw: Any, staff_ids: set[str]) -> list[dict[str, str]]:
    """一緒に入れたくない組み合わせを確かめる。なければ空"""
    if raw is None:
        return []
    if not isinstance(raw, list) or len(raw) > MAX_STAFF * 4:
        raise InputError("pairs の形が正しくありません")
    result = []
    for item in raw:
        if not isinstance(item, dict):
            raise InputError("pairs の形が正しくありません")
        a, b, strength = item.get("a"), item.get("b"), item.get("strength")
        if a not in staff_ids or b not in staff_ids or a == b or strength not in ("must", "prefer"):
            raise InputError("pairs の値が正しくありません")
        result.append({"a": a, "b": b, "strength": strength})
    return result


def _carry(raw: Any, staff_ids: set[str]) -> dict[str, dict[str, int]]:
    """前の月までの持ち越しを確かめる。なければ空"""
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise InputError("carry の形が正しくありません")
    result: dict[str, dict[str, int]] = {}
    for staff_id, c in raw.items():
        if staff_id not in staff_ids or not isinstance(c, dict):
            raise InputError("carry の形が正しくありません")
        result[staff_id] = {k: _int(c.get(k, 0), "carry", -31, 31) for k in ("nights", "weekends")}
    return result


def _demand(raw: Any, days: int, slot_count: int, unit_ids: set[str]) -> dict[str, list[list[int]]] | None:
    """必要人数の表を確かめる。なければ None（必要人数は使わない）"""
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise InputError("demand の形が正しくありません")
    result: dict[str, list[list[int]]] = {}
    for unit_id, table in raw.items():
        if unit_id not in unit_ids or not isinstance(table, list) or len(table) != days:
            raise InputError("demand の形が正しくありません")
        rows = []
        for row in table:
            if not isinstance(row, list) or len(row) != slot_count:
                raise InputError("demand の形が正しくありません")
            rows.append([_int(v, "demand", 0, 200) for v in row])
        result[unit_id] = rows
    return result


class _Builder:
    """CP-SAT のモデルを組み立てる"""

    def __init__(self, p: Problem):
        self.p = p
        self.m = cp_model.CpModel()
        D = p.days
        self.x = {
            (s["id"], d, k): self.m.NewBoolVar(f"x_{s['id']}_{d}_{k}")
            for s in p.staff
            for d in range(1, D + 1)
            for k in SHIFT_CODES
        }
        # 組めないときの理由を探すための「スイッチ」。スイッチが入っているときだけ、その条件を守らせる
        self.switches: list[tuple[cp_model.IntVar, dict[str, Any]]] = []
        self.penalties: list[Any] = []
        self.shortages: list[Any] = []
        # 10倍せずにそのまま足す減点（人数倍した細かい単位で数えるもの）
        self.fine_penalties: list[Any] = []
        # 結果の報告用（必要人数, その時間にいる人の変数）
        self.demand_checks: list[tuple[int, list[Any]]] = []

    def switch(self, info: dict[str, Any]) -> cp_model.IntVar:
        lit = self.m.NewBoolVar(f"a_{len(self.switches)}")
        self.switches.append((lit, info))
        return lit

    def build(self) -> None:
        p, m, x = self.p, self.m, self.x
        D = p.days
        st = p.settings
        names = {s["id"]: s["name"] for s in p.staff}
        unit_names = {u["id"]: u["name"] for u in p.units}

        # --- 必ず守る条件（構造）---
        for s in p.staff:
            i = s["id"]
            fixed = p.fixed.get(i, {})
            for d in range(1, D + 1):
                m.AddExactlyOne(x[i, d, k] for k in SHIFT_CODES)
                pinned = d in fixed
                # 夜勤に入れない職員は、固定されていても夜勤にしない（赤のルール）
                if not s["canNightShift"]:
                    m.Add(x[i, d, "night"] == 0)
                if not pinned:
                    if s["role"] != ROTATING_ROLE:
                        for k in ("early", "late", "night", "after"):
                            m.Add(x[i, d, k] == 0)
                    # 1日目の「明」は前月の夜勤の続きなので、固定されたときだけ認める
                    if d == 1:
                        m.Add(x[i, d, "after"] == 0)
                # 夜勤の翌日は明。明の前日は夜勤
                if d < D:
                    m.Add(x[i, d + 1, "after"] == x[i, d, "night"])

        # --- 必ず守る条件（理由を探せるようにスイッチ付き）---
        for s in p.staff:
            i = s["id"]
            for d, code in sorted(p.fixed.get(i, {}).items()):
                note = "（夜勤に入れない職員です）" if code == "night" and not s["canNightShift"] else ""
                lit = self.switch({"kind": "fixed", "day": d, "staffId": i, "unitId": s["unitId"], "message": f"{names[i]}さんに固定した「{p.shifts[code]['symbol']}」{note}"})
                m.Add(x[i, d, code] == 1).OnlyEnforceIf(lit)
            for d, kind in sorted(p.requests.get(i, {}).items()):
                if kind == "unavailable":
                    lit = self.switch({"kind": "unavailable", "day": d, "staffId": i, "unitId": s["unitId"], "message": f"{names[i]}さんの勤務不可"})
                    m.Add(x[i, d, "off"] == 1).OnlyEnforceIf(lit)

        # 勤務日数は「目安＋許容幅」を超えない。非常勤の人が契約より大幅に多く働く勤務表は使えないため
        for s in p.staff:
            i = s["id"]
            cap = s["targetDays"] + st["targetDaysTolerance"]
            lit = self.switch({"kind": "workDaysMax", "day": None, "staffId": i, "unitId": s["unitId"], "message": f"{names[i]}さんの勤務日数を{cap}日（目安{s['targetDays']}日＋{st['targetDaysTolerance']}日）までにすること"})
            m.Add(sum(x[i, d, k] for d in range(1, D + 1) for k in SHIFT_CODES if p.shifts[k]["isWorkDay"]) <= cap).OnlyEnforceIf(lit)

        slots = list(range(st["dayStart"], st["dayEnd"], st["slotMinutes"]))
        for d in range(1, D + 1):
            for u in p.units:
                members = [s["id"] for s in p.staff if s["unitId"] == u["id"] and s["role"] in CARE_ROLES]
                lit = self.switch(
                    {
                        "kind": "unitCoverage",
                        "day": d,
                        "staffId": None,
                        "unitId": u["id"],
                        "message": f"{unit_names[u['id']]}ユニットに日中（{_hm(st['dayStart'])}〜{_hm(st['dayEnd'])}）いつも1人以上いること",
                    }
                )
                for minute in slots:
                    m.Add(sum(self._presence(members, d, minute)) >= 1).OnlyEnforceIf(lit)

            lit = self.switch({"kind": "nightCount", "day": d, "staffId": None, "unitId": None, "message": f"夜勤が{st['nightMin']}人以上いること"})
            m.Add(sum(x[s["id"], d, "night"] for s in p.staff) >= st["nightMin"]).OnlyEnforceIf(lit)

        # --- 一緒に入れたくない2人（必ず: スイッチ付き / なるべく: 減点）---
        clashes = self._clashing_shift_pairs()
        for pair in p.pairs:
            a, b = pair["a"], pair["b"]
            must = pair["strength"] == "must"
            lit = self.switch({"kind": "pair", "day": None, "staffId": a, "unitId": None, "message": f"{names[a]}さんと{names[b]}さんの勤務時間を重ねないこと"}) if must else None
            for d in range(1, D + 1):
                for offset_a, ka, offset_b, kb in clashes:
                    da, db = d + offset_a, d + offset_b
                    if not (1 <= da <= D and 1 <= db <= D):
                        continue
                    both = [x[a, da, ka], x[b, db, kb]]
                    if must:
                        m.Add(sum(both) <= 1).OnlyEnforceIf(lit)
                    else:
                        clash = m.NewBoolVar("")
                        m.Add(clash >= sum(both) - 1)
                        self.penalties.append(WEIGHTS["pairOverlap"] * clash)

        # --- なるべく守る条件（減点）---
        W = WEIGHTS
        work = {(s["id"], d): sum(x[s["id"], d, k] for k in SHIFT_CODES if p.shifts[k]["isWorkDay"]) for s in p.staff for d in range(1, D + 1)}
        for s in p.staff:
            i = s["id"]
            for d, kind in p.requests.get(i, {}).items():
                if kind == "off":
                    self.penalties.append(W["requestedOff"] * (1 - x[i, d, "off"]))
                elif kind == "noNight":
                    self.penalties.append(W["noNightDay"] * x[i, d, "night"])
            for d in range(1, D):
                b = m.NewBoolVar("")
                m.Add(b >= x[i, d, "after"] - x[i, d + 1, "off"])
                self.penalties.append(W["restAfterNight"] * b)
            span = st["maxConsecutive"] + 1
            for d in range(1, D - span + 2):
                b = m.NewBoolVar("")
                m.Add(sum(work[i, e] for e in range(d, d + span)) <= st["maxConsecutive"] + b)
                self.penalties.append(W["consecutive"] * b)
            total = sum(work[i, d] for d in range(1, D + 1))
            dev = m.NewIntVar(0, D, "")
            m.Add(dev >= total - s["targetDays"])
            m.Add(dev >= s["targetDays"] - total)
            under = m.NewIntVar(0, D, "")
            m.Add(under >= s["targetDays"] - st["targetDaysTolerance"] - total)
            above = m.NewIntVar(0, D, "")
            m.Add(above >= total - s["targetDays"])
            self.penalties.append(W["targetDays"] * dev + W["targetDaysOver"] * under + W["targetDaysAbove"] * above)
            if s["role"] not in CARE_ROLES:
                for d in range(1, D + 1):
                    if p.weekdays[d - 1] in (0, 6):
                        self.penalties.append(W["weekendOther"] * work[i, d])

        for d in range(1, D + 1):
            extra = m.NewIntVar(0, len(p.staff), "")
            m.Add(extra >= sum(x[s["id"], d, "night"] for s in p.staff) - st["nightMin"])
            self.penalties.append(W["extraNight"] * extra)

        # 夜勤は、夜勤に入れる介護職員に勤務日数の目安に応じて割り振った回数に近づける。
        # 遊軍のようにユニットの日中に数えない人へ夜勤が偏るのを防ぐ
        capable = [s for s in p.staff if s["canNightShift"] and s["role"] == ROTATING_ROLE]
        total_target = sum(s["targetDays"] for s in capable)
        if capable and total_target > 0:
            for s in capable:
                share = round(st["nightMin"] * D * s["targetDays"] / total_target)
                # 前の月までに多かった人は、その分を引いた回数に近づける
                n = sum(x[s["id"], d, "night"] for d in range(1, D + 1)) + p.carry.get(s["id"], {}).get("nights", 0)
                over = m.NewIntVar(0, 2 * D, "")
                m.Add(over >= n - share - 1)
                m.Add(over >= share - 1 - n)
                self.penalties.append(W["nightShare"] * over)

        night_staff = [s["id"] for s in p.staff if s["canNightShift"] and s["employment"] == "常勤" and s["role"] == ROTATING_ROLE]
        if len(night_staff) >= 2:
            # 回数は、前の月までの持ち越しを足してから比べる（何か月かを通してそろえる）
            counts = [sum(x[i, d, "night"] for d in range(1, D + 1)) + p.carry.get(i, {}).get("nights", 0) for i in night_staff]
            hi = m.NewIntVar(-D, 2 * D, "")
            lo = m.NewIntVar(-D, 2 * D, "")
            m.AddMaxEquality(hi, counts)
            m.AddMinEquality(lo, counts)
            self.penalties.append(W["nightFairness"] * (hi - lo))

            # 土日の出勤（明けは数えない）も、同じ立場の人どうしでなるべくそろえる
            weekend_days = [d for d in range(1, D + 1) if p.weekdays[d - 1] in (0, 6)]
            if weekend_days:
                wcounts = [
                    sum(x[i, d, k] for d in weekend_days for k in ("early", "day", "late", "night")) + p.carry.get(i, {}).get("weekends", 0)
                    for i in night_staff
                ]
                whi = m.NewIntVar(-D, 2 * D, "")
                wlo = m.NewIntVar(-D, 2 * D, "")
                m.AddMaxEquality(whi, wcounts)
                m.AddMinEquality(wlo, wcounts)
                self.penalties.append(W["weekendFairness"] * (whi - wlo))
                # 前の月からの持ち越しがあるときは、一人ひとりの「持ち越しを足した回数」の平均からのずれも少し減点する。
                # 最大と最小の差だけだと端の人しか動かす手がかりがなく、持ち越しが多い月はそろわなかった。
                # 平均を整数で扱うため人数倍して数える（1人分のずれ1日 = 人数点）。
                # 持ち越しがない月に入れると、時間内に希望休を守りきれないことがあったので、入れない
                if any(p.carry.get(i, {}).get("weekends", 0) for i in night_staff):
                    N = len(night_staff)
                    total_w = sum(wcounts)
                    for w in wcounts:
                        dev = m.NewIntVar(0, 4 * N * D, "")
                        m.Add(dev >= N * w - total_w)
                        m.Add(dev >= total_w - N * w)
                        self.fine_penalties.append(dev)

        # 介助の量から出した必要人数（なるべく守る）
        if p.demand:
            for unit_id, table in p.demand.items():
                members = [s["id"] for s in p.staff if s["unitId"] == unit_id and s["role"] == ROTATING_ROLE]
                for d in range(1, D + 1):
                    for j, minute in enumerate(slots):
                        need = table[d - 1][j]
                        if need <= 0:
                            continue
                        present = self._presence(members, d, minute)
                        short = m.NewIntVar(0, need, "")
                        m.Add(short >= need - 10 * sum(present))
                        self.shortages.append(short)
                        self.demand_checks.append((need, present))

        m.Minimize(10 * sum(self.penalties) + sum(self.fine_penalties) + SHORTAGE_WEIGHT_PER_TENTH * sum(self.shortages))

    def _clashing_shift_pairs(self) -> list[tuple[int, str, int, str]]:
        """
        勤務時間が重なる勤務の組を、日のずれつきで返す。(Aの日のずれ, Aの勤務, Bの日のずれ, Bの勤務)
        同じ日の組（早番と遅番など）と、前日の夜勤が翌朝まで続く分（前日の夜勤と翌日の早番など）を、
        どちらの人から見ても数えられるように両向きで入れる
        """
        timed = [(k, t["start"], t["end"]) for k, t in self.p.shifts.items() if t["start"] is not None and t["end"] is not None]
        result = []
        for ka, sa, ea in timed:
            for kb, sb, eb in timed:
                if max(sa, sb) < min(ea, eb):
                    result.append((0, ka, 0, kb))
                # A が前日の勤務（24時を超えて続く）、B が当日の勤務
                if max(sa - 1440, sb) < min(ea - 1440, eb):
                    result.append((-1, ka, 0, kb))
                # B が前日の勤務、A が当日の勤務
                if max(sa, sb - 1440) < min(ea, eb - 1440):
                    result.append((0, ka, -1, kb))
        return result

    def _presence(self, members: list[str], d: int, minute: int) -> list[Any]:
        """その時間にいる人を表す変数の一覧（前日の夜勤の続きも含む）"""
        p, x = self.p, self.x
        terms = []
        for i in members:
            for k in SHIFT_CODES:
                t = p.shifts[k]
                if t["start"] is None:
                    continue
                if t["start"] <= minute < min(t["end"], 24 * 60):
                    terms.append(x[i, d, k])
                if d > 1 and t["end"] > 24 * 60 and minute < t["end"] - 24 * 60:
                    terms.append(x[i, d - 1, k])
        return terms


def _hm(minute: int) -> str:
    return f"{minute // 60}:{minute % 60:02d}"


def _solver(seconds: float, workers: int, first_only: bool = False) -> cp_model.CpSolver:
    s = cp_model.CpSolver()
    s.parameters.max_time_in_seconds = seconds
    s.parameters.num_workers = workers
    s.parameters.random_seed = 1
    if first_only:
        s.parameters.stop_after_first_solution = True
    return s


def _find_conflicts(b: _Builder, deadline: float) -> list[dict[str, Any]]:
    """
    組めないとき、ぶつかっている条件の組を探す。
    1. スイッチを全部入れて解き、ソルバーに「組めない原因になったスイッチ」を出させる
    2. その中から1つずつ外してみて、外しても組めないままなら原因から除く（最後まで残ったものが本当にぶつかっている条件）
    """
    m = b.m
    lit_info = {lit.Index(): info for lit, info in b.switches}
    all_lits = [lit for lit, _ in b.switches]

    def infeasible_core(lits: list[Any], seconds: float) -> list[int] | None:
        m.ClearAssumptions()
        m.AddAssumptions(lits)
        solver = _solver(max(0.1, seconds), 1, first_only=True)
        status = solver.Solve(m)
        if status == cp_model.INFEASIBLE:
            return list(solver.SufficientAssumptionsForInfeasibility())
        return None

    # 理由を探すときは減点は関係ないので、目的を外して軽くする
    m.ClearObjective()
    core = infeasible_core(all_lits, max(0.5, deadline - time.time()))
    if core is None:
        return []
    by_index = {lit.Index(): lit for lit in all_lits}
    current = [i for i in core if i in by_index]
    i = 0
    while i < len(current) and time.time() < deadline:
        trial = current[:i] + current[i + 1 :]
        smaller = infeasible_core([by_index[j] for j in trial], min(2.0, deadline - time.time()))
        if smaller is not None:
            current = [j for j in trial if j in set(smaller)] or trial
        else:
            i += 1
    m.ClearAssumptions()
    conflicts = [lit_info[j] for j in current]
    conflicts.sort(key=lambda c: (c["day"] or 0, c["kind"], c["unitId"] or "", c["staffId"] or ""))
    return conflicts


def solve(p: Problem, time_limit: float = 9.0, workers: int = 4) -> dict[str, Any]:
    started = time.time()
    b = _Builder(p)
    b.build()
    for lit, _ in b.switches:
        b.m.Add(lit == 1)
    solver = _solver(time_limit, workers)
    status = solver.Solve(b.m)
    elapsed = round(time.time() - started, 2)

    if status in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        cells: dict[str, dict[str, str]] = {}
        for s in p.staff:
            row = {}
            for d in range(1, p.days + 1):
                for k in SHIFT_CODES:
                    if solver.Value(b.x[s["id"], d, k]):
                        row[str(d)] = k
                        break
            cells[s["id"]] = row
        return {
            "status": "ok",
            "optimal": status == cp_model.OPTIMAL,
            "penalty": round(solver.ObjectiveValue() / 10, 1),
            # 必要人数に足りない量（人・30分）。途中で打ち切ったときも、実際の表から数え直す
            "shortage": round(sum(max(0, need - 10 * sum(solver.Value(v) for v in present)) for need, present in b.demand_checks) / 10, 1),
            "seconds": elapsed,
            "cells": cells,
        }

    if status == cp_model.INFEASIBLE:
        # スイッチを固定せずに作り直して、原因を探す
        b2 = _Builder(p)
        b2.build()
        conflicts = _find_conflicts(b2, time.time() + max(3.0, time_limit))
        return {"status": "infeasible", "seconds": round(time.time() - started, 2), "conflicts": conflicts}

    return {"status": "timeout", "seconds": elapsed}
