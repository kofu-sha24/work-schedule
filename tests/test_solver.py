"""
自動作成（api/_solver.py）のテスト。

    python3 -m pip install -r requirements.txt pytest
    python3 -m pytest tests
"""

import copy
import json
import os
import sys

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "api"))

from _solver import InputError, parse_problem, solve  # noqa: E402

with open(os.path.join(ROOT, "tests", "fixtures", "demo-2027-01.json"), encoding="utf-8") as f:
    DEMO = json.load(f)

SHIFTS = DEMO["shifts"]


def present(cells, staff_id, day, minute):
    """画面側の presentAt（src/lib/rules.ts）と同じ数え方"""
    today = cells[staff_id].get(str(day))
    if today:
        t = SHIFTS[today]
        if t["start"] is not None and t["start"] <= minute < min(t["end"], 1440):
            return True
    prev = cells[staff_id].get(str(day - 1))
    if prev:
        t = SHIFTS[prev]
        if t["end"] is not None and t["end"] > 1440 and minute < t["end"] - 1440:
            return True
    return False


def assert_hard_rules(data, cells):
    """赤のルールをすべて守っているか"""
    st = data["settings"]
    days = data["days"]
    care = {"介護職員", "看護職員"}
    for d in range(1, days + 1):
        for u in data["units"]:
            members = [s["id"] for s in data["staff"] if s["unitId"] == u["id"] and s["role"] in care]
            for minute in range(st["dayStart"], st["dayEnd"], st["slotMinutes"]):
                assert any(present(cells, i, d, minute) for i in members), (d, u["id"], minute)
        assert sum(cells[s["id"]][str(d)] == "night" for s in data["staff"]) >= st["nightMin"], d
    for s in data["staff"]:
        row = cells[s["id"]]
        assert len(row) == days
        for d in range(1, days + 1):
            code = row[str(d)]
            if code == "night":
                assert s["canNightShift"]
                if d < days:
                    assert row[str(d + 1)] == "after"
            if code == "after":
                assert d > 1 and row[str(d - 1)] == "night"
            if data["requests"].get(s["id"], {}).get(str(d)) == "unavailable":
                assert code == "off"


def test_demo_facility_is_solved_within_rules():
    result = solve(parse_problem(DEMO), time_limit=6)
    assert result["status"] == "ok"
    assert_hard_rules(DEMO, result["cells"])


def test_requested_days_off_are_kept_when_possible():
    result = solve(parse_problem(DEMO), time_limit=6)
    cells = result["cells"]
    wishes = [(i, d) for i, row in DEMO["requests"].items() for d, kind in row.items() if kind == "off"]
    kept = sum(cells[i][d] == "off" for i, d in wishes)
    # 希望休はすべて叶う（デモのデータでは叶えられる）
    assert kept == len(wishes)


def test_fixed_cells_are_respected():
    data = copy.deepcopy(DEMO)
    data["fixed"] = {"s01": {"10": "night", "11": "after", "12": "off"}, "s21": {"3": "off"}}
    result = solve(parse_problem(data), time_limit=6)
    assert result["status"] == "ok"
    cells = result["cells"]
    assert cells["s01"]["10"] == "night" and cells["s01"]["11"] == "after" and cells["s01"]["12"] == "off"
    assert cells["s21"]["3"] == "off"
    assert_hard_rules(data, cells)


def test_conflicts_are_explained_when_unit_has_nobody():
    data = copy.deepcopy(DEMO)
    for s in data["staff"]:
        if s["unitId"] == "u1":
            data["requests"].setdefault(s["id"], {})["5"] = "unavailable"
    result = solve(parse_problem(data), time_limit=6)
    assert result["status"] == "infeasible"
    kinds = {(c["kind"], c["day"], c["unitId"]) for c in result["conflicts"]}
    # ひまわりユニットの5日の配置と、ひまわりの職員の勤務不可がぶつかっている
    assert ("unitCoverage", 5, "u1") in kinds
    assert all(c["day"] == 5 and c["unitId"] == "u1" for c in result["conflicts"])
    assert any(c["kind"] == "unavailable" for c in result["conflicts"])


def test_conflicts_include_fixed_cells():
    data = copy.deepcopy(DEMO)
    # 夜勤に入れない職員の夜勤を固定する
    data["fixed"] = {"s04": {"8": "night"}}
    result = solve(parse_problem(data), time_limit=6)
    assert result["status"] == "infeasible"
    assert [(c["kind"], c["staffId"], c["day"]) for c in result["conflicts"]] == [("fixed", "s04", 8)]


def shortage(data, cells):
    """必要人数に足りない量（0.1人・30分単位の合計）"""
    st = data["settings"]
    slots = list(range(st["dayStart"], st["dayEnd"], st["slotMinutes"]))
    total = 0
    for unit_id, table in data["demand"].items():
        members = [s["id"] for s in data["staff"] if s["unitId"] == unit_id and s["role"] == "介護職員"]
        for d in range(1, data["days"] + 1):
            for j, minute in enumerate(slots):
                count = sum(present(cells, i, d, minute) for i in members)
                total += max(0, table[d - 1][j] - 10 * count)
    return total


def test_demand_reduces_understaffed_time():
    without = copy.deepcopy(DEMO)
    without.pop("demand")
    base = solve(parse_problem(without), time_limit=6)
    tuned = solve(parse_problem(DEMO), time_limit=6)
    assert tuned["status"] == "ok"
    assert_hard_rules(DEMO, tuned["cells"])
    # 必要人数を渡すと、足りない時間が減る
    assert shortage(DEMO, tuned["cells"]) < shortage(DEMO, base["cells"])
    assert tuned["shortage"] * 10 == pytest.approx(shortage(DEMO, tuned["cells"]))


def test_nights_and_weekends_are_shared_fairly():
    # 本番と同じ制限時間で解く（短いと土日の差を詰め切れないことがある）
    result = solve(parse_problem(DEMO), time_limit=9)
    cells = result["cells"]
    peers = [s["id"] for s in DEMO["staff"] if s["role"] == "介護職員" and s["employment"] == "常勤" and s["canNightShift"]]
    nights = [sum(v == "night" for v in cells[i].values()) for i in peers]
    weekends = [
        sum(1 for d, v in cells[i].items() if DEMO["weekdays"][int(d) - 1] in (0, 6) and v in ("early", "day", "late", "night"))
        for i in peers
    ]
    # 夜勤に入る常勤の介護職員どうしで、夜勤の回数の差は3回まで、土日の出勤の差は5日まで。
    # 勤務日数の上限を必ず守るようにしてから、土日の差は解くたびに4〜5日でゆれる（設計判断30）
    assert max(nights) - min(nights) <= 3, nights
    assert max(weekends) - min(weekends) <= 5, weekends


def work_days(cells, staff_id):
    return sum(SHIFTS[v]["isWorkDay"] for v in cells[staff_id].values())


def test_work_days_never_exceed_target_plus_tolerance():
    result = solve(parse_problem(DEMO), time_limit=6)
    tol = DEMO["settings"]["targetDaysTolerance"]
    # 非常勤の人を含め、勤務日数は「目安＋許容幅」を超えない（以前は目安12日の人が19日になっていた）
    for s in DEMO["staff"]:
        assert work_days(result["cells"], s["id"]) <= s["targetDays"] + tol, s["name"]


def test_conflicts_name_the_work_day_limit():
    data = copy.deepcopy(DEMO)
    # 目安10日の人に、上限の12日を超える13日分の日勤を固定する
    data["fixed"] = {"s08": {str(d): "day" for d in range(1, 14)}}
    result = solve(parse_problem(data), time_limit=6)
    assert result["status"] == "infeasible"
    kinds = {(c["kind"], c["staffId"]) for c in result["conflicts"]}
    assert ("workDaysMax", "s08") in kinds


def weekend_shifts(cells, staff_id):
    return sum(1 for d, v in cells[staff_id].items() if DEMO["weekdays"][int(d) - 1] in (0, 6) and v in ("early", "day", "late", "night"))


def night_shifts(cells, staff_id):
    return sum(v == "night" for v in cells[staff_id].values())


@pytest.mark.parametrize("kind", ["weekends", "nights"])
def test_carry_from_earlier_months_is_balanced(kind):
    data = copy.deepcopy(DEMO)
    # 同じユニットの s01 は前の月までに平均より3回多く、s02 は3回少なかった
    data["carry"] = {"s01": {kind: 3}, "s02": {kind: -3}}
    result = solve(parse_problem(data), time_limit=9)
    assert result["status"] == "ok"
    cells = result["cells"]
    assert_hard_rules(data, cells)
    count = weekend_shifts if kind == "weekends" else night_shifts
    # 今月は、多かった人を少なめに、少なかった人を多めにする（1か月で全部は取り戻さない）
    assert count(cells, "s01") < count(cells, "s02"), (count(cells, "s01"), count(cells, "s02"))


def overlaps(cells, a, b, days):
    """2人の勤務時間が重なる日があるか（画面側の overlapOnDay と同じ考え方）"""
    def iv(code, d):
        t = SHIFTS[code]
        if t["start"] is None:
            return None
        return ((d - 1) * 1440 + t["start"], (d - 1) * 1440 + t["end"])
    spans = lambda i: [iv(cells[i][str(d)], d) for d in range(1, days + 1)]
    return any(x and y and max(x[0], y[0]) < min(x[1], y[1]) for x in spans(a) for y in spans(b))


def test_must_pair_never_overlaps():
    data = copy.deepcopy(DEMO)
    # 同じユニットの2人を、必ず一緒に入れない
    data["pairs"] = [{"a": "s02", "b": "s03", "strength": "must"}]
    result = solve(parse_problem(data), time_limit=9)
    assert result["status"] == "ok"
    assert_hard_rules(data, result["cells"])
    assert not overlaps(result["cells"], "s02", "s03", DEMO["days"])


def test_must_pair_conflict_is_explained():
    data = copy.deepcopy(DEMO)
    data["pairs"] = [{"a": "s02", "b": "s03", "strength": "must"}]
    # 2人とも10日に日勤で固定すると、組めない
    data["fixed"] = {"s02": {"10": "day"}, "s03": {"10": "day"}}
    result = solve(parse_problem(data), time_limit=6)
    assert result["status"] == "infeasible"
    kinds = {c["kind"] for c in result["conflicts"]}
    assert "pair" in kinds and "fixed" in kinds


@pytest.mark.parametrize(
    "change",
    [
        lambda d: d.update(days=40),
        lambda d: d["staff"].append(dict(d["staff"][0])),
        lambda d: d.update(requests={"nobody": {"1": "off"}}),
        lambda d: d.update(fixed={"s01": {"1": "holiday"}}),
        lambda d: d.update(fixed={"s01": {"32": "off"}}),
        lambda d: d["shifts"].pop("night"),
        lambda d: d["demand"].update(u1=[[1]] * d["days"]),
        lambda d: d["demand"].update(nowhere=d["demand"]["u1"]),
        lambda d: d["demand"]["u1"][0].__setitem__(0, -1),
        lambda d: d.update(carry={"nobody": {"nights": 1}}),
        lambda d: d.update(carry={"s01": {"weekends": 99}}),
        lambda d: d.update(pairs=[{"a": "s01", "b": "s01", "strength": "must"}]),
        lambda d: d.update(pairs=[{"a": "s01", "b": "s02", "strength": "maybe"}]),
    ],
)
def test_invalid_input_is_rejected(change):
    data = copy.deepcopy(DEMO)
    change(data)
    with pytest.raises(InputError):
        parse_problem(data)
