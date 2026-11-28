// 장면 데이터 — 만들기·정규화·간이 구성(로그인 없이 체험)·샘플 자료
export const DURATIONS = [
  { min: 1, label: '1분', desc: '짧게 소개' },
  { min: 3, label: '3분', desc: '한 차시 핵심' },
  { min: 5, label: '5분', desc: '자세히 설명' },
];

export const STYLES = [
  { id: 'friendly', label: '친근하게 (추천)' },
  { id: 'concise', label: '간결하게' },
  { id: 'story', label: '이야기처럼' },
  { id: 'exam', label: '시험 대비 요점' },
];

export const LAYOUT_OPTIONS = [
  { id: 'title', label: '표지' },
  { id: 'bullets', label: '핵심 포인트' },
  { id: 'compare', label: '비교' },
  { id: 'steps', label: '단계' },
  { id: 'quiz', label: '퀴즈' },
  { id: 'summary', label: '요약' },
];

export const MOOD_OPTIONS = [
  { id: 'happy', label: '밝게' },
  { id: 'explain', label: '차분히 설명' },
  { id: 'question', label: '질문하며' },
  { id: 'encourage', label: '격려하며' },
];

export const DIAGRAM_OPTIONS = [
  { id: 'flow', label: '단계 흐름도' },
  { id: 'compare', label: '비교표' },
  { id: 'quiz', label: '퀴즈 카드' },
  { id: 'callout', label: '한 문장 강조' },
  { id: 'cards', label: '핵심 카드' },
];
const DIAGRAM_TYPES = DIAGRAM_OPTIONS.map((d) => d.id);
const LIM = { label: 40, value: 60, note: 70, points: 50 };
const txt = (v, n) => String(typeof v === 'string' ? v : (v ?? '')).replace(/\s+/g, ' ').trim().slice(0, n);

/** 도해 데이터를 화면이 그릴 수 있는 모양으로 다듬는다 */
export function cleanDiagram(d) {
  if (!d || typeof d !== 'object') return null;
  const type = DIAGRAM_TYPES.includes(d.type) ? d.type : null;
  if (!type) return null;
  const items = (Array.isArray(d.items) ? d.items : [])
    .slice(0, 4)
    .map((it) => {
      if (typeof it === 'string') return { label: txt(it, LIM.label) };
      if (!it || typeof it !== 'object') return null;
      const points = Array.isArray(it.points) ? it.points.map((p) => txt(p, LIM.points)).filter(Boolean).slice(0, 3) : [];
      return {
        label: txt(it.label, LIM.label),
        value: txt(it.value, LIM.value),
        note: txt(it.note, LIM.note),
        ...(points.length ? { points } : {}),
      };
    })
    .filter((it) => it && (it.label || it.value));
  const options = (Array.isArray(d.options) ? d.options : []).map((o) => txt(o, LIM.value)).filter(Boolean).slice(0, 3);
  const out = {
    type,
    title: txt(d.title, 40),
    highlight: txt(d.highlight, 90),
    question: txt(d.question, 90),
    options,
    answer: txt(d.answer, 8),
    explanation: txt(d.explanation, 120),
    items,
  };
  if (!items.length && !out.highlight && !out.question) return null;
  return out;
}

let seq = 0;
export const newId = () => `s${Date.now().toString(36)}${(seq++).toString(36)}`;

export function newScene(p = {}) {
  return {
    id: p.id || newId(),
    title: p.title || '새 장면',
    badge: p.badge || '수업',
    layout: LAYOUT_OPTIONS.some((l) => l.id === p.layout) ? p.layout : 'bullets',
    keyPoints: Array.isArray(p.keyPoints) ? p.keyPoints.map(String) : [],
    visualNote: p.visualNote || '',
    narration: p.narration || '',
    avatarMood: MOOD_OPTIONS.some((m) => m.id === p.avatarMood) ? p.avatarMood : 'explain',
    durationSec: Math.min(40, Math.max(5, Number(p.durationSec) || 12)),
    diagram: cleanDiagram(p.diagram),
    image: typeof p.image === 'string' && p.image.startsWith('data:image/') ? p.image : '',
  };
}

export const charsOf = (s) => String(s ?? '').replace(/\s/g, '').length;
/** 한국어 1초에 약 4.6자로 읽는 것으로 본 길이(초) */
export const estSec = (text) => Math.max(6, Math.min(40, Math.round(charsOf(text) / 4.6)));

export function totalSec(scenes) { return scenes.reduce((n, s) => n + (Number(s.durationSec) || 0), 0); }

export function sentences(text) {
  return String(text ?? '').replace(/\r/g, '').replace(/[ \t]+/g, ' ')
    .split(/(?<=[.!?。！？])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

const short = (s, n = 30) => {
  const t = String(s ?? '').replace(/[.!?。！？]+$/, '').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
/** 장면 제목용 — 말줄임표 없이 낱말 경계에서 자른다 */
const headline = (s, n = 26) => {
  const t = String(s ?? '').replace(/[.!?。！？]+$/, '').trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n);
  const sp = cut.lastIndexOf(' ');
  return (sp > n * 0.45 ? cut.slice(0, sp) : cut).trim();
};

/** 문장 묶음에서 핵심 요점 후보 뽑기 */
function pointsFrom(group, n = 3) {
  const out = [];
  for (const s of group) {
    for (const part of s.split(/\s*[,·、]\s*|\s+(?:그리고|또한|그러나|하지만)\s+/)) {
      const t = short(part.trim(), 30);
      if (t.length >= 4 && !out.includes(t)) out.push(t);
      if (out.length >= n) return out;
    }
  }
  return out;
}

function groupSentences(list, n) {
  const groups = Array.from({ length: n }, () => []);
  const weights = list.map((s) => charsOf(s) + 12);
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let acc = 0; let gi = 0;
  const target = total / n;
  list.forEach((s, i) => {
    groups[gi].push(s);
    acc += weights[i];
    if (acc >= target * (gi + 1) && gi < n - 1) gi++;
  });
  return groups.filter((g) => g.length);
}

const BRIDGE = {
  friendly: ['자, 그럼 살펴볼까요?', '이번엔 이 부분이에요.', '여기서 중요한 점이 있어요.', '함께 생각해 봐요.'],
  concise: ['다음입니다.', '핵심만 말하면요.', '이어서 보겠습니다.', '정리하면요.'],
  story: ['그런데 여기서 궁금한 게 생기죠.', '이야기는 이렇게 이어집니다.', '잠깐, 뭔가 이상하지 않나요?', '그다음에 벌어진 일은요.'],
  exam: ['시험에 나오는 부분입니다.', '정의를 다시 짚습니다.', '비교해서 기억하세요.', '주의할 점입니다.'],
};

/**
 * 로그인 없이 쓰는 간이 구성 — 자료의 문장을 그대로 살려 장면을 나눕니다.
 * (AI 구성이 아니라 규칙 기반임을 화면에 표시합니다.)
 */
export function buildLocalScenes({ title, subject, grade, durationMin = 3, style = 'friendly', sourceText }) {
  const body = sentences(sourceText);
  const targetCount = durationMin <= 1 ? 5 : durationMin <= 3 ? 7 : 10;
  const meta = { title: title || '수업 영상', subject: subject || '수업', grade: grade || '' };
  const groups = groupSentences(body, Math.max(1, targetCount - 2));
  const bridge = BRIDGE[style] ?? BRIDGE.friendly;
  const scenes = [];

  // 표지
  const intro = body[0] ? short(body[0], 90) : '';
  scenes.push(newScene({
    title: meta.title, badge: '오늘의 수업', layout: 'title',
    keyPoints: [],
    visualNote: '수업 표지',
    narration: `안녕하세요. 오늘은 ${meta.title}을 함께 공부해요. ${intro}`.trim(),
    avatarMood: 'happy', durationSec: 12,
  }));

  groups.forEach((g, i) => {
    const joined = g.join(' ');
    const hasContrast = /반면|달리|비해|차이|반대로/.test(joined) && g.length >= 2;
    const hasSteps = /먼저|다음|그다음|마지막|단계|과정|순서/.test(joined);
    const hasQuiz = /\?$|까요\?/.test(g[g.length - 1] ?? '');
    let layout = 'bullets';
    if (hasSteps) layout = 'steps';
    else if (hasQuiz && i === groups.length - 1) layout = 'quiz';
    else if (hasContrast) layout = 'compare';

    // 첫 문장은 장면 제목으로 쓰므로 요점에서는 뺀다
    const rest = g.length > 1 ? g.slice(1) : g;
    let keyPoints = pointsFrom(rest, layout === 'steps' ? 4 : 3);
    if (layout === 'compare') {
      const idx = joined.search(/반면|달리|비해|차이|반대로/);
      const left = joined.slice(0, idx).trim();
      const right = joined.slice(idx).trim();
      keyPoints = [
        `${short(left.split(/[.!?。]/)[0], 16)}: ${pointsFrom(sentences(left), 2).join(', ')}`,
        `${short(right.split(/[.!?。]/)[0], 16)}: ${pointsFrom(sentences(right), 2).join(', ')}`,
      ];
    }
    if (layout === 'quiz') {
      const q = g.find((s) => /\?/.test(s)) ?? `${short(g[0], 28)}일까요?`;
      keyPoints = [q, '맞습니다', '아닙니다', '다시 생각해 봐요'];
    }
    const diagram = layout === 'steps'
      ? { type: 'flow', title: '단계별로 보기', items: keyPoints.slice(0, 4).map((p) => ({ label: p })) }
      : layout === 'compare'
        ? (() => {
          const idx = joined.search(/반면|달리|비해|차이|반대로/);
          const left = idx > 0 ? joined.slice(0, idx) : keyPoints[0] ?? '';
          const right = idx > 0 ? joined.slice(idx) : keyPoints[1] ?? '';
          const ls = sentences(left);
          const rs = sentences(right);
          return {
            type: 'compare',
            items: [
              { label: short(ls[0] ?? '왼쪽', 20), value: '', note: '', points: pointsFrom(ls, 2) },
              { label: short(rs[0] ?? '오른쪽', 20), value: '', note: '', points: pointsFrom(rs, 2) },
            ],
          };
        })()
        : layout === 'quiz'
          ? { type: 'quiz', question: keyPoints[0], options: keyPoints.slice(1, 4), answer: 'A', explanation: pointsFrom(g.slice(-2), 2).join(' · ') }
          : { type: 'cards', items: keyPoints.slice(0, 3).map((p) => ({ label: p })) };
    const lead = i === 0 ? '' : `${bridge[i % bridge.length]} `;
    const narration = `${lead}${g.join(' ')}`.slice(0, 480);
    scenes.push(newScene({
      title: headline(g[0], 26) || `${i + 1}번째 이야기`,
      badge: layout === 'steps' ? '단계' : layout === 'compare' ? '비교' : layout === 'quiz' ? '확인' : '핵심',
      layout,
      keyPoints: keyPoints.length ? keyPoints : [short(g[0], 28)],
      visualNote: '자료 내용 도해',
      narration,
      avatarMood: layout === 'quiz' ? 'question' : i % 3 === 1 ? 'happy' : 'explain',
      durationSec: estSec(narration),
      diagram,
    }));
  });

  // 요약
  const takeaways = scenes.slice(1).map((s) => short(s.title, 26)).filter(Boolean).slice(0, 3);
  scenes.push(newScene({
    title: '오늘의 정리', badge: '요약', layout: 'summary',
    keyPoints: takeaways.length ? takeaways : [short(meta.title, 26)],
    visualNote: '체크 표시',
    narration: `오늘은 ${meta.title}에 대해 공부했습니다. ${takeaways.join(', ')}를 기억해 두세요. 다음 시간에 또 만나요.`,
    avatarMood: 'encourage', durationSec: 12,
    diagram: { type: 'callout', highlight: takeaways[0] || meta.title, items: takeaways.slice(1, 3).map((t) => ({ label: t })) },
  }));

  return fitToDuration(scenes, durationMin);
}

/** 전체 길이를 목표(분)에 맞춘다 */
export function fitToDuration(scenes, durationMin) {
  const target = Math.max(30, Math.round(durationMin * 60));
  const sum = totalSec(scenes);
  if (!sum) return scenes;
  if (Math.abs(sum - target) / target <= 0.12) return scenes;
  const k = target / sum;
  for (const s of scenes) s.durationSec = Math.max(5, Math.min(40, Math.round(s.durationSec * k)));
  return scenes;
}

/** 예시 자료 — '샘플로 둘러보기' 에 쓴다 */
export const SAMPLE = {
  meta: { title: '광합성의 원리', subject: '과학', grade: '중학교 2학년', durationMin: 3, style: 'friendly', avatar: 'teacher' },
  text: [
    '광합성은 식물이 빛 에너지를 이용해 스스로 양분을 만드는 과정입니다.',
    '식물은 잎의 엽록체에서 빛을 흡수하고, 뿌리로 물을, 잎의 기공으로 이산화탄소를 받아들입니다.',
    '이렇게 모인 빛, 물, 이산화탄소가 만나 포도당과 산소가 만들어집니다. 우리가 숨 쉬는 산소도 이때 나옵니다.',
    '광합성은 낮에 활발하게 일어나고, 밤에는 호흡만 합니다. 광합성과 호흡은 서로 반대가 아니라 함께 일하는 과정입니다.',
    '광합성이 잘 일어나려면 햇빛이 충분해야 하고, 물과 이산화탄소도 끊이지 않아야 합니다.',
    '그래서 식물을 기를 때는 밝은 곳에 두고 물을 꾸준히 주는 것이 중요합니다.',
    '그럼 확인해 볼까요? 광합성에 꼭 필요한 기체는 무엇일까요?',
    '정답은 이산화탄소입니다. 산소는 광합성의 결과로 나오는 기체예요.',
    '오늘 배운 광합성의 재료와 결과, 그리고 낮과 밤의 차이를 꼭 기억해 두세요.',
  ].join(' '),
};
