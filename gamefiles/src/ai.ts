import {
  CarromPhysicsWorld,
  getPockets,
  isStrikerPlacementValid,
} from './physics';
import { Piece, PieceKind, PlayerId, RulesState } from './types';

export interface AiShotPlan {
  strikerX: number;
  angle: number;
  power: number;
}

/**
 * Computes a realistic, competitive Carrom shot for Player 2 (top baseline)
 * or Player 1 (bottom baseline) by evaluating unobstructed cut shots toward pockets.
 */
export function computeAiShot(
  world: CarromPhysicsWorld,
  rules: RulesState,
  player: PlayerId,
  skill01 = 0.78
): AiShotPlan {
  const cfg = world.cfg;
  const baseY = player === 1 ? cfg.baselineY1 : cfg.baselineY2;
  const pockets = getPockets(cfg);

  // Determine valid target coin kinds
  const desiredKinds: PieceKind[] = [];
  if (rules.mode === 'classic') {
    const ownKind: PieceKind = player === 1 ? 'white' : 'black';
    const pendingOwn =
      (player === 1 && rules.queenState === 'pending-p1') ||
      (player === 2 && rules.queenState === 'pending-p2');
    if (pendingOwn) {
      desiredKinds.push(ownKind);
    } else {
      desiredKinds.push(ownKind);
      if (rules.queenState === 'on-board') {
        desiredKinds.push('queen');
      }
    }
  } else {
    desiredKinds.push('queen', 'white', 'black');
  }

  const targets = world.pieces.filter(
    (p) => p.active && desiredKinds.includes(p.kind)
  );

  // Candidate striker positions along the baseline
  const candidateXs: number[] = [];
  const samples = 19;
  for (let i = 0; i < samples; i++) {
    const t = i / (samples - 1);
    const x = cfg.baselineMinX + t * (cfg.baselineMaxX - cfg.baselineMinX);
    if (isStrikerPlacementValid(world.pieces, x, baseY, cfg)) {
      candidateXs.push(x);
    }
  }
  if (candidateXs.length === 0) {
    candidateXs.push(0.5);
  }

  let bestScore = -1e9;
  let bestPlan: AiShotPlan | null = null;

  const isPathClear = (
    ax: number,
    ay: number,
    bx: number,
    by: number,
    clearanceR: number,
    ignoreIds: Set<string>
  ): boolean => {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-6) return true;
    for (const p of world.pieces) {
      if (!p.active || p.kind === 'striker' || ignoreIds.has(p.id)) continue;
      const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.y - ay) * dy) / lenSq));
      const cx = ax + dx * t;
      const cy = ay + dy * t;
      const dist = Math.hypot(p.x - cx, p.y - cy);
      if (dist < clearanceR + p.radius * 0.92) {
        return false;
      }
    }
    return true;
  };

  for (const coin of targets) {
    for (const pk of pockets) {
      // Vector from coin to pocket
      const toPkX = pk.x - coin.x;
      const toPkY = pk.y - coin.y;
      const distCoinPk = Math.hypot(toPkX, toPkY);
      if (distCoinPk < 0.02) continue;
      const dirPkX = toPkX / distCoinPk;
      const dirPkY = toPkY / distCoinPk;

      // Ghost striker contact point behind the coin
      const contactDist = cfg.strikerRadius + cfg.coinRadius;
      const ghostX = coin.x - dirPkX * contactDist;
      const ghostY = coin.y - dirPkY * contactDist;

      // Keep ghost point inside the board
      if (
        ghostX < cfg.strikerRadius ||
        ghostX > 1 - cfg.strikerRadius ||
        ghostY < cfg.strikerRadius ||
        ghostY > 1 - cfg.strikerRadius
      ) {
        continue;
      }

      const ignore = new Set<string>([coin.id]);
      const coinToPocketClear = isPathClear(
        coin.x,
        coin.y,
        pk.x,
        pk.y,
        cfg.coinRadius * 0.86,
        ignore
      );
      if (!coinToPocketClear) continue;

      for (const sx of candidateXs) {
        const toGhostX = ghostX - sx;
        const toGhostY = ghostY - baseY;
        const distStrikerGhost = Math.hypot(toGhostX, toGhostY);
        if (distStrikerGhost < 0.04) continue;

        const dirShotX = toGhostX / distStrikerGhost;
        const dirShotY = toGhostY / distStrikerGhost;

        // Cut angle cosine (1.0 = straight, < 0.45 = too thin)
        const cutCos = dirShotX * dirPkX + dirShotY * dirPkY;
        if (cutCos < 0.42) continue;

        const strikerToCoinClear = isPathClear(
          sx,
          baseY,
          ghostX,
          ghostY,
          cfg.strikerRadius * 0.9,
          ignore
        );
        if (!strikerToCoinClear) continue;

        // Score this shot
        const kindBonus = coin.kind === 'queen' ? 1.25 : 1.0;
        const cutQuality = cutCos * cutCos * 120;
        const distPenalty = (distCoinPk + distStrikerGhost * 0.65) * 45;
        const score = cutQuality * kindBonus - distPenalty;

        if (score > bestScore) {
          bestScore = score;
          const angle = Math.atan2(dirShotY, dirShotX);
          const rawPower =
            0.32 + (distStrikerGhost * 0.42 + distCoinPk * 0.52) / Math.max(0.55, cutCos);
          bestPlan = {
            strikerX: sx,
            angle,
            power: Math.max(0.32, Math.min(0.88, rawPower)),
          };
        }
      }
    }
  }

  // Fallback: break shot or direct hit on closest target coin
  if (!bestPlan) {
    const sx = candidateXs[Math.floor(candidateXs.length / 2)];
    const target = targets[0] || world.pieces.find((p) => p.active && p.kind !== 'striker');
    const tx = target ? target.x : 0.5;
    const ty = target ? target.y : 0.5;
    bestPlan = {
      strikerX: sx,
      angle: Math.atan2(ty - baseY, tx - sx) + (Math.random() - 0.5) * 0.06,
      power: 0.72 + Math.random() * 0.16,
    };
  }

  // Subtle human-like aim variance scaled by skill
  const maxErrRad = (1 - skill01) * 0.048;
  bestPlan.angle += (Math.random() * 2 - 1) * maxErrRad;
  bestPlan.power = Math.max(0.25, Math.min(0.92, bestPlan.power + (Math.random() * 2 - 1) * 0.04));

  return bestPlan;
}
