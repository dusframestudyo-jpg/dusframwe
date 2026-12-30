export type AspectRatio = '9:16' | '16:9';

export type MusicMood = 'energetic' | 'suspense' | 'cinematic' | 'upbeat' | 'minimal';

export type VisualThemePreset =
  | 'auto'
  | 'obsidian-ember'
  | 'editorial-light'
  | 'deep-cobalt'
  | 'emerald-night'
  | 'crimson-cut';

export type ChannelStyle = 'miko' | 'stickman' | 'puppet';

export type CartoonRoom =
  | 'training_void'
  | 'cosmic_orbit'
  | 'lab_chamber'
  | 'horizon_dawn'
  | 'archive_hall'
  | 'agency_wall'
  | 'office_desk'
  | 'bank_counter'
  | 'boss_office'
  | 'street_plaza'
  | 'map_board'
  | 'control_room'
  | 'escape_border'
  | 'cell_bunker';

export type CharacterArchetype =
  | 'elder_humble'
  | 'clerk_woman'
  | 'exec_man'
  | 'rich_heir'
  | 'young_hero'
  | 'boss_shadow';

export type CharacterEmotion =
  | 'neutral'
  | 'smug'
  | 'shocked'
  | 'angry'
  | 'worried'
  | 'happy'
  | 'suspicious';

export type CharacterPose =
  | 'idle'
  | 'point'
  | 'hold_phone'
  | 'hold_folder'
  | 'hold_card'
  | 'stop_hand'
  | 'shrug'
  | 'arms_crossed';

export type ShotFraming =
  | 'single_center'
  | 'two_shot'
  | 'closeup_speaker'
  | 'phone_insert';

export type VoiceName = 'Charon' | 'Kore' | 'Fenrir' | 'Puck' | 'Zephyr';

export type VoiceMode = 'narrator_upload' | 'ai_tts';

export type JobStage =
  | 'uploaded'
  | 'inspecting'
  | 'researching'
  | 'analyzing'
  | 'scripting'
  | 'awaiting_voiceover'
  | 'audio_synth'
  | 'rendering'
  | 'finalizing'
  | 'completed'
  | 'failed';

export interface ResearchSource {
  title: string;
  url: string;
}

export interface NarratorChapter {
  chapterNumber: number;
  title: string;
  startLabel: string;
  summary: string;
  narration: string;
}

export interface CartoonCharacter {
  id: string;
  name: string;
  archetype: CharacterArchetype;
  voice: VoiceName;
  voiceStyle: string;
  skinHex: string;
  hairHex: string;
  outfitHex: string;
  accentHex: string;
  shirtHex: string;
  hasMustache?: boolean;
  hasGlasses?: boolean;
  hasSunglassesOnHead?: boolean;
}

export interface CartoonShot {
  id: string;
  order: number;
  room: CartoonRoom;
  framing: ShotFraming;
  /** Sign/poster text dynamically painted on the room wall (e.g. "40 MB" or "1 ADIM = 5₺") */
  wallPosterTitle: string;
  wallPosterBigText: string;
  wallBoardLabels: string[];
  /** Character IDs visible in this shot (1 or 2) */
  visibleCharIds: string[];
  speakerCharId: string;
  /** Spoken Turkish dialogue line for voice acting + captions */
  dialogue: string;
  /** Word inside dialogue to highlight in yellow */
  emphasisWord: string;
  emotion: CharacterEmotion;
  listenerEmotion: CharacterEmotion;
  pose: CharacterPose;
  /** Optional cartoon smartphone screen overlay data when framing === 'phone_insert' */
  phoneAppTitle?: string;
  phoneBigValue?: string;
  phoneSubLine?: string;
  phoneStatusText?: string;
  /** Optional subtle chapter heading shown on chapter openings in Miko narrator mode */
  chapterTitle?: string;
  /** Optional progressive milestone counter (e.g. "YIL 01", "1000 KG", "GÜN 45") */
  milestoneLabel?: string;
  /** Detailed visual direction note for clarity */
  visualDetailNote?: string;
  /** Computed timing populated after voiceover upload or TTS voice synthesis */
  startSec: number;
  endSec: number;
  audioDurationSec?: number;
  /** Legacy compatibility */
  durationWeight?: number;
}

export interface VideoPalette {
  wallMain: string;
  wallLower: string;
  posterBg: string;
  posterAccent: string;
  ink: string;
  captionFill: string;
  captionHighlight: string;
  captionStroke: string;
  /* Legacy fields optional for UI compat */
  bgStart?: string;
  bgEnd?: string;
  accent?: string;
  secondary?: string;
  textPrimary?: string;
  textMuted?: string;
  isLight?: boolean;
}

export interface VideoAnalysis {
  hookStrategy: string;
  pacingProfile: string;
  visualStyle: string;
  viralFormula: string;
  targetAudience: string;
  estimatedRetentionNote: string;
  drawingNotes?: string;
}

export interface SeriesEpisodeOutline {
  episodeNumber: number;
  title: string;
  summary: string;
  cliffhanger: string;
  locationFocus: CartoonRoom;
}

export interface SeriesBible {
  seriesId: string;
  seriesTitle: string;
  conceptSummary: string;
  totalEpisodes: number;
  targetEpisodeDurationSec: number;
  aspectRatio: AspectRatio;
  musicMood: MusicMood;
  bpm: number;
  palette: VideoPalette;
  characters: CartoonCharacter[];
  analysis: VideoAnalysis;
  episodes: SeriesEpisodeOutline[];
  channelStyle?: ChannelStyle;
}

export interface DailyScheduleConfig {
  enabled: boolean;
  runHour: number; // 0..23 Istanbul time (UTC+3)
  runMinute: number; // 0..59
  longCount: number; // default 2
  longDurationSec: number; // default 180
  shortsCount: number; // default 10
  shortsDurationSec: number; // default 52
  channelStyle: ChannelStyle; // default 'stickman'
  nichePrompt: string;
  lastRunDate?: string; // YYYY-MM-DD (UTC+3)
  lastBatchId?: string;
  lastBatchSummary?: string;
}

export interface VideoScript {
  styleKind: 'cartoon_2d';
  title: string;
  conceptSummary: string;
  suggestedCaption: string;
  hashtags: string[];
  musicMood: MusicMood;
  bpm: number;
  palette: VideoPalette;
  characters: CartoonCharacter[];
  shots: CartoonShot[];
  seriesTitle?: string;
  episodeNumber?: number;
  totalEpisodes?: number;
  cliffhanger?: string;
  channelStyle?: ChannelStyle;
  contentFormat?: 'long' | 'short';
  voiceMode?: VoiceMode;
  researchSummary?: string;
  researchSources?: ResearchSource[];
  chapters?: NarratorChapter[];
  narratorScriptFull?: string;
}

export interface StageLogEntry {
  timestamp: string;
  stage: JobStage;
  message: string;
}

export interface SourceVideoMeta {
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
}

export interface OutputVideoMeta {
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  framesRendered: number;
  renderElapsedSec: number;
  voicedShots: number;
}

export interface VideoJobRecord {
  id: string;
  mode: 'reference' | 'prompt';
  title: string;
  userBrief: string;
  aspectRatio: AspectRatio;
  targetDurationSec: number;
  themePreset: VisualThemePreset;
  stage: JobStage;
  progress: number;
  stageMessage: string;
  currentFrame: number;
  totalFrames: number;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  sourceFile?: string;
  sourceMeta?: SourceVideoMeta;
  keyframeFiles: string[];
  outputFile?: string;
  posterFile?: string;
  audioFile?: string;
  outputMeta?: OutputVideoMeta;
  analysis?: VideoAnalysis;
  script?: VideoScript;
  logs: StageLogEntry[];
  resumeHint?: 'analyze' | 'render';
  seriesId?: string;
  seriesTitle?: string;
  episodeNumber?: number;
  totalEpisodes?: number;
  episodeSummary?: string;
  episodeCliffhanger?: string;
  channelStyle?: ChannelStyle;
  contentFormat?: 'long' | 'short';
  dailyBatchId?: string;
  dailyBatchDate?: string;
  voiceMode?: VoiceMode;
  voiceoverFile?: string;
  voiceoverMeta?: {
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    durationSec: number;
  };
  researchSources?: ResearchSource[];
}

export interface VideoJobPublic extends VideoJobRecord {
  sourceUrl?: string;
  outputUrl?: string;
  downloadUrl?: string;
  posterUrl?: string;
  keyframeUrls: string[];
}

export interface AuthStatus {
  configured: boolean;
  envManaged: boolean;
  authenticated: boolean;
}

export interface StorageStats {
  totalJobs: number;
  completedJobs: number;
  activeJobs: number;
  failedJobs: number;
  uploadsBytes: number;
  outputsBytes: number;
  uptimeSec: number;
  totalGeneratedSec: number;
}

export interface PipelineStageDef {
  id: JobStage;
  label: string;
  shortDesc: string;
}

export const PIPELINE_STAGES: PipelineStageDef[] = [
  { id: 'uploaded', label: 'Kayıt', shortDesc: 'Proje ve ayarlar kaydedildi' },
  { id: 'researching', label: 'Konu Araştırması', shortDesc: 'Gerçek bilimsel/tarihî kaynak taraması' },
  { id: 'scripting', label: 'Anlatıcı Senaryosu', shortDesc: 'Bölümlü anlatıcı metni ve sahne planı' },
  { id: 'awaiting_voiceover', label: 'Seslendirme Bekliyor', shortDesc: 'Kendi ses kaydınızı yükleyin veya müzikli render alın' },
  { id: 'audio_synth', label: 'Ses & Senkronizasyon', shortDesc: 'Ses kaydı ölçümü ve atmosferik müzik miksi' },
  { id: 'rendering', label: 'Animasyon Çizimi', shortDesc: 'Tutarlı Miko atmosferik kareler ve MP4 kodlama' },
  { id: 'finalizing', label: 'Tamamlama', shortDesc: 'Kapak görseli ve dosya doğrulama' },
];
