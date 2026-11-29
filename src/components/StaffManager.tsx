"use client";

import { useState } from "react";
import AdminGate, { type AdminContext } from "@/components/AdminGate";
import { FIXED_GROUPS, groupName, groupOrderOf } from "@/lib/demo-data";
import { deletePair, deleteUnit, resetDemoFacility, savePair, saveStaff, saveUnit, setRetired, validatePair, validateStaff } from "@/lib/facility-store";
import { errorMessage } from "@/lib/remote";
import { QUALIFICATIONS, ROLES, type Staff, type StaffPair, type Unit } from "@/lib/types";

/**
 * 「職員情報」タブ。職員とユニットを追加・変更する。
 * 職員を消すときは「退職」にする（前の月の勤務表や公平性の集計を残すため）。
 */
export default function StaffManager({ ctx }: { ctx: AdminContext }) {
  const { allStaff, units, mode, reload, pairs } = ctx;
  const [editing, setEditing] = useState<Staff | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "ng"; text: string } | null>(null);

  const active = allStaff.filter((s) => !s.retired);
  const retired = allStaff.filter((s) => s.retired);

  async function run(action: () => Promise<unknown>, done: string) {
    setMessage(null);
    try {
      await action();
      setMessage({ tone: "ok", text: done });
      reload();
      return true;
    } catch (e) {
      setMessage({ tone: "ng", text: e instanceof Error && !("code" in e) ? e.message : errorMessage(e) });
      return false;
    }
  }

  function startNew() {
    setEditing({
      id: "",
      name: "",
      unitId: units[0]?.id ?? "float",
      role: "介護職員",
      employment: "常勤",
      qualification: "介護福祉士",
      isUnitLeader: false,
      canNightShift: true,
      weeklyDays: 5,
      position: "",
    });
  }

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-xl font-bold">職員情報</h1>
        <p className="text-sm text-muted">
          職員の追加・変更、一緒に入れない組み合わせの登録、ユニットの追加・削除がこの1ページでできます。辞めた人は「退職にする」で、今後の勤務表や希望の提出から外れます（前の月の記録は残ります）。
          {mode.kind === "remote" && " 追加した人の専用URLは、提出状況の画面でコピーできます。"}
        </p>
        <nav aria-label="このページの内容" className="flex flex-wrap items-center gap-2 pt-2 text-sm">
          <span className="font-bold">このページでできること:</span>
          {[
            { href: "#staff-list", label: "職員の追加・変更" },
            { href: "#staff-pairs", label: "一緒に入れない組み合わせ" },
            { href: "#units", label: "ユニットの追加・削除" },
          ].map((l) => (
            <a key={l.href} href={l.href} className="rounded-full border border-accent px-3 py-1 font-bold text-accent hover:bg-accent hover:text-white">
              {l.label} ↓
            </a>
          ))}
        </nav>
      </div>

      {message && (
        <p className={`rounded-lg px-3 py-2 text-sm ${message.tone === "ok" ? "bg-ok text-ok-ink" : "bg-ng text-ng-ink"}`} role="status">
          {message.text}
        </p>
      )}

      <section id="staff-list" className="scroll-mt-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold">職員（{active.length}人）</h2>
          <button type="button" onClick={startNew} className="rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white">
            ＋ 職員を追加
          </button>
        </div>

        {editing && (
          <StaffForm
            key={editing.id || "new"}
            initial={editing}
            units={units}
            onCancel={() => setEditing(null)}
            onSave={async (s) => {
              const ok = await run(() => saveStaff(s, units), editing.id ? `${s.name}さんの情報を保存しました。` : `${s.name}さんを追加しました。`);
              if (ok) setEditing(null);
            }}
          />
        )}

        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-background text-left text-xs text-muted">
              <tr>
                <th className="px-3 py-2">名前</th>
                <th className="px-3 py-2">役職</th>
                <th className="px-3 py-2">職種・雇用</th>
                <th className="px-3 py-2">資格</th>
                <th className="px-3 py-2">夜勤</th>
                <th className="px-3 py-2 text-right whitespace-nowrap">勤務日数の目安</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {groupOrderOf(units).map((g) => {
                const members = active.filter((s) => s.unitId === g);
                return [
                  <tr key={`h-${g}`} className="border-t border-line bg-background">
                    <th colSpan={7} className="px-3 py-1 text-left text-xs font-bold">
                      {groupName(g, units)}（{members.length}人）
                    </th>
                  </tr>,
                  ...members.map((s) => (
                    <tr key={s.id} className="border-t border-line">
                      <td className="px-3 py-2 font-bold whitespace-nowrap">{s.name}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{s.position || (s.isUnitLeader ? "ユニットリーダー" : <span className="text-muted">—</span>)}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {s.role}・{s.employment}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">{s.qualification}</td>
                      <td className="px-3 py-2">{s.canNightShift ? "入る" : <span className="text-muted">入らない</span>}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">{s.employment === "常勤" ? <span className="text-muted">公休から</span> : `週${s.weeklyDays}日`}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <button type="button" onClick={() => setEditing(s)} className="rounded-lg border border-line px-3 py-1 font-bold">
                          変更
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (!window.confirm(`${s.name}さんを退職にします。今後の勤務表と希望の提出から外れます（前の月の記録は残り、あとで在籍に戻せます）。よろしいですか？`)) return;
                            run(() => setRetired(s.id, true), `${s.name}さんを退職にしました。`);
                          }}
                          className="ml-2 rounded-lg border border-line px-3 py-1 text-ng-ink"
                        >
                          退職にする
                        </button>
                      </td>
                    </tr>
                  )),
                ];
              })}
            </tbody>
          </table>
        </div>

        {retired.length > 0 && (
          <details className="rounded-xl border border-line bg-surface p-4">
            <summary className="cursor-pointer text-sm font-bold">退職した職員（{retired.length}人）</summary>
            <ul className="mt-3 space-y-2 text-sm">
              {retired.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">{s.name}</span>
                  <span className="text-muted">
                    {groupName(s.unitId, units)}・{s.role}
                  </span>
                  <button
                    type="button"
                    onClick={() => run(() => setRetired(s.id, false), `${s.name}さんを在籍に戻しました。`)}
                    className="rounded-lg border border-line px-3 py-1 font-bold"
                  >
                    在籍に戻す
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <PairSection pairs={pairs} staff={active} units={units} run={run} />

      <UnitSection units={units} staff={allStaff} run={run} />

      {mode.kind === "demo" && (
        <section className="space-y-2 rounded-xl border border-dashed border-line p-4">
          <h2 className="text-sm font-bold">デモ用の操作</h2>
          <button
            type="button"
            onClick={() => {
              if (!window.confirm("職員とユニットを最初の状態に戻します。よろしいですか？")) return;
              resetDemoFacility();
              setEditing(null);
              setMessage({ tone: "ok", text: "職員とユニットを最初の状態に戻しました。" });
            }}
            className="rounded-lg border border-line px-4 py-2 text-sm font-bold"
          >
            職員とユニットを最初の状態に戻す
          </button>
        </section>
      )}
    </div>
  );
}

function StaffForm({
  initial,
  units,
  onSave,
  onCancel,
}: {
  initial: Staff;
  units: Unit[];
  onSave: (s: Staff) => Promise<void>;
  onCancel: () => void;
}) {
  const [s, setS] = useState<Staff>(initial);
  const [saving, setSaving] = useState(false);
  const problem = validateStaff(s, units);
  const set = <K extends keyof Staff>(key: K, value: Staff[K]) => setS((prev) => ({ ...prev, [key]: value }));
  const inputClass = "w-full rounded-lg border border-line bg-background px-3 py-2";

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (problem) return;
        setSaving(true);
        await onSave(s);
        setSaving(false);
      }}
      className="space-y-4 rounded-xl border-2 border-accent bg-surface p-4"
      aria-label={initial.id ? `${initial.name}さんの情報を変える` : "職員を追加する"}
    >
      <h3 className="font-bold">{initial.id ? `${initial.name}さんの情報を変える` : "職員を追加する"}</h3>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span className="font-bold">名前</span>
          <input value={s.name} onChange={(e) => set("name", e.target.value)} className={inputClass} placeholder="例: 山田 花子" />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-bold">役職（任意）</span>
          <input value={s.position ?? ""} onChange={(e) => set("position", e.target.value)} className={inputClass} placeholder="例: ユニットリーダー、主任" list="position-options" />
          <datalist id="position-options">
            {["ユニットリーダー", "主任", "副主任", "介護長", "看護主任", "生活相談員長"].map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-bold">所属</span>
          <select value={s.unitId} onChange={(e) => set("unitId", e.target.value)} className={inputClass}>
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}ユニット
              </option>
            ))}
            {FIXED_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-bold">職種</span>
          <select
            value={s.role}
            onChange={(e) => {
              const role = e.target.value as Staff["role"];
              setS((prev) => ({ ...prev, role, canNightShift: role === "介護職員" ? prev.canNightShift : false }));
            }}
            className={inputClass}
          >
            {ROLES.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-bold">雇用</span>
          <select value={s.employment} onChange={(e) => set("employment", e.target.value as Staff["employment"])} className={inputClass}>
            <option>常勤</option>
            <option>非常勤</option>
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-bold">資格</span>
          <select value={s.qualification} onChange={(e) => set("qualification", e.target.value as Staff["qualification"])} className={inputClass}>
            {QUALIFICATIONS.map((q) => (
              <option key={q}>{q}</option>
            ))}
          </select>
        </label>
        {s.employment === "常勤" ? (
          <div className="space-y-1 text-sm">
            <span className="font-bold">勤務日数の目安</span>
            <p className="text-muted">常勤は「その月の日数 − 公休数」で、月ごとに決まります。公休数は勤務表の画面で月ごとに決めます。</p>
          </div>
        ) : (
          <label className="space-y-1 text-sm">
            <span className="font-bold">週の勤務日数</span>
            <select value={s.weeklyDays} onChange={(e) => set("weeklyDays", Number(e.target.value))} className={inputClass}>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  週{n}日（30日の月で{Math.round((n * 30) / 7)}日・31日の月で{Math.round((n * 31) / 7)}日）
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="space-y-2 text-sm sm:col-span-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={s.canNightShift} disabled={s.role !== "介護職員"} onChange={(e) => set("canNightShift", e.target.checked)} className="h-4 w-4" />
            夜勤に入る{s.role !== "介護職員" && <span className="text-muted">（夜勤に入れるのは介護職員だけです）</span>}
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={s.isUnitLeader} onChange={(e) => set("isUnitLeader", e.target.checked)} className="h-4 w-4" />
            ユニットリーダー（配置基準の「ユニットごとに常勤のリーダー」に数える）
          </label>
        </div>
      </div>
      {problem && <p className="text-sm text-ng-ink">{problem}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={!!problem || saving} className="rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
          {saving ? "保存中…" : initial.id ? "保存する" : "追加する"}
        </button>
        <button type="button" onClick={onCancel} className="rounded-lg border border-line px-4 py-2 text-sm">
          やめる
        </button>
      </div>
    </form>
  );
}

function UnitSection({ units, staff, run }: { units: Unit[]; staff: Staff[]; run: (action: () => Promise<unknown>, done: string) => Promise<boolean> }) {
  const [drafts, setDrafts] = useState<Record<string, Unit>>({});
  const [adding, setAdding] = useState<Unit | null>(null);
  const inputClass = "rounded-lg border border-line bg-background px-2 py-1.5";

  return (
    <section id="units" className="scroll-mt-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">ユニット（{units.length}）</h2>
        <button type="button" onClick={() => setAdding({ id: "", name: "", residents: 10 })} className="rounded-lg border-2 border-accent px-4 py-2 text-sm font-bold text-accent">
          ＋ ユニットを追加
        </button>
      </div>
      <p className="text-sm text-muted">
        ユニットの数は、配置基準（各ユニットに日中は常時1人、夜勤は2ユニットに1人）と、介助の量から出す必要人数の計算に使います。いまの夜勤の必要人数は{Math.ceil(units.length / 2)}人です。
        看護・遊軍・その他の職種は、決まった区分なので変えられません。
      </p>
      <ul className="space-y-2">
        {units.map((u) => {
          const d = drafts[u.id] ?? u;
          const changed = d.name !== u.name || d.residents !== u.residents;
          const members = staff.filter((s) => s.unitId === u.id && !s.retired).length;
          return (
            <li key={u.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-3 text-sm">
              <input
                aria-label="ユニットの名前"
                value={d.name}
                onChange={(e) => setDrafts({ ...drafts, [u.id]: { ...d, name: e.target.value } })}
                className={`${inputClass} w-32`}
              />
              <span>ユニット・入居者</span>
              <input
                aria-label="入居者数"
                type="number"
                min={0}
                max={30}
                value={Number.isNaN(d.residents) ? "" : d.residents}
                onChange={(e) => setDrafts({ ...drafts, [u.id]: { ...d, residents: e.target.value === "" ? NaN : Number(e.target.value) } })}
                className={`${inputClass} w-20`}
              />
              <span>人・職員 {members}人</span>
              <span className="ml-auto flex gap-2">
                <button
                  type="button"
                  disabled={!changed}
                  onClick={async () => {
                    const ok = await run(() => saveUnit(d, units.indexOf(u)), `${d.name}ユニットを保存しました。`);
                    if (ok)
                      setDrafts((prev) => {
                        const next = { ...prev };
                        delete next[u.id];
                        return next;
                      });
                  }}
                  className="rounded-lg bg-accent px-3 py-1 font-bold text-white disabled:opacity-40"
                >
                  保存
                </button>
                <button
                  type="button"
                  disabled={members > 0}
                  title={members > 0 ? "在籍している職員がいるユニットは消せません" : undefined}
                  onClick={() => {
                    if (!window.confirm(`${u.name}ユニットを消します。よろしいですか？`)) return;
                    run(() => deleteUnit(u.id, staff), `${u.name}ユニットを消しました。`);
                  }}
                  className="rounded-lg border border-line px-3 py-1 text-ng-ink disabled:opacity-40"
                >
                  消す
                </button>
              </span>
            </li>
          );
        })}
        {adding && (
          <li className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-accent bg-surface p-3 text-sm">
            <input aria-label="新しいユニットの名前" value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.target.value })} placeholder="例: すみれ" className={`${inputClass} w-32`} />
            <span>ユニット・入居者</span>
            <input
              aria-label="新しいユニットの入居者数"
              type="number"
              min={0}
              max={30}
              value={Number.isNaN(adding.residents) ? "" : adding.residents}
              onChange={(e) => setAdding({ ...adding, residents: e.target.value === "" ? NaN : Number(e.target.value) })}
              className={`${inputClass} w-20`}
            />
            <span>人</span>
            <span className="ml-auto flex gap-2">
              <button
                type="button"
                onClick={async () => {
                  const ok = await run(() => saveUnit(adding, units.length), `${adding.name.trim()}ユニットを追加しました。`);
                  if (ok) setAdding(null);
                }}
                className="rounded-lg bg-accent px-3 py-1 font-bold text-white"
              >
                追加する
              </button>
              <button type="button" onClick={() => setAdding(null)} className="rounded-lg border border-line px-3 py-1">
                やめる
              </button>
            </span>
          </li>
        )}
      </ul>
      <p className="text-xs text-muted">
        在籍している職員がいるユニットは消せません。先に職員の所属を変えるか、退職にしてください。
        ユニットを足したら、「手薄な時間帯」の介助の量の設定も確かめてください。
      </p>
    </section>
  );
}

/**
 * 一緒に入れたくない組み合わせ（相性）。
 * 2人を選び、「必ず避ける」か「なるべく避ける」を決める。勤務表のチェックと自動作成で使う。
 */
function PairSection({
  pairs,
  staff,
  units,
  run,
}: {
  pairs: StaffPair[];
  staff: Staff[];
  units: Unit[];
  run: (action: () => Promise<unknown>, done: string) => Promise<boolean>;
}) {
  const empty: StaffPair = { id: "", a: "", b: "", strength: "prefer", note: "" };
  const [draft, setDraft] = useState<StaffPair>(empty);
  const nameOf = (id: string) => staff.find((s) => s.id === id)?.name;
  const problem = validatePair(draft, pairs);
  const visible = pairs.filter((p) => nameOf(p.a) && nameOf(p.b));
  const selectClass = "rounded-lg border border-line bg-background px-2 py-1.5";

  const options = groupOrderOf(units).map((g) => (
    <optgroup key={g} label={groupName(g, units)}>
      {staff
        .filter((s) => s.unitId === g)
        .map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
    </optgroup>
  ));

  return (
    <section id="staff-pairs" className="scroll-mt-4 space-y-3">
      <h2 className="text-lg font-bold">一緒に入れない組み合わせ（{visible.length}組）</h2>
      <p className="text-sm text-muted">
        2人の勤務時間が重ならないようにします（夜勤明けの朝も含みます）。「必ず避ける」は勤務表のチェックで赤になり、自動作成は必ず守ります。
        「なるべく避ける」は黄で、自動作成はできるだけ守ります。人間関係の情報なので、この画面（管理者）にだけ出し、職員の画面には出しません。
      </p>

      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (problem) return;
          const ok = await run(() => savePair(draft, pairs), `${nameOf(draft.a)}さんと${nameOf(draft.b)}さんを登録しました。`);
          if (ok) setDraft(empty);
        }}
        className="space-y-3 rounded-xl border border-line bg-surface p-4 text-sm"
        aria-label="一緒に入れない組み合わせを登録する"
      >
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="1人目" value={draft.a} onChange={(e) => setDraft({ ...draft, a: e.target.value })} className={selectClass}>
            <option value="">1人目を選ぶ</option>
            {options}
          </select>
          <span>と</span>
          <select aria-label="2人目" value={draft.b} onChange={(e) => setDraft({ ...draft, b: e.target.value })} className={selectClass}>
            <option value="">2人目を選ぶ</option>
            {options}
          </select>
          <span>を同じ時間に入れない</span>
        </div>
        <div className="flex flex-wrap items-center gap-4" role="radiogroup" aria-label="強さ">
          {(["prefer", "must"] as const).map((k) => (
            <label key={k} className="flex items-center gap-1">
              <input type="radio" name="pair-strength" checked={draft.strength === k} onChange={() => setDraft({ ...draft, strength: k })} />
              {k === "must" ? "必ず避ける" : "なるべく避ける"}
            </label>
          ))}
        </div>
        <input
          aria-label="メモ（任意）"
          value={draft.note}
          onChange={(e) => setDraft({ ...draft, note: e.target.value })}
          placeholder="メモ（任意。例: 新人どうしは避けたい）"
          className="w-full rounded-lg border border-line bg-background px-3 py-2"
        />
        {draft.a && draft.b && problem && <p className="text-ng-ink">{problem}</p>}
        <button type="submit" disabled={!!problem} className="rounded-lg bg-accent px-4 py-2 font-bold text-white disabled:opacity-50">
          登録する
        </button>
      </form>

      {visible.length > 0 && (
        <ul className="space-y-2">
          {visible.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-3 text-sm">
              <span className="font-bold">
                {nameOf(p.a)} と {nameOf(p.b)}
              </span>
              <span className={`rounded px-2 py-0.5 text-xs font-bold ${p.strength === "must" ? "bg-ng text-ng-ink" : "bg-warn text-warn-ink"}`}>
                {p.strength === "must" ? "必ず避ける" : "なるべく避ける"}
              </span>
              {p.note && <span className="text-muted">{p.note}</span>}
              <span className="ml-auto flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    run(
                      () => savePair({ ...p, strength: p.strength === "must" ? "prefer" : "must" }, pairs),
                      `${nameOf(p.a)}さんと${nameOf(p.b)}さんを「${p.strength === "must" ? "なるべく避ける" : "必ず避ける"}」にしました。`,
                    )
                  }
                  className="rounded-lg border border-line px-3 py-1"
                >
                  {p.strength === "must" ? "「なるべく」にする" : "「必ず」にする"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!window.confirm(`${nameOf(p.a)}さんと${nameOf(p.b)}さんの組み合わせを消します。よろしいですか？`)) return;
                    run(() => deletePair(p.id), "組み合わせを消しました。");
                  }}
                  className="rounded-lg border border-line px-3 py-1 text-ng-ink"
                >
                  消す
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** ページから呼ぶ入り口 */
export function StaffScreen() {
  return <AdminGate>{(ctx) => <StaffManager ctx={ctx} />}</AdminGate>;
}
