(() => {
  // ../opt/pillowfort/web-kit/platform.ts
  var HOST_STORAGE_TIMEOUT_MS = 2e3;
  var timedOutStorages = /* @__PURE__ */ new WeakSet();
  function getPillowfort() {
    return globalThis.pillowfort;
  }
  function callHostStorage(storage, fn) {
    if (timedOutStorages.has(storage)) {
      return Promise.reject(new Error("Host storage timed out"));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        timedOutStorages.add(storage);
        console.warn(
          "[web-kit] host storage timed out; falling back to localStorage for this session."
        );
        reject(new Error("Host storage timed out"));
      }, HOST_STORAGE_TIMEOUT_MS);
      Promise.resolve().then(fn).then(
        (value) => {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            resolve(value);
          }
        },
        (err) => {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            reject(err);
          }
        }
      );
    });
  }
  function readLocalStorage(key, defaultValue) {
    try {
      const raw = globalThis.localStorage?.getItem(key);
      if (raw === null || raw === void 0) return defaultValue;
      return JSON.parse(raw);
    } catch {
      return defaultValue;
    }
  }
  function writeLocalStorage(key, value) {
    try {
      if (value === void 0) {
        globalThis.localStorage?.removeItem(key);
        return;
      }
      const serialized = JSON.stringify(value);
      if (serialized !== void 0) {
        globalThis.localStorage?.setItem(key, serialized);
      }
    } catch {
    }
  }
  async function loadState(key, defaultValue) {
    const storage = getPillowfort()?.storage;
    if (storage?.get) {
      try {
        const value = await callHostStorage(
          storage,
          () => storage.get(key, defaultValue)
        );
        return value === null || value === void 0 ? defaultValue : value;
      } catch {
      }
    }
    return readLocalStorage(key, defaultValue);
  }
  async function saveState(key, value) {
    const storage = getPillowfort()?.storage;
    if (storage?.set) {
      try {
        return await callHostStorage(storage, () => storage.set(key, value));
      } catch {
      }
    }
    writeLocalStorage(key, value);
    return value;
  }

  // src/physics.ts
  var DEFAULT_PHYSICS_CONFIG = {
    fixedDt: 1 / 120,
    substeps: 4,
    coinRadius: 0.0295,
    strikerRadius: 0.0385,
    coinMass: 1,
    strikerMass: 2.35,
    restitutionCoin: 0.87,
    restitutionStriker: 0.89,
    restitutionCushion: 0.77,
    kineticFriction: 0.56,
    linearDamping: 0.34,
    stopSpeed: 45e-4,
    maxStrikerSpeed: 2.55,
    maxPullDist: 0.225,
    minPullDist: 0.024,
    pocketOffset: 0.054,
    pocketVisualRadius: 0.049,
    pocketCaptureCoin: 0.042,
    pocketCaptureStriker: 0.038,
    jawOffset: 0.106,
    jawRadius: 6e-3,
    baselineY1: 0.828,
    baselineY2: 0.172,
    baselineMinX: 0.222,
    baselineMaxX: 0.778
  };
  function getPockets(cfg) {
    const p = cfg.pocketOffset;
    return [
      { x: p, y: p },
      { x: 1 - p, y: p },
      { x: p, y: 1 - p },
      { x: 1 - p, y: 1 - p }
    ];
  }
  function getPocketJaws(cfg) {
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
      { x: 1, y: 1 - j }
    ];
  }
  function createPiece(id, kind, x, y, cfg = DEFAULT_PHYSICS_CONFIG) {
    const isStriker = kind === "striker";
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
      pocketing: null
    };
  }
  function createStandardRack(cfg = DEFAULT_PHYSICS_CONFIG) {
    const pieces = [];
    const cx = 0.5;
    const cy = 0.5;
    const spacing = cfg.coinRadius * 2 + 18e-4;
    pieces.push(createPiece("queen", "queen", cx, cy, cfg));
    let whiteIdx = 1;
    let blackIdx = 1;
    for (let i = 0; i < 6; i++) {
      const deg = -90 + i * 60;
      const rad = deg * Math.PI / 180;
      const kind = i % 2 === 0 ? "white" : "black";
      const id = kind === "white" ? `w${whiteIdx++}` : `b${blackIdx++}`;
      pieces.push(
        createPiece(id, kind, cx + Math.cos(rad) * spacing, cy + Math.sin(rad) * spacing, cfg)
      );
    }
    for (let i = 0; i < 12; i++) {
      const deg = -90 + i * 30;
      const rad = deg * Math.PI / 180;
      const isCorner = i % 2 === 0;
      const dist = isCorner ? spacing * 2 : spacing * Math.sqrt(3);
      const kind = i % 2 === 0 ? "white" : "black";
      const id = kind === "white" ? `w${whiteIdx++}` : `b${blackIdx++}`;
      pieces.push(
        createPiece(id, kind, cx + Math.cos(rad) * dist, cy + Math.sin(rad) * dist, cfg)
      );
    }
    pieces.push(createPiece("striker", "striker", 0.5, cfg.baselineY1, cfg));
    return pieces;
  }
  function isStrikerPlacementValid(pieces, x, y, cfg = DEFAULT_PHYSICS_CONFIG) {
    if (x < cfg.baselineMinX - 1e-4 || x > cfg.baselineMaxX + 1e-4) return false;
    for (const p of pieces) {
      if (!p.active || p.kind === "striker") continue;
      const dx = p.x - x;
      const dy = p.y - y;
      const minDist = p.radius + cfg.strikerRadius + 2e-3;
      if (dx * dx + dy * dy < minDist * minDist) {
        return false;
      }
    }
    return true;
  }
  function findLegalStrikerX(pieces, baselineY, preferredX, cfg = DEFAULT_PHYSICS_CONFIG) {
    const clamped = Math.max(cfg.baselineMinX, Math.min(cfg.baselineMaxX, preferredX));
    if (isStrikerPlacementValid(pieces, clamped, baselineY, cfg)) return clamped;
    const step = 8e-3;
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
  function findOpenReturnSpot(pieces, radius, cfg = DEFAULT_PHYSICS_CONFIG) {
    const cx = 0.5;
    const cy = 0.5;
    const isClear = (x, y) => {
      if (x < 0.15 || x > 0.85 || y < 0.15 || y > 0.85) return false;
      for (const p of pieces) {
        if (!p.active) continue;
        const dx = p.x - x;
        const dy = p.y - y;
        const minDist = p.radius + radius + 3e-3;
        if (dx * dx + dy * dy < minDist * minDist) return false;
      }
      return true;
    };
    if (isClear(cx, cy)) return { x: cx, y: cy };
    for (let r = 0.015; r < 0.32; r += 0.012) {
      const steps = Math.max(12, Math.floor(2 * Math.PI * r / 0.015));
      for (let i = 0; i < steps; i++) {
        const a = i / steps * Math.PI * 2;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (isClear(x, y)) return { x, y };
      }
    }
    return { x: cx, y: cy };
  }
  function arePiecesMoving(pieces, cfg = DEFAULT_PHYSICS_CONFIG) {
    const thresholdSq = cfg.stopSpeed * cfg.stopSpeed;
    for (const p of pieces) {
      if (p.pocketing && p.pocketing.progress < 1) return true;
      if (!p.active) continue;
      if (p.vx * p.vx + p.vy * p.vy > thresholdSq) return true;
    }
    return false;
  }
  var CarromPhysicsWorld = class {
    cfg;
    pieces = [];
    pockets;
    jaws;
    constructor(cfg = DEFAULT_PHYSICS_CONFIG) {
      this.cfg = { ...cfg };
      this.pockets = getPockets(this.cfg);
      this.jaws = getPocketJaws(this.cfg);
    }
    resetRack() {
      this.pieces = createStandardRack(this.cfg);
    }
    getStriker() {
      return this.pieces.find((p) => p.kind === "striker");
    }
    /**
     * Advances physics by one fixed timestep (1/120s) subdivided into substeps
     * so fast pieces never tunnel through other coins or cushions.
     */
    stepFixed() {
      const events = [];
      const dt = this.cfg.fixedDt;
      const subDt = dt / this.cfg.substeps;
      for (const p of this.pieces) {
        if (p.pocketing) {
          p.pocketing.progress = Math.min(1, p.pocketing.progress + dt * 4.5);
          const t = p.pocketing.progress;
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
    substep(dt, events) {
      const active = this.pieces.filter((p) => p.active);
      const n = active.length;
      for (let i = 0; i < n; i++) {
        const p = active[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.angle += p.angVel * dt;
        const speedSq = p.vx * p.vx + p.vy * p.vy;
        if (speedSq > 0) {
          const speed = Math.sqrt(speedSq);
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
      for (let i = 0; i < n; i++) {
        const p = active[i];
        if (!p.active) continue;
        const captureR = p.kind === "striker" ? this.cfg.pocketCaptureStriker : this.cfg.pocketCaptureCoin;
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
              progress: 0
            };
            events.push({
              type: "pocket",
              x: pk.x,
              y: pk.y,
              speed,
              kindA: p.kind
            });
            break;
          }
        }
      }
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
                  type: "cushion",
                  x: jaw.x + nx * this.cfg.jawRadius,
                  y: jaw.y + ny * this.cfg.jawRadius,
                  speed: -vn,
                  kindA: p.kind
                });
              }
            }
          }
        }
      }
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
              events.push({ type: "cushion", x: 0, y: p.y, speed: impact, kindA: p.kind });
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
              events.push({ type: "cushion", x: 1, y: p.y, speed: impact, kindA: p.kind });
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
              events.push({ type: "cushion", x: p.x, y: 0, speed: impact, kindA: p.kind });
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
              events.push({ type: "cushion", x: p.x, y: 1, speed: impact, kindA: p.kind });
            }
          }
        }
      }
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
              const overlap = minDist - dist;
              if (overlap > 1e-4) {
                const correction = overlap * 0.88 / invMassSum;
                a.x -= nx * correction * invMassA;
                a.y -= ny * correction * invMassA;
                b.x += nx * correction * invMassB;
                b.y += ny * correction * invMassB;
              }
              const rvx = b.vx - a.vx;
              const rvy = b.vy - a.vy;
              const vn = rvx * nx + rvy * ny;
              if (vn < 0) {
                const isStrikerHit = a.kind === "striker" || b.kind === "striker";
                const e = isStrikerHit ? this.cfg.restitutionStriker : this.cfg.restitutionCoin;
                const jImpulse = -(1 + e) * vn / invMassSum;
                a.vx -= jImpulse * nx * invMassA;
                a.vy -= jImpulse * ny * invMassA;
                b.vx += jImpulse * nx * invMassB;
                b.vy += jImpulse * ny * invMassB;
                const tx = -ny;
                const ty = nx;
                const vt = rvx * tx + rvy * ty;
                const muTangent = 0.06;
                const jt = Math.max(-muTangent * jImpulse, Math.min(muTangent * jImpulse, -vt / invMassSum));
                a.vx -= jt * tx * invMassA;
                a.vy -= jt * ty * invMassA;
                b.vx += jt * tx * invMassB;
                b.vy += jt * ty * invMassB;
                a.angVel -= jt / (a.mass * a.radius) * 0.35;
                b.angVel += jt / (b.mass * b.radius) * 0.35;
                const impactSpeed = -vn;
                if (iter === 0 && impactSpeed > 0.05) {
                  events.push({
                    type: isStrikerHit ? "striker-coin" : "coin-coin",
                    x: a.x + nx * a.radius,
                    y: a.y + ny * a.radius,
                    speed: impactSpeed,
                    kindA: a.kind,
                    kindB: b.kind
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
    computeAimGuide(startX, startY, angle, maxLength = 0.58) {
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const sr = this.cfg.strikerRadius;
      let bestT = maxLength;
      let hitType = "none";
      let hitCoin = null;
      if (dx < -1e-6) {
        const t = (sr - startX) / dx;
        if (t > 0 && t < bestT) {
          bestT = t;
          hitType = "cushion";
        }
      } else if (dx > 1e-6) {
        const t = (1 - sr - startX) / dx;
        if (t > 0 && t < bestT) {
          bestT = t;
          hitType = "cushion";
        }
      }
      if (dy < -1e-6) {
        const t = (sr - startY) / dy;
        if (t > 0 && t < bestT) {
          bestT = t;
          hitType = "cushion";
        }
      } else if (dy > 1e-6) {
        const t = (1 - sr - startY) / dy;
        if (t > 0 && t < bestT) {
          bestT = t;
          hitType = "cushion";
        }
      }
      for (const p of this.pieces) {
        if (!p.active || p.kind === "striker") continue;
        const ocX = startX - p.x;
        const ocY = startY - p.y;
        const sumR = sr + p.radius;
        const b = ocX * dx + ocY * dy;
        const c = ocX * ocX + ocY * ocY - sumR * sumR;
        const disc = b * b - c;
        if (disc >= 0) {
          const t = -b - Math.sqrt(disc);
          if (t > 1e-3 && t < bestT) {
            bestT = t;
            hitType = "coin";
            hitCoin = p;
          }
        }
      }
      const endX = startX + dx * bestT;
      const endY = startY + dy * bestT;
      if (hitType === "coin" && hitCoin) {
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
          hitCoinDirY: ny / len
        };
      }
      return { endX, endY, hitType };
    }
    /**
     * Loads repeatable physics test scenarios for Practice / Physics Test Mode.
     */
    loadTestScenario(name) {
      if (name === "break") {
        this.resetRack();
        return;
      }
      this.pieces = [];
      const cfg = this.cfg;
      if (name === "direct") {
        this.pieces.push(createPiece("w1", "white", 0.65, 0.45, cfg));
        this.pieces.push(createPiece("b1", "black", 0.77, 0.27, cfg));
        this.pieces.push(createPiece("queen", "queen", 0.5, 0.5, cfg));
        this.pieces.push(createPiece("striker", "striker", 0.5, cfg.baselineY1, cfg));
      } else if (name === "glancing") {
        this.pieces.push(createPiece("w1", "white", 0.34, 0.36, cfg));
        this.pieces.push(createPiece("queen", "queen", 0.22, 0.24, cfg));
        this.pieces.push(createPiece("striker", "striker", 0.56, cfg.baselineY1, cfg));
      } else if (name === "bank") {
        this.pieces.push(createPiece("w1", "white", 0.5, 0.35, cfg));
        this.pieces.push(createPiece("b1", "black", 0.28, 0.52, cfg));
        this.pieces.push(createPiece("striker", "striker", 0.5, cfg.baselineY1, cfg));
      } else if (name === "graze") {
        this.pieces.push(createPiece("w1", "white", 0.14, 0.16, cfg));
        this.pieces.push(createPiece("b1", "black", 0.86, 0.16, cfg));
        this.pieces.push(createPiece("queen", "queen", 0.15, 0.82, cfg));
        this.pieces.push(createPiece("striker", "striker", 0.5, cfg.baselineY1, cfg));
      }
    }
  };

  // src/ai.ts
  function computeAiShot(world, rules, player, skill01 = 0.78) {
    const cfg = world.cfg;
    const baseY = player === 1 ? cfg.baselineY1 : cfg.baselineY2;
    const pockets = getPockets(cfg);
    const desiredKinds = [];
    if (rules.mode === "classic") {
      const ownKind = player === 1 ? "white" : "black";
      const pendingOwn = player === 1 && rules.queenState === "pending-p1" || player === 2 && rules.queenState === "pending-p2";
      if (pendingOwn) {
        desiredKinds.push(ownKind);
      } else {
        desiredKinds.push(ownKind);
        if (rules.queenState === "on-board") {
          desiredKinds.push("queen");
        }
      }
    } else {
      desiredKinds.push("queen", "white", "black");
    }
    const targets = world.pieces.filter(
      (p) => p.active && desiredKinds.includes(p.kind)
    );
    const candidateXs = [];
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
    let bestPlan = null;
    const isPathClear = (ax, ay, bx, by, clearanceR, ignoreIds) => {
      const dx = bx - ax;
      const dy = by - ay;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-6) return true;
      for (const p of world.pieces) {
        if (!p.active || p.kind === "striker" || ignoreIds.has(p.id)) continue;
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
        const toPkX = pk.x - coin.x;
        const toPkY = pk.y - coin.y;
        const distCoinPk = Math.hypot(toPkX, toPkY);
        if (distCoinPk < 0.02) continue;
        const dirPkX = toPkX / distCoinPk;
        const dirPkY = toPkY / distCoinPk;
        const contactDist = cfg.strikerRadius + cfg.coinRadius;
        const ghostX = coin.x - dirPkX * contactDist;
        const ghostY = coin.y - dirPkY * contactDist;
        if (ghostX < cfg.strikerRadius || ghostX > 1 - cfg.strikerRadius || ghostY < cfg.strikerRadius || ghostY > 1 - cfg.strikerRadius) {
          continue;
        }
        const ignore = /* @__PURE__ */ new Set([coin.id]);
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
          const kindBonus = coin.kind === "queen" ? 1.25 : 1;
          const cutQuality = cutCos * cutCos * 120;
          const distPenalty = (distCoinPk + distStrikerGhost * 0.65) * 45;
          const score = cutQuality * kindBonus - distPenalty;
          if (score > bestScore) {
            bestScore = score;
            const angle = Math.atan2(dirShotY, dirShotX);
            const rawPower = 0.32 + (distStrikerGhost * 0.42 + distCoinPk * 0.52) / Math.max(0.55, cutCos);
            bestPlan = {
              strikerX: sx,
              angle,
              power: Math.max(0.32, Math.min(0.88, rawPower))
            };
          }
        }
      }
    }
    if (!bestPlan) {
      const sx = candidateXs[Math.floor(candidateXs.length / 2)];
      const target = targets[0] || world.pieces.find((p) => p.active && p.kind !== "striker");
      const tx = target ? target.x : 0.5;
      const ty = target ? target.y : 0.5;
      bestPlan = {
        strikerX: sx,
        angle: Math.atan2(ty - baseY, tx - sx) + (Math.random() - 0.5) * 0.06,
        power: 0.72 + Math.random() * 0.16
      };
    }
    const maxErrRad = (1 - skill01) * 0.048;
    bestPlan.angle += (Math.random() * 2 - 1) * maxErrRad;
    bestPlan.power = Math.max(0.25, Math.min(0.92, bestPlan.power + (Math.random() * 2 - 1) * 0.04));
    return bestPlan;
  }

  // ../opt/pillowfort/web-kit/audio.ts
  function clamp01(v) {
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  }
  async function readSavedMute(key) {
    const val = await loadState(key, null);
    return typeof val === "boolean" ? val : null;
  }
  function writeSavedMute(key, muted) {
    void saveState(key, muted);
  }
  function createAudio(options = {}) {
    let bgmVolume = clamp01(options.bgmVolume ?? 0.5);
    let sfxVolume = clamp01(options.sfxVolume ?? 0.8);
    let muted = Boolean(options.muted ?? false);
    const muteStorageKey = options.muteStorageKey;
    const defaultSfxMinGapMs = Math.max(0, options.defaultSfxMinGapMs ?? 40);
    const now = options.now ?? (() => performance.now());
    let ctx = null;
    let masterGain = null;
    let bgmGain = null;
    let sfxGain = null;
    let disposed = false;
    let muteExplicitlySet = false;
    const rawBytes = /* @__PURE__ */ new Map();
    const decoded = /* @__PURE__ */ new Map();
    const pendingLoads = /* @__PURE__ */ new Map();
    const registeredKeys = /* @__PURE__ */ new Set();
    const pendingDecodes = /* @__PURE__ */ new Map();
    const lastSfxAt = /* @__PURE__ */ new Map();
    let currentBgm = null;
    let pendingBgm = null;
    let loadingBgmKey = null;
    let bgmGeneration = 0;
    if (muteStorageKey) {
      void readSavedMute(muteStorageKey).then((saved) => {
        if (!disposed && !muteExplicitlySet && saved !== null) {
          muted = saved;
          syncGains();
        }
      });
    }
    function syncGains() {
      if (masterGain) masterGain.gain.value = muted ? 0 : 1;
      if (bgmGain) bgmGain.gain.value = bgmVolume;
      if (sfxGain) sfxGain.gain.value = sfxVolume;
    }
    function ensureContext() {
      if (disposed) return null;
      if (ctx) return ctx;
      const ctor = options.createContext ?? (() => {
        const AudioCtx = globalThis.AudioContext ?? globalThis.webkitAudioContext;
        if (!AudioCtx) throw new Error("AudioContext unavailable");
        return new AudioCtx();
      });
      try {
        ctx = ctor();
        masterGain = ctx.createGain();
        bgmGain = ctx.createGain();
        sfxGain = ctx.createGain();
        bgmGain.connect(masterGain);
        sfxGain.connect(masterGain);
        masterGain.connect(ctx.destination);
        syncGains();
        return ctx;
      } catch {
        ctx = null;
        return null;
      }
    }
    async function fetchBytes(url) {
      try {
        const res = await fetch(String(url));
        if (!res.ok) return null;
        return await res.arrayBuffer();
      } catch {
        return null;
      }
    }
    async function resolveBuffer(keyOrUrl) {
      if (disposed) return null;
      const cached = decoded.get(keyOrUrl);
      if (cached) return cached;
      const inflight = pendingDecodes.get(keyOrUrl);
      if (inflight) return inflight;
      const task = (async () => {
        try {
          const pendingLoad = pendingLoads.get(keyOrUrl);
          if (pendingLoad) {
            await pendingLoad;
            if (disposed) return null;
            const afterLoad = decoded.get(keyOrUrl);
            if (afterLoad) return afterLoad;
          }
          const audioCtx = ensureContext();
          if (!audioCtx) return null;
          let bytes = rawBytes.get(keyOrUrl);
          if (!bytes) {
            if (registeredKeys.has(keyOrUrl)) return null;
            const fetched = await fetchBytes(keyOrUrl);
            if (!fetched || disposed) return null;
            bytes = fetched;
          }
          const buf = await audioCtx.decodeAudioData(bytes.slice(0));
          if (disposed) return null;
          rawBytes.delete(keyOrUrl);
          decoded.set(keyOrUrl, buf);
          return buf;
        } catch {
          rawBytes.delete(keyOrUrl);
          return null;
        } finally {
          pendingDecodes.delete(keyOrUrl);
        }
      })();
      pendingDecodes.set(keyOrUrl, task);
      return task;
    }
    function stopBgm(fadeMs = 0) {
      bgmGeneration++;
      pendingBgm = null;
      loadingBgmKey = null;
      if (!currentBgm) return;
      const active = currentBgm;
      currentBgm = null;
      try {
        if (fadeMs > 0 && ctx && active.gain.gain.linearRampToValueAtTime) {
          const t = ctx.currentTime;
          active.gain.gain.cancelScheduledValues?.(t);
          active.gain.gain.setValueAtTime?.(active.gain.gain.value, t);
          active.gain.gain.linearRampToValueAtTime(0, t + fadeMs / 1e3);
          active.source.stop(t + fadeMs / 1e3);
        } else {
          active.source.stop();
        }
      } catch {
      }
    }
    function startBgmNow(key, opts, gen) {
      loadingBgmKey = key;
      void resolveBuffer(key).then((buffer) => {
        if (gen === bgmGeneration && loadingBgmKey === key) {
          loadingBgmKey = null;
        }
        if (disposed || gen !== bgmGeneration || !buffer || !ctx || !bgmGain) {
          return;
        }
        if (ctx.state === "suspended") {
          pendingBgm = { key, opts };
          return;
        }
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        const targetVol = clamp01(opts.volume ?? 1);
        source.buffer = buffer;
        source.loop = opts.loop ?? true;
        source.connect(gain);
        gain.connect(bgmGain);
        const fadeMs = Math.max(0, opts.fadeMs ?? 0);
        if (fadeMs > 0 && gain.gain.linearRampToValueAtTime) {
          const t = ctx.currentTime;
          gain.gain.setValueAtTime?.(0, t);
          gain.gain.linearRampToValueAtTime(targetVol, t + fadeMs / 1e3);
        } else {
          gain.gain.value = targetVol;
        }
        source.onended = () => {
          if (currentBgm?.source === source) {
            currentBgm = null;
          }
        };
        source.start();
        currentBgm = { key, source, gain };
      });
    }
    function playBgm(keyOrUrl, opts = {}) {
      if (disposed) return;
      if (currentBgm?.key === keyOrUrl || loadingBgmKey === keyOrUrl) return;
      stopBgm(opts.fadeMs ?? 0);
      const gen = ++bgmGeneration;
      const audioCtx = ensureContext();
      if (!audioCtx || audioCtx.state === "suspended") {
        pendingBgm = { key: keyOrUrl, opts };
        return;
      }
      startBgmNow(keyOrUrl, opts, gen);
    }
    async function unlock() {
      if (disposed) return;
      const audioCtx = ensureContext();
      if (!audioCtx) return;
      if (audioCtx.state === "suspended") {
        try {
          await audioCtx.resume();
        } catch {
          return;
        }
      }
      if (audioCtx.state === "running") {
        abort.abort();
        if (pendingBgm && !disposed) {
          const { key, opts } = pendingBgm;
          pendingBgm = null;
          startBgmNow(key, opts, bgmGeneration);
        }
      }
    }
    const abort = new AbortController();
    const win = globalThis.window;
    if (win?.addEventListener) {
      const onGesture = () => {
        void unlock();
      };
      win.addEventListener("pointerdown", onGesture, { signal: abort.signal });
      win.addEventListener("keydown", onGesture, { signal: abort.signal });
    }
    return {
      get context() {
        return ctx;
      },
      get bgmGain() {
        return bgmGain;
      },
      get sfxGain() {
        return sfxGain;
      },
      unlock,
      async load(tracks) {
        if (disposed) return { loaded: [], failed: Object.keys(tracks) };
        const loaded = [];
        const failed = [];
        await Promise.all(
          Object.entries(tracks).map(([key, url]) => {
            registeredKeys.add(key);
            const task = (async () => {
              const bytes = await fetchBytes(url);
              if (!bytes || disposed) {
                failed.push(key);
                return;
              }
              if (ctx) {
                try {
                  const buf = await ctx.decodeAudioData(bytes.slice(0));
                  if (disposed) {
                    failed.push(key);
                    return;
                  }
                  decoded.set(key, buf);
                  loaded.push(key);
                  return;
                } catch {
                  failed.push(key);
                  return;
                }
              }
              rawBytes.set(key, bytes);
              loaded.push(key);
            })();
            const tracked = task.finally(() => {
              if (pendingLoads.get(key) === tracked) {
                pendingLoads.delete(key);
              }
            });
            pendingLoads.set(key, tracked);
            return tracked;
          })
        );
        return { loaded, failed };
      },
      playBgm,
      stopBgm,
      playSfx(keyOrUrl, opts = {}) {
        if (disposed || muted) return;
        const audioCtx = ensureContext();
        if (!audioCtx || audioCtx.state === "suspended" || !sfxGain) return;
        const minGap = opts.minGapMs ?? defaultSfxMinGapMs;
        const t = now();
        const prev = lastSfxAt.get(keyOrUrl);
        if (minGap > 0 && prev !== void 0 && t - prev < minGap) return;
        lastSfxAt.set(keyOrUrl, t);
        void resolveBuffer(keyOrUrl).then((buffer) => {
          if (disposed || muted || !buffer || !ctx || !sfxGain) return;
          const source = ctx.createBufferSource();
          const gain = ctx.createGain();
          source.buffer = buffer;
          const baseRate = opts.rate ?? 1;
          const jitter = opts.jitter ?? 0;
          if (source.playbackRate) {
            source.playbackRate.value = jitter > 0 ? Math.max(0.25, baseRate + (Math.random() * 2 - 1) * jitter) : baseRate;
          }
          gain.gain.value = clamp01(opts.volume ?? 1);
          source.connect(gain);
          gain.connect(sfxGain);
          source.start();
        });
      },
      setMuted(next) {
        muteExplicitlySet = true;
        muted = Boolean(next);
        syncGains();
        if (muteStorageKey) writeSavedMute(muteStorageKey, muted);
      },
      toggleMute() {
        muteExplicitlySet = true;
        muted = !muted;
        syncGains();
        if (muteStorageKey) writeSavedMute(muteStorageKey, muted);
        return muted;
      },
      isMuted: () => muted,
      setBgmVolume(volume) {
        bgmVolume = clamp01(volume);
        syncGains();
      },
      setSfxVolume(volume) {
        sfxVolume = clamp01(volume);
        syncGains();
      },
      dispose() {
        disposed = true;
        stopBgm();
        abort.abort();
        const toClose = ctx;
        ctx = null;
        masterGain = null;
        bgmGain = null;
        sfxGain = null;
        void toClose?.close?.().catch(() => {
        });
      }
    };
  }

  // src/audio.ts
  var SFX_TRACKS = {
    bgm: "assets/audio/bgm_lounge.mp3",
    coin1: "assets/audio/sfx_coin_hit_1.wav",
    coin2: "assets/audio/sfx_coin_hit_2.wav",
    coin3: "assets/audio/sfx_coin_hit_3.wav",
    striker1: "assets/audio/sfx_striker_hit_1.wav",
    striker2: "assets/audio/sfx_striker_hit_2.wav",
    flick: "assets/audio/sfx_flick.wav",
    cushion: "assets/audio/sfx_cushion.wav",
    pocket: "assets/audio/sfx_pocket.wav",
    pocketQueen: "assets/audio/sfx_pocket_queen.wav",
    foul: "assets/audio/sfx_foul.wav",
    click: "assets/audio/sfx_ui_click.wav"
  };
  var MAX_BGM_GAIN = 0.28;
  var DEFAULT_SFX_GAIN = 0.6;
  var VOICE_DUCK_FACTOR = 0.38;
  var CarromAudio = class {
    mgr;
    loadedKeys = /* @__PURE__ */ new Set();
    bgmPlaying = false;
    hasUserGesture = false;
    sfxMuted = false;
    musicEnabled = true;
    musicVolume = 0.65;
    voiceDucked = false;
    lastCoinHitMs = 0;
    lastStrikerHitMs = 0;
    lastCushionHitMs = 0;
    recentHitTimes = [];
    coinIdx = 0;
    strikerIdx = 0;
    constructor(initial) {
      this.sfxMuted = Boolean(initial?.sfxMuted ?? false);
      this.musicEnabled = initial?.musicEnabled ?? true;
      this.musicVolume = this.clamp01(initial?.musicVolume ?? 0.65);
      this.mgr = createAudio({
        bgmVolume: this.computeBgmGain(),
        sfxVolume: this.sfxMuted ? 0 : DEFAULT_SFX_GAIN,
        muted: false,
        defaultSfxMinGapMs: 28
      });
      this.bindFirstGestureUnlock();
    }
    clamp01(v) {
      return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.65;
    }
    computeBgmGain() {
      if (!this.musicEnabled || this.musicVolume <= 0) return 0;
      return this.musicVolume * MAX_BGM_GAIN * (this.voiceDucked ? VOICE_DUCK_FACTOR : 1);
    }
    syncGains(smooth = false) {
      const bgmTarget = this.computeBgmGain();
      const sfxTarget = this.sfxMuted ? 0 : DEFAULT_SFX_GAIN;
      this.mgr.setBgmVolume(bgmTarget);
      this.mgr.setSfxVolume(sfxTarget);
      if (smooth && this.mgr.context && this.mgr.bgmGain) {
        try {
          const now = this.mgr.context.currentTime;
          this.mgr.bgmGain.gain.cancelScheduledValues(now);
          this.mgr.bgmGain.gain.setTargetAtTime(bgmTarget, now, 0.08);
        } catch {
        }
      }
    }
    bindFirstGestureUnlock() {
      if (typeof window === "undefined") return;
      const onFirstGesture = () => {
        window.removeEventListener("pointerdown", onFirstGesture, true);
        window.removeEventListener("keydown", onFirstGesture, true);
        this.unlockAndStartBgm();
      };
      window.addEventListener("pointerdown", onFirstGesture, { capture: true, passive: true });
      window.addEventListener("keydown", onFirstGesture, { capture: true, passive: true });
    }
    async preload() {
      try {
        const res = await this.mgr.load(SFX_TRACKS);
        for (const k of res.loaded) {
          this.loadedKeys.add(k);
        }
        if (this.hasUserGesture && this.musicEnabled && !this.bgmPlaying) {
          this.startBgmIfReady(800);
        }
      } catch {
      }
    }
    startBgmIfReady(fadeMs) {
      if (!this.hasUserGesture || !this.musicEnabled || this.musicVolume <= 0) return;
      if (!this.loadedKeys.has("bgm") || this.bgmPlaying) return;
      this.syncGains(false);
      this.mgr.playBgm("bgm", { loop: true, volume: 1, fadeMs });
      this.bgmPlaying = true;
    }
    unlockAndStartBgm() {
      this.hasUserGesture = true;
      void this.mgr.unlock();
      this.startBgmIfReady(800);
    }
    applySettings(cfg) {
      if (typeof cfg.sfxMuted === "boolean") {
        this.sfxMuted = cfg.sfxMuted;
      }
      if (typeof cfg.musicVolume === "number") {
        this.musicVolume = this.clamp01(cfg.musicVolume);
      }
      if (typeof cfg.musicEnabled === "boolean") {
        this.musicEnabled = cfg.musicEnabled;
      }
      this.syncGains(true);
      if (!this.musicEnabled || this.musicVolume <= 0) {
        if (this.bgmPlaying) {
          this.mgr.stopBgm(300);
          this.bgmPlaying = false;
        }
      } else if (this.hasUserGesture && !this.bgmPlaying) {
        this.startBgmIfReady(500);
      }
    }
    isSfxMuted() {
      return this.sfxMuted;
    }
    setSfxMuted(muted) {
      this.sfxMuted = muted;
      this.syncGains(false);
    }
    toggleSfxMute() {
      this.setSfxMuted(!this.sfxMuted);
      return this.sfxMuted;
    }
    /** Legacy alias kept for compatibility — controls SFX mute independently of Music. */
    isMuted() {
      return this.isSfxMuted();
    }
    setMuted(muted) {
      this.setSfxMuted(muted);
    }
    toggleMute() {
      return this.toggleSfxMute();
    }
    isMusicEnabled() {
      return this.musicEnabled;
    }
    setMusicEnabled(enabled) {
      this.musicEnabled = enabled;
      if (enabled) {
        this.hasUserGesture = true;
        void this.mgr.unlock();
        this.syncGains(true);
        if (!this.bgmPlaying) {
          this.startBgmIfReady(600);
        }
      } else {
        this.syncGains(true);
        if (this.bgmPlaying) {
          this.mgr.stopBgm(300);
          this.bgmPlaying = false;
        }
      }
    }
    toggleMusic() {
      this.setMusicEnabled(!this.musicEnabled);
      return this.musicEnabled;
    }
    getMusicVolume() {
      return this.musicVolume;
    }
    setMusicVolume(volume01) {
      this.musicVolume = this.clamp01(volume01);
      if (this.musicVolume > 0 && !this.musicEnabled) {
        this.musicEnabled = true;
      }
      this.syncGains(true);
      if (this.musicEnabled && this.musicVolume > 0 && this.hasUserGesture && !this.bgmPlaying) {
        this.startBgmIfReady(400);
      } else if (this.musicVolume <= 0 && this.bgmPlaying) {
        this.mgr.stopBgm(200);
        this.bgmPlaying = false;
      }
    }
    /** Gently ducks lounge music while WebRTC voice chat is active so voices stay crystal clear. */
    setVoiceDucking(ducked) {
      if (this.voiceDucked === ducked) return;
      this.voiceDucked = ducked;
      this.syncGains(true);
    }
    vibrate(pattern) {
      if (this.sfxMuted) return;
      try {
        if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
          navigator.vibrate(pattern);
        }
      } catch {
      }
    }
    /** Subtle crisp acrylic striker flick + boric-powder board glide */
    playFlick(power01) {
      const p = Math.max(0.16, Math.min(1, power01));
      if (p > 0.55) this.vibrate(7);
      if (this.sfxMuted || !this.loadedKeys.has("flick")) return;
      this.mgr.playSfx("flick", {
        volume: 0.16 + p * 0.28,
        rate: 0.94 + p * 0.12,
        jitter: 0.03,
        minGapMs: 45
      });
    }
    /** Soft, pleasant hardwood coin-coin & striker-coin clack with break-shot burst attenuation */
    playCoinHit(speed, isStriker) {
      if (speed < 0.08) return;
      const nowMs = performance.now();
      if (isStriker) {
        if (nowMs - this.lastStrikerHitMs < 30) return;
        this.lastStrikerHitMs = nowMs;
      } else {
        if (nowMs - this.lastCoinHitMs < 40) return;
        this.lastCoinHitMs = nowMs;
      }
      while (this.recentHitTimes.length > 0 && nowMs - this.recentHitTimes[0] > 200) {
        this.recentHitTimes.shift();
      }
      const burstCount = this.recentHitTimes.length;
      if (burstCount >= 5 && !isStriker) return;
      this.recentHitTimes.push(nowMs);
      const burstAtten = 1 / (1 + burstCount * 0.45);
      const intensity = Math.max(0.1, Math.min(1, speed / 1.55));
      if (isStriker && intensity > 0.6) this.vibrate(8);
      if (this.sfxMuted) return;
      if (isStriker) {
        const key = this.strikerIdx++ % 2 === 0 ? "striker1" : "striker2";
        if (!this.loadedKeys.has(key)) return;
        this.mgr.playSfx(key, {
          volume: (0.14 + Math.pow(intensity, 0.9) * 0.34) * burstAtten,
          rate: 0.94 + intensity * 0.1,
          jitter: 0.04,
          minGapMs: 30
        });
      } else {
        const keys = ["coin1", "coin2", "coin3"];
        const key = keys[this.coinIdx++ % keys.length];
        if (!this.loadedKeys.has(key)) return;
        this.mgr.playSfx(key, {
          volume: (0.1 + Math.pow(intensity, 0.92) * 0.28) * burstAtten,
          rate: 0.93 + intensity * 0.12,
          jitter: 0.05,
          minGapMs: 40
        });
      }
    }
    /** Soft hardwood side-rail cushion thock */
    playCushionHit(speed) {
      if (speed < 0.1) return;
      const nowMs = performance.now();
      if (nowMs - this.lastCushionHitMs < 44) return;
      this.lastCushionHitMs = nowMs;
      if (this.sfxMuted || !this.loadedKeys.has("cushion")) return;
      const intensity = Math.max(0.12, Math.min(1, speed / 1.45));
      this.mgr.playSfx("cushion", {
        volume: 0.12 + intensity * 0.28,
        rate: 0.94 + intensity * 0.1,
        jitter: 0.04,
        minGapMs: 44
      });
    }
    /** Clean wooden rim tick + mesh pocket drop */
    playPocket(kind) {
      if (kind === "queen") this.vibrate([12, 20, 14]);
      else if (kind === "striker") this.vibrate([16, 18, 16]);
      else this.vibrate(8);
      if (this.sfxMuted) return;
      if (kind === "striker") {
        if (this.loadedKeys.has("foul")) {
          this.mgr.playSfx("foul", { volume: 0.48, rate: 1, minGapMs: 50 });
        }
        return;
      }
      if (kind === "queen") {
        if (this.loadedKeys.has("pocketQueen")) {
          this.mgr.playSfx("pocketQueen", { volume: 0.58, rate: 1, minGapMs: 50 });
        }
        return;
      }
      if (this.loadedKeys.has("pocket")) {
        this.mgr.playSfx("pocket", {
          volume: 0.52,
          rate: 0.97 + Math.random() * 0.06,
          minGapMs: 35
        });
      }
    }
    /** Subtle warm wooden click for turn switch */
    playTurnSwitch() {
      if (this.sfxMuted || !this.loadedKeys.has("click")) return;
      this.mgr.playSfx("click", { volume: 0.34, rate: 1.15, minGapMs: 60 });
    }
    /** Soft pop for incoming/outgoing quick chat */
    playChatPop() {
      if (this.sfxMuted || !this.loadedKeys.has("click")) return;
      this.mgr.playSfx("click", { volume: 0.4, rate: 1.32, minGapMs: 50 });
    }
    /** Celebratory warm koto-bell chord on victory or shop purchase */
    playVictory() {
      this.vibrate([14, 24, 14, 24, 30]);
      if (this.sfxMuted) return;
      const ctx = this.mgr.context;
      const out = this.mgr.sfxGain;
      if (!ctx || !out || ctx.state !== "running") return;
      const now = ctx.currentTime;
      const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      notes.forEach((freq, i) => {
        const t = now + i * 0.075;
        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(1e-4, t);
        g.gain.linearRampToValueAtTime(0.14, t + 6e-3);
        g.gain.exponentialRampToValueAtTime(1e-4, t + 0.52);
        osc.connect(g).connect(out);
        osc.start(t);
        osc.stop(t + 0.54);
      });
    }
    /** Soft tactile wooden bead UI click */
    playClick() {
      if (this.sfxMuted || !this.loadedKeys.has("click")) return;
      this.mgr.playSfx("click", { volume: 0.38, rate: 1, jitter: 0.04, minGapMs: 30 });
    }
  };

  // src/cosmetics.ts
  var STRIKER_CATALOG = [
    {
      id: "sakura-pearl",
      name: "Sakura Pearl",
      theme: "Blossom Ivory & Rose Gold",
      rarity: "Classic",
      currency: "coins",
      price: 0,
      stats: { power: 3, aim: 3, spin: 3 },
      powerMult: 1,
      aimMult: 1,
      spinMult: 1,
      perkLabel: "Balanced Classic \u2022 Sakura Petal Trail",
      motif: "sakura",
      palette: {
        c0: "#fff6f8",
        c1: "#ffd0dd",
        c2: "#e99eb4",
        rim: "#d99a6c",
        accent: "#f7d58b",
        dot: "#ffffff",
        glow: "rgba(255, 196, 214, 0.58)",
        trail: ["#ffd1dc", "#fff6f8", "#f7d58b"]
      }
    },
    {
      id: "rose-quartz",
      name: "Rose Quartz",
      theme: "Crystalline Blush & Copper",
      rarity: "Rare",
      currency: "coins",
      price: 2500,
      stats: { power: 3, aim: 4, spin: 3 },
      powerMult: 1.01,
      aimMult: 1.06,
      spinMult: 1.05,
      perkLabel: "+6% Aim Guide \u2022 Rose Crystal Shimmer",
      motif: "crystal",
      palette: {
        c0: "#fff2f7",
        c1: "#f8b4cf",
        c2: "#d96c9a",
        rim: "#b65b7d",
        accent: "#ffe3ee",
        dot: "#fff7fa",
        glow: "rgba(244, 134, 178, 0.6)",
        trail: ["#ffb6d5", "#ffe3ee", "#e87ca8"]
      }
    },
    {
      id: "jade-dragon",
      name: "Jade Lotus",
      theme: "Imperial Emerald & Gold",
      rarity: "Rare",
      currency: "coins",
      price: 6e3,
      stats: { power: 4, aim: 3, spin: 4 },
      powerMult: 1.03,
      aimMult: 1.03,
      spinMult: 1.12,
      perkLabel: "+3% Power \u2022 Emerald Mist Trail",
      motif: "lotus",
      palette: {
        c0: "#e8fff5",
        c1: "#7dd8b2",
        c2: "#2d8b6a",
        rim: "#d4a84e",
        accent: "#f7df94",
        dot: "#e6fff4",
        glow: "rgba(102, 216, 168, 0.58)",
        trail: ["#7ee8be", "#d8ffef", "#f5d47a"]
      }
    },
    {
      id: "royal-gold",
      name: "Royal Gold",
      theme: "24K Sovereign Medallion",
      rarity: "Epic",
      currency: "coins",
      price: 12e3,
      stats: { power: 5, aim: 3, spin: 3 },
      powerMult: 1.05,
      aimMult: 1.04,
      spinMult: 1.08,
      perkLabel: "+5% Break Power \u2022 Golden Stardust",
      motif: "crown",
      palette: {
        c0: "#fffbe6",
        c1: "#ffd978",
        c2: "#d89628",
        rim: "#9c6212",
        accent: "#fff2b2",
        dot: "#e63956",
        glow: "rgba(255, 210, 96, 0.65)",
        trail: ["#ffe388", "#fff8d4", "#f2a93b"]
      }
    },
    {
      id: "midnight-neon",
      name: "Midnight Neon",
      theme: "Cyber Obsidian & Cyan Pulse",
      rarity: "Epic",
      currency: "coins",
      price: 18e3,
      stats: { power: 4, aim: 5, spin: 5 },
      powerMult: 1.04,
      aimMult: 1.1,
      spinMult: 1.2,
      perkLabel: "+10% Aim Guide \u2022 Neon Plasma Trail",
      motif: "cyber",
      palette: {
        c0: "#35406b",
        c1: "#1d2240",
        c2: "#0f1224",
        rim: "#48f0ff",
        accent: "#ff52b8",
        dot: "#72f6ff",
        glow: "rgba(72, 240, 255, 0.62)",
        trail: ["#48f0ff", "#ff52b8", "#b894ff"]
      }
    },
    {
      id: "celestial-pearl",
      name: "Celestial Pearl",
      theme: "Twilight Moonstone & Stars",
      rarity: "Legendary",
      currency: "gems",
      price: 220,
      stats: { power: 4, aim: 5, spin: 4 },
      powerMult: 1.04,
      aimMult: 1.12,
      spinMult: 1.18,
      perkLabel: "+12% Aim Guide \u2022 Starlight Aura",
      motif: "crescent",
      palette: {
        c0: "#f5f2ff",
        c1: "#b8a6f8",
        c2: "#634eb8",
        rim: "#f2cb72",
        accent: "#ffeaa8",
        dot: "#ffffff",
        glow: "rgba(178, 152, 255, 0.65)",
        trail: ["#d6c6ff", "#ffeaa8", "#8ee6ff"]
      }
    },
    {
      id: "phoenix-ember",
      name: "Phoenix Ember",
      theme: "Solar Crimson & Molten Gold",
      rarity: "Legendary",
      currency: "gems",
      price: 360,
      stats: { power: 5, aim: 4, spin: 5 },
      powerMult: 1.06,
      aimMult: 1.08,
      spinMult: 1.25,
      perkLabel: "+6% Power \u2022 Blazing Ember Trail",
      motif: "phoenix",
      palette: {
        c0: "#fff0d6",
        c1: "#ff8a5c",
        c2: "#c8243b",
        rim: "#ffca57",
        accent: "#ffe894",
        dot: "#fff6d4",
        glow: "rgba(255, 118, 72, 0.68)",
        trail: ["#ff6b4a", "#ffd262", "#ff3b5c"]
      }
    }
  ];
  var COIN_SET_CATALOG = [
    {
      id: "sakura-blossom",
      name: "Sakura Blossom",
      theme: "Cream Ivory & Warm Cocoa",
      rarity: "Classic",
      currency: "coins",
      price: 0,
      motif: "sakura",
      light: {
        c0: "#fffef9",
        c1: "#faf0dc",
        c2: "#e6d0ac",
        c3: "#c9ab7e",
        rim: "#ba986c",
        detail: "rgba(180, 144, 98, 0.5)",
        accent: "rgba(244, 224, 192, 0.72)",
        specular: "rgba(255, 255, 255, 0.55)"
      },
      dark: {
        c0: "#7d5648",
        c1: "#523429",
        c2: "#351f17",
        c3: "#20110c",
        rim: "#8b6354",
        ringDark: "rgba(24, 10, 6, 0.75)",
        ringLight: "rgba(235, 198, 178, 0.26)",
        specular: "rgba(255, 236, 224, 0.25)"
      },
      queen: {
        c0: "#ff738e",
        c1: "#e23055",
        c2: "#a61636",
        c3: "#6e0b22",
        rim: "#f5d284",
        ring: "rgba(255, 232, 172, 0.72)",
        emblemTop: "#fff7cf",
        emblemMid: "#ffd76b",
        emblemBot: "#d89a2c",
        emblemStroke: "#995f10"
      }
    },
    {
      id: "royal-gold",
      name: "Royal Gold",
      theme: "Champagne Gold & Imperial Onyx",
      rarity: "Rare",
      currency: "coins",
      price: 4e3,
      motif: "royal",
      light: {
        c0: "#fffdf0",
        c1: "#ffe69e",
        c2: "#e2b14a",
        c3: "#b57e1e",
        rim: "#9c6814",
        detail: "rgba(156, 104, 20, 0.55)",
        accent: "#fff5cc",
        specular: "rgba(255, 255, 240, 0.65)"
      },
      dark: {
        c0: "#494552",
        c1: "#282530",
        c2: "#15131b",
        c3: "#09080c",
        rim: "#e5bc64",
        ringDark: "rgba(8, 6, 12, 0.85)",
        ringLight: "rgba(245, 208, 122, 0.45)",
        specular: "rgba(255, 242, 204, 0.3)"
      },
      queen: {
        c0: "#ff5e6e",
        c1: "#c91834",
        c2: "#85091d",
        c3: "#4f0410",
        rim: "#ffe28a",
        ring: "rgba(255, 226, 138, 0.85)",
        emblemTop: "#ffffff",
        emblemMid: "#ffe078",
        emblemBot: "#d18e1f",
        emblemStroke: "#784608"
      }
    },
    {
      id: "jade-ivory",
      name: "Jade & Ivory",
      theme: "Porcelain White & Imperial Jade",
      rarity: "Rare",
      currency: "coins",
      price: 8500,
      motif: "jade",
      light: {
        c0: "#ffffff",
        c1: "#f0f7f2",
        c2: "#cfe3d5",
        c3: "#9abca6",
        rim: "#6e9a80",
        detail: "rgba(72, 136, 102, 0.5)",
        accent: "rgba(182, 234, 204, 0.72)",
        specular: "rgba(255, 255, 255, 0.65)"
      },
      dark: {
        c0: "#3c9674",
        c1: "#1f6a50",
        c2: "#124635",
        c3: "#09291e",
        rim: "#d9b568",
        ringDark: "rgba(6, 32, 22, 0.8)",
        ringLight: "rgba(176, 242, 212, 0.42)",
        specular: "rgba(218, 255, 238, 0.34)"
      },
      queen: {
        c0: "#ff7b5c",
        c1: "#df3c28",
        c2: "#a01e12",
        c3: "#630e08",
        rim: "#f5d47a",
        ring: "rgba(255, 228, 152, 0.8)",
        emblemTop: "#fff8d4",
        emblemMid: "#ffd872",
        emblemBot: "#cc8a24",
        emblemStroke: "#804c0c"
      }
    },
    {
      id: "midnight-neon",
      name: "Midnight Neon",
      theme: "Electric Cyan & Synth Magenta",
      rarity: "Epic",
      currency: "coins",
      price: 15e3,
      motif: "neon",
      light: {
        c0: "#e8ffff",
        c1: "#8af6ff",
        c2: "#2ac4e8",
        c3: "#147ba3",
        rim: "#aefbff",
        detail: "rgba(16, 98, 134, 0.55)",
        accent: "#ffffff",
        specular: "rgba(255, 255, 255, 0.72)"
      },
      dark: {
        c0: "#49307a",
        c1: "#26174a",
        c2: "#140b2b",
        c3: "#090517",
        rim: "#ff52b8",
        ringDark: "rgba(10, 4, 24, 0.85)",
        ringLight: "rgba(255, 96, 196, 0.58)",
        specular: "rgba(255, 194, 235, 0.36)"
      },
      queen: {
        c0: "#ff90f0",
        c1: "#d928c2",
        c2: "#8a0f88",
        c3: "#4a0652",
        rim: "#5cf5ff",
        ring: "rgba(92, 245, 255, 0.85)",
        emblemTop: "#ffffff",
        emblemMid: "#fff082",
        emblemBot: "#ff9f40",
        emblemStroke: "#732678"
      }
    },
    {
      id: "rose-quartz",
      name: "Rose Quartz",
      theme: "Blush Crystal & Deep Amethyst",
      rarity: "Epic",
      currency: "gems",
      price: 180,
      motif: "quartz",
      light: {
        c0: "#fff7fa",
        c1: "#ffd4e6",
        c2: "#f09ec0",
        c3: "#c96f95",
        rim: "#e5a47e",
        detail: "rgba(186, 92, 132, 0.5)",
        accent: "rgba(255, 238, 246, 0.85)",
        specular: "rgba(255, 255, 255, 0.68)"
      },
      dark: {
        c0: "#7f4d8c",
        c1: "#532b63",
        c2: "#341842",
        c3: "#1e0b29",
        rim: "#e5b0d8",
        ringDark: "rgba(22, 8, 32, 0.82)",
        ringLight: "rgba(240, 186, 232, 0.4)",
        specular: "rgba(255, 224, 250, 0.3)"
      },
      queen: {
        c0: "#ff96c2",
        c1: "#eb3682",
        c2: "#ad1456",
        c3: "#6e0834",
        rim: "#ffe4a8",
        ring: "rgba(255, 236, 186, 0.85)",
        emblemTop: "#ffffff",
        emblemMid: "#ffe294",
        emblemBot: "#e09e42",
        emblemStroke: "#8f4662"
      }
    },
    {
      id: "celestial-pearl",
      name: "Celestial Pearl",
      theme: "Moonstone Silver & Starry Navy",
      rarity: "Legendary",
      currency: "gems",
      price: 280,
      motif: "celestial",
      light: {
        c0: "#ffffff",
        c1: "#e6ecff",
        c2: "#b6c6f0",
        c3: "#8094cc",
        rim: "#edd082",
        detail: "rgba(104, 120, 178, 0.52)",
        accent: "#fff5cf",
        specular: "rgba(255, 255, 255, 0.72)"
      },
      dark: {
        c0: "#35487d",
        c1: "#1d2952",
        c2: "#101736",
        c3: "#070a1c",
        rim: "#f0cc75",
        ringDark: "rgba(6, 10, 28, 0.85)",
        ringLight: "rgba(242, 210, 128, 0.5)",
        specular: "rgba(218, 232, 255, 0.34)"
      },
      queen: {
        c0: "#ffb26b",
        c1: "#e65032",
        c2: "#9e1c24",
        c3: "#5e0b16",
        rim: "#fff0a6",
        ring: "rgba(255, 240, 166, 0.88)",
        emblemTop: "#ffffff",
        emblemMid: "#ffe88a",
        emblemBot: "#f09c32",
        emblemStroke: "#8c3b10"
      }
    }
  ];
  function getStrikerDef(id) {
    return STRIKER_CATALOG.find((s) => s.id === id) || STRIKER_CATALOG[0];
  }
  function getCoinSetDef(id) {
    return COIN_SET_CATALOG.find((c) => c.id === id) || COIN_SET_CATALOG[0];
  }

  // src/friends.ts
  var DEFAULT_FRIENDS = [
    {
      id: "fr_hana",
      name: "HANA_SAKURA",
      avatar: "assets/avatar_girl.png",
      level: 38,
      trophies: 1920,
      status: "online",
      statusDetail: "In Lobby"
    },
    {
      id: "fr_haru",
      name: "HARU_PRO",
      avatar: "assets/avatar_boy.png",
      level: 31,
      trophies: 1540,
      status: "online",
      statusDetail: "Ready to Play"
    },
    {
      id: "fr_momo",
      name: "MOMO_DUO",
      avatar: "assets/avatar_girl.png",
      level: 27,
      trophies: 1410,
      status: "in-match",
      statusDetail: "Classic 1v1"
    },
    {
      id: "fr_ren",
      name: "REN_BLOSSOM",
      avatar: "assets/avatar_boy.png",
      level: 42,
      trophies: 2260,
      status: "offline",
      statusDetail: "Last seen 2h ago"
    },
    {
      id: "fr_yuki",
      name: "YUKI_STAR",
      avatar: "assets/avatar_girl.png",
      level: 19,
      trophies: 1080,
      status: "offline",
      statusDetail: "Last seen yesterday"
    }
  ];
  var DEFAULT_FRIEND_REQUESTS = [
    {
      id: "req_kai",
      name: "KAI_STRIKER",
      avatar: "assets/avatar_boy.png",
      level: 29,
      trophies: 1490,
      note: "Great match earlier!"
    },
    {
      id: "req_sora",
      name: "SORA_PEARL",
      avatar: "assets/avatar_girl.png",
      level: 21,
      trophies: 1180,
      note: "Let's play Carrom Duo!"
    }
  ];
  var SUGGESTED_PLAYERS = [
    {
      id: "sug_aoi",
      name: "AOI_ZEN",
      avatar: "assets/avatar_girl.png",
      level: 26,
      trophies: 1380,
      status: "online",
      statusDetail: "In Lobby"
    },
    {
      id: "sug_kenji",
      name: "KENJI_GOLD",
      avatar: "assets/avatar_boy.png",
      level: 34,
      trophies: 1760,
      status: "online",
      statusDetail: "Looking for 1v1"
    },
    {
      id: "sug_mei",
      name: "MEI_PETAL",
      avatar: "assets/avatar_girl.png",
      level: 22,
      trophies: 1210,
      status: "in-match",
      statusDetail: "Freestyle 120"
    },
    {
      id: "sug_taro",
      name: "TARO_WOOD",
      avatar: "assets/avatar_boy.png",
      level: 17,
      trophies: 960,
      status: "offline",
      statusDetail: "Last seen 4h ago"
    }
  ];
  var STATUS_ORDER = {
    online: 0,
    "in-match": 1,
    offline: 2
  };
  function sortFriendsByStatus(friends) {
    return [...friends].sort((a, b) => {
      const diff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (diff !== 0) return diff;
      return a.name.localeCompare(b.name);
    });
  }
  function getFriendTag(name) {
    const clean = (name || "SAKURA_DUO").toUpperCase().replace(/[^A-Z0-9_]/g, "").slice(0, 12) || "PLAYER";
    let hash = 0;
    for (let i = 0; i < clean.length; i++) {
      hash = (hash * 31 + clean.charCodeAt(i)) % 9e3;
    }
    return `${clean}#${1e3 + hash}`;
  }
  function escapeHtml(raw) {
    return raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function normalizeFriendName(raw) {
    const beforeHash = raw.split("#")[0] || "";
    return beforeHash.trim().toUpperCase().replace(/[^A-Z0-9_ -]/g, "").replace(/\s+/g, "_").slice(0, 14);
  }

  // src/network.ts
  var ONLINE_CHALLENGERS = [
    { name: "HANA_\u{1F338}", avatar: "assets/avatar_girl.png", level: 38, isBot: true },
    { name: "HARU_PRO", avatar: "assets/avatar_boy.png", level: 31, isBot: true },
    { name: "MOMO_DUO", avatar: "assets/avatar_girl.png", level: 27, isBot: true },
    { name: "REN_SAKURA", avatar: "assets/avatar_boy.png", level: 42, isBot: true },
    { name: "YUKI_STAR", avatar: "assets/avatar_girl.png", level: 19, isBot: true }
  ];
  function generateRoomCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
  }
  function generateClientId() {
    return `p_${Math.random().toString(36).slice(2, 10)}`;
  }
  var CarromNetworkClient = class {
    clientId = generateClientId();
    ws = null;
    wsReady = false;
    bc = null;
    callbacks;
    roomCode = null;
    localPlayer = 1;
    connected = false;
    opponentIsBot = false;
    localReady = false;
    opponentReady = false;
    opponent = null;
    searchTimer = null;
    activeMode = "classic";
    localProfile = null;
    constructor(callbacks) {
      this.callbacks = callbacks;
      this.initBroadcastChannel();
      this.tryInitWebSocket();
    }
    initBroadcastChannel() {
      if (typeof BroadcastChannel === "undefined") return;
      try {
        this.bc = new BroadcastChannel("carrom_duo_mp_v1");
        this.bc.onmessage = (ev) => {
          const msg = ev.data;
          if (!msg || msg.from === this.clientId) return;
          this.handleMessage(msg);
        };
      } catch {
        this.bc = null;
      }
    }
    getConfiguredWsUrl() {
      if (typeof window === "undefined") return null;
      if (window.CARROM_WS_URL) return window.CARROM_WS_URL;
      try {
        const params = new URLSearchParams(window.location.search);
        const q = params.get("ws");
        if (q) return q;
      } catch {
      }
      return null;
    }
    tryInitWebSocket() {
      const url = this.getConfiguredWsUrl();
      if (!url || typeof WebSocket === "undefined") return;
      try {
        const ws = new WebSocket(url);
        this.ws = ws;
        ws.onopen = () => {
          this.wsReady = true;
          this.sendRaw({ type: "hello", clientId: this.clientId });
        };
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data));
            if (msg && msg.from !== this.clientId) {
              this.handleMessage(msg);
            }
          } catch {
          }
        };
        ws.onclose = () => {
          this.wsReady = false;
          this.ws = null;
        };
        ws.onerror = () => {
          this.wsReady = false;
        };
      } catch {
        this.wsReady = false;
      }
    }
    sendRaw(payload) {
      const envelope = {
        ...payload,
        from: this.clientId,
        roomCode: this.roomCode
      };
      if (this.ws && this.wsReady && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify(envelope));
        } catch {
        }
      }
      if (this.bc) {
        try {
          this.bc.postMessage(envelope);
        } catch {
        }
      }
    }
    /** Start Quick Online Matchmaking */
    startMatchmaking(mode, profile) {
      this.cancel();
      this.activeMode = mode;
      this.localProfile = profile;
      this.roomCode = null;
      this.opponentIsBot = false;
      this.connected = false;
      this.callbacks.onStatus?.("Searching for an online opponent...");
      this.sendRaw({
        type: "match_search",
        mode,
        player: { name: profile.name, avatar: profile.avatar, level: profile.level }
      });
      this.searchTimer = window.setTimeout(() => {
        if (this.connected) return;
        const opp = ONLINE_CHALLENGERS[Math.floor(Math.random() * ONLINE_CHALLENGERS.length)];
        this.localPlayer = 1;
        this.opponent = { ...opp, isBot: true };
        this.opponentIsBot = true;
        this.connected = true;
        this.callbacks.onMatchFound?.(1, this.opponent, this.activeMode, true);
      }, 1100);
    }
    /** Create a Private 2-Player Room with a 6-character code */
    createRoom(mode, profile) {
      this.cancel();
      this.activeMode = mode;
      this.localProfile = profile;
      this.roomCode = generateRoomCode();
      this.localPlayer = 1;
      this.connected = false;
      this.opponentIsBot = false;
      this.localReady = false;
      this.opponentReady = false;
      this.opponent = null;
      this.sendRaw({
        type: "room_create",
        code: this.roomCode,
        mode,
        player: { name: profile.name, avatar: profile.avatar, level: profile.level }
      });
      this.callbacks.onRoomCreated?.(this.roomCode);
      this.callbacks.onStatus?.("Share this code with your friend to join!");
      return this.roomCode;
    }
    /** Join an existing Private 2-Player Room by 6-character code */
    joinRoom(rawCode, profile) {
      const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (code.length < 4) {
        this.callbacks.onStatus?.("Please enter a valid room code.");
        return;
      }
      this.cancel();
      this.localProfile = profile;
      this.roomCode = code;
      this.localPlayer = 2;
      this.connected = false;
      this.opponentIsBot = false;
      this.localReady = false;
      this.opponentReady = false;
      this.callbacks.onStatus?.(`Connecting to room ${code}...`);
      this.sendRaw({
        type: "room_join",
        code,
        player: { name: profile.name, avatar: profile.avatar, level: profile.level }
      });
    }
    /** Broadcast a direct match invite with the active private room code */
    sendFriendInvite(friendName, mode, profile) {
      if (!this.roomCode) return;
      this.sendRaw({
        type: "friend_invite",
        to: friendName,
        code: this.roomCode,
        mode,
        player: { name: profile.name, avatar: profile.avatar, level: profile.level }
      });
    }
    setReady(ready) {
      this.localReady = ready;
      this.sendRaw({ type: "room_ready", ready });
      this.checkStartPrivateMatch();
    }
    checkStartPrivateMatch() {
      if (this.connected && this.localReady && this.opponentReady && this.opponent) {
        this.callbacks.onMatchFound?.(
          this.localPlayer,
          this.opponent,
          this.activeMode,
          this.opponentIsBot
        );
      }
    }
    sendStrikerMove(x) {
      if (!this.connected || this.opponentIsBot) return;
      this.sendRaw({ type: "striker_move", x });
    }
    sendShot(shot) {
      if (!this.connected || this.opponentIsBot) return;
      this.sendRaw({ type: "shot", shot });
    }
    sendStateSync(sync) {
      if (!this.connected || this.opponentIsBot) return;
      this.sendRaw({ type: "state_sync", sync });
    }
    sendChat(text) {
      if (!this.connected || this.opponentIsBot) return;
      this.sendRaw({ type: "chat", sender: this.localPlayer, text });
    }
    sendVoiceSignal(payload) {
      if (!this.connected || this.opponentIsBot) return;
      this.sendRaw({ type: "voice_signal", payload });
    }
    sendRematchRequest() {
      if (!this.connected || this.opponentIsBot) return;
      this.sendRaw({ type: "rematch_request" });
    }
    sendRematchAccept() {
      if (!this.connected || this.opponentIsBot) return;
      this.sendRaw({ type: "rematch_accept" });
    }
    cancel() {
      if (this.searchTimer !== null) {
        window.clearTimeout(this.searchTimer);
        this.searchTimer = null;
      }
      if (this.roomCode) {
        this.sendRaw({ type: "room_leave" });
      }
      this.roomCode = null;
      this.connected = false;
      this.localReady = false;
      this.opponentReady = false;
      this.opponent = null;
      this.opponentIsBot = false;
    }
    handleMessage(msg) {
      const type = String(msg.type || "");
      if (type === "match_search" && this.searchTimer !== null && !this.connected && this.localProfile) {
        const code = generateRoomCode();
        this.roomCode = code;
        this.localPlayer = 1;
        this.connected = true;
        this.opponentIsBot = false;
        window.clearTimeout(this.searchTimer);
        this.searchTimer = null;
        const p = msg.player;
        this.opponent = {
          name: p?.name || "PLAYER 2",
          avatar: p?.avatar || "assets/avatar_girl.png",
          level: p?.level || 20,
          isBot: false
        };
        this.sendRaw({
          type: "match_accept",
          code,
          mode: this.activeMode,
          player: {
            name: this.localProfile.name,
            avatar: this.localProfile.avatar,
            level: this.localProfile.level
          }
        });
        this.callbacks.onMatchFound?.(1, this.opponent, this.activeMode, false);
        return;
      }
      if (type === "match_accept" && this.searchTimer !== null && !this.connected) {
        window.clearTimeout(this.searchTimer);
        this.searchTimer = null;
        this.roomCode = String(msg.code || "");
        this.localPlayer = 2;
        this.connected = true;
        this.opponentIsBot = false;
        this.activeMode = msg.mode || "classic";
        const p = msg.player;
        this.opponent = {
          name: p?.name || "PLAYER 1",
          avatar: p?.avatar || "assets/avatar_boy.png",
          level: p?.level || 24,
          isBot: false
        };
        this.callbacks.onMatchFound?.(2, this.opponent, this.activeMode, false);
        return;
      }
      if (type === "room_join" && this.roomCode && msg.code === this.roomCode && this.localPlayer === 1 && this.localProfile) {
        const p = msg.player;
        this.opponent = {
          name: p?.name || "FRIEND",
          avatar: p?.avatar || "assets/avatar_girl.png",
          level: p?.level || 20,
          isBot: false
        };
        this.connected = true;
        this.opponentIsBot = false;
        this.sendRaw({
          type: "room_welcome",
          code: this.roomCode,
          mode: this.activeMode,
          player: {
            name: this.localProfile.name,
            avatar: this.localProfile.avatar,
            level: this.localProfile.level
          }
        });
        this.callbacks.onRoomJoined?.(this.roomCode, 1, this.opponent);
        return;
      }
      if (type === "room_welcome" && this.roomCode && msg.code === this.roomCode && this.localPlayer === 2) {
        const p = msg.player;
        this.activeMode = msg.mode || "classic";
        this.opponent = {
          name: p?.name || "HOST",
          avatar: p?.avatar || "assets/avatar_boy.png",
          level: p?.level || 24,
          isBot: false
        };
        this.connected = true;
        this.opponentIsBot = false;
        this.callbacks.onRoomJoined?.(this.roomCode, 2, this.opponent);
        return;
      }
      if (this.roomCode && msg.roomCode && msg.roomCode !== this.roomCode) return;
      if (type === "room_ready") {
        this.opponentReady = Boolean(msg.ready);
        this.callbacks.onOpponentReady?.(this.opponentReady);
        this.checkStartPrivateMatch();
      } else if (type === "striker_move") {
        this.callbacks.onRemoteStrikerMove?.(Number(msg.x));
      } else if (type === "shot" && msg.shot) {
        this.callbacks.onRemoteShot?.(msg.shot);
      } else if (type === "state_sync" && msg.sync) {
        this.callbacks.onStateSync?.(msg.sync);
      } else if (type === "chat") {
        this.callbacks.onChat?.(msg.sender || 2, String(msg.text || ""));
      } else if (type === "voice_signal" && msg.payload) {
        this.callbacks.onVoiceSignal?.(msg.payload);
      } else if (type === "rematch_request") {
        this.callbacks.onRematchRequest?.();
      } else if (type === "rematch_accept") {
        this.callbacks.onRematchStart?.();
      } else if (type === "room_leave") {
        this.connected = false;
        this.callbacks.onOpponentLeft?.();
      }
    }
  };

  // src/renderer.ts
  var CarromRenderer = class {
    canvas;
    ctx;
    woodImg = null;
    woodLoaded = false;
    boardCache = null;
    cachedPlaySize = 0;
    cachedDpr = 0;
    layout = {
      canvasW: 600,
      canvasH: 600,
      dpr: 1,
      outerX: 0,
      outerY: 0,
      outerSize: 600,
      frameWidth: 30,
      playX: 30,
      playY: 30,
      playSize: 540
    };
    particles = [];
    trail = [];
    trailEmitAccum = 0;
    time = 0;
    constructor(canvas) {
      this.canvas = canvas;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("2D canvas context unavailable");
      this.ctx = ctx;
      const img = new Image();
      img.src = "assets/board_wood.png";
      img.onload = () => {
        this.woodImg = img;
        this.woodLoaded = true;
        this.boardCache = null;
      };
    }
    resize(cssW, cssH) {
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
        playSize
      };
      if (this.cachedPlaySize !== playSize || this.cachedDpr !== dpr) {
        this.boardCache = null;
      }
    }
    clientToBoard(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      return {
        x: (localX - this.layout.playX) / this.layout.playSize,
        y: (localY - this.layout.playY) / this.layout.playSize
      };
    }
    spawnCollisionParticles(x, y, speed, kind) {
      const intensity = Math.max(0.22, Math.min(1, speed / 1.45));
      const sparkCount = kind === "cushion" ? Math.round(2 + intensity * 3) : Math.round(3 + intensity * 6);
      const dustCount = Math.round(2 + intensity * 4);
      const sparkColors = kind === "striker-coin" ? ["#fff9ec", "#ffd782", "#ffb6c9"] : kind === "coin-coin" ? ["#fffdf6", "#ffe4a8", "#ffd1dc"] : ["#fff3e0", "#f7d6d0"];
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
          kind: "spark"
        });
      }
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
          color: "rgba(255, 250, 245, 0.65)",
          kind: "dust"
        });
      }
      if (this.particles.length > 150) {
        this.particles.splice(0, this.particles.length - 150);
      }
    }
    spawnPocketCelebration(x, y, isQueen, isFoul) {
      this.particles.push({
        x,
        y,
        vx: 0,
        vy: 0,
        life: 0,
        maxLife: isQueen ? 0.55 : 0.38,
        size: isQueen ? 0.092 : 0.068,
        color: isQueen ? "#ff5478" : isFoul ? "#d96c78" : "#f3c669",
        kind: "ring"
      });
      const count = isQueen ? 18 : isFoul ? 8 : 11;
      const colors = isQueen ? ["#ff6b8b", "#ffe082", "#ffd1dc", "#ffffff"] : isFoul ? ["#e07a84", "#b84c5c"] : ["#ffd980", "#ffb7c8", "#ffffff"];
      for (let i = 0; i < count; i++) {
        const a = i / count * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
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
          kind: isQueen && i % 2 === 0 ? "petal" : "spark"
        });
      }
    }
    emitStrikerTrail(x, y, speed, skin, dt) {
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
        size: 0.014 + intensity * 0.018
      });
      if (this.trail.length > 48) {
        this.trail.splice(0, this.trail.length - 48);
      }
    }
    updateParticles(dt) {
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
        const drag = p.kind === "dust" || p.kind === "petal" ? 0.91 : 0.93;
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
    drawSakuraFlower(ctx, cx, cy, r, petalColor, strokeColor, centerColor = "#f5c768") {
      ctx.save();
      ctx.translate(cx, cy);
      for (let i = 0; i < 5; i++) {
        ctx.save();
        ctx.rotate(i * Math.PI * 2 / 5 - Math.PI / 2);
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
    buildBoardCache(world) {
      const { outerSize, frameWidth, playSize, dpr } = this.layout;
      const c = document.createElement("canvas");
      c.width = Math.round(outerSize * dpr);
      c.height = Math.round(outerSize * dpr);
      const ctx = c.getContext("2d");
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      const rOuter = Math.round(outerSize * 0.056);
      const rInner = Math.round(playSize * 0.028);
      this.drawSakuraFrame(ctx, outerSize, frameWidth, rOuter, rInner);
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
      mapleBase.addColorStop(0, "#faecd9");
      mapleBase.addColorStop(0.55, "#f2ddc3");
      mapleBase.addColorStop(1, "#e6caa8");
      ctx.fillStyle = mapleBase;
      ctx.fillRect(frameWidth, frameWidth, playSize, playSize);
      if (this.woodLoaded && this.woodImg) {
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.translate(frameWidth + playSize / 2, frameWidth + playSize / 2);
        ctx.rotate(Math.PI / 2);
        ctx.drawImage(this.woodImg, -playSize / 2, -playSize / 2, playSize, playSize);
        ctx.restore();
        const veil = ctx.createRadialGradient(
          frameWidth + playSize * 0.5,
          frameWidth + playSize * 0.46,
          playSize * 0.05,
          frameWidth + playSize * 0.5,
          frameWidth + playSize * 0.5,
          playSize * 0.72
        );
        veil.addColorStop(0, "rgba(255, 250, 240, 0.34)");
        veil.addColorStop(0.7, "rgba(248, 224, 198, 0.12)");
        veil.addColorStop(1, "rgba(196, 144, 114, 0.14)");
        ctx.fillStyle = veil;
        ctx.fillRect(frameWidth, frameWidth, playSize, playSize);
      }
      ctx.save();
      ctx.translate(frameWidth, frameWidth);
      this.drawBoardMarkings(ctx, playSize, world);
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = "rgba(138, 86, 78, 0.25)";
      ctx.lineWidth = Math.max(5, playSize * 0.015);
      this.roundRectPath(ctx, frameWidth - 1, frameWidth - 1, playSize + 2, playSize + 2, rInner + 1);
      ctx.stroke();
      ctx.strokeStyle = "rgba(154, 96, 92, 0.48)";
      ctx.lineWidth = Math.max(1.8, playSize * 4e-3);
      this.roundRectPath(ctx, frameWidth, frameWidth, playSize, playSize, rInner);
      ctx.stroke();
      ctx.restore();
      const pockets = getPockets(world.cfg);
      const pr = world.cfg.pocketVisualRadius * playSize;
      for (const pk of pockets) {
        const px = frameWidth + pk.x * playSize;
        const py = frameWidth + pk.y * playSize;
        const outerRim = ctx.createLinearGradient(px - pr, py - pr, px + pr, py + pr);
        outerRim.addColorStop(0, "#c78c8b");
        outerRim.addColorStop(0.5, "#f2c8c4");
        outerRim.addColorStop(1, "#fff1e0");
        ctx.beginPath();
        ctx.arc(px, py, pr + 2.5, 0, Math.PI * 2);
        ctx.fillStyle = outerRim;
        ctx.fill();
        const holeGrad = ctx.createRadialGradient(
          px + pr * 0.14,
          py + pr * 0.14,
          pr * 0.08,
          px,
          py,
          pr
        );
        holeGrad.addColorStop(0, "#3e2329");
        holeGrad.addColorStop(0.68, "#5a363e");
        holeGrad.addColorStop(0.92, "#7d4e58");
        holeGrad.addColorStop(1, "#9c6872");
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fillStyle = holeGrad;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(px, py, pr - 0.8, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(48, 22, 28, 0.65)";
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.restore();
      this.boardCache = c;
      this.cachedPlaySize = playSize;
      this.cachedDpr = dpr;
    }
    drawSakuraFrame(ctx, S, fw, rOuter, rInner) {
      ctx.save();
      this.roundRectPath(ctx, 0, 0, S, S, rOuter);
      ctx.clip();
      const frameGrad = ctx.createLinearGradient(0, 0, S, S);
      frameGrad.addColorStop(0, "#f3d0ca");
      frameGrad.addColorStop(0.35, "#e8bab4");
      frameGrad.addColorStop(0.7, "#dfa8a4");
      frameGrad.addColorStop(1, "#cfa09d");
      ctx.fillStyle = frameGrad;
      ctx.fillRect(0, 0, S, S);
      ctx.strokeStyle = "rgba(255, 248, 244, 0.72)";
      ctx.lineWidth = Math.max(2, fw * 0.16);
      this.roundRectPath(ctx, fw * 0.2, fw * 0.2, S - fw * 0.4, S - fw * 0.4, Math.max(6, rOuter - fw * 0.18));
      ctx.stroke();
      const mid = S / 2;
      const drawSideTrim = (rot) => {
        ctx.save();
        ctx.translate(mid, mid);
        ctx.rotate(rot);
        ctx.translate(-mid, -mid);
        ctx.strokeStyle = "rgba(182, 122, 114, 0.65)";
        ctx.lineWidth = Math.max(1, fw * 0.055);
        ctx.beginPath();
        ctx.moveTo(S * 0.2, fw * 0.5);
        ctx.lineTo(S * 0.44, fw * 0.5);
        ctx.moveTo(S * 0.56, fw * 0.5);
        ctx.lineTo(S * 0.8, fw * 0.5);
        ctx.stroke();
        this.drawSakuraFlower(ctx, mid, fw * 0.5, fw * 0.34, "#fde8e4", "#c98884", "#f4c86a");
        ctx.restore();
      };
      for (let i = 0; i < 4; i++) {
        drawSideTrim(i * Math.PI / 2);
      }
      const guardLen = S * 0.148;
      const drawCornerGuard = (rot) => {
        ctx.save();
        ctx.translate(mid, mid);
        ctx.rotate(rot);
        ctx.translate(-mid, -mid);
        const g = ctx.createLinearGradient(0, 0, guardLen, guardLen);
        g.addColorStop(0, "#fff2c2");
        g.addColorStop(0.45, "#f2cd7c");
        g.addColorStop(1, "#d4a354");
        ctx.fillStyle = g;
        ctx.strokeStyle = "#a87c3e";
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
        this.drawSakuraFlower(ctx, fw * 0.54, fw * 0.54, fw * 0.28, "#fff5d6", "#b88842", "#e89ca8");
        ctx.restore();
      };
      for (let i = 0; i < 4; i++) {
        drawCornerGuard(i * Math.PI / 2);
      }
      ctx.strokeStyle = "rgba(150, 96, 92, 0.62)";
      ctx.lineWidth = 2;
      this.roundRectPath(ctx, 1, 1, S - 2, S - 2, rOuter - 1);
      ctx.stroke();
      ctx.strokeStyle = "rgba(156, 100, 92, 0.5)";
      ctx.lineWidth = 2;
      this.roundRectPath(ctx, fw - 1, fw - 1, S - fw * 2 + 2, S - fw * 2 + 2, rInner + 1);
      ctx.stroke();
      ctx.restore();
    }
    drawBoardMarkings(ctx, S, world) {
      const inkRose = "#c57e87";
      const inkRoseSoft = "rgba(197, 126, 135, 0.48)";
      const inkGold = "#d6a45b";
      const cx = 0.5 * S;
      const cy = 0.5 * S;
      const outerR = 0.16 * S;
      const innerR = world.cfg.coinRadius * 1.08 * S;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 245, 240, 0.42)";
      ctx.fill();
      ctx.strokeStyle = inkRose;
      ctx.lineWidth = Math.max(1.8, S * 34e-4);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, outerR * 0.93, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(214, 164, 91, 0.6)";
      ctx.lineWidth = Math.max(1, S * 18e-4);
      ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI * 2 / 8;
        const fx = cx + Math.cos(a) * outerR * 0.66;
        const fy = cy + Math.sin(a) * outerR * 0.66;
        this.drawSakuraFlower(
          ctx,
          fx,
          fy,
          outerR * 0.2,
          "rgba(247, 184, 198, 0.65)",
          "rgba(197, 126, 135, 0.55)",
          "#f2c978"
        );
      }
      ctx.beginPath();
      ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(232, 128, 148, 0.18)";
      ctx.fill();
      ctx.strokeStyle = inkRose;
      ctx.lineWidth = Math.max(1.5, S * 28e-4);
      ctx.stroke();
      ctx.restore();
      const arrowInner = 0.275 * S;
      const arrowOuter = 0.545 * S;
      const corners = [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1]
      ];
      ctx.save();
      ctx.strokeStyle = inkRose;
      ctx.fillStyle = inkRose;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const [sx, sy] of corners) {
        const invSqrt2 = Math.SQRT1_2;
        const x1 = cx + sx * invSqrt2 * arrowInner;
        const y1 = cy + sy * invSqrt2 * arrowInner;
        const x2 = cx + sx * invSqrt2 * arrowOuter;
        const y2 = cy + sy * invSqrt2 * arrowOuter;
        const dirA = Math.atan2(sy, sx);
        ctx.lineWidth = Math.max(1.4, S * 26e-4);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        const headLen = S * 0.024;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - Math.cos(dirA - 0.44) * headLen, y2 - Math.sin(dirA - 0.44) * headLen);
        ctx.lineTo(x2 - Math.cos(dirA + 0.44) * headLen, y2 - Math.sin(dirA + 0.44) * headLen);
        ctx.closePath();
        ctx.fill();
        const tailArcR = S * 0.044;
        ctx.lineWidth = Math.max(1.3, S * 24e-4);
        ctx.beginPath();
        ctx.arc(x1, y1, tailArcR, dirA + Math.PI * 0.26, dirA + Math.PI * 1.74);
        ctx.stroke();
        for (const endA of [dirA + Math.PI * 0.26, dirA + Math.PI * 1.74]) {
          const bx = x1 + Math.cos(endA) * tailArcR;
          const by = y1 + Math.sin(endA) * tailArcR;
          ctx.beginPath();
          ctx.arc(bx, by, Math.max(1.3, S * 26e-4), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
      const minX = world.cfg.baselineMinX * S;
      const maxX = world.cfg.baselineMaxX * S;
      const baseOffset = world.cfg.baselineY2 * S;
      const bandHalf = 0.024 * S;
      const discR = bandHalf * 1.08;
      const drawEndMedallion = (ex, ey) => {
        ctx.beginPath();
        ctx.arc(ex, ey, discR, 0, Math.PI * 2);
        ctx.fillStyle = "#fae5dc";
        ctx.fill();
        ctx.strokeStyle = inkRose;
        ctx.lineWidth = Math.max(1.6, S * 3e-3);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(ex, ey, discR * 0.78, 0, Math.PI * 2);
        ctx.strokeStyle = inkGold;
        ctx.lineWidth = Math.max(1, S * 18e-4);
        ctx.stroke();
        this.drawSakuraFlower(ctx, ex, ey, discR * 0.56, "#f6c2cc", inkRoseSoft, "#f2c86b");
      };
      const drawBaseline = (horizontal, pos) => {
        ctx.save();
        const len = maxX - minX;
        if (horizontal) {
          ctx.fillStyle = "rgba(255, 246, 242, 0.26)";
          ctx.beginPath();
          ctx.roundRect(minX - discR, pos - bandHalf, len + discR * 2, bandHalf * 2, bandHalf);
          ctx.fill();
          ctx.strokeStyle = inkRose;
          ctx.lineWidth = Math.max(1.6, S * 3e-3);
          ctx.beginPath();
          ctx.moveTo(minX, pos - bandHalf);
          ctx.lineTo(maxX, pos - bandHalf);
          ctx.moveTo(minX, pos + bandHalf);
          ctx.lineTo(maxX, pos + bandHalf);
          ctx.stroke();
          drawEndMedallion(minX, pos);
          drawEndMedallion(maxX, pos);
        } else {
          ctx.fillStyle = "rgba(255, 246, 242, 0.26)";
          ctx.beginPath();
          ctx.roundRect(pos - bandHalf, minX - discR, bandHalf * 2, len + discR * 2, bandHalf);
          ctx.fill();
          ctx.strokeStyle = inkRose;
          ctx.lineWidth = Math.max(1.6, S * 3e-3);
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
    render(world, activePlayer, phase, strikerValid, aim, showAimGuide, strikerSkin = "sakura-pearl", canLocalControl = true, coinSet = "sakura-blossom") {
      const { canvasW, canvasH, dpr, outerX, outerY, outerSize, playX, playY, playSize } = this.layout;
      const ctx = this.ctx;
      if (!this.boardCache) {
        this.buildBoardCache(world);
      }
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvasW, canvasH);
      ctx.save();
      ctx.shadowColor = "rgba(136, 78, 96, 0.32)";
      ctx.shadowBlur = Math.max(18, outerSize * 0.042);
      ctx.shadowOffsetY = Math.max(7, outerSize * 0.016);
      this.roundRectPath(ctx, outerX, outerY, outerSize, outerSize, outerSize * 0.056);
      ctx.fillStyle = "#e5b8b4";
      ctx.fill();
      ctx.restore();
      if (this.boardCache) {
        ctx.drawImage(this.boardCache, outerX, outerY, outerSize, outerSize);
      }
      if (phase === "aiming" && canLocalControl) {
        const baseY = playY + (activePlayer === 1 ? world.cfg.baselineY1 : world.cfg.baselineY2) * playSize;
        const minX = playX + world.cfg.baselineMinX * playSize;
        const maxX = playX + world.cfg.baselineMaxX * playSize;
        const pulse = 0.2 + 0.1 * Math.sin(this.time * 3.8);
        ctx.save();
        ctx.strokeStyle = `rgba(255, 184, 206, ${pulse.toFixed(3)})`;
        ctx.lineWidth = Math.max(10, playSize * 0.046);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(minX, baseY);
        ctx.lineTo(maxX, baseY);
        ctx.stroke();
        ctx.restore();
      }
      const striker = world.getStriker();
      if (phase === "aiming" && striker && striker.active) {
        const sx = playX + striker.x * playSize;
        const sy = playY + striker.y * playSize;
        const sr = striker.radius * playSize;
        if (!aim.dragging) {
          if (canLocalControl) {
            const pulse = 0.5 + 0.5 * Math.sin(this.time * 4.2);
            ctx.save();
            ctx.beginPath();
            ctx.arc(sx, sy, sr * (1.22 + pulse * 0.1), 0, Math.PI * 2);
            ctx.strokeStyle = strikerValid ? `rgba(235, 132, 162, ${0.55 + pulse * 0.35})` : `rgba(224, 58, 78, ${0.78 + pulse * 0.22})`;
            ctx.lineWidth = strikerValid ? 2.4 : 3.2;
            ctx.setLineDash(strikerValid ? [5, 5] : []);
            ctx.stroke();
            ctx.setLineDash([]);
            const chevDist = sr * (1.42 + pulse * 0.12);
            const chevSize = Math.max(5, sr * 0.32);
            ctx.strokeStyle = strikerValid ? `rgba(214, 110, 138, ${0.65 + pulse * 0.3})` : "rgba(224, 58, 78, 0.9)";
            ctx.lineWidth = 2.4;
            ctx.lineCap = "round";
            ctx.lineJoin = "round";
            ctx.beginPath();
            ctx.moveTo(sx - chevDist + chevSize * 0.6, sy - chevSize);
            ctx.lineTo(sx - chevDist, sy);
            ctx.lineTo(sx - chevDist + chevSize * 0.6, sy + chevSize);
            ctx.stroke();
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
      this.drawTrail(ctx, playX, playY, playSize);
      for (const p of world.pieces) {
        if (p.kind === "striker") continue;
        if (!p.active && !p.pocketing) continue;
        this.drawPiece(ctx, p, playX, playY, playSize, strikerSkin, coinSet);
      }
      if (striker && (striker.active || striker.pocketing)) {
        this.drawPiece(ctx, striker, playX, playY, playSize, strikerSkin, coinSet);
      }
      this.drawParticles(ctx, playX, playY, playSize);
      ctx.restore();
    }
    drawTrail(ctx, playX, playY, playSize) {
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
    drawAimingOverlay(ctx, world, striker, aim, showAimGuide, strikerSkin) {
      const { playX, playY, playSize } = this.layout;
      const sx = playX + striker.x * playSize;
      const sy = playY + striker.y * playSize;
      const sr = striker.radius * playSize;
      const p = aim.power;
      const strikerDef = getStrikerDef(strikerSkin);
      const ringColor = p < 0.48 ? `rgba(242, 168, 120, ${0.76 + p * 0.22})` : p < 0.82 ? `rgba(238, 118, 146, ${0.84 + p * 0.14})` : `rgba(220, 62, 102, 0.96)`;
      const ringR = sr * (1.22 + p * 1.9);
      ctx.save();
      const glowGrad = ctx.createRadialGradient(sx, sy, sr * 0.9, sx, sy, ringR);
      glowGrad.addColorStop(0, "rgba(255, 224, 232, 0.1)");
      glowGrad.addColorStop(0.75, "rgba(245, 176, 194, 0.24)");
      glowGrad.addColorStop(1, ringColor);
      ctx.beginPath();
      ctx.arc(sx, sy, ringR, 0, Math.PI * 2);
      ctx.fillStyle = glowGrad;
      ctx.fill();
      ctx.strokeStyle = ringColor;
      ctx.lineWidth = 2.6;
      ctx.stroke();
      const pullScreenX = playX + aim.pullX * playSize;
      const pullScreenY = playY + aim.pullY * playSize;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(pullScreenX, pullScreenY);
      ctx.strokeStyle = "rgba(255, 250, 246, 0.9)";
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(pullScreenX, pullScreenY, Math.max(7, sr * 0.36), 0, Math.PI * 2);
      ctx.fillStyle = aim.valid ? ringColor : "rgba(176, 146, 152, 0.78)";
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.2;
      ctx.stroke();
      if (aim.valid) {
        if (showAimGuide) {
          const guideLen = 0.68 * strikerDef.aimMult;
          const guide = world.computeAimGuide(striker.x, striker.y, aim.angle, guideLen);
          const gx = playX + guide.endX * playSize;
          const gy = playY + guide.endY * playSize;
          ctx.beginPath();
          ctx.setLineDash([7, 6]);
          ctx.moveTo(sx + Math.cos(aim.angle) * (sr * 1.05), sy + Math.sin(aim.angle) * (sr * 1.05));
          ctx.lineTo(gx, gy);
          ctx.strokeStyle = "rgba(196, 108, 126, 0.85)";
          ctx.lineWidth = 4.2;
          ctx.lineCap = "round";
          ctx.stroke();
          ctx.beginPath();
          ctx.setLineDash([7, 6]);
          ctx.moveTo(sx + Math.cos(aim.angle) * (sr * 1.05), sy + Math.sin(aim.angle) * (sr * 1.05));
          ctx.lineTo(gx, gy);
          ctx.strokeStyle = "#fff6e8";
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.setLineDash([]);
          const head = Math.max(9, sr * 0.54);
          ctx.beginPath();
          ctx.moveTo(gx, gy);
          ctx.lineTo(gx - Math.cos(aim.angle - 0.45) * head, gy - Math.sin(aim.angle - 0.45) * head);
          ctx.lineTo(gx - Math.cos(aim.angle + 0.45) * head, gy - Math.sin(aim.angle + 0.45) * head);
          ctx.closePath();
          ctx.fillStyle = "#fff4e0";
          ctx.fill();
          ctx.strokeStyle = "#c87386";
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(gx, gy, sr * 0.92, 0, Math.PI * 2);
          ctx.strokeStyle = "rgba(255, 246, 236, 0.88)";
          ctx.lineWidth = 2;
          ctx.stroke();
          if (guide.hitType === "coin" && guide.hitCoinX !== void 0 && guide.hitCoinY !== void 0 && guide.hitCoinDirX !== void 0 && guide.hitCoinDirY !== void 0) {
            const cx = playX + guide.hitCoinX * playSize;
            const cy = playY + guide.hitCoinY * playSize;
            const len = playSize * 0.135 * strikerDef.aimMult;
            ctx.beginPath();
            ctx.setLineDash([4, 4]);
            ctx.moveTo(cx, cy);
            ctx.lineTo(cx + guide.hitCoinDirX * len, cy + guide.hitCoinDirY * len);
            ctx.strokeStyle = "rgba(222, 78, 112, 0.9)";
            ctx.lineWidth = 2.4;
            ctx.stroke();
            ctx.setLineDash([]);
          }
        } else {
          const arrowLen = sr * (1.45 + p * 2.1);
          const ax = sx + Math.cos(aim.angle) * arrowLen;
          const ay = sy + Math.sin(aim.angle) * arrowLen;
          ctx.beginPath();
          ctx.moveTo(sx + Math.cos(aim.angle) * (sr * 1.05), sy + Math.sin(aim.angle) * (sr * 1.05));
          ctx.lineTo(ax, ay);
          ctx.strokeStyle = ringColor;
          ctx.lineWidth = 3.4;
          ctx.lineCap = "round";
          ctx.stroke();
        }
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
        ctx.fillStyle = "rgba(255, 248, 246, 0.95)";
        ctx.fill();
        ctx.strokeStyle = "#d98a9a";
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = "#7b3c4d";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, lx, ly + 0.5);
      }
      ctx.restore();
    }
    drawPiece(ctx, p, playX, playY, playSize, strikerSkin, coinSet) {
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
      if (p.kind === "striker" && !p.pocketing) {
        const sDef = getStrikerDef(strikerSkin);
        const halo = ctx.createRadialGradient(px, py, r * 0.72, px, py, r * 1.52);
        halo.addColorStop(0, sDef.palette.glow);
        halo.addColorStop(0.6, sDef.palette.glow.replace(/[\d.]+\)$/, "0.2)"));
        halo.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.beginPath();
        ctx.arc(px, py, r * 1.52, 0, Math.PI * 2);
        ctx.fillStyle = halo;
        ctx.fill();
      }
      if (!p.pocketing) {
        ctx.beginPath();
        ctx.arc(px + r * 0.13, py + r * 0.18, r * 1.03, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(116, 68, 60, 0.28)";
        ctx.fill();
      }
      ctx.translate(px, py);
      ctx.rotate(p.angle);
      if (p.kind === "striker") {
        this.drawStriker(ctx, r, strikerSkin);
      } else {
        this.drawThemedCoin(ctx, r, p.kind, coinSet);
      }
      ctx.restore();
    }
    drawStarShape(ctx, points, outerR, innerR) {
      ctx.beginPath();
      for (let i = 0; i < points * 2; i++) {
        const rad = i % 2 === 0 ? outerR : innerR;
        const a = i * Math.PI / points - Math.PI / 2;
        if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
    }
    drawThemedCoin(ctx, r, kind, coinSet) {
      const set = getCoinSetDef(coinSet);
      if (kind === "white") {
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
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.75, 0, Math.PI * 2);
        ctx.strokeStyle = c.detail;
        ctx.lineWidth = Math.max(0.9, r * 0.055);
        ctx.stroke();
        if (set.motif === "sakura") {
          this.drawSakuraFlower(ctx, 0, 0, r * 0.46, c.accent, c.detail, c.rim);
        } else if (set.motif === "royal") {
          this.drawStarShape(ctx, 8, r * 0.48, r * 0.24);
          ctx.fillStyle = c.accent;
          ctx.fill();
          ctx.strokeStyle = c.detail;
          ctx.lineWidth = Math.max(0.8, r * 0.045);
          ctx.stroke();
        } else if (set.motif === "jade") {
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
          ctx.strokeStyle = c.detail;
          ctx.lineWidth = Math.max(1.2, r * 0.065);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2);
          ctx.fillStyle = c.rim;
          ctx.fill();
        } else if (set.motif === "neon") {
          ctx.beginPath();
          for (let i = 0; i < 6; i++) {
            const a = i * Math.PI / 3;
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
        } else if (set.motif === "quartz") {
          this.drawStarShape(ctx, 4, r * 0.5, r * 0.18);
          ctx.fillStyle = c.accent;
          ctx.fill();
          ctx.strokeStyle = c.detail;
          ctx.lineWidth = Math.max(0.8, r * 0.045);
          ctx.stroke();
        } else {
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
      } else if (kind === "black") {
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
        if (set.motif === "neon" || set.motif === "celestial") {
          this.drawStarShape(ctx, 4, r * 0.26, r * 0.1);
          ctx.fillStyle = c.rim;
          ctx.fill();
        }
        ctx.beginPath();
        ctx.ellipse(-r * 0.28, -r * 0.3, r * 0.32, r * 0.14, -Math.PI / 4, 0, Math.PI * 2);
        ctx.fillStyle = c.specular;
        ctx.fill();
      } else {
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
        ctx.save();
        const hs = r * 0.44;
        const hg = ctx.createLinearGradient(0, -hs, 0, hs);
        hg.addColorStop(0, q.emblemTop);
        hg.addColorStop(0.5, q.emblemMid);
        hg.addColorStop(1, q.emblemBot);
        if (set.motif === "royal") {
          ctx.beginPath();
          ctx.moveTo(-hs * 0.85, hs * 0.55);
          ctx.lineTo(-hs * 0.95, -hs * 0.35);
          ctx.lineTo(-hs * 0.35, hs * 0.08);
          ctx.lineTo(0, -hs * 0.65);
          ctx.lineTo(hs * 0.35, hs * 0.08);
          ctx.lineTo(hs * 0.95, -hs * 0.35);
          ctx.lineTo(hs * 0.85, hs * 0.55);
          ctx.closePath();
        } else if (set.motif === "neon" || set.motif === "celestial") {
          this.drawStarShape(ctx, 6, hs * 0.95, hs * 0.42);
        } else if (set.motif === "jade") {
          this.drawStarShape(ctx, 8, hs * 0.92, hs * 0.45);
        } else {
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
        ctx.fillStyle = "rgba(255, 255, 255, 0.42)";
        ctx.fill();
      }
    }
    drawStriker(ctx, r, skin) {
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
      ctx.strokeStyle = pal.rim;
      ctx.lineWidth = Math.max(2, r * 0.095);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2);
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = Math.max(1.4, r * 0.065);
      ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI * 2 / 8;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.78, Math.sin(a) * r * 0.78, Math.max(1.6, r * 0.09), 0, Math.PI * 2);
        ctx.fillStyle = i % 2 === 0 ? pal.dot : pal.accent;
        ctx.fill();
        ctx.strokeStyle = pal.rim;
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
      const innerG = ctx.createRadialGradient(-r * 0.16, -r * 0.16, r * 0.04, 0, 0, r * 0.55);
      innerG.addColorStop(0, def.motif === "cyber" ? "#3a4b82" : "#ffffff");
      innerG.addColorStop(0.55, pal.c0);
      innerG.addColorStop(1, pal.c1);
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.54, 0, Math.PI * 2);
      ctx.fillStyle = innerG;
      ctx.fill();
      ctx.save();
      if (def.motif === "sakura") {
        this.drawSakuraFlower(ctx, 0, 0, r * 0.36, "#ffb9cc", "#d97a96", "#f7d58b");
      } else if (def.motif === "crystal") {
        this.drawStarShape(ctx, 4, r * 0.38, r * 0.14);
        ctx.fillStyle = "#f28bb6";
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = Math.max(1, r * 0.045);
        ctx.stroke();
      } else if (def.motif === "lotus") {
        this.drawStarShape(ctx, 8, r * 0.36, r * 0.18);
        ctx.fillStyle = "#39a87c";
        ctx.fill();
        ctx.strokeStyle = "#f7df94";
        ctx.lineWidth = Math.max(1, r * 0.045);
        ctx.stroke();
      } else if (def.motif === "crown") {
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
        ctx.fillStyle = "#e63956";
        ctx.fill();
        ctx.strokeStyle = "#9c6212";
        ctx.lineWidth = Math.max(1, r * 0.045);
        ctx.stroke();
      } else if (def.motif === "cyber") {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3;
          const x = Math.cos(a) * r * 0.34;
          const y = Math.sin(a) * r * 0.34;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = "#48f0ff";
        ctx.lineWidth = Math.max(1.5, r * 0.065);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.12, 0, Math.PI * 2);
        ctx.fillStyle = "#ff52b8";
        ctx.fill();
      } else if (def.motif === "crescent") {
        ctx.beginPath();
        ctx.arc(-r * 0.03, 0, r * 0.3, 0.35, Math.PI * 2 - 0.35);
        ctx.arc(r * 0.09, 0, r * 0.23, Math.PI * 2 - 0.55, 0.55, true);
        ctx.closePath();
        ctx.fillStyle = "#f2cb72";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(r * 0.16, -r * 0.05, r * 0.06, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      } else if (def.motif === "phoenix") {
        this.drawStarShape(ctx, 6, r * 0.38, r * 0.16);
        ctx.fillStyle = "#ff4b3e";
        ctx.fill();
        ctx.strokeStyle = "#ffe894";
        ctx.lineWidth = Math.max(1, r * 0.045);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.12, 0, Math.PI * 2);
        ctx.fillStyle = "#fff5cc";
        ctx.fill();
      }
      ctx.restore();
      ctx.beginPath();
      ctx.ellipse(-r * 0.24, -r * 0.28, r * 0.36, r * 0.17, -Math.PI / 4, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.58)";
      ctx.fill();
    }
    /** Render a crisp high-DPI live showcase of a Striker + Coin Set onto a Shop preview canvas */
    renderCosmeticPreview(targetCanvas, strikerSkin, coinSet, focus) {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = targetCanvas.clientWidth || 280;
      const cssH = targetCanvas.clientHeight || 110;
      if (targetCanvas.width !== Math.round(cssW * dpr) || targetCanvas.height !== Math.round(cssH * dpr)) {
        targetCanvas.width = Math.round(cssW * dpr);
        targetCanvas.height = Math.round(cssH * dpr);
      }
      const ctx = targetCanvas.getContext("2d");
      if (!ctx) return;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      const bg = ctx.createRadialGradient(cssW * 0.5, cssH * 0.5, 10, cssW * 0.5, cssH * 0.5, cssW * 0.6);
      bg.addColorStop(0, "#faecd9");
      bg.addColorStop(1, "#e8cda8");
      ctx.fillStyle = bg;
      this.roundRectPath(ctx, 0, 0, cssW, cssH, 16);
      ctx.fill();
      ctx.strokeStyle = "rgba(197, 126, 135, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(16, cssH * 0.5 - 14);
      ctx.lineTo(cssW - 16, cssH * 0.5 - 14);
      ctx.moveTo(16, cssH * 0.5 + 14);
      ctx.lineTo(cssW - 16, cssH * 0.5 + 14);
      ctx.stroke();
      const drawShadowed = (cx, cy2, r, drawFn) => {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx + r * 0.12, cy2 + r * 0.16, r * 1.03, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(116, 68, 60, 0.25)";
        ctx.fill();
        ctx.translate(cx, cy2);
        drawFn();
        ctx.restore();
      };
      const cy = cssH * 0.5;
      if (focus === "striker") {
        const sDef = getStrikerDef(strikerSkin);
        const sr = Math.min(cssH * 0.36, 36);
        const halo = ctx.createRadialGradient(cssW * 0.5, cy, sr * 0.7, cssW * 0.5, cy, sr * 1.55);
        halo.addColorStop(0, sDef.palette.glow);
        halo.addColorStop(1, "rgba(255,255,255,0)");
        ctx.beginPath();
        ctx.arc(cssW * 0.5, cy, sr * 1.55, 0, Math.PI * 2);
        ctx.fillStyle = halo;
        ctx.fill();
        const cr = sr * 0.64;
        drawShadowed(cssW * 0.22, cy, cr, () => this.drawThemedCoin(ctx, cr, "white", coinSet));
        drawShadowed(cssW * 0.78, cy, cr, () => this.drawThemedCoin(ctx, cr, "black", coinSet));
        drawShadowed(cssW * 0.5, cy, sr, () => this.drawStriker(ctx, sr, strikerSkin));
      } else {
        const cr = Math.min(cssH * 0.31, 31);
        drawShadowed(cssW * 0.24, cy, cr, () => this.drawThemedCoin(ctx, cr, "white", coinSet));
        drawShadowed(cssW * 0.5, cy, cr * 1.06, () => this.drawThemedCoin(ctx, cr * 1.06, "queen", coinSet));
        drawShadowed(cssW * 0.76, cy, cr, () => this.drawThemedCoin(ctx, cr, "black", coinSet));
      }
      ctx.restore();
    }
    drawParticles(ctx, playX, playY, playSize) {
      for (const p of this.particles) {
        const t = p.life / p.maxLife;
        const alpha = Math.max(0, 1 - t);
        const sx = playX + p.x * playSize;
        const sy = playY + p.y * playSize;
        ctx.save();
        ctx.globalAlpha = alpha;
        if (p.kind === "dust") {
          ctx.beginPath();
          ctx.arc(sx, sy, p.size * (0.7 + t * 0.8), 0, Math.PI * 2);
          ctx.fillStyle = p.color;
          ctx.fill();
        } else if (p.kind === "petal") {
          ctx.translate(sx, sy);
          ctx.rotate(t * 4.5 + p.x * 12);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size * 1.1, p.size * 0.55, 0, 0, Math.PI * 2);
          ctx.fillStyle = p.color;
          ctx.fill();
        } else if (p.kind === "ring") {
          const radius = p.size * playSize * (0.45 + t * 0.85);
          ctx.beginPath();
          ctx.arc(sx, sy, radius, 0, Math.PI * 2);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.4, 3.4 * (1 - t));
          ctx.stroke();
        } else {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.2, p.size * (1 - t * 0.5));
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx - p.vx * playSize * 0.032, sy - p.vy * playSize * 0.032);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    roundRectPath(ctx, x, y, w, h, r) {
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
  };

  // src/rules.ts
  var FREESTYLE_POINTS = {
    white: 20,
    black: 10,
    queen: 50,
    foulPenalty: 10,
    targetScore: 120
  };
  function createInitialRulesState(mode) {
    return {
      mode,
      activePlayer: 1,
      p1Score: 0,
      p2Score: 0,
      p1CoinsLeft: 9,
      p2CoinsLeft: 9,
      queenState: "on-board",
      targetScore: FREESTYLE_POINTS.targetScore,
      winner: null,
      winReason: "",
      shotCount: 0,
      foulCount: { 1: 0, 2: 0 },
      lastBanner: mode === "classic" ? "Player 1 (White) breaks!" : mode === "freestyle" ? `First to ${FREESTYLE_POINTS.targetScore} pts wins!` : "Practice Mode \u2014 Test shots freely",
      lastBannerTone: "info"
    };
  }
  function countActiveByKind(pieces, kind) {
    let c = 0;
    for (const p of pieces) {
      if (p.active && p.kind === kind) c++;
    }
    return c;
  }
  function returnCoinToBoard(pieces, kind, cfg) {
    const spot = findOpenReturnSpot(pieces, cfg.coinRadius, cfg);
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
  function evaluateShot(state, pieces, pocketedThisShot, cfg = DEFAULT_PHYSICS_CONFIG) {
    state.shotCount++;
    const player = state.activePlayer;
    const otherPlayer = player === 1 ? 2 : 1;
    const strikerPocketed = pocketedThisShot.includes("striker");
    const queenPocketed = pocketedThisShot.includes("queen");
    const whitesPocketed = pocketedThisShot.filter((k) => k === "white").length;
    const blacksPocketed = pocketedThisShot.filter((k) => k === "black").length;
    if (state.mode === "practice") {
      const coins = whitesPocketed + blacksPocketed;
      if (queenPocketed) {
        state.queenState = "covered-p1";
        state.p1Score += 50;
      }
      state.p1Score += whitesPocketed * 20 + blacksPocketed * 10;
      state.p1CoinsLeft = countActiveByKind(pieces, "white");
      state.p2CoinsLeft = countActiveByKind(pieces, "black");
      let banner2 = "Nice shot! Line up your next flick.";
      let bannerTone2 = "info";
      if (strikerPocketed) {
        banner2 = "Striker pocketed! Resetting striker.";
        bannerTone2 = "foul";
      } else if (queenPocketed) {
        banner2 = "Queen pocketed!";
        bannerTone2 = "queen";
      } else if (coins > 0) {
        banner2 = coins > 1 ? `Double pocket! +${coins} coins` : "Clean pocket!";
        bannerTone2 = "gold";
      }
      state.lastBanner = banner2;
      state.lastBannerTone = bannerTone2;
      return {
        keepTurn: true,
        foul: strikerPocketed,
        queenCovered: queenPocketed,
        queenReturned: false,
        banner: banner2,
        bannerTone: bannerTone2
      };
    }
    if (state.mode === "classic") {
      const ownKind = player === 1 ? "white" : "black";
      const ownPocketed = player === 1 ? whitesPocketed : blacksPocketed;
      const oppPocketed = player === 1 ? blacksPocketed : whitesPocketed;
      const wasPendingOwnQueen2 = player === 1 && state.queenState === "pending-p1" || player === 2 && state.queenState === "pending-p2";
      let keepTurn2 = false;
      let queenCovered2 = false;
      let queenReturned2 = false;
      let banner2 = "";
      let bannerTone2 = "info";
      if (strikerPocketed) {
        state.foulCount[player]++;
        if (queenPocketed || wasPendingOwnQueen2) {
          returnCoinToBoard(pieces, "queen", cfg);
          state.queenState = "on-board";
          queenReturned2 = true;
        }
        const currentlyActiveOwn = countActiveByKind(pieces, ownKind);
        if (currentlyActiveOwn < 9) {
          returnCoinToBoard(pieces, ownKind, cfg);
        }
        keepTurn2 = false;
        banner2 = queenReturned2 ? `Player ${player} Foul! Queen & penalty coin returned.` : `Player ${player} Striker Foul! Penalty coin returned.`;
        bannerTone2 = "foul";
      } else {
        if (wasPendingOwnQueen2) {
          if (ownPocketed > 0) {
            state.queenState = player === 1 ? "covered-p1" : "covered-p2";
            queenCovered2 = true;
            keepTurn2 = true;
            banner2 = `Player ${player} covered the Queen!`;
            bannerTone2 = "queen";
          } else {
            returnCoinToBoard(pieces, "queen", cfg);
            state.queenState = "on-board";
            queenReturned2 = true;
            keepTurn2 = false;
            banner2 = `Queen not covered \u2014 returned to center!`;
            bannerTone2 = "foul";
          }
        } else if (queenPocketed) {
          if (ownPocketed > 0) {
            state.queenState = player === 1 ? "covered-p1" : "covered-p2";
            queenCovered2 = true;
            keepTurn2 = true;
            banner2 = `Queen pocketed & covered! Bonus turn!`;
            bannerTone2 = "queen";
          } else {
            state.queenState = player === 1 ? "pending-p1" : "pending-p2";
            keepTurn2 = true;
            banner2 = `Queen pocketed! Pocket your coin next to cover.`;
            bannerTone2 = "queen";
          }
        } else if (ownPocketed > 0) {
          keepTurn2 = true;
          banner2 = ownPocketed > 1 ? `Player ${player} pocketed ${ownPocketed} coins! Bonus turn!` : `Player ${player} scores! Shoot again.`;
          bannerTone2 = "gold";
        } else if (oppPocketed > 0) {
          keepTurn2 = false;
          banner2 = `Pocketed opponent's coin \u2014 Player ${otherPlayer}'s turn.`;
          bannerTone2 = "info";
        } else {
          keepTurn2 = false;
          banner2 = `Player ${otherPlayer}'s turn.`;
          bannerTone2 = "info";
        }
      }
      state.p1CoinsLeft = countActiveByKind(pieces, "white");
      state.p2CoinsLeft = countActiveByKind(pieces, "black");
      if (state.queenState === "on-board") {
        if (state.p1CoinsLeft === 0 && player === 1) {
          returnCoinToBoard(pieces, "white", cfg);
          state.p1CoinsLeft = countActiveByKind(pieces, "white");
          keepTurn2 = false;
          banner2 = "Must pocket Queen before your final coin! 1 coin returned.";
          bannerTone2 = "foul";
        } else if (state.p2CoinsLeft === 0 && player === 2) {
          returnCoinToBoard(pieces, "black", cfg);
          state.p2CoinsLeft = countActiveByKind(pieces, "black");
          keepTurn2 = false;
          banner2 = "Must pocket Queen before your final coin! 1 coin returned.";
          bannerTone2 = "foul";
        }
      }
      state.p1Score = 9 - state.p1CoinsLeft + (state.queenState === "covered-p1" ? 3 : 0);
      state.p2Score = 9 - state.p2CoinsLeft + (state.queenState === "covered-p2" ? 3 : 0);
      const queenResolved = state.queenState === "covered-p1" || state.queenState === "covered-p2";
      if (queenResolved) {
        if (state.p1CoinsLeft === 0) {
          state.winner = 1;
          state.winReason = "Cleared all White coins!";
        } else if (state.p2CoinsLeft === 0) {
          state.winner = 2;
          state.winReason = "Cleared all Black coins!";
        }
      } else if (state.p1CoinsLeft === 0 && state.queenState === "pending-p1") {
        returnCoinToBoard(pieces, "white", cfg);
        state.p1CoinsLeft = countActiveByKind(pieces, "white");
      } else if (state.p2CoinsLeft === 0 && state.queenState === "pending-p2") {
        returnCoinToBoard(pieces, "black", cfg);
        state.p2CoinsLeft = countActiveByKind(pieces, "black");
      }
      if (!state.winner && !keepTurn2) {
        state.activePlayer = otherPlayer;
      }
      state.lastBanner = banner2;
      state.lastBannerTone = bannerTone2;
      return {
        keepTurn: keepTurn2,
        foul: strikerPocketed,
        queenCovered: queenCovered2,
        queenReturned: queenReturned2,
        banner: banner2,
        bannerTone: bannerTone2
      };
    }
    const totalCoinsPocketed = whitesPocketed + blacksPocketed;
    const shotCoinPoints = whitesPocketed * FREESTYLE_POINTS.white + blacksPocketed * FREESTYLE_POINTS.black;
    const wasPendingOwnQueen = player === 1 && state.queenState === "pending-p1" || player === 2 && state.queenState === "pending-p2";
    let keepTurn = false;
    let queenCovered = false;
    let queenReturned = false;
    let banner = "";
    let bannerTone = "info";
    const addScore = (p, delta) => {
      if (p === 1) state.p1Score = Math.max(0, state.p1Score + delta);
      else state.p2Score = Math.max(0, state.p2Score + delta);
    };
    if (strikerPocketed) {
      state.foulCount[player]++;
      addScore(player, -FREESTYLE_POINTS.foulPenalty);
      if (queenPocketed || wasPendingOwnQueen) {
        returnCoinToBoard(pieces, "queen", cfg);
        state.queenState = "on-board";
        queenReturned = true;
      }
      keepTurn = false;
      banner = `Player ${player} Foul! -${FREESTYLE_POINTS.foulPenalty} pts.`;
      bannerTone = "foul";
    } else {
      addScore(player, shotCoinPoints);
      if (wasPendingOwnQueen) {
        if (totalCoinsPocketed > 0) {
          state.queenState = player === 1 ? "covered-p1" : "covered-p2";
          addScore(player, FREESTYLE_POINTS.queen);
          queenCovered = true;
          keepTurn = true;
          banner = `Queen covered! +${FREESTYLE_POINTS.queen + shotCoinPoints} pts!`;
          bannerTone = "queen";
        } else {
          returnCoinToBoard(pieces, "queen", cfg);
          state.queenState = "on-board";
          queenReturned = true;
          keepTurn = false;
          banner = `Queen not covered \u2014 returned to center!`;
          bannerTone = "foul";
        }
      } else if (queenPocketed) {
        if (totalCoinsPocketed > 0) {
          state.queenState = player === 1 ? "covered-p1" : "covered-p2";
          addScore(player, FREESTYLE_POINTS.queen);
          queenCovered = true;
          keepTurn = true;
          banner = `Queen covered! +${FREESTYLE_POINTS.queen + shotCoinPoints} pts!`;
          bannerTone = "queen";
        } else {
          state.queenState = player === 1 ? "pending-p1" : "pending-p2";
          keepTurn = true;
          banner = `Queen pocketed! Sink any coin next for +${FREESTYLE_POINTS.queen} pts.`;
          bannerTone = "queen";
        }
      } else if (totalCoinsPocketed > 0) {
        keepTurn = true;
        banner = `Player ${player} +${shotCoinPoints} pts! Shoot again.`;
        bannerTone = "gold";
      } else {
        keepTurn = false;
        banner = `Player ${otherPlayer}'s turn.`;
        bannerTone = "info";
      }
    }
    state.p1CoinsLeft = countActiveByKind(pieces, "white");
    state.p2CoinsLeft = countActiveByKind(pieces, "black");
    const anyCoinsLeft = state.p1CoinsLeft + state.p2CoinsLeft + (state.queenState === "on-board" ? 1 : 0) > 0;
    if (state.p1Score >= state.targetScore) {
      state.winner = 1;
      state.winReason = `Reached ${state.p1Score} points!`;
    } else if (state.p2Score >= state.targetScore) {
      state.winner = 2;
      state.winReason = `Reached ${state.p2Score} points!`;
    } else if (!anyCoinsLeft && !state.queenState.startsWith("pending")) {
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
      bannerTone
    };
  }

  // src/voice.ts
  var RTC_CONFIG = {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" }
    ]
  };
  var CarromVoiceChat = class {
    callbacks;
    pc = null;
    localStream = null;
    remoteStream = null;
    remoteAudioEl = null;
    audioCtx = null;
    localAnalyser = null;
    remoteAnalyser = null;
    vadInterval = null;
    pendingCandidates = [];
    active = false;
    micOn = false;
    localSpeaking = false;
    remoteMicOn = false;
    remoteSpeaking = false;
    connected = false;
    statusText = "Voice Off";
    isInitiator = false;
    constructor(callbacks) {
      this.callbacks = callbacks;
    }
    isSupported() {
      return typeof window !== "undefined" && typeof RTCPeerConnection !== "undefined" && Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    }
    getSnapshot() {
      return {
        supported: this.isSupported(),
        connected: this.connected,
        micOn: this.micOn,
        localSpeaking: this.localSpeaking,
        remoteMicOn: this.remoteMicOn,
        remoteSpeaking: this.remoteSpeaking,
        statusText: this.statusText
      };
    }
    emitState() {
      this.callbacks.onStateChange(this.getSnapshot());
    }
    /** Enable voice session for an active human multiplayer room/match */
    setSessionActive(active, isInitiator = true) {
      if (!active) {
        this.stop();
        return;
      }
      this.active = true;
      this.isInitiator = isInitiator;
      this.statusText = this.micOn ? "Mic Live" : "Voice Ready";
      this.emitState();
    }
    /** Toggle local microphone on/off (requests permission on first activation) */
    async toggleMic() {
      if (!this.active) {
        this.callbacks.onToast?.("Voice chat is available in Online & Friend Rooms.");
        return false;
      }
      if (!this.isSupported()) {
        this.statusText = "Voice Unsupported";
        this.emitState();
        this.callbacks.onToast?.("Voice chat is not supported in this browser.", true);
        return false;
      }
      if (this.localStream) {
        this.micOn = !this.micOn;
        for (const track of this.localStream.getAudioTracks()) {
          track.enabled = this.micOn;
        }
        if (!this.micOn) this.localSpeaking = false;
        this.statusText = this.micOn ? this.connected ? "Voice Live" : "Mic On" : "Mic Muted";
        this.callbacks.sendSignal({ kind: "state", micOn: this.micOn, speaking: false });
        this.emitState();
        return this.micOn;
      }
      this.statusText = "Requesting Mic...";
      this.emitState();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          },
          video: false
        });
        if (!this.active) {
          stream.getTracks().forEach((t) => t.stop());
          return false;
        }
        this.localStream = stream;
        this.micOn = true;
        this.setupLocalAnalyser(stream);
        this.ensurePeerConnection();
        if (this.pc) {
          for (const track of stream.getAudioTracks()) {
            track.enabled = true;
            this.pc.addTrack(track, stream);
          }
          await this.createAndSendOffer();
        }
        this.statusText = this.connected ? "Voice Live" : "Mic On";
        this.callbacks.sendSignal({ kind: "state", micOn: true, speaking: false });
        this.emitState();
        return true;
      } catch {
        this.micOn = false;
        this.statusText = "Mic Denied";
        this.emitState();
        this.callbacks.onToast?.("Microphone permission denied or unavailable.", true);
        return false;
      }
    }
    /** Handle incoming WebRTC signal from CarromNetworkClient */
    async handleSignal(payload) {
      if (!this.active || !payload) return;
      if (payload.kind === "state") {
        if (typeof payload.micOn === "boolean") this.remoteMicOn = payload.micOn;
        if (typeof payload.speaking === "boolean") this.remoteSpeaking = payload.speaking;
        if (!this.remoteMicOn) this.remoteSpeaking = false;
        this.emitState();
        return;
      }
      if (typeof RTCPeerConnection === "undefined") return;
      try {
        if (payload.kind === "offer" && payload.sdp) {
          this.ensurePeerConnection();
          if (!this.pc) return;
          if (this.pc.signalingState !== "stable") {
            if (this.isInitiator) return;
            await this.pc.setLocalDescription({ type: "rollback" });
          }
          await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          await this.flushPendingCandidates();
          const answer = await this.pc.createAnswer();
          await this.pc.setLocalDescription(answer);
          this.callbacks.sendSignal({
            kind: "answer",
            sdp: this.pc.localDescription?.toJSON() || answer
          });
        } else if (payload.kind === "answer" && payload.sdp && this.pc) {
          if (this.pc.signalingState === "have-local-offer") {
            await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            await this.flushPendingCandidates();
          }
        } else if (payload.kind === "ice" && payload.candidate) {
          if (this.pc && this.pc.remoteDescription) {
            await this.pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
          } else {
            this.pendingCandidates.push(payload.candidate);
          }
        }
      } catch {
      }
    }
    ensurePeerConnection() {
      if (this.pc || typeof RTCPeerConnection === "undefined") return;
      const pc = new RTCPeerConnection(RTC_CONFIG);
      this.pc = pc;
      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          this.callbacks.sendSignal({
            kind: "ice",
            candidate: ev.candidate.toJSON()
          });
        }
      };
      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        this.connected = st === "connected";
        if (st === "connected") {
          this.statusText = this.micOn ? "Voice Live" : "Listening";
        } else if (st === "connecting") {
          this.statusText = "Connecting...";
        } else if (st === "disconnected" || st === "failed" || st === "closed") {
          this.connected = false;
          this.remoteSpeaking = false;
          this.statusText = this.micOn ? "Mic On" : "Voice Ready";
        }
        this.emitState();
      };
      pc.ontrack = (ev) => {
        const stream = ev.streams[0] || new MediaStream([ev.track]);
        this.remoteStream = stream;
        this.attachRemoteAudio(stream);
        this.setupRemoteAnalyser(stream);
        this.remoteMicOn = true;
        this.emitState();
      };
      this.startVadLoop();
    }
    async createAndSendOffer() {
      if (!this.pc) return;
      try {
        const offer = await this.pc.createOffer({ offerToReceiveAudio: true });
        await this.pc.setLocalDescription(offer);
        this.callbacks.sendSignal({
          kind: "offer",
          sdp: this.pc.localDescription?.toJSON() || offer
        });
      } catch {
      }
    }
    async flushPendingCandidates() {
      if (!this.pc || !this.pc.remoteDescription) return;
      const queued = this.pendingCandidates.splice(0);
      for (const c of queued) {
        try {
          await this.pc.addIceCandidate(new RTCIceCandidate(c));
        } catch {
        }
      }
    }
    attachRemoteAudio(stream) {
      if (!this.remoteAudioEl) {
        const audio = document.createElement("audio");
        audio.autoplay = true;
        audio.setAttribute("playsinline", "true");
        audio.volume = 0.9;
        audio.style.display = "none";
        document.body.appendChild(audio);
        this.remoteAudioEl = audio;
      }
      this.remoteAudioEl.srcObject = stream;
      this.remoteAudioEl.play().catch(() => {
      });
    }
    ensureAudioCtx() {
      if (typeof window === "undefined") return null;
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return null;
      if (!this.audioCtx) {
        try {
          this.audioCtx = new Ctor();
        } catch {
          return null;
        }
      }
      if (this.audioCtx.state === "suspended") {
        this.audioCtx.resume().catch(() => {
        });
      }
      return this.audioCtx;
    }
    setupLocalAnalyser(stream) {
      const ctx = this.ensureAudioCtx();
      if (!ctx) return;
      try {
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        this.localAnalyser = analyser;
      } catch {
        this.localAnalyser = null;
      }
    }
    setupRemoteAnalyser(stream) {
      const ctx = this.ensureAudioCtx();
      if (!ctx) return;
      try {
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        this.remoteAnalyser = analyser;
      } catch {
        this.remoteAnalyser = null;
      }
    }
    measureRms(analyser) {
      if (!analyser) return 0;
      const data = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        const v = (data[i] - 128) / 128;
        sum += v * v;
      }
      return Math.sqrt(sum / data.length);
    }
    startVadLoop() {
      if (this.vadInterval !== null) return;
      this.vadInterval = window.setInterval(() => {
        if (!this.active) return;
        const nextLocal = this.micOn && this.measureRms(this.localAnalyser) > 0.032;
        const nextRemote = this.remoteAnalyser ? this.measureRms(this.remoteAnalyser) > 0.025 : this.remoteSpeaking;
        if (nextLocal !== this.localSpeaking || nextRemote !== this.remoteSpeaking) {
          const localChanged = nextLocal !== this.localSpeaking;
          this.localSpeaking = nextLocal;
          this.remoteSpeaking = nextRemote;
          if (localChanged) {
            this.callbacks.sendSignal({
              kind: "state",
              micOn: this.micOn,
              speaking: this.localSpeaking
            });
          }
          this.emitState();
        }
      }, 140);
    }
    /** Cleanly close WebRTC, release mic tracks, and reset state */
    stop() {
      this.active = false;
      this.connected = false;
      this.micOn = false;
      this.localSpeaking = false;
      this.remoteMicOn = false;
      this.remoteSpeaking = false;
      this.statusText = "Voice Off";
      this.pendingCandidates = [];
      if (this.vadInterval !== null) {
        window.clearInterval(this.vadInterval);
        this.vadInterval = null;
      }
      if (this.localStream) {
        for (const t of this.localStream.getTracks()) {
          try {
            t.stop();
          } catch {
          }
        }
        this.localStream = null;
      }
      if (this.remoteStream) {
        for (const t of this.remoteStream.getTracks()) {
          try {
            t.stop();
          } catch {
          }
        }
        this.remoteStream = null;
      }
      if (this.remoteAudioEl) {
        this.remoteAudioEl.pause();
        this.remoteAudioEl.srcObject = null;
        this.remoteAudioEl.remove();
        this.remoteAudioEl = null;
      }
      if (this.pc) {
        try {
          this.pc.ontrack = null;
          this.pc.onicecandidate = null;
          this.pc.onconnectionstatechange = null;
          this.pc.close();
        } catch {
        }
        this.pc = null;
      }
      this.localAnalyser = null;
      this.remoteAnalyser = null;
      if (this.audioCtx) {
        this.audioCtx.close().catch(() => {
        });
        this.audioCtx = null;
      }
      this.emitState();
    }
  };

  // src/main.ts
  var DEFAULT_PROFILE = {
    name: "SAKURA_DUO",
    avatar: "assets/avatar_boy.png",
    level: 24,
    xp: 1400,
    xpToNext: 2200,
    coins: 3500,
    gems: 80,
    trophies: 1420,
    strikerSkin: "sakura-pearl",
    coinSet: "sakura-blossom",
    unlockedStrikers: ["sakura-pearl"],
    unlockedCoinSets: ["sakura-blossom"],
    dailyClaimedDate: ""
  };
  var DEFAULT_SETTINGS = {
    aimGuide: true,
    sfxMuted: false,
    musicEnabled: true,
    musicVolume: 0.65,
    lastMode: "classic",
    p1Wins: 0,
    p2Wins: 0,
    bestFreestyle: 0,
    profile: { ...DEFAULT_PROFILE },
    friends: DEFAULT_FRIENDS.map((f) => ({ ...f })),
    friendRequests: DEFAULT_FRIEND_REQUESTS.map((r) => ({ ...r }))
  };
  function getLeagueName(trophies) {
    if (trophies >= 2200) return "SAKURA MASTER";
    if (trophies >= 1700) return "GRAND LEAGUE I";
    if (trophies >= 1350) return "PRO LEAGUE III";
    if (trophies >= 900) return "SILVER LEAGUE II";
    return "BRONZE LEAGUE I";
  }
  function formatNum(n) {
    return n.toLocaleString("en-US");
  }
  var CarromDuoGame = class {
    world;
    previewWorld;
    renderer;
    previewRenderer;
    audio;
    net;
    voice;
    rules;
    settings = {
      ...DEFAULT_SETTINGS,
      profile: {
        ...DEFAULT_PROFILE,
        unlockedStrikers: [...DEFAULT_PROFILE.unlockedStrikers],
        unlockedCoinSets: [...DEFAULT_PROFILE.unlockedCoinSets]
      }
    };
    uiScreen = "title";
    selectedMode = "classic";
    matchType = "local";
    phase = "aiming";
    paused = false;
    // Shop UI state
    shopTab = "strikers";
    shopPreviewStriker = "sakura-pearl";
    shopPreviewCoinSet = "sakura-blossom";
    shopFeedback = { text: "", tone: "" };
    // Friends List UI state
    friendsTab = "friends";
    friendsSearchQuery = "";
    friendsFeedback = { text: "", tone: "" };
    accumulator = 0;
    settleTimer = 0;
    lastRafTime = 0;
    pocketedThisShot = [];
    turnSeq = 0;
    // Online / AI turn timer & AI state
    turnTimer = 15;
    turnDuration = 15;
    aiPendingPlan = null;
    aiThinkTimer = 0;
    aiSlideStartX = 0.5;
    aiSlideProgress = 0;
    mmCountdown = 0;
    mmFoundPending = false;
    opponentInfo = {
      name: "PLAYER 2",
      avatar: "assets/avatar_girl.png",
      level: 22,
      isBot: false
    };
    // Direct striker touch-and-drag state (no bottom slider!)
    aim = {
      dragging: false,
      pullX: 0.5,
      pullY: 0.828,
      angle: -Math.PI / 2,
      power: 0,
      valid: false
    };
    dragMode = "none";
    dragStartBoard = { x: 0, y: 0 };
    activePointerId = null;
    lastStrikerSendMs = 0;
    bannerTimeout = null;
    chatTimeouts = { 1: null, 2: null };
    // DOM Elements
    canvas;
    previewCanvas;
    stage;
    homeScreen;
    mmScreen;
    friendsScreen;
    friendsListScreen;
    gameoverScreen;
    eventBanner;
    practiceBar;
    chatDrawer;
    infoModal;
    modalCard;
    powerFill;
    constructor() {
      this.canvas = document.getElementById("game-canvas");
      this.previewCanvas = document.getElementById("preview-canvas");
      this.stage = document.getElementById("board-stage");
      this.homeScreen = document.getElementById("home-screen");
      this.mmScreen = document.getElementById("matchmaking-screen");
      this.friendsScreen = document.getElementById("friends-screen");
      this.friendsListScreen = document.getElementById("friends-list-screen");
      this.gameoverScreen = document.getElementById("gameover-screen");
      this.eventBanner = document.getElementById("event-banner");
      this.practiceBar = document.getElementById("practice-bar");
      this.chatDrawer = document.getElementById("chat-drawer");
      this.infoModal = document.getElementById("info-modal");
      this.modalCard = document.getElementById("modal-card");
      this.powerFill = document.getElementById("power-fill");
      this.world = new CarromPhysicsWorld(DEFAULT_PHYSICS_CONFIG);
      this.previewWorld = new CarromPhysicsWorld(DEFAULT_PHYSICS_CONFIG);
      this.renderer = new CarromRenderer(this.canvas);
      this.previewRenderer = new CarromRenderer(this.previewCanvas);
      this.audio = new CarromAudio({
        sfxMuted: DEFAULT_SETTINGS.sfxMuted,
        musicEnabled: DEFAULT_SETTINGS.musicEnabled,
        musicVolume: DEFAULT_SETTINGS.musicVolume
      });
      this.rules = createInitialRulesState("classic");
      this.world.resetRack();
      this.previewWorld.resetRack();
      this.voice = new CarromVoiceChat({
        sendSignal: (payload) => {
          this.net.sendVoiceSignal(payload);
        },
        onStateChange: (snap) => {
          this.updateVoiceUI(snap);
        },
        onToast: (msg, isErr) => {
          if (this.uiScreen === "playing") {
            this.showBanner(msg, isErr ? "foul" : "info");
          } else if (this.uiScreen === "friends") {
            this.setText("fr-status", msg);
          }
        }
      });
      this.net = new CarromNetworkClient({
        onStatus: (msg) => {
          this.setText("mm-status", msg);
          this.setText("fr-status", msg);
        },
        onRoomCreated: (code) => {
          this.setText("fr-room-code", code);
          this.updateFriendsLobbyUI();
        },
        onRoomJoined: (code, localPlayer, opp) => {
          this.opponentInfo = opp;
          this.setText("fr-room-code", code);
          this.setText("fr-status", `${opp.name} joined! Both tap READY to start.`);
          this.audio.playChatPop();
          this.voice.setSessionActive(true, localPlayer === 1);
          this.updateFriendsLobbyUI();
        },
        onOpponentReady: (ready) => {
          this.setText("fr-p2-ready", ready ? "READY!" : "NOT READY");
        },
        onMatchFound: (localPlayer, opp, mode, isBot) => {
          this.opponentInfo = opp;
          this.selectedMode = mode;
          this.mmFoundPending = true;
          this.mmCountdown = 0.35;
          this.audio.playChatPop();
          if (!isBot) {
            this.voice.setSessionActive(true, localPlayer === 1);
          } else {
            this.voice.stop();
          }
          this.renderMatchmakingFound(opp, isBot);
        },
        onRemoteStrikerMove: (x) => {
          if (this.uiScreen === "playing" && this.phase === "aiming" && !this.canLocalPlayerAct()) {
            this.setStrikerPosition(x, false);
          }
        },
        onRemoteShot: (shot) => {
          this.applyRemoteShot(shot);
        },
        onStateSync: (sync) => {
          this.applyStateSync(sync);
        },
        onChat: (sender, text) => {
          if (this.net.opponentIsBot) return;
          this.showChatBubble(sender, text);
        },
        onVoiceSignal: (payload) => {
          this.voice.handleSignal(payload);
        },
        onRematchRequest: () => {
          this.showBanner(`${this.opponentInfo.name} wants a Rematch!`, "gold");
          const btn = document.getElementById("btn-rematch");
          if (btn) btn.textContent = "\u2713 ACCEPT REMATCH";
        },
        onRematchStart: () => {
          this.startMatch(this.selectedMode, this.matchType);
        },
        onOpponentLeft: () => {
          this.voice.stop();
          if (this.uiScreen === "playing") {
            this.showBanner("Opponent disconnected \u2014 continuing vs AI!", "foul");
            this.net.opponentIsBot = true;
            this.opponentInfo.isBot = true;
            this.updateVoiceUI(this.voice.getSnapshot());
            this.scheduleAiIfNeeded();
          } else if (this.uiScreen === "friends") {
            this.setText("fr-status", "Friend left the room.");
            this.updateFriendsLobbyUI();
          }
        }
      });
      this.bindUI();
      this.bindCanvasInput();
      this.handleResize();
      window.addEventListener("resize", () => this.handleResize());
      window.addEventListener("beforeunload", () => this.voice.stop());
      this.updateProfileUI();
      this.updateFriendsBadge();
      this.updateVoiceUI(this.voice.getSnapshot());
      this.registerWindowHandle();
      this.initAsync();
      this.lastRafTime = performance.now();
      requestAnimationFrame((t) => this.loop(t));
    }
    setText(id, val) {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    }
    migrateStrikerId(raw) {
      if (raw === "rose-gold") return "rose-quartz";
      if (raw === "lavender-star") return "celestial-pearl";
      const valid = STRIKER_CATALOG.find((s) => s.id === raw);
      return valid ? valid.id : "sakura-pearl";
    }
    migrateCoinSetId(raw) {
      const valid = COIN_SET_CATALOG.find((c) => c.id === raw);
      return valid ? valid.id : "sakura-blossom";
    }
    async initAsync() {
      await this.audio.preload();
      try {
        const loaded = await loadState("carrom_duo_v2", DEFAULT_SETTINGS);
        const rawProf = loaded.profile || {};
        const strikerSkin = this.migrateStrikerId(rawProf.strikerSkin);
        const coinSet = this.migrateCoinSetId(rawProf.coinSet);
        const rawStrikers = Array.isArray(rawProf.unlockedStrikers) ? rawProf.unlockedStrikers.map((id) => this.migrateStrikerId(id)) : [];
        const unlockedStrikers = Array.from(
          /* @__PURE__ */ new Set(["sakura-pearl", strikerSkin, ...rawStrikers])
        );
        const rawCoinSets = Array.isArray(rawProf.unlockedCoinSets) ? rawProf.unlockedCoinSets.map((id) => this.migrateCoinSetId(id)) : [];
        const unlockedCoinSets = Array.from(
          /* @__PURE__ */ new Set(["sakura-blossom", coinSet, ...rawCoinSets])
        );
        const legacyMuted = typeof loaded.muted === "boolean" ? loaded.muted : false;
        const sfxMuted = typeof loaded.sfxMuted === "boolean" ? loaded.sfxMuted : legacyMuted;
        const musicEnabled = typeof loaded.musicEnabled === "boolean" ? loaded.musicEnabled : !legacyMuted;
        const musicVolume = typeof loaded.musicVolume === "number" && Number.isFinite(loaded.musicVolume) ? Math.min(1, Math.max(0, loaded.musicVolume)) : DEFAULT_SETTINGS.musicVolume;
        const loadedFriends = Array.isArray(loaded.friends) ? loaded.friends.filter((f) => Boolean(f && typeof f.name === "string")) : DEFAULT_FRIENDS.map((f) => ({ ...f }));
        const loadedRequests = Array.isArray(loaded.friendRequests) ? loaded.friendRequests.filter((r) => Boolean(r && typeof r.name === "string")) : DEFAULT_FRIEND_REQUESTS.map((r) => ({ ...r }));
        this.settings = {
          ...DEFAULT_SETTINGS,
          ...loaded,
          sfxMuted,
          musicEnabled,
          musicVolume,
          friends: loadedFriends,
          friendRequests: loadedRequests,
          profile: {
            ...DEFAULT_PROFILE,
            ...rawProf,
            coins: Number.isFinite(rawProf.coins) ? Math.max(0, Number(rawProf.coins)) : DEFAULT_PROFILE.coins,
            gems: Number.isFinite(rawProf.gems) ? Math.max(0, Number(rawProf.gems)) : DEFAULT_PROFILE.gems,
            strikerSkin,
            coinSet,
            unlockedStrikers,
            unlockedCoinSets
          }
        };
        this.shopPreviewStriker = strikerSkin;
        this.shopPreviewCoinSet = coinSet;
        this.selectedMode = this.settings.lastMode || "classic";
        this.audio.applySettings({
          sfxMuted: this.settings.sfxMuted,
          musicEnabled: this.settings.musicEnabled,
          musicVolume: this.settings.musicVolume
        });
        this.updateProfileUI();
        this.updateToggleLabels();
        this.updateFriendsBadge();
      } catch {
      }
    }
    persistSettings() {
      saveState("carrom_duo_v2", this.settings).catch(() => {
      });
    }
    handleResize() {
      const rect = this.stage.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        this.renderer.resize(rect.width, rect.height);
      }
      const preRect = this.previewCanvas.parentElement?.getBoundingClientRect();
      if (preRect && preRect.width > 0 && preRect.height > 0) {
        this.previewRenderer.resize(preRect.width, preRect.height);
      }
    }
    clearChatBubbles() {
      for (const pid of [1, 2]) {
        const el = document.getElementById(pid === 1 ? "chat-bubble-p1" : "chat-bubble-p2");
        el?.classList.remove("show");
        if (this.chatTimeouts[pid] !== null) {
          window.clearTimeout(this.chatTimeouts[pid]);
          this.chatTimeouts[pid] = null;
        }
      }
    }
    showScreen(next) {
      this.uiScreen = next;
      const isPlaying = next === "playing";
      document.body.classList.toggle("on-menu", !isPlaying);
      this.homeScreen.classList.toggle("hidden", next !== "title");
      this.mmScreen.classList.toggle("hidden", next !== "matchmaking");
      this.friendsScreen.classList.toggle("hidden", next !== "friends");
      this.friendsListScreen.classList.toggle("hidden", next !== "friends-list");
      this.gameoverScreen.classList.toggle("hidden", next !== "gameover");
      this.chatDrawer.classList.add("hidden");
      if (!isPlaying) {
        this.clearChatBubbles();
      }
      this.updateVoiceUI(this.voice.getSnapshot());
      this.handleResize();
    }
    bindUI() {
      document.getElementById("btn-play-online")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.openMatchmaking();
      });
      document.getElementById("btn-play-friends")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.openFriendsRoom();
      });
      document.getElementById("btn-play-ai")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.voice.stop();
        this.net.cancel();
        this.opponentInfo = {
          name: "SAKURA BOT",
          avatar: "assets/avatar_bot.png",
          level: Math.max(10, this.settings.profile.level + 2),
          isBot: true
        };
        this.startMatch(this.selectedMode === "practice" ? "classic" : this.selectedMode, "ai");
      });
      document.getElementById("btn-pass-play")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.voice.stop();
        this.net.cancel();
        this.opponentInfo = {
          name: "PLAYER 2",
          avatar: "assets/avatar_girl.png",
          level: this.settings.profile.level,
          isBot: false
        };
        this.startMatch(this.selectedMode === "practice" ? "classic" : this.selectedMode, "local");
      });
      document.getElementById("btn-claim-daily")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playVictory();
        const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
        if (this.settings.profile.dailyClaimedDate === today) return;
        this.settings.profile.dailyClaimedDate = today;
        this.settings.profile.coins += 2500;
        this.settings.profile.gems += 25;
        this.persistSettings();
        this.updateProfileUI();
      });
      document.getElementById("btn-settings")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.openModal("settings");
      });
      document.getElementById("btn-home-coins")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.openModal("shop");
      });
      document.getElementById("btn-home-gems")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.openModal("shop");
      });
      document.getElementById("btn-open-profile")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.openModal("profile");
      });
      document.getElementById("btn-close-modal")?.addEventListener("click", () => {
        this.audio.playClick();
        this.infoModal.classList.add("hidden");
      });
      this.infoModal.addEventListener("click", (e) => {
        if (e.target === this.infoModal) this.infoModal.classList.add("hidden");
      });
      document.querySelectorAll(".nav-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
          this.audio.unlockAndStartBgm();
          this.audio.playClick();
          const name = tab.dataset.tab;
          if (!name || name === "home") {
            this.infoModal.classList.add("hidden");
            return;
          }
          if (name === "friends") {
            this.infoModal.classList.add("hidden");
            this.openFriendsListScreen();
            return;
          }
          if (name === "modes" || name === "shop" || name === "ranking" || name === "profile") {
            this.openModal(name);
          }
        });
      });
      document.getElementById("btn-fl-back")?.addEventListener("click", () => {
        this.audio.playClick();
        this.showScreen("title");
      });
      document.getElementById("btn-fl-room")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.openFriendsRoom();
      });
      document.querySelectorAll(".friends-tab-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.audio.playClick();
          const tab = btn.dataset.ftab;
          if (!tab) return;
          this.friendsTab = tab;
          this.friendsFeedback = { text: "", tone: "" };
          this.renderFriendsListScreen();
        });
      });
      const flSearch = document.getElementById("fl-search-input");
      flSearch?.addEventListener("input", () => {
        this.friendsSearchQuery = flSearch.value;
        this.renderFriendsListScreen();
      });
      const cancelMm = () => {
        this.audio.playClick();
        this.mmFoundPending = false;
        this.voice.stop();
        this.net.cancel();
        this.showScreen("title");
      };
      document.getElementById("btn-mm-back")?.addEventListener("click", cancelMm);
      document.getElementById("btn-mm-cancel")?.addEventListener("click", cancelMm);
      document.getElementById("btn-mm-toggle-mode")?.addEventListener("click", () => {
        this.audio.playClick();
        this.selectedMode = this.selectedMode === "classic" ? "freestyle" : "classic";
        this.settings.lastMode = this.selectedMode;
        this.persistSettings();
        this.openMatchmaking();
      });
      const closeFriends = () => {
        this.audio.playClick();
        this.voice.stop();
        this.net.cancel();
        this.showScreen("title");
      };
      document.getElementById("btn-fr-back")?.addEventListener("click", closeFriends);
      document.getElementById("btn-fr-cancel")?.addEventListener("click", closeFriends);
      document.getElementById("btn-fr-voice")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        if (!this.net.connected || this.net.opponentIsBot) {
          this.setText("fr-status", "Connect with a friend in the room first to start voice chat!");
          return;
        }
        this.voice.toggleMic();
      });
      document.getElementById("btn-create-room")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.voice.stop();
        this.net.createRoom(this.selectedMode === "practice" ? "classic" : this.selectedMode, this.settings.profile);
      });
      document.getElementById("btn-copy-code")?.addEventListener("click", () => {
        this.audio.playClick();
        if (this.net.roomCode && navigator.clipboard) {
          navigator.clipboard.writeText(this.net.roomCode).catch(() => {
          });
          this.setText("fr-status", `Copied code ${this.net.roomCode}! Share it with your friend.`);
        }
      });
      document.getElementById("btn-join-room")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.voice.stop();
        const input = document.getElementById("fr-join-input");
        if (input) {
          this.net.joinRoom(input.value, this.settings.profile);
        }
      });
      document.getElementById("btn-fr-ready")?.addEventListener("click", () => {
        this.audio.playClick();
        const next = !this.net.localReady;
        this.net.setReady(next);
        this.setText("fr-p1-ready", next ? "READY!" : "NOT READY");
        const btn = document.getElementById("btn-fr-ready");
        if (btn) btn.textContent = next ? "WAITING..." : "READY!";
      });
      document.getElementById("btn-game-menu")?.addEventListener("click", () => {
        this.audio.playClick();
        this.voice.stop();
        this.net.cancel();
        this.showScreen("title");
      });
      document.getElementById("btn-game-guide")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.settings.aimGuide = !this.settings.aimGuide;
        this.updateToggleLabels();
        this.persistSettings();
      });
      document.getElementById("btn-game-mute")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.settings.sfxMuted = this.audio.toggleSfxMute();
        this.audio.playClick();
        this.updateToggleLabels();
        this.persistSettings();
      });
      document.getElementById("btn-game-music")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.settings.musicEnabled = this.audio.toggleMusic();
        if (this.settings.musicEnabled && this.settings.musicVolume <= 0) {
          this.settings.musicVolume = DEFAULT_SETTINGS.musicVolume;
          this.audio.setMusicVolume(this.settings.musicVolume);
        }
        this.updateToggleLabels();
        this.persistSettings();
      });
      document.getElementById("btn-voice-mic")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.voice.toggleMic();
      });
      document.getElementById("btn-quick-chat")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        this.chatDrawer.classList.toggle("hidden");
      });
      this.chatDrawer.querySelectorAll("[data-chat]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const text = btn.dataset.chat;
          if (!text) return;
          this.chatDrawer.classList.add("hidden");
          const sender = this.matchType === "friends" || this.matchType === "online" ? this.net.localPlayer : this.matchType === "ai" ? 1 : this.rules.activePlayer;
          this.showChatBubble(sender, text);
          this.net.sendChat(text);
        });
      });
      document.querySelectorAll("#practice-bar .chip-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.audio.unlockAndStartBgm();
          this.audio.playClick();
          const sc = btn.dataset.scenario;
          if (sc) this.loadTestScenario(sc);
        });
      });
      document.getElementById("btn-go-home")?.addEventListener("click", () => {
        this.audio.playClick();
        this.voice.stop();
        this.net.cancel();
        this.showScreen("title");
      });
      document.getElementById("btn-rematch")?.addEventListener("click", () => {
        this.audio.unlockAndStartBgm();
        this.audio.playClick();
        if ((this.matchType === "friends" || this.matchType === "online") && this.net.connected && !this.net.opponentIsBot) {
          const btn = document.getElementById("btn-rematch");
          if (btn && btn.textContent?.includes("ACCEPT")) {
            this.net.sendRematchAccept();
            this.startMatch(this.selectedMode, this.matchType);
          } else {
            this.net.sendRematchRequest();
            if (btn) btn.textContent = "INVITE SENT...";
          }
        } else {
          this.startMatch(this.rules.mode, this.matchType);
        }
      });
    }
    openModal(kind) {
      const title = document.getElementById("modal-title");
      const body = document.getElementById("modal-body");
      body.innerHTML = "";
      this.modalCard.classList.toggle("shop-modal", kind === "shop");
      if (kind === "settings") {
        title.textContent = "SETTINGS";
        const musicOn = this.audio.isMusicEnabled();
        const musicPct = Math.round(this.audio.getMusicVolume() * 100);
        const sfxMuted = this.audio.isSfxMuted();
        body.innerHTML = `
        <div class="setting-row-stack">
          <div class="setting-row-top">
            <span>Lounge Music</span>
            <button class="small-pill-btn ${musicOn ? "" : "off"}" id="m-toggle-music">${musicOn ? "ON" : "OFF"}</button>
          </div>
          <div class="setting-slider-row">
            <span class="setting-slider-label">Volume</span>
            <input
              type="range"
              class="sakura-range"
              id="m-music-vol"
              min="0"
              max="100"
              step="5"
              value="${musicPct}"
              ${musicOn ? "" : "disabled"}
              aria-label="Lounge Music Volume"
            >
            <span class="setting-slider-val" id="m-music-vol-val">${musicPct}%</span>
          </div>
        </div>
        <div class="setting-row">
          <span>Sound Effects (SFX)</span>
          <button class="small-pill-btn ${sfxMuted ? "off" : ""}" id="m-toggle-sfx">${sfxMuted ? "MUTED" : "ON"}</button>
        </div>
        <div class="setting-row">
          <span>Aim Guide Trajectory</span>
          <button class="small-pill-btn ${this.settings.aimGuide ? "" : "off"}" id="m-toggle-guide">${this.settings.aimGuide ? "ON" : "OFF"}</button>
        </div>
        <div class="setting-row">
          <span>Rule Set</span>
          <button class="small-pill-btn" id="m-toggle-mode">${this.selectedMode.toUpperCase()}</button>
        </div>
      `;
        const musicToggleBtn = body.querySelector("#m-toggle-music");
        const musicSlider = body.querySelector("#m-music-vol");
        const musicVolVal = body.querySelector("#m-music-vol-val");
        musicToggleBtn?.addEventListener("click", () => {
          this.audio.unlockAndStartBgm();
          this.audio.playClick();
          const enabled = this.audio.toggleMusic();
          if (enabled && this.audio.getMusicVolume() <= 0) {
            this.audio.setMusicVolume(DEFAULT_SETTINGS.musicVolume);
          }
          this.settings.musicEnabled = enabled;
          this.settings.musicVolume = this.audio.getMusicVolume();
          const pct = Math.round(this.settings.musicVolume * 100);
          musicToggleBtn.textContent = enabled ? "ON" : "OFF";
          musicToggleBtn.classList.toggle("off", !enabled);
          if (musicSlider) {
            musicSlider.disabled = !enabled;
            musicSlider.value = String(pct);
          }
          if (musicVolVal) musicVolVal.textContent = `${pct}%`;
          this.updateToggleLabels();
          this.persistSettings();
        });
        musicSlider?.addEventListener("input", () => {
          this.audio.unlockAndStartBgm();
          const pct = Math.max(0, Math.min(100, Number(musicSlider.value) || 0));
          const vol = pct / 100;
          this.audio.setMusicVolume(vol);
          this.settings.musicVolume = vol;
          this.settings.musicEnabled = this.audio.isMusicEnabled();
          if (musicVolVal) musicVolVal.textContent = `${pct}%`;
          if (musicToggleBtn) {
            const on = this.settings.musicEnabled && pct > 0;
            musicToggleBtn.textContent = on ? "ON" : "OFF";
            musicToggleBtn.classList.toggle("off", !on);
          }
          this.updateToggleLabels();
        });
        musicSlider?.addEventListener("change", () => {
          this.persistSettings();
        });
        body.querySelector("#m-toggle-sfx")?.addEventListener("click", (e) => {
          const btn = e.currentTarget;
          const muted = this.audio.toggleSfxMute();
          this.settings.sfxMuted = muted;
          btn.textContent = muted ? "MUTED" : "ON";
          btn.classList.toggle("off", muted);
          if (!muted) this.audio.playClick();
          this.updateToggleLabels();
          this.persistSettings();
        });
        body.querySelector("#m-toggle-guide")?.addEventListener("click", (e) => {
          const btn = e.currentTarget;
          this.audio.playClick();
          this.settings.aimGuide = !this.settings.aimGuide;
          btn.textContent = this.settings.aimGuide ? "ON" : "OFF";
          btn.classList.toggle("off", !this.settings.aimGuide);
          this.updateToggleLabels();
          this.persistSettings();
        });
        body.querySelector("#m-toggle-mode")?.addEventListener("click", (e) => {
          this.audio.playClick();
          this.selectedMode = this.selectedMode === "classic" ? "freestyle" : "classic";
          this.settings.lastMode = this.selectedMode;
          e.currentTarget.textContent = this.selectedMode.toUpperCase();
          this.persistSettings();
        });
      } else if (kind === "modes") {
        title.textContent = "GAME MODES";
        body.innerHTML = `
        <button class="menu-pill-btn tone-gold" id="m-mode-classic">
          <div class="pill-icon-box">\u26AA</div>
          <div class="pill-copy"><strong>CLASSIC RULES</strong><span>White vs Cocoa + Cover Queen</span></div>
        </button>
        <button class="menu-pill-btn tone-pink" id="m-mode-free">
          <div class="pill-icon-box">\u2B50</div>
          <div class="pill-copy"><strong>FREESTYLE 120</strong><span>Any coin for points, first to 120!</span></div>
        </button>
        <button class="menu-pill-btn tone-lavender" id="m-mode-prac">
          <div class="pill-icon-box">\u{1F9EA}</div>
          <div class="pill-copy"><strong>SOLO PRACTICE</strong><span>Free board + Physics test shots</span></div>
        </button>
      `;
        body.querySelector("#m-mode-classic")?.addEventListener("click", () => {
          this.audio.playClick();
          this.selectedMode = "classic";
          this.settings.lastMode = "classic";
          this.persistSettings();
          this.infoModal.classList.add("hidden");
        });
        body.querySelector("#m-mode-free")?.addEventListener("click", () => {
          this.audio.playClick();
          this.selectedMode = "freestyle";
          this.settings.lastMode = "freestyle";
          this.persistSettings();
          this.infoModal.classList.add("hidden");
        });
        body.querySelector("#m-mode-prac")?.addEventListener("click", () => {
          this.audio.playClick();
          this.infoModal.classList.add("hidden");
          this.startMatch("practice", "practice");
        });
      } else if (kind === "shop") {
        title.textContent = "SHOP & INVENTORY";
        this.shopPreviewStriker = this.settings.profile.strikerSkin;
        this.shopPreviewCoinSet = this.settings.profile.coinSet;
        this.shopFeedback = { text: "", tone: "" };
        this.renderShopModalBody(body);
      } else if (kind === "ranking") {
        title.textContent = "RANKING";
        const p = this.settings.profile;
        body.innerHTML = `
        <div class="setting-row"><span>Current League</span><strong>${getLeagueName(p.trophies)}</strong></div>
        <div class="setting-row"><span>Rank Trophies</span><strong>\u{1F3C6} ${formatNum(p.trophies)}</strong></div>
        <div class="setting-row"><span>Matches Won</span><strong>${this.settings.p1Wins}</strong></div>
        <div class="setting-row"><span>Best Freestyle</span><strong>${this.settings.bestFreestyle} pts</strong></div>
      `;
      } else if (kind === "profile") {
        title.textContent = "PLAYER PROFILE";
        const p = this.settings.profile;
        body.innerHTML = `
        <div class="setting-row">
          <span>Display Name</span>
          <input id="m-name-input" class="room-input" style="max-width:170px; font-size:14px; letter-spacing:0.5px;" maxlength="12" value="${p.name}">
        </div>
        <div class="setting-row">
          <span>Avatar</span>
          <div style="display:flex; gap:8px;">
            <button class="small-pill-btn" id="m-av-boy">Boy</button>
            <button class="small-pill-btn" id="m-av-girl">Girl</button>
          </div>
        </div>
        <button class="coral-cta-btn" id="m-save-profile" style="width:100%;">SAVE</button>
      `;
        body.querySelector("#m-av-boy")?.addEventListener("click", () => {
          this.audio.playClick();
          this.settings.profile.avatar = "assets/avatar_boy.png";
          this.updateProfileUI();
        });
        body.querySelector("#m-av-girl")?.addEventListener("click", () => {
          this.audio.playClick();
          this.settings.profile.avatar = "assets/avatar_girl.png";
          this.updateProfileUI();
        });
        body.querySelector("#m-save-profile")?.addEventListener("click", () => {
          this.audio.playClick();
          const inp = body.querySelector("#m-name-input");
          if (inp && inp.value.trim()) {
            this.settings.profile.name = inp.value.trim().toUpperCase().slice(0, 12);
          }
          this.persistSettings();
          this.updateProfileUI();
          this.infoModal.classList.add("hidden");
        });
      }
      this.infoModal.classList.remove("hidden");
    }
    renderShopModalBody(body) {
      const p = this.settings.profile;
      const isStrikers = this.shopTab === "strikers";
      const strikerDef = getStrikerDef(this.shopPreviewStriker);
      const coinDef = getCoinSetDef(this.shopPreviewCoinSet);
      const owned = isStrikers ? p.unlockedStrikers.includes(strikerDef.id) : p.unlockedCoinSets.includes(coinDef.id);
      const equipped = isStrikers ? p.strikerSkin === strikerDef.id : p.coinSet === coinDef.id;
      const activeItem = isStrikers ? strikerDef : coinDef;
      const renderPips = (val) => Array.from({ length: 5 }, (_, i) => `<span class="stat-pip ${i < val ? "filled" : ""}"></span>`).join("");
      const actionLabel = equipped ? "\u2713 EQUIPPED" : owned ? "EQUIP" : `BUY ${activeItem.currency === "gems" ? "\u2666" : "\u2605"} ${formatNum(activeItem.price)}`;
      body.innerHTML = `
      <div class="shop-header-wallet">
        <span class="currency-pill"><span class="coin-icon">\u2605</span><span>${formatNum(p.coins)}</span></span>
        <span class="currency-pill"><span class="gem-icon">\u2666</span><span>${formatNum(p.gems)}</span></span>
      </div>

      <div class="shop-tabs">
        <button class="shop-tab-btn ${isStrikers ? "active" : ""}" id="shop-tab-strikers">\u26A1 STRIKERS (${STRIKER_CATALOG.length})</button>
        <button class="shop-tab-btn ${!isStrikers ? "active" : ""}" id="shop-tab-coins">\u{1FA99} COIN SETS (${COIN_SET_CATALOG.length})</button>
      </div>

      <div class="shop-preview-card">
        <div class="shop-preview-top">
          <canvas id="shop-preview-canvas"></canvas>
          <div class="shop-preview-info">
            <div class="shop-preview-title-row">
              <span class="shop-preview-name">${activeItem.name}</span>
              <span class="rarity-pill rarity-${activeItem.rarity}">${activeItem.rarity}</span>
            </div>
            <span class="shop-preview-theme">${activeItem.theme}</span>
            ${isStrikers ? `<span class="shop-perk-badge">\u2728 ${strikerDef.perkLabel}</span>` : `<span class="shop-perk-badge">\u{1F3A8} Full Board Set: Light \u2022 Dark \u2022 Queen</span>`}
          </div>
        </div>

        ${isStrikers ? `<div class="shop-stats-row">
                <div class="shop-stat-item"><span>POWER</span><div class="stat-pips">${renderPips(strikerDef.stats.power)}</div></div>
                <div class="shop-stat-item"><span>AIM</span><div class="stat-pips">${renderPips(strikerDef.stats.aim)}</div></div>
                <div class="shop-stat-item"><span>SPIN</span><div class="stat-pips">${renderPips(strikerDef.stats.spin)}</div></div>
              </div>` : ""}

        <div class="shop-preview-actions">
          <span class="shop-status-msg ${this.shopFeedback.tone}">${this.shopFeedback.text || (equipped ? "Active on your carrom board!" : owned ? "Unlocked in your collection." : "Earn Coins & Gems by playing matches!")}</span>
          <button class="small-pill-btn" id="shop-primary-action" ${equipped ? 'disabled style="opacity:0.75; cursor:default;"' : ""}>${actionLabel}</button>
        </div>
      </div>

      <div class="shop-items-grid" id="shop-items-grid"></div>
    `;
      const prevCanvas = body.querySelector("#shop-preview-canvas");
      if (prevCanvas) {
        requestAnimationFrame(() => {
          this.previewRenderer.renderCosmeticPreview(
            prevCanvas,
            this.shopPreviewStriker,
            this.shopPreviewCoinSet,
            isStrikers ? "striker" : "coins"
          );
        });
      }
      body.querySelector("#shop-tab-strikers")?.addEventListener("click", () => {
        this.audio.playClick();
        this.shopTab = "strikers";
        this.shopFeedback = { text: "", tone: "" };
        this.renderShopModalBody(body);
      });
      body.querySelector("#shop-tab-coins")?.addEventListener("click", () => {
        this.audio.playClick();
        this.shopTab = "coins";
        this.shopFeedback = { text: "", tone: "" };
        this.renderShopModalBody(body);
      });
      body.querySelector("#shop-primary-action")?.addEventListener("click", () => {
        if (isStrikers) {
          this.handleStrikerAction(strikerDef.id, body);
        } else {
          this.handleCoinSetAction(coinDef.id, body);
        }
      });
      const grid = body.querySelector("#shop-items-grid");
      if (isStrikers) {
        for (const s of STRIKER_CATALOG) {
          const isOwned = p.unlockedStrikers.includes(s.id);
          const isEq = p.strikerSkin === s.id;
          const isPrev = this.shopPreviewStriker === s.id;
          const card = document.createElement("button");
          card.className = `shop-card ${isPrev ? "previewing" : ""} ${isEq ? "equipped" : ""}`;
          const tagClass = isEq ? "equipped" : isOwned ? "owned" : s.currency === "gems" ? "gems" : "";
          const tagText = isEq ? "EQUIPPED" : isOwned ? "OWNED" : `${s.currency === "gems" ? "\u2666" : "\u2605"} ${formatNum(s.price)}`;
          card.innerHTML = `
          <div class="shop-swatch-row">
            <span class="shop-mini-circle lg" style="background:radial-gradient(circle at 35% 35%, ${s.palette.c0}, ${s.palette.c1} 62%, ${s.palette.c2}); border-color:${s.palette.rim};"></span>
          </div>
          <span class="shop-card-name">${s.name}</span>
          <span class="shop-price-tag ${tagClass}">${tagText}</span>
        `;
          card.addEventListener("click", () => {
            this.audio.playClick();
            this.shopPreviewStriker = s.id;
            this.shopFeedback = { text: "", tone: "" };
            this.renderShopModalBody(body);
          });
          grid.appendChild(card);
        }
      } else {
        for (const c of COIN_SET_CATALOG) {
          const isOwned = p.unlockedCoinSets.includes(c.id);
          const isEq = p.coinSet === c.id;
          const isPrev = this.shopPreviewCoinSet === c.id;
          const card = document.createElement("button");
          card.className = `shop-card ${isPrev ? "previewing" : ""} ${isEq ? "equipped" : ""}`;
          const tagClass = isEq ? "equipped" : isOwned ? "owned" : c.currency === "gems" ? "gems" : "";
          const tagText = isEq ? "EQUIPPED" : isOwned ? "OWNED" : `${c.currency === "gems" ? "\u2666" : "\u2605"} ${formatNum(c.price)}`;
          card.innerHTML = `
          <div class="shop-swatch-row">
            <span class="shop-mini-circle" style="background:radial-gradient(circle at 35% 35%, ${c.light.c0}, ${c.light.c1} 68%, ${c.light.c2}); border-color:${c.light.rim};"></span>
            <span class="shop-mini-circle" style="background:radial-gradient(circle at 35% 35%, ${c.queen.c0}, ${c.queen.c1} 68%, ${c.queen.c2}); border-color:${c.queen.rim};"></span>
            <span class="shop-mini-circle" style="background:radial-gradient(circle at 35% 35%, ${c.dark.c0}, ${c.dark.c1} 68%, ${c.dark.c2}); border-color:${c.dark.rim};"></span>
          </div>
          <span class="shop-card-name">${c.name}</span>
          <span class="shop-price-tag ${tagClass}">${tagText}</span>
        `;
          card.addEventListener("click", () => {
            this.audio.playClick();
            this.shopPreviewCoinSet = c.id;
            this.shopFeedback = { text: "", tone: "" };
            this.renderShopModalBody(body);
          });
          grid.appendChild(card);
        }
      }
    }
    handleStrikerAction(id, body) {
      const p = this.settings.profile;
      const def = getStrikerDef(id);
      if (p.unlockedStrikers.includes(id)) {
        this.audio.playClick();
        p.strikerSkin = id;
        this.shopFeedback = { text: `${def.name} equipped!`, tone: "ok" };
        this.persistSettings();
        this.updateProfileUI();
        this.renderShopModalBody(body);
        return;
      }
      if (def.currency === "gems") {
        if (p.gems < def.price) {
          this.shopFeedback = { text: `Need ${formatNum(def.price - p.gems)} more \u2666 Gems!`, tone: "err" };
          this.renderShopModalBody(body);
          return;
        }
        p.gems -= def.price;
      } else {
        if (p.coins < def.price) {
          this.shopFeedback = { text: `Need ${formatNum(def.price - p.coins)} more \u2605 Coins!`, tone: "err" };
          this.renderShopModalBody(body);
          return;
        }
        p.coins -= def.price;
      }
      p.unlockedStrikers.push(id);
      p.strikerSkin = id;
      this.audio.playVictory();
      this.shopFeedback = { text: `Unlocked & equipped ${def.name}!`, tone: "ok" };
      this.persistSettings();
      this.updateProfileUI();
      this.renderShopModalBody(body);
    }
    handleCoinSetAction(id, body) {
      const p = this.settings.profile;
      const def = getCoinSetDef(id);
      if (p.unlockedCoinSets.includes(id)) {
        this.audio.playClick();
        p.coinSet = id;
        this.shopFeedback = { text: `${def.name} coin set equipped!`, tone: "ok" };
        this.persistSettings();
        this.updateProfileUI();
        this.renderShopModalBody(body);
        return;
      }
      if (def.currency === "gems") {
        if (p.gems < def.price) {
          this.shopFeedback = { text: `Need ${formatNum(def.price - p.gems)} more \u2666 Gems!`, tone: "err" };
          this.renderShopModalBody(body);
          return;
        }
        p.gems -= def.price;
      } else {
        if (p.coins < def.price) {
          this.shopFeedback = { text: `Need ${formatNum(def.price - p.coins)} more \u2605 Coins!`, tone: "err" };
          this.renderShopModalBody(body);
          return;
        }
        p.coins -= def.price;
      }
      p.unlockedCoinSets.push(id);
      p.coinSet = id;
      this.audio.playVictory();
      this.shopFeedback = { text: `Unlocked & equipped ${def.name}!`, tone: "ok" };
      this.persistSettings();
      this.updateProfileUI();
      this.renderShopModalBody(body);
    }
    updateVoiceUI(snap) {
      const isHumanMp = (this.matchType === "online" || this.matchType === "friends") && this.net.connected && !this.net.opponentIsBot;
      const hudMic = document.getElementById("btn-voice-mic");
      if (hudMic) {
        const showHudMic = this.uiScreen === "playing" && isHumanMp;
        hudMic.classList.toggle("hidden", !showHudMic);
        hudMic.classList.toggle("mic-live", snap.micOn);
        hudMic.classList.toggle("speaking", snap.localSpeaking);
        hudMic.textContent = snap.micOn ? "\u{1F399}\uFE0F" : "\u{1F507}";
        hudMic.title = `Voice Chat: ${snap.statusText}`;
      }
      const frMic = document.getElementById("btn-fr-voice");
      const frLabel = document.getElementById("fr-voice-label");
      if (frMic) {
        frMic.classList.toggle("mic-live", snap.micOn);
        frMic.classList.toggle("speaking", snap.localSpeaking);
      }
      if (frLabel) {
        frLabel.textContent = snap.micOn ? snap.connected ? "Voice Live" : "Mic On" : "Mic Off";
      }
      const v1 = document.getElementById("voice-p1");
      const v2 = document.getElementById("voice-p2");
      const isP1Local = this.net.localPlayer === 1;
      const localBadge = isP1Local ? v1 : v2;
      const remoteBadge = isP1Local ? v2 : v1;
      if (localBadge) {
        const showLocal = this.uiScreen === "playing" && isHumanMp && snap.micOn;
        localBadge.classList.toggle("visible", showLocal);
        localBadge.classList.toggle("speaking", showLocal && snap.localSpeaking);
        localBadge.textContent = "\u{1F399}";
      }
      if (remoteBadge) {
        const showRemote = this.uiScreen === "playing" && isHumanMp && (snap.remoteMicOn || snap.remoteSpeaking);
        remoteBadge.classList.toggle("visible", showRemote);
        remoteBadge.classList.toggle("speaking", showRemote && snap.remoteSpeaking);
        remoteBadge.textContent = "\u{1F50A}";
      }
      const voiceActive = isHumanMp && (snap.micOn || snap.connected || snap.localSpeaking || snap.remoteSpeaking);
      this.audio.setVoiceDucking(voiceActive);
    }
    openMatchmaking() {
      const mode = this.selectedMode === "practice" ? "classic" : this.selectedMode;
      this.selectedMode = mode;
      this.matchType = "online";
      this.mmFoundPending = false;
      this.mmCountdown = 0;
      this.setText("mm-mode-title", mode === "classic" ? "CLASSIC MATCH" : "FREESTYLE MATCH");
      this.setText("mm-rules-pill", mode === "classic" ? "\u{1F3AF} CLASSIC RULES" : "\u2B50 FREESTYLE 120");
      this.setText("mm-p1-name", this.settings.profile.name);
      this.setText("mm-p1-lvl", String(this.settings.profile.level));
      const p1Img = document.getElementById("mm-p1-avatar");
      if (p1Img) p1Img.src = this.settings.profile.avatar;
      const p2Box = document.getElementById("mm-p2-box");
      p2Box.className = "vs-avatar-box mystery";
      p2Box.innerHTML = "?";
      this.setText("mm-p2-name", "FINDING...");
      this.setText("mm-p2-tag", "ONLINE");
      this.setText("mm-ring-label", "SEARCHING...");
      this.setText("mm-status", "Connecting to the best match for your rank...");
      this.showScreen("matchmaking");
      this.net.startMatchmaking(mode, this.settings.profile);
    }
    renderMatchmakingFound(opp, _isBot) {
      const p2Box = document.getElementById("mm-p2-box");
      p2Box.className = "vs-avatar-box";
      p2Box.innerHTML = `<img src="${opp.avatar}" alt="${opp.name}"><span class="lvl-star">${opp.level}</span>`;
      this.setText("mm-p2-name", opp.name);
      this.setText("mm-p2-tag", "MATCHED!");
      this.setText("mm-ring-label", "FOUND!");
      this.setText("mm-status", `Matched with ${opp.name}! Starting game...`);
    }
    openFriendsRoom() {
      this.matchType = "friends";
      const mode = this.selectedMode === "practice" ? "classic" : this.selectedMode;
      this.showScreen("friends");
      this.net.createRoom(mode, this.settings.profile);
      this.updateFriendsLobbyUI();
    }
    openFriendsListScreen() {
      this.friendsTab = "friends";
      this.friendsSearchQuery = "";
      this.friendsFeedback = { text: "", tone: "" };
      const searchEl = document.getElementById("fl-search-input");
      if (searchEl) searchEl.value = "";
      this.showScreen("friends-list");
      this.renderFriendsListScreen();
    }
    updateFriendsBadge() {
      const reqCount = this.settings.friendRequests.length;
      const homeBadge = document.getElementById("home-friends-badge");
      if (homeBadge) {
        homeBadge.textContent = String(reqCount);
        homeBadge.classList.toggle("hidden", reqCount === 0);
      }
      const tabReq = document.getElementById("fl-count-requests");
      if (tabReq) {
        tabReq.textContent = String(reqCount);
        tabReq.classList.toggle("alert", reqCount > 0);
      }
      const tabFriends = document.getElementById("fl-count-friends");
      if (tabFriends) {
        tabFriends.textContent = String(this.settings.friends.length);
      }
    }
    inviteFriendToPlay(friend) {
      this.audio.unlockAndStartBgm();
      this.audio.playChatPop();
      this.matchType = "friends";
      const mode = this.selectedMode === "practice" ? "classic" : this.selectedMode;
      this.showScreen("friends");
      const code = this.net.createRoom(mode, this.settings.profile);
      this.net.sendFriendInvite(friend.name, mode, this.settings.profile);
      if (navigator.clipboard) {
        navigator.clipboard.writeText(code).catch(() => {
        });
      }
      this.setText(
        "fr-status",
        `Invite sent to ${friend.name}! Room code ${code} copied \u2014 share it so they can join directly.`
      );
      this.updateFriendsLobbyUI();
    }
    addFriendByName(rawName) {
      const clean = normalizeFriendName(rawName);
      if (clean.length < 2) {
        this.friendsFeedback = { text: "Enter a player name (at least 2 characters).", tone: "err" };
        this.renderFriendsListScreen();
        return;
      }
      if (clean === this.settings.profile.name.toUpperCase()) {
        this.friendsFeedback = { text: "That's your own player name!", tone: "err" };
        this.renderFriendsListScreen();
        return;
      }
      if (this.settings.friends.some((f) => f.name.toUpperCase() === clean)) {
        this.friendsFeedback = { text: `${clean} is already in your Friends list.`, tone: "err" };
        this.renderFriendsListScreen();
        return;
      }
      const pendingReq = this.settings.friendRequests.find((r) => r.name.toUpperCase() === clean);
      if (pendingReq) {
        this.acceptFriendRequest(pendingReq.id);
        return;
      }
      const suggested = SUGGESTED_PLAYERS.find((p) => p.name.toUpperCase() === clean);
      const newFriend = suggested ? { ...suggested, id: `fr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` } : {
        id: `fr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: clean,
        avatar: clean.length % 2 === 0 ? "assets/avatar_girl.png" : "assets/avatar_boy.png",
        level: 14 + clean.charCodeAt(0) % 24,
        trophies: 1050 + clean.charCodeAt(0) % 12 * 80,
        status: "online",
        statusDetail: "In Lobby"
      };
      this.settings.friends.push(newFriend);
      this.audio.playVictory();
      this.friendsFeedback = { text: `Added ${newFriend.name} to your Friends list!`, tone: "ok" };
      this.persistSettings();
      this.updateFriendsBadge();
      this.renderFriendsListScreen();
    }
    acceptFriendRequest(reqId) {
      const idx = this.settings.friendRequests.findIndex((r) => r.id === reqId);
      if (idx === -1) return;
      const req = this.settings.friendRequests[idx];
      this.settings.friendRequests.splice(idx, 1);
      if (!this.settings.friends.some((f) => f.name.toUpperCase() === req.name.toUpperCase())) {
        this.settings.friends.push({
          id: `fr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: req.name,
          avatar: req.avatar,
          level: req.level,
          trophies: req.trophies,
          status: "online",
          statusDetail: "Just joined"
        });
      }
      this.audio.playVictory();
      this.friendsFeedback = { text: `Accepted ${req.name}! You can now invite them to play.`, tone: "ok" };
      this.persistSettings();
      this.updateFriendsBadge();
      this.renderFriendsListScreen();
    }
    declineFriendRequest(reqId) {
      const idx = this.settings.friendRequests.findIndex((r) => r.id === reqId);
      if (idx === -1) return;
      const req = this.settings.friendRequests[idx];
      this.settings.friendRequests.splice(idx, 1);
      this.audio.playClick();
      this.friendsFeedback = { text: `Declined friend request from ${req.name}.`, tone: "" };
      this.persistSettings();
      this.updateFriendsBadge();
      this.renderFriendsListScreen();
    }
    removeFriend(friendId) {
      const idx = this.settings.friends.findIndex((f) => f.id === friendId);
      if (idx === -1) return;
      const removed = this.settings.friends[idx];
      this.settings.friends.splice(idx, 1);
      this.audio.playClick();
      this.friendsFeedback = { text: `Removed ${removed.name} from Friends.`, tone: "" };
      this.persistSettings();
      this.updateFriendsBadge();
      this.renderFriendsListScreen();
    }
    renderFriendsListScreen() {
      this.updateFriendsBadge();
      document.querySelectorAll(".friends-tab-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.ftab === this.friendsTab);
      });
      const toolbar = document.getElementById("fl-toolbar");
      if (toolbar) {
        toolbar.style.display = this.friendsTab === "friends" ? "flex" : "none";
      }
      const fb = document.getElementById("fl-feedback");
      if (fb) {
        fb.textContent = this.friendsFeedback.text;
        fb.className = `friends-feedback ${this.friendsFeedback.tone}`;
      }
      const listEl = document.getElementById("fl-list-container");
      if (!listEl) return;
      listEl.innerHTML = "";
      if (this.friendsTab === "friends") {
        const sorted = sortFriendsByStatus(this.settings.friends);
        const onlineCount = sorted.filter((f) => f.status === "online").length;
        const inMatchCount = sorted.filter((f) => f.status === "in-match").length;
        const offlineCount = sorted.filter((f) => f.status === "offline").length;
        const summary = document.getElementById("fl-status-summary");
        if (summary) {
          summary.innerHTML = `
          <span class="status-summary-item"><span class="status-dot online"></span>${onlineCount} Online</span>
          <span class="status-summary-item"><span class="status-dot in-match"></span>${inMatchCount} In-Match</span>
          <span class="status-summary-item"><span class="status-dot offline"></span>${offlineCount} Offline</span>
        `;
        }
        const q = this.friendsSearchQuery.trim().toLowerCase();
        const filtered = q ? sorted.filter((f) => f.name.toLowerCase().includes(q)) : sorted;
        if (filtered.length === 0) {
          listEl.innerHTML = `
          <div class="friends-empty-state">
            ${q ? `No friends match "${escapeHtml(this.friendsSearchQuery.trim())}".` : 'No friends yet! Open the "+ Add" tab to add players.'}
          </div>
        `;
          return;
        }
        for (const friend of filtered) {
          const card = document.createElement("div");
          card.className = `friend-card status-${friend.status}`;
          const statusLabel = friend.status === "online" ? "Online" : friend.status === "in-match" ? "In-Match" : "Offline";
          const detail = friend.statusDetail ? ` \u2022 ${escapeHtml(friend.statusDetail)}` : "";
          card.innerHTML = `
          <div class="friend-avatar-wrap">
            <img src="${friend.avatar}" alt="${escapeHtml(friend.name)}">
            <span class="friend-status-ring ${friend.status}" title="${statusLabel}"></span>
            <span class="lvl-star">${friend.level}</span>
          </div>
          <div class="friend-meta">
            <div class="friend-name-row">
              <span class="friend-name">${escapeHtml(friend.name)}</span>
              <span class="friend-status-pill ${friend.status}">
                <span class="status-dot ${friend.status}"></span>${statusLabel}
              </span>
            </div>
            <div class="friend-sub">\u{1F3C6} ${formatNum(friend.trophies)}${detail}</div>
          </div>
          <div class="friend-actions">
            ${friend.status === "online" ? `<button class="invite-play-btn" data-invite="${friend.id}">Invite to Play</button>` : ""}
            <button class="ghost-icon-btn" data-remove="${friend.id}" title="Remove Friend" aria-label="Remove ${escapeHtml(friend.name)}">\u2715</button>
          </div>
        `;
          card.querySelector("[data-invite]")?.addEventListener("click", () => {
            this.inviteFriendToPlay(friend);
          });
          card.querySelector("[data-remove]")?.addEventListener("click", () => {
            this.removeFriend(friend.id);
          });
          listEl.appendChild(card);
        }
        return;
      }
      if (this.friendsTab === "requests") {
        if (this.settings.friendRequests.length === 0) {
          listEl.innerHTML = `
          <div class="friends-empty-state">
            No incoming friend requests right now. Share your Friend Tag from "+ Add"!
          </div>
        `;
          return;
        }
        for (const req of this.settings.friendRequests) {
          const card = document.createElement("div");
          card.className = "friend-card";
          card.innerHTML = `
          <div class="friend-avatar-wrap">
            <img src="${req.avatar}" alt="${escapeHtml(req.name)}">
            <span class="lvl-star">${req.level}</span>
          </div>
          <div class="friend-meta">
            <div class="friend-name-row">
              <span class="friend-name">${escapeHtml(req.name)}</span>
              <span class="friend-status-pill online">Request</span>
            </div>
            <div class="friend-sub">\u{1F3C6} ${formatNum(req.trophies)}${req.note ? ` \u2022 "${escapeHtml(req.note)}"` : ""}</div>
          </div>
          <div class="friend-actions">
            <button class="accept-req-btn" data-accept="${req.id}">Accept</button>
            <button class="ghost-icon-btn" data-decline="${req.id}" title="Decline Request" aria-label="Decline ${escapeHtml(req.name)}">\u2715</button>
          </div>
        `;
          card.querySelector("[data-accept]")?.addEventListener("click", () => {
            this.acceptFriendRequest(req.id);
          });
          card.querySelector("[data-decline]")?.addEventListener("click", () => {
            this.declineFriendRequest(req.id);
          });
          listEl.appendChild(card);
        }
        return;
      }
      const myTag = getFriendTag(this.settings.profile.name);
      const tagCard = document.createElement("div");
      tagCard.className = "friend-tag-card";
      tagCard.innerHTML = `
      <div>
        <div style="font-size:11px; font-weight:700; color:var(--ink-muted);">YOUR FRIEND TAG</div>
        <div style="font-family:'CarromDisplay'; font-size:18px; color:var(--ink-plum); letter-spacing:0.6px;">${escapeHtml(myTag)}</div>
      </div>
      <button class="small-pill-btn" id="btn-copy-my-tag">COPY TAG</button>
    `;
      tagCard.querySelector("#btn-copy-my-tag")?.addEventListener("click", () => {
        this.audio.playClick();
        if (navigator.clipboard) {
          navigator.clipboard.writeText(myTag).catch(() => {
          });
        }
        this.friendsFeedback = { text: `Copied your Friend Tag: ${myTag}`, tone: "ok" };
        this.renderFriendsListScreen();
      });
      listEl.appendChild(tagCard);
      const addBox = document.createElement("div");
      addBox.className = "room-panel";
      addBox.innerHTML = `
      <strong style="font-family:'CarromDisplay'; font-size:15px; color:var(--ink-plum);">ADD FRIEND BY USERNAME</strong>
      <div class="friends-search-row">
        <input
          class="friends-search-input"
          id="fl-add-input"
          type="text"
          maxlength="20"
          placeholder="Enter username or tag..."
          aria-label="Enter friend username"
        >
        <button class="small-pill-btn" id="btn-fl-add-submit">ADD</button>
      </div>
    `;
      const addInput = addBox.querySelector("#fl-add-input");
      addBox.querySelector("#btn-fl-add-submit")?.addEventListener("click", () => {
        this.addFriendByName(addInput?.value || "");
      });
      addInput?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          this.addFriendByName(addInput.value);
        }
      });
      listEl.appendChild(addBox);
      const existingNames = new Set(this.settings.friends.map((f) => f.name.toUpperCase()));
      const availableSuggestions = SUGGESTED_PLAYERS.filter((p) => !existingNames.has(p.name.toUpperCase()));
      if (availableSuggestions.length > 0) {
        const heading = document.createElement("div");
        heading.style.cssText = "font-family:'CarromDisplay'; font-size:13px; color:var(--ink-muted); letter-spacing:0.6px; padding:4px 4px 0;";
        heading.textContent = "SUGGESTED PLAYERS";
        listEl.appendChild(heading);
        for (const player of availableSuggestions) {
          const card = document.createElement("div");
          card.className = `friend-card status-${player.status}`;
          const statusLabel = player.status === "online" ? "Online" : player.status === "in-match" ? "In-Match" : "Offline";
          card.innerHTML = `
          <div class="friend-avatar-wrap">
            <img src="${player.avatar}" alt="${escapeHtml(player.name)}">
            <span class="friend-status-ring ${player.status}"></span>
            <span class="lvl-star">${player.level}</span>
          </div>
          <div class="friend-meta">
            <div class="friend-name-row">
              <span class="friend-name">${escapeHtml(player.name)}</span>
              <span class="friend-status-pill ${player.status}">
                <span class="status-dot ${player.status}"></span>${statusLabel}
              </span>
            </div>
            <div class="friend-sub">\u{1F3C6} ${formatNum(player.trophies)}</div>
          </div>
          <div class="friend-actions">
            <button class="small-pill-btn" data-add-sug="${escapeHtml(player.name)}">+ Add</button>
          </div>
        `;
          card.querySelector("[data-add-sug]")?.addEventListener("click", () => {
            this.addFriendByName(player.name);
          });
          listEl.appendChild(card);
        }
      }
    }
    updateFriendsLobbyUI() {
      this.setText("fr-p1-name", this.settings.profile.name);
      this.setText("fr-p1-lvl", String(this.settings.profile.level));
      const p1Img = document.getElementById("fr-p1-avatar");
      if (p1Img) p1Img.src = this.settings.profile.avatar;
      const readyBtn = document.getElementById("btn-fr-ready");
      const p2Box = document.getElementById("fr-p2-box");
      if (this.net.connected && this.net.opponent) {
        p2Box.className = "vs-avatar-box";
        p2Box.innerHTML = `<img src="${this.net.opponent.avatar}" alt="${this.net.opponent.name}"><span class="lvl-star">${this.net.opponent.level}</span>`;
        this.setText("fr-p2-name", this.net.opponent.name);
        this.setText("fr-p2-ready", this.net.opponentReady ? "READY!" : "JOINED");
        if (readyBtn) {
          readyBtn.disabled = false;
          readyBtn.textContent = this.net.localReady ? "WAITING..." : "READY!";
        }
      } else {
        p2Box.className = "vs-avatar-box mystery";
        p2Box.innerHTML = "?";
        this.setText("fr-p2-name", "WAITING...");
        this.setText("fr-p2-ready", "INVITE FRIEND");
        if (readyBtn) {
          readyBtn.disabled = true;
          readyBtn.textContent = "READY!";
        }
      }
    }
    canLocalPlayerAct() {
      if (this.uiScreen !== "playing" || this.phase !== "aiming") return false;
      if (this.matchType === "local" || this.matchType === "practice") return true;
      if (this.matchType === "ai") return this.rules.activePlayer === 1;
      return this.rules.activePlayer === this.net.localPlayer;
    }
    /**
     * Direct Touch-and-Drag Striker Positioning & Pull-Back Aiming (NO bottom slider!).
     * - Touch/drag striker horizontally along baseline -> smoothly slides striker.
     * - Pull away from striker -> seamlessly aims & flicks on release.
     * - Tap/drag anywhere else on active baseline -> jumps/slides striker there.
     */
    bindCanvasInput() {
      this.canvas.addEventListener("pointerdown", (e) => {
        if (!this.canLocalPlayerAct()) return;
        if (this.activePointerId !== null) return;
        this.audio.unlockAndStartBgm();
        this.chatDrawer.classList.add("hidden");
        const pt = this.renderer.clientToBoard(e.clientX, e.clientY);
        const striker = this.world.getStriker();
        if (!striker || !striker.active) return;
        const distToStriker = Math.hypot(pt.x - striker.x, pt.y - striker.y);
        const baseY = this.getActiveBaselineY();
        if (distToStriker <= striker.radius * 2.6) {
          this.activePointerId = e.pointerId;
          this.dragStartBoard = { x: pt.x, y: pt.y };
          this.dragMode = "pending";
          this.canvas.setPointerCapture(e.pointerId);
        } else if (Math.abs(pt.y - baseY) <= 0.085 && pt.x >= this.world.cfg.baselineMinX - 0.07 && pt.x <= this.world.cfg.baselineMaxX + 0.07) {
          this.activePointerId = e.pointerId;
          this.dragMode = "slide";
          this.canvas.setPointerCapture(e.pointerId);
          this.setStrikerPosition(pt.x, true);
        }
      });
      this.canvas.addEventListener("pointermove", (e) => {
        if (e.pointerId !== this.activePointerId) return;
        const pt = this.renderer.clientToBoard(e.clientX, e.clientY);
        const striker = this.world.getStriker();
        if (!striker) return;
        if (this.dragMode === "pending") {
          const dx = pt.x - this.dragStartBoard.x;
          const dy = pt.y - this.dragStartBoard.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 0.011) return;
          const placementOk = isStrikerPlacementValid(
            this.world.pieces,
            striker.x,
            striker.y,
            this.world.cfg
          );
          if (!placementOk || Math.abs(dy) < 0.032 && Math.abs(dx) > Math.abs(dy) * 1.18) {
            this.dragMode = "slide";
            this.setStrikerPosition(pt.x, true);
          } else {
            this.dragMode = "aim";
            this.updateAimFromPoint(pt.x, pt.y);
          }
          return;
        }
        if (this.dragMode === "slide") {
          this.setStrikerPosition(pt.x, true);
        } else if (this.dragMode === "aim") {
          this.updateAimFromPoint(pt.x, pt.y);
        }
      });
      const endDrag = (e) => {
        if (e.pointerId !== this.activePointerId) return;
        if (this.dragMode === "aim") {
          if (this.aim.valid) {
            this.fireStriker(this.aim.angle, this.aim.power, true);
          }
          this.aim.dragging = false;
          this.aim.valid = false;
          this.aim.power = 0;
          this.powerFill.style.height = "0%";
        }
        this.dragMode = "none";
        this.activePointerId = null;
        try {
          this.canvas.releasePointerCapture(e.pointerId);
        } catch {
        }
      };
      this.canvas.addEventListener("pointerup", endDrag);
      this.canvas.addEventListener("pointercancel", endDrag);
      window.addEventListener("keydown", (e) => {
        if (!this.canLocalPlayerAct()) return;
        if (e.target?.tagName === "INPUT") return;
        const striker = this.world.getStriker();
        if (!striker || !striker.active) return;
        if (e.key === "ArrowLeft" || e.key === "a" || e.key === "A") {
          this.audio.unlockAndStartBgm();
          this.setStrikerPosition(striker.x - 0.035, true);
        } else if (e.key === "ArrowRight" || e.key === "d" || e.key === "D") {
          this.audio.unlockAndStartBgm();
          this.setStrikerPosition(striker.x + 0.035, true);
        } else if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          this.audio.unlockAndStartBgm();
          const dir = this.rules.activePlayer === 1 ? -Math.PI / 2 : Math.PI / 2;
          this.fireStriker(dir, 0.78, true);
        }
      });
    }
    getActiveBaselineY() {
      return this.rules.activePlayer === 1 ? this.world.cfg.baselineY1 : this.world.cfg.baselineY2;
    }
    setStrikerPosition(rawX, broadcast = false) {
      const striker = this.world.getStriker();
      if (!striker) return;
      const cfg = this.world.cfg;
      const x = Math.max(cfg.baselineMinX, Math.min(cfg.baselineMaxX, rawX));
      striker.x = x;
      striker.y = this.getActiveBaselineY();
      striker.vx = 0;
      striker.vy = 0;
      striker.active = true;
      striker.pocketing = null;
      if (broadcast) {
        const now = performance.now();
        if (now - this.lastStrikerSendMs > 45) {
          this.lastStrikerSendMs = now;
          this.net.sendStrikerMove(x);
        }
      }
    }
    updateAimFromPoint(px, py) {
      const striker = this.world.getStriker();
      if (!striker) return;
      const dx = striker.x - px;
      const dy = striker.y - py;
      const dist = Math.hypot(dx, dy);
      const maxPull = this.world.cfg.maxPullDist;
      const clampedDist = Math.min(dist, maxPull);
      const angle = dist > 1e-5 ? Math.atan2(dy, dx) : -Math.PI / 2;
      const power = Math.min(1, clampedDist / maxPull);
      const valid = dist >= this.world.cfg.minPullDist;
      this.aim = {
        dragging: true,
        pullX: striker.x - Math.cos(angle) * clampedDist,
        pullY: striker.y - Math.sin(angle) * clampedDist,
        angle,
        power,
        valid
      };
      this.powerFill.style.height = `${Math.round((valid ? power : 0) * 100)}%`;
    }
    fireStriker(angleRad, power01, broadcast = false) {
      if (this.uiScreen !== "playing" || this.phase !== "aiming") return false;
      const striker = this.world.getStriker();
      if (!striker || !striker.active) return false;
      if (!isStrikerPlacementValid(this.world.pieces, striker.x, striker.y, this.world.cfg)) {
        return false;
      }
      const strikerDef = getStrikerDef(this.settings.profile.strikerSkin);
      const p = Math.max(0.08, Math.min(1, power01));
      const speed = this.world.cfg.maxStrikerSpeed * strikerDef.powerMult * (0.14 + 0.86 * Math.pow(p, 1.18));
      striker.vx = Math.cos(angleRad) * speed;
      striker.vy = Math.sin(angleRad) * speed;
      striker.angVel = (Math.random() - 0.5) * 4 * p * strikerDef.spinMult;
      this.pocketedThisShot = [];
      this.phase = "moving";
      this.settleTimer = 0;
      this.powerFill.style.height = "0%";
      this.turnSeq++;
      if (broadcast && (this.matchType === "online" || this.matchType === "friends")) {
        this.net.sendShot({
          strikerX: striker.x,
          angle: angleRad,
          power: p,
          turnSeq: this.turnSeq,
          sender: this.rules.activePlayer
        });
      }
      this.audio.playFlick(p);
      this.renderer.spawnCollisionParticles(striker.x, striker.y, speed * 0.45, "cushion");
      this.updateHUD();
      return true;
    }
    applyRemoteShot(shot) {
      if (this.uiScreen !== "playing" || this.phase !== "aiming") return;
      this.setStrikerPosition(shot.strikerX, false);
      this.fireStriker(shot.angle, shot.power, false);
    }
    applyStateSync(sync) {
      if (this.uiScreen !== "playing") return;
      for (const sp of sync.pieces) {
        const local = this.world.pieces.find((p) => p.id === sp.id);
        if (local) {
          local.x = sp.x;
          local.y = sp.y;
          local.vx = 0;
          local.vy = 0;
          local.active = sp.active;
          local.pocketing = null;
        }
      }
      this.rules = { ...sync.rules };
      this.updateHUD();
    }
    startMatch(mode, matchType = this.matchType) {
      this.selectedMode = mode;
      this.matchType = matchType;
      this.rules = createInitialRulesState(mode);
      this.world.resetRack();
      this.phase = "aiming";
      this.pocketedThisShot = [];
      this.accumulator = 0;
      this.settleTimer = 0;
      this.turnSeq = 0;
      this.turnTimer = this.turnDuration;
      this.aiPendingPlan = null;
      this.powerFill.style.height = "0%";
      this.clearChatBubbles();
      const isHumanMp = (matchType === "online" || matchType === "friends") && this.net.connected && !this.net.opponentIsBot;
      if (isHumanMp) {
        this.voice.setSessionActive(true, this.net.localPlayer === 1);
      } else {
        this.voice.stop();
      }
      const rematchBtn = document.getElementById("btn-rematch");
      if (rematchBtn) rematchBtn.textContent = "\u21BB REMATCH!";
      this.practiceBar.classList.toggle("visible", mode === "practice");
      this.showScreen("playing");
      this.resetStrikerForActivePlayer();
      this.updateHUD();
      this.showBanner(this.rules.lastBanner, this.rules.lastBannerTone);
      this.scheduleAiIfNeeded();
    }
    loadTestScenario(name) {
      if (this.uiScreen !== "playing") {
        this.startMatch("practice", "practice");
      }
      this.world.loadTestScenario(name);
      this.phase = "aiming";
      this.pocketedThisShot = [];
      this.resetStrikerForActivePlayer();
      this.updateHUD();
      const labels = {
        break: "Loaded: Traditional 19-Coin Rack",
        direct: "Test: Direct Head-On Momentum Transfer",
        glancing: "Test: 35\xB0 Glancing Cut Shot",
        bank: "Test: Cushion Rebound Bank Shot",
        graze: "Test: Pocket Edge vs Clean Capture"
      };
      this.showBanner(labels[name], "info");
    }
    resetStrikerForActivePlayer() {
      const baseY = this.getActiveBaselineY();
      const legalX = findLegalStrikerX(this.world.pieces, baseY, 0.5, this.world.cfg);
      this.setStrikerPosition(legalX, false);
      this.turnTimer = this.turnDuration;
    }
    isAiTurn() {
      if (this.uiScreen !== "playing" || this.phase !== "aiming") return false;
      if (this.matchType === "ai" && this.rules.activePlayer === 2) return true;
      if (this.matchType === "online" && this.net.opponentIsBot && this.rules.activePlayer === 2) {
        return true;
      }
      return false;
    }
    scheduleAiIfNeeded() {
      if (!this.isAiTurn()) {
        this.aiPendingPlan = null;
        return;
      }
      const striker = this.world.getStriker();
      this.aiSlideStartX = striker?.x ?? 0.5;
      this.aiSlideProgress = 0;
      this.aiThinkTimer = 0.75 + Math.random() * 0.55;
      this.aiPendingPlan = computeAiShot(
        this.world,
        this.rules,
        this.rules.activePlayer,
        this.matchType === "online" ? 0.8 : 0.74
      );
    }
    stepSimulation(dt) {
      if (this.uiScreen === "matchmaking" && this.mmFoundPending) {
        this.mmCountdown -= dt;
        if (this.mmCountdown <= 0) {
          this.mmFoundPending = false;
          this.startMatch(this.selectedMode, "online");
        }
        return;
      }
      if (this.uiScreen === "playing" && this.phase === "aiming" && (this.matchType === "online" || this.matchType === "friends" || this.matchType === "ai")) {
        this.turnTimer = Math.max(0, this.turnTimer - dt);
        this.updateTimerUI();
        if (this.turnTimer <= 0 && this.canLocalPlayerAct()) {
          this.rules.activePlayer = this.rules.activePlayer === 1 ? 2 : 1;
          this.resetStrikerForActivePlayer();
          this.showBanner("Time up! Turn switched.", "foul");
          this.updateHUD();
          this.scheduleAiIfNeeded();
        }
      }
      if (this.isAiTurn() && this.aiPendingPlan) {
        this.aiSlideProgress = Math.min(1, this.aiSlideProgress + dt * 1.9);
        const ease = 1 - Math.pow(1 - this.aiSlideProgress, 3);
        const curX = this.aiSlideStartX + (this.aiPendingPlan.strikerX - this.aiSlideStartX) * ease;
        this.setStrikerPosition(curX, false);
        this.aiThinkTimer -= dt;
        if (this.aiThinkTimer <= 0 && this.aiSlideProgress >= 1) {
          const plan = this.aiPendingPlan;
          this.aiPendingPlan = null;
          this.fireStriker(plan.angle, plan.power, false);
        }
      }
      const fixedDt = this.world.cfg.fixedDt;
      this.accumulator = Math.min(this.accumulator + dt, 0.1);
      while (this.accumulator >= fixedDt) {
        this.accumulator -= fixedDt;
        if (this.uiScreen === "playing" && (this.phase === "moving" || this.phase === "settling")) {
          const events = this.world.stepFixed();
          for (const ev of events) {
            if (ev.type === "pocket") {
              this.pocketedThisShot.push(ev.kindA);
              this.audio.playPocket(ev.kindA);
              this.renderer.spawnPocketCelebration(
                ev.x,
                ev.y,
                ev.kindA === "queen",
                ev.kindA === "striker"
              );
            } else if (ev.type === "coin-coin" || ev.type === "striker-coin") {
              this.audio.playCoinHit(ev.speed, ev.type === "striker-coin");
              this.renderer.spawnCollisionParticles(ev.x, ev.y, ev.speed, ev.type);
            } else if (ev.type === "cushion") {
              this.audio.playCushionHit(ev.speed);
              if (ev.speed > 0.25) {
                this.renderer.spawnCollisionParticles(ev.x, ev.y, ev.speed, "cushion");
              }
            }
          }
          const striker = this.world.getStriker();
          if (striker && striker.active) {
            const spd = Math.hypot(striker.vx, striker.vy);
            this.renderer.emitStrikerTrail(
              striker.x,
              striker.y,
              spd,
              this.settings.profile.strikerSkin,
              fixedDt
            );
          }
          const moving = arePiecesMoving(this.world.pieces, this.world.cfg);
          if (!moving) {
            this.phase = "settling";
            this.settleTimer += fixedDt;
            if (this.settleTimer >= 0.28) {
              this.finishTurn();
            }
          } else {
            this.phase = "moving";
            this.settleTimer = 0;
          }
        }
      }
      this.renderer.updateParticles(dt);
    }
    finishTurn() {
      const prevPlayer = this.rules.activePlayer;
      const res = evaluateShot(
        this.rules,
        this.world.pieces,
        this.pocketedThisShot,
        this.world.cfg
      );
      this.pocketedThisShot = [];
      if ((this.matchType === "online" || this.matchType === "friends") && !this.net.opponentIsBot && prevPlayer === this.net.localPlayer) {
        this.net.sendStateSync({
          turnSeq: this.turnSeq,
          pieces: this.world.pieces.map((p) => ({
            id: p.id,
            kind: p.kind,
            x: p.x,
            y: p.y,
            active: p.active
          })),
          rules: { ...this.rules }
        });
      }
      if (this.rules.winner) {
        this.phase = "aiming";
        this.audio.playVictory();
        const localPlayerId = this.matchType === "online" || this.matchType === "friends" ? this.net.localPlayer : 1;
        const localWon = this.matchType === "local" ? this.rules.winner === 1 : this.rules.winner === localPlayerId;
        const queenCoveredByLocal = localPlayerId === 1 && this.rules.queenState === "covered-p1" || localPlayerId === 2 && this.rules.queenState === "covered-p2";
        const coinsEarned = localWon ? 1500 : 350;
        const gemsEarned = localWon ? queenCoveredByLocal ? 40 : 30 : 10;
        if (localWon) {
          this.settings.p1Wins++;
          this.settings.profile.coins += coinsEarned;
          this.settings.profile.gems += gemsEarned;
          this.settings.profile.trophies += 35;
          this.settings.profile.xp += 450;
        } else {
          this.settings.p2Wins++;
          this.settings.profile.coins += coinsEarned;
          this.settings.profile.gems += gemsEarned;
          this.settings.profile.xp += 180;
        }
        while (this.settings.profile.xp >= this.settings.profile.xpToNext) {
          this.settings.profile.xp -= this.settings.profile.xpToNext;
          this.settings.profile.level++;
          this.settings.profile.xpToNext = Math.round(this.settings.profile.xpToNext * 1.15);
        }
        if (this.rules.mode === "freestyle") {
          this.settings.bestFreestyle = Math.max(
            this.settings.bestFreestyle,
            this.rules.p1Score,
            this.rules.p2Score
          );
        }
        this.persistSettings();
        this.updateProfileUI();
        this.showGameOver(localWon, coinsEarned, gemsEarned);
      } else {
        this.phase = "aiming";
        this.resetStrikerForActivePlayer();
        if (this.rules.activePlayer !== prevPlayer) {
          this.audio.playTurnSwitch();
        }
        this.showBanner(res.banner, res.bannerTone);
        this.scheduleAiIfNeeded();
      }
      this.updateHUD();
    }
    showGameOver(localWon, coinsEarned = 1500, gemsEarned = 30) {
      this.voice.stop();
      const p = this.settings.profile;
      this.setText("winner-title", localWon ? "VICTORY!" : "MATCH COMPLETE");
      this.setText("winner-reason", localWon ? `MATCH WON \u2022 ${this.rules.winReason}` : this.rules.winReason);
      const p1Img = document.getElementById("go-p1-avatar");
      const p2Img = document.getElementById("go-p2-avatar");
      if (p1Img) p1Img.src = p.avatar;
      if (p2Img) p2Img.src = this.opponentInfo.avatar;
      this.setText("go-p1-name", p.name);
      this.setText("go-p2-name", this.opponentInfo.name);
      this.setText("go-p1-lvl", String(p.level));
      this.setText("go-p2-lvl", String(this.opponentInfo.level));
      this.setText("final-p1", String(this.rules.p1Score));
      this.setText("final-p2", String(this.rules.p2Score));
      this.setText("reward-coins", `+${formatNum(coinsEarned)} \u2605`);
      this.setText("reward-gems", `+${gemsEarned} \u2666 Gems Earned`);
      this.setText("reward-trophies", localWon ? "+35" : "+5");
      this.setText("reward-rank-sub", getLeagueName(p.trophies));
      const pct = Math.min(100, Math.round(p.xp / p.xpToNext * 100));
      this.setText("go-xp-lvl", String(p.level));
      this.setText("go-xp-pct", `${pct}%`);
      this.setText("go-xp-text", `${formatNum(p.xp)} / ${formatNum(p.xpToNext)} XP (+${localWon ? 450 : 180} XP)`);
      const xpFill = document.getElementById("go-xp-fill");
      if (xpFill) xpFill.style.width = `${pct}%`;
      this.showScreen("gameover");
    }
    showChatBubble(sender, text) {
      const el = document.getElementById(sender === 1 ? "chat-bubble-p1" : "chat-bubble-p2");
      if (!el) return;
      el.textContent = text;
      el.classList.add("show");
      this.audio.playChatPop();
      if (this.chatTimeouts[sender] !== null) {
        window.clearTimeout(this.chatTimeouts[sender]);
      }
      this.chatTimeouts[sender] = window.setTimeout(() => {
        el.classList.remove("show");
      }, 2600);
    }
    showBanner(msg, tone) {
      this.eventBanner.textContent = msg;
      this.eventBanner.className = `show tone-${tone}`;
      if (this.bannerTimeout !== null) {
        window.clearTimeout(this.bannerTimeout);
      }
      this.bannerTimeout = window.setTimeout(() => {
        this.eventBanner.classList.remove("show");
      }, 2400);
    }
    updateProfileUI() {
      const p = this.settings.profile;
      this.setText("home-name", p.name);
      this.setText("home-lvl", String(p.level));
      this.setText("home-league", `\u{1F451} ${getLeagueName(p.trophies)}`);
      this.setText("home-coins", formatNum(p.coins));
      this.setText("home-gems", formatNum(p.gems));
      this.setText("mm-coins", formatNum(p.coins));
      this.setText("mm-gems", formatNum(p.gems));
      this.setText("game-coins", formatNum(p.coins));
      const homeAv = document.getElementById("home-avatar");
      if (homeAv) homeAv.src = p.avatar;
      const cDef = getCoinSetDef(p.coinSet);
      const mw = document.getElementById("mini-disc-white");
      const mb = document.getElementById("mini-disc-black");
      const mq = document.getElementById("mini-disc-queen");
      if (mw) {
        mw.style.background = `radial-gradient(circle at 35% 30%, ${cDef.light.c0}, ${cDef.light.c1} 70%, ${cDef.light.c2})`;
        mw.style.borderColor = cDef.light.rim;
      }
      if (mb) {
        mb.style.background = `radial-gradient(circle at 35% 30%, ${cDef.dark.c0}, ${cDef.dark.c1} 70%, ${cDef.dark.c2})`;
        mb.style.borderColor = cDef.dark.rim;
      }
      if (mq) {
        mq.style.background = `radial-gradient(circle at 35% 30%, ${cDef.queen.c0}, ${cDef.queen.c1} 70%, ${cDef.queen.c2})`;
        mq.style.borderColor = cDef.queen.rim;
      }
      const today = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const claimed = p.dailyClaimedDate === today;
      const claimBtn = document.getElementById("btn-claim-daily");
      if (claimBtn) {
        claimBtn.disabled = claimed;
        claimBtn.textContent = claimed ? "CLAIMED" : "CLAIM";
      }
      this.setText("daily-sub", claimed ? "Come back tomorrow!" : "Lucky Bonus Available!");
    }
    updateToggleLabels() {
      const g = document.getElementById("btn-game-guide");
      const m = document.getElementById("btn-game-mute");
      const bgm = document.getElementById("btn-game-music");
      if (g) {
        g.classList.toggle("on", this.settings.aimGuide);
        g.textContent = this.settings.aimGuide ? "Aim: ON" : "Aim: OFF";
      }
      const sfxMuted = this.audio.isSfxMuted();
      if (m) {
        m.classList.toggle("on", !sfxMuted);
        m.textContent = sfxMuted ? "SFX: OFF" : "SFX: ON";
      }
      const musicOn = this.audio.isMusicEnabled() && this.audio.getMusicVolume() > 0;
      if (bgm) {
        bgm.classList.toggle("on", musicOn);
        bgm.textContent = musicOn ? "\u266A ON" : "\u266A OFF";
      }
    }
    updateTimerUI() {
      const ring = document.getElementById("timer-ring");
      const text = document.getElementById("timer-text");
      if (!ring || !text) return;
      const isTimed = this.matchType === "online" || this.matchType === "friends" || this.matchType === "ai";
      if (!isTimed) {
        ring.style.setProperty("--timer-deg", "360deg");
        text.textContent = "VS";
        return;
      }
      const secs = Math.ceil(this.turnTimer);
      const deg = Math.round(this.turnTimer / this.turnDuration * 360);
      ring.style.setProperty("--timer-deg", `${deg}deg`);
      text.textContent = `${String(secs).padStart(2, "0")}s`;
    }
    updateHUD() {
      const card1 = document.getElementById("card-p1");
      const card2 = document.getElementById("card-p2");
      const p1Av = document.getElementById("hud-p1-avatar");
      const p2Av = document.getElementById("hud-p2-avatar");
      const q1 = document.getElementById("queen-p1");
      const q2 = document.getElementById("queen-p2");
      const roomPill = document.getElementById("game-room-pill");
      const isPractice = this.rules.mode === "practice";
      const isP1Local = this.matchType !== "friends" && this.matchType !== "online" ? true : this.net.localPlayer === 1;
      card1.classList.toggle("active", this.rules.activePlayer === 1);
      card1.classList.toggle("dimmed", this.rules.activePlayer !== 1);
      card2.classList.toggle("active", !isPractice && this.rules.activePlayer === 2);
      card2.classList.toggle("dimmed", isPractice || this.rules.activePlayer !== 2);
      const p1Profile = isP1Local ? this.settings.profile : this.opponentInfo;
      const p2Profile = isP1Local ? this.opponentInfo : this.settings.profile;
      if (p1Av) p1Av.src = p1Profile.avatar;
      if (p2Av) p2Av.src = p2Profile.avatar;
      this.setText("name-p1", isPractice ? "PRACTICE" : p1Profile.name);
      this.setText("name-p2", isPractice ? "BOARD" : p2Profile.name);
      this.setText("hud-p1-lvl", String(p1Profile.level));
      this.setText("hud-p2-lvl", String(p2Profile.level));
      this.setText("score-p1", String(this.rules.p1Score));
      this.setText("score-p2", String(this.rules.p2Score));
      q1.classList.toggle(
        "visible",
        this.rules.queenState === "covered-p1" || this.rules.queenState === "pending-p1"
      );
      q1.textContent = this.rules.queenState === "pending-p1" ? "COVER!" : "QUEEN";
      q2.classList.toggle(
        "visible",
        this.rules.queenState === "covered-p2" || this.rules.queenState === "pending-p2"
      );
      q2.textContent = this.rules.queenState === "pending-p2" ? "COVER!" : "QUEEN";
      const modeLabel = this.rules.mode === "practice" ? "SOLO PRACTICE" : this.matchType === "online" ? "ONLINE 1v1" : this.matchType === "friends" ? "PRIVATE ROOM" : this.matchType === "ai" ? "VS COMPUTER" : `${this.rules.mode.toUpperCase()} 2P`;
      this.setText("mode-ribbon", modeLabel);
      if (this.matchType === "friends" && this.net.roomCode) {
        roomPill.style.display = "inline-flex";
        roomPill.textContent = `ROOM: ${this.net.roomCode}`;
      } else {
        roomPill.style.display = "none";
      }
      const whitePocketed = 9 - this.rules.p1CoinsLeft;
      const blackPocketed = 9 - this.rules.p2CoinsLeft;
      const queenPocketed = this.rules.queenState === "on-board" ? 0 : 1;
      this.setText("count-white", `${whitePocketed}/9`);
      this.setText("count-black", `${blackPocketed}/9`);
      this.setText("count-queen", `${queenPocketed}/1`);
      if (this.phase !== "aiming") {
        this.setText("turn-prompt", "Pieces in motion\u2026");
      } else if (!this.canLocalPlayerAct()) {
        const oppName = this.rules.activePlayer === 1 ? p1Profile.name : p2Profile.name;
        this.setText("turn-prompt", `${oppName} is aiming\u2026`);
      } else {
        this.setText("turn-prompt", "Drag striker to position \u2022 Pull back to flick");
      }
      this.updateTimerUI();
    }
    loop(now) {
      const dt = Math.min(0.05, Math.max(0, (now - this.lastRafTime) / 1e3));
      this.lastRafTime = now;
      if (!this.paused) {
        this.stepSimulation(dt);
      }
      if (this.uiScreen === "title") {
        this.previewRenderer.updateParticles(dt);
        this.previewRenderer.render(
          this.previewWorld,
          1,
          "aiming",
          true,
          { dragging: false, pullX: 0.5, pullY: 0.828, angle: -Math.PI / 2, power: 0, valid: false },
          false,
          this.settings.profile.strikerSkin,
          false,
          this.settings.profile.coinSet
        );
      } else if (this.uiScreen === "playing") {
        const striker = this.world.getStriker();
        const valid = striker && striker.active ? isStrikerPlacementValid(this.world.pieces, striker.x, striker.y, this.world.cfg) : true;
        this.renderer.render(
          this.world,
          this.rules.activePlayer,
          this.phase,
          valid,
          this.aim,
          this.settings.aimGuide,
          this.settings.profile.strikerSkin,
          this.canLocalPlayerAct(),
          this.settings.profile.coinSet
        );
      }
      requestAnimationFrame((t) => this.loop(t));
    }
    registerWindowHandle() {
      const self = this;
      window.game = {
        get state() {
          const s = self.world.getStriker();
          const canonicalScreen = self.uiScreen === "playing" ? "playing" : self.uiScreen === "gameover" ? "gameover" : "title";
          return {
            screen: canonicalScreen,
            uiScreen: self.uiScreen,
            mode: self.rules.mode,
            matchType: self.matchType,
            score: self.rules.p1Score + self.rules.p2Score,
            p1Score: self.rules.p1Score,
            p2Score: self.rules.p2Score,
            activePlayer: self.rules.activePlayer,
            phase: self.phase,
            queenState: self.rules.queenState,
            winner: self.rules.winner,
            activePieceCount: self.world.pieces.filter((p) => p.active).length,
            player: { x: s?.x ?? 0.5, y: s?.y ?? 0.828 },
            lives: 1,
            roomCode: self.net.roomCode
          };
        },
        sim(seconds) {
          const steps = Math.max(1, Math.round(seconds * 60));
          const dt = seconds / steps;
          for (let i = 0; i < steps; i++) {
            self.stepSimulation(dt);
          }
          const striker = self.world.getStriker();
          const valid = striker && striker.active ? isStrikerPlacementValid(self.world.pieces, striker.x, striker.y, self.world.cfg) : true;
          self.renderer.render(
            self.world,
            self.rules.activePlayer,
            self.phase,
            valid,
            self.aim,
            self.settings.aimGuide,
            self.settings.profile.strikerSkin,
            self.canLocalPlayerAct(),
            self.settings.profile.coinSet
          );
        },
        pause() {
          self.paused = true;
        },
        resume() {
          self.paused = false;
        },
        startMode(mode) {
          self.startMatch(mode, mode === "practice" ? "practice" : "local");
        },
        shoot(angleRad, power01) {
          return self.fireStriker(angleRad, power01, false);
        },
        setStrikerX(x) {
          self.setStrikerPosition(x, false);
        },
        loadTestScenario(name) {
          self.loadTestScenario(name);
        },
        physicsConfig: self.world.cfg
      };
    }
  };
  async function boot() {
    if (document.fonts && document.fonts.ready) {
      try {
        await document.fonts.ready;
      } catch {
      }
    }
    new CarromDuoGame();
  }
  boot();
})();
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vLi4vb3B0L3BpbGxvd2ZvcnQvd2ViLWtpdC9wbGF0Zm9ybS50cyIsICIuLi9zcmMvcGh5c2ljcy50cyIsICIuLi9zcmMvYWkudHMiLCAiLi4vLi4vb3B0L3BpbGxvd2ZvcnQvd2ViLWtpdC9hdWRpby50cyIsICIuLi9zcmMvYXVkaW8udHMiLCAiLi4vc3JjL2Nvc21ldGljcy50cyIsICIuLi9zcmMvZnJpZW5kcy50cyIsICIuLi9zcmMvbmV0d29yay50cyIsICIuLi9zcmMvcmVuZGVyZXIudHMiLCAiLi4vc3JjL3J1bGVzLnRzIiwgIi4uL3NyYy92b2ljZS50cyIsICIuLi9zcmMvbWFpbi50cyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsiLyoqXG4gKiBAZmlsZW92ZXJ2aWV3IFBsYXRmb3JtIHN0b3JhZ2UsIGF1dG8tc2F2ZSwgYW5kIHRvdWNoLWdhbWVwYWQgaGVscGVycyBmb3JcbiAqIFBpbGxvd2ZvcnQgV2ViIGdhbWVzLlxuICpcbiAqIFdyYXBzIGB3aW5kb3cucGlsbG93Zm9ydD8uc3RvcmFnZWAgKHdpdGggYSBzYWZlIGBsb2NhbFN0b3JhZ2VgIGZhbGxiYWNrIGZvclxuICogbG9jYWwgcGxheXRlc3RzIGFuZCBzdGFuZGFsb25lIHByZXZpZXdzKSBhbmQgYHdpbmRvdy5waWxsb3dmb3J0Py5nYW1lcGFkYFxuICogc28gZ2FtZXMgZG8gbm90IG5lZWQgdG8gcmUtaW1wbGVtZW50IHBlcnNpc3RlbmNlIHBsdW1iaW5nIG9yIHJlYWQgU0RLIGAuZC50c2BcbiAqIGZpbGVzIG9uIGV2ZXJ5IGJ1aWxkLlxuICovXG5cbi8qKiBBIHRvdWNoLWdhbWVwYWQgYnV0dG9uIHNwZWMgbWF0Y2hpbmcgYHBpbGxvd2ZvcnQvZ2FtZXBhZC5kLnRzYC4gKi9cbmV4cG9ydCB0eXBlIEdhbWVwYWRCdXR0b24gPSB0cnVlIHwgc3RyaW5nIHwge2xhYmVsOiBzdHJpbmc7IGtleTogc3RyaW5nfTtcblxuLyoqIFRvdWNoLWdhbWVwYWQgY29udHJvbCBsYXlvdXQgbWF0Y2hpbmcgYHBpbGxvd2ZvcnQvZ2FtZXBhZC5kLnRzYC4gKi9cbmV4cG9ydCBpbnRlcmZhY2UgR2FtZXBhZENvbnRyb2xzIHtcbiAgZHBhZD86IHRydWUgfCAnYXJyb3dzJyB8ICd3YXNkJztcbiAgYT86IEdhbWVwYWRCdXR0b247XG4gIGI/OiBHYW1lcGFkQnV0dG9uO1xuICB4PzogR2FtZXBhZEJ1dHRvbjtcbiAgeT86IEdhbWVwYWRCdXR0b247XG4gIGxvb2s/OiAoZHg6IG51bWJlciwgZHk6IG51bWJlcikgPT4gdm9pZDtcbiAgem9vbT86IHRydWU7XG59XG5cbi8qKiBPcHRpb25zIGZvciByZWdpc3RlckF1dG9TYXZlKCksIG1hdGNoaW5nIGBwaWxsb3dmb3J0L3N0b3JhZ2UuZC50c2AuICovXG5leHBvcnQgaW50ZXJmYWNlIEF1dG9TYXZlT3B0aW9ucyB7XG4gIC8qKiBQZXJpb2RpYyBzYXZlIGludGVydmFsIGluIG1zIChkZWZhdWx0IDEwMDAwLCBtaW4gMTAwMDsgMCBkaXNhYmxlcykuICovXG4gIGludGVydmFsTXM/OiBudW1iZXI7XG4gIC8qKiBXaGVuIHNldCwgcGVyc2lzdHMgdGhlIGNhbGxiYWNrJ3MgcmV0dXJuIHZhbHVlIHVuZGVyIHRoaXMgc2luZ2xlIGtleS4gKi9cbiAga2V5Pzogc3RyaW5nO1xufVxuXG4vKiogQ2FsbGJhY2sgcGFzc2VkIHRvIHJlZ2lzdGVyQXV0b1NhdmUoKS4gKi9cbmV4cG9ydCB0eXBlIEF1dG9TYXZlQ2FsbGJhY2sgPSAoXG4gIHJlYXNvbjogc3RyaW5nLFxuKSA9PlxuICB8IFJlY29yZDxzdHJpbmcsIHVua25vd24+XG4gIHwgdW5rbm93blxuICB8IHZvaWRcbiAgfCBQcm9taXNlPFJlY29yZDxzdHJpbmcsIHVua25vd24+IHwgdW5rbm93biB8IHZvaWQ+O1xuXG5pbnRlcmZhY2UgUGlsbG93Zm9ydFN0b3JhZ2Uge1xuICBnZXQ8VCA9IHVua25vd24+KGtleTogc3RyaW5nLCBkZWZhdWx0VmFsdWU/OiBUKTogUHJvbWlzZTxUIHwgbnVsbD47XG4gIHNldDxUPihrZXk6IHN0cmluZywgdmFsdWU6IFQpOiBQcm9taXNlPFQ+O1xuICBkZWxldGUoa2V5OiBzdHJpbmcpOiBQcm9taXNlPHZvaWQ+O1xuICBvbkF1dG9TYXZlKGNhbGxiYWNrOiBBdXRvU2F2ZUNhbGxiYWNrLCBvcHRpb25zPzogQXV0b1NhdmVPcHRpb25zKTogKCkgPT4gdm9pZDtcbn1cblxuaW50ZXJmYWNlIFBpbGxvd2ZvcnRHbG9iYWwge1xuICBzdG9yYWdlPzogUGlsbG93Zm9ydFN0b3JhZ2U7XG4gIGdhbWVwYWQ/OiB7XG4gICAgc2V0Q29udHJvbHMoY29udHJvbHM6IEdhbWVwYWRDb250cm9scyB8IG51bGwpOiB2b2lkO1xuICB9O1xufVxuXG4vKipcbiAqIE1heCB0aW1lIChtcykgdG8gd2FpdCBmb3IgdGhlIHBhcmVudC1mcmFtZSBzdG9yYWdlIGJyaWRnZSBiZWZvcmUgZmFsbGluZyBiYWNrXG4gKiB0byBgbG9jYWxTdG9yYWdlYC4gUHJldmVudHMgMTVzIGZyZWV6ZXMgd2hlbiBhIGdhbWUgaXMgZW1iZWRkZWQgaW4gYW4gaWZyYW1lXG4gKiB3aXRob3V0IFBpbGxvd2ZvcnQncyBzdG9yYWdlIGhvc3QgKGUuZy4gWmlwbGluZSBTeFMgb3IgQ3Jvd2RQaXgpLlxuICovXG5jb25zdCBIT1NUX1NUT1JBR0VfVElNRU9VVF9NUyA9IDIwMDA7XG5cbi8qKiBTdG9yYWdlIGluc3RhbmNlcyB0aGF0IHRpbWVkIG91dCB3aXRoIG5vIGhvc3QgcmVzcG9uZGVyIChjaXJjdWl0IGJyZWFrZXIpLiAqL1xuY29uc3QgdGltZWRPdXRTdG9yYWdlcyA9IG5ldyBXZWFrU2V0PFBpbGxvd2ZvcnRTdG9yYWdlPigpO1xuXG5mdW5jdGlvbiBnZXRQaWxsb3dmb3J0KCk6IFBpbGxvd2ZvcnRHbG9iYWwgfCB1bmRlZmluZWQge1xuICByZXR1cm4gKGdsb2JhbFRoaXMgYXMge3BpbGxvd2ZvcnQ/OiBQaWxsb3dmb3J0R2xvYmFsfSkucGlsbG93Zm9ydDtcbn1cblxuZnVuY3Rpb24gY2FsbEhvc3RTdG9yYWdlPFQ+KFxuICBzdG9yYWdlOiBQaWxsb3dmb3J0U3RvcmFnZSxcbiAgZm46ICgpID0+IFByb21pc2U8VD4sXG4pOiBQcm9taXNlPFQ+IHtcbiAgaWYgKHRpbWVkT3V0U3RvcmFnZXMuaGFzKHN0b3JhZ2UpKSB7XG4gICAgcmV0dXJuIFByb21pc2UucmVqZWN0KG5ldyBFcnJvcignSG9zdCBzdG9yYWdlIHRpbWVkIG91dCcpKTtcbiAgfVxuICByZXR1cm4gbmV3IFByb21pc2U8VD4oKHJlc29sdmUsIHJlamVjdCkgPT4ge1xuICAgIGxldCBzZXR0bGVkID0gZmFsc2U7XG4gICAgY29uc3QgdGltZXIgPSBzZXRUaW1lb3V0KCgpID0+IHtcbiAgICAgIGlmIChzZXR0bGVkKSByZXR1cm47XG4gICAgICBzZXR0bGVkID0gdHJ1ZTtcbiAgICAgIHRpbWVkT3V0U3RvcmFnZXMuYWRkKHN0b3JhZ2UpO1xuICAgICAgY29uc29sZS53YXJuKFxuICAgICAgICAnW3dlYi1raXRdIGhvc3Qgc3RvcmFnZSB0aW1lZCBvdXQ7IGZhbGxpbmcgYmFjayB0byBsb2NhbFN0b3JhZ2UgZm9yIHRoaXMgc2Vzc2lvbi4nLFxuICAgICAgKTtcbiAgICAgIHJlamVjdChuZXcgRXJyb3IoJ0hvc3Qgc3RvcmFnZSB0aW1lZCBvdXQnKSk7XG4gICAgfSwgSE9TVF9TVE9SQUdFX1RJTUVPVVRfTVMpO1xuXG4gICAgUHJvbWlzZS5yZXNvbHZlKClcbiAgICAgIC50aGVuKGZuKVxuICAgICAgLnRoZW4oXG4gICAgICAgICh2YWx1ZSkgPT4ge1xuICAgICAgICAgIGNsZWFyVGltZW91dCh0aW1lcik7XG4gICAgICAgICAgaWYgKCFzZXR0bGVkKSB7XG4gICAgICAgICAgICBzZXR0bGVkID0gdHJ1ZTtcbiAgICAgICAgICAgIHJlc29sdmUodmFsdWUpO1xuICAgICAgICAgIH1cbiAgICAgICAgfSxcbiAgICAgICAgKGVycikgPT4ge1xuICAgICAgICAgIGNsZWFyVGltZW91dCh0aW1lcik7XG4gICAgICAgICAgaWYgKCFzZXR0bGVkKSB7XG4gICAgICAgICAgICBzZXR0bGVkID0gdHJ1ZTtcbiAgICAgICAgICAgIHJlamVjdChlcnIpO1xuICAgICAgICAgIH1cbiAgICAgICAgfSxcbiAgICAgICk7XG4gIH0pO1xufVxuXG5mdW5jdGlvbiByZWFkTG9jYWxTdG9yYWdlPFQ+KGtleTogc3RyaW5nLCBkZWZhdWx0VmFsdWU6IFQpOiBUIHtcbiAgdHJ5IHtcbiAgICBjb25zdCByYXcgPSBnbG9iYWxUaGlzLmxvY2FsU3RvcmFnZT8uZ2V0SXRlbShrZXkpO1xuICAgIGlmIChyYXcgPT09IG51bGwgfHwgcmF3ID09PSB1bmRlZmluZWQpIHJldHVybiBkZWZhdWx0VmFsdWU7XG4gICAgcmV0dXJuIEpTT04ucGFyc2UocmF3KSBhcyBUO1xuICB9IGNhdGNoIHtcbiAgICByZXR1cm4gZGVmYXVsdFZhbHVlO1xuICB9XG59XG5cbmZ1bmN0aW9uIHdyaXRlTG9jYWxTdG9yYWdlKGtleTogc3RyaW5nLCB2YWx1ZTogdW5rbm93bik6IHZvaWQge1xuICB0cnkge1xuICAgIGlmICh2YWx1ZSA9PT0gdW5kZWZpbmVkKSB7XG4gICAgICBnbG9iYWxUaGlzLmxvY2FsU3RvcmFnZT8ucmVtb3ZlSXRlbShrZXkpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBjb25zdCBzZXJpYWxpemVkID0gSlNPTi5zdHJpbmdpZnkodmFsdWUpO1xuICAgIGlmIChzZXJpYWxpemVkICE9PSB1bmRlZmluZWQpIHtcbiAgICAgIGdsb2JhbFRoaXMubG9jYWxTdG9yYWdlPy5zZXRJdGVtKGtleSwgc2VyaWFsaXplZCk7XG4gICAgfVxuICB9IGNhdGNoIHtcbiAgICAvLyBPcGFxdWUgYmxvYjogaWZyYW1lcyBhbmQgcXVvdGEgZXJyb3JzIHRocm93OyBpZ25vcmUgc2FmZWx5LlxuICB9XG59XG5cbi8qKlxuICogUmVhZHMgcGVyc2lzdGVkIEpTT04gZm9yIGBrZXlgLCBmYWxsaW5nIGJhY2sgdG8gYGxvY2FsU3RvcmFnZWAgYW5kIHRoZW5cbiAqIGBkZWZhdWx0VmFsdWVgIHdoZW4gbWlzc2luZyBvciB1bnJlYWRhYmxlLlxuICovXG5leHBvcnQgYXN5bmMgZnVuY3Rpb24gbG9hZFN0YXRlPFQ+KGtleTogc3RyaW5nLCBkZWZhdWx0VmFsdWU6IFQpOiBQcm9taXNlPFQ+IHtcbiAgY29uc3Qgc3RvcmFnZSA9IGdldFBpbGxvd2ZvcnQoKT8uc3RvcmFnZTtcbiAgaWYgKHN0b3JhZ2U/LmdldCkge1xuICAgIHRyeSB7XG4gICAgICBjb25zdCB2YWx1ZSA9IGF3YWl0IGNhbGxIb3N0U3RvcmFnZShzdG9yYWdlLCAoKSA9PlxuICAgICAgICBzdG9yYWdlLmdldDxUPihrZXksIGRlZmF1bHRWYWx1ZSksXG4gICAgICApO1xuICAgICAgcmV0dXJuIHZhbHVlID09PSBudWxsIHx8IHZhbHVlID09PSB1bmRlZmluZWQgPyBkZWZhdWx0VmFsdWUgOiB2YWx1ZTtcbiAgICB9IGNhdGNoIHtcbiAgICAgIC8vIEZhbGwgdGhyb3VnaCB0byBsb2NhbFN0b3JhZ2UgZmFsbGJhY2suXG4gICAgfVxuICB9XG4gIHJldHVybiByZWFkTG9jYWxTdG9yYWdlKGtleSwgZGVmYXVsdFZhbHVlKTtcbn1cblxuLyoqXG4gKiBQZXJzaXN0cyBKU09OLXNlcmlhbGl6YWJsZSBgdmFsdWVgIHVuZGVyIGBrZXlgIHZpYSBwbGF0Zm9ybSBzdG9yYWdlLCBmYWxsaW5nXG4gKiBiYWNrIHRvIGBsb2NhbFN0b3JhZ2VgLiBOZXZlciB0aHJvd3Mgb24gc3RvcmFnZSB1bmF2YWlsYWJpbGl0eS5cbiAqL1xuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIHNhdmVTdGF0ZTxUPihrZXk6IHN0cmluZywgdmFsdWU6IFQpOiBQcm9taXNlPFQ+IHtcbiAgY29uc3Qgc3RvcmFnZSA9IGdldFBpbGxvd2ZvcnQoKT8uc3RvcmFnZTtcbiAgaWYgKHN0b3JhZ2U/LnNldCkge1xuICAgIHRyeSB7XG4gICAgICByZXR1cm4gYXdhaXQgY2FsbEhvc3RTdG9yYWdlKHN0b3JhZ2UsICgpID0+IHN0b3JhZ2Uuc2V0KGtleSwgdmFsdWUpKTtcbiAgICB9IGNhdGNoIHtcbiAgICAgIC8vIEZhbGwgdGhyb3VnaCB0byBsb2NhbFN0b3JhZ2UgZmFsbGJhY2suXG4gICAgfVxuICB9XG4gIHdyaXRlTG9jYWxTdG9yYWdlKGtleSwgdmFsdWUpO1xuICByZXR1cm4gdmFsdWU7XG59XG5cbi8qKiBEZWxldGVzIGBrZXlgIGZyb20gcGxhdGZvcm0gc3RvcmFnZSAob3IgYGxvY2FsU3RvcmFnZWAgZmFsbGJhY2spLiAqL1xuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIGRlbGV0ZVN0YXRlKGtleTogc3RyaW5nKTogUHJvbWlzZTx2b2lkPiB7XG4gIGNvbnN0IHN0b3JhZ2UgPSBnZXRQaWxsb3dmb3J0KCk/LnN0b3JhZ2U7XG4gIGlmIChzdG9yYWdlPy5kZWxldGUpIHtcbiAgICB0cnkge1xuICAgICAgYXdhaXQgY2FsbEhvc3RTdG9yYWdlKHN0b3JhZ2UsICgpID0+IHN0b3JhZ2UuZGVsZXRlKGtleSkpO1xuICAgICAgcmV0dXJuO1xuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gRmFsbCB0aHJvdWdoIHRvIGxvY2FsU3RvcmFnZSBmYWxsYmFjay5cbiAgICB9XG4gIH1cbiAgdHJ5IHtcbiAgICBnbG9iYWxUaGlzLmxvY2FsU3RvcmFnZT8ucmVtb3ZlSXRlbShrZXkpO1xuICB9IGNhdGNoIHtcbiAgICAvLyBJZ25vcmUgaW4gb3BhcXVlIGlmcmFtZXMuXG4gIH1cbn1cblxuZnVuY3Rpb24gbWlycm9yQXV0b1NhdmVUb0xvY2FsU3RvcmFnZShcbiAgZGF0YTogdW5rbm93bixcbiAgb3B0aW9uczogQXV0b1NhdmVPcHRpb25zLFxuKTogdm9pZCB7XG4gIGlmIChkYXRhID09PSB1bmRlZmluZWQgfHwgZGF0YSA9PT0gbnVsbCkgcmV0dXJuO1xuICBpZiAob3B0aW9ucy5rZXkpIHtcbiAgICB3cml0ZUxvY2FsU3RvcmFnZShvcHRpb25zLmtleSwgZGF0YSk7XG4gIH0gZWxzZSBpZiAodHlwZW9mIGRhdGEgPT09ICdvYmplY3QnICYmICFBcnJheS5pc0FycmF5KGRhdGEpKSB7XG4gICAgZm9yIChjb25zdCBbaywgdl0gb2YgT2JqZWN0LmVudHJpZXMoZGF0YSBhcyBSZWNvcmQ8c3RyaW5nLCB1bmtub3duPikpIHtcbiAgICAgIGlmICh2ICE9PSB1bmRlZmluZWQpIHdyaXRlTG9jYWxTdG9yYWdlKGssIHYpO1xuICAgIH1cbiAgfVxufVxuXG5hc3luYyBmdW5jdGlvbiBwZXJzaXN0QXV0b1NhdmVSZXN1bHQoXG4gIGRhdGE6IHVua25vd24sXG4gIG9wdGlvbnM6IEF1dG9TYXZlT3B0aW9ucyxcbik6IFByb21pc2U8dm9pZD4ge1xuICBpZiAoZGF0YSA9PT0gdW5kZWZpbmVkIHx8IGRhdGEgPT09IG51bGwpIHJldHVybjtcbiAgaWYgKG9wdGlvbnMua2V5KSB7XG4gICAgYXdhaXQgc2F2ZVN0YXRlKG9wdGlvbnMua2V5LCBkYXRhKTtcbiAgfSBlbHNlIGlmICh0eXBlb2YgZGF0YSA9PT0gJ29iamVjdCcgJiYgIUFycmF5LmlzQXJyYXkoZGF0YSkpIHtcbiAgICBhd2FpdCBQcm9taXNlLmFsbChcbiAgICAgIE9iamVjdC5lbnRyaWVzKGRhdGEgYXMgUmVjb3JkPHN0cmluZywgdW5rbm93bj4pXG4gICAgICAgIC5maWx0ZXIoKFssIHZdKSA9PiB2ICE9PSB1bmRlZmluZWQpXG4gICAgICAgIC5tYXAoKFtrLCB2XSkgPT4gc2F2ZVN0YXRlKGssIHYpKSxcbiAgICApO1xuICB9XG59XG5cbi8qKlxuICogUmVnaXN0ZXJzIGFuIGF1dG8tc2F2ZSBjYWxsYmFjayB1c2luZyBgcGlsbG93Zm9ydC5zdG9yYWdlLm9uQXV0b1NhdmVgIHdoZW5cbiAqIGF2YWlsYWJsZSwgb3IgZmFsbHMgYmFjayB0byBgdmlzaWJpbGl0eWNoYW5nZWAsIGBwYWdlaGlkZWAsIGFuZCBhIHBlcmlvZGljXG4gKiB0aW1lciB3cml0aW5nIHRocm91Z2ggYHNhdmVTdGF0ZWAuIFJldHVybnMgYHVuc3Vic2NyaWJlKClgLlxuICovXG5leHBvcnQgZnVuY3Rpb24gcmVnaXN0ZXJBdXRvU2F2ZShcbiAgY2FsbGJhY2s6IEF1dG9TYXZlQ2FsbGJhY2ssXG4gIG9wdGlvbnM6IEF1dG9TYXZlT3B0aW9ucyA9IHt9LFxuKTogKCkgPT4gdm9pZCB7XG4gIGNvbnN0IHN0b3JhZ2UgPSBnZXRQaWxsb3dmb3J0KCk/LnN0b3JhZ2U7XG4gIGlmIChzdG9yYWdlPy5vbkF1dG9TYXZlICYmICF0aW1lZE91dFN0b3JhZ2VzLmhhcyhzdG9yYWdlKSkge1xuICAgIHJldHVybiBzdG9yYWdlLm9uQXV0b1NhdmUoYXN5bmMgKHJlYXNvbikgPT4ge1xuICAgICAgY29uc3QgZGF0YSA9IGF3YWl0IGNhbGxiYWNrKHJlYXNvbik7XG4gICAgICBpZiAodGltZWRPdXRTdG9yYWdlcy5oYXMoc3RvcmFnZSkpIHtcbiAgICAgICAgYXdhaXQgcGVyc2lzdEF1dG9TYXZlUmVzdWx0KGRhdGEsIG9wdGlvbnMpO1xuICAgICAgICByZXR1cm4gdW5kZWZpbmVkO1xuICAgICAgfVxuICAgICAgLy8gTWlycm9yIHRvIGxvY2FsU3RvcmFnZSAoY2F1Z2h0IG5vLW9wIGluIHJlYWwgUGlsbG93Zm9ydCBnYW1lIGlmcmFtZXMpXG4gICAgICAvLyBzbyBob3N0bGVzcyBpZnJhbWVzIHN0aWxsIHBlcnNpc3QgaWYgbm8gZWFybGllciByZWFkIHRpbWVkIG91dCwgd2hpbGVcbiAgICAgIC8vIHJldHVybmluZyBgZGF0YWAgcHJlc2VydmVzIHN0b3JhZ2UuanMncyBzZXRCYXRjaCArIGZsdXNoSW1tZWRpYXRlLlxuICAgICAgbWlycm9yQXV0b1NhdmVUb0xvY2FsU3RvcmFnZShkYXRhLCBvcHRpb25zKTtcbiAgICAgIHJldHVybiBkYXRhO1xuICAgIH0sIG9wdGlvbnMpO1xuICB9XG5cbiAgbGV0IGRpc3Bvc2VkID0gZmFsc2U7XG4gIGNvbnN0IHJ1biA9IGFzeW5jIChyZWFzb246IHN0cmluZykgPT4ge1xuICAgIGlmIChkaXNwb3NlZCkgcmV0dXJuO1xuICAgIHRyeSB7XG4gICAgICBjb25zdCBkYXRhID0gYXdhaXQgY2FsbGJhY2socmVhc29uKTtcbiAgICAgIGF3YWl0IHBlcnNpc3RBdXRvU2F2ZVJlc3VsdChkYXRhLCBvcHRpb25zKTtcbiAgICB9IGNhdGNoIChlcnJvcikge1xuICAgICAgY29uc29sZS5lcnJvcignW3dlYi1raXRdIGF1dG8tc2F2ZTonLCBlcnJvcik7XG4gICAgfVxuICB9O1xuXG4gIGNvbnN0IGFib3J0ID0gbmV3IEFib3J0Q29udHJvbGxlcigpO1xuICBjb25zdCBsaXN0ZW5lck9wdHMgPSB7c2lnbmFsOiBhYm9ydC5zaWduYWx9O1xuICBjb25zdCBkb2MgPSAoZ2xvYmFsVGhpcyBhcyB7ZG9jdW1lbnQ/OiBEb2N1bWVudH0pLmRvY3VtZW50O1xuICBjb25zdCB3aW4gPSAoZ2xvYmFsVGhpcyBhcyB7d2luZG93PzogV2luZG93fSkud2luZG93O1xuICBkb2M/LmFkZEV2ZW50TGlzdGVuZXIoXG4gICAgJ3Zpc2liaWxpdHljaGFuZ2UnLFxuICAgICgpID0+IHtcbiAgICAgIGlmIChkb2M/LnZpc2liaWxpdHlTdGF0ZSA9PT0gJ2hpZGRlbicpIHZvaWQgcnVuKCd2aXNpYmlsaXR5Y2hhbmdlJyk7XG4gICAgfSxcbiAgICBsaXN0ZW5lck9wdHMsXG4gICk7XG4gIHdpbj8uYWRkRXZlbnRMaXN0ZW5lcigncGFnZWhpZGUnLCAoKSA9PiB2b2lkIHJ1bigncGFnZWhpZGUnKSwgbGlzdGVuZXJPcHRzKTtcblxuICBjb25zdCByYXdJbnRlcnZhbCA9IG9wdGlvbnMuaW50ZXJ2YWxNcyA/PyAxMDAwMDtcbiAgbGV0IHRpbWVyOiBSZXR1cm5UeXBlPHR5cGVvZiBzZXRJbnRlcnZhbD4gfCBudWxsID0gbnVsbDtcbiAgaWYgKE51bWJlci5pc0Zpbml0ZShyYXdJbnRlcnZhbCkgJiYgcmF3SW50ZXJ2YWwgPiAwKSB7XG4gICAgY29uc3QgY2xhbXBlZE1zID0gTWF0aC5tYXgoMTAwMCwgcmF3SW50ZXJ2YWwpO1xuICAgIHRpbWVyID0gc2V0SW50ZXJ2YWwoKCkgPT4gdm9pZCBydW4oJ2ludGVydmFsJyksIGNsYW1wZWRNcyk7XG4gIH1cblxuICByZXR1cm4gKCkgPT4ge1xuICAgIGRpc3Bvc2VkID0gdHJ1ZTtcbiAgICBhYm9ydC5hYm9ydCgpO1xuICAgIGlmICh0aW1lciAhPT0gbnVsbCkgY2xlYXJJbnRlcnZhbCh0aW1lcik7XG4gIH07XG59XG5cbi8qKlxuICogU2hvd3Mgb3IgdXBkYXRlcyB0b3VjaCBjb250cm9scyBvbiBwaG9uZXMsIG9yIGhpZGVzIHRoZW0gd2hlbiBgbnVsbGAuXG4gKiBTYWZlIG5vLW9wIHdoZW4gdGhlIHRvdWNoLWdhbWVwYWQgc2NyaXB0IGlzIG5vdCBsb2FkZWQuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBzZXRUb3VjaENvbnRyb2xzKGNvbnRyb2xzOiBHYW1lcGFkQ29udHJvbHMgfCBudWxsKTogdm9pZCB7XG4gIHRyeSB7XG4gICAgKFxuICAgICAgZ2xvYmFsVGhpcyBhcyB7cGlsbG93Zm9ydD86IFBpbGxvd2ZvcnRHbG9iYWx9XG4gICAgKS5waWxsb3dmb3J0Py5nYW1lcGFkPy5zZXRDb250cm9scyhjb250cm9scyk7XG4gIH0gY2F0Y2gge1xuICAgIC8vIElnbm9yZSBpZiB0b3VjaC1nYW1lcGFkIGhvc3Qgc2NyaXB0IGlzIHVuYXZhaWxhYmxlLlxuICB9XG59XG4iLCAiaW1wb3J0IHsgUGh5c2ljc0NvbmZpZywgUGh5c2ljc0V2ZW50LCBQaWVjZSwgUGllY2VLaW5kIH0gZnJvbSAnLi90eXBlcyc7XG5cbmV4cG9ydCBjb25zdCBERUZBVUxUX1BIWVNJQ1NfQ09ORklHOiBQaHlzaWNzQ29uZmlnID0ge1xuICBmaXhlZER0OiAxIC8gMTIwLFxuICBzdWJzdGVwczogNCxcbiAgY29pblJhZGl1czogMC4wMjk1LFxuICBzdHJpa2VyUmFkaXVzOiAwLjAzODUsXG4gIGNvaW5NYXNzOiAxLjAsXG4gIHN0cmlrZXJNYXNzOiAyLjM1LFxuICByZXN0aXR1dGlvbkNvaW46IDAuODcsXG4gIHJlc3RpdHV0aW9uU3RyaWtlcjogMC44OSxcbiAgcmVzdGl0dXRpb25DdXNoaW9uOiAwLjc3LFxuICBraW5ldGljRnJpY3Rpb246IDAuNTYsXG4gIGxpbmVhckRhbXBpbmc6IDAuMzQsXG4gIHN0b3BTcGVlZDogMC4wMDQ1LFxuICBtYXhTdHJpa2VyU3BlZWQ6IDIuNTUsXG4gIG1heFB1bGxEaXN0OiAwLjIyNSxcbiAgbWluUHVsbERpc3Q6IDAuMDI0LFxuICBwb2NrZXRPZmZzZXQ6IDAuMDU0LFxuICBwb2NrZXRWaXN1YWxSYWRpdXM6IDAuMDQ5LFxuICBwb2NrZXRDYXB0dXJlQ29pbjogMC4wNDIsXG4gIHBvY2tldENhcHR1cmVTdHJpa2VyOiAwLjAzOCxcbiAgamF3T2Zmc2V0OiAwLjEwNixcbiAgamF3UmFkaXVzOiAwLjAwNixcbiAgYmFzZWxpbmVZMTogMC44MjgsXG4gIGJhc2VsaW5lWTI6IDAuMTcyLFxuICBiYXNlbGluZU1pblg6IDAuMjIyLFxuICBiYXNlbGluZU1heFg6IDAuNzc4LFxufTtcblxuZXhwb3J0IGludGVyZmFjZSBWZWMyIHtcbiAgeDogbnVtYmVyO1xuICB5OiBudW1iZXI7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBnZXRQb2NrZXRzKGNmZzogUGh5c2ljc0NvbmZpZyk6IFZlYzJbXSB7XG4gIGNvbnN0IHAgPSBjZmcucG9ja2V0T2Zmc2V0O1xuICByZXR1cm4gW1xuICAgIHsgeDogcCwgeTogcCB9LFxuICAgIHsgeDogMSAtIHAsIHk6IHAgfSxcbiAgICB7IHg6IHAsIHk6IDEgLSBwIH0sXG4gICAgeyB4OiAxIC0gcCwgeTogMSAtIHAgfSxcbiAgXTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGdldFBvY2tldEphd3MoY2ZnOiBQaHlzaWNzQ29uZmlnKTogVmVjMltdIHtcbiAgY29uc3QgaiA9IGNmZy5qYXdPZmZzZXQ7XG4gIHJldHVybiBbXG4gICAgLy8gVG9wLWxlZnQgcG9ja2V0IGphd3NcbiAgICB7IHg6IGosIHk6IDAgfSxcbiAgICB7IHg6IDAsIHk6IGogfSxcbiAgICAvLyBUb3AtcmlnaHQgcG9ja2V0IGphd3NcbiAgICB7IHg6IDEgLSBqLCB5OiAwIH0sXG4gICAgeyB4OiAxLCB5OiBqIH0sXG4gICAgLy8gQm90dG9tLWxlZnQgcG9ja2V0IGphd3NcbiAgICB7IHg6IGosIHk6IDEgfSxcbiAgICB7IHg6IDAsIHk6IDEgLSBqIH0sXG4gICAgLy8gQm90dG9tLXJpZ2h0IHBvY2tldCBqYXdzXG4gICAgeyB4OiAxIC0gaiwgeTogMSB9LFxuICAgIHsgeDogMSwgeTogMSAtIGogfSxcbiAgXTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGNyZWF0ZVBpZWNlKFxuICBpZDogc3RyaW5nLFxuICBraW5kOiBQaWVjZUtpbmQsXG4gIHg6IG51bWJlcixcbiAgeTogbnVtYmVyLFxuICBjZmc6IFBoeXNpY3NDb25maWcgPSBERUZBVUxUX1BIWVNJQ1NfQ09ORklHXG4pOiBQaWVjZSB7XG4gIGNvbnN0IGlzU3RyaWtlciA9IGtpbmQgPT09ICdzdHJpa2VyJztcbiAgcmV0dXJuIHtcbiAgICBpZCxcbiAgICBraW5kLFxuICAgIHgsXG4gICAgeSxcbiAgICB2eDogMCxcbiAgICB2eTogMCxcbiAgICByYWRpdXM6IGlzU3RyaWtlciA/IGNmZy5zdHJpa2VyUmFkaXVzIDogY2ZnLmNvaW5SYWRpdXMsXG4gICAgbWFzczogaXNTdHJpa2VyID8gY2ZnLnN0cmlrZXJNYXNzIDogY2ZnLmNvaW5NYXNzLFxuICAgIGFuZ2xlOiAwLFxuICAgIGFuZ1ZlbDogMCxcbiAgICBhY3RpdmU6IHRydWUsXG4gICAgcG9ja2V0aW5nOiBudWxsLFxuICB9O1xufVxuXG4vKipcbiAqIENyZWF0ZXMgdGhlIHRyYWRpdGlvbmFsIDE5LXBpZWNlIENhcnJvbSBzdGFydGluZyBhcnJhbmdlbWVudDpcbiAqIDEgUXVlZW4gaW4gdGhlIGNlbnRlciwgNiBhbHRlcm5hdGluZyBjb2lucyBpbiBpbm5lciByaW5nLFxuICogMTIgY29pbnMgaW4gb3V0ZXIgaGV4YWdvbmFsIHJpbmcgd2l0aCBjbGFzc2ljIFktcGF0dGVybiBmb3IgV2hpdGUuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBjcmVhdGVTdGFuZGFyZFJhY2soY2ZnOiBQaHlzaWNzQ29uZmlnID0gREVGQVVMVF9QSFlTSUNTX0NPTkZJRyk6IFBpZWNlW10ge1xuICBjb25zdCBwaWVjZXM6IFBpZWNlW10gPSBbXTtcbiAgY29uc3QgY3ggPSAwLjU7XG4gIGNvbnN0IGN5ID0gMC41O1xuICBjb25zdCBzcGFjaW5nID0gY2ZnLmNvaW5SYWRpdXMgKiAyICsgMC4wMDE4O1xuXG4gIC8vIENlbnRlciBRdWVlblxuICBwaWVjZXMucHVzaChjcmVhdGVQaWVjZSgncXVlZW4nLCAncXVlZW4nLCBjeCwgY3ksIGNmZykpO1xuXG4gIGxldCB3aGl0ZUlkeCA9IDE7XG4gIGxldCBibGFja0lkeCA9IDE7XG5cbiAgLy8gSW5uZXIgcmluZzogNiBjb2lucyBhbHRlcm5hdGluZyB3aGl0ZSAmIGJsYWNrXG4gIC8vIFdoaXRlIGF0IGFuZ2xlcyAtOTAsIDMwLCAxNTAgZGVnIChwb2ludGluZyB0b3dhcmQgcGxheWVyIGJhc2VsaW5lcyAmIFkgYXJtcylcbiAgZm9yIChsZXQgaSA9IDA7IGkgPCA2OyBpKyspIHtcbiAgICBjb25zdCBkZWcgPSAtOTAgKyBpICogNjA7XG4gICAgY29uc3QgcmFkID0gKGRlZyAqIE1hdGguUEkpIC8gMTgwO1xuICAgIGNvbnN0IGtpbmQ6IFBpZWNlS2luZCA9IGkgJSAyID09PSAwID8gJ3doaXRlJyA6ICdibGFjayc7XG4gICAgY29uc3QgaWQgPSBraW5kID09PSAnd2hpdGUnID8gYHcke3doaXRlSWR4Kyt9YCA6IGBiJHtibGFja0lkeCsrfWA7XG4gICAgcGllY2VzLnB1c2goXG4gICAgICBjcmVhdGVQaWVjZShpZCwga2luZCwgY3ggKyBNYXRoLmNvcyhyYWQpICogc3BhY2luZywgY3kgKyBNYXRoLnNpbihyYWQpICogc3BhY2luZywgY2ZnKVxuICAgICk7XG4gIH1cblxuICAvLyBPdXRlciByaW5nOiAxMiBjb2lucyBmb3JtaW5nIHRoZSBoZXhhZ29uXG4gIC8vIFZlcnRpY2VzIGF0IC05MCwgLTMwLCAzMCwgOTAsIDE1MCwgMjEwIGRlZyAocmFkaXVzID0gMiAqIHNwYWNpbmcpXG4gIC8vIEVkZ2UgbWlkcG9pbnRzIGF0IC02MCwgMCwgNjAsIDEyMCwgMTgwLCAyNDAgZGVnIChyYWRpdXMgPSBzcXJ0KDMpICogc3BhY2luZylcbiAgZm9yIChsZXQgaSA9IDA7IGkgPCAxMjsgaSsrKSB7XG4gICAgY29uc3QgZGVnID0gLTkwICsgaSAqIDMwO1xuICAgIGNvbnN0IHJhZCA9IChkZWcgKiBNYXRoLlBJKSAvIDE4MDtcbiAgICBjb25zdCBpc0Nvcm5lciA9IGkgJSAyID09PSAwO1xuICAgIGNvbnN0IGRpc3QgPSBpc0Nvcm5lciA/IHNwYWNpbmcgKiAyIDogc3BhY2luZyAqIE1hdGguc3FydCgzKTtcbiAgICAvLyBDbGFzc2ljIFktcGF0dGVybjogY29ybmVycyBhdCBpPTAsIDQsIDggYXJlIHdoaXRlOyBpPTIsIDYsIDEwIGFyZSBibGFjaztcbiAgICAvLyBXYWl0OiB3ZSBuZWVkIDkgd2hpdGUgdG90YWwgKDMgaW4gaW5uZXIgKyA2IGluIG91dGVyKSBhbmQgOSBibGFjayB0b3RhbCAoMyBpbiBpbm5lciArIDYgaW4gb3V0ZXIpLlxuICAgIC8vIEFsdGVybmF0aW5nIGFyb3VuZCB0aGUgb3V0ZXIgcmluZyBnaXZlcyA2IHdoaXRlIGFuZCA2IGJsYWNrIVxuICAgIGNvbnN0IGtpbmQ6IFBpZWNlS2luZCA9IGkgJSAyID09PSAwID8gJ3doaXRlJyA6ICdibGFjayc7XG4gICAgY29uc3QgaWQgPSBraW5kID09PSAnd2hpdGUnID8gYHcke3doaXRlSWR4Kyt9YCA6IGBiJHtibGFja0lkeCsrfWA7XG4gICAgcGllY2VzLnB1c2goXG4gICAgICBjcmVhdGVQaWVjZShpZCwga2luZCwgY3ggKyBNYXRoLmNvcyhyYWQpICogZGlzdCwgY3kgKyBNYXRoLnNpbihyYWQpICogZGlzdCwgY2ZnKVxuICAgICk7XG4gIH1cblxuICAvLyBTdHJpa2VyIHN0YXJ0cyBvbiBQbGF5ZXIgMSBiYXNlbGluZVxuICBwaWVjZXMucHVzaChjcmVhdGVQaWVjZSgnc3RyaWtlcicsICdzdHJpa2VyJywgMC41LCBjZmcuYmFzZWxpbmVZMSwgY2ZnKSk7XG5cbiAgcmV0dXJuIHBpZWNlcztcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGlzU3RyaWtlclBsYWNlbWVudFZhbGlkKFxuICBwaWVjZXM6IFBpZWNlW10sXG4gIHg6IG51bWJlcixcbiAgeTogbnVtYmVyLFxuICBjZmc6IFBoeXNpY3NDb25maWcgPSBERUZBVUxUX1BIWVNJQ1NfQ09ORklHXG4pOiBib29sZWFuIHtcbiAgaWYgKHggPCBjZmcuYmFzZWxpbmVNaW5YIC0gMWUtNCB8fCB4ID4gY2ZnLmJhc2VsaW5lTWF4WCArIDFlLTQpIHJldHVybiBmYWxzZTtcbiAgZm9yIChjb25zdCBwIG9mIHBpZWNlcykge1xuICAgIGlmICghcC5hY3RpdmUgfHwgcC5raW5kID09PSAnc3RyaWtlcicpIGNvbnRpbnVlO1xuICAgIGNvbnN0IGR4ID0gcC54IC0geDtcbiAgICBjb25zdCBkeSA9IHAueSAtIHk7XG4gICAgY29uc3QgbWluRGlzdCA9IHAucmFkaXVzICsgY2ZnLnN0cmlrZXJSYWRpdXMgKyAwLjAwMjtcbiAgICBpZiAoZHggKiBkeCArIGR5ICogZHkgPCBtaW5EaXN0ICogbWluRGlzdCkge1xuICAgICAgcmV0dXJuIGZhbHNlO1xuICAgIH1cbiAgfVxuICByZXR1cm4gdHJ1ZTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGZpbmRMZWdhbFN0cmlrZXJYKFxuICBwaWVjZXM6IFBpZWNlW10sXG4gIGJhc2VsaW5lWTogbnVtYmVyLFxuICBwcmVmZXJyZWRYOiBudW1iZXIsXG4gIGNmZzogUGh5c2ljc0NvbmZpZyA9IERFRkFVTFRfUEhZU0lDU19DT05GSUdcbik6IG51bWJlciB7XG4gIGNvbnN0IGNsYW1wZWQgPSBNYXRoLm1heChjZmcuYmFzZWxpbmVNaW5YLCBNYXRoLm1pbihjZmcuYmFzZWxpbmVNYXhYLCBwcmVmZXJyZWRYKSk7XG4gIGlmIChpc1N0cmlrZXJQbGFjZW1lbnRWYWxpZChwaWVjZXMsIGNsYW1wZWQsIGJhc2VsaW5lWSwgY2ZnKSkgcmV0dXJuIGNsYW1wZWQ7XG5cbiAgY29uc3Qgc3RlcCA9IDAuMDA4O1xuICBmb3IgKGxldCBvZmZzZXQgPSBzdGVwOyBvZmZzZXQgPD0gMC42NTsgb2Zmc2V0ICs9IHN0ZXApIHtcbiAgICBjb25zdCByaWdodCA9IGNsYW1wZWQgKyBvZmZzZXQ7XG4gICAgaWYgKHJpZ2h0IDw9IGNmZy5iYXNlbGluZU1heFggJiYgaXNTdHJpa2VyUGxhY2VtZW50VmFsaWQocGllY2VzLCByaWdodCwgYmFzZWxpbmVZLCBjZmcpKSB7XG4gICAgICByZXR1cm4gcmlnaHQ7XG4gICAgfVxuICAgIGNvbnN0IGxlZnQgPSBjbGFtcGVkIC0gb2Zmc2V0O1xuICAgIGlmIChsZWZ0ID49IGNmZy5iYXNlbGluZU1pblggJiYgaXNTdHJpa2VyUGxhY2VtZW50VmFsaWQocGllY2VzLCBsZWZ0LCBiYXNlbGluZVksIGNmZykpIHtcbiAgICAgIHJldHVybiBsZWZ0O1xuICAgIH1cbiAgfVxuICByZXR1cm4gY2xhbXBlZDtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGZpbmRPcGVuUmV0dXJuU3BvdChcbiAgcGllY2VzOiBQaWVjZVtdLFxuICByYWRpdXM6IG51bWJlcixcbiAgY2ZnOiBQaHlzaWNzQ29uZmlnID0gREVGQVVMVF9QSFlTSUNTX0NPTkZJR1xuKTogVmVjMiB7XG4gIGNvbnN0IGN4ID0gMC41O1xuICBjb25zdCBjeSA9IDAuNTtcbiAgY29uc3QgaXNDbGVhciA9ICh4OiBudW1iZXIsIHk6IG51bWJlcik6IGJvb2xlYW4gPT4ge1xuICAgIGlmICh4IDwgMC4xNSB8fCB4ID4gMC44NSB8fCB5IDwgMC4xNSB8fCB5ID4gMC44NSkgcmV0dXJuIGZhbHNlO1xuICAgIGZvciAoY29uc3QgcCBvZiBwaWVjZXMpIHtcbiAgICAgIGlmICghcC5hY3RpdmUpIGNvbnRpbnVlO1xuICAgICAgY29uc3QgZHggPSBwLnggLSB4O1xuICAgICAgY29uc3QgZHkgPSBwLnkgLSB5O1xuICAgICAgY29uc3QgbWluRGlzdCA9IHAucmFkaXVzICsgcmFkaXVzICsgMC4wMDM7XG4gICAgICBpZiAoZHggKiBkeCArIGR5ICogZHkgPCBtaW5EaXN0ICogbWluRGlzdCkgcmV0dXJuIGZhbHNlO1xuICAgIH1cbiAgICByZXR1cm4gdHJ1ZTtcbiAgfTtcblxuICBpZiAoaXNDbGVhcihjeCwgY3kpKSByZXR1cm4geyB4OiBjeCwgeTogY3kgfTtcblxuICBmb3IgKGxldCByID0gMC4wMTU7IHIgPCAwLjMyOyByICs9IDAuMDEyKSB7XG4gICAgY29uc3Qgc3RlcHMgPSBNYXRoLm1heCgxMiwgTWF0aC5mbG9vcigoMiAqIE1hdGguUEkgKiByKSAvIDAuMDE1KSk7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBzdGVwczsgaSsrKSB7XG4gICAgICBjb25zdCBhID0gKGkgLyBzdGVwcykgKiBNYXRoLlBJICogMjtcbiAgICAgIGNvbnN0IHggPSBjeCArIE1hdGguY29zKGEpICogcjtcbiAgICAgIGNvbnN0IHkgPSBjeSArIE1hdGguc2luKGEpICogcjtcbiAgICAgIGlmIChpc0NsZWFyKHgsIHkpKSByZXR1cm4geyB4LCB5IH07XG4gICAgfVxuICB9XG4gIHJldHVybiB7IHg6IGN4LCB5OiBjeSB9O1xufVxuXG5leHBvcnQgZnVuY3Rpb24gYXJlUGllY2VzTW92aW5nKHBpZWNlczogUGllY2VbXSwgY2ZnOiBQaHlzaWNzQ29uZmlnID0gREVGQVVMVF9QSFlTSUNTX0NPTkZJRyk6IGJvb2xlYW4ge1xuICBjb25zdCB0aHJlc2hvbGRTcSA9IGNmZy5zdG9wU3BlZWQgKiBjZmcuc3RvcFNwZWVkO1xuICBmb3IgKGNvbnN0IHAgb2YgcGllY2VzKSB7XG4gICAgaWYgKHAucG9ja2V0aW5nICYmIHAucG9ja2V0aW5nLnByb2dyZXNzIDwgMSkgcmV0dXJuIHRydWU7XG4gICAgaWYgKCFwLmFjdGl2ZSkgY29udGludWU7XG4gICAgaWYgKHAudnggKiBwLnZ4ICsgcC52eSAqIHAudnkgPiB0aHJlc2hvbGRTcSkgcmV0dXJuIHRydWU7XG4gIH1cbiAgcmV0dXJuIGZhbHNlO1xufVxuXG5leHBvcnQgY2xhc3MgQ2Fycm9tUGh5c2ljc1dvcmxkIHtcbiAgcHVibGljIGNmZzogUGh5c2ljc0NvbmZpZztcbiAgcHVibGljIHBpZWNlczogUGllY2VbXSA9IFtdO1xuICBwcml2YXRlIHBvY2tldHM6IFZlYzJbXTtcbiAgcHJpdmF0ZSBqYXdzOiBWZWMyW107XG5cbiAgY29uc3RydWN0b3IoY2ZnOiBQaHlzaWNzQ29uZmlnID0gREVGQVVMVF9QSFlTSUNTX0NPTkZJRykge1xuICAgIHRoaXMuY2ZnID0geyAuLi5jZmcgfTtcbiAgICB0aGlzLnBvY2tldHMgPSBnZXRQb2NrZXRzKHRoaXMuY2ZnKTtcbiAgICB0aGlzLmphd3MgPSBnZXRQb2NrZXRKYXdzKHRoaXMuY2ZnKTtcbiAgfVxuXG4gIHB1YmxpYyByZXNldFJhY2soKTogdm9pZCB7XG4gICAgdGhpcy5waWVjZXMgPSBjcmVhdGVTdGFuZGFyZFJhY2sodGhpcy5jZmcpO1xuICB9XG5cbiAgcHVibGljIGdldFN0cmlrZXIoKTogUGllY2UgfCB1bmRlZmluZWQge1xuICAgIHJldHVybiB0aGlzLnBpZWNlcy5maW5kKChwKSA9PiBwLmtpbmQgPT09ICdzdHJpa2VyJyk7XG4gIH1cblxuICAvKipcbiAgICogQWR2YW5jZXMgcGh5c2ljcyBieSBvbmUgZml4ZWQgdGltZXN0ZXAgKDEvMTIwcykgc3ViZGl2aWRlZCBpbnRvIHN1YnN0ZXBzXG4gICAqIHNvIGZhc3QgcGllY2VzIG5ldmVyIHR1bm5lbCB0aHJvdWdoIG90aGVyIGNvaW5zIG9yIGN1c2hpb25zLlxuICAgKi9cbiAgcHVibGljIHN0ZXBGaXhlZCgpOiBQaHlzaWNzRXZlbnRbXSB7XG4gICAgY29uc3QgZXZlbnRzOiBQaHlzaWNzRXZlbnRbXSA9IFtdO1xuICAgIGNvbnN0IGR0ID0gdGhpcy5jZmcuZml4ZWREdDtcbiAgICBjb25zdCBzdWJEdCA9IGR0IC8gdGhpcy5jZmcuc3Vic3RlcHM7XG5cbiAgICAvLyBVcGRhdGUgb25nb2luZyBwb2NrZXQgZHJvcCBhbmltYXRpb25zXG4gICAgZm9yIChjb25zdCBwIG9mIHRoaXMucGllY2VzKSB7XG4gICAgICBpZiAocC5wb2NrZXRpbmcpIHtcbiAgICAgICAgcC5wb2NrZXRpbmcucHJvZ3Jlc3MgPSBNYXRoLm1pbigxLCBwLnBvY2tldGluZy5wcm9ncmVzcyArIGR0ICogNC41KTtcbiAgICAgICAgY29uc3QgdCA9IHAucG9ja2V0aW5nLnByb2dyZXNzO1xuICAgICAgICAvLyBFYXNlLWluIHRvd2FyZCBwb2NrZXQgY2VudGVyXG4gICAgICAgIGNvbnN0IGVhc2UgPSAxIC0gTWF0aC5wb3coMSAtIHQsIDIpO1xuICAgICAgICBwLnggPSBwLnBvY2tldGluZy5zdGFydFggKyAocC5wb2NrZXRpbmcucG9ja2V0WCAtIHAucG9ja2V0aW5nLnN0YXJ0WCkgKiBlYXNlO1xuICAgICAgICBwLnkgPSBwLnBvY2tldGluZy5zdGFydFkgKyAocC5wb2NrZXRpbmcucG9ja2V0WSAtIHAucG9ja2V0aW5nLnN0YXJ0WSkgKiBlYXNlO1xuICAgICAgICBpZiAodCA+PSAxKSB7XG4gICAgICAgICAgcC5wb2NrZXRpbmcgPSBudWxsO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuXG4gICAgZm9yIChsZXQgcyA9IDA7IHMgPCB0aGlzLmNmZy5zdWJzdGVwczsgcysrKSB7XG4gICAgICB0aGlzLnN1YnN0ZXAoc3ViRHQsIGV2ZW50cyk7XG4gICAgfVxuXG4gICAgcmV0dXJuIGV2ZW50cztcbiAgfVxuXG4gIHByaXZhdGUgc3Vic3RlcChkdDogbnVtYmVyLCBldmVudHM6IFBoeXNpY3NFdmVudFtdKTogdm9pZCB7XG4gICAgY29uc3QgYWN0aXZlID0gdGhpcy5waWVjZXMuZmlsdGVyKChwKSA9PiBwLmFjdGl2ZSk7XG4gICAgY29uc3QgbiA9IGFjdGl2ZS5sZW5ndGg7XG5cbiAgICAvLyAxLiBJbnRlZ3JhdGUgcG9zaXRpb25zICYgYXBwbHkgcmVhbGlzdGljIENvdWxvbWIgKyB2aXNjb3VzIGZyaWN0aW9uXG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBuOyBpKyspIHtcbiAgICAgIGNvbnN0IHAgPSBhY3RpdmVbaV07XG4gICAgICBwLnggKz0gcC52eCAqIGR0O1xuICAgICAgcC55ICs9IHAudnkgKiBkdDtcbiAgICAgIHAuYW5nbGUgKz0gcC5hbmdWZWwgKiBkdDtcblxuICAgICAgY29uc3Qgc3BlZWRTcSA9IHAudnggKiBwLnZ4ICsgcC52eSAqIHAudnk7XG4gICAgICBpZiAoc3BlZWRTcSA+IDApIHtcbiAgICAgICAgY29uc3Qgc3BlZWQgPSBNYXRoLnNxcnQoc3BlZWRTcSk7XG4gICAgICAgIC8vIFNtb290aCBraW5ldGljIGRyeSBmcmljdGlvbiArIHNsaWdodCB2aXNjb3VzIGRhbXBpbmdcbiAgICAgICAgY29uc3QgbmV3U3BlZWQgPSBNYXRoLm1heCgwLCBzcGVlZCAtIHRoaXMuY2ZnLmtpbmV0aWNGcmljdGlvbiAqIGR0KSAqICgxIC0gdGhpcy5jZmcubGluZWFyRGFtcGluZyAqIGR0KTtcbiAgICAgICAgaWYgKG5ld1NwZWVkIDw9IHRoaXMuY2ZnLnN0b3BTcGVlZCAqIDAuNDUpIHtcbiAgICAgICAgICBwLnZ4ID0gMDtcbiAgICAgICAgICBwLnZ5ID0gMDtcbiAgICAgICAgICBwLmFuZ1ZlbCAqPSAwLjg1O1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIGNvbnN0IHNjYWxlID0gbmV3U3BlZWQgLyBzcGVlZDtcbiAgICAgICAgICBwLnZ4ICo9IHNjYWxlO1xuICAgICAgICAgIHAudnkgKj0gc2NhbGU7XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgaWYgKE1hdGguYWJzKHAuYW5nVmVsKSA+IDAuMDEpIHtcbiAgICAgICAgcC5hbmdWZWwgKj0gTWF0aC5tYXgoMCwgMSAtIDIuNiAqIGR0KTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHAuYW5nVmVsID0gMDtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyAyLiBQb2NrZXQgY2FwdHVyZSBjaGVjayBCRUZPUkUgY3VzaGlvbiBib3VuY2Ugc28gYmFsbHMgY2xlYW5seSBhaW1lZCBhdCBjb3JuZXJzIGRyb3AgaW5cbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IG47IGkrKykge1xuICAgICAgY29uc3QgcCA9IGFjdGl2ZVtpXTtcbiAgICAgIGlmICghcC5hY3RpdmUpIGNvbnRpbnVlO1xuICAgICAgY29uc3QgY2FwdHVyZVIgPVxuICAgICAgICBwLmtpbmQgPT09ICdzdHJpa2VyJyA/IHRoaXMuY2ZnLnBvY2tldENhcHR1cmVTdHJpa2VyIDogdGhpcy5jZmcucG9ja2V0Q2FwdHVyZUNvaW47XG4gICAgICBjb25zdCBjYXB0dXJlUlNxID0gY2FwdHVyZVIgKiBjYXB0dXJlUjtcblxuICAgICAgZm9yIChsZXQgayA9IDA7IGsgPCB0aGlzLnBvY2tldHMubGVuZ3RoOyBrKyspIHtcbiAgICAgICAgY29uc3QgcGsgPSB0aGlzLnBvY2tldHNba107XG4gICAgICAgIGNvbnN0IGR4ID0gcC54IC0gcGsueDtcbiAgICAgICAgY29uc3QgZHkgPSBwLnkgLSBway55O1xuICAgICAgICBjb25zdCBkaXN0U3EgPSBkeCAqIGR4ICsgZHkgKiBkeTtcbiAgICAgICAgaWYgKGRpc3RTcSA8IGNhcHR1cmVSU3EpIHtcbiAgICAgICAgICBjb25zdCBzcGVlZCA9IE1hdGguaHlwb3QocC52eCwgcC52eSk7XG4gICAgICAgICAgcC5hY3RpdmUgPSBmYWxzZTtcbiAgICAgICAgICBwLnZ4ID0gMDtcbiAgICAgICAgICBwLnZ5ID0gMDtcbiAgICAgICAgICBwLmFuZ1ZlbCA9IDA7XG4gICAgICAgICAgcC5wb2NrZXRpbmcgPSB7XG4gICAgICAgICAgICBwb2NrZXRYOiBway54LFxuICAgICAgICAgICAgcG9ja2V0WTogcGsueSxcbiAgICAgICAgICAgIHN0YXJ0WDogcC54LFxuICAgICAgICAgICAgc3RhcnRZOiBwLnksXG4gICAgICAgICAgICBwcm9ncmVzczogMCxcbiAgICAgICAgICB9O1xuICAgICAgICAgIGV2ZW50cy5wdXNoKHtcbiAgICAgICAgICAgIHR5cGU6ICdwb2NrZXQnLFxuICAgICAgICAgICAgeDogcGsueCxcbiAgICAgICAgICAgIHk6IHBrLnksXG4gICAgICAgICAgICBzcGVlZCxcbiAgICAgICAgICAgIGtpbmRBOiBwLmtpbmQsXG4gICAgICAgICAgfSk7XG4gICAgICAgICAgYnJlYWs7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyAzLiBQb2NrZXQgamF3L2xpcCBzdGF0aWMgY2lyY2xlIGNvbGxpc2lvbnMgKGNyZWF0ZXMgcmVhbGlzdGljIHBvY2tldC1lZGdlIHJlYm91bmRzKVxuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgbjsgaSsrKSB7XG4gICAgICBjb25zdCBwID0gYWN0aXZlW2ldO1xuICAgICAgaWYgKCFwLmFjdGl2ZSkgY29udGludWU7XG4gICAgICBmb3IgKGxldCBqID0gMDsgaiA8IHRoaXMuamF3cy5sZW5ndGg7IGorKykge1xuICAgICAgICBjb25zdCBqYXcgPSB0aGlzLmphd3Nbal07XG4gICAgICAgIGNvbnN0IGR4ID0gcC54IC0gamF3Lng7XG4gICAgICAgIGNvbnN0IGR5ID0gcC55IC0gamF3Lnk7XG4gICAgICAgIGNvbnN0IG1pbkRpc3QgPSBwLnJhZGl1cyArIHRoaXMuY2ZnLmphd1JhZGl1cztcbiAgICAgICAgY29uc3QgZGlzdFNxID0gZHggKiBkeCArIGR5ICogZHk7XG4gICAgICAgIGlmIChkaXN0U3EgPCBtaW5EaXN0ICogbWluRGlzdCAmJiBkaXN0U3EgPiAxZS0xMikge1xuICAgICAgICAgIGNvbnN0IGRpc3QgPSBNYXRoLnNxcnQoZGlzdFNxKTtcbiAgICAgICAgICBjb25zdCBueCA9IGR4IC8gZGlzdDtcbiAgICAgICAgICBjb25zdCBueSA9IGR5IC8gZGlzdDtcbiAgICAgICAgICBjb25zdCBvdmVybGFwID0gbWluRGlzdCAtIGRpc3Q7XG4gICAgICAgICAgcC54ICs9IG54ICogb3ZlcmxhcDtcbiAgICAgICAgICBwLnkgKz0gbnkgKiBvdmVybGFwO1xuXG4gICAgICAgICAgY29uc3Qgdm4gPSBwLnZ4ICogbnggKyBwLnZ5ICogbnk7XG4gICAgICAgICAgaWYgKHZuIDwgMCkge1xuICAgICAgICAgICAgY29uc3QgZSA9IHRoaXMuY2ZnLnJlc3RpdHV0aW9uQ3VzaGlvbiAqIDAuOTI7XG4gICAgICAgICAgICBwLnZ4IC09ICgxICsgZSkgKiB2biAqIG54O1xuICAgICAgICAgICAgcC52eSAtPSAoMSArIGUpICogdm4gKiBueTtcbiAgICAgICAgICAgIGlmICgtdm4gPiAwLjA4KSB7XG4gICAgICAgICAgICAgIGV2ZW50cy5wdXNoKHtcbiAgICAgICAgICAgICAgICB0eXBlOiAnY3VzaGlvbicsXG4gICAgICAgICAgICAgICAgeDogamF3LnggKyBueCAqIHRoaXMuY2ZnLmphd1JhZGl1cyxcbiAgICAgICAgICAgICAgICB5OiBqYXcueSArIG55ICogdGhpcy5jZmcuamF3UmFkaXVzLFxuICAgICAgICAgICAgICAgIHNwZWVkOiAtdm4sXG4gICAgICAgICAgICAgICAga2luZEE6IHAua2luZCxcbiAgICAgICAgICAgICAgfSk7XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gNC4gQ3VzaGlvbiAoYm9hcmQgYm91bmRhcnkpIGNvbGxpc2lvbnNcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IG47IGkrKykge1xuICAgICAgY29uc3QgcCA9IGFjdGl2ZVtpXTtcbiAgICAgIGlmICghcC5hY3RpdmUpIGNvbnRpbnVlO1xuICAgICAgY29uc3QgciA9IHAucmFkaXVzO1xuICAgICAgY29uc3QgZSA9IHRoaXMuY2ZnLnJlc3RpdHV0aW9uQ3VzaGlvbjtcblxuICAgICAgaWYgKHAueCAtIHIgPCAwKSB7XG4gICAgICAgIHAueCA9IHI7XG4gICAgICAgIGlmIChwLnZ4IDwgMCkge1xuICAgICAgICAgIGNvbnN0IGltcGFjdCA9IC1wLnZ4O1xuICAgICAgICAgIHAudnggPSBpbXBhY3QgKiBlO1xuICAgICAgICAgIHAudnkgKj0gMC45ODU7XG4gICAgICAgICAgcC5hbmdWZWwgKz0gcC52eSAqIDMuNTtcbiAgICAgICAgICBpZiAoaW1wYWN0ID4gMC4wNikge1xuICAgICAgICAgICAgZXZlbnRzLnB1c2goeyB0eXBlOiAnY3VzaGlvbicsIHg6IDAsIHk6IHAueSwgc3BlZWQ6IGltcGFjdCwga2luZEE6IHAua2luZCB9KTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH0gZWxzZSBpZiAocC54ICsgciA+IDEpIHtcbiAgICAgICAgcC54ID0gMSAtIHI7XG4gICAgICAgIGlmIChwLnZ4ID4gMCkge1xuICAgICAgICAgIGNvbnN0IGltcGFjdCA9IHAudng7XG4gICAgICAgICAgcC52eCA9IC1pbXBhY3QgKiBlO1xuICAgICAgICAgIHAudnkgKj0gMC45ODU7XG4gICAgICAgICAgcC5hbmdWZWwgLT0gcC52eSAqIDMuNTtcbiAgICAgICAgICBpZiAoaW1wYWN0ID4gMC4wNikge1xuICAgICAgICAgICAgZXZlbnRzLnB1c2goeyB0eXBlOiAnY3VzaGlvbicsIHg6IDEsIHk6IHAueSwgc3BlZWQ6IGltcGFjdCwga2luZEE6IHAua2luZCB9KTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgaWYgKHAueSAtIHIgPCAwKSB7XG4gICAgICAgIHAueSA9IHI7XG4gICAgICAgIGlmIChwLnZ5IDwgMCkge1xuICAgICAgICAgIGNvbnN0IGltcGFjdCA9IC1wLnZ5O1xuICAgICAgICAgIHAudnkgPSBpbXBhY3QgKiBlO1xuICAgICAgICAgIHAudnggKj0gMC45ODU7XG4gICAgICAgICAgcC5hbmdWZWwgLT0gcC52eCAqIDMuNTtcbiAgICAgICAgICBpZiAoaW1wYWN0ID4gMC4wNikge1xuICAgICAgICAgICAgZXZlbnRzLnB1c2goeyB0eXBlOiAnY3VzaGlvbicsIHg6IHAueCwgeTogMCwgc3BlZWQ6IGltcGFjdCwga2luZEE6IHAua2luZCB9KTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH0gZWxzZSBpZiAocC55ICsgciA+IDEpIHtcbiAgICAgICAgcC55ID0gMSAtIHI7XG4gICAgICAgIGlmIChwLnZ5ID4gMCkge1xuICAgICAgICAgIGNvbnN0IGltcGFjdCA9IHAudnk7XG4gICAgICAgICAgcC52eSA9IC1pbXBhY3QgKiBlO1xuICAgICAgICAgIHAudnggKj0gMC45ODU7XG4gICAgICAgICAgcC5hbmdWZWwgKz0gcC52eCAqIDMuNTtcbiAgICAgICAgICBpZiAoaW1wYWN0ID4gMC4wNikge1xuICAgICAgICAgICAgZXZlbnRzLnB1c2goeyB0eXBlOiAnY3VzaGlvbicsIHg6IHAueCwgeTogMSwgc3BlZWQ6IGltcGFjdCwga2luZEE6IHAua2luZCB9KTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyA1LiBQYWlyd2lzZSByaWdpZC1ib2R5IGNpcmNsZS1jaXJjbGUgY29sbGlzaW9ucyAoMiBpdGVyYXRpb25zIGZvciB0aWdodCBzdGFja3MpXG4gICAgZm9yIChsZXQgaXRlciA9IDA7IGl0ZXIgPCAyOyBpdGVyKyspIHtcbiAgICAgIGZvciAobGV0IGkgPSAwOyBpIDwgbjsgaSsrKSB7XG4gICAgICAgIGNvbnN0IGEgPSBhY3RpdmVbaV07XG4gICAgICAgIGlmICghYS5hY3RpdmUpIGNvbnRpbnVlO1xuICAgICAgICBmb3IgKGxldCBqID0gaSArIDE7IGogPCBuOyBqKyspIHtcbiAgICAgICAgICBjb25zdCBiID0gYWN0aXZlW2pdO1xuICAgICAgICAgIGlmICghYi5hY3RpdmUpIGNvbnRpbnVlO1xuXG4gICAgICAgICAgY29uc3QgZHggPSBiLnggLSBhLng7XG4gICAgICAgICAgY29uc3QgZHkgPSBiLnkgLSBhLnk7XG4gICAgICAgICAgY29uc3QgbWluRGlzdCA9IGEucmFkaXVzICsgYi5yYWRpdXM7XG4gICAgICAgICAgY29uc3QgZGlzdFNxID0gZHggKiBkeCArIGR5ICogZHk7XG5cbiAgICAgICAgICBpZiAoZGlzdFNxIDwgbWluRGlzdCAqIG1pbkRpc3QpIHtcbiAgICAgICAgICAgIGNvbnN0IGRpc3QgPSBNYXRoLnNxcnQoZGlzdFNxKTtcbiAgICAgICAgICAgIGNvbnN0IG54ID0gZGlzdCA+IDFlLTggPyBkeCAvIGRpc3QgOiAxO1xuICAgICAgICAgICAgY29uc3QgbnkgPSBkaXN0ID4gMWUtOCA/IGR5IC8gZGlzdCA6IDA7XG5cbiAgICAgICAgICAgIGNvbnN0IGludk1hc3NBID0gMSAvIGEubWFzcztcbiAgICAgICAgICAgIGNvbnN0IGludk1hc3NCID0gMSAvIGIubWFzcztcbiAgICAgICAgICAgIGNvbnN0IGludk1hc3NTdW0gPSBpbnZNYXNzQSArIGludk1hc3NCO1xuXG4gICAgICAgICAgICAvLyBQb3NpdGlvbmFsIGNvcnJlY3Rpb24gdG8gcHJldmVudCBvdmVybGFwL3NpbmtpbmdcbiAgICAgICAgICAgIGNvbnN0IG92ZXJsYXAgPSBtaW5EaXN0IC0gZGlzdDtcbiAgICAgICAgICAgIGlmIChvdmVybGFwID4gMC4wMDAxKSB7XG4gICAgICAgICAgICAgIGNvbnN0IGNvcnJlY3Rpb24gPSAob3ZlcmxhcCAqIDAuODgpIC8gaW52TWFzc1N1bTtcbiAgICAgICAgICAgICAgYS54IC09IG54ICogY29ycmVjdGlvbiAqIGludk1hc3NBO1xuICAgICAgICAgICAgICBhLnkgLT0gbnkgKiBjb3JyZWN0aW9uICogaW52TWFzc0E7XG4gICAgICAgICAgICAgIGIueCArPSBueCAqIGNvcnJlY3Rpb24gKiBpbnZNYXNzQjtcbiAgICAgICAgICAgICAgYi55ICs9IG55ICogY29ycmVjdGlvbiAqIGludk1hc3NCO1xuICAgICAgICAgICAgfVxuXG4gICAgICAgICAgICAvLyBSZWxhdGl2ZSB2ZWxvY2l0eSBhbG9uZyBub3JtYWxcbiAgICAgICAgICAgIGNvbnN0IHJ2eCA9IGIudnggLSBhLnZ4O1xuICAgICAgICAgICAgY29uc3QgcnZ5ID0gYi52eSAtIGEudnk7XG4gICAgICAgICAgICBjb25zdCB2biA9IHJ2eCAqIG54ICsgcnZ5ICogbnk7XG5cbiAgICAgICAgICAgIGlmICh2biA8IDApIHtcbiAgICAgICAgICAgICAgY29uc3QgaXNTdHJpa2VySGl0ID0gYS5raW5kID09PSAnc3RyaWtlcicgfHwgYi5raW5kID09PSAnc3RyaWtlcic7XG4gICAgICAgICAgICAgIGNvbnN0IGUgPSBpc1N0cmlrZXJIaXQgPyB0aGlzLmNmZy5yZXN0aXR1dGlvblN0cmlrZXIgOiB0aGlzLmNmZy5yZXN0aXR1dGlvbkNvaW47XG4gICAgICAgICAgICAgIGNvbnN0IGpJbXB1bHNlID0gKC0oMSArIGUpICogdm4pIC8gaW52TWFzc1N1bTtcblxuICAgICAgICAgICAgICBhLnZ4IC09IGpJbXB1bHNlICogbnggKiBpbnZNYXNzQTtcbiAgICAgICAgICAgICAgYS52eSAtPSBqSW1wdWxzZSAqIG55ICogaW52TWFzc0E7XG4gICAgICAgICAgICAgIGIudnggKz0gakltcHVsc2UgKiBueCAqIGludk1hc3NCO1xuICAgICAgICAgICAgICBiLnZ5ICs9IGpJbXB1bHNlICogbnkgKiBpbnZNYXNzQjtcblxuICAgICAgICAgICAgICAvLyBTdWJ0bGUgdGFuZ2VudGlhbCBmcmljdGlvbiAmIGFuZ3VsYXIgc3BpbiB0cmFuc2ZlciBvbiBnbGFuY2luZyBoaXRzXG4gICAgICAgICAgICAgIGNvbnN0IHR4ID0gLW55O1xuICAgICAgICAgICAgICBjb25zdCB0eSA9IG54O1xuICAgICAgICAgICAgICBjb25zdCB2dCA9IHJ2eCAqIHR4ICsgcnZ5ICogdHk7XG4gICAgICAgICAgICAgIGNvbnN0IG11VGFuZ2VudCA9IDAuMDY7XG4gICAgICAgICAgICAgIGNvbnN0IGp0ID0gTWF0aC5tYXgoLW11VGFuZ2VudCAqIGpJbXB1bHNlLCBNYXRoLm1pbihtdVRhbmdlbnQgKiBqSW1wdWxzZSwgLXZ0IC8gaW52TWFzc1N1bSkpO1xuICAgICAgICAgICAgICBhLnZ4IC09IGp0ICogdHggKiBpbnZNYXNzQTtcbiAgICAgICAgICAgICAgYS52eSAtPSBqdCAqIHR5ICogaW52TWFzc0E7XG4gICAgICAgICAgICAgIGIudnggKz0ganQgKiB0eCAqIGludk1hc3NCO1xuICAgICAgICAgICAgICBiLnZ5ICs9IGp0ICogdHkgKiBpbnZNYXNzQjtcbiAgICAgICAgICAgICAgYS5hbmdWZWwgLT0gKGp0IC8gKGEubWFzcyAqIGEucmFkaXVzKSkgKiAwLjM1O1xuICAgICAgICAgICAgICBiLmFuZ1ZlbCArPSAoanQgLyAoYi5tYXNzICogYi5yYWRpdXMpKSAqIDAuMzU7XG5cbiAgICAgICAgICAgICAgY29uc3QgaW1wYWN0U3BlZWQgPSAtdm47XG4gICAgICAgICAgICAgIGlmIChpdGVyID09PSAwICYmIGltcGFjdFNwZWVkID4gMC4wNSkge1xuICAgICAgICAgICAgICAgIGV2ZW50cy5wdXNoKHtcbiAgICAgICAgICAgICAgICAgIHR5cGU6IGlzU3RyaWtlckhpdCA/ICdzdHJpa2VyLWNvaW4nIDogJ2NvaW4tY29pbicsXG4gICAgICAgICAgICAgICAgICB4OiBhLnggKyBueCAqIGEucmFkaXVzLFxuICAgICAgICAgICAgICAgICAgeTogYS55ICsgbnkgKiBhLnJhZGl1cyxcbiAgICAgICAgICAgICAgICAgIHNwZWVkOiBpbXBhY3RTcGVlZCxcbiAgICAgICAgICAgICAgICAgIGtpbmRBOiBhLmtpbmQsXG4gICAgICAgICAgICAgICAgICBraW5kQjogYi5raW5kLFxuICAgICAgICAgICAgICAgIH0pO1xuICAgICAgICAgICAgICB9XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgLyoqXG4gICAqIENvbXB1dGVzIGEgcHVyZWx5IHZpc3VhbCByYXljYXN0IGFpbSBndWlkZSAoZmlyc3QgY29udGFjdCB3aXRoIGNvaW4gb3IgY3VzaGlvbikuXG4gICAqIE5ldmVyIGFsdGVycyBvciBkaWN0YXRlcyBhY3R1YWwgcGh5c2ljcyBzaW11bGF0aW9uLlxuICAgKi9cbiAgcHVibGljIGNvbXB1dGVBaW1HdWlkZShcbiAgICBzdGFydFg6IG51bWJlcixcbiAgICBzdGFydFk6IG51bWJlcixcbiAgICBhbmdsZTogbnVtYmVyLFxuICAgIG1heExlbmd0aDogbnVtYmVyID0gMC41OFxuICApOiB7XG4gICAgZW5kWDogbnVtYmVyO1xuICAgIGVuZFk6IG51bWJlcjtcbiAgICBoaXRUeXBlOiAnbm9uZScgfCAnY29pbicgfCAnY3VzaGlvbic7XG4gICAgaGl0Q29pbkRpclg/OiBudW1iZXI7XG4gICAgaGl0Q29pbkRpclk/OiBudW1iZXI7XG4gICAgaGl0Q29pblg/OiBudW1iZXI7XG4gICAgaGl0Q29pblk/OiBudW1iZXI7XG4gIH0ge1xuICAgIGNvbnN0IGR4ID0gTWF0aC5jb3MoYW5nbGUpO1xuICAgIGNvbnN0IGR5ID0gTWF0aC5zaW4oYW5nbGUpO1xuICAgIGNvbnN0IHNyID0gdGhpcy5jZmcuc3RyaWtlclJhZGl1cztcblxuICAgIGxldCBiZXN0VCA9IG1heExlbmd0aDtcbiAgICBsZXQgaGl0VHlwZTogJ25vbmUnIHwgJ2NvaW4nIHwgJ2N1c2hpb24nID0gJ25vbmUnO1xuICAgIGxldCBoaXRDb2luOiBQaWVjZSB8IG51bGwgPSBudWxsO1xuXG4gICAgLy8gQ2hlY2sgY3VzaGlvbnNcbiAgICBpZiAoZHggPCAtMWUtNikge1xuICAgICAgY29uc3QgdCA9IChzciAtIHN0YXJ0WCkgLyBkeDtcbiAgICAgIGlmICh0ID4gMCAmJiB0IDwgYmVzdFQpIHtcbiAgICAgICAgYmVzdFQgPSB0O1xuICAgICAgICBoaXRUeXBlID0gJ2N1c2hpb24nO1xuICAgICAgfVxuICAgIH0gZWxzZSBpZiAoZHggPiAxZS02KSB7XG4gICAgICBjb25zdCB0ID0gKDEgLSBzciAtIHN0YXJ0WCkgLyBkeDtcbiAgICAgIGlmICh0ID4gMCAmJiB0IDwgYmVzdFQpIHtcbiAgICAgICAgYmVzdFQgPSB0O1xuICAgICAgICBoaXRUeXBlID0gJ2N1c2hpb24nO1xuICAgICAgfVxuICAgIH1cblxuICAgIGlmIChkeSA8IC0xZS02KSB7XG4gICAgICBjb25zdCB0ID0gKHNyIC0gc3RhcnRZKSAvIGR5O1xuICAgICAgaWYgKHQgPiAwICYmIHQgPCBiZXN0VCkge1xuICAgICAgICBiZXN0VCA9IHQ7XG4gICAgICAgIGhpdFR5cGUgPSAnY3VzaGlvbic7XG4gICAgICB9XG4gICAgfSBlbHNlIGlmIChkeSA+IDFlLTYpIHtcbiAgICAgIGNvbnN0IHQgPSAoMSAtIHNyIC0gc3RhcnRZKSAvIGR5O1xuICAgICAgaWYgKHQgPiAwICYmIHQgPCBiZXN0VCkge1xuICAgICAgICBiZXN0VCA9IHQ7XG4gICAgICAgIGhpdFR5cGUgPSAnY3VzaGlvbic7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gQ2hlY2sgc3dlcHQgY2lyY2xlIGludGVyc2VjdGlvbiB3aXRoIGFsbCBhY3RpdmUgY29pbnNcbiAgICBmb3IgKGNvbnN0IHAgb2YgdGhpcy5waWVjZXMpIHtcbiAgICAgIGlmICghcC5hY3RpdmUgfHwgcC5raW5kID09PSAnc3RyaWtlcicpIGNvbnRpbnVlO1xuICAgICAgY29uc3Qgb2NYID0gc3RhcnRYIC0gcC54O1xuICAgICAgY29uc3Qgb2NZID0gc3RhcnRZIC0gcC55O1xuICAgICAgY29uc3Qgc3VtUiA9IHNyICsgcC5yYWRpdXM7XG4gICAgICBjb25zdCBiID0gb2NYICogZHggKyBvY1kgKiBkeTtcbiAgICAgIGNvbnN0IGMgPSBvY1ggKiBvY1ggKyBvY1kgKiBvY1kgLSBzdW1SICogc3VtUjtcbiAgICAgIGNvbnN0IGRpc2MgPSBiICogYiAtIGM7XG4gICAgICBpZiAoZGlzYyA+PSAwKSB7XG4gICAgICAgIGNvbnN0IHQgPSAtYiAtIE1hdGguc3FydChkaXNjKTtcbiAgICAgICAgaWYgKHQgPiAwLjAwMSAmJiB0IDwgYmVzdFQpIHtcbiAgICAgICAgICBiZXN0VCA9IHQ7XG4gICAgICAgICAgaGl0VHlwZSA9ICdjb2luJztcbiAgICAgICAgICBoaXRDb2luID0gcDtcbiAgICAgICAgfVxuICAgICAgfVxuICAgIH1cblxuICAgIGNvbnN0IGVuZFggPSBzdGFydFggKyBkeCAqIGJlc3RUO1xuICAgIGNvbnN0IGVuZFkgPSBzdGFydFkgKyBkeSAqIGJlc3RUO1xuXG4gICAgaWYgKGhpdFR5cGUgPT09ICdjb2luJyAmJiBoaXRDb2luKSB7XG4gICAgICBjb25zdCBueCA9IGhpdENvaW4ueCAtIGVuZFg7XG4gICAgICBjb25zdCBueSA9IGhpdENvaW4ueSAtIGVuZFk7XG4gICAgICBjb25zdCBsZW4gPSBNYXRoLmh5cG90KG54LCBueSkgfHwgMTtcbiAgICAgIHJldHVybiB7XG4gICAgICAgIGVuZFgsXG4gICAgICAgIGVuZFksXG4gICAgICAgIGhpdFR5cGUsXG4gICAgICAgIGhpdENvaW5YOiBoaXRDb2luLngsXG4gICAgICAgIGhpdENvaW5ZOiBoaXRDb2luLnksXG4gICAgICAgIGhpdENvaW5EaXJYOiBueCAvIGxlbixcbiAgICAgICAgaGl0Q29pbkRpclk6IG55IC8gbGVuLFxuICAgICAgfTtcbiAgICB9XG5cbiAgICByZXR1cm4geyBlbmRYLCBlbmRZLCBoaXRUeXBlIH07XG4gIH1cblxuICAvKipcbiAgICogTG9hZHMgcmVwZWF0YWJsZSBwaHlzaWNzIHRlc3Qgc2NlbmFyaW9zIGZvciBQcmFjdGljZSAvIFBoeXNpY3MgVGVzdCBNb2RlLlxuICAgKi9cbiAgcHVibGljIGxvYWRUZXN0U2NlbmFyaW8obmFtZTogJ2RpcmVjdCcgfCAnZ2xhbmNpbmcnIHwgJ2JyZWFrJyB8ICdiYW5rJyB8ICdncmF6ZScpOiB2b2lkIHtcbiAgICBpZiAobmFtZSA9PT0gJ2JyZWFrJykge1xuICAgICAgdGhpcy5yZXNldFJhY2soKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICB0aGlzLnBpZWNlcyA9IFtdO1xuICAgIGNvbnN0IGNmZyA9IHRoaXMuY2ZnO1xuXG4gICAgaWYgKG5hbWUgPT09ICdkaXJlY3QnKSB7XG4gICAgICAvLyBTdHJhaWdodCBzaG90IGxpbmluZyB1cCBzdHJpa2VyIC0+IHdoaXRlIGNvaW4gLT4gdG9wLXJpZ2h0IHBvY2tldFxuICAgICAgdGhpcy5waWVjZXMucHVzaChjcmVhdGVQaWVjZSgndzEnLCAnd2hpdGUnLCAwLjY1LCAwLjQ1LCBjZmcpKTtcbiAgICAgIHRoaXMucGllY2VzLnB1c2goY3JlYXRlUGllY2UoJ2IxJywgJ2JsYWNrJywgMC43NywgMC4yNywgY2ZnKSk7XG4gICAgICB0aGlzLnBpZWNlcy5wdXNoKGNyZWF0ZVBpZWNlKCdxdWVlbicsICdxdWVlbicsIDAuNSwgMC41LCBjZmcpKTtcbiAgICAgIHRoaXMucGllY2VzLnB1c2goY3JlYXRlUGllY2UoJ3N0cmlrZXInLCAnc3RyaWtlcicsIDAuNSwgY2ZnLmJhc2VsaW5lWTEsIGNmZykpO1xuICAgIH0gZWxzZSBpZiAobmFtZSA9PT0gJ2dsYW5jaW5nJykge1xuICAgICAgLy8gQ2xhc3NpYyAzNS1kZWdyZWUgY3V0IHNob3QgdG93YXJkIHRvcC1sZWZ0IHBvY2tldFxuICAgICAgdGhpcy5waWVjZXMucHVzaChjcmVhdGVQaWVjZSgndzEnLCAnd2hpdGUnLCAwLjM0LCAwLjM2LCBjZmcpKTtcbiAgICAgIHRoaXMucGllY2VzLnB1c2goY3JlYXRlUGllY2UoJ3F1ZWVuJywgJ3F1ZWVuJywgMC4yMiwgMC4yNCwgY2ZnKSk7XG4gICAgICB0aGlzLnBpZWNlcy5wdXNoKGNyZWF0ZVBpZWNlKCdzdHJpa2VyJywgJ3N0cmlrZXInLCAwLjU2LCBjZmcuYmFzZWxpbmVZMSwgY2ZnKSk7XG4gICAgfSBlbHNlIGlmIChuYW1lID09PSAnYmFuaycpIHtcbiAgICAgIC8vIEN1c2hpb24gcmVib3VuZCBzaG90IG9mZiBsZWZ0IHJhaWwgaW50byBjZW50ZXIgY29pblxuICAgICAgdGhpcy5waWVjZXMucHVzaChjcmVhdGVQaWVjZSgndzEnLCAnd2hpdGUnLCAwLjUsIDAuMzUsIGNmZykpO1xuICAgICAgdGhpcy5waWVjZXMucHVzaChjcmVhdGVQaWVjZSgnYjEnLCAnYmxhY2snLCAwLjI4LCAwLjUyLCBjZmcpKTtcbiAgICAgIHRoaXMucGllY2VzLnB1c2goY3JlYXRlUGllY2UoJ3N0cmlrZXInLCAnc3RyaWtlcicsIDAuNSwgY2ZnLmJhc2VsaW5lWTEsIGNmZykpO1xuICAgIH0gZWxzZSBpZiAobmFtZSA9PT0gJ2dyYXplJykge1xuICAgICAgLy8gQ29pbnMgcG9zaXRpb25lZCBuZWFyIGNvcm5lciBwb2NrZXQgZWRnZXMgdG8gdmVyaWZ5IGNsZWFuIGRyb3AgdnMgZWRnZSByZWJvdW5kXG4gICAgICB0aGlzLnBpZWNlcy5wdXNoKGNyZWF0ZVBpZWNlKCd3MScsICd3aGl0ZScsIDAuMTQsIDAuMTYsIGNmZykpO1xuICAgICAgdGhpcy5waWVjZXMucHVzaChjcmVhdGVQaWVjZSgnYjEnLCAnYmxhY2snLCAwLjg2LCAwLjE2LCBjZmcpKTtcbiAgICAgIHRoaXMucGllY2VzLnB1c2goY3JlYXRlUGllY2UoJ3F1ZWVuJywgJ3F1ZWVuJywgMC4xNSwgMC44MiwgY2ZnKSk7XG4gICAgICB0aGlzLnBpZWNlcy5wdXNoKGNyZWF0ZVBpZWNlKCdzdHJpa2VyJywgJ3N0cmlrZXInLCAwLjUsIGNmZy5iYXNlbGluZVkxLCBjZmcpKTtcbiAgICB9XG4gIH1cbn1cbiIsICJpbXBvcnQge1xuICBDYXJyb21QaHlzaWNzV29ybGQsXG4gIGdldFBvY2tldHMsXG4gIGlzU3RyaWtlclBsYWNlbWVudFZhbGlkLFxufSBmcm9tICcuL3BoeXNpY3MnO1xuaW1wb3J0IHsgUGllY2UsIFBpZWNlS2luZCwgUGxheWVySWQsIFJ1bGVzU3RhdGUgfSBmcm9tICcuL3R5cGVzJztcblxuZXhwb3J0IGludGVyZmFjZSBBaVNob3RQbGFuIHtcbiAgc3RyaWtlclg6IG51bWJlcjtcbiAgYW5nbGU6IG51bWJlcjtcbiAgcG93ZXI6IG51bWJlcjtcbn1cblxuLyoqXG4gKiBDb21wdXRlcyBhIHJlYWxpc3RpYywgY29tcGV0aXRpdmUgQ2Fycm9tIHNob3QgZm9yIFBsYXllciAyICh0b3AgYmFzZWxpbmUpXG4gKiBvciBQbGF5ZXIgMSAoYm90dG9tIGJhc2VsaW5lKSBieSBldmFsdWF0aW5nIHVub2JzdHJ1Y3RlZCBjdXQgc2hvdHMgdG93YXJkIHBvY2tldHMuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBjb21wdXRlQWlTaG90KFxuICB3b3JsZDogQ2Fycm9tUGh5c2ljc1dvcmxkLFxuICBydWxlczogUnVsZXNTdGF0ZSxcbiAgcGxheWVyOiBQbGF5ZXJJZCxcbiAgc2tpbGwwMSA9IDAuNzhcbik6IEFpU2hvdFBsYW4ge1xuICBjb25zdCBjZmcgPSB3b3JsZC5jZmc7XG4gIGNvbnN0IGJhc2VZID0gcGxheWVyID09PSAxID8gY2ZnLmJhc2VsaW5lWTEgOiBjZmcuYmFzZWxpbmVZMjtcbiAgY29uc3QgcG9ja2V0cyA9IGdldFBvY2tldHMoY2ZnKTtcblxuICAvLyBEZXRlcm1pbmUgdmFsaWQgdGFyZ2V0IGNvaW4ga2luZHNcbiAgY29uc3QgZGVzaXJlZEtpbmRzOiBQaWVjZUtpbmRbXSA9IFtdO1xuICBpZiAocnVsZXMubW9kZSA9PT0gJ2NsYXNzaWMnKSB7XG4gICAgY29uc3Qgb3duS2luZDogUGllY2VLaW5kID0gcGxheWVyID09PSAxID8gJ3doaXRlJyA6ICdibGFjayc7XG4gICAgY29uc3QgcGVuZGluZ093biA9XG4gICAgICAocGxheWVyID09PSAxICYmIHJ1bGVzLnF1ZWVuU3RhdGUgPT09ICdwZW5kaW5nLXAxJykgfHxcbiAgICAgIChwbGF5ZXIgPT09IDIgJiYgcnVsZXMucXVlZW5TdGF0ZSA9PT0gJ3BlbmRpbmctcDInKTtcbiAgICBpZiAocGVuZGluZ093bikge1xuICAgICAgZGVzaXJlZEtpbmRzLnB1c2gob3duS2luZCk7XG4gICAgfSBlbHNlIHtcbiAgICAgIGRlc2lyZWRLaW5kcy5wdXNoKG93bktpbmQpO1xuICAgICAgaWYgKHJ1bGVzLnF1ZWVuU3RhdGUgPT09ICdvbi1ib2FyZCcpIHtcbiAgICAgICAgZGVzaXJlZEtpbmRzLnB1c2goJ3F1ZWVuJyk7XG4gICAgICB9XG4gICAgfVxuICB9IGVsc2Uge1xuICAgIGRlc2lyZWRLaW5kcy5wdXNoKCdxdWVlbicsICd3aGl0ZScsICdibGFjaycpO1xuICB9XG5cbiAgY29uc3QgdGFyZ2V0cyA9IHdvcmxkLnBpZWNlcy5maWx0ZXIoXG4gICAgKHApID0+IHAuYWN0aXZlICYmIGRlc2lyZWRLaW5kcy5pbmNsdWRlcyhwLmtpbmQpXG4gICk7XG5cbiAgLy8gQ2FuZGlkYXRlIHN0cmlrZXIgcG9zaXRpb25zIGFsb25nIHRoZSBiYXNlbGluZVxuICBjb25zdCBjYW5kaWRhdGVYczogbnVtYmVyW10gPSBbXTtcbiAgY29uc3Qgc2FtcGxlcyA9IDE5O1xuICBmb3IgKGxldCBpID0gMDsgaSA8IHNhbXBsZXM7IGkrKykge1xuICAgIGNvbnN0IHQgPSBpIC8gKHNhbXBsZXMgLSAxKTtcbiAgICBjb25zdCB4ID0gY2ZnLmJhc2VsaW5lTWluWCArIHQgKiAoY2ZnLmJhc2VsaW5lTWF4WCAtIGNmZy5iYXNlbGluZU1pblgpO1xuICAgIGlmIChpc1N0cmlrZXJQbGFjZW1lbnRWYWxpZCh3b3JsZC5waWVjZXMsIHgsIGJhc2VZLCBjZmcpKSB7XG4gICAgICBjYW5kaWRhdGVYcy5wdXNoKHgpO1xuICAgIH1cbiAgfVxuICBpZiAoY2FuZGlkYXRlWHMubGVuZ3RoID09PSAwKSB7XG4gICAgY2FuZGlkYXRlWHMucHVzaCgwLjUpO1xuICB9XG5cbiAgbGV0IGJlc3RTY29yZSA9IC0xZTk7XG4gIGxldCBiZXN0UGxhbjogQWlTaG90UGxhbiB8IG51bGwgPSBudWxsO1xuXG4gIGNvbnN0IGlzUGF0aENsZWFyID0gKFxuICAgIGF4OiBudW1iZXIsXG4gICAgYXk6IG51bWJlcixcbiAgICBieDogbnVtYmVyLFxuICAgIGJ5OiBudW1iZXIsXG4gICAgY2xlYXJhbmNlUjogbnVtYmVyLFxuICAgIGlnbm9yZUlkczogU2V0PHN0cmluZz5cbiAgKTogYm9vbGVhbiA9PiB7XG4gICAgY29uc3QgZHggPSBieCAtIGF4O1xuICAgIGNvbnN0IGR5ID0gYnkgLSBheTtcbiAgICBjb25zdCBsZW5TcSA9IGR4ICogZHggKyBkeSAqIGR5O1xuICAgIGlmIChsZW5TcSA8IDFlLTYpIHJldHVybiB0cnVlO1xuICAgIGZvciAoY29uc3QgcCBvZiB3b3JsZC5waWVjZXMpIHtcbiAgICAgIGlmICghcC5hY3RpdmUgfHwgcC5raW5kID09PSAnc3RyaWtlcicgfHwgaWdub3JlSWRzLmhhcyhwLmlkKSkgY29udGludWU7XG4gICAgICBjb25zdCB0ID0gTWF0aC5tYXgoMCwgTWF0aC5taW4oMSwgKChwLnggLSBheCkgKiBkeCArIChwLnkgLSBheSkgKiBkeSkgLyBsZW5TcSkpO1xuICAgICAgY29uc3QgY3ggPSBheCArIGR4ICogdDtcbiAgICAgIGNvbnN0IGN5ID0gYXkgKyBkeSAqIHQ7XG4gICAgICBjb25zdCBkaXN0ID0gTWF0aC5oeXBvdChwLnggLSBjeCwgcC55IC0gY3kpO1xuICAgICAgaWYgKGRpc3QgPCBjbGVhcmFuY2VSICsgcC5yYWRpdXMgKiAwLjkyKSB7XG4gICAgICAgIHJldHVybiBmYWxzZTtcbiAgICAgIH1cbiAgICB9XG4gICAgcmV0dXJuIHRydWU7XG4gIH07XG5cbiAgZm9yIChjb25zdCBjb2luIG9mIHRhcmdldHMpIHtcbiAgICBmb3IgKGNvbnN0IHBrIG9mIHBvY2tldHMpIHtcbiAgICAgIC8vIFZlY3RvciBmcm9tIGNvaW4gdG8gcG9ja2V0XG4gICAgICBjb25zdCB0b1BrWCA9IHBrLnggLSBjb2luLng7XG4gICAgICBjb25zdCB0b1BrWSA9IHBrLnkgLSBjb2luLnk7XG4gICAgICBjb25zdCBkaXN0Q29pblBrID0gTWF0aC5oeXBvdCh0b1BrWCwgdG9Qa1kpO1xuICAgICAgaWYgKGRpc3RDb2luUGsgPCAwLjAyKSBjb250aW51ZTtcbiAgICAgIGNvbnN0IGRpclBrWCA9IHRvUGtYIC8gZGlzdENvaW5QaztcbiAgICAgIGNvbnN0IGRpclBrWSA9IHRvUGtZIC8gZGlzdENvaW5QaztcblxuICAgICAgLy8gR2hvc3Qgc3RyaWtlciBjb250YWN0IHBvaW50IGJlaGluZCB0aGUgY29pblxuICAgICAgY29uc3QgY29udGFjdERpc3QgPSBjZmcuc3RyaWtlclJhZGl1cyArIGNmZy5jb2luUmFkaXVzO1xuICAgICAgY29uc3QgZ2hvc3RYID0gY29pbi54IC0gZGlyUGtYICogY29udGFjdERpc3Q7XG4gICAgICBjb25zdCBnaG9zdFkgPSBjb2luLnkgLSBkaXJQa1kgKiBjb250YWN0RGlzdDtcblxuICAgICAgLy8gS2VlcCBnaG9zdCBwb2ludCBpbnNpZGUgdGhlIGJvYXJkXG4gICAgICBpZiAoXG4gICAgICAgIGdob3N0WCA8IGNmZy5zdHJpa2VyUmFkaXVzIHx8XG4gICAgICAgIGdob3N0WCA+IDEgLSBjZmcuc3RyaWtlclJhZGl1cyB8fFxuICAgICAgICBnaG9zdFkgPCBjZmcuc3RyaWtlclJhZGl1cyB8fFxuICAgICAgICBnaG9zdFkgPiAxIC0gY2ZnLnN0cmlrZXJSYWRpdXNcbiAgICAgICkge1xuICAgICAgICBjb250aW51ZTtcbiAgICAgIH1cblxuICAgICAgY29uc3QgaWdub3JlID0gbmV3IFNldDxzdHJpbmc+KFtjb2luLmlkXSk7XG4gICAgICBjb25zdCBjb2luVG9Qb2NrZXRDbGVhciA9IGlzUGF0aENsZWFyKFxuICAgICAgICBjb2luLngsXG4gICAgICAgIGNvaW4ueSxcbiAgICAgICAgcGsueCxcbiAgICAgICAgcGsueSxcbiAgICAgICAgY2ZnLmNvaW5SYWRpdXMgKiAwLjg2LFxuICAgICAgICBpZ25vcmVcbiAgICAgICk7XG4gICAgICBpZiAoIWNvaW5Ub1BvY2tldENsZWFyKSBjb250aW51ZTtcblxuICAgICAgZm9yIChjb25zdCBzeCBvZiBjYW5kaWRhdGVYcykge1xuICAgICAgICBjb25zdCB0b0dob3N0WCA9IGdob3N0WCAtIHN4O1xuICAgICAgICBjb25zdCB0b0dob3N0WSA9IGdob3N0WSAtIGJhc2VZO1xuICAgICAgICBjb25zdCBkaXN0U3RyaWtlckdob3N0ID0gTWF0aC5oeXBvdCh0b0dob3N0WCwgdG9HaG9zdFkpO1xuICAgICAgICBpZiAoZGlzdFN0cmlrZXJHaG9zdCA8IDAuMDQpIGNvbnRpbnVlO1xuXG4gICAgICAgIGNvbnN0IGRpclNob3RYID0gdG9HaG9zdFggLyBkaXN0U3RyaWtlckdob3N0O1xuICAgICAgICBjb25zdCBkaXJTaG90WSA9IHRvR2hvc3RZIC8gZGlzdFN0cmlrZXJHaG9zdDtcblxuICAgICAgICAvLyBDdXQgYW5nbGUgY29zaW5lICgxLjAgPSBzdHJhaWdodCwgPCAwLjQ1ID0gdG9vIHRoaW4pXG4gICAgICAgIGNvbnN0IGN1dENvcyA9IGRpclNob3RYICogZGlyUGtYICsgZGlyU2hvdFkgKiBkaXJQa1k7XG4gICAgICAgIGlmIChjdXRDb3MgPCAwLjQyKSBjb250aW51ZTtcblxuICAgICAgICBjb25zdCBzdHJpa2VyVG9Db2luQ2xlYXIgPSBpc1BhdGhDbGVhcihcbiAgICAgICAgICBzeCxcbiAgICAgICAgICBiYXNlWSxcbiAgICAgICAgICBnaG9zdFgsXG4gICAgICAgICAgZ2hvc3RZLFxuICAgICAgICAgIGNmZy5zdHJpa2VyUmFkaXVzICogMC45LFxuICAgICAgICAgIGlnbm9yZVxuICAgICAgICApO1xuICAgICAgICBpZiAoIXN0cmlrZXJUb0NvaW5DbGVhcikgY29udGludWU7XG5cbiAgICAgICAgLy8gU2NvcmUgdGhpcyBzaG90XG4gICAgICAgIGNvbnN0IGtpbmRCb251cyA9IGNvaW4ua2luZCA9PT0gJ3F1ZWVuJyA/IDEuMjUgOiAxLjA7XG4gICAgICAgIGNvbnN0IGN1dFF1YWxpdHkgPSBjdXRDb3MgKiBjdXRDb3MgKiAxMjA7XG4gICAgICAgIGNvbnN0IGRpc3RQZW5hbHR5ID0gKGRpc3RDb2luUGsgKyBkaXN0U3RyaWtlckdob3N0ICogMC42NSkgKiA0NTtcbiAgICAgICAgY29uc3Qgc2NvcmUgPSBjdXRRdWFsaXR5ICoga2luZEJvbnVzIC0gZGlzdFBlbmFsdHk7XG5cbiAgICAgICAgaWYgKHNjb3JlID4gYmVzdFNjb3JlKSB7XG4gICAgICAgICAgYmVzdFNjb3JlID0gc2NvcmU7XG4gICAgICAgICAgY29uc3QgYW5nbGUgPSBNYXRoLmF0YW4yKGRpclNob3RZLCBkaXJTaG90WCk7XG4gICAgICAgICAgY29uc3QgcmF3UG93ZXIgPVxuICAgICAgICAgICAgMC4zMiArIChkaXN0U3RyaWtlckdob3N0ICogMC40MiArIGRpc3RDb2luUGsgKiAwLjUyKSAvIE1hdGgubWF4KDAuNTUsIGN1dENvcyk7XG4gICAgICAgICAgYmVzdFBsYW4gPSB7XG4gICAgICAgICAgICBzdHJpa2VyWDogc3gsXG4gICAgICAgICAgICBhbmdsZSxcbiAgICAgICAgICAgIHBvd2VyOiBNYXRoLm1heCgwLjMyLCBNYXRoLm1pbigwLjg4LCByYXdQb3dlcikpLFxuICAgICAgICAgIH07XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICAvLyBGYWxsYmFjazogYnJlYWsgc2hvdCBvciBkaXJlY3QgaGl0IG9uIGNsb3Nlc3QgdGFyZ2V0IGNvaW5cbiAgaWYgKCFiZXN0UGxhbikge1xuICAgIGNvbnN0IHN4ID0gY2FuZGlkYXRlWHNbTWF0aC5mbG9vcihjYW5kaWRhdGVYcy5sZW5ndGggLyAyKV07XG4gICAgY29uc3QgdGFyZ2V0ID0gdGFyZ2V0c1swXSB8fCB3b3JsZC5waWVjZXMuZmluZCgocCkgPT4gcC5hY3RpdmUgJiYgcC5raW5kICE9PSAnc3RyaWtlcicpO1xuICAgIGNvbnN0IHR4ID0gdGFyZ2V0ID8gdGFyZ2V0LnggOiAwLjU7XG4gICAgY29uc3QgdHkgPSB0YXJnZXQgPyB0YXJnZXQueSA6IDAuNTtcbiAgICBiZXN0UGxhbiA9IHtcbiAgICAgIHN0cmlrZXJYOiBzeCxcbiAgICAgIGFuZ2xlOiBNYXRoLmF0YW4yKHR5IC0gYmFzZVksIHR4IC0gc3gpICsgKE1hdGgucmFuZG9tKCkgLSAwLjUpICogMC4wNixcbiAgICAgIHBvd2VyOiAwLjcyICsgTWF0aC5yYW5kb20oKSAqIDAuMTYsXG4gICAgfTtcbiAgfVxuXG4gIC8vIFN1YnRsZSBodW1hbi1saWtlIGFpbSB2YXJpYW5jZSBzY2FsZWQgYnkgc2tpbGxcbiAgY29uc3QgbWF4RXJyUmFkID0gKDEgLSBza2lsbDAxKSAqIDAuMDQ4O1xuICBiZXN0UGxhbi5hbmdsZSArPSAoTWF0aC5yYW5kb20oKSAqIDIgLSAxKSAqIG1heEVyclJhZDtcbiAgYmVzdFBsYW4ucG93ZXIgPSBNYXRoLm1heCgwLjI1LCBNYXRoLm1pbigwLjkyLCBiZXN0UGxhbi5wb3dlciArIChNYXRoLnJhbmRvbSgpICogMiAtIDEpICogMC4wNCkpO1xuXG4gIHJldHVybiBiZXN0UGxhbjtcbn1cbiIsICIvKipcbiAqIEBmaWxlb3ZlcnZpZXcgRW5naW5lLWFnbm9zdGljIFdlYiBBdWRpbyBwbHVtYmluZyBmb3IgUGlsbG93Zm9ydCBXZWIgZ2FtZXMuXG4gKlxuICogSGFuZGxlcyBmaXJzdC1nZXN0dXJlIEF1ZGlvQ29udGV4dCB1bmxvY2ssIGlmcmFtZS1zYWZlIGBmZXRjaChzdHJpbmcpYCBhdWRpb1xuICogbG9hZGluZywgbG9vcGluZyBCR00gd2l0aCBjcm9zc2ZhZGUvc3RvcCwgcmF0ZS1saW1pdGVkIG9uZS1zaG90IFNGWCwgdm9sdW1lXG4gKiBidXNlcywgYW5kIG9wdGlvbmFsIG11dGUgcGVyc2lzdGVuY2UuIENvbnRhaW5zIG5vIHByZXNldCBzb3VuZHM7IGV4cG9zZXNcbiAqIGBjb250ZXh0YCBhbmQgYHNmeEdhaW5gL2BiZ21HYWluYCBzbyBnYW1lcyB3aXRoIGN1c3RvbSBXZWIgQXVkaW8gc3ludGhzIGNhblxuICogY29ubmVjdCBpbnRvIHRoZSBzYW1lIHVubG9ja2VkLCBtdXRlLWF3YXJlIGJ1cy5cbiAqL1xuXG5pbXBvcnQge2xvYWRTdGF0ZSwgc2F2ZVN0YXRlfSBmcm9tICdAcGlsbG93Zm9ydC93ZWIta2l0L3BsYXRmb3JtJztcblxuLyoqIE9wdGlvbnMgZm9yIGNyZWF0ZUF1ZGlvKCkuICovXG5leHBvcnQgaW50ZXJmYWNlIEF1ZGlvT3B0aW9ucyB7XG4gIC8qKiBJbml0aWFsIEJHTSBidXMgZ2FpbiBpbiBbMCwgMV0uIERlZmF1bHQgMC41LiAqL1xuICBiZ21Wb2x1bWU/OiBudW1iZXI7XG4gIC8qKiBJbml0aWFsIFNGWCBidXMgZ2FpbiBpbiBbMCwgMV0uIERlZmF1bHQgMC44LiAqL1xuICBzZnhWb2x1bWU/OiBudW1iZXI7XG4gIC8qKiBJbml0aWFsIG11dGUgc3RhdGUgKG92ZXJyaWRkZW4gaWYgYG11dGVTdG9yYWdlS2V5YCBoYXMgYSBzYXZlZCB2YWx1ZSkuICovXG4gIG11dGVkPzogYm9vbGVhbjtcbiAgLyoqIFdoZW4gc2V0LCBsb2FkcyBhbmQgcGVyc2lzdHMgdGhlIG11dGUgYm9vbGVhbiB1bmRlciB0aGlzIHN0b3JhZ2Uga2V5LiAqL1xuICBtdXRlU3RvcmFnZUtleT86IHN0cmluZztcbiAgLyoqIERlZmF1bHQgbWluaW11bSBtcyBiZXR3ZWVuIGlkZW50aWNhbCBTRlggcGxheXMuIERlZmF1bHQgNDAuICovXG4gIGRlZmF1bHRTZnhNaW5HYXBNcz86IG51bWJlcjtcbiAgLyoqIFRlc3QgaG9vayBmb3Igc3VwcGx5aW5nIGEgZmFrZSBBdWRpb0NvbnRleHQuICovXG4gIGNyZWF0ZUNvbnRleHQ/OiAoKSA9PiBBdWRpb0NvbnRleHQ7XG4gIC8qKiBUZXN0IGhvb2sgZm9yIHRoZSBtb25vdG9uaWMgY2xvY2sgKG1zKS4gRGVmYXVsdHMgdG8gYHBlcmZvcm1hbmNlLm5vd2AuICovXG4gIG5vdz86ICgpID0+IG51bWJlcjtcbn1cblxuLyoqIE9wdGlvbnMgZm9yIHBsYXlCZ20oKS4gKi9cbmV4cG9ydCBpbnRlcmZhY2UgQmdtUGxheU9wdGlvbnMge1xuICBsb29wPzogYm9vbGVhbjtcbiAgLyoqIFBlci10cmFjayBnYWluIG11bHRpcGxpZXIgaW4gWzAsIDFdLiBEZWZhdWx0IDEuICovXG4gIHZvbHVtZT86IG51bWJlcjtcbiAgLyoqIE9wdGlvbmFsIGZhZGUtaW4vb3V0IGR1cmF0aW9uIGluIG1zLiBEZWZhdWx0IDAuICovXG4gIGZhZGVNcz86IG51bWJlcjtcbn1cblxuLyoqIE9wdGlvbnMgZm9yIHBsYXlTZngoKS4gKi9cbmV4cG9ydCBpbnRlcmZhY2UgU2Z4UGxheU9wdGlvbnMge1xuICAvKiogUGVyLXBsYXkgZ2FpbiBtdWx0aXBsaWVyIGluIFswLCAxXS4gRGVmYXVsdCAxLiAqL1xuICB2b2x1bWU/OiBudW1iZXI7XG4gIC8qKiBCYXNlIHBsYXliYWNrIHJhdGUuIERlZmF1bHQgMS4gKi9cbiAgcmF0ZT86IG51bWJlcjtcbiAgLyoqIFJhbmRvbSBcdTAwQjEgcGxheWJhY2sgcmF0ZSBzcHJlYWQgKGUuZy4gMC4wOCBcdTIxOTIgW3JhdGUtMC4wOCwgcmF0ZSswLjA4XSkuICovXG4gIGppdHRlcj86IG51bWJlcjtcbiAgLyoqIE1pbmltdW0gbXMgYmV0d2VlbiBwbGF5cyBvZiB0aGUgc2FtZSBrZXkuIERlZmF1bHRzIHRvIGBkZWZhdWx0U2Z4TWluR2FwTXNgLiAqL1xuICBtaW5HYXBNcz86IG51bWJlcjtcbn1cblxuLyoqIEhhbmRsZSByZXR1cm5lZCBieSBjcmVhdGVBdWRpbygpLiAqL1xuZXhwb3J0IGludGVyZmFjZSBBdWRpb01hbmFnZXIge1xuICAvKiogVW5sb2NrZWQgQXVkaW9Db250ZXh0IChudWxsIGJlZm9yZSBmaXJzdCB1bmxvY2sgb3Igd2hlbiB1bnN1cHBvcnRlZCkuICovXG4gIHJlYWRvbmx5IGNvbnRleHQ6IEF1ZGlvQ29udGV4dCB8IG51bGw7XG4gIC8qKiBCR00gZ2FpbiBidXMgZm9yIGN1c3RvbSByb3V0aW5nLiAqL1xuICByZWFkb25seSBiZ21HYWluOiBHYWluTm9kZSB8IG51bGw7XG4gIC8qKiBTRlggZ2FpbiBidXMgZm9yIGN1c3RvbSBXZWIgQXVkaW8gc3ludGhzLiAqL1xuICByZWFkb25seSBzZnhHYWluOiBHYWluTm9kZSB8IG51bGw7XG4gIC8qKiBMYXppbHkgY3JlYXRlcyBhbmQgcmVzdW1lcyB0aGUgQXVkaW9Db250ZXh0OyBzYWZlIHRvIGNhbGwgcmVwZWF0ZWRseS4gKi9cbiAgdW5sb2NrKCk6IFByb21pc2U8dm9pZD47XG4gIC8qKiBQcmVsb2FkcyBuYW1lZCBhdWRpbyBVUkxzIGluIHBhcmFsbGVsOyBuZXZlciByZWplY3RzIG9uIG1pc3NpbmcgZmlsZXMuICovXG4gIGxvYWQoXG4gICAgdHJhY2tzOiBSZWNvcmQ8c3RyaW5nLCBzdHJpbmcgfCBVUkw+LFxuICApOiBQcm9taXNlPHtsb2FkZWQ6IHN0cmluZ1tdOyBmYWlsZWQ6IHN0cmluZ1tdfT47XG4gIC8qKiBQbGF5cyBhIHByZWxvYWRlZCBrZXkgb3IgVVJMIGFzIGxvb3BpbmcgQkdNLiAqL1xuICBwbGF5QmdtKGtleU9yVXJsOiBzdHJpbmcsIG9wdGlvbnM/OiBCZ21QbGF5T3B0aW9ucyk6IHZvaWQ7XG4gIC8qKiBTdG9wcyBhY3RpdmUgQkdNICh3aXRoIG9wdGlvbmFsIGZhZGUtb3V0IGluIG1zKS4gKi9cbiAgc3RvcEJnbShmYWRlTXM/OiBudW1iZXIpOiB2b2lkO1xuICAvKiogUGxheXMgYSBwcmVsb2FkZWQga2V5IG9yIFVSTCBhcyBhIG9uZS1zaG90IFNGWC4gKi9cbiAgcGxheVNmeChrZXlPclVybDogc3RyaW5nLCBvcHRpb25zPzogU2Z4UGxheU9wdGlvbnMpOiB2b2lkO1xuICBzZXRNdXRlZChtdXRlZDogYm9vbGVhbik6IHZvaWQ7XG4gIHRvZ2dsZU11dGUoKTogYm9vbGVhbjtcbiAgaXNNdXRlZCgpOiBib29sZWFuO1xuICBzZXRCZ21Wb2x1bWUodm9sdW1lOiBudW1iZXIpOiB2b2lkO1xuICBzZXRTZnhWb2x1bWUodm9sdW1lOiBudW1iZXIpOiB2b2lkO1xuICAvKiogU3RvcHMgYXVkaW8sIHJlbW92ZXMgZ2VzdHVyZSBsaXN0ZW5lcnMsIGFuZCBjbG9zZXMgdGhlIEF1ZGlvQ29udGV4dC4gKi9cbiAgZGlzcG9zZSgpOiB2b2lkO1xufVxuXG5mdW5jdGlvbiBjbGFtcDAxKHY6IG51bWJlcik6IG51bWJlciB7XG4gIHJldHVybiBOdW1iZXIuaXNGaW5pdGUodikgPyBNYXRoLm1pbigxLCBNYXRoLm1heCgwLCB2KSkgOiAwO1xufVxuXG5hc3luYyBmdW5jdGlvbiByZWFkU2F2ZWRNdXRlKGtleTogc3RyaW5nKTogUHJvbWlzZTxib29sZWFuIHwgbnVsbD4ge1xuICBjb25zdCB2YWwgPSBhd2FpdCBsb2FkU3RhdGU8Ym9vbGVhbiB8IG51bGw+KGtleSwgbnVsbCk7XG4gIHJldHVybiB0eXBlb2YgdmFsID09PSAnYm9vbGVhbicgPyB2YWwgOiBudWxsO1xufVxuXG5mdW5jdGlvbiB3cml0ZVNhdmVkTXV0ZShrZXk6IHN0cmluZywgbXV0ZWQ6IGJvb2xlYW4pOiB2b2lkIHtcbiAgdm9pZCBzYXZlU3RhdGUoa2V5LCBtdXRlZCk7XG59XG5cbi8qKiBDcmVhdGVzIGFuIGVuZ2luZS1hZ25vc3RpYyBXZWIgQXVkaW8gbWFuYWdlciB3aXRoIGF1dG9tYXRpYyBnZXN0dXJlIHVubG9jay4gKi9cbmV4cG9ydCBmdW5jdGlvbiBjcmVhdGVBdWRpbyhvcHRpb25zOiBBdWRpb09wdGlvbnMgPSB7fSk6IEF1ZGlvTWFuYWdlciB7XG4gIGxldCBiZ21Wb2x1bWUgPSBjbGFtcDAxKG9wdGlvbnMuYmdtVm9sdW1lID8/IDAuNSk7XG4gIGxldCBzZnhWb2x1bWUgPSBjbGFtcDAxKG9wdGlvbnMuc2Z4Vm9sdW1lID8/IDAuOCk7XG4gIGxldCBtdXRlZCA9IEJvb2xlYW4ob3B0aW9ucy5tdXRlZCA/PyBmYWxzZSk7XG4gIGNvbnN0IG11dGVTdG9yYWdlS2V5ID0gb3B0aW9ucy5tdXRlU3RvcmFnZUtleTtcbiAgY29uc3QgZGVmYXVsdFNmeE1pbkdhcE1zID0gTWF0aC5tYXgoMCwgb3B0aW9ucy5kZWZhdWx0U2Z4TWluR2FwTXMgPz8gNDApO1xuICBjb25zdCBub3cgPSBvcHRpb25zLm5vdyA/PyAoKCkgPT4gcGVyZm9ybWFuY2Uubm93KCkpO1xuXG4gIGxldCBjdHg6IEF1ZGlvQ29udGV4dCB8IG51bGwgPSBudWxsO1xuICBsZXQgbWFzdGVyR2FpbjogR2Fpbk5vZGUgfCBudWxsID0gbnVsbDtcbiAgbGV0IGJnbUdhaW46IEdhaW5Ob2RlIHwgbnVsbCA9IG51bGw7XG4gIGxldCBzZnhHYWluOiBHYWluTm9kZSB8IG51bGwgPSBudWxsO1xuICBsZXQgZGlzcG9zZWQgPSBmYWxzZTtcbiAgbGV0IG11dGVFeHBsaWNpdGx5U2V0ID0gZmFsc2U7XG5cbiAgY29uc3QgcmF3Qnl0ZXMgPSBuZXcgTWFwPHN0cmluZywgQXJyYXlCdWZmZXI+KCk7XG4gIGNvbnN0IGRlY29kZWQgPSBuZXcgTWFwPHN0cmluZywgQXVkaW9CdWZmZXI+KCk7XG4gIGNvbnN0IHBlbmRpbmdMb2FkcyA9IG5ldyBNYXA8c3RyaW5nLCBQcm9taXNlPHZvaWQ+PigpO1xuICBjb25zdCByZWdpc3RlcmVkS2V5cyA9IG5ldyBTZXQ8c3RyaW5nPigpO1xuICBjb25zdCBwZW5kaW5nRGVjb2RlcyA9IG5ldyBNYXA8c3RyaW5nLCBQcm9taXNlPEF1ZGlvQnVmZmVyIHwgbnVsbD4+KCk7XG4gIGNvbnN0IGxhc3RTZnhBdCA9IG5ldyBNYXA8c3RyaW5nLCBudW1iZXI+KCk7XG5cbiAgbGV0IGN1cnJlbnRCZ206IHtcbiAgICBrZXk6IHN0cmluZztcbiAgICBzb3VyY2U6IEF1ZGlvQnVmZmVyU291cmNlTm9kZTtcbiAgICBnYWluOiBHYWluTm9kZTtcbiAgfSB8IG51bGwgPSBudWxsO1xuICBsZXQgcGVuZGluZ0JnbToge2tleTogc3RyaW5nOyBvcHRzOiBCZ21QbGF5T3B0aW9uc30gfCBudWxsID0gbnVsbDtcbiAgbGV0IGxvYWRpbmdCZ21LZXk6IHN0cmluZyB8IG51bGwgPSBudWxsO1xuICBsZXQgYmdtR2VuZXJhdGlvbiA9IDA7XG5cbiAgaWYgKG11dGVTdG9yYWdlS2V5KSB7XG4gICAgdm9pZCByZWFkU2F2ZWRNdXRlKG11dGVTdG9yYWdlS2V5KS50aGVuKChzYXZlZCkgPT4ge1xuICAgICAgaWYgKCFkaXNwb3NlZCAmJiAhbXV0ZUV4cGxpY2l0bHlTZXQgJiYgc2F2ZWQgIT09IG51bGwpIHtcbiAgICAgICAgbXV0ZWQgPSBzYXZlZDtcbiAgICAgICAgc3luY0dhaW5zKCk7XG4gICAgICB9XG4gICAgfSk7XG4gIH1cblxuICBmdW5jdGlvbiBzeW5jR2FpbnMoKTogdm9pZCB7XG4gICAgaWYgKG1hc3RlckdhaW4pIG1hc3RlckdhaW4uZ2Fpbi52YWx1ZSA9IG11dGVkID8gMCA6IDE7XG4gICAgaWYgKGJnbUdhaW4pIGJnbUdhaW4uZ2Fpbi52YWx1ZSA9IGJnbVZvbHVtZTtcbiAgICBpZiAoc2Z4R2Fpbikgc2Z4R2Fpbi5nYWluLnZhbHVlID0gc2Z4Vm9sdW1lO1xuICB9XG5cbiAgZnVuY3Rpb24gZW5zdXJlQ29udGV4dCgpOiBBdWRpb0NvbnRleHQgfCBudWxsIHtcbiAgICBpZiAoZGlzcG9zZWQpIHJldHVybiBudWxsO1xuICAgIGlmIChjdHgpIHJldHVybiBjdHg7XG4gICAgY29uc3QgY3RvciA9XG4gICAgICBvcHRpb25zLmNyZWF0ZUNvbnRleHQgPz9cbiAgICAgICgoKSA9PiB7XG4gICAgICAgIGNvbnN0IEF1ZGlvQ3R4ID1cbiAgICAgICAgICBnbG9iYWxUaGlzLkF1ZGlvQ29udGV4dCA/P1xuICAgICAgICAgIChnbG9iYWxUaGlzIGFzIHt3ZWJraXRBdWRpb0NvbnRleHQ/OiB0eXBlb2YgQXVkaW9Db250ZXh0fSlcbiAgICAgICAgICAgIC53ZWJraXRBdWRpb0NvbnRleHQ7XG4gICAgICAgIGlmICghQXVkaW9DdHgpIHRocm93IG5ldyBFcnJvcignQXVkaW9Db250ZXh0IHVuYXZhaWxhYmxlJyk7XG4gICAgICAgIHJldHVybiBuZXcgQXVkaW9DdHgoKTtcbiAgICAgIH0pO1xuICAgIHRyeSB7XG4gICAgICBjdHggPSBjdG9yKCk7XG4gICAgICBtYXN0ZXJHYWluID0gY3R4LmNyZWF0ZUdhaW4oKTtcbiAgICAgIGJnbUdhaW4gPSBjdHguY3JlYXRlR2FpbigpO1xuICAgICAgc2Z4R2FpbiA9IGN0eC5jcmVhdGVHYWluKCk7XG4gICAgICBiZ21HYWluLmNvbm5lY3QobWFzdGVyR2Fpbik7XG4gICAgICBzZnhHYWluLmNvbm5lY3QobWFzdGVyR2Fpbik7XG4gICAgICBtYXN0ZXJHYWluLmNvbm5lY3QoY3R4LmRlc3RpbmF0aW9uKTtcbiAgICAgIHN5bmNHYWlucygpO1xuICAgICAgcmV0dXJuIGN0eDtcbiAgICB9IGNhdGNoIHtcbiAgICAgIGN0eCA9IG51bGw7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG4gIH1cblxuICBhc3luYyBmdW5jdGlvbiBmZXRjaEJ5dGVzKHVybDogc3RyaW5nIHwgVVJMKTogUHJvbWlzZTxBcnJheUJ1ZmZlciB8IG51bGw+IHtcbiAgICB0cnkge1xuICAgICAgLy8gUGxhaW4gc3RyaW5nIGZldGNoKCkgd29ya3MgaW5zaWRlIHRoZSBibG9iOiBwcmV2aWV3IGlmcmFtZSBicmlkZ2UuXG4gICAgICBjb25zdCByZXMgPSBhd2FpdCBmZXRjaChTdHJpbmcodXJsKSk7XG4gICAgICBpZiAoIXJlcy5vaykgcmV0dXJuIG51bGw7XG4gICAgICByZXR1cm4gYXdhaXQgcmVzLmFycmF5QnVmZmVyKCk7XG4gICAgfSBjYXRjaCB7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG4gIH1cblxuICBhc3luYyBmdW5jdGlvbiByZXNvbHZlQnVmZmVyKGtleU9yVXJsOiBzdHJpbmcpOiBQcm9taXNlPEF1ZGlvQnVmZmVyIHwgbnVsbD4ge1xuICAgIGlmIChkaXNwb3NlZCkgcmV0dXJuIG51bGw7XG4gICAgY29uc3QgY2FjaGVkID0gZGVjb2RlZC5nZXQoa2V5T3JVcmwpO1xuICAgIGlmIChjYWNoZWQpIHJldHVybiBjYWNoZWQ7XG4gICAgY29uc3QgaW5mbGlnaHQgPSBwZW5kaW5nRGVjb2Rlcy5nZXQoa2V5T3JVcmwpO1xuICAgIGlmIChpbmZsaWdodCkgcmV0dXJuIGluZmxpZ2h0O1xuXG4gICAgY29uc3QgdGFzayA9IChhc3luYyAoKSA9PiB7XG4gICAgICB0cnkge1xuICAgICAgICBjb25zdCBwZW5kaW5nTG9hZCA9IHBlbmRpbmdMb2Fkcy5nZXQoa2V5T3JVcmwpO1xuICAgICAgICBpZiAocGVuZGluZ0xvYWQpIHtcbiAgICAgICAgICBhd2FpdCBwZW5kaW5nTG9hZDtcbiAgICAgICAgICBpZiAoZGlzcG9zZWQpIHJldHVybiBudWxsO1xuICAgICAgICAgIGNvbnN0IGFmdGVyTG9hZCA9IGRlY29kZWQuZ2V0KGtleU9yVXJsKTtcbiAgICAgICAgICBpZiAoYWZ0ZXJMb2FkKSByZXR1cm4gYWZ0ZXJMb2FkO1xuICAgICAgICB9XG4gICAgICAgIGNvbnN0IGF1ZGlvQ3R4ID0gZW5zdXJlQ29udGV4dCgpO1xuICAgICAgICBpZiAoIWF1ZGlvQ3R4KSByZXR1cm4gbnVsbDtcbiAgICAgICAgbGV0IGJ5dGVzID0gcmF3Qnl0ZXMuZ2V0KGtleU9yVXJsKTtcbiAgICAgICAgaWYgKCFieXRlcykge1xuICAgICAgICAgIGlmIChyZWdpc3RlcmVkS2V5cy5oYXMoa2V5T3JVcmwpKSByZXR1cm4gbnVsbDtcbiAgICAgICAgICBjb25zdCBmZXRjaGVkID0gYXdhaXQgZmV0Y2hCeXRlcyhrZXlPclVybCk7XG4gICAgICAgICAgaWYgKCFmZXRjaGVkIHx8IGRpc3Bvc2VkKSByZXR1cm4gbnVsbDtcbiAgICAgICAgICBieXRlcyA9IGZldGNoZWQ7XG4gICAgICAgIH1cbiAgICAgICAgLy8gU2xpY2Ugc28gZGVjb2RlQXVkaW9EYXRhIGRldGFjaGluZyB0aGUgYnVmZmVyIGRvZXMgbm90IGNvcnJ1cHQgY2FjaGUuXG4gICAgICAgIGNvbnN0IGJ1ZiA9IGF3YWl0IGF1ZGlvQ3R4LmRlY29kZUF1ZGlvRGF0YShieXRlcy5zbGljZSgwKSk7XG4gICAgICAgIGlmIChkaXNwb3NlZCkgcmV0dXJuIG51bGw7XG4gICAgICAgIHJhd0J5dGVzLmRlbGV0ZShrZXlPclVybCk7XG4gICAgICAgIGRlY29kZWQuc2V0KGtleU9yVXJsLCBidWYpO1xuICAgICAgICByZXR1cm4gYnVmO1xuICAgICAgfSBjYXRjaCB7XG4gICAgICAgIHJhd0J5dGVzLmRlbGV0ZShrZXlPclVybCk7XG4gICAgICAgIHJldHVybiBudWxsO1xuICAgICAgfSBmaW5hbGx5IHtcbiAgICAgICAgcGVuZGluZ0RlY29kZXMuZGVsZXRlKGtleU9yVXJsKTtcbiAgICAgIH1cbiAgICB9KSgpO1xuICAgIHBlbmRpbmdEZWNvZGVzLnNldChrZXlPclVybCwgdGFzayk7XG4gICAgcmV0dXJuIHRhc2s7XG4gIH1cblxuICBmdW5jdGlvbiBzdG9wQmdtKGZhZGVNcyA9IDApOiB2b2lkIHtcbiAgICBiZ21HZW5lcmF0aW9uKys7XG4gICAgcGVuZGluZ0JnbSA9IG51bGw7XG4gICAgbG9hZGluZ0JnbUtleSA9IG51bGw7XG4gICAgaWYgKCFjdXJyZW50QmdtKSByZXR1cm47XG4gICAgY29uc3QgYWN0aXZlID0gY3VycmVudEJnbTtcbiAgICBjdXJyZW50QmdtID0gbnVsbDtcbiAgICB0cnkge1xuICAgICAgaWYgKGZhZGVNcyA+IDAgJiYgY3R4ICYmIGFjdGl2ZS5nYWluLmdhaW4ubGluZWFyUmFtcFRvVmFsdWVBdFRpbWUpIHtcbiAgICAgICAgY29uc3QgdCA9IGN0eC5jdXJyZW50VGltZTtcbiAgICAgICAgYWN0aXZlLmdhaW4uZ2Fpbi5jYW5jZWxTY2hlZHVsZWRWYWx1ZXM/Lih0KTtcbiAgICAgICAgYWN0aXZlLmdhaW4uZ2Fpbi5zZXRWYWx1ZUF0VGltZT8uKGFjdGl2ZS5nYWluLmdhaW4udmFsdWUsIHQpO1xuICAgICAgICBhY3RpdmUuZ2Fpbi5nYWluLmxpbmVhclJhbXBUb1ZhbHVlQXRUaW1lKDAsIHQgKyBmYWRlTXMgLyAxMDAwKTtcbiAgICAgICAgYWN0aXZlLnNvdXJjZS5zdG9wKHQgKyBmYWRlTXMgLyAxMDAwKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGFjdGl2ZS5zb3VyY2Uuc3RvcCgpO1xuICAgICAgfVxuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gU291cmNlIG1heSBhbHJlYWR5IGhhdmUgZW5kZWQuXG4gICAgfVxuICB9XG5cbiAgZnVuY3Rpb24gc3RhcnRCZ21Ob3coa2V5OiBzdHJpbmcsIG9wdHM6IEJnbVBsYXlPcHRpb25zLCBnZW46IG51bWJlcik6IHZvaWQge1xuICAgIGxvYWRpbmdCZ21LZXkgPSBrZXk7XG4gICAgdm9pZCByZXNvbHZlQnVmZmVyKGtleSkudGhlbigoYnVmZmVyKSA9PiB7XG4gICAgICBpZiAoZ2VuID09PSBiZ21HZW5lcmF0aW9uICYmIGxvYWRpbmdCZ21LZXkgPT09IGtleSkge1xuICAgICAgICBsb2FkaW5nQmdtS2V5ID0gbnVsbDtcbiAgICAgIH1cbiAgICAgIGlmIChkaXNwb3NlZCB8fCBnZW4gIT09IGJnbUdlbmVyYXRpb24gfHwgIWJ1ZmZlciB8fCAhY3R4IHx8ICFiZ21HYWluKSB7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICAgIGlmIChjdHguc3RhdGUgPT09ICdzdXNwZW5kZWQnKSB7XG4gICAgICAgIHBlbmRpbmdCZ20gPSB7a2V5LCBvcHRzfTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgY29uc3Qgc291cmNlID0gY3R4LmNyZWF0ZUJ1ZmZlclNvdXJjZSgpO1xuICAgICAgY29uc3QgZ2FpbiA9IGN0eC5jcmVhdGVHYWluKCk7XG4gICAgICBjb25zdCB0YXJnZXRWb2wgPSBjbGFtcDAxKG9wdHMudm9sdW1lID8/IDEpO1xuICAgICAgc291cmNlLmJ1ZmZlciA9IGJ1ZmZlcjtcbiAgICAgIHNvdXJjZS5sb29wID0gb3B0cy5sb29wID8/IHRydWU7XG4gICAgICBzb3VyY2UuY29ubmVjdChnYWluKTtcbiAgICAgIGdhaW4uY29ubmVjdChiZ21HYWluKTtcbiAgICAgIGNvbnN0IGZhZGVNcyA9IE1hdGgubWF4KDAsIG9wdHMuZmFkZU1zID8/IDApO1xuICAgICAgaWYgKGZhZGVNcyA+IDAgJiYgZ2Fpbi5nYWluLmxpbmVhclJhbXBUb1ZhbHVlQXRUaW1lKSB7XG4gICAgICAgIGNvbnN0IHQgPSBjdHguY3VycmVudFRpbWU7XG4gICAgICAgIGdhaW4uZ2Fpbi5zZXRWYWx1ZUF0VGltZT8uKDAsIHQpO1xuICAgICAgICBnYWluLmdhaW4ubGluZWFyUmFtcFRvVmFsdWVBdFRpbWUodGFyZ2V0Vm9sLCB0ICsgZmFkZU1zIC8gMTAwMCk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBnYWluLmdhaW4udmFsdWUgPSB0YXJnZXRWb2w7XG4gICAgICB9XG4gICAgICBzb3VyY2Uub25lbmRlZCA9ICgpID0+IHtcbiAgICAgICAgaWYgKGN1cnJlbnRCZ20/LnNvdXJjZSA9PT0gc291cmNlKSB7XG4gICAgICAgICAgY3VycmVudEJnbSA9IG51bGw7XG4gICAgICAgIH1cbiAgICAgIH07XG4gICAgICBzb3VyY2Uuc3RhcnQoKTtcbiAgICAgIGN1cnJlbnRCZ20gPSB7a2V5LCBzb3VyY2UsIGdhaW59O1xuICAgIH0pO1xuICB9XG5cbiAgZnVuY3Rpb24gcGxheUJnbShrZXlPclVybDogc3RyaW5nLCBvcHRzOiBCZ21QbGF5T3B0aW9ucyA9IHt9KTogdm9pZCB7XG4gICAgaWYgKGRpc3Bvc2VkKSByZXR1cm47XG4gICAgaWYgKGN1cnJlbnRCZ20/LmtleSA9PT0ga2V5T3JVcmwgfHwgbG9hZGluZ0JnbUtleSA9PT0ga2V5T3JVcmwpIHJldHVybjtcbiAgICBzdG9wQmdtKG9wdHMuZmFkZU1zID8/IDApO1xuICAgIGNvbnN0IGdlbiA9ICsrYmdtR2VuZXJhdGlvbjtcbiAgICBjb25zdCBhdWRpb0N0eCA9IGVuc3VyZUNvbnRleHQoKTtcbiAgICBpZiAoIWF1ZGlvQ3R4IHx8IGF1ZGlvQ3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgcGVuZGluZ0JnbSA9IHtrZXk6IGtleU9yVXJsLCBvcHRzfTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgc3RhcnRCZ21Ob3coa2V5T3JVcmwsIG9wdHMsIGdlbik7XG4gIH1cblxuICBhc3luYyBmdW5jdGlvbiB1bmxvY2soKTogUHJvbWlzZTx2b2lkPiB7XG4gICAgaWYgKGRpc3Bvc2VkKSByZXR1cm47XG4gICAgY29uc3QgYXVkaW9DdHggPSBlbnN1cmVDb250ZXh0KCk7XG4gICAgaWYgKCFhdWRpb0N0eCkgcmV0dXJuO1xuICAgIGlmIChhdWRpb0N0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgIHRyeSB7XG4gICAgICAgIGF3YWl0IGF1ZGlvQ3R4LnJlc3VtZSgpO1xuICAgICAgfSBjYXRjaCB7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICB9XG4gICAgaWYgKGF1ZGlvQ3R4LnN0YXRlID09PSAncnVubmluZycpIHtcbiAgICAgIGFib3J0LmFib3J0KCk7XG4gICAgICBpZiAocGVuZGluZ0JnbSAmJiAhZGlzcG9zZWQpIHtcbiAgICAgICAgY29uc3Qge2tleSwgb3B0c30gPSBwZW5kaW5nQmdtO1xuICAgICAgICBwZW5kaW5nQmdtID0gbnVsbDtcbiAgICAgICAgc3RhcnRCZ21Ob3coa2V5LCBvcHRzLCBiZ21HZW5lcmF0aW9uKTtcbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICBjb25zdCBhYm9ydCA9IG5ldyBBYm9ydENvbnRyb2xsZXIoKTtcbiAgY29uc3Qgd2luID0gKGdsb2JhbFRoaXMgYXMge3dpbmRvdz86IFdpbmRvd30pLndpbmRvdztcbiAgaWYgKHdpbj8uYWRkRXZlbnRMaXN0ZW5lcikge1xuICAgIGNvbnN0IG9uR2VzdHVyZSA9ICgpID0+IHtcbiAgICAgIHZvaWQgdW5sb2NrKCk7XG4gICAgfTtcbiAgICB3aW4uYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcmRvd24nLCBvbkdlc3R1cmUsIHtzaWduYWw6IGFib3J0LnNpZ25hbH0pO1xuICAgIHdpbi5hZGRFdmVudExpc3RlbmVyKCdrZXlkb3duJywgb25HZXN0dXJlLCB7c2lnbmFsOiBhYm9ydC5zaWduYWx9KTtcbiAgfVxuXG4gIHJldHVybiB7XG4gICAgZ2V0IGNvbnRleHQoKSB7XG4gICAgICByZXR1cm4gY3R4O1xuICAgIH0sXG4gICAgZ2V0IGJnbUdhaW4oKSB7XG4gICAgICByZXR1cm4gYmdtR2FpbjtcbiAgICB9LFxuICAgIGdldCBzZnhHYWluKCkge1xuICAgICAgcmV0dXJuIHNmeEdhaW47XG4gICAgfSxcbiAgICB1bmxvY2ssXG4gICAgYXN5bmMgbG9hZCh0cmFja3MpIHtcbiAgICAgIGlmIChkaXNwb3NlZCkgcmV0dXJuIHtsb2FkZWQ6IFtdLCBmYWlsZWQ6IE9iamVjdC5rZXlzKHRyYWNrcyl9O1xuICAgICAgY29uc3QgbG9hZGVkOiBzdHJpbmdbXSA9IFtdO1xuICAgICAgY29uc3QgZmFpbGVkOiBzdHJpbmdbXSA9IFtdO1xuICAgICAgYXdhaXQgUHJvbWlzZS5hbGwoXG4gICAgICAgIE9iamVjdC5lbnRyaWVzKHRyYWNrcykubWFwKChba2V5LCB1cmxdKSA9PiB7XG4gICAgICAgICAgcmVnaXN0ZXJlZEtleXMuYWRkKGtleSk7XG4gICAgICAgICAgY29uc3QgdGFzayA9IChhc3luYyAoKSA9PiB7XG4gICAgICAgICAgICBjb25zdCBieXRlcyA9IGF3YWl0IGZldGNoQnl0ZXModXJsKTtcbiAgICAgICAgICAgIGlmICghYnl0ZXMgfHwgZGlzcG9zZWQpIHtcbiAgICAgICAgICAgICAgZmFpbGVkLnB1c2goa2V5KTtcbiAgICAgICAgICAgICAgcmV0dXJuO1xuICAgICAgICAgICAgfVxuICAgICAgICAgICAgaWYgKGN0eCkge1xuICAgICAgICAgICAgICB0cnkge1xuICAgICAgICAgICAgICAgIGNvbnN0IGJ1ZiA9IGF3YWl0IGN0eC5kZWNvZGVBdWRpb0RhdGEoYnl0ZXMuc2xpY2UoMCkpO1xuICAgICAgICAgICAgICAgIGlmIChkaXNwb3NlZCkge1xuICAgICAgICAgICAgICAgICAgZmFpbGVkLnB1c2goa2V5KTtcbiAgICAgICAgICAgICAgICAgIHJldHVybjtcbiAgICAgICAgICAgICAgICB9XG4gICAgICAgICAgICAgICAgZGVjb2RlZC5zZXQoa2V5LCBidWYpO1xuICAgICAgICAgICAgICAgIGxvYWRlZC5wdXNoKGtleSk7XG4gICAgICAgICAgICAgICAgcmV0dXJuO1xuICAgICAgICAgICAgICB9IGNhdGNoIHtcbiAgICAgICAgICAgICAgICBmYWlsZWQucHVzaChrZXkpO1xuICAgICAgICAgICAgICAgIHJldHVybjtcbiAgICAgICAgICAgICAgfVxuICAgICAgICAgICAgfVxuICAgICAgICAgICAgcmF3Qnl0ZXMuc2V0KGtleSwgYnl0ZXMpO1xuICAgICAgICAgICAgbG9hZGVkLnB1c2goa2V5KTtcbiAgICAgICAgICB9KSgpO1xuICAgICAgICAgIGNvbnN0IHRyYWNrZWQgPSB0YXNrLmZpbmFsbHkoKCkgPT4ge1xuICAgICAgICAgICAgaWYgKHBlbmRpbmdMb2Fkcy5nZXQoa2V5KSA9PT0gdHJhY2tlZCkge1xuICAgICAgICAgICAgICBwZW5kaW5nTG9hZHMuZGVsZXRlKGtleSk7XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfSk7XG4gICAgICAgICAgcGVuZGluZ0xvYWRzLnNldChrZXksIHRyYWNrZWQpO1xuICAgICAgICAgIHJldHVybiB0cmFja2VkO1xuICAgICAgICB9KSxcbiAgICAgICk7XG4gICAgICByZXR1cm4ge2xvYWRlZCwgZmFpbGVkfTtcbiAgICB9LFxuICAgIHBsYXlCZ20sXG4gICAgc3RvcEJnbSxcbiAgICBwbGF5U2Z4KGtleU9yVXJsLCBvcHRzID0ge30pIHtcbiAgICAgIGlmIChkaXNwb3NlZCB8fCBtdXRlZCkgcmV0dXJuO1xuICAgICAgY29uc3QgYXVkaW9DdHggPSBlbnN1cmVDb250ZXh0KCk7XG4gICAgICBpZiAoIWF1ZGlvQ3R4IHx8IGF1ZGlvQ3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJyB8fCAhc2Z4R2FpbikgcmV0dXJuO1xuICAgICAgY29uc3QgbWluR2FwID0gb3B0cy5taW5HYXBNcyA/PyBkZWZhdWx0U2Z4TWluR2FwTXM7XG4gICAgICBjb25zdCB0ID0gbm93KCk7XG4gICAgICBjb25zdCBwcmV2ID0gbGFzdFNmeEF0LmdldChrZXlPclVybCk7XG4gICAgICBpZiAobWluR2FwID4gMCAmJiBwcmV2ICE9PSB1bmRlZmluZWQgJiYgdCAtIHByZXYgPCBtaW5HYXApIHJldHVybjtcbiAgICAgIGxhc3RTZnhBdC5zZXQoa2V5T3JVcmwsIHQpO1xuXG4gICAgICB2b2lkIHJlc29sdmVCdWZmZXIoa2V5T3JVcmwpLnRoZW4oKGJ1ZmZlcikgPT4ge1xuICAgICAgICBpZiAoZGlzcG9zZWQgfHwgbXV0ZWQgfHwgIWJ1ZmZlciB8fCAhY3R4IHx8ICFzZnhHYWluKSByZXR1cm47XG4gICAgICAgIGNvbnN0IHNvdXJjZSA9IGN0eC5jcmVhdGVCdWZmZXJTb3VyY2UoKTtcbiAgICAgICAgY29uc3QgZ2FpbiA9IGN0eC5jcmVhdGVHYWluKCk7XG4gICAgICAgIHNvdXJjZS5idWZmZXIgPSBidWZmZXI7XG4gICAgICAgIGNvbnN0IGJhc2VSYXRlID0gb3B0cy5yYXRlID8/IDE7XG4gICAgICAgIGNvbnN0IGppdHRlciA9IG9wdHMuaml0dGVyID8/IDA7XG4gICAgICAgIGlmIChzb3VyY2UucGxheWJhY2tSYXRlKSB7XG4gICAgICAgICAgc291cmNlLnBsYXliYWNrUmF0ZS52YWx1ZSA9XG4gICAgICAgICAgICBqaXR0ZXIgPiAwXG4gICAgICAgICAgICAgID8gTWF0aC5tYXgoMC4yNSwgYmFzZVJhdGUgKyAoTWF0aC5yYW5kb20oKSAqIDIgLSAxKSAqIGppdHRlcilcbiAgICAgICAgICAgICAgOiBiYXNlUmF0ZTtcbiAgICAgICAgfVxuICAgICAgICBnYWluLmdhaW4udmFsdWUgPSBjbGFtcDAxKG9wdHMudm9sdW1lID8/IDEpO1xuICAgICAgICBzb3VyY2UuY29ubmVjdChnYWluKTtcbiAgICAgICAgZ2Fpbi5jb25uZWN0KHNmeEdhaW4pO1xuICAgICAgICBzb3VyY2Uuc3RhcnQoKTtcbiAgICAgIH0pO1xuICAgIH0sXG4gICAgc2V0TXV0ZWQobmV4dCkge1xuICAgICAgbXV0ZUV4cGxpY2l0bHlTZXQgPSB0cnVlO1xuICAgICAgbXV0ZWQgPSBCb29sZWFuKG5leHQpO1xuICAgICAgc3luY0dhaW5zKCk7XG4gICAgICBpZiAobXV0ZVN0b3JhZ2VLZXkpIHdyaXRlU2F2ZWRNdXRlKG11dGVTdG9yYWdlS2V5LCBtdXRlZCk7XG4gICAgfSxcbiAgICB0b2dnbGVNdXRlKCkge1xuICAgICAgbXV0ZUV4cGxpY2l0bHlTZXQgPSB0cnVlO1xuICAgICAgbXV0ZWQgPSAhbXV0ZWQ7XG4gICAgICBzeW5jR2FpbnMoKTtcbiAgICAgIGlmIChtdXRlU3RvcmFnZUtleSkgd3JpdGVTYXZlZE11dGUobXV0ZVN0b3JhZ2VLZXksIG11dGVkKTtcbiAgICAgIHJldHVybiBtdXRlZDtcbiAgICB9LFxuICAgIGlzTXV0ZWQ6ICgpID0+IG11dGVkLFxuICAgIHNldEJnbVZvbHVtZSh2b2x1bWUpIHtcbiAgICAgIGJnbVZvbHVtZSA9IGNsYW1wMDEodm9sdW1lKTtcbiAgICAgIHN5bmNHYWlucygpO1xuICAgIH0sXG4gICAgc2V0U2Z4Vm9sdW1lKHZvbHVtZSkge1xuICAgICAgc2Z4Vm9sdW1lID0gY2xhbXAwMSh2b2x1bWUpO1xuICAgICAgc3luY0dhaW5zKCk7XG4gICAgfSxcbiAgICBkaXNwb3NlKCkge1xuICAgICAgZGlzcG9zZWQgPSB0cnVlO1xuICAgICAgc3RvcEJnbSgpO1xuICAgICAgYWJvcnQuYWJvcnQoKTtcbiAgICAgIGNvbnN0IHRvQ2xvc2UgPSBjdHg7XG4gICAgICBjdHggPSBudWxsO1xuICAgICAgbWFzdGVyR2FpbiA9IG51bGw7XG4gICAgICBiZ21HYWluID0gbnVsbDtcbiAgICAgIHNmeEdhaW4gPSBudWxsO1xuICAgICAgdm9pZCB0b0Nsb3NlPy5jbG9zZT8uKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH0sXG4gIH07XG59XG4iLCAiaW1wb3J0IHsgY3JlYXRlQXVkaW8sIHR5cGUgQXVkaW9NYW5hZ2VyIH0gZnJvbSAnQHBpbGxvd2ZvcnQvd2ViLWtpdC9hdWRpbyc7XG5cbmNvbnN0IFNGWF9UUkFDS1MgPSB7XG4gIGJnbTogJ2Fzc2V0cy9hdWRpby9iZ21fbG91bmdlLm1wMycsXG4gIGNvaW4xOiAnYXNzZXRzL2F1ZGlvL3NmeF9jb2luX2hpdF8xLndhdicsXG4gIGNvaW4yOiAnYXNzZXRzL2F1ZGlvL3NmeF9jb2luX2hpdF8yLndhdicsXG4gIGNvaW4zOiAnYXNzZXRzL2F1ZGlvL3NmeF9jb2luX2hpdF8zLndhdicsXG4gIHN0cmlrZXIxOiAnYXNzZXRzL2F1ZGlvL3NmeF9zdHJpa2VyX2hpdF8xLndhdicsXG4gIHN0cmlrZXIyOiAnYXNzZXRzL2F1ZGlvL3NmeF9zdHJpa2VyX2hpdF8yLndhdicsXG4gIGZsaWNrOiAnYXNzZXRzL2F1ZGlvL3NmeF9mbGljay53YXYnLFxuICBjdXNoaW9uOiAnYXNzZXRzL2F1ZGlvL3NmeF9jdXNoaW9uLndhdicsXG4gIHBvY2tldDogJ2Fzc2V0cy9hdWRpby9zZnhfcG9ja2V0LndhdicsXG4gIHBvY2tldFF1ZWVuOiAnYXNzZXRzL2F1ZGlvL3NmeF9wb2NrZXRfcXVlZW4ud2F2JyxcbiAgZm91bDogJ2Fzc2V0cy9hdWRpby9zZnhfZm91bC53YXYnLFxuICBjbGljazogJ2Fzc2V0cy9hdWRpby9zZnhfdWlfY2xpY2sud2F2Jyxcbn0gYXMgY29uc3Q7XG5cbi8qKiBNYXhpbXVtIEJHTSBidXMgZ2FpbiBhdCAxMDAlIHNsaWRlciBzbyBsb3VuZ2UgbXVzaWMgc3RheXMgd2FybSBiZW5lYXRoIFNGWCAmIHZvaWNlIGNoYXQuICovXG5jb25zdCBNQVhfQkdNX0dBSU4gPSAwLjI4O1xuY29uc3QgREVGQVVMVF9TRlhfR0FJTiA9IDAuNjtcbmNvbnN0IFZPSUNFX0RVQ0tfRkFDVE9SID0gMC4zODtcblxuZXhwb3J0IGludGVyZmFjZSBBdWRpb0NvbmZpZ1N0YXRlIHtcbiAgc2Z4TXV0ZWQ6IGJvb2xlYW47XG4gIG11c2ljRW5hYmxlZDogYm9vbGVhbjtcbiAgbXVzaWNWb2x1bWU6IG51bWJlcjsgLy8gMC4uMVxufVxuXG5leHBvcnQgY2xhc3MgQ2Fycm9tQXVkaW8ge1xuICBwcml2YXRlIG1ncjogQXVkaW9NYW5hZ2VyO1xuICBwcml2YXRlIGxvYWRlZEtleXMgPSBuZXcgU2V0PHN0cmluZz4oKTtcbiAgcHJpdmF0ZSBiZ21QbGF5aW5nID0gZmFsc2U7XG4gIHByaXZhdGUgaGFzVXNlckdlc3R1cmUgPSBmYWxzZTtcblxuICBwcml2YXRlIHNmeE11dGVkID0gZmFsc2U7XG4gIHByaXZhdGUgbXVzaWNFbmFibGVkID0gdHJ1ZTtcbiAgcHJpdmF0ZSBtdXNpY1ZvbHVtZSA9IDAuNjU7XG4gIHByaXZhdGUgdm9pY2VEdWNrZWQgPSBmYWxzZTtcblxuICBwcml2YXRlIGxhc3RDb2luSGl0TXMgPSAwO1xuICBwcml2YXRlIGxhc3RTdHJpa2VySGl0TXMgPSAwO1xuICBwcml2YXRlIGxhc3RDdXNoaW9uSGl0TXMgPSAwO1xuICBwcml2YXRlIHJlY2VudEhpdFRpbWVzOiBudW1iZXJbXSA9IFtdO1xuICBwcml2YXRlIGNvaW5JZHggPSAwO1xuICBwcml2YXRlIHN0cmlrZXJJZHggPSAwO1xuXG4gIGNvbnN0cnVjdG9yKGluaXRpYWw/OiBQYXJ0aWFsPEF1ZGlvQ29uZmlnU3RhdGU+KSB7XG4gICAgdGhpcy5zZnhNdXRlZCA9IEJvb2xlYW4oaW5pdGlhbD8uc2Z4TXV0ZWQgPz8gZmFsc2UpO1xuICAgIHRoaXMubXVzaWNFbmFibGVkID0gaW5pdGlhbD8ubXVzaWNFbmFibGVkID8/IHRydWU7XG4gICAgdGhpcy5tdXNpY1ZvbHVtZSA9IHRoaXMuY2xhbXAwMShpbml0aWFsPy5tdXNpY1ZvbHVtZSA/PyAwLjY1KTtcblxuICAgIHRoaXMubWdyID0gY3JlYXRlQXVkaW8oe1xuICAgICAgYmdtVm9sdW1lOiB0aGlzLmNvbXB1dGVCZ21HYWluKCksXG4gICAgICBzZnhWb2x1bWU6IHRoaXMuc2Z4TXV0ZWQgPyAwIDogREVGQVVMVF9TRlhfR0FJTixcbiAgICAgIG11dGVkOiBmYWxzZSxcbiAgICAgIGRlZmF1bHRTZnhNaW5HYXBNczogMjgsXG4gICAgfSk7XG5cbiAgICB0aGlzLmJpbmRGaXJzdEdlc3R1cmVVbmxvY2soKTtcbiAgfVxuXG4gIHByaXZhdGUgY2xhbXAwMSh2OiBudW1iZXIpOiBudW1iZXIge1xuICAgIHJldHVybiBOdW1iZXIuaXNGaW5pdGUodikgPyBNYXRoLm1pbigxLCBNYXRoLm1heCgwLCB2KSkgOiAwLjY1O1xuICB9XG5cbiAgcHJpdmF0ZSBjb21wdXRlQmdtR2FpbigpOiBudW1iZXIge1xuICAgIGlmICghdGhpcy5tdXNpY0VuYWJsZWQgfHwgdGhpcy5tdXNpY1ZvbHVtZSA8PSAwKSByZXR1cm4gMDtcbiAgICByZXR1cm4gdGhpcy5tdXNpY1ZvbHVtZSAqIE1BWF9CR01fR0FJTiAqICh0aGlzLnZvaWNlRHVja2VkID8gVk9JQ0VfRFVDS19GQUNUT1IgOiAxKTtcbiAgfVxuXG4gIHByaXZhdGUgc3luY0dhaW5zKHNtb290aCA9IGZhbHNlKTogdm9pZCB7XG4gICAgY29uc3QgYmdtVGFyZ2V0ID0gdGhpcy5jb21wdXRlQmdtR2FpbigpO1xuICAgIGNvbnN0IHNmeFRhcmdldCA9IHRoaXMuc2Z4TXV0ZWQgPyAwIDogREVGQVVMVF9TRlhfR0FJTjtcblxuICAgIHRoaXMubWdyLnNldEJnbVZvbHVtZShiZ21UYXJnZXQpO1xuICAgIHRoaXMubWdyLnNldFNmeFZvbHVtZShzZnhUYXJnZXQpO1xuXG4gICAgaWYgKHNtb290aCAmJiB0aGlzLm1nci5jb250ZXh0ICYmIHRoaXMubWdyLmJnbUdhaW4pIHtcbiAgICAgIHRyeSB7XG4gICAgICAgIGNvbnN0IG5vdyA9IHRoaXMubWdyLmNvbnRleHQuY3VycmVudFRpbWU7XG4gICAgICAgIHRoaXMubWdyLmJnbUdhaW4uZ2Fpbi5jYW5jZWxTY2hlZHVsZWRWYWx1ZXMobm93KTtcbiAgICAgICAgdGhpcy5tZ3IuYmdtR2Fpbi5nYWluLnNldFRhcmdldEF0VGltZShiZ21UYXJnZXQsIG5vdywgMC4wOCk7XG4gICAgICB9IGNhdGNoIHtcbiAgICAgICAgLy8gRmFsbGJhY2sgYWxyZWFkeSBzZXQgdmlhIHNldEJnbVZvbHVtZVxuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgYmluZEZpcnN0R2VzdHVyZVVubG9jaygpOiB2b2lkIHtcbiAgICBpZiAodHlwZW9mIHdpbmRvdyA9PT0gJ3VuZGVmaW5lZCcpIHJldHVybjtcbiAgICBjb25zdCBvbkZpcnN0R2VzdHVyZSA9ICgpID0+IHtcbiAgICAgIHdpbmRvdy5yZW1vdmVFdmVudExpc3RlbmVyKCdwb2ludGVyZG93bicsIG9uRmlyc3RHZXN0dXJlLCB0cnVlKTtcbiAgICAgIHdpbmRvdy5yZW1vdmVFdmVudExpc3RlbmVyKCdrZXlkb3duJywgb25GaXJzdEdlc3R1cmUsIHRydWUpO1xuICAgICAgdGhpcy51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgIH07XG4gICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJkb3duJywgb25GaXJzdEdlc3R1cmUsIHsgY2FwdHVyZTogdHJ1ZSwgcGFzc2l2ZTogdHJ1ZSB9KTtcbiAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigna2V5ZG93bicsIG9uRmlyc3RHZXN0dXJlLCB7IGNhcHR1cmU6IHRydWUsIHBhc3NpdmU6IHRydWUgfSk7XG4gIH1cblxuICBwdWJsaWMgYXN5bmMgcHJlbG9hZCgpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICB0cnkge1xuICAgICAgY29uc3QgcmVzID0gYXdhaXQgdGhpcy5tZ3IubG9hZChTRlhfVFJBQ0tTKTtcbiAgICAgIGZvciAoY29uc3QgayBvZiByZXMubG9hZGVkKSB7XG4gICAgICAgIHRoaXMubG9hZGVkS2V5cy5hZGQoayk7XG4gICAgICB9XG4gICAgICAvLyBJZiB0aGUgcGxheWVyIGludGVyYWN0ZWQgd2hpbGUgYXNzZXRzIHdlcmUgc3RpbGwgZmV0Y2hpbmcsIHN0YXJ0IEJHTSBub3cuXG4gICAgICBpZiAodGhpcy5oYXNVc2VyR2VzdHVyZSAmJiB0aGlzLm11c2ljRW5hYmxlZCAmJiAhdGhpcy5iZ21QbGF5aW5nKSB7XG4gICAgICAgIHRoaXMuc3RhcnRCZ21JZlJlYWR5KDgwMCk7XG4gICAgICB9XG4gICAgfSBjYXRjaCB7XG4gICAgICAvLyBLZWVwIHNpbGVudCBmYWxsYmFja1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgc3RhcnRCZ21JZlJlYWR5KGZhZGVNczogbnVtYmVyKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmhhc1VzZXJHZXN0dXJlIHx8ICF0aGlzLm11c2ljRW5hYmxlZCB8fCB0aGlzLm11c2ljVm9sdW1lIDw9IDApIHJldHVybjtcbiAgICBpZiAoIXRoaXMubG9hZGVkS2V5cy5oYXMoJ2JnbScpIHx8IHRoaXMuYmdtUGxheWluZykgcmV0dXJuO1xuICAgIHRoaXMuc3luY0dhaW5zKGZhbHNlKTtcbiAgICB0aGlzLm1nci5wbGF5QmdtKCdiZ20nLCB7IGxvb3A6IHRydWUsIHZvbHVtZTogMS4wLCBmYWRlTXMgfSk7XG4gICAgdGhpcy5iZ21QbGF5aW5nID0gdHJ1ZTtcbiAgfVxuXG4gIHB1YmxpYyB1bmxvY2tBbmRTdGFydEJnbSgpOiB2b2lkIHtcbiAgICB0aGlzLmhhc1VzZXJHZXN0dXJlID0gdHJ1ZTtcbiAgICB2b2lkIHRoaXMubWdyLnVubG9jaygpO1xuICAgIHRoaXMuc3RhcnRCZ21JZlJlYWR5KDgwMCk7XG4gIH1cblxuICBwdWJsaWMgYXBwbHlTZXR0aW5ncyhjZmc6IFBhcnRpYWw8QXVkaW9Db25maWdTdGF0ZT4pOiB2b2lkIHtcbiAgICBpZiAodHlwZW9mIGNmZy5zZnhNdXRlZCA9PT0gJ2Jvb2xlYW4nKSB7XG4gICAgICB0aGlzLnNmeE11dGVkID0gY2ZnLnNmeE11dGVkO1xuICAgIH1cbiAgICBpZiAodHlwZW9mIGNmZy5tdXNpY1ZvbHVtZSA9PT0gJ251bWJlcicpIHtcbiAgICAgIHRoaXMubXVzaWNWb2x1bWUgPSB0aGlzLmNsYW1wMDEoY2ZnLm11c2ljVm9sdW1lKTtcbiAgICB9XG4gICAgaWYgKHR5cGVvZiBjZmcubXVzaWNFbmFibGVkID09PSAnYm9vbGVhbicpIHtcbiAgICAgIHRoaXMubXVzaWNFbmFibGVkID0gY2ZnLm11c2ljRW5hYmxlZDtcbiAgICB9XG5cbiAgICB0aGlzLnN5bmNHYWlucyh0cnVlKTtcblxuICAgIGlmICghdGhpcy5tdXNpY0VuYWJsZWQgfHwgdGhpcy5tdXNpY1ZvbHVtZSA8PSAwKSB7XG4gICAgICBpZiAodGhpcy5iZ21QbGF5aW5nKSB7XG4gICAgICAgIHRoaXMubWdyLnN0b3BCZ20oMzAwKTtcbiAgICAgICAgdGhpcy5iZ21QbGF5aW5nID0gZmFsc2U7XG4gICAgICB9XG4gICAgfSBlbHNlIGlmICh0aGlzLmhhc1VzZXJHZXN0dXJlICYmICF0aGlzLmJnbVBsYXlpbmcpIHtcbiAgICAgIHRoaXMuc3RhcnRCZ21JZlJlYWR5KDUwMCk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIGlzU2Z4TXV0ZWQoKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMuc2Z4TXV0ZWQ7XG4gIH1cblxuICBwdWJsaWMgc2V0U2Z4TXV0ZWQobXV0ZWQ6IGJvb2xlYW4pOiB2b2lkIHtcbiAgICB0aGlzLnNmeE11dGVkID0gbXV0ZWQ7XG4gICAgdGhpcy5zeW5jR2FpbnMoZmFsc2UpO1xuICB9XG5cbiAgcHVibGljIHRvZ2dsZVNmeE11dGUoKTogYm9vbGVhbiB7XG4gICAgdGhpcy5zZXRTZnhNdXRlZCghdGhpcy5zZnhNdXRlZCk7XG4gICAgcmV0dXJuIHRoaXMuc2Z4TXV0ZWQ7XG4gIH1cblxuICAvKiogTGVnYWN5IGFsaWFzIGtlcHQgZm9yIGNvbXBhdGliaWxpdHkgXHUyMDE0IGNvbnRyb2xzIFNGWCBtdXRlIGluZGVwZW5kZW50bHkgb2YgTXVzaWMuICovXG4gIHB1YmxpYyBpc011dGVkKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLmlzU2Z4TXV0ZWQoKTtcbiAgfVxuXG4gIHB1YmxpYyBzZXRNdXRlZChtdXRlZDogYm9vbGVhbik6IHZvaWQge1xuICAgIHRoaXMuc2V0U2Z4TXV0ZWQobXV0ZWQpO1xuICB9XG5cbiAgcHVibGljIHRvZ2dsZU11dGUoKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMudG9nZ2xlU2Z4TXV0ZSgpO1xuICB9XG5cbiAgcHVibGljIGlzTXVzaWNFbmFibGVkKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLm11c2ljRW5hYmxlZDtcbiAgfVxuXG4gIHB1YmxpYyBzZXRNdXNpY0VuYWJsZWQoZW5hYmxlZDogYm9vbGVhbik6IHZvaWQge1xuICAgIHRoaXMubXVzaWNFbmFibGVkID0gZW5hYmxlZDtcbiAgICBpZiAoZW5hYmxlZCkge1xuICAgICAgdGhpcy5oYXNVc2VyR2VzdHVyZSA9IHRydWU7XG4gICAgICB2b2lkIHRoaXMubWdyLnVubG9jaygpO1xuICAgICAgdGhpcy5zeW5jR2FpbnModHJ1ZSk7XG4gICAgICBpZiAoIXRoaXMuYmdtUGxheWluZykge1xuICAgICAgICB0aGlzLnN0YXJ0QmdtSWZSZWFkeSg2MDApO1xuICAgICAgfVxuICAgIH0gZWxzZSB7XG4gICAgICB0aGlzLnN5bmNHYWlucyh0cnVlKTtcbiAgICAgIGlmICh0aGlzLmJnbVBsYXlpbmcpIHtcbiAgICAgICAgdGhpcy5tZ3Iuc3RvcEJnbSgzMDApO1xuICAgICAgICB0aGlzLmJnbVBsYXlpbmcgPSBmYWxzZTtcbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICBwdWJsaWMgdG9nZ2xlTXVzaWMoKTogYm9vbGVhbiB7XG4gICAgdGhpcy5zZXRNdXNpY0VuYWJsZWQoIXRoaXMubXVzaWNFbmFibGVkKTtcbiAgICByZXR1cm4gdGhpcy5tdXNpY0VuYWJsZWQ7XG4gIH1cblxuICBwdWJsaWMgZ2V0TXVzaWNWb2x1bWUoKTogbnVtYmVyIHtcbiAgICByZXR1cm4gdGhpcy5tdXNpY1ZvbHVtZTtcbiAgfVxuXG4gIHB1YmxpYyBzZXRNdXNpY1ZvbHVtZSh2b2x1bWUwMTogbnVtYmVyKTogdm9pZCB7XG4gICAgdGhpcy5tdXNpY1ZvbHVtZSA9IHRoaXMuY2xhbXAwMSh2b2x1bWUwMSk7XG4gICAgaWYgKHRoaXMubXVzaWNWb2x1bWUgPiAwICYmICF0aGlzLm11c2ljRW5hYmxlZCkge1xuICAgICAgdGhpcy5tdXNpY0VuYWJsZWQgPSB0cnVlO1xuICAgIH1cbiAgICB0aGlzLnN5bmNHYWlucyh0cnVlKTtcbiAgICBpZiAodGhpcy5tdXNpY0VuYWJsZWQgJiYgdGhpcy5tdXNpY1ZvbHVtZSA+IDAgJiYgdGhpcy5oYXNVc2VyR2VzdHVyZSAmJiAhdGhpcy5iZ21QbGF5aW5nKSB7XG4gICAgICB0aGlzLnN0YXJ0QmdtSWZSZWFkeSg0MDApO1xuICAgIH0gZWxzZSBpZiAodGhpcy5tdXNpY1ZvbHVtZSA8PSAwICYmIHRoaXMuYmdtUGxheWluZykge1xuICAgICAgdGhpcy5tZ3Iuc3RvcEJnbSgyMDApO1xuICAgICAgdGhpcy5iZ21QbGF5aW5nID0gZmFsc2U7XG4gICAgfVxuICB9XG5cbiAgLyoqIEdlbnRseSBkdWNrcyBsb3VuZ2UgbXVzaWMgd2hpbGUgV2ViUlRDIHZvaWNlIGNoYXQgaXMgYWN0aXZlIHNvIHZvaWNlcyBzdGF5IGNyeXN0YWwgY2xlYXIuICovXG4gIHB1YmxpYyBzZXRWb2ljZUR1Y2tpbmcoZHVja2VkOiBib29sZWFuKTogdm9pZCB7XG4gICAgaWYgKHRoaXMudm9pY2VEdWNrZWQgPT09IGR1Y2tlZCkgcmV0dXJuO1xuICAgIHRoaXMudm9pY2VEdWNrZWQgPSBkdWNrZWQ7XG4gICAgdGhpcy5zeW5jR2FpbnModHJ1ZSk7XG4gIH1cblxuICBwcml2YXRlIHZpYnJhdGUocGF0dGVybjogbnVtYmVyIHwgbnVtYmVyW10pOiB2b2lkIHtcbiAgICBpZiAodGhpcy5zZnhNdXRlZCkgcmV0dXJuO1xuICAgIHRyeSB7XG4gICAgICBpZiAodHlwZW9mIG5hdmlnYXRvciAhPT0gJ3VuZGVmaW5lZCcgJiYgdHlwZW9mIG5hdmlnYXRvci52aWJyYXRlID09PSAnZnVuY3Rpb24nKSB7XG4gICAgICAgIG5hdmlnYXRvci52aWJyYXRlKHBhdHRlcm4pO1xuICAgICAgfVxuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gSWdub3JlIG9uIHVuc3VwcG9ydGVkIGJyb3dzZXJzXG4gICAgfVxuICB9XG5cbiAgLyoqIFN1YnRsZSBjcmlzcCBhY3J5bGljIHN0cmlrZXIgZmxpY2sgKyBib3JpYy1wb3dkZXIgYm9hcmQgZ2xpZGUgKi9cbiAgcHVibGljIHBsYXlGbGljayhwb3dlcjAxOiBudW1iZXIpOiB2b2lkIHtcbiAgICBjb25zdCBwID0gTWF0aC5tYXgoMC4xNiwgTWF0aC5taW4oMSwgcG93ZXIwMSkpO1xuICAgIGlmIChwID4gMC41NSkgdGhpcy52aWJyYXRlKDcpO1xuICAgIGlmICh0aGlzLnNmeE11dGVkIHx8ICF0aGlzLmxvYWRlZEtleXMuaGFzKCdmbGljaycpKSByZXR1cm47XG5cbiAgICB0aGlzLm1nci5wbGF5U2Z4KCdmbGljaycsIHtcbiAgICAgIHZvbHVtZTogMC4xNiArIHAgKiAwLjI4LFxuICAgICAgcmF0ZTogMC45NCArIHAgKiAwLjEyLFxuICAgICAgaml0dGVyOiAwLjAzLFxuICAgICAgbWluR2FwTXM6IDQ1LFxuICAgIH0pO1xuICB9XG5cbiAgLyoqIFNvZnQsIHBsZWFzYW50IGhhcmR3b29kIGNvaW4tY29pbiAmIHN0cmlrZXItY29pbiBjbGFjayB3aXRoIGJyZWFrLXNob3QgYnVyc3QgYXR0ZW51YXRpb24gKi9cbiAgcHVibGljIHBsYXlDb2luSGl0KHNwZWVkOiBudW1iZXIsIGlzU3RyaWtlcjogYm9vbGVhbik6IHZvaWQge1xuICAgIGlmIChzcGVlZCA8IDAuMDgpIHJldHVybjtcbiAgICBjb25zdCBub3dNcyA9IHBlcmZvcm1hbmNlLm5vdygpO1xuXG4gICAgaWYgKGlzU3RyaWtlcikge1xuICAgICAgaWYgKG5vd01zIC0gdGhpcy5sYXN0U3RyaWtlckhpdE1zIDwgMzApIHJldHVybjtcbiAgICAgIHRoaXMubGFzdFN0cmlrZXJIaXRNcyA9IG5vd01zO1xuICAgIH0gZWxzZSB7XG4gICAgICBpZiAobm93TXMgLSB0aGlzLmxhc3RDb2luSGl0TXMgPCA0MCkgcmV0dXJuO1xuICAgICAgdGhpcy5sYXN0Q29pbkhpdE1zID0gbm93TXM7XG4gICAgfVxuXG4gICAgLy8gVHJhY2sgcmFwaWQtZmlyZSBjb2xsaXNpb24gYnVyc3RzIChlLmcuIGJyZWFrIHNob3RzKSBhbmQgc21vb3RobHkgYXR0ZW51YXRlIG92ZXJsYXBwaW5nIGNsYWNrc1xuICAgIHdoaWxlICh0aGlzLnJlY2VudEhpdFRpbWVzLmxlbmd0aCA+IDAgJiYgbm93TXMgLSB0aGlzLnJlY2VudEhpdFRpbWVzWzBdID4gMjAwKSB7XG4gICAgICB0aGlzLnJlY2VudEhpdFRpbWVzLnNoaWZ0KCk7XG4gICAgfVxuICAgIGNvbnN0IGJ1cnN0Q291bnQgPSB0aGlzLnJlY2VudEhpdFRpbWVzLmxlbmd0aDtcbiAgICBpZiAoYnVyc3RDb3VudCA+PSA1ICYmICFpc1N0cmlrZXIpIHJldHVybjsgLy8gQ2FwIHNpbXVsdGFuZW91cyBicmVhayBjbGFja3NcbiAgICB0aGlzLnJlY2VudEhpdFRpbWVzLnB1c2gobm93TXMpO1xuICAgIGNvbnN0IGJ1cnN0QXR0ZW4gPSAxIC8gKDEgKyBidXJzdENvdW50ICogMC40NSk7XG5cbiAgICBjb25zdCBpbnRlbnNpdHkgPSBNYXRoLm1heCgwLjEsIE1hdGgubWluKDEsIHNwZWVkIC8gMS41NSkpO1xuICAgIGlmIChpc1N0cmlrZXIgJiYgaW50ZW5zaXR5ID4gMC42KSB0aGlzLnZpYnJhdGUoOCk7XG4gICAgaWYgKHRoaXMuc2Z4TXV0ZWQpIHJldHVybjtcblxuICAgIGlmIChpc1N0cmlrZXIpIHtcbiAgICAgIGNvbnN0IGtleSA9IHRoaXMuc3RyaWtlcklkeCsrICUgMiA9PT0gMCA/ICdzdHJpa2VyMScgOiAnc3RyaWtlcjInO1xuICAgICAgaWYgKCF0aGlzLmxvYWRlZEtleXMuaGFzKGtleSkpIHJldHVybjtcbiAgICAgIHRoaXMubWdyLnBsYXlTZngoa2V5LCB7XG4gICAgICAgIHZvbHVtZTogKDAuMTQgKyBNYXRoLnBvdyhpbnRlbnNpdHksIDAuOSkgKiAwLjM0KSAqIGJ1cnN0QXR0ZW4sXG4gICAgICAgIHJhdGU6IDAuOTQgKyBpbnRlbnNpdHkgKiAwLjEsXG4gICAgICAgIGppdHRlcjogMC4wNCxcbiAgICAgICAgbWluR2FwTXM6IDMwLFxuICAgICAgfSk7XG4gICAgfSBlbHNlIHtcbiAgICAgIGNvbnN0IGtleXMgPSBbJ2NvaW4xJywgJ2NvaW4yJywgJ2NvaW4zJ10gYXMgY29uc3Q7XG4gICAgICBjb25zdCBrZXkgPSBrZXlzW3RoaXMuY29pbklkeCsrICUga2V5cy5sZW5ndGhdO1xuICAgICAgaWYgKCF0aGlzLmxvYWRlZEtleXMuaGFzKGtleSkpIHJldHVybjtcbiAgICAgIHRoaXMubWdyLnBsYXlTZngoa2V5LCB7XG4gICAgICAgIHZvbHVtZTogKDAuMSArIE1hdGgucG93KGludGVuc2l0eSwgMC45MikgKiAwLjI4KSAqIGJ1cnN0QXR0ZW4sXG4gICAgICAgIHJhdGU6IDAuOTMgKyBpbnRlbnNpdHkgKiAwLjEyLFxuICAgICAgICBqaXR0ZXI6IDAuMDUsXG4gICAgICAgIG1pbkdhcE1zOiA0MCxcbiAgICAgIH0pO1xuICAgIH1cbiAgfVxuXG4gIC8qKiBTb2Z0IGhhcmR3b29kIHNpZGUtcmFpbCBjdXNoaW9uIHRob2NrICovXG4gIHB1YmxpYyBwbGF5Q3VzaGlvbkhpdChzcGVlZDogbnVtYmVyKTogdm9pZCB7XG4gICAgaWYgKHNwZWVkIDwgMC4xKSByZXR1cm47XG4gICAgY29uc3Qgbm93TXMgPSBwZXJmb3JtYW5jZS5ub3coKTtcbiAgICBpZiAobm93TXMgLSB0aGlzLmxhc3RDdXNoaW9uSGl0TXMgPCA0NCkgcmV0dXJuO1xuICAgIHRoaXMubGFzdEN1c2hpb25IaXRNcyA9IG5vd01zO1xuXG4gICAgaWYgKHRoaXMuc2Z4TXV0ZWQgfHwgIXRoaXMubG9hZGVkS2V5cy5oYXMoJ2N1c2hpb24nKSkgcmV0dXJuO1xuICAgIGNvbnN0IGludGVuc2l0eSA9IE1hdGgubWF4KDAuMTIsIE1hdGgubWluKDEsIHNwZWVkIC8gMS40NSkpO1xuXG4gICAgdGhpcy5tZ3IucGxheVNmeCgnY3VzaGlvbicsIHtcbiAgICAgIHZvbHVtZTogMC4xMiArIGludGVuc2l0eSAqIDAuMjgsXG4gICAgICByYXRlOiAwLjk0ICsgaW50ZW5zaXR5ICogMC4xLFxuICAgICAgaml0dGVyOiAwLjA0LFxuICAgICAgbWluR2FwTXM6IDQ0LFxuICAgIH0pO1xuICB9XG5cbiAgLyoqIENsZWFuIHdvb2RlbiByaW0gdGljayArIG1lc2ggcG9ja2V0IGRyb3AgKi9cbiAgcHVibGljIHBsYXlQb2NrZXQoa2luZDogJ3doaXRlJyB8ICdibGFjaycgfCAncXVlZW4nIHwgJ3N0cmlrZXInKTogdm9pZCB7XG4gICAgaWYgKGtpbmQgPT09ICdxdWVlbicpIHRoaXMudmlicmF0ZShbMTIsIDIwLCAxNF0pO1xuICAgIGVsc2UgaWYgKGtpbmQgPT09ICdzdHJpa2VyJykgdGhpcy52aWJyYXRlKFsxNiwgMTgsIDE2XSk7XG4gICAgZWxzZSB0aGlzLnZpYnJhdGUoOCk7XG5cbiAgICBpZiAodGhpcy5zZnhNdXRlZCkgcmV0dXJuO1xuXG4gICAgaWYgKGtpbmQgPT09ICdzdHJpa2VyJykge1xuICAgICAgaWYgKHRoaXMubG9hZGVkS2V5cy5oYXMoJ2ZvdWwnKSkge1xuICAgICAgICB0aGlzLm1nci5wbGF5U2Z4KCdmb3VsJywgeyB2b2x1bWU6IDAuNDgsIHJhdGU6IDEuMCwgbWluR2FwTXM6IDUwIH0pO1xuICAgICAgfVxuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmIChraW5kID09PSAncXVlZW4nKSB7XG4gICAgICBpZiAodGhpcy5sb2FkZWRLZXlzLmhhcygncG9ja2V0UXVlZW4nKSkge1xuICAgICAgICB0aGlzLm1nci5wbGF5U2Z4KCdwb2NrZXRRdWVlbicsIHsgdm9sdW1lOiAwLjU4LCByYXRlOiAxLjAsIG1pbkdhcE1zOiA1MCB9KTtcbiAgICAgIH1cbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBpZiAodGhpcy5sb2FkZWRLZXlzLmhhcygncG9ja2V0JykpIHtcbiAgICAgIHRoaXMubWdyLnBsYXlTZngoJ3BvY2tldCcsIHtcbiAgICAgICAgdm9sdW1lOiAwLjUyLFxuICAgICAgICByYXRlOiAwLjk3ICsgTWF0aC5yYW5kb20oKSAqIDAuMDYsXG4gICAgICAgIG1pbkdhcE1zOiAzNSxcbiAgICAgIH0pO1xuICAgIH1cbiAgfVxuXG4gIC8qKiBTdWJ0bGUgd2FybSB3b29kZW4gY2xpY2sgZm9yIHR1cm4gc3dpdGNoICovXG4gIHB1YmxpYyBwbGF5VHVyblN3aXRjaCgpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5zZnhNdXRlZCB8fCAhdGhpcy5sb2FkZWRLZXlzLmhhcygnY2xpY2snKSkgcmV0dXJuO1xuICAgIHRoaXMubWdyLnBsYXlTZngoJ2NsaWNrJywgeyB2b2x1bWU6IDAuMzQsIHJhdGU6IDEuMTUsIG1pbkdhcE1zOiA2MCB9KTtcbiAgfVxuXG4gIC8qKiBTb2Z0IHBvcCBmb3IgaW5jb21pbmcvb3V0Z29pbmcgcXVpY2sgY2hhdCAqL1xuICBwdWJsaWMgcGxheUNoYXRQb3AoKTogdm9pZCB7XG4gICAgaWYgKHRoaXMuc2Z4TXV0ZWQgfHwgIXRoaXMubG9hZGVkS2V5cy5oYXMoJ2NsaWNrJykpIHJldHVybjtcbiAgICB0aGlzLm1nci5wbGF5U2Z4KCdjbGljaycsIHsgdm9sdW1lOiAwLjQsIHJhdGU6IDEuMzIsIG1pbkdhcE1zOiA1MCB9KTtcbiAgfVxuXG4gIC8qKiBDZWxlYnJhdG9yeSB3YXJtIGtvdG8tYmVsbCBjaG9yZCBvbiB2aWN0b3J5IG9yIHNob3AgcHVyY2hhc2UgKi9cbiAgcHVibGljIHBsYXlWaWN0b3J5KCk6IHZvaWQge1xuICAgIHRoaXMudmlicmF0ZShbMTQsIDI0LCAxNCwgMjQsIDMwXSk7XG4gICAgaWYgKHRoaXMuc2Z4TXV0ZWQpIHJldHVybjtcbiAgICBjb25zdCBjdHggPSB0aGlzLm1nci5jb250ZXh0O1xuICAgIGNvbnN0IG91dCA9IHRoaXMubWdyLnNmeEdhaW47XG4gICAgaWYgKCFjdHggfHwgIW91dCB8fCBjdHguc3RhdGUgIT09ICdydW5uaW5nJykgcmV0dXJuO1xuXG4gICAgY29uc3Qgbm93ID0gY3R4LmN1cnJlbnRUaW1lO1xuICAgIGNvbnN0IG5vdGVzID0gWzUyMy4yNSwgNjU5LjI1LCA3ODMuOTksIDEwNDYuNSwgMTMxOC41XTtcbiAgICBub3Rlcy5mb3JFYWNoKChmcmVxLCBpKSA9PiB7XG4gICAgICBjb25zdCB0ID0gbm93ICsgaSAqIDAuMDc1O1xuICAgICAgY29uc3Qgb3NjID0gY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICAgIG9zYy50eXBlID0gJ3RyaWFuZ2xlJztcbiAgICAgIG9zYy5mcmVxdWVuY3kuc2V0VmFsdWVBdFRpbWUoZnJlcSwgdCk7XG5cbiAgICAgIGNvbnN0IGcgPSBjdHguY3JlYXRlR2FpbigpO1xuICAgICAgZy5nYWluLnNldFZhbHVlQXRUaW1lKDAuMDAwMSwgdCk7XG4gICAgICBnLmdhaW4ubGluZWFyUmFtcFRvVmFsdWVBdFRpbWUoMC4xNCwgdCArIDAuMDA2KTtcbiAgICAgIGcuZ2Fpbi5leHBvbmVudGlhbFJhbXBUb1ZhbHVlQXRUaW1lKDAuMDAwMSwgdCArIDAuNTIpO1xuXG4gICAgICBvc2MuY29ubmVjdChnKS5jb25uZWN0KG91dCk7XG4gICAgICBvc2Muc3RhcnQodCk7XG4gICAgICBvc2Muc3RvcCh0ICsgMC41NCk7XG4gICAgfSk7XG4gIH1cblxuICAvKiogU29mdCB0YWN0aWxlIHdvb2RlbiBiZWFkIFVJIGNsaWNrICovXG4gIHB1YmxpYyBwbGF5Q2xpY2soKTogdm9pZCB7XG4gICAgaWYgKHRoaXMuc2Z4TXV0ZWQgfHwgIXRoaXMubG9hZGVkS2V5cy5oYXMoJ2NsaWNrJykpIHJldHVybjtcbiAgICB0aGlzLm1nci5wbGF5U2Z4KCdjbGljaycsIHsgdm9sdW1lOiAwLjM4LCByYXRlOiAxLjAsIGppdHRlcjogMC4wNCwgbWluR2FwTXM6IDMwIH0pO1xuICB9XG59XG4iLCAiaW1wb3J0IHsgQ29pblNldElkLCBTdHJpa2VyU2tpbiB9IGZyb20gJy4vdHlwZXMnO1xuXG5leHBvcnQgdHlwZSBSYXJpdHkgPSAnQ2xhc3NpYycgfCAnUmFyZScgfCAnRXBpYycgfCAnTGVnZW5kYXJ5JztcblxuZXhwb3J0IGludGVyZmFjZSBTdHJpa2VyRGVmaW5pdGlvbiB7XG4gIGlkOiBTdHJpa2VyU2tpbjtcbiAgbmFtZTogc3RyaW5nO1xuICB0aGVtZTogc3RyaW5nO1xuICByYXJpdHk6IFJhcml0eTtcbiAgY3VycmVuY3k6ICdjb2lucycgfCAnZ2Vtcyc7XG4gIHByaWNlOiBudW1iZXI7XG4gIC8qKiBHYW1lcGxheSBmbGFpciBzdGF0cyAoMS4uNSkgKi9cbiAgc3RhdHM6IHtcbiAgICBwb3dlcjogbnVtYmVyO1xuICAgIGFpbTogbnVtYmVyO1xuICAgIHNwaW46IG51bWJlcjtcbiAgfTtcbiAgLyoqIFN1YnRsZSwgZmFpciBnYW1lcGxheSBtdWx0aXBsaWVycyAqL1xuICBwb3dlck11bHQ6IG51bWJlcjsgLy8gMS4wMCAuLiAxLjA2XG4gIGFpbU11bHQ6IG51bWJlcjsgLy8gMS4wMCAuLiAxLjEyXG4gIHNwaW5NdWx0OiBudW1iZXI7IC8vIDEuMDAgLi4gMS4yNVxuICBwZXJrTGFiZWw6IHN0cmluZztcbiAgbW90aWY6ICdzYWt1cmEnIHwgJ2NyeXN0YWwnIHwgJ2xvdHVzJyB8ICdjcm93bicgfCAnY3liZXInIHwgJ2NyZXNjZW50JyB8ICdwaG9lbml4JztcbiAgcGFsZXR0ZToge1xuICAgIGMwOiBzdHJpbmc7XG4gICAgYzE6IHN0cmluZztcbiAgICBjMjogc3RyaW5nO1xuICAgIHJpbTogc3RyaW5nO1xuICAgIGFjY2VudDogc3RyaW5nO1xuICAgIGRvdDogc3RyaW5nO1xuICAgIGdsb3c6IHN0cmluZztcbiAgICB0cmFpbDogc3RyaW5nW107XG4gIH07XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgQ29pblNldERlZmluaXRpb24ge1xuICBpZDogQ29pblNldElkO1xuICBuYW1lOiBzdHJpbmc7XG4gIHRoZW1lOiBzdHJpbmc7XG4gIHJhcml0eTogUmFyaXR5O1xuICBjdXJyZW5jeTogJ2NvaW5zJyB8ICdnZW1zJztcbiAgcHJpY2U6IG51bWJlcjtcbiAgbW90aWY6ICdzYWt1cmEnIHwgJ3JveWFsJyB8ICdqYWRlJyB8ICduZW9uJyB8ICdxdWFydHonIHwgJ2NlbGVzdGlhbCc7XG4gIGxpZ2h0OiB7XG4gICAgYzA6IHN0cmluZztcbiAgICBjMTogc3RyaW5nO1xuICAgIGMyOiBzdHJpbmc7XG4gICAgYzM6IHN0cmluZztcbiAgICByaW06IHN0cmluZztcbiAgICBkZXRhaWw6IHN0cmluZztcbiAgICBhY2NlbnQ6IHN0cmluZztcbiAgICBzcGVjdWxhcjogc3RyaW5nO1xuICB9O1xuICBkYXJrOiB7XG4gICAgYzA6IHN0cmluZztcbiAgICBjMTogc3RyaW5nO1xuICAgIGMyOiBzdHJpbmc7XG4gICAgYzM6IHN0cmluZztcbiAgICByaW06IHN0cmluZztcbiAgICByaW5nRGFyazogc3RyaW5nO1xuICAgIHJpbmdMaWdodDogc3RyaW5nO1xuICAgIHNwZWN1bGFyOiBzdHJpbmc7XG4gIH07XG4gIHF1ZWVuOiB7XG4gICAgYzA6IHN0cmluZztcbiAgICBjMTogc3RyaW5nO1xuICAgIGMyOiBzdHJpbmc7XG4gICAgYzM6IHN0cmluZztcbiAgICByaW06IHN0cmluZztcbiAgICByaW5nOiBzdHJpbmc7XG4gICAgZW1ibGVtVG9wOiBzdHJpbmc7XG4gICAgZW1ibGVtTWlkOiBzdHJpbmc7XG4gICAgZW1ibGVtQm90OiBzdHJpbmc7XG4gICAgZW1ibGVtU3Ryb2tlOiBzdHJpbmc7XG4gIH07XG59XG5cbmV4cG9ydCBjb25zdCBTVFJJS0VSX0NBVEFMT0c6IFN0cmlrZXJEZWZpbml0aW9uW10gPSBbXG4gIHtcbiAgICBpZDogJ3Nha3VyYS1wZWFybCcsXG4gICAgbmFtZTogJ1Nha3VyYSBQZWFybCcsXG4gICAgdGhlbWU6ICdCbG9zc29tIEl2b3J5ICYgUm9zZSBHb2xkJyxcbiAgICByYXJpdHk6ICdDbGFzc2ljJyxcbiAgICBjdXJyZW5jeTogJ2NvaW5zJyxcbiAgICBwcmljZTogMCxcbiAgICBzdGF0czogeyBwb3dlcjogMywgYWltOiAzLCBzcGluOiAzIH0sXG4gICAgcG93ZXJNdWx0OiAxLjAsXG4gICAgYWltTXVsdDogMS4wLFxuICAgIHNwaW5NdWx0OiAxLjAsXG4gICAgcGVya0xhYmVsOiAnQmFsYW5jZWQgQ2xhc3NpYyBcdTIwMjIgU2FrdXJhIFBldGFsIFRyYWlsJyxcbiAgICBtb3RpZjogJ3Nha3VyYScsXG4gICAgcGFsZXR0ZToge1xuICAgICAgYzA6ICcjZmZmNmY4JyxcbiAgICAgIGMxOiAnI2ZmZDBkZCcsXG4gICAgICBjMjogJyNlOTllYjQnLFxuICAgICAgcmltOiAnI2Q5OWE2YycsXG4gICAgICBhY2NlbnQ6ICcjZjdkNThiJyxcbiAgICAgIGRvdDogJyNmZmZmZmYnLFxuICAgICAgZ2xvdzogJ3JnYmEoMjU1LCAxOTYsIDIxNCwgMC41OCknLFxuICAgICAgdHJhaWw6IFsnI2ZmZDFkYycsICcjZmZmNmY4JywgJyNmN2Q1OGInXSxcbiAgICB9LFxuICB9LFxuICB7XG4gICAgaWQ6ICdyb3NlLXF1YXJ0eicsXG4gICAgbmFtZTogJ1Jvc2UgUXVhcnR6JyxcbiAgICB0aGVtZTogJ0NyeXN0YWxsaW5lIEJsdXNoICYgQ29wcGVyJyxcbiAgICByYXJpdHk6ICdSYXJlJyxcbiAgICBjdXJyZW5jeTogJ2NvaW5zJyxcbiAgICBwcmljZTogMjUwMCxcbiAgICBzdGF0czogeyBwb3dlcjogMywgYWltOiA0LCBzcGluOiAzIH0sXG4gICAgcG93ZXJNdWx0OiAxLjAxLFxuICAgIGFpbU11bHQ6IDEuMDYsXG4gICAgc3Bpbk11bHQ6IDEuMDUsXG4gICAgcGVya0xhYmVsOiAnKzYlIEFpbSBHdWlkZSBcdTIwMjIgUm9zZSBDcnlzdGFsIFNoaW1tZXInLFxuICAgIG1vdGlmOiAnY3J5c3RhbCcsXG4gICAgcGFsZXR0ZToge1xuICAgICAgYzA6ICcjZmZmMmY3JyxcbiAgICAgIGMxOiAnI2Y4YjRjZicsXG4gICAgICBjMjogJyNkOTZjOWEnLFxuICAgICAgcmltOiAnI2I2NWI3ZCcsXG4gICAgICBhY2NlbnQ6ICcjZmZlM2VlJyxcbiAgICAgIGRvdDogJyNmZmY3ZmEnLFxuICAgICAgZ2xvdzogJ3JnYmEoMjQ0LCAxMzQsIDE3OCwgMC42KScsXG4gICAgICB0cmFpbDogWycjZmZiNmQ1JywgJyNmZmUzZWUnLCAnI2U4N2NhOCddLFxuICAgIH0sXG4gIH0sXG4gIHtcbiAgICBpZDogJ2phZGUtZHJhZ29uJyxcbiAgICBuYW1lOiAnSmFkZSBMb3R1cycsXG4gICAgdGhlbWU6ICdJbXBlcmlhbCBFbWVyYWxkICYgR29sZCcsXG4gICAgcmFyaXR5OiAnUmFyZScsXG4gICAgY3VycmVuY3k6ICdjb2lucycsXG4gICAgcHJpY2U6IDYwMDAsXG4gICAgc3RhdHM6IHsgcG93ZXI6IDQsIGFpbTogMywgc3BpbjogNCB9LFxuICAgIHBvd2VyTXVsdDogMS4wMyxcbiAgICBhaW1NdWx0OiAxLjAzLFxuICAgIHNwaW5NdWx0OiAxLjEyLFxuICAgIHBlcmtMYWJlbDogJyszJSBQb3dlciBcdTIwMjIgRW1lcmFsZCBNaXN0IFRyYWlsJyxcbiAgICBtb3RpZjogJ2xvdHVzJyxcbiAgICBwYWxldHRlOiB7XG4gICAgICBjMDogJyNlOGZmZjUnLFxuICAgICAgYzE6ICcjN2RkOGIyJyxcbiAgICAgIGMyOiAnIzJkOGI2YScsXG4gICAgICByaW06ICcjZDRhODRlJyxcbiAgICAgIGFjY2VudDogJyNmN2RmOTQnLFxuICAgICAgZG90OiAnI2U2ZmZmNCcsXG4gICAgICBnbG93OiAncmdiYSgxMDIsIDIxNiwgMTY4LCAwLjU4KScsXG4gICAgICB0cmFpbDogWycjN2VlOGJlJywgJyNkOGZmZWYnLCAnI2Y1ZDQ3YSddLFxuICAgIH0sXG4gIH0sXG4gIHtcbiAgICBpZDogJ3JveWFsLWdvbGQnLFxuICAgIG5hbWU6ICdSb3lhbCBHb2xkJyxcbiAgICB0aGVtZTogJzI0SyBTb3ZlcmVpZ24gTWVkYWxsaW9uJyxcbiAgICByYXJpdHk6ICdFcGljJyxcbiAgICBjdXJyZW5jeTogJ2NvaW5zJyxcbiAgICBwcmljZTogMTIwMDAsXG4gICAgc3RhdHM6IHsgcG93ZXI6IDUsIGFpbTogMywgc3BpbjogMyB9LFxuICAgIHBvd2VyTXVsdDogMS4wNSxcbiAgICBhaW1NdWx0OiAxLjA0LFxuICAgIHNwaW5NdWx0OiAxLjA4LFxuICAgIHBlcmtMYWJlbDogJys1JSBCcmVhayBQb3dlciBcdTIwMjIgR29sZGVuIFN0YXJkdXN0JyxcbiAgICBtb3RpZjogJ2Nyb3duJyxcbiAgICBwYWxldHRlOiB7XG4gICAgICBjMDogJyNmZmZiZTYnLFxuICAgICAgYzE6ICcjZmZkOTc4JyxcbiAgICAgIGMyOiAnI2Q4OTYyOCcsXG4gICAgICByaW06ICcjOWM2MjEyJyxcbiAgICAgIGFjY2VudDogJyNmZmYyYjInLFxuICAgICAgZG90OiAnI2U2Mzk1NicsXG4gICAgICBnbG93OiAncmdiYSgyNTUsIDIxMCwgOTYsIDAuNjUpJyxcbiAgICAgIHRyYWlsOiBbJyNmZmUzODgnLCAnI2ZmZjhkNCcsICcjZjJhOTNiJ10sXG4gICAgfSxcbiAgfSxcbiAge1xuICAgIGlkOiAnbWlkbmlnaHQtbmVvbicsXG4gICAgbmFtZTogJ01pZG5pZ2h0IE5lb24nLFxuICAgIHRoZW1lOiAnQ3liZXIgT2JzaWRpYW4gJiBDeWFuIFB1bHNlJyxcbiAgICByYXJpdHk6ICdFcGljJyxcbiAgICBjdXJyZW5jeTogJ2NvaW5zJyxcbiAgICBwcmljZTogMTgwMDAsXG4gICAgc3RhdHM6IHsgcG93ZXI6IDQsIGFpbTogNSwgc3BpbjogNSB9LFxuICAgIHBvd2VyTXVsdDogMS4wNCxcbiAgICBhaW1NdWx0OiAxLjEsXG4gICAgc3Bpbk11bHQ6IDEuMixcbiAgICBwZXJrTGFiZWw6ICcrMTAlIEFpbSBHdWlkZSBcdTIwMjIgTmVvbiBQbGFzbWEgVHJhaWwnLFxuICAgIG1vdGlmOiAnY3liZXInLFxuICAgIHBhbGV0dGU6IHtcbiAgICAgIGMwOiAnIzM1NDA2YicsXG4gICAgICBjMTogJyMxZDIyNDAnLFxuICAgICAgYzI6ICcjMGYxMjI0JyxcbiAgICAgIHJpbTogJyM0OGYwZmYnLFxuICAgICAgYWNjZW50OiAnI2ZmNTJiOCcsXG4gICAgICBkb3Q6ICcjNzJmNmZmJyxcbiAgICAgIGdsb3c6ICdyZ2JhKDcyLCAyNDAsIDI1NSwgMC42MiknLFxuICAgICAgdHJhaWw6IFsnIzQ4ZjBmZicsICcjZmY1MmI4JywgJyNiODk0ZmYnXSxcbiAgICB9LFxuICB9LFxuICB7XG4gICAgaWQ6ICdjZWxlc3RpYWwtcGVhcmwnLFxuICAgIG5hbWU6ICdDZWxlc3RpYWwgUGVhcmwnLFxuICAgIHRoZW1lOiAnVHdpbGlnaHQgTW9vbnN0b25lICYgU3RhcnMnLFxuICAgIHJhcml0eTogJ0xlZ2VuZGFyeScsXG4gICAgY3VycmVuY3k6ICdnZW1zJyxcbiAgICBwcmljZTogMjIwLFxuICAgIHN0YXRzOiB7IHBvd2VyOiA0LCBhaW06IDUsIHNwaW46IDQgfSxcbiAgICBwb3dlck11bHQ6IDEuMDQsXG4gICAgYWltTXVsdDogMS4xMixcbiAgICBzcGluTXVsdDogMS4xOCxcbiAgICBwZXJrTGFiZWw6ICcrMTIlIEFpbSBHdWlkZSBcdTIwMjIgU3RhcmxpZ2h0IEF1cmEnLFxuICAgIG1vdGlmOiAnY3Jlc2NlbnQnLFxuICAgIHBhbGV0dGU6IHtcbiAgICAgIGMwOiAnI2Y1ZjJmZicsXG4gICAgICBjMTogJyNiOGE2ZjgnLFxuICAgICAgYzI6ICcjNjM0ZWI4JyxcbiAgICAgIHJpbTogJyNmMmNiNzInLFxuICAgICAgYWNjZW50OiAnI2ZmZWFhOCcsXG4gICAgICBkb3Q6ICcjZmZmZmZmJyxcbiAgICAgIGdsb3c6ICdyZ2JhKDE3OCwgMTUyLCAyNTUsIDAuNjUpJyxcbiAgICAgIHRyYWlsOiBbJyNkNmM2ZmYnLCAnI2ZmZWFhOCcsICcjOGVlNmZmJ10sXG4gICAgfSxcbiAgfSxcbiAge1xuICAgIGlkOiAncGhvZW5peC1lbWJlcicsXG4gICAgbmFtZTogJ1Bob2VuaXggRW1iZXInLFxuICAgIHRoZW1lOiAnU29sYXIgQ3JpbXNvbiAmIE1vbHRlbiBHb2xkJyxcbiAgICByYXJpdHk6ICdMZWdlbmRhcnknLFxuICAgIGN1cnJlbmN5OiAnZ2VtcycsXG4gICAgcHJpY2U6IDM2MCxcbiAgICBzdGF0czogeyBwb3dlcjogNSwgYWltOiA0LCBzcGluOiA1IH0sXG4gICAgcG93ZXJNdWx0OiAxLjA2LFxuICAgIGFpbU11bHQ6IDEuMDgsXG4gICAgc3Bpbk11bHQ6IDEuMjUsXG4gICAgcGVya0xhYmVsOiAnKzYlIFBvd2VyIFx1MjAyMiBCbGF6aW5nIEVtYmVyIFRyYWlsJyxcbiAgICBtb3RpZjogJ3Bob2VuaXgnLFxuICAgIHBhbGV0dGU6IHtcbiAgICAgIGMwOiAnI2ZmZjBkNicsXG4gICAgICBjMTogJyNmZjhhNWMnLFxuICAgICAgYzI6ICcjYzgyNDNiJyxcbiAgICAgIHJpbTogJyNmZmNhNTcnLFxuICAgICAgYWNjZW50OiAnI2ZmZTg5NCcsXG4gICAgICBkb3Q6ICcjZmZmNmQ0JyxcbiAgICAgIGdsb3c6ICdyZ2JhKDI1NSwgMTE4LCA3MiwgMC42OCknLFxuICAgICAgdHJhaWw6IFsnI2ZmNmI0YScsICcjZmZkMjYyJywgJyNmZjNiNWMnXSxcbiAgICB9LFxuICB9LFxuXTtcblxuZXhwb3J0IGNvbnN0IENPSU5fU0VUX0NBVEFMT0c6IENvaW5TZXREZWZpbml0aW9uW10gPSBbXG4gIHtcbiAgICBpZDogJ3Nha3VyYS1ibG9zc29tJyxcbiAgICBuYW1lOiAnU2FrdXJhIEJsb3Nzb20nLFxuICAgIHRoZW1lOiAnQ3JlYW0gSXZvcnkgJiBXYXJtIENvY29hJyxcbiAgICByYXJpdHk6ICdDbGFzc2ljJyxcbiAgICBjdXJyZW5jeTogJ2NvaW5zJyxcbiAgICBwcmljZTogMCxcbiAgICBtb3RpZjogJ3Nha3VyYScsXG4gICAgbGlnaHQ6IHtcbiAgICAgIGMwOiAnI2ZmZmVmOScsXG4gICAgICBjMTogJyNmYWYwZGMnLFxuICAgICAgYzI6ICcjZTZkMGFjJyxcbiAgICAgIGMzOiAnI2M5YWI3ZScsXG4gICAgICByaW06ICcjYmE5ODZjJyxcbiAgICAgIGRldGFpbDogJ3JnYmEoMTgwLCAxNDQsIDk4LCAwLjUpJyxcbiAgICAgIGFjY2VudDogJ3JnYmEoMjQ0LCAyMjQsIDE5MiwgMC43MiknLFxuICAgICAgc3BlY3VsYXI6ICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDAuNTUpJyxcbiAgICB9LFxuICAgIGRhcms6IHtcbiAgICAgIGMwOiAnIzdkNTY0OCcsXG4gICAgICBjMTogJyM1MjM0MjknLFxuICAgICAgYzI6ICcjMzUxZjE3JyxcbiAgICAgIGMzOiAnIzIwMTEwYycsXG4gICAgICByaW06ICcjOGI2MzU0JyxcbiAgICAgIHJpbmdEYXJrOiAncmdiYSgyNCwgMTAsIDYsIDAuNzUpJyxcbiAgICAgIHJpbmdMaWdodDogJ3JnYmEoMjM1LCAxOTgsIDE3OCwgMC4yNiknLFxuICAgICAgc3BlY3VsYXI6ICdyZ2JhKDI1NSwgMjM2LCAyMjQsIDAuMjUpJyxcbiAgICB9LFxuICAgIHF1ZWVuOiB7XG4gICAgICBjMDogJyNmZjczOGUnLFxuICAgICAgYzE6ICcjZTIzMDU1JyxcbiAgICAgIGMyOiAnI2E2MTYzNicsXG4gICAgICBjMzogJyM2ZTBiMjInLFxuICAgICAgcmltOiAnI2Y1ZDI4NCcsXG4gICAgICByaW5nOiAncmdiYSgyNTUsIDIzMiwgMTcyLCAwLjcyKScsXG4gICAgICBlbWJsZW1Ub3A6ICcjZmZmN2NmJyxcbiAgICAgIGVtYmxlbU1pZDogJyNmZmQ3NmInLFxuICAgICAgZW1ibGVtQm90OiAnI2Q4OWEyYycsXG4gICAgICBlbWJsZW1TdHJva2U6ICcjOTk1ZjEwJyxcbiAgICB9LFxuICB9LFxuICB7XG4gICAgaWQ6ICdyb3lhbC1nb2xkJyxcbiAgICBuYW1lOiAnUm95YWwgR29sZCcsXG4gICAgdGhlbWU6ICdDaGFtcGFnbmUgR29sZCAmIEltcGVyaWFsIE9ueXgnLFxuICAgIHJhcml0eTogJ1JhcmUnLFxuICAgIGN1cnJlbmN5OiAnY29pbnMnLFxuICAgIHByaWNlOiA0MDAwLFxuICAgIG1vdGlmOiAncm95YWwnLFxuICAgIGxpZ2h0OiB7XG4gICAgICBjMDogJyNmZmZkZjAnLFxuICAgICAgYzE6ICcjZmZlNjllJyxcbiAgICAgIGMyOiAnI2UyYjE0YScsXG4gICAgICBjMzogJyNiNTdlMWUnLFxuICAgICAgcmltOiAnIzljNjgxNCcsXG4gICAgICBkZXRhaWw6ICdyZ2JhKDE1NiwgMTA0LCAyMCwgMC41NSknLFxuICAgICAgYWNjZW50OiAnI2ZmZjVjYycsXG4gICAgICBzcGVjdWxhcjogJ3JnYmEoMjU1LCAyNTUsIDI0MCwgMC42NSknLFxuICAgIH0sXG4gICAgZGFyazoge1xuICAgICAgYzA6ICcjNDk0NTUyJyxcbiAgICAgIGMxOiAnIzI4MjUzMCcsXG4gICAgICBjMjogJyMxNTEzMWInLFxuICAgICAgYzM6ICcjMDkwODBjJyxcbiAgICAgIHJpbTogJyNlNWJjNjQnLFxuICAgICAgcmluZ0Rhcms6ICdyZ2JhKDgsIDYsIDEyLCAwLjg1KScsXG4gICAgICByaW5nTGlnaHQ6ICdyZ2JhKDI0NSwgMjA4LCAxMjIsIDAuNDUpJyxcbiAgICAgIHNwZWN1bGFyOiAncmdiYSgyNTUsIDI0MiwgMjA0LCAwLjMpJyxcbiAgICB9LFxuICAgIHF1ZWVuOiB7XG4gICAgICBjMDogJyNmZjVlNmUnLFxuICAgICAgYzE6ICcjYzkxODM0JyxcbiAgICAgIGMyOiAnIzg1MDkxZCcsXG4gICAgICBjMzogJyM0ZjA0MTAnLFxuICAgICAgcmltOiAnI2ZmZTI4YScsXG4gICAgICByaW5nOiAncmdiYSgyNTUsIDIyNiwgMTM4LCAwLjg1KScsXG4gICAgICBlbWJsZW1Ub3A6ICcjZmZmZmZmJyxcbiAgICAgIGVtYmxlbU1pZDogJyNmZmUwNzgnLFxuICAgICAgZW1ibGVtQm90OiAnI2QxOGUxZicsXG4gICAgICBlbWJsZW1TdHJva2U6ICcjNzg0NjA4JyxcbiAgICB9LFxuICB9LFxuICB7XG4gICAgaWQ6ICdqYWRlLWl2b3J5JyxcbiAgICBuYW1lOiAnSmFkZSAmIEl2b3J5JyxcbiAgICB0aGVtZTogJ1BvcmNlbGFpbiBXaGl0ZSAmIEltcGVyaWFsIEphZGUnLFxuICAgIHJhcml0eTogJ1JhcmUnLFxuICAgIGN1cnJlbmN5OiAnY29pbnMnLFxuICAgIHByaWNlOiA4NTAwLFxuICAgIG1vdGlmOiAnamFkZScsXG4gICAgbGlnaHQ6IHtcbiAgICAgIGMwOiAnI2ZmZmZmZicsXG4gICAgICBjMTogJyNmMGY3ZjInLFxuICAgICAgYzI6ICcjY2ZlM2Q1JyxcbiAgICAgIGMzOiAnIzlhYmNhNicsXG4gICAgICByaW06ICcjNmU5YTgwJyxcbiAgICAgIGRldGFpbDogJ3JnYmEoNzIsIDEzNiwgMTAyLCAwLjUpJyxcbiAgICAgIGFjY2VudDogJ3JnYmEoMTgyLCAyMzQsIDIwNCwgMC43MiknLFxuICAgICAgc3BlY3VsYXI6ICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDAuNjUpJyxcbiAgICB9LFxuICAgIGRhcms6IHtcbiAgICAgIGMwOiAnIzNjOTY3NCcsXG4gICAgICBjMTogJyMxZjZhNTAnLFxuICAgICAgYzI6ICcjMTI0NjM1JyxcbiAgICAgIGMzOiAnIzA5MjkxZScsXG4gICAgICByaW06ICcjZDliNTY4JyxcbiAgICAgIHJpbmdEYXJrOiAncmdiYSg2LCAzMiwgMjIsIDAuOCknLFxuICAgICAgcmluZ0xpZ2h0OiAncmdiYSgxNzYsIDI0MiwgMjEyLCAwLjQyKScsXG4gICAgICBzcGVjdWxhcjogJ3JnYmEoMjE4LCAyNTUsIDIzOCwgMC4zNCknLFxuICAgIH0sXG4gICAgcXVlZW46IHtcbiAgICAgIGMwOiAnI2ZmN2I1YycsXG4gICAgICBjMTogJyNkZjNjMjgnLFxuICAgICAgYzI6ICcjYTAxZTEyJyxcbiAgICAgIGMzOiAnIzYzMGUwOCcsXG4gICAgICByaW06ICcjZjVkNDdhJyxcbiAgICAgIHJpbmc6ICdyZ2JhKDI1NSwgMjI4LCAxNTIsIDAuOCknLFxuICAgICAgZW1ibGVtVG9wOiAnI2ZmZjhkNCcsXG4gICAgICBlbWJsZW1NaWQ6ICcjZmZkODcyJyxcbiAgICAgIGVtYmxlbUJvdDogJyNjYzhhMjQnLFxuICAgICAgZW1ibGVtU3Ryb2tlOiAnIzgwNGMwYycsXG4gICAgfSxcbiAgfSxcbiAge1xuICAgIGlkOiAnbWlkbmlnaHQtbmVvbicsXG4gICAgbmFtZTogJ01pZG5pZ2h0IE5lb24nLFxuICAgIHRoZW1lOiAnRWxlY3RyaWMgQ3lhbiAmIFN5bnRoIE1hZ2VudGEnLFxuICAgIHJhcml0eTogJ0VwaWMnLFxuICAgIGN1cnJlbmN5OiAnY29pbnMnLFxuICAgIHByaWNlOiAxNTAwMCxcbiAgICBtb3RpZjogJ25lb24nLFxuICAgIGxpZ2h0OiB7XG4gICAgICBjMDogJyNlOGZmZmYnLFxuICAgICAgYzE6ICcjOGFmNmZmJyxcbiAgICAgIGMyOiAnIzJhYzRlOCcsXG4gICAgICBjMzogJyMxNDdiYTMnLFxuICAgICAgcmltOiAnI2FlZmJmZicsXG4gICAgICBkZXRhaWw6ICdyZ2JhKDE2LCA5OCwgMTM0LCAwLjU1KScsXG4gICAgICBhY2NlbnQ6ICcjZmZmZmZmJyxcbiAgICAgIHNwZWN1bGFyOiAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjcyKScsXG4gICAgfSxcbiAgICBkYXJrOiB7XG4gICAgICBjMDogJyM0OTMwN2EnLFxuICAgICAgYzE6ICcjMjYxNzRhJyxcbiAgICAgIGMyOiAnIzE0MGIyYicsXG4gICAgICBjMzogJyMwOTA1MTcnLFxuICAgICAgcmltOiAnI2ZmNTJiOCcsXG4gICAgICByaW5nRGFyazogJ3JnYmEoMTAsIDQsIDI0LCAwLjg1KScsXG4gICAgICByaW5nTGlnaHQ6ICdyZ2JhKDI1NSwgOTYsIDE5NiwgMC41OCknLFxuICAgICAgc3BlY3VsYXI6ICdyZ2JhKDI1NSwgMTk0LCAyMzUsIDAuMzYpJyxcbiAgICB9LFxuICAgIHF1ZWVuOiB7XG4gICAgICBjMDogJyNmZjkwZjAnLFxuICAgICAgYzE6ICcjZDkyOGMyJyxcbiAgICAgIGMyOiAnIzhhMGY4OCcsXG4gICAgICBjMzogJyM0YTA2NTInLFxuICAgICAgcmltOiAnIzVjZjVmZicsXG4gICAgICByaW5nOiAncmdiYSg5MiwgMjQ1LCAyNTUsIDAuODUpJyxcbiAgICAgIGVtYmxlbVRvcDogJyNmZmZmZmYnLFxuICAgICAgZW1ibGVtTWlkOiAnI2ZmZjA4MicsXG4gICAgICBlbWJsZW1Cb3Q6ICcjZmY5ZjQwJyxcbiAgICAgIGVtYmxlbVN0cm9rZTogJyM3MzI2NzgnLFxuICAgIH0sXG4gIH0sXG4gIHtcbiAgICBpZDogJ3Jvc2UtcXVhcnR6JyxcbiAgICBuYW1lOiAnUm9zZSBRdWFydHonLFxuICAgIHRoZW1lOiAnQmx1c2ggQ3J5c3RhbCAmIERlZXAgQW1ldGh5c3QnLFxuICAgIHJhcml0eTogJ0VwaWMnLFxuICAgIGN1cnJlbmN5OiAnZ2VtcycsXG4gICAgcHJpY2U6IDE4MCxcbiAgICBtb3RpZjogJ3F1YXJ0eicsXG4gICAgbGlnaHQ6IHtcbiAgICAgIGMwOiAnI2ZmZjdmYScsXG4gICAgICBjMTogJyNmZmQ0ZTYnLFxuICAgICAgYzI6ICcjZjA5ZWMwJyxcbiAgICAgIGMzOiAnI2M5NmY5NScsXG4gICAgICByaW06ICcjZTVhNDdlJyxcbiAgICAgIGRldGFpbDogJ3JnYmEoMTg2LCA5MiwgMTMyLCAwLjUpJyxcbiAgICAgIGFjY2VudDogJ3JnYmEoMjU1LCAyMzgsIDI0NiwgMC44NSknLFxuICAgICAgc3BlY3VsYXI6ICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDAuNjgpJyxcbiAgICB9LFxuICAgIGRhcms6IHtcbiAgICAgIGMwOiAnIzdmNGQ4YycsXG4gICAgICBjMTogJyM1MzJiNjMnLFxuICAgICAgYzI6ICcjMzQxODQyJyxcbiAgICAgIGMzOiAnIzFlMGIyOScsXG4gICAgICByaW06ICcjZTViMGQ4JyxcbiAgICAgIHJpbmdEYXJrOiAncmdiYSgyMiwgOCwgMzIsIDAuODIpJyxcbiAgICAgIHJpbmdMaWdodDogJ3JnYmEoMjQwLCAxODYsIDIzMiwgMC40KScsXG4gICAgICBzcGVjdWxhcjogJ3JnYmEoMjU1LCAyMjQsIDI1MCwgMC4zKScsXG4gICAgfSxcbiAgICBxdWVlbjoge1xuICAgICAgYzA6ICcjZmY5NmMyJyxcbiAgICAgIGMxOiAnI2ViMzY4MicsXG4gICAgICBjMjogJyNhZDE0NTYnLFxuICAgICAgYzM6ICcjNmUwODM0JyxcbiAgICAgIHJpbTogJyNmZmU0YTgnLFxuICAgICAgcmluZzogJ3JnYmEoMjU1LCAyMzYsIDE4NiwgMC44NSknLFxuICAgICAgZW1ibGVtVG9wOiAnI2ZmZmZmZicsXG4gICAgICBlbWJsZW1NaWQ6ICcjZmZlMjk0JyxcbiAgICAgIGVtYmxlbUJvdDogJyNlMDllNDInLFxuICAgICAgZW1ibGVtU3Ryb2tlOiAnIzhmNDY2MicsXG4gICAgfSxcbiAgfSxcbiAge1xuICAgIGlkOiAnY2VsZXN0aWFsLXBlYXJsJyxcbiAgICBuYW1lOiAnQ2VsZXN0aWFsIFBlYXJsJyxcbiAgICB0aGVtZTogJ01vb25zdG9uZSBTaWx2ZXIgJiBTdGFycnkgTmF2eScsXG4gICAgcmFyaXR5OiAnTGVnZW5kYXJ5JyxcbiAgICBjdXJyZW5jeTogJ2dlbXMnLFxuICAgIHByaWNlOiAyODAsXG4gICAgbW90aWY6ICdjZWxlc3RpYWwnLFxuICAgIGxpZ2h0OiB7XG4gICAgICBjMDogJyNmZmZmZmYnLFxuICAgICAgYzE6ICcjZTZlY2ZmJyxcbiAgICAgIGMyOiAnI2I2YzZmMCcsXG4gICAgICBjMzogJyM4MDk0Y2MnLFxuICAgICAgcmltOiAnI2VkZDA4MicsXG4gICAgICBkZXRhaWw6ICdyZ2JhKDEwNCwgMTIwLCAxNzgsIDAuNTIpJyxcbiAgICAgIGFjY2VudDogJyNmZmY1Y2YnLFxuICAgICAgc3BlY3VsYXI6ICdyZ2JhKDI1NSwgMjU1LCAyNTUsIDAuNzIpJyxcbiAgICB9LFxuICAgIGRhcms6IHtcbiAgICAgIGMwOiAnIzM1NDg3ZCcsXG4gICAgICBjMTogJyMxZDI5NTInLFxuICAgICAgYzI6ICcjMTAxNzM2JyxcbiAgICAgIGMzOiAnIzA3MGExYycsXG4gICAgICByaW06ICcjZjBjYzc1JyxcbiAgICAgIHJpbmdEYXJrOiAncmdiYSg2LCAxMCwgMjgsIDAuODUpJyxcbiAgICAgIHJpbmdMaWdodDogJ3JnYmEoMjQyLCAyMTAsIDEyOCwgMC41KScsXG4gICAgICBzcGVjdWxhcjogJ3JnYmEoMjE4LCAyMzIsIDI1NSwgMC4zNCknLFxuICAgIH0sXG4gICAgcXVlZW46IHtcbiAgICAgIGMwOiAnI2ZmYjI2YicsXG4gICAgICBjMTogJyNlNjUwMzInLFxuICAgICAgYzI6ICcjOWUxYzI0JyxcbiAgICAgIGMzOiAnIzVlMGIxNicsXG4gICAgICByaW06ICcjZmZmMGE2JyxcbiAgICAgIHJpbmc6ICdyZ2JhKDI1NSwgMjQwLCAxNjYsIDAuODgpJyxcbiAgICAgIGVtYmxlbVRvcDogJyNmZmZmZmYnLFxuICAgICAgZW1ibGVtTWlkOiAnI2ZmZTg4YScsXG4gICAgICBlbWJsZW1Cb3Q6ICcjZjA5YzMyJyxcbiAgICAgIGVtYmxlbVN0cm9rZTogJyM4YzNiMTAnLFxuICAgIH0sXG4gIH0sXG5dO1xuXG5leHBvcnQgZnVuY3Rpb24gZ2V0U3RyaWtlckRlZihpZDogU3RyaWtlclNraW4gfCBzdHJpbmcpOiBTdHJpa2VyRGVmaW5pdGlvbiB7XG4gIHJldHVybiBTVFJJS0VSX0NBVEFMT0cuZmluZCgocykgPT4gcy5pZCA9PT0gaWQpIHx8IFNUUklLRVJfQ0FUQUxPR1swXTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGdldENvaW5TZXREZWYoaWQ6IENvaW5TZXRJZCB8IHN0cmluZyk6IENvaW5TZXREZWZpbml0aW9uIHtcbiAgcmV0dXJuIENPSU5fU0VUX0NBVEFMT0cuZmluZCgoYykgPT4gYy5pZCA9PT0gaWQpIHx8IENPSU5fU0VUX0NBVEFMT0dbMF07XG59XG4iLCAiaW1wb3J0IHsgRnJpZW5kRW50cnksIEZyaWVuZFJlcXVlc3QsIEZyaWVuZFN0YXR1cyB9IGZyb20gJy4vdHlwZXMnO1xuXG5leHBvcnQgY29uc3QgREVGQVVMVF9GUklFTkRTOiBGcmllbmRFbnRyeVtdID0gW1xuICB7XG4gICAgaWQ6ICdmcl9oYW5hJyxcbiAgICBuYW1lOiAnSEFOQV9TQUtVUkEnLFxuICAgIGF2YXRhcjogJ2Fzc2V0cy9hdmF0YXJfZ2lybC5wbmcnLFxuICAgIGxldmVsOiAzOCxcbiAgICB0cm9waGllczogMTkyMCxcbiAgICBzdGF0dXM6ICdvbmxpbmUnLFxuICAgIHN0YXR1c0RldGFpbDogJ0luIExvYmJ5JyxcbiAgfSxcbiAge1xuICAgIGlkOiAnZnJfaGFydScsXG4gICAgbmFtZTogJ0hBUlVfUFJPJyxcbiAgICBhdmF0YXI6ICdhc3NldHMvYXZhdGFyX2JveS5wbmcnLFxuICAgIGxldmVsOiAzMSxcbiAgICB0cm9waGllczogMTU0MCxcbiAgICBzdGF0dXM6ICdvbmxpbmUnLFxuICAgIHN0YXR1c0RldGFpbDogJ1JlYWR5IHRvIFBsYXknLFxuICB9LFxuICB7XG4gICAgaWQ6ICdmcl9tb21vJyxcbiAgICBuYW1lOiAnTU9NT19EVU8nLFxuICAgIGF2YXRhcjogJ2Fzc2V0cy9hdmF0YXJfZ2lybC5wbmcnLFxuICAgIGxldmVsOiAyNyxcbiAgICB0cm9waGllczogMTQxMCxcbiAgICBzdGF0dXM6ICdpbi1tYXRjaCcsXG4gICAgc3RhdHVzRGV0YWlsOiAnQ2xhc3NpYyAxdjEnLFxuICB9LFxuICB7XG4gICAgaWQ6ICdmcl9yZW4nLFxuICAgIG5hbWU6ICdSRU5fQkxPU1NPTScsXG4gICAgYXZhdGFyOiAnYXNzZXRzL2F2YXRhcl9ib3kucG5nJyxcbiAgICBsZXZlbDogNDIsXG4gICAgdHJvcGhpZXM6IDIyNjAsXG4gICAgc3RhdHVzOiAnb2ZmbGluZScsXG4gICAgc3RhdHVzRGV0YWlsOiAnTGFzdCBzZWVuIDJoIGFnbycsXG4gIH0sXG4gIHtcbiAgICBpZDogJ2ZyX3l1a2knLFxuICAgIG5hbWU6ICdZVUtJX1NUQVInLFxuICAgIGF2YXRhcjogJ2Fzc2V0cy9hdmF0YXJfZ2lybC5wbmcnLFxuICAgIGxldmVsOiAxOSxcbiAgICB0cm9waGllczogMTA4MCxcbiAgICBzdGF0dXM6ICdvZmZsaW5lJyxcbiAgICBzdGF0dXNEZXRhaWw6ICdMYXN0IHNlZW4geWVzdGVyZGF5JyxcbiAgfSxcbl07XG5cbmV4cG9ydCBjb25zdCBERUZBVUxUX0ZSSUVORF9SRVFVRVNUUzogRnJpZW5kUmVxdWVzdFtdID0gW1xuICB7XG4gICAgaWQ6ICdyZXFfa2FpJyxcbiAgICBuYW1lOiAnS0FJX1NUUklLRVInLFxuICAgIGF2YXRhcjogJ2Fzc2V0cy9hdmF0YXJfYm95LnBuZycsXG4gICAgbGV2ZWw6IDI5LFxuICAgIHRyb3BoaWVzOiAxNDkwLFxuICAgIG5vdGU6ICdHcmVhdCBtYXRjaCBlYXJsaWVyIScsXG4gIH0sXG4gIHtcbiAgICBpZDogJ3JlcV9zb3JhJyxcbiAgICBuYW1lOiAnU09SQV9QRUFSTCcsXG4gICAgYXZhdGFyOiAnYXNzZXRzL2F2YXRhcl9naXJsLnBuZycsXG4gICAgbGV2ZWw6IDIxLFxuICAgIHRyb3BoaWVzOiAxMTgwLFxuICAgIG5vdGU6IFwiTGV0J3MgcGxheSBDYXJyb20gRHVvIVwiLFxuICB9LFxuXTtcblxuZXhwb3J0IGNvbnN0IFNVR0dFU1RFRF9QTEFZRVJTOiBGcmllbmRFbnRyeVtdID0gW1xuICB7XG4gICAgaWQ6ICdzdWdfYW9pJyxcbiAgICBuYW1lOiAnQU9JX1pFTicsXG4gICAgYXZhdGFyOiAnYXNzZXRzL2F2YXRhcl9naXJsLnBuZycsXG4gICAgbGV2ZWw6IDI2LFxuICAgIHRyb3BoaWVzOiAxMzgwLFxuICAgIHN0YXR1czogJ29ubGluZScsXG4gICAgc3RhdHVzRGV0YWlsOiAnSW4gTG9iYnknLFxuICB9LFxuICB7XG4gICAgaWQ6ICdzdWdfa2VuamknLFxuICAgIG5hbWU6ICdLRU5KSV9HT0xEJyxcbiAgICBhdmF0YXI6ICdhc3NldHMvYXZhdGFyX2JveS5wbmcnLFxuICAgIGxldmVsOiAzNCxcbiAgICB0cm9waGllczogMTc2MCxcbiAgICBzdGF0dXM6ICdvbmxpbmUnLFxuICAgIHN0YXR1c0RldGFpbDogJ0xvb2tpbmcgZm9yIDF2MScsXG4gIH0sXG4gIHtcbiAgICBpZDogJ3N1Z19tZWknLFxuICAgIG5hbWU6ICdNRUlfUEVUQUwnLFxuICAgIGF2YXRhcjogJ2Fzc2V0cy9hdmF0YXJfZ2lybC5wbmcnLFxuICAgIGxldmVsOiAyMixcbiAgICB0cm9waGllczogMTIxMCxcbiAgICBzdGF0dXM6ICdpbi1tYXRjaCcsXG4gICAgc3RhdHVzRGV0YWlsOiAnRnJlZXN0eWxlIDEyMCcsXG4gIH0sXG4gIHtcbiAgICBpZDogJ3N1Z190YXJvJyxcbiAgICBuYW1lOiAnVEFST19XT09EJyxcbiAgICBhdmF0YXI6ICdhc3NldHMvYXZhdGFyX2JveS5wbmcnLFxuICAgIGxldmVsOiAxNyxcbiAgICB0cm9waGllczogOTYwLFxuICAgIHN0YXR1czogJ29mZmxpbmUnLFxuICAgIHN0YXR1c0RldGFpbDogJ0xhc3Qgc2VlbiA0aCBhZ28nLFxuICB9LFxuXTtcblxuY29uc3QgU1RBVFVTX09SREVSOiBSZWNvcmQ8RnJpZW5kU3RhdHVzLCBudW1iZXI+ID0ge1xuICBvbmxpbmU6IDAsXG4gICdpbi1tYXRjaCc6IDEsXG4gIG9mZmxpbmU6IDIsXG59O1xuXG5leHBvcnQgZnVuY3Rpb24gc29ydEZyaWVuZHNCeVN0YXR1cyhmcmllbmRzOiBGcmllbmRFbnRyeVtdKTogRnJpZW5kRW50cnlbXSB7XG4gIHJldHVybiBbLi4uZnJpZW5kc10uc29ydCgoYSwgYikgPT4ge1xuICAgIGNvbnN0IGRpZmYgPSBTVEFUVVNfT1JERVJbYS5zdGF0dXNdIC0gU1RBVFVTX09SREVSW2Iuc3RhdHVzXTtcbiAgICBpZiAoZGlmZiAhPT0gMCkgcmV0dXJuIGRpZmY7XG4gICAgcmV0dXJuIGEubmFtZS5sb2NhbGVDb21wYXJlKGIubmFtZSk7XG4gIH0pO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gZ2V0RnJpZW5kVGFnKG5hbWU6IHN0cmluZyk6IHN0cmluZyB7XG4gIGNvbnN0IGNsZWFuID0gKG5hbWUgfHwgJ1NBS1VSQV9EVU8nKS50b1VwcGVyQ2FzZSgpLnJlcGxhY2UoL1teQS1aMC05X10vZywgJycpLnNsaWNlKDAsIDEyKSB8fCAnUExBWUVSJztcbiAgbGV0IGhhc2ggPSAwO1xuICBmb3IgKGxldCBpID0gMDsgaSA8IGNsZWFuLmxlbmd0aDsgaSsrKSB7XG4gICAgaGFzaCA9IChoYXNoICogMzEgKyBjbGVhbi5jaGFyQ29kZUF0KGkpKSAlIDkwMDA7XG4gIH1cbiAgcmV0dXJuIGAke2NsZWFufSMkezEwMDAgKyBoYXNofWA7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBlc2NhcGVIdG1sKHJhdzogc3RyaW5nKTogc3RyaW5nIHtcbiAgcmV0dXJuIHJhd1xuICAgIC5yZXBsYWNlKC8mL2csICcmYW1wOycpXG4gICAgLnJlcGxhY2UoLzwvZywgJyZsdDsnKVxuICAgIC5yZXBsYWNlKC8+L2csICcmZ3Q7JylcbiAgICAucmVwbGFjZSgvXCIvZywgJyZxdW90OycpO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gbm9ybWFsaXplRnJpZW5kTmFtZShyYXc6IHN0cmluZyk6IHN0cmluZyB7XG4gIGNvbnN0IGJlZm9yZUhhc2ggPSByYXcuc3BsaXQoJyMnKVswXSB8fCAnJztcbiAgcmV0dXJuIGJlZm9yZUhhc2hcbiAgICAudHJpbSgpXG4gICAgLnRvVXBwZXJDYXNlKClcbiAgICAucmVwbGFjZSgvW15BLVowLTlfIC1dL2csICcnKVxuICAgIC5yZXBsYWNlKC9cXHMrL2csICdfJylcbiAgICAuc2xpY2UoMCwgMTQpO1xufVxuIiwgImltcG9ydCB7IEdhbWVNb2RlLCBPcHBvbmVudEluZm8sIFBpZWNlLCBQbGF5ZXJJZCwgUGxheWVyUHJvZmlsZSwgUnVsZXNTdGF0ZSB9IGZyb20gJy4vdHlwZXMnO1xuaW1wb3J0IHR5cGUgeyBWb2ljZVNpZ25hbFBheWxvYWQgfSBmcm9tICcuL3ZvaWNlJztcblxuZXhwb3J0IGludGVyZmFjZSBTaG90UGFja2V0IHtcbiAgc3RyaWtlclg6IG51bWJlcjtcbiAgYW5nbGU6IG51bWJlcjtcbiAgcG93ZXI6IG51bWJlcjtcbiAgdHVyblNlcTogbnVtYmVyO1xuICBzZW5kZXI6IFBsYXllcklkO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIFN0YXRlU3luY1BhY2tldCB7XG4gIHR1cm5TZXE6IG51bWJlcjtcbiAgcGllY2VzOiBQaWNrPFBpZWNlLCAnaWQnIHwgJ2tpbmQnIHwgJ3gnIHwgJ3knIHwgJ2FjdGl2ZSc+W107XG4gIHJ1bGVzOiBSdWxlc1N0YXRlO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIE5ldHdvcmtDYWxsYmFja3Mge1xuICBvblN0YXR1cz86IChtc2c6IHN0cmluZykgPT4gdm9pZDtcbiAgb25Sb29tQ3JlYXRlZD86IChjb2RlOiBzdHJpbmcpID0+IHZvaWQ7XG4gIG9uUm9vbUpvaW5lZD86IChjb2RlOiBzdHJpbmcsIGxvY2FsUGxheWVyOiBQbGF5ZXJJZCwgb3Bwb25lbnQ6IE9wcG9uZW50SW5mbykgPT4gdm9pZDtcbiAgb25PcHBvbmVudFJlYWR5PzogKHJlYWR5OiBib29sZWFuKSA9PiB2b2lkO1xuICBvbk1hdGNoRm91bmQ/OiAobG9jYWxQbGF5ZXI6IFBsYXllcklkLCBvcHBvbmVudDogT3Bwb25lbnRJbmZvLCBtb2RlOiBHYW1lTW9kZSwgaXNCb3Q6IGJvb2xlYW4pID0+IHZvaWQ7XG4gIG9uUmVtb3RlU3RyaWtlck1vdmU/OiAoeDogbnVtYmVyKSA9PiB2b2lkO1xuICBvblJlbW90ZVNob3Q/OiAoc2hvdDogU2hvdFBhY2tldCkgPT4gdm9pZDtcbiAgb25TdGF0ZVN5bmM/OiAoc3luYzogU3RhdGVTeW5jUGFja2V0KSA9PiB2b2lkO1xuICBvbkNoYXQ/OiAoc2VuZGVyOiBQbGF5ZXJJZCwgdGV4dDogc3RyaW5nKSA9PiB2b2lkO1xuICBvblZvaWNlU2lnbmFsPzogKHBheWxvYWQ6IFZvaWNlU2lnbmFsUGF5bG9hZCkgPT4gdm9pZDtcbiAgb25SZW1hdGNoUmVxdWVzdD86ICgpID0+IHZvaWQ7XG4gIG9uUmVtYXRjaFN0YXJ0PzogKCkgPT4gdm9pZDtcbiAgb25PcHBvbmVudExlZnQ/OiAoKSA9PiB2b2lkO1xufVxuXG5jb25zdCBPTkxJTkVfQ0hBTExFTkdFUlM6IE9wcG9uZW50SW5mb1tdID0gW1xuICB7IG5hbWU6ICdIQU5BX1x1RDgzQ1x1REYzOCcsIGF2YXRhcjogJ2Fzc2V0cy9hdmF0YXJfZ2lybC5wbmcnLCBsZXZlbDogMzgsIGlzQm90OiB0cnVlIH0sXG4gIHsgbmFtZTogJ0hBUlVfUFJPJywgYXZhdGFyOiAnYXNzZXRzL2F2YXRhcl9ib3kucG5nJywgbGV2ZWw6IDMxLCBpc0JvdDogdHJ1ZSB9LFxuICB7IG5hbWU6ICdNT01PX0RVTycsIGF2YXRhcjogJ2Fzc2V0cy9hdmF0YXJfZ2lybC5wbmcnLCBsZXZlbDogMjcsIGlzQm90OiB0cnVlIH0sXG4gIHsgbmFtZTogJ1JFTl9TQUtVUkEnLCBhdmF0YXI6ICdhc3NldHMvYXZhdGFyX2JveS5wbmcnLCBsZXZlbDogNDIsIGlzQm90OiB0cnVlIH0sXG4gIHsgbmFtZTogJ1lVS0lfU1RBUicsIGF2YXRhcjogJ2Fzc2V0cy9hdmF0YXJfZ2lybC5wbmcnLCBsZXZlbDogMTksIGlzQm90OiB0cnVlIH0sXG5dO1xuXG5mdW5jdGlvbiBnZW5lcmF0ZVJvb21Db2RlKCk6IHN0cmluZyB7XG4gIGNvbnN0IGNoYXJzID0gJ0FCQ0RFRkdISktMTU5QUVJTVFVWV1hZWjIzNDU2Nzg5JztcbiAgbGV0IGNvZGUgPSAnJztcbiAgZm9yIChsZXQgaSA9IDA7IGkgPCA2OyBpKyspIHtcbiAgICBjb2RlICs9IGNoYXJzW01hdGguZmxvb3IoTWF0aC5yYW5kb20oKSAqIGNoYXJzLmxlbmd0aCldO1xuICB9XG4gIHJldHVybiBjb2RlO1xufVxuXG5mdW5jdGlvbiBnZW5lcmF0ZUNsaWVudElkKCk6IHN0cmluZyB7XG4gIHJldHVybiBgcF8ke01hdGgucmFuZG9tKCkudG9TdHJpbmcoMzYpLnNsaWNlKDIsIDEwKX1gO1xufVxuXG4vKipcbiAqIER1YWwtdHJhbnNwb3J0IHJlYWwtdGltZSBtdWx0aXBsYXllciBjbGllbnQ6XG4gKiAxLiBVc2VzIGEgcmVhbCBXZWJTb2NrZXQgc2VydmVyIHdoZW4gd2luZG93LkNBUlJPTV9XU19VUkwgKG9yID93cz0uLi4pIGlzIHByb3ZpZGVkLFxuICogICAgd2l0aCBhdXRvbWF0aWMgcmVjb25uZWN0aW9uIHRva2VuIHN1cHBvcnQuXG4gKiAyLiBVc2VzIHJlYWwtdGltZSBjcm9zcy10YWIgQnJvYWRjYXN0Q2hhbm5lbCgnY2Fycm9tX2R1b19tcF92MScpIHdoZW4gcnVubmluZyBzdGF0aWNhbGx5LFxuICogICAgc28gdHdvIGJyb3dzZXIgdGFicyBjYW4gcGxheSAyLXBsYXllciByb29tIGNvZGVzLCBzeW5jIHR1cm5zLCBhbmQgcXVpY2stY2hhdCBsaXZlLlxuICogMy4gR3JhY2VmdWxseSBwYWlycyBRdWljayBNYXRjaG1ha2luZyB3aXRoIGEgbGl2ZWx5IG9ubGluZSBjaGFsbGVuZ2VyIGlmIG5vIGh1bWFuXG4gKiAgICBqb2lucyB3aXRoaW4gdGhlIHNlYXJjaCB3aW5kb3cgc28gUGxheSBPbmxpbmUgbmV2ZXIgc3RhbGxzLlxuICovXG5leHBvcnQgY2xhc3MgQ2Fycm9tTmV0d29ya0NsaWVudCB7XG4gIHByaXZhdGUgY2xpZW50SWQgPSBnZW5lcmF0ZUNsaWVudElkKCk7XG4gIHByaXZhdGUgd3M6IFdlYlNvY2tldCB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHdzUmVhZHkgPSBmYWxzZTtcbiAgcHJpdmF0ZSBiYzogQnJvYWRjYXN0Q2hhbm5lbCB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIGNhbGxiYWNrczogTmV0d29ya0NhbGxiYWNrcztcblxuICBwdWJsaWMgcm9vbUNvZGU6IHN0cmluZyB8IG51bGwgPSBudWxsO1xuICBwdWJsaWMgbG9jYWxQbGF5ZXI6IFBsYXllcklkID0gMTtcbiAgcHVibGljIGNvbm5lY3RlZCA9IGZhbHNlO1xuICBwdWJsaWMgb3Bwb25lbnRJc0JvdCA9IGZhbHNlO1xuICBwdWJsaWMgbG9jYWxSZWFkeSA9IGZhbHNlO1xuICBwdWJsaWMgb3Bwb25lbnRSZWFkeSA9IGZhbHNlO1xuICBwdWJsaWMgb3Bwb25lbnQ6IE9wcG9uZW50SW5mbyB8IG51bGwgPSBudWxsO1xuXG4gIHByaXZhdGUgc2VhcmNoVGltZXI6IG51bWJlciB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIGFjdGl2ZU1vZGU6IEdhbWVNb2RlID0gJ2NsYXNzaWMnO1xuICBwcml2YXRlIGxvY2FsUHJvZmlsZTogUGxheWVyUHJvZmlsZSB8IG51bGwgPSBudWxsO1xuXG4gIGNvbnN0cnVjdG9yKGNhbGxiYWNrczogTmV0d29ya0NhbGxiYWNrcykge1xuICAgIHRoaXMuY2FsbGJhY2tzID0gY2FsbGJhY2tzO1xuICAgIHRoaXMuaW5pdEJyb2FkY2FzdENoYW5uZWwoKTtcbiAgICB0aGlzLnRyeUluaXRXZWJTb2NrZXQoKTtcbiAgfVxuXG4gIHByaXZhdGUgaW5pdEJyb2FkY2FzdENoYW5uZWwoKTogdm9pZCB7XG4gICAgaWYgKHR5cGVvZiBCcm9hZGNhc3RDaGFubmVsID09PSAndW5kZWZpbmVkJykgcmV0dXJuO1xuICAgIHRyeSB7XG4gICAgICB0aGlzLmJjID0gbmV3IEJyb2FkY2FzdENoYW5uZWwoJ2NhcnJvbV9kdW9fbXBfdjEnKTtcbiAgICAgIHRoaXMuYmMub25tZXNzYWdlID0gKGV2KSA9PiB7XG4gICAgICAgIGNvbnN0IG1zZyA9IGV2LmRhdGE7XG4gICAgICAgIGlmICghbXNnIHx8IG1zZy5mcm9tID09PSB0aGlzLmNsaWVudElkKSByZXR1cm47XG4gICAgICAgIHRoaXMuaGFuZGxlTWVzc2FnZShtc2cpO1xuICAgICAgfTtcbiAgICB9IGNhdGNoIHtcbiAgICAgIHRoaXMuYmMgPSBudWxsO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgZ2V0Q29uZmlndXJlZFdzVXJsKCk6IHN0cmluZyB8IG51bGwge1xuICAgIGlmICh0eXBlb2Ygd2luZG93ID09PSAndW5kZWZpbmVkJykgcmV0dXJuIG51bGw7XG4gICAgaWYgKHdpbmRvdy5DQVJST01fV1NfVVJMKSByZXR1cm4gd2luZG93LkNBUlJPTV9XU19VUkw7XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IHBhcmFtcyA9IG5ldyBVUkxTZWFyY2hQYXJhbXMod2luZG93LmxvY2F0aW9uLnNlYXJjaCk7XG4gICAgICBjb25zdCBxID0gcGFyYW1zLmdldCgnd3MnKTtcbiAgICAgIGlmIChxKSByZXR1cm4gcTtcbiAgICB9IGNhdGNoIHtcbiAgICAgIC8vIGlnbm9yZVxuICAgIH1cbiAgICByZXR1cm4gbnVsbDtcbiAgfVxuXG4gIHByaXZhdGUgdHJ5SW5pdFdlYlNvY2tldCgpOiB2b2lkIHtcbiAgICBjb25zdCB1cmwgPSB0aGlzLmdldENvbmZpZ3VyZWRXc1VybCgpO1xuICAgIGlmICghdXJsIHx8IHR5cGVvZiBXZWJTb2NrZXQgPT09ICd1bmRlZmluZWQnKSByZXR1cm47XG5cbiAgICB0cnkge1xuICAgICAgY29uc3Qgd3MgPSBuZXcgV2ViU29ja2V0KHVybCk7XG4gICAgICB0aGlzLndzID0gd3M7XG4gICAgICB3cy5vbm9wZW4gPSAoKSA9PiB7XG4gICAgICAgIHRoaXMud3NSZWFkeSA9IHRydWU7XG4gICAgICAgIHRoaXMuc2VuZFJhdyh7IHR5cGU6ICdoZWxsbycsIGNsaWVudElkOiB0aGlzLmNsaWVudElkIH0pO1xuICAgICAgfTtcbiAgICAgIHdzLm9ubWVzc2FnZSA9IChldikgPT4ge1xuICAgICAgICB0cnkge1xuICAgICAgICAgIGNvbnN0IG1zZyA9IEpTT04ucGFyc2UoU3RyaW5nKGV2LmRhdGEpKTtcbiAgICAgICAgICBpZiAobXNnICYmIG1zZy5mcm9tICE9PSB0aGlzLmNsaWVudElkKSB7XG4gICAgICAgICAgICB0aGlzLmhhbmRsZU1lc3NhZ2UobXNnKTtcbiAgICAgICAgICB9XG4gICAgICAgIH0gY2F0Y2gge1xuICAgICAgICAgIC8vIGlnbm9yZSBtYWxmb3JtZWQgcGFja2V0XG4gICAgICAgIH1cbiAgICAgIH07XG4gICAgICB3cy5vbmNsb3NlID0gKCkgPT4ge1xuICAgICAgICB0aGlzLndzUmVhZHkgPSBmYWxzZTtcbiAgICAgICAgdGhpcy53cyA9IG51bGw7XG4gICAgICB9O1xuICAgICAgd3Mub25lcnJvciA9ICgpID0+IHtcbiAgICAgICAgdGhpcy53c1JlYWR5ID0gZmFsc2U7XG4gICAgICB9O1xuICAgIH0gY2F0Y2gge1xuICAgICAgdGhpcy53c1JlYWR5ID0gZmFsc2U7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBzZW5kUmF3KHBheWxvYWQ6IFJlY29yZDxzdHJpbmcsIHVua25vd24+KTogdm9pZCB7XG4gICAgY29uc3QgZW52ZWxvcGUgPSB7XG4gICAgICAuLi5wYXlsb2FkLFxuICAgICAgZnJvbTogdGhpcy5jbGllbnRJZCxcbiAgICAgIHJvb21Db2RlOiB0aGlzLnJvb21Db2RlLFxuICAgIH07XG5cbiAgICBpZiAodGhpcy53cyAmJiB0aGlzLndzUmVhZHkgJiYgdGhpcy53cy5yZWFkeVN0YXRlID09PSBXZWJTb2NrZXQuT1BFTikge1xuICAgICAgdHJ5IHtcbiAgICAgICAgdGhpcy53cy5zZW5kKEpTT04uc3RyaW5naWZ5KGVudmVsb3BlKSk7XG4gICAgICB9IGNhdGNoIHtcbiAgICAgICAgLy8gaWdub3JlXG4gICAgICB9XG4gICAgfVxuXG4gICAgaWYgKHRoaXMuYmMpIHtcbiAgICAgIHRyeSB7XG4gICAgICAgIHRoaXMuYmMucG9zdE1lc3NhZ2UoZW52ZWxvcGUpO1xuICAgICAgfSBjYXRjaCB7XG4gICAgICAgIC8vIGlnbm9yZVxuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIC8qKiBTdGFydCBRdWljayBPbmxpbmUgTWF0Y2htYWtpbmcgKi9cbiAgcHVibGljIHN0YXJ0TWF0Y2htYWtpbmcobW9kZTogR2FtZU1vZGUsIHByb2ZpbGU6IFBsYXllclByb2ZpbGUpOiB2b2lkIHtcbiAgICB0aGlzLmNhbmNlbCgpO1xuICAgIHRoaXMuYWN0aXZlTW9kZSA9IG1vZGU7XG4gICAgdGhpcy5sb2NhbFByb2ZpbGUgPSBwcm9maWxlO1xuICAgIHRoaXMucm9vbUNvZGUgPSBudWxsO1xuICAgIHRoaXMub3Bwb25lbnRJc0JvdCA9IGZhbHNlO1xuICAgIHRoaXMuY29ubmVjdGVkID0gZmFsc2U7XG5cbiAgICB0aGlzLmNhbGxiYWNrcy5vblN0YXR1cz8uKCdTZWFyY2hpbmcgZm9yIGFuIG9ubGluZSBvcHBvbmVudC4uLicpO1xuICAgIHRoaXMuc2VuZFJhdyh7XG4gICAgICB0eXBlOiAnbWF0Y2hfc2VhcmNoJyxcbiAgICAgIG1vZGUsXG4gICAgICBwbGF5ZXI6IHsgbmFtZTogcHJvZmlsZS5uYW1lLCBhdmF0YXI6IHByb2ZpbGUuYXZhdGFyLCBsZXZlbDogcHJvZmlsZS5sZXZlbCB9LFxuICAgIH0pO1xuXG4gICAgLy8gSWYgbm8gbGl2ZSBwZWVyIG1hdGNoZXMgd2l0aGluIDEuMXMsIHBhaXIgd2l0aCBhIGxpdmUtZmVlbGluZyByYW5rZWQgY2hhbGxlbmdlclxuICAgIHRoaXMuc2VhcmNoVGltZXIgPSB3aW5kb3cuc2V0VGltZW91dCgoKSA9PiB7XG4gICAgICBpZiAodGhpcy5jb25uZWN0ZWQpIHJldHVybjtcbiAgICAgIGNvbnN0IG9wcCA9XG4gICAgICAgIE9OTElORV9DSEFMTEVOR0VSU1tNYXRoLmZsb29yKE1hdGgucmFuZG9tKCkgKiBPTkxJTkVfQ0hBTExFTkdFUlMubGVuZ3RoKV07XG4gICAgICB0aGlzLmxvY2FsUGxheWVyID0gMTtcbiAgICAgIHRoaXMub3Bwb25lbnQgPSB7IC4uLm9wcCwgaXNCb3Q6IHRydWUgfTtcbiAgICAgIHRoaXMub3Bwb25lbnRJc0JvdCA9IHRydWU7XG4gICAgICB0aGlzLmNvbm5lY3RlZCA9IHRydWU7XG4gICAgICB0aGlzLmNhbGxiYWNrcy5vbk1hdGNoRm91bmQ/LigxLCB0aGlzLm9wcG9uZW50LCB0aGlzLmFjdGl2ZU1vZGUsIHRydWUpO1xuICAgIH0sIDExMDApO1xuICB9XG5cbiAgLyoqIENyZWF0ZSBhIFByaXZhdGUgMi1QbGF5ZXIgUm9vbSB3aXRoIGEgNi1jaGFyYWN0ZXIgY29kZSAqL1xuICBwdWJsaWMgY3JlYXRlUm9vbShtb2RlOiBHYW1lTW9kZSwgcHJvZmlsZTogUGxheWVyUHJvZmlsZSk6IHN0cmluZyB7XG4gICAgdGhpcy5jYW5jZWwoKTtcbiAgICB0aGlzLmFjdGl2ZU1vZGUgPSBtb2RlO1xuICAgIHRoaXMubG9jYWxQcm9maWxlID0gcHJvZmlsZTtcbiAgICB0aGlzLnJvb21Db2RlID0gZ2VuZXJhdGVSb29tQ29kZSgpO1xuICAgIHRoaXMubG9jYWxQbGF5ZXIgPSAxO1xuICAgIHRoaXMuY29ubmVjdGVkID0gZmFsc2U7XG4gICAgdGhpcy5vcHBvbmVudElzQm90ID0gZmFsc2U7XG4gICAgdGhpcy5sb2NhbFJlYWR5ID0gZmFsc2U7XG4gICAgdGhpcy5vcHBvbmVudFJlYWR5ID0gZmFsc2U7XG4gICAgdGhpcy5vcHBvbmVudCA9IG51bGw7XG5cbiAgICB0aGlzLnNlbmRSYXcoe1xuICAgICAgdHlwZTogJ3Jvb21fY3JlYXRlJyxcbiAgICAgIGNvZGU6IHRoaXMucm9vbUNvZGUsXG4gICAgICBtb2RlLFxuICAgICAgcGxheWVyOiB7IG5hbWU6IHByb2ZpbGUubmFtZSwgYXZhdGFyOiBwcm9maWxlLmF2YXRhciwgbGV2ZWw6IHByb2ZpbGUubGV2ZWwgfSxcbiAgICB9KTtcblxuICAgIHRoaXMuY2FsbGJhY2tzLm9uUm9vbUNyZWF0ZWQ/Lih0aGlzLnJvb21Db2RlKTtcbiAgICB0aGlzLmNhbGxiYWNrcy5vblN0YXR1cz8uKCdTaGFyZSB0aGlzIGNvZGUgd2l0aCB5b3VyIGZyaWVuZCB0byBqb2luIScpO1xuICAgIHJldHVybiB0aGlzLnJvb21Db2RlO1xuICB9XG5cbiAgLyoqIEpvaW4gYW4gZXhpc3RpbmcgUHJpdmF0ZSAyLVBsYXllciBSb29tIGJ5IDYtY2hhcmFjdGVyIGNvZGUgKi9cbiAgcHVibGljIGpvaW5Sb29tKHJhd0NvZGU6IHN0cmluZywgcHJvZmlsZTogUGxheWVyUHJvZmlsZSk6IHZvaWQge1xuICAgIGNvbnN0IGNvZGUgPSByYXdDb2RlLnRyaW0oKS50b1VwcGVyQ2FzZSgpLnJlcGxhY2UoL1teQS1aMC05XS9nLCAnJyk7XG4gICAgaWYgKGNvZGUubGVuZ3RoIDwgNCkge1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25TdGF0dXM/LignUGxlYXNlIGVudGVyIGEgdmFsaWQgcm9vbSBjb2RlLicpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIHRoaXMuY2FuY2VsKCk7XG4gICAgdGhpcy5sb2NhbFByb2ZpbGUgPSBwcm9maWxlO1xuICAgIHRoaXMucm9vbUNvZGUgPSBjb2RlO1xuICAgIHRoaXMubG9jYWxQbGF5ZXIgPSAyO1xuICAgIHRoaXMuY29ubmVjdGVkID0gZmFsc2U7XG4gICAgdGhpcy5vcHBvbmVudElzQm90ID0gZmFsc2U7XG4gICAgdGhpcy5sb2NhbFJlYWR5ID0gZmFsc2U7XG4gICAgdGhpcy5vcHBvbmVudFJlYWR5ID0gZmFsc2U7XG5cbiAgICB0aGlzLmNhbGxiYWNrcy5vblN0YXR1cz8uKGBDb25uZWN0aW5nIHRvIHJvb20gJHtjb2RlfS4uLmApO1xuICAgIHRoaXMuc2VuZFJhdyh7XG4gICAgICB0eXBlOiAncm9vbV9qb2luJyxcbiAgICAgIGNvZGUsXG4gICAgICBwbGF5ZXI6IHsgbmFtZTogcHJvZmlsZS5uYW1lLCBhdmF0YXI6IHByb2ZpbGUuYXZhdGFyLCBsZXZlbDogcHJvZmlsZS5sZXZlbCB9LFxuICAgIH0pO1xuICB9XG5cbiAgLyoqIEJyb2FkY2FzdCBhIGRpcmVjdCBtYXRjaCBpbnZpdGUgd2l0aCB0aGUgYWN0aXZlIHByaXZhdGUgcm9vbSBjb2RlICovXG4gIHB1YmxpYyBzZW5kRnJpZW5kSW52aXRlKGZyaWVuZE5hbWU6IHN0cmluZywgbW9kZTogR2FtZU1vZGUsIHByb2ZpbGU6IFBsYXllclByb2ZpbGUpOiB2b2lkIHtcbiAgICBpZiAoIXRoaXMucm9vbUNvZGUpIHJldHVybjtcbiAgICB0aGlzLnNlbmRSYXcoe1xuICAgICAgdHlwZTogJ2ZyaWVuZF9pbnZpdGUnLFxuICAgICAgdG86IGZyaWVuZE5hbWUsXG4gICAgICBjb2RlOiB0aGlzLnJvb21Db2RlLFxuICAgICAgbW9kZSxcbiAgICAgIHBsYXllcjogeyBuYW1lOiBwcm9maWxlLm5hbWUsIGF2YXRhcjogcHJvZmlsZS5hdmF0YXIsIGxldmVsOiBwcm9maWxlLmxldmVsIH0sXG4gICAgfSk7XG4gIH1cblxuICBwdWJsaWMgc2V0UmVhZHkocmVhZHk6IGJvb2xlYW4pOiB2b2lkIHtcbiAgICB0aGlzLmxvY2FsUmVhZHkgPSByZWFkeTtcbiAgICB0aGlzLnNlbmRSYXcoeyB0eXBlOiAncm9vbV9yZWFkeScsIHJlYWR5IH0pO1xuICAgIHRoaXMuY2hlY2tTdGFydFByaXZhdGVNYXRjaCgpO1xuICB9XG5cbiAgcHJpdmF0ZSBjaGVja1N0YXJ0UHJpdmF0ZU1hdGNoKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLmNvbm5lY3RlZCAmJiB0aGlzLmxvY2FsUmVhZHkgJiYgdGhpcy5vcHBvbmVudFJlYWR5ICYmIHRoaXMub3Bwb25lbnQpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uTWF0Y2hGb3VuZD8uKFxuICAgICAgICB0aGlzLmxvY2FsUGxheWVyLFxuICAgICAgICB0aGlzLm9wcG9uZW50LFxuICAgICAgICB0aGlzLmFjdGl2ZU1vZGUsXG4gICAgICAgIHRoaXMub3Bwb25lbnRJc0JvdFxuICAgICAgKTtcbiAgICB9XG4gIH1cblxuICBwdWJsaWMgc2VuZFN0cmlrZXJNb3ZlKHg6IG51bWJlcik6IHZvaWQge1xuICAgIGlmICghdGhpcy5jb25uZWN0ZWQgfHwgdGhpcy5vcHBvbmVudElzQm90KSByZXR1cm47XG4gICAgdGhpcy5zZW5kUmF3KHsgdHlwZTogJ3N0cmlrZXJfbW92ZScsIHggfSk7XG4gIH1cblxuICBwdWJsaWMgc2VuZFNob3Qoc2hvdDogU2hvdFBhY2tldCk6IHZvaWQge1xuICAgIGlmICghdGhpcy5jb25uZWN0ZWQgfHwgdGhpcy5vcHBvbmVudElzQm90KSByZXR1cm47XG4gICAgdGhpcy5zZW5kUmF3KHsgdHlwZTogJ3Nob3QnLCBzaG90IH0pO1xuICB9XG5cbiAgcHVibGljIHNlbmRTdGF0ZVN5bmMoc3luYzogU3RhdGVTeW5jUGFja2V0KTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmNvbm5lY3RlZCB8fCB0aGlzLm9wcG9uZW50SXNCb3QpIHJldHVybjtcbiAgICB0aGlzLnNlbmRSYXcoeyB0eXBlOiAnc3RhdGVfc3luYycsIHN5bmMgfSk7XG4gIH1cblxuICBwdWJsaWMgc2VuZENoYXQodGV4dDogc3RyaW5nKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmNvbm5lY3RlZCB8fCB0aGlzLm9wcG9uZW50SXNCb3QpIHJldHVybjtcbiAgICB0aGlzLnNlbmRSYXcoeyB0eXBlOiAnY2hhdCcsIHNlbmRlcjogdGhpcy5sb2NhbFBsYXllciwgdGV4dCB9KTtcbiAgfVxuXG4gIHB1YmxpYyBzZW5kVm9pY2VTaWduYWwocGF5bG9hZDogVm9pY2VTaWduYWxQYXlsb2FkKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmNvbm5lY3RlZCB8fCB0aGlzLm9wcG9uZW50SXNCb3QpIHJldHVybjtcbiAgICB0aGlzLnNlbmRSYXcoeyB0eXBlOiAndm9pY2Vfc2lnbmFsJywgcGF5bG9hZCB9KTtcbiAgfVxuXG4gIHB1YmxpYyBzZW5kUmVtYXRjaFJlcXVlc3QoKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmNvbm5lY3RlZCB8fCB0aGlzLm9wcG9uZW50SXNCb3QpIHJldHVybjtcbiAgICB0aGlzLnNlbmRSYXcoeyB0eXBlOiAncmVtYXRjaF9yZXF1ZXN0JyB9KTtcbiAgfVxuXG4gIHB1YmxpYyBzZW5kUmVtYXRjaEFjY2VwdCgpOiB2b2lkIHtcbiAgICBpZiAoIXRoaXMuY29ubmVjdGVkIHx8IHRoaXMub3Bwb25lbnRJc0JvdCkgcmV0dXJuO1xuICAgIHRoaXMuc2VuZFJhdyh7IHR5cGU6ICdyZW1hdGNoX2FjY2VwdCcgfSk7XG4gIH1cblxuICBwdWJsaWMgY2FuY2VsKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnNlYXJjaFRpbWVyICE9PSBudWxsKSB7XG4gICAgICB3aW5kb3cuY2xlYXJUaW1lb3V0KHRoaXMuc2VhcmNoVGltZXIpO1xuICAgICAgdGhpcy5zZWFyY2hUaW1lciA9IG51bGw7XG4gICAgfVxuICAgIGlmICh0aGlzLnJvb21Db2RlKSB7XG4gICAgICB0aGlzLnNlbmRSYXcoeyB0eXBlOiAncm9vbV9sZWF2ZScgfSk7XG4gICAgfVxuICAgIHRoaXMucm9vbUNvZGUgPSBudWxsO1xuICAgIHRoaXMuY29ubmVjdGVkID0gZmFsc2U7XG4gICAgdGhpcy5sb2NhbFJlYWR5ID0gZmFsc2U7XG4gICAgdGhpcy5vcHBvbmVudFJlYWR5ID0gZmFsc2U7XG4gICAgdGhpcy5vcHBvbmVudCA9IG51bGw7XG4gICAgdGhpcy5vcHBvbmVudElzQm90ID0gZmFsc2U7XG4gIH1cblxuICBwcml2YXRlIGhhbmRsZU1lc3NhZ2UobXNnOiBSZWNvcmQ8c3RyaW5nLCB1bmtub3duPik6IHZvaWQge1xuICAgIGNvbnN0IHR5cGUgPSBTdHJpbmcobXNnLnR5cGUgfHwgJycpO1xuXG4gICAgLy8gQ3Jvc3MtdGFiIG1hdGNobWFraW5nIHBhaXJpbmchXG4gICAgaWYgKHR5cGUgPT09ICdtYXRjaF9zZWFyY2gnICYmIHRoaXMuc2VhcmNoVGltZXIgIT09IG51bGwgJiYgIXRoaXMuY29ubmVjdGVkICYmIHRoaXMubG9jYWxQcm9maWxlKSB7XG4gICAgICBjb25zdCBjb2RlID0gZ2VuZXJhdGVSb29tQ29kZSgpO1xuICAgICAgdGhpcy5yb29tQ29kZSA9IGNvZGU7XG4gICAgICB0aGlzLmxvY2FsUGxheWVyID0gMTtcbiAgICAgIHRoaXMuY29ubmVjdGVkID0gdHJ1ZTtcbiAgICAgIHRoaXMub3Bwb25lbnRJc0JvdCA9IGZhbHNlO1xuICAgICAgd2luZG93LmNsZWFyVGltZW91dCh0aGlzLnNlYXJjaFRpbWVyKTtcbiAgICAgIHRoaXMuc2VhcmNoVGltZXIgPSBudWxsO1xuXG4gICAgICBjb25zdCBwID0gbXNnLnBsYXllciBhcyB7IG5hbWU6IHN0cmluZzsgYXZhdGFyOiBzdHJpbmc7IGxldmVsOiBudW1iZXIgfTtcbiAgICAgIHRoaXMub3Bwb25lbnQgPSB7XG4gICAgICAgIG5hbWU6IHA/Lm5hbWUgfHwgJ1BMQVlFUiAyJyxcbiAgICAgICAgYXZhdGFyOiBwPy5hdmF0YXIgfHwgJ2Fzc2V0cy9hdmF0YXJfZ2lybC5wbmcnLFxuICAgICAgICBsZXZlbDogcD8ubGV2ZWwgfHwgMjAsXG4gICAgICAgIGlzQm90OiBmYWxzZSxcbiAgICAgIH07XG5cbiAgICAgIHRoaXMuc2VuZFJhdyh7XG4gICAgICAgIHR5cGU6ICdtYXRjaF9hY2NlcHQnLFxuICAgICAgICBjb2RlLFxuICAgICAgICBtb2RlOiB0aGlzLmFjdGl2ZU1vZGUsXG4gICAgICAgIHBsYXllcjoge1xuICAgICAgICAgIG5hbWU6IHRoaXMubG9jYWxQcm9maWxlLm5hbWUsXG4gICAgICAgICAgYXZhdGFyOiB0aGlzLmxvY2FsUHJvZmlsZS5hdmF0YXIsXG4gICAgICAgICAgbGV2ZWw6IHRoaXMubG9jYWxQcm9maWxlLmxldmVsLFxuICAgICAgICB9LFxuICAgICAgfSk7XG5cbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uTWF0Y2hGb3VuZD8uKDEsIHRoaXMub3Bwb25lbnQsIHRoaXMuYWN0aXZlTW9kZSwgZmFsc2UpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmICh0eXBlID09PSAnbWF0Y2hfYWNjZXB0JyAmJiB0aGlzLnNlYXJjaFRpbWVyICE9PSBudWxsICYmICF0aGlzLmNvbm5lY3RlZCkge1xuICAgICAgd2luZG93LmNsZWFyVGltZW91dCh0aGlzLnNlYXJjaFRpbWVyKTtcbiAgICAgIHRoaXMuc2VhcmNoVGltZXIgPSBudWxsO1xuICAgICAgdGhpcy5yb29tQ29kZSA9IFN0cmluZyhtc2cuY29kZSB8fCAnJyk7XG4gICAgICB0aGlzLmxvY2FsUGxheWVyID0gMjtcbiAgICAgIHRoaXMuY29ubmVjdGVkID0gdHJ1ZTtcbiAgICAgIHRoaXMub3Bwb25lbnRJc0JvdCA9IGZhbHNlO1xuICAgICAgdGhpcy5hY3RpdmVNb2RlID0gKG1zZy5tb2RlIGFzIEdhbWVNb2RlKSB8fCAnY2xhc3NpYyc7XG4gICAgICBjb25zdCBwID0gbXNnLnBsYXllciBhcyB7IG5hbWU6IHN0cmluZzsgYXZhdGFyOiBzdHJpbmc7IGxldmVsOiBudW1iZXIgfTtcbiAgICAgIHRoaXMub3Bwb25lbnQgPSB7XG4gICAgICAgIG5hbWU6IHA/Lm5hbWUgfHwgJ1BMQVlFUiAxJyxcbiAgICAgICAgYXZhdGFyOiBwPy5hdmF0YXIgfHwgJ2Fzc2V0cy9hdmF0YXJfYm95LnBuZycsXG4gICAgICAgIGxldmVsOiBwPy5sZXZlbCB8fCAyNCxcbiAgICAgICAgaXNCb3Q6IGZhbHNlLFxuICAgICAgfTtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uTWF0Y2hGb3VuZD8uKDIsIHRoaXMub3Bwb25lbnQsIHRoaXMuYWN0aXZlTW9kZSwgZmFsc2UpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIC8vIFJvb20gam9pbiBoYW5kc2hha2UgKGhvc3QgcmVjZWl2ZXMgcm9vbV9qb2luKVxuICAgIGlmICh0eXBlID09PSAncm9vbV9qb2luJyAmJiB0aGlzLnJvb21Db2RlICYmIG1zZy5jb2RlID09PSB0aGlzLnJvb21Db2RlICYmIHRoaXMubG9jYWxQbGF5ZXIgPT09IDEgJiYgdGhpcy5sb2NhbFByb2ZpbGUpIHtcbiAgICAgIGNvbnN0IHAgPSBtc2cucGxheWVyIGFzIHsgbmFtZTogc3RyaW5nOyBhdmF0YXI6IHN0cmluZzsgbGV2ZWw6IG51bWJlciB9O1xuICAgICAgdGhpcy5vcHBvbmVudCA9IHtcbiAgICAgICAgbmFtZTogcD8ubmFtZSB8fCAnRlJJRU5EJyxcbiAgICAgICAgYXZhdGFyOiBwPy5hdmF0YXIgfHwgJ2Fzc2V0cy9hdmF0YXJfZ2lybC5wbmcnLFxuICAgICAgICBsZXZlbDogcD8ubGV2ZWwgfHwgMjAsXG4gICAgICAgIGlzQm90OiBmYWxzZSxcbiAgICAgIH07XG4gICAgICB0aGlzLmNvbm5lY3RlZCA9IHRydWU7XG4gICAgICB0aGlzLm9wcG9uZW50SXNCb3QgPSBmYWxzZTtcblxuICAgICAgdGhpcy5zZW5kUmF3KHtcbiAgICAgICAgdHlwZTogJ3Jvb21fd2VsY29tZScsXG4gICAgICAgIGNvZGU6IHRoaXMucm9vbUNvZGUsXG4gICAgICAgIG1vZGU6IHRoaXMuYWN0aXZlTW9kZSxcbiAgICAgICAgcGxheWVyOiB7XG4gICAgICAgICAgbmFtZTogdGhpcy5sb2NhbFByb2ZpbGUubmFtZSxcbiAgICAgICAgICBhdmF0YXI6IHRoaXMubG9jYWxQcm9maWxlLmF2YXRhcixcbiAgICAgICAgICBsZXZlbDogdGhpcy5sb2NhbFByb2ZpbGUubGV2ZWwsXG4gICAgICAgIH0sXG4gICAgICB9KTtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uUm9vbUpvaW5lZD8uKHRoaXMucm9vbUNvZGUsIDEsIHRoaXMub3Bwb25lbnQpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIC8vIEd1ZXN0IHJlY2VpdmVzIHJvb21fd2VsY29tZSBmcm9tIGhvc3RcbiAgICBpZiAodHlwZSA9PT0gJ3Jvb21fd2VsY29tZScgJiYgdGhpcy5yb29tQ29kZSAmJiBtc2cuY29kZSA9PT0gdGhpcy5yb29tQ29kZSAmJiB0aGlzLmxvY2FsUGxheWVyID09PSAyKSB7XG4gICAgICBjb25zdCBwID0gbXNnLnBsYXllciBhcyB7IG5hbWU6IHN0cmluZzsgYXZhdGFyOiBzdHJpbmc7IGxldmVsOiBudW1iZXIgfTtcbiAgICAgIHRoaXMuYWN0aXZlTW9kZSA9IChtc2cubW9kZSBhcyBHYW1lTW9kZSkgfHwgJ2NsYXNzaWMnO1xuICAgICAgdGhpcy5vcHBvbmVudCA9IHtcbiAgICAgICAgbmFtZTogcD8ubmFtZSB8fCAnSE9TVCcsXG4gICAgICAgIGF2YXRhcjogcD8uYXZhdGFyIHx8ICdhc3NldHMvYXZhdGFyX2JveS5wbmcnLFxuICAgICAgICBsZXZlbDogcD8ubGV2ZWwgfHwgMjQsXG4gICAgICAgIGlzQm90OiBmYWxzZSxcbiAgICAgIH07XG4gICAgICB0aGlzLmNvbm5lY3RlZCA9IHRydWU7XG4gICAgICB0aGlzLm9wcG9uZW50SXNCb3QgPSBmYWxzZTtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uUm9vbUpvaW5lZD8uKHRoaXMucm9vbUNvZGUsIDIsIHRoaXMub3Bwb25lbnQpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIC8vIElnbm9yZSByb29tLXNjb3BlZCBtZXNzYWdlcyBmcm9tIG90aGVyIHJvb21zXG4gICAgaWYgKHRoaXMucm9vbUNvZGUgJiYgbXNnLnJvb21Db2RlICYmIG1zZy5yb29tQ29kZSAhPT0gdGhpcy5yb29tQ29kZSkgcmV0dXJuO1xuXG4gICAgaWYgKHR5cGUgPT09ICdyb29tX3JlYWR5Jykge1xuICAgICAgdGhpcy5vcHBvbmVudFJlYWR5ID0gQm9vbGVhbihtc2cucmVhZHkpO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25PcHBvbmVudFJlYWR5Py4odGhpcy5vcHBvbmVudFJlYWR5KTtcbiAgICAgIHRoaXMuY2hlY2tTdGFydFByaXZhdGVNYXRjaCgpO1xuICAgIH0gZWxzZSBpZiAodHlwZSA9PT0gJ3N0cmlrZXJfbW92ZScpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uUmVtb3RlU3RyaWtlck1vdmU/LihOdW1iZXIobXNnLngpKTtcbiAgICB9IGVsc2UgaWYgKHR5cGUgPT09ICdzaG90JyAmJiBtc2cuc2hvdCkge1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25SZW1vdGVTaG90Py4obXNnLnNob3QgYXMgU2hvdFBhY2tldCk7XG4gICAgfSBlbHNlIGlmICh0eXBlID09PSAnc3RhdGVfc3luYycgJiYgbXNnLnN5bmMpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uU3RhdGVTeW5jPy4obXNnLnN5bmMgYXMgU3RhdGVTeW5jUGFja2V0KTtcbiAgICB9IGVsc2UgaWYgKHR5cGUgPT09ICdjaGF0Jykge1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25DaGF0Py4oKG1zZy5zZW5kZXIgYXMgUGxheWVySWQpIHx8IDIsIFN0cmluZyhtc2cudGV4dCB8fCAnJykpO1xuICAgIH0gZWxzZSBpZiAodHlwZSA9PT0gJ3ZvaWNlX3NpZ25hbCcgJiYgbXNnLnBheWxvYWQpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uVm9pY2VTaWduYWw/Lihtc2cucGF5bG9hZCBhcyBWb2ljZVNpZ25hbFBheWxvYWQpO1xuICAgIH0gZWxzZSBpZiAodHlwZSA9PT0gJ3JlbWF0Y2hfcmVxdWVzdCcpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uUmVtYXRjaFJlcXVlc3Q/LigpO1xuICAgIH0gZWxzZSBpZiAodHlwZSA9PT0gJ3JlbWF0Y2hfYWNjZXB0Jykge1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25SZW1hdGNoU3RhcnQ/LigpO1xuICAgIH0gZWxzZSBpZiAodHlwZSA9PT0gJ3Jvb21fbGVhdmUnKSB7XG4gICAgICB0aGlzLmNvbm5lY3RlZCA9IGZhbHNlO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25PcHBvbmVudExlZnQ/LigpO1xuICAgIH1cbiAgfVxufVxuIiwgImltcG9ydCB7IGdldENvaW5TZXREZWYsIGdldFN0cmlrZXJEZWYgfSBmcm9tICcuL2Nvc21ldGljcyc7XG5pbXBvcnQgeyBDYXJyb21QaHlzaWNzV29ybGQsIGdldFBvY2tldHMgfSBmcm9tICcuL3BoeXNpY3MnO1xuaW1wb3J0IHsgQWltU3RhdGUsIENvaW5TZXRJZCwgUGllY2UsIFBsYXllcklkLCBTdHJpa2VyU2tpbiB9IGZyb20gJy4vdHlwZXMnO1xuXG5pbnRlcmZhY2UgUGFydGljbGUge1xuICB4OiBudW1iZXI7IC8vIG5vcm1hbGl6ZWQgYm9hcmQgY29vcmRzICgwLi4xKVxuICB5OiBudW1iZXI7XG4gIHZ4OiBudW1iZXI7XG4gIHZ5OiBudW1iZXI7XG4gIGxpZmU6IG51bWJlcjtcbiAgbWF4TGlmZTogbnVtYmVyO1xuICBzaXplOiBudW1iZXI7XG4gIGNvbG9yOiBzdHJpbmc7XG4gIGtpbmQ6ICdzcGFyaycgfCAnZHVzdCcgfCAncmluZycgfCAncGV0YWwnO1xufVxuXG5pbnRlcmZhY2UgVHJhaWxQb2ludCB7XG4gIHg6IG51bWJlcjtcbiAgeTogbnVtYmVyO1xuICBsaWZlOiBudW1iZXI7XG4gIG1heExpZmU6IG51bWJlcjtcbiAgY29sb3I6IHN0cmluZztcbiAgc2l6ZTogbnVtYmVyO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIEJvYXJkTGF5b3V0IHtcbiAgY2FudmFzVzogbnVtYmVyO1xuICBjYW52YXNIOiBudW1iZXI7XG4gIGRwcjogbnVtYmVyO1xuICBvdXRlclg6IG51bWJlcjtcbiAgb3V0ZXJZOiBudW1iZXI7XG4gIG91dGVyU2l6ZTogbnVtYmVyO1xuICBmcmFtZVdpZHRoOiBudW1iZXI7XG4gIHBsYXlYOiBudW1iZXI7XG4gIHBsYXlZOiBudW1iZXI7XG4gIHBsYXlTaXplOiBudW1iZXI7XG59XG5cbmV4cG9ydCBjbGFzcyBDYXJyb21SZW5kZXJlciB7XG4gIHByaXZhdGUgY2FudmFzOiBIVE1MQ2FudmFzRWxlbWVudDtcbiAgcHJpdmF0ZSBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRDtcbiAgcHJpdmF0ZSB3b29kSW1nOiBIVE1MSW1hZ2VFbGVtZW50IHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgd29vZExvYWRlZCA9IGZhbHNlO1xuXG4gIHByaXZhdGUgYm9hcmRDYWNoZTogSFRNTENhbnZhc0VsZW1lbnQgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBjYWNoZWRQbGF5U2l6ZSA9IDA7XG4gIHByaXZhdGUgY2FjaGVkRHByID0gMDtcblxuICBwdWJsaWMgbGF5b3V0OiBCb2FyZExheW91dCA9IHtcbiAgICBjYW52YXNXOiA2MDAsXG4gICAgY2FudmFzSDogNjAwLFxuICAgIGRwcjogMSxcbiAgICBvdXRlclg6IDAsXG4gICAgb3V0ZXJZOiAwLFxuICAgIG91dGVyU2l6ZTogNjAwLFxuICAgIGZyYW1lV2lkdGg6IDMwLFxuICAgIHBsYXlYOiAzMCxcbiAgICBwbGF5WTogMzAsXG4gICAgcGxheVNpemU6IDU0MCxcbiAgfTtcblxuICBwcml2YXRlIHBhcnRpY2xlczogUGFydGljbGVbXSA9IFtdO1xuICBwcml2YXRlIHRyYWlsOiBUcmFpbFBvaW50W10gPSBbXTtcbiAgcHJpdmF0ZSB0cmFpbEVtaXRBY2N1bSA9IDA7XG4gIHByaXZhdGUgdGltZSA9IDA7XG5cbiAgY29uc3RydWN0b3IoY2FudmFzOiBIVE1MQ2FudmFzRWxlbWVudCkge1xuICAgIHRoaXMuY2FudmFzID0gY2FudmFzO1xuICAgIGNvbnN0IGN0eCA9IGNhbnZhcy5nZXRDb250ZXh0KCcyZCcpO1xuICAgIGlmICghY3R4KSB0aHJvdyBuZXcgRXJyb3IoJzJEIGNhbnZhcyBjb250ZXh0IHVuYXZhaWxhYmxlJyk7XG4gICAgdGhpcy5jdHggPSBjdHg7XG5cbiAgICBjb25zdCBpbWcgPSBuZXcgSW1hZ2UoKTtcbiAgICBpbWcuc3JjID0gJ2Fzc2V0cy9ib2FyZF93b29kLnBuZyc7XG4gICAgaW1nLm9ubG9hZCA9ICgpID0+IHtcbiAgICAgIHRoaXMud29vZEltZyA9IGltZztcbiAgICAgIHRoaXMud29vZExvYWRlZCA9IHRydWU7XG4gICAgICB0aGlzLmJvYXJkQ2FjaGUgPSBudWxsO1xuICAgIH07XG4gIH1cblxuICBwdWJsaWMgcmVzaXplKGNzc1c6IG51bWJlciwgY3NzSDogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3QgZHByID0gTWF0aC5taW4od2luZG93LmRldmljZVBpeGVsUmF0aW8gfHwgMSwgMik7XG4gICAgY29uc3QgdyA9IE1hdGgubWF4KDE4MCwgTWF0aC5mbG9vcihjc3NXKSk7XG4gICAgY29uc3QgaCA9IE1hdGgubWF4KDE4MCwgTWF0aC5mbG9vcihjc3NIKSk7XG5cbiAgICB0aGlzLmNhbnZhcy53aWR0aCA9IE1hdGgucm91bmQodyAqIGRwcik7XG4gICAgdGhpcy5jYW52YXMuaGVpZ2h0ID0gTWF0aC5yb3VuZChoICogZHByKTtcbiAgICB0aGlzLmNhbnZhcy5zdHlsZS53aWR0aCA9IGAke3d9cHhgO1xuICAgIHRoaXMuY2FudmFzLnN0eWxlLmhlaWdodCA9IGAke2h9cHhgO1xuXG4gICAgY29uc3QgcGFkID0gTWF0aC5tYXgoNiwgTWF0aC5taW4odywgaCkgKiAwLjAyKTtcbiAgICBjb25zdCBvdXRlclNpemUgPSBNYXRoLmZsb29yKE1hdGgubWluKHcsIGgpIC0gcGFkICogMik7XG4gICAgY29uc3Qgb3V0ZXJYID0gTWF0aC5mbG9vcigodyAtIG91dGVyU2l6ZSkgLyAyKTtcbiAgICBjb25zdCBvdXRlclkgPSBNYXRoLmZsb29yKChoIC0gb3V0ZXJTaXplKSAvIDIpO1xuICAgIGNvbnN0IGZyYW1lV2lkdGggPSBNYXRoLm1heCgxNCwgTWF0aC5yb3VuZChvdXRlclNpemUgKiAwLjA1MikpO1xuICAgIGNvbnN0IHBsYXlTaXplID0gb3V0ZXJTaXplIC0gZnJhbWVXaWR0aCAqIDI7XG4gICAgY29uc3QgcGxheVggPSBvdXRlclggKyBmcmFtZVdpZHRoO1xuICAgIGNvbnN0IHBsYXlZID0gb3V0ZXJZICsgZnJhbWVXaWR0aDtcblxuICAgIHRoaXMubGF5b3V0ID0ge1xuICAgICAgY2FudmFzVzogdyxcbiAgICAgIGNhbnZhc0g6IGgsXG4gICAgICBkcHIsXG4gICAgICBvdXRlclgsXG4gICAgICBvdXRlclksXG4gICAgICBvdXRlclNpemUsXG4gICAgICBmcmFtZVdpZHRoLFxuICAgICAgcGxheVgsXG4gICAgICBwbGF5WSxcbiAgICAgIHBsYXlTaXplLFxuICAgIH07XG5cbiAgICBpZiAodGhpcy5jYWNoZWRQbGF5U2l6ZSAhPT0gcGxheVNpemUgfHwgdGhpcy5jYWNoZWREcHIgIT09IGRwcikge1xuICAgICAgdGhpcy5ib2FyZENhY2hlID0gbnVsbDtcbiAgICB9XG4gIH1cblxuICBwdWJsaWMgY2xpZW50VG9Cb2FyZChjbGllbnRYOiBudW1iZXIsIGNsaWVudFk6IG51bWJlcik6IHsgeDogbnVtYmVyOyB5OiBudW1iZXIgfSB7XG4gICAgY29uc3QgcmVjdCA9IHRoaXMuY2FudmFzLmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpO1xuICAgIGNvbnN0IGxvY2FsWCA9IGNsaWVudFggLSByZWN0LmxlZnQ7XG4gICAgY29uc3QgbG9jYWxZID0gY2xpZW50WSAtIHJlY3QudG9wO1xuICAgIHJldHVybiB7XG4gICAgICB4OiAobG9jYWxYIC0gdGhpcy5sYXlvdXQucGxheVgpIC8gdGhpcy5sYXlvdXQucGxheVNpemUsXG4gICAgICB5OiAobG9jYWxZIC0gdGhpcy5sYXlvdXQucGxheVkpIC8gdGhpcy5sYXlvdXQucGxheVNpemUsXG4gICAgfTtcbiAgfVxuXG4gIHB1YmxpYyBzcGF3bkNvbGxpc2lvblBhcnRpY2xlcyhcbiAgICB4OiBudW1iZXIsXG4gICAgeTogbnVtYmVyLFxuICAgIHNwZWVkOiBudW1iZXIsXG4gICAga2luZDogJ2NvaW4tY29pbicgfCAnc3RyaWtlci1jb2luJyB8ICdjdXNoaW9uJ1xuICApOiB2b2lkIHtcbiAgICBjb25zdCBpbnRlbnNpdHkgPSBNYXRoLm1heCgwLjIyLCBNYXRoLm1pbigxLCBzcGVlZCAvIDEuNDUpKTtcbiAgICBjb25zdCBzcGFya0NvdW50ID0ga2luZCA9PT0gJ2N1c2hpb24nID8gTWF0aC5yb3VuZCgyICsgaW50ZW5zaXR5ICogMykgOiBNYXRoLnJvdW5kKDMgKyBpbnRlbnNpdHkgKiA2KTtcbiAgICBjb25zdCBkdXN0Q291bnQgPSBNYXRoLnJvdW5kKDIgKyBpbnRlbnNpdHkgKiA0KTtcblxuICAgIGNvbnN0IHNwYXJrQ29sb3JzID1cbiAgICAgIGtpbmQgPT09ICdzdHJpa2VyLWNvaW4nXG4gICAgICAgID8gWycjZmZmOWVjJywgJyNmZmQ3ODInLCAnI2ZmYjZjOSddXG4gICAgICAgIDoga2luZCA9PT0gJ2NvaW4tY29pbidcbiAgICAgICAgICA/IFsnI2ZmZmRmNicsICcjZmZlNGE4JywgJyNmZmQxZGMnXVxuICAgICAgICAgIDogWycjZmZmM2UwJywgJyNmN2Q2ZDAnXTtcblxuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgc3BhcmtDb3VudDsgaSsrKSB7XG4gICAgICBjb25zdCBhID0gTWF0aC5yYW5kb20oKSAqIE1hdGguUEkgKiAyO1xuICAgICAgY29uc3Qgc3BkID0gKDAuMTEgKyBNYXRoLnJhbmRvbSgpICogMC4yNikgKiBpbnRlbnNpdHk7XG4gICAgICB0aGlzLnBhcnRpY2xlcy5wdXNoKHtcbiAgICAgICAgeCxcbiAgICAgICAgeSxcbiAgICAgICAgdng6IE1hdGguY29zKGEpICogc3BkLFxuICAgICAgICB2eTogTWF0aC5zaW4oYSkgKiBzcGQsXG4gICAgICAgIGxpZmU6IDAsXG4gICAgICAgIG1heExpZmU6IDAuMTQgKyBNYXRoLnJhbmRvbSgpICogMC4xNCxcbiAgICAgICAgc2l6ZTogMS41ICsgTWF0aC5yYW5kb20oKSAqIDEuOCxcbiAgICAgICAgY29sb3I6IHNwYXJrQ29sb3JzW2kgJSBzcGFya0NvbG9ycy5sZW5ndGhdLFxuICAgICAgICBraW5kOiAnc3BhcmsnLFxuICAgICAgfSk7XG4gICAgfVxuXG4gICAgLy8gU29mdCBib3JpYy1wb3dkZXIgZHVzdCBwdWZmc1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgZHVzdENvdW50OyBpKyspIHtcbiAgICAgIGNvbnN0IGEgPSBNYXRoLnJhbmRvbSgpICogTWF0aC5QSSAqIDI7XG4gICAgICBjb25zdCBzcGQgPSAoMC4wMyArIE1hdGgucmFuZG9tKCkgKiAwLjA5KSAqIGludGVuc2l0eTtcbiAgICAgIHRoaXMucGFydGljbGVzLnB1c2goe1xuICAgICAgICB4OiB4ICsgKE1hdGgucmFuZG9tKCkgLSAwLjUpICogMC4wMTIsXG4gICAgICAgIHk6IHkgKyAoTWF0aC5yYW5kb20oKSAtIDAuNSkgKiAwLjAxMixcbiAgICAgICAgdng6IE1hdGguY29zKGEpICogc3BkLFxuICAgICAgICB2eTogTWF0aC5zaW4oYSkgKiBzcGQsXG4gICAgICAgIGxpZmU6IDAsXG4gICAgICAgIG1heExpZmU6IDAuMjIgKyBNYXRoLnJhbmRvbSgpICogMC4xOCxcbiAgICAgICAgc2l6ZTogMi4yICsgTWF0aC5yYW5kb20oKSAqIDMuNCxcbiAgICAgICAgY29sb3I6ICdyZ2JhKDI1NSwgMjUwLCAyNDUsIDAuNjUpJyxcbiAgICAgICAga2luZDogJ2R1c3QnLFxuICAgICAgfSk7XG4gICAgfVxuXG4gICAgaWYgKHRoaXMucGFydGljbGVzLmxlbmd0aCA+IDE1MCkge1xuICAgICAgdGhpcy5wYXJ0aWNsZXMuc3BsaWNlKDAsIHRoaXMucGFydGljbGVzLmxlbmd0aCAtIDE1MCk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHNwYXduUG9ja2V0Q2VsZWJyYXRpb24oeDogbnVtYmVyLCB5OiBudW1iZXIsIGlzUXVlZW46IGJvb2xlYW4sIGlzRm91bDogYm9vbGVhbik6IHZvaWQge1xuICAgIHRoaXMucGFydGljbGVzLnB1c2goe1xuICAgICAgeCxcbiAgICAgIHksXG4gICAgICB2eDogMCxcbiAgICAgIHZ5OiAwLFxuICAgICAgbGlmZTogMCxcbiAgICAgIG1heExpZmU6IGlzUXVlZW4gPyAwLjU1IDogMC4zOCxcbiAgICAgIHNpemU6IGlzUXVlZW4gPyAwLjA5MiA6IDAuMDY4LFxuICAgICAgY29sb3I6IGlzUXVlZW4gPyAnI2ZmNTQ3OCcgOiBpc0ZvdWwgPyAnI2Q5NmM3OCcgOiAnI2YzYzY2OScsXG4gICAgICBraW5kOiAncmluZycsXG4gICAgfSk7XG5cbiAgICBjb25zdCBjb3VudCA9IGlzUXVlZW4gPyAxOCA6IGlzRm91bCA/IDggOiAxMTtcbiAgICBjb25zdCBjb2xvcnMgPSBpc1F1ZWVuXG4gICAgICA/IFsnI2ZmNmI4YicsICcjZmZlMDgyJywgJyNmZmQxZGMnLCAnI2ZmZmZmZiddXG4gICAgICA6IGlzRm91bFxuICAgICAgICA/IFsnI2UwN2E4NCcsICcjYjg0YzVjJ11cbiAgICAgICAgOiBbJyNmZmQ5ODAnLCAnI2ZmYjdjOCcsICcjZmZmZmZmJ107XG5cbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IGNvdW50OyBpKyspIHtcbiAgICAgIGNvbnN0IGEgPSAoaSAvIGNvdW50KSAqIE1hdGguUEkgKiAyICsgKE1hdGgucmFuZG9tKCkgLSAwLjUpICogMC4yNTtcbiAgICAgIGNvbnN0IHNwZCA9IDAuMDggKyBNYXRoLnJhbmRvbSgpICogKGlzUXVlZW4gPyAwLjI4IDogMC4xOCk7XG4gICAgICB0aGlzLnBhcnRpY2xlcy5wdXNoKHtcbiAgICAgICAgeCxcbiAgICAgICAgeSxcbiAgICAgICAgdng6IE1hdGguY29zKGEpICogc3BkLFxuICAgICAgICB2eTogTWF0aC5zaW4oYSkgKiBzcGQsXG4gICAgICAgIGxpZmU6IDAsXG4gICAgICAgIG1heExpZmU6IDAuMzQgKyBNYXRoLnJhbmRvbSgpICogMC4yMixcbiAgICAgICAgc2l6ZTogaXNRdWVlbiA/IDMuMiArIE1hdGgucmFuZG9tKCkgKiAyLjIgOiAyLjEgKyBNYXRoLnJhbmRvbSgpICogMS44LFxuICAgICAgICBjb2xvcjogY29sb3JzW2kgJSBjb2xvcnMubGVuZ3RoXSxcbiAgICAgICAga2luZDogaXNRdWVlbiAmJiBpICUgMiA9PT0gMCA/ICdwZXRhbCcgOiAnc3BhcmsnLFxuICAgICAgfSk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIGVtaXRTdHJpa2VyVHJhaWwoeDogbnVtYmVyLCB5OiBudW1iZXIsIHNwZWVkOiBudW1iZXIsIHNraW46IFN0cmlrZXJTa2luLCBkdDogbnVtYmVyKTogdm9pZCB7XG4gICAgaWYgKHNwZWVkIDwgMC4yMikgcmV0dXJuO1xuICAgIHRoaXMudHJhaWxFbWl0QWNjdW0gKz0gZHQ7XG4gICAgaWYgKHRoaXMudHJhaWxFbWl0QWNjdW0gPCAwLjAxNCkgcmV0dXJuO1xuICAgIHRoaXMudHJhaWxFbWl0QWNjdW0gPSAwO1xuXG4gICAgY29uc3QgZGVmID0gZ2V0U3RyaWtlckRlZihza2luKTtcbiAgICBjb25zdCBjb2xvcnMgPSBkZWYucGFsZXR0ZS50cmFpbDtcbiAgICBjb25zdCBpbnRlbnNpdHkgPSBNYXRoLm1pbigxLCBzcGVlZCAvIDEuOCk7XG4gICAgdGhpcy50cmFpbC5wdXNoKHtcbiAgICAgIHg6IHggKyAoTWF0aC5yYW5kb20oKSAtIDAuNSkgKiAwLjAxMixcbiAgICAgIHk6IHkgKyAoTWF0aC5yYW5kb20oKSAtIDAuNSkgKiAwLjAxMixcbiAgICAgIGxpZmU6IDAsXG4gICAgICBtYXhMaWZlOiAwLjIyICsgaW50ZW5zaXR5ICogMC4xNCxcbiAgICAgIGNvbG9yOiBjb2xvcnNbTWF0aC5mbG9vcihNYXRoLnJhbmRvbSgpICogY29sb3JzLmxlbmd0aCldLFxuICAgICAgc2l6ZTogMC4wMTQgKyBpbnRlbnNpdHkgKiAwLjAxOCxcbiAgICB9KTtcbiAgICBpZiAodGhpcy50cmFpbC5sZW5ndGggPiA0OCkge1xuICAgICAgdGhpcy50cmFpbC5zcGxpY2UoMCwgdGhpcy50cmFpbC5sZW5ndGggLSA0OCk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHVwZGF0ZVBhcnRpY2xlcyhkdDogbnVtYmVyKTogdm9pZCB7XG4gICAgdGhpcy50aW1lICs9IGR0O1xuICAgIGZvciAobGV0IGkgPSB0aGlzLnBhcnRpY2xlcy5sZW5ndGggLSAxOyBpID49IDA7IGktLSkge1xuICAgICAgY29uc3QgcCA9IHRoaXMucGFydGljbGVzW2ldO1xuICAgICAgcC5saWZlICs9IGR0O1xuICAgICAgaWYgKHAubGlmZSA+PSBwLm1heExpZmUpIHtcbiAgICAgICAgdGhpcy5wYXJ0aWNsZXMuc3BsaWNlKGksIDEpO1xuICAgICAgICBjb250aW51ZTtcbiAgICAgIH1cbiAgICAgIHAueCArPSBwLnZ4ICogZHQ7XG4gICAgICBwLnkgKz0gcC52eSAqIGR0O1xuICAgICAgY29uc3QgZHJhZyA9IHAua2luZCA9PT0gJ2R1c3QnIHx8IHAua2luZCA9PT0gJ3BldGFsJyA/IDAuOTEgOiAwLjkzO1xuICAgICAgcC52eCAqPSBkcmFnO1xuICAgICAgcC52eSAqPSBkcmFnO1xuICAgIH1cblxuICAgIGZvciAobGV0IGkgPSB0aGlzLnRyYWlsLmxlbmd0aCAtIDE7IGkgPj0gMDsgaS0tKSB7XG4gICAgICBjb25zdCB0ID0gdGhpcy50cmFpbFtpXTtcbiAgICAgIHQubGlmZSArPSBkdDtcbiAgICAgIGlmICh0LmxpZmUgPj0gdC5tYXhMaWZlKSB7XG4gICAgICAgIHRoaXMudHJhaWwuc3BsaWNlKGksIDEpO1xuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgZHJhd1Nha3VyYUZsb3dlcihcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICBjeDogbnVtYmVyLFxuICAgIGN5OiBudW1iZXIsXG4gICAgcjogbnVtYmVyLFxuICAgIHBldGFsQ29sb3I6IHN0cmluZyxcbiAgICBzdHJva2VDb2xvcjogc3RyaW5nLFxuICAgIGNlbnRlckNvbG9yID0gJyNmNWM3NjgnXG4gICk6IHZvaWQge1xuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4LnRyYW5zbGF0ZShjeCwgY3kpO1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgNTsgaSsrKSB7XG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgY3R4LnJvdGF0ZSgoaSAqIE1hdGguUEkgKiAyKSAvIDUgLSBNYXRoLlBJIC8gMik7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHgubW92ZVRvKDAsIDApO1xuICAgICAgY3R4LnF1YWRyYXRpY0N1cnZlVG8oLXIgKiAwLjQyLCAtciAqIDAuNTgsIC1yICogMC4xNCwgLXIgKiAwLjk2KTtcbiAgICAgIGN0eC5saW5lVG8oMCwgLXIgKiAwLjgpO1xuICAgICAgY3R4LmxpbmVUbyhyICogMC4xNCwgLXIgKiAwLjk2KTtcbiAgICAgIGN0eC5xdWFkcmF0aWNDdXJ2ZVRvKHIgKiAwLjQyLCAtciAqIDAuNTgsIDAsIDApO1xuICAgICAgY3R4LmNsb3NlUGF0aCgpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9IHBldGFsQ29sb3I7XG4gICAgICBjdHguZmlsbCgpO1xuICAgICAgaWYgKHN0cm9rZUNvbG9yKSB7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IHN0cm9rZUNvbG9yO1xuICAgICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMC42NSwgciAqIDAuMDgpO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICB9XG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH1cbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4LmFyYygwLCAwLCByICogMC4yLCAwLCBNYXRoLlBJICogMik7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGNlbnRlckNvbG9yO1xuICAgIGN0eC5maWxsKCk7XG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgYnVpbGRCb2FyZENhY2hlKHdvcmxkOiBDYXJyb21QaHlzaWNzV29ybGQpOiB2b2lkIHtcbiAgICBjb25zdCB7IG91dGVyU2l6ZSwgZnJhbWVXaWR0aCwgcGxheVNpemUsIGRwciB9ID0gdGhpcy5sYXlvdXQ7XG4gICAgY29uc3QgYyA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2NhbnZhcycpO1xuICAgIGMud2lkdGggPSBNYXRoLnJvdW5kKG91dGVyU2l6ZSAqIGRwcik7XG4gICAgYy5oZWlnaHQgPSBNYXRoLnJvdW5kKG91dGVyU2l6ZSAqIGRwcik7XG4gICAgY29uc3QgY3R4ID0gYy5nZXRDb250ZXh0KCcyZCcpO1xuICAgIGlmICghY3R4KSByZXR1cm47XG5cbiAgICBjdHguc2NhbGUoZHByLCBkcHIpO1xuXG4gICAgY29uc3Qgck91dGVyID0gTWF0aC5yb3VuZChvdXRlclNpemUgKiAwLjA1Nik7XG4gICAgY29uc3QgcklubmVyID0gTWF0aC5yb3VuZChwbGF5U2l6ZSAqIDAuMDI4KTtcblxuICAgIC8vIDEuIFBhc3RlbCBSb3NlLVdvb2QgRnJhbWUgd2l0aCBCcnVzaGVkIEdvbGQgQ29ybmVyIFBvY2tldCBHdWFyZHNcbiAgICB0aGlzLmRyYXdTYWt1cmFGcmFtZShjdHgsIG91dGVyU2l6ZSwgZnJhbWVXaWR0aCwgck91dGVyLCBySW5uZXIpO1xuXG4gICAgLy8gMi4gTGlnaHQgQ3JlYW15IEJpcmNoIC8gTWFwbGUgV29vZCBQbGF5aW5nIFN1cmZhY2VcbiAgICBjdHguc2F2ZSgpO1xuICAgIHRoaXMucm91bmRSZWN0UGF0aChjdHgsIGZyYW1lV2lkdGgsIGZyYW1lV2lkdGgsIHBsYXlTaXplLCBwbGF5U2l6ZSwgcklubmVyKTtcbiAgICBjdHguY2xpcCgpO1xuXG4gICAgY29uc3QgbWFwbGVCYXNlID0gY3R4LmNyZWF0ZVJhZGlhbEdyYWRpZW50KFxuICAgICAgZnJhbWVXaWR0aCArIHBsYXlTaXplICogMC41LFxuICAgICAgZnJhbWVXaWR0aCArIHBsYXlTaXplICogMC40OCxcbiAgICAgIHBsYXlTaXplICogMC4wNSxcbiAgICAgIGZyYW1lV2lkdGggKyBwbGF5U2l6ZSAqIDAuNSxcbiAgICAgIGZyYW1lV2lkdGggKyBwbGF5U2l6ZSAqIDAuNSxcbiAgICAgIHBsYXlTaXplICogMC43NlxuICAgICk7XG4gICAgbWFwbGVCYXNlLmFkZENvbG9yU3RvcCgwLCAnI2ZhZWNkOScpO1xuICAgIG1hcGxlQmFzZS5hZGRDb2xvclN0b3AoMC41NSwgJyNmMmRkYzMnKTtcbiAgICBtYXBsZUJhc2UuYWRkQ29sb3JTdG9wKDEsICcjZTZjYWE4Jyk7XG4gICAgY3R4LmZpbGxTdHlsZSA9IG1hcGxlQmFzZTtcbiAgICBjdHguZmlsbFJlY3QoZnJhbWVXaWR0aCwgZnJhbWVXaWR0aCwgcGxheVNpemUsIHBsYXlTaXplKTtcblxuICAgIGlmICh0aGlzLndvb2RMb2FkZWQgJiYgdGhpcy53b29kSW1nKSB7XG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgY3R4Lmdsb2JhbEFscGhhID0gMC4yODtcbiAgICAgIGN0eC50cmFuc2xhdGUoZnJhbWVXaWR0aCArIHBsYXlTaXplIC8gMiwgZnJhbWVXaWR0aCArIHBsYXlTaXplIC8gMik7XG4gICAgICBjdHgucm90YXRlKE1hdGguUEkgLyAyKTtcbiAgICAgIGN0eC5kcmF3SW1hZ2UodGhpcy53b29kSW1nLCAtcGxheVNpemUgLyAyLCAtcGxheVNpemUgLyAyLCBwbGF5U2l6ZSwgcGxheVNpemUpO1xuICAgICAgY3R4LnJlc3RvcmUoKTtcblxuICAgICAgLy8gU29mdCB3YXJtIGNyZWFtLWJpcmNoIGx1bWlub3NpdHkgdmVpbFxuICAgICAgY29uc3QgdmVpbCA9IGN0eC5jcmVhdGVSYWRpYWxHcmFkaWVudChcbiAgICAgICAgZnJhbWVXaWR0aCArIHBsYXlTaXplICogMC41LFxuICAgICAgICBmcmFtZVdpZHRoICsgcGxheVNpemUgKiAwLjQ2LFxuICAgICAgICBwbGF5U2l6ZSAqIDAuMDUsXG4gICAgICAgIGZyYW1lV2lkdGggKyBwbGF5U2l6ZSAqIDAuNSxcbiAgICAgICAgZnJhbWVXaWR0aCArIHBsYXlTaXplICogMC41LFxuICAgICAgICBwbGF5U2l6ZSAqIDAuNzJcbiAgICAgICk7XG4gICAgICB2ZWlsLmFkZENvbG9yU3RvcCgwLCAncmdiYSgyNTUsIDI1MCwgMjQwLCAwLjM0KScpO1xuICAgICAgdmVpbC5hZGRDb2xvclN0b3AoMC43LCAncmdiYSgyNDgsIDIyNCwgMTk4LCAwLjEyKScpO1xuICAgICAgdmVpbC5hZGRDb2xvclN0b3AoMSwgJ3JnYmEoMTk2LCAxNDQsIDExNCwgMC4xNCknKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSB2ZWlsO1xuICAgICAgY3R4LmZpbGxSZWN0KGZyYW1lV2lkdGgsIGZyYW1lV2lkdGgsIHBsYXlTaXplLCBwbGF5U2l6ZSk7XG4gICAgfVxuXG4gICAgLy8gMy4gUGFzdGVsIFJvc2UtR29sZCAmIFNha3VyYSBDYXJyb20gTWFya2luZ3NcbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC50cmFuc2xhdGUoZnJhbWVXaWR0aCwgZnJhbWVXaWR0aCk7XG4gICAgdGhpcy5kcmF3Qm9hcmRNYXJraW5ncyhjdHgsIHBsYXlTaXplLCB3b3JsZCk7XG4gICAgY3R4LnJlc3RvcmUoKTtcblxuICAgIC8vIDQuIFNvZnQgUmVjZXNzZWQgSW5uZXIgQmV2ZWwgU2hhZG93XG4gICAgY3R4LnNhdmUoKTtcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAncmdiYSgxMzgsIDg2LCA3OCwgMC4yNSknO1xuICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCg1LCBwbGF5U2l6ZSAqIDAuMDE1KTtcbiAgICB0aGlzLnJvdW5kUmVjdFBhdGgoY3R4LCBmcmFtZVdpZHRoIC0gMSwgZnJhbWVXaWR0aCAtIDEsIHBsYXlTaXplICsgMiwgcGxheVNpemUgKyAyLCBySW5uZXIgKyAxKTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAncmdiYSgxNTQsIDk2LCA5MiwgMC40OCknO1xuICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLjgsIHBsYXlTaXplICogMC4wMDQpO1xuICAgIHRoaXMucm91bmRSZWN0UGF0aChjdHgsIGZyYW1lV2lkdGgsIGZyYW1lV2lkdGgsIHBsYXlTaXplLCBwbGF5U2l6ZSwgcklubmVyKTtcbiAgICBjdHguc3Ryb2tlKCk7XG4gICAgY3R4LnJlc3RvcmUoKTtcblxuICAgIC8vIDUuIENvcm5lciBQb2NrZXRzIChWZWx2ZXQgTWF1dmUtUGx1bSBJbnRlcmlvciB3aXRoIFJvc2UtR29sZCBSaW0pXG4gICAgY29uc3QgcG9ja2V0cyA9IGdldFBvY2tldHMod29ybGQuY2ZnKTtcbiAgICBjb25zdCBwciA9IHdvcmxkLmNmZy5wb2NrZXRWaXN1YWxSYWRpdXMgKiBwbGF5U2l6ZTtcblxuICAgIGZvciAoY29uc3QgcGsgb2YgcG9ja2V0cykge1xuICAgICAgY29uc3QgcHggPSBmcmFtZVdpZHRoICsgcGsueCAqIHBsYXlTaXplO1xuICAgICAgY29uc3QgcHkgPSBmcmFtZVdpZHRoICsgcGsueSAqIHBsYXlTaXplO1xuXG4gICAgICAvLyBTb2Z0IHJvc2UtcGluayAmIGdvbGQgY2hhbWZlcmVkIHJpbVxuICAgICAgY29uc3Qgb3V0ZXJSaW0gPSBjdHguY3JlYXRlTGluZWFyR3JhZGllbnQocHggLSBwciwgcHkgLSBwciwgcHggKyBwciwgcHkgKyBwcik7XG4gICAgICBvdXRlclJpbS5hZGRDb2xvclN0b3AoMCwgJyNjNzhjOGInKTtcbiAgICAgIG91dGVyUmltLmFkZENvbG9yU3RvcCgwLjUsICcjZjJjOGM0Jyk7XG4gICAgICBvdXRlclJpbS5hZGRDb2xvclN0b3AoMSwgJyNmZmYxZTAnKTtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMocHgsIHB5LCBwciArIDIuNSwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9IG91dGVyUmltO1xuICAgICAgY3R4LmZpbGwoKTtcblxuICAgICAgLy8gRGVlcCB2ZWx2ZXQgcGx1bS1icm93biBwb2NrZXQgd2VsbFxuICAgICAgY29uc3QgaG9sZUdyYWQgPSBjdHguY3JlYXRlUmFkaWFsR3JhZGllbnQoXG4gICAgICAgIHB4ICsgcHIgKiAwLjE0LFxuICAgICAgICBweSArIHByICogMC4xNCxcbiAgICAgICAgcHIgKiAwLjA4LFxuICAgICAgICBweCxcbiAgICAgICAgcHksXG4gICAgICAgIHByXG4gICAgICApO1xuICAgICAgaG9sZUdyYWQuYWRkQ29sb3JTdG9wKDAsICcjM2UyMzI5Jyk7XG4gICAgICBob2xlR3JhZC5hZGRDb2xvclN0b3AoMC42OCwgJyM1YTM2M2UnKTtcbiAgICAgIGhvbGVHcmFkLmFkZENvbG9yU3RvcCgwLjkyLCAnIzdkNGU1OCcpO1xuICAgICAgaG9sZUdyYWQuYWRkQ29sb3JTdG9wKDEsICcjOWM2ODcyJyk7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHguYXJjKHB4LCBweSwgcHIsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBob2xlR3JhZDtcbiAgICAgIGN0eC5maWxsKCk7XG5cbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMocHgsIHB5LCBwciAtIDAuOCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJ3JnYmEoNDgsIDIyLCAyOCwgMC42NSknO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IDEuNjtcbiAgICAgIGN0eC5zdHJva2UoKTtcbiAgICB9XG5cbiAgICBjdHgucmVzdG9yZSgpO1xuXG4gICAgdGhpcy5ib2FyZENhY2hlID0gYztcbiAgICB0aGlzLmNhY2hlZFBsYXlTaXplID0gcGxheVNpemU7XG4gICAgdGhpcy5jYWNoZWREcHIgPSBkcHI7XG4gIH1cblxuICBwcml2YXRlIGRyYXdTYWt1cmFGcmFtZShcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICBTOiBudW1iZXIsXG4gICAgZnc6IG51bWJlcixcbiAgICByT3V0ZXI6IG51bWJlcixcbiAgICBySW5uZXI6IG51bWJlclxuICApOiB2b2lkIHtcbiAgICBjdHguc2F2ZSgpO1xuICAgIHRoaXMucm91bmRSZWN0UGF0aChjdHgsIDAsIDAsIFMsIFMsIHJPdXRlcik7XG4gICAgY3R4LmNsaXAoKTtcblxuICAgIC8vIFNvZnQgcGFzdGVsIHJvc2Utd29vZCBmcmFtZSBiYXNlIGdyYWRpZW50XG4gICAgY29uc3QgZnJhbWVHcmFkID0gY3R4LmNyZWF0ZUxpbmVhckdyYWRpZW50KDAsIDAsIFMsIFMpO1xuICAgIGZyYW1lR3JhZC5hZGRDb2xvclN0b3AoMCwgJyNmM2QwY2EnKTtcbiAgICBmcmFtZUdyYWQuYWRkQ29sb3JTdG9wKDAuMzUsICcjZThiYWI0Jyk7XG4gICAgZnJhbWVHcmFkLmFkZENvbG9yU3RvcCgwLjcsICcjZGZhOGE0Jyk7XG4gICAgZnJhbWVHcmFkLmFkZENvbG9yU3RvcCgxLCAnI2NmYTA5ZCcpO1xuICAgIGN0eC5maWxsU3R5bGUgPSBmcmFtZUdyYWQ7XG4gICAgY3R4LmZpbGxSZWN0KDAsIDAsIFMsIFMpO1xuXG4gICAgLy8gU3VidGxlIGJydXNoZWQgdG9wLWxlZnQgd29vZCBiZXZlbCBoaWdobGlnaHRcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAncmdiYSgyNTUsIDI0OCwgMjQ0LCAwLjcyKSc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDIsIGZ3ICogMC4xNik7XG4gICAgdGhpcy5yb3VuZFJlY3RQYXRoKGN0eCwgZncgKiAwLjIsIGZ3ICogMC4yLCBTIC0gZncgKiAwLjQsIFMgLSBmdyAqIDAuNCwgTWF0aC5tYXgoNiwgck91dGVyIC0gZncgKiAwLjE4KSk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgLy8gRGVsaWNhdGUgcm9zZS1nb2xkIHBpbnN0cmlwZSAmIHNha3VyYSBmbG9yYWwgb3JuYW1lbnQgYWxvbmcgZWFjaCBvZiB0aGUgNCBzaWRlc1xuICAgIGNvbnN0IG1pZCA9IFMgLyAyO1xuICAgIGNvbnN0IGRyYXdTaWRlVHJpbSA9IChyb3Q6IG51bWJlcikgPT4ge1xuICAgICAgY3R4LnNhdmUoKTtcbiAgICAgIGN0eC50cmFuc2xhdGUobWlkLCBtaWQpO1xuICAgICAgY3R4LnJvdGF0ZShyb3QpO1xuICAgICAgY3R4LnRyYW5zbGF0ZSgtbWlkLCAtbWlkKTtcblxuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJ3JnYmEoMTgyLCAxMjIsIDExNCwgMC42NSknO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEsIGZ3ICogMC4wNTUpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4Lm1vdmVUbyhTICogMC4yLCBmdyAqIDAuNSk7XG4gICAgICBjdHgubGluZVRvKFMgKiAwLjQ0LCBmdyAqIDAuNSk7XG4gICAgICBjdHgubW92ZVRvKFMgKiAwLjU2LCBmdyAqIDAuNSk7XG4gICAgICBjdHgubGluZVRvKFMgKiAwLjgsIGZ3ICogMC41KTtcbiAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgLy8gQ2VudGVyIGV0Y2hlZCBzYWt1cmEgZmxvd2VyIG9uIGZyYW1lIGVkZ2VcbiAgICAgIHRoaXMuZHJhd1Nha3VyYUZsb3dlcihjdHgsIG1pZCwgZncgKiAwLjUsIGZ3ICogMC4zNCwgJyNmZGU4ZTQnLCAnI2M5ODg4NCcsICcjZjRjODZhJyk7XG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH07XG5cbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IDQ7IGkrKykge1xuICAgICAgZHJhd1NpZGVUcmltKChpICogTWF0aC5QSSkgLyAyKTtcbiAgICB9XG5cbiAgICAvLyBCcnVzaGVkIFBhc3RlbC1Hb2xkIENvcm5lciBQb2NrZXQgR3VhcmRzIChMLXNoYXBlZCByb3VuZGVkIGJyYXNzL2dvbGQgY2FwcylcbiAgICBjb25zdCBndWFyZExlbiA9IFMgKiAwLjE0ODtcbiAgICBjb25zdCBkcmF3Q29ybmVyR3VhcmQgPSAocm90OiBudW1iZXIpID0+IHtcbiAgICAgIGN0eC5zYXZlKCk7XG4gICAgICBjdHgudHJhbnNsYXRlKG1pZCwgbWlkKTtcbiAgICAgIGN0eC5yb3RhdGUocm90KTtcbiAgICAgIGN0eC50cmFuc2xhdGUoLW1pZCwgLW1pZCk7XG5cbiAgICAgIGNvbnN0IGcgPSBjdHguY3JlYXRlTGluZWFyR3JhZGllbnQoMCwgMCwgZ3VhcmRMZW4sIGd1YXJkTGVuKTtcbiAgICAgIGcuYWRkQ29sb3JTdG9wKDAsICcjZmZmMmMyJyk7XG4gICAgICBnLmFkZENvbG9yU3RvcCgwLjQ1LCAnI2YyY2Q3YycpO1xuICAgICAgZy5hZGRDb2xvclN0b3AoMSwgJyNkNGEzNTQnKTtcblxuICAgICAgY3R4LmZpbGxTdHlsZSA9IGc7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSAnI2E4N2MzZSc7XG4gICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS4yLCBmdyAqIDAuMDYpO1xuXG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHgubW92ZVRvKDAsIDApO1xuICAgICAgY3R4LmxpbmVUbyhndWFyZExlbiwgMCk7XG4gICAgICBjdHgucXVhZHJhdGljQ3VydmVUbyhndWFyZExlbiwgZncgKiAwLjk1LCBndWFyZExlbiAtIGZ3ICogMC4zNSwgZncgKiAxLjA1KTtcbiAgICAgIGN0eC5saW5lVG8oZncgKiAxLjA1LCBmdyAqIDEuMDUpO1xuICAgICAgY3R4LmxpbmVUbyhmdyAqIDEuMDUsIGd1YXJkTGVuIC0gZncgKiAwLjM1KTtcbiAgICAgIGN0eC5xdWFkcmF0aWNDdXJ2ZVRvKGZ3ICogMC45NSwgZ3VhcmRMZW4sIDAsIGd1YXJkTGVuKTtcbiAgICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgIC8vIFRpbnkgZ29sZCBzYWt1cmEgZGV0YWlsIGluIHRoZSBjb3JuZXIgZ3VhcmRcbiAgICAgIHRoaXMuZHJhd1Nha3VyYUZsb3dlcihjdHgsIGZ3ICogMC41NCwgZncgKiAwLjU0LCBmdyAqIDAuMjgsICcjZmZmNWQ2JywgJyNiODg4NDInLCAnI2U4OWNhOCcpO1xuICAgICAgY3R4LnJlc3RvcmUoKTtcbiAgICB9O1xuXG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCA0OyBpKyspIHtcbiAgICAgIGRyYXdDb3JuZXJHdWFyZCgoaSAqIE1hdGguUEkpIC8gMik7XG4gICAgfVxuXG4gICAgLy8gQ3Jpc3Agb3V0ZXIgYm9yZGVyIGxpcFxuICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDE1MCwgOTYsIDkyLCAwLjYyKSc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDI7XG4gICAgdGhpcy5yb3VuZFJlY3RQYXRoKGN0eCwgMSwgMSwgUyAtIDIsIFMgLSAyLCByT3V0ZXIgLSAxKTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAvLyBJbm5lciByaW1cbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAncmdiYSgxNTYsIDEwMCwgOTIsIDAuNSknO1xuICAgIGN0eC5saW5lV2lkdGggPSAyO1xuICAgIHRoaXMucm91bmRSZWN0UGF0aChjdHgsIGZ3IC0gMSwgZncgLSAxLCBTIC0gZncgKiAyICsgMiwgUyAtIGZ3ICogMiArIDIsIHJJbm5lciArIDEpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIGN0eC5yZXN0b3JlKCk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdCb2FyZE1hcmtpbmdzKFxuICAgIGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJELFxuICAgIFM6IG51bWJlcixcbiAgICB3b3JsZDogQ2Fycm9tUGh5c2ljc1dvcmxkXG4gICk6IHZvaWQge1xuICAgIGNvbnN0IGlua1Jvc2UgPSAnI2M1N2U4Nyc7XG4gICAgY29uc3QgaW5rUm9zZVNvZnQgPSAncmdiYSgxOTcsIDEyNiwgMTM1LCAwLjQ4KSc7XG4gICAgY29uc3QgaW5rR29sZCA9ICcjZDZhNDViJztcblxuICAgIGNvbnN0IGN4ID0gMC41ICogUztcbiAgICBjb25zdCBjeSA9IDAuNSAqIFM7XG4gICAgY29uc3Qgb3V0ZXJSID0gMC4xNiAqIFM7XG4gICAgY29uc3QgaW5uZXJSID0gd29ybGQuY2ZnLmNvaW5SYWRpdXMgKiAxLjA4ICogUztcblxuICAgIC8vIDEuIE9ybmF0ZSBTYWt1cmEgQmxvc3NvbSBDZW50ZXIgQ2lyY2xlXG4gICAgY3R4LnNhdmUoKTtcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4LmFyYyhjeCwgY3ksIG91dGVyUiwgMCwgTWF0aC5QSSAqIDIpO1xuICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyNTUsIDI0NSwgMjQwLCAwLjQyKSc7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSBpbmtSb3NlO1xuICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLjgsIFMgKiAwLjAwMzQpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIC8vIElubmVyIGdvbGQgZGVsaWNhdGUgcmluZ1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguYXJjKGN4LCBjeSwgb3V0ZXJSICogMC45MywgMCwgTWF0aC5QSSAqIDIpO1xuICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDIxNCwgMTY0LCA5MSwgMC42KSc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEsIFMgKiAwLjAwMTgpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIC8vIDggZGVsaWNhdGUgc2FrdXJhIGJsb3Nzb21zIGFycmFuZ2VkIGFyb3VuZCB0aGUgY2VudGVyIG1lZGFsbGlvblxuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgODsgaSsrKSB7XG4gICAgICBjb25zdCBhID0gKGkgKiBNYXRoLlBJICogMikgLyA4O1xuICAgICAgY29uc3QgZnggPSBjeCArIE1hdGguY29zKGEpICogb3V0ZXJSICogMC42NjtcbiAgICAgIGNvbnN0IGZ5ID0gY3kgKyBNYXRoLnNpbihhKSAqIG91dGVyUiAqIDAuNjY7XG4gICAgICB0aGlzLmRyYXdTYWt1cmFGbG93ZXIoXG4gICAgICAgIGN0eCxcbiAgICAgICAgZngsXG4gICAgICAgIGZ5LFxuICAgICAgICBvdXRlclIgKiAwLjIsXG4gICAgICAgICdyZ2JhKDI0NywgMTg0LCAxOTgsIDAuNjUpJyxcbiAgICAgICAgJ3JnYmEoMTk3LCAxMjYsIDEzNSwgMC41NSknLFxuICAgICAgICAnI2YyYzk3OCdcbiAgICAgICk7XG4gICAgfVxuXG4gICAgLy8gQ2VudGVyIFF1ZWVuIHJpbmdcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4LmFyYyhjeCwgY3ksIGlubmVyUiwgMCwgTWF0aC5QSSAqIDIpO1xuICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyMzIsIDEyOCwgMTQ4LCAwLjE4KSc7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSBpbmtSb3NlO1xuICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLjUsIFMgKiAwLjAwMjgpO1xuICAgIGN0eC5zdHJva2UoKTtcbiAgICBjdHgucmVzdG9yZSgpO1xuXG4gICAgLy8gMi4gRm91ciBEaWFnb25hbCBBcnJvd3MgcG9pbnRpbmcgdG93YXJkIGNvcm5lciBwb2NrZXRzIHdpdGggY3VydmVkIHRhaWwgYXJjc1xuICAgIGNvbnN0IGFycm93SW5uZXIgPSAwLjI3NSAqIFM7XG4gICAgY29uc3QgYXJyb3dPdXRlciA9IDAuNTQ1ICogUztcbiAgICBjb25zdCBjb3JuZXJzID0gW1xuICAgICAgWy0xLCAtMV0sXG4gICAgICBbMSwgLTFdLFxuICAgICAgWy0xLCAxXSxcbiAgICAgIFsxLCAxXSxcbiAgICBdO1xuXG4gICAgY3R4LnNhdmUoKTtcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSBpbmtSb3NlO1xuICAgIGN0eC5maWxsU3R5bGUgPSBpbmtSb3NlO1xuICAgIGN0eC5saW5lQ2FwID0gJ3JvdW5kJztcbiAgICBjdHgubGluZUpvaW4gPSAncm91bmQnO1xuICAgIGZvciAoY29uc3QgW3N4LCBzeV0gb2YgY29ybmVycykge1xuICAgICAgY29uc3QgaW52U3FydDIgPSBNYXRoLlNRUlQxXzI7XG4gICAgICBjb25zdCB4MSA9IGN4ICsgc3ggKiBpbnZTcXJ0MiAqIGFycm93SW5uZXI7XG4gICAgICBjb25zdCB5MSA9IGN5ICsgc3kgKiBpbnZTcXJ0MiAqIGFycm93SW5uZXI7XG4gICAgICBjb25zdCB4MiA9IGN4ICsgc3ggKiBpbnZTcXJ0MiAqIGFycm93T3V0ZXI7XG4gICAgICBjb25zdCB5MiA9IGN5ICsgc3kgKiBpbnZTcXJ0MiAqIGFycm93T3V0ZXI7XG4gICAgICBjb25zdCBkaXJBID0gTWF0aC5hdGFuMihzeSwgc3gpO1xuXG4gICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS40LCBTICogMC4wMDI2KTtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5tb3ZlVG8oeDEsIHkxKTtcbiAgICAgIGN0eC5saW5lVG8oeDIsIHkyKTtcbiAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgLy8gRmlsbGVkIG5lYXQgYXJyb3doZWFkXG4gICAgICBjb25zdCBoZWFkTGVuID0gUyAqIDAuMDI0O1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4Lm1vdmVUbyh4MiwgeTIpO1xuICAgICAgY3R4LmxpbmVUbyh4MiAtIE1hdGguY29zKGRpckEgLSAwLjQ0KSAqIGhlYWRMZW4sIHkyIC0gTWF0aC5zaW4oZGlyQSAtIDAuNDQpICogaGVhZExlbik7XG4gICAgICBjdHgubGluZVRvKHgyIC0gTWF0aC5jb3MoZGlyQSArIDAuNDQpICogaGVhZExlbiwgeTIgLSBNYXRoLnNpbihkaXJBICsgMC40NCkgKiBoZWFkTGVuKTtcbiAgICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICAgIGN0eC5maWxsKCk7XG5cbiAgICAgIC8vIERlY29yYXRpdmUgY3VydmVkIHRhaWwgYXJjIHdpdGggc21hbGwgYXJyb3doZWFkc1xuICAgICAgY29uc3QgdGFpbEFyY1IgPSBTICogMC4wNDQ7XG4gICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS4zLCBTICogMC4wMDI0KTtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMoeDEsIHkxLCB0YWlsQXJjUiwgZGlyQSArIE1hdGguUEkgKiAwLjI2LCBkaXJBICsgTWF0aC5QSSAqIDEuNzQpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgICBmb3IgKGNvbnN0IGVuZEEgb2YgW2RpckEgKyBNYXRoLlBJICogMC4yNiwgZGlyQSArIE1hdGguUEkgKiAxLjc0XSkge1xuICAgICAgICBjb25zdCBieCA9IHgxICsgTWF0aC5jb3MoZW5kQSkgKiB0YWlsQXJjUjtcbiAgICAgICAgY29uc3QgYnkgPSB5MSArIE1hdGguc2luKGVuZEEpICogdGFpbEFyY1I7XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4LmFyYyhieCwgYnksIE1hdGgubWF4KDEuMywgUyAqIDAuMDAyNiksIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIH1cbiAgICB9XG4gICAgY3R4LnJlc3RvcmUoKTtcblxuICAgIC8vIDMuIEZvdXIgU3ltbWV0cmljIFBhc3RlbCBSb3NlIEJhc2VsaW5lcyB3aXRoIFNha3VyYS1FdGNoZWQgRW5kIENpcmNsZXNcbiAgICBjb25zdCBtaW5YID0gd29ybGQuY2ZnLmJhc2VsaW5lTWluWCAqIFM7XG4gICAgY29uc3QgbWF4WCA9IHdvcmxkLmNmZy5iYXNlbGluZU1heFggKiBTO1xuICAgIGNvbnN0IGJhc2VPZmZzZXQgPSB3b3JsZC5jZmcuYmFzZWxpbmVZMiAqIFM7XG4gICAgY29uc3QgYmFuZEhhbGYgPSAwLjAyNCAqIFM7XG4gICAgY29uc3QgZGlzY1IgPSBiYW5kSGFsZiAqIDEuMDg7XG5cbiAgICBjb25zdCBkcmF3RW5kTWVkYWxsaW9uID0gKGV4OiBudW1iZXIsIGV5OiBudW1iZXIpID0+IHtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMoZXgsIGV5LCBkaXNjUiwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjZmFlNWRjJztcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSBpbmtSb3NlO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEuNiwgUyAqIDAuMDAzKTtcbiAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYyhleCwgZXksIGRpc2NSICogMC43OCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gaW5rR29sZDtcbiAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLCBTICogMC4wMDE4KTtcbiAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgdGhpcy5kcmF3U2FrdXJhRmxvd2VyKGN0eCwgZXgsIGV5LCBkaXNjUiAqIDAuNTYsICcjZjZjMmNjJywgaW5rUm9zZVNvZnQsICcjZjJjODZiJyk7XG4gICAgfTtcblxuICAgIGNvbnN0IGRyYXdCYXNlbGluZSA9IChob3Jpem9udGFsOiBib29sZWFuLCBwb3M6IG51bWJlcikgPT4ge1xuICAgICAgY3R4LnNhdmUoKTtcbiAgICAgIGNvbnN0IGxlbiA9IG1heFggLSBtaW5YO1xuXG4gICAgICBpZiAoaG9yaXpvbnRhbCkge1xuICAgICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjU1LCAyNDYsIDI0MiwgMC4yNiknO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5yb3VuZFJlY3QobWluWCAtIGRpc2NSLCBwb3MgLSBiYW5kSGFsZiwgbGVuICsgZGlzY1IgKiAyLCBiYW5kSGFsZiAqIDIsIGJhbmRIYWxmKTtcbiAgICAgICAgY3R4LmZpbGwoKTtcblxuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPSBpbmtSb3NlO1xuICAgICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS42LCBTICogMC4wMDMpO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5tb3ZlVG8obWluWCwgcG9zIC0gYmFuZEhhbGYpO1xuICAgICAgICBjdHgubGluZVRvKG1heFgsIHBvcyAtIGJhbmRIYWxmKTtcbiAgICAgICAgY3R4Lm1vdmVUbyhtaW5YLCBwb3MgKyBiYW5kSGFsZik7XG4gICAgICAgIGN0eC5saW5lVG8obWF4WCwgcG9zICsgYmFuZEhhbGYpO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgICAgZHJhd0VuZE1lZGFsbGlvbihtaW5YLCBwb3MpO1xuICAgICAgICBkcmF3RW5kTWVkYWxsaW9uKG1heFgsIHBvcyk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjU1LCAyNDYsIDI0MiwgMC4yNiknO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5yb3VuZFJlY3QocG9zIC0gYmFuZEhhbGYsIG1pblggLSBkaXNjUiwgYmFuZEhhbGYgKiAyLCBsZW4gKyBkaXNjUiAqIDIsIGJhbmRIYWxmKTtcbiAgICAgICAgY3R4LmZpbGwoKTtcblxuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPSBpbmtSb3NlO1xuICAgICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS42LCBTICogMC4wMDMpO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5tb3ZlVG8ocG9zIC0gYmFuZEhhbGYsIG1pblgpO1xuICAgICAgICBjdHgubGluZVRvKHBvcyAtIGJhbmRIYWxmLCBtYXhYKTtcbiAgICAgICAgY3R4Lm1vdmVUbyhwb3MgKyBiYW5kSGFsZiwgbWluWCk7XG4gICAgICAgIGN0eC5saW5lVG8ocG9zICsgYmFuZEhhbGYsIG1heFgpO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgICAgZHJhd0VuZE1lZGFsbGlvbihwb3MsIG1pblgpO1xuICAgICAgICBkcmF3RW5kTWVkYWxsaW9uKHBvcywgbWF4WCk7XG4gICAgICB9XG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH07XG5cbiAgICBkcmF3QmFzZWxpbmUodHJ1ZSwgYmFzZU9mZnNldCk7XG4gICAgZHJhd0Jhc2VsaW5lKHRydWUsIFMgLSBiYXNlT2Zmc2V0KTtcbiAgICBkcmF3QmFzZWxpbmUoZmFsc2UsIGJhc2VPZmZzZXQpO1xuICAgIGRyYXdCYXNlbGluZShmYWxzZSwgUyAtIGJhc2VPZmZzZXQpO1xuICB9XG5cbiAgcHVibGljIHJlbmRlcihcbiAgICB3b3JsZDogQ2Fycm9tUGh5c2ljc1dvcmxkLFxuICAgIGFjdGl2ZVBsYXllcjogUGxheWVySWQsXG4gICAgcGhhc2U6ICdhaW1pbmcnIHwgJ21vdmluZycgfCAnc2V0dGxpbmcnLFxuICAgIHN0cmlrZXJWYWxpZDogYm9vbGVhbixcbiAgICBhaW06IEFpbVN0YXRlLFxuICAgIHNob3dBaW1HdWlkZTogYm9vbGVhbixcbiAgICBzdHJpa2VyU2tpbjogU3RyaWtlclNraW4gPSAnc2FrdXJhLXBlYXJsJyxcbiAgICBjYW5Mb2NhbENvbnRyb2wgPSB0cnVlLFxuICAgIGNvaW5TZXQ6IENvaW5TZXRJZCA9ICdzYWt1cmEtYmxvc3NvbSdcbiAgKTogdm9pZCB7XG4gICAgY29uc3QgeyBjYW52YXNXLCBjYW52YXNILCBkcHIsIG91dGVyWCwgb3V0ZXJZLCBvdXRlclNpemUsIHBsYXlYLCBwbGF5WSwgcGxheVNpemUgfSA9IHRoaXMubGF5b3V0O1xuICAgIGNvbnN0IGN0eCA9IHRoaXMuY3R4O1xuXG4gICAgaWYgKCF0aGlzLmJvYXJkQ2FjaGUpIHtcbiAgICAgIHRoaXMuYnVpbGRCb2FyZENhY2hlKHdvcmxkKTtcbiAgICB9XG5cbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC5zZXRUcmFuc2Zvcm0oZHByLCAwLCAwLCBkcHIsIDAsIDApO1xuICAgIGN0eC5jbGVhclJlY3QoMCwgMCwgY2FudmFzVywgY2FudmFzSCk7XG5cbiAgICAvLyAxLiBTb2Z0IHBhc3RlbCByb3NlLXBsdW0gZHJvcCBzaGFkb3cgdW5kZXIgdGhlIHdvb2RlbiBib2FyZFxuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4LnNoYWRvd0NvbG9yID0gJ3JnYmEoMTM2LCA3OCwgOTYsIDAuMzIpJztcbiAgICBjdHguc2hhZG93Qmx1ciA9IE1hdGgubWF4KDE4LCBvdXRlclNpemUgKiAwLjA0Mik7XG4gICAgY3R4LnNoYWRvd09mZnNldFkgPSBNYXRoLm1heCg3LCBvdXRlclNpemUgKiAwLjAxNik7XG4gICAgdGhpcy5yb3VuZFJlY3RQYXRoKGN0eCwgb3V0ZXJYLCBvdXRlclksIG91dGVyU2l6ZSwgb3V0ZXJTaXplLCBvdXRlclNpemUgKiAwLjA1Nik7XG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjZTViOGI0JztcbiAgICBjdHguZmlsbCgpO1xuICAgIGN0eC5yZXN0b3JlKCk7XG5cbiAgICAvLyAyLiBCbGl0IGNhY2hlZCBzYWt1cmEgbWFwbGUgYm9hcmRcbiAgICBpZiAodGhpcy5ib2FyZENhY2hlKSB7XG4gICAgICBjdHguZHJhd0ltYWdlKHRoaXMuYm9hcmRDYWNoZSwgb3V0ZXJYLCBvdXRlclksIG91dGVyU2l6ZSwgb3V0ZXJTaXplKTtcbiAgICB9XG5cbiAgICAvLyAzLiBTb2Z0IGdsb3dpbmcgYmFzZWxpbmUgaGlnaGxpZ2h0IGR1cmluZyBhaW1pbmdcbiAgICBpZiAocGhhc2UgPT09ICdhaW1pbmcnICYmIGNhbkxvY2FsQ29udHJvbCkge1xuICAgICAgY29uc3QgYmFzZVkgPVxuICAgICAgICBwbGF5WSArXG4gICAgICAgIChhY3RpdmVQbGF5ZXIgPT09IDEgPyB3b3JsZC5jZmcuYmFzZWxpbmVZMSA6IHdvcmxkLmNmZy5iYXNlbGluZVkyKSAqIHBsYXlTaXplO1xuICAgICAgY29uc3QgbWluWCA9IHBsYXlYICsgd29ybGQuY2ZnLmJhc2VsaW5lTWluWCAqIHBsYXlTaXplO1xuICAgICAgY29uc3QgbWF4WCA9IHBsYXlYICsgd29ybGQuY2ZnLmJhc2VsaW5lTWF4WCAqIHBsYXlTaXplO1xuICAgICAgY29uc3QgcHVsc2UgPSAwLjIgKyAwLjEgKiBNYXRoLnNpbih0aGlzLnRpbWUgKiAzLjgpO1xuXG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gYHJnYmEoMjU1LCAxODQsIDIwNiwgJHtwdWxzZS50b0ZpeGVkKDMpfSlgO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEwLCBwbGF5U2l6ZSAqIDAuMDQ2KTtcbiAgICAgIGN0eC5saW5lQ2FwID0gJ3JvdW5kJztcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5tb3ZlVG8obWluWCwgYmFzZVkpO1xuICAgICAgY3R4LmxpbmVUbyhtYXhYLCBiYXNlWSk7XG4gICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH1cblxuICAgIC8vIDQuIERpcmVjdCB0b3VjaC10by1kcmFnIGFmZm9yZGFuY2UgJiBhaW1pbmcgb3ZlcmxheVxuICAgIGNvbnN0IHN0cmlrZXIgPSB3b3JsZC5nZXRTdHJpa2VyKCk7XG4gICAgaWYgKHBoYXNlID09PSAnYWltaW5nJyAmJiBzdHJpa2VyICYmIHN0cmlrZXIuYWN0aXZlKSB7XG4gICAgICBjb25zdCBzeCA9IHBsYXlYICsgc3RyaWtlci54ICogcGxheVNpemU7XG4gICAgICBjb25zdCBzeSA9IHBsYXlZICsgc3RyaWtlci55ICogcGxheVNpemU7XG4gICAgICBjb25zdCBzciA9IHN0cmlrZXIucmFkaXVzICogcGxheVNpemU7XG5cbiAgICAgIGlmICghYWltLmRyYWdnaW5nKSB7XG4gICAgICAgIGlmIChjYW5Mb2NhbENvbnRyb2wpIHtcbiAgICAgICAgICBjb25zdCBwdWxzZSA9IDAuNSArIDAuNSAqIE1hdGguc2luKHRoaXMudGltZSAqIDQuMik7XG4gICAgICAgICAgY3R4LnNhdmUoKTtcbiAgICAgICAgICAvLyBQdWxzaW5nIGhhbG8gcmluZyBhcm91bmQgc3RyaWtlclxuICAgICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgICBjdHguYXJjKHN4LCBzeSwgc3IgKiAoMS4yMiArIHB1bHNlICogMC4xKSwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IHN0cmlrZXJWYWxpZFxuICAgICAgICAgICAgPyBgcmdiYSgyMzUsIDEzMiwgMTYyLCAkezAuNTUgKyBwdWxzZSAqIDAuMzV9KWBcbiAgICAgICAgICAgIDogYHJnYmEoMjI0LCA1OCwgNzgsICR7MC43OCArIHB1bHNlICogMC4yMn0pYDtcbiAgICAgICAgICBjdHgubGluZVdpZHRoID0gc3RyaWtlclZhbGlkID8gMi40IDogMy4yO1xuICAgICAgICAgIGN0eC5zZXRMaW5lRGFzaChzdHJpa2VyVmFsaWQgPyBbNSwgNV0gOiBbXSk7XG4gICAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgICAgIGN0eC5zZXRMaW5lRGFzaChbXSk7XG5cbiAgICAgICAgICAvLyBTdWJ0bGUgbGVmdCAmIHJpZ2h0IHNsaWRlIGNoZXZyb24gaGludHMgb24gdGhlIHN0cmlrZXIgaXRzZWxmIVxuICAgICAgICAgIGNvbnN0IGNoZXZEaXN0ID0gc3IgKiAoMS40MiArIHB1bHNlICogMC4xMik7XG4gICAgICAgICAgY29uc3QgY2hldlNpemUgPSBNYXRoLm1heCg1LCBzciAqIDAuMzIpO1xuICAgICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IHN0cmlrZXJWYWxpZFxuICAgICAgICAgICAgPyBgcmdiYSgyMTQsIDExMCwgMTM4LCAkezAuNjUgKyBwdWxzZSAqIDAuM30pYFxuICAgICAgICAgICAgOiAncmdiYSgyMjQsIDU4LCA3OCwgMC45KSc7XG4gICAgICAgICAgY3R4LmxpbmVXaWR0aCA9IDIuNDtcbiAgICAgICAgICBjdHgubGluZUNhcCA9ICdyb3VuZCc7XG4gICAgICAgICAgY3R4LmxpbmVKb2luID0gJ3JvdW5kJztcblxuICAgICAgICAgIC8vIExlZnQgY2hldnJvblxuICAgICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgICBjdHgubW92ZVRvKHN4IC0gY2hldkRpc3QgKyBjaGV2U2l6ZSAqIDAuNiwgc3kgLSBjaGV2U2l6ZSk7XG4gICAgICAgICAgY3R4LmxpbmVUbyhzeCAtIGNoZXZEaXN0LCBzeSk7XG4gICAgICAgICAgY3R4LmxpbmVUbyhzeCAtIGNoZXZEaXN0ICsgY2hldlNpemUgKiAwLjYsIHN5ICsgY2hldlNpemUpO1xuICAgICAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgICAgIC8vIFJpZ2h0IGNoZXZyb25cbiAgICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgICAgY3R4Lm1vdmVUbyhzeCArIGNoZXZEaXN0IC0gY2hldlNpemUgKiAwLjYsIHN5IC0gY2hldlNpemUpO1xuICAgICAgICAgIGN0eC5saW5lVG8oc3ggKyBjaGV2RGlzdCwgc3kpO1xuICAgICAgICAgIGN0eC5saW5lVG8oc3ggKyBjaGV2RGlzdCAtIGNoZXZTaXplICogMC42LCBzeSArIGNoZXZTaXplKTtcbiAgICAgICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgICAgICBjdHgucmVzdG9yZSgpO1xuICAgICAgICB9XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLmRyYXdBaW1pbmdPdmVybGF5KGN0eCwgd29ybGQsIHN0cmlrZXIsIGFpbSwgc2hvd0FpbUd1aWRlLCBzdHJpa2VyU2tpbik7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gNC41IFN0cmlrZXIgbW90aW9uIHRyYWlsIHVuZGVybmVhdGggcGllY2VzXG4gICAgdGhpcy5kcmF3VHJhaWwoY3R4LCBwbGF5WCwgcGxheVksIHBsYXlTaXplKTtcblxuICAgIC8vIDUuIFJlbmRlciBjb2lucyBmaXJzdCwgc3RyaWtlciBvbiB0b3BcbiAgICBmb3IgKGNvbnN0IHAgb2Ygd29ybGQucGllY2VzKSB7XG4gICAgICBpZiAocC5raW5kID09PSAnc3RyaWtlcicpIGNvbnRpbnVlO1xuICAgICAgaWYgKCFwLmFjdGl2ZSAmJiAhcC5wb2NrZXRpbmcpIGNvbnRpbnVlO1xuICAgICAgdGhpcy5kcmF3UGllY2UoY3R4LCBwLCBwbGF5WCwgcGxheVksIHBsYXlTaXplLCBzdHJpa2VyU2tpbiwgY29pblNldCk7XG4gICAgfVxuXG4gICAgaWYgKHN0cmlrZXIgJiYgKHN0cmlrZXIuYWN0aXZlIHx8IHN0cmlrZXIucG9ja2V0aW5nKSkge1xuICAgICAgdGhpcy5kcmF3UGllY2UoY3R4LCBzdHJpa2VyLCBwbGF5WCwgcGxheVksIHBsYXlTaXplLCBzdHJpa2VyU2tpbiwgY29pblNldCk7XG4gICAgfVxuXG4gICAgLy8gNi4gUGFydGljbGVzXG4gICAgdGhpcy5kcmF3UGFydGljbGVzKGN0eCwgcGxheVgsIHBsYXlZLCBwbGF5U2l6ZSk7XG5cbiAgICBjdHgucmVzdG9yZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3VHJhaWwoXG4gICAgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsXG4gICAgcGxheVg6IG51bWJlcixcbiAgICBwbGF5WTogbnVtYmVyLFxuICAgIHBsYXlTaXplOiBudW1iZXJcbiAgKTogdm9pZCB7XG4gICAgaWYgKHRoaXMudHJhaWwubGVuZ3RoID09PSAwKSByZXR1cm47XG4gICAgY3R4LnNhdmUoKTtcbiAgICBmb3IgKGNvbnN0IHQgb2YgdGhpcy50cmFpbCkge1xuICAgICAgY29uc3QgcmF0aW8gPSAxIC0gdC5saWZlIC8gdC5tYXhMaWZlO1xuICAgICAgaWYgKHJhdGlvIDw9IDApIGNvbnRpbnVlO1xuICAgICAgY29uc3Qgc3ggPSBwbGF5WCArIHQueCAqIHBsYXlTaXplO1xuICAgICAgY29uc3Qgc3kgPSBwbGF5WSArIHQueSAqIHBsYXlTaXplO1xuICAgICAgY29uc3QgciA9IHQuc2l6ZSAqIHBsYXlTaXplICogKDAuMzUgKyByYXRpbyAqIDAuNjUpO1xuICAgICAgY3R4Lmdsb2JhbEFscGhhID0gcmF0aW8gKiAwLjQ1O1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYyhzeCwgc3ksIHIsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSB0LmNvbG9yO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9XG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd0FpbWluZ092ZXJsYXkoXG4gICAgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsXG4gICAgd29ybGQ6IENhcnJvbVBoeXNpY3NXb3JsZCxcbiAgICBzdHJpa2VyOiBQaWVjZSxcbiAgICBhaW06IEFpbVN0YXRlLFxuICAgIHNob3dBaW1HdWlkZTogYm9vbGVhbixcbiAgICBzdHJpa2VyU2tpbjogU3RyaWtlclNraW5cbiAgKTogdm9pZCB7XG4gICAgY29uc3QgeyBwbGF5WCwgcGxheVksIHBsYXlTaXplIH0gPSB0aGlzLmxheW91dDtcbiAgICBjb25zdCBzeCA9IHBsYXlYICsgc3RyaWtlci54ICogcGxheVNpemU7XG4gICAgY29uc3Qgc3kgPSBwbGF5WSArIHN0cmlrZXIueSAqIHBsYXlTaXplO1xuICAgIGNvbnN0IHNyID0gc3RyaWtlci5yYWRpdXMgKiBwbGF5U2l6ZTtcbiAgICBjb25zdCBwID0gYWltLnBvd2VyO1xuICAgIGNvbnN0IHN0cmlrZXJEZWYgPSBnZXRTdHJpa2VyRGVmKHN0cmlrZXJTa2luKTtcblxuICAgIC8vIFBhc3RlbCByb3NlLWdvbGQgLT4gcGVhY2gtY29yYWwgLT4gdmlicmFudCBydWJ5IHBvd2VyIGdyYWRpZW50XG4gICAgY29uc3QgcmluZ0NvbG9yID1cbiAgICAgIHAgPCAwLjQ4XG4gICAgICAgID8gYHJnYmEoMjQyLCAxNjgsIDEyMCwgJHswLjc2ICsgcCAqIDAuMjJ9KWBcbiAgICAgICAgOiBwIDwgMC44MlxuICAgICAgICAgID8gYHJnYmEoMjM4LCAxMTgsIDE0NiwgJHswLjg0ICsgcCAqIDAuMTR9KWBcbiAgICAgICAgICA6IGByZ2JhKDIyMCwgNjIsIDEwMiwgMC45NilgO1xuXG4gICAgLy8gMS4gRXhwYW5kaW5nIHBhc3RlbCBwb3dlciByaW5nIGFyb3VuZCBzdHJpa2VyXG4gICAgY29uc3QgcmluZ1IgPSBzciAqICgxLjIyICsgcCAqIDEuOSk7XG4gICAgY3R4LnNhdmUoKTtcbiAgICBjb25zdCBnbG93R3JhZCA9IGN0eC5jcmVhdGVSYWRpYWxHcmFkaWVudChzeCwgc3ksIHNyICogMC45LCBzeCwgc3ksIHJpbmdSKTtcbiAgICBnbG93R3JhZC5hZGRDb2xvclN0b3AoMCwgJ3JnYmEoMjU1LCAyMjQsIDIzMiwgMC4xKScpO1xuICAgIGdsb3dHcmFkLmFkZENvbG9yU3RvcCgwLjc1LCAncmdiYSgyNDUsIDE3NiwgMTk0LCAwLjI0KScpO1xuICAgIGdsb3dHcmFkLmFkZENvbG9yU3RvcCgxLCByaW5nQ29sb3IpO1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguYXJjKHN4LCBzeSwgcmluZ1IsIDAsIE1hdGguUEkgKiAyKTtcbiAgICBjdHguZmlsbFN0eWxlID0gZ2xvd0dyYWQ7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSByaW5nQ29sb3I7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDIuNjtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAvLyAyLiBQdWxsYmFjayB0ZXRoZXIgJiBwZWFybCBoYW5kbGVcbiAgICBjb25zdCBwdWxsU2NyZWVuWCA9IHBsYXlYICsgYWltLnB1bGxYICogcGxheVNpemU7XG4gICAgY29uc3QgcHVsbFNjcmVlblkgPSBwbGF5WSArIGFpbS5wdWxsWSAqIHBsYXlTaXplO1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHgubW92ZVRvKHN4LCBzeSk7XG4gICAgY3R4LmxpbmVUbyhwdWxsU2NyZWVuWCwgcHVsbFNjcmVlblkpO1xuICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDI1NSwgMjUwLCAyNDYsIDAuOSknO1xuICAgIGN0eC5saW5lV2lkdGggPSAyLjY7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5hcmMocHVsbFNjcmVlblgsIHB1bGxTY3JlZW5ZLCBNYXRoLm1heCg3LCBzciAqIDAuMzYpLCAwLCBNYXRoLlBJICogMik7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGFpbS52YWxpZCA/IHJpbmdDb2xvciA6ICdyZ2JhKDE3NiwgMTQ2LCAxNTIsIDAuNzgpJztcbiAgICBjdHguZmlsbCgpO1xuICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjZmZmZmZmJztcbiAgICBjdHgubGluZVdpZHRoID0gMi4yO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIGlmIChhaW0udmFsaWQpIHtcbiAgICAgIC8vIDMuIFJlZmVyZW5jZS1zdHlsZSBkb3R0ZWQgcGFzdGVsIHJvc2UtZ29sZCBhaW0gYXJyb3cgKGxlbmd0aCBzY2FsZWQgYnkgc3RyaWtlciBhaW1NdWx0KVxuICAgICAgaWYgKHNob3dBaW1HdWlkZSkge1xuICAgICAgICBjb25zdCBndWlkZUxlbiA9IDAuNjggKiBzdHJpa2VyRGVmLmFpbU11bHQ7XG4gICAgICAgIGNvbnN0IGd1aWRlID0gd29ybGQuY29tcHV0ZUFpbUd1aWRlKHN0cmlrZXIueCwgc3RyaWtlci55LCBhaW0uYW5nbGUsIGd1aWRlTGVuKTtcbiAgICAgICAgY29uc3QgZ3ggPSBwbGF5WCArIGd1aWRlLmVuZFggKiBwbGF5U2l6ZTtcbiAgICAgICAgY29uc3QgZ3kgPSBwbGF5WSArIGd1aWRlLmVuZFkgKiBwbGF5U2l6ZTtcblxuICAgICAgICAvLyBSb3NlLWdvbGQgb3V0ZXIgc3Ryb2tlICsgY3JlYW0gaW5uZXIgZGFzaGVkIGxpbmVcbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHguc2V0TGluZURhc2goWzcsIDZdKTtcbiAgICAgICAgY3R4Lm1vdmVUbyhzeCArIE1hdGguY29zKGFpbS5hbmdsZSkgKiAoc3IgKiAxLjA1KSwgc3kgKyBNYXRoLnNpbihhaW0uYW5nbGUpICogKHNyICogMS4wNSkpO1xuICAgICAgICBjdHgubGluZVRvKGd4LCBneSk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDE5NiwgMTA4LCAxMjYsIDAuODUpJztcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IDQuMjtcbiAgICAgICAgY3R4LmxpbmVDYXAgPSAncm91bmQnO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHguc2V0TGluZURhc2goWzcsIDZdKTtcbiAgICAgICAgY3R4Lm1vdmVUbyhzeCArIE1hdGguY29zKGFpbS5hbmdsZSkgKiAoc3IgKiAxLjA1KSwgc3kgKyBNYXRoLnNpbihhaW0uYW5nbGUpICogKHNyICogMS4wNSkpO1xuICAgICAgICBjdHgubGluZVRvKGd4LCBneSk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjZmZmNmU4JztcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IDIuMjtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgICBjdHguc2V0TGluZURhc2goW10pO1xuXG4gICAgICAgIC8vIENyaXNwIGNyZWFtL3Jvc2UgYXJyb3doZWFkIG5lYXIgY29udGFjdCBwb2ludFxuICAgICAgICBjb25zdCBoZWFkID0gTWF0aC5tYXgoOSwgc3IgKiAwLjU0KTtcbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHgubW92ZVRvKGd4LCBneSk7XG4gICAgICAgIGN0eC5saW5lVG8oZ3ggLSBNYXRoLmNvcyhhaW0uYW5nbGUgLSAwLjQ1KSAqIGhlYWQsIGd5IC0gTWF0aC5zaW4oYWltLmFuZ2xlIC0gMC40NSkgKiBoZWFkKTtcbiAgICAgICAgY3R4LmxpbmVUbyhneCAtIE1hdGguY29zKGFpbS5hbmdsZSArIDAuNDUpICogaGVhZCwgZ3kgLSBNYXRoLnNpbihhaW0uYW5nbGUgKyAwLjQ1KSAqIGhlYWQpO1xuICAgICAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSAnI2ZmZjRlMCc7XG4gICAgICAgIGN0eC5maWxsKCk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjYzg3Mzg2JztcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IDEuNjtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgICAgIC8vIEdob3N0IHN0cmlrZXIgcmluZyBhdCBjb250YWN0XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4LmFyYyhneCwgZ3ksIHNyICogMC45MiwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPSAncmdiYSgyNTUsIDI0NiwgMjM2LCAwLjg4KSc7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSAyO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgICAgLy8gVGFyZ2V0IGNvaW4gaW5pdGlhbCBkZWZsZWN0aW9uIGhpbnRcbiAgICAgICAgaWYgKFxuICAgICAgICAgIGd1aWRlLmhpdFR5cGUgPT09ICdjb2luJyAmJlxuICAgICAgICAgIGd1aWRlLmhpdENvaW5YICE9PSB1bmRlZmluZWQgJiZcbiAgICAgICAgICBndWlkZS5oaXRDb2luWSAhPT0gdW5kZWZpbmVkICYmXG4gICAgICAgICAgZ3VpZGUuaGl0Q29pbkRpclggIT09IHVuZGVmaW5lZCAmJlxuICAgICAgICAgIGd1aWRlLmhpdENvaW5EaXJZICE9PSB1bmRlZmluZWRcbiAgICAgICAgKSB7XG4gICAgICAgICAgY29uc3QgY3ggPSBwbGF5WCArIGd1aWRlLmhpdENvaW5YICogcGxheVNpemU7XG4gICAgICAgICAgY29uc3QgY3kgPSBwbGF5WSArIGd1aWRlLmhpdENvaW5ZICogcGxheVNpemU7XG4gICAgICAgICAgY29uc3QgbGVuID0gcGxheVNpemUgKiAwLjEzNSAqIHN0cmlrZXJEZWYuYWltTXVsdDtcbiAgICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgICAgY3R4LnNldExpbmVEYXNoKFs0LCA0XSk7XG4gICAgICAgICAgY3R4Lm1vdmVUbyhjeCwgY3kpO1xuICAgICAgICAgIGN0eC5saW5lVG8oY3ggKyBndWlkZS5oaXRDb2luRGlyWCAqIGxlbiwgY3kgKyBndWlkZS5oaXRDb2luRGlyWSAqIGxlbik7XG4gICAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJ3JnYmEoMjIyLCA3OCwgMTEyLCAwLjkpJztcbiAgICAgICAgICBjdHgubGluZVdpZHRoID0gMi40O1xuICAgICAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgICAgICBjdHguc2V0TGluZURhc2goW10pO1xuICAgICAgICB9XG4gICAgICB9IGVsc2Uge1xuICAgICAgICAvLyBNaW5pbWFsIGRpcmVjdGlvbmFsIGFycm93IHdoZW4gZ3VpZGUgaXMgT0ZGXG4gICAgICAgIGNvbnN0IGFycm93TGVuID0gc3IgKiAoMS40NSArIHAgKiAyLjEpO1xuICAgICAgICBjb25zdCBheCA9IHN4ICsgTWF0aC5jb3MoYWltLmFuZ2xlKSAqIGFycm93TGVuO1xuICAgICAgICBjb25zdCBheSA9IHN5ICsgTWF0aC5zaW4oYWltLmFuZ2xlKSAqIGFycm93TGVuO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5tb3ZlVG8oc3ggKyBNYXRoLmNvcyhhaW0uYW5nbGUpICogKHNyICogMS4wNSksIHN5ICsgTWF0aC5zaW4oYWltLmFuZ2xlKSAqIChzciAqIDEuMDUpKTtcbiAgICAgICAgY3R4LmxpbmVUbyhheCwgYXkpO1xuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPSByaW5nQ29sb3I7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSAzLjQ7XG4gICAgICAgIGN0eC5saW5lQ2FwID0gJ3JvdW5kJztcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgfVxuXG4gICAgICAvLyA0LiBQYXN0ZWwgbGl2ZSBQb3dlciAlIHBpbGxcbiAgICAgIGNvbnN0IHBjdCA9IE1hdGgucm91bmQocCAqIDEwMCk7XG4gICAgICBjb25zdCBsYWJlbCA9IGAke3BjdH0lYDtcbiAgICAgIGNvbnN0IGx4ID0gTWF0aC5tYXgocGxheVggKyAyNiwgTWF0aC5taW4ocGxheVggKyBwbGF5U2l6ZSAtIDI2LCBwdWxsU2NyZWVuWCkpO1xuICAgICAgY29uc3QgbHkgPSBNYXRoLm1heChcbiAgICAgICAgcGxheVkgKyAxOCxcbiAgICAgICAgTWF0aC5taW4ocGxheVkgKyBwbGF5U2l6ZSAtIDE4LCBwdWxsU2NyZWVuWSArIChwdWxsU2NyZWVuWSA+IHN5ID8gMjQgOiAtMjQpKVxuICAgICAgKTtcbiAgICAgIGN0eC5mb250ID0gJzcwMCAxM3B4IFwiQ2Fycm9tRGlzcGxheVwiLCBzeXN0ZW0tdWksIHNhbnMtc2VyaWYnO1xuICAgICAgY29uc3QgdHcgPSBjdHgubWVhc3VyZVRleHQobGFiZWwpLndpZHRoO1xuICAgICAgY29uc3QgYncgPSB0dyArIDE2O1xuICAgICAgY29uc3QgYmggPSAyMjtcbiAgICAgIHRoaXMucm91bmRSZWN0UGF0aChjdHgsIGx4IC0gYncgLyAyLCBseSAtIGJoIC8gMiwgYncsIGJoLCAxMSk7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjU1LCAyNDgsIDI0NiwgMC45NSknO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjZDk4YTlhJztcbiAgICAgIGN0eC5saW5lV2lkdGggPSAxLjY7XG4gICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJyM3YjNjNGQnO1xuICAgICAgY3R4LnRleHRBbGlnbiA9ICdjZW50ZXInO1xuICAgICAgY3R4LnRleHRCYXNlbGluZSA9ICdtaWRkbGUnO1xuICAgICAgY3R4LmZpbGxUZXh0KGxhYmVsLCBseCwgbHkgKyAwLjUpO1xuICAgIH1cblxuICAgIGN0eC5yZXN0b3JlKCk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdQaWVjZShcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICBwOiBQaWVjZSxcbiAgICBwbGF5WDogbnVtYmVyLFxuICAgIHBsYXlZOiBudW1iZXIsXG4gICAgcGxheVNpemU6IG51bWJlcixcbiAgICBzdHJpa2VyU2tpbjogU3RyaWtlclNraW4sXG4gICAgY29pblNldDogQ29pblNldElkXG4gICk6IHZvaWQge1xuICAgIGNvbnN0IHB4ID0gcGxheVggKyBwLnggKiBwbGF5U2l6ZTtcbiAgICBjb25zdCBweSA9IHBsYXlZICsgcC55ICogcGxheVNpemU7XG4gICAgbGV0IHNjYWxlID0gMTtcbiAgICBsZXQgYWxwaGEgPSAxO1xuXG4gICAgaWYgKHAucG9ja2V0aW5nKSB7XG4gICAgICBjb25zdCB0ID0gcC5wb2NrZXRpbmcucHJvZ3Jlc3M7XG4gICAgICBzY2FsZSA9IE1hdGgubWF4KDAuMTgsIDEgLSB0ICogMC44Mik7XG4gICAgICBhbHBoYSA9IE1hdGgubWF4KDAsIDEgLSB0ICogMC45NSk7XG4gICAgfVxuXG4gICAgY29uc3QgciA9IHAucmFkaXVzICogcGxheVNpemUgKiBzY2FsZTtcblxuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4Lmdsb2JhbEFscGhhID0gYWxwaGE7XG5cbiAgICAvLyBUaGVtZWQgZ2xvdyBhdXJhIHVuZGVybmVhdGggc3RyaWtlclxuICAgIGlmIChwLmtpbmQgPT09ICdzdHJpa2VyJyAmJiAhcC5wb2NrZXRpbmcpIHtcbiAgICAgIGNvbnN0IHNEZWYgPSBnZXRTdHJpa2VyRGVmKHN0cmlrZXJTa2luKTtcbiAgICAgIGNvbnN0IGhhbG8gPSBjdHguY3JlYXRlUmFkaWFsR3JhZGllbnQocHgsIHB5LCByICogMC43MiwgcHgsIHB5LCByICogMS41Mik7XG4gICAgICBoYWxvLmFkZENvbG9yU3RvcCgwLCBzRGVmLnBhbGV0dGUuZ2xvdyk7XG4gICAgICBoYWxvLmFkZENvbG9yU3RvcCgwLjYsIHNEZWYucGFsZXR0ZS5nbG93LnJlcGxhY2UoL1tcXGQuXStcXCkkLywgJzAuMiknKSk7XG4gICAgICBoYWxvLmFkZENvbG9yU3RvcCgxLCAncmdiYSgyNTUsIDI1NSwgMjU1LCAwKScpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYyhweCwgcHksIHIgKiAxLjUyLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gaGFsbztcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgfVxuXG4gICAgLy8gR3JvdW5kZWQgc29mdCBjb250YWN0IHNoYWRvd1xuICAgIGlmICghcC5wb2NrZXRpbmcpIHtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMocHggKyByICogMC4xMywgcHkgKyByICogMC4xOCwgciAqIDEuMDMsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgxMTYsIDY4LCA2MCwgMC4yOCknO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9XG5cbiAgICBjdHgudHJhbnNsYXRlKHB4LCBweSk7XG4gICAgY3R4LnJvdGF0ZShwLmFuZ2xlKTtcblxuICAgIGlmIChwLmtpbmQgPT09ICdzdHJpa2VyJykge1xuICAgICAgdGhpcy5kcmF3U3RyaWtlcihjdHgsIHIsIHN0cmlrZXJTa2luKTtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy5kcmF3VGhlbWVkQ29pbihjdHgsIHIsIHAua2luZCwgY29pblNldCk7XG4gICAgfVxuXG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd1N0YXJTaGFwZShcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICBwb2ludHM6IG51bWJlcixcbiAgICBvdXRlclI6IG51bWJlcixcbiAgICBpbm5lclI6IG51bWJlclxuICApOiB2b2lkIHtcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBwb2ludHMgKiAyOyBpKyspIHtcbiAgICAgIGNvbnN0IHJhZCA9IGkgJSAyID09PSAwID8gb3V0ZXJSIDogaW5uZXJSO1xuICAgICAgY29uc3QgYSA9IChpICogTWF0aC5QSSkgLyBwb2ludHMgLSBNYXRoLlBJIC8gMjtcbiAgICAgIGlmIChpID09PSAwKSBjdHgubW92ZVRvKE1hdGguY29zKGEpICogcmFkLCBNYXRoLnNpbihhKSAqIHJhZCk7XG4gICAgICBlbHNlIGN0eC5saW5lVG8oTWF0aC5jb3MoYSkgKiByYWQsIE1hdGguc2luKGEpICogcmFkKTtcbiAgICB9XG4gICAgY3R4LmNsb3NlUGF0aCgpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3VGhlbWVkQ29pbihcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICByOiBudW1iZXIsXG4gICAga2luZDogJ3doaXRlJyB8ICdibGFjaycgfCAncXVlZW4nLFxuICAgIGNvaW5TZXQ6IENvaW5TZXRJZFxuICApOiB2b2lkIHtcbiAgICBjb25zdCBzZXQgPSBnZXRDb2luU2V0RGVmKGNvaW5TZXQpO1xuXG4gICAgaWYgKGtpbmQgPT09ICd3aGl0ZScpIHtcbiAgICAgIGNvbnN0IGMgPSBzZXQubGlnaHQ7XG4gICAgICBjb25zdCBnID0gY3R4LmNyZWF0ZVJhZGlhbEdyYWRpZW50KC1yICogMC4zMiwgLXIgKiAwLjMyLCByICogMC4wNSwgMCwgMCwgcik7XG4gICAgICBnLmFkZENvbG9yU3RvcCgwLCBjLmMwKTtcbiAgICAgIGcuYWRkQ29sb3JTdG9wKDAuNTUsIGMuYzEpO1xuICAgICAgZy5hZGRDb2xvclN0b3AoMC44NiwgYy5jMik7XG4gICAgICBnLmFkZENvbG9yU3RvcCgxLCBjLmMzKTtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMoMCwgMCwgciwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9IGc7XG4gICAgICBjdHguZmlsbCgpO1xuXG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSBjLnJpbTtcbiAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLjIsIHIgKiAwLjA4KTtcbiAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgLy8gSW5uZXIgdHVybmVkIHJpbmdcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMoMCwgMCwgciAqIDAuNzUsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9IGMuZGV0YWlsO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDAuOSwgciAqIDAuMDU1KTtcbiAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgLy8gVGhlbWUtc3BlY2lmaWMgY2VudGVyIG1vdGlmXG4gICAgICBpZiAoc2V0Lm1vdGlmID09PSAnc2FrdXJhJykge1xuICAgICAgICB0aGlzLmRyYXdTYWt1cmFGbG93ZXIoY3R4LCAwLCAwLCByICogMC40NiwgYy5hY2NlbnQsIGMuZGV0YWlsLCBjLnJpbSk7XG4gICAgICB9IGVsc2UgaWYgKHNldC5tb3RpZiA9PT0gJ3JveWFsJykge1xuICAgICAgICB0aGlzLmRyYXdTdGFyU2hhcGUoY3R4LCA4LCByICogMC40OCwgciAqIDAuMjQpO1xuICAgICAgICBjdHguZmlsbFN0eWxlID0gYy5hY2NlbnQ7XG4gICAgICAgIGN0eC5maWxsKCk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IGMuZGV0YWlsO1xuICAgICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMC44LCByICogMC4wNDUpO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICB9IGVsc2UgaWYgKHNldC5tb3RpZiA9PT0gJ2phZGUnKSB7XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4LmFyYygwLCAwLCByICogMC40MiwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPSBjLmRldGFpbDtcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEuMiwgciAqIDAuMDY1KTtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5hcmMoMCwgMCwgciAqIDAuMTYsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgICAgY3R4LmZpbGxTdHlsZSA9IGMucmltO1xuICAgICAgICBjdHguZmlsbCgpO1xuICAgICAgfSBlbHNlIGlmIChzZXQubW90aWYgPT09ICduZW9uJykge1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGZvciAobGV0IGkgPSAwOyBpIDwgNjsgaSsrKSB7XG4gICAgICAgICAgY29uc3QgYSA9IChpICogTWF0aC5QSSkgLyAzO1xuICAgICAgICAgIGNvbnN0IHggPSBNYXRoLmNvcyhhKSAqIHIgKiAwLjQ0O1xuICAgICAgICAgIGNvbnN0IHkgPSBNYXRoLnNpbihhKSAqIHIgKiAwLjQ0O1xuICAgICAgICAgIGlmIChpID09PSAwKSBjdHgubW92ZVRvKHgsIHkpO1xuICAgICAgICAgIGVsc2UgY3R4LmxpbmVUbyh4LCB5KTtcbiAgICAgICAgfVxuICAgICAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IGMuZGV0YWlsO1xuICAgICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS4yLCByICogMC4wNik7XG4gICAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHguYXJjKDAsIDAsIHIgKiAwLjE0LCAwLCBNYXRoLlBJICogMik7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBjLmFjY2VudDtcbiAgICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIH0gZWxzZSBpZiAoc2V0Lm1vdGlmID09PSAncXVhcnR6Jykge1xuICAgICAgICB0aGlzLmRyYXdTdGFyU2hhcGUoY3R4LCA0LCByICogMC41LCByICogMC4xOCk7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBjLmFjY2VudDtcbiAgICAgICAgY3R4LmZpbGwoKTtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gYy5kZXRhaWw7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgwLjgsIHIgKiAwLjA0NSk7XG4gICAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIC8vIENlbGVzdGlhbCBjcmVzY2VudFxuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5hcmMoMCwgMCwgciAqIDAuMzYsIDAuMzUsIE1hdGguUEkgKiAyIC0gMC4zNSk7XG4gICAgICAgIGN0eC5hcmMociAqIDAuMTQsIDAsIHIgKiAwLjI4LCBNYXRoLlBJICogMiAtIDAuNTUsIDAuNTUsIHRydWUpO1xuICAgICAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBjLmFjY2VudDtcbiAgICAgICAgY3R4LmZpbGwoKTtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gYy5kZXRhaWw7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgwLjcsIHIgKiAwLjA0KTtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgfVxuXG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHguZWxsaXBzZSgtciAqIDAuMjgsIC1yICogMC4zLCByICogMC4zNCwgciAqIDAuMTUsIC1NYXRoLlBJIC8gNCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9IGMuc3BlY3VsYXI7XG4gICAgICBjdHguZmlsbCgpO1xuICAgIH0gZWxzZSBpZiAoa2luZCA9PT0gJ2JsYWNrJykge1xuICAgICAgY29uc3QgYyA9IHNldC5kYXJrO1xuICAgICAgY29uc3QgZyA9IGN0eC5jcmVhdGVSYWRpYWxHcmFkaWVudCgtciAqIDAuMywgLXIgKiAwLjMsIHIgKiAwLjA1LCAwLCAwLCByKTtcbiAgICAgIGcuYWRkQ29sb3JTdG9wKDAsIGMuYzApO1xuICAgICAgZy5hZGRDb2xvclN0b3AoMC40NSwgYy5jMSk7XG4gICAgICBnLmFkZENvbG9yU3RvcCgwLjg1LCBjLmMyKTtcbiAgICAgIGcuYWRkQ29sb3JTdG9wKDEsIGMuYzMpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYygwLCAwLCByLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gZztcbiAgICAgIGN0eC5maWxsKCk7XG5cbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9IGMucmltO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEuMiwgciAqIDAuMDgpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgICBjb25zdCByaW5ncyA9IFswLjc2LCAwLjU0LCAwLjMyXTtcbiAgICAgIGZvciAoY29uc3QgZnJhYyBvZiByaW5ncykge1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5hcmMoMCwgMCwgciAqIGZyYWMsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gYy5yaW5nRGFyaztcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEsIHIgKiAwLjA1NSk7XG4gICAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5hcmMoLXIgKiAwLjAyNSwgLXIgKiAwLjAyNSwgciAqIChmcmFjIC0gMC4wNCksIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gYy5yaW5nTGlnaHQ7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgwLjcsIHIgKiAwLjA0KTtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgfVxuXG4gICAgICBpZiAoc2V0Lm1vdGlmID09PSAnbmVvbicgfHwgc2V0Lm1vdGlmID09PSAnY2VsZXN0aWFsJykge1xuICAgICAgICB0aGlzLmRyYXdTdGFyU2hhcGUoY3R4LCA0LCByICogMC4yNiwgciAqIDAuMSk7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBjLnJpbTtcbiAgICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIH1cblxuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmVsbGlwc2UoLXIgKiAwLjI4LCAtciAqIDAuMywgciAqIDAuMzIsIHIgKiAwLjE0LCAtTWF0aC5QSSAvIDQsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBjLnNwZWN1bGFyO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9IGVsc2Uge1xuICAgICAgLy8gUXVlZW4gQ29pblxuICAgICAgY29uc3QgcSA9IHNldC5xdWVlbjtcbiAgICAgIGNvbnN0IGcgPSBjdHguY3JlYXRlUmFkaWFsR3JhZGllbnQoLXIgKiAwLjMyLCAtciAqIDAuMzIsIHIgKiAwLjA1LCAwLCAwLCByKTtcbiAgICAgIGcuYWRkQ29sb3JTdG9wKDAsIHEuYzApO1xuICAgICAgZy5hZGRDb2xvclN0b3AoMC40NSwgcS5jMSk7XG4gICAgICBnLmFkZENvbG9yU3RvcCgwLjg0LCBxLmMyKTtcbiAgICAgIGcuYWRkQ29sb3JTdG9wKDEsIHEuYzMpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYygwLCAwLCByLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gZztcbiAgICAgIGN0eC5maWxsKCk7XG5cbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9IHEucmltO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEuNSwgciAqIDAuMDkpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHguYXJjKDAsIDAsIHIgKiAwLjc0LCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSBxLnJpbmc7XG4gICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMSwgciAqIDAuMDUpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgICAvLyBUaGVtZWQgUXVlZW4gQ2VudGVyIEVtYmxlbVxuICAgICAgY3R4LnNhdmUoKTtcbiAgICAgIGNvbnN0IGhzID0gciAqIDAuNDQ7XG4gICAgICBjb25zdCBoZyA9IGN0eC5jcmVhdGVMaW5lYXJHcmFkaWVudCgwLCAtaHMsIDAsIGhzKTtcbiAgICAgIGhnLmFkZENvbG9yU3RvcCgwLCBxLmVtYmxlbVRvcCk7XG4gICAgICBoZy5hZGRDb2xvclN0b3AoMC41LCBxLmVtYmxlbU1pZCk7XG4gICAgICBoZy5hZGRDb2xvclN0b3AoMSwgcS5lbWJsZW1Cb3QpO1xuXG4gICAgICBpZiAoc2V0Lm1vdGlmID09PSAncm95YWwnKSB7XG4gICAgICAgIC8vIFNvdmVyZWlnbiBDcm93blxuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5tb3ZlVG8oLWhzICogMC44NSwgaHMgKiAwLjU1KTtcbiAgICAgICAgY3R4LmxpbmVUbygtaHMgKiAwLjk1LCAtaHMgKiAwLjM1KTtcbiAgICAgICAgY3R4LmxpbmVUbygtaHMgKiAwLjM1LCBocyAqIDAuMDgpO1xuICAgICAgICBjdHgubGluZVRvKDAsIC1ocyAqIDAuNjUpO1xuICAgICAgICBjdHgubGluZVRvKGhzICogMC4zNSwgaHMgKiAwLjA4KTtcbiAgICAgICAgY3R4LmxpbmVUbyhocyAqIDAuOTUsIC1ocyAqIDAuMzUpO1xuICAgICAgICBjdHgubGluZVRvKGhzICogMC44NSwgaHMgKiAwLjU1KTtcbiAgICAgICAgY3R4LmNsb3NlUGF0aCgpO1xuICAgICAgfSBlbHNlIGlmIChzZXQubW90aWYgPT09ICduZW9uJyB8fCBzZXQubW90aWYgPT09ICdjZWxlc3RpYWwnKSB7XG4gICAgICAgIC8vIFJhZGlhbnQgNi1Qb2ludCBTdGFyXG4gICAgICAgIHRoaXMuZHJhd1N0YXJTaGFwZShjdHgsIDYsIGhzICogMC45NSwgaHMgKiAwLjQyKTtcbiAgICAgIH0gZWxzZSBpZiAoc2V0Lm1vdGlmID09PSAnamFkZScpIHtcbiAgICAgICAgLy8gTG90dXMgRGlhbW9uZFxuICAgICAgICB0aGlzLmRyYXdTdGFyU2hhcGUoY3R4LCA4LCBocyAqIDAuOTIsIGhzICogMC40NSk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICAvLyBHbGVhbWluZyBHb2xkIEhlYXJ0IChTYWt1cmEgJiBSb3NlIFF1YXJ0eilcbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHgubW92ZVRvKDAsIGhzICogMC43NSk7XG4gICAgICAgIGN0eC5iZXppZXJDdXJ2ZVRvKC1ocyAqIDEuMjUsIGhzICogMC4wNSwgLWhzICogMC45NSwgLWhzICogMC45NSwgMCwgLWhzICogMC4yOCk7XG4gICAgICAgIGN0eC5iZXppZXJDdXJ2ZVRvKGhzICogMC45NSwgLWhzICogMC45NSwgaHMgKiAxLjI1LCBocyAqIDAuMDUsIDAsIGhzICogMC43NSk7XG4gICAgICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICAgIH1cbiAgICAgIGN0eC5maWxsU3R5bGUgPSBoZztcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSBxLmVtYmxlbVN0cm9rZTtcbiAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgwLjgsIHIgKiAwLjA0KTtcbiAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgIGN0eC5yZXN0b3JlKCk7XG5cbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5lbGxpcHNlKC1yICogMC4yOCwgLXIgKiAwLjMsIHIgKiAwLjMyLCByICogMC4xNCwgLU1hdGguUEkgLyA0LCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjU1LCAyNTUsIDI1NSwgMC40MiknO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIGRyYXdTdHJpa2VyKGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJELCByOiBudW1iZXIsIHNraW46IFN0cmlrZXJTa2luKTogdm9pZCB7XG4gICAgY29uc3QgZGVmID0gZ2V0U3RyaWtlckRlZihza2luKTtcbiAgICBjb25zdCBwYWwgPSBkZWYucGFsZXR0ZTtcblxuICAgIGNvbnN0IGcgPSBjdHguY3JlYXRlUmFkaWFsR3JhZGllbnQoLXIgKiAwLjMsIC1yICogMC4zLCByICogMC4wNiwgMCwgMCwgcik7XG4gICAgZy5hZGRDb2xvclN0b3AoMCwgcGFsLmMwKTtcbiAgICBnLmFkZENvbG9yU3RvcCgwLjU4LCBwYWwuYzEpO1xuICAgIGcuYWRkQ29sb3JTdG9wKDAuODgsIHBhbC5jMik7XG4gICAgZy5hZGRDb2xvclN0b3AoMSwgcGFsLnJpbSk7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5hcmMoMCwgMCwgciwgMCwgTWF0aC5QSSAqIDIpO1xuICAgIGN0eC5maWxsU3R5bGUgPSBnO1xuICAgIGN0eC5maWxsKCk7XG5cbiAgICAvLyBPdXRlciBtZXRhbGxpYy9uZW9uIHJpbVxuICAgIGN0eC5zdHJva2VTdHlsZSA9IHBhbC5yaW07XG4gICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDIsIHIgKiAwLjA5NSk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgLy8gRGVsaWNhdGUgaW5uZXIgZmlsaWdyZWUgcmluZ1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguYXJjKDAsIDAsIHIgKiAwLjc4LCAwLCBNYXRoLlBJICogMik7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gcGFsLmFjY2VudDtcbiAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS40LCByICogMC4wNjUpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIC8vIDggcGVyaW1ldGVyIGJlYWRzL3N0dWRzICh2aXNpYmxlIHNwaW4gd2hlbiBmbGlja2VkISlcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IDg7IGkrKykge1xuICAgICAgY29uc3QgYSA9IChpICogTWF0aC5QSSAqIDIpIC8gODtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMoTWF0aC5jb3MoYSkgKiByICogMC43OCwgTWF0aC5zaW4oYSkgKiByICogMC43OCwgTWF0aC5tYXgoMS42LCByICogMC4wOSksIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBpICUgMiA9PT0gMCA/IHBhbC5kb3QgOiBwYWwuYWNjZW50O1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9IHBhbC5yaW07XG4gICAgICBjdHgubGluZVdpZHRoID0gMC43O1xuICAgICAgY3R4LnN0cm9rZSgpO1xuICAgIH1cblxuICAgIC8vIENlbnRlciBjcnlzdGFsL21lZGFsbGlvbiBjb3JlXG4gICAgY29uc3QgaW5uZXJHID0gY3R4LmNyZWF0ZVJhZGlhbEdyYWRpZW50KC1yICogMC4xNiwgLXIgKiAwLjE2LCByICogMC4wNCwgMCwgMCwgciAqIDAuNTUpO1xuICAgIGlubmVyRy5hZGRDb2xvclN0b3AoMCwgZGVmLm1vdGlmID09PSAnY3liZXInID8gJyMzYTRiODInIDogJyNmZmZmZmYnKTtcbiAgICBpbm5lckcuYWRkQ29sb3JTdG9wKDAuNTUsIHBhbC5jMCk7XG4gICAgaW5uZXJHLmFkZENvbG9yU3RvcCgxLCBwYWwuYzEpO1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguYXJjKDAsIDAsIHIgKiAwLjU0LCAwLCBNYXRoLlBJICogMik7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGlubmVyRztcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgLy8gVW5pcXVlIFN0cmlrZXIgQ2VudGVyIEVtYmxlbSBieSBUaGVtZVxuICAgIGN0eC5zYXZlKCk7XG4gICAgaWYgKGRlZi5tb3RpZiA9PT0gJ3Nha3VyYScpIHtcbiAgICAgIHRoaXMuZHJhd1Nha3VyYUZsb3dlcihjdHgsIDAsIDAsIHIgKiAwLjM2LCAnI2ZmYjljYycsICcjZDk3YTk2JywgJyNmN2Q1OGInKTtcbiAgICB9IGVsc2UgaWYgKGRlZi5tb3RpZiA9PT0gJ2NyeXN0YWwnKSB7XG4gICAgICB0aGlzLmRyYXdTdGFyU2hhcGUoY3R4LCA0LCByICogMC4zOCwgciAqIDAuMTQpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjZjI4YmI2JztcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSAnI2ZmZmZmZic7XG4gICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMSwgciAqIDAuMDQ1KTtcbiAgICAgIGN0eC5zdHJva2UoKTtcbiAgICB9IGVsc2UgaWYgKGRlZi5tb3RpZiA9PT0gJ2xvdHVzJykge1xuICAgICAgdGhpcy5kcmF3U3RhclNoYXBlKGN0eCwgOCwgciAqIDAuMzYsIHIgKiAwLjE4KTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSAnIzM5YTg3Yyc7XG4gICAgICBjdHguZmlsbCgpO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJyNmN2RmOTQnO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEsIHIgKiAwLjA0NSk7XG4gICAgICBjdHguc3Ryb2tlKCk7XG4gICAgfSBlbHNlIGlmIChkZWYubW90aWYgPT09ICdjcm93bicpIHtcbiAgICAgIGNvbnN0IGhzID0gciAqIDAuMzQ7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHgubW92ZVRvKC1ocyAqIDAuODUsIGhzICogMC41Mik7XG4gICAgICBjdHgubGluZVRvKC1ocyAqIDAuOTUsIC1ocyAqIDAuMzUpO1xuICAgICAgY3R4LmxpbmVUbygtaHMgKiAwLjM1LCBocyAqIDAuMDgpO1xuICAgICAgY3R4LmxpbmVUbygwLCAtaHMgKiAwLjYyKTtcbiAgICAgIGN0eC5saW5lVG8oaHMgKiAwLjM1LCBocyAqIDAuMDgpO1xuICAgICAgY3R4LmxpbmVUbyhocyAqIDAuOTUsIC1ocyAqIDAuMzUpO1xuICAgICAgY3R4LmxpbmVUbyhocyAqIDAuODUsIGhzICogMC41Mik7XG4gICAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJyNlNjM5NTYnO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjOWM2MjEyJztcbiAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLCByICogMC4wNDUpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuICAgIH0gZWxzZSBpZiAoZGVmLm1vdGlmID09PSAnY3liZXInKSB7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBmb3IgKGxldCBpID0gMDsgaSA8IDY7IGkrKykge1xuICAgICAgICBjb25zdCBhID0gKGkgKiBNYXRoLlBJKSAvIDM7XG4gICAgICAgIGNvbnN0IHggPSBNYXRoLmNvcyhhKSAqIHIgKiAwLjM0O1xuICAgICAgICBjb25zdCB5ID0gTWF0aC5zaW4oYSkgKiByICogMC4zNDtcbiAgICAgICAgaWYgKGkgPT09IDApIGN0eC5tb3ZlVG8oeCwgeSk7XG4gICAgICAgIGVsc2UgY3R4LmxpbmVUbyh4LCB5KTtcbiAgICAgIH1cbiAgICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjNDhmMGZmJztcbiAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLjUsIHIgKiAwLjA2NSk7XG4gICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHguYXJjKDAsIDAsIHIgKiAwLjEyLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJyNmZjUyYjgnO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9IGVsc2UgaWYgKGRlZi5tb3RpZiA9PT0gJ2NyZXNjZW50Jykge1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYygtciAqIDAuMDMsIDAsIHIgKiAwLjMsIDAuMzUsIE1hdGguUEkgKiAyIC0gMC4zNSk7XG4gICAgICBjdHguYXJjKHIgKiAwLjA5LCAwLCByICogMC4yMywgTWF0aC5QSSAqIDIgLSAwLjU1LCAwLjU1LCB0cnVlKTtcbiAgICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSAnI2YyY2I3Mic7XG4gICAgICBjdHguZmlsbCgpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYyhyICogMC4xNiwgLXIgKiAwLjA1LCByICogMC4wNiwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjZmZmZmZmJztcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgfSBlbHNlIGlmIChkZWYubW90aWYgPT09ICdwaG9lbml4Jykge1xuICAgICAgdGhpcy5kcmF3U3RhclNoYXBlKGN0eCwgNiwgciAqIDAuMzgsIHIgKiAwLjE2KTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSAnI2ZmNGIzZSc7XG4gICAgICBjdHguZmlsbCgpO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJyNmZmU4OTQnO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEsIHIgKiAwLjA0NSk7XG4gICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHguYXJjKDAsIDAsIHIgKiAwLjEyLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJyNmZmY1Y2MnO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9XG4gICAgY3R4LnJlc3RvcmUoKTtcblxuICAgIC8vIEdsb3NzeSBzcGVjdWxhciBjcmVzY2VudFxuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguZWxsaXBzZSgtciAqIDAuMjQsIC1yICogMC4yOCwgciAqIDAuMzYsIHIgKiAwLjE3LCAtTWF0aC5QSSAvIDQsIDAsIE1hdGguUEkgKiAyKTtcbiAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjU1LCAyNTUsIDI1NSwgMC41OCknO1xuICAgIGN0eC5maWxsKCk7XG4gIH1cblxuICAvKiogUmVuZGVyIGEgY3Jpc3AgaGlnaC1EUEkgbGl2ZSBzaG93Y2FzZSBvZiBhIFN0cmlrZXIgKyBDb2luIFNldCBvbnRvIGEgU2hvcCBwcmV2aWV3IGNhbnZhcyAqL1xuICBwdWJsaWMgcmVuZGVyQ29zbWV0aWNQcmV2aWV3KFxuICAgIHRhcmdldENhbnZhczogSFRNTENhbnZhc0VsZW1lbnQsXG4gICAgc3RyaWtlclNraW46IFN0cmlrZXJTa2luLFxuICAgIGNvaW5TZXQ6IENvaW5TZXRJZCxcbiAgICBmb2N1czogJ3N0cmlrZXInIHwgJ2NvaW5zJ1xuICApOiB2b2lkIHtcbiAgICBjb25zdCBkcHIgPSBNYXRoLm1pbih3aW5kb3cuZGV2aWNlUGl4ZWxSYXRpbyB8fCAxLCAyKTtcbiAgICBjb25zdCBjc3NXID0gdGFyZ2V0Q2FudmFzLmNsaWVudFdpZHRoIHx8IDI4MDtcbiAgICBjb25zdCBjc3NIID0gdGFyZ2V0Q2FudmFzLmNsaWVudEhlaWdodCB8fCAxMTA7XG4gICAgaWYgKHRhcmdldENhbnZhcy53aWR0aCAhPT0gTWF0aC5yb3VuZChjc3NXICogZHByKSB8fCB0YXJnZXRDYW52YXMuaGVpZ2h0ICE9PSBNYXRoLnJvdW5kKGNzc0ggKiBkcHIpKSB7XG4gICAgICB0YXJnZXRDYW52YXMud2lkdGggPSBNYXRoLnJvdW5kKGNzc1cgKiBkcHIpO1xuICAgICAgdGFyZ2V0Q2FudmFzLmhlaWdodCA9IE1hdGgucm91bmQoY3NzSCAqIGRwcik7XG4gICAgfVxuICAgIGNvbnN0IGN0eCA9IHRhcmdldENhbnZhcy5nZXRDb250ZXh0KCcyZCcpO1xuICAgIGlmICghY3R4KSByZXR1cm47XG5cbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC5zZXRUcmFuc2Zvcm0oZHByLCAwLCAwLCBkcHIsIDAsIDApO1xuICAgIGN0eC5jbGVhclJlY3QoMCwgMCwgY3NzVywgY3NzSCk7XG5cbiAgICAvLyBXYXJtIG1hcGxlIG1pbmkgYm9hcmQgYmFja2Ryb3BcbiAgICBjb25zdCBiZyA9IGN0eC5jcmVhdGVSYWRpYWxHcmFkaWVudChjc3NXICogMC41LCBjc3NIICogMC41LCAxMCwgY3NzVyAqIDAuNSwgY3NzSCAqIDAuNSwgY3NzVyAqIDAuNik7XG4gICAgYmcuYWRkQ29sb3JTdG9wKDAsICcjZmFlY2Q5Jyk7XG4gICAgYmcuYWRkQ29sb3JTdG9wKDEsICcjZThjZGE4Jyk7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGJnO1xuICAgIHRoaXMucm91bmRSZWN0UGF0aChjdHgsIDAsIDAsIGNzc1csIGNzc0gsIDE2KTtcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgLy8gRGVjb3JhdGl2ZSByb3NlIGJhc2VsaW5lIGFjcm9zcyB0aGUgcHJldmlld1xuICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDE5NywgMTI2LCAxMzUsIDAuNDUpJztcbiAgICBjdHgubGluZVdpZHRoID0gMS41O1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHgubW92ZVRvKDE2LCBjc3NIICogMC41IC0gMTQpO1xuICAgIGN0eC5saW5lVG8oY3NzVyAtIDE2LCBjc3NIICogMC41IC0gMTQpO1xuICAgIGN0eC5tb3ZlVG8oMTYsIGNzc0ggKiAwLjUgKyAxNCk7XG4gICAgY3R4LmxpbmVUbyhjc3NXIC0gMTYsIGNzc0ggKiAwLjUgKyAxNCk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgY29uc3QgZHJhd1NoYWRvd2VkID0gKGN4OiBudW1iZXIsIGN5OiBudW1iZXIsIHI6IG51bWJlciwgZHJhd0ZuOiAoKSA9PiB2b2lkKSA9PiB7XG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYyhjeCArIHIgKiAwLjEyLCBjeSArIHIgKiAwLjE2LCByICogMS4wMywgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDExNiwgNjgsIDYwLCAwLjI1KSc7XG4gICAgICBjdHguZmlsbCgpO1xuICAgICAgY3R4LnRyYW5zbGF0ZShjeCwgY3kpO1xuICAgICAgZHJhd0ZuKCk7XG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH07XG5cbiAgICBjb25zdCBjeSA9IGNzc0ggKiAwLjU7XG4gICAgaWYgKGZvY3VzID09PSAnc3RyaWtlcicpIHtcbiAgICAgIGNvbnN0IHNEZWYgPSBnZXRTdHJpa2VyRGVmKHN0cmlrZXJTa2luKTtcbiAgICAgIGNvbnN0IHNyID0gTWF0aC5taW4oY3NzSCAqIDAuMzYsIDM2KTtcbiAgICAgIC8vIEdsb3cgaGFsb1xuICAgICAgY29uc3QgaGFsbyA9IGN0eC5jcmVhdGVSYWRpYWxHcmFkaWVudChjc3NXICogMC41LCBjeSwgc3IgKiAwLjcsIGNzc1cgKiAwLjUsIGN5LCBzciAqIDEuNTUpO1xuICAgICAgaGFsby5hZGRDb2xvclN0b3AoMCwgc0RlZi5wYWxldHRlLmdsb3cpO1xuICAgICAgaGFsby5hZGRDb2xvclN0b3AoMSwgJ3JnYmEoMjU1LDI1NSwyNTUsMCknKTtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMoY3NzVyAqIDAuNSwgY3ksIHNyICogMS41NSwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9IGhhbG87XG4gICAgICBjdHguZmlsbCgpO1xuXG4gICAgICBjb25zdCBjciA9IHNyICogMC42NDtcbiAgICAgIGRyYXdTaGFkb3dlZChjc3NXICogMC4yMiwgY3ksIGNyLCAoKSA9PiB0aGlzLmRyYXdUaGVtZWRDb2luKGN0eCwgY3IsICd3aGl0ZScsIGNvaW5TZXQpKTtcbiAgICAgIGRyYXdTaGFkb3dlZChjc3NXICogMC43OCwgY3ksIGNyLCAoKSA9PiB0aGlzLmRyYXdUaGVtZWRDb2luKGN0eCwgY3IsICdibGFjaycsIGNvaW5TZXQpKTtcbiAgICAgIGRyYXdTaGFkb3dlZChjc3NXICogMC41LCBjeSwgc3IsICgpID0+IHRoaXMuZHJhd1N0cmlrZXIoY3R4LCBzciwgc3RyaWtlclNraW4pKTtcbiAgICB9IGVsc2Uge1xuICAgICAgY29uc3QgY3IgPSBNYXRoLm1pbihjc3NIICogMC4zMSwgMzEpO1xuICAgICAgZHJhd1NoYWRvd2VkKGNzc1cgKiAwLjI0LCBjeSwgY3IsICgpID0+IHRoaXMuZHJhd1RoZW1lZENvaW4oY3R4LCBjciwgJ3doaXRlJywgY29pblNldCkpO1xuICAgICAgZHJhd1NoYWRvd2VkKGNzc1cgKiAwLjUsIGN5LCBjciAqIDEuMDYsICgpID0+IHRoaXMuZHJhd1RoZW1lZENvaW4oY3R4LCBjciAqIDEuMDYsICdxdWVlbicsIGNvaW5TZXQpKTtcbiAgICAgIGRyYXdTaGFkb3dlZChjc3NXICogMC43NiwgY3ksIGNyLCAoKSA9PiB0aGlzLmRyYXdUaGVtZWRDb2luKGN0eCwgY3IsICdibGFjaycsIGNvaW5TZXQpKTtcbiAgICB9XG5cbiAgICBjdHgucmVzdG9yZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3UGFydGljbGVzKFxuICAgIGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJELFxuICAgIHBsYXlYOiBudW1iZXIsXG4gICAgcGxheVk6IG51bWJlcixcbiAgICBwbGF5U2l6ZTogbnVtYmVyXG4gICk6IHZvaWQge1xuICAgIGZvciAoY29uc3QgcCBvZiB0aGlzLnBhcnRpY2xlcykge1xuICAgICAgY29uc3QgdCA9IHAubGlmZSAvIHAubWF4TGlmZTtcbiAgICAgIGNvbnN0IGFscGhhID0gTWF0aC5tYXgoMCwgMSAtIHQpO1xuICAgICAgY29uc3Qgc3ggPSBwbGF5WCArIHAueCAqIHBsYXlTaXplO1xuICAgICAgY29uc3Qgc3kgPSBwbGF5WSArIHAueSAqIHBsYXlTaXplO1xuXG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgY3R4Lmdsb2JhbEFscGhhID0gYWxwaGE7XG4gICAgICBpZiAocC5raW5kID09PSAnZHVzdCcpIHtcbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHguYXJjKHN4LCBzeSwgcC5zaXplICogKDAuNyArIHQgKiAwLjgpLCAwLCBNYXRoLlBJICogMik7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBwLmNvbG9yO1xuICAgICAgICBjdHguZmlsbCgpO1xuICAgICAgfSBlbHNlIGlmIChwLmtpbmQgPT09ICdwZXRhbCcpIHtcbiAgICAgICAgY3R4LnRyYW5zbGF0ZShzeCwgc3kpO1xuICAgICAgICBjdHgucm90YXRlKHQgKiA0LjUgKyBwLnggKiAxMik7XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4LmVsbGlwc2UoMCwgMCwgcC5zaXplICogMS4xLCBwLnNpemUgKiAwLjU1LCAwLCAwLCBNYXRoLlBJICogMik7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBwLmNvbG9yO1xuICAgICAgICBjdHguZmlsbCgpO1xuICAgICAgfSBlbHNlIGlmIChwLmtpbmQgPT09ICdyaW5nJykge1xuICAgICAgICBjb25zdCByYWRpdXMgPSBwLnNpemUgKiBwbGF5U2l6ZSAqICgwLjQ1ICsgdCAqIDAuODUpO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5hcmMoc3gsIHN5LCByYWRpdXMsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gcC5jb2xvcjtcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEuNCwgMy40ICogKDEgLSB0KSk7XG4gICAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IHAuY29sb3I7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLjIsIHAuc2l6ZSAqICgxIC0gdCAqIDAuNSkpO1xuICAgICAgICBjdHgubGluZUNhcCA9ICdyb3VuZCc7XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4Lm1vdmVUbyhzeCwgc3kpO1xuICAgICAgICBjdHgubGluZVRvKHN4IC0gcC52eCAqIHBsYXlTaXplICogMC4wMzIsIHN5IC0gcC52eSAqIHBsYXlTaXplICogMC4wMzIpO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICB9XG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgcm91bmRSZWN0UGF0aChcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICB4OiBudW1iZXIsXG4gICAgeTogbnVtYmVyLFxuICAgIHc6IG51bWJlcixcbiAgICBoOiBudW1iZXIsXG4gICAgcjogbnVtYmVyXG4gICk6IHZvaWQge1xuICAgIGNvbnN0IHJhZCA9IE1hdGgubWluKHIsIHcgLyAyLCBoIC8gMik7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oeCArIHJhZCwgeSk7XG4gICAgY3R4LmxpbmVUbyh4ICsgdyAtIHJhZCwgeSk7XG4gICAgY3R4LnF1YWRyYXRpY0N1cnZlVG8oeCArIHcsIHksIHggKyB3LCB5ICsgcmFkKTtcbiAgICBjdHgubGluZVRvKHggKyB3LCB5ICsgaCAtIHJhZCk7XG4gICAgY3R4LnF1YWRyYXRpY0N1cnZlVG8oeCArIHcsIHkgKyBoLCB4ICsgdyAtIHJhZCwgeSArIGgpO1xuICAgIGN0eC5saW5lVG8oeCArIHJhZCwgeSArIGgpO1xuICAgIGN0eC5xdWFkcmF0aWNDdXJ2ZVRvKHgsIHkgKyBoLCB4LCB5ICsgaCAtIHJhZCk7XG4gICAgY3R4LmxpbmVUbyh4LCB5ICsgcmFkKTtcbiAgICBjdHgucXVhZHJhdGljQ3VydmVUbyh4LCB5LCB4ICsgcmFkLCB5KTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gIH1cbn1cbiIsICJpbXBvcnQge1xuICBERUZBVUxUX1BIWVNJQ1NfQ09ORklHLFxuICBjcmVhdGVQaWVjZSxcbiAgZmluZE9wZW5SZXR1cm5TcG90LFxufSBmcm9tICcuL3BoeXNpY3MnO1xuaW1wb3J0IHsgR2FtZU1vZGUsIFBoeXNpY3NDb25maWcsIFBpZWNlLCBQaWVjZUtpbmQsIFBsYXllcklkLCBSdWxlc1N0YXRlIH0gZnJvbSAnLi90eXBlcyc7XG5cbmV4cG9ydCBjb25zdCBGUkVFU1RZTEVfUE9JTlRTID0ge1xuICB3aGl0ZTogMjAsXG4gIGJsYWNrOiAxMCxcbiAgcXVlZW46IDUwLFxuICBmb3VsUGVuYWx0eTogMTAsXG4gIHRhcmdldFNjb3JlOiAxMjAsXG59IGFzIGNvbnN0O1xuXG5leHBvcnQgZnVuY3Rpb24gY3JlYXRlSW5pdGlhbFJ1bGVzU3RhdGUobW9kZTogR2FtZU1vZGUpOiBSdWxlc1N0YXRlIHtcbiAgcmV0dXJuIHtcbiAgICBtb2RlLFxuICAgIGFjdGl2ZVBsYXllcjogMSxcbiAgICBwMVNjb3JlOiAwLFxuICAgIHAyU2NvcmU6IDAsXG4gICAgcDFDb2luc0xlZnQ6IDksXG4gICAgcDJDb2luc0xlZnQ6IDksXG4gICAgcXVlZW5TdGF0ZTogJ29uLWJvYXJkJyxcbiAgICB0YXJnZXRTY29yZTogRlJFRVNUWUxFX1BPSU5UUy50YXJnZXRTY29yZSxcbiAgICB3aW5uZXI6IG51bGwsXG4gICAgd2luUmVhc29uOiAnJyxcbiAgICBzaG90Q291bnQ6IDAsXG4gICAgZm91bENvdW50OiB7IDE6IDAsIDI6IDAgfSxcbiAgICBsYXN0QmFubmVyOlxuICAgICAgbW9kZSA9PT0gJ2NsYXNzaWMnXG4gICAgICAgID8gJ1BsYXllciAxIChXaGl0ZSkgYnJlYWtzISdcbiAgICAgICAgOiBtb2RlID09PSAnZnJlZXN0eWxlJ1xuICAgICAgICAgID8gYEZpcnN0IHRvICR7RlJFRVNUWUxFX1BPSU5UUy50YXJnZXRTY29yZX0gcHRzIHdpbnMhYFxuICAgICAgICAgIDogJ1ByYWN0aWNlIE1vZGUgXHUyMDE0IFRlc3Qgc2hvdHMgZnJlZWx5JyxcbiAgICBsYXN0QmFubmVyVG9uZTogJ2luZm8nLFxuICB9O1xufVxuXG5leHBvcnQgZnVuY3Rpb24gY291bnRBY3RpdmVCeUtpbmQocGllY2VzOiBQaWVjZVtdLCBraW5kOiBQaWVjZUtpbmQpOiBudW1iZXIge1xuICBsZXQgYyA9IDA7XG4gIGZvciAoY29uc3QgcCBvZiBwaWVjZXMpIHtcbiAgICBpZiAocC5hY3RpdmUgJiYgcC5raW5kID09PSBraW5kKSBjKys7XG4gIH1cbiAgcmV0dXJuIGM7XG59XG5cbmZ1bmN0aW9uIHJldHVybkNvaW5Ub0JvYXJkKFxuICBwaWVjZXM6IFBpZWNlW10sXG4gIGtpbmQ6ICd3aGl0ZScgfCAnYmxhY2snIHwgJ3F1ZWVuJyxcbiAgY2ZnOiBQaHlzaWNzQ29uZmlnXG4pOiB2b2lkIHtcbiAgY29uc3Qgc3BvdCA9IGZpbmRPcGVuUmV0dXJuU3BvdChwaWVjZXMsIGNmZy5jb2luUmFkaXVzLCBjZmcpO1xuICAvLyBSZXVzZSBhbiBpbmFjdGl2ZSBwaWVjZSBvZiB0aGUgc2FtZSBraW5kIGlmIGF2YWlsYWJsZSwgb3RoZXJ3aXNlIGNyZWF0ZSBvbmVcbiAgY29uc3QgZXhpc3RpbmcgPSBwaWVjZXMuZmluZCgocCkgPT4gIXAuYWN0aXZlICYmIHAua2luZCA9PT0ga2luZCk7XG4gIGlmIChleGlzdGluZykge1xuICAgIGV4aXN0aW5nLnggPSBzcG90Lng7XG4gICAgZXhpc3RpbmcueSA9IHNwb3QueTtcbiAgICBleGlzdGluZy52eCA9IDA7XG4gICAgZXhpc3RpbmcudnkgPSAwO1xuICAgIGV4aXN0aW5nLmFuZ1ZlbCA9IDA7XG4gICAgZXhpc3RpbmcuYWN0aXZlID0gdHJ1ZTtcbiAgICBleGlzdGluZy5wb2NrZXRpbmcgPSBudWxsO1xuICB9IGVsc2Uge1xuICAgIHBpZWNlcy5wdXNoKGNyZWF0ZVBpZWNlKGAke2tpbmR9X3JldF8ke0RhdGUubm93KCl9YCwga2luZCwgc3BvdC54LCBzcG90LnksIGNmZykpO1xuICB9XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgU2hvdEV2YWx1YXRpb25SZXN1bHQge1xuICBrZWVwVHVybjogYm9vbGVhbjtcbiAgZm91bDogYm9vbGVhbjtcbiAgcXVlZW5Db3ZlcmVkOiBib29sZWFuO1xuICBxdWVlblJldHVybmVkOiBib29sZWFuO1xuICBiYW5uZXI6IHN0cmluZztcbiAgYmFubmVyVG9uZTogJ2luZm8nIHwgJ2dvbGQnIHwgJ2ZvdWwnIHwgJ3F1ZWVuJztcbn1cblxuLyoqXG4gKiBFdmFsdWF0ZXMgYSBjb21wbGV0ZWQgc2hvdCBhZnRlciBhbGwgYWN0aXZlIHBpZWNlcyBoYXZlIHNldHRsZWQuXG4gKiBNdXRhdGVzIGBzdGF0ZWAgYW5kIHJldHVybnMgcGllY2VzIHRvIHRoZSBib2FyZCB3aGVuIGZvdWxzIG9yIHVuY292ZXJlZCBRdWVlbnMgb2NjdXIuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBldmFsdWF0ZVNob3QoXG4gIHN0YXRlOiBSdWxlc1N0YXRlLFxuICBwaWVjZXM6IFBpZWNlW10sXG4gIHBvY2tldGVkVGhpc1Nob3Q6IFBpZWNlS2luZFtdLFxuICBjZmc6IFBoeXNpY3NDb25maWcgPSBERUZBVUxUX1BIWVNJQ1NfQ09ORklHXG4pOiBTaG90RXZhbHVhdGlvblJlc3VsdCB7XG4gIHN0YXRlLnNob3RDb3VudCsrO1xuXG4gIGNvbnN0IHBsYXllciA9IHN0YXRlLmFjdGl2ZVBsYXllcjtcbiAgY29uc3Qgb3RoZXJQbGF5ZXI6IFBsYXllcklkID0gcGxheWVyID09PSAxID8gMiA6IDE7XG5cbiAgY29uc3Qgc3RyaWtlclBvY2tldGVkID0gcG9ja2V0ZWRUaGlzU2hvdC5pbmNsdWRlcygnc3RyaWtlcicpO1xuICBjb25zdCBxdWVlblBvY2tldGVkID0gcG9ja2V0ZWRUaGlzU2hvdC5pbmNsdWRlcygncXVlZW4nKTtcbiAgY29uc3Qgd2hpdGVzUG9ja2V0ZWQgPSBwb2NrZXRlZFRoaXNTaG90LmZpbHRlcigoaykgPT4gayA9PT0gJ3doaXRlJykubGVuZ3RoO1xuICBjb25zdCBibGFja3NQb2NrZXRlZCA9IHBvY2tldGVkVGhpc1Nob3QuZmlsdGVyKChrKSA9PiBrID09PSAnYmxhY2snKS5sZW5ndGg7XG5cbiAgLy8gLS0tIFBSQUNUSUNFIE1PREUgLS0tXG4gIGlmIChzdGF0ZS5tb2RlID09PSAncHJhY3RpY2UnKSB7XG4gICAgY29uc3QgY29pbnMgPSB3aGl0ZXNQb2NrZXRlZCArIGJsYWNrc1BvY2tldGVkO1xuICAgIGlmIChxdWVlblBvY2tldGVkKSB7XG4gICAgICBzdGF0ZS5xdWVlblN0YXRlID0gJ2NvdmVyZWQtcDEnO1xuICAgICAgc3RhdGUucDFTY29yZSArPSA1MDtcbiAgICB9XG4gICAgc3RhdGUucDFTY29yZSArPSB3aGl0ZXNQb2NrZXRlZCAqIDIwICsgYmxhY2tzUG9ja2V0ZWQgKiAxMDtcbiAgICBzdGF0ZS5wMUNvaW5zTGVmdCA9IGNvdW50QWN0aXZlQnlLaW5kKHBpZWNlcywgJ3doaXRlJyk7XG4gICAgc3RhdGUucDJDb2luc0xlZnQgPSBjb3VudEFjdGl2ZUJ5S2luZChwaWVjZXMsICdibGFjaycpO1xuXG4gICAgbGV0IGJhbm5lciA9ICdOaWNlIHNob3QhIExpbmUgdXAgeW91ciBuZXh0IGZsaWNrLic7XG4gICAgbGV0IGJhbm5lclRvbmU6ICdpbmZvJyB8ICdnb2xkJyB8ICdmb3VsJyB8ICdxdWVlbicgPSAnaW5mbyc7XG4gICAgaWYgKHN0cmlrZXJQb2NrZXRlZCkge1xuICAgICAgYmFubmVyID0gJ1N0cmlrZXIgcG9ja2V0ZWQhIFJlc2V0dGluZyBzdHJpa2VyLic7XG4gICAgICBiYW5uZXJUb25lID0gJ2ZvdWwnO1xuICAgIH0gZWxzZSBpZiAocXVlZW5Qb2NrZXRlZCkge1xuICAgICAgYmFubmVyID0gJ1F1ZWVuIHBvY2tldGVkISc7XG4gICAgICBiYW5uZXJUb25lID0gJ3F1ZWVuJztcbiAgICB9IGVsc2UgaWYgKGNvaW5zID4gMCkge1xuICAgICAgYmFubmVyID0gY29pbnMgPiAxID8gYERvdWJsZSBwb2NrZXQhICske2NvaW5zfSBjb2luc2AgOiAnQ2xlYW4gcG9ja2V0ISc7XG4gICAgICBiYW5uZXJUb25lID0gJ2dvbGQnO1xuICAgIH1cbiAgICBzdGF0ZS5sYXN0QmFubmVyID0gYmFubmVyO1xuICAgIHN0YXRlLmxhc3RCYW5uZXJUb25lID0gYmFubmVyVG9uZTtcbiAgICByZXR1cm4ge1xuICAgICAga2VlcFR1cm46IHRydWUsXG4gICAgICBmb3VsOiBzdHJpa2VyUG9ja2V0ZWQsXG4gICAgICBxdWVlbkNvdmVyZWQ6IHF1ZWVuUG9ja2V0ZWQsXG4gICAgICBxdWVlblJldHVybmVkOiBmYWxzZSxcbiAgICAgIGJhbm5lcixcbiAgICAgIGJhbm5lclRvbmUsXG4gICAgfTtcbiAgfVxuXG4gIC8vIC0tLSBDTEFTU0lDIEJMQUNLICYgV0hJVEUgTU9ERSAtLS1cbiAgaWYgKHN0YXRlLm1vZGUgPT09ICdjbGFzc2ljJykge1xuICAgIGNvbnN0IG93bktpbmQ6ICd3aGl0ZScgfCAnYmxhY2snID0gcGxheWVyID09PSAxID8gJ3doaXRlJyA6ICdibGFjayc7XG4gICAgY29uc3Qgb3duUG9ja2V0ZWQgPSBwbGF5ZXIgPT09IDEgPyB3aGl0ZXNQb2NrZXRlZCA6IGJsYWNrc1BvY2tldGVkO1xuICAgIGNvbnN0IG9wcFBvY2tldGVkID0gcGxheWVyID09PSAxID8gYmxhY2tzUG9ja2V0ZWQgOiB3aGl0ZXNQb2NrZXRlZDtcblxuICAgIGNvbnN0IHdhc1BlbmRpbmdPd25RdWVlbiA9XG4gICAgICAocGxheWVyID09PSAxICYmIHN0YXRlLnF1ZWVuU3RhdGUgPT09ICdwZW5kaW5nLXAxJykgfHxcbiAgICAgIChwbGF5ZXIgPT09IDIgJiYgc3RhdGUucXVlZW5TdGF0ZSA9PT0gJ3BlbmRpbmctcDInKTtcblxuICAgIGxldCBrZWVwVHVybiA9IGZhbHNlO1xuICAgIGxldCBxdWVlbkNvdmVyZWQgPSBmYWxzZTtcbiAgICBsZXQgcXVlZW5SZXR1cm5lZCA9IGZhbHNlO1xuICAgIGxldCBiYW5uZXIgPSAnJztcbiAgICBsZXQgYmFubmVyVG9uZTogJ2luZm8nIHwgJ2dvbGQnIHwgJ2ZvdWwnIHwgJ3F1ZWVuJyA9ICdpbmZvJztcblxuICAgIGlmIChzdHJpa2VyUG9ja2V0ZWQpIHtcbiAgICAgIHN0YXRlLmZvdWxDb3VudFtwbGF5ZXJdKys7XG5cbiAgICAgIC8vIElmIHF1ZWVuIHdhcyBwb2NrZXRlZCB0aGlzIHNob3Qgb3IgcGVuZGluZyBjb3ZlciwgcmV0dXJuIFF1ZWVuIHRvIGNlbnRlclxuICAgICAgaWYgKHF1ZWVuUG9ja2V0ZWQgfHwgd2FzUGVuZGluZ093blF1ZWVuKSB7XG4gICAgICAgIHJldHVybkNvaW5Ub0JvYXJkKHBpZWNlcywgJ3F1ZWVuJywgY2ZnKTtcbiAgICAgICAgc3RhdGUucXVlZW5TdGF0ZSA9ICdvbi1ib2FyZCc7XG4gICAgICAgIHF1ZWVuUmV0dXJuZWQgPSB0cnVlO1xuICAgICAgfVxuXG4gICAgICAvLyBQZW5hbHR5OiByZXR1cm4gMSBvZiB0aGUgZm91bGluZyBwbGF5ZXIncyBhbHJlYWR5LXBvY2tldGVkIGNvaW5zIChpZiBhbnkpXG4gICAgICBjb25zdCBjdXJyZW50bHlBY3RpdmVPd24gPSBjb3VudEFjdGl2ZUJ5S2luZChwaWVjZXMsIG93bktpbmQpO1xuICAgICAgaWYgKGN1cnJlbnRseUFjdGl2ZU93biA8IDkpIHtcbiAgICAgICAgcmV0dXJuQ29pblRvQm9hcmQocGllY2VzLCBvd25LaW5kLCBjZmcpO1xuICAgICAgfVxuXG4gICAgICBrZWVwVHVybiA9IGZhbHNlO1xuICAgICAgYmFubmVyID0gcXVlZW5SZXR1cm5lZFxuICAgICAgICA/IGBQbGF5ZXIgJHtwbGF5ZXJ9IEZvdWwhIFF1ZWVuICYgcGVuYWx0eSBjb2luIHJldHVybmVkLmBcbiAgICAgICAgOiBgUGxheWVyICR7cGxheWVyfSBTdHJpa2VyIEZvdWwhIFBlbmFsdHkgY29pbiByZXR1cm5lZC5gO1xuICAgICAgYmFubmVyVG9uZSA9ICdmb3VsJztcbiAgICB9IGVsc2Uge1xuICAgICAgLy8gTm8gc3RyaWtlciBmb3VsXG4gICAgICBpZiAod2FzUGVuZGluZ093blF1ZWVuKSB7XG4gICAgICAgIGlmIChvd25Qb2NrZXRlZCA+IDApIHtcbiAgICAgICAgICBzdGF0ZS5xdWVlblN0YXRlID0gcGxheWVyID09PSAxID8gJ2NvdmVyZWQtcDEnIDogJ2NvdmVyZWQtcDInO1xuICAgICAgICAgIHF1ZWVuQ292ZXJlZCA9IHRydWU7XG4gICAgICAgICAga2VlcFR1cm4gPSB0cnVlO1xuICAgICAgICAgIGJhbm5lciA9IGBQbGF5ZXIgJHtwbGF5ZXJ9IGNvdmVyZWQgdGhlIFF1ZWVuIWA7XG4gICAgICAgICAgYmFubmVyVG9uZSA9ICdxdWVlbic7XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgLy8gRmFpbGVkIHRvIGNvdmVyIFF1ZWVuIC0+IHJldHVybiBRdWVlbiB0byBjZW50ZXJcbiAgICAgICAgICByZXR1cm5Db2luVG9Cb2FyZChwaWVjZXMsICdxdWVlbicsIGNmZyk7XG4gICAgICAgICAgc3RhdGUucXVlZW5TdGF0ZSA9ICdvbi1ib2FyZCc7XG4gICAgICAgICAgcXVlZW5SZXR1cm5lZCA9IHRydWU7XG4gICAgICAgICAga2VlcFR1cm4gPSBmYWxzZTtcbiAgICAgICAgICBiYW5uZXIgPSBgUXVlZW4gbm90IGNvdmVyZWQgXHUyMDE0IHJldHVybmVkIHRvIGNlbnRlciFgO1xuICAgICAgICAgIGJhbm5lclRvbmUgPSAnZm91bCc7XG4gICAgICAgIH1cbiAgICAgIH0gZWxzZSBpZiAocXVlZW5Qb2NrZXRlZCkge1xuICAgICAgICBpZiAob3duUG9ja2V0ZWQgPiAwKSB7XG4gICAgICAgICAgLy8gUG9ja2V0ZWQgUXVlZW4gQU5EIG93biBjb2luIG9uIHRoZSBzYW1lIHNob3QgLT4gaW1tZWRpYXRlIGNvdmVyIVxuICAgICAgICAgIHN0YXRlLnF1ZWVuU3RhdGUgPSBwbGF5ZXIgPT09IDEgPyAnY292ZXJlZC1wMScgOiAnY292ZXJlZC1wMic7XG4gICAgICAgICAgcXVlZW5Db3ZlcmVkID0gdHJ1ZTtcbiAgICAgICAgICBrZWVwVHVybiA9IHRydWU7XG4gICAgICAgICAgYmFubmVyID0gYFF1ZWVuIHBvY2tldGVkICYgY292ZXJlZCEgQm9udXMgdHVybiFgO1xuICAgICAgICAgIGJhbm5lclRvbmUgPSAncXVlZW4nO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIC8vIFBlbmRpbmcgY292ZXIgb24gbmV4dCBzaG90XG4gICAgICAgICAgc3RhdGUucXVlZW5TdGF0ZSA9IHBsYXllciA9PT0gMSA/ICdwZW5kaW5nLXAxJyA6ICdwZW5kaW5nLXAyJztcbiAgICAgICAgICBrZWVwVHVybiA9IHRydWU7XG4gICAgICAgICAgYmFubmVyID0gYFF1ZWVuIHBvY2tldGVkISBQb2NrZXQgeW91ciBjb2luIG5leHQgdG8gY292ZXIuYDtcbiAgICAgICAgICBiYW5uZXJUb25lID0gJ3F1ZWVuJztcbiAgICAgICAgfVxuICAgICAgfSBlbHNlIGlmIChvd25Qb2NrZXRlZCA+IDApIHtcbiAgICAgICAga2VlcFR1cm4gPSB0cnVlO1xuICAgICAgICBiYW5uZXIgPVxuICAgICAgICAgIG93blBvY2tldGVkID4gMVxuICAgICAgICAgICAgPyBgUGxheWVyICR7cGxheWVyfSBwb2NrZXRlZCAke293blBvY2tldGVkfSBjb2lucyEgQm9udXMgdHVybiFgXG4gICAgICAgICAgICA6IGBQbGF5ZXIgJHtwbGF5ZXJ9IHNjb3JlcyEgU2hvb3QgYWdhaW4uYDtcbiAgICAgICAgYmFubmVyVG9uZSA9ICdnb2xkJztcbiAgICAgIH0gZWxzZSBpZiAob3BwUG9ja2V0ZWQgPiAwKSB7XG4gICAgICAgIGtlZXBUdXJuID0gZmFsc2U7XG4gICAgICAgIGJhbm5lciA9IGBQb2NrZXRlZCBvcHBvbmVudCdzIGNvaW4gXHUyMDE0IFBsYXllciAke290aGVyUGxheWVyfSdzIHR1cm4uYDtcbiAgICAgICAgYmFubmVyVG9uZSA9ICdpbmZvJztcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGtlZXBUdXJuID0gZmFsc2U7XG4gICAgICAgIGJhbm5lciA9IGBQbGF5ZXIgJHtvdGhlclBsYXllcn0ncyB0dXJuLmA7XG4gICAgICAgIGJhbm5lclRvbmUgPSAnaW5mbyc7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gVXBkYXRlIGNvdW50c1xuICAgIHN0YXRlLnAxQ29pbnNMZWZ0ID0gY291bnRBY3RpdmVCeUtpbmQocGllY2VzLCAnd2hpdGUnKTtcbiAgICBzdGF0ZS5wMkNvaW5zTGVmdCA9IGNvdW50QWN0aXZlQnlLaW5kKHBpZWNlcywgJ2JsYWNrJyk7XG5cbiAgICAvLyBDbGFzc2ljIHJ1bGU6IGNhbm5vdCBmaW5pc2ggYWxsIDkgb3duIGNvaW5zIHdoaWxlIFF1ZWVuIGlzIHN0aWxsIG9uIHRoZSBib2FyZFxuICAgIGlmIChzdGF0ZS5xdWVlblN0YXRlID09PSAnb24tYm9hcmQnKSB7XG4gICAgICBpZiAoc3RhdGUucDFDb2luc0xlZnQgPT09IDAgJiYgcGxheWVyID09PSAxKSB7XG4gICAgICAgIHJldHVybkNvaW5Ub0JvYXJkKHBpZWNlcywgJ3doaXRlJywgY2ZnKTtcbiAgICAgICAgc3RhdGUucDFDb2luc0xlZnQgPSBjb3VudEFjdGl2ZUJ5S2luZChwaWVjZXMsICd3aGl0ZScpO1xuICAgICAgICBrZWVwVHVybiA9IGZhbHNlO1xuICAgICAgICBiYW5uZXIgPSAnTXVzdCBwb2NrZXQgUXVlZW4gYmVmb3JlIHlvdXIgZmluYWwgY29pbiEgMSBjb2luIHJldHVybmVkLic7XG4gICAgICAgIGJhbm5lclRvbmUgPSAnZm91bCc7XG4gICAgICB9IGVsc2UgaWYgKHN0YXRlLnAyQ29pbnNMZWZ0ID09PSAwICYmIHBsYXllciA9PT0gMikge1xuICAgICAgICByZXR1cm5Db2luVG9Cb2FyZChwaWVjZXMsICdibGFjaycsIGNmZyk7XG4gICAgICAgIHN0YXRlLnAyQ29pbnNMZWZ0ID0gY291bnRBY3RpdmVCeUtpbmQocGllY2VzLCAnYmxhY2snKTtcbiAgICAgICAga2VlcFR1cm4gPSBmYWxzZTtcbiAgICAgICAgYmFubmVyID0gJ011c3QgcG9ja2V0IFF1ZWVuIGJlZm9yZSB5b3VyIGZpbmFsIGNvaW4hIDEgY29pbiByZXR1cm5lZC4nO1xuICAgICAgICBiYW5uZXJUb25lID0gJ2ZvdWwnO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIENvbXB1dGUgQ2xhc3NpYyBkaXNwbGF5IHNjb3JlcyAoY29pbnMgcG9ja2V0ZWQgKyAzIGJvbnVzIGZvciBjb3ZlcmVkIFF1ZWVuKVxuICAgIHN0YXRlLnAxU2NvcmUgPSA5IC0gc3RhdGUucDFDb2luc0xlZnQgKyAoc3RhdGUucXVlZW5TdGF0ZSA9PT0gJ2NvdmVyZWQtcDEnID8gMyA6IDApO1xuICAgIHN0YXRlLnAyU2NvcmUgPSA5IC0gc3RhdGUucDJDb2luc0xlZnQgKyAoc3RhdGUucXVlZW5TdGF0ZSA9PT0gJ2NvdmVyZWQtcDInID8gMyA6IDApO1xuXG4gICAgLy8gQ2hlY2sgdmljdG9yeSAoaWYgYSBwbGF5ZXIgaGFzIDAgY29pbnMgbGVmdCBhbmQgUXVlZW4gaXMgbm90IG9uLWJvYXJkIG9yIHBlbmRpbmcpXG4gICAgY29uc3QgcXVlZW5SZXNvbHZlZCA9XG4gICAgICBzdGF0ZS5xdWVlblN0YXRlID09PSAnY292ZXJlZC1wMScgfHwgc3RhdGUucXVlZW5TdGF0ZSA9PT0gJ2NvdmVyZWQtcDInO1xuICAgIGlmIChxdWVlblJlc29sdmVkKSB7XG4gICAgICBpZiAoc3RhdGUucDFDb2luc0xlZnQgPT09IDApIHtcbiAgICAgICAgc3RhdGUud2lubmVyID0gMTtcbiAgICAgICAgc3RhdGUud2luUmVhc29uID0gJ0NsZWFyZWQgYWxsIFdoaXRlIGNvaW5zISc7XG4gICAgICB9IGVsc2UgaWYgKHN0YXRlLnAyQ29pbnNMZWZ0ID09PSAwKSB7XG4gICAgICAgIHN0YXRlLndpbm5lciA9IDI7XG4gICAgICAgIHN0YXRlLndpblJlYXNvbiA9ICdDbGVhcmVkIGFsbCBCbGFjayBjb2lucyEnO1xuICAgICAgfVxuICAgIH0gZWxzZSBpZiAoc3RhdGUucDFDb2luc0xlZnQgPT09IDAgJiYgc3RhdGUucXVlZW5TdGF0ZSA9PT0gJ3BlbmRpbmctcDEnKSB7XG4gICAgICAvLyBFZGdlIGNhc2U6IHBvY2tldGVkIFF1ZWVuIHdoZW4gMCBvd24gY29pbnMgbGVmdCAtPiByZXR1cm4gMSBvd24gY29pbiBzbyBjb3ZlciBpcyBwb3NzaWJsZVxuICAgICAgcmV0dXJuQ29pblRvQm9hcmQocGllY2VzLCAnd2hpdGUnLCBjZmcpO1xuICAgICAgc3RhdGUucDFDb2luc0xlZnQgPSBjb3VudEFjdGl2ZUJ5S2luZChwaWVjZXMsICd3aGl0ZScpO1xuICAgIH0gZWxzZSBpZiAoc3RhdGUucDJDb2luc0xlZnQgPT09IDAgJiYgc3RhdGUucXVlZW5TdGF0ZSA9PT0gJ3BlbmRpbmctcDInKSB7XG4gICAgICByZXR1cm5Db2luVG9Cb2FyZChwaWVjZXMsICdibGFjaycsIGNmZyk7XG4gICAgICBzdGF0ZS5wMkNvaW5zTGVmdCA9IGNvdW50QWN0aXZlQnlLaW5kKHBpZWNlcywgJ2JsYWNrJyk7XG4gICAgfVxuXG4gICAgaWYgKCFzdGF0ZS53aW5uZXIgJiYgIWtlZXBUdXJuKSB7XG4gICAgICBzdGF0ZS5hY3RpdmVQbGF5ZXIgPSBvdGhlclBsYXllcjtcbiAgICB9XG5cbiAgICBzdGF0ZS5sYXN0QmFubmVyID0gYmFubmVyO1xuICAgIHN0YXRlLmxhc3RCYW5uZXJUb25lID0gYmFubmVyVG9uZTtcbiAgICByZXR1cm4ge1xuICAgICAga2VlcFR1cm4sXG4gICAgICBmb3VsOiBzdHJpa2VyUG9ja2V0ZWQsXG4gICAgICBxdWVlbkNvdmVyZWQsXG4gICAgICBxdWVlblJldHVybmVkLFxuICAgICAgYmFubmVyLFxuICAgICAgYmFubmVyVG9uZSxcbiAgICB9O1xuICB9XG5cbiAgLy8gLS0tIEZSRUVTVFlMRSBNT0RFIC0tLVxuICBjb25zdCB0b3RhbENvaW5zUG9ja2V0ZWQgPSB3aGl0ZXNQb2NrZXRlZCArIGJsYWNrc1BvY2tldGVkO1xuICBjb25zdCBzaG90Q29pblBvaW50cyA9XG4gICAgd2hpdGVzUG9ja2V0ZWQgKiBGUkVFU1RZTEVfUE9JTlRTLndoaXRlICsgYmxhY2tzUG9ja2V0ZWQgKiBGUkVFU1RZTEVfUE9JTlRTLmJsYWNrO1xuXG4gIGNvbnN0IHdhc1BlbmRpbmdPd25RdWVlbiA9XG4gICAgKHBsYXllciA9PT0gMSAmJiBzdGF0ZS5xdWVlblN0YXRlID09PSAncGVuZGluZy1wMScpIHx8XG4gICAgKHBsYXllciA9PT0gMiAmJiBzdGF0ZS5xdWVlblN0YXRlID09PSAncGVuZGluZy1wMicpO1xuXG4gIGxldCBrZWVwVHVybiA9IGZhbHNlO1xuICBsZXQgcXVlZW5Db3ZlcmVkID0gZmFsc2U7XG4gIGxldCBxdWVlblJldHVybmVkID0gZmFsc2U7XG4gIGxldCBiYW5uZXIgPSAnJztcbiAgbGV0IGJhbm5lclRvbmU6ICdpbmZvJyB8ICdnb2xkJyB8ICdmb3VsJyB8ICdxdWVlbicgPSAnaW5mbyc7XG5cbiAgY29uc3QgYWRkU2NvcmUgPSAocDogUGxheWVySWQsIGRlbHRhOiBudW1iZXIpID0+IHtcbiAgICBpZiAocCA9PT0gMSkgc3RhdGUucDFTY29yZSA9IE1hdGgubWF4KDAsIHN0YXRlLnAxU2NvcmUgKyBkZWx0YSk7XG4gICAgZWxzZSBzdGF0ZS5wMlNjb3JlID0gTWF0aC5tYXgoMCwgc3RhdGUucDJTY29yZSArIGRlbHRhKTtcbiAgfTtcblxuICBpZiAoc3RyaWtlclBvY2tldGVkKSB7XG4gICAgc3RhdGUuZm91bENvdW50W3BsYXllcl0rKztcbiAgICBhZGRTY29yZShwbGF5ZXIsIC1GUkVFU1RZTEVfUE9JTlRTLmZvdWxQZW5hbHR5KTtcbiAgICBpZiAocXVlZW5Qb2NrZXRlZCB8fCB3YXNQZW5kaW5nT3duUXVlZW4pIHtcbiAgICAgIHJldHVybkNvaW5Ub0JvYXJkKHBpZWNlcywgJ3F1ZWVuJywgY2ZnKTtcbiAgICAgIHN0YXRlLnF1ZWVuU3RhdGUgPSAnb24tYm9hcmQnO1xuICAgICAgcXVlZW5SZXR1cm5lZCA9IHRydWU7XG4gICAgfVxuICAgIGtlZXBUdXJuID0gZmFsc2U7XG4gICAgYmFubmVyID0gYFBsYXllciAke3BsYXllcn0gRm91bCEgLSR7RlJFRVNUWUxFX1BPSU5UUy5mb3VsUGVuYWx0eX0gcHRzLmA7XG4gICAgYmFubmVyVG9uZSA9ICdmb3VsJztcbiAgfSBlbHNlIHtcbiAgICBhZGRTY29yZShwbGF5ZXIsIHNob3RDb2luUG9pbnRzKTtcblxuICAgIGlmICh3YXNQZW5kaW5nT3duUXVlZW4pIHtcbiAgICAgIGlmICh0b3RhbENvaW5zUG9ja2V0ZWQgPiAwKSB7XG4gICAgICAgIHN0YXRlLnF1ZWVuU3RhdGUgPSBwbGF5ZXIgPT09IDEgPyAnY292ZXJlZC1wMScgOiAnY292ZXJlZC1wMic7XG4gICAgICAgIGFkZFNjb3JlKHBsYXllciwgRlJFRVNUWUxFX1BPSU5UUy5xdWVlbik7XG4gICAgICAgIHF1ZWVuQ292ZXJlZCA9IHRydWU7XG4gICAgICAgIGtlZXBUdXJuID0gdHJ1ZTtcbiAgICAgICAgYmFubmVyID0gYFF1ZWVuIGNvdmVyZWQhICske0ZSRUVTVFlMRV9QT0lOVFMucXVlZW4gKyBzaG90Q29pblBvaW50c30gcHRzIWA7XG4gICAgICAgIGJhbm5lclRvbmUgPSAncXVlZW4nO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgcmV0dXJuQ29pblRvQm9hcmQocGllY2VzLCAncXVlZW4nLCBjZmcpO1xuICAgICAgICBzdGF0ZS5xdWVlblN0YXRlID0gJ29uLWJvYXJkJztcbiAgICAgICAgcXVlZW5SZXR1cm5lZCA9IHRydWU7XG4gICAgICAgIGtlZXBUdXJuID0gZmFsc2U7XG4gICAgICAgIGJhbm5lciA9IGBRdWVlbiBub3QgY292ZXJlZCBcdTIwMTQgcmV0dXJuZWQgdG8gY2VudGVyIWA7XG4gICAgICAgIGJhbm5lclRvbmUgPSAnZm91bCc7XG4gICAgICB9XG4gICAgfSBlbHNlIGlmIChxdWVlblBvY2tldGVkKSB7XG4gICAgICBpZiAodG90YWxDb2luc1BvY2tldGVkID4gMCkge1xuICAgICAgICBzdGF0ZS5xdWVlblN0YXRlID0gcGxheWVyID09PSAxID8gJ2NvdmVyZWQtcDEnIDogJ2NvdmVyZWQtcDInO1xuICAgICAgICBhZGRTY29yZShwbGF5ZXIsIEZSRUVTVFlMRV9QT0lOVFMucXVlZW4pO1xuICAgICAgICBxdWVlbkNvdmVyZWQgPSB0cnVlO1xuICAgICAgICBrZWVwVHVybiA9IHRydWU7XG4gICAgICAgIGJhbm5lciA9IGBRdWVlbiBjb3ZlcmVkISArJHtGUkVFU1RZTEVfUE9JTlRTLnF1ZWVuICsgc2hvdENvaW5Qb2ludHN9IHB0cyFgO1xuICAgICAgICBiYW5uZXJUb25lID0gJ3F1ZWVuJztcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHN0YXRlLnF1ZWVuU3RhdGUgPSBwbGF5ZXIgPT09IDEgPyAncGVuZGluZy1wMScgOiAncGVuZGluZy1wMic7XG4gICAgICAgIGtlZXBUdXJuID0gdHJ1ZTtcbiAgICAgICAgYmFubmVyID0gYFF1ZWVuIHBvY2tldGVkISBTaW5rIGFueSBjb2luIG5leHQgZm9yICske0ZSRUVTVFlMRV9QT0lOVFMucXVlZW59IHB0cy5gO1xuICAgICAgICBiYW5uZXJUb25lID0gJ3F1ZWVuJztcbiAgICAgIH1cbiAgICB9IGVsc2UgaWYgKHRvdGFsQ29pbnNQb2NrZXRlZCA+IDApIHtcbiAgICAgIGtlZXBUdXJuID0gdHJ1ZTtcbiAgICAgIGJhbm5lciA9IGBQbGF5ZXIgJHtwbGF5ZXJ9ICske3Nob3RDb2luUG9pbnRzfSBwdHMhIFNob290IGFnYWluLmA7XG4gICAgICBiYW5uZXJUb25lID0gJ2dvbGQnO1xuICAgIH0gZWxzZSB7XG4gICAgICBrZWVwVHVybiA9IGZhbHNlO1xuICAgICAgYmFubmVyID0gYFBsYXllciAke290aGVyUGxheWVyfSdzIHR1cm4uYDtcbiAgICAgIGJhbm5lclRvbmUgPSAnaW5mbyc7XG4gICAgfVxuICB9XG5cbiAgc3RhdGUucDFDb2luc0xlZnQgPSBjb3VudEFjdGl2ZUJ5S2luZChwaWVjZXMsICd3aGl0ZScpO1xuICBzdGF0ZS5wMkNvaW5zTGVmdCA9IGNvdW50QWN0aXZlQnlLaW5kKHBpZWNlcywgJ2JsYWNrJyk7XG4gIGNvbnN0IGFueUNvaW5zTGVmdCA9XG4gICAgc3RhdGUucDFDb2luc0xlZnQgKyBzdGF0ZS5wMkNvaW5zTGVmdCArIChzdGF0ZS5xdWVlblN0YXRlID09PSAnb24tYm9hcmQnID8gMSA6IDApID4gMDtcblxuICBpZiAoc3RhdGUucDFTY29yZSA+PSBzdGF0ZS50YXJnZXRTY29yZSkge1xuICAgIHN0YXRlLndpbm5lciA9IDE7XG4gICAgc3RhdGUud2luUmVhc29uID0gYFJlYWNoZWQgJHtzdGF0ZS5wMVNjb3JlfSBwb2ludHMhYDtcbiAgfSBlbHNlIGlmIChzdGF0ZS5wMlNjb3JlID49IHN0YXRlLnRhcmdldFNjb3JlKSB7XG4gICAgc3RhdGUud2lubmVyID0gMjtcbiAgICBzdGF0ZS53aW5SZWFzb24gPSBgUmVhY2hlZCAke3N0YXRlLnAyU2NvcmV9IHBvaW50cyFgO1xuICB9IGVsc2UgaWYgKCFhbnlDb2luc0xlZnQgJiYgIXN0YXRlLnF1ZWVuU3RhdGUuc3RhcnRzV2l0aCgncGVuZGluZycpKSB7XG4gICAgaWYgKHN0YXRlLnAxU2NvcmUgPiBzdGF0ZS5wMlNjb3JlKSB7XG4gICAgICBzdGF0ZS53aW5uZXIgPSAxO1xuICAgICAgc3RhdGUud2luUmVhc29uID0gYFdvbiBvbiBwb2ludHMgKCR7c3RhdGUucDFTY29yZX0gLSAke3N0YXRlLnAyU2NvcmV9KSFgO1xuICAgIH0gZWxzZSBpZiAoc3RhdGUucDJTY29yZSA+IHN0YXRlLnAxU2NvcmUpIHtcbiAgICAgIHN0YXRlLndpbm5lciA9IDI7XG4gICAgICBzdGF0ZS53aW5SZWFzb24gPSBgV29uIG9uIHBvaW50cyAoJHtzdGF0ZS5wMlNjb3JlfSAtICR7c3RhdGUucDFTY29yZX0pIWA7XG4gICAgfSBlbHNlIHtcbiAgICAgIHN0YXRlLndpbm5lciA9IHBsYXllcjtcbiAgICAgIHN0YXRlLndpblJlYXNvbiA9IGBUaWUtYnJlYWtlciB3aW4gKCR7c3RhdGUucDFTY29yZX0gcHRzKSFgO1xuICAgIH1cbiAgfVxuXG4gIGlmICghc3RhdGUud2lubmVyICYmICFrZWVwVHVybikge1xuICAgIHN0YXRlLmFjdGl2ZVBsYXllciA9IG90aGVyUGxheWVyO1xuICB9XG5cbiAgc3RhdGUubGFzdEJhbm5lciA9IGJhbm5lcjtcbiAgc3RhdGUubGFzdEJhbm5lclRvbmUgPSBiYW5uZXJUb25lO1xuICByZXR1cm4ge1xuICAgIGtlZXBUdXJuLFxuICAgIGZvdWw6IHN0cmlrZXJQb2NrZXRlZCxcbiAgICBxdWVlbkNvdmVyZWQsXG4gICAgcXVlZW5SZXR1cm5lZCxcbiAgICBiYW5uZXIsXG4gICAgYmFubmVyVG9uZSxcbiAgfTtcbn1cbiIsICJleHBvcnQgaW50ZXJmYWNlIFZvaWNlU2lnbmFsUGF5bG9hZCB7XG4gIGtpbmQ6ICdvZmZlcicgfCAnYW5zd2VyJyB8ICdpY2UnIHwgJ3N0YXRlJztcbiAgc2RwPzogUlRDU2Vzc2lvbkRlc2NyaXB0aW9uSW5pdDtcbiAgY2FuZGlkYXRlPzogUlRDSWNlQ2FuZGlkYXRlSW5pdDtcbiAgbWljT24/OiBib29sZWFuO1xuICBzcGVha2luZz86IGJvb2xlYW47XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgVm9pY2VTdGF0ZVNuYXBzaG90IHtcbiAgc3VwcG9ydGVkOiBib29sZWFuO1xuICBjb25uZWN0ZWQ6IGJvb2xlYW47XG4gIG1pY09uOiBib29sZWFuO1xuICBsb2NhbFNwZWFraW5nOiBib29sZWFuO1xuICByZW1vdGVNaWNPbjogYm9vbGVhbjtcbiAgcmVtb3RlU3BlYWtpbmc6IGJvb2xlYW47XG4gIHN0YXR1c1RleHQ6IHN0cmluZztcbn1cblxuZXhwb3J0IGludGVyZmFjZSBWb2ljZUNhbGxiYWNrcyB7XG4gIHNlbmRTaWduYWw6IChwYXlsb2FkOiBWb2ljZVNpZ25hbFBheWxvYWQpID0+IHZvaWQ7XG4gIG9uU3RhdGVDaGFuZ2U6IChzdGF0ZTogVm9pY2VTdGF0ZVNuYXBzaG90KSA9PiB2b2lkO1xuICBvblRvYXN0PzogKG1zZzogc3RyaW5nLCBpc0Vycm9yPzogYm9vbGVhbikgPT4gdm9pZDtcbn1cblxuY29uc3QgUlRDX0NPTkZJRzogUlRDQ29uZmlndXJhdGlvbiA9IHtcbiAgaWNlU2VydmVyczogW1xuICAgIHsgdXJsczogJ3N0dW46c3R1bi5sLmdvb2dsZS5jb206MTkzMDInIH0sXG4gICAgeyB1cmxzOiAnc3R1bjpzdHVuMS5sLmdvb2dsZS5jb206MTkzMDInIH0sXG4gIF0sXG59O1xuXG4vKipcbiAqIFJlYWwtdGltZSBwZWVyLXRvLXBlZXIgV2ViUlRDIHZvaWNlIGNoYXQgc2lnbmFsZWQgb3ZlciBDYXJyb21OZXR3b3JrQ2xpZW50LlxuICogSGFuZGxlcyBtaWNyb3Bob25lIHBlcm1pc3Npb25zIG9uIGV4cGxpY2l0IHVzZXIgY2xpY2ssIG11dGUvdW5tdXRlLCBzcGVha2luZyBWQUQsXG4gKiByZW1vdGUgYXVkaW8gcGxheWJhY2ssIGFuZCBmdWxsIHJlc291cmNlIHRlYXJkb3duIG9uIG1hdGNoIGVuZC5cbiAqL1xuZXhwb3J0IGNsYXNzIENhcnJvbVZvaWNlQ2hhdCB7XG4gIHByaXZhdGUgY2FsbGJhY2tzOiBWb2ljZUNhbGxiYWNrcztcbiAgcHJpdmF0ZSBwYzogUlRDUGVlckNvbm5lY3Rpb24gfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBsb2NhbFN0cmVhbTogTWVkaWFTdHJlYW0gfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSByZW1vdGVTdHJlYW06IE1lZGlhU3RyZWFtIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgcmVtb3RlQXVkaW9FbDogSFRNTEF1ZGlvRWxlbWVudCB8IG51bGwgPSBudWxsO1xuXG4gIHByaXZhdGUgYXVkaW9DdHg6IEF1ZGlvQ29udGV4dCB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIGxvY2FsQW5hbHlzZXI6IEFuYWx5c2VyTm9kZSB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHJlbW90ZUFuYWx5c2VyOiBBbmFseXNlck5vZGUgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSB2YWRJbnRlcnZhbDogbnVtYmVyIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgcGVuZGluZ0NhbmRpZGF0ZXM6IFJUQ0ljZUNhbmRpZGF0ZUluaXRbXSA9IFtdO1xuXG4gIHByaXZhdGUgYWN0aXZlID0gZmFsc2U7XG4gIHByaXZhdGUgbWljT24gPSBmYWxzZTtcbiAgcHJpdmF0ZSBsb2NhbFNwZWFraW5nID0gZmFsc2U7XG4gIHByaXZhdGUgcmVtb3RlTWljT24gPSBmYWxzZTtcbiAgcHJpdmF0ZSByZW1vdGVTcGVha2luZyA9IGZhbHNlO1xuICBwcml2YXRlIGNvbm5lY3RlZCA9IGZhbHNlO1xuICBwcml2YXRlIHN0YXR1c1RleHQgPSAnVm9pY2UgT2ZmJztcbiAgcHJpdmF0ZSBpc0luaXRpYXRvciA9IGZhbHNlO1xuXG4gIGNvbnN0cnVjdG9yKGNhbGxiYWNrczogVm9pY2VDYWxsYmFja3MpIHtcbiAgICB0aGlzLmNhbGxiYWNrcyA9IGNhbGxiYWNrcztcbiAgfVxuXG4gIHB1YmxpYyBpc1N1cHBvcnRlZCgpOiBib29sZWFuIHtcbiAgICByZXR1cm4gKFxuICAgICAgdHlwZW9mIHdpbmRvdyAhPT0gJ3VuZGVmaW5lZCcgJiZcbiAgICAgIHR5cGVvZiBSVENQZWVyQ29ubmVjdGlvbiAhPT0gJ3VuZGVmaW5lZCcgJiZcbiAgICAgIEJvb2xlYW4obmF2aWdhdG9yLm1lZGlhRGV2aWNlcyAmJiBuYXZpZ2F0b3IubWVkaWFEZXZpY2VzLmdldFVzZXJNZWRpYSlcbiAgICApO1xuICB9XG5cbiAgcHVibGljIGdldFNuYXBzaG90KCk6IFZvaWNlU3RhdGVTbmFwc2hvdCB7XG4gICAgcmV0dXJuIHtcbiAgICAgIHN1cHBvcnRlZDogdGhpcy5pc1N1cHBvcnRlZCgpLFxuICAgICAgY29ubmVjdGVkOiB0aGlzLmNvbm5lY3RlZCxcbiAgICAgIG1pY09uOiB0aGlzLm1pY09uLFxuICAgICAgbG9jYWxTcGVha2luZzogdGhpcy5sb2NhbFNwZWFraW5nLFxuICAgICAgcmVtb3RlTWljT246IHRoaXMucmVtb3RlTWljT24sXG4gICAgICByZW1vdGVTcGVha2luZzogdGhpcy5yZW1vdGVTcGVha2luZyxcbiAgICAgIHN0YXR1c1RleHQ6IHRoaXMuc3RhdHVzVGV4dCxcbiAgICB9O1xuICB9XG5cbiAgcHJpdmF0ZSBlbWl0U3RhdGUoKTogdm9pZCB7XG4gICAgdGhpcy5jYWxsYmFja3Mub25TdGF0ZUNoYW5nZSh0aGlzLmdldFNuYXBzaG90KCkpO1xuICB9XG5cbiAgLyoqIEVuYWJsZSB2b2ljZSBzZXNzaW9uIGZvciBhbiBhY3RpdmUgaHVtYW4gbXVsdGlwbGF5ZXIgcm9vbS9tYXRjaCAqL1xuICBwdWJsaWMgc2V0U2Vzc2lvbkFjdGl2ZShhY3RpdmU6IGJvb2xlYW4sIGlzSW5pdGlhdG9yID0gdHJ1ZSk6IHZvaWQge1xuICAgIGlmICghYWN0aXZlKSB7XG4gICAgICB0aGlzLnN0b3AoKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgdGhpcy5hY3RpdmUgPSB0cnVlO1xuICAgIHRoaXMuaXNJbml0aWF0b3IgPSBpc0luaXRpYXRvcjtcbiAgICB0aGlzLnN0YXR1c1RleHQgPSB0aGlzLm1pY09uID8gJ01pYyBMaXZlJyA6ICdWb2ljZSBSZWFkeSc7XG4gICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgfVxuXG4gIC8qKiBUb2dnbGUgbG9jYWwgbWljcm9waG9uZSBvbi9vZmYgKHJlcXVlc3RzIHBlcm1pc3Npb24gb24gZmlyc3QgYWN0aXZhdGlvbikgKi9cbiAgcHVibGljIGFzeW5jIHRvZ2dsZU1pYygpOiBQcm9taXNlPGJvb2xlYW4+IHtcbiAgICBpZiAoIXRoaXMuYWN0aXZlKSB7XG4gICAgICB0aGlzLmNhbGxiYWNrcy5vblRvYXN0Py4oJ1ZvaWNlIGNoYXQgaXMgYXZhaWxhYmxlIGluIE9ubGluZSAmIEZyaWVuZCBSb29tcy4nKTtcbiAgICAgIHJldHVybiBmYWxzZTtcbiAgICB9XG4gICAgaWYgKCF0aGlzLmlzU3VwcG9ydGVkKCkpIHtcbiAgICAgIHRoaXMuc3RhdHVzVGV4dCA9ICdWb2ljZSBVbnN1cHBvcnRlZCc7XG4gICAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25Ub2FzdD8uKCdWb2ljZSBjaGF0IGlzIG5vdCBzdXBwb3J0ZWQgaW4gdGhpcyBicm93c2VyLicsIHRydWUpO1xuICAgICAgcmV0dXJuIGZhbHNlO1xuICAgIH1cblxuICAgIC8vIElmIHdlIGFscmVhZHkgaGF2ZSBhIGxvY2FsIHN0cmVhbSwgc2ltcGx5IHRvZ2dsZSB0cmFjayBlbmFibGVkXG4gICAgaWYgKHRoaXMubG9jYWxTdHJlYW0pIHtcbiAgICAgIHRoaXMubWljT24gPSAhdGhpcy5taWNPbjtcbiAgICAgIGZvciAoY29uc3QgdHJhY2sgb2YgdGhpcy5sb2NhbFN0cmVhbS5nZXRBdWRpb1RyYWNrcygpKSB7XG4gICAgICAgIHRyYWNrLmVuYWJsZWQgPSB0aGlzLm1pY09uO1xuICAgICAgfVxuICAgICAgaWYgKCF0aGlzLm1pY09uKSB0aGlzLmxvY2FsU3BlYWtpbmcgPSBmYWxzZTtcbiAgICAgIHRoaXMuc3RhdHVzVGV4dCA9IHRoaXMubWljT24gPyAodGhpcy5jb25uZWN0ZWQgPyAnVm9pY2UgTGl2ZScgOiAnTWljIE9uJykgOiAnTWljIE11dGVkJztcbiAgICAgIHRoaXMuY2FsbGJhY2tzLnNlbmRTaWduYWwoeyBraW5kOiAnc3RhdGUnLCBtaWNPbjogdGhpcy5taWNPbiwgc3BlYWtpbmc6IGZhbHNlIH0pO1xuICAgICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgICAgIHJldHVybiB0aGlzLm1pY09uO1xuICAgIH1cblxuICAgIC8vIEZpcnN0LXRpbWUgbWljcm9waG9uZSBwZXJtaXNzaW9uIHJlcXVlc3RcbiAgICB0aGlzLnN0YXR1c1RleHQgPSAnUmVxdWVzdGluZyBNaWMuLi4nO1xuICAgIHRoaXMuZW1pdFN0YXRlKCk7XG5cbiAgICB0cnkge1xuICAgICAgY29uc3Qgc3RyZWFtID0gYXdhaXQgbmF2aWdhdG9yLm1lZGlhRGV2aWNlcy5nZXRVc2VyTWVkaWEoe1xuICAgICAgICBhdWRpbzoge1xuICAgICAgICAgIGVjaG9DYW5jZWxsYXRpb246IHRydWUsXG4gICAgICAgICAgbm9pc2VTdXBwcmVzc2lvbjogdHJ1ZSxcbiAgICAgICAgICBhdXRvR2FpbkNvbnRyb2w6IHRydWUsXG4gICAgICAgIH0sXG4gICAgICAgIHZpZGVvOiBmYWxzZSxcbiAgICAgIH0pO1xuXG4gICAgICBpZiAoIXRoaXMuYWN0aXZlKSB7XG4gICAgICAgIC8vIFNlc3Npb24gZW5kZWQgd2hpbGUgcGVybWlzc2lvbiBwcm9tcHQgd2FzIG9wZW5cbiAgICAgICAgc3RyZWFtLmdldFRyYWNrcygpLmZvckVhY2goKHQpID0+IHQuc3RvcCgpKTtcbiAgICAgICAgcmV0dXJuIGZhbHNlO1xuICAgICAgfVxuXG4gICAgICB0aGlzLmxvY2FsU3RyZWFtID0gc3RyZWFtO1xuICAgICAgdGhpcy5taWNPbiA9IHRydWU7XG4gICAgICB0aGlzLnNldHVwTG9jYWxBbmFseXNlcihzdHJlYW0pO1xuICAgICAgdGhpcy5lbnN1cmVQZWVyQ29ubmVjdGlvbigpO1xuXG4gICAgICBpZiAodGhpcy5wYykge1xuICAgICAgICBmb3IgKGNvbnN0IHRyYWNrIG9mIHN0cmVhbS5nZXRBdWRpb1RyYWNrcygpKSB7XG4gICAgICAgICAgdHJhY2suZW5hYmxlZCA9IHRydWU7XG4gICAgICAgICAgdGhpcy5wYy5hZGRUcmFjayh0cmFjaywgc3RyZWFtKTtcbiAgICAgICAgfVxuICAgICAgICBhd2FpdCB0aGlzLmNyZWF0ZUFuZFNlbmRPZmZlcigpO1xuICAgICAgfVxuXG4gICAgICB0aGlzLnN0YXR1c1RleHQgPSB0aGlzLmNvbm5lY3RlZCA/ICdWb2ljZSBMaXZlJyA6ICdNaWMgT24nO1xuICAgICAgdGhpcy5jYWxsYmFja3Muc2VuZFNpZ25hbCh7IGtpbmQ6ICdzdGF0ZScsIG1pY09uOiB0cnVlLCBzcGVha2luZzogZmFsc2UgfSk7XG4gICAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgICAgcmV0dXJuIHRydWU7XG4gICAgfSBjYXRjaCB7XG4gICAgICB0aGlzLm1pY09uID0gZmFsc2U7XG4gICAgICB0aGlzLnN0YXR1c1RleHQgPSAnTWljIERlbmllZCc7XG4gICAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25Ub2FzdD8uKCdNaWNyb3Bob25lIHBlcm1pc3Npb24gZGVuaWVkIG9yIHVuYXZhaWxhYmxlLicsIHRydWUpO1xuICAgICAgcmV0dXJuIGZhbHNlO1xuICAgIH1cbiAgfVxuXG4gIC8qKiBIYW5kbGUgaW5jb21pbmcgV2ViUlRDIHNpZ25hbCBmcm9tIENhcnJvbU5ldHdvcmtDbGllbnQgKi9cbiAgcHVibGljIGFzeW5jIGhhbmRsZVNpZ25hbChwYXlsb2FkOiBWb2ljZVNpZ25hbFBheWxvYWQpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICBpZiAoIXRoaXMuYWN0aXZlIHx8ICFwYXlsb2FkKSByZXR1cm47XG5cbiAgICBpZiAocGF5bG9hZC5raW5kID09PSAnc3RhdGUnKSB7XG4gICAgICBpZiAodHlwZW9mIHBheWxvYWQubWljT24gPT09ICdib29sZWFuJykgdGhpcy5yZW1vdGVNaWNPbiA9IHBheWxvYWQubWljT247XG4gICAgICBpZiAodHlwZW9mIHBheWxvYWQuc3BlYWtpbmcgPT09ICdib29sZWFuJykgdGhpcy5yZW1vdGVTcGVha2luZyA9IHBheWxvYWQuc3BlYWtpbmc7XG4gICAgICBpZiAoIXRoaXMucmVtb3RlTWljT24pIHRoaXMucmVtb3RlU3BlYWtpbmcgPSBmYWxzZTtcbiAgICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHR5cGVvZiBSVENQZWVyQ29ubmVjdGlvbiA9PT0gJ3VuZGVmaW5lZCcpIHJldHVybjtcblxuICAgIHRyeSB7XG4gICAgICBpZiAocGF5bG9hZC5raW5kID09PSAnb2ZmZXInICYmIHBheWxvYWQuc2RwKSB7XG4gICAgICAgIHRoaXMuZW5zdXJlUGVlckNvbm5lY3Rpb24oKTtcbiAgICAgICAgaWYgKCF0aGlzLnBjKSByZXR1cm47XG5cbiAgICAgICAgLy8gQXZvaWQgZ2xhcmUgaWYgYm90aCBzaWRlcyBvZmZlcmVkIHNpbXVsdGFuZW91c2x5XG4gICAgICAgIGlmICh0aGlzLnBjLnNpZ25hbGluZ1N0YXRlICE9PSAnc3RhYmxlJykge1xuICAgICAgICAgIGlmICh0aGlzLmlzSW5pdGlhdG9yKSByZXR1cm47XG4gICAgICAgICAgYXdhaXQgdGhpcy5wYy5zZXRMb2NhbERlc2NyaXB0aW9uKHsgdHlwZTogJ3JvbGxiYWNrJyB9KTtcbiAgICAgICAgfVxuXG4gICAgICAgIGF3YWl0IHRoaXMucGMuc2V0UmVtb3RlRGVzY3JpcHRpb24obmV3IFJUQ1Nlc3Npb25EZXNjcmlwdGlvbihwYXlsb2FkLnNkcCkpO1xuICAgICAgICBhd2FpdCB0aGlzLmZsdXNoUGVuZGluZ0NhbmRpZGF0ZXMoKTtcblxuICAgICAgICBjb25zdCBhbnN3ZXIgPSBhd2FpdCB0aGlzLnBjLmNyZWF0ZUFuc3dlcigpO1xuICAgICAgICBhd2FpdCB0aGlzLnBjLnNldExvY2FsRGVzY3JpcHRpb24oYW5zd2VyKTtcbiAgICAgICAgdGhpcy5jYWxsYmFja3Muc2VuZFNpZ25hbCh7XG4gICAgICAgICAga2luZDogJ2Fuc3dlcicsXG4gICAgICAgICAgc2RwOiB0aGlzLnBjLmxvY2FsRGVzY3JpcHRpb24/LnRvSlNPTigpIHx8IGFuc3dlcixcbiAgICAgICAgfSk7XG4gICAgICB9IGVsc2UgaWYgKHBheWxvYWQua2luZCA9PT0gJ2Fuc3dlcicgJiYgcGF5bG9hZC5zZHAgJiYgdGhpcy5wYykge1xuICAgICAgICBpZiAodGhpcy5wYy5zaWduYWxpbmdTdGF0ZSA9PT0gJ2hhdmUtbG9jYWwtb2ZmZXInKSB7XG4gICAgICAgICAgYXdhaXQgdGhpcy5wYy5zZXRSZW1vdGVEZXNjcmlwdGlvbihuZXcgUlRDU2Vzc2lvbkRlc2NyaXB0aW9uKHBheWxvYWQuc2RwKSk7XG4gICAgICAgICAgYXdhaXQgdGhpcy5mbHVzaFBlbmRpbmdDYW5kaWRhdGVzKCk7XG4gICAgICAgIH1cbiAgICAgIH0gZWxzZSBpZiAocGF5bG9hZC5raW5kID09PSAnaWNlJyAmJiBwYXlsb2FkLmNhbmRpZGF0ZSkge1xuICAgICAgICBpZiAodGhpcy5wYyAmJiB0aGlzLnBjLnJlbW90ZURlc2NyaXB0aW9uKSB7XG4gICAgICAgICAgYXdhaXQgdGhpcy5wYy5hZGRJY2VDYW5kaWRhdGUobmV3IFJUQ0ljZUNhbmRpZGF0ZShwYXlsb2FkLmNhbmRpZGF0ZSkpO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIHRoaXMucGVuZGluZ0NhbmRpZGF0ZXMucHVzaChwYXlsb2FkLmNhbmRpZGF0ZSk7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9IGNhdGNoIHtcbiAgICAgIC8vIElnbm9yZSB0cmFuc2llbnQgc2lnbmFsaW5nIGVycm9ycyBjbGVhbmx5XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBlbnN1cmVQZWVyQ29ubmVjdGlvbigpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5wYyB8fCB0eXBlb2YgUlRDUGVlckNvbm5lY3Rpb24gPT09ICd1bmRlZmluZWQnKSByZXR1cm47XG5cbiAgICBjb25zdCBwYyA9IG5ldyBSVENQZWVyQ29ubmVjdGlvbihSVENfQ09ORklHKTtcbiAgICB0aGlzLnBjID0gcGM7XG5cbiAgICBwYy5vbmljZWNhbmRpZGF0ZSA9IChldikgPT4ge1xuICAgICAgaWYgKGV2LmNhbmRpZGF0ZSkge1xuICAgICAgICB0aGlzLmNhbGxiYWNrcy5zZW5kU2lnbmFsKHtcbiAgICAgICAgICBraW5kOiAnaWNlJyxcbiAgICAgICAgICBjYW5kaWRhdGU6IGV2LmNhbmRpZGF0ZS50b0pTT04oKSxcbiAgICAgICAgfSk7XG4gICAgICB9XG4gICAgfTtcblxuICAgIHBjLm9uY29ubmVjdGlvbnN0YXRlY2hhbmdlID0gKCkgPT4ge1xuICAgICAgY29uc3Qgc3QgPSBwYy5jb25uZWN0aW9uU3RhdGU7XG4gICAgICB0aGlzLmNvbm5lY3RlZCA9IHN0ID09PSAnY29ubmVjdGVkJztcbiAgICAgIGlmIChzdCA9PT0gJ2Nvbm5lY3RlZCcpIHtcbiAgICAgICAgdGhpcy5zdGF0dXNUZXh0ID0gdGhpcy5taWNPbiA/ICdWb2ljZSBMaXZlJyA6ICdMaXN0ZW5pbmcnO1xuICAgICAgfSBlbHNlIGlmIChzdCA9PT0gJ2Nvbm5lY3RpbmcnKSB7XG4gICAgICAgIHRoaXMuc3RhdHVzVGV4dCA9ICdDb25uZWN0aW5nLi4uJztcbiAgICAgIH0gZWxzZSBpZiAoc3QgPT09ICdkaXNjb25uZWN0ZWQnIHx8IHN0ID09PSAnZmFpbGVkJyB8fCBzdCA9PT0gJ2Nsb3NlZCcpIHtcbiAgICAgICAgdGhpcy5jb25uZWN0ZWQgPSBmYWxzZTtcbiAgICAgICAgdGhpcy5yZW1vdGVTcGVha2luZyA9IGZhbHNlO1xuICAgICAgICB0aGlzLnN0YXR1c1RleHQgPSB0aGlzLm1pY09uID8gJ01pYyBPbicgOiAnVm9pY2UgUmVhZHknO1xuICAgICAgfVxuICAgICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgICB9O1xuXG4gICAgcGMub250cmFjayA9IChldikgPT4ge1xuICAgICAgY29uc3Qgc3RyZWFtID0gZXYuc3RyZWFtc1swXSB8fCBuZXcgTWVkaWFTdHJlYW0oW2V2LnRyYWNrXSk7XG4gICAgICB0aGlzLnJlbW90ZVN0cmVhbSA9IHN0cmVhbTtcbiAgICAgIHRoaXMuYXR0YWNoUmVtb3RlQXVkaW8oc3RyZWFtKTtcbiAgICAgIHRoaXMuc2V0dXBSZW1vdGVBbmFseXNlcihzdHJlYW0pO1xuICAgICAgdGhpcy5yZW1vdGVNaWNPbiA9IHRydWU7XG4gICAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgIH07XG5cbiAgICB0aGlzLnN0YXJ0VmFkTG9vcCgpO1xuICB9XG5cbiAgcHJpdmF0ZSBhc3luYyBjcmVhdGVBbmRTZW5kT2ZmZXIoKTogUHJvbWlzZTx2b2lkPiB7XG4gICAgaWYgKCF0aGlzLnBjKSByZXR1cm47XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IG9mZmVyID0gYXdhaXQgdGhpcy5wYy5jcmVhdGVPZmZlcih7IG9mZmVyVG9SZWNlaXZlQXVkaW86IHRydWUgfSk7XG4gICAgICBhd2FpdCB0aGlzLnBjLnNldExvY2FsRGVzY3JpcHRpb24ob2ZmZXIpO1xuICAgICAgdGhpcy5jYWxsYmFja3Muc2VuZFNpZ25hbCh7XG4gICAgICAgIGtpbmQ6ICdvZmZlcicsXG4gICAgICAgIHNkcDogdGhpcy5wYy5sb2NhbERlc2NyaXB0aW9uPy50b0pTT04oKSB8fCBvZmZlcixcbiAgICAgIH0pO1xuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gaWdub3JlXG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBhc3luYyBmbHVzaFBlbmRpbmdDYW5kaWRhdGVzKCk6IFByb21pc2U8dm9pZD4ge1xuICAgIGlmICghdGhpcy5wYyB8fCAhdGhpcy5wYy5yZW1vdGVEZXNjcmlwdGlvbikgcmV0dXJuO1xuICAgIGNvbnN0IHF1ZXVlZCA9IHRoaXMucGVuZGluZ0NhbmRpZGF0ZXMuc3BsaWNlKDApO1xuICAgIGZvciAoY29uc3QgYyBvZiBxdWV1ZWQpIHtcbiAgICAgIHRyeSB7XG4gICAgICAgIGF3YWl0IHRoaXMucGMuYWRkSWNlQ2FuZGlkYXRlKG5ldyBSVENJY2VDYW5kaWRhdGUoYykpO1xuICAgICAgfSBjYXRjaCB7XG4gICAgICAgIC8vIGlnbm9yZSBzdGFsZSBJQ0UgY2FuZGlkYXRlXG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBhdHRhY2hSZW1vdGVBdWRpbyhzdHJlYW06IE1lZGlhU3RyZWFtKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLnJlbW90ZUF1ZGlvRWwpIHtcbiAgICAgIGNvbnN0IGF1ZGlvID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYXVkaW8nKTtcbiAgICAgIGF1ZGlvLmF1dG9wbGF5ID0gdHJ1ZTtcbiAgICAgIGF1ZGlvLnNldEF0dHJpYnV0ZSgncGxheXNpbmxpbmUnLCAndHJ1ZScpO1xuICAgICAgYXVkaW8udm9sdW1lID0gMC45O1xuICAgICAgYXVkaW8uc3R5bGUuZGlzcGxheSA9ICdub25lJztcbiAgICAgIGRvY3VtZW50LmJvZHkuYXBwZW5kQ2hpbGQoYXVkaW8pO1xuICAgICAgdGhpcy5yZW1vdGVBdWRpb0VsID0gYXVkaW87XG4gICAgfVxuICAgIHRoaXMucmVtb3RlQXVkaW9FbC5zcmNPYmplY3QgPSBzdHJlYW07XG4gICAgdGhpcy5yZW1vdGVBdWRpb0VsLnBsYXkoKS5jYXRjaCgoKSA9PiB7XG4gICAgICAvLyBBdXRvcGxheSB3aWxsIHJlc3VtZSBvbiBuZXh0IHVzZXIgZ2VzdHVyZVxuICAgIH0pO1xuICB9XG5cbiAgcHJpdmF0ZSBlbnN1cmVBdWRpb0N0eCgpOiBBdWRpb0NvbnRleHQgfCBudWxsIHtcbiAgICBpZiAodHlwZW9mIHdpbmRvdyA9PT0gJ3VuZGVmaW5lZCcpIHJldHVybiBudWxsO1xuICAgIGNvbnN0IEN0b3IgPSB3aW5kb3cuQXVkaW9Db250ZXh0IHx8ICh3aW5kb3cgYXMgdW5rbm93biBhcyB7IHdlYmtpdEF1ZGlvQ29udGV4dD86IHR5cGVvZiBBdWRpb0NvbnRleHQgfSkud2Via2l0QXVkaW9Db250ZXh0O1xuICAgIGlmICghQ3RvcikgcmV0dXJuIG51bGw7XG4gICAgaWYgKCF0aGlzLmF1ZGlvQ3R4KSB7XG4gICAgICB0cnkge1xuICAgICAgICB0aGlzLmF1ZGlvQ3R4ID0gbmV3IEN0b3IoKTtcbiAgICAgIH0gY2F0Y2gge1xuICAgICAgICByZXR1cm4gbnVsbDtcbiAgICAgIH1cbiAgICB9XG4gICAgaWYgKHRoaXMuYXVkaW9DdHguc3RhdGUgPT09ICdzdXNwZW5kZWQnKSB7XG4gICAgICB0aGlzLmF1ZGlvQ3R4LnJlc3VtZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICB9XG4gICAgcmV0dXJuIHRoaXMuYXVkaW9DdHg7XG4gIH1cblxuICBwcml2YXRlIHNldHVwTG9jYWxBbmFseXNlcihzdHJlYW06IE1lZGlhU3RyZWFtKTogdm9pZCB7XG4gICAgY29uc3QgY3R4ID0gdGhpcy5lbnN1cmVBdWRpb0N0eCgpO1xuICAgIGlmICghY3R4KSByZXR1cm47XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IHNyYyA9IGN0eC5jcmVhdGVNZWRpYVN0cmVhbVNvdXJjZShzdHJlYW0pO1xuICAgICAgY29uc3QgYW5hbHlzZXIgPSBjdHguY3JlYXRlQW5hbHlzZXIoKTtcbiAgICAgIGFuYWx5c2VyLmZmdFNpemUgPSAyNTY7XG4gICAgICBzcmMuY29ubmVjdChhbmFseXNlcik7XG4gICAgICB0aGlzLmxvY2FsQW5hbHlzZXIgPSBhbmFseXNlcjtcbiAgICB9IGNhdGNoIHtcbiAgICAgIHRoaXMubG9jYWxBbmFseXNlciA9IG51bGw7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBzZXR1cFJlbW90ZUFuYWx5c2VyKHN0cmVhbTogTWVkaWFTdHJlYW0pOiB2b2lkIHtcbiAgICBjb25zdCBjdHggPSB0aGlzLmVuc3VyZUF1ZGlvQ3R4KCk7XG4gICAgaWYgKCFjdHgpIHJldHVybjtcbiAgICB0cnkge1xuICAgICAgY29uc3Qgc3JjID0gY3R4LmNyZWF0ZU1lZGlhU3RyZWFtU291cmNlKHN0cmVhbSk7XG4gICAgICBjb25zdCBhbmFseXNlciA9IGN0eC5jcmVhdGVBbmFseXNlcigpO1xuICAgICAgYW5hbHlzZXIuZmZ0U2l6ZSA9IDI1NjtcbiAgICAgIHNyYy5jb25uZWN0KGFuYWx5c2VyKTtcbiAgICAgIHRoaXMucmVtb3RlQW5hbHlzZXIgPSBhbmFseXNlcjtcbiAgICB9IGNhdGNoIHtcbiAgICAgIHRoaXMucmVtb3RlQW5hbHlzZXIgPSBudWxsO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgbWVhc3VyZVJtcyhhbmFseXNlcjogQW5hbHlzZXJOb2RlIHwgbnVsbCk6IG51bWJlciB7XG4gICAgaWYgKCFhbmFseXNlcikgcmV0dXJuIDA7XG4gICAgY29uc3QgZGF0YSA9IG5ldyBVaW50OEFycmF5KGFuYWx5c2VyLmZyZXF1ZW5jeUJpbkNvdW50KTtcbiAgICBhbmFseXNlci5nZXRCeXRlVGltZURvbWFpbkRhdGEoZGF0YSk7XG4gICAgbGV0IHN1bSA9IDA7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBkYXRhLmxlbmd0aDsgaSsrKSB7XG4gICAgICBjb25zdCB2ID0gKGRhdGFbaV0gLSAxMjgpIC8gMTI4O1xuICAgICAgc3VtICs9IHYgKiB2O1xuICAgIH1cbiAgICByZXR1cm4gTWF0aC5zcXJ0KHN1bSAvIGRhdGEubGVuZ3RoKTtcbiAgfVxuXG4gIHByaXZhdGUgc3RhcnRWYWRMb29wKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnZhZEludGVydmFsICE9PSBudWxsKSByZXR1cm47XG4gICAgdGhpcy52YWRJbnRlcnZhbCA9IHdpbmRvdy5zZXRJbnRlcnZhbCgoKSA9PiB7XG4gICAgICBpZiAoIXRoaXMuYWN0aXZlKSByZXR1cm47XG4gICAgICBjb25zdCBuZXh0TG9jYWwgPSB0aGlzLm1pY09uICYmIHRoaXMubWVhc3VyZVJtcyh0aGlzLmxvY2FsQW5hbHlzZXIpID4gMC4wMzI7XG4gICAgICBjb25zdCBuZXh0UmVtb3RlID0gdGhpcy5yZW1vdGVBbmFseXNlclxuICAgICAgICA/IHRoaXMubWVhc3VyZVJtcyh0aGlzLnJlbW90ZUFuYWx5c2VyKSA+IDAuMDI1XG4gICAgICAgIDogdGhpcy5yZW1vdGVTcGVha2luZztcblxuICAgICAgaWYgKG5leHRMb2NhbCAhPT0gdGhpcy5sb2NhbFNwZWFraW5nIHx8IG5leHRSZW1vdGUgIT09IHRoaXMucmVtb3RlU3BlYWtpbmcpIHtcbiAgICAgICAgY29uc3QgbG9jYWxDaGFuZ2VkID0gbmV4dExvY2FsICE9PSB0aGlzLmxvY2FsU3BlYWtpbmc7XG4gICAgICAgIHRoaXMubG9jYWxTcGVha2luZyA9IG5leHRMb2NhbDtcbiAgICAgICAgdGhpcy5yZW1vdGVTcGVha2luZyA9IG5leHRSZW1vdGU7XG4gICAgICAgIGlmIChsb2NhbENoYW5nZWQpIHtcbiAgICAgICAgICB0aGlzLmNhbGxiYWNrcy5zZW5kU2lnbmFsKHtcbiAgICAgICAgICAgIGtpbmQ6ICdzdGF0ZScsXG4gICAgICAgICAgICBtaWNPbjogdGhpcy5taWNPbixcbiAgICAgICAgICAgIHNwZWFraW5nOiB0aGlzLmxvY2FsU3BlYWtpbmcsXG4gICAgICAgICAgfSk7XG4gICAgICAgIH1cbiAgICAgICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgICAgIH1cbiAgICB9LCAxNDApO1xuICB9XG5cbiAgLyoqIENsZWFubHkgY2xvc2UgV2ViUlRDLCByZWxlYXNlIG1pYyB0cmFja3MsIGFuZCByZXNldCBzdGF0ZSAqL1xuICBwdWJsaWMgc3RvcCgpOiB2b2lkIHtcbiAgICB0aGlzLmFjdGl2ZSA9IGZhbHNlO1xuICAgIHRoaXMuY29ubmVjdGVkID0gZmFsc2U7XG4gICAgdGhpcy5taWNPbiA9IGZhbHNlO1xuICAgIHRoaXMubG9jYWxTcGVha2luZyA9IGZhbHNlO1xuICAgIHRoaXMucmVtb3RlTWljT24gPSBmYWxzZTtcbiAgICB0aGlzLnJlbW90ZVNwZWFraW5nID0gZmFsc2U7XG4gICAgdGhpcy5zdGF0dXNUZXh0ID0gJ1ZvaWNlIE9mZic7XG4gICAgdGhpcy5wZW5kaW5nQ2FuZGlkYXRlcyA9IFtdO1xuXG4gICAgaWYgKHRoaXMudmFkSW50ZXJ2YWwgIT09IG51bGwpIHtcbiAgICAgIHdpbmRvdy5jbGVhckludGVydmFsKHRoaXMudmFkSW50ZXJ2YWwpO1xuICAgICAgdGhpcy52YWRJbnRlcnZhbCA9IG51bGw7XG4gICAgfVxuXG4gICAgaWYgKHRoaXMubG9jYWxTdHJlYW0pIHtcbiAgICAgIGZvciAoY29uc3QgdCBvZiB0aGlzLmxvY2FsU3RyZWFtLmdldFRyYWNrcygpKSB7XG4gICAgICAgIHRyeSB7XG4gICAgICAgICAgdC5zdG9wKCk7XG4gICAgICAgIH0gY2F0Y2gge1xuICAgICAgICAgIC8vIGlnbm9yZVxuICAgICAgICB9XG4gICAgICB9XG4gICAgICB0aGlzLmxvY2FsU3RyZWFtID0gbnVsbDtcbiAgICB9XG5cbiAgICBpZiAodGhpcy5yZW1vdGVTdHJlYW0pIHtcbiAgICAgIGZvciAoY29uc3QgdCBvZiB0aGlzLnJlbW90ZVN0cmVhbS5nZXRUcmFja3MoKSkge1xuICAgICAgICB0cnkge1xuICAgICAgICAgIHQuc3RvcCgpO1xuICAgICAgICB9IGNhdGNoIHtcbiAgICAgICAgICAvLyBpZ25vcmVcbiAgICAgICAgfVxuICAgICAgfVxuICAgICAgdGhpcy5yZW1vdGVTdHJlYW0gPSBudWxsO1xuICAgIH1cblxuICAgIGlmICh0aGlzLnJlbW90ZUF1ZGlvRWwpIHtcbiAgICAgIHRoaXMucmVtb3RlQXVkaW9FbC5wYXVzZSgpO1xuICAgICAgdGhpcy5yZW1vdGVBdWRpb0VsLnNyY09iamVjdCA9IG51bGw7XG4gICAgICB0aGlzLnJlbW90ZUF1ZGlvRWwucmVtb3ZlKCk7XG4gICAgICB0aGlzLnJlbW90ZUF1ZGlvRWwgPSBudWxsO1xuICAgIH1cblxuICAgIGlmICh0aGlzLnBjKSB7XG4gICAgICB0cnkge1xuICAgICAgICB0aGlzLnBjLm9udHJhY2sgPSBudWxsO1xuICAgICAgICB0aGlzLnBjLm9uaWNlY2FuZGlkYXRlID0gbnVsbDtcbiAgICAgICAgdGhpcy5wYy5vbmNvbm5lY3Rpb25zdGF0ZWNoYW5nZSA9IG51bGw7XG4gICAgICAgIHRoaXMucGMuY2xvc2UoKTtcbiAgICAgIH0gY2F0Y2gge1xuICAgICAgICAvLyBpZ25vcmVcbiAgICAgIH1cbiAgICAgIHRoaXMucGMgPSBudWxsO1xuICAgIH1cblxuICAgIHRoaXMubG9jYWxBbmFseXNlciA9IG51bGw7XG4gICAgdGhpcy5yZW1vdGVBbmFseXNlciA9IG51bGw7XG4gICAgaWYgKHRoaXMuYXVkaW9DdHgpIHtcbiAgICAgIHRoaXMuYXVkaW9DdHguY2xvc2UoKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgICB0aGlzLmF1ZGlvQ3R4ID0gbnVsbDtcbiAgICB9XG5cbiAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICB9XG59XG4iLCAiaW1wb3J0IHsgbG9hZFN0YXRlLCBzYXZlU3RhdGUgfSBmcm9tICdAcGlsbG93Zm9ydC93ZWIta2l0L3BsYXRmb3JtJztcbmltcG9ydCB7IGNvbXB1dGVBaVNob3QsIEFpU2hvdFBsYW4gfSBmcm9tICcuL2FpJztcbmltcG9ydCB7IENhcnJvbUF1ZGlvIH0gZnJvbSAnLi9hdWRpbyc7XG5pbXBvcnQge1xuICBDT0lOX1NFVF9DQVRBTE9HLFxuICBTVFJJS0VSX0NBVEFMT0csXG4gIGdldENvaW5TZXREZWYsXG4gIGdldFN0cmlrZXJEZWYsXG59IGZyb20gJy4vY29zbWV0aWNzJztcbmltcG9ydCB7XG4gIERFRkFVTFRfRlJJRU5EUyxcbiAgREVGQVVMVF9GUklFTkRfUkVRVUVTVFMsXG4gIFNVR0dFU1RFRF9QTEFZRVJTLFxuICBlc2NhcGVIdG1sLFxuICBnZXRGcmllbmRUYWcsXG4gIG5vcm1hbGl6ZUZyaWVuZE5hbWUsXG4gIHNvcnRGcmllbmRzQnlTdGF0dXMsXG59IGZyb20gJy4vZnJpZW5kcyc7XG5pbXBvcnQgeyBDYXJyb21OZXR3b3JrQ2xpZW50LCBTaG90UGFja2V0LCBTdGF0ZVN5bmNQYWNrZXQgfSBmcm9tICcuL25ldHdvcmsnO1xuaW1wb3J0IHtcbiAgQ2Fycm9tUGh5c2ljc1dvcmxkLFxuICBERUZBVUxUX1BIWVNJQ1NfQ09ORklHLFxuICBhcmVQaWVjZXNNb3ZpbmcsXG4gIGZpbmRMZWdhbFN0cmlrZXJYLFxuICBpc1N0cmlrZXJQbGFjZW1lbnRWYWxpZCxcbn0gZnJvbSAnLi9waHlzaWNzJztcbmltcG9ydCB7IENhcnJvbVJlbmRlcmVyIH0gZnJvbSAnLi9yZW5kZXJlcic7XG5pbXBvcnQgeyBjcmVhdGVJbml0aWFsUnVsZXNTdGF0ZSwgZXZhbHVhdGVTaG90IH0gZnJvbSAnLi9ydWxlcyc7XG5pbXBvcnQge1xuICBBaW1TdGF0ZSxcbiAgQ29pblNldElkLFxuICBGcmllbmRFbnRyeSxcbiAgRnJpZW5kUmVxdWVzdCxcbiAgR2FtZU1vZGUsXG4gIEdhbWVTY3JlZW4sXG4gIE1hdGNoVHlwZSxcbiAgT3Bwb25lbnRJbmZvLFxuICBQaWVjZUtpbmQsXG4gIFBsYXllcklkLFxuICBQbGF5ZXJQcm9maWxlLFxuICBSdWxlc1N0YXRlLFxuICBTYXZlZFNldHRpbmdzLFxuICBTdHJpa2VyU2tpbixcbiAgVWlTY3JlZW4sXG59IGZyb20gJy4vdHlwZXMnO1xuaW1wb3J0IHsgQ2Fycm9tVm9pY2VDaGF0LCBWb2ljZVN0YXRlU25hcHNob3QgfSBmcm9tICcuL3ZvaWNlJztcblxuY29uc3QgREVGQVVMVF9QUk9GSUxFOiBQbGF5ZXJQcm9maWxlID0ge1xuICBuYW1lOiAnU0FLVVJBX0RVTycsXG4gIGF2YXRhcjogJ2Fzc2V0cy9hdmF0YXJfYm95LnBuZycsXG4gIGxldmVsOiAyNCxcbiAgeHA6IDE0MDAsXG4gIHhwVG9OZXh0OiAyMjAwLFxuICBjb2luczogMzUwMCxcbiAgZ2VtczogODAsXG4gIHRyb3BoaWVzOiAxNDIwLFxuICBzdHJpa2VyU2tpbjogJ3Nha3VyYS1wZWFybCcsXG4gIGNvaW5TZXQ6ICdzYWt1cmEtYmxvc3NvbScsXG4gIHVubG9ja2VkU3RyaWtlcnM6IFsnc2FrdXJhLXBlYXJsJ10sXG4gIHVubG9ja2VkQ29pblNldHM6IFsnc2FrdXJhLWJsb3Nzb20nXSxcbiAgZGFpbHlDbGFpbWVkRGF0ZTogJycsXG59O1xuXG5jb25zdCBERUZBVUxUX1NFVFRJTkdTOiBTYXZlZFNldHRpbmdzID0ge1xuICBhaW1HdWlkZTogdHJ1ZSxcbiAgc2Z4TXV0ZWQ6IGZhbHNlLFxuICBtdXNpY0VuYWJsZWQ6IHRydWUsXG4gIG11c2ljVm9sdW1lOiAwLjY1LFxuICBsYXN0TW9kZTogJ2NsYXNzaWMnLFxuICBwMVdpbnM6IDAsXG4gIHAyV2luczogMCxcbiAgYmVzdEZyZWVzdHlsZTogMCxcbiAgcHJvZmlsZTogeyAuLi5ERUZBVUxUX1BST0ZJTEUgfSxcbiAgZnJpZW5kczogREVGQVVMVF9GUklFTkRTLm1hcCgoZikgPT4gKHsgLi4uZiB9KSksXG4gIGZyaWVuZFJlcXVlc3RzOiBERUZBVUxUX0ZSSUVORF9SRVFVRVNUUy5tYXAoKHIpID0+ICh7IC4uLnIgfSkpLFxufTtcblxuZnVuY3Rpb24gZ2V0TGVhZ3VlTmFtZSh0cm9waGllczogbnVtYmVyKTogc3RyaW5nIHtcbiAgaWYgKHRyb3BoaWVzID49IDIyMDApIHJldHVybiAnU0FLVVJBIE1BU1RFUic7XG4gIGlmICh0cm9waGllcyA+PSAxNzAwKSByZXR1cm4gJ0dSQU5EIExFQUdVRSBJJztcbiAgaWYgKHRyb3BoaWVzID49IDEzNTApIHJldHVybiAnUFJPIExFQUdVRSBJSUknO1xuICBpZiAodHJvcGhpZXMgPj0gOTAwKSByZXR1cm4gJ1NJTFZFUiBMRUFHVUUgSUknO1xuICByZXR1cm4gJ0JST05aRSBMRUFHVUUgSSc7XG59XG5cbmZ1bmN0aW9uIGZvcm1hdE51bShuOiBudW1iZXIpOiBzdHJpbmcge1xuICByZXR1cm4gbi50b0xvY2FsZVN0cmluZygnZW4tVVMnKTtcbn1cblxuY2xhc3MgQ2Fycm9tRHVvR2FtZSB7XG4gIHByaXZhdGUgd29ybGQ6IENhcnJvbVBoeXNpY3NXb3JsZDtcbiAgcHJpdmF0ZSBwcmV2aWV3V29ybGQ6IENhcnJvbVBoeXNpY3NXb3JsZDtcbiAgcHJpdmF0ZSByZW5kZXJlcjogQ2Fycm9tUmVuZGVyZXI7XG4gIHByaXZhdGUgcHJldmlld1JlbmRlcmVyOiBDYXJyb21SZW5kZXJlcjtcbiAgcHJpdmF0ZSBhdWRpbzogQ2Fycm9tQXVkaW87XG4gIHByaXZhdGUgbmV0OiBDYXJyb21OZXR3b3JrQ2xpZW50O1xuICBwcml2YXRlIHZvaWNlOiBDYXJyb21Wb2ljZUNoYXQ7XG4gIHByaXZhdGUgcnVsZXM6IFJ1bGVzU3RhdGU7XG4gIHByaXZhdGUgc2V0dGluZ3M6IFNhdmVkU2V0dGluZ3MgPSB7XG4gICAgLi4uREVGQVVMVF9TRVRUSU5HUyxcbiAgICBwcm9maWxlOiB7XG4gICAgICAuLi5ERUZBVUxUX1BST0ZJTEUsXG4gICAgICB1bmxvY2tlZFN0cmlrZXJzOiBbLi4uREVGQVVMVF9QUk9GSUxFLnVubG9ja2VkU3RyaWtlcnNdLFxuICAgICAgdW5sb2NrZWRDb2luU2V0czogWy4uLkRFRkFVTFRfUFJPRklMRS51bmxvY2tlZENvaW5TZXRzXSxcbiAgICB9LFxuICB9O1xuXG4gIHByaXZhdGUgdWlTY3JlZW46IFVpU2NyZWVuID0gJ3RpdGxlJztcbiAgcHJpdmF0ZSBzZWxlY3RlZE1vZGU6IEdhbWVNb2RlID0gJ2NsYXNzaWMnO1xuICBwcml2YXRlIG1hdGNoVHlwZTogTWF0Y2hUeXBlID0gJ2xvY2FsJztcbiAgcHJpdmF0ZSBwaGFzZTogJ2FpbWluZycgfCAnbW92aW5nJyB8ICdzZXR0bGluZycgPSAnYWltaW5nJztcbiAgcHJpdmF0ZSBwYXVzZWQgPSBmYWxzZTtcblxuICAvLyBTaG9wIFVJIHN0YXRlXG4gIHByaXZhdGUgc2hvcFRhYjogJ3N0cmlrZXJzJyB8ICdjb2lucycgPSAnc3RyaWtlcnMnO1xuICBwcml2YXRlIHNob3BQcmV2aWV3U3RyaWtlcjogU3RyaWtlclNraW4gPSAnc2FrdXJhLXBlYXJsJztcbiAgcHJpdmF0ZSBzaG9wUHJldmlld0NvaW5TZXQ6IENvaW5TZXRJZCA9ICdzYWt1cmEtYmxvc3NvbSc7XG4gIHByaXZhdGUgc2hvcEZlZWRiYWNrOiB7IHRleHQ6IHN0cmluZzsgdG9uZTogJycgfCAnb2snIHwgJ2VycicgfSA9IHsgdGV4dDogJycsIHRvbmU6ICcnIH07XG5cbiAgLy8gRnJpZW5kcyBMaXN0IFVJIHN0YXRlXG4gIHByaXZhdGUgZnJpZW5kc1RhYjogJ2ZyaWVuZHMnIHwgJ3JlcXVlc3RzJyB8ICdhZGQnID0gJ2ZyaWVuZHMnO1xuICBwcml2YXRlIGZyaWVuZHNTZWFyY2hRdWVyeSA9ICcnO1xuICBwcml2YXRlIGZyaWVuZHNGZWVkYmFjazogeyB0ZXh0OiBzdHJpbmc7IHRvbmU6ICcnIHwgJ29rJyB8ICdlcnInIH0gPSB7IHRleHQ6ICcnLCB0b25lOiAnJyB9O1xuXG4gIHByaXZhdGUgYWNjdW11bGF0b3IgPSAwO1xuICBwcml2YXRlIHNldHRsZVRpbWVyID0gMDtcbiAgcHJpdmF0ZSBsYXN0UmFmVGltZSA9IDA7XG4gIHByaXZhdGUgcG9ja2V0ZWRUaGlzU2hvdDogUGllY2VLaW5kW10gPSBbXTtcbiAgcHJpdmF0ZSB0dXJuU2VxID0gMDtcblxuICAvLyBPbmxpbmUgLyBBSSB0dXJuIHRpbWVyICYgQUkgc3RhdGVcbiAgcHJpdmF0ZSB0dXJuVGltZXIgPSAxNTtcbiAgcHJpdmF0ZSByZWFkb25seSB0dXJuRHVyYXRpb24gPSAxNTtcbiAgcHJpdmF0ZSBhaVBlbmRpbmdQbGFuOiBBaVNob3RQbGFuIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgYWlUaGlua1RpbWVyID0gMDtcbiAgcHJpdmF0ZSBhaVNsaWRlU3RhcnRYID0gMC41O1xuICBwcml2YXRlIGFpU2xpZGVQcm9ncmVzcyA9IDA7XG4gIHByaXZhdGUgbW1Db3VudGRvd24gPSAwO1xuICBwcml2YXRlIG1tRm91bmRQZW5kaW5nID0gZmFsc2U7XG4gIHByaXZhdGUgb3Bwb25lbnRJbmZvOiBPcHBvbmVudEluZm8gPSB7XG4gICAgbmFtZTogJ1BMQVlFUiAyJyxcbiAgICBhdmF0YXI6ICdhc3NldHMvYXZhdGFyX2dpcmwucG5nJyxcbiAgICBsZXZlbDogMjIsXG4gICAgaXNCb3Q6IGZhbHNlLFxuICB9O1xuXG4gIC8vIERpcmVjdCBzdHJpa2VyIHRvdWNoLWFuZC1kcmFnIHN0YXRlIChubyBib3R0b20gc2xpZGVyISlcbiAgcHJpdmF0ZSBhaW06IEFpbVN0YXRlID0ge1xuICAgIGRyYWdnaW5nOiBmYWxzZSxcbiAgICBwdWxsWDogMC41LFxuICAgIHB1bGxZOiAwLjgyOCxcbiAgICBhbmdsZTogLU1hdGguUEkgLyAyLFxuICAgIHBvd2VyOiAwLFxuICAgIHZhbGlkOiBmYWxzZSxcbiAgfTtcbiAgcHJpdmF0ZSBkcmFnTW9kZTogJ25vbmUnIHwgJ3BlbmRpbmcnIHwgJ2FpbScgfCAnc2xpZGUnID0gJ25vbmUnO1xuICBwcml2YXRlIGRyYWdTdGFydEJvYXJkID0geyB4OiAwLCB5OiAwIH07XG4gIHByaXZhdGUgYWN0aXZlUG9pbnRlcklkOiBudW1iZXIgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBsYXN0U3RyaWtlclNlbmRNcyA9IDA7XG5cbiAgcHJpdmF0ZSBiYW5uZXJUaW1lb3V0OiBudW1iZXIgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBjaGF0VGltZW91dHM6IFJlY29yZDxQbGF5ZXJJZCwgbnVtYmVyIHwgbnVsbD4gPSB7IDE6IG51bGwsIDI6IG51bGwgfTtcblxuICAvLyBET00gRWxlbWVudHNcbiAgcHJpdmF0ZSBjYW52YXM6IEhUTUxDYW52YXNFbGVtZW50O1xuICBwcml2YXRlIHByZXZpZXdDYW52YXM6IEhUTUxDYW52YXNFbGVtZW50O1xuICBwcml2YXRlIHN0YWdlOiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSBob21lU2NyZWVuOiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSBtbVNjcmVlbjogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgZnJpZW5kc1NjcmVlbjogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgZnJpZW5kc0xpc3RTY3JlZW46IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGdhbWVvdmVyU2NyZWVuOiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSBldmVudEJhbm5lcjogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgcHJhY3RpY2VCYXI6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGNoYXREcmF3ZXI6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGluZm9Nb2RhbDogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgbW9kYWxDYXJkOiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSBwb3dlckZpbGw6IEhUTUxFbGVtZW50O1xuXG4gIGNvbnN0cnVjdG9yKCkge1xuICAgIHRoaXMuY2FudmFzID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2dhbWUtY2FudmFzJykgYXMgSFRNTENhbnZhc0VsZW1lbnQ7XG4gICAgdGhpcy5wcmV2aWV3Q2FudmFzID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3ByZXZpZXctY2FudmFzJykgYXMgSFRNTENhbnZhc0VsZW1lbnQ7XG4gICAgdGhpcy5zdGFnZSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdib2FyZC1zdGFnZScpIGFzIEhUTUxFbGVtZW50O1xuICAgIHRoaXMuaG9tZVNjcmVlbiA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdob21lLXNjcmVlbicpIGFzIEhUTUxFbGVtZW50O1xuICAgIHRoaXMubW1TY3JlZW4gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbWF0Y2htYWtpbmctc2NyZWVuJykgYXMgSFRNTEVsZW1lbnQ7XG4gICAgdGhpcy5mcmllbmRzU2NyZWVuID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZyaWVuZHMtc2NyZWVuJykgYXMgSFRNTEVsZW1lbnQ7XG4gICAgdGhpcy5mcmllbmRzTGlzdFNjcmVlbiA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmcmllbmRzLWxpc3Qtc2NyZWVuJykgYXMgSFRNTEVsZW1lbnQ7XG4gICAgdGhpcy5nYW1lb3ZlclNjcmVlbiA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdnYW1lb3Zlci1zY3JlZW4nKSBhcyBIVE1MRWxlbWVudDtcbiAgICB0aGlzLmV2ZW50QmFubmVyID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2V2ZW50LWJhbm5lcicpIGFzIEhUTUxFbGVtZW50O1xuICAgIHRoaXMucHJhY3RpY2VCYXIgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncHJhY3RpY2UtYmFyJykgYXMgSFRNTEVsZW1lbnQ7XG4gICAgdGhpcy5jaGF0RHJhd2VyID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2NoYXQtZHJhd2VyJykgYXMgSFRNTEVsZW1lbnQ7XG4gICAgdGhpcy5pbmZvTW9kYWwgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnaW5mby1tb2RhbCcpIGFzIEhUTUxFbGVtZW50O1xuICAgIHRoaXMubW9kYWxDYXJkID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21vZGFsLWNhcmQnKSBhcyBIVE1MRWxlbWVudDtcbiAgICB0aGlzLnBvd2VyRmlsbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdwb3dlci1maWxsJykgYXMgSFRNTEVsZW1lbnQ7XG5cbiAgICB0aGlzLndvcmxkID0gbmV3IENhcnJvbVBoeXNpY3NXb3JsZChERUZBVUxUX1BIWVNJQ1NfQ09ORklHKTtcbiAgICB0aGlzLnByZXZpZXdXb3JsZCA9IG5ldyBDYXJyb21QaHlzaWNzV29ybGQoREVGQVVMVF9QSFlTSUNTX0NPTkZJRyk7XG4gICAgdGhpcy5yZW5kZXJlciA9IG5ldyBDYXJyb21SZW5kZXJlcih0aGlzLmNhbnZhcyk7XG4gICAgdGhpcy5wcmV2aWV3UmVuZGVyZXIgPSBuZXcgQ2Fycm9tUmVuZGVyZXIodGhpcy5wcmV2aWV3Q2FudmFzKTtcbiAgICB0aGlzLmF1ZGlvID0gbmV3IENhcnJvbUF1ZGlvKHtcbiAgICAgIHNmeE11dGVkOiBERUZBVUxUX1NFVFRJTkdTLnNmeE11dGVkLFxuICAgICAgbXVzaWNFbmFibGVkOiBERUZBVUxUX1NFVFRJTkdTLm11c2ljRW5hYmxlZCxcbiAgICAgIG11c2ljVm9sdW1lOiBERUZBVUxUX1NFVFRJTkdTLm11c2ljVm9sdW1lLFxuICAgIH0pO1xuICAgIHRoaXMucnVsZXMgPSBjcmVhdGVJbml0aWFsUnVsZXNTdGF0ZSgnY2xhc3NpYycpO1xuXG4gICAgdGhpcy53b3JsZC5yZXNldFJhY2soKTtcbiAgICB0aGlzLnByZXZpZXdXb3JsZC5yZXNldFJhY2soKTtcblxuICAgIHRoaXMudm9pY2UgPSBuZXcgQ2Fycm9tVm9pY2VDaGF0KHtcbiAgICAgIHNlbmRTaWduYWw6IChwYXlsb2FkKSA9PiB7XG4gICAgICAgIHRoaXMubmV0LnNlbmRWb2ljZVNpZ25hbChwYXlsb2FkKTtcbiAgICAgIH0sXG4gICAgICBvblN0YXRlQ2hhbmdlOiAoc25hcCkgPT4ge1xuICAgICAgICB0aGlzLnVwZGF0ZVZvaWNlVUkoc25hcCk7XG4gICAgICB9LFxuICAgICAgb25Ub2FzdDogKG1zZywgaXNFcnIpID0+IHtcbiAgICAgICAgaWYgKHRoaXMudWlTY3JlZW4gPT09ICdwbGF5aW5nJykge1xuICAgICAgICAgIHRoaXMuc2hvd0Jhbm5lcihtc2csIGlzRXJyID8gJ2ZvdWwnIDogJ2luZm8nKTtcbiAgICAgICAgfSBlbHNlIGlmICh0aGlzLnVpU2NyZWVuID09PSAnZnJpZW5kcycpIHtcbiAgICAgICAgICB0aGlzLnNldFRleHQoJ2ZyLXN0YXR1cycsIG1zZyk7XG4gICAgICAgIH1cbiAgICAgIH0sXG4gICAgfSk7XG5cbiAgICB0aGlzLm5ldCA9IG5ldyBDYXJyb21OZXR3b3JrQ2xpZW50KHtcbiAgICAgIG9uU3RhdHVzOiAobXNnKSA9PiB7XG4gICAgICAgIHRoaXMuc2V0VGV4dCgnbW0tc3RhdHVzJywgbXNnKTtcbiAgICAgICAgdGhpcy5zZXRUZXh0KCdmci1zdGF0dXMnLCBtc2cpO1xuICAgICAgfSxcbiAgICAgIG9uUm9vbUNyZWF0ZWQ6IChjb2RlKSA9PiB7XG4gICAgICAgIHRoaXMuc2V0VGV4dCgnZnItcm9vbS1jb2RlJywgY29kZSk7XG4gICAgICAgIHRoaXMudXBkYXRlRnJpZW5kc0xvYmJ5VUkoKTtcbiAgICAgIH0sXG4gICAgICBvblJvb21Kb2luZWQ6IChjb2RlLCBsb2NhbFBsYXllciwgb3BwKSA9PiB7XG4gICAgICAgIHRoaXMub3Bwb25lbnRJbmZvID0gb3BwO1xuICAgICAgICB0aGlzLnNldFRleHQoJ2ZyLXJvb20tY29kZScsIGNvZGUpO1xuICAgICAgICB0aGlzLnNldFRleHQoJ2ZyLXN0YXR1cycsIGAke29wcC5uYW1lfSBqb2luZWQhIEJvdGggdGFwIFJFQURZIHRvIHN0YXJ0LmApO1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDaGF0UG9wKCk7XG4gICAgICAgIHRoaXMudm9pY2Uuc2V0U2Vzc2lvbkFjdGl2ZSh0cnVlLCBsb2NhbFBsYXllciA9PT0gMSk7XG4gICAgICAgIHRoaXMudXBkYXRlRnJpZW5kc0xvYmJ5VUkoKTtcbiAgICAgIH0sXG4gICAgICBvbk9wcG9uZW50UmVhZHk6IChyZWFkeSkgPT4ge1xuICAgICAgICB0aGlzLnNldFRleHQoJ2ZyLXAyLXJlYWR5JywgcmVhZHkgPyAnUkVBRFkhJyA6ICdOT1QgUkVBRFknKTtcbiAgICAgIH0sXG4gICAgICBvbk1hdGNoRm91bmQ6IChsb2NhbFBsYXllciwgb3BwLCBtb2RlLCBpc0JvdCkgPT4ge1xuICAgICAgICB0aGlzLm9wcG9uZW50SW5mbyA9IG9wcDtcbiAgICAgICAgdGhpcy5zZWxlY3RlZE1vZGUgPSBtb2RlO1xuICAgICAgICB0aGlzLm1tRm91bmRQZW5kaW5nID0gdHJ1ZTtcbiAgICAgICAgdGhpcy5tbUNvdW50ZG93biA9IDAuMzU7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheUNoYXRQb3AoKTtcbiAgICAgICAgaWYgKCFpc0JvdCkge1xuICAgICAgICAgIHRoaXMudm9pY2Uuc2V0U2Vzc2lvbkFjdGl2ZSh0cnVlLCBsb2NhbFBsYXllciA9PT0gMSk7XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgdGhpcy52b2ljZS5zdG9wKCk7XG4gICAgICAgIH1cbiAgICAgICAgdGhpcy5yZW5kZXJNYXRjaG1ha2luZ0ZvdW5kKG9wcCwgaXNCb3QpO1xuICAgICAgfSxcbiAgICAgIG9uUmVtb3RlU3RyaWtlck1vdmU6ICh4KSA9PiB7XG4gICAgICAgIGlmICh0aGlzLnVpU2NyZWVuID09PSAncGxheWluZycgJiYgdGhpcy5waGFzZSA9PT0gJ2FpbWluZycgJiYgIXRoaXMuY2FuTG9jYWxQbGF5ZXJBY3QoKSkge1xuICAgICAgICAgIHRoaXMuc2V0U3RyaWtlclBvc2l0aW9uKHgsIGZhbHNlKTtcbiAgICAgICAgfVxuICAgICAgfSxcbiAgICAgIG9uUmVtb3RlU2hvdDogKHNob3QpID0+IHtcbiAgICAgICAgdGhpcy5hcHBseVJlbW90ZVNob3Qoc2hvdCk7XG4gICAgICB9LFxuICAgICAgb25TdGF0ZVN5bmM6IChzeW5jKSA9PiB7XG4gICAgICAgIHRoaXMuYXBwbHlTdGF0ZVN5bmMoc3luYyk7XG4gICAgICB9LFxuICAgICAgb25DaGF0OiAoc2VuZGVyLCB0ZXh0KSA9PiB7XG4gICAgICAgIC8vIE9ubHkgZGlzcGxheSBxdWljayBjaGF0IHNlbnQgYnkgcmVhbCBodW1hbiBwZWVyc1xuICAgICAgICBpZiAodGhpcy5uZXQub3Bwb25lbnRJc0JvdCkgcmV0dXJuO1xuICAgICAgICB0aGlzLnNob3dDaGF0QnViYmxlKHNlbmRlciwgdGV4dCk7XG4gICAgICB9LFxuICAgICAgb25Wb2ljZVNpZ25hbDogKHBheWxvYWQpID0+IHtcbiAgICAgICAgdGhpcy52b2ljZS5oYW5kbGVTaWduYWwocGF5bG9hZCk7XG4gICAgICB9LFxuICAgICAgb25SZW1hdGNoUmVxdWVzdDogKCkgPT4ge1xuICAgICAgICB0aGlzLnNob3dCYW5uZXIoYCR7dGhpcy5vcHBvbmVudEluZm8ubmFtZX0gd2FudHMgYSBSZW1hdGNoIWAsICdnb2xkJyk7XG4gICAgICAgIGNvbnN0IGJ0biA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tcmVtYXRjaCcpO1xuICAgICAgICBpZiAoYnRuKSBidG4udGV4dENvbnRlbnQgPSAnXHUyNzEzIEFDQ0VQVCBSRU1BVENIJztcbiAgICAgIH0sXG4gICAgICBvblJlbWF0Y2hTdGFydDogKCkgPT4ge1xuICAgICAgICB0aGlzLnN0YXJ0TWF0Y2godGhpcy5zZWxlY3RlZE1vZGUsIHRoaXMubWF0Y2hUeXBlKTtcbiAgICAgIH0sXG4gICAgICBvbk9wcG9uZW50TGVmdDogKCkgPT4ge1xuICAgICAgICB0aGlzLnZvaWNlLnN0b3AoKTtcbiAgICAgICAgaWYgKHRoaXMudWlTY3JlZW4gPT09ICdwbGF5aW5nJykge1xuICAgICAgICAgIHRoaXMuc2hvd0Jhbm5lcignT3Bwb25lbnQgZGlzY29ubmVjdGVkIFx1MjAxNCBjb250aW51aW5nIHZzIEFJIScsICdmb3VsJyk7XG4gICAgICAgICAgdGhpcy5uZXQub3Bwb25lbnRJc0JvdCA9IHRydWU7XG4gICAgICAgICAgdGhpcy5vcHBvbmVudEluZm8uaXNCb3QgPSB0cnVlO1xuICAgICAgICAgIHRoaXMudXBkYXRlVm9pY2VVSSh0aGlzLnZvaWNlLmdldFNuYXBzaG90KCkpO1xuICAgICAgICAgIHRoaXMuc2NoZWR1bGVBaUlmTmVlZGVkKCk7XG4gICAgICAgIH0gZWxzZSBpZiAodGhpcy51aVNjcmVlbiA9PT0gJ2ZyaWVuZHMnKSB7XG4gICAgICAgICAgdGhpcy5zZXRUZXh0KCdmci1zdGF0dXMnLCAnRnJpZW5kIGxlZnQgdGhlIHJvb20uJyk7XG4gICAgICAgICAgdGhpcy51cGRhdGVGcmllbmRzTG9iYnlVSSgpO1xuICAgICAgICB9XG4gICAgICB9LFxuICAgIH0pO1xuXG4gICAgdGhpcy5iaW5kVUkoKTtcbiAgICB0aGlzLmJpbmRDYW52YXNJbnB1dCgpO1xuICAgIHRoaXMuaGFuZGxlUmVzaXplKCk7XG4gICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ3Jlc2l6ZScsICgpID0+IHRoaXMuaGFuZGxlUmVzaXplKCkpO1xuICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdiZWZvcmV1bmxvYWQnLCAoKSA9PiB0aGlzLnZvaWNlLnN0b3AoKSk7XG5cbiAgICB0aGlzLnVwZGF0ZVByb2ZpbGVVSSgpO1xuICAgIHRoaXMudXBkYXRlRnJpZW5kc0JhZGdlKCk7XG4gICAgdGhpcy51cGRhdGVWb2ljZVVJKHRoaXMudm9pY2UuZ2V0U25hcHNob3QoKSk7XG4gICAgdGhpcy5yZWdpc3RlcldpbmRvd0hhbmRsZSgpO1xuICAgIHRoaXMuaW5pdEFzeW5jKCk7XG5cbiAgICB0aGlzLmxhc3RSYWZUaW1lID0gcGVyZm9ybWFuY2Uubm93KCk7XG4gICAgcmVxdWVzdEFuaW1hdGlvbkZyYW1lKCh0KSA9PiB0aGlzLmxvb3AodCkpO1xuICB9XG5cbiAgcHJpdmF0ZSBzZXRUZXh0KGlkOiBzdHJpbmcsIHZhbDogc3RyaW5nKTogdm9pZCB7XG4gICAgY29uc3QgZWwgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZChpZCk7XG4gICAgaWYgKGVsKSBlbC50ZXh0Q29udGVudCA9IHZhbDtcbiAgfVxuXG4gIHByaXZhdGUgbWlncmF0ZVN0cmlrZXJJZChyYXc6IHVua25vd24pOiBTdHJpa2VyU2tpbiB7XG4gICAgaWYgKHJhdyA9PT0gJ3Jvc2UtZ29sZCcpIHJldHVybiAncm9zZS1xdWFydHonO1xuICAgIGlmIChyYXcgPT09ICdsYXZlbmRlci1zdGFyJykgcmV0dXJuICdjZWxlc3RpYWwtcGVhcmwnO1xuICAgIGNvbnN0IHZhbGlkID0gU1RSSUtFUl9DQVRBTE9HLmZpbmQoKHMpID0+IHMuaWQgPT09IHJhdyk7XG4gICAgcmV0dXJuIHZhbGlkID8gdmFsaWQuaWQgOiAnc2FrdXJhLXBlYXJsJztcbiAgfVxuXG4gIHByaXZhdGUgbWlncmF0ZUNvaW5TZXRJZChyYXc6IHVua25vd24pOiBDb2luU2V0SWQge1xuICAgIGNvbnN0IHZhbGlkID0gQ09JTl9TRVRfQ0FUQUxPRy5maW5kKChjKSA9PiBjLmlkID09PSByYXcpO1xuICAgIHJldHVybiB2YWxpZCA/IHZhbGlkLmlkIDogJ3Nha3VyYS1ibG9zc29tJztcbiAgfVxuXG4gIHByaXZhdGUgYXN5bmMgaW5pdEFzeW5jKCk6IFByb21pc2U8dm9pZD4ge1xuICAgIGF3YWl0IHRoaXMuYXVkaW8ucHJlbG9hZCgpO1xuICAgIHRyeSB7XG4gICAgICBjb25zdCBsb2FkZWQgPSBhd2FpdCBsb2FkU3RhdGU8UGFydGlhbDxTYXZlZFNldHRpbmdzPj4oJ2NhcnJvbV9kdW9fdjInLCBERUZBVUxUX1NFVFRJTkdTKTtcbiAgICAgIGNvbnN0IHJhd1Byb2Y6IFBhcnRpYWw8UGxheWVyUHJvZmlsZT4gPSBsb2FkZWQucHJvZmlsZSB8fCB7fTtcbiAgICAgIGNvbnN0IHN0cmlrZXJTa2luID0gdGhpcy5taWdyYXRlU3RyaWtlcklkKHJhd1Byb2Yuc3RyaWtlclNraW4pO1xuICAgICAgY29uc3QgY29pblNldCA9IHRoaXMubWlncmF0ZUNvaW5TZXRJZChyYXdQcm9mLmNvaW5TZXQpO1xuXG4gICAgICBjb25zdCByYXdTdHJpa2VycyA9IEFycmF5LmlzQXJyYXkocmF3UHJvZi51bmxvY2tlZFN0cmlrZXJzKVxuICAgICAgICA/IHJhd1Byb2YudW5sb2NrZWRTdHJpa2Vycy5tYXAoKGlkKSA9PiB0aGlzLm1pZ3JhdGVTdHJpa2VySWQoaWQpKVxuICAgICAgICA6IFtdO1xuICAgICAgY29uc3QgdW5sb2NrZWRTdHJpa2VycyA9IEFycmF5LmZyb20oXG4gICAgICAgIG5ldyBTZXQ8U3RyaWtlclNraW4+KFsnc2FrdXJhLXBlYXJsJywgc3RyaWtlclNraW4sIC4uLnJhd1N0cmlrZXJzXSlcbiAgICAgICk7XG5cbiAgICAgIGNvbnN0IHJhd0NvaW5TZXRzID0gQXJyYXkuaXNBcnJheShyYXdQcm9mLnVubG9ja2VkQ29pblNldHMpXG4gICAgICAgID8gcmF3UHJvZi51bmxvY2tlZENvaW5TZXRzLm1hcCgoaWQpID0+IHRoaXMubWlncmF0ZUNvaW5TZXRJZChpZCkpXG4gICAgICAgIDogW107XG4gICAgICBjb25zdCB1bmxvY2tlZENvaW5TZXRzID0gQXJyYXkuZnJvbShcbiAgICAgICAgbmV3IFNldDxDb2luU2V0SWQ+KFsnc2FrdXJhLWJsb3Nzb20nLCBjb2luU2V0LCAuLi5yYXdDb2luU2V0c10pXG4gICAgICApO1xuXG4gICAgICBjb25zdCBsZWdhY3lNdXRlZCA9IHR5cGVvZiBsb2FkZWQubXV0ZWQgPT09ICdib29sZWFuJyA/IGxvYWRlZC5tdXRlZCA6IGZhbHNlO1xuICAgICAgY29uc3Qgc2Z4TXV0ZWQgPSB0eXBlb2YgbG9hZGVkLnNmeE11dGVkID09PSAnYm9vbGVhbicgPyBsb2FkZWQuc2Z4TXV0ZWQgOiBsZWdhY3lNdXRlZDtcbiAgICAgIGNvbnN0IG11c2ljRW5hYmxlZCA9XG4gICAgICAgIHR5cGVvZiBsb2FkZWQubXVzaWNFbmFibGVkID09PSAnYm9vbGVhbicgPyBsb2FkZWQubXVzaWNFbmFibGVkIDogIWxlZ2FjeU11dGVkO1xuICAgICAgY29uc3QgbXVzaWNWb2x1bWUgPVxuICAgICAgICB0eXBlb2YgbG9hZGVkLm11c2ljVm9sdW1lID09PSAnbnVtYmVyJyAmJiBOdW1iZXIuaXNGaW5pdGUobG9hZGVkLm11c2ljVm9sdW1lKVxuICAgICAgICAgID8gTWF0aC5taW4oMSwgTWF0aC5tYXgoMCwgbG9hZGVkLm11c2ljVm9sdW1lKSlcbiAgICAgICAgICA6IERFRkFVTFRfU0VUVElOR1MubXVzaWNWb2x1bWU7XG5cbiAgICAgIGNvbnN0IGxvYWRlZEZyaWVuZHMgPSBBcnJheS5pc0FycmF5KGxvYWRlZC5mcmllbmRzKVxuICAgICAgICA/IGxvYWRlZC5mcmllbmRzLmZpbHRlcigoZik6IGYgaXMgRnJpZW5kRW50cnkgPT4gQm9vbGVhbihmICYmIHR5cGVvZiBmLm5hbWUgPT09ICdzdHJpbmcnKSlcbiAgICAgICAgOiBERUZBVUxUX0ZSSUVORFMubWFwKChmKSA9PiAoeyAuLi5mIH0pKTtcbiAgICAgIGNvbnN0IGxvYWRlZFJlcXVlc3RzID0gQXJyYXkuaXNBcnJheShsb2FkZWQuZnJpZW5kUmVxdWVzdHMpXG4gICAgICAgID8gbG9hZGVkLmZyaWVuZFJlcXVlc3RzLmZpbHRlcigocik6IHIgaXMgRnJpZW5kUmVxdWVzdCA9PiBCb29sZWFuKHIgJiYgdHlwZW9mIHIubmFtZSA9PT0gJ3N0cmluZycpKVxuICAgICAgICA6IERFRkFVTFRfRlJJRU5EX1JFUVVFU1RTLm1hcCgocikgPT4gKHsgLi4uciB9KSk7XG5cbiAgICAgIHRoaXMuc2V0dGluZ3MgPSB7XG4gICAgICAgIC4uLkRFRkFVTFRfU0VUVElOR1MsXG4gICAgICAgIC4uLmxvYWRlZCxcbiAgICAgICAgc2Z4TXV0ZWQsXG4gICAgICAgIG11c2ljRW5hYmxlZCxcbiAgICAgICAgbXVzaWNWb2x1bWUsXG4gICAgICAgIGZyaWVuZHM6IGxvYWRlZEZyaWVuZHMsXG4gICAgICAgIGZyaWVuZFJlcXVlc3RzOiBsb2FkZWRSZXF1ZXN0cyxcbiAgICAgICAgcHJvZmlsZToge1xuICAgICAgICAgIC4uLkRFRkFVTFRfUFJPRklMRSxcbiAgICAgICAgICAuLi5yYXdQcm9mLFxuICAgICAgICAgIGNvaW5zOiBOdW1iZXIuaXNGaW5pdGUocmF3UHJvZi5jb2lucykgPyBNYXRoLm1heCgwLCBOdW1iZXIocmF3UHJvZi5jb2lucykpIDogREVGQVVMVF9QUk9GSUxFLmNvaW5zLFxuICAgICAgICAgIGdlbXM6IE51bWJlci5pc0Zpbml0ZShyYXdQcm9mLmdlbXMpID8gTWF0aC5tYXgoMCwgTnVtYmVyKHJhd1Byb2YuZ2VtcykpIDogREVGQVVMVF9QUk9GSUxFLmdlbXMsXG4gICAgICAgICAgc3RyaWtlclNraW4sXG4gICAgICAgICAgY29pblNldCxcbiAgICAgICAgICB1bmxvY2tlZFN0cmlrZXJzLFxuICAgICAgICAgIHVubG9ja2VkQ29pblNldHMsXG4gICAgICAgIH0sXG4gICAgICB9O1xuICAgICAgdGhpcy5zaG9wUHJldmlld1N0cmlrZXIgPSBzdHJpa2VyU2tpbjtcbiAgICAgIHRoaXMuc2hvcFByZXZpZXdDb2luU2V0ID0gY29pblNldDtcbiAgICAgIHRoaXMuc2VsZWN0ZWRNb2RlID0gdGhpcy5zZXR0aW5ncy5sYXN0TW9kZSB8fCAnY2xhc3NpYyc7XG4gICAgICB0aGlzLmF1ZGlvLmFwcGx5U2V0dGluZ3Moe1xuICAgICAgICBzZnhNdXRlZDogdGhpcy5zZXR0aW5ncy5zZnhNdXRlZCxcbiAgICAgICAgbXVzaWNFbmFibGVkOiB0aGlzLnNldHRpbmdzLm11c2ljRW5hYmxlZCxcbiAgICAgICAgbXVzaWNWb2x1bWU6IHRoaXMuc2V0dGluZ3MubXVzaWNWb2x1bWUsXG4gICAgICB9KTtcbiAgICAgIHRoaXMudXBkYXRlUHJvZmlsZVVJKCk7XG4gICAgICB0aGlzLnVwZGF0ZVRvZ2dsZUxhYmVscygpO1xuICAgICAgdGhpcy51cGRhdGVGcmllbmRzQmFkZ2UoKTtcbiAgICB9IGNhdGNoIHtcbiAgICAgIC8vIGtlZXAgZGVmYXVsdHNcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHBlcnNpc3RTZXR0aW5ncygpOiB2b2lkIHtcbiAgICBzYXZlU3RhdGUoJ2NhcnJvbV9kdW9fdjInLCB0aGlzLnNldHRpbmdzKS5jYXRjaCgoKSA9PiB7fSk7XG4gIH1cblxuICBwcml2YXRlIGhhbmRsZVJlc2l6ZSgpOiB2b2lkIHtcbiAgICBjb25zdCByZWN0ID0gdGhpcy5zdGFnZS5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKTtcbiAgICBpZiAocmVjdC53aWR0aCA+IDAgJiYgcmVjdC5oZWlnaHQgPiAwKSB7XG4gICAgICB0aGlzLnJlbmRlcmVyLnJlc2l6ZShyZWN0LndpZHRoLCByZWN0LmhlaWdodCk7XG4gICAgfVxuICAgIGNvbnN0IHByZVJlY3QgPSB0aGlzLnByZXZpZXdDYW52YXMucGFyZW50RWxlbWVudD8uZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7XG4gICAgaWYgKHByZVJlY3QgJiYgcHJlUmVjdC53aWR0aCA+IDAgJiYgcHJlUmVjdC5oZWlnaHQgPiAwKSB7XG4gICAgICB0aGlzLnByZXZpZXdSZW5kZXJlci5yZXNpemUocHJlUmVjdC53aWR0aCwgcHJlUmVjdC5oZWlnaHQpO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgY2xlYXJDaGF0QnViYmxlcygpOiB2b2lkIHtcbiAgICBmb3IgKGNvbnN0IHBpZCBvZiBbMSwgMl0gYXMgUGxheWVySWRbXSkge1xuICAgICAgY29uc3QgZWwgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZChwaWQgPT09IDEgPyAnY2hhdC1idWJibGUtcDEnIDogJ2NoYXQtYnViYmxlLXAyJyk7XG4gICAgICBlbD8uY2xhc3NMaXN0LnJlbW92ZSgnc2hvdycpO1xuICAgICAgaWYgKHRoaXMuY2hhdFRpbWVvdXRzW3BpZF0gIT09IG51bGwpIHtcbiAgICAgICAgd2luZG93LmNsZWFyVGltZW91dCh0aGlzLmNoYXRUaW1lb3V0c1twaWRdISk7XG4gICAgICAgIHRoaXMuY2hhdFRpbWVvdXRzW3BpZF0gPSBudWxsO1xuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgc2hvd1NjcmVlbihuZXh0OiBVaVNjcmVlbik6IHZvaWQge1xuICAgIHRoaXMudWlTY3JlZW4gPSBuZXh0O1xuICAgIGNvbnN0IGlzUGxheWluZyA9IG5leHQgPT09ICdwbGF5aW5nJztcbiAgICBkb2N1bWVudC5ib2R5LmNsYXNzTGlzdC50b2dnbGUoJ29uLW1lbnUnLCAhaXNQbGF5aW5nKTtcbiAgICB0aGlzLmhvbWVTY3JlZW4uY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgbmV4dCAhPT0gJ3RpdGxlJyk7XG4gICAgdGhpcy5tbVNjcmVlbi5jbGFzc0xpc3QudG9nZ2xlKCdoaWRkZW4nLCBuZXh0ICE9PSAnbWF0Y2htYWtpbmcnKTtcbiAgICB0aGlzLmZyaWVuZHNTY3JlZW4uY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgbmV4dCAhPT0gJ2ZyaWVuZHMnKTtcbiAgICB0aGlzLmZyaWVuZHNMaXN0U2NyZWVuLmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsIG5leHQgIT09ICdmcmllbmRzLWxpc3QnKTtcbiAgICB0aGlzLmdhbWVvdmVyU2NyZWVuLmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsIG5leHQgIT09ICdnYW1lb3ZlcicpO1xuICAgIHRoaXMuY2hhdERyYXdlci5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICBpZiAoIWlzUGxheWluZykge1xuICAgICAgdGhpcy5jbGVhckNoYXRCdWJibGVzKCk7XG4gICAgfVxuICAgIHRoaXMudXBkYXRlVm9pY2VVSSh0aGlzLnZvaWNlLmdldFNuYXBzaG90KCkpO1xuICAgIHRoaXMuaGFuZGxlUmVzaXplKCk7XG4gIH1cblxuICBwcml2YXRlIGJpbmRVSSgpOiB2b2lkIHtcbiAgICAvLyAxLiBIT01FIFNDUkVFTiBNT0RFIEJVVFRPTlNcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXBsYXktb25saW5lJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMub3Blbk1hdGNobWFraW5nKCk7XG4gICAgfSk7XG5cbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXBsYXktZnJpZW5kcycpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLm9wZW5GcmllbmRzUm9vbSgpO1xuICAgIH0pO1xuXG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1wbGF5LWFpJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMudm9pY2Uuc3RvcCgpO1xuICAgICAgdGhpcy5uZXQuY2FuY2VsKCk7XG4gICAgICB0aGlzLm9wcG9uZW50SW5mbyA9IHtcbiAgICAgICAgbmFtZTogJ1NBS1VSQSBCT1QnLFxuICAgICAgICBhdmF0YXI6ICdhc3NldHMvYXZhdGFyX2JvdC5wbmcnLFxuICAgICAgICBsZXZlbDogTWF0aC5tYXgoMTAsIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5sZXZlbCArIDIpLFxuICAgICAgICBpc0JvdDogdHJ1ZSxcbiAgICAgIH07XG4gICAgICB0aGlzLnN0YXJ0TWF0Y2godGhpcy5zZWxlY3RlZE1vZGUgPT09ICdwcmFjdGljZScgPyAnY2xhc3NpYycgOiB0aGlzLnNlbGVjdGVkTW9kZSwgJ2FpJyk7XG4gICAgfSk7XG5cbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXBhc3MtcGxheScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLnZvaWNlLnN0b3AoKTtcbiAgICAgIHRoaXMubmV0LmNhbmNlbCgpO1xuICAgICAgdGhpcy5vcHBvbmVudEluZm8gPSB7XG4gICAgICAgIG5hbWU6ICdQTEFZRVIgMicsXG4gICAgICAgIGF2YXRhcjogJ2Fzc2V0cy9hdmF0YXJfZ2lybC5wbmcnLFxuICAgICAgICBsZXZlbDogdGhpcy5zZXR0aW5ncy5wcm9maWxlLmxldmVsLFxuICAgICAgICBpc0JvdDogZmFsc2UsXG4gICAgICB9O1xuICAgICAgdGhpcy5zdGFydE1hdGNoKHRoaXMuc2VsZWN0ZWRNb2RlID09PSAncHJhY3RpY2UnID8gJ2NsYXNzaWMnIDogdGhpcy5zZWxlY3RlZE1vZGUsICdsb2NhbCcpO1xuICAgIH0pO1xuXG4gICAgLy8gRGFpbHkgUmV3YXJkcyBDbGFpbVxuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tY2xhaW0tZGFpbHknKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlWaWN0b3J5KCk7XG4gICAgICBjb25zdCB0b2RheSA9IG5ldyBEYXRlKCkudG9JU09TdHJpbmcoKS5zbGljZSgwLCAxMCk7XG4gICAgICBpZiAodGhpcy5zZXR0aW5ncy5wcm9maWxlLmRhaWx5Q2xhaW1lZERhdGUgPT09IHRvZGF5KSByZXR1cm47XG4gICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUuZGFpbHlDbGFpbWVkRGF0ZSA9IHRvZGF5O1xuICAgICAgdGhpcy5zZXR0aW5ncy5wcm9maWxlLmNvaW5zICs9IDI1MDA7XG4gICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUuZ2VtcyArPSAyNTtcbiAgICAgIHRoaXMucGVyc2lzdFNldHRpbmdzKCk7XG4gICAgICB0aGlzLnVwZGF0ZVByb2ZpbGVVSSgpO1xuICAgIH0pO1xuXG4gICAgLy8gVG9wIFNldHRpbmdzLCBXYWxsZXQgLT4gU2hvcCwgJiBQcm9maWxlXG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1zZXR0aW5ncycpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLm9wZW5Nb2RhbCgnc2V0dGluZ3MnKTtcbiAgICB9KTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWhvbWUtY29pbnMnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy5vcGVuTW9kYWwoJ3Nob3AnKTtcbiAgICB9KTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWhvbWUtZ2VtcycpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLm9wZW5Nb2RhbCgnc2hvcCcpO1xuICAgIH0pO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tb3Blbi1wcm9maWxlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMub3Blbk1vZGFsKCdwcm9maWxlJyk7XG4gICAgfSk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1jbG9zZS1tb2RhbCcpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLmluZm9Nb2RhbC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICB9KTtcbiAgICB0aGlzLmluZm9Nb2RhbC5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIChlKSA9PiB7XG4gICAgICBpZiAoZS50YXJnZXQgPT09IHRoaXMuaW5mb01vZGFsKSB0aGlzLmluZm9Nb2RhbC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICB9KTtcblxuICAgIC8vIEJvdHRvbSBIb21lIE5hdmlnYXRpb24gVGFic1xuICAgIGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCcubmF2LXRhYicpLmZvckVhY2goKHRhYikgPT4ge1xuICAgICAgdGFiLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICAgIGNvbnN0IG5hbWUgPSB0YWIuZGF0YXNldC50YWI7XG4gICAgICAgIGlmICghbmFtZSB8fCBuYW1lID09PSAnaG9tZScpIHtcbiAgICAgICAgICB0aGlzLmluZm9Nb2RhbC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICAgICAgICByZXR1cm47XG4gICAgICAgIH1cbiAgICAgICAgaWYgKG5hbWUgPT09ICdmcmllbmRzJykge1xuICAgICAgICAgIHRoaXMuaW5mb01vZGFsLmNsYXNzTGlzdC5hZGQoJ2hpZGRlbicpO1xuICAgICAgICAgIHRoaXMub3BlbkZyaWVuZHNMaXN0U2NyZWVuKCk7XG4gICAgICAgICAgcmV0dXJuO1xuICAgICAgICB9XG4gICAgICAgIGlmIChuYW1lID09PSAnbW9kZXMnIHx8IG5hbWUgPT09ICdzaG9wJyB8fCBuYW1lID09PSAncmFua2luZycgfHwgbmFtZSA9PT0gJ3Byb2ZpbGUnKSB7XG4gICAgICAgICAgdGhpcy5vcGVuTW9kYWwobmFtZSk7XG4gICAgICAgIH1cbiAgICAgIH0pO1xuICAgIH0pO1xuXG4gICAgLy8gMkMuIEZSSUVORFMgTElTVCBTQ1JFRU4gQ09OVFJPTFNcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWZsLWJhY2snKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy5zaG93U2NyZWVuKCd0aXRsZScpO1xuICAgIH0pO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZmwtcm9vbScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLm9wZW5GcmllbmRzUm9vbSgpO1xuICAgIH0pO1xuICAgIGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCcuZnJpZW5kcy10YWItYnRuJykuZm9yRWFjaCgoYnRuKSA9PiB7XG4gICAgICBidG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICAgIGNvbnN0IHRhYiA9IGJ0bi5kYXRhc2V0LmZ0YWIgYXMgJ2ZyaWVuZHMnIHwgJ3JlcXVlc3RzJyB8ICdhZGQnIHwgdW5kZWZpbmVkO1xuICAgICAgICBpZiAoIXRhYikgcmV0dXJuO1xuICAgICAgICB0aGlzLmZyaWVuZHNUYWIgPSB0YWI7XG4gICAgICAgIHRoaXMuZnJpZW5kc0ZlZWRiYWNrID0geyB0ZXh0OiAnJywgdG9uZTogJycgfTtcbiAgICAgICAgdGhpcy5yZW5kZXJGcmllbmRzTGlzdFNjcmVlbigpO1xuICAgICAgfSk7XG4gICAgfSk7XG4gICAgY29uc3QgZmxTZWFyY2ggPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZmwtc2VhcmNoLWlucHV0JykgYXMgSFRNTElucHV0RWxlbWVudCB8IG51bGw7XG4gICAgZmxTZWFyY2g/LmFkZEV2ZW50TGlzdGVuZXIoJ2lucHV0JywgKCkgPT4ge1xuICAgICAgdGhpcy5mcmllbmRzU2VhcmNoUXVlcnkgPSBmbFNlYXJjaC52YWx1ZTtcbiAgICAgIHRoaXMucmVuZGVyRnJpZW5kc0xpc3RTY3JlZW4oKTtcbiAgICB9KTtcblxuICAgIC8vIDJBLiBNQVRDSE1BS0lORyBTQ1JFRU4gQ09OVFJPTFNcbiAgICBjb25zdCBjYW5jZWxNbSA9ICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLm1tRm91bmRQZW5kaW5nID0gZmFsc2U7XG4gICAgICB0aGlzLnZvaWNlLnN0b3AoKTtcbiAgICAgIHRoaXMubmV0LmNhbmNlbCgpO1xuICAgICAgdGhpcy5zaG93U2NyZWVuKCd0aXRsZScpO1xuICAgIH07XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1tbS1iYWNrJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgY2FuY2VsTW0pO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tbW0tY2FuY2VsJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgY2FuY2VsTW0pO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tbW0tdG9nZ2xlLW1vZGUnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy5zZWxlY3RlZE1vZGUgPSB0aGlzLnNlbGVjdGVkTW9kZSA9PT0gJ2NsYXNzaWMnID8gJ2ZyZWVzdHlsZScgOiAnY2xhc3NpYyc7XG4gICAgICB0aGlzLnNldHRpbmdzLmxhc3RNb2RlID0gdGhpcy5zZWxlY3RlZE1vZGU7XG4gICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgICAgdGhpcy5vcGVuTWF0Y2htYWtpbmcoKTtcbiAgICB9KTtcblxuICAgIC8vIDJCLiBGUklFTkRTIFJPT00gQ09ERVMgQ09OVFJPTFNcbiAgICBjb25zdCBjbG9zZUZyaWVuZHMgPSAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy52b2ljZS5zdG9wKCk7XG4gICAgICB0aGlzLm5ldC5jYW5jZWwoKTtcbiAgICAgIHRoaXMuc2hvd1NjcmVlbigndGl0bGUnKTtcbiAgICB9O1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZnItYmFjaycpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIGNsb3NlRnJpZW5kcyk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1mci1jYW5jZWwnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBjbG9zZUZyaWVuZHMpO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZnItdm9pY2UnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgaWYgKCF0aGlzLm5ldC5jb25uZWN0ZWQgfHwgdGhpcy5uZXQub3Bwb25lbnRJc0JvdCkge1xuICAgICAgICB0aGlzLnNldFRleHQoJ2ZyLXN0YXR1cycsICdDb25uZWN0IHdpdGggYSBmcmllbmQgaW4gdGhlIHJvb20gZmlyc3QgdG8gc3RhcnQgdm9pY2UgY2hhdCEnKTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgdGhpcy52b2ljZS50b2dnbGVNaWMoKTtcbiAgICB9KTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWNyZWF0ZS1yb29tJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMudm9pY2Uuc3RvcCgpO1xuICAgICAgdGhpcy5uZXQuY3JlYXRlUm9vbSh0aGlzLnNlbGVjdGVkTW9kZSA9PT0gJ3ByYWN0aWNlJyA/ICdjbGFzc2ljJyA6IHRoaXMuc2VsZWN0ZWRNb2RlLCB0aGlzLnNldHRpbmdzLnByb2ZpbGUpO1xuICAgIH0pO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tY29weS1jb2RlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIGlmICh0aGlzLm5ldC5yb29tQ29kZSAmJiBuYXZpZ2F0b3IuY2xpcGJvYXJkKSB7XG4gICAgICAgIG5hdmlnYXRvci5jbGlwYm9hcmQud3JpdGVUZXh0KHRoaXMubmV0LnJvb21Db2RlKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgICAgIHRoaXMuc2V0VGV4dCgnZnItc3RhdHVzJywgYENvcGllZCBjb2RlICR7dGhpcy5uZXQucm9vbUNvZGV9ISBTaGFyZSBpdCB3aXRoIHlvdXIgZnJpZW5kLmApO1xuICAgICAgfVxuICAgIH0pO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tam9pbi1yb29tJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMudm9pY2Uuc3RvcCgpO1xuICAgICAgY29uc3QgaW5wdXQgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZnItam9pbi1pbnB1dCcpIGFzIEhUTUxJbnB1dEVsZW1lbnQ7XG4gICAgICBpZiAoaW5wdXQpIHtcbiAgICAgICAgdGhpcy5uZXQuam9pblJvb20oaW5wdXQudmFsdWUsIHRoaXMuc2V0dGluZ3MucHJvZmlsZSk7XG4gICAgICB9XG4gICAgfSk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1mci1yZWFkeScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICBjb25zdCBuZXh0ID0gIXRoaXMubmV0LmxvY2FsUmVhZHk7XG4gICAgICB0aGlzLm5ldC5zZXRSZWFkeShuZXh0KTtcbiAgICAgIHRoaXMuc2V0VGV4dCgnZnItcDEtcmVhZHknLCBuZXh0ID8gJ1JFQURZIScgOiAnTk9UIFJFQURZJyk7XG4gICAgICBjb25zdCBidG4gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWZyLXJlYWR5Jyk7XG4gICAgICBpZiAoYnRuKSBidG4udGV4dENvbnRlbnQgPSBuZXh0ID8gJ1dBSVRJTkcuLi4nIDogJ1JFQURZISc7XG4gICAgfSk7XG5cbiAgICAvLyAzLiBHQU1FUExBWSBDT05UUk9MU1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZ2FtZS1tZW51Jyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMudm9pY2Uuc3RvcCgpO1xuICAgICAgdGhpcy5uZXQuY2FuY2VsKCk7XG4gICAgICB0aGlzLnNob3dTY3JlZW4oJ3RpdGxlJyk7XG4gICAgfSk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1nYW1lLWd1aWRlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMuc2V0dGluZ3MuYWltR3VpZGUgPSAhdGhpcy5zZXR0aW5ncy5haW1HdWlkZTtcbiAgICAgIHRoaXMudXBkYXRlVG9nZ2xlTGFiZWxzKCk7XG4gICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgIH0pO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZ2FtZS1tdXRlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgdGhpcy5zZXR0aW5ncy5zZnhNdXRlZCA9IHRoaXMuYXVkaW8udG9nZ2xlU2Z4TXV0ZSgpO1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMudXBkYXRlVG9nZ2xlTGFiZWxzKCk7XG4gICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgIH0pO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZ2FtZS1tdXNpYycpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLnNldHRpbmdzLm11c2ljRW5hYmxlZCA9IHRoaXMuYXVkaW8udG9nZ2xlTXVzaWMoKTtcbiAgICAgIGlmICh0aGlzLnNldHRpbmdzLm11c2ljRW5hYmxlZCAmJiB0aGlzLnNldHRpbmdzLm11c2ljVm9sdW1lIDw9IDApIHtcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5tdXNpY1ZvbHVtZSA9IERFRkFVTFRfU0VUVElOR1MubXVzaWNWb2x1bWU7XG4gICAgICAgIHRoaXMuYXVkaW8uc2V0TXVzaWNWb2x1bWUodGhpcy5zZXR0aW5ncy5tdXNpY1ZvbHVtZSk7XG4gICAgICB9XG4gICAgICB0aGlzLnVwZGF0ZVRvZ2dsZUxhYmVscygpO1xuICAgICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICB9KTtcblxuICAgIC8vIEdhbWVwbGF5IFZvaWNlIENoYXQgTWljIFRvZ2dsZVxuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tdm9pY2UtbWljJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMudm9pY2UudG9nZ2xlTWljKCk7XG4gICAgfSk7XG5cbiAgICAvLyBRdWljayBDaGF0IERyYXdlciAmIEJ1dHRvbnMgKHN0cmljdGx5IGh1bWFuLXRyaWdnZXJlZClcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXF1aWNrLWNoYXQnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy5jaGF0RHJhd2VyLmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicpO1xuICAgIH0pO1xuICAgIHRoaXMuY2hhdERyYXdlci5xdWVyeVNlbGVjdG9yQWxsPEhUTUxCdXR0b25FbGVtZW50PignW2RhdGEtY2hhdF0nKS5mb3JFYWNoKChidG4pID0+IHtcbiAgICAgIGJ0bi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgICAgY29uc3QgdGV4dCA9IGJ0bi5kYXRhc2V0LmNoYXQ7XG4gICAgICAgIGlmICghdGV4dCkgcmV0dXJuO1xuICAgICAgICB0aGlzLmNoYXREcmF3ZXIuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgICAgIGNvbnN0IHNlbmRlciA9XG4gICAgICAgICAgdGhpcy5tYXRjaFR5cGUgPT09ICdmcmllbmRzJyB8fCB0aGlzLm1hdGNoVHlwZSA9PT0gJ29ubGluZSdcbiAgICAgICAgICAgID8gdGhpcy5uZXQubG9jYWxQbGF5ZXJcbiAgICAgICAgICAgIDogdGhpcy5tYXRjaFR5cGUgPT09ICdhaSdcbiAgICAgICAgICAgICAgPyAxXG4gICAgICAgICAgICAgIDogdGhpcy5ydWxlcy5hY3RpdmVQbGF5ZXI7XG4gICAgICAgIHRoaXMuc2hvd0NoYXRCdWJibGUoc2VuZGVyLCB0ZXh0KTtcbiAgICAgICAgdGhpcy5uZXQuc2VuZENoYXQodGV4dCk7XG4gICAgICB9KTtcbiAgICB9KTtcblxuICAgIC8vIFByYWN0aWNlIFNjZW5hcmlvc1xuICAgIGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCcjcHJhY3RpY2UtYmFyIC5jaGlwLWJ0bicpLmZvckVhY2goKGJ0bikgPT4ge1xuICAgICAgYnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICAgIGNvbnN0IHNjID0gYnRuLmRhdGFzZXQuc2NlbmFyaW8gYXMgJ2RpcmVjdCcgfCAnZ2xhbmNpbmcnIHwgJ2JyZWFrJyB8ICdiYW5rJyB8ICdncmF6ZSc7XG4gICAgICAgIGlmIChzYykgdGhpcy5sb2FkVGVzdFNjZW5hcmlvKHNjKTtcbiAgICAgIH0pO1xuICAgIH0pO1xuXG4gICAgLy8gNC4gVklDVE9SWSAvIEdBTUUgT1ZFUiBDT05UUk9MU1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZ28taG9tZScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLnZvaWNlLnN0b3AoKTtcbiAgICAgIHRoaXMubmV0LmNhbmNlbCgpO1xuICAgICAgdGhpcy5zaG93U2NyZWVuKCd0aXRsZScpO1xuICAgIH0pO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tcmVtYXRjaCcpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICBpZiAoKHRoaXMubWF0Y2hUeXBlID09PSAnZnJpZW5kcycgfHwgdGhpcy5tYXRjaFR5cGUgPT09ICdvbmxpbmUnKSAmJiB0aGlzLm5ldC5jb25uZWN0ZWQgJiYgIXRoaXMubmV0Lm9wcG9uZW50SXNCb3QpIHtcbiAgICAgICAgY29uc3QgYnRuID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1yZW1hdGNoJyk7XG4gICAgICAgIGlmIChidG4gJiYgYnRuLnRleHRDb250ZW50Py5pbmNsdWRlcygnQUNDRVBUJykpIHtcbiAgICAgICAgICB0aGlzLm5ldC5zZW5kUmVtYXRjaEFjY2VwdCgpO1xuICAgICAgICAgIHRoaXMuc3RhcnRNYXRjaCh0aGlzLnNlbGVjdGVkTW9kZSwgdGhpcy5tYXRjaFR5cGUpO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIHRoaXMubmV0LnNlbmRSZW1hdGNoUmVxdWVzdCgpO1xuICAgICAgICAgIGlmIChidG4pIGJ0bi50ZXh0Q29udGVudCA9ICdJTlZJVEUgU0VOVC4uLic7XG4gICAgICAgIH1cbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHRoaXMuc3RhcnRNYXRjaCh0aGlzLnJ1bGVzLm1vZGUsIHRoaXMubWF0Y2hUeXBlKTtcbiAgICAgIH1cbiAgICB9KTtcbiAgfVxuXG4gIHByaXZhdGUgb3Blbk1vZGFsKGtpbmQ6ICdzZXR0aW5ncycgfCAnbW9kZXMnIHwgJ3Nob3AnIHwgJ3JhbmtpbmcnIHwgJ3Byb2ZpbGUnKTogdm9pZCB7XG4gICAgY29uc3QgdGl0bGUgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbW9kYWwtdGl0bGUnKSE7XG4gICAgY29uc3QgYm9keSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdtb2RhbC1ib2R5JykhO1xuICAgIGJvZHkuaW5uZXJIVE1MID0gJyc7XG4gICAgdGhpcy5tb2RhbENhcmQuY2xhc3NMaXN0LnRvZ2dsZSgnc2hvcC1tb2RhbCcsIGtpbmQgPT09ICdzaG9wJyk7XG5cbiAgICBpZiAoa2luZCA9PT0gJ3NldHRpbmdzJykge1xuICAgICAgdGl0bGUudGV4dENvbnRlbnQgPSAnU0VUVElOR1MnO1xuICAgICAgY29uc3QgbXVzaWNPbiA9IHRoaXMuYXVkaW8uaXNNdXNpY0VuYWJsZWQoKTtcbiAgICAgIGNvbnN0IG11c2ljUGN0ID0gTWF0aC5yb3VuZCh0aGlzLmF1ZGlvLmdldE11c2ljVm9sdW1lKCkgKiAxMDApO1xuICAgICAgY29uc3Qgc2Z4TXV0ZWQgPSB0aGlzLmF1ZGlvLmlzU2Z4TXV0ZWQoKTtcblxuICAgICAgYm9keS5pbm5lckhUTUwgPSBgXG4gICAgICAgIDxkaXYgY2xhc3M9XCJzZXR0aW5nLXJvdy1zdGFja1wiPlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJzZXR0aW5nLXJvdy10b3BcIj5cbiAgICAgICAgICAgIDxzcGFuPkxvdW5nZSBNdXNpYzwvc3Bhbj5cbiAgICAgICAgICAgIDxidXR0b24gY2xhc3M9XCJzbWFsbC1waWxsLWJ0biAke211c2ljT24gPyAnJyA6ICdvZmYnfVwiIGlkPVwibS10b2dnbGUtbXVzaWNcIj4ke211c2ljT24gPyAnT04nIDogJ09GRid9PC9idXR0b24+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cInNldHRpbmctc2xpZGVyLXJvd1wiPlxuICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJzZXR0aW5nLXNsaWRlci1sYWJlbFwiPlZvbHVtZTwvc3Bhbj5cbiAgICAgICAgICAgIDxpbnB1dFxuICAgICAgICAgICAgICB0eXBlPVwicmFuZ2VcIlxuICAgICAgICAgICAgICBjbGFzcz1cInNha3VyYS1yYW5nZVwiXG4gICAgICAgICAgICAgIGlkPVwibS1tdXNpYy12b2xcIlxuICAgICAgICAgICAgICBtaW49XCIwXCJcbiAgICAgICAgICAgICAgbWF4PVwiMTAwXCJcbiAgICAgICAgICAgICAgc3RlcD1cIjVcIlxuICAgICAgICAgICAgICB2YWx1ZT1cIiR7bXVzaWNQY3R9XCJcbiAgICAgICAgICAgICAgJHttdXNpY09uID8gJycgOiAnZGlzYWJsZWQnfVxuICAgICAgICAgICAgICBhcmlhLWxhYmVsPVwiTG91bmdlIE11c2ljIFZvbHVtZVwiXG4gICAgICAgICAgICA+XG4gICAgICAgICAgICA8c3BhbiBjbGFzcz1cInNldHRpbmctc2xpZGVyLXZhbFwiIGlkPVwibS1tdXNpYy12b2wtdmFsXCI+JHttdXNpY1BjdH0lPC9zcGFuPlxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICA8L2Rpdj5cbiAgICAgICAgPGRpdiBjbGFzcz1cInNldHRpbmctcm93XCI+XG4gICAgICAgICAgPHNwYW4+U291bmQgRWZmZWN0cyAoU0ZYKTwvc3Bhbj5cbiAgICAgICAgICA8YnV0dG9uIGNsYXNzPVwic21hbGwtcGlsbC1idG4gJHtzZnhNdXRlZCA/ICdvZmYnIDogJyd9XCIgaWQ9XCJtLXRvZ2dsZS1zZnhcIj4ke3NmeE11dGVkID8gJ01VVEVEJyA6ICdPTid9PC9idXR0b24+XG4gICAgICAgIDwvZGl2PlxuICAgICAgICA8ZGl2IGNsYXNzPVwic2V0dGluZy1yb3dcIj5cbiAgICAgICAgICA8c3Bhbj5BaW0gR3VpZGUgVHJhamVjdG9yeTwvc3Bhbj5cbiAgICAgICAgICA8YnV0dG9uIGNsYXNzPVwic21hbGwtcGlsbC1idG4gJHt0aGlzLnNldHRpbmdzLmFpbUd1aWRlID8gJycgOiAnb2ZmJ31cIiBpZD1cIm0tdG9nZ2xlLWd1aWRlXCI+JHt0aGlzLnNldHRpbmdzLmFpbUd1aWRlID8gJ09OJyA6ICdPRkYnfTwvYnV0dG9uPlxuICAgICAgICA8L2Rpdj5cbiAgICAgICAgPGRpdiBjbGFzcz1cInNldHRpbmctcm93XCI+XG4gICAgICAgICAgPHNwYW4+UnVsZSBTZXQ8L3NwYW4+XG4gICAgICAgICAgPGJ1dHRvbiBjbGFzcz1cInNtYWxsLXBpbGwtYnRuXCIgaWQ9XCJtLXRvZ2dsZS1tb2RlXCI+JHt0aGlzLnNlbGVjdGVkTW9kZS50b1VwcGVyQ2FzZSgpfTwvYnV0dG9uPlxuICAgICAgICA8L2Rpdj5cbiAgICAgIGA7XG5cbiAgICAgIGNvbnN0IG11c2ljVG9nZ2xlQnRuID0gYm9keS5xdWVyeVNlbGVjdG9yKCcjbS10b2dnbGUtbXVzaWMnKSBhcyBIVE1MQnV0dG9uRWxlbWVudCB8IG51bGw7XG4gICAgICBjb25zdCBtdXNpY1NsaWRlciA9IGJvZHkucXVlcnlTZWxlY3RvcignI20tbXVzaWMtdm9sJykgYXMgSFRNTElucHV0RWxlbWVudCB8IG51bGw7XG4gICAgICBjb25zdCBtdXNpY1ZvbFZhbCA9IGJvZHkucXVlcnlTZWxlY3RvcignI20tbXVzaWMtdm9sLXZhbCcpIGFzIEhUTUxFbGVtZW50IHwgbnVsbDtcblxuICAgICAgbXVzaWNUb2dnbGVCdG4/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICAgIGNvbnN0IGVuYWJsZWQgPSB0aGlzLmF1ZGlvLnRvZ2dsZU11c2ljKCk7XG4gICAgICAgIGlmIChlbmFibGVkICYmIHRoaXMuYXVkaW8uZ2V0TXVzaWNWb2x1bWUoKSA8PSAwKSB7XG4gICAgICAgICAgdGhpcy5hdWRpby5zZXRNdXNpY1ZvbHVtZShERUZBVUxUX1NFVFRJTkdTLm11c2ljVm9sdW1lKTtcbiAgICAgICAgfVxuICAgICAgICB0aGlzLnNldHRpbmdzLm11c2ljRW5hYmxlZCA9IGVuYWJsZWQ7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MubXVzaWNWb2x1bWUgPSB0aGlzLmF1ZGlvLmdldE11c2ljVm9sdW1lKCk7XG4gICAgICAgIGNvbnN0IHBjdCA9IE1hdGgucm91bmQodGhpcy5zZXR0aW5ncy5tdXNpY1ZvbHVtZSAqIDEwMCk7XG4gICAgICAgIG11c2ljVG9nZ2xlQnRuLnRleHRDb250ZW50ID0gZW5hYmxlZCA/ICdPTicgOiAnT0ZGJztcbiAgICAgICAgbXVzaWNUb2dnbGVCdG4uY2xhc3NMaXN0LnRvZ2dsZSgnb2ZmJywgIWVuYWJsZWQpO1xuICAgICAgICBpZiAobXVzaWNTbGlkZXIpIHtcbiAgICAgICAgICBtdXNpY1NsaWRlci5kaXNhYmxlZCA9ICFlbmFibGVkO1xuICAgICAgICAgIG11c2ljU2xpZGVyLnZhbHVlID0gU3RyaW5nKHBjdCk7XG4gICAgICAgIH1cbiAgICAgICAgaWYgKG11c2ljVm9sVmFsKSBtdXNpY1ZvbFZhbC50ZXh0Q29udGVudCA9IGAke3BjdH0lYDtcbiAgICAgICAgdGhpcy51cGRhdGVUb2dnbGVMYWJlbHMoKTtcbiAgICAgICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICAgIH0pO1xuXG4gICAgICBtdXNpY1NsaWRlcj8uYWRkRXZlbnRMaXN0ZW5lcignaW5wdXQnLCAoKSA9PiB7XG4gICAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgICAgY29uc3QgcGN0ID0gTWF0aC5tYXgoMCwgTWF0aC5taW4oMTAwLCBOdW1iZXIobXVzaWNTbGlkZXIudmFsdWUpIHx8IDApKTtcbiAgICAgICAgY29uc3Qgdm9sID0gcGN0IC8gMTAwO1xuICAgICAgICB0aGlzLmF1ZGlvLnNldE11c2ljVm9sdW1lKHZvbCk7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MubXVzaWNWb2x1bWUgPSB2b2w7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MubXVzaWNFbmFibGVkID0gdGhpcy5hdWRpby5pc011c2ljRW5hYmxlZCgpO1xuICAgICAgICBpZiAobXVzaWNWb2xWYWwpIG11c2ljVm9sVmFsLnRleHRDb250ZW50ID0gYCR7cGN0fSVgO1xuICAgICAgICBpZiAobXVzaWNUb2dnbGVCdG4pIHtcbiAgICAgICAgICBjb25zdCBvbiA9IHRoaXMuc2V0dGluZ3MubXVzaWNFbmFibGVkICYmIHBjdCA+IDA7XG4gICAgICAgICAgbXVzaWNUb2dnbGVCdG4udGV4dENvbnRlbnQgPSBvbiA/ICdPTicgOiAnT0ZGJztcbiAgICAgICAgICBtdXNpY1RvZ2dsZUJ0bi5jbGFzc0xpc3QudG9nZ2xlKCdvZmYnLCAhb24pO1xuICAgICAgICB9XG4gICAgICAgIHRoaXMudXBkYXRlVG9nZ2xlTGFiZWxzKCk7XG4gICAgICB9KTtcblxuICAgICAgbXVzaWNTbGlkZXI/LmFkZEV2ZW50TGlzdGVuZXIoJ2NoYW5nZScsICgpID0+IHtcbiAgICAgICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICAgIH0pO1xuXG4gICAgICBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNtLXRvZ2dsZS1zZngnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoZSkgPT4ge1xuICAgICAgICBjb25zdCBidG4gPSBlLmN1cnJlbnRUYXJnZXQgYXMgSFRNTEVsZW1lbnQ7XG4gICAgICAgIGNvbnN0IG11dGVkID0gdGhpcy5hdWRpby50b2dnbGVTZnhNdXRlKCk7XG4gICAgICAgIHRoaXMuc2V0dGluZ3Muc2Z4TXV0ZWQgPSBtdXRlZDtcbiAgICAgICAgYnRuLnRleHRDb250ZW50ID0gbXV0ZWQgPyAnTVVURUQnIDogJ09OJztcbiAgICAgICAgYnRuLmNsYXNzTGlzdC50b2dnbGUoJ29mZicsIG11dGVkKTtcbiAgICAgICAgaWYgKCFtdXRlZCkgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgICAgdGhpcy51cGRhdGVUb2dnbGVMYWJlbHMoKTtcbiAgICAgICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICAgIH0pO1xuXG4gICAgICBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNtLXRvZ2dsZS1ndWlkZScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIChlKSA9PiB7XG4gICAgICAgIGNvbnN0IGJ0biA9IGUuY3VycmVudFRhcmdldCBhcyBIVE1MRWxlbWVudDtcbiAgICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5haW1HdWlkZSA9ICF0aGlzLnNldHRpbmdzLmFpbUd1aWRlO1xuICAgICAgICBidG4udGV4dENvbnRlbnQgPSB0aGlzLnNldHRpbmdzLmFpbUd1aWRlID8gJ09OJyA6ICdPRkYnO1xuICAgICAgICBidG4uY2xhc3NMaXN0LnRvZ2dsZSgnb2ZmJywgIXRoaXMuc2V0dGluZ3MuYWltR3VpZGUpO1xuICAgICAgICB0aGlzLnVwZGF0ZVRvZ2dsZUxhYmVscygpO1xuICAgICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgICAgfSk7XG5cbiAgICAgIGJvZHkucXVlcnlTZWxlY3RvcignI20tdG9nZ2xlLW1vZGUnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoZSkgPT4ge1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgICB0aGlzLnNlbGVjdGVkTW9kZSA9IHRoaXMuc2VsZWN0ZWRNb2RlID09PSAnY2xhc3NpYycgPyAnZnJlZXN0eWxlJyA6ICdjbGFzc2ljJztcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5sYXN0TW9kZSA9IHRoaXMuc2VsZWN0ZWRNb2RlO1xuICAgICAgICAoZS5jdXJyZW50VGFyZ2V0IGFzIEhUTUxFbGVtZW50KS50ZXh0Q29udGVudCA9IHRoaXMuc2VsZWN0ZWRNb2RlLnRvVXBwZXJDYXNlKCk7XG4gICAgICAgIHRoaXMucGVyc2lzdFNldHRpbmdzKCk7XG4gICAgICB9KTtcbiAgICB9IGVsc2UgaWYgKGtpbmQgPT09ICdtb2RlcycpIHtcbiAgICAgIHRpdGxlLnRleHRDb250ZW50ID0gJ0dBTUUgTU9ERVMnO1xuICAgICAgYm9keS5pbm5lckhUTUwgPSBgXG4gICAgICAgIDxidXR0b24gY2xhc3M9XCJtZW51LXBpbGwtYnRuIHRvbmUtZ29sZFwiIGlkPVwibS1tb2RlLWNsYXNzaWNcIj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwicGlsbC1pY29uLWJveFwiPlx1MjZBQTwvZGl2PlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJwaWxsLWNvcHlcIj48c3Ryb25nPkNMQVNTSUMgUlVMRVM8L3N0cm9uZz48c3Bhbj5XaGl0ZSB2cyBDb2NvYSArIENvdmVyIFF1ZWVuPC9zcGFuPjwvZGl2PlxuICAgICAgICA8L2J1dHRvbj5cbiAgICAgICAgPGJ1dHRvbiBjbGFzcz1cIm1lbnUtcGlsbC1idG4gdG9uZS1waW5rXCIgaWQ9XCJtLW1vZGUtZnJlZVwiPlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJwaWxsLWljb24tYm94XCI+XHUyQjUwPC9kaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cInBpbGwtY29weVwiPjxzdHJvbmc+RlJFRVNUWUxFIDEyMDwvc3Ryb25nPjxzcGFuPkFueSBjb2luIGZvciBwb2ludHMsIGZpcnN0IHRvIDEyMCE8L3NwYW4+PC9kaXY+XG4gICAgICAgIDwvYnV0dG9uPlxuICAgICAgICA8YnV0dG9uIGNsYXNzPVwibWVudS1waWxsLWJ0biB0b25lLWxhdmVuZGVyXCIgaWQ9XCJtLW1vZGUtcHJhY1wiPlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJwaWxsLWljb24tYm94XCI+XHVEODNFXHVEREVBPC9kaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cInBpbGwtY29weVwiPjxzdHJvbmc+U09MTyBQUkFDVElDRTwvc3Ryb25nPjxzcGFuPkZyZWUgYm9hcmQgKyBQaHlzaWNzIHRlc3Qgc2hvdHM8L3NwYW4+PC9kaXY+XG4gICAgICAgIDwvYnV0dG9uPlxuICAgICAgYDtcbiAgICAgIGJvZHkucXVlcnlTZWxlY3RvcignI20tbW9kZS1jbGFzc2ljJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgICB0aGlzLnNlbGVjdGVkTW9kZSA9ICdjbGFzc2ljJztcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5sYXN0TW9kZSA9ICdjbGFzc2ljJztcbiAgICAgICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICAgICAgdGhpcy5pbmZvTW9kYWwuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgICB9KTtcbiAgICAgIGJvZHkucXVlcnlTZWxlY3RvcignI20tbW9kZS1mcmVlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgICB0aGlzLnNlbGVjdGVkTW9kZSA9ICdmcmVlc3R5bGUnO1xuICAgICAgICB0aGlzLnNldHRpbmdzLmxhc3RNb2RlID0gJ2ZyZWVzdHlsZSc7XG4gICAgICAgIHRoaXMucGVyc2lzdFNldHRpbmdzKCk7XG4gICAgICAgIHRoaXMuaW5mb01vZGFsLmNsYXNzTGlzdC5hZGQoJ2hpZGRlbicpO1xuICAgICAgfSk7XG4gICAgICBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNtLW1vZGUtcHJhYycpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgICAgdGhpcy5pbmZvTW9kYWwuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgICAgIHRoaXMuc3RhcnRNYXRjaCgncHJhY3RpY2UnLCAncHJhY3RpY2UnKTtcbiAgICAgIH0pO1xuICAgIH0gZWxzZSBpZiAoa2luZCA9PT0gJ3Nob3AnKSB7XG4gICAgICB0aXRsZS50ZXh0Q29udGVudCA9ICdTSE9QICYgSU5WRU5UT1JZJztcbiAgICAgIHRoaXMuc2hvcFByZXZpZXdTdHJpa2VyID0gdGhpcy5zZXR0aW5ncy5wcm9maWxlLnN0cmlrZXJTa2luO1xuICAgICAgdGhpcy5zaG9wUHJldmlld0NvaW5TZXQgPSB0aGlzLnNldHRpbmdzLnByb2ZpbGUuY29pblNldDtcbiAgICAgIHRoaXMuc2hvcEZlZWRiYWNrID0geyB0ZXh0OiAnJywgdG9uZTogJycgfTtcbiAgICAgIHRoaXMucmVuZGVyU2hvcE1vZGFsQm9keShib2R5KTtcbiAgICB9IGVsc2UgaWYgKGtpbmQgPT09ICdyYW5raW5nJykge1xuICAgICAgdGl0bGUudGV4dENvbnRlbnQgPSAnUkFOS0lORyc7XG4gICAgICBjb25zdCBwID0gdGhpcy5zZXR0aW5ncy5wcm9maWxlO1xuICAgICAgYm9keS5pbm5lckhUTUwgPSBgXG4gICAgICAgIDxkaXYgY2xhc3M9XCJzZXR0aW5nLXJvd1wiPjxzcGFuPkN1cnJlbnQgTGVhZ3VlPC9zcGFuPjxzdHJvbmc+JHtnZXRMZWFndWVOYW1lKHAudHJvcGhpZXMpfTwvc3Ryb25nPjwvZGl2PlxuICAgICAgICA8ZGl2IGNsYXNzPVwic2V0dGluZy1yb3dcIj48c3Bhbj5SYW5rIFRyb3BoaWVzPC9zcGFuPjxzdHJvbmc+XHVEODNDXHVERkM2ICR7Zm9ybWF0TnVtKHAudHJvcGhpZXMpfTwvc3Ryb25nPjwvZGl2PlxuICAgICAgICA8ZGl2IGNsYXNzPVwic2V0dGluZy1yb3dcIj48c3Bhbj5NYXRjaGVzIFdvbjwvc3Bhbj48c3Ryb25nPiR7dGhpcy5zZXR0aW5ncy5wMVdpbnN9PC9zdHJvbmc+PC9kaXY+XG4gICAgICAgIDxkaXYgY2xhc3M9XCJzZXR0aW5nLXJvd1wiPjxzcGFuPkJlc3QgRnJlZXN0eWxlPC9zcGFuPjxzdHJvbmc+JHt0aGlzLnNldHRpbmdzLmJlc3RGcmVlc3R5bGV9IHB0czwvc3Ryb25nPjwvZGl2PlxuICAgICAgYDtcbiAgICB9IGVsc2UgaWYgKGtpbmQgPT09ICdwcm9maWxlJykge1xuICAgICAgdGl0bGUudGV4dENvbnRlbnQgPSAnUExBWUVSIFBST0ZJTEUnO1xuICAgICAgY29uc3QgcCA9IHRoaXMuc2V0dGluZ3MucHJvZmlsZTtcbiAgICAgIGJvZHkuaW5uZXJIVE1MID0gYFxuICAgICAgICA8ZGl2IGNsYXNzPVwic2V0dGluZy1yb3dcIj5cbiAgICAgICAgICA8c3Bhbj5EaXNwbGF5IE5hbWU8L3NwYW4+XG4gICAgICAgICAgPGlucHV0IGlkPVwibS1uYW1lLWlucHV0XCIgY2xhc3M9XCJyb29tLWlucHV0XCIgc3R5bGU9XCJtYXgtd2lkdGg6MTcwcHg7IGZvbnQtc2l6ZToxNHB4OyBsZXR0ZXItc3BhY2luZzowLjVweDtcIiBtYXhsZW5ndGg9XCIxMlwiIHZhbHVlPVwiJHtwLm5hbWV9XCI+XG4gICAgICAgIDwvZGl2PlxuICAgICAgICA8ZGl2IGNsYXNzPVwic2V0dGluZy1yb3dcIj5cbiAgICAgICAgICA8c3Bhbj5BdmF0YXI8L3NwYW4+XG4gICAgICAgICAgPGRpdiBzdHlsZT1cImRpc3BsYXk6ZmxleDsgZ2FwOjhweDtcIj5cbiAgICAgICAgICAgIDxidXR0b24gY2xhc3M9XCJzbWFsbC1waWxsLWJ0blwiIGlkPVwibS1hdi1ib3lcIj5Cb3k8L2J1dHRvbj5cbiAgICAgICAgICAgIDxidXR0b24gY2xhc3M9XCJzbWFsbC1waWxsLWJ0blwiIGlkPVwibS1hdi1naXJsXCI+R2lybDwvYnV0dG9uPlxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICA8L2Rpdj5cbiAgICAgICAgPGJ1dHRvbiBjbGFzcz1cImNvcmFsLWN0YS1idG5cIiBpZD1cIm0tc2F2ZS1wcm9maWxlXCIgc3R5bGU9XCJ3aWR0aDoxMDAlO1wiPlNBVkU8L2J1dHRvbj5cbiAgICAgIGA7XG4gICAgICBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNtLWF2LWJveScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5wcm9maWxlLmF2YXRhciA9ICdhc3NldHMvYXZhdGFyX2JveS5wbmcnO1xuICAgICAgICB0aGlzLnVwZGF0ZVByb2ZpbGVVSSgpO1xuICAgICAgfSk7XG4gICAgICBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNtLWF2LWdpcmwnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5hdmF0YXIgPSAnYXNzZXRzL2F2YXRhcl9naXJsLnBuZyc7XG4gICAgICAgIHRoaXMudXBkYXRlUHJvZmlsZVVJKCk7XG4gICAgICB9KTtcbiAgICAgIGJvZHkucXVlcnlTZWxlY3RvcignI20tc2F2ZS1wcm9maWxlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgICBjb25zdCBpbnAgPSBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNtLW5hbWUtaW5wdXQnKSBhcyBIVE1MSW5wdXRFbGVtZW50O1xuICAgICAgICBpZiAoaW5wICYmIGlucC52YWx1ZS50cmltKCkpIHtcbiAgICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUubmFtZSA9IGlucC52YWx1ZS50cmltKCkudG9VcHBlckNhc2UoKS5zbGljZSgwLCAxMik7XG4gICAgICAgIH1cbiAgICAgICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICAgICAgdGhpcy51cGRhdGVQcm9maWxlVUkoKTtcbiAgICAgICAgdGhpcy5pbmZvTW9kYWwuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgICB9KTtcbiAgICB9XG5cbiAgICB0aGlzLmluZm9Nb2RhbC5jbGFzc0xpc3QucmVtb3ZlKCdoaWRkZW4nKTtcbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyU2hvcE1vZGFsQm9keShib2R5OiBIVE1MRWxlbWVudCk6IHZvaWQge1xuICAgIGNvbnN0IHAgPSB0aGlzLnNldHRpbmdzLnByb2ZpbGU7XG4gICAgY29uc3QgaXNTdHJpa2VycyA9IHRoaXMuc2hvcFRhYiA9PT0gJ3N0cmlrZXJzJztcbiAgICBjb25zdCBzdHJpa2VyRGVmID0gZ2V0U3RyaWtlckRlZih0aGlzLnNob3BQcmV2aWV3U3RyaWtlcik7XG4gICAgY29uc3QgY29pbkRlZiA9IGdldENvaW5TZXREZWYodGhpcy5zaG9wUHJldmlld0NvaW5TZXQpO1xuXG4gICAgY29uc3Qgb3duZWQgPSBpc1N0cmlrZXJzXG4gICAgICA/IHAudW5sb2NrZWRTdHJpa2Vycy5pbmNsdWRlcyhzdHJpa2VyRGVmLmlkKVxuICAgICAgOiBwLnVubG9ja2VkQ29pblNldHMuaW5jbHVkZXMoY29pbkRlZi5pZCk7XG4gICAgY29uc3QgZXF1aXBwZWQgPSBpc1N0cmlrZXJzXG4gICAgICA/IHAuc3RyaWtlclNraW4gPT09IHN0cmlrZXJEZWYuaWRcbiAgICAgIDogcC5jb2luU2V0ID09PSBjb2luRGVmLmlkO1xuICAgIGNvbnN0IGFjdGl2ZUl0ZW0gPSBpc1N0cmlrZXJzID8gc3RyaWtlckRlZiA6IGNvaW5EZWY7XG5cbiAgICBjb25zdCByZW5kZXJQaXBzID0gKHZhbDogbnVtYmVyKSA9PlxuICAgICAgQXJyYXkuZnJvbSh7IGxlbmd0aDogNSB9LCAoXywgaSkgPT4gYDxzcGFuIGNsYXNzPVwic3RhdC1waXAgJHtpIDwgdmFsID8gJ2ZpbGxlZCcgOiAnJ31cIj48L3NwYW4+YCkuam9pbignJyk7XG5cbiAgICBjb25zdCBhY3Rpb25MYWJlbCA9IGVxdWlwcGVkXG4gICAgICA/ICdcdTI3MTMgRVFVSVBQRUQnXG4gICAgICA6IG93bmVkXG4gICAgICAgID8gJ0VRVUlQJ1xuICAgICAgICA6IGBCVVkgJHthY3RpdmVJdGVtLmN1cnJlbmN5ID09PSAnZ2VtcycgPyAnXHUyNjY2JyA6ICdcdTI2MDUnfSAke2Zvcm1hdE51bShhY3RpdmVJdGVtLnByaWNlKX1gO1xuXG4gICAgYm9keS5pbm5lckhUTUwgPSBgXG4gICAgICA8ZGl2IGNsYXNzPVwic2hvcC1oZWFkZXItd2FsbGV0XCI+XG4gICAgICAgIDxzcGFuIGNsYXNzPVwiY3VycmVuY3ktcGlsbFwiPjxzcGFuIGNsYXNzPVwiY29pbi1pY29uXCI+XHUyNjA1PC9zcGFuPjxzcGFuPiR7Zm9ybWF0TnVtKHAuY29pbnMpfTwvc3Bhbj48L3NwYW4+XG4gICAgICAgIDxzcGFuIGNsYXNzPVwiY3VycmVuY3ktcGlsbFwiPjxzcGFuIGNsYXNzPVwiZ2VtLWljb25cIj5cdTI2NjY8L3NwYW4+PHNwYW4+JHtmb3JtYXROdW0ocC5nZW1zKX08L3NwYW4+PC9zcGFuPlxuICAgICAgPC9kaXY+XG5cbiAgICAgIDxkaXYgY2xhc3M9XCJzaG9wLXRhYnNcIj5cbiAgICAgICAgPGJ1dHRvbiBjbGFzcz1cInNob3AtdGFiLWJ0biAke2lzU3RyaWtlcnMgPyAnYWN0aXZlJyA6ICcnfVwiIGlkPVwic2hvcC10YWItc3RyaWtlcnNcIj5cdTI2QTEgU1RSSUtFUlMgKCR7U1RSSUtFUl9DQVRBTE9HLmxlbmd0aH0pPC9idXR0b24+XG4gICAgICAgIDxidXR0b24gY2xhc3M9XCJzaG9wLXRhYi1idG4gJHshaXNTdHJpa2VycyA/ICdhY3RpdmUnIDogJyd9XCIgaWQ9XCJzaG9wLXRhYi1jb2luc1wiPlx1RDgzRVx1REU5OSBDT0lOIFNFVFMgKCR7Q09JTl9TRVRfQ0FUQUxPRy5sZW5ndGh9KTwvYnV0dG9uPlxuICAgICAgPC9kaXY+XG5cbiAgICAgIDxkaXYgY2xhc3M9XCJzaG9wLXByZXZpZXctY2FyZFwiPlxuICAgICAgICA8ZGl2IGNsYXNzPVwic2hvcC1wcmV2aWV3LXRvcFwiPlxuICAgICAgICAgIDxjYW52YXMgaWQ9XCJzaG9wLXByZXZpZXctY2FudmFzXCI+PC9jYW52YXM+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cInNob3AtcHJldmlldy1pbmZvXCI+XG4gICAgICAgICAgICA8ZGl2IGNsYXNzPVwic2hvcC1wcmV2aWV3LXRpdGxlLXJvd1wiPlxuICAgICAgICAgICAgICA8c3BhbiBjbGFzcz1cInNob3AtcHJldmlldy1uYW1lXCI+JHthY3RpdmVJdGVtLm5hbWV9PC9zcGFuPlxuICAgICAgICAgICAgICA8c3BhbiBjbGFzcz1cInJhcml0eS1waWxsIHJhcml0eS0ke2FjdGl2ZUl0ZW0ucmFyaXR5fVwiPiR7YWN0aXZlSXRlbS5yYXJpdHl9PC9zcGFuPlxuICAgICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgICA8c3BhbiBjbGFzcz1cInNob3AtcHJldmlldy10aGVtZVwiPiR7YWN0aXZlSXRlbS50aGVtZX08L3NwYW4+XG4gICAgICAgICAgICAke1xuICAgICAgICAgICAgICBpc1N0cmlrZXJzXG4gICAgICAgICAgICAgICAgPyBgPHNwYW4gY2xhc3M9XCJzaG9wLXBlcmstYmFkZ2VcIj5cdTI3MjggJHtzdHJpa2VyRGVmLnBlcmtMYWJlbH08L3NwYW4+YFxuICAgICAgICAgICAgICAgIDogYDxzcGFuIGNsYXNzPVwic2hvcC1wZXJrLWJhZGdlXCI+XHVEODNDXHVERkE4IEZ1bGwgQm9hcmQgU2V0OiBMaWdodCBcdTIwMjIgRGFyayBcdTIwMjIgUXVlZW48L3NwYW4+YFxuICAgICAgICAgICAgfVxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICA8L2Rpdj5cblxuICAgICAgICAke1xuICAgICAgICAgIGlzU3RyaWtlcnNcbiAgICAgICAgICAgID8gYDxkaXYgY2xhc3M9XCJzaG9wLXN0YXRzLXJvd1wiPlxuICAgICAgICAgICAgICAgIDxkaXYgY2xhc3M9XCJzaG9wLXN0YXQtaXRlbVwiPjxzcGFuPlBPV0VSPC9zcGFuPjxkaXYgY2xhc3M9XCJzdGF0LXBpcHNcIj4ke3JlbmRlclBpcHMoc3RyaWtlckRlZi5zdGF0cy5wb3dlcil9PC9kaXY+PC9kaXY+XG4gICAgICAgICAgICAgICAgPGRpdiBjbGFzcz1cInNob3Atc3RhdC1pdGVtXCI+PHNwYW4+QUlNPC9zcGFuPjxkaXYgY2xhc3M9XCJzdGF0LXBpcHNcIj4ke3JlbmRlclBpcHMoc3RyaWtlckRlZi5zdGF0cy5haW0pfTwvZGl2PjwvZGl2PlxuICAgICAgICAgICAgICAgIDxkaXYgY2xhc3M9XCJzaG9wLXN0YXQtaXRlbVwiPjxzcGFuPlNQSU48L3NwYW4+PGRpdiBjbGFzcz1cInN0YXQtcGlwc1wiPiR7cmVuZGVyUGlwcyhzdHJpa2VyRGVmLnN0YXRzLnNwaW4pfTwvZGl2PjwvZGl2PlxuICAgICAgICAgICAgICA8L2Rpdj5gXG4gICAgICAgICAgICA6ICcnXG4gICAgICAgIH1cblxuICAgICAgICA8ZGl2IGNsYXNzPVwic2hvcC1wcmV2aWV3LWFjdGlvbnNcIj5cbiAgICAgICAgICA8c3BhbiBjbGFzcz1cInNob3Atc3RhdHVzLW1zZyAke3RoaXMuc2hvcEZlZWRiYWNrLnRvbmV9XCI+JHtcbiAgICAgICAgICAgIHRoaXMuc2hvcEZlZWRiYWNrLnRleHQgfHxcbiAgICAgICAgICAgIChlcXVpcHBlZFxuICAgICAgICAgICAgICA/ICdBY3RpdmUgb24geW91ciBjYXJyb20gYm9hcmQhJ1xuICAgICAgICAgICAgICA6IG93bmVkXG4gICAgICAgICAgICAgICAgPyAnVW5sb2NrZWQgaW4geW91ciBjb2xsZWN0aW9uLidcbiAgICAgICAgICAgICAgICA6ICdFYXJuIENvaW5zICYgR2VtcyBieSBwbGF5aW5nIG1hdGNoZXMhJylcbiAgICAgICAgICB9PC9zcGFuPlxuICAgICAgICAgIDxidXR0b24gY2xhc3M9XCJzbWFsbC1waWxsLWJ0blwiIGlkPVwic2hvcC1wcmltYXJ5LWFjdGlvblwiICR7ZXF1aXBwZWQgPyAnZGlzYWJsZWQgc3R5bGU9XCJvcGFjaXR5OjAuNzU7IGN1cnNvcjpkZWZhdWx0O1wiJyA6ICcnfT4ke2FjdGlvbkxhYmVsfTwvYnV0dG9uPlxuICAgICAgICA8L2Rpdj5cbiAgICAgIDwvZGl2PlxuXG4gICAgICA8ZGl2IGNsYXNzPVwic2hvcC1pdGVtcy1ncmlkXCIgaWQ9XCJzaG9wLWl0ZW1zLWdyaWRcIj48L2Rpdj5cbiAgICBgO1xuXG4gICAgLy8gRHJhdyBsaXZlIGhpZ2gtRFBJIHByZXZpZXcgY2FudmFzXG4gICAgY29uc3QgcHJldkNhbnZhcyA9IGJvZHkucXVlcnlTZWxlY3RvcignI3Nob3AtcHJldmlldy1jYW52YXMnKSBhcyBIVE1MQ2FudmFzRWxlbWVudCB8IG51bGw7XG4gICAgaWYgKHByZXZDYW52YXMpIHtcbiAgICAgIHJlcXVlc3RBbmltYXRpb25GcmFtZSgoKSA9PiB7XG4gICAgICAgIHRoaXMucHJldmlld1JlbmRlcmVyLnJlbmRlckNvc21ldGljUHJldmlldyhcbiAgICAgICAgICBwcmV2Q2FudmFzLFxuICAgICAgICAgIHRoaXMuc2hvcFByZXZpZXdTdHJpa2VyLFxuICAgICAgICAgIHRoaXMuc2hvcFByZXZpZXdDb2luU2V0LFxuICAgICAgICAgIGlzU3RyaWtlcnMgPyAnc3RyaWtlcicgOiAnY29pbnMnXG4gICAgICAgICk7XG4gICAgICB9KTtcbiAgICB9XG5cbiAgICAvLyBUYWJzXG4gICAgYm9keS5xdWVyeVNlbGVjdG9yKCcjc2hvcC10YWItc3RyaWtlcnMnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy5zaG9wVGFiID0gJ3N0cmlrZXJzJztcbiAgICAgIHRoaXMuc2hvcEZlZWRiYWNrID0geyB0ZXh0OiAnJywgdG9uZTogJycgfTtcbiAgICAgIHRoaXMucmVuZGVyU2hvcE1vZGFsQm9keShib2R5KTtcbiAgICB9KTtcbiAgICBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNzaG9wLXRhYi1jb2lucycpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLnNob3BUYWIgPSAnY29pbnMnO1xuICAgICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6ICcnLCB0b25lOiAnJyB9O1xuICAgICAgdGhpcy5yZW5kZXJTaG9wTW9kYWxCb2R5KGJvZHkpO1xuICAgIH0pO1xuXG4gICAgLy8gUHJpbWFyeSBCdXkgLyBFcXVpcCBidXR0b25cbiAgICBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNzaG9wLXByaW1hcnktYWN0aW9uJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgaWYgKGlzU3RyaWtlcnMpIHtcbiAgICAgICAgdGhpcy5oYW5kbGVTdHJpa2VyQWN0aW9uKHN0cmlrZXJEZWYuaWQsIGJvZHkpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy5oYW5kbGVDb2luU2V0QWN0aW9uKGNvaW5EZWYuaWQsIGJvZHkpO1xuICAgICAgfVxuICAgIH0pO1xuXG4gICAgLy8gUG9wdWxhdGUgaXRlbSBncmlkXG4gICAgY29uc3QgZ3JpZCA9IGJvZHkucXVlcnlTZWxlY3RvcignI3Nob3AtaXRlbXMtZ3JpZCcpITtcbiAgICBpZiAoaXNTdHJpa2Vycykge1xuICAgICAgZm9yIChjb25zdCBzIG9mIFNUUklLRVJfQ0FUQUxPRykge1xuICAgICAgICBjb25zdCBpc093bmVkID0gcC51bmxvY2tlZFN0cmlrZXJzLmluY2x1ZGVzKHMuaWQpO1xuICAgICAgICBjb25zdCBpc0VxID0gcC5zdHJpa2VyU2tpbiA9PT0gcy5pZDtcbiAgICAgICAgY29uc3QgaXNQcmV2ID0gdGhpcy5zaG9wUHJldmlld1N0cmlrZXIgPT09IHMuaWQ7XG4gICAgICAgIGNvbnN0IGNhcmQgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTtcbiAgICAgICAgY2FyZC5jbGFzc05hbWUgPSBgc2hvcC1jYXJkICR7aXNQcmV2ID8gJ3ByZXZpZXdpbmcnIDogJyd9ICR7aXNFcSA/ICdlcXVpcHBlZCcgOiAnJ31gO1xuICAgICAgICBjb25zdCB0YWdDbGFzcyA9IGlzRXEgPyAnZXF1aXBwZWQnIDogaXNPd25lZCA/ICdvd25lZCcgOiBzLmN1cnJlbmN5ID09PSAnZ2VtcycgPyAnZ2VtcycgOiAnJztcbiAgICAgICAgY29uc3QgdGFnVGV4dCA9IGlzRXFcbiAgICAgICAgICA/ICdFUVVJUFBFRCdcbiAgICAgICAgICA6IGlzT3duZWRcbiAgICAgICAgICAgID8gJ09XTkVEJ1xuICAgICAgICAgICAgOiBgJHtzLmN1cnJlbmN5ID09PSAnZ2VtcycgPyAnXHUyNjY2JyA6ICdcdTI2MDUnfSAke2Zvcm1hdE51bShzLnByaWNlKX1gO1xuICAgICAgICBjYXJkLmlubmVySFRNTCA9IGBcbiAgICAgICAgICA8ZGl2IGNsYXNzPVwic2hvcC1zd2F0Y2gtcm93XCI+XG4gICAgICAgICAgICA8c3BhbiBjbGFzcz1cInNob3AtbWluaS1jaXJjbGUgbGdcIiBzdHlsZT1cImJhY2tncm91bmQ6cmFkaWFsLWdyYWRpZW50KGNpcmNsZSBhdCAzNSUgMzUlLCAke3MucGFsZXR0ZS5jMH0sICR7cy5wYWxldHRlLmMxfSA2MiUsICR7cy5wYWxldHRlLmMyfSk7IGJvcmRlci1jb2xvcjoke3MucGFsZXR0ZS5yaW19O1wiPjwvc3Bhbj5cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICA8c3BhbiBjbGFzcz1cInNob3AtY2FyZC1uYW1lXCI+JHtzLm5hbWV9PC9zcGFuPlxuICAgICAgICAgIDxzcGFuIGNsYXNzPVwic2hvcC1wcmljZS10YWcgJHt0YWdDbGFzc31cIj4ke3RhZ1RleHR9PC9zcGFuPlxuICAgICAgICBgO1xuICAgICAgICBjYXJkLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICAgICAgdGhpcy5zaG9wUHJldmlld1N0cmlrZXIgPSBzLmlkO1xuICAgICAgICAgIHRoaXMuc2hvcEZlZWRiYWNrID0geyB0ZXh0OiAnJywgdG9uZTogJycgfTtcbiAgICAgICAgICB0aGlzLnJlbmRlclNob3BNb2RhbEJvZHkoYm9keSk7XG4gICAgICAgIH0pO1xuICAgICAgICBncmlkLmFwcGVuZENoaWxkKGNhcmQpO1xuICAgICAgfVxuICAgIH0gZWxzZSB7XG4gICAgICBmb3IgKGNvbnN0IGMgb2YgQ09JTl9TRVRfQ0FUQUxPRykge1xuICAgICAgICBjb25zdCBpc093bmVkID0gcC51bmxvY2tlZENvaW5TZXRzLmluY2x1ZGVzKGMuaWQpO1xuICAgICAgICBjb25zdCBpc0VxID0gcC5jb2luU2V0ID09PSBjLmlkO1xuICAgICAgICBjb25zdCBpc1ByZXYgPSB0aGlzLnNob3BQcmV2aWV3Q29pblNldCA9PT0gYy5pZDtcbiAgICAgICAgY29uc3QgY2FyZCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO1xuICAgICAgICBjYXJkLmNsYXNzTmFtZSA9IGBzaG9wLWNhcmQgJHtpc1ByZXYgPyAncHJldmlld2luZycgOiAnJ30gJHtpc0VxID8gJ2VxdWlwcGVkJyA6ICcnfWA7XG4gICAgICAgIGNvbnN0IHRhZ0NsYXNzID0gaXNFcSA/ICdlcXVpcHBlZCcgOiBpc093bmVkID8gJ293bmVkJyA6IGMuY3VycmVuY3kgPT09ICdnZW1zJyA/ICdnZW1zJyA6ICcnO1xuICAgICAgICBjb25zdCB0YWdUZXh0ID0gaXNFcVxuICAgICAgICAgID8gJ0VRVUlQUEVEJ1xuICAgICAgICAgIDogaXNPd25lZFxuICAgICAgICAgICAgPyAnT1dORUQnXG4gICAgICAgICAgICA6IGAke2MuY3VycmVuY3kgPT09ICdnZW1zJyA/ICdcdTI2NjYnIDogJ1x1MjYwNSd9ICR7Zm9ybWF0TnVtKGMucHJpY2UpfWA7XG4gICAgICAgIGNhcmQuaW5uZXJIVE1MID0gYFxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJzaG9wLXN3YXRjaC1yb3dcIj5cbiAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwic2hvcC1taW5pLWNpcmNsZVwiIHN0eWxlPVwiYmFja2dyb3VuZDpyYWRpYWwtZ3JhZGllbnQoY2lyY2xlIGF0IDM1JSAzNSUsICR7Yy5saWdodC5jMH0sICR7Yy5saWdodC5jMX0gNjglLCAke2MubGlnaHQuYzJ9KTsgYm9yZGVyLWNvbG9yOiR7Yy5saWdodC5yaW19O1wiPjwvc3Bhbj5cbiAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwic2hvcC1taW5pLWNpcmNsZVwiIHN0eWxlPVwiYmFja2dyb3VuZDpyYWRpYWwtZ3JhZGllbnQoY2lyY2xlIGF0IDM1JSAzNSUsICR7Yy5xdWVlbi5jMH0sICR7Yy5xdWVlbi5jMX0gNjglLCAke2MucXVlZW4uYzJ9KTsgYm9yZGVyLWNvbG9yOiR7Yy5xdWVlbi5yaW19O1wiPjwvc3Bhbj5cbiAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwic2hvcC1taW5pLWNpcmNsZVwiIHN0eWxlPVwiYmFja2dyb3VuZDpyYWRpYWwtZ3JhZGllbnQoY2lyY2xlIGF0IDM1JSAzNSUsICR7Yy5kYXJrLmMwfSwgJHtjLmRhcmsuYzF9IDY4JSwgJHtjLmRhcmsuYzJ9KTsgYm9yZGVyLWNvbG9yOiR7Yy5kYXJrLnJpbX07XCI+PC9zcGFuPlxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICAgIDxzcGFuIGNsYXNzPVwic2hvcC1jYXJkLW5hbWVcIj4ke2MubmFtZX08L3NwYW4+XG4gICAgICAgICAgPHNwYW4gY2xhc3M9XCJzaG9wLXByaWNlLXRhZyAke3RhZ0NsYXNzfVwiPiR7dGFnVGV4dH08L3NwYW4+XG4gICAgICAgIGA7XG4gICAgICAgIGNhcmQuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgICAgICB0aGlzLnNob3BQcmV2aWV3Q29pblNldCA9IGMuaWQ7XG4gICAgICAgICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6ICcnLCB0b25lOiAnJyB9O1xuICAgICAgICAgIHRoaXMucmVuZGVyU2hvcE1vZGFsQm9keShib2R5KTtcbiAgICAgICAgfSk7XG4gICAgICAgIGdyaWQuYXBwZW5kQ2hpbGQoY2FyZCk7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBoYW5kbGVTdHJpa2VyQWN0aW9uKGlkOiBTdHJpa2VyU2tpbiwgYm9keTogSFRNTEVsZW1lbnQpOiB2b2lkIHtcbiAgICBjb25zdCBwID0gdGhpcy5zZXR0aW5ncy5wcm9maWxlO1xuICAgIGNvbnN0IGRlZiA9IGdldFN0cmlrZXJEZWYoaWQpO1xuICAgIGlmIChwLnVubG9ja2VkU3RyaWtlcnMuaW5jbHVkZXMoaWQpKSB7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgcC5zdHJpa2VyU2tpbiA9IGlkO1xuICAgICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6IGAke2RlZi5uYW1lfSBlcXVpcHBlZCFgLCB0b25lOiAnb2snIH07XG4gICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgICAgdGhpcy51cGRhdGVQcm9maWxlVUkoKTtcbiAgICAgIHRoaXMucmVuZGVyU2hvcE1vZGFsQm9keShib2R5KTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBpZiAoZGVmLmN1cnJlbmN5ID09PSAnZ2VtcycpIHtcbiAgICAgIGlmIChwLmdlbXMgPCBkZWYucHJpY2UpIHtcbiAgICAgICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6IGBOZWVkICR7Zm9ybWF0TnVtKGRlZi5wcmljZSAtIHAuZ2Vtcyl9IG1vcmUgXHUyNjY2IEdlbXMhYCwgdG9uZTogJ2VycicgfTtcbiAgICAgICAgdGhpcy5yZW5kZXJTaG9wTW9kYWxCb2R5KGJvZHkpO1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG4gICAgICBwLmdlbXMgLT0gZGVmLnByaWNlO1xuICAgIH0gZWxzZSB7XG4gICAgICBpZiAocC5jb2lucyA8IGRlZi5wcmljZSkge1xuICAgICAgICB0aGlzLnNob3BGZWVkYmFjayA9IHsgdGV4dDogYE5lZWQgJHtmb3JtYXROdW0oZGVmLnByaWNlIC0gcC5jb2lucyl9IG1vcmUgXHUyNjA1IENvaW5zIWAsIHRvbmU6ICdlcnInIH07XG4gICAgICAgIHRoaXMucmVuZGVyU2hvcE1vZGFsQm9keShib2R5KTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgcC5jb2lucyAtPSBkZWYucHJpY2U7XG4gICAgfVxuXG4gICAgcC51bmxvY2tlZFN0cmlrZXJzLnB1c2goaWQpO1xuICAgIHAuc3RyaWtlclNraW4gPSBpZDtcbiAgICB0aGlzLmF1ZGlvLnBsYXlWaWN0b3J5KCk7XG4gICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6IGBVbmxvY2tlZCAmIGVxdWlwcGVkICR7ZGVmLm5hbWV9IWAsIHRvbmU6ICdvaycgfTtcbiAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgIHRoaXMudXBkYXRlUHJvZmlsZVVJKCk7XG4gICAgdGhpcy5yZW5kZXJTaG9wTW9kYWxCb2R5KGJvZHkpO1xuICB9XG5cbiAgcHJpdmF0ZSBoYW5kbGVDb2luU2V0QWN0aW9uKGlkOiBDb2luU2V0SWQsIGJvZHk6IEhUTUxFbGVtZW50KTogdm9pZCB7XG4gICAgY29uc3QgcCA9IHRoaXMuc2V0dGluZ3MucHJvZmlsZTtcbiAgICBjb25zdCBkZWYgPSBnZXRDb2luU2V0RGVmKGlkKTtcbiAgICBpZiAocC51bmxvY2tlZENvaW5TZXRzLmluY2x1ZGVzKGlkKSkge1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHAuY29pblNldCA9IGlkO1xuICAgICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6IGAke2RlZi5uYW1lfSBjb2luIHNldCBlcXVpcHBlZCFgLCB0b25lOiAnb2snIH07XG4gICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgICAgdGhpcy51cGRhdGVQcm9maWxlVUkoKTtcbiAgICAgIHRoaXMucmVuZGVyU2hvcE1vZGFsQm9keShib2R5KTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBpZiAoZGVmLmN1cnJlbmN5ID09PSAnZ2VtcycpIHtcbiAgICAgIGlmIChwLmdlbXMgPCBkZWYucHJpY2UpIHtcbiAgICAgICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6IGBOZWVkICR7Zm9ybWF0TnVtKGRlZi5wcmljZSAtIHAuZ2Vtcyl9IG1vcmUgXHUyNjY2IEdlbXMhYCwgdG9uZTogJ2VycicgfTtcbiAgICAgICAgdGhpcy5yZW5kZXJTaG9wTW9kYWxCb2R5KGJvZHkpO1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG4gICAgICBwLmdlbXMgLT0gZGVmLnByaWNlO1xuICAgIH0gZWxzZSB7XG4gICAgICBpZiAocC5jb2lucyA8IGRlZi5wcmljZSkge1xuICAgICAgICB0aGlzLnNob3BGZWVkYmFjayA9IHsgdGV4dDogYE5lZWQgJHtmb3JtYXROdW0oZGVmLnByaWNlIC0gcC5jb2lucyl9IG1vcmUgXHUyNjA1IENvaW5zIWAsIHRvbmU6ICdlcnInIH07XG4gICAgICAgIHRoaXMucmVuZGVyU2hvcE1vZGFsQm9keShib2R5KTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgcC5jb2lucyAtPSBkZWYucHJpY2U7XG4gICAgfVxuXG4gICAgcC51bmxvY2tlZENvaW5TZXRzLnB1c2goaWQpO1xuICAgIHAuY29pblNldCA9IGlkO1xuICAgIHRoaXMuYXVkaW8ucGxheVZpY3RvcnkoKTtcbiAgICB0aGlzLnNob3BGZWVkYmFjayA9IHsgdGV4dDogYFVubG9ja2VkICYgZXF1aXBwZWQgJHtkZWYubmFtZX0hYCwgdG9uZTogJ29rJyB9O1xuICAgIHRoaXMucGVyc2lzdFNldHRpbmdzKCk7XG4gICAgdGhpcy51cGRhdGVQcm9maWxlVUkoKTtcbiAgICB0aGlzLnJlbmRlclNob3BNb2RhbEJvZHkoYm9keSk7XG4gIH1cblxuICBwcml2YXRlIHVwZGF0ZVZvaWNlVUkoc25hcDogVm9pY2VTdGF0ZVNuYXBzaG90KTogdm9pZCB7XG4gICAgY29uc3QgaXNIdW1hbk1wID1cbiAgICAgICh0aGlzLm1hdGNoVHlwZSA9PT0gJ29ubGluZScgfHwgdGhpcy5tYXRjaFR5cGUgPT09ICdmcmllbmRzJykgJiZcbiAgICAgIHRoaXMubmV0LmNvbm5lY3RlZCAmJlxuICAgICAgIXRoaXMubmV0Lm9wcG9uZW50SXNCb3Q7XG5cbiAgICAvLyBHYW1lcGxheSBIVUQgTWljIGJ1dHRvblxuICAgIGNvbnN0IGh1ZE1pYyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tdm9pY2UtbWljJyk7XG4gICAgaWYgKGh1ZE1pYykge1xuICAgICAgY29uc3Qgc2hvd0h1ZE1pYyA9IHRoaXMudWlTY3JlZW4gPT09ICdwbGF5aW5nJyAmJiBpc0h1bWFuTXA7XG4gICAgICBodWRNaWMuY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgIXNob3dIdWRNaWMpO1xuICAgICAgaHVkTWljLmNsYXNzTGlzdC50b2dnbGUoJ21pYy1saXZlJywgc25hcC5taWNPbik7XG4gICAgICBodWRNaWMuY2xhc3NMaXN0LnRvZ2dsZSgnc3BlYWtpbmcnLCBzbmFwLmxvY2FsU3BlYWtpbmcpO1xuICAgICAgaHVkTWljLnRleHRDb250ZW50ID0gc25hcC5taWNPbiA/ICdcdUQ4M0NcdURGOTlcdUZFMEYnIDogJ1x1RDgzRFx1REQwNyc7XG4gICAgICBodWRNaWMudGl0bGUgPSBgVm9pY2UgQ2hhdDogJHtzbmFwLnN0YXR1c1RleHR9YDtcbiAgICB9XG5cbiAgICAvLyBGcmllbmRzIExvYmJ5IE1pYyBidXR0b25cbiAgICBjb25zdCBmck1pYyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZnItdm9pY2UnKTtcbiAgICBjb25zdCBmckxhYmVsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZyLXZvaWNlLWxhYmVsJyk7XG4gICAgaWYgKGZyTWljKSB7XG4gICAgICBmck1pYy5jbGFzc0xpc3QudG9nZ2xlKCdtaWMtbGl2ZScsIHNuYXAubWljT24pO1xuICAgICAgZnJNaWMuY2xhc3NMaXN0LnRvZ2dsZSgnc3BlYWtpbmcnLCBzbmFwLmxvY2FsU3BlYWtpbmcpO1xuICAgIH1cbiAgICBpZiAoZnJMYWJlbCkge1xuICAgICAgZnJMYWJlbC50ZXh0Q29udGVudCA9IHNuYXAubWljT24gPyAoc25hcC5jb25uZWN0ZWQgPyAnVm9pY2UgTGl2ZScgOiAnTWljIE9uJykgOiAnTWljIE9mZic7XG4gICAgfVxuXG4gICAgLy8gUGxheWVyIEF2YXRhciBWb2ljZSAvIFNwZWFraW5nIEluZGljYXRvcnNcbiAgICBjb25zdCB2MSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCd2b2ljZS1wMScpO1xuICAgIGNvbnN0IHYyID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3ZvaWNlLXAyJyk7XG4gICAgY29uc3QgaXNQMUxvY2FsID0gdGhpcy5uZXQubG9jYWxQbGF5ZXIgPT09IDE7XG4gICAgY29uc3QgbG9jYWxCYWRnZSA9IGlzUDFMb2NhbCA/IHYxIDogdjI7XG4gICAgY29uc3QgcmVtb3RlQmFkZ2UgPSBpc1AxTG9jYWwgPyB2MiA6IHYxO1xuXG4gICAgaWYgKGxvY2FsQmFkZ2UpIHtcbiAgICAgIGNvbnN0IHNob3dMb2NhbCA9IHRoaXMudWlTY3JlZW4gPT09ICdwbGF5aW5nJyAmJiBpc0h1bWFuTXAgJiYgc25hcC5taWNPbjtcbiAgICAgIGxvY2FsQmFkZ2UuY2xhc3NMaXN0LnRvZ2dsZSgndmlzaWJsZScsIHNob3dMb2NhbCk7XG4gICAgICBsb2NhbEJhZGdlLmNsYXNzTGlzdC50b2dnbGUoJ3NwZWFraW5nJywgc2hvd0xvY2FsICYmIHNuYXAubG9jYWxTcGVha2luZyk7XG4gICAgICBsb2NhbEJhZGdlLnRleHRDb250ZW50ID0gJ1x1RDgzQ1x1REY5OSc7XG4gICAgfVxuICAgIGlmIChyZW1vdGVCYWRnZSkge1xuICAgICAgY29uc3Qgc2hvd1JlbW90ZSA9IHRoaXMudWlTY3JlZW4gPT09ICdwbGF5aW5nJyAmJiBpc0h1bWFuTXAgJiYgKHNuYXAucmVtb3RlTWljT24gfHwgc25hcC5yZW1vdGVTcGVha2luZyk7XG4gICAgICByZW1vdGVCYWRnZS5jbGFzc0xpc3QudG9nZ2xlKCd2aXNpYmxlJywgc2hvd1JlbW90ZSk7XG4gICAgICByZW1vdGVCYWRnZS5jbGFzc0xpc3QudG9nZ2xlKCdzcGVha2luZycsIHNob3dSZW1vdGUgJiYgc25hcC5yZW1vdGVTcGVha2luZyk7XG4gICAgICByZW1vdGVCYWRnZS50ZXh0Q29udGVudCA9ICdcdUQ4M0RcdUREMEEnO1xuICAgIH1cblxuICAgIC8vIEdlbnRseSBkdWNrIGxvdW5nZSBtdXNpYyB3aGVuZXZlciBXZWJSVEMgdm9pY2UgY2hhdCBpcyBsaXZlIG9yIHNwZWFraW5nXG4gICAgY29uc3Qgdm9pY2VBY3RpdmUgPVxuICAgICAgaXNIdW1hbk1wICYmIChzbmFwLm1pY09uIHx8IHNuYXAuY29ubmVjdGVkIHx8IHNuYXAubG9jYWxTcGVha2luZyB8fCBzbmFwLnJlbW90ZVNwZWFraW5nKTtcbiAgICB0aGlzLmF1ZGlvLnNldFZvaWNlRHVja2luZyh2b2ljZUFjdGl2ZSk7XG4gIH1cblxuICBwcml2YXRlIG9wZW5NYXRjaG1ha2luZygpOiB2b2lkIHtcbiAgICBjb25zdCBtb2RlID0gdGhpcy5zZWxlY3RlZE1vZGUgPT09ICdwcmFjdGljZScgPyAnY2xhc3NpYycgOiB0aGlzLnNlbGVjdGVkTW9kZTtcbiAgICB0aGlzLnNlbGVjdGVkTW9kZSA9IG1vZGU7XG4gICAgdGhpcy5tYXRjaFR5cGUgPSAnb25saW5lJztcbiAgICB0aGlzLm1tRm91bmRQZW5kaW5nID0gZmFsc2U7XG4gICAgdGhpcy5tbUNvdW50ZG93biA9IDA7XG5cbiAgICB0aGlzLnNldFRleHQoJ21tLW1vZGUtdGl0bGUnLCBtb2RlID09PSAnY2xhc3NpYycgPyAnQ0xBU1NJQyBNQVRDSCcgOiAnRlJFRVNUWUxFIE1BVENIJyk7XG4gICAgdGhpcy5zZXRUZXh0KCdtbS1ydWxlcy1waWxsJywgbW9kZSA9PT0gJ2NsYXNzaWMnID8gJ1x1RDgzQ1x1REZBRiBDTEFTU0lDIFJVTEVTJyA6ICdcdTJCNTAgRlJFRVNUWUxFIDEyMCcpO1xuICAgIHRoaXMuc2V0VGV4dCgnbW0tcDEtbmFtZScsIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5uYW1lKTtcbiAgICB0aGlzLnNldFRleHQoJ21tLXAxLWx2bCcsIFN0cmluZyh0aGlzLnNldHRpbmdzLnByb2ZpbGUubGV2ZWwpKTtcbiAgICBjb25zdCBwMUltZyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdtbS1wMS1hdmF0YXInKSBhcyBIVE1MSW1hZ2VFbGVtZW50O1xuICAgIGlmIChwMUltZykgcDFJbWcuc3JjID0gdGhpcy5zZXR0aW5ncy5wcm9maWxlLmF2YXRhcjtcblxuICAgIGNvbnN0IHAyQm94ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21tLXAyLWJveCcpITtcbiAgICBwMkJveC5jbGFzc05hbWUgPSAndnMtYXZhdGFyLWJveCBteXN0ZXJ5JztcbiAgICBwMkJveC5pbm5lckhUTUwgPSAnPyc7XG4gICAgdGhpcy5zZXRUZXh0KCdtbS1wMi1uYW1lJywgJ0ZJTkRJTkcuLi4nKTtcbiAgICB0aGlzLnNldFRleHQoJ21tLXAyLXRhZycsICdPTkxJTkUnKTtcbiAgICB0aGlzLnNldFRleHQoJ21tLXJpbmctbGFiZWwnLCAnU0VBUkNISU5HLi4uJyk7XG4gICAgdGhpcy5zZXRUZXh0KCdtbS1zdGF0dXMnLCAnQ29ubmVjdGluZyB0byB0aGUgYmVzdCBtYXRjaCBmb3IgeW91ciByYW5rLi4uJyk7XG5cbiAgICB0aGlzLnNob3dTY3JlZW4oJ21hdGNobWFraW5nJyk7XG4gICAgdGhpcy5uZXQuc3RhcnRNYXRjaG1ha2luZyhtb2RlLCB0aGlzLnNldHRpbmdzLnByb2ZpbGUpO1xuICB9XG5cbiAgcHJpdmF0ZSByZW5kZXJNYXRjaG1ha2luZ0ZvdW5kKG9wcDogT3Bwb25lbnRJbmZvLCBfaXNCb3Q6IGJvb2xlYW4pOiB2b2lkIHtcbiAgICBjb25zdCBwMkJveCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdtbS1wMi1ib3gnKSE7XG4gICAgcDJCb3guY2xhc3NOYW1lID0gJ3ZzLWF2YXRhci1ib3gnO1xuICAgIHAyQm94LmlubmVySFRNTCA9IGA8aW1nIHNyYz1cIiR7b3BwLmF2YXRhcn1cIiBhbHQ9XCIke29wcC5uYW1lfVwiPjxzcGFuIGNsYXNzPVwibHZsLXN0YXJcIj4ke29wcC5sZXZlbH08L3NwYW4+YDtcbiAgICB0aGlzLnNldFRleHQoJ21tLXAyLW5hbWUnLCBvcHAubmFtZSk7XG4gICAgdGhpcy5zZXRUZXh0KCdtbS1wMi10YWcnLCAnTUFUQ0hFRCEnKTtcbiAgICB0aGlzLnNldFRleHQoJ21tLXJpbmctbGFiZWwnLCAnRk9VTkQhJyk7XG4gICAgdGhpcy5zZXRUZXh0KCdtbS1zdGF0dXMnLCBgTWF0Y2hlZCB3aXRoICR7b3BwLm5hbWV9ISBTdGFydGluZyBnYW1lLi4uYCk7XG4gIH1cblxuICBwcml2YXRlIG9wZW5GcmllbmRzUm9vbSgpOiB2b2lkIHtcbiAgICB0aGlzLm1hdGNoVHlwZSA9ICdmcmllbmRzJztcbiAgICBjb25zdCBtb2RlID0gdGhpcy5zZWxlY3RlZE1vZGUgPT09ICdwcmFjdGljZScgPyAnY2xhc3NpYycgOiB0aGlzLnNlbGVjdGVkTW9kZTtcbiAgICB0aGlzLnNob3dTY3JlZW4oJ2ZyaWVuZHMnKTtcbiAgICB0aGlzLm5ldC5jcmVhdGVSb29tKG1vZGUsIHRoaXMuc2V0dGluZ3MucHJvZmlsZSk7XG4gICAgdGhpcy51cGRhdGVGcmllbmRzTG9iYnlVSSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBvcGVuRnJpZW5kc0xpc3RTY3JlZW4oKTogdm9pZCB7XG4gICAgdGhpcy5mcmllbmRzVGFiID0gJ2ZyaWVuZHMnO1xuICAgIHRoaXMuZnJpZW5kc1NlYXJjaFF1ZXJ5ID0gJyc7XG4gICAgdGhpcy5mcmllbmRzRmVlZGJhY2sgPSB7IHRleHQ6ICcnLCB0b25lOiAnJyB9O1xuICAgIGNvbnN0IHNlYXJjaEVsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZsLXNlYXJjaC1pbnB1dCcpIGFzIEhUTUxJbnB1dEVsZW1lbnQgfCBudWxsO1xuICAgIGlmIChzZWFyY2hFbCkgc2VhcmNoRWwudmFsdWUgPSAnJztcbiAgICB0aGlzLnNob3dTY3JlZW4oJ2ZyaWVuZHMtbGlzdCcpO1xuICAgIHRoaXMucmVuZGVyRnJpZW5kc0xpc3RTY3JlZW4oKTtcbiAgfVxuXG4gIHByaXZhdGUgdXBkYXRlRnJpZW5kc0JhZGdlKCk6IHZvaWQge1xuICAgIGNvbnN0IHJlcUNvdW50ID0gdGhpcy5zZXR0aW5ncy5mcmllbmRSZXF1ZXN0cy5sZW5ndGg7XG4gICAgY29uc3QgaG9tZUJhZGdlID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2hvbWUtZnJpZW5kcy1iYWRnZScpO1xuICAgIGlmIChob21lQmFkZ2UpIHtcbiAgICAgIGhvbWVCYWRnZS50ZXh0Q29udGVudCA9IFN0cmluZyhyZXFDb3VudCk7XG4gICAgICBob21lQmFkZ2UuY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgcmVxQ291bnQgPT09IDApO1xuICAgIH1cbiAgICBjb25zdCB0YWJSZXEgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZmwtY291bnQtcmVxdWVzdHMnKTtcbiAgICBpZiAodGFiUmVxKSB7XG4gICAgICB0YWJSZXEudGV4dENvbnRlbnQgPSBTdHJpbmcocmVxQ291bnQpO1xuICAgICAgdGFiUmVxLmNsYXNzTGlzdC50b2dnbGUoJ2FsZXJ0JywgcmVxQ291bnQgPiAwKTtcbiAgICB9XG4gICAgY29uc3QgdGFiRnJpZW5kcyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmbC1jb3VudC1mcmllbmRzJyk7XG4gICAgaWYgKHRhYkZyaWVuZHMpIHtcbiAgICAgIHRhYkZyaWVuZHMudGV4dENvbnRlbnQgPSBTdHJpbmcodGhpcy5zZXR0aW5ncy5mcmllbmRzLmxlbmd0aCk7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBpbnZpdGVGcmllbmRUb1BsYXkoZnJpZW5kOiBGcmllbmRFbnRyeSk6IHZvaWQge1xuICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICB0aGlzLmF1ZGlvLnBsYXlDaGF0UG9wKCk7XG4gICAgdGhpcy5tYXRjaFR5cGUgPSAnZnJpZW5kcyc7XG4gICAgY29uc3QgbW9kZSA9IHRoaXMuc2VsZWN0ZWRNb2RlID09PSAncHJhY3RpY2UnID8gJ2NsYXNzaWMnIDogdGhpcy5zZWxlY3RlZE1vZGU7XG4gICAgdGhpcy5zaG93U2NyZWVuKCdmcmllbmRzJyk7XG4gICAgY29uc3QgY29kZSA9IHRoaXMubmV0LmNyZWF0ZVJvb20obW9kZSwgdGhpcy5zZXR0aW5ncy5wcm9maWxlKTtcbiAgICB0aGlzLm5ldC5zZW5kRnJpZW5kSW52aXRlKGZyaWVuZC5uYW1lLCBtb2RlLCB0aGlzLnNldHRpbmdzLnByb2ZpbGUpO1xuICAgIGlmIChuYXZpZ2F0b3IuY2xpcGJvYXJkKSB7XG4gICAgICBuYXZpZ2F0b3IuY2xpcGJvYXJkLndyaXRlVGV4dChjb2RlKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgfVxuICAgIHRoaXMuc2V0VGV4dChcbiAgICAgICdmci1zdGF0dXMnLFxuICAgICAgYEludml0ZSBzZW50IHRvICR7ZnJpZW5kLm5hbWV9ISBSb29tIGNvZGUgJHtjb2RlfSBjb3BpZWQgXHUyMDE0IHNoYXJlIGl0IHNvIHRoZXkgY2FuIGpvaW4gZGlyZWN0bHkuYFxuICAgICk7XG4gICAgdGhpcy51cGRhdGVGcmllbmRzTG9iYnlVSSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBhZGRGcmllbmRCeU5hbWUocmF3TmFtZTogc3RyaW5nKTogdm9pZCB7XG4gICAgY29uc3QgY2xlYW4gPSBub3JtYWxpemVGcmllbmROYW1lKHJhd05hbWUpO1xuICAgIGlmIChjbGVhbi5sZW5ndGggPCAyKSB7XG4gICAgICB0aGlzLmZyaWVuZHNGZWVkYmFjayA9IHsgdGV4dDogJ0VudGVyIGEgcGxheWVyIG5hbWUgKGF0IGxlYXN0IDIgY2hhcmFjdGVycykuJywgdG9uZTogJ2VycicgfTtcbiAgICAgIHRoaXMucmVuZGVyRnJpZW5kc0xpc3RTY3JlZW4oKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgaWYgKGNsZWFuID09PSB0aGlzLnNldHRpbmdzLnByb2ZpbGUubmFtZS50b1VwcGVyQ2FzZSgpKSB7XG4gICAgICB0aGlzLmZyaWVuZHNGZWVkYmFjayA9IHsgdGV4dDogXCJUaGF0J3MgeW91ciBvd24gcGxheWVyIG5hbWUhXCIsIHRvbmU6ICdlcnInIH07XG4gICAgICB0aGlzLnJlbmRlckZyaWVuZHNMaXN0U2NyZWVuKCk7XG4gICAgICByZXR1cm47XG4gICAgfVxuICAgIGlmICh0aGlzLnNldHRpbmdzLmZyaWVuZHMuc29tZSgoZikgPT4gZi5uYW1lLnRvVXBwZXJDYXNlKCkgPT09IGNsZWFuKSkge1xuICAgICAgdGhpcy5mcmllbmRzRmVlZGJhY2sgPSB7IHRleHQ6IGAke2NsZWFufSBpcyBhbHJlYWR5IGluIHlvdXIgRnJpZW5kcyBsaXN0LmAsIHRvbmU6ICdlcnInIH07XG4gICAgICB0aGlzLnJlbmRlckZyaWVuZHNMaXN0U2NyZWVuKCk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgLy8gSWYgdGhlcmUgaXMgYSBwZW5kaW5nIGluY29taW5nIHJlcXVlc3QgZnJvbSB0aGlzIHBsYXllciwgYWNjZXB0IGl0IGRpcmVjdGx5XG4gICAgY29uc3QgcGVuZGluZ1JlcSA9IHRoaXMuc2V0dGluZ3MuZnJpZW5kUmVxdWVzdHMuZmluZCgocikgPT4gci5uYW1lLnRvVXBwZXJDYXNlKCkgPT09IGNsZWFuKTtcbiAgICBpZiAocGVuZGluZ1JlcSkge1xuICAgICAgdGhpcy5hY2NlcHRGcmllbmRSZXF1ZXN0KHBlbmRpbmdSZXEuaWQpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGNvbnN0IHN1Z2dlc3RlZCA9IFNVR0dFU1RFRF9QTEFZRVJTLmZpbmQoKHApID0+IHAubmFtZS50b1VwcGVyQ2FzZSgpID09PSBjbGVhbik7XG4gICAgY29uc3QgbmV3RnJpZW5kOiBGcmllbmRFbnRyeSA9IHN1Z2dlc3RlZFxuICAgICAgPyB7IC4uLnN1Z2dlc3RlZCwgaWQ6IGBmcl8ke0RhdGUubm93KCl9XyR7TWF0aC5yYW5kb20oKS50b1N0cmluZygzNikuc2xpY2UoMiwgNil9YCB9XG4gICAgICA6IHtcbiAgICAgICAgICBpZDogYGZyXyR7RGF0ZS5ub3coKX1fJHtNYXRoLnJhbmRvbSgpLnRvU3RyaW5nKDM2KS5zbGljZSgyLCA2KX1gLFxuICAgICAgICAgIG5hbWU6IGNsZWFuLFxuICAgICAgICAgIGF2YXRhcjogY2xlYW4ubGVuZ3RoICUgMiA9PT0gMCA/ICdhc3NldHMvYXZhdGFyX2dpcmwucG5nJyA6ICdhc3NldHMvYXZhdGFyX2JveS5wbmcnLFxuICAgICAgICAgIGxldmVsOiAxNCArIChjbGVhbi5jaGFyQ29kZUF0KDApICUgMjQpLFxuICAgICAgICAgIHRyb3BoaWVzOiAxMDUwICsgKGNsZWFuLmNoYXJDb2RlQXQoMCkgJSAxMikgKiA4MCxcbiAgICAgICAgICBzdGF0dXM6ICdvbmxpbmUnLFxuICAgICAgICAgIHN0YXR1c0RldGFpbDogJ0luIExvYmJ5JyxcbiAgICAgICAgfTtcblxuICAgIHRoaXMuc2V0dGluZ3MuZnJpZW5kcy5wdXNoKG5ld0ZyaWVuZCk7XG4gICAgdGhpcy5hdWRpby5wbGF5VmljdG9yeSgpO1xuICAgIHRoaXMuZnJpZW5kc0ZlZWRiYWNrID0geyB0ZXh0OiBgQWRkZWQgJHtuZXdGcmllbmQubmFtZX0gdG8geW91ciBGcmllbmRzIGxpc3QhYCwgdG9uZTogJ29rJyB9O1xuICAgIHRoaXMucGVyc2lzdFNldHRpbmdzKCk7XG4gICAgdGhpcy51cGRhdGVGcmllbmRzQmFkZ2UoKTtcbiAgICB0aGlzLnJlbmRlckZyaWVuZHNMaXN0U2NyZWVuKCk7XG4gIH1cblxuICBwcml2YXRlIGFjY2VwdEZyaWVuZFJlcXVlc3QocmVxSWQ6IHN0cmluZyk6IHZvaWQge1xuICAgIGNvbnN0IGlkeCA9IHRoaXMuc2V0dGluZ3MuZnJpZW5kUmVxdWVzdHMuZmluZEluZGV4KChyKSA9PiByLmlkID09PSByZXFJZCk7XG4gICAgaWYgKGlkeCA9PT0gLTEpIHJldHVybjtcbiAgICBjb25zdCByZXEgPSB0aGlzLnNldHRpbmdzLmZyaWVuZFJlcXVlc3RzW2lkeF07XG4gICAgdGhpcy5zZXR0aW5ncy5mcmllbmRSZXF1ZXN0cy5zcGxpY2UoaWR4LCAxKTtcblxuICAgIGlmICghdGhpcy5zZXR0aW5ncy5mcmllbmRzLnNvbWUoKGYpID0+IGYubmFtZS50b1VwcGVyQ2FzZSgpID09PSByZXEubmFtZS50b1VwcGVyQ2FzZSgpKSkge1xuICAgICAgdGhpcy5zZXR0aW5ncy5mcmllbmRzLnB1c2goe1xuICAgICAgICBpZDogYGZyXyR7RGF0ZS5ub3coKX1fJHtNYXRoLnJhbmRvbSgpLnRvU3RyaW5nKDM2KS5zbGljZSgyLCA2KX1gLFxuICAgICAgICBuYW1lOiByZXEubmFtZSxcbiAgICAgICAgYXZhdGFyOiByZXEuYXZhdGFyLFxuICAgICAgICBsZXZlbDogcmVxLmxldmVsLFxuICAgICAgICB0cm9waGllczogcmVxLnRyb3BoaWVzLFxuICAgICAgICBzdGF0dXM6ICdvbmxpbmUnLFxuICAgICAgICBzdGF0dXNEZXRhaWw6ICdKdXN0IGpvaW5lZCcsXG4gICAgICB9KTtcbiAgICB9XG5cbiAgICB0aGlzLmF1ZGlvLnBsYXlWaWN0b3J5KCk7XG4gICAgdGhpcy5mcmllbmRzRmVlZGJhY2sgPSB7IHRleHQ6IGBBY2NlcHRlZCAke3JlcS5uYW1lfSEgWW91IGNhbiBub3cgaW52aXRlIHRoZW0gdG8gcGxheS5gLCB0b25lOiAnb2snIH07XG4gICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICB0aGlzLnVwZGF0ZUZyaWVuZHNCYWRnZSgpO1xuICAgIHRoaXMucmVuZGVyRnJpZW5kc0xpc3RTY3JlZW4oKTtcbiAgfVxuXG4gIHByaXZhdGUgZGVjbGluZUZyaWVuZFJlcXVlc3QocmVxSWQ6IHN0cmluZyk6IHZvaWQge1xuICAgIGNvbnN0IGlkeCA9IHRoaXMuc2V0dGluZ3MuZnJpZW5kUmVxdWVzdHMuZmluZEluZGV4KChyKSA9PiByLmlkID09PSByZXFJZCk7XG4gICAgaWYgKGlkeCA9PT0gLTEpIHJldHVybjtcbiAgICBjb25zdCByZXEgPSB0aGlzLnNldHRpbmdzLmZyaWVuZFJlcXVlc3RzW2lkeF07XG4gICAgdGhpcy5zZXR0aW5ncy5mcmllbmRSZXF1ZXN0cy5zcGxpY2UoaWR4LCAxKTtcbiAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgIHRoaXMuZnJpZW5kc0ZlZWRiYWNrID0geyB0ZXh0OiBgRGVjbGluZWQgZnJpZW5kIHJlcXVlc3QgZnJvbSAke3JlcS5uYW1lfS5gLCB0b25lOiAnJyB9O1xuICAgIHRoaXMucGVyc2lzdFNldHRpbmdzKCk7XG4gICAgdGhpcy51cGRhdGVGcmllbmRzQmFkZ2UoKTtcbiAgICB0aGlzLnJlbmRlckZyaWVuZHNMaXN0U2NyZWVuKCk7XG4gIH1cblxuICBwcml2YXRlIHJlbW92ZUZyaWVuZChmcmllbmRJZDogc3RyaW5nKTogdm9pZCB7XG4gICAgY29uc3QgaWR4ID0gdGhpcy5zZXR0aW5ncy5mcmllbmRzLmZpbmRJbmRleCgoZikgPT4gZi5pZCA9PT0gZnJpZW5kSWQpO1xuICAgIGlmIChpZHggPT09IC0xKSByZXR1cm47XG4gICAgY29uc3QgcmVtb3ZlZCA9IHRoaXMuc2V0dGluZ3MuZnJpZW5kc1tpZHhdO1xuICAgIHRoaXMuc2V0dGluZ3MuZnJpZW5kcy5zcGxpY2UoaWR4LCAxKTtcbiAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgIHRoaXMuZnJpZW5kc0ZlZWRiYWNrID0geyB0ZXh0OiBgUmVtb3ZlZCAke3JlbW92ZWQubmFtZX0gZnJvbSBGcmllbmRzLmAsIHRvbmU6ICcnIH07XG4gICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICB0aGlzLnVwZGF0ZUZyaWVuZHNCYWRnZSgpO1xuICAgIHRoaXMucmVuZGVyRnJpZW5kc0xpc3RTY3JlZW4oKTtcbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyRnJpZW5kc0xpc3RTY3JlZW4oKTogdm9pZCB7XG4gICAgdGhpcy51cGRhdGVGcmllbmRzQmFkZ2UoKTtcblxuICAgIGRvY3VtZW50LnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCcuZnJpZW5kcy10YWItYnRuJykuZm9yRWFjaCgoYnRuKSA9PiB7XG4gICAgICBidG4uY2xhc3NMaXN0LnRvZ2dsZSgnYWN0aXZlJywgYnRuLmRhdGFzZXQuZnRhYiA9PT0gdGhpcy5mcmllbmRzVGFiKTtcbiAgICB9KTtcblxuICAgIGNvbnN0IHRvb2xiYXIgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZmwtdG9vbGJhcicpO1xuICAgIGlmICh0b29sYmFyKSB7XG4gICAgICB0b29sYmFyLnN0eWxlLmRpc3BsYXkgPSB0aGlzLmZyaWVuZHNUYWIgPT09ICdmcmllbmRzJyA/ICdmbGV4JyA6ICdub25lJztcbiAgICB9XG5cbiAgICBjb25zdCBmYiA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmbC1mZWVkYmFjaycpO1xuICAgIGlmIChmYikge1xuICAgICAgZmIudGV4dENvbnRlbnQgPSB0aGlzLmZyaWVuZHNGZWVkYmFjay50ZXh0O1xuICAgICAgZmIuY2xhc3NOYW1lID0gYGZyaWVuZHMtZmVlZGJhY2sgJHt0aGlzLmZyaWVuZHNGZWVkYmFjay50b25lfWA7XG4gICAgfVxuXG4gICAgY29uc3QgbGlzdEVsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZsLWxpc3QtY29udGFpbmVyJyk7XG4gICAgaWYgKCFsaXN0RWwpIHJldHVybjtcbiAgICBsaXN0RWwuaW5uZXJIVE1MID0gJyc7XG5cbiAgICBpZiAodGhpcy5mcmllbmRzVGFiID09PSAnZnJpZW5kcycpIHtcbiAgICAgIGNvbnN0IHNvcnRlZCA9IHNvcnRGcmllbmRzQnlTdGF0dXModGhpcy5zZXR0aW5ncy5mcmllbmRzKTtcbiAgICAgIGNvbnN0IG9ubGluZUNvdW50ID0gc29ydGVkLmZpbHRlcigoZikgPT4gZi5zdGF0dXMgPT09ICdvbmxpbmUnKS5sZW5ndGg7XG4gICAgICBjb25zdCBpbk1hdGNoQ291bnQgPSBzb3J0ZWQuZmlsdGVyKChmKSA9PiBmLnN0YXR1cyA9PT0gJ2luLW1hdGNoJykubGVuZ3RoO1xuICAgICAgY29uc3Qgb2ZmbGluZUNvdW50ID0gc29ydGVkLmZpbHRlcigoZikgPT4gZi5zdGF0dXMgPT09ICdvZmZsaW5lJykubGVuZ3RoO1xuXG4gICAgICBjb25zdCBzdW1tYXJ5ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZsLXN0YXR1cy1zdW1tYXJ5Jyk7XG4gICAgICBpZiAoc3VtbWFyeSkge1xuICAgICAgICBzdW1tYXJ5LmlubmVySFRNTCA9IGBcbiAgICAgICAgICA8c3BhbiBjbGFzcz1cInN0YXR1cy1zdW1tYXJ5LWl0ZW1cIj48c3BhbiBjbGFzcz1cInN0YXR1cy1kb3Qgb25saW5lXCI+PC9zcGFuPiR7b25saW5lQ291bnR9IE9ubGluZTwvc3Bhbj5cbiAgICAgICAgICA8c3BhbiBjbGFzcz1cInN0YXR1cy1zdW1tYXJ5LWl0ZW1cIj48c3BhbiBjbGFzcz1cInN0YXR1cy1kb3QgaW4tbWF0Y2hcIj48L3NwYW4+JHtpbk1hdGNoQ291bnR9IEluLU1hdGNoPC9zcGFuPlxuICAgICAgICAgIDxzcGFuIGNsYXNzPVwic3RhdHVzLXN1bW1hcnktaXRlbVwiPjxzcGFuIGNsYXNzPVwic3RhdHVzLWRvdCBvZmZsaW5lXCI+PC9zcGFuPiR7b2ZmbGluZUNvdW50fSBPZmZsaW5lPC9zcGFuPlxuICAgICAgICBgO1xuICAgICAgfVxuXG4gICAgICBjb25zdCBxID0gdGhpcy5mcmllbmRzU2VhcmNoUXVlcnkudHJpbSgpLnRvTG93ZXJDYXNlKCk7XG4gICAgICBjb25zdCBmaWx0ZXJlZCA9IHFcbiAgICAgICAgPyBzb3J0ZWQuZmlsdGVyKChmKSA9PiBmLm5hbWUudG9Mb3dlckNhc2UoKS5pbmNsdWRlcyhxKSlcbiAgICAgICAgOiBzb3J0ZWQ7XG5cbiAgICAgIGlmIChmaWx0ZXJlZC5sZW5ndGggPT09IDApIHtcbiAgICAgICAgbGlzdEVsLmlubmVySFRNTCA9IGBcbiAgICAgICAgICA8ZGl2IGNsYXNzPVwiZnJpZW5kcy1lbXB0eS1zdGF0ZVwiPlxuICAgICAgICAgICAgJHtxID8gYE5vIGZyaWVuZHMgbWF0Y2ggXCIke2VzY2FwZUh0bWwodGhpcy5mcmllbmRzU2VhcmNoUXVlcnkudHJpbSgpKX1cIi5gIDogJ05vIGZyaWVuZHMgeWV0ISBPcGVuIHRoZSBcIisgQWRkXCIgdGFiIHRvIGFkZCBwbGF5ZXJzLid9XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgIGA7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cblxuICAgICAgZm9yIChjb25zdCBmcmllbmQgb2YgZmlsdGVyZWQpIHtcbiAgICAgICAgY29uc3QgY2FyZCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO1xuICAgICAgICBjYXJkLmNsYXNzTmFtZSA9IGBmcmllbmQtY2FyZCBzdGF0dXMtJHtmcmllbmQuc3RhdHVzfWA7XG4gICAgICAgIGNvbnN0IHN0YXR1c0xhYmVsID1cbiAgICAgICAgICBmcmllbmQuc3RhdHVzID09PSAnb25saW5lJ1xuICAgICAgICAgICAgPyAnT25saW5lJ1xuICAgICAgICAgICAgOiBmcmllbmQuc3RhdHVzID09PSAnaW4tbWF0Y2gnXG4gICAgICAgICAgICAgID8gJ0luLU1hdGNoJ1xuICAgICAgICAgICAgICA6ICdPZmZsaW5lJztcbiAgICAgICAgY29uc3QgZGV0YWlsID0gZnJpZW5kLnN0YXR1c0RldGFpbCA/IGAgXHUyMDIyICR7ZXNjYXBlSHRtbChmcmllbmQuc3RhdHVzRGV0YWlsKX1gIDogJyc7XG5cbiAgICAgICAgY2FyZC5pbm5lckhUTUwgPSBgXG4gICAgICAgICAgPGRpdiBjbGFzcz1cImZyaWVuZC1hdmF0YXItd3JhcFwiPlxuICAgICAgICAgICAgPGltZyBzcmM9XCIke2ZyaWVuZC5hdmF0YXJ9XCIgYWx0PVwiJHtlc2NhcGVIdG1sKGZyaWVuZC5uYW1lKX1cIj5cbiAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwiZnJpZW5kLXN0YXR1cy1yaW5nICR7ZnJpZW5kLnN0YXR1c31cIiB0aXRsZT1cIiR7c3RhdHVzTGFiZWx9XCI+PC9zcGFuPlxuICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJsdmwtc3RhclwiPiR7ZnJpZW5kLmxldmVsfTwvc3Bhbj5cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwiZnJpZW5kLW1ldGFcIj5cbiAgICAgICAgICAgIDxkaXYgY2xhc3M9XCJmcmllbmQtbmFtZS1yb3dcIj5cbiAgICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJmcmllbmQtbmFtZVwiPiR7ZXNjYXBlSHRtbChmcmllbmQubmFtZSl9PC9zcGFuPlxuICAgICAgICAgICAgICA8c3BhbiBjbGFzcz1cImZyaWVuZC1zdGF0dXMtcGlsbCAke2ZyaWVuZC5zdGF0dXN9XCI+XG4gICAgICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJzdGF0dXMtZG90ICR7ZnJpZW5kLnN0YXR1c31cIj48L3NwYW4+JHtzdGF0dXNMYWJlbH1cbiAgICAgICAgICAgICAgPC9zcGFuPlxuICAgICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgICA8ZGl2IGNsYXNzPVwiZnJpZW5kLXN1YlwiPlx1RDgzQ1x1REZDNiAke2Zvcm1hdE51bShmcmllbmQudHJvcGhpZXMpfSR7ZGV0YWlsfTwvZGl2PlxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJmcmllbmQtYWN0aW9uc1wiPlxuICAgICAgICAgICAgJHtcbiAgICAgICAgICAgICAgZnJpZW5kLnN0YXR1cyA9PT0gJ29ubGluZSdcbiAgICAgICAgICAgICAgICA/IGA8YnV0dG9uIGNsYXNzPVwiaW52aXRlLXBsYXktYnRuXCIgZGF0YS1pbnZpdGU9XCIke2ZyaWVuZC5pZH1cIj5JbnZpdGUgdG8gUGxheTwvYnV0dG9uPmBcbiAgICAgICAgICAgICAgICA6ICcnXG4gICAgICAgICAgICB9XG4gICAgICAgICAgICA8YnV0dG9uIGNsYXNzPVwiZ2hvc3QtaWNvbi1idG5cIiBkYXRhLXJlbW92ZT1cIiR7ZnJpZW5kLmlkfVwiIHRpdGxlPVwiUmVtb3ZlIEZyaWVuZFwiIGFyaWEtbGFiZWw9XCJSZW1vdmUgJHtlc2NhcGVIdG1sKGZyaWVuZC5uYW1lKX1cIj5cdTI3MTU8L2J1dHRvbj5cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgYDtcblxuICAgICAgICBjYXJkLnF1ZXJ5U2VsZWN0b3IoJ1tkYXRhLWludml0ZV0nKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgICAgdGhpcy5pbnZpdGVGcmllbmRUb1BsYXkoZnJpZW5kKTtcbiAgICAgICAgfSk7XG4gICAgICAgIGNhcmQucXVlcnlTZWxlY3RvcignW2RhdGEtcmVtb3ZlXScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgICAgICB0aGlzLnJlbW92ZUZyaWVuZChmcmllbmQuaWQpO1xuICAgICAgICB9KTtcblxuICAgICAgICBsaXN0RWwuYXBwZW5kQ2hpbGQoY2FyZCk7XG4gICAgICB9XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHRoaXMuZnJpZW5kc1RhYiA9PT0gJ3JlcXVlc3RzJykge1xuICAgICAgaWYgKHRoaXMuc2V0dGluZ3MuZnJpZW5kUmVxdWVzdHMubGVuZ3RoID09PSAwKSB7XG4gICAgICAgIGxpc3RFbC5pbm5lckhUTUwgPSBgXG4gICAgICAgICAgPGRpdiBjbGFzcz1cImZyaWVuZHMtZW1wdHktc3RhdGVcIj5cbiAgICAgICAgICAgIE5vIGluY29taW5nIGZyaWVuZCByZXF1ZXN0cyByaWdodCBub3cuIFNoYXJlIHlvdXIgRnJpZW5kIFRhZyBmcm9tIFwiKyBBZGRcIiFcbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgYDtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuXG4gICAgICBmb3IgKGNvbnN0IHJlcSBvZiB0aGlzLnNldHRpbmdzLmZyaWVuZFJlcXVlc3RzKSB7XG4gICAgICAgIGNvbnN0IGNhcmQgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtcbiAgICAgICAgY2FyZC5jbGFzc05hbWUgPSAnZnJpZW5kLWNhcmQnO1xuICAgICAgICBjYXJkLmlubmVySFRNTCA9IGBcbiAgICAgICAgICA8ZGl2IGNsYXNzPVwiZnJpZW5kLWF2YXRhci13cmFwXCI+XG4gICAgICAgICAgICA8aW1nIHNyYz1cIiR7cmVxLmF2YXRhcn1cIiBhbHQ9XCIke2VzY2FwZUh0bWwocmVxLm5hbWUpfVwiPlxuICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJsdmwtc3RhclwiPiR7cmVxLmxldmVsfTwvc3Bhbj5cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwiZnJpZW5kLW1ldGFcIj5cbiAgICAgICAgICAgIDxkaXYgY2xhc3M9XCJmcmllbmQtbmFtZS1yb3dcIj5cbiAgICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJmcmllbmQtbmFtZVwiPiR7ZXNjYXBlSHRtbChyZXEubmFtZSl9PC9zcGFuPlxuICAgICAgICAgICAgICA8c3BhbiBjbGFzcz1cImZyaWVuZC1zdGF0dXMtcGlsbCBvbmxpbmVcIj5SZXF1ZXN0PC9zcGFuPlxuICAgICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgICA8ZGl2IGNsYXNzPVwiZnJpZW5kLXN1YlwiPlx1RDgzQ1x1REZDNiAke2Zvcm1hdE51bShyZXEudHJvcGhpZXMpfSR7cmVxLm5vdGUgPyBgIFx1MjAyMiBcIiR7ZXNjYXBlSHRtbChyZXEubm90ZSl9XCJgIDogJyd9PC9kaXY+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cImZyaWVuZC1hY3Rpb25zXCI+XG4gICAgICAgICAgICA8YnV0dG9uIGNsYXNzPVwiYWNjZXB0LXJlcS1idG5cIiBkYXRhLWFjY2VwdD1cIiR7cmVxLmlkfVwiPkFjY2VwdDwvYnV0dG9uPlxuICAgICAgICAgICAgPGJ1dHRvbiBjbGFzcz1cImdob3N0LWljb24tYnRuXCIgZGF0YS1kZWNsaW5lPVwiJHtyZXEuaWR9XCIgdGl0bGU9XCJEZWNsaW5lIFJlcXVlc3RcIiBhcmlhLWxhYmVsPVwiRGVjbGluZSAke2VzY2FwZUh0bWwocmVxLm5hbWUpfVwiPlx1MjcxNTwvYnV0dG9uPlxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICBgO1xuICAgICAgICBjYXJkLnF1ZXJ5U2VsZWN0b3IoJ1tkYXRhLWFjY2VwdF0nKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgICAgdGhpcy5hY2NlcHRGcmllbmRSZXF1ZXN0KHJlcS5pZCk7XG4gICAgICAgIH0pO1xuICAgICAgICBjYXJkLnF1ZXJ5U2VsZWN0b3IoJ1tkYXRhLWRlY2xpbmVdJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICAgIHRoaXMuZGVjbGluZUZyaWVuZFJlcXVlc3QocmVxLmlkKTtcbiAgICAgICAgfSk7XG4gICAgICAgIGxpc3RFbC5hcHBlbmRDaGlsZChjYXJkKTtcbiAgICAgIH1cbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICAvLyBcIisgQWRkXCIgVGFiOiBPd24gRnJpZW5kIFRhZyArIEFkZCBieSBVc2VybmFtZSArIFN1Z2dlc3RlZCBQbGF5ZXJzXG4gICAgY29uc3QgbXlUYWcgPSBnZXRGcmllbmRUYWcodGhpcy5zZXR0aW5ncy5wcm9maWxlLm5hbWUpO1xuICAgIGNvbnN0IHRhZ0NhcmQgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtcbiAgICB0YWdDYXJkLmNsYXNzTmFtZSA9ICdmcmllbmQtdGFnLWNhcmQnO1xuICAgIHRhZ0NhcmQuaW5uZXJIVE1MID0gYFxuICAgICAgPGRpdj5cbiAgICAgICAgPGRpdiBzdHlsZT1cImZvbnQtc2l6ZToxMXB4OyBmb250LXdlaWdodDo3MDA7IGNvbG9yOnZhcigtLWluay1tdXRlZCk7XCI+WU9VUiBGUklFTkQgVEFHPC9kaXY+XG4gICAgICAgIDxkaXYgc3R5bGU9XCJmb250LWZhbWlseTonQ2Fycm9tRGlzcGxheSc7IGZvbnQtc2l6ZToxOHB4OyBjb2xvcjp2YXIoLS1pbmstcGx1bSk7IGxldHRlci1zcGFjaW5nOjAuNnB4O1wiPiR7ZXNjYXBlSHRtbChteVRhZyl9PC9kaXY+XG4gICAgICA8L2Rpdj5cbiAgICAgIDxidXR0b24gY2xhc3M9XCJzbWFsbC1waWxsLWJ0blwiIGlkPVwiYnRuLWNvcHktbXktdGFnXCI+Q09QWSBUQUc8L2J1dHRvbj5cbiAgICBgO1xuICAgIHRhZ0NhcmQucXVlcnlTZWxlY3RvcignI2J0bi1jb3B5LW15LXRhZycpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICBpZiAobmF2aWdhdG9yLmNsaXBib2FyZCkge1xuICAgICAgICBuYXZpZ2F0b3IuY2xpcGJvYXJkLndyaXRlVGV4dChteVRhZykuY2F0Y2goKCkgPT4ge30pO1xuICAgICAgfVxuICAgICAgdGhpcy5mcmllbmRzRmVlZGJhY2sgPSB7IHRleHQ6IGBDb3BpZWQgeW91ciBGcmllbmQgVGFnOiAke215VGFnfWAsIHRvbmU6ICdvaycgfTtcbiAgICAgIHRoaXMucmVuZGVyRnJpZW5kc0xpc3RTY3JlZW4oKTtcbiAgICB9KTtcbiAgICBsaXN0RWwuYXBwZW5kQ2hpbGQodGFnQ2FyZCk7XG5cbiAgICBjb25zdCBhZGRCb3ggPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtcbiAgICBhZGRCb3guY2xhc3NOYW1lID0gJ3Jvb20tcGFuZWwnO1xuICAgIGFkZEJveC5pbm5lckhUTUwgPSBgXG4gICAgICA8c3Ryb25nIHN0eWxlPVwiZm9udC1mYW1pbHk6J0NhcnJvbURpc3BsYXknOyBmb250LXNpemU6MTVweDsgY29sb3I6dmFyKC0taW5rLXBsdW0pO1wiPkFERCBGUklFTkQgQlkgVVNFUk5BTUU8L3N0cm9uZz5cbiAgICAgIDxkaXYgY2xhc3M9XCJmcmllbmRzLXNlYXJjaC1yb3dcIj5cbiAgICAgICAgPGlucHV0XG4gICAgICAgICAgY2xhc3M9XCJmcmllbmRzLXNlYXJjaC1pbnB1dFwiXG4gICAgICAgICAgaWQ9XCJmbC1hZGQtaW5wdXRcIlxuICAgICAgICAgIHR5cGU9XCJ0ZXh0XCJcbiAgICAgICAgICBtYXhsZW5ndGg9XCIyMFwiXG4gICAgICAgICAgcGxhY2Vob2xkZXI9XCJFbnRlciB1c2VybmFtZSBvciB0YWcuLi5cIlxuICAgICAgICAgIGFyaWEtbGFiZWw9XCJFbnRlciBmcmllbmQgdXNlcm5hbWVcIlxuICAgICAgICA+XG4gICAgICAgIDxidXR0b24gY2xhc3M9XCJzbWFsbC1waWxsLWJ0blwiIGlkPVwiYnRuLWZsLWFkZC1zdWJtaXRcIj5BREQ8L2J1dHRvbj5cbiAgICAgIDwvZGl2PlxuICAgIGA7XG4gICAgY29uc3QgYWRkSW5wdXQgPSBhZGRCb3gucXVlcnlTZWxlY3RvcignI2ZsLWFkZC1pbnB1dCcpIGFzIEhUTUxJbnB1dEVsZW1lbnQgfCBudWxsO1xuICAgIGFkZEJveC5xdWVyeVNlbGVjdG9yKCcjYnRuLWZsLWFkZC1zdWJtaXQnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmFkZEZyaWVuZEJ5TmFtZShhZGRJbnB1dD8udmFsdWUgfHwgJycpO1xuICAgIH0pO1xuICAgIGFkZElucHV0Py5hZGRFdmVudExpc3RlbmVyKCdrZXlkb3duJywgKGUpID0+IHtcbiAgICAgIGlmIChlLmtleSA9PT0gJ0VudGVyJykge1xuICAgICAgICB0aGlzLmFkZEZyaWVuZEJ5TmFtZShhZGRJbnB1dC52YWx1ZSk7XG4gICAgICB9XG4gICAgfSk7XG4gICAgbGlzdEVsLmFwcGVuZENoaWxkKGFkZEJveCk7XG5cbiAgICBjb25zdCBleGlzdGluZ05hbWVzID0gbmV3IFNldCh0aGlzLnNldHRpbmdzLmZyaWVuZHMubWFwKChmKSA9PiBmLm5hbWUudG9VcHBlckNhc2UoKSkpO1xuICAgIGNvbnN0IGF2YWlsYWJsZVN1Z2dlc3Rpb25zID0gU1VHR0VTVEVEX1BMQVlFUlMuZmlsdGVyKChwKSA9PiAhZXhpc3RpbmdOYW1lcy5oYXMocC5uYW1lLnRvVXBwZXJDYXNlKCkpKTtcbiAgICBpZiAoYXZhaWxhYmxlU3VnZ2VzdGlvbnMubGVuZ3RoID4gMCkge1xuICAgICAgY29uc3QgaGVhZGluZyA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO1xuICAgICAgaGVhZGluZy5zdHlsZS5jc3NUZXh0ID1cbiAgICAgICAgXCJmb250LWZhbWlseTonQ2Fycm9tRGlzcGxheSc7IGZvbnQtc2l6ZToxM3B4OyBjb2xvcjp2YXIoLS1pbmstbXV0ZWQpOyBsZXR0ZXItc3BhY2luZzowLjZweDsgcGFkZGluZzo0cHggNHB4IDA7XCI7XG4gICAgICBoZWFkaW5nLnRleHRDb250ZW50ID0gJ1NVR0dFU1RFRCBQTEFZRVJTJztcbiAgICAgIGxpc3RFbC5hcHBlbmRDaGlsZChoZWFkaW5nKTtcblxuICAgICAgZm9yIChjb25zdCBwbGF5ZXIgb2YgYXZhaWxhYmxlU3VnZ2VzdGlvbnMpIHtcbiAgICAgICAgY29uc3QgY2FyZCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO1xuICAgICAgICBjYXJkLmNsYXNzTmFtZSA9IGBmcmllbmQtY2FyZCBzdGF0dXMtJHtwbGF5ZXIuc3RhdHVzfWA7XG4gICAgICAgIGNvbnN0IHN0YXR1c0xhYmVsID1cbiAgICAgICAgICBwbGF5ZXIuc3RhdHVzID09PSAnb25saW5lJ1xuICAgICAgICAgICAgPyAnT25saW5lJ1xuICAgICAgICAgICAgOiBwbGF5ZXIuc3RhdHVzID09PSAnaW4tbWF0Y2gnXG4gICAgICAgICAgICAgID8gJ0luLU1hdGNoJ1xuICAgICAgICAgICAgICA6ICdPZmZsaW5lJztcbiAgICAgICAgY2FyZC5pbm5lckhUTUwgPSBgXG4gICAgICAgICAgPGRpdiBjbGFzcz1cImZyaWVuZC1hdmF0YXItd3JhcFwiPlxuICAgICAgICAgICAgPGltZyBzcmM9XCIke3BsYXllci5hdmF0YXJ9XCIgYWx0PVwiJHtlc2NhcGVIdG1sKHBsYXllci5uYW1lKX1cIj5cbiAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwiZnJpZW5kLXN0YXR1cy1yaW5nICR7cGxheWVyLnN0YXR1c31cIj48L3NwYW4+XG4gICAgICAgICAgICA8c3BhbiBjbGFzcz1cImx2bC1zdGFyXCI+JHtwbGF5ZXIubGV2ZWx9PC9zcGFuPlxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJmcmllbmQtbWV0YVwiPlxuICAgICAgICAgICAgPGRpdiBjbGFzcz1cImZyaWVuZC1uYW1lLXJvd1wiPlxuICAgICAgICAgICAgICA8c3BhbiBjbGFzcz1cImZyaWVuZC1uYW1lXCI+JHtlc2NhcGVIdG1sKHBsYXllci5uYW1lKX08L3NwYW4+XG4gICAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwiZnJpZW5kLXN0YXR1cy1waWxsICR7cGxheWVyLnN0YXR1c31cIj5cbiAgICAgICAgICAgICAgICA8c3BhbiBjbGFzcz1cInN0YXR1cy1kb3QgJHtwbGF5ZXIuc3RhdHVzfVwiPjwvc3Bhbj4ke3N0YXR1c0xhYmVsfVxuICAgICAgICAgICAgICA8L3NwYW4+XG4gICAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICAgIDxkaXYgY2xhc3M9XCJmcmllbmQtc3ViXCI+XHVEODNDXHVERkM2ICR7Zm9ybWF0TnVtKHBsYXllci50cm9waGllcyl9PC9kaXY+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cImZyaWVuZC1hY3Rpb25zXCI+XG4gICAgICAgICAgICA8YnV0dG9uIGNsYXNzPVwic21hbGwtcGlsbC1idG5cIiBkYXRhLWFkZC1zdWc9XCIke2VzY2FwZUh0bWwocGxheWVyLm5hbWUpfVwiPisgQWRkPC9idXR0b24+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgIGA7XG4gICAgICAgIGNhcmQucXVlcnlTZWxlY3RvcignW2RhdGEtYWRkLXN1Z10nKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgICAgdGhpcy5hZGRGcmllbmRCeU5hbWUocGxheWVyLm5hbWUpO1xuICAgICAgICB9KTtcbiAgICAgICAgbGlzdEVsLmFwcGVuZENoaWxkKGNhcmQpO1xuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgdXBkYXRlRnJpZW5kc0xvYmJ5VUkoKTogdm9pZCB7XG4gICAgdGhpcy5zZXRUZXh0KCdmci1wMS1uYW1lJywgdGhpcy5zZXR0aW5ncy5wcm9maWxlLm5hbWUpO1xuICAgIHRoaXMuc2V0VGV4dCgnZnItcDEtbHZsJywgU3RyaW5nKHRoaXMuc2V0dGluZ3MucHJvZmlsZS5sZXZlbCkpO1xuICAgIGNvbnN0IHAxSW1nID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZyLXAxLWF2YXRhcicpIGFzIEhUTUxJbWFnZUVsZW1lbnQ7XG4gICAgaWYgKHAxSW1nKSBwMUltZy5zcmMgPSB0aGlzLnNldHRpbmdzLnByb2ZpbGUuYXZhdGFyO1xuXG4gICAgY29uc3QgcmVhZHlCdG4gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWZyLXJlYWR5JykgYXMgSFRNTEJ1dHRvbkVsZW1lbnQ7XG4gICAgY29uc3QgcDJCb3ggPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZnItcDItYm94JykhO1xuXG4gICAgaWYgKHRoaXMubmV0LmNvbm5lY3RlZCAmJiB0aGlzLm5ldC5vcHBvbmVudCkge1xuICAgICAgcDJCb3guY2xhc3NOYW1lID0gJ3ZzLWF2YXRhci1ib3gnO1xuICAgICAgcDJCb3guaW5uZXJIVE1MID0gYDxpbWcgc3JjPVwiJHt0aGlzLm5ldC5vcHBvbmVudC5hdmF0YXJ9XCIgYWx0PVwiJHt0aGlzLm5ldC5vcHBvbmVudC5uYW1lfVwiPjxzcGFuIGNsYXNzPVwibHZsLXN0YXJcIj4ke3RoaXMubmV0Lm9wcG9uZW50LmxldmVsfTwvc3Bhbj5gO1xuICAgICAgdGhpcy5zZXRUZXh0KCdmci1wMi1uYW1lJywgdGhpcy5uZXQub3Bwb25lbnQubmFtZSk7XG4gICAgICB0aGlzLnNldFRleHQoJ2ZyLXAyLXJlYWR5JywgdGhpcy5uZXQub3Bwb25lbnRSZWFkeSA/ICdSRUFEWSEnIDogJ0pPSU5FRCcpO1xuICAgICAgaWYgKHJlYWR5QnRuKSB7XG4gICAgICAgIHJlYWR5QnRuLmRpc2FibGVkID0gZmFsc2U7XG4gICAgICAgIHJlYWR5QnRuLnRleHRDb250ZW50ID0gdGhpcy5uZXQubG9jYWxSZWFkeSA/ICdXQUlUSU5HLi4uJyA6ICdSRUFEWSEnO1xuICAgICAgfVxuICAgIH0gZWxzZSB7XG4gICAgICBwMkJveC5jbGFzc05hbWUgPSAndnMtYXZhdGFyLWJveCBteXN0ZXJ5JztcbiAgICAgIHAyQm94LmlubmVySFRNTCA9ICc/JztcbiAgICAgIHRoaXMuc2V0VGV4dCgnZnItcDItbmFtZScsICdXQUlUSU5HLi4uJyk7XG4gICAgICB0aGlzLnNldFRleHQoJ2ZyLXAyLXJlYWR5JywgJ0lOVklURSBGUklFTkQnKTtcbiAgICAgIGlmIChyZWFkeUJ0bikge1xuICAgICAgICByZWFkeUJ0bi5kaXNhYmxlZCA9IHRydWU7XG4gICAgICAgIHJlYWR5QnRuLnRleHRDb250ZW50ID0gJ1JFQURZISc7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBjYW5Mb2NhbFBsYXllckFjdCgpOiBib29sZWFuIHtcbiAgICBpZiAodGhpcy51aVNjcmVlbiAhPT0gJ3BsYXlpbmcnIHx8IHRoaXMucGhhc2UgIT09ICdhaW1pbmcnKSByZXR1cm4gZmFsc2U7XG4gICAgaWYgKHRoaXMubWF0Y2hUeXBlID09PSAnbG9jYWwnIHx8IHRoaXMubWF0Y2hUeXBlID09PSAncHJhY3RpY2UnKSByZXR1cm4gdHJ1ZTtcbiAgICBpZiAodGhpcy5tYXRjaFR5cGUgPT09ICdhaScpIHJldHVybiB0aGlzLnJ1bGVzLmFjdGl2ZVBsYXllciA9PT0gMTtcbiAgICAvLyBPbmxpbmUgLyBGcmllbmRzOiBvbmx5IGFjdCB3aGVuIGFjdGl2ZVBsYXllciBtYXRjaGVzIGxvY2FsUGxheWVyXG4gICAgcmV0dXJuIHRoaXMucnVsZXMuYWN0aXZlUGxheWVyID09PSB0aGlzLm5ldC5sb2NhbFBsYXllcjtcbiAgfVxuXG4gIC8qKlxuICAgKiBEaXJlY3QgVG91Y2gtYW5kLURyYWcgU3RyaWtlciBQb3NpdGlvbmluZyAmIFB1bGwtQmFjayBBaW1pbmcgKE5PIGJvdHRvbSBzbGlkZXIhKS5cbiAgICogLSBUb3VjaC9kcmFnIHN0cmlrZXIgaG9yaXpvbnRhbGx5IGFsb25nIGJhc2VsaW5lIC0+IHNtb290aGx5IHNsaWRlcyBzdHJpa2VyLlxuICAgKiAtIFB1bGwgYXdheSBmcm9tIHN0cmlrZXIgLT4gc2VhbWxlc3NseSBhaW1zICYgZmxpY2tzIG9uIHJlbGVhc2UuXG4gICAqIC0gVGFwL2RyYWcgYW55d2hlcmUgZWxzZSBvbiBhY3RpdmUgYmFzZWxpbmUgLT4ganVtcHMvc2xpZGVzIHN0cmlrZXIgdGhlcmUuXG4gICAqL1xuICBwcml2YXRlIGJpbmRDYW52YXNJbnB1dCgpOiB2b2lkIHtcbiAgICB0aGlzLmNhbnZhcy5hZGRFdmVudExpc3RlbmVyKCdwb2ludGVyZG93bicsIChlKSA9PiB7XG4gICAgICBpZiAoIXRoaXMuY2FuTG9jYWxQbGF5ZXJBY3QoKSkgcmV0dXJuO1xuICAgICAgaWYgKHRoaXMuYWN0aXZlUG9pbnRlcklkICE9PSBudWxsKSByZXR1cm47XG4gICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICB0aGlzLmNoYXREcmF3ZXIuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG5cbiAgICAgIGNvbnN0IHB0ID0gdGhpcy5yZW5kZXJlci5jbGllbnRUb0JvYXJkKGUuY2xpZW50WCwgZS5jbGllbnRZKTtcbiAgICAgIGNvbnN0IHN0cmlrZXIgPSB0aGlzLndvcmxkLmdldFN0cmlrZXIoKTtcbiAgICAgIGlmICghc3RyaWtlciB8fCAhc3RyaWtlci5hY3RpdmUpIHJldHVybjtcblxuICAgICAgY29uc3QgZGlzdFRvU3RyaWtlciA9IE1hdGguaHlwb3QocHQueCAtIHN0cmlrZXIueCwgcHQueSAtIHN0cmlrZXIueSk7XG4gICAgICBjb25zdCBiYXNlWSA9IHRoaXMuZ2V0QWN0aXZlQmFzZWxpbmVZKCk7XG5cbiAgICAgIGlmIChkaXN0VG9TdHJpa2VyIDw9IHN0cmlrZXIucmFkaXVzICogMi42KSB7XG4gICAgICAgIC8vIFRvdWNoaW5nIHRoZSBzdHJpa2VyIGl0c2VsZjogZGVjaWRlIHNsaWRlIHZzIGFpbSBkeW5hbWljYWxseSBvbiBtb3ZlbWVudCFcbiAgICAgICAgdGhpcy5hY3RpdmVQb2ludGVySWQgPSBlLnBvaW50ZXJJZDtcbiAgICAgICAgdGhpcy5kcmFnU3RhcnRCb2FyZCA9IHsgeDogcHQueCwgeTogcHQueSB9O1xuICAgICAgICB0aGlzLmRyYWdNb2RlID0gJ3BlbmRpbmcnO1xuICAgICAgICB0aGlzLmNhbnZhcy5zZXRQb2ludGVyQ2FwdHVyZShlLnBvaW50ZXJJZCk7XG4gICAgICB9IGVsc2UgaWYgKFxuICAgICAgICBNYXRoLmFicyhwdC55IC0gYmFzZVkpIDw9IDAuMDg1ICYmXG4gICAgICAgIHB0LnggPj0gdGhpcy53b3JsZC5jZmcuYmFzZWxpbmVNaW5YIC0gMC4wNyAmJlxuICAgICAgICBwdC54IDw9IHRoaXMud29ybGQuY2ZnLmJhc2VsaW5lTWF4WCArIDAuMDdcbiAgICAgICkge1xuICAgICAgICAvLyBEaXJlY3QgdG91Y2gvZHJhZyBhbnl3aGVyZSBhbG9uZyB0aGUgYWN0aXZlIGJhc2VsaW5lIHRvIHBvc2l0aW9uIHN0cmlrZXJcbiAgICAgICAgdGhpcy5hY3RpdmVQb2ludGVySWQgPSBlLnBvaW50ZXJJZDtcbiAgICAgICAgdGhpcy5kcmFnTW9kZSA9ICdzbGlkZSc7XG4gICAgICAgIHRoaXMuY2FudmFzLnNldFBvaW50ZXJDYXB0dXJlKGUucG9pbnRlcklkKTtcbiAgICAgICAgdGhpcy5zZXRTdHJpa2VyUG9zaXRpb24ocHQueCwgdHJ1ZSk7XG4gICAgICB9XG4gICAgfSk7XG5cbiAgICB0aGlzLmNhbnZhcy5hZGRFdmVudExpc3RlbmVyKCdwb2ludGVybW92ZScsIChlKSA9PiB7XG4gICAgICBpZiAoZS5wb2ludGVySWQgIT09IHRoaXMuYWN0aXZlUG9pbnRlcklkKSByZXR1cm47XG4gICAgICBjb25zdCBwdCA9IHRoaXMucmVuZGVyZXIuY2xpZW50VG9Cb2FyZChlLmNsaWVudFgsIGUuY2xpZW50WSk7XG4gICAgICBjb25zdCBzdHJpa2VyID0gdGhpcy53b3JsZC5nZXRTdHJpa2VyKCk7XG4gICAgICBpZiAoIXN0cmlrZXIpIHJldHVybjtcblxuICAgICAgaWYgKHRoaXMuZHJhZ01vZGUgPT09ICdwZW5kaW5nJykge1xuICAgICAgICBjb25zdCBkeCA9IHB0LnggLSB0aGlzLmRyYWdTdGFydEJvYXJkLng7XG4gICAgICAgIGNvbnN0IGR5ID0gcHQueSAtIHRoaXMuZHJhZ1N0YXJ0Qm9hcmQueTtcbiAgICAgICAgY29uc3QgZGlzdCA9IE1hdGguaHlwb3QoZHgsIGR5KTtcbiAgICAgICAgaWYgKGRpc3QgPCAwLjAxMSkgcmV0dXJuO1xuXG4gICAgICAgIGNvbnN0IHBsYWNlbWVudE9rID0gaXNTdHJpa2VyUGxhY2VtZW50VmFsaWQoXG4gICAgICAgICAgdGhpcy53b3JsZC5waWVjZXMsXG4gICAgICAgICAgc3RyaWtlci54LFxuICAgICAgICAgIHN0cmlrZXIueSxcbiAgICAgICAgICB0aGlzLndvcmxkLmNmZ1xuICAgICAgICApO1xuXG4gICAgICAgIC8vIElmIG1vdmluZyBwcmVkb21pbmFudGx5IGhvcml6b250YWxseSBhbG9uZyB0aGUgYmFzZWxpbmUgKG9yIHN0cmlrZXIgaXMgYmxvY2tlZCksIGVudGVyIFNMSURFIG1vZGUhXG4gICAgICAgIGlmICghcGxhY2VtZW50T2sgfHwgKE1hdGguYWJzKGR5KSA8IDAuMDMyICYmIE1hdGguYWJzKGR4KSA+IE1hdGguYWJzKGR5KSAqIDEuMTgpKSB7XG4gICAgICAgICAgdGhpcy5kcmFnTW9kZSA9ICdzbGlkZSc7XG4gICAgICAgICAgdGhpcy5zZXRTdHJpa2VyUG9zaXRpb24ocHQueCwgdHJ1ZSk7XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgdGhpcy5kcmFnTW9kZSA9ICdhaW0nO1xuICAgICAgICAgIHRoaXMudXBkYXRlQWltRnJvbVBvaW50KHB0LngsIHB0LnkpO1xuICAgICAgICB9XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cblxuICAgICAgaWYgKHRoaXMuZHJhZ01vZGUgPT09ICdzbGlkZScpIHtcbiAgICAgICAgdGhpcy5zZXRTdHJpa2VyUG9zaXRpb24ocHQueCwgdHJ1ZSk7XG4gICAgICB9IGVsc2UgaWYgKHRoaXMuZHJhZ01vZGUgPT09ICdhaW0nKSB7XG4gICAgICAgIHRoaXMudXBkYXRlQWltRnJvbVBvaW50KHB0LngsIHB0LnkpO1xuICAgICAgfVxuICAgIH0pO1xuXG4gICAgY29uc3QgZW5kRHJhZyA9IChlOiBQb2ludGVyRXZlbnQpID0+IHtcbiAgICAgIGlmIChlLnBvaW50ZXJJZCAhPT0gdGhpcy5hY3RpdmVQb2ludGVySWQpIHJldHVybjtcbiAgICAgIGlmICh0aGlzLmRyYWdNb2RlID09PSAnYWltJykge1xuICAgICAgICBpZiAodGhpcy5haW0udmFsaWQpIHtcbiAgICAgICAgICB0aGlzLmZpcmVTdHJpa2VyKHRoaXMuYWltLmFuZ2xlLCB0aGlzLmFpbS5wb3dlciwgdHJ1ZSk7XG4gICAgICAgIH1cbiAgICAgICAgdGhpcy5haW0uZHJhZ2dpbmcgPSBmYWxzZTtcbiAgICAgICAgdGhpcy5haW0udmFsaWQgPSBmYWxzZTtcbiAgICAgICAgdGhpcy5haW0ucG93ZXIgPSAwO1xuICAgICAgICB0aGlzLnBvd2VyRmlsbC5zdHlsZS5oZWlnaHQgPSAnMCUnO1xuICAgICAgfVxuICAgICAgdGhpcy5kcmFnTW9kZSA9ICdub25lJztcbiAgICAgIHRoaXMuYWN0aXZlUG9pbnRlcklkID0gbnVsbDtcbiAgICAgIHRyeSB7XG4gICAgICAgIHRoaXMuY2FudmFzLnJlbGVhc2VQb2ludGVyQ2FwdHVyZShlLnBvaW50ZXJJZCk7XG4gICAgICB9IGNhdGNoIHtcbiAgICAgICAgLy8gaWdub3JlXG4gICAgICB9XG4gICAgfTtcblxuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJ1cCcsIGVuZERyYWcpO1xuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJjYW5jZWwnLCBlbmREcmFnKTtcblxuICAgIC8vIE9wdGlvbmFsIGRlc2t0b3Aga2V5Ym9hcmQgYWNjZXNzaWJpbGl0eSAoTGVmdC9SaWdodC9BL0QgdG8gcG9zaXRpb24gc3RyaWtlciwgU3BhY2UgdG8gZmxpY2spXG4gICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ2tleWRvd24nLCAoZSkgPT4ge1xuICAgICAgaWYgKCF0aGlzLmNhbkxvY2FsUGxheWVyQWN0KCkpIHJldHVybjtcbiAgICAgIGlmICgoZS50YXJnZXQgYXMgSFRNTEVsZW1lbnQpPy50YWdOYW1lID09PSAnSU5QVVQnKSByZXR1cm47XG4gICAgICBjb25zdCBzdHJpa2VyID0gdGhpcy53b3JsZC5nZXRTdHJpa2VyKCk7XG4gICAgICBpZiAoIXN0cmlrZXIgfHwgIXN0cmlrZXIuYWN0aXZlKSByZXR1cm47XG5cbiAgICAgIGlmIChlLmtleSA9PT0gJ0Fycm93TGVmdCcgfHwgZS5rZXkgPT09ICdhJyB8fCBlLmtleSA9PT0gJ0EnKSB7XG4gICAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgICAgdGhpcy5zZXRTdHJpa2VyUG9zaXRpb24oc3RyaWtlci54IC0gMC4wMzUsIHRydWUpO1xuICAgICAgfSBlbHNlIGlmIChlLmtleSA9PT0gJ0Fycm93UmlnaHQnIHx8IGUua2V5ID09PSAnZCcgfHwgZS5rZXkgPT09ICdEJykge1xuICAgICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICAgIHRoaXMuc2V0U3RyaWtlclBvc2l0aW9uKHN0cmlrZXIueCArIDAuMDM1LCB0cnVlKTtcbiAgICAgIH0gZWxzZSBpZiAoZS5rZXkgPT09ICcgJyB8fCBlLmtleSA9PT0gJ0VudGVyJykge1xuICAgICAgICBlLnByZXZlbnREZWZhdWx0KCk7XG4gICAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgICAgY29uc3QgZGlyID0gdGhpcy5ydWxlcy5hY3RpdmVQbGF5ZXIgPT09IDEgPyAtTWF0aC5QSSAvIDIgOiBNYXRoLlBJIC8gMjtcbiAgICAgICAgdGhpcy5maXJlU3RyaWtlcihkaXIsIDAuNzgsIHRydWUpO1xuICAgICAgfVxuICAgIH0pO1xuICB9XG5cbiAgcHJpdmF0ZSBnZXRBY3RpdmVCYXNlbGluZVkoKTogbnVtYmVyIHtcbiAgICByZXR1cm4gdGhpcy5ydWxlcy5hY3RpdmVQbGF5ZXIgPT09IDFcbiAgICAgID8gdGhpcy53b3JsZC5jZmcuYmFzZWxpbmVZMVxuICAgICAgOiB0aGlzLndvcmxkLmNmZy5iYXNlbGluZVkyO1xuICB9XG5cbiAgcHJpdmF0ZSBzZXRTdHJpa2VyUG9zaXRpb24ocmF3WDogbnVtYmVyLCBicm9hZGNhc3QgPSBmYWxzZSk6IHZvaWQge1xuICAgIGNvbnN0IHN0cmlrZXIgPSB0aGlzLndvcmxkLmdldFN0cmlrZXIoKTtcbiAgICBpZiAoIXN0cmlrZXIpIHJldHVybjtcbiAgICBjb25zdCBjZmcgPSB0aGlzLndvcmxkLmNmZztcbiAgICBjb25zdCB4ID0gTWF0aC5tYXgoY2ZnLmJhc2VsaW5lTWluWCwgTWF0aC5taW4oY2ZnLmJhc2VsaW5lTWF4WCwgcmF3WCkpO1xuICAgIHN0cmlrZXIueCA9IHg7XG4gICAgc3RyaWtlci55ID0gdGhpcy5nZXRBY3RpdmVCYXNlbGluZVkoKTtcbiAgICBzdHJpa2VyLnZ4ID0gMDtcbiAgICBzdHJpa2VyLnZ5ID0gMDtcbiAgICBzdHJpa2VyLmFjdGl2ZSA9IHRydWU7XG4gICAgc3RyaWtlci5wb2NrZXRpbmcgPSBudWxsO1xuXG4gICAgaWYgKGJyb2FkY2FzdCkge1xuICAgICAgY29uc3Qgbm93ID0gcGVyZm9ybWFuY2Uubm93KCk7XG4gICAgICBpZiAobm93IC0gdGhpcy5sYXN0U3RyaWtlclNlbmRNcyA+IDQ1KSB7XG4gICAgICAgIHRoaXMubGFzdFN0cmlrZXJTZW5kTXMgPSBub3c7XG4gICAgICAgIHRoaXMubmV0LnNlbmRTdHJpa2VyTW92ZSh4KTtcbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHVwZGF0ZUFpbUZyb21Qb2ludChweDogbnVtYmVyLCBweTogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3Qgc3RyaWtlciA9IHRoaXMud29ybGQuZ2V0U3RyaWtlcigpO1xuICAgIGlmICghc3RyaWtlcikgcmV0dXJuO1xuICAgIGNvbnN0IGR4ID0gc3RyaWtlci54IC0gcHg7XG4gICAgY29uc3QgZHkgPSBzdHJpa2VyLnkgLSBweTtcbiAgICBjb25zdCBkaXN0ID0gTWF0aC5oeXBvdChkeCwgZHkpO1xuICAgIGNvbnN0IG1heFB1bGwgPSB0aGlzLndvcmxkLmNmZy5tYXhQdWxsRGlzdDtcbiAgICBjb25zdCBjbGFtcGVkRGlzdCA9IE1hdGgubWluKGRpc3QsIG1heFB1bGwpO1xuXG4gICAgY29uc3QgYW5nbGUgPSBkaXN0ID4gMWUtNSA/IE1hdGguYXRhbjIoZHksIGR4KSA6IC1NYXRoLlBJIC8gMjtcbiAgICBjb25zdCBwb3dlciA9IE1hdGgubWluKDEsIGNsYW1wZWREaXN0IC8gbWF4UHVsbCk7XG4gICAgY29uc3QgdmFsaWQgPSBkaXN0ID49IHRoaXMud29ybGQuY2ZnLm1pblB1bGxEaXN0O1xuXG4gICAgdGhpcy5haW0gPSB7XG4gICAgICBkcmFnZ2luZzogdHJ1ZSxcbiAgICAgIHB1bGxYOiBzdHJpa2VyLnggLSBNYXRoLmNvcyhhbmdsZSkgKiBjbGFtcGVkRGlzdCxcbiAgICAgIHB1bGxZOiBzdHJpa2VyLnkgLSBNYXRoLnNpbihhbmdsZSkgKiBjbGFtcGVkRGlzdCxcbiAgICAgIGFuZ2xlLFxuICAgICAgcG93ZXIsXG4gICAgICB2YWxpZCxcbiAgICB9O1xuICAgIHRoaXMucG93ZXJGaWxsLnN0eWxlLmhlaWdodCA9IGAke01hdGgucm91bmQoKHZhbGlkID8gcG93ZXIgOiAwKSAqIDEwMCl9JWA7XG4gIH1cblxuICBwdWJsaWMgZmlyZVN0cmlrZXIoYW5nbGVSYWQ6IG51bWJlciwgcG93ZXIwMTogbnVtYmVyLCBicm9hZGNhc3QgPSBmYWxzZSk6IGJvb2xlYW4ge1xuICAgIGlmICh0aGlzLnVpU2NyZWVuICE9PSAncGxheWluZycgfHwgdGhpcy5waGFzZSAhPT0gJ2FpbWluZycpIHJldHVybiBmYWxzZTtcbiAgICBjb25zdCBzdHJpa2VyID0gdGhpcy53b3JsZC5nZXRTdHJpa2VyKCk7XG4gICAgaWYgKCFzdHJpa2VyIHx8ICFzdHJpa2VyLmFjdGl2ZSkgcmV0dXJuIGZhbHNlO1xuICAgIGlmICghaXNTdHJpa2VyUGxhY2VtZW50VmFsaWQodGhpcy53b3JsZC5waWVjZXMsIHN0cmlrZXIueCwgc3RyaWtlci55LCB0aGlzLndvcmxkLmNmZykpIHtcbiAgICAgIHJldHVybiBmYWxzZTtcbiAgICB9XG5cbiAgICBjb25zdCBzdHJpa2VyRGVmID0gZ2V0U3RyaWtlckRlZih0aGlzLnNldHRpbmdzLnByb2ZpbGUuc3RyaWtlclNraW4pO1xuICAgIGNvbnN0IHAgPSBNYXRoLm1heCgwLjA4LCBNYXRoLm1pbigxLCBwb3dlcjAxKSk7XG4gICAgY29uc3Qgc3BlZWQgPVxuICAgICAgdGhpcy53b3JsZC5jZmcubWF4U3RyaWtlclNwZWVkICpcbiAgICAgIHN0cmlrZXJEZWYucG93ZXJNdWx0ICpcbiAgICAgICgwLjE0ICsgMC44NiAqIE1hdGgucG93KHAsIDEuMTgpKTtcbiAgICBzdHJpa2VyLnZ4ID0gTWF0aC5jb3MoYW5nbGVSYWQpICogc3BlZWQ7XG4gICAgc3RyaWtlci52eSA9IE1hdGguc2luKGFuZ2xlUmFkKSAqIHNwZWVkO1xuICAgIHN0cmlrZXIuYW5nVmVsID0gKE1hdGgucmFuZG9tKCkgLSAwLjUpICogNCAqIHAgKiBzdHJpa2VyRGVmLnNwaW5NdWx0O1xuXG4gICAgdGhpcy5wb2NrZXRlZFRoaXNTaG90ID0gW107XG4gICAgdGhpcy5waGFzZSA9ICdtb3ZpbmcnO1xuICAgIHRoaXMuc2V0dGxlVGltZXIgPSAwO1xuICAgIHRoaXMucG93ZXJGaWxsLnN0eWxlLmhlaWdodCA9ICcwJSc7XG4gICAgdGhpcy50dXJuU2VxKys7XG5cbiAgICBpZiAoYnJvYWRjYXN0ICYmICh0aGlzLm1hdGNoVHlwZSA9PT0gJ29ubGluZScgfHwgdGhpcy5tYXRjaFR5cGUgPT09ICdmcmllbmRzJykpIHtcbiAgICAgIHRoaXMubmV0LnNlbmRTaG90KHtcbiAgICAgICAgc3RyaWtlclg6IHN0cmlrZXIueCxcbiAgICAgICAgYW5nbGU6IGFuZ2xlUmFkLFxuICAgICAgICBwb3dlcjogcCxcbiAgICAgICAgdHVyblNlcTogdGhpcy50dXJuU2VxLFxuICAgICAgICBzZW5kZXI6IHRoaXMucnVsZXMuYWN0aXZlUGxheWVyLFxuICAgICAgfSk7XG4gICAgfVxuXG4gICAgdGhpcy5hdWRpby5wbGF5RmxpY2socCk7XG4gICAgdGhpcy5yZW5kZXJlci5zcGF3bkNvbGxpc2lvblBhcnRpY2xlcyhzdHJpa2VyLngsIHN0cmlrZXIueSwgc3BlZWQgKiAwLjQ1LCAnY3VzaGlvbicpO1xuICAgIHRoaXMudXBkYXRlSFVEKCk7XG4gICAgcmV0dXJuIHRydWU7XG4gIH1cblxuICBwcml2YXRlIGFwcGx5UmVtb3RlU2hvdChzaG90OiBTaG90UGFja2V0KTogdm9pZCB7XG4gICAgaWYgKHRoaXMudWlTY3JlZW4gIT09ICdwbGF5aW5nJyB8fCB0aGlzLnBoYXNlICE9PSAnYWltaW5nJykgcmV0dXJuO1xuICAgIHRoaXMuc2V0U3RyaWtlclBvc2l0aW9uKHNob3Quc3RyaWtlclgsIGZhbHNlKTtcbiAgICB0aGlzLmZpcmVTdHJpa2VyKHNob3QuYW5nbGUsIHNob3QucG93ZXIsIGZhbHNlKTtcbiAgfVxuXG4gIHByaXZhdGUgYXBwbHlTdGF0ZVN5bmMoc3luYzogU3RhdGVTeW5jUGFja2V0KTogdm9pZCB7XG4gICAgaWYgKHRoaXMudWlTY3JlZW4gIT09ICdwbGF5aW5nJykgcmV0dXJuO1xuICAgIC8vIFJlY29uY2lsZSBwaWVjZSBwb3NpdGlvbnMgJiBydWxlcyBhZnRlciByZW1vdGUgdHVybiBzZXR0bGVzXG4gICAgZm9yIChjb25zdCBzcCBvZiBzeW5jLnBpZWNlcykge1xuICAgICAgY29uc3QgbG9jYWwgPSB0aGlzLndvcmxkLnBpZWNlcy5maW5kKChwKSA9PiBwLmlkID09PSBzcC5pZCk7XG4gICAgICBpZiAobG9jYWwpIHtcbiAgICAgICAgbG9jYWwueCA9IHNwLng7XG4gICAgICAgIGxvY2FsLnkgPSBzcC55O1xuICAgICAgICBsb2NhbC52eCA9IDA7XG4gICAgICAgIGxvY2FsLnZ5ID0gMDtcbiAgICAgICAgbG9jYWwuYWN0aXZlID0gc3AuYWN0aXZlO1xuICAgICAgICBsb2NhbC5wb2NrZXRpbmcgPSBudWxsO1xuICAgICAgfVxuICAgIH1cbiAgICB0aGlzLnJ1bGVzID0geyAuLi5zeW5jLnJ1bGVzIH07XG4gICAgdGhpcy51cGRhdGVIVUQoKTtcbiAgfVxuXG4gIHB1YmxpYyBzdGFydE1hdGNoKG1vZGU6IEdhbWVNb2RlLCBtYXRjaFR5cGU6IE1hdGNoVHlwZSA9IHRoaXMubWF0Y2hUeXBlKTogdm9pZCB7XG4gICAgdGhpcy5zZWxlY3RlZE1vZGUgPSBtb2RlO1xuICAgIHRoaXMubWF0Y2hUeXBlID0gbWF0Y2hUeXBlO1xuICAgIHRoaXMucnVsZXMgPSBjcmVhdGVJbml0aWFsUnVsZXNTdGF0ZShtb2RlKTtcbiAgICB0aGlzLndvcmxkLnJlc2V0UmFjaygpO1xuICAgIHRoaXMucGhhc2UgPSAnYWltaW5nJztcbiAgICB0aGlzLnBvY2tldGVkVGhpc1Nob3QgPSBbXTtcbiAgICB0aGlzLmFjY3VtdWxhdG9yID0gMDtcbiAgICB0aGlzLnNldHRsZVRpbWVyID0gMDtcbiAgICB0aGlzLnR1cm5TZXEgPSAwO1xuICAgIHRoaXMudHVyblRpbWVyID0gdGhpcy50dXJuRHVyYXRpb247XG4gICAgdGhpcy5haVBlbmRpbmdQbGFuID0gbnVsbDtcbiAgICB0aGlzLnBvd2VyRmlsbC5zdHlsZS5oZWlnaHQgPSAnMCUnO1xuICAgIHRoaXMuY2xlYXJDaGF0QnViYmxlcygpO1xuXG4gICAgLy8gQWN0aXZhdGUgV2ViUlRDIHZvaWNlIHNlc3Npb24gb25seSBmb3IgbGl2ZSBodW1hbiBtdWx0aXBsYXllclxuICAgIGNvbnN0IGlzSHVtYW5NcCA9XG4gICAgICAobWF0Y2hUeXBlID09PSAnb25saW5lJyB8fCBtYXRjaFR5cGUgPT09ICdmcmllbmRzJykgJiZcbiAgICAgIHRoaXMubmV0LmNvbm5lY3RlZCAmJlxuICAgICAgIXRoaXMubmV0Lm9wcG9uZW50SXNCb3Q7XG4gICAgaWYgKGlzSHVtYW5NcCkge1xuICAgICAgdGhpcy52b2ljZS5zZXRTZXNzaW9uQWN0aXZlKHRydWUsIHRoaXMubmV0LmxvY2FsUGxheWVyID09PSAxKTtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy52b2ljZS5zdG9wKCk7XG4gICAgfVxuXG4gICAgY29uc3QgcmVtYXRjaEJ0biA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tcmVtYXRjaCcpO1xuICAgIGlmIChyZW1hdGNoQnRuKSByZW1hdGNoQnRuLnRleHRDb250ZW50ID0gJ1x1MjFCQiBSRU1BVENIISc7XG5cbiAgICB0aGlzLnByYWN0aWNlQmFyLmNsYXNzTGlzdC50b2dnbGUoJ3Zpc2libGUnLCBtb2RlID09PSAncHJhY3RpY2UnKTtcbiAgICB0aGlzLnNob3dTY3JlZW4oJ3BsYXlpbmcnKTtcbiAgICB0aGlzLnJlc2V0U3RyaWtlckZvckFjdGl2ZVBsYXllcigpO1xuICAgIHRoaXMudXBkYXRlSFVEKCk7XG4gICAgdGhpcy5zaG93QmFubmVyKHRoaXMucnVsZXMubGFzdEJhbm5lciwgdGhpcy5ydWxlcy5sYXN0QmFubmVyVG9uZSk7XG4gICAgdGhpcy5zY2hlZHVsZUFpSWZOZWVkZWQoKTtcbiAgfVxuXG4gIHB1YmxpYyBsb2FkVGVzdFNjZW5hcmlvKG5hbWU6ICdkaXJlY3QnIHwgJ2dsYW5jaW5nJyB8ICdicmVhaycgfCAnYmFuaycgfCAnZ3JhemUnKTogdm9pZCB7XG4gICAgaWYgKHRoaXMudWlTY3JlZW4gIT09ICdwbGF5aW5nJykge1xuICAgICAgdGhpcy5zdGFydE1hdGNoKCdwcmFjdGljZScsICdwcmFjdGljZScpO1xuICAgIH1cbiAgICB0aGlzLndvcmxkLmxvYWRUZXN0U2NlbmFyaW8obmFtZSk7XG4gICAgdGhpcy5waGFzZSA9ICdhaW1pbmcnO1xuICAgIHRoaXMucG9ja2V0ZWRUaGlzU2hvdCA9IFtdO1xuICAgIHRoaXMucmVzZXRTdHJpa2VyRm9yQWN0aXZlUGxheWVyKCk7XG4gICAgdGhpcy51cGRhdGVIVUQoKTtcbiAgICBjb25zdCBsYWJlbHM6IFJlY29yZDx0eXBlb2YgbmFtZSwgc3RyaW5nPiA9IHtcbiAgICAgIGJyZWFrOiAnTG9hZGVkOiBUcmFkaXRpb25hbCAxOS1Db2luIFJhY2snLFxuICAgICAgZGlyZWN0OiAnVGVzdDogRGlyZWN0IEhlYWQtT24gTW9tZW50dW0gVHJhbnNmZXInLFxuICAgICAgZ2xhbmNpbmc6ICdUZXN0OiAzNVx1MDBCMCBHbGFuY2luZyBDdXQgU2hvdCcsXG4gICAgICBiYW5rOiAnVGVzdDogQ3VzaGlvbiBSZWJvdW5kIEJhbmsgU2hvdCcsXG4gICAgICBncmF6ZTogJ1Rlc3Q6IFBvY2tldCBFZGdlIHZzIENsZWFuIENhcHR1cmUnLFxuICAgIH07XG4gICAgdGhpcy5zaG93QmFubmVyKGxhYmVsc1tuYW1lXSwgJ2luZm8nKTtcbiAgfVxuXG4gIHByaXZhdGUgcmVzZXRTdHJpa2VyRm9yQWN0aXZlUGxheWVyKCk6IHZvaWQge1xuICAgIGNvbnN0IGJhc2VZID0gdGhpcy5nZXRBY3RpdmVCYXNlbGluZVkoKTtcbiAgICBjb25zdCBsZWdhbFggPSBmaW5kTGVnYWxTdHJpa2VyWCh0aGlzLndvcmxkLnBpZWNlcywgYmFzZVksIDAuNSwgdGhpcy53b3JsZC5jZmcpO1xuICAgIHRoaXMuc2V0U3RyaWtlclBvc2l0aW9uKGxlZ2FsWCwgZmFsc2UpO1xuICAgIHRoaXMudHVyblRpbWVyID0gdGhpcy50dXJuRHVyYXRpb247XG4gIH1cblxuICBwcml2YXRlIGlzQWlUdXJuKCk6IGJvb2xlYW4ge1xuICAgIGlmICh0aGlzLnVpU2NyZWVuICE9PSAncGxheWluZycgfHwgdGhpcy5waGFzZSAhPT0gJ2FpbWluZycpIHJldHVybiBmYWxzZTtcbiAgICBpZiAodGhpcy5tYXRjaFR5cGUgPT09ICdhaScgJiYgdGhpcy5ydWxlcy5hY3RpdmVQbGF5ZXIgPT09IDIpIHJldHVybiB0cnVlO1xuICAgIGlmICh0aGlzLm1hdGNoVHlwZSA9PT0gJ29ubGluZScgJiYgdGhpcy5uZXQub3Bwb25lbnRJc0JvdCAmJiB0aGlzLnJ1bGVzLmFjdGl2ZVBsYXllciA9PT0gMikge1xuICAgICAgcmV0dXJuIHRydWU7XG4gICAgfVxuICAgIHJldHVybiBmYWxzZTtcbiAgfVxuXG4gIHByaXZhdGUgc2NoZWR1bGVBaUlmTmVlZGVkKCk6IHZvaWQge1xuICAgIGlmICghdGhpcy5pc0FpVHVybigpKSB7XG4gICAgICB0aGlzLmFpUGVuZGluZ1BsYW4gPSBudWxsO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBjb25zdCBzdHJpa2VyID0gdGhpcy53b3JsZC5nZXRTdHJpa2VyKCk7XG4gICAgdGhpcy5haVNsaWRlU3RhcnRYID0gc3RyaWtlcj8ueCA/PyAwLjU7XG4gICAgdGhpcy5haVNsaWRlUHJvZ3Jlc3MgPSAwO1xuICAgIHRoaXMuYWlUaGlua1RpbWVyID0gMC43NSArIE1hdGgucmFuZG9tKCkgKiAwLjU1O1xuICAgIHRoaXMuYWlQZW5kaW5nUGxhbiA9IGNvbXB1dGVBaVNob3QoXG4gICAgICB0aGlzLndvcmxkLFxuICAgICAgdGhpcy5ydWxlcyxcbiAgICAgIHRoaXMucnVsZXMuYWN0aXZlUGxheWVyLFxuICAgICAgdGhpcy5tYXRjaFR5cGUgPT09ICdvbmxpbmUnID8gMC44IDogMC43NFxuICAgICk7XG4gIH1cblxuICBwcml2YXRlIHN0ZXBTaW11bGF0aW9uKGR0OiBudW1iZXIpOiB2b2lkIHtcbiAgICAvLyBEcml2ZSBtYXRjaG1ha2luZyBmb3VuZCBjb3VudGRvd24gZGV0ZXJtaW5pc3RpY2FsbHlcbiAgICBpZiAodGhpcy51aVNjcmVlbiA9PT0gJ21hdGNobWFraW5nJyAmJiB0aGlzLm1tRm91bmRQZW5kaW5nKSB7XG4gICAgICB0aGlzLm1tQ291bnRkb3duIC09IGR0O1xuICAgICAgaWYgKHRoaXMubW1Db3VudGRvd24gPD0gMCkge1xuICAgICAgICB0aGlzLm1tRm91bmRQZW5kaW5nID0gZmFsc2U7XG4gICAgICAgIHRoaXMuc3RhcnRNYXRjaCh0aGlzLnNlbGVjdGVkTW9kZSwgJ29ubGluZScpO1xuICAgICAgfVxuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIC8vIFR1cm4gdGltZXIgaW4gT25saW5lIC8gRnJpZW5kcyAvIEFJIG1vZGVzXG4gICAgaWYgKFxuICAgICAgdGhpcy51aVNjcmVlbiA9PT0gJ3BsYXlpbmcnICYmXG4gICAgICB0aGlzLnBoYXNlID09PSAnYWltaW5nJyAmJlxuICAgICAgKHRoaXMubWF0Y2hUeXBlID09PSAnb25saW5lJyB8fCB0aGlzLm1hdGNoVHlwZSA9PT0gJ2ZyaWVuZHMnIHx8IHRoaXMubWF0Y2hUeXBlID09PSAnYWknKVxuICAgICkge1xuICAgICAgdGhpcy50dXJuVGltZXIgPSBNYXRoLm1heCgwLCB0aGlzLnR1cm5UaW1lciAtIGR0KTtcbiAgICAgIHRoaXMudXBkYXRlVGltZXJVSSgpO1xuICAgICAgaWYgKHRoaXMudHVyblRpbWVyIDw9IDAgJiYgdGhpcy5jYW5Mb2NhbFBsYXllckFjdCgpKSB7XG4gICAgICAgIC8vIEF1dG8tc3dpdGNoIHR1cm4gb24gdGltZW91dFxuICAgICAgICB0aGlzLnJ1bGVzLmFjdGl2ZVBsYXllciA9IHRoaXMucnVsZXMuYWN0aXZlUGxheWVyID09PSAxID8gMiA6IDE7XG4gICAgICAgIHRoaXMucmVzZXRTdHJpa2VyRm9yQWN0aXZlUGxheWVyKCk7XG4gICAgICAgIHRoaXMuc2hvd0Jhbm5lcignVGltZSB1cCEgVHVybiBzd2l0Y2hlZC4nLCAnZm91bCcpO1xuICAgICAgICB0aGlzLnVwZGF0ZUhVRCgpO1xuICAgICAgICB0aGlzLnNjaGVkdWxlQWlJZk5lZWRlZCgpO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIEFJIHNtb290aCBzdHJpa2VyIHNsaWRlICYgc2hvdCBleGVjdXRpb25cbiAgICBpZiAodGhpcy5pc0FpVHVybigpICYmIHRoaXMuYWlQZW5kaW5nUGxhbikge1xuICAgICAgdGhpcy5haVNsaWRlUHJvZ3Jlc3MgPSBNYXRoLm1pbigxLCB0aGlzLmFpU2xpZGVQcm9ncmVzcyArIGR0ICogMS45KTtcbiAgICAgIGNvbnN0IGVhc2UgPSAxIC0gTWF0aC5wb3coMSAtIHRoaXMuYWlTbGlkZVByb2dyZXNzLCAzKTtcbiAgICAgIGNvbnN0IGN1clggPSB0aGlzLmFpU2xpZGVTdGFydFggKyAodGhpcy5haVBlbmRpbmdQbGFuLnN0cmlrZXJYIC0gdGhpcy5haVNsaWRlU3RhcnRYKSAqIGVhc2U7XG4gICAgICB0aGlzLnNldFN0cmlrZXJQb3NpdGlvbihjdXJYLCBmYWxzZSk7XG5cbiAgICAgIHRoaXMuYWlUaGlua1RpbWVyIC09IGR0O1xuICAgICAgaWYgKHRoaXMuYWlUaGlua1RpbWVyIDw9IDAgJiYgdGhpcy5haVNsaWRlUHJvZ3Jlc3MgPj0gMSkge1xuICAgICAgICBjb25zdCBwbGFuID0gdGhpcy5haVBlbmRpbmdQbGFuO1xuICAgICAgICB0aGlzLmFpUGVuZGluZ1BsYW4gPSBudWxsO1xuICAgICAgICB0aGlzLmZpcmVTdHJpa2VyKHBsYW4uYW5nbGUsIHBsYW4ucG93ZXIsIGZhbHNlKTtcbiAgICAgIH1cbiAgICB9XG5cbiAgICBjb25zdCBmaXhlZER0ID0gdGhpcy53b3JsZC5jZmcuZml4ZWREdDtcbiAgICB0aGlzLmFjY3VtdWxhdG9yID0gTWF0aC5taW4odGhpcy5hY2N1bXVsYXRvciArIGR0LCAwLjEpO1xuXG4gICAgd2hpbGUgKHRoaXMuYWNjdW11bGF0b3IgPj0gZml4ZWREdCkge1xuICAgICAgdGhpcy5hY2N1bXVsYXRvciAtPSBmaXhlZER0O1xuXG4gICAgICBpZiAodGhpcy51aVNjcmVlbiA9PT0gJ3BsYXlpbmcnICYmICh0aGlzLnBoYXNlID09PSAnbW92aW5nJyB8fCB0aGlzLnBoYXNlID09PSAnc2V0dGxpbmcnKSkge1xuICAgICAgICBjb25zdCBldmVudHMgPSB0aGlzLndvcmxkLnN0ZXBGaXhlZCgpO1xuICAgICAgICBmb3IgKGNvbnN0IGV2IG9mIGV2ZW50cykge1xuICAgICAgICAgIGlmIChldi50eXBlID09PSAncG9ja2V0Jykge1xuICAgICAgICAgICAgdGhpcy5wb2NrZXRlZFRoaXNTaG90LnB1c2goZXYua2luZEEpO1xuICAgICAgICAgICAgdGhpcy5hdWRpby5wbGF5UG9ja2V0KGV2LmtpbmRBKTtcbiAgICAgICAgICAgIHRoaXMucmVuZGVyZXIuc3Bhd25Qb2NrZXRDZWxlYnJhdGlvbihcbiAgICAgICAgICAgICAgZXYueCxcbiAgICAgICAgICAgICAgZXYueSxcbiAgICAgICAgICAgICAgZXYua2luZEEgPT09ICdxdWVlbicsXG4gICAgICAgICAgICAgIGV2LmtpbmRBID09PSAnc3RyaWtlcidcbiAgICAgICAgICAgICk7XG4gICAgICAgICAgfSBlbHNlIGlmIChldi50eXBlID09PSAnY29pbi1jb2luJyB8fCBldi50eXBlID09PSAnc3RyaWtlci1jb2luJykge1xuICAgICAgICAgICAgdGhpcy5hdWRpby5wbGF5Q29pbkhpdChldi5zcGVlZCwgZXYudHlwZSA9PT0gJ3N0cmlrZXItY29pbicpO1xuICAgICAgICAgICAgdGhpcy5yZW5kZXJlci5zcGF3bkNvbGxpc2lvblBhcnRpY2xlcyhldi54LCBldi55LCBldi5zcGVlZCwgZXYudHlwZSk7XG4gICAgICAgICAgfSBlbHNlIGlmIChldi50eXBlID09PSAnY3VzaGlvbicpIHtcbiAgICAgICAgICAgIHRoaXMuYXVkaW8ucGxheUN1c2hpb25IaXQoZXYuc3BlZWQpO1xuICAgICAgICAgICAgaWYgKGV2LnNwZWVkID4gMC4yNSkge1xuICAgICAgICAgICAgICB0aGlzLnJlbmRlcmVyLnNwYXduQ29sbGlzaW9uUGFydGljbGVzKGV2LngsIGV2LnksIGV2LnNwZWVkLCAnY3VzaGlvbicpO1xuICAgICAgICAgICAgfVxuICAgICAgICAgIH1cbiAgICAgICAgfVxuXG4gICAgICAgIGNvbnN0IHN0cmlrZXIgPSB0aGlzLndvcmxkLmdldFN0cmlrZXIoKTtcbiAgICAgICAgaWYgKHN0cmlrZXIgJiYgc3RyaWtlci5hY3RpdmUpIHtcbiAgICAgICAgICBjb25zdCBzcGQgPSBNYXRoLmh5cG90KHN0cmlrZXIudngsIHN0cmlrZXIudnkpO1xuICAgICAgICAgIHRoaXMucmVuZGVyZXIuZW1pdFN0cmlrZXJUcmFpbChcbiAgICAgICAgICAgIHN0cmlrZXIueCxcbiAgICAgICAgICAgIHN0cmlrZXIueSxcbiAgICAgICAgICAgIHNwZCxcbiAgICAgICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5zdHJpa2VyU2tpbixcbiAgICAgICAgICAgIGZpeGVkRHRcbiAgICAgICAgICApO1xuICAgICAgICB9XG5cbiAgICAgICAgY29uc3QgbW92aW5nID0gYXJlUGllY2VzTW92aW5nKHRoaXMud29ybGQucGllY2VzLCB0aGlzLndvcmxkLmNmZyk7XG4gICAgICAgIGlmICghbW92aW5nKSB7XG4gICAgICAgICAgdGhpcy5waGFzZSA9ICdzZXR0bGluZyc7XG4gICAgICAgICAgdGhpcy5zZXR0bGVUaW1lciArPSBmaXhlZER0O1xuICAgICAgICAgIGlmICh0aGlzLnNldHRsZVRpbWVyID49IDAuMjgpIHtcbiAgICAgICAgICAgIHRoaXMuZmluaXNoVHVybigpO1xuICAgICAgICAgIH1cbiAgICAgICAgfSBlbHNlIHtcbiAgICAgICAgICB0aGlzLnBoYXNlID0gJ21vdmluZyc7XG4gICAgICAgICAgdGhpcy5zZXR0bGVUaW1lciA9IDA7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICB0aGlzLnJlbmRlcmVyLnVwZGF0ZVBhcnRpY2xlcyhkdCk7XG4gIH1cblxuICBwcml2YXRlIGZpbmlzaFR1cm4oKTogdm9pZCB7XG4gICAgY29uc3QgcHJldlBsYXllciA9IHRoaXMucnVsZXMuYWN0aXZlUGxheWVyO1xuICAgIGNvbnN0IHJlcyA9IGV2YWx1YXRlU2hvdChcbiAgICAgIHRoaXMucnVsZXMsXG4gICAgICB0aGlzLndvcmxkLnBpZWNlcyxcbiAgICAgIHRoaXMucG9ja2V0ZWRUaGlzU2hvdCxcbiAgICAgIHRoaXMud29ybGQuY2ZnXG4gICAgKTtcbiAgICB0aGlzLnBvY2tldGVkVGhpc1Nob3QgPSBbXTtcblxuICAgIC8vIEJyb2FkY2FzdCBhdXRob3JpdGF0aXZlIHNldHRsZWQgYm9hcmQgc25hcHNob3QgaWYgd2UgdG9vayB0aGUgc2hvdCBpbiBvbmxpbmUvZnJpZW5kcyBtb2RlXG4gICAgaWYgKFxuICAgICAgKHRoaXMubWF0Y2hUeXBlID09PSAnb25saW5lJyB8fCB0aGlzLm1hdGNoVHlwZSA9PT0gJ2ZyaWVuZHMnKSAmJlxuICAgICAgIXRoaXMubmV0Lm9wcG9uZW50SXNCb3QgJiZcbiAgICAgIHByZXZQbGF5ZXIgPT09IHRoaXMubmV0LmxvY2FsUGxheWVyXG4gICAgKSB7XG4gICAgICB0aGlzLm5ldC5zZW5kU3RhdGVTeW5jKHtcbiAgICAgICAgdHVyblNlcTogdGhpcy50dXJuU2VxLFxuICAgICAgICBwaWVjZXM6IHRoaXMud29ybGQucGllY2VzLm1hcCgocCkgPT4gKHtcbiAgICAgICAgICBpZDogcC5pZCxcbiAgICAgICAgICBraW5kOiBwLmtpbmQsXG4gICAgICAgICAgeDogcC54LFxuICAgICAgICAgIHk6IHAueSxcbiAgICAgICAgICBhY3RpdmU6IHAuYWN0aXZlLFxuICAgICAgICB9KSksXG4gICAgICAgIHJ1bGVzOiB7IC4uLnRoaXMucnVsZXMgfSxcbiAgICAgIH0pO1xuICAgIH1cblxuICAgIGlmICh0aGlzLnJ1bGVzLndpbm5lcikge1xuICAgICAgdGhpcy5waGFzZSA9ICdhaW1pbmcnO1xuICAgICAgdGhpcy5hdWRpby5wbGF5VmljdG9yeSgpO1xuICAgICAgY29uc3QgbG9jYWxQbGF5ZXJJZDogUGxheWVySWQgPVxuICAgICAgICB0aGlzLm1hdGNoVHlwZSA9PT0gJ29ubGluZScgfHwgdGhpcy5tYXRjaFR5cGUgPT09ICdmcmllbmRzJyA/IHRoaXMubmV0LmxvY2FsUGxheWVyIDogMTtcbiAgICAgIGNvbnN0IGxvY2FsV29uID1cbiAgICAgICAgdGhpcy5tYXRjaFR5cGUgPT09ICdsb2NhbCdcbiAgICAgICAgICA/IHRoaXMucnVsZXMud2lubmVyID09PSAxXG4gICAgICAgICAgOiB0aGlzLnJ1bGVzLndpbm5lciA9PT0gbG9jYWxQbGF5ZXJJZDtcblxuICAgICAgY29uc3QgcXVlZW5Db3ZlcmVkQnlMb2NhbCA9XG4gICAgICAgIChsb2NhbFBsYXllcklkID09PSAxICYmIHRoaXMucnVsZXMucXVlZW5TdGF0ZSA9PT0gJ2NvdmVyZWQtcDEnKSB8fFxuICAgICAgICAobG9jYWxQbGF5ZXJJZCA9PT0gMiAmJiB0aGlzLnJ1bGVzLnF1ZWVuU3RhdGUgPT09ICdjb3ZlcmVkLXAyJyk7XG5cbiAgICAgIGNvbnN0IGNvaW5zRWFybmVkID0gbG9jYWxXb24gPyAxNTAwIDogMzUwO1xuICAgICAgY29uc3QgZ2Vtc0Vhcm5lZCA9IGxvY2FsV29uID8gKHF1ZWVuQ292ZXJlZEJ5TG9jYWwgPyA0MCA6IDMwKSA6IDEwO1xuXG4gICAgICBpZiAobG9jYWxXb24pIHtcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5wMVdpbnMrKztcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5wcm9maWxlLmNvaW5zICs9IGNvaW5zRWFybmVkO1xuICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUuZ2VtcyArPSBnZW1zRWFybmVkO1xuICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUudHJvcGhpZXMgKz0gMzU7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS54cCArPSA0NTA7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLnNldHRpbmdzLnAyV2lucysrO1xuICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUuY29pbnMgKz0gY29pbnNFYXJuZWQ7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5nZW1zICs9IGdlbXNFYXJuZWQ7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS54cCArPSAxODA7XG4gICAgICB9XG5cbiAgICAgIHdoaWxlICh0aGlzLnNldHRpbmdzLnByb2ZpbGUueHAgPj0gdGhpcy5zZXR0aW5ncy5wcm9maWxlLnhwVG9OZXh0KSB7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS54cCAtPSB0aGlzLnNldHRpbmdzLnByb2ZpbGUueHBUb05leHQ7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5sZXZlbCsrO1xuICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUueHBUb05leHQgPSBNYXRoLnJvdW5kKHRoaXMuc2V0dGluZ3MucHJvZmlsZS54cFRvTmV4dCAqIDEuMTUpO1xuICAgICAgfVxuXG4gICAgICBpZiAodGhpcy5ydWxlcy5tb2RlID09PSAnZnJlZXN0eWxlJykge1xuICAgICAgICB0aGlzLnNldHRpbmdzLmJlc3RGcmVlc3R5bGUgPSBNYXRoLm1heChcbiAgICAgICAgICB0aGlzLnNldHRpbmdzLmJlc3RGcmVlc3R5bGUsXG4gICAgICAgICAgdGhpcy5ydWxlcy5wMVNjb3JlLFxuICAgICAgICAgIHRoaXMucnVsZXMucDJTY29yZVxuICAgICAgICApO1xuICAgICAgfVxuXG4gICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgICAgdGhpcy51cGRhdGVQcm9maWxlVUkoKTtcbiAgICAgIHRoaXMuc2hvd0dhbWVPdmVyKGxvY2FsV29uLCBjb2luc0Vhcm5lZCwgZ2Vtc0Vhcm5lZCk7XG4gICAgfSBlbHNlIHtcbiAgICAgIHRoaXMucGhhc2UgPSAnYWltaW5nJztcbiAgICAgIHRoaXMucmVzZXRTdHJpa2VyRm9yQWN0aXZlUGxheWVyKCk7XG4gICAgICBpZiAodGhpcy5ydWxlcy5hY3RpdmVQbGF5ZXIgIT09IHByZXZQbGF5ZXIpIHtcbiAgICAgICAgdGhpcy5hdWRpby5wbGF5VHVyblN3aXRjaCgpO1xuICAgICAgfVxuICAgICAgdGhpcy5zaG93QmFubmVyKHJlcy5iYW5uZXIsIHJlcy5iYW5uZXJUb25lKTtcbiAgICAgIHRoaXMuc2NoZWR1bGVBaUlmTmVlZGVkKCk7XG4gICAgfVxuXG4gICAgdGhpcy51cGRhdGVIVUQoKTtcbiAgfVxuXG4gIHByaXZhdGUgc2hvd0dhbWVPdmVyKGxvY2FsV29uOiBib29sZWFuLCBjb2luc0Vhcm5lZCA9IDE1MDAsIGdlbXNFYXJuZWQgPSAzMCk6IHZvaWQge1xuICAgIC8vIENsZWFubHkgdGVhciBkb3duIHZvaWNlIGNoYXQgJiByZWxlYXNlIG1pY3JvcGhvbmUgd2hlbiBtYXRjaCBmaW5pc2hlc1xuICAgIHRoaXMudm9pY2Uuc3RvcCgpO1xuXG4gICAgY29uc3QgcCA9IHRoaXMuc2V0dGluZ3MucHJvZmlsZTtcbiAgICB0aGlzLnNldFRleHQoJ3dpbm5lci10aXRsZScsIGxvY2FsV29uID8gJ1ZJQ1RPUlkhJyA6ICdNQVRDSCBDT01QTEVURScpO1xuICAgIHRoaXMuc2V0VGV4dCgnd2lubmVyLXJlYXNvbicsIGxvY2FsV29uID8gYE1BVENIIFdPTiBcdTIwMjIgJHt0aGlzLnJ1bGVzLndpblJlYXNvbn1gIDogdGhpcy5ydWxlcy53aW5SZWFzb24pO1xuXG4gICAgY29uc3QgcDFJbWcgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZ28tcDEtYXZhdGFyJykgYXMgSFRNTEltYWdlRWxlbWVudDtcbiAgICBjb25zdCBwMkltZyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdnby1wMi1hdmF0YXInKSBhcyBIVE1MSW1hZ2VFbGVtZW50O1xuICAgIGlmIChwMUltZykgcDFJbWcuc3JjID0gcC5hdmF0YXI7XG4gICAgaWYgKHAySW1nKSBwMkltZy5zcmMgPSB0aGlzLm9wcG9uZW50SW5mby5hdmF0YXI7XG5cbiAgICB0aGlzLnNldFRleHQoJ2dvLXAxLW5hbWUnLCBwLm5hbWUpO1xuICAgIHRoaXMuc2V0VGV4dCgnZ28tcDItbmFtZScsIHRoaXMub3Bwb25lbnRJbmZvLm5hbWUpO1xuICAgIHRoaXMuc2V0VGV4dCgnZ28tcDEtbHZsJywgU3RyaW5nKHAubGV2ZWwpKTtcbiAgICB0aGlzLnNldFRleHQoJ2dvLXAyLWx2bCcsIFN0cmluZyh0aGlzLm9wcG9uZW50SW5mby5sZXZlbCkpO1xuICAgIHRoaXMuc2V0VGV4dCgnZmluYWwtcDEnLCBTdHJpbmcodGhpcy5ydWxlcy5wMVNjb3JlKSk7XG4gICAgdGhpcy5zZXRUZXh0KCdmaW5hbC1wMicsIFN0cmluZyh0aGlzLnJ1bGVzLnAyU2NvcmUpKTtcblxuICAgIHRoaXMuc2V0VGV4dCgncmV3YXJkLWNvaW5zJywgYCske2Zvcm1hdE51bShjb2luc0Vhcm5lZCl9IFx1MjYwNWApO1xuICAgIHRoaXMuc2V0VGV4dCgncmV3YXJkLWdlbXMnLCBgKyR7Z2Vtc0Vhcm5lZH0gXHUyNjY2IEdlbXMgRWFybmVkYCk7XG4gICAgdGhpcy5zZXRUZXh0KCdyZXdhcmQtdHJvcGhpZXMnLCBsb2NhbFdvbiA/ICcrMzUnIDogJys1Jyk7XG4gICAgdGhpcy5zZXRUZXh0KCdyZXdhcmQtcmFuay1zdWInLCBnZXRMZWFndWVOYW1lKHAudHJvcGhpZXMpKTtcblxuICAgIGNvbnN0IHBjdCA9IE1hdGgubWluKDEwMCwgTWF0aC5yb3VuZCgocC54cCAvIHAueHBUb05leHQpICogMTAwKSk7XG4gICAgdGhpcy5zZXRUZXh0KCdnby14cC1sdmwnLCBTdHJpbmcocC5sZXZlbCkpO1xuICAgIHRoaXMuc2V0VGV4dCgnZ28teHAtcGN0JywgYCR7cGN0fSVgKTtcbiAgICB0aGlzLnNldFRleHQoJ2dvLXhwLXRleHQnLCBgJHtmb3JtYXROdW0ocC54cCl9IC8gJHtmb3JtYXROdW0ocC54cFRvTmV4dCl9IFhQICgrJHtsb2NhbFdvbiA/IDQ1MCA6IDE4MH0gWFApYCk7XG4gICAgY29uc3QgeHBGaWxsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2dvLXhwLWZpbGwnKTtcbiAgICBpZiAoeHBGaWxsKSB4cEZpbGwuc3R5bGUud2lkdGggPSBgJHtwY3R9JWA7XG5cbiAgICB0aGlzLnNob3dTY3JlZW4oJ2dhbWVvdmVyJyk7XG4gIH1cblxuICBwcml2YXRlIHNob3dDaGF0QnViYmxlKHNlbmRlcjogUGxheWVySWQsIHRleHQ6IHN0cmluZyk6IHZvaWQge1xuICAgIGNvbnN0IGVsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoc2VuZGVyID09PSAxID8gJ2NoYXQtYnViYmxlLXAxJyA6ICdjaGF0LWJ1YmJsZS1wMicpO1xuICAgIGlmICghZWwpIHJldHVybjtcbiAgICBlbC50ZXh0Q29udGVudCA9IHRleHQ7XG4gICAgZWwuY2xhc3NMaXN0LmFkZCgnc2hvdycpO1xuICAgIHRoaXMuYXVkaW8ucGxheUNoYXRQb3AoKTtcblxuICAgIGlmICh0aGlzLmNoYXRUaW1lb3V0c1tzZW5kZXJdICE9PSBudWxsKSB7XG4gICAgICB3aW5kb3cuY2xlYXJUaW1lb3V0KHRoaXMuY2hhdFRpbWVvdXRzW3NlbmRlcl0hKTtcbiAgICB9XG4gICAgdGhpcy5jaGF0VGltZW91dHNbc2VuZGVyXSA9IHdpbmRvdy5zZXRUaW1lb3V0KCgpID0+IHtcbiAgICAgIGVsLmNsYXNzTGlzdC5yZW1vdmUoJ3Nob3cnKTtcbiAgICB9LCAyNjAwKTtcbiAgfVxuXG4gIHByaXZhdGUgc2hvd0Jhbm5lcihtc2c6IHN0cmluZywgdG9uZTogJ2luZm8nIHwgJ2dvbGQnIHwgJ2ZvdWwnIHwgJ3F1ZWVuJyk6IHZvaWQge1xuICAgIHRoaXMuZXZlbnRCYW5uZXIudGV4dENvbnRlbnQgPSBtc2c7XG4gICAgdGhpcy5ldmVudEJhbm5lci5jbGFzc05hbWUgPSBgc2hvdyB0b25lLSR7dG9uZX1gO1xuICAgIGlmICh0aGlzLmJhbm5lclRpbWVvdXQgIT09IG51bGwpIHtcbiAgICAgIHdpbmRvdy5jbGVhclRpbWVvdXQodGhpcy5iYW5uZXJUaW1lb3V0KTtcbiAgICB9XG4gICAgdGhpcy5iYW5uZXJUaW1lb3V0ID0gd2luZG93LnNldFRpbWVvdXQoKCkgPT4ge1xuICAgICAgdGhpcy5ldmVudEJhbm5lci5jbGFzc0xpc3QucmVtb3ZlKCdzaG93Jyk7XG4gICAgfSwgMjQwMCk7XG4gIH1cblxuICBwcml2YXRlIHVwZGF0ZVByb2ZpbGVVSSgpOiB2b2lkIHtcbiAgICBjb25zdCBwID0gdGhpcy5zZXR0aW5ncy5wcm9maWxlO1xuICAgIHRoaXMuc2V0VGV4dCgnaG9tZS1uYW1lJywgcC5uYW1lKTtcbiAgICB0aGlzLnNldFRleHQoJ2hvbWUtbHZsJywgU3RyaW5nKHAubGV2ZWwpKTtcbiAgICB0aGlzLnNldFRleHQoJ2hvbWUtbGVhZ3VlJywgYFx1RDgzRFx1REM1MSAke2dldExlYWd1ZU5hbWUocC50cm9waGllcyl9YCk7XG4gICAgdGhpcy5zZXRUZXh0KCdob21lLWNvaW5zJywgZm9ybWF0TnVtKHAuY29pbnMpKTtcbiAgICB0aGlzLnNldFRleHQoJ2hvbWUtZ2VtcycsIGZvcm1hdE51bShwLmdlbXMpKTtcbiAgICB0aGlzLnNldFRleHQoJ21tLWNvaW5zJywgZm9ybWF0TnVtKHAuY29pbnMpKTtcbiAgICB0aGlzLnNldFRleHQoJ21tLWdlbXMnLCBmb3JtYXROdW0ocC5nZW1zKSk7XG4gICAgdGhpcy5zZXRUZXh0KCdnYW1lLWNvaW5zJywgZm9ybWF0TnVtKHAuY29pbnMpKTtcblxuICAgIGNvbnN0IGhvbWVBdiA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdob21lLWF2YXRhcicpIGFzIEhUTUxJbWFnZUVsZW1lbnQ7XG4gICAgaWYgKGhvbWVBdikgaG9tZUF2LnNyYyA9IHAuYXZhdGFyO1xuXG4gICAgLy8gU3luYyBib3R0b20gSFVEIG1pbmktZGlzY3MgdG8gZXF1aXBwZWQgQ29pbiBTZXQgcGFsZXR0ZVxuICAgIGNvbnN0IGNEZWYgPSBnZXRDb2luU2V0RGVmKHAuY29pblNldCk7XG4gICAgY29uc3QgbXcgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbWluaS1kaXNjLXdoaXRlJyk7XG4gICAgY29uc3QgbWIgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbWluaS1kaXNjLWJsYWNrJyk7XG4gICAgY29uc3QgbXEgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbWluaS1kaXNjLXF1ZWVuJyk7XG4gICAgaWYgKG13KSB7XG4gICAgICBtdy5zdHlsZS5iYWNrZ3JvdW5kID0gYHJhZGlhbC1ncmFkaWVudChjaXJjbGUgYXQgMzUlIDMwJSwgJHtjRGVmLmxpZ2h0LmMwfSwgJHtjRGVmLmxpZ2h0LmMxfSA3MCUsICR7Y0RlZi5saWdodC5jMn0pYDtcbiAgICAgIG13LnN0eWxlLmJvcmRlckNvbG9yID0gY0RlZi5saWdodC5yaW07XG4gICAgfVxuICAgIGlmIChtYikge1xuICAgICAgbWIuc3R5bGUuYmFja2dyb3VuZCA9IGByYWRpYWwtZ3JhZGllbnQoY2lyY2xlIGF0IDM1JSAzMCUsICR7Y0RlZi5kYXJrLmMwfSwgJHtjRGVmLmRhcmsuYzF9IDcwJSwgJHtjRGVmLmRhcmsuYzJ9KWA7XG4gICAgICBtYi5zdHlsZS5ib3JkZXJDb2xvciA9IGNEZWYuZGFyay5yaW07XG4gICAgfVxuICAgIGlmIChtcSkge1xuICAgICAgbXEuc3R5bGUuYmFja2dyb3VuZCA9IGByYWRpYWwtZ3JhZGllbnQoY2lyY2xlIGF0IDM1JSAzMCUsICR7Y0RlZi5xdWVlbi5jMH0sICR7Y0RlZi5xdWVlbi5jMX0gNzAlLCAke2NEZWYucXVlZW4uYzJ9KWA7XG4gICAgICBtcS5zdHlsZS5ib3JkZXJDb2xvciA9IGNEZWYucXVlZW4ucmltO1xuICAgIH1cblxuICAgIGNvbnN0IHRvZGF5ID0gbmV3IERhdGUoKS50b0lTT1N0cmluZygpLnNsaWNlKDAsIDEwKTtcbiAgICBjb25zdCBjbGFpbWVkID0gcC5kYWlseUNsYWltZWREYXRlID09PSB0b2RheTtcbiAgICBjb25zdCBjbGFpbUJ0biA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tY2xhaW0tZGFpbHknKSBhcyBIVE1MQnV0dG9uRWxlbWVudDtcbiAgICBpZiAoY2xhaW1CdG4pIHtcbiAgICAgIGNsYWltQnRuLmRpc2FibGVkID0gY2xhaW1lZDtcbiAgICAgIGNsYWltQnRuLnRleHRDb250ZW50ID0gY2xhaW1lZCA/ICdDTEFJTUVEJyA6ICdDTEFJTSc7XG4gICAgfVxuICAgIHRoaXMuc2V0VGV4dCgnZGFpbHktc3ViJywgY2xhaW1lZCA/ICdDb21lIGJhY2sgdG9tb3Jyb3chJyA6ICdMdWNreSBCb251cyBBdmFpbGFibGUhJyk7XG4gIH1cblxuICBwcml2YXRlIHVwZGF0ZVRvZ2dsZUxhYmVscygpOiB2b2lkIHtcbiAgICBjb25zdCBnID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1nYW1lLWd1aWRlJyk7XG4gICAgY29uc3QgbSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZ2FtZS1tdXRlJyk7XG4gICAgY29uc3QgYmdtID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1nYW1lLW11c2ljJyk7XG4gICAgaWYgKGcpIHtcbiAgICAgIGcuY2xhc3NMaXN0LnRvZ2dsZSgnb24nLCB0aGlzLnNldHRpbmdzLmFpbUd1aWRlKTtcbiAgICAgIGcudGV4dENvbnRlbnQgPSB0aGlzLnNldHRpbmdzLmFpbUd1aWRlID8gJ0FpbTogT04nIDogJ0FpbTogT0ZGJztcbiAgICB9XG4gICAgY29uc3Qgc2Z4TXV0ZWQgPSB0aGlzLmF1ZGlvLmlzU2Z4TXV0ZWQoKTtcbiAgICBpZiAobSkge1xuICAgICAgbS5jbGFzc0xpc3QudG9nZ2xlKCdvbicsICFzZnhNdXRlZCk7XG4gICAgICBtLnRleHRDb250ZW50ID0gc2Z4TXV0ZWQgPyAnU0ZYOiBPRkYnIDogJ1NGWDogT04nO1xuICAgIH1cbiAgICBjb25zdCBtdXNpY09uID0gdGhpcy5hdWRpby5pc011c2ljRW5hYmxlZCgpICYmIHRoaXMuYXVkaW8uZ2V0TXVzaWNWb2x1bWUoKSA+IDA7XG4gICAgaWYgKGJnbSkge1xuICAgICAgYmdtLmNsYXNzTGlzdC50b2dnbGUoJ29uJywgbXVzaWNPbik7XG4gICAgICBiZ20udGV4dENvbnRlbnQgPSBtdXNpY09uID8gJ1x1MjY2QSBPTicgOiAnXHUyNjZBIE9GRic7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSB1cGRhdGVUaW1lclVJKCk6IHZvaWQge1xuICAgIGNvbnN0IHJpbmcgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgndGltZXItcmluZycpO1xuICAgIGNvbnN0IHRleHQgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgndGltZXItdGV4dCcpO1xuICAgIGlmICghcmluZyB8fCAhdGV4dCkgcmV0dXJuO1xuICAgIGNvbnN0IGlzVGltZWQgPSB0aGlzLm1hdGNoVHlwZSA9PT0gJ29ubGluZScgfHwgdGhpcy5tYXRjaFR5cGUgPT09ICdmcmllbmRzJyB8fCB0aGlzLm1hdGNoVHlwZSA9PT0gJ2FpJztcbiAgICBpZiAoIWlzVGltZWQpIHtcbiAgICAgIHJpbmcuc3R5bGUuc2V0UHJvcGVydHkoJy0tdGltZXItZGVnJywgJzM2MGRlZycpO1xuICAgICAgdGV4dC50ZXh0Q29udGVudCA9ICdWUyc7XG4gICAgICByZXR1cm47XG4gICAgfVxuICAgIGNvbnN0IHNlY3MgPSBNYXRoLmNlaWwodGhpcy50dXJuVGltZXIpO1xuICAgIGNvbnN0IGRlZyA9IE1hdGgucm91bmQoKHRoaXMudHVyblRpbWVyIC8gdGhpcy50dXJuRHVyYXRpb24pICogMzYwKTtcbiAgICByaW5nLnN0eWxlLnNldFByb3BlcnR5KCctLXRpbWVyLWRlZycsIGAke2RlZ31kZWdgKTtcbiAgICB0ZXh0LnRleHRDb250ZW50ID0gYCR7U3RyaW5nKHNlY3MpLnBhZFN0YXJ0KDIsICcwJyl9c2A7XG4gIH1cblxuICBwcml2YXRlIHVwZGF0ZUhVRCgpOiB2b2lkIHtcbiAgICBjb25zdCBjYXJkMSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdjYXJkLXAxJykhO1xuICAgIGNvbnN0IGNhcmQyID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2NhcmQtcDInKSE7XG4gICAgY29uc3QgcDFBdiA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdodWQtcDEtYXZhdGFyJykgYXMgSFRNTEltYWdlRWxlbWVudDtcbiAgICBjb25zdCBwMkF2ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2h1ZC1wMi1hdmF0YXInKSBhcyBIVE1MSW1hZ2VFbGVtZW50O1xuICAgIGNvbnN0IHExID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3F1ZWVuLXAxJykhO1xuICAgIGNvbnN0IHEyID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3F1ZWVuLXAyJykhO1xuICAgIGNvbnN0IHJvb21QaWxsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2dhbWUtcm9vbS1waWxsJykhO1xuXG4gICAgY29uc3QgaXNQcmFjdGljZSA9IHRoaXMucnVsZXMubW9kZSA9PT0gJ3ByYWN0aWNlJztcbiAgICBjb25zdCBpc1AxTG9jYWwgPSB0aGlzLm1hdGNoVHlwZSAhPT0gJ2ZyaWVuZHMnICYmIHRoaXMubWF0Y2hUeXBlICE9PSAnb25saW5lJyA/IHRydWUgOiB0aGlzLm5ldC5sb2NhbFBsYXllciA9PT0gMTtcblxuICAgIGNhcmQxLmNsYXNzTGlzdC50b2dnbGUoJ2FjdGl2ZScsIHRoaXMucnVsZXMuYWN0aXZlUGxheWVyID09PSAxKTtcbiAgICBjYXJkMS5jbGFzc0xpc3QudG9nZ2xlKCdkaW1tZWQnLCB0aGlzLnJ1bGVzLmFjdGl2ZVBsYXllciAhPT0gMSk7XG4gICAgY2FyZDIuY2xhc3NMaXN0LnRvZ2dsZSgnYWN0aXZlJywgIWlzUHJhY3RpY2UgJiYgdGhpcy5ydWxlcy5hY3RpdmVQbGF5ZXIgPT09IDIpO1xuICAgIGNhcmQyLmNsYXNzTGlzdC50b2dnbGUoJ2RpbW1lZCcsIGlzUHJhY3RpY2UgfHwgdGhpcy5ydWxlcy5hY3RpdmVQbGF5ZXIgIT09IDIpO1xuXG4gICAgY29uc3QgcDFQcm9maWxlID0gaXNQMUxvY2FsID8gdGhpcy5zZXR0aW5ncy5wcm9maWxlIDogdGhpcy5vcHBvbmVudEluZm87XG4gICAgY29uc3QgcDJQcm9maWxlID0gaXNQMUxvY2FsID8gdGhpcy5vcHBvbmVudEluZm8gOiB0aGlzLnNldHRpbmdzLnByb2ZpbGU7XG5cbiAgICBpZiAocDFBdikgcDFBdi5zcmMgPSBwMVByb2ZpbGUuYXZhdGFyO1xuICAgIGlmIChwMkF2KSBwMkF2LnNyYyA9IHAyUHJvZmlsZS5hdmF0YXI7XG4gICAgdGhpcy5zZXRUZXh0KCduYW1lLXAxJywgaXNQcmFjdGljZSA/ICdQUkFDVElDRScgOiBwMVByb2ZpbGUubmFtZSk7XG4gICAgdGhpcy5zZXRUZXh0KCduYW1lLXAyJywgaXNQcmFjdGljZSA/ICdCT0FSRCcgOiBwMlByb2ZpbGUubmFtZSk7XG4gICAgdGhpcy5zZXRUZXh0KCdodWQtcDEtbHZsJywgU3RyaW5nKHAxUHJvZmlsZS5sZXZlbCkpO1xuICAgIHRoaXMuc2V0VGV4dCgnaHVkLXAyLWx2bCcsIFN0cmluZyhwMlByb2ZpbGUubGV2ZWwpKTtcblxuICAgIHRoaXMuc2V0VGV4dCgnc2NvcmUtcDEnLCBTdHJpbmcodGhpcy5ydWxlcy5wMVNjb3JlKSk7XG4gICAgdGhpcy5zZXRUZXh0KCdzY29yZS1wMicsIFN0cmluZyh0aGlzLnJ1bGVzLnAyU2NvcmUpKTtcblxuICAgIHExLmNsYXNzTGlzdC50b2dnbGUoXG4gICAgICAndmlzaWJsZScsXG4gICAgICB0aGlzLnJ1bGVzLnF1ZWVuU3RhdGUgPT09ICdjb3ZlcmVkLXAxJyB8fCB0aGlzLnJ1bGVzLnF1ZWVuU3RhdGUgPT09ICdwZW5kaW5nLXAxJ1xuICAgICk7XG4gICAgcTEudGV4dENvbnRlbnQgPSB0aGlzLnJ1bGVzLnF1ZWVuU3RhdGUgPT09ICdwZW5kaW5nLXAxJyA/ICdDT1ZFUiEnIDogJ1FVRUVOJztcblxuICAgIHEyLmNsYXNzTGlzdC50b2dnbGUoXG4gICAgICAndmlzaWJsZScsXG4gICAgICB0aGlzLnJ1bGVzLnF1ZWVuU3RhdGUgPT09ICdjb3ZlcmVkLXAyJyB8fCB0aGlzLnJ1bGVzLnF1ZWVuU3RhdGUgPT09ICdwZW5kaW5nLXAyJ1xuICAgICk7XG4gICAgcTIudGV4dENvbnRlbnQgPSB0aGlzLnJ1bGVzLnF1ZWVuU3RhdGUgPT09ICdwZW5kaW5nLXAyJyA/ICdDT1ZFUiEnIDogJ1FVRUVOJztcblxuICAgIC8vIE1vZGUgcmliYm9uICYgcm9vbSBiYWRnZVxuICAgIGNvbnN0IG1vZGVMYWJlbCA9XG4gICAgICB0aGlzLnJ1bGVzLm1vZGUgPT09ICdwcmFjdGljZSdcbiAgICAgICAgPyAnU09MTyBQUkFDVElDRSdcbiAgICAgICAgOiB0aGlzLm1hdGNoVHlwZSA9PT0gJ29ubGluZSdcbiAgICAgICAgICA/ICdPTkxJTkUgMXYxJ1xuICAgICAgICAgIDogdGhpcy5tYXRjaFR5cGUgPT09ICdmcmllbmRzJ1xuICAgICAgICAgICAgPyAnUFJJVkFURSBST09NJ1xuICAgICAgICAgICAgOiB0aGlzLm1hdGNoVHlwZSA9PT0gJ2FpJ1xuICAgICAgICAgICAgICA/ICdWUyBDT01QVVRFUidcbiAgICAgICAgICAgICAgOiBgJHt0aGlzLnJ1bGVzLm1vZGUudG9VcHBlckNhc2UoKX0gMlBgO1xuICAgIHRoaXMuc2V0VGV4dCgnbW9kZS1yaWJib24nLCBtb2RlTGFiZWwpO1xuXG4gICAgaWYgKHRoaXMubWF0Y2hUeXBlID09PSAnZnJpZW5kcycgJiYgdGhpcy5uZXQucm9vbUNvZGUpIHtcbiAgICAgIHJvb21QaWxsLnN0eWxlLmRpc3BsYXkgPSAnaW5saW5lLWZsZXgnO1xuICAgICAgcm9vbVBpbGwudGV4dENvbnRlbnQgPSBgUk9PTTogJHt0aGlzLm5ldC5yb29tQ29kZX1gO1xuICAgIH0gZWxzZSB7XG4gICAgICByb29tUGlsbC5zdHlsZS5kaXNwbGF5ID0gJ25vbmUnO1xuICAgIH1cblxuICAgIC8vIEJvdHRvbSBwb2NrZXRlZCBjb2luIGNvdW50ZXJzXG4gICAgY29uc3Qgd2hpdGVQb2NrZXRlZCA9IDkgLSB0aGlzLnJ1bGVzLnAxQ29pbnNMZWZ0O1xuICAgIGNvbnN0IGJsYWNrUG9ja2V0ZWQgPSA5IC0gdGhpcy5ydWxlcy5wMkNvaW5zTGVmdDtcbiAgICBjb25zdCBxdWVlblBvY2tldGVkID0gdGhpcy5ydWxlcy5xdWVlblN0YXRlID09PSAnb24tYm9hcmQnID8gMCA6IDE7XG4gICAgdGhpcy5zZXRUZXh0KCdjb3VudC13aGl0ZScsIGAke3doaXRlUG9ja2V0ZWR9LzlgKTtcbiAgICB0aGlzLnNldFRleHQoJ2NvdW50LWJsYWNrJywgYCR7YmxhY2tQb2NrZXRlZH0vOWApO1xuICAgIHRoaXMuc2V0VGV4dCgnY291bnQtcXVlZW4nLCBgJHtxdWVlblBvY2tldGVkfS8xYCk7XG5cbiAgICBpZiAodGhpcy5waGFzZSAhPT0gJ2FpbWluZycpIHtcbiAgICAgIHRoaXMuc2V0VGV4dCgndHVybi1wcm9tcHQnLCAnUGllY2VzIGluIG1vdGlvblx1MjAyNicpO1xuICAgIH0gZWxzZSBpZiAoIXRoaXMuY2FuTG9jYWxQbGF5ZXJBY3QoKSkge1xuICAgICAgY29uc3Qgb3BwTmFtZSA9IHRoaXMucnVsZXMuYWN0aXZlUGxheWVyID09PSAxID8gcDFQcm9maWxlLm5hbWUgOiBwMlByb2ZpbGUubmFtZTtcbiAgICAgIHRoaXMuc2V0VGV4dCgndHVybi1wcm9tcHQnLCBgJHtvcHBOYW1lfSBpcyBhaW1pbmdcdTIwMjZgKTtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy5zZXRUZXh0KCd0dXJuLXByb21wdCcsICdEcmFnIHN0cmlrZXIgdG8gcG9zaXRpb24gXHUyMDIyIFB1bGwgYmFjayB0byBmbGljaycpO1xuICAgIH1cblxuICAgIHRoaXMudXBkYXRlVGltZXJVSSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBsb29wKG5vdzogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3QgZHQgPSBNYXRoLm1pbigwLjA1LCBNYXRoLm1heCgwLCAobm93IC0gdGhpcy5sYXN0UmFmVGltZSkgLyAxMDAwKSk7XG4gICAgdGhpcy5sYXN0UmFmVGltZSA9IG5vdztcblxuICAgIGlmICghdGhpcy5wYXVzZWQpIHtcbiAgICAgIHRoaXMuc3RlcFNpbXVsYXRpb24oZHQpO1xuICAgIH1cblxuICAgIGlmICh0aGlzLnVpU2NyZWVuID09PSAndGl0bGUnKSB7XG4gICAgICAvLyBLZWVwIHRoZSBob21lIHNjcmVlbiBtaW5pIGNhcnJvbSBib2FyZCBwcmV2aWV3IGNyaXNwICYgYWxpdmUgd2l0aCBlcXVpcHBlZCBza2luc1xuICAgICAgdGhpcy5wcmV2aWV3UmVuZGVyZXIudXBkYXRlUGFydGljbGVzKGR0KTtcbiAgICAgIHRoaXMucHJldmlld1JlbmRlcmVyLnJlbmRlcihcbiAgICAgICAgdGhpcy5wcmV2aWV3V29ybGQsXG4gICAgICAgIDEsXG4gICAgICAgICdhaW1pbmcnLFxuICAgICAgICB0cnVlLFxuICAgICAgICB7IGRyYWdnaW5nOiBmYWxzZSwgcHVsbFg6IDAuNSwgcHVsbFk6IDAuODI4LCBhbmdsZTogLU1hdGguUEkgLyAyLCBwb3dlcjogMCwgdmFsaWQ6IGZhbHNlIH0sXG4gICAgICAgIGZhbHNlLFxuICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUuc3RyaWtlclNraW4sXG4gICAgICAgIGZhbHNlLFxuICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUuY29pblNldFxuICAgICAgKTtcbiAgICB9IGVsc2UgaWYgKHRoaXMudWlTY3JlZW4gPT09ICdwbGF5aW5nJykge1xuICAgICAgY29uc3Qgc3RyaWtlciA9IHRoaXMud29ybGQuZ2V0U3RyaWtlcigpO1xuICAgICAgY29uc3QgdmFsaWQgPVxuICAgICAgICBzdHJpa2VyICYmIHN0cmlrZXIuYWN0aXZlXG4gICAgICAgICAgPyBpc1N0cmlrZXJQbGFjZW1lbnRWYWxpZCh0aGlzLndvcmxkLnBpZWNlcywgc3RyaWtlci54LCBzdHJpa2VyLnksIHRoaXMud29ybGQuY2ZnKVxuICAgICAgICAgIDogdHJ1ZTtcblxuICAgICAgdGhpcy5yZW5kZXJlci5yZW5kZXIoXG4gICAgICAgIHRoaXMud29ybGQsXG4gICAgICAgIHRoaXMucnVsZXMuYWN0aXZlUGxheWVyLFxuICAgICAgICB0aGlzLnBoYXNlLFxuICAgICAgICB2YWxpZCxcbiAgICAgICAgdGhpcy5haW0sXG4gICAgICAgIHRoaXMuc2V0dGluZ3MuYWltR3VpZGUsXG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5zdHJpa2VyU2tpbixcbiAgICAgICAgdGhpcy5jYW5Mb2NhbFBsYXllckFjdCgpLFxuICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUuY29pblNldFxuICAgICAgKTtcbiAgICB9XG5cbiAgICByZXF1ZXN0QW5pbWF0aW9uRnJhbWUoKHQpID0+IHRoaXMubG9vcCh0KSk7XG4gIH1cblxuICBwcml2YXRlIHJlZ2lzdGVyV2luZG93SGFuZGxlKCk6IHZvaWQge1xuICAgIGNvbnN0IHNlbGYgPSB0aGlzO1xuICAgIHdpbmRvdy5nYW1lID0ge1xuICAgICAgZ2V0IHN0YXRlKCkge1xuICAgICAgICBjb25zdCBzID0gc2VsZi53b3JsZC5nZXRTdHJpa2VyKCk7XG4gICAgICAgIGNvbnN0IGNhbm9uaWNhbFNjcmVlbjogR2FtZVNjcmVlbiA9XG4gICAgICAgICAgc2VsZi51aVNjcmVlbiA9PT0gJ3BsYXlpbmcnXG4gICAgICAgICAgICA/ICdwbGF5aW5nJ1xuICAgICAgICAgICAgOiBzZWxmLnVpU2NyZWVuID09PSAnZ2FtZW92ZXInXG4gICAgICAgICAgICAgID8gJ2dhbWVvdmVyJ1xuICAgICAgICAgICAgICA6ICd0aXRsZSc7XG4gICAgICAgIHJldHVybiB7XG4gICAgICAgICAgc2NyZWVuOiBjYW5vbmljYWxTY3JlZW4sXG4gICAgICAgICAgdWlTY3JlZW46IHNlbGYudWlTY3JlZW4sXG4gICAgICAgICAgbW9kZTogc2VsZi5ydWxlcy5tb2RlLFxuICAgICAgICAgIG1hdGNoVHlwZTogc2VsZi5tYXRjaFR5cGUsXG4gICAgICAgICAgc2NvcmU6IHNlbGYucnVsZXMucDFTY29yZSArIHNlbGYucnVsZXMucDJTY29yZSxcbiAgICAgICAgICBwMVNjb3JlOiBzZWxmLnJ1bGVzLnAxU2NvcmUsXG4gICAgICAgICAgcDJTY29yZTogc2VsZi5ydWxlcy5wMlNjb3JlLFxuICAgICAgICAgIGFjdGl2ZVBsYXllcjogc2VsZi5ydWxlcy5hY3RpdmVQbGF5ZXIsXG4gICAgICAgICAgcGhhc2U6IHNlbGYucGhhc2UsXG4gICAgICAgICAgcXVlZW5TdGF0ZTogc2VsZi5ydWxlcy5xdWVlblN0YXRlLFxuICAgICAgICAgIHdpbm5lcjogc2VsZi5ydWxlcy53aW5uZXIsXG4gICAgICAgICAgYWN0aXZlUGllY2VDb3VudDogc2VsZi53b3JsZC5waWVjZXMuZmlsdGVyKChwKSA9PiBwLmFjdGl2ZSkubGVuZ3RoLFxuICAgICAgICAgIHBsYXllcjogeyB4OiBzPy54ID8/IDAuNSwgeTogcz8ueSA/PyAwLjgyOCB9LFxuICAgICAgICAgIGxpdmVzOiAxLFxuICAgICAgICAgIHJvb21Db2RlOiBzZWxmLm5ldC5yb29tQ29kZSxcbiAgICAgICAgfTtcbiAgICAgIH0sXG4gICAgICBzaW0oc2Vjb25kczogbnVtYmVyKSB7XG4gICAgICAgIGNvbnN0IHN0ZXBzID0gTWF0aC5tYXgoMSwgTWF0aC5yb3VuZChzZWNvbmRzICogNjApKTtcbiAgICAgICAgY29uc3QgZHQgPSBzZWNvbmRzIC8gc3RlcHM7XG4gICAgICAgIGZvciAobGV0IGkgPSAwOyBpIDwgc3RlcHM7IGkrKykge1xuICAgICAgICAgIHNlbGYuc3RlcFNpbXVsYXRpb24oZHQpO1xuICAgICAgICB9XG4gICAgICAgIGNvbnN0IHN0cmlrZXIgPSBzZWxmLndvcmxkLmdldFN0cmlrZXIoKTtcbiAgICAgICAgY29uc3QgdmFsaWQgPVxuICAgICAgICAgIHN0cmlrZXIgJiYgc3RyaWtlci5hY3RpdmVcbiAgICAgICAgICAgID8gaXNTdHJpa2VyUGxhY2VtZW50VmFsaWQoc2VsZi53b3JsZC5waWVjZXMsIHN0cmlrZXIueCwgc3RyaWtlci55LCBzZWxmLndvcmxkLmNmZylcbiAgICAgICAgICAgIDogdHJ1ZTtcbiAgICAgICAgc2VsZi5yZW5kZXJlci5yZW5kZXIoXG4gICAgICAgICAgc2VsZi53b3JsZCxcbiAgICAgICAgICBzZWxmLnJ1bGVzLmFjdGl2ZVBsYXllcixcbiAgICAgICAgICBzZWxmLnBoYXNlLFxuICAgICAgICAgIHZhbGlkLFxuICAgICAgICAgIHNlbGYuYWltLFxuICAgICAgICAgIHNlbGYuc2V0dGluZ3MuYWltR3VpZGUsXG4gICAgICAgICAgc2VsZi5zZXR0aW5ncy5wcm9maWxlLnN0cmlrZXJTa2luLFxuICAgICAgICAgIHNlbGYuY2FuTG9jYWxQbGF5ZXJBY3QoKSxcbiAgICAgICAgICBzZWxmLnNldHRpbmdzLnByb2ZpbGUuY29pblNldFxuICAgICAgICApO1xuICAgICAgfSxcbiAgICAgIHBhdXNlKCkge1xuICAgICAgICBzZWxmLnBhdXNlZCA9IHRydWU7XG4gICAgICB9LFxuICAgICAgcmVzdW1lKCkge1xuICAgICAgICBzZWxmLnBhdXNlZCA9IGZhbHNlO1xuICAgICAgfSxcbiAgICAgIHN0YXJ0TW9kZShtb2RlOiBHYW1lTW9kZSkge1xuICAgICAgICBzZWxmLnN0YXJ0TWF0Y2gobW9kZSwgbW9kZSA9PT0gJ3ByYWN0aWNlJyA/ICdwcmFjdGljZScgOiAnbG9jYWwnKTtcbiAgICAgIH0sXG4gICAgICBzaG9vdChhbmdsZVJhZDogbnVtYmVyLCBwb3dlcjAxOiBudW1iZXIpIHtcbiAgICAgICAgcmV0dXJuIHNlbGYuZmlyZVN0cmlrZXIoYW5nbGVSYWQsIHBvd2VyMDEsIGZhbHNlKTtcbiAgICAgIH0sXG4gICAgICBzZXRTdHJpa2VyWCh4OiBudW1iZXIpIHtcbiAgICAgICAgc2VsZi5zZXRTdHJpa2VyUG9zaXRpb24oeCwgZmFsc2UpO1xuICAgICAgfSxcbiAgICAgIGxvYWRUZXN0U2NlbmFyaW8obmFtZSkge1xuICAgICAgICBzZWxmLmxvYWRUZXN0U2NlbmFyaW8obmFtZSk7XG4gICAgICB9LFxuICAgICAgcGh5c2ljc0NvbmZpZzogc2VsZi53b3JsZC5jZmcsXG4gICAgfTtcbiAgfVxufVxuXG5hc3luYyBmdW5jdGlvbiBib290KCk6IFByb21pc2U8dm9pZD4ge1xuICBpZiAoZG9jdW1lbnQuZm9udHMgJiYgZG9jdW1lbnQuZm9udHMucmVhZHkpIHtcbiAgICB0cnkge1xuICAgICAgYXdhaXQgZG9jdW1lbnQuZm9udHMucmVhZHk7XG4gICAgfSBjYXRjaCB7XG4gICAgICAvLyBjb250aW51ZVxuICAgIH1cbiAgfVxuICBuZXcgQ2Fycm9tRHVvR2FtZSgpO1xufVxuXG5ib290KCk7XG4iXSwKICAibWFwcGluZ3MiOiAiOztBQTREQSxNQUFNLDBCQUEwQjtBQUdoQyxNQUFNLG1CQUFtQixvQkFBSSxRQUEyQjtBQUV4RCxXQUFTLGdCQUE4QztBQUNyRCxXQUFRLFdBQStDO0FBQUEsRUFDekQ7QUFFQSxXQUFTLGdCQUNQLFNBQ0EsSUFDWTtBQUNaLFFBQUksaUJBQWlCLElBQUksT0FBTyxHQUFHO0FBQ2pDLGFBQU8sUUFBUSxPQUFPLElBQUksTUFBTSx3QkFBd0IsQ0FBQztBQUFBLElBQzNEO0FBQ0EsV0FBTyxJQUFJLFFBQVcsQ0FBQyxTQUFTLFdBQVc7QUFDekMsVUFBSSxVQUFVO0FBQ2QsWUFBTSxRQUFRLFdBQVcsTUFBTTtBQUM3QixZQUFJLFFBQVM7QUFDYixrQkFBVTtBQUNWLHlCQUFpQixJQUFJLE9BQU87QUFDNUIsZ0JBQVE7QUFBQSxVQUNOO0FBQUEsUUFDRjtBQUNBLGVBQU8sSUFBSSxNQUFNLHdCQUF3QixDQUFDO0FBQUEsTUFDNUMsR0FBRyx1QkFBdUI7QUFFMUIsY0FBUSxRQUFRLEVBQ2IsS0FBSyxFQUFFLEVBQ1A7QUFBQSxRQUNDLENBQUMsVUFBVTtBQUNULHVCQUFhLEtBQUs7QUFDbEIsY0FBSSxDQUFDLFNBQVM7QUFDWixzQkFBVTtBQUNWLG9CQUFRLEtBQUs7QUFBQSxVQUNmO0FBQUEsUUFDRjtBQUFBLFFBQ0EsQ0FBQyxRQUFRO0FBQ1AsdUJBQWEsS0FBSztBQUNsQixjQUFJLENBQUMsU0FBUztBQUNaLHNCQUFVO0FBQ1YsbUJBQU8sR0FBRztBQUFBLFVBQ1o7QUFBQSxRQUNGO0FBQUEsTUFDRjtBQUFBLElBQ0osQ0FBQztBQUFBLEVBQ0g7QUFFQSxXQUFTLGlCQUFvQixLQUFhLGNBQW9CO0FBQzVELFFBQUk7QUFDRixZQUFNLE1BQU0sV0FBVyxjQUFjLFFBQVEsR0FBRztBQUNoRCxVQUFJLFFBQVEsUUFBUSxRQUFRLE9BQVcsUUFBTztBQUM5QyxhQUFPLEtBQUssTUFBTSxHQUFHO0FBQUEsSUFDdkIsUUFBUTtBQUNOLGFBQU87QUFBQSxJQUNUO0FBQUEsRUFDRjtBQUVBLFdBQVMsa0JBQWtCLEtBQWEsT0FBc0I7QUFDNUQsUUFBSTtBQUNGLFVBQUksVUFBVSxRQUFXO0FBQ3ZCLG1CQUFXLGNBQWMsV0FBVyxHQUFHO0FBQ3ZDO0FBQUEsTUFDRjtBQUNBLFlBQU0sYUFBYSxLQUFLLFVBQVUsS0FBSztBQUN2QyxVQUFJLGVBQWUsUUFBVztBQUM1QixtQkFBVyxjQUFjLFFBQVEsS0FBSyxVQUFVO0FBQUEsTUFDbEQ7QUFBQSxJQUNGLFFBQVE7QUFBQSxJQUVSO0FBQUEsRUFDRjtBQU1BLGlCQUFzQixVQUFhLEtBQWEsY0FBNkI7QUFDM0UsVUFBTSxVQUFVLGNBQWMsR0FBRztBQUNqQyxRQUFJLFNBQVMsS0FBSztBQUNoQixVQUFJO0FBQ0YsY0FBTSxRQUFRLE1BQU07QUFBQSxVQUFnQjtBQUFBLFVBQVMsTUFDM0MsUUFBUSxJQUFPLEtBQUssWUFBWTtBQUFBLFFBQ2xDO0FBQ0EsZUFBTyxVQUFVLFFBQVEsVUFBVSxTQUFZLGVBQWU7QUFBQSxNQUNoRSxRQUFRO0FBQUEsTUFFUjtBQUFBLElBQ0Y7QUFDQSxXQUFPLGlCQUFpQixLQUFLLFlBQVk7QUFBQSxFQUMzQztBQU1BLGlCQUFzQixVQUFhLEtBQWEsT0FBc0I7QUFDcEUsVUFBTSxVQUFVLGNBQWMsR0FBRztBQUNqQyxRQUFJLFNBQVMsS0FBSztBQUNoQixVQUFJO0FBQ0YsZUFBTyxNQUFNLGdCQUFnQixTQUFTLE1BQU0sUUFBUSxJQUFJLEtBQUssS0FBSyxDQUFDO0FBQUEsTUFDckUsUUFBUTtBQUFBLE1BRVI7QUFBQSxJQUNGO0FBQ0Esc0JBQWtCLEtBQUssS0FBSztBQUM1QixXQUFPO0FBQUEsRUFDVDs7O0FDdEtPLE1BQU0seUJBQXdDO0FBQUEsSUFDbkQsU0FBUyxJQUFJO0FBQUEsSUFDYixVQUFVO0FBQUEsSUFDVixZQUFZO0FBQUEsSUFDWixlQUFlO0FBQUEsSUFDZixVQUFVO0FBQUEsSUFDVixhQUFhO0FBQUEsSUFDYixpQkFBaUI7QUFBQSxJQUNqQixvQkFBb0I7QUFBQSxJQUNwQixvQkFBb0I7QUFBQSxJQUNwQixpQkFBaUI7QUFBQSxJQUNqQixlQUFlO0FBQUEsSUFDZixXQUFXO0FBQUEsSUFDWCxpQkFBaUI7QUFBQSxJQUNqQixhQUFhO0FBQUEsSUFDYixhQUFhO0FBQUEsSUFDYixjQUFjO0FBQUEsSUFDZCxvQkFBb0I7QUFBQSxJQUNwQixtQkFBbUI7QUFBQSxJQUNuQixzQkFBc0I7QUFBQSxJQUN0QixXQUFXO0FBQUEsSUFDWCxXQUFXO0FBQUEsSUFDWCxZQUFZO0FBQUEsSUFDWixZQUFZO0FBQUEsSUFDWixjQUFjO0FBQUEsSUFDZCxjQUFjO0FBQUEsRUFDaEI7QUFPTyxXQUFTLFdBQVcsS0FBNEI7QUFDckQsVUFBTSxJQUFJLElBQUk7QUFDZCxXQUFPO0FBQUEsTUFDTCxFQUFFLEdBQUcsR0FBRyxHQUFHLEVBQUU7QUFBQSxNQUNiLEVBQUUsR0FBRyxJQUFJLEdBQUcsR0FBRyxFQUFFO0FBQUEsTUFDakIsRUFBRSxHQUFHLEdBQUcsR0FBRyxJQUFJLEVBQUU7QUFBQSxNQUNqQixFQUFFLEdBQUcsSUFBSSxHQUFHLEdBQUcsSUFBSSxFQUFFO0FBQUEsSUFDdkI7QUFBQSxFQUNGO0FBRU8sV0FBUyxjQUFjLEtBQTRCO0FBQ3hELFVBQU0sSUFBSSxJQUFJO0FBQ2QsV0FBTztBQUFBO0FBQUEsTUFFTCxFQUFFLEdBQUcsR0FBRyxHQUFHLEVBQUU7QUFBQSxNQUNiLEVBQUUsR0FBRyxHQUFHLEdBQUcsRUFBRTtBQUFBO0FBQUEsTUFFYixFQUFFLEdBQUcsSUFBSSxHQUFHLEdBQUcsRUFBRTtBQUFBLE1BQ2pCLEVBQUUsR0FBRyxHQUFHLEdBQUcsRUFBRTtBQUFBO0FBQUEsTUFFYixFQUFFLEdBQUcsR0FBRyxHQUFHLEVBQUU7QUFBQSxNQUNiLEVBQUUsR0FBRyxHQUFHLEdBQUcsSUFBSSxFQUFFO0FBQUE7QUFBQSxNQUVqQixFQUFFLEdBQUcsSUFBSSxHQUFHLEdBQUcsRUFBRTtBQUFBLE1BQ2pCLEVBQUUsR0FBRyxHQUFHLEdBQUcsSUFBSSxFQUFFO0FBQUEsSUFDbkI7QUFBQSxFQUNGO0FBRU8sV0FBUyxZQUNkLElBQ0EsTUFDQSxHQUNBLEdBQ0EsTUFBcUIsd0JBQ2Q7QUFDUCxVQUFNLFlBQVksU0FBUztBQUMzQixXQUFPO0FBQUEsTUFDTDtBQUFBLE1BQ0E7QUFBQSxNQUNBO0FBQUEsTUFDQTtBQUFBLE1BQ0EsSUFBSTtBQUFBLE1BQ0osSUFBSTtBQUFBLE1BQ0osUUFBUSxZQUFZLElBQUksZ0JBQWdCLElBQUk7QUFBQSxNQUM1QyxNQUFNLFlBQVksSUFBSSxjQUFjLElBQUk7QUFBQSxNQUN4QyxPQUFPO0FBQUEsTUFDUCxRQUFRO0FBQUEsTUFDUixRQUFRO0FBQUEsTUFDUixXQUFXO0FBQUEsSUFDYjtBQUFBLEVBQ0Y7QUFPTyxXQUFTLG1CQUFtQixNQUFxQix3QkFBaUM7QUFDdkYsVUFBTSxTQUFrQixDQUFDO0FBQ3pCLFVBQU0sS0FBSztBQUNYLFVBQU0sS0FBSztBQUNYLFVBQU0sVUFBVSxJQUFJLGFBQWEsSUFBSTtBQUdyQyxXQUFPLEtBQUssWUFBWSxTQUFTLFNBQVMsSUFBSSxJQUFJLEdBQUcsQ0FBQztBQUV0RCxRQUFJLFdBQVc7QUFDZixRQUFJLFdBQVc7QUFJZixhQUFTLElBQUksR0FBRyxJQUFJLEdBQUcsS0FBSztBQUMxQixZQUFNLE1BQU0sTUFBTSxJQUFJO0FBQ3RCLFlBQU0sTUFBTyxNQUFNLEtBQUssS0FBTTtBQUM5QixZQUFNLE9BQWtCLElBQUksTUFBTSxJQUFJLFVBQVU7QUFDaEQsWUFBTSxLQUFLLFNBQVMsVUFBVSxJQUFJLFVBQVUsS0FBSyxJQUFJLFVBQVU7QUFDL0QsYUFBTztBQUFBLFFBQ0wsWUFBWSxJQUFJLE1BQU0sS0FBSyxLQUFLLElBQUksR0FBRyxJQUFJLFNBQVMsS0FBSyxLQUFLLElBQUksR0FBRyxJQUFJLFNBQVMsR0FBRztBQUFBLE1BQ3ZGO0FBQUEsSUFDRjtBQUtBLGFBQVMsSUFBSSxHQUFHLElBQUksSUFBSSxLQUFLO0FBQzNCLFlBQU0sTUFBTSxNQUFNLElBQUk7QUFDdEIsWUFBTSxNQUFPLE1BQU0sS0FBSyxLQUFNO0FBQzlCLFlBQU0sV0FBVyxJQUFJLE1BQU07QUFDM0IsWUFBTSxPQUFPLFdBQVcsVUFBVSxJQUFJLFVBQVUsS0FBSyxLQUFLLENBQUM7QUFJM0QsWUFBTSxPQUFrQixJQUFJLE1BQU0sSUFBSSxVQUFVO0FBQ2hELFlBQU0sS0FBSyxTQUFTLFVBQVUsSUFBSSxVQUFVLEtBQUssSUFBSSxVQUFVO0FBQy9ELGFBQU87QUFBQSxRQUNMLFlBQVksSUFBSSxNQUFNLEtBQUssS0FBSyxJQUFJLEdBQUcsSUFBSSxNQUFNLEtBQUssS0FBSyxJQUFJLEdBQUcsSUFBSSxNQUFNLEdBQUc7QUFBQSxNQUNqRjtBQUFBLElBQ0Y7QUFHQSxXQUFPLEtBQUssWUFBWSxXQUFXLFdBQVcsS0FBSyxJQUFJLFlBQVksR0FBRyxDQUFDO0FBRXZFLFdBQU87QUFBQSxFQUNUO0FBRU8sV0FBUyx3QkFDZCxRQUNBLEdBQ0EsR0FDQSxNQUFxQix3QkFDWjtBQUNULFFBQUksSUFBSSxJQUFJLGVBQWUsUUFBUSxJQUFJLElBQUksZUFBZSxLQUFNLFFBQU87QUFDdkUsZUFBVyxLQUFLLFFBQVE7QUFDdEIsVUFBSSxDQUFDLEVBQUUsVUFBVSxFQUFFLFNBQVMsVUFBVztBQUN2QyxZQUFNLEtBQUssRUFBRSxJQUFJO0FBQ2pCLFlBQU0sS0FBSyxFQUFFLElBQUk7QUFDakIsWUFBTSxVQUFVLEVBQUUsU0FBUyxJQUFJLGdCQUFnQjtBQUMvQyxVQUFJLEtBQUssS0FBSyxLQUFLLEtBQUssVUFBVSxTQUFTO0FBQ3pDLGVBQU87QUFBQSxNQUNUO0FBQUEsSUFDRjtBQUNBLFdBQU87QUFBQSxFQUNUO0FBRU8sV0FBUyxrQkFDZCxRQUNBLFdBQ0EsWUFDQSxNQUFxQix3QkFDYjtBQUNSLFVBQU0sVUFBVSxLQUFLLElBQUksSUFBSSxjQUFjLEtBQUssSUFBSSxJQUFJLGNBQWMsVUFBVSxDQUFDO0FBQ2pGLFFBQUksd0JBQXdCLFFBQVEsU0FBUyxXQUFXLEdBQUcsRUFBRyxRQUFPO0FBRXJFLFVBQU0sT0FBTztBQUNiLGFBQVMsU0FBUyxNQUFNLFVBQVUsTUFBTSxVQUFVLE1BQU07QUFDdEQsWUFBTSxRQUFRLFVBQVU7QUFDeEIsVUFBSSxTQUFTLElBQUksZ0JBQWdCLHdCQUF3QixRQUFRLE9BQU8sV0FBVyxHQUFHLEdBQUc7QUFDdkYsZUFBTztBQUFBLE1BQ1Q7QUFDQSxZQUFNLE9BQU8sVUFBVTtBQUN2QixVQUFJLFFBQVEsSUFBSSxnQkFBZ0Isd0JBQXdCLFFBQVEsTUFBTSxXQUFXLEdBQUcsR0FBRztBQUNyRixlQUFPO0FBQUEsTUFDVDtBQUFBLElBQ0Y7QUFDQSxXQUFPO0FBQUEsRUFDVDtBQUVPLFdBQVMsbUJBQ2QsUUFDQSxRQUNBLE1BQXFCLHdCQUNmO0FBQ04sVUFBTSxLQUFLO0FBQ1gsVUFBTSxLQUFLO0FBQ1gsVUFBTSxVQUFVLENBQUMsR0FBVyxNQUF1QjtBQUNqRCxVQUFJLElBQUksUUFBUSxJQUFJLFFBQVEsSUFBSSxRQUFRLElBQUksS0FBTSxRQUFPO0FBQ3pELGlCQUFXLEtBQUssUUFBUTtBQUN0QixZQUFJLENBQUMsRUFBRSxPQUFRO0FBQ2YsY0FBTSxLQUFLLEVBQUUsSUFBSTtBQUNqQixjQUFNLEtBQUssRUFBRSxJQUFJO0FBQ2pCLGNBQU0sVUFBVSxFQUFFLFNBQVMsU0FBUztBQUNwQyxZQUFJLEtBQUssS0FBSyxLQUFLLEtBQUssVUFBVSxRQUFTLFFBQU87QUFBQSxNQUNwRDtBQUNBLGFBQU87QUFBQSxJQUNUO0FBRUEsUUFBSSxRQUFRLElBQUksRUFBRSxFQUFHLFFBQU8sRUFBRSxHQUFHLElBQUksR0FBRyxHQUFHO0FBRTNDLGFBQVMsSUFBSSxPQUFPLElBQUksTUFBTSxLQUFLLE9BQU87QUFDeEMsWUFBTSxRQUFRLEtBQUssSUFBSSxJQUFJLEtBQUssTUFBTyxJQUFJLEtBQUssS0FBSyxJQUFLLEtBQUssQ0FBQztBQUNoRSxlQUFTLElBQUksR0FBRyxJQUFJLE9BQU8sS0FBSztBQUM5QixjQUFNLElBQUssSUFBSSxRQUFTLEtBQUssS0FBSztBQUNsQyxjQUFNLElBQUksS0FBSyxLQUFLLElBQUksQ0FBQyxJQUFJO0FBQzdCLGNBQU0sSUFBSSxLQUFLLEtBQUssSUFBSSxDQUFDLElBQUk7QUFDN0IsWUFBSSxRQUFRLEdBQUcsQ0FBQyxFQUFHLFFBQU8sRUFBRSxHQUFHLEVBQUU7QUFBQSxNQUNuQztBQUFBLElBQ0Y7QUFDQSxXQUFPLEVBQUUsR0FBRyxJQUFJLEdBQUcsR0FBRztBQUFBLEVBQ3hCO0FBRU8sV0FBUyxnQkFBZ0IsUUFBaUIsTUFBcUIsd0JBQWlDO0FBQ3JHLFVBQU0sY0FBYyxJQUFJLFlBQVksSUFBSTtBQUN4QyxlQUFXLEtBQUssUUFBUTtBQUN0QixVQUFJLEVBQUUsYUFBYSxFQUFFLFVBQVUsV0FBVyxFQUFHLFFBQU87QUFDcEQsVUFBSSxDQUFDLEVBQUUsT0FBUTtBQUNmLFVBQUksRUFBRSxLQUFLLEVBQUUsS0FBSyxFQUFFLEtBQUssRUFBRSxLQUFLLFlBQWEsUUFBTztBQUFBLElBQ3REO0FBQ0EsV0FBTztBQUFBLEVBQ1Q7QUFFTyxNQUFNLHFCQUFOLE1BQXlCO0FBQUEsSUFDdkI7QUFBQSxJQUNBLFNBQWtCLENBQUM7QUFBQSxJQUNsQjtBQUFBLElBQ0E7QUFBQSxJQUVSLFlBQVksTUFBcUIsd0JBQXdCO0FBQ3ZELFdBQUssTUFBTSxFQUFFLEdBQUcsSUFBSTtBQUNwQixXQUFLLFVBQVUsV0FBVyxLQUFLLEdBQUc7QUFDbEMsV0FBSyxPQUFPLGNBQWMsS0FBSyxHQUFHO0FBQUEsSUFDcEM7QUFBQSxJQUVPLFlBQWtCO0FBQ3ZCLFdBQUssU0FBUyxtQkFBbUIsS0FBSyxHQUFHO0FBQUEsSUFDM0M7QUFBQSxJQUVPLGFBQWdDO0FBQ3JDLGFBQU8sS0FBSyxPQUFPLEtBQUssQ0FBQyxNQUFNLEVBQUUsU0FBUyxTQUFTO0FBQUEsSUFDckQ7QUFBQTtBQUFBO0FBQUE7QUFBQTtBQUFBLElBTU8sWUFBNEI7QUFDakMsWUFBTSxTQUF5QixDQUFDO0FBQ2hDLFlBQU0sS0FBSyxLQUFLLElBQUk7QUFDcEIsWUFBTSxRQUFRLEtBQUssS0FBSyxJQUFJO0FBRzVCLGlCQUFXLEtBQUssS0FBSyxRQUFRO0FBQzNCLFlBQUksRUFBRSxXQUFXO0FBQ2YsWUFBRSxVQUFVLFdBQVcsS0FBSyxJQUFJLEdBQUcsRUFBRSxVQUFVLFdBQVcsS0FBSyxHQUFHO0FBQ2xFLGdCQUFNLElBQUksRUFBRSxVQUFVO0FBRXRCLGdCQUFNLE9BQU8sSUFBSSxLQUFLLElBQUksSUFBSSxHQUFHLENBQUM7QUFDbEMsWUFBRSxJQUFJLEVBQUUsVUFBVSxVQUFVLEVBQUUsVUFBVSxVQUFVLEVBQUUsVUFBVSxVQUFVO0FBQ3hFLFlBQUUsSUFBSSxFQUFFLFVBQVUsVUFBVSxFQUFFLFVBQVUsVUFBVSxFQUFFLFVBQVUsVUFBVTtBQUN4RSxjQUFJLEtBQUssR0FBRztBQUNWLGNBQUUsWUFBWTtBQUFBLFVBQ2hCO0FBQUEsUUFDRjtBQUFBLE1BQ0Y7QUFFQSxlQUFTLElBQUksR0FBRyxJQUFJLEtBQUssSUFBSSxVQUFVLEtBQUs7QUFDMUMsYUFBSyxRQUFRLE9BQU8sTUFBTTtBQUFBLE1BQzVCO0FBRUEsYUFBTztBQUFBLElBQ1Q7QUFBQSxJQUVRLFFBQVEsSUFBWSxRQUE4QjtBQUN4RCxZQUFNLFNBQVMsS0FBSyxPQUFPLE9BQU8sQ0FBQyxNQUFNLEVBQUUsTUFBTTtBQUNqRCxZQUFNLElBQUksT0FBTztBQUdqQixlQUFTLElBQUksR0FBRyxJQUFJLEdBQUcsS0FBSztBQUMxQixjQUFNLElBQUksT0FBTyxDQUFDO0FBQ2xCLFVBQUUsS0FBSyxFQUFFLEtBQUs7QUFDZCxVQUFFLEtBQUssRUFBRSxLQUFLO0FBQ2QsVUFBRSxTQUFTLEVBQUUsU0FBUztBQUV0QixjQUFNLFVBQVUsRUFBRSxLQUFLLEVBQUUsS0FBSyxFQUFFLEtBQUssRUFBRTtBQUN2QyxZQUFJLFVBQVUsR0FBRztBQUNmLGdCQUFNLFFBQVEsS0FBSyxLQUFLLE9BQU87QUFFL0IsZ0JBQU0sV0FBVyxLQUFLLElBQUksR0FBRyxRQUFRLEtBQUssSUFBSSxrQkFBa0IsRUFBRSxLQUFLLElBQUksS0FBSyxJQUFJLGdCQUFnQjtBQUNwRyxjQUFJLFlBQVksS0FBSyxJQUFJLFlBQVksTUFBTTtBQUN6QyxjQUFFLEtBQUs7QUFDUCxjQUFFLEtBQUs7QUFDUCxjQUFFLFVBQVU7QUFBQSxVQUNkLE9BQU87QUFDTCxrQkFBTSxRQUFRLFdBQVc7QUFDekIsY0FBRSxNQUFNO0FBQ1IsY0FBRSxNQUFNO0FBQUEsVUFDVjtBQUFBLFFBQ0Y7QUFFQSxZQUFJLEtBQUssSUFBSSxFQUFFLE1BQU0sSUFBSSxNQUFNO0FBQzdCLFlBQUUsVUFBVSxLQUFLLElBQUksR0FBRyxJQUFJLE1BQU0sRUFBRTtBQUFBLFFBQ3RDLE9BQU87QUFDTCxZQUFFLFNBQVM7QUFBQSxRQUNiO0FBQUEsTUFDRjtBQUdBLGVBQVMsSUFBSSxHQUFHLElBQUksR0FBRyxLQUFLO0FBQzFCLGNBQU0sSUFBSSxPQUFPLENBQUM7QUFDbEIsWUFBSSxDQUFDLEVBQUUsT0FBUTtBQUNmLGNBQU0sV0FDSixFQUFFLFNBQVMsWUFBWSxLQUFLLElBQUksdUJBQXVCLEtBQUssSUFBSTtBQUNsRSxjQUFNLGFBQWEsV0FBVztBQUU5QixpQkFBUyxJQUFJLEdBQUcsSUFBSSxLQUFLLFFBQVEsUUFBUSxLQUFLO0FBQzVDLGdCQUFNLEtBQUssS0FBSyxRQUFRLENBQUM7QUFDekIsZ0JBQU0sS0FBSyxFQUFFLElBQUksR0FBRztBQUNwQixnQkFBTSxLQUFLLEVBQUUsSUFBSSxHQUFHO0FBQ3BCLGdCQUFNLFNBQVMsS0FBSyxLQUFLLEtBQUs7QUFDOUIsY0FBSSxTQUFTLFlBQVk7QUFDdkIsa0JBQU0sUUFBUSxLQUFLLE1BQU0sRUFBRSxJQUFJLEVBQUUsRUFBRTtBQUNuQyxjQUFFLFNBQVM7QUFDWCxjQUFFLEtBQUs7QUFDUCxjQUFFLEtBQUs7QUFDUCxjQUFFLFNBQVM7QUFDWCxjQUFFLFlBQVk7QUFBQSxjQUNaLFNBQVMsR0FBRztBQUFBLGNBQ1osU0FBUyxHQUFHO0FBQUEsY0FDWixRQUFRLEVBQUU7QUFBQSxjQUNWLFFBQVEsRUFBRTtBQUFBLGNBQ1YsVUFBVTtBQUFBLFlBQ1o7QUFDQSxtQkFBTyxLQUFLO0FBQUEsY0FDVixNQUFNO0FBQUEsY0FDTixHQUFHLEdBQUc7QUFBQSxjQUNOLEdBQUcsR0FBRztBQUFBLGNBQ047QUFBQSxjQUNBLE9BQU8sRUFBRTtBQUFBLFlBQ1gsQ0FBQztBQUNEO0FBQUEsVUFDRjtBQUFBLFFBQ0Y7QUFBQSxNQUNGO0FBR0EsZUFBUyxJQUFJLEdBQUcsSUFBSSxHQUFHLEtBQUs7QUFDMUIsY0FBTSxJQUFJLE9BQU8sQ0FBQztBQUNsQixZQUFJLENBQUMsRUFBRSxPQUFRO0FBQ2YsaUJBQVMsSUFBSSxHQUFHLElBQUksS0FBSyxLQUFLLFFBQVEsS0FBSztBQUN6QyxnQkFBTSxNQUFNLEtBQUssS0FBSyxDQUFDO0FBQ3ZCLGdCQUFNLEtBQUssRUFBRSxJQUFJLElBQUk7QUFDckIsZ0JBQU0sS0FBSyxFQUFFLElBQUksSUFBSTtBQUNyQixnQkFBTSxVQUFVLEVBQUUsU0FBUyxLQUFLLElBQUk7QUFDcEMsZ0JBQU0sU0FBUyxLQUFLLEtBQUssS0FBSztBQUM5QixjQUFJLFNBQVMsVUFBVSxXQUFXLFNBQVMsT0FBTztBQUNoRCxrQkFBTSxPQUFPLEtBQUssS0FBSyxNQUFNO0FBQzdCLGtCQUFNLEtBQUssS0FBSztBQUNoQixrQkFBTSxLQUFLLEtBQUs7QUFDaEIsa0JBQU0sVUFBVSxVQUFVO0FBQzFCLGNBQUUsS0FBSyxLQUFLO0FBQ1osY0FBRSxLQUFLLEtBQUs7QUFFWixrQkFBTSxLQUFLLEVBQUUsS0FBSyxLQUFLLEVBQUUsS0FBSztBQUM5QixnQkFBSSxLQUFLLEdBQUc7QUFDVixvQkFBTSxJQUFJLEtBQUssSUFBSSxxQkFBcUI7QUFDeEMsZ0JBQUUsT0FBTyxJQUFJLEtBQUssS0FBSztBQUN2QixnQkFBRSxPQUFPLElBQUksS0FBSyxLQUFLO0FBQ3ZCLGtCQUFJLENBQUMsS0FBSyxNQUFNO0FBQ2QsdUJBQU8sS0FBSztBQUFBLGtCQUNWLE1BQU07QUFBQSxrQkFDTixHQUFHLElBQUksSUFBSSxLQUFLLEtBQUssSUFBSTtBQUFBLGtCQUN6QixHQUFHLElBQUksSUFBSSxLQUFLLEtBQUssSUFBSTtBQUFBLGtCQUN6QixPQUFPLENBQUM7QUFBQSxrQkFDUixPQUFPLEVBQUU7QUFBQSxnQkFDWCxDQUFDO0FBQUEsY0FDSDtBQUFBLFlBQ0Y7QUFBQSxVQUNGO0FBQUEsUUFDRjtBQUFBLE1BQ0Y7QUFHQSxlQUFTLElBQUksR0FBRyxJQUFJLEdBQUcsS0FBSztBQUMxQixjQUFNLElBQUksT0FBTyxDQUFDO0FBQ2xCLFlBQUksQ0FBQyxFQUFFLE9BQVE7QUFDZixjQUFNLElBQUksRUFBRTtBQUNaLGNBQU0sSUFBSSxLQUFLLElBQUk7QUFFbkIsWUFBSSxFQUFFLElBQUksSUFBSSxHQUFHO0FBQ2YsWUFBRSxJQUFJO0FBQ04sY0FBSSxFQUFFLEtBQUssR0FBRztBQUNaLGtCQUFNLFNBQVMsQ0FBQyxFQUFFO0FBQ2xCLGNBQUUsS0FBSyxTQUFTO0FBQ2hCLGNBQUUsTUFBTTtBQUNSLGNBQUUsVUFBVSxFQUFFLEtBQUs7QUFDbkIsZ0JBQUksU0FBUyxNQUFNO0FBQ2pCLHFCQUFPLEtBQUssRUFBRSxNQUFNLFdBQVcsR0FBRyxHQUFHLEdBQUcsRUFBRSxHQUFHLE9BQU8sUUFBUSxPQUFPLEVBQUUsS0FBSyxDQUFDO0FBQUEsWUFDN0U7QUFBQSxVQUNGO0FBQUEsUUFDRixXQUFXLEVBQUUsSUFBSSxJQUFJLEdBQUc7QUFDdEIsWUFBRSxJQUFJLElBQUk7QUFDVixjQUFJLEVBQUUsS0FBSyxHQUFHO0FBQ1osa0JBQU0sU0FBUyxFQUFFO0FBQ2pCLGNBQUUsS0FBSyxDQUFDLFNBQVM7QUFDakIsY0FBRSxNQUFNO0FBQ1IsY0FBRSxVQUFVLEVBQUUsS0FBSztBQUNuQixnQkFBSSxTQUFTLE1BQU07QUFDakIscUJBQU8sS0FBSyxFQUFFLE1BQU0sV0FBVyxHQUFHLEdBQUcsR0FBRyxFQUFFLEdBQUcsT0FBTyxRQUFRLE9BQU8sRUFBRSxLQUFLLENBQUM7QUFBQSxZQUM3RTtBQUFBLFVBQ0Y7QUFBQSxRQUNGO0FBRUEsWUFBSSxFQUFFLElBQUksSUFBSSxHQUFHO0FBQ2YsWUFBRSxJQUFJO0FBQ04sY0FBSSxFQUFFLEtBQUssR0FBRztBQUNaLGtCQUFNLFNBQVMsQ0FBQyxFQUFFO0FBQ2xCLGNBQUUsS0FBSyxTQUFTO0FBQ2hCLGNBQUUsTUFBTTtBQUNSLGNBQUUsVUFBVSxFQUFFLEtBQUs7QUFDbkIsZ0JBQUksU0FBUyxNQUFNO0FBQ2pCLHFCQUFPLEtBQUssRUFBRSxNQUFNLFdBQVcsR0FBRyxFQUFFLEdBQUcsR0FBRyxHQUFHLE9BQU8sUUFBUSxPQUFPLEVBQUUsS0FBSyxDQUFDO0FBQUEsWUFDN0U7QUFBQSxVQUNGO0FBQUEsUUFDRixXQUFXLEVBQUUsSUFBSSxJQUFJLEdBQUc7QUFDdEIsWUFBRSxJQUFJLElBQUk7QUFDVixjQUFJLEVBQUUsS0FBSyxHQUFHO0FBQ1osa0JBQU0sU0FBUyxFQUFFO0FBQ2pCLGNBQUUsS0FBSyxDQUFDLFNBQVM7QUFDakIsY0FBRSxNQUFNO0FBQ1IsY0FBRSxVQUFVLEVBQUUsS0FBSztBQUNuQixnQkFBSSxTQUFTLE1BQU07QUFDakIscUJBQU8sS0FBSyxFQUFFLE1BQU0sV0FBVyxHQUFHLEVBQUUsR0FBRyxHQUFHLEdBQUcsT0FBTyxRQUFRLE9BQU8sRUFBRSxLQUFLLENBQUM7QUFBQSxZQUM3RTtBQUFBLFVBQ0Y7QUFBQSxRQUNGO0FBQUEsTUFDRjtBQUdBLGVBQVMsT0FBTyxHQUFHLE9BQU8sR0FBRyxRQUFRO0FBQ25DLGlCQUFTLElBQUksR0FBRyxJQUFJLEdBQUcsS0FBSztBQUMxQixnQkFBTSxJQUFJLE9BQU8sQ0FBQztBQUNsQixjQUFJLENBQUMsRUFBRSxPQUFRO0FBQ2YsbUJBQVMsSUFBSSxJQUFJLEdBQUcsSUFBSSxHQUFHLEtBQUs7QUFDOUIsa0JBQU0sSUFBSSxPQUFPLENBQUM7QUFDbEIsZ0JBQUksQ0FBQyxFQUFFLE9BQVE7QUFFZixrQkFBTSxLQUFLLEVBQUUsSUFBSSxFQUFFO0FBQ25CLGtCQUFNLEtBQUssRUFBRSxJQUFJLEVBQUU7QUFDbkIsa0JBQU0sVUFBVSxFQUFFLFNBQVMsRUFBRTtBQUM3QixrQkFBTSxTQUFTLEtBQUssS0FBSyxLQUFLO0FBRTlCLGdCQUFJLFNBQVMsVUFBVSxTQUFTO0FBQzlCLG9CQUFNLE9BQU8sS0FBSyxLQUFLLE1BQU07QUFDN0Isb0JBQU0sS0FBSyxPQUFPLE9BQU8sS0FBSyxPQUFPO0FBQ3JDLG9CQUFNLEtBQUssT0FBTyxPQUFPLEtBQUssT0FBTztBQUVyQyxvQkFBTSxXQUFXLElBQUksRUFBRTtBQUN2QixvQkFBTSxXQUFXLElBQUksRUFBRTtBQUN2QixvQkFBTSxhQUFhLFdBQVc7QUFHOUIsb0JBQU0sVUFBVSxVQUFVO0FBQzFCLGtCQUFJLFVBQVUsTUFBUTtBQUNwQixzQkFBTSxhQUFjLFVBQVUsT0FBUTtBQUN0QyxrQkFBRSxLQUFLLEtBQUssYUFBYTtBQUN6QixrQkFBRSxLQUFLLEtBQUssYUFBYTtBQUN6QixrQkFBRSxLQUFLLEtBQUssYUFBYTtBQUN6QixrQkFBRSxLQUFLLEtBQUssYUFBYTtBQUFBLGNBQzNCO0FBR0Esb0JBQU0sTUFBTSxFQUFFLEtBQUssRUFBRTtBQUNyQixvQkFBTSxNQUFNLEVBQUUsS0FBSyxFQUFFO0FBQ3JCLG9CQUFNLEtBQUssTUFBTSxLQUFLLE1BQU07QUFFNUIsa0JBQUksS0FBSyxHQUFHO0FBQ1Ysc0JBQU0sZUFBZSxFQUFFLFNBQVMsYUFBYSxFQUFFLFNBQVM7QUFDeEQsc0JBQU0sSUFBSSxlQUFlLEtBQUssSUFBSSxxQkFBcUIsS0FBSyxJQUFJO0FBQ2hFLHNCQUFNLFdBQVksRUFBRSxJQUFJLEtBQUssS0FBTTtBQUVuQyxrQkFBRSxNQUFNLFdBQVcsS0FBSztBQUN4QixrQkFBRSxNQUFNLFdBQVcsS0FBSztBQUN4QixrQkFBRSxNQUFNLFdBQVcsS0FBSztBQUN4QixrQkFBRSxNQUFNLFdBQVcsS0FBSztBQUd4QixzQkFBTSxLQUFLLENBQUM7QUFDWixzQkFBTSxLQUFLO0FBQ1gsc0JBQU0sS0FBSyxNQUFNLEtBQUssTUFBTTtBQUM1QixzQkFBTSxZQUFZO0FBQ2xCLHNCQUFNLEtBQUssS0FBSyxJQUFJLENBQUMsWUFBWSxVQUFVLEtBQUssSUFBSSxZQUFZLFVBQVUsQ0FBQyxLQUFLLFVBQVUsQ0FBQztBQUMzRixrQkFBRSxNQUFNLEtBQUssS0FBSztBQUNsQixrQkFBRSxNQUFNLEtBQUssS0FBSztBQUNsQixrQkFBRSxNQUFNLEtBQUssS0FBSztBQUNsQixrQkFBRSxNQUFNLEtBQUssS0FBSztBQUNsQixrQkFBRSxVQUFXLE1BQU0sRUFBRSxPQUFPLEVBQUUsVUFBVztBQUN6QyxrQkFBRSxVQUFXLE1BQU0sRUFBRSxPQUFPLEVBQUUsVUFBVztBQUV6QyxzQkFBTSxjQUFjLENBQUM7QUFDckIsb0JBQUksU0FBUyxLQUFLLGNBQWMsTUFBTTtBQUNwQyx5QkFBTyxLQUFLO0FBQUEsb0JBQ1YsTUFBTSxlQUFlLGlCQUFpQjtBQUFBLG9CQUN0QyxHQUFHLEVBQUUsSUFBSSxLQUFLLEVBQUU7QUFBQSxvQkFDaEIsR0FBRyxFQUFFLElBQUksS0FBSyxFQUFFO0FBQUEsb0JBQ2hCLE9BQU87QUFBQSxvQkFDUCxPQUFPLEVBQUU7QUFBQSxvQkFDVCxPQUFPLEVBQUU7QUFBQSxrQkFDWCxDQUFDO0FBQUEsZ0JBQ0g7QUFBQSxjQUNGO0FBQUEsWUFDRjtBQUFBLFVBQ0Y7QUFBQSxRQUNGO0FBQUEsTUFDRjtBQUFBLElBQ0Y7QUFBQTtBQUFBO0FBQUE7QUFBQTtBQUFBLElBTU8sZ0JBQ0wsUUFDQSxRQUNBLE9BQ0EsWUFBb0IsTUFTcEI7QUFDQSxZQUFNLEtBQUssS0FBSyxJQUFJLEtBQUs7QUFDekIsWUFBTSxLQUFLLEtBQUssSUFBSSxLQUFLO0FBQ3pCLFlBQU0sS0FBSyxLQUFLLElBQUk7QUFFcEIsVUFBSSxRQUFRO0FBQ1osVUFBSSxVQUF1QztBQUMzQyxVQUFJLFVBQXdCO0FBRzVCLFVBQUksS0FBSyxPQUFPO0FBQ2QsY0FBTSxLQUFLLEtBQUssVUFBVTtBQUMxQixZQUFJLElBQUksS0FBSyxJQUFJLE9BQU87QUFDdEIsa0JBQVE7QUFDUixvQkFBVTtBQUFBLFFBQ1o7QUFBQSxNQUNGLFdBQVcsS0FBSyxNQUFNO0FBQ3BCLGNBQU0sS0FBSyxJQUFJLEtBQUssVUFBVTtBQUM5QixZQUFJLElBQUksS0FBSyxJQUFJLE9BQU87QUFDdEIsa0JBQVE7QUFDUixvQkFBVTtBQUFBLFFBQ1o7QUFBQSxNQUNGO0FBRUEsVUFBSSxLQUFLLE9BQU87QUFDZCxjQUFNLEtBQUssS0FBSyxVQUFVO0FBQzFCLFlBQUksSUFBSSxLQUFLLElBQUksT0FBTztBQUN0QixrQkFBUTtBQUNSLG9CQUFVO0FBQUEsUUFDWjtBQUFBLE1BQ0YsV0FBVyxLQUFLLE1BQU07QUFDcEIsY0FBTSxLQUFLLElBQUksS0FBSyxVQUFVO0FBQzlCLFlBQUksSUFBSSxLQUFLLElBQUksT0FBTztBQUN0QixrQkFBUTtBQUNSLG9CQUFVO0FBQUEsUUFDWjtBQUFBLE1BQ0Y7QUFHQSxpQkFBVyxLQUFLLEtBQUssUUFBUTtBQUMzQixZQUFJLENBQUMsRUFBRSxVQUFVLEVBQUUsU0FBUyxVQUFXO0FBQ3ZDLGNBQU0sTUFBTSxTQUFTLEVBQUU7QUFDdkIsY0FBTSxNQUFNLFNBQVMsRUFBRTtBQUN2QixjQUFNLE9BQU8sS0FBSyxFQUFFO0FBQ3BCLGNBQU0sSUFBSSxNQUFNLEtBQUssTUFBTTtBQUMzQixjQUFNLElBQUksTUFBTSxNQUFNLE1BQU0sTUFBTSxPQUFPO0FBQ3pDLGNBQU0sT0FBTyxJQUFJLElBQUk7QUFDckIsWUFBSSxRQUFRLEdBQUc7QUFDYixnQkFBTSxJQUFJLENBQUMsSUFBSSxLQUFLLEtBQUssSUFBSTtBQUM3QixjQUFJLElBQUksUUFBUyxJQUFJLE9BQU87QUFDMUIsb0JBQVE7QUFDUixzQkFBVTtBQUNWLHNCQUFVO0FBQUEsVUFDWjtBQUFBLFFBQ0Y7QUFBQSxNQUNGO0FBRUEsWUFBTSxPQUFPLFNBQVMsS0FBSztBQUMzQixZQUFNLE9BQU8sU0FBUyxLQUFLO0FBRTNCLFVBQUksWUFBWSxVQUFVLFNBQVM7QUFDakMsY0FBTSxLQUFLLFFBQVEsSUFBSTtBQUN2QixjQUFNLEtBQUssUUFBUSxJQUFJO0FBQ3ZCLGNBQU0sTUFBTSxLQUFLLE1BQU0sSUFBSSxFQUFFLEtBQUs7QUFDbEMsZUFBTztBQUFBLFVBQ0w7QUFBQSxVQUNBO0FBQUEsVUFDQTtBQUFBLFVBQ0EsVUFBVSxRQUFRO0FBQUEsVUFDbEIsVUFBVSxRQUFRO0FBQUEsVUFDbEIsYUFBYSxLQUFLO0FBQUEsVUFDbEIsYUFBYSxLQUFLO0FBQUEsUUFDcEI7QUFBQSxNQUNGO0FBRUEsYUFBTyxFQUFFLE1BQU0sTUFBTSxRQUFRO0FBQUEsSUFDL0I7QUFBQTtBQUFBO0FBQUE7QUFBQSxJQUtPLGlCQUFpQixNQUFnRTtBQUN0RixVQUFJLFNBQVMsU0FBUztBQUNwQixhQUFLLFVBQVU7QUFDZjtBQUFBLE1BQ0Y7QUFFQSxXQUFLLFNBQVMsQ0FBQztBQUNmLFlBQU0sTUFBTSxLQUFLO0FBRWpCLFVBQUksU0FBUyxVQUFVO0FBRXJCLGFBQUssT0FBTyxLQUFLLFlBQVksTUFBTSxTQUFTLE1BQU0sTUFBTSxHQUFHLENBQUM7QUFDNUQsYUFBSyxPQUFPLEtBQUssWUFBWSxNQUFNLFNBQVMsTUFBTSxNQUFNLEdBQUcsQ0FBQztBQUM1RCxhQUFLLE9BQU8sS0FBSyxZQUFZLFNBQVMsU0FBUyxLQUFLLEtBQUssR0FBRyxDQUFDO0FBQzdELGFBQUssT0FBTyxLQUFLLFlBQVksV0FBVyxXQUFXLEtBQUssSUFBSSxZQUFZLEdBQUcsQ0FBQztBQUFBLE1BQzlFLFdBQVcsU0FBUyxZQUFZO0FBRTlCLGFBQUssT0FBTyxLQUFLLFlBQVksTUFBTSxTQUFTLE1BQU0sTUFBTSxHQUFHLENBQUM7QUFDNUQsYUFBSyxPQUFPLEtBQUssWUFBWSxTQUFTLFNBQVMsTUFBTSxNQUFNLEdBQUcsQ0FBQztBQUMvRCxhQUFLLE9BQU8sS0FBSyxZQUFZLFdBQVcsV0FBVyxNQUFNLElBQUksWUFBWSxHQUFHLENBQUM7QUFBQSxNQUMvRSxXQUFXLFNBQVMsUUFBUTtBQUUxQixhQUFLLE9BQU8sS0FBSyxZQUFZLE1BQU0sU0FBUyxLQUFLLE1BQU0sR0FBRyxDQUFDO0FBQzNELGFBQUssT0FBTyxLQUFLLFlBQVksTUFBTSxTQUFTLE1BQU0sTUFBTSxHQUFHLENBQUM7QUFDNUQsYUFBSyxPQUFPLEtBQUssWUFBWSxXQUFXLFdBQVcsS0FBSyxJQUFJLFlBQVksR0FBRyxDQUFDO0FBQUEsTUFDOUUsV0FBVyxTQUFTLFNBQVM7QUFFM0IsYUFBSyxPQUFPLEtBQUssWUFBWSxNQUFNLFNBQVMsTUFBTSxNQUFNLEdBQUcsQ0FBQztBQUM1RCxhQUFLLE9BQU8sS0FBSyxZQUFZLE1BQU0sU0FBUyxNQUFNLE1BQU0sR0FBRyxDQUFDO0FBQzVELGFBQUssT0FBTyxLQUFLLFlBQVksU0FBUyxTQUFTLE1BQU0sTUFBTSxHQUFHLENBQUM7QUFDL0QsYUFBSyxPQUFPLEtBQUssWUFBWSxXQUFXLFdBQVcsS0FBSyxJQUFJLFlBQVksR0FBRyxDQUFDO0FBQUEsTUFDOUU7QUFBQSxJQUNGO0FBQUEsRUFDRjs7O0FDMW5CTyxXQUFTLGNBQ2QsT0FDQSxPQUNBLFFBQ0EsVUFBVSxNQUNFO0FBQ1osVUFBTSxNQUFNLE1BQU07QUFDbEIsVUFBTSxRQUFRLFdBQVcsSUFBSSxJQUFJLGFBQWEsSUFBSTtBQUNsRCxVQUFNLFVBQVUsV0FBVyxHQUFHO0FBRzlCLFVBQU0sZUFBNEIsQ0FBQztBQUNuQyxRQUFJLE1BQU0sU0FBUyxXQUFXO0FBQzVCLFlBQU0sVUFBcUIsV0FBVyxJQUFJLFVBQVU7QUFDcEQsWUFBTSxhQUNILFdBQVcsS0FBSyxNQUFNLGVBQWUsZ0JBQ3JDLFdBQVcsS0FBSyxNQUFNLGVBQWU7QUFDeEMsVUFBSSxZQUFZO0FBQ2QscUJBQWEsS0FBSyxPQUFPO0FBQUEsTUFDM0IsT0FBTztBQUNMLHFCQUFhLEtBQUssT0FBTztBQUN6QixZQUFJLE1BQU0sZUFBZSxZQUFZO0FBQ25DLHVCQUFhLEtBQUssT0FBTztBQUFBLFFBQzNCO0FBQUEsTUFDRjtBQUFBLElBQ0YsT0FBTztBQUNMLG1CQUFhLEtBQUssU0FBUyxTQUFTLE9BQU87QUFBQSxJQUM3QztBQUVBLFVBQU0sVUFBVSxNQUFNLE9BQU87QUFBQSxNQUMzQixDQUFDLE1BQU0sRUFBRSxVQUFVLGFBQWEsU0FBUyxFQUFFLElBQUk7QUFBQSxJQUNqRDtBQUdBLFVBQU0sY0FBd0IsQ0FBQztBQUMvQixVQUFNLFVBQVU7QUFDaEIsYUFBUyxJQUFJLEdBQUcsSUFBSSxTQUFTLEtBQUs7QUFDaEMsWUFBTSxJQUFJLEtBQUssVUFBVTtBQUN6QixZQUFNLElBQUksSUFBSSxlQUFlLEtBQUssSUFBSSxlQUFlLElBQUk7QUFDekQsVUFBSSx3QkFBd0IsTUFBTSxRQUFRLEdBQUcsT0FBTyxHQUFHLEdBQUc7QUFDeEQsb0JBQVksS0FBSyxDQUFDO0FBQUEsTUFDcEI7QUFBQSxJQUNGO0FBQ0EsUUFBSSxZQUFZLFdBQVcsR0FBRztBQUM1QixrQkFBWSxLQUFLLEdBQUc7QUFBQSxJQUN0QjtBQUVBLFFBQUksWUFBWTtBQUNoQixRQUFJLFdBQThCO0FBRWxDLFVBQU0sY0FBYyxDQUNsQixJQUNBLElBQ0EsSUFDQSxJQUNBLFlBQ0EsY0FDWTtBQUNaLFlBQU0sS0FBSyxLQUFLO0FBQ2hCLFlBQU0sS0FBSyxLQUFLO0FBQ2hCLFlBQU0sUUFBUSxLQUFLLEtBQUssS0FBSztBQUM3QixVQUFJLFFBQVEsS0FBTSxRQUFPO0FBQ3pCLGlCQUFXLEtBQUssTUFBTSxRQUFRO0FBQzVCLFlBQUksQ0FBQyxFQUFFLFVBQVUsRUFBRSxTQUFTLGFBQWEsVUFBVSxJQUFJLEVBQUUsRUFBRSxFQUFHO0FBQzlELGNBQU0sSUFBSSxLQUFLLElBQUksR0FBRyxLQUFLLElBQUksS0FBSyxFQUFFLElBQUksTUFBTSxNQUFNLEVBQUUsSUFBSSxNQUFNLE1BQU0sS0FBSyxDQUFDO0FBQzlFLGNBQU0sS0FBSyxLQUFLLEtBQUs7QUFDckIsY0FBTSxLQUFLLEtBQUssS0FBSztBQUNyQixjQUFNLE9BQU8sS0FBSyxNQUFNLEVBQUUsSUFBSSxJQUFJLEVBQUUsSUFBSSxFQUFFO0FBQzFDLFlBQUksT0FBTyxhQUFhLEVBQUUsU0FBUyxNQUFNO0FBQ3ZDLGlCQUFPO0FBQUEsUUFDVDtBQUFBLE1BQ0Y7QUFDQSxhQUFPO0FBQUEsSUFDVDtBQUVBLGVBQVcsUUFBUSxTQUFTO0FBQzFCLGlCQUFXLE1BQU0sU0FBUztBQUV4QixjQUFNLFFBQVEsR0FBRyxJQUFJLEtBQUs7QUFDMUIsY0FBTSxRQUFRLEdBQUcsSUFBSSxLQUFLO0FBQzFCLGNBQU0sYUFBYSxLQUFLLE1BQU0sT0FBTyxLQUFLO0FBQzFDLFlBQUksYUFBYSxLQUFNO0FBQ3ZCLGNBQU0sU0FBUyxRQUFRO0FBQ3ZCLGNBQU0sU0FBUyxRQUFRO0FBR3ZCLGNBQU0sY0FBYyxJQUFJLGdCQUFnQixJQUFJO0FBQzVDLGNBQU0sU0FBUyxLQUFLLElBQUksU0FBUztBQUNqQyxjQUFNLFNBQVMsS0FBSyxJQUFJLFNBQVM7QUFHakMsWUFDRSxTQUFTLElBQUksaUJBQ2IsU0FBUyxJQUFJLElBQUksaUJBQ2pCLFNBQVMsSUFBSSxpQkFDYixTQUFTLElBQUksSUFBSSxlQUNqQjtBQUNBO0FBQUEsUUFDRjtBQUVBLGNBQU0sU0FBUyxvQkFBSSxJQUFZLENBQUMsS0FBSyxFQUFFLENBQUM7QUFDeEMsY0FBTSxvQkFBb0I7QUFBQSxVQUN4QixLQUFLO0FBQUEsVUFDTCxLQUFLO0FBQUEsVUFDTCxHQUFHO0FBQUEsVUFDSCxHQUFHO0FBQUEsVUFDSCxJQUFJLGFBQWE7QUFBQSxVQUNqQjtBQUFBLFFBQ0Y7QUFDQSxZQUFJLENBQUMsa0JBQW1CO0FBRXhCLG1CQUFXLE1BQU0sYUFBYTtBQUM1QixnQkFBTSxXQUFXLFNBQVM7QUFDMUIsZ0JBQU0sV0FBVyxTQUFTO0FBQzFCLGdCQUFNLG1CQUFtQixLQUFLLE1BQU0sVUFBVSxRQUFRO0FBQ3RELGNBQUksbUJBQW1CLEtBQU07QUFFN0IsZ0JBQU0sV0FBVyxXQUFXO0FBQzVCLGdCQUFNLFdBQVcsV0FBVztBQUc1QixnQkFBTSxTQUFTLFdBQVcsU0FBUyxXQUFXO0FBQzlDLGNBQUksU0FBUyxLQUFNO0FBRW5CLGdCQUFNLHFCQUFxQjtBQUFBLFlBQ3pCO0FBQUEsWUFDQTtBQUFBLFlBQ0E7QUFBQSxZQUNBO0FBQUEsWUFDQSxJQUFJLGdCQUFnQjtBQUFBLFlBQ3BCO0FBQUEsVUFDRjtBQUNBLGNBQUksQ0FBQyxtQkFBb0I7QUFHekIsZ0JBQU0sWUFBWSxLQUFLLFNBQVMsVUFBVSxPQUFPO0FBQ2pELGdCQUFNLGFBQWEsU0FBUyxTQUFTO0FBQ3JDLGdCQUFNLGVBQWUsYUFBYSxtQkFBbUIsUUFBUTtBQUM3RCxnQkFBTSxRQUFRLGFBQWEsWUFBWTtBQUV2QyxjQUFJLFFBQVEsV0FBVztBQUNyQix3QkFBWTtBQUNaLGtCQUFNLFFBQVEsS0FBSyxNQUFNLFVBQVUsUUFBUTtBQUMzQyxrQkFBTSxXQUNKLFFBQVEsbUJBQW1CLE9BQU8sYUFBYSxRQUFRLEtBQUssSUFBSSxNQUFNLE1BQU07QUFDOUUsdUJBQVc7QUFBQSxjQUNULFVBQVU7QUFBQSxjQUNWO0FBQUEsY0FDQSxPQUFPLEtBQUssSUFBSSxNQUFNLEtBQUssSUFBSSxNQUFNLFFBQVEsQ0FBQztBQUFBLFlBQ2hEO0FBQUEsVUFDRjtBQUFBLFFBQ0Y7QUFBQSxNQUNGO0FBQUEsSUFDRjtBQUdBLFFBQUksQ0FBQyxVQUFVO0FBQ2IsWUFBTSxLQUFLLFlBQVksS0FBSyxNQUFNLFlBQVksU0FBUyxDQUFDLENBQUM7QUFDekQsWUFBTSxTQUFTLFFBQVEsQ0FBQyxLQUFLLE1BQU0sT0FBTyxLQUFLLENBQUMsTUFBTSxFQUFFLFVBQVUsRUFBRSxTQUFTLFNBQVM7QUFDdEYsWUFBTSxLQUFLLFNBQVMsT0FBTyxJQUFJO0FBQy9CLFlBQU0sS0FBSyxTQUFTLE9BQU8sSUFBSTtBQUMvQixpQkFBVztBQUFBLFFBQ1QsVUFBVTtBQUFBLFFBQ1YsT0FBTyxLQUFLLE1BQU0sS0FBSyxPQUFPLEtBQUssRUFBRSxLQUFLLEtBQUssT0FBTyxJQUFJLE9BQU87QUFBQSxRQUNqRSxPQUFPLE9BQU8sS0FBSyxPQUFPLElBQUk7QUFBQSxNQUNoQztBQUFBLElBQ0Y7QUFHQSxVQUFNLGFBQWEsSUFBSSxXQUFXO0FBQ2xDLGFBQVMsVUFBVSxLQUFLLE9BQU8sSUFBSSxJQUFJLEtBQUs7QUFDNUMsYUFBUyxRQUFRLEtBQUssSUFBSSxNQUFNLEtBQUssSUFBSSxNQUFNLFNBQVMsU0FBUyxLQUFLLE9BQU8sSUFBSSxJQUFJLEtBQUssSUFBSSxDQUFDO0FBRS9GLFdBQU87QUFBQSxFQUNUOzs7QUMvR0EsV0FBUyxRQUFRLEdBQW1CO0FBQ2xDLFdBQU8sT0FBTyxTQUFTLENBQUMsSUFBSSxLQUFLLElBQUksR0FBRyxLQUFLLElBQUksR0FBRyxDQUFDLENBQUMsSUFBSTtBQUFBLEVBQzVEO0FBRUEsaUJBQWUsY0FBYyxLQUFzQztBQUNqRSxVQUFNLE1BQU0sTUFBTSxVQUEwQixLQUFLLElBQUk7QUFDckQsV0FBTyxPQUFPLFFBQVEsWUFBWSxNQUFNO0FBQUEsRUFDMUM7QUFFQSxXQUFTLGVBQWUsS0FBYSxPQUFzQjtBQUN6RCxTQUFLLFVBQVUsS0FBSyxLQUFLO0FBQUEsRUFDM0I7QUFHTyxXQUFTLFlBQVksVUFBd0IsQ0FBQyxHQUFpQjtBQUNwRSxRQUFJLFlBQVksUUFBUSxRQUFRLGFBQWEsR0FBRztBQUNoRCxRQUFJLFlBQVksUUFBUSxRQUFRLGFBQWEsR0FBRztBQUNoRCxRQUFJLFFBQVEsUUFBUSxRQUFRLFNBQVMsS0FBSztBQUMxQyxVQUFNLGlCQUFpQixRQUFRO0FBQy9CLFVBQU0scUJBQXFCLEtBQUssSUFBSSxHQUFHLFFBQVEsc0JBQXNCLEVBQUU7QUFDdkUsVUFBTSxNQUFNLFFBQVEsUUFBUSxNQUFNLFlBQVksSUFBSTtBQUVsRCxRQUFJLE1BQTJCO0FBQy9CLFFBQUksYUFBOEI7QUFDbEMsUUFBSSxVQUEyQjtBQUMvQixRQUFJLFVBQTJCO0FBQy9CLFFBQUksV0FBVztBQUNmLFFBQUksb0JBQW9CO0FBRXhCLFVBQU0sV0FBVyxvQkFBSSxJQUF5QjtBQUM5QyxVQUFNLFVBQVUsb0JBQUksSUFBeUI7QUFDN0MsVUFBTSxlQUFlLG9CQUFJLElBQTJCO0FBQ3BELFVBQU0saUJBQWlCLG9CQUFJLElBQVk7QUFDdkMsVUFBTSxpQkFBaUIsb0JBQUksSUFBeUM7QUFDcEUsVUFBTSxZQUFZLG9CQUFJLElBQW9CO0FBRTFDLFFBQUksYUFJTztBQUNYLFFBQUksYUFBeUQ7QUFDN0QsUUFBSSxnQkFBK0I7QUFDbkMsUUFBSSxnQkFBZ0I7QUFFcEIsUUFBSSxnQkFBZ0I7QUFDbEIsV0FBSyxjQUFjLGNBQWMsRUFBRSxLQUFLLENBQUMsVUFBVTtBQUNqRCxZQUFJLENBQUMsWUFBWSxDQUFDLHFCQUFxQixVQUFVLE1BQU07QUFDckQsa0JBQVE7QUFDUixvQkFBVTtBQUFBLFFBQ1o7QUFBQSxNQUNGLENBQUM7QUFBQSxJQUNIO0FBRUEsYUFBUyxZQUFrQjtBQUN6QixVQUFJLFdBQVksWUFBVyxLQUFLLFFBQVEsUUFBUSxJQUFJO0FBQ3BELFVBQUksUUFBUyxTQUFRLEtBQUssUUFBUTtBQUNsQyxVQUFJLFFBQVMsU0FBUSxLQUFLLFFBQVE7QUFBQSxJQUNwQztBQUVBLGFBQVMsZ0JBQXFDO0FBQzVDLFVBQUksU0FBVSxRQUFPO0FBQ3JCLFVBQUksSUFBSyxRQUFPO0FBQ2hCLFlBQU0sT0FDSixRQUFRLGtCQUNQLE1BQU07QUFDTCxjQUFNLFdBQ0osV0FBVyxnQkFDVixXQUNFO0FBQ0wsWUFBSSxDQUFDLFNBQVUsT0FBTSxJQUFJLE1BQU0sMEJBQTBCO0FBQ3pELGVBQU8sSUFBSSxTQUFTO0FBQUEsTUFDdEI7QUFDRixVQUFJO0FBQ0YsY0FBTSxLQUFLO0FBQ1gscUJBQWEsSUFBSSxXQUFXO0FBQzVCLGtCQUFVLElBQUksV0FBVztBQUN6QixrQkFBVSxJQUFJLFdBQVc7QUFDekIsZ0JBQVEsUUFBUSxVQUFVO0FBQzFCLGdCQUFRLFFBQVEsVUFBVTtBQUMxQixtQkFBVyxRQUFRLElBQUksV0FBVztBQUNsQyxrQkFBVTtBQUNWLGVBQU87QUFBQSxNQUNULFFBQVE7QUFDTixjQUFNO0FBQ04sZUFBTztBQUFBLE1BQ1Q7QUFBQSxJQUNGO0FBRUEsbUJBQWUsV0FBVyxLQUFnRDtBQUN4RSxVQUFJO0FBRUYsY0FBTSxNQUFNLE1BQU0sTUFBTSxPQUFPLEdBQUcsQ0FBQztBQUNuQyxZQUFJLENBQUMsSUFBSSxHQUFJLFFBQU87QUFDcEIsZUFBTyxNQUFNLElBQUksWUFBWTtBQUFBLE1BQy9CLFFBQVE7QUFDTixlQUFPO0FBQUEsTUFDVDtBQUFBLElBQ0Y7QUFFQSxtQkFBZSxjQUFjLFVBQStDO0FBQzFFLFVBQUksU0FBVSxRQUFPO0FBQ3JCLFlBQU0sU0FBUyxRQUFRLElBQUksUUFBUTtBQUNuQyxVQUFJLE9BQVEsUUFBTztBQUNuQixZQUFNLFdBQVcsZUFBZSxJQUFJLFFBQVE7QUFDNUMsVUFBSSxTQUFVLFFBQU87QUFFckIsWUFBTSxRQUFRLFlBQVk7QUFDeEIsWUFBSTtBQUNGLGdCQUFNLGNBQWMsYUFBYSxJQUFJLFFBQVE7QUFDN0MsY0FBSSxhQUFhO0FBQ2Ysa0JBQU07QUFDTixnQkFBSSxTQUFVLFFBQU87QUFDckIsa0JBQU0sWUFBWSxRQUFRLElBQUksUUFBUTtBQUN0QyxnQkFBSSxVQUFXLFFBQU87QUFBQSxVQUN4QjtBQUNBLGdCQUFNLFdBQVcsY0FBYztBQUMvQixjQUFJLENBQUMsU0FBVSxRQUFPO0FBQ3RCLGNBQUksUUFBUSxTQUFTLElBQUksUUFBUTtBQUNqQyxjQUFJLENBQUMsT0FBTztBQUNWLGdCQUFJLGVBQWUsSUFBSSxRQUFRLEVBQUcsUUFBTztBQUN6QyxrQkFBTSxVQUFVLE1BQU0sV0FBVyxRQUFRO0FBQ3pDLGdCQUFJLENBQUMsV0FBVyxTQUFVLFFBQU87QUFDakMsb0JBQVE7QUFBQSxVQUNWO0FBRUEsZ0JBQU0sTUFBTSxNQUFNLFNBQVMsZ0JBQWdCLE1BQU0sTUFBTSxDQUFDLENBQUM7QUFDekQsY0FBSSxTQUFVLFFBQU87QUFDckIsbUJBQVMsT0FBTyxRQUFRO0FBQ3hCLGtCQUFRLElBQUksVUFBVSxHQUFHO0FBQ3pCLGlCQUFPO0FBQUEsUUFDVCxRQUFRO0FBQ04sbUJBQVMsT0FBTyxRQUFRO0FBQ3hCLGlCQUFPO0FBQUEsUUFDVCxVQUFFO0FBQ0EseUJBQWUsT0FBTyxRQUFRO0FBQUEsUUFDaEM7QUFBQSxNQUNGLEdBQUc7QUFDSCxxQkFBZSxJQUFJLFVBQVUsSUFBSTtBQUNqQyxhQUFPO0FBQUEsSUFDVDtBQUVBLGFBQVMsUUFBUSxTQUFTLEdBQVM7QUFDakM7QUFDQSxtQkFBYTtBQUNiLHNCQUFnQjtBQUNoQixVQUFJLENBQUMsV0FBWTtBQUNqQixZQUFNLFNBQVM7QUFDZixtQkFBYTtBQUNiLFVBQUk7QUFDRixZQUFJLFNBQVMsS0FBSyxPQUFPLE9BQU8sS0FBSyxLQUFLLHlCQUF5QjtBQUNqRSxnQkFBTSxJQUFJLElBQUk7QUFDZCxpQkFBTyxLQUFLLEtBQUssd0JBQXdCLENBQUM7QUFDMUMsaUJBQU8sS0FBSyxLQUFLLGlCQUFpQixPQUFPLEtBQUssS0FBSyxPQUFPLENBQUM7QUFDM0QsaUJBQU8sS0FBSyxLQUFLLHdCQUF3QixHQUFHLElBQUksU0FBUyxHQUFJO0FBQzdELGlCQUFPLE9BQU8sS0FBSyxJQUFJLFNBQVMsR0FBSTtBQUFBLFFBQ3RDLE9BQU87QUFDTCxpQkFBTyxPQUFPLEtBQUs7QUFBQSxRQUNyQjtBQUFBLE1BQ0YsUUFBUTtBQUFBLE1BRVI7QUFBQSxJQUNGO0FBRUEsYUFBUyxZQUFZLEtBQWEsTUFBc0IsS0FBbUI7QUFDekUsc0JBQWdCO0FBQ2hCLFdBQUssY0FBYyxHQUFHLEVBQUUsS0FBSyxDQUFDLFdBQVc7QUFDdkMsWUFBSSxRQUFRLGlCQUFpQixrQkFBa0IsS0FBSztBQUNsRCwwQkFBZ0I7QUFBQSxRQUNsQjtBQUNBLFlBQUksWUFBWSxRQUFRLGlCQUFpQixDQUFDLFVBQVUsQ0FBQyxPQUFPLENBQUMsU0FBUztBQUNwRTtBQUFBLFFBQ0Y7QUFDQSxZQUFJLElBQUksVUFBVSxhQUFhO0FBQzdCLHVCQUFhLEVBQUMsS0FBSyxLQUFJO0FBQ3ZCO0FBQUEsUUFDRjtBQUNBLGNBQU0sU0FBUyxJQUFJLG1CQUFtQjtBQUN0QyxjQUFNLE9BQU8sSUFBSSxXQUFXO0FBQzVCLGNBQU0sWUFBWSxRQUFRLEtBQUssVUFBVSxDQUFDO0FBQzFDLGVBQU8sU0FBUztBQUNoQixlQUFPLE9BQU8sS0FBSyxRQUFRO0FBQzNCLGVBQU8sUUFBUSxJQUFJO0FBQ25CLGFBQUssUUFBUSxPQUFPO0FBQ3BCLGNBQU0sU0FBUyxLQUFLLElBQUksR0FBRyxLQUFLLFVBQVUsQ0FBQztBQUMzQyxZQUFJLFNBQVMsS0FBSyxLQUFLLEtBQUsseUJBQXlCO0FBQ25ELGdCQUFNLElBQUksSUFBSTtBQUNkLGVBQUssS0FBSyxpQkFBaUIsR0FBRyxDQUFDO0FBQy9CLGVBQUssS0FBSyx3QkFBd0IsV0FBVyxJQUFJLFNBQVMsR0FBSTtBQUFBLFFBQ2hFLE9BQU87QUFDTCxlQUFLLEtBQUssUUFBUTtBQUFBLFFBQ3BCO0FBQ0EsZUFBTyxVQUFVLE1BQU07QUFDckIsY0FBSSxZQUFZLFdBQVcsUUFBUTtBQUNqQyx5QkFBYTtBQUFBLFVBQ2Y7QUFBQSxRQUNGO0FBQ0EsZUFBTyxNQUFNO0FBQ2IscUJBQWEsRUFBQyxLQUFLLFFBQVEsS0FBSTtBQUFBLE1BQ2pDLENBQUM7QUFBQSxJQUNIO0FBRUEsYUFBUyxRQUFRLFVBQWtCLE9BQXVCLENBQUMsR0FBUztBQUNsRSxVQUFJLFNBQVU7QUFDZCxVQUFJLFlBQVksUUFBUSxZQUFZLGtCQUFrQixTQUFVO0FBQ2hFLGNBQVEsS0FBSyxVQUFVLENBQUM7QUFDeEIsWUFBTSxNQUFNLEVBQUU7QUFDZCxZQUFNLFdBQVcsY0FBYztBQUMvQixVQUFJLENBQUMsWUFBWSxTQUFTLFVBQVUsYUFBYTtBQUMvQyxxQkFBYSxFQUFDLEtBQUssVUFBVSxLQUFJO0FBQ2pDO0FBQUEsTUFDRjtBQUNBLGtCQUFZLFVBQVUsTUFBTSxHQUFHO0FBQUEsSUFDakM7QUFFQSxtQkFBZSxTQUF3QjtBQUNyQyxVQUFJLFNBQVU7QUFDZCxZQUFNLFdBQVcsY0FBYztBQUMvQixVQUFJLENBQUMsU0FBVTtBQUNmLFVBQUksU0FBUyxVQUFVLGFBQWE7QUFDbEMsWUFBSTtBQUNGLGdCQUFNLFNBQVMsT0FBTztBQUFBLFFBQ3hCLFFBQVE7QUFDTjtBQUFBLFFBQ0Y7QUFBQSxNQUNGO0FBQ0EsVUFBSSxTQUFTLFVBQVUsV0FBVztBQUNoQyxjQUFNLE1BQU07QUFDWixZQUFJLGNBQWMsQ0FBQyxVQUFVO0FBQzNCLGdCQUFNLEVBQUMsS0FBSyxLQUFJLElBQUk7QUFDcEIsdUJBQWE7QUFDYixzQkFBWSxLQUFLLE1BQU0sYUFBYTtBQUFBLFFBQ3RDO0FBQUEsTUFDRjtBQUFBLElBQ0Y7QUFFQSxVQUFNLFFBQVEsSUFBSSxnQkFBZ0I7QUFDbEMsVUFBTSxNQUFPLFdBQWlDO0FBQzlDLFFBQUksS0FBSyxrQkFBa0I7QUFDekIsWUFBTSxZQUFZLE1BQU07QUFDdEIsYUFBSyxPQUFPO0FBQUEsTUFDZDtBQUNBLFVBQUksaUJBQWlCLGVBQWUsV0FBVyxFQUFDLFFBQVEsTUFBTSxPQUFNLENBQUM7QUFDckUsVUFBSSxpQkFBaUIsV0FBVyxXQUFXLEVBQUMsUUFBUSxNQUFNLE9BQU0sQ0FBQztBQUFBLElBQ25FO0FBRUEsV0FBTztBQUFBLE1BQ0wsSUFBSSxVQUFVO0FBQ1osZUFBTztBQUFBLE1BQ1Q7QUFBQSxNQUNBLElBQUksVUFBVTtBQUNaLGVBQU87QUFBQSxNQUNUO0FBQUEsTUFDQSxJQUFJLFVBQVU7QUFDWixlQUFPO0FBQUEsTUFDVDtBQUFBLE1BQ0E7QUFBQSxNQUNBLE1BQU0sS0FBSyxRQUFRO0FBQ2pCLFlBQUksU0FBVSxRQUFPLEVBQUMsUUFBUSxDQUFDLEdBQUcsUUFBUSxPQUFPLEtBQUssTUFBTSxFQUFDO0FBQzdELGNBQU0sU0FBbUIsQ0FBQztBQUMxQixjQUFNLFNBQW1CLENBQUM7QUFDMUIsY0FBTSxRQUFRO0FBQUEsVUFDWixPQUFPLFFBQVEsTUFBTSxFQUFFLElBQUksQ0FBQyxDQUFDLEtBQUssR0FBRyxNQUFNO0FBQ3pDLDJCQUFlLElBQUksR0FBRztBQUN0QixrQkFBTSxRQUFRLFlBQVk7QUFDeEIsb0JBQU0sUUFBUSxNQUFNLFdBQVcsR0FBRztBQUNsQyxrQkFBSSxDQUFDLFNBQVMsVUFBVTtBQUN0Qix1QkFBTyxLQUFLLEdBQUc7QUFDZjtBQUFBLGNBQ0Y7QUFDQSxrQkFBSSxLQUFLO0FBQ1Asb0JBQUk7QUFDRix3QkFBTSxNQUFNLE1BQU0sSUFBSSxnQkFBZ0IsTUFBTSxNQUFNLENBQUMsQ0FBQztBQUNwRCxzQkFBSSxVQUFVO0FBQ1osMkJBQU8sS0FBSyxHQUFHO0FBQ2Y7QUFBQSxrQkFDRjtBQUNBLDBCQUFRLElBQUksS0FBSyxHQUFHO0FBQ3BCLHlCQUFPLEtBQUssR0FBRztBQUNmO0FBQUEsZ0JBQ0YsUUFBUTtBQUNOLHlCQUFPLEtBQUssR0FBRztBQUNmO0FBQUEsZ0JBQ0Y7QUFBQSxjQUNGO0FBQ0EsdUJBQVMsSUFBSSxLQUFLLEtBQUs7QUFDdkIscUJBQU8sS0FBSyxHQUFHO0FBQUEsWUFDakIsR0FBRztBQUNILGtCQUFNLFVBQVUsS0FBSyxRQUFRLE1BQU07QUFDakMsa0JBQUksYUFBYSxJQUFJLEdBQUcsTUFBTSxTQUFTO0FBQ3JDLDZCQUFhLE9BQU8sR0FBRztBQUFBLGNBQ3pCO0FBQUEsWUFDRixDQUFDO0FBQ0QseUJBQWEsSUFBSSxLQUFLLE9BQU87QUFDN0IsbUJBQU87QUFBQSxVQUNULENBQUM7QUFBQSxRQUNIO0FBQ0EsZUFBTyxFQUFDLFFBQVEsT0FBTTtBQUFBLE1BQ3hCO0FBQUEsTUFDQTtBQUFBLE1BQ0E7QUFBQSxNQUNBLFFBQVEsVUFBVSxPQUFPLENBQUMsR0FBRztBQUMzQixZQUFJLFlBQVksTUFBTztBQUN2QixjQUFNLFdBQVcsY0FBYztBQUMvQixZQUFJLENBQUMsWUFBWSxTQUFTLFVBQVUsZUFBZSxDQUFDLFFBQVM7QUFDN0QsY0FBTSxTQUFTLEtBQUssWUFBWTtBQUNoQyxjQUFNLElBQUksSUFBSTtBQUNkLGNBQU0sT0FBTyxVQUFVLElBQUksUUFBUTtBQUNuQyxZQUFJLFNBQVMsS0FBSyxTQUFTLFVBQWEsSUFBSSxPQUFPLE9BQVE7QUFDM0Qsa0JBQVUsSUFBSSxVQUFVLENBQUM7QUFFekIsYUFBSyxjQUFjLFFBQVEsRUFBRSxLQUFLLENBQUMsV0FBVztBQUM1QyxjQUFJLFlBQVksU0FBUyxDQUFDLFVBQVUsQ0FBQyxPQUFPLENBQUMsUUFBUztBQUN0RCxnQkFBTSxTQUFTLElBQUksbUJBQW1CO0FBQ3RDLGdCQUFNLE9BQU8sSUFBSSxXQUFXO0FBQzVCLGlCQUFPLFNBQVM7QUFDaEIsZ0JBQU0sV0FBVyxLQUFLLFFBQVE7QUFDOUIsZ0JBQU0sU0FBUyxLQUFLLFVBQVU7QUFDOUIsY0FBSSxPQUFPLGNBQWM7QUFDdkIsbUJBQU8sYUFBYSxRQUNsQixTQUFTLElBQ0wsS0FBSyxJQUFJLE1BQU0sWUFBWSxLQUFLLE9BQU8sSUFBSSxJQUFJLEtBQUssTUFBTSxJQUMxRDtBQUFBLFVBQ1I7QUFDQSxlQUFLLEtBQUssUUFBUSxRQUFRLEtBQUssVUFBVSxDQUFDO0FBQzFDLGlCQUFPLFFBQVEsSUFBSTtBQUNuQixlQUFLLFFBQVEsT0FBTztBQUNwQixpQkFBTyxNQUFNO0FBQUEsUUFDZixDQUFDO0FBQUEsTUFDSDtBQUFBLE1BQ0EsU0FBUyxNQUFNO0FBQ2IsNEJBQW9CO0FBQ3BCLGdCQUFRLFFBQVEsSUFBSTtBQUNwQixrQkFBVTtBQUNWLFlBQUksZUFBZ0IsZ0JBQWUsZ0JBQWdCLEtBQUs7QUFBQSxNQUMxRDtBQUFBLE1BQ0EsYUFBYTtBQUNYLDRCQUFvQjtBQUNwQixnQkFBUSxDQUFDO0FBQ1Qsa0JBQVU7QUFDVixZQUFJLGVBQWdCLGdCQUFlLGdCQUFnQixLQUFLO0FBQ3hELGVBQU87QUFBQSxNQUNUO0FBQUEsTUFDQSxTQUFTLE1BQU07QUFBQSxNQUNmLGFBQWEsUUFBUTtBQUNuQixvQkFBWSxRQUFRLE1BQU07QUFDMUIsa0JBQVU7QUFBQSxNQUNaO0FBQUEsTUFDQSxhQUFhLFFBQVE7QUFDbkIsb0JBQVksUUFBUSxNQUFNO0FBQzFCLGtCQUFVO0FBQUEsTUFDWjtBQUFBLE1BQ0EsVUFBVTtBQUNSLG1CQUFXO0FBQ1gsZ0JBQVE7QUFDUixjQUFNLE1BQU07QUFDWixjQUFNLFVBQVU7QUFDaEIsY0FBTTtBQUNOLHFCQUFhO0FBQ2Isa0JBQVU7QUFDVixrQkFBVTtBQUNWLGFBQUssU0FBUyxRQUFRLEVBQUUsTUFBTSxNQUFNO0FBQUEsUUFBQyxDQUFDO0FBQUEsTUFDeEM7QUFBQSxJQUNGO0FBQUEsRUFDRjs7O0FDMWJBLE1BQU0sYUFBYTtBQUFBLElBQ2pCLEtBQUs7QUFBQSxJQUNMLE9BQU87QUFBQSxJQUNQLE9BQU87QUFBQSxJQUNQLE9BQU87QUFBQSxJQUNQLFVBQVU7QUFBQSxJQUNWLFVBQVU7QUFBQSxJQUNWLE9BQU87QUFBQSxJQUNQLFNBQVM7QUFBQSxJQUNULFFBQVE7QUFBQSxJQUNSLGFBQWE7QUFBQSxJQUNiLE1BQU07QUFBQSxJQUNOLE9BQU87QUFBQSxFQUNUO0FBR0EsTUFBTSxlQUFlO0FBQ3JCLE1BQU0sbUJBQW1CO0FBQ3pCLE1BQU0sb0JBQW9CO0FBUW5CLE1BQU0sY0FBTixNQUFrQjtBQUFBLElBQ2Y7QUFBQSxJQUNBLGFBQWEsb0JBQUksSUFBWTtBQUFBLElBQzdCLGFBQWE7QUFBQSxJQUNiLGlCQUFpQjtBQUFBLElBRWpCLFdBQVc7QUFBQSxJQUNYLGVBQWU7QUFBQSxJQUNmLGNBQWM7QUFBQSxJQUNkLGNBQWM7QUFBQSxJQUVkLGdCQUFnQjtBQUFBLElBQ2hCLG1CQUFtQjtBQUFBLElBQ25CLG1CQUFtQjtBQUFBLElBQ25CLGlCQUEyQixDQUFDO0FBQUEsSUFDNUIsVUFBVTtBQUFBLElBQ1YsYUFBYTtBQUFBLElBRXJCLFlBQVksU0FBcUM7QUFDL0MsV0FBSyxXQUFXLFFBQVEsU0FBUyxZQUFZLEtBQUs7QUFDbEQsV0FBSyxlQUFlLFNBQVMsZ0JBQWdCO0FBQzdDLFdBQUssY0FBYyxLQUFLLFFBQVEsU0FBUyxlQUFlLElBQUk7QUFFNUQsV0FBSyxNQUFNLFlBQVk7QUFBQSxRQUNyQixXQUFXLEtBQUssZUFBZTtBQUFBLFFBQy9CLFdBQVcsS0FBSyxXQUFXLElBQUk7QUFBQSxRQUMvQixPQUFPO0FBQUEsUUFDUCxvQkFBb0I7QUFBQSxNQUN0QixDQUFDO0FBRUQsV0FBSyx1QkFBdUI7QUFBQSxJQUM5QjtBQUFBLElBRVEsUUFBUSxHQUFtQjtBQUNqQyxhQUFPLE9BQU8sU0FBUyxDQUFDLElBQUksS0FBSyxJQUFJLEdBQUcsS0FBSyxJQUFJLEdBQUcsQ0FBQyxDQUFDLElBQUk7QUFBQSxJQUM1RDtBQUFBLElBRVEsaUJBQXlCO0FBQy9CLFVBQUksQ0FBQyxLQUFLLGdCQUFnQixLQUFLLGVBQWUsRUFBRyxRQUFPO0FBQ3hELGFBQU8sS0FBSyxjQUFjLGdCQUFnQixLQUFLLGNBQWMsb0JBQW9CO0FBQUEsSUFDbkY7QUFBQSxJQUVRLFVBQVUsU0FBUyxPQUFhO0FBQ3RDLFlBQU0sWUFBWSxLQUFLLGVBQWU7QUFDdEMsWUFBTSxZQUFZLEtBQUssV0FBVyxJQUFJO0FBRXRDLFdBQUssSUFBSSxhQUFhLFNBQVM7QUFDL0IsV0FBSyxJQUFJLGFBQWEsU0FBUztBQUUvQixVQUFJLFVBQVUsS0FBSyxJQUFJLFdBQVcsS0FBSyxJQUFJLFNBQVM7QUFDbEQsWUFBSTtBQUNGLGdCQUFNLE1BQU0sS0FBSyxJQUFJLFFBQVE7QUFDN0IsZUFBSyxJQUFJLFFBQVEsS0FBSyxzQkFBc0IsR0FBRztBQUMvQyxlQUFLLElBQUksUUFBUSxLQUFLLGdCQUFnQixXQUFXLEtBQUssSUFBSTtBQUFBLFFBQzVELFFBQVE7QUFBQSxRQUVSO0FBQUEsTUFDRjtBQUFBLElBQ0Y7QUFBQSxJQUVRLHlCQUErQjtBQUNyQyxVQUFJLE9BQU8sV0FBVyxZQUFhO0FBQ25DLFlBQU0saUJBQWlCLE1BQU07QUFDM0IsZUFBTyxvQkFBb0IsZUFBZSxnQkFBZ0IsSUFBSTtBQUM5RCxlQUFPLG9CQUFvQixXQUFXLGdCQUFnQixJQUFJO0FBQzFELGFBQUssa0JBQWtCO0FBQUEsTUFDekI7QUFDQSxhQUFPLGlCQUFpQixlQUFlLGdCQUFnQixFQUFFLFNBQVMsTUFBTSxTQUFTLEtBQUssQ0FBQztBQUN2RixhQUFPLGlCQUFpQixXQUFXLGdCQUFnQixFQUFFLFNBQVMsTUFBTSxTQUFTLEtBQUssQ0FBQztBQUFBLElBQ3JGO0FBQUEsSUFFQSxNQUFhLFVBQXlCO0FBQ3BDLFVBQUk7QUFDRixjQUFNLE1BQU0sTUFBTSxLQUFLLElBQUksS0FBSyxVQUFVO0FBQzFDLG1CQUFXLEtBQUssSUFBSSxRQUFRO0FBQzFCLGVBQUssV0FBVyxJQUFJLENBQUM7QUFBQSxRQUN2QjtBQUVBLFlBQUksS0FBSyxrQkFBa0IsS0FBSyxnQkFBZ0IsQ0FBQyxLQUFLLFlBQVk7QUFDaEUsZUFBSyxnQkFBZ0IsR0FBRztBQUFBLFFBQzFCO0FBQUEsTUFDRixRQUFRO0FBQUEsTUFFUjtBQUFBLElBQ0Y7QUFBQSxJQUVRLGdCQUFnQixRQUFzQjtBQUM1QyxVQUFJLENBQUMsS0FBSyxrQkFBa0IsQ0FBQyxLQUFLLGdCQUFnQixLQUFLLGVBQWUsRUFBRztBQUN6RSxVQUFJLENBQUMsS0FBSyxXQUFXLElBQUksS0FBSyxLQUFLLEtBQUssV0FBWTtBQUNwRCxXQUFLLFVBQVUsS0FBSztBQUNwQixXQUFLLElBQUksUUFBUSxPQUFPLEVBQUUsTUFBTSxNQUFNLFFBQVEsR0FBSyxPQUFPLENBQUM7QUFDM0QsV0FBSyxhQUFhO0FBQUEsSUFDcEI7QUFBQSxJQUVPLG9CQUEwQjtBQUMvQixXQUFLLGlCQUFpQjtBQUN0QixXQUFLLEtBQUssSUFBSSxPQUFPO0FBQ3JCLFdBQUssZ0JBQWdCLEdBQUc7QUFBQSxJQUMxQjtBQUFBLElBRU8sY0FBYyxLQUFzQztBQUN6RCxVQUFJLE9BQU8sSUFBSSxhQUFhLFdBQVc7QUFDckMsYUFBSyxXQUFXLElBQUk7QUFBQSxNQUN0QjtBQUNBLFVBQUksT0FBTyxJQUFJLGdCQUFnQixVQUFVO0FBQ3ZDLGFBQUssY0FBYyxLQUFLLFFBQVEsSUFBSSxXQUFXO0FBQUEsTUFDakQ7QUFDQSxVQUFJLE9BQU8sSUFBSSxpQkFBaUIsV0FBVztBQUN6QyxhQUFLLGVBQWUsSUFBSTtBQUFBLE1BQzFCO0FBRUEsV0FBSyxVQUFVLElBQUk7QUFFbkIsVUFBSSxDQUFDLEtBQUssZ0JBQWdCLEtBQUssZUFBZSxHQUFHO0FBQy9DLFlBQUksS0FBSyxZQUFZO0FBQ25CLGVBQUssSUFBSSxRQUFRLEdBQUc7QUFDcEIsZUFBSyxhQUFhO0FBQUEsUUFDcEI7QUFBQSxNQUNGLFdBQVcsS0FBSyxrQkFBa0IsQ0FBQyxLQUFLLFlBQVk7QUFDbEQsYUFBSyxnQkFBZ0IsR0FBRztBQUFBLE1BQzFCO0FBQUEsSUFDRjtBQUFBLElBRU8sYUFBc0I7QUFDM0IsYUFBTyxLQUFLO0FBQUEsSUFDZDtBQUFBLElBRU8sWUFBWSxPQUFzQjtBQUN2QyxXQUFLLFdBQVc7QUFDaEIsV0FBSyxVQUFVLEtBQUs7QUFBQSxJQUN0QjtBQUFBLElBRU8sZ0JBQXlCO0FBQzlCLFdBQUssWUFBWSxDQUFDLEtBQUssUUFBUTtBQUMvQixhQUFPLEtBQUs7QUFBQSxJQUNkO0FBQUE7QUFBQSxJQUdPLFVBQW1CO0FBQ3hCLGFBQU8sS0FBSyxXQUFXO0FBQUEsSUFDekI7QUFBQSxJQUVPLFNBQVMsT0FBc0I7QUFDcEMsV0FBSyxZQUFZLEtBQUs7QUFBQSxJQUN4QjtBQUFBLElBRU8sYUFBc0I7QUFDM0IsYUFBTyxLQUFLLGNBQWM7QUFBQSxJQUM1QjtBQUFBLElBRU8saUJBQTBCO0FBQy9CLGFBQU8sS0FBSztBQUFBLElBQ2Q7QUFBQSxJQUVPLGdCQUFnQixTQUF3QjtBQUM3QyxXQUFLLGVBQWU7QUFDcEIsVUFBSSxTQUFTO0FBQ1gsYUFBSyxpQkFBaUI7QUFDdEIsYUFBSyxLQUFLLElBQUksT0FBTztBQUNyQixhQUFLLFVBQVUsSUFBSTtBQUNuQixZQUFJLENBQUMsS0FBSyxZQUFZO0FBQ3BCLGVBQUssZ0JBQWdCLEdBQUc7QUFBQSxRQUMxQjtBQUFBLE1BQ0YsT0FBTztBQUNMLGFBQUssVUFBVSxJQUFJO0FBQ25CLFlBQUksS0FBSyxZQUFZO0FBQ25CLGVBQUssSUFBSSxRQUFRLEdBQUc7QUFDcEIsZUFBSyxhQUFhO0FBQUEsUUFDcEI7QUFBQSxNQUNGO0FBQUEsSUFDRjtBQUFBLElBRU8sY0FBdUI7QUFDNUIsV0FBSyxnQkFBZ0IsQ0FBQyxLQUFLLFlBQVk7QUFDdkMsYUFBTyxLQUFLO0FBQUEsSUFDZDtBQUFBLElBRU8saUJBQXlCO0FBQzlCLGFBQU8sS0FBSztBQUFBLElBQ2Q7QUFBQSxJQUVPLGVBQWUsVUFBd0I7QUFDNUMsV0FBSyxjQUFjLEtBQUssUUFBUSxRQUFRO0FBQ3hDLFVBQUksS0FBSyxjQUFjLEtBQUssQ0FBQyxLQUFLLGNBQWM7QUFDOUMsYUFBSyxlQUFlO0FBQUEsTUFDdEI7QUFDQSxXQUFLLFVBQVUsSUFBSTtBQUNuQixVQUFJLEtBQUssZ0JBQWdCLEtBQUssY0FBYyxLQUFLLEtBQUssa0JBQWtCLENBQUMsS0FBSyxZQUFZO0FBQ3hGLGFBQUssZ0JBQWdCLEdBQUc7QUFBQSxNQUMxQixXQUFXLEtBQUssZUFBZSxLQUFLLEtBQUssWUFBWTtBQUNuRCxhQUFLLElBQUksUUFBUSxHQUFHO0FBQ3BCLGFBQUssYUFBYTtBQUFBLE1BQ3BCO0FBQUEsSUFDRjtBQUFBO0FBQUEsSUFHTyxnQkFBZ0IsUUFBdUI7QUFDNUMsVUFBSSxLQUFLLGdCQUFnQixPQUFRO0FBQ2pDLFdBQUssY0FBYztBQUNuQixXQUFLLFVBQVUsSUFBSTtBQUFBLElBQ3JCO0FBQUEsSUFFUSxRQUFRLFNBQWtDO0FBQ2hELFVBQUksS0FBSyxTQUFVO0FBQ25CLFVBQUk7QUFDRixZQUFJLE9BQU8sY0FBYyxlQUFlLE9BQU8sVUFBVSxZQUFZLFlBQVk7QUFDL0Usb0JBQVUsUUFBUSxPQUFPO0FBQUEsUUFDM0I7QUFBQSxNQUNGLFFBQVE7QUFBQSxNQUVSO0FBQUEsSUFDRjtBQUFBO0FBQUEsSUFHTyxVQUFVLFNBQXVCO0FBQ3RDLFlBQU0sSUFBSSxLQUFLLElBQUksTUFBTSxLQUFLLElBQUksR0FBRyxPQUFPLENBQUM7QUFDN0MsVUFBSSxJQUFJLEtBQU0sTUFBSyxRQUFRLENBQUM7QUFDNUIsVUFBSSxLQUFLLFlBQVksQ0FBQyxLQUFLLFdBQVcsSUFBSSxPQUFPLEVBQUc7QUFFcEQsV0FBSyxJQUFJLFFBQVEsU0FBUztBQUFBLFFBQ3hCLFFBQVEsT0FBTyxJQUFJO0FBQUEsUUFDbkIsTUFBTSxPQUFPLElBQUk7QUFBQSxRQUNqQixRQUFRO0FBQUEsUUFDUixVQUFVO0FBQUEsTUFDWixDQUFDO0FBQUEsSUFDSDtBQUFBO0FBQUEsSUFHTyxZQUFZLE9BQWUsV0FBMEI7QUFDMUQsVUFBSSxRQUFRLEtBQU07QUFDbEIsWUFBTSxRQUFRLFlBQVksSUFBSTtBQUU5QixVQUFJLFdBQVc7QUFDYixZQUFJLFFBQVEsS0FBSyxtQkFBbUIsR0FBSTtBQUN4QyxhQUFLLG1CQUFtQjtBQUFBLE1BQzFCLE9BQU87QUFDTCxZQUFJLFFBQVEsS0FBSyxnQkFBZ0IsR0FBSTtBQUNyQyxhQUFLLGdCQUFnQjtBQUFBLE1BQ3ZCO0FBR0EsYUFBTyxLQUFLLGVBQWUsU0FBUyxLQUFLLFFBQVEsS0FBSyxlQUFlLENBQUMsSUFBSSxLQUFLO0FBQzdFLGFBQUssZUFBZSxNQUFNO0FBQUEsTUFDNUI7QUFDQSxZQUFNLGFBQWEsS0FBSyxlQUFlO0FBQ3ZDLFVBQUksY0FBYyxLQUFLLENBQUMsVUFBVztBQUNuQyxXQUFLLGVBQWUsS0FBSyxLQUFLO0FBQzlCLFlBQU0sYUFBYSxLQUFLLElBQUksYUFBYTtBQUV6QyxZQUFNLFlBQVksS0FBSyxJQUFJLEtBQUssS0FBSyxJQUFJLEdBQUcsUUFBUSxJQUFJLENBQUM7QUFDekQsVUFBSSxhQUFhLFlBQVksSUFBSyxNQUFLLFFBQVEsQ0FBQztBQUNoRCxVQUFJLEtBQUssU0FBVTtBQUVuQixVQUFJLFdBQVc7QUFDYixjQUFNLE1BQU0sS0FBSyxlQUFlLE1BQU0sSUFBSSxhQUFhO0FBQ3ZELFlBQUksQ0FBQyxLQUFLLFdBQVcsSUFBSSxHQUFHLEVBQUc7QUFDL0IsYUFBSyxJQUFJLFFBQVEsS0FBSztBQUFBLFVBQ3BCLFNBQVMsT0FBTyxLQUFLLElBQUksV0FBVyxHQUFHLElBQUksUUFBUTtBQUFBLFVBQ25ELE1BQU0sT0FBTyxZQUFZO0FBQUEsVUFDekIsUUFBUTtBQUFBLFVBQ1IsVUFBVTtBQUFBLFFBQ1osQ0FBQztBQUFBLE1BQ0gsT0FBTztBQUNMLGNBQU0sT0FBTyxDQUFDLFNBQVMsU0FBUyxPQUFPO0FBQ3ZDLGNBQU0sTUFBTSxLQUFLLEtBQUssWUFBWSxLQUFLLE1BQU07QUFDN0MsWUFBSSxDQUFDLEtBQUssV0FBVyxJQUFJLEdBQUcsRUFBRztBQUMvQixhQUFLLElBQUksUUFBUSxLQUFLO0FBQUEsVUFDcEIsU0FBUyxNQUFNLEtBQUssSUFBSSxXQUFXLElBQUksSUFBSSxRQUFRO0FBQUEsVUFDbkQsTUFBTSxPQUFPLFlBQVk7QUFBQSxVQUN6QixRQUFRO0FBQUEsVUFDUixVQUFVO0FBQUEsUUFDWixDQUFDO0FBQUEsTUFDSDtBQUFBLElBQ0Y7QUFBQTtBQUFBLElBR08sZUFBZSxPQUFxQjtBQUN6QyxVQUFJLFFBQVEsSUFBSztBQUNqQixZQUFNLFFBQVEsWUFBWSxJQUFJO0FBQzlCLFVBQUksUUFBUSxLQUFLLG1CQUFtQixHQUFJO0FBQ3hDLFdBQUssbUJBQW1CO0FBRXhCLFVBQUksS0FBSyxZQUFZLENBQUMsS0FBSyxXQUFXLElBQUksU0FBUyxFQUFHO0FBQ3RELFlBQU0sWUFBWSxLQUFLLElBQUksTUFBTSxLQUFLLElBQUksR0FBRyxRQUFRLElBQUksQ0FBQztBQUUxRCxXQUFLLElBQUksUUFBUSxXQUFXO0FBQUEsUUFDMUIsUUFBUSxPQUFPLFlBQVk7QUFBQSxRQUMzQixNQUFNLE9BQU8sWUFBWTtBQUFBLFFBQ3pCLFFBQVE7QUFBQSxRQUNSLFVBQVU7QUFBQSxNQUNaLENBQUM7QUFBQSxJQUNIO0FBQUE7QUFBQSxJQUdPLFdBQVcsTUFBcUQ7QUFDckUsVUFBSSxTQUFTLFFBQVMsTUFBSyxRQUFRLENBQUMsSUFBSSxJQUFJLEVBQUUsQ0FBQztBQUFBLGVBQ3RDLFNBQVMsVUFBVyxNQUFLLFFBQVEsQ0FBQyxJQUFJLElBQUksRUFBRSxDQUFDO0FBQUEsVUFDakQsTUFBSyxRQUFRLENBQUM7QUFFbkIsVUFBSSxLQUFLLFNBQVU7QUFFbkIsVUFBSSxTQUFTLFdBQVc7QUFDdEIsWUFBSSxLQUFLLFdBQVcsSUFBSSxNQUFNLEdBQUc7QUFDL0IsZUFBSyxJQUFJLFFBQVEsUUFBUSxFQUFFLFFBQVEsTUFBTSxNQUFNLEdBQUssVUFBVSxHQUFHLENBQUM7QUFBQSxRQUNwRTtBQUNBO0FBQUEsTUFDRjtBQUVBLFVBQUksU0FBUyxTQUFTO0FBQ3BCLFlBQUksS0FBSyxXQUFXLElBQUksYUFBYSxHQUFHO0FBQ3RDLGVBQUssSUFBSSxRQUFRLGVBQWUsRUFBRSxRQUFRLE1BQU0sTUFBTSxHQUFLLFVBQVUsR0FBRyxDQUFDO0FBQUEsUUFDM0U7QUFDQTtBQUFBLE1BQ0Y7QUFFQSxVQUFJLEtBQUssV0FBVyxJQUFJLFFBQVEsR0FBRztBQUNqQyxhQUFLLElBQUksUUFBUSxVQUFVO0FBQUEsVUFDekIsUUFBUTtBQUFBLFVBQ1IsTUFBTSxPQUFPLEtBQUssT0FBTyxJQUFJO0FBQUEsVUFDN0IsVUFBVTtBQUFBLFFBQ1osQ0FBQztBQUFBLE1BQ0g7QUFBQSxJQUNGO0FBQUE7QUFBQSxJQUdPLGlCQUF1QjtBQUM1QixVQUFJLEtBQUssWUFBWSxDQUFDLEtBQUssV0FBVyxJQUFJLE9BQU8sRUFBRztBQUNwRCxXQUFLLElBQUksUUFBUSxTQUFTLEVBQUUsUUFBUSxNQUFNLE1BQU0sTUFBTSxVQUFVLEdBQUcsQ0FBQztBQUFBLElBQ3RFO0FBQUE7QUFBQSxJQUdPLGNBQW9CO0FBQ3pCLFVBQUksS0FBSyxZQUFZLENBQUMsS0FBSyxXQUFXLElBQUksT0FBTyxFQUFHO0FBQ3BELFdBQUssSUFBSSxRQUFRLFNBQVMsRUFBRSxRQUFRLEtBQUssTUFBTSxNQUFNLFVBQVUsR0FBRyxDQUFDO0FBQUEsSUFDckU7QUFBQTtBQUFBLElBR08sY0FBb0I7QUFDekIsV0FBSyxRQUFRLENBQUMsSUFBSSxJQUFJLElBQUksSUFBSSxFQUFFLENBQUM7QUFDakMsVUFBSSxLQUFLLFNBQVU7QUFDbkIsWUFBTSxNQUFNLEtBQUssSUFBSTtBQUNyQixZQUFNLE1BQU0sS0FBSyxJQUFJO0FBQ3JCLFVBQUksQ0FBQyxPQUFPLENBQUMsT0FBTyxJQUFJLFVBQVUsVUFBVztBQUU3QyxZQUFNLE1BQU0sSUFBSTtBQUNoQixZQUFNLFFBQVEsQ0FBQyxRQUFRLFFBQVEsUUFBUSxRQUFRLE1BQU07QUFDckQsWUFBTSxRQUFRLENBQUMsTUFBTSxNQUFNO0FBQ3pCLGNBQU0sSUFBSSxNQUFNLElBQUk7QUFDcEIsY0FBTSxNQUFNLElBQUksaUJBQWlCO0FBQ2pDLFlBQUksT0FBTztBQUNYLFlBQUksVUFBVSxlQUFlLE1BQU0sQ0FBQztBQUVwQyxjQUFNLElBQUksSUFBSSxXQUFXO0FBQ3pCLFVBQUUsS0FBSyxlQUFlLE1BQVEsQ0FBQztBQUMvQixVQUFFLEtBQUssd0JBQXdCLE1BQU0sSUFBSSxJQUFLO0FBQzlDLFVBQUUsS0FBSyw2QkFBNkIsTUFBUSxJQUFJLElBQUk7QUFFcEQsWUFBSSxRQUFRLENBQUMsRUFBRSxRQUFRLEdBQUc7QUFDMUIsWUFBSSxNQUFNLENBQUM7QUFDWCxZQUFJLEtBQUssSUFBSSxJQUFJO0FBQUEsTUFDbkIsQ0FBQztBQUFBLElBQ0g7QUFBQTtBQUFBLElBR08sWUFBa0I7QUFDdkIsVUFBSSxLQUFLLFlBQVksQ0FBQyxLQUFLLFdBQVcsSUFBSSxPQUFPLEVBQUc7QUFDcEQsV0FBSyxJQUFJLFFBQVEsU0FBUyxFQUFFLFFBQVEsTUFBTSxNQUFNLEdBQUssUUFBUSxNQUFNLFVBQVUsR0FBRyxDQUFDO0FBQUEsSUFDbkY7QUFBQSxFQUNGOzs7QUMvVE8sTUFBTSxrQkFBdUM7QUFBQSxJQUNsRDtBQUFBLE1BQ0UsSUFBSTtBQUFBLE1BQ0osTUFBTTtBQUFBLE1BQ04sT0FBTztBQUFBLE1BQ1AsUUFBUTtBQUFBLE1BQ1IsVUFBVTtBQUFBLE1BQ1YsT0FBTztBQUFBLE1BQ1AsT0FBTyxFQUFFLE9BQU8sR0FBRyxLQUFLLEdBQUcsTUFBTSxFQUFFO0FBQUEsTUFDbkMsV0FBVztBQUFBLE1BQ1gsU0FBUztBQUFBLE1BQ1QsVUFBVTtBQUFBLE1BQ1YsV0FBVztBQUFBLE1BQ1gsT0FBTztBQUFBLE1BQ1AsU0FBUztBQUFBLFFBQ1AsSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osS0FBSztBQUFBLFFBQ0wsUUFBUTtBQUFBLFFBQ1IsS0FBSztBQUFBLFFBQ0wsTUFBTTtBQUFBLFFBQ04sT0FBTyxDQUFDLFdBQVcsV0FBVyxTQUFTO0FBQUEsTUFDekM7QUFBQSxJQUNGO0FBQUEsSUFDQTtBQUFBLE1BQ0UsSUFBSTtBQUFBLE1BQ0osTUFBTTtBQUFBLE1BQ04sT0FBTztBQUFBLE1BQ1AsUUFBUTtBQUFBLE1BQ1IsVUFBVTtBQUFBLE1BQ1YsT0FBTztBQUFBLE1BQ1AsT0FBTyxFQUFFLE9BQU8sR0FBRyxLQUFLLEdBQUcsTUFBTSxFQUFFO0FBQUEsTUFDbkMsV0FBVztBQUFBLE1BQ1gsU0FBUztBQUFBLE1BQ1QsVUFBVTtBQUFBLE1BQ1YsV0FBVztBQUFBLE1BQ1gsT0FBTztBQUFBLE1BQ1AsU0FBUztBQUFBLFFBQ1AsSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osS0FBSztBQUFBLFFBQ0wsUUFBUTtBQUFBLFFBQ1IsS0FBSztBQUFBLFFBQ0wsTUFBTTtBQUFBLFFBQ04sT0FBTyxDQUFDLFdBQVcsV0FBVyxTQUFTO0FBQUEsTUFDekM7QUFBQSxJQUNGO0FBQUEsSUFDQTtBQUFBLE1BQ0UsSUFBSTtBQUFBLE1BQ0osTUFBTTtBQUFBLE1BQ04sT0FBTztBQUFBLE1BQ1AsUUFBUTtBQUFBLE1BQ1IsVUFBVTtBQUFBLE1BQ1YsT0FBTztBQUFBLE1BQ1AsT0FBTyxFQUFFLE9BQU8sR0FBRyxLQUFLLEdBQUcsTUFBTSxFQUFFO0FBQUEsTUFDbkMsV0FBVztBQUFBLE1BQ1gsU0FBUztBQUFBLE1BQ1QsVUFBVTtBQUFBLE1BQ1YsV0FBVztBQUFBLE1BQ1gsT0FBTztBQUFBLE1BQ1AsU0FBUztBQUFBLFFBQ1AsSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osS0FBSztBQUFBLFFBQ0wsUUFBUTtBQUFBLFFBQ1IsS0FBSztBQUFBLFFBQ0wsTUFBTTtBQUFBLFFBQ04sT0FBTyxDQUFDLFdBQVcsV0FBVyxTQUFTO0FBQUEsTUFDekM7QUFBQSxJQUNGO0FBQUEsSUFDQTtBQUFBLE1BQ0UsSUFBSTtBQUFBLE1BQ0osTUFBTTtBQUFBLE1BQ04sT0FBTztBQUFBLE1BQ1AsUUFBUTtBQUFBLE1BQ1IsVUFBVTtBQUFBLE1BQ1YsT0FBTztBQUFBLE1BQ1AsT0FBTyxFQUFFLE9BQU8sR0FBRyxLQUFLLEdBQUcsTUFBTSxFQUFFO0FBQUEsTUFDbkMsV0FBVztBQUFBLE1BQ1gsU0FBUztBQUFBLE1BQ1QsVUFBVTtBQUFBLE1BQ1YsV0FBVztBQUFBLE1BQ1gsT0FBTztBQUFBLE1BQ1AsU0FBUztBQUFBLFFBQ1AsSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osS0FBSztBQUFBLFFBQ0wsUUFBUTtBQUFBLFFBQ1IsS0FBSztBQUFBLFFBQ0wsTUFBTTtBQUFBLFFBQ04sT0FBTyxDQUFDLFdBQVcsV0FBVyxTQUFTO0FBQUEsTUFDekM7QUFBQSxJQUNGO0FBQUEsSUFDQTtBQUFBLE1BQ0UsSUFBSTtBQUFBLE1BQ0osTUFBTTtBQUFBLE1BQ04sT0FBTztBQUFBLE1BQ1AsUUFBUTtBQUFBLE1BQ1IsVUFBVTtBQUFBLE1BQ1YsT0FBTztBQUFBLE1BQ1AsT0FBTyxFQUFFLE9BQU8sR0FBRyxLQUFLLEdBQUcsTUFBTSxFQUFFO0FBQUEsTUFDbkMsV0FBVztBQUFBLE1BQ1gsU0FBUztBQUFBLE1BQ1QsVUFBVTtBQUFBLE1BQ1YsV0FBVztBQUFBLE1BQ1gsT0FBTztBQUFBLE1BQ1AsU0FBUztBQUFBLFFBQ1AsSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osS0FBSztBQUFBLFFBQ0wsUUFBUTtBQUFBLFFBQ1IsS0FBSztBQUFBLFFBQ0wsTUFBTTtBQUFBLFFBQ04sT0FBTyxDQUFDLFdBQVcsV0FBVyxTQUFTO0FBQUEsTUFDekM7QUFBQSxJQUNGO0FBQUEsSUFDQTtBQUFBLE1BQ0UsSUFBSTtBQUFBLE1BQ0osTUFBTTtBQUFBLE1BQ04sT0FBTztBQUFBLE1BQ1AsUUFBUTtBQUFBLE1BQ1IsVUFBVTtBQUFBLE1BQ1YsT0FBTztBQUFBLE1BQ1AsT0FBTyxFQUFFLE9BQU8sR0FBRyxLQUFLLEdBQUcsTUFBTSxFQUFFO0FBQUEsTUFDbkMsV0FBVztBQUFBLE1BQ1gsU0FBUztBQUFBLE1BQ1QsVUFBVTtBQUFBLE1BQ1YsV0FBVztBQUFBLE1BQ1gsT0FBTztBQUFBLE1BQ1AsU0FBUztBQUFBLFFBQ1AsSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osS0FBSztBQUFBLFFBQ0wsUUFBUTtBQUFBLFFBQ1IsS0FBSztBQUFBLFFBQ0wsTUFBTTtBQUFBLFFBQ04sT0FBTyxDQUFDLFdBQVcsV0FBVyxTQUFTO0FBQUEsTUFDekM7QUFBQSxJQUNGO0FBQUEsSUFDQTtBQUFBLE1BQ0UsSUFBSTtBQUFBLE1BQ0osTUFBTTtBQUFBLE1BQ04sT0FBTztBQUFBLE1BQ1AsUUFBUTtBQUFBLE1BQ1IsVUFBVTtBQUFBLE1BQ1YsT0FBTztBQUFBLE1BQ1AsT0FBTyxFQUFFLE9BQU8sR0FBRyxLQUFLLEdBQUcsTUFBTSxFQUFFO0FBQUEsTUFDbkMsV0FBVztBQUFBLE1BQ1gsU0FBUztBQUFBLE1BQ1QsVUFBVTtBQUFBLE1BQ1YsV0FBVztBQUFBLE1BQ1gsT0FBTztBQUFBLE1BQ1AsU0FBUztBQUFBLFFBQ1AsSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osS0FBSztBQUFBLFFBQ0wsUUFBUTtBQUFBLFFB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QVMsSUFBSSxHQUFHLElBQUksT0FBTyxLQUFLO0FBQzlCLGlCQUFLLGVBQWUsRUFBRTtBQUFBLFVBQ3hCO0FBQ0EsZ0JBQU0sVUFBVSxLQUFLLE1BQU0sV0FBVztBQUN0QyxnQkFBTSxRQUNKLFdBQVcsUUFBUSxTQUNmLHdCQUF3QixLQUFLLE1BQU0sUUFBUSxRQUFRLEdBQUcsUUFBUSxHQUFHLEtBQUssTUFBTSxHQUFHLElBQy9FO0FBQ04sZUFBSyxTQUFTO0FBQUEsWUFDWixLQUFLO0FBQUEsWUFDTCxLQUFLLE1BQU07QUFBQSxZQUNYLEtBQUs7QUFBQSxZQUNMO0FBQUEsWUFDQSxLQUFLO0FBQUEsWUFDTCxLQUFLLFNBQVM7QUFBQSxZQUNkLEtBQUssU0FBUyxRQUFRO0FBQUEsWUFDdEIsS0FBSyxrQkFBa0I7QUFBQSxZQUN2QixLQUFLLFNBQVMsUUFBUTtBQUFBLFVBQ3hCO0FBQUEsUUFDRjtBQUFBLFFBQ0EsUUFBUTtBQUNOLGVBQUssU0FBUztBQUFBLFFBQ2hCO0FBQUEsUUFDQSxTQUFTO0FBQ1AsZUFBSyxTQUFTO0FBQUEsUUFDaEI7QUFBQSxRQUNBLFVBQVUsTUFBZ0I7QUFDeEIsZUFBSyxXQUFXLE1BQU0sU0FBUyxhQUFhLGFBQWEsT0FBTztBQUFBLFFBQ2xFO0FBQUEsUUFDQSxNQUFNLFVBQWtCLFNBQWlCO0FBQ3ZDLGlCQUFPLEtBQUssWUFBWSxVQUFVLFNBQVMsS0FBSztBQUFBLFFBQ2xEO0FBQUEsUUFDQSxZQUFZLEdBQVc7QUFDckIsZUFBSyxtQkFBbUIsR0FBRyxLQUFLO0FBQUEsUUFDbEM7QUFBQSxRQUNBLGlCQUFpQixNQUFNO0FBQ3JCLGVBQUssaUJBQWlCLElBQUk7QUFBQSxRQUM1QjtBQUFBLFFBQ0EsZUFBZSxLQUFLLE1BQU07QUFBQSxNQUM1QjtBQUFBLElBQ0Y7QUFBQSxFQUNGO0FBRUEsaUJBQWUsT0FBc0I7QUFDbkMsUUFBSSxTQUFTLFNBQVMsU0FBUyxNQUFNLE9BQU87QUFDMUMsVUFBSTtBQUNGLGNBQU0sU0FBUyxNQUFNO0FBQUEsTUFDdkIsUUFBUTtBQUFBLE1BRVI7QUFBQSxJQUNGO0FBQ0EsUUFBSSxjQUFjO0FBQUEsRUFDcEI7QUFFQSxPQUFLOyIsCiAgIm5hbWVzIjogWyJjeSIsICJiYW5uZXIiLCAiYmFubmVyVG9uZSIsICJ3YXNQZW5kaW5nT3duUXVlZW4iLCAia2VlcFR1cm4iLCAicXVlZW5Db3ZlcmVkIiwgInF1ZWVuUmV0dXJuZWQiXQp9Cg==
