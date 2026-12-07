// Who is calling? One check, shared by the functions that hand back Michael's private business data.
//
// ⚠️ WHY THIS EXISTS (security audit, 2026-12-07). `bank-balances` and `website-analytics` used to
// answer anybody. The Mac called them with only the project's public key, and that key ships inside the
// phone app, so it is not a secret. A stranger with the address could read his bank balances, his ad
// spend and his lead counts. Now a caller must hold one of two things:
//
//   1. the cron secret, in the `x-cron-secret` header. The Mac sends this (it reads it from
//      push_config with its own server key), and so do the scheduled jobs.
//   2. a signed-in session. The phone app sends this by itself on every functions call.
//
// The public key alone is refused. Same two-key shape as booking-complete's `authorized()`.

// Constant time, so the number of correct leading characters cannot be read off the response time.
// Length is compared first and leaks only the length, which is not a secret.
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// deno-lint-ignore no-explicit-any
export async function callerAllowed(sb: any, req: Request): Promise<boolean> {
  try {
    const given = (req.headers.get("x-cron-secret") || "").trim();
    if (given) {
      const { data: cfg } = await sb.from("push_config").select("cron_secret").eq("id", 1).single();
      const expected = String(cfg?.cron_secret || "");
      if (expected && timingSafeEqual(given, expected)) return true;
    }
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    // A session token has three dot-separated parts. The public key does not, so it is turned away
    // here without a round trip to the sign-in service.
    if (!jwt || jwt.split(".").length !== 3) return false;
    const { data, error } = await sb.auth.getUser(jwt);
    return !error && !!data?.user;
  } catch {
    return false; // if the check itself breaks, the answer is no
  }
}
