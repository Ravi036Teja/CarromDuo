import {
  DEFAULT_PHYSICS_CONFIG,
  createPiece,
  findOpenReturnSpot,
} from './physics';
import { GameMode, PhysicsConfig, Piece, PieceKind, PlayerId, RulesState } from './types';

export const FREESTYLE_POINTS = {
  white: 20,
  black: 10,
  queen: 50,
  foulPenalty: 10,
  targetScore: 120,
} as const;

export function createInitialRulesState(mode: GameMode): RulesState {
  return {
    mode,
    activePlayer: 1,
    p1Score: 0,
    p2Score: 0,
    p1CoinsLeft: 9,
    p2CoinsLeft: 9,
    queenState: 'on-board',
    targetScore: FREESTYLE_POINTS.targetScore,
    winner: null,
    winReason: '',
    shotCount: 0,
    foulCount: { 1: 0, 2: 0 },
    lastBanner:
      mode === 'classic'
        ? 'Player 1 (White) breaks!'
        : mode === 'freestyle'
          ? `First to ${FREESTYLE_POINTS.targetScore} pts wins!`
          : 'Practice Mode — Test shots freely',
    lastBannerTone: 'info',
  };
}

export function countActiveByKind(pieces: Piece[], kind: PieceKind): number {
  let c = 0;
  for (const p of pieces) {
    if (p.active && p.kind === kind) c++;
  }
  return c;
}

function returnCoinToBoard(
  pieces: Piece[],
  kind: 'white' | 'black' | 'queen',
  cfg: PhysicsConfig
): void {
  const spot = findOpenReturnSpot(pieces, cfg.coinRadius, cfg);
  // Reuse an inactive piece of the same kind if available, otherwise create one
  const existing = pieces.find((p) => !p.active && p.kind === kind);
  if (existing) {
    existing.x = spot.x;
    existing.y = spot.y;
    existing.vx = 0;
    existing.vy = 0;
    existing.angVel = 0;
    existing.active = true;
    existing.pocketing = null;
  } else {
    pieces.push(createPiece(`${kind}_ret_${Date.now()}`, kind, spot.x, spot.y, cfg));
  }
}

export interface ShotEvaluationResult {
  keepTurn: boolean;
  foul: boolean;
  queenCovered: boolean;
  queenReturned: boolean;
  banner: string;
  bannerTone: 'info' | 'gold' | 'foul' | 'queen';
}

/**
 * Evaluates a completed shot after all active pieces have settled.
 * Mutates `state` and returns pieces to the board when fouls or uncovered Queens occur.
 */
export function evaluateShot(
  state: RulesState,
  pieces: Piece[],
  pocketedThisShot: PieceKind[],
  cfg: PhysicsConfig = DEFAULT_PHYSICS_CONFIG
): ShotEvaluationResult {
  state.shotCount++;

  const player = state.activePlayer;
  const otherPlayer: PlayerId = player === 1 ? 2 : 1;

  const strikerPocketed = pocketedThisShot.includes('striker');
  const queenPocketed = pocketedThisShot.includes('queen');
  const whitesPocketed = pocketedThisShot.filter((k) => k === 'white').length;
  const blacksPocketed = pocketedThisShot.filter((k) => k === 'black').length;

  // --- PRACTICE MODE ---
  if (state.mode === 'practice') {
    const coins = whitesPocketed + blacksPocketed;
    if (queenPocketed) {
      state.queenState = 'covered-p1';
      state.p1Score += 50;
    }
    state.p1Score += whitesPocketed * 20 + blacksPocketed * 10;
    state.p1CoinsLeft = countActiveByKind(pieces, 'white');
    state.p2CoinsLeft = countActiveByKind(pieces, 'black');

    let banner = 'Nice shot! Line up your next flick.';
    let bannerTone: 'info' | 'gold' | 'foul' | 'queen' = 'info';
    if (strikerPocketed) {
      banner = 'Striker pocketed! Resetting striker.';
      bannerTone = 'foul';
    } else if (queenPocketed) {
      banner = 'Queen pocketed!';
      bannerTone = 'queen';
    } else if (coins > 0) {
      banner = coins > 1 ? `Double pocket! +${coins} coins` : 'Clean pocket!';
      bannerTone = 'gold';
    }
    state.lastBanner = banner;
    state.lastBannerTone = bannerTone;
    return {
      keepTurn: true,
      foul: strikerPocketed,
      queenCovered: queenPocketed,
      queenReturned: false,
      banner,
      bannerTone,
    };
  }

  // --- CLASSIC BLACK & WHITE MODE ---
  if (state.mode === 'classic') {
    const ownKind: 'white' | 'black' = player === 1 ? 'white' : 'black';
    const ownPocketed = player === 1 ? whitesPocketed : blacksPocketed;
    const oppPocketed = player === 1 ? blacksPocketed : whitesPocketed;

    const wasPendingOwnQueen =
      (player === 1 && state.queenState === 'pending-p1') ||
      (player === 2 && state.queenState === 'pending-p2');

    let keepTurn = false;
    let queenCovered = false;
    let queenReturned = false;
    let banner = '';
    let bannerTone: 'info' | 'gold' | 'foul' | 'queen' = 'info';

    if (strikerPocketed) {
      state.foulCount[player]++;

      // If queen was pocketed this shot or pending cover, return Queen to center
      if (queenPocketed || wasPendingOwnQueen) {
        returnCoinToBoard(pieces, 'queen', cfg);
        state.queenState = 'on-board';
        queenReturned = true;
      }

      // Penalty: return 1 of the fouling player's already-pocketed coins (if any)
      const currentlyActiveOwn = countActiveByKind(pieces, ownKind);
      if (currentlyActiveOwn < 9) {
        returnCoinToBoard(pieces, ownKind, cfg);
      }

      keepTurn = false;
      banner = queenReturned
        ? `Player ${player} Foul! Queen & penalty coin returned.`
        : `Player ${player} Striker Foul! Penalty coin returned.`;
      bannerTone = 'foul';
    } else {
      // No striker foul
      if (wasPendingOwnQueen) {
        if (ownPocketed > 0) {
          state.queenState = player === 1 ? 'covered-p1' : 'covered-p2';
          queenCovered = true;
          keepTurn = true;
          banner = `Player ${player} covered the Queen!`;
          bannerTone = 'queen';
        } else {
          // Failed to cover Queen -> return Queen to center
          returnCoinToBoard(pieces, 'queen', cfg);
          state.queenState = 'on-board';
          queenReturned = true;
          keepTurn = false;
          banner = `Queen not covered — returned to center!`;
          bannerTone = 'foul';
        }
      } else if (queenPocketed) {
        if (ownPocketed > 0) {
          // Pocketed Queen AND own coin on the same shot -> immediate cover!
          state.queenState = player === 1 ? 'covered-p1' : 'covered-p2';
          queenCovered = true;
          keepTurn = true;
          banner = `Queen pocketed & covered! Bonus turn!`;
          bannerTone = 'queen';
        } else {
          // Pending cover on next shot
          state.queenState = player === 1 ? 'pending-p1' : 'pending-p2';
          keepTurn = true;
          banner = `Queen pocketed! Pocket your coin next to cover.`;
          bannerTone = 'queen';
        }
      } else if (ownPocketed > 0) {
        keepTurn = true;
        banner =
          ownPocketed > 1
            ? `Player ${player} pocketed ${ownPocketed} coins! Bonus turn!`
            : `Player ${player} scores! Shoot again.`;
        bannerTone = 'gold';
      } else if (oppPocketed > 0) {
        keepTurn = false;
        banner = `Pocketed opponent's coin — Player ${otherPlayer}'s turn.`;
        bannerTone = 'info';
      } else {
        keepTurn = false;
        banner = `Player ${otherPlayer}'s turn.`;
        bannerTone = 'info';
      }
    }

    // Update counts
    state.p1CoinsLeft = countActiveByKind(pieces, 'white');
    state.p2CoinsLeft = countActiveByKind(pieces, 'black');

    // Classic rule: cannot finish all 9 own coins while Queen is still on the board
    if (state.queenState === 'on-board') {
      if (state.p1CoinsLeft === 0 && player === 1) {
        returnCoinToBoard(pieces, 'white', cfg);
        state.p1CoinsLeft = countActiveByKind(pieces, 'white');
        keepTurn = false;
        banner = 'Must pocket Queen before your final coin! 1 coin returned.';
        bannerTone = 'foul';
      } else if (state.p2CoinsLeft === 0 && player === 2) {
        returnCoinToBoard(pieces, 'black', cfg);
        state.p2CoinsLeft = countActiveByKind(pieces, 'black');
        keepTurn = false;
        banner = 'Must pocket Queen before your final coin! 1 coin returned.';
        bannerTone = 'foul';
      }
    }

    // Compute Classic display scores (coins pocketed + 3 bonus for covered Queen)
    state.p1Score = 9 - state.p1CoinsLeft + (state.queenState === 'covered-p1' ? 3 : 0);
    state.p2Score = 9 - state.p2CoinsLeft + (state.queenState === 'covered-p2' ? 3 : 0);

    // Check victory (if a player has 0 coins left and Queen is not on-board or pending)
    const queenResolved =
      state.queenState === 'covered-p1' || state.queenState === 'covered-p2';
    if (queenResolved) {
      if (state.p1CoinsLeft === 0) {
        state.winner = 1;
        state.winReason = 'Cleared all White coins!';
      } else if (state.p2CoinsLeft === 0) {
        state.winner = 2;
        state.winReason = 'Cleared all Black coins!';
      }
    } else if (state.p1CoinsLeft === 0 && state.queenState === 'pending-p1') {
      // Edge case: pocketed Queen when 0 own coins left -> return 1 own coin so cover is possible
      returnCoinToBoard(pieces, 'white', cfg);
      state.p1CoinsLeft = countActiveByKind(pieces, 'white');
    } else if (state.p2CoinsLeft === 0 && state.queenState === 'pending-p2') {
      returnCoinToBoard(pieces, 'black', cfg);
      state.p2CoinsLeft = countActiveByKind(pieces, 'black');
    }

    if (!state.winner && !keepTurn) {
      state.activePlayer = otherPlayer;
    }

    state.lastBanner = banner;
    state.lastBannerTone = bannerTone;
    return {
      keepTurn,
      foul: strikerPocketed,
      queenCovered,
      queenReturned,
      banner,
      bannerTone,
    };
  }

  // --- FREESTYLE MODE ---
  const totalCoinsPocketed = whitesPocketed + blacksPocketed;
  const shotCoinPoints =
    whitesPocketed * FREESTYLE_POINTS.white + blacksPocketed * FREESTYLE_POINTS.black;

  const wasPendingOwnQueen =
    (player === 1 && state.queenState === 'pending-p1') ||
    (player === 2 && state.queenState === 'pending-p2');

  let keepTurn = false;
  let queenCovered = false;
  let queenReturned = false;
  let banner = '';
  let bannerTone: 'info' | 'gold' | 'foul' | 'queen' = 'info';

  const addScore = (p: PlayerId, delta: number) => {
    if (p === 1) state.p1Score = Math.max(0, state.p1Score + delta);
    else state.p2Score = Math.max(0, state.p2Score + delta);
  };

  if (strikerPocketed) {
    state.foulCount[player]++;
    addScore(player, -FREESTYLE_POINTS.foulPenalty);
    if (queenPocketed || wasPendingOwnQueen) {
      returnCoinToBoard(pieces, 'queen', cfg);
      state.queenState = 'on-board';
      queenReturned = true;
    }
    keepTurn = false;
    banner = `Player ${player} Foul! -${FREESTYLE_POINTS.foulPenalty} pts.`;
    bannerTone = 'foul';
  } else {
    addScore(player, shotCoinPoints);

    if (wasPendingOwnQueen) {
      if (totalCoinsPocketed > 0) {
        state.queenState = player === 1 ? 'covered-p1' : 'covered-p2';
        addScore(player, FREESTYLE_POINTS.queen);
        queenCovered = true;
        keepTurn = true;
        banner = `Queen covered! +${FREESTYLE_POINTS.queen + shotCoinPoints} pts!`;
        bannerTone = 'queen';
      } else {
        returnCoinToBoard(pieces, 'queen', cfg);
        state.queenState = 'on-board';
        queenReturned = true;
        keepTurn = false;
        banner = `Queen not covered — returned to center!`;
        bannerTone = 'foul';
      }
    } else if (queenPocketed) {
      if (totalCoinsPocketed > 0) {
        state.queenState = player === 1 ? 'covered-p1' : 'covered-p2';
        addScore(player, FREESTYLE_POINTS.queen);
        queenCovered = true;
        keepTurn = true;
        banner = `Queen covered! +${FREESTYLE_POINTS.queen + shotCoinPoints} pts!`;
        bannerTone = 'queen';
      } else {
        state.queenState = player === 1 ? 'pending-p1' : 'pending-p2';
        keepTurn = true;
        banner = `Queen pocketed! Sink any coin next for +${FREESTYLE_POINTS.queen} pts.`;
        bannerTone = 'queen';
      }
    } else if (totalCoinsPocketed > 0) {
      keepTurn = true;
      banner = `Player ${player} +${shotCoinPoints} pts! Shoot again.`;
      bannerTone = 'gold';
    } else {
      keepTurn = false;
      banner = `Player ${otherPlayer}'s turn.`;
      bannerTone = 'info';
    }
  }

  state.p1CoinsLeft = countActiveByKind(pieces, 'white');
  state.p2CoinsLeft = countActiveByKind(pieces, 'black');
  const anyCoinsLeft =
    state.p1CoinsLeft + state.p2CoinsLeft + (state.queenState === 'on-board' ? 1 : 0) > 0;

  if (state.p1Score >= state.targetScore) {
    state.winner = 1;
    state.winReason = `Reached ${state.p1Score} points!`;
  } else if (state.p2Score >= state.targetScore) {
    state.winner = 2;
    state.winReason = `Reached ${state.p2Score} points!`;
  } else if (!anyCoinsLeft && !state.queenState.startsWith('pending')) {
    if (state.p1Score > state.p2Score) {
      state.winner = 1;
      state.winReason = `Won on points (${state.p1Score} - ${state.p2Score})!`;
    } else if (state.p2Score > state.p1Score) {
      state.winner = 2;
      state.winReason = `Won on points (${state.p2Score} - ${state.p1Score})!`;
    } else {
      state.winner = player;
      state.winReason = `Tie-breaker win (${state.p1Score} pts)!`;
    }
  }

  if (!state.winner && !keepTurn) {
    state.activePlayer = otherPlayer;
  }

  state.lastBanner = banner;
  state.lastBannerTone = bannerTone;
  return {
    keepTurn,
    foul: strikerPocketed,
    queenCovered,
    queenReturned,
    banner,
    bannerTone,
  };
}
