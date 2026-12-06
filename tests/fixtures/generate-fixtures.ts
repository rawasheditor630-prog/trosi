import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import bmp from 'bmp-js';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import * as XLSX from 'xlsx';
import yazl from 'yazl';
import { createWriteStream } from 'node:fs';

export const FIXTURES_DIR = path.resolve(process.cwd(), 'tests', 'fixtures');

async function writeZipEntries(
  zipPath: string,
  entries: Array<{ name: string; content: Buffer | string }>
): Promise<void> {
  const zip = new yazl.ZipFile();
  for (const entry of entries) {
    const buf = typeof entry.content === 'string' ? Buffer.from(entry.content, 'utf8') : entry.content;
    zip.addBuffer(buf, entry.name);
  }
  await new Promise<void>((resolve, reject) => {
    const out = createWriteStream(zipPath);
    zip.outputStream.on('error', reject);
    out.on('error', reject);
    out.on('close', () => resolve());
    zip.outputStream.pipe(out);
    zip.end();
  });
}

export async function ensureFixtures(): Promise<string> {
  await fs.mkdir(FIXTURES_DIR, { recursive: true });

  // 1. Real PNG & JPG (plus Arabic filename)
  const pngBuf = await sharp({
    create: { width: 96, height: 96, channels: 4, background: { r: 0, g: 113, b: 227, alpha: 1 } },
  })
    .png()
    .toBuffer();
  await fs.writeFile(path.join(FIXTURES_DIR, 'sample.png'), pngBuf);
  await fs.writeFile(path.join(FIXTURES_DIR, 'صورة_عربية.png'), pngBuf);

  const jpgBuf = await sharp(pngBuf).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
  await fs.writeFile(path.join(FIXTURES_DIR, 'sample.jpg'), jpgBuf);

  // 2. Real BMP (ABGR buffer)
  const w = 32;
  const h = 32;
  const abgr = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    abgr[i * 4] = 255;
    abgr[i * 4 + 1] = 200;
    abgr[i * 4 + 2] = 90;
    abgr[i * 4 + 3] = 20;
  }
  const encodedBmp = bmp.encode({ data: abgr, width: w, height: h });
  await fs.writeFile(path.join(FIXTURES_DIR, 'sample.bmp'), encodedBmp.data);

  // 3. Real SVG with Arabic text + script tag to test offline sanitization
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120" viewBox="0 0 320 120">
  <script>alert('xss')</script>
  <rect width="320" height="120" fill="#F5F5F7" />
  <text x="160" y="68" text-anchor="middle" font-size="24" fill="#1D1D1F">مرحبا بالعالم</text>
</svg>`;
  await fs.writeFile(path.join(FIXTURES_DIR, 'sample_arabic.svg'), svg, 'utf8');

  // 4. Real 2-page PDF with text
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const p1 = pdfDoc.addPage([400, 300]);
  p1.drawText('Converter Page One', { x: 40, y: 200, size: 18, font });
  const p2 = pdfDoc.addPage([400, 300]);
  p2.drawText('Converter Page Two', { x: 40, y: 200, size: 18, font });
  await fs.writeFile(path.join(FIXTURES_DIR, 'sample.pdf'), await pdfDoc.save());

  // 5. Real multi-sheet Arabic Excel workbook
  const wb = XLSX.utils.book_new();
  const sheet1 = XLSX.utils.json_to_sheet([
    { الاسم: 'أحمد محمود', المدينة: 'القاهرة', المبلغ: 1500 },
    { الاسم: 'سارة علي', المدينة: 'الرياض', المبلغ: 2750 },
  ]);
  const sheet2 = XLSX.utils.json_to_sheet([{ القسم: 'التصميم', العدد: 12 }]);
  XLSX.utils.book_append_sheet(wb, sheet1, 'العملاء');
  XLSX.utils.book_append_sheet(wb, sheet2, 'الأقسام');
  const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  await fs.writeFile(path.join(FIXTURES_DIR, 'بيانات_عربية.xlsx'), xlsxBuf);

  // 6. Real Markdown with Arabic + inline script (must be stripped)
  const md = `# عنوان تجريبي\n\nفقرة عربية واضحة لاختبار التحويل.\n\n<script>window.bad=1</script>\n\n- عنصر 1\n- عنصر 2\n`;
  await fs.writeFile(path.join(FIXTURES_DIR, 'sample.md'), md, 'utf8');

  // 7. Minimal valid DOCX archive readable by mammoth
  await writeZipEntries(path.join(FIXTURES_DIR, 'sample.docx'), [
    {
      name: '[Content_Types].xml',
      content: `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    },
    {
      name: '_rels/.rels',
      content: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    },
    {
      name: 'word/document.xml',
      content: `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>مستند عربي تجريبي Converter</w:t></w:r></w:p></w:body></w:document>`,
    },
  ]);

  // 8. Real 3D OBJ cube + companion MTL
  const mtl = `newmtl BlueMat\nKd 0.0 0.44 0.89\n`;
  const obj = `mtllib cube.mtl
o Cube
v -1 -1 1
v 1 -1 1
v 1 1 1
v -1 1 1
v -1 -1 -1
v 1 -1 -1
v 1 1 -1
v -1 1 -1
usemtl BlueMat
f 1 2 3
f 1 3 4
f 5 8 7
f 5 7 6
f 1 5 6
f 1 6 2
f 2 6 7
f 2 7 3
f 3 7 8
f 3 8 4
f 5 1 4
f 5 4 8
`;
  await fs.writeFile(path.join(FIXTURES_DIR, 'cube.mtl'), mtl, 'utf8');
  await fs.writeFile(path.join(FIXTURES_DIR, 'cube.obj'), obj, 'utf8');

  // 9. Real WOFF2 -> TTF font fixture from bundled @fontsource/inter
  const fontWoff2Src = path.resolve(
    process.cwd(),
    'node_modules/@fontsource/inter/files/inter-latin-400-normal.woff2'
  );
  const woff2Bytes = await fs.readFile(fontWoff2Src);
  await fs.writeFile(path.join(FIXTURES_DIR, 'sample.woff2'), woff2Bytes);

  return FIXTURES_DIR;
}
