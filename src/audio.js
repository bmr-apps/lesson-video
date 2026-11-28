// 음성 — 서버 TTS(허브 Gemini)를 받아 디코딩하고, 미리보기·녹화에 쓰는 오디오 엔진
// 서버 음성이 없을 때(손님·한도·오류)는 화면이 브라우저 음성(Web Speech)+자막으로 내려갑니다.
import { synthSpeech } from './api.js';

const toBytes = (b64) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

export const ENGINE_LABEL = {
  'gemini-tts': 'Gemini TTS',
};
export const engineLabel = (p) => ENGINE_LABEL[p] ?? '';

export class AudioEngine {
  constructor() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.95;
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.55;
    this.master.connect(this.analyser);
    this.dest = this.ctx.createMediaStreamDestination();
    this.master.connect(this.dest);
    this.speaker = this.ctx.createGain();
    this.speaker.gain.value = 1;
    this.master.connect(this.speaker);
    this.speaker.connect(this.ctx.destination);
    this.sources = [];
    this.buf = new Float32Array(this.analyser.fftSize);
    this.smooth = 0;
    this.playing = false;
  }

  async resume() {
    if (this.ctx.state !== 'running') { try { await this.ctx.resume(); } catch { /* 무시 */ } }
    return this.ctx.state === 'running';
  }

  setMonitor(on) { this.speaker.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.02); }

  /** 지금 들리는 소리의 크기 → 입 벌어짐(0~1) */
  level() {
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i += 2) sum += this.buf[i] * this.buf[i];
    const rms = Math.sqrt(sum / (this.buf.length / 2));
    const v = Math.min(1, Math.max(0, (rms - 0.006) * 9));
    this.smooth = this.smooth * 0.55 + v * 0.45;
    return this.smooth;
  }

  /**
   * 장면 음성을 예약 재생한다.
   * @param {{parts: AudioBuffer[], at: number, rate?: number, detune?: number}[]} list
   */
  scheduleAt(list, lead = 0.08) {
    this.stopAll();
    const base = this.ctx.currentTime + lead;
    for (const item of list) {
      if (!item?.parts?.length) continue;
      const rate = item.rate || 1;
      let t = base + Math.max(0, item.at);
      for (const buffer of item.parts) {
        const src = this.ctx.createBufferSource();
        src.buffer = buffer;
        src.playbackRate.value = rate;
        try { src.detune.value = (item.detune || 0) - 1200 * Math.log2(rate); } catch { /* 구형 브라우저 */ }
        src.connect(this.master);
        src.start(t);
        this.sources.push(src);
        t += buffer.duration / rate;
      }
    }
    this.playing = true;
  }

  stopAll() {
    for (const s of this.sources) { try { s.stop(); } catch { /* 이미 끝남 */ } try { s.disconnect(); } catch { /* 무시 */ } }
    this.sources = [];
    this.playing = false;
    this.smooth = 0;
  }

  /** 장면 전환 효과음 (음성이 없을 때도 영상에 소리가 남도록) */
  chime(at = 0, kind = 'start') {
    const t0 = this.ctx.currentTime + 0.08 + at;
    const notes = kind === 'end' ? [523.25, 659.25, 783.99] : [659.25, 987.77];
    notes.forEach((f, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = f;
      const start = t0 + i * 0.11;
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(0.06, start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0008, start + 0.34);
      osc.connect(g); g.connect(this.master);
      osc.start(start); osc.stop(start + 0.36);
    });
  }

  close() { this.stopAll(); try { this.ctx.close(); } catch { /* 무시 */ } }
}

/** 서버 음성이 막혔을 때 다시 두드리기까지 쉬는 시간(서버가 알려 주는 시각을 넘지 않게 자른다) */
const MAX_PAUSE_MS = 10 * 60_000;
/** 디코딩한 음성을 기억해 두는 최대 장면 수 (같은 글·강사·표정은 다시 받지 않는다) */
const CACHE_MAX = 60;

/** 장면별 음성을 받아 두는 곳 — 같은 글·강사·표정이면 다시 요청하지 않는다 */
export class VoiceBank {
  constructor(engine) {
    this.engine = engine;
    this.map = new Map();         // 키 → { parts, provider, ... }  (최근 사용 순서 = 캐시)
    this.fails = new Set();
    this.serverDown = false;
    this.guest = true;            // 손님은 서버 음성을 쓰지 않는다 (setUser 로 바꾼다)
    this.pauseUntil = 0;          // 이 시각까지는 서버 음성을 부르지 않는다
    this.lastError = '';
  }

  /** 로그인 상태가 바뀌면 불러 준다 */
  setUser(loggedIn) {
    const g = !loggedIn;
    if (g !== this.guest) { this.guest = g; this.reset(); }
  }

  /** 실패 기록만 지운다 (이미 받은 음성은 캐시로 남는다) */
  reset() { this.fails.clear(); this.serverDown = false; this.pauseUntil = 0; this.lastError = ''; }

  canUseServer() { return !this.guest && Date.now() >= this.pauseUntil; }
  /** 서버 음성을 못 쓰는 이유: 'guest' | 'paused' | '' */
  blockReason() { return this.guest ? 'guest' : (Date.now() < this.pauseUntil ? 'paused' : ''); }

  key(scene, avatar) { return `${avatar}|${scene.avatarMood ?? ''}|${scene.narration}`; }

  get(scene, avatar) {
    const k = this.key(scene, avatar);
    const hit = this.map.get(k);
    if (hit) { this.map.delete(k); this.map.set(k, hit); }   // 최근 사용 순서로
    return hit ?? null;
  }

  status(scene, avatar) {
    const k = this.key(scene, avatar);
    if (this.map.has(k)) return 'ready';
    if (this.fails.has(k)) return 'failed';
    return 'idle';
  }

  providerOf(scene, avatar) {
    return this.get(scene, avatar)?.provider ?? '';
  }

  /** 현재 장면들의 음성 엔진별 개수 — { 'gemini-tts': 5 } (음성이 없는 장면은 세지 않는다) */
  engineCounts(scenes, avatar) {
    const out = new Map();
    for (const s of scenes) {
      const p = this.map.get(this.key(s, avatar))?.provider;
      if (p) out.set(p, (out.get(p) ?? 0) + 1);
    }
    return out;
  }

  async fetchOne(scene, avatar) {
    const k = this.key(scene, avatar);
    const text = String(scene.narration ?? '').trim();
    if (!text) { this.fails.add(k); return null; }
    if (this.map.has(k)) return this.get(scene, avatar);
    if (!this.canUseServer()) { this.fails.add(k); return null; }
    try {
      const j = await synthSpeech(text, { avatar, mood: scene.avatarMood ?? '' });
      if (!j?.ok || !Array.isArray(j.parts) || !j.parts.length) {
        this.lastError = j?.error ?? '';
        if (j?.need_login) this.guest = true;
        const until = Number(j?.cooldown_until) || 0;
        if (until > Date.now()) this.pauseUntil = Math.min(until, Date.now() + MAX_PAUSE_MS);
        this.fails.add(k);
        return null;
      }
      const parts = [];
      for (const b64 of j.parts) {
        const bytes = toBytes(b64);
        const buffer = await this.engine.ctx.decodeAudioData(bytes.buffer.slice(0));
        parts.push(buffer);
      }
      const item = { parts, provider: j.provider ?? 'gemini-tts', mime: j.mime ?? 'audio/wav', voice: j.voice ?? '' };
      this.map.set(k, item);
      while (this.map.size > CACHE_MAX) this.map.delete(this.map.keys().next().value);
      this.fails.delete(k);
      return item;
    } catch {
      this.fails.add(k);
      return null;
    }
  }

  /**
   * 아직 없는 장면의 음성을 받는다. retry 가 true 면 앞서 실패한 장면도 (서버를 쓸 수 있을 때) 다시 시도한다.
   * 서버를 못 쓰는 상태(손님·한도 대기)면 요청하지 않고 곧바로 '음성 없음'으로 표시한다.
   */
  async prepare(scenes, avatar, { onProgress, shouldStop, retry = false } = {}) {
    if (retry && this.canUseServer()) {
      for (const s of scenes) this.fails.delete(this.key(s, avatar));
      this.serverDown = false;
    }
    const todo = scenes.filter((s) => this.status(s, avatar) === 'idle');
    let done = 0; let failed = 0;
    onProgress?.(0, todo.length);
    if (!this.canUseServer()) {
      for (const s of todo) this.fails.add(this.key(s, avatar));
      this.serverDown = true;
      onProgress?.(todo.length, todo.length);
      return { total: todo.length, failed: todo.length };
    }
    const queue = [...todo];
    const worker = async () => {
      while (queue.length) {
        if (shouldStop?.()) return;
        if (!this.canUseServer()) {
          // 한도·권한 때문에 서버가 쉬는 중 — 남은 장면은 요청하지 않고 음성 없음으로 둔다
          while (queue.length) { this.fails.add(this.key(queue.shift(), avatar)); failed++; done++; }
          this.serverDown = true;
          onProgress?.(done, todo.length);
          return;
        }
        if (this.serverDown && failed >= 2) return;
        const s = queue.shift();
        const res = await this.fetchOne(s, avatar);
        if (!res) failed++; else failed = 0;
        if (failed >= 2) this.serverDown = true;
        done++;
        onProgress?.(done, todo.length);
      }
    };
    await Promise.all([worker(), worker()]);
    return { total: todo.length, failed };
  }

  /** 장면별 실제 재생 길이(초) — 템포 반영 */
  duration(scene, avatar, rate = 1) {
    const item = this.get(scene, avatar);
    if (!item) return 0;
    const d = item.parts.reduce((n, b) => n + b.duration, 0);
    return d / (rate || 1);
  }
}
