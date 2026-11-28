// 고속 오프라인 MP4 렌더러 — WebCodecs(VideoEncoder H.264 + AudioEncoder) + mp4-muxer
//
// 예전 MediaRecorder 방식은 '영상 길이만큼 실시간으로' 기다려야 하고, 모바일에서 첫 프레임에
// 멈추는 문제가 있었다. 여기서는 타임라인을 0 → total 로 CPU/GPU 속도만큼 즉시 그려
// VideoFrame 으로 하나씩 인코딩하므로 3분 영상도 10~25초에 끝난다.
// 음성은 OfflineAudioContext 로 한 번에 섞어(48kHz 스테레오) AudioData 로 인코딩한다.
//
// VideoEncoder/AudioEncoder 가 없는 브라우저에서는 player.js 의 recordVideo(MediaRecorder) 로 넘어간다.
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { drawFrame, sentenceAt, subtitleProgress } from './render.js';

export const FPS = 24;
export const MP4_W = 1280;
export const MP4_H = 720;
const SR = 48000;            // 오디오 샘플레이트
const BITRATE = 1_500_000;   // 영상 비트레이트 (요청 사양)
const AUDIO_BITRATE = 128_000;

/** 이 브라우저가 고속 MP4(WebCodecs)를 쓸 수 있는지 */
export function fastMp4Available() {
  return typeof window !== 'undefined'
    && typeof window.VideoEncoder === 'function'
    && typeof window.VideoFrame === 'function';
}

/** 인코딩 가능한 H.264 설정 고르기 (High → Main → Baseline) */
async function pickVideoConfig() {
  if (!fastMp4Available()) return null;
  const base = { width: MP4_W, height: MP4_H, bitrate: BITRATE, framerate: FPS, latencyMode: 'realtime' };
  for (const codec of ['avc1.64001f', 'avc1.4d401f', 'avc1.42001f', 'avc1.42001e']) {
    try {
      const cfg = { ...base, codec };
      const s = await VideoEncoder.isConfigSupported(cfg);
      if (s?.supported) return cfg;
    } catch { /* 다음 후보 */ }
  }
  return null;
}

/** 오디오 인코더 — AAC(정식 .mp4 기본) → Opus(플랫폼에 AAC 인코더가 없을 때) */
async function pickAudioConfig() {
  if (typeof window === 'undefined' || typeof window.AudioEncoder !== 'function') return null;
  for (const codec of ['mp4a.40.2', 'opus']) {
    try {
      const cfg = { codec, sampleRate: SR, numberOfChannels: 2, bitrate: AUDIO_BITRATE };
      const s = await AudioEncoder.isConfigSupported(cfg);
      if (s?.supported) return { ...cfg, mux: codec.startsWith('mp4a') ? 'aac' : 'opus' };
    } catch { /* 다음 후보 */ }
  }
  return null;
}

function addChime(actx, dest, at, kind = 'start') {
  const notes = kind === 'end' ? [523.25, 659.25, 783.99] : [659.25, 987.77];
  notes.forEach((f, i) => {
    const osc = actx.createOscillator();
    const g = actx.createGain();
    osc.type = 'sine';
    osc.frequency.value = f;
    const start = Math.max(0, at) + i * 0.11;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(0.06, start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0008, start + 0.34);
    osc.connect(g); g.connect(dest);
    osc.start(start); osc.stop(start + 0.36);
  });
}

/**
 * 장면별 음성을 한 번에 섞는다 (미리보기와 같은 속도·음높이).
 * 음성이 없는 장면에는 짧은 알림음을 넣어 영상이 무음이 되지 않게 한다.
 * @returns {Promise<AudioBuffer|null>}
 */
export async function mixTimelineAudio({ segs, bank, avatar, rate = 1, detune = 0, total }) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Offline) return null;
  const frames = Math.ceil((total + 0.4) * SR);
  const actx = new Offline(2, frames, SR);
  const master = actx.createGain();
  master.gain.value = 0.95;
  master.connect(actx.destination);
  for (const seg of segs) {
    const item = bank?.get(seg.scene, avatar);
    let t = seg.start;
    let has = false;
    if (item?.parts?.length) {
      has = true;
      const r = rate || 1;
      for (const buffer of item.parts) {
        const src = actx.createBufferSource();
        src.buffer = buffer;
        src.playbackRate.value = r;
        try { src.detune.value = (detune || 0) - 1200 * Math.log2(r); } catch { /* 구형 */ }
        src.connect(master);
        src.start(Math.max(0, t));
        t += buffer.duration / r;
      }
    }
    if (!has) addChime(actx, master, seg.start + 0.12, seg === segs[segs.length - 1] ? 'end' : 'start');
  }
  return await actx.startRendering();
}

/** 섞은 음성에서 프레임마다 입 벌어짐(0~1)을 뽑는다 */
function envelopeOf(buffer, frames, fps) {
  const out = new Float32Array(frames);
  if (!buffer) return out;
  const ch = buffer.getChannelData(0);
  const per = buffer.sampleRate / fps;
  let smooth = 0;
  for (let i = 0; i < frames; i++) {
    const s = Math.floor(i * per);
    const e = Math.min(ch.length, Math.floor((i + 1) * per));
    let sum = 0;
    let n = 0;
    for (let j = s; j < e; j += 2) { sum += ch[j] * ch[j]; n++; }
    const rms = Math.sqrt(sum / Math.max(1, n));
    const v = Math.min(1, Math.max(0, (rms - 0.004) * 7));
    smooth = smooth * 0.5 + v * 0.5;
    out[i] = smooth;
  }
  return out;
}

function fallbackMouth(p, t) {
  if (p > 0.95) return 0.06;
  const s = Math.sin(t * 9.2) * Math.sin(t * 3.3 + 1.1);
  return 0.2 + 0.42 * Math.abs(s);
}

function segmentAt(segs, elapsed) {
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i];
    if (elapsed >= seg.start && elapsed < seg.start + seg.dur) return { seg, i };
  }
  const i = segs.length - 1;
  return { seg: segs[i], i };
}

/**
 * 타임라인 전체를 MP4 로 인코딩한다.
 * @param {{canvas:HTMLCanvasElement, segs:any[], total:number, avatar:string, subtitleOn:boolean,
 *          metaLine:string, agenda?:string[], bank:any, rate?:number, detune?:number,
 *          onProgress?:(ratio:number, detail:{frames:number, fps:number, ms:number})=>void,
 *          shouldStop?:()=>boolean, fps?:number}} o
 * @returns {Promise<{blob:Blob, mime:string, ms:number, frames:number, fps:number, videoCodec:string, audioCodec:string, canceled:boolean}>}
 */
export async function renderMp4(o) {
  const {
    canvas, segs, total, avatar, subtitleOn, metaLine, agenda, bank,
    rate = 1, detune = 0, onProgress, shouldStop, fps = FPS,
  } = o;
  if (!segs?.length || !total) throw new Error('만들 장면이 없습니다.');
  const vcfg = await pickVideoConfig();
  if (!vcfg) throw new Error('이 브라우저는 고속 MP4 인코딩(WebCodecs H.264)을 지원하지 않습니다.');

  const t0 = performance.now();
  // 1) 음성을 먼저 한 번에 섞는다 (빠름 — 오프라인 렌더)
  const audioBuffer = await mixTimelineAudio({ segs, bank, avatar, rate, detune, total });
  const mixMs = performance.now() - t0;
  const acfg = audioBuffer ? await pickAudioConfig() : null;
  const totalFrames = Math.max(1, Math.round(total * fps));
  const env = envelopeOf(audioBuffer, totalFrames, fps);

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: MP4_W, height: MP4_H, frameRate: fps },
    ...(acfg ? { audio: { codec: acfg.mux, numberOfChannels: 2, sampleRate: SR } } : {}),
    fastStart: 'in-memory',
  });

  let failure = null;
  const fail = (e) => { failure = failure ?? e; };
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => { try { muxer.addVideoChunk(chunk, meta); } catch (e) { fail(e); } },
    error: (e) => fail(e),
  });
  videoEncoder.configure(vcfg);

  let audioEncoder = null;
  if (acfg) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => { try { muxer.addAudioChunk(chunk, meta); } catch (e) { fail(e); } },
      error: (e) => fail(e),
    });
    audioEncoder.configure({ codec: acfg.codec, sampleRate: SR, numberOfChannels: 2, bitrate: AUDIO_BITRATE });
  }

  const ctx = canvas.getContext('2d');
  const yieldTick = () => new Promise((r) => setTimeout(r, 0));
  const canceled = () => Boolean(shouldStop?.());

  try {
    // 2) 오디오 인코딩 (프레임 단위로 잘라 넣는다)
    if (audioEncoder && audioBuffer) {
      const CH = 4800; // 0.1초
      const n = audioBuffer.length;
      const L = audioBuffer.getChannelData(0);
      const R = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : L;
      for (let off = 0; off < n; off += CH) {
        if (canceled()) throw Object.assign(new Error('취소'), { canceled: true });
        const len = Math.min(CH, n - off);
        const planar = new Float32Array(len * 2);
        planar.set(L.subarray(off, off + len), 0);
        planar.set(R.subarray(off, off + len), len);
        const data = new AudioData({
          format: 'f32-planar', sampleRate: SR, numberOfFrames: len, numberOfChannels: 2,
          timestamp: Math.round((off / SR) * 1e6), data: planar,
        });
        audioEncoder.encode(data);
        data.close();
        if (audioEncoder.encodeQueueSize > 24) await yieldTick();
      }
    }

    // 3) 프레임을 그려 순서대로 인코딩 (기다리지 않는다)
    for (let i = 0; i < totalFrames; i++) {
      if (canceled()) throw Object.assign(new Error('취소'), { canceled: true });
      if (failure) throw failure;
      const elapsed = i / fps;
      const { seg, i: idx } = segmentAt(segs, elapsed);
      const p = Math.min(1, Math.max(0, (elapsed - seg.start) / seg.dur));
      const mouth = seg.audioDur > 0 ? env[i] : fallbackMouth(p, elapsed);
      drawFrame(ctx, {
        scene: seg.scene, index: idx, total: segs.length, avatar,
        mood: seg.scene.avatarMood, mouth, blink: 0, t: elapsed, p, tScene: Math.max(0, elapsed - seg.start),
        subtitleOn, subtitle: subtitleOn ? sentenceAt(seg.scene.narration, subtitleProgress(seg, elapsed, p)) : '',
        overall: elapsed / total, metaLine, agenda: agenda ?? segs.slice(1, 4).map((s) => s.scene.title),
      });
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((i / fps) * 1e6),
        duration: Math.round(1e6 / fps),
      });
      videoEncoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      if (videoEncoder.encodeQueueSize > 8) await yieldTick();
      if (i % 2 === 0) onProgress?.(i / totalFrames, { frames: i, fps, ms: performance.now() - t0, total: totalFrames });
    }
    await videoEncoder.flush();
    if (audioEncoder) await audioEncoder.flush();
  } catch (e) {
    try { videoEncoder.close(); } catch { /* 이미 닫힘 */ }
    try { audioEncoder?.close(); } catch { /* 이미 닫힘 */ }
    if (e?.canceled) {
      return { blob: null, mime: 'video/mp4', ms: performance.now() - t0, mixMs, frames: 0, fps, videoCodec: vcfg.codec, audioCodec: acfg?.codec ?? '', canceled: true };
    }
    throw e;
  }
  try { videoEncoder.close(); } catch { /* 이미 닫힘 */ }
  try { audioEncoder?.close(); } catch { /* 이미 닫힘 */ }
  muxer.finalize();
  const blob = new Blob([muxer.target.buffer], { type: 'video/mp4' });
  onProgress?.(1, { frames: totalFrames, fps, ms: performance.now() - t0, total: totalFrames });
  return {
    blob, mime: 'video/mp4', ms: performance.now() - t0, mixMs, frames: totalFrames, fps,
    videoCodec: vcfg.codec, audioCodec: acfg?.codec ?? '', canceled: false,
  };
}
