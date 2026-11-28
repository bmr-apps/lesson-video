// lesson-video-fn — 별무리 비디오 의 서버 함수
// 수업 자료 → AI 장면(슬라이드·대본·도해·아바타 표정) 생성과, 영상에 넣을 한국어 음성 합성, 수업 삽화를 맡습니다.
//
// 주소: https://psupfmarnyxontorftio.supabase.co/functions/v1/lesson-video-fn/<경로>
//   GET  /health    DB 연결 확인 (허브 운영 현황이 읽는 표준 모양)
//   GET  /hello     부른 사람(user)과 비밀값 설정 여부
//   POST /generate  (로그인 필요) { title, subject, grade, durationMin, style, sourceText } → { scenes: [...] }
//   POST /illustrate (로그인 필요) { prompt, title, visualNote } → { ok, data_url } (허브가 미지원이면 ok:false)
//   POST /tts       { text, avatar?, voice?, provider? } → { ok, mime, provider, parts: [base64...] }
//                   provider: 'gemini-tts' | 'edge-tts' | 'google-tts'
//
// 음성 순서: 1순위 허브 Gemini TTS(hub-ai/tts) → 2순위 Edge 신경망 음성 → 3순위 구글 번역 TTS.
// 허브가 아직 /tts 를 모르면(404·405) 자동으로 다음 단계로 내려가고, 응답의 provider 로 화면에 엔진을 표시합니다.
//
// AI: 학교 공용 게이트웨이 hub-ai (LESSON_VIDEO_AI_TOKEN). 업체 키는 허브에만 있고 브라우저로 나가지 않습니다.
import postgres from 'npm:postgres@3.4.5';
import { askHubAi, askHubImage, askHubTts, checkHubAuth, healthJson, type HubUser } from './lib/hub.ts';

const FN = 'lesson-video-fn';
const SCHEMA = 'lesson_video';
const PREFIX = 'LESSON_VIDEO_';
const ORIGINS = ['https://apps.bmrschool.net', 'http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'];

const secret = (name: string) => Deno.env.get(PREFIX + name) ?? '';
const DB_URL = secret('DB_URL');
const db = DB_URL ? postgres(DB_URL, { prepare: false, max: 2, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} }) : null;

function cors(req: Request): Record<string, string> {
  const o = req.headers.get('Origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.includes(o) ? o : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '600', Vary: 'Origin',
  };
}
const json = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

type User = HubUser | null;
const getUser = (req: Request): Promise<User> => checkHubAuth(req);
const route = (req: Request) => {
  const p = new URL(req.url).pathname; const i = p.indexOf('/' + FN);
  return (i < 0 ? '/' : p.slice(i + FN.length + 1)).replace(/\/+$/, '') || '/';
};
const str = (v: unknown, max: number) => String(typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim().slice(0, max);

// ───────────────────────────── 장면(scene) 생성 ─────────────────────────────
const LAYOUTS = ['title', 'bullets', 'compare', 'steps', 'quiz', 'summary'] as const;
const MOODS = ['happy', 'explain', 'question', 'encourage'] as const;
const DIA_TYPES = ['flow', 'compare', 'quiz', 'callout', 'cards'] as const;
type Layout = typeof LAYOUTS[number];
type Mood = typeof MOODS[number];
type DiaType = typeof DIA_TYPES[number];
type DiaItem = { label: string; value: string; note: string; points?: string[] };
type Diagram = {
  type: DiaType; title: string; highlight: string; question: string;
  options: string[]; answer: string; explanation: string; items: DiaItem[];
};
type Scene = {
  title: string; badge: string; layout: Layout; keyPoints: string[]; visualNote: string;
  narration: string; avatarMood: Mood; durationSec: number; diagram: Diagram | null;
};

const STYLES: Record<string, string> = {
  friendly: '친근하고 다정한 설명 (중학생도 이해할 수 있게, 생활 속 예시를 들어)',
  concise: '간결하고 또렷한 설명 (핵심만 짧게, 군더더기 없이)',
  story: '이야기처럼 흐르는 설명 (상황·질문으로 시작해 궁금증을 따라가며)',
  exam: '시험 대비 요점 정리 (정의·원리·비교·주의점을 또박또박)',
};

function systemPrompt(): string {
  return [
    '너는 한국의 대안학교(중·고등)에서 실제로 수업하는 교사이자, 그 수업을 영상으로 만드는 작가다.',
    '주어진 수업 자료로 16:9 슬라이드 수업 영상의 장면(scene) 목록을 만든다. 영상만 봐도 한 차시 수업이 성립해야 한다.',
    '',
    '[말투 — 가장 중요하다. 교과서 낭독체를 쓰지 않는다]',
    'NotebookLM 오디오 개요처럼, 옆자리 선생님이 학생에게 말을 거는 생동감 있는 구어체로 쓴다.',
    '· “~입니다. ~합니다.”로만 끝내는 문장을 쓰지 않는다. “~예요”, “~거든요”, “~잖아요”, “~죠”, “~해 볼게요”를 섞는다.',
    '· 문장을 여는 방식을 계속 바꾼다: “자,” / “그런데” / “혹시” / “여기서 진짜 중요한 게 뭐냐면요—” / “생각해 보세요.” / “바로 이거예요!”',
    '· 중간에 질문을 던지고 스스로 답한다: “왜 그럴까요? … 바로 이 때문이에요.” “혹시 이런 생각 해 본 적 있나요?”',
    '· 쉼표·줄표(—)·말줄임(…)·물음표·감탄부호를 자연스럽게 써서 호흡과 강조를 만든다. (단, 소리 내어 읽을 수 있는 글자만)',
    '· 한 문장은 45자 이내, 한 장면 대본은 2～4문장. 같은 어미가 연달아 나오지 않게 한다.',
    '· 입에 붙는 쉬운 말을 쓰되, 개념어·숫자·고유명사는 정확하게. 과장·아부·감성팔이는 금지.',
    '· 좋은 예: “자, 여기서 진짜 중요한 게 뭐냐면요— 빛이 없으면 아무 일도 안 일어나요. 혹시 이런 생각 해 본 적 있나요?”',
    '· 나쁜 예: “광합성은 빛 에너지를 이용하여 유기물을 합성하는 과정입니다.”',
    '',
    '[수업 흐름 — 이 다섯 단계를 순서대로 지킨다]',
    '1) 도입: 학생의 호기심을 깨우는 질문 하나로 시작한다. (badge "도입", layout "title")',
    '2) 개념: 핵심 개념을 쉬운 말로 정의하고, 반드시 일상 비유를 하나 붙인다. 비유는 급식·버스·게임·운동처럼 학생 생활에서 가져온다. (badge "개념")',
    '3) 원리: 구조를 단계(flow)나 비교(compare)로 쪼개 보여 준다. "왜 그런지"를 값·숫자로 드러낸다. (badge "원리" 또는 "비교")',
    '4) 확인: 보기 3개짜리 퀴즈와 정답·해설. 오답 보기도 그럴듯하게 만든다. (badge "확인", layout "quiz")',
    '5) 정리: 오늘의 한 줄 정리와 기억할 것 2～3개. (badge "정리", layout "summary")',
    '장면이 넉넉하면 개념·원리를 2～3장면으로 나눠도 되지만, 위 순서와 역할은 유지한다.',
    '',
    '[도해(diagram) — 모든 장면에 하나씩 넣는다]',
    '글줄만 나열하지 말고, 그 장면의 생각을 그림으로 보여 주는 도해를 만든다. type 은 flow·compare·quiz·callout·cards 중 하나.',
    '· flow: 단계·과정 3～4개. items 의 label=단계 이름(12자), note=그 단계의 핵심(20자).',
    '· compare: 정확히 두 항목. label=대상, value=핵심 차이(20자), points=근거 2～3개(각 16자).',
    '· quiz: question(질문), options(보기 3개), answer("A"|"B"|"C"), explanation(정답 해설 40자).',
    '· callout: highlight=가장 중요한 한 문장(40자). items 로 근거 0～3개를 붙인다.',
    '· cards: 핵심 낱말 2～4개. label=개념어, value=핵심 값·정의(20자), note=한 줄 설명(24자).',
    '도해의 값은 자료에 있는 숫자·단위·고유명사를 살려 구체적으로 쓴다. "여러 가지", "다양함" 같은 빈말 금지.',
    '',
    '[대본(narration)]',
    '· 위 말투로, 소리 내어 읽을 문장만 쓴다(괄호 설명·기호·"왼쪽 그림처럼" 금지).',
    '· 1초에 한국어 5자 정도로 읽힌다. 길이는 durationSec×5자에서 ±20% 안.',
    '· 도해를 말로 다시 읽지 말고, 도해에 없는 맥락·비유·이유를 말한다.',
    '· 첫 장면은 질문으로 시작하고, 마지막 장면은 짧게 정리하며 격려한다.',
    '',
    '[기타]',
    '· durationSec 는 8～24 정수, 전체 합이 목표 길이의 ±10% 안.',
    '· badge 는 6자 이내. avatarMood 는 happy·explain·question·encourage 중 하나.',
    '· visualNote 는 그 장면에 어울리는 삽화 설명(20자 이내).',
    '· keyPoints 는 2～4개, 각 30자 이내. 도해와 겹쳐도 좋다.',
    '· 자료에 없는 내용을 지어내지 않는다. 자료가 짧으면 폭넓게 풀어 설명하되 사실은 유지한다.',
    '',
    '출력은 아래 JSON 하나만. 설명·코드블록·머리말 없이 JSON 객체만 출력한다.',
    '{"scenes":[{"title":"장면 제목(24자 이내)","badge":"도입","layout":"title|bullets|compare|steps|quiz|summary",',
    '"keyPoints":["요점"],"visualNote":"삽화 설명","narration":"읽을 대본","avatarMood":"happy|explain|question|encourage",',
    '"durationSec":12,"diagram":{"type":"flow|compare|quiz|callout|cards","title":"도해 제목",',
    '"highlight":"","question":"","options":["","",""],"answer":"A","explanation":"",',
    '"items":[{"label":"","value":"","note":"","points":[""]}]}}]}',
  ].join('\n');
}

function userPrompt(input: { title: string; subject: string; grade: string; durationMin: number; style: string; sourceText: string }): string {
  const style = STYLES[input.style] ?? STYLES.friendly;
  const n = input.durationMin <= 1 ? '5~6' : input.durationMin <= 3 ? '7~9' : '10~13';
  return [
    `수업 제목: ${input.title}`,
    `과목: ${input.subject || '미지정'} / 학년: ${input.grade || '미지정'}`,
    `목표 영상 길이: ${input.durationMin}분 (${input.durationMin * 60}초), 장면 ${n}개`,
    `설명 방식: ${style}`,
    '',
    '수업 자료:',
    '"""',
    input.sourceText.slice(0, 14000),
    '"""',
    '',
    `위 자료로 ${input.durationMin}분짜리 수업 영상의 장면 JSON을 만들어 주세요.`,
    '대본은 NotebookLM 오디오 개요처럼 학생에게 말을 거는 구어체로 쓰고, 첫 장면은 질문으로 시작해 주세요.',
    '도입 질문 → 개념+비유 → 단계/비교 → 퀴즈 → 한 줄 정리 순서를 지키고, 장면마다 diagram 을 꼭 넣어 주세요.',
  ].join('\n');
}

function clampInt(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Number.isNaN(n) ? fallback : n)) : fallback;
}

function parseJsonLoose(text: string): unknown {
  let t = text.trim();
  if (t.startsWith('```')) t = t.replace(/^```[a-zA-Z]*\s*/, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch { /* 아래에서 잘라 본다 */ }
  const a = t.indexOf('{'); const b = t.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try { return JSON.parse(t.slice(a, b + 1)); } catch { /* 아래에서 실패 */ }
  }
  throw new Error('AI 응답을 JSON 으로 읽지 못했습니다.');
}

const strList = (v: unknown, max: number, n: number): string[] =>
  (Array.isArray(v) ? v : []).map((x) => str(x, max)).filter(Boolean).slice(0, n);

function normalizeDiagram(raw: unknown, scene: { layout: Layout; keyPoints: string[]; title: string; narration: string }): Diagram | null {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const type = DIA_TYPES.includes(o.type as DiaType) ? o.type as DiaType : null;
  const items = (Array.isArray(o.items) ? o.items : []).slice(0, 4).map((x) => {
    const it = (x && typeof x === 'object' ? x : { label: x }) as Record<string, unknown>;
    return {
      label: str(it.label, 40), value: str(it.value, 60), note: str(it.note, 70),
      points: strList(it.points, 50, 3),
    } as DiaItem;
  }).filter((it) => it.label || it.value);
  const d: Diagram = {
    type: type ?? 'cards',
    title: str(o.title, 40),
    highlight: str(o.highlight, 90),
    question: str(o.question, 90),
    options: strList(o.options, 60, 3),
    answer: str(o.answer, 8).toUpperCase(),
    explanation: str(o.explanation, 140),
    items,
  };
  if (type && (items.length || d.highlight || d.question)) return d;
  return deriveDiagram(scene);
}

/** AI 가 도해를 빠뜨렸을 때 layout·keyPoints 로 만들어 준다 (슬라이드가 글줄만 남지 않게) */
function deriveDiagram(scene: { layout: Layout; keyPoints: string[]; title: string; narration: string }): Diagram | null {
  const kp = scene.keyPoints;
  const base: Diagram = {
    type: 'cards', title: '', highlight: '', question: '', options: [], answer: '', explanation: '', items: [],
  };
  if (scene.layout === 'title') return null;
  if (scene.layout === 'compare') {
    const pair = kp.slice(0, 2).map((p) => {
      const i = Math.max(p.indexOf(':'), p.indexOf('：'));
      return i > 0 ? { label: p.slice(0, i).trim(), value: p.slice(i + 1).trim(), note: '', points: [] } : { label: p, value: '', note: '', points: [] };
    });
    return { ...base, type: 'compare', items: pair.length ? pair : [{ label: '왼쪽', value: '', note: '', points: [] }, { label: '오른쪽', value: '', note: '', points: [] }] };
  }
  if (scene.layout === 'steps') {
    return { ...base, type: 'flow', items: kp.slice(0, 4).map((p, i) => ({ label: p, value: '', note: '', points: [] })) };
  }
  if (scene.layout === 'quiz') {
    return { ...base, type: 'quiz', question: kp[0] || scene.title, options: (kp.slice(1, 4).length ? kp.slice(1, 4) : ['맞습니다', '아닙니다', '다시 생각해 봐요']), answer: 'A', explanation: '' };
  }
  if (scene.layout === 'summary') {
    return { ...base, type: 'callout', highlight: kp[0] || scene.title, items: kp.slice(1, 3).map((p) => ({ label: p, value: '', note: '', points: [] })) };
  }
  return { ...base, type: 'cards', items: kp.slice(0, 3).map((p) => ({ label: p, value: '', note: '', points: [] })) };
}

/** AI 응답(어떤 모양이든)을 안전한 장면 배열로 다듬는다 */
export function normalizeScenes(raw: unknown, durationMin: number): { scenes: Scene[]; totalSec: number } {
  const obj = raw as Record<string, unknown> | null;
  const list = Array.isArray(obj?.scenes) ? obj!.scenes as unknown[] : Array.isArray(raw) ? raw as unknown[] : [];
  const out: Scene[] = [];
  for (const item of list.slice(0, 16)) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const narration = str(o.narration, 900);
    const title = str(o.title, 70) || '제목 없는 장면';
    const keyPoints = strList(o.keyPoints, 70, 5);
    const est = narration ? Math.ceil(narration.replace(/\s/g, '').length / 5) : 12;
    const layout: Layout = LAYOUTS.includes(o.layout as Layout) ? o.layout as Layout : 'bullets';
    const scene = {
      title,
      badge: str(o.badge, 12) || '수업',
      layout,
      keyPoints: keyPoints.length ? keyPoints : (narration ? [str(narration.split(/[.!?。]/)[0], 60)] : []),
    };
    out.push({
      ...scene,
      visualNote: str(o.visualNote, 60),
      narration: narration || `${title}에 대해 알아봅니다.`,
      avatarMood: MOODS.includes(o.avatarMood as Mood) ? o.avatarMood as Mood : 'explain',
      durationSec: clampInt(o.durationSec, 6, 40, Math.min(24, Math.max(8, est))),
      diagram: normalizeDiagram(o.diagram, { ...scene, narration }),
    });
  }
  if (!out.length) throw new Error('AI 가 만든 장면이 없습니다.');
  if (out[0].layout !== 'title') out[0].layout = 'title';
  if (out[out.length - 1].layout !== 'summary' && out.length > 2) out[out.length - 1].layout = 'summary';
  // 목표 길이에 맞춰 길이를 비례 조정 (한 장면 6~40초)
  const target = durationMin * 60;
  let sum = out.reduce((n, s) => n + s.durationSec, 0);
  if (sum > 0 && Math.abs(sum - target) / target > 0.12) {
    const k = target / sum;
    for (const s of out) s.durationSec = Math.min(40, Math.max(6, Math.round(s.durationSec * k)));
    sum = out.reduce((n, s) => n + s.durationSec, 0);
  }
  return { scenes: out, totalSec: sum };
}

async function generate(req: Request, user: User): Promise<Response> {
  if (!user) {
    return json(req, 401, {
      error: 'AI 수업 구성은 로그인이 필요합니다. 로그인 없이도 샘플 자료로 간이 구성·미리보기·영상 만들기를 체험할 수 있어요.',
      need_login: true,
    });
  }
  const t = await req.text();
  if (t.length > 60000) return json(req, 413, { error: '요청이 너무 큽니다 (수업 자료는 60KB 까지).' });
  let b: Record<string, unknown>;
  try { b = JSON.parse(t || '{}') as Record<string, unknown>; } catch { return json(req, 400, { error: 'JSON 형식이 아닙니다.' }); }

  const title = str(b.title, 120) || '수업 영상';
  const subject = str(b.subject, 40);
  const grade = str(b.grade, 40);
  const durationMin = clampInt(b.durationMin, 1, 10, 3);
  const style = str(b.style, 20) || 'friendly';
  const sourceText = String(typeof b.sourceText === 'string' ? b.sourceText : '').trim().slice(0, 14000);
  if (sourceText.replace(/\s/g, '').length < 30) {
    return json(req, 400, { error: '수업 자료가 너무 짧습니다. 자료를 30자 이상 붙여넣거나 파일을 불러와 주세요.' });
  }

  const input = { title, subject, grade, durationMin, style, sourceText };
  const baseTokens = Math.min(12000, 2000 + durationMin * 1800);
  const messages = [{ role: 'user' as const, content: userPrompt(input) }];

  let lastErr = '';
  const models: (string | undefined)[] = ['gemini:gemini-3.8-flash', undefined];
  for (let attempt = 0; attempt < 2; attempt++) {
    const started = Date.now();
    const chosenModel = models[attempt];
    try {
      const ai = await askHubAi({
        system: systemPrompt(),
        messages,
        ...(chosenModel ? { model: chosenModel } : {}),
        max_tokens: Math.min(14000, baseTokens + attempt * 2500),
        temperature: attempt === 0 ? 0.7 : 0.3,
        response_mime_type: 'application/json',
      });
      const { scenes, totalSec } = normalizeScenes(parseJsonLoose(ai.text), durationMin);
      console.log(FN, 'generate ok', { attempt, scenes: scenes.length, totalSec, ms: Date.now() - started, tokens: ai.tokens.total });
      return json(req, 200, {
        ok: true, scenes, total_sec: totalSec,
        meta: { model: ai.model || chosenModel || 'hub-default', provider: ai.provider, tokens: ai.tokens, attempt, ms: Date.now() - started },
      });
    } catch (e) {
      lastErr = (e as Error)?.message ?? String(e);
      console.error(FN, 'generate fail', attempt, lastErr);
    }
  }
  return json(req, 502, {
    error: `AI 가 영상 구성을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요. (${lastErr.slice(0, 200)})`,
    fallback: 'sample',
  });
}

// ───────────────────────────── 수업 삽화 (hub-ai/image) ─────────────────────────────
const IMAGE_STYLE = 'clean flat vector editorial illustration for a classroom slide, warm cream background (#fbfaf5), bold charcoal outlines, limited palette (cyan #0abbee, yellow #ffdc1a, green #02c245, coral #ff614a), simple shapes, soft shadow, no text, no letters, no watermark, no logo, 16:9 composition';

async function illustrate(req: Request, user: User): Promise<Response> {
  if (!user) return json(req, 401, { ok: false, skipped: true, reason: '로그인이 필요합니다.', need_login: true });
  const t = await req.text();
  if (t.length > 4000) return json(req, 413, { ok: false, error: '요청이 너무 큽니다.' });
  let b: Record<string, unknown>;
  try { b = JSON.parse(t || '{}') as Record<string, unknown>; } catch { return json(req, 400, { ok: false, error: 'JSON 형식이 아닙니다.' }); }
  const prompt = str(b.prompt, 500);
  const title = str(b.title, 80);
  const note = str(b.visualNote, 80);
  if (!prompt && !title) return json(req, 400, { ok: false, error: '그릴 장면(prompt)이 없습니다.' });
  const full = [prompt || `A lesson slide illustration about "${title}".`, note ? `Topic detail: ${note}.` : '', IMAGE_STYLE].filter(Boolean).join(' ');
  try {
    const img = await askHubImage({ prompt: full, model: 'gemini:gemini-2.5-flash-image' });
    return json(req, 200, { ok: true, data_url: img.data_url, mime: img.mime, model: img.model, prompt: full.slice(0, 300) });
  } catch (e) {
    const msg = (e as Error)?.message ?? String(e);
    const status = (e as { status?: number })?.status ?? 0;
    console.log(FN, 'illustrate skip', status, msg.slice(0, 160));
    return json(req, 200, { ok: false, skipped: true, reason: status === 404 || status === 405 ? '허브가 아직 그림 생성을 지원하지 않습니다.' : msg.slice(0, 160) });
  }
}

// ───────────────────────────── 음성 합성 (TTS) ─────────────────────────────
type TtsResult = { bytes: Uint8Array; provider: string; mime: string; voice: string };

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** 강사(인물 아바타)별 목소리 — 허브 Gemini TTS 이름 · Edge 신경망 음성 · 연기 지시문 */
type VoiceCfg = { gemini: string; edge: string; edgeRate: string; pitch: string; direction: string };
const VOICES: Record<string, VoiceCfg> = {
  teacher: {
    gemini: 'Kore', edge: 'ko-KR-SunHiNeural', edgeRate: '-2%', pitch: '+0Hz',
    direction: 'You are a warm, gentle Korean female teacher in her thirties talking to a high-school class. Speak conversationally and encouragingly, with a smile in your voice and natural pauses. Never sound like a textbook narration.',
  },
  mentor: {
    gemini: 'Charon', edge: 'ko-KR-InJoonNeural', edgeRate: '+2%', pitch: '-4Hz',
    direction: 'You are a confident, clear Korean male science teacher in his thirties. Speak in a smart, friendly, measured way, explaining step by step to a curious student.',
  },
  tutor: {
    gemini: 'Puck', edge: 'ko-KR-HyunsuMultilingualNeural', edgeRate: '+5%', pitch: '+4Hz',
    direction: 'You are a bright, energetic Korean male tutor in his twenties. Speak in an upbeat, playful way like a friendly older brother, with lively rising intonation.',
  },
  prof: {
    gemini: 'Autonoe', edge: 'ko-KR-SeoHyeonNeural', edgeRate: '-4%', pitch: '-6Hz',
    direction: 'You are a calm, seasoned Korean female professor in her sixties. Speak with warm authority and unhurried pacing, with thoughtful pauses.',
  },
};
/** 예전 아바타 id(동물·로봇) → 지금 인물 강사 */
const LEGACY_AVATAR: Record<string, string> = { robot: 'mentor', owl: 'prof', bear: 'tutor' };
/** 장면 표정에 맞춘 한 줄 연기 지시 (Gemini TTS 전용 — Edge·구글 음성에는 붙이지 않는다) */
const MOOD_TONE: Record<string, string> = {
  happy: 'Sound cheerful, with a smile in your voice.',
  explain: 'Sound clear and thoughtful, like explaining to a student right next to you.',
  question: 'Sound genuinely curious, with a real question rising at the end.',
  encourage: 'Sound warm and encouraging, like cheering the student on.',
};
const EDGE_FALLBACK = 'ko-KR-SunHiNeural';

/** 긴 글을 문장 경계에서 잘라 조각으로 나눈다 (조각마다 음성 하나) */
export function splitForTts(text: string, limit = 170): string[] {
  const clean = String(text ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?。！？])\s+|(?<=다\.)\s*/).map((s) => s.trim()).filter(Boolean);
  const out: string[] = [];
  let cur = '';
  const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ''; };
  for (const s of sentences) {
    if (s.length > limit) {
      push();
      let rest = s;
      while (rest.length > limit) {
        let cut = rest.lastIndexOf(' ', limit);
        if (cut < limit * 0.5) cut = limit;
        out.push(rest.slice(0, cut).trim());
        rest = rest.slice(cut).trim();
      }
      cur = rest;
      continue;
    }
    if ((cur + ' ' + s).trim().length > limit) push();
    cur = (cur ? cur + ' ' : '') + s;
  }
  push();
  return out;
}

/** 16bit PCM 을 WAV 로 감싼다 (Gemini TTS 원본은 PCM 인 경우가 있다) */
export function pcmToWav(pcm: Uint8Array, rate = 24000, channels = 1): Uint8Array {
  const data = pcm.byteLength;
  const out = new Uint8Array(44 + data);
  const v = new DataView(out.buffer);
  const ascii = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  ascii(0, 'RIFF'); v.setUint32(4, 36 + data, true); ascii(8, 'WAVE');
  ascii(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, channels, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * channels * 2, true); v.setUint16(32, channels * 2, true); v.setUint16(34, 16, true);
  ascii(36, 'data'); v.setUint32(40, data, true);
  out.set(pcm, 44);
  return out;
}
const b64ToBytes = (s: string): Uint8Array => {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const isPcmMime = (m: string) => /l16|pcm|raw/i.test(m);

/** 1순위: 허브 Gemini TTS (hub-ai/tts) */
let hubTtsBlockedUntil = 0;
async function geminiTts(chunk: string, voice: string, direction = ''): Promise<TtsResult> {
  const now = Date.now();
  if (hubTtsBlockedUntil > now) throw Object.assign(new Error('허브 TTS 를 잠시 건너뜁니다.'), { skipped: true });
  // Gemini TTS 는 글 안의 '연기 지시'를 읽지 않고 연기로만 받아들인다(실서버 확인).
  // 그래도 지시문은 Gemini 에만 붙인다 — Edge·구글 음성은 그대로 읽어 버리기 때문.
  const spoken = direction ? `${direction} Say this: ${chunk}` : chunk;
  try {
    const r = await askHubTts({ text: spoken, voice, model: 'gemini:gemini-2.5-flash-preview-tts', timeoutMs: 45_000 });
    const mime = r.mime || 'audio/mpeg';
    const all = r.parts.map(b64ToBytes);
    const merged = new Uint8Array(all.reduce((n, x) => n + x.length, 0));
    let off = 0;
    for (const x of all) { merged.set(x, off); off += x.length; }
    if (!merged.length) throw new Error('허브 음성이 비어 있습니다.');
    const bytes = isPcmMime(mime) ? pcmToWav(merged, 24000) : merged;
    return { bytes, provider: 'gemini-tts', mime: isPcmMime(mime) ? 'audio/wav' : mime, voice };
  } catch (e) {
    const status = (e as { status?: number }).status ?? 0;
    // 허브가 아직 /tts 를 모르면(404·405·403) 10분 동안 다시 두드리지 않는다
    if (status === 404 || status === 405 || status === 403) hubTtsBlockedUntil = now + 10 * 60_000;
    throw e;
  }
}

/** 구글 번역 TTS (키 없이 동작하는 무료 음성) — 170자 이하 조각 하나를 MP3 로 */
async function googleTts(chunk: string, lang = 'ko'): Promise<Uint8Array> {
  const q = encodeURIComponent(chunk);
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${q}`;
  const r = await fetch(url, {
    headers: { 'User-Agent': UA, 'Referer': 'https://translate.google.com/', 'Accept': 'audio/mpeg,*/*' },
    signal: AbortSignal.timeout(12_000),
  });
  if (!r.ok) { await r.body?.cancel(); throw new Error(`google tts ${r.status}`); }
  const buf = new Uint8Array(await r.arrayBuffer());
  const isMp3 = (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
  if (!isMp3 || buf.length < 1200) throw new Error(`google tts 응답이 음성이 아님 (${buf.length}B)`);
  return buf;
}

const EDGE_TRUSTED = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const WIN_EPOCH = 11644473600;
async function edgeSecMsGec(): Promise<string> {
  let ticks = Date.now() / 1000 + WIN_EPOCH;
  ticks -= ticks % 300;
  const str = `${Math.floor(ticks * 1e7)}${EDGE_TRUSTED}`;
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}
const edgeStamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', ' ').replace('Z', '').slice(0, 19) + 'Z';

/** 2순위: 마이크로소프트 Edge 의 신경망 TTS (키 없이 WebSocket) — 막히면 예외 */
async function edgeTts(chunk: string, voice = 'ko-KR-SunHiNeural', rate = '+0%', pitch = '+0Hz'): Promise<Uint8Array> {
  const gec = await edgeSecMsGec();
  const conn = crypto.randomUUID().replace(/-/g, '');
  const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${EDGE_TRUSTED}&Sec-MS-GEC=${gec}&Sec-MS-GEC-Version=1-131.0.2903.86&ConnectionId=${conn}`;
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  const chunks: Uint8Array[] = [];
  const done = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { try { ws.close(); } catch { /* noop */ } reject(new Error('edge tts timeout')); }, 12_000);
    ws.onopen = () => {
      const cfg = { context: { synthesis: { audio: { metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' }, outputFormat: 'audio-24khz-48kbitrate-mono-mp3' } } } };
      ws.send(`X-Timestamp:${edgeStamp()}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n${JSON.stringify(cfg)}`);
      const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='ko-KR'><voice name='${voice}'><prosody rate='${rate}' pitch='${pitch}'>${chunk.replace(/[<>&]/g, ' ')}</prosody></voice></speak>`;
      ws.send(`X-RequestId:${conn}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${edgeStamp()}\r\nPath:ssml\r\n\r\n${ssml}`);
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data === 'string') {
        if (ev.data.includes('Path:turn.end')) { clearTimeout(timer); try { ws.close(); } catch { /* noop */ } resolve(); }
        return;
      }
      const buf = new Uint8Array(ev.data as ArrayBuffer);
      const hlen = (buf[0] << 8) | buf[1];
      if (hlen < 300 && hlen + 2 < buf.length) chunks.push(buf.slice(hlen + 2));
    };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('edge tts 연결 실패')); };
    ws.onclose = (e) => { clearTimeout(timer); reject(new Error(`edge tts 닫힘 ${e.code}`)); };
  });
  await done;
  const total = chunks.reduce((n, c) => n + c.length, 0);
  if (!total) throw new Error('edge tts 음성 없음');
  const out = new Uint8Array(total); let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

/** 한 조각을 정한 순서대로 시도한다 */
async function ttsOnce(chunk: string, o: { voice: VoiceCfg; provider: string; direction?: string }): Promise<TtsResult> {
  const v = o.voice;
  const want = o.provider;
  const tryGemini = want === 'auto' || want === 'gemini';
  const tryEdge = want === 'auto' || want === 'edge';
  const tryGoogle = want === 'auto' || want === 'edge' || want === 'google';
  if (want === 'gemini') return await geminiTts(chunk, v.gemini, o.direction ?? '');
  if (tryGemini) {
    try { return await geminiTts(chunk, v.gemini, o.direction ?? ''); }
    catch (e) { console.log(FN, 'gemini tts skip', ((e as { status?: number }).status ?? 0), String((e as Error).message).slice(0, 120)); }
  }
  if (tryEdge) {
    for (const voice of [...new Set([v.edge, EDGE_FALLBACK])]) {
      try {
        const bytes = await edgeTts(chunk, voice, v.edgeRate, v.pitch);
        return { bytes, provider: 'edge-tts', mime: 'audio/mpeg', voice };
      } catch (e) { console.log(FN, 'edge tts fail', voice, String((e as Error).message).slice(0, 100)); }
    }
  }
  if (tryGoogle) {
    const bytes = await googleTts(chunk);
    return { bytes, provider: 'google-tts', mime: 'audio/mpeg', voice: 'google-ko' };
  }
  throw new Error('쓸 수 있는 음성 엔진이 없습니다.');
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) s += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(s);
}

async function tts(req: Request): Promise<Response> {
  const t = await req.text();
  if (t.length > 8000) return json(req, 413, { error: '음성 요청이 너무 큽니다.' });
  let b: Record<string, unknown>;
  try { b = JSON.parse(t || '{}') as Record<string, unknown>; } catch { return json(req, 400, { error: 'JSON 형식이 아닙니다.' }); }
  const text = String(typeof b.text === 'string' ? b.text : '').trim().slice(0, 1000);
  if (text.replace(/\s/g, '').length < 1) return json(req, 400, { error: '읽을 글(text)이 없습니다.' });
  const rawAvatar = String(b.avatar ?? 'teacher');
  const avatar = Object.prototype.hasOwnProperty.call(VOICES, rawAvatar)
    ? rawAvatar
    : (LEGACY_AVATAR[rawAvatar] ?? 'teacher');
  // 예전 클라이언트 호환: voice 에 ko-KR-…Neural 이 오면 그 목소리를 쓴다
  const legacyVoice = /^ko-KR-[A-Za-z]+Neural$/.test(String(b.voice ?? '')) ? String(b.voice) : '';
  const voiceCfg = legacyVoice ? { ...VOICES[avatar], edge: legacyVoice } : VOICES[avatar];
  // 장면 표정(선택)에 맞춰 연기 지시를 한 줄 덧붙인다
  const mood = String(b.mood ?? '');
  const direction = [voiceCfg.direction, MOOD_TONE[mood] ?? ''].filter(Boolean).join(' ');
  const provider = ['auto', 'gemini', 'edge', 'google'].includes(String(b.provider)) ? String(b.provider) : 'auto';

  const chunks = splitForTts(text, 170).slice(0, 8);
  if (!chunks.length) return json(req, 400, { error: '읽을 글(text)이 없습니다.' });
  const started = Date.now();
  const parts: string[] = [];
  const used: string[] = [];
  let mime = 'audio/mpeg';
  let voice = '';
  for (const c of chunks) {
    try {
      const r = await ttsOnce(c, { voice: voiceCfg, provider, direction });
      used.push(r.provider);
      mime = r.mime;
      voice = r.voice;
      parts.push(toBase64(r.bytes));
    } catch (e) {
      const msg = (e as Error).message;
      console.error(FN, 'tts fail', msg);
      return json(req, 200, { ok: false, fallback: 'browser', error: '서버 음성 합성을 쓰지 못했습니다.', detail: msg, status: (e as { status?: number }).status ?? 0, tried: chunks.length });
    }
  }
  const main = used[0] && used.every((x) => x === used[0]) ? used[0] : (used[0] ?? 'google-tts');
  console.log(FN, 'tts ok', { provider: main, engines: [...new Set(used)], parts: parts.length, ms: Date.now() - started, chars: text.length, avatar });
  return json(req, 200, {
    ok: true, mime, provider: main, voice,
    engines: [...new Set(used)], parts, parts_count: parts.length, ms: Date.now() - started,
  });
}

// 서버 기동 (로컬 단위 시험에서는 LESSON_VIDEO_NO_SERVE=1 로 import 만 한다)
if (!Deno.env.get('LESSON_VIDEO_NO_SERVE')) Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  const o = req.headers.get('Origin');
  if (o && !ORIGINS.includes(o)) return json(req, 403, { error: '허용되지 않은 출처입니다.' });
  const path = route(req);
  try {
    if (path === '/health') {
      if (!db) return json(req, 503, healthJson(false));
      try { await db`select 1`; } catch { return json(req, 503, healthJson(false)); }
      return json(req, 200, healthJson(true));
    }
    const user = await getUser(req);
    if (path === '/hello') {
      return json(req, 200, { app: SCHEMA, user, ai_ready: Boolean(secret('AI_TOKEN')), time: new Date().toISOString() });
    }
    if (path === '/generate' && req.method === 'POST') return await generate(req, user);
    if (path === '/illustrate' && req.method === 'POST') return await illustrate(req, user);
    if (path === '/tts' && req.method === 'POST') return await tts(req);
    return json(req, 404, { error: '없는 경로입니다.' });
  } catch (e) {
    console.error(FN, (e as { code?: string })?.code ?? '', (e as Error)?.message ?? e);
    return json(req, 500, { error: '서버 오류가 났습니다.', code: (e as { code?: string })?.code });
  }
});
