import fs from 'node:fs';
import type { MusicMood } from '../src/types.ts';

const SAMPLE_RATE = 44100;
const CHANNELS = 2;

export interface SynthAudioResult {
  wavPath: string;
  durationSec: number;
  fpsEnvelope: number[];
  beatEnvelope: number[];
}

function writeWavStereo(filePath: string, left: Float32Array, right: Float32Array): void {
  const numSamples = left.length;
  const dataSize = numSamples * CHANNELS * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // Audio format = PCM
  buffer.writeUInt16LE(CHANNELS, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * CHANNELS * 2, 28);
  buffer.writeUInt16LE(CHANNELS * 2, 32);
  buffer.writeUInt16LE(16, 34); // Bits per sample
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

// Deterministic pseudo-random noise for crisp percussion & whooshes
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

interface MoodPreset {
  rootHz: number;
  chords: number[][]; // semitone offsets
  kickGain: number;
  hatGain: number;
  bassGain: number;
  padGain: number;
  pulseRate: number; // steps per beat
}

const MOOD_PRESETS: Record<MusicMood, MoodPreset> = {
  energetic: {
    rootHz: 55.0, // A1
    chords: [
      [0, 3, 7, 10],
      [-4, 0, 3, 7],
      [-2, 2, 5, 9],
      [-5, -1, 2, 5],
    ],
    kickGain: 0.56,
    hatGain: 0.14,
    bassGain: 0.28,
    padGain: 0.11,
    pulseRate: 2,
  },
  suspense: {
    rootHz: 49.0, // G1
    chords: [
      [0, 3, 6, 10],
      [0, 1, 7, 10],
      [-2, 1, 5, 8],
      [-4, 0, 3, 6],
    ],
    kickGain: 0.48,
    hatGain: 0.09,
    bassGain: 0.3,
    padGain: 0.14,
    pulseRate: 1,
  },
  cinematic: {
    rootHz: 65.41, // C2
    chords: [
      [0, 7, 12, 15],
      [-4, 3, 8, 12],
      [-2, 5, 10, 14],
      [-5, 2, 7, 11],
    ],
    kickGain: 0.42,
    hatGain: 0.07,
    bassGain: 0.24,
    padGain: 0.17,
    pulseRate: 1,
  },
  upbeat: {
    rootHz: 73.42, // D2
    chords: [
      [0, 4, 7, 11],
      [-3, 0, 4, 7],
      [-5, -1, 2, 7],
      [-7, -3, 0, 4],
    ],
    kickGain: 0.52,
    hatGain: 0.15,
    bassGain: 0.26,
    padGain: 0.12,
    pulseRate: 2,
  },
  minimal: {
    rootHz: 58.27, // Bb1
    chords: [
      [0, 7, 10],
      [-5, 2, 5],
      [-2, 5, 9],
      [-7, 0, 3],
    ],
    kickGain: 0.36,
    hatGain: 0.11,
    bassGain: 0.2,
    padGain: 0.1,
    pulseRate: 1,
  },
};

function semiToFreq(rootHz: number, semis: number): number {
  return rootHz * Math.pow(2, semis / 12);
}

export interface AudioSfxEvent {
  timeSec: number;
  kind: 'cut' | 'click_chirp' | 'footfall' | 'shock';
}

export function synthesizeUnderscoreSamples(params: {
  durationSec: number;
  sampleRate: number;
  bpm: number;
  mood: MusicMood;
  sceneCutTimesSec: number[];
  sfxEvents?: AudioSfxEvent[];
  fps: number;
}): { left: Float32Array; right: Float32Array; beatEnvelope: number[] } {
  const durationSec = Math.max(4, params.durationSec);
  const sampleRate = params.sampleRate || SAMPLE_RATE;
  const bpm = Math.max(85, Math.min(148, params.bpm || 112));
  const preset = MOOD_PRESETS[params.mood] ?? MOOD_PRESETS.suspense;
  const numSamples = Math.ceil(durationSec * sampleRate);

  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);
  // Dedicated send bus for gentle stereo ping-pong echo (Tideframe echo!)
  const echoL = new Float32Array(numSamples);
  const echoR = new Float32Array(numSamples);

  const beatDurSec = 60 / bpm;
  const barDurSec = beatDurSec * 4;
  const stepDurSec = beatDurSec / 2;
  const rng = makeRng(Math.floor(bpm * 997 + durationSec * 31));
  let hatHpPrev = 0;
  let hatOutPrev = 0;
  let airLp = 0;

  // Melodic motif note pattern index per 8th-note step
  const motifOrder = [0, 2, 1, 3, 2, 0, 3, 1];

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const beatIndex = Math.floor(t / beatDurSec);
    const beatTime = t % beatDurSec;
    const beatPhase = beatTime / beatDurSec;
    const barIndex = Math.floor(t / barDurSec);
    const chord = preset.chords[barIndex % preset.chords.length];

    const fadeIn = Math.min(1, t / 0.25);
    const fadeOut = Math.min(1, (durationSec - t) / 1.1);
    const envMaster = Math.max(0, Math.min(fadeIn, fadeOut));
    const sidechain = 0.6 + 0.4 * Math.min(1, beatPhase * 2.4);

    // 1. Warm kick drum
    let kick = 0;
    if (beatTime < 0.22) {
      const kEnv = Math.exp(-beatTime * 21);
      const kFreq = 46 + 98 * Math.exp(-beatTime * 36);
      kick = Math.sin(2 * Math.PI * kFreq * beatTime) * kEnv * preset.kickGain * 0.62;
    }

    // 2. Crisp hi-hat pulse
    const hatStep = beatDurSec / preset.pulseRate;
    const hatTime = t % hatStep;
    let hat = 0;
    if (hatTime < 0.05) {
      const white = rng() * 2 - 1;
      hatOutPrev = 0.85 * (hatOutPrev + white - hatHpPrev);
      hatHpPrev = white;
      hat = hatOutPrev * Math.exp(-hatTime * 78) * preset.hatGain * 0.65;
    }

    // 3. Sub-bass pulse
    const bassFreq = semiToFreq(preset.rootHz, chord[0]);
    const bassEnv = Math.exp(-(t % stepDurSec) * 5.6) * (beatIndex % 4 === 0 ? 1 : 0.72);
    const bass = Math.sin(2 * Math.PI * bassFreq * t) * bassEnv * preset.bassGain * 0.66;

    // 4. Warm stereo chord pad
    let padL = 0;
    let padR = 0;
    for (let c = 0; c < chord.length; c++) {
      const freq = semiToFreq(preset.rootHz * 4, chord[c]);
      const detune = (c % 2 === 0 ? 1 : -1) * 0.0024;
      padL += Math.sin(2 * Math.PI * freq * (1 - detune) * t);
      padR += Math.sin(2 * Math.PI * freq * (1 + detune) * t);
    }
    padL = (padL / chord.length) * preset.padGain * sidechain;
    padR = (padR / chord.length) * preset.padGain * sidechain;

    // 5. Original Tideframe melodic oscillator pluck/marimba motif
    const stepIdx = Math.floor(t / stepDurSec);
    const stepTime = t % stepDurSec;
    const chordTone = chord[motifOrder[stepIdx % motifOrder.length] % chord.length];
    const playPluck = (stepIdx + barIndex) % 2 === 0 || params.mood === 'upbeat';
    let pluck = 0;
    if (playPluck && stepTime < 0.28) {
      const pFreq = semiToFreq(preset.rootHz * 8, chordTone);
      const pEnv = Math.exp(-stepTime * 15) * (1 - Math.exp(-stepTime * 180));
      pluck =
        (0.75 * Math.sin(2 * Math.PI * pFreq * stepTime) +
          0.25 * Math.sin(4 * Math.PI * pFreq * stepTime) * Math.exp(-stepTime * 28)) *
        pEnv *
        0.13;
      const panL = stepIdx % 2 === 0 ? 0.85 : 0.45;
      const panR = stepIdx % 2 === 0 ? 0.45 : 0.85;
      echoL[i] += pluck * panL;
      echoR[i] += pluck * panR;
    }

    // 6. Gentle atmospheric room/wave air texture (very low so speech dominates)
    const rawAir = rng() * 2 - 1;
    airLp = airLp + 0.018 * (rawAir - airLp);
    const airSwell = 0.65 + 0.35 * Math.sin(2 * Math.PI * 0.14 * t);
    const air = airLp * 0.032 * airSwell;

    left[i] = (kick + bass + padL + hat * 0.85 + pluck * 0.6 + air) * envMaster;
    right[i] = (kick + bass + padR + hat + pluck * 0.6 + air) * envMaster;
  }

  // Synthesize cut risers/impacts & Tideframe UI/foley SFX (click, chirp, footfall, shock)
  const events: AudioSfxEvent[] = [
    ...params.sceneCutTimesSec.map((timeSec) => ({ timeSec, kind: 'cut' as const })),
    ...(params.sfxEvents ?? []),
  ];

  for (const ev of events) {
    if (ev.timeSec <= 0.04 || ev.timeSec >= durationSec - 0.1) continue;

    if (ev.kind === 'cut') {
      const startIdx = Math.floor(Math.max(0, ev.timeSec - 0.11) * sampleRate);
      const endIdx = Math.floor(Math.min(durationSec, ev.timeSec + 0.18) * sampleRate);
      for (let idx = startIdx; idx < endIdx; idx++) {
        const rel = idx / sampleRate - ev.timeSec;
        if (rel >= 0) {
          const pop =
            Math.sin(2 * Math.PI * (88 + 185 * Math.exp(-rel * 38)) * rel) *
            Math.exp(-rel * 27) *
            0.16;
          left[idx] += pop;
          right[idx] += pop;
          echoL[idx] += pop * 0.25;
        } else {
          const norm = 1 + rel / 0.11;
          const sw = (rng() * 2 - 1) * Math.pow(norm, 2) * 0.065;
          left[idx] += sw;
          right[idx] += sw;
        }
      }
    } else if (ev.kind === 'click_chirp') {
      // Crisp phone UI click followed by subtle dual-tone rising notification chirp
      const s0 = Math.floor(ev.timeSec * sampleRate);
      const len = Math.floor(0.24 * sampleRate);
      for (let k = 0; k < len && s0 + k < numSamples; k++) {
        const rel = k / sampleRate;
        const click = rel < 0.018 ? (rng() * 2 - 1) * Math.exp(-rel * 240) * 0.24 : 0;
        const chirp1 =
          rel >= 0.02 && rel < 0.11
            ? Math.sin(2 * Math.PI * (1120 + (rel - 0.02) * 3200) * rel) *
              Math.exp(-(rel - 0.02) * 28) *
              0.16
            : 0;
        const chirp2 =
          rel >= 0.095
            ? Math.sin(2 * Math.PI * (1580 + (rel - 0.095) * 1800) * rel) *
              Math.exp(-(rel - 0.095) * 22) *
              0.14
            : 0;
        const val = click + chirp1 + chirp2;
        left[s0 + k] += val * 0.9;
        right[s0 + k] += val;
        echoR[s0 + k] += (chirp1 + chirp2) * 0.4;
      }
    } else if (ev.kind === 'footfall') {
      // Warm damped wooden footfall / stage step thud
      const s0 = Math.floor(ev.timeSec * sampleRate);
      const len = Math.floor(0.11 * sampleRate);
      for (let k = 0; k < len && s0 + k < numSamples; k++) {
        const rel = k / sampleRate;
        const thud =
          Math.sin(2 * Math.PI * (110 * Math.exp(-rel * 24)) * rel) * Math.exp(-rel * 38) * 0.22;
        const scuff = (rng() * 2 - 1) * Math.exp(-rel * 75) * 0.07;
        left[s0 + k] += thud + scuff;
        right[s0 + k] += thud + scuff * 0.9;
      }
    } else if (ev.kind === 'shock') {
      // Dramatic low sub-drop + metallic ping with echo tail
      const s0 = Math.floor(ev.timeSec * sampleRate);
      const len = Math.floor(0.55 * sampleRate);
      for (let k = 0; k < len && s0 + k < numSamples; k++) {
        const rel = k / sampleRate;
        const drop =
          Math.sin(2 * Math.PI * (42 + 160 * Math.exp(-rel * 12)) * rel) *
          Math.exp(-rel * 6.5) *
          0.32;
        const ping = Math.sin(2 * Math.PI * 880 * rel) * Math.exp(-rel * 9) * 0.08;
        left[s0 + k] += drop + ping;
        right[s0 + k] += drop + ping * 0.85;
        echoL[s0 + k] += ping * 0.55;
        echoR[s0 + k] += ping * 0.4;
      }
    }
  }

  // Apply gentle stereo feedback echo (240ms L / 320ms R)
  const delayL = Math.floor(0.24 * sampleRate);
  const delayR = Math.floor(0.32 * sampleRate);
  const feedback = 0.34;
  for (let i = 0; i < numSamples; i++) {
    const tapL = i >= delayL ? echoL[i - delayL] : 0;
    const tapR = i >= delayR ? echoR[i - delayR] : 0;
    echoL[i] += tapR * feedback;
    echoR[i] += tapL * feedback;
    left[i] += tapL * 0.42;
    right[i] += tapR * 0.42;
  }

  const totalFrames = Math.ceil(durationSec * params.fps);
  const beatEnvelope: number[] = [];
  for (let f = 0; f < totalFrames; f++) {
    const sec = f / params.fps;
    beatEnvelope.push(Math.exp(-((sec % beatDurSec) / beatDurSec) * 6.5));
  }

  return { left, right, beatEnvelope };
}

export function synthesizeSoundtrack(params: {
  wavPath: string;
  durationSec: number;
  bpm: number;
  mood: MusicMood;
  sceneCutTimesSec: number[];
  fps: number;
}): SynthAudioResult {
  const durationSec = Math.max(4, params.durationSec);
  const bpm = Math.max(85, Math.min(148, params.bpm || 118));
  const preset = MOOD_PRESETS[params.mood] ?? MOOD_PRESETS.energetic;
  const numSamples = Math.ceil(durationSec * SAMPLE_RATE);

  const left = new Float32Array(numSamples);
  const right = new Float32Array(numSamples);

  const beatDurSec = 60 / bpm;
  const barDurSec = beatDurSec * 4;
  const rng = makeRng(Math.floor(bpm * 997 + durationSec * 31));

  // Precompute soft pad oscillators + bass + percussion
  let hatHpPrev = 0;
  let hatOutPrev = 0;

  for (let i = 0; i < numSamples; i++) {
    const t = i / SAMPLE_RATE;
    const beatIndex = Math.floor(t / beatDurSec);
    const beatPhase = (t % beatDurSec) / beatDurSec;
    const beatTime = t % beatDurSec;
    const barIndex = Math.floor(t / barDurSec);
    const chord = preset.chords[barIndex % preset.chords.length];

    // Global fade-in (0.25s) and smooth fade-out (1.2s)
    const fadeIn = Math.min(1, t / 0.25);
    const fadeOut = Math.min(1, (durationSec - t) / 1.2);
    const envMaster = Math.max(0, Math.min(fadeIn, fadeOut));

    // Sidechain ducking on kick beats
    const sidechain = 0.55 + 0.45 * Math.min(1, beatPhase * 2.4);

    // 1. Kick drum (sine pitch drop)
    let kick = 0;
    if (beatTime < 0.26) {
      const kEnv = Math.exp(-beatTime * 19);
      const kFreq = 46 + 115 * Math.exp(-beatTime * 36);
      kick = Math.sin(2 * Math.PI * kFreq * beatTime) * kEnv * preset.kickGain;
      // subtle punch harmonic
      kick += Math.sin(2 * Math.PI * 190 * beatTime) * Math.exp(-beatTime * 75) * 0.14;
    }

    // 2. Crisp off-beat clap/snare on beats 2 & 4
    let snare = 0;
    if (beatIndex % 2 === 1 && beatTime < 0.16) {
      const white = rng() * 2 - 1;
      const sEnv = Math.exp(-beatTime * 28);
      snare = white * sEnv * 0.18 + Math.sin(2 * Math.PI * 210 * beatTime) * Math.exp(-beatTime * 42) * 0.08;
    }

    // 3. Hi-hat ticking
    const hatStep = beatDurSec / preset.pulseRate;
    const hatTime = t % hatStep;
    let hat = 0;
    if (hatTime < 0.055) {
      const white = rng() * 2 - 1;
      // simple high-pass filter
      hatOutPrev = 0.85 * (hatOutPrev + white - hatHpPrev);
      hatHpPrev = white;
      const hEnv = Math.exp(-hatTime * 70);
      hat = hatOutPrev * hEnv * preset.hatGain;
    }

    // 4. Bass groove (warm triangle + sine sub)
    const bassFreq = semiToFreq(preset.rootHz, chord[0]);
    const stepDur = beatDurSec / 2;
    const bassLocal = t % stepDur;
    const bassEnv = Math.exp(-bassLocal * 5.2) * (beatIndex % 4 === 0 ? 1.0 : 0.82);
    const bassWave =
      0.7 * Math.sin(2 * Math.PI * bassFreq * t) +
      0.3 * Math.sin(2 * Math.PI * bassFreq * 2 * t) * Math.exp(-bassLocal * 9);
    const bass = bassWave * bassEnv * preset.bassGain * sidechain;

    // 5. Lush stereo chord pad with slight detune
    let padL = 0;
    let padR = 0;
    const padNotes = chord.length;
    for (let c = 0; c < padNotes; c++) {
      const freq = semiToFreq(preset.rootHz * 4, chord[c]);
      const detune = (c % 2 === 0 ? 1 : -1) * 0.0028;
      padL += Math.sin(2 * Math.PI * freq * (1 - detune) * t);
      padR += Math.sin(2 * Math.PI * freq * (1 + detune) * t);
    }
    const barPhase = (t % barDurSec) / barDurSec;
    const padBreath = 0.72 + 0.28 * Math.sin(Math.PI * barPhase);
    padL = (padL / padNotes) * preset.padGain * sidechain * padBreath;
    padR = (padR / padNotes) * preset.padGain * sidechain * padBreath;

    const monoMix = kick + bass + snare * 0.65;
    left[i] = (monoMix + padL + hat * 0.85) * envMaster;
    right[i] = (monoMix + padR + hat * 1.1) * envMaster;
  }

  // 6. Scene-cut transition whoosh + impact hit SFX synced to every scene cut
  for (const cutTime of params.sceneCutTimesSec) {
    if (cutTime <= 0.05 || cutTime >= durationSec - 0.1) continue;
    const riserStart = Math.max(0, cutTime - 0.24);
    const impactEnd = Math.min(durationSec, cutTime + 0.34);
    const startIdx = Math.floor(riserStart * SAMPLE_RATE);
    const endIdx = Math.floor(impactEnd * SAMPLE_RATE);
    let lp = 0;

    for (let idx = startIdx; idx < endIdx; idx++) {
      const t = idx / SAMPLE_RATE;
      const rel = t - cutTime;
      if (rel < 0) {
        // Riser sweep before cut
        const norm = 1 + rel / 0.24; // 0 -> 1
        const noise = rng() * 2 - 1;
        lp = lp + (0.04 + 0.32 * norm) * (noise - lp);
        const swell = Math.pow(norm, 2.2) * 0.26;
        left[idx] += lp * swell;
        right[idx] += lp * swell * 0.92;
      } else {
        // Deep cinematic impact boom at cut
        const env = Math.exp(-rel * 11);
        const f = 52 + 120 * Math.exp(-rel * 22);
        const boom = Math.sin(2 * Math.PI * f * rel) * env * 0.44;
        const click = (rng() * 2 - 1) * Math.exp(-rel * 55) * 0.18;
        left[idx] += boom + click;
        right[idx] += boom + click * 0.85;
      }
    }
  }

  // Gentle soft-clip limiter so audio sounds punchy and clean
  for (let i = 0; i < numSamples; i++) {
    left[i] = Math.tanh(left[i] * 1.15);
    right[i] = Math.tanh(right[i] * 1.15);
  }

  writeWavStereo(params.wavPath, left, right);

  // Build per-frame RMS energy envelope & beat pulse envelope for canvas visuals
  const totalFrames = Math.ceil(durationSec * params.fps);
  const samplesPerFrame = Math.floor(SAMPLE_RATE / params.fps);
  const fpsEnvelope: number[] = [];
  const beatEnvelope: number[] = [];
  let maxRms = 0.001;

  for (let f = 0; f < totalFrames; f++) {
    const start = f * samplesPerFrame;
    const end = Math.min(numSamples, start + samplesPerFrame);
    let sumSq = 0;
    for (let s = start; s < end; s += 4) {
      const m = (left[s] + right[s]) * 0.5;
      sumSq += m * m;
    }
    const count = Math.max(1, Math.ceil((end - start) / 4));
    const rms = Math.sqrt(sumSq / count);
    fpsEnvelope.push(rms);
    if (rms > maxRms) maxRms = rms;

    const sec = f / params.fps;
    const beatFrac = (sec % beatDurSec) / beatDurSec;
    beatEnvelope.push(Math.exp(-beatFrac * 6.5));
  }

  const normalizedRms = fpsEnvelope.map((v) => Math.min(1, v / maxRms));

  return {
    wavPath: params.wavPath,
    durationSec,
    fpsEnvelope: normalizedRms,
    beatEnvelope,
  };
}
