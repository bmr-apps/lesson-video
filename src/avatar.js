// 강사 아바타 — public/avatars/*.webp 의 모던 인물 초상(배경 투명)을 그립니다.
// 둥근 스티커·원형 테두리 없이, 스튜디오 배경 위에 강사가 자연스럽게 서 있는 형태입니다.
// 말할 때는 음성 크기(RMS)에 맞춰 숨쉬기·고개 끄덕임·강조 링·이름표 음파가 부드럽게 움직입니다.
// (외부 CDN 없음 — 그림은 앱과 함께 배포되는 파일입니다)
const BASE = import.meta.env.BASE_URL || './';

export const AVATARS = [
  {
    id: 'teacher', name: '다정한 선생님', field: '국어·인문', desc: '차분하고 다정한 여선생님 목소리', tone: '보통', color: '#0abbee',
    geminiVoice: 'Kore', edgeVoice: 'ko-KR-SunHiNeural', edgeRate: '-2%', pitch: 0,
    direction: 'Warm, gentle Korean female teacher in her thirties talking to a high-school class. Friendly and encouraging, a smile in the voice, natural pauses, never a textbook monotone.',
    img: `${BASE}avatars/teacher.webp`, head: { x: 0.50, y: 0.30 }, headW: 0.34,
  },
  {
    id: 'mentor', name: '멘토 선생님', field: '과학·공학', desc: '차분하고 믿음직한 남선생님 목소리', tone: '낮게', color: '#7e65c1',
    geminiVoice: 'Charon', edgeVoice: 'ko-KR-InJoonNeural', edgeRate: '+2%', pitch: -80,
    direction: 'Confident, clear Korean male science teacher in his thirties. Smart and friendly, measured pace, crisp consonants, explains step by step like talking to a curious student.',
    img: `${BASE}avatars/mentor.webp`, head: { x: 0.50, y: 0.27 }, headW: 0.32,
  },
  {
    id: 'tutor', name: '청년 튜터', field: '전 과목', desc: '밝고 에너지 넘치는 청년 목소리', tone: '높게', color: '#02c245',
    geminiVoice: 'Puck', edgeVoice: 'ko-KR-HyunsuMultilingualNeural', edgeRate: '+5%', pitch: 90,
    direction: 'Bright, energetic Korean male tutor in his twenties. Upbeat and playful, quick warm laugh in the voice, lively rising intonation, like a friendly older brother explaining.',
    img: `${BASE}avatars/tutor.webp`, head: { x: 0.50, y: 0.27 }, headW: 0.32,
  },
  {
    id: 'prof', name: '시니어 멘토', field: '인문·진로', desc: '차분하고 신뢰감 있는 시니어 목소리', tone: '보통', color: '#ff614a',
    geminiVoice: 'Autonoe', edgeVoice: 'ko-KR-SeoHyeonNeural', edgeRate: '-4%', pitch: -60,
    direction: 'Calm, seasoned Korean female professor in her sixties. Warm authority and unhurried pacing, thoughtful pauses, speaks from long experience.',
    img: `${BASE}avatars/prof.webp`, head: { x: 0.50, y: 0.28 }, headW: 0.33,
  },
];
export const AVATAR_BY_ID = Object.fromEntries(AVATARS.map((a) => [a.id, a]));
/** 예전에 저장한 프로젝트의 동물·로봇 아바타 → 지금 인물 아바타 */
const LEGACY = { robot: 'mentor', owl: 'prof', bear: 'tutor' };
export const avatarOf = (id) => AVATAR_BY_ID[id] ?? AVATAR_BY_ID[LEGACY[id]] ?? AVATARS[0];

export const MOOD_LABEL = { happy: '환하게', explain: '설명', question: '질문', encourage: '격려' };
export const MOOD_KEY = {
  happy: { bg: '#0abbee', ink: '#111111' },
  explain: { bg: '#7e65c1', ink: '#ffffff' },
  question: { bg: '#ffdc1a', ink: '#111111' },
  encourage: { bg: '#02c245', ink: '#111111' },
};

const INK = '#111111';
const FONT = '"Pretendard Variable", Pretendard, -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
const images = new Map();

/** 그림을 미리 불러 둡니다. (다 불러오면 resolve — 실패한 강사는 이름만 표시) */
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

export const avatarImage = (id) => images.get(avatarOf(id).id) ?? null;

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

/** 초상+그림자를 한 번만 그려 두는 캐시 (프레임마다 shadowBlur 를 쓰지 않는다) */
const portraitCache = new Map();
function portraitLayer(av, im, w, h, fit) {
  const key = `${av.id}|${Math.round(w)}|${Math.round(h)}|${fit}`;
  const hit = portraitCache.get(key);
  if (hit) return hit;
  const s = Math.max(w / im.naturalWidth, h / im.naturalHeight) * Math.max(0.6, Math.min(1, fit));
  const dw = im.naturalWidth * s;
  const dh = im.naturalHeight * s;
  const PAD = 44;
  const c = document.createElement('canvas');
  c.width = Math.ceil(dw + PAD * 2);
  c.height = Math.ceil(dh + PAD * 2);
  const g = c.getContext('2d');
  g.shadowColor = 'rgba(17,17,17,0.22)';
  g.shadowBlur = 26;
  g.shadowOffsetY = 10;
  g.globalAlpha = 0.9;
  g.drawImage(im, PAD, PAD, dw, dh);
  g.shadowColor = 'transparent';
  g.globalAlpha = 1;
  g.drawImage(im, PAD, PAD, dw, dh);
  const layer = { canvas: c, dw, dh, PAD };
  portraitCache.set(key, layer);
  return layer;
}

/**
 * 강사를 스튜디오 배경 박스 안에 그립니다. (프레임 없음 — 초상만)
 * @param {{id:string,x:number,y:number,w:number,h:number,mood?:string,mouth?:number,t?:number,plate?:boolean}} o
 * @returns {{head:{x:number,y:number,r:number}, dw:number, dh:number}} 그린 위치 정보
 */
export function drawPresenter(ctx, o) {
  const { id = 'teacher', x = 0, y = 0, w = 320, h = 480, mood = 'explain', mouth = 0, t = 0, plate = true, fit = 1 } = o;
  const av = avatarOf(id);
  const lvl = Math.max(0, Math.min(1, Number(mouth) || 0));
  const tt = Math.max(0, Number(t) || 0);
  const moodColor = MOOD_KEY[mood]?.bg ?? '#0abbee';
  const im = images.get(av.id);

  // 초상을 박스에 꽉 채운다 (아래 기준 — 발밑이 바닥에 닿게)
  const iw = im?.naturalWidth || 900;
  const ih = im?.naturalHeight || 1300;
  const s = Math.max(w / iw, h / ih) * Math.max(0.6, Math.min(1, fit));
  const dw = iw * s;
  const dh = ih * s;
  const dx = x + (w - dw) / 2;
  const dy = y + h - dh;
  const layer = im ? portraitLayer(av, im, w, h, fit) : null;

  // 머리 위치(그림 좌표 → 캔버스 좌표)
  const head = { x: dx + av.head.x * dw, y: dy + av.head.y * dh, r: av.headW * dw * 0.75 };

  // 머리 뒤 스포트라이트 — 스튜디오 조명 느낌
  ctx.save();
  const spot = ctx.createRadialGradient(head.x, head.y, head.r * 0.2, head.x, head.y, head.r * 3.4);
  spot.addColorStop(0, 'rgba(255,255,255,0.55)');
  spot.addColorStop(0.45, 'rgba(255,255,255,0.18)');
  spot.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = spot;
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  // 말할 때 퍼지는 강조 링 (테두리가 아니라 머리 뒤 빛의 고리)
  if (lvl > 0.05) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    for (let i = 0; i < 3; i++) {
      const p = ((tt * 0.5 + i / 3) % 1);
      ctx.beginPath();
      ctx.arc(head.x, head.y, head.r * (1.05 + p * 0.9), 0, Math.PI * 2);
      ctx.strokeStyle = moodColor;
      ctx.globalAlpha = (1 - p) * 0.30 * lvl;
      ctx.lineWidth = Math.max(2, head.r * 0.09) * (1 - p * 0.45);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 표정 색 — 발밑 아주 옅은 빛
  ctx.save();
  const floor = ctx.createLinearGradient(0, y + h * 0.72, 0, y + h);
  floor.addColorStop(0, 'rgba(255,255,255,0)');
  floor.addColorStop(1, `${moodColor}22`);
  ctx.fillStyle = floor;
  ctx.fillRect(x, y + h * 0.72, w, h * 0.28);
  ctx.restore();

  // 숨쉬기·끄덕임 — 아래 가운데를 축으로 아주 작게
  const breathe = Math.sin(tt * 1.05) * 0.006 + lvl * 0.004;
  const nod = Math.sin(tt * 1.15) * 0.008 + Math.sin(tt * 4.4) * 0.018 * lvl;
  const sway = Math.sin(tt * 0.62) * 0.9;
  const ax = a_x(x, w) + sway;
  const ay = y + h;

  ctx.save();
  ctx.translate(ax, ay);
  ctx.rotate(nod);
  ctx.scale(1 + breathe * 0.6, 1 + breathe);
  ctx.translate(-ax, -ay);

  if (im && layer) {
    ctx.drawImage(layer.canvas, dx - layer.PAD, dy - layer.PAD);
  } else {
    ctx.fillStyle = '#e9e3d2';
    rr(ctx, x + 8, y + 8, w - 16, h - 8, 18); ctx.fill();
    ctx.fillStyle = INK;
    ctx.font = `900 ${Math.round(Math.min(w, h) * 0.32)}px ${FONT}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(av.name.slice(0, 1), x + w / 2, y + h * 0.45);
  }
  ctx.restore();

  // 이름표 + 말하는 중 음파 (프레임이 아니라 스튜디오 명패)
  if (plate && h >= 240) {
    const label = `${av.name}`;
    ctx.save();
    ctx.font = `900 ${Math.round(Math.min(18, h * 0.036)) + 2}px ${FONT}`;
    const tw = ctx.measureText(label).width;
    const barW = 16;
    const bh = 34;
    const bw = tw + 46 + barW;
    const bx = x + (w - bw) / 2;
    const by = y + h - bh - 12;
    ctx.fillStyle = 'rgba(17,17,17,0.82)';
    rr(ctx, bx, by, bw, bh, bh / 2); ctx.fill();
    // 음파 3가닥
    const baseY = by + bh / 2;
    for (let i = 0; i < 3; i++) {
      const amp = (0.18 + 0.82 * lvl) * (0.55 + 0.45 * Math.abs(Math.sin(tt * 3.1 + i * 1.7)));
      const hh = 4 + amp * 14;
      ctx.fillStyle = i === 1 ? moodColor : 'rgba(255,255,255,0.85)';
      rr(ctx, bx + 12 + i * 5, baseY - hh / 2, 3, hh, 1.5); ctx.fill();
    }
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 34, baseY + 1);
    ctx.restore();
  }

  return { head, dw, dh };
}

const a_x = (x, w) => x + w / 2;

/** 아바타 선택 카드의 미리보기 (투명 배경 위 초상) */
export function drawAvatarThumb(canvas, id) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  const w = canvas.clientWidth || 88;
  const h = canvas.clientHeight || 88;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  drawPresenter(ctx, { id, x: 0, y: 0, w, h, mood: 'happy', mouth: 0.2, t: 0.4, plate: false });
}
