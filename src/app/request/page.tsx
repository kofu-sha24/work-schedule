import { DemoStaffList } from "@/components/DemoStaffPages";

export const metadata = { title: "希望を出す" };

const remoteMode = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
);

export default function RequestIndex() {
  if (remoteMode) {
    return (
      <div className="space-y-2 rounded-xl border border-line bg-surface p-5">
        <h1 className="text-xl font-bold">勤務の希望を出す</h1>
        <p className="text-sm text-muted">
          希望は、管理者から届いた自分専用のURLから出してください。URLが分からない場合は、管理者に連絡してください。
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-xl font-bold">勤務の希望を出す</h1>
        <p className="text-sm text-muted">
          自分の名前を選んでください（デモモード）。本番では、職員ごとの専用URLから開きます。
        </p>
      </div>
      <DemoStaffList />
    </div>
  );
}
