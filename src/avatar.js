// 캐릭터 아바타 — 캔버스에 직접 그리는 2D 벡터 캐릭터 (외부 이미지·CDN 없음)
// drawAvatar(ctx, { id, x, y, size, mood, mouth, blink, t }) — size 는 캐릭터 높이(px)
export const AVATARS = [
  { id: 'teacher', name: '별무리 선생님', desc: '차분하고 다정한 목소리', tone: '보통', color: '#0abbee', face: '#ffd9c0', voice: 'ko-KR-SunHiNeural', pitch: 0 },
  { id: 'robot', name: '로봇 튜터', desc: '또박또박 설명하는 목소리', tone: '낮게', color: '#7e65c1', face: '#d8f4ff', voice: 'ko-KR-InJoonNeural', pitch: -120 },
  { id: 'owl', name: '부엉이 박사', desc: '지혜로운 낮은 목소리', tone: '낮게', color: '#ffdc1a', face: '#f6e3b0', voice: 'ko-KR-InJoonNeural', pitch: -200 },
  { id: 'bear', name: '곰돌이 친구', desc: '밝고 귀여운 목소리', tone: '높게', color: '#02c245', face: '#e2b183', voice: 'ko-KR-SunHiNeural', pitch: 140 },
];
export const AVATAR_BY_ID = Object.fromEntries(AVATARS.map((a) => [a.id, a]));

const INK = '#111111';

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
function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); }
function fill(ctx, color) { ctx.fillStyle = color; ctx.fill(); }
function stroke(ctx, color = INK, w = 5) { ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.stroke(); }
function fillStroke(ctx, color, border = INK, w = 5) { ctx.fillStyle = color; ctx.fill(); stroke(ctx, border, w); }

/** 눈 — mood·blink 반영. kind: 'dot' | 'screen' | 'owl' */
function eyes(ctx, cx, cy, gap, r, { mood, blink, color = INK, white = null }) {
  const closed = blink > 0.55;
  for (const dx of [-gap, gap]) {
    if (white) { circle(ctx, cx + dx, cy, r + 6); fill(ctx, white); stroke(ctx, INK, 4); }
    if (closed) {
      ctx.beginPath();
      ctx.moveTo(cx + dx - r, cy);
      ctx.quadraticCurveTo(cx + dx, cy + r * 0.55, cx + dx + r, cy);
      stroke(ctx, color, 5);
    } else if (mood === 'happy') {
      ctx.beginPath();
      ctx.moveTo(cx + dx - r, cy + r * 0.3);
      ctx.quadraticCurveTo(cx + dx, cy - r * 0.7, cx + dx + r, cy + r * 0.3);
      stroke(ctx, color, 5);
    } else {
      circle(ctx, cx + dx, cy, r);
      fill(ctx, color);
    }
  }
}

/** 입 — mouth 0..1 로 벌어짐 */
function mouthShape(ctx, cx, cy, mouth, { mood = 'explain', w = 30, color } = {}) {
  const open = Math.max(0, Math.min(1, mouth));
  if (mood === 'happy' && open < 0.15) {
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, cy - 4);
    ctx.quadraticCurveTo(cx, cy + 16, cx + w / 2, cy - 4);
    ctx.closePath();
    fill(ctx, color ?? '#e2605a');
    return;
  }
  const h = 4 + open * 20;
  ctx.beginPath();
  ctx.ellipse(cx, cy + h / 6, w / 2 * (0.75 + open * 0.25), h / 2, 0, 0, Math.PI * 2);
  fill(ctx, color ?? '#e2605a');
  stroke(ctx, INK, 3);
}

function teacher(ctx, s) {
  const { mood, mouth, blink, t } = s;
  const bob = Math.sin(t * 2) * 3;
  ctx.save();
  ctx.translate(0, bob);
  // 몸통 (보라 조끼)
  ctx.beginPath();
  ctx.moveTo(46, 258);
  ctx.quadraticCurveTo(40, 176, 76, 162);
  ctx.lineTo(124, 162);
  ctx.quadraticCurveTo(160, 176, 154, 258);
  ctx.closePath();
  fillStroke(ctx, '#7e65c1');
  // 셔츠 깃
  ctx.beginPath();
  ctx.moveTo(86, 162); ctx.lineTo(100, 196); ctx.lineTo(114, 162);
  ctx.closePath();
  fill(ctx, '#ffffff'); stroke(ctx, INK, 4);
  ctx.beginPath(); ctx.moveTo(100, 196); ctx.lineTo(100, 258); stroke(ctx, INK, 3);
  // 목
  rr(ctx, 88, 140, 24, 30, 6); fillStroke(ctx, '#ffd9c0');
  // 귀
  for (const dx of [-62, 62]) { circle(ctx, 100 + dx, 96, 11); fillStroke(ctx, '#ffd9c0'); }
  // 얼굴
  circle(ctx, 100, 92, 58); fillStroke(ctx, '#ffd9c0');
  // 머리 (단발 + 번)
  ctx.beginPath();
  ctx.arc(100, 88, 60, Math.PI * 1.02, Math.PI * 1.98);
  ctx.quadraticCurveTo(168, 96, 158, 120);
  ctx.quadraticCurveTo(150, 96, 100, 92);
  ctx.quadraticCurveTo(50, 96, 42, 120);
  ctx.quadraticCurveTo(32, 96, 40, 88);
  ctx.closePath();
  fillStroke(ctx, '#2c2a35');
  circle(ctx, 100, 22, 20); fillStroke(ctx, '#2c2a35');
  // 안경
  for (const dx of [-30, 30]) { rr(ctx, 100 + dx - 24, 74, 48, 38, 10); fillStroke(ctx, 'rgba(255,255,255,0.35)', INK, 4); }
  ctx.beginPath(); ctx.moveTo(94, 88); ctx.lineTo(106, 88); stroke(ctx, INK, 4);
  // 눈
  const eyebrowY = mood === 'question' ? [56, 62] : [58, 58];
  for (let i = 0; i < 2; i++) {
    ctx.beginPath();
    ctx.moveTo(100 + (i ? 18 : -42), eyebrowY[0]);
    ctx.lineTo(100 + (i ? 42 : -18), eyebrowY[1]);
    stroke(ctx, '#2c2a35', 5);
  }
  eyes(ctx, 100, 94, 30, 6, { mood, blink });
  // 볼
  if (mood === 'happy' || mood === 'encourage') {
    for (const dx of [-44, 44]) { circle(ctx, 100 + dx, 112, 8); fill(ctx, 'rgba(255,120,110,0.35)'); }
  }
  mouthShape(ctx, 100, 126, mouth, { mood, w: 28 });
  ctx.restore();
}

function robot(ctx, s) {
  const { mood, mouth, blink, t } = s;
  const hover = Math.sin(t * 2.2) * 5;
  ctx.save();
  ctx.translate(0, hover);
  // 안테나
  ctx.beginPath(); ctx.moveTo(100, 52); ctx.lineTo(100, 22); stroke(ctx, INK, 6);
  circle(ctx, 100, 16, 11); fillStroke(ctx, '#ffdc1a');
  // 머리
  rr(ctx, 24, 48, 152, 118, 22); fillStroke(ctx, '#d8f4ff');
  // 얼굴 화면
  rr(ctx, 40, 66, 120, 74, 14); fillStroke(ctx, '#1f2a33');
  // 눈 (화면)
  const blinkShrink = blink > 0.55 ? 0.18 : 1;
  for (const dx of [-28, 28]) {
    rr(ctx, 100 + dx - 15, 84 + (1 - blinkShrink) * 10, 30, 12 + 14 * blinkShrink, 6);
    fill(ctx, mood === 'question' ? '#ffdc1a' : '#5ee6ff');
  }
  // 입 (LED 바)
  const mh = 6 + mouth * 16;
  for (let i = 0; i < 3; i++) {
    rr(ctx, 78 + i * 16, 124, 10, mh * (0.7 + 0.3 * Math.sin(t * 12 + i)), 3);
    fill(ctx, '#5ee6ff');
  }
  // 몸통
  rr(ctx, 52, 166, 96, 74, 16); fillStroke(ctx, '#7e65c1');
  rr(ctx, 72, 186, 56, 26, 6); fillStroke(ctx, '#ffffff');
  circle(ctx, 100, 199, 7); fill(ctx, mood === 'encourage' ? '#02c245' : '#ff614a');
  // 팔
  for (const [x, y] of [[40, 184], [146, 184]]) { rr(ctx, x, y, 16, 52, 8); fillStroke(ctx, '#7e65c1'); }
  // 다리
  for (const x of [76, 108]) { rr(ctx, x, 240, 16, 20, 6); fillStroke(ctx, '#1f2a33'); }
  ctx.restore();
}

function owl(ctx, s) {
  const { mood, mouth, blink, t } = s;
  const bob = Math.sin(t * 1.8) * 3;
  ctx.save();
  ctx.translate(0, bob);
  // 날개
  for (const dx of [-64, 64]) {
    ctx.beginPath();
    ctx.ellipse(100 + dx, 190, 24, 46, dx > 0 ? 0.18 : -0.18, 0, Math.PI * 2);
    fillStroke(ctx, '#5f4b96');
  }
  // 몸
  ctx.beginPath();
  ctx.ellipse(100, 158, 66, 92, 0, 0, Math.PI * 2);
  fillStroke(ctx, '#7e65c1');
  ctx.beginPath();
  ctx.ellipse(100, 176, 40, 60, 0, 0, Math.PI * 2);
  fillStroke(ctx, '#f6e3b0', INK, 4);
  // 눈 (큰 눈)
  for (const dx of [-30, 30]) {
    circle(ctx, 100 + dx, 116, 30); fill(ctx, '#ffffff'); stroke(ctx, INK, 5);
  }
  if (blink > 0.55) {
    for (const dx of [-30, 30]) {
      ctx.beginPath(); ctx.moveTo(100 + dx - 26, 116); ctx.lineTo(100 + dx + 26, 116); stroke(ctx, '#7e65c1', 6);
    }
  } else {
    for (const dx of [-30, 30]) {
      circle(ctx, 100 + dx, 118, 13); fill(ctx, INK);
      circle(ctx, 100 + dx - 4, 113, 4); fill(ctx, '#ffffff');
    }
  }
  // 부리 (입 벌어짐)
  const open = 4 + mouth * 12;
  ctx.beginPath();
  ctx.moveTo(88, 148); ctx.lineTo(112, 148); ctx.lineTo(100, 160);
  ctx.closePath(); fillStroke(ctx, '#ffb02e', INK, 4);
  ctx.beginPath();
  ctx.moveTo(90, 152); ctx.lineTo(110, 152); ctx.lineTo(100, 152 + open + 6);
  ctx.closePath(); fillStroke(ctx, '#ffb02e', INK, 4);
  // 발
  for (const dx of [-26, 26]) {
    ctx.beginPath(); ctx.moveTo(100 + dx - 12, 248); ctx.lineTo(100 + dx + 12, 248); ctx.lineTo(100 + dx, 238);
    ctx.closePath(); fillStroke(ctx, '#ffb02e', INK, 4);
  }
  // 학사모
  ctx.beginPath(); ctx.moveTo(56, 62); ctx.lineTo(100, 40); ctx.lineTo(144, 62); ctx.lineTo(100, 84); ctx.closePath();
  fillStroke(ctx, '#1f2a33');
  rr(ctx, 84, 44, 32, 26, 2); fill(ctx, '#1f2a33');
  ctx.beginPath(); ctx.moveTo(138, 62); ctx.lineTo(146, 96); stroke(ctx, '#ffdc1a', 4);
  circle(ctx, 146, 98, 6); fill(ctx, '#ffdc1a');
  if (mood === 'question') {
    ctx.font = '900 40px "Pretendard Variable", Pretendard, sans-serif';
    ctx.fillStyle = '#ff614a'; ctx.fillText('?', 158, 70);
  }
  ctx.restore();
}

function bear(ctx, s) {
  const { mood, mouth, blink, t } = s;
  const bob = Math.sin(t * 2.4) * 3;
  ctx.save();
  ctx.translate(0, bob);
  // 몸
  ctx.beginPath();
  ctx.ellipse(100, 236, 62, 46, 0, 0, Math.PI * 2);
  fillStroke(ctx, '#c98a4b');
  // 귀
  for (const dx of [-52, 52]) { circle(ctx, 100 + dx, 44, 22); fillStroke(ctx, '#c98a4b'); circle(ctx, 100 + dx, 44, 10); fill(ctx, '#e2b183'); }
  // 얼굴
  ctx.beginPath(); ctx.ellipse(100, 114, 66, 62, 0, 0, Math.PI * 2); fillStroke(ctx, '#c98a4b');
  // 주둥이
  ctx.beginPath(); ctx.ellipse(100, 140, 36, 28, 0, 0, Math.PI * 2); fillStroke(ctx, '#f0d3ab');
  // 눈
  eyes(ctx, 100, 104, 30, 7, { mood, blink });
  // 눈썹
  const b = mood === 'question' ? [[-46, 78], [-14, 84], [14, 78], [46, 84]] : [[-46, 80], [-14, 80], [14, 80], [46, 80]];
  ctx.beginPath(); ctx.moveTo(100 + b[0][0], b[0][1]); ctx.lineTo(100 + b[1][0], b[1][1]); stroke(ctx, '#7a4a1e', 5);
  ctx.beginPath(); ctx.moveTo(100 + b[2][0], b[2][1]); ctx.lineTo(100 + b[3][0], b[3][1]); stroke(ctx, '#7a4a1e', 5);
  // 코
  ctx.beginPath(); ctx.ellipse(100, 130, 12, 9, 0, 0, Math.PI * 2); fillStroke(ctx, '#3b2412', INK, 3);
  // 입
  const mh = 4 + mouth * 16;
  ctx.beginPath(); ctx.ellipse(100, 152, 16, mh / 2, 0, 0, Math.PI * 2); fill(ctx, '#8b4a3f');
  // 볼
  if (mood === 'happy' || mood === 'encourage') {
    for (const dx of [-46, 46]) { circle(ctx, 100 + dx, 132, 9); fill(ctx, 'rgba(255,120,110,0.35)'); }
  }
  ctx.restore();
}

const DRAW = { teacher, robot, owl, bear };

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {{id:string,x:number,y:number,size:number,mood?:string,mouth?:number,blink?:number,t?:number}} o
 */
export function drawAvatar(ctx, o) {
  const { id = 'teacher', x = 0, y = 0, size = 200, mood = 'explain', mouth = 0, blink = 0, t = 0 } = o;
  const fn = DRAW[id] ?? DRAW.teacher;
  ctx.save();
  ctx.translate(x, y);
  const k = size / 260;
  ctx.scale(k, k);
  // 그림자 (바닥)
  ctx.beginPath(); ctx.ellipse(100, 258, 62, 10, 0, 0, Math.PI * 2); fill(ctx, 'rgba(17,17,17,0.10)');
  fn(ctx, { mood, mouth, blink, t });
  ctx.restore();
}

export function drawAvatarThumb(canvas, id) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const w = canvas.clientWidth || 96; const h = canvas.clientHeight || 96;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const size = h * 0.94;
  const aw = size * 200 / 260;
  drawAvatar(ctx, { id, x: (w - aw) / 2, y: h * 0.02, size, mood: 'happy', mouth: 0.25, blink: 0, t: 0.4 });
}
