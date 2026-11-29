"use client";

import Link from "next/link";
import RequestForm from "@/components/RequestForm";
import { groupName, groupOrderOf } from "@/lib/demo-data";
import { useDemoFacility } from "@/lib/facility-store";

/** デモモード: 名前を選ぶ画面。「職員情報」タブで足した人も出す（退職した人は出さない） */
export function DemoStaffList() {
  const { units, staff } = useDemoFacility();
  const active = staff.filter((s) => !s.retired);
  return (
    <>
      {groupOrderOf(units).map((groupId) => {
        const members = active.filter((s) => s.unitId === groupId);
        if (members.length === 0) return null;
        return (
          <section key={groupId} className="space-y-2">
            <h2 className="text-sm font-bold text-muted">{groupName(groupId, units)}</h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {members.map((s) => (
                <li key={s.id}>
                  <Link
                    href={`/request/${s.id}`}
                    className="flex items-center justify-between rounded-lg border border-line bg-surface px-4 py-3 transition-colors hover:border-accent"
                  >
                    <span className="font-bold">{s.name}</span>
                    <span className="text-xs text-muted">
                      {s.employment}・{s.unitId === "other" ? s.role : s.qualification}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

/** デモモード: 職員の希望の画面。職員はこのブラウザに保存した一覧から探す */
export function DemoStaffRequest({ staffId }: { staffId: string }) {
  const { staff } = useDemoFacility();
  const target = staff.find((s) => s.id === staffId && !s.retired);
  if (!target) {
    return (
      <div className="space-y-2 rounded-xl border border-line bg-surface p-5">
        <h1 className="text-lg font-bold">この職員は見つかりません</h1>
        <p className="text-sm text-muted">退職扱いになったか、まだ登録されていない可能性があります。</p>
        <Link href="/request" className="text-sm text-accent underline">
          名前の選択に戻る
        </Link>
      </div>
    );
  }
  return <RequestForm staff={target} />;
}
