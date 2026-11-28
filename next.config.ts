import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 開発中に画面の左下に出る Next.js のボタンを出さない（画面の写真を撮るため）
  devIndicators: false,
  // 手元の開発では、自動作成の API（Python）を scripts/dev_solver.py で別に動かして転送する。
  // Vercel では api/solve.py がそのまま /api/solve として動くので、転送はいらない。
  async rewrites() {
    if (process.env.NODE_ENV !== "development") return [];
    return [{ source: "/api/solve", destination: "http://127.0.0.1:5328/api/solve" }];
  },
};

export default nextConfig;
