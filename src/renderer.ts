import { getCoinSetDef, getStrikerDef } from './cosmetics';
import { CarromPhysicsWorld, getPockets } from './physics';
import { AimState, CoinSetId, Piece, PlayerId, StrikerSkin } from './types';

interface Particle {
  x: number; // normalized board coords (0..1)
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  kind: 'spark' | 'dust' | 'ring' | 'petal';
}

interface TrailPoint {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

export interface BoardLayout {
  canvasW: number;
  canvasH: number;
  dpr: number;
  outerX: number;
  outerY: number;
  outerSize: number;
  frameWidth: number;
  playX: number;
  playY: number;
  playSize: number;
}

export class CarromRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private woodImg: HTMLImageElement | null = null;
  private woodLoaded = false;

  private boardCache: HTMLCanvasElement | null = null;
  private cachedPlaySize = 0;
  private cachedDpr = 0;

  public layout: BoardLayout = {
    canvasW: 600,
    canvasH: 600,
    dpr: 1,
    outerX: 0,
    outerY: 0,
    outerSize: 600,
    frameWidth: 30,
    playX: 30,
    playY: 30,
    playSize: 540,
  };

  private particles: Particle[] = [];
  private trail: TrailPoint[] = [];
  private trailEmitAccum = 0;
  private time = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    this.ctx = ctx;

    const img = new Image();
    img.src = 'assets/board_wood.png';
    img.onload = () => {
      this.woodImg = img;
      this.woodLoaded = true;
      this.boardCache = null;
    };
  }

  public resize(cssW: number, cssH: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(180, Math.floor(cssW));
    const h = Math.max(180, Math.floor(cssH));

    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;

    const pad = Math.max(6, Math.min(w, h) * 0.02);
    const outerSize = Math.floor(Math.min(w, h) - pad * 2);
    const outerX = Math.floor((w - outerSize) / 2);
    const outerY = Math.floor((h - outerSize) / 2);
    const frameWidth = Math.max(14, Math.round(outerSize * 0.052));
    const playSize = outerSize - frameWidth * 2;
    const playX = outerX + frameWidth;
    const playY = outerY + frameWidth;

    this.layout = {
      canvasW: w,
      canvasH: h,
      dpr,
      outerX,
      outerY,
      outerSize,
      frameWidth,
      playX,
      playY,
      playSize,
    };

    if (this.cachedPlaySize !== playSize || this.cachedDpr !== dpr) {
      this.boardCache = null;
    }
  }

  public clientToBoard(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    return {
      x: (localX - this.layout.playX) / this.layout.playSize,
      y: (localY - this.layout.playY) / this.layout.playSize,
    };
  }

  public spawnCollisionParticles(
    x: number,
    y: number,
    speed: number,
    kind: 'coin-coin' | 'striker-coin' | 'cushion'
  ): void {
    const intensity = Math.max(0.22, Math.min(1, speed / 1.45));
    const sparkCount = kind === 'cushion' ? Math.round(2 + intensity * 3) : Math.round(3 + intensity * 6);
    const dustCount = Math.round(2 + intensity * 4);

    const sparkColors =
      kind === 'striker-coin'
        ? ['#fff9ec', '#ffd782', '#ffb6c9']
        : kind === 'coin-coin'
          ? ['#fffdf6', '#ffe4a8', '#ffd1dc']
          : ['#fff3e0', '#f7d6d0'];

    for (let i = 0; i < sparkCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (0.11 + Math.random() * 0.26) * intensity;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0,
        maxLife: 0.14 + Math.random() * 0.14,
        size: 1.5 + Math.random() * 1.8,
        color: sparkColors[i % sparkColors.length],
        kind: 'spark',
      });
    }

    // Soft boric-powder dust puffs
    for (let i = 0; i < dustCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (0.03 + Math.random() * 0.09) * intensity;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 0.012,
        y: y + (Math.random() - 0.5) * 0.012,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0,
        maxLife: 0.22 + Math.random() * 0.18,
        size: 2.2 + Math.random() * 3.4,
        color: 'rgba(255, 250, 245, 0.65)',
        kind: 'dust',
      });
    }

    if (this.particles.length > 150) {
      this.particles.splice(0, this.particles.length - 150);
    }
  }

  public spawnPocketCelebration(x: number, y: number, isQueen: boolean, isFoul: boolean): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: isQueen ? 0.55 : 0.38,
      size: isQueen ? 0.092 : 0.068,
      color: isQueen ? '#ff5478' : isFoul ? '#d96c78' : '#f3c669',
      kind: 'ring',
    });

    const count = isQueen ? 18 : isFoul ? 8 : 11;
    const colors = isQueen
      ? ['#ff6b8b', '#ffe082', '#ffd1dc', '#ffffff']
      : isFoul
        ? ['#e07a84', '#b84c5c']
        : ['#ffd980', '#ffb7c8', '#ffffff'];

    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const spd = 0.08 + Math.random() * (isQueen ? 0.28 : 0.18);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0,
        maxLife: 0.34 + Math.random() * 0.22,
        size: isQueen ? 3.2 + Math.random() * 2.2 : 2.1 + Math.random() * 1.8,
        color: colors[i % colors.length],
        kind: isQueen && i % 2 === 0 ? 'petal' : 'spark',
      });
    }
  }

  public emitStrikerTrail(x: number, y: number, speed: number, skin: StrikerSkin, dt: number): void {
    if (speed < 0.22) return;
    this.trailEmitAccum += dt;
    if (this.trailEmitAccum < 0.014) return;
    this.trailEmitAccum = 0;

    const def = getStrikerDef(skin);
    const colors = def.palette.trail;
    const intensity = Math.min(1, speed / 1.8);
    this.trail.push({
      x: x + (Math.random() - 0.5) * 0.012,
      y: y + (Math.random() - 0.5) * 0.012,
      life: 0,
      maxLife: 0.22 + intensity * 0.14,
      color: colors[Math.floor(Math.random() * colors.length)],
      size: 0.014 + intensity * 0.018,
    });
    if (this.trail.length > 48) {
      this.trail.splice(0, this.trail.length - 48);
    }
  }

  public updateParticles(dt: number): void {
    this.time += dt;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const drag = p.kind === 'dust' || p.kind === 'petal' ? 0.91 : 0.93;
      p.vx *= drag;
      p.vy *= drag;
    }

    for (let i = this.trail.length - 1; i >= 0; i--) {
      const t = this.trail[i];
      t.life += dt;
      if (t.life >= t.maxLife) {
        this.trail.splice(i, 1);
      }
    }
  }

  private drawSakuraFlower(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    r: number,
    petalColor: string,
    strokeColor: string,
    centerColor = '#f5c768'
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < 5; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / 5 - Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-r * 0.42, -r * 0.58, -r * 0.14, -r * 0.96);
      ctx.lineTo(0, -r * 0.8);
      ctx.lineTo(r * 0.14, -r * 0.96);
      ctx.quadraticCurveTo(r * 0.42, -r * 0.58, 0, 0);
      ctx.closePath();
      ctx.fillStyle = petalColor;
      ctx.fill();
      if (strokeColor) {
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = Math.max(0.65, r * 0.08);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = centerColor;
    ctx.fill();
    ctx.restore();
  }

  private buildBoardCache(world: CarromPhysicsWorld): void {
    const { outerSize, frameWidth, playSize, dpr } = this.layout;
    const c = document.createElement('canvas');
    c.width = Math.round(outerSize * dpr);
    c.height = Math.round(outerSize * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);

    const rOuter = Math.round(outerSize * 0.056);
    const rInner = Math.round(playSize * 0.028);

    // 1. Pastel Rose-Wood Frame with Brushed Gold Corner Pocket Guards
    this.drawSakuraFrame(ctx, outerSize, frameWidth, rOuter, rInner);

    // 2. Light Creamy Birch / Maple Wood Playing Surface
    ctx.save();
    this.roundRectPath(ctx, frameWidth, frameWidth, playSize, playSize, rInner);
    ctx.clip();

    const mapleBase = ctx.createRadialGradient(
      frameWidth + playSize * 0.5,
      frameWidth + playSize * 0.48,
      playSize * 0.05,
      frameWidth + playSize * 0.5,
      frameWidth + playSize * 0.5,
      playSize * 0.76
    );
    mapleBase.addColorStop(0, '#faecd9');
    mapleBase.addColorStop(0.55, '#f2ddc3');
    mapleBase.addColorStop(1, '#e6caa8');
    ctx.fillStyle = mapleBase;
    ctx.fillRect(frameWidth, frameWidth, playSize, playSize);

    if (this.woodLoaded && this.woodImg) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.translate(frameWidth + playSize / 2, frameWidth + playSize / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(this.woodImg, -playSize / 2, -playSize / 2, playSize, playSize);
      ctx.restore();

      // Soft warm cream-birch luminosity veil
      const veil = ctx.createRadialGradient(
        frameWidth + playSize * 0.5,
        frameWidth + playSize * 0.46,
        playSize * 0.05,
        frameWidth + playSize * 0.5,
        frameWidth + playSize * 0.5,
        playSize * 0.72
      );
      veil.addColorStop(0, 'rgba(255, 250, 240, 0.34)');
      veil.addColorStop(0.7, 'rgba(248, 224, 198, 0.12)');
      veil.addColorStop(1, 'rgba(196, 144, 114, 0.14)');
      ctx.fillStyle = veil;
      ctx.fillRect(frameWidth, frameWidth, playSize, playSize);
    }

    // 3. Pastel Rose-Gold & Sakura Carrom Markings
    ctx.save();
    ctx.translate(frameWidth, frameWidth);
    this.drawBoardMarkings(ctx, playSize, world);
    ctx.restore();

    // 4. Soft Recessed Inner Bevel Shadow
    ctx.save();
    ctx.strokeStyle = 'rgba(138, 86, 78, 0.25)';
    ctx.lineWidth = Math.max(5, playSize * 0.015);
    this.roundRectPath(ctx, frameWidth - 1, frameWidth - 1, playSize + 2, playSize + 2, rInner + 1);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(154, 96, 92, 0.48)';
    ctx.lineWidth = Math.max(1.8, playSize * 0.004);
    this.roundRectPath(ctx, frameWidth, frameWidth, playSize, playSize, rInner);
    ctx.stroke();
    ctx.restore();

    // 5. Corner Pockets (Velvet Mauve-Plum Interior with Rose-Gold Rim)
    const pockets = getPockets(world.cfg);
    const pr = world.cfg.pocketVisualRadius * playSize;

    for (const pk of pockets) {
      const px = frameWidth + pk.x * playSize;
      const py = frameWidth + pk.y * playSize;

      // Soft rose-pink & gold chamfered rim
      const outerRim = ctx.createLinearGradient(px - pr, py - pr, px + pr, py + pr);
      outerRim.addColorStop(0, '#c78c8b');
      outerRim.addColorStop(0.5, '#f2c8c4');
      outerRim.addColorStop(1, '#fff1e0');
      ctx.beginPath();
      ctx.arc(px, py, pr + 2.5, 0, Math.PI * 2);
      ctx.fillStyle = outerRim;
      ctx.fill();

      // Deep velvet plum-brown pocket well
      const holeGrad = ctx.createRadialGradient(
        px + pr * 0.14,
        py + pr * 0.14,
        pr * 0.08,
        px,
        py,
        pr
      );
      holeGrad.addColorStop(0, '#3e2329');
      holeGrad.addColorStop(0.68, '#5a363e');
      holeGrad.addColorStop(0.92, '#7d4e58');
      holeGrad.addColorStop(1, '#9c6872');
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fillStyle = holeGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(px, py, pr - 0.8, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(48, 22, 28, 0.65)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    ctx.restore();

    this.boardCache = c;
    this.cachedPlaySize = playSize;
    this.cachedDpr = dpr;
  }

  private drawSakuraFrame(
    ctx: CanvasRenderingContext2D,
    S: number,
    fw: number,
    rOuter: number,
    rInner: number
  ): void {
    ctx.save();
    this.roundRectPath(ctx, 0, 0, S, S, rOuter);
    ctx.clip();

    // Soft pastel rose-wood frame base gradient
    const frameGrad = ctx.createLinearGradient(0, 0, S, S);
    frameGrad.addColorStop(0, '#f3d0ca');
    frameGrad.addColorStop(0.35, '#e8bab4');
    frameGrad.addColorStop(0.7, '#dfa8a4');
    frameGrad.addColorStop(1, '#cfa09d');
    ctx.fillStyle = frameGrad;
    ctx.fillRect(0, 0, S, S);

    // Subtle brushed top-left wood bevel highlight
    ctx.strokeStyle = 'rgba(255, 248, 244, 0.72)';
    ctx.lineWidth = Math.max(2, fw * 0.16);
    this.roundRectPath(ctx, fw * 0.2, fw * 0.2, S - fw * 0.4, S - fw * 0.4, Math.max(6, rOuter - fw * 0.18));
    ctx.stroke();

    // Delicate rose-gold pinstripe & sakura floral ornament along each of the 4 sides
    const mid = S / 2;
    const drawSideTrim = (rot: number) => {
      ctx.save();
      ctx.translate(mid, mid);
      ctx.rotate(rot);
      ctx.translate(-mid, -mid);

      ctx.strokeStyle = 'rgba(182, 122, 114, 0.65)';
      ctx.lineWidth = Math.max(1, fw * 0.055);
      ctx.beginPath();
      ctx.moveTo(S * 0.2, fw * 0.5);
      ctx.lineTo(S * 0.44, fw * 0.5);
      ctx.moveTo(S * 0.56, fw * 0.5);
      ctx.lineTo(S * 0.8, fw * 0.5);
      ctx.stroke();

      // Center etched sakura flower on frame edge
      this.drawSakuraFlower(ctx, mid, fw * 0.5, fw * 0.34, '#fde8e4', '#c98884', '#f4c86a');
      ctx.restore();
    };

    for (let i = 0; i < 4; i++) {
      drawSideTrim((i * Math.PI) / 2);
    }

    // Brushed Pastel-Gold Corner Pocket Guards (L-shaped rounded brass/gold caps)
    const guardLen = S * 0.148;
    const drawCornerGuard = (rot: number) => {
      ctx.save();
      ctx.translate(mid, mid);
      ctx.rotate(rot);
      ctx.translate(-mid, -mid);

      const g = ctx.createLinearGradient(0, 0, guardLen, guardLen);
      g.addColorStop(0, '#fff2c2');
      g.addColorStop(0.45, '#f2cd7c');
      g.addColorStop(1, '#d4a354');

      ctx.fillStyle = g;
      ctx.strokeStyle = '#a87c3e';
      ctx.lineWidth = Math.max(1.2, fw * 0.06);

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(guardLen, 0);
      ctx.quadraticCurveTo(guardLen, fw * 0.95, guardLen - fw * 0.35, fw * 1.05);
      ctx.lineTo(fw * 1.05, fw * 1.05);
      ctx.lineTo(fw * 1.05, guardLen - fw * 0.35);
      ctx.quadraticCurveTo(fw * 0.95, guardLen, 0, guardLen);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Tiny gold sakura detail in the corner guard
      this.drawSakuraFlower(ctx, fw * 0.54, fw * 0.54, fw * 0.28, '#fff5d6', '#b88842', '#e89ca8');
      ctx.restore();
    };

    for (let i = 0; i < 4; i++) {
      drawCornerGuard((i * Math.PI) / 2);
    }

    // Crisp outer border lip
    ctx.strokeStyle = 'rgba(150, 96, 92, 0.62)';
    ctx.lineWidth = 2;
    this.roundRectPath(ctx, 1, 1, S - 2, S - 2, rOuter - 1);
    ctx.stroke();

    // Inner rim
    ctx.strokeStyle = 'rgba(156, 100, 92, 0.5)';
    ctx.lineWidth = 2;
    this.roundRectPath(ctx, fw - 1, fw - 1, S - fw * 2 + 2, S - fw * 2 + 2, rInner + 1);
    ctx.stroke();

    ctx.restore();
  }

  private drawBoardMarkings(
    ctx: CanvasRenderingContext2D,
    S: number,
    world: CarromPhysicsWorld
  ): void {
    const inkRose = '#c57e87';
    const inkRoseSoft = 'rgba(197, 126, 135, 0.48)';
    const inkGold = '#d6a45b';

    const cx = 0.5 * S;
    const cy = 0.5 * S;
    const outerR = 0.16 * S;
    const innerR = world.cfg.coinRadius * 1.08 * S;

    // 1. Ornate Sakura Blossom Center Circle
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 245, 240, 0.42)';
    ctx.fill();
    ctx.strokeStyle = inkRose;
    ctx.lineWidth = Math.max(1.8, S * 0.0034);
    ctx.stroke();

    // Inner gold delicate ring
    ctx.beginPath();
    ctx.arc(cx, cy, outerR * 0.93, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(214, 164, 91, 0.6)';
    ctx.lineWidth = Math.max(1, S * 0.0018);
    ctx.stroke();

    // 8 delicate sakura blossoms arranged around the center medallion
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      const fx = cx + Math.cos(a) * outerR * 0.66;
      const fy = cy + Math.sin(a) * outerR * 0.66;
      this.drawSakuraFlower(
        ctx,
        fx,
        fy,
        outerR * 0.2,
        'rgba(247, 184, 198, 0.65)',
        'rgba(197, 126, 135, 0.55)',
        '#f2c978'
      );
    }

    // Center Queen ring
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(232, 128, 148, 0.18)';
    ctx.fill();
    ctx.strokeStyle = inkRose;
    ctx.lineWidth = Math.max(1.5, S * 0.0028);
    ctx.stroke();
    ctx.restore();

    // 2. Four Diagonal Arrows pointing toward corner pockets with curved tail arcs
    const arrowInner = 0.275 * S;
    const arrowOuter = 0.545 * S;
    const corners = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];

    ctx.save();
    ctx.strokeStyle = inkRose;
    ctx.fillStyle = inkRose;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [sx, sy] of corners) {
      const invSqrt2 = Math.SQRT1_2;
      const x1 = cx + sx * invSqrt2 * arrowInner;
      const y1 = cy + sy * invSqrt2 * arrowInner;
      const x2 = cx + sx * invSqrt2 * arrowOuter;
      const y2 = cy + sy * invSqrt2 * arrowOuter;
      const dirA = Math.atan2(sy, sx);

      ctx.lineWidth = Math.max(1.4, S * 0.0026);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Filled neat arrowhead
      const headLen = S * 0.024;
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - Math.cos(dirA - 0.44) * headLen, y2 - Math.sin(dirA - 0.44) * headLen);
      ctx.lineTo(x2 - Math.cos(dirA + 0.44) * headLen, y2 - Math.sin(dirA + 0.44) * headLen);
      ctx.closePath();
      ctx.fill();

      // Decorative curved tail arc with small arrowheads
      const tailArcR = S * 0.044;
      ctx.lineWidth = Math.max(1.3, S * 0.0024);
      ctx.beginPath();
      ctx.arc(x1, y1, tailArcR, dirA + Math.PI * 0.26, dirA + Math.PI * 1.74);
      ctx.stroke();

      for (const endA of [dirA + Math.PI * 0.26, dirA + Math.PI * 1.74]) {
        const bx = x1 + Math.cos(endA) * tailArcR;
        const by = y1 + Math.sin(endA) * tailArcR;
        ctx.beginPath();
        ctx.arc(bx, by, Math.max(1.3, S * 0.0026), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    // 3. Four Symmetric Pastel Rose Baselines with Sakura-Etched End Circles
    const minX = world.cfg.baselineMinX * S;
    const maxX = world.cfg.baselineMaxX * S;
    const baseOffset = world.cfg.baselineY2 * S;
    const bandHalf = 0.024 * S;
    const discR = bandHalf * 1.08;

    const drawEndMedallion = (ex: number, ey: number) => {
      ctx.beginPath();
      ctx.arc(ex, ey, discR, 0, Math.PI * 2);
      ctx.fillStyle = '#fae5dc';
      ctx.fill();
      ctx.strokeStyle = inkRose;
      ctx.lineWidth = Math.max(1.6, S * 0.003);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(ex, ey, discR * 0.78, 0, Math.PI * 2);
      ctx.strokeStyle = inkGold;
      ctx.lineWidth = Math.max(1, S * 0.0018);
      ctx.stroke();

      this.drawSakuraFlower(ctx, ex, ey, discR * 0.56, '#f6c2cc', inkRoseSoft, '#f2c86b');
    };

    const drawBaseline = (horizontal: boolean, pos: number) => {
      ctx.save();
      const len = maxX - minX;

      if (horizontal) {
        ctx.fillStyle = 'rgba(255, 246, 242, 0.26)';
        ctx.beginPath();
        ctx.roundRect(minX - discR, pos - bandHalf, len + discR * 2, bandHalf * 2, bandHalf);
        ctx.fill();

        ctx.strokeStyle = inkRose;
        ctx.lineWidth = Math.max(1.6, S * 0.003);
        ctx.beginPath();
        ctx.moveTo(minX, pos - bandHalf);
        ctx.lineTo(maxX, pos - bandHalf);
        ctx.moveTo(minX, pos + bandHalf);
        ctx.lineTo(maxX, pos + bandHalf);
        ctx.stroke();

        drawEndMedallion(minX, pos);
        drawEndMedallion(maxX, pos);
      } else {
        ctx.fillStyle = 'rgba(255, 246, 242, 0.26)';
        ctx.beginPath();
        ctx.roundRect(pos - bandHalf, minX - discR, bandHalf * 2, len + discR * 2, bandHalf);
        ctx.fill();

        ctx.strokeStyle = inkRose;
        ctx.lineWidth = Math.max(1.6, S * 0.003);
        ctx.beginPath();
        ctx.moveTo(pos - bandHalf, minX);
        ctx.lineTo(pos - bandHalf, maxX);
        ctx.moveTo(pos + bandHalf, minX);
        ctx.lineTo(pos + bandHalf, maxX);
        ctx.stroke();

        drawEndMedallion(pos, minX);
        drawEndMedallion(pos, maxX);
      }
      ctx.restore();
    };

    drawBaseline(true, baseOffset);
    drawBaseline(true, S - baseOffset);
    drawBaseline(false, baseOffset);
    drawBaseline(false, S - baseOffset);
  }

  public render(
    world: CarromPhysicsWorld,
    activePlayer: PlayerId,
    phase: 'aiming' | 'moving' | 'settling',
    strikerValid: boolean,
    aim: AimState,
    showAimGuide: boolean,
    strikerSkin: StrikerSkin = 'sakura-pearl',
    canLocalControl = true,
    coinSet: CoinSetId = 'sakura-blossom'
  ): void {
    const { canvasW, canvasH, dpr, outerX, outerY, outerSize, playX, playY, playSize } = this.layout;
    const ctx = this.ctx;

    if (!this.boardCache) {
      this.buildBoardCache(world);
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvasW, canvasH);

    // 1. Soft pastel rose-plum drop shadow under the wooden board
    ctx.save();
    ctx.shadowColor = 'rgba(136, 78, 96, 0.32)';
    ctx.shadowBlur = Math.max(18, outerSize * 0.042);
    ctx.shadowOffsetY = Math.max(7, outerSize * 0.016);
    this.roundRectPath(ctx, outerX, outerY, outerSize, outerSize, outerSize * 0.056);
    ctx.fillStyle = '#e5b8b4';
    ctx.fill();
    ctx.restore();

    // 2. Blit cached sakura maple board
    if (this.boardCache) {
      ctx.drawImage(this.boardCache, outerX, outerY, outerSize, outerSize);
    }

    // 3. Soft glowing baseline highlight during aiming
    if (phase === 'aiming' && canLocalControl) {
      const baseY =
        playY +
        (activePlayer === 1 ? world.cfg.baselineY1 : world.cfg.baselineY2) * playSize;
      const minX = playX + world.cfg.baselineMinX * playSize;
      const maxX = playX + world.cfg.baselineMaxX * playSize;
      const pulse = 0.2 + 0.1 * Math.sin(this.time * 3.8);

      ctx.save();
      ctx.strokeStyle = `rgba(255, 184, 206, ${pulse.toFixed(3)})`;
      ctx.lineWidth = Math.max(10, playSize * 0.046);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(minX, baseY);
      ctx.lineTo(maxX, baseY);
      ctx.stroke();
      ctx.restore();
    }

    // 4. Direct touch-to-drag affordance & aiming overlay
    const striker = world.getStriker();
    if (phase === 'aiming' && striker && striker.active) {
      const sx = playX + striker.x * playSize;
      const sy = playY + striker.y * playSize;
      const sr = striker.radius * playSize;

      if (!aim.dragging) {
        if (canLocalControl) {
          const pulse = 0.5 + 0.5 * Math.sin(this.time * 4.2);
          ctx.save();
          // Pulsing halo ring around striker
          ctx.beginPath();
          ctx.arc(sx, sy, sr * (1.22 + pulse * 0.1), 0, Math.PI * 2);
          ctx.strokeStyle = strikerValid
            ? `rgba(235, 132, 162, ${0.55 + pulse * 0.35})`
            : `rgba(224, 58, 78, ${0.78 + pulse * 0.22})`;
          ctx.lineWidth = strikerValid ? 2.4 : 3.2;
          ctx.setLineDash(strikerValid ? [5, 5] : []);
          ctx.stroke();
          ctx.setLineDash([]);

          // Subtle left & right slide chevron hints on the striker itself!
          const chevDist = sr * (1.42 + pulse * 0.12);
          const chevSize = Math.max(5, sr * 0.32);
          ctx.strokeStyle = strikerValid
            ? `rgba(214, 110, 138, ${0.65 + pulse * 0.3})`
            : 'rgba(224, 58, 78, 0.9)';
          ctx.lineWidth = 2.4;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';

          // Left chevron
          ctx.beginPath();
          ctx.moveTo(sx - chevDist + chevSize * 0.6, sy - chevSize);
          ctx.lineTo(sx - chevDist, sy);
          ctx.lineTo(sx - chevDist + chevSize * 0.6, sy + chevSize);
          ctx.stroke();

          // Right chevron
          ctx.beginPath();
          ctx.moveTo(sx + chevDist - chevSize * 0.6, sy - chevSize);
          ctx.lineTo(sx + chevDist, sy);
          ctx.lineTo(sx + chevDist - chevSize * 0.6, sy + chevSize);
          ctx.stroke();

          ctx.restore();
        }
      } else {
        this.drawAimingOverlay(ctx, world, striker, aim, showAimGuide, strikerSkin);
      }
    }

    // 4.5 Striker motion trail underneath pieces
    this.drawTrail(ctx, playX, playY, playSize);

    // 5. Render coins first, striker on top
    for (const p of world.pieces) {
      if (p.kind === 'striker') continue;
      if (!p.active && !p.pocketing) continue;
      this.drawPiece(ctx, p, playX, playY, playSize, strikerSkin, coinSet);
    }

    if (striker && (striker.active || striker.pocketing)) {
      this.drawPiece(ctx, striker, playX, playY, playSize, strikerSkin, coinSet);
    }

    // 6. Particles
    this.drawParticles(ctx, playX, playY, playSize);

    ctx.restore();
  }

  private drawTrail(
    ctx: CanvasRenderingContext2D,
    playX: number,
    playY: number,
    playSize: number
  ): void {
    if (this.trail.length === 0) return;
    ctx.save();
    for (const t of this.trail) {
      const ratio = 1 - t.life / t.maxLife;
      if (ratio <= 0) continue;
      const sx = playX + t.x * playSize;
      const sy = playY + t.y * playSize;
      const r = t.size * playSize * (0.35 + ratio * 0.65);
      ctx.globalAlpha = ratio * 0.45;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = t.color;
      ctx.fill();
    }
    ctx.restore();
  }

  private drawAimingOverlay(
    ctx: CanvasRenderingContext2D,
    world: CarromPhysicsWorld,
    striker: Piece,
    aim: AimState,
    showAimGuide: boolean,
    strikerSkin: StrikerSkin
  ): void {
    const { playX, playY, playSize } = this.layout;
    const sx = playX + striker.x * playSize;
    const sy = playY + striker.y * playSize;
    const sr = striker.radius * playSize;
    const p = aim.power;
    const strikerDef = getStrikerDef(strikerSkin);

    // Pastel rose-gold -> peach-coral -> vibrant ruby power gradient
    const ringColor =
      p < 0.48
        ? `rgba(242, 168, 120, ${0.76 + p * 0.22})`
        : p < 0.82
          ? `rgba(238, 118, 146, ${0.84 + p * 0.14})`
          : `rgba(220, 62, 102, 0.96)`;

    // 1. Expanding pastel power ring around striker
    const ringR = sr * (1.22 + p * 1.9);
    ctx.save();
    const glowGrad = ctx.createRadialGradient(sx, sy, sr * 0.9, sx, sy, ringR);
    glowGrad.addColorStop(0, 'rgba(255, 224, 232, 0.1)');
    glowGrad.addColorStop(0.75, 'rgba(245, 176, 194, 0.24)');
    glowGrad.addColorStop(1, ringColor);
    ctx.beginPath();
    ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
    ctx.fillStyle = glowGrad;
    ctx.fill();
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // 2. Pullback tether & pearl handle
    const pullScreenX = playX + aim.pullX * playSize;
    const pullScreenY = playY + aim.pullY * playSize;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(pullScreenX, pullScreenY);
    ctx.strokeStyle = 'rgba(255, 250, 246, 0.9)';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pullScreenX, pullScreenY, Math.max(7, sr * 0.36), 0, Math.PI * 2);
    ctx.fillStyle = aim.valid ? ringColor : 'rgba(176, 146, 152, 0.78)';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    if (aim.valid) {
      // 3. Reference-style dotted pastel rose-gold aim arrow (length scaled by striker aimMult)
      if (showAimGuide) {
        const guideLen = 0.68 * strikerDef.aimMult;
        const guide = world.computeAimGuide(striker.x, striker.y, aim.angle, guideLen);
        const gx = playX + guide.endX * playSize;
        const gy = playY + guide.endY * playSize;

        // Rose-gold outer stroke + cream inner dashed line
        ctx.beginPath();
        ctx.setLineDash([7, 6]);
        ctx.moveTo(sx + Math.cos(aim.angle) * (sr * 1.05), sy + Math.sin(aim.angle) * (sr * 1.05));
        ctx.lineTo(gx, gy);
        ctx.strokeStyle = 'rgba(196, 108, 126, 0.85)';
        ctx.lineWidth = 4.2;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.setLineDash([7, 6]);
        ctx.moveTo(sx + Math.cos(aim.angle) * (sr * 1.05), sy + Math.sin(aim.angle) * (sr * 1.05));
        ctx.lineTo(gx, gy);
        ctx.strokeStyle = '#fff6e8';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.setLineDash([]);

        // Crisp cream/rose arrowhead near contact point
        const head = Math.max(9, sr * 0.54);
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx - Math.cos(aim.angle - 0.45) * head, gy - Math.sin(aim.angle - 0.45) * head);
        ctx.lineTo(gx - Math.cos(aim.angle + 0.45) * head, gy - Math.sin(aim.angle + 0.45) * head);
        ctx.closePath();
        ctx.fillStyle = '#fff4e0';
        ctx.fill();
        ctx.strokeStyle = '#c87386';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Ghost striker ring at contact
        ctx.beginPath();
        ctx.arc(gx, gy, sr * 0.92, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 246, 236, 0.88)';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Target coin initial deflection hint
        if (
          guide.hitType === 'coin' &&
          guide.hitCoinX !== undefined &&
          guide.hitCoinY !== undefined &&
          guide.hitCoinDirX !== undefined &&
          guide.hitCoinDirY !== undefined
        ) {
          const cx = playX + guide.hitCoinX * playSize;
          const cy = playY + guide.hitCoinY * playSize;
          const len = playSize * 0.135 * strikerDef.aimMult;
          ctx.beginPath();
          ctx.setLineDash([4, 4]);
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + guide.hitCoinDirX * len, cy + guide.hitCoinDirY * len);
          ctx.strokeStyle = 'rgba(222, 78, 112, 0.9)';
          ctx.lineWidth = 2.4;
          ctx.stroke();
          ctx.setLineDash([]);
        }
      } else {
        // Minimal directional arrow when guide is OFF
        const arrowLen = sr * (1.45 + p * 2.1);
        const ax = sx + Math.cos(aim.angle) * arrowLen;
        const ay = sy + Math.sin(aim.angle) * arrowLen;
        ctx.beginPath();
        ctx.moveTo(sx + Math.cos(aim.angle) * (sr * 1.05), sy + Math.sin(aim.angle) * (sr * 1.05));
        ctx.lineTo(ax, ay);
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = 3.4;
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      // 4. Pastel live Power % pill
      const pct = Math.round(p * 100);
      const label = `${pct}%`;
      const lx = Math.max(playX + 26, Math.min(playX + playSize - 26, pullScreenX));
      const ly = Math.max(
        playY + 18,
        Math.min(playY + playSize - 18, pullScreenY + (pullScreenY > sy ? 24 : -24))
      );
      ctx.font = '700 13px "CarromDisplay", system-ui, sans-serif';
      const tw = ctx.measureText(label).width;
      const bw = tw + 16;
      const bh = 22;
      this.roundRectPath(ctx, lx - bw / 2, ly - bh / 2, bw, bh, 11);
      ctx.fillStyle = 'rgba(255, 248, 246, 0.95)';
      ctx.fill();
      ctx.strokeStyle = '#d98a9a';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.fillStyle = '#7b3c4d';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, lx, ly + 0.5);
    }

    ctx.restore();
  }

  private drawPiece(
    ctx: CanvasRenderingContext2D,
    p: Piece,
    playX: number,
    playY: number,
    playSize: number,
    strikerSkin: StrikerSkin,
    coinSet: CoinSetId
  ): void {
    const px = playX + p.x * playSize;
    const py = playY + p.y * playSize;
    let scale = 1;
    let alpha = 1;

    if (p.pocketing) {
      const t = p.pocketing.progress;
      scale = Math.max(0.18, 1 - t * 0.82);
      alpha = Math.max(0, 1 - t * 0.95);
    }

    const r = p.radius * playSize * scale;

    ctx.save();
    ctx.globalAlpha = alpha;

    // Themed glow aura underneath striker
    if (p.kind === 'striker' && !p.pocketing) {
      const sDef = getStrikerDef(strikerSkin);
      const halo = ctx.createRadialGradient(px, py, r * 0.72, px, py, r * 1.52);
      halo.addColorStop(0, sDef.palette.glow);
      halo.addColorStop(0.6, sDef.palette.glow.replace(/[\d.]+\)$/, '0.2)'));
      halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.beginPath();
      ctx.arc(px, py, r * 1.52, 0, Math.PI * 2);
      ctx.fillStyle = halo;
      ctx.fill();
    }

    // Grounded soft contact shadow
    if (!p.pocketing) {
      ctx.beginPath();
      ctx.arc(px + r * 0.13, py + r * 0.18, r * 1.03, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(116, 68, 60, 0.28)';
      ctx.fill();
    }

    ctx.translate(px, py);
    ctx.rotate(p.angle);

    if (p.kind === 'striker') {
      this.drawStriker(ctx, r, strikerSkin);
    } else {
      this.drawThemedCoin(ctx, r, p.kind, coinSet);
    }

    ctx.restore();
  }

  private drawStarShape(
    ctx: CanvasRenderingContext2D,
    points: number,
    outerR: number,
    innerR: number
  ): void {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const rad = i % 2 === 0 ? outerR : innerR;
      const a = (i * Math.PI) / points - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
  }

  private drawThemedCoin(
    ctx: CanvasRenderingContext2D,
    r: number,
    kind: 'white' | 'black' | 'queen',
    coinSet: CoinSetId
  ): void {
    const set = getCoinSetDef(coinSet);

    if (kind === 'white') {
      const c = set.light;
      const g = ctx.createRadialGradient(-r * 0.32, -r * 0.32, r * 0.05, 0, 0, r);
      g.addColorStop(0, c.c0);
      g.addColorStop(0.55, c.c1);
      g.addColorStop(0.86, c.c2);
      g.addColorStop(1, c.c3);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();

      ctx.strokeStyle = c.rim;
      ctx.lineWidth = Math.max(1.2, r * 0.08);
      ctx.stroke();

      // Inner turned ring
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.75, 0, Math.PI * 2);
      ctx.strokeStyle = c.detail;
      ctx.lineWidth = Math.max(0.9, r * 0.055);
      ctx.stroke();

      // Theme-specific center motif
      if (set.motif === 'sakura') {
        this.drawSakuraFlower(ctx, 0, 0, r * 0.46, c.accent, c.detail, c.rim);
      } else if (set.motif === 'royal') {
        this.drawStarShape(ctx, 8, r * 0.48, r * 0.24);
        ctx.fillStyle = c.accent;
        ctx.fill();
        ctx.strokeStyle = c.detail;
        ctx.lineWidth = Math.max(0.8, r * 0.045);
        ctx.stroke();
      } else if (set.motif === 'jade') {
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
        ctx.strokeStyle = c.detail;
        ctx.lineWidth = Math.max(1.2, r * 0.065);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2);
        ctx.fillStyle = c.rim;
        ctx.fill();
      } else if (set.motif === 'neon') {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const x = Math.cos(a) * r * 0.44;
          const y = Math.sin(a) * r * 0.44;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = c.detail;
        ctx.lineWidth = Math.max(1.2, r * 0.06);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.14, 0, Math.PI * 2);
        ctx.fillStyle = c.accent;
        ctx.fill();
      } else if (set.motif === 'quartz') {
        this.drawStarShape(ctx, 4, r * 0.5, r * 0.18);
        ctx.fillStyle = c.accent;
        ctx.fill();
        ctx.strokeStyle = c.detail;
        ctx.lineWidth = Math.max(0.8, r * 0.045);
        ctx.stroke();
      } else {
        // Celestial crescent
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.36, 0.35, Math.PI * 2 - 0.35);
        ctx.arc(r * 0.14, 0, r * 0.28, Math.PI * 2 - 0.55, 0.55, true);
        ctx.closePath();
        ctx.fillStyle = c.accent;
        ctx.fill();
        ctx.strokeStyle = c.detail;
        ctx.lineWidth = Math.max(0.7, r * 0.04);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.ellipse(-r * 0.28, -r * 0.3, r * 0.34, r * 0.15, -Math.PI / 4, 0, Math.PI * 2);
      ctx.fillStyle = c.specular;
      ctx.fill();
    } else if (kind === 'black') {
      const c = set.dark;
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.05, 0, 0, r);
      g.addColorStop(0, c.c0);
      g.addColorStop(0.45, c.c1);
      g.addColorStop(0.85, c.c2);
      g.addColorStop(1, c.c3);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();

      ctx.strokeStyle = c.rim;
      ctx.lineWidth = Math.max(1.2, r * 0.08);
      ctx.stroke();

      const rings = [0.76, 0.54, 0.32];
      for (const frac of rings) {
        ctx.beginPath();
        ctx.arc(0, 0, r * frac, 0, Math.PI * 2);
        ctx.strokeStyle = c.ringDark;
        ctx.lineWidth = Math.max(1, r * 0.055);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(-r * 0.025, -r * 0.025, r * (frac - 0.04), 0, Math.PI * 2);
        ctx.strokeStyle = c.ringLight;
        ctx.lineWidth = Math.max(0.7, r * 0.04);
        ctx.stroke();
      }

      if (set.motif === 'neon' || set.motif === 'celestial') {
        this.drawStarShape(ctx, 4, r * 0.26, r * 0.1);
        ctx.fillStyle = c.rim;
        ctx.fill();
      }

      ctx.beginPath();
      ctx.ellipse(-r * 0.28, -r * 0.3, r * 0.32, r * 0.14, -Math.PI / 4, 0, Math.PI * 2);
      ctx.fillStyle = c.specular;
      ctx.fill();
    } else {
      // Queen Coin
      const q = set.queen;
      const g = ctx.createRadialGradient(-r * 0.32, -r * 0.32, r * 0.05, 0, 0, r);
      g.addColorStop(0, q.c0);
      g.addColorStop(0.45, q.c1);
      g.addColorStop(0.84, q.c2);
      g.addColorStop(1, q.c3);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();

      ctx.strokeStyle = q.rim;
      ctx.lineWidth = Math.max(1.5, r * 0.09);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2);
      ctx.strokeStyle = q.ring;
      ctx.lineWidth = Math.max(1, r * 0.05);
      ctx.stroke();

      // Themed Queen Center Emblem
      ctx.save();
      const hs = r * 0.44;
      const hg = ctx.createLinearGradient(0, -hs, 0, hs);
      hg.addColorStop(0, q.emblemTop);
      hg.addColorStop(0.5, q.emblemMid);
      hg.addColorStop(1, q.emblemBot);

      if (set.motif === 'royal') {
        // Sovereign Crown
        ctx.beginPath();
        ctx.moveTo(-hs * 0.85, hs * 0.55);
        ctx.lineTo(-hs * 0.95, -hs * 0.35);
        ctx.lineTo(-hs * 0.35, hs * 0.08);
        ctx.lineTo(0, -hs * 0.65);
        ctx.lineTo(hs * 0.35, hs * 0.08);
        ctx.lineTo(hs * 0.95, -hs * 0.35);
        ctx.lineTo(hs * 0.85, hs * 0.55);
        ctx.closePath();
      } else if (set.motif === 'neon' || set.motif === 'celestial') {
        // Radiant 6-Point Star
        this.drawStarShape(ctx, 6, hs * 0.95, hs * 0.42);
      } else if (set.motif === 'jade') {
        // Lotus Diamond
        this.drawStarShape(ctx, 8, hs * 0.92, hs * 0.45);
      } else {
        // Gleaming Gold Heart (Sakura & Rose Quartz)
        ctx.beginPath();
        ctx.moveTo(0, hs * 0.75);
        ctx.bezierCurveTo(-hs * 1.25, hs * 0.05, -hs * 0.95, -hs * 0.95, 0, -hs * 0.28);
        ctx.bezierCurveTo(hs * 0.95, -hs * 0.95, hs * 1.25, hs * 0.05, 0, hs * 0.75);
        ctx.closePath();
      }
      ctx.fillStyle = hg;
      ctx.fill();
      ctx.strokeStyle = q.emblemStroke;
      ctx.lineWidth = Math.max(0.8, r * 0.04);
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.ellipse(-r * 0.28, -r * 0.3, r * 0.32, r * 0.14, -Math.PI / 4, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
      ctx.fill();
    }
  }

  private drawStriker(ctx: CanvasRenderingContext2D, r: number, skin: StrikerSkin): void {
    const def = getStrikerDef(skin);
    const pal = def.palette;

    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.06, 0, 0, r);
    g.addColorStop(0, pal.c0);
    g.addColorStop(0.58, pal.c1);
    g.addColorStop(0.88, pal.c2);
    g.addColorStop(1, pal.rim);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();

    // Outer metallic/neon rim
    ctx.strokeStyle = pal.rim;
    ctx.lineWidth = Math.max(2, r * 0.095);
    ctx.stroke();

    // Delicate inner filigree ring
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = Math.max(1.4, r * 0.065);
    ctx.stroke();

    // 8 perimeter beads/studs (visible spin when flicked!)
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.78, Math.sin(a) * r * 0.78, Math.max(1.6, r * 0.09), 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? pal.dot : pal.accent;
      ctx.fill();
      ctx.strokeStyle = pal.rim;
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }

    // Center crystal/medallion core
    const innerG = ctx.createRadialGradient(-r * 0.16, -r * 0.16, r * 0.04, 0, 0, r * 0.55);
    innerG.addColorStop(0, def.motif === 'cyber' ? '#3a4b82' : '#ffffff');
    innerG.addColorStop(0.55, pal.c0);
    innerG.addColorStop(1, pal.c1);
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.54, 0, Math.PI * 2);
    ctx.fillStyle = innerG;
    ctx.fill();

    // Unique Striker Center Emblem by Theme
    ctx.save();
    if (def.motif === 'sakura') {
      this.drawSakuraFlower(ctx, 0, 0, r * 0.36, '#ffb9cc', '#d97a96', '#f7d58b');
    } else if (def.motif === 'crystal') {
      this.drawStarShape(ctx, 4, r * 0.38, r * 0.14);
      ctx.fillStyle = '#f28bb6';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, r * 0.045);
      ctx.stroke();
    } else if (def.motif === 'lotus') {
      this.drawStarShape(ctx, 8, r * 0.36, r * 0.18);
      ctx.fillStyle = '#39a87c';
      ctx.fill();
      ctx.strokeStyle = '#f7df94';
      ctx.lineWidth = Math.max(1, r * 0.045);
      ctx.stroke();
    } else if (def.motif === 'crown') {
      const hs = r * 0.34;
      ctx.beginPath();
      ctx.moveTo(-hs * 0.85, hs * 0.52);
      ctx.lineTo(-hs * 0.95, -hs * 0.35);
      ctx.lineTo(-hs * 0.35, hs * 0.08);
      ctx.lineTo(0, -hs * 0.62);
      ctx.lineTo(hs * 0.35, hs * 0.08);
      ctx.lineTo(hs * 0.95, -hs * 0.35);
      ctx.lineTo(hs * 0.85, hs * 0.52);
      ctx.closePath();
      ctx.fillStyle = '#e63956';
      ctx.fill();
      ctx.strokeStyle = '#9c6212';
      ctx.lineWidth = Math.max(1, r * 0.045);
      ctx.stroke();
    } else if (def.motif === 'cyber') {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const x = Math.cos(a) * r * 0.34;
        const y = Math.sin(a) * r * 0.34;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = '#48f0ff';
      ctx.lineWidth = Math.max(1.5, r * 0.065);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.12, 0, Math.PI * 2);
      ctx.fillStyle = '#ff52b8';
      ctx.fill();
    } else if (def.motif === 'crescent') {
      ctx.beginPath();
      ctx.arc(-r * 0.03, 0, r * 0.3, 0.35, Math.PI * 2 - 0.35);
      ctx.arc(r * 0.09, 0, r * 0.23, Math.PI * 2 - 0.55, 0.55, true);
      ctx.closePath();
      ctx.fillStyle = '#f2cb72';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(r * 0.16, -r * 0.05, r * 0.06, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    } else if (def.motif === 'phoenix') {
      this.drawStarShape(ctx, 6, r * 0.38, r * 0.16);
      ctx.fillStyle = '#ff4b3e';
      ctx.fill();
      ctx.strokeStyle = '#ffe894';
      ctx.lineWidth = Math.max(1, r * 0.045);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.12, 0, Math.PI * 2);
      ctx.fillStyle = '#fff5cc';
      ctx.fill();
    }
    ctx.restore();

    // Glossy specular crescent
    ctx.beginPath();
    ctx.ellipse(-r * 0.24, -r * 0.28, r * 0.36, r * 0.17, -Math.PI / 4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.fill();
  }

  /** Render a crisp high-DPI live showcase of a Striker + Coin Set onto a Shop preview canvas */
  public renderCosmeticPreview(
    targetCanvas: HTMLCanvasElement,
    strikerSkin: StrikerSkin,
    coinSet: CoinSetId,
    focus: 'striker' | 'coins'
  ): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = targetCanvas.clientWidth || 280;
    const cssH = targetCanvas.clientHeight || 110;
    if (targetCanvas.width !== Math.round(cssW * dpr) || targetCanvas.height !== Math.round(cssH * dpr)) {
      targetCanvas.width = Math.round(cssW * dpr);
      targetCanvas.height = Math.round(cssH * dpr);
    }
    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // Warm maple mini board backdrop
    const bg = ctx.createRadialGradient(cssW * 0.5, cssH * 0.5, 10, cssW * 0.5, cssH * 0.5, cssW * 0.6);
    bg.addColorStop(0, '#faecd9');
    bg.addColorStop(1, '#e8cda8');
    ctx.fillStyle = bg;
    this.roundRectPath(ctx, 0, 0, cssW, cssH, 16);
    ctx.fill();

    // Decorative rose baseline across the preview
    ctx.strokeStyle = 'rgba(197, 126, 135, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(16, cssH * 0.5 - 14);
    ctx.lineTo(cssW - 16, cssH * 0.5 - 14);
    ctx.moveTo(16, cssH * 0.5 + 14);
    ctx.lineTo(cssW - 16, cssH * 0.5 + 14);
    ctx.stroke();

    const drawShadowed = (cx: number, cy: number, r: number, drawFn: () => void) => {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx + r * 0.12, cy + r * 0.16, r * 1.03, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(116, 68, 60, 0.25)';
      ctx.fill();
      ctx.translate(cx, cy);
      drawFn();
      ctx.restore();
    };

    const cy = cssH * 0.5;
    if (focus === 'striker') {
      const sDef = getStrikerDef(strikerSkin);
      const sr = Math.min(cssH * 0.36, 36);
      // Glow halo
      const halo = ctx.createRadialGradient(cssW * 0.5, cy, sr * 0.7, cssW * 0.5, cy, sr * 1.55);
      halo.addColorStop(0, sDef.palette.glow);
      halo.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.beginPath();
      ctx.arc(cssW * 0.5, cy, sr * 1.55, 0, Math.PI * 2);
      ctx.fillStyle = halo;
      ctx.fill();

      const cr = sr * 0.64;
      drawShadowed(cssW * 0.22, cy, cr, () => this.drawThemedCoin(ctx, cr, 'white', coinSet));
      drawShadowed(cssW * 0.78, cy, cr, () => this.drawThemedCoin(ctx, cr, 'black', coinSet));
      drawShadowed(cssW * 0.5, cy, sr, () => this.drawStriker(ctx, sr, strikerSkin));
    } else {
      const cr = Math.min(cssH * 0.31, 31);
      drawShadowed(cssW * 0.24, cy, cr, () => this.drawThemedCoin(ctx, cr, 'white', coinSet));
      drawShadowed(cssW * 0.5, cy, cr * 1.06, () => this.drawThemedCoin(ctx, cr * 1.06, 'queen', coinSet));
      drawShadowed(cssW * 0.76, cy, cr, () => this.drawThemedCoin(ctx, cr, 'black', coinSet));
    }

    ctx.restore();
  }

  private drawParticles(
    ctx: CanvasRenderingContext2D,
    playX: number,
    playY: number,
    playSize: number
  ): void {
    for (const p of this.particles) {
      const t = p.life / p.maxLife;
      const alpha = Math.max(0, 1 - t);
      const sx = playX + p.x * playSize;
      const sy = playY + p.y * playSize;

      ctx.save();
      ctx.globalAlpha = alpha;
      if (p.kind === 'dust') {
        ctx.beginPath();
        ctx.arc(sx, sy, p.size * (0.7 + t * 0.8), 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();
      } else if (p.kind === 'petal') {
        ctx.translate(sx, sy);
        ctx.rotate(t * 4.5 + p.x * 12);
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 1.1, p.size * 0.55, 0, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();
      } else if (p.kind === 'ring') {
        const radius = p.size * playSize * (0.45 + t * 0.85);
        ctx.beginPath();
        ctx.arc(sx, sy, radius, 0, Math.PI * 2);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.4, 3.4 * (1 - t));
        ctx.stroke();
      } else {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1.2, p.size * (1 - t * 0.5));
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx - p.vx * playSize * 0.032, sy - p.vy * playSize * 0.032);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private roundRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }
}
