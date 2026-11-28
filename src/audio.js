// 음성 — 서버 TTS(MP3) 받아 디코딩하고, 미리보기·녹화에 쓰는 오디오 엔진
import { synthSpeech } from './api.js';

const toBytes = (b64) => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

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
   * @param {{parts: AudioBuffer[]}[]} list [{parts, at, rate, detune}]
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

/** 장면별 음성을 받아 두는 곳 */
export class VoiceBank {
  constructor(engine) { this.engine = engine; this.map = new Map(); this.fails = new Set(); this.serverDown = false; }

  key(scene, voice) { return `${voice}|${scene.narration}`; }

  get(scene, voice) {
    const hit = this.map.get(this.key(scene, voice));
    return hit ?? null;
  }

  status(scene, voice) {
    const k = this.key(scene, voice);
    if (this.map.has(k)) return 'ready';
    if (this.fails.has(k)) return 'failed';
    return 'idle';
  }

  async fetchOne(scene, voice) {
    const k = this.key(scene, voice);
    const text = String(scene.narration ?? '').trim();
    if (!text) { this.fails.add(k); return null; }
    try {
      const j = await synthSpeech(text, { voice });
      if (!j?.ok || !Array.isArray(j.parts) || !j.parts.length) { this.fails.add(k); return null; }
      const parts = [];
      for (const b64 of j.parts) {
        const bytes = toBytes(b64);
        const buffer = await this.engine.ctx.decodeAudioData(bytes.buffer.slice(0));
        parts.push(buffer);
      }
      const item = { parts, provider: j.provider ?? '' };
      this.map.set(k, item);
      this.fails.delete(k);
      return item;
    } catch {
      this.fails.add(k);
      return null;
    }
  }

  async prepare(scenes, voice, { onProgress, shouldStop } = {}) {
    const todo = scenes.filter((s) => this.status(s, voice) === 'idle');
    let done = 0; let failed = 0;
    onProgress?.(0, todo.length);
    const queue = [...todo];
    const worker = async () => {
      while (queue.length) {
        if (shouldStop?.()) return;
        if (this.serverDown && failed >= 2) return;
        const s = queue.shift();
        const res = await this.fetchOne(s, voice);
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
  duration(scene, voice, rate = 1) {
    const item = this.get(scene, voice);
    if (!item) return 0;
    const d = item.parts.reduce((n, b) => n + b.duration, 0);
    return d / (rate || 1);
  }
}
