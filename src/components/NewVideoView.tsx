import { Film, FileVideo, ArrowRight, X, Type, UploadCloud, Mic, Sparkles } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import {
  createPromptVideoJob,
  createReferenceVideoJob,
  formatBytes,
  formatDurationTr,
} from '../api';
import type {
  AspectRatio,
  ChannelStyle,
  VideoJobPublic,
  VisualThemePreset,
  VoiceMode,
} from '../types';

interface NewVideoViewProps {
  onCreated: (job: VideoJobPublic, allCreated?: VideoJobPublic[]) => void;
}

const THEME_OPTIONS: Array<{
  id: VisualThemePreset;
  label: string;
  swatch: string;
}> = [
  { id: 'auto', label: 'Otomatik', swatch: 'linear-gradient(135deg,#191D26,#FF5C35)' },
  { id: 'obsidian-ember', label: 'Koyu Ember', swatch: 'linear-gradient(135deg,#0B0D12,#FF5C35)' },
  { id: 'editorial-light', label: 'Açık Editoryal', swatch: 'linear-gradient(135deg,#F4F3EF,#D9411E)' },
  { id: 'deep-cobalt', label: 'Kobalt Gece', swatch: 'linear-gradient(135deg,#070E1F,#3B82F6)' },
  { id: 'emerald-night', label: 'Zümrüt Kontrast', swatch: 'linear-gradient(135deg,#071411,#10B981)' },
  { id: 'crimson-cut', label: 'Kırmızı Kurgu', swatch: 'linear-gradient(135deg,#12080A,#F43F5E)' },
];

export function NewVideoView({ onCreated }: NewVideoViewProps) {
  const [mode, setMode] = useState<'reference' | 'prompt'>('prompt');
  const [productionKind, setProductionKind] = useState<'single' | 'series'>('single');
  const [episodeCount, setEpisodeCount] = useState(10);
  const [channelStyle, setChannelStyle] = useState<ChannelStyle>('miko');
  const [voiceMode, setVoiceMode] = useState<VoiceMode>('narrator_upload');
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [title, setTitle] = useState('');
  const [userBrief, setUserBrief] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [durationSec, setDurationSec] = useState(720);
  const [themePreset, setThemePreset] = useState<VisualThemePreset>('obsidian-ember');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function acceptFile(candidate: File | null | undefined) {
    if (!candidate) return;
    const isVideo =
      candidate.type.startsWith('video/') ||
      /\.(mp4|mov|webm|m4v|mkv)$/i.test(candidate.name);
    if (!isVideo) {
      setError('Lütfen geçerli bir video dosyası (.mp4, .mov, .webm) seçin.');
      return;
    }
    if (candidate.size > 120 * 1024 * 1024) {
      setError('Video dosyası en fazla 120 MB olabilir.');
      return;
    }
    setError(null);
    setFile(candidate);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    acceptFile(e.dataTransfer.files?.[0]);
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    acceptFile(e.target.files?.[0]);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (mode === 'reference' && !file) {
      setError('Lütfen analiz edilecek bir referans video yükleyin.');
      return;
    }
    if (mode === 'prompt' && userBrief.trim().length < 6) {
      setError('Lütfen video fikrini veya konusunu kısaca açıklayın.');
      return;
    }

    setSubmitting(true);
    try {
      const actualEpisodeCount = productionKind === 'series' ? episodeCount : 1;
      const result =
        mode === 'reference' && file
          ? await createReferenceVideoJob({
              file,
              title,
              userBrief,
              aspectRatio,
              targetDurationSec: durationSec,
              episodeCount: actualEpisodeCount,
              themePreset,
              channelStyle,
              voiceMode: actualEpisodeCount > 1 ? 'ai_tts' : voiceMode,
            })
          : await createPromptVideoJob({
              title,
              userBrief,
              aspectRatio,
              targetDurationSec: durationSec,
              episodeCount: actualEpisodeCount,
              themePreset: themePreset === 'auto' ? 'obsidian-ember' : themePreset,
              channelStyle,
              voiceMode: actualEpisodeCount > 1 ? 'ai_tts' : voiceMode,
            });
      onCreated(result.job, result.jobs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'İşlem başlatılamadı.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-3xl">
      {/* Mode Segmented Control */}
      <div className="inline-flex items-center gap-1 p-1 bg-[#111419] border border-[#1F242D] rounded-lg mb-8">
        <button
          type="button"
          onClick={() => {
            setMode('reference');
            setError(null);
          }}
          className={`h-9 px-4 rounded-md text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            mode === 'reference'
              ? 'bg-[#1D222C] text-white'
              : 'text-[#8A94A6] hover:text-white'
          }`}
        >
          <FileVideo className="w-3.5 h-3.5" />
          <span>Referans Video Yükle</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('prompt');
            if (themePreset === 'auto') setThemePreset('obsidian-ember');
            setError(null);
          }}
          className={`h-9 px-4 rounded-md text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            mode === 'prompt'
              ? 'bg-[#1D222C] text-white'
              : 'text-[#8A94A6] hover:text-white'
          }`}
        >
          <Type className="w-3.5 h-3.5" />
          <span>Metinden Özgün Üret</span>
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-8">
        {/* Upload Zone (reference mode) */}
        {mode === 'reference' && (
          <div>
            <label className="block text-sm font-medium text-white mb-2">
              Referans Video
            </label>
            <input
              ref={inputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,.mp4,.mov,.webm,.m4v"
              onChange={handleFileChange}
              className="sr-only"
            />
            {!file ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => inputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
                }}
                className={`rounded-xl border border-dashed p-10 text-center transition-colors cursor-pointer ${
                  dragActive
                    ? 'border-[#FF5C35] bg-[#FF5C35]/5'
                    : 'border-[#2B323E] bg-[#0E1116] hover:border-[#414B5C]'
                }`}
              >
                <UploadCloud className="w-9 h-9 text-[#FF5C35] mx-auto mb-3" />
                <p className="text-sm font-medium text-white mb-1">
                  Videoyu buraya sürükleyin veya dosya seçin
                </p>
                <p className="text-xs text-[#8A94A6]">
                  MP4, MOV, WebM · Maksimum 120 MB
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-[#2B323E] bg-[#111419] px-5 py-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-lg bg-[#1A2029] flex items-center justify-center shrink-0">
                    <Film className="w-5 h-5 text-[#FF5C35]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white truncate">{file.name}</p>
                    <p className="text-xs font-mono text-[#8A94A6] tabular-nums">
                      {formatBytes(file.size)} · {file.type || 'video/mp4'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFile(null);
                    if (inputRef.current) inputRef.current.value = '';
                  }}
                  aria-label="Dosyayı kaldır"
                  className="p-2 rounded-md text-[#8A94A6] hover:text-white hover:bg-[#1B212B] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Title & Brief */}
        <div className="grid gap-6">
          <div>
            <label htmlFor="job-title" className="block text-sm font-medium text-white mb-2">
              Proje Adı <span className="text-[#6E7788] font-normal">(İsteğe bağlı)</span>
            </label>
            <input
              id="job-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Örn: Girişimcilik Kanca Serisi #01"
              maxLength={80}
              className="w-full h-11 px-3.5 rounded-lg bg-[#111419] border border-[#252B36] text-sm text-white placeholder-[#596272] focus:border-[#FF5C35] focus:outline-none transition-colors"
            />
          </div>

          <div>
            <label htmlFor="job-brief" className="block text-sm font-medium text-white mb-2">
              {mode === 'reference'
                ? 'Yeni Video Konusu / Yönlendirme'
                : 'Üretilecek Videonun Konusu'}
            </label>
            <textarea
              id="job-brief"
              rows={3}
              value={userBrief}
              onChange={(e) => setUserBrief(e.target.value)}
              maxLength={600}
              placeholder={
                mode === 'reference'
                  ? 'Boş bırakırsanız referans videonun mantığına en uygun özgün konu seçilir. Örn: "Aynı kurgu temposuyla günlük 3 odaklanma hatası üzerine üret."'
                  : channelStyle === 'miko'
                    ? 'Örn: "10 yıl boyunca 100 kat yerçekiminde yaşasaydın vücudunda neler değişirdi?" veya "İnsanlık 100 yıl güneş ışığını görmeseydi?"'
                    : 'Örn: "Sosyal medyada ilk 3 saniyede izleyiciyi kaybetmenin 3 nedeni ve çözümleri — yüksek tempolu kısa video."'
              }
              className="w-full px-3.5 py-3 rounded-lg bg-[#111419] border border-[#252B36] text-sm text-white placeholder-[#596272] focus:border-[#FF5C35] focus:outline-none transition-colors resize-none leading-relaxed"
            />
          </div>
        </div>

        {/* Drawing Style & Voice Mode Row */}
        <div className="grid sm:grid-cols-2 gap-6 pt-2 border-t border-[#1F242D]">
          <div>
            <label className="block text-sm font-medium text-white mb-2">
              Çizim Stili <span className="text-[#6E7788] font-normal">(Tüm videolarda tutarlı)</span>
            </label>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#111419] border border-[#1F242D] rounded-lg">
              {(
                [
                  { id: 'miko', label: '@MikoIf' },
                  { id: 'stickman', label: 'Çubuk Adam' },
                  { id: 'puppet', label: 'Kukla 2D' },
                ] as Array<{ id: ChannelStyle; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setChannelStyle(opt.id);
                    if (opt.id === 'miko') {
                      setVoiceMode('narrator_upload');
                      setProductionKind('single');
                      setDurationSec(aspectRatio === '16:9' ? 720 : 150);
                    }
                  }}
                  className={`h-9 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    channelStyle === opt.id
                      ? 'bg-[#1D222C] text-white'
                      : 'text-[#8A94A6] hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-white mb-2">Seslendirme Yöntemi</label>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#111419] border border-[#1F242D] rounded-lg">
              <button
                type="button"
                onClick={() => setVoiceMode('narrator_upload')}
                className={`h-9 px-2.5 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  voiceMode === 'narrator_upload'
                    ? 'bg-[#1D222C] text-white'
                    : 'text-[#8A94A6] hover:text-white'
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Kendi Sesim</span>
              </button>
              <button
                type="button"
                onClick={() => setVoiceMode('ai_tts')}
                className={`h-9 px-2.5 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  voiceMode === 'ai_tts'
                    ? 'bg-[#1D222C] text-white'
                    : 'text-[#8A94A6] hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI Seslendirme</span>
              </button>
            </div>
          </div>
        </div>

        {/* Production Type: Single vs Short Series */}
        <div className="pt-2 border-t border-[#1F242D] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <label className="block text-sm font-medium text-white">Üretim Tipi</label>
              <p className="text-xs text-[#8A94A6] mt-0.5">
                {productionKind === 'series'
                  ? `Aynı karakter kadrosu ve devam eden senaryo ile ${episodeCount} bölüm (~${Math.round((episodeCount * durationSec) / 60)} dk toplam)`
                  : 'Tekil uzun çizgi animasyon bölümü'}
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 bg-[#111419] border border-[#1F242D] rounded-lg self-start">
              <button
                type="button"
                onClick={() => setProductionKind('series')}
                className={`h-8 px-3.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  productionKind === 'series'
                    ? 'bg-[#1D222C] text-white'
                    : 'text-[#8A94A6] hover:text-white'
                }`}
              >
                Kısa Dizi (Çoklu Bölüm)
              </button>
              <button
                type="button"
                onClick={() => setProductionKind('single')}
                className={`h-8 px-3.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  productionKind === 'single'
                    ? 'bg-[#1D222C] text-white'
                    : 'text-[#8A94A6] hover:text-white'
                }`}
              >
                Tek Video
              </button>
            </div>
          </div>

          {productionKind === 'series' && (
            <div className="rounded-lg bg-[#0E1116] border border-[#1F242D] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="min-w-0">
                <label htmlFor="episode-slider" className="text-sm font-medium text-white">
                  Bölüm Sayısı
                </label>
                <p className="text-xs text-[#8A94A6]">
                  Sırayla üretilir; 1. bölüm bitince izlemeye başlayabilirsiniz.
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {[3, 5, 10].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setEpisodeCount(preset)}
                    className={`h-8 px-3 rounded-md border font-mono text-xs tabular-nums transition-colors cursor-pointer ${
                      episodeCount === preset
                        ? 'bg-[#1D222C] border-[#FF5C35] text-white'
                        : 'bg-[#111419] border-[#252B36] text-[#9BA4B5] hover:text-white'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
                <input
                  id="episode-slider"
                  type="range"
                  min={2}
                  max={10}
                  step={1}
                  value={episodeCount}
                  onChange={(e) => setEpisodeCount(Number(e.target.value))}
                  className="w-24 accent-[#FF5C35] cursor-pointer"
                />
                <span className="font-mono text-sm font-semibold text-[#FF5C35] tabular-nums w-16 text-right">
                  {episodeCount} blm
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Format & Duration Row */}
        <div className="grid sm:grid-cols-2 gap-6 pt-2 border-t border-[#1F242D]">
          <div>
            <label className="block text-sm font-medium text-white mb-2.5">
              Video Formatı
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(['9:16', '16:9'] as AspectRatio[]).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => {
                    setAspectRatio(ratio);
                    if (channelStyle === 'miko' || voiceMode === 'narrator_upload') {
                      setDurationSec(ratio === '16:9' ? 720 : 150);
                    } else {
                      setDurationSec(ratio === '16:9' ? 180 : 60);
                    }
                  }}
                  className={`h-12 px-3 rounded-lg border text-left transition-colors cursor-pointer ${
                    aspectRatio === ratio
                      ? 'bg-[#181C24] border-[#FF5C35] text-white'
                      : 'bg-[#111419] border-[#252B36] text-[#9BA4B5] hover:border-[#394252]'
                  }`}
                >
                  <p className="font-mono text-xs font-semibold tabular-nums">{ratio}</p>
                  <p className="text-[11px] text-[#8A94A6]">
                    {ratio === '9:16' ? 'Shorts (2-3 dk)' : 'YouTube Uzun (10-15 dk)'}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <label htmlFor="duration-slider" className="text-sm font-medium text-white">
                {productionKind === 'series' ? 'Bölüm Başına Süre' : 'Hedef Süre'}
              </label>
              <span className="font-mono text-sm font-semibold text-[#FF5C35] tabular-nums">
                {formatDurationTr(durationSec)}
              </span>
            </div>
            <div className="flex items-center gap-2 mb-2">
              {(aspectRatio === '16:9' ? [600, 720, 900] : [120, 150, 180]).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setDurationSec(sec)}
                  className={`h-7 px-2.5 rounded-md border font-mono text-[11px] tabular-nums transition-colors cursor-pointer ${
                    durationSec === sec
                      ? 'bg-[#1D222C] border-[#FF5C35] text-white'
                      : 'bg-[#111419] border-[#252B36] text-[#9BA4B5] hover:text-white'
                  }`}
                >
                  {formatDurationTr(sec)}
                </button>
              ))}
            </div>
            <input
              id="duration-slider"
              type="range"
              min={aspectRatio === '16:9' ? 180 : 60}
              max={aspectRatio === '16:9' ? 900 : 210}
              step={aspectRatio === '16:9' ? 30 : 15}
              value={durationSec}
              onChange={(e) => setDurationSec(Number(e.target.value))}
              className="w-full accent-[#FF5C35] cursor-pointer"
            />
            <div className="flex justify-between text-[11px] font-mono text-[#6E7788] mt-1 tabular-nums">
              {aspectRatio === '16:9' ? (
                <>
                  <span>3 dk</span>
                  <span>10 dk</span>
                  <span>15 dk</span>
                </>
              ) : (
                <>
                  <span>1 dk</span>
                  <span>2:30 dk</span>
                  <span>3:30 dk</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Visual Theme Preset */}
        <div className="pt-2 border-t border-[#1F242D]">
          <label className="block text-sm font-medium text-white mb-2.5">
            Görsel Renk Teması
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {THEME_OPTIONS.map((t) => {
              const disabled = mode === 'prompt' && t.id === 'auto';
              if (disabled) return null;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setThemePreset(t.id)}
                  className={`h-11 px-3 rounded-lg border flex items-center gap-2.5 text-xs font-medium transition-colors cursor-pointer ${
                    themePreset === t.id
                      ? 'bg-[#181C24] border-[#FF5C35] text-white'
                      : 'bg-[#111419] border-[#252B36] text-[#A0A8B8] hover:border-[#394252]'
                  }`}
                >
                  <span
                    className="w-4 h-4 rounded-sm shrink-0 border border-white/15"
                    style={{ background: t.swatch }}
                  />
                  <span className="truncate">{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="text-xs text-[#FCA5A5] bg-[#2B1215] border border-[#5B2127] rounded-lg px-4 py-3"
          >
            {error}
          </div>
        )}

        <div className="flex items-center justify-between gap-4 pt-4 border-t border-[#1F242D]">
          <p className="text-xs text-[#8A94A6]">
            {voiceMode === 'narrator_upload' && productionKind === 'single'
              ? 'Konu araştırılır, bölümlü anlatıcı senaryosu ve kaynaklar hazırlanır. Ses kaydınızı yüklediğinizde video tam sürenize göre çizilir.'
              : productionKind === 'series'
                ? `${episodeCount} bölümlük dizi, aynı karakterler ve Türkçe seslendirme ile tamamen kod tabanlı olarak sırayla üretilir.`
                : 'Aynı çizim stilinde tamamen kod tabanlı 2D animasyon ve Türkçe seslendirme üretilir.'}
          </p>
          <button
            type="submit"
            disabled={submitting}
            className="h-11 px-6 rounded-lg bg-[#FF5C35] hover:bg-[#FF704D] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>
              {submitting
                ? 'Başlatılıyor...'
                : voiceMode === 'narrator_upload' && productionKind === 'single'
                  ? 'Araştır & Senaryo Üret'
                  : productionKind === 'series'
                    ? `${episodeCount} Bölümü Başlat`
                    : mode === 'reference'
                      ? 'Analiz Et ve Üret'
                      : 'Videoyu Üret'}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
