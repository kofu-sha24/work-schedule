import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { siteTitle } from "@/lib/demo-data";

export const metadata: Metadata = {
  title: { default: siteTitle, template: `%s | ${siteTitle}` },
  description:
    "特別養護老人ホーム向けの勤務表作成アプリ。希望提出から自動作成、手薄な時間帯の予測までを目指すポートフォリオ作品です。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja">
      <body className="antialiased min-h-screen">
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
            <Link href="/" className="font-bold text-lg">
              {siteTitle}
            </Link>
            <nav className="flex gap-4 text-sm">
              <Link href="/request" className="hover:underline">
                希望を出す
              </Link>
              <Link href="/admin" className="hover:underline">
                管理者
              </Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
      </body>
    </html>
  );
}
