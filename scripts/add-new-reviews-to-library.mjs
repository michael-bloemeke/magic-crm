// Adds new written five-star Google reviews to `proposal_library.reviews`, the bank the proposal
// editor picks from. Run it after Library/reference/google-reviews.json gains new reviews.
//
//   CRM_QUIET=1 ~/.local/node22/bin/node scripts/add-new-reviews-to-library.mjs [--dry]
//
// It only APPENDS. Saved styles, packages, the one-click sets, and every review already in the bank
// are left exactly as they are, which is why it exists: re-running seed-proposal-library.mjs would
// throw away what Michael has edited. Same rules as that script (tags, ids, no occult-coded quotes).
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { sb } from '../crm-store.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const dry = process.argv.includes('--dry')
const seed = fs.readFileSync(path.join(here, 'seed-proposal-library.mjs'), 'utf8')
// Read the tag rules and the occult filter from the seed script, so there is one copy of each.
const pick = (re) => { const m = seed.match(re); if (!m) throw new Error('seed script changed: ' + re); return m[1] }
const OCCULT = new Function('return ' + pick(/const OCCULT = (\/.*\/i)/))()
const TAGS = new Function('return ' + pick(/const TAGS = (\{[\s\S]*?\n\})/))()
const tagsFor = (t) => Object.entries(TAGS).filter(([, re]) => re.test(t)).map(([k]) => k)
const idFor = (n, t) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + createHash('sha1').update(t).digest('hex').slice(0, 6)
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
const first = (s, n = 7) => norm(String(s).replace(/^\s*\.{3}\s*/, '')).split(' ').slice(0, n).join(' ')

const { data, error } = await sb().from('proposal_library').select('reviews,updated_at').eq('id', 1).single()
if (error) throw new Error(error.message)
const bank = data.reviews
const names = new Set(bank.map((r) => norm(r.name)))
const seen = new Set(bank.map((r) => first(r.text)))
const google = JSON.parse(fs.readFileSync(path.join(here, '..', '..', 'Library/reference/google-reviews.json'), 'utf8'))
const add = []
for (const g of google) {
  const text = String(g.text || '').trim()
  // Only reviews read since the bank was built (they carry an "as of" date).
  if (!text || g.rating !== 5 || !/as of 2026-1[12]|as of 20(2[7-9]|[3-9]\d)/.test(g.date)) continue
  if (OCCULT.test(text) || names.has(norm(g.name)) || seen.has(first(text))) continue
  if (bank.some((b) => norm(text).includes(first(b.text, 6)) && first(b.text, 6).split(' ').length === 6)) continue
  seen.add(first(text))
  add.push({ id: idFor(g.name, text), name: g.name, text, company: '', highlight: [], tags: tagsFor(text), source: 'google', used: 0 })
}
for (const r of add) console.log(r.name, '|', r.tags.join(','), '|', r.text.slice(0, 60).replace(/\n/g, ' '))
console.log(`bank ${bank.length}, adding ${add.length}`)
if (!dry && add.length) {
  const { data: done, error: e } = await sb().from('proposal_library')
    .update({ reviews: [...bank, ...add], updated_at: new Date().toISOString() })
    .eq('id', 1).eq('updated_at', data.updated_at).select('reviews')
  if (e) throw new Error(e.message)
  if (!done?.length) throw new Error('The library changed while this ran. Nothing saved. Run it again.')
  console.log('saved, bank now', done[0].reviews.length)
}
process.exit(0)
