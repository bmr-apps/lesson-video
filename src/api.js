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

/** 서버 음성 합성 — { ok, parts: [base64], provider } 또는 { ok:false, fallback:'browser' } */
export async function synthSpeech(text, { voice = 'ko-KR-SunHiNeural', provider = 'auto', signal } = {}) {
  const r = await fetch(`${FN_URL}/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, voice, provider }),
    signal,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, fallback: 'browser', error: j.error || `음성 합성 실패 (${r.status})` };
  return j;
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
