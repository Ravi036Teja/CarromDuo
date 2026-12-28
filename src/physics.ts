import { PhysicsConfig, PhysicsEvent, Piece, PieceKind } from './types';

export const DEFAULT_PHYSICS_CONFIG: PhysicsConfig = {
  fixedDt: 1 / 120,
  substeps: 4,
  coinRadius: 0.0295,
  strikerRadius: 0.0385,
  coinMass: 1.0,
  strikerMass: 2.35,
  restitutionCoin: 0.87,
  restitutionStriker: 0.89,
  restitutionCushion: 0.77,
  kineticFriction: 0.56,
  linearDamping: 0.34,
  stopSpeed: 0.0045,
  maxStrikerSpeed: 2.55,
  maxPullDist: 0.225,
  minPullDist: 0.024,
  pocketOffset: 0.054,
  pocketVisualRadius: 0.049,
  pocketCaptureCoin: 0.042,
  pocketCaptureStriker: 0.038,
  jawOffset: 0.106,
  jawRadius: 0.006,
  baselineY1: 0.828,
  baselineY2: 0.172,
  baselineMinX: 0.222,
  baselineMaxX: 0.778,
};

export interface Vec2 {
  x: number;
  y: number;
}

export function getPockets(cfg: PhysicsConfig): Vec2[] {
  const p = cfg.pocketOffset;
  return [
    { x: p, y: p },
    { x: 1 - p, y: p },
    { x: p, y: 1 - p },
    { x: 1 - p, y: 1 - p },
  ];
}

export function getPocketJaws(cfg: PhysicsConfig): Vec2[] {
  const j = cfg.jawOffset;
  return [
    // Top-left pocket jaws
    { x: j, y: 0 },
    { x: 0, y: j },
    // Top-right pocket jaws
    { x: 1 - j, y: 0 },
    { x: 1, y: j },
    // Bottom-left pocket jaws
    { x: j, y: 1 },
    { x: 0, y: 1 - j },
    // Bottom-right pocket jaws
    { x: 1 - j, y: 1 },
    { x: 1, y: 1 - j },
  ];
}

export function createPiece(
  id: string,
  kind: PieceKind,
  x: number,
  y: number,
  cfg: PhysicsConfig = DEFAULT_PHYSICS_CONFIG
): Piece {
  const isStriker = kind === 'striker';
  return {
    id,
    kind,
    x,
    y,
    vx: 0,
    vy: 0,
    radius: isStriker ? cfg.strikerRadius : cfg.coinRadius,
    mass: isStriker ? cfg.strikerMass : cfg.coinMass,
    angle: 0,
    angVel: 0,
    active: true,
    pocketing: null,
  };
}

/**
 * Creates the traditional 19-piece Carrom starting arrangement:
 * 1 Queen in the center, 6 alternating coins in inner ring,
 * 12 coins in outer hexagonal ring with classic Y-pattern for White.
 */
export function createStandardRack(cfg: PhysicsConfig = DEFAULT_PHYSICS_CONFIG): Piece[] {
  const pieces: Piece[] = [];
  const cx = 0.5;
  const cy = 0.5;
  const spacing = cfg.coinRadius * 2 + 0.0018;

  // Center Queen
  pieces.push(createPiece('queen', 'queen', cx, cy, cfg));

  let whiteIdx = 1;
  let blackIdx = 1;

  // Inner ring: 6 coins alternating white & black
  // White at angles -90, 30, 150 deg (pointing toward player baselines & Y arms)
  for (let i = 0; i < 6; i++) {
    const deg = -90 + i * 60;
    const rad = (deg * Math.PI) / 180;
    const kind: PieceKind = i % 2 === 0 ? 'white' : 'black';
    const id = kind === 'white' ? `w${whiteIdx++}` : `b${blackIdx++}`;
    pieces.push(
      createPiece(id, kind, cx + Math.cos(rad) * spacing, cy + Math.sin(rad) * spacing, cfg)
    );
  }

  // Outer ring: 12 coins forming the hexagon
  // Vertices at -90, -30, 30, 90, 150, 210 deg (radius = 2 * spacing)
  // Edge midpoints at -60, 0, 60, 120, 180, 240 deg (radius = sqrt(3) * spacing)
  for (let i = 0; i < 12; i++) {
    const deg = -90 + i * 30;
    const rad = (deg * Math.PI) / 180;
    const isCorner = i % 2 === 0;
    const dist = isCorner ? spacing * 2 : spacing * Math.sqrt(3);
    // Classic Y-pattern: corners at i=0, 4, 8 are white; i=2, 6, 10 are black;
    // Wait: we need 9 white total (3 in inner + 6 in outer) and 9 black total (3 in inner + 6 in outer).
    // Alternating around the outer ring gives 6 white and 6 black!
    const kind: PieceKind = i % 2 === 0 ? 'white' : 'black';
    const id = kind === 'white' ? `w${whiteIdx++}` : `b${blackIdx++}`;
    pieces.push(
      createPiece(id, kind, cx + Math.cos(rad) * dist, cy + Math.sin(rad) * dist, cfg)
    );
  }

  // Striker starts on Player 1 baseline
  pieces.push(createPiece('striker', 'striker', 0.5, cfg.baselineY1, cfg));

  return pieces;
}

export function isStrikerPlacementValid(
  pieces: Piece[],
  x: number,
  y: number,
  cfg: PhysicsConfig = DEFAULT_PHYSICS_CONFIG
): boolean {
  if (x < cfg.baselineMinX - 1e-4 || x > cfg.baselineMaxX + 1e-4) return false;
  for (const p of pieces) {
    if (!p.active || p.kind === 'striker') continue;
    const dx = p.x - x;
    const dy = p.y - y;
    const minDist = p.radius + cfg.strikerRadius + 0.002;
    if (dx * dx + dy * dy < minDist * minDist) {
      return false;
    }
  }
  return true;
}

export function findLegalStrikerX(
  pieces: Piece[],
  baselineY: number,
  preferredX: number,
  cfg: PhysicsConfig = DEFAULT_PHYSICS_CONFIG
): number {
  const clamped = Math.max(cfg.baselineMinX, Math.min(cfg.baselineMaxX, preferredX));
  if (isStrikerPlacementValid(pieces, clamped, baselineY, cfg)) return clamped;

  const step = 0.008;
  for (let offset = step; offset <= 0.65; offset += step) {
    const right = clamped + offset;
    if (right <= cfg.baselineMaxX && isStrikerPlacementValid(pieces, right, baselineY, cfg)) {
      return right;
    }
    const left = clamped - offset;
    if (left >= cfg.baselineMinX && isStrikerPlacementValid(pieces, left, baselineY, cfg)) {
      return left;
    }
  }
  return clamped;
}

export function findOpenReturnSpot(
  pieces: Piece[],
  radius: number,
  cfg: PhysicsConfig = DEFAULT_PHYSICS_CONFIG
): Vec2 {
  const cx = 0.5;
  const cy = 0.5;
  const isClear = (x: number, y: number): boolean => {
    if (x < 0.15 || x > 0.85 || y < 0.15 || y > 0.85) return false;
    for (const p of pieces) {
      if (!p.active) continue;
      const dx = p.x - x;
      const dy = p.y - y;
      const minDist = p.radius + radius + 0.003;
      if (dx * dx + dy * dy < minDist * minDist) return false;
    }
    return true;
  };

  if (isClear(cx, cy)) return { x: cx, y: cy };

  for (let r = 0.015; r < 0.32; r += 0.012) {
    const steps = Math.max(12, Math.floor((2 * Math.PI * r) / 0.015));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (isClear(x, y)) return { x, y };
    }
  }
  return { x: cx, y: cy };
}

export function arePiecesMoving(pieces: Piece[], cfg: PhysicsConfig = DEFAULT_PHYSICS_CONFIG): boolean {
  const thresholdSq = cfg.stopSpeed * cfg.stopSpeed;
  for (const p of pieces) {
    if (p.pocketing && p.pocketing.progress < 1) return true;
    if (!p.active) continue;
    if (p.vx * p.vx + p.vy * p.vy > thresholdSq) return true;
  }
  return false;
}

export class CarromPhysicsWorld {
  public cfg: PhysicsConfig;
  public pieces: Piece[] = [];
  private pockets: Vec2[];
  private jaws: Vec2[];

  constructor(cfg: PhysicsConfig = DEFAULT_PHYSICS_CONFIG) {
    this.cfg = { ...cfg };
    this.pockets = getPockets(this.cfg);
    this.jaws = getPocketJaws(this.cfg);
  }

  public resetRack(): void {
    this.pieces = createStandardRack(this.cfg);
  }

  public getStriker(): Piece | undefined {
    return this.pieces.find((p) => p.kind === 'striker');
  }

  /**
   * Advances physics by one fixed timestep (1/120s) subdivided into substeps
   * so fast pieces never tunnel through other coins or cushions.
   */
  public stepFixed(): PhysicsEvent[] {
    const events: PhysicsEvent[] = [];
    const dt = this.cfg.fixedDt;
    const subDt = dt / this.cfg.substeps;

    // Update ongoing pocket drop animations
    for (const p of this.pieces) {
      if (p.pocketing) {
        p.pocketing.progress = Math.min(1, p.pocketing.progress + dt * 4.5);
        const t = p.pocketing.progress;
        // Ease-in toward pocket center
        const ease = 1 - Math.pow(1 - t, 2);
        p.x = p.pocketing.startX + (p.pocketing.pocketX - p.pocketing.startX) * ease;
        p.y = p.pocketing.startY + (p.pocketing.pocketY - p.pocketing.startY) * ease;
        if (t >= 1) {
          p.pocketing = null;
        }
      }
    }

    for (let s = 0; s < this.cfg.substeps; s++) {
      this.substep(subDt, events);
    }

    return events;
  }

  private substep(dt: number, events: PhysicsEvent[]): void {
    const active = this.pieces.filter((p) => p.active);
    const n = active.length;

    // 1. Integrate positions & apply realistic Coulomb + viscous friction
    for (let i = 0; i < n; i++) {
      const p = active[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.angVel * dt;

      const speedSq = p.vx * p.vx + p.vy * p.vy;
      if (speedSq > 0) {
        const speed = Math.sqrt(speedSq);
        // Smooth kinetic dry friction + slight viscous damping
        const newSpeed = Math.max(0, speed - this.cfg.kineticFriction * dt) * (1 - this.cfg.linearDamping * dt);
        if (newSpeed <= this.cfg.stopSpeed * 0.45) {
          p.vx = 0;
          p.vy = 0;
          p.angVel *= 0.85;
        } else {
          const scale = newSpeed / speed;
          p.vx *= scale;
          p.vy *= scale;
        }
      }

      if (Math.abs(p.angVel) > 0.01) {
        p.angVel *= Math.max(0, 1 - 2.6 * dt);
      } else {
        p.angVel = 0;
      }
    }

    // 2. Pocket capture check BEFORE cushion bounce so balls cleanly aimed at corners drop in
    for (let i = 0; i < n; i++) {
      const p = active[i];
      if (!p.active) continue;
      const captureR =
        p.kind === 'striker' ? this.cfg.pocketCaptureStriker : this.cfg.pocketCaptureCoin;
      const captureRSq = captureR * captureR;

      for (let k = 0; k < this.pockets.length; k++) {
        const pk = this.pockets[k];
        const dx = p.x - pk.x;
        const dy = p.y - pk.y;
        const distSq = dx * dx + dy * dy;
        if (distSq < captureRSq) {
          const speed = Math.hypot(p.vx, p.vy);
          p.active = false;
          p.vx = 0;
          p.vy = 0;
          p.angVel = 0;
          p.pocketing = {
            pocketX: pk.x,
            pocketY: pk.y,
            startX: p.x,
            startY: p.y,
            progress: 0,
          };
          events.push({
            type: 'pocket',
            x: pk.x,
            y: pk.y,
            speed,
            kindA: p.kind,
          });
          break;
        }
      }
    }

    // 3. Pocket jaw/lip static circle collisions (creates realistic pocket-edge rebounds)
    for (let i = 0; i < n; i++) {
      const p = active[i];
      if (!p.active) continue;
      for (let j = 0; j < this.jaws.length; j++) {
        const jaw = this.jaws[j];
        const dx = p.x - jaw.x;
        const dy = p.y - jaw.y;
        const minDist = p.radius + this.cfg.jawRadius;
        const distSq = dx * dx + dy * dy;
        if (distSq < minDist * minDist && distSq > 1e-12) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minDist - dist;
          p.x += nx * overlap;
          p.y += ny * overlap;

          const vn = p.vx * nx + p.vy * ny;
          if (vn < 0) {
            const e = this.cfg.restitutionCushion * 0.92;
            p.vx -= (1 + e) * vn * nx;
            p.vy -= (1 + e) * vn * ny;
            if (-vn > 0.08) {
              events.push({
                type: 'cushion',
                x: jaw.x + nx * this.cfg.jawRadius,
                y: jaw.y + ny * this.cfg.jawRadius,
                speed: -vn,
                kindA: p.kind,
              });
            }
          }
        }
      }
    }

    // 4. Cushion (board boundary) collisions
    for (let i = 0; i < n; i++) {
      const p = active[i];
      if (!p.active) continue;
      const r = p.radius;
      const e = this.cfg.restitutionCushion;

      if (p.x - r < 0) {
        p.x = r;
        if (p.vx < 0) {
          const impact = -p.vx;
          p.vx = impact * e;
          p.vy *= 0.985;
          p.angVel += p.vy * 3.5;
          if (impact > 0.06) {
            events.push({ type: 'cushion', x: 0, y: p.y, speed: impact, kindA: p.kind });
          }
        }
      } else if (p.x + r > 1) {
        p.x = 1 - r;
        if (p.vx > 0) {
          const impact = p.vx;
          p.vx = -impact * e;
          p.vy *= 0.985;
          p.angVel -= p.vy * 3.5;
          if (impact > 0.06) {
            events.push({ type: 'cushion', x: 1, y: p.y, speed: impact, kindA: p.kind });
          }
        }
      }

      if (p.y - r < 0) {
        p.y = r;
        if (p.vy < 0) {
          const impact = -p.vy;
          p.vy = impact * e;
          p.vx *= 0.985;
          p.angVel -= p.vx * 3.5;
          if (impact > 0.06) {
            events.push({ type: 'cushion', x: p.x, y: 0, speed: impact, kindA: p.kind });
          }
        }
      } else if (p.y + r > 1) {
        p.y = 1 - r;
        if (p.vy > 0) {
          const impact = p.vy;
          p.vy = -impact * e;
          p.vx *= 0.985;
          p.angVel += p.vx * 3.5;
          if (impact > 0.06) {
            events.push({ type: 'cushion', x: p.x, y: 1, speed: impact, kindA: p.kind });
          }
        }
      }
    }

    // 5. Pairwise rigid-body circle-circle collisions (2 iterations for tight stacks)
    for (let iter = 0; iter < 2; iter++) {
      for (let i = 0; i < n; i++) {
        const a = active[i];
        if (!a.active) continue;
        for (let j = i + 1; j < n; j++) {
          const b = active[j];
          if (!b.active) continue;

          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minDist = a.radius + b.radius;
          const distSq = dx * dx + dy * dy;

          if (distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            const nx = dist > 1e-8 ? dx / dist : 1;
            const ny = dist > 1e-8 ? dy / dist : 0;

            const invMassA = 1 / a.mass;
            const invMassB = 1 / b.mass;
            const invMassSum = invMassA + invMassB;

            // Positional correction to prevent overlap/sinking
            const overlap = minDist - dist;
            if (overlap > 0.0001) {
              const correction = (overlap * 0.88) / invMassSum;
              a.x -= nx * correction * invMassA;
              a.y -= ny * correction * invMassA;
              b.x += nx * correction * invMassB;
              b.y += ny * correction * invMassB;
            }

            // Relative velocity along normal
            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const vn = rvx * nx + rvy * ny;

            if (vn < 0) {
              const isStrikerHit = a.kind === 'striker' || b.kind === 'striker';
              const e = isStrikerHit ? this.cfg.restitutionStriker : this.cfg.restitutionCoin;
              const jImpulse = (-(1 + e) * vn) / invMassSum;

              a.vx -= jImpulse * nx * invMassA;
              a.vy -= jImpulse * ny * invMassA;
              b.vx += jImpulse * nx * invMassB;
              b.vy += jImpulse * ny * invMassB;

              // Subtle tangential friction & angular spin transfer on glancing hits
              const tx = -ny;
              const ty = nx;
              const vt = rvx * tx + rvy * ty;
              const muTangent = 0.06;
              const jt = Math.max(-muTangent * jImpulse, Math.min(muTangent * jImpulse, -vt / invMassSum));
              a.vx -= jt * tx * invMassA;
              a.vy -= jt * ty * invMassA;
              b.vx += jt * tx * invMassB;
              b.vy += jt * ty * invMassB;
              a.angVel -= (jt / (a.mass * a.radius)) * 0.35;
              b.angVel += (jt / (b.mass * b.radius)) * 0.35;

              const impactSpeed = -vn;
              if (iter === 0 && impactSpeed > 0.05) {
                events.push({
                  type: isStrikerHit ? 'striker-coin' : 'coin-coin',
                  x: a.x + nx * a.radius,
                  y: a.y + ny * a.radius,
                  speed: impactSpeed,
                  kindA: a.kind,
                  kindB: b.kind,
                });
              }
            }
          }
        }
      }
    }
  }

  /**
   * Computes a purely visual raycast aim guide (first contact with coin or cushion).
   * Never alters or dictates actual physics simulation.
   */
  public computeAimGuide(
    startX: number,
    startY: number,
    angle: number,
    maxLength: number = 0.58
  ): {
    endX: number;
    endY: number;
    hitType: 'none' | 'coin' | 'cushion';
    hitCoinDirX?: number;
    hitCoinDirY?: number;
    hitCoinX?: number;
    hitCoinY?: number;
  } {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const sr = this.cfg.strikerRadius;

    let bestT = maxLength;
    let hitType: 'none' | 'coin' | 'cushion' = 'none';
    let hitCoin: Piece | null = null;

    // Check cushions
    if (dx < -1e-6) {
      const t = (sr - startX) / dx;
      if (t > 0 && t < bestT) {
        bestT = t;
        hitType = 'cushion';
      }
    } else if (dx > 1e-6) {
      const t = (1 - sr - startX) / dx;
      if (t > 0 && t < bestT) {
        bestT = t;
        hitType = 'cushion';
      }
    }

    if (dy < -1e-6) {
      const t = (sr - startY) / dy;
      if (t > 0 && t < bestT) {
        bestT = t;
        hitType = 'cushion';
      }
    } else if (dy > 1e-6) {
      const t = (1 - sr - startY) / dy;
      if (t > 0 && t < bestT) {
        bestT = t;
        hitType = 'cushion';
      }
    }

    // Check swept circle intersection with all active coins
    for (const p of this.pieces) {
      if (!p.active || p.kind === 'striker') continue;
      const ocX = startX - p.x;
      const ocY = startY - p.y;
      const sumR = sr + p.radius;
      const b = ocX * dx + ocY * dy;
      const c = ocX * ocX + ocY * ocY - sumR * sumR;
      const disc = b * b - c;
      if (disc >= 0) {
        const t = -b - Math.sqrt(disc);
        if (t > 0.001 && t < bestT) {
          bestT = t;
          hitType = 'coin';
          hitCoin = p;
        }
      }
    }

    const endX = startX + dx * bestT;
    const endY = startY + dy * bestT;

    if (hitType === 'coin' && hitCoin) {
      const nx = hitCoin.x - endX;
      const ny = hitCoin.y - endY;
      const len = Math.hypot(nx, ny) || 1;
      return {
        endX,
        endY,
        hitType,
        hitCoinX: hitCoin.x,
        hitCoinY: hitCoin.y,
        hitCoinDirX: nx / len,
        hitCoinDirY: ny / len,
      };
    }

    return { endX, endY, hitType };
  }

  /**
   * Loads repeatable physics test scenarios for Practice / Physics Test Mode.
   */
  public loadTestScenario(name: 'direct' | 'glancing' | 'break' | 'bank' | 'graze'): void {
    if (name === 'break') {
      this.resetRack();
      return;
    }

    this.pieces = [];
    const cfg = this.cfg;

    if (name === 'direct') {
      // Straight shot lining up striker -> white coin -> top-right pocket
      this.pieces.push(createPiece('w1', 'white', 0.65, 0.45, cfg));
      this.pieces.push(createPiece('b1', 'black', 0.77, 0.27, cfg));
      this.pieces.push(createPiece('queen', 'queen', 0.5, 0.5, cfg));
      this.pieces.push(createPiece('striker', 'striker', 0.5, cfg.baselineY1, cfg));
    } else if (name === 'glancing') {
      // Classic 35-degree cut shot toward top-left pocket
      this.pieces.push(createPiece('w1', 'white', 0.34, 0.36, cfg));
      this.pieces.push(createPiece('queen', 'queen', 0.22, 0.24, cfg));
      this.pieces.push(createPiece('striker', 'striker', 0.56, cfg.baselineY1, cfg));
    } else if (name === 'bank') {
      // Cushion rebound shot off left rail into center coin
      this.pieces.push(createPiece('w1', 'white', 0.5, 0.35, cfg));
      this.pieces.push(createPiece('b1', 'black', 0.28, 0.52, cfg));
      this.pieces.push(createPiece('striker', 'striker', 0.5, cfg.baselineY1, cfg));
    } else if (name === 'graze') {
      // Coins positioned near corner pocket edges to verify clean drop vs edge rebound
      this.pieces.push(createPiece('w1', 'white', 0.14, 0.16, cfg));
      this.pieces.push(createPiece('b1', 'black', 0.86, 0.16, cfg));
      this.pieces.push(createPiece('queen', 'queen', 0.15, 0.82, cfg));
      this.pieces.push(createPiece('striker', 'striker', 0.5, cfg.baselineY1, cfg));
    }
  }
}
