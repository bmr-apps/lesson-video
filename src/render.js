// 슬라이드 렌더러 — 1280×720 캔버스에 BMR APPS 스타일(네오브루탈리즘) 슬라이드·도해·아바타·자막을 그립니다.
// 미리보기와 실제 영상 녹화가 같은 drawFrame() 을 쓰므로 화면과 결과물이 같습니다.
import { drawAvatar, AVATAR_BY_ID } from './avatar.js';

export const W = 1280;
export const H = 720;
const PAD = 56;
const TOP = 62;
const FOOT = 54;
const INK = '#111111';
const PAPER = '#fbfaf5';
const CY = '#0abbee';
const YE = '#ffdc1a';
const GR = '#02c245';
const CO = '#ff614a';
const PU = '#7e65c1';
const MUTED = '#5b5b52';
const FONT = '"Pretendard Variable", Pretendard, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
const CW = 830;   // 내용 열 너비

const MOOD_COLOR = { happy: CY, explain: PU, question: YE, encourage: GR };

export const fontOf = (size, weight = 800) => `${weight} ${size}px ${FONT}`;

export function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
const easeOut = (x) => 1 - Math.pow(1 - clamp01(x), 3);

export function wrapText(ctx, text, maxW) {
  const words = String(text ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines = [];
  let cur = '';
  for (const word of words) {
    const t = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(t).width <= maxW) { cur = t; continue; }
    if (cur) { lines.push(cur); cur = ''; }
    if (ctx.measureText(word).width <= maxW) { cur = word; continue; }
    let piece = '';
    for (const ch of word) {
      if (piece && ctx.measureText(piece + ch).width > maxW) { lines.push(piece); piece = ch; }
      else piece += ch;
    }
    cur = piece;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** 글을 상자 안에 그린다. 그린 높이를 돌려준다. */
function drawText(ctx, str, x, y, o = {}) {
  const { size = 28, weight = 800, color = INK, lineHeight = Math.round(size * 1.36), maxLines = 3, w = 800, valign = 'top', align = 'left' } = o;
  ctx.font = fontOf(size, weight);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  const all = wrapText(ctx, str, w);
  const lines = all.slice(0, maxLines);
  if (all.length > maxLines && lines.length) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > w) last = last.slice(0, -1);
    lines[lines.length - 1] = `${last}…`;
  }
  let yy = y;
  if (valign === 'middle') yy = y - (lines.length * lineHeight) / 2;
  lines.forEach((ln, i) => ctx.fillText(ln, x, yy + i * lineHeight));
  return lines.length * lineHeight;
}

function rr(ctx, x, y, w, h, r = 0) {
  ctx.beginPath();
  if (!r) { ctx.rect(x, y, w, h); return; }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
const box = (ctx, x, y, w, h, { bg = '#fff', border = INK, bw = 3, shadow = 6, r = 0 } = {}) => {
  if (shadow) { ctx.fillStyle = 'rgba(17,17,17,0.85)'; ctx.fillRect(x + shadow, y + shadow, w, h); }
  ctx.fillStyle = bg; ctx.fillRect(x, y, w, h);
  if (bw) { ctx.lineWidth = bw; ctx.strokeStyle = border; ctx.strokeRect(x + bw / 2, y + bw / 2, w - bw, h - bw); }
};

/** 색 칩 — 그린 폭을 돌려준다 */
function chip(ctx, label, x, y, o = {}) {
  const { bg = YE, color = INK, size = 20, weight = 900, h = 44, padX = 16, shadow = 5, border = INK, bw = 2 } = o;
  ctx.font = fontOf(size, weight);
  const w = Math.ceil(ctx.measureText(label).width) + padX * 2;
  if (shadow) { ctx.fillStyle = border; ctx.fillRect(x + shadow, y + shadow, w, h); }
  ctx.fillStyle = bg; ctx.fillRect(x, y, w, h);
  ctx.lineWidth = bw; ctx.strokeStyle = border; ctx.strokeRect(x + bw / 2, y + bw / 2, w - bw, h - bw);
  ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(label, x + padX, y + h / 2 + 1);
  return w;
}

/** 내레이션을 문장으로 나눠 진행률에 맞는 자막 한 줄을 고른다 */
export function sentencesOf(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
    .split(/(?<=[.!?。！？])\s+/).map((s) => s.trim()).filter(Boolean);
}
export function sentenceAt(text, p) {
  const list = sentencesOf(text);
  if (!list.length) return '';
  const weights = list.map((s) => Math.max(6, s.replace(/\s/g, '').length));
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  const at = clamp01(p) * total;
  for (let i = 0; i < list.length; i++) {
    acc += weights[i];
    if (at <= acc) return list[i];
  }
  return list[list.length - 1];
}

/** 비교 슬라이드용 "제목: 내용, 내용" 해석 */
function parsePair(line) {
  const s = String(line ?? '').trim();
  const i = Math.max(s.indexOf(':'), s.indexOf('：'));
  if (i < 0) return { head: s, items: [] };
  const head = s.slice(0, i).trim();
  const items = s.slice(i + 1).split(/[,、·\/]/).map((t) => t.trim()).filter(Boolean);
  return { head, items };
}

function drawChrome(ctx, view) {
  const { index, total, avatar, overall } = view;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  // 격자
  ctx.save();
  ctx.strokeStyle = 'rgba(17,17,17,0.055)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= W; x += 40) { ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); ctx.stroke(); }
  for (let y = 0; y <= H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke(); }
  ctx.restore();

  // 상단 바
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, TOP);
  ctx.strokeStyle = INK; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, TOP - 1); ctx.lineTo(W, TOP - 1); ctx.stroke();
  // 로고 (재생 삼각형)
  ctx.fillStyle = INK; ctx.fillRect(PAD, 13, 36, 36);
  ctx.fillStyle = CY;
  ctx.beginPath(); ctx.moveTo(PAD + 13, 21); ctx.lineTo(PAD + 13, 41); ctx.lineTo(PAD + 29, 31); ctx.closePath(); ctx.fill();
  ctx.fillStyle = INK; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.font = fontOf(21, 900); ctx.fillText('별무리 비디오', PAD + 48, 33);
  ctx.fillStyle = MUTED; ctx.font = fontOf(16, 700);
  ctx.fillText('수업 영상', PAD + 48 + ctx.measureText('별무리 비디오').width + 200, 34);

  // 오른쪽 장면 표시
  const tag = `${String(index + 1).padStart(2, '0')} / ${String(total).padStart(2, '0')}`;
  ctx.font = fontOf(17, 900);
  const tw = ctx.measureText(tag).width + 28;
  box(ctx, W - PAD - tw, 15, tw, 32, { bg: INK, border: INK, bw: 0, shadow: 0 });
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(tag, W - PAD - tw / 2, 32);

  // 아래 바
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, H - FOOT, W, FOOT);
  ctx.strokeStyle = INK; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, H - FOOT + 1); ctx.lineTo(W, H - FOOT + 1); ctx.stroke();
  ctx.fillStyle = MUTED; ctx.font = fontOf(15, 700); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const av = AVATAR_BY_ID[avatar] ?? AVATAR_BY_ID.teacher;
  ctx.fillText(`별무리 비디오 · ${av.name}`, PAD, H - FOOT / 2 + 1);
  // 진행 막대
  ctx.fillStyle = '#e7e4d8'; ctx.fillRect(0, H - 8, W, 8);
  ctx.fillStyle = CY; ctx.fillRect(0, H - 8, W * clamp01(overall), 8);
  ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.strokeRect(0, H - 8, W, 8);
}

/** 오른쪽 캐릭터 — 원형 메달리온. 장면에 AI 삽화가 있으면 폴라로이드로 함께 붙인다 */
function drawAvatarStage(ctx, view) {
  const { avatar, mood, mouth, blink, t, scene } = view;
  const av = AVATAR_BY_ID[avatar] ?? AVATAR_BY_ID.teacher;
  const hasArt = Boolean(scene?.image);
  const size = hasArt ? 240 : 292;
  const cx = 1078;
  const cy = hasArt ? 512 : 458;
  const r = size / 2;
  const moodColor = MOOD_COLOR[mood] ?? CY;

  // 뒤판 (스티커 느낌) — 살짝 회전한 종이 원
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.02 + Math.sin((t ?? 0) * 0.7) * 0.006);
  ctx.beginPath();
  ctx.arc(6, 8, r + 22, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(17,17,17,0.88)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, r + 22, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = INK;
  ctx.stroke();
  // 원 안 옅은 격자
  ctx.save();
  ctx.beginPath(); ctx.arc(0, 0, r + 20, 0, Math.PI * 2); ctx.clip();
  ctx.strokeStyle = 'rgba(17,17,17,0.10)';
  ctx.lineWidth = 1.2;
  for (let x = -r - 24; x < r + 24; x += 22) { ctx.beginPath(); ctx.moveTo(x, -r - 30); ctx.lineTo(x, r + 30); ctx.stroke(); }
  ctx.restore();
  ctx.restore();

  // 장면 표정 색 띠 (아래쪽 호)
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r + 14, Math.PI * 0.16, Math.PI * 0.84);
  ctx.lineWidth = 9;
  ctx.strokeStyle = moodColor;
  ctx.globalAlpha = 0.85;
  ctx.stroke();
  ctx.restore();

  drawAvatar(ctx, { id: av.id, x: cx - r, y: cy - r - Math.sin((t ?? 0) * 1.7) * 1.2, size, mood, mouth, blink, t });

  // AI 삽화 — 폴라로이드
  if (hasArt) drawPolaroid(ctx, scene, t);
}

function drawPolaroid(ctx, scene, t) {
  const im = scene.image ? scene.imageEl : null;
  const x = 916; const y = 104; const w = 268; const h = 196;
  const a = easeOut(clamp01((t ?? 2) / 0.6));
  ctx.save();
  ctx.globalAlpha *= 0.2 + 0.8 * a;
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(-0.035);
  ctx.translate(-(w / 2), -(h / 2));
  // 종이 틀
  ctx.fillStyle = 'rgba(17,17,17,0.3)';
  ctx.fillRect(9, 9, w, h + 34);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h + 34);
  ctx.lineWidth = 3; ctx.strokeStyle = INK;
  ctx.strokeRect(1.5, 1.5, w - 3, h + 31);
  // 그림
  const img = im || primeSceneImage(scene);
  if (img) {
    ctx.save();
    ctx.beginPath(); ctx.rect(12, 12, w - 24, h - 24); ctx.clip();
    const s = Math.max((w - 24) / img.width, (h - 24) / img.height);
    ctx.drawImage(img, 12 + ((w - 24) - img.width * s) / 2, 12 + ((h - 24) - img.height * s) / 2, img.width * s, img.height * s);
    ctx.restore();
  } else {
    ctx.fillStyle = '#f1efe4';
    ctx.fillRect(12, 12, w - 24, h - 24);
    ctx.fillStyle = MUTED; ctx.font = fontOf(14, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('수업 삽화', w / 2, h / 2);
  }
  // 캡션
  ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = fontOf(13, 850);
  const cap = String(scene.visualNote || scene.title || '수업 삽화').slice(0, 22);
  ctx.fillText(cap, w / 2, h + 16);
  // 테이프
  ctx.fillStyle = 'rgba(255,220,26,0.85)';
  ctx.fillRect(w / 2 - 34, -10, 68, 20);
  ctx.restore();
}

/** 삽화 이미지 캐시 — data URL 을 한 번만 디코딩한다 */
const imageCache = new Map();
let imageReadyCallback = null;
/** 삽화가 늦게 도착하면 화면을 다시 그리라고 알려 준다 (main.js 가 연결) */
export function onSceneImageReady(fn) { imageReadyCallback = fn; }
export function primeSceneImage(scene) {
  const src = scene?.image;
  if (!src || scene.imageEl) return imageCache.get(src) ?? null;
  const hit = imageCache.get(src);
  if (hit) return hit;
  const im = new Image();
  im.onload = () => { imageCache.set(src, im); scene.imageEl = im; imageReadyCallback?.(); };
  im.src = src;
  imageCache.set(src, im);
  return im;
}

function drawSubtitle(ctx, view) {
  if (!view.subtitleOn) return;
  const line = view.subtitle;
  if (!line) return;
  ctx.font = fontOf(23, 800);
  const lines = wrapText(ctx, line, 800).slice(0, 2);
  const lh = 27;
  const h = lines.length * lh + 12;
  const y = 660 - h;
  box(ctx, PAD, y, 852, h, { bg: 'rgba(17,17,17,0.94)', border: INK, bw: 2, shadow: 0 });
  ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  lines.forEach((ln, i) => ctx.fillText(ln, PAD + 18, y + 6 + lh / 2 + i * lh + 1));
}

function headOf(ctx, scene, view) {
  const y = TOP + 22;
  ctx.font = fontOf(37, 900);
  const th = wrapText(ctx, scene.title, CW).slice(0, 2).length * 45;
  if (!view.headDone) {
    chip(ctx, scene.badge || '수업', PAD, y, { bg: YE, size: 17, h: 36, padX: 13, shadow: 4 });
    const appear = easeOut(clamp01((view.tScene ?? 2) / 0.4));
    ctx.save();
    ctx.globalAlpha *= 0.2 + 0.8 * appear;
    drawText(ctx, scene.title, PAD, y + 44, { size: 37, weight: 900, w: CW, maxLines: 2, lineHeight: 45 });
    ctx.restore();
    view.headDone = true;
  }
  return y + 44 + th + 8;
}

// ─────────────────────────── 도해(diagram) ───────────────────────────
const DIA_TOP = 210;
const DIA_BOTTOM = 588;

function diaItems(diagram) {
  return (Array.isArray(diagram?.items) ? diagram.items : [])
    .map((it) => (typeof it === 'string' ? { label: it } : it))
    .filter((it) => it && (it.label || it.value))
    .slice(0, 4);
}

function drawFlowDiagram(ctx, diagram, view, top) {
  const items = diaItems(diagram);
  if (!items.length) return false;
  const n = items.length;
  const gap = 38;
  const w = Math.floor((CW - gap * (n - 1)) / n);
  const h = Math.min(268, DIA_BOTTOM - top);
  const y = top + 10;
  items.forEach((it, i) => {
    const a = easeOut(clamp01((view.p - 0.05 - i * 0.08) / 0.09));
    if (a <= 0.01) return;
    const x = PAD + i * (w + gap);
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.translate(0, (1 - a) * 16);
    box(ctx, x, y, w, h, { bg: '#ffffff', shadow: 7, bw: 3 });
    // 번호 띠
    box(ctx, x, y, w, 46, { bg: i % 2 ? YE : CY, shadow: 0, bw: 3 });
    ctx.fillStyle = INK; ctx.font = fontOf(15, 900); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(`STEP ${i + 1}`, x + 14, y + 24);
    // 아래쪽 단계 표식 (진행 순서를 눈으로)
    const bcx = x + w / 2;
    const bcy = y + h - 44;
    ctx.fillStyle = i % 2 ? YE : CY;
    ctx.beginPath(); ctx.arc(bcx, bcy, 23, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = INK; ctx.stroke();
    ctx.fillStyle = INK; ctx.font = fontOf(21, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), bcx, bcy + 1);
    let ty = y + 62;
    ty += drawText(ctx, it.label || '', x + 16, ty, { size: 23, weight: 900, w: w - 32, maxLines: 3, lineHeight: 30 });
    if (it.value) {
      ty += 6;
      ty += drawText(ctx, it.value, x + 16, ty, { size: 17, weight: 800, color: '#155e73', w: w - 32, maxLines: 2, lineHeight: 23 });
    }
    if (it.note) {
      ty += 8;
      drawText(ctx, it.note, x + 16, ty, { size: 15, weight: 750, color: MUTED, w: w - 32, maxLines: 3, lineHeight: 21 });
    }
    if (i < n - 1) {
      const ax = x + w + gap / 2;
      ctx.strokeStyle = INK; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(ax - 12, y + h / 2); ctx.lineTo(ax + 6, y + h / 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ax + 12, y + h / 2); ctx.lineTo(ax + 1, y + h / 2 - 8); ctx.lineTo(ax + 1, y + h / 2 + 8); ctx.closePath();
      ctx.fillStyle = INK; ctx.fill();
    }
    ctx.restore();
  });
  return true;
}

function drawCompareDiagram(ctx, diagram, view, top) {
  let items = diaItems(diagram);
  if (items.length < 2 && Array.isArray(diagram?.columns)) items = diagram.columns;
  if (items.length < 2) return false;
  const cols = items.slice(0, 2);
  const gap = 56;
  const w = Math.floor((CW - gap) / 2);
  const h = Math.min(300, DIA_BOTTOM - top);
  const y = top + 10;
  const bgs = [CY, CO];
  cols.forEach((c, i) => {
    const a = easeOut(clamp01((view.p - 0.06 - i * 0.09) / 0.1));
    if (a <= 0.01) return;
    const x = PAD + i * (w + gap);
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.translate((1 - a) * (i ? 22 : -22), 0);
    box(ctx, x, y, w, h, { bg: '#ffffff', shadow: 7, bw: 3 });
    box(ctx, x, y, w, 70, { bg: bgs[i], shadow: 0, bw: 3 });
    drawText(ctx, c.label || (i ? '오른쪽' : '왼쪽'), x + 16, y + 12, { size: 22, weight: 900, w: w - 32, maxLines: 2, lineHeight: 27 });
    if (c.value) drawText(ctx, c.value, x + 18, y + 88, { size: 25, weight: 900, color: '#12303a', w: w - 36, maxLines: 2, lineHeight: 32 });
    const notes = Array.isArray(c.points) ? c.points : (c.note ? String(c.note).split(/[;·]/) : []);
    notes.slice(0, 3).forEach((t, j) => {
      const yy = y + 168 + j * 30;
      if (yy > y + h - 26) return;
      ctx.fillStyle = INK; ctx.fillRect(x + 20, yy + 8, 8, 8);
      drawText(ctx, String(t).trim(), x + 36, yy, { size: 16, weight: 750, color: '#333', w: w - 60, maxLines: 1, lineHeight: 22 });
    });
    ctx.restore();
  });
  // 가운데 VS
  const vx = PAD + w + gap / 2;
  box(ctx, vx - 27, y + 92, 54, 54, { bg: YE, shadow: 5, bw: 3 });
  ctx.fillStyle = INK; ctx.font = fontOf(20, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('VS', vx, y + 120);
  return true;
}

function drawQuizDiagram(ctx, diagram, view, top) {
  const q = diagram?.question || '';
  const opts = (Array.isArray(diagram?.options) ? diagram.options : diaItems(diagram).map((i) => i.label || i.value)).filter(Boolean).slice(0, 3);
  if (!q || !opts.length) return false;
  const qy = top + 4;
  const a = easeOut(clamp01(view.p / 0.1));
  ctx.save();
  ctx.globalAlpha *= a;
  box(ctx, PAD, qy, CW, 108, { bg: YE, shadow: 8, bw: 3 });
  box(ctx, PAD + 14, qy + 14, 50, 50, { bg: INK, shadow: 0, bw: 0 });
  ctx.fillStyle = YE; ctx.font = fontOf(28, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('Q', PAD + 39, qy + 40);
  drawText(ctx, q, PAD + 80, qy + 16, { size: 25, weight: 850, w: CW - 110, maxLines: 3, lineHeight: 32 });
  ctx.restore();

  const oy = qy + 122;
  const picked = diagram.answer;
  const pickedIdx = ['A', 'B', 'C'].indexOf(String(picked || '').trim().toUpperCase());
  opts.forEach((o, i) => {
    const aa = easeOut(clamp01((view.p - 0.16 - i * 0.07) / 0.07));
    if (aa <= 0.01) return;
    const y = oy + i * 44;
    const right = view.p > 0.55 && pickedIdx >= 0;
    const isAnswer = right && i === pickedIdx;
    ctx.save();
    ctx.globalAlpha *= aa;
    box(ctx, PAD, y, CW, 38, { bg: isAnswer ? '#e9ffd8' : '#ffffff', shadow: 0, bw: isAnswer ? 3 : 2 });
    box(ctx, PAD + 7, y + 4, 30, 30, { bg: isAnswer ? GR : ['#ffffff', 'rgba(10,187,238,0.18)', 'rgba(126,101,193,0.18)'][i], shadow: 0, bw: 2 });
    ctx.fillStyle = INK; ctx.font = fontOf(16, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(['A', 'B', 'C'][i], PAD + 22, y + 19);
    drawText(ctx, String(o), PAD + 48, y + 7, { size: 20, weight: 780, w: CW - 80, maxLines: 1, lineHeight: 26 });
    if (isAnswer) {
      ctx.fillStyle = GR; ctx.font = fontOf(15, 900); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.fillText('정답', PAD + CW - 14, y + 19);
    }
    ctx.restore();
  });

  const expl = diagram.explanation || '';
  if (expl && view.p > 0.58) {
    const ae = easeOut(clamp01((view.p - 0.58) / 0.08));
    ctx.save();
    ctx.globalAlpha *= ae;
    const ey = oy + 136;
    box(ctx, PAD, ey, CW, 56, { bg: '#f4ffe9', shadow: 0, bw: 3 });
    chip(ctx, '해설', PAD + 12, ey + 10, { bg: GR, size: 16, h: 34, padX: 11, shadow: 0 });
    drawText(ctx, expl, PAD + 84, ey + 8, { size: 19, weight: 800, w: CW - 100, maxLines: 2, lineHeight: 24 });
    ctx.restore();
  }
  return true;
}

function drawCalloutDiagram(ctx, diagram, view, top) {
  const text = diagram?.highlight || diagram?.title || '';
  if (!text) return false;
  const items = diaItems(diagram);
  const h = Math.min(226, DIA_BOTTOM - top);
  const y = top + 16;
  const a = easeOut(clamp01(view.p / 0.12));
  ctx.save();
  ctx.globalAlpha *= a;
  ctx.translate(0, (1 - a) * 14);
  // 노란 스티커
  ctx.fillStyle = 'rgba(17,17,17,0.22)';
  ctx.fillRect(PAD + 8, y + 8, CW, h);
  ctx.fillStyle = YE;
  ctx.fillRect(PAD, y, CW, h);
  ctx.lineWidth = 3; ctx.strokeStyle = INK;
  ctx.strokeRect(PAD + 1.5, y + 1.5, CW - 3, h - 3);
  // 테이프
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillRect(PAD + CW / 2 - 46, y - 10, 92, 22);
  ctx.strokeStyle = 'rgba(17,17,17,0.25)'; ctx.lineWidth = 1;
  ctx.strokeRect(PAD + CW / 2 - 46, y - 10, 92, 22);
  drawText(ctx, `“${text}”`, PAD + 26, y + 26, { size: 31, weight: 900, w: CW - 52, maxLines: 3, lineHeight: 42 });
  if (items.length) {
    const by = y + h - Math.min(3, items.length) * 28 - 12;
    items.slice(0, 3).forEach((it, i) => {
      ctx.fillStyle = INK; ctx.fillRect(PAD + 28, by + i * 28 + 8, 9, 9);
      drawText(ctx, [it.label, it.value, it.note].filter(Boolean).join(' · '), PAD + 46, by + i * 28 - 1, { size: 17, weight: 760, w: CW - 80, maxLines: 1, lineHeight: 24 });
    });
  }
  ctx.restore();
  return true;
}

function drawCardsDiagram(ctx, diagram, view, top) {
  const items = diaItems(diagram);
  if (!items.length) return false;
  // 값·설명이 없는 짧은 낱말 카드는 가로로 긴 줄 카드가 더 읽기 좋다
  const plain = items.every((it) => !it.value && !it.note);
  if (plain && items.length <= 4) {
    const gap = 14;
    const h = Math.min(104, Math.floor((DIA_BOTTOM - top - gap * (items.length - 1) - 10) / items.length));
    const accents = [CY, YE, GR, PU];
    items.forEach((it, i) => {
      const a = easeOut(clamp01((view.p - 0.05 - i * 0.08) / 0.09));
      if (a <= 0.01) return;
      const y = top + 10 + i * (h + gap);
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.translate((1 - a) * -14, 0);
      box(ctx, PAD, y, CW, h, { bg: '#ffffff', shadow: 5, bw: 2.5 });
      box(ctx, PAD, y, 10, h, { bg: accents[i % accents.length], shadow: 0, bw: 0 });
      box(ctx, PAD + 22, y + h / 2 - 24, 48, 48, { bg: accents[i % accents.length], shadow: 0, bw: 2.5 });
      ctx.fillStyle = INK; ctx.font = fontOf(22, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), PAD + 46, y + h / 2 + 1);
      drawText(ctx, it.label || '', PAD + 88, y + h / 2 - 15, { size: 24, weight: 850, w: CW - 120, maxLines: 2, lineHeight: 31, valign: 'middle' });
      ctx.restore();
    });
    return true;
  }
  const cols = items.length >= 3 ? Math.min(3, items.length) : 2;
  const rows = Math.ceil(items.length / cols);
  const gap = 18;
  const w = Math.floor((CW - gap * (cols - 1)) / cols);
  const avail = DIA_BOTTOM - top - 8;
  const h = rows === 1
    ? Math.min(236, avail)
    : Math.min(150, Math.floor((avail - gap * (rows - 1)) / rows));
  const y0 = top + 10 + Math.max(0, (avail - (h * rows + gap * (rows - 1))) / 2);
  const accents = [CY, YE, GR, PU];
  items.forEach((it, i) => {
    const a = easeOut(clamp01((view.p - 0.05 - i * 0.07) / 0.09));
    if (a <= 0.01) return;
    const x = PAD + (i % cols) * (w + gap);
    const y = y0 + Math.floor(i / cols) * (h + gap);
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.translate(0, (1 - a) * 12);
    box(ctx, x, y, w, h, { bg: '#ffffff', shadow: 5, bw: 2.5 });
    ctx.fillStyle = accents[i % accents.length];
    ctx.fillRect(x + 2, y + 2, 8, h - 4);
    // 옅은 번호
    ctx.save();
    ctx.globalAlpha *= 0.1;
    ctx.fillStyle = INK; ctx.font = fontOf(76, 900); ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
    ctx.fillText(String(i + 1).padStart(2, '0'), x + w - 12, y + h - 8);
    ctx.restore();
    // 내용: 위쪽 라벨 → 구분선 → 큰 값 → 아래 설명
    const ty0 = y + 20;
    let ty = ty0 + drawText(ctx, it.label || '', x + 22, ty0, { size: 22, weight: 900, w: w - 44, maxLines: 2, lineHeight: 29 });
    ctx.fillStyle = 'rgba(17,17,17,0.16)';
    ctx.fillRect(x + 22, ty + 8, w - 44, 2);
    ty += 22;
    if (it.value) ty += drawText(ctx, it.value, x + 22, ty, { size: 28, weight: 900, color: '#122f3a', w: w - 44, maxLines: 2, lineHeight: 36 });
    if (it.note) drawText(ctx, it.note, x + 22, ty + 10, { size: 15.5, weight: 750, color: MUTED, w: w - 44, maxLines: 2, lineHeight: 21 });
    ctx.restore();
  });
  return true;
}

/** 장면의 diagram — 없으면 layout·keyPoints 로 그린다 */
function drawDiagram(ctx, scene, view, top) {
  const d = scene.diagram;
  if (!d) return false;
  const t = d.type;
  let ok = false;
  if (t === 'flow') ok = drawFlowDiagram(ctx, d, view, top);
  else if (t === 'compare') ok = drawCompareDiagram(ctx, d, view, top);
  else if (t === 'quiz') ok = drawQuizDiagram(ctx, d, view, top);
  else if (t === 'callout') ok = drawCalloutDiagram(ctx, d, view, top);
  else ok = drawCardsDiagram(ctx, d, view, top);
  return ok;
}

// ─────────────────────────── 레이아웃(도해가 없을 때) ───────────────────────────
function drawTitleSlide(ctx, scene, view) {
  ctx.fillStyle = CY;
  ctx.fillRect(880, TOP, W - 880, H - TOP - FOOT);
  ctx.strokeStyle = INK; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(880, TOP); ctx.lineTo(880, H - FOOT); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(920, 96, 46, 46);
  ctx.fillStyle = YE;
  ctx.fillRect(1200, 556, 40, 40);
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(1232, 130, 22, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.stroke();

  const a = easeOut(clamp01((view.tScene ?? 2) / 0.5));
  ctx.save();
  ctx.globalAlpha *= 0.1 + 0.9 * a;
  ctx.translate(0, (1 - a) * 24);
  chip(ctx, scene.badge || '오늘의 수업', PAD, 134, { bg: YE, size: 19, h: 44, padX: 16, shadow: 6 });
  let y = 198;
  ctx.font = fontOf(60, 900);
  const lines = wrapText(ctx, scene.title, 760).slice(0, 2);
  ctx.fillStyle = INK; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  lines.forEach((ln, i) => ctx.fillText(ln, PAD, y + i * 70));
  y += lines.length * 70 + 18;
  ctx.fillStyle = INK; ctx.fillRect(PAD, y, 110, 9);
  y += 28;
  if (view.metaLine) {
    ctx.font = fontOf(21, 800); ctx.fillStyle = MUTED;
    ctx.fillText(view.metaLine, PAD, y);
    y += 40;
  }
  const extra = (scene.keyPoints || []).filter((k) => k && !(view.metaLine || '').includes(k)).slice(0, 2);
  if (extra.length) {
    ctx.fillStyle = YE; ctx.fillRect(PAD, y + 3, 7, 24);
    drawText(ctx, extra.join('   ·   '), PAD + 16, y - 2, { size: 22, weight: 750, color: '#2b2b2b', w: 700, maxLines: 2, lineHeight: 30 });
    y += 42;
  }
  const agenda = Array.isArray(view.agenda) ? view.agenda.slice(0, 3) : [];
  if (agenda.length && y < 420) {
    y = Math.max(y + 10, 420);
    ctx.font = fontOf(14, 900); ctx.fillStyle = MUTED;
    ctx.fillText('오늘의 순서', PAD, y);
    y += 28;
    agenda.forEach((t, i) => {
      if (y > 560) return;
      box(ctx, PAD, y, 26, 26, { bg: i ? '#fff' : CY, shadow: 0, bw: 2 });
      ctx.fillStyle = INK; ctx.font = fontOf(13, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), PAD + 13, y + 14);
      drawText(ctx, t, PAD + 36, y + 1, { size: 19, weight: 750, color: '#2b2b2b', w: 700, maxLines: 1, lineHeight: 26 });
      y += 36;
    });
  }
  ctx.restore();
}

function drawBullets(ctx, scene, view) {
  const top = headOf(ctx, scene, view);
  const items = scene.keyPoints.slice(0, 4);
  const y0 = Math.max(230, top + 16);
  const avail = 580 - y0;
  const step = Math.min(96, avail / Math.max(1, items.length));
  const startY = y0 + Math.max(0, (avail - step * items.length) / 2);
  items.forEach((item, i) => {
    const start = 0.1 + i * 0.12;
    const a = easeOut(clamp01((view.p - start) / 0.07));
    if (a <= 0.01) return;
    const y = startY + i * step + (1 - a) * 24;
    ctx.save();
    ctx.globalAlpha *= a;
    box(ctx, PAD, y, 40, 40, { bg: i % 2 ? INK : CY, border: INK, bw: 3, shadow: 4 });
    ctx.fillStyle = i % 2 ? '#fff' : INK;
    ctx.font = fontOf(21, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), PAD + 20, y + 21);
    drawText(ctx, item, PAD + 60, y - 3, { size: 27, weight: 750, w: 760, maxLines: 2, lineHeight: 36 });
    ctx.fillStyle = 'rgba(17,17,17,0.13)';
    ctx.fillRect(PAD, y + step - 16, 820, 2);
    ctx.restore();
  });
}

function drawCompareLayout(ctx, scene, view) {
  const top = headOf(ctx, scene, view);
  const kp = scene.keyPoints;
  let left = parsePair(kp[0] ?? '');
  let right = parsePair(kp[1] ?? '');
  if (!left.items.length && !right.items.length && kp.length > 2) {
    left = { head: left.head || '왼쪽', items: [kp[2]] };
    right = { head: right.head || '오른쪽', items: kp.slice(3) };
  }
  drawCompareDiagram(ctx, {
    items: [
      { label: left.head || '왼쪽', value: left.items.join(', ') },
      { label: right.head || '오른쪽', value: right.items.join(', ') },
    ],
  }, view, top);
}

function drawSteps(ctx, scene, view) {
  const top = headOf(ctx, scene, view);
  drawFlowDiagram(ctx, { items: (scene.keyPoints || []).slice(0, 4).map((p) => ({ label: p })) }, view, top);
}

function drawQuiz(ctx, scene, view) {
  const top = headOf(ctx, scene, view);
  const q = scene.keyPoints[0] || scene.title;
  const opts = scene.keyPoints.slice(1, 4);
  const answer = sentencesOf(scene.narration).find((s) => /정답|답은|답이/.test(s)) || '';
  drawQuizDiagram(ctx, {
    question: q,
    options: opts,
    answer: 'A',
    explanation: answer.replace(/^정답은\s*/, '').replace(/^(정답|답은|답이)\s*/, ''),
  }, view, top);
}

function drawSummary(ctx, scene, view) {
  headOf(ctx, scene, view);
  const items = scene.keyPoints.slice(0, 3);
  const startY = 238;
  items.forEach((it, i) => {
    const a = i === 0 ? 1 : easeOut(clamp01((view.p - i * 0.1) / 0.08));
    if (a <= 0.01) return;
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.translate((1 - a) * -22, 0);
    const y = startY + i * 84;
    box(ctx, PAD, y, 44, 44, { bg: GR, shadow: 4, bw: 3 });
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(PAD + 11, y + 23); ctx.lineTo(PAD + 19, y + 32); ctx.lineTo(PAD + 34, y + 13); ctx.stroke();
    drawText(ctx, it, PAD + 62, y + 2, { size: 26, weight: 750, w: 760, maxLines: 2, lineHeight: 34 });
    ctx.restore();
  });
  const line = scene.diagram?.highlight || scene.keyPoints[0] || '';
  if (line) {
    const a = easeOut(clamp01((view.p - 0.4) / 0.09));
    ctx.save();
    ctx.globalAlpha *= a;
    box(ctx, PAD, 496, CW, 62, { bg: INK, shadow: 0, bw: 0 });
    chip(ctx, '한 줄 정리', PAD + 12, 509, { bg: YE, size: 15, h: 36, padX: 11, shadow: 0 });
    drawText(ctx, line, PAD + 124, 513, { size: 20, weight: 800, color: '#fff', w: CW - 150, maxLines: 2, lineHeight: 25 });
    ctx.restore();
  }
}

const LAYOUTS = { title: drawTitleSlide, bullets: drawBullets, compare: drawCompareLayout, steps: drawSteps, quiz: drawQuiz, summary: drawSummary };

/**
 * 한 프레임을 그린다.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{scene:object,index:number,total:number,avatar:string,mood:string,mouth:number,blink:number,t:number,p:number,
 *          subtitleOn:boolean,subtitle:string,overall:number,metaLine:string,agenda?:string[],tScene?:number}} view
 */
export function drawFrame(ctx, view) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  drawChrome(ctx, view);
  // 장면 번호 워터마크 (내용 뒤)
  ctx.save();
  ctx.globalAlpha = 0.07;
  ctx.fillStyle = INK; ctx.font = fontOf(200, 900); ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
  ctx.fillText(String(view.index + 1).padStart(2, '0'), 852, 600);
  ctx.restore();

  const scene = view.scene ?? {};
  const enter = easeOut(clamp01((view.tScene ?? 2) / 0.35));
  const isTitle = scene.layout === 'title';
  ctx.save();
  ctx.translate((1 - enter) * 14, 0);
  ctx.globalAlpha = 0.65 + 0.35 * enter;
  if (isTitle) {
    drawTitleSlide(ctx, scene, view);
  } else {
    // 제목을 먼저 그리고, 도해가 있으면 도해를, 없으면 layout 그림을 그린다
    const top = headOf(ctx, scene, view);
    if (!drawDiagram(ctx, scene, view, Math.max(DIA_TOP - 20, top))) {
      const fn = LAYOUTS[scene.layout] ?? drawBullets;
      fn(ctx, scene, view);
    }
  }
  ctx.restore();

  drawAvatarStage(ctx, view);
  drawSubtitle(ctx, view);
}

/** 편집 화면 썸네일용 (작게 그리기) */
export function drawThumb(ctx, scene, w, h) {
  ctx.save();
  ctx.scale(w / W, h / H);
  drawFrame(ctx, {
    scene, index: 0, total: 1, avatar: scene.avatar || 'teacher', mood: scene.avatarMood || 'explain',
    mouth: 0, blink: 0, t: 0.5, p: 0.45, subtitleOn: false, subtitle: '', overall: 0.4, metaLine: '',
  });
  ctx.restore();
}
