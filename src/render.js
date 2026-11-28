// 슬라이드 렌더러 — 1280×720 캔버스에 BMR APPS 스타일 슬라이드·도해·강사·자막을 그립니다.
// 미리보기·실시간 녹화·고속 MP4 렌더가 모두 같은 drawFrame() 을 쓰므로 화면과 결과물이 같습니다.
import { drawPresenter, avatarOf } from './avatar.js';
import { splitSentences } from './text.js';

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
const BAND_X = 866;          // 오른쪽 강사 스튜디오 시작
const BAND_W = W - BAND_X;
const CW = 784;              // 내용 열 너비 (강사 자리를 비워 둔다)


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
  return splitSentences(text);
}
/**
 * 장면 안 등장 진행률 — 장면이 시작되는 순간(tScene<0.6)에도 내용이 흐려 보이지 않게
 * 최소 0.86 을 보장한다. (첫 프레임이 반투명하게 보이던 문제)
 */
function reveal(view, start, dur = 0.09) {
  const a = easeOut(clamp01((view.p - start) / dur));
  const floor = (view.tScene ?? 9) < 0.6 ? 0.86 : 0;
  return Math.max(a, floor);
}

/**
 * 자막 진행률 — 음성 길이를 아는 장면은 '실제 음성 시간' 기준(문장 길이에 비례),
 * 모르는 장면(브라우저 음성·무음)은 장면 길이 기준으로 진행한다.
 * seg: { start, dur, audioDur } · elapsed: 타임라인 시각 · p: 장면 진행률(0~1)
 */
export function subtitleProgress(seg, elapsed, p) {
  const a = Number(seg?.audioDur) || 0;
  if (a > 0) return clamp01((elapsed - seg.start - 0.05) / a);
  return p;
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

/** 바뀌지 않는 배경(종이·격자·스튜디오 벽) 레이어 */
let baseLayer = null;
function buildBaseLayer() {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = PAPER;
  g.fillRect(0, 0, W, H);
  g.save();
  g.strokeStyle = 'rgba(17,17,17,0.055)';
  g.lineWidth = 1;
  g.beginPath(); g.rect(0, 0, BAND_X, H); g.clip();
  for (let x = 0; x <= BAND_X; x += 40) { g.beginPath(); g.moveTo(x + 0.5, 0); g.lineTo(x + 0.5, H); g.stroke(); }
  for (let y = 0; y <= H; y += 40) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(BAND_X, y + 0.5); g.stroke(); }
  g.restore();
  drawStudioBand(g);
  return c;
}

function drawChrome(ctx, view) {
  const { index, total, avatar, overall } = view;
  // 배경(종이·격자·스튜디오 벽)은 한 번만 그려 두고 매 프레임 복사한다 (빠른 렌더)
  if (!baseLayer) baseLayer = buildBaseLayer();
  ctx.drawImage(baseLayer, 0, 0);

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
  const brandW = ctx.measureText('별무리 비디오').width;
  ctx.strokeStyle = 'rgba(17,17,17,0.25)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(PAD + 60 + brandW + 14, 24); ctx.lineTo(PAD + 60 + brandW + 14, 42); ctx.stroke();
  ctx.fillStyle = MUTED;
  ctx.fillText('수업 영상', PAD + 60 + brandW + 26, 34);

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
  const av = avatarOf(avatar);
  ctx.fillText(`별무리 비디오 · ${av.name}`, PAD, H - FOOT / 2 + 1);
  // 진행 막대
  ctx.fillStyle = '#e7e4d8'; ctx.fillRect(0, H - 8, W, 8);
  ctx.fillStyle = CY; ctx.fillRect(0, H - 8, W * clamp01(overall), 8);
  ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.strokeRect(0, H - 8, W, 8);
}

/** 오른쪽 스튜디오 벽 — 크림 톤 그라데이션과 아주 옅은 바닥 그림자 */
function drawStudioBand(ctx) {
  const x = BAND_X;
  const top = TOP;
  const h = H - TOP - FOOT;
  const g = ctx.createLinearGradient(0, top, 0, top + h);
  g.addColorStop(0, '#f8f4e8');
  g.addColorStop(0.62, '#f2ecdc');
  g.addColorStop(1, '#e9e2cf');
  ctx.fillStyle = g;
  ctx.fillRect(x, top, BAND_W, h);
  // 벽의 아주 옅은 세로 결
  ctx.save();
  ctx.strokeStyle = 'rgba(17,17,17,0.035)';
  ctx.lineWidth = 1;
  for (let i = x + 18; i < W; i += 26) {
    ctx.beginPath(); ctx.moveTo(i + 0.5, top); ctx.lineTo(i + 0.5, top + h); ctx.stroke();
  }
  // 바닥 띠
  ctx.fillStyle = 'rgba(17,17,17,0.055)';
  ctx.fillRect(x, top + h - 26, BAND_W, 26);
  ctx.restore();
  // 경계선 (아주 얇게)
  ctx.fillStyle = 'rgba(17,17,17,0.10)';
  ctx.fillRect(x, top, 1, h);
}

/** 장면 삽화 — 스튜디오 벽에 붙인 작은 액자 */
function drawArtCard(ctx, scene, t, y) {
  const x = 906; const w = 288; const h = 176;
  ctx.save();
  ctx.shadowColor = 'rgba(17,17,17,0.28)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#ffffff';
  rr(ctx, x, y, w, h + 30, 10); ctx.fill();
  ctx.shadowColor = 'transparent';
  const img = scene.imageEl || primeSceneImage(scene);
  if (img) {
    ctx.save();
    rr(ctx, x + 10, y + 10, w - 20, h - 16, 6); ctx.clip();
    const s = Math.max((w - 20) / img.width, (h - 16) / img.height);
    ctx.drawImage(img, x + 10 + ((w - 20) - img.width * s) / 2, y + 10 + ((h - 16) - img.height * s) / 2, img.width * s, img.height * s);
    ctx.restore();
  } else {
    ctx.fillStyle = '#f1efe4';
    rr(ctx, x + 10, y + 10, w - 20, h - 16, 6); ctx.fill();
    ctx.fillStyle = MUTED; ctx.font = fontOf(14, 800); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('수업 삽화', x + w / 2, y + h / 2);
  }
  ctx.fillStyle = '#3a3a32'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = fontOf(13, 800);
  const cap = String(scene.visualNote || scene.title || '수업 삽화').slice(0, 24);
  ctx.fillText(cap, x + w / 2, y + h + 6);
  ctx.restore();
}

/** 오른쪽 스튜디오 — 강사가 프레임 없이 벽 앞에 서 있다 (삽화가 있으면 아래쪽에 선다) */
function drawAvatarStage(ctx, view) {
  const { avatar, mood, mouth, t, scene } = view;
  const hasArt = Boolean(scene?.image);
  const top = hasArt ? 322 : 92;
  const h = (H - FOOT) - top;
  if (hasArt) drawArtCard(ctx, scene, t ?? 2, 100);
  drawPresenter(ctx, {
    id: avatar, x: BAND_X + 24, y: top, w: BAND_W - 48, h,
    mood, mouth, t, plate: true, fit: 0.9,
  });
  // 발밑을 바닥 빛에 부드럽게 녹인다 (잘린 단면이 보이지 않게)
  const fade = ctx.createLinearGradient(0, top + h - 108, 0, top + h);
  fade.addColorStop(0, 'rgba(233,226,207,0)');
  fade.addColorStop(0.5, 'rgba(230,223,204,0.42)');
  fade.addColorStop(1, 'rgba(223,215,194,0.98)');
  ctx.save();
  ctx.fillStyle = fade;
  ctx.fillRect(BAND_X + 1, top + h - 108, BAND_W - 1, 108);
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
  const lines = wrapText(ctx, line, CW - 16).slice(0, 2);
  const lh = 27;
  const h = lines.length * lh + 12;
  const y = 660 - h;
  box(ctx, PAD, y, CW + 16, h, { bg: 'rgba(17,17,17,0.94)', border: INK, bw: 2, shadow: 0 });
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
    ctx.globalAlpha *= 0.9 + 0.1 * appear;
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
    const a = reveal(view, 0.05 + i * 0.08, 0.09);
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
    const a = reveal(view, 0.06 + i * 0.09, 0.1);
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
  const a = reveal(view, 0, 0.1);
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
    const aa = reveal(view, 0.16 + i * 0.07, 0.07);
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
    const ae = reveal(view, 0.58, 0.08);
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
  const y = top + 24;
  // 내용에 맞춰 높이를 정한다 (빈 공간이 크게 남지 않게)
  ctx.save();
  ctx.font = fontOf(33, 900);
  const lines = wrapText(ctx, text, CW - 130).length;
  ctx.restore();
  const itemsH = items.length ? 26 + items.slice(0, 3).length * 30 : 0;
  const h = Math.min(DIA_BOTTOM - top - 4, Math.max(150, 26 + lines * 44 + itemsH + 22));
  const a = reveal(view, 0, 0.12);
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
  // 큰 인용부호
  ctx.fillStyle = 'rgba(17,17,17,0.18)';
  ctx.font = fontOf(112, 900);
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  ctx.fillText('“', PAD + 12, y - 14);
  let ty = y + 28;
  ty += drawText(ctx, text, PAD + 58, ty, { size: 33, weight: 900, w: CW - 86, maxLines: 3, lineHeight: 44 });
  if (items.length) {
    ty += 16;
    ctx.fillStyle = 'rgba(17,17,17,0.5)';
    ctx.fillRect(PAD + 30, ty, CW - 60, 2);
    ty += 14;
    items.slice(0, 3).forEach((it) => {
      const label = [it.label, it.value].filter(Boolean).join(' · ');
      if (!label) return;
      ctx.fillStyle = INK;
      ctx.fillRect(PAD + 32, ty + 7, 9, 9);
      const used = drawText(ctx, label, PAD + 52, ty - 1, { size: 19, weight: 800, w: CW - 90, maxLines: 1, lineHeight: 26 });
      if (used <= 0) return;
      ty += Math.max(26, used + 4);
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
    const avail = DIA_BOTTOM - top - 10;
    const h = Math.min(104, Math.floor((avail - gap * (items.length - 1)) / items.length));
    const startY = top + 10 + Math.max(0, (avail - (h * items.length + gap * (items.length - 1))) / 2);
    const accents = [CY, YE, GR, PU];
    items.forEach((it, i) => {
      const a = reveal(view, 0.05 + i * 0.08, 0.09);
      if (a <= 0.01) return;
      const y = startY + i * (h + gap);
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
    const a = reveal(view, 0.05 + i * 0.07, 0.09);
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
  // 내용 열 배경 장식 — 강사 스튜디오와 부딪치지 않게 왼쪽에만
  ctx.save();
  ctx.fillStyle = 'rgba(10,187,238,0.09)';
  rr(ctx, PAD - 12, 96, CW + 24, 472, 18); ctx.fill();
  ctx.fillStyle = 'rgba(255,220,26,0.8)';
  ctx.fillRect(PAD + CW - 56, 116, 26, 26);
  ctx.fillStyle = 'rgba(2,194,69,0.55)';
  ctx.fillRect(PAD + CW - 22, 116, 10, 112);
  ctx.restore();

  const a = 0.9 + 0.1 * easeOut(clamp01((view.tScene ?? 2) / 0.5));
  ctx.save();
  ctx.globalAlpha *= a;
  chip(ctx, scene.badge || '오늘의 수업', PAD, 130, { bg: YE, size: 19, h: 44, padX: 16, shadow: 6 });
  let y = 196;
  ctx.font = fontOf(56, 900);
  const lines = wrapText(ctx, scene.title, CW - 40).slice(0, 2);
  ctx.fillStyle = INK; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  lines.forEach((ln, i) => ctx.fillText(ln, PAD, y + i * 66));
  y += lines.length * 66 + 16;
  ctx.fillStyle = CY; ctx.fillRect(PAD, y, 110, 9);
  y += 26;
  if (view.metaLine) {
    ctx.font = fontOf(21, 800); ctx.fillStyle = MUTED;
    ctx.fillText(view.metaLine, PAD, y);
    y += 38;
  }
  const extra = (scene.keyPoints || []).filter((k) => k && !(view.metaLine || '').includes(k)).slice(0, 2);
  if (extra.length) {
    ctx.fillStyle = YE; ctx.fillRect(PAD, y + 3, 7, 24);
    drawText(ctx, extra.join('   ·   '), PAD + 16, y - 2, { size: 22, weight: 750, color: '#2b2b2b', w: CW - 30, maxLines: 2, lineHeight: 30 });
    y += 40;
  }
  const agenda = Array.isArray(view.agenda) ? view.agenda.slice(0, 3) : [];
  if (agenda.length && y < 420) {
    y = Math.max(y + 8, 424);
    ctx.font = fontOf(14, 900); ctx.fillStyle = MUTED;
    ctx.fillText('오늘의 순서', PAD, y);
    y += 26;
    agenda.forEach((t, i) => {
      if (y > 556) return;
      box(ctx, PAD, y, 26, 26, { bg: i ? '#fff' : CY, shadow: 0, bw: 2 });
      ctx.fillStyle = INK; ctx.font = fontOf(13, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), PAD + 13, y + 14);
      drawText(ctx, t, PAD + 36, y + 1, { size: 19, weight: 750, color: '#2b2b2b', w: CW - 60, maxLines: 1, lineHeight: 26 });
      y += 34;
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
    const a = reveal(view, start, 0.07);
    if (a <= 0.01) return;
    const y = startY + i * step + (1 - a) * 24;
    ctx.save();
    ctx.globalAlpha *= a;
    box(ctx, PAD, y, 40, 40, { bg: i % 2 ? INK : CY, border: INK, bw: 3, shadow: 4 });
    ctx.fillStyle = i % 2 ? '#fff' : INK;
    ctx.font = fontOf(21, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), PAD + 20, y + 21);
    drawText(ctx, item, PAD + 60, y - 3, { size: 27, weight: 750, w: CW - 70, maxLines: 2, lineHeight: 36 });
    ctx.fillStyle = 'rgba(17,17,17,0.13)';
    ctx.fillRect(PAD, y + step - 16, CW, 2);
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
    const a = i === 0 ? 1 : reveal(view, i * 0.1, 0.08);
    if (a <= 0.01) return;
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.translate((1 - a) * -22, 0);
    const y = startY + i * 84;
    box(ctx, PAD, y, 44, 44, { bg: GR, shadow: 4, bw: 3 });
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(PAD + 11, y + 23); ctx.lineTo(PAD + 19, y + 32); ctx.lineTo(PAD + 34, y + 13); ctx.stroke();
    drawText(ctx, it, PAD + 62, y + 2, { size: 26, weight: 750, w: CW - 70, maxLines: 2, lineHeight: 34 });
    ctx.restore();
  });
  const line = scene.diagram?.highlight || scene.keyPoints[0] || '';
  if (line) {
    const a = reveal(view, 0.4, 0.09);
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
  ctx.fillText(String(view.index + 1).padStart(2, '0'), BAND_X - 42, 600);
  ctx.restore();

  const scene = view.scene ?? {};
  const enter = easeOut(clamp01((view.tScene ?? 2) / 0.35));
  const isTitle = scene.layout === 'title';
  ctx.save();
  ctx.translate((1 - enter) * 10, 0);
  ctx.globalAlpha = 0.92 + 0.08 * enter;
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
