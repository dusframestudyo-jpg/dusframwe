import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  DailyScheduleConfig,
  JobStage,
  SeriesBible,
  StageLogEntry,
  VideoJobPublic,
  VideoJobRecord,
} from '../src/types.ts';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
export const OUTPUTS_DIR = path.resolve(DATA_DIR, 'outputs');
export const KEYFRAMES_DIR = path.resolve(DATA_DIR, 'keyframes');
export const VOICEOVERS_DIR = path.resolve(DATA_DIR, 'voiceovers');

const AUTH_FILE = path.resolve(DATA_DIR, 'auth.json');
const SESSIONS_FILE = path.resolve(DATA_DIR, 'sessions.json');
const JOBS_FILE = path.resolve(DATA_DIR, 'jobs.json');
const SERIES_FILE = path.resolve(DATA_DIR, 'series.json');
const DAILY_SCHEDULE_FILE = path.resolve(DATA_DIR, 'daily_schedule.json');

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MEDIA_SIG_TTL_SEC = 12 * 60 * 60; // 12 hours
const SSE_TICKET_TTL_MS = 60 * 1000; // 60 seconds

interface StoredAuth {
  salt: string;
  hash: string;
  createdAt: string;
  updatedAt: string;
  mediaSecret: string;
}

interface StoredSession {
  tokenHash: string;
  createdAt: string;
  expiresAt: number;
}

interface SseTicket {
  createdAt: number;
  expiresAt: number;
}

const sseTickets = new Map<string, SseTicket>();
let runtimeFallbackSecret = crypto.randomBytes(32).toString('hex');
let jobsCache: VideoJobRecord[] | null = null;
let seriesCache: SeriesBible[] | null = null;

export function ensureDirectories(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  fs.mkdirSync(OUTPUTS_DIR, { recursive: true });
  fs.mkdirSync(KEYFRAMES_DIR, { recursive: true });
  fs.mkdirSync(VOICEOVERS_DIR, { recursive: true });
}

function atomicWriteJson(filePath: string, data: unknown): void {
  ensureDirectories();
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function safeResolveIn(baseDir: string, fileName: string): string | null {
  if (!fileName || fileName.includes('\0') || fileName.includes('/') || fileName.includes('\\')) {
    return null;
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, fileName);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}

function readStoredAuth(): StoredAuth | null {
  const data = readJsonFile<StoredAuth | null>(AUTH_FILE, null);
  if (!data || !data.salt || !data.hash) return null;
  return data;
}

function getMediaSecret(): string {
  const envPass = process.env.PANEL_PASSWORD?.trim();
  if (envPass) {
    return crypto.createHash('sha256').update(`karestudio-media:${envPass}`).digest('hex');
  }
  const stored = readStoredAuth();
  if (stored?.mediaSecret) return stored.mediaSecret;
  return runtimeFallbackSecret;
}

function hashPasswordScrypt(password: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { salt: actualSalt, hash: derived };
}

function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getAuthConfigStatus(): { configured: boolean; envManaged: boolean } {
  const envPass = process.env.PANEL_PASSWORD?.trim();
  if (envPass) {
    return { configured: true, envManaged: true };
  }
  const stored = readStoredAuth();
  return { configured: Boolean(stored), envManaged: false };
}

export function claimInitialPassword(password: string): { ok: boolean; error?: string } {
  const status = getAuthConfigStatus();
  if (status.envManaged) {
    return { ok: false, error: 'Şifre sunucu ortam değişkeni ile yönetiliyor.' };
  }
  if (status.configured) {
    return { ok: false, error: 'Panel şifresi zaten belirlenmiş. Lütfen giriş yapın.' };
  }
  if (password.length < 6) {
    return { ok: false, error: 'Şifre en az 6 karakter olmalıdır.' };
  }
  const { salt, hash } = hashPasswordScrypt(password);
  const now = new Date().toISOString();
  const payload: StoredAuth = {
    salt,
    hash,
    createdAt: now,
    updatedAt: now,
    mediaSecret: crypto.randomBytes(32).toString('hex'),
  };
  atomicWriteJson(AUTH_FILE, payload);
  return { ok: true };
}

export function verifyPassword(password: string): boolean {
  if (!password) return false;
  const envPass = process.env.PANEL_PASSWORD?.trim();
  if (envPass) {
    const a = crypto.createHash('sha256').update(password).digest('hex');
    const b = crypto.createHash('sha256').update(envPass).digest('hex');
    return timingSafeEqualStr(a, b);
  }
  const stored = readStoredAuth();
  if (!stored) return false;
  const { hash } = hashPasswordScrypt(password, stored.salt);
  return timingSafeEqualStr(hash, stored.hash);
}

export function updatePanelPassword(
  currentPassword: string,
  newPassword: string,
): { ok: boolean; error?: string } {
  const status = getAuthConfigStatus();
  if (status.envManaged) {
    return {
      ok: false,
      error: 'Şifre PANEL_PASSWORD ortam değişkeni üzerinden yönetiliyor.',
    };
  }
  if (!verifyPassword(currentPassword)) {
    return { ok: false, error: 'Mevcut şifre hatalı.' };
  }
  if (newPassword.length < 6) {
    return { ok: false, error: 'Yeni şifre en az 6 karakter olmalıdır.' };
  }
  const stored = readStoredAuth();
  const { salt, hash } = hashPasswordScrypt(newPassword);
  const now = new Date().toISOString();
  const payload: StoredAuth = {
    salt,
    hash,
    createdAt: stored?.createdAt ?? now,
    updatedAt: now,
    mediaSecret: crypto.randomBytes(32).toString('hex'),
  };
  atomicWriteJson(AUTH_FILE, payload);
  // Invalidate all older sessions so re-login happens with new password
  atomicWriteJson(SESSIONS_FILE, []);
  return { ok: true };
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function loadSessions(): StoredSession[] {
  const now = Date.now();
  const raw = readJsonFile<StoredSession[]>(SESSIONS_FILE, []);
  const active = Array.isArray(raw) ? raw.filter((s) => s.expiresAt > now) : [];
  if (active.length !== raw.length) {
    atomicWriteJson(SESSIONS_FILE, active);
  }
  return active;
}

export function createSession(): string {
  const token = crypto.randomBytes(32).toString('hex');
  const sessions = loadSessions();
  sessions.push({
    tokenHash: hashToken(token),
    createdAt: new Date().toISOString(),
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  // Keep latest 25 sessions
  const trimmed = sessions.slice(-25);
  atomicWriteJson(SESSIONS_FILE, trimmed);
  return token;
}

export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token || token.length < 16) return false;
  const targetHash = hashToken(token);
  const sessions = loadSessions();
  return sessions.some((s) => timingSafeEqualStr(s.tokenHash, targetHash));
}

export function revokeSessionToken(token: string | undefined | null): void {
  if (!token) return;
  const targetHash = hashToken(token);
  const sessions = loadSessions();
  const remaining = sessions.filter((s) => !timingSafeEqualStr(s.tokenHash, targetHash));
  atomicWriteJson(SESSIONS_FILE, remaining);
}

export function mintSseTicket(): string {
  const now = Date.now();
  for (const [k, v] of sseTickets.entries()) {
    if (v.expiresAt < now) sseTickets.delete(k);
  }
  const ticket = crypto.randomBytes(24).toString('hex');
  sseTickets.set(ticket, { createdAt: now, expiresAt: now + SSE_TICKET_TTL_MS });
  return ticket;
}

export function consumeSseTicket(ticket: string | undefined): boolean {
  if (!ticket) return false;
  const entry = sseTickets.get(ticket);
  if (!entry) return false;
  sseTickets.delete(ticket);
  return entry.expiresAt > Date.now();
}

export function signMediaUrl(
  jobId: string,
  kind: 'source' | 'output' | 'poster' | 'keyframe',
  fileName?: string,
  download = false,
): string {
  const exp = Math.floor(Date.now() / 1000) + MEDIA_SIG_TTL_SEC;
  const payload = `${jobId}:${kind}:${fileName ?? ''}:${download ? 'dl' : 'view'}:${exp}`;
  const sig = crypto
    .createHmac('sha256', getMediaSecret())
    .update(payload)
    .digest('hex')
    .slice(0, 32);
  const base =
    kind === 'keyframe' && fileName
      ? `/api/media/${encodeURIComponent(jobId)}/keyframe/${encodeURIComponent(fileName)}`
      : `/api/media/${encodeURIComponent(jobId)}/${kind}`;
  const dlParam = download ? '&dl=1' : '';
  return `${base}?exp=${exp}&sig=${sig}${dlParam}`;
}

export function verifyMediaSignature(
  jobId: string,
  kind: 'source' | 'output' | 'poster' | 'keyframe',
  expRaw: string | undefined,
  sigRaw: string | undefined,
  fileName?: string,
  download = false,
): boolean {
  if (!expRaw || !sigRaw) return false;
  const exp = Number.parseInt(expRaw, 10);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const payload = `${jobId}:${kind}:${fileName ?? ''}:${download ? 'dl' : 'view'}:${exp}`;
  const expected = crypto
    .createHmac('sha256', getMediaSecret())
    .update(payload)
    .digest('hex')
    .slice(0, 32);
  return timingSafeEqualStr(sigRaw, expected);
}

export function loadJobs(): VideoJobRecord[] {
  if (jobsCache) return jobsCache;
  const raw = readJsonFile<VideoJobRecord[]>(JOBS_FILE, []);
  jobsCache = Array.isArray(raw) ? raw : [];
  return jobsCache;
}

export function saveJobs(jobs: VideoJobRecord[]): void {
  jobsCache = jobs;
  atomicWriteJson(JOBS_FILE, jobs);
}

export function getJobById(id: string): VideoJobRecord | undefined {
  return loadJobs().find((j) => j.id === id);
}

export function upsertJob(job: VideoJobRecord): VideoJobRecord {
  const jobs = loadJobs();
  const idx = jobs.findIndex((j) => j.id === job.id);
  job.updatedAt = new Date().toISOString();
  if (idx >= 0) {
    jobs[idx] = job;
  } else {
    jobs.unshift(job);
  }
  saveJobs(jobs);
  return job;
}

export function appendJobLog(
  job: VideoJobRecord,
  stage: JobStage,
  message: string,
): StageLogEntry {
  const entry: StageLogEntry = {
    timestamp: new Date().toISOString(),
    stage,
    message,
  };
  job.logs.push(entry);
  if (job.logs.length > 120) {
    job.logs = job.logs.slice(-120);
  }
  return entry;
}

export function loadSeriesBibles(): SeriesBible[] {
  if (seriesCache) return seriesCache;
  const raw = readJsonFile<SeriesBible[]>(SERIES_FILE, []);
  seriesCache = Array.isArray(raw) ? raw : [];
  return seriesCache;
}

export function getSeriesBible(seriesId: string): SeriesBible | undefined {
  return loadSeriesBibles().find((s) => s.seriesId === seriesId);
}

export function upsertSeriesBible(bible: SeriesBible): SeriesBible {
  const list = loadSeriesBibles();
  const idx = list.findIndex((s) => s.seriesId === bible.seriesId);
  if (idx >= 0) {
    list[idx] = bible;
  } else {
    list.unshift(bible);
  }
  seriesCache = list;
  atomicWriteJson(SERIES_FILE, list);
  return bible;
}

export function deleteSeriesBible(seriesId: string): void {
  const next = loadSeriesBibles().filter((s) => s.seriesId !== seriesId);
  seriesCache = next;
  atomicWriteJson(SERIES_FILE, next);
}

function normalizeChannelStyle(raw: unknown, fallback: DailyScheduleConfig['channelStyle']): DailyScheduleConfig['channelStyle'] {
  if (raw === 'miko' || raw === 'stickman' || raw === 'puppet') return raw;
  return fallback;
}

export function getDefaultDailySchedule(): DailyScheduleConfig {
  return {
    enabled: false,
    runHour: 9,
    runMinute: 0,
    longCount: 2,
    longDurationSec: 720,
    shortsCount: 10,
    shortsDurationSec: 150,
    channelStyle: 'miko',
    nichePrompt:
      'Bilimsel ve tarihî araştırmalara dayanan, "Ya şöyle olsaydı?" (@MikoIf tarzı) atmosferik anlatıcı videoları; her video aynı koyu siluet çizim stilinde ama tamamen farklı konularda.',
  };
}

export function loadDailySchedule(): DailyScheduleConfig {
  const defaults = getDefaultDailySchedule();
  const saved = readJsonFile<Partial<DailyScheduleConfig> | null>(DAILY_SCHEDULE_FILE, null);
  if (!saved || typeof saved !== 'object') return defaults;
  return {
    ...defaults,
    ...saved,
    runHour: Math.max(0, Math.min(23, Math.round(Number(saved.runHour ?? defaults.runHour)))),
    runMinute: Math.max(0, Math.min(59, Math.round(Number(saved.runMinute ?? defaults.runMinute)))),
    longCount: Math.max(1, Math.min(4, Math.round(Number(saved.longCount ?? defaults.longCount)))),
    longDurationSec: Math.max(
      90,
      Math.min(960, Math.round(Number(saved.longDurationSec ?? defaults.longDurationSec))),
    ),
    shortsCount: Math.max(
      1,
      Math.min(15, Math.round(Number(saved.shortsCount ?? defaults.shortsCount))),
    ),
    shortsDurationSec: Math.max(
      30,
      Math.min(180, Math.round(Number(saved.shortsDurationSec ?? defaults.shortsDurationSec))),
    ),
    channelStyle: normalizeChannelStyle(saved.channelStyle, defaults.channelStyle),
    nichePrompt: String(saved.nichePrompt ?? defaults.nichePrompt).trim().slice(0, 600) || defaults.nichePrompt,
    enabled: Boolean(saved.enabled),
  };
}

export function saveDailySchedule(cfg: DailyScheduleConfig): DailyScheduleConfig {
  const defaults = getDefaultDailySchedule();
  const normalized: DailyScheduleConfig = {
    enabled: Boolean(cfg.enabled),
    runHour: Math.max(0, Math.min(23, Math.round(Number(cfg.runHour ?? defaults.runHour)))),
    runMinute: Math.max(0, Math.min(59, Math.round(Number(cfg.runMinute ?? defaults.runMinute)))),
    longCount: Math.max(1, Math.min(4, Math.round(Number(cfg.longCount ?? defaults.longCount)))),
    longDurationSec: Math.max(
      90,
      Math.min(960, Math.round(Number(cfg.longDurationSec ?? defaults.longDurationSec))),
    ),
    shortsCount: Math.max(
      1,
      Math.min(15, Math.round(Number(cfg.shortsCount ?? defaults.shortsCount))),
    ),
    shortsDurationSec: Math.max(
      30,
      Math.min(180, Math.round(Number(cfg.shortsDurationSec ?? defaults.shortsDurationSec))),
    ),
    channelStyle: normalizeChannelStyle(cfg.channelStyle, defaults.channelStyle),
    nichePrompt: String(cfg.nichePrompt ?? defaults.nichePrompt).trim().slice(0, 600) || defaults.nichePrompt,
    lastRunDate: cfg.lastRunDate,
    lastBatchId: cfg.lastBatchId,
    lastBatchSummary: cfg.lastBatchSummary,
  };
  atomicWriteJson(DAILY_SCHEDULE_FILE, normalized);
  return normalized;
}

export function deleteJobRecordAndFiles(id: string): boolean {
  const jobs = loadJobs();
  const target = jobs.find((j) => j.id === id);
  if (!target) return false;
  const remaining = jobs.filter((j) => j.id !== id);

  const removeIfExists = (baseDir: string, fileName?: string) => {
    if (!fileName) return;
    const p = safeResolveIn(baseDir, fileName);
    if (p && fs.existsSync(p)) {
      try {
        fs.unlinkSync(p);
      } catch {
        // Ignore cleanup failure
      }
    }
  };

  // Only remove shared reference video & keyframes if no sibling episode still references them
  const sourceStillUsed = target.sourceFile
    ? remaining.some((j) => j.sourceFile === target.sourceFile)
    : false;
  if (!sourceStillUsed) {
    removeIfExists(UPLOADS_DIR, target.sourceFile);
  }
  removeIfExists(OUTPUTS_DIR, target.outputFile);
  removeIfExists(OUTPUTS_DIR, target.posterFile);
  removeIfExists(OUTPUTS_DIR, target.audioFile);
  removeIfExists(VOICEOVERS_DIR, target.voiceoverFile);
  for (const kf of target.keyframeFiles ?? []) {
    const kfStillUsed = remaining.some((j) => (j.keyframeFiles ?? []).includes(kf));
    if (!kfStillUsed) {
      removeIfExists(KEYFRAMES_DIR, kf);
    }
  }

  saveJobs(remaining);
  return true;
}

export function toPublicJob(job: VideoJobRecord): VideoJobPublic {
  return {
    ...job,
    sourceUrl: job.sourceFile ? signMediaUrl(job.id, 'source') : undefined,
    outputUrl: job.outputFile ? signMediaUrl(job.id, 'output') : undefined,
    downloadUrl: job.outputFile ? signMediaUrl(job.id, 'output', undefined, true) : undefined,
    posterUrl: job.posterFile ? signMediaUrl(job.id, 'poster') : undefined,
    keyframeUrls: (job.keyframeFiles ?? []).map((kf) => signMediaUrl(job.id, 'keyframe', kf)),
  };
}

export function getDirectorySizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const name of fs.readdirSync(dirPath)) {
    const p = safeResolveIn(dirPath, name);
    if (!p) continue;
    try {
      const stat = fs.statSync(p);
      if (stat.isFile()) total += stat.size;
    } catch {
      // Ignore transient file errors
    }
  }
  return total;
}
