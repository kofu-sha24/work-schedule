import { TokenRequestForm } from "@/components/RequestForm";

export const metadata = { title: "希望を出す | 勤務表づくり", robots: { index: false } };

export default async function TokenRequestPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <TokenRequestForm token={token} />;
}
