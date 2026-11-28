// 서버 함수 호출·프로젝트 저장 도우미
import { supabase, FN_URL } from './supabase.js';

async function headers() {
  const h = { 'Content-Type': 'application/json' };
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.access_token) h.Authorization = `Bearer ${session.access_token}`;
  } catch { /* 손님 */ }
  return h;
}

export class ApiError extends Error {
  constructor(message, status, data) { super(message); this.status = status; this.data = data; }
}

/** AI 장면 구성 (로그인 필요) */
export async function generateScenes(payload) {
  const r = await fetch(`${FN_URL}/generate`, { method: 'POST', headers: await headers(), body: JSON.stringify(payload) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(j.error || `AI 구성에 실패했습니다 (${r.status})`, r.status, j);
  return j;
}

/**
 * 서버 음성 합성(허브 Gemini TTS) — 로그인한 사람만. 장면 대본 하나를 한 번에 보냅니다.
 * 성공: { ok:true, parts:[base64], provider:'gemini-tts', mime }
 * 실패: { ok:false, fallback:'browser', need_login?, cooldown_until?, error } — 화면은 브라우저 음성+자막으로 내려갑니다.
 */
export async function synthSpeech(text, { avatar = 'teacher', mood = '', signal } = {}) {
  try {
    const r = await fetch(`${FN_URL}/tts`, {
      method: 'POST',
      headers: await headers(),
      body: JSON.stringify({ text, avatar, mood }),
      signal,
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.ok) {
      return { ...j, ok: false, fallback: 'browser', need_login: j.need_login || r.status === 401, error: j.error || `음성 합성 실패 (${r.status})` };
    }
    return j;
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    return { ok: false, fallback: 'browser', error: '서버 음성에 연결하지 못했어요.' };
  }
}

/**
 * 장면 삽화 (로그인 필요)
 * 허브가 정말 모를 때(404·405)만 { unsupported:true } — 이때만 오래 기억해도 됩니다.
 * 한도·일시 오류는 { retry:true } — 기억하지 않고 안내만 합니다.
 */
export async function illustrateScene({ prompt, title, visualNote }) {
  try {
    const r = await fetch(`${FN_URL}/illustrate`, {
      method: 'POST',
      headers: await headers(),
      body: JSON.stringify({ prompt, title, visualNote }),
    });
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    const unsupported = r.status === 404 || r.status === 405;
    return { ok: false, unsupported, retry: !unsupported, status: r.status, reason: j.reason || j.error || `삽화를 만들지 못했습니다 (${r.status})` };
  } catch {
    return { ok: false, retry: true, reason: '서버에 연결하지 못했어요.' };
  }
}

/** 서버 상태 (음성·AI 사용 가능 여부) */
export async function checkHealth() {
  try {
    const r = await fetch(`${FN_URL}/health`, { headers: await headers() });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

// ── 내 프로젝트 (lesson_video.projects, 본인 것만) ──
export async function saveProject({ id, title, data }) {
  if (id) {
    const { data: row, error } = await supabase.from('projects').update({ title, data }).eq('id', id).select('id,title,updated_at').single();
    if (error) throw new Error(error.message);
    return row;
  }
  const { data: row, error } = await supabase.from('projects').insert({ title, data }).select('id,title,updated_at').single();
  if (error) throw new Error(error.message);
  return row;
}

export async function listProjects() {
  const { data, error } = await supabase.from('projects').select('id,title,updated_at').order('updated_at', { ascending: false }).limit(30);
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function loadProject(id) {
  const { data, error } = await supabase.from('projects').select('id,title,data,updated_at').eq('id', id).single();
  if (error) throw new Error(error.message);
  return data;
}

export async function deleteProject(id) {
  const { error } = await supabase.from('projects').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
