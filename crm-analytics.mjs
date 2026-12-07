// Live website analytics: proxies the `website-analytics` Supabase Edge Function (which holds the
// Google service-account credential and talks to GA4 + Search Console), caching the result briefly so
// the CRM's Website page can poll without hammering Google's quota. Server-side only.
//
// The edge function is where the credential lives (Supabase secret GOOGLE_SA_KEY); this module never
// sees it. Until that secret is set the function returns { connected: false }, which flows straight
// through to the UI as a clean "not connected yet" state.

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sb } from './crm-store.mjs'

const DIR = path.dirname(fileURLToPath(import.meta.url))
const creds = JSON.parse(fs.readFileSync(path.join(DIR, 'supabase-credentials.json'), 'utf8'))
const FN_URL = `${creds.url}/functions/v1/website-analytics`

// The function answers only the Mac or the signed-in phone (security audit, 2026-12-07; see
// supabase/functions/_shared/auth.ts). The Mac proves itself with the cron secret, read fresh from
// push_config each time so a changed secret is picked up at once. The public key alone is refused.
async function cronHeader() {
  try {
    const { data } = await sb().from('push_config').select('cron_secret').eq('id', 1).single()
    return data?.cron_secret ? { 'x-cron-secret': data.cron_secret } : {}
  } catch {
    return {}
  }
}

// GA4 realtime is "last 30 min" and the day-level reports move slowly, so a short cache is plenty
// and keeps quota usage to ~1 upstream call/min even while the page polls.
const CACHE_MS = 60_000
let cache = { at: 0, data: null }

export async function loadAnalytics() {
  if (cache.data && Date.now() - cache.at < CACHE_MS) return cache.data
  try {
    const res = await fetch(FN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: creds.publishableKey,
        Authorization: `Bearer ${creds.publishableKey}`,
        ...(await cronHeader()),
      },
      body: '{}',
      signal: AbortSignal.timeout(30_000),
    })
    const data = await res.json()
    cache = { at: Date.now(), data }
    return data
  } catch (e) {
    // Never throw to the UI; return a shape it already knows how to render.
    return {
      ok: false,
      connected: false,
      error: String(e?.message || e),
      generatedAt: new Date().toISOString(),
    }
  }
}
