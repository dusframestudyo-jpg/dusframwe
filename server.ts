import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import type {
  AspectRatio,
  ChannelStyle,
  DailyScheduleConfig,
  JobStage,
  VideoJobRecord,
  VideoScript,
  VisualThemePreset,
  VoiceMode,
} from './src/types.ts';
import {
  KEYFRAMES_DIR,
  OUTPUTS_DIR,
  UPLOADS_DIR,
  VOICEOVERS_DIR,
  appendJobLog,
  claimInitialPassword,
  consumeSseTicket,
  createSession,
  deleteJobRecordAndFiles,
  deleteSeriesBible,
  ensureDirectories,
  getAuthConfigStatus,
  getDirectorySizeBytes,
  getJobById,
  getSeriesBible,
  loadDailySchedule,
  loadJobs,
  mintSseTicket,
  revokeSessionToken,
  safeResolveIn,
  saveDailySchedule,
  toPublicJob,
  updatePanelPassword,
  upsertJob,
  upsertSeriesBible,
  verifyMediaSignature,
  verifyPassword,
  verifySessionToken,
} from './server/store.ts';
import {
  analyzeReferenceVideoAndScript,
  generateDailyChannelSlate,
  generateEpisodeScript,
  generateMikoNarratorScript,
  generatePromptOnlyViralScript,
  generateSeriesBible,
  getPresetPalette,
} from './server/aiAnalyzer.ts';
import {
  buildCartoonAudioAndTiming,
  buildNarratorUploadedAudioAndTiming,
} from './server/ttsEngine.ts';
import {
  extractKeyframes,
  probeVideoFile,
  renderProgrammaticVideo,
} from './server/videoEngine.ts';

ensureDirectories();

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

// Global crash safety so a single bad job or stream never takes the panel down
process.on('unhandledRejection', (reason) => {
  console.error('[KareStüdyo] unhandledRejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('[KareStüdyo] uncaughtException:', err);
});

// Active SSE subscribers
const sseClients = new Set<Response>();

function broadcastEvent(event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

function broadcastJobUpdate(job: VideoJobRecord): void {
  broadcastEvent('job:update', toPublicJob(job));
}

function updateJobStage(
  job: VideoJobRecord,
  stage: JobStage,
  progress: number,
  message: string,
  extra?: Partial<VideoJobRecord>,
): void {
  job.stage = stage;
  job.progress = Math.max(0, Math.min(100, Math.round(progress)));
  job.stageMessage = message;
  if (extra) Object.assign(job, extra);
  appendJobLog(job, stage, message);
  upsertJob(job);
  broadcastJobUpdate(job);
}

// Keep track of jobs currently running in-process to prevent double execution
const activeJobIds = new Set<string>();

async function runRenderOnlyPipeline(job: VideoJobRecord): Promise<void> {
  if (!job.script || !Array.isArray(job.script.shots) || job.script.shots.length === 0) {
    throw new Error('Çizim için 2D çizgi film sahne planı bulunamadı. Lütfen "Baştan Üret" butonuna basın.');
  }
  const script = job.script;
  const isNarratorUpload =
    job.voiceMode === 'narrator_upload' || script.voiceMode === 'narrator_upload';
  const fps = isNarratorUpload
    ? job.targetDurationSec >= 300
      ? 12
      : job.targetDurationSec >= 180
        ? 15
        : 30
    : 30;

  const audioFile = `${job.id}_audio.wav`;
  const outputFile = `${job.id}_out_${Date.now().toString(36)}.mp4`;
  const posterFile = `${job.id}_poster_${Date.now().toString(36)}.jpg`;

  const wavPath = safeResolveIn(OUTPUTS_DIR, audioFile)!;
  const mp4Path = safeResolveIn(OUTPUTS_DIR, outputFile)!;
  const posterPath = safeResolveIn(OUTPUTS_DIR, posterFile)!;

  const uploadedVoicePath = job.voiceoverFile
    ? safeResolveIn(VOICEOVERS_DIR, job.voiceoverFile) ?? undefined
    : undefined;

  updateJobStage(
    job,
    'audio_synth',
    56,
    isNarratorUpload
      ? uploadedVoicePath && fs.existsSync(uploadedVoicePath)
        ? 'Yüklediğiniz ses kaydı ve atmosferik müzik senkronlanıyor...'
        : 'Atmosferik arka plan müziği ile önizleme sesi hazırlanıyor...'
      : `Karakter seslendirmeleri ve dudak senkronu hazırlanıyor (${script.shots.length} replik)...`,
    { errorMessage: undefined, resumeHint: 'render' },
  );

  const audioResult = isNarratorUpload
    ? await buildNarratorUploadedAudioAndTiming({
        shots: script.shots,
        uploadedAudioPath: uploadedVoicePath,
        targetDurationSec: job.targetDurationSec,
        wavPath,
        mood: script.musicMood,
        bpm: script.bpm,
        fps,
        onStatus: (msg) => {
          job.stageMessage = msg;
          appendJobLog(job, 'audio_synth', msg);
          upsertJob(job);
          broadcastJobUpdate(job);
        },
      })
    : await buildCartoonAudioAndTiming({
        shots: script.shots,
        characters: script.characters,
        wavPath,
        mood: script.musicMood,
        bpm: script.bpm,
        fps,
        onStatus: (msg) => {
          job.stageMessage = msg;
          appendJobLog(job, 'audio_synth', msg);
          upsertJob(job);
          broadcastJobUpdate(job);
        },
      });

  // Save exact audio-aligned timing back onto the job script
  job.script.shots = audioResult.updatedShots;
  job.audioFile = audioFile;
  if (isNarratorUpload && job.voiceoverMeta && uploadedVoicePath && fs.existsSync(uploadedVoicePath)) {
    job.voiceoverMeta.durationSec = Math.round(audioResult.durationSec * 10) / 10;
  }

  updateJobStage(
    job,
    'rendering',
    70,
    isNarratorUpload
      ? `Atmosferik @MikoIf animasyonu çiziliyor (${Math.round(audioResult.durationSec)} sn · ${fps} fps · ${job.aspectRatio})...`
      : `2D kukla karakter animasyonu çiziliyor (${audioResult.voicedShots}/${script.shots.length} sesli replik · ${job.aspectRatio})...`,
    { currentFrame: 0, totalFrames: Math.ceil(audioResult.durationSec * fps) },
  );

  let lastBroadcastMs = 0;
  const outputMeta = await renderProgrammaticVideo({
    script: job.script,
    aspectRatio: job.aspectRatio,
    audio: audioResult,
    outputMp4Path: mp4Path,
    posterJpgPath: posterPath,
    fps,
    onProgress: (currentFrame, totalFrames) => {
      job.currentFrame = currentFrame;
      job.totalFrames = totalFrames;
      const pct = 70 + (currentFrame / Math.max(1, totalFrames)) * 24;
      job.progress = Math.round(pct);
      job.stageMessage = `Kare ${currentFrame} / ${totalFrames} çiziliyor (%${Math.round(
        (currentFrame / Math.max(1, totalFrames)) * 100,
      )})`;
      const now = Date.now();
      if (now - lastBroadcastMs > 280 || currentFrame === totalFrames) {
        lastBroadcastMs = now;
        upsertJob(job);
        broadcastJobUpdate(job);
      }
    },
  });

  updateJobStage(job, 'finalizing', 96, 'Kapak görseli ve MP4 dosyası doğrulanıyor...');

  // Clean up previous output files if this was a re-render
  if (job.outputFile && job.outputFile !== outputFile) {
    const oldOut = safeResolveIn(OUTPUTS_DIR, job.outputFile);
    if (oldOut && fs.existsSync(oldOut)) {
      try {
        fs.unlinkSync(oldOut);
      } catch {
        // Ignore cleanup failure
      }
    }
  }
  if (job.posterFile && job.posterFile !== posterFile) {
    const oldPoster = safeResolveIn(OUTPUTS_DIR, job.posterFile);
    if (oldPoster && fs.existsSync(oldPoster)) {
      try {
        fs.unlinkSync(oldPoster);
      } catch {
        // Ignore cleanup failure
      }
    }
  }

  job.outputFile = outputFile;
  job.posterFile = posterFile;
  job.outputMeta = outputMeta;
  job.completedAt = new Date().toISOString();
  job.resumeHint = undefined;

  updateJobStage(
    job,
    'completed',
    100,
    `Video hazır (${outputMeta.durationSec} sn · ${outputMeta.renderElapsedSec} sn içinde kodlandı).`,
  );
}

async function runFullJobPipeline(jobId: string, renderOnly = false): Promise<void> {
  if (activeJobIds.has(jobId)) return;
  const job = getJobById(jobId);
  if (!job) return;

  activeJobIds.add(jobId);
  try {
    if (renderOnly && job.script) {
      await runRenderOnlyPipeline(job);
      return;
    }

    // @MikoIf narrator-upload workflow: research via Google Search -> write chaptered narrator script -> pause at awaiting_voiceover
    if (job.voiceMode === 'narrator_upload' && !job.seriesId) {
      updateJobStage(
        job,
        'researching',
        18,
        'Konu bilimsel ve tarihî kaynaklarda araştırılıyor...',
        { errorMessage: undefined, resumeHint: 'analyze' },
      );

      const { analysis, script } = await generateMikoNarratorScript({
        topic: job.userBrief || job.title,
        aspectRatio: job.aspectRatio,
        targetDurationSec: job.targetDurationSec,
        channelStyle: job.channelStyle ?? 'miko',
        onStatus: (msg) => {
          job.stageMessage = msg;
          appendJobLog(job, job.stage === 'researching' ? 'researching' : 'scripting', msg);
          upsertJob(job);
          broadcastJobUpdate(job);
        },
      });

      script.channelStyle = job.channelStyle ?? 'miko';
      script.voiceMode = 'narrator_upload';
      script.contentFormat = job.contentFormat ?? (job.targetDurationSec >= 300 ? 'long' : 'short');
      job.analysis = analysis;
      job.script = script;
      job.researchSources = script.researchSources ?? [];
      job.title = script.title || job.title;

      updateJobStage(
        job,
        'awaiting_voiceover',
        60,
        'Anlatıcı senaryosu ve kaynaklar hazır! Ses kaydınızı yükleyin veya müzikli önizleme oluşturun.',
        { resumeHint: 'render' },
      );
      return;
    }

    // Series episode OR long single video (> 75s): use cohesive SeriesBible + 2-act episode writer!
    const isSeriesEpisode = Boolean(job.seriesId);
    const isLongSingle = !isSeriesEpisode && job.targetDurationSec > 75;

    if (isSeriesEpisode || isLongSingle) {
      const seriesKey = job.seriesId ?? `long_${job.id}`;
      let bible = getSeriesBible(seriesKey);

      if (!bible) {
        let sourcePath: string | undefined;
        let sourceMime: string | undefined;
        if (job.mode === 'reference' && job.sourceFile) {
          sourcePath = safeResolveIn(UPLOADS_DIR, job.sourceFile) ?? undefined;
          if (!sourcePath || !fs.existsSync(sourcePath)) {
            throw new Error('Yüklenen referans video dosyası diskte bulunamadı.');
          }
          updateJobStage(
            job,
            'inspecting',
            10,
            'Referans video özellikleri okunuyor ve kareler çıkarılıyor...',
            { errorMessage: undefined, resumeHint: 'analyze' },
          );
          const meta = await probeVideoFile(
            sourcePath,
            job.sourceMeta?.originalName ?? job.sourceFile,
            job.sourceMeta?.mimeType ?? 'video/mp4',
          );
          sourceMime = meta.mimeType;
          const keyframes = await extractKeyframes({
            videoPath: sourcePath,
            durationSec: meta.durationSec,
            outDir: KEYFRAMES_DIR,
            prefix: seriesKey,
            count: 4,
          });
          // Share sourceMeta & keyframes across all episodes of the series
          const siblings = isSeriesEpisode
            ? loadJobs().filter((j) => j.seriesId === seriesKey)
            : [job];
          for (const sib of siblings) {
            sib.sourceMeta = meta;
            sib.keyframeFiles = keyframes;
            upsertJob(sib);
            broadcastJobUpdate(sib);
          }
        }

        const totalEps = isSeriesEpisode ? job.totalEpisodes ?? 1 : 1;
        updateJobStage(
          job,
          'analyzing',
          22,
          isSeriesEpisode
            ? `${totalEps} bölümlük dizi evreni, karakterler ve sezon planı oluşturuluyor...`
            : 'Uzun video için 2 perdeli çizgi film yapısı ve karakter kadrosu hazırlanıyor...',
          { errorMessage: undefined, resumeHint: 'analyze' },
        );

        bible = await generateSeriesBible({
          seriesId: seriesKey,
          aspectRatio: job.aspectRatio,
          targetEpisodeDurationSec: job.targetDurationSec,
          totalEpisodes: totalEps,
          themePreset: job.themePreset,
          userBrief: job.userBrief,
          seriesTitleHint: job.seriesTitle || job.title,
          videoPath: sourcePath,
          mimeType: sourceMime,
          onStatus: (msg) => {
            job.stageMessage = msg;
            appendJobLog(job, 'analyzing', msg);
            upsertJob(job);
            broadcastJobUpdate(job);
          },
        });

        bible.channelStyle = job.channelStyle ?? bible.channelStyle ?? 'stickman';
        upsertSeriesBible(bible);

        // Apply series titles, outlines & shared analysis onto every sibling episode card
        if (isSeriesEpisode) {
          const siblings = loadJobs().filter((j) => j.seriesId === seriesKey);
          for (const sib of siblings) {
            const epNum = sib.episodeNumber ?? 1;
            const epOut = bible.episodes[epNum - 1];
            sib.seriesTitle = bible.seriesTitle;
            sib.analysis = bible.analysis;
            if (epOut) {
              sib.title = `${bible.seriesTitle} — Bölüm ${epNum}: ${epOut.title}`.slice(0, 88);
              sib.episodeSummary = epOut.summary;
              sib.episodeCliffhanger = epOut.cliffhanger;
            }
            if (sib.id !== job.id && sib.stage === 'uploaded') {
              sib.stageMessage = `Sırada bekliyor · ${epOut?.title ?? `Bölüm ${epNum}`}`;
            }
            upsertJob(sib);
            broadcastJobUpdate(sib);
          }
        }
      }

      const epIdx = Math.max(0, (job.episodeNumber ?? 1) - 1);
      const episodeOutline = bible.episodes[epIdx] ?? {
        episodeNumber: epIdx + 1,
        title: job.title,
        summary: job.userBrief || bible.conceptSummary,
        cliffhanger: 'Büyük sır açığa çıkar.',
        locationFocus: 'agency_wall' as const,
      };
      const prevEp = epIdx > 0 ? bible.episodes[epIdx - 1] : undefined;
      const nextEp = epIdx + 1 < bible.episodes.length ? bible.episodes[epIdx + 1] : undefined;

      updateJobStage(
        job,
        'scripting',
        38,
        isSeriesEpisode
          ? `Bölüm ${episodeOutline.episodeNumber}/${bible.totalEpisodes} uzun senaryosu yazılıyor...`
          : 'Uzun 2D çizgi film senaryosu yazılıyor...',
        { resumeHint: 'analyze' },
      );

      const script = await generateEpisodeScript({
        bible,
        episode: episodeOutline,
        prevEpisode: prevEp,
        nextEpisode: nextEp,
        onStatus: (msg) => {
          job.stageMessage = msg;
          appendJobLog(job, 'scripting', msg);
          upsertJob(job);
          broadcastJobUpdate(job);
        },
      });

      script.channelStyle = job.channelStyle ?? bible.channelStyle ?? script.channelStyle ?? 'stickman';
      script.contentFormat = job.contentFormat ?? (job.targetDurationSec >= 90 ? 'long' : 'short');
      job.analysis = bible.analysis;
      job.script = script;
      job.seriesTitle = bible.seriesTitle;
      job.title = isSeriesEpisode
        ? `${bible.seriesTitle} — Bölüm ${episodeOutline.episodeNumber}: ${episodeOutline.title}`.slice(0, 88)
        : script.title || job.title;

      updateJobStage(
        job,
        'scripting',
        52,
        `${script.shots.length} sahnelik senaryo ve ${script.characters.length} karakter hazır.`,
        { resumeHint: 'render' },
      );
    } else if (job.mode === 'reference' && job.sourceFile) {
      const sourcePath = safeResolveIn(UPLOADS_DIR, job.sourceFile);
      if (!sourcePath || !fs.existsSync(sourcePath)) {
        throw new Error('Yüklenen referans video dosyası diskte bulunamadı.');
      }

      updateJobStage(
        job,
        'inspecting',
        12,
        'Video özellikleri okunuyor ve önizleme kareleri çıkarılıyor...',
        { errorMessage: undefined, resumeHint: 'analyze' },
      );

      const meta = await probeVideoFile(
        sourcePath,
        job.sourceMeta?.originalName ?? job.sourceFile,
        job.sourceMeta?.mimeType ?? 'video/mp4',
      );
      job.sourceMeta = meta;

      const keyframes = await extractKeyframes({
        videoPath: sourcePath,
        durationSec: meta.durationSec,
        outDir: KEYFRAMES_DIR,
        prefix: job.id,
        count: 4,
      });
      job.keyframeFiles = keyframes;
      upsertJob(job);
      broadcastJobUpdate(job);

      updateJobStage(
        job,
        'analyzing',
        26,
        'Referans video izleniyor, kanca ve tempo mantığı analiz ediliyor...',
      );

      const { analysis, script } = await analyzeReferenceVideoAndScript({
        videoPath: sourcePath,
        mimeType: meta.mimeType,
        aspectRatio: job.aspectRatio,
        targetDurationSec: job.targetDurationSec,
        themePreset: job.themePreset,
        userBrief: job.userBrief,
        onStatus: (msg) => {
          job.stageMessage = msg;
          appendJobLog(job, 'analyzing', msg);
          upsertJob(job);
          broadcastJobUpdate(job);
        },
      });

      script.channelStyle = job.channelStyle ?? script.channelStyle ?? 'stickman';
      script.contentFormat = job.contentFormat ?? (job.targetDurationSec >= 90 ? 'long' : 'short');
      job.analysis = analysis;
      job.script = script;
      job.title = script.title || job.title;

      updateJobStage(
        job,
        'scripting',
        52,
        `${script.shots.length} sahnelik özgün 2D çizgi film senaryosu ve karakter kadrosu hazır.`,
        { resumeHint: 'render' },
      );
    } else {
      updateJobStage(
        job,
        'analyzing',
        22,
        'Viral kurgu mantığı ve hedef kitle stratejisi oluşturuluyor...',
        { errorMessage: undefined, resumeHint: 'analyze' },
      );

      const { analysis, script } = await generatePromptOnlyViralScript({
        aspectRatio: job.aspectRatio,
        targetDurationSec: job.targetDurationSec,
        themePreset: job.themePreset,
        userBrief: job.userBrief,
        onStatus: (msg) => {
          job.stageMessage = msg;
          appendJobLog(job, 'analyzing', msg);
          upsertJob(job);
          broadcastJobUpdate(job);
        },
      });

      script.channelStyle = job.channelStyle ?? script.channelStyle ?? 'stickman';
      script.contentFormat = job.contentFormat ?? (job.targetDurationSec >= 90 ? 'long' : 'short');
      job.analysis = analysis;
      job.script = script;
      job.title = script.title || job.title;

      updateJobStage(
        job,
        'scripting',
        52,
        `${script.shots.length} sahnelik özgün 2D çizgi film senaryosu ve karakter kadrosu hazır.`,
        { resumeHint: 'render' },
      );
    }

    await runRenderOnlyPipeline(job);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    job.errorMessage = message;
    updateJobStage(job, 'failed', job.progress, message);
  } finally {
    activeJobIds.delete(jobId);
  }
}

// Sequential background queue so multi-episode series (e.g. 10x ~3 min) never overload CPU/memory
const jobQueue: Array<{ jobId: string; renderOnly: boolean }> = [];
let queueDraining = false;

function enqueueJob(jobId: string, renderOnly = false): void {
  if (activeJobIds.has(jobId)) return;
  if (jobQueue.some((item) => item.jobId === jobId)) return;
  jobQueue.push({ jobId, renderOnly });
  if (!queueDraining) {
    void drainJobQueue();
  }
}

async function drainJobQueue(): Promise<void> {
  if (queueDraining) return;
  queueDraining = true;
  try {
    while (jobQueue.length > 0) {
      const next = jobQueue.shift()!;
      await runFullJobPipeline(next.jobId, next.renderOnly);
    }
  } finally {
    queueDraining = false;
  }
}

// Recover interrupted jobs automatically after a server restart (ordered by episodeNumber!)
function resumeInterruptedJobsOnBoot(): void {
  const jobs = loadJobs()
    .filter(
      (j) =>
        j.stage !== 'completed' &&
        j.stage !== 'failed' &&
        j.stage !== 'awaiting_voiceover',
    )
    .sort((a, b) => {
      if (a.seriesId && a.seriesId === b.seriesId) {
        return (a.episodeNumber ?? 0) - (b.episodeNumber ?? 0);
      }
      return a.createdAt.localeCompare(b.createdAt);
    });

  for (const job of jobs) {
    if (job.script) {
      appendJobLog(job, job.stage, 'Sunucu yeniden başladı — video çizim aşaması sıraya alındı.');
      upsertJob(job);
      enqueueJob(job.id, true);
    } else if (job.mode === 'prompt' || job.sourceFile) {
      appendJobLog(job, job.stage, 'Sunucu yeniden başladı — analiz/üretim aşaması sıraya alındı.');
      upsertJob(job);
      enqueueJob(job.id, false);
    }
  }
}

// Auth middleware using Bearer token held in React memory
function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  return authHeader.slice(7).trim() || null;
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!verifySessionToken(token)) {
    res.status(401).json({ error: 'Oturum gerekli. Lütfen panel şifresiyle giriş yapın.' });
    return;
  }
  next();
}

// Multer config for real uploaded reference videos
const ALLOWED_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mkv']);
const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureDirectories();
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_EXTS.has(ext) ? ext : '.mp4';
    cb(null, `ref_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: 120 * 1024 * 1024 }, // 120MB
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mimeOk =
      file.mimetype.startsWith('video/') || file.mimetype === 'application/octet-stream';
    if (ALLOWED_EXTS.has(ext) || mimeOk) {
      cb(null, true);
    } else {
      cb(new Error('Yalnızca video dosyaları (.mp4, .mov, .webm, .m4v) yüklenebilir.'));
    }
  },
});

// Multer config for user-recorded Turkish narrator voiceover uploads
const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.webm', '.flac']);
const audioStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureDirectories();
    cb(null, VOICEOVERS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_AUDIO_EXTS.has(ext) ? ext : '.mp3';
    cb(null, `vo_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  },
});

const audioUpload = multer({
  storage: audioStorage,
  limits: { fileSize: 150 * 1024 * 1024 }, // 150MB
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mimeOk =
      file.mimetype.startsWith('audio/') ||
      file.mimetype === 'video/webm' ||
      file.mimetype === 'application/octet-stream';
    if (ALLOWED_AUDIO_EXTS.has(ext) || mimeOk) {
      cb(null, true);
    } else {
      cb(new Error('Yalnızca ses dosyaları (.mp3, .wav, .m4a, .aac, .ogg, .webm, .flac) yüklenebilir.'));
    }
  },
});

// ---------------- Auth Endpoints ----------------

app.get('/api/auth/status', (req: Request, res: Response) => {
  const cfg = getAuthConfigStatus();
  const token = extractBearerToken(req);
  const authenticated = cfg.configured && verifySessionToken(token);
  res.json({
    configured: cfg.configured,
    envManaged: cfg.envManaged,
    authenticated,
  });
});

app.post('/api/auth/setup', (req: Request, res: Response) => {
  const password = String(req.body?.password ?? '');
  const result = claimInitialPassword(password);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const token = createSession();
  res.status(201).json({ token });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const cfg = getAuthConfigStatus();
  if (!cfg.configured) {
    res.status(400).json({ error: 'Henüz panel şifresi belirlenmemiş.' });
    return;
  }
  const password = String(req.body?.password ?? '');
  if (!verifyPassword(password)) {
    res.status(401).json({ error: 'Şifre hatalı. Lütfen tekrar deneyin.' });
    return;
  }
  const token = createSession();
  res.json({ token });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  revokeSessionToken(token);
  res.json({ ok: true });
});

app.post('/api/auth/change-password', requireAuth, (req: Request, res: Response) => {
  const currentPassword = String(req.body?.currentPassword ?? '');
  const newPassword = String(req.body?.newPassword ?? '');
  const result = updatePanelPassword(currentPassword, newPassword);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const token = createSession();
  res.json({ ok: true, token });
});

// ---------------- Live SSE Stream ----------------

app.post('/api/events/ticket', requireAuth, (_req: Request, res: Response) => {
  res.json({ ticket: mintSseTicket() });
});

app.get('/api/events', (req: Request, res: Response) => {
  const ticket = typeof req.query.ticket === 'string' ? req.query.ticket : undefined;
  const bearer = extractBearerToken(req);
  if (!consumeSseTicket(ticket) && !verifySessionToken(bearer)) {
    res.status(401).json({ error: 'Yetkisiz canlı bağlantı.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
  sseClients.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
});

// ---------------- Protected Media Streaming (HMAC signed + Range) ----------------

function streamFileWithRange(req: Request, res: Response, filePath: string, mimeType: string, downloadName?: string): void {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  if (downloadName) {
    const safeName = downloadName.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
  }

  const range = req.headers.range;
  if (range) {
    const match = range.match(/bytes=(\d+)-(\d*)/);
    if (!match) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    const start = Number.parseInt(match[1], 10);
    const end = match[2] ? Math.min(fileSize - 1, Number.parseInt(match[2], 10)) : fileSize - 1;
    if (start >= fileSize || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(end - start + 1));
    fs.createReadStream(filePath, { start, end }).pipe(res);
  } else {
    res.setHeader('Content-Length', String(fileSize));
    fs.createReadStream(filePath).pipe(res);
  }
}

app.get('/api/media/:jobId/:kind', (req: Request, res: Response) => {
  const jobId = String(req.params.jobId ?? '');
  const kind = String(req.params.kind ?? '');
  const download = req.query.dl === '1';
  const exp = typeof req.query.exp === 'string' ? req.query.exp : undefined;
  const sig = typeof req.query.sig === 'string' ? req.query.sig : undefined;

  if (kind !== 'source' && kind !== 'output' && kind !== 'poster') {
    res.status(400).json({ error: 'Geçersiz medya türü.' });
    return;
  }
  if (!verifyMediaSignature(jobId, kind, exp, sig, undefined, download)) {
    res.status(403).json({ error: 'Medya bağlantısı geçersiz veya süresi dolmuş.' });
    return;
  }

  const job = getJobById(jobId);
  if (!job) {
    res.status(404).json({ error: 'Proje bulunamadı.' });
    return;
  }

  if (kind === 'source' && job.sourceFile) {
    const p = safeResolveIn(UPLOADS_DIR, job.sourceFile);
    if (!p || !fs.existsSync(p)) {
      res.status(404).json({ error: 'Kaynak video bulunamadı.' });
      return;
    }
    streamFileWithRange(req, res, p, job.sourceMeta?.mimeType || 'video/mp4');
    return;
  }
  if (kind === 'output' && job.outputFile) {
    const p = safeResolveIn(OUTPUTS_DIR, job.outputFile);
    if (!p || !fs.existsSync(p)) {
      res.status(404).json({ error: 'Üretilen video bulunamadı.' });
      return;
    }
    const dlName = download ? `karestudio-${job.id}.mp4` : undefined;
    streamFileWithRange(req, res, p, 'video/mp4', dlName);
    return;
  }
  if (kind === 'poster' && job.posterFile) {
    const p = safeResolveIn(OUTPUTS_DIR, job.posterFile);
    if (!p || !fs.existsSync(p)) {
      res.status(404).json({ error: 'Kapak görseli bulunamadı.' });
      return;
    }
    streamFileWithRange(req, res, p, 'image/jpeg');
    return;
  }

  res.status(404).json({ error: 'Dosya mevcut değil.' });
});

app.get('/api/media/:jobId/keyframe/:fileName', (req: Request, res: Response) => {
  const jobId = String(req.params.jobId ?? '');
  const fileName = String(req.params.fileName ?? '');
  const exp = typeof req.query.exp === 'string' ? req.query.exp : undefined;
  const sig = typeof req.query.sig === 'string' ? req.query.sig : undefined;

  if (!verifyMediaSignature(jobId, 'keyframe', exp, sig, fileName, false)) {
    res.status(403).json({ error: 'Bağlantı geçersiz.' });
    return;
  }
  const job = getJobById(jobId);
  if (!job || !job.keyframeFiles.includes(fileName)) {
    res.status(404).json({ error: 'Kare bulunamadı.' });
    return;
  }
  const p = safeResolveIn(KEYFRAMES_DIR, fileName);
  if (!p || !fs.existsSync(p)) {
    res.status(404).json({ error: 'Kare dosyası bulunamadı.' });
    return;
  }
  streamFileWithRange(req, res, p, 'image/jpeg');
});

// ---------------- Jobs & Video Production Endpoints ----------------

app.get('/api/stats', requireAuth, (_req: Request, res: Response) => {
  const jobs = loadJobs();
  const completed = jobs.filter((j) => j.stage === 'completed');
  const active = jobs.filter((j) => j.stage !== 'completed' && j.stage !== 'failed');
  const failed = jobs.filter((j) => j.stage === 'failed');
  const totalGeneratedSec = completed.reduce((sum, j) => sum + (j.outputMeta?.durationSec ?? 0), 0);

  res.json({
    totalJobs: jobs.length,
    completedJobs: completed.length,
    activeJobs: active.length,
    failedJobs: failed.length,
    uploadsBytes: getDirectorySizeBytes(UPLOADS_DIR),
    outputsBytes: getDirectorySizeBytes(OUTPUTS_DIR),
    uptimeSec: Math.floor(process.uptime()),
    totalGeneratedSec: Math.round(totalGeneratedSec * 10) / 10,
  });
});

app.get('/api/jobs', requireAuth, (_req: Request, res: Response) => {
  const jobs = loadJobs().map(toPublicJob);
  res.json({ jobs });
});

app.get('/api/jobs/:id', requireAuth, (req: Request, res: Response) => {
  const job = getJobById(String(req.params.id ?? ''));
  if (!job) {
    res.status(404).json({ error: 'Proje bulunamadı.' });
    return;
  }
  res.json({ job: toPublicJob(job) });
});

const VALID_THEMES = new Set<VisualThemePreset>([
  'auto',
  'obsidian-ember',
  'editorial-light',
  'deep-cobalt',
  'emerald-night',
  'crimson-cut',
]);

app.post('/api/jobs/upload', requireAuth, (req: Request, res: Response) => {
  upload.single('video')(req, res, (uploadErr: unknown) => {
    if (uploadErr) {
      const msg = uploadErr instanceof Error ? uploadErr.message : 'Dosya yüklenemedi.';
      res.status(400).json({ error: msg });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Lütfen bir referans video dosyası seçin.' });
      return;
    }

    const aspectRatio: AspectRatio = req.body?.aspectRatio === '16:9' ? '16:9' : '9:16';
    const rawDur = Number.parseInt(String(req.body?.targetDurationSec ?? '180'), 10);
    const targetDurationSec = Math.max(30, Math.min(1200, Number.isFinite(rawDur) ? rawDur : 180));
    const rawEps = Number.parseInt(String(req.body?.episodeCount ?? '1'), 10);
    const episodeCount = Math.max(1, Math.min(10, Number.isFinite(rawEps) ? rawEps : 1));
    const rawTheme = String(req.body?.themePreset ?? 'auto') as VisualThemePreset;
    const themePreset: VisualThemePreset = VALID_THEMES.has(rawTheme) ? rawTheme : 'auto';
    const rawStyle = String(req.body?.channelStyle ?? 'miko');
    const channelStyle: ChannelStyle =
      rawStyle === 'puppet' ? 'puppet' : rawStyle === 'stickman' ? 'stickman' : 'miko';
    const voiceMode: VoiceMode =
      req.body?.voiceMode === 'ai_tts' ? 'ai_tts' : 'narrator_upload';
    const contentFormat: 'long' | 'short' = targetDurationSec >= 300 || aspectRatio === '16:9' ? 'long' : 'short';
    const userBrief = String(req.body?.userBrief ?? '').trim().slice(0, 800);
    const customTitle = String(req.body?.title ?? '').trim().slice(0, 80);
    const baseTitle = customTitle || file.originalname.replace(/\.[^.]+$/, '').slice(0, 56) || 'Yeni Video Projesi';
    const seriesId = episodeCount > 1 ? `ser_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}` : undefined;

    const createdJobs: VideoJobRecord[] = [];
    const now = new Date().toISOString();

    for (let ep = 1; ep <= episodeCount; ep++) {
      const id = `vid_${Date.now().toString(36)}_${ep}_${crypto.randomBytes(2).toString('hex')}`;
      const job: VideoJobRecord = {
        id,
        mode: 'reference',
        title: episodeCount > 1 ? `${baseTitle} — Bölüm ${ep}/${episodeCount}` : baseTitle,
        userBrief,
        aspectRatio,
        targetDurationSec,
        themePreset,
        stage: 'uploaded',
        progress: 5,
        stageMessage:
          episodeCount > 1
            ? ep === 1
              ? 'Referans video yüklendi, dizi planı hazırlanıyor...'
              : `Sırada bekliyor (Bölüm ${ep}/${episodeCount})`
            : 'Referans video yüklendi, sıraya alındı.',
        currentFrame: 0,
        totalFrames: 0,
        createdAt: now,
        updatedAt: now,
        sourceFile: file.filename,
        sourceMeta: {
          originalName: file.originalname,
          mimeType: file.mimetype || 'video/mp4',
          sizeBytes: file.size,
          durationSec: 0,
          width: 0,
          height: 0,
          fps: 30,
          hasAudio: false,
        },
        keyframeFiles: [],
        logs: [],
        resumeHint: 'analyze',
        seriesId,
        seriesTitle: episodeCount > 1 ? baseTitle : undefined,
        episodeNumber: episodeCount > 1 ? ep : undefined,
        totalEpisodes: episodeCount > 1 ? episodeCount : undefined,
        channelStyle,
        contentFormat,
        voiceMode,
      };
      appendJobLog(
        job,
        'uploaded',
        episodeCount > 1
          ? `Referans video kaydedildi (${episodeCount} bölümlük dizi · Bölüm ${ep}).`
          : `Referans video kaydedildi (${(file.size / (1024 * 1024)).toFixed(1)} MB).`,
      );
      createdJobs.push(job);
    }

    // Store in reverse push order so Episode 1 sits at top of queue
    for (let i = createdJobs.length - 1; i >= 0; i--) {
      upsertJob(createdJobs[i]);
      broadcastJobUpdate(createdJobs[i]);
    }

    res.status(201).json({
      job: toPublicJob(createdJobs[0]),
      jobs: createdJobs.map(toPublicJob),
    });

    for (const j of createdJobs) {
      enqueueJob(j.id, false);
    }
  });
});

app.post('/api/jobs/from-prompt', requireAuth, (req: Request, res: Response) => {
  const userBrief = String(req.body?.userBrief ?? '').trim().slice(0, 800);
  if (userBrief.length < 6) {
    res.status(400).json({ error: 'Lütfen üretilecek video için kısa bir konu veya fikir yazın.' });
    return;
  }
  const aspectRatio: AspectRatio = req.body?.aspectRatio === '16:9' ? '16:9' : '9:16';
  const rawDur = Number.parseInt(String(req.body?.targetDurationSec ?? '720'), 10);
  const targetDurationSec = Math.max(30, Math.min(1200, Number.isFinite(rawDur) ? rawDur : 720));
  const rawEps = Number.parseInt(String(req.body?.episodeCount ?? '1'), 10);
  const episodeCount = Math.max(1, Math.min(10, Number.isFinite(rawEps) ? rawEps : 1));
  const rawTheme = String(req.body?.themePreset ?? 'obsidian-ember') as VisualThemePreset;
  const themePreset: VisualThemePreset = VALID_THEMES.has(rawTheme) ? rawTheme : 'obsidian-ember';
  const rawStyle = String(req.body?.channelStyle ?? 'miko');
  const channelStyle: ChannelStyle =
    rawStyle === 'puppet' ? 'puppet' : rawStyle === 'stickman' ? 'stickman' : 'miko';
  const voiceMode: VoiceMode =
    req.body?.voiceMode === 'ai_tts' ? 'ai_tts' : 'narrator_upload';
  const contentFormat: 'long' | 'short' = targetDurationSec >= 300 || aspectRatio === '16:9' ? 'long' : 'short';
  const customTitle = String(req.body?.title ?? '').trim().slice(0, 80);
  const baseTitle = customTitle || userBrief.slice(0, 52);
  const seriesId = episodeCount > 1 ? `ser_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}` : undefined;

  const createdJobs: VideoJobRecord[] = [];
  const now = new Date().toISOString();

  for (let ep = 1; ep <= episodeCount; ep++) {
    const id = `vid_${Date.now().toString(36)}_${ep}_${crypto.randomBytes(2).toString('hex')}`;
    const job: VideoJobRecord = {
      id,
      mode: 'prompt',
      title: episodeCount > 1 ? `${baseTitle} — Bölüm ${ep}/${episodeCount}` : baseTitle,
      userBrief,
      aspectRatio,
      targetDurationSec,
      themePreset,
      stage: 'uploaded',
      progress: 5,
      stageMessage:
        episodeCount > 1
          ? ep === 1
            ? `${episodeCount} bölümlük dizi planlanıyor...`
            : `Sırada bekliyor (Bölüm ${ep}/${episodeCount})`
          : 'Proje oluşturuldu, özgün kurgu hazırlanıyor.',
      currentFrame: 0,
      totalFrames: 0,
      createdAt: now,
      updatedAt: now,
      keyframeFiles: [],
      logs: [],
      resumeHint: 'analyze',
      seriesId,
      seriesTitle: episodeCount > 1 ? baseTitle : undefined,
      episodeNumber: episodeCount > 1 ? ep : undefined,
      totalEpisodes: episodeCount > 1 ? episodeCount : undefined,
      channelStyle,
      contentFormat,
      voiceMode,
    };
    appendJobLog(
      job,
      'uploaded',
      episodeCount > 1
        ? `Metin tabanlı ${episodeCount} bölümlük kısa dizi başlatıldı (Bölüm ${ep}).`
        : 'Metin tabanlı özgün video projesi başlatıldı.',
    );
    createdJobs.push(job);
  }

  for (let i = createdJobs.length - 1; i >= 0; i--) {
    upsertJob(createdJobs[i]);
    broadcastJobUpdate(createdJobs[i]);
  }

  res.status(201).json({
    job: toPublicJob(createdJobs[0]),
    jobs: createdJobs.map(toPublicJob),
  });

  for (const j of createdJobs) {
    enqueueJob(j.id, false);
  }
});

app.post('/api/jobs/:id/retry', requireAuth, (req: Request, res: Response) => {
  const job = getJobById(String(req.params.id ?? ''));
  if (!job) {
    res.status(404).json({ error: 'Proje bulunamadı.' });
    return;
  }
  if (activeJobIds.has(job.id)) {
    res.status(409).json({ error: 'Bu proje zaten işleniyor.' });
    return;
  }
  const renderOnly = Boolean(job.script && req.body?.renderOnly !== false);
  job.errorMessage = undefined;
  updateJobStage(
    job,
    renderOnly ? 'audio_synth' : 'uploaded',
    renderOnly ? 58 : 6,
    renderOnly ? 'Mevcut senaryo ile video yeniden çiziliyor...' : 'Proje baştan analiz ediliyor...',
  );
  res.json({ job: toPublicJob(job) });
  enqueueJob(job.id, renderOnly);
});

app.put('/api/jobs/:id/script', requireAuth, (req: Request, res: Response) => {
  const job = getJobById(String(req.params.id ?? ''));
  if (!job) {
    res.status(404).json({ error: 'Proje bulunamadı.' });
    return;
  }
  if (activeJobIds.has(job.id)) {
    res.status(409).json({ error: 'Video çizilirken düzenleme yapılamaz.' });
    return;
  }
  const nextScript = req.body?.script as VideoScript | undefined;
  if (!nextScript || !Array.isArray(nextScript.shots) || nextScript.shots.length === 0) {
    res.status(400).json({ error: 'Geçerli sahne verisi gönderilmedi.' });
    return;
  }

  nextScript.shots = nextScript.shots.slice(0, 80).map((sh, i) => ({
    ...sh,
    order: i + 1,
    dialogue: String(sh.dialogue || '').trim().slice(0, 600),
    emphasisWord: String(sh.emphasisWord || '').slice(0, 28),
    wallPosterTitle: String(sh.wallPosterTitle || 'FIRSAT').slice(0, 36),
    wallPosterBigText: String(sh.wallPosterBigText || '10 GB').slice(0, 24),
  }));

  if (req.body?.themePreset && req.body.themePreset !== 'auto') {
    const preset = req.body.themePreset as Exclude<VisualThemePreset, 'auto'>;
    if (VALID_THEMES.has(preset)) {
      nextScript.palette = getPresetPalette(preset);
      job.themePreset = preset;
    }
  }

  job.script = nextScript;
  job.title = String(nextScript.title || job.title).slice(0, 88);
  job.errorMessage = undefined;
  if (req.body?.aspectRatio === '9:16' || req.body?.aspectRatio === '16:9') {
    job.aspectRatio = req.body.aspectRatio;
  }

  const isWaitingForVoice =
    (job.voiceMode === 'narrator_upload' || nextScript.voiceMode === 'narrator_upload') &&
    !job.voiceoverFile;

  if (isWaitingForVoice) {
    updateJobStage(
      job,
      'awaiting_voiceover',
      60,
      'Düzenlenen senaryo kaydedildi. Ses kaydınızı yükleyin veya müzikli önizleme oluşturun.',
    );
    res.json({ job: toPublicJob(job) });
    return;
  }

  updateJobStage(job, 'audio_synth', 56, 'Düzenlenen replikler kaydedildi, yeniden senkronlanıp çiziliyor...');
  res.json({ job: toPublicJob(job) });
  enqueueJob(job.id, true);
});

app.post('/api/jobs/:id/voiceover', requireAuth, (req: Request, res: Response) => {
  audioUpload.single('audio')(req, res, (uploadErr: unknown) => {
    if (uploadErr) {
      const msg = uploadErr instanceof Error ? uploadErr.message : 'Ses dosyası yüklenemedi.';
      res.status(400).json({ error: msg });
      return;
    }
    const id = String(req.params.id ?? '');
    const job = getJobById(id);
    const file = req.file;
    if (!job) {
      if (file) {
        try {
          fs.unlinkSync(file.path);
        } catch {
          // Ignore cleanup failure
        }
      }
      res.status(404).json({ error: 'Proje bulunamadı.' });
      return;
    }
    if (activeJobIds.has(job.id)) {
      if (file) {
        try {
          fs.unlinkSync(file.path);
        } catch {
          // Ignore cleanup failure
        }
      }
      res.status(409).json({ error: 'Video işlenirken ses dosyası değiştirilemez.' });
      return;
    }
    if (!job.script) {
      if (file) {
        try {
          fs.unlinkSync(file.path);
        } catch {
          // Ignore cleanup failure
        }
      }
      res.status(400).json({ error: 'Önce anlatıcı senaryosu oluşturulmalıdır.' });
      return;
    }
    if (!file) {
      res.status(400).json({ error: 'Lütfen bir seslendirme dosyası seçin (.mp3, .wav, .m4a, .ogg, .webm).' });
      return;
    }

    // Remove previous voiceover file if replacing
    if (job.voiceoverFile && job.voiceoverFile !== file.filename) {
      const oldVo = safeResolveIn(VOICEOVERS_DIR, job.voiceoverFile);
      if (oldVo && fs.existsSync(oldVo)) {
        try {
          fs.unlinkSync(oldVo);
        } catch {
          // Ignore cleanup failure
        }
      }
    }

    job.voiceMode = 'narrator_upload';
    job.script.voiceMode = 'narrator_upload';
    job.voiceoverFile = file.filename;
    job.voiceoverMeta = {
      originalName: file.originalname,
      mimeType: file.mimetype || 'audio/mpeg',
      sizeBytes: file.size,
      durationSec: 0,
    };
    job.errorMessage = undefined;

    updateJobStage(
      job,
      'audio_synth',
      58,
      `Ses kaydı yüklendi (${(file.size / (1024 * 1024)).toFixed(1)} MB). Sahnelere senkronlanıp video çiziliyor...`,
    );
    res.json({ job: toPublicJob(job) });
    enqueueJob(job.id, true);
  });
});

app.post('/api/jobs/:id/render-preview', requireAuth, (req: Request, res: Response) => {
  const job = getJobById(String(req.params.id ?? ''));
  if (!job) {
    res.status(404).json({ error: 'Proje bulunamadı.' });
    return;
  }
  if (activeJobIds.has(job.id)) {
    res.status(409).json({ error: 'Bu proje zaten işleniyor.' });
    return;
  }
  if (!job.script) {
    res.status(400).json({ error: 'Önizleme çizimi için önce senaryo oluşturulmalıdır.' });
    return;
  }
  job.errorMessage = undefined;
  job.voiceMode = 'narrator_upload';
  job.script.voiceMode = 'narrator_upload';
  updateJobStage(
    job,
    'audio_synth',
    58,
    job.voiceoverFile
      ? 'Mevcut ses kaydınız ve atmosferik müzik ile video çiziliyor...'
      : 'Atmosferik müzikli önizleme videosu çiziliyor (ses kaydınızı daha sonra yükleyebilirsiniz)...',
  );
  res.json({ job: toPublicJob(job) });
  enqueueJob(job.id, true);
});

app.delete('/api/jobs/:id', requireAuth, (req: Request, res: Response) => {
  const id = String(req.params.id ?? '');
  if (activeJobIds.has(id)) {
    res.status(409).json({ error: 'İşlenmekte olan bir proje silinemez.' });
    return;
  }
  const ok = deleteJobRecordAndFiles(id);
  if (!ok) {
    res.status(404).json({ error: 'Proje bulunamadı.' });
    return;
  }
  broadcastEvent('job:deleted', { id });
  res.json({ ok: true });
});

app.delete('/api/series/:seriesId', requireAuth, (req: Request, res: Response) => {
  const seriesId = String(req.params.seriesId ?? '');
  const jobs = loadJobs().filter((j) => j.seriesId === seriesId);
  if (jobs.some((j) => activeJobIds.has(j.id))) {
    res.status(409).json({ error: 'İşlenmekte olan bir dizi silinemez.' });
    return;
  }
  for (const j of jobs) {
    deleteJobRecordAndFiles(j.id);
    broadcastEvent('job:deleted', { id: j.id });
  }
  deleteSeriesBible(seriesId);
  res.json({ ok: true, deletedCount: jobs.length });
});

// ---------------- Daily Factory (2 Long + 10 Shorts @cubukadam.anlatiyor) ----------------

function getIstanbulNowParts(): { dateStr: string; hour: number; minute: number; label: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date());
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  const hour = Number.parseInt(pick('hour'), 10) || 0;
  const minute = Number.parseInt(pick('minute'), 10) || 0;
  return {
    dateStr: `${year}-${month}-${day}`,
    hour,
    minute,
    label: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
  };
}

let dailyBatchCreating = false;

async function triggerDailyBatch(override?: Partial<DailyScheduleConfig>): Promise<{
  batchId: string;
  dateStr: string;
  jobs: VideoJobRecord[];
  schedule: DailyScheduleConfig;
}> {
  if (dailyBatchCreating) {
    throw new Error('Günlük yayın paketi zaten oluşturuluyor, lütfen birkaç saniye bekleyin.');
  }
  dailyBatchCreating = true;
  try {
    const baseCfg = loadDailySchedule();
    const cfg: DailyScheduleConfig = {
      ...baseCfg,
      ...(override ?? {}),
      longCount: Math.max(1, Math.min(4, Math.round(Number(override?.longCount ?? baseCfg.longCount)))),
      longDurationSec: Math.max(
        90,
        Math.min(960, Math.round(Number(override?.longDurationSec ?? baseCfg.longDurationSec))),
      ),
      shortsCount: Math.max(
        1,
        Math.min(15, Math.round(Number(override?.shortsCount ?? baseCfg.shortsCount))),
      ),
      shortsDurationSec: Math.max(
        30,
        Math.min(180, Math.round(Number(override?.shortsDurationSec ?? baseCfg.shortsDurationSec))),
      ),
      channelStyle:
        override?.channelStyle === 'puppet' || override?.channelStyle === 'stickman' || override?.channelStyle === 'miko'
          ? override.channelStyle
          : baseCfg.channelStyle,
      nichePrompt: String(override?.nichePrompt ?? baseCfg.nichePrompt).trim().slice(0, 600) || baseCfg.nichePrompt,
    };

    const nowIst = getIstanbulNowParts();
    const existingJobs = loadJobs();
    const recentTitles = existingJobs.slice(0, 30).map((j) => j.title);

    const slate = await generateDailyChannelSlate({
      dateStr: nowIst.dateStr,
      longCount: cfg.longCount,
      longDurationSec: cfg.longDurationSec,
      shortsCount: cfg.shortsCount,
      shortsDurationSec: cfg.shortsDurationSec,
      nichePrompt: cfg.nichePrompt,
      channelStyle: cfg.channelStyle,
      recentTitles,
    });

    const batchId = `day_${nowIst.dateStr.replace(/-/g, '')}_${crypto.randomBytes(2).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const createdJobs: VideoJobRecord[] = [];
    let longIdx = 0;
    let shortIdx = 0;

    for (let i = 0; i < slate.length; i++) {
      const item = slate[i];
      const tag =
        item.format === 'long'
          ? `Uzun #${++longIdx}`
          : `Short #${++shortIdx}`;
      const id = `vid_${Date.now().toString(36)}_${i + 1}_${crypto.randomBytes(2).toString('hex')}`;
      const job: VideoJobRecord = {
        id,
        mode: 'prompt',
        title: item.title.slice(0, 88),
        userBrief: item.brief,
        aspectRatio: item.aspectRatio,
        targetDurationSec: item.durationSec,
        themePreset: 'obsidian-ember',
        stage: 'uploaded',
        progress: 5,
        stageMessage: `Günlük paket (${tag} · ${item.aspectRatio}) sıraya alındı.`,
        currentFrame: 0,
        totalFrames: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
        keyframeFiles: [],
        logs: [],
        resumeHint: 'analyze',
        channelStyle: cfg.channelStyle,
        contentFormat: item.format,
        voiceMode: cfg.channelStyle === 'miko' ? 'narrator_upload' : 'ai_tts',
        dailyBatchId: batchId,
        dailyBatchDate: nowIst.dateStr,
      };
      appendJobLog(
        job,
        'uploaded',
        `Günlük kanal paketi (${nowIst.dateStr} · ${tag}) oluşturuldu (${item.aspectRatio}, ~${item.durationSec} sn, ${cfg.channelStyle === 'miko' ? '@MikoIf Atmosferik' : cfg.channelStyle === 'stickman' ? 'Çubuk Adam' : 'Kukla 2D'}).`,
      );
      createdJobs.push(job);
    }

    // Store in reverse push order so Long #1 sits at the top of the queue
    for (let i = createdJobs.length - 1; i >= 0; i--) {
      upsertJob(createdJobs[i]);
      broadcastJobUpdate(createdJobs[i]);
    }

    const updatedSchedule = saveDailySchedule({
      ...baseCfg,
      lastRunDate: nowIst.dateStr,
      lastBatchId: batchId,
      lastBatchSummary: `${cfg.longCount} Uzun + ${cfg.shortsCount} Short (${nowIst.dateStr} ${nowIst.label} TSİ)`,
    });

    for (const j of createdJobs) {
      enqueueJob(j.id, false);
    }

    return {
      batchId,
      dateStr: nowIst.dateStr,
      jobs: createdJobs,
      schedule: updatedSchedule,
    };
  } finally {
    dailyBatchCreating = false;
  }
}

app.get('/api/daily/schedule', requireAuth, (_req: Request, res: Response) => {
  const schedule = loadDailySchedule();
  const istanbulNow = getIstanbulNowParts();
  const todayJobs = loadJobs().filter((j) => j.dailyBatchDate === istanbulNow.dateStr);
  const todayCompletedCount = todayJobs.filter((j) => j.stage === 'completed').length;
  res.json({
    schedule,
    istanbulNow,
    todayJobsCount: todayJobs.length,
    todayCompletedCount,
  });
});

app.put('/api/daily/schedule', requireAuth, (req: Request, res: Response) => {
  const current = loadDailySchedule();
  const body = (req.body ?? {}) as Partial<DailyScheduleConfig>;
  const saved = saveDailySchedule({
    ...current,
    enabled: typeof body.enabled === 'boolean' ? body.enabled : current.enabled,
    runHour: body.runHour !== undefined ? Number(body.runHour) : current.runHour,
    runMinute: body.runMinute !== undefined ? Number(body.runMinute) : current.runMinute,
    longCount: body.longCount !== undefined ? Number(body.longCount) : current.longCount,
    longDurationSec:
      body.longDurationSec !== undefined ? Number(body.longDurationSec) : current.longDurationSec,
    shortsCount: body.shortsCount !== undefined ? Number(body.shortsCount) : current.shortsCount,
    shortsDurationSec:
      body.shortsDurationSec !== undefined ? Number(body.shortsDurationSec) : current.shortsDurationSec,
    channelStyle:
      body.channelStyle === 'puppet' || body.channelStyle === 'stickman' || body.channelStyle === 'miko'
        ? body.channelStyle
        : current.channelStyle,
    nichePrompt: typeof body.nichePrompt === 'string' ? body.nichePrompt : current.nichePrompt,
  });
  const istanbulNow = getIstanbulNowParts();
  const todayJobs = loadJobs().filter((j) => j.dailyBatchDate === istanbulNow.dateStr);
  res.json({
    schedule: saved,
    istanbulNow,
    todayJobsCount: todayJobs.length,
    todayCompletedCount: todayJobs.filter((j) => j.stage === 'completed').length,
  });
});

app.post('/api/daily/run-now', requireAuth, async (req: Request, res: Response) => {
  try {
    const body = (req.body ?? {}) as Partial<DailyScheduleConfig>;
    const result = await triggerDailyBatch(body);
    res.status(201).json({
      batchId: result.batchId,
      dateStr: result.dateStr,
      jobs: result.jobs.map(toPublicJob),
      schedule: result.schedule,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Günlük paket başlatılamadı.';
    res.status(400).json({ error: msg });
  }
});

// ---------------- Frontend Hosting (Vite dev / static dist) ----------------

async function startServer(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[KareStüdyo] Sunucu çalışıyor: http://0.0.0.0:${PORT}`);
    resumeInterruptedJobsOnBoot();

    // Persistent daily factory scheduler (Istanbul UTC+3 check every 60s)
    const schedulerTimer = setInterval(() => {
      if (dailyBatchCreating) return;
      const cfg = loadDailySchedule();
      if (!cfg.enabled) return;
      const nowIst = getIstanbulNowParts();
      if (cfg.lastRunDate === nowIst.dateStr) return;
      const due =
        nowIst.hour > cfg.runHour ||
        (nowIst.hour === cfg.runHour && nowIst.minute >= cfg.runMinute);
      if (due) {
        console.log(`[KareStüdyo] Otomatik günlük üretim tetikleniyor (${nowIst.dateStr} ${nowIst.label} TSİ)`);
        void triggerDailyBatch().catch((err) => {
          console.error('[KareStüdyo] Otomatik günlük üretim hatası:', err);
        });
      }
    }, 60_000);
    schedulerTimer.unref?.();
  });
}

void startServer();
