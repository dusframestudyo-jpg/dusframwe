import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Mic,
  RefreshCw,
  RotateCcw,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  deleteJob,
  formatBytes,
  formatDurationTr,
  retryJob,
  triggerPreviewRender,
  updateJobScriptAndRerender,
  uploadJobVoiceover,
} from '../api';
import type {
  CartoonRoom,
  CartoonShot,
  CharacterEmotion,
  CharacterPose,
  MusicMood,
  ShotFraming,
  VideoJobPublic,
  VideoScript,
  VisualThemePreset,
} from '../types';

interface JobDetailModalProps {
  job: VideoJobPublic;
  onClose: () => void;
  onUpdated: (job: VideoJobPublic) => void;
  onDeleted: (id: string) => void;
}

type DetailTab = 'script' | 'analysis' | 'scenes';

const ROOM_OPTIONS: Array<{ id: CartoonRoom; label: string }> = [
  { id: 'training_void', label: 'Miko: Karanlık Arena' },
  { id: 'cosmic_orbit', label: 'Miko: Kozmik Yörünge' },
  { id: 'lab_chamber', label: 'Miko: Araştırma Odası' },
  { id: 'horizon_dawn', label: 'Miko: Şafak Ufku' },
  { id: 'archive_hall', label: 'Miko: Arşiv Salonu' },
  { id: 'map_board', label: 'Çubuk: Harita Panosu' },
  { id: 'control_room', label: 'Çubuk: Kontrol Odası' },
  { id: 'escape_border', label: 'Çubuk: Sınır / Kaçış' },
  { id: 'cell_bunker', label: 'Çubuk: Hücre / Sığınak' },
  { id: 'agency_wall', label: 'Afişli Dükkan Duvarı' },
  { id: 'office_desk', label: 'Ofis Masası' },
  { id: 'bank_counter', label: 'Yeşil Gişe' },
  { id: 'boss_office', label: 'Karanlık Patron Odası' },
  { id: 'street_plaza', label: 'Dış Mekan / Cadde' },
];

const FRAMING_OPTIONS: Array<{ id: ShotFraming; label: string }> = [
  { id: 'single_center', label: 'Tek Karakter' },
  { id: 'two_shot', label: 'İkili Sahne' },
  { id: 'closeup_speaker', label: 'Yakın Plan' },
  { id: 'phone_insert', label: 'Telefon Ekranı' },
];

const EMOTION_OPTIONS: Array<{ id: CharacterEmotion; label: string }> = [
  { id: 'neutral', label: 'Normal' },
  { id: 'smug', label: 'Özgüvenli' },
  { id: 'shocked', label: 'Şok / Ter' },
  { id: 'angry', label: 'Sinirli' },
  { id: 'worried', label: 'Endişeli' },
  { id: 'happy', label: 'Mutlu' },
  { id: 'suspicious', label: 'Şüpheci' },
];

const POSE_OPTIONS: Array<{ id: CharacterPose; label: string }> = [
  { id: 'idle', label: 'Duruş' },
  { id: 'hold_phone', label: 'Telefon Tut' },
  { id: 'hold_folder', label: 'Dosya Tut' },
  { id: 'hold_card', label: 'Kart / Para Tut' },
  { id: 'point', label: 'İşaret Et' },
  { id: 'stop_hand', label: 'Dur İmzası' },
  { id: 'shrug', label: 'Omuz Silk' },
  { id: 'arms_crossed', label: 'Kolları Bağla' },
];

const MOOD_OPTIONS: Array<{ id: MusicMood; label: string }> = [
  { id: 'suspense', label: 'Gerilim' },
  { id: 'energetic', label: 'Enerjik' },
  { id: 'cinematic', label: 'Sinematik' },
  { id: 'upbeat', label: 'Pozitif' },
  { id: 'minimal', label: 'Minimal' },
];

export function JobDetailModal({
  job,
  onClose,
  onUpdated,
  onDeleted,
}: JobDetailModalProps) {
  const [playerMode, setPlayerMode] = useState<'output' | 'source'>(
    job.outputUrl ? 'output' : 'source',
  );
  const hasNarratorScript = Boolean(
    job.script?.narratorScriptFull ||
      (job.script?.chapters && job.script.chapters.length > 0) ||
      job.voiceMode === 'narrator_upload' ||
      job.stage === 'awaiting_voiceover',
  );
  const [detailTab, setDetailTab] = useState<DetailTab>(
    hasNarratorScript ? 'script' : 'analysis',
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [draftScript, setDraftScript] = useState<VideoScript | null>(
    job.script && Array.isArray(job.script.shots) ? structuredClone(job.script) : null,
  );
  const [draftTheme, setDraftTheme] = useState<VisualThemePreset>(job.themePreset);
  const audioInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraftScript(
      job.script && Array.isArray(job.script.shots) ? structuredClone(job.script) : null,
    );
    setDraftTheme(job.themePreset);
    if (job.outputUrl) setPlayerMode('output');
  }, [job.id, job.updatedAt, job.outputUrl, job.script, job.themePreset]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  }

  function updateShot(idx: number, patch: Partial<CartoonShot>) {
    setDraftScript((prev) => {
      if (!prev) return prev;
      const shots = prev.shots.map((sh, i) => (i === idx ? { ...sh, ...patch } : sh));
      return { ...prev, shots };
    });
  }

  async function handleRerender() {
    if (!draftScript) return;
    setBusy(true);
    setActionError(null);
    try {
      const updated = await updateJobScriptAndRerender({
        id: job.id,
        script: draftScript,
        themePreset: draftTheme === 'auto' ? undefined : draftTheme,
      });
      onUpdated(updated);
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Yeniden çizim başlatılamadı.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRetry(renderOnly: boolean) {
    setBusy(true);
    setActionError(null);
    try {
      const updated = await retryJob(job.id, renderOnly);
      onUpdated(updated);
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Yeniden denenemedi.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    setBusy(true);
    setActionError(null);
    try {
      await deleteJob(job.id);
      onDeleted(job.id);
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Silinemedi.');
    } finally {
      setBusy(false);
    }
  }

  function handleDownloadScriptTxt() {
    const content = job.script?.narratorScriptFull || '';
    if (!content) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `senaryo-${job.id}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  async function handleVoiceoverChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAudio(true);
    setActionError(null);
    try {
      const updated = await uploadJobVoiceover(job.id, file);
      onUpdated(updated);
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Ses dosyası yüklenemedi.');
    } finally {
      setUploadingAudio(false);
      if (audioInputRef.current) audioInputRef.current.value = '';
    }
  }

  async function handlePreviewRender() {
    setBusy(true);
    setActionError(null);
    try {
      const updated = await triggerPreviewRender(job.id);
      onUpdated(updated);
      onClose();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Önizleme çizimi başlatılamadı.');
    } finally {
      setBusy(false);
    }
  }

  const isWaitingForVoice = job.stage === 'awaiting_voiceover';
  const isRunning =
    job.stage !== 'completed' && job.stage !== 'failed' && job.stage !== 'awaiting_voiceover';
  const activeVideoUrl = playerMode === 'output' ? job.outputUrl : job.sourceUrl;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-6xl bg-[#0D1015] border border-[#252B36] rounded-xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#1F242D] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-white truncate">{job.title}</h2>
            <p className="text-xs font-mono text-[#8A94A6] tabular-nums mt-0.5">
              {job.aspectRatio} · {formatDurationTr(job.outputMeta?.durationSec ?? job.targetDurationSec)}
              {job.outputMeta ? ` · ${formatBytes(job.outputMeta.sizeBytes)}` : ''}
              {job.voiceoverMeta?.originalName ? ` · Ses: ${job.voiceoverMeta.originalName}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {job.downloadUrl && (
              <a
                href={job.downloadUrl}
                download
                className="h-9 px-4 rounded-lg bg-[#FF5C35] hover:bg-[#FF704D] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>MP4 İndir</span>
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="h-9 w-9 rounded-lg border border-[#252B36] text-[#A0A8B8] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="grid lg:grid-cols-12 flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
          {/* Left Player Column */}
          <div className="lg:col-span-5 p-6 bg-[#090B0E] border-b lg:border-b-0 lg:border-r border-[#1F242D] flex flex-col gap-4 lg:overflow-y-auto">
            {job.sourceUrl && job.outputUrl && (
              <div className="inline-flex p-1 bg-[#111419] border border-[#1F242D] rounded-lg self-start">
                <button
                  type="button"
                  onClick={() => setPlayerMode('output')}
                  className={`h-8 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                    playerMode === 'output' ? 'bg-[#1E242F] text-white' : 'text-[#8A94A6] hover:text-white'
                  }`}
                >
                  Üretilen Video
                </button>
                <button
                  type="button"
                  onClick={() => setPlayerMode('source')}
                  className={`h-8 px-3 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                    playerMode === 'source' ? 'bg-[#1E242F] text-white' : 'text-[#8A94A6] hover:text-white'
                  }`}
                >
                  Referans Video
                </button>
              </div>
            )}

            <div
              className={`w-full rounded-xl overflow-hidden bg-black border border-[#1F242D] mx-auto ${
                job.aspectRatio === '9:16' ? 'max-w-[300px] aspect-[9/16]' : 'aspect-video'
              }`}
            >
              {activeVideoUrl ? (
                <video
                  key={activeVideoUrl}
                  src={activeVideoUrl}
                  poster={playerMode === 'output' ? job.posterUrl : undefined}
                  controls
                  playsInline
                  className="w-full h-full object-contain bg-black"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center">
                  {isWaitingForVoice ? (
                    <>
                      <Mic className="w-8 h-8 text-[#F59E0B] mb-3" />
                      <p className="text-sm font-medium text-white mb-1">
                        Seslendirmeniz Bekleniyor
                      </p>
                      <p className="text-xs text-[#8A94A6] max-w-xs">
                        Sağdaki &ldquo;Anlatıcı Senaryosu &amp; Ses&rdquo; sekmesinden metni indirip seslendirdikten sonra ses dosyanızı yükleyin.
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-sm text-[#A0A8B8] mb-2">{job.stageMessage}</p>
                      {isRunning && (
                        <span className="font-mono text-lg text-[#FF5C35] tabular-nums">
                          %{job.progress}
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {job.script && (
              <div className="space-y-3 pt-2 border-t border-[#1F242D]">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-medium text-[#A0A8B8]">Önerilen Açıklama</span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          'caption',
                          `${job.script?.suggestedCaption ?? ''}\n\n${(job.script?.hashtags ?? []).join(' ')}`,
                        )
                      }
                      className="text-xs text-[#FF5C35] hover:text-[#FF704D] inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'caption' ? (
                        <>
                          <Check className="w-3 h-3" />
                          <span>Kopyalandı</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Kopyala</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="text-xs text-[#D2D8E4] leading-relaxed">
                    {job.script.suggestedCaption}
                  </p>
                  {job.script.hashtags.length > 0 && (
                    <p className="text-xs font-mono text-[#8A94A6] mt-2 leading-relaxed">
                      {job.script.hashtags.join(' ')}
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="mt-auto pt-4 border-t border-[#1F242D] flex items-center justify-between gap-3">
              {!isRunning && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRetry(false)}
                  className="h-8 px-3 rounded-md bg-[#161B23] hover:bg-[#1F2631] border border-[#252B36] text-xs font-medium text-[#D2D8E4] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Baştan Üret</span>
                </button>
              )}

              {!confirmDelete ? (
                <button
                  type="button"
                  disabled={isRunning || busy}
                  onClick={() => setConfirmDelete(true)}
                  className="h-8 px-3 rounded-md text-xs font-medium text-[#FCA5A5] hover:bg-[#2B1215] disabled:opacity-40 inline-flex items-center gap-1.5 ml-auto cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Sil</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 ml-auto">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="h-8 px-2.5 rounded-md text-xs text-[#A0A8B8] hover:text-white cursor-pointer"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDelete}
                    className="h-8 px-3 rounded-md bg-[#DC2626] hover:bg-[#EF4444] text-white text-xs font-semibold cursor-pointer"
                  >
                    Kalıcı Sil
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right Analysis & 2D Cartoon Shot Editor */}
          <div className="lg:col-span-7 flex flex-col min-h-0 lg:overflow-hidden">
            <div className="px-6 pt-4 border-b border-[#1F242D] flex items-center gap-6 shrink-0 overflow-x-auto">
              {hasNarratorScript && (
                <button
                  type="button"
                  onClick={() => setDetailTab('script')}
                  className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                    detailTab === 'script'
                      ? 'border-[#FF5C35] text-white'
                      : 'border-transparent text-[#8A94A6] hover:text-white'
                  }`}
                >
                  Anlatıcı Senaryosu &amp; Ses
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailTab('analysis')}
                className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  detailTab === 'analysis'
                    ? 'border-[#FF5C35] text-white'
                    : 'border-transparent text-[#8A94A6] hover:text-white'
                }`}
              >
                Çizim &amp; Viral Analiz
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('scenes')}
                className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  detailTab === 'scenes'
                    ? 'border-[#FF5C35] text-white'
                    : 'border-transparent text-[#8A94A6] hover:text-white'
                }`}
              >
                Sahne Editörü
              </button>
            </div>

            <div className="p-6 flex-1 overflow-y-auto space-y-6">
              {actionError && (
                <div className="text-xs text-[#FCA5A5] bg-[#2B1215] border border-[#5B2127] rounded-lg px-4 py-2.5">
                  {actionError}
                </div>
              )}

              {detailTab === 'script' ? (
                <div className="space-y-6">
                  {/* Voiceover Upload Card */}
                  <div className="rounded-xl border border-[#2B323E] bg-[#111419] p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-white">
                          Kendi Seslendirmenizi Yükleyin
                        </p>
                        <p className="text-xs text-[#8A94A6] mt-0.5">
                          Ses kaydınızın gerçek süresine göre tüm sahneler, bölümler ve atmosferik müzik otomatik senkronlanır.
                        </p>
                      </div>
                      {job.voiceoverMeta && (
                        <span className="font-mono text-xs text-[#86EFAC] shrink-0">
                          {job.voiceoverMeta.originalName}
                        </span>
                      )}
                    </div>

                    <input
                      ref={audioInputRef}
                      type="file"
                      accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.webm,.flac"
                      onChange={handleVoiceoverChange}
                      className="sr-only"
                    />

                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={uploadingAudio || isRunning || !job.script}
                        onClick={() => audioInputRef.current?.click()}
                        className="h-10 px-4 rounded-lg bg-[#FF5C35] hover:bg-[#FF704D] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <UploadCloud className="w-4 h-4" />
                        <span>
                          {uploadingAudio
                            ? 'Yükleniyor ve Senkronlanıyor...'
                            : job.voiceoverFile
                              ? 'Ses Kaydını Değiştir & Yeniden Çiz'
                              : 'Ses Dosyası Yükle (.mp3 / .wav / .m4a)'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={busy || isRunning || !job.script}
                        onClick={handlePreviewRender}
                        className="h-10 px-4 rounded-lg bg-[#1A2029] hover:bg-[#252D3A] border border-[#2B323E] disabled:opacity-50 text-xs font-medium text-[#E5E9F0] inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Müzikli Önizleme Oluştur</span>
                      </button>
                    </div>
                  </div>

                  {/* Narrator Full Script */}
                  {job.script?.narratorScriptFull && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-[#FF5C35]" />
                          <span className="text-sm font-semibold text-white">
                            Hazır Anlatıcı Metni
                          </span>
                          {job.script.chapters && job.script.chapters.length > 0 && (
                            <span className="font-mono text-xs text-[#8A94A6]">
                              ({job.script.chapters.length} bölüm)
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              copyText('narrator', job.script?.narratorScriptFull ?? '')
                            }
                            className="h-8 px-3 rounded-md bg-[#161B23] hover:bg-[#1F2631] border border-[#252B36] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            {copiedKey === 'narrator' ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-[#86EFAC]" />
                                <span>Kopyalandı</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Tümünü Kopyala</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={handleDownloadScriptTxt}
                            className="h-8 px-3 rounded-md bg-[#161B23] hover:bg-[#1F2631] border border-[#252B36] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>.txt İndir</span>
                          </button>
                        </div>
                      </div>

                      <div className="max-h-72 overflow-y-auto rounded-lg border border-[#1F242D] bg-[#090B0E] p-4 font-sans text-sm text-[#D8DEE9] whitespace-pre-wrap leading-relaxed">
                        {job.script.narratorScriptFull}
                      </div>
                    </div>
                  )}

                  {/* Chapters Breakdown */}
                  {job.script?.chapters && job.script.chapters.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-[#1F242D]">
                      <p className="text-xs font-medium text-[#8A94A6]">Bölüm Listesi</p>
                      <div className="divide-y divide-[#1F242D] rounded-lg border border-[#1F242D] bg-[#0E1116]">
                        {job.script.chapters.map((ch) => (
                          <div key={ch.chapterNumber} className="px-4 py-3">
                            <div className="flex items-center gap-2.5 mb-1">
                              <span className="font-mono text-xs text-[#FF5C35] tabular-nums shrink-0">
                                {ch.startLabel}
                              </span>
                              <span className="text-sm font-medium text-white">
                                {ch.chapterNumber}. {ch.title}
                              </span>
                            </div>
                            <p className="text-xs text-[#9BA4B5] leading-relaxed">{ch.summary}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Research Sources */}
                  {((job.researchSources && job.researchSources.length > 0) ||
                    (job.script?.researchSources && job.script.researchSources.length > 0)) && (
                    <div className="space-y-2.5 pt-2 border-t border-[#1F242D]">
                      <p className="text-xs font-medium text-[#8A94A6]">
                        Araştırma Kaynakları (Google Search)
                      </p>
                      <div className="space-y-1.5">
                        {(job.researchSources?.length
                          ? job.researchSources
                          : job.script?.researchSources ?? []
                        ).map((src, i) => (
                          <a
                            key={`${src.url}-${i}`}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#111419] hover:bg-[#171C24] border border-[#1F242D] text-xs text-[#CBD5E1] transition-colors"
                          >
                            <span className="truncate">{src.title || src.url}</span>
                            <ExternalLink className="w-3.5 h-3.5 text-[#6E7788] shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : detailTab === 'analysis' ? (
                job.analysis ? (
                  <div className="space-y-5">
                    {job.script?.conceptSummary && (
                      <div className="pb-5 border-b border-[#1F242D]">
                        <p className="text-xs font-medium text-[#FF5C35] mb-1.5">Özgün Hikaye Özeti</p>
                        <p className="text-sm text-[#E5E9F0] leading-relaxed">
                          {job.script.conceptSummary}
                        </p>
                      </div>
                    )}
                    {job.analysis.drawingNotes && (
                      <div className="pb-5 border-b border-[#1F242D]">
                        <p className="text-xs font-medium text-[#8A94A6] mb-1">Referanstan Alınan Çizim Dili</p>
                        <p className="text-sm text-[#D2D8E4] leading-relaxed">
                          {job.analysis.drawingNotes}
                        </p>
                      </div>
                    )}
                    <div className="grid sm:grid-cols-2 gap-x-8 gap-y-5">
                      <div>
                        <p className="text-xs font-medium text-[#8A94A6] mb-1">Kanca (Hook) Stratejisi</p>
                        <p className="text-sm text-[#D2D8E4] leading-relaxed">
                          {job.analysis.hookStrategy}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-[#8A94A6] mb-1">Tempo ve Kesme Ritmi</p>
                        <p className="text-sm text-[#D2D8E4] leading-relaxed">
                          {job.analysis.pacingProfile}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-[#8A94A6] mb-1">Viral Formül</p>
                        <p className="text-sm text-[#D2D8E4] leading-relaxed">
                          {job.analysis.viralFormula}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-[#8A94A6] mb-1">Görsel Atmosfer</p>
                        <p className="text-sm text-[#D2D8E4] leading-relaxed">
                          {job.analysis.visualStyle}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-[#8A94A6]">Analiz raporu henüz hazır değil.</p>
                )
              ) : draftScript ? (
                <div className="space-y-6">
                  {/* Characters Summary */}
                  <div className="pb-4 border-b border-[#1F242D]">
                    <p className="text-xs font-medium text-[#8A94A6] mb-2">Karakter Kadrosu</p>
                    <div className="flex flex-wrap gap-3 text-xs text-[#D2D8E4]">
                      {draftScript.characters.map((ch) => (
                        <span key={ch.id} className="inline-flex items-center gap-2">
                          <span
                            className="w-3 h-3 rounded-full border border-white/25"
                            style={{ backgroundColor: ch.outfitHex }}
                          />
                          <span className="font-medium text-white">{ch.name}</span>
                          <span className="text-[#6E7788] font-mono">({ch.voice})</span>
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Music & Theme */}
                  <div className="grid sm:grid-cols-3 gap-4 pb-5 border-b border-[#1F242D]">
                    <div>
                      <label className="block text-xs text-[#8A94A6] mb-1.5">Arka Plan Müziği</label>
                      <select
                        value={draftScript.musicMood}
                        onChange={(e) =>
                          setDraftScript({ ...draftScript, musicMood: e.target.value as MusicMood })
                        }
                        className="w-full h-9 px-2.5 rounded-md bg-[#111419] border border-[#252B36] text-xs text-white focus:border-[#FF5C35] focus:outline-none"
                      >
                        {MOOD_OPTIONS.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-[#8A94A6] mb-1.5">Tempo (BPM)</label>
                      <input
                        type="number"
                        min={90}
                        max={140}
                        value={draftScript.bpm}
                        onChange={(e) =>
                          setDraftScript({
                            ...draftScript,
                            bpm: Math.max(90, Math.min(140, Number(e.target.value) || 114)),
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-md bg-[#111419] border border-[#252B36] text-xs font-mono text-white tabular-nums focus:border-[#FF5C35] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-[#8A94A6] mb-1.5">Mekan Renk Paleti</label>
                      <select
                        value={draftTheme}
                        onChange={(e) => setDraftTheme(e.target.value as VisualThemePreset)}
                        className="w-full h-9 px-2.5 rounded-md bg-[#111419] border border-[#252B36] text-xs text-white focus:border-[#FF5C35] focus:outline-none"
                      >
                        <option value="auto">Referans Sıcak Paleti</option>
                        <option value="deep-cobalt">Kobalt Ofis</option>
                        <option value="emerald-night">Zümrüt Salon</option>
                        <option value="crimson-cut">Kırmızı Kurumsal</option>
                      </select>
                    </div>
                  </div>

                  {/* Shot Rows */}
                  <div className="divide-y divide-[#1F242D]">
                    {draftScript.shots.map((sh, idx) => (
                      <div key={sh.id} className="py-5 first:pt-0 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs text-[#FF5C35] tabular-nums">
                            Sahne {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={sh.speakerCharId}
                              onChange={(e) => updateShot(idx, { speakerCharId: e.target.value })}
                              className="h-8 px-2 rounded-md bg-[#111419] border border-[#252B36] text-xs text-white"
                            >
                              {draftScript.characters.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                            <select
                              value={sh.room}
                              onChange={(e) => updateShot(idx, { room: e.target.value as CartoonRoom })}
                              className="h-8 px-2 rounded-md bg-[#111419] border border-[#252B36] text-xs text-white"
                            >
                              {ROOM_OPTIONS.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.label}
                                </option>
                              ))}
                            </select>
                            <select
                              value={sh.framing}
                              onChange={(e) =>
                                updateShot(idx, { framing: e.target.value as ShotFraming })
                              }
                              className="h-8 px-2 rounded-md bg-[#111419] border border-[#252B36] text-xs text-white"
                            >
                              {FRAMING_OPTIONS.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <textarea
                          rows={2}
                          value={sh.dialogue}
                          onChange={(e) => updateShot(idx, { dialogue: e.target.value })}
                          placeholder="Karakterin söyleyeceği Türkçe replik..."
                          className="w-full px-3 py-2 rounded-md bg-[#111419] border border-[#252B36] text-sm text-white focus:border-[#FF5C35] focus:outline-none resize-none"
                        />

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <select
                            value={sh.emotion}
                            onChange={(e) =>
                              updateShot(idx, { emotion: e.target.value as CharacterEmotion })
                            }
                            className="h-8 px-2 rounded-md bg-[#111419] border border-[#252B36] text-xs text-[#D2D8E4]"
                          >
                            {EMOTION_OPTIONS.map((em) => (
                              <option key={em.id} value={em.id}>
                                {em.label}
                              </option>
                            ))}
                          </select>
                          <select
                            value={sh.pose}
                            onChange={(e) =>
                              updateShot(idx, { pose: e.target.value as CharacterPose })
                            }
                            className="h-8 px-2 rounded-md bg-[#111419] border border-[#252B36] text-xs text-[#D2D8E4]"
                          >
                            {POSE_OPTIONS.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={sh.emphasisWord}
                            onChange={(e) => updateShot(idx, { emphasisWord: e.target.value })}
                            placeholder="Sarı vurgu kelimesi"
                            className="h-8 px-2.5 rounded-md bg-[#111419] border border-[#252B36] text-xs text-white"
                          />
                          <input
                            type="text"
                            value={sh.wallPosterBigText}
                            onChange={(e) => updateShot(idx, { wallPosterBigText: e.target.value })}
                            placeholder="Pano metni"
                            className="h-8 px-2.5 rounded-md bg-[#111419] border border-[#252B36] text-xs font-mono text-white"
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="pt-4 border-t border-[#1F242D] flex justify-end">
                    <button
                      type="button"
                      disabled={busy || isRunning}
                      onClick={handleRerender}
                      className="h-10 px-5 rounded-lg bg-[#FF5C35] hover:bg-[#FF704D] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>Kaydet ve Yeniden Seslendir/Çiz</span>
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-[#8A94A6]">
                  Bu proje eski formatla üretilmiş. Yeni 2D çizgi film animasyonu için soldaki &ldquo;Baştan Üret&rdquo; butonuna tıklayın.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
