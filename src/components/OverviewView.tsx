import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Download,
  Film,
  Play,
  Plus,
  UploadCloud,
} from 'lucide-react';
import { formatDurationTr, formatRelativeTr } from '../api';
import { PIPELINE_STAGES, type StorageStats, type VideoJobPublic } from '../types';
import type { NavTab } from './Sidebar';

interface OverviewViewProps {
  jobs: VideoJobPublic[];
  stats: StorageStats | null;
  onNavigate: (tab: NavTab) => void;
  onOpenJob: (job: VideoJobPublic) => void;
}

function stageLabel(stage: VideoJobPublic['stage']): string {
  if (stage === 'completed') return 'Hazır';
  if (stage === 'failed') return 'Hata';
  return PIPELINE_STAGES.find((s) => s.id === stage)?.label ?? 'İşleniyor';
}

export function OverviewView({ jobs, stats, onNavigate, onOpenJob }: OverviewViewProps) {
  const activeJob = jobs.find((j) => j.stage !== 'completed' && j.stage !== 'failed');
  const recentJobs = jobs.slice(0, 6);

  return (
    <div className="space-y-10">
      {/* Unboxed KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-[#1F242D] rounded-xl bg-[#0E1116] divide-y lg:divide-y-0 lg:divide-x divide-[#1F242D]">
        <div className="p-5 sm:p-6">
          <p className="text-xs text-[#8A94A6] mb-1.5">Toplam Proje</p>
          <p className="font-mono text-2xl sm:text-3xl font-semibold text-white tabular-nums">
            {stats?.totalJobs ?? jobs.length}
          </p>
        </div>
        <div className="p-5 sm:p-6">
          <p className="text-xs text-[#8A94A6] mb-1.5">Canlı Üretimde</p>
          <p className="font-mono text-2xl sm:text-3xl font-semibold text-white tabular-nums">
            {stats?.activeJobs ?? jobs.filter((j) => j.stage !== 'completed' && j.stage !== 'failed').length}
          </p>
        </div>
        <div className="p-5 sm:p-6">
          <p className="text-xs text-[#8A94A6] mb-1.5">Hazır Video</p>
          <p className="font-mono text-2xl sm:text-3xl font-semibold text-white tabular-nums">
            {stats?.completedJobs ?? jobs.filter((j) => j.stage === 'completed').length}
          </p>
        </div>
        <div className="p-5 sm:p-6">
          <p className="text-xs text-[#8A94A6] mb-1.5">Üretilen Süre</p>
          <p className="font-mono text-2xl sm:text-3xl font-semibold text-white tabular-nums">
            {formatDurationTr(stats?.totalGeneratedSec ?? 0)}
          </p>
        </div>
      </section>

      {/* Active Live Job Spotlight */}
      {activeJob && (
        <section className="rounded-xl border border-[#2B323E] bg-[#111419] p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
            <div>
              <p className="text-xs font-mono text-[#FF5C35] mb-1">
                Canlı İşlem · {stageLabel(activeJob.stage)}
                {activeJob.episodeNumber && activeJob.totalEpisodes
                  ? ` · Bölüm ${activeJob.episodeNumber}/${activeJob.totalEpisodes}`
                  : ''}
              </p>
              <h2 className="text-lg font-semibold text-white">{activeJob.title}</h2>
              <p className="text-sm text-[#A0A8B8] mt-1">{activeJob.stageMessage}</p>
            </div>
            <div className="flex items-center gap-4 shrink-0">
              <span className="font-mono text-xl font-semibold text-white tabular-nums">
                %{activeJob.progress}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('live')}
                className="h-9 px-4 rounded-lg bg-[#1A1F28] hover:bg-[#232A36] border border-[#2B323E] text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2"
              >
                <Activity className="w-3.5 h-3.5 text-[#FF5C35]" />
                <span>Canlı İzle</span>
              </button>
            </div>
          </div>

          <div className="w-full h-2 bg-[#1B2029] rounded-full overflow-hidden">
            <div
              className="h-full bg-[#FF5C35] transition-all duration-300"
              style={{ width: `${Math.max(4, activeJob.progress)}%` }}
            />
          </div>
          {activeJob.totalFrames > 0 && activeJob.stage === 'rendering' && (
            <p className="text-xs font-mono text-[#8A94A6] mt-2.5 tabular-nums">
              Kare {activeJob.currentFrame} / {activeJob.totalFrames}
            </p>
          )}
        </section>
      )}

      {/* Recent Projects Table */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">Son Videolar</h2>
          {jobs.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('archive')}
              className="text-xs font-medium text-[#A0A8B8] hover:text-white transition-colors cursor-pointer"
            >
              Tümünü Gör →
            </button>
          )}
        </div>

        {recentJobs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#2B323E] bg-[#0D1015] p-12 text-center">
            <UploadCloud className="w-10 h-10 text-[#FF5C35] mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-white mb-2">
              İlk referans videonuzu yükleyin
            </h3>
            <p className="text-sm text-[#A0A8B8] max-w-md mx-auto mb-6 leading-relaxed">
              Beğendiğiniz bir viral videoyu gönderin. Panel videoyu analiz edip aynı kurgu
              mantığıyla tamamen kod tabanlı özgün bir MP4 üretsin.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('new')}
              className="h-10 px-5 rounded-lg bg-[#FF5C35] hover:bg-[#FF704D] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Yeni Video Oluştur</span>
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-[#1F242D] bg-[#0E1116] overflow-hidden divide-y divide-[#1F242D]">
            {recentJobs.map((job) => (
              <div
                key={job.id}
                onClick={() => onOpenJob(job)}
                className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-[#141820] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-16 h-10 rounded-md bg-[#181D26] border border-[#252B36] overflow-hidden shrink-0 flex items-center justify-center">
                    {job.posterUrl ? (
                      <img
                        src={job.posterUrl}
                        alt={job.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : job.keyframeUrls[0] ? (
                      <img
                        src={job.keyframeUrls[0]}
                        alt={job.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover opacity-75"
                      />
                    ) : (
                      <Film className="w-4 h-4 text-[#6E7788]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">{job.title}</p>
                    <div className="flex items-center gap-2 text-xs text-[#8A94A6] mt-0.5 tabular-nums">
                      <span>
                        {job.contentFormat ? (job.contentFormat === 'long' ? 'Uzun · ' : 'Short · ') : ''}
                        {job.aspectRatio}
                      </span>
                      {job.episodeNumber && job.totalEpisodes ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>B{job.episodeNumber}/{job.totalEpisodes}</span>
                        </>
                      ) : null}
                      <span aria-hidden="true">·</span>
                      <span>{formatDurationTr(job.outputMeta?.durationSec ?? job.targetDurationSec)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{job.mode === 'reference' ? 'Referans' : 'Metin'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeTr(job.createdAt)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium">
                    {job.stage === 'completed' ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#22C55E]" />
                        <span className="text-[#86EFAC]">Hazır</span>
                      </>
                    ) : job.stage === 'failed' ? (
                      <>
                        <AlertCircle className="w-3.5 h-3.5 text-[#EF4444]" />
                        <span className="text-[#FCA5A5]">Hata</span>
                      </>
                    ) : (
                      <>
                        <Activity className="w-3.5 h-3.5 text-[#F59E0B]" />
                        <span className="text-[#FCD34D] font-mono tabular-nums">
                          %{job.progress}
                        </span>
                      </>
                    )}
                  </span>

                  <div
                    className="flex items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {job.outputUrl && (
                      <button
                        type="button"
                        onClick={() => onOpenJob(job)}
                        aria-label="Videoyu izle"
                        className="h-8 w-8 rounded-md bg-[#191E27] hover:bg-[#242B37] text-[#D2D8E4] flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {job.downloadUrl && (
                      <a
                        href={job.downloadUrl}
                        download
                        aria-label="Videoyu indir"
                        className="h-8 w-8 rounded-md bg-[#191E27] hover:bg-[#242B37] text-[#D2D8E4] flex items-center justify-center transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
