/**
 * Nightly: pull the team's review labels from the Cloudflare Worker into the repo (labels/labels.json).
 * Reviewer names are replaced by stable pseudonyms (HMAC with EXPORT_TOKEN) because the repository is public.
 * Incremental: the worker's export is read page by page (/export?paged=1, a few KV operations each) and sends full
 * records only of labels written since shortly before the newest stored one; deleted labels drop out. A full resync
 * runs when there is no stored file, when a label would otherwise be missing, or with FULL_RESYNC=1 / --full.
 * Env: REVIEW_API_URL, EXPORT_TOKEN, FULL_RESYNC (optional)
 */
import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mergeLabels, publicRecord, sortLabels, watermark, type Rec } from './labels-merge.js';

const api = process.env.REVIEW_API_URL?.replace(/\/$/, '');
const token = process.env.EXPORT_TOKEN;
if (!api || !token) {
  console.log('REVIEW_API_URL / EXPORT_TOKEN not configured – nothing to pull');
  process.exit(0);
}
const FILE = 'labels/labels.json';
const forceFull = process.env.FULL_RESYNC === '1' || process.env.FULL_RESYNC === 'true' || process.argv.includes('--full');
const pseudo = (id: string) => `r_${createHmac('sha256', token).update(id).digest('hex').slice(0, 10)}`;
const existing: Rec[] = existsSync(FILE) ? ((JSON.parse(readFileSync(FILE, 'utf8')) as { labels?: Rec[] }).labels ?? []) : [];

/** all export pages; keys null = the worker predates paging and sent everything at once */
async function pull(changedSince: string | null): Promise<{ keys: string[] | null; labels: Rec[] }> {
  const keys: string[] = [];
  const labels: Rec[] = [];
  let cursor = '';
  for (let page = 0; page < 10_000; page++) {
    const q = new URLSearchParams({ paged: '1' });
    if (cursor) q.set('cursor', cursor);
    if (changedSince) q.set('changedSince', changedSince);
    const r = await fetch(`${api}/export?${q}`, { headers: { authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`export failed: HTTP ${r.status}`);
    const j = (await r.json()) as { keys?: string[]; labels: Rec[]; cursor?: string | null };
    if (!Array.isArray(j.keys)) return { keys: null, labels: j.labels };
    keys.push(...j.keys);
    labels.push(...j.labels);
    if (!j.cursor) return { keys, labels };
    cursor = j.cursor;
  }
  throw new Error('export did not finish after 10,000 pages');
}

const since = forceFull ? null : watermark(existing);
let { keys, labels: fresh } = await pull(since);
let out: Rec[];
if (!keys) {
  out = sortLabels(fresh.map((x) => publicRecord(x, pseudo)));
  console.log('worker sent a one-shot export (no paging yet)');
} else {
  let m = mergeLabels(existing, keys, fresh, pseudo);
  let mode = since ? `incremental since ${since}` : 'full resync';
  if (since && m.missing) {
    mode = 'full resync';
    console.log(`${m.missing} label(s) not in the repo copy and not sent as changed – full resync`);
    ({ keys, labels: fresh } = await pull(null));
    m = mergeLabels(existing, keys!, fresh, pseudo);
  }
  if (m.missing) console.log(`${m.missing} listed label(s) could not be read (deleted meanwhile?) – skipped`);
  // a sudden loss of most labels is far more likely a fault than the team deleting them: refuse to commit it
  if (!forceFull && existing.length >= 50 && m.labels.length < existing.length / 2) {
    throw new Error(`export would shrink labels from ${existing.length} to ${m.labels.length}; run with FULL_RESYNC=1 if that is right`);
  }
  out = m.labels;
  console.log(`${mode}: ${fresh.length} record(s) fetched, +${m.added} new, ${m.updated} updated, -${m.removed} deleted`);
}
mkdirSync('labels', { recursive: true });
writeFileSync(FILE, `${JSON.stringify({ note: 'Team review labels pulled nightly from the review worker; reviewer names pseudonymised.', count: out.length, labels: out }, null, 1)}\n`);
console.log(`pulled ${out.length} labels from ${new Set(out.map((l) => l.reviewer)).size} reviewers`);
