import type {
  CartoonCharacter,
  ChannelStyle,
  CharacterEmotion,
  CharacterPose,
} from '../src/types.ts';

const INK = '#16110C';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutBack(x: number): number {
  const t = clamp(x, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function easeOutCubic(x: number): number {
  const t = clamp(x, 0, 1);
  return 1 - Math.pow(1 - t, 3);
}

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = clamp(Math.round(Number.parseInt(clean.slice(0, 2), 16) * factor), 0, 255);
  const g = clamp(Math.round(Number.parseInt(clean.slice(2, 4), 16) * factor), 0, 255);
  const b = clamp(Math.round(Number.parseInt(clean.slice(4, 6), 16) * factor), 0, 255);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function mixHex(aHex: string, bHex: string, t: number): string {
  const ca = aHex.replace('#', '');
  const cb = bHex.replace('#', '');
  if (ca.length !== 6 || cb.length !== 6) return aHex;
  const k = clamp(t, 0, 1);
  const ra = Number.parseInt(ca.slice(0, 2), 16);
  const ga = Number.parseInt(ca.slice(2, 4), 16);
  const ba = Number.parseInt(ca.slice(4, 6), 16);
  const rb = Number.parseInt(cb.slice(0, 2), 16);
  const gb = Number.parseInt(cb.slice(2, 4), 16);
  const bb = Number.parseInt(cb.slice(4, 6), 16);
  const r = Math.round(ra + (rb - ra) * k);
  const g = Math.round(ga + (gb - ga) * k);
  const b = Math.round(ba + (bb - ba) * k);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(255,240,210,${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1).toFixed(3)})`;
}

function roundRectPath(ctx: any, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/**
 * Draws a volumetrically shaded articulated capsule limb with warm key light,
 * cool shadow side, subtle rim highlight, and fabric crease lines.
 */
function drawCapsuleLimb(
  ctx: any,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  thickness: number,
  fill: string,
  lineWidth: number,
  lightDirX: number,
  rimColor: string,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const sideFlip = Math.cos(angle) * lightDirX >= 0 ? -1 : 1;

  ctx.save();
  ctx.translate(x1, y1);
  ctx.rotate(angle);

  // Cylindrical 3-tone shading gradient across limb thickness
  const grad = ctx.createLinearGradient(0, -thickness / 2, 0, thickness / 2);
  if (sideFlip < 0) {
    grad.addColorStop(0, mixHex(fill, rimColor, 0.22));
    grad.addColorStop(0.32, fill);
    grad.addColorStop(0.78, shadeHex(fill, 0.8));
    grad.addColorStop(1, mixHex(shadeHex(fill, 0.62), '#1E2A3A', 0.25));
  } else {
    grad.addColorStop(0, mixHex(shadeHex(fill, 0.62), '#1E2A3A', 0.25));
    grad.addColorStop(0.22, shadeHex(fill, 0.8));
    grad.addColorStop(0.68, fill);
    grad.addColorStop(1, mixHex(fill, rimColor, 0.22));
  }

  ctx.fillStyle = grad;
  ctx.strokeStyle = INK;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  roundRectPath(ctx, -thickness * 0.45, -thickness / 2, len + thickness * 0.9, thickness, thickness / 2);
  ctx.fill();
  ctx.stroke();

  // Crisp subtle specular rim highlight along the lit edge
  ctx.strokeStyle = hexToRgba(rimColor, 0.34);
  ctx.lineWidth = Math.max(1.6, lineWidth * 0.42);
  ctx.beginPath();
  ctx.moveTo(len * 0.08, sideFlip * (thickness * 0.34));
  ctx.lineTo(len * 0.88, sideFlip * (thickness * 0.34));
  ctx.stroke();

  // Soft tailored cuff / elbow crease
  ctx.strokeStyle = 'rgba(22,17,12,0.28)';
  ctx.lineWidth = Math.max(1.2, lineWidth * 0.36);
  ctx.beginPath();
  ctx.moveTo(len * 0.34, -thickness * 0.2);
  ctx.lineTo(len * 0.52, -thickness * 0.06);
  ctx.moveTo(len * 0.65, thickness * 0.16);
  ctx.lineTo(len * 0.8, thickness * 0.04);
  ctx.stroke();

  ctx.restore();
}

function drawShoe(
  ctx: any,
  cx: number,
  footY: number,
  dir: number,
  color: string,
  heelLift: number,
): void {
  ctx.save();
  ctx.translate(cx, footY - heelLift);
  ctx.rotate(dir * heelLift * 0.015);
  ctx.fillStyle = color;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.moveTo(-26, -6);
  ctx.lineTo(26, -6);
  ctx.quadraticCurveTo(38 * dir + (dir > 0 ? 12 : -12), -2, 34 * dir + (dir > 0 ? 14 : -14), 10);
  ctx.lineTo(-26, 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Grounded rubber sole
  ctx.fillStyle = '#18181B';
  ctx.fillRect(-26, 8, 54, 5);

  // Specular leather toe cap sheen
  ctx.fillStyle = 'rgba(255,248,232,0.22)';
  ctx.beginPath();
  ctx.ellipse(16 * dir, 0, 12, 4, dir * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawHand(
  ctx: any,
  x: number,
  y: number,
  angle: number,
  skinHex: string,
  scale: number,
  mode: 'open' | 'fist' | 'point' | 'phone' | 'card' = 'open',
  rimColor = '#FFE9C2',
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(scale, scale);

  const skinGrad = ctx.createRadialGradient(-5, -6, 2, 0, 2, 24);
  skinGrad.addColorStop(0, mixHex(skinHex, rimColor, 0.24));
  skinGrad.addColorStop(0.68, skinHex);
  skinGrad.addColorStop(1, shadeHex(skinHex, 0.8));

  ctx.fillStyle = skinGrad;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.1;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Fleshy sculpted palm
  ctx.beginPath();
  ctx.moveTo(-14, -18);
  ctx.lineTo(14, -18);
  ctx.quadraticCurveTo(21, -8, 19, 12);
  ctx.quadraticCurveTo(16, 20, 0, 20);
  ctx.quadraticCurveTo(-17, 20, -19, 10);
  ctx.quadraticCurveTo(-20, -8, -14, -18);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (mode === 'open') {
    const fingerSpecs = [
      { fx: -13, fy: 14, ang: 0.22, len: 19 },
      { fx: -4.5, fy: 16, ang: 0.07, len: 23 },
      { fx: 4.5, fy: 16, ang: -0.06, len: 22 },
      { fx: 13, fy: 13, ang: -0.22, len: 17 },
    ];
    for (const f of fingerSpecs) {
      ctx.save();
      ctx.translate(f.fx, f.fy);
      ctx.rotate(f.ang);
      roundRectPath(ctx, -4.1, -2, 8.2, f.len, 4.1);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(16, -2);
    ctx.rotate(-0.92);
    roundRectPath(ctx, -4.5, -2, 9, 24, 4.5);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = 'rgba(22,17,12,0.28)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-7, 2);
    ctx.quadraticCurveTo(0, 6, 8, 1);
    ctx.stroke();
  } else if (mode === 'point') {
    roundRectPath(ctx, -4.5, -36, 9, 28, 4.5);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, 4, -8, 11, 14, 4);
    ctx.fill();
    ctx.stroke();
  } else if (mode === 'phone') {
    ctx.save();
    ctx.translate(4, -18);
    ctx.rotate(-0.14);
    // Phone drop shadow on palm
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    roundRectPath(ctx, -18, -32, 42, 74, 10);
    ctx.fill();
    // Anodized metal chassis
    const phoneGrad = ctx.createLinearGradient(-20, -36, 20, 36);
    phoneGrad.addColorStop(0, '#364152');
    phoneGrad.addColorStop(0.5, '#1D2430');
    phoneGrad.addColorStop(1, '#10141B');
    ctx.fillStyle = phoneGrad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.4;
    roundRectPath(ctx, -20, -36, 40, 72, 9);
    ctx.fill();
    ctx.stroke();
    // Screen glow bevel
    ctx.fillStyle = '#0F172A';
    roundRectPath(ctx, -15, -31, 30, 62, 6);
    ctx.fill();
    // Glass diagonal sheen
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.moveTo(-14, -28);
    ctx.lineTo(12, -28);
    ctx.lineTo(-14, 10);
    ctx.closePath();
    ctx.fill();
    // Triple camera island
    ctx.fillStyle = '#11151B';
    roundRectPath(ctx, -13, -28, 17, 21, 4);
    ctx.fill();
    ctx.fillStyle = '#4B5E78';
    ctx.beginPath();
    ctx.arc(-8, -22, 3.0, 0, Math.PI * 2);
    ctx.arc(-8, -13, 3.0, 0, Math.PI * 2);
    ctx.arc(-1, -17.5, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = skinGrad;
    roundRectPath(ctx, -23, -8, 16, 8.5, 4);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, -23, 3, 15, 8.5, 4);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.translate(16, -8);
    ctx.rotate(-0.55);
    roundRectPath(ctx, -4, -12, 8.5, 22, 4);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  } else if (mode === 'card') {
    ctx.save();
    ctx.translate(10, -24);
    ctx.rotate(0.18);
    const cardGrad = ctx.createLinearGradient(-28, -19, 28, 19);
    cardGrad.addColorStop(0, '#FFFDF5');
    cardGrad.addColorStop(1, '#E5DAC0');
    ctx.fillStyle = cardGrad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    roundRectPath(ctx, -28, -19, 56, 38, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#D94B43';
    ctx.fillRect(-28, -19, 56, 10);
    ctx.strokeRect(-28, -19, 56, 10);
    ctx.fillStyle = '#EAB308';
    ctx.fillRect(-18, -3, 15, 11);
    ctx.fillStyle = '#1B1510';
    ctx.fillRect(2, -3, 19, 4);
    ctx.fillRect(2, 5, 13, 4);
    ctx.restore();
  } else if (mode === 'fist') {
    for (let i = 0; i < 3; i++) {
      roundRectPath(ctx, -12 + i * 9, -6, 8, 12, 3.5);
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawFolderProp(ctx: any, x: number, y: number, scale: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.08);
  ctx.scale(scale, scale);

  // Soft cast shadow behind folder
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  roundRectPath(ctx, -50, -35, 112, 86, 6);
  ctx.fill();

  const coverGrad = ctx.createLinearGradient(-56, -42, 56, 42);
  coverGrad.addColorStop(0, '#5E3D2D');
  coverGrad.addColorStop(1, '#331F16');
  ctx.fillStyle = coverGrad;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.5;
  roundRectPath(ctx, -56, -42, 112, 84, 6);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#F7F1E2';
  roundRectPath(ctx, -4, -36, 52, 72, 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#6B7280';
  ctx.lineWidth = 1.8;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(4, -22 + i * 9);
    ctx.lineTo(38 - (i % 2) * 8, -22 + i * 9);
    ctx.stroke();
  }
  ctx.fillStyle = '#DC2626';
  ctx.fillRect(22, 24, 16, 6);
  ctx.restore();
}

export interface DrawPuppetParams {
  ctx: any;
  character: CartoonCharacter;
  x: number;
  y: number;
  scale: number;
  tSec: number;
  isSpeaking: boolean;
  mouthOpen: number;
  emotion: CharacterEmotion;
  pose: CharacterPose;
  lookDir: number;
  seed: number;
  localSec?: number;
  shotDur?: number;
  lightDirX?: number; // -1 = key from left, +1 = key from right
  rimColor?: string;
  ambientTint?: string;
  emphasisPulse?: number; // 0..1 physical beat impulse
  inTwoShot?: boolean;
  channelStyle?: ChannelStyle;
}

/**
 * Minimalist, high-contrast, ultra-expressive Çubuk Adam (@cubukadam.anlatiyor style)
 * stickman rig with Tideframe weight/acting, grounded contact shadows, signature color-coded
 * accessories (scarf, cap, tie, fedora, glasses), eye catchlights, and lip-sync.
 */
function drawStickmanFigure(params: DrawPuppetParams): void {
  const {
    ctx,
    character,
    x,
    y,
    scale,
    tSec,
    isSpeaking,
    mouthOpen,
    emotion,
    pose,
    lookDir,
    seed,
  } = params;

  const localSec = params.localSec ?? tSec;
  const lightDirX = params.lightDirX ?? -1;
  const rimColor = params.rimColor ?? '#FFE6B8';
  const emphasisPulse = clamp(params.emphasisPulse ?? 0, 0, 1);

  const isElder = character.archetype === 'elder_humble';
  const isWoman = character.archetype === 'clerk_woman';
  const isExec = character.archetype === 'exec_man';
  const isHeir = character.archetype === 'rich_heir';
  const isShadow = character.archetype === 'boss_shadow';
  const isHero = character.archetype === 'young_hero';

  // Weight-driven Tideframe acting: breathing, bounce, squash/stretch, head lag
  const enterT = easeOutBack(localSec / 0.3);
  const breath = Math.sin(tSec * 2.25 + seed) * 2.8;
  const weightX = Math.sin(tSec * 1.45 + seed * 0.7) * (isSpeaking ? 6 : 2.8);
  const talkEnergy = isSpeaking ? 0.35 + mouthOpen * 0.65 : 0;
  const talkBounce = isSpeaking ? Math.abs(Math.sin(tSec * 13.2 + seed)) * 5.5 * talkEnergy : 0;
  const shockPop = emotion === 'shocked' ? Math.max(0, 1 - localSec / 0.25) * 0.09 : 0;
  const sq = shockPop + emphasisPulse * 0.05 + (isSpeaking ? mouthOpen * 0.015 : 0);
  const sx = scale * (1 - sq * 0.45);
  const sy = scale * (1 + sq * 0.5) * (0.96 + 0.04 * enterT);

  const headTilt = isSpeaking
    ? Math.sin(tSec * 5.2 + seed) * 0.065
    : Math.sin(tSec * 1.4 + seed) * 0.025 + (emotion === 'suspicious' ? -0.08 : 0);

  const blinkPeriod = 3.5 + (seed % 0.8);
  const blinkPhase = (tSec + seed * 1.37) % blinkPeriod;
  const isBlinking =
    (blinkPhase > blinkPeriod - 0.14 && blinkPhase < blinkPeriod) ||
    (seed > 2 && blinkPhase > blinkPeriod - 0.38 && blinkPhase < blinkPeriod - 0.28);

  const saccadeX = Math.sin(tSec * 1.9 + seed * 2.1) * 1.1;
  const lineW = 13;
  const limbCol = isShadow ? '#0F131A' : '#18130E';
  const accent = isHero ? '#FF5C35' : isWoman ? '#06B6D4' : isExec ? '#DC2626' : isHeir ? '#EAB308' : isElder ? '#D97706' : '#EF4444';

  // Grounded multi-layer contact shadow directly under stickman feet
  ctx.save();
  ctx.translate(x, y);
  const shGrad = ctx.createRadialGradient(-lightDirX * 10, 14, 8, -lightDirX * 10, 14, 88 * scale);
  shGrad.addColorStop(0, 'rgba(12,10,8,0.42)');
  shGrad.addColorStop(0.55, 'rgba(12,10,8,0.16)');
  shGrad.addColorStop(1, 'rgba(12,10,8,0)');
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  ctx.ellipse(-lightDirX * 10, 14, 88 * scale, 18 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(x + weightX * scale * 0.28, y);
  ctx.scale(sx, sy);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const hipX = weightX * 0.35;
  const hipY = -128 - breath * 0.4;
  const neckX = weightX * 0.65;
  const neckY = -278 - breath * 0.9 - talkBounce * 0.55;
  const shY = neckY + 26;

  const drawLimb = (x1: number, y1: number, mx: number, my: number, x2: number, y2: number, w = lineW) => {
    // Crisp dark limb stroke
    ctx.strokeStyle = limbCol;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(mx, my);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Subtle warm rim highlight on lit edge
    ctx.strokeStyle = hexToRgba(rimColor, 0.24);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x1 + lightDirX * 3.5, y1 - 1);
    ctx.lineTo(mx + lightDirX * 3.5, my - 1);
    ctx.lineTo(x2 + lightDirX * 3.5, y2 - 1);
    ctx.stroke();
  };

  // ---------------- LEGS & GROUNDED FEET ----------------
  const kneeBend = isSpeaking ? Math.abs(Math.sin(tSec * 6.4 + seed)) * 5 : 0;
  drawLimb(hipX, hipY, hipX - 30 - kneeBend * 0.6, hipY + 62, -38, 0, lineW);
  drawLimb(hipX, hipY, hipX + 30 + kneeBend * 0.6, hipY + 62, 38, 0, lineW);
  // Crisp minimalist stickman feet
  ctx.strokeStyle = limbCol;
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(-38, 0); ctx.lineTo(-64, 0);
  ctx.moveTo(38, 0); ctx.lineTo(64, 0);
  ctx.stroke();

  // ---------------- SPINE ----------------
  drawLimb(hipX, hipY, (hipX + neckX) / 2, (hipY + neckY) / 2, neckX, neckY, 15);

  // Subtle signature vest/badge/tie/scarf on stickman torso (instant recognition!)
  if (isExec || isHeir || isShadow) {
    ctx.fillStyle = accent;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(neckX - 8, shY - 6);
    ctx.lineTo(neckX + 8, shY - 6);
    ctx.lineTo(neckX + 14, shY + 74);
    ctx.lineTo(neckX, shY + 96);
    ctx.lineTo(neckX - 14, shY + 74);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (isWoman) {
    // Neat teal scarf + badge
    ctx.fillStyle = accent;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(neckX - 24, shY - 12);
    ctx.quadraticCurveTo(neckX, shY + 12, neckX + 24, shY - 12);
    ctx.lineTo(neckX + 14, shY + 6);
    ctx.lineTo(neckX - 14, shY + 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, neckX - 9, shY + 2, 18, 52, 8);
    ctx.fill();
    ctx.stroke();
  } else if (isHero || isElder) {
    // Fluttering signature survival scarf (iconic stickman silhouette!)
    const flutter = Math.sin(tSec * 4.8 + seed) * 14;
    ctx.fillStyle = accent;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(neckX - 26, shY - 10);
    ctx.quadraticCurveTo(neckX, shY + 16, neckX + 28, shY - 10);
    ctx.lineTo(neckX + 22, shY + 8);
    ctx.quadraticCurveTo(neckX, shY + 30, neckX - 22, shY + 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Trailing fluttering scarf tail
    ctx.beginPath();
    ctx.moveTo(neckX - 18, shY + 4);
    ctx.quadraticCurveTo(neckX - 58, shY + 28 + flutter * 0.4, neckX - 86, shY + 66 + flutter);
    ctx.lineTo(neckX - 64, shY + 74 + flutter);
    ctx.quadraticCurveTo(neckX - 38, shY + 38 + flutter * 0.4, neckX - 4, shY + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // ---------------- EXPRESSIVE ARTICULATED ARMS ----------------
  const wave = Math.sin(tSec * (isSpeaking ? 6.8 : 1.9) + seed) * (isSpeaking ? 20 : 6);
  const effectivePose = params.inTwoShot && (pose === 'stop_hand' || pose === 'point') ? 'idle' : pose;

  // Left arm
  if (effectivePose === 'shrug') {
    drawLimb(neckX, shY, neckX - 52, shY + 38, neckX - 92, shY - 10 + wave * 0.45);
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = INK; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(neckX - 94, shY - 14 + wave * 0.45, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (effectivePose === 'hold_folder') {
    drawLimb(neckX, shY, neckX - 42, shY + 70, neckX - 10, shY + 78);
    drawFolderProp(ctx, neckX + 4, shY + 72, 0.85);
  } else if (effectivePose === 'arms_crossed') {
    drawLimb(neckX, shY, neckX - 48, shY + 64, neckX + 26, shY + 56);
  } else {
    drawLimb(neckX, shY, neckX - 46, shY + 64, neckX - 58, shY + 128 + wave * 0.35);
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = INK; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.arc(neckX - 58, shY + 132 + wave * 0.35, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  // Right arm (primary storytelling gesture!)
  if (effectivePose === 'hold_phone') {
    drawLimb(neckX, shY, neckX + 54, shY + 56, neckX + 28, shY + 6 + wave * 0.4);
    drawHand(ctx, neckX + 26, shY - 2 + wave * 0.4, -0.25, '#FFFFFF', 0.82, 'phone', rimColor);
  } else if (effectivePose === 'hold_card') {
    drawLimb(neckX, shY, neckX + 58, shY + 46, neckX + 52, shY - 14 + wave * 0.4);
    drawHand(ctx, neckX + 50, shY - 22 + wave * 0.4, -0.15, '#FFFFFF', 0.82, 'card', rimColor);
  } else if (effectivePose === 'point') {
    drawLimb(neckX, shY, neckX + 66, shY - 10, neckX + 122, shY - 58 + wave * 0.45);
    drawHand(ctx, neckX + 126, shY - 64 + wave * 0.45, 0.35 + emphasisPulse * 0.16, '#FFFFFF', 0.82, 'point', rimColor);
  } else if (effectivePose === 'stop_hand') {
    drawLimb(neckX, shY, neckX + 68, shY + 2, neckX + 94, shY - 46 + wave * 0.3);
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = INK; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(neckX + 96, shY - 50 + wave * 0.3, 14, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (effectivePose === 'shrug') {
    drawLimb(neckX, shY, neckX + 52, shY + 38, neckX + 92, shY - 10 + wave * 0.45);
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = INK; ctx.lineWidth = 3.5;
    ctx.beginPath(); ctx.arc(neckX + 94, shY - 14 + wave * 0.45, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else if (effectivePose === 'arms_crossed') {
    drawLimb(neckX, shY, neckX + 48, shY + 64, neckX - 26, shY + 56);
  } else {
    const lift = isSpeaking ? -26 + wave * 0.8 : 0;
    drawLimb(neckX, shY, neckX + 48, shY + 62 + lift * 0.35, neckX + 64, shY + 114 + lift);
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = INK; ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.arc(neckX + 65, shY + 118 + lift, 11.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  // ---------------- ICONIC ROUND STICKMAN HEAD ----------------
  ctx.save();
  ctx.translate(neckX, neckY - 64 - emphasisPulse * 3);
  ctx.rotate(headTilt);

  const headR = isElder ? 66 : 64;
  // Soft volumetric ivory/white sphere gradient (classic stickman readability + Tideframe lighting!)
  const headFill = isShadow ? '#151B24' : '#FAF8F2';
  const headGrad = ctx.createRadialGradient(
    lightDirX * 22,
    -26,
    10,
    0,
    6,
    headR * 1.15,
  );
  if (isShadow) {
    headGrad.addColorStop(0, '#2B3648');
    headGrad.addColorStop(0.55, '#161C26');
    headGrad.addColorStop(1, '#090C11');
  } else {
    headGrad.addColorStop(0, '#FFFFFF');
    headGrad.addColorStop(0.68, headFill);
    headGrad.addColorStop(1, '#DCD4C2');
  }

  ctx.fillStyle = headGrad;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7.2;
  ctx.beginPath();
  ctx.arc(0, 0, headR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Signature headwear / hair silhouette
  if (isWoman) {
    ctx.fillStyle = '#291E18';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(38, -56, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -10, headR + 1, Math.PI * 1.05, Math.PI * 1.95);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (isElder) {
    // Classic flat explorer/worker cap
    ctx.fillStyle = '#52493D';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-headR + 4, -36);
    ctx.quadraticCurveTo(0, -headR - 22, headR - 4, -36);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-headR + 4, -36);
    ctx.quadraticCurveTo(10, -24, headR + 16, -34);
    ctx.lineWidth = 7;
    ctx.stroke();
  } else if (isShadow) {
    // Dramatic noir fedora silhouette
    ctx.fillStyle = '#0D1017';
    ctx.strokeStyle = '#2B3648';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, -40, headR + 24, 11, -0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-40, -42);
    ctx.lineTo(-32, -88);
    ctx.quadraticCurveTo(0, -96, 32, -88);
    ctx.lineTo(40, -42);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (isHeir) {
    // Cool sunglasses perched on stickman forehead
    ctx.fillStyle = '#111827';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    roundRectPath(ctx, -38, -50, 32, 18, 6);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, 6, -50, 32, 18, 6);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-6, -42); ctx.lineTo(6, -42); ctx.stroke();
  } else if (isHero) {
    // Crisp spiky tuft/headband vibe
    ctx.strokeStyle = accent;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(-headR + 6, -30);
    ctx.quadraticCurveTo(0, -40, headR - 6, -30);
    ctx.stroke();
  }

  // ---------------- ULTRA-EXPRESSIVE STICKMAN EYES & BROWS ----------------
  const eyeY = -8;
  const eyeX = 22;
  const pupilShiftX = clamp(lookDir, -1, 1) * 5 + saccadeX;

  const drawStickEye = (ex: number) => {
    if (isBlinking) {
      ctx.strokeStyle = isShadow ? '#FFFFFF' : INK;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.moveTo(ex - 13, eyeY);
      ctx.lineTo(ex + 13, eyeY);
      ctx.stroke();
      return;
    }

    if (isShadow) {
      // Glowing crisp white eyes on noir boss silhouette!
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(ex, eyeY, 13, emotion === 'angry' ? 7 : 10, 0, 0, Math.PI * 2);
      ctx.fill();
      return;
    }

    const ew = emotion === 'shocked' ? 16 : 12.5;
    const eh = emotion === 'shocked' ? 17 : emotion === 'smug' ? 9 : 13;
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.6;
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, ew, eh, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(ex + pupilShiftX, eyeY + 1, emotion === 'shocked' ? 4 : 5.2, 0, Math.PI * 2);
    ctx.fill();

    // Catchlight dot
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(ex + pupilShiftX - 1.8, eyeY - 1.2, 1.9, 0, Math.PI * 2);
    ctx.fill();
  };

  drawStickEye(-eyeX);
  drawStickEye(eyeX);

  if (isElder || character.hasGlasses) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.arc(-eyeX, eyeY, 20, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, 20, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-2, eyeY); ctx.lineTo(2, eyeY); ctx.stroke();
  }

  // Expressive eyebrows
  const browLift = (isSpeaking ? mouthOpen * 5 : 0) + emphasisPulse * 5;
  const bY = (emotion === 'shocked' ? -34 : -26) - browLift;
  ctx.strokeStyle = isShadow ? '#FFFFFF' : INK;
  ctx.lineWidth = 4.5;
  if (emotion === 'angry') {
    ctx.beginPath();
    ctx.moveTo(-eyeX - 16, bY - 6); ctx.lineTo(-eyeX + 14, bY + 9);
    ctx.moveTo(eyeX - 14, bY + 9); ctx.lineTo(eyeX + 16, bY - 6);
    ctx.stroke();
  } else if (emotion === 'worried') {
    ctx.beginPath();
    ctx.moveTo(-eyeX - 16, bY + 7); ctx.lineTo(-eyeX + 14, bY - 6);
    ctx.moveTo(eyeX - 14, bY - 6); ctx.lineTo(eyeX + 16, bY + 7);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-eyeX - 14, bY + 2); ctx.quadraticCurveTo(-eyeX, bY - 7, -eyeX + 14, bY + 2);
    ctx.moveTo(eyeX - 14, bY + 2); ctx.quadraticCurveTo(eyeX, bY - (emotion === 'smug' ? 11 : 7), eyeX + 14, bY + 2);
    ctx.stroke();
  }

  if (emotion === 'shocked' || emotion === 'worried') {
    const sy = -18 + ((tSec * 24) % 10);
    ctx.fillStyle = '#7DD3FC';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(headR - 8, sy - 14);
    ctx.quadraticCurveTo(headR + 3, sy, headR - 8, sy + 7);
    ctx.quadraticCurveTo(headR - 19, sy, headR - 8, sy - 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  if (isElder || character.hasMustache) {
    ctx.fillStyle = '#9CA3AF';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.quadraticCurveTo(-22, 12, -26, 30);
    ctx.quadraticCurveTo(0, 22, 26, 30);
    ctx.quadraticCurveTo(22, 12, 0, 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Lip-sync mouth
  const mY = isElder || character.hasMustache ? 34 : 26;
  const openAmt = isSpeaking ? Math.max(0.08, mouthOpen) : 0;
  if (openAmt > 0.14 || emotion === 'shocked') {
    const mh = emotion === 'shocked' && !isSpeaking ? 14 : 6 + openAmt * 18;
    const mw = 15 + openAmt * 8;
    ctx.fillStyle = isShadow ? '#FFFFFF' : '#2E0F12';
    ctx.strokeStyle = isShadow ? '#FFFFFF' : INK;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.ellipse(0, mY, mw, mh, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (emotion === 'happy' || emotion === 'smug') {
    ctx.strokeStyle = isShadow ? '#FFFFFF' : INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-16, mY - 2);
    ctx.quadraticCurveTo(0, mY + (emotion === 'happy' ? 12 : 6), 17, mY - 4);
    ctx.stroke();
  } else if (emotion === 'angry' || emotion === 'worried') {
    ctx.strokeStyle = isShadow ? '#FFFFFF' : INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-14, mY + 6);
    ctx.quadraticCurveTo(0, mY - 5, 14, mY + 6);
    ctx.stroke();
  } else {
    ctx.strokeStyle = isShadow ? '#FFFFFF' : INK;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-13, mY);
    ctx.lineTo(13, mY);
    ctx.stroke();
  }

  ctx.restore(); // head
  ctx.restore(); // stickman
}

/**
 * Consistent, atmospheric, high-contrast @MikoIf silhouette-stickman figure.
 * Dark moody charcoal body with luminous directional rim lighting, expressive glowing
 * eyes, subtle scarf/headband or glowing wrist/ankle weights, energy aura on strain,
 * and calm slow-burn breathing suitable for 10+ minute hypnotic narrator stories.
 */
function drawMikoFigure(params: DrawPuppetParams): void {
  const {
    ctx,
    character,
    x,
    y,
    scale,
    tSec,
    isSpeaking,
    emotion,
    pose,
    lookDir,
    seed,
  } = params;

  const localSec = params.localSec ?? tSec;
  const lightDirX = params.lightDirX ?? -1;
  const rimColor = params.rimColor ?? '#38BDF8';
  const accentHex = character.accentHex || rimColor || '#F59E0B';
  const emphasisPulse = clamp(params.emphasisPulse ?? 0, 0, 1);

  const isShadow = character.archetype === 'boss_shadow';
  const isElder = character.archetype === 'elder_humble';
  const isWoman = character.archetype === 'clerk_woman';

  // Slow-burn hypnotic breathing + gentle posture drift
  const enterT = easeOutCubic(localSec / 0.55);
  const breath = Math.sin(tSec * 1.35 + seed) * 2.8;
  const swayX = Math.sin(tSec * 0.7 + seed * 0.9) * 3.5;
  const strainShake =
    emotion === 'shocked' || emotion === 'angry'
      ? Math.sin(tSec * 22 + seed) * 1.2
      : 0;
  const headTilt =
    (emotion === 'worried' || emotion === 'shocked' ? -0.06 : 0) +
    Math.sin(tSec * 0.85 + seed) * 0.025 +
    (isSpeaking ? Math.sin(tSec * 2.8 + seed) * 0.015 : 0);

  const blinkPeriod = 4.2 + (seed % 1.1);
  const blinkPhase = (tSec + seed * 1.7) % blinkPeriod;
  const isBlinking = blinkPhase > blinkPeriod - 0.16 && blinkPhase < blinkPeriod;

  // Soft wide atmospheric floor shadow & subtle rim bounce
  ctx.save();
  ctx.translate(x, y);
  const shGrad = ctx.createRadialGradient(-lightDirX * 14, 12, 8, -lightDirX * 14, 12, 118 * scale);
  shGrad.addColorStop(0, 'rgba(2,4,9,0.68)');
  shGrad.addColorStop(0.5, 'rgba(2,4,9,0.28)');
  shGrad.addColorStop(1, 'rgba(2,4,9,0)');
  ctx.fillStyle = shGrad;
  ctx.beginPath();
  ctx.ellipse(-lightDirX * 14, 12, 118 * scale, 22 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  // Subtle rim aura on the floor during intense beats
  if (emotion === 'smug' || emotion === 'shocked' || emotion === 'angry' || emphasisPulse > 0.2) {
    const auraAlpha = 0.14 + Math.sin(tSec * 2.6 + seed) * 0.05 + emphasisPulse * 0.12;
    ctx.strokeStyle = hexToRgba(accentHex, auraAlpha);
    ctx.lineWidth = 2.5 * scale;
    ctx.beginPath();
    ctx.ellipse(0, 8, (76 + Math.sin(tSec * 1.8) * 6) * scale, 14 * scale, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(x + swayX * scale * 0.35 + strainShake, y);
  ctx.scale(scale * (0.98 + 0.02 * enterT), scale * (0.97 + 0.03 * enterT));
  ctx.globalAlpha = clamp(0.45 + 0.55 * enterT, 0, 1);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const bodyFill = isShadow ? '#070A10' : '#0E131E';
  const bodyEdge = hexToRgba(rimColor, isShadow ? 0.65 : 0.72);
  const hipY = -132 - breath * 0.35;
  const shoulderY = -268 - breath * 0.9;
  const neckY = shoulderY - 12;

  // Back ambient rim halo behind silhouette (gives unmistakable Miko atmospheric depth)
  const halo = ctx.createRadialGradient(
    lightDirX * 26,
    -230,
    12,
    0,
    -230,
    170,
  );
  halo.addColorStop(0, hexToRgba(rimColor, 0.22 + emphasisPulse * 0.1));
  halo.addColorStop(0.55, hexToRgba(rimColor, 0.06));
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, -230, 170, 0, Math.PI * 2);
  ctx.fill();

  const drawSilLimb = (
    x1: number,
    y1: number,
    mx: number,
    my: number,
    x2: number,
    y2: number,
    w: number,
    showWeightBand = false,
  ) => {
    // Dark silhouette limb
    ctx.strokeStyle = bodyFill;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(mx, my);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Directional crisp glowing rim highlight along lit edge
    ctx.strokeStyle = bodyEdge;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(x1 + lightDirX * (w * 0.42), y1 - 1);
    ctx.lineTo(mx + lightDirX * (w * 0.42), my - 1);
    ctx.lineTo(x2 + lightDirX * (w * 0.42), y2 - 1);
    ctx.stroke();

    // Signature Miko endurance/power glowing band on wrist or ankle
    if (showWeightBand) {
      const bx = mx + (x2 - mx) * 0.78;
      const by = my + (y2 - my) * 0.78;
      ctx.fillStyle = '#1E2534';
      ctx.strokeStyle = accentHex;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(bx, by, w * 0.62, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  };

  // ---------------- LEGS ----------------
  const stanceW = pose === 'arms_crossed' || emotion === 'smug' ? 42 : 34;
  drawSilLimb(-12, hipY, -24, hipY + 66, -stanceW, -4, 18, true);
  drawSilLimb(12, hipY, 24, hipY + 66, stanceW, -4, 18, true);
  // Grounded tapered feet
  ctx.fillStyle = bodyFill;
  ctx.strokeStyle = bodyEdge;
  ctx.lineWidth = 1.8;
  roundRectPath(ctx, -stanceW - 22, -10, 34, 11, 5);
  ctx.fill();
  ctx.stroke();
  roundRectPath(ctx, stanceW - 12, -10, 34, 11, 5);
  ctx.fill();
  ctx.stroke();

  // ---------------- FLOWING MINIMALIST SCARF / CAPE TAIL ----------------
  const scarfWave = Math.sin(tSec * 2.2 + seed) * 14;
  const scarfDir = lightDirX !== 0 ? -lightDirX : -1;
  ctx.fillStyle = hexToRgba(accentHex, 0.9);
  ctx.strokeStyle = hexToRgba('#FFFFFF', 0.28);
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(scarfDir * 8, shoulderY + 6);
  ctx.quadraticCurveTo(
    scarfDir * (56 + scarfWave * 0.5),
    shoulderY + 26,
    scarfDir * (98 + scarfWave),
    shoulderY + 58 + Math.cos(tSec * 1.9 + seed) * 8,
  );
  ctx.lineTo(scarfDir * (82 + scarfWave), shoulderY + 78 + Math.cos(tSec * 1.9 + seed) * 8);
  ctx.quadraticCurveTo(
    scarfDir * (44 + scarfWave * 0.4),
    shoulderY + 42,
    scarfDir * 4,
    shoulderY + 18,
  );
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // ---------------- TORSO SILHOUETTE ----------------
  const torsoGrad = ctx.createLinearGradient(-34, shoulderY, 34, hipY);
  torsoGrad.addColorStop(0, lightDirX < 0 ? '#1B2436' : '#0A0E16');
  torsoGrad.addColorStop(0.45, bodyFill);
  torsoGrad.addColorStop(1, lightDirX > 0 ? '#1B2436' : '#080B12');
  ctx.fillStyle = torsoGrad;
  ctx.beginPath();
  ctx.moveTo(-28, shoulderY + 8);
  ctx.quadraticCurveTo(0, shoulderY - 8, 28, shoulderY + 8);
  ctx.lineTo(20, hipY + 8);
  ctx.quadraticCurveTo(0, hipY + 16, -20, hipY + 8);
  ctx.closePath();
  ctx.fill();

  // Clean torso rim stroke on key-lit side only
  ctx.strokeStyle = bodyEdge;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  if (lightDirX <= 0) {
    ctx.moveTo(-28, shoulderY + 8);
    ctx.lineTo(-20, hipY + 8);
  } else {
    ctx.moveTo(28, shoulderY + 8);
    ctx.lineTo(20, hipY + 8);
  }
  ctx.stroke();

  // Subtle glowing core emblem on chest
  const corePulse = 0.5 + Math.sin(tSec * 2.5 + seed) * 0.2 + emphasisPulse * 0.3;
  ctx.fillStyle = hexToRgba(accentHex, corePulse);
  ctx.beginPath();
  ctx.arc(0, shoulderY + 44, 5.5, 0, Math.PI * 2);
  ctx.fill();

  // ---------------- ARMS ----------------
  const armSway = Math.sin(tSec * 1.15 + seed) * 5;
  if (pose === 'arms_crossed') {
    drawSilLimb(-26, shoulderY + 16, -44, shoulderY + 62, 16, shoulderY + 58, 15, true);
    drawSilLimb(26, shoulderY + 16, 44, shoulderY + 62, -16, shoulderY + 64, 15, true);
  } else if (pose === 'point') {
    const pDir = lookDir >= 0 ? 1 : -1;
    drawSilLimb(-pDir * 26, shoulderY + 16, -pDir * 44, shoulderY + 72, -pDir * 36, shoulderY + 114, 15, true);
    drawSilLimb(pDir * 26, shoulderY + 16, pDir * 64, shoulderY + 26, pDir * 108, shoulderY + 6 + armSway * 0.4, 15, true);
  } else if (pose === 'stop_hand') {
    drawSilLimb(-26, shoulderY + 16, -42, shoulderY + 72, -36, shoulderY + 112, 15, true);
    drawSilLimb(26, shoulderY + 16, 62, shoulderY + 34, 82, shoulderY - 12 + armSway * 0.4, 15, true);
  } else if (pose === 'shrug') {
    drawSilLimb(-26, shoulderY + 14, -56, shoulderY + 52, -74, shoulderY + 14, 15, true);
    drawSilLimb(26, shoulderY + 14, 56, shoulderY + 52, 74, shoulderY + 14, 15, true);
  } else if (pose === 'hold_phone' || pose === 'hold_card' || pose === 'hold_folder') {
    drawSilLimb(-26, shoulderY + 16, -40, shoulderY + 72, -32, shoulderY + 112, 15, true);
    drawSilLimb(26, shoulderY + 16, 52, shoulderY + 52, 34, shoulderY + 14, 15, true);
    // Glowing minimalist tablet / data artifact held in hand
    ctx.fillStyle = '#0F172A';
    ctx.strokeStyle = rimColor;
    ctx.lineWidth = 2.5;
    roundRectPath(ctx, 20, shoulderY - 18, 28, 36, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = hexToRgba(accentHex, 0.75);
    ctx.fillRect(25, shoulderY - 10, 18, 4);
    ctx.fillStyle = hexToRgba(rimColor, 0.45);
    ctx.fillRect(25, shoulderY - 2, 14, 3);
    ctx.fillRect(25, shoulderY + 5, 16, 3);
  } else {
    drawSilLimb(-26, shoulderY + 16, -42, shoulderY + 72 + armSway * 0.3, -36, shoulderY + 118 + armSway * 0.5, 15, true);
    drawSilLimb(26, shoulderY + 16, 42, shoulderY + 72 - armSway * 0.3, 36, shoulderY + 118 - armSway * 0.5, 15, true);
  }

  // ---------------- HEAD ----------------
  ctx.save();
  ctx.translate(0, neckY - 46);
  ctx.rotate(headTilt);

  const headR = 54;
  // Soft inner volumetric dark gradient
  const hGrad = ctx.createRadialGradient(
    lightDirX * 22,
    -18,
    6,
    0,
    0,
    headR * 1.15,
  );
  hGrad.addColorStop(0, '#1D2538');
  hGrad.addColorStop(0.55, bodyFill);
  hGrad.addColorStop(1, '#05070C');
  ctx.fillStyle = hGrad;
  ctx.beginPath();
  ctx.arc(0, 0, headR, 0, Math.PI * 2);
  ctx.fill();

  // Crisp glowing arc rim-light along lit side of head
  ctx.strokeStyle = bodyEdge;
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  if (lightDirX < 0) {
    ctx.arc(0, 0, headR - 1, Math.PI * 0.68, Math.PI * 1.56);
  } else if (lightDirX > 0) {
    ctx.arc(0, 0, headR - 1, -Math.PI * 0.56, Math.PI * 0.32);
  } else {
    ctx.arc(0, 0, headR - 1, Math.PI * 1.12, Math.PI * 1.88);
  }
  ctx.stroke();

  // Signature subtle silhouette hair/accessory cues
  if (isElder) {
    ctx.fillStyle = '#1B2230';
    ctx.strokeStyle = bodyEdge;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, -headR + 8, headR + 10, 12, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (isWoman) {
    ctx.fillStyle = bodyFill;
    ctx.strokeStyle = bodyEdge;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(headR * 0.72, -headR * 0.52, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (isShadow) {
    // Sleek atmospheric fedora
    ctx.fillStyle = '#070A10';
    ctx.strokeStyle = hexToRgba(accentHex, 0.75);
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.ellipse(0, -34, 68, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, -34, -74, 68, 42, 8);
    ctx.fill();
  } else {
    // Iconic minimal glowing headband stripe (classic Miko protagonist vibe)
    ctx.fillStyle = accentHex;
    ctx.beginPath();
    ctx.rect(-headR + 4, -22, (headR - 4) * 2, 8);
    ctx.fill();
  }

  // Expressive luminous minimalist eyes (calm white/cyan/amber glow)
  const eyeShiftX = lookDir * 7;
  const eyeY = 2;
  const eyeColor = emotion === 'angry' ? '#FF5C35' : isShadow ? '#F8FAFC' : '#F1F5F9';

  if (isBlinking) {
    ctx.strokeStyle = hexToRgba(eyeColor, 0.7);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-24 + eyeShiftX, eyeY);
    ctx.lineTo(-10 + eyeShiftX, eyeY);
    ctx.moveTo(10 + eyeShiftX, eyeY);
    ctx.lineTo(24 + eyeShiftX, eyeY);
    ctx.stroke();
  } else {
    ctx.save();
    ctx.shadowColor = hexToRgba(emotion === 'angry' ? '#FF5C35' : rimColor, 0.8);
    ctx.shadowBlur = 10;
    ctx.fillStyle = eyeColor;

    const drawMikoEye = (cx: number, isLeft: boolean) => {
      ctx.save();
      ctx.translate(cx, eyeY);
      if (emotion === 'angry' || emotion === 'smug') {
        ctx.rotate(isLeft ? 0.22 : -0.22);
      } else if (emotion === 'worried') {
        ctx.rotate(isLeft ? -0.2 : 0.2);
      }
      const eW = emotion === 'shocked' ? 11 : 10;
      const eH =
        emotion === 'shocked'
          ? 12
          : emotion === 'smug' || emotion === 'suspicious'
            ? 5.5
            : 8;
      ctx.beginPath();
      ctx.ellipse(0, 0, eW, eH, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    drawMikoEye(-18 + eyeShiftX, true);
    drawMikoEye(18 + eyeShiftX, false);
    ctx.restore();
  }

  ctx.restore(); // head
  ctx.restore(); // miko figure
}

export function drawCartoonPuppet(params: DrawPuppetParams): void {
  if (params.channelStyle === 'miko') {
    drawMikoFigure(params);
    return;
  }
  if (params.channelStyle === 'stickman') {
    drawStickmanFigure(params);
    return;
  }
  const {
    ctx,
    character,
    x,
    y,
    scale,
    tSec,
    isSpeaking,
    mouthOpen,
    emotion,
    pose,
    lookDir,
    seed,
  } = params;

  const localSec = params.localSec ?? tSec;
  const lightDirX = params.lightDirX ?? -1;
  const rimColor = params.rimColor ?? '#FFE6B8';
  const ambientTint = params.ambientTint ?? '#1E2D3D';
  const emphasisPulse = clamp(params.emphasisPulse ?? 0, 0, 1);

  const isElder = character.archetype === 'elder_humble';
  const isWoman = character.archetype === 'clerk_woman';
  const isExec = character.archetype === 'exec_man' || character.archetype === 'boss_shadow';
  const isHeir = character.archetype === 'rich_heir';
  const isShadow = character.archetype === 'boss_shadow';

  // Weight-driven Tideframe performance: breathing, anticipation, follow-through, squash & stretch
  const enterT = easeOutBack(localSec / 0.34);
  const breath = Math.sin(tSec * 2.15 + seed) * 3.2;
  const weightShiftX = Math.sin(tSec * 1.15 + seed * 0.7) * (isSpeaking ? 6.5 : 3.2);
  const talkEnergy = isSpeaking ? 0.35 + mouthOpen * 0.65 : 0;
  const talkBounce = isSpeaking ? Math.abs(Math.sin(tSec * 12.8 + seed)) * 5.8 * talkEnergy : 0;

  // Squash & stretch impulse on shot hit or emphasis word
  const shockPop = emotion === 'shocked' ? Math.max(0, 1 - localSec / 0.28) * 0.08 : 0;
  const squashAmt = shockPop + emphasisPulse * 0.045 + (isSpeaking ? mouthOpen * 0.018 : 0);
  const scaleX = scale * (1 - squashAmt * 0.52);
  const scaleY = scale * (1 + squashAmt * 0.58) * (0.97 + 0.03 * enterT);

  // Expressive head lag/follow-through behind torso
  const headTilt = isSpeaking
    ? Math.sin(tSec * 4.8 + seed) * 0.055 + (emotion === 'smug' ? -0.05 : emotion === 'worried' ? 0.04 : 0)
    : Math.sin(tSec * 1.3 + seed) * 0.025 + (emotion === 'suspicious' ? -0.06 : 0);
  const torsoLean = isSpeaking
    ? Math.sin(tSec * 2.6 + seed) * 0.022 + (emotion === 'angry' ? 0.04 * lookDir : 0)
    : (emotion === 'smug' ? -0.03 * (lookDir || 1) : 0);

  // Natural double-blink cadence
  const blinkPeriod = 3.7 + (seed % 0.9);
  const blinkPhase = (tSec + seed * 1.37) % blinkPeriod;
  const isBlinking =
    (blinkPhase > blinkPeriod - 0.16 && blinkPhase < blinkPeriod) ||
    (seed > 2 && blinkPhase > blinkPeriod - 0.42 && blinkPhase < blinkPeriod - 0.31);

  // Subtle iris saccades (eye micro-glances toward speaker or horizon)
  const saccadeX = Math.sin(tSec * 1.7 + seed * 2.3) * 1.2 + Math.sin(tSec * 4.3 + seed) * 0.5;
  const saccadeY = Math.cos(tSec * 1.2 + seed * 1.9) * 0.7;

  // Grounded contact shadows (multi-layer soft ambient occlusion directly under feet)
  ctx.save();
  ctx.translate(x, y);
  const shShiftX = -lightDirX * 14;
  const outerShadow = ctx.createRadialGradient(shShiftX, 16, 12, shShiftX, 16, 118 * scale);
  outerShadow.addColorStop(0, 'rgba(14,11,8,0.42)');
  outerShadow.addColorStop(0.45, 'rgba(14,11,8,0.18)');
  outerShadow.addColorStop(1, 'rgba(14,11,8,0)');
  ctx.fillStyle = outerShadow;
  ctx.beginPath();
  ctx.ellipse(shShiftX, 16, 118 * scale, 22 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  // Tight inner AO under planted shoes
  ctx.fillStyle = 'rgba(10,8,6,0.48)';
  ctx.beginPath();
  ctx.ellipse(-34 * scale, 12, 34 * scale, 8 * scale, 0, 0, Math.PI * 2);
  ctx.ellipse(34 * scale, 12, 34 * scale, 8 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(x + weightShiftX * scale * 0.25, y);
  ctx.scale(scaleX, scaleY);

  // ---------------- LEGS & GROUNDED SHOES ----------------
  const legColor = isElder ? '#54493C' : isWoman ? '#1B2536' : '#19202C';
  const legGrad = ctx.createLinearGradient(-64, 0, 64, 0);
  legGrad.addColorStop(0, mixHex(legColor, rimColor, lightDirX < 0 ? 0.14 : 0));
  legGrad.addColorStop(0.45, legColor);
  legGrad.addColorStop(1, mixHex(shadeHex(legColor, 0.72), ambientTint, 0.28));
  ctx.fillStyle = legGrad;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.1;
  ctx.lineJoin = 'round';
  roundRectPath(ctx, -64, -84, 55, 96, 14);
  ctx.fill();
  ctx.stroke();
  roundRectPath(ctx, 9, -84, 55, 96, 14);
  ctx.fill();
  ctx.stroke();

  // Subtle pant knee creases
  ctx.strokeStyle = 'rgba(22,17,12,0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-48, -32); ctx.lineTo(-40, -14);
  ctx.moveTo(26, -34); ctx.lineTo(34, -16);
  ctx.stroke();

  // Grounded leather shoes (zero floating!)
  const heelLiftR = isSpeaking ? Math.max(0, Math.sin(tSec * 6.4 + seed)) * 2.2 : 0;
  drawShoe(ctx, -36, 4, -0.35, isElder ? '#422F24' : '#1F1A17', 0);
  drawShoe(ctx, 36, 4, 0.35, isElder ? '#422F24' : '#1F1A17', heelLiftR);

  // ---------------- TORSO / VOLUMETRIC JACKET ----------------
  ctx.save();
  ctx.translate(weightShiftX * 0.42, -breath * 0.7 - talkBounce * 0.5);
  ctx.rotate(torsoLean);

  const torsoW = isWoman ? 148 : isElder ? 176 : 166;
  const torsoH = isWoman ? 196 : 210;
  const torsoTop = -268;
  const outfitLit = mixHex(character.outfitHex, rimColor, 0.16);
  const outfitShade = mixHex(shadeHex(character.outfitHex, 0.72), ambientTint, 0.28);

  const jacketGrad = ctx.createLinearGradient(
    lightDirX < 0 ? -torsoW / 2 : torsoW / 2,
    torsoTop,
    lightDirX < 0 ? torsoW / 2 : -torsoW / 2,
    torsoTop + torsoH,
  );
  jacketGrad.addColorStop(0, outfitLit);
  jacketGrad.addColorStop(0.42, character.outfitHex);
  jacketGrad.addColorStop(0.84, shadeHex(character.outfitHex, 0.84));
  jacketGrad.addColorStop(1, outfitShade);
  ctx.fillStyle = jacketGrad;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.4;
  roundRectPath(ctx, -torsoW / 2, torsoTop, torsoW, torsoH, 36);
  ctx.fill();
  ctx.stroke();

  // Warm key rim-light gradient softly hugging the lit jacket shoulder (no hard floating stripe)
  ctx.save();
  roundRectPath(ctx, -torsoW / 2, torsoTop, torsoW, torsoH, 36);
  ctx.clip();
  const torsoRimGrad = ctx.createLinearGradient(
    lightDirX < 0 ? -torsoW / 2 : torsoW / 2,
    0,
    lightDirX < 0 ? -torsoW / 2 + 28 : torsoW / 2 - 28,
    0,
  );
  torsoRimGrad.addColorStop(0, hexToRgba(rimColor, 0.34));
  torsoRimGrad.addColorStop(1, hexToRgba(rimColor, 0));
  ctx.fillStyle = torsoRimGrad;
  ctx.fillRect(-torsoW / 2, torsoTop, torsoW, torsoH);
  ctx.restore();

  // Inner shirt column with gentle depth shading
  const shirtW = isWoman ? 52 : 58;
  const shirtGrad = ctx.createLinearGradient(-shirtW / 2, torsoTop, shirtW / 2, torsoTop);
  shirtGrad.addColorStop(0, mixHex(character.shirtHex, rimColor, 0.14));
  shirtGrad.addColorStop(0.5, character.shirtHex);
  shirtGrad.addColorStop(1, shadeHex(character.shirtHex, 0.85));
  ctx.fillStyle = shirtGrad;
  roundRectPath(ctx, -shirtW / 2, torsoTop + 6, shirtW, torsoH - 12, 8);
  ctx.fill();
  ctx.stroke();

  // Plaid pattern for humble elder shirt
  if (isElder) {
    ctx.save();
    roundRectPath(ctx, -shirtW / 2, torsoTop + 6, shirtW, torsoH - 12, 8);
    ctx.clip();
    ctx.strokeStyle = 'rgba(22,17,12,0.18)';
    ctx.lineWidth = 2;
    for (let px = -shirtW / 2 + 10; px < shirtW / 2; px += 14) {
      ctx.beginPath(); ctx.moveTo(px, torsoTop); ctx.lineTo(px, torsoTop + torsoH); ctx.stroke();
    }
    for (let py = torsoTop + 18; py < torsoTop + torsoH; py += 18) {
      ctx.beginPath(); ctx.moveTo(-shirtW / 2, py); ctx.lineTo(shirtW / 2, py); ctx.stroke();
    }
    ctx.restore();
  }

  // Suit lapels with dimensional bevel shadow
  ctx.fillStyle = shadeHex(character.outfitHex, 0.9);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.7;
  ctx.beginPath();
  ctx.moveTo(-shirtW / 2, torsoTop + 4);
  ctx.lineTo(-shirtW / 2 - 28, torsoTop + 26);
  ctx.lineTo(-shirtW / 2 - 12, torsoTop + 112);
  ctx.lineTo(-shirtW / 2, torsoTop + 82);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(shirtW / 2, torsoTop + 4);
  ctx.lineTo(shirtW / 2 + 28, torsoTop + 26);
  ctx.lineTo(shirtW / 2 + 12, torsoTop + 112);
  ctx.lineTo(shirtW / 2, torsoTop + 82);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Suit buttons
  ctx.fillStyle = '#1F2937';
  ctx.beginPath();
  ctx.arc(0, torsoTop + 138, 4.5, 0, Math.PI * 2);
  ctx.arc(0, torsoTop + 168, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Tailored comic jacket fold lines
  ctx.strokeStyle = 'rgba(22,17,12,0.28)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-torsoW / 2 + 22, torsoTop + 118); ctx.lineTo(-torsoW / 2 + 44, torsoTop + 148);
  ctx.moveTo(-torsoW / 2 + 30, torsoTop + 144); ctx.lineTo(-torsoW / 2 + 48, torsoTop + 160);
  ctx.moveTo(torsoW / 2 - 24, torsoTop + 120); ctx.lineTo(torsoW / 2 - 42, torsoTop + 150);
  ctx.stroke();

  // Scarf (woman) / Tie + gold clip + pocket square (exec/shadow)
  if (isWoman) {
    ctx.fillStyle = character.accentHex;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.1;
    ctx.beginPath();
    ctx.moveTo(-26, torsoTop + 12);
    ctx.quadraticCurveTo(-8, torsoTop + 42, 0, torsoTop + 22);
    ctx.quadraticCurveTo(8, torsoTop + 42, 26, torsoTop + 12);
    ctx.lineTo(18, torsoTop + 4);
    ctx.lineTo(-18, torsoTop + 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, -11, torsoTop + 22, 22, 76, 10);
    ctx.fill();
    ctx.stroke();
    // Metallic gold name badge
    const badgeGrad = ctx.createLinearGradient(-torsoW / 2 + 20, torsoTop + 62, -torsoW / 2 + 42, torsoTop + 88);
    badgeGrad.addColorStop(0, '#FDE68A');
    badgeGrad.addColorStop(1, '#B45309');
    ctx.fillStyle = badgeGrad;
    roundRectPath(ctx, -torsoW / 2 + 20, torsoTop + 62, 22, 28, 4);
    ctx.fill();
    ctx.stroke();
  } else if (isExec || isShadow) {
    const tieGrad = ctx.createLinearGradient(-12, torsoTop + 10, 12, torsoTop + 124);
    tieGrad.addColorStop(0, mixHex(character.accentHex, '#FFFFFF', 0.14));
    tieGrad.addColorStop(1, shadeHex(character.accentHex, 0.72));
    ctx.fillStyle = tieGrad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-9, torsoTop + 8);
    ctx.lineTo(9, torsoTop + 8);
    ctx.lineTo(13, torsoTop + 108);
    ctx.lineTo(0, torsoTop + 126);
    ctx.lineTo(-13, torsoTop + 108);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#F59E0B';
    ctx.fillRect(-14, torsoTop + 56, 28, 6);
    ctx.strokeRect(-14, torsoTop + 56, 28, 6);

    ctx.fillStyle = character.accentHex;
    ctx.beginPath();
    ctx.moveTo(torsoW / 2 - 42, torsoTop + 76);
    ctx.lineTo(torsoW / 2 - 28, torsoTop + 60);
    ctx.lineTo(torsoW / 2 - 18, torsoTop + 76);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // ---------------- ARTICULATED WEIGHTED ARMS ----------------
  const shY = torsoTop + 34;
  const lShX = -torsoW / 2 + 8;
  const rShX = torsoW / 2 - 8;
  const gestureSettle = easeOutCubic(localSec / 0.26);
  const armWave = Math.sin(tSec * (isSpeaking ? 6.2 : 1.7) + seed) * (isSpeaking ? 18 : 6.5) * gestureSettle;
  const followLag = Math.sin(tSec * (isSpeaking ? 6.2 : 1.7) + seed - 0.55) * (isSpeaking ? 10 : 3);

  // Left arm
  if (pose === 'shrug') {
    drawCapsuleLimb(ctx, lShX, shY, lShX - 42, shY + 58, 36, character.outfitHex, 4, lightDirX, rimColor);
    drawCapsuleLimb(ctx, lShX - 42, shY + 58, lShX - 78, shY + 14 + armWave * 0.4, 32, character.outfitHex, 4, lightDirX, rimColor);
    drawHand(ctx, lShX - 84, shY + 6 + followLag * 0.6, -2.5, character.skinHex, 0.88, 'open', rimColor);
  } else if (pose === 'hold_folder') {
    drawCapsuleLimb(ctx, lShX, shY, lShX - 36, shY + 86, 36, character.outfitHex, 4, lightDirX, rimColor);
    drawCapsuleLimb(ctx, lShX - 36, shY + 86, -12, shY + 104, 32, character.outfitHex, 4, lightDirX, rimColor);
    drawFolderProp(ctx, 2, shY + 94, 0.94);
    drawHand(ctx, -20, shY + 106, -1.1, character.skinHex, 0.8, 'fist', rimColor);
  } else if (pose === 'arms_crossed') {
    drawCapsuleLimb(ctx, lShX, shY, lShX - 18, shY + 78, 36, character.outfitHex, 4, lightDirX, rimColor);
    drawCapsuleLimb(ctx, lShX - 18, shY + 78, 32, shY + 82, 32, character.outfitHex, 4, lightDirX, rimColor);
  } else {
    drawCapsuleLimb(ctx, lShX, shY, lShX - 34, shY + 82, 36, character.outfitHex, 4, lightDirX, rimColor);
    drawCapsuleLimb(ctx, lShX - 34, shY + 82, lShX - 44, shY + 154 + armWave * 0.3, 32, character.outfitHex, 4, lightDirX, rimColor);
    drawHand(ctx, lShX - 46, shY + 162 + followLag * 0.4, 0.12, character.skinHex, 0.86, 'open', rimColor);
  }

  // Right arm (primary expressive gesture arm with wrist follow-through; kept tighter in two-shot)
  const effectivePose = params.inTwoShot && (pose === 'stop_hand' || pose === 'point') ? 'idle' : pose;
  if (effectivePose === 'hold_phone') {
    drawCapsuleLimb(ctx, rShX, shY, rShX + 38, shY + 78, 36, character.outfitHex, 4, lightDirX, rimColor);
    drawCapsuleLimb(ctx, rShX + 38, shY + 78, rShX - 24, shY + 42 + armWave * 0.42, 32, character.outfitHex, 4, lightDirX, rimColor);
    drawHand(ctx, rShX - 30, shY + 34 + followLag * 0.45, -0.3 + followLag * 0.01, character.skinHex, 0.92, 'phone', rimColor);
  } else if (effectivePose === 'hold_card') {
    drawCapsuleLimb(ctx, rShX, shY, rShX + 42, shY + 62, 36, character.outfitHex, 4, lightDirX, rimColor);
    drawCapsuleLimb(ctx, rShX + 42, shY + 62, rShX + 12, shY + 12 + armWave * 0.45, 32, character.outfitHex, 4, lightDirX, rimColor);
    drawHand(ctx, rShX + 6, shY + 4 + followLag * 0.45, -0.2, character.skinHex, 0.92, 'card', rimColor);
  } else if (effectivePose === 'point') {
    drawCapsuleLimb(ctx, rShX, shY, rShX + 54, shY + 16, 36, character.outfitHex, 4, lightDirX, rimColor);
    drawCapsuleLimb(ctx, rShX + 54, shY + 16, rShX + 94, shY - 38 + armWave * 0.48, 32, character.outfitHex, 4, lightDirX, rimColor);
    drawHand(ctx, rShX + 98, shY - 46 + followLag * 0.55, 0.35 + emphasisPulse * 0.14, character.skinHex, 0.9, 'point', rimColor);
  } else if (effectivePose === 'stop_hand') {
    drawCapsuleLimb(ctx, rShX, shY, rShX + 66, shY + 8, 36, character.outfitHex, 4, lightDirX, rimColor);
    drawCapsuleLimb(ctx, rShX + 66, shY + 8, rShX + 58, shY + 76 + armWave * 0.3, 32, character.outfitHex, 4, lightDirX, rimColor);
    drawHand(ctx, rShX + 56, shY + 86 + followLag * 0.3, 0.06, character.skinHex, 0.94, 'open', rimColor);
  } else if (effectivePose === 'shrug') {
    drawCapsuleLimb(ctx, rShX, shY, rShX + 42, shY + 58, 36, character.outfitHex, 4, lightDirX, rimColor);
    drawCapsuleLimb(ctx, rShX + 42, shY + 58, rShX + 78, shY + 14 + armWave * 0.4, 32, character.outfitHex, 4, lightDirX, rimColor);
    drawHand(ctx, rShX + 84, shY + 6 + followLag * 0.6, 2.5, character.skinHex, 0.88, 'open', rimColor);
  } else if (effectivePose === 'arms_crossed') {
    drawCapsuleLimb(ctx, rShX, shY, rShX + 18, shY + 78, 36, character.outfitHex, 4, lightDirX, rimColor);
    drawCapsuleLimb(ctx, rShX + 18, shY + 78, -32, shY + 82, 32, character.outfitHex, 4, lightDirX, rimColor);
  } else {
    const lift = isSpeaking ? -24 + armWave * 0.65 : 0;
    drawCapsuleLimb(ctx, rShX, shY, rShX + 34, shY + 82 + lift * 0.3, 36, character.outfitHex, 4, lightDirX, rimColor);
    drawCapsuleLimb(ctx, rShX + 34, shY + 82 + lift * 0.3, rShX + 44, shY + 150 + lift, 32, character.outfitHex, 4, lightDirX, rimColor);
    drawHand(ctx, rShX + 46, shY + 158 + lift + followLag * 0.35, -0.1, character.skinHex, 0.86, 'open', rimColor);
  }

  // ---------------- NECK & CAST JAW SHADOW ----------------
  ctx.fillStyle = shadeHex(character.skinHex, 0.86);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  roundRectPath(ctx, -20, torsoTop - 26, 40, 42, 10);
  ctx.fill();
  ctx.stroke();

  // Contact shadow cast by chin onto neck
  ctx.fillStyle = 'rgba(22,17,12,0.28)';
  ctx.beginPath();
  ctx.ellipse(0, torsoTop - 16, 18, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  // ---------------- HEAD (3D-Shaded Volumetric Cel Form) ----------------
  ctx.save();
  ctx.translate(0, torsoTop - 88 - talkBounce * 0.65 - emphasisPulse * 3);
  ctx.rotate(headTilt);

  const headW = isElder ? 128 : 114;
  const headH = isElder ? 138 : isWoman ? 152 : 156;
  const headRad = isElder ? 58 : 50;

  // Back hair layer for woman
  if (isWoman) {
    ctx.fillStyle = character.hairHex;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.arc(38, -66, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, -headW / 2 - 12, -52, headW + 24, 120, 30);
    ctx.fill();
    ctx.stroke();
  }

  // Ears
  ctx.fillStyle = shadeHex(character.skinHex, 0.9);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.8;
  ctx.beginPath();
  ctx.ellipse(-headW / 2 - 4, 6, 11, 18, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(headW / 2 + 4, 6, 11, 18, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (isWoman) {
    ctx.fillStyle = '#FFFDF7';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(-headW / 2 - 4, 24, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(headW / 2 + 4, 24, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Volumetric spherical face gradient (key warm highlight + cool shadow side)
  const keyX = lightDirX * 26;
  const faceGrad = ctx.createRadialGradient(keyX, -32, 12, 0, 12, headH * 0.72);
  faceGrad.addColorStop(0, mixHex(character.skinHex, rimColor, 0.34));
  faceGrad.addColorStop(0.55, character.skinHex);
  faceGrad.addColorStop(0.86, shadeHex(character.skinHex, 0.88));
  faceGrad.addColorStop(1, mixHex(shadeHex(character.skinHex, 0.78), ambientTint, 0.22));
  ctx.fillStyle = faceGrad;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.4;
  roundRectPath(ctx, -headW / 2, -headH / 2, headW, headH, headRad);
  ctx.fill();
  ctx.stroke();

  // Smooth volumetric rim glow hugging the lit contour (zero detached cheek stripe!)
  ctx.save();
  roundRectPath(ctx, -headW / 2, -headH / 2, headW, headH, headRad);
  ctx.clip();
  const faceRim = ctx.createLinearGradient(
    lightDirX < 0 ? -headW / 2 : headW / 2,
    0,
    lightDirX < 0 ? -headW / 2 + 24 : headW / 2 - 24,
    0,
  );
  faceRim.addColorStop(0, hexToRgba(rimColor, 0.38));
  faceRim.addColorStop(1, hexToRgba(rimColor, 0));
  ctx.fillStyle = faceRim;
  ctx.fillRect(-headW / 2, -headH / 2, headW, headH);

  // Soft cheek blush
  if (isWoman || emotion === 'happy' || emotion === 'shocked') {
    ctx.fillStyle = 'rgba(229,115,100,0.34)';
    ctx.beginPath();
    ctx.ellipse(-34, 26, 14, 7, 0, 0, Math.PI * 2);
    ctx.ellipse(34, 26, 14, 7, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Front hair style by archetype with glossy sheen arc
  ctx.fillStyle = character.hairHex;
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  if (isElder) {
    ctx.fillStyle = '#C9C4BA';
    ctx.beginPath();
    ctx.moveTo(-headW / 2 - 2, 0);
    ctx.quadraticCurveTo(-headW / 2 - 8, -32, -headW / 2 + 12, -52);
    ctx.quadraticCurveTo(-headW / 2 + 14, -22, -headW / 2 + 8, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(headW / 2 + 2, 0);
    ctx.quadraticCurveTo(headW / 2 + 8, -32, headW / 2 - 12, -52);
    ctx.quadraticCurveTo(headW / 2 - 14, -22, headW / 2 - 8, 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(22,17,12,0.45)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-headW / 2 + 14, -52); ctx.lineTo(-headW / 2 + 10, -60);
    ctx.moveTo(headW / 2 - 14, -52); ctx.lineTo(headW / 2 - 10, -60);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(22,17,12,0.26)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-24, -44); ctx.quadraticCurveTo(0, -50, 24, -44);
    ctx.moveTo(-18, -34); ctx.quadraticCurveTo(0, -38, 18, -34);
    ctx.stroke();
  } else if (isWoman) {
    ctx.beginPath();
    ctx.moveTo(-headW / 2 - 4, -6);
    ctx.quadraticCurveTo(-headW / 2 - 8, -headH / 2 - 12, 0, -headH / 2 - 10);
    ctx.quadraticCurveTo(headW / 2 + 8, -headH / 2 - 12, headW / 2 + 4, -6);
    ctx.quadraticCurveTo(headW / 2 - 8, -46, 4, -46);
    ctx.quadraticCurveTo(-headW / 2 + 16, -42, -headW / 2 - 4, -6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(rimColor, 0.34);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-30, -headH / 2 + 4);
    ctx.quadraticCurveTo(-4, -headH / 2 - 4, 24, -headH / 2 + 5);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-headW / 2 - 1, 2);
    ctx.lineTo(-headW / 2 - 3, -44);
    ctx.quadraticCurveTo(-headW / 2 - 2, -headH / 2 - 14, -22, -headH / 2 - 16);
    ctx.lineTo(24, -headH / 2 - 14);
    ctx.quadraticCurveTo(headW / 2 + 4, -headH / 2 - 10, headW / 2 + 3, -42);
    ctx.lineTo(headW / 2 + 1, 2);
    ctx.lineTo(headW / 2 - 6, -4);
    ctx.lineTo(headW / 2 - 7, -38);
    ctx.quadraticCurveTo(headW / 2 - 18, -50, 0, -48);
    ctx.quadraticCurveTo(-headW / 2 + 18, -50, -headW / 2 + 7, -38);
    ctx.lineTo(-headW / 2 + 6, -4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = hexToRgba(rimColor, 0.34);
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-30, -headH / 2 - 1); ctx.lineTo(-22, -headH / 2 + 16);
    ctx.moveTo(-12, -headH / 2 - 6); ctx.lineTo(-6, -headH / 2 + 14);
    ctx.moveTo(6, -headH / 2 - 6); ctx.lineTo(11, -headH / 2 + 14);
    ctx.moveTo(24, -headH / 2 - 2); ctx.lineTo(27, -headH / 2 + 15);
    ctx.stroke();
  }

  if (isHeir || character.hasSunglassesOnHead) {
    ctx.fillStyle = '#171717';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.8;
    roundRectPath(ctx, -40, -headH / 2 - 4, 34, 20, 7);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, 6, -headH / 2 - 4, 34, 20, 7);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-6, -headH / 2 + 4); ctx.lineTo(6, -headH / 2 + 4); ctx.stroke();
    // Specular lens glint
    ctx.strokeStyle = 'rgba(255,255,255,0.42)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-34, -headH / 2 + 2); ctx.lineTo(-24, -headH / 2 + 10);
    ctx.moveTo(12, -headH / 2 + 2); ctx.lineTo(22, -headH / 2 + 10);
    ctx.stroke();
  }

  // ---------------- EYES, CATCHLIGHTS & BROWS ----------------
  const eyeY = -6;
  const eyeOffsetX = 23;
  const pupilShiftX = clamp(lookDir, -1, 1) * 4.5 + saccadeX;
  const pupilShiftY = (isElder ? -0.6 : 0.4) + saccadeY;

  const drawEye = (ex: number) => {
    const ew = emotion === 'shocked' ? 19.5 : 16.5;
    const eh = emotion === 'shocked' ? 16 : isElder ? 9 : emotion === 'smug' || emotion === 'suspicious' ? 9.5 : 11.5;

    if (isBlinking) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(ex - ew, eyeY);
      ctx.quadraticCurveTo(ex, eyeY + 5, ex + ew, eyeY);
      ctx.stroke();
      return;
    }

    // Soft sclera gradient for rounded eyeball depth
    const scleraGrad = ctx.createRadialGradient(ex - 2, eyeY - 3, 2, ex, eyeY, ew);
    scleraGrad.addColorStop(0, '#FFFFFF');
    scleraGrad.addColorStop(0.75, '#F4F1EA');
    scleraGrad.addColorStop(1, '#D6D0C4');
    ctx.fillStyle = scleraGrad;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, ew, eh, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Pupil + subtle dark iris rim
    const pr = emotion === 'shocked' ? 3.8 : 4.8;
    const px = ex + pupilShiftX;
    const py = eyeY + pupilShiftY;
    ctx.fillStyle = isWoman ? '#3B281E' : INK;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();

    // Crisp specular eye catchlight (gives Tideframe life & presence!)
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(px - 1.6 + lightDirX * -0.8, py - 1.8, Math.max(1.4, pr * 0.34), 0, Math.PI * 2);
    ctx.fill();

    if (isWoman) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      const side = ex < 0 ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(ex + side * (ew - 2), eyeY - 4);
      ctx.lineTo(ex + side * (ew + 6), eyeY - 10);
      ctx.moveTo(ex + side * (ew - 6), eyeY - 8);
      ctx.lineTo(ex + side * (ew + 1), eyeY - 15);
      ctx.stroke();
    }

    if (isElder) {
      ctx.strokeStyle = 'rgba(22,17,12,0.28)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(ex - 11, eyeY + eh + 5);
      ctx.quadraticCurveTo(ex, eyeY + eh + 9, ex + 11, eyeY + eh + 5);
      ctx.stroke();
    }
  };

  drawEye(-eyeOffsetX);
  drawEye(eyeOffsetX);

  if (character.hasGlasses) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(-eyeOffsetX, eyeY, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(eyeOffsetX, eyeY, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-2, eyeY); ctx.lineTo(2, eyeY); ctx.stroke();
    // Subtle glass reflection diagonal
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-eyeOffsetX - 11, eyeY - 10); ctx.lineTo(-eyeOffsetX - 2, eyeY - 16);
    ctx.moveTo(eyeOffsetX - 11, eyeY - 10); ctx.lineTo(eyeOffsetX - 2, eyeY - 16);
    ctx.stroke();
  }

  // Expressive eyebrows driven by voice energy & emotion
  ctx.strokeStyle = isElder ? '#9B968D' : INK;
  ctx.lineWidth = isElder ? 6.5 : 3.8;
  ctx.lineCap = 'round';
  const browLift = (isSpeaking ? mouthOpen * 4.5 : 0) + emphasisPulse * 5;
  const bY = (emotion === 'shocked' ? -35 : emotion === 'angry' ? -24 : -26) - browLift;

  if (emotion === 'angry') {
    ctx.beginPath();
    ctx.moveTo(-eyeOffsetX - 18, bY - 6);
    ctx.lineTo(-eyeOffsetX + 16, bY + 9);
    ctx.moveTo(eyeOffsetX - 16, bY + 9);
    ctx.lineTo(eyeOffsetX + 18, bY - 6);
    ctx.stroke();
  } else if (emotion === 'worried') {
    ctx.beginPath();
    ctx.moveTo(-eyeOffsetX - 18, bY + 7);
    ctx.lineTo(-eyeOffsetX + 16, bY - 5);
    ctx.moveTo(eyeOffsetX - 16, bY - 5);
    ctx.lineTo(eyeOffsetX + 18, bY + 7);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(-eyeOffsetX - 16, bY + (emotion === 'smug' ? -1 : 2));
    ctx.quadraticCurveTo(-eyeOffsetX, bY - 6, -eyeOffsetX + 14, bY + 2);
    ctx.moveTo(eyeOffsetX - 14, bY + 2);
    ctx.quadraticCurveTo(eyeOffsetX, bY - (emotion === 'smug' ? 9 : 6), eyeOffsetX + 16, bY + 2);
    ctx.stroke();
  }

  if (emotion === 'shocked' || emotion === 'worried') {
    const sy = -24 + ((tSec * 22) % 10);
    ctx.fillStyle = '#E0F2FE';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(headW / 2 - 14, sy - 14);
    ctx.quadraticCurveTo(headW / 2 - 4, sy, headW / 2 - 14, sy + 6);
    ctx.quadraticCurveTo(headW / 2 - 24, sy, headW / 2 - 14, sy - 14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Nose with tiny shadow underside
  ctx.strokeStyle = 'rgba(22,17,12,0.16)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(-4, 19);
  ctx.quadraticCurveTo(2, 24, 10, 19);
  ctx.stroke();

  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (isElder) {
    ctx.moveTo(-9, 10);
    ctx.quadraticCurveTo(-1, 27, 11, 18);
    ctx.quadraticCurveTo(15, 11, 7, 7);
  } else {
    ctx.moveTo(0, -1);
    ctx.lineTo(-4, 17);
    ctx.quadraticCurveTo(2, 21, 8, 17);
  }
  ctx.stroke();

  if (isElder || character.hasMustache) {
    ctx.fillStyle = isElder ? '#D4CFC7' : character.hairHex;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 26);
    ctx.quadraticCurveTo(-24, 24, -30, 46);
    ctx.quadraticCurveTo(-14, 36, 0, 38);
    ctx.quadraticCurveTo(14, 36, 30, 46);
    ctx.quadraticCurveTo(24, 24, 0, 26);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // ---------------- LIP-SYNC MOUTH ----------------
  const mY = isElder || character.hasMustache ? 49 : 42;
  const openAmt = isSpeaking ? Math.max(0.08, mouthOpen) : 0;

  if (openAmt > 0.14 || emotion === 'shocked') {
    const mh = emotion === 'shocked' && !isSpeaking ? 15 : 6 + openAmt * 21;
    const mw = 17 + openAmt * 8 + Math.sin(tSec * 19) * (isSpeaking ? 1.8 : 0);
    ctx.fillStyle = '#3B0F11';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.ellipse(0, mY, mw, mh, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, mY, mw - 2, mh - 2, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(-mw, mY - mh, mw * 2, 8);
    ctx.fillStyle = '#D95D66';
    ctx.beginPath();
    ctx.ellipse(0, mY + mh * 0.7, mw * 0.65, mh * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else if (emotion === 'happy' || emotion === 'smug') {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(-15, mY - 2);
    ctx.quadraticCurveTo(0, mY + (emotion === 'happy' ? 11 : 5), 17, mY - 4);
    ctx.stroke();
  } else if (emotion === 'angry' || emotion === 'worried') {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(-14, mY + 6);
    ctx.quadraticCurveTo(0, mY - 4, 14, mY + 6);
    ctx.stroke();
  } else {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(-14, mY);
    ctx.lineTo(14, mY);
    ctx.stroke();
  }

  // Strictly clipped dramatic half-shadow for mysterious shadow boss
  if (isShadow) {
    ctx.save();
    roundRectPath(ctx, -headW / 2, -headH / 2, headW, headH, headRad);
    ctx.clip();
    const shGrad = ctx.createLinearGradient(-headW / 2, 0, 10, 0);
    shGrad.addColorStop(0, 'rgba(8,12,18,0.52)');
    shGrad.addColorStop(0.85, 'rgba(8,12,18,0.18)');
    shGrad.addColorStop(1, 'rgba(8,12,18,0)');
    ctx.fillStyle = shGrad;
    ctx.fillRect(-headW / 2, -headH / 2 - 4, headW * 0.62, headH + 8);
    ctx.restore();
  }

  ctx.restore(); // end head
  ctx.restore(); // end torso
  ctx.restore(); // end puppet
}
