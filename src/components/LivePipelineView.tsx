import {
  AlertCircle,
  Check,
  CheckCircle2,
  Loader2,
  Mic,
  Play,
  RotateCcw,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatDurationTr, retryJob } from '../api';
import { PIPELINE_STAGES, type JobStage, type VideoJobPublic } from '../types';

interface LivePipelineViewProps {
  jobs: VideoJobPublic[];
  selectedJobId: string | null;
  onSelectJob: (id: string) => void;
  onOpenJob: (job: VideoJobPublic) => void;
}

const STAGE_ORDER: JobStage[] = PIPELINE_STAGES.map((s) => s.id);

function stageRank(stage: JobStage): number {
  if (stage === 'completed') return STAGE_ORDER.length;
  const idx = STAGE_ORDER.indexOf(stage);
  return idx >= 0 ? idx : 0;
}

export function LivePipelineView({
  jobs,
  selectedJobId,
  onSelectJob,
  onOpenJob,
}: LivePipelineViewProps) {
  const [retrying, setRetrying] = useState(false);

  const activeJob =
    jobs.find((j) => j.id === selectedJobId) ??
    jobs.find((j) => j.stage !== 'completed' && j.stage !== 'failed') ??
    jobs[0] ??
    null;

  useEffect(() => {
    if (!selectedJobId && activeJob) {
      onSelectJob(activeJob.id);
    }
  }, [selectedJobId, activeJob, onSelectJob]);

  async function handleRetry(job: VideoJobPublic) {
    setRetrying(true);
    try {
      await retryJob(job.id, Boolean(job.script?.shots?.length));
    } finally {
      setRetrying(false);
    }
  }

  if (jobs.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#2B323E] bg-[#0D1015] p-12 text-center">
        <p className="text-base font-medium text-white mb-1">Henüz aktif üretim yok</p>
        <p className="text-sm text-[#8A94A6]">
          Yeni bir referans video yüklediğinizde tüm aşamalar burada canlı olarak görünür.
        </p>
      </div>
    );
  }

  const currentRank = activeJob ? stageRank(activeJob.stage) : 0;

  return (
    <div className="grid lg:grid-cols-12 gap-8 items-start">
      {/* Job Queue Selector */}
      <div className="lg:col-span-4 rounded-xl border border-[#1F242D] bg-[#0E1116] divide-y divide-[#1F242D] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#1F242D] flex items-center justify-between">
          <span className="text-xs font-medium text-[#A0A8B8]">İşlem Kuyruğu</span>
          <span className="font-mono text-xs text-[#6E7788] tabular-nums">{jobs.length}</span>
        </div>
        <div className="max-h-[600px] overflow-y-auto divide-y divide-[#1F242D]">
          {jobs.map((job) => {
            const isSelected = activeJob?.id === job.id;
            const isWaitingVoice = job.stage === 'awaiting_voiceover';
            const isRunning =
              job.stage !== 'completed' && job.stage !== 'failed' && !isWaitingVoice;
            return (
              <button
                key={job.id}
                type="button"
                onClick={() => onSelectJob(job.id)}
                className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                  isSelected ? 'bg-[#171B22]' : 'hover:bg-[#13171F]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-medium text-white truncate">
                    {job.episodeNumber && job.totalEpisodes ? `B${job.episodeNumber}/${job.totalEpisodes} · ` : ''}
                    {job.title}
                  </span>
                  <span
                    className={`font-mono text-xs tabular-nums shrink-0 ${
                      isWaitingVoice ? 'text-[#FCD34D]' : 'text-[#A0A8B8]'
                    }`}
                  >
                    {job.stage === 'completed'
                      ? 'Hazır'
                      : job.stage === 'failed'
                        ? 'Hata'
                        : isWaitingVoice
                          ? 'Ses Bekliyor'
                          : `%${job.progress}`}
                  </span>
                </div>
                <p className="text-xs text-[#8A94A6] truncate">{job.stageMessage}</p>
                {isRunning && (
                  <div className="mt-2 h-1 bg-[#222834] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#FF5C35] transition-all duration-300"
                      style={{ width: `${Math.max(4, job.progress)}%` }}
                    />
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Pipeline Stage Detail */}
      {activeJob && (
        <div className="lg:col-span-8 space-y-6">
          <div className="rounded-xl border border-[#1F242D] bg-[#0E1116] p-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-6">
              <div>
                <p className="text-xs font-mono text-[#8A94A6] mb-1 tabular-nums">
                  {activeJob.aspectRatio} · {formatDurationTr(activeJob.outputMeta?.durationSec ?? activeJob.targetDurationSec)}
                  {activeJob.episodeNumber && activeJob.totalEpisodes
                    ? ` · Bölüm ${activeJob.episodeNumber}/${activeJob.totalEpisodes}`
                    : ''}{' '}
                  · {activeJob.mode === 'reference' ? 'Referans Analizi' : 'Metinden Üretim'}
                </p>
                <h2 className="text-xl font-semibold text-white">{activeJob.title}</h2>
                <p className="text-sm text-[#A0A8B8] mt-1">{activeJob.stageMessage}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {activeJob.stage === 'awaiting_voiceover' && (
                  <button
                    type="button"
                    onClick={() => onOpenJob(activeJob)}
                    className="h-9 px-4 rounded-lg bg-[#FF5C35] hover:bg-[#FF704D] text-white text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Senaryoyu Gör &amp; Ses Yükle</span>
                  </button>
                )}
                {activeJob.stage === 'completed' && (
                  <button
                    type="button"
                    onClick={() => onOpenJob(activeJob)}
                    className="h-9 px-4 rounded-lg bg-[#FF5C35] hover:bg-[#FF704D] text-white text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>İzle &amp; İndir</span>
                  </button>
                )}
                {activeJob.stage === 'failed' && (
                  <button
                    type="button"
                    disabled={retrying}
                    onClick={() => handleRetry(activeJob)}
                    className="h-9 px-4 rounded-lg bg-[#FF5C35] hover:bg-[#FF704D] disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Tekrar Dene</span>
                  </button>
                )}
              </div>
            </div>

            {/* Overall Progress Bar */}
            <div className="mb-8">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="text-[#A0A8B8]">Toplam İlerleme</span>
                <span className="font-mono font-semibold text-white tabular-nums">
                  %{activeJob.progress}
                  {activeJob.stage === 'rendering' && activeJob.totalFrames > 0
                    ? `  ·  Kare ${activeJob.currentFrame}/${activeJob.totalFrames}`
                    : ''}
                </span>
              </div>
              <div className="w-full h-2.5 bg-[#1B202A] rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    activeJob.stage === 'completed'
                      ? 'bg-[#22C55E]'
                      : activeJob.stage === 'failed'
                        ? 'bg-[#EF4444]'
                        : 'bg-[#FF5C35]'
                  }`}
                  style={{ width: `${Math.max(3, activeJob.progress)}%` }}
                />
              </div>
            </div>

            {/* 7-Stage Pipeline Steps */}
            <div className="divide-y divide-[#1F242D] border-t border-[#1F242D]">
              {PIPELINE_STAGES.map((st, idx) => {
                const isDone = activeJob.stage === 'completed' || currentRank > idx;
                const isCurrent = activeJob.stage === st.id;
                const isFailedHere = activeJob.stage === 'failed' && currentRank === idx;

                return (
                  <div
                    key={st.id}
                    className="py-3.5 flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 border border-[#2B323E] bg-[#141820]">
                        {isDone ? (
                          <Check className="w-3.5 h-3.5 text-[#22C55E]" />
                        ) : isFailedHere ? (
                          <AlertCircle className="w-3.5 h-3.5 text-[#EF4444]" />
                        ) : isCurrent && st.id === 'awaiting_voiceover' ? (
                          <Mic className="w-3.5 h-3.5 text-[#F59E0B]" />
                        ) : isCurrent ? (
                          <Loader2 className="w-3.5 h-3.5 text-[#FF5C35] animate-spin" />
                        ) : (
                          <span className="font-mono text-[11px] text-[#6E7788] tabular-nums">
                            {idx + 1}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-medium ${
                            isDone || isCurrent ? 'text-white' : 'text-[#6E7788]'
                          }`}
                        >
                          {st.label}
                        </p>
                        <p className="text-xs text-[#7E889A]">{st.shortDesc}</p>
                      </div>
                    </div>

                    <span className="text-xs font-mono shrink-0">
                      {isDone ? (
                        <span className="text-[#86EFAC]">Tamam</span>
                      ) : isFailedHere ? (
                        <span className="text-[#FCA5A5]">Durdu</span>
                      ) : isCurrent && st.id === 'awaiting_voiceover' ? (
                        <span className="text-[#FCD34D]">Ses Bekliyor</span>
                      ) : isCurrent ? (
                        <span className="text-[#FCD34D]">Aktif</span>
                      ) : (
                        <span className="text-[#565E6D]">Bekliyor</span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>

            {activeJob.errorMessage && (
              <div className="mt-5 rounded-lg bg-[#2B1215] border border-[#5B2127] px-4 py-3 text-xs text-[#FCA5A5]">
                {activeJob.errorMessage}
              </div>
            )}
          </div>

          {/* Extracted Reference Keyframes */}
          {activeJob.keyframeUrls.length > 0 && (
            <div className="rounded-xl border border-[#1F242D] bg-[#0E1116] p-5">
              <p className="text-xs font-medium text-[#A0A8B8] mb-3">
                Referans Videodan Çıkarılan Kareler
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {activeJob.keyframeUrls.map((url, idx) => (
                  <div
                    key={url}
                    className="aspect-video rounded-md overflow-hidden bg-[#161B23] border border-[#252B36]"
                  >
                    <img
                      src={url}
                      alt={`Referans kare ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live Event Log */}
          <div className="rounded-xl border border-[#1F242D] bg-[#0E1116] p-5">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-medium text-[#A0A8B8]">İşlem Günlüğü</p>
              {activeJob.stage === 'completed' && (
                <span className="inline-flex items-center gap-1 text-xs text-[#86EFAC]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Bitti</span>
                </span>
              )}
            </div>
            <div className="max-h-56 overflow-y-auto space-y-2 font-mono text-xs tabular-nums">
              {activeJob.logs.slice().reverse().map((entry, idx) => (
                <div
                  key={`${entry.timestamp}-${idx}`}
                  className="flex items-start gap-3 text-[#A0A8B8] leading-relaxed"
                >
                  <span className="text-[#5C6577] shrink-0">
                    {new Date(entry.timestamp).toLocaleTimeString('tr-TR', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                  <span className="text-[#D2D8E4] break-words">{entry.message}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
