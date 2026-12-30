import type {
  AspectRatio,
  AuthStatus,
  ChannelStyle,
  DailyScheduleConfig,
  StorageStats,
  VideoJobPublic,
  VideoScript,
  VisualThemePreset,
  VoiceMode,
} from './types';

let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }
  return headers;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    const err = new Error(data.error || `İstek başarısız oldu (${res.status})`) as Error & {
      status?: number;
    };
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function fetchAuthStatus(): Promise<AuthStatus> {
  const res = await fetch('/api/auth/status', { headers: authHeaders() });
  return parseJsonOrThrow<AuthStatus>(res);
}

export async function setupInitialPassword(password: string): Promise<string> {
  const res = await fetch('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = await parseJsonOrThrow<{ token: string }>(res);
  setAuthToken(data.token);
  return data.token;
}

export async function loginWithPassword(password: string): Promise<string> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const data = await parseJsonOrThrow<{ token: string }>(res);
  setAuthToken(data.token);
  return data.token;
}

export async function logoutSession(): Promise<void> {
  await fetch('/api/auth/logout', { method: 'POST', headers: authHeaders() }).catch(() => undefined);
  setAuthToken(null);
}

export async function changePanelPassword(
  currentPassword: string,
  newPassword: string,
): Promise<string> {
  const res = await fetch('/api/auth/change-password', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  const data = await parseJsonOrThrow<{ token: string }>(res);
  setAuthToken(data.token);
  return data.token;
}

export async function fetchJobs(): Promise<VideoJobPublic[]> {
  const res = await fetch('/api/jobs', { headers: authHeaders() });
  const data = await parseJsonOrThrow<{ jobs: VideoJobPublic[] }>(res);
  return data.jobs;
}

export async function fetchStats(): Promise<StorageStats> {
  const res = await fetch('/api/stats', { headers: authHeaders() });
  return parseJsonOrThrow<StorageStats>(res);
}

export async function createReferenceVideoJob(params: {
  file: File;
  title: string;
  userBrief: string;
  aspectRatio: AspectRatio;
  targetDurationSec: number;
  episodeCount: number;
  themePreset: VisualThemePreset;
  channelStyle?: ChannelStyle;
  voiceMode?: VoiceMode;
}): Promise<{ job: VideoJobPublic; jobs: VideoJobPublic[] }> {
  const fd = new FormData();
  fd.append('video', params.file);
  fd.append('title', params.title);
  fd.append('userBrief', params.userBrief);
  fd.append('aspectRatio', params.aspectRatio);
  fd.append('targetDurationSec', String(params.targetDurationSec));
  fd.append('episodeCount', String(params.episodeCount));
  fd.append('themePreset', params.themePreset);
  if (params.channelStyle) fd.append('channelStyle', params.channelStyle);
  if (params.voiceMode) fd.append('voiceMode', params.voiceMode);

  const res = await fetch('/api/jobs/upload', {
    method: 'POST',
    headers: authHeaders(),
    body: fd,
  });
  const data = await parseJsonOrThrow<{ job: VideoJobPublic; jobs?: VideoJobPublic[] }>(res);
  return { job: data.job, jobs: data.jobs ?? [data.job] };
}

export async function createPromptVideoJob(params: {
  title: string;
  userBrief: string;
  aspectRatio: AspectRatio;
  targetDurationSec: number;
  episodeCount: number;
  themePreset: VisualThemePreset;
  channelStyle?: ChannelStyle;
  voiceMode?: VoiceMode;
}): Promise<{ job: VideoJobPublic; jobs: VideoJobPublic[] }> {
  const res = await fetch('/api/jobs/from-prompt', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(params),
  });
  const data = await parseJsonOrThrow<{ job: VideoJobPublic; jobs?: VideoJobPublic[] }>(res);
  return { job: data.job, jobs: data.jobs ?? [data.job] };
}

export async function uploadJobVoiceover(id: string, file: File): Promise<VideoJobPublic> {
  const fd = new FormData();
  fd.append('audio', file);
  const res = await fetch(`/api/jobs/${encodeURIComponent(id)}/voiceover`, {
    method: 'POST',
    headers: authHeaders(),
    body: fd,
  });
  const data = await parseJsonOrThrow<{ job: VideoJobPublic }>(res);
  return data.job;
}

export async function triggerPreviewRender(id: string): Promise<VideoJobPublic> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(id)}/render-preview`, {
    method: 'POST',
    headers: authHeaders(),
  });
  const data = await parseJsonOrThrow<{ job: VideoJobPublic }>(res);
  return data.job;
}

export async function retryJob(id: string, renderOnly: boolean): Promise<VideoJobPublic> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(id)}/retry`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ renderOnly }),
  });
  const data = await parseJsonOrThrow<{ job: VideoJobPublic }>(res);
  return data.job;
}

export async function updateJobScriptAndRerender(params: {
  id: string;
  script: VideoScript;
  themePreset?: VisualThemePreset;
  aspectRatio?: AspectRatio;
}): Promise<VideoJobPublic> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(params.id)}/script`, {
    method: 'PUT',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      script: params.script,
      themePreset: params.themePreset,
      aspectRatio: params.aspectRatio,
    }),
  });
  const data = await parseJsonOrThrow<{ job: VideoJobPublic }>(res);
  return data.job;
}

export async function deleteJob(id: string): Promise<void> {
  const res = await fetch(`/api/jobs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

export async function mintSseTicket(): Promise<string> {
  const res = await fetch('/api/events/ticket', {
    method: 'POST',
    headers: authHeaders(),
  });
  const data = await parseJsonOrThrow<{ ticket: string }>(res);
  return data.ticket;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRelativeTr(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Az önce';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} dk önce`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} sa önce`;
  return `${Math.floor(diffSec / 86400)} gün önce`;
}

export async function deleteSeries(seriesId: string): Promise<void> {
  const res = await fetch(`/api/series/${encodeURIComponent(seriesId)}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  await parseJsonOrThrow<{ ok: boolean }>(res);
}

export interface DailyScheduleResponse {
  schedule: DailyScheduleConfig;
  istanbulNow: { dateStr: string; hour: number; minute: number; label: string };
  todayJobsCount: number;
  todayCompletedCount: number;
}

export async function fetchDailySchedule(): Promise<DailyScheduleResponse> {
  const res = await fetch('/api/daily/schedule', { headers: authHeaders() });
  return parseJsonOrThrow<DailyScheduleResponse>(res);
}

export async function saveDailyScheduleApi(
  patch: Partial<DailyScheduleConfig>,
): Promise<DailyScheduleResponse> {
  const res = await fetch('/api/daily/schedule', {
    method: 'PUT',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(patch),
  });
  return parseJsonOrThrow<DailyScheduleResponse>(res);
}

export async function runDailyBatchNow(
  override?: Partial<DailyScheduleConfig>,
): Promise<{
  batchId: string;
  dateStr: string;
  jobs: VideoJobPublic[];
  schedule: DailyScheduleConfig;
}> {
  const res = await fetch('/api/daily/run-now', {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(override ?? {}),
  });
  return parseJsonOrThrow<{
    batchId: string;
    dateStr: string;
    jobs: VideoJobPublic[];
    schedule: DailyScheduleConfig;
  }>(res);
}

export function formatDurationTr(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  if (total < 60) return `${total} sn`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return s === 0 ? `${m} dk` : `${m}:${String(s).padStart(2, '0')} dk`;
}

export function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}g ${h}sa ${m}dk`;
  if (h > 0) return `${h}sa ${m}dk`;
  return `${m}dk ${sec % 60}sn`;
}
