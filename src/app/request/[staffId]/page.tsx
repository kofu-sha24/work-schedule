import { notFound } from "next/navigation";
import { demoFacility, findStaff } from "@/lib/demo-data";
import RequestForm from "@/components/RequestForm";

export function generateStaticParams() {
  return demoFacility.staff.map((s) => ({ staffId: s.id }));
}

export default async function RequestPage({ params }: { params: Promise<{ staffId: string }> }) {
  const { staffId } = await params;
  const staff = findStaff(staffId);
  if (!staff) notFound();
  return <RequestForm staff={staff} />;
}
