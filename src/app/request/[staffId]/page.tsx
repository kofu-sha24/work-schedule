import { redirect } from "next/navigation";
import { demoFacility } from "@/lib/demo-data";
import { DemoStaffRequest } from "@/components/DemoStaffPages";

export function generateStaticParams() {
  return demoFacility.staff.map((s) => ({ staffId: s.id }));
}

export default async function RequestPage({ params }: { params: Promise<{ staffId: string }> }) {
  // 本番モードでは名前を選んで入る画面は使わない（専用URLから入る）
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) redirect("/request");
  const { staffId } = await params;
  // 「職員情報」タブで足した人はこのブラウザにだけいるので、画面側（ブラウザ）で探す
  return <DemoStaffRequest staffId={staffId} />;
}
