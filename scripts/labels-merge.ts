/**
 * Merge logic of the nightly label pull (scripts/pull-labels.ts), kept apart so it can be tested.
 * The repo copy (labels/labels.json) holds labels with reviewer names replaced by pseudonyms; the worker's export
 * pages list every label key `l:<date>:<articleId>:<reviewerId>` and send full records only of labels changed since
 * the watermark. A label is identified by date|article|pseudonym, so a key and a stored label can be matched.
 */
export type Rec = Record<string, unknown>;
/** labels written up to this long before the newest stored label are fetched again (KV listings can lag a little) */
export const WATERMARK_MARGIN_MS = 2 * 86_400_000;

export const recordId = (x: Rec) => `${String(x.reportDate)}|${String(x.articleId)}|${String(x.reviewer)}`;
export function keyId(name: string, pseudo: (id: string) => string): string | null {
  const [p, date, articleId, rid] = name.split(':');
  return p === 'l' && date && articleId && rid ? `${date}|${articleId}|${pseudo(rid)}` : null;
}
/** worker record → repo record: drop the real name and id, keep a stable pseudonym */
export const publicRecord = (x: Rec, pseudo: (id: string) => string): Rec => {
  const { reviewer: _name, reviewerId, ...rest } = x;
  return { ...rest, reviewer: pseudo(String(reviewerId)) };
};
export const sortLabels = (labels: Rec[]) => labels.sort((a, b) => recordId(a).localeCompare(recordId(b)));

/** fetch again everything written since shortly before the newest stored label; null = full resync */
export function watermark(existing: Rec[]): string | null {
  let max = 0;
  for (const l of existing) {
    const t = Date.parse(String(l.at ?? ''));
    if (!Number.isNaN(t) && t > max) max = t;
  }
  return max ? new Date(max - WATERMARK_MARGIN_MS).toISOString() : null;
}

export interface MergeResult { labels: Rec[]; missing: number; added: number; updated: number; removed: number }
/**
 * Rebuild the label set from the worker's key list: a key's label is the fresh record if it was sent, else the stored
 * copy. Stored labels whose key is gone were deleted by their reviewer. `missing` counts keys with neither (the
 * caller then does a full resync, so nothing is lost).
 */
export function mergeLabels(existing: Rec[], keys: string[], fresh: Rec[], pseudo: (id: string) => string): MergeResult {
  const old = new Map(existing.map((l) => [recordId(l), l]));
  const got = new Map(fresh.map((x) => publicRecord(x, pseudo)).map((l) => [recordId(l), l]));
  const out: Rec[] = [];
  let missing = 0, added = 0, updated = 0;
  const seen = new Set<string>();
  for (const k of keys) {
    const id = keyId(k, pseudo);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const f = got.get(id);
    const o = old.get(id);
    if (f) {
      out.push(f);
      if (!o) added++;
      else if (JSON.stringify(o) !== JSON.stringify(f)) updated++;
    } else if (o) out.push(o);
    else missing++;
  }
  const removed = [...old.keys()].filter((id) => !seen.has(id)).length;
  return { labels: sortLabels(out), missing, added, updated, removed };
}
