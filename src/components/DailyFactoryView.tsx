import {
  Activity,
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  Download,
  Film,
  Loader2,
  Play,
  Save,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  fetchDailySchedule,
  formatDurationTr,
  runDailyBatchNow,
  saveDailyScheduleApi,
} from '../api';
import type { ChannelStyle, DailyScheduleConfig, VideoJobPublic } from '../types';

interface DailyFactoryViewProps {
  jobs: VideoJobPublic[];
  onBatchCreated: (jobs: VideoJobPublic[]) => void;
  onOpenJob: (job: VideoJobPublic) => void;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = [0, 15, 30, 45];

export function DailyFactoryView({
  jobs,
  onBatchCreated,
  onOpenJob,
}: DailyFactoryViewProps) {
  const [schedule, setSchedule] = useState<DailyScheduleConfig | null>(null);
  const [istanbulNow, setIstanbulNow] = useState<{
    dateStr: string;
    hour: number;
    minute: number;
    label: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    fetchDailySchedule()
      .then((res) => {
        setSchedule(res.schedule);
        setIstanbulNow(res.istanbulNow);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Günlük ayarlar yüklenemedi.');
      });
  }, []);

  const todayDateStr = istanbulNow?.dateStr;
  const todayJobs = useMemo(() => {
    if (!todayDateStr) return jobs.filter((j) => Boolean(j.dailyBatchId));
    return jobs.filter((j) => j.dailyBatchDate === todayDateStr);
  }, [jobs, todayDateStr]);

  const todayCompleted = useMemo(
    () => todayJobs.filter((j) => j.stage === 'completed').length,
    [todayJobs],
  );
  const todayLongs = useMemo(
    () => todayJobs.filter((j) => j.contentFormat === 'long').length,
    [todayJobs],
  );
  const todayShorts = useMemo(
    () => todayJobs.filter((j) => j.contentFormat === 'short').length,
    [todayJobs],
  );

  function updateField<K extends keyof DailyScheduleConfig>(
    key: K,
    value: DailyScheduleConfig[K],
  ) {
    setSchedule((prev) => (prev ? { ...prev, [key]: value } : prev));
    setFeedback(null);
  }

  async function handleSave() {
    if (!schedule) return;
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await saveDailyScheduleApi(schedule);
      setSchedule(res.schedule);
      setIstanbulNow(res.istanbulNow);
      setFeedback('Günlük fabrika ayarları kaydedildi.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ayarlar kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRunNow() {
    if (!schedule || running) return;
    setRunning(true);
    setError(null);
    setFeedback(null);
    try {
      // Save current form values first so UI and scheduler stay consistent
      await saveDailyScheduleApi(schedule);
      const res = await runDailyBatchNow(schedule);
      setSchedule(res.schedule);
      setFeedback(
        `${res.jobs.length} video oluşturuldu ve sıraya alındı (${schedule.longCount} Uzun + ${schedule.shortsCount} Short).`,
      );
      onBatchCreated(res.jobs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Günlük paket başlatılamadı.');
    } finally {
      setRunning(false);
    }
  }

  if (!schedule) {
    return (
      <div className="rounded-xl border border-[#1F242D] bg-[#0E1116] p-12 text-center">
        {error ? (
          <p className="text-sm text-[#FCA5A5]">{error}</p>
        ) : (
          <span className="font-mono text-xs text-[#6E7788]">Günlük fabrika yükleniyor...</span>
        )}
      </div>
    );
  }

  const totalTarget = schedule.longCount + schedule.shortsCount;
  const runTimeLabel = `${String(schedule.runHour).padStart(2, '0')}:${String(schedule.runMinute).padStart(2, '0')}`;

  return (
    <div className="space-y-8">
      {/* Unboxed KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 border border-[#1F242D] rounded-xl bg-[#0E1116] divide-y lg:divide-y-0 lg:divide-x divide-[#1F242D]">
        <div className="p-5 sm:p-6">
          <p className="text-xs text-[#8A94A6] mb-1.5">Günlük Hedef</p>
          <p className="font-mono text-2xl font-semibold text-white tabular-nums">
            {totalTarget} Video
          </p>
          <p className="text-xs text-[#6E7788] mt-1 tabular-nums">
            {schedule.longCount} Uzun + {schedule.shortsCount} Short
          </p>
        </div>
        <div className="p-5 sm:p-6">
          <p className="text-xs text-[#8A94A6] mb-1.5">Bugün Üretilen</p>
          <p className="font-mono text-2xl font-semibold text-white tabular-nums">
            {todayJobs.length}
          </p>
          <p className="text-xs text-[#6E7788] mt-1 tabular-nums">
            {todayLongs} Uzun · {todayShorts} Short
          </p>
        </div>
        <div className="p-5 sm:p-6">
          <p className="text-xs text-[#8A94A6] mb-1.5">Bugün Hazır</p>
          <p className="font-mono text-2xl font-semibold text-white tabular-nums">
            {todayCompleted}
          </p>
          <p className="text-xs text-[#6E7788] mt-1">MP4 indirmeye hazır</p>
        </div>
        <div className="p-5 sm:p-6">
          <p className="text-xs text-[#8A94A6] mb-1.5">Oto Zamanlayıcı</p>
          <p
            className={`font-mono text-2xl font-semibold tabular-nums ${
              schedule.enabled ? 'text-[#86EFAC]' : 'text-[#A0A8B8]'
            }`}
          >
            {schedule.enabled ? `Açık · ${runTimeLabel}` : 'Kapalı'}
          </p>
          <p className="text-xs text-[#6E7788] mt-1 tabular-nums">
            TSİ şimdi: {istanbulNow?.label ?? '--:--'}
          </p>
        </div>
      </section>

      {/* Channel Action Banner */}
      <section className="rounded-xl border border-[#2B323E] bg-[#111419] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-1.5 max-w-2xl">
          <p className="font-mono text-xs text-[#FF5C35]">
            {schedule.channelStyle === 'miko'
              ? '@MikoIf · Araştırmalı Atmosferik Anlatıcı Formatı'
              : schedule.channelStyle === 'stickman'
                ? '@cubukadam.anlatiyor · Minimalist Çubuk Adam Hikaye Formatı'
                : 'Kukla 2D · Diyaloglu Çizgi Film Formatı'}
          </p>
          <h2 className="text-lg font-semibold text-white">
            Günde {schedule.longCount} Uzun (16:9) + {schedule.shortsCount} Shorts (9:16) Üretim Hattı
          </h2>
          <p className="text-sm text-[#A0A8B8] leading-relaxed">
            {schedule.channelStyle === 'miko'
              ? 'Bilimsel ve tarihî araştırmaya dayanan, aynı koyu siluet çizim stilinde ama birbirinden bağımsız konularda anlatıcı senaryoları üretir. Ses kaydınızı yüklediğinizde video tam sürenize senkronlanır.'
              : 'Hayatta kalma, zeka, kaçış ve tarihî kurtuluş hikayelerini önce uzun 16:9 bölüm olarak üretir; Shorts videolarının ilk yarısını bu uzun videolara kanca olarak bağlar, kalan yarısını tek nefeslik bağımsız hikayeler olarak kurgular.'}
          </p>
          {schedule.lastBatchSummary && (
            <p className="text-xs font-mono text-[#6E7788] pt-1">
              Son paket: {schedule.lastBatchSummary}
            </p>
          )}
        </div>

        <button
          type="button"
          disabled={running}
          onClick={() => void handleRunNow()}
          className="h-11 px-6 rounded-lg bg-[#FF5C35] hover:bg-[#FF704D] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {running ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Yayın Planı Hazırlanıyor...</span>
            </>
          ) : (
            <>
              <CalendarClock className="w-4 h-4" />
              <span>Bugünün {totalTarget} Videosunu Üret</span>
            </>
          )}
        </button>
      </section>

      {error && (
        <div className="rounded-lg bg-[#2B1215] border border-[#5B2127] px-4 py-3 text-xs text-[#FCA5A5]">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-lg bg-[#102619] border border-[#1E5631] px-4 py-3 text-xs text-[#86EFAC]">
          {feedback}
        </div>
      )}

      {/* Schedule & Format Settings */}
      <section className="rounded-xl border border-[#1F242D] bg-[#0E1116] p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#1F242D]">
          <div>
            <h3 className="text-base font-semibold text-white">Otomatik Üretim Ayarları</h3>
            <p className="text-xs text-[#8A94A6] mt-0.5">
              Açık olduğunda sunucu her gün seçtiğiniz İstanbul saatinde paketi sıraya alır.
            </p>
          </div>

          <button
            type="button"
            onClick={() => updateField('enabled', !schedule.enabled)}
            aria-pressed={schedule.enabled}
            className={`h-9 px-4 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              schedule.enabled
                ? 'bg-[#12291C] border-[#22C55E]/50 text-[#86EFAC]'
                : 'bg-[#161B23] border-[#2B323E] text-[#A0A8B8] hover:text-white'
            }`}
          >
            {schedule.enabled ? 'Otomatik Günlük Üretim: Açık' : 'Otomatik Günlük Üretim: Kapalı'}
          </button>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {/* Publish Time */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#C5CCD8]">
              Yayın Saati (TSİ)
            </label>
            <div className="flex items-center gap-2">
              <select
                value={schedule.runHour}
                onChange={(e) => updateField('runHour', Number(e.target.value))}
                className="flex-1 h-10 px-3 rounded-lg bg-[#111419] border border-[#1F242D] text-sm text-white font-mono tabular-nums focus:border-[#FF5C35] focus:outline-none"
              >
                {HOURS.map((h) => (
                  <option key={h} value={h}>
                    {String(h).padStart(2, '0')}
                  </option>
                ))}
              </select>
              <span className="text-[#6E7788] font-mono">:</span>
              <select
                value={schedule.runMinute}
                onChange={(e) => updateField('runMinute', Number(e.target.value))}
                className="flex-1 h-10 px-3 rounded-lg bg-[#111419] border border-[#1F242D] text-sm text-white font-mono tabular-nums focus:border-[#FF5C35] focus:outline-none"
              >
                {MINUTES.map((m) => (
                  <option key={m} value={m}>
                    {String(m).padStart(2, '0')}
                  </option>
                ))}
                {!MINUTES.includes(schedule.runMinute) && (
                  <option value={schedule.runMinute}>
                    {String(schedule.runMinute).padStart(2, '0')}
                  </option>
                )}
              </select>
            </div>
          </div>

          {/* Long Count */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#C5CCD8]">
              Uzun Video Sayısı (16:9)
            </label>
            <select
              value={schedule.longCount}
              onChange={(e) => updateField('longCount', Number(e.target.value))}
              className="w-full h-10 px-3 rounded-lg bg-[#111419] border border-[#1F242D] text-sm text-white font-mono tabular-nums focus:border-[#FF5C35] focus:outline-none"
            >
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n} Uzun Video / gün
                </option>
              ))}
            </select>
          </div>

          {/* Long Duration */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#C5CCD8]">
              Uzun Video Süresi
            </label>
            <select
              value={schedule.longDurationSec}
              onChange={(e) => updateField('longDurationSec', Number(e.target.value))}
              className="w-full h-10 px-3 rounded-lg bg-[#111419] border border-[#1F242D] text-sm text-white font-mono tabular-nums focus:border-[#FF5C35] focus:outline-none"
            >
              {[
                { sec: 180, label: '3 dk (180 sn)' },
                { sec: 600, label: '10 dk (600 sn)' },
                { sec: 720, label: '12 dk (Önerilen)' },
                { sec: 900, label: '15 dk (900 sn)' },
              ].map((opt) => (
                <option key={opt.sec} value={opt.sec}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Shorts Count */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#C5CCD8]">
              Shorts Sayısı (9:16)
            </label>
            <select
              value={schedule.shortsCount}
              onChange={(e) => updateField('shortsCount', Number(e.target.value))}
              className="w-full h-10 px-3 rounded-lg bg-[#111419] border border-[#1F242D] text-sm text-white font-mono tabular-nums focus:border-[#FF5C35] focus:outline-none"
            >
              {[1, 2, 3, 5, 6, 8, 10, 12, 15].map((n) => (
                <option key={n} value={n}>
                  {n} Short / gün
                </option>
              ))}
            </select>
          </div>

          {/* Shorts Duration */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#C5CCD8]">
              Shorts Süresi
            </label>
            <select
              value={schedule.shortsDurationSec}
              onChange={(e) => updateField('shortsDurationSec', Number(e.target.value))}
              className="w-full h-10 px-3 rounded-lg bg-[#111419] border border-[#1F242D] text-sm text-white font-mono tabular-nums focus:border-[#FF5C35] focus:outline-none"
            >
              {[
                { sec: 52, label: '52 sn' },
                { sec: 120, label: '2 dk (120 sn)' },
                { sec: 150, label: '2:30 dk (Önerilen)' },
                { sec: 180, label: '3 dk (180 sn)' },
              ].map((opt) => (
                <option key={opt.sec} value={opt.sec}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {/* Channel Style */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#C5CCD8]">Çizim Stili</label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#111419] border border-[#1F242D] h-10">
              {(
                [
                  { id: 'miko', label: '@MikoIf' },
                  { id: 'stickman', label: 'Çubuk' },
                  { id: 'puppet', label: 'Kukla' },
                ] as Array<{ id: ChannelStyle; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateField('channelStyle', opt.id)}
                  className={`rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    schedule.channelStyle === opt.id
                      ? 'bg-[#1E232E] text-white'
                      : 'text-[#8A94A6] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Niche Prompt */}
        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[#C5CCD8]">
            Kanal Konu Odağı
          </label>
          <textarea
            value={schedule.nichePrompt}
            onChange={(e) => updateField('nichePrompt', e.target.value)}
            rows={3}
            maxLength={600}
            className="w-full px-3.5 py-2.5 rounded-lg bg-[#111419] border border-[#1F242D] text-sm text-white placeholder-[#596272] focus:border-[#FF5C35] focus:outline-none resize-none"
          />
        </div>

        <div className="flex items-center justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="h-9 px-4 rounded-lg bg-[#1A2029] hover:bg-[#252D3A] border border-[#2B323E] text-xs font-semibold text-white inline-flex items-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Ayarları Kaydet</span>
          </button>
        </div>
      </section>

      {/* Today's Batch List */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-semibold text-white">
            Bugünün Paketi {todayDateStr ? `(${todayDateStr})` : ''}
          </h3>
          <span className="font-mono text-xs text-[#8A94A6] tabular-nums">
            {todayCompleted} / {todayJobs.length} hazır
          </span>
        </div>

        {todayJobs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#2B323E] bg-[#0D1015] p-10 text-center">
            <Film className="w-8 h-8 text-[#6E7788] mx-auto mb-3" />
            <p className="text-sm text-[#A0A8B8]">
              Bugün için henüz paket oluşturulmadı. Yukarıdaki butonla {totalTarget} videoyu tek
              tıkla sıraya alabilirsiniz.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-[#1F242D] bg-[#0E1116] overflow-hidden divide-y divide-[#1F242D]">
            {todayJobs.map((job) => (
              <div
                key={job.id}
                onClick={() => onOpenJob(job)}
                className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-[#141820] transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">{job.title}</p>
                  <div className="flex items-center gap-2 text-xs text-[#8A94A6] mt-0.5 tabular-nums">
                    <span className="font-mono">
                      {job.contentFormat === 'long' ? 'Uzun · 16:9' : 'Short · 9:16'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatDurationTr(job.outputMeta?.durationSec ?? job.targetDurationSec)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{job.stageMessage}</span>
                  </div>
                </div>

                <div className="flex items-center gap-4 shrink-0">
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
                    ) : job.stage === 'awaiting_voiceover' ? (
                      <span className="text-[#FCD34D]">Ses Bekliyor</span>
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
