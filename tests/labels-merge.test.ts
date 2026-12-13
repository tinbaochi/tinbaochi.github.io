import { describe, expect, it } from 'vitest';
import { keyId, mergeLabels, publicRecord, recordId, watermark, WATERMARK_MARGIN_MS } from '../scripts/labels-merge.js';

const pseudo = (id: string) => `r_${id}`;
const worker = (articleId: string, reviewerId: string, at: string, label = 'relevant') =>
  ({ v: 1, reportDate: '2026-12-09', articleId, reviewer: `Tên ${reviewerId}`, reviewerId, label, at });
const key = (articleId: string, reviewerId: string) => `l:2026-12-09:${articleId}:${reviewerId}`;

describe('nightly label pull merge', () => {
  it('keeps stored labels, adds new, replaces edited, drops deleted; never writes real names', () => {
    const stored = [worker('a_1', 'x', '2026-12-01T00:00:00.000Z'), worker('a_2', 'x', '2026-12-01T00:00:00.000Z'), worker('a_3', 'y', '2026-12-02T00:00:00.000Z')].map((x) => publicRecord(x, pseudo));
    const keys = [key('a_1', 'x'), key('a_2', 'x'), key('a_4', 'y')]; // a_3 deleted
    const fresh = [worker('a_2', 'x', '2026-12-12T00:00:00.000Z', 'irrelevant'), worker('a_4', 'y', '2026-12-12T00:00:00.000Z')];
    const m = mergeLabels(stored, keys, fresh, pseudo);
    expect(m).toMatchObject({ missing: 0, added: 1, updated: 1, removed: 1 });
    expect(m.labels.map(recordId)).toEqual(['2026-12-09|a_1|r_x', '2026-12-09|a_2|r_x', '2026-12-09|a_4|r_y']);
    expect(m.labels.find((l) => l.articleId === 'a_2')!.label).toBe('irrelevant');
    expect(JSON.stringify(m.labels)).not.toContain('Tên');
    expect(m.labels.every((l) => !('reviewerId' in l))).toBe(true);
  });
  it('counts a listed label that is neither stored nor sent as missing (caller then resyncs)', () => {
    expect(mergeLabels([], [key('a_9', 'z')], [], pseudo).missing).toBe(1);
    expect(keyId('la:2026-12-09', pseudo)).toBeNull();
  });
  it('watermark sits a safety margin before the newest stored label; none → full resync', () => {
    expect(watermark([])).toBeNull();
    const w = watermark([{ at: '2026-12-12T00:00:00.000Z' }, { at: '2026-12-01T00:00:00.000Z' }])!;
    expect(Date.parse('2026-12-12T00:00:00.000Z') - Date.parse(w)).toBe(WATERMARK_MARGIN_MS);
  });
});
