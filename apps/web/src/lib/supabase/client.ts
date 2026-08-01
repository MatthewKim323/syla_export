import { createBrowserClient } from "@supabase/ssr";

/** Browser-side Supabase client. Anon key only, so RLS is the security boundary. */
export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
