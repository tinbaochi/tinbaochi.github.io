/**
 * Visual check of the template cover (operator-side): fills web/public/templates/skill-so-xay-dung.pptx with
 * synthetic "[Mẫu thử]" stories and the template's OWN sample photo, writes the PPTX for a PowerPoint render.
 * Usage: npx tsx scripts/render-cover-check.ts <out.pptx> [windowToIso]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import JSZip from 'jszip';
import { buildFromTemplate, imageSize, type TemplateImage } from '../src/reports/templatePptx.js';
import type { ReportStory } from '../src/reports/pptx.js';

const out = process.argv[2] ?? 'cover-check.pptx';
const to = process.argv[3] ?? '2026-12-06T08:00:00+07:00';
const tpl = readFileSync('web/public/templates/skill-so-xay-dung.pptx');
const zip = await JSZip.loadAsync(tpl);
const photo = await zip.file('ppt/media/image2.jpeg')!.async('uint8array');
const size = imageSize(photo)!;
const images = new Map<string, TemplateImage>([['p', { bytes: photo, ext: size.ext, width: size.width, height: size.height, credit: 'Báo mẫu', sourceUrl: 'https://fixture-a.example.vn/anh' }]]);
const labels: Array<[ReportStory['group'], string]> = [
  ['needs_attention', '[Mẫu thử] Chung cư cũ xuống cấp'], ['needs_attention', '[Mẫu thử] Đường ngập sau mưa lớn'], ['needs_attention', '[Mẫu thử] Công trình chậm tiến độ'],
  ['positive', '[Mẫu thử] Khánh thành cầu mới'],
  ['neutral', '[Mẫu thử] Lấy ý kiến bảng giá đất'], ['neutral', '[Mẫu thử] Quy hoạch phân khu mới'], ['neutral', '[Mẫu thử] Nhà ở xã hội mở bán'],
];
const stories = labels.map(([group, label], i) => ({
  id: `s${i}`, group, sector: 'Xây dựng', shortLabel: label, title: `${label} tại TP.HCM, người dân kiến nghị sớm xử lý`,
  summary: `${label}: tóm tắt mẫu thử dùng để kiểm tra bố cục.`, sources: [{ name: 'Báo mẫu', url: `https://fixture-a.example.vn/bai-${i}.htm`, publishedAt: '2026-12-06T06:11:00+07:00' }],
  proposal: group === 'needs_attention' ? 'Đề xuất: đầu mối đề xuất, chờ rà soát.' : undefined, image: null, imageKey: i === 0 ? 'p' : null,
}));
const r = await buildFromTemplate(tpl, {
  organization: 'SỞ XÂY DỰNG THÀNH PHỐ HỒ CHÍ MINH – VĂN PHÒNG SỞ', reportDate: to.slice(0, 10), stories, images, coverImageKey: 'p', tcFeatureKey: null,
  window: { from: '2026-12-05T16:05:00+07:00', to },
});
writeFileSync(out, r.bytes);
console.log(`${out}: ${r.slideCount} slides`, r.notes);
