import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Download,
  Film,
  Play,
  Search,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatBytes, formatDurationTr, formatRelativeTr } from '../api';
import type { VideoJobPublic } from '../types';

interface ArchiveViewProps {
  jobs: VideoJobPublic[];
  onOpenJob: (job: VideoJobPublic) => void;
}

type StatusFilter = 'all' | 'completed' | 'active' | 'failed';

export function ArchiveView({ jobs, onOpenJob }: ArchiveViewProps) {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    return jobs.filter((job) => {
      if (filter === 'completed' && job.stage !== 'completed') return false;
      if (filter === 'failed' && job.stage !== 'failed') return false;
      if (filter === 'active' && (job.stage === 'completed' || job.stage === 'failed')) {
        return false;
      }
      if (q && !job.title.toLocaleLowerCase('tr-TR').includes(q)) return false;
      return true;
    });
  }, [jobs, filter, query]);

  return (
    <div className="space-y-6">
      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-[#111419] border border-[#1F242D] rounded-lg self-start">
          {(
            [
              { id: 'all', label: 'Tümü' },
              { id: 'completed', label: 'Hazır' },
              { id: 'active', label: 'İşleniyor' },
              { id: 'failed', label: 'Hatalı' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id
                  ? 'bg-[#1E232E] text-white'
                  : 'text-[#8A94A6] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-[#6E7788] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Video ara..."
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#111419] border border-[#1F242D] text-sm text-white placeholder-[#596272] focus:border-[#FF5C35] focus:outline-none transition-colors"
          />
        </div>
      </div>

      {/* Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[#2B323E] bg-[#0D1015] p-12 text-center">
          <Film className="w-8 h-8 text-[#6E7788] mx-auto mb-3" />
          <p className="text-sm text-[#A0A8B8]">Bu filtreye uygun video bulunamadı.</p>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-6">
          {filtered.map((job) => (
            <article
              key={job.id}
              onClick={() => onOpenJob(job)}
              className="group rounded-xl border border-[#1F242D] hover:border-[#343D4D] bg-[#0E1116] overflow-hidden transition-colors cursor-pointer flex flex-col"
            >
              <div className="relative aspect-video bg-[#161B23] overflow-hidden">
                {job.posterUrl ? (
                  <img
                    src={job.posterUrl}
                    alt={job.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                ) : job.keyframeUrls[0] ? (
                  <img
                    src={job.keyframeUrls[0]}
                    alt={job.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover opacity-70"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#12161E] to-[#1A1314]">
                    <Film className="w-8 h-8 text-[#6E7788]" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                <div className="absolute bottom-2.5 left-3 right-3 flex items-center justify-between text-xs font-mono text-white tabular-nums">
                  <span>
                    {job.contentFormat ? (job.contentFormat === 'long' ? 'Uzun · ' : 'Short · ') : ''}
                    {job.aspectRatio}
                    {job.episodeNumber && job.totalEpisodes ? ` · B${job.episodeNumber}/${job.totalEpisodes}` : ''}
                  </span>
                  <span>{formatDurationTr(job.outputMeta?.durationSec ?? job.targetDurationSec)}</span>
                </div>
                {job.stage === 'completed' && (
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/30">
                    <span className="w-11 h-11 rounded-full bg-[#FF5C35] text-white flex items-center justify-center">
                      <Play className="w-5 h-5 ml-0.5" />
                    </span>
                  </div>
                )}
              </div>

              <div className="p-4 flex flex-col flex-1 justify-between gap-4">
                <div>
                  <h3 className="text-sm font-semibold text-white line-clamp-1 mb-1">
                    {job.title}
                  </h3>
                  <div className="flex items-center gap-2 text-xs text-[#8A94A6] tabular-nums">
                    <span>{job.mode === 'reference' ? 'Referans' : 'Metin'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatRelativeTr(job.createdAt)}</span>
                    {job.outputMeta && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{formatBytes(job.outputMeta.sizeBytes)}</span>
                      </>
                    )}
                  </div>
                </div>

                <div
                  className="flex items-center justify-between pt-3 border-t border-[#1F242D]"
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium">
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

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenJob(job)}
                      className="text-xs font-medium text-[#C5CCD8] hover:text-white transition-colors cursor-pointer"
                    >
                      Aç
                    </button>
                    {job.downloadUrl && (
                      <a
                        href={job.downloadUrl}
                        download
                        className="h-7 px-2.5 rounded-md bg-[#1A2029] hover:bg-[#252D3A] text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Download className="w-3 h-3" />
                        <span>İndir</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
