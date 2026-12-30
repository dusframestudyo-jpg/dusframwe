import { GoogleGenAI } from '@google/genai';
import fs from 'node:fs';
import type { CartoonCharacter, CartoonShot, MusicMood } from '../src/types.ts';
import { synthesizeUnderscoreSamples, type AudioSfxEvent } from './audioSynth.ts';

// Dedicated v1beta client for Gemini 3.8 TTS
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const OUT_SAMPLE_RATE = 44100;

interface ParsedWav {
  sampleRate: number;
  samples: Float32Array;
}

function parseMonoPcmWav(buffer: Buffer): ParsedWav | null {
  if (buffer.length < 44) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }
  let offset = 12;
  let sampleRate = 24000;
  let bitsPerSample = 16;
  let channels = 1;
  let dataStart = -1;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    offset += 8;
    if (chunkId === 'fmt ' && chunkSize >= 16) {
      channels = buffer.readUInt16LE(offset + 2);
      sampleRate = buffer.readUInt32LE(offset + 4);
      bitsPerSample = buffer.readUInt16LE(offset + 14);
    } else if (chunkId === 'data') {
      dataStart = offset;
      dataSize = Math.min(chunkSize, buffer.length - offset);
      break;
    }
    offset += chunkSize + (chunkSize % 2);
  }

  if (dataStart < 0 || dataSize <= 0 || bitsPerSample !== 16) return null;

  const bytesPerFrame = 2 * channels;
  const frameCount = Math.floor(dataSize / bytesPerFrame);
  const samples = new Float32Array(frameCount);

  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      sum += buffer.readInt16LE(dataStart + i * bytesPerFrame + c * 2) / 32768;
    }
    samples[i] = sum / channels;
  }

  return { sampleRate, samples };
}

function resampleLinear(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(input.length - 1, idx + 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

function writeWavStereo(filePath: string, left: Float32Array, right: Float32Array): void {
  const numSamples = left.length;
  const dataSize = numSamples * 4;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(OUT_SAMPLE_RATE, 24);
  buffer.writeUInt32LE(OUT_SAMPLE_RATE * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const l = Math.max(-0.98, Math.min(0.98, left[i]));
    const r = Math.max(-0.98, Math.min(0.98, right[i]));
    buffer.writeInt16LE(Math.round(l * 32767), offset);
    buffer.writeInt16LE(Math.round(r * 32767), offset + 2);
    offset += 4;
  }

  fs.writeFileSync(filePath, buffer);
}

async function synthesizeTurkishLine(
  text: string,
  character: CartoonCharacter,
): Promise<Float32Array | null> {
  const cleaned = text.trim();
  if (!cleaned) return null;

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: cleaned,
        annotations: [
          {
            type: 'speech_metadata',
            style: `Turkish cartoon skit voice acting. ${character.voiceStyle}. Expressive, natural conversational pace.`,
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: 'tr-TR',
          voice: character.voice || 'Charon',
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) return null;
  const wavBuf = Buffer.from(audio.data, 'base64');
  const parsed = parseMonoPcmWav(wavBuf);
  if (!parsed || parsed.samples.length < 100) return null;

  const resampled = resampleLinear(parsed.samples, parsed.sampleRate, OUT_SAMPLE_RATE);

  // Trim tiny leading/trailing dead silence for punchy viral cartoon pacing
  const thresh = 0.015;
  let start = 0;
  while (start < resampled.length - 1 && Math.abs(resampled[start]) < thresh) start++;
  let end = resampled.length - 1;
  while (end > start && Math.abs(resampled[end]) < thresh) end--;
  const pad = Math.floor(OUT_SAMPLE_RATE * 0.05);
  start = Math.max(0, start - pad);
  end = Math.min(resampled.length, end + pad);

  const trimmed = resampled.slice(start, end);

  // Normalize line volume cleanly so all characters match loudness
  let peak = 0.001;
  for (let i = 0; i < trimmed.length; i++) {
    const a = Math.abs(trimmed[i]);
    if (a > peak) peak = a;
  }
  const gain = Math.min(3.5, 0.88 / peak);
  for (let i = 0; i < trimmed.length; i++) {
    trimmed[i] = Math.max(-0.96, Math.min(0.96, trimmed[i] * gain));
  }

  return trimmed;
}

export interface CartoonAudioTrack {
  wavPath: string;
  durationSec: number;
  lipSyncEnvelope: number[]; // per frame 0..1 from real voice track
  beatEnvelope: number[];
  voicedShots: number;
  updatedShots: CartoonShot[];
}

export async function buildCartoonAudioAndTiming(params: {
  shots: CartoonShot[];
  characters: CartoonCharacter[];
  wavPath: string;
  mood: MusicMood;
  bpm: number;
  fps: number;
  onStatus?: (msg: string) => void;
}): Promise<CartoonAudioTrack> {
  const charMap = new Map(params.characters.map((c) => [c.id, c]));
  const shotVoices: Array<Float32Array | null> = new Array(params.shots.length).fill(null);
  let voicedShots = 0;
  let completedCount = 0;
  const concurrency = Math.min(4, Math.max(1, params.shots.length));
  let nextIdx = 0;

  async function synthesizeWithRetry(
    text: string,
    speaker: CartoonCharacter,
  ): Promise<Float32Array | null> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const voice = await synthesizeTurkishLine(text, speaker);
        if (voice) return voice;
      } catch {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 700));
        }
      }
    }
    return null;
  }

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= params.shots.length) return;
      const shot = params.shots[idx];
      const speaker = charMap.get(shot.speakerCharId) ?? params.characters[0];
      const voice = await synthesizeWithRetry(shot.dialogue, speaker);
      shotVoices[idx] = voice;
      if (voice) voicedShots++;
      completedCount++;
      if (
        completedCount === 1 ||
        completedCount % 4 === 0 ||
        completedCount === params.shots.length
      ) {
        params.onStatus?.(
          `Karakter sesleri hazırlanıyor (${completedCount}/${params.shots.length}): ${speaker?.name ?? 'Oyuncu'}`,
        );
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  // Assign exact shot startSec / endSec based on real spoken WAV duration + punchy comic beat gap
  const updatedShots: CartoonShot[] = [];
  const cutTimes: number[] = [];
  const sfxEvents: AudioSfxEvent[] = [];
  const shotStartSamples: number[] = [];
  let cursorSec = 0.15; // crisp opening lead

  for (let i = 0; i < params.shots.length; i++) {
    const shot = params.shots[i];
    const voice = shotVoices[i];
    const wordsCount = Math.max(1, shot.dialogue.trim().split(/\s+/).length);
    const fallbackDur = Math.max(2.1, Math.min(5.2, wordsCount * 0.42 + 0.7));
    const voiceDur = voice ? voice.length / OUT_SAMPLE_RATE : fallbackDur;
    const pauseAfter = i === params.shots.length - 1 ? 0.55 : 0.22;
    const startSec = cursorSec;
    const endSec = cursorSec + voiceDur + pauseAfter;

    if (i > 0) cutTimes.push(startSec);
    if (shot.framing === 'phone_insert') {
      sfxEvents.push({ timeSec: startSec + 0.05, kind: 'click_chirp' });
    } else if (shot.emotion === 'shocked') {
      sfxEvents.push({ timeSec: startSec + 0.03, kind: 'shock' });
    } else if (i > 0 && params.shots[i - 1].room !== shot.room) {
      sfxEvents.push({ timeSec: startSec + 0.04, kind: 'footfall' });
    }
    shotStartSamples.push(Math.floor((startSec + 0.04) * OUT_SAMPLE_RATE));

    updatedShots.push({
      ...shot,
      order: i + 1,
      startSec: Math.round(startSec * 100) / 100,
      endSec: Math.round(endSec * 100) / 100,
      audioDurationSec: Math.round(voiceDur * 100) / 100,
    });

    cursorSec = endSec;
  }

  const totalDurationSec = Math.max(4, cursorSec);
  const totalSamples = Math.ceil(totalDurationSec * OUT_SAMPLE_RATE);

  // Build pure voice track for crystal-clear lip sync
  const voiceMix = new Float32Array(totalSamples);
  for (let i = 0; i < shotVoices.length; i++) {
    const v = shotVoices[i];
    if (!v) continue;
    const startIdx = shotStartSamples[i];
    for (let s = 0; s < v.length && startIdx + s < totalSamples; s++) {
      voiceMix[startIdx + s] += v[s];
    }
  }

  // Synthesize Tideframe oscillator score + ambience + synced click/chirp/footfall/shock SFX + echo
  const { left: musicL, right: musicR, beatEnvelope } = synthesizeUnderscoreSamples({
    durationSec: totalDurationSec,
    sampleRate: OUT_SAMPLE_RATE,
    bpm: params.bpm,
    mood: params.mood,
    sceneCutTimesSec: cutTimes,
    sfxEvents,
    fps: params.fps,
  });

  // Mix voice loudly and duck music gently underneath so Turkish dialogue is crystal clear
  const finalL = new Float32Array(totalSamples);
  const finalR = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    const v = voiceMix[i];
    const duck = Math.abs(v) > 0.04 ? 0.24 : 0.42;
    finalL[i] = Math.tanh(v * 0.95 + musicL[i] * duck);
    finalR[i] = Math.tanh(v * 0.95 + musicR[i] * duck);
  }

  writeWavStereo(params.wavPath, finalL, finalR);

  // Compute crisp per-frame lip sync envelope (0..1) purely from voice track
  const totalFrames = Math.ceil(totalDurationSec * params.fps);
  const samplesPerFrame = Math.floor(OUT_SAMPLE_RATE / params.fps);
  const lipSyncEnvelope: number[] = [];

  for (let f = 0; f < totalFrames; f++) {
    const start = f * samplesPerFrame;
    const end = Math.min(totalSamples, start + samplesPerFrame);
    let sumSq = 0;
    for (let s = start; s < end; s += 4) {
      const val = voiceMix[s];
      sumSq += val * val;
    }
    const count = Math.max(1, Math.ceil((end - start) / 4));
    const rms = Math.sqrt(sumSq / count);
    // Boost and clamp for snappy cartoon mouth shapes
    lipSyncEnvelope.push(Math.max(0, Math.min(1, rms * 4.8)));
  }

  // Smooth slightly to prevent mouth jitter on single frames
  for (let f = 1; f < lipSyncEnvelope.length - 1; f++) {
    lipSyncEnvelope[f] =
      lipSyncEnvelope[f - 1] * 0.2 + lipSyncEnvelope[f] * 0.6 + lipSyncEnvelope[f + 1] * 0.2;
  }

  return {
    wavPath: params.wavPath,
    durationSec: Math.round(totalDurationSec * 100) / 100,
    lipSyncEnvelope,
    beatEnvelope,
    voicedShots,
    updatedShots,
  };
}

/**
 * Syncs shots proportionally to a user-uploaded Turkish narrator voiceover file
 * (mp3, wav, m4a, ogg, webm) or renders a calm ambient-scored silent preview when
 * no audio file is provided.
 */
export async function buildNarratorUploadedAudioAndTiming(params: {
  shots: CartoonShot[];
  uploadedAudioPath?: string;
  targetDurationSec: number;
  wavPath: string;
  mood: MusicMood;
  bpm: number;
  fps: number;
  onStatus?: (msg: string) => void;
}): Promise<CartoonAudioTrack> {
  const { execFileSync } = await import('node:child_process');
  const tmpMonoWav = `${params.wavPath}.vo.tmp.wav`;

  let voiceSamples: Float32Array | null = null;
  if (params.uploadedAudioPath && fs.existsSync(params.uploadedAudioPath)) {
    params.onStatus?.('Yüklediğiniz ses kaydı analiz ediliyor ve sahnelere senkronlanıyor...');
    try {
      execFileSync(
        'ffmpeg',
        [
          '-y',
          '-i',
          params.uploadedAudioPath,
          '-ac',
          '1',
          '-ar',
          String(OUT_SAMPLE_RATE),
          '-acodec',
          'pcm_s16le',
          tmpMonoWav,
        ],
        { stdio: 'ignore' },
      );
      const rawBuf = fs.readFileSync(tmpMonoWav);
      const parsed = parseMonoPcmWav(rawBuf);
      if (parsed && parsed.samples.length > OUT_SAMPLE_RATE * 0.5) {
        const s = parsed.samples;
        // Normalize narrator peak cleanly
        let peak = 0.001;
        for (let i = 0; i < s.length; i += 2) {
          const a = Math.abs(s[i]);
          if (a > peak) peak = a;
        }
        const gain = Math.min(3.5, 0.9 / peak);
        for (let i = 0; i < s.length; i++) {
          s[i] = Math.max(-0.97, Math.min(0.97, s[i] * gain));
        }
        voiceSamples = s;
      }
    } finally {
      if (fs.existsSync(tmpMonoWav)) {
        try {
          fs.unlinkSync(tmpMonoWav);
        } catch {
          // Ignore temp cleanup
        }
      }
    }
  }

  const totalDurationSec = voiceSamples
    ? Math.max(4, voiceSamples.length / OUT_SAMPLE_RATE)
    : Math.max(12, Math.min(1200, params.targetDurationSec));

  // Distribute shots proportionally by word count across exact audio duration
  const weights = params.shots.map((sh) => {
    const wc = sh.dialogue.trim().split(/\s+/).filter(Boolean).length;
    return Math.max(8, wc);
  });
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const updatedShots: CartoonShot[] = [];
  const cutTimes: number[] = [];
  const sfxEvents: AudioSfxEvent[] = [];
  let cursor = 0;

  for (let i = 0; i < params.shots.length; i++) {
    const sh = params.shots[i];
    const dur =
      i === params.shots.length - 1
        ? Math.max(1.2, totalDurationSec - cursor)
        : Math.max(1.2, (weights[i] / totalWeight) * totalDurationSec);
    const startSec = Math.round(cursor * 100) / 100;
    const endSec = Math.round((cursor + dur) * 100) / 100;
    if (i > 0) cutTimes.push(startSec);
    if (sh.chapterTitle) {
      sfxEvents.push({ timeSec: startSec + 0.08, kind: 'shock' });
    }
    updatedShots.push({
      ...sh,
      order: i + 1,
      startSec,
      endSec,
      audioDurationSec: Math.round(dur * 100) / 100,
    });
    cursor += dur;
  }

  const totalSamples = Math.ceil(totalDurationSec * OUT_SAMPLE_RATE);
  params.onStatus?.(
    voiceSamples
      ? `Atmosferik müzik yüklenen sesle (${Math.round(totalDurationSec)} sn) karıştırılıyor...`
      : `Atmosferik müzik önizleme izi oluşturuluyor (${Math.round(totalDurationSec)} sn)...`,
  );

  // For very long 10+ min videos, synthesize a 90s seamless ambient bed and loop smoothly to stay fast & light
  const bedDurSec = Math.min(totalDurationSec, 90);
  const { left: bedL, right: bedR, beatEnvelope: bedBeat } = synthesizeUnderscoreSamples({
    durationSec: bedDurSec,
    sampleRate: OUT_SAMPLE_RATE,
    bpm: Math.max(72, Math.min(108, params.bpm || 82)),
    mood: params.mood,
    sceneCutTimesSec: cutTimes.filter((t) => t < bedDurSec),
    sfxEvents: sfxEvents.filter((e) => e.timeSec < bedDurSec),
    fps: params.fps,
  });

  const bedLen = bedL.length;
  const finalL = new Float32Array(totalSamples);
  const finalR = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    const bi = i % bedLen;
    const v = voiceSamples && i < voiceSamples.length ? voiceSamples[i] : 0;
    const musicGain = voiceSamples ? (Math.abs(v) > 0.035 ? 0.14 : 0.28) : 0.48;
    finalL[i] = Math.tanh(v * 0.96 + bedL[bi] * musicGain);
    finalR[i] = Math.tanh(v * 0.96 + bedR[bi] * musicGain);
  }

  writeWavStereo(params.wavPath, finalL, finalR);

  const totalFrames = Math.ceil(totalDurationSec * params.fps);
  const samplesPerFrame = Math.floor(OUT_SAMPLE_RATE / params.fps);
  const lipSyncEnvelope: number[] = [];
  const beatEnvelope: number[] = [];
  for (let f = 0; f < totalFrames; f++) {
    beatEnvelope.push(bedBeat[f % Math.max(1, bedBeat.length)] ?? 0);
    if (!voiceSamples) {
      lipSyncEnvelope.push(0);
      continue;
    }
    const start = f * samplesPerFrame;
    const end = Math.min(voiceSamples.length, start + samplesPerFrame);
    if (start >= end) {
      lipSyncEnvelope.push(0);
      continue;
    }
    let sumSq = 0;
    for (let s = start; s < end; s += 8) {
      const val = voiceSamples[s];
      sumSq += val * val;
    }
    const count = Math.max(1, Math.ceil((end - start) / 8));
    lipSyncEnvelope.push(Math.max(0, Math.min(1, Math.sqrt(sumSq / count) * 4.2)));
  }

  return {
    wavPath: params.wavPath,
    durationSec: Math.round(totalDurationSec * 100) / 100,
    lipSyncEnvelope,
    beatEnvelope,
    voicedShots: voiceSamples ? updatedShots.length : 0,
    updatedShots,
  };
}
