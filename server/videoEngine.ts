import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  AspectRatio,
  CartoonCharacter,
  CartoonRoom,
  CartoonShot,
  OutputVideoMeta,
  SourceVideoMeta,
  VideoPalette,
  VideoScript,
} from '../src/types.ts';
import type { CartoonAudioTrack } from './ttsEngine.ts';
import { drawCartoonPuppet } from './cartoonRig.ts';

const execFileAsync = promisify(execFile);

let fontsRegistered = false;
function ensureFonts(): void {
  if (fontsRegistered) return;
  const fontCandidates = [
    { path: '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf', family: 'KSBold' },
    { path: '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf', family: 'KSRegular' },
    { path: '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-ExtraBold.ttf', family: 'KSMonoBold' },
  ];
  for (const fc of fontCandidates) {
    if (fs.existsSync(fc.path)) {
      try {
        GlobalFonts.registerFromPath(fc.path, fc.family);
      } catch {
        // Fallback to system default
      }
    }
  }
  fontsRegistered = true;
}

const FONT_HEAVY = 'KSBold, "Noto Sans", "DejaVu Sans", sans-serif';
const FONT_REG = 'KSRegular, "Noto Sans", "DejaVu Sans", sans-serif';
const FONT_MONO = 'KSMonoBold, "JetBrains Mono", monospace';
const INK = '#16110C';

// Deterministic LCG PRNG (public constants 1664525 / 1013904223 as documented in Tideframe ASSETS.md)
function makeRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

// Interleaved gradient noise dither (prevents smooth sky/gradient banding)
function interleavedNoise(x: number, y: number): number {
  const dot = 0.06711056 * x + 0.00583715 * y;
  const f1 = dot - Math.floor(dot);
  const v = 52.9829189 * f1;
  return v - Math.floor(v);
}

// Fitted ACES filmic tone-mapping curve (public approximation)
function acesChannel(x: number): number {
  const a = 2.51;
  const b = 0.03;
  const c = 2.43;
  const d = 0.59;
  const e = 0.14;
  return Math.max(0, Math.min(1, (x * (a * x + b)) / (x * (c * x + d) + e)));
}

interface ProceduralPatterns {
  plaster: any;
  wood: any;
  marble: any;
  dither: any;
}

function buildProceduralPatterns(mainCtx: any): ProceduralPatterns {
  // 1. Subtle brushed plaster grain
  const plasterCv = createCanvas(160, 160);
  const pCtx = plasterCv.getContext('2d');
  const rng = makeRand(4217);
  for (let i = 0; i < 1600; i++) {
    const x = rng() * 160;
    const y = rng() * 160;
    const a = 0.015 + rng() * 0.035;
    pCtx.fillStyle = rng() > 0.5 ? `rgba(255,250,235,${a})` : `rgba(40,30,18,${a})`;
    pCtx.fillRect(x, y, 2 + rng() * 4, 1 + rng() * 2);
  }

  // 2. Warm procedural woodgrain planks
  const woodCv = createCanvas(256, 128);
  const wCtx = woodCv.getContext('2d');
  for (let y = 0; y < 128; y += 2) {
    const wave = Math.sin(y * 0.19) * 0.5 + Math.sin(y * 0.53) * 0.3;
    wCtx.fillStyle = wave > 0 ? `rgba(255,220,175,${0.06 * wave})` : `rgba(28,15,6,${-0.08 * wave})`;
    wCtx.fillRect(0, y, 256, 2);
  }
  wCtx.strokeStyle = 'rgba(22,12,5,0.22)';
  wCtx.lineWidth = 1.5;
  wCtx.beginPath();
  wCtx.moveTo(0, 42); wCtx.lineTo(256, 42);
  wCtx.moveTo(0, 88); wCtx.lineTo(256, 88);
  wCtx.stroke();

  // 3. Soft veined marble countertop texture
  const marbleCv = createCanvas(256, 128);
  const mCtx = marbleCv.getContext('2d');
  mCtx.strokeStyle = 'rgba(90,98,94,0.16)';
  mCtx.lineWidth = 1.6;
  for (let v = 0; v < 7; v++) {
    let mx = rng() * 256;
    let my = 0;
    mCtx.beginPath();
    mCtx.moveTo(mx, my);
    while (my < 128) {
      my += 16;
      mx += (rng() - 0.5) * 42;
      mCtx.lineTo(mx, my);
    }
    mCtx.stroke();
  }

  // 4. Interleaved gradient noise dither tile (anti-banding cinema grain)
  const ditherCv = createCanvas(128, 128);
  const dCtx = ditherCv.getContext('2d');
  const img = dCtx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const n = interleavedNoise(x, y);
      const val = Math.round(acesChannel(0.35 + n * 0.35) * 255);
      const idx = (y * 128 + x) * 4;
      img.data[idx] = val;
      img.data[idx + 1] = val;
      img.data[idx + 2] = val;
      img.data[idx + 3] = 10; // very gentle anti-banding grain
    }
  }
  dCtx.putImageData(img, 0, 0);

  return {
    plaster: mainCtx.createPattern(plasterCv, 'repeat'),
    wood: mainCtx.createPattern(woodCv, 'repeat'),
    marble: mainCtx.createPattern(marbleCv, 'repeat'),
    dither: mainCtx.createPattern(ditherCv, 'repeat'),
  };
}

interface RoomLighting {
  lightDirX: number; // -1 key from left, +1 key from right
  rimColor: string;
  ambientTint: string;
  beamColor: string;
  dustColor: string;
}

function getRoomLighting(room: CartoonRoom): RoomLighting {
  if (room === 'boss_office') {
    return {
      lightDirX: 1,
      rimColor: '#FFC86B',
      ambientTint: '#111A28',
      beamColor: 'rgba(255,198,96,0.12)',
      dustColor: 'rgba(255,222,148,0.45)',
    };
  }
  if (room === 'bank_counter') {
    return {
      lightDirX: -1,
      rimColor: '#FFF1CC',
      ambientTint: '#152A26',
      beamColor: 'rgba(255,244,205,0.11)',
      dustColor: 'rgba(255,248,220,0.34)',
    };
  }
  if (room === 'street_plaza') {
    return {
      lightDirX: -1,
      rimColor: '#FFF5D6',
      ambientTint: '#253952',
      beamColor: 'rgba(255,248,210,0.14)',
      dustColor: 'rgba(255,252,235,0.38)',
    };
  }
  if (room === 'map_board') {
    return {
      lightDirX: -1,
      rimColor: '#FFE8B6',
      ambientTint: '#1F2D3D',
      beamColor: 'rgba(255,235,180,0.12)',
      dustColor: 'rgba(255,246,214,0.36)',
    };
  }
  if (room === 'control_room') {
    return {
      lightDirX: 1,
      rimColor: '#9AF5D4',
      ambientTint: '#101F1C',
      beamColor: 'rgba(245,158,11,0.11)',
      dustColor: 'rgba(255,220,160,0.32)',
    };
  }
  if (room === 'escape_border') {
    return {
      lightDirX: -1,
      rimColor: '#D6ECFF',
      ambientTint: '#182436',
      beamColor: 'rgba(215,238,255,0.16)',
      dustColor: 'rgba(255,255,255,0.65)',
    };
  }
  if (room === 'cell_bunker') {
    return {
      lightDirX: 0,
      rimColor: '#FFD990',
      ambientTint: '#12161C',
      beamColor: 'rgba(255,214,130,0.15)',
      dustColor: 'rgba(255,238,195,0.38)',
    };
  }
  if (room === 'training_void') {
    return {
      lightDirX: -1,
      rimColor: '#F59E0B',
      ambientTint: '#090D16',
      beamColor: 'rgba(245,158,11,0.14)',
      dustColor: 'rgba(253,224,71,0.42)',
    };
  }
  if (room === 'cosmic_orbit') {
    return {
      lightDirX: 1,
      rimColor: '#38BDF8',
      ambientTint: '#060914',
      beamColor: 'rgba(56,189,248,0.13)',
      dustColor: 'rgba(224,242,254,0.58)',
    };
  }
  if (room === 'lab_chamber') {
    return {
      lightDirX: -1,
      rimColor: '#22D3EE',
      ambientTint: '#09131C',
      beamColor: 'rgba(34,211,238,0.14)',
      dustColor: 'rgba(165,243,252,0.45)',
    };
  }
  if (room === 'horizon_dawn') {
    return {
      lightDirX: 0,
      rimColor: '#FDBA74',
      ambientTint: '#0D1322',
      beamColor: 'rgba(253,186,116,0.14)',
      dustColor: 'rgba(255,237,213,0.45)',
    };
  }
  if (room === 'archive_hall') {
    return {
      lightDirX: -1,
      rimColor: '#E2E8F0',
      ambientTint: '#0F131B',
      beamColor: 'rgba(226,232,240,0.12)',
      dustColor: 'rgba(255,244,214,0.42)',
    };
  }
  return {
    lightDirX: -1,
    rimColor: '#FFE8BA',
    ambientTint: '#1F2C38',
    beamColor: 'rgba(255,236,184,0.13)',
    dustColor: 'rgba(255,244,210,0.36)',
  };
}

export async function probeVideoFile(
  filePath: string,
  originalName: string,
  mimeType: string,
): Promise<SourceVideoMeta> {
  const stat = fs.statSync(filePath);
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);
  const data = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
    }>;
  };
  const vStream = data.streams?.find((s) => s.codec_type === 'video');
  const aStream = data.streams?.find((s) => s.codec_type === 'audio');
  let fps = 30;
  if (vStream?.r_frame_rate && vStream.r_frame_rate.includes('/')) {
    const [num, den] = vStream.r_frame_rate.split('/').map(Number);
    if (den > 0 && num > 0) fps = Math.round((num / den) * 10) / 10;
  }
  const durationSec = Math.max(0.5, Number.parseFloat(data.format?.duration ?? '10') || 10);
  return {
    originalName,
    mimeType,
    sizeBytes: stat.size,
    durationSec: Math.round(durationSec * 10) / 10,
    width: vStream?.width ?? 0,
    height: vStream?.height ?? 0,
    fps,
    hasAudio: Boolean(aStream),
  };
}

export async function extractKeyframes(params: {
  videoPath: string;
  durationSec: number;
  outDir: string;
  prefix: string;
  count?: number;
}): Promise<string[]> {
  const count = Math.max(2, Math.min(6, params.count ?? 4));
  const files: string[] = [];
  for (let i = 0; i < count; i++) {
    const ratio = (i + 0.5) / count;
    const ts = Math.max(0.1, Math.min(params.durationSec - 0.1, params.durationSec * ratio));
    const fileName = `${params.prefix}_kf_${i + 1}.jpg`;
    const outPath = path.resolve(params.outDir, fileName);
    try {
      await execFileAsync('ffmpeg', [
        '-y',
        '-ss',
        ts.toFixed(2),
        '-i',
        params.videoPath,
        '-frames:v',
        '1',
        '-vf',
        'scale=480:-2',
        '-q:v',
        '4',
        outPath,
      ]);
      if (fs.existsSync(outPath)) {
        files.push(fileName);
      }
    } catch {
      // Skip frame if seeking fails
    }
  }
  return files;
}

function roundRect(ctx: any, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawVolumetricAtmosphere(
  ctx: any,
  w: number,
  h: number,
  lighting: RoomLighting,
  tSec: number,
): void {
  // Diagonal volumetric key light beam sweeping softly across the stage
  ctx.save();
  const srcX = lighting.lightDirX < 0 ? w * 0.12 : w * 0.88;
  const dstX = lighting.lightDirX < 0 ? w * 0.58 : w * 0.42;
  const beamGrad = ctx.createLinearGradient(srcX, 0, dstX, h * 0.9);
  beamGrad.addColorStop(0, lighting.beamColor);
  beamGrad.addColorStop(0.65, lighting.beamColor.replace(/[\d.]+\)$/, '0.04)'));
  beamGrad.addColorStop(1, 'rgba(255,240,200,0)');
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(srcX - w * 0.16, -20);
  ctx.lineTo(srcX + w * 0.18, -20);
  ctx.lineTo(dstX + w * 0.34, h + 20);
  ctx.lineTo(dstX - w * 0.22, h + 20);
  ctx.closePath();
  ctx.fill();

  // Gently drifting dust motes illuminated inside the light beam
  ctx.fillStyle = lighting.dustColor;
  for (let i = 0; i < 18; i++) {
    const px = ((i * 173 + tSec * (8 + (i % 5) * 3)) % (w + 40)) - 20;
    const py = ((i * 97 + Math.sin(tSec * 0.65 + i) * 26 + h) % (h * 0.88));
    const r = 1.4 + (i % 3) * 0.9;
    const alpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(tSec * 1.4 + i * 2.1));
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawRoomBackground(
  ctx: any,
  room: CartoonRoom,
  w: number,
  h: number,
  shot: CartoonShot,
  palette: VideoPalette,
  tSec: number,
  patterns: ProceduralPatterns,
  lighting: RoomLighting,
): void {
  const isVertical = h > w;
  const floorY = h * (isVertical ? 0.77 : 0.78);

  if (room === 'office_desk') {
    ctx.fillStyle = palette.wallMain || '#D9C89E';
    ctx.fillRect(0, 0, w, h);

    // Subtle warm-to-cool atmospheric wall gradient
    const wg = ctx.createLinearGradient(0, 0, w, floorY);
    wg.addColorStop(0, 'rgba(255,248,220,0.3)');
    wg.addColorStop(0.55, 'rgba(200,175,120,0.05)');
    wg.addColorStop(1, 'rgba(28,45,58,0.22)');
    ctx.fillStyle = wg;
    ctx.fillRect(0, 0, w, floorY);

    if (patterns.plaster) {
      ctx.fillStyle = patterns.plaster;
      ctx.fillRect(0, 0, w, floorY);
    }

    // Architectural brass wall clock + warm pendant lamp on upper office wall
    const clkX = w * 0.5;
    const clkY = isVertical ? h * 0.25 : h * 0.21;
    const clkR = isVertical ? 66 : 54;
    ctx.fillStyle = 'rgba(20,14,8,0.2)';
    ctx.beginPath();
    ctx.arc(clkX + 6, clkY + 8, clkR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FAF5E6';
    ctx.strokeStyle = '#9C7A32';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(clkX, clkY, clkR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(clkX + Math.cos(a) * (clkR - 14), clkY + Math.sin(a) * (clkR - 14));
      ctx.lineTo(clkX + Math.cos(a) * (clkR - 7), clkY + Math.sin(a) * (clkR - 7));
      ctx.stroke();
    }
    const minAng = tSec * 0.08 - Math.PI / 2;
    const hrAng = tSec * 0.006 - Math.PI / 3;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(clkX, clkY);
    ctx.lineTo(clkX + Math.cos(hrAng) * (clkR * 0.45), clkY + Math.sin(hrAng) * (clkR * 0.45));
    ctx.stroke();
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(clkX, clkY);
    ctx.lineTo(clkX + Math.cos(minAng) * (clkR * 0.7), clkY + Math.sin(minAng) * (clkR * 0.7));
    ctx.stroke();

    if (isVertical) {
      const lampY = h * 0.1;
      const cone = ctx.createRadialGradient(w * 0.5, lampY + 12, 16, w * 0.5, h * 0.38, w * 0.76);
      cone.addColorStop(0, 'rgba(255,232,168,0.28)');
      cone.addColorStop(1, 'rgba(255,232,168,0)');
      ctx.fillStyle = cone;
      ctx.fillRect(0, lampY, w, h * 0.56);

      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, -20);
      ctx.lineTo(w * 0.5, lampY - 26);
      ctx.stroke();
      ctx.fillStyle = '#234F43';
      ctx.beginPath();
      ctx.moveTo(w * 0.5 - 64, lampY + 8);
      ctx.quadraticCurveTo(w * 0.5, lampY - 52, w * 0.5 + 64, lampY + 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FDE68A';
      ctx.beginPath();
      ctx.arc(w * 0.5, lampY + 10, 14, 0, Math.PI);
      ctx.fill();
    }

    // Framed picture peeking on left with soft drop shadow
    ctx.fillStyle = 'rgba(20,14,8,0.22)';
    ctx.fillRect(-10, h * 0.14 + 10, isVertical ? 98 : 164, isVertical ? 234 : 184);
    ctx.fillStyle = '#5B3A24';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.fillRect(-20, h * 0.14, isVertical ? 96 : 160, isVertical ? 230 : 180);
    ctx.strokeRect(-20, h * 0.14, isVertical ? 96 : 160, isVertical ? 230 : 180);
    ctx.fillStyle = '#E8DCC0';
    ctx.fillRect(-10, h * 0.14 + 14, isVertical ? 72 : 136, isVertical ? 202 : 152);

    if (!isVertical) {
      ctx.fillStyle = 'rgba(20,14,8,0.2)';
      ctx.fillRect(w - 250, h * 0.14 + 10, 190, 210);
      ctx.fillStyle = '#F7F1E2';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4;
      ctx.fillRect(w - 260, h * 0.14, 190, 210);
      ctx.strokeRect(w - 260, h * 0.14, 190, 210);
      ctx.fillStyle = palette.posterAccent || '#D94B43';
      ctx.fillRect(w - 260, h * 0.14, 190, 46);
      ctx.strokeRect(w - 260, h * 0.14, 190, 46);
    }

    // Emerald-teal paneled wainscoting with depth shading
    const wainY = h * 0.52;
    const wainGrad = ctx.createLinearGradient(0, wainY, 0, h);
    wainGrad.addColorStop(0, '#2B5E50');
    wainGrad.addColorStop(1, '#143028');
    ctx.fillStyle = wainGrad;
    ctx.fillRect(0, wainY, w, h - wainY);
    // Vertical architectural molding recesses
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 3;
    for (let x = 80; x < w; x += 140) {
      ctx.strokeRect(x, wainY + 26, 108, h * 0.16);
    }
    ctx.fillStyle = '#18372E';
    ctx.fillRect(0, wainY, w, 12);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, wainY);
    ctx.lineTo(w, wainY);
    ctx.stroke();

    // Wooden desk surface behind character with procedural woodgrain
    const deskY = h * 0.59;
    ctx.fillStyle = '#8C5B36';
    ctx.fillRect(0, deskY, w, h - deskY);
    if (patterns.wood) {
      ctx.fillStyle = patterns.wood;
      ctx.fillRect(0, deskY, w, h - deskY);
    }
    ctx.fillStyle = '#6E4527';
    ctx.fillRect(0, deskY, w, 18);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, deskY);
    ctx.lineTo(w, deskY);
    ctx.stroke();

    // Contact shadow + printer on left desk
    const prX = isVertical ? 54 : 110;
    ctx.fillStyle = 'rgba(18,12,6,0.34)';
    ctx.beginPath();
    ctx.ellipse(prX + 68, deskY + 4, 78, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#E5E1D6';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.5;
    roundRect(ctx, prX, deskY - 96, 136, 98, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#9CA3AF';
    ctx.fillRect(prX + 20, deskY - 68, 96, 16);
    ctx.strokeRect(prX + 20, deskY - 68, 96, 16);
    ctx.fillStyle = '#1F2937';
    ctx.fillRect(prX + 28, deskY - 36, 80, 12);

    // Colorful upright books with contact shadow
    const bx = isVertical ? w - 125 : w - 190;
    ctx.fillStyle = 'rgba(18,12,6,0.32)';
    ctx.beginPath();
    ctx.ellipse(bx + 50, deskY + 4, 62, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    const colors = ['#2A8C72', '#D94B43', '#3E6899'];
    colors.forEach((c, idx) => {
      ctx.fillStyle = c;
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      ctx.fillRect(bx + idx * 34, deskY - 118 + idx * 8, 30, 118 - idx * 8);
      ctx.strokeRect(bx + idx * 34, deskY - 118 + idx * 8, 30, 118 - idx * 8);
    });
  } else if (room === 'agency_wall') {
    ctx.fillStyle = palette.wallMain || '#EFE5C8';
    ctx.fillRect(0, 0, w, h);

    const wg = ctx.createLinearGradient(0, 0, w, floorY);
    wg.addColorStop(0, 'rgba(255,250,232,0.34)');
    wg.addColorStop(1, 'rgba(30,45,58,0.16)');
    ctx.fillStyle = wg;
    ctx.fillRect(0, 0, w, floorY);

    if (patterns.plaster) {
      ctx.fillStyle = patterns.plaster;
      ctx.fillRect(0, 0, w, floorY);
    }

    // Warm perspective tiled floor with subtle glossy sheen reflection
    const flGrad = ctx.createLinearGradient(0, floorY, 0, h);
    flGrad.addColorStop(0, '#C7B482');
    flGrad.addColorStop(0.28, '#DBC99A');
    flGrad.addColorStop(1, '#AE9A69');
    ctx.fillStyle = flGrad;
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = 'rgba(27,21,16,0.16)';
    ctx.lineWidth = 2.4;
    for (let tx = -w; tx < w * 2; tx += 110) {
      ctx.beginPath();
      ctx.moveTo(tx, floorY);
      ctx.lineTo(tx - 160, h);
      ctx.stroke();
    }
    // Horizontal reflection highlight strip along floor edge
    const refGrad = ctx.createLinearGradient(0, floorY, 0, floorY + 75);
    refGrad.addColorStop(0, 'rgba(255,248,225,0.22)');
    refGrad.addColorStop(1, 'rgba(255,248,225,0)');
    ctx.fillStyle = refGrad;
    ctx.fillRect(0, floorY, w, 75);

    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(w, floorY);
    ctx.stroke();

    // Giant framed poster with grounded wall shadow
    const pW = isVertical ? w * 0.72 : w * 0.56;
    const pH = isVertical ? h * 0.39 : h * 0.54;
    const pX = isVertical ? 20 : 54;
    const pY = isVertical ? h * 0.06 : h * 0.09;

    ctx.fillStyle = 'rgba(20,16,10,0.2)';
    ctx.fillRect(pX + 12, pY + 14, pW, pH);
    ctx.fillStyle = palette.posterBg || '#FAF4E4';
    ctx.strokeStyle = '#2B3644';
    ctx.lineWidth = 8;
    ctx.fillRect(pX, pY, pW, pH);
    ctx.strokeRect(pX, pY, pW, pH);

    ctx.fillStyle = palette.posterAccent || '#D94B43';
    ctx.fillRect(pX, pY, pW, pH * 0.14);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${isVertical ? 27 : 30}px ${FONT_HEAVY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ÖZEL FIRSAT', pX + pW / 2, pY + pH * 0.07);

    const icX = pX + 24;
    const icY = pY + pH * 0.21;
    const icS = isVertical ? 148 : 170;
    ctx.fillStyle = '#D5DFCB';
    ctx.fillRect(icX, icY, icS, icS * 0.92);
    ctx.fillStyle = '#F2CA4E';
    ctx.beginPath();
    ctx.arc(icX + icS * 0.7, icY + icS * 0.24, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#536D75';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.fillRect(icX + 18, icY + icS * 0.34, icS * 0.56, icS * 0.58);
    ctx.strokeRect(icX + 18, icY + icS * 0.34, icS * 0.56, icS * 0.58);
    ctx.fillStyle = '#A8D2D4';
    ctx.fillRect(icX + 32, icY + icS * 0.44, icS * 0.2, icS * 0.3);
    ctx.strokeRect(icX + 32, icY + icS * 0.44, icS * 0.2, icS * 0.3);
    ctx.fillStyle = '#2B3644';
    ctx.fillRect(icX + 58, icY + icS * 0.68, icS * 0.14, icS * 0.24);
    ctx.fillStyle = '#5D9158';
    ctx.beginPath();
    ctx.arc(icX + icS * 0.82, icY + icS * 0.64, 23, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    const titleX = icX + icS + 20;
    const titleW = pX + pW - titleX - 18;
    ctx.fillStyle = '#2B3644';
    ctx.font = `700 ${isVertical ? 30 : 36}px ${FONT_HEAVY}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText((shot.wallPosterTitle || 'DEV TEKLİF').toLocaleUpperCase('tr-TR'), titleX, icY + 4, Math.max(80, titleW));

    ctx.fillStyle = palette.posterAccent || '#E04D43';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.font = `700 ${isVertical ? 94 : 112}px ${FONT_HEAVY}`;
    const bigTxt = (shot.wallPosterBigText || '10 GB').toLocaleUpperCase('tr-TR');
    ctx.strokeText(bigTxt, titleX - 2, icY + 54, Math.max(100, titleW));
    ctx.fillText(bigTxt, titleX - 2, icY + 54, Math.max(100, titleW));

    ctx.fillStyle = '#52606D';
    ctx.font = `600 ${isVertical ? 22 : 24}px ${FONT_HEAVY}`;
    ctx.textAlign = 'left';
    ctx.fillText('RESMİ KAYIT · HEMEN TESLİM', icX, pY + pH * 0.68, pW - 48);

    ctx.fillStyle = '#253342';
    ctx.fillRect(pX, pY + pH * 0.80, pW, pH * 0.20);
    ctx.fillStyle = '#F5BA41';
    ctx.font = `700 ${isVertical ? 26 : 28}px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('0212 · MERKEZ HATTI', pX + pW / 2, pY + pH * 0.90);

    const bX = pX + pW + 24;
    const bW = w - bX + 16;
    if (bW > 80) {
      ctx.fillStyle = 'rgba(20,16,10,0.18)';
      ctx.fillRect(bX + 8, 32, bW, floorY - 36);
      ctx.fillStyle = '#E4BA7E';
      ctx.strokeStyle = '#1D2939';
      ctx.lineWidth = 8;
      ctx.fillRect(bX, 24, bW, floorY - 36);
      ctx.strokeRect(bX, 24, bW, floorY - 36);

      const labels =
        shot.wallBoardLabels && shot.wallBoardLabels.length > 0
          ? shot.wallBoardLabels
          : ['FIRSAT', 'TEKLİF', 'YENİ', 'ACİL'];

      const cols = bW > 240 ? 2 : 1;
      const cardW = Math.min(130, (bW - 36) / cols);
      const cardH = 148;
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < cols; c++) {
          const cx = bX + 18 + c * (cardW + 14);
          const cy = 62 + r * (cardH + 22);
          if (cy + cardH > floorY - 40) continue;
          const isGreen = (r + c) % 2 === 1;
          ctx.fillStyle = '#FBF7EA';
          ctx.strokeStyle = '#2B3644';
          ctx.lineWidth = 3;
          ctx.fillRect(cx, cy, cardW, cardH);
          ctx.strokeRect(cx, cy, cardW, cardH);
          ctx.fillStyle = isGreen ? '#2E8B57' : '#D94B43';
          ctx.fillRect(cx, cy, cardW, 24);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `700 13px ${FONT_HEAVY}`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(labels[(r * cols + c) % labels.length].slice(0, 10).toLocaleUpperCase('tr-TR'), cx + cardW / 2, cy + 12);
          ctx.strokeStyle = '#374151';
          ctx.lineWidth = 2.5;
          ctx.strokeRect(cx + cardW * 0.28, cy + 48, cardW * 0.44, 40);
          ctx.beginPath();
          ctx.moveTo(cx + cardW * 0.24, cy + 50);
          ctx.lineTo(cx + cardW * 0.5, cy + 32);
          ctx.lineTo(cx + cardW * 0.76, cy + 50);
          ctx.stroke();
          ctx.fillStyle = '#9CA3AF';
          ctx.fillRect(cx + 14, cy + 104, cardW - 28, 7);
          ctx.fillRect(cx + 14, cy + 120, cardW * 0.55, 7);
        }
      }
    }
  } else if (room === 'bank_counter') {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
    bgGrad.addColorStop(0, '#DFDCCB');
    bgGrad.addColorStop(1, '#BEB9A6');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);
    if (patterns.plaster) {
      ctx.fillStyle = patterns.plaster;
      ctx.fillRect(0, 0, w, h);
    }

    const upperBand = h * 0.36;
    const upGrad = ctx.createLinearGradient(0, 0, 0, upperBand);
    upGrad.addColorStop(0, '#184035');
    upGrad.addColorStop(1, '#24584A');
    ctx.fillStyle = upGrad;
    ctx.fillRect(0, 0, w, upperBand);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, upperBand);
    ctx.lineTo(w, upperBand);
    ctx.stroke();

    // Brass-framed digital queue monitor with subtle bloom
    const mW = isVertical ? w * 0.74 : w * 0.52;
    const mH = isVertical ? 148 : 126;
    const mX = (w - mW) / 2;
    const mY = h * 0.08;
    const glow = ctx.createRadialGradient(w / 2, mY + mH / 2, 20, w / 2, mY + mH / 2, mW * 0.72);
    glow.addColorStop(0, 'rgba(250,204,21,0.18)');
    glow.addColorStop(1, 'rgba(250,204,21,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, upperBand);

    ctx.fillStyle = '#12191C';
    ctx.strokeStyle = '#C9A24B';
    ctx.lineWidth = 6;
    roundRect(ctx, mX, mY, mW, mH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FACC15';
    ctx.font = `700 ${isVertical ? 22 : 20}px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((shot.wallPosterTitle || 'DURUM EKRANI').toLocaleUpperCase('tr-TR'), w / 2, mY + mH * 0.32, mW - 36);

    ctx.fillStyle = '#EF4444';
    ctx.font = `700 ${isVertical ? 48 : 42}px ${FONT_MONO}`;
    ctx.fillText((shot.wallPosterBigText || 'YETERSİZ').toLocaleUpperCase('tr-TR'), w / 2, mY + mH * 0.68, mW - 36);

    // Veined marble bank counter desk with reflection sheen
    const counterY = h * 0.63;
    ctx.fillStyle = '#265347';
    ctx.fillRect(0, counterY, w, h - counterY);
    ctx.fillStyle = '#EFE9D8';
    ctx.fillRect(0, counterY, w, 24);
    if (patterns.marble) {
      ctx.fillStyle = patterns.marble;
      ctx.fillRect(0, counterY, w, 24);
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.strokeRect(-4, counterY, w + 8, 24);

    // Metallic brass teller plaque
    const plGrad = ctx.createLinearGradient(w * 0.1, counterY - 28, w * 0.1 + 128, counterY);
    plGrad.addColorStop(0, '#E8C66D');
    plGrad.addColorStop(1, '#9E7B2C');
    ctx.fillStyle = plGrad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.fillRect(w * 0.1, counterY - 28, 128, 28);
    ctx.strokeRect(w * 0.1, counterY - 28, 128, 28);
  } else if (room === 'boss_office') {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#141D28');
    bg.addColorStop(0.58, '#1B2633');
    bg.addColorStop(1, '#0B0F15');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Panoramic twilight window with horizon atmospheric haze
    const winX = isVertical ? 60 : 120;
    const winW = w - winX * 2;
    const winH = h * 0.44;
    const winY = h * 0.08;
    const skyGrad = ctx.createLinearGradient(0, winY, 0, winY + winH);
    skyGrad.addColorStop(0, '#1A2738');
    skyGrad.addColorStop(0.62, '#2B4058');
    skyGrad.addColorStop(1, '#58514A');
    ctx.fillStyle = skyGrad;
    ctx.strokeStyle = '#090C11';
    ctx.lineWidth = 8;
    ctx.fillRect(winX, winY, winW, winH);
    ctx.strokeRect(winX, winY, winW, winH);

    // Distant city silhouettes softened by horizon fog
    for (let i = 0; i < 9; i++) {
      const bw = winW / 7.5;
      const bh = 86 + ((i * 53) % 148);
      const bx = winX + i * bw * 0.86;
      const by = winY + winH - bh;
      ctx.fillStyle = i % 2 === 0 ? '#121A24' : '#182330';
      ctx.fillRect(bx, by, bw * 0.84, bh);
      ctx.fillStyle = i % 2 === 0 ? '#F5BA41' : '#FFE08A';
      for (let wy = by + 16; wy < winY + winH - 18; wy += 24) {
        if ((i + wy) % 3 !== 0) {
          ctx.fillRect(bx + 12, wy, 10, 12);
          ctx.fillRect(bx + 32, wy, 10, 12);
        }
      }
    }

    // Venetian blind shadow lines
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = winY; y < winY + winH; y += 22) {
      ctx.fillRect(winX, y, winW, 5);
    }

    // Warm overhead rim spotlight glow
    const spot = ctx.createRadialGradient(w * 0.6, h * 0.25, 20, w / 2, h * 0.45, Math.max(w, h) * 0.62);
    spot.addColorStop(0, 'rgba(255,198,92,0.24)');
    spot.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, w, h);

    // Dark mahogany desk with woodgrain
    const deskY = h * 0.64;
    ctx.fillStyle = '#332018';
    ctx.fillRect(0, deskY, w, h - deskY);
    if (patterns.wood) {
      ctx.fillStyle = patterns.wood;
      ctx.fillRect(0, deskY, w, h - deskY);
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, deskY);
    ctx.lineTo(w, deskY);
    ctx.stroke();

    const lampPulse = 0.28 + Math.sin(tSec * 2.1) * 0.04;
    const lamp = ctx.createRadialGradient(w * 0.82, deskY - 40, 8, w * 0.82, deskY - 40, 180);
    lamp.addColorStop(0, `rgba(255,198,86,${lampPulse})`);
    lamp.addColorStop(1, 'rgba(255,198,86,0)');
    ctx.fillStyle = lamp;
    ctx.fillRect(w * 0.45, deskY - 240, w * 0.55, 280);
  } else if (room === 'map_board') {
    // Blueprint / strategy mission wall with dashed red escape route & target markers
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#E8DEC3');
    bg.addColorStop(1, '#CFC19E');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    if (patterns.plaster) {
      ctx.fillStyle = patterns.plaster;
      ctx.fillRect(0, 0, w, h);
    }

    // Cork/blueprint board frame
    const bX = isVertical ? 36 : 90;
    const bW = w - bX * 2;
    const bY = h * 0.08;
    const bH = h * (isVertical ? 0.48 : 0.54);
    ctx.fillStyle = 'rgba(20,16,10,0.22)';
    ctx.fillRect(bX + 10, bY + 12, bW, bH);
    ctx.fillStyle = '#18324A';
    ctx.strokeStyle = '#5C3C24';
    ctx.lineWidth = 10;
    ctx.fillRect(bX, bY, bW, bH);
    ctx.strokeRect(bX, bY, bW, bH);

    // Subtle blueprint coordinate grid
    ctx.strokeStyle = 'rgba(148,197,255,0.16)';
    ctx.lineWidth = 1.5;
    for (let gx = bX + 36; gx < bX + bW; gx += 48) {
      ctx.beginPath(); ctx.moveTo(gx, bY); ctx.lineTo(gx, bY + bH); ctx.stroke();
    }
    for (let gy = bY + 36; gy < bY + bH; gy += 48) {
      ctx.beginPath(); ctx.moveTo(bX, gy); ctx.lineTo(bX + bW, gy); ctx.stroke();
    }

    // Header label on board
    ctx.fillStyle = '#FACC15';
    ctx.font = `700 ${isVertical ? 28 : 26}px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText((shot.wallPosterTitle || 'OPERASYON PLANI').toLocaleUpperCase('tr-TR'), w / 2, bY + 20, bW - 40);

    // Dashed animated red escape route curve (kept in clear upper-mid band above stickman heads)
    ctx.save();
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = 6;
    ctx.setLineDash([16, 12]);
    ctx.lineDashOffset = -tSec * 42;
    const p1x = bX + bW * 0.14;
    const p1y = bY + bH * (isVertical ? 0.56 : 0.44);
    const p2x = bX + bW * 0.84;
    const p2y = bY + bH * (isVertical ? 0.34 : 0.28);
    ctx.beginPath();
    ctx.moveTo(p1x, p1y);
    ctx.bezierCurveTo(
      bX + bW * 0.36,
      bY + bH * (isVertical ? 0.24 : 0.16),
      bX + bW * 0.62,
      bY + bH * (isVertical ? 0.60 : 0.50),
      p2x,
      p2y,
    );
    ctx.stroke();
    ctx.restore();

    // Target pins
    ctx.fillStyle = '#22C55E';
    ctx.beginPath(); ctx.arc(p1x, p1y, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#EF4444';
    ctx.beginPath(); ctx.arc(p2x, p2y, 14 + Math.sin(tSec * 6) * 3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(p2x, p2y, 24, 0, Math.PI * 2); ctx.stroke();

    // Big bold mission metric tag placed cleanly under the board title (clear of character heads)
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${isVertical ? 54 : 46}px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText((shot.wallPosterBigText || 'PLAN A').toLocaleUpperCase('tr-TR'), w / 2, bY + 62, bW - 40);

    // Ground floor
    ctx.fillStyle = '#B8A885';
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, floorY); ctx.lineTo(w, floorY); ctx.stroke();
  } else if (room === 'control_room') {
    // Chernobyl / industrial crisis control room with glowing alert screen & gauges
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#1C2629');
    bg.addColorStop(1, '#101618');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Caution hazard stripe band
    const hzY = h * 0.48;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, hzY, w, 26);
    ctx.clip();
    for (let sx = -40; sx < w + 60; sx += 44) {
      ctx.fillStyle = '#EAB308';
      ctx.beginPath();
      ctx.moveTo(sx, hzY); ctx.lineTo(sx + 22, hzY); ctx.lineTo(sx + 4, hzY + 26); ctx.lineTo(sx - 18, hzY + 26);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    // Alert monitor
    const mW = isVertical ? w * 0.8 : w * 0.56;
    const mH = isVertical ? 230 : 185;
    const mX = (w - mW) / 2;
    const mY = h * 0.08;
    const alertPulse = 0.24 + 0.14 * Math.sin(tSec * 7);
    const glow = ctx.createRadialGradient(w / 2, mY + mH / 2, 20, w / 2, mY + mH / 2, mW * 0.72);
    glow.addColorStop(0, `rgba(239,68,68,${alertPulse.toFixed(3)})`);
    glow.addColorStop(1, 'rgba(239,68,68,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h * 0.5);

    ctx.fillStyle = '#0B1113';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 8;
    roundRect(ctx, mX, mY, mW, mH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FACC15';
    ctx.font = `700 ${isVertical ? 24 : 22}px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((shot.wallPosterTitle || 'REAKTÖR DURUMU').toLocaleUpperCase('tr-TR'), w / 2, mY + mH * 0.28, mW - 36);

    ctx.fillStyle = '#EF4444';
    ctx.font = `700 ${isVertical ? 60 : 54}px ${FONT_MONO}`;
    ctx.fillText((shot.wallPosterBigText || 'KRİTİK').toLocaleUpperCase('tr-TR'), w / 2, mY + mH * 0.65, mW - 36);

    // Console bank lights
    const cY = h * 0.54;
    ctx.fillStyle = '#243036';
    ctx.fillRect(0, cY, w, h - cY);
    for (let i = 0; i < 8; i++) {
      const lx = (w / 9) * (i + 1);
      const isLit = (Math.floor(tSec * 4) + i) % 3 !== 0;
      ctx.fillStyle = i % 3 === 0 ? (isLit ? '#EF4444' : '#7F1D1D') : i % 2 === 0 ? '#22C55E' : '#FACC15';
      ctx.beginPath(); ctx.arc(lx, cY + 34, 9, 0, Math.PI * 2); ctx.fill();
    }
  } else if (room === 'escape_border') {
    // Atmospheric snowy mountain border crossing with watchtower searchlight & fence
    const sky = ctx.createLinearGradient(0, 0, 0, floorY);
    sky.addColorStop(0, '#0F1A2C');
    sky.addColorStop(0.55, '#263B57');
    sky.addColorStop(1, '#617C96');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, floorY);

    // Snowy mountain peaks
    ctx.fillStyle = '#1B2A3E';
    ctx.beginPath();
    ctx.moveTo(-20, floorY);
    ctx.lineTo(w * 0.22, h * 0.34);
    ctx.lineTo(w * 0.48, floorY);
    ctx.lineTo(w * 0.72, h * 0.29);
    ctx.lineTo(w + 20, floorY);
    ctx.closePath();
    ctx.fill();

    // Sweeping searchlight beam from left watchtower
    const swX = w * 0.52 + Math.sin(tSec * 1.1) * w * 0.32;
    const beam = ctx.createLinearGradient(w * 0.08, h * 0.24, swX, floorY);
    beam.addColorStop(0, 'rgba(255,248,210,0.42)');
    beam.addColorStop(1, 'rgba(255,248,210,0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(w * 0.08, h * 0.24);
    ctx.lineTo(swX - 110, floorY);
    ctx.lineTo(swX + 110, floorY);
    ctx.closePath();
    ctx.fill();

    // Barbed border wire posts
    ctx.strokeStyle = 'rgba(15,20,28,0.75)';
    ctx.lineWidth = 4;
    for (let px = 60; px < w; px += 140) {
      ctx.beginPath(); ctx.moveTo(px, floorY - 170); ctx.lineTo(px, floorY); ctx.stroke();
    }
    ctx.lineWidth = 2.2;
    for (let wy = floorY - 160; wy < floorY - 20; wy += 36) {
      ctx.beginPath(); ctx.moveTo(0, wy); ctx.lineTo(w, wy); ctx.stroke();
    }

    // Snow bank ground
    const snGrad = ctx.createLinearGradient(0, floorY, 0, h);
    snGrad.addColorStop(0, '#E8EFF5');
    snGrad.addColorStop(1, '#B8C6D6');
    ctx.fillStyle = snGrad;
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = INK; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, floorY); ctx.lineTo(w, floorY); ctx.stroke();

    // Falling snow particles
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (let i = 0; i < 28; i++) {
      const fx = ((i * 113 + tSec * (28 + (i % 4) * 10)) % (w + 20)) - 10;
      const fy = ((i * 71 + tSec * (62 + (i % 5) * 18)) % (h + 20)) - 10;
      ctx.beginPath(); ctx.arc(fx, fy, 1.8 + (i % 3) * 1.1, 0, Math.PI * 2); ctx.fill();
    }
  } else if (room === 'cell_bunker') {
    // Moody concrete bunker/escape cell with hanging bulb spotlight cone & bolted door
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#1B1F24');
    bg.addColorStop(1, '#0F1216');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    if (patterns.plaster) {
      ctx.fillStyle = patterns.plaster;
      ctx.fillRect(0, 0, w, h);
    }

    // Hanging bare bulb spotlight cone
    const bSway = Math.sin(tSec * 1.5) * 10;
    const bulbX = w * 0.5 + bSway;
    const bulbY = h * 0.14;
    const cone = ctx.createRadialGradient(bulbX, bulbY, 10, bulbX, h * 0.45, Math.max(w, h) * 0.56);
    cone.addColorStop(0, 'rgba(255,220,140,0.34)');
    cone.addColorStop(1, 'rgba(255,220,140,0)');
    ctx.fillStyle = cone;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = '#090B0E'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(w * 0.5, -10); ctx.lineTo(bulbX, bulbY - 12); ctx.stroke();
    ctx.fillStyle = '#FDE68A';
    ctx.beginPath(); ctx.arc(bulbX, bulbY, 13, 0, Math.PI * 2); ctx.fill();

    // Heavy metallic bunker door
    const dW = isVertical ? 230 : 210;
    const dH = h * 0.44;
    const dX = w * 0.5 - dW / 2;
    const dY = floorY - dH;
    ctx.fillStyle = '#2B323B';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    ctx.fillRect(dX, dY, dW, dH);
    ctx.strokeRect(dX, dY, dW, dH);
    // Steel bars window
    ctx.fillStyle = '#0E141B';
    ctx.fillRect(dX + 42, dY + 46, dW - 84, 72);
    ctx.strokeStyle = '#64748B'; ctx.lineWidth = 4;
    for (let bx = dX + 64; bx < dX + dW - 50; bx += 28) {
      ctx.beginPath(); ctx.moveTo(bx, dY + 46); ctx.lineTo(bx, dY + 118); ctx.stroke();
    }

    // Wall countdown / tally text
    ctx.fillStyle = '#FACC15';
    ctx.font = `700 ${isVertical ? 38 : 34}px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((shot.wallPosterBigText || 'GÜN 12').toLocaleUpperCase('tr-TR'), w * 0.5, dY - 40, w - 80);

    // Concrete floor
    ctx.fillStyle = '#282E36';
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = INK; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, floorY); ctx.lineTo(w, floorY); ctx.stroke();
  } else if (room === 'training_void') {
    // @MikoIf dark moody endurance hall with perspective floor grid & overhead spotlight cone
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#070A12');
    bg.addColorStop(0.65, '#101624');
    bg.addColorStop(1, '#090D16');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Tall recessed wall monolith arches
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    const cols = isVertical ? 3 : 5;
    const span = w / cols;
    for (let i = 0; i < cols; i++) {
      ctx.fillRect(i * span + span * 0.14, h * 0.08, span * 0.72, floorY - h * 0.08);
    }

    // Dramatic overhead volumetric spotlight cone
    const cone = ctx.createLinearGradient(w / 2, 0, w / 2, floorY + 80);
    cone.addColorStop(0, 'rgba(245,158,11,0.28)');
    cone.addColorStop(0.55, 'rgba(245,158,11,0.09)');
    cone.addColorStop(1, 'rgba(245,158,11,0)');
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 58, 0);
    ctx.lineTo(w / 2 + 58, 0);
    ctx.lineTo(w / 2 + w * 0.34, floorY + 80);
    ctx.lineTo(w / 2 - w * 0.34, floorY + 80);
    ctx.closePath();
    ctx.fill();

    // Overhead endurance ring / sleek energy telemetry arc
    const ringR = isVertical ? 120 : 96;
    const ringY = h * (isVertical ? 0.25 : 0.23);
    ctx.save();
    ctx.strokeStyle = 'rgba(245,158,11,0.2)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(w / 2, ringY, ringR, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 5;
    const prog = 0.2 + ((Math.sin(tSec * 0.5) + 1) * 0.38);
    ctx.beginPath();
    ctx.arc(w / 2, ringY, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog);
    ctx.stroke();
    ctx.fillStyle = '#FDE68A';
    ctx.font = `700 ${isVertical ? 20 : 18}px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((shot.wallPosterTitle || 'DAYANIKLILIK').toLocaleUpperCase('tr-TR'), w / 2, ringY - 22, ringR * 1.65);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${isVertical ? 44 : 40}px ${FONT_MONO}`;
    ctx.fillText((shot.wallPosterBigText || 'YIL 01').toLocaleUpperCase('tr-TR'), w / 2, ringY + 18, ringR * 1.75);
    ctx.restore();

    // Perspective grid floor
    ctx.fillStyle = '#0D121D';
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = 'rgba(245,158,11,0.24)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, floorY); ctx.lineTo(w, floorY); ctx.stroke();
    ctx.strokeStyle = 'rgba(148,163,184,0.11)';
    ctx.lineWidth = 1.5;
    for (let i = -5; i <= 5; i++) {
      ctx.beginPath();
      ctx.moveTo(w / 2 + i * 70, floorY);
      ctx.lineTo(w / 2 + i * 210, h);
      ctx.stroke();
    }
    for (let r = 1; r <= 4; r++) {
      const gy = floorY + (h - floorY) * (r / 4) * (r / 4);
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    }

    // Floating warm amber dust motes
    for (let i = 0; i < 24; i++) {
      const px = ((i * 173 + tSec * (10 + (i % 4) * 5)) % (w + 40)) - 20;
      const py = (i * 97 + Math.sin(tSec * 0.8 + i) * 32) % Math.max(120, floorY);
      ctx.fillStyle = `rgba(253,224,71,${0.18 + (i % 3) * 0.14})`;
      ctx.beginPath(); ctx.arc(px, py, 2 + (i % 3), 0, Math.PI * 2); ctx.fill();
    }
  } else if (room === 'cosmic_orbit') {
    // Deep space atmosphere with curved illuminated planet arc & starfield parallax
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#040710');
    sky.addColorStop(0.65, '#081226');
    sky.addColorStop(1, '#0F2540');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Drifting starfield
    for (let i = 0; i < 58; i++) {
      const sx = ((i * 139 + tSec * (2 + (i % 3) * 1.5)) % w);
      const sy = (i * 79) % (h * 0.72);
      const twinkle = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(tSec * 1.6 + i * 2.1));
      ctx.fillStyle = `rgba(224,242,254,${twinkle.toFixed(2)})`;
      ctx.beginPath(); ctx.arc(sx, sy, 1 + (i % 3) * 0.7, 0, Math.PI * 2); ctx.fill();
    }

    // Glowing planet limb curve rising from bottom
    const pR = Math.max(w, h) * 1.15;
    const pCy = floorY + pR - (isVertical ? 90 : 70);
    const atmGlow = ctx.createRadialGradient(w / 2, pCy, pR - 20, w / 2, pCy, pR + 120);
    atmGlow.addColorStop(0, 'rgba(56,189,248,0.55)');
    atmGlow.addColorStop(0.3, 'rgba(56,189,248,0.16)');
    atmGlow.addColorStop(1, 'rgba(56,189,248,0)');
    ctx.fillStyle = atmGlow;
    ctx.beginPath(); ctx.arc(w / 2, pCy, pR + 120, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0B1628';
    ctx.beginPath(); ctx.arc(w / 2, pCy, pR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(125,211,252,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(w / 2, pCy, pR, Math.PI * 1.25, Math.PI * 1.75); ctx.stroke();

    // Minimalist orbital reticle badge in upper sky
    const rx = w / 2;
    const ry = h * (isVertical ? 0.24 : 0.24);
    ctx.strokeStyle = 'rgba(56,189,248,0.32)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.ellipse(rx, ry, isVertical ? 150 : 185, 58, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#7DD3FC';
    ctx.font = `700 ${isVertical ? 22 : 20}px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText((shot.wallPosterTitle || 'YÖRÜNGE VERİSİ').toLocaleUpperCase('tr-TR'), rx, ry - 18, 300);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${isVertical ? 46 : 42}px ${FONT_MONO}`;
    ctx.fillText((shot.wallPosterBigText || '100x G').toLocaleUpperCase('tr-TR'), rx, ry + 26, 320);
  } else if (room === 'lab_chamber') {
    // Moody cyan research/gravity chamber with glowing cylinder & animated sine telemetry
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#071119');
    bg.addColorStop(1, '#0C1B26');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle scientific grid
    ctx.strokeStyle = 'rgba(34,211,238,0.08)';
    ctx.lineWidth = 1.5;
    for (let x = 0; x < w; x += 64) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, floorY); ctx.stroke();
    }
    for (let y = 0; y < floorY; y += 64) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
    }

    // Center glowing stasis/gravity cylinder
    const cW = isVertical ? 220 : 280;
    const cX = (w - cW) / 2;
    const cY = h * (isVertical ? 0.25 : 0.34);
    const cH = floorY - cY;
    const cGlow = ctx.createLinearGradient(cX, cY, cX + cW, cY);
    cGlow.addColorStop(0, 'rgba(34,211,238,0.22)');
    cGlow.addColorStop(0.5, 'rgba(34,211,238,0.06)');
    cGlow.addColorStop(1, 'rgba(34,211,238,0.22)');
    ctx.fillStyle = cGlow;
    ctx.fillRect(cX, cY, cW, cH);
    ctx.strokeStyle = 'rgba(34,211,238,0.48)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(cX, cY, cW, cH);

    // Rising bubbles inside chamber
    for (let i = 0; i < 16; i++) {
      const bx = cX + 24 + ((i * 53) % Math.max(40, cW - 48));
      const by = floorY - (((tSec * (28 + (i % 4) * 9) + i * 67) % Math.max(80, cH - 20)));
      ctx.strokeStyle = 'rgba(165,243,252,0.42)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(bx, by, 3 + (i % 4), 0, Math.PI * 2); ctx.stroke();
    }

    // Live animated waveform readout bar above chamber
    const mW = isVertical ? 380 : 460;
    const mX = (w - mW) / 2;
    const mY = h * (isVertical ? 0.16 : 0.18);
    ctx.fillStyle = 'rgba(7,15,24,0.88)';
    ctx.strokeStyle = 'rgba(34,211,238,0.55)';
    ctx.lineWidth = 2;
    roundRect(ctx, mX, mY, mW, 96, 10);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(34,211,238,0.75)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let px = 0; px <= mW - 36; px += 6) {
      const wy = mY + 72 + Math.sin(px * 0.07 + tSec * 4.2) * 12;
      if (px === 0) ctx.moveTo(mX + 18 + px, wy);
      else ctx.lineTo(mX + 18 + px, wy);
    }
    ctx.stroke();

    ctx.fillStyle = '#67E8F9';
    ctx.font = `700 18px ${FONT_MONO}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText((shot.wallPosterTitle || 'LABORATUVAR').toLocaleUpperCase('tr-TR'), mX + 18, mY + 14, mW * 0.6);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 28px ${FONT_MONO}`;
    ctx.textAlign = 'right';
    ctx.fillText((shot.wallPosterBigText || '98.6%').toLocaleUpperCase('tr-TR'), mX + mW - 18, mY + 12, mW * 0.45);

    // Metallic floor
    ctx.fillStyle = '#0E1821';
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = 'rgba(34,211,238,0.45)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(0, floorY); ctx.lineTo(w, floorY); ctx.stroke();
  } else if (room === 'horizon_dawn') {
    // Misty atmospheric mountain ridge & glowing dawn halo
    const sky = ctx.createLinearGradient(0, 0, 0, floorY);
    sky.addColorStop(0, '#090D1A');
    sky.addColorStop(0.55, '#19223B');
    sky.addColorStop(0.85, '#4A2F3A');
    sky.addColorStop(1, '#A6543A');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, floorY);

    // Giant calm glowing sun/moon halo behind peaks
    const sunX = w / 2;
    const sunY = floorY - h * (isVertical ? 0.14 : 0.16);
    const halo = ctx.createRadialGradient(sunX, sunY, 20, sunX, sunY, isVertical ? 280 : 320);
    halo.addColorStop(0, 'rgba(255,237,213,0.92)');
    halo.addColorStop(0.28, 'rgba(253,186,116,0.42)');
    halo.addColorStop(1, 'rgba(253,186,116,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(sunX, sunY, isVertical ? 280 : 320, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FFF7ED';
    ctx.beginPath(); ctx.arc(sunX, sunY, isVertical ? 68 : 74, 0, Math.PI * 2); ctx.fill();

    // Distant hazy mountain range
    ctx.fillStyle = '#181E30';
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(w * 0.18, floorY - h * 0.24);
    ctx.lineTo(w * 0.36, floorY - h * 0.11);
    ctx.lineTo(w * 0.56, floorY - h * 0.27);
    ctx.lineTo(w * 0.78, floorY - h * 0.15);
    ctx.lineTo(w * 0.94, floorY - h * 0.22);
    ctx.lineTo(w, floorY - h * 0.1);
    ctx.lineTo(w, floorY);
    ctx.closePath();
    ctx.fill();

    // Foreground cliff floor
    ctx.fillStyle = '#090D16';
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = 'rgba(253,186,116,0.5)';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, floorY); ctx.lineTo(w, floorY); ctx.stroke();

    // Minimalist drifting mist streaks
    for (let i = 0; i < 6; i++) {
      const mx = ((i * 290 + tSec * (8 + i * 2)) % (w + 300)) - 150;
      const my = floorY - 30 - (i % 3) * 44;
      ctx.fillStyle = 'rgba(255,237,213,0.06)';
      roundRect(ctx, mx, my, 240, 22, 11);
      ctx.fill();
    }

    // Subtle poetic metric text near upper horizon safe zone
    ctx.fillStyle = 'rgba(255,237,213,0.85)';
    ctx.font = `700 ${isVertical ? 22 : 20}px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText((shot.wallPosterTitle || 'YENİ ŞAFAK').toLocaleUpperCase('tr-TR'), w / 2, h * (isVertical ? 0.18 : 0.21), w - 80);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${isVertical ? 52 : 44}px ${FONT_MONO}`;
    ctx.fillText((shot.wallPosterBigText || 'YIL 10').toLocaleUpperCase('tr-TR'), w / 2, h * (isVertical ? 0.24 : 0.28), w - 80);
  } else if (room === 'archive_hall') {
    // Tall moody monolith archive/library hall with slanted window beams & golden dust
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0B0F17');
    bg.addColorStop(1, '#151B27');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Tall monolithic pillars & glowing thin shelves
    const pCount = isVertical ? 4 : 6;
    const pSpan = w / pCount;
    for (let i = 0; i < pCount; i++) {
      const px = i * pSpan + pSpan * 0.16;
      const pw = pSpan * 0.68;
      ctx.fillStyle = '#0D121B';
      ctx.fillRect(px, h * 0.08, pw, floorY - h * 0.08);
      ctx.strokeStyle = 'rgba(226,232,240,0.08)';
      ctx.lineWidth = 2;
      ctx.strokeRect(px, h * 0.08, pw, floorY - h * 0.08);
      for (let sy = h * 0.16; sy < floorY - 24; sy += 46) {
        ctx.fillStyle = 'rgba(226,232,240,0.07)';
        ctx.fillRect(px + 10, sy, pw - 20, 6);
      }
    }

    // Slanted diagonal volumetric window beams
    for (let i = 0; i < 3; i++) {
      const bx = w * (0.14 + i * 0.3);
      const beam = ctx.createLinearGradient(bx, 0, bx + 180, floorY);
      beam.addColorStop(0, 'rgba(241,245,249,0.14)');
      beam.addColorStop(1, 'rgba(241,245,249,0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx + 90, 0);
      ctx.lineTo(bx + 260, floorY);
      ctx.lineTo(bx + 120, floorY);
      ctx.closePath();
      ctx.fill();
    }

    // Central luminous plaque
    const plW = isVertical ? 360 : 420;
    const plX = (w - plW) / 2;
    const plY = h * (isVertical ? 0.16 : 0.17);
    ctx.fillStyle = 'rgba(9,13,22,0.9)';
    ctx.strokeStyle = 'rgba(226,232,240,0.38)';
    ctx.lineWidth = 2;
    roundRect(ctx, plX, plY, plW, 92, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `700 18px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.fillText((shot.wallPosterTitle || 'ARŞİV KAYDI').toLocaleUpperCase('tr-TR'), w / 2, plY + 24, plW - 36);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 34px ${FONT_MONO}`;
    ctx.fillText((shot.wallPosterBigText || '1945').toLocaleUpperCase('tr-TR'), w / 2, plY + 62, plW - 36);

    // Polished slate floor
    ctx.fillStyle = '#0B0F17';
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = 'rgba(226,232,240,0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, floorY); ctx.lineTo(w, floorY); ctx.stroke();

    // Floating warm motes
    for (let i = 0; i < 20; i++) {
      const dx = (i * 157 + Math.sin(tSec * 0.5 + i) * 28) % w;
      const dy = (i * 89 + tSec * 7) % floorY;
      ctx.fillStyle = 'rgba(255,244,214,0.24)';
      ctx.beginPath(); ctx.arc(dx, dy, 1.8 + (i % 2), 0, Math.PI * 2); ctx.fill();
    }
  } else {
    // street_plaza — sunlit outdoor Turkish street with horizon fog
    const sky = ctx.createLinearGradient(0, 0, 0, floorY);
    sky.addColorStop(0, '#72B7DF');
    sky.addColorStop(0.55, '#B6DCED');
    sky.addColorStop(1, '#F6E5C0');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, floorY);

    // Distant hazy rooftop silhouettes for atmospheric depth
    ctx.fillStyle = 'rgba(130,155,172,0.28)';
    for (let i = 0; i < 8; i++) {
      const rw = w / 6;
      const rh = 110 + ((i * 47) % 100);
      ctx.fillRect(i * rw * 0.85 - 20, floorY - rh, rw, rh);
    }

    // Storefront awning stripes with subtle shadow beneath
    const awningH = h * 0.14;
    const stripeW = 58;
    for (let x = 0; x < w + stripeW; x += stripeW) {
      ctx.fillStyle = Math.floor(x / stripeW) % 2 === 0 ? '#D94B43' : '#FAF4E4';
      ctx.fillRect(x, 0, stripeW, awningH);
    }
    ctx.fillStyle = 'rgba(20,16,12,0.16)';
    ctx.fillRect(0, awningH, w, 26);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, awningH);
    ctx.lineTo(w, awningH);
    ctx.stroke();

    // Textured sidewalk with subtle curb highlight
    const swGrad = ctx.createLinearGradient(0, floorY, 0, h);
    swGrad.addColorStop(0, '#EBE1CA');
    swGrad.addColorStop(1, '#C9BCA0');
    ctx.fillStyle = swGrad;
    ctx.fillRect(0, floorY, w, h - floorY);
    if (patterns.plaster) {
      ctx.fillStyle = patterns.plaster;
      ctx.fillRect(0, floorY, w, h - floorY);
    }
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(w, floorY);
    ctx.stroke();
  }

  // Layer volumetric key light shafts & floating dust motes
  drawVolumetricAtmosphere(ctx, w, h, lighting, tSec);
}

function drawPhoneInsertScene(
  ctx: any,
  shot: CartoonShot,
  w: number,
  h: number,
  palette: VideoPalette,
  localSec: number,
): void {
  const bg = ctx.createRadialGradient(w / 2, h * 0.45, 40, w / 2, h * 0.45, Math.max(w, h) * 0.8);
  bg.addColorStop(0, palette.wallLower || '#295449');
  bg.addColorStop(1, '#0E1918');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle rotating radial energy rays
  ctx.save();
  ctx.translate(w / 2, h * 0.45);
  ctx.strokeStyle = 'rgba(255,245,210,0.08)';
  ctx.lineWidth = 10;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + localSec * 0.16;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 180, Math.sin(a) * 180);
    ctx.lineTo(Math.cos(a) * Math.max(w, h), Math.sin(a) * Math.max(w, h));
    ctx.stroke();
  }
  ctx.restore();

  const pop = Math.min(1, localSec / 0.28);
  const eased = 1 + 2.1 * Math.pow(pop - 1, 3) + 1.1 * Math.pow(pop - 1, 2);
  const scale = 0.86 + 0.14 * eased;
  const phW = h > w ? 430 : 390;
  const phH = h > w ? 690 : 510;

  ctx.save();
  ctx.translate(w / 2, h * 0.44);
  ctx.scale(scale, scale);
  ctx.rotate(-0.025 + Math.sin(localSec * 1.9) * 0.008);

  // Soft cast drop shadow beneath phone
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  roundRect(ctx, -phW / 2 + 16, -phH / 2 + 24, phW, phH, 44);
  ctx.fill();

  ctx.fillStyle = '#1C222B';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 8;
  roundRect(ctx, -phW / 2, -phH / 2, phW, phH, 42);
  ctx.fill();
  ctx.stroke();

  const pad = 22;
  ctx.fillStyle = '#FAF8F2';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  roundRect(ctx, -phW / 2 + pad, -phH / 2 + pad, phW - pad * 2, phH - pad * 2, 26);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#1E232A';
  roundRect(ctx, -60, -phH / 2 + pad + 10, 120, 22, 11);
  ctx.fill();

  ctx.fillStyle = '#1E4D40';
  roundRect(ctx, -phW / 2 + pad + 10, -phH / 2 + pad + 44, phW - pad * 2 - 20, 62, 14);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 24px ${FONT_HEAVY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((shot.phoneAppTitle || 'HESAP ÖZETİ').toLocaleUpperCase('tr-TR'), 0, -phH / 2 + pad + 75, phW - pad * 2 - 44);

  ctx.fillStyle = '#EBF5F0';
  ctx.strokeStyle = '#1E4D40';
  ctx.lineWidth = 3.5;
  roundRect(ctx, -phW / 2 + pad + 20, -100, phW - pad * 2 - 40, 160, 18);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#111827';
  ctx.font = `700 66px ${FONT_MONO}`;
  ctx.fillText((shot.phoneBigValue || shot.wallPosterBigText || '10 GB'), 0, -32, phW - pad * 2 - 64);

  ctx.fillStyle = '#4B5563';
  ctx.font = `600 20px ${FONT_REG}`;
  ctx.fillText((shot.phoneSubLine || 'Anlık bakiye doğrulandı'), 0, 28, phW - pad * 2 - 64);

  const isAlert =
    (shot.phoneStatusText || '').toLocaleLowerCase('tr-TR').includes('yetersiz') ||
    (shot.phoneStatusText || '').toLocaleLowerCase('tr-TR').includes('hata');
  ctx.fillStyle = isAlert ? '#DC2626' : '#16A34A';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.5;
  roundRect(ctx, -phW / 2 + pad + 34, 98, phW - pad * 2 - 68, 66, 14);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 24px ${FONT_HEAVY}`;
  ctx.fillText((shot.phoneStatusText || 'ONAYLANDI ✓').toLocaleUpperCase('tr-TR'), 0, 132, phW - pad * 2 - 92);

  // Subtle screen glass reflection stripe
  ctx.save();
  roundRect(ctx, -phW / 2 + pad, -phH / 2 + pad, phW - pad * 2, phH - pad * 2, 26);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.moveTo(-phW / 2, -phH / 2);
  ctx.lineTo(phW * 0.25, -phH / 2);
  ctx.lineTo(-phW / 2, phH * 0.35);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Gripping cartoon thumb & fingers
  ctx.fillStyle = '#EAB892';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  roundRect(ctx, -phW / 2 - 28, -40, 46, 128, 22);
  ctx.fill();
  ctx.stroke();
  for (let i = 0; i < 3; i++) {
    roundRect(ctx, phW / 2 - 14, -90 + i * 76, 48, 56, 22);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

interface WordSlot {
  raw: string;
  upper: string;
  start: number;
  end: number;
  isEmph: boolean;
}

function buildWordTimings(dialogue: string, emphasisWord: string, shotDur: number): WordSlot[] {
  const words = dialogue.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const emphClean = emphasisWord.trim().toLocaleLowerCase('tr-TR');

  // Weight each word's display time by character length + punctuation pause for natural rhythm
  const weights = words.map((wd) => {
    const cleanLen = Math.max(2, wd.replace(/[.,!?;:"'()]/g, '').length);
    const pauseBoost = /[,.!?;:]/.test(wd) ? 1.8 : 0;
    return cleanLen * 0.65 + 2.2 + pauseBoost;
  });
  const totalW = weights.reduce((a, b) => a + b, 0);
  const usableDur = Math.max(0.4, shotDur * 0.94);

  let cursor = 0.02;
  return words.map((wd, idx) => {
    const dur = (weights[idx] / totalW) * usableDur;
    const slot: WordSlot = {
      raw: wd,
      upper: wd.toLocaleUpperCase('tr-TR'),
      start: cursor,
      end: cursor + dur,
      isEmph:
        emphClean.length > 0 &&
        wd.replace(/[.,!?;:"'()]/g, '').toLocaleLowerCase('tr-TR') === emphClean,
    };
    cursor += dur;
    return slot;
  });
}

/**
 * Tideframe-spec readable ONE-WORD captions:
 * crisp sans-serif, proportional spoken timing, spring pop-in, dark ink border,
 * soft shadow, and high-contrast amber/gold highlight for emphasis words.
 */
function drawOneWordCaption(
  ctx: any,
  dialogue: string,
  emphasisWord: string,
  localSec: number,
  shotDur: number,
  w: number,
  h: number,
  palette: VideoPalette,
): { activeSlot: WordSlot | null; emphasisPulse: number } {
  const slots = buildWordTimings(dialogue, emphasisWord, shotDur);
  if (slots.length === 0) return { activeSlot: null, emphasisPulse: 0 };

  let activeSlot = slots.find((s) => localSec >= s.start && localSec < s.end);
  if (!activeSlot) {
    activeSlot = localSec < slots[0].start ? slots[0] : slots[slots.length - 1];
  }

  const wordLocal = Math.max(0, localSec - activeSlot.start);
  const wordDur = Math.max(0.12, activeSlot.end - activeSlot.start);
  const popP = Math.min(1, wordLocal / Math.min(0.11, wordDur * 0.45));
  // Smooth overshoot spring pop
  const popScale = 0.86 + 0.14 * (1 + 1.65 * Math.pow(popP - 1, 3) + 0.9 * Math.pow(popP - 1, 2));
  const emphasisPulse = activeSlot.isEmph ? Math.max(0, 1 - wordLocal / 0.28) : 0;

  const isVertical = h > w;
  const fontSize = isVertical ? 76 : 66;
  const capY = h * (isVertical ? 0.905 : 0.895);

  ctx.save();
  ctx.translate(w / 2, capY);
  ctx.scale(popScale, popScale);
  ctx.font = `700 ${fontSize}px ${FONT_HEAVY}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const text = activeSlot.upper;
  const measuredW = ctx.measureText(text).width;
  const maxW = w * 0.86;
  if (measuredW > maxW) {
    const shrink = maxW / measuredW;
    ctx.scale(shrink, shrink);
  }

  // Grounded soft drop shadow for legibility on bright walls
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.lineWidth = isVertical ? 22 : 18;
  ctx.strokeText(text, 0, 7);

  // Clean crisp dark stroke
  ctx.strokeStyle = palette.captionStroke || '#0E0B08';
  ctx.lineWidth = isVertical ? 17 : 14;
  ctx.strokeText(text, 0, 0);

  // Crisp pure white or bright golden emphasis word
  ctx.fillStyle = activeSlot.isEmph
    ? palette.captionHighlight || '#FFE04A'
    : palette.captionFill || '#FFFFFF';
  ctx.fillText(text, 0, 0);

  ctx.restore();
  return { activeSlot, emphasisPulse };
}

export async function renderProgrammaticVideo(params: {
  script: VideoScript;
  aspectRatio: AspectRatio;
  audio: CartoonAudioTrack;
  outputMp4Path: string;
  posterJpgPath: string;
  fps?: number;
  onProgress?: (currentFrame: number, totalFrames: number) => void;
}): Promise<OutputVideoMeta> {
  ensureFonts();
  const startedAt = Date.now();
  const fps = params.fps ?? 30;
  const isVertical = params.aspectRatio === '9:16';
  const width = isVertical ? 720 : 1280;
  const height = isVertical ? 1280 : 720;

  const shots = params.audio.updatedShots;
  const charMap = new Map<string, CartoonCharacter>(
    (params.script.characters ?? []).map((c) => [c.id, c]),
  );
  const allChars = params.script.characters ?? [];
  const palette = params.script.palette;

  const totalSec = Math.max(4, params.audio.durationSec);
  const totalFrames = Math.ceil(totalSec * fps);

  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const patterns = buildProceduralPatterns(ctx);

  const ffmpegArgs = [
    '-y',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-s',
    `${width}x${height}`,
    '-r',
    String(fps),
    '-i',
    'pipe:0',
    '-i',
    params.audio.wavPath,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-movflags',
    '+faststart',
    '-shortest',
    params.outputMp4Path,
  ];

  const ffmpegProc = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
  let stderrBuf = '';
  ffmpegProc.stderr?.on('data', (chunk: Buffer) => {
    stderrBuf += chunk.toString('utf-8');
    if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000);
  });

  const ffmpegDone = new Promise<void>((resolve, reject) => {
    ffmpegProc.on('error', reject);
    ffmpegProc.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg hata kodu ${code}: ${stderrBuf.slice(-400)}`));
    });
  });

  const posterFrameIdx = Math.min(totalFrames - 1, Math.round(fps * 0.9));

  for (let frameIdx = 0; frameIdx < totalFrames; frameIdx++) {
    const tSec = frameIdx / fps;
    let shotIdx = shots.findIndex((s) => tSec >= s.startSec && tSec < s.endSec);
    if (shotIdx < 0) shotIdx = shots.length - 1;
    const shot = shots[shotIdx];
    const localSec = Math.max(0, tSec - shot.startSec);
    const shotDur = Math.max(0.5, shot.endSec - shot.startSec);
    const u = Math.min(1, localSec / shotDur);
    const smoothU = u * u * (3 - 2 * u);
    const mouthOpen = params.audio.lipSyncEnvelope[frameIdx] ?? 0;

    // Pre-compute active one-word caption timing so puppet acting hits emphasis beats!
    const slots = buildWordTimings(shot.dialogue, shot.emphasisWord, shotDur);
    const activeSlot = slots.find((s) => localSec >= s.start && localSec < s.end) ?? slots[0];
    const emphasisPulse =
      activeSlot && activeSlot.isEmph
        ? Math.max(0, 1 - Math.max(0, localSec - activeSlot.start) / 0.28)
        : 0;

    ctx.clearRect(0, 0, width, height);

    if (shot.framing === 'phone_insert') {
      drawPhoneInsertScene(ctx, shot, width, height, palette, localSec);
    } else {
      const lighting = getRoomLighting(shot.room);
      // Continuous Tideframe camera travel: smooth push-in + subtle lateral dolly + gentle breathing sway
      const dirSign = shotIdx % 2 === 0 ? 1 : -1;
      const baseZoom = shot.framing === 'closeup_speaker' ? 1.2 : 1.01;
      const camZoom =
        baseZoom +
        smoothU * (shot.framing === 'closeup_speaker' ? 0.08 : 0.065) +
        emphasisPulse * 0.018;
      const camPanX = dirSign * (-18 + smoothU * 36) + Math.sin(tSec * 0.9) * 3.5;
      const camPanY = -6 + Math.cos(tSec * 0.72) * 3.0;
      const camRoll = Math.sin(tSec * 0.55) * 0.0045;
      const shakeX =
        localSec < 0.16 && shot.emotion === 'shocked'
          ? Math.sin(localSec * 92) * 7 * (1 - localSec / 0.16)
          : 0;

      // Subtle background parallax pass (moves slower than midground characters)
      ctx.save();
      ctx.translate(width / 2 + camPanX * 0.55 + shakeX, height * 0.44 + camPanY * 0.55);
      ctx.rotate(camRoll * 0.6);
      ctx.scale(camZoom * 1.02, camZoom * 1.02);
      ctx.translate(-width / 2, -height * 0.44);
      drawRoomBackground(ctx, shot.room, width, height, shot, palette, tSec, patterns, lighting);
      ctx.restore();

      // Midground character stage pass (stronger camera travel + full lighting/shadows)
      ctx.save();
      ctx.translate(width / 2 + camPanX + shakeX, height * 0.44 + camPanY);
      ctx.rotate(camRoll);
      ctx.scale(camZoom, camZoom);
      ctx.translate(-width / 2, -height * 0.44);

      const visIds =
        shot.visibleCharIds && shot.visibleCharIds.length > 0
          ? shot.visibleCharIds
          : [shot.speakerCharId];
      const speaker = charMap.get(shot.speakerCharId) ?? allChars[0];
      const listenerId = visIds.find((id) => id !== shot.speakerCharId);
      const listener = listenerId ? charMap.get(listenerId) : undefined;

      const isDeskRoom =
        shot.room === 'office_desk' ||
        shot.room === 'bank_counter' ||
        shot.room === 'boss_office';
      const baseFootY = isVertical
        ? isDeskRoom
          ? height * 0.99
          : height * 0.93
        : height * 0.94;
      const singleScale = isVertical ? (isDeskRoom ? 1.88 : 1.6) : 1.12;
      const duoScale = isVertical ? 1.32 : 1.02;

      if (shot.framing === 'two_shot' && listener && speaker) {
        const leftX = isVertical ? width * 0.27 : width * 0.34;
        const rightX = isVertical ? width * 0.73 : width * 0.66;
        const speakerOnLeft = shot.order % 2 === 1;

        drawCartoonPuppet({
          ctx,
          character: speakerOnLeft ? speaker : listener,
          x: leftX,
          y: baseFootY,
          scale: duoScale,
          tSec,
          localSec,
          shotDur,
          isSpeaking: speakerOnLeft,
          mouthOpen: speakerOnLeft ? mouthOpen : 0,
          emotion: speakerOnLeft ? shot.emotion : shot.listenerEmotion,
          pose: speakerOnLeft ? shot.pose : 'idle',
          lookDir: 1,
          seed: 1.3,
          lightDirX: lighting.lightDirX,
          rimColor: lighting.rimColor,
          ambientTint: lighting.ambientTint,
          emphasisPulse: speakerOnLeft ? emphasisPulse : 0,
          inTwoShot: true,
          channelStyle: params.script.channelStyle ?? 'puppet',
        });

        drawCartoonPuppet({
          ctx,
          character: speakerOnLeft ? listener : speaker,
          x: rightX,
          y: baseFootY,
          scale: duoScale,
          tSec,
          localSec,
          shotDur,
          isSpeaking: !speakerOnLeft,
          mouthOpen: !speakerOnLeft ? mouthOpen : 0,
          emotion: !speakerOnLeft ? shot.emotion : shot.listenerEmotion,
          pose: !speakerOnLeft ? shot.pose : 'idle',
          lookDir: -1,
          seed: 3.7,
          lightDirX: lighting.lightDirX,
          rimColor: lighting.rimColor,
          ambientTint: lighting.ambientTint,
          emphasisPulse: !speakerOnLeft ? emphasisPulse : 0,
          inTwoShot: true,
          channelStyle: params.script.channelStyle ?? 'puppet',
        });
      } else if (speaker) {
        drawCartoonPuppet({
          ctx,
          character: speaker,
          x: width / 2,
          y: baseFootY,
          scale: singleScale,
          tSec,
          localSec,
          shotDur,
          isSpeaking: true,
          mouthOpen,
          emotion: shot.emotion,
          pose: shot.pose,
          lookDir: 0,
          seed: shot.order * 1.1,
          lightDirX: lighting.lightDirX,
          rimColor: lighting.rimColor,
          ambientTint: lighting.ambientTint,
          emphasisPulse,
          channelStyle: params.script.channelStyle ?? 'puppet',
        });
      }

      // Foreground desk edge parallax (slightly deeper grounding!)
      if (shot.room === 'boss_office') {
        const fgY = height * 0.86;
        ctx.fillStyle = '#2B1B14';
        ctx.fillRect(-60, fgY, width + 120, height - fgY + 90);
        if (patterns.wood) {
          ctx.fillStyle = patterns.wood;
          ctx.fillRect(-60, fgY, width + 120, height - fgY + 90);
        }
        ctx.fillStyle = '#3E271D';
        ctx.fillRect(-60, fgY, width + 120, 18);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-60, fgY);
        ctx.lineTo(width + 60, fgY);
        ctx.stroke();
      } else if (shot.room === 'bank_counter') {
        const fgY = height * 0.85;
        ctx.fillStyle = '#EFE9D8';
        ctx.fillRect(-60, fgY, width + 120, 24);
        if (patterns.marble) {
          ctx.fillStyle = patterns.marble;
          ctx.fillRect(-60, fgY, width + 120, 24);
        }
        ctx.fillStyle = '#265347';
        ctx.fillRect(-60, fgY + 24, width + 120, height - fgY + 90);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4;
        ctx.strokeRect(-64, fgY, width + 128, 24);
      } else if (shot.room === 'office_desk') {
        const fgY = height * 0.87;
        ctx.fillStyle = '#6E4527';
        ctx.fillRect(-60, fgY, width + 120, 20);
        ctx.fillStyle = '#8C5B36';
        ctx.fillRect(-60, fgY + 20, width + 120, height - fgY + 90);
        if (patterns.wood) {
          ctx.fillStyle = patterns.wood;
          ctx.fillRect(-60, fgY + 20, width + 120, height - fgY + 90);
        }
        ctx.strokeStyle = INK;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(-60, fgY);
        ctx.lineTo(width + 60, fgY);
        ctx.stroke();
      }

      ctx.restore();
    }

    // Subtle filmic vignette & anti-banding interleaved gradient noise dither pass
    const vig = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.36,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.74,
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(10,12,18,0.28)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);

    if (patterns.dither) {
      ctx.fillStyle = patterns.dither;
      ctx.fillRect(0, 0, width, height);
    }

    // Soft smooth cut-in flash on high-tension shot switches
    if (localSec < 0.08 && shotIdx > 0) {
      const flashA = (1 - localSec / 0.08) * 0.14;
      ctx.fillStyle = `rgba(255,244,218,${flashA.toFixed(3)})`;
      ctx.fillRect(0, 0, width, height);
    }

    // Miko mode: calm cinematic milestone counter, chapter title card & readable narrator subtitle band
    if (params.script.channelStyle === 'miko') {
      // Top-left progressive milestone badge (e.g., "YIL 01", "400 KG", "GÜN 45")
      if (shot.milestoneLabel) {
        const badgeText = shot.milestoneLabel.toLocaleUpperCase('tr-TR');
        ctx.save();
        ctx.font = `700 ${isVertical ? 21 : 19}px ${FONT_MONO}`;
        const tw = Math.min(width * 0.55, ctx.measureText(badgeText).width + 38);
        const bx = isVertical ? 32 : 42;
        const by = isVertical ? 42 : 30;
        ctx.fillStyle = 'rgba(9,13,22,0.82)';
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 1.5;
        roundRect(ctx, bx, by, tw, 40, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#F59E0B';
        ctx.fillRect(bx, by + 8, 4, 24);
        ctx.fillStyle = '#F8FAFC';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(badgeText, bx + 18, by + 20, tw - 28);
        ctx.restore();
      }

      // Sleek top-aligned chapter title marker (never overlaps milestone badge or background plaques)
      if (shot.chapterTitle && localSec < 3.6) {
        const fadeIn = Math.min(1, localSec / 0.55);
        const fadeOut = localSec > 2.8 ? Math.max(0, 1 - (localSec - 2.8) / 0.8) : 1;
        const alpha = fadeIn * fadeOut;
        const chLabel = shot.chapterTitle.toLocaleUpperCase('tr-TR');
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.font = `700 ${isVertical ? 24 : 21}px ${FONT_HEAVY}`;
        const maxChW = isVertical ? width - 64 : width * 0.56;
        const chW = Math.min(maxChW, ctx.measureText(chLabel).width + 44);
        const chH = 40;
        const chX = isVertical ? (width - chW) / 2 : width - chW - 42;
        const chY = isVertical ? 104 : 30;
        ctx.fillStyle = 'rgba(6,9,18,0.82)';
        ctx.strokeStyle = 'rgba(245,158,11,0.58)';
        ctx.lineWidth = 1.5;
        roundRect(ctx, chX, chY, chW, chH, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#F8FAFC';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(chLabel, chX + chW / 2, chY + chH / 2, chW - 24);
        ctx.restore();
      }

      // Calm readable narrator phrase subtitles pinned cleanly in the lower floor band
      const words = shot.dialogue.trim().split(/\s+/).filter(Boolean);
      if (words.length > 0) {
        const chunkSize = isVertical ? 5 : 8;
        const chunks: string[] = [];
        for (let i = 0; i < words.length; i += chunkSize) {
          chunks.push(words.slice(i, i + chunkSize).join(' '));
        }
        const chunkIdx = Math.min(
          chunks.length - 1,
          Math.floor((localSec / Math.max(0.5, shotDur)) * chunks.length),
        );
        const activeLine = chunks[chunkIdx] ?? '';
        if (activeLine) {
          const subY = height * (isVertical ? 0.946 : 0.935);
          ctx.save();
          ctx.font = `600 ${isVertical ? 30 : 27}px ${FONT_REG}`;
          const maxW = width * 0.9;
          const lineW = Math.min(maxW, ctx.measureText(activeLine).width + 42);
          ctx.fillStyle = 'rgba(7,10,18,0.84)';
          roundRect(ctx, (width - lineW) / 2, subY - 26, lineW, 52, 8);
          ctx.fill();
          ctx.fillStyle = '#F8FAFC';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(activeLine, width / 2, subY, maxW - 24);
          ctx.restore();
        }
      }
    } else {
      // Tideframe-spec readable ONE-WORD captions for stickman / puppet modes
      drawOneWordCaption(
        ctx,
        shot.dialogue,
        shot.emphasisWord,
        localSec,
        shotDur,
        width,
        height,
        palette,
      );
    }

    if (frameIdx === posterFrameIdx) {
      fs.writeFileSync(params.posterJpgPath, canvas.toBuffer('image/jpeg', 90));
    }

    const imgData = ctx.getImageData(0, 0, width, height);
    const frameBuf = Buffer.from(
      imgData.data.buffer,
      imgData.data.byteOffset,
      imgData.data.byteLength,
    );

    if (!ffmpegProc.stdin.write(frameBuf)) {
      await new Promise<void>((resolve) => ffmpegProc.stdin.once('drain', resolve));
    }

    if (frameIdx % 15 === 0 || frameIdx === totalFrames - 1) {
      params.onProgress?.(frameIdx + 1, totalFrames);
    }
  }

  ffmpegProc.stdin.end();
  await ffmpegDone;

  if (!fs.existsSync(params.posterJpgPath)) {
    fs.writeFileSync(params.posterJpgPath, canvas.toBuffer('image/jpeg', 90));
  }

  const stat = fs.statSync(params.outputMp4Path);
  return {
    sizeBytes: stat.size,
    durationSec: Math.round(totalSec * 10) / 10,
    width,
    height,
    fps,
    framesRendered: totalFrames,
    renderElapsedSec: Math.round(((Date.now() - startedAt) / 1000) * 10) / 10,
    voicedShots: params.audio.voicedShots,
  };
}
