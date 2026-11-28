// 슬라이드 렌더러 — 1280×720 캔버스에 BMR APPS 스타일(네오브루탈리즘) 슬라이드·아바타·자막을 그립니다.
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
  if (shadow) { ctx.fillStyle = border; ctx.fillRect(x + shadow, y + shadow, w, h); }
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

function drawAvatarStage(ctx, view) {
  const { avatar, mood, mouth, blink, t } = view;
  const av = AVATAR_BY_ID[avatar] ?? AVATAR_BY_ID.teacher;
  const cx = 1075, cy = 470;
  // 색 원 + 그림자
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.arc(cx + 7, cy + 7, 152, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = MOOD_COLOR[mood] ?? CY;
  ctx.beginPath(); ctx.arc(cx, cy, 152, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = INK; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(cx, cy, 152, 0, Math.PI * 2); ctx.stroke();
  // 원 안 격자 무늬
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, 150, 0, Math.PI * 2); ctx.clip();
  ctx.strokeStyle = 'rgba(17,17,17,0.12)';
  ctx.lineWidth = 1.5;
  for (let x = cx - 160; x < cx + 160; x += 26) { ctx.beginPath(); ctx.moveTo(x, cy - 160); ctx.lineTo(x, cy + 160); ctx.stroke(); }
  ctx.restore();
  // 캐릭터
  const size = 300;
  const aw = size * 200 / 260;
  drawAvatar(ctx, { id: av.id, x: cx - aw / 2, y: 646 - size, size, mood, mouth, blink, t });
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
  const y = TOP + 26;
  chip(ctx, scene.badge || '수업', PAD, y, { bg: YE, size: 17, h: 36, padX: 13, shadow: 4 });
  const appear = easeOut(clamp01((view.tScene ?? 2) / 0.4));
  ctx.save();
  ctx.globalAlpha *= 0.2 + 0.8 * appear;
  const th = drawText(ctx, scene.title, PAD, y + 48, { size: 38, weight: 900, w: 830, maxLines: 2, lineHeight: 46 });
  ctx.restore();
  return y + 48 + th + 12;
}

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

function drawCompare(ctx, scene, view) {
  headOf(ctx, scene, view);
  const kp = scene.keyPoints;
  let left = parsePair(kp[0] ?? '');
  let right = parsePair(kp[1] ?? '');
  if (!left.items.length && !right.items.length && kp.length > 2) {
    left = { head: left.head || '왼쪽', items: [kp[2]] };
    right = { head: right.head || '오른쪽', items: kp.slice(3) };
  }
  const y = 228; const h = 292; const w = 394;
  const cols = [
    { x: PAD, head: left.head, items: left.items, bg: CY },
    { x: 508, head: right.head, items: right.items, bg: CO },
  ];
  cols.forEach((c, i) => {
    const a = easeOut(clamp01((view.p - 0.06 - i * 0.08) / 0.09));
    if (a <= 0.01) return;
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.translate((1 - a) * (i ? 30 : -30), 0);
    box(ctx, c.x, y, w, h, { bg: '#fff', shadow: 7, bw: 3 });
    box(ctx, c.x, y, w, 76, { bg: c.bg, shadow: 0, bw: 3 });
    drawText(ctx, c.head || (i ? '오른쪽' : '왼쪽'), c.x + 16, y + 12, { size: 21, weight: 900, w: w - 32, maxLines: 2, lineHeight: 27 });
    const items = c.items.length ? c.items : [''];
    items.slice(0, 4).forEach((it, j) => {
      const yy = y + 96 + j * 44;
      ctx.fillStyle = INK; ctx.fillRect(c.x + 20, yy + 11, 9, 9);
      drawText(ctx, it, c.x + 40, yy, { size: 21, weight: 750, w: w - 60, maxLines: 1, lineHeight: 28 });
    });
    ctx.restore();
  });
  box(ctx, 456, y + 108, 50, 56, { bg: YE, shadow: 5, bw: 3 });
  ctx.fillStyle = INK; ctx.font = fontOf(20, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('VS', 481, y + 137);
}

function drawSteps(ctx, scene, view) {
  headOf(ctx, scene, view);
  const items = scene.keyPoints.slice(0, 4);
  const n = Math.max(2, items.length);
  const gap = 24;
  const w = Math.floor((830 - gap * (n - 1)) / n);
  const y = 246; const h = 268;
  items.forEach((it, i) => {
    const a = easeOut(clamp01((view.p - 0.06 - i * 0.09) / 0.08));
    if (a <= 0.01) return;
    const x = PAD + i * (w + gap);
    ctx.save();
    ctx.globalAlpha *= a;
    ctx.translate(0, (1 - a) * 24);
    box(ctx, x, y, w, h, { bg: '#fff', shadow: 6, bw: 3 });
    box(ctx, x, y, w, 70, { bg: i % 2 ? YE : CY, shadow: 0, bw: 3 });
    ctx.fillStyle = INK; ctx.font = fontOf(36, 900); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), x + 16, y + 36);
    ctx.font = fontOf(15, 800); ctx.fillStyle = MUTED;
    ctx.fillText(i === 0 ? '먼저' : i === n - 1 ? '마지막' : '다음', x + 54, y + 37);
    drawText(ctx, it, x + 16, y + 88, { size: 20.5, weight: 750, w: w - 32, maxLines: 6, lineHeight: 29 });
    if (i < items.length - 1) {
      ctx.fillStyle = INK; ctx.font = fontOf(22, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('▶', x + w + gap / 2, y + h / 2);
    }
    ctx.restore();
  });
}

function drawQuiz(ctx, scene, view) {
  const top = headOf(ctx, scene, view);
  const q = scene.keyPoints[0] || scene.title;
  const opts = scene.keyPoints.slice(1, 4);
  const qy = Math.max(196, top + 8);
  const a = easeOut(clamp01(view.p / 0.09));
  ctx.save();
  ctx.globalAlpha *= a;
  box(ctx, PAD, qy, 830, 120, { bg: YE, shadow: 8, bw: 3 });
  box(ctx, PAD + 16, qy + 16, 54, 54, { bg: INK, shadow: 0, bw: 0 });
  ctx.fillStyle = YE; ctx.font = fontOf(30, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('Q', PAD + 43, qy + 44);
  drawText(ctx, q, PAD + 88, qy + 20, { size: 26, weight: 800, w: 710, maxLines: 3, lineHeight: 34 });

  const oy = qy + 134;
  opts.forEach((o, i) => {
    const aa = easeOut(clamp01((view.p - 0.18 - i * 0.07) / 0.06));
    if (aa <= 0.01) return;
    ctx.save();
    ctx.globalAlpha *= aa;
    const y = oy + i * 46;
    box(ctx, PAD, y, 830, 38, { bg: '#fff', shadow: 0, bw: 2 });
    box(ctx, PAD + 7, y + 5, 28, 28, { bg: ['#fff', 'rgba(10,187,238,0.2)', 'rgba(2,194,69,0.2)'][i], shadow: 0, bw: 2 });
    ctx.fillStyle = INK; ctx.font = fontOf(16, 900); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(['A', 'B', 'C'][i], PAD + 21, y + 20);
    drawText(ctx, o, PAD + 48, y + 6, { size: 21, weight: 750, w: 760, maxLines: 1, lineHeight: 27 });
    ctx.restore();
  });
  const answer = sentencesOf(scene.narration).find((s) => /정답|답은|답이/.test(s));
  if (answer && view.p > 0.5) {
    const aa = easeOut(clamp01((view.p - 0.5) / 0.08));
    ctx.globalAlpha *= aa;
    const ay = oy + 138;
    box(ctx, PAD, ay, 830, 54, { bg: '#f4ffe9', shadow: 0, bw: 3 });
    chip(ctx, '정답', PAD + 12, ay + 9, { bg: GR, size: 16, h: 34, padX: 11, shadow: 0 });
    drawText(ctx, answer, PAD + 86, ay + 6, { size: 20, weight: 800, w: 730, maxLines: 2, lineHeight: 25 });
  }
  ctx.restore();
}

function drawSummary(ctx, scene, view) {
  headOf(ctx, scene, view);
  const items = scene.keyPoints.slice(0, 3);
  const startY = 246;
  items.forEach((it, i) => {
    const a = easeOut(clamp01((view.p - 0.06 - i * 0.1) / 0.07));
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
  const line = scene.keyPoints[0] || '';
  if (line) {
    const a = easeOut(clamp01((view.p - 0.4) / 0.09));
    ctx.save();
    ctx.globalAlpha *= a;
    box(ctx, PAD, 496, 830, 60, { bg: INK, shadow: 0, bw: 0 });
    chip(ctx, '한 줄 정리', PAD + 12, 508, { bg: YE, size: 15, h: 36, padX: 11, shadow: 0 });
    drawText(ctx, line, PAD + 124, 512, { size: 20, weight: 800, color: '#fff', w: 690, maxLines: 1, lineHeight: 26 });
    ctx.restore();
  }
}

const LAYOUTS = { title: drawTitleSlide, bullets: drawBullets, compare: drawCompare, steps: drawSteps, quiz: drawQuiz, summary: drawSummary };

/**
 * 한 프레임을 그린다.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{scene:object,index:number,total:number,avatar:string,mood:string,mouth:number,blink:number,t:number,p:number,
 *          subtitleOn:boolean,subtitle:string,overall:number,metaLine:string,frameOffset?:number}} view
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
  const fn = LAYOUTS[view.scene?.layout] ?? drawBullets;
  ctx.save();
  // 장면 전환: 살짝 밀려 들어오는 효과 (장면에 들어온 뒤 0.45초)
  const enter = easeOut(clamp01((view.tScene ?? 2) / 0.45));
  ctx.translate((1 - enter) * 18, 0);
  ctx.globalAlpha = 0.15 + 0.85 * enter;
  fn(ctx, view.scene, view);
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
