// PDF 글자 추출 — 브라우저 안에서만 처리한다(외부 서버·CDN 없음). pdfjs-dist 를 필요할 때 불러온다.
export async function extractPdfText(file, { onProgress } = {}) {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const data = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
  const pages = [];
  let chars = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    onProgress?.(i, doc.numPages);
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const text = content.items.map((it) => (typeof it.str === 'string' ? it.str : '')).join(' ')
      .replace(/\s+/g, ' ').trim();
    pages.push(text);
    chars += text.length;
    if (chars > 40000) break;
  }
  try { await doc.destroy(); } catch { /* 무시 */ }
  return pages.filter(Boolean).join('\n\n');
}

export async function readTextFile(file) {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return extractPdfText(file);
  return file.text();
}
