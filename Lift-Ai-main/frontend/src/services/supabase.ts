/**
 * Optional browser Supabase client.
 *
 * Reads `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. When
 * either variable is unset the module stays inert (`getSupabaseClient()`
 * returns `null`) so the app runs in pure demo mode without crashing during
 * server rendering, static builds or client navigation.
 *
 * Security: only the anon key belongs here. Server-side writes use the
 * service-role key inside the FastAPI backend (`backend/app/db/client.py`).
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Access env vars literally so Next.js can inline them at build time.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

/** True when both public Supabase env vars are present. */
export const isSupabaseConfigured = supabaseUrl.length > 0 && supabaseAnonKey.length > 0;

let cachedClient: SupabaseClient | null = null;

/**
 * Return a lazily created, shared Supabase client, or `null` when unconfigured.
 * Safe to call from client components and effects; never throws on missing env.
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (cachedClient === null) {
    try {
      cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      });
    } catch {
      return null;
    }
  }
  return cachedClient;
}

// TODO(prod): once Supabase Auth is enabled, add typed helpers here for
// `signInWithOtp`, `getSession` and reading `lift_sessions` for signed-in users.
