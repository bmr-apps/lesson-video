// 재생·녹화 타임라인 — 미리보기와 영상 만들기가 같은 그리기 루프를 쓴다
import { drawFrame, sentenceAt, subtitleProgress } from './render.js';

const LEAD = 0.35; // 첫 장면이 시작되기 전 여유(초) — 오디오 예약과 화면을 맞춘다

export function buildSegments(scenes, { bank, avatar, rate }) {
  const segs = [];
  let start = 0;
  for (const scene of scenes) {
    const audioDur = bank ? bank.duration(scene, avatar, rate) : 0;
    const dur = Math.max(2.5, Math.max(Number(scene.durationSec) || 8, audioDur ? audioDur + 0.5 : 0));
    segs.push({ scene, start, dur, audioDur });
    start += dur;
  }
  return { segs, total: start };
}

function blinkAt(t) {
  const period = 3.2 + (Math.floor(t / 3.2) % 3) * 0.45;
  return (t % period) < 0.12 ? 1 : 0;
}

function fallbackMouth(p, t) {
  if (p > 0.95) return 0.06;
  const s = Math.sin(t * 9.2) * Math.sin(t * 3.3 + 1.1);
  return 0.22 + 0.52 * Math.abs(s);
}

/**
 * 타임라인을 재생하며 캔버스를 그린다.
 * @returns {() => void} 정지 함수
 */
export function runTimeline(o) {
  const {
    canvas, segs, total, startAt = 0, engine, subtitleOn, avatar, metaLine,
    onProgress, onScene, onDone, shouldStop,
  } = o;
  const ctx = canvas.getContext('2d');
  const agenda = segs.slice(1, 4).map((s) => s.scene.title);
  const t0 = performance.now() + LEAD * 1000;
  let raf = 0;
  let idx = -1;
  let stopped = false;

  const finish = () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    cancelAnimationFrame(raf);
    engine?.stopAll();
    onDone?.({ stopped: false });
  };

  const frame = () => {
    if (stopped || shouldStop?.()) {
      stopped = true;
      clearInterval(timer);
      cancelAnimationFrame(raf);
      engine?.stopAll();
      onDone?.({ stopped: true });
      return;
    }
    const now = performance.now();
    const rawElapsed = (now - t0) / 1000 + startAt;
    const elapsed = Math.max(0, rawElapsed);
    if (elapsed >= total) {
      // 마지막 프레임을 남기고 종료
      const last = segs[segs.length - 1];
      drawFrame(ctx, {
        scene: last.scene, index: segs.length - 1, total: segs.length,
        avatar, mood: last.scene.avatarMood, mouth: 0, blink: 0, t: total, p: 1, tScene: last.dur,
        subtitleOn, subtitle: subtitleOn ? sentenceAt(last.scene.narration, 1) : '',
        overall: 1, metaLine, agenda,
      });
      onProgress?.(1, segs.length - 1, total);
      finish();
      return;
    }
    let i = segs.findIndex((s) => elapsed >= s.start && elapsed < s.start + s.dur);
    if (i < 0) i = rawElapsed < 0 ? 0 : segs.length - 1;
    const seg = segs[i];
    const p = Math.min(1, Math.max(0, (elapsed - seg.start) / seg.dur));
    if (i !== idx) {
      idx = i;
      onScene?.(i);
    }
    const talking = p < 0.95;
    const mouth = seg.audioDur > 0 && engine?.playing && talking ? engine.level() : (talking ? fallbackMouth(p, elapsed) : 0);
    drawFrame(ctx, {
      scene: seg.scene, index: i, total: segs.length, avatar, mood: seg.scene.avatarMood,
      mouth, blink: blinkAt(elapsed + i * 0.6), t: elapsed, p, tScene: Math.max(0, elapsed - seg.start),
      subtitleOn, subtitle: subtitleOn ? sentenceAt(seg.scene.narration, subtitleProgress(seg, elapsed, p)) : '',
      overall: elapsed / total, metaLine, agenda,
    });
    onProgress?.(elapsed / total, i, elapsed);
    if (!o.useTimer) raf = requestAnimationFrame(frame);
  };
  let timer = 0;
  frame();
  if (o.useTimer) timer = setInterval(frame, 1000 / 30);
  else raf = requestAnimationFrame(frame);

  return () => {
    stopped = true;
    clearInterval(timer);
    cancelAnimationFrame(raf);
    engine?.stopAll();
  };
}

/** 장면별 음성을 미리 예약한다 (시작 오프셋 = startAt 이후부터) */
export function scheduleAudio(engine, segs, { bank, avatar, rate, detune, startAt = 0, fallbackChime = true }) {
  const items = [];
  let anyAudio = false;
  for (const seg of segs) {
    const item = bank?.get(seg.scene, avatar);
    if (item?.parts?.length) {
      anyAudio = true;
      items.push({ parts: item.parts, at: seg.start - startAt + LEAD, rate, detune });
    } else if (fallbackChime && seg.start - startAt + LEAD >= 0) {
      items.push({ parts: [], at: seg.start - startAt + LEAD, rate: 1 });
    }
  }
  engine.scheduleAt(items, 0.02);
  // 음성이 없는 장면에는 부드러운 알림음
  if (fallbackChime) {
    for (const seg of segs) {
      if (bank?.get(seg.scene, avatar)?.parts?.length) continue;
      const at = seg.start - startAt;
      if (at < 0) continue;
      engine.chime(at + LEAD - 0.02, 'start');
    }
  }
  return anyAudio;
}

export function pickMime() {
  const list = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  for (const m of list) {
    try { if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m; } catch { /* 무시 */ }
  }
  return '';
}

/**
 * 캔버스 + 음성을 실제 영상 파일로 녹화한다. (실시간 녹화 — 영상 길이만큼 걸린다)
 * @returns {Promise<{blob:Blob, mime:string, stopped:boolean}>}
 */
export async function recordVideo(o) {
  const { canvas, engine, ...rest } = o;
  if (!window.MediaRecorder) throw new Error('이 브라우저는 영상 녹화(MediaRecorder)를 지원하지 않습니다. 크롬·엣지를 써 주세요.');
  const stream = canvas.captureStream(30);
  const audioTrack = engine?.dest?.stream?.getAudioTracks?.()[0];
  if (audioTrack && o.withAudio !== false) stream.addTrack(audioTrack);
  const mime = pickMime();
  const rec = new MediaRecorder(stream, mime
    ? { mimeType: mime, videoBitsPerSecond: 1_500_000, audioBitsPerSecond: 96_000 }
    : { videoBitsPerSecond: 1_500_000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise((res) => { rec.onstop = () => res(); });
  let wake = null;
  try { wake = await navigator.wakeLock?.request?.('screen'); } catch { /* 무시 */ }
  rec.start(1000);
  // 녹화가 시작된 뒤에 오디오를 예약한다 (시작 부분이 잘리지 않게)
  try { await rest.beforeRun?.(); } catch { /* 오디오 없이 진행 */ }
  const result = await new Promise((resolve) => {
    runTimeline({ ...rest, canvas, engine, useTimer: true, onDone: resolve });
  });
  try { rec.stop(); } catch { /* 이미 멈춤 */ }
  await stopped;
  try { await wake?.release?.(); } catch { /* 무시 */ }
  for (const t of stream.getTracks()) { try { t.stop(); } catch { /* 무시 */ } }
  return { blob: new Blob(chunks, { type: (mime || 'video/webm').split(';')[0] }), mime: mime || 'video/webm', stopped: !!result?.stopped };
}
