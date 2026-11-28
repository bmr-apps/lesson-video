// lesson-video-fn — 별무리 비디오 의 서버 함수
// 수업 자료 → AI 장면(슬라이드·대본·아바타 표정) 생성과, 영상에 넣을 한국어 음성(MP3) 합성을 맡습니다.
//
// 주소: https://psupfmarnyxontorftio.supabase.co/functions/v1/lesson-video-fn/<경로>
//   GET  /health    DB 연결 확인 (허브 운영 현황이 읽는 표준 모양)
//   GET  /hello     부른 사람(user)과 비밀값 설정 여부
//   POST /generate  (로그인 필요) { title, subject, grade, durationMin, style, sourceText } → { scenes: [...] }
//   POST /tts       { text, voice?, provider? } → { ok, mime, parts: [base64...] } / 실패 시 { ok:false, fallback:'browser' }
//
// AI: 학교 공용 게이트웨이 hub-ai (LESSON_VIDEO_AI_TOKEN). 업체 키는 허브에만 있고 브라우저로 나가지 않습니다.
import postgres from 'npm:postgres@3.4.5';
import { askHubAi, checkHubAuth, healthJson, type HubUser } from './lib/hub.ts';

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
type Layout = typeof LAYOUTS[number];
type Mood = typeof MOODS[number];
type Scene = {
  title: string; badge: string; layout: Layout; keyPoints: string[]; visualNote: string;
  narration: string; avatarMood: Mood; durationSec: number;
};

const STYLES: Record<string, string> = {
  friendly: '친근하고 다정한 설명 (중학생도 이해할 수 있게, 생활 속 예시를 들어)',
  concise: '간결하고 또렷한 설명 (핵심만 짧게, 군더더기 없이)',
  story: '이야기처럼 흐르는 설명 (상황·질문으로 시작해 궁금증을 따라가며)',
  exam: '시험 대비 요점 정리 (정의·원리·비교·주의점을 또박또박)',
};

function systemPrompt(): string {
  return [
    '너는 한국의 대안학교(중·고등) 교사를 돕는 수업 영상 설계자다.',
    '주어진 수업 자료와 조건으로 16:9 슬라이드 수업 영상의 장면(scene) 목록을 만든다.',
    '지켜야 할 것:',
    '1) 모든 텍스트는 한국어. 학생에게 말하듯 친근한 존댓말 narration.',
    '2) 장면 수: 1분=4~5, 3분=6~8, 5분=9~12 장면.',
    '3) 첫 장면 layout은 반드시 "title", 마지막 장면은 "summary". 가운데는 자료 내용에 맞게 bullets·compare·steps·quiz를 섞는다.',
    '4) durationSec는 8~24 사이 정수이고, 전체 합이 목표 길이(초)의 ±10% 안이어야 한다.',
    '5) narration은 1초에 한국어 5자 정도로 읽힌다. 길이는 durationSec × 5자에서 ±20% 안. 문장은 2~4개, 각 40자 이내. 실제로 소리 내어 읽을 문장만 쓴다(괄호 설명·기호 금지).',
    '6) keyPoints는 2~4개, 각 30자 이내. 자료에 근거한 사실만. 비교(compare)는 정확히 두 항목, 단계(steps)는 3~4단계, 퀴즈(quiz)는 질문 1개와 보기 3개를 keyPoints에 담는다.',
    '7) badge는 6자 이내 표제어(예: 개념, 원리, 비교, 실험, 확인).',
    '8) avatarMood는 happy·explain·question·encourage 중 하나.',
    '9) visualNote는 그 장면에 그릴 도해·그림을 20자 이내로.',
    '10) 자료에 없는 내용을 지어내지 않는다. 자료가 짧으면 폭넓게 풀어 설명하되 사실은 유지한다.',
    '출력은 아래 JSON 하나만. 설명·코드블록·머리말 없이 JSON 객체만 출력한다.',
    '{"scenes":[{"title":"장면 제목(24자 이내)","badge":"표제어","layout":"title|bullets|compare|steps|quiz|summary","keyPoints":["요점"],"visualNote":"도해 설명","narration":"읽을 대본","avatarMood":"happy|explain|question|encourage","durationSec":12}]}',
  ].join('\n');
}

function userPrompt(input: { title: string; subject: string; grade: string; durationMin: number; style: string; sourceText: string }): string {
  const style = STYLES[input.style] ?? STYLES.friendly;
  return [
    `수업 제목: ${input.title}`,
    `과목: ${input.subject || '미지정'} / 학년: ${input.grade || '미지정'}`,
    `목표 영상 길이: ${input.durationMin}분 (${input.durationMin * 60}초)`,
    `설명 방식: ${style}`,
    '',
    '수업 자료:',
    '"""',
    input.sourceText.slice(0, 14000),
    '"""',
    '',
    `위 자료로 ${input.durationMin}분짜리 수업 영상의 장면 JSON을 만들어 주세요.`,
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
    const keyPoints = (Array.isArray(o.keyPoints) ? o.keyPoints : [])
      .map((p) => str(p, 70)).filter(Boolean).slice(0, 5);
    const est = narration ? Math.ceil(narration.replace(/\s/g, '').length / 5) : 12;
    out.push({
      title,
      badge: str(o.badge, 12) || '수업',
      layout: LAYOUTS.includes(o.layout as Layout) ? o.layout as Layout : 'bullets',
      keyPoints: keyPoints.length ? keyPoints : (narration ? [str(narration.split(/[.!?。]/)[0], 60)] : []),
      visualNote: str(o.visualNote, 60),
      narration: narration || `${title}에 대해 알아봅니다.`,
      avatarMood: MOODS.includes(o.avatarMood as Mood) ? o.avatarMood as Mood : 'explain',
      durationSec: clampInt(o.durationSec, 6, 40, Math.min(24, Math.max(8, est))),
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
      error: 'AI 영상 구성은 로그인이 필요합니다. 로그인 없이도 샘플 자료로 편집·미리보기·영상 만들기를 체험할 수 있어요.',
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
  const maxTokens = Math.min(6000, 900 + durationMin * 900);
  const messages = [{ role: 'user' as const, content: userPrompt(input) }];

  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const started = Date.now();
    try {
      const ai = await askHubAi({
        system: systemPrompt(),
        messages,
        model: 'gemini:gemini-2.5-flash',
        max_tokens: maxTokens,
        temperature: attempt === 0 ? 0.7 : 0.3,
        response_mime_type: 'application/json',
      });
      const { scenes, totalSec } = normalizeScenes(parseJsonLoose(ai.text), durationMin);
      console.log(FN, 'generate ok', { attempt, scenes: scenes.length, totalSec, ms: Date.now() - started, tokens: ai.tokens.total });
      return json(req, 200, {
        ok: true, scenes, total_sec: totalSec,
        meta: { model: ai.model || 'gemini:gemini-2.5-flash', provider: ai.provider, tokens: ai.tokens, attempt, ms: Date.now() - started },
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

// ───────────────────────────── 음성 합성 (TTS) ─────────────────────────────
type TtsResult = { bytes: Uint8Array; provider: string };

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** 긴 글을 문장 경계에서 잘라 조각으로 나눈다 (조각마다 MP3 하나) */
export function splitForTts(text: string, limit = 170): string[] {
  const clean = String(text ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.split(/(?<=[.!?。！？])\s+|(?<=다\.)\s*/).map((s) => s.trim()).filter(Boolean);
  const out: string[] = [];
  let cur = '';
  const push = () => { if (cur.trim()) out.push(cur.trim()); cur = ''; };
  for (const s of sentences) {
    if (s.length > limit) {
      // 너무 긴 문장은 쉼표·띄어쓰기 기준으로 더 자른다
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

/** 마이크로소프트 Edge 의 신경망 TTS (키 없이 WebSocket) — 막히면 예외 */
async function edgeTts(chunk: string, voice = 'ko-KR-SunHiNeural', rate = '+0%'): Promise<Uint8Array> {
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
      const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='ko-KR'><voice name='${voice}'><prosody rate='${rate}' pitch='+0Hz'>${chunk.replace(/[<>&]/g, ' ')}</prosody></voice></speak>`;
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

async function ttsOnce(chunk: string, voice: string, provider: string): Promise<TtsResult> {
  if (provider === 'edge') return { bytes: await edgeTts(chunk, voice), provider: 'edge' };
  if (provider === 'google') return { bytes: await googleTts(chunk), provider: 'google' };
  // auto: 구글 → 엣지
  try { return { bytes: await googleTts(chunk), provider: 'google' }; }
  catch (e) { console.error(FN, 'google tts fail', (e as Error).message); }
  return { bytes: await edgeTts(chunk, voice), provider: 'edge' };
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
  const voice = /^ko-KR-[A-Za-z]+Neural$/.test(String(b.voice ?? '')) ? String(b.voice) : 'ko-KR-SunHiNeural';
  const provider = ['auto', 'google', 'edge'].includes(String(b.provider)) ? String(b.provider) : 'auto';
  if (text.replace(/\s/g, '').length < 1) return json(req, 400, { error: '읽을 글(text)이 없습니다.' });

  const chunks = splitForTts(text, 170).slice(0, 8);
  if (!chunks.length) return json(req, 400, { error: '읽을 글(text)이 없습니다.' });
  const started = Date.now();
  const parts: string[] = [];
  let used = '';
  for (const c of chunks) {
    try {
      const r = await ttsOnce(c, voice, provider);
      used = r.provider;
      parts.push(toBase64(r.bytes));
    } catch (e) {
      console.error(FN, 'tts fail', (e as Error).message);
      return json(req, 200, { ok: false, fallback: 'browser', error: '서버 음성 합성을 쓰지 못했습니다.', tried: chunks.length });
    }
  }
  console.log(FN, 'tts ok', { provider: used, parts: parts.length, ms: Date.now() - started, chars: text.length });
  return json(req, 200, { ok: true, mime: 'audio/mpeg', provider: used, parts, parts_count: parts.length, ms: Date.now() - started });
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
    if (path === '/tts' && req.method === 'POST') return await tts(req);
    return json(req, 404, { error: '없는 경로입니다.' });
  } catch (e) {
    console.error(FN, (e as { code?: string })?.code ?? '', (e as Error)?.message ?? e);
    return json(req, 500, { error: '서버 오류가 났습니다.', code: (e as { code?: string })?.code });
  }
});
