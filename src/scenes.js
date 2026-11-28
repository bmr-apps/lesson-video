// 장면 데이터 — 만들기·정규화·간이 구성(로그인 없이 체험)·샘플 자료
import { splitSentences } from './text.js';
/** 장면 하나의 길이 범위(초) — 편집기·서버 함수와 같은 값 */
export const SCENE_MIN_SEC = 4;
export const SCENE_MAX_SEC = 60;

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
    durationSec: Math.min(SCENE_MAX_SEC, Math.max(SCENE_MIN_SEC, Number(p.durationSec) || 12)),
    diagram: cleanDiagram(p.diagram),
    image: typeof p.image === 'string' && p.image.startsWith('data:image/') ? p.image : '',
  };
}

export const charsOf = (s) => String(s ?? '').replace(/\s/g, '').length;
/** 한국어 1초에 약 4.6자로 읽는 것으로 본 길이(초) */
export const estSec = (text) => Math.max(SCENE_MIN_SEC, Math.min(SCENE_MAX_SEC, Math.round(charsOf(text) / 4.6)));

export function totalSec(scenes) { return scenes.reduce((n, s) => n + (Number(s.durationSec) || 0), 0); }

export function sentences(text) {
  return splitSentences(text);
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
  friendly: ['자, 그럼 여기서 한 걸음 더 들어가 볼까요?', '그런데 잠깐, 여기서 진짜 중요한 게 뭐냐면요—', '혹시 이런 생각 해 본 적 있나요?', '바로 이 지점이에요.'],
  concise: ['다음으로 넘어가죠.', '핵심만 말하면요—', '여기서 하나만 더 짚고 갈게요.', '정리하면 이거예요.'],
  story: ['그런데 여기서 궁금한 게 생기죠.', '이야기는 이렇게 이어집니다.', '잠깐, 뭔가 이상하지 않나요?', '그다음에 벌어진 일은요—'],
  exam: ['시험에 나오는 부분이에요.', '정의를 다시 짚어 볼게요.', '헷갈리기 쉬운 지점이에요.', '여기서 주의할 점!'],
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
  const first = body[0] ?? '';
  const intro = !first ? '' : (charsOf(first) > 90 ? `${short(first, 88)}…` : first);
  scenes.push(newScene({
    title: meta.title, badge: '오늘의 수업', layout: 'title',
    keyPoints: [],
    visualNote: '수업 표지',
    narration: `자, 오늘은 ${meta.title} 이야기를 같이 해 볼까요? ${intro}`.trim(),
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
    narration: `자, 그럼 오늘 얘기 정리해 볼게요. 방금 본 장면 제목만 다시 떠올려 볼까요? ${takeaways.join(' · ')}. 이 세 가지가 오늘의 핵심이에요. 다음 시간에 또 만나요!`,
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
  for (const s of scenes) s.durationSec = Math.max(SCENE_MIN_SEC, Math.min(SCENE_MAX_SEC, Math.round(s.durationSec * k)));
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

/**
 * 샘플 장면 — NotebookLM 처럼 학생에게 말을 거는 구어체 대본과 도해를 갖춘 예시.
 * ('샘플로 둘러보기'에서 그대로 쓰고, AI 대본 톤을 가늠하는 기준이 된다)
 */
export const SAMPLE_SCENES = [
  {
    title: '광합성, 식물이 밥을 짓는 방법', badge: '도입', layout: 'title',
    keyPoints: ['빛으로 양분을 만드는 과정', '낮에 일어나는 일', '우리가 숨 쉬는 산소의 출처'],
    visualNote: '햇빛 아래 잎',
    narration: '자, 여러분. 혹시 우리가 숨 쉬는 산소가 어디서 오는지 생각해 본 적 있나요? 오늘은 식물이 빛으로 밥을 짓는 과정, 광합성 이야기를 해 볼게요.',
    avatarMood: 'happy', durationSec: 18,
  },
  {
    title: '광합성이 뭐냐면요', badge: '개념', layout: 'bullets',
    keyPoints: ['식물이 빛 에너지로 양분을 만드는 과정', '요리하듯 재료를 모아 결과를 만든다', '우리가 밥을 먹는 것과 같은 원리'],
    visualNote: '요리하는 식물',
    narration: '먼저 광합성이 뭐냐면요— 식물이 빛 에너지를 이용해서 스스로 양분을 만드는 과정이에요. 우리가 밥을 먹어야 힘이 나듯이, 식물도 스스로 밥을 지어야 살 수 있거든요.',
    avatarMood: 'explain', durationSec: 21,
    diagram: {
      type: 'cards',
      items: [
        { label: '빛', value: '에너지원', note: '잎의 엽록체가 받아요' },
        { label: '물 + 이산화탄소', value: '재료', note: '뿌리와 기공으로 들어와요' },
        { label: '포도당 + 산소', value: '결과', note: '양분과 숨 쉴 산소' },
      ],
    },
  },
  {
    title: '재료는 어디서 올까요', badge: '원리', layout: 'steps',
    keyPoints: ['빛은 잎의 엽록체가 받는다', '물은 뿌리로 빨아올린다', '이산화탄소는 잎의 기공으로 들어온다', '세 가지가 잎에서 만난다'],
    visualNote: '빛·물·기체가 잎으로',
    narration: '그럼 재료는 어디서 올까요? 빛은 잎의 엽록체가 받고, 물은 뿌리로 빨아올리고, 이산화탄소는 잎의 기공으로 들여와요. 세 가지가 한자리에 모이는 거예요.',
    avatarMood: 'explain', durationSec: 19,
    diagram: {
      type: 'flow',
      items: [
        { label: '빛 받기', note: '잎의 엽록체에서' },
        { label: '물 빨아올리기', note: '뿌리에서 줄기로' },
        { label: '이산화탄소 들이기', note: '잎 뒤의 기공으로' },
        { label: '양분 만들기', note: '포도당과 산소가 나와요' },
      ],
    },
  },
  {
    title: '그래서 뭐가 나올까요', badge: '결과', layout: 'bullets',
    keyPoints: ['포도당은 식물의 양분이 된다', '산소는 우리가 숨 쉬는 공기가 된다', '재료와 결과가 정확히 짝을 이룬다'],
    visualNote: '산소가 나오는 잎',
    narration: '이렇게 모인 빛과 물, 이산화탄소가 만나면 포도당과 산소가 만들어져요. 그런데 여기서 진짜 중요한 게 뭐냐면요— 우리가 숨 쉬는 산소가 바로 이때 나온다는 거예요.',
    avatarMood: 'happy', durationSec: 20,
    diagram: {
      type: 'callout',
      highlight: '산소는 광합성이 남긴 선물이에요',
      items: [
        { label: '포도당', value: '식물이 쓰는 양분' },
        { label: '산소', value: '우리가 마시는 공기' },
      ],
    },
  },
  {
    title: '밤에는 아무 일도 없을까요', badge: '비교', layout: 'compare',
    keyPoints: ['낮: 광합성이 호흡보다 활발', '밤: 광합성은 멈추고 호흡만', '둘은 반대가 아니라 함께 하는 일'],
    visualNote: '낮과 밤의 잎',
    narration: '그럼 밤에는 아무 일도 안 일어날까요? 아니에요. 밤에는 광합성 대신 호흡만 해요. 낮에는 광합성이 호흡보다 훨씬 활발하고, 밤에는 호흡만 남는 거죠.',
    avatarMood: 'question', durationSec: 20,
    diagram: {
      type: 'compare',
      items: [
        { label: '낮', value: '광합성 + 호흡', points: ['빛이 있으면 광합성이 활발', '산소를 밖으로 내보내요'] },
        { label: '밤', value: '호흡만', points: ['광합성은 잠시 멈춤', '이산화탄소를 내보내요'] },
      ],
    },
  },
  {
    title: '확인해 볼까요', badge: '확인', layout: 'quiz',
    keyPoints: ['광합성에 꼭 필요한 기체는?', '이산화탄소', '산소', '질소'],
    visualNote: '기체를 고르는 퀴즈',
    narration: '자, 그럼 확인해 볼까요? 광합성에 꼭 필요한 기체는 무엇일까요? 이산화탄소, 산소, 질소 중에서 골라 보세요. 정답은 이산화탄소예요. 산소는 광합성이 끝난 뒤에 나오는 결과물이거든요.',
    avatarMood: 'question', durationSec: 22,
    diagram: {
      type: 'quiz', question: '광합성에 꼭 필요한 기체는?',
      options: ['이산화탄소', '산소', '질소'], answer: 'A',
      explanation: '이산화탄소가 재료로 들어가고, 산소는 결과로 나와요.',
    },
  },
  {
    title: '오늘의 한 줄', badge: '정리', layout: 'summary',
    keyPoints: ['빛과 물, 이산화탄소로 양분을 만든다', '그때 산소가 함께 나온다', '그래서 식물을 밝은 곳에 둔다'],
    visualNote: '햇빛과 물뿌리개',
    narration: '자, 오늘 이야기 정리해 볼게요. 광합성은 빛으로 양분을 만드는 과정이고, 산소는 그 결과로 나와요. 그래서 식물을 밝은 곳에 두고 물을 꾸준히 주는 게 중요해요. 다음 시간에 또 만나요!',
    avatarMood: 'encourage', durationSec: 21,
    diagram: {
      type: 'callout',
      highlight: '빛 → 양분, 그리고 우리가 숨 쉬는 산소',
      items: [{ label: '재료', value: '빛 · 물 · 이산화탄소' }, { label: '결과', value: '포도당 · 산소' }],
    },
  },
];
