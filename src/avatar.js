// 캐릭터 아바타 — public/avatars/*.webp 의 고품질 2D 일러스트를 원형 메달리온으로 그립니다.
// 말할 때는 음성 크기(RMS)에 맞춰 바운스·고개 기울임·입 강조 빛·음파 링·표정 배지가 부드럽게 움직입니다.
// (외부 CDN 없음 — 그림은 앱과 함께 배포되는 파일입니다)
const BASE = import.meta.env.BASE_URL || './';

export const AVATARS = [
  {
    id: 'teacher', name: '별무리 선생님', desc: '차분하고 다정한 목소리', tone: '보통', color: '#0abbee',
    geminiVoice: 'Kore', edgeVoice: 'ko-KR-SunHiNeural', edgeRate: '-2%', pitch: 0,
    mouth: { x: 0.475, y: 0.395 }, img: `${BASE}avatars/teacher.webp`,
  },
  {
    id: 'robot', name: '로봇 튜터', desc: '또박또박 설명하는 목소리', tone: '낮게', color: '#7e65c1',
    geminiVoice: 'Puck', edgeVoice: 'ko-KR-InJoonNeural', edgeRate: '+3%', pitch: -90,
    mouth: { x: 0.49, y: 0.47 }, img: `${BASE}avatars/robot.webp`,
  },
  {
    id: 'owl', name: '부엉이 박사', desc: '지혜로운 낮은 목소리', tone: '낮게', color: '#ffdc1a',
    geminiVoice: 'Charon', edgeVoice: 'ko-KR-HyunsuMultilingualNeural', edgeRate: '-4%', pitch: -140,
    mouth: { x: 0.475, y: 0.44 }, img: `${BASE}avatars/owl.webp`,
  },
  {
    id: 'bear', name: '곰돌이 친구', desc: '밝고 귀여운 목소리', tone: '높게', color: '#02c245',
    geminiVoice: 'Aoede', edgeVoice: 'ko-KR-JiMinNeural', edgeRate: '+5%', pitch: 120,
    mouth: { x: 0.5, y: 0.435 }, img: `${BASE}avatars/bear.webp`,
  },
];
export const AVATAR_BY_ID = Object.fromEntries(AVATARS.map((a) => [a.id, a]));

export const MOOD_LABEL = { happy: '환하게', explain: '설명', question: '질문', encourage: '격려' };
export const MOOD_KEY = {
  happy: { bg: '#0abbee', ink: '#111111' },
  explain: { bg: '#7e65c1', ink: '#ffffff' },
  question: { bg: '#ffdc1a', ink: '#111111' },
  encourage: { bg: '#02c245', ink: '#111111' },
};

const INK = '#111111';
const images = new Map();

/** 그림을 미리 불러 둡니다. (다 불러오면 resolve — 실패한 캐릭터는 도형 없이 이름만 표시) */
export function loadAvatarImages() {
  return Promise.all(AVATARS.map((a) => new Promise((resolve) => {
    if (images.has(a.id)) return resolve(true);
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => { images.set(a.id, im); resolve(true); };
    im.onerror = () => resolve(false);
    im.src = a.img;
  })));
}

export const avatarImage = (id) => images.get(id) ?? null;

function circle(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); }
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

/**
 * 캐릭터를 원형 프레임에 그립니다. size 는 지름(px), x·y 는 프레임 왼쪽 위.
 * mouth(0~1) 는 지금 음성 크기 — 바운스·입 강조·음파가 함께 움직입니다.
 */
export function drawAvatar(ctx, o) {
  const { id = 'teacher', x = 0, y = 0, size = 200, mood = 'explain', mouth = 0, t = 0 } = o;
  const av = AVATAR_BY_ID[id] ?? AVATARS[0];
  const lvl = Math.max(0, Math.min(1, mouth ?? 0));
  // 녹화 시작 직전에는 경과 시간이 음수일 수 있다 — 애니메이션 값이 음수 반지름을 만들지 않게 0 부터
  const tt = Math.max(0, Number(t) || 0);
  const loop = (v) => ((v % 1) + 1) % 1;
  const r = size / 2;
  const cx = x + r;
  const cy = y + r;
  const scale = size / 300;

  const bounce = lvl * 7 * scale + Math.sin(tt * 1.7) * 1.6 * scale;
  const tilt = Math.sin(tt * 0.85) * 0.016 + Math.sin(tt * 3.4) * 0.028 * lvl;
  const ringW = Math.max(4, size * 0.045);
  const moodColor = MOOD_KEY[mood]?.bg ?? '#0abbee';

  // 바닥 그림자
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy + r * 1.02, r * 0.72, r * 0.1, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(17,17,17,0.14)';
  ctx.fill();
  ctx.restore();

  // 말할 때 퍼져 나가는 음파 링 (바깥 → 안쪽으로 옅게)
  if (lvl > 0.04) {
    for (let i = 0; i < 3; i++) {
      const p = loop(tt * 0.85 + i / 3);
      const rr2 = r + ringW + p * r * 0.42;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, rr2, 0, Math.PI * 2);
      ctx.strokeStyle = moodColor;
      ctx.globalAlpha = (1 - p) * 0.5 * lvl;
      ctx.lineWidth = Math.max(2, size * 0.022) * (1 - p * 0.5);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 프레임(표정 색 링) + 그림자
  ctx.save();
  circle(ctx, cx + size * 0.012, cy + size * 0.012, r + ringW);
  ctx.fillStyle = 'rgba(17,17,17,0.18)';
  ctx.fill();
  circle(ctx, cx, cy, r + ringW);
  ctx.fillStyle = moodColor;
  ctx.fill();
  ctx.lineWidth = Math.max(2, size * 0.011);
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.restore();

  // 그림
  const im = images.get(av.id);
  ctx.save();
  circle(ctx, cx, cy, r);
  ctx.clip();
  if (im) {
    ctx.translate(cx, cy + bounce);
    ctx.rotate(tilt);
    const s = (size * 2) / Math.max(1, Math.min(im.width, im.height));
    ctx.drawImage(im, -im.width * s / 2, -im.height * s / 2, im.width * s, im.height * s);
  } else {
    ctx.fillStyle = '#f1efe4';
    ctx.fillRect(cx - r, cy - r, size, size);
    ctx.fillStyle = INK;
    ctx.font = `900 ${Math.round(size * 0.3)}px Pretendard, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(av.name.slice(0, 1), cx, cy + bounce);
  }
  ctx.restore();

  // 원 안쪽 얇은 테두리 (그림을 원에 붙여 준다)
  ctx.save();
  circle(ctx, cx, cy, r - 1);
  ctx.strokeStyle = 'rgba(17,17,17,0.35)';
  ctx.lineWidth = Math.max(1, size * 0.008);
  ctx.stroke();
  ctx.restore();

  // 입 강조 — 말할 때 입 주변에 따뜻한 빛과 짧은 파형
  if (lvl > 0.03) {
    const mx = cx + (av.mouth.x - 0.5) * size * 0.92 + Math.sin(tilt) * -size * 0.3;
    const my = cy + (av.mouth.y - 0.5) * size * 0.92 + bounce;
    ctx.save();
    const g = ctx.createRadialGradient(mx, my, 0, mx, my, size * 0.2);
    g.addColorStop(0, `rgba(255,246,196,${0.55 * lvl})`);
    g.addColorStop(0.55, `rgba(255,220,120,${0.22 * lvl})`);
    g.addColorStop(1, 'rgba(255,220,120,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(mx, my, size * 0.2, 0, Math.PI * 2);
    ctx.fill();
    // 입 앞 짧은 음파 (오른쪽으로 퍼짐)
    ctx.strokeStyle = INK;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const p = loop(tt * 2.4 + i * 0.33);
      ctx.globalAlpha = (1 - p) * 0.65 * lvl;
      ctx.lineWidth = Math.max(1.5, size * 0.012) * (1 - p * 0.6);
      ctx.beginPath();
      ctx.arc(mx + size * 0.06, my, size * (0.05 + p * 0.12), -0.6, 0.6);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 표정 배지 — 작은 화면에서는 생략
  if (size >= 150) {
    const label = MOOD_LABEL[mood] ?? '설명';
    const mc = MOOD_KEY[mood] ?? MOOD_KEY.explain;
    ctx.save();
    ctx.font = `900 ${Math.round(size * 0.062)}px "Pretendard Variable", Pretendard, sans-serif`;
    const bw = ctx.measureText(label).width + size * 0.1;
    const bh = size * 0.105;
    const bx = cx - bw / 2;
    const by = cy + r * 0.74;
    rr(ctx, bx + 3, by + 3, bw, bh, bh / 2);
    ctx.fillStyle = 'rgba(17,17,17,0.35)';
    ctx.fill();
    rr(ctx, bx, by, bw, bh, bh / 2);
    ctx.fillStyle = mc.bg;
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, size * 0.008);
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.fillStyle = mc.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, by + bh / 2 + 1);
    ctx.restore();
  }
}

/** 캐릭터 선택 카드의 둥근 미리보기 */
export function drawAvatarThumb(canvas, id) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const w = canvas.clientWidth || 88;
  const h = canvas.clientHeight || 88;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const size = Math.min(w, h) * 0.98;
  drawAvatar(ctx, { id, x: (w - size) / 2, y: (h - size) / 2, size, mood: 'happy', mouth: 0.18, t: 0.4 });
}
