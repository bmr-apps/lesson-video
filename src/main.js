// 별무리 비디오 — 수업 자료 → AI 슬라이드·대본·아바타·음성 수업 영상
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './style.css';
import { applyAppInfo } from './app-info.js';
import { loginWithGoogle, logout, onUserChange } from './auth.js';
import { local } from './store.js';
import { AVATARS, AVATAR_BY_ID, avatarOf, loadAvatarImages } from './avatar.js';
import { drawFrame, sentenceAt, onSceneImageReady } from './render.js';
import {
  DURATIONS, STYLES, LAYOUT_OPTIONS, MOOD_OPTIONS, DIAGRAM_OPTIONS, SAMPLE, SAMPLE_SCENES,
  SCENE_MIN_SEC, SCENE_MAX_SEC, buildLocalScenes, charsOf, estSec, newScene, totalSec,
} from './scenes.js';
import { AudioEngine, VoiceBank, engineLabel } from './audio.js';
import { buildSegments, recordVideo, runTimeline, scheduleAudio } from './player.js';
import { fastMp4Available, renderMp4, FPS } from './mp4.js';
import { generateScenes, illustrateScene, saveProject, listProjects, loadProject, deleteProject, checkHealth } from './api.js';
import { readTextFile } from './pdftext.js';
import fixWebmDuration from 'fix-webm-duration';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  step: 1,
  user: null,
  scenes: [],
  selected: 0,
  source: '',
  projectId: null,
  meta: { title: '', subject: '', grade: '', durationMin: 3, style: 'friendly', avatar: 'teacher', tone: 0, speed: 1, illustration: false },
  playing: false,
  cancel: false,
  rec: null,
  health: null,
};

let engine = null;
let bank = null;
let player = null;        // 미리보기 정지 함수
let heroScene = null;
let heroRaf = 0;
let draftTimer = 0;
let renderQueued = false;
let saveTimer = 0;
let voiceRefresh = 0;

// ────────────────────────── 작은 도우미 ──────────────────────────
const fmt = (sec) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const dateLabel = (iso) => {
  try {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch { return ''; }
};
let toastTimer = 0;
function toast(msg, bad = false, ms = 3600) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.toggle('bad', bad);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}
const avatarId = () => state.meta.avatar;
const detuneOf = () => Number(state.meta.tone) || 0;
const rateOf = () => Number(state.meta.speed) || 1;
const subtitlesOn = () => $('#chk-sub').checked;
const metaLine = () => [state.meta.subject, state.meta.grade].filter(Boolean).join(' · ');

function ensureEngine() {
  if (!engine) {
    engine = new AudioEngine();
    bank = new VoiceBank(engine);
    bank.setUser(!!state.user);
  }
  return engine;
}

// ────────────────────────── 화면 채우기 ──────────────────────────
function buildControls() {
  const styleSel = $('#in-style');
  for (const s of STYLES) {
    const o = document.createElement('option');
    o.value = s.id; o.textContent = s.label;
    styleSel.append(o);
  }
  const chips = $('#dur-chips');
  for (const d of DURATIONS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `chip-btn${d.min === state.meta.durationMin ? ' on' : ''}`;
    b.dataset.dur = String(d.min);
    b.innerHTML = '';
    const strong = document.createElement('strong');
    strong.textContent = d.label;
    const small = document.createElement('small');
    small.textContent = d.desc;
    b.append(strong, small);
    chips.append(b);
  }
  const cards = $('#avatar-cards');
  for (const a of AVATARS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `avatar-card${a.id === state.meta.avatar ? ' on' : ''}`;
    b.dataset.avatar = a.id;
    const pic = document.createElement('img');
    pic.src = a.img;
    pic.alt = a.name;
    pic.loading = 'eager';
    pic.width = 84;
    pic.height = 84;
    const name = document.createElement('b'); name.textContent = a.name;
    const desc = document.createElement('small'); desc.textContent = a.desc;
    b.append(pic, name, desc);
    cards.append(b);
  }
  const lay = $('#ed-layout');
  for (const l of LAYOUT_OPTIONS) { const o = document.createElement('option'); o.value = l.id; o.textContent = l.label; lay.append(o); }
  const mood = $('#ed-mood');
  for (const m of MOOD_OPTIONS) { const o = document.createElement('option'); o.value = m.id; o.textContent = m.label; mood.append(o); }
  const dia = $('#ed-dia-type');
  for (const d of DIAGRAM_OPTIONS) { const o = document.createElement('option'); o.value = d.id; o.textContent = d.label; dia.append(o); }
}

function syncMetaInputs() {
  $('#in-title').value = state.meta.title;
  $('#in-subject').value = state.meta.subject;
  $('#in-grade').value = state.meta.grade;
  $('#in-style').value = state.meta.style;
  $('#in-tone').value = String(state.meta.tone);
  $('#in-speed').value = String(state.meta.speed);
  $('#in-source').value = state.source;
  $('#src-count').textContent = `${charsOf(state.source)}자`;
  $('#chk-illust').checked = Boolean(state.meta.illustration);
  $$('#dur-chips .chip-btn').forEach((b) => b.classList.toggle('on', Number(b.dataset.dur) === state.meta.durationMin));
  $$('.avatar-card').forEach((b) => b.classList.toggle('on', b.dataset.avatar === state.meta.avatar));
}

const metaFromInputs = () => ({
  title: $('#in-title').value.trim(),
  subject: $('#in-subject').value.trim(),
  grade: $('#in-grade').value.trim(),
  durationMin: state.meta.durationMin,
  style: $('#in-style').value,
  avatar: state.meta.avatar,
  tone: Number($('#in-tone').value),
  speed: Number($('#in-speed').value),
  illustration: $('#chk-illust').checked,
});
function captureMeta() {
  state.meta = { ...state.meta, ...metaFromInputs() };
  state.source = $('#in-source').value;
}

// ────────────────────────── 단계 이동 ──────────────────────────
function goStep(n) {
  if (n > 1 && !state.scenes.length) { toast('먼저 수업 자료로 영상 구성을 만들어 주세요.'); return; }
  state.step = n;
  $('.hero').hidden = n !== 1;
  for (const i of [1, 2, 3]) {
    $(`#panel-${i}`).hidden = i !== n;
  }
  $$('#stepper .step').forEach((b) => {
    const k = Number(b.dataset.go);
    b.classList.toggle('on', k === n);
    b.classList.toggle('done', k < n);
  });
  if (n === 1) startHero();
  else stopHero();
  if (n === 2) { renderSceneList(); syncEditor(); scheduleRender(); ensureVoices(); }
  if (n === 3) { updateSummary(); }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ────────────────────────── 장면 목록·편집 ──────────────────────────
function sceneListVoice(s) {
  if (!bank) return '';
  const st = bank.status(s, avatarId());
  return st === 'ready' ? 'ok' : st === 'failed' ? 'no' : 'idle';
}

function renderSceneList() {
  const ol = $('#scene-list');
  ol.textContent = '';
  state.scenes.forEach((s, i) => {
    const li = document.createElement('li');
    li.className = `scene-item${i === state.selected ? ' on' : ''}`;
    li.dataset.i = String(i);
    li.tabIndex = 0;
    const num = document.createElement('span'); num.className = 'num'; num.textContent = String(i + 1);
    const body = document.createElement('div'); body.className = 'body';
    const t = document.createElement('div'); t.className = 't'; t.textContent = s.title;
    const m = document.createElement('div'); m.className = 'm';
    const lay = document.createElement('span'); lay.className = 'lay';
    lay.textContent = LAYOUT_OPTIONS.find((l) => l.id === s.layout)?.label ?? s.layout;
    const dur = document.createElement('span'); dur.textContent = `${s.durationSec}초`;
    const v = document.createElement('span');
    const vs = sceneListVoice(s);
    v.textContent = vs === 'ok' ? '🔊 음성' : vs === 'no' ? '음성 없음' : '음성 대기';
    if (vs === 'ok') v.className = 'voice-ok'; else if (vs === 'no') v.className = 'voice-no';
    m.append(lay, dur, v);
    body.append(t, m);
    li.append(num, body);
    li.addEventListener('click', () => selectScene(i));
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectScene(i); } });
    ol.append(li);
  });
  $('#scene-count').textContent = String(state.scenes.length);
}

function selectScene(i, { scroll = false } = {}) {
  if (player) stopPreview();
  state.selected = Math.max(0, Math.min(state.scenes.length - 1, i));
  renderSceneList();
  syncEditor();
  scheduleRender();
  if (scroll) {
    const el = $$('#scene-list .scene-item')[state.selected];
    el?.scrollIntoView({ block: 'nearest' });
  }
}

function syncEditor() {
  const s = state.scenes[state.selected];
  const ed = $('#editor');
  if (!s) { ed.hidden = true; return; }
  ed.hidden = false;
  $('#ed-index').textContent = String(state.selected + 1);
  $('#ed-title').value = s.title;
  $('#ed-badge').value = s.badge;
  $('#ed-layout').value = s.layout;
  $('#ed-mood').value = s.avatarMood;
  $('#ed-dur').value = String(s.durationSec);
  $('#ed-points').value = s.keyPoints.join('\n');
  $('#ed-script').value = s.narration;
  $('#ed-visual').value = s.visualNote;
  $('#ed-script-info').textContent = `${charsOf(s.narration)}자 · 약 ${estSec(s.narration)}초`;
  syncDiagramEditor(s);
}

function ensureDiagram(s) {
  if (!s.diagram) s.diagram = { type: 'cards', title: '', highlight: '', question: '', options: [], answer: 'A', explanation: '', items: [] };
  return s.diagram;
}

/** 도해 편집 칸 — 종류에 따라 보이는 칸이 달라진다 */
function diagramLines(d) {
  if (!d) return '';
  return (d.items ?? []).map((it) => {
    const extra = Array.isArray(it.points) && it.points.length ? ` | ${it.points.join(' · ')}` : '';
    return `${it.label ?? ''} | ${it.value ?? ''}${it.note ? ` | ${it.note}` : ''}${extra}`;
  }).join('\n');
}
function parseDiagramLines(text) {
  return String(text ?? '').split('\n').map((line) => {
    const cols = line.split('|').map((x) => x.trim());
    if (!line.trim()) return null;
    const [label = '', value = '', note = ''] = cols;
    const points = note.includes('·') ? note.split('·').map((x) => x.trim()).filter(Boolean) : [];
    return { label, value, note: points.length ? '' : note, ...(points.length ? { points } : {}) };
  }).filter(Boolean).slice(0, 4);
}
function syncDiagramEditor(s) {
  const d = s.diagram;
  $('#ed-dia-type').value = d?.type ?? 'cards';
  $('#ed-dia-highlight').value = d?.highlight ?? '';
  $('#ed-dia-items').value = diagramLines(d);
  $('#ed-dia-question').value = d?.question ?? '';
  $('#ed-dia-options').value = (d?.options ?? []).join('\n');
  $('#ed-dia-answer').value = d?.answer || 'A';
  $('#ed-dia-explanation').value = d?.explanation ?? '';
  $('#ed-dia-callout').hidden = (d?.type ?? 'cards') !== 'callout';
  $('#ed-dia-quiz').hidden = (d?.type ?? 'cards') !== 'quiz';
}

function touchScene() {
  scheduleRender();
  renderSceneList();
  scheduleDraft();
  if (state.step === 3) updateSummary();
}

function invalidateAudio(s) {
  if (!bank) return;
  bank.map.delete(bank.key(s, avatarId()));
  bank.fails.delete(bank.key(s, avatarId()));
  updateVoiceState();
}

// ────────────────────────── 캔버스 그리기 ──────────────────────────
function paint(p = 0, opts = {}) {
  const canvas = $('#stage');
  const s = state.scenes[state.selected];
  if (!s) return;
  const total = totalSec(state.scenes);
  const before = state.scenes.slice(0, state.selected).reduce((n, x) => n + x.durationSec, 0);
  drawFrame(canvas.getContext('2d'), {
    scene: s, index: state.selected, total: state.scenes.length,
    avatar: state.meta.avatar, mood: s.avatarMood,
    mouth: opts.mouth ?? 0.12, blink: opts.blink ?? 0,
    t: opts.t ?? 0.6, p: opts.p ?? 0.99, tScene: 2,
    subtitleOn: subtitlesOn(), subtitle: subtitlesOn() ? sentenceAt(s.narration, opts.sub ?? 0.3) : '',
    overall: (before + s.durationSec * p) / Math.max(1, total),
    metaLine: metaLine(), agenda: state.scenes.slice(1, 4).map((x) => x.title),
  });
  $('#play-time').textContent = `${state.selected + 1} / ${state.scenes.length} · ${fmt(total)}`;
  $('#tl-fill').style.width = `${Math.round(((before + s.durationSec * p) / Math.max(1, total)) * 100)}%`;
}

function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; paint(0); });
}

// ────────────────────────── 히어로 예시 화면 ──────────────────────────
function startHero() {
  if (heroRaf) return;
  const canvas = $('#hero-canvas');
  if (!heroScene) heroScene = newScene(SAMPLE_SCENES[0]);
  const ctx = canvas.getContext('2d');
  const loop = (ts) => {
    heroRaf = requestAnimationFrame(loop);
    if (state.step !== 1) { stopHero(); return; }
    const t = ts / 1000;
    const p = (t % 10) / 10;
    drawFrame(ctx, {
      scene: heroScene, index: 0, total: 4, avatar: 'teacher', mood: 'happy',
      mouth: 0.18 + 0.5 * Math.abs(Math.sin(t * 4.4)), blink: (t % 3.3) < 0.12 ? 1 : 0,
      t, p: Math.min(0.95, p), subtitleOn: true,
      subtitle: sentenceAt(heroScene.narration, p), overall: p, metaLine: '과학 · 중학교 2학년',
      agenda: SAMPLE_SCENES.slice(1, 4).map((x) => x.title),
    });
  };
  heroRaf = requestAnimationFrame(loop);
}
function stopHero() { if (heroRaf) cancelAnimationFrame(heroRaf); heroRaf = 0; }

// ────────────────────────── 음성 준비 ──────────────────────────
function updateVoiceState() {
  if (!state.scenes.length) return;
  const el = $('#voice-state');
  if (!bank) { el.textContent = '음성 준비 전'; el.className = 'voice-state'; return; }
  const av = avatarId();
  const statuses = state.scenes.map((s) => {
    const st = bank.status(s, av);
    return st === 'idle' && bank.serverDown ? 'failed' : st;
  });
  const ready = statuses.filter((x) => x === 'ready').length;
  const failed = statuses.filter((x) => x === 'failed').length;
  const why = bank.blockReason();
  if (ready + failed < state.scenes.length) {
    el.textContent = `음성 준비 중 ${ready}/${state.scenes.length}…`;
    el.className = 'voice-state';
  } else if (ready === 0) {
    el.textContent = why === 'guest'
      ? '손님 · 브라우저 음성으로 미리 들어요 (영상은 자막+효과음 · 로그인하면 Gemini 음성)'
      : why === 'paused'
        ? '서버 음성이 잠시 쉬는 중 · 브라우저 음성+자막으로 대신해요'
        : '서버 음성을 받지 못했어요 · 브라우저 음성+자막으로 대신해요';
    el.className = 'voice-state warn';
  } else if (failed) {
    el.textContent = `${voiceEngineName()} ${ready}개 · 나머지 ${failed}개는 브라우저 음성(미리듣기)+자막`;
    el.className = 'voice-state ok';
  } else {
    el.textContent = `음성 준비 완료 · ${ready}/${state.scenes.length} · ${voiceEngineName()}`;
    el.className = 'voice-state ok';
  }
  renderSceneList();
  if (state.step === 3) updateSummary();
}

/** 지금 쓰는 음성 엔진 이름 (화면 표시용) — 섞여 있으면 '엔진 N개 · 엔진 M개' */
function voiceEngineName() {
  if (!bank) return '확인 중';
  const counts = bank.engineCounts(state.scenes, avatarId());
  if (!counts.size) return '확인 중';
  const parts = [...counts].map(([p, n]) => `${engineLabel(p) || p}${counts.size > 1 ? ` ${n}개` : ''}`);
  return parts.join(' · ');
}

async function ensureVoices({ retry = false } = {}) {
  if (!state.scenes.length) return;
  const e = ensureEngine();
  await e.resume();
  bank.setUser(!!state.user);
  if (bank.canUseServer()) $('#voice-state').textContent = '음성 준비 중…';
  await bank.prepare(state.scenes, avatarId(), {
    retry,
    onProgress: () => updateVoiceState(),
    shouldStop: () => state.step !== 2 && state.step !== 3,
  });
  updateVoiceState();
}

// ────────────────────────── 미리보기 재생 ──────────────────────────
function setPlayLabel(playing) {
  const b = $('#btn-play');
  b.textContent = playing ? '■ 정지' : '▶ 재생';
  b.classList.toggle('playing', playing);
}

// 서버 음성이 없는 장면은 브라우저 음성(Web Speech)으로 들려준다 (미리보기 전용 · 녹화에는 들어가지 않음)
function speakFallback(scene, signal) {
  try {
    if (!('speechSynthesis' in window) || !scene?.narration) return;
    if (signal === 'stop') { speechSynthesis.cancel(); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(scene.narration);
    u.lang = 'ko-KR';
    const ko = speechSynthesis.getVoices?.().find((v) => /^ko/i.test(v.lang));
    if (ko) u.voice = ko;
    u.rate = Math.min(2, Math.max(0.5, rateOf()));
    speechSynthesis.speak(u);
  } catch { /* 지원하지 않는 브라우저 */ }
}

async function playPreview() {
  if (state.playing) { stopPreview(); return; }
  if (!state.scenes.length) return;
  const e = ensureEngine();
  await e.resume();
  e.setMonitor(true);
  bank.setUser(!!state.user);
  // 고친 장면처럼 아직 음성이 없는 곳이 있으면 (로그인 상태에서만) 먼저 받는다 — 손님은 브라우저 음성
  if (bank.canUseServer() && state.scenes.some((s) => bank.status(s, avatarId()) === 'idle')) await ensureVoices();
  if (state.playing) return;
  const { segs, total } = buildSegments(state.scenes, { bank, avatar: avatarId(), rate: rateOf() });
  const from = state.selected;
  const startAt = segs[from].start;
  scheduleAudio(e, segs.slice(from), { bank, avatar: avatarId(), rate: rateOf(), detune: detuneOf(), startAt });
  state.playing = true;
  setPlayLabel(true);
  player = runTimeline({
    canvas: $('#stage'), segs, total, startAt, engine: e,
    subtitleOn: subtitlesOn(), avatar: state.meta.avatar, metaLine: metaLine(),
    onScene: (i) => {
      if (i !== state.selected) { state.selected = i; renderSceneList(); syncEditor(); }
      const sc = state.scenes[i];
      if (sc && !bank?.get(sc, avatarId())?.parts?.length) speakFallback(sc);
    },
    onProgress: (ratio, i) => {
      $('#tl-fill').style.width = `${Math.round(ratio * 100)}%`;
      $('#play-time').textContent = `${i + 1} / ${segs.length} · ${fmt(total * ratio)} / ${fmt(total)}`;
    },
    onDone: () => {
      state.playing = false; setPlayLabel(false); player = null;
      speakFallback(null, 'stop');
      state.selected = 0; renderSceneList(); syncEditor(); paint(0);
    },
  });
}

function stopPreview() {
  if (player) player();
  speakFallback(null, 'stop');
  player = null;
  state.playing = false;
  setPlayLabel(false);
  engine?.stopAll();
}

// ────────────────────────── 구성 만들기 ──────────────────────────
function setScenes(scenes, { keepSelection = false } = {}) {
  state.scenes = scenes.map((s) => newScene(s));
  if (!keepSelection) state.selected = 0;
  state.selected = Math.min(state.selected, state.scenes.length - 1);
  if (bank) bank.reset();
  renderSceneList(); syncEditor(); scheduleRender(); updateSummary(); scheduleDraft();
}

function setGenProgress(show, ratio = 0, text = '') {
  $('#gen-progress').hidden = !show;
  $('#gen-bar').style.width = `${Math.round(ratio * 100)}%`;
  if (text) $('#gen-status').textContent = text;
}

/** 삽화 옵션을 켤 때 한 번 안내 */
function confirmIllustOnce() {
  if (!state.meta.illustration || !state.user) return;
  if (local.get('illustNoticed', false)) return;
  local.set('illustNoticed', true);
  toast('[AI 구성 만들기]를 누르면 핵심 장면 3곳에 수업 삽화를 그려 넣어요.', false, 4600);
}

/** AI 삽화를 16:10 썸네일(JPEG data URL)로 줄인다 */
function shrinkImage(dataUrl, W = 560, H = 400) {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = W; c.height = H;
        const g = c.getContext('2d');
        g.fillStyle = '#fbfaf5';
        g.fillRect(0, 0, W, H);
        const s = Math.max(W / im.width, H / im.height);
        g.drawImage(im, (W - im.width * s) / 2, (H - im.height * s) / 2, im.width * s, im.height * s);
        resolve(c.toDataURL('image/jpeg', 0.82));
      } catch { resolve(''); }
    };
    im.onerror = () => resolve('');
    im.src = dataUrl;
  });
}

/**
 * 핵심 장면에 수업 삽화를 붙인다 (로그인 + 옵션 켜짐).
 * 허브가 아직 그림 생성을 지원하지 않으면 한 번만 알리고 조용히 생략한다.
 */
// '허브가 그림 생성을 아직 모른다(404·405)'만 24시간 기억한다. (키에 버전을 붙여, 예전 로직이 남긴 표시는 무시)
const ILLUST_FLAG = 'illustUnsupportedUntil.v2';

async function addIllustrations(scenes) {
  if (!state.user || !state.meta.illustration || !scenes?.length) return;
  local.remove('illustUnsupportedUntil');   // 예전 로직이 일시 오류에도 24시간 꺼 두던 표시를 지운다
  const skipUntil = Number(local.get(ILLUST_FLAG, 0)) || 0;
  if (skipUntil > Date.now()) return;
  const picks = [scenes[0], ...scenes.slice(1).filter((s) => s.layout !== 'quiz' && s.layout !== 'summary').slice(0, 2)]
    .filter(Boolean).slice(0, 3);
  let done = 0;
  for (const sc of picks) {
    setGenProgress(true, 0.9 + 0.09 * (done / picks.length), `수업 삽화 그리는 중 ${done + 1}/${picks.length}…`);
    const j = await illustrateScene({
      title: sc.title,
      visualNote: sc.visualNote,
      prompt: `Classroom slide illustration for a lesson titled "${sc.title}". ${sc.visualNote || ''}`.trim(),
    });
    if (!j?.ok) {
      if (j?.unsupported) {
        local.set(ILLUST_FLAG, Date.now() + 24 * 60 * 60 * 1000);
        toast(`AI 삽화는 지금 허브에서 쓸 수 없어 생략했어요. (${j.reason || '미지원'})`, false, 5200);
      } else {
        // 한도·일시 오류 — 기억하지 않는다. 잠시 뒤 [✨ AI로 다시]로 다시 시도하면 된다
        toast(`삽화를 ${done ? '일부만' : '아직'} 넣지 못했어요. ${j?.reason || ''} 잠시 뒤 [✨ AI로 다시]로 다시 시도해 보세요.`.trim(), true, 6500);
      }
      break;
    }
    const small = await shrinkImage(j.data_url);
    if (small) { sc.image = small; done++; renderSceneList(); scheduleRender(); }
  }
  if (done) {
    toast(`수업 삽화 ${done}장을 넣었어요.`, false, 4200);
    syncEditor(); scheduleRender(); scheduleDraft();
  }
}

async function runGenerate() {
  captureMeta();
  if (!state.meta.title) { $('#in-title').focus(); toast('수업 제목을 먼저 적어 주세요.'); return false; }
  if (charsOf(state.source) < 30) { $('#in-source').focus(); toast('수업 자료를 30자 이상 넣어 주세요.'); return false; }
  const btn = $('#btn-generate');
  btn.disabled = true;
  setGenProgress(true, 0.12, state.user ? 'AI가 자료를 읽고 있어요…' : '간이 구성으로 장면을 만드는 중…');
  try {
    let scenes = null;
    let note = '';
    if (state.user) {
      try {
        const res = await generateScenes({
          title: state.meta.title, subject: state.meta.subject, grade: state.meta.grade,
          durationMin: state.meta.durationMin, style: state.meta.style, sourceText: state.source,
        });
        scenes = res.scenes;
        const meta = res.meta ?? {};
        note = `AI 구성 · ${meta.model || 'Gemini'} · ${scenes.length}장면`;
        setGenProgress(true, 0.9, 'AI가 만든 장면을 정리하고 있어요…');
      } catch (err) {
        toast(err?.message || 'AI 구성에 실패해 간이 구성으로 만들었어요.', true, 5000);
      }
    }
    if (!scenes) {
      scenes = buildLocalScenes({ ...state.meta, sourceText: state.source });
      note = state.user ? '간이 구성(규칙 기반)' : '간이 구성 · 로그인하면 AI가 만듭니다';
    }
    setScenes(scenes);
    if (state.user && state.meta.illustration) await addIllustrations(state.scenes);
    $('#gen-hint').textContent = `방금 만든 구성: ${note}. 장면 편집에서 고칠 수 있어요.`;
    setGenProgress(true, 1, '완성! 장면 편집으로 이동합니다.');
    goStep(2);
    return true;
  } finally {
    btn.disabled = false;
    setTimeout(() => setGenProgress(false), 900);
  }
}

function loadSample() {
  state.meta = {
    ...state.meta, title: SAMPLE.meta.title, subject: SAMPLE.meta.subject,
    grade: SAMPLE.meta.grade, durationMin: SAMPLE.meta.durationMin, style: SAMPLE.meta.style, avatar: SAMPLE.meta.avatar,
  };
  state.source = SAMPLE.text;
  syncMetaInputs();
  setScenes(SAMPLE_SCENES.map((s) => newScene(s)));
  toast('예시 수업(광합성)으로 장면을 만들었어요. 구어체 대본과 인물 강사를 바로 확인해 보세요.');
  goStep(2);
}

// ────────────────────────── 영상 만들기 ──────────────────────────
function ensureResultUI() {
  const box = $('#video-box');
  const el = box.querySelector('video');
  return el;
}

async function makeVideo() {
  if (!state.scenes.length) { toast('장면이 없습니다.'); return; }
  if (state.rec?.url) { toast('이미 만든 영상이 있어요. [다시 만들기]를 눌러 새로 만들 수 있어요.'); return; }
  if (state.playing) stopPreview();
  const e = ensureEngine();
  await e.resume();
  bank.setUser(!!state.user);
  // 아직 없거나, 앞서 실패했어도 서버를 다시 쓸 수 있으면 한 번 더 시도한다
  if (state.scenes.some((s) => { const st = bank.status(s, avatarId()); return st === 'idle' || (st === 'failed' && bank.canUseServer()); })) {
    $('#rec-status').textContent = '음성을 준비하고 있어요…';
    $('#rec-progress').hidden = false;
    await ensureVoices({ retry: true });
  }
  const { segs, total } = buildSegments(state.scenes, { bank, avatar: avatarId(), rate: rateOf() });
  const hasAudio = segs.some((s) => s.audioDur > 0);
  // 서버 음성이 없는 장면은 영상에 자막+알림음만 들어간다 (브라우저 음성은 영상 파일에 담을 수 없다) — 미리 분명히 알린다
  const noVoice = segs.filter((s) => !(s.audioDur > 0)).length;
  const why = bank.blockReason();
  const voiceNote = noVoice === 0 ? ''
    : `${noVoice === segs.length ? '모든' : `${noVoice}개`} 장면은 서버 음성이 없어 자막+알림음으로 만들어요. (브라우저 음성은 영상 파일에 담을 수 없어요${why === 'guest' ? ' · 로그인하면 Gemini 음성이 들어가요' : why === 'paused' ? ' · 서버 음성이 잠시 쉬는 중이라 조금 뒤 다시 만들면 들어갈 수 있어요' : ''})`;
  if (voiceNote) toast(voiceNote, false, 7000);
  const fast = fastMp4Available();
  e.setMonitor(false);
  state.cancel = false;
  $('#btn-record').disabled = true;
  $('#btn-cancel').hidden = false;
  $('#rec-progress').hidden = false;
  $('#rec-bar').classList.remove('full');
  $('#rec-bar').style.width = '0%';
  $('#rec-status').textContent = fast
    ? '고속 MP4로 만들고 있어요… (기다리지 않고 바로 인코딩합니다)'
    : (hasAudio ? '영상을 만들고 있어요…' : '음성 없이 자막·효과음으로 만들고 있어요…');
  if (voiceNote) $('#rec-status').textContent += ` ${voiceNote}`;
  const startedAt = Date.now();
  const stage = $('#stage');
  const stageHome = stage?.parentNode;
  const stageNext = stage?.nextSibling ?? null;
  if (stage && $('#video-box')) { $('#video-box').textContent = ''; $('#video-box').append(stage); }
  try {
    let blob = null;
    let ms = 0;
    let quiet = false;
    if (fast) {
      const res = await renderMp4({
        canvas: $('#stage'), segs, total, avatar: state.meta.avatar, bank,
        subtitleOn: subtitlesOn(), metaLine: metaLine(), rate: rateOf(), detune: detuneOf(), fps: FPS,
        agenda: state.scenes.slice(1, 4).map((x) => x.title),
        onScene: (i) => { state.selected = i; renderSceneList(); syncEditor(); },
        onProgress: (ratio, d) => {
          $('#rec-bar').style.width = `${Math.round(ratio * 100)}%`;
          $('#rec-status').textContent = `고속 렌더링 ${Math.round(ratio * 100)}% · ${d.frames}/${d.total}프레임 · ${(d.ms / 1000).toFixed(1)}초 지남`;
        },
        shouldStop: () => state.cancel,
      });
      if (res.canceled) { $('#rec-status').textContent = '멈췄어요. [다시 만들기]를 누르면 새로 만들 수 있어요.'; toast('영상 만들기를 멈췄어요.'); return; }
      blob = res.blob;
      ms = res.ms;
      quiet = !res.audioCodec;
      if (quiet && hasAudio) toast('이 브라우저는 음성 인코더가 없어 무음 MP4로 만들었어요. (자막으로 확인)', false, 5200);
    } else {
      const rec = await recordVideo({
        canvas: $('#stage'), segs, total, startAt: 0, engine: e,
        subtitleOn: subtitlesOn(), avatar: state.meta.avatar, metaLine: metaLine(),
        onScene: (i) => { state.selected = i; renderSceneList(); syncEditor(); },
        onProgress: (ratio, i) => {
          $('#rec-bar').style.width = `${Math.round(ratio * 100)}%`;
          const elapsed = (Date.now() - startedAt) / 1000;
          const left = Math.max(0, Math.round(total - ratio * total));
          $('#rec-status').textContent = `영상 만드는 중 ${Math.round(ratio * 100)}% · ${i + 1}/${segs.length}장면 · 남은 시간 약 ${fmt(left)} (${fmt(elapsed)} 지남)`;
        },
        shouldStop: () => state.cancel,
        beforeRun: () => scheduleAudio(e, segs, { bank, avatar: avatarId(), rate: rateOf(), detune: detuneOf(), startAt: 0 }),
      });
      if (state.cancel) { $('#rec-status').textContent = '멈췄어요. [다시 만들기]를 누르면 새로 만들 수 있어요.'; toast('영상 만들기를 멈췄어요.'); return; }
      blob = rec?.blob;
      ms = Date.now() - startedAt;
      if (blob && String(blob.type).includes('webm') && !rec.stopped) {
        try { blob = await fixWebmDuration(blob, Math.round(total * 1000)); } catch { /* 원본 그대로 */ }
      }
      if (fast === false) toast('이 브라우저는 고속 MP4(WebCodecs)를 지원하지 않아 예전 방식으로 만들었어요. 크롬·엣지·안드로이드 크롬에서는 더 빠른 MP4로 만들어져요.', false, 6200);
    }
    if (!blob || blob.size < 1000) throw new Error('영상 파일이 만들어지지 않았어요. 크롬·엣지에서 다시 시도해 주세요.');
    if (state.rec?.url) URL.revokeObjectURL(state.rec.url);
    const url = URL.createObjectURL(blob);
    const isMp4 = String(blob.type).includes('mp4');
    const ext = isMp4 ? 'mp4' : 'webm';
    const name = `${(state.meta.title || '수업영상').replace(/[\\/:*?"<>|]+/g, ' ').trim()}-수업영상.${ext}`;
    state.rec = { url, blob, name };
    const box = $('#video-box');
    box.textContent = '';
    const v = document.createElement('video');
    v.src = url; v.controls = true; v.playsInline = true; v.preload = 'metadata';
    box.append(v);
    const dl = $('#btn-download');
    dl.href = url; dl.download = name;
    $('#result-actions').hidden = false;
    $('#result-tag').hidden = false;
    $('#result-tag').textContent = isMp4 ? (quiet ? 'MP4 · 무음' : 'MP4') : 'WebM';
    const speed = total > 0 ? (total / Math.max(0.5, ms / 1000)).toFixed(1) : '-';
    $('#result-info').textContent = `${(blob.size / 1048576).toFixed(1)}MB · 길이 ${fmt(total)} · 만드는 데 ${(ms / 1000).toFixed(1)}초 (${speed}배 빠름)${voiceNote ? ` · ${voiceNote}` : ''}`;
    $('#rec-bar').classList.add('full');
    $('#rec-status').textContent = (isMp4 ? '완성! .mp4 파일이에요. 아래에서 재생하거나 내려받으세요.' : '완성! 아래에서 재생하거나 내려받으세요.') + (voiceNote ? ` (${noVoice === segs.length ? '음성 없음' : `${noVoice}개 장면 음성 없음`} · 자막+알림음)` : '');
    toast(isMp4 ? `수업 영상(.mp4)이 ${(ms / 1000).toFixed(1)}초 만에 완성됐어요! 🎬` : '수업 영상이 완성됐어요! 🎬', false, 5000);
  } catch (err) {
    toast(err?.message || '영상을 만들지 못했습니다.', true, 6000);
    $('#rec-status').textContent = `실패: ${err?.message || err}`;
  } finally {
    if (stage && stageHome) stageHome.insertBefore(stage, stageNext);
    $('#btn-record').disabled = false;
    $('#btn-cancel').hidden = true;
    e.setMonitor(true);
    state.cancel = false;
    setTimeout(() => { $('#rec-progress').hidden = true; }, 4000);
  }
}

function updateSummary() {
  const total = totalSec(state.scenes);
  $('#sum-title').textContent = state.meta.title || '(제목 없음)';
  $('#sum-scenes').textContent = `${state.scenes.length}장면`;
  $('#sum-length').textContent = `${fmt(total)} (${total}초)`;
  $('#sum-avatar').textContent = avatarOf(state.meta.avatar).name;
  const ready = bank ? state.scenes.filter((s) => bank.status(s, avatarId()) === 'ready').length : 0;
  $('#sum-voice').textContent = ready ? `한국어 음성 ${ready}/${state.scenes.length}` : '음성 준비 전 (자막·효과음으로도 가능)';
  $('#sum-engine').textContent = ready ? voiceEngineName() : '-';
  $('#sum-sub').textContent = subtitlesOn() ? '켜짐' : '꺼짐';
}

// ────────────────────────── 저장·불러오기 ──────────────────────────
function scheduleDraft() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      local.set('draft', { meta: state.meta, scenes: state.scenes, source: state.source, ts: Date.now() });
    } catch { /* 저장 공간 부족 */ }
  }, 700);
}

function restoreDraft() {
  const d = local.get('draft', null);
  if (!d || !Array.isArray(d.scenes) || !d.scenes.length) return false;
  state.meta = { ...state.meta, ...(d.meta ?? {}) };
  state.source = typeof d.source === 'string' ? d.source : '';
  state.scenes = d.scenes.map((s) => newScene(s));
  state.selected = 0;
  syncMetaInputs();
  renderSceneList();
  syncEditor();
  scheduleRender();
  return true;
}

async function refreshProjects() {
  const card = $('#projects-card');
  if (!state.user) { card.hidden = true; return; }
  card.hidden = false;
  try {
    const list = await listProjects();
    const sel = $('#proj-list');
    sel.textContent = '';
    const first = document.createElement('option');
    first.value = ''; first.textContent = list.length ? '불러올 프로젝트를 고르세요' : '저장한 프로젝트가 없어요';
    sel.append(first);
    for (const p of list) {
      const o = document.createElement('option');
      o.value = String(p.id);
      o.textContent = `${p.title} · ${dateLabel(p.updated_at)}`;
      sel.append(o);
    }
  } catch (e) {
    toast(`프로젝트 목록을 읽지 못했어요: ${e.message}`, true);
  }
}

async function doSave() {
  if (!state.user) { toast('저장하려면 구글 로그인이 필요해요.'); return; }
  captureMeta();
  if (!state.scenes.length) { toast('저장할 장면이 없습니다.'); return; }
  try {
    const row = await saveProject({
      id: state.projectId,
      title: state.meta.title || '수업 영상',
      data: { meta: state.meta, scenes: state.scenes, version: 1 },
    });
    state.projectId = row.id;
    toast('내 프로젝트에 저장했어요.');
    refreshProjects();
  } catch (e) {
    toast(`저장에 실패했어요: ${e.message}`, true, 5000);
  }
}

async function doLoad() {
  const id = $('#proj-list').value;
  if (!id) { toast('불러올 프로젝트를 골라 주세요.'); return; }
  try {
    const row = await loadProject(Number(id));
    const data = row.data ?? {};
    state.meta = { ...state.meta, ...(data.meta ?? {}) };
    state.source = data.source ?? state.source;
    state.scenes = (data.scenes ?? []).map((s) => newScene(s));
    if (!state.scenes.length) { toast('이 프로젝트에는 장면이 없어요.', true); return; }
    state.selected = 0;
    state.projectId = row.id;
    if (bank) bank.reset();
    syncMetaInputs();
    toast(`'${row.title}' 프로젝트를 불러왔어요.`);
    goStep(2);
  } catch (e) {
    toast(`불러오지 못했어요: ${e.message}`, true, 5000);
  }
}

async function doDelete() {
  const id = $('#proj-list').value;
  if (!id) { toast('삭제할 프로젝트를 골라 주세요.'); return; }
  try {
    await deleteProject(Number(id));
    if (String(state.projectId) === id) state.projectId = null;
    toast('프로젝트를 삭제했어요.');
    refreshProjects();
  } catch (e) {
    toast(`삭제하지 못했어요: ${e.message}`, true);
  }
}

// ────────────────────────── 파일 불러오기 ──────────────────────────
async function importFile(file) {
  if (!file) return;
  const hint = $('#src-hint');
  const before = hint.textContent;
  try {
    hint.textContent = `${file.name} 읽는 중…`;
    const text = await readTextFile(file);
    const clean = String(text ?? '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (clean.length < 20) { toast('파일에서 글자를 찾지 못했어요. 스캔한 PDF는 글자가 이미지라 읽을 수 없어요.', true, 6000); return; }
    $('#in-source').value = clean.slice(0, 40000);
    state.source = $('#in-source').value;
    $('#src-count').textContent = `${charsOf(state.source)}자`;
  $('#chk-illust').checked = Boolean(state.meta.illustration);
    toast(`${file.name}에서 ${charsOf(clean).toLocaleString()}자를 불러왔어요.`);
    scheduleDraft();
  } catch (e) {
    toast(`파일을 읽지 못했어요: ${e.message}`, true, 6000);
  } finally {
    hint.textContent = before;
  }
}

// ────────────────────────── 로그인 ──────────────────────────
function updateUserUI() {
  const u = state.user;
  $('#who').textContent = u?.email ? u.email : '손님';
  $('#who').title = u?.email ?? '';
  bank?.setUser(!!u);
  if (bank) updateVoiceState();
  $('#btn-login').hidden = !!u;
  $('#btn-logout').hidden = !u;
  const illust = $('#chk-illust');
  illust.disabled = !u;
  if (!u) illust.checked = false;
  $('#illust-hint').textContent = u
    ? 'AI가 핵심 장면에 수업 삽화를 그려 넣습니다 (허브가 지원할 때).'
    : '삽화는 구글 로그인 후 쓸 수 있어요.';
  $('#guest-note').hidden = !!u;
  $('#gen-btn-label').textContent = u ? 'AI로 영상 구성 만들기' : '간이 구성 만들기 (로그인 없이)';
  refreshProjects();
}

// ────────────────────────── 이벤트 연결 ──────────────────────────
function bind() {
  $$('#stepper .step').forEach((b) => b.addEventListener('click', () => goStep(Number(b.dataset.go))));

  $('#in-title').addEventListener('input', () => { captureMeta(); scheduleDraft(); });
  $('#in-subject').addEventListener('input', () => { captureMeta(); scheduleDraft(); });
  $('#in-grade').addEventListener('input', () => { captureMeta(); scheduleDraft(); });
  $('#in-style').addEventListener('change', () => { captureMeta(); scheduleDraft(); });
  $('#in-tone').addEventListener('change', () => { captureMeta(); scheduleDraft(); });
  $('#in-speed').addEventListener('change', () => { captureMeta(); scheduleDraft(); });
  $('#in-source').addEventListener('input', () => {
    state.source = $('#in-source').value;
    $('#src-count').textContent = `${charsOf(state.source)}자`;
  $('#chk-illust').checked = Boolean(state.meta.illustration);
    scheduleDraft();
  });

  $('#dur-chips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip-btn');
    if (!b) return;
    state.meta.durationMin = Number(b.dataset.dur);
    $$('#dur-chips .chip-btn').forEach((x) => x.classList.toggle('on', x === b));
    scheduleDraft();
  });
  $('#avatar-cards').addEventListener('click', (e) => {
    const b = e.target.closest('.avatar-card');
    if (!b) return;
    state.meta.avatar = b.dataset.avatar;
    const av = AVATAR_BY_ID[state.meta.avatar];
    if (av && av.pitch !== undefined) {
      state.meta.tone = av.pitch;
      $('#in-tone').value = String(av.pitch);
    }
    $$('.avatar-card').forEach((x) => x.classList.toggle('on', x === b));
    if (bank) bank.reset();
    updateVoiceState();
    if (state.step === 2) ensureVoices();
    scheduleRender();
    scheduleDraft();
  });

  $('#btn-file').addEventListener('click', () => $('#file-input').click());
  $('#file-input').addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    importFile(f);
  });
  $('#btn-sample').addEventListener('click', () => {
    state.source = SAMPLE.text;
    $('#in-source').value = SAMPLE.text;
    $('#src-count').textContent = `${charsOf(SAMPLE.text)}자`;
    if (!$('#in-title').value) { $('#in-title').value = SAMPLE.meta.title; state.meta.title = SAMPLE.meta.title; }
    scheduleDraft();
    toast('예시 자료(광합성)를 넣었어요. ✨ 버튼을 눌러 구성을 만들어 보세요.');
  });

  $('#btn-generate').addEventListener('click', () => runGenerate());
  $('#btn-demo').addEventListener('click', () => loadSample());

  $('#btn-add').addEventListener('click', () => {
    const s = newScene({ title: '새 장면', badge: '추가', layout: 'bullets', narration: '여기에 설명할 내용을 적어 주세요.', durationSec: 10 });
    state.scenes.splice(state.selected + 1, 0, s);
    state.selected += 1;
    touchScene(); syncEditor(); paint(0);
  });
  $('#scene-list').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    selectScene(state.selected + (e.key === 'ArrowDown' ? 1 : -1), { scroll: true });
  });

  $('#btn-back1').addEventListener('click', () => goStep(1));
  $('#btn-regen').addEventListener('click', async () => {
    captureMeta();
    if (!state.source) { goStep(1); return; }
    await runGenerate();
  });
  $('#btn-play').addEventListener('click', () => playPreview());
  $('#btn-prev').addEventListener('click', () => selectScene(state.selected - 1, { scroll: true }));
  $('#btn-next').addEventListener('click', () => selectScene(state.selected + 1, { scroll: true }));
  $('#chk-sub').addEventListener('change', () => { paint(0); updateSummary(); scheduleDraft(); });
  $('#chk-illust').addEventListener('change', () => {
    state.meta.illustration = $('#chk-illust').checked;
    confirmIllustOnce();
    scheduleDraft();
  });

  // 편집 필드
  const ed = $('#editor');
  ed.addEventListener('input', (e) => {
    const s = state.scenes[state.selected];
    if (!s) return;
    const t = e.target;
    if (t.id === 'ed-title') s.title = t.value;
    else if (t.id === 'ed-badge') s.badge = t.value;
    else if (t.id === 'ed-dur') s.durationSec = Math.min(SCENE_MAX_SEC, Math.max(SCENE_MIN_SEC, Number(t.value) || 8));
    else if (t.id === 'ed-points') s.keyPoints = t.value.split('\n').map((x) => x.trim()).filter(Boolean);
    else if (t.id === 'ed-script') {
      s.narration = t.value;
      const long = charsOf(s.narration) > 8000 ? ' · 음성은 8,000자까지' : '';
      $('#ed-script-info').textContent = `${charsOf(s.narration)}자 · 약 ${estSec(s.narration)}초${long}`;
      invalidateAudio(s);
      clearTimeout(voiceRefresh);
      voiceRefresh = setTimeout(() => {
        if (!bank || !state.scenes[state.selected]) return;
        bank.fetchOne(state.scenes[state.selected], avatarId()).then(() => updateVoiceState());
      }, 3500);
    } else if (t.id === 'ed-visual') s.visualNote = t.value;
    else if (t.id.startsWith('ed-dia-')) {
      const d = ensureDiagram(s);
      if (t.id === 'ed-dia-highlight') d.highlight = t.value;
      else if (t.id === 'ed-dia-items') d.items = parseDiagramLines(t.value);
      else if (t.id === 'ed-dia-question') d.question = t.value;
      else if (t.id === 'ed-dia-options') d.options = t.value.split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 3);
      else if (t.id === 'ed-dia-explanation') d.explanation = t.value;
      else return;
    } else return;
    touchScene();
  });
  ed.addEventListener('change', (e) => {
    const s = state.scenes[state.selected];
    if (!s) return;
    if (e.target.id === 'ed-layout') s.layout = e.target.value;
    else if (e.target.id === 'ed-mood') s.avatarMood = e.target.value;
    else if (e.target.id === 'ed-dur') s.durationSec = Math.min(SCENE_MAX_SEC, Math.max(SCENE_MIN_SEC, Number(e.target.value) || 8));
    else if (e.target.id === 'ed-dia-type') {
      const d = ensureDiagram(s);
      d.type = e.target.value;
      if (!d.items.length && ['cards', 'flow', 'compare'].includes(d.type)) {
        d.items = s.keyPoints.slice(0, 4).map((p) => ({ label: p, value: '', note: '' }));
      }
      if (d.type === 'quiz') {
        if (!d.question) d.question = s.keyPoints[0] || s.title;
        if (!d.options.length) d.options = ['맞습니다', '아닙니다', '다시 생각해 봐요'];
        if (!d.answer) d.answer = 'A';
      }
      if (d.type === 'callout' && !d.highlight) d.highlight = s.keyPoints[0] || s.title;
      $('#ed-dia-callout').hidden = d.type !== 'callout';
      $('#ed-dia-quiz').hidden = d.type !== 'quiz';
      $('#ed-dia-items').value = diagramLines(d);
      $('#ed-dia-highlight').value = d.highlight || '';
      $('#ed-dia-question').value = d.question || '';
      $('#ed-dia-options').value = (d.options || []).join('\n');
      $('#ed-dia-answer').value = d.answer || 'A';
      $('#ed-dia-explanation').value = d.explanation || '';
    } else if (e.target.id === 'ed-dia-answer') ensureDiagram(s).answer = e.target.value;
    else return;
    touchScene(); paint(0);
  });
  ed.addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const i = state.selected;
    if (btn.dataset.move) {
      const to = i + Number(btn.dataset.move);
      if (to < 0 || to >= state.scenes.length) return;
      const [s] = state.scenes.splice(i, 1);
      state.scenes.splice(to, 0, s);
      state.selected = to;
      touchScene(); syncEditor(); paint(0);
    } else if (btn.hasAttribute('data-dup')) {
      const copy = newScene({ ...state.scenes[i], id: undefined, title: `${state.scenes[i].title} (복사)` });
      state.scenes.splice(i + 1, 0, copy);
      state.selected = i + 1;
      touchScene(); syncEditor(); paint(0);
    } else if (btn.hasAttribute('data-del')) {
      if (state.scenes.length <= 1) { toast('장면은 하나 이상 있어야 해요.'); return; }
      state.scenes.splice(i, 1);
      state.selected = Math.max(0, i - 1);
      touchScene(); syncEditor(); paint(0);
    }
  });

  $('#btn-record').addEventListener('click', () => { makeVideo(); });
  $('#btn-cancel').addEventListener('click', () => { state.cancel = true; toast('곧 멈춥니다…'); });
  $('#btn-newtake').addEventListener('click', () => {
    if (state.rec?.url) URL.revokeObjectURL(state.rec.url);
    state.rec = null;
    $('#video-box').textContent = '';
    const p = document.createElement('p'); p.className = 'empty';
    p.textContent = '아직 만든 영상이 없어요.';
    $('#video-box').append(p);
    $('#result-actions').hidden = true;
    $('#result-tag').hidden = true;
    $('#rec-bar').style.width = '0%';
    $('#rec-status').textContent = '영상을 만들고 있어요…';
  });

  $('#btn-save').addEventListener('click', doSave);
  $('#btn-load').addEventListener('click', doLoad);
  $('#btn-delete').addEventListener('click', doDelete);

  $('#btn-login').addEventListener('click', async () => { captureMeta(); scheduleDraft(); await loginWithGoogle(); });
  $('#guest-login').addEventListener('click', () => $('#btn-login').click());
  $('#btn-logout').addEventListener('click', async () => {
    await logout();
    state.user = null;
    state.projectId = null;
    updateUserUI();
    toast('이 앱에서만 로그아웃했어요.');
  });

  $('#btn-help').addEventListener('click', () => $('#help').showModal());
  $('#btn-help-close').addEventListener('click', () => $('#help').close());

  window.addEventListener('beforeunload', (e) => {
    if (state.playing || (state.step === 3 && $('#rec-progress').hidden === false && state.rec === null)) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

// ────────────────────────── 시작 ──────────────────────────
async function boot() {
  await loadAvatarImages();
  onSceneImageReady(() => scheduleRender());
  buildControls();
  bind();
  syncMetaInputs();
  updateUserUI();
  await applyAppInfo(' · 수업 영상 제작기').catch(() => null);
  if (!document.title.includes('수업 영상')) document.title = '별무리 비디오 · 수업 영상 제작기 · BMR APPS';

  if (restoreDraft()) {
    toast('작성 중이던 구성을 불러왔어요. [장면 편집]에서 이어서 하세요.', false, 4500);
  }

  onUserChange((user) => {
    const first = state.user === null && user !== null;
    state.user = user;
    updateUserUI();
    if (first) toast(`${user.email ?? '선생님'} 로그인했어요. AI 구성과 프로젝트 저장을 쓸 수 있어요.`);
  });

  document.fonts?.ready?.then(() => { paint(0); startHero(); }).catch(() => { startHero(); });
  if (state.step === 1) startHero();
  checkHealth().then((h) => { state.health = h; });
}

boot();
