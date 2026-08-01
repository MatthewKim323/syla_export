import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Service-role client. Bypasses RLS entirely.
 *
 * Only for paths that authenticate by something other than a user session, such
 * as the extension's device token on /api/ingest. Every query made with this
 * client must filter by user_id in application code, because the database will
 * not do it for you here.
 *
 * The `server-only` import makes bundling this into client code a build error
 * rather than a silent catastrophe.
 */
export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}
