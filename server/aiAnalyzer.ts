import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import { getStyleGuidePromptBlock } from './styleGuide.ts';
import type {
  AspectRatio,
  CartoonCharacter,
  CartoonRoom,
  CartoonShot,
  ChannelStyle,
  CharacterArchetype,
  CharacterEmotion,
  CharacterPose,
  MusicMood,
  NarratorChapter,
  ResearchSource,
  SeriesBible,
  SeriesEpisodeOutline,
  ShotFraming,
  VideoAnalysis,
  VideoPalette,
  VideoScript,
  VisualThemePreset,
  VoiceName,
} from '../src/types.ts';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const DEFAULT_CARTOON_PALETTE: VideoPalette = {
  wallMain: '#E8DCB8',
  wallLower: '#265347',
  posterBg: '#FAF4E4',
  posterAccent: '#D94B43',
  ink: '#1B1510',
  captionFill: '#FFFFFF',
  captionHighlight: '#FFE14D',
  captionStroke: '#111111',
};

const VALID_ROOMS: CartoonRoom[] = [
  'training_void',
  'cosmic_orbit',
  'lab_chamber',
  'horizon_dawn',
  'archive_hall',
  'agency_wall',
  'office_desk',
  'bank_counter',
  'boss_office',
  'street_plaza',
  'map_board',
  'control_room',
  'escape_border',
  'cell_bunker',
];
const VALID_ARCHETYPES: CharacterArchetype[] = [
  'elder_humble',
  'clerk_woman',
  'exec_man',
  'rich_heir',
  'young_hero',
  'boss_shadow',
];
const VALID_EMOTIONS: CharacterEmotion[] = [
  'neutral',
  'smug',
  'shocked',
  'angry',
  'worried',
  'happy',
  'suspicious',
];
const VALID_POSES: CharacterPose[] = [
  'idle',
  'point',
  'hold_phone',
  'hold_folder',
  'hold_card',
  'stop_hand',
  'shrug',
  'arms_crossed',
];
const VALID_FRAMINGS: ShotFraming[] = [
  'single_center',
  'two_shot',
  'closeup_speaker',
  'phone_insert',
];
const VALID_VOICES: VoiceName[] = ['Charon', 'Kore', 'Fenrir', 'Puck', 'Zephyr'];
const VALID_MOODS: MusicMood[] = ['energetic', 'suspense', 'cinematic', 'upbeat', 'minimal'];

function isValidHex(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim());
}

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    analysis: {
      type: 'object',
      properties: {
        hookStrategy: { type: 'string' },
        pacingProfile: { type: 'string' },
        visualStyle: { type: 'string' },
        viralFormula: { type: 'string' },
        targetAudience: { type: 'string' },
        estimatedRetentionNote: { type: 'string' },
        drawingNotes: { type: 'string' },
      },
      required: [
        'hookStrategy',
        'pacingProfile',
        'visualStyle',
        'viralFormula',
        'targetAudience',
        'estimatedRetentionNote',
        'drawingNotes',
      ],
    },
    script: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        conceptSummary: { type: 'string' },
        suggestedCaption: { type: 'string' },
        hashtags: { type: 'array', items: { type: 'string' } },
        musicMood: {
          type: 'string',
          enum: ['energetic', 'suspense', 'cinematic', 'upbeat', 'minimal'],
        },
        bpm: { type: 'number' },
        palette: {
          type: 'object',
          properties: {
            wallMain: { type: 'string' },
            wallLower: { type: 'string' },
            posterBg: { type: 'string' },
            posterAccent: { type: 'string' },
            captionHighlight: { type: 'string' },
          },
          required: ['wallMain', 'wallLower', 'posterBg', 'posterAccent', 'captionHighlight'],
        },
        characters: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              name: { type: 'string' },
              archetype: {
                type: 'string',
                enum: ['elder_humble', 'clerk_woman', 'exec_man', 'rich_heir', 'young_hero', 'boss_shadow'],
              },
              voice: {
                type: 'string',
                enum: ['Charon', 'Kore', 'Fenrir', 'Puck', 'Zephyr'],
              },
              voiceStyle: { type: 'string' },
              skinHex: { type: 'string' },
              hairHex: { type: 'string' },
              outfitHex: { type: 'string' },
              accentHex: { type: 'string' },
              shirtHex: { type: 'string' },
              hasMustache: { type: 'boolean' },
              hasGlasses: { type: 'boolean' },
              hasSunglassesOnHead: { type: 'boolean' },
            },
            required: ['id', 'name', 'archetype', 'voice', 'voiceStyle', 'skinHex', 'hairHex', 'outfitHex', 'accentHex', 'shirtHex'],
          },
        },
        shots: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              room: {
                type: 'string',
                enum: [
                  'agency_wall',
                  'office_desk',
                  'bank_counter',
                  'boss_office',
                  'training_void',
                  'cosmic_orbit',
                  'lab_chamber',
                  'horizon_dawn',
                  'archive_hall',
                  'street_plaza',
                  'map_board',
                  'control_room',
                  'escape_border',
                  'cell_bunker',
                ],
              },
              framing: {
                type: 'string',
                enum: ['single_center', 'two_shot', 'closeup_speaker', 'phone_insert'],
              },
              wallPosterTitle: { type: 'string' },
              wallPosterBigText: { type: 'string' },
              wallBoardLabels: { type: 'array', items: { type: 'string' } },
              visibleCharIds: { type: 'array', items: { type: 'string' } },
              speakerCharId: { type: 'string' },
              dialogue: { type: 'string' },
              emphasisWord: { type: 'string' },
              emotion: {
                type: 'string',
                enum: ['neutral', 'smug', 'shocked', 'angry', 'worried', 'happy', 'suspicious'],
              },
              listenerEmotion: {
                type: 'string',
                enum: ['neutral', 'smug', 'shocked', 'angry', 'worried', 'happy', 'suspicious'],
              },
              pose: {
                type: 'string',
                enum: ['idle', 'point', 'hold_phone', 'hold_folder', 'hold_card', 'stop_hand', 'shrug', 'arms_crossed'],
              },
              phoneAppTitle: { type: 'string' },
              phoneBigValue: { type: 'string' },
              phoneSubLine: { type: 'string' },
              phoneStatusText: { type: 'string' },
            },
            required: [
              'room',
              'framing',
              'wallPosterTitle',
              'wallPosterBigText',
              'visibleCharIds',
              'speakerCharId',
              'dialogue',
              'emphasisWord',
              'emotion',
              'listenerEmotion',
              'pose',
            ],
          },
        },
      },
      required: [
        'title',
        'conceptSummary',
        'suggestedCaption',
        'hashtags',
        'musicMood',
        'bpm',
        'palette',
        'characters',
        'shots',
      ],
    },
  },
  required: ['analysis', 'script'],
};

function defaultCast(): CartoonCharacter[] {
  return [
    {
      id: 'hero',
      name: 'Kemal Amca',
      archetype: 'elder_humble',
      voice: 'Charon',
      voiceStyle: 'Calm, understated older Turkish man who knows his worth',
      skinHex: '#F0CFA6',
      hairHex: '#CFC9BF',
      outfitHex: '#8C6239',
      accentHex: '#4A2F22',
      shirtHex: '#B5B8B1',
      hasMustache: true,
    },
    {
      id: 'clerk',
      name: 'Selin',
      archetype: 'clerk_woman',
      voice: 'Kore',
      voiceStyle: 'Sarcastic, fast-talking Turkish corporate employee',
      skinHex: '#F2C59B',
      hairHex: '#231814',
      outfitHex: '#1F3A52',
      accentHex: '#2E8B7A',
      shirtHex: '#F2EBDD',
    },
    {
      id: 'rival',
      name: 'Tarik Bey',
      archetype: 'exec_man',
      voice: 'Fenrir',
      voiceStyle: 'Arrogant, panicked Turkish executive losing control',
      skinHex: '#F3D2A8',
      hairHex: '#171311',
      outfitHex: '#264568',
      accentHex: '#D13B34',
      shirtHex: '#FAF7F0',
    },
  ];
}

function normalizeCartoonResult(
  raw: {
    analysis: VideoAnalysis;
    script: {
      title: string;
      conceptSummary: string;
      suggestedCaption: string;
      hashtags: string[];
      musicMood: string;
      bpm: number;
      palette: Partial<VideoPalette>;
      characters: CartoonCharacter[];
      shots: Array<Partial<CartoonShot>>;
    };
  },
  themePreset: VisualThemePreset,
): { analysis: VideoAnalysis; script: VideoScript } {
  const rawPal = raw.script.palette ?? {};
  const palette: VideoPalette = {
    wallMain: isValidHex(rawPal.wallMain) ? rawPal.wallMain : DEFAULT_CARTOON_PALETTE.wallMain,
    wallLower: isValidHex(rawPal.wallLower) ? rawPal.wallLower : DEFAULT_CARTOON_PALETTE.wallLower,
    posterBg: isValidHex(rawPal.posterBg) ? rawPal.posterBg : DEFAULT_CARTOON_PALETTE.posterBg,
    posterAccent: isValidHex(rawPal.posterAccent) ? rawPal.posterAccent : DEFAULT_CARTOON_PALETTE.posterAccent,
    ink: '#1B1510',
    captionFill: '#FFFFFF',
    captionHighlight: isValidHex(rawPal.captionHighlight) ? rawPal.captionHighlight : '#FFE14D',
    captionStroke: '#111111',
  };

  if (themePreset === 'deep-cobalt') {
    palette.wallMain = '#D4DCE8';
    palette.wallLower = '#1E3A5F';
    palette.posterAccent = '#2563EB';
  } else if (themePreset === 'emerald-night') {
    palette.wallMain = '#D7E2DA';
    palette.wallLower = '#1B4332';
    palette.posterAccent = '#059669';
  } else if (themePreset === 'crimson-cut') {
    palette.wallMain = '#E8D9D5';
    palette.wallLower = '#5A1F24';
    palette.posterAccent = '#DC2626';
  }

  const charsRaw = Array.isArray(raw.script.characters) && raw.script.characters.length >= 2
    ? raw.script.characters.slice(0, 4)
    : defaultCast();

  const characters: CartoonCharacter[] = charsRaw.map((c, idx) => ({
    id: String(c.id || `c${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, ''),
    name: String(c.name || `Karakter ${idx + 1}`).slice(0, 28),
    archetype: VALID_ARCHETYPES.includes(c.archetype) ? c.archetype : idx === 0 ? 'elder_humble' : idx === 1 ? 'clerk_woman' : 'exec_man',
    voice: VALID_VOICES.includes(c.voice) ? c.voice : idx === 0 ? 'Charon' : idx === 1 ? 'Kore' : 'Fenrir',
    voiceStyle: String(c.voiceStyle || 'Natural Turkish cartoon character').slice(0, 140),
    skinHex: isValidHex(c.skinHex) ? c.skinHex : '#F0CFA6',
    hairHex: isValidHex(c.hairHex) ? c.hairHex : '#231B16',
    outfitHex: isValidHex(c.outfitHex) ? c.outfitHex : '#264568',
    accentHex: isValidHex(c.accentHex) ? c.accentHex : '#D94B43',
    shirtHex: isValidHex(c.shirtHex) ? c.shirtHex : '#F5F0E4',
    hasMustache: Boolean(c.hasMustache),
    hasGlasses: Boolean(c.hasGlasses),
    hasSunglassesOnHead: Boolean(c.hasSunglassesOnHead),
  }));

  const validIds = new Set(characters.map((c) => c.id));
  const fallbackId = characters[0].id;
  const secondId = characters[1]?.id ?? fallbackId;

  const shotsRaw = Array.isArray(raw.script.shots) && raw.script.shots.length >= 3
    ? raw.script.shots.slice(0, 60)
    : [];

  let cursor = 0;
  const shots: CartoonShot[] = shotsRaw.map((s, idx) => {
    const speaker = validIds.has(String(s.speakerCharId)) ? String(s.speakerCharId) : fallbackId;
    const vis = Array.isArray(s.visibleCharIds)
      ? s.visibleCharIds.filter((id) => validIds.has(String(id))).map(String)
      : [];
    if (!vis.includes(speaker)) vis.unshift(speaker);
    if (s.framing === 'two_shot' && vis.length < 2) {
      vis.push(speaker === fallbackId ? secondId : fallbackId);
    }

    const dialogue = String(s.dialogue || '').trim().slice(0, 120);
    const estDur = Math.max(2.2, Math.min(4.8, dialogue.split(/\s+/).length * 0.42 + 0.8));
    const startSec = Math.round(cursor * 100) / 100;
    const endSec = Math.round((cursor + estDur) * 100) / 100;
    cursor = endSec;

    return {
      id: `sh-${crypto.randomBytes(4).toString('hex')}`,
      order: idx + 1,
      room: VALID_ROOMS.includes(s.room as CartoonRoom) ? (s.room as CartoonRoom) : 'agency_wall',
      framing: VALID_FRAMINGS.includes(s.framing as ShotFraming) ? (s.framing as ShotFraming) : 'single_center',
      wallPosterTitle: String(s.wallPosterTitle || 'YENİ FIRSAT').slice(0, 36),
      wallPosterBigText: String(s.wallPosterBigText || '10 GB').slice(0, 24),
      wallBoardLabels: Array.isArray(s.wallBoardLabels) && s.wallBoardLabels.length > 0
        ? s.wallBoardLabels.slice(0, 6).map((x) => String(x).slice(0, 14))
        : ['FIRSAT', 'YENİ', 'ACİL', 'TEKLİF'],
      visibleCharIds: vis.slice(0, 2),
      speakerCharId: speaker,
      dialogue,
      emphasisWord: String(s.emphasisWord || '').slice(0, 28),
      emotion: VALID_EMOTIONS.includes(s.emotion as CharacterEmotion) ? (s.emotion as CharacterEmotion) : 'neutral',
      listenerEmotion: VALID_EMOTIONS.includes(s.listenerEmotion as CharacterEmotion) ? (s.listenerEmotion as CharacterEmotion) : 'shocked',
      pose: VALID_POSES.includes(s.pose as CharacterPose) ? (s.pose as CharacterPose) : 'idle',
      phoneAppTitle: s.phoneAppTitle ? String(s.phoneAppTitle).slice(0, 32) : undefined,
      phoneBigValue: s.phoneBigValue ? String(s.phoneBigValue).slice(0, 20) : undefined,
      phoneSubLine: s.phoneSubLine ? String(s.phoneSubLine).slice(0, 48) : undefined,
      phoneStatusText: s.phoneStatusText ? String(s.phoneStatusText).slice(0, 32) : undefined,
      startSec,
      endSec,
    };
  });

  const mood: MusicMood = VALID_MOODS.includes(raw.script.musicMood as MusicMood)
    ? (raw.script.musicMood as MusicMood)
    : 'suspense';

  return {
    analysis: raw.analysis,
    script: {
      styleKind: 'cartoon_2d',
      title: String(raw.script.title || 'Özgün 2D Çizgi Skeç').slice(0, 80),
      conceptSummary: String(raw.script.conceptSummary || '').slice(0, 360),
      suggestedCaption: String(raw.script.suggestedCaption || '').slice(0, 420),
      hashtags: Array.isArray(raw.script.hashtags)
        ? raw.script.hashtags.slice(0, 10).map((t) => (t.startsWith('#') ? t : `#${t}`))
        : [],
      musicMood: mood,
      bpm: Math.max(92, Math.min(138, Math.round(raw.script.bpm || 114))),
      palette,
      characters,
      shots,
      channelStyle: 'stickman',
    },
  };
}

function formatGeminiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return 'Gemini API anahtarı geçersiz veya yetkisiz. Settings > Secrets bölümünden kontrol edin.';
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return 'API kota sınırı aşıldı (429). Biraz bekleyip tekrar deneyin.';
  }
  return `Analiz sırasında hata oluştu: ${msg}`;
}

export async function analyzeReferenceVideoAndScript(params: {
  videoPath: string;
  mimeType: string;
  aspectRatio: AspectRatio;
  targetDurationSec: number;
  themePreset: VisualThemePreset;
  userBrief: string;
  onStatus?: (msg: string) => void;
}): Promise<{ analysis: VideoAnalysis; script: VideoScript }> {
  let uploadedName: string | undefined;

  try {
    params.onStatus?.('Referans video Gemini analiz servisine yükleniyor...');
    let file = await ai.files.upload({
      file: params.videoPath,
      config: { mimeType: params.mimeType || 'video/mp4' },
    });
    uploadedName = file.name;

    let polls = 0;
    while (file.state === 'PROCESSING') {
      polls++;
      if (polls > 30) {
        throw new Error('Video işleme süresi zaman aşımına uğradı.');
      }
      params.onStatus?.(`Referans video işleniyor (kontrol ${polls})...`);
      await new Promise((resolve) => setTimeout(resolve, 4000));
      file = await ai.files.get({ name: file.name ?? '' });
    }

    if (file.state === 'FAILED' || !file.uri) {
      throw new Error('Referans video Gemini tarafından işlenemedi.');
    }

    params.onStatus?.('Çizim dili, karakter kurgusu ve diyalog temposu çıkarılıyor...');

    const shotCount = computeShotCount(params.targetDurationSec);
    const systemInstruction = `Sen Türkiye'de viral olan 2D kesme/kukla çizgi animasyon skeçlerinin baş senaristi ve yönetmenisin.
Sana verilen referans videoyu dikkatle izle:
1. Çizim stilini (kalın siyah kontur, sıcak bej/yeşil iç mekanlar, arka duvar panoları, karakter oranları, yüz ifadeleri, telefon ekranı kesmeleri ve beyaz/sarı siyah konturlu alt yazılar) analiz et.
2. Referans videonun KONUSUNU ASLA KOPYALAMA! (Örn. emlak/5 TL/banka ise kesinlikle bambaşka bir evren ve konu yaz: örn. su kıtlığı, uyku/saat borsası, internet megabayt ekonomisi, sessizlik dakikasının satıldığı şehir, oksijen kotası, pil yüzdesinin para olduğu dünya, vb.)
3. Referans videonun BİREBİR AYNI hikaye anlatım mantığında, ${shotCount} adet hızlı kesmeli (her biri 1 kısa vurucu diyalog cümlesi, 3-8 kelime) TÜRKÇE 2D ÇİZGİ FİLM SENARYOSU yaz!
4. Karakter kadrosu (3 veya 4 karakter):
   - Küçümsenen ama elinde gizli koz olan sade kahraman ("elder_humble" veya "young_hero", voice: "Charon" veya "Puck")
   - Alaycı/şaşkın çalışan ("clerk_woman", voice: "Kore")
   - Kibirli, teklif yükselten ve ter döken rakip ("exec_man" veya "rich_heir", voice: "Fenrir" veya "Puck")
   - Finalde karanlık ofisten emir veren gizemli patron ("boss_shadow", voice: "Fenrir")
5. Sahne çeşitliliği:
   - "agency_wall": dev afiş ve fiyat panosu önünde (wallPosterBigText kısa olmalı, örn: "20 DK", "1 LİTRE", "%5 PİL")
   - "office_desk": çalışma masası arkasında tepki
   - "bank_counter": yeşil gişe ve dijital ekran önünde
   - "phone_insert": tam ekran telefon uygulaması doğrulama/transfer kesmesi (phoneAppTitle, phoneBigValue, phoneSubLine, phoneStatusText doldur!) — EN AZ 1 TANE ekle!
   - "boss_office": son sahnede karanlık ofisten gizemli cliffhanger kapanışı!
6. Her dialogue çok doğal, konuşma dilinde, komik/gerilimli ve KISA (3-8 kelime) olsun ki seslendirme ve dudak senkronu şahane dursun.
7. Her sahnede "emphasisWord" mutlaka o cümledeki en vurucu TEK KELİME olsun (tek kelimelik yüksek kontrastlı altın/sarı alt yazı vurgusu için).
8. Tüm çıktı kusursuz Türkçe olmalıdır. Renklerde sıcak bej/zümrüt/kırmızı kurumsal sinematik paleti koru.${getStyleGuidePromptBlock()}`;

    const userPrompt = `Hedef format: ${params.aspectRatio}
Hedef süre: yaklaşık ${params.targetDurationSec} saniye (${shotCount} hızlı sahne/replik)
Kullanıcı konusu / yönlendirme: ${params.userBrief.trim() || 'Referans videonun konusundan TAMAMEN FARKLI, Türkiye’de çok izlenecek absürt ekonomi / tersine dönüş temalı yepyeni bir hikaye uydur!'}

Referans videonun çizim ve kurgu DNA'sını analiz et ve birebir aynı animasyon diliyle tamamen özgün ${shotCount} sahnelik seslendirmeli 2D çizgi film senaryosunu JSON olarak üret.`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: [
        {
          type: 'video',
          uri: file.uri,
          mime_type: file.mimeType || params.mimeType || 'video/mp4',
        },
        {
          type: 'text',
          text: userPrompt,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: RESPONSE_SCHEMA,
      },
      store: false,
    });

    const jsonText = interaction.output_text?.trim();
    if (!jsonText) throw new Error('Model boş yanıt döndürdü.');
    const parsed = JSON.parse(jsonText);
    return normalizeCartoonResult(parsed, params.themePreset);
  } catch (err) {
    throw new Error(formatGeminiError(err));
  } finally {
    if (uploadedName) {
      ai.files.delete({ name: uploadedName }).catch(() => undefined);
    }
  }
}

export async function generatePromptOnlyViralScript(params: {
  aspectRatio: AspectRatio;
  targetDurationSec: number;
  themePreset: VisualThemePreset;
  userBrief: string;
  onStatus?: (msg: string) => void;
}): Promise<{ analysis: VideoAnalysis; script: VideoScript }> {
  try {
    params.onStatus?.('Özgün 2D çizgi film karakterleri ve diyalogları yazılıyor...');
    const shotCount = computeShotCount(params.targetDurationSec);

    const systemInstruction = `Sen Türkiye'de viral olan 2D kesme/kukla çizgi animasyon skeçlerinin senaristisin.
Kalın siyah konturlu 2D kukla karakterlerin sıcak iç mekanlarda (ofis, afişli dükkan, gişe, karanlık patron odası) karşılıklı konuştuğu, aralara tam ekran telefon ekranı ("phone_insert") kesmelerinin girdiği, bol ters köşeli ${shotCount} sahnelik kısa Türkçe çizgi film senaryosu yaz.
Her dialogue 3-8 kelimelik doğal konuşma cümlesi olsun; "emphasisWord" o cümledeki tek vurucu kelime olsun (tek kelimelik alt yazı vurgusu için). Tüm çıktı Türkçe ve JSON olmalıdır.${getStyleGuidePromptBlock()}`;

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: `Konu: ${params.userBrief.trim()}
Format: ${params.aspectRatio}
Sahne sayısı: ${shotCount}
3-4 karakterli, diyaloglu, en az 1 telefon ekranı kesmeli ve sonu gizemli cliffhanger olan 2D çizgi animasyon senaryosunu üret.`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: RESPONSE_SCHEMA,
      },
      store: false,
    });

    const jsonText = interaction.output_text?.trim();
    if (!jsonText) throw new Error('Model boş yanıt döndürdü.');
    const parsed = JSON.parse(jsonText);
    return normalizeCartoonResult(parsed, params.themePreset);
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export function getPresetPalette(preset: Exclude<VisualThemePreset, 'auto'>): VideoPalette {
  const base = { ...DEFAULT_CARTOON_PALETTE };
  if (preset === 'deep-cobalt') {
    base.wallMain = '#D4DCE8';
    base.wallLower = '#1E3A5F';
    base.posterAccent = '#2563EB';
  } else if (preset === 'emerald-night') {
    base.wallMain = '#D7E2DA';
    base.wallLower = '#1B4332';
    base.posterAccent = '#059669';
  } else if (preset === 'crimson-cut') {
    base.wallMain = '#E8D9D5';
    base.wallLower = '#5A1F24';
    base.posterAccent = '#DC2626';
  }
  return base;
}

export function computeShotCount(targetDurationSec: number): number {
  const clamped = Math.max(15, Math.min(210, targetDurationSec));
  // Each spoken Turkish cartoon line + beat averages ~4.1 seconds
  return Math.max(6, Math.min(48, Math.round(clamped / 4.1)));
}

const SERIES_BIBLE_SCHEMA = {
  type: 'object',
  properties: {
    analysis: RESPONSE_SCHEMA.properties.analysis,
    seriesTitle: { type: 'string' },
    conceptSummary: { type: 'string' },
    musicMood: {
      type: 'string',
      enum: ['energetic', 'suspense', 'cinematic', 'upbeat', 'minimal'],
    },
    bpm: { type: 'number' },
    palette: RESPONSE_SCHEMA.properties.script.properties.palette,
    characters: RESPONSE_SCHEMA.properties.script.properties.characters,
    episodes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          episodeNumber: { type: 'number' },
          title: { type: 'string' },
          summary: { type: 'string' },
          cliffhanger: { type: 'string' },
          locationFocus: {
            type: 'string',
            enum: [
              'agency_wall',
              'office_desk',
              'bank_counter',
              'boss_office',
              'training_void',
              'cosmic_orbit',
              'lab_chamber',
              'horizon_dawn',
              'archive_hall',
              'street_plaza',
              'map_board',
              'control_room',
              'escape_border',
              'cell_bunker',
            ],
          },
        },
        required: ['episodeNumber', 'title', 'summary', 'cliffhanger', 'locationFocus'],
      },
    },
  },
  required: [
    'analysis',
    'seriesTitle',
    'conceptSummary',
    'musicMood',
    'bpm',
    'palette',
    'characters',
    'episodes',
  ],
};

const EPISODE_ACT_SCHEMA = {
  type: 'object',
  properties: {
    suggestedCaption: { type: 'string' },
    hashtags: { type: 'array', items: { type: 'string' } },
    shots: RESPONSE_SCHEMA.properties.script.properties.shots,
  },
  required: ['shots'],
};

function normalizePalette(
  rawPal: Partial<VideoPalette> | undefined,
  themePreset: VisualThemePreset,
): VideoPalette {
  const palette: VideoPalette = {
    wallMain: isValidHex(rawPal?.wallMain) ? rawPal!.wallMain : DEFAULT_CARTOON_PALETTE.wallMain,
    wallLower: isValidHex(rawPal?.wallLower) ? rawPal!.wallLower : DEFAULT_CARTOON_PALETTE.wallLower,
    posterBg: isValidHex(rawPal?.posterBg) ? rawPal!.posterBg : DEFAULT_CARTOON_PALETTE.posterBg,
    posterAccent: isValidHex(rawPal?.posterAccent) ? rawPal!.posterAccent : DEFAULT_CARTOON_PALETTE.posterAccent,
    ink: '#1B1510',
    captionFill: '#FFFFFF',
    captionHighlight: isValidHex(rawPal?.captionHighlight) ? rawPal!.captionHighlight : '#FFE14D',
    captionStroke: '#111111',
  };
  if (themePreset === 'deep-cobalt') {
    palette.wallMain = '#D4DCE8';
    palette.wallLower = '#1E3A5F';
    palette.posterAccent = '#2563EB';
  } else if (themePreset === 'emerald-night') {
    palette.wallMain = '#D7E2DA';
    palette.wallLower = '#1B4332';
    palette.posterAccent = '#059669';
  } else if (themePreset === 'crimson-cut') {
    palette.wallMain = '#E8D9D5';
    palette.wallLower = '#5A1F24';
    palette.posterAccent = '#DC2626';
  }
  return palette;
}

function normalizeCharacters(rawChars: unknown): CartoonCharacter[] {
  const arr = Array.isArray(rawChars) && rawChars.length >= 2 ? rawChars.slice(0, 4) : defaultCast();
  return arr.map((c: any, idx: number) => ({
    id: String(c?.id || `c${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, ''),
    name: String(c?.name || `Karakter ${idx + 1}`).slice(0, 28),
    archetype: VALID_ARCHETYPES.includes(c?.archetype)
      ? c.archetype
      : idx === 0
        ? 'elder_humble'
        : idx === 1
          ? 'clerk_woman'
          : idx === 2
            ? 'exec_man'
            : 'boss_shadow',
    voice: VALID_VOICES.includes(c?.voice)
      ? c.voice
      : idx === 0
        ? 'Charon'
        : idx === 1
          ? 'Kore'
          : 'Fenrir',
    voiceStyle: String(c?.voiceStyle || 'Natural Turkish cartoon character').slice(0, 140),
    skinHex: isValidHex(c?.skinHex) ? c.skinHex : '#F0CFA6',
    hairHex: isValidHex(c?.hairHex) ? c.hairHex : '#231B16',
    outfitHex: isValidHex(c?.outfitHex) ? c.outfitHex : '#264568',
    accentHex: isValidHex(c?.accentHex) ? c.accentHex : '#D94B43',
    shirtHex: isValidHex(c?.shirtHex) ? c.shirtHex : '#F5F0E4',
    hasMustache: Boolean(c?.hasMustache),
    hasGlasses: Boolean(c?.hasGlasses),
    hasSunglassesOnHead: Boolean(c?.hasSunglassesOnHead),
  }));
}

function normalizeShotList(
  rawShots: Array<Partial<CartoonShot>>,
  characters: CartoonCharacter[],
  startOrder = 1,
  startCursorSec = 0,
): CartoonShot[] {
  const validIds = new Set(characters.map((c) => c.id));
  const fallbackId = characters[0].id;
  const secondId = characters[1]?.id ?? fallbackId;

  let cursor = startCursorSec;
  return rawShots.map((s, idx) => {
    const speaker = validIds.has(String(s.speakerCharId)) ? String(s.speakerCharId) : fallbackId;
    const vis = Array.isArray(s.visibleCharIds)
      ? s.visibleCharIds.filter((id) => validIds.has(String(id))).map(String)
      : [];
    if (!vis.includes(speaker)) vis.unshift(speaker);
    if (s.framing === 'two_shot' && vis.length < 2) {
      vis.push(speaker === fallbackId ? secondId : fallbackId);
    }

    const dialogue = String(s.dialogue || '').trim().slice(0, 140);
    const estDur = Math.max(2.3, Math.min(5.2, dialogue.split(/\s+/).length * 0.44 + 0.9));
    const startSec = Math.round(cursor * 100) / 100;
    const endSec = Math.round((cursor + estDur) * 100) / 100;
    cursor = endSec;

    return {
      id: `sh-${crypto.randomBytes(4).toString('hex')}`,
      order: startOrder + idx,
      room: VALID_ROOMS.includes(s.room as CartoonRoom) ? (s.room as CartoonRoom) : 'agency_wall',
      framing: VALID_FRAMINGS.includes(s.framing as ShotFraming)
        ? (s.framing as ShotFraming)
        : 'single_center',
      wallPosterTitle: String(s.wallPosterTitle || 'YENİ FIRSAT').slice(0, 36),
      wallPosterBigText: String(s.wallPosterBigText || '10 GB').slice(0, 24),
      wallBoardLabels:
        Array.isArray(s.wallBoardLabels) && s.wallBoardLabels.length > 0
          ? s.wallBoardLabels.slice(0, 6).map((x) => String(x).slice(0, 14))
          : ['FIRSAT', 'YENİ', 'ACİL', 'TEKLİF'],
      visibleCharIds: vis.slice(0, 2),
      speakerCharId: speaker,
      dialogue,
      emphasisWord: String(s.emphasisWord || '').slice(0, 28),
      emotion: VALID_EMOTIONS.includes(s.emotion as CharacterEmotion)
        ? (s.emotion as CharacterEmotion)
        : 'neutral',
      listenerEmotion: VALID_EMOTIONS.includes(s.listenerEmotion as CharacterEmotion)
        ? (s.listenerEmotion as CharacterEmotion)
        : 'shocked',
      pose: VALID_POSES.includes(s.pose as CharacterPose) ? (s.pose as CharacterPose) : 'idle',
      phoneAppTitle: s.phoneAppTitle ? String(s.phoneAppTitle).slice(0, 32) : undefined,
      phoneBigValue: s.phoneBigValue ? String(s.phoneBigValue).slice(0, 20) : undefined,
      phoneSubLine: s.phoneSubLine ? String(s.phoneSubLine).slice(0, 48) : undefined,
      phoneStatusText: s.phoneStatusText ? String(s.phoneStatusText).slice(0, 32) : undefined,
      startSec,
      endSec,
    };
  });
}

export async function generateSeriesBible(params: {
  seriesId: string;
  aspectRatio: AspectRatio;
  targetEpisodeDurationSec: number;
  totalEpisodes: number;
  themePreset: VisualThemePreset;
  userBrief: string;
  seriesTitleHint?: string;
  videoPath?: string;
  mimeType?: string;
  onStatus?: (msg: string) => void;
}): Promise<SeriesBible> {
  let uploadedName: string | undefined;
  try {
    let inputBlocks: any[] = [];
    if (params.videoPath) {
      params.onStatus?.('Referans video dizi stili için Gemini servisine yükleniyor...');
      let file = await ai.files.upload({
        file: params.videoPath,
        config: { mimeType: params.mimeType || 'video/mp4' },
      });
      uploadedName = file.name;
      let polls = 0;
      while (file.state === 'PROCESSING') {
        polls++;
        if (polls > 30) throw new Error('Video işleme süresi zaman aşımına uğradı.');
        params.onStatus?.(`Referans video işleniyor (kontrol ${polls})...`);
        await new Promise((resolve) => setTimeout(resolve, 4000));
        file = await ai.files.get({ name: file.name ?? '' });
      }
      if (file.state === 'FAILED' || !file.uri) {
        throw new Error('Referans video Gemini tarafından işlenemedi.');
      }
      inputBlocks.push({
        type: 'video',
        uri: file.uri,
        mime_type: file.mimeType || params.mimeType || 'video/mp4',
      });
    }

    params.onStatus?.(
      `${params.totalEpisodes} bölümlük dizi evreni, karakter kadrosu ve sezon özeti planlanıyor...`,
    );

    const minsLabel = (params.targetEpisodeDurationSec / 60).toFixed(1).replace('.0', '');
    const systemInstruction = `Sen Türkiye'de viral olan 2D kesme/kukla çizgi animasyon mini dizilerinin baş senaristisin.
${params.videoPath ? "Referans videonun ÇİZİM STİLİNİ (kalın siyah kontur, sıcak bej/zümrüt iç mekanlar, arka duvar panoları, karakter oranları, telefon ekranı kesmeleri ve beyaz/sarı alt yazılar) birebir analiz et ama KONUSUNU ASLA KOPYALAMA." : 'Kalın siyah konturlu, sıcak bej/zümrüt iç mekanlı, arka duvar afişli, telefon ekranı kesmeli ve yüksek tansiyonlu 2D kukla animasyon diliyle tasarla.'}
Görev: Her bölümü ortalama ${minsLabel} dakika sürecek, birbirine bağlı **${params.totalEpisodes} bölümlük** sürükleyici bir Türkçe mini dizi sezon planı ("Series Bible") oluştur.
Kurallar:
1. Sabit 4 karakter oluştur (tüm bölümlerde aynı id, isim, ses, kıyafet ve renklerle dönsünler):
   - Küçümsenen ama büyük sırrı/gücü olan kahraman ("elder_humble" veya "young_hero", voice: "Charon" veya "Puck")
   - Alaycı/meraklı gişe/ofis çalışanı ("clerk_woman", voice: "Kore")
   - Kibirli rakip yönetici ("exec_man" veya "rich_heir", voice: "Fenrir" veya "Puck")
   - Gölgede duran üst patron / gizemli düşman ("boss_shadow", voice: "Fenrir")
2. Her bölüm bir öncekinin bıraktığı cliffhanger'dan devam etsin ve yeni bir ters köşeyle bitsin. 1. bölüm güçlü evren tanıtımı + ilk şok olsun, ${params.totalEpisodes}. bölüm büyük sezon finali olsun.
3. Tüm metinler doğal, sürükleyici ve kusursuz Türkçe olsun.${getStyleGuidePromptBlock()}`;

    const promptText = `Dizi adı önerisi: ${params.seriesTitleHint || 'Sen yaratıcı ve akılda kalıcı bir ad ver'}
Bölüm sayısı: ${params.totalEpisodes}
Bölüm başına hedef süre: ${params.targetEpisodeDurationSec} saniye (~${minsLabel} dk)
Format: ${params.aspectRatio}
Kullanıcı yönlendirmesi: ${params.userBrief.trim() || 'Referans videonun konusundan TAMAMEN FARKLI, absürt ekonomi / güç dengesi tersine dönüşü temalı sürükleyici bir kısa dizi tasarla.'}`;

    inputBlocks.push({ type: 'text', text: promptText });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: systemInstruction,
      input: inputBlocks,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: SERIES_BIBLE_SCHEMA,
      },
      store: false,
    });

    const jsonText = interaction.output_text?.trim();
    if (!jsonText) throw new Error('Model dizi planı için boş yanıt döndürdü.');
    const parsed = JSON.parse(jsonText);

    const characters = normalizeCharacters(parsed.characters);
    const palette = normalizePalette(parsed.palette, params.themePreset);
    const mood: MusicMood = VALID_MOODS.includes(parsed.musicMood as MusicMood)
      ? (parsed.musicMood as MusicMood)
      : 'suspense';

    const rawEps = Array.isArray(parsed.episodes) ? parsed.episodes : [];
    const episodes: SeriesEpisodeOutline[] = [];
    for (let i = 0; i < params.totalEpisodes; i++) {
      const e = rawEps[i] ?? {};
      episodes.push({
        episodeNumber: i + 1,
        title: String(e.title || `Bölüm ${i + 1}`).slice(0, 72),
        summary: String(e.summary || `${i + 1}. bölümde gerilim tırmanıyor.`).slice(0, 320),
        cliffhanger: String(e.cliffhanger || 'Gizemli bir telefon bütün dengeleri değiştirir.').slice(0, 220),
        locationFocus: VALID_ROOMS.includes(e.locationFocus as CartoonRoom)
          ? (e.locationFocus as CartoonRoom)
          : (['agency_wall', 'office_desk', 'bank_counter', 'street_plaza', 'boss_office'][i % 5] as CartoonRoom),
      });
    }

    return {
      seriesId: params.seriesId,
      seriesTitle: String(parsed.seriesTitle || params.seriesTitleHint || 'Yeni Çizgi Dizi').slice(0, 72),
      conceptSummary: String(parsed.conceptSummary || '').slice(0, 420),
      totalEpisodes: params.totalEpisodes,
      targetEpisodeDurationSec: params.targetEpisodeDurationSec,
      aspectRatio: params.aspectRatio,
      musicMood: mood,
      bpm: Math.max(92, Math.min(138, Math.round(parsed.bpm || 114))),
      palette,
      characters,
      analysis: parsed.analysis as VideoAnalysis,
      episodes,
      channelStyle: 'stickman',
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  } finally {
    if (uploadedName) {
      ai.files.delete({ name: uploadedName }).catch(() => undefined);
    }
  }
}

export async function generateEpisodeScript(params: {
  bible: SeriesBible;
  episode: SeriesEpisodeOutline;
  prevEpisode?: SeriesEpisodeOutline;
  nextEpisode?: SeriesEpisodeOutline;
  onStatus?: (msg: string) => void;
}): Promise<VideoScript> {
  try {
    const totalShots = computeShotCount(params.bible.targetEpisodeDurationSec);
    // Split long episodes (> 24 shots, ~2-3.5 min) into two cohesive acts so JSON is always rich and complete
    const actCount = totalShots > 24 ? 2 : 1;
    const actTargets =
      actCount === 2
        ? [Math.ceil(totalShots / 2), totalShots - Math.ceil(totalShots / 2)]
        : [totalShots];

    const charSummary = params.bible.characters
      .map((c) => `- id="${c.id}" | ${c.name} (${c.archetype}, ses: ${c.voice})`)
      .join('\n');

    let allShots: CartoonShot[] = [];
    let suggestedCaption = '';
    let hashtags: string[] = [];

    for (let actIdx = 0; actIdx < actTargets.length; actIdx++) {
      const targetForAct = actTargets[actIdx];
      const isAct1 = actIdx === 0;
      const isFinalAct = actIdx === actTargets.length - 1;
      params.onStatus?.(
        `Bölüm ${params.episode.episodeNumber}/${params.bible.totalEpisodes} senaryosu yazılıyor (${
          actCount === 2 ? `Perde ${actIdx + 1}/2 · ` : ''
        }${targetForAct} replik)...`,
      );

      const lastFewLines = allShots
        .slice(-4)
        .map((s) => `${s.speakerCharId}: "${s.dialogue}"`)
        .join('\n');

      const systemInstruction = `Sen Türkiye'de viral olan 2D kesme/kukla çizgi animasyon dizisinin senaristisin.
SADECE verilen karakter ID'lerini kullan:
${charSummary}

Kurallar:
- TAM OLARAK ${targetForAct} adet hızlı kesmeli sahne/replik ("shots") üret!
- Her "dialogue" doğal, konuşma dilinde, komik/gerilimli, 5-12 kelimelik canlı Türkçe replik olsun (ortalama 3.5-4.5 saniye sürmeli ki bölüm toplamda ~${Math.round(params.bible.targetEpisodeDurationSec / 60)} dk civarı sürsün).
- Sahne mekanlarını ("map_board", "control_room", "escape_border", "cell_bunker", "agency_wall", "office_desk", "bank_counter", "street_plaza", "boss_office") sürekli değiştir; bolca "two_shot" (karşılıklı konuşma), "closeup_speaker" (tepki) ve her perdede en az 2 adet "phone_insert" (tam ekran kanıt/transfer/mesaj ekranı) kullan.
- "wallPosterTitle" ve "wallPosterBigText" o anki sahneye uygun kısa Türkçe tabela/ekran yazıları olsun.
- "emphasisWord" her replikte tek kelimelik altın/sarı alt yazı vurgusu için cümlenin en çarpıcı TEK kelimesi olsun.
- ${isAct1 ? 'Bu perde güçlü bir kanca (ilk 2 replikte merak şoku) ve tırmanan çatışma kurmalı.' : 'Bu perde önceki repliklerden DOĞRUDAN devam edip büyük ters köşe, yüzleşme ve finalde karanlık patron odası ("boss_office") cliffhangerı ile bitmeli!'}${getStyleGuidePromptBlock()}`;

      const inputText = `Dizi: ${params.bible.seriesTitle}
Evren: ${params.bible.conceptSummary}
Bölüm ${params.episode.episodeNumber}/${params.bible.totalEpisodes}: ${params.episode.title}
Bölüm özeti: ${params.episode.summary}
Ana mekan: ${params.episode.locationFocus}
Önceki bölümden hatırlatma: ${params.prevEpisode ? `${params.prevEpisode.title} — ${params.prevEpisode.cliffhanger}` : 'Bu 1. bölüm (dizinin başlangıcı).'}
${isFinalAct ? `Bölüm sonu cliffhanger hedefi: ${params.episode.cliffhanger}` : 'Perde sonu: Gerilimi yüksek tutarak 2. perdeye devret.'}
${params.nextEpisode ? `Sonraki bölüm ipucu: ${params.nextEpisode.title}` : 'Bu sezon finali!'}
${lastFewLines ? `\nÖnceki perdenin son replikleri:\n${lastFewLines}` : ''}

Lütfen ${targetForAct} sahnelik JSON çıktısını üret.`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: inputText,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: EPISODE_ACT_SCHEMA,
        },
        store: false,
      });

      const jsonText = interaction.output_text?.trim();
      if (!jsonText) throw new Error('Bölüm senaryosu için model boş yanıt döndürdü.');
      const parsed = JSON.parse(jsonText);
      const rawShots = Array.isArray(parsed.shots) ? parsed.shots : [];
      const prevEnd = allShots.length > 0 ? allShots[allShots.length - 1].endSec : 0;
      const normalized = normalizeShotList(
        rawShots.slice(0, 32),
        params.bible.characters,
        allShots.length + 1,
        prevEnd,
      );
      allShots = allShots.concat(normalized);
      if (parsed.suggestedCaption && !suggestedCaption) {
        suggestedCaption = String(parsed.suggestedCaption).slice(0, 420);
      }
      if (Array.isArray(parsed.hashtags) && parsed.hashtags.length > 0 && hashtags.length === 0) {
        hashtags = parsed.hashtags.slice(0, 10).map((t: string) => (t.startsWith('#') ? t : `#${t}`));
      }
    }

    return {
      styleKind: 'cartoon_2d',
      title: `Bölüm ${params.episode.episodeNumber}: ${params.episode.title}`.slice(0, 80),
      conceptSummary: params.episode.summary,
      suggestedCaption:
        suggestedCaption ||
        `${params.bible.seriesTitle} — Bölüm ${params.episode.episodeNumber}/${params.bible.totalEpisodes}. Sonraki bölüm için takipte kal!`,
      hashtags: hashtags.length > 0 ? hashtags : ['#kısadizi', '#animasyon', '#türkçe', '#bölüm' + params.episode.episodeNumber],
      musicMood: params.bible.musicMood,
      bpm: params.bible.bpm,
      palette: params.bible.palette,
      characters: params.bible.characters,
      shots: allShots,
      seriesTitle: params.bible.seriesTitle,
      episodeNumber: params.episode.episodeNumber,
      totalEpisodes: params.bible.totalEpisodes,
      cliffhanger: params.episode.cliffhanger,
      channelStyle: params.bible.channelStyle ?? 'stickman',
      contentFormat: params.bible.aspectRatio === '16:9' ? 'long' : 'short',
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export interface DailySlateItem {
  format: 'long' | 'short';
  aspectRatio: AspectRatio;
  durationSec: number;
  title: string;
  brief: string;
  linkedLongIndex?: number;
}

const DAILY_SLATE_SCHEMA = {
  type: 'object',
  properties: {
    longVideos: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          brief: { type: 'string' },
        },
        required: ['title', 'brief'],
      },
    },
    shortVideos: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          brief: { type: 'string' },
          linkedLongIndex: { type: 'number' },
        },
        required: ['title', 'brief'],
      },
    },
  },
  required: ['longVideos', 'shortVideos'],
};

/**
 * Generates a daily content slate modeled on @cubukadam.anlatiyor:
 * N long 16:9 storytelling videos (~3 min) + M punchy 9:16 Shorts (~52 sec).
 */
export async function generateDailyChannelSlate(params: {
  dateStr: string;
  longCount: number;
  longDurationSec: number;
  shortsCount: number;
  shortsDurationSec: number;
  nichePrompt: string;
  channelStyle: ChannelStyle;
  recentTitles: string[];
}): Promise<DailySlateItem[]> {
  const longCount = Math.max(1, Math.min(4, Math.round(params.longCount)));
  const shortsCount = Math.max(1, Math.min(15, Math.round(params.shortsCount)));

  const systemInstruction = `Sen @cubukadam.anlatiyor tarzında Türkiye'nin en sürükleyici minimalist Çubuk Adam (stickman) hikaye kanalının yayın yönetmenisin.
Kanal formülü: "Başına tuhaf olaylar gelen insanların hayatta kalma, zeka, kaçış, tarihî kurtuluş ve inanılmaz gerçek/kurgusal anları" ("Dünyanın En Zeki Adamı vs...", "Bir Gecede 40 Kişiyi Nasıl Kurtardı?").
Bugünün (${params.dateStr}) yayın paketini planla:
1. TAM OLARAK ${longCount} adet **Uzun Video** (16:9, ~${Math.round(params.longDurationSec / 60)} dk): Çok merak uyandıran başlık, güçlü açılış şoku, strateji/kaçış/hayatta kalma planı ve büyük ters köşe.
2. TAM OLARAK ${shortsCount} adet **Shorts Videosu** (9:16, ~${params.shortsDurationSec} sn): İlk yarısı ana uzun videoların en vurucu kanca/kesitlerini özetleyip izleyiciyi uzun videoya çeksin ("linkedLongIndex": 0 veya 1); diğer yarısı tek nefeslik tuhaf tarih/bilim/hayatta kalma hikayeleri olsun.
3. Daha önce üretilmiş şu başlıkları ASLA tekrarlama: ${params.recentTitles.slice(0, 20).join(' | ') || 'Henüz yok'}.
4. Tüm başlık ve açıklamalar sürükleyici, tıklanabilir ve doğal Türkçe olsun.${getStyleGuidePromptBlock()}`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: `Tarih: ${params.dateStr}
Uzun video sayısı: ${longCount} (16:9, ${params.longDurationSec} sn)
Shorts sayısı: ${shortsCount} (9:16, ${params.shortsDurationSec} sn)
Kanal odağı: ${params.nichePrompt}
Lütfen ${longCount} uzun ve ${shortsCount} Shorts videosu için özgün JSON yayın planını oluştur.`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: DAILY_SLATE_SCHEMA,
    },
    store: false,
  });

  const jsonText = interaction.output_text?.trim();
  if (!jsonText) throw new Error('Günlük yayın planı boş döndü.');
  const parsed = JSON.parse(jsonText) as {
    longVideos?: Array<{ title?: string; brief?: string }>;
    shortVideos?: Array<{ title?: string; brief?: string; linkedLongIndex?: number }>;
  };

  const items: DailySlateItem[] = [];
  const rawLongs = Array.isArray(parsed.longVideos) ? parsed.longVideos : [];
  const rawShorts = Array.isArray(parsed.shortVideos) ? parsed.shortVideos : [];

  for (let i = 0; i < longCount; i++) {
    const lv = rawLongs[i];
    items.push({
      format: 'long',
      aspectRatio: '16:9',
      durationSec: params.longDurationSec,
      title: String(lv?.title || `İnanılmaz Kurtuluş Planı #${i + 1}`).slice(0, 82),
      brief: String(
        lv?.brief ||
          `Çubuk Adam tarzında, yüksek gerilimli kaçış ve zeka dolu hayatta kalma hikayesi (${params.nichePrompt}).`,
      ).slice(0, 480),
    });
  }

  for (let i = 0; i < shortsCount; i++) {
    const sv = rawShorts[i];
    items.push({
      format: 'short',
      aspectRatio: '9:16',
      durationSec: params.shortsDurationSec,
      title: String(sv?.title || `60 Saniyede Tuhaf Olay #${i + 1}`).slice(0, 82),
      brief: String(
        sv?.brief ||
          `Çubuk Adam tarzında ilk 2 saniyede şok kancalı, tek nefeslik hayatta kalma ve zeka hikayesi.`,
      ).slice(0, 480),
      linkedLongIndex:
        typeof sv?.linkedLongIndex === 'number' && sv.linkedLongIndex >= 0 && sv.linkedLongIndex < longCount
          ? sv.linkedLongIndex
          : undefined,
    });
  }

  return items;
}

const MIKO_ROOMS: CartoonRoom[] = [
  'training_void',
  'cosmic_orbit',
  'lab_chamber',
  'horizon_dawn',
  'archive_hall',
  'map_board',
  'control_room',
  'escape_border',
  'cell_bunker',
];

const MIKO_PALETTE: VideoPalette = {
  wallMain: '#0D1322',
  wallLower: '#070A12',
  posterBg: '#101827',
  posterAccent: '#F59E0B',
  ink: '#05070C',
  captionFill: '#F8FAFC',
  captionHighlight: '#F59E0B',
  captionStroke: '#05070C',
};

function formatTimestampMmSs(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

/**
 * Grounds the video topic in real scientific, historical, or psychological facts
 * using Gemini Interactions API Google Search tool and extracts citation links.
 */
export async function researchTopicWithSearch(
  topic: string,
  onStatus?: (msg: string) => void,
): Promise<{ summary: string; sources: ResearchSource[] }> {
  onStatus?.('Konuyla ilgili gerçek bilimsel ve tarihî kaynaklar araştırılıyor...');
  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'Sen titiz bir belgesel araştırmacısısın. Verilen "Ya olsaydı?" / düşünce deneyi veya hikaye konusunu Google Arama ile araştır. Gerçek fizik, biyoloji, psikoloji, tıp veya tarih verilerini (sayılar, rekorlar, tarihler, bilimsel mekanizmalar) kısa ve yoğun madde işaretleri halinde Türkçe özetle.',
      input: `Araştırılacak video konusu: "${topic}".\nBu konuyu 10+ dakikalık @MikoIf tarzı hipnotik bir anlatıcı videosuna temel olacak şekilde gerçek veriler, çarpıcı sayılar ve bilimsel/tarihî gerçeklerle araştırıp Türkçe özetle.`,
      tools: [{ type: 'google_search' }],
      store: false,
    });

    const summary = (interaction.output_text ?? '').trim().slice(0, 3500);
    const sourcesByUrl = new Map<string, ResearchSource>();
    for (const step of interaction.steps ?? []) {
      if (step.type === 'model_output') {
        for (const block of step.content ?? []) {
          if (block.type === 'text') {
            for (const ann of block.annotations ?? []) {
              if (ann.type === 'url_citation' && ann.url && !sourcesByUrl.has(ann.url)) {
                sourcesByUrl.set(ann.url, {
                  url: ann.url,
                  title: String(ann.title || new URL(ann.url).hostname).slice(0, 90),
                });
              }
            }
          }
        }
      }
    }
    return {
      summary: summary || `Konu araştırması tamamlandı: ${topic}`,
      sources: Array.from(sourcesByUrl.values()).slice(0, 10),
    };
  } catch (err) {
    console.warn('[KareStüdyo] Google Search araştırması yedek moda geçti:', err);
    return {
      summary: `Konu üzerine kurgusal ve bilimsel çerçeve hazırlandı: ${topic}`,
      sources: [],
    };
  }
}

const MIKO_BLUEPRINT_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    conceptSummary: { type: 'string' },
    suggestedCaption: { type: 'string' },
    hashtags: { type: 'array', items: { type: 'string' } },
    musicMood: { type: 'string', enum: ['suspense', 'cinematic', 'minimal', 'energetic', 'upbeat'] },
    bpm: { type: 'number' },
    hookStrategy: { type: 'string' },
    viralFormula: { type: 'string' },
    targetAudience: { type: 'string' },
    visualStyle: { type: 'string' },
    accentHex: { type: 'string' },
    chapters: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          summary: { type: 'string' },
          milestoneLabel: { type: 'string' },
          room: { type: 'string', enum: MIKO_ROOMS },
        },
        required: ['title', 'summary', 'milestoneLabel', 'room'],
      },
    },
  },
  required: [
    'title',
    'conceptSummary',
    'suggestedCaption',
    'hashtags',
    'musicMood',
    'bpm',
    'hookStrategy',
    'viralFormula',
    'targetAudience',
    'visualStyle',
    'chapters',
  ],
};

const MIKO_CHAPTER_BATCH_SCHEMA = {
  type: 'object',
  properties: {
    chapters: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          chapterNumber: { type: 'number' },
          title: { type: 'string' },
          summary: { type: 'string' },
          shots: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                room: { type: 'string', enum: MIKO_ROOMS },
                framing: { type: 'string', enum: ['single_center', 'two_shot', 'closeup_speaker'] },
                emotion: {
                  type: 'string',
                  enum: ['neutral', 'smug', 'shocked', 'angry', 'worried', 'happy', 'suspicious'],
                },
                pose: {
                  type: 'string',
                  enum: ['idle', 'point', 'hold_phone', 'hold_folder', 'stop_hand', 'shrug', 'arms_crossed'],
                },
                milestoneLabel: { type: 'string' },
                wallPosterTitle: { type: 'string' },
                wallPosterBigText: { type: 'string' },
                narration: { type: 'string' },
                emphasisWord: { type: 'string' },
                visualDetailNote: { type: 'string' },
              },
              required: [
                'room',
                'framing',
                'emotion',
                'pose',
                'milestoneLabel',
                'wallPosterTitle',
                'wallPosterBigText',
                'narration',
              ],
            },
          },
        },
        required: ['chapterNumber', 'title', 'summary', 'shots'],
      },
    },
  },
  required: ['chapters'],
};

/**
 * Generates a complete, research-grounded @MikoIf narrator video script:
 * - Long videos (16:9): 10–15 minutes (12–16 chapters, ~1,500–2,200 Turkish words)
 * - Short videos (9:16): 2–3 minutes (4–6 chapters, ~280–420 Turkish words)
 * Formatted specifically for the user to record & upload their own narrator voiceover.
 */
export async function generateMikoNarratorScript(params: {
  topic: string;
  aspectRatio: AspectRatio;
  targetDurationSec: number;
  channelStyle?: ChannelStyle;
  onStatus?: (msg: string) => void;
}): Promise<{ analysis: VideoAnalysis; script: VideoScript }> {
  const isLong = params.targetDurationSec >= 300;
  const targetMin = Math.max(2, Math.round(params.targetDurationSec / 60));
  const chapterCount = isLong
    ? Math.max(10, Math.min(16, Math.round(targetMin)))
    : Math.max(4, Math.min(6, Math.round(targetMin * 2)));
  const shotsPerChapter = isLong ? 3 : 2;
  const targetWordsPerShot = isLong ? 40 : 30;
  const channelStyle: ChannelStyle = params.channelStyle ?? 'miko';

  // Step 1: Real web research via Google Search grounding
  const research = await researchTopicWithSearch(params.topic, params.onStatus);

  // Step 2: Chaptered Blueprint
  params.onStatus?.(
    `${targetMin} dakikalık @MikoIf tarzı ${chapterCount} bölümlü hikaye planı çıkarılıyor...`,
  );

  const blueprintRes = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: `Sen @MikoIf ("What If You Wore 1,000-Pound Weights for 10 Years?" tarzında) kanalının baş senaristisin.
Her video aynı minimalist, karanlık-atmosferik, yüksek kontrastlı siluet çizim dilinde anlatılır ama konusu tamamen bağımsız ve bilimsel/tarihî araştırmaya dayalıdır.
Lütfen TAM OLARAK ${chapterCount} bölümlük hipnotik, adım adım tırmanan, yavaş tempolu bir **anlatıcı (narrator)** video planı oluştur.
Bölüm isimleri kısa ve çarpıcı olsun (ör: "Dört Yüz Kilo Çelik", "Üç Hafta Önce", "İlk Çatlak", "Gece Yarısından Sonra", "Onuncu Yıl").
Her bölümün milestoneLabel alanı kısa bir sayaç/zaman/ölçek etiketi olsun (ör: "0:00", "GÜN 01", "YIL 03", "400 KG", "100x G").
Mekanları çeşitlendir: ${MIKO_ROOMS.join(', ')}.
Tüm metinler akıcı ve edebi Türkçe olsun.`,
    input: `Konu: ${params.topic}
Hedef süre: ${targetMin} dakika (${params.targetDurationSec} saniye, format: ${params.aspectRatio})
Bölüm sayısı: ${chapterCount}

Araştırma Bulguları:
${research.summary}`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: MIKO_BLUEPRINT_SCHEMA,
    },
    store: false,
  });

  const bpText = blueprintRes.output_text?.trim();
  if (!bpText) throw new Error('Anlatıcı bölüm planı oluşturulamadı.');
  const bp = JSON.parse(bpText) as {
    title?: string;
    conceptSummary?: string;
    suggestedCaption?: string;
    hashtags?: string[];
    musicMood?: string;
    bpm?: number;
    hookStrategy?: string;
    viralFormula?: string;
    targetAudience?: string;
    visualStyle?: string;
    accentHex?: string;
    chapters?: Array<{
      title?: string;
      summary?: string;
      milestoneLabel?: string;
      room?: CartoonRoom;
    }>;
  };

  const accentHex = isValidHex(bp.accentHex) ? bp.accentHex : '#F59E0B';
  const plannedChapters = (bp.chapters ?? []).slice(0, chapterCount);
  while (plannedChapters.length < chapterCount) {
    const n = plannedChapters.length + 1;
    plannedChapters.push({
      title: `Aşama ${n}`,
      summary: `${params.topic} hikayesinin ${n}. aşaması.`,
      milestoneLabel: isLong ? `BÖLÜM ${String(n).padStart(2, '0')}` : `ADIM ${n}`,
      room: MIKO_ROOMS[(n - 1) % MIKO_ROOMS.length],
    });
  }

  // Consistent signature protagonist & foil characters across the whole video
  const characters: CartoonCharacter[] = [
    {
      id: 'hero',
      name: 'Denek',
      archetype: 'young_hero',
      voice: 'Charon',
      voiceStyle: 'calm deep documentary narrator',
      skinHex: '#0E131E',
      hairHex: '#070A10',
      outfitHex: '#0E131E',
      accentHex,
      shirtHex: '#182234',
    },
    {
      id: 'mentor',
      name: 'Gözlemci',
      archetype: 'elder_humble',
      voice: 'Fenrir',
      voiceStyle: 'calm measured mentor',
      skinHex: '#0E131E',
      hairHex: '#1E293B',
      outfitHex: '#0A0F1A',
      accentHex: '#38BDF8',
      shirtHex: '#162032',
    },
    {
      id: 'shadow',
      name: 'Bilinmeyen',
      archetype: 'boss_shadow',
      voice: 'Charon',
      voiceStyle: 'quiet mysterious presence',
      skinHex: '#070A10',
      hairHex: '#05070C',
      outfitHex: '#070A10',
      accentHex: '#EF4444',
      shirtHex: '#111827',
    },
  ];

  // Step 3: Write chapters in batches of 3 so 10+ min scripts stay richly detailed & never truncate
  const allChapters: NarratorChapter[] = [];
  const allShots: CartoonShot[] = [];
  let cursorSec = 0;
  const estSecPerChapter = params.targetDurationSec / Math.max(1, plannedChapters.length);
  const batchSize = 3;

  for (let b = 0; b < plannedChapters.length; b += batchSize) {
    const slice = plannedChapters.slice(b, b + batchSize);
    const firstNum = b + 1;
    const lastNum = b + slice.length;
    params.onStatus?.(
      `Anlatıcı senaryosu yazılıyor: Bölüm ${firstNum}–${lastNum} / ${plannedChapters.length}...`,
    );

    const prevTitle = b > 0 ? plannedChapters[b - 1].title : 'Açılış';
    const batchRes = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `Sen @MikoIf tarzında sürükleyici, hipnotik, seslendirmeye hazır Türkçe belgesel/hikaye **anlatıcı (narrator)** metinleri yazan usta bir yazarsın.
Kurallar:
- Yalnızca **tek bir anlatıcının** (belgesel sesi gibi) okuyacağı doğal, akıcı, merak uyandıran ve duygusal ağırlığı olan **Türkçe anlatıcı paragrafları** yaz. Karakter diyalogu ("Ali: merhaba") KULLANMA; doğrudan olayı anlat ("İlk sabah uyandığında, omuzlarında bir arabanın ağırlığını taşıyordu...").
- Gerçek araştırma bulgularındaki sayıları, bilimsel etkileri veya tarihî gerçekleri hikayenin içine organik biçimde yedir.
- Her bölümde TAM OLARAK ${shotsPerChapter} sahne ("shots") üret.
- Her sahnenin "narration" alanı ortalama **${targetWordsPerShot}–${targetWordsPerShot + 18} kelime** uzunluğunda, sesli okumaya mükemmel uygun, ritmik ve detaylı Türkçe cümleler olsun.
- "milestoneLabel": sol üstte görünecek kısa sayaç ("GÜN 01", "1000 KG", "YIL 04", "34.000 FT" vb.).
- "wallPosterTitle": sahnedeki arka plan ekranının kısa üst başlığı (2-3 kelime).
- "wallPosterBigText": sahnedeki büyük vurgulu metrik/rakam (ör: "100x G", "400 KG", "YIL 10", "3.4 KM").
- "visualDetailNote": o sahnede neyin çizildiğini anlatan 1 cümlelik görsel yönetmen notu.
- Mekanları çeşitlendir: ${MIKO_ROOMS.join(', ')}.`,
      input: `Video Başlığı: ${bp.title || params.topic}
Önceki bölüm: ${prevTitle}

Araştırma Verileri:
${research.summary.slice(0, 2000)}

Yazılacak Bölümler:
${slice
  .map(
    (c, i) =>
      `Bölüm ${firstNum + i}: "${c.title}" | Sayaç: ${c.milestoneLabel} | Önerilen Mekan: ${c.room} | Özet: ${c.summary}`,
  )
  .join('\n')}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: MIKO_CHAPTER_BATCH_SCHEMA,
      },
      store: false,
    });

    const batchText = batchRes.output_text?.trim();
    const parsedBatch = batchText
      ? (JSON.parse(batchText) as {
          chapters?: Array<{
            chapterNumber?: number;
            title?: string;
            summary?: string;
            shots?: Array<{
              room?: CartoonRoom;
              framing?: ShotFraming;
              emotion?: CharacterEmotion;
              pose?: CharacterPose;
              milestoneLabel?: string;
              wallPosterTitle?: string;
              wallPosterBigText?: string;
              narration?: string;
              emphasisWord?: string;
              visualDetailNote?: string;
            }>;
          }>;
        })
      : { chapters: [] };

    const writtenChapters = parsedBatch.chapters ?? [];
    for (let i = 0; i < slice.length; i++) {
      const chPlan = slice[i];
      const chWritten = writtenChapters[i];
      const chNum = firstNum + i;
      const chTitle = String(chWritten?.title || chPlan.title || `Bölüm ${chNum}`).slice(0, 72);
      const startLabel = formatTimestampMmSs(cursorSec);
      const rawShots = (chWritten?.shots ?? []).slice(0, shotsPerChapter);

      const chapterNarrations: string[] = [];
      const durPerShot = estSecPerChapter / Math.max(1, rawShots.length || shotsPerChapter);

      for (let sIdx = 0; sIdx < Math.max(1, rawShots.length); sIdx++) {
        const rs = rawShots[sIdx];
        const narration = String(
          rs?.narration ||
            chPlan.summary ||
            `${chTitle} aşamasında hikaye derinleşiyor ve zaman ağır ağır ilerliyordu.`,
        ).trim();
        chapterNarrations.push(narration);

        const roomCandidate = rs?.room && VALID_ROOMS.includes(rs.room) ? rs.room : chPlan.room;
        const room: CartoonRoom = roomCandidate && VALID_ROOMS.includes(roomCandidate)
          ? roomCandidate
          : MIKO_ROOMS[(allShots.length) % MIKO_ROOMS.length];
        const framing: ShotFraming =
          rs?.framing === 'two_shot' || rs?.framing === 'closeup_speaker'
            ? rs.framing
            : 'single_center';
        const emotion: CharacterEmotion =
          rs?.emotion && VALID_EMOTIONS.includes(rs.emotion) ? rs.emotion : 'neutral';
        const pose: CharacterPose =
          rs?.pose && VALID_POSES.includes(rs.pose) ? rs.pose : 'idle';
        const startSec = Math.round(cursorSec * 100) / 100;
        const endSec = Math.round((cursorSec + durPerShot) * 100) / 100;
        cursorSec = endSec;

        allShots.push({
          id: `shot_${chNum}_${sIdx + 1}_${crypto.randomBytes(2).toString('hex')}`,
          order: allShots.length + 1,
          room,
          framing,
          wallPosterTitle: String(rs?.wallPosterTitle || chTitle).slice(0, 32),
          wallPosterBigText: String(rs?.wallPosterBigText || chPlan.milestoneLabel || startLabel).slice(0, 20),
          wallBoardLabels: [],
          visibleCharIds: framing === 'two_shot' ? ['hero', 'mentor'] : ['hero'],
          speakerCharId: 'hero',
          dialogue: narration,
          emphasisWord: String(rs?.emphasisWord || '').slice(0, 28),
          emotion,
          listenerEmotion: 'neutral',
          pose,
          chapterTitle: sIdx === 0 ? chTitle : undefined,
          milestoneLabel: String(rs?.milestoneLabel || chPlan.milestoneLabel || startLabel).slice(0, 26),
          visualDetailNote: rs?.visualDetailNote ? String(rs.visualDetailNote).slice(0, 200) : undefined,
          startSec,
          endSec,
        });
      }

      allChapters.push({
        chapterNumber: chNum,
        title: chTitle,
        startLabel,
        summary: String(chWritten?.summary || chPlan.summary || '').slice(0, 260),
        narration: chapterNarrations.join('\n\n'),
      });
    }
  }

  // Build clean, copy/download-ready Turkish narrator voiceover script
  const narratorScriptFull = [
    `${String(bp.title || params.topic).toLocaleUpperCase('tr-TR')}`,
    `${'='.repeat(48)}`,
    `Tahmini Süre: ~${targetMin} dakika | Format: ${params.aspectRatio} | Stil: @MikoIf Atmosferik Anlatıcı`,
    research.sources.length > 0
      ? `\nKaynaklar:\n${research.sources.map((s) => `- ${s.title}: ${s.url}`).join('\n')}`
      : '',
    '',
    ...allChapters.map(
      (ch) =>
        `[${ch.startLabel}] BÖLÜM ${ch.chapterNumber} — ${ch.title}\n${ch.narration}\n`,
    ),
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  const analysis: VideoAnalysis = {
    hookStrategy: String(bp.hookStrategy || 'İlk 15 saniyede sıra dışı bir fiziksel/tarihî varsayım ve net sayısal kanca.'),
    pacingProfile: isLong
      ? `Yavaş tempolu, hipnotik ${targetMin} dakikalık @MikoIf anlatıcı ritmi (${allChapters.length} bölüm, ${allShots.length} sahne).`
      : `${targetMin} dakikalık yoğun ve merak uyandıran dikey anlatıcı akışı (${allChapters.length} bölüm, ${allShots.length} sahne).`,
    visualStyle: String(bp.visualStyle || 'Koyu atmosferik gece paleti, parlak rim-ışıklı minimalist siluet karakterler ve sade sayaç katmanları.'),
    viralFormula: String(bp.viralFormula || 'Araştırılmış gerçek veri + "Ya olsaydı?" düşünce deneyi + adım adım zaman atlaması + çarpıcı final.'),
    targetAudience: String(bp.targetAudience || 'Bilim, tarih, gizem ve sürükleyici hikaye dinlemeyi seven YouTube izleyicileri.'),
    estimatedRetentionNote: 'Bölüm başlıkları, zaman sayaçları ve yavaş kamera yaklaşması uzun izlenme süresini destekler.',
    drawingNotes: 'Tüm videolar aynı koyu atmosferik Miko çizim dilinde, farklı konu ve bilimsel verilerle üretilir.',
  };

  const script: VideoScript = {
    styleKind: 'cartoon_2d',
    title: String(bp.title || params.topic).slice(0, 88),
    conceptSummary: String(bp.conceptSummary || research.summary.slice(0, 280)),
    suggestedCaption: String(bp.suggestedCaption || bp.title || params.topic).slice(0, 260),
    hashtags: Array.isArray(bp.hashtags) && bp.hashtags.length > 0
      ? bp.hashtags.slice(0, 8).map((h) => (String(h).startsWith('#') ? String(h) : `#${h}`))
      : ['#yaolsaydi', '#hikaye', '#bilim', '#belgesel'],
    musicMood: VALID_MOODS.includes(bp.musicMood as MusicMood) ? (bp.musicMood as MusicMood) : 'minimal',
    bpm: Math.max(72, Math.min(115, Number(bp.bpm) || 84)),
    palette: { ...MIKO_PALETTE, posterAccent: accentHex, captionHighlight: accentHex },
    characters,
    shots: allShots,
    channelStyle,
    contentFormat: isLong ? 'long' : 'short',
    voiceMode: 'narrator_upload',
    researchSummary: research.summary,
    researchSources: research.sources,
    chapters: allChapters,
    narratorScriptFull,
  };

  return { analysis, script };
}
