"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/**
 * Supabase の接続先が設定されているかどうか。
 * 未設定のときは、データをブラウザに保存するデモモードで動く。
 */
export const isSupabaseEnabled = Boolean(url && key);

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!url || !key) throw new Error("Supabase の接続先が設定されていません");
  if (!client) client = createClient(url, key);
  return client;
}
