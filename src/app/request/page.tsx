import Link from "next/link";
import { demoFacility, groupName, groupOrder } from "@/lib/demo-data";

export const metadata = { title: "希望を出す | 勤務表づくり" };

export default function RequestIndex() {
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-bold">勤務の希望を出す</h1>
        <p className="text-sm text-muted">
          自分の名前を選んでください。実際の運用では、管理者が共有したURLから開きます。
        </p>
      </div>
      {groupOrder.map((groupId) => {
        const members = demoFacility.staff.filter((s) => s.unitId === groupId);
        return (
          <section key={groupId} className="space-y-2">
            <h2 className="text-sm font-bold text-muted">{groupName(groupId)}</h2>
            <ul className="grid gap-2 sm:grid-cols-2">
              {members.map((s) => (
                <li key={s.id}>
                  <Link
                    href={`/request/${s.id}`}
                    className="flex items-center justify-between rounded-lg border border-line bg-surface px-4 py-3 hover:border-accent transition-colors"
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
    </div>
  );
}
