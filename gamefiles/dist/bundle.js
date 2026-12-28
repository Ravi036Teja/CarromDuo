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
  function mirrorAutoSaveToLocalStorage(data, options) {
    if (data === void 0 || data === null) return;
    if (options.key) {
      writeLocalStorage(options.key, data);
    } else if (typeof data === "object" && !Array.isArray(data)) {
      for (const [k, v] of Object.entries(data)) {
        if (v !== void 0) writeLocalStorage(k, v);
      }
    }
  }
  async function persistAutoSaveResult(data, options) {
    if (data === void 0 || data === null) return;
    if (options.key) {
      await saveState(options.key, data);
    } else if (typeof data === "object" && !Array.isArray(data)) {
      await Promise.all(
        Object.entries(data).filter(([, v]) => v !== void 0).map(([k, v]) => saveState(k, v))
      );
    }
  }
  function registerAutoSave(callback, options = {}) {
    const storage = getPillowfort()?.storage;
    if (storage?.onAutoSave && !timedOutStorages.has(storage)) {
      return storage.onAutoSave(async (reason) => {
        const data = await callback(reason);
        if (timedOutStorages.has(storage)) {
          await persistAutoSaveResult(data, options);
          return void 0;
        }
        mirrorAutoSaveToLocalStorage(data, options);
        return data;
      }, options);
    }
    let disposed = false;
    const run = async (reason) => {
      if (disposed) return;
      try {
        const data = await callback(reason);
        await persistAutoSaveResult(data, options);
      } catch (error) {
        console.error("[web-kit] auto-save:", error);
      }
    };
    const abort = new AbortController();
    const listenerOpts = { signal: abort.signal };
    const doc = globalThis.document;
    const win = globalThis.window;
    doc?.addEventListener(
      "visibilitychange",
      () => {
        if (doc?.visibilityState === "hidden") void run("visibilitychange");
      },
      listenerOpts
    );
    win?.addEventListener("pagehide", () => void run("pagehide"), listenerOpts);
    const rawInterval = options.intervalMs ?? 1e4;
    let timer = null;
    if (Number.isFinite(rawInterval) && rawInterval > 0) {
      const clampedMs = Math.max(1e3, rawInterval);
      timer = setInterval(() => void run("interval"), clampedMs);
    }
    return () => {
      disposed = true;
      abort.abort();
      if (timer !== null) clearInterval(timer);
    };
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
    /** Gentle descending minor cadence on match defeat */
    playDefeat() {
      this.vibrate([22, 35, 36]);
      if (this.sfxMuted) return;
      if (this.loadedKeys.has("foul")) {
        this.mgr.playSfx("foul", { volume: 0.42, rate: 0.9, minGapMs: 50 });
      }
      const ctx = this.mgr.context;
      const out = this.mgr.sfxGain;
      if (!ctx || !out || ctx.state !== "running") return;
      const now = ctx.currentTime;
      const notes = [440, 392, 349.23, 293.66];
      notes.forEach((freq, i) => {
        const t = now + i * 0.11;
        const osc = ctx.createOscillator();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(1e-4, t);
        g.gain.linearRampToValueAtTime(0.12, t + 0.01);
        g.gain.exponentialRampToValueAtTime(1e-4, t + 0.48);
        osc.connect(g).connect(out);
        osc.start(t);
        osc.stop(t + 0.5);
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
  function generateUniqueAccountId() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `acc_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    }
    const rand = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
    return `acc_${Date.now().toString(36)}_${rand.slice(0, 10)}`;
  }
  function generateUniqueTag() {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return String(1e3 + buf[0] % 9e3);
    }
    return String(1e3 + Math.floor(Math.random() * 9e3));
  }
  function createFreshProfile() {
    const tag = generateUniqueTag();
    return {
      id: generateUniqueAccountId(),
      tag,
      name: `PLAYER_${tag}`,
      avatar: "assets/avatar_boy.png",
      level: 1,
      xp: 0,
      xpToNext: 500,
      coins: 1e3,
      gems: 20,
      trophies: 0,
      strikerSkin: "sakura-pearl",
      coinSet: "sakura-blossom",
      unlockedStrikers: ["sakura-pearl"],
      unlockedCoinSets: ["sakura-blossom"],
      dailyClaimedDate: "",
      initialized: false
    };
  }
  function getFriendTag(name, tag) {
    const clean = (name || "PLAYER").toUpperCase().replace(/[^A-Z0-9_]/g, "").slice(0, 12) || "PLAYER";
    const cleanTag = (tag || "").replace(/[^0-9]/g, "").slice(0, 4);
    if (cleanTag.length === 4) {
      return `${clean}#${cleanTag}`;
    }
    let hash = 0;
    for (let i = 0; i < clean.length; i++) {
      hash = (hash * 31 + clean.charCodeAt(i)) % 9e3;
    }
    return `${clean}#${1e3 + hash}`;
  }
  function escapeHtml(raw) {
    return raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  // src/network.ts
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
    wsUrl = null;
    reconnectTimer = null;
    reconnectAttempts = 0;
    pingInterval = null;
    outgoingQueue = [];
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
    joinTimeoutTimer = null;
    activeMode = "classic";
    localProfile = null;
    localPresenceStatus = "online";
    // Local-tab peer registry (real browser tabs only, never bots)
    tabPeers = /* @__PURE__ */ new Map();
    constructor(callbacks) {
      this.callbacks = callbacks;
      this.initBroadcastChannel();
      const configured = this.getConfiguredWsUrl();
      if (configured) {
        this.connectWebSocket(configured);
      } else {
        this.callbacks.onConnectionChange?.("local-tab");
      }
    }
    getConnectionMode() {
      if (this.wsReady && this.ws && this.ws.readyState === WebSocket.OPEN) return "server";
      if (this.wsUrl && this.ws && this.ws.readyState === WebSocket.CONNECTING) return "connecting";
      return "local-tab";
    }
    getActiveServerUrl() {
      return this.wsUrl || "";
    }
    setCustomServerUrl(rawUrl) {
      const clean = rawUrl.trim();
      if (!clean) {
        this.disconnectWebSocket();
        this.wsUrl = null;
        this.callbacks.onConnectionChange?.("local-tab");
        return;
      }
      this.connectWebSocket(clean);
    }
    initBroadcastChannel() {
      if (typeof BroadcastChannel === "undefined") return;
      try {
        this.bc = new BroadcastChannel("carrom_duo_mp_v2");
        this.bc.onmessage = (ev) => {
          const msg = ev.data;
          if (!msg || msg.from === this.clientId) return;
          this.handleMessage(msg, "bc");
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
    disconnectWebSocket() {
      if (this.reconnectTimer !== null) {
        window.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      if (this.pingInterval !== null) {
        window.clearInterval(this.pingInterval);
        this.pingInterval = null;
      }
      if (this.ws) {
        try {
          this.ws.onopen = null;
          this.ws.onmessage = null;
          this.ws.onclose = null;
          this.ws.onerror = null;
          this.ws.close();
        } catch {
        }
        this.ws = null;
      }
      this.wsReady = false;
    }
    connectWebSocket(url) {
      if (typeof WebSocket === "undefined") return;
      this.disconnectWebSocket();
      this.wsUrl = url;
      this.callbacks.onConnectionChange?.("connecting");
      try {
        const ws = new WebSocket(url);
        this.ws = ws;
        ws.onopen = () => {
          this.wsReady = true;
          this.reconnectAttempts = 0;
          this.callbacks.onConnectionChange?.("server");
          this.sendRaw({ type: "hello", clientId: this.clientId });
          if (this.localProfile) {
            this.registerProfile(this.localProfile, this.localPresenceStatus);
          }
          const queued = this.outgoingQueue.splice(0);
          for (const msg of queued) {
            this.sendRaw(msg);
          }
          if (this.pingInterval !== null) window.clearInterval(this.pingInterval);
          this.pingInterval = window.setInterval(() => {
            if (this.ws && this.wsReady && this.ws.readyState === WebSocket.OPEN) {
              this.sendRaw({ type: "ping" });
            }
          }, 25e3);
        };
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(String(ev.data));
            if (msg && msg.from !== this.clientId) {
              this.handleMessage(msg, "ws");
            }
          } catch {
          }
        };
        ws.onclose = () => {
          this.wsReady = false;
          this.ws = null;
          if (this.pingInterval !== null) {
            window.clearInterval(this.pingInterval);
            this.pingInterval = null;
          }
          this.callbacks.onConnectionChange?.("local-tab");
          if (this.wsUrl) {
            const delay = Math.min(12e3, 1500 * Math.pow(1.6, this.reconnectAttempts));
            this.reconnectAttempts++;
            this.reconnectTimer = window.setTimeout(() => {
              if (this.wsUrl) this.connectWebSocket(this.wsUrl);
            }, delay);
          }
        };
        ws.onerror = () => {
          this.wsReady = false;
        };
      } catch {
        this.wsReady = false;
        this.callbacks.onConnectionChange?.("local-tab");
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
      } else if (this.wsUrl && this.ws && this.ws.readyState === WebSocket.CONNECTING) {
        if (this.outgoingQueue.length < 32 && payload.type !== "ping") {
          this.outgoingQueue.push(payload);
        }
      }
      if (this.bc) {
        try {
          this.bc.postMessage(envelope);
        } catch {
        }
      }
    }
    /** Register this device's unique real account with the server & local tabs */
    registerProfile(profile, status = "online") {
      this.localProfile = profile;
      this.localPresenceStatus = status;
      this.sendRaw({
        type: "register",
        status,
        profile: {
          id: profile.id,
          tag: profile.tag,
          name: profile.name,
          avatar: profile.avatar,
          level: profile.level,
          trophies: profile.trophies
        }
      });
    }
    /** Update real-time presence status ('online' | 'in-match') */
    updatePresence(status, profile) {
      this.localPresenceStatus = status;
      if (profile) this.localProfile = profile;
      const p = this.localProfile;
      this.sendRaw({
        type: "presence_update",
        status,
        profile: p ? {
          id: p.id,
          tag: p.tag,
          name: p.name,
          avatar: p.avatar,
          level: p.level,
          trophies: p.trophies
        } : void 0
      });
    }
    /** Search real registered users on server / active tabs */
    searchUsers(query) {
      const clean = query.trim().toUpperCase();
      if (clean.length < 2) {
        this.callbacks.onSearchResults?.(clean, []);
        return;
      }
      if (this.wsReady) {
        this.sendRaw({ type: "search_users", query: clean });
        return;
      }
      const matches = [];
      for (const peer of this.tabPeers.values()) {
        if (this.localProfile && peer.id === this.localProfile.id) continue;
        const fullTag = `${peer.name}#${peer.tag}`.toUpperCase();
        if (peer.name.toUpperCase().includes(clean) || fullTag.includes(clean) || peer.tag === clean.replace(/^#/, "")) {
          matches.push(peer);
        }
      }
      this.callbacks.onSearchResults?.(clean, matches);
    }
    /** Send a real friend request to another real user */
    sendFriendRequest(target) {
      if (!this.localProfile) return;
      if (this.wsReady) {
        this.sendRaw({
          type: "friend_request",
          targetId: target.targetId,
          targetQuery: target.targetQuery,
          note: target.note || "Let's play Carrom Duo!"
        });
        return;
      }
      const q = (target.targetQuery || "").trim().toUpperCase();
      const peer = target.targetId ? this.tabPeers.get(target.targetId) : Array.from(this.tabPeers.values()).find(
        (u) => `${u.name}#${u.tag}`.toUpperCase() === q || u.name.toUpperCase() === q
      );
      if (!peer) {
        this.callbacks.onFriendError?.(
          "Player not found online. Connect both devices to the live Multiplayer Server (Settings) or open another tab."
        );
        return;
      }
      const req = {
        id: `req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        fromId: this.localProfile.id,
        tag: this.localProfile.tag,
        name: this.localProfile.name,
        avatar: this.localProfile.avatar,
        level: this.localProfile.level,
        trophies: this.localProfile.trophies,
        note: target.note || "Let's play Carrom Duo!",
        createdAt: Date.now()
      };
      this.sendRaw({ type: "bc_friend_request", targetId: peer.id, request: req });
      this.callbacks.onFriendRequestSent?.(peer.name, false);
    }
    acceptFriendRequest(req) {
      if (!this.localProfile) return;
      if (this.wsReady) {
        this.sendRaw({ type: "friend_accept", requestId: req.id, fromId: req.fromId });
        return;
      }
      this.sendRaw({
        type: "bc_friend_accept",
        targetId: req.fromId,
        friend: {
          id: this.localProfile.id,
          tag: this.localProfile.tag,
          name: this.localProfile.name,
          avatar: this.localProfile.avatar,
          level: this.localProfile.level,
          trophies: this.localProfile.trophies,
          status: "online",
          statusDetail: "Online Now"
        }
      });
    }
    declineFriendRequest(req) {
      if (this.wsReady) {
        this.sendRaw({ type: "friend_decline", requestId: req.id, fromId: req.fromId });
      }
    }
    removeFriend(friendId) {
      if (this.wsReady) {
        this.sendRaw({ type: "friend_remove", friendId });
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
      this.callbacks.onStatus?.(
        this.wsReady ? "Searching live server for an online opponent..." : "Searching for an online opponent..."
      );
      this.sendRaw({
        type: "match_search",
        mode,
        player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level }
      });
      const waitMs = this.wsReady ? 4500 : 650;
      this.searchTimer = window.setTimeout(() => {
        if (this.connected) return;
        this.localPlayer = 1;
        this.opponent = {
          name: "SAKURA BOT",
          avatar: "assets/avatar_bot.png",
          level: Math.max(1, profile.level),
          isBot: true
        };
        this.opponentIsBot = true;
        this.connected = true;
        this.callbacks.onMatchFound?.(1, this.opponent, this.activeMode, true);
      }, waitMs);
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
        player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level }
      });
      this.callbacks.onRoomCreated?.(this.roomCode);
      this.callbacks.onStatus?.(
        this.wsReady ? `Room ${this.roomCode} live on server! Share this code with your friend.` : `Room ${this.roomCode} ready! Connect both devices to the same server (or open another tab) to join.`
      );
      return this.roomCode;
    }
    /** Join an existing Private 2-Player Room by 6-character code */
    joinRoom(rawCode, profile) {
      const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (code.length < 4) {
        const msg = "Please enter a valid 6-character room code.";
        this.callbacks.onStatus?.(msg);
        this.callbacks.onRoomError?.(msg);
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
        player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level }
      });
      this.joinTimeoutTimer = window.setTimeout(() => {
        if (!this.connected && this.roomCode === code) {
          const msg = this.wsReady ? `Could not join room ${code}. Make sure the room is still open.` : `Room ${code} not found. For cross-device play, connect both devices to the Multiplayer Server in Settings.`;
          this.roomCode = null;
          this.callbacks.onStatus?.(msg);
          this.callbacks.onRoomError?.(msg);
        }
      }, 6e3);
    }
    /** Send a real-time match invite with the active private room code to a real friend */
    sendFriendInvite(friendId, mode, profile) {
      if (!this.roomCode) return;
      this.sendRaw({
        type: "friend_invite",
        targetId: friendId,
        code: this.roomCode,
        mode,
        player: { id: profile.id, name: profile.name, avatar: profile.avatar, level: profile.level }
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
      if (this.joinTimeoutTimer !== null) {
        window.clearTimeout(this.joinTimeoutTimer);
        this.joinTimeoutTimer = null;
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
    handleMessage(msg, transport) {
      const type = String(msg.type || "");
      if (transport === "bc" && this.wsReady) return;
      if (type === "social_sync") {
        const friends = Array.isArray(msg.friends) ? msg.friends : [];
        const requests = Array.isArray(msg.friendRequests) ? msg.friendRequests : [];
        this.callbacks.onSocialSync?.(friends, requests);
        return;
      }
      if (type === "presence_update" && msg.friend) {
        this.callbacks.onPresenceUpdate?.(msg.friend);
        return;
      }
      if (type === "search_results") {
        this.callbacks.onSearchResults?.(
          String(msg.query || ""),
          Array.isArray(msg.users) ? msg.users : []
        );
        return;
      }
      if (type === "friend_request_received" && msg.request) {
        this.callbacks.onFriendRequestReceived?.(msg.request);
        return;
      }
      if (type === "friend_request_sent") {
        this.callbacks.onFriendRequestSent?.(String(msg.targetName || "Player"), Boolean(msg.autoAccepted));
        return;
      }
      if (type === "friend_request_accepted" && msg.friend) {
        this.callbacks.onFriendRequestAccepted?.(msg.friend);
        return;
      }
      if (type === "friend_error") {
        this.callbacks.onFriendError?.(String(msg.message || "Unable to complete friend action."));
        return;
      }
      if (type === "friend_invite_received" && msg.invite) {
        this.callbacks.onFriendInviteReceived?.(msg.invite);
        return;
      }
      if (transport === "bc") {
        if (type === "register" && msg.profile) {
          const p = msg.profile;
          if (p.id && (!this.localProfile || p.id !== this.localProfile.id)) {
            this.tabPeers.set(p.id, {
              id: p.id,
              tag: p.tag,
              name: p.name,
              avatar: p.avatar,
              level: p.level,
              trophies: p.trophies,
              status: msg.status === "in-match" ? "in-match" : "online",
              statusDetail: msg.status === "in-match" ? "In a Match" : "Online Now"
            });
            if (this.localProfile) {
              this.bc?.postMessage({
                type: "bc_peer_ack",
                from: this.clientId,
                status: this.localPresenceStatus,
                profile: {
                  id: this.localProfile.id,
                  tag: this.localProfile.tag,
                  name: this.localProfile.name,
                  avatar: this.localProfile.avatar,
                  level: this.localProfile.level,
                  trophies: this.localProfile.trophies
                }
              });
            }
            this.callbacks.onPresenceUpdate?.(this.tabPeers.get(p.id));
          }
          return;
        }
        if (type === "bc_peer_ack" && msg.profile) {
          const p = msg.profile;
          if (p.id && (!this.localProfile || p.id !== this.localProfile.id)) {
            const entry = {
              id: p.id,
              tag: p.tag,
              name: p.name,
              avatar: p.avatar,
              level: p.level,
              trophies: p.trophies,
              status: msg.status === "in-match" ? "in-match" : "online",
              statusDetail: msg.status === "in-match" ? "In a Match" : "Online Now"
            };
            this.tabPeers.set(p.id, entry);
            this.callbacks.onPresenceUpdate?.(entry);
          }
          return;
        }
        if (type === "bc_friend_request" && this.localProfile && msg.targetId === this.localProfile.id && msg.request) {
          this.callbacks.onFriendRequestReceived?.(msg.request);
          return;
        }
        if (type === "bc_friend_accept" && this.localProfile && msg.targetId === this.localProfile.id && msg.friend) {
          this.callbacks.onFriendRequestAccepted?.(msg.friend);
          return;
        }
        if (type === "friend_invite" && this.localProfile && msg.targetId === this.localProfile.id && msg.player) {
          const p = msg.player;
          this.callbacks.onFriendInviteReceived?.({
            id: `inv_${Date.now()}`,
            fromId: p.id,
            fromName: p.name,
            fromAvatar: p.avatar,
            fromLevel: p.level,
            roomCode: String(msg.code || ""),
            mode: msg.mode || "classic",
            ts: Date.now()
          });
          return;
        }
      }
      if (type === "room_created" && msg.code) {
        this.roomCode = String(msg.code);
        this.callbacks.onRoomCreated?.(this.roomCode);
        return;
      }
      if (type === "room_error") {
        if (this.joinTimeoutTimer !== null) {
          window.clearTimeout(this.joinTimeoutTimer);
          this.joinTimeoutTimer = null;
        }
        this.roomCode = null;
        this.connected = false;
        const errMsg = String(msg.message || "Could not join room.");
        this.callbacks.onStatus?.(errMsg);
        this.callbacks.onRoomError?.(errMsg);
        return;
      }
      if (type === "match_found" && this.searchTimer !== null && !this.connected) {
        window.clearTimeout(this.searchTimer);
        this.searchTimer = null;
        this.roomCode = String(msg.code || "");
        this.localPlayer = msg.localPlayer === 2 ? 2 : 1;
        this.connected = true;
        this.opponentIsBot = false;
        this.activeMode = msg.mode || "classic";
        const p = msg.player;
        this.opponent = {
          id: p?.id,
          name: p?.name || "PLAYER",
          avatar: p?.avatar || "assets/avatar_girl.png",
          level: p?.level || 1,
          isBot: false
        };
        this.callbacks.onMatchFound?.(this.localPlayer, this.opponent, this.activeMode, false);
        return;
      }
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
          id: p?.id,
          name: p?.name || "PLAYER 2",
          avatar: p?.avatar || "assets/avatar_girl.png",
          level: p?.level || 1,
          isBot: false
        };
        this.sendRaw({
          type: "match_accept",
          code,
          mode: this.activeMode,
          player: {
            id: this.localProfile.id,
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
          id: p?.id,
          name: p?.name || "PLAYER 1",
          avatar: p?.avatar || "assets/avatar_boy.png",
          level: p?.level || 1,
          isBot: false
        };
        this.callbacks.onMatchFound?.(2, this.opponent, this.activeMode, false);
        return;
      }
      if (type === "room_join" && this.roomCode && msg.code === this.roomCode && this.localPlayer === 1 && this.localProfile) {
        const p = msg.player;
        this.opponent = {
          id: p?.id,
          name: p?.name || "FRIEND",
          avatar: p?.avatar || "assets/avatar_girl.png",
          level: p?.level || 1,
          isBot: false
        };
        this.connected = true;
        this.opponentIsBot = false;
        if (transport === "bc") {
          this.sendRaw({
            type: "room_welcome",
            code: this.roomCode,
            mode: this.activeMode,
            player: {
              id: this.localProfile.id,
              name: this.localProfile.name,
              avatar: this.localProfile.avatar,
              level: this.localProfile.level
            }
          });
        }
        this.callbacks.onRoomJoined?.(this.roomCode, 1, this.opponent);
        return;
      }
      if (type === "room_welcome" && this.roomCode && msg.code === this.roomCode && this.localPlayer === 2) {
        if (this.joinTimeoutTimer !== null) {
          window.clearTimeout(this.joinTimeoutTimer);
          this.joinTimeoutTimer = null;
        }
        const p = msg.player;
        this.activeMode = msg.mode || "classic";
        this.opponent = {
          id: p?.id,
          name: p?.name || "HOST",
          avatar: p?.avatar || "assets/avatar_boy.png",
          level: p?.level || 1,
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
  var DEFAULT_ICE_SERVERS = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
    { urls: "stun:stun3.l.google.com:19302" },
    { urls: "stun:stun4.l.google.com:19302" }
  ];
  function getRtcConfig() {
    const custom = typeof window !== "undefined" && Array.isArray(window.CARROM_ICE_SERVERS) ? window.CARROM_ICE_SERVERS : [];
    return {
      iceServers: [...custom, ...DEFAULT_ICE_SERVERS],
      iceCandidatePoolSize: 4
    };
  }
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
    // Perfect Negotiation state
    makingOffer = false;
    ignoreOffer = false;
    iceRestartAttempted = false;
    // Mobile autoplay unlock listener
    unlockBound = null;
    needsPlaybackUnlock = false;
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
      this.iceRestartAttempted = false;
      this.statusText = this.micOn ? this.connected ? "Voice Live" : "Mic On" : "Voice Ready";
      this.emitState();
    }
    /** Toggle local microphone on/off (requests permission on first activation) */
    async toggleMic() {
      if (!this.active) {
        this.callbacks.onToast?.("Voice chat is available in Live Rooms with a friend.");
        return false;
      }
      if (typeof window !== "undefined" && window.isSecureContext === false) {
        this.statusText = "HTTPS Needed";
        this.emitState();
        this.callbacks.onToast?.("Microphone access requires HTTPS or localhost.", true);
        return false;
      }
      if (!this.isSupported()) {
        this.statusText = "Voice Unsupported";
        this.emitState();
        this.callbacks.onToast?.("Voice chat is not supported in this browser.", true);
        return false;
      }
      this.tryResumeRemotePlayback();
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
          const senders = this.pc.getSenders();
          for (const track of stream.getAudioTracks()) {
            track.enabled = true;
            const alreadySending = senders.some((s) => s.track && s.track.kind === "audio");
            if (alreadySending) {
              const audioSender = senders.find((s) => s.track && s.track.kind === "audio");
              await audioSender?.replaceTrack(track);
            } else {
              this.pc.addTrack(track, stream);
            }
          }
          if (!this.makingOffer && this.pc.signalingState === "stable") {
            await this.createAndSendOffer(false);
          }
        }
        this.statusText = this.connected ? "Voice Live" : "Connecting...";
        this.callbacks.sendSignal({ kind: "state", micOn: true, speaking: false });
        this.emitState();
        return true;
      } catch (err) {
        this.micOn = false;
        const errName = err instanceof DOMException ? err.name : "";
        let msg = "Microphone permission denied or unavailable.";
        if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
          msg = "Microphone permission denied. Allow mic access in browser settings.";
          this.statusText = "Mic Denied";
        } else if (errName === "NotFoundError" || errName === "DevicesNotFoundError") {
          msg = "No microphone detected on this device.";
          this.statusText = "No Mic";
        } else if (errName === "NotReadableError" || errName === "TrackStartError") {
          msg = "Microphone is currently in use by another app.";
          this.statusText = "Mic Busy";
        } else {
          this.statusText = "Mic Error";
        }
        this.emitState();
        this.callbacks.onToast?.(msg, true);
        return false;
      }
    }
    /** Handle incoming WebRTC signal from CarromNetworkClient using Perfect Negotiation */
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
        this.ensurePeerConnection();
        if (!this.pc) return;
        const polite = !this.isInitiator;
        if (payload.kind === "offer" && payload.sdp) {
          const offerCollision = this.makingOffer || this.pc.signalingState !== "stable";
          this.ignoreOffer = !polite && offerCollision;
          if (this.ignoreOffer) {
            return;
          }
          if (offerCollision && this.pc.signalingState !== "stable") {
            await this.pc.setLocalDescription({ type: "rollback" });
          }
          await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          await this.flushPendingCandidates();
          if (this.localStream) {
            const senders = this.pc.getSenders();
            for (const track of this.localStream.getAudioTracks()) {
              if (!senders.some((s) => s.track === track)) {
                this.pc.addTrack(track, this.localStream);
              }
            }
          }
          const answer = await this.pc.createAnswer();
          await this.pc.setLocalDescription(answer);
          this.callbacks.sendSignal({
            kind: "answer",
            sdp: this.pc.localDescription?.toJSON() || answer
          });
        } else if (payload.kind === "answer" && payload.sdp) {
          if (this.pc.signalingState === "have-local-offer") {
            await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            await this.flushPendingCandidates();
          }
        } else if (payload.kind === "ice" && payload.candidate) {
          try {
            if (this.pc.remoteDescription && this.pc.remoteDescription.type) {
              await this.pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
            } else {
              this.pendingCandidates.push(payload.candidate);
            }
          } catch {
            if (!this.ignoreOffer) {
            }
          }
        }
      } catch {
      }
    }
    ensurePeerConnection() {
      if (this.pc || typeof RTCPeerConnection === "undefined") return;
      const pc = new RTCPeerConnection(getRtcConfig());
      this.pc = pc;
      pc.onnegotiationneeded = async () => {
        if (!this.active || !this.pc || this.makingOffer) return;
        await this.createAndSendOffer(false);
      };
      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          this.callbacks.sendSignal({
            kind: "ice",
            candidate: ev.candidate.toJSON()
          });
        }
      };
      pc.oniceconnectionstatechange = () => {
        const iceState = pc.iceConnectionState;
        if (iceState === "connected" || iceState === "completed") {
          this.connected = true;
          this.iceRestartAttempted = false;
          this.statusText = this.micOn ? "Voice Live" : "Listening";
          this.emitState();
        } else if (iceState === "failed" && this.active && !this.iceRestartAttempted) {
          this.iceRestartAttempted = true;
          this.statusText = "Reconnecting...";
          this.emitState();
          if (this.isInitiator) {
            this.createAndSendOffer(true).catch(() => {
            });
          }
        }
      };
      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        this.connected = st === "connected";
        if (st === "connected") {
          this.statusText = this.micOn ? "Voice Live" : "Listening";
          this.tryResumeRemotePlayback();
        } else if (st === "connecting") {
          this.statusText = "Connecting...";
        } else if (st === "failed") {
          this.connected = false;
          this.remoteSpeaking = false;
          if (!this.iceRestartAttempted && this.isInitiator && this.active) {
            this.iceRestartAttempted = true;
            this.statusText = "Reconnecting...";
            this.createAndSendOffer(true).catch(() => {
            });
          } else {
            this.statusText = "Voice Failed";
          }
        } else if (st === "disconnected" || st === "closed") {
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
    async createAndSendOffer(iceRestart = false) {
      if (!this.pc || !this.active) return;
      try {
        this.makingOffer = true;
        const offer = await this.pc.createOffer({
          offerToReceiveAudio: true,
          iceRestart
        });
        if (this.pc.signalingState !== "stable") return;
        await this.pc.setLocalDescription(offer);
        this.callbacks.sendSignal({
          kind: "offer",
          sdp: this.pc.localDescription?.toJSON() || offer
        });
      } catch {
      } finally {
        this.makingOffer = false;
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
        audio.setAttribute("webkit-playsinline", "true");
        audio.volume = 1;
        audio.style.display = "none";
        document.body.appendChild(audio);
        this.remoteAudioEl = audio;
      }
      this.remoteAudioEl.srcObject = stream;
      this.remoteAudioEl.play().catch(() => {
        this.needsPlaybackUnlock = true;
        this.bindPlaybackUnlock();
        this.callbacks.onToast?.("Tap anywhere to hear your friend's voice!");
      });
    }
    bindPlaybackUnlock() {
      if (this.unlockBound) return;
      this.unlockBound = () => {
        this.tryResumeRemotePlayback();
      };
      document.addEventListener("pointerdown", this.unlockBound, { passive: true });
      document.addEventListener("touchstart", this.unlockBound, { passive: true });
      document.addEventListener("click", this.unlockBound, { passive: true });
    }
    unbindPlaybackUnlock() {
      if (!this.unlockBound) return;
      document.removeEventListener("pointerdown", this.unlockBound);
      document.removeEventListener("touchstart", this.unlockBound);
      document.removeEventListener("click", this.unlockBound);
      this.unlockBound = null;
    }
    tryResumeRemotePlayback() {
      if (this.audioCtx && this.audioCtx.state === "suspended") {
        this.audioCtx.resume().catch(() => {
        });
      }
      if (this.remoteAudioEl && this.remoteAudioEl.srcObject) {
        this.remoteAudioEl.play().then(() => {
          this.needsPlaybackUnlock = false;
          this.unbindPlaybackUnlock();
        }).catch(() => {
          this.needsPlaybackUnlock = true;
        });
      }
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
        if (this.needsPlaybackUnlock && this.remoteAudioEl && !this.remoteAudioEl.paused) {
          this.needsPlaybackUnlock = false;
          this.unbindPlaybackUnlock();
        }
        const nextLocal = this.micOn && this.measureRms(this.localAnalyser) > 0.03;
        const nextRemote = this.remoteAnalyser ? this.measureRms(this.remoteAnalyser) > 0.022 : this.remoteSpeaking;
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
      this.makingOffer = false;
      this.ignoreOffer = false;
      this.iceRestartAttempted = false;
      this.needsPlaybackUnlock = false;
      this.unbindPlaybackUnlock();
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
          this.pc.onnegotiationneeded = null;
          this.pc.ontrack = null;
          this.pc.onicecandidate = null;
          this.pc.oniceconnectionstatechange = null;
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
  var STORAGE_KEY = "carrom_duo_v3";
  function createDefaultSettings() {
    return {
      aimGuide: true,
      sfxMuted: false,
      musicEnabled: true,
      musicVolume: 0.65,
      lastMode: "classic",
      p1Wins: 0,
      p2Wins: 0,
      bestFreestyle: 0,
      wsServerUrl: "",
      profile: createFreshProfile(),
      friends: [],
      friendRequests: []
    };
  }
  function getLeagueName(trophies) {
    if (trophies >= 2200) return "SAKURA MASTER";
    if (trophies >= 1700) return "GRAND LEAGUE I";
    if (trophies >= 1200) return "PRO LEAGUE III";
    if (trophies >= 600) return "SILVER LEAGUE II";
    if (trophies >= 200) return "BRONZE LEAGUE I";
    return "ROOKIE LEAGUE";
  }
  function getMatchStake(matchType) {
    if (matchType === "online") return 500;
    if (matchType === "friends") return 500;
    if (matchType === "ai") return 250;
    return 0;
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
    settings = createDefaultSettings();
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
    // Friends List UI state (real users only)
    friendsTab = "friends";
    friendsSearchQuery = "";
    userSearchQuery = "";
    userSearchResults = [];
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
    leaveModal;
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
      this.leaveModal = document.getElementById("leave-match-modal");
      this.powerFill = document.getElementById("power-fill");
      this.world = new CarromPhysicsWorld(DEFAULT_PHYSICS_CONFIG);
      this.previewWorld = new CarromPhysicsWorld(DEFAULT_PHYSICS_CONFIG);
      this.renderer = new CarromRenderer(this.canvas);
      this.previewRenderer = new CarromRenderer(this.previewCanvas);
      this.audio = new CarromAudio({
        sfxMuted: this.settings.sfxMuted,
        musicEnabled: this.settings.musicEnabled,
        musicVolume: this.settings.musicVolume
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
          } else {
            this.showSocialToast(isErr ? "Voice Notice" : "Voice Chat", msg);
          }
        }
      });
      this.net = new CarromNetworkClient({
        onStatus: (msg) => {
          this.setText("mm-status", msg);
          this.setText("fr-status", msg);
        },
        onConnectionChange: (mode) => {
          this.updateConnectionPills(mode);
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
        onRoomError: (msg) => {
          this.setText("fr-status", msg);
          this.updateFriendsLobbyUI();
        },
        onOpponentReady: (ready) => {
          this.setText("fr-p2-ready", ready ? "READY!" : "NOT READY");
        },
        onMatchFound: (localPlayer, opp, mode, isBot) => {
          this.opponentInfo = opp;
          this.selectedMode = mode;
          this.mmFoundPending = true;
          this.mmCountdown = 0.2;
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
        },
        // Real-time social sync & notifications
        onSocialSync: (friends, requests) => {
          this.settings.friends = friends;
          this.settings.friendRequests = requests;
          this.persistSettings();
          this.updateFriendsBadge();
          if (this.uiScreen === "friends-list") {
            this.renderFriendsListScreen();
          }
        },
        onPresenceUpdate: (friend) => {
          const idx = this.settings.friends.findIndex((f) => f.id === friend.id);
          if (idx >= 0) {
            this.settings.friends[idx] = { ...this.settings.friends[idx], ...friend };
            if (this.uiScreen === "friends-list" && this.friendsTab === "friends") {
              this.renderFriendsListScreen();
            }
          }
        },
        onSearchResults: (query, users) => {
          this.userSearchQuery = query;
          this.userSearchResults = users;
          if (users.length === 0 && query.length >= 2) {
            this.friendsFeedback = {
              text: `No real players found for "${query}". Ask your friend for their exact Name#Tag!`,
              tone: ""
            };
          } else {
            this.friendsFeedback = { text: "", tone: "" };
          }
          if (this.uiScreen === "friends-list" && this.friendsTab === "add") {
            this.renderFriendsListScreen();
          }
        },
        onFriendRequestReceived: (req) => {
          const exists = this.settings.friendRequests.some(
            (r) => r.fromId === req.fromId || r.id === req.id
          );
          if (!exists) {
            this.settings.friendRequests.unshift(req);
            this.persistSettings();
          }
          this.audio.playChatPop();
          this.updateFriendsBadge();
          if (this.uiScreen === "friends-list") {
            this.renderFriendsListScreen();
          }
          this.showSocialToast(
            "New Friend Request!",
            `${req.name} wants to be friends.`,
            [
              {
                label: "VIEW",
                primary: true,
                onClick: () => {
                  this.friendsTab = "requests";
                  this.showScreen("friends-list");
                  this.renderFriendsListScreen();
                }
              }
            ]
          );
        },
        onFriendRequestSent: (targetName, autoAccepted) => {
          this.audio.playVictory();
          this.friendsFeedback = {
            text: autoAccepted ? `${targetName} is now your friend!` : `Friend request sent to ${targetName}!`,
            tone: "ok"
          };
          if (this.uiScreen === "friends-list") {
            this.renderFriendsListScreen();
          }
        },
        onFriendRequestAccepted: (friend) => {
          if (!this.settings.friends.some((f) => f.id === friend.id)) {
            this.settings.friends.push(friend);
            this.persistSettings();
          }
          this.audio.playVictory();
          this.updateFriendsBadge();
          if (this.uiScreen === "friends-list") {
            this.renderFriendsListScreen();
          }
          this.showSocialToast("Friend Request Accepted!", `${friend.name} is now in your Friends list.`);
        },
        onFriendError: (msg) => {
          this.friendsFeedback = { text: msg, tone: "err" };
          if (this.uiScreen === "friends-list") {
            this.renderFriendsListScreen();
          }
        },
        onFriendInviteReceived: (invite) => {
          this.handleIncomingMatchInvite(invite);
        }
      });
      this.bindUI();
      this.bindCanvasInput();
      this.handleResize();
      window.addEventListener("resize", () => this.handleResize());
      window.addEventListener("beforeunload", () => this.voice.stop());
      this.updateProfileUI();
      this.updateFriendsBadge();
      this.updateConnectionPills(this.net.getConnectionMode());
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
    updateConnectionPills(mode) {
      const label = mode === "server" ? "\u{1F7E2} Live Server Connected" : mode === "connecting" ? "\u{1F7E1} Connecting to Server..." : "\u{1F7E3} Local Tab Relay \u2022 Tap for Server";
      for (const id of ["fr-conn-pill", "fl-conn-pill"]) {
        const el = document.getElementById(id);
        if (!el) continue;
        el.textContent = label;
        el.className = `conn-pill ${mode === "server" ? "server" : mode === "connecting" ? "connecting" : ""}`;
      }
    }
    showSocialToast(title, message, actions = []) {
      const container = document.getElementById("social-toast-layer");
      if (!container) return;
      const toast = document.createElement("div");
      toast.className = "social-toast";
      toast.innerHTML = `
      <div class="social-toast-copy">
        <strong>${escapeHtml(title)}</strong>
        <span>${escapeHtml(message)}</span>
      </div>
      <div class="social-toast-actions"></div>
    `;
      const actionsEl = toast.querySelector(".social-toast-actions");
      const dismiss = () => {
        toast.remove();
      };
      for (const act of actions) {
        const btn = document.createElement("button");
        btn.className = act.primary ? "accept-req-btn" : "ghost-icon-btn";
        btn.textContent = act.label;
        btn.addEventListener("click", () => {
          dismiss();
          act.onClick();
        });
        actionsEl.appendChild(btn);
      }
      const closeBtn = document.createElement("button");
      closeBtn.className = "ghost-icon-btn";
      closeBtn.textContent = "\u2715";
      closeBtn.setAttribute("aria-label", "Dismiss");
      closeBtn.addEventListener("click", dismiss);
      actionsEl.appendChild(closeBtn);
      container.appendChild(toast);
      window.setTimeout(() => {
        if (toast.isConnected) toast.remove();
      }, 8500);
    }
    handleIncomingMatchInvite(invite) {
      this.audio.playChatPop();
      this.showSocialToast(
        `Match Invite from ${invite.fromName}`,
        `${invite.mode.toUpperCase()} \u2022 Room ${invite.roomCode}`,
        [
          {
            label: "JOIN",
            primary: true,
            onClick: () => {
              this.audio.unlockAndStartBgm();
              this.matchType = "friends";
              this.selectedMode = invite.mode;
              this.showScreen("friends");
              const inp = document.getElementById("fr-join-input");
              if (inp) inp.value = invite.roomCode;
              this.net.joinRoom(invite.roomCode, this.settings.profile);
            }
          }
        ]
      );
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
        const loaded = await loadState(STORAGE_KEY, null);
        const defaults = createDefaultSettings();
        if (!loaded || typeof loaded !== "object" || !loaded.profile || !loaded.profile.id) {
          this.settings = defaults;
          this.persistSettings();
        } else {
          const rawProf = loaded.profile;
          const freshFallback = createFreshProfile();
          const strikerSkin = this.migrateStrikerId(rawProf.strikerSkin);
          const coinSet = this.migrateCoinSetId(rawProf.coinSet);
          const rawStrikers = Array.isArray(rawProf.unlockedStrikers) ? rawProf.unlockedStrikers.map((id2) => this.migrateStrikerId(id2)) : [];
          const unlockedStrikers = Array.from(
            /* @__PURE__ */ new Set(["sakura-pearl", strikerSkin, ...rawStrikers])
          );
          const rawCoinSets = Array.isArray(rawProf.unlockedCoinSets) ? rawProf.unlockedCoinSets.map((id2) => this.migrateCoinSetId(id2)) : [];
          const unlockedCoinSets = Array.from(
            /* @__PURE__ */ new Set(["sakura-blossom", coinSet, ...rawCoinSets])
          );
          const legacyMuted = typeof loaded.muted === "boolean" ? loaded.muted : false;
          const sfxMuted = typeof loaded.sfxMuted === "boolean" ? loaded.sfxMuted : legacyMuted;
          const musicEnabled = typeof loaded.musicEnabled === "boolean" ? loaded.musicEnabled : !legacyMuted;
          const musicVolume = typeof loaded.musicVolume === "number" && Number.isFinite(loaded.musicVolume) ? Math.min(1, Math.max(0, loaded.musicVolume)) : defaults.musicVolume;
          const loadedFriends = Array.isArray(loaded.friends) ? loaded.friends.filter((f) => Boolean(f && typeof f.id === "string" && typeof f.name === "string")) : [];
          const loadedRequests = Array.isArray(loaded.friendRequests) ? loaded.friendRequests.filter((r) => Boolean(r && typeof r.id === "string" && typeof r.name === "string")) : [];
          const tag = typeof rawProf.tag === "string" && /^[0-9]{4}$/.test(rawProf.tag) ? rawProf.tag : generateUniqueTag();
          const id = typeof rawProf.id === "string" && rawProf.id.length >= 6 ? rawProf.id : generateUniqueAccountId();
          this.settings = {
            ...defaults,
            ...loaded,
            sfxMuted,
            musicEnabled,
            musicVolume,
            wsServerUrl: typeof loaded.wsServerUrl === "string" ? loaded.wsServerUrl : "",
            friends: loadedFriends,
            friendRequests: loadedRequests,
            profile: {
              ...freshFallback,
              ...rawProf,
              id,
              tag,
              name: typeof rawProf.name === "string" && rawProf.name.trim().length > 0 ? rawProf.name.trim().toUpperCase().slice(0, 12) : `PLAYER_${tag}`,
              level: Number.isFinite(rawProf.level) ? Math.max(1, Math.floor(Number(rawProf.level))) : 1,
              xp: Number.isFinite(rawProf.xp) ? Math.max(0, Math.floor(Number(rawProf.xp))) : 0,
              xpToNext: Number.isFinite(rawProf.xpToNext) && Number(rawProf.xpToNext) > 0 ? Math.floor(Number(rawProf.xpToNext)) : 500,
              coins: Number.isFinite(rawProf.coins) ? Math.max(0, Math.floor(Number(rawProf.coins))) : freshFallback.coins,
              gems: Number.isFinite(rawProf.gems) ? Math.max(0, Math.floor(Number(rawProf.gems))) : freshFallback.gems,
              trophies: Number.isFinite(rawProf.trophies) ? Math.max(0, Math.floor(Number(rawProf.trophies))) : 0,
              strikerSkin,
              coinSet,
              unlockedStrikers,
              unlockedCoinSets
            }
          };
        }
        this.shopPreviewStriker = this.settings.profile.strikerSkin;
        this.shopPreviewCoinSet = this.settings.profile.coinSet;
        this.selectedMode = this.settings.lastMode || "classic";
        this.audio.applySettings({
          sfxMuted: this.settings.sfxMuted,
          musicEnabled: this.settings.musicEnabled,
          musicVolume: this.settings.musicVolume
        });
        if (this.settings.wsServerUrl && !this.net.getActiveServerUrl()) {
          this.net.setCustomServerUrl(this.settings.wsServerUrl);
        }
        this.net.registerProfile(this.settings.profile, "online");
        registerAutoSave(() => this.settings, { key: STORAGE_KEY, intervalMs: 15e3 });
        this.updateProfileUI();
        this.updateToggleLabels();
        this.updateFriendsBadge();
      } catch {
        this.net.registerProfile(this.settings.profile, "online");
      }
    }
    persistSettings() {
      saveState(STORAGE_KEY, this.settings).catch(() => {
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
      this.leaveModal.classList.add("hidden");
      if (!isPlaying) {
        this.clearChatBubbles();
      }
      this.updateVoiceUI(this.voice.getSnapshot());
      this.handleResize();
    }
    isLeaveModalOpen() {
      return !this.leaveModal.classList.contains("hidden");
    }
    openLeaveMatchModal() {
      this.chatDrawer.classList.add("hidden");
      this.aim.dragging = false;
      this.aim.valid = false;
      this.aim.power = 0;
      this.dragMode = "none";
      this.activePointerId = null;
      this.powerFill.style.height = "0%";
      let msg = "Leaving now will end your current match and lose your progress.";
      if (this.matchType === "online" || this.matchType === "friends") {
        if (this.net.connected && !this.net.opponentIsBot) {
          msg = "Leaving an active online match will disconnect you from your opponent and forfeit the match.";
        } else {
          msg = "Leaving now will forfeit your current match and lose your progress.";
        }
      } else if (this.matchType === "ai") {
        msg = "Leaving now will forfeit your match against Sakura Bot and lose your progress.";
      } else if (this.matchType === "local") {
        msg = "Leaving now will end this Pass & Play match and lose your current board progress.";
      }
      this.setText("leave-modal-msg", msg);
      this.leaveModal.classList.remove("hidden");
    }
    closeLeaveMatchModal() {
      this.leaveModal.classList.add("hidden");
    }
    exitMatchToHome() {
      this.closeLeaveMatchModal();
      this.aim.dragging = false;
      this.aim.valid = false;
      this.aim.power = 0;
      this.dragMode = "none";
      this.activePointerId = null;
      this.powerFill.style.height = "0%";
      this.voice.stop();
      this.net.cancel();
      this.net.updatePresence("online", this.settings.profile);
      this.showScreen("title");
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
        const isMatchInProgress = this.uiScreen === "playing" && !this.rules.winner && this.rules.mode !== "practice" && this.matchType !== "practice";
        if (isMatchInProgress) {
          this.openLeaveMatchModal();
        } else {
          this.exitMatchToHome();
        }
      });
      const stayInMatch = () => {
        this.audio.playClick();
        this.closeLeaveMatchModal();
      };
      document.getElementById("btn-leave-stay")?.addEventListener("click", stayInMatch);
      document.getElementById("btn-leave-close")?.addEventListener("click", stayInMatch);
      this.leaveModal.addEventListener("click", (e) => {
        if (e.target === this.leaveModal) stayInMatch();
      });
      document.getElementById("btn-leave-confirm")?.addEventListener("click", () => {
        this.audio.playClick();
        this.exitMatchToHome();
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
          this.settings.musicVolume = 0.65;
          this.audio.setMusicVolume(this.settings.musicVolume);
        }
        this.updateToggleLabels();
        this.persistSettings();
      });
      document.getElementById("fr-conn-pill")?.addEventListener("click", () => {
        this.audio.playClick();
        this.openModal("settings");
      });
      document.getElementById("fl-conn-pill")?.addEventListener("click", () => {
        this.audio.playClick();
        this.openModal("settings");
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
        this.net.updatePresence("online", this.settings.profile);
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
        const currentWs = this.settings.wsServerUrl || this.net.getActiveServerUrl();
        const connMode = this.net.getConnectionMode();
        const connText = connMode === "server" ? "Connected to Live Server" : connMode === "connecting" ? "Connecting..." : "Local Tab Relay (Set URL for Cross-Device)";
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
        <div class="setting-row-stack">
          <div class="setting-row-top">
            <span>Multiplayer Server</span>
            <span style="font-size:11px; color:var(--ink-muted);" id="m-ws-status">${connText}</span>
          </div>
          <div style="display:flex; gap:6px;">
            <input id="m-ws-url" class="friends-search-input" style="min-height:36px; font-size:12px; padding:6px 10px;" placeholder="wss://your-server-host" value="${escapeHtml(currentWs)}" aria-label="Multiplayer WebSocket Server URL">
            <button class="small-pill-btn" id="m-ws-save">CONNECT</button>
          </div>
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
            this.audio.setMusicVolume(0.65);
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
        body.querySelector("#m-ws-save")?.addEventListener("click", () => {
          this.audio.playClick();
          const inp = body.querySelector("#m-ws-url");
          const url = (inp?.value || "").trim();
          this.settings.wsServerUrl = url;
          this.persistSettings();
          this.net.setCustomServerUrl(url);
          const stEl = body.querySelector("#m-ws-status");
          if (stEl) {
            stEl.textContent = url ? "Connecting..." : "Switched to Local Tab Relay";
          }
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
        const myTag = getFriendTag(p.name, p.tag);
        body.innerHTML = `
        <div class="setting-row">
          <span>Friend Tag</span>
          <div style="display:flex; align-items:center; gap:6px;">
            <strong style="font-family:'CarromDisplay'; color:var(--ink-plum);">${escapeHtml(myTag)}</strong>
            <button class="small-pill-btn" id="m-copy-tag">COPY</button>
          </div>
        </div>
        <div class="setting-row">
          <span>Account ID</span>
          <span style="font-size:11px; color:var(--ink-muted); font-family:monospace;">${escapeHtml(p.id)}</span>
        </div>
        <div class="setting-row">
          <span>Display Name</span>
          <input id="m-name-input" class="room-input" style="max-width:170px; font-size:14px; letter-spacing:0.5px;" maxlength="12" value="${escapeHtml(p.name)}">
        </div>
        <div class="setting-row">
          <span>Avatar</span>
          <div style="display:flex; gap:8px;">
            <button class="small-pill-btn" id="m-av-boy">Boy</button>
            <button class="small-pill-btn" id="m-av-girl">Girl</button>
          </div>
        </div>
        <button class="coral-cta-btn" id="m-save-profile" style="width:100%;">SAVE PROFILE</button>
      `;
        body.querySelector("#m-copy-tag")?.addEventListener("click", () => {
          this.audio.playClick();
          if (navigator.clipboard) {
            navigator.clipboard.writeText(myTag).catch(() => {
            });
          }
          const btn = body.querySelector("#m-copy-tag");
          if (btn) btn.textContent = "COPIED!";
        });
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
            const cleanName = inp.value.trim().toUpperCase().replace(/[^A-Z0-9_ -]/g, "").replace(/\s+/g, "_").slice(0, 12);
            if (cleanName.length >= 2) {
              this.settings.profile.name = cleanName;
            }
          }
          this.settings.profile.initialized = true;
          this.persistSettings();
          this.updateProfileUI();
          this.net.registerProfile(this.settings.profile, "online");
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
      this.net.sendFriendInvite(friend.id, mode, this.settings.profile);
      if (navigator.clipboard) {
        navigator.clipboard.writeText(code).catch(() => {
        });
      }
      this.setText(
        "fr-status",
        `Live invite sent to ${friend.name}! Room code ${code} copied \u2014 waiting for them to join.`
      );
      this.updateFriendsLobbyUI();
    }
    searchRealPlayers(rawQuery) {
      const q = rawQuery.trim().toUpperCase();
      this.userSearchQuery = q;
      if (q.length < 2) {
        this.userSearchResults = [];
        this.friendsFeedback = { text: "Enter at least 2 characters (name or Name#Tag).", tone: "err" };
        this.renderFriendsListScreen();
        return;
      }
      this.friendsFeedback = { text: `Searching real players for "${q}"...`, tone: "" };
      this.renderFriendsListScreen();
      this.net.searchUsers(q);
    }
    sendRealFriendRequestByQuery(rawQuery) {
      const q = rawQuery.trim().toUpperCase();
      if (q.length < 2) {
        this.friendsFeedback = { text: "Enter a real player Name or Name#Tag.", tone: "err" };
        this.renderFriendsListScreen();
        return;
      }
      const myTag = getFriendTag(this.settings.profile.name, this.settings.profile.tag).toUpperCase();
      if (q === myTag || q === this.settings.profile.name.toUpperCase()) {
        this.friendsFeedback = { text: "That's your own Friend Tag!", tone: "err" };
        this.renderFriendsListScreen();
        return;
      }
      this.net.sendFriendRequest({ targetQuery: q });
    }
    acceptFriendRequest(reqId) {
      const idx = this.settings.friendRequests.findIndex((r) => r.id === reqId);
      if (idx === -1) return;
      const req = this.settings.friendRequests[idx];
      this.settings.friendRequests.splice(idx, 1);
      if (!this.settings.friends.some((f) => f.id === req.fromId)) {
        this.settings.friends.push({
          id: req.fromId || req.id,
          tag: req.tag,
          name: req.name,
          avatar: req.avatar,
          level: req.level,
          trophies: req.trophies,
          status: "online",
          statusDetail: "Online Now"
        });
      }
      this.net.acceptFriendRequest(req);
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
      this.net.declineFriendRequest(req);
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
      this.net.removeFriend(friendId);
      this.audio.playClick();
      this.friendsFeedback = { text: `Removed ${removed.name} from Friends.`, tone: "" };
      this.persistSettings();
      this.updateFriendsBadge();
      this.renderFriendsListScreen();
    }
    renderFriendsListScreen() {
      this.updateFriendsBadge();
      this.updateConnectionPills(this.net.getConnectionMode());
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
            ${q ? `No friends match "${escapeHtml(this.friendsSearchQuery.trim())}".` : 'No friends added yet. Open "+ Add" to search real players by Name#Tag!'}
          </div>
        `;
          return;
        }
        for (const friend of filtered) {
          const card = document.createElement("div");
          card.className = `friend-card status-${friend.status}`;
          const statusLabel = friend.status === "online" ? "Online" : friend.status === "in-match" ? "In-Match" : "Offline";
          const detail = friend.statusDetail ? ` \u2022 ${escapeHtml(friend.statusDetail)}` : "";
          const tagSuffix = friend.tag ? `#${escapeHtml(friend.tag)}` : "";
          card.innerHTML = `
          <div class="friend-avatar-wrap">
            <img src="${friend.avatar}" alt="${escapeHtml(friend.name)}">
            <span class="friend-status-ring ${friend.status}" title="${statusLabel}"></span>
            <span class="lvl-star">${friend.level}</span>
          </div>
          <div class="friend-meta">
            <div class="friend-name-row">
              <span class="friend-name">${escapeHtml(friend.name)}${tagSuffix}</span>
              <span class="friend-status-pill ${friend.status}">
                <span class="status-dot ${friend.status}"></span>${statusLabel}
              </span>
            </div>
            <div class="friend-sub">\u{1F3C6} ${formatNum(friend.trophies)}${detail}</div>
          </div>
          <div class="friend-actions">
            ${friend.status === "online" ? `<button class="invite-play-btn" data-invite="${friend.id}">Invite</button>` : ""}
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
            No incoming friend requests right now. Share your Friend Tag from "+ Add" so real friends can add you!
          </div>
        `;
          return;
        }
        for (const req of this.settings.friendRequests) {
          const card = document.createElement("div");
          card.className = "friend-card";
          const tagSuffix = req.tag ? `#${escapeHtml(req.tag)}` : "";
          card.innerHTML = `
          <div class="friend-avatar-wrap">
            <img src="${req.avatar}" alt="${escapeHtml(req.name)}">
            <span class="lvl-star">${req.level}</span>
          </div>
          <div class="friend-meta">
            <div class="friend-name-row">
              <span class="friend-name">${escapeHtml(req.name)}${tagSuffix}</span>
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
      const myTag = getFriendTag(this.settings.profile.name, this.settings.profile.tag);
      const tagCard = document.createElement("div");
      tagCard.className = "friend-tag-card";
      tagCard.innerHTML = `
      <div>
        <div style="font-size:11px; font-weight:700; color:var(--ink-muted);">YOUR UNIQUE FRIEND TAG</div>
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
      <strong style="font-family:'CarromDisplay'; font-size:15px; color:var(--ink-plum);">FIND REAL PLAYERS</strong>
      <div class="friends-search-row">
        <input
          class="friends-search-input"
          id="fl-add-input"
          type="text"
          maxlength="24"
          value="${escapeHtml(this.userSearchQuery)}"
          placeholder="Enter Name or Name#Tag..."
          aria-label="Search real players"
        >
        <button class="small-pill-btn" id="btn-fl-search-real">SEARCH</button>
        <button class="small-pill-btn" id="btn-fl-add-submit">REQUEST</button>
      </div>
    `;
      const addInput = addBox.querySelector("#fl-add-input");
      addBox.querySelector("#btn-fl-search-real")?.addEventListener("click", () => {
        this.audio.playClick();
        this.searchRealPlayers(addInput?.value || "");
      });
      addBox.querySelector("#btn-fl-add-submit")?.addEventListener("click", () => {
        this.audio.playClick();
        this.sendRealFriendRequestByQuery(addInput?.value || "");
      });
      addInput?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          this.searchRealPlayers(addInput.value);
        }
      });
      listEl.appendChild(addBox);
      if (this.userSearchResults.length > 0) {
        const heading = document.createElement("div");
        heading.style.cssText = "font-family:'CarromDisplay'; font-size:13px; color:var(--ink-muted); letter-spacing:0.6px; padding:4px 4px 0;";
        heading.textContent = "REAL PLAYERS FOUND";
        listEl.appendChild(heading);
        for (const player of this.userSearchResults) {
          const card = document.createElement("div");
          card.className = `friend-card status-${player.status}`;
          const statusLabel = player.status === "online" ? "Online" : player.status === "in-match" ? "In-Match" : "Offline";
          const isAlreadyFriend = player.alreadyFriend || this.settings.friends.some((f) => f.id === player.id);
          card.innerHTML = `
          <div class="friend-avatar-wrap">
            <img src="${player.avatar}" alt="${escapeHtml(player.name)}">
            <span class="friend-status-ring ${player.status}"></span>
            <span class="lvl-star">${player.level}</span>
          </div>
          <div class="friend-meta">
            <div class="friend-name-row">
              <span class="friend-name">${escapeHtml(player.name)}#${escapeHtml(player.tag)}</span>
              <span class="friend-status-pill ${player.status}">
                <span class="status-dot ${player.status}"></span>${statusLabel}
              </span>
            </div>
            <div class="friend-sub">\u{1F3C6} ${formatNum(player.trophies)}</div>
          </div>
          <div class="friend-actions">
            ${isAlreadyFriend ? `<span class="friend-status-pill online">Friends</span>` : player.requestPending ? `<span class="friend-status-pill in-match">Sent</span>` : `<button class="small-pill-btn" data-req-id="${escapeHtml(player.id)}">Send Request</button>`}
          </div>
        `;
          card.querySelector("[data-req-id]")?.addEventListener("click", () => {
            this.audio.playClick();
            this.net.sendFriendRequest({ targetId: player.id });
          });
          listEl.appendChild(card);
        }
      } else {
        const tip = document.createElement("div");
        tip.className = "friends-empty-state";
        tip.textContent = this.net.getConnectionMode() === "server" ? "Only real registered players appear here. Search by your friend\u2019s Name or Name#Tag to send a live friend request." : "Only real players appear here. Connect both devices to the Multiplayer Server (tap the status pill above) or open a second tab to search and add real friends.";
        listEl.appendChild(tip);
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
      if (this.isLeaveModalOpen()) return false;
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
        if (e.key === "Escape" && this.isLeaveModalOpen()) {
          this.audio.playClick();
          this.closeLeaveMatchModal();
          return;
        }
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
      this.net.updatePresence("in-match", this.settings.profile);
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
      const pauseOfflineTimers = this.isLeaveModalOpen() && (this.matchType === "ai" || this.matchType === "local" || this.net.opponentIsBot);
      if (!pauseOfflineTimers && this.uiScreen === "playing" && this.phase === "aiming" && (this.matchType === "online" || this.matchType === "friends" || this.matchType === "ai")) {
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
      if (!pauseOfflineTimers && this.isAiTurn() && this.aiPendingPlan) {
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
        const localPlayerId = this.matchType === "online" || this.matchType === "friends" ? this.net.localPlayer : 1;
        const localWon = this.matchType === "local" ? this.rules.winner === 1 : this.rules.winner === localPlayerId;
        if (localWon) {
          this.audio.playVictory();
        } else {
          this.audio.playDefeat();
        }
        const queenCoveredByLocal = localPlayerId === 1 && this.rules.queenState === "covered-p1" || localPlayerId === 2 && this.rules.queenState === "covered-p2";
        const stake = getMatchStake(this.matchType);
        let coinsDelta = 0;
        let gemsEarned = 0;
        let trophiesDelta = 0;
        let xpGain = 0;
        if (localWon) {
          this.settings.p1Wins++;
          coinsDelta = stake > 0 ? stake * 2 : 200;
          gemsEarned = queenCoveredByLocal ? 40 : 25;
          trophiesDelta = this.matchType === "online" ? 35 : this.matchType === "friends" ? 20 : 10;
          xpGain = 300;
          this.settings.profile.coins += coinsDelta;
          this.settings.profile.gems += gemsEarned;
          this.settings.profile.trophies += trophiesDelta;
          this.settings.profile.xp += xpGain;
        } else {
          this.settings.p2Wins++;
          const coinsDeducted = Math.min(this.settings.profile.coins, stake);
          coinsDelta = -coinsDeducted;
          this.settings.profile.coins = Math.max(0, this.settings.profile.coins - coinsDeducted);
          trophiesDelta = this.matchType === "online" ? -Math.min(this.settings.profile.trophies, 15) : 0;
          this.settings.profile.trophies = Math.max(0, this.settings.profile.trophies + trophiesDelta);
          xpGain = 80;
          this.settings.profile.xp += xpGain;
        }
        while (this.settings.profile.xp >= this.settings.profile.xpToNext) {
          this.settings.profile.xp -= this.settings.profile.xpToNext;
          this.settings.profile.level++;
          this.settings.profile.xpToNext = Math.round(this.settings.profile.xpToNext * 1.18);
        }
        if (this.rules.mode === "freestyle") {
          this.settings.bestFreestyle = Math.max(
            this.settings.bestFreestyle,
            this.rules.p1Score,
            this.rules.p2Score
          );
        }
        this.persistSettings();
        this.net.updatePresence("online", this.settings.profile);
        this.updateProfileUI();
        this.showGameOver(localWon, coinsDelta, gemsEarned, trophiesDelta, xpGain);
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
    showGameOver(localWon, coinsDelta = 1e3, gemsEarned = 25, trophiesDelta = 35, xpGain = 300) {
      this.voice.stop();
      const p = this.settings.profile;
      this.gameoverScreen.classList.toggle("defeat", !localWon);
      this.setText("go-result-icon", localWon ? "\u{1F451}" : "\u{1F494}");
      this.setText("winner-title", localWon ? "YOU WON!" : "YOU LOST!");
      this.setText(
        "winner-reason",
        localWon ? `MATCH WON \u2022 ${this.rules.winReason}` : `DEFEAT \u2022 ${this.rules.winReason}`
      );
      this.setText("go-mvp-tag", localWon ? "MVP!" : "BETTER LUCK NEXT TIME");
      const isP1Local = this.matchType !== "friends" && this.matchType !== "online" ? true : this.net.localPlayer === 1;
      const p1Profile = isP1Local ? p : this.opponentInfo;
      const p2Profile = isP1Local ? this.opponentInfo : p;
      const p1Img = document.getElementById("go-p1-avatar");
      const p2Img = document.getElementById("go-p2-avatar");
      if (p1Img) p1Img.src = p1Profile.avatar;
      if (p2Img) p2Img.src = p2Profile.avatar;
      this.setText("go-p1-name", p1Profile.name);
      this.setText("go-p2-name", p2Profile.name);
      this.setText("go-p1-lvl", String(p1Profile.level));
      this.setText("go-p2-lvl", String(p2Profile.level));
      this.setText("final-p1", String(this.rules.p1Score));
      this.setText("final-p2", String(this.rules.p2Score));
      this.setText("reward-coins-label", localWon ? "COINS & GEMS" : "MATCH STAKE LOST");
      const coinsEl = document.getElementById("reward-coins");
      if (coinsEl) {
        coinsEl.textContent = coinsDelta > 0 ? `+${formatNum(coinsDelta)} \u2605` : coinsDelta < 0 ? `-${formatNum(Math.abs(coinsDelta))} \u2605` : "0 \u2605";
        coinsEl.classList.toggle("loss", coinsDelta < 0);
      }
      this.setText(
        "reward-gems",
        localWon ? `+${gemsEarned} \u2666 Gems Earned` : `Balance: ${formatNum(p.coins)} \u2605`
      );
      const trophiesEl = document.getElementById("reward-trophies");
      if (trophiesEl) {
        trophiesEl.textContent = trophiesDelta > 0 ? `+${trophiesDelta}` : trophiesDelta < 0 ? `${trophiesDelta}` : "0";
        trophiesEl.classList.toggle("loss", trophiesDelta < 0);
      }
      this.setText("reward-rank-sub", getLeagueName(p.trophies));
      const pct = Math.min(100, Math.round(p.xp / p.xpToNext * 100));
      this.setText("go-xp-lvl", String(p.level));
      this.setText("go-xp-pct", `${pct}%`);
      this.setText("go-xp-text", `${formatNum(p.xp)} / ${formatNum(p.xpToNext)} XP (+${xpGain} XP)`);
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
//# sourceMappingURL=data:application/json;base64,ewogICJ2ZXJzaW9uIjogMywKICAic291cmNlcyI6IFsiLi4vLi4vb3B0L3BpbGxvd2ZvcnQvd2ViLWtpdC9wbGF0Zm9ybS50cyIsICIuLi9zcmMvcGh5c2ljcy50cyIsICIuLi9zcmMvYWkudHMiLCAiLi4vLi4vb3B0L3BpbGxvd2ZvcnQvd2ViLWtpdC9hdWRpby50cyIsICIuLi9zcmMvYXVkaW8udHMiLCAiLi4vc3JjL2Nvc21ldGljcy50cyIsICIuLi9zcmMvZnJpZW5kcy50cyIsICIuLi9zcmMvbmV0d29yay50cyIsICIuLi9zcmMvcmVuZGVyZXIudHMiLCAiLi4vc3JjL3J1bGVzLnRzIiwgIi4uL3NyYy92b2ljZS50cyIsICIuLi9zcmMvbWFpbi50cyJdLAogICJzb3VyY2VzQ29udGVudCI6IFsiLyoqXG4gKiBAZmlsZW92ZXJ2aWV3IFBsYXRmb3JtIHN0b3JhZ2UsIGF1dG8tc2F2ZSwgYW5kIHRvdWNoLWdhbWVwYWQgaGVscGVycyBmb3JcbiAqIFBpbGxvd2ZvcnQgV2ViIGdhbWVzLlxuICpcbiAqIFdyYXBzIGB3aW5kb3cucGlsbG93Zm9ydD8uc3RvcmFnZWAgKHdpdGggYSBzYWZlIGBsb2NhbFN0b3JhZ2VgIGZhbGxiYWNrIGZvclxuICogbG9jYWwgcGxheXRlc3RzIGFuZCBzdGFuZGFsb25lIHByZXZpZXdzKSBhbmQgYHdpbmRvdy5waWxsb3dmb3J0Py5nYW1lcGFkYFxuICogc28gZ2FtZXMgZG8gbm90IG5lZWQgdG8gcmUtaW1wbGVtZW50IHBlcnNpc3RlbmNlIHBsdW1iaW5nIG9yIHJlYWQgU0RLIGAuZC50c2BcbiAqIGZpbGVzIG9uIGV2ZXJ5IGJ1aWxkLlxuICovXG5cbi8qKiBBIHRvdWNoLWdhbWVwYWQgYnV0dG9uIHNwZWMgbWF0Y2hpbmcgYHBpbGxvd2ZvcnQvZ2FtZXBhZC5kLnRzYC4gKi9cbmV4cG9ydCB0eXBlIEdhbWVwYWRCdXR0b24gPSB0cnVlIHwgc3RyaW5nIHwge2xhYmVsOiBzdHJpbmc7IGtleTogc3RyaW5nfTtcblxuLyoqIFRvdWNoLWdhbWVwYWQgY29udHJvbCBsYXlvdXQgbWF0Y2hpbmcgYHBpbGxvd2ZvcnQvZ2FtZXBhZC5kLnRzYC4gKi9cbmV4cG9ydCBpbnRlcmZhY2UgR2FtZXBhZENvbnRyb2xzIHtcbiAgZHBhZD86IHRydWUgfCAnYXJyb3dzJyB8ICd3YXNkJztcbiAgYT86IEdhbWVwYWRCdXR0b247XG4gIGI/OiBHYW1lcGFkQnV0dG9uO1xuICB4PzogR2FtZXBhZEJ1dHRvbjtcbiAgeT86IEdhbWVwYWRCdXR0b247XG4gIGxvb2s/OiAoZHg6IG51bWJlciwgZHk6IG51bWJlcikgPT4gdm9pZDtcbiAgem9vbT86IHRydWU7XG59XG5cbi8qKiBPcHRpb25zIGZvciByZWdpc3RlckF1dG9TYXZlKCksIG1hdGNoaW5nIGBwaWxsb3dmb3J0L3N0b3JhZ2UuZC50c2AuICovXG5leHBvcnQgaW50ZXJmYWNlIEF1dG9TYXZlT3B0aW9ucyB7XG4gIC8qKiBQZXJpb2RpYyBzYXZlIGludGVydmFsIGluIG1zIChkZWZhdWx0IDEwMDAwLCBtaW4gMTAwMDsgMCBkaXNhYmxlcykuICovXG4gIGludGVydmFsTXM/OiBudW1iZXI7XG4gIC8qKiBXaGVuIHNldCwgcGVyc2lzdHMgdGhlIGNhbGxiYWNrJ3MgcmV0dXJuIHZhbHVlIHVuZGVyIHRoaXMgc2luZ2xlIGtleS4gKi9cbiAga2V5Pzogc3RyaW5nO1xufVxuXG4vKiogQ2FsbGJhY2sgcGFzc2VkIHRvIHJlZ2lzdGVyQXV0b1NhdmUoKS4gKi9cbmV4cG9ydCB0eXBlIEF1dG9TYXZlQ2FsbGJhY2sgPSAoXG4gIHJlYXNvbjogc3RyaW5nLFxuKSA9PlxuICB8IFJlY29yZDxzdHJpbmcsIHVua25vd24+XG4gIHwgdW5rbm93blxuICB8IHZvaWRcbiAgfCBQcm9taXNlPFJlY29yZDxzdHJpbmcsIHVua25vd24+IHwgdW5rbm93biB8IHZvaWQ+O1xuXG5pbnRlcmZhY2UgUGlsbG93Zm9ydFN0b3JhZ2Uge1xuICBnZXQ8VCA9IHVua25vd24+KGtleTogc3RyaW5nLCBkZWZhdWx0VmFsdWU/OiBUKTogUHJvbWlzZTxUIHwgbnVsbD47XG4gIHNldDxUPihrZXk6IHN0cmluZywgdmFsdWU6IFQpOiBQcm9taXNlPFQ+O1xuICBkZWxldGUoa2V5OiBzdHJpbmcpOiBQcm9taXNlPHZvaWQ+O1xuICBvbkF1dG9TYXZlKGNhbGxiYWNrOiBBdXRvU2F2ZUNhbGxiYWNrLCBvcHRpb25zPzogQXV0b1NhdmVPcHRpb25zKTogKCkgPT4gdm9pZDtcbn1cblxuaW50ZXJmYWNlIFBpbGxvd2ZvcnRHbG9iYWwge1xuICBzdG9yYWdlPzogUGlsbG93Zm9ydFN0b3JhZ2U7XG4gIGdhbWVwYWQ/OiB7XG4gICAgc2V0Q29udHJvbHMoY29udHJvbHM6IEdhbWVwYWRDb250cm9scyB8IG51bGwpOiB2b2lkO1xuICB9O1xufVxuXG4vKipcbiAqIE1heCB0aW1lIChtcykgdG8gd2FpdCBmb3IgdGhlIHBhcmVudC1mcmFtZSBzdG9yYWdlIGJyaWRnZSBiZWZvcmUgZmFsbGluZyBiYWNrXG4gKiB0byBgbG9jYWxTdG9yYWdlYC4gUHJldmVudHMgMTVzIGZyZWV6ZXMgd2hlbiBhIGdhbWUgaXMgZW1iZWRkZWQgaW4gYW4gaWZyYW1lXG4gKiB3aXRob3V0IFBpbGxvd2ZvcnQncyBzdG9yYWdlIGhvc3QgKGUuZy4gWmlwbGluZSBTeFMgb3IgQ3Jvd2RQaXgpLlxuICovXG5jb25zdCBIT1NUX1NUT1JBR0VfVElNRU9VVF9NUyA9IDIwMDA7XG5cbi8qKiBTdG9yYWdlIGluc3RhbmNlcyB0aGF0IHRpbWVkIG91dCB3aXRoIG5vIGhvc3QgcmVzcG9uZGVyIChjaXJjdWl0IGJyZWFrZXIpLiAqL1xuY29uc3QgdGltZWRPdXRTdG9yYWdlcyA9IG5ldyBXZWFrU2V0PFBpbGxvd2ZvcnRTdG9yYWdlPigpO1xuXG5mdW5jdGlvbiBnZXRQaWxsb3dmb3J0KCk6IFBpbGxvd2ZvcnRHbG9iYWwgfCB1bmRlZmluZWQge1xuICByZXR1cm4gKGdsb2JhbFRoaXMgYXMge3BpbGxvd2ZvcnQ/OiBQaWxsb3dmb3J0R2xvYmFsfSkucGlsbG93Zm9ydDtcbn1cblxuZnVuY3Rpb24gY2FsbEhvc3RTdG9yYWdlPFQ+KFxuICBzdG9yYWdlOiBQaWxsb3dmb3J0U3RvcmFnZSxcbiAgZm46ICgpID0+IFByb21pc2U8VD4sXG4pOiBQcm9taXNlPFQ+IHtcbiAgaWYgKHRpbWVkT3V0U3RvcmFnZXMuaGFzKHN0b3JhZ2UpKSB7XG4gICAgcmV0dXJuIFByb21pc2UucmVqZWN0KG5ldyBFcnJvcignSG9zdCBzdG9yYWdlIHRpbWVkIG91dCcpKTtcbiAgfVxuICByZXR1cm4gbmV3IFByb21pc2U8VD4oKHJlc29sdmUsIHJlamVjdCkgPT4ge1xuICAgIGxldCBzZXR0bGVkID0gZmFsc2U7XG4gICAgY29uc3QgdGltZXIgPSBzZXRUaW1lb3V0KCgpID0+IHtcbiAgICAgIGlmIChzZXR0bGVkKSByZXR1cm47XG4gICAgICBzZXR0bGVkID0gdHJ1ZTtcbiAgICAgIHRpbWVkT3V0U3RvcmFnZXMuYWRkKHN0b3JhZ2UpO1xuICAgICAgY29uc29sZS53YXJuKFxuICAgICAgICAnW3dlYi1raXRdIGhvc3Qgc3RvcmFnZSB0aW1lZCBvdXQ7IGZhbGxpbmcgYmFjayB0byBsb2NhbFN0b3JhZ2UgZm9yIHRoaXMgc2Vzc2lvbi4nLFxuICAgICAgKTtcbiAgICAgIHJlamVjdChuZXcgRXJyb3IoJ0hvc3Qgc3RvcmFnZSB0aW1lZCBvdXQnKSk7XG4gICAgfSwgSE9TVF9TVE9SQUdFX1RJTUVPVVRfTVMpO1xuXG4gICAgUHJvbWlzZS5yZXNvbHZlKClcbiAgICAgIC50aGVuKGZuKVxuICAgICAgLnRoZW4oXG4gICAgICAgICh2YWx1ZSkgPT4ge1xuICAgICAgICAgIGNsZWFyVGltZW91dCh0aW1lcik7XG4gICAgICAgICAgaWYgKCFzZXR0bGVkKSB7XG4gICAgICAgICAgICBzZXR0bGVkID0gdHJ1ZTtcbiAgICAgICAgICAgIHJlc29sdmUodmFsdWUpO1xuICAgICAgICAgIH1cbiAgICAgICAgfSxcbiAgICAgICAgKGVycikgPT4ge1xuICAgICAgICAgIGNsZWFyVGltZW91dCh0aW1lcik7XG4gICAgICAgICAgaWYgKCFzZXR0bGVkKSB7XG4gICAgICAgICAgICBzZXR0bGVkID0gdHJ1ZTtcbiAgICAgICAgICAgIHJlamVjdChlcnIpO1xuICAgICAgICAgIH1cbiAgICAgICAgfSxcbiAgICAgICk7XG4gIH0pO1xufVxuXG5mdW5jdGlvbiByZWFkTG9jYWxTdG9yYWdlPFQ+KGtleTogc3RyaW5nLCBkZWZhdWx0VmFsdWU6IFQpOiBUIHtcbiAgdHJ5IHtcbiAgICBjb25zdCByYXcgPSBnbG9iYWxUaGlzLmxvY2FsU3RvcmFnZT8uZ2V0SXRlbShrZXkpO1xuICAgIGlmIChyYXcgPT09IG51bGwgfHwgcmF3ID09PSB1bmRlZmluZWQpIHJldHVybiBkZWZhdWx0VmFsdWU7XG4gICAgcmV0dXJuIEpTT04ucGFyc2UocmF3KSBhcyBUO1xuICB9IGNhdGNoIHtcbiAgICByZXR1cm4gZGVmYXVsdFZhbHVlO1xuICB9XG59XG5cbmZ1bmN0aW9uIHdyaXRlTG9jYWxTdG9yYWdlKGtleTogc3RyaW5nLCB2YWx1ZTogdW5rbm93bik6IHZvaWQge1xuICB0cnkge1xuICAgIGlmICh2YWx1ZSA9PT0gdW5kZWZpbmVkKSB7XG4gICAgICBnbG9iYWxUaGlzLmxvY2FsU3RvcmFnZT8ucmVtb3ZlSXRlbShrZXkpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBjb25zdCBzZXJpYWxpemVkID0gSlNPTi5zdHJpbmdpZnkodmFsdWUpO1xuICAgIGlmIChzZXJpYWxpemVkICE9PSB1bmRlZmluZWQpIHtcbiAgICAgIGdsb2JhbFRoaXMubG9jYWxTdG9yYWdlPy5zZXRJdGVtKGtleSwgc2VyaWFsaXplZCk7XG4gICAgfVxuICB9IGNhdGNoIHtcbiAgICAvLyBPcGFxdWUgYmxvYjogaWZyYW1lcyBhbmQgcXVvdGEgZXJyb3JzIHRocm93OyBpZ25vcmUgc2FmZWx5LlxuICB9XG59XG5cbi8qKlxuICogUmVhZHMgcGVyc2lzdGVkIEpTT04gZm9yIGBrZXlgLCBmYWxsaW5nIGJhY2sgdG8gYGxvY2FsU3RvcmFnZWAgYW5kIHRoZW5cbiAqIGBkZWZhdWx0VmFsdWVgIHdoZW4gbWlzc2luZyBvciB1bnJlYWRhYmxlLlxuICovXG5leHBvcnQgYXN5bmMgZnVuY3Rpb24gbG9hZFN0YXRlPFQ+KGtleTogc3RyaW5nLCBkZWZhdWx0VmFsdWU6IFQpOiBQcm9taXNlPFQ+IHtcbiAgY29uc3Qgc3RvcmFnZSA9IGdldFBpbGxvd2ZvcnQoKT8uc3RvcmFnZTtcbiAgaWYgKHN0b3JhZ2U/LmdldCkge1xuICAgIHRyeSB7XG4gICAgICBjb25zdCB2YWx1ZSA9IGF3YWl0IGNhbGxIb3N0U3RvcmFnZShzdG9yYWdlLCAoKSA9PlxuICAgICAgICBzdG9yYWdlLmdldDxUPihrZXksIGRlZmF1bHRWYWx1ZSksXG4gICAgICApO1xuICAgICAgcmV0dXJuIHZhbHVlID09PSBudWxsIHx8IHZhbHVlID09PSB1bmRlZmluZWQgPyBkZWZhdWx0VmFsdWUgOiB2YWx1ZTtcbiAgICB9IGNhdGNoIHtcbiAgICAgIC8vIEZhbGwgdGhyb3VnaCB0byBsb2NhbFN0b3JhZ2UgZmFsbGJhY2suXG4gICAgfVxuICB9XG4gIHJldHVybiByZWFkTG9jYWxTdG9yYWdlKGtleSwgZGVmYXVsdFZhbHVlKTtcbn1cblxuLyoqXG4gKiBQZXJzaXN0cyBKU09OLXNlcmlhbGl6YWJsZSBgdmFsdWVgIHVuZGVyIGBrZXlgIHZpYSBwbGF0Zm9ybSBzdG9yYWdlLCBmYWxsaW5nXG4gKiBiYWNrIHRvIGBsb2NhbFN0b3JhZ2VgLiBOZXZlciB0aHJvd3Mgb24gc3RvcmFnZSB1bmF2YWlsYWJpbGl0eS5cbiAqL1xuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIHNhdmVTdGF0ZTxUPihrZXk6IHN0cmluZywgdmFsdWU6IFQpOiBQcm9taXNlPFQ+IHtcbiAgY29uc3Qgc3RvcmFnZSA9IGdldFBpbGxvd2ZvcnQoKT8uc3RvcmFnZTtcbiAgaWYgKHN0b3JhZ2U/LnNldCkge1xuICAgIHRyeSB7XG4gICAgICByZXR1cm4gYXdhaXQgY2FsbEhvc3RTdG9yYWdlKHN0b3JhZ2UsICgpID0+IHN0b3JhZ2Uuc2V0KGtleSwgdmFsdWUpKTtcbiAgICB9IGNhdGNoIHtcbiAgICAgIC8vIEZhbGwgdGhyb3VnaCB0byBsb2NhbFN0b3JhZ2UgZmFsbGJhY2suXG4gICAgfVxuICB9XG4gIHdyaXRlTG9jYWxTdG9yYWdlKGtleSwgdmFsdWUpO1xuICByZXR1cm4gdmFsdWU7XG59XG5cbi8qKiBEZWxldGVzIGBrZXlgIGZyb20gcGxhdGZvcm0gc3RvcmFnZSAob3IgYGxvY2FsU3RvcmFnZWAgZmFsbGJhY2spLiAqL1xuZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIGRlbGV0ZVN0YXRlKGtleTogc3RyaW5nKTogUHJvbWlzZTx2b2lkPiB7XG4gIGNvbnN0IHN0b3JhZ2UgPSBnZXRQaWxsb3dmb3J0KCk/LnN0b3JhZ2U7XG4gIGlmIChzdG9yYWdlPy5kZWxldGUpIHtcbiAgICB0cnkge1xuICAgICAgYXdhaXQgY2FsbEhvc3RTdG9yYWdlKHN0b3JhZ2UsICgpID0+IHN0b3JhZ2UuZGVsZXRlKGtleSkpO1xuICAgICAgcmV0dXJuO1xuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gRmFsbCB0aHJvdWdoIHRvIGxvY2FsU3RvcmFnZSBmYWxsYmFjay5cbiAgICB9XG4gIH1cbiAgdHJ5IHtcbiAgICBnbG9iYWxUaGlzLmxvY2FsU3RvcmFnZT8ucmVtb3ZlSXRlbShrZXkpO1xuICB9IGNhdGNoIHtcbiAgICAvLyBJZ25vcmUgaW4gb3BhcXVlIGlmcmFtZXMuXG4gIH1cbn1cblxuZnVuY3Rpb24gbWlycm9yQXV0b1NhdmVUb0xvY2FsU3RvcmFnZShcbiAgZGF0YTogdW5rbm93bixcbiAgb3B0aW9uczogQXV0b1NhdmVPcHRpb25zLFxuKTogdm9pZCB7XG4gIGlmIChkYXRhID09PSB1bmRlZmluZWQgfHwgZGF0YSA9PT0gbnVsbCkgcmV0dXJuO1xuICBpZiAob3B0aW9ucy5rZXkpIHtcbiAgICB3cml0ZUxvY2FsU3RvcmFnZShvcHRpb25zLmtleSwgZGF0YSk7XG4gIH0gZWxzZSBpZiAodHlwZW9mIGRhdGEgPT09ICdvYmplY3QnICYmICFBcnJheS5pc0FycmF5KGRhdGEpKSB7XG4gICAgZm9yIChjb25zdCBbaywgdl0gb2YgT2JqZWN0LmVudHJpZXMoZGF0YSBhcyBSZWNvcmQ8c3RyaW5nLCB1bmtub3duPikpIHtcbiAgICAgIGlmICh2ICE9PSB1bmRlZmluZWQpIHdyaXRlTG9jYWxTdG9yYWdlKGssIHYpO1xuICAgIH1cbiAgfVxufVxuXG5hc3luYyBmdW5jdGlvbiBwZXJzaXN0QXV0b1NhdmVSZXN1bHQoXG4gIGRhdGE6IHVua25vd24sXG4gIG9wdGlvbnM6IEF1dG9TYXZlT3B0aW9ucyxcbik6IFByb21pc2U8dm9pZD4ge1xuICBpZiAoZGF0YSA9PT0gdW5kZWZpbmVkIHx8IGRhdGEgPT09IG51bGwpIHJldHVybjtcbiAgaWYgKG9wdGlvbnMua2V5KSB7XG4gICAgYXdhaXQgc2F2ZVN0YXRlKG9wdGlvbnMua2V5LCBkYXRhKTtcbiAgfSBlbHNlIGlmICh0eXBlb2YgZGF0YSA9PT0gJ29iamVjdCcgJiYgIUFycmF5LmlzQXJyYXkoZGF0YSkpIHtcbiAgICBhd2FpdCBQcm9taXNlLmFsbChcbiAgICAgIE9iamVjdC5lbnRyaWVzKGRhdGEgYXMgUmVjb3JkPHN0cmluZywgdW5rbm93bj4pXG4gICAgICAgIC5maWx0ZXIoKFssIHZdKSA9PiB2ICE9PSB1bmRlZmluZWQpXG4gICAgICAgIC5tYXAoKFtrLCB2XSkgPT4gc2F2ZVN0YXRlKGssIHYpKSxcbiAgICApO1xuICB9XG59XG5cbi8qKlxuICogUmVnaXN0ZXJzIGFuIGF1dG8tc2F2ZSBjYWxsYmFjayB1c2luZyBgcGlsbG93Zm9ydC5zdG9yYWdlLm9uQXV0b1NhdmVgIHdoZW5cbiAqIGF2YWlsYWJsZSwgb3IgZmFsbHMgYmFjayB0byBgdmlzaWJpbGl0eWNoYW5nZWAsIGBwYWdlaGlkZWAsIGFuZCBhIHBlcmlvZGljXG4gKiB0aW1lciB3cml0aW5nIHRocm91Z2ggYHNhdmVTdGF0ZWAuIFJldHVybnMgYHVuc3Vic2NyaWJlKClgLlxuICovXG5leHBvcnQgZnVuY3Rpb24gcmVnaXN0ZXJBdXRvU2F2ZShcbiAgY2FsbGJhY2s6IEF1dG9TYXZlQ2FsbGJhY2ssXG4gIG9wdGlvbnM6IEF1dG9TYXZlT3B0aW9ucyA9IHt9LFxuKTogKCkgPT4gdm9pZCB7XG4gIGNvbnN0IHN0b3JhZ2UgPSBnZXRQaWxsb3dmb3J0KCk/LnN0b3JhZ2U7XG4gIGlmIChzdG9yYWdlPy5vbkF1dG9TYXZlICYmICF0aW1lZE91dFN0b3JhZ2VzLmhhcyhzdG9yYWdlKSkge1xuICAgIHJldHVybiBzdG9yYWdlLm9uQXV0b1NhdmUoYXN5bmMgKHJlYXNvbikgPT4ge1xuICAgICAgY29uc3QgZGF0YSA9IGF3YWl0IGNhbGxiYWNrKHJlYXNvbik7XG4gICAgICBpZiAodGltZWRPdXRTdG9yYWdlcy5oYXMoc3RvcmFnZSkpIHtcbiAgICAgICAgYXdhaXQgcGVyc2lzdEF1dG9TYXZlUmVzdWx0KGRhdGEsIG9wdGlvbnMpO1xuICAgICAgICByZXR1cm4gdW5kZWZpbmVkO1xuICAgICAgfVxuICAgICAgLy8gTWlycm9yIHRvIGxvY2FsU3RvcmFnZSAoY2F1Z2h0IG5vLW9wIGluIHJlYWwgUGlsbG93Zm9ydCBnYW1lIGlmcmFtZXMpXG4gICAgICAvLyBzbyBob3N0bGVzcyBpZnJhbWVzIHN0aWxsIHBlcnNpc3QgaWYgbm8gZWFybGllciByZWFkIHRpbWVkIG91dCwgd2hpbGVcbiAgICAgIC8vIHJldHVybmluZyBgZGF0YWAgcHJlc2VydmVzIHN0b3JhZ2UuanMncyBzZXRCYXRjaCArIGZsdXNoSW1tZWRpYXRlLlxuICAgICAgbWlycm9yQXV0b1NhdmVUb0xvY2FsU3RvcmFnZShkYXRhLCBvcHRpb25zKTtcbiAgICAgIHJldHVybiBkYXRhO1xuICAgIH0sIG9wdGlvbnMpO1xuICB9XG5cbiAgbGV0IGRpc3Bvc2VkID0gZmFsc2U7XG4gIGNvbnN0IHJ1biA9IGFzeW5jIChyZWFzb246IHN0cmluZykgPT4ge1xuICAgIGlmIChkaXNwb3NlZCkgcmV0dXJuO1xuICAgIHRyeSB7XG4gICAgICBjb25zdCBkYXRhID0gYXdhaXQgY2FsbGJhY2socmVhc29uKTtcbiAgICAgIGF3YWl0IHBlcnNpc3RBdXRvU2F2ZVJlc3VsdChkYXRhLCBvcHRpb25zKTtcbiAgICB9IGNhdGNoIChlcnJvcikge1xuICAgICAgY29uc29sZS5lcnJvcignW3dlYi1raXRdIGF1dG8tc2F2ZTonLCBlcnJvcik7XG4gICAgfVxuICB9O1xuXG4gIGNvbnN0IGFib3J0ID0gbmV3IEFib3J0Q29udHJvbGxlcigpO1xuICBjb25zdCBsaXN0ZW5lck9wdHMgPSB7c2lnbmFsOiBhYm9ydC5zaWduYWx9O1xuICBjb25zdCBkb2MgPSAoZ2xvYmFsVGhpcyBhcyB7ZG9jdW1lbnQ/OiBEb2N1bWVudH0pLmRvY3VtZW50O1xuICBjb25zdCB3aW4gPSAoZ2xvYmFsVGhpcyBhcyB7d2luZG93PzogV2luZG93fSkud2luZG93O1xuICBkb2M/LmFkZEV2ZW50TGlzdGVuZXIoXG4gICAgJ3Zpc2liaWxpdHljaGFuZ2UnLFxuICAgICgpID0+IHtcbiAgICAgIGlmIChkb2M/LnZpc2liaWxpdHlTdGF0ZSA9PT0gJ2hpZGRlbicpIHZvaWQgcnVuKCd2aXNpYmlsaXR5Y2hhbmdlJyk7XG4gICAgfSxcbiAgICBsaXN0ZW5lck9wdHMsXG4gICk7XG4gIHdpbj8uYWRkRXZlbnRMaXN0ZW5lcigncGFnZWhpZGUnLCAoKSA9PiB2b2lkIHJ1bigncGFnZWhpZGUnKSwgbGlzdGVuZXJPcHRzKTtcblxuICBjb25zdCByYXdJbnRlcnZhbCA9IG9wdGlvbnMuaW50ZXJ2YWxNcyA/PyAxMDAwMDtcbiAgbGV0IHRpbWVyOiBSZXR1cm5UeXBlPHR5cGVvZiBzZXRJbnRlcnZhbD4gfCBudWxsID0gbnVsbDtcbiAgaWYgKE51bWJlci5pc0Zpbml0ZShyYXdJbnRlcnZhbCkgJiYgcmF3SW50ZXJ2YWwgPiAwKSB7XG4gICAgY29uc3QgY2xhbXBlZE1zID0gTWF0aC5tYXgoMTAwMCwgcmF3SW50ZXJ2YWwpO1xuICAgIHRpbWVyID0gc2V0SW50ZXJ2YWwoKCkgPT4gdm9pZCBydW4oJ2ludGVydmFsJyksIGNsYW1wZWRNcyk7XG4gIH1cblxuICByZXR1cm4gKCkgPT4ge1xuICAgIGRpc3Bvc2VkID0gdHJ1ZTtcbiAgICBhYm9ydC5hYm9ydCgpO1xuICAgIGlmICh0aW1lciAhPT0gbnVsbCkgY2xlYXJJbnRlcnZhbCh0aW1lcik7XG4gIH07XG59XG5cbi8qKlxuICogU2hvd3Mgb3IgdXBkYXRlcyB0b3VjaCBjb250cm9scyBvbiBwaG9uZXMsIG9yIGhpZGVzIHRoZW0gd2hlbiBgbnVsbGAuXG4gKiBTYWZlIG5vLW9wIHdoZW4gdGhlIHRvdWNoLWdhbWVwYWQgc2NyaXB0IGlzIG5vdCBsb2FkZWQuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBzZXRUb3VjaENvbnRyb2xzKGNvbnRyb2xzOiBHYW1lcGFkQ29udHJvbHMgfCBudWxsKTogdm9pZCB7XG4gIHRyeSB7XG4gICAgKFxuICAgICAgZ2xvYmFsVGhpcyBhcyB7cGlsbG93Zm9ydD86IFBpbGxvd2ZvcnRHbG9iYWx9XG4gICAgKS5waWxsb3dmb3J0Py5nYW1lcGFkPy5zZXRDb250cm9scyhjb250cm9scyk7XG4gIH0gY2F0Y2gge1xuICAgIC8vIElnbm9yZSBpZiB0b3VjaC1nYW1lcGFkIGhvc3Qgc2NyaXB0IGlzIHVuYXZhaWxhYmxlLlxuICB9XG59XG4iLCAiaW1wb3J0IHsgUGh5c2ljc0NvbmZpZywgUGh5c2ljc0V2ZW50LCBQaWVjZSwgUGllY2VLaW5kIH0gZnJvbSAnLi90eXBlcyc7XG5cbmV4cG9ydCBjb25zdCBERUZBVUxUX1BIWVNJQ1NfQ09ORklHOiBQaHlzaWNzQ29uZmlnID0ge1xuICBmaXhlZER0OiAxIC8gMTIwLFxuICBzdWJzdGVwczogNCxcbiAgY29pblJhZGl1czogMC4wMjk1LFxuICBzdHJpa2VyUmFkaXVzOiAwLjAzODUsXG4gIGNvaW5NYXNzOiAxLjAsXG4gIHN0cmlrZXJNYXNzOiAyLjM1LFxuICByZXN0aXR1dGlvbkNvaW46IDAuODcsXG4gIHJlc3RpdHV0aW9uU3RyaWtlcjogMC44OSxcbiAgcmVzdGl0dXRpb25DdXNoaW9uOiAwLjc3LFxuICBraW5ldGljRnJpY3Rpb246IDAuNTYsXG4gIGxpbmVhckRhbXBpbmc6IDAuMzQsXG4gIHN0b3BTcGVlZDogMC4wMDQ1LFxuICBtYXhTdHJpa2VyU3BlZWQ6IDIuNTUsXG4gIG1heFB1bGxEaXN0OiAwLjIyNSxcbiAgbWluUHVsbERpc3Q6IDAuMDI0LFxuICBwb2NrZXRPZmZzZXQ6IDAuMDU0LFxuICBwb2NrZXRWaXN1YWxSYWRpdXM6IDAuMDQ5LFxuICBwb2NrZXRDYXB0dXJlQ29pbjogMC4wNDIsXG4gIHBvY2tldENhcHR1cmVTdHJpa2VyOiAwLjAzOCxcbiAgamF3T2Zmc2V0OiAwLjEwNixcbiAgamF3UmFkaXVzOiAwLjAwNixcbiAgYmFzZWxpbmVZMTogMC44MjgsXG4gIGJhc2VsaW5lWTI6IDAuMTcyLFxuICBiYXNlbGluZU1pblg6IDAuMjIyLFxuICBiYXNlbGluZU1heFg6IDAuNzc4LFxufTtcblxuZXhwb3J0IGludGVyZmFjZSBWZWMyIHtcbiAgeDogbnVtYmVyO1xuICB5OiBudW1iZXI7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBnZXRQb2NrZXRzKGNmZzogUGh5c2ljc0NvbmZpZyk6IFZlYzJbXSB7XG4gIGNvbnN0IHAgPSBjZmcucG9ja2V0T2Zmc2V0O1xuICByZXR1cm4gW1xuICAgIHsgeDogcCwgeTogcCB9LFxuICAgIHsgeDogMSAtIHAsIHk6IHAgfSxcbiAgICB7IHg6IHAsIHk6IDEgLSBwIH0sXG4gICAgeyB4OiAxIC0gcCwgeTogMSAtIHAgfSxcbiAgXTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGdldFBvY2tldEphd3MoY2ZnOiBQaHlzaWNzQ29uZmlnKTogVmVjMltdIHtcbiAgY29uc3QgaiA9IGNmZy5qYXdPZmZzZXQ7XG4gIHJldHVybiBbXG4gICAgLy8gVG9wLWxlZnQgcG9ja2V0IGphd3NcbiAgICB7IHg6IGosIHk6IDAgfSxcbiAgICB7IHg6IDAsIHk6IGogfSxcbiAgICAvLyBUb3AtcmlnaHQgcG9ja2V0IGphd3NcbiAgICB7IHg6IDEgLSBqLCB5OiAwIH0sXG4gICAgeyB4OiAxLCB5OiBqIH0sXG4gICAgLy8gQm90dG9tLWxlZnQgcG9ja2V0IGphd3NcbiAgICB7IHg6IGosIHk6IDEgfSxcbiAgICB7IHg6IDAsIHk6IDEgLSBqIH0sXG4gICAgLy8gQm90dG9tLXJpZ2h0IHBvY2tldCBqYXdzXG4gICAgeyB4OiAxIC0gaiwgeTogMSB9LFxuICAgIHsgeDogMSwgeTogMSAtIGogfSxcbiAgXTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGNyZWF0ZVBpZWNlKFxuICBpZDogc3RyaW5nLFxuICBraW5kOiBQaWVjZUtpbmQsXG4gIHg6IG51bWJlcixcbiAgeTogbnVtYmVyLFxuICBjZmc6IFBoeXNpY3NDb25maWcgPSBERUZBVUxUX1BIWVNJQ1NfQ09ORklHXG4pOiBQaWVjZSB7XG4gIGNvbnN0IGlzU3RyaWtlciA9IGtpbmQgPT09ICdzdHJpa2VyJztcbiAgcmV0dXJuIHtcbiAgICBpZCxcbiAgICBraW5kLFxuICAgIHgsXG4gICAgeSxcbiAgICB2eDogMCxcbiAgICB2eTogMCxcbiAgICByYWRpdXM6IGlzU3RyaWtlciA/IGNmZy5zdHJpa2VyUmFkaXVzIDogY2ZnLmNvaW5SYWRpdXMsXG4gICAgbWFzczogaXNTdHJpa2VyID8gY2ZnLnN0cmlrZXJNYXNzIDogY2ZnLmNvaW5NYXNzLFxuICAgIGFuZ2xlOiAwLFxuICAgIGFuZ1ZlbDogMCxcbiAgICBhY3RpdmU6IHRydWUsXG4gICAgcG9ja2V0aW5nOiBudWxsLFxuICB9O1xufVxuXG4vKipcbiAqIENyZWF0ZXMgdGhlIHRyYWRpdGlvbmFsIDE5LXBpZWNlIENhcnJvbSBzdGFydGluZyBhcnJhbmdlbWVudDpcbiAqIDEgUXVlZW4gaW4gdGhlIGNlbnRlciwgNiBhbHRlcm5hdGluZyBjb2lucyBpbiBpbm5lciByaW5nLFxuICogMTIgY29pbnMgaW4gb3V0ZXIgaGV4YWdvbmFsIHJpbmcgd2l0aCBjbGFzc2ljIFktcGF0dGVybiBmb3IgV2hpdGUuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBjcmVhdGVTdGFuZGFyZFJhY2soY2ZnOiBQaHlzaWNzQ29uZmlnID0gREVGQVVMVF9QSFlTSUNTX0NPTkZJRyk6IFBpZWNlW10ge1xuICBjb25zdCBwaWVjZXM6IFBpZWNlW10gPSBbXTtcbiAgY29uc3QgY3ggPSAwLjU7XG4gIGNvbnN0IGN5ID0gMC41O1xuICBjb25zdCBzcGFjaW5nID0gY2ZnLmNvaW5SYWRpdXMgKiAyICsgMC4wMDE4O1xuXG4gIC8vIENlbnRlciBRdWVlblxuICBwaWVjZXMucHVzaChjcmVhdGVQaWVjZSgncXVlZW4nLCAncXVlZW4nLCBjeCwgY3ksIGNmZykpO1xuXG4gIGxldCB3aGl0ZUlkeCA9IDE7XG4gIGxldCBibGFja0lkeCA9IDE7XG5cbiAgLy8gSW5uZXIgcmluZzogNiBjb2lucyBhbHRlcm5hdGluZyB3aGl0ZSAmIGJsYWNrXG4gIC8vIFdoaXRlIGF0IGFuZ2xlcyAtOTAsIDMwLCAxNTAgZGVnIChwb2ludGluZyB0b3dhcmQgcGxheWVyIGJhc2VsaW5lcyAmIFkgYXJtcylcbiAgZm9yIChsZXQgaSA9IDA7IGkgPCA2OyBpKyspIHtcbiAgICBjb25zdCBkZWcgPSAtOTAgKyBpICogNjA7XG4gICAgY29uc3QgcmFkID0gKGRlZyAqIE1hdGguUEkpIC8gMTgwO1xuICAgIGNvbnN0IGtpbmQ6IFBpZWNlS2luZCA9IGkgJSAyID09PSAwID8gJ3doaXRlJyA6ICdibGFjayc7XG4gICAgY29uc3QgaWQgPSBraW5kID09PSAnd2hpdGUnID8gYHcke3doaXRlSWR4Kyt9YCA6IGBiJHtibGFja0lkeCsrfWA7XG4gICAgcGllY2VzLnB1c2goXG4gICAgICBjcmVhdGVQaWVjZShpZCwga2luZCwgY3ggKyBNYXRoLmNvcyhyYWQpICogc3BhY2luZywgY3kgKyBNYXRoLnNpbihyYWQpICogc3BhY2luZywgY2ZnKVxuICAgICk7XG4gIH1cblxuICAvLyBPdXRlciByaW5nOiAxMiBjb2lucyBmb3JtaW5nIHRoZSBoZXhhZ29uXG4gIC8vIFZlcnRpY2VzIGF0IC05MCwgLTMwLCAzMCwgOTAsIDE1MCwgMjEwIGRlZyAocmFkaXVzID0gMiAqIHNwYWNpbmcpXG4gIC8vIEVkZ2UgbWlkcG9pbnRzIGF0IC02MCwgMCwgNjAsIDEyMCwgMTgwLCAyNDAgZGVnIChyYWRpdXMgPSBzcXJ0KDMpICogc3BhY2luZylcbiAgZm9yIChsZXQgaSA9IDA7IGkgPCAxMjsgaSsrKSB7XG4gICAgY29uc3QgZGVnID0gLTkwICsgaSAqIDMwO1xuICAgIGNvbnN0IHJhZCA9IChkZWcgKiBNYXRoLlBJKSAvIDE4MDtcbiAgICBjb25zdCBpc0Nvcm5lciA9IGkgJSAyID09PSAwO1xuICAgIGNvbnN0IGRpc3QgPSBpc0Nvcm5lciA/IHNwYWNpbmcgKiAyIDogc3BhY2luZyAqIE1hdGguc3FydCgzKTtcbiAgICAvLyBDbGFzc2ljIFktcGF0dGVybjogY29ybmVycyBhdCBpPTAsIDQsIDggYXJlIHdoaXRlOyBpPTIsIDYsIDEwIGFyZSBibGFjaztcbiAgICAvLyBXYWl0OiB3ZSBuZWVkIDkgd2hpdGUgdG90YWwgKDMgaW4gaW5uZXIgKyA2IGluIG91dGVyKSBhbmQgOSBibGFjayB0b3RhbCAoMyBpbiBpbm5lciArIDYgaW4gb3V0ZXIpLlxuICAgIC8vIEFsdGVybmF0aW5nIGFyb3VuZCB0aGUgb3V0ZXIgcmluZyBnaXZlcyA2IHdoaXRlIGFuZCA2IGJsYWNrIVxuICAgIGNvbnN0IGtpbmQ6IFBpZWNlS2luZCA9IGkgJSAyID09PSAwID8gJ3doaXRlJyA6ICdibGFjayc7XG4gICAgY29uc3QgaWQgPSBraW5kID09PSAnd2hpdGUnID8gYHcke3doaXRlSWR4Kyt9YCA6IGBiJHtibGFja0lkeCsrfWA7XG4gICAgcGllY2VzLnB1c2goXG4gICAgICBjcmVhdGVQaWVjZShpZCwga2luZCwgY3ggKyBNYXRoLmNvcyhyYWQpICogZGlzdCwgY3kgKyBNYXRoLnNpbihyYWQpICogZGlzdCwgY2ZnKVxuICAgICk7XG4gIH1cblxuICAvLyBTdHJpa2VyIHN0YXJ0cyBvbiBQbGF5ZXIgMSBiYXNlbGluZVxuICBwaWVjZXMucHVzaChjcmVhdGVQaWVjZSgnc3RyaWtlcicsICdzdHJpa2VyJywgMC41LCBjZmcuYmFzZWxpbmVZMSwgY2ZnKSk7XG5cbiAgcmV0dXJuIHBpZWNlcztcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGlzU3RyaWtlclBsYWNlbWVudFZhbGlkKFxuICBwaWVjZXM6IFBpZWNlW10sXG4gIHg6IG51bWJlcixcbiAgeTogbnVtYmVyLFxuICBjZmc6IFBoeXNpY3NDb25maWcgPSBERUZBVUxUX1BIWVNJQ1NfQ09ORklHXG4pOiBib29sZWFuIHtcbiAgaWYgKHggPCBjZmcuYmFzZWxpbmVNaW5YIC0gMWUtNCB8fCB4ID4gY2ZnLmJhc2VsaW5lTWF4WCArIDFlLTQpIHJldHVybiBmYWxzZTtcbiAgZm9yIChjb25zdCBwIG9mIHBpZWNlcykge1xuICAgIGlmICghcC5hY3RpdmUgfHwgcC5raW5kID09PSAnc3RyaWtlcicpIGNvbnRpbnVlO1xuICAgIGNvbnN0IGR4ID0gcC54IC0geDtcbiAgICBjb25zdCBkeSA9IHAueSAtIHk7XG4gICAgY29uc3QgbWluRGlzdCA9IHAucmFkaXVzICsgY2ZnLnN0cmlrZXJSYWRpdXMgKyAwLjAwMjtcbiAgICBpZiAoZHggKiBkeCArIGR5ICogZHkgPCBtaW5EaXN0ICogbWluRGlzdCkge1xuICAgICAgcmV0dXJuIGZhbHNlO1xuICAgIH1cbiAgfVxuICByZXR1cm4gdHJ1ZTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGZpbmRMZWdhbFN0cmlrZXJYKFxuICBwaWVjZXM6IFBpZWNlW10sXG4gIGJhc2VsaW5lWTogbnVtYmVyLFxuICBwcmVmZXJyZWRYOiBudW1iZXIsXG4gIGNmZzogUGh5c2ljc0NvbmZpZyA9IERFRkFVTFRfUEhZU0lDU19DT05GSUdcbik6IG51bWJlciB7XG4gIGNvbnN0IGNsYW1wZWQgPSBNYXRoLm1heChjZmcuYmFzZWxpbmVNaW5YLCBNYXRoLm1pbihjZmcuYmFzZWxpbmVNYXhYLCBwcmVmZXJyZWRYKSk7XG4gIGlmIChpc1N0cmlrZXJQbGFjZW1lbnRWYWxpZChwaWVjZXMsIGNsYW1wZWQsIGJhc2VsaW5lWSwgY2ZnKSkgcmV0dXJuIGNsYW1wZWQ7XG5cbiAgY29uc3Qgc3RlcCA9IDAuMDA4O1xuICBmb3IgKGxldCBvZmZzZXQgPSBzdGVwOyBvZmZzZXQgPD0gMC42NTsgb2Zmc2V0ICs9IHN0ZXApIHtcbiAgICBjb25zdCByaWdodCA9IGNsYW1wZWQgKyBvZmZzZXQ7XG4gICAgaWYgKHJpZ2h0IDw9IGNmZy5iYXNlbGluZU1heFggJiYgaXNTdHJpa2VyUGxhY2VtZW50VmFsaWQocGllY2VzLCByaWdodCwgYmFzZWxpbmVZLCBjZmcpKSB7XG4gICAgICByZXR1cm4gcmlnaHQ7XG4gICAgfVxuICAgIGNvbnN0IGxlZnQgPSBjbGFtcGVkIC0gb2Zmc2V0O1xuICAgIGlmIChsZWZ0ID49IGNmZy5iYXNlbGluZU1pblggJiYgaXNTdHJpa2VyUGxhY2VtZW50VmFsaWQocGllY2VzLCBsZWZ0LCBiYXNlbGluZVksIGNmZykpIHtcbiAgICAgIHJldHVybiBsZWZ0O1xuICAgIH1cbiAgfVxuICByZXR1cm4gY2xhbXBlZDtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGZpbmRPcGVuUmV0dXJuU3BvdChcbiAgcGllY2VzOiBQaWVjZVtdLFxuICByYWRpdXM6IG51bWJlcixcbiAgY2ZnOiBQaHlzaWNzQ29uZmlnID0gREVGQVVMVF9QSFlTSUNTX0NPTkZJR1xuKTogVmVjMiB7XG4gIGNvbnN0IGN4ID0gMC41O1xuICBjb25zdCBjeSA9IDAuNTtcbiAgY29uc3QgaXNDbGVhciA9ICh4OiBudW1iZXIsIHk6IG51bWJlcik6IGJvb2xlYW4gPT4ge1xuICAgIGlmICh4IDwgMC4xNSB8fCB4ID4gMC44NSB8fCB5IDwgMC4xNSB8fCB5ID4gMC44NSkgcmV0dXJuIGZhbHNlO1xuICAgIGZvciAoY29uc3QgcCBvZiBwaWVjZXMpIHtcbiAgICAgIGlmICghcC5hY3RpdmUpIGNvbnRpbnVlO1xuICAgICAgY29uc3QgZHggPSBwLnggLSB4O1xuICAgICAgY29uc3QgZHkgPSBwLnkgLSB5O1xuICAgICAgY29uc3QgbWluRGlzdCA9IHAucmFkaXVzICsgcmFkaXVzICsgMC4wMDM7XG4gICAgICBpZiAoZHggKiBkeCArIGR5ICogZHkgPCBtaW5EaXN0ICogbWluRGlzdCkgcmV0dXJuIGZhbHNlO1xuICAgIH1cbiAgICByZXR1cm4gdHJ1ZTtcbiAgfTtcblxuICBpZiAoaXNDbGVhcihjeCwgY3kpKSByZXR1cm4geyB4OiBjeCwgeTogY3kgfTtcblxuICBmb3IgKGxldCByID0gMC4wMTU7IHIgPCAwLjMyOyByICs9IDAuMDEyKSB7XG4gICAgY29uc3Qgc3RlcHMgPSBNYXRoLm1heCgxMiwgTWF0aC5mbG9vcigoMiAqIE1hdGguUEkgKiByKSAvIDAuMDE1KSk7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBzdGVwczsgaSsrKSB7XG4gICAgICBjb25zdCBhID0gKGkgLyBzdGVwcykgKiBNYXRoLlBJICogMjtcbiAgICAgIGNvbnN0IHggPSBjeCArIE1hdGguY29zKGEpICogcjtcbiAgICAgIGNvbnN0IHkgPSBjeSArIE1hdGguc2luKGEpICogcjtcbiAgICAgIGlmIChpc0NsZWFyKHgsIHkpKSByZXR1cm4geyB4LCB5IH07XG4gICAgfVxuICB9XG4gIHJldHVybiB7IHg6IGN4LCB5OiBjeSB9O1xufVxuXG5leHBvcnQgZnVuY3Rpb24gYXJlUGllY2VzTW92aW5nKHBpZWNlczogUGllY2VbXSwgY2ZnOiBQaHlzaWNzQ29uZmlnID0gREVGQVVMVF9QSFlTSUNTX0NPTkZJRyk6IGJvb2xlYW4ge1xuICBjb25zdCB0aHJlc2hvbGRTcSA9IGNmZy5zdG9wU3BlZWQgKiBjZmcuc3RvcFNwZWVkO1xuICBmb3IgKGNvbnN0IHAgb2YgcGllY2VzKSB7XG4gICAgaWYgKHAucG9ja2V0aW5nICYmIHAucG9ja2V0aW5nLnByb2dyZXNzIDwgMSkgcmV0dXJuIHRydWU7XG4gICAgaWYgKCFwLmFjdGl2ZSkgY29udGludWU7XG4gICAgaWYgKHAudnggKiBwLnZ4ICsgcC52eSAqIHAudnkgPiB0aHJlc2hvbGRTcSkgcmV0dXJuIHRydWU7XG4gIH1cbiAgcmV0dXJuIGZhbHNlO1xufVxuXG5leHBvcnQgY2xhc3MgQ2Fycm9tUGh5c2ljc1dvcmxkIHtcbiAgcHVibGljIGNmZzogUGh5c2ljc0NvbmZpZztcbiAgcHVibGljIHBpZWNlczogUGllY2VbXSA9IFtdO1xuICBwcml2YXRlIHBvY2tldHM6IFZlYzJbXTtcbiAgcHJpdmF0ZSBqYXdzOiBWZWMyW107XG5cbiAgY29uc3RydWN0b3IoY2ZnOiBQaHlzaWNzQ29uZmlnID0gREVGQVVMVF9QSFlTSUNTX0NPTkZJRykge1xuICAgIHRoaXMuY2ZnID0geyAuLi5jZmcgfTtcbiAgICB0aGlzLnBvY2tldHMgPSBnZXRQb2NrZXRzKHRoaXMuY2ZnKTtcbiAgICB0aGlzLmphd3MgPSBnZXRQb2NrZXRKYXdzKHRoaXMuY2ZnKTtcbiAgfVxuXG4gIHB1YmxpYyByZXNldFJhY2soKTogdm9pZCB7XG4gICAgdGhpcy5waWVjZXMgPSBjcmVhdGVTdGFuZGFyZFJhY2sodGhpcy5jZmcpO1xuICB9XG5cbiAgcHVibGljIGdldFN0cmlrZXIoKTogUGllY2UgfCB1bmRlZmluZWQge1xuICAgIHJldHVybiB0aGlzLnBpZWNlcy5maW5kKChwKSA9PiBwLmtpbmQgPT09ICdzdHJpa2VyJyk7XG4gIH1cblxuICAvKipcbiAgICogQWR2YW5jZXMgcGh5c2ljcyBieSBvbmUgZml4ZWQgdGltZXN0ZXAgKDEvMTIwcykgc3ViZGl2aWRlZCBpbnRvIHN1YnN0ZXBzXG4gICAqIHNvIGZhc3QgcGllY2VzIG5ldmVyIHR1bm5lbCB0aHJvdWdoIG90aGVyIGNvaW5zIG9yIGN1c2hpb25zLlxuICAgKi9cbiAgcHVibGljIHN0ZXBGaXhlZCgpOiBQaHlzaWNzRXZlbnRbXSB7XG4gICAgY29uc3QgZXZlbnRzOiBQaHlzaWNzRXZlbnRbXSA9IFtdO1xuICAgIGNvbnN0IGR0ID0gdGhpcy5jZmcuZml4ZWREdDtcbiAgICBjb25zdCBzdWJEdCA9IGR0IC8gdGhpcy5jZmcuc3Vic3RlcHM7XG5cbiAgICAvLyBVcGRhdGUgb25nb2luZyBwb2NrZXQgZHJvcCBhbmltYXRpb25zXG4gICAgZm9yIChjb25zdCBwIG9mIHRoaXMucGllY2VzKSB7XG4gICAgICBpZiAocC5wb2NrZXRpbmcpIHtcbiAgICAgICAgcC5wb2NrZXRpbmcucHJvZ3Jlc3MgPSBNYXRoLm1pbigxLCBwLnBvY2tldGluZy5wcm9ncmVzcyArIGR0ICogNC41KTtcbiAgICAgICAgY29uc3QgdCA9IHAucG9ja2V0aW5nLnByb2dyZXNzO1xuICAgICAgICAvLyBFYXNlLWluIHRvd2FyZCBwb2NrZXQgY2VudGVyXG4gICAgICAgIGNvbnN0IGVhc2UgPSAxIC0gTWF0aC5wb3coMSAtIHQsIDIpO1xuICAgICAgICBwLnggPSBwLnBvY2tldGluZy5zdGFydFggKyAocC5wb2NrZXRpbmcucG9ja2V0WCAtIHAucG9ja2V0aW5nLnN0YXJ0WCkgKiBlYXNlO1xuICAgICAgICBwLnkgPSBwLnBvY2tldGluZy5zdGFydFkgKyAocC5wb2NrZXRpbmcucG9ja2V0WSAtIHAucG9ja2V0aW5nLnN0YXJ0WSkgKiBlYXNlO1xuICAgICAgICBpZiAodCA+PSAxKSB7XG4gICAgICAgICAgcC5wb2NrZXRpbmcgPSBudWxsO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuXG4gICAgZm9yIChsZXQgcyA9IDA7IHMgPCB0aGlzLmNmZy5zdWJzdGVwczsgcysrKSB7XG4gICAgICB0aGlzLnN1YnN0ZXAoc3ViRHQsIGV2ZW50cyk7XG4gICAgfVxuXG4gICAgcmV0dXJuIGV2ZW50cztcbiAgfVxuXG4gIHByaXZhdGUgc3Vic3RlcChkdDogbnVtYmVyLCBldmVudHM6IFBoeXNpY3NFdmVudFtdKTogdm9pZCB7XG4gICAgY29uc3QgYWN0aXZlID0gdGhpcy5waWVjZXMuZmlsdGVyKChwKSA9PiBwLmFjdGl2ZSk7XG4gICAgY29uc3QgbiA9IGFjdGl2ZS5sZW5ndGg7XG5cbiAgICAvLyAxLiBJbnRlZ3JhdGUgcG9zaXRpb25zICYgYXBwbHkgcmVhbGlzdGljIENvdWxvbWIgKyB2aXNjb3VzIGZyaWN0aW9uXG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBuOyBpKyspIHtcbiAgICAgIGNvbnN0IHAgPSBhY3RpdmVbaV07XG4gICAgICBwLnggKz0gcC52eCAqIGR0O1xuICAgICAgcC55ICs9IHAudnkgKiBkdDtcbiAgICAgIHAuYW5nbGUgKz0gcC5hbmdWZWwgKiBkdDtcblxuICAgICAgY29uc3Qgc3BlZWRTcSA9IHAudnggKiBwLnZ4ICsgcC52eSAqIHAudnk7XG4gICAgICBpZiAoc3BlZWRTcSA+IDApIHtcbiAgICAgICAgY29uc3Qgc3BlZWQgPSBNYXRoLnNxcnQoc3BlZWRTcSk7XG4gICAgICAgIC8vIFNtb290aCBraW5ldGljIGRyeSBmcmljdGlvbiArIHNsaWdodCB2aXNjb3VzIGRhbXBpbmdcbiAgICAgICAgY29uc3QgbmV3U3BlZWQgPSBNYXRoLm1heCgwLCBzcGVlZCAtIHRoaXMuY2ZnLmtpbmV0aWNGcmljdGlvbiAqIGR0KSAqICgxIC0gdGhpcy5jZmcubGluZWFyRGFtcGluZyAqIGR0KTtcbiAgICAgICAgaWYgKG5ld1NwZWVkIDw9IHRoaXMuY2ZnLnN0b3BTcGVlZCAqIDAuNDUpIHtcbiAgICAgICAgICBwLnZ4ID0gMDtcbiAgICAgICAgICBwLnZ5ID0gMDtcbiAgICAgICAgICBwLmFuZ1ZlbCAqPSAwLjg1O1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIGNvbnN0IHNjYWxlID0gbmV3U3BlZWQgLyBzcGVlZDtcbiAgICAgICAgICBwLnZ4ICo9IHNjYWxlO1xuICAgICAgICAgIHAudnkgKj0gc2NhbGU7XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgaWYgKE1hdGguYWJzKHAuYW5nVmVsKSA+IDAuMDEpIHtcbiAgICAgICAgcC5hbmdWZWwgKj0gTWF0aC5tYXgoMCwgMSAtIDIuNiAqIGR0KTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHAuYW5nVmVsID0gMDtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyAyLiBQb2NrZXQgY2FwdHVyZSBjaGVjayBCRUZPUkUgY3VzaGlvbiBib3VuY2Ugc28gYmFsbHMgY2xlYW5seSBhaW1lZCBhdCBjb3JuZXJzIGRyb3AgaW5cbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IG47IGkrKykge1xuICAgICAgY29uc3QgcCA9IGFjdGl2ZVtpXTtcbiAgICAgIGlmICghcC5hY3RpdmUpIGNvbnRpbnVlO1xuICAgICAgY29uc3QgY2FwdHVyZVIgPVxuICAgICAgICBwLmtpbmQgPT09ICdzdHJpa2VyJyA/IHRoaXMuY2ZnLnBvY2tldENhcHR1cmVTdHJpa2VyIDogdGhpcy5jZmcucG9ja2V0Q2FwdHVyZUNvaW47XG4gICAgICBjb25zdCBjYXB0dXJlUlNxID0gY2FwdHVyZVIgKiBjYXB0dXJlUjtcblxuICAgICAgZm9yIChsZXQgayA9IDA7IGsgPCB0aGlzLnBvY2tldHMubGVuZ3RoOyBrKyspIHtcbiAgICAgICAgY29uc3QgcGsgPSB0aGlzLnBvY2tldHNba107XG4gICAgICAgIGNvbnN0IGR4ID0gcC54IC0gcGsueDtcbiAgICAgICAgY29uc3QgZHkgPSBwLnkgLSBway55O1xuICAgICAgICBjb25zdCBkaXN0U3EgPSBkeCAqIGR4ICsgZHkgKiBkeTtcbiAgICAgICAgaWYgKGRpc3RTcSA8IGNhcHR1cmVSU3EpIHtcbiAgICAgICAgICBjb25zdCBzcGVlZCA9IE1hdGguaHlwb3QocC52eCwgcC52eSk7XG4gICAgICAgICAgcC5hY3RpdmUgPSBmYWxzZTtcbiAgICAgICAgICBwLnZ4ID0gMDtcbiAgICAgICAgICBwLnZ5ID0gMDtcbiAgICAgICAgICBwLmFuZ1ZlbCA9IDA7XG4gICAgICAgICAgcC5wb2NrZXRpbmcgPSB7XG4gICAgICAgICAgICBwb2NrZXRYOiBway54LFxuICAgICAgICAgICAgcG9ja2V0WTogcGsueSxcbiAgICAgICAgICAgIHN0YXJ0WDogcC54LFxuICAgICAgICAgICAgc3RhcnRZOiBwLnksXG4gICAgICAgICAgICBwcm9ncmVzczogMCxcbiAgICAgICAgICB9O1xuICAgICAgICAgIGV2ZW50cy5wdXNoKHtcbiAgICAgICAgICAgIHR5cGU6ICdwb2NrZXQnLFxuICAgICAgICAgICAgeDogcGsueCxcbiAgICAgICAgICAgIHk6IHBrLnksXG4gICAgICAgICAgICBzcGVlZCxcbiAgICAgICAgICAgIGtpbmRBOiBwLmtpbmQsXG4gICAgICAgICAgfSk7XG4gICAgICAgICAgYnJlYWs7XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyAzLiBQb2NrZXQgamF3L2xpcCBzdGF0aWMgY2lyY2xlIGNvbGxpc2lvbnMgKGNyZWF0ZXMgcmVhbGlzdGljIHBvY2tldC1lZGdlIHJlYm91bmRzKVxuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgbjsgaSsrKSB7XG4gICAgICBjb25zdCBwID0gYWN0aXZlW2ldO1xuICAgICAgaWYgKCFwLmFjdGl2ZSkgY29udGludWU7XG4gICAgICBmb3IgKGxldCBqID0gMDsgaiA8IHRoaXMuamF3cy5sZW5ndGg7IGorKykge1xuICAgICAgICBjb25zdCBqYXcgPSB0aGlzLmphd3Nbal07XG4gICAgICAgIGNvbnN0IGR4ID0gcC54IC0gamF3Lng7XG4gICAgICAgIGNvbnN0IGR5ID0gcC55IC0gamF3Lnk7XG4gICAgICAgIGNvbnN0IG1pbkRpc3QgPSBwLnJhZGl1cyArIHRoaXMuY2ZnLmphd1JhZGl1cztcbiAgICAgICAgY29uc3QgZGlzdFNxID0gZHggKiBkeCArIGR5ICogZHk7XG4gICAgICAgIGlmIChkaXN0U3EgPCBtaW5EaXN0ICogbWluRGlzdCAmJiBkaXN0U3EgPiAxZS0xMikge1xuICAgICAgICAgIGNvbnN0IGRpc3QgPSBNYXRoLnNxcnQoZGlzdFNxKTtcbiAgICAgICAgICBjb25zdCBueCA9IGR4IC8gZGlzdDtcbiAgICAgICAgICBjb25zdCBueSA9IGR5IC8gZGlzdDtcbiAgICAgICAgICBjb25zdCBvdmVybGFwID0gbWluRGlzdCAtIGRpc3Q7XG4gICAgICAgICAgcC54ICs9IG54ICogb3ZlcmxhcDtcbiAgICAgICAgICBwLnkgKz0gbnkgKiBvdmVybGFwO1xuXG4gICAgICAgICAgY29uc3Qgdm4gPSBwLnZ4ICogbnggKyBwLnZ5ICogbnk7XG4gICAgICAgICAgaWYgKHZuIDwgMCkge1xuICAgICAgICAgICAgY29uc3QgZSA9IHRoaXMuY2ZnLnJlc3RpdHV0aW9uQ3VzaGlvbiAqIDAuOTI7XG4gICAgICAgICAgICBwLnZ4IC09ICgxICsgZSkgKiB2biAqIG54O1xuICAgICAgICAgICAgcC52eSAtPSAoMSArIGUpICogdm4gKiBueTtcbiAgICAgICAgICAgIGlmICgtdm4gPiAwLjA4KSB7XG4gICAgICAgICAgICAgIGV2ZW50cy5wdXNoKHtcbiAgICAgICAgICAgICAgICB0eXBlOiAnY3VzaGlvbicsXG4gICAgICAgICAgICAgICAgeDogamF3LnggKyBueCAqIHRoaXMuY2ZnLmphd1JhZGl1cyxcbiAgICAgICAgICAgICAgICB5OiBqYXcueSArIG55ICogdGhpcy5jZmcuamF3UmFkaXVzLFxuICAgICAgICAgICAgICAgIHNwZWVkOiAtdm4sXG4gICAgICAgICAgICAgICAga2luZEE6IHAua2luZCxcbiAgICAgICAgICAgICAgfSk7XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gNC4gQ3VzaGlvbiAoYm9hcmQgYm91bmRhcnkpIGNvbGxpc2lvbnNcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IG47IGkrKykge1xuICAgICAgY29uc3QgcCA9IGFjdGl2ZVtpXTtcbiAgICAgIGlmICghcC5hY3RpdmUpIGNvbnRpbnVlO1xuICAgICAgY29uc3QgciA9IHAucmFkaXVzO1xuICAgICAgY29uc3QgZSA9IHRoaXMuY2ZnLnJlc3RpdHV0aW9uQ3VzaGlvbjtcblxuICAgICAgaWYgKHAueCAtIHIgPCAwKSB7XG4gICAgICAgIHAueCA9IHI7XG4gICAgICAgIGlmIChwLnZ4IDwgMCkge1xuICAgICAgICAgIGNvbnN0IGltcGFjdCA9IC1wLnZ4O1xuICAgICAgICAgIHAudnggPSBpbXBhY3QgKiBlO1xuICAgICAgICAgIHAudnkgKj0gMC45ODU7XG4gICAgICAgICAgcC5hbmdWZWwgKz0gcC52eSAqIDMuNTtcbiAgICAgICAgICBpZiAoaW1wYWN0ID4gMC4wNikge1xuICAgICAgICAgICAgZXZlbnRzLnB1c2goeyB0eXBlOiAnY3VzaGlvbicsIHg6IDAsIHk6IHAueSwgc3BlZWQ6IGltcGFjdCwga2luZEE6IHAua2luZCB9KTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH0gZWxzZSBpZiAocC54ICsgciA+IDEpIHtcbiAgICAgICAgcC54ID0gMSAtIHI7XG4gICAgICAgIGlmIChwLnZ4ID4gMCkge1xuICAgICAgICAgIGNvbnN0IGltcGFjdCA9IHAudng7XG4gICAgICAgICAgcC52eCA9IC1pbXBhY3QgKiBlO1xuICAgICAgICAgIHAudnkgKj0gMC45ODU7XG4gICAgICAgICAgcC5hbmdWZWwgLT0gcC52eSAqIDMuNTtcbiAgICAgICAgICBpZiAoaW1wYWN0ID4gMC4wNikge1xuICAgICAgICAgICAgZXZlbnRzLnB1c2goeyB0eXBlOiAnY3VzaGlvbicsIHg6IDEsIHk6IHAueSwgc3BlZWQ6IGltcGFjdCwga2luZEE6IHAua2luZCB9KTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH1cblxuICAgICAgaWYgKHAueSAtIHIgPCAwKSB7XG4gICAgICAgIHAueSA9IHI7XG4gICAgICAgIGlmIChwLnZ5IDwgMCkge1xuICAgICAgICAgIGNvbnN0IGltcGFjdCA9IC1wLnZ5O1xuICAgICAgICAgIHAudnkgPSBpbXBhY3QgKiBlO1xuICAgICAgICAgIHAudnggKj0gMC45ODU7XG4gICAgICAgICAgcC5hbmdWZWwgLT0gcC52eCAqIDMuNTtcbiAgICAgICAgICBpZiAoaW1wYWN0ID4gMC4wNikge1xuICAgICAgICAgICAgZXZlbnRzLnB1c2goeyB0eXBlOiAnY3VzaGlvbicsIHg6IHAueCwgeTogMCwgc3BlZWQ6IGltcGFjdCwga2luZEE6IHAua2luZCB9KTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH0gZWxzZSBpZiAocC55ICsgciA+IDEpIHtcbiAgICAgICAgcC55ID0gMSAtIHI7XG4gICAgICAgIGlmIChwLnZ5ID4gMCkge1xuICAgICAgICAgIGNvbnN0IGltcGFjdCA9IHAudnk7XG4gICAgICAgICAgcC52eSA9IC1pbXBhY3QgKiBlO1xuICAgICAgICAgIHAudnggKj0gMC45ODU7XG4gICAgICAgICAgcC5hbmdWZWwgKz0gcC52eCAqIDMuNTtcbiAgICAgICAgICBpZiAoaW1wYWN0ID4gMC4wNikge1xuICAgICAgICAgICAgZXZlbnRzLnB1c2goeyB0eXBlOiAnY3VzaGlvbicsIHg6IHAueCwgeTogMSwgc3BlZWQ6IGltcGFjdCwga2luZEE6IHAua2luZCB9KTtcbiAgICAgICAgICB9XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyA1LiBQYWlyd2lzZSByaWdpZC1ib2R5IGNpcmNsZS1jaXJjbGUgY29sbGlzaW9ucyAoMiBpdGVyYXRpb25zIGZvciB0aWdodCBzdGFja3MpXG4gICAgZm9yIChsZXQgaXRlciA9IDA7IGl0ZXIgPCAyOyBpdGVyKyspIHtcbiAgICAgIGZvciAobGV0IGkgPSAwOyBpIDwgbjsgaSsrKSB7XG4gICAgICAgIGNvbnN0IGEgPSBhY3RpdmVbaV07XG4gICAgICAgIGlmICghYS5hY3RpdmUpIGNvbnRpbnVlO1xuICAgICAgICBmb3IgKGxldCBqID0gaSArIDE7IGogPCBuOyBqKyspIHtcbiAgICAgICAgICBjb25zdCBiID0gYWN0aXZlW2pdO1xuICAgICAgICAgIGlmICghYi5hY3RpdmUpIGNvbnRpbnVlO1xuXG4gICAgICAgICAgY29uc3QgZHggPSBiLnggLSBhLng7XG4gICAgICAgICAgY29uc3QgZHkgPSBiLnkgLSBhLnk7XG4gICAgICAgICAgY29uc3QgbWluRGlzdCA9IGEucmFkaXVzICsgYi5yYWRpdXM7XG4gICAgICAgICAgY29uc3QgZGlzdFNxID0gZHggKiBkeCArIGR5ICogZHk7XG5cbiAgICAgICAgICBpZiAoZGlzdFNxIDwgbWluRGlzdCAqIG1pbkRpc3QpIHtcbiAgICAgICAgICAgIGNvbnN0IGRpc3QgPSBNYXRoLnNxcnQoZGlzdFNxKTtcbiAgICAgICAgICAgIGNvbnN0IG54ID0gZGlzdCA+IDFlLTggPyBkeCAvIGRpc3QgOiAxO1xuICAgICAgICAgICAgY29uc3QgbnkgPSBkaXN0ID4gMWUtOCA/IGR5IC8gZGlzdCA6IDA7XG5cbiAgICAgICAgICAgIGNvbnN0IGludk1hc3NBID0gMSAvIGEubWFzcztcbiAgICAgICAgICAgIGNvbnN0IGludk1hc3NCID0gMSAvIGIubWFzcztcbiAgICAgICAgICAgIGNvbnN0IGludk1hc3NTdW0gPSBpbnZNYXNzQSArIGludk1hc3NCO1xuXG4gICAgICAgICAgICAvLyBQb3NpdGlvbmFsIGNvcnJlY3Rpb24gdG8gcHJldmVudCBvdmVybGFwL3NpbmtpbmdcbiAgICAgICAgICAgIGNvbnN0IG92ZXJsYXAgPSBtaW5EaXN0IC0gZGlzdDtcbiAgICAgICAgICAgIGlmIChvdmVybGFwID4gMC4wMDAxKSB7XG4gICAgICAgICAgICAgIGNvbnN0IGNvcnJlY3Rpb24gPSAob3ZlcmxhcCAqIDAuODgpIC8gaW52TWFzc1N1bTtcbiAgICAgICAgICAgICAgYS54IC09IG54ICogY29ycmVjdGlvbiAqIGludk1hc3NBO1xuICAgICAgICAgICAgICBhLnkgLT0gbnkgKiBjb3JyZWN0aW9uICogaW52TWFzc0E7XG4gICAgICAgICAgICAgIGIueCArPSBueCAqIGNvcnJlY3Rpb24gKiBpbnZNYXNzQjtcbiAgICAgICAgICAgICAgYi55ICs9IG55ICogY29ycmVjdGlvbiAqIGludk1hc3NCO1xuICAgICAgICAgICAgfVxuXG4gICAgICAgICAgICAvLyBSZWxhdGl2ZSB2ZWxvY2l0eSBhbG9uZyBub3JtYWxcbiAgICAgICAgICAgIGNvbnN0IHJ2eCA9IGIudnggLSBhLnZ4O1xuICAgICAgICAgICAgY29uc3QgcnZ5ID0gYi52eSAtIGEudnk7XG4gICAgICAgICAgICBjb25zdCB2biA9IHJ2eCAqIG54ICsgcnZ5ICogbnk7XG5cbiAgICAgICAgICAgIGlmICh2biA8IDApIHtcbiAgICAgICAgICAgICAgY29uc3QgaXNTdHJpa2VySGl0ID0gYS5raW5kID09PSAnc3RyaWtlcicgfHwgYi5raW5kID09PSAnc3RyaWtlcic7XG4gICAgICAgICAgICAgIGNvbnN0IGUgPSBpc1N0cmlrZXJIaXQgPyB0aGlzLmNmZy5yZXN0aXR1dGlvblN0cmlrZXIgOiB0aGlzLmNmZy5yZXN0aXR1dGlvbkNvaW47XG4gICAgICAgICAgICAgIGNvbnN0IGpJbXB1bHNlID0gKC0oMSArIGUpICogdm4pIC8gaW52TWFzc1N1bTtcblxuICAgICAgICAgICAgICBhLnZ4IC09IGpJbXB1bHNlICogbnggKiBpbnZNYXNzQTtcbiAgICAgICAgICAgICAgYS52eSAtPSBqSW1wdWxzZSAqIG55ICogaW52TWFzc0E7XG4gICAgICAgICAgICAgIGIudnggKz0gakltcHVsc2UgKiBueCAqIGludk1hc3NCO1xuICAgICAgICAgICAgICBiLnZ5ICs9IGpJbXB1bHNlICogbnkgKiBpbnZNYXNzQjtcblxuICAgICAgICAgICAgICAvLyBTdWJ0bGUgdGFuZ2VudGlhbCBmcmljdGlvbiAmIGFuZ3VsYXIgc3BpbiB0cmFuc2ZlciBvbiBnbGFuY2luZyBoaXRzXG4gICAgICAgICAgICAgIGNvbnN0IHR4ID0gLW55O1xuICAgICAgICAgICAgICBjb25zdCB0eSA9IG54O1xuICAgICAgICAgICAgICBjb25zdCB2dCA9IHJ2eCAqIHR4ICsgcnZ5ICogdHk7XG4gICAgICAgICAgICAgIGNvbnN0IG11VGFuZ2VudCA9IDAuMDY7XG4gICAgICAgICAgICAgIGNvbnN0IGp0ID0gTWF0aC5tYXgoLW11VGFuZ2VudCAqIGpJbXB1bHNlLCBNYXRoLm1pbihtdVRhbmdlbnQgKiBqSW1wdWxzZSwgLXZ0IC8gaW52TWFzc1N1bSkpO1xuICAgICAgICAgICAgICBhLnZ4IC09IGp0ICogdHggKiBpbnZNYXNzQTtcbiAgICAgICAgICAgICAgYS52eSAtPSBqdCAqIHR5ICogaW52TWFzc0E7XG4gICAgICAgICAgICAgIGIudnggKz0ganQgKiB0eCAqIGludk1hc3NCO1xuICAgICAgICAgICAgICBiLnZ5ICs9IGp0ICogdHkgKiBpbnZNYXNzQjtcbiAgICAgICAgICAgICAgYS5hbmdWZWwgLT0gKGp0IC8gKGEubWFzcyAqIGEucmFkaXVzKSkgKiAwLjM1O1xuICAgICAgICAgICAgICBiLmFuZ1ZlbCArPSAoanQgLyAoYi5tYXNzICogYi5yYWRpdXMpKSAqIDAuMzU7XG5cbiAgICAgICAgICAgICAgY29uc3QgaW1wYWN0U3BlZWQgPSAtdm47XG4gICAgICAgICAgICAgIGlmIChpdGVyID09PSAwICYmIGltcGFjdFNwZWVkID4gMC4wNSkge1xuICAgICAgICAgICAgICAgIGV2ZW50cy5wdXNoKHtcbiAgICAgICAgICAgICAgICAgIHR5cGU6IGlzU3RyaWtlckhpdCA/ICdzdHJpa2VyLWNvaW4nIDogJ2NvaW4tY29pbicsXG4gICAgICAgICAgICAgICAgICB4OiBhLnggKyBueCAqIGEucmFkaXVzLFxuICAgICAgICAgICAgICAgICAgeTogYS55ICsgbnkgKiBhLnJhZGl1cyxcbiAgICAgICAgICAgICAgICAgIHNwZWVkOiBpbXBhY3RTcGVlZCxcbiAgICAgICAgICAgICAgICAgIGtpbmRBOiBhLmtpbmQsXG4gICAgICAgICAgICAgICAgICBraW5kQjogYi5raW5kLFxuICAgICAgICAgICAgICAgIH0pO1xuICAgICAgICAgICAgICB9XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgLyoqXG4gICAqIENvbXB1dGVzIGEgcHVyZWx5IHZpc3VhbCByYXljYXN0IGFpbSBndWlkZSAoZmlyc3QgY29udGFjdCB3aXRoIGNvaW4gb3IgY3VzaGlvbikuXG4gICAqIE5ldmVyIGFsdGVycyBvciBkaWN0YXRlcyBhY3R1YWwgcGh5c2ljcyBzaW11bGF0aW9uLlxuICAgKi9cbiAgcHVibGljIGNvbXB1dGVBaW1HdWlkZShcbiAgICBzdGFydFg6IG51bWJlcixcbiAgICBzdGFydFk6IG51bWJlcixcbiAgICBhbmdsZTogbnVtYmVyLFxuICAgIG1heExlbmd0aDogbnVtYmVyID0gMC41OFxuICApOiB7XG4gICAgZW5kWDogbnVtYmVyO1xuICAgIGVuZFk6IG51bWJlcjtcbiAgICBoaXRUeXBlOiAnbm9uZScgfCAnY29pbicgfCAnY3VzaGlvbic7XG4gICAgaGl0Q29pbkRpclg/OiBudW1iZXI7XG4gICAgaGl0Q29pbkRpclk/OiBudW1iZXI7XG4gICAgaGl0Q29pblg/OiBudW1iZXI7XG4gICAgaGl0Q29pblk/OiBudW1iZXI7XG4gIH0ge1xuICAgIGNvbnN0IGR4ID0gTWF0aC5jb3MoYW5nbGUpO1xuICAgIGNvbnN0IGR5ID0gTWF0aC5zaW4oYW5nbGUpO1xuICAgIGNvbnN0IHNyID0gdGhpcy5jZmcuc3RyaWtlclJhZGl1cztcblxuICAgIGxldCBiZXN0VCA9IG1heExlbmd0aDtcbiAgICBsZXQgaGl0VHlwZTogJ25vbmUnIHwgJ2NvaW4nIHwgJ2N1c2hpb24nID0gJ25vbmUnO1xuICAgIGxldCBoaXRDb2luOiBQaWVjZSB8IG51bGwgPSBudWxsO1xuXG4gICAgLy8gQ2hlY2sgY3VzaGlvbnNcbiAgICBpZiAoZHggPCAtMWUtNikge1xuICAgICAgY29uc3QgdCA9IChzciAtIHN0YXJ0WCkgLyBkeDtcbiAgICAgIGlmICh0ID4gMCAmJiB0IDwgYmVzdFQpIHtcbiAgICAgICAgYmVzdFQgPSB0O1xuICAgICAgICBoaXRUeXBlID0gJ2N1c2hpb24nO1xuICAgICAgfVxuICAgIH0gZWxzZSBpZiAoZHggPiAxZS02KSB7XG4gICAgICBjb25zdCB0ID0gKDEgLSBzciAtIHN0YXJ0WCkgLyBkeDtcbiAgICAgIGlmICh0ID4gMCAmJiB0IDwgYmVzdFQpIHtcbiAgICAgICAgYmVzdFQgPSB0O1xuICAgICAgICBoaXRUeXBlID0gJ2N1c2hpb24nO1xuICAgICAgfVxuICAgIH1cblxuICAgIGlmIChkeSA8IC0xZS02KSB7XG4gICAgICBjb25zdCB0ID0gKHNyIC0gc3RhcnRZKSAvIGR5O1xuICAgICAgaWYgKHQgPiAwICYmIHQgPCBiZXN0VCkge1xuICAgICAgICBiZXN0VCA9IHQ7XG4gICAgICAgIGhpdFR5cGUgPSAnY3VzaGlvbic7XG4gICAgICB9XG4gICAgfSBlbHNlIGlmIChkeSA+IDFlLTYpIHtcbiAgICAgIGNvbnN0IHQgPSAoMSAtIHNyIC0gc3RhcnRZKSAvIGR5O1xuICAgICAgaWYgKHQgPiAwICYmIHQgPCBiZXN0VCkge1xuICAgICAgICBiZXN0VCA9IHQ7XG4gICAgICAgIGhpdFR5cGUgPSAnY3VzaGlvbic7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gQ2hlY2sgc3dlcHQgY2lyY2xlIGludGVyc2VjdGlvbiB3aXRoIGFsbCBhY3RpdmUgY29pbnNcbiAgICBmb3IgKGNvbnN0IHAgb2YgdGhpcy5waWVjZXMpIHtcbiAgICAgIGlmICghcC5hY3RpdmUgfHwgcC5raW5kID09PSAnc3RyaWtlcicpIGNvbnRpbnVlO1xuICAgICAgY29uc3Qgb2NYID0gc3RhcnRYIC0gcC54O1xuICAgICAgY29uc3Qgb2NZID0gc3RhcnRZIC0gcC55O1xuICAgICAgY29uc3Qgc3VtUiA9IHNyICsgcC5yYWRpdXM7XG4gICAgICBjb25zdCBiID0gb2NYICogZHggKyBvY1kgKiBkeTtcbiAgICAgIGNvbnN0IGMgPSBvY1ggKiBvY1ggKyBvY1kgKiBvY1kgLSBzdW1SICogc3VtUjtcbiAgICAgIGNvbnN0IGRpc2MgPSBiICogYiAtIGM7XG4gICAgICBpZiAoZGlzYyA+PSAwKSB7XG4gICAgICAgIGNvbnN0IHQgPSAtYiAtIE1hdGguc3FydChkaXNjKTtcbiAgICAgICAgaWYgKHQgPiAwLjAwMSAmJiB0IDwgYmVzdFQpIHtcbiAgICAgICAgICBiZXN0VCA9IHQ7XG4gICAgICAgICAgaGl0VHlwZSA9ICdjb2luJztcbiAgICAgICAgICBoaXRDb2luID0gcDtcbiAgICAgICAgfVxuICAgICAgfVxuICAgIH1cblxuICAgIGNvbnN0IGVuZFggPSBzdGFydFggKyBkeCAqIGJlc3RUO1xuICAgIGNvbnN0IGVuZFkgPSBzdGFydFkgKyBkeSAqIGJlc3RUO1xuXG4gICAgaWYgKGhpdFR5cGUgPT09ICdjb2luJyAmJiBoaXRDb2luKSB7XG4gICAgICBjb25zdCBueCA9IGhpdENvaW4ueCAtIGVuZFg7XG4gICAgICBjb25zdCBueSA9IGhpdENvaW4ueSAtIGVuZFk7XG4gICAgICBjb25zdCBsZW4gPSBNYXRoLmh5cG90KG54LCBueSkgfHwgMTtcbiAgICAgIHJldHVybiB7XG4gICAgICAgIGVuZFgsXG4gICAgICAgIGVuZFksXG4gICAgICAgIGhpdFR5cGUsXG4gICAgICAgIGhpdENvaW5YOiBoaXRDb2luLngsXG4gICAgICAgIGhpdENvaW5ZOiBoaXRDb2luLnksXG4gICAgICAgIGhpdENvaW5EaXJYOiBueCAvIGxlbixcbiAgICAgICAgaGl0Q29pbkRpclk6IG55IC8gbGVuLFxuICAgICAgfTtcbiAgICB9XG5cbiAgICByZXR1cm4geyBlbmRYLCBlbmRZLCBoaXRUeXBlIH07XG4gIH1cblxuICAvKipcbiAgICogTG9hZHMgcmVwZWF0YWJsZSBwaHlzaWNzIHRlc3Qgc2NlbmFyaW9zIGZvciBQcmFjdGljZSAvIFBoeXNpY3MgVGVzdCBNb2RlLlxuICAgKi9cbiAgcHVibGljIGxvYWRUZXN0U2NlbmFyaW8obmFtZTogJ2RpcmVjdCcgfCAnZ2xhbmNpbmcnIHwgJ2JyZWFrJyB8ICdiYW5rJyB8ICdncmF6ZScpOiB2b2lkIHtcbiAgICBpZiAobmFtZSA9PT0gJ2JyZWFrJykge1xuICAgICAgdGhpcy5yZXNldFJhY2soKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICB0aGlzLnBpZWNlcyA9IFtdO1xuICAgIGNvbnN0IGNmZyA9IHRoaXMuY2ZnO1xuXG4gICAgaWYgKG5hbWUgPT09ICdkaXJlY3QnKSB7XG4gICAgICAvLyBTdHJhaWdodCBzaG90IGxpbmluZyB1cCBzdHJpa2VyIC0+IHdoaXRlIGNvaW4gLT4gdG9wLXJpZ2h0IHBvY2tldFxuICAgICAgdGhpcy5waWVjZXMucHVzaChjcmVhdGVQaWVjZSgndzEnLCAnd2hpdGUnLCAwLjY1LCAwLjQ1LCBjZmcpKTtcbiAgICAgIHRoaXMucGllY2VzLnB1c2goY3JlYXRlUGllY2UoJ2IxJywgJ2JsYWNrJywgMC43NywgMC4yNywgY2ZnKSk7XG4gICAgICB0aGlzLnBpZWNlcy5wdXNoKGNyZWF0ZVBpZWNlKCdxdWVlbicsICdxdWVlbicsIDAuNSwgMC41LCBjZmcpKTtcbiAgICAgIHRoaXMucGllY2VzLnB1c2goY3JlYXRlUGllY2UoJ3N0cmlrZXInLCAnc3RyaWtlcicsIDAuNSwgY2ZnLmJhc2VsaW5lWTEsIGNmZykpO1xuICAgIH0gZWxzZSBpZiAobmFtZSA9PT0gJ2dsYW5jaW5nJykge1xuICAgICAgLy8gQ2xhc3NpYyAzNS1kZWdyZWUgY3V0IHNob3QgdG93YXJkIHRvcC1sZWZ0IHBvY2tldFxuICAgICAgdGhpcy5waWVjZXMucHVzaChjcmVhdGVQaWVjZSgndzEnLCAnd2hpdGUnLCAwLjM0LCAwLjM2LCBjZmcpKTtcbiAgICAgIHRoaXMucGllY2VzLnB1c2goY3JlYXRlUGllY2UoJ3F1ZWVuJywgJ3F1ZWVuJywgMC4yMiwgMC4yNCwgY2ZnKSk7XG4gICAgICB0aGlzLnBpZWNlcy5wdXNoKGNyZWF0ZVBpZWNlKCdzdHJpa2VyJywgJ3N0cmlrZXInLCAwLjU2LCBjZmcuYmFzZWxpbmVZMSwgY2ZnKSk7XG4gICAgfSBlbHNlIGlmIChuYW1lID09PSAnYmFuaycpIHtcbiAgICAgIC8vIEN1c2hpb24gcmVib3VuZCBzaG90IG9mZiBsZWZ0IHJhaWwgaW50byBjZW50ZXIgY29pblxuICAgICAgdGhpcy5waWVjZXMucHVzaChjcmVhdGVQaWVjZSgndzEnLCAnd2hpdGUnLCAwLjUsIDAuMzUsIGNmZykpO1xuICAgICAgdGhpcy5waWVjZXMucHVzaChjcmVhdGVQaWVjZSgnYjEnLCAnYmxhY2snLCAwLjI4LCAwLjUyLCBjZmcpKTtcbiAgICAgIHRoaXMucGllY2VzLnB1c2goY3JlYXRlUGllY2UoJ3N0cmlrZXInLCAnc3RyaWtlcicsIDAuNSwgY2ZnLmJhc2VsaW5lWTEsIGNmZykpO1xuICAgIH0gZWxzZSBpZiAobmFtZSA9PT0gJ2dyYXplJykge1xuICAgICAgLy8gQ29pbnMgcG9zaXRpb25lZCBuZWFyIGNvcm5lciBwb2NrZXQgZWRnZXMgdG8gdmVyaWZ5IGNsZWFuIGRyb3AgdnMgZWRnZSByZWJvdW5kXG4gICAgICB0aGlzLnBpZWNlcy5wdXNoKGNyZWF0ZVBpZWNlKCd3MScsICd3aGl0ZScsIDAuMTQsIDAuMTYsIGNmZykpO1xuICAgICAgdGhpcy5waWVjZXMucHVzaChjcmVhdGVQaWVjZSgnYjEnLCAnYmxhY2snLCAwLjg2LCAwLjE2LCBjZmcpKTtcbiAgICAgIHRoaXMucGllY2VzLnB1c2goY3JlYXRlUGllY2UoJ3F1ZWVuJywgJ3F1ZWVuJywgMC4xNSwgMC44MiwgY2ZnKSk7XG4gICAgICB0aGlzLnBpZWNlcy5wdXNoKGNyZWF0ZVBpZWNlKCdzdHJpa2VyJywgJ3N0cmlrZXInLCAwLjUsIGNmZy5iYXNlbGluZVkxLCBjZmcpKTtcbiAgICB9XG4gIH1cbn1cbiIsICJpbXBvcnQge1xuICBDYXJyb21QaHlzaWNzV29ybGQsXG4gIGdldFBvY2tldHMsXG4gIGlzU3RyaWtlclBsYWNlbWVudFZhbGlkLFxufSBmcm9tICcuL3BoeXNpY3MnO1xuaW1wb3J0IHsgUGllY2UsIFBpZWNlS2luZCwgUGxheWVySWQsIFJ1bGVzU3RhdGUgfSBmcm9tICcuL3R5cGVzJztcblxuZXhwb3J0IGludGVyZmFjZSBBaVNob3RQbGFuIHtcbiAgc3RyaWtlclg6IG51bWJlcjtcbiAgYW5nbGU6IG51bWJlcjtcbiAgcG93ZXI6IG51bWJlcjtcbn1cblxuLyoqXG4gKiBDb21wdXRlcyBhIHJlYWxpc3RpYywgY29tcGV0aXRpdmUgQ2Fycm9tIHNob3QgZm9yIFBsYXllciAyICh0b3AgYmFzZWxpbmUpXG4gKiBvciBQbGF5ZXIgMSAoYm90dG9tIGJhc2VsaW5lKSBieSBldmFsdWF0aW5nIHVub2JzdHJ1Y3RlZCBjdXQgc2hvdHMgdG93YXJkIHBvY2tldHMuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBjb21wdXRlQWlTaG90KFxuICB3b3JsZDogQ2Fycm9tUGh5c2ljc1dvcmxkLFxuICBydWxlczogUnVsZXNTdGF0ZSxcbiAgcGxheWVyOiBQbGF5ZXJJZCxcbiAgc2tpbGwwMSA9IDAuNzhcbik6IEFpU2hvdFBsYW4ge1xuICBjb25zdCBjZmcgPSB3b3JsZC5jZmc7XG4gIGNvbnN0IGJhc2VZID0gcGxheWVyID09PSAxID8gY2ZnLmJhc2VsaW5lWTEgOiBjZmcuYmFzZWxpbmVZMjtcbiAgY29uc3QgcG9ja2V0cyA9IGdldFBvY2tldHMoY2ZnKTtcblxuICAvLyBEZXRlcm1pbmUgdmFsaWQgdGFyZ2V0IGNvaW4ga2luZHNcbiAgY29uc3QgZGVzaXJlZEtpbmRzOiBQaWVjZUtpbmRbXSA9IFtdO1xuICBpZiAocnVsZXMubW9kZSA9PT0gJ2NsYXNzaWMnKSB7XG4gICAgY29uc3Qgb3duS2luZDogUGllY2VLaW5kID0gcGxheWVyID09PSAxID8gJ3doaXRlJyA6ICdibGFjayc7XG4gICAgY29uc3QgcGVuZGluZ093biA9XG4gICAgICAocGxheWVyID09PSAxICYmIHJ1bGVzLnF1ZWVuU3RhdGUgPT09ICdwZW5kaW5nLXAxJykgfHxcbiAgICAgIChwbGF5ZXIgPT09IDIgJiYgcnVsZXMucXVlZW5TdGF0ZSA9PT0gJ3BlbmRpbmctcDInKTtcbiAgICBpZiAocGVuZGluZ093bikge1xuICAgICAgZGVzaXJlZEtpbmRzLnB1c2gob3duS2luZCk7XG4gICAgfSBlbHNlIHtcbiAgICAgIGRlc2lyZWRLaW5kcy5wdXNoKG93bktpbmQpO1xuICAgICAgaWYgKHJ1bGVzLnF1ZWVuU3RhdGUgPT09ICdvbi1ib2FyZCcpIHtcbiAgICAgICAgZGVzaXJlZEtpbmRzLnB1c2goJ3F1ZWVuJyk7XG4gICAgICB9XG4gICAgfVxuICB9IGVsc2Uge1xuICAgIGRlc2lyZWRLaW5kcy5wdXNoKCdxdWVlbicsICd3aGl0ZScsICdibGFjaycpO1xuICB9XG5cbiAgY29uc3QgdGFyZ2V0cyA9IHdvcmxkLnBpZWNlcy5maWx0ZXIoXG4gICAgKHApID0+IHAuYWN0aXZlICYmIGRlc2lyZWRLaW5kcy5pbmNsdWRlcyhwLmtpbmQpXG4gICk7XG5cbiAgLy8gQ2FuZGlkYXRlIHN0cmlrZXIgcG9zaXRpb25zIGFsb25nIHRoZSBiYXNlbGluZVxuICBjb25zdCBjYW5kaWRhdGVYczogbnVtYmVyW10gPSBbXTtcbiAgY29uc3Qgc2FtcGxlcyA9IDE5O1xuICBmb3IgKGxldCBpID0gMDsgaSA8IHNhbXBsZXM7IGkrKykge1xuICAgIGNvbnN0IHQgPSBpIC8gKHNhbXBsZXMgLSAxKTtcbiAgICBjb25zdCB4ID0gY2ZnLmJhc2VsaW5lTWluWCArIHQgKiAoY2ZnLmJhc2VsaW5lTWF4WCAtIGNmZy5iYXNlbGluZU1pblgpO1xuICAgIGlmIChpc1N0cmlrZXJQbGFjZW1lbnRWYWxpZCh3b3JsZC5waWVjZXMsIHgsIGJhc2VZLCBjZmcpKSB7XG4gICAgICBjYW5kaWRhdGVYcy5wdXNoKHgpO1xuICAgIH1cbiAgfVxuICBpZiAoY2FuZGlkYXRlWHMubGVuZ3RoID09PSAwKSB7XG4gICAgY2FuZGlkYXRlWHMucHVzaCgwLjUpO1xuICB9XG5cbiAgbGV0IGJlc3RTY29yZSA9IC0xZTk7XG4gIGxldCBiZXN0UGxhbjogQWlTaG90UGxhbiB8IG51bGwgPSBudWxsO1xuXG4gIGNvbnN0IGlzUGF0aENsZWFyID0gKFxuICAgIGF4OiBudW1iZXIsXG4gICAgYXk6IG51bWJlcixcbiAgICBieDogbnVtYmVyLFxuICAgIGJ5OiBudW1iZXIsXG4gICAgY2xlYXJhbmNlUjogbnVtYmVyLFxuICAgIGlnbm9yZUlkczogU2V0PHN0cmluZz5cbiAgKTogYm9vbGVhbiA9PiB7XG4gICAgY29uc3QgZHggPSBieCAtIGF4O1xuICAgIGNvbnN0IGR5ID0gYnkgLSBheTtcbiAgICBjb25zdCBsZW5TcSA9IGR4ICogZHggKyBkeSAqIGR5O1xuICAgIGlmIChsZW5TcSA8IDFlLTYpIHJldHVybiB0cnVlO1xuICAgIGZvciAoY29uc3QgcCBvZiB3b3JsZC5waWVjZXMpIHtcbiAgICAgIGlmICghcC5hY3RpdmUgfHwgcC5raW5kID09PSAnc3RyaWtlcicgfHwgaWdub3JlSWRzLmhhcyhwLmlkKSkgY29udGludWU7XG4gICAgICBjb25zdCB0ID0gTWF0aC5tYXgoMCwgTWF0aC5taW4oMSwgKChwLnggLSBheCkgKiBkeCArIChwLnkgLSBheSkgKiBkeSkgLyBsZW5TcSkpO1xuICAgICAgY29uc3QgY3ggPSBheCArIGR4ICogdDtcbiAgICAgIGNvbnN0IGN5ID0gYXkgKyBkeSAqIHQ7XG4gICAgICBjb25zdCBkaXN0ID0gTWF0aC5oeXBvdChwLnggLSBjeCwgcC55IC0gY3kpO1xuICAgICAgaWYgKGRpc3QgPCBjbGVhcmFuY2VSICsgcC5yYWRpdXMgKiAwLjkyKSB7XG4gICAgICAgIHJldHVybiBmYWxzZTtcbiAgICAgIH1cbiAgICB9XG4gICAgcmV0dXJuIHRydWU7XG4gIH07XG5cbiAgZm9yIChjb25zdCBjb2luIG9mIHRhcmdldHMpIHtcbiAgICBmb3IgKGNvbnN0IHBrIG9mIHBvY2tldHMpIHtcbiAgICAgIC8vIFZlY3RvciBmcm9tIGNvaW4gdG8gcG9ja2V0XG4gICAgICBjb25zdCB0b1BrWCA9IHBrLnggLSBjb2luLng7XG4gICAgICBjb25zdCB0b1BrWSA9IHBrLnkgLSBjb2luLnk7XG4gICAgICBjb25zdCBkaXN0Q29pblBrID0gTWF0aC5oeXBvdCh0b1BrWCwgdG9Qa1kpO1xuICAgICAgaWYgKGRpc3RDb2luUGsgPCAwLjAyKSBjb250aW51ZTtcbiAgICAgIGNvbnN0IGRpclBrWCA9IHRvUGtYIC8gZGlzdENvaW5QaztcbiAgICAgIGNvbnN0IGRpclBrWSA9IHRvUGtZIC8gZGlzdENvaW5QaztcblxuICAgICAgLy8gR2hvc3Qgc3RyaWtlciBjb250YWN0IHBvaW50IGJlaGluZCB0aGUgY29pblxuICAgICAgY29uc3QgY29udGFjdERpc3QgPSBjZmcuc3RyaWtlclJhZGl1cyArIGNmZy5jb2luUmFkaXVzO1xuICAgICAgY29uc3QgZ2hvc3RYID0gY29pbi54IC0gZGlyUGtYICogY29udGFjdERpc3Q7XG4gICAgICBjb25zdCBnaG9zdFkgPSBjb2luLnkgLSBkaXJQa1kgKiBjb250YWN0RGlzdDtcblxuICAgICAgLy8gS2VlcCBnaG9zdCBwb2ludCBpbnNpZGUgdGhlIGJvYXJkXG4gICAgICBpZiAoXG4gICAgICAgIGdob3N0WCA8IGNmZy5zdHJpa2VyUmFkaXVzIHx8XG4gICAgICAgIGdob3N0WCA+IDEgLSBjZmcuc3RyaWtlclJhZGl1cyB8fFxuICAgICAgICBnaG9zdFkgPCBjZmcuc3RyaWtlclJhZGl1cyB8fFxuICAgICAgICBnaG9zdFkgPiAxIC0gY2ZnLnN0cmlrZXJSYWRpdXNcbiAgICAgICkge1xuICAgICAgICBjb250aW51ZTtcbiAgICAgIH1cblxuICAgICAgY29uc3QgaWdub3JlID0gbmV3IFNldDxzdHJpbmc+KFtjb2luLmlkXSk7XG4gICAgICBjb25zdCBjb2luVG9Qb2NrZXRDbGVhciA9IGlzUGF0aENsZWFyKFxuICAgICAgICBjb2luLngsXG4gICAgICAgIGNvaW4ueSxcbiAgICAgICAgcGsueCxcbiAgICAgICAgcGsueSxcbiAgICAgICAgY2ZnLmNvaW5SYWRpdXMgKiAwLjg2LFxuICAgICAgICBpZ25vcmVcbiAgICAgICk7XG4gICAgICBpZiAoIWNvaW5Ub1BvY2tldENsZWFyKSBjb250aW51ZTtcblxuICAgICAgZm9yIChjb25zdCBzeCBvZiBjYW5kaWRhdGVYcykge1xuICAgICAgICBjb25zdCB0b0dob3N0WCA9IGdob3N0WCAtIHN4O1xuICAgICAgICBjb25zdCB0b0dob3N0WSA9IGdob3N0WSAtIGJhc2VZO1xuICAgICAgICBjb25zdCBkaXN0U3RyaWtlckdob3N0ID0gTWF0aC5oeXBvdCh0b0dob3N0WCwgdG9HaG9zdFkpO1xuICAgICAgICBpZiAoZGlzdFN0cmlrZXJHaG9zdCA8IDAuMDQpIGNvbnRpbnVlO1xuXG4gICAgICAgIGNvbnN0IGRpclNob3RYID0gdG9HaG9zdFggLyBkaXN0U3RyaWtlckdob3N0O1xuICAgICAgICBjb25zdCBkaXJTaG90WSA9IHRvR2hvc3RZIC8gZGlzdFN0cmlrZXJHaG9zdDtcblxuICAgICAgICAvLyBDdXQgYW5nbGUgY29zaW5lICgxLjAgPSBzdHJhaWdodCwgPCAwLjQ1ID0gdG9vIHRoaW4pXG4gICAgICAgIGNvbnN0IGN1dENvcyA9IGRpclNob3RYICogZGlyUGtYICsgZGlyU2hvdFkgKiBkaXJQa1k7XG4gICAgICAgIGlmIChjdXRDb3MgPCAwLjQyKSBjb250aW51ZTtcblxuICAgICAgICBjb25zdCBzdHJpa2VyVG9Db2luQ2xlYXIgPSBpc1BhdGhDbGVhcihcbiAgICAgICAgICBzeCxcbiAgICAgICAgICBiYXNlWSxcbiAgICAgICAgICBnaG9zdFgsXG4gICAgICAgICAgZ2hvc3RZLFxuICAgICAgICAgIGNmZy5zdHJpa2VyUmFkaXVzICogMC45LFxuICAgICAgICAgIGlnbm9yZVxuICAgICAgICApO1xuICAgICAgICBpZiAoIXN0cmlrZXJUb0NvaW5DbGVhcikgY29udGludWU7XG5cbiAgICAgICAgLy8gU2NvcmUgdGhpcyBzaG90XG4gICAgICAgIGNvbnN0IGtpbmRCb251cyA9IGNvaW4ua2luZCA9PT0gJ3F1ZWVuJyA/IDEuMjUgOiAxLjA7XG4gICAgICAgIGNvbnN0IGN1dFF1YWxpdHkgPSBjdXRDb3MgKiBjdXRDb3MgKiAxMjA7XG4gICAgICAgIGNvbnN0IGRpc3RQZW5hbHR5ID0gKGRpc3RDb2luUGsgKyBkaXN0U3RyaWtlckdob3N0ICogMC42NSkgKiA0NTtcbiAgICAgICAgY29uc3Qgc2NvcmUgPSBjdXRRdWFsaXR5ICoga2luZEJvbnVzIC0gZGlzdFBlbmFsdHk7XG5cbiAgICAgICAgaWYgKHNjb3JlID4gYmVzdFNjb3JlKSB7XG4gICAgICAgICAgYmVzdFNjb3JlID0gc2NvcmU7XG4gICAgICAgICAgY29uc3QgYW5nbGUgPSBNYXRoLmF0YW4yKGRpclNob3RZLCBkaXJTaG90WCk7XG4gICAgICAgICAgY29uc3QgcmF3UG93ZXIgPVxuICAgICAgICAgICAgMC4zMiArIChkaXN0U3RyaWtlckdob3N0ICogMC40MiArIGRpc3RDb2luUGsgKiAwLjUyKSAvIE1hdGgubWF4KDAuNTUsIGN1dENvcyk7XG4gICAgICAgICAgYmVzdFBsYW4gPSB7XG4gICAgICAgICAgICBzdHJpa2VyWDogc3gsXG4gICAgICAgICAgICBhbmdsZSxcbiAgICAgICAgICAgIHBvd2VyOiBNYXRoLm1heCgwLjMyLCBNYXRoLm1pbigwLjg4LCByYXdQb3dlcikpLFxuICAgICAgICAgIH07XG4gICAgICAgIH1cbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICAvLyBGYWxsYmFjazogYnJlYWsgc2hvdCBvciBkaXJlY3QgaGl0IG9uIGNsb3Nlc3QgdGFyZ2V0IGNvaW5cbiAgaWYgKCFiZXN0UGxhbikge1xuICAgIGNvbnN0IHN4ID0gY2FuZGlkYXRlWHNbTWF0aC5mbG9vcihjYW5kaWRhdGVYcy5sZW5ndGggLyAyKV07XG4gICAgY29uc3QgdGFyZ2V0ID0gdGFyZ2V0c1swXSB8fCB3b3JsZC5waWVjZXMuZmluZCgocCkgPT4gcC5hY3RpdmUgJiYgcC5raW5kICE9PSAnc3RyaWtlcicpO1xuICAgIGNvbnN0IHR4ID0gdGFyZ2V0ID8gdGFyZ2V0LnggOiAwLjU7XG4gICAgY29uc3QgdHkgPSB0YXJnZXQgPyB0YXJnZXQueSA6IDAuNTtcbiAgICBiZXN0UGxhbiA9IHtcbiAgICAgIHN0cmlrZXJYOiBzeCxcbiAgICAgIGFuZ2xlOiBNYXRoLmF0YW4yKHR5IC0gYmFzZVksIHR4IC0gc3gpICsgKE1hdGgucmFuZG9tKCkgLSAwLjUpICogMC4wNixcbiAgICAgIHBvd2VyOiAwLjcyICsgTWF0aC5yYW5kb20oKSAqIDAuMTYsXG4gICAgfTtcbiAgfVxuXG4gIC8vIFN1YnRsZSBodW1hbi1saWtlIGFpbSB2YXJpYW5jZSBzY2FsZWQgYnkgc2tpbGxcbiAgY29uc3QgbWF4RXJyUmFkID0gKDEgLSBza2lsbDAxKSAqIDAuMDQ4O1xuICBiZXN0UGxhbi5hbmdsZSArPSAoTWF0aC5yYW5kb20oKSAqIDIgLSAxKSAqIG1heEVyclJhZDtcbiAgYmVzdFBsYW4ucG93ZXIgPSBNYXRoLm1heCgwLjI1LCBNYXRoLm1pbigwLjkyLCBiZXN0UGxhbi5wb3dlciArIChNYXRoLnJhbmRvbSgpICogMiAtIDEpICogMC4wNCkpO1xuXG4gIHJldHVybiBiZXN0UGxhbjtcbn1cbiIsICIvKipcbiAqIEBmaWxlb3ZlcnZpZXcgRW5naW5lLWFnbm9zdGljIFdlYiBBdWRpbyBwbHVtYmluZyBmb3IgUGlsbG93Zm9ydCBXZWIgZ2FtZXMuXG4gKlxuICogSGFuZGxlcyBmaXJzdC1nZXN0dXJlIEF1ZGlvQ29udGV4dCB1bmxvY2ssIGlmcmFtZS1zYWZlIGBmZXRjaChzdHJpbmcpYCBhdWRpb1xuICogbG9hZGluZywgbG9vcGluZyBCR00gd2l0aCBjcm9zc2ZhZGUvc3RvcCwgcmF0ZS1saW1pdGVkIG9uZS1zaG90IFNGWCwgdm9sdW1lXG4gKiBidXNlcywgYW5kIG9wdGlvbmFsIG11dGUgcGVyc2lzdGVuY2UuIENvbnRhaW5zIG5vIHByZXNldCBzb3VuZHM7IGV4cG9zZXNcbiAqIGBjb250ZXh0YCBhbmQgYHNmeEdhaW5gL2BiZ21HYWluYCBzbyBnYW1lcyB3aXRoIGN1c3RvbSBXZWIgQXVkaW8gc3ludGhzIGNhblxuICogY29ubmVjdCBpbnRvIHRoZSBzYW1lIHVubG9ja2VkLCBtdXRlLWF3YXJlIGJ1cy5cbiAqL1xuXG5pbXBvcnQge2xvYWRTdGF0ZSwgc2F2ZVN0YXRlfSBmcm9tICdAcGlsbG93Zm9ydC93ZWIta2l0L3BsYXRmb3JtJztcblxuLyoqIE9wdGlvbnMgZm9yIGNyZWF0ZUF1ZGlvKCkuICovXG5leHBvcnQgaW50ZXJmYWNlIEF1ZGlvT3B0aW9ucyB7XG4gIC8qKiBJbml0aWFsIEJHTSBidXMgZ2FpbiBpbiBbMCwgMV0uIERlZmF1bHQgMC41LiAqL1xuICBiZ21Wb2x1bWU/OiBudW1iZXI7XG4gIC8qKiBJbml0aWFsIFNGWCBidXMgZ2FpbiBpbiBbMCwgMV0uIERlZmF1bHQgMC44LiAqL1xuICBzZnhWb2x1bWU/OiBudW1iZXI7XG4gIC8qKiBJbml0aWFsIG11dGUgc3RhdGUgKG92ZXJyaWRkZW4gaWYgYG11dGVTdG9yYWdlS2V5YCBoYXMgYSBzYXZlZCB2YWx1ZSkuICovXG4gIG11dGVkPzogYm9vbGVhbjtcbiAgLyoqIFdoZW4gc2V0LCBsb2FkcyBhbmQgcGVyc2lzdHMgdGhlIG11dGUgYm9vbGVhbiB1bmRlciB0aGlzIHN0b3JhZ2Uga2V5LiAqL1xuICBtdXRlU3RvcmFnZUtleT86IHN0cmluZztcbiAgLyoqIERlZmF1bHQgbWluaW11bSBtcyBiZXR3ZWVuIGlkZW50aWNhbCBTRlggcGxheXMuIERlZmF1bHQgNDAuICovXG4gIGRlZmF1bHRTZnhNaW5HYXBNcz86IG51bWJlcjtcbiAgLyoqIFRlc3QgaG9vayBmb3Igc3VwcGx5aW5nIGEgZmFrZSBBdWRpb0NvbnRleHQuICovXG4gIGNyZWF0ZUNvbnRleHQ/OiAoKSA9PiBBdWRpb0NvbnRleHQ7XG4gIC8qKiBUZXN0IGhvb2sgZm9yIHRoZSBtb25vdG9uaWMgY2xvY2sgKG1zKS4gRGVmYXVsdHMgdG8gYHBlcmZvcm1hbmNlLm5vd2AuICovXG4gIG5vdz86ICgpID0+IG51bWJlcjtcbn1cblxuLyoqIE9wdGlvbnMgZm9yIHBsYXlCZ20oKS4gKi9cbmV4cG9ydCBpbnRlcmZhY2UgQmdtUGxheU9wdGlvbnMge1xuICBsb29wPzogYm9vbGVhbjtcbiAgLyoqIFBlci10cmFjayBnYWluIG11bHRpcGxpZXIgaW4gWzAsIDFdLiBEZWZhdWx0IDEuICovXG4gIHZvbHVtZT86IG51bWJlcjtcbiAgLyoqIE9wdGlvbmFsIGZhZGUtaW4vb3V0IGR1cmF0aW9uIGluIG1zLiBEZWZhdWx0IDAuICovXG4gIGZhZGVNcz86IG51bWJlcjtcbn1cblxuLyoqIE9wdGlvbnMgZm9yIHBsYXlTZngoKS4gKi9cbmV4cG9ydCBpbnRlcmZhY2UgU2Z4UGxheU9wdGlvbnMge1xuICAvKiogUGVyLXBsYXkgZ2FpbiBtdWx0aXBsaWVyIGluIFswLCAxXS4gRGVmYXVsdCAxLiAqL1xuICB2b2x1bWU/OiBudW1iZXI7XG4gIC8qKiBCYXNlIHBsYXliYWNrIHJhdGUuIERlZmF1bHQgMS4gKi9cbiAgcmF0ZT86IG51bWJlcjtcbiAgLyoqIFJhbmRvbSBcdTAwQjEgcGxheWJhY2sgcmF0ZSBzcHJlYWQgKGUuZy4gMC4wOCBcdTIxOTIgW3JhdGUtMC4wOCwgcmF0ZSswLjA4XSkuICovXG4gIGppdHRlcj86IG51bWJlcjtcbiAgLyoqIE1pbmltdW0gbXMgYmV0d2VlbiBwbGF5cyBvZiB0aGUgc2FtZSBrZXkuIERlZmF1bHRzIHRvIGBkZWZhdWx0U2Z4TWluR2FwTXNgLiAqL1xuICBtaW5HYXBNcz86IG51bWJlcjtcbn1cblxuLyoqIEhhbmRsZSByZXR1cm5lZCBieSBjcmVhdGVBdWRpbygpLiAqL1xuZXhwb3J0IGludGVyZmFjZSBBdWRpb01hbmFnZXIge1xuICAvKiogVW5sb2NrZWQgQXVkaW9Db250ZXh0IChudWxsIGJlZm9yZSBmaXJzdCB1bmxvY2sgb3Igd2hlbiB1bnN1cHBvcnRlZCkuICovXG4gIHJlYWRvbmx5IGNvbnRleHQ6IEF1ZGlvQ29udGV4dCB8IG51bGw7XG4gIC8qKiBCR00gZ2FpbiBidXMgZm9yIGN1c3RvbSByb3V0aW5nLiAqL1xuICByZWFkb25seSBiZ21HYWluOiBHYWluTm9kZSB8IG51bGw7XG4gIC8qKiBTRlggZ2FpbiBidXMgZm9yIGN1c3RvbSBXZWIgQXVkaW8gc3ludGhzLiAqL1xuICByZWFkb25seSBzZnhHYWluOiBHYWluTm9kZSB8IG51bGw7XG4gIC8qKiBMYXppbHkgY3JlYXRlcyBhbmQgcmVzdW1lcyB0aGUgQXVkaW9Db250ZXh0OyBzYWZlIHRvIGNhbGwgcmVwZWF0ZWRseS4gKi9cbiAgdW5sb2NrKCk6IFByb21pc2U8dm9pZD47XG4gIC8qKiBQcmVsb2FkcyBuYW1lZCBhdWRpbyBVUkxzIGluIHBhcmFsbGVsOyBuZXZlciByZWplY3RzIG9uIG1pc3NpbmcgZmlsZXMuICovXG4gIGxvYWQoXG4gICAgdHJhY2tzOiBSZWNvcmQ8c3RyaW5nLCBzdHJpbmcgfCBVUkw+LFxuICApOiBQcm9taXNlPHtsb2FkZWQ6IHN0cmluZ1tdOyBmYWlsZWQ6IHN0cmluZ1tdfT47XG4gIC8qKiBQbGF5cyBhIHByZWxvYWRlZCBrZXkgb3IgVVJMIGFzIGxvb3BpbmcgQkdNLiAqL1xuICBwbGF5QmdtKGtleU9yVXJsOiBzdHJpbmcsIG9wdGlvbnM/OiBCZ21QbGF5T3B0aW9ucyk6IHZvaWQ7XG4gIC8qKiBTdG9wcyBhY3RpdmUgQkdNICh3aXRoIG9wdGlvbmFsIGZhZGUtb3V0IGluIG1zKS4gKi9cbiAgc3RvcEJnbShmYWRlTXM/OiBudW1iZXIpOiB2b2lkO1xuICAvKiogUGxheXMgYSBwcmVsb2FkZWQga2V5IG9yIFVSTCBhcyBhIG9uZS1zaG90IFNGWC4gKi9cbiAgcGxheVNmeChrZXlPclVybDogc3RyaW5nLCBvcHRpb25zPzogU2Z4UGxheU9wdGlvbnMpOiB2b2lkO1xuICBzZXRNdXRlZChtdXRlZDogYm9vbGVhbik6IHZvaWQ7XG4gIHRvZ2dsZU11dGUoKTogYm9vbGVhbjtcbiAgaXNNdXRlZCgpOiBib29sZWFuO1xuICBzZXRCZ21Wb2x1bWUodm9sdW1lOiBudW1iZXIpOiB2b2lkO1xuICBzZXRTZnhWb2x1bWUodm9sdW1lOiBudW1iZXIpOiB2b2lkO1xuICAvKiogU3RvcHMgYXVkaW8sIHJlbW92ZXMgZ2VzdHVyZSBsaXN0ZW5lcnMsIGFuZCBjbG9zZXMgdGhlIEF1ZGlvQ29udGV4dC4gKi9cbiAgZGlzcG9zZSgpOiB2b2lkO1xufVxuXG5mdW5jdGlvbiBjbGFtcDAxKHY6IG51bWJlcik6IG51bWJlciB7XG4gIHJldHVybiBOdW1iZXIuaXNGaW5pdGUodikgPyBNYXRoLm1pbigxLCBNYXRoLm1heCgwLCB2KSkgOiAwO1xufVxuXG5hc3luYyBmdW5jdGlvbiByZWFkU2F2ZWRNdXRlKGtleTogc3RyaW5nKTogUHJvbWlzZTxib29sZWFuIHwgbnVsbD4ge1xuICBjb25zdCB2YWwgPSBhd2FpdCBsb2FkU3RhdGU8Ym9vbGVhbiB8IG51bGw+KGtleSwgbnVsbCk7XG4gIHJldHVybiB0eXBlb2YgdmFsID09PSAnYm9vbGVhbicgPyB2YWwgOiBudWxsO1xufVxuXG5mdW5jdGlvbiB3cml0ZVNhdmVkTXV0ZShrZXk6IHN0cmluZywgbXV0ZWQ6IGJvb2xlYW4pOiB2b2lkIHtcbiAgdm9pZCBzYXZlU3RhdGUoa2V5LCBtdXRlZCk7XG59XG5cbi8qKiBDcmVhdGVzIGFuIGVuZ2luZS1hZ25vc3RpYyBXZWIgQXVkaW8gbWFuYWdlciB3aXRoIGF1dG9tYXRpYyBnZXN0dXJlIHVubG9jay4gKi9cbmV4cG9ydCBmdW5jdGlvbiBjcmVhdGVBdWRpbyhvcHRpb25zOiBBdWRpb09wdGlvbnMgPSB7fSk6IEF1ZGlvTWFuYWdlciB7XG4gIGxldCBiZ21Wb2x1bWUgPSBjbGFtcDAxKG9wdGlvbnMuYmdtVm9sdW1lID8/IDAuNSk7XG4gIGxldCBzZnhWb2x1bWUgPSBjbGFtcDAxKG9wdGlvbnMuc2Z4Vm9sdW1lID8/IDAuOCk7XG4gIGxldCBtdXRlZCA9IEJvb2xlYW4ob3B0aW9ucy5tdXRlZCA/PyBmYWxzZSk7XG4gIGNvbnN0IG11dGVTdG9yYWdlS2V5ID0gb3B0aW9ucy5tdXRlU3RvcmFnZUtleTtcbiAgY29uc3QgZGVmYXVsdFNmeE1pbkdhcE1zID0gTWF0aC5tYXgoMCwgb3B0aW9ucy5kZWZhdWx0U2Z4TWluR2FwTXMgPz8gNDApO1xuICBjb25zdCBub3cgPSBvcHRpb25zLm5vdyA/PyAoKCkgPT4gcGVyZm9ybWFuY2Uubm93KCkpO1xuXG4gIGxldCBjdHg6IEF1ZGlvQ29udGV4dCB8IG51bGwgPSBudWxsO1xuICBsZXQgbWFzdGVyR2FpbjogR2Fpbk5vZGUgfCBudWxsID0gbnVsbDtcbiAgbGV0IGJnbUdhaW46IEdhaW5Ob2RlIHwgbnVsbCA9IG51bGw7XG4gIGxldCBzZnhHYWluOiBHYWluTm9kZSB8IG51bGwgPSBudWxsO1xuICBsZXQgZGlzcG9zZWQgPSBmYWxzZTtcbiAgbGV0IG11dGVFeHBsaWNpdGx5U2V0ID0gZmFsc2U7XG5cbiAgY29uc3QgcmF3Qnl0ZXMgPSBuZXcgTWFwPHN0cmluZywgQXJyYXlCdWZmZXI+KCk7XG4gIGNvbnN0IGRlY29kZWQgPSBuZXcgTWFwPHN0cmluZywgQXVkaW9CdWZmZXI+KCk7XG4gIGNvbnN0IHBlbmRpbmdMb2FkcyA9IG5ldyBNYXA8c3RyaW5nLCBQcm9taXNlPHZvaWQ+PigpO1xuICBjb25zdCByZWdpc3RlcmVkS2V5cyA9IG5ldyBTZXQ8c3RyaW5nPigpO1xuICBjb25zdCBwZW5kaW5nRGVjb2RlcyA9IG5ldyBNYXA8c3RyaW5nLCBQcm9taXNlPEF1ZGlvQnVmZmVyIHwgbnVsbD4+KCk7XG4gIGNvbnN0IGxhc3RTZnhBdCA9IG5ldyBNYXA8c3RyaW5nLCBudW1iZXI+KCk7XG5cbiAgbGV0IGN1cnJlbnRCZ206IHtcbiAgICBrZXk6IHN0cmluZztcbiAgICBzb3VyY2U6IEF1ZGlvQnVmZmVyU291cmNlTm9kZTtcbiAgICBnYWluOiBHYWluTm9kZTtcbiAgfSB8IG51bGwgPSBudWxsO1xuICBsZXQgcGVuZGluZ0JnbToge2tleTogc3RyaW5nOyBvcHRzOiBCZ21QbGF5T3B0aW9uc30gfCBudWxsID0gbnVsbDtcbiAgbGV0IGxvYWRpbmdCZ21LZXk6IHN0cmluZyB8IG51bGwgPSBudWxsO1xuICBsZXQgYmdtR2VuZXJhdGlvbiA9IDA7XG5cbiAgaWYgKG11dGVTdG9yYWdlS2V5KSB7XG4gICAgdm9pZCByZWFkU2F2ZWRNdXRlKG11dGVTdG9yYWdlS2V5KS50aGVuKChzYXZlZCkgPT4ge1xuICAgICAgaWYgKCFkaXNwb3NlZCAmJiAhbXV0ZUV4cGxpY2l0bHlTZXQgJiYgc2F2ZWQgIT09IG51bGwpIHtcbiAgICAgICAgbXV0ZWQgPSBzYXZlZDtcbiAgICAgICAgc3luY0dhaW5zKCk7XG4gICAgICB9XG4gICAgfSk7XG4gIH1cblxuICBmdW5jdGlvbiBzeW5jR2FpbnMoKTogdm9pZCB7XG4gICAgaWYgKG1hc3RlckdhaW4pIG1hc3RlckdhaW4uZ2Fpbi52YWx1ZSA9IG11dGVkID8gMCA6IDE7XG4gICAgaWYgKGJnbUdhaW4pIGJnbUdhaW4uZ2Fpbi52YWx1ZSA9IGJnbVZvbHVtZTtcbiAgICBpZiAoc2Z4R2Fpbikgc2Z4R2Fpbi5nYWluLnZhbHVlID0gc2Z4Vm9sdW1lO1xuICB9XG5cbiAgZnVuY3Rpb24gZW5zdXJlQ29udGV4dCgpOiBBdWRpb0NvbnRleHQgfCBudWxsIHtcbiAgICBpZiAoZGlzcG9zZWQpIHJldHVybiBudWxsO1xuICAgIGlmIChjdHgpIHJldHVybiBjdHg7XG4gICAgY29uc3QgY3RvciA9XG4gICAgICBvcHRpb25zLmNyZWF0ZUNvbnRleHQgPz9cbiAgICAgICgoKSA9PiB7XG4gICAgICAgIGNvbnN0IEF1ZGlvQ3R4ID1cbiAgICAgICAgICBnbG9iYWxUaGlzLkF1ZGlvQ29udGV4dCA/P1xuICAgICAgICAgIChnbG9iYWxUaGlzIGFzIHt3ZWJraXRBdWRpb0NvbnRleHQ/OiB0eXBlb2YgQXVkaW9Db250ZXh0fSlcbiAgICAgICAgICAgIC53ZWJraXRBdWRpb0NvbnRleHQ7XG4gICAgICAgIGlmICghQXVkaW9DdHgpIHRocm93IG5ldyBFcnJvcignQXVkaW9Db250ZXh0IHVuYXZhaWxhYmxlJyk7XG4gICAgICAgIHJldHVybiBuZXcgQXVkaW9DdHgoKTtcbiAgICAgIH0pO1xuICAgIHRyeSB7XG4gICAgICBjdHggPSBjdG9yKCk7XG4gICAgICBtYXN0ZXJHYWluID0gY3R4LmNyZWF0ZUdhaW4oKTtcbiAgICAgIGJnbUdhaW4gPSBjdHguY3JlYXRlR2FpbigpO1xuICAgICAgc2Z4R2FpbiA9IGN0eC5jcmVhdGVHYWluKCk7XG4gICAgICBiZ21HYWluLmNvbm5lY3QobWFzdGVyR2Fpbik7XG4gICAgICBzZnhHYWluLmNvbm5lY3QobWFzdGVyR2Fpbik7XG4gICAgICBtYXN0ZXJHYWluLmNvbm5lY3QoY3R4LmRlc3RpbmF0aW9uKTtcbiAgICAgIHN5bmNHYWlucygpO1xuICAgICAgcmV0dXJuIGN0eDtcbiAgICB9IGNhdGNoIHtcbiAgICAgIGN0eCA9IG51bGw7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG4gIH1cblxuICBhc3luYyBmdW5jdGlvbiBmZXRjaEJ5dGVzKHVybDogc3RyaW5nIHwgVVJMKTogUHJvbWlzZTxBcnJheUJ1ZmZlciB8IG51bGw+IHtcbiAgICB0cnkge1xuICAgICAgLy8gUGxhaW4gc3RyaW5nIGZldGNoKCkgd29ya3MgaW5zaWRlIHRoZSBibG9iOiBwcmV2aWV3IGlmcmFtZSBicmlkZ2UuXG4gICAgICBjb25zdCByZXMgPSBhd2FpdCBmZXRjaChTdHJpbmcodXJsKSk7XG4gICAgICBpZiAoIXJlcy5vaykgcmV0dXJuIG51bGw7XG4gICAgICByZXR1cm4gYXdhaXQgcmVzLmFycmF5QnVmZmVyKCk7XG4gICAgfSBjYXRjaCB7XG4gICAgICByZXR1cm4gbnVsbDtcbiAgICB9XG4gIH1cblxuICBhc3luYyBmdW5jdGlvbiByZXNvbHZlQnVmZmVyKGtleU9yVXJsOiBzdHJpbmcpOiBQcm9taXNlPEF1ZGlvQnVmZmVyIHwgbnVsbD4ge1xuICAgIGlmIChkaXNwb3NlZCkgcmV0dXJuIG51bGw7XG4gICAgY29uc3QgY2FjaGVkID0gZGVjb2RlZC5nZXQoa2V5T3JVcmwpO1xuICAgIGlmIChjYWNoZWQpIHJldHVybiBjYWNoZWQ7XG4gICAgY29uc3QgaW5mbGlnaHQgPSBwZW5kaW5nRGVjb2Rlcy5nZXQoa2V5T3JVcmwpO1xuICAgIGlmIChpbmZsaWdodCkgcmV0dXJuIGluZmxpZ2h0O1xuXG4gICAgY29uc3QgdGFzayA9IChhc3luYyAoKSA9PiB7XG4gICAgICB0cnkge1xuICAgICAgICBjb25zdCBwZW5kaW5nTG9hZCA9IHBlbmRpbmdMb2Fkcy5nZXQoa2V5T3JVcmwpO1xuICAgICAgICBpZiAocGVuZGluZ0xvYWQpIHtcbiAgICAgICAgICBhd2FpdCBwZW5kaW5nTG9hZDtcbiAgICAgICAgICBpZiAoZGlzcG9zZWQpIHJldHVybiBudWxsO1xuICAgICAgICAgIGNvbnN0IGFmdGVyTG9hZCA9IGRlY29kZWQuZ2V0KGtleU9yVXJsKTtcbiAgICAgICAgICBpZiAoYWZ0ZXJMb2FkKSByZXR1cm4gYWZ0ZXJMb2FkO1xuICAgICAgICB9XG4gICAgICAgIGNvbnN0IGF1ZGlvQ3R4ID0gZW5zdXJlQ29udGV4dCgpO1xuICAgICAgICBpZiAoIWF1ZGlvQ3R4KSByZXR1cm4gbnVsbDtcbiAgICAgICAgbGV0IGJ5dGVzID0gcmF3Qnl0ZXMuZ2V0KGtleU9yVXJsKTtcbiAgICAgICAgaWYgKCFieXRlcykge1xuICAgICAgICAgIGlmIChyZWdpc3RlcmVkS2V5cy5oYXMoa2V5T3JVcmwpKSByZXR1cm4gbnVsbDtcbiAgICAgICAgICBjb25zdCBmZXRjaGVkID0gYXdhaXQgZmV0Y2hCeXRlcyhrZXlPclVybCk7XG4gICAgICAgICAgaWYgKCFmZXRjaGVkIHx8IGRpc3Bvc2VkKSByZXR1cm4gbnVsbDtcbiAgICAgICAgICBieXRlcyA9IGZldGNoZWQ7XG4gICAgICAgIH1cbiAgICAgICAgLy8gU2xpY2Ugc28gZGVjb2RlQXVkaW9EYXRhIGRldGFjaGluZyB0aGUgYnVmZmVyIGRvZXMgbm90IGNvcnJ1cHQgY2FjaGUuXG4gICAgICAgIGNvbnN0IGJ1ZiA9IGF3YWl0IGF1ZGlvQ3R4LmRlY29kZUF1ZGlvRGF0YShieXRlcy5zbGljZSgwKSk7XG4gICAgICAgIGlmIChkaXNwb3NlZCkgcmV0dXJuIG51bGw7XG4gICAgICAgIHJhd0J5dGVzLmRlbGV0ZShrZXlPclVybCk7XG4gICAgICAgIGRlY29kZWQuc2V0KGtleU9yVXJsLCBidWYpO1xuICAgICAgICByZXR1cm4gYnVmO1xuICAgICAgfSBjYXRjaCB7XG4gICAgICAgIHJhd0J5dGVzLmRlbGV0ZShrZXlPclVybCk7XG4gICAgICAgIHJldHVybiBudWxsO1xuICAgICAgfSBmaW5hbGx5IHtcbiAgICAgICAgcGVuZGluZ0RlY29kZXMuZGVsZXRlKGtleU9yVXJsKTtcbiAgICAgIH1cbiAgICB9KSgpO1xuICAgIHBlbmRpbmdEZWNvZGVzLnNldChrZXlPclVybCwgdGFzayk7XG4gICAgcmV0dXJuIHRhc2s7XG4gIH1cblxuICBmdW5jdGlvbiBzdG9wQmdtKGZhZGVNcyA9IDApOiB2b2lkIHtcbiAgICBiZ21HZW5lcmF0aW9uKys7XG4gICAgcGVuZGluZ0JnbSA9IG51bGw7XG4gICAgbG9hZGluZ0JnbUtleSA9IG51bGw7XG4gICAgaWYgKCFjdXJyZW50QmdtKSByZXR1cm47XG4gICAgY29uc3QgYWN0aXZlID0gY3VycmVudEJnbTtcbiAgICBjdXJyZW50QmdtID0gbnVsbDtcbiAgICB0cnkge1xuICAgICAgaWYgKGZhZGVNcyA+IDAgJiYgY3R4ICYmIGFjdGl2ZS5nYWluLmdhaW4ubGluZWFyUmFtcFRvVmFsdWVBdFRpbWUpIHtcbiAgICAgICAgY29uc3QgdCA9IGN0eC5jdXJyZW50VGltZTtcbiAgICAgICAgYWN0aXZlLmdhaW4uZ2Fpbi5jYW5jZWxTY2hlZHVsZWRWYWx1ZXM/Lih0KTtcbiAgICAgICAgYWN0aXZlLmdhaW4uZ2Fpbi5zZXRWYWx1ZUF0VGltZT8uKGFjdGl2ZS5nYWluLmdhaW4udmFsdWUsIHQpO1xuICAgICAgICBhY3RpdmUuZ2Fpbi5nYWluLmxpbmVhclJhbXBUb1ZhbHVlQXRUaW1lKDAsIHQgKyBmYWRlTXMgLyAxMDAwKTtcbiAgICAgICAgYWN0aXZlLnNvdXJjZS5zdG9wKHQgKyBmYWRlTXMgLyAxMDAwKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGFjdGl2ZS5zb3VyY2Uuc3RvcCgpO1xuICAgICAgfVxuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gU291cmNlIG1heSBhbHJlYWR5IGhhdmUgZW5kZWQuXG4gICAgfVxuICB9XG5cbiAgZnVuY3Rpb24gc3RhcnRCZ21Ob3coa2V5OiBzdHJpbmcsIG9wdHM6IEJnbVBsYXlPcHRpb25zLCBnZW46IG51bWJlcik6IHZvaWQge1xuICAgIGxvYWRpbmdCZ21LZXkgPSBrZXk7XG4gICAgdm9pZCByZXNvbHZlQnVmZmVyKGtleSkudGhlbigoYnVmZmVyKSA9PiB7XG4gICAgICBpZiAoZ2VuID09PSBiZ21HZW5lcmF0aW9uICYmIGxvYWRpbmdCZ21LZXkgPT09IGtleSkge1xuICAgICAgICBsb2FkaW5nQmdtS2V5ID0gbnVsbDtcbiAgICAgIH1cbiAgICAgIGlmIChkaXNwb3NlZCB8fCBnZW4gIT09IGJnbUdlbmVyYXRpb24gfHwgIWJ1ZmZlciB8fCAhY3R4IHx8ICFiZ21HYWluKSB7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICAgIGlmIChjdHguc3RhdGUgPT09ICdzdXNwZW5kZWQnKSB7XG4gICAgICAgIHBlbmRpbmdCZ20gPSB7a2V5LCBvcHRzfTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgY29uc3Qgc291cmNlID0gY3R4LmNyZWF0ZUJ1ZmZlclNvdXJjZSgpO1xuICAgICAgY29uc3QgZ2FpbiA9IGN0eC5jcmVhdGVHYWluKCk7XG4gICAgICBjb25zdCB0YXJnZXRWb2wgPSBjbGFtcDAxKG9wdHMudm9sdW1lID8/IDEpO1xuICAgICAgc291cmNlLmJ1ZmZlciA9IGJ1ZmZlcjtcbiAgICAgIHNvdXJjZS5sb29wID0gb3B0cy5sb29wID8/IHRydWU7XG4gICAgICBzb3VyY2UuY29ubmVjdChnYWluKTtcbiAgICAgIGdhaW4uY29ubmVjdChiZ21HYWluKTtcbiAgICAgIGNvbnN0IGZhZGVNcyA9IE1hdGgubWF4KDAsIG9wdHMuZmFkZU1zID8/IDApO1xuICAgICAgaWYgKGZhZGVNcyA+IDAgJiYgZ2Fpbi5nYWluLmxpbmVhclJhbXBUb1ZhbHVlQXRUaW1lKSB7XG4gICAgICAgIGNvbnN0IHQgPSBjdHguY3VycmVudFRpbWU7XG4gICAgICAgIGdhaW4uZ2Fpbi5zZXRWYWx1ZUF0VGltZT8uKDAsIHQpO1xuICAgICAgICBnYWluLmdhaW4ubGluZWFyUmFtcFRvVmFsdWVBdFRpbWUodGFyZ2V0Vm9sLCB0ICsgZmFkZU1zIC8gMTAwMCk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBnYWluLmdhaW4udmFsdWUgPSB0YXJnZXRWb2w7XG4gICAgICB9XG4gICAgICBzb3VyY2Uub25lbmRlZCA9ICgpID0+IHtcbiAgICAgICAgaWYgKGN1cnJlbnRCZ20/LnNvdXJjZSA9PT0gc291cmNlKSB7XG4gICAgICAgICAgY3VycmVudEJnbSA9IG51bGw7XG4gICAgICAgIH1cbiAgICAgIH07XG4gICAgICBzb3VyY2Uuc3RhcnQoKTtcbiAgICAgIGN1cnJlbnRCZ20gPSB7a2V5LCBzb3VyY2UsIGdhaW59O1xuICAgIH0pO1xuICB9XG5cbiAgZnVuY3Rpb24gcGxheUJnbShrZXlPclVybDogc3RyaW5nLCBvcHRzOiBCZ21QbGF5T3B0aW9ucyA9IHt9KTogdm9pZCB7XG4gICAgaWYgKGRpc3Bvc2VkKSByZXR1cm47XG4gICAgaWYgKGN1cnJlbnRCZ20/LmtleSA9PT0ga2V5T3JVcmwgfHwgbG9hZGluZ0JnbUtleSA9PT0ga2V5T3JVcmwpIHJldHVybjtcbiAgICBzdG9wQmdtKG9wdHMuZmFkZU1zID8/IDApO1xuICAgIGNvbnN0IGdlbiA9ICsrYmdtR2VuZXJhdGlvbjtcbiAgICBjb25zdCBhdWRpb0N0eCA9IGVuc3VyZUNvbnRleHQoKTtcbiAgICBpZiAoIWF1ZGlvQ3R4IHx8IGF1ZGlvQ3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgcGVuZGluZ0JnbSA9IHtrZXk6IGtleU9yVXJsLCBvcHRzfTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgc3RhcnRCZ21Ob3coa2V5T3JVcmwsIG9wdHMsIGdlbik7XG4gIH1cblxuICBhc3luYyBmdW5jdGlvbiB1bmxvY2soKTogUHJvbWlzZTx2b2lkPiB7XG4gICAgaWYgKGRpc3Bvc2VkKSByZXR1cm47XG4gICAgY29uc3QgYXVkaW9DdHggPSBlbnN1cmVDb250ZXh0KCk7XG4gICAgaWYgKCFhdWRpb0N0eCkgcmV0dXJuO1xuICAgIGlmIChhdWRpb0N0eC5zdGF0ZSA9PT0gJ3N1c3BlbmRlZCcpIHtcbiAgICAgIHRyeSB7XG4gICAgICAgIGF3YWl0IGF1ZGlvQ3R4LnJlc3VtZSgpO1xuICAgICAgfSBjYXRjaCB7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICB9XG4gICAgaWYgKGF1ZGlvQ3R4LnN0YXRlID09PSAncnVubmluZycpIHtcbiAgICAgIGFib3J0LmFib3J0KCk7XG4gICAgICBpZiAocGVuZGluZ0JnbSAmJiAhZGlzcG9zZWQpIHtcbiAgICAgICAgY29uc3Qge2tleSwgb3B0c30gPSBwZW5kaW5nQmdtO1xuICAgICAgICBwZW5kaW5nQmdtID0gbnVsbDtcbiAgICAgICAgc3RhcnRCZ21Ob3coa2V5LCBvcHRzLCBiZ21HZW5lcmF0aW9uKTtcbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICBjb25zdCBhYm9ydCA9IG5ldyBBYm9ydENvbnRyb2xsZXIoKTtcbiAgY29uc3Qgd2luID0gKGdsb2JhbFRoaXMgYXMge3dpbmRvdz86IFdpbmRvd30pLndpbmRvdztcbiAgaWYgKHdpbj8uYWRkRXZlbnRMaXN0ZW5lcikge1xuICAgIGNvbnN0IG9uR2VzdHVyZSA9ICgpID0+IHtcbiAgICAgIHZvaWQgdW5sb2NrKCk7XG4gICAgfTtcbiAgICB3aW4uYWRkRXZlbnRMaXN0ZW5lcigncG9pbnRlcmRvd24nLCBvbkdlc3R1cmUsIHtzaWduYWw6IGFib3J0LnNpZ25hbH0pO1xuICAgIHdpbi5hZGRFdmVudExpc3RlbmVyKCdrZXlkb3duJywgb25HZXN0dXJlLCB7c2lnbmFsOiBhYm9ydC5zaWduYWx9KTtcbiAgfVxuXG4gIHJldHVybiB7XG4gICAgZ2V0IGNvbnRleHQoKSB7XG4gICAgICByZXR1cm4gY3R4O1xuICAgIH0sXG4gICAgZ2V0IGJnbUdhaW4oKSB7XG4gICAgICByZXR1cm4gYmdtR2FpbjtcbiAgICB9LFxuICAgIGdldCBzZnhHYWluKCkge1xuICAgICAgcmV0dXJuIHNmeEdhaW47XG4gICAgfSxcbiAgICB1bmxvY2ssXG4gICAgYXN5bmMgbG9hZCh0cmFja3MpIHtcbiAgICAgIGlmIChkaXNwb3NlZCkgcmV0dXJuIHtsb2FkZWQ6IFtdLCBmYWlsZWQ6IE9iamVjdC5rZXlzKHRyYWNrcyl9O1xuICAgICAgY29uc3QgbG9hZGVkOiBzdHJpbmdbXSA9IFtdO1xuICAgICAgY29uc3QgZmFpbGVkOiBzdHJpbmdbXSA9IFtdO1xuICAgICAgYXdhaXQgUHJvbWlzZS5hbGwoXG4gICAgICAgIE9iamVjdC5lbnRyaWVzKHRyYWNrcykubWFwKChba2V5LCB1cmxdKSA9PiB7XG4gICAgICAgICAgcmVnaXN0ZXJlZEtleXMuYWRkKGtleSk7XG4gICAgICAgICAgY29uc3QgdGFzayA9IChhc3luYyAoKSA9PiB7XG4gICAgICAgICAgICBjb25zdCBieXRlcyA9IGF3YWl0IGZldGNoQnl0ZXModXJsKTtcbiAgICAgICAgICAgIGlmICghYnl0ZXMgfHwgZGlzcG9zZWQpIHtcbiAgICAgICAgICAgICAgZmFpbGVkLnB1c2goa2V5KTtcbiAgICAgICAgICAgICAgcmV0dXJuO1xuICAgICAgICAgICAgfVxuICAgICAgICAgICAgaWYgKGN0eCkge1xuICAgICAgICAgICAgICB0cnkge1xuICAgICAgICAgICAgICAgIGNvbnN0IGJ1ZiA9IGF3YWl0IGN0eC5kZWNvZGVBdWRpb0RhdGEoYnl0ZXMuc2xpY2UoMCkpO1xuICAgICAgICAgICAgICAgIGlmIChkaXNwb3NlZCkge1xuICAgICAgICAgICAgICAgICAgZmFpbGVkLnB1c2goa2V5KTtcbiAgICAgICAgICAgICAgICAgIHJldHVybjtcbiAgICAgICAgICAgICAgICB9XG4gICAgICAgICAgICAgICAgZGVjb2RlZC5zZXQoa2V5LCBidWYpO1xuICAgICAgICAgICAgICAgIGxvYWRlZC5wdXNoKGtleSk7XG4gICAgICAgICAgICAgICAgcmV0dXJuO1xuICAgICAgICAgICAgICB9IGNhdGNoIHtcbiAgICAgICAgICAgICAgICBmYWlsZWQucHVzaChrZXkpO1xuICAgICAgICAgICAgICAgIHJldHVybjtcbiAgICAgICAgICAgICAgfVxuICAgICAgICAgICAgfVxuICAgICAgICAgICAgcmF3Qnl0ZXMuc2V0KGtleSwgYnl0ZXMpO1xuICAgICAgICAgICAgbG9hZGVkLnB1c2goa2V5KTtcbiAgICAgICAgICB9KSgpO1xuICAgICAgICAgIGNvbnN0IHRyYWNrZWQgPSB0YXNrLmZpbmFsbHkoKCkgPT4ge1xuICAgICAgICAgICAgaWYgKHBlbmRpbmdMb2Fkcy5nZXQoa2V5KSA9PT0gdHJhY2tlZCkge1xuICAgICAgICAgICAgICBwZW5kaW5nTG9hZHMuZGVsZXRlKGtleSk7XG4gICAgICAgICAgICB9XG4gICAgICAgICAgfSk7XG4gICAgICAgICAgcGVuZGluZ0xvYWRzLnNldChrZXksIHRyYWNrZWQpO1xuICAgICAgICAgIHJldHVybiB0cmFja2VkO1xuICAgICAgICB9KSxcbiAgICAgICk7XG4gICAgICByZXR1cm4ge2xvYWRlZCwgZmFpbGVkfTtcbiAgICB9LFxuICAgIHBsYXlCZ20sXG4gICAgc3RvcEJnbSxcbiAgICBwbGF5U2Z4KGtleU9yVXJsLCBvcHRzID0ge30pIHtcbiAgICAgIGlmIChkaXNwb3NlZCB8fCBtdXRlZCkgcmV0dXJuO1xuICAgICAgY29uc3QgYXVkaW9DdHggPSBlbnN1cmVDb250ZXh0KCk7XG4gICAgICBpZiAoIWF1ZGlvQ3R4IHx8IGF1ZGlvQ3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJyB8fCAhc2Z4R2FpbikgcmV0dXJuO1xuICAgICAgY29uc3QgbWluR2FwID0gb3B0cy5taW5HYXBNcyA/PyBkZWZhdWx0U2Z4TWluR2FwTXM7XG4gICAgICBjb25zdCB0ID0gbm93KCk7XG4gICAgICBjb25zdCBwcmV2ID0gbGFzdFNmeEF0LmdldChrZXlPclVybCk7XG4gICAgICBpZiAobWluR2FwID4gMCAmJiBwcmV2ICE9PSB1bmRlZmluZWQgJiYgdCAtIHByZXYgPCBtaW5HYXApIHJldHVybjtcbiAgICAgIGxhc3RTZnhBdC5zZXQoa2V5T3JVcmwsIHQpO1xuXG4gICAgICB2b2lkIHJlc29sdmVCdWZmZXIoa2V5T3JVcmwpLnRoZW4oKGJ1ZmZlcikgPT4ge1xuICAgICAgICBpZiAoZGlzcG9zZWQgfHwgbXV0ZWQgfHwgIWJ1ZmZlciB8fCAhY3R4IHx8ICFzZnhHYWluKSByZXR1cm47XG4gICAgICAgIGNvbnN0IHNvdXJjZSA9IGN0eC5jcmVhdGVCdWZmZXJTb3VyY2UoKTtcbiAgICAgICAgY29uc3QgZ2FpbiA9IGN0eC5jcmVhdGVHYWluKCk7XG4gICAgICAgIHNvdXJjZS5idWZmZXIgPSBidWZmZXI7XG4gICAgICAgIGNvbnN0IGJhc2VSYXRlID0gb3B0cy5yYXRlID8/IDE7XG4gICAgICAgIGNvbnN0IGppdHRlciA9IG9wdHMuaml0dGVyID8/IDA7XG4gICAgICAgIGlmIChzb3VyY2UucGxheWJhY2tSYXRlKSB7XG4gICAgICAgICAgc291cmNlLnBsYXliYWNrUmF0ZS52YWx1ZSA9XG4gICAgICAgICAgICBqaXR0ZXIgPiAwXG4gICAgICAgICAgICAgID8gTWF0aC5tYXgoMC4yNSwgYmFzZVJhdGUgKyAoTWF0aC5yYW5kb20oKSAqIDIgLSAxKSAqIGppdHRlcilcbiAgICAgICAgICAgICAgOiBiYXNlUmF0ZTtcbiAgICAgICAgfVxuICAgICAgICBnYWluLmdhaW4udmFsdWUgPSBjbGFtcDAxKG9wdHMudm9sdW1lID8/IDEpO1xuICAgICAgICBzb3VyY2UuY29ubmVjdChnYWluKTtcbiAgICAgICAgZ2Fpbi5jb25uZWN0KHNmeEdhaW4pO1xuICAgICAgICBzb3VyY2Uuc3RhcnQoKTtcbiAgICAgIH0pO1xuICAgIH0sXG4gICAgc2V0TXV0ZWQobmV4dCkge1xuICAgICAgbXV0ZUV4cGxpY2l0bHlTZXQgPSB0cnVlO1xuICAgICAgbXV0ZWQgPSBCb29sZWFuKG5leHQpO1xuICAgICAgc3luY0dhaW5zKCk7XG4gICAgICBpZiAobXV0ZVN0b3JhZ2VLZXkpIHdyaXRlU2F2ZWRNdXRlKG11dGVTdG9yYWdlS2V5LCBtdXRlZCk7XG4gICAgfSxcbiAgICB0b2dnbGVNdXRlKCkge1xuICAgICAgbXV0ZUV4cGxpY2l0bHlTZXQgPSB0cnVlO1xuICAgICAgbXV0ZWQgPSAhbXV0ZWQ7XG4gICAgICBzeW5jR2FpbnMoKTtcbiAgICAgIGlmIChtdXRlU3RvcmFnZUtleSkgd3JpdGVTYXZlZE11dGUobXV0ZVN0b3JhZ2VLZXksIG11dGVkKTtcbiAgICAgIHJldHVybiBtdXRlZDtcbiAgICB9LFxuICAgIGlzTXV0ZWQ6ICgpID0+IG11dGVkLFxuICAgIHNldEJnbVZvbHVtZSh2b2x1bWUpIHtcbiAgICAgIGJnbVZvbHVtZSA9IGNsYW1wMDEodm9sdW1lKTtcbiAgICAgIHN5bmNHYWlucygpO1xuICAgIH0sXG4gICAgc2V0U2Z4Vm9sdW1lKHZvbHVtZSkge1xuICAgICAgc2Z4Vm9sdW1lID0gY2xhbXAwMSh2b2x1bWUpO1xuICAgICAgc3luY0dhaW5zKCk7XG4gICAgfSxcbiAgICBkaXNwb3NlKCkge1xuICAgICAgZGlzcG9zZWQgPSB0cnVlO1xuICAgICAgc3RvcEJnbSgpO1xuICAgICAgYWJvcnQuYWJvcnQoKTtcbiAgICAgIGNvbnN0IHRvQ2xvc2UgPSBjdHg7XG4gICAgICBjdHggPSBudWxsO1xuICAgICAgbWFzdGVyR2FpbiA9IG51bGw7XG4gICAgICBiZ21HYWluID0gbnVsbDtcbiAgICAgIHNmeEdhaW4gPSBudWxsO1xuICAgICAgdm9pZCB0b0Nsb3NlPy5jbG9zZT8uKCkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH0sXG4gIH07XG59XG4iLCAiaW1wb3J0IHsgY3JlYXRlQXVkaW8sIHR5cGUgQXVkaW9NYW5hZ2VyIH0gZnJvbSAnQHBpbGxvd2ZvcnQvd2ViLWtpdC9hdWRpbyc7XG5cbmNvbnN0IFNGWF9UUkFDS1MgPSB7XG4gIGJnbTogJ2Fzc2V0cy9hdWRpby9iZ21fbG91bmdlLm1wMycsXG4gIGNvaW4xOiAnYXNzZXRzL2F1ZGlvL3NmeF9jb2luX2hpdF8xLndhdicsXG4gIGNvaW4yOiAnYXNzZXRzL2F1ZGlvL3NmeF9jb2luX2hpdF8yLndhdicsXG4gIGNvaW4zOiAnYXNzZXRzL2F1ZGlvL3NmeF9jb2luX2hpdF8zLndhdicsXG4gIHN0cmlrZXIxOiAnYXNzZXRzL2F1ZGlvL3NmeF9zdHJpa2VyX2hpdF8xLndhdicsXG4gIHN0cmlrZXIyOiAnYXNzZXRzL2F1ZGlvL3NmeF9zdHJpa2VyX2hpdF8yLndhdicsXG4gIGZsaWNrOiAnYXNzZXRzL2F1ZGlvL3NmeF9mbGljay53YXYnLFxuICBjdXNoaW9uOiAnYXNzZXRzL2F1ZGlvL3NmeF9jdXNoaW9uLndhdicsXG4gIHBvY2tldDogJ2Fzc2V0cy9hdWRpby9zZnhfcG9ja2V0LndhdicsXG4gIHBvY2tldFF1ZWVuOiAnYXNzZXRzL2F1ZGlvL3NmeF9wb2NrZXRfcXVlZW4ud2F2JyxcbiAgZm91bDogJ2Fzc2V0cy9hdWRpby9zZnhfZm91bC53YXYnLFxuICBjbGljazogJ2Fzc2V0cy9hdWRpby9zZnhfdWlfY2xpY2sud2F2Jyxcbn0gYXMgY29uc3Q7XG5cbi8qKiBNYXhpbXVtIEJHTSBidXMgZ2FpbiBhdCAxMDAlIHNsaWRlciBzbyBsb3VuZ2UgbXVzaWMgc3RheXMgd2FybSBiZW5lYXRoIFNGWCAmIHZvaWNlIGNoYXQuICovXG5jb25zdCBNQVhfQkdNX0dBSU4gPSAwLjI4O1xuY29uc3QgREVGQVVMVF9TRlhfR0FJTiA9IDAuNjtcbmNvbnN0IFZPSUNFX0RVQ0tfRkFDVE9SID0gMC4zODtcblxuZXhwb3J0IGludGVyZmFjZSBBdWRpb0NvbmZpZ1N0YXRlIHtcbiAgc2Z4TXV0ZWQ6IGJvb2xlYW47XG4gIG11c2ljRW5hYmxlZDogYm9vbGVhbjtcbiAgbXVzaWNWb2x1bWU6IG51bWJlcjsgLy8gMC4uMVxufVxuXG5leHBvcnQgY2xhc3MgQ2Fycm9tQXVkaW8ge1xuICBwcml2YXRlIG1ncjogQXVkaW9NYW5hZ2VyO1xuICBwcml2YXRlIGxvYWRlZEtleXMgPSBuZXcgU2V0PHN0cmluZz4oKTtcbiAgcHJpdmF0ZSBiZ21QbGF5aW5nID0gZmFsc2U7XG4gIHByaXZhdGUgaGFzVXNlckdlc3R1cmUgPSBmYWxzZTtcblxuICBwcml2YXRlIHNmeE11dGVkID0gZmFsc2U7XG4gIHByaXZhdGUgbXVzaWNFbmFibGVkID0gdHJ1ZTtcbiAgcHJpdmF0ZSBtdXNpY1ZvbHVtZSA9IDAuNjU7XG4gIHByaXZhdGUgdm9pY2VEdWNrZWQgPSBmYWxzZTtcblxuICBwcml2YXRlIGxhc3RDb2luSGl0TXMgPSAwO1xuICBwcml2YXRlIGxhc3RTdHJpa2VySGl0TXMgPSAwO1xuICBwcml2YXRlIGxhc3RDdXNoaW9uSGl0TXMgPSAwO1xuICBwcml2YXRlIHJlY2VudEhpdFRpbWVzOiBudW1iZXJbXSA9IFtdO1xuICBwcml2YXRlIGNvaW5JZHggPSAwO1xuICBwcml2YXRlIHN0cmlrZXJJZHggPSAwO1xuXG4gIGNvbnN0cnVjdG9yKGluaXRpYWw/OiBQYXJ0aWFsPEF1ZGlvQ29uZmlnU3RhdGU+KSB7XG4gICAgdGhpcy5zZnhNdXRlZCA9IEJvb2xlYW4oaW5pdGlhbD8uc2Z4TXV0ZWQgPz8gZmFsc2UpO1xuICAgIHRoaXMubXVzaWNFbmFibGVkID0gaW5pdGlhbD8ubXVzaWNFbmFibGVkID8/IHRydWU7XG4gICAgdGhpcy5tdXNpY1ZvbHVtZSA9IHRoaXMuY2xhbXAwMShpbml0aWFsPy5tdXNpY1ZvbHVtZSA/PyAwLjY1KTtcblxuICAgIHRoaXMubWdyID0gY3JlYXRlQXVkaW8oe1xuICAgICAgYmdtVm9sdW1lOiB0aGlzLmNvbXB1dGVCZ21HYWluKCksXG4gICAgICBzZnhWb2x1bWU6IHRoaXMuc2Z4TXV0ZWQgPyAwIDogREVGQVVMVF9TRlhfR0FJTixcbiAgICAgIG11dGVkOiBmYWxzZSxcbiAgICAgIGRlZmF1bHRTZnhNaW5HYXBNczogMjgsXG4gICAgfSk7XG5cbiAgICB0aGlzLmJpbmRGaXJzdEdlc3R1cmVVbmxvY2soKTtcbiAgfVxuXG4gIHByaXZhdGUgY2xhbXAwMSh2OiBudW1iZXIpOiBudW1iZXIge1xuICAgIHJldHVybiBOdW1iZXIuaXNGaW5pdGUodikgPyBNYXRoLm1pbigxLCBNYXRoLm1heCgwLCB2KSkgOiAwLjY1O1xuICB9XG5cbiAgcHJpdmF0ZSBjb21wdXRlQmdtR2FpbigpOiBudW1iZXIge1xuICAgIGlmICghdGhpcy5tdXNpY0VuYWJsZWQgfHwgdGhpcy5tdXNpY1ZvbHVtZSA8PSAwKSByZXR1cm4gMDtcbiAgICByZXR1cm4gdGhpcy5tdXNpY1ZvbHVtZSAqIE1BWF9CR01fR0FJTiAqICh0aGlzLnZvaWNlRHVja2VkID8gVk9JQ0VfRFVDS19GQUNUT1IgOiAxKTtcbiAgfVxuXG4gIHByaXZhdGUgc3luY0dhaW5zKHNtb290aCA9IGZhbHNlKTogdm9pZCB7XG4gICAgY29uc3QgYmdtVGFyZ2V0ID0gdGhpcy5jb21wdXRlQmdtR2FpbigpO1xuICAgIGNvbnN0IHNmeFRhcmdldCA9IHRoaXMuc2Z4TXV0ZWQgPyAwIDogREVGQVVMVF9TRlhfR0FJTjtcblxuICAgIHRoaXMubWdyLnNldEJnbVZvbHVtZShiZ21UYXJnZXQpO1xuICAgIHRoaXMubWdyLnNldFNmeFZvbHVtZShzZnhUYXJnZXQpO1xuXG4gICAgaWYgKHNtb290aCAmJiB0aGlzLm1nci5jb250ZXh0ICYmIHRoaXMubWdyLmJnbUdhaW4pIHtcbiAgICAgIHRyeSB7XG4gICAgICAgIGNvbnN0IG5vdyA9IHRoaXMubWdyLmNvbnRleHQuY3VycmVudFRpbWU7XG4gICAgICAgIHRoaXMubWdyLmJnbUdhaW4uZ2Fpbi5jYW5jZWxTY2hlZHVsZWRWYWx1ZXMobm93KTtcbiAgICAgICAgdGhpcy5tZ3IuYmdtR2Fpbi5nYWluLnNldFRhcmdldEF0VGltZShiZ21UYXJnZXQsIG5vdywgMC4wOCk7XG4gICAgICB9IGNhdGNoIHtcbiAgICAgICAgLy8gRmFsbGJhY2sgYWxyZWFkeSBzZXQgdmlhIHNldEJnbVZvbHVtZVxuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgYmluZEZpcnN0R2VzdHVyZVVubG9jaygpOiB2b2lkIHtcbiAgICBpZiAodHlwZW9mIHdpbmRvdyA9PT0gJ3VuZGVmaW5lZCcpIHJldHVybjtcbiAgICBjb25zdCBvbkZpcnN0R2VzdHVyZSA9ICgpID0+IHtcbiAgICAgIHdpbmRvdy5yZW1vdmVFdmVudExpc3RlbmVyKCdwb2ludGVyZG93bicsIG9uRmlyc3RHZXN0dXJlLCB0cnVlKTtcbiAgICAgIHdpbmRvdy5yZW1vdmVFdmVudExpc3RlbmVyKCdrZXlkb3duJywgb25GaXJzdEdlc3R1cmUsIHRydWUpO1xuICAgICAgdGhpcy51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgIH07XG4gICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJkb3duJywgb25GaXJzdEdlc3R1cmUsIHsgY2FwdHVyZTogdHJ1ZSwgcGFzc2l2ZTogdHJ1ZSB9KTtcbiAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcigna2V5ZG93bicsIG9uRmlyc3RHZXN0dXJlLCB7IGNhcHR1cmU6IHRydWUsIHBhc3NpdmU6IHRydWUgfSk7XG4gIH1cblxuICBwdWJsaWMgYXN5bmMgcHJlbG9hZCgpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICB0cnkge1xuICAgICAgY29uc3QgcmVzID0gYXdhaXQgdGhpcy5tZ3IubG9hZChTRlhfVFJBQ0tTKTtcbiAgICAgIGZvciAoY29uc3QgayBvZiByZXMubG9hZGVkKSB7XG4gICAgICAgIHRoaXMubG9hZGVkS2V5cy5hZGQoayk7XG4gICAgICB9XG4gICAgICAvLyBJZiB0aGUgcGxheWVyIGludGVyYWN0ZWQgd2hpbGUgYXNzZXRzIHdlcmUgc3RpbGwgZmV0Y2hpbmcsIHN0YXJ0IEJHTSBub3cuXG4gICAgICBpZiAodGhpcy5oYXNVc2VyR2VzdHVyZSAmJiB0aGlzLm11c2ljRW5hYmxlZCAmJiAhdGhpcy5iZ21QbGF5aW5nKSB7XG4gICAgICAgIHRoaXMuc3RhcnRCZ21JZlJlYWR5KDgwMCk7XG4gICAgICB9XG4gICAgfSBjYXRjaCB7XG4gICAgICAvLyBLZWVwIHNpbGVudCBmYWxsYmFja1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgc3RhcnRCZ21JZlJlYWR5KGZhZGVNczogbnVtYmVyKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmhhc1VzZXJHZXN0dXJlIHx8ICF0aGlzLm11c2ljRW5hYmxlZCB8fCB0aGlzLm11c2ljVm9sdW1lIDw9IDApIHJldHVybjtcbiAgICBpZiAoIXRoaXMubG9hZGVkS2V5cy5oYXMoJ2JnbScpIHx8IHRoaXMuYmdtUGxheWluZykgcmV0dXJuO1xuICAgIHRoaXMuc3luY0dhaW5zKGZhbHNlKTtcbiAgICB0aGlzLm1nci5wbGF5QmdtKCdiZ20nLCB7IGxvb3A6IHRydWUsIHZvbHVtZTogMS4wLCBmYWRlTXMgfSk7XG4gICAgdGhpcy5iZ21QbGF5aW5nID0gdHJ1ZTtcbiAgfVxuXG4gIHB1YmxpYyB1bmxvY2tBbmRTdGFydEJnbSgpOiB2b2lkIHtcbiAgICB0aGlzLmhhc1VzZXJHZXN0dXJlID0gdHJ1ZTtcbiAgICB2b2lkIHRoaXMubWdyLnVubG9jaygpO1xuICAgIHRoaXMuc3RhcnRCZ21JZlJlYWR5KDgwMCk7XG4gIH1cblxuICBwdWJsaWMgYXBwbHlTZXR0aW5ncyhjZmc6IFBhcnRpYWw8QXVkaW9Db25maWdTdGF0ZT4pOiB2b2lkIHtcbiAgICBpZiAodHlwZW9mIGNmZy5zZnhNdXRlZCA9PT0gJ2Jvb2xlYW4nKSB7XG4gICAgICB0aGlzLnNmeE11dGVkID0gY2ZnLnNmeE11dGVkO1xuICAgIH1cbiAgICBpZiAodHlwZW9mIGNmZy5tdXNpY1ZvbHVtZSA9PT0gJ251bWJlcicpIHtcbiAgICAgIHRoaXMubXVzaWNWb2x1bWUgPSB0aGlzLmNsYW1wMDEoY2ZnLm11c2ljVm9sdW1lKTtcbiAgICB9XG4gICAgaWYgKHR5cGVvZiBjZmcubXVzaWNFbmFibGVkID09PSAnYm9vbGVhbicpIHtcbiAgICAgIHRoaXMubXVzaWNFbmFibGVkID0gY2ZnLm11c2ljRW5hYmxlZDtcbiAgICB9XG5cbiAgICB0aGlzLnN5bmNHYWlucyh0cnVlKTtcblxuICAgIGlmICghdGhpcy5tdXNpY0VuYWJsZWQgfHwgdGhpcy5tdXNpY1ZvbHVtZSA8PSAwKSB7XG4gICAgICBpZiAodGhpcy5iZ21QbGF5aW5nKSB7XG4gICAgICAgIHRoaXMubWdyLnN0b3BCZ20oMzAwKTtcbiAgICAgICAgdGhpcy5iZ21QbGF5aW5nID0gZmFsc2U7XG4gICAgICB9XG4gICAgfSBlbHNlIGlmICh0aGlzLmhhc1VzZXJHZXN0dXJlICYmICF0aGlzLmJnbVBsYXlpbmcpIHtcbiAgICAgIHRoaXMuc3RhcnRCZ21JZlJlYWR5KDUwMCk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIGlzU2Z4TXV0ZWQoKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMuc2Z4TXV0ZWQ7XG4gIH1cblxuICBwdWJsaWMgc2V0U2Z4TXV0ZWQobXV0ZWQ6IGJvb2xlYW4pOiB2b2lkIHtcbiAgICB0aGlzLnNmeE11dGVkID0gbXV0ZWQ7XG4gICAgdGhpcy5zeW5jR2FpbnMoZmFsc2UpO1xuICB9XG5cbiAgcHVibGljIHRvZ2dsZVNmeE11dGUoKTogYm9vbGVhbiB7XG4gICAgdGhpcy5zZXRTZnhNdXRlZCghdGhpcy5zZnhNdXRlZCk7XG4gICAgcmV0dXJuIHRoaXMuc2Z4TXV0ZWQ7XG4gIH1cblxuICAvKiogTGVnYWN5IGFsaWFzIGtlcHQgZm9yIGNvbXBhdGliaWxpdHkgXHUyMDE0IGNvbnRyb2xzIFNGWCBtdXRlIGluZGVwZW5kZW50bHkgb2YgTXVzaWMuICovXG4gIHB1YmxpYyBpc011dGVkKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLmlzU2Z4TXV0ZWQoKTtcbiAgfVxuXG4gIHB1YmxpYyBzZXRNdXRlZChtdXRlZDogYm9vbGVhbik6IHZvaWQge1xuICAgIHRoaXMuc2V0U2Z4TXV0ZWQobXV0ZWQpO1xuICB9XG5cbiAgcHVibGljIHRvZ2dsZU11dGUoKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuIHRoaXMudG9nZ2xlU2Z4TXV0ZSgpO1xuICB9XG5cbiAgcHVibGljIGlzTXVzaWNFbmFibGVkKCk6IGJvb2xlYW4ge1xuICAgIHJldHVybiB0aGlzLm11c2ljRW5hYmxlZDtcbiAgfVxuXG4gIHB1YmxpYyBzZXRNdXNpY0VuYWJsZWQoZW5hYmxlZDogYm9vbGVhbik6IHZvaWQge1xuICAgIHRoaXMubXVzaWNFbmFibGVkID0gZW5hYmxlZDtcbiAgICBpZiAoZW5hYmxlZCkge1xuICAgICAgdGhpcy5oYXNVc2VyR2VzdHVyZSA9IHRydWU7XG4gICAgICB2b2lkIHRoaXMubWdyLnVubG9jaygpO1xuICAgICAgdGhpcy5zeW5jR2FpbnModHJ1ZSk7XG4gICAgICBpZiAoIXRoaXMuYmdtUGxheWluZykge1xuICAgICAgICB0aGlzLnN0YXJ0QmdtSWZSZWFkeSg2MDApO1xuICAgICAgfVxuICAgIH0gZWxzZSB7XG4gICAgICB0aGlzLnN5bmNHYWlucyh0cnVlKTtcbiAgICAgIGlmICh0aGlzLmJnbVBsYXlpbmcpIHtcbiAgICAgICAgdGhpcy5tZ3Iuc3RvcEJnbSgzMDApO1xuICAgICAgICB0aGlzLmJnbVBsYXlpbmcgPSBmYWxzZTtcbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICBwdWJsaWMgdG9nZ2xlTXVzaWMoKTogYm9vbGVhbiB7XG4gICAgdGhpcy5zZXRNdXNpY0VuYWJsZWQoIXRoaXMubXVzaWNFbmFibGVkKTtcbiAgICByZXR1cm4gdGhpcy5tdXNpY0VuYWJsZWQ7XG4gIH1cblxuICBwdWJsaWMgZ2V0TXVzaWNWb2x1bWUoKTogbnVtYmVyIHtcbiAgICByZXR1cm4gdGhpcy5tdXNpY1ZvbHVtZTtcbiAgfVxuXG4gIHB1YmxpYyBzZXRNdXNpY1ZvbHVtZSh2b2x1bWUwMTogbnVtYmVyKTogdm9pZCB7XG4gICAgdGhpcy5tdXNpY1ZvbHVtZSA9IHRoaXMuY2xhbXAwMSh2b2x1bWUwMSk7XG4gICAgaWYgKHRoaXMubXVzaWNWb2x1bWUgPiAwICYmICF0aGlzLm11c2ljRW5hYmxlZCkge1xuICAgICAgdGhpcy5tdXNpY0VuYWJsZWQgPSB0cnVlO1xuICAgIH1cbiAgICB0aGlzLnN5bmNHYWlucyh0cnVlKTtcbiAgICBpZiAodGhpcy5tdXNpY0VuYWJsZWQgJiYgdGhpcy5tdXNpY1ZvbHVtZSA+IDAgJiYgdGhpcy5oYXNVc2VyR2VzdHVyZSAmJiAhdGhpcy5iZ21QbGF5aW5nKSB7XG4gICAgICB0aGlzLnN0YXJ0QmdtSWZSZWFkeSg0MDApO1xuICAgIH0gZWxzZSBpZiAodGhpcy5tdXNpY1ZvbHVtZSA8PSAwICYmIHRoaXMuYmdtUGxheWluZykge1xuICAgICAgdGhpcy5tZ3Iuc3RvcEJnbSgyMDApO1xuICAgICAgdGhpcy5iZ21QbGF5aW5nID0gZmFsc2U7XG4gICAgfVxuICB9XG5cbiAgLyoqIEdlbnRseSBkdWNrcyBsb3VuZ2UgbXVzaWMgd2hpbGUgV2ViUlRDIHZvaWNlIGNoYXQgaXMgYWN0aXZlIHNvIHZvaWNlcyBzdGF5IGNyeXN0YWwgY2xlYXIuICovXG4gIHB1YmxpYyBzZXRWb2ljZUR1Y2tpbmcoZHVja2VkOiBib29sZWFuKTogdm9pZCB7XG4gICAgaWYgKHRoaXMudm9pY2VEdWNrZWQgPT09IGR1Y2tlZCkgcmV0dXJuO1xuICAgIHRoaXMudm9pY2VEdWNrZWQgPSBkdWNrZWQ7XG4gICAgdGhpcy5zeW5jR2FpbnModHJ1ZSk7XG4gIH1cblxuICBwcml2YXRlIHZpYnJhdGUocGF0dGVybjogbnVtYmVyIHwgbnVtYmVyW10pOiB2b2lkIHtcbiAgICBpZiAodGhpcy5zZnhNdXRlZCkgcmV0dXJuO1xuICAgIHRyeSB7XG4gICAgICBpZiAodHlwZW9mIG5hdmlnYXRvciAhPT0gJ3VuZGVmaW5lZCcgJiYgdHlwZW9mIG5hdmlnYXRvci52aWJyYXRlID09PSAnZnVuY3Rpb24nKSB7XG4gICAgICAgIG5hdmlnYXRvci52aWJyYXRlKHBhdHRlcm4pO1xuICAgICAgfVxuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gSWdub3JlIG9uIHVuc3VwcG9ydGVkIGJyb3dzZXJzXG4gICAgfVxuICB9XG5cbiAgLyoqIFN1YnRsZSBjcmlzcCBhY3J5bGljIHN0cmlrZXIgZmxpY2sgKyBib3JpYy1wb3dkZXIgYm9hcmQgZ2xpZGUgKi9cbiAgcHVibGljIHBsYXlGbGljayhwb3dlcjAxOiBudW1iZXIpOiB2b2lkIHtcbiAgICBjb25zdCBwID0gTWF0aC5tYXgoMC4xNiwgTWF0aC5taW4oMSwgcG93ZXIwMSkpO1xuICAgIGlmIChwID4gMC41NSkgdGhpcy52aWJyYXRlKDcpO1xuICAgIGlmICh0aGlzLnNmeE11dGVkIHx8ICF0aGlzLmxvYWRlZEtleXMuaGFzKCdmbGljaycpKSByZXR1cm47XG5cbiAgICB0aGlzLm1nci5wbGF5U2Z4KCdmbGljaycsIHtcbiAgICAgIHZvbHVtZTogMC4xNiArIHAgKiAwLjI4LFxuICAgICAgcmF0ZTogMC45NCArIHAgKiAwLjEyLFxuICAgICAgaml0dGVyOiAwLjAzLFxuICAgICAgbWluR2FwTXM6IDQ1LFxuICAgIH0pO1xuICB9XG5cbiAgLyoqIFNvZnQsIHBsZWFzYW50IGhhcmR3b29kIGNvaW4tY29pbiAmIHN0cmlrZXItY29pbiBjbGFjayB3aXRoIGJyZWFrLXNob3QgYnVyc3QgYXR0ZW51YXRpb24gKi9cbiAgcHVibGljIHBsYXlDb2luSGl0KHNwZWVkOiBudW1iZXIsIGlzU3RyaWtlcjogYm9vbGVhbik6IHZvaWQge1xuICAgIGlmIChzcGVlZCA8IDAuMDgpIHJldHVybjtcbiAgICBjb25zdCBub3dNcyA9IHBlcmZvcm1hbmNlLm5vdygpO1xuXG4gICAgaWYgKGlzU3RyaWtlcikge1xuICAgICAgaWYgKG5vd01zIC0gdGhpcy5sYXN0U3RyaWtlckhpdE1zIDwgMzApIHJldHVybjtcbiAgICAgIHRoaXMubGFzdFN0cmlrZXJIaXRNcyA9IG5vd01zO1xuICAgIH0gZWxzZSB7XG4gICAgICBpZiAobm93TXMgLSB0aGlzLmxhc3RDb2luSGl0TXMgPCA0MCkgcmV0dXJuO1xuICAgICAgdGhpcy5sYXN0Q29pbkhpdE1zID0gbm93TXM7XG4gICAgfVxuXG4gICAgLy8gVHJhY2sgcmFwaWQtZmlyZSBjb2xsaXNpb24gYnVyc3RzIChlLmcuIGJyZWFrIHNob3RzKSBhbmQgc21vb3RobHkgYXR0ZW51YXRlIG92ZXJsYXBwaW5nIGNsYWNrc1xuICAgIHdoaWxlICh0aGlzLnJlY2VudEhpdFRpbWVzLmxlbmd0aCA+IDAgJiYgbm93TXMgLSB0aGlzLnJlY2VudEhpdFRpbWVzWzBdID4gMjAwKSB7XG4gICAgICB0aGlzLnJlY2VudEhpdFRpbWVzLnNoaWZ0KCk7XG4gICAgfVxuICAgIGNvbnN0IGJ1cnN0Q291bnQgPSB0aGlzLnJlY2VudEhpdFRpbWVzLmxlbmd0aDtcbiAgICBpZiAoYnVyc3RDb3VudCA+PSA1ICYmICFpc1N0cmlrZXIpIHJldHVybjsgLy8gQ2FwIHNpbXVsdGFuZW91cyBicmVhayBjbGFja3NcbiAgICB0aGlzLnJlY2VudEhpdFRpbWVzLnB1c2gobm93TXMpO1xuICAgIGNvbnN0IGJ1cnN0QXR0ZW4gPSAxIC8gKDEgKyBidXJzdENvdW50ICogMC40NSk7XG5cbiAgICBjb25zdCBpbnRlbnNpdHkgPSBNYXRoLm1heCgwLjEsIE1hdGgubWluKDEsIHNwZWVkIC8gMS41NSkpO1xuICAgIGlmIChpc1N0cmlrZXIgJiYgaW50ZW5zaXR5ID4gMC42KSB0aGlzLnZpYnJhdGUoOCk7XG4gICAgaWYgKHRoaXMuc2Z4TXV0ZWQpIHJldHVybjtcblxuICAgIGlmIChpc1N0cmlrZXIpIHtcbiAgICAgIGNvbnN0IGtleSA9IHRoaXMuc3RyaWtlcklkeCsrICUgMiA9PT0gMCA/ICdzdHJpa2VyMScgOiAnc3RyaWtlcjInO1xuICAgICAgaWYgKCF0aGlzLmxvYWRlZEtleXMuaGFzKGtleSkpIHJldHVybjtcbiAgICAgIHRoaXMubWdyLnBsYXlTZngoa2V5LCB7XG4gICAgICAgIHZvbHVtZTogKDAuMTQgKyBNYXRoLnBvdyhpbnRlbnNpdHksIDAuOSkgKiAwLjM0KSAqIGJ1cnN0QXR0ZW4sXG4gICAgICAgIHJhdGU6IDAuOTQgKyBpbnRlbnNpdHkgKiAwLjEsXG4gICAgICAgIGppdHRlcjogMC4wNCxcbiAgICAgICAgbWluR2FwTXM6IDMwLFxuICAgICAgfSk7XG4gICAgfSBlbHNlIHtcbiAgICAgIGNvbnN0IGtleXMgPSBbJ2NvaW4xJywgJ2NvaW4yJywgJ2NvaW4zJ10gYXMgY29uc3Q7XG4gICAgICBjb25zdCBrZXkgPSBrZXlzW3RoaXMuY29pbklkeCsrICUga2V5cy5sZW5ndGhdO1xuICAgICAgaWYgKCF0aGlzLmxvYWRlZEtleXMuaGFzKGtleSkpIHJldHVybjtcbiAgICAgIHRoaXMubWdyLnBsYXlTZngoa2V5LCB7XG4gICAgICAgIHZvbHVtZTogKDAuMSArIE1hdGgucG93KGludGVuc2l0eSwgMC45MikgKiAwLjI4KSAqIGJ1cnN0QXR0ZW4sXG4gICAgICAgIHJhdGU6IDAuOTMgKyBpbnRlbnNpdHkgKiAwLjEyLFxuICAgICAgICBqaXR0ZXI6IDAuMDUsXG4gICAgICAgIG1pbkdhcE1zOiA0MCxcbiAgICAgIH0pO1xuICAgIH1cbiAgfVxuXG4gIC8qKiBTb2Z0IGhhcmR3b29kIHNpZGUtcmFpbCBjdXNoaW9uIHRob2NrICovXG4gIHB1YmxpYyBwbGF5Q3VzaGlvbkhpdChzcGVlZDogbnVtYmVyKTogdm9pZCB7XG4gICAgaWYgKHNwZWVkIDwgMC4xKSByZXR1cm47XG4gICAgY29uc3Qgbm93TXMgPSBwZXJmb3JtYW5jZS5ub3coKTtcbiAgICBpZiAobm93TXMgLSB0aGlzLmxhc3RDdXNoaW9uSGl0TXMgPCA0NCkgcmV0dXJuO1xuICAgIHRoaXMubGFzdEN1c2hpb25IaXRNcyA9IG5vd01zO1xuXG4gICAgaWYgKHRoaXMuc2Z4TXV0ZWQgfHwgIXRoaXMubG9hZGVkS2V5cy5oYXMoJ2N1c2hpb24nKSkgcmV0dXJuO1xuICAgIGNvbnN0IGludGVuc2l0eSA9IE1hdGgubWF4KDAuMTIsIE1hdGgubWluKDEsIHNwZWVkIC8gMS40NSkpO1xuXG4gICAgdGhpcy5tZ3IucGxheVNmeCgnY3VzaGlvbicsIHtcbiAgICAgIHZvbHVtZTogMC4xMiArIGludGVuc2l0eSAqIDAuMjgsXG4gICAgICByYXRlOiAwLjk0ICsgaW50ZW5zaXR5ICogMC4xLFxuICAgICAgaml0dGVyOiAwLjA0LFxuICAgICAgbWluR2FwTXM6IDQ0LFxuICAgIH0pO1xuICB9XG5cbiAgLyoqIENsZWFuIHdvb2RlbiByaW0gdGljayArIG1lc2ggcG9ja2V0IGRyb3AgKi9cbiAgcHVibGljIHBsYXlQb2NrZXQoa2luZDogJ3doaXRlJyB8ICdibGFjaycgfCAncXVlZW4nIHwgJ3N0cmlrZXInKTogdm9pZCB7XG4gICAgaWYgKGtpbmQgPT09ICdxdWVlbicpIHRoaXMudmlicmF0ZShbMTIsIDIwLCAxNF0pO1xuICAgIGVsc2UgaWYgKGtpbmQgPT09ICdzdHJpa2VyJykgdGhpcy52aWJyYXRlKFsxNiwgMTgsIDE2XSk7XG4gICAgZWxzZSB0aGlzLnZpYnJhdGUoOCk7XG5cbiAgICBpZiAodGhpcy5zZnhNdXRlZCkgcmV0dXJuO1xuXG4gICAgaWYgKGtpbmQgPT09ICdzdHJpa2VyJykge1xuICAgICAgaWYgKHRoaXMubG9hZGVkS2V5cy5oYXMoJ2ZvdWwnKSkge1xuICAgICAgICB0aGlzLm1nci5wbGF5U2Z4KCdmb3VsJywgeyB2b2x1bWU6IDAuNDgsIHJhdGU6IDEuMCwgbWluR2FwTXM6IDUwIH0pO1xuICAgICAgfVxuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmIChraW5kID09PSAncXVlZW4nKSB7XG4gICAgICBpZiAodGhpcy5sb2FkZWRLZXlzLmhhcygncG9ja2V0UXVlZW4nKSkge1xuICAgICAgICB0aGlzLm1nci5wbGF5U2Z4KCdwb2NrZXRRdWVlbicsIHsgdm9sdW1lOiAwLjU4LCByYXRlOiAxLjAsIG1pbkdhcE1zOiA1MCB9KTtcbiAgICAgIH1cbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBpZiAodGhpcy5sb2FkZWRLZXlzLmhhcygncG9ja2V0JykpIHtcbiAgICAgIHRoaXMubWdyLnBsYXlTZngoJ3BvY2tldCcsIHtcbiAgICAgICAgdm9sdW1lOiAwLjUyLFxuICAgICAgICByYXRlOiAwLjk3ICsgTWF0aC5yYW5kb20oKSAqIDAuMDYsXG4gICAgICAgIG1pbkdhcE1zOiAzNSxcbiAgICAgIH0pO1xuICAgIH1cbiAgfVxuXG4gIC8qKiBTdWJ0bGUgd2FybSB3b29kZW4gY2xpY2sgZm9yIHR1cm4gc3dpdGNoICovXG4gIHB1YmxpYyBwbGF5VHVyblN3aXRjaCgpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5zZnhNdXRlZCB8fCAhdGhpcy5sb2FkZWRLZXlzLmhhcygnY2xpY2snKSkgcmV0dXJuO1xuICAgIHRoaXMubWdyLnBsYXlTZngoJ2NsaWNrJywgeyB2b2x1bWU6IDAuMzQsIHJhdGU6IDEuMTUsIG1pbkdhcE1zOiA2MCB9KTtcbiAgfVxuXG4gIC8qKiBTb2Z0IHBvcCBmb3IgaW5jb21pbmcvb3V0Z29pbmcgcXVpY2sgY2hhdCAqL1xuICBwdWJsaWMgcGxheUNoYXRQb3AoKTogdm9pZCB7XG4gICAgaWYgKHRoaXMuc2Z4TXV0ZWQgfHwgIXRoaXMubG9hZGVkS2V5cy5oYXMoJ2NsaWNrJykpIHJldHVybjtcbiAgICB0aGlzLm1nci5wbGF5U2Z4KCdjbGljaycsIHsgdm9sdW1lOiAwLjQsIHJhdGU6IDEuMzIsIG1pbkdhcE1zOiA1MCB9KTtcbiAgfVxuXG4gIC8qKiBDZWxlYnJhdG9yeSB3YXJtIGtvdG8tYmVsbCBjaG9yZCBvbiB2aWN0b3J5IG9yIHNob3AgcHVyY2hhc2UgKi9cbiAgcHVibGljIHBsYXlWaWN0b3J5KCk6IHZvaWQge1xuICAgIHRoaXMudmlicmF0ZShbMTQsIDI0LCAxNCwgMjQsIDMwXSk7XG4gICAgaWYgKHRoaXMuc2Z4TXV0ZWQpIHJldHVybjtcbiAgICBjb25zdCBjdHggPSB0aGlzLm1nci5jb250ZXh0O1xuICAgIGNvbnN0IG91dCA9IHRoaXMubWdyLnNmeEdhaW47XG4gICAgaWYgKCFjdHggfHwgIW91dCB8fCBjdHguc3RhdGUgIT09ICdydW5uaW5nJykgcmV0dXJuO1xuXG4gICAgY29uc3Qgbm93ID0gY3R4LmN1cnJlbnRUaW1lO1xuICAgIGNvbnN0IG5vdGVzID0gWzUyMy4yNSwgNjU5LjI1LCA3ODMuOTksIDEwNDYuNSwgMTMxOC41XTtcbiAgICBub3Rlcy5mb3JFYWNoKChmcmVxLCBpKSA9PiB7XG4gICAgICBjb25zdCB0ID0gbm93ICsgaSAqIDAuMDc1O1xuICAgICAgY29uc3Qgb3NjID0gY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICAgIG9zYy50eXBlID0gJ3RyaWFuZ2xlJztcbiAgICAgIG9zYy5mcmVxdWVuY3kuc2V0VmFsdWVBdFRpbWUoZnJlcSwgdCk7XG5cbiAgICAgIGNvbnN0IGcgPSBjdHguY3JlYXRlR2FpbigpO1xuICAgICAgZy5nYWluLnNldFZhbHVlQXRUaW1lKDAuMDAwMSwgdCk7XG4gICAgICBnLmdhaW4ubGluZWFyUmFtcFRvVmFsdWVBdFRpbWUoMC4xNCwgdCArIDAuMDA2KTtcbiAgICAgIGcuZ2Fpbi5leHBvbmVudGlhbFJhbXBUb1ZhbHVlQXRUaW1lKDAuMDAwMSwgdCArIDAuNTIpO1xuXG4gICAgICBvc2MuY29ubmVjdChnKS5jb25uZWN0KG91dCk7XG4gICAgICBvc2Muc3RhcnQodCk7XG4gICAgICBvc2Muc3RvcCh0ICsgMC41NCk7XG4gICAgfSk7XG4gIH1cblxuICAvKiogR2VudGxlIGRlc2NlbmRpbmcgbWlub3IgY2FkZW5jZSBvbiBtYXRjaCBkZWZlYXQgKi9cbiAgcHVibGljIHBsYXlEZWZlYXQoKTogdm9pZCB7XG4gICAgdGhpcy52aWJyYXRlKFsyMiwgMzUsIDM2XSk7XG4gICAgaWYgKHRoaXMuc2Z4TXV0ZWQpIHJldHVybjtcbiAgICBpZiAodGhpcy5sb2FkZWRLZXlzLmhhcygnZm91bCcpKSB7XG4gICAgICB0aGlzLm1nci5wbGF5U2Z4KCdmb3VsJywgeyB2b2x1bWU6IDAuNDIsIHJhdGU6IDAuOSwgbWluR2FwTXM6IDUwIH0pO1xuICAgIH1cbiAgICBjb25zdCBjdHggPSB0aGlzLm1nci5jb250ZXh0O1xuICAgIGNvbnN0IG91dCA9IHRoaXMubWdyLnNmeEdhaW47XG4gICAgaWYgKCFjdHggfHwgIW91dCB8fCBjdHguc3RhdGUgIT09ICdydW5uaW5nJykgcmV0dXJuO1xuXG4gICAgY29uc3Qgbm93ID0gY3R4LmN1cnJlbnRUaW1lO1xuICAgIGNvbnN0IG5vdGVzID0gWzQ0MCwgMzkyLCAzNDkuMjMsIDI5My42Nl07XG4gICAgbm90ZXMuZm9yRWFjaCgoZnJlcSwgaSkgPT4ge1xuICAgICAgY29uc3QgdCA9IG5vdyArIGkgKiAwLjExO1xuICAgICAgY29uc3Qgb3NjID0gY3R4LmNyZWF0ZU9zY2lsbGF0b3IoKTtcbiAgICAgIG9zYy50eXBlID0gJ3RyaWFuZ2xlJztcbiAgICAgIG9zYy5mcmVxdWVuY3kuc2V0VmFsdWVBdFRpbWUoZnJlcSwgdCk7XG5cbiAgICAgIGNvbnN0IGcgPSBjdHguY3JlYXRlR2FpbigpO1xuICAgICAgZy5nYWluLnNldFZhbHVlQXRUaW1lKDAuMDAwMSwgdCk7XG4gICAgICBnLmdhaW4ubGluZWFyUmFtcFRvVmFsdWVBdFRpbWUoMC4xMiwgdCArIDAuMDEpO1xuICAgICAgZy5nYWluLmV4cG9uZW50aWFsUmFtcFRvVmFsdWVBdFRpbWUoMC4wMDAxLCB0ICsgMC40OCk7XG5cbiAgICAgIG9zYy5jb25uZWN0KGcpLmNvbm5lY3Qob3V0KTtcbiAgICAgIG9zYy5zdGFydCh0KTtcbiAgICAgIG9zYy5zdG9wKHQgKyAwLjUpO1xuICAgIH0pO1xuICB9XG5cbiAgLyoqIFNvZnQgdGFjdGlsZSB3b29kZW4gYmVhZCBVSSBjbGljayAqL1xuICBwdWJsaWMgcGxheUNsaWNrKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnNmeE11dGVkIHx8ICF0aGlzLmxvYWRlZEtleXMuaGFzKCdjbGljaycpKSByZXR1cm47XG4gICAgdGhpcy5tZ3IucGxheVNmeCgnY2xpY2snLCB7IHZvbHVtZTogMC4zOCwgcmF0ZTogMS4wLCBqaXR0ZXI6IDAuMDQsIG1pbkdhcE1zOiAzMCB9KTtcbiAgfVxufVxuIiwgImltcG9ydCB7IENvaW5TZXRJZCwgU3RyaWtlclNraW4gfSBmcm9tICcuL3R5cGVzJztcblxuZXhwb3J0IHR5cGUgUmFyaXR5ID0gJ0NsYXNzaWMnIHwgJ1JhcmUnIHwgJ0VwaWMnIHwgJ0xlZ2VuZGFyeSc7XG5cbmV4cG9ydCBpbnRlcmZhY2UgU3RyaWtlckRlZmluaXRpb24ge1xuICBpZDogU3RyaWtlclNraW47XG4gIG5hbWU6IHN0cmluZztcbiAgdGhlbWU6IHN0cmluZztcbiAgcmFyaXR5OiBSYXJpdHk7XG4gIGN1cnJlbmN5OiAnY29pbnMnIHwgJ2dlbXMnO1xuICBwcmljZTogbnVtYmVyO1xuICAvKiogR2FtZXBsYXkgZmxhaXIgc3RhdHMgKDEuLjUpICovXG4gIHN0YXRzOiB7XG4gICAgcG93ZXI6IG51bWJlcjtcbiAgICBhaW06IG51bWJlcjtcbiAgICBzcGluOiBudW1iZXI7XG4gIH07XG4gIC8qKiBTdWJ0bGUsIGZhaXIgZ2FtZXBsYXkgbXVsdGlwbGllcnMgKi9cbiAgcG93ZXJNdWx0OiBudW1iZXI7IC8vIDEuMDAgLi4gMS4wNlxuICBhaW1NdWx0OiBudW1iZXI7IC8vIDEuMDAgLi4gMS4xMlxuICBzcGluTXVsdDogbnVtYmVyOyAvLyAxLjAwIC4uIDEuMjVcbiAgcGVya0xhYmVsOiBzdHJpbmc7XG4gIG1vdGlmOiAnc2FrdXJhJyB8ICdjcnlzdGFsJyB8ICdsb3R1cycgfCAnY3Jvd24nIHwgJ2N5YmVyJyB8ICdjcmVzY2VudCcgfCAncGhvZW5peCc7XG4gIHBhbGV0dGU6IHtcbiAgICBjMDogc3RyaW5nO1xuICAgIGMxOiBzdHJpbmc7XG4gICAgYzI6IHN0cmluZztcbiAgICByaW06IHN0cmluZztcbiAgICBhY2NlbnQ6IHN0cmluZztcbiAgICBkb3Q6IHN0cmluZztcbiAgICBnbG93OiBzdHJpbmc7XG4gICAgdHJhaWw6IHN0cmluZ1tdO1xuICB9O1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIENvaW5TZXREZWZpbml0aW9uIHtcbiAgaWQ6IENvaW5TZXRJZDtcbiAgbmFtZTogc3RyaW5nO1xuICB0aGVtZTogc3RyaW5nO1xuICByYXJpdHk6IFJhcml0eTtcbiAgY3VycmVuY3k6ICdjb2lucycgfCAnZ2Vtcyc7XG4gIHByaWNlOiBudW1iZXI7XG4gIG1vdGlmOiAnc2FrdXJhJyB8ICdyb3lhbCcgfCAnamFkZScgfCAnbmVvbicgfCAncXVhcnR6JyB8ICdjZWxlc3RpYWwnO1xuICBsaWdodDoge1xuICAgIGMwOiBzdHJpbmc7XG4gICAgYzE6IHN0cmluZztcbiAgICBjMjogc3RyaW5nO1xuICAgIGMzOiBzdHJpbmc7XG4gICAgcmltOiBzdHJpbmc7XG4gICAgZGV0YWlsOiBzdHJpbmc7XG4gICAgYWNjZW50OiBzdHJpbmc7XG4gICAgc3BlY3VsYXI6IHN0cmluZztcbiAgfTtcbiAgZGFyazoge1xuICAgIGMwOiBzdHJpbmc7XG4gICAgYzE6IHN0cmluZztcbiAgICBjMjogc3RyaW5nO1xuICAgIGMzOiBzdHJpbmc7XG4gICAgcmltOiBzdHJpbmc7XG4gICAgcmluZ0Rhcms6IHN0cmluZztcbiAgICByaW5nTGlnaHQ6IHN0cmluZztcbiAgICBzcGVjdWxhcjogc3RyaW5nO1xuICB9O1xuICBxdWVlbjoge1xuICAgIGMwOiBzdHJpbmc7XG4gICAgYzE6IHN0cmluZztcbiAgICBjMjogc3RyaW5nO1xuICAgIGMzOiBzdHJpbmc7XG4gICAgcmltOiBzdHJpbmc7XG4gICAgcmluZzogc3RyaW5nO1xuICAgIGVtYmxlbVRvcDogc3RyaW5nO1xuICAgIGVtYmxlbU1pZDogc3RyaW5nO1xuICAgIGVtYmxlbUJvdDogc3RyaW5nO1xuICAgIGVtYmxlbVN0cm9rZTogc3RyaW5nO1xuICB9O1xufVxuXG5leHBvcnQgY29uc3QgU1RSSUtFUl9DQVRBTE9HOiBTdHJpa2VyRGVmaW5pdGlvbltdID0gW1xuICB7XG4gICAgaWQ6ICdzYWt1cmEtcGVhcmwnLFxuICAgIG5hbWU6ICdTYWt1cmEgUGVhcmwnLFxuICAgIHRoZW1lOiAnQmxvc3NvbSBJdm9yeSAmIFJvc2UgR29sZCcsXG4gICAgcmFyaXR5OiAnQ2xhc3NpYycsXG4gICAgY3VycmVuY3k6ICdjb2lucycsXG4gICAgcHJpY2U6IDAsXG4gICAgc3RhdHM6IHsgcG93ZXI6IDMsIGFpbTogMywgc3BpbjogMyB9LFxuICAgIHBvd2VyTXVsdDogMS4wLFxuICAgIGFpbU11bHQ6IDEuMCxcbiAgICBzcGluTXVsdDogMS4wLFxuICAgIHBlcmtMYWJlbDogJ0JhbGFuY2VkIENsYXNzaWMgXHUyMDIyIFNha3VyYSBQZXRhbCBUcmFpbCcsXG4gICAgbW90aWY6ICdzYWt1cmEnLFxuICAgIHBhbGV0dGU6IHtcbiAgICAgIGMwOiAnI2ZmZjZmOCcsXG4gICAgICBjMTogJyNmZmQwZGQnLFxuICAgICAgYzI6ICcjZTk5ZWI0JyxcbiAgICAgIHJpbTogJyNkOTlhNmMnLFxuICAgICAgYWNjZW50OiAnI2Y3ZDU4YicsXG4gICAgICBkb3Q6ICcjZmZmZmZmJyxcbiAgICAgIGdsb3c6ICdyZ2JhKDI1NSwgMTk2LCAyMTQsIDAuNTgpJyxcbiAgICAgIHRyYWlsOiBbJyNmZmQxZGMnLCAnI2ZmZjZmOCcsICcjZjdkNThiJ10sXG4gICAgfSxcbiAgfSxcbiAge1xuICAgIGlkOiAncm9zZS1xdWFydHonLFxuICAgIG5hbWU6ICdSb3NlIFF1YXJ0eicsXG4gICAgdGhlbWU6ICdDcnlzdGFsbGluZSBCbHVzaCAmIENvcHBlcicsXG4gICAgcmFyaXR5OiAnUmFyZScsXG4gICAgY3VycmVuY3k6ICdjb2lucycsXG4gICAgcHJpY2U6IDI1MDAsXG4gICAgc3RhdHM6IHsgcG93ZXI6IDMsIGFpbTogNCwgc3BpbjogMyB9LFxuICAgIHBvd2VyTXVsdDogMS4wMSxcbiAgICBhaW1NdWx0OiAxLjA2LFxuICAgIHNwaW5NdWx0OiAxLjA1LFxuICAgIHBlcmtMYWJlbDogJys2JSBBaW0gR3VpZGUgXHUyMDIyIFJvc2UgQ3J5c3RhbCBTaGltbWVyJyxcbiAgICBtb3RpZjogJ2NyeXN0YWwnLFxuICAgIHBhbGV0dGU6IHtcbiAgICAgIGMwOiAnI2ZmZjJmNycsXG4gICAgICBjMTogJyNmOGI0Y2YnLFxuICAgICAgYzI6ICcjZDk2YzlhJyxcbiAgICAgIHJpbTogJyNiNjViN2QnLFxuICAgICAgYWNjZW50OiAnI2ZmZTNlZScsXG4gICAgICBkb3Q6ICcjZmZmN2ZhJyxcbiAgICAgIGdsb3c6ICdyZ2JhKDI0NCwgMTM0LCAxNzgsIDAuNiknLFxuICAgICAgdHJhaWw6IFsnI2ZmYjZkNScsICcjZmZlM2VlJywgJyNlODdjYTgnXSxcbiAgICB9LFxuICB9LFxuICB7XG4gICAgaWQ6ICdqYWRlLWRyYWdvbicsXG4gICAgbmFtZTogJ0phZGUgTG90dXMnLFxuICAgIHRoZW1lOiAnSW1wZXJpYWwgRW1lcmFsZCAmIEdvbGQnLFxuICAgIHJhcml0eTogJ1JhcmUnLFxuICAgIGN1cnJlbmN5OiAnY29pbnMnLFxuICAgIHByaWNlOiA2MDAwLFxuICAgIHN0YXRzOiB7IHBvd2VyOiA0LCBhaW06IDMsIHNwaW46IDQgfSxcbiAgICBwb3dlck11bHQ6IDEuMDMsXG4gICAgYWltTXVsdDogMS4wMyxcbiAgICBzcGluTXVsdDogMS4xMixcbiAgICBwZXJrTGFiZWw6ICcrMyUgUG93ZXIgXHUyMDIyIEVtZXJhbGQgTWlzdCBUcmFpbCcsXG4gICAgbW90aWY6ICdsb3R1cycsXG4gICAgcGFsZXR0ZToge1xuICAgICAgYzA6ICcjZThmZmY1JyxcbiAgICAgIGMxOiAnIzdkZDhiMicsXG4gICAgICBjMjogJyMyZDhiNmEnLFxuICAgICAgcmltOiAnI2Q0YTg0ZScsXG4gICAgICBhY2NlbnQ6ICcjZjdkZjk0JyxcbiAgICAgIGRvdDogJyNlNmZmZjQnLFxuICAgICAgZ2xvdzogJ3JnYmEoMTAyLCAyMTYsIDE2OCwgMC41OCknLFxuICAgICAgdHJhaWw6IFsnIzdlZThiZScsICcjZDhmZmVmJywgJyNmNWQ0N2EnXSxcbiAgICB9LFxuICB9LFxuICB7XG4gICAgaWQ6ICdyb3lhbC1nb2xkJyxcbiAgICBuYW1lOiAnUm95YWwgR29sZCcsXG4gICAgdGhlbWU6ICcyNEsgU292ZXJlaWduIE1lZGFsbGlvbicsXG4gICAgcmFyaXR5OiAnRXBpYycsXG4gICAgY3VycmVuY3k6ICdjb2lucycsXG4gICAgcHJpY2U6IDEyMDAwLFxuICAgIHN0YXRzOiB7IHBvd2VyOiA1LCBhaW06IDMsIHNwaW46IDMgfSxcbiAgICBwb3dlck11bHQ6IDEuMDUsXG4gICAgYWltTXVsdDogMS4wNCxcbiAgICBzcGluTXVsdDogMS4wOCxcbiAgICBwZXJrTGFiZWw6ICcrNSUgQnJlYWsgUG93ZXIgXHUyMDIyIEdvbGRlbiBTdGFyZHVzdCcsXG4gICAgbW90aWY6ICdjcm93bicsXG4gICAgcGFsZXR0ZToge1xuICAgICAgYzA6ICcjZmZmYmU2JyxcbiAgICAgIGMxOiAnI2ZmZDk3OCcsXG4gICAgICBjMjogJyNkODk2MjgnLFxuICAgICAgcmltOiAnIzljNjIxMicsXG4gICAgICBhY2NlbnQ6ICcjZmZmMmIyJyxcbiAgICAgIGRvdDogJyNlNjM5NTYnLFxuICAgICAgZ2xvdzogJ3JnYmEoMjU1LCAyMTAsIDk2LCAwLjY1KScsXG4gICAgICB0cmFpbDogWycjZmZlMzg4JywgJyNmZmY4ZDQnLCAnI2YyYTkzYiddLFxuICAgIH0sXG4gIH0sXG4gIHtcbiAgICBpZDogJ21pZG5pZ2h0LW5lb24nLFxuICAgIG5hbWU6ICdNaWRuaWdodCBOZW9uJyxcbiAgICB0aGVtZTogJ0N5YmVyIE9ic2lkaWFuICYgQ3lhbiBQdWxzZScsXG4gICAgcmFyaXR5OiAnRXBpYycsXG4gICAgY3VycmVuY3k6ICdjb2lucycsXG4gICAgcHJpY2U6IDE4MDAwLFxuICAgIHN0YXRzOiB7IHBvd2VyOiA0LCBhaW06IDUsIHNwaW46IDUgfSxcbiAgICBwb3dlck11bHQ6IDEuMDQsXG4gICAgYWltTXVsdDogMS4xLFxuICAgIHNwaW5NdWx0OiAxLjIsXG4gICAgcGVya0xhYmVsOiAnKzEwJSBBaW0gR3VpZGUgXHUyMDIyIE5lb24gUGxhc21hIFRyYWlsJyxcbiAgICBtb3RpZjogJ2N5YmVyJyxcbiAgICBwYWxldHRlOiB7XG4gICAgICBjMDogJyMzNTQwNmInLFxuICAgICAgYzE6ICcjMWQyMjQwJyxcbiAgICAgIGMyOiAnIzBmMTIyNCcsXG4gICAgICByaW06ICcjNDhmMGZmJyxcbiAgICAgIGFjY2VudDogJyNmZjUyYjgnLFxuICAgICAgZG90OiAnIzcyZjZmZicsXG4gICAgICBnbG93OiAncmdiYSg3MiwgMjQwLCAyNTUsIDAuNjIpJyxcbiAgICAgIHRyYWlsOiBbJyM0OGYwZmYnLCAnI2ZmNTJiOCcsICcjYjg5NGZmJ10sXG4gICAgfSxcbiAgfSxcbiAge1xuICAgIGlkOiAnY2VsZXN0aWFsLXBlYXJsJyxcbiAgICBuYW1lOiAnQ2VsZXN0aWFsIFBlYXJsJyxcbiAgICB0aGVtZTogJ1R3aWxpZ2h0IE1vb25zdG9uZSAmIFN0YXJzJyxcbiAgICByYXJpdHk6ICdMZWdlbmRhcnknLFxuICAgIGN1cnJlbmN5OiAnZ2VtcycsXG4gICAgcHJpY2U6IDIyMCxcbiAgICBzdGF0czogeyBwb3dlcjogNCwgYWltOiA1LCBzcGluOiA0IH0sXG4gICAgcG93ZXJNdWx0OiAxLjA0LFxuICAgIGFpbU11bHQ6IDEuMTIsXG4gICAgc3Bpbk11bHQ6IDEuMTgsXG4gICAgcGVya0xhYmVsOiAnKzEyJSBBaW0gR3VpZGUgXHUyMDIyIFN0YXJsaWdodCBBdXJhJyxcbiAgICBtb3RpZjogJ2NyZXNjZW50JyxcbiAgICBwYWxldHRlOiB7XG4gICAgICBjMDogJyNmNWYyZmYnLFxuICAgICAgYzE6ICcjYjhhNmY4JyxcbiAgICAgIGMyOiAnIzYzNGViOCcsXG4gICAgICByaW06ICcjZjJjYjcyJyxcbiAgICAgIGFjY2VudDogJyNmZmVhYTgnLFxuICAgICAgZG90OiAnI2ZmZmZmZicsXG4gICAgICBnbG93OiAncmdiYSgxNzgsIDE1MiwgMjU1LCAwLjY1KScsXG4gICAgICB0cmFpbDogWycjZDZjNmZmJywgJyNmZmVhYTgnLCAnIzhlZTZmZiddLFxuICAgIH0sXG4gIH0sXG4gIHtcbiAgICBpZDogJ3Bob2VuaXgtZW1iZXInLFxuICAgIG5hbWU6ICdQaG9lbml4IEVtYmVyJyxcbiAgICB0aGVtZTogJ1NvbGFyIENyaW1zb24gJiBNb2x0ZW4gR29sZCcsXG4gICAgcmFyaXR5OiAnTGVnZW5kYXJ5JyxcbiAgICBjdXJyZW5jeTogJ2dlbXMnLFxuICAgIHByaWNlOiAzNjAsXG4gICAgc3RhdHM6IHsgcG93ZXI6IDUsIGFpbTogNCwgc3BpbjogNSB9LFxuICAgIHBvd2VyTXVsdDogMS4wNixcbiAgICBhaW1NdWx0OiAxLjA4LFxuICAgIHNwaW5NdWx0OiAxLjI1LFxuICAgIHBlcmtMYWJlbDogJys2JSBQb3dlciBcdTIwMjIgQmxhemluZyBFbWJlciBUcmFpbCcsXG4gICAgbW90aWY6ICdwaG9lbml4JyxcbiAgICBwYWxldHRlOiB7XG4gICAgICBjMDogJyNmZmYwZDYnLFxuICAgICAgYzE6ICcjZmY4YTVjJyxcbiAgICAgIGMyOiAnI2M4MjQzYicsXG4gICAgICByaW06ICcjZmZjYTU3JyxcbiAgICAgIGFjY2VudDogJyNmZmU4OTQnLFxuICAgICAgZG90OiAnI2ZmZjZkNCcsXG4gICAgICBnbG93OiAncmdiYSgyNTUsIDExOCwgNzIsIDAuNjgpJyxcbiAgICAgIHRyYWlsOiBbJyNmZjZiNGEnLCAnI2ZmZDI2MicsICcjZmYzYjVjJ10sXG4gICAgfSxcbiAgfSxcbl07XG5cbmV4cG9ydCBjb25zdCBDT0lOX1NFVF9DQVRBTE9HOiBDb2luU2V0RGVmaW5pdGlvbltdID0gW1xuICB7XG4gICAgaWQ6ICdzYWt1cmEtYmxvc3NvbScsXG4gICAgbmFtZTogJ1Nha3VyYSBCbG9zc29tJyxcbiAgICB0aGVtZTogJ0NyZWFtIEl2b3J5ICYgV2FybSBDb2NvYScsXG4gICAgcmFyaXR5OiAnQ2xhc3NpYycsXG4gICAgY3VycmVuY3k6ICdjb2lucycsXG4gICAgcHJpY2U6IDAsXG4gICAgbW90aWY6ICdzYWt1cmEnLFxuICAgIGxpZ2h0OiB7XG4gICAgICBjMDogJyNmZmZlZjknLFxuICAgICAgYzE6ICcjZmFmMGRjJyxcbiAgICAgIGMyOiAnI2U2ZDBhYycsXG4gICAgICBjMzogJyNjOWFiN2UnLFxuICAgICAgcmltOiAnI2JhOTg2YycsXG4gICAgICBkZXRhaWw6ICdyZ2JhKDE4MCwgMTQ0LCA5OCwgMC41KScsXG4gICAgICBhY2NlbnQ6ICdyZ2JhKDI0NCwgMjI0LCAxOTIsIDAuNzIpJyxcbiAgICAgIHNwZWN1bGFyOiAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjU1KScsXG4gICAgfSxcbiAgICBkYXJrOiB7XG4gICAgICBjMDogJyM3ZDU2NDgnLFxuICAgICAgYzE6ICcjNTIzNDI5JyxcbiAgICAgIGMyOiAnIzM1MWYxNycsXG4gICAgICBjMzogJyMyMDExMGMnLFxuICAgICAgcmltOiAnIzhiNjM1NCcsXG4gICAgICByaW5nRGFyazogJ3JnYmEoMjQsIDEwLCA2LCAwLjc1KScsXG4gICAgICByaW5nTGlnaHQ6ICdyZ2JhKDIzNSwgMTk4LCAxNzgsIDAuMjYpJyxcbiAgICAgIHNwZWN1bGFyOiAncmdiYSgyNTUsIDIzNiwgMjI0LCAwLjI1KScsXG4gICAgfSxcbiAgICBxdWVlbjoge1xuICAgICAgYzA6ICcjZmY3MzhlJyxcbiAgICAgIGMxOiAnI2UyMzA1NScsXG4gICAgICBjMjogJyNhNjE2MzYnLFxuICAgICAgYzM6ICcjNmUwYjIyJyxcbiAgICAgIHJpbTogJyNmNWQyODQnLFxuICAgICAgcmluZzogJ3JnYmEoMjU1LCAyMzIsIDE3MiwgMC43MiknLFxuICAgICAgZW1ibGVtVG9wOiAnI2ZmZjdjZicsXG4gICAgICBlbWJsZW1NaWQ6ICcjZmZkNzZiJyxcbiAgICAgIGVtYmxlbUJvdDogJyNkODlhMmMnLFxuICAgICAgZW1ibGVtU3Ryb2tlOiAnIzk5NWYxMCcsXG4gICAgfSxcbiAgfSxcbiAge1xuICAgIGlkOiAncm95YWwtZ29sZCcsXG4gICAgbmFtZTogJ1JveWFsIEdvbGQnLFxuICAgIHRoZW1lOiAnQ2hhbXBhZ25lIEdvbGQgJiBJbXBlcmlhbCBPbnl4JyxcbiAgICByYXJpdHk6ICdSYXJlJyxcbiAgICBjdXJyZW5jeTogJ2NvaW5zJyxcbiAgICBwcmljZTogNDAwMCxcbiAgICBtb3RpZjogJ3JveWFsJyxcbiAgICBsaWdodDoge1xuICAgICAgYzA6ICcjZmZmZGYwJyxcbiAgICAgIGMxOiAnI2ZmZTY5ZScsXG4gICAgICBjMjogJyNlMmIxNGEnLFxuICAgICAgYzM6ICcjYjU3ZTFlJyxcbiAgICAgIHJpbTogJyM5YzY4MTQnLFxuICAgICAgZGV0YWlsOiAncmdiYSgxNTYsIDEwNCwgMjAsIDAuNTUpJyxcbiAgICAgIGFjY2VudDogJyNmZmY1Y2MnLFxuICAgICAgc3BlY3VsYXI6ICdyZ2JhKDI1NSwgMjU1LCAyNDAsIDAuNjUpJyxcbiAgICB9LFxuICAgIGRhcms6IHtcbiAgICAgIGMwOiAnIzQ5NDU1MicsXG4gICAgICBjMTogJyMyODI1MzAnLFxuICAgICAgYzI6ICcjMTUxMzFiJyxcbiAgICAgIGMzOiAnIzA5MDgwYycsXG4gICAgICByaW06ICcjZTViYzY0JyxcbiAgICAgIHJpbmdEYXJrOiAncmdiYSg4LCA2LCAxMiwgMC44NSknLFxuICAgICAgcmluZ0xpZ2h0OiAncmdiYSgyNDUsIDIwOCwgMTIyLCAwLjQ1KScsXG4gICAgICBzcGVjdWxhcjogJ3JnYmEoMjU1LCAyNDIsIDIwNCwgMC4zKScsXG4gICAgfSxcbiAgICBxdWVlbjoge1xuICAgICAgYzA6ICcjZmY1ZTZlJyxcbiAgICAgIGMxOiAnI2M5MTgzNCcsXG4gICAgICBjMjogJyM4NTA5MWQnLFxuICAgICAgYzM6ICcjNGYwNDEwJyxcbiAgICAgIHJpbTogJyNmZmUyOGEnLFxuICAgICAgcmluZzogJ3JnYmEoMjU1LCAyMjYsIDEzOCwgMC44NSknLFxuICAgICAgZW1ibGVtVG9wOiAnI2ZmZmZmZicsXG4gICAgICBlbWJsZW1NaWQ6ICcjZmZlMDc4JyxcbiAgICAgIGVtYmxlbUJvdDogJyNkMThlMWYnLFxuICAgICAgZW1ibGVtU3Ryb2tlOiAnIzc4NDYwOCcsXG4gICAgfSxcbiAgfSxcbiAge1xuICAgIGlkOiAnamFkZS1pdm9yeScsXG4gICAgbmFtZTogJ0phZGUgJiBJdm9yeScsXG4gICAgdGhlbWU6ICdQb3JjZWxhaW4gV2hpdGUgJiBJbXBlcmlhbCBKYWRlJyxcbiAgICByYXJpdHk6ICdSYXJlJyxcbiAgICBjdXJyZW5jeTogJ2NvaW5zJyxcbiAgICBwcmljZTogODUwMCxcbiAgICBtb3RpZjogJ2phZGUnLFxuICAgIGxpZ2h0OiB7XG4gICAgICBjMDogJyNmZmZmZmYnLFxuICAgICAgYzE6ICcjZjBmN2YyJyxcbiAgICAgIGMyOiAnI2NmZTNkNScsXG4gICAgICBjMzogJyM5YWJjYTYnLFxuICAgICAgcmltOiAnIzZlOWE4MCcsXG4gICAgICBkZXRhaWw6ICdyZ2JhKDcyLCAxMzYsIDEwMiwgMC41KScsXG4gICAgICBhY2NlbnQ6ICdyZ2JhKDE4MiwgMjM0LCAyMDQsIDAuNzIpJyxcbiAgICAgIHNwZWN1bGFyOiAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjY1KScsXG4gICAgfSxcbiAgICBkYXJrOiB7XG4gICAgICBjMDogJyMzYzk2NzQnLFxuICAgICAgYzE6ICcjMWY2YTUwJyxcbiAgICAgIGMyOiAnIzEyNDYzNScsXG4gICAgICBjMzogJyMwOTI5MWUnLFxuICAgICAgcmltOiAnI2Q5YjU2OCcsXG4gICAgICByaW5nRGFyazogJ3JnYmEoNiwgMzIsIDIyLCAwLjgpJyxcbiAgICAgIHJpbmdMaWdodDogJ3JnYmEoMTc2LCAyNDIsIDIxMiwgMC40MiknLFxuICAgICAgc3BlY3VsYXI6ICdyZ2JhKDIxOCwgMjU1LCAyMzgsIDAuMzQpJyxcbiAgICB9LFxuICAgIHF1ZWVuOiB7XG4gICAgICBjMDogJyNmZjdiNWMnLFxuICAgICAgYzE6ICcjZGYzYzI4JyxcbiAgICAgIGMyOiAnI2EwMWUxMicsXG4gICAgICBjMzogJyM2MzBlMDgnLFxuICAgICAgcmltOiAnI2Y1ZDQ3YScsXG4gICAgICByaW5nOiAncmdiYSgyNTUsIDIyOCwgMTUyLCAwLjgpJyxcbiAgICAgIGVtYmxlbVRvcDogJyNmZmY4ZDQnLFxuICAgICAgZW1ibGVtTWlkOiAnI2ZmZDg3MicsXG4gICAgICBlbWJsZW1Cb3Q6ICcjY2M4YTI0JyxcbiAgICAgIGVtYmxlbVN0cm9rZTogJyM4MDRjMGMnLFxuICAgIH0sXG4gIH0sXG4gIHtcbiAgICBpZDogJ21pZG5pZ2h0LW5lb24nLFxuICAgIG5hbWU6ICdNaWRuaWdodCBOZW9uJyxcbiAgICB0aGVtZTogJ0VsZWN0cmljIEN5YW4gJiBTeW50aCBNYWdlbnRhJyxcbiAgICByYXJpdHk6ICdFcGljJyxcbiAgICBjdXJyZW5jeTogJ2NvaW5zJyxcbiAgICBwcmljZTogMTUwMDAsXG4gICAgbW90aWY6ICduZW9uJyxcbiAgICBsaWdodDoge1xuICAgICAgYzA6ICcjZThmZmZmJyxcbiAgICAgIGMxOiAnIzhhZjZmZicsXG4gICAgICBjMjogJyMyYWM0ZTgnLFxuICAgICAgYzM6ICcjMTQ3YmEzJyxcbiAgICAgIHJpbTogJyNhZWZiZmYnLFxuICAgICAgZGV0YWlsOiAncmdiYSgxNiwgOTgsIDEzNCwgMC41NSknLFxuICAgICAgYWNjZW50OiAnI2ZmZmZmZicsXG4gICAgICBzcGVjdWxhcjogJ3JnYmEoMjU1LCAyNTUsIDI1NSwgMC43MiknLFxuICAgIH0sXG4gICAgZGFyazoge1xuICAgICAgYzA6ICcjNDkzMDdhJyxcbiAgICAgIGMxOiAnIzI2MTc0YScsXG4gICAgICBjMjogJyMxNDBiMmInLFxuICAgICAgYzM6ICcjMDkwNTE3JyxcbiAgICAgIHJpbTogJyNmZjUyYjgnLFxuICAgICAgcmluZ0Rhcms6ICdyZ2JhKDEwLCA0LCAyNCwgMC44NSknLFxuICAgICAgcmluZ0xpZ2h0OiAncmdiYSgyNTUsIDk2LCAxOTYsIDAuNTgpJyxcbiAgICAgIHNwZWN1bGFyOiAncmdiYSgyNTUsIDE5NCwgMjM1LCAwLjM2KScsXG4gICAgfSxcbiAgICBxdWVlbjoge1xuICAgICAgYzA6ICcjZmY5MGYwJyxcbiAgICAgIGMxOiAnI2Q5MjhjMicsXG4gICAgICBjMjogJyM4YTBmODgnLFxuICAgICAgYzM6ICcjNGEwNjUyJyxcbiAgICAgIHJpbTogJyM1Y2Y1ZmYnLFxuICAgICAgcmluZzogJ3JnYmEoOTIsIDI0NSwgMjU1LCAwLjg1KScsXG4gICAgICBlbWJsZW1Ub3A6ICcjZmZmZmZmJyxcbiAgICAgIGVtYmxlbU1pZDogJyNmZmYwODInLFxuICAgICAgZW1ibGVtQm90OiAnI2ZmOWY0MCcsXG4gICAgICBlbWJsZW1TdHJva2U6ICcjNzMyNjc4JyxcbiAgICB9LFxuICB9LFxuICB7XG4gICAgaWQ6ICdyb3NlLXF1YXJ0eicsXG4gICAgbmFtZTogJ1Jvc2UgUXVhcnR6JyxcbiAgICB0aGVtZTogJ0JsdXNoIENyeXN0YWwgJiBEZWVwIEFtZXRoeXN0JyxcbiAgICByYXJpdHk6ICdFcGljJyxcbiAgICBjdXJyZW5jeTogJ2dlbXMnLFxuICAgIHByaWNlOiAxODAsXG4gICAgbW90aWY6ICdxdWFydHonLFxuICAgIGxpZ2h0OiB7XG4gICAgICBjMDogJyNmZmY3ZmEnLFxuICAgICAgYzE6ICcjZmZkNGU2JyxcbiAgICAgIGMyOiAnI2YwOWVjMCcsXG4gICAgICBjMzogJyNjOTZmOTUnLFxuICAgICAgcmltOiAnI2U1YTQ3ZScsXG4gICAgICBkZXRhaWw6ICdyZ2JhKDE4NiwgOTIsIDEzMiwgMC41KScsXG4gICAgICBhY2NlbnQ6ICdyZ2JhKDI1NSwgMjM4LCAyNDYsIDAuODUpJyxcbiAgICAgIHNwZWN1bGFyOiAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjY4KScsXG4gICAgfSxcbiAgICBkYXJrOiB7XG4gICAgICBjMDogJyM3ZjRkOGMnLFxuICAgICAgYzE6ICcjNTMyYjYzJyxcbiAgICAgIGMyOiAnIzM0MTg0MicsXG4gICAgICBjMzogJyMxZTBiMjknLFxuICAgICAgcmltOiAnI2U1YjBkOCcsXG4gICAgICByaW5nRGFyazogJ3JnYmEoMjIsIDgsIDMyLCAwLjgyKScsXG4gICAgICByaW5nTGlnaHQ6ICdyZ2JhKDI0MCwgMTg2LCAyMzIsIDAuNCknLFxuICAgICAgc3BlY3VsYXI6ICdyZ2JhKDI1NSwgMjI0LCAyNTAsIDAuMyknLFxuICAgIH0sXG4gICAgcXVlZW46IHtcbiAgICAgIGMwOiAnI2ZmOTZjMicsXG4gICAgICBjMTogJyNlYjM2ODInLFxuICAgICAgYzI6ICcjYWQxNDU2JyxcbiAgICAgIGMzOiAnIzZlMDgzNCcsXG4gICAgICByaW06ICcjZmZlNGE4JyxcbiAgICAgIHJpbmc6ICdyZ2JhKDI1NSwgMjM2LCAxODYsIDAuODUpJyxcbiAgICAgIGVtYmxlbVRvcDogJyNmZmZmZmYnLFxuICAgICAgZW1ibGVtTWlkOiAnI2ZmZTI5NCcsXG4gICAgICBlbWJsZW1Cb3Q6ICcjZTA5ZTQyJyxcbiAgICAgIGVtYmxlbVN0cm9rZTogJyM4ZjQ2NjInLFxuICAgIH0sXG4gIH0sXG4gIHtcbiAgICBpZDogJ2NlbGVzdGlhbC1wZWFybCcsXG4gICAgbmFtZTogJ0NlbGVzdGlhbCBQZWFybCcsXG4gICAgdGhlbWU6ICdNb29uc3RvbmUgU2lsdmVyICYgU3RhcnJ5IE5hdnknLFxuICAgIHJhcml0eTogJ0xlZ2VuZGFyeScsXG4gICAgY3VycmVuY3k6ICdnZW1zJyxcbiAgICBwcmljZTogMjgwLFxuICAgIG1vdGlmOiAnY2VsZXN0aWFsJyxcbiAgICBsaWdodDoge1xuICAgICAgYzA6ICcjZmZmZmZmJyxcbiAgICAgIGMxOiAnI2U2ZWNmZicsXG4gICAgICBjMjogJyNiNmM2ZjAnLFxuICAgICAgYzM6ICcjODA5NGNjJyxcbiAgICAgIHJpbTogJyNlZGQwODInLFxuICAgICAgZGV0YWlsOiAncmdiYSgxMDQsIDEyMCwgMTc4LCAwLjUyKScsXG4gICAgICBhY2NlbnQ6ICcjZmZmNWNmJyxcbiAgICAgIHNwZWN1bGFyOiAncmdiYSgyNTUsIDI1NSwgMjU1LCAwLjcyKScsXG4gICAgfSxcbiAgICBkYXJrOiB7XG4gICAgICBjMDogJyMzNTQ4N2QnLFxuICAgICAgYzE6ICcjMWQyOTUyJyxcbiAgICAgIGMyOiAnIzEwMTczNicsXG4gICAgICBjMzogJyMwNzBhMWMnLFxuICAgICAgcmltOiAnI2YwY2M3NScsXG4gICAgICByaW5nRGFyazogJ3JnYmEoNiwgMTAsIDI4LCAwLjg1KScsXG4gICAgICByaW5nTGlnaHQ6ICdyZ2JhKDI0MiwgMjEwLCAxMjgsIDAuNSknLFxuICAgICAgc3BlY3VsYXI6ICdyZ2JhKDIxOCwgMjMyLCAyNTUsIDAuMzQpJyxcbiAgICB9LFxuICAgIHF1ZWVuOiB7XG4gICAgICBjMDogJyNmZmIyNmInLFxuICAgICAgYzE6ICcjZTY1MDMyJyxcbiAgICAgIGMyOiAnIzllMWMyNCcsXG4gICAgICBjMzogJyM1ZTBiMTYnLFxuICAgICAgcmltOiAnI2ZmZjBhNicsXG4gICAgICByaW5nOiAncmdiYSgyNTUsIDI0MCwgMTY2LCAwLjg4KScsXG4gICAgICBlbWJsZW1Ub3A6ICcjZmZmZmZmJyxcbiAgICAgIGVtYmxlbU1pZDogJyNmZmU4OGEnLFxuICAgICAgZW1ibGVtQm90OiAnI2YwOWMzMicsXG4gICAgICBlbWJsZW1TdHJva2U6ICcjOGMzYjEwJyxcbiAgICB9LFxuICB9LFxuXTtcblxuZXhwb3J0IGZ1bmN0aW9uIGdldFN0cmlrZXJEZWYoaWQ6IFN0cmlrZXJTa2luIHwgc3RyaW5nKTogU3RyaWtlckRlZmluaXRpb24ge1xuICByZXR1cm4gU1RSSUtFUl9DQVRBTE9HLmZpbmQoKHMpID0+IHMuaWQgPT09IGlkKSB8fCBTVFJJS0VSX0NBVEFMT0dbMF07XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBnZXRDb2luU2V0RGVmKGlkOiBDb2luU2V0SWQgfCBzdHJpbmcpOiBDb2luU2V0RGVmaW5pdGlvbiB7XG4gIHJldHVybiBDT0lOX1NFVF9DQVRBTE9HLmZpbmQoKGMpID0+IGMuaWQgPT09IGlkKSB8fCBDT0lOX1NFVF9DQVRBTE9HWzBdO1xufVxuIiwgImltcG9ydCB7IEZyaWVuZEVudHJ5LCBGcmllbmRTdGF0dXMsIFBsYXllclByb2ZpbGUgfSBmcm9tICcuL3R5cGVzJztcblxuY29uc3QgU1RBVFVTX09SREVSOiBSZWNvcmQ8RnJpZW5kU3RhdHVzLCBudW1iZXI+ID0ge1xuICBvbmxpbmU6IDAsXG4gICdpbi1tYXRjaCc6IDEsXG4gIG9mZmxpbmU6IDIsXG59O1xuXG5leHBvcnQgZnVuY3Rpb24gc29ydEZyaWVuZHNCeVN0YXR1cyhmcmllbmRzOiBGcmllbmRFbnRyeVtdKTogRnJpZW5kRW50cnlbXSB7XG4gIHJldHVybiBbLi4uZnJpZW5kc10uc29ydCgoYSwgYikgPT4ge1xuICAgIGNvbnN0IGRpZmYgPSBTVEFUVVNfT1JERVJbYS5zdGF0dXNdIC0gU1RBVFVTX09SREVSW2Iuc3RhdHVzXTtcbiAgICBpZiAoZGlmZiAhPT0gMCkgcmV0dXJuIGRpZmY7XG4gICAgcmV0dXJuIGEubmFtZS5sb2NhbGVDb21wYXJlKGIubmFtZSk7XG4gIH0pO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gZ2VuZXJhdGVVbmlxdWVBY2NvdW50SWQoKTogc3RyaW5nIHtcbiAgaWYgKHR5cGVvZiBjcnlwdG8gIT09ICd1bmRlZmluZWQnICYmIHR5cGVvZiBjcnlwdG8ucmFuZG9tVVVJRCA9PT0gJ2Z1bmN0aW9uJykge1xuICAgIHJldHVybiBgYWNjXyR7Y3J5cHRvLnJhbmRvbVVVSUQoKS5yZXBsYWNlKC8tL2csICcnKS5zbGljZSgwLCAxNil9YDtcbiAgfVxuICBjb25zdCByYW5kID0gTWF0aC5yYW5kb20oKS50b1N0cmluZygzNikuc2xpY2UoMiwgMTApICsgTWF0aC5yYW5kb20oKS50b1N0cmluZygzNikuc2xpY2UoMiwgMTApO1xuICByZXR1cm4gYGFjY18ke0RhdGUubm93KCkudG9TdHJpbmcoMzYpfV8ke3JhbmQuc2xpY2UoMCwgMTApfWA7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBnZW5lcmF0ZVVuaXF1ZVRhZygpOiBzdHJpbmcge1xuICBpZiAodHlwZW9mIGNyeXB0byAhPT0gJ3VuZGVmaW5lZCcgJiYgdHlwZW9mIGNyeXB0by5nZXRSYW5kb21WYWx1ZXMgPT09ICdmdW5jdGlvbicpIHtcbiAgICBjb25zdCBidWYgPSBuZXcgVWludDMyQXJyYXkoMSk7XG4gICAgY3J5cHRvLmdldFJhbmRvbVZhbHVlcyhidWYpO1xuICAgIHJldHVybiBTdHJpbmcoMTAwMCArIChidWZbMF0gJSA5MDAwKSk7XG4gIH1cbiAgcmV0dXJuIFN0cmluZygxMDAwICsgTWF0aC5mbG9vcihNYXRoLnJhbmRvbSgpICogOTAwMCkpO1xufVxuXG5leHBvcnQgZnVuY3Rpb24gY3JlYXRlRnJlc2hQcm9maWxlKCk6IFBsYXllclByb2ZpbGUge1xuICBjb25zdCB0YWcgPSBnZW5lcmF0ZVVuaXF1ZVRhZygpO1xuICByZXR1cm4ge1xuICAgIGlkOiBnZW5lcmF0ZVVuaXF1ZUFjY291bnRJZCgpLFxuICAgIHRhZyxcbiAgICBuYW1lOiBgUExBWUVSXyR7dGFnfWAsXG4gICAgYXZhdGFyOiAnYXNzZXRzL2F2YXRhcl9ib3kucG5nJyxcbiAgICBsZXZlbDogMSxcbiAgICB4cDogMCxcbiAgICB4cFRvTmV4dDogNTAwLFxuICAgIGNvaW5zOiAxMDAwLFxuICAgIGdlbXM6IDIwLFxuICAgIHRyb3BoaWVzOiAwLFxuICAgIHN0cmlrZXJTa2luOiAnc2FrdXJhLXBlYXJsJyxcbiAgICBjb2luU2V0OiAnc2FrdXJhLWJsb3Nzb20nLFxuICAgIHVubG9ja2VkU3RyaWtlcnM6IFsnc2FrdXJhLXBlYXJsJ10sXG4gICAgdW5sb2NrZWRDb2luU2V0czogWydzYWt1cmEtYmxvc3NvbSddLFxuICAgIGRhaWx5Q2xhaW1lZERhdGU6ICcnLFxuICAgIGluaXRpYWxpemVkOiBmYWxzZSxcbiAgfTtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGdldEZyaWVuZFRhZyhuYW1lOiBzdHJpbmcsIHRhZz86IHN0cmluZyk6IHN0cmluZyB7XG4gIGNvbnN0IGNsZWFuID0gKG5hbWUgfHwgJ1BMQVlFUicpLnRvVXBwZXJDYXNlKCkucmVwbGFjZSgvW15BLVowLTlfXS9nLCAnJykuc2xpY2UoMCwgMTIpIHx8ICdQTEFZRVInO1xuICBjb25zdCBjbGVhblRhZyA9ICh0YWcgfHwgJycpLnJlcGxhY2UoL1teMC05XS9nLCAnJykuc2xpY2UoMCwgNCk7XG4gIGlmIChjbGVhblRhZy5sZW5ndGggPT09IDQpIHtcbiAgICByZXR1cm4gYCR7Y2xlYW59IyR7Y2xlYW5UYWd9YDtcbiAgfVxuICBsZXQgaGFzaCA9IDA7XG4gIGZvciAobGV0IGkgPSAwOyBpIDwgY2xlYW4ubGVuZ3RoOyBpKyspIHtcbiAgICBoYXNoID0gKGhhc2ggKiAzMSArIGNsZWFuLmNoYXJDb2RlQXQoaSkpICUgOTAwMDtcbiAgfVxuICByZXR1cm4gYCR7Y2xlYW59IyR7MTAwMCArIGhhc2h9YDtcbn1cblxuZXhwb3J0IGZ1bmN0aW9uIGVzY2FwZUh0bWwocmF3OiBzdHJpbmcpOiBzdHJpbmcge1xuICByZXR1cm4gcmF3XG4gICAgLnJlcGxhY2UoLyYvZywgJyZhbXA7JylcbiAgICAucmVwbGFjZSgvPC9nLCAnJmx0OycpXG4gICAgLnJlcGxhY2UoLz4vZywgJyZndDsnKVxuICAgIC5yZXBsYWNlKC9cIi9nLCAnJnF1b3Q7Jyk7XG59XG5cbmV4cG9ydCBmdW5jdGlvbiBub3JtYWxpemVGcmllbmROYW1lKHJhdzogc3RyaW5nKTogc3RyaW5nIHtcbiAgY29uc3QgYmVmb3JlSGFzaCA9IHJhdy5zcGxpdCgnIycpWzBdIHx8ICcnO1xuICByZXR1cm4gYmVmb3JlSGFzaFxuICAgIC50cmltKClcbiAgICAudG9VcHBlckNhc2UoKVxuICAgIC5yZXBsYWNlKC9bXkEtWjAtOV8gLV0vZywgJycpXG4gICAgLnJlcGxhY2UoL1xccysvZywgJ18nKVxuICAgIC5zbGljZSgwLCAxNCk7XG59XG4iLCAiaW1wb3J0IHtcbiAgRnJpZW5kRW50cnksXG4gIEZyaWVuZFJlcXVlc3QsXG4gIEdhbWVNb2RlLFxuICBNYXRjaEludml0ZSxcbiAgT3Bwb25lbnRJbmZvLFxuICBQaWVjZSxcbiAgUGxheWVySWQsXG4gIFBsYXllclByb2ZpbGUsXG4gIFJ1bGVzU3RhdGUsXG59IGZyb20gJy4vdHlwZXMnO1xuaW1wb3J0IHR5cGUgeyBWb2ljZVNpZ25hbFBheWxvYWQgfSBmcm9tICcuL3ZvaWNlJztcblxuZXhwb3J0IGludGVyZmFjZSBTaG90UGFja2V0IHtcbiAgc3RyaWtlclg6IG51bWJlcjtcbiAgYW5nbGU6IG51bWJlcjtcbiAgcG93ZXI6IG51bWJlcjtcbiAgdHVyblNlcTogbnVtYmVyO1xuICBzZW5kZXI6IFBsYXllcklkO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIFN0YXRlU3luY1BhY2tldCB7XG4gIHR1cm5TZXE6IG51bWJlcjtcbiAgcGllY2VzOiBQaWNrPFBpZWNlLCAnaWQnIHwgJ2tpbmQnIHwgJ3gnIHwgJ3knIHwgJ2FjdGl2ZSc+W107XG4gIHJ1bGVzOiBSdWxlc1N0YXRlO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIFVzZXJTZWFyY2hSZXN1bHQge1xuICBpZDogc3RyaW5nO1xuICB0YWc6IHN0cmluZztcbiAgbmFtZTogc3RyaW5nO1xuICBhdmF0YXI6IHN0cmluZztcbiAgbGV2ZWw6IG51bWJlcjtcbiAgdHJvcGhpZXM6IG51bWJlcjtcbiAgc3RhdHVzOiAnb25saW5lJyB8ICdpbi1tYXRjaCcgfCAnb2ZmbGluZSc7XG4gIHN0YXR1c0RldGFpbD86IHN0cmluZztcbiAgYWxyZWFkeUZyaWVuZD86IGJvb2xlYW47XG4gIHJlcXVlc3RQZW5kaW5nPzogYm9vbGVhbjtcbn1cblxuZXhwb3J0IGludGVyZmFjZSBOZXR3b3JrQ2FsbGJhY2tzIHtcbiAgb25TdGF0dXM/OiAobXNnOiBzdHJpbmcpID0+IHZvaWQ7XG4gIG9uQ29ubmVjdGlvbkNoYW5nZT86IChtb2RlOiAnc2VydmVyJyB8ICdjb25uZWN0aW5nJyB8ICdsb2NhbC10YWInKSA9PiB2b2lkO1xuICBvblJvb21DcmVhdGVkPzogKGNvZGU6IHN0cmluZykgPT4gdm9pZDtcbiAgb25Sb29tSm9pbmVkPzogKGNvZGU6IHN0cmluZywgbG9jYWxQbGF5ZXI6IFBsYXllcklkLCBvcHBvbmVudDogT3Bwb25lbnRJbmZvKSA9PiB2b2lkO1xuICBvblJvb21FcnJvcj86IChtc2c6IHN0cmluZykgPT4gdm9pZDtcbiAgb25PcHBvbmVudFJlYWR5PzogKHJlYWR5OiBib29sZWFuKSA9PiB2b2lkO1xuICBvbk1hdGNoRm91bmQ/OiAobG9jYWxQbGF5ZXI6IFBsYXllcklkLCBvcHBvbmVudDogT3Bwb25lbnRJbmZvLCBtb2RlOiBHYW1lTW9kZSwgaXNCb3Q6IGJvb2xlYW4pID0+IHZvaWQ7XG4gIG9uUmVtb3RlU3RyaWtlck1vdmU/OiAoeDogbnVtYmVyKSA9PiB2b2lkO1xuICBvblJlbW90ZVNob3Q/OiAoc2hvdDogU2hvdFBhY2tldCkgPT4gdm9pZDtcbiAgb25TdGF0ZVN5bmM/OiAoc3luYzogU3RhdGVTeW5jUGFja2V0KSA9PiB2b2lkO1xuICBvbkNoYXQ/OiAoc2VuZGVyOiBQbGF5ZXJJZCwgdGV4dDogc3RyaW5nKSA9PiB2b2lkO1xuICBvblZvaWNlU2lnbmFsPzogKHBheWxvYWQ6IFZvaWNlU2lnbmFsUGF5bG9hZCkgPT4gdm9pZDtcbiAgb25SZW1hdGNoUmVxdWVzdD86ICgpID0+IHZvaWQ7XG4gIG9uUmVtYXRjaFN0YXJ0PzogKCkgPT4gdm9pZDtcbiAgb25PcHBvbmVudExlZnQ/OiAoKSA9PiB2b2lkO1xuICAvLyBSZWFsLXRpbWUgc29jaWFsIGNhbGxiYWNrc1xuICBvblNvY2lhbFN5bmM/OiAoZnJpZW5kczogRnJpZW5kRW50cnlbXSwgcmVxdWVzdHM6IEZyaWVuZFJlcXVlc3RbXSkgPT4gdm9pZDtcbiAgb25QcmVzZW5jZVVwZGF0ZT86IChmcmllbmQ6IEZyaWVuZEVudHJ5KSA9PiB2b2lkO1xuICBvblNlYXJjaFJlc3VsdHM/OiAocXVlcnk6IHN0cmluZywgdXNlcnM6IFVzZXJTZWFyY2hSZXN1bHRbXSkgPT4gdm9pZDtcbiAgb25GcmllbmRSZXF1ZXN0UmVjZWl2ZWQ/OiAocmVxOiBGcmllbmRSZXF1ZXN0KSA9PiB2b2lkO1xuICBvbkZyaWVuZFJlcXVlc3RTZW50PzogKHRhcmdldE5hbWU6IHN0cmluZywgYXV0b0FjY2VwdGVkPzogYm9vbGVhbikgPT4gdm9pZDtcbiAgb25GcmllbmRSZXF1ZXN0QWNjZXB0ZWQ/OiAoZnJpZW5kOiBGcmllbmRFbnRyeSkgPT4gdm9pZDtcbiAgb25GcmllbmRFcnJvcj86IChtc2c6IHN0cmluZykgPT4gdm9pZDtcbiAgb25GcmllbmRJbnZpdGVSZWNlaXZlZD86IChpbnZpdGU6IE1hdGNoSW52aXRlKSA9PiB2b2lkO1xufVxuXG5mdW5jdGlvbiBnZW5lcmF0ZVJvb21Db2RlKCk6IHN0cmluZyB7XG4gIGNvbnN0IGNoYXJzID0gJ0FCQ0RFRkdISktMTU5QUVJTVFVWV1hZWjIzNDU2Nzg5JztcbiAgbGV0IGNvZGUgPSAnJztcbiAgZm9yIChsZXQgaSA9IDA7IGkgPCA2OyBpKyspIHtcbiAgICBjb2RlICs9IGNoYXJzW01hdGguZmxvb3IoTWF0aC5yYW5kb20oKSAqIGNoYXJzLmxlbmd0aCldO1xuICB9XG4gIHJldHVybiBjb2RlO1xufVxuXG5mdW5jdGlvbiBnZW5lcmF0ZUNsaWVudElkKCk6IHN0cmluZyB7XG4gIHJldHVybiBgcF8ke01hdGgucmFuZG9tKCkudG9TdHJpbmcoMzYpLnNsaWNlKDIsIDEwKX1gO1xufVxuXG4vKipcbiAqIFByb2R1Y3Rpb24gZHVhbC10cmFuc3BvcnQgcmVhbC10aW1lIG11bHRpcGxheWVyICYgc29jaWFsIGNsaWVudDpcbiAqIDEuIENvbm5lY3RzIHRvIGEgbGl2ZSBXZWJTb2NrZXQgc2VydmVyICh2aWEgd2luZG93LkNBUlJPTV9XU19VUkwsID93cz0uLi4sIG9yIHNhdmVkIFNldHRpbmdzIFVSTClcbiAqICAgIHdpdGggYXV0b21hdGljIHJlY29ubmVjdCwgaGVhcnRiZWF0IGtlZXBhbGl2ZSwgYW5kIG1lc3NhZ2UgcXVldWluZyBkdXJpbmcgaGFuZHNoYWtlLlxuICogMi4gQWxzbyByZWxheXMgb3ZlciBCcm9hZGNhc3RDaGFubmVsKCdjYXJyb21fZHVvX21wX3YyJykgZm9yIHNhbWUtYnJvd3NlciBtdWx0aS10YWIgdGVzdGluZ1xuICogICAgc28gdHdvIHJlYWwgdGFicyBjYW4gc2VhcmNoIGVhY2ggb3RoZXIsIHNlbmQgZnJpZW5kIHJlcXVlc3RzLCBpbnZpdGUsIGpvaW4gcm9vbXMsIGFuZCBwbGF5IGxpdmUuXG4gKiAzLiBORVZFUiBmYWJyaWNhdGVzIGZha2UgZnJpZW5kcyBvciBmYWtlIGZyaWVuZCByZXF1ZXN0cy5cbiAqL1xuZXhwb3J0IGNsYXNzIENhcnJvbU5ldHdvcmtDbGllbnQge1xuICBwcml2YXRlIGNsaWVudElkID0gZ2VuZXJhdGVDbGllbnRJZCgpO1xuICBwcml2YXRlIHdzOiBXZWJTb2NrZXQgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSB3c1JlYWR5ID0gZmFsc2U7XG4gIHByaXZhdGUgd3NVcmw6IHN0cmluZyB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHJlY29ubmVjdFRpbWVyOiBudW1iZXIgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSByZWNvbm5lY3RBdHRlbXB0cyA9IDA7XG4gIHByaXZhdGUgcGluZ0ludGVydmFsOiBudW1iZXIgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBvdXRnb2luZ1F1ZXVlOiBSZWNvcmQ8c3RyaW5nLCB1bmtub3duPltdID0gW107XG4gIHByaXZhdGUgYmM6IEJyb2FkY2FzdENoYW5uZWwgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBjYWxsYmFja3M6IE5ldHdvcmtDYWxsYmFja3M7XG5cbiAgcHVibGljIHJvb21Db2RlOiBzdHJpbmcgfCBudWxsID0gbnVsbDtcbiAgcHVibGljIGxvY2FsUGxheWVyOiBQbGF5ZXJJZCA9IDE7XG4gIHB1YmxpYyBjb25uZWN0ZWQgPSBmYWxzZTtcbiAgcHVibGljIG9wcG9uZW50SXNCb3QgPSBmYWxzZTtcbiAgcHVibGljIGxvY2FsUmVhZHkgPSBmYWxzZTtcbiAgcHVibGljIG9wcG9uZW50UmVhZHkgPSBmYWxzZTtcbiAgcHVibGljIG9wcG9uZW50OiBPcHBvbmVudEluZm8gfCBudWxsID0gbnVsbDtcblxuICBwcml2YXRlIHNlYXJjaFRpbWVyOiBudW1iZXIgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBqb2luVGltZW91dFRpbWVyOiBudW1iZXIgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBhY3RpdmVNb2RlOiBHYW1lTW9kZSA9ICdjbGFzc2ljJztcbiAgcHJpdmF0ZSBsb2NhbFByb2ZpbGU6IFBsYXllclByb2ZpbGUgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBsb2NhbFByZXNlbmNlU3RhdHVzOiAnb25saW5lJyB8ICdpbi1tYXRjaCcgPSAnb25saW5lJztcblxuICAvLyBMb2NhbC10YWIgcGVlciByZWdpc3RyeSAocmVhbCBicm93c2VyIHRhYnMgb25seSwgbmV2ZXIgYm90cylcbiAgcHJpdmF0ZSB0YWJQZWVycyA9IG5ldyBNYXA8c3RyaW5nLCBVc2VyU2VhcmNoUmVzdWx0PigpO1xuXG4gIGNvbnN0cnVjdG9yKGNhbGxiYWNrczogTmV0d29ya0NhbGxiYWNrcykge1xuICAgIHRoaXMuY2FsbGJhY2tzID0gY2FsbGJhY2tzO1xuICAgIHRoaXMuaW5pdEJyb2FkY2FzdENoYW5uZWwoKTtcbiAgICBjb25zdCBjb25maWd1cmVkID0gdGhpcy5nZXRDb25maWd1cmVkV3NVcmwoKTtcbiAgICBpZiAoY29uZmlndXJlZCkge1xuICAgICAgdGhpcy5jb25uZWN0V2ViU29ja2V0KGNvbmZpZ3VyZWQpO1xuICAgIH0gZWxzZSB7XG4gICAgICB0aGlzLmNhbGxiYWNrcy5vbkNvbm5lY3Rpb25DaGFuZ2U/LignbG9jYWwtdGFiJyk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIGdldENvbm5lY3Rpb25Nb2RlKCk6ICdzZXJ2ZXInIHwgJ2Nvbm5lY3RpbmcnIHwgJ2xvY2FsLXRhYicge1xuICAgIGlmICh0aGlzLndzUmVhZHkgJiYgdGhpcy53cyAmJiB0aGlzLndzLnJlYWR5U3RhdGUgPT09IFdlYlNvY2tldC5PUEVOKSByZXR1cm4gJ3NlcnZlcic7XG4gICAgaWYgKHRoaXMud3NVcmwgJiYgdGhpcy53cyAmJiB0aGlzLndzLnJlYWR5U3RhdGUgPT09IFdlYlNvY2tldC5DT05ORUNUSU5HKSByZXR1cm4gJ2Nvbm5lY3RpbmcnO1xuICAgIHJldHVybiAnbG9jYWwtdGFiJztcbiAgfVxuXG4gIHB1YmxpYyBnZXRBY3RpdmVTZXJ2ZXJVcmwoKTogc3RyaW5nIHtcbiAgICByZXR1cm4gdGhpcy53c1VybCB8fCAnJztcbiAgfVxuXG4gIHB1YmxpYyBzZXRDdXN0b21TZXJ2ZXJVcmwocmF3VXJsOiBzdHJpbmcpOiB2b2lkIHtcbiAgICBjb25zdCBjbGVhbiA9IHJhd1VybC50cmltKCk7XG4gICAgaWYgKCFjbGVhbikge1xuICAgICAgdGhpcy5kaXNjb25uZWN0V2ViU29ja2V0KCk7XG4gICAgICB0aGlzLndzVXJsID0gbnVsbDtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uQ29ubmVjdGlvbkNoYW5nZT8uKCdsb2NhbC10YWInKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgdGhpcy5jb25uZWN0V2ViU29ja2V0KGNsZWFuKTtcbiAgfVxuXG4gIHByaXZhdGUgaW5pdEJyb2FkY2FzdENoYW5uZWwoKTogdm9pZCB7XG4gICAgaWYgKHR5cGVvZiBCcm9hZGNhc3RDaGFubmVsID09PSAndW5kZWZpbmVkJykgcmV0dXJuO1xuICAgIHRyeSB7XG4gICAgICB0aGlzLmJjID0gbmV3IEJyb2FkY2FzdENoYW5uZWwoJ2NhcnJvbV9kdW9fbXBfdjInKTtcbiAgICAgIHRoaXMuYmMub25tZXNzYWdlID0gKGV2KSA9PiB7XG4gICAgICAgIGNvbnN0IG1zZyA9IGV2LmRhdGE7XG4gICAgICAgIGlmICghbXNnIHx8IG1zZy5mcm9tID09PSB0aGlzLmNsaWVudElkKSByZXR1cm47XG4gICAgICAgIHRoaXMuaGFuZGxlTWVzc2FnZShtc2csICdiYycpO1xuICAgICAgfTtcbiAgICB9IGNhdGNoIHtcbiAgICAgIHRoaXMuYmMgPSBudWxsO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgZ2V0Q29uZmlndXJlZFdzVXJsKCk6IHN0cmluZyB8IG51bGwge1xuICAgIGlmICh0eXBlb2Ygd2luZG93ID09PSAndW5kZWZpbmVkJykgcmV0dXJuIG51bGw7XG4gICAgaWYgKHdpbmRvdy5DQVJST01fV1NfVVJMKSByZXR1cm4gd2luZG93LkNBUlJPTV9XU19VUkw7XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IHBhcmFtcyA9IG5ldyBVUkxTZWFyY2hQYXJhbXMod2luZG93LmxvY2F0aW9uLnNlYXJjaCk7XG4gICAgICBjb25zdCBxID0gcGFyYW1zLmdldCgnd3MnKTtcbiAgICAgIGlmIChxKSByZXR1cm4gcTtcbiAgICB9IGNhdGNoIHtcbiAgICAgIC8vIGlnbm9yZVxuICAgIH1cbiAgICByZXR1cm4gbnVsbDtcbiAgfVxuXG4gIHByaXZhdGUgZGlzY29ubmVjdFdlYlNvY2tldCgpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5yZWNvbm5lY3RUaW1lciAhPT0gbnVsbCkge1xuICAgICAgd2luZG93LmNsZWFyVGltZW91dCh0aGlzLnJlY29ubmVjdFRpbWVyKTtcbiAgICAgIHRoaXMucmVjb25uZWN0VGltZXIgPSBudWxsO1xuICAgIH1cbiAgICBpZiAodGhpcy5waW5nSW50ZXJ2YWwgIT09IG51bGwpIHtcbiAgICAgIHdpbmRvdy5jbGVhckludGVydmFsKHRoaXMucGluZ0ludGVydmFsKTtcbiAgICAgIHRoaXMucGluZ0ludGVydmFsID0gbnVsbDtcbiAgICB9XG4gICAgaWYgKHRoaXMud3MpIHtcbiAgICAgIHRyeSB7XG4gICAgICAgIHRoaXMud3Mub25vcGVuID0gbnVsbDtcbiAgICAgICAgdGhpcy53cy5vbm1lc3NhZ2UgPSBudWxsO1xuICAgICAgICB0aGlzLndzLm9uY2xvc2UgPSBudWxsO1xuICAgICAgICB0aGlzLndzLm9uZXJyb3IgPSBudWxsO1xuICAgICAgICB0aGlzLndzLmNsb3NlKCk7XG4gICAgICB9IGNhdGNoIHtcbiAgICAgICAgLy8gaWdub3JlXG4gICAgICB9XG4gICAgICB0aGlzLndzID0gbnVsbDtcbiAgICB9XG4gICAgdGhpcy53c1JlYWR5ID0gZmFsc2U7XG4gIH1cblxuICBwcml2YXRlIGNvbm5lY3RXZWJTb2NrZXQodXJsOiBzdHJpbmcpOiB2b2lkIHtcbiAgICBpZiAodHlwZW9mIFdlYlNvY2tldCA9PT0gJ3VuZGVmaW5lZCcpIHJldHVybjtcbiAgICB0aGlzLmRpc2Nvbm5lY3RXZWJTb2NrZXQoKTtcbiAgICB0aGlzLndzVXJsID0gdXJsO1xuICAgIHRoaXMuY2FsbGJhY2tzLm9uQ29ubmVjdGlvbkNoYW5nZT8uKCdjb25uZWN0aW5nJyk7XG5cbiAgICB0cnkge1xuICAgICAgY29uc3Qgd3MgPSBuZXcgV2ViU29ja2V0KHVybCk7XG4gICAgICB0aGlzLndzID0gd3M7XG5cbiAgICAgIHdzLm9ub3BlbiA9ICgpID0+IHtcbiAgICAgICAgdGhpcy53c1JlYWR5ID0gdHJ1ZTtcbiAgICAgICAgdGhpcy5yZWNvbm5lY3RBdHRlbXB0cyA9IDA7XG4gICAgICAgIHRoaXMuY2FsbGJhY2tzLm9uQ29ubmVjdGlvbkNoYW5nZT8uKCdzZXJ2ZXInKTtcbiAgICAgICAgdGhpcy5zZW5kUmF3KHsgdHlwZTogJ2hlbGxvJywgY2xpZW50SWQ6IHRoaXMuY2xpZW50SWQgfSk7XG4gICAgICAgIGlmICh0aGlzLmxvY2FsUHJvZmlsZSkge1xuICAgICAgICAgIHRoaXMucmVnaXN0ZXJQcm9maWxlKHRoaXMubG9jYWxQcm9maWxlLCB0aGlzLmxvY2FsUHJlc2VuY2VTdGF0dXMpO1xuICAgICAgICB9XG4gICAgICAgIC8vIEZsdXNoIGFueSBxdWV1ZWQgbWVzc2FnZXMgc2VudCB3aGlsZSBjb25uZWN0aW5nXG4gICAgICAgIGNvbnN0IHF1ZXVlZCA9IHRoaXMub3V0Z29pbmdRdWV1ZS5zcGxpY2UoMCk7XG4gICAgICAgIGZvciAoY29uc3QgbXNnIG9mIHF1ZXVlZCkge1xuICAgICAgICAgIHRoaXMuc2VuZFJhdyhtc2cpO1xuICAgICAgICB9XG4gICAgICAgIGlmICh0aGlzLnBpbmdJbnRlcnZhbCAhPT0gbnVsbCkgd2luZG93LmNsZWFySW50ZXJ2YWwodGhpcy5waW5nSW50ZXJ2YWwpO1xuICAgICAgICB0aGlzLnBpbmdJbnRlcnZhbCA9IHdpbmRvdy5zZXRJbnRlcnZhbCgoKSA9PiB7XG4gICAgICAgICAgaWYgKHRoaXMud3MgJiYgdGhpcy53c1JlYWR5ICYmIHRoaXMud3MucmVhZHlTdGF0ZSA9PT0gV2ViU29ja2V0Lk9QRU4pIHtcbiAgICAgICAgICAgIHRoaXMuc2VuZFJhdyh7IHR5cGU6ICdwaW5nJyB9KTtcbiAgICAgICAgICB9XG4gICAgICAgIH0sIDI1MDAwKTtcbiAgICAgIH07XG5cbiAgICAgIHdzLm9ubWVzc2FnZSA9IChldikgPT4ge1xuICAgICAgICB0cnkge1xuICAgICAgICAgIGNvbnN0IG1zZyA9IEpTT04ucGFyc2UoU3RyaW5nKGV2LmRhdGEpKTtcbiAgICAgICAgICBpZiAobXNnICYmIG1zZy5mcm9tICE9PSB0aGlzLmNsaWVudElkKSB7XG4gICAgICAgICAgICB0aGlzLmhhbmRsZU1lc3NhZ2UobXNnLCAnd3MnKTtcbiAgICAgICAgICB9XG4gICAgICAgIH0gY2F0Y2gge1xuICAgICAgICAgIC8vIGlnbm9yZSBtYWxmb3JtZWQgcGFja2V0XG4gICAgICAgIH1cbiAgICAgIH07XG5cbiAgICAgIHdzLm9uY2xvc2UgPSAoKSA9PiB7XG4gICAgICAgIHRoaXMud3NSZWFkeSA9IGZhbHNlO1xuICAgICAgICB0aGlzLndzID0gbnVsbDtcbiAgICAgICAgaWYgKHRoaXMucGluZ0ludGVydmFsICE9PSBudWxsKSB7XG4gICAgICAgICAgd2luZG93LmNsZWFySW50ZXJ2YWwodGhpcy5waW5nSW50ZXJ2YWwpO1xuICAgICAgICAgIHRoaXMucGluZ0ludGVydmFsID0gbnVsbDtcbiAgICAgICAgfVxuICAgICAgICB0aGlzLmNhbGxiYWNrcy5vbkNvbm5lY3Rpb25DaGFuZ2U/LignbG9jYWwtdGFiJyk7XG4gICAgICAgIGlmICh0aGlzLndzVXJsKSB7XG4gICAgICAgICAgY29uc3QgZGVsYXkgPSBNYXRoLm1pbigxMjAwMCwgMTUwMCAqIE1hdGgucG93KDEuNiwgdGhpcy5yZWNvbm5lY3RBdHRlbXB0cykpO1xuICAgICAgICAgIHRoaXMucmVjb25uZWN0QXR0ZW1wdHMrKztcbiAgICAgICAgICB0aGlzLnJlY29ubmVjdFRpbWVyID0gd2luZG93LnNldFRpbWVvdXQoKCkgPT4ge1xuICAgICAgICAgICAgaWYgKHRoaXMud3NVcmwpIHRoaXMuY29ubmVjdFdlYlNvY2tldCh0aGlzLndzVXJsKTtcbiAgICAgICAgICB9LCBkZWxheSk7XG4gICAgICAgIH1cbiAgICAgIH07XG5cbiAgICAgIHdzLm9uZXJyb3IgPSAoKSA9PiB7XG4gICAgICAgIHRoaXMud3NSZWFkeSA9IGZhbHNlO1xuICAgICAgfTtcbiAgICB9IGNhdGNoIHtcbiAgICAgIHRoaXMud3NSZWFkeSA9IGZhbHNlO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25Db25uZWN0aW9uQ2hhbmdlPy4oJ2xvY2FsLXRhYicpO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgc2VuZFJhdyhwYXlsb2FkOiBSZWNvcmQ8c3RyaW5nLCB1bmtub3duPik6IHZvaWQge1xuICAgIGNvbnN0IGVudmVsb3BlID0ge1xuICAgICAgLi4ucGF5bG9hZCxcbiAgICAgIGZyb206IHRoaXMuY2xpZW50SWQsXG4gICAgICByb29tQ29kZTogdGhpcy5yb29tQ29kZSxcbiAgICB9O1xuXG4gICAgaWYgKHRoaXMud3MgJiYgdGhpcy53c1JlYWR5ICYmIHRoaXMud3MucmVhZHlTdGF0ZSA9PT0gV2ViU29ja2V0Lk9QRU4pIHtcbiAgICAgIHRyeSB7XG4gICAgICAgIHRoaXMud3Muc2VuZChKU09OLnN0cmluZ2lmeShlbnZlbG9wZSkpO1xuICAgICAgfSBjYXRjaCB7XG4gICAgICAgIC8vIGlnbm9yZVxuICAgICAgfVxuICAgIH0gZWxzZSBpZiAodGhpcy53c1VybCAmJiB0aGlzLndzICYmIHRoaXMud3MucmVhZHlTdGF0ZSA9PT0gV2ViU29ja2V0LkNPTk5FQ1RJTkcpIHtcbiAgICAgIGlmICh0aGlzLm91dGdvaW5nUXVldWUubGVuZ3RoIDwgMzIgJiYgcGF5bG9hZC50eXBlICE9PSAncGluZycpIHtcbiAgICAgICAgdGhpcy5vdXRnb2luZ1F1ZXVlLnB1c2gocGF5bG9hZCk7XG4gICAgICB9XG4gICAgfVxuXG4gICAgaWYgKHRoaXMuYmMpIHtcbiAgICAgIHRyeSB7XG4gICAgICAgIHRoaXMuYmMucG9zdE1lc3NhZ2UoZW52ZWxvcGUpO1xuICAgICAgfSBjYXRjaCB7XG4gICAgICAgIC8vIGlnbm9yZVxuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIC8qKiBSZWdpc3RlciB0aGlzIGRldmljZSdzIHVuaXF1ZSByZWFsIGFjY291bnQgd2l0aCB0aGUgc2VydmVyICYgbG9jYWwgdGFicyAqL1xuICBwdWJsaWMgcmVnaXN0ZXJQcm9maWxlKHByb2ZpbGU6IFBsYXllclByb2ZpbGUsIHN0YXR1czogJ29ubGluZScgfCAnaW4tbWF0Y2gnID0gJ29ubGluZScpOiB2b2lkIHtcbiAgICB0aGlzLmxvY2FsUHJvZmlsZSA9IHByb2ZpbGU7XG4gICAgdGhpcy5sb2NhbFByZXNlbmNlU3RhdHVzID0gc3RhdHVzO1xuICAgIHRoaXMuc2VuZFJhdyh7XG4gICAgICB0eXBlOiAncmVnaXN0ZXInLFxuICAgICAgc3RhdHVzLFxuICAgICAgcHJvZmlsZToge1xuICAgICAgICBpZDogcHJvZmlsZS5pZCxcbiAgICAgICAgdGFnOiBwcm9maWxlLnRhZyxcbiAgICAgICAgbmFtZTogcHJvZmlsZS5uYW1lLFxuICAgICAgICBhdmF0YXI6IHByb2ZpbGUuYXZhdGFyLFxuICAgICAgICBsZXZlbDogcHJvZmlsZS5sZXZlbCxcbiAgICAgICAgdHJvcGhpZXM6IHByb2ZpbGUudHJvcGhpZXMsXG4gICAgICB9LFxuICAgIH0pO1xuICB9XG5cbiAgLyoqIFVwZGF0ZSByZWFsLXRpbWUgcHJlc2VuY2Ugc3RhdHVzICgnb25saW5lJyB8ICdpbi1tYXRjaCcpICovXG4gIHB1YmxpYyB1cGRhdGVQcmVzZW5jZShzdGF0dXM6ICdvbmxpbmUnIHwgJ2luLW1hdGNoJywgcHJvZmlsZT86IFBsYXllclByb2ZpbGUpOiB2b2lkIHtcbiAgICB0aGlzLmxvY2FsUHJlc2VuY2VTdGF0dXMgPSBzdGF0dXM7XG4gICAgaWYgKHByb2ZpbGUpIHRoaXMubG9jYWxQcm9maWxlID0gcHJvZmlsZTtcbiAgICBjb25zdCBwID0gdGhpcy5sb2NhbFByb2ZpbGU7XG4gICAgdGhpcy5zZW5kUmF3KHtcbiAgICAgIHR5cGU6ICdwcmVzZW5jZV91cGRhdGUnLFxuICAgICAgc3RhdHVzLFxuICAgICAgcHJvZmlsZTogcFxuICAgICAgICA/IHtcbiAgICAgICAgICAgIGlkOiBwLmlkLFxuICAgICAgICAgICAgdGFnOiBwLnRhZyxcbiAgICAgICAgICAgIG5hbWU6IHAubmFtZSxcbiAgICAgICAgICAgIGF2YXRhcjogcC5hdmF0YXIsXG4gICAgICAgICAgICBsZXZlbDogcC5sZXZlbCxcbiAgICAgICAgICAgIHRyb3BoaWVzOiBwLnRyb3BoaWVzLFxuICAgICAgICAgIH1cbiAgICAgICAgOiB1bmRlZmluZWQsXG4gICAgfSk7XG4gIH1cblxuICAvKiogU2VhcmNoIHJlYWwgcmVnaXN0ZXJlZCB1c2VycyBvbiBzZXJ2ZXIgLyBhY3RpdmUgdGFicyAqL1xuICBwdWJsaWMgc2VhcmNoVXNlcnMocXVlcnk6IHN0cmluZyk6IHZvaWQge1xuICAgIGNvbnN0IGNsZWFuID0gcXVlcnkudHJpbSgpLnRvVXBwZXJDYXNlKCk7XG4gICAgaWYgKGNsZWFuLmxlbmd0aCA8IDIpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uU2VhcmNoUmVzdWx0cz8uKGNsZWFuLCBbXSk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHRoaXMud3NSZWFkeSkge1xuICAgICAgdGhpcy5zZW5kUmF3KHsgdHlwZTogJ3NlYXJjaF91c2VycycsIHF1ZXJ5OiBjbGVhbiB9KTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICAvLyBCcm9hZGNhc3RDaGFubmVsIGRpc2NvdmVyeSBmYWxsYmFjayBmb3IgcmVhbCBvcGVuIHRhYnNcbiAgICBjb25zdCBtYXRjaGVzOiBVc2VyU2VhcmNoUmVzdWx0W10gPSBbXTtcbiAgICBmb3IgKGNvbnN0IHBlZXIgb2YgdGhpcy50YWJQZWVycy52YWx1ZXMoKSkge1xuICAgICAgaWYgKHRoaXMubG9jYWxQcm9maWxlICYmIHBlZXIuaWQgPT09IHRoaXMubG9jYWxQcm9maWxlLmlkKSBjb250aW51ZTtcbiAgICAgIGNvbnN0IGZ1bGxUYWcgPSBgJHtwZWVyLm5hbWV9IyR7cGVlci50YWd9YC50b1VwcGVyQ2FzZSgpO1xuICAgICAgaWYgKFxuICAgICAgICBwZWVyLm5hbWUudG9VcHBlckNhc2UoKS5pbmNsdWRlcyhjbGVhbikgfHxcbiAgICAgICAgZnVsbFRhZy5pbmNsdWRlcyhjbGVhbikgfHxcbiAgICAgICAgcGVlci50YWcgPT09IGNsZWFuLnJlcGxhY2UoL14jLywgJycpXG4gICAgICApIHtcbiAgICAgICAgbWF0Y2hlcy5wdXNoKHBlZXIpO1xuICAgICAgfVxuICAgIH1cbiAgICB0aGlzLmNhbGxiYWNrcy5vblNlYXJjaFJlc3VsdHM/LihjbGVhbiwgbWF0Y2hlcyk7XG4gIH1cblxuICAvKiogU2VuZCBhIHJlYWwgZnJpZW5kIHJlcXVlc3QgdG8gYW5vdGhlciByZWFsIHVzZXIgKi9cbiAgcHVibGljIHNlbmRGcmllbmRSZXF1ZXN0KHRhcmdldDogeyB0YXJnZXRJZD86IHN0cmluZzsgdGFyZ2V0UXVlcnk/OiBzdHJpbmc7IG5vdGU/OiBzdHJpbmcgfSk6IHZvaWQge1xuICAgIGlmICghdGhpcy5sb2NhbFByb2ZpbGUpIHJldHVybjtcbiAgICBpZiAodGhpcy53c1JlYWR5KSB7XG4gICAgICB0aGlzLnNlbmRSYXcoe1xuICAgICAgICB0eXBlOiAnZnJpZW5kX3JlcXVlc3QnLFxuICAgICAgICB0YXJnZXRJZDogdGFyZ2V0LnRhcmdldElkLFxuICAgICAgICB0YXJnZXRRdWVyeTogdGFyZ2V0LnRhcmdldFF1ZXJ5LFxuICAgICAgICBub3RlOiB0YXJnZXQubm90ZSB8fCBcIkxldCdzIHBsYXkgQ2Fycm9tIER1byFcIixcbiAgICAgIH0pO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIC8vIFNhbWUtYnJvd3NlciByZWFsIHRhYiBkZWxpdmVyeSB2aWEgQnJvYWRjYXN0Q2hhbm5lbFxuICAgIGNvbnN0IHEgPSAodGFyZ2V0LnRhcmdldFF1ZXJ5IHx8ICcnKS50cmltKCkudG9VcHBlckNhc2UoKTtcbiAgICBjb25zdCBwZWVyID0gdGFyZ2V0LnRhcmdldElkXG4gICAgICA/IHRoaXMudGFiUGVlcnMuZ2V0KHRhcmdldC50YXJnZXRJZClcbiAgICAgIDogQXJyYXkuZnJvbSh0aGlzLnRhYlBlZXJzLnZhbHVlcygpKS5maW5kKFxuICAgICAgICAgICh1KSA9PiBgJHt1Lm5hbWV9IyR7dS50YWd9YC50b1VwcGVyQ2FzZSgpID09PSBxIHx8IHUubmFtZS50b1VwcGVyQ2FzZSgpID09PSBxXG4gICAgICAgICk7XG5cbiAgICBpZiAoIXBlZXIpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uRnJpZW5kRXJyb3I/LihcbiAgICAgICAgJ1BsYXllciBub3QgZm91bmQgb25saW5lLiBDb25uZWN0IGJvdGggZGV2aWNlcyB0byB0aGUgbGl2ZSBNdWx0aXBsYXllciBTZXJ2ZXIgKFNldHRpbmdzKSBvciBvcGVuIGFub3RoZXIgdGFiLidcbiAgICAgICk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgY29uc3QgcmVxOiBGcmllbmRSZXF1ZXN0ID0ge1xuICAgICAgaWQ6IGByZXFfJHtEYXRlLm5vdygpfV8ke01hdGgucmFuZG9tKCkudG9TdHJpbmcoMzYpLnNsaWNlKDIsIDYpfWAsXG4gICAgICBmcm9tSWQ6IHRoaXMubG9jYWxQcm9maWxlLmlkLFxuICAgICAgdGFnOiB0aGlzLmxvY2FsUHJvZmlsZS50YWcsXG4gICAgICBuYW1lOiB0aGlzLmxvY2FsUHJvZmlsZS5uYW1lLFxuICAgICAgYXZhdGFyOiB0aGlzLmxvY2FsUHJvZmlsZS5hdmF0YXIsXG4gICAgICBsZXZlbDogdGhpcy5sb2NhbFByb2ZpbGUubGV2ZWwsXG4gICAgICB0cm9waGllczogdGhpcy5sb2NhbFByb2ZpbGUudHJvcGhpZXMsXG4gICAgICBub3RlOiB0YXJnZXQubm90ZSB8fCBcIkxldCdzIHBsYXkgQ2Fycm9tIER1byFcIixcbiAgICAgIGNyZWF0ZWRBdDogRGF0ZS5ub3coKSxcbiAgICB9O1xuICAgIHRoaXMuc2VuZFJhdyh7IHR5cGU6ICdiY19mcmllbmRfcmVxdWVzdCcsIHRhcmdldElkOiBwZWVyLmlkLCByZXF1ZXN0OiByZXEgfSk7XG4gICAgdGhpcy5jYWxsYmFja3Mub25GcmllbmRSZXF1ZXN0U2VudD8uKHBlZXIubmFtZSwgZmFsc2UpO1xuICB9XG5cbiAgcHVibGljIGFjY2VwdEZyaWVuZFJlcXVlc3QocmVxOiBGcmllbmRSZXF1ZXN0KTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmxvY2FsUHJvZmlsZSkgcmV0dXJuO1xuICAgIGlmICh0aGlzLndzUmVhZHkpIHtcbiAgICAgIHRoaXMuc2VuZFJhdyh7IHR5cGU6ICdmcmllbmRfYWNjZXB0JywgcmVxdWVzdElkOiByZXEuaWQsIGZyb21JZDogcmVxLmZyb21JZCB9KTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgdGhpcy5zZW5kUmF3KHtcbiAgICAgIHR5cGU6ICdiY19mcmllbmRfYWNjZXB0JyxcbiAgICAgIHRhcmdldElkOiByZXEuZnJvbUlkLFxuICAgICAgZnJpZW5kOiB7XG4gICAgICAgIGlkOiB0aGlzLmxvY2FsUHJvZmlsZS5pZCxcbiAgICAgICAgdGFnOiB0aGlzLmxvY2FsUHJvZmlsZS50YWcsXG4gICAgICAgIG5hbWU6IHRoaXMubG9jYWxQcm9maWxlLm5hbWUsXG4gICAgICAgIGF2YXRhcjogdGhpcy5sb2NhbFByb2ZpbGUuYXZhdGFyLFxuICAgICAgICBsZXZlbDogdGhpcy5sb2NhbFByb2ZpbGUubGV2ZWwsXG4gICAgICAgIHRyb3BoaWVzOiB0aGlzLmxvY2FsUHJvZmlsZS50cm9waGllcyxcbiAgICAgICAgc3RhdHVzOiAnb25saW5lJyxcbiAgICAgICAgc3RhdHVzRGV0YWlsOiAnT25saW5lIE5vdycsXG4gICAgICB9LFxuICAgIH0pO1xuICB9XG5cbiAgcHVibGljIGRlY2xpbmVGcmllbmRSZXF1ZXN0KHJlcTogRnJpZW5kUmVxdWVzdCk6IHZvaWQge1xuICAgIGlmICh0aGlzLndzUmVhZHkpIHtcbiAgICAgIHRoaXMuc2VuZFJhdyh7IHR5cGU6ICdmcmllbmRfZGVjbGluZScsIHJlcXVlc3RJZDogcmVxLmlkLCBmcm9tSWQ6IHJlcS5mcm9tSWQgfSk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHJlbW92ZUZyaWVuZChmcmllbmRJZDogc3RyaW5nKTogdm9pZCB7XG4gICAgaWYgKHRoaXMud3NSZWFkeSkge1xuICAgICAgdGhpcy5zZW5kUmF3KHsgdHlwZTogJ2ZyaWVuZF9yZW1vdmUnLCBmcmllbmRJZCB9KTtcbiAgICB9XG4gIH1cblxuICAvKiogU3RhcnQgUXVpY2sgT25saW5lIE1hdGNobWFraW5nICovXG4gIHB1YmxpYyBzdGFydE1hdGNobWFraW5nKG1vZGU6IEdhbWVNb2RlLCBwcm9maWxlOiBQbGF5ZXJQcm9maWxlKTogdm9pZCB7XG4gICAgdGhpcy5jYW5jZWwoKTtcbiAgICB0aGlzLmFjdGl2ZU1vZGUgPSBtb2RlO1xuICAgIHRoaXMubG9jYWxQcm9maWxlID0gcHJvZmlsZTtcbiAgICB0aGlzLnJvb21Db2RlID0gbnVsbDtcbiAgICB0aGlzLm9wcG9uZW50SXNCb3QgPSBmYWxzZTtcbiAgICB0aGlzLmNvbm5lY3RlZCA9IGZhbHNlO1xuXG4gICAgdGhpcy5jYWxsYmFja3Mub25TdGF0dXM/LihcbiAgICAgIHRoaXMud3NSZWFkeVxuICAgICAgICA/ICdTZWFyY2hpbmcgbGl2ZSBzZXJ2ZXIgZm9yIGFuIG9ubGluZSBvcHBvbmVudC4uLidcbiAgICAgICAgOiAnU2VhcmNoaW5nIGZvciBhbiBvbmxpbmUgb3Bwb25lbnQuLi4nXG4gICAgKTtcbiAgICB0aGlzLnNlbmRSYXcoe1xuICAgICAgdHlwZTogJ21hdGNoX3NlYXJjaCcsXG4gICAgICBtb2RlLFxuICAgICAgcGxheWVyOiB7IGlkOiBwcm9maWxlLmlkLCBuYW1lOiBwcm9maWxlLm5hbWUsIGF2YXRhcjogcHJvZmlsZS5hdmF0YXIsIGxldmVsOiBwcm9maWxlLmxldmVsIH0sXG4gICAgfSk7XG5cbiAgICAvLyBJZiBubyByZWFsIGh1bWFuIGpvaW5zIHdpdGhpbiB0aGUgd2FpdCB3aW5kb3csIG9mZmVyIGFuIEFJIG9wcG9uZW50IGNsZWFybHkgbGFiZWxlZCBhcyBhIEJvdFxuICAgIGNvbnN0IHdhaXRNcyA9IHRoaXMud3NSZWFkeSA/IDQ1MDAgOiA2NTA7XG4gICAgdGhpcy5zZWFyY2hUaW1lciA9IHdpbmRvdy5zZXRUaW1lb3V0KCgpID0+IHtcbiAgICAgIGlmICh0aGlzLmNvbm5lY3RlZCkgcmV0dXJuO1xuICAgICAgdGhpcy5sb2NhbFBsYXllciA9IDE7XG4gICAgICB0aGlzLm9wcG9uZW50ID0ge1xuICAgICAgICBuYW1lOiAnU0FLVVJBIEJPVCcsXG4gICAgICAgIGF2YXRhcjogJ2Fzc2V0cy9hdmF0YXJfYm90LnBuZycsXG4gICAgICAgIGxldmVsOiBNYXRoLm1heCgxLCBwcm9maWxlLmxldmVsKSxcbiAgICAgICAgaXNCb3Q6IHRydWUsXG4gICAgICB9O1xuICAgICAgdGhpcy5vcHBvbmVudElzQm90ID0gdHJ1ZTtcbiAgICAgIHRoaXMuY29ubmVjdGVkID0gdHJ1ZTtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uTWF0Y2hGb3VuZD8uKDEsIHRoaXMub3Bwb25lbnQsIHRoaXMuYWN0aXZlTW9kZSwgdHJ1ZSk7XG4gICAgfSwgd2FpdE1zKTtcbiAgfVxuXG4gIC8qKiBDcmVhdGUgYSBQcml2YXRlIDItUGxheWVyIFJvb20gd2l0aCBhIDYtY2hhcmFjdGVyIGNvZGUgKi9cbiAgcHVibGljIGNyZWF0ZVJvb20obW9kZTogR2FtZU1vZGUsIHByb2ZpbGU6IFBsYXllclByb2ZpbGUpOiBzdHJpbmcge1xuICAgIHRoaXMuY2FuY2VsKCk7XG4gICAgdGhpcy5hY3RpdmVNb2RlID0gbW9kZTtcbiAgICB0aGlzLmxvY2FsUHJvZmlsZSA9IHByb2ZpbGU7XG4gICAgdGhpcy5yb29tQ29kZSA9IGdlbmVyYXRlUm9vbUNvZGUoKTtcbiAgICB0aGlzLmxvY2FsUGxheWVyID0gMTtcbiAgICB0aGlzLmNvbm5lY3RlZCA9IGZhbHNlO1xuICAgIHRoaXMub3Bwb25lbnRJc0JvdCA9IGZhbHNlO1xuICAgIHRoaXMubG9jYWxSZWFkeSA9IGZhbHNlO1xuICAgIHRoaXMub3Bwb25lbnRSZWFkeSA9IGZhbHNlO1xuICAgIHRoaXMub3Bwb25lbnQgPSBudWxsO1xuXG4gICAgdGhpcy5zZW5kUmF3KHtcbiAgICAgIHR5cGU6ICdyb29tX2NyZWF0ZScsXG4gICAgICBjb2RlOiB0aGlzLnJvb21Db2RlLFxuICAgICAgbW9kZSxcbiAgICAgIHBsYXllcjogeyBpZDogcHJvZmlsZS5pZCwgbmFtZTogcHJvZmlsZS5uYW1lLCBhdmF0YXI6IHByb2ZpbGUuYXZhdGFyLCBsZXZlbDogcHJvZmlsZS5sZXZlbCB9LFxuICAgIH0pO1xuXG4gICAgdGhpcy5jYWxsYmFja3Mub25Sb29tQ3JlYXRlZD8uKHRoaXMucm9vbUNvZGUpO1xuICAgIHRoaXMuY2FsbGJhY2tzLm9uU3RhdHVzPy4oXG4gICAgICB0aGlzLndzUmVhZHlcbiAgICAgICAgPyBgUm9vbSAke3RoaXMucm9vbUNvZGV9IGxpdmUgb24gc2VydmVyISBTaGFyZSB0aGlzIGNvZGUgd2l0aCB5b3VyIGZyaWVuZC5gXG4gICAgICAgIDogYFJvb20gJHt0aGlzLnJvb21Db2RlfSByZWFkeSEgQ29ubmVjdCBib3RoIGRldmljZXMgdG8gdGhlIHNhbWUgc2VydmVyIChvciBvcGVuIGFub3RoZXIgdGFiKSB0byBqb2luLmBcbiAgICApO1xuICAgIHJldHVybiB0aGlzLnJvb21Db2RlO1xuICB9XG5cbiAgLyoqIEpvaW4gYW4gZXhpc3RpbmcgUHJpdmF0ZSAyLVBsYXllciBSb29tIGJ5IDYtY2hhcmFjdGVyIGNvZGUgKi9cbiAgcHVibGljIGpvaW5Sb29tKHJhd0NvZGU6IHN0cmluZywgcHJvZmlsZTogUGxheWVyUHJvZmlsZSk6IHZvaWQge1xuICAgIGNvbnN0IGNvZGUgPSByYXdDb2RlLnRyaW0oKS50b1VwcGVyQ2FzZSgpLnJlcGxhY2UoL1teQS1aMC05XS9nLCAnJyk7XG4gICAgaWYgKGNvZGUubGVuZ3RoIDwgNCkge1xuICAgICAgY29uc3QgbXNnID0gJ1BsZWFzZSBlbnRlciBhIHZhbGlkIDYtY2hhcmFjdGVyIHJvb20gY29kZS4nO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25TdGF0dXM/Lihtc2cpO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25Sb29tRXJyb3I/Lihtc2cpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIHRoaXMuY2FuY2VsKCk7XG4gICAgdGhpcy5sb2NhbFByb2ZpbGUgPSBwcm9maWxlO1xuICAgIHRoaXMucm9vbUNvZGUgPSBjb2RlO1xuICAgIHRoaXMubG9jYWxQbGF5ZXIgPSAyO1xuICAgIHRoaXMuY29ubmVjdGVkID0gZmFsc2U7XG4gICAgdGhpcy5vcHBvbmVudElzQm90ID0gZmFsc2U7XG4gICAgdGhpcy5sb2NhbFJlYWR5ID0gZmFsc2U7XG4gICAgdGhpcy5vcHBvbmVudFJlYWR5ID0gZmFsc2U7XG5cbiAgICB0aGlzLmNhbGxiYWNrcy5vblN0YXR1cz8uKGBDb25uZWN0aW5nIHRvIHJvb20gJHtjb2RlfS4uLmApO1xuICAgIHRoaXMuc2VuZFJhdyh7XG4gICAgICB0eXBlOiAncm9vbV9qb2luJyxcbiAgICAgIGNvZGUsXG4gICAgICBwbGF5ZXI6IHsgaWQ6IHByb2ZpbGUuaWQsIG5hbWU6IHByb2ZpbGUubmFtZSwgYXZhdGFyOiBwcm9maWxlLmF2YXRhciwgbGV2ZWw6IHByb2ZpbGUubGV2ZWwgfSxcbiAgICB9KTtcblxuICAgIC8vIFRpbWVvdXQgaWYgaG9zdC9zZXJ2ZXIgZG9lcyBub3QgcmVzcG9uZFxuICAgIHRoaXMuam9pblRpbWVvdXRUaW1lciA9IHdpbmRvdy5zZXRUaW1lb3V0KCgpID0+IHtcbiAgICAgIGlmICghdGhpcy5jb25uZWN0ZWQgJiYgdGhpcy5yb29tQ29kZSA9PT0gY29kZSkge1xuICAgICAgICBjb25zdCBtc2cgPSB0aGlzLndzUmVhZHlcbiAgICAgICAgICA/IGBDb3VsZCBub3Qgam9pbiByb29tICR7Y29kZX0uIE1ha2Ugc3VyZSB0aGUgcm9vbSBpcyBzdGlsbCBvcGVuLmBcbiAgICAgICAgICA6IGBSb29tICR7Y29kZX0gbm90IGZvdW5kLiBGb3IgY3Jvc3MtZGV2aWNlIHBsYXksIGNvbm5lY3QgYm90aCBkZXZpY2VzIHRvIHRoZSBNdWx0aXBsYXllciBTZXJ2ZXIgaW4gU2V0dGluZ3MuYDtcbiAgICAgICAgdGhpcy5yb29tQ29kZSA9IG51bGw7XG4gICAgICAgIHRoaXMuY2FsbGJhY2tzLm9uU3RhdHVzPy4obXNnKTtcbiAgICAgICAgdGhpcy5jYWxsYmFja3Mub25Sb29tRXJyb3I/Lihtc2cpO1xuICAgICAgfVxuICAgIH0sIDYwMDApO1xuICB9XG5cbiAgLyoqIFNlbmQgYSByZWFsLXRpbWUgbWF0Y2ggaW52aXRlIHdpdGggdGhlIGFjdGl2ZSBwcml2YXRlIHJvb20gY29kZSB0byBhIHJlYWwgZnJpZW5kICovXG4gIHB1YmxpYyBzZW5kRnJpZW5kSW52aXRlKGZyaWVuZElkOiBzdHJpbmcsIG1vZGU6IEdhbWVNb2RlLCBwcm9maWxlOiBQbGF5ZXJQcm9maWxlKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLnJvb21Db2RlKSByZXR1cm47XG4gICAgdGhpcy5zZW5kUmF3KHtcbiAgICAgIHR5cGU6ICdmcmllbmRfaW52aXRlJyxcbiAgICAgIHRhcmdldElkOiBmcmllbmRJZCxcbiAgICAgIGNvZGU6IHRoaXMucm9vbUNvZGUsXG4gICAgICBtb2RlLFxuICAgICAgcGxheWVyOiB7IGlkOiBwcm9maWxlLmlkLCBuYW1lOiBwcm9maWxlLm5hbWUsIGF2YXRhcjogcHJvZmlsZS5hdmF0YXIsIGxldmVsOiBwcm9maWxlLmxldmVsIH0sXG4gICAgfSk7XG4gIH1cblxuICBwdWJsaWMgc2V0UmVhZHkocmVhZHk6IGJvb2xlYW4pOiB2b2lkIHtcbiAgICB0aGlzLmxvY2FsUmVhZHkgPSByZWFkeTtcbiAgICB0aGlzLnNlbmRSYXcoeyB0eXBlOiAncm9vbV9yZWFkeScsIHJlYWR5IH0pO1xuICAgIHRoaXMuY2hlY2tTdGFydFByaXZhdGVNYXRjaCgpO1xuICB9XG5cbiAgcHJpdmF0ZSBjaGVja1N0YXJ0UHJpdmF0ZU1hdGNoKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLmNvbm5lY3RlZCAmJiB0aGlzLmxvY2FsUmVhZHkgJiYgdGhpcy5vcHBvbmVudFJlYWR5ICYmIHRoaXMub3Bwb25lbnQpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uTWF0Y2hGb3VuZD8uKFxuICAgICAgICB0aGlzLmxvY2FsUGxheWVyLFxuICAgICAgICB0aGlzLm9wcG9uZW50LFxuICAgICAgICB0aGlzLmFjdGl2ZU1vZGUsXG4gICAgICAgIHRoaXMub3Bwb25lbnRJc0JvdFxuICAgICAgKTtcbiAgICB9XG4gIH1cblxuICBwdWJsaWMgc2VuZFN0cmlrZXJNb3ZlKHg6IG51bWJlcik6IHZvaWQge1xuICAgIGlmICghdGhpcy5jb25uZWN0ZWQgfHwgdGhpcy5vcHBvbmVudElzQm90KSByZXR1cm47XG4gICAgdGhpcy5zZW5kUmF3KHsgdHlwZTogJ3N0cmlrZXJfbW92ZScsIHggfSk7XG4gIH1cblxuICBwdWJsaWMgc2VuZFNob3Qoc2hvdDogU2hvdFBhY2tldCk6IHZvaWQge1xuICAgIGlmICghdGhpcy5jb25uZWN0ZWQgfHwgdGhpcy5vcHBvbmVudElzQm90KSByZXR1cm47XG4gICAgdGhpcy5zZW5kUmF3KHsgdHlwZTogJ3Nob3QnLCBzaG90IH0pO1xuICB9XG5cbiAgcHVibGljIHNlbmRTdGF0ZVN5bmMoc3luYzogU3RhdGVTeW5jUGFja2V0KTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmNvbm5lY3RlZCB8fCB0aGlzLm9wcG9uZW50SXNCb3QpIHJldHVybjtcbiAgICB0aGlzLnNlbmRSYXcoeyB0eXBlOiAnc3RhdGVfc3luYycsIHN5bmMgfSk7XG4gIH1cblxuICBwdWJsaWMgc2VuZENoYXQodGV4dDogc3RyaW5nKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmNvbm5lY3RlZCB8fCB0aGlzLm9wcG9uZW50SXNCb3QpIHJldHVybjtcbiAgICB0aGlzLnNlbmRSYXcoeyB0eXBlOiAnY2hhdCcsIHNlbmRlcjogdGhpcy5sb2NhbFBsYXllciwgdGV4dCB9KTtcbiAgfVxuXG4gIHB1YmxpYyBzZW5kVm9pY2VTaWduYWwocGF5bG9hZDogVm9pY2VTaWduYWxQYXlsb2FkKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmNvbm5lY3RlZCB8fCB0aGlzLm9wcG9uZW50SXNCb3QpIHJldHVybjtcbiAgICB0aGlzLnNlbmRSYXcoeyB0eXBlOiAndm9pY2Vfc2lnbmFsJywgcGF5bG9hZCB9KTtcbiAgfVxuXG4gIHB1YmxpYyBzZW5kUmVtYXRjaFJlcXVlc3QoKTogdm9pZCB7XG4gICAgaWYgKCF0aGlzLmNvbm5lY3RlZCB8fCB0aGlzLm9wcG9uZW50SXNCb3QpIHJldHVybjtcbiAgICB0aGlzLnNlbmRSYXcoeyB0eXBlOiAncmVtYXRjaF9yZXF1ZXN0JyB9KTtcbiAgfVxuXG4gIHB1YmxpYyBzZW5kUmVtYXRjaEFjY2VwdCgpOiB2b2lkIHtcbiAgICBpZiAoIXRoaXMuY29ubmVjdGVkIHx8IHRoaXMub3Bwb25lbnRJc0JvdCkgcmV0dXJuO1xuICAgIHRoaXMuc2VuZFJhdyh7IHR5cGU6ICdyZW1hdGNoX2FjY2VwdCcgfSk7XG4gIH1cblxuICBwdWJsaWMgY2FuY2VsKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnNlYXJjaFRpbWVyICE9PSBudWxsKSB7XG4gICAgICB3aW5kb3cuY2xlYXJUaW1lb3V0KHRoaXMuc2VhcmNoVGltZXIpO1xuICAgICAgdGhpcy5zZWFyY2hUaW1lciA9IG51bGw7XG4gICAgfVxuICAgIGlmICh0aGlzLmpvaW5UaW1lb3V0VGltZXIgIT09IG51bGwpIHtcbiAgICAgIHdpbmRvdy5jbGVhclRpbWVvdXQodGhpcy5qb2luVGltZW91dFRpbWVyKTtcbiAgICAgIHRoaXMuam9pblRpbWVvdXRUaW1lciA9IG51bGw7XG4gICAgfVxuICAgIGlmICh0aGlzLnJvb21Db2RlKSB7XG4gICAgICB0aGlzLnNlbmRSYXcoeyB0eXBlOiAncm9vbV9sZWF2ZScgfSk7XG4gICAgfVxuICAgIHRoaXMucm9vbUNvZGUgPSBudWxsO1xuICAgIHRoaXMuY29ubmVjdGVkID0gZmFsc2U7XG4gICAgdGhpcy5sb2NhbFJlYWR5ID0gZmFsc2U7XG4gICAgdGhpcy5vcHBvbmVudFJlYWR5ID0gZmFsc2U7XG4gICAgdGhpcy5vcHBvbmVudCA9IG51bGw7XG4gICAgdGhpcy5vcHBvbmVudElzQm90ID0gZmFsc2U7XG4gIH1cblxuICBwcml2YXRlIGhhbmRsZU1lc3NhZ2UobXNnOiBSZWNvcmQ8c3RyaW5nLCB1bmtub3duPiwgdHJhbnNwb3J0OiAnd3MnIHwgJ2JjJyk6IHZvaWQge1xuICAgIGNvbnN0IHR5cGUgPSBTdHJpbmcobXNnLnR5cGUgfHwgJycpO1xuXG4gICAgLy8gSWdub3JlIGR1cGxpY2F0ZSBCcm9hZGNhc3RDaGFubmVsIG1lc3NhZ2VzIGlmIGFscmVhZHkgY29ubmVjdGVkIHRvIGxpdmUgc2VydmVyXG4gICAgaWYgKHRyYW5zcG9ydCA9PT0gJ2JjJyAmJiB0aGlzLndzUmVhZHkpIHJldHVybjtcblxuICAgIC8vID09PT09IFNPQ0lBTCAmIFBSRVNFTkNFIE1FU1NBR0VTID09PT09XG4gICAgaWYgKHR5cGUgPT09ICdzb2NpYWxfc3luYycpIHtcbiAgICAgIGNvbnN0IGZyaWVuZHMgPSBBcnJheS5pc0FycmF5KG1zZy5mcmllbmRzKSA/IChtc2cuZnJpZW5kcyBhcyBGcmllbmRFbnRyeVtdKSA6IFtdO1xuICAgICAgY29uc3QgcmVxdWVzdHMgPSBBcnJheS5pc0FycmF5KG1zZy5mcmllbmRSZXF1ZXN0cykgPyAobXNnLmZyaWVuZFJlcXVlc3RzIGFzIEZyaWVuZFJlcXVlc3RbXSkgOiBbXTtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uU29jaWFsU3luYz8uKGZyaWVuZHMsIHJlcXVlc3RzKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBpZiAodHlwZSA9PT0gJ3ByZXNlbmNlX3VwZGF0ZScgJiYgbXNnLmZyaWVuZCkge1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25QcmVzZW5jZVVwZGF0ZT8uKG1zZy5mcmllbmQgYXMgRnJpZW5kRW50cnkpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmICh0eXBlID09PSAnc2VhcmNoX3Jlc3VsdHMnKSB7XG4gICAgICB0aGlzLmNhbGxiYWNrcy5vblNlYXJjaFJlc3VsdHM/LihcbiAgICAgICAgU3RyaW5nKG1zZy5xdWVyeSB8fCAnJyksXG4gICAgICAgIEFycmF5LmlzQXJyYXkobXNnLnVzZXJzKSA/IChtc2cudXNlcnMgYXMgVXNlclNlYXJjaFJlc3VsdFtdKSA6IFtdXG4gICAgICApO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmICh0eXBlID09PSAnZnJpZW5kX3JlcXVlc3RfcmVjZWl2ZWQnICYmIG1zZy5yZXF1ZXN0KSB7XG4gICAgICB0aGlzLmNhbGxiYWNrcy5vbkZyaWVuZFJlcXVlc3RSZWNlaXZlZD8uKG1zZy5yZXF1ZXN0IGFzIEZyaWVuZFJlcXVlc3QpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmICh0eXBlID09PSAnZnJpZW5kX3JlcXVlc3Rfc2VudCcpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uRnJpZW5kUmVxdWVzdFNlbnQ/LihTdHJpbmcobXNnLnRhcmdldE5hbWUgfHwgJ1BsYXllcicpLCBCb29sZWFuKG1zZy5hdXRvQWNjZXB0ZWQpKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBpZiAodHlwZSA9PT0gJ2ZyaWVuZF9yZXF1ZXN0X2FjY2VwdGVkJyAmJiBtc2cuZnJpZW5kKSB7XG4gICAgICB0aGlzLmNhbGxiYWNrcy5vbkZyaWVuZFJlcXVlc3RBY2NlcHRlZD8uKG1zZy5mcmllbmQgYXMgRnJpZW5kRW50cnkpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmICh0eXBlID09PSAnZnJpZW5kX2Vycm9yJykge1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25GcmllbmRFcnJvcj8uKFN0cmluZyhtc2cubWVzc2FnZSB8fCAnVW5hYmxlIHRvIGNvbXBsZXRlIGZyaWVuZCBhY3Rpb24uJykpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmICh0eXBlID09PSAnZnJpZW5kX2ludml0ZV9yZWNlaXZlZCcgJiYgbXNnLmludml0ZSkge1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25GcmllbmRJbnZpdGVSZWNlaXZlZD8uKG1zZy5pbnZpdGUgYXMgTWF0Y2hJbnZpdGUpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIC8vIFNhbWUtYnJvd3NlciBCcm9hZGNhc3RDaGFubmVsIHJlYWwtdGFiIHNvY2lhbCBkaXNjb3ZlcnkgJiBub3RpZmljYXRpb25zXG4gICAgaWYgKHRyYW5zcG9ydCA9PT0gJ2JjJykge1xuICAgICAgaWYgKHR5cGUgPT09ICdyZWdpc3RlcicgJiYgbXNnLnByb2ZpbGUpIHtcbiAgICAgICAgY29uc3QgcCA9IG1zZy5wcm9maWxlIGFzIHsgaWQ6IHN0cmluZzsgdGFnOiBzdHJpbmc7IG5hbWU6IHN0cmluZzsgYXZhdGFyOiBzdHJpbmc7IGxldmVsOiBudW1iZXI7IHRyb3BoaWVzOiBudW1iZXIgfTtcbiAgICAgICAgaWYgKHAuaWQgJiYgKCF0aGlzLmxvY2FsUHJvZmlsZSB8fCBwLmlkICE9PSB0aGlzLmxvY2FsUHJvZmlsZS5pZCkpIHtcbiAgICAgICAgICB0aGlzLnRhYlBlZXJzLnNldChwLmlkLCB7XG4gICAgICAgICAgICBpZDogcC5pZCxcbiAgICAgICAgICAgIHRhZzogcC50YWcsXG4gICAgICAgICAgICBuYW1lOiBwLm5hbWUsXG4gICAgICAgICAgICBhdmF0YXI6IHAuYXZhdGFyLFxuICAgICAgICAgICAgbGV2ZWw6IHAubGV2ZWwsXG4gICAgICAgICAgICB0cm9waGllczogcC50cm9waGllcyxcbiAgICAgICAgICAgIHN0YXR1czogbXNnLnN0YXR1cyA9PT0gJ2luLW1hdGNoJyA/ICdpbi1tYXRjaCcgOiAnb25saW5lJyxcbiAgICAgICAgICAgIHN0YXR1c0RldGFpbDogbXNnLnN0YXR1cyA9PT0gJ2luLW1hdGNoJyA/ICdJbiBhIE1hdGNoJyA6ICdPbmxpbmUgTm93JyxcbiAgICAgICAgICB9KTtcbiAgICAgICAgICAvLyBSZXBseSB3aXRoIG91ciBwcmVzZW5jZSBzbyB0aGUgb3RoZXIgdGFiIGtub3dzIGFib3V0IHVzIHRvb1xuICAgICAgICAgIGlmICh0aGlzLmxvY2FsUHJvZmlsZSkge1xuICAgICAgICAgICAgdGhpcy5iYz8ucG9zdE1lc3NhZ2Uoe1xuICAgICAgICAgICAgICB0eXBlOiAnYmNfcGVlcl9hY2snLFxuICAgICAgICAgICAgICBmcm9tOiB0aGlzLmNsaWVudElkLFxuICAgICAgICAgICAgICBzdGF0dXM6IHRoaXMubG9jYWxQcmVzZW5jZVN0YXR1cyxcbiAgICAgICAgICAgICAgcHJvZmlsZToge1xuICAgICAgICAgICAgICAgIGlkOiB0aGlzLmxvY2FsUHJvZmlsZS5pZCxcbiAgICAgICAgICAgICAgICB0YWc6IHRoaXMubG9jYWxQcm9maWxlLnRhZyxcbiAgICAgICAgICAgICAgICBuYW1lOiB0aGlzLmxvY2FsUHJvZmlsZS5uYW1lLFxuICAgICAgICAgICAgICAgIGF2YXRhcjogdGhpcy5sb2NhbFByb2ZpbGUuYXZhdGFyLFxuICAgICAgICAgICAgICAgIGxldmVsOiB0aGlzLmxvY2FsUHJvZmlsZS5sZXZlbCxcbiAgICAgICAgICAgICAgICB0cm9waGllczogdGhpcy5sb2NhbFByb2ZpbGUudHJvcGhpZXMsXG4gICAgICAgICAgICAgIH0sXG4gICAgICAgICAgICB9KTtcbiAgICAgICAgICB9XG4gICAgICAgICAgdGhpcy5jYWxsYmFja3Mub25QcmVzZW5jZVVwZGF0ZT8uKHRoaXMudGFiUGVlcnMuZ2V0KHAuaWQpISk7XG4gICAgICAgIH1cbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuXG4gICAgICBpZiAodHlwZSA9PT0gJ2JjX3BlZXJfYWNrJyAmJiBtc2cucHJvZmlsZSkge1xuICAgICAgICBjb25zdCBwID0gbXNnLnByb2ZpbGUgYXMgeyBpZDogc3RyaW5nOyB0YWc6IHN0cmluZzsgbmFtZTogc3RyaW5nOyBhdmF0YXI6IHN0cmluZzsgbGV2ZWw6IG51bWJlcjsgdHJvcGhpZXM6IG51bWJlciB9O1xuICAgICAgICBpZiAocC5pZCAmJiAoIXRoaXMubG9jYWxQcm9maWxlIHx8IHAuaWQgIT09IHRoaXMubG9jYWxQcm9maWxlLmlkKSkge1xuICAgICAgICAgIGNvbnN0IGVudHJ5OiBVc2VyU2VhcmNoUmVzdWx0ID0ge1xuICAgICAgICAgICAgaWQ6IHAuaWQsXG4gICAgICAgICAgICB0YWc6IHAudGFnLFxuICAgICAgICAgICAgbmFtZTogcC5uYW1lLFxuICAgICAgICAgICAgYXZhdGFyOiBwLmF2YXRhcixcbiAgICAgICAgICAgIGxldmVsOiBwLmxldmVsLFxuICAgICAgICAgICAgdHJvcGhpZXM6IHAudHJvcGhpZXMsXG4gICAgICAgICAgICBzdGF0dXM6IG1zZy5zdGF0dXMgPT09ICdpbi1tYXRjaCcgPyAnaW4tbWF0Y2gnIDogJ29ubGluZScsXG4gICAgICAgICAgICBzdGF0dXNEZXRhaWw6IG1zZy5zdGF0dXMgPT09ICdpbi1tYXRjaCcgPyAnSW4gYSBNYXRjaCcgOiAnT25saW5lIE5vdycsXG4gICAgICAgICAgfTtcbiAgICAgICAgICB0aGlzLnRhYlBlZXJzLnNldChwLmlkLCBlbnRyeSk7XG4gICAgICAgICAgdGhpcy5jYWxsYmFja3Mub25QcmVzZW5jZVVwZGF0ZT8uKGVudHJ5KTtcbiAgICAgICAgfVxuICAgICAgICByZXR1cm47XG4gICAgICB9XG5cbiAgICAgIGlmICh0eXBlID09PSAnYmNfZnJpZW5kX3JlcXVlc3QnICYmIHRoaXMubG9jYWxQcm9maWxlICYmIG1zZy50YXJnZXRJZCA9PT0gdGhpcy5sb2NhbFByb2ZpbGUuaWQgJiYgbXNnLnJlcXVlc3QpIHtcbiAgICAgICAgdGhpcy5jYWxsYmFja3Mub25GcmllbmRSZXF1ZXN0UmVjZWl2ZWQ/Lihtc2cucmVxdWVzdCBhcyBGcmllbmRSZXF1ZXN0KTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuXG4gICAgICBpZiAodHlwZSA9PT0gJ2JjX2ZyaWVuZF9hY2NlcHQnICYmIHRoaXMubG9jYWxQcm9maWxlICYmIG1zZy50YXJnZXRJZCA9PT0gdGhpcy5sb2NhbFByb2ZpbGUuaWQgJiYgbXNnLmZyaWVuZCkge1xuICAgICAgICB0aGlzLmNhbGxiYWNrcy5vbkZyaWVuZFJlcXVlc3RBY2NlcHRlZD8uKG1zZy5mcmllbmQgYXMgRnJpZW5kRW50cnkpO1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG5cbiAgICAgIGlmICh0eXBlID09PSAnZnJpZW5kX2ludml0ZScgJiYgdGhpcy5sb2NhbFByb2ZpbGUgJiYgbXNnLnRhcmdldElkID09PSB0aGlzLmxvY2FsUHJvZmlsZS5pZCAmJiBtc2cucGxheWVyKSB7XG4gICAgICAgIGNvbnN0IHAgPSBtc2cucGxheWVyIGFzIHsgaWQ6IHN0cmluZzsgbmFtZTogc3RyaW5nOyBhdmF0YXI6IHN0cmluZzsgbGV2ZWw6IG51bWJlciB9O1xuICAgICAgICB0aGlzLmNhbGxiYWNrcy5vbkZyaWVuZEludml0ZVJlY2VpdmVkPy4oe1xuICAgICAgICAgIGlkOiBgaW52XyR7RGF0ZS5ub3coKX1gLFxuICAgICAgICAgIGZyb21JZDogcC5pZCxcbiAgICAgICAgICBmcm9tTmFtZTogcC5uYW1lLFxuICAgICAgICAgIGZyb21BdmF0YXI6IHAuYXZhdGFyLFxuICAgICAgICAgIGZyb21MZXZlbDogcC5sZXZlbCxcbiAgICAgICAgICByb29tQ29kZTogU3RyaW5nKG1zZy5jb2RlIHx8ICcnKSxcbiAgICAgICAgICBtb2RlOiAobXNnLm1vZGUgYXMgR2FtZU1vZGUpIHx8ICdjbGFzc2ljJyxcbiAgICAgICAgICB0czogRGF0ZS5ub3coKSxcbiAgICAgICAgfSk7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICB9XG5cbiAgICAvLyA9PT09PSBST09NICYgTUFUQ0hNQUtJTkcgTUVTU0FHRVMgPT09PT1cbiAgICBpZiAodHlwZSA9PT0gJ3Jvb21fY3JlYXRlZCcgJiYgbXNnLmNvZGUpIHtcbiAgICAgIHRoaXMucm9vbUNvZGUgPSBTdHJpbmcobXNnLmNvZGUpO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25Sb29tQ3JlYXRlZD8uKHRoaXMucm9vbUNvZGUpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGlmICh0eXBlID09PSAncm9vbV9lcnJvcicpIHtcbiAgICAgIGlmICh0aGlzLmpvaW5UaW1lb3V0VGltZXIgIT09IG51bGwpIHtcbiAgICAgICAgd2luZG93LmNsZWFyVGltZW91dCh0aGlzLmpvaW5UaW1lb3V0VGltZXIpO1xuICAgICAgICB0aGlzLmpvaW5UaW1lb3V0VGltZXIgPSBudWxsO1xuICAgICAgfVxuICAgICAgdGhpcy5yb29tQ29kZSA9IG51bGw7XG4gICAgICB0aGlzLmNvbm5lY3RlZCA9IGZhbHNlO1xuICAgICAgY29uc3QgZXJyTXNnID0gU3RyaW5nKG1zZy5tZXNzYWdlIHx8ICdDb3VsZCBub3Qgam9pbiByb29tLicpO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25TdGF0dXM/LihlcnJNc2cpO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25Sb29tRXJyb3I/LihlcnJNc2cpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIC8vIFNlcnZlci1tYXRjaGVkIDF2MVxuICAgIGlmICh0eXBlID09PSAnbWF0Y2hfZm91bmQnICYmIHRoaXMuc2VhcmNoVGltZXIgIT09IG51bGwgJiYgIXRoaXMuY29ubmVjdGVkKSB7XG4gICAgICB3aW5kb3cuY2xlYXJUaW1lb3V0KHRoaXMuc2VhcmNoVGltZXIpO1xuICAgICAgdGhpcy5zZWFyY2hUaW1lciA9IG51bGw7XG4gICAgICB0aGlzLnJvb21Db2RlID0gU3RyaW5nKG1zZy5jb2RlIHx8ICcnKTtcbiAgICAgIHRoaXMubG9jYWxQbGF5ZXIgPSBtc2cubG9jYWxQbGF5ZXIgPT09IDIgPyAyIDogMTtcbiAgICAgIHRoaXMuY29ubmVjdGVkID0gdHJ1ZTtcbiAgICAgIHRoaXMub3Bwb25lbnRJc0JvdCA9IGZhbHNlO1xuICAgICAgdGhpcy5hY3RpdmVNb2RlID0gKG1zZy5tb2RlIGFzIEdhbWVNb2RlKSB8fCAnY2xhc3NpYyc7XG4gICAgICBjb25zdCBwID0gbXNnLnBsYXllciBhcyB7IGlkPzogc3RyaW5nOyBuYW1lOiBzdHJpbmc7IGF2YXRhcjogc3RyaW5nOyBsZXZlbDogbnVtYmVyIH07XG4gICAgICB0aGlzLm9wcG9uZW50ID0ge1xuICAgICAgICBpZDogcD8uaWQsXG4gICAgICAgIG5hbWU6IHA/Lm5hbWUgfHwgJ1BMQVlFUicsXG4gICAgICAgIGF2YXRhcjogcD8uYXZhdGFyIHx8ICdhc3NldHMvYXZhdGFyX2dpcmwucG5nJyxcbiAgICAgICAgbGV2ZWw6IHA/LmxldmVsIHx8IDEsXG4gICAgICAgIGlzQm90OiBmYWxzZSxcbiAgICAgIH07XG4gICAgICB0aGlzLmNhbGxiYWNrcy5vbk1hdGNoRm91bmQ/Lih0aGlzLmxvY2FsUGxheWVyLCB0aGlzLm9wcG9uZW50LCB0aGlzLmFjdGl2ZU1vZGUsIGZhbHNlKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICAvLyBDcm9zcy10YWIgbWF0Y2htYWtpbmcgcGFpcmluZ1xuICAgIGlmICh0eXBlID09PSAnbWF0Y2hfc2VhcmNoJyAmJiB0aGlzLnNlYXJjaFRpbWVyICE9PSBudWxsICYmICF0aGlzLmNvbm5lY3RlZCAmJiB0aGlzLmxvY2FsUHJvZmlsZSkge1xuICAgICAgY29uc3QgY29kZSA9IGdlbmVyYXRlUm9vbUNvZGUoKTtcbiAgICAgIHRoaXMucm9vbUNvZGUgPSBjb2RlO1xuICAgICAgdGhpcy5sb2NhbFBsYXllciA9IDE7XG4gICAgICB0aGlzLmNvbm5lY3RlZCA9IHRydWU7XG4gICAgICB0aGlzLm9wcG9uZW50SXNCb3QgPSBmYWxzZTtcbiAgICAgIHdpbmRvdy5jbGVhclRpbWVvdXQodGhpcy5zZWFyY2hUaW1lcik7XG4gICAgICB0aGlzLnNlYXJjaFRpbWVyID0gbnVsbDtcblxuICAgICAgY29uc3QgcCA9IG1zZy5wbGF5ZXIgYXMgeyBpZD86IHN0cmluZzsgbmFtZTogc3RyaW5nOyBhdmF0YXI6IHN0cmluZzsgbGV2ZWw6IG51bWJlciB9O1xuICAgICAgdGhpcy5vcHBvbmVudCA9IHtcbiAgICAgICAgaWQ6IHA/LmlkLFxuICAgICAgICBuYW1lOiBwPy5uYW1lIHx8ICdQTEFZRVIgMicsXG4gICAgICAgIGF2YXRhcjogcD8uYXZhdGFyIHx8ICdhc3NldHMvYXZhdGFyX2dpcmwucG5nJyxcbiAgICAgICAgbGV2ZWw6IHA/LmxldmVsIHx8IDEsXG4gICAgICAgIGlzQm90OiBmYWxzZSxcbiAgICAgIH07XG5cbiAgICAgIHRoaXMuc2VuZFJhdyh7XG4gICAgICAgIHR5cGU6ICdtYXRjaF9hY2NlcHQnLFxuICAgICAgICBjb2RlLFxuICAgICAgICBtb2RlOiB0aGlzLmFjdGl2ZU1vZGUsXG4gICAgICAgIHBsYXllcjoge1xuICAgICAgICAgIGlkOiB0aGlzLmxvY2FsUHJvZmlsZS5pZCxcbiAgICAgICAgICBuYW1lOiB0aGlzLmxvY2FsUHJvZmlsZS5uYW1lLFxuICAgICAgICAgIGF2YXRhcjogdGhpcy5sb2NhbFByb2ZpbGUuYXZhdGFyLFxuICAgICAgICAgIGxldmVsOiB0aGlzLmxvY2FsUHJvZmlsZS5sZXZlbCxcbiAgICAgICAgfSxcbiAgICAgIH0pO1xuXG4gICAgICB0aGlzLmNhbGxiYWNrcy5vbk1hdGNoRm91bmQ/LigxLCB0aGlzLm9wcG9uZW50LCB0aGlzLmFjdGl2ZU1vZGUsIGZhbHNlKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBpZiAodHlwZSA9PT0gJ21hdGNoX2FjY2VwdCcgJiYgdGhpcy5zZWFyY2hUaW1lciAhPT0gbnVsbCAmJiAhdGhpcy5jb25uZWN0ZWQpIHtcbiAgICAgIHdpbmRvdy5jbGVhclRpbWVvdXQodGhpcy5zZWFyY2hUaW1lcik7XG4gICAgICB0aGlzLnNlYXJjaFRpbWVyID0gbnVsbDtcbiAgICAgIHRoaXMucm9vbUNvZGUgPSBTdHJpbmcobXNnLmNvZGUgfHwgJycpO1xuICAgICAgdGhpcy5sb2NhbFBsYXllciA9IDI7XG4gICAgICB0aGlzLmNvbm5lY3RlZCA9IHRydWU7XG4gICAgICB0aGlzLm9wcG9uZW50SXNCb3QgPSBmYWxzZTtcbiAgICAgIHRoaXMuYWN0aXZlTW9kZSA9IChtc2cubW9kZSBhcyBHYW1lTW9kZSkgfHwgJ2NsYXNzaWMnO1xuICAgICAgY29uc3QgcCA9IG1zZy5wbGF5ZXIgYXMgeyBpZD86IHN0cmluZzsgbmFtZTogc3RyaW5nOyBhdmF0YXI6IHN0cmluZzsgbGV2ZWw6IG51bWJlciB9O1xuICAgICAgdGhpcy5vcHBvbmVudCA9IHtcbiAgICAgICAgaWQ6IHA/LmlkLFxuICAgICAgICBuYW1lOiBwPy5uYW1lIHx8ICdQTEFZRVIgMScsXG4gICAgICAgIGF2YXRhcjogcD8uYXZhdGFyIHx8ICdhc3NldHMvYXZhdGFyX2JveS5wbmcnLFxuICAgICAgICBsZXZlbDogcD8ubGV2ZWwgfHwgMSxcbiAgICAgICAgaXNCb3Q6IGZhbHNlLFxuICAgICAgfTtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uTWF0Y2hGb3VuZD8uKDIsIHRoaXMub3Bwb25lbnQsIHRoaXMuYWN0aXZlTW9kZSwgZmFsc2UpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIC8vIFJvb20gam9pbiBoYW5kc2hha2UgKGhvc3QgcmVjZWl2ZXMgcm9vbV9qb2luKVxuICAgIGlmICh0eXBlID09PSAncm9vbV9qb2luJyAmJiB0aGlzLnJvb21Db2RlICYmIG1zZy5jb2RlID09PSB0aGlzLnJvb21Db2RlICYmIHRoaXMubG9jYWxQbGF5ZXIgPT09IDEgJiYgdGhpcy5sb2NhbFByb2ZpbGUpIHtcbiAgICAgIGNvbnN0IHAgPSBtc2cucGxheWVyIGFzIHsgaWQ/OiBzdHJpbmc7IG5hbWU6IHN0cmluZzsgYXZhdGFyOiBzdHJpbmc7IGxldmVsOiBudW1iZXIgfTtcbiAgICAgIHRoaXMub3Bwb25lbnQgPSB7XG4gICAgICAgIGlkOiBwPy5pZCxcbiAgICAgICAgbmFtZTogcD8ubmFtZSB8fCAnRlJJRU5EJyxcbiAgICAgICAgYXZhdGFyOiBwPy5hdmF0YXIgfHwgJ2Fzc2V0cy9hdmF0YXJfZ2lybC5wbmcnLFxuICAgICAgICBsZXZlbDogcD8ubGV2ZWwgfHwgMSxcbiAgICAgICAgaXNCb3Q6IGZhbHNlLFxuICAgICAgfTtcbiAgICAgIHRoaXMuY29ubmVjdGVkID0gdHJ1ZTtcbiAgICAgIHRoaXMub3Bwb25lbnRJc0JvdCA9IGZhbHNlO1xuXG4gICAgICBpZiAodHJhbnNwb3J0ID09PSAnYmMnKSB7XG4gICAgICAgIHRoaXMuc2VuZFJhdyh7XG4gICAgICAgICAgdHlwZTogJ3Jvb21fd2VsY29tZScsXG4gICAgICAgICAgY29kZTogdGhpcy5yb29tQ29kZSxcbiAgICAgICAgICBtb2RlOiB0aGlzLmFjdGl2ZU1vZGUsXG4gICAgICAgICAgcGxheWVyOiB7XG4gICAgICAgICAgICBpZDogdGhpcy5sb2NhbFByb2ZpbGUuaWQsXG4gICAgICAgICAgICBuYW1lOiB0aGlzLmxvY2FsUHJvZmlsZS5uYW1lLFxuICAgICAgICAgICAgYXZhdGFyOiB0aGlzLmxvY2FsUHJvZmlsZS5hdmF0YXIsXG4gICAgICAgICAgICBsZXZlbDogdGhpcy5sb2NhbFByb2ZpbGUubGV2ZWwsXG4gICAgICAgICAgfSxcbiAgICAgICAgfSk7XG4gICAgICB9XG4gICAgICB0aGlzLmNhbGxiYWNrcy5vblJvb21Kb2luZWQ/Lih0aGlzLnJvb21Db2RlLCAxLCB0aGlzLm9wcG9uZW50KTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICAvLyBHdWVzdCByZWNlaXZlcyByb29tX3dlbGNvbWUgZnJvbSBob3N0L3NlcnZlclxuICAgIGlmICh0eXBlID09PSAncm9vbV93ZWxjb21lJyAmJiB0aGlzLnJvb21Db2RlICYmIG1zZy5jb2RlID09PSB0aGlzLnJvb21Db2RlICYmIHRoaXMubG9jYWxQbGF5ZXIgPT09IDIpIHtcbiAgICAgIGlmICh0aGlzLmpvaW5UaW1lb3V0VGltZXIgIT09IG51bGwpIHtcbiAgICAgICAgd2luZG93LmNsZWFyVGltZW91dCh0aGlzLmpvaW5UaW1lb3V0VGltZXIpO1xuICAgICAgICB0aGlzLmpvaW5UaW1lb3V0VGltZXIgPSBudWxsO1xuICAgICAgfVxuICAgICAgY29uc3QgcCA9IG1zZy5wbGF5ZXIgYXMgeyBpZD86IHN0cmluZzsgbmFtZTogc3RyaW5nOyBhdmF0YXI6IHN0cmluZzsgbGV2ZWw6IG51bWJlciB9O1xuICAgICAgdGhpcy5hY3RpdmVNb2RlID0gKG1zZy5tb2RlIGFzIEdhbWVNb2RlKSB8fCAnY2xhc3NpYyc7XG4gICAgICB0aGlzLm9wcG9uZW50ID0ge1xuICAgICAgICBpZDogcD8uaWQsXG4gICAgICAgIG5hbWU6IHA/Lm5hbWUgfHwgJ0hPU1QnLFxuICAgICAgICBhdmF0YXI6IHA/LmF2YXRhciB8fCAnYXNzZXRzL2F2YXRhcl9ib3kucG5nJyxcbiAgICAgICAgbGV2ZWw6IHA/LmxldmVsIHx8IDEsXG4gICAgICAgIGlzQm90OiBmYWxzZSxcbiAgICAgIH07XG4gICAgICB0aGlzLmNvbm5lY3RlZCA9IHRydWU7XG4gICAgICB0aGlzLm9wcG9uZW50SXNCb3QgPSBmYWxzZTtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uUm9vbUpvaW5lZD8uKHRoaXMucm9vbUNvZGUsIDIsIHRoaXMub3Bwb25lbnQpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIC8vIElnbm9yZSByb29tLXNjb3BlZCBtZXNzYWdlcyBmcm9tIG90aGVyIHJvb21zXG4gICAgaWYgKHRoaXMucm9vbUNvZGUgJiYgbXNnLnJvb21Db2RlICYmIG1zZy5yb29tQ29kZSAhPT0gdGhpcy5yb29tQ29kZSkgcmV0dXJuO1xuXG4gICAgaWYgKHR5cGUgPT09ICdyb29tX3JlYWR5Jykge1xuICAgICAgdGhpcy5vcHBvbmVudFJlYWR5ID0gQm9vbGVhbihtc2cucmVhZHkpO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25PcHBvbmVudFJlYWR5Py4odGhpcy5vcHBvbmVudFJlYWR5KTtcbiAgICAgIHRoaXMuY2hlY2tTdGFydFByaXZhdGVNYXRjaCgpO1xuICAgIH0gZWxzZSBpZiAodHlwZSA9PT0gJ3N0cmlrZXJfbW92ZScpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uUmVtb3RlU3RyaWtlck1vdmU/LihOdW1iZXIobXNnLngpKTtcbiAgICB9IGVsc2UgaWYgKHR5cGUgPT09ICdzaG90JyAmJiBtc2cuc2hvdCkge1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25SZW1vdGVTaG90Py4obXNnLnNob3QgYXMgU2hvdFBhY2tldCk7XG4gICAgfSBlbHNlIGlmICh0eXBlID09PSAnc3RhdGVfc3luYycgJiYgbXNnLnN5bmMpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uU3RhdGVTeW5jPy4obXNnLnN5bmMgYXMgU3RhdGVTeW5jUGFja2V0KTtcbiAgICB9IGVsc2UgaWYgKHR5cGUgPT09ICdjaGF0Jykge1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25DaGF0Py4oKG1zZy5zZW5kZXIgYXMgUGxheWVySWQpIHx8IDIsIFN0cmluZyhtc2cudGV4dCB8fCAnJykpO1xuICAgIH0gZWxzZSBpZiAodHlwZSA9PT0gJ3ZvaWNlX3NpZ25hbCcgJiYgbXNnLnBheWxvYWQpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uVm9pY2VTaWduYWw/Lihtc2cucGF5bG9hZCBhcyBWb2ljZVNpZ25hbFBheWxvYWQpO1xuICAgIH0gZWxzZSBpZiAodHlwZSA9PT0gJ3JlbWF0Y2hfcmVxdWVzdCcpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uUmVtYXRjaFJlcXVlc3Q/LigpO1xuICAgIH0gZWxzZSBpZiAodHlwZSA9PT0gJ3JlbWF0Y2hfYWNjZXB0Jykge1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25SZW1hdGNoU3RhcnQ/LigpO1xuICAgIH0gZWxzZSBpZiAodHlwZSA9PT0gJ3Jvb21fbGVhdmUnKSB7XG4gICAgICB0aGlzLmNvbm5lY3RlZCA9IGZhbHNlO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25PcHBvbmVudExlZnQ/LigpO1xuICAgIH1cbiAgfVxufVxuIiwgImltcG9ydCB7IGdldENvaW5TZXREZWYsIGdldFN0cmlrZXJEZWYgfSBmcm9tICcuL2Nvc21ldGljcyc7XG5pbXBvcnQgeyBDYXJyb21QaHlzaWNzV29ybGQsIGdldFBvY2tldHMgfSBmcm9tICcuL3BoeXNpY3MnO1xuaW1wb3J0IHsgQWltU3RhdGUsIENvaW5TZXRJZCwgUGllY2UsIFBsYXllcklkLCBTdHJpa2VyU2tpbiB9IGZyb20gJy4vdHlwZXMnO1xuXG5pbnRlcmZhY2UgUGFydGljbGUge1xuICB4OiBudW1iZXI7IC8vIG5vcm1hbGl6ZWQgYm9hcmQgY29vcmRzICgwLi4xKVxuICB5OiBudW1iZXI7XG4gIHZ4OiBudW1iZXI7XG4gIHZ5OiBudW1iZXI7XG4gIGxpZmU6IG51bWJlcjtcbiAgbWF4TGlmZTogbnVtYmVyO1xuICBzaXplOiBudW1iZXI7XG4gIGNvbG9yOiBzdHJpbmc7XG4gIGtpbmQ6ICdzcGFyaycgfCAnZHVzdCcgfCAncmluZycgfCAncGV0YWwnO1xufVxuXG5pbnRlcmZhY2UgVHJhaWxQb2ludCB7XG4gIHg6IG51bWJlcjtcbiAgeTogbnVtYmVyO1xuICBsaWZlOiBudW1iZXI7XG4gIG1heExpZmU6IG51bWJlcjtcbiAgY29sb3I6IHN0cmluZztcbiAgc2l6ZTogbnVtYmVyO1xufVxuXG5leHBvcnQgaW50ZXJmYWNlIEJvYXJkTGF5b3V0IHtcbiAgY2FudmFzVzogbnVtYmVyO1xuICBjYW52YXNIOiBudW1iZXI7XG4gIGRwcjogbnVtYmVyO1xuICBvdXRlclg6IG51bWJlcjtcbiAgb3V0ZXJZOiBudW1iZXI7XG4gIG91dGVyU2l6ZTogbnVtYmVyO1xuICBmcmFtZVdpZHRoOiBudW1iZXI7XG4gIHBsYXlYOiBudW1iZXI7XG4gIHBsYXlZOiBudW1iZXI7XG4gIHBsYXlTaXplOiBudW1iZXI7XG59XG5cbmV4cG9ydCBjbGFzcyBDYXJyb21SZW5kZXJlciB7XG4gIHByaXZhdGUgY2FudmFzOiBIVE1MQ2FudmFzRWxlbWVudDtcbiAgcHJpdmF0ZSBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRDtcbiAgcHJpdmF0ZSB3b29kSW1nOiBIVE1MSW1hZ2VFbGVtZW50IHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgd29vZExvYWRlZCA9IGZhbHNlO1xuXG4gIHByaXZhdGUgYm9hcmRDYWNoZTogSFRNTENhbnZhc0VsZW1lbnQgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBjYWNoZWRQbGF5U2l6ZSA9IDA7XG4gIHByaXZhdGUgY2FjaGVkRHByID0gMDtcblxuICBwdWJsaWMgbGF5b3V0OiBCb2FyZExheW91dCA9IHtcbiAgICBjYW52YXNXOiA2MDAsXG4gICAgY2FudmFzSDogNjAwLFxuICAgIGRwcjogMSxcbiAgICBvdXRlclg6IDAsXG4gICAgb3V0ZXJZOiAwLFxuICAgIG91dGVyU2l6ZTogNjAwLFxuICAgIGZyYW1lV2lkdGg6IDMwLFxuICAgIHBsYXlYOiAzMCxcbiAgICBwbGF5WTogMzAsXG4gICAgcGxheVNpemU6IDU0MCxcbiAgfTtcblxuICBwcml2YXRlIHBhcnRpY2xlczogUGFydGljbGVbXSA9IFtdO1xuICBwcml2YXRlIHRyYWlsOiBUcmFpbFBvaW50W10gPSBbXTtcbiAgcHJpdmF0ZSB0cmFpbEVtaXRBY2N1bSA9IDA7XG4gIHByaXZhdGUgdGltZSA9IDA7XG5cbiAgY29uc3RydWN0b3IoY2FudmFzOiBIVE1MQ2FudmFzRWxlbWVudCkge1xuICAgIHRoaXMuY2FudmFzID0gY2FudmFzO1xuICAgIGNvbnN0IGN0eCA9IGNhbnZhcy5nZXRDb250ZXh0KCcyZCcpO1xuICAgIGlmICghY3R4KSB0aHJvdyBuZXcgRXJyb3IoJzJEIGNhbnZhcyBjb250ZXh0IHVuYXZhaWxhYmxlJyk7XG4gICAgdGhpcy5jdHggPSBjdHg7XG5cbiAgICBjb25zdCBpbWcgPSBuZXcgSW1hZ2UoKTtcbiAgICBpbWcuc3JjID0gJ2Fzc2V0cy9ib2FyZF93b29kLnBuZyc7XG4gICAgaW1nLm9ubG9hZCA9ICgpID0+IHtcbiAgICAgIHRoaXMud29vZEltZyA9IGltZztcbiAgICAgIHRoaXMud29vZExvYWRlZCA9IHRydWU7XG4gICAgICB0aGlzLmJvYXJkQ2FjaGUgPSBudWxsO1xuICAgIH07XG4gIH1cblxuICBwdWJsaWMgcmVzaXplKGNzc1c6IG51bWJlciwgY3NzSDogbnVtYmVyKTogdm9pZCB7XG4gICAgY29uc3QgZHByID0gTWF0aC5taW4od2luZG93LmRldmljZVBpeGVsUmF0aW8gfHwgMSwgMik7XG4gICAgY29uc3QgdyA9IE1hdGgubWF4KDE4MCwgTWF0aC5mbG9vcihjc3NXKSk7XG4gICAgY29uc3QgaCA9IE1hdGgubWF4KDE4MCwgTWF0aC5mbG9vcihjc3NIKSk7XG5cbiAgICB0aGlzLmNhbnZhcy53aWR0aCA9IE1hdGgucm91bmQodyAqIGRwcik7XG4gICAgdGhpcy5jYW52YXMuaGVpZ2h0ID0gTWF0aC5yb3VuZChoICogZHByKTtcbiAgICB0aGlzLmNhbnZhcy5zdHlsZS53aWR0aCA9IGAke3d9cHhgO1xuICAgIHRoaXMuY2FudmFzLnN0eWxlLmhlaWdodCA9IGAke2h9cHhgO1xuXG4gICAgY29uc3QgcGFkID0gTWF0aC5tYXgoNiwgTWF0aC5taW4odywgaCkgKiAwLjAyKTtcbiAgICBjb25zdCBvdXRlclNpemUgPSBNYXRoLmZsb29yKE1hdGgubWluKHcsIGgpIC0gcGFkICogMik7XG4gICAgY29uc3Qgb3V0ZXJYID0gTWF0aC5mbG9vcigodyAtIG91dGVyU2l6ZSkgLyAyKTtcbiAgICBjb25zdCBvdXRlclkgPSBNYXRoLmZsb29yKChoIC0gb3V0ZXJTaXplKSAvIDIpO1xuICAgIGNvbnN0IGZyYW1lV2lkdGggPSBNYXRoLm1heCgxNCwgTWF0aC5yb3VuZChvdXRlclNpemUgKiAwLjA1MikpO1xuICAgIGNvbnN0IHBsYXlTaXplID0gb3V0ZXJTaXplIC0gZnJhbWVXaWR0aCAqIDI7XG4gICAgY29uc3QgcGxheVggPSBvdXRlclggKyBmcmFtZVdpZHRoO1xuICAgIGNvbnN0IHBsYXlZID0gb3V0ZXJZICsgZnJhbWVXaWR0aDtcblxuICAgIHRoaXMubGF5b3V0ID0ge1xuICAgICAgY2FudmFzVzogdyxcbiAgICAgIGNhbnZhc0g6IGgsXG4gICAgICBkcHIsXG4gICAgICBvdXRlclgsXG4gICAgICBvdXRlclksXG4gICAgICBvdXRlclNpemUsXG4gICAgICBmcmFtZVdpZHRoLFxuICAgICAgcGxheVgsXG4gICAgICBwbGF5WSxcbiAgICAgIHBsYXlTaXplLFxuICAgIH07XG5cbiAgICBpZiAodGhpcy5jYWNoZWRQbGF5U2l6ZSAhPT0gcGxheVNpemUgfHwgdGhpcy5jYWNoZWREcHIgIT09IGRwcikge1xuICAgICAgdGhpcy5ib2FyZENhY2hlID0gbnVsbDtcbiAgICB9XG4gIH1cblxuICBwdWJsaWMgY2xpZW50VG9Cb2FyZChjbGllbnRYOiBudW1iZXIsIGNsaWVudFk6IG51bWJlcik6IHsgeDogbnVtYmVyOyB5OiBudW1iZXIgfSB7XG4gICAgY29uc3QgcmVjdCA9IHRoaXMuY2FudmFzLmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpO1xuICAgIGNvbnN0IGxvY2FsWCA9IGNsaWVudFggLSByZWN0LmxlZnQ7XG4gICAgY29uc3QgbG9jYWxZID0gY2xpZW50WSAtIHJlY3QudG9wO1xuICAgIHJldHVybiB7XG4gICAgICB4OiAobG9jYWxYIC0gdGhpcy5sYXlvdXQucGxheVgpIC8gdGhpcy5sYXlvdXQucGxheVNpemUsXG4gICAgICB5OiAobG9jYWxZIC0gdGhpcy5sYXlvdXQucGxheVkpIC8gdGhpcy5sYXlvdXQucGxheVNpemUsXG4gICAgfTtcbiAgfVxuXG4gIHB1YmxpYyBzcGF3bkNvbGxpc2lvblBhcnRpY2xlcyhcbiAgICB4OiBudW1iZXIsXG4gICAgeTogbnVtYmVyLFxuICAgIHNwZWVkOiBudW1iZXIsXG4gICAga2luZDogJ2NvaW4tY29pbicgfCAnc3RyaWtlci1jb2luJyB8ICdjdXNoaW9uJ1xuICApOiB2b2lkIHtcbiAgICBjb25zdCBpbnRlbnNpdHkgPSBNYXRoLm1heCgwLjIyLCBNYXRoLm1pbigxLCBzcGVlZCAvIDEuNDUpKTtcbiAgICBjb25zdCBzcGFya0NvdW50ID0ga2luZCA9PT0gJ2N1c2hpb24nID8gTWF0aC5yb3VuZCgyICsgaW50ZW5zaXR5ICogMykgOiBNYXRoLnJvdW5kKDMgKyBpbnRlbnNpdHkgKiA2KTtcbiAgICBjb25zdCBkdXN0Q291bnQgPSBNYXRoLnJvdW5kKDIgKyBpbnRlbnNpdHkgKiA0KTtcblxuICAgIGNvbnN0IHNwYXJrQ29sb3JzID1cbiAgICAgIGtpbmQgPT09ICdzdHJpa2VyLWNvaW4nXG4gICAgICAgID8gWycjZmZmOWVjJywgJyNmZmQ3ODInLCAnI2ZmYjZjOSddXG4gICAgICAgIDoga2luZCA9PT0gJ2NvaW4tY29pbidcbiAgICAgICAgICA/IFsnI2ZmZmRmNicsICcjZmZlNGE4JywgJyNmZmQxZGMnXVxuICAgICAgICAgIDogWycjZmZmM2UwJywgJyNmN2Q2ZDAnXTtcblxuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgc3BhcmtDb3VudDsgaSsrKSB7XG4gICAgICBjb25zdCBhID0gTWF0aC5yYW5kb20oKSAqIE1hdGguUEkgKiAyO1xuICAgICAgY29uc3Qgc3BkID0gKDAuMTEgKyBNYXRoLnJhbmRvbSgpICogMC4yNikgKiBpbnRlbnNpdHk7XG4gICAgICB0aGlzLnBhcnRpY2xlcy5wdXNoKHtcbiAgICAgICAgeCxcbiAgICAgICAgeSxcbiAgICAgICAgdng6IE1hdGguY29zKGEpICogc3BkLFxuICAgICAgICB2eTogTWF0aC5zaW4oYSkgKiBzcGQsXG4gICAgICAgIGxpZmU6IDAsXG4gICAgICAgIG1heExpZmU6IDAuMTQgKyBNYXRoLnJhbmRvbSgpICogMC4xNCxcbiAgICAgICAgc2l6ZTogMS41ICsgTWF0aC5yYW5kb20oKSAqIDEuOCxcbiAgICAgICAgY29sb3I6IHNwYXJrQ29sb3JzW2kgJSBzcGFya0NvbG9ycy5sZW5ndGhdLFxuICAgICAgICBraW5kOiAnc3BhcmsnLFxuICAgICAgfSk7XG4gICAgfVxuXG4gICAgLy8gU29mdCBib3JpYy1wb3dkZXIgZHVzdCBwdWZmc1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgZHVzdENvdW50OyBpKyspIHtcbiAgICAgIGNvbnN0IGEgPSBNYXRoLnJhbmRvbSgpICogTWF0aC5QSSAqIDI7XG4gICAgICBjb25zdCBzcGQgPSAoMC4wMyArIE1hdGgucmFuZG9tKCkgKiAwLjA5KSAqIGludGVuc2l0eTtcbiAgICAgIHRoaXMucGFydGljbGVzLnB1c2goe1xuICAgICAgICB4OiB4ICsgKE1hdGgucmFuZG9tKCkgLSAwLjUpICogMC4wMTIsXG4gICAgICAgIHk6IHkgKyAoTWF0aC5yYW5kb20oKSAtIDAuNSkgKiAwLjAxMixcbiAgICAgICAgdng6IE1hdGguY29zKGEpICogc3BkLFxuICAgICAgICB2eTogTWF0aC5zaW4oYSkgKiBzcGQsXG4gICAgICAgIGxpZmU6IDAsXG4gICAgICAgIG1heExpZmU6IDAuMjIgKyBNYXRoLnJhbmRvbSgpICogMC4xOCxcbiAgICAgICAgc2l6ZTogMi4yICsgTWF0aC5yYW5kb20oKSAqIDMuNCxcbiAgICAgICAgY29sb3I6ICdyZ2JhKDI1NSwgMjUwLCAyNDUsIDAuNjUpJyxcbiAgICAgICAga2luZDogJ2R1c3QnLFxuICAgICAgfSk7XG4gICAgfVxuXG4gICAgaWYgKHRoaXMucGFydGljbGVzLmxlbmd0aCA+IDE1MCkge1xuICAgICAgdGhpcy5wYXJ0aWNsZXMuc3BsaWNlKDAsIHRoaXMucGFydGljbGVzLmxlbmd0aCAtIDE1MCk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHNwYXduUG9ja2V0Q2VsZWJyYXRpb24oeDogbnVtYmVyLCB5OiBudW1iZXIsIGlzUXVlZW46IGJvb2xlYW4sIGlzRm91bDogYm9vbGVhbik6IHZvaWQge1xuICAgIHRoaXMucGFydGljbGVzLnB1c2goe1xuICAgICAgeCxcbiAgICAgIHksXG4gICAgICB2eDogMCxcbiAgICAgIHZ5OiAwLFxuICAgICAgbGlmZTogMCxcbiAgICAgIG1heExpZmU6IGlzUXVlZW4gPyAwLjU1IDogMC4zOCxcbiAgICAgIHNpemU6IGlzUXVlZW4gPyAwLjA5MiA6IDAuMDY4LFxuICAgICAgY29sb3I6IGlzUXVlZW4gPyAnI2ZmNTQ3OCcgOiBpc0ZvdWwgPyAnI2Q5NmM3OCcgOiAnI2YzYzY2OScsXG4gICAgICBraW5kOiAncmluZycsXG4gICAgfSk7XG5cbiAgICBjb25zdCBjb3VudCA9IGlzUXVlZW4gPyAxOCA6IGlzRm91bCA/IDggOiAxMTtcbiAgICBjb25zdCBjb2xvcnMgPSBpc1F1ZWVuXG4gICAgICA/IFsnI2ZmNmI4YicsICcjZmZlMDgyJywgJyNmZmQxZGMnLCAnI2ZmZmZmZiddXG4gICAgICA6IGlzRm91bFxuICAgICAgICA/IFsnI2UwN2E4NCcsICcjYjg0YzVjJ11cbiAgICAgICAgOiBbJyNmZmQ5ODAnLCAnI2ZmYjdjOCcsICcjZmZmZmZmJ107XG5cbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IGNvdW50OyBpKyspIHtcbiAgICAgIGNvbnN0IGEgPSAoaSAvIGNvdW50KSAqIE1hdGguUEkgKiAyICsgKE1hdGgucmFuZG9tKCkgLSAwLjUpICogMC4yNTtcbiAgICAgIGNvbnN0IHNwZCA9IDAuMDggKyBNYXRoLnJhbmRvbSgpICogKGlzUXVlZW4gPyAwLjI4IDogMC4xOCk7XG4gICAgICB0aGlzLnBhcnRpY2xlcy5wdXNoKHtcbiAgICAgICAgeCxcbiAgICAgICAgeSxcbiAgICAgICAgdng6IE1hdGguY29zKGEpICogc3BkLFxuICAgICAgICB2eTogTWF0aC5zaW4oYSkgKiBzcGQsXG4gICAgICAgIGxpZmU6IDAsXG4gICAgICAgIG1heExpZmU6IDAuMzQgKyBNYXRoLnJhbmRvbSgpICogMC4yMixcbiAgICAgICAgc2l6ZTogaXNRdWVlbiA/IDMuMiArIE1hdGgucmFuZG9tKCkgKiAyLjIgOiAyLjEgKyBNYXRoLnJhbmRvbSgpICogMS44LFxuICAgICAgICBjb2xvcjogY29sb3JzW2kgJSBjb2xvcnMubGVuZ3RoXSxcbiAgICAgICAga2luZDogaXNRdWVlbiAmJiBpICUgMiA9PT0gMCA/ICdwZXRhbCcgOiAnc3BhcmsnLFxuICAgICAgfSk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIGVtaXRTdHJpa2VyVHJhaWwoeDogbnVtYmVyLCB5OiBudW1iZXIsIHNwZWVkOiBudW1iZXIsIHNraW46IFN0cmlrZXJTa2luLCBkdDogbnVtYmVyKTogdm9pZCB7XG4gICAgaWYgKHNwZWVkIDwgMC4yMikgcmV0dXJuO1xuICAgIHRoaXMudHJhaWxFbWl0QWNjdW0gKz0gZHQ7XG4gICAgaWYgKHRoaXMudHJhaWxFbWl0QWNjdW0gPCAwLjAxNCkgcmV0dXJuO1xuICAgIHRoaXMudHJhaWxFbWl0QWNjdW0gPSAwO1xuXG4gICAgY29uc3QgZGVmID0gZ2V0U3RyaWtlckRlZihza2luKTtcbiAgICBjb25zdCBjb2xvcnMgPSBkZWYucGFsZXR0ZS50cmFpbDtcbiAgICBjb25zdCBpbnRlbnNpdHkgPSBNYXRoLm1pbigxLCBzcGVlZCAvIDEuOCk7XG4gICAgdGhpcy50cmFpbC5wdXNoKHtcbiAgICAgIHg6IHggKyAoTWF0aC5yYW5kb20oKSAtIDAuNSkgKiAwLjAxMixcbiAgICAgIHk6IHkgKyAoTWF0aC5yYW5kb20oKSAtIDAuNSkgKiAwLjAxMixcbiAgICAgIGxpZmU6IDAsXG4gICAgICBtYXhMaWZlOiAwLjIyICsgaW50ZW5zaXR5ICogMC4xNCxcbiAgICAgIGNvbG9yOiBjb2xvcnNbTWF0aC5mbG9vcihNYXRoLnJhbmRvbSgpICogY29sb3JzLmxlbmd0aCldLFxuICAgICAgc2l6ZTogMC4wMTQgKyBpbnRlbnNpdHkgKiAwLjAxOCxcbiAgICB9KTtcbiAgICBpZiAodGhpcy50cmFpbC5sZW5ndGggPiA0OCkge1xuICAgICAgdGhpcy50cmFpbC5zcGxpY2UoMCwgdGhpcy50cmFpbC5sZW5ndGggLSA0OCk7XG4gICAgfVxuICB9XG5cbiAgcHVibGljIHVwZGF0ZVBhcnRpY2xlcyhkdDogbnVtYmVyKTogdm9pZCB7XG4gICAgdGhpcy50aW1lICs9IGR0O1xuICAgIGZvciAobGV0IGkgPSB0aGlzLnBhcnRpY2xlcy5sZW5ndGggLSAxOyBpID49IDA7IGktLSkge1xuICAgICAgY29uc3QgcCA9IHRoaXMucGFydGljbGVzW2ldO1xuICAgICAgcC5saWZlICs9IGR0O1xuICAgICAgaWYgKHAubGlmZSA+PSBwLm1heExpZmUpIHtcbiAgICAgICAgdGhpcy5wYXJ0aWNsZXMuc3BsaWNlKGksIDEpO1xuICAgICAgICBjb250aW51ZTtcbiAgICAgIH1cbiAgICAgIHAueCArPSBwLnZ4ICogZHQ7XG4gICAgICBwLnkgKz0gcC52eSAqIGR0O1xuICAgICAgY29uc3QgZHJhZyA9IHAua2luZCA9PT0gJ2R1c3QnIHx8IHAua2luZCA9PT0gJ3BldGFsJyA/IDAuOTEgOiAwLjkzO1xuICAgICAgcC52eCAqPSBkcmFnO1xuICAgICAgcC52eSAqPSBkcmFnO1xuICAgIH1cblxuICAgIGZvciAobGV0IGkgPSB0aGlzLnRyYWlsLmxlbmd0aCAtIDE7IGkgPj0gMDsgaS0tKSB7XG4gICAgICBjb25zdCB0ID0gdGhpcy50cmFpbFtpXTtcbiAgICAgIHQubGlmZSArPSBkdDtcbiAgICAgIGlmICh0LmxpZmUgPj0gdC5tYXhMaWZlKSB7XG4gICAgICAgIHRoaXMudHJhaWwuc3BsaWNlKGksIDEpO1xuICAgICAgfVxuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgZHJhd1Nha3VyYUZsb3dlcihcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICBjeDogbnVtYmVyLFxuICAgIGN5OiBudW1iZXIsXG4gICAgcjogbnVtYmVyLFxuICAgIHBldGFsQ29sb3I6IHN0cmluZyxcbiAgICBzdHJva2VDb2xvcjogc3RyaW5nLFxuICAgIGNlbnRlckNvbG9yID0gJyNmNWM3NjgnXG4gICk6IHZvaWQge1xuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4LnRyYW5zbGF0ZShjeCwgY3kpO1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgNTsgaSsrKSB7XG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgY3R4LnJvdGF0ZSgoaSAqIE1hdGguUEkgKiAyKSAvIDUgLSBNYXRoLlBJIC8gMik7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHgubW92ZVRvKDAsIDApO1xuICAgICAgY3R4LnF1YWRyYXRpY0N1cnZlVG8oLXIgKiAwLjQyLCAtciAqIDAuNTgsIC1yICogMC4xNCwgLXIgKiAwLjk2KTtcbiAgICAgIGN0eC5saW5lVG8oMCwgLXIgKiAwLjgpO1xuICAgICAgY3R4LmxpbmVUbyhyICogMC4xNCwgLXIgKiAwLjk2KTtcbiAgICAgIGN0eC5xdWFkcmF0aWNDdXJ2ZVRvKHIgKiAwLjQyLCAtciAqIDAuNTgsIDAsIDApO1xuICAgICAgY3R4LmNsb3NlUGF0aCgpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9IHBldGFsQ29sb3I7XG4gICAgICBjdHguZmlsbCgpO1xuICAgICAgaWYgKHN0cm9rZUNvbG9yKSB7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IHN0cm9rZUNvbG9yO1xuICAgICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMC42NSwgciAqIDAuMDgpO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICB9XG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH1cbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4LmFyYygwLCAwLCByICogMC4yLCAwLCBNYXRoLlBJICogMik7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGNlbnRlckNvbG9yO1xuICAgIGN0eC5maWxsKCk7XG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgYnVpbGRCb2FyZENhY2hlKHdvcmxkOiBDYXJyb21QaHlzaWNzV29ybGQpOiB2b2lkIHtcbiAgICBjb25zdCB7IG91dGVyU2l6ZSwgZnJhbWVXaWR0aCwgcGxheVNpemUsIGRwciB9ID0gdGhpcy5sYXlvdXQ7XG4gICAgY29uc3QgYyA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2NhbnZhcycpO1xuICAgIGMud2lkdGggPSBNYXRoLnJvdW5kKG91dGVyU2l6ZSAqIGRwcik7XG4gICAgYy5oZWlnaHQgPSBNYXRoLnJvdW5kKG91dGVyU2l6ZSAqIGRwcik7XG4gICAgY29uc3QgY3R4ID0gYy5nZXRDb250ZXh0KCcyZCcpO1xuICAgIGlmICghY3R4KSByZXR1cm47XG5cbiAgICBjdHguc2NhbGUoZHByLCBkcHIpO1xuXG4gICAgY29uc3Qgck91dGVyID0gTWF0aC5yb3VuZChvdXRlclNpemUgKiAwLjA1Nik7XG4gICAgY29uc3QgcklubmVyID0gTWF0aC5yb3VuZChwbGF5U2l6ZSAqIDAuMDI4KTtcblxuICAgIC8vIDEuIFBhc3RlbCBSb3NlLVdvb2QgRnJhbWUgd2l0aCBCcnVzaGVkIEdvbGQgQ29ybmVyIFBvY2tldCBHdWFyZHNcbiAgICB0aGlzLmRyYXdTYWt1cmFGcmFtZShjdHgsIG91dGVyU2l6ZSwgZnJhbWVXaWR0aCwgck91dGVyLCBySW5uZXIpO1xuXG4gICAgLy8gMi4gTGlnaHQgQ3JlYW15IEJpcmNoIC8gTWFwbGUgV29vZCBQbGF5aW5nIFN1cmZhY2VcbiAgICBjdHguc2F2ZSgpO1xuICAgIHRoaXMucm91bmRSZWN0UGF0aChjdHgsIGZyYW1lV2lkdGgsIGZyYW1lV2lkdGgsIHBsYXlTaXplLCBwbGF5U2l6ZSwgcklubmVyKTtcbiAgICBjdHguY2xpcCgpO1xuXG4gICAgY29uc3QgbWFwbGVCYXNlID0gY3R4LmNyZWF0ZVJhZGlhbEdyYWRpZW50KFxuICAgICAgZnJhbWVXaWR0aCArIHBsYXlTaXplICogMC41LFxuICAgICAgZnJhbWVXaWR0aCArIHBsYXlTaXplICogMC40OCxcbiAgICAgIHBsYXlTaXplICogMC4wNSxcbiAgICAgIGZyYW1lV2lkdGggKyBwbGF5U2l6ZSAqIDAuNSxcbiAgICAgIGZyYW1lV2lkdGggKyBwbGF5U2l6ZSAqIDAuNSxcbiAgICAgIHBsYXlTaXplICogMC43NlxuICAgICk7XG4gICAgbWFwbGVCYXNlLmFkZENvbG9yU3RvcCgwLCAnI2ZhZWNkOScpO1xuICAgIG1hcGxlQmFzZS5hZGRDb2xvclN0b3AoMC41NSwgJyNmMmRkYzMnKTtcbiAgICBtYXBsZUJhc2UuYWRkQ29sb3JTdG9wKDEsICcjZTZjYWE4Jyk7XG4gICAgY3R4LmZpbGxTdHlsZSA9IG1hcGxlQmFzZTtcbiAgICBjdHguZmlsbFJlY3QoZnJhbWVXaWR0aCwgZnJhbWVXaWR0aCwgcGxheVNpemUsIHBsYXlTaXplKTtcblxuICAgIGlmICh0aGlzLndvb2RMb2FkZWQgJiYgdGhpcy53b29kSW1nKSB7XG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgY3R4Lmdsb2JhbEFscGhhID0gMC4yODtcbiAgICAgIGN0eC50cmFuc2xhdGUoZnJhbWVXaWR0aCArIHBsYXlTaXplIC8gMiwgZnJhbWVXaWR0aCArIHBsYXlTaXplIC8gMik7XG4gICAgICBjdHgucm90YXRlKE1hdGguUEkgLyAyKTtcbiAgICAgIGN0eC5kcmF3SW1hZ2UodGhpcy53b29kSW1nLCAtcGxheVNpemUgLyAyLCAtcGxheVNpemUgLyAyLCBwbGF5U2l6ZSwgcGxheVNpemUpO1xuICAgICAgY3R4LnJlc3RvcmUoKTtcblxuICAgICAgLy8gU29mdCB3YXJtIGNyZWFtLWJpcmNoIGx1bWlub3NpdHkgdmVpbFxuICAgICAgY29uc3QgdmVpbCA9IGN0eC5jcmVhdGVSYWRpYWxHcmFkaWVudChcbiAgICAgICAgZnJhbWVXaWR0aCArIHBsYXlTaXplICogMC41LFxuICAgICAgICBmcmFtZVdpZHRoICsgcGxheVNpemUgKiAwLjQ2LFxuICAgICAgICBwbGF5U2l6ZSAqIDAuMDUsXG4gICAgICAgIGZyYW1lV2lkdGggKyBwbGF5U2l6ZSAqIDAuNSxcbiAgICAgICAgZnJhbWVXaWR0aCArIHBsYXlTaXplICogMC41LFxuICAgICAgICBwbGF5U2l6ZSAqIDAuNzJcbiAgICAgICk7XG4gICAgICB2ZWlsLmFkZENvbG9yU3RvcCgwLCAncmdiYSgyNTUsIDI1MCwgMjQwLCAwLjM0KScpO1xuICAgICAgdmVpbC5hZGRDb2xvclN0b3AoMC43LCAncmdiYSgyNDgsIDIyNCwgMTk4LCAwLjEyKScpO1xuICAgICAgdmVpbC5hZGRDb2xvclN0b3AoMSwgJ3JnYmEoMTk2LCAxNDQsIDExNCwgMC4xNCknKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSB2ZWlsO1xuICAgICAgY3R4LmZpbGxSZWN0KGZyYW1lV2lkdGgsIGZyYW1lV2lkdGgsIHBsYXlTaXplLCBwbGF5U2l6ZSk7XG4gICAgfVxuXG4gICAgLy8gMy4gUGFzdGVsIFJvc2UtR29sZCAmIFNha3VyYSBDYXJyb20gTWFya2luZ3NcbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC50cmFuc2xhdGUoZnJhbWVXaWR0aCwgZnJhbWVXaWR0aCk7XG4gICAgdGhpcy5kcmF3Qm9hcmRNYXJraW5ncyhjdHgsIHBsYXlTaXplLCB3b3JsZCk7XG4gICAgY3R4LnJlc3RvcmUoKTtcblxuICAgIC8vIDQuIFNvZnQgUmVjZXNzZWQgSW5uZXIgQmV2ZWwgU2hhZG93XG4gICAgY3R4LnNhdmUoKTtcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAncmdiYSgxMzgsIDg2LCA3OCwgMC4yNSknO1xuICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCg1LCBwbGF5U2l6ZSAqIDAuMDE1KTtcbiAgICB0aGlzLnJvdW5kUmVjdFBhdGgoY3R4LCBmcmFtZVdpZHRoIC0gMSwgZnJhbWVXaWR0aCAtIDEsIHBsYXlTaXplICsgMiwgcGxheVNpemUgKyAyLCBySW5uZXIgKyAxKTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAncmdiYSgxNTQsIDk2LCA5MiwgMC40OCknO1xuICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLjgsIHBsYXlTaXplICogMC4wMDQpO1xuICAgIHRoaXMucm91bmRSZWN0UGF0aChjdHgsIGZyYW1lV2lkdGgsIGZyYW1lV2lkdGgsIHBsYXlTaXplLCBwbGF5U2l6ZSwgcklubmVyKTtcbiAgICBjdHguc3Ryb2tlKCk7XG4gICAgY3R4LnJlc3RvcmUoKTtcblxuICAgIC8vIDUuIENvcm5lciBQb2NrZXRzIChWZWx2ZXQgTWF1dmUtUGx1bSBJbnRlcmlvciB3aXRoIFJvc2UtR29sZCBSaW0pXG4gICAgY29uc3QgcG9ja2V0cyA9IGdldFBvY2tldHMod29ybGQuY2ZnKTtcbiAgICBjb25zdCBwciA9IHdvcmxkLmNmZy5wb2NrZXRWaXN1YWxSYWRpdXMgKiBwbGF5U2l6ZTtcblxuICAgIGZvciAoY29uc3QgcGsgb2YgcG9ja2V0cykge1xuICAgICAgY29uc3QgcHggPSBmcmFtZVdpZHRoICsgcGsueCAqIHBsYXlTaXplO1xuICAgICAgY29uc3QgcHkgPSBmcmFtZVdpZHRoICsgcGsueSAqIHBsYXlTaXplO1xuXG4gICAgICAvLyBTb2Z0IHJvc2UtcGluayAmIGdvbGQgY2hhbWZlcmVkIHJpbVxuICAgICAgY29uc3Qgb3V0ZXJSaW0gPSBjdHguY3JlYXRlTGluZWFyR3JhZGllbnQocHggLSBwciwgcHkgLSBwciwgcHggKyBwciwgcHkgKyBwcik7XG4gICAgICBvdXRlclJpbS5hZGRDb2xvclN0b3AoMCwgJyNjNzhjOGInKTtcbiAgICAgIG91dGVyUmltLmFkZENvbG9yU3RvcCgwLjUsICcjZjJjOGM0Jyk7XG4gICAgICBvdXRlclJpbS5hZGRDb2xvclN0b3AoMSwgJyNmZmYxZTAnKTtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMocHgsIHB5LCBwciArIDIuNSwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9IG91dGVyUmltO1xuICAgICAgY3R4LmZpbGwoKTtcblxuICAgICAgLy8gRGVlcCB2ZWx2ZXQgcGx1bS1icm93biBwb2NrZXQgd2VsbFxuICAgICAgY29uc3QgaG9sZUdyYWQgPSBjdHguY3JlYXRlUmFkaWFsR3JhZGllbnQoXG4gICAgICAgIHB4ICsgcHIgKiAwLjE0LFxuICAgICAgICBweSArIHByICogMC4xNCxcbiAgICAgICAgcHIgKiAwLjA4LFxuICAgICAgICBweCxcbiAgICAgICAgcHksXG4gICAgICAgIHByXG4gICAgICApO1xuICAgICAgaG9sZUdyYWQuYWRkQ29sb3JTdG9wKDAsICcjM2UyMzI5Jyk7XG4gICAgICBob2xlR3JhZC5hZGRDb2xvclN0b3AoMC42OCwgJyM1YTM2M2UnKTtcbiAgICAgIGhvbGVHcmFkLmFkZENvbG9yU3RvcCgwLjkyLCAnIzdkNGU1OCcpO1xuICAgICAgaG9sZUdyYWQuYWRkQ29sb3JTdG9wKDEsICcjOWM2ODcyJyk7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHguYXJjKHB4LCBweSwgcHIsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBob2xlR3JhZDtcbiAgICAgIGN0eC5maWxsKCk7XG5cbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMocHgsIHB5LCBwciAtIDAuOCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJ3JnYmEoNDgsIDIyLCAyOCwgMC42NSknO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IDEuNjtcbiAgICAgIGN0eC5zdHJva2UoKTtcbiAgICB9XG5cbiAgICBjdHgucmVzdG9yZSgpO1xuXG4gICAgdGhpcy5ib2FyZENhY2hlID0gYztcbiAgICB0aGlzLmNhY2hlZFBsYXlTaXplID0gcGxheVNpemU7XG4gICAgdGhpcy5jYWNoZWREcHIgPSBkcHI7XG4gIH1cblxuICBwcml2YXRlIGRyYXdTYWt1cmFGcmFtZShcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICBTOiBudW1iZXIsXG4gICAgZnc6IG51bWJlcixcbiAgICByT3V0ZXI6IG51bWJlcixcbiAgICBySW5uZXI6IG51bWJlclxuICApOiB2b2lkIHtcbiAgICBjdHguc2F2ZSgpO1xuICAgIHRoaXMucm91bmRSZWN0UGF0aChjdHgsIDAsIDAsIFMsIFMsIHJPdXRlcik7XG4gICAgY3R4LmNsaXAoKTtcblxuICAgIC8vIFNvZnQgcGFzdGVsIHJvc2Utd29vZCBmcmFtZSBiYXNlIGdyYWRpZW50XG4gICAgY29uc3QgZnJhbWVHcmFkID0gY3R4LmNyZWF0ZUxpbmVhckdyYWRpZW50KDAsIDAsIFMsIFMpO1xuICAgIGZyYW1lR3JhZC5hZGRDb2xvclN0b3AoMCwgJyNmM2QwY2EnKTtcbiAgICBmcmFtZUdyYWQuYWRkQ29sb3JTdG9wKDAuMzUsICcjZThiYWI0Jyk7XG4gICAgZnJhbWVHcmFkLmFkZENvbG9yU3RvcCgwLjcsICcjZGZhOGE0Jyk7XG4gICAgZnJhbWVHcmFkLmFkZENvbG9yU3RvcCgxLCAnI2NmYTA5ZCcpO1xuICAgIGN0eC5maWxsU3R5bGUgPSBmcmFtZUdyYWQ7XG4gICAgY3R4LmZpbGxSZWN0KDAsIDAsIFMsIFMpO1xuXG4gICAgLy8gU3VidGxlIGJydXNoZWQgdG9wLWxlZnQgd29vZCBiZXZlbCBoaWdobGlnaHRcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAncmdiYSgyNTUsIDI0OCwgMjQ0LCAwLjcyKSc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDIsIGZ3ICogMC4xNik7XG4gICAgdGhpcy5yb3VuZFJlY3RQYXRoKGN0eCwgZncgKiAwLjIsIGZ3ICogMC4yLCBTIC0gZncgKiAwLjQsIFMgLSBmdyAqIDAuNCwgTWF0aC5tYXgoNiwgck91dGVyIC0gZncgKiAwLjE4KSk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgLy8gRGVsaWNhdGUgcm9zZS1nb2xkIHBpbnN0cmlwZSAmIHNha3VyYSBmbG9yYWwgb3JuYW1lbnQgYWxvbmcgZWFjaCBvZiB0aGUgNCBzaWRlc1xuICAgIGNvbnN0IG1pZCA9IFMgLyAyO1xuICAgIGNvbnN0IGRyYXdTaWRlVHJpbSA9IChyb3Q6IG51bWJlcikgPT4ge1xuICAgICAgY3R4LnNhdmUoKTtcbiAgICAgIGN0eC50cmFuc2xhdGUobWlkLCBtaWQpO1xuICAgICAgY3R4LnJvdGF0ZShyb3QpO1xuICAgICAgY3R4LnRyYW5zbGF0ZSgtbWlkLCAtbWlkKTtcblxuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJ3JnYmEoMTgyLCAxMjIsIDExNCwgMC42NSknO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEsIGZ3ICogMC4wNTUpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4Lm1vdmVUbyhTICogMC4yLCBmdyAqIDAuNSk7XG4gICAgICBjdHgubGluZVRvKFMgKiAwLjQ0LCBmdyAqIDAuNSk7XG4gICAgICBjdHgubW92ZVRvKFMgKiAwLjU2LCBmdyAqIDAuNSk7XG4gICAgICBjdHgubGluZVRvKFMgKiAwLjgsIGZ3ICogMC41KTtcbiAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgLy8gQ2VudGVyIGV0Y2hlZCBzYWt1cmEgZmxvd2VyIG9uIGZyYW1lIGVkZ2VcbiAgICAgIHRoaXMuZHJhd1Nha3VyYUZsb3dlcihjdHgsIG1pZCwgZncgKiAwLjUsIGZ3ICogMC4zNCwgJyNmZGU4ZTQnLCAnI2M5ODg4NCcsICcjZjRjODZhJyk7XG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH07XG5cbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IDQ7IGkrKykge1xuICAgICAgZHJhd1NpZGVUcmltKChpICogTWF0aC5QSSkgLyAyKTtcbiAgICB9XG5cbiAgICAvLyBCcnVzaGVkIFBhc3RlbC1Hb2xkIENvcm5lciBQb2NrZXQgR3VhcmRzIChMLXNoYXBlZCByb3VuZGVkIGJyYXNzL2dvbGQgY2FwcylcbiAgICBjb25zdCBndWFyZExlbiA9IFMgKiAwLjE0ODtcbiAgICBjb25zdCBkcmF3Q29ybmVyR3VhcmQgPSAocm90OiBudW1iZXIpID0+IHtcbiAgICAgIGN0eC5zYXZlKCk7XG4gICAgICBjdHgudHJhbnNsYXRlKG1pZCwgbWlkKTtcbiAgICAgIGN0eC5yb3RhdGUocm90KTtcbiAgICAgIGN0eC50cmFuc2xhdGUoLW1pZCwgLW1pZCk7XG5cbiAgICAgIGNvbnN0IGcgPSBjdHguY3JlYXRlTGluZWFyR3JhZGllbnQoMCwgMCwgZ3VhcmRMZW4sIGd1YXJkTGVuKTtcbiAgICAgIGcuYWRkQ29sb3JTdG9wKDAsICcjZmZmMmMyJyk7XG4gICAgICBnLmFkZENvbG9yU3RvcCgwLjQ1LCAnI2YyY2Q3YycpO1xuICAgICAgZy5hZGRDb2xvclN0b3AoMSwgJyNkNGEzNTQnKTtcblxuICAgICAgY3R4LmZpbGxTdHlsZSA9IGc7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSAnI2E4N2MzZSc7XG4gICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS4yLCBmdyAqIDAuMDYpO1xuXG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHgubW92ZVRvKDAsIDApO1xuICAgICAgY3R4LmxpbmVUbyhndWFyZExlbiwgMCk7XG4gICAgICBjdHgucXVhZHJhdGljQ3VydmVUbyhndWFyZExlbiwgZncgKiAwLjk1LCBndWFyZExlbiAtIGZ3ICogMC4zNSwgZncgKiAxLjA1KTtcbiAgICAgIGN0eC5saW5lVG8oZncgKiAxLjA1LCBmdyAqIDEuMDUpO1xuICAgICAgY3R4LmxpbmVUbyhmdyAqIDEuMDUsIGd1YXJkTGVuIC0gZncgKiAwLjM1KTtcbiAgICAgIGN0eC5xdWFkcmF0aWNDdXJ2ZVRvKGZ3ICogMC45NSwgZ3VhcmRMZW4sIDAsIGd1YXJkTGVuKTtcbiAgICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgIC8vIFRpbnkgZ29sZCBzYWt1cmEgZGV0YWlsIGluIHRoZSBjb3JuZXIgZ3VhcmRcbiAgICAgIHRoaXMuZHJhd1Nha3VyYUZsb3dlcihjdHgsIGZ3ICogMC41NCwgZncgKiAwLjU0LCBmdyAqIDAuMjgsICcjZmZmNWQ2JywgJyNiODg4NDInLCAnI2U4OWNhOCcpO1xuICAgICAgY3R4LnJlc3RvcmUoKTtcbiAgICB9O1xuXG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCA0OyBpKyspIHtcbiAgICAgIGRyYXdDb3JuZXJHdWFyZCgoaSAqIE1hdGguUEkpIC8gMik7XG4gICAgfVxuXG4gICAgLy8gQ3Jpc3Agb3V0ZXIgYm9yZGVyIGxpcFxuICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDE1MCwgOTYsIDkyLCAwLjYyKSc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDI7XG4gICAgdGhpcy5yb3VuZFJlY3RQYXRoKGN0eCwgMSwgMSwgUyAtIDIsIFMgLSAyLCByT3V0ZXIgLSAxKTtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAvLyBJbm5lciByaW1cbiAgICBjdHguc3Ryb2tlU3R5bGUgPSAncmdiYSgxNTYsIDEwMCwgOTIsIDAuNSknO1xuICAgIGN0eC5saW5lV2lkdGggPSAyO1xuICAgIHRoaXMucm91bmRSZWN0UGF0aChjdHgsIGZ3IC0gMSwgZncgLSAxLCBTIC0gZncgKiAyICsgMiwgUyAtIGZ3ICogMiArIDIsIHJJbm5lciArIDEpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIGN0eC5yZXN0b3JlKCk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdCb2FyZE1hcmtpbmdzKFxuICAgIGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJELFxuICAgIFM6IG51bWJlcixcbiAgICB3b3JsZDogQ2Fycm9tUGh5c2ljc1dvcmxkXG4gICk6IHZvaWQge1xuICAgIGNvbnN0IGlua1Jvc2UgPSAnI2M1N2U4Nyc7XG4gICAgY29uc3QgaW5rUm9zZVNvZnQgPSAncmdiYSgxOTcsIDEyNiwgMTM1LCAwLjQ4KSc7XG4gICAgY29uc3QgaW5rR29sZCA9ICcjZDZhNDViJztcblxuICAgIGNvbnN0IGN4ID0gMC41ICogUztcbiAgICBjb25zdCBjeSA9IDAuNSAqIFM7XG4gICAgY29uc3Qgb3V0ZXJSID0gMC4xNiAqIFM7XG4gICAgY29uc3QgaW5uZXJSID0gd29ybGQuY2ZnLmNvaW5SYWRpdXMgKiAxLjA4ICogUztcblxuICAgIC8vIDEuIE9ybmF0ZSBTYWt1cmEgQmxvc3NvbSBDZW50ZXIgQ2lyY2xlXG4gICAgY3R4LnNhdmUoKTtcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4LmFyYyhjeCwgY3ksIG91dGVyUiwgMCwgTWF0aC5QSSAqIDIpO1xuICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyNTUsIDI0NSwgMjQwLCAwLjQyKSc7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSBpbmtSb3NlO1xuICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLjgsIFMgKiAwLjAwMzQpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIC8vIElubmVyIGdvbGQgZGVsaWNhdGUgcmluZ1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguYXJjKGN4LCBjeSwgb3V0ZXJSICogMC45MywgMCwgTWF0aC5QSSAqIDIpO1xuICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDIxNCwgMTY0LCA5MSwgMC42KSc7XG4gICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEsIFMgKiAwLjAwMTgpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIC8vIDggZGVsaWNhdGUgc2FrdXJhIGJsb3Nzb21zIGFycmFuZ2VkIGFyb3VuZCB0aGUgY2VudGVyIG1lZGFsbGlvblxuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgODsgaSsrKSB7XG4gICAgICBjb25zdCBhID0gKGkgKiBNYXRoLlBJICogMikgLyA4O1xuICAgICAgY29uc3QgZnggPSBjeCArIE1hdGguY29zKGEpICogb3V0ZXJSICogMC42NjtcbiAgICAgIGNvbnN0IGZ5ID0gY3kgKyBNYXRoLnNpbihhKSAqIG91dGVyUiAqIDAuNjY7XG4gICAgICB0aGlzLmRyYXdTYWt1cmFGbG93ZXIoXG4gICAgICAgIGN0eCxcbiAgICAgICAgZngsXG4gICAgICAgIGZ5LFxuICAgICAgICBvdXRlclIgKiAwLjIsXG4gICAgICAgICdyZ2JhKDI0NywgMTg0LCAxOTgsIDAuNjUpJyxcbiAgICAgICAgJ3JnYmEoMTk3LCAxMjYsIDEzNSwgMC41NSknLFxuICAgICAgICAnI2YyYzk3OCdcbiAgICAgICk7XG4gICAgfVxuXG4gICAgLy8gQ2VudGVyIFF1ZWVuIHJpbmdcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgY3R4LmFyYyhjeCwgY3ksIGlubmVyUiwgMCwgTWF0aC5QSSAqIDIpO1xuICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgyMzIsIDEyOCwgMTQ4LCAwLjE4KSc7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSBpbmtSb3NlO1xuICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLjUsIFMgKiAwLjAwMjgpO1xuICAgIGN0eC5zdHJva2UoKTtcbiAgICBjdHgucmVzdG9yZSgpO1xuXG4gICAgLy8gMi4gRm91ciBEaWFnb25hbCBBcnJvd3MgcG9pbnRpbmcgdG93YXJkIGNvcm5lciBwb2NrZXRzIHdpdGggY3VydmVkIHRhaWwgYXJjc1xuICAgIGNvbnN0IGFycm93SW5uZXIgPSAwLjI3NSAqIFM7XG4gICAgY29uc3QgYXJyb3dPdXRlciA9IDAuNTQ1ICogUztcbiAgICBjb25zdCBjb3JuZXJzID0gW1xuICAgICAgWy0xLCAtMV0sXG4gICAgICBbMSwgLTFdLFxuICAgICAgWy0xLCAxXSxcbiAgICAgIFsxLCAxXSxcbiAgICBdO1xuXG4gICAgY3R4LnNhdmUoKTtcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSBpbmtSb3NlO1xuICAgIGN0eC5maWxsU3R5bGUgPSBpbmtSb3NlO1xuICAgIGN0eC5saW5lQ2FwID0gJ3JvdW5kJztcbiAgICBjdHgubGluZUpvaW4gPSAncm91bmQnO1xuICAgIGZvciAoY29uc3QgW3N4LCBzeV0gb2YgY29ybmVycykge1xuICAgICAgY29uc3QgaW52U3FydDIgPSBNYXRoLlNRUlQxXzI7XG4gICAgICBjb25zdCB4MSA9IGN4ICsgc3ggKiBpbnZTcXJ0MiAqIGFycm93SW5uZXI7XG4gICAgICBjb25zdCB5MSA9IGN5ICsgc3kgKiBpbnZTcXJ0MiAqIGFycm93SW5uZXI7XG4gICAgICBjb25zdCB4MiA9IGN4ICsgc3ggKiBpbnZTcXJ0MiAqIGFycm93T3V0ZXI7XG4gICAgICBjb25zdCB5MiA9IGN5ICsgc3kgKiBpbnZTcXJ0MiAqIGFycm93T3V0ZXI7XG4gICAgICBjb25zdCBkaXJBID0gTWF0aC5hdGFuMihzeSwgc3gpO1xuXG4gICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS40LCBTICogMC4wMDI2KTtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5tb3ZlVG8oeDEsIHkxKTtcbiAgICAgIGN0eC5saW5lVG8oeDIsIHkyKTtcbiAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgLy8gRmlsbGVkIG5lYXQgYXJyb3doZWFkXG4gICAgICBjb25zdCBoZWFkTGVuID0gUyAqIDAuMDI0O1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4Lm1vdmVUbyh4MiwgeTIpO1xuICAgICAgY3R4LmxpbmVUbyh4MiAtIE1hdGguY29zKGRpckEgLSAwLjQ0KSAqIGhlYWRMZW4sIHkyIC0gTWF0aC5zaW4oZGlyQSAtIDAuNDQpICogaGVhZExlbik7XG4gICAgICBjdHgubGluZVRvKHgyIC0gTWF0aC5jb3MoZGlyQSArIDAuNDQpICogaGVhZExlbiwgeTIgLSBNYXRoLnNpbihkaXJBICsgMC40NCkgKiBoZWFkTGVuKTtcbiAgICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICAgIGN0eC5maWxsKCk7XG5cbiAgICAgIC8vIERlY29yYXRpdmUgY3VydmVkIHRhaWwgYXJjIHdpdGggc21hbGwgYXJyb3doZWFkc1xuICAgICAgY29uc3QgdGFpbEFyY1IgPSBTICogMC4wNDQ7XG4gICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS4zLCBTICogMC4wMDI0KTtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMoeDEsIHkxLCB0YWlsQXJjUiwgZGlyQSArIE1hdGguUEkgKiAwLjI2LCBkaXJBICsgTWF0aC5QSSAqIDEuNzQpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgICBmb3IgKGNvbnN0IGVuZEEgb2YgW2RpckEgKyBNYXRoLlBJICogMC4yNiwgZGlyQSArIE1hdGguUEkgKiAxLjc0XSkge1xuICAgICAgICBjb25zdCBieCA9IHgxICsgTWF0aC5jb3MoZW5kQSkgKiB0YWlsQXJjUjtcbiAgICAgICAgY29uc3QgYnkgPSB5MSArIE1hdGguc2luKGVuZEEpICogdGFpbEFyY1I7XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4LmFyYyhieCwgYnksIE1hdGgubWF4KDEuMywgUyAqIDAuMDAyNiksIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIH1cbiAgICB9XG4gICAgY3R4LnJlc3RvcmUoKTtcblxuICAgIC8vIDMuIEZvdXIgU3ltbWV0cmljIFBhc3RlbCBSb3NlIEJhc2VsaW5lcyB3aXRoIFNha3VyYS1FdGNoZWQgRW5kIENpcmNsZXNcbiAgICBjb25zdCBtaW5YID0gd29ybGQuY2ZnLmJhc2VsaW5lTWluWCAqIFM7XG4gICAgY29uc3QgbWF4WCA9IHdvcmxkLmNmZy5iYXNlbGluZU1heFggKiBTO1xuICAgIGNvbnN0IGJhc2VPZmZzZXQgPSB3b3JsZC5jZmcuYmFzZWxpbmVZMiAqIFM7XG4gICAgY29uc3QgYmFuZEhhbGYgPSAwLjAyNCAqIFM7XG4gICAgY29uc3QgZGlzY1IgPSBiYW5kSGFsZiAqIDEuMDg7XG5cbiAgICBjb25zdCBkcmF3RW5kTWVkYWxsaW9uID0gKGV4OiBudW1iZXIsIGV5OiBudW1iZXIpID0+IHtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMoZXgsIGV5LCBkaXNjUiwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjZmFlNWRjJztcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSBpbmtSb3NlO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEuNiwgUyAqIDAuMDAzKTtcbiAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYyhleCwgZXksIGRpc2NSICogMC43OCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gaW5rR29sZDtcbiAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLCBTICogMC4wMDE4KTtcbiAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgdGhpcy5kcmF3U2FrdXJhRmxvd2VyKGN0eCwgZXgsIGV5LCBkaXNjUiAqIDAuNTYsICcjZjZjMmNjJywgaW5rUm9zZVNvZnQsICcjZjJjODZiJyk7XG4gICAgfTtcblxuICAgIGNvbnN0IGRyYXdCYXNlbGluZSA9IChob3Jpem9udGFsOiBib29sZWFuLCBwb3M6IG51bWJlcikgPT4ge1xuICAgICAgY3R4LnNhdmUoKTtcbiAgICAgIGNvbnN0IGxlbiA9IG1heFggLSBtaW5YO1xuXG4gICAgICBpZiAoaG9yaXpvbnRhbCkge1xuICAgICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjU1LCAyNDYsIDI0MiwgMC4yNiknO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5yb3VuZFJlY3QobWluWCAtIGRpc2NSLCBwb3MgLSBiYW5kSGFsZiwgbGVuICsgZGlzY1IgKiAyLCBiYW5kSGFsZiAqIDIsIGJhbmRIYWxmKTtcbiAgICAgICAgY3R4LmZpbGwoKTtcblxuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPSBpbmtSb3NlO1xuICAgICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS42LCBTICogMC4wMDMpO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5tb3ZlVG8obWluWCwgcG9zIC0gYmFuZEhhbGYpO1xuICAgICAgICBjdHgubGluZVRvKG1heFgsIHBvcyAtIGJhbmRIYWxmKTtcbiAgICAgICAgY3R4Lm1vdmVUbyhtaW5YLCBwb3MgKyBiYW5kSGFsZik7XG4gICAgICAgIGN0eC5saW5lVG8obWF4WCwgcG9zICsgYmFuZEhhbGYpO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgICAgZHJhd0VuZE1lZGFsbGlvbihtaW5YLCBwb3MpO1xuICAgICAgICBkcmF3RW5kTWVkYWxsaW9uKG1heFgsIHBvcyk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjU1LCAyNDYsIDI0MiwgMC4yNiknO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5yb3VuZFJlY3QocG9zIC0gYmFuZEhhbGYsIG1pblggLSBkaXNjUiwgYmFuZEhhbGYgKiAyLCBsZW4gKyBkaXNjUiAqIDIsIGJhbmRIYWxmKTtcbiAgICAgICAgY3R4LmZpbGwoKTtcblxuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPSBpbmtSb3NlO1xuICAgICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS42LCBTICogMC4wMDMpO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5tb3ZlVG8ocG9zIC0gYmFuZEhhbGYsIG1pblgpO1xuICAgICAgICBjdHgubGluZVRvKHBvcyAtIGJhbmRIYWxmLCBtYXhYKTtcbiAgICAgICAgY3R4Lm1vdmVUbyhwb3MgKyBiYW5kSGFsZiwgbWluWCk7XG4gICAgICAgIGN0eC5saW5lVG8ocG9zICsgYmFuZEhhbGYsIG1heFgpO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgICAgZHJhd0VuZE1lZGFsbGlvbihwb3MsIG1pblgpO1xuICAgICAgICBkcmF3RW5kTWVkYWxsaW9uKHBvcywgbWF4WCk7XG4gICAgICB9XG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH07XG5cbiAgICBkcmF3QmFzZWxpbmUodHJ1ZSwgYmFzZU9mZnNldCk7XG4gICAgZHJhd0Jhc2VsaW5lKHRydWUsIFMgLSBiYXNlT2Zmc2V0KTtcbiAgICBkcmF3QmFzZWxpbmUoZmFsc2UsIGJhc2VPZmZzZXQpO1xuICAgIGRyYXdCYXNlbGluZShmYWxzZSwgUyAtIGJhc2VPZmZzZXQpO1xuICB9XG5cbiAgcHVibGljIHJlbmRlcihcbiAgICB3b3JsZDogQ2Fycm9tUGh5c2ljc1dvcmxkLFxuICAgIGFjdGl2ZVBsYXllcjogUGxheWVySWQsXG4gICAgcGhhc2U6ICdhaW1pbmcnIHwgJ21vdmluZycgfCAnc2V0dGxpbmcnLFxuICAgIHN0cmlrZXJWYWxpZDogYm9vbGVhbixcbiAgICBhaW06IEFpbVN0YXRlLFxuICAgIHNob3dBaW1HdWlkZTogYm9vbGVhbixcbiAgICBzdHJpa2VyU2tpbjogU3RyaWtlclNraW4gPSAnc2FrdXJhLXBlYXJsJyxcbiAgICBjYW5Mb2NhbENvbnRyb2wgPSB0cnVlLFxuICAgIGNvaW5TZXQ6IENvaW5TZXRJZCA9ICdzYWt1cmEtYmxvc3NvbSdcbiAgKTogdm9pZCB7XG4gICAgY29uc3QgeyBjYW52YXNXLCBjYW52YXNILCBkcHIsIG91dGVyWCwgb3V0ZXJZLCBvdXRlclNpemUsIHBsYXlYLCBwbGF5WSwgcGxheVNpemUgfSA9IHRoaXMubGF5b3V0O1xuICAgIGNvbnN0IGN0eCA9IHRoaXMuY3R4O1xuXG4gICAgaWYgKCF0aGlzLmJvYXJkQ2FjaGUpIHtcbiAgICAgIHRoaXMuYnVpbGRCb2FyZENhY2hlKHdvcmxkKTtcbiAgICB9XG5cbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC5zZXRUcmFuc2Zvcm0oZHByLCAwLCAwLCBkcHIsIDAsIDApO1xuICAgIGN0eC5jbGVhclJlY3QoMCwgMCwgY2FudmFzVywgY2FudmFzSCk7XG5cbiAgICAvLyAxLiBTb2Z0IHBhc3RlbCByb3NlLXBsdW0gZHJvcCBzaGFkb3cgdW5kZXIgdGhlIHdvb2RlbiBib2FyZFxuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4LnNoYWRvd0NvbG9yID0gJ3JnYmEoMTM2LCA3OCwgOTYsIDAuMzIpJztcbiAgICBjdHguc2hhZG93Qmx1ciA9IE1hdGgubWF4KDE4LCBvdXRlclNpemUgKiAwLjA0Mik7XG4gICAgY3R4LnNoYWRvd09mZnNldFkgPSBNYXRoLm1heCg3LCBvdXRlclNpemUgKiAwLjAxNik7XG4gICAgdGhpcy5yb3VuZFJlY3RQYXRoKGN0eCwgb3V0ZXJYLCBvdXRlclksIG91dGVyU2l6ZSwgb3V0ZXJTaXplLCBvdXRlclNpemUgKiAwLjA1Nik7XG4gICAgY3R4LmZpbGxTdHlsZSA9ICcjZTViOGI0JztcbiAgICBjdHguZmlsbCgpO1xuICAgIGN0eC5yZXN0b3JlKCk7XG5cbiAgICAvLyAyLiBCbGl0IGNhY2hlZCBzYWt1cmEgbWFwbGUgYm9hcmRcbiAgICBpZiAodGhpcy5ib2FyZENhY2hlKSB7XG4gICAgICBjdHguZHJhd0ltYWdlKHRoaXMuYm9hcmRDYWNoZSwgb3V0ZXJYLCBvdXRlclksIG91dGVyU2l6ZSwgb3V0ZXJTaXplKTtcbiAgICB9XG5cbiAgICAvLyAzLiBTb2Z0IGdsb3dpbmcgYmFzZWxpbmUgaGlnaGxpZ2h0IGR1cmluZyBhaW1pbmdcbiAgICBpZiAocGhhc2UgPT09ICdhaW1pbmcnICYmIGNhbkxvY2FsQ29udHJvbCkge1xuICAgICAgY29uc3QgYmFzZVkgPVxuICAgICAgICBwbGF5WSArXG4gICAgICAgIChhY3RpdmVQbGF5ZXIgPT09IDEgPyB3b3JsZC5jZmcuYmFzZWxpbmVZMSA6IHdvcmxkLmNmZy5iYXNlbGluZVkyKSAqIHBsYXlTaXplO1xuICAgICAgY29uc3QgbWluWCA9IHBsYXlYICsgd29ybGQuY2ZnLmJhc2VsaW5lTWluWCAqIHBsYXlTaXplO1xuICAgICAgY29uc3QgbWF4WCA9IHBsYXlYICsgd29ybGQuY2ZnLmJhc2VsaW5lTWF4WCAqIHBsYXlTaXplO1xuICAgICAgY29uc3QgcHVsc2UgPSAwLjIgKyAwLjEgKiBNYXRoLnNpbih0aGlzLnRpbWUgKiAzLjgpO1xuXG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gYHJnYmEoMjU1LCAxODQsIDIwNiwgJHtwdWxzZS50b0ZpeGVkKDMpfSlgO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEwLCBwbGF5U2l6ZSAqIDAuMDQ2KTtcbiAgICAgIGN0eC5saW5lQ2FwID0gJ3JvdW5kJztcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5tb3ZlVG8obWluWCwgYmFzZVkpO1xuICAgICAgY3R4LmxpbmVUbyhtYXhYLCBiYXNlWSk7XG4gICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH1cblxuICAgIC8vIDQuIERpcmVjdCB0b3VjaC10by1kcmFnIGFmZm9yZGFuY2UgJiBhaW1pbmcgb3ZlcmxheVxuICAgIGNvbnN0IHN0cmlrZXIgPSB3b3JsZC5nZXRTdHJpa2VyKCk7XG4gICAgaWYgKHBoYXNlID09PSAnYWltaW5nJyAmJiBzdHJpa2VyICYmIHN0cmlrZXIuYWN0aXZlKSB7XG4gICAgICBjb25zdCBzeCA9IHBsYXlYICsgc3RyaWtlci54ICogcGxheVNpemU7XG4gICAgICBjb25zdCBzeSA9IHBsYXlZICsgc3RyaWtlci55ICogcGxheVNpemU7XG4gICAgICBjb25zdCBzciA9IHN0cmlrZXIucmFkaXVzICogcGxheVNpemU7XG5cbiAgICAgIGlmICghYWltLmRyYWdnaW5nKSB7XG4gICAgICAgIGlmIChjYW5Mb2NhbENvbnRyb2wpIHtcbiAgICAgICAgICBjb25zdCBwdWxzZSA9IDAuNSArIDAuNSAqIE1hdGguc2luKHRoaXMudGltZSAqIDQuMik7XG4gICAgICAgICAgY3R4LnNhdmUoKTtcbiAgICAgICAgICAvLyBQdWxzaW5nIGhhbG8gcmluZyBhcm91bmQgc3RyaWtlclxuICAgICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgICBjdHguYXJjKHN4LCBzeSwgc3IgKiAoMS4yMiArIHB1bHNlICogMC4xKSwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IHN0cmlrZXJWYWxpZFxuICAgICAgICAgICAgPyBgcmdiYSgyMzUsIDEzMiwgMTYyLCAkezAuNTUgKyBwdWxzZSAqIDAuMzV9KWBcbiAgICAgICAgICAgIDogYHJnYmEoMjI0LCA1OCwgNzgsICR7MC43OCArIHB1bHNlICogMC4yMn0pYDtcbiAgICAgICAgICBjdHgubGluZVdpZHRoID0gc3RyaWtlclZhbGlkID8gMi40IDogMy4yO1xuICAgICAgICAgIGN0eC5zZXRMaW5lRGFzaChzdHJpa2VyVmFsaWQgPyBbNSwgNV0gOiBbXSk7XG4gICAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgICAgIGN0eC5zZXRMaW5lRGFzaChbXSk7XG5cbiAgICAgICAgICAvLyBTdWJ0bGUgbGVmdCAmIHJpZ2h0IHNsaWRlIGNoZXZyb24gaGludHMgb24gdGhlIHN0cmlrZXIgaXRzZWxmIVxuICAgICAgICAgIGNvbnN0IGNoZXZEaXN0ID0gc3IgKiAoMS40MiArIHB1bHNlICogMC4xMik7XG4gICAgICAgICAgY29uc3QgY2hldlNpemUgPSBNYXRoLm1heCg1LCBzciAqIDAuMzIpO1xuICAgICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IHN0cmlrZXJWYWxpZFxuICAgICAgICAgICAgPyBgcmdiYSgyMTQsIDExMCwgMTM4LCAkezAuNjUgKyBwdWxzZSAqIDAuM30pYFxuICAgICAgICAgICAgOiAncmdiYSgyMjQsIDU4LCA3OCwgMC45KSc7XG4gICAgICAgICAgY3R4LmxpbmVXaWR0aCA9IDIuNDtcbiAgICAgICAgICBjdHgubGluZUNhcCA9ICdyb3VuZCc7XG4gICAgICAgICAgY3R4LmxpbmVKb2luID0gJ3JvdW5kJztcblxuICAgICAgICAgIC8vIExlZnQgY2hldnJvblxuICAgICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgICBjdHgubW92ZVRvKHN4IC0gY2hldkRpc3QgKyBjaGV2U2l6ZSAqIDAuNiwgc3kgLSBjaGV2U2l6ZSk7XG4gICAgICAgICAgY3R4LmxpbmVUbyhzeCAtIGNoZXZEaXN0LCBzeSk7XG4gICAgICAgICAgY3R4LmxpbmVUbyhzeCAtIGNoZXZEaXN0ICsgY2hldlNpemUgKiAwLjYsIHN5ICsgY2hldlNpemUpO1xuICAgICAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgICAgIC8vIFJpZ2h0IGNoZXZyb25cbiAgICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgICAgY3R4Lm1vdmVUbyhzeCArIGNoZXZEaXN0IC0gY2hldlNpemUgKiAwLjYsIHN5IC0gY2hldlNpemUpO1xuICAgICAgICAgIGN0eC5saW5lVG8oc3ggKyBjaGV2RGlzdCwgc3kpO1xuICAgICAgICAgIGN0eC5saW5lVG8oc3ggKyBjaGV2RGlzdCAtIGNoZXZTaXplICogMC42LCBzeSArIGNoZXZTaXplKTtcbiAgICAgICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgICAgICBjdHgucmVzdG9yZSgpO1xuICAgICAgICB9XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLmRyYXdBaW1pbmdPdmVybGF5KGN0eCwgd29ybGQsIHN0cmlrZXIsIGFpbSwgc2hvd0FpbUd1aWRlLCBzdHJpa2VyU2tpbik7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gNC41IFN0cmlrZXIgbW90aW9uIHRyYWlsIHVuZGVybmVhdGggcGllY2VzXG4gICAgdGhpcy5kcmF3VHJhaWwoY3R4LCBwbGF5WCwgcGxheVksIHBsYXlTaXplKTtcblxuICAgIC8vIDUuIFJlbmRlciBjb2lucyBmaXJzdCwgc3RyaWtlciBvbiB0b3BcbiAgICBmb3IgKGNvbnN0IHAgb2Ygd29ybGQucGllY2VzKSB7XG4gICAgICBpZiAocC5raW5kID09PSAnc3RyaWtlcicpIGNvbnRpbnVlO1xuICAgICAgaWYgKCFwLmFjdGl2ZSAmJiAhcC5wb2NrZXRpbmcpIGNvbnRpbnVlO1xuICAgICAgdGhpcy5kcmF3UGllY2UoY3R4LCBwLCBwbGF5WCwgcGxheVksIHBsYXlTaXplLCBzdHJpa2VyU2tpbiwgY29pblNldCk7XG4gICAgfVxuXG4gICAgaWYgKHN0cmlrZXIgJiYgKHN0cmlrZXIuYWN0aXZlIHx8IHN0cmlrZXIucG9ja2V0aW5nKSkge1xuICAgICAgdGhpcy5kcmF3UGllY2UoY3R4LCBzdHJpa2VyLCBwbGF5WCwgcGxheVksIHBsYXlTaXplLCBzdHJpa2VyU2tpbiwgY29pblNldCk7XG4gICAgfVxuXG4gICAgLy8gNi4gUGFydGljbGVzXG4gICAgdGhpcy5kcmF3UGFydGljbGVzKGN0eCwgcGxheVgsIHBsYXlZLCBwbGF5U2l6ZSk7XG5cbiAgICBjdHgucmVzdG9yZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3VHJhaWwoXG4gICAgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsXG4gICAgcGxheVg6IG51bWJlcixcbiAgICBwbGF5WTogbnVtYmVyLFxuICAgIHBsYXlTaXplOiBudW1iZXJcbiAgKTogdm9pZCB7XG4gICAgaWYgKHRoaXMudHJhaWwubGVuZ3RoID09PSAwKSByZXR1cm47XG4gICAgY3R4LnNhdmUoKTtcbiAgICBmb3IgKGNvbnN0IHQgb2YgdGhpcy50cmFpbCkge1xuICAgICAgY29uc3QgcmF0aW8gPSAxIC0gdC5saWZlIC8gdC5tYXhMaWZlO1xuICAgICAgaWYgKHJhdGlvIDw9IDApIGNvbnRpbnVlO1xuICAgICAgY29uc3Qgc3ggPSBwbGF5WCArIHQueCAqIHBsYXlTaXplO1xuICAgICAgY29uc3Qgc3kgPSBwbGF5WSArIHQueSAqIHBsYXlTaXplO1xuICAgICAgY29uc3QgciA9IHQuc2l6ZSAqIHBsYXlTaXplICogKDAuMzUgKyByYXRpbyAqIDAuNjUpO1xuICAgICAgY3R4Lmdsb2JhbEFscGhhID0gcmF0aW8gKiAwLjQ1O1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYyhzeCwgc3ksIHIsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSB0LmNvbG9yO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9XG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd0FpbWluZ092ZXJsYXkoXG4gICAgY3R4OiBDYW52YXNSZW5kZXJpbmdDb250ZXh0MkQsXG4gICAgd29ybGQ6IENhcnJvbVBoeXNpY3NXb3JsZCxcbiAgICBzdHJpa2VyOiBQaWVjZSxcbiAgICBhaW06IEFpbVN0YXRlLFxuICAgIHNob3dBaW1HdWlkZTogYm9vbGVhbixcbiAgICBzdHJpa2VyU2tpbjogU3RyaWtlclNraW5cbiAgKTogdm9pZCB7XG4gICAgY29uc3QgeyBwbGF5WCwgcGxheVksIHBsYXlTaXplIH0gPSB0aGlzLmxheW91dDtcbiAgICBjb25zdCBzeCA9IHBsYXlYICsgc3RyaWtlci54ICogcGxheVNpemU7XG4gICAgY29uc3Qgc3kgPSBwbGF5WSArIHN0cmlrZXIueSAqIHBsYXlTaXplO1xuICAgIGNvbnN0IHNyID0gc3RyaWtlci5yYWRpdXMgKiBwbGF5U2l6ZTtcbiAgICBjb25zdCBwID0gYWltLnBvd2VyO1xuICAgIGNvbnN0IHN0cmlrZXJEZWYgPSBnZXRTdHJpa2VyRGVmKHN0cmlrZXJTa2luKTtcblxuICAgIC8vIFBhc3RlbCByb3NlLWdvbGQgLT4gcGVhY2gtY29yYWwgLT4gdmlicmFudCBydWJ5IHBvd2VyIGdyYWRpZW50XG4gICAgY29uc3QgcmluZ0NvbG9yID1cbiAgICAgIHAgPCAwLjQ4XG4gICAgICAgID8gYHJnYmEoMjQyLCAxNjgsIDEyMCwgJHswLjc2ICsgcCAqIDAuMjJ9KWBcbiAgICAgICAgOiBwIDwgMC44MlxuICAgICAgICAgID8gYHJnYmEoMjM4LCAxMTgsIDE0NiwgJHswLjg0ICsgcCAqIDAuMTR9KWBcbiAgICAgICAgICA6IGByZ2JhKDIyMCwgNjIsIDEwMiwgMC45NilgO1xuXG4gICAgLy8gMS4gRXhwYW5kaW5nIHBhc3RlbCBwb3dlciByaW5nIGFyb3VuZCBzdHJpa2VyXG4gICAgY29uc3QgcmluZ1IgPSBzciAqICgxLjIyICsgcCAqIDEuOSk7XG4gICAgY3R4LnNhdmUoKTtcbiAgICBjb25zdCBnbG93R3JhZCA9IGN0eC5jcmVhdGVSYWRpYWxHcmFkaWVudChzeCwgc3ksIHNyICogMC45LCBzeCwgc3ksIHJpbmdSKTtcbiAgICBnbG93R3JhZC5hZGRDb2xvclN0b3AoMCwgJ3JnYmEoMjU1LCAyMjQsIDIzMiwgMC4xKScpO1xuICAgIGdsb3dHcmFkLmFkZENvbG9yU3RvcCgwLjc1LCAncmdiYSgyNDUsIDE3NiwgMTk0LCAwLjI0KScpO1xuICAgIGdsb3dHcmFkLmFkZENvbG9yU3RvcCgxLCByaW5nQ29sb3IpO1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguYXJjKHN4LCBzeSwgcmluZ1IsIDAsIE1hdGguUEkgKiAyKTtcbiAgICBjdHguZmlsbFN0eWxlID0gZ2xvd0dyYWQ7XG4gICAgY3R4LmZpbGwoKTtcbiAgICBjdHguc3Ryb2tlU3R5bGUgPSByaW5nQ29sb3I7XG4gICAgY3R4LmxpbmVXaWR0aCA9IDIuNjtcbiAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAvLyAyLiBQdWxsYmFjayB0ZXRoZXIgJiBwZWFybCBoYW5kbGVcbiAgICBjb25zdCBwdWxsU2NyZWVuWCA9IHBsYXlYICsgYWltLnB1bGxYICogcGxheVNpemU7XG4gICAgY29uc3QgcHVsbFNjcmVlblkgPSBwbGF5WSArIGFpbS5wdWxsWSAqIHBsYXlTaXplO1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHgubW92ZVRvKHN4LCBzeSk7XG4gICAgY3R4LmxpbmVUbyhwdWxsU2NyZWVuWCwgcHVsbFNjcmVlblkpO1xuICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDI1NSwgMjUwLCAyNDYsIDAuOSknO1xuICAgIGN0eC5saW5lV2lkdGggPSAyLjY7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5hcmMocHVsbFNjcmVlblgsIHB1bGxTY3JlZW5ZLCBNYXRoLm1heCg3LCBzciAqIDAuMzYpLCAwLCBNYXRoLlBJICogMik7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGFpbS52YWxpZCA/IHJpbmdDb2xvciA6ICdyZ2JhKDE3NiwgMTQ2LCAxNTIsIDAuNzgpJztcbiAgICBjdHguZmlsbCgpO1xuICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjZmZmZmZmJztcbiAgICBjdHgubGluZVdpZHRoID0gMi4yO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIGlmIChhaW0udmFsaWQpIHtcbiAgICAgIC8vIDMuIFJlZmVyZW5jZS1zdHlsZSBkb3R0ZWQgcGFzdGVsIHJvc2UtZ29sZCBhaW0gYXJyb3cgKGxlbmd0aCBzY2FsZWQgYnkgc3RyaWtlciBhaW1NdWx0KVxuICAgICAgaWYgKHNob3dBaW1HdWlkZSkge1xuICAgICAgICBjb25zdCBndWlkZUxlbiA9IDAuNjggKiBzdHJpa2VyRGVmLmFpbU11bHQ7XG4gICAgICAgIGNvbnN0IGd1aWRlID0gd29ybGQuY29tcHV0ZUFpbUd1aWRlKHN0cmlrZXIueCwgc3RyaWtlci55LCBhaW0uYW5nbGUsIGd1aWRlTGVuKTtcbiAgICAgICAgY29uc3QgZ3ggPSBwbGF5WCArIGd1aWRlLmVuZFggKiBwbGF5U2l6ZTtcbiAgICAgICAgY29uc3QgZ3kgPSBwbGF5WSArIGd1aWRlLmVuZFkgKiBwbGF5U2l6ZTtcblxuICAgICAgICAvLyBSb3NlLWdvbGQgb3V0ZXIgc3Ryb2tlICsgY3JlYW0gaW5uZXIgZGFzaGVkIGxpbmVcbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHguc2V0TGluZURhc2goWzcsIDZdKTtcbiAgICAgICAgY3R4Lm1vdmVUbyhzeCArIE1hdGguY29zKGFpbS5hbmdsZSkgKiAoc3IgKiAxLjA1KSwgc3kgKyBNYXRoLnNpbihhaW0uYW5nbGUpICogKHNyICogMS4wNSkpO1xuICAgICAgICBjdHgubGluZVRvKGd4LCBneSk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDE5NiwgMTA4LCAxMjYsIDAuODUpJztcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IDQuMjtcbiAgICAgICAgY3R4LmxpbmVDYXAgPSAncm91bmQnO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHguc2V0TGluZURhc2goWzcsIDZdKTtcbiAgICAgICAgY3R4Lm1vdmVUbyhzeCArIE1hdGguY29zKGFpbS5hbmdsZSkgKiAoc3IgKiAxLjA1KSwgc3kgKyBNYXRoLnNpbihhaW0uYW5nbGUpICogKHNyICogMS4wNSkpO1xuICAgICAgICBjdHgubGluZVRvKGd4LCBneSk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjZmZmNmU4JztcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IDIuMjtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgICBjdHguc2V0TGluZURhc2goW10pO1xuXG4gICAgICAgIC8vIENyaXNwIGNyZWFtL3Jvc2UgYXJyb3doZWFkIG5lYXIgY29udGFjdCBwb2ludFxuICAgICAgICBjb25zdCBoZWFkID0gTWF0aC5tYXgoOSwgc3IgKiAwLjU0KTtcbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHgubW92ZVRvKGd4LCBneSk7XG4gICAgICAgIGN0eC5saW5lVG8oZ3ggLSBNYXRoLmNvcyhhaW0uYW5nbGUgLSAwLjQ1KSAqIGhlYWQsIGd5IC0gTWF0aC5zaW4oYWltLmFuZ2xlIC0gMC40NSkgKiBoZWFkKTtcbiAgICAgICAgY3R4LmxpbmVUbyhneCAtIE1hdGguY29zKGFpbS5hbmdsZSArIDAuNDUpICogaGVhZCwgZ3kgLSBNYXRoLnNpbihhaW0uYW5nbGUgKyAwLjQ1KSAqIGhlYWQpO1xuICAgICAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSAnI2ZmZjRlMCc7XG4gICAgICAgIGN0eC5maWxsKCk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjYzg3Mzg2JztcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IDEuNjtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgICAgIC8vIEdob3N0IHN0cmlrZXIgcmluZyBhdCBjb250YWN0XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4LmFyYyhneCwgZ3ksIHNyICogMC45MiwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPSAncmdiYSgyNTUsIDI0NiwgMjM2LCAwLjg4KSc7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSAyO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG5cbiAgICAgICAgLy8gVGFyZ2V0IGNvaW4gaW5pdGlhbCBkZWZsZWN0aW9uIGhpbnRcbiAgICAgICAgaWYgKFxuICAgICAgICAgIGd1aWRlLmhpdFR5cGUgPT09ICdjb2luJyAmJlxuICAgICAgICAgIGd1aWRlLmhpdENvaW5YICE9PSB1bmRlZmluZWQgJiZcbiAgICAgICAgICBndWlkZS5oaXRDb2luWSAhPT0gdW5kZWZpbmVkICYmXG4gICAgICAgICAgZ3VpZGUuaGl0Q29pbkRpclggIT09IHVuZGVmaW5lZCAmJlxuICAgICAgICAgIGd1aWRlLmhpdENvaW5EaXJZICE9PSB1bmRlZmluZWRcbiAgICAgICAgKSB7XG4gICAgICAgICAgY29uc3QgY3ggPSBwbGF5WCArIGd1aWRlLmhpdENvaW5YICogcGxheVNpemU7XG4gICAgICAgICAgY29uc3QgY3kgPSBwbGF5WSArIGd1aWRlLmhpdENvaW5ZICogcGxheVNpemU7XG4gICAgICAgICAgY29uc3QgbGVuID0gcGxheVNpemUgKiAwLjEzNSAqIHN0cmlrZXJEZWYuYWltTXVsdDtcbiAgICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgICAgY3R4LnNldExpbmVEYXNoKFs0LCA0XSk7XG4gICAgICAgICAgY3R4Lm1vdmVUbyhjeCwgY3kpO1xuICAgICAgICAgIGN0eC5saW5lVG8oY3ggKyBndWlkZS5oaXRDb2luRGlyWCAqIGxlbiwgY3kgKyBndWlkZS5oaXRDb2luRGlyWSAqIGxlbik7XG4gICAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJ3JnYmEoMjIyLCA3OCwgMTEyLCAwLjkpJztcbiAgICAgICAgICBjdHgubGluZVdpZHRoID0gMi40O1xuICAgICAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgICAgICBjdHguc2V0TGluZURhc2goW10pO1xuICAgICAgICB9XG4gICAgICB9IGVsc2Uge1xuICAgICAgICAvLyBNaW5pbWFsIGRpcmVjdGlvbmFsIGFycm93IHdoZW4gZ3VpZGUgaXMgT0ZGXG4gICAgICAgIGNvbnN0IGFycm93TGVuID0gc3IgKiAoMS40NSArIHAgKiAyLjEpO1xuICAgICAgICBjb25zdCBheCA9IHN4ICsgTWF0aC5jb3MoYWltLmFuZ2xlKSAqIGFycm93TGVuO1xuICAgICAgICBjb25zdCBheSA9IHN5ICsgTWF0aC5zaW4oYWltLmFuZ2xlKSAqIGFycm93TGVuO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5tb3ZlVG8oc3ggKyBNYXRoLmNvcyhhaW0uYW5nbGUpICogKHNyICogMS4wNSksIHN5ICsgTWF0aC5zaW4oYWltLmFuZ2xlKSAqIChzciAqIDEuMDUpKTtcbiAgICAgICAgY3R4LmxpbmVUbyhheCwgYXkpO1xuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPSByaW5nQ29sb3I7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSAzLjQ7XG4gICAgICAgIGN0eC5saW5lQ2FwID0gJ3JvdW5kJztcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgfVxuXG4gICAgICAvLyA0LiBQYXN0ZWwgbGl2ZSBQb3dlciAlIHBpbGxcbiAgICAgIGNvbnN0IHBjdCA9IE1hdGgucm91bmQocCAqIDEwMCk7XG4gICAgICBjb25zdCBsYWJlbCA9IGAke3BjdH0lYDtcbiAgICAgIGNvbnN0IGx4ID0gTWF0aC5tYXgocGxheVggKyAyNiwgTWF0aC5taW4ocGxheVggKyBwbGF5U2l6ZSAtIDI2LCBwdWxsU2NyZWVuWCkpO1xuICAgICAgY29uc3QgbHkgPSBNYXRoLm1heChcbiAgICAgICAgcGxheVkgKyAxOCxcbiAgICAgICAgTWF0aC5taW4ocGxheVkgKyBwbGF5U2l6ZSAtIDE4LCBwdWxsU2NyZWVuWSArIChwdWxsU2NyZWVuWSA+IHN5ID8gMjQgOiAtMjQpKVxuICAgICAgKTtcbiAgICAgIGN0eC5mb250ID0gJzcwMCAxM3B4IFwiQ2Fycm9tRGlzcGxheVwiLCBzeXN0ZW0tdWksIHNhbnMtc2VyaWYnO1xuICAgICAgY29uc3QgdHcgPSBjdHgubWVhc3VyZVRleHQobGFiZWwpLndpZHRoO1xuICAgICAgY29uc3QgYncgPSB0dyArIDE2O1xuICAgICAgY29uc3QgYmggPSAyMjtcbiAgICAgIHRoaXMucm91bmRSZWN0UGF0aChjdHgsIGx4IC0gYncgLyAyLCBseSAtIGJoIC8gMiwgYncsIGJoLCAxMSk7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjU1LCAyNDgsIDI0NiwgMC45NSknO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjZDk4YTlhJztcbiAgICAgIGN0eC5saW5lV2lkdGggPSAxLjY7XG4gICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJyM3YjNjNGQnO1xuICAgICAgY3R4LnRleHRBbGlnbiA9ICdjZW50ZXInO1xuICAgICAgY3R4LnRleHRCYXNlbGluZSA9ICdtaWRkbGUnO1xuICAgICAgY3R4LmZpbGxUZXh0KGxhYmVsLCBseCwgbHkgKyAwLjUpO1xuICAgIH1cblxuICAgIGN0eC5yZXN0b3JlKCk7XG4gIH1cblxuICBwcml2YXRlIGRyYXdQaWVjZShcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICBwOiBQaWVjZSxcbiAgICBwbGF5WDogbnVtYmVyLFxuICAgIHBsYXlZOiBudW1iZXIsXG4gICAgcGxheVNpemU6IG51bWJlcixcbiAgICBzdHJpa2VyU2tpbjogU3RyaWtlclNraW4sXG4gICAgY29pblNldDogQ29pblNldElkXG4gICk6IHZvaWQge1xuICAgIGNvbnN0IHB4ID0gcGxheVggKyBwLnggKiBwbGF5U2l6ZTtcbiAgICBjb25zdCBweSA9IHBsYXlZICsgcC55ICogcGxheVNpemU7XG4gICAgbGV0IHNjYWxlID0gMTtcbiAgICBsZXQgYWxwaGEgPSAxO1xuXG4gICAgaWYgKHAucG9ja2V0aW5nKSB7XG4gICAgICBjb25zdCB0ID0gcC5wb2NrZXRpbmcucHJvZ3Jlc3M7XG4gICAgICBzY2FsZSA9IE1hdGgubWF4KDAuMTgsIDEgLSB0ICogMC44Mik7XG4gICAgICBhbHBoYSA9IE1hdGgubWF4KDAsIDEgLSB0ICogMC45NSk7XG4gICAgfVxuXG4gICAgY29uc3QgciA9IHAucmFkaXVzICogcGxheVNpemUgKiBzY2FsZTtcblxuICAgIGN0eC5zYXZlKCk7XG4gICAgY3R4Lmdsb2JhbEFscGhhID0gYWxwaGE7XG5cbiAgICAvLyBUaGVtZWQgZ2xvdyBhdXJhIHVuZGVybmVhdGggc3RyaWtlclxuICAgIGlmIChwLmtpbmQgPT09ICdzdHJpa2VyJyAmJiAhcC5wb2NrZXRpbmcpIHtcbiAgICAgIGNvbnN0IHNEZWYgPSBnZXRTdHJpa2VyRGVmKHN0cmlrZXJTa2luKTtcbiAgICAgIGNvbnN0IGhhbG8gPSBjdHguY3JlYXRlUmFkaWFsR3JhZGllbnQocHgsIHB5LCByICogMC43MiwgcHgsIHB5LCByICogMS41Mik7XG4gICAgICBoYWxvLmFkZENvbG9yU3RvcCgwLCBzRGVmLnBhbGV0dGUuZ2xvdyk7XG4gICAgICBoYWxvLmFkZENvbG9yU3RvcCgwLjYsIHNEZWYucGFsZXR0ZS5nbG93LnJlcGxhY2UoL1tcXGQuXStcXCkkLywgJzAuMiknKSk7XG4gICAgICBoYWxvLmFkZENvbG9yU3RvcCgxLCAncmdiYSgyNTUsIDI1NSwgMjU1LCAwKScpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYyhweCwgcHksIHIgKiAxLjUyLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gaGFsbztcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgfVxuXG4gICAgLy8gR3JvdW5kZWQgc29mdCBjb250YWN0IHNoYWRvd1xuICAgIGlmICghcC5wb2NrZXRpbmcpIHtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMocHggKyByICogMC4xMywgcHkgKyByICogMC4xOCwgciAqIDEuMDMsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSAncmdiYSgxMTYsIDY4LCA2MCwgMC4yOCknO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9XG5cbiAgICBjdHgudHJhbnNsYXRlKHB4LCBweSk7XG4gICAgY3R4LnJvdGF0ZShwLmFuZ2xlKTtcblxuICAgIGlmIChwLmtpbmQgPT09ICdzdHJpa2VyJykge1xuICAgICAgdGhpcy5kcmF3U3RyaWtlcihjdHgsIHIsIHN0cmlrZXJTa2luKTtcbiAgICB9IGVsc2Uge1xuICAgICAgdGhpcy5kcmF3VGhlbWVkQ29pbihjdHgsIHIsIHAua2luZCwgY29pblNldCk7XG4gICAgfVxuXG4gICAgY3R4LnJlc3RvcmUoKTtcbiAgfVxuXG4gIHByaXZhdGUgZHJhd1N0YXJTaGFwZShcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICBwb2ludHM6IG51bWJlcixcbiAgICBvdXRlclI6IG51bWJlcixcbiAgICBpbm5lclI6IG51bWJlclxuICApOiB2b2lkIHtcbiAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgZm9yIChsZXQgaSA9IDA7IGkgPCBwb2ludHMgKiAyOyBpKyspIHtcbiAgICAgIGNvbnN0IHJhZCA9IGkgJSAyID09PSAwID8gb3V0ZXJSIDogaW5uZXJSO1xuICAgICAgY29uc3QgYSA9IChpICogTWF0aC5QSSkgLyBwb2ludHMgLSBNYXRoLlBJIC8gMjtcbiAgICAgIGlmIChpID09PSAwKSBjdHgubW92ZVRvKE1hdGguY29zKGEpICogcmFkLCBNYXRoLnNpbihhKSAqIHJhZCk7XG4gICAgICBlbHNlIGN0eC5saW5lVG8oTWF0aC5jb3MoYSkgKiByYWQsIE1hdGguc2luKGEpICogcmFkKTtcbiAgICB9XG4gICAgY3R4LmNsb3NlUGF0aCgpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3VGhlbWVkQ29pbihcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICByOiBudW1iZXIsXG4gICAga2luZDogJ3doaXRlJyB8ICdibGFjaycgfCAncXVlZW4nLFxuICAgIGNvaW5TZXQ6IENvaW5TZXRJZFxuICApOiB2b2lkIHtcbiAgICBjb25zdCBzZXQgPSBnZXRDb2luU2V0RGVmKGNvaW5TZXQpO1xuXG4gICAgaWYgKGtpbmQgPT09ICd3aGl0ZScpIHtcbiAgICAgIGNvbnN0IGMgPSBzZXQubGlnaHQ7XG4gICAgICBjb25zdCBnID0gY3R4LmNyZWF0ZVJhZGlhbEdyYWRpZW50KC1yICogMC4zMiwgLXIgKiAwLjMyLCByICogMC4wNSwgMCwgMCwgcik7XG4gICAgICBnLmFkZENvbG9yU3RvcCgwLCBjLmMwKTtcbiAgICAgIGcuYWRkQ29sb3JTdG9wKDAuNTUsIGMuYzEpO1xuICAgICAgZy5hZGRDb2xvclN0b3AoMC44NiwgYy5jMik7XG4gICAgICBnLmFkZENvbG9yU3RvcCgxLCBjLmMzKTtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMoMCwgMCwgciwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9IGc7XG4gICAgICBjdHguZmlsbCgpO1xuXG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSBjLnJpbTtcbiAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLjIsIHIgKiAwLjA4KTtcbiAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgLy8gSW5uZXIgdHVybmVkIHJpbmdcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMoMCwgMCwgciAqIDAuNzUsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9IGMuZGV0YWlsO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDAuOSwgciAqIDAuMDU1KTtcbiAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgLy8gVGhlbWUtc3BlY2lmaWMgY2VudGVyIG1vdGlmXG4gICAgICBpZiAoc2V0Lm1vdGlmID09PSAnc2FrdXJhJykge1xuICAgICAgICB0aGlzLmRyYXdTYWt1cmFGbG93ZXIoY3R4LCAwLCAwLCByICogMC40NiwgYy5hY2NlbnQsIGMuZGV0YWlsLCBjLnJpbSk7XG4gICAgICB9IGVsc2UgaWYgKHNldC5tb3RpZiA9PT0gJ3JveWFsJykge1xuICAgICAgICB0aGlzLmRyYXdTdGFyU2hhcGUoY3R4LCA4LCByICogMC40OCwgciAqIDAuMjQpO1xuICAgICAgICBjdHguZmlsbFN0eWxlID0gYy5hY2NlbnQ7XG4gICAgICAgIGN0eC5maWxsKCk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IGMuZGV0YWlsO1xuICAgICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMC44LCByICogMC4wNDUpO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICB9IGVsc2UgaWYgKHNldC5tb3RpZiA9PT0gJ2phZGUnKSB7XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4LmFyYygwLCAwLCByICogMC40MiwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgICBjdHguc3Ryb2tlU3R5bGUgPSBjLmRldGFpbDtcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEuMiwgciAqIDAuMDY1KTtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5hcmMoMCwgMCwgciAqIDAuMTYsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgICAgY3R4LmZpbGxTdHlsZSA9IGMucmltO1xuICAgICAgICBjdHguZmlsbCgpO1xuICAgICAgfSBlbHNlIGlmIChzZXQubW90aWYgPT09ICduZW9uJykge1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGZvciAobGV0IGkgPSAwOyBpIDwgNjsgaSsrKSB7XG4gICAgICAgICAgY29uc3QgYSA9IChpICogTWF0aC5QSSkgLyAzO1xuICAgICAgICAgIGNvbnN0IHggPSBNYXRoLmNvcyhhKSAqIHIgKiAwLjQ0O1xuICAgICAgICAgIGNvbnN0IHkgPSBNYXRoLnNpbihhKSAqIHIgKiAwLjQ0O1xuICAgICAgICAgIGlmIChpID09PSAwKSBjdHgubW92ZVRvKHgsIHkpO1xuICAgICAgICAgIGVsc2UgY3R4LmxpbmVUbyh4LCB5KTtcbiAgICAgICAgfVxuICAgICAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IGMuZGV0YWlsO1xuICAgICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS4yLCByICogMC4wNik7XG4gICAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHguYXJjKDAsIDAsIHIgKiAwLjE0LCAwLCBNYXRoLlBJICogMik7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBjLmFjY2VudDtcbiAgICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIH0gZWxzZSBpZiAoc2V0Lm1vdGlmID09PSAncXVhcnR6Jykge1xuICAgICAgICB0aGlzLmRyYXdTdGFyU2hhcGUoY3R4LCA0LCByICogMC41LCByICogMC4xOCk7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBjLmFjY2VudDtcbiAgICAgICAgY3R4LmZpbGwoKTtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gYy5kZXRhaWw7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgwLjgsIHIgKiAwLjA0NSk7XG4gICAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIC8vIENlbGVzdGlhbCBjcmVzY2VudFxuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5hcmMoMCwgMCwgciAqIDAuMzYsIDAuMzUsIE1hdGguUEkgKiAyIC0gMC4zNSk7XG4gICAgICAgIGN0eC5hcmMociAqIDAuMTQsIDAsIHIgKiAwLjI4LCBNYXRoLlBJICogMiAtIDAuNTUsIDAuNTUsIHRydWUpO1xuICAgICAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBjLmFjY2VudDtcbiAgICAgICAgY3R4LmZpbGwoKTtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gYy5kZXRhaWw7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgwLjcsIHIgKiAwLjA0KTtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgfVxuXG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHguZWxsaXBzZSgtciAqIDAuMjgsIC1yICogMC4zLCByICogMC4zNCwgciAqIDAuMTUsIC1NYXRoLlBJIC8gNCwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9IGMuc3BlY3VsYXI7XG4gICAgICBjdHguZmlsbCgpO1xuICAgIH0gZWxzZSBpZiAoa2luZCA9PT0gJ2JsYWNrJykge1xuICAgICAgY29uc3QgYyA9IHNldC5kYXJrO1xuICAgICAgY29uc3QgZyA9IGN0eC5jcmVhdGVSYWRpYWxHcmFkaWVudCgtciAqIDAuMywgLXIgKiAwLjMsIHIgKiAwLjA1LCAwLCAwLCByKTtcbiAgICAgIGcuYWRkQ29sb3JTdG9wKDAsIGMuYzApO1xuICAgICAgZy5hZGRDb2xvclN0b3AoMC40NSwgYy5jMSk7XG4gICAgICBnLmFkZENvbG9yU3RvcCgwLjg1LCBjLmMyKTtcbiAgICAgIGcuYWRkQ29sb3JTdG9wKDEsIGMuYzMpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYygwLCAwLCByLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gZztcbiAgICAgIGN0eC5maWxsKCk7XG5cbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9IGMucmltO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEuMiwgciAqIDAuMDgpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgICBjb25zdCByaW5ncyA9IFswLjc2LCAwLjU0LCAwLjMyXTtcbiAgICAgIGZvciAoY29uc3QgZnJhYyBvZiByaW5ncykge1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5hcmMoMCwgMCwgciAqIGZyYWMsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gYy5yaW5nRGFyaztcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEsIHIgKiAwLjA1NSk7XG4gICAgICAgIGN0eC5zdHJva2UoKTtcblxuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5hcmMoLXIgKiAwLjAyNSwgLXIgKiAwLjAyNSwgciAqIChmcmFjIC0gMC4wNCksIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gYy5yaW5nTGlnaHQ7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgwLjcsIHIgKiAwLjA0KTtcbiAgICAgICAgY3R4LnN0cm9rZSgpO1xuICAgICAgfVxuXG4gICAgICBpZiAoc2V0Lm1vdGlmID09PSAnbmVvbicgfHwgc2V0Lm1vdGlmID09PSAnY2VsZXN0aWFsJykge1xuICAgICAgICB0aGlzLmRyYXdTdGFyU2hhcGUoY3R4LCA0LCByICogMC4yNiwgciAqIDAuMSk7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBjLnJpbTtcbiAgICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIH1cblxuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmVsbGlwc2UoLXIgKiAwLjI4LCAtciAqIDAuMywgciAqIDAuMzIsIHIgKiAwLjE0LCAtTWF0aC5QSSAvIDQsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBjLnNwZWN1bGFyO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9IGVsc2Uge1xuICAgICAgLy8gUXVlZW4gQ29pblxuICAgICAgY29uc3QgcSA9IHNldC5xdWVlbjtcbiAgICAgIGNvbnN0IGcgPSBjdHguY3JlYXRlUmFkaWFsR3JhZGllbnQoLXIgKiAwLjMyLCAtciAqIDAuMzIsIHIgKiAwLjA1LCAwLCAwLCByKTtcbiAgICAgIGcuYWRkQ29sb3JTdG9wKDAsIHEuYzApO1xuICAgICAgZy5hZGRDb2xvclN0b3AoMC40NSwgcS5jMSk7XG4gICAgICBnLmFkZENvbG9yU3RvcCgwLjg0LCBxLmMyKTtcbiAgICAgIGcuYWRkQ29sb3JTdG9wKDEsIHEuYzMpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYygwLCAwLCByLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gZztcbiAgICAgIGN0eC5maWxsKCk7XG5cbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9IHEucmltO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEuNSwgciAqIDAuMDkpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHguYXJjKDAsIDAsIHIgKiAwLjc0LCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSBxLnJpbmc7XG4gICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMSwgciAqIDAuMDUpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgICAvLyBUaGVtZWQgUXVlZW4gQ2VudGVyIEVtYmxlbVxuICAgICAgY3R4LnNhdmUoKTtcbiAgICAgIGNvbnN0IGhzID0gciAqIDAuNDQ7XG4gICAgICBjb25zdCBoZyA9IGN0eC5jcmVhdGVMaW5lYXJHcmFkaWVudCgwLCAtaHMsIDAsIGhzKTtcbiAgICAgIGhnLmFkZENvbG9yU3RvcCgwLCBxLmVtYmxlbVRvcCk7XG4gICAgICBoZy5hZGRDb2xvclN0b3AoMC41LCBxLmVtYmxlbU1pZCk7XG4gICAgICBoZy5hZGRDb2xvclN0b3AoMSwgcS5lbWJsZW1Cb3QpO1xuXG4gICAgICBpZiAoc2V0Lm1vdGlmID09PSAncm95YWwnKSB7XG4gICAgICAgIC8vIFNvdmVyZWlnbiBDcm93blxuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5tb3ZlVG8oLWhzICogMC44NSwgaHMgKiAwLjU1KTtcbiAgICAgICAgY3R4LmxpbmVUbygtaHMgKiAwLjk1LCAtaHMgKiAwLjM1KTtcbiAgICAgICAgY3R4LmxpbmVUbygtaHMgKiAwLjM1LCBocyAqIDAuMDgpO1xuICAgICAgICBjdHgubGluZVRvKDAsIC1ocyAqIDAuNjUpO1xuICAgICAgICBjdHgubGluZVRvKGhzICogMC4zNSwgaHMgKiAwLjA4KTtcbiAgICAgICAgY3R4LmxpbmVUbyhocyAqIDAuOTUsIC1ocyAqIDAuMzUpO1xuICAgICAgICBjdHgubGluZVRvKGhzICogMC44NSwgaHMgKiAwLjU1KTtcbiAgICAgICAgY3R4LmNsb3NlUGF0aCgpO1xuICAgICAgfSBlbHNlIGlmIChzZXQubW90aWYgPT09ICduZW9uJyB8fCBzZXQubW90aWYgPT09ICdjZWxlc3RpYWwnKSB7XG4gICAgICAgIC8vIFJhZGlhbnQgNi1Qb2ludCBTdGFyXG4gICAgICAgIHRoaXMuZHJhd1N0YXJTaGFwZShjdHgsIDYsIGhzICogMC45NSwgaHMgKiAwLjQyKTtcbiAgICAgIH0gZWxzZSBpZiAoc2V0Lm1vdGlmID09PSAnamFkZScpIHtcbiAgICAgICAgLy8gTG90dXMgRGlhbW9uZFxuICAgICAgICB0aGlzLmRyYXdTdGFyU2hhcGUoY3R4LCA4LCBocyAqIDAuOTIsIGhzICogMC40NSk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICAvLyBHbGVhbWluZyBHb2xkIEhlYXJ0IChTYWt1cmEgJiBSb3NlIFF1YXJ0eilcbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHgubW92ZVRvKDAsIGhzICogMC43NSk7XG4gICAgICAgIGN0eC5iZXppZXJDdXJ2ZVRvKC1ocyAqIDEuMjUsIGhzICogMC4wNSwgLWhzICogMC45NSwgLWhzICogMC45NSwgMCwgLWhzICogMC4yOCk7XG4gICAgICAgIGN0eC5iZXppZXJDdXJ2ZVRvKGhzICogMC45NSwgLWhzICogMC45NSwgaHMgKiAxLjI1LCBocyAqIDAuMDUsIDAsIGhzICogMC43NSk7XG4gICAgICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICAgIH1cbiAgICAgIGN0eC5maWxsU3R5bGUgPSBoZztcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSBxLmVtYmxlbVN0cm9rZTtcbiAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgwLjgsIHIgKiAwLjA0KTtcbiAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgIGN0eC5yZXN0b3JlKCk7XG5cbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5lbGxpcHNlKC1yICogMC4yOCwgLXIgKiAwLjMsIHIgKiAwLjMyLCByICogMC4xNCwgLU1hdGguUEkgLyA0LCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjU1LCAyNTUsIDI1NSwgMC40MiknO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIGRyYXdTdHJpa2VyKGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJELCByOiBudW1iZXIsIHNraW46IFN0cmlrZXJTa2luKTogdm9pZCB7XG4gICAgY29uc3QgZGVmID0gZ2V0U3RyaWtlckRlZihza2luKTtcbiAgICBjb25zdCBwYWwgPSBkZWYucGFsZXR0ZTtcblxuICAgIGNvbnN0IGcgPSBjdHguY3JlYXRlUmFkaWFsR3JhZGllbnQoLXIgKiAwLjMsIC1yICogMC4zLCByICogMC4wNiwgMCwgMCwgcik7XG4gICAgZy5hZGRDb2xvclN0b3AoMCwgcGFsLmMwKTtcbiAgICBnLmFkZENvbG9yU3RvcCgwLjU4LCBwYWwuYzEpO1xuICAgIGcuYWRkQ29sb3JTdG9wKDAuODgsIHBhbC5jMik7XG4gICAgZy5hZGRDb2xvclN0b3AoMSwgcGFsLnJpbSk7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5hcmMoMCwgMCwgciwgMCwgTWF0aC5QSSAqIDIpO1xuICAgIGN0eC5maWxsU3R5bGUgPSBnO1xuICAgIGN0eC5maWxsKCk7XG5cbiAgICAvLyBPdXRlciBtZXRhbGxpYy9uZW9uIHJpbVxuICAgIGN0eC5zdHJva2VTdHlsZSA9IHBhbC5yaW07XG4gICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDIsIHIgKiAwLjA5NSk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgLy8gRGVsaWNhdGUgaW5uZXIgZmlsaWdyZWUgcmluZ1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguYXJjKDAsIDAsIHIgKiAwLjc4LCAwLCBNYXRoLlBJICogMik7XG4gICAgY3R4LnN0cm9rZVN0eWxlID0gcGFsLmFjY2VudDtcbiAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMS40LCByICogMC4wNjUpO1xuICAgIGN0eC5zdHJva2UoKTtcblxuICAgIC8vIDggcGVyaW1ldGVyIGJlYWRzL3N0dWRzICh2aXNpYmxlIHNwaW4gd2hlbiBmbGlja2VkISlcbiAgICBmb3IgKGxldCBpID0gMDsgaSA8IDg7IGkrKykge1xuICAgICAgY29uc3QgYSA9IChpICogTWF0aC5QSSAqIDIpIC8gODtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMoTWF0aC5jb3MoYSkgKiByICogMC43OCwgTWF0aC5zaW4oYSkgKiByICogMC43OCwgTWF0aC5tYXgoMS42LCByICogMC4wOSksIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSBpICUgMiA9PT0gMCA/IHBhbC5kb3QgOiBwYWwuYWNjZW50O1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9IHBhbC5yaW07XG4gICAgICBjdHgubGluZVdpZHRoID0gMC43O1xuICAgICAgY3R4LnN0cm9rZSgpO1xuICAgIH1cblxuICAgIC8vIENlbnRlciBjcnlzdGFsL21lZGFsbGlvbiBjb3JlXG4gICAgY29uc3QgaW5uZXJHID0gY3R4LmNyZWF0ZVJhZGlhbEdyYWRpZW50KC1yICogMC4xNiwgLXIgKiAwLjE2LCByICogMC4wNCwgMCwgMCwgciAqIDAuNTUpO1xuICAgIGlubmVyRy5hZGRDb2xvclN0b3AoMCwgZGVmLm1vdGlmID09PSAnY3liZXInID8gJyMzYTRiODInIDogJyNmZmZmZmYnKTtcbiAgICBpbm5lckcuYWRkQ29sb3JTdG9wKDAuNTUsIHBhbC5jMCk7XG4gICAgaW5uZXJHLmFkZENvbG9yU3RvcCgxLCBwYWwuYzEpO1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguYXJjKDAsIDAsIHIgKiAwLjU0LCAwLCBNYXRoLlBJICogMik7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGlubmVyRztcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgLy8gVW5pcXVlIFN0cmlrZXIgQ2VudGVyIEVtYmxlbSBieSBUaGVtZVxuICAgIGN0eC5zYXZlKCk7XG4gICAgaWYgKGRlZi5tb3RpZiA9PT0gJ3Nha3VyYScpIHtcbiAgICAgIHRoaXMuZHJhd1Nha3VyYUZsb3dlcihjdHgsIDAsIDAsIHIgKiAwLjM2LCAnI2ZmYjljYycsICcjZDk3YTk2JywgJyNmN2Q1OGInKTtcbiAgICB9IGVsc2UgaWYgKGRlZi5tb3RpZiA9PT0gJ2NyeXN0YWwnKSB7XG4gICAgICB0aGlzLmRyYXdTdGFyU2hhcGUoY3R4LCA0LCByICogMC4zOCwgciAqIDAuMTQpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjZjI4YmI2JztcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgICBjdHguc3Ryb2tlU3R5bGUgPSAnI2ZmZmZmZic7XG4gICAgICBjdHgubGluZVdpZHRoID0gTWF0aC5tYXgoMSwgciAqIDAuMDQ1KTtcbiAgICAgIGN0eC5zdHJva2UoKTtcbiAgICB9IGVsc2UgaWYgKGRlZi5tb3RpZiA9PT0gJ2xvdHVzJykge1xuICAgICAgdGhpcy5kcmF3U3RhclNoYXBlKGN0eCwgOCwgciAqIDAuMzYsIHIgKiAwLjE4KTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSAnIzM5YTg3Yyc7XG4gICAgICBjdHguZmlsbCgpO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJyNmN2RmOTQnO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEsIHIgKiAwLjA0NSk7XG4gICAgICBjdHguc3Ryb2tlKCk7XG4gICAgfSBlbHNlIGlmIChkZWYubW90aWYgPT09ICdjcm93bicpIHtcbiAgICAgIGNvbnN0IGhzID0gciAqIDAuMzQ7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHgubW92ZVRvKC1ocyAqIDAuODUsIGhzICogMC41Mik7XG4gICAgICBjdHgubGluZVRvKC1ocyAqIDAuOTUsIC1ocyAqIDAuMzUpO1xuICAgICAgY3R4LmxpbmVUbygtaHMgKiAwLjM1LCBocyAqIDAuMDgpO1xuICAgICAgY3R4LmxpbmVUbygwLCAtaHMgKiAwLjYyKTtcbiAgICAgIGN0eC5saW5lVG8oaHMgKiAwLjM1LCBocyAqIDAuMDgpO1xuICAgICAgY3R4LmxpbmVUbyhocyAqIDAuOTUsIC1ocyAqIDAuMzUpO1xuICAgICAgY3R4LmxpbmVUbyhocyAqIDAuODUsIGhzICogMC41Mik7XG4gICAgICBjdHguY2xvc2VQYXRoKCk7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJyNlNjM5NTYnO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjOWM2MjEyJztcbiAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLCByICogMC4wNDUpO1xuICAgICAgY3R4LnN0cm9rZSgpO1xuICAgIH0gZWxzZSBpZiAoZGVmLm1vdGlmID09PSAnY3liZXInKSB7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBmb3IgKGxldCBpID0gMDsgaSA8IDY7IGkrKykge1xuICAgICAgICBjb25zdCBhID0gKGkgKiBNYXRoLlBJKSAvIDM7XG4gICAgICAgIGNvbnN0IHggPSBNYXRoLmNvcyhhKSAqIHIgKiAwLjM0O1xuICAgICAgICBjb25zdCB5ID0gTWF0aC5zaW4oYSkgKiByICogMC4zNDtcbiAgICAgICAgaWYgKGkgPT09IDApIGN0eC5tb3ZlVG8oeCwgeSk7XG4gICAgICAgIGVsc2UgY3R4LmxpbmVUbyh4LCB5KTtcbiAgICAgIH1cbiAgICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICAgIGN0eC5zdHJva2VTdHlsZSA9ICcjNDhmMGZmJztcbiAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLjUsIHIgKiAwLjA2NSk7XG4gICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHguYXJjKDAsIDAsIHIgKiAwLjEyLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJyNmZjUyYjgnO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9IGVsc2UgaWYgKGRlZi5tb3RpZiA9PT0gJ2NyZXNjZW50Jykge1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYygtciAqIDAuMDMsIDAsIHIgKiAwLjMsIDAuMzUsIE1hdGguUEkgKiAyIC0gMC4zNSk7XG4gICAgICBjdHguYXJjKHIgKiAwLjA5LCAwLCByICogMC4yMywgTWF0aC5QSSAqIDIgLSAwLjU1LCAwLjU1LCB0cnVlKTtcbiAgICAgIGN0eC5jbG9zZVBhdGgoKTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSAnI2YyY2I3Mic7XG4gICAgICBjdHguZmlsbCgpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYyhyICogMC4xNiwgLXIgKiAwLjA1LCByICogMC4wNiwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9ICcjZmZmZmZmJztcbiAgICAgIGN0eC5maWxsKCk7XG4gICAgfSBlbHNlIGlmIChkZWYubW90aWYgPT09ICdwaG9lbml4Jykge1xuICAgICAgdGhpcy5kcmF3U3RhclNoYXBlKGN0eCwgNiwgciAqIDAuMzgsIHIgKiAwLjE2KTtcbiAgICAgIGN0eC5maWxsU3R5bGUgPSAnI2ZmNGIzZSc7XG4gICAgICBjdHguZmlsbCgpO1xuICAgICAgY3R4LnN0cm9rZVN0eWxlID0gJyNmZmU4OTQnO1xuICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEsIHIgKiAwLjA0NSk7XG4gICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICBjdHguYXJjKDAsIDAsIHIgKiAwLjEyLCAwLCBNYXRoLlBJICogMik7XG4gICAgICBjdHguZmlsbFN0eWxlID0gJyNmZmY1Y2MnO1xuICAgICAgY3R4LmZpbGwoKTtcbiAgICB9XG4gICAgY3R4LnJlc3RvcmUoKTtcblxuICAgIC8vIEdsb3NzeSBzcGVjdWxhciBjcmVzY2VudFxuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHguZWxsaXBzZSgtciAqIDAuMjQsIC1yICogMC4yOCwgciAqIDAuMzYsIHIgKiAwLjE3LCAtTWF0aC5QSSAvIDQsIDAsIE1hdGguUEkgKiAyKTtcbiAgICBjdHguZmlsbFN0eWxlID0gJ3JnYmEoMjU1LCAyNTUsIDI1NSwgMC41OCknO1xuICAgIGN0eC5maWxsKCk7XG4gIH1cblxuICAvKiogUmVuZGVyIGEgY3Jpc3AgaGlnaC1EUEkgbGl2ZSBzaG93Y2FzZSBvZiBhIFN0cmlrZXIgKyBDb2luIFNldCBvbnRvIGEgU2hvcCBwcmV2aWV3IGNhbnZhcyAqL1xuICBwdWJsaWMgcmVuZGVyQ29zbWV0aWNQcmV2aWV3KFxuICAgIHRhcmdldENhbnZhczogSFRNTENhbnZhc0VsZW1lbnQsXG4gICAgc3RyaWtlclNraW46IFN0cmlrZXJTa2luLFxuICAgIGNvaW5TZXQ6IENvaW5TZXRJZCxcbiAgICBmb2N1czogJ3N0cmlrZXInIHwgJ2NvaW5zJ1xuICApOiB2b2lkIHtcbiAgICBjb25zdCBkcHIgPSBNYXRoLm1pbih3aW5kb3cuZGV2aWNlUGl4ZWxSYXRpbyB8fCAxLCAyKTtcbiAgICBjb25zdCBjc3NXID0gdGFyZ2V0Q2FudmFzLmNsaWVudFdpZHRoIHx8IDI4MDtcbiAgICBjb25zdCBjc3NIID0gdGFyZ2V0Q2FudmFzLmNsaWVudEhlaWdodCB8fCAxMTA7XG4gICAgaWYgKHRhcmdldENhbnZhcy53aWR0aCAhPT0gTWF0aC5yb3VuZChjc3NXICogZHByKSB8fCB0YXJnZXRDYW52YXMuaGVpZ2h0ICE9PSBNYXRoLnJvdW5kKGNzc0ggKiBkcHIpKSB7XG4gICAgICB0YXJnZXRDYW52YXMud2lkdGggPSBNYXRoLnJvdW5kKGNzc1cgKiBkcHIpO1xuICAgICAgdGFyZ2V0Q2FudmFzLmhlaWdodCA9IE1hdGgucm91bmQoY3NzSCAqIGRwcik7XG4gICAgfVxuICAgIGNvbnN0IGN0eCA9IHRhcmdldENhbnZhcy5nZXRDb250ZXh0KCcyZCcpO1xuICAgIGlmICghY3R4KSByZXR1cm47XG5cbiAgICBjdHguc2F2ZSgpO1xuICAgIGN0eC5zZXRUcmFuc2Zvcm0oZHByLCAwLCAwLCBkcHIsIDAsIDApO1xuICAgIGN0eC5jbGVhclJlY3QoMCwgMCwgY3NzVywgY3NzSCk7XG5cbiAgICAvLyBXYXJtIG1hcGxlIG1pbmkgYm9hcmQgYmFja2Ryb3BcbiAgICBjb25zdCBiZyA9IGN0eC5jcmVhdGVSYWRpYWxHcmFkaWVudChjc3NXICogMC41LCBjc3NIICogMC41LCAxMCwgY3NzVyAqIDAuNSwgY3NzSCAqIDAuNSwgY3NzVyAqIDAuNik7XG4gICAgYmcuYWRkQ29sb3JTdG9wKDAsICcjZmFlY2Q5Jyk7XG4gICAgYmcuYWRkQ29sb3JTdG9wKDEsICcjZThjZGE4Jyk7XG4gICAgY3R4LmZpbGxTdHlsZSA9IGJnO1xuICAgIHRoaXMucm91bmRSZWN0UGF0aChjdHgsIDAsIDAsIGNzc1csIGNzc0gsIDE2KTtcbiAgICBjdHguZmlsbCgpO1xuXG4gICAgLy8gRGVjb3JhdGl2ZSByb3NlIGJhc2VsaW5lIGFjcm9zcyB0aGUgcHJldmlld1xuICAgIGN0eC5zdHJva2VTdHlsZSA9ICdyZ2JhKDE5NywgMTI2LCAxMzUsIDAuNDUpJztcbiAgICBjdHgubGluZVdpZHRoID0gMS41O1xuICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICBjdHgubW92ZVRvKDE2LCBjc3NIICogMC41IC0gMTQpO1xuICAgIGN0eC5saW5lVG8oY3NzVyAtIDE2LCBjc3NIICogMC41IC0gMTQpO1xuICAgIGN0eC5tb3ZlVG8oMTYsIGNzc0ggKiAwLjUgKyAxNCk7XG4gICAgY3R4LmxpbmVUbyhjc3NXIC0gMTYsIGNzc0ggKiAwLjUgKyAxNCk7XG4gICAgY3R4LnN0cm9rZSgpO1xuXG4gICAgY29uc3QgZHJhd1NoYWRvd2VkID0gKGN4OiBudW1iZXIsIGN5OiBudW1iZXIsIHI6IG51bWJlciwgZHJhd0ZuOiAoKSA9PiB2b2lkKSA9PiB7XG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgY3R4LmFyYyhjeCArIHIgKiAwLjEyLCBjeSArIHIgKiAwLjE2LCByICogMS4wMywgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9ICdyZ2JhKDExNiwgNjgsIDYwLCAwLjI1KSc7XG4gICAgICBjdHguZmlsbCgpO1xuICAgICAgY3R4LnRyYW5zbGF0ZShjeCwgY3kpO1xuICAgICAgZHJhd0ZuKCk7XG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH07XG5cbiAgICBjb25zdCBjeSA9IGNzc0ggKiAwLjU7XG4gICAgaWYgKGZvY3VzID09PSAnc3RyaWtlcicpIHtcbiAgICAgIGNvbnN0IHNEZWYgPSBnZXRTdHJpa2VyRGVmKHN0cmlrZXJTa2luKTtcbiAgICAgIGNvbnN0IHNyID0gTWF0aC5taW4oY3NzSCAqIDAuMzYsIDM2KTtcbiAgICAgIC8vIEdsb3cgaGFsb1xuICAgICAgY29uc3QgaGFsbyA9IGN0eC5jcmVhdGVSYWRpYWxHcmFkaWVudChjc3NXICogMC41LCBjeSwgc3IgKiAwLjcsIGNzc1cgKiAwLjUsIGN5LCBzciAqIDEuNTUpO1xuICAgICAgaGFsby5hZGRDb2xvclN0b3AoMCwgc0RlZi5wYWxldHRlLmdsb3cpO1xuICAgICAgaGFsby5hZGRDb2xvclN0b3AoMSwgJ3JnYmEoMjU1LDI1NSwyNTUsMCknKTtcbiAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgIGN0eC5hcmMoY3NzVyAqIDAuNSwgY3ksIHNyICogMS41NSwgMCwgTWF0aC5QSSAqIDIpO1xuICAgICAgY3R4LmZpbGxTdHlsZSA9IGhhbG87XG4gICAgICBjdHguZmlsbCgpO1xuXG4gICAgICBjb25zdCBjciA9IHNyICogMC42NDtcbiAgICAgIGRyYXdTaGFkb3dlZChjc3NXICogMC4yMiwgY3ksIGNyLCAoKSA9PiB0aGlzLmRyYXdUaGVtZWRDb2luKGN0eCwgY3IsICd3aGl0ZScsIGNvaW5TZXQpKTtcbiAgICAgIGRyYXdTaGFkb3dlZChjc3NXICogMC43OCwgY3ksIGNyLCAoKSA9PiB0aGlzLmRyYXdUaGVtZWRDb2luKGN0eCwgY3IsICdibGFjaycsIGNvaW5TZXQpKTtcbiAgICAgIGRyYXdTaGFkb3dlZChjc3NXICogMC41LCBjeSwgc3IsICgpID0+IHRoaXMuZHJhd1N0cmlrZXIoY3R4LCBzciwgc3RyaWtlclNraW4pKTtcbiAgICB9IGVsc2Uge1xuICAgICAgY29uc3QgY3IgPSBNYXRoLm1pbihjc3NIICogMC4zMSwgMzEpO1xuICAgICAgZHJhd1NoYWRvd2VkKGNzc1cgKiAwLjI0LCBjeSwgY3IsICgpID0+IHRoaXMuZHJhd1RoZW1lZENvaW4oY3R4LCBjciwgJ3doaXRlJywgY29pblNldCkpO1xuICAgICAgZHJhd1NoYWRvd2VkKGNzc1cgKiAwLjUsIGN5LCBjciAqIDEuMDYsICgpID0+IHRoaXMuZHJhd1RoZW1lZENvaW4oY3R4LCBjciAqIDEuMDYsICdxdWVlbicsIGNvaW5TZXQpKTtcbiAgICAgIGRyYXdTaGFkb3dlZChjc3NXICogMC43NiwgY3ksIGNyLCAoKSA9PiB0aGlzLmRyYXdUaGVtZWRDb2luKGN0eCwgY3IsICdibGFjaycsIGNvaW5TZXQpKTtcbiAgICB9XG5cbiAgICBjdHgucmVzdG9yZSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBkcmF3UGFydGljbGVzKFxuICAgIGN0eDogQ2FudmFzUmVuZGVyaW5nQ29udGV4dDJELFxuICAgIHBsYXlYOiBudW1iZXIsXG4gICAgcGxheVk6IG51bWJlcixcbiAgICBwbGF5U2l6ZTogbnVtYmVyXG4gICk6IHZvaWQge1xuICAgIGZvciAoY29uc3QgcCBvZiB0aGlzLnBhcnRpY2xlcykge1xuICAgICAgY29uc3QgdCA9IHAubGlmZSAvIHAubWF4TGlmZTtcbiAgICAgIGNvbnN0IGFscGhhID0gTWF0aC5tYXgoMCwgMSAtIHQpO1xuICAgICAgY29uc3Qgc3ggPSBwbGF5WCArIHAueCAqIHBsYXlTaXplO1xuICAgICAgY29uc3Qgc3kgPSBwbGF5WSArIHAueSAqIHBsYXlTaXplO1xuXG4gICAgICBjdHguc2F2ZSgpO1xuICAgICAgY3R4Lmdsb2JhbEFscGhhID0gYWxwaGE7XG4gICAgICBpZiAocC5raW5kID09PSAnZHVzdCcpIHtcbiAgICAgICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgICAgICBjdHguYXJjKHN4LCBzeSwgcC5zaXplICogKDAuNyArIHQgKiAwLjgpLCAwLCBNYXRoLlBJICogMik7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBwLmNvbG9yO1xuICAgICAgICBjdHguZmlsbCgpO1xuICAgICAgfSBlbHNlIGlmIChwLmtpbmQgPT09ICdwZXRhbCcpIHtcbiAgICAgICAgY3R4LnRyYW5zbGF0ZShzeCwgc3kpO1xuICAgICAgICBjdHgucm90YXRlKHQgKiA0LjUgKyBwLnggKiAxMik7XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4LmVsbGlwc2UoMCwgMCwgcC5zaXplICogMS4xLCBwLnNpemUgKiAwLjU1LCAwLCAwLCBNYXRoLlBJICogMik7XG4gICAgICAgIGN0eC5maWxsU3R5bGUgPSBwLmNvbG9yO1xuICAgICAgICBjdHguZmlsbCgpO1xuICAgICAgfSBlbHNlIGlmIChwLmtpbmQgPT09ICdyaW5nJykge1xuICAgICAgICBjb25zdCByYWRpdXMgPSBwLnNpemUgKiBwbGF5U2l6ZSAqICgwLjQ1ICsgdCAqIDAuODUpO1xuICAgICAgICBjdHguYmVnaW5QYXRoKCk7XG4gICAgICAgIGN0eC5hcmMoc3gsIHN5LCByYWRpdXMsIDAsIE1hdGguUEkgKiAyKTtcbiAgICAgICAgY3R4LnN0cm9rZVN0eWxlID0gcC5jb2xvcjtcbiAgICAgICAgY3R4LmxpbmVXaWR0aCA9IE1hdGgubWF4KDEuNCwgMy40ICogKDEgLSB0KSk7XG4gICAgICAgIGN0eC5zdHJva2UoKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGN0eC5zdHJva2VTdHlsZSA9IHAuY29sb3I7XG4gICAgICAgIGN0eC5saW5lV2lkdGggPSBNYXRoLm1heCgxLjIsIHAuc2l6ZSAqICgxIC0gdCAqIDAuNSkpO1xuICAgICAgICBjdHgubGluZUNhcCA9ICdyb3VuZCc7XG4gICAgICAgIGN0eC5iZWdpblBhdGgoKTtcbiAgICAgICAgY3R4Lm1vdmVUbyhzeCwgc3kpO1xuICAgICAgICBjdHgubGluZVRvKHN4IC0gcC52eCAqIHBsYXlTaXplICogMC4wMzIsIHN5IC0gcC52eSAqIHBsYXlTaXplICogMC4wMzIpO1xuICAgICAgICBjdHguc3Ryb2tlKCk7XG4gICAgICB9XG4gICAgICBjdHgucmVzdG9yZSgpO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgcm91bmRSZWN0UGF0aChcbiAgICBjdHg6IENhbnZhc1JlbmRlcmluZ0NvbnRleHQyRCxcbiAgICB4OiBudW1iZXIsXG4gICAgeTogbnVtYmVyLFxuICAgIHc6IG51bWJlcixcbiAgICBoOiBudW1iZXIsXG4gICAgcjogbnVtYmVyXG4gICk6IHZvaWQge1xuICAgIGNvbnN0IHJhZCA9IE1hdGgubWluKHIsIHcgLyAyLCBoIC8gMik7XG4gICAgY3R4LmJlZ2luUGF0aCgpO1xuICAgIGN0eC5tb3ZlVG8oeCArIHJhZCwgeSk7XG4gICAgY3R4LmxpbmVUbyh4ICsgdyAtIHJhZCwgeSk7XG4gICAgY3R4LnF1YWRyYXRpY0N1cnZlVG8oeCArIHcsIHksIHggKyB3LCB5ICsgcmFkKTtcbiAgICBjdHgubGluZVRvKHggKyB3LCB5ICsgaCAtIHJhZCk7XG4gICAgY3R4LnF1YWRyYXRpY0N1cnZlVG8oeCArIHcsIHkgKyBoLCB4ICsgdyAtIHJhZCwgeSArIGgpO1xuICAgIGN0eC5saW5lVG8oeCArIHJhZCwgeSArIGgpO1xuICAgIGN0eC5xdWFkcmF0aWNDdXJ2ZVRvKHgsIHkgKyBoLCB4LCB5ICsgaCAtIHJhZCk7XG4gICAgY3R4LmxpbmVUbyh4LCB5ICsgcmFkKTtcbiAgICBjdHgucXVhZHJhdGljQ3VydmVUbyh4LCB5LCB4ICsgcmFkLCB5KTtcbiAgICBjdHguY2xvc2VQYXRoKCk7XG4gIH1cbn1cbiIsICJpbXBvcnQge1xuICBERUZBVUxUX1BIWVNJQ1NfQ09ORklHLFxuICBjcmVhdGVQaWVjZSxcbiAgZmluZE9wZW5SZXR1cm5TcG90LFxufSBmcm9tICcuL3BoeXNpY3MnO1xuaW1wb3J0IHsgR2FtZU1vZGUsIFBoeXNpY3NDb25maWcsIFBpZWNlLCBQaWVjZUtpbmQsIFBsYXllcklkLCBSdWxlc1N0YXRlIH0gZnJvbSAnLi90eXBlcyc7XG5cbmV4cG9ydCBjb25zdCBGUkVFU1RZTEVfUE9JTlRTID0ge1xuICB3aGl0ZTogMjAsXG4gIGJsYWNrOiAxMCxcbiAgcXVlZW46IDUwLFxuICBmb3VsUGVuYWx0eTogMTAsXG4gIHRhcmdldFNjb3JlOiAxMjAsXG59IGFzIGNvbnN0O1xuXG5leHBvcnQgZnVuY3Rpb24gY3JlYXRlSW5pdGlhbFJ1bGVzU3RhdGUobW9kZTogR2FtZU1vZGUpOiBSdWxlc1N0YXRlIHtcbiAgcmV0dXJuIHtcbiAgICBtb2RlLFxuICAgIGFjdGl2ZVBsYXllcjogMSxcbiAgICBwMVNjb3JlOiAwLFxuICAgIHAyU2NvcmU6IDAsXG4gICAgcDFDb2luc0xlZnQ6IDksXG4gICAgcDJDb2luc0xlZnQ6IDksXG4gICAgcXVlZW5TdGF0ZTogJ29uLWJvYXJkJyxcbiAgICB0YXJnZXRTY29yZTogRlJFRVNUWUxFX1BPSU5UUy50YXJnZXRTY29yZSxcbiAgICB3aW5uZXI6IG51bGwsXG4gICAgd2luUmVhc29uOiAnJyxcbiAgICBzaG90Q291bnQ6IDAsXG4gICAgZm91bENvdW50OiB7IDE6IDAsIDI6IDAgfSxcbiAgICBsYXN0QmFubmVyOlxuICAgICAgbW9kZSA9PT0gJ2NsYXNzaWMnXG4gICAgICAgID8gJ1BsYXllciAxIChXaGl0ZSkgYnJlYWtzISdcbiAgICAgICAgOiBtb2RlID09PSAnZnJlZXN0eWxlJ1xuICAgICAgICAgID8gYEZpcnN0IHRvICR7RlJFRVNUWUxFX1BPSU5UUy50YXJnZXRTY29yZX0gcHRzIHdpbnMhYFxuICAgICAgICAgIDogJ1ByYWN0aWNlIE1vZGUgXHUyMDE0IFRlc3Qgc2hvdHMgZnJlZWx5JyxcbiAgICBsYXN0QmFubmVyVG9uZTogJ2luZm8nLFxuICB9O1xufVxuXG5leHBvcnQgZnVuY3Rpb24gY291bnRBY3RpdmVCeUtpbmQocGllY2VzOiBQaWVjZVtdLCBraW5kOiBQaWVjZUtpbmQpOiBudW1iZXIge1xuICBsZXQgYyA9IDA7XG4gIGZvciAoY29uc3QgcCBvZiBwaWVjZXMpIHtcbiAgICBpZiAocC5hY3RpdmUgJiYgcC5raW5kID09PSBraW5kKSBjKys7XG4gIH1cbiAgcmV0dXJuIGM7XG59XG5cbmZ1bmN0aW9uIHJldHVybkNvaW5Ub0JvYXJkKFxuICBwaWVjZXM6IFBpZWNlW10sXG4gIGtpbmQ6ICd3aGl0ZScgfCAnYmxhY2snIHwgJ3F1ZWVuJyxcbiAgY2ZnOiBQaHlzaWNzQ29uZmlnXG4pOiB2b2lkIHtcbiAgY29uc3Qgc3BvdCA9IGZpbmRPcGVuUmV0dXJuU3BvdChwaWVjZXMsIGNmZy5jb2luUmFkaXVzLCBjZmcpO1xuICAvLyBSZXVzZSBhbiBpbmFjdGl2ZSBwaWVjZSBvZiB0aGUgc2FtZSBraW5kIGlmIGF2YWlsYWJsZSwgb3RoZXJ3aXNlIGNyZWF0ZSBvbmVcbiAgY29uc3QgZXhpc3RpbmcgPSBwaWVjZXMuZmluZCgocCkgPT4gIXAuYWN0aXZlICYmIHAua2luZCA9PT0ga2luZCk7XG4gIGlmIChleGlzdGluZykge1xuICAgIGV4aXN0aW5nLnggPSBzcG90Lng7XG4gICAgZXhpc3RpbmcueSA9IHNwb3QueTtcbiAgICBleGlzdGluZy52eCA9IDA7XG4gICAgZXhpc3RpbmcudnkgPSAwO1xuICAgIGV4aXN0aW5nLmFuZ1ZlbCA9IDA7XG4gICAgZXhpc3RpbmcuYWN0aXZlID0gdHJ1ZTtcbiAgICBleGlzdGluZy5wb2NrZXRpbmcgPSBudWxsO1xuICB9IGVsc2Uge1xuICAgIHBpZWNlcy5wdXNoKGNyZWF0ZVBpZWNlKGAke2tpbmR9X3JldF8ke0RhdGUubm93KCl9YCwga2luZCwgc3BvdC54LCBzcG90LnksIGNmZykpO1xuICB9XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgU2hvdEV2YWx1YXRpb25SZXN1bHQge1xuICBrZWVwVHVybjogYm9vbGVhbjtcbiAgZm91bDogYm9vbGVhbjtcbiAgcXVlZW5Db3ZlcmVkOiBib29sZWFuO1xuICBxdWVlblJldHVybmVkOiBib29sZWFuO1xuICBiYW5uZXI6IHN0cmluZztcbiAgYmFubmVyVG9uZTogJ2luZm8nIHwgJ2dvbGQnIHwgJ2ZvdWwnIHwgJ3F1ZWVuJztcbn1cblxuLyoqXG4gKiBFdmFsdWF0ZXMgYSBjb21wbGV0ZWQgc2hvdCBhZnRlciBhbGwgYWN0aXZlIHBpZWNlcyBoYXZlIHNldHRsZWQuXG4gKiBNdXRhdGVzIGBzdGF0ZWAgYW5kIHJldHVybnMgcGllY2VzIHRvIHRoZSBib2FyZCB3aGVuIGZvdWxzIG9yIHVuY292ZXJlZCBRdWVlbnMgb2NjdXIuXG4gKi9cbmV4cG9ydCBmdW5jdGlvbiBldmFsdWF0ZVNob3QoXG4gIHN0YXRlOiBSdWxlc1N0YXRlLFxuICBwaWVjZXM6IFBpZWNlW10sXG4gIHBvY2tldGVkVGhpc1Nob3Q6IFBpZWNlS2luZFtdLFxuICBjZmc6IFBoeXNpY3NDb25maWcgPSBERUZBVUxUX1BIWVNJQ1NfQ09ORklHXG4pOiBTaG90RXZhbHVhdGlvblJlc3VsdCB7XG4gIHN0YXRlLnNob3RDb3VudCsrO1xuXG4gIGNvbnN0IHBsYXllciA9IHN0YXRlLmFjdGl2ZVBsYXllcjtcbiAgY29uc3Qgb3RoZXJQbGF5ZXI6IFBsYXllcklkID0gcGxheWVyID09PSAxID8gMiA6IDE7XG5cbiAgY29uc3Qgc3RyaWtlclBvY2tldGVkID0gcG9ja2V0ZWRUaGlzU2hvdC5pbmNsdWRlcygnc3RyaWtlcicpO1xuICBjb25zdCBxdWVlblBvY2tldGVkID0gcG9ja2V0ZWRUaGlzU2hvdC5pbmNsdWRlcygncXVlZW4nKTtcbiAgY29uc3Qgd2hpdGVzUG9ja2V0ZWQgPSBwb2NrZXRlZFRoaXNTaG90LmZpbHRlcigoaykgPT4gayA9PT0gJ3doaXRlJykubGVuZ3RoO1xuICBjb25zdCBibGFja3NQb2NrZXRlZCA9IHBvY2tldGVkVGhpc1Nob3QuZmlsdGVyKChrKSA9PiBrID09PSAnYmxhY2snKS5sZW5ndGg7XG5cbiAgLy8gLS0tIFBSQUNUSUNFIE1PREUgLS0tXG4gIGlmIChzdGF0ZS5tb2RlID09PSAncHJhY3RpY2UnKSB7XG4gICAgY29uc3QgY29pbnMgPSB3aGl0ZXNQb2NrZXRlZCArIGJsYWNrc1BvY2tldGVkO1xuICAgIGlmIChxdWVlblBvY2tldGVkKSB7XG4gICAgICBzdGF0ZS5xdWVlblN0YXRlID0gJ2NvdmVyZWQtcDEnO1xuICAgICAgc3RhdGUucDFTY29yZSArPSA1MDtcbiAgICB9XG4gICAgc3RhdGUucDFTY29yZSArPSB3aGl0ZXNQb2NrZXRlZCAqIDIwICsgYmxhY2tzUG9ja2V0ZWQgKiAxMDtcbiAgICBzdGF0ZS5wMUNvaW5zTGVmdCA9IGNvdW50QWN0aXZlQnlLaW5kKHBpZWNlcywgJ3doaXRlJyk7XG4gICAgc3RhdGUucDJDb2luc0xlZnQgPSBjb3VudEFjdGl2ZUJ5S2luZChwaWVjZXMsICdibGFjaycpO1xuXG4gICAgbGV0IGJhbm5lciA9ICdOaWNlIHNob3QhIExpbmUgdXAgeW91ciBuZXh0IGZsaWNrLic7XG4gICAgbGV0IGJhbm5lclRvbmU6ICdpbmZvJyB8ICdnb2xkJyB8ICdmb3VsJyB8ICdxdWVlbicgPSAnaW5mbyc7XG4gICAgaWYgKHN0cmlrZXJQb2NrZXRlZCkge1xuICAgICAgYmFubmVyID0gJ1N0cmlrZXIgcG9ja2V0ZWQhIFJlc2V0dGluZyBzdHJpa2VyLic7XG4gICAgICBiYW5uZXJUb25lID0gJ2ZvdWwnO1xuICAgIH0gZWxzZSBpZiAocXVlZW5Qb2NrZXRlZCkge1xuICAgICAgYmFubmVyID0gJ1F1ZWVuIHBvY2tldGVkISc7XG4gICAgICBiYW5uZXJUb25lID0gJ3F1ZWVuJztcbiAgICB9IGVsc2UgaWYgKGNvaW5zID4gMCkge1xuICAgICAgYmFubmVyID0gY29pbnMgPiAxID8gYERvdWJsZSBwb2NrZXQhICske2NvaW5zfSBjb2luc2AgOiAnQ2xlYW4gcG9ja2V0ISc7XG4gICAgICBiYW5uZXJUb25lID0gJ2dvbGQnO1xuICAgIH1cbiAgICBzdGF0ZS5sYXN0QmFubmVyID0gYmFubmVyO1xuICAgIHN0YXRlLmxhc3RCYW5uZXJUb25lID0gYmFubmVyVG9uZTtcbiAgICByZXR1cm4ge1xuICAgICAga2VlcFR1cm46IHRydWUsXG4gICAgICBmb3VsOiBzdHJpa2VyUG9ja2V0ZWQsXG4gICAgICBxdWVlbkNvdmVyZWQ6IHF1ZWVuUG9ja2V0ZWQsXG4gICAgICBxdWVlblJldHVybmVkOiBmYWxzZSxcbiAgICAgIGJhbm5lcixcbiAgICAgIGJhbm5lclRvbmUsXG4gICAgfTtcbiAgfVxuXG4gIC8vIC0tLSBDTEFTU0lDIEJMQUNLICYgV0hJVEUgTU9ERSAtLS1cbiAgaWYgKHN0YXRlLm1vZGUgPT09ICdjbGFzc2ljJykge1xuICAgIGNvbnN0IG93bktpbmQ6ICd3aGl0ZScgfCAnYmxhY2snID0gcGxheWVyID09PSAxID8gJ3doaXRlJyA6ICdibGFjayc7XG4gICAgY29uc3Qgb3duUG9ja2V0ZWQgPSBwbGF5ZXIgPT09IDEgPyB3aGl0ZXNQb2NrZXRlZCA6IGJsYWNrc1BvY2tldGVkO1xuICAgIGNvbnN0IG9wcFBvY2tldGVkID0gcGxheWVyID09PSAxID8gYmxhY2tzUG9ja2V0ZWQgOiB3aGl0ZXNQb2NrZXRlZDtcblxuICAgIGNvbnN0IHdhc1BlbmRpbmdPd25RdWVlbiA9XG4gICAgICAocGxheWVyID09PSAxICYmIHN0YXRlLnF1ZWVuU3RhdGUgPT09ICdwZW5kaW5nLXAxJykgfHxcbiAgICAgIChwbGF5ZXIgPT09IDIgJiYgc3RhdGUucXVlZW5TdGF0ZSA9PT0gJ3BlbmRpbmctcDInKTtcblxuICAgIGxldCBrZWVwVHVybiA9IGZhbHNlO1xuICAgIGxldCBxdWVlbkNvdmVyZWQgPSBmYWxzZTtcbiAgICBsZXQgcXVlZW5SZXR1cm5lZCA9IGZhbHNlO1xuICAgIGxldCBiYW5uZXIgPSAnJztcbiAgICBsZXQgYmFubmVyVG9uZTogJ2luZm8nIHwgJ2dvbGQnIHwgJ2ZvdWwnIHwgJ3F1ZWVuJyA9ICdpbmZvJztcblxuICAgIGlmIChzdHJpa2VyUG9ja2V0ZWQpIHtcbiAgICAgIHN0YXRlLmZvdWxDb3VudFtwbGF5ZXJdKys7XG5cbiAgICAgIC8vIElmIHF1ZWVuIHdhcyBwb2NrZXRlZCB0aGlzIHNob3Qgb3IgcGVuZGluZyBjb3ZlciwgcmV0dXJuIFF1ZWVuIHRvIGNlbnRlclxuICAgICAgaWYgKHF1ZWVuUG9ja2V0ZWQgfHwgd2FzUGVuZGluZ093blF1ZWVuKSB7XG4gICAgICAgIHJldHVybkNvaW5Ub0JvYXJkKHBpZWNlcywgJ3F1ZWVuJywgY2ZnKTtcbiAgICAgICAgc3RhdGUucXVlZW5TdGF0ZSA9ICdvbi1ib2FyZCc7XG4gICAgICAgIHF1ZWVuUmV0dXJuZWQgPSB0cnVlO1xuICAgICAgfVxuXG4gICAgICAvLyBQZW5hbHR5OiByZXR1cm4gMSBvZiB0aGUgZm91bGluZyBwbGF5ZXIncyBhbHJlYWR5LXBvY2tldGVkIGNvaW5zIChpZiBhbnkpXG4gICAgICBjb25zdCBjdXJyZW50bHlBY3RpdmVPd24gPSBjb3VudEFjdGl2ZUJ5S2luZChwaWVjZXMsIG93bktpbmQpO1xuICAgICAgaWYgKGN1cnJlbnRseUFjdGl2ZU93biA8IDkpIHtcbiAgICAgICAgcmV0dXJuQ29pblRvQm9hcmQocGllY2VzLCBvd25LaW5kLCBjZmcpO1xuICAgICAgfVxuXG4gICAgICBrZWVwVHVybiA9IGZhbHNlO1xuICAgICAgYmFubmVyID0gcXVlZW5SZXR1cm5lZFxuICAgICAgICA/IGBQbGF5ZXIgJHtwbGF5ZXJ9IEZvdWwhIFF1ZWVuICYgcGVuYWx0eSBjb2luIHJldHVybmVkLmBcbiAgICAgICAgOiBgUGxheWVyICR7cGxheWVyfSBTdHJpa2VyIEZvdWwhIFBlbmFsdHkgY29pbiByZXR1cm5lZC5gO1xuICAgICAgYmFubmVyVG9uZSA9ICdmb3VsJztcbiAgICB9IGVsc2Uge1xuICAgICAgLy8gTm8gc3RyaWtlciBmb3VsXG4gICAgICBpZiAod2FzUGVuZGluZ093blF1ZWVuKSB7XG4gICAgICAgIGlmIChvd25Qb2NrZXRlZCA+IDApIHtcbiAgICAgICAgICBzdGF0ZS5xdWVlblN0YXRlID0gcGxheWVyID09PSAxID8gJ2NvdmVyZWQtcDEnIDogJ2NvdmVyZWQtcDInO1xuICAgICAgICAgIHF1ZWVuQ292ZXJlZCA9IHRydWU7XG4gICAgICAgICAga2VlcFR1cm4gPSB0cnVlO1xuICAgICAgICAgIGJhbm5lciA9IGBQbGF5ZXIgJHtwbGF5ZXJ9IGNvdmVyZWQgdGhlIFF1ZWVuIWA7XG4gICAgICAgICAgYmFubmVyVG9uZSA9ICdxdWVlbic7XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgLy8gRmFpbGVkIHRvIGNvdmVyIFF1ZWVuIC0+IHJldHVybiBRdWVlbiB0byBjZW50ZXJcbiAgICAgICAgICByZXR1cm5Db2luVG9Cb2FyZChwaWVjZXMsICdxdWVlbicsIGNmZyk7XG4gICAgICAgICAgc3RhdGUucXVlZW5TdGF0ZSA9ICdvbi1ib2FyZCc7XG4gICAgICAgICAgcXVlZW5SZXR1cm5lZCA9IHRydWU7XG4gICAgICAgICAga2VlcFR1cm4gPSBmYWxzZTtcbiAgICAgICAgICBiYW5uZXIgPSBgUXVlZW4gbm90IGNvdmVyZWQgXHUyMDE0IHJldHVybmVkIHRvIGNlbnRlciFgO1xuICAgICAgICAgIGJhbm5lclRvbmUgPSAnZm91bCc7XG4gICAgICAgIH1cbiAgICAgIH0gZWxzZSBpZiAocXVlZW5Qb2NrZXRlZCkge1xuICAgICAgICBpZiAob3duUG9ja2V0ZWQgPiAwKSB7XG4gICAgICAgICAgLy8gUG9ja2V0ZWQgUXVlZW4gQU5EIG93biBjb2luIG9uIHRoZSBzYW1lIHNob3QgLT4gaW1tZWRpYXRlIGNvdmVyIVxuICAgICAgICAgIHN0YXRlLnF1ZWVuU3RhdGUgPSBwbGF5ZXIgPT09IDEgPyAnY292ZXJlZC1wMScgOiAnY292ZXJlZC1wMic7XG4gICAgICAgICAgcXVlZW5Db3ZlcmVkID0gdHJ1ZTtcbiAgICAgICAgICBrZWVwVHVybiA9IHRydWU7XG4gICAgICAgICAgYmFubmVyID0gYFF1ZWVuIHBvY2tldGVkICYgY292ZXJlZCEgQm9udXMgdHVybiFgO1xuICAgICAgICAgIGJhbm5lclRvbmUgPSAncXVlZW4nO1xuICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgIC8vIFBlbmRpbmcgY292ZXIgb24gbmV4dCBzaG90XG4gICAgICAgICAgc3RhdGUucXVlZW5TdGF0ZSA9IHBsYXllciA9PT0gMSA/ICdwZW5kaW5nLXAxJyA6ICdwZW5kaW5nLXAyJztcbiAgICAgICAgICBrZWVwVHVybiA9IHRydWU7XG4gICAgICAgICAgYmFubmVyID0gYFF1ZWVuIHBvY2tldGVkISBQb2NrZXQgeW91ciBjb2luIG5leHQgdG8gY292ZXIuYDtcbiAgICAgICAgICBiYW5uZXJUb25lID0gJ3F1ZWVuJztcbiAgICAgICAgfVxuICAgICAgfSBlbHNlIGlmIChvd25Qb2NrZXRlZCA+IDApIHtcbiAgICAgICAga2VlcFR1cm4gPSB0cnVlO1xuICAgICAgICBiYW5uZXIgPVxuICAgICAgICAgIG93blBvY2tldGVkID4gMVxuICAgICAgICAgICAgPyBgUGxheWVyICR7cGxheWVyfSBwb2NrZXRlZCAke293blBvY2tldGVkfSBjb2lucyEgQm9udXMgdHVybiFgXG4gICAgICAgICAgICA6IGBQbGF5ZXIgJHtwbGF5ZXJ9IHNjb3JlcyEgU2hvb3QgYWdhaW4uYDtcbiAgICAgICAgYmFubmVyVG9uZSA9ICdnb2xkJztcbiAgICAgIH0gZWxzZSBpZiAob3BwUG9ja2V0ZWQgPiAwKSB7XG4gICAgICAgIGtlZXBUdXJuID0gZmFsc2U7XG4gICAgICAgIGJhbm5lciA9IGBQb2NrZXRlZCBvcHBvbmVudCdzIGNvaW4gXHUyMDE0IFBsYXllciAke290aGVyUGxheWVyfSdzIHR1cm4uYDtcbiAgICAgICAgYmFubmVyVG9uZSA9ICdpbmZvJztcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGtlZXBUdXJuID0gZmFsc2U7XG4gICAgICAgIGJhbm5lciA9IGBQbGF5ZXIgJHtvdGhlclBsYXllcn0ncyB0dXJuLmA7XG4gICAgICAgIGJhbm5lclRvbmUgPSAnaW5mbyc7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gVXBkYXRlIGNvdW50c1xuICAgIHN0YXRlLnAxQ29pbnNMZWZ0ID0gY291bnRBY3RpdmVCeUtpbmQocGllY2VzLCAnd2hpdGUnKTtcbiAgICBzdGF0ZS5wMkNvaW5zTGVmdCA9IGNvdW50QWN0aXZlQnlLaW5kKHBpZWNlcywgJ2JsYWNrJyk7XG5cbiAgICAvLyBDbGFzc2ljIHJ1bGU6IGNhbm5vdCBmaW5pc2ggYWxsIDkgb3duIGNvaW5zIHdoaWxlIFF1ZWVuIGlzIHN0aWxsIG9uIHRoZSBib2FyZFxuICAgIGlmIChzdGF0ZS5xdWVlblN0YXRlID09PSAnb24tYm9hcmQnKSB7XG4gICAgICBpZiAoc3RhdGUucDFDb2luc0xlZnQgPT09IDAgJiYgcGxheWVyID09PSAxKSB7XG4gICAgICAgIHJldHVybkNvaW5Ub0JvYXJkKHBpZWNlcywgJ3doaXRlJywgY2ZnKTtcbiAgICAgICAgc3RhdGUucDFDb2luc0xlZnQgPSBjb3VudEFjdGl2ZUJ5S2luZChwaWVjZXMsICd3aGl0ZScpO1xuICAgICAgICBrZWVwVHVybiA9IGZhbHNlO1xuICAgICAgICBiYW5uZXIgPSAnTXVzdCBwb2NrZXQgUXVlZW4gYmVmb3JlIHlvdXIgZmluYWwgY29pbiEgMSBjb2luIHJldHVybmVkLic7XG4gICAgICAgIGJhbm5lclRvbmUgPSAnZm91bCc7XG4gICAgICB9IGVsc2UgaWYgKHN0YXRlLnAyQ29pbnNMZWZ0ID09PSAwICYmIHBsYXllciA9PT0gMikge1xuICAgICAgICByZXR1cm5Db2luVG9Cb2FyZChwaWVjZXMsICdibGFjaycsIGNmZyk7XG4gICAgICAgIHN0YXRlLnAyQ29pbnNMZWZ0ID0gY291bnRBY3RpdmVCeUtpbmQocGllY2VzLCAnYmxhY2snKTtcbiAgICAgICAga2VlcFR1cm4gPSBmYWxzZTtcbiAgICAgICAgYmFubmVyID0gJ011c3QgcG9ja2V0IFF1ZWVuIGJlZm9yZSB5b3VyIGZpbmFsIGNvaW4hIDEgY29pbiByZXR1cm5lZC4nO1xuICAgICAgICBiYW5uZXJUb25lID0gJ2ZvdWwnO1xuICAgICAgfVxuICAgIH1cblxuICAgIC8vIENvbXB1dGUgQ2xhc3NpYyBkaXNwbGF5IHNjb3JlcyAoY29pbnMgcG9ja2V0ZWQgKyAzIGJvbnVzIGZvciBjb3ZlcmVkIFF1ZWVuKVxuICAgIHN0YXRlLnAxU2NvcmUgPSA5IC0gc3RhdGUucDFDb2luc0xlZnQgKyAoc3RhdGUucXVlZW5TdGF0ZSA9PT0gJ2NvdmVyZWQtcDEnID8gMyA6IDApO1xuICAgIHN0YXRlLnAyU2NvcmUgPSA5IC0gc3RhdGUucDJDb2luc0xlZnQgKyAoc3RhdGUucXVlZW5TdGF0ZSA9PT0gJ2NvdmVyZWQtcDInID8gMyA6IDApO1xuXG4gICAgLy8gQ2hlY2sgdmljdG9yeSAoaWYgYSBwbGF5ZXIgaGFzIDAgY29pbnMgbGVmdCBhbmQgUXVlZW4gaXMgbm90IG9uLWJvYXJkIG9yIHBlbmRpbmcpXG4gICAgY29uc3QgcXVlZW5SZXNvbHZlZCA9XG4gICAgICBzdGF0ZS5xdWVlblN0YXRlID09PSAnY292ZXJlZC1wMScgfHwgc3RhdGUucXVlZW5TdGF0ZSA9PT0gJ2NvdmVyZWQtcDInO1xuICAgIGlmIChxdWVlblJlc29sdmVkKSB7XG4gICAgICBpZiAoc3RhdGUucDFDb2luc0xlZnQgPT09IDApIHtcbiAgICAgICAgc3RhdGUud2lubmVyID0gMTtcbiAgICAgICAgc3RhdGUud2luUmVhc29uID0gJ0NsZWFyZWQgYWxsIFdoaXRlIGNvaW5zISc7XG4gICAgICB9IGVsc2UgaWYgKHN0YXRlLnAyQ29pbnNMZWZ0ID09PSAwKSB7XG4gICAgICAgIHN0YXRlLndpbm5lciA9IDI7XG4gICAgICAgIHN0YXRlLndpblJlYXNvbiA9ICdDbGVhcmVkIGFsbCBCbGFjayBjb2lucyEnO1xuICAgICAgfVxuICAgIH0gZWxzZSBpZiAoc3RhdGUucDFDb2luc0xlZnQgPT09IDAgJiYgc3RhdGUucXVlZW5TdGF0ZSA9PT0gJ3BlbmRpbmctcDEnKSB7XG4gICAgICAvLyBFZGdlIGNhc2U6IHBvY2tldGVkIFF1ZWVuIHdoZW4gMCBvd24gY29pbnMgbGVmdCAtPiByZXR1cm4gMSBvd24gY29pbiBzbyBjb3ZlciBpcyBwb3NzaWJsZVxuICAgICAgcmV0dXJuQ29pblRvQm9hcmQocGllY2VzLCAnd2hpdGUnLCBjZmcpO1xuICAgICAgc3RhdGUucDFDb2luc0xlZnQgPSBjb3VudEFjdGl2ZUJ5S2luZChwaWVjZXMsICd3aGl0ZScpO1xuICAgIH0gZWxzZSBpZiAoc3RhdGUucDJDb2luc0xlZnQgPT09IDAgJiYgc3RhdGUucXVlZW5TdGF0ZSA9PT0gJ3BlbmRpbmctcDInKSB7XG4gICAgICByZXR1cm5Db2luVG9Cb2FyZChwaWVjZXMsICdibGFjaycsIGNmZyk7XG4gICAgICBzdGF0ZS5wMkNvaW5zTGVmdCA9IGNvdW50QWN0aXZlQnlLaW5kKHBpZWNlcywgJ2JsYWNrJyk7XG4gICAgfVxuXG4gICAgaWYgKCFzdGF0ZS53aW5uZXIgJiYgIWtlZXBUdXJuKSB7XG4gICAgICBzdGF0ZS5hY3RpdmVQbGF5ZXIgPSBvdGhlclBsYXllcjtcbiAgICB9XG5cbiAgICBzdGF0ZS5sYXN0QmFubmVyID0gYmFubmVyO1xuICAgIHN0YXRlLmxhc3RCYW5uZXJUb25lID0gYmFubmVyVG9uZTtcbiAgICByZXR1cm4ge1xuICAgICAga2VlcFR1cm4sXG4gICAgICBmb3VsOiBzdHJpa2VyUG9ja2V0ZWQsXG4gICAgICBxdWVlbkNvdmVyZWQsXG4gICAgICBxdWVlblJldHVybmVkLFxuICAgICAgYmFubmVyLFxuICAgICAgYmFubmVyVG9uZSxcbiAgICB9O1xuICB9XG5cbiAgLy8gLS0tIEZSRUVTVFlMRSBNT0RFIC0tLVxuICBjb25zdCB0b3RhbENvaW5zUG9ja2V0ZWQgPSB3aGl0ZXNQb2NrZXRlZCArIGJsYWNrc1BvY2tldGVkO1xuICBjb25zdCBzaG90Q29pblBvaW50cyA9XG4gICAgd2hpdGVzUG9ja2V0ZWQgKiBGUkVFU1RZTEVfUE9JTlRTLndoaXRlICsgYmxhY2tzUG9ja2V0ZWQgKiBGUkVFU1RZTEVfUE9JTlRTLmJsYWNrO1xuXG4gIGNvbnN0IHdhc1BlbmRpbmdPd25RdWVlbiA9XG4gICAgKHBsYXllciA9PT0gMSAmJiBzdGF0ZS5xdWVlblN0YXRlID09PSAncGVuZGluZy1wMScpIHx8XG4gICAgKHBsYXllciA9PT0gMiAmJiBzdGF0ZS5xdWVlblN0YXRlID09PSAncGVuZGluZy1wMicpO1xuXG4gIGxldCBrZWVwVHVybiA9IGZhbHNlO1xuICBsZXQgcXVlZW5Db3ZlcmVkID0gZmFsc2U7XG4gIGxldCBxdWVlblJldHVybmVkID0gZmFsc2U7XG4gIGxldCBiYW5uZXIgPSAnJztcbiAgbGV0IGJhbm5lclRvbmU6ICdpbmZvJyB8ICdnb2xkJyB8ICdmb3VsJyB8ICdxdWVlbicgPSAnaW5mbyc7XG5cbiAgY29uc3QgYWRkU2NvcmUgPSAocDogUGxheWVySWQsIGRlbHRhOiBudW1iZXIpID0+IHtcbiAgICBpZiAocCA9PT0gMSkgc3RhdGUucDFTY29yZSA9IE1hdGgubWF4KDAsIHN0YXRlLnAxU2NvcmUgKyBkZWx0YSk7XG4gICAgZWxzZSBzdGF0ZS5wMlNjb3JlID0gTWF0aC5tYXgoMCwgc3RhdGUucDJTY29yZSArIGRlbHRhKTtcbiAgfTtcblxuICBpZiAoc3RyaWtlclBvY2tldGVkKSB7XG4gICAgc3RhdGUuZm91bENvdW50W3BsYXllcl0rKztcbiAgICBhZGRTY29yZShwbGF5ZXIsIC1GUkVFU1RZTEVfUE9JTlRTLmZvdWxQZW5hbHR5KTtcbiAgICBpZiAocXVlZW5Qb2NrZXRlZCB8fCB3YXNQZW5kaW5nT3duUXVlZW4pIHtcbiAgICAgIHJldHVybkNvaW5Ub0JvYXJkKHBpZWNlcywgJ3F1ZWVuJywgY2ZnKTtcbiAgICAgIHN0YXRlLnF1ZWVuU3RhdGUgPSAnb24tYm9hcmQnO1xuICAgICAgcXVlZW5SZXR1cm5lZCA9IHRydWU7XG4gICAgfVxuICAgIGtlZXBUdXJuID0gZmFsc2U7XG4gICAgYmFubmVyID0gYFBsYXllciAke3BsYXllcn0gRm91bCEgLSR7RlJFRVNUWUxFX1BPSU5UUy5mb3VsUGVuYWx0eX0gcHRzLmA7XG4gICAgYmFubmVyVG9uZSA9ICdmb3VsJztcbiAgfSBlbHNlIHtcbiAgICBhZGRTY29yZShwbGF5ZXIsIHNob3RDb2luUG9pbnRzKTtcblxuICAgIGlmICh3YXNQZW5kaW5nT3duUXVlZW4pIHtcbiAgICAgIGlmICh0b3RhbENvaW5zUG9ja2V0ZWQgPiAwKSB7XG4gICAgICAgIHN0YXRlLnF1ZWVuU3RhdGUgPSBwbGF5ZXIgPT09IDEgPyAnY292ZXJlZC1wMScgOiAnY292ZXJlZC1wMic7XG4gICAgICAgIGFkZFNjb3JlKHBsYXllciwgRlJFRVNUWUxFX1BPSU5UUy5xdWVlbik7XG4gICAgICAgIHF1ZWVuQ292ZXJlZCA9IHRydWU7XG4gICAgICAgIGtlZXBUdXJuID0gdHJ1ZTtcbiAgICAgICAgYmFubmVyID0gYFF1ZWVuIGNvdmVyZWQhICske0ZSRUVTVFlMRV9QT0lOVFMucXVlZW4gKyBzaG90Q29pblBvaW50c30gcHRzIWA7XG4gICAgICAgIGJhbm5lclRvbmUgPSAncXVlZW4nO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgcmV0dXJuQ29pblRvQm9hcmQocGllY2VzLCAncXVlZW4nLCBjZmcpO1xuICAgICAgICBzdGF0ZS5xdWVlblN0YXRlID0gJ29uLWJvYXJkJztcbiAgICAgICAgcXVlZW5SZXR1cm5lZCA9IHRydWU7XG4gICAgICAgIGtlZXBUdXJuID0gZmFsc2U7XG4gICAgICAgIGJhbm5lciA9IGBRdWVlbiBub3QgY292ZXJlZCBcdTIwMTQgcmV0dXJuZWQgdG8gY2VudGVyIWA7XG4gICAgICAgIGJhbm5lclRvbmUgPSAnZm91bCc7XG4gICAgICB9XG4gICAgfSBlbHNlIGlmIChxdWVlblBvY2tldGVkKSB7XG4gICAgICBpZiAodG90YWxDb2luc1BvY2tldGVkID4gMCkge1xuICAgICAgICBzdGF0ZS5xdWVlblN0YXRlID0gcGxheWVyID09PSAxID8gJ2NvdmVyZWQtcDEnIDogJ2NvdmVyZWQtcDInO1xuICAgICAgICBhZGRTY29yZShwbGF5ZXIsIEZSRUVTVFlMRV9QT0lOVFMucXVlZW4pO1xuICAgICAgICBxdWVlbkNvdmVyZWQgPSB0cnVlO1xuICAgICAgICBrZWVwVHVybiA9IHRydWU7XG4gICAgICAgIGJhbm5lciA9IGBRdWVlbiBjb3ZlcmVkISArJHtGUkVFU1RZTEVfUE9JTlRTLnF1ZWVuICsgc2hvdENvaW5Qb2ludHN9IHB0cyFgO1xuICAgICAgICBiYW5uZXJUb25lID0gJ3F1ZWVuJztcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIHN0YXRlLnF1ZWVuU3RhdGUgPSBwbGF5ZXIgPT09IDEgPyAncGVuZGluZy1wMScgOiAncGVuZGluZy1wMic7XG4gICAgICAgIGtlZXBUdXJuID0gdHJ1ZTtcbiAgICAgICAgYmFubmVyID0gYFF1ZWVuIHBvY2tldGVkISBTaW5rIGFueSBjb2luIG5leHQgZm9yICske0ZSRUVTVFlMRV9QT0lOVFMucXVlZW59IHB0cy5gO1xuICAgICAgICBiYW5uZXJUb25lID0gJ3F1ZWVuJztcbiAgICAgIH1cbiAgICB9IGVsc2UgaWYgKHRvdGFsQ29pbnNQb2NrZXRlZCA+IDApIHtcbiAgICAgIGtlZXBUdXJuID0gdHJ1ZTtcbiAgICAgIGJhbm5lciA9IGBQbGF5ZXIgJHtwbGF5ZXJ9ICske3Nob3RDb2luUG9pbnRzfSBwdHMhIFNob290IGFnYWluLmA7XG4gICAgICBiYW5uZXJUb25lID0gJ2dvbGQnO1xuICAgIH0gZWxzZSB7XG4gICAgICBrZWVwVHVybiA9IGZhbHNlO1xuICAgICAgYmFubmVyID0gYFBsYXllciAke290aGVyUGxheWVyfSdzIHR1cm4uYDtcbiAgICAgIGJhbm5lclRvbmUgPSAnaW5mbyc7XG4gICAgfVxuICB9XG5cbiAgc3RhdGUucDFDb2luc0xlZnQgPSBjb3VudEFjdGl2ZUJ5S2luZChwaWVjZXMsICd3aGl0ZScpO1xuICBzdGF0ZS5wMkNvaW5zTGVmdCA9IGNvdW50QWN0aXZlQnlLaW5kKHBpZWNlcywgJ2JsYWNrJyk7XG4gIGNvbnN0IGFueUNvaW5zTGVmdCA9XG4gICAgc3RhdGUucDFDb2luc0xlZnQgKyBzdGF0ZS5wMkNvaW5zTGVmdCArIChzdGF0ZS5xdWVlblN0YXRlID09PSAnb24tYm9hcmQnID8gMSA6IDApID4gMDtcblxuICBpZiAoc3RhdGUucDFTY29yZSA+PSBzdGF0ZS50YXJnZXRTY29yZSkge1xuICAgIHN0YXRlLndpbm5lciA9IDE7XG4gICAgc3RhdGUud2luUmVhc29uID0gYFJlYWNoZWQgJHtzdGF0ZS5wMVNjb3JlfSBwb2ludHMhYDtcbiAgfSBlbHNlIGlmIChzdGF0ZS5wMlNjb3JlID49IHN0YXRlLnRhcmdldFNjb3JlKSB7XG4gICAgc3RhdGUud2lubmVyID0gMjtcbiAgICBzdGF0ZS53aW5SZWFzb24gPSBgUmVhY2hlZCAke3N0YXRlLnAyU2NvcmV9IHBvaW50cyFgO1xuICB9IGVsc2UgaWYgKCFhbnlDb2luc0xlZnQgJiYgIXN0YXRlLnF1ZWVuU3RhdGUuc3RhcnRzV2l0aCgncGVuZGluZycpKSB7XG4gICAgaWYgKHN0YXRlLnAxU2NvcmUgPiBzdGF0ZS5wMlNjb3JlKSB7XG4gICAgICBzdGF0ZS53aW5uZXIgPSAxO1xuICAgICAgc3RhdGUud2luUmVhc29uID0gYFdvbiBvbiBwb2ludHMgKCR7c3RhdGUucDFTY29yZX0gLSAke3N0YXRlLnAyU2NvcmV9KSFgO1xuICAgIH0gZWxzZSBpZiAoc3RhdGUucDJTY29yZSA+IHN0YXRlLnAxU2NvcmUpIHtcbiAgICAgIHN0YXRlLndpbm5lciA9IDI7XG4gICAgICBzdGF0ZS53aW5SZWFzb24gPSBgV29uIG9uIHBvaW50cyAoJHtzdGF0ZS5wMlNjb3JlfSAtICR7c3RhdGUucDFTY29yZX0pIWA7XG4gICAgfSBlbHNlIHtcbiAgICAgIHN0YXRlLndpbm5lciA9IHBsYXllcjtcbiAgICAgIHN0YXRlLndpblJlYXNvbiA9IGBUaWUtYnJlYWtlciB3aW4gKCR7c3RhdGUucDFTY29yZX0gcHRzKSFgO1xuICAgIH1cbiAgfVxuXG4gIGlmICghc3RhdGUud2lubmVyICYmICFrZWVwVHVybikge1xuICAgIHN0YXRlLmFjdGl2ZVBsYXllciA9IG90aGVyUGxheWVyO1xuICB9XG5cbiAgc3RhdGUubGFzdEJhbm5lciA9IGJhbm5lcjtcbiAgc3RhdGUubGFzdEJhbm5lclRvbmUgPSBiYW5uZXJUb25lO1xuICByZXR1cm4ge1xuICAgIGtlZXBUdXJuLFxuICAgIGZvdWw6IHN0cmlrZXJQb2NrZXRlZCxcbiAgICBxdWVlbkNvdmVyZWQsXG4gICAgcXVlZW5SZXR1cm5lZCxcbiAgICBiYW5uZXIsXG4gICAgYmFubmVyVG9uZSxcbiAgfTtcbn1cbiIsICJleHBvcnQgaW50ZXJmYWNlIFZvaWNlU2lnbmFsUGF5bG9hZCB7XG4gIGtpbmQ6ICdvZmZlcicgfCAnYW5zd2VyJyB8ICdpY2UnIHwgJ3N0YXRlJztcbiAgc2RwPzogUlRDU2Vzc2lvbkRlc2NyaXB0aW9uSW5pdDtcbiAgY2FuZGlkYXRlPzogUlRDSWNlQ2FuZGlkYXRlSW5pdDtcbiAgbWljT24/OiBib29sZWFuO1xuICBzcGVha2luZz86IGJvb2xlYW47XG59XG5cbmV4cG9ydCBpbnRlcmZhY2UgVm9pY2VTdGF0ZVNuYXBzaG90IHtcbiAgc3VwcG9ydGVkOiBib29sZWFuO1xuICBjb25uZWN0ZWQ6IGJvb2xlYW47XG4gIG1pY09uOiBib29sZWFuO1xuICBsb2NhbFNwZWFraW5nOiBib29sZWFuO1xuICByZW1vdGVNaWNPbjogYm9vbGVhbjtcbiAgcmVtb3RlU3BlYWtpbmc6IGJvb2xlYW47XG4gIHN0YXR1c1RleHQ6IHN0cmluZztcbn1cblxuZXhwb3J0IGludGVyZmFjZSBWb2ljZUNhbGxiYWNrcyB7XG4gIHNlbmRTaWduYWw6IChwYXlsb2FkOiBWb2ljZVNpZ25hbFBheWxvYWQpID0+IHZvaWQ7XG4gIG9uU3RhdGVDaGFuZ2U6IChzdGF0ZTogVm9pY2VTdGF0ZVNuYXBzaG90KSA9PiB2b2lkO1xuICBvblRvYXN0PzogKG1zZzogc3RyaW5nLCBpc0Vycm9yPzogYm9vbGVhbikgPT4gdm9pZDtcbn1cblxuY29uc3QgREVGQVVMVF9JQ0VfU0VSVkVSUzogUlRDSWNlU2VydmVyW10gPSBbXG4gIHsgdXJsczogJ3N0dW46c3R1bi5sLmdvb2dsZS5jb206MTkzMDInIH0sXG4gIHsgdXJsczogJ3N0dW46c3R1bjEubC5nb29nbGUuY29tOjE5MzAyJyB9LFxuICB7IHVybHM6ICdzdHVuOnN0dW4yLmwuZ29vZ2xlLmNvbToxOTMwMicgfSxcbiAgeyB1cmxzOiAnc3R1bjpzdHVuMy5sLmdvb2dsZS5jb206MTkzMDInIH0sXG4gIHsgdXJsczogJ3N0dW46c3R1bjQubC5nb29nbGUuY29tOjE5MzAyJyB9LFxuXTtcblxuZnVuY3Rpb24gZ2V0UnRjQ29uZmlnKCk6IFJUQ0NvbmZpZ3VyYXRpb24ge1xuICBjb25zdCBjdXN0b20gPVxuICAgIHR5cGVvZiB3aW5kb3cgIT09ICd1bmRlZmluZWQnICYmIEFycmF5LmlzQXJyYXkod2luZG93LkNBUlJPTV9JQ0VfU0VSVkVSUylcbiAgICAgID8gd2luZG93LkNBUlJPTV9JQ0VfU0VSVkVSU1xuICAgICAgOiBbXTtcbiAgcmV0dXJuIHtcbiAgICBpY2VTZXJ2ZXJzOiBbLi4uY3VzdG9tLCAuLi5ERUZBVUxUX0lDRV9TRVJWRVJTXSxcbiAgICBpY2VDYW5kaWRhdGVQb29sU2l6ZTogNCxcbiAgfTtcbn1cblxuLyoqXG4gKiBQcm9kdWN0aW9uLXJlYWR5IHBlZXItdG8tcGVlciBXZWJSVEMgdm9pY2UgY2hhdCBzaWduYWxlZCBvdmVyIENhcnJvbU5ldHdvcmtDbGllbnQuXG4gKiBJbXBsZW1lbnRzIFczQyBQZXJmZWN0IE5lZ290aWF0aW9uIChnbGFyZS1mcmVlKSwgSUNFIHJlc3RhcnQgb24gZmFpbHVyZSxcbiAqIG1vYmlsZSBicm93c2VyIGF1dG9wbGF5IHVubG9jayBvbiB1c2VyIGdlc3R1cmUsIFZBRCBpbmRpY2F0b3JzLCBhbmQgZnVsbCB0ZWFyZG93bi5cbiAqL1xuZXhwb3J0IGNsYXNzIENhcnJvbVZvaWNlQ2hhdCB7XG4gIHByaXZhdGUgY2FsbGJhY2tzOiBWb2ljZUNhbGxiYWNrcztcbiAgcHJpdmF0ZSBwYzogUlRDUGVlckNvbm5lY3Rpb24gfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBsb2NhbFN0cmVhbTogTWVkaWFTdHJlYW0gfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSByZW1vdGVTdHJlYW06IE1lZGlhU3RyZWFtIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgcmVtb3RlQXVkaW9FbDogSFRNTEF1ZGlvRWxlbWVudCB8IG51bGwgPSBudWxsO1xuXG4gIHByaXZhdGUgYXVkaW9DdHg6IEF1ZGlvQ29udGV4dCB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIGxvY2FsQW5hbHlzZXI6IEFuYWx5c2VyTm9kZSB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIHJlbW90ZUFuYWx5c2VyOiBBbmFseXNlck5vZGUgfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSB2YWRJbnRlcnZhbDogbnVtYmVyIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgcGVuZGluZ0NhbmRpZGF0ZXM6IFJUQ0ljZUNhbmRpZGF0ZUluaXRbXSA9IFtdO1xuXG4gIHByaXZhdGUgYWN0aXZlID0gZmFsc2U7XG4gIHByaXZhdGUgbWljT24gPSBmYWxzZTtcbiAgcHJpdmF0ZSBsb2NhbFNwZWFraW5nID0gZmFsc2U7XG4gIHByaXZhdGUgcmVtb3RlTWljT24gPSBmYWxzZTtcbiAgcHJpdmF0ZSByZW1vdGVTcGVha2luZyA9IGZhbHNlO1xuICBwcml2YXRlIGNvbm5lY3RlZCA9IGZhbHNlO1xuICBwcml2YXRlIHN0YXR1c1RleHQgPSAnVm9pY2UgT2ZmJztcbiAgcHJpdmF0ZSBpc0luaXRpYXRvciA9IGZhbHNlO1xuXG4gIC8vIFBlcmZlY3QgTmVnb3RpYXRpb24gc3RhdGVcbiAgcHJpdmF0ZSBtYWtpbmdPZmZlciA9IGZhbHNlO1xuICBwcml2YXRlIGlnbm9yZU9mZmVyID0gZmFsc2U7XG4gIHByaXZhdGUgaWNlUmVzdGFydEF0dGVtcHRlZCA9IGZhbHNlO1xuXG4gIC8vIE1vYmlsZSBhdXRvcGxheSB1bmxvY2sgbGlzdGVuZXJcbiAgcHJpdmF0ZSB1bmxvY2tCb3VuZDogKCgpID0+IHZvaWQpIHwgbnVsbCA9IG51bGw7XG4gIHByaXZhdGUgbmVlZHNQbGF5YmFja1VubG9jayA9IGZhbHNlO1xuXG4gIGNvbnN0cnVjdG9yKGNhbGxiYWNrczogVm9pY2VDYWxsYmFja3MpIHtcbiAgICB0aGlzLmNhbGxiYWNrcyA9IGNhbGxiYWNrcztcbiAgfVxuXG4gIHB1YmxpYyBpc1N1cHBvcnRlZCgpOiBib29sZWFuIHtcbiAgICByZXR1cm4gKFxuICAgICAgdHlwZW9mIHdpbmRvdyAhPT0gJ3VuZGVmaW5lZCcgJiZcbiAgICAgIHR5cGVvZiBSVENQZWVyQ29ubmVjdGlvbiAhPT0gJ3VuZGVmaW5lZCcgJiZcbiAgICAgIEJvb2xlYW4obmF2aWdhdG9yLm1lZGlhRGV2aWNlcyAmJiBuYXZpZ2F0b3IubWVkaWFEZXZpY2VzLmdldFVzZXJNZWRpYSlcbiAgICApO1xuICB9XG5cbiAgcHVibGljIGdldFNuYXBzaG90KCk6IFZvaWNlU3RhdGVTbmFwc2hvdCB7XG4gICAgcmV0dXJuIHtcbiAgICAgIHN1cHBvcnRlZDogdGhpcy5pc1N1cHBvcnRlZCgpLFxuICAgICAgY29ubmVjdGVkOiB0aGlzLmNvbm5lY3RlZCxcbiAgICAgIG1pY09uOiB0aGlzLm1pY09uLFxuICAgICAgbG9jYWxTcGVha2luZzogdGhpcy5sb2NhbFNwZWFraW5nLFxuICAgICAgcmVtb3RlTWljT246IHRoaXMucmVtb3RlTWljT24sXG4gICAgICByZW1vdGVTcGVha2luZzogdGhpcy5yZW1vdGVTcGVha2luZyxcbiAgICAgIHN0YXR1c1RleHQ6IHRoaXMuc3RhdHVzVGV4dCxcbiAgICB9O1xuICB9XG5cbiAgcHJpdmF0ZSBlbWl0U3RhdGUoKTogdm9pZCB7XG4gICAgdGhpcy5jYWxsYmFja3Mub25TdGF0ZUNoYW5nZSh0aGlzLmdldFNuYXBzaG90KCkpO1xuICB9XG5cbiAgLyoqIEVuYWJsZSB2b2ljZSBzZXNzaW9uIGZvciBhbiBhY3RpdmUgaHVtYW4gbXVsdGlwbGF5ZXIgcm9vbS9tYXRjaCAqL1xuICBwdWJsaWMgc2V0U2Vzc2lvbkFjdGl2ZShhY3RpdmU6IGJvb2xlYW4sIGlzSW5pdGlhdG9yID0gdHJ1ZSk6IHZvaWQge1xuICAgIGlmICghYWN0aXZlKSB7XG4gICAgICB0aGlzLnN0b3AoKTtcbiAgICAgIHJldHVybjtcbiAgICB9XG4gICAgdGhpcy5hY3RpdmUgPSB0cnVlO1xuICAgIHRoaXMuaXNJbml0aWF0b3IgPSBpc0luaXRpYXRvcjtcbiAgICB0aGlzLmljZVJlc3RhcnRBdHRlbXB0ZWQgPSBmYWxzZTtcbiAgICB0aGlzLnN0YXR1c1RleHQgPSB0aGlzLm1pY09uID8gKHRoaXMuY29ubmVjdGVkID8gJ1ZvaWNlIExpdmUnIDogJ01pYyBPbicpIDogJ1ZvaWNlIFJlYWR5JztcbiAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICB9XG5cbiAgLyoqIFRvZ2dsZSBsb2NhbCBtaWNyb3Bob25lIG9uL29mZiAocmVxdWVzdHMgcGVybWlzc2lvbiBvbiBmaXJzdCBhY3RpdmF0aW9uKSAqL1xuICBwdWJsaWMgYXN5bmMgdG9nZ2xlTWljKCk6IFByb21pc2U8Ym9vbGVhbj4ge1xuICAgIGlmICghdGhpcy5hY3RpdmUpIHtcbiAgICAgIHRoaXMuY2FsbGJhY2tzLm9uVG9hc3Q/LignVm9pY2UgY2hhdCBpcyBhdmFpbGFibGUgaW4gTGl2ZSBSb29tcyB3aXRoIGEgZnJpZW5kLicpO1xuICAgICAgcmV0dXJuIGZhbHNlO1xuICAgIH1cblxuICAgIGlmICh0eXBlb2Ygd2luZG93ICE9PSAndW5kZWZpbmVkJyAmJiB3aW5kb3cuaXNTZWN1cmVDb250ZXh0ID09PSBmYWxzZSkge1xuICAgICAgdGhpcy5zdGF0dXNUZXh0ID0gJ0hUVFBTIE5lZWRlZCc7XG4gICAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25Ub2FzdD8uKCdNaWNyb3Bob25lIGFjY2VzcyByZXF1aXJlcyBIVFRQUyBvciBsb2NhbGhvc3QuJywgdHJ1ZSk7XG4gICAgICByZXR1cm4gZmFsc2U7XG4gICAgfVxuXG4gICAgaWYgKCF0aGlzLmlzU3VwcG9ydGVkKCkpIHtcbiAgICAgIHRoaXMuc3RhdHVzVGV4dCA9ICdWb2ljZSBVbnN1cHBvcnRlZCc7XG4gICAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25Ub2FzdD8uKCdWb2ljZSBjaGF0IGlzIG5vdCBzdXBwb3J0ZWQgaW4gdGhpcyBicm93c2VyLicsIHRydWUpO1xuICAgICAgcmV0dXJuIGZhbHNlO1xuICAgIH1cblxuICAgIC8vIFJlc3VtZSByZW1vdGUgYXVkaW8gcGxheWJhY2sgb24gdGhpcyB1c2VyIGdlc3R1cmUgaWYgbW9iaWxlIGF1dG9wbGF5IHdhcyBibG9ja2VkXG4gICAgdGhpcy50cnlSZXN1bWVSZW1vdGVQbGF5YmFjaygpO1xuXG4gICAgLy8gSWYgd2UgYWxyZWFkeSBoYXZlIGEgbG9jYWwgc3RyZWFtLCBzaW1wbHkgdG9nZ2xlIHRyYWNrIGVuYWJsZWRcbiAgICBpZiAodGhpcy5sb2NhbFN0cmVhbSkge1xuICAgICAgdGhpcy5taWNPbiA9ICF0aGlzLm1pY09uO1xuICAgICAgZm9yIChjb25zdCB0cmFjayBvZiB0aGlzLmxvY2FsU3RyZWFtLmdldEF1ZGlvVHJhY2tzKCkpIHtcbiAgICAgICAgdHJhY2suZW5hYmxlZCA9IHRoaXMubWljT247XG4gICAgICB9XG4gICAgICBpZiAoIXRoaXMubWljT24pIHRoaXMubG9jYWxTcGVha2luZyA9IGZhbHNlO1xuICAgICAgdGhpcy5zdGF0dXNUZXh0ID0gdGhpcy5taWNPbiA/ICh0aGlzLmNvbm5lY3RlZCA/ICdWb2ljZSBMaXZlJyA6ICdNaWMgT24nKSA6ICdNaWMgTXV0ZWQnO1xuICAgICAgdGhpcy5jYWxsYmFja3Muc2VuZFNpZ25hbCh7IGtpbmQ6ICdzdGF0ZScsIG1pY09uOiB0aGlzLm1pY09uLCBzcGVha2luZzogZmFsc2UgfSk7XG4gICAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgICAgcmV0dXJuIHRoaXMubWljT247XG4gICAgfVxuXG4gICAgLy8gRmlyc3QtdGltZSBtaWNyb3Bob25lIHBlcm1pc3Npb24gcmVxdWVzdFxuICAgIHRoaXMuc3RhdHVzVGV4dCA9ICdSZXF1ZXN0aW5nIE1pYy4uLic7XG4gICAgdGhpcy5lbWl0U3RhdGUoKTtcblxuICAgIHRyeSB7XG4gICAgICBjb25zdCBzdHJlYW0gPSBhd2FpdCBuYXZpZ2F0b3IubWVkaWFEZXZpY2VzLmdldFVzZXJNZWRpYSh7XG4gICAgICAgIGF1ZGlvOiB7XG4gICAgICAgICAgZWNob0NhbmNlbGxhdGlvbjogdHJ1ZSxcbiAgICAgICAgICBub2lzZVN1cHByZXNzaW9uOiB0cnVlLFxuICAgICAgICAgIGF1dG9HYWluQ29udHJvbDogdHJ1ZSxcbiAgICAgICAgfSxcbiAgICAgICAgdmlkZW86IGZhbHNlLFxuICAgICAgfSk7XG5cbiAgICAgIGlmICghdGhpcy5hY3RpdmUpIHtcbiAgICAgICAgc3RyZWFtLmdldFRyYWNrcygpLmZvckVhY2goKHQpID0+IHQuc3RvcCgpKTtcbiAgICAgICAgcmV0dXJuIGZhbHNlO1xuICAgICAgfVxuXG4gICAgICB0aGlzLmxvY2FsU3RyZWFtID0gc3RyZWFtO1xuICAgICAgdGhpcy5taWNPbiA9IHRydWU7XG4gICAgICB0aGlzLnNldHVwTG9jYWxBbmFseXNlcihzdHJlYW0pO1xuICAgICAgdGhpcy5lbnN1cmVQZWVyQ29ubmVjdGlvbigpO1xuXG4gICAgICBpZiAodGhpcy5wYykge1xuICAgICAgICBjb25zdCBzZW5kZXJzID0gdGhpcy5wYy5nZXRTZW5kZXJzKCk7XG4gICAgICAgIGZvciAoY29uc3QgdHJhY2sgb2Ygc3RyZWFtLmdldEF1ZGlvVHJhY2tzKCkpIHtcbiAgICAgICAgICB0cmFjay5lbmFibGVkID0gdHJ1ZTtcbiAgICAgICAgICBjb25zdCBhbHJlYWR5U2VuZGluZyA9IHNlbmRlcnMuc29tZSgocykgPT4gcy50cmFjayAmJiBzLnRyYWNrLmtpbmQgPT09ICdhdWRpbycpO1xuICAgICAgICAgIGlmIChhbHJlYWR5U2VuZGluZykge1xuICAgICAgICAgICAgY29uc3QgYXVkaW9TZW5kZXIgPSBzZW5kZXJzLmZpbmQoKHMpID0+IHMudHJhY2sgJiYgcy50cmFjay5raW5kID09PSAnYXVkaW8nKTtcbiAgICAgICAgICAgIGF3YWl0IGF1ZGlvU2VuZGVyPy5yZXBsYWNlVHJhY2sodHJhY2spO1xuICAgICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgICB0aGlzLnBjLmFkZFRyYWNrKHRyYWNrLCBzdHJlYW0pO1xuICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgICAgICAvLyBUcmlnZ2VyIG5lZ290aWF0aW9uIGlmIG9ubmVnb3RpYXRpb25uZWVkZWQgZGlkIG5vdCBhbHJlYWR5IHN0YXJ0IGFuIG9mZmVyXG4gICAgICAgIGlmICghdGhpcy5tYWtpbmdPZmZlciAmJiB0aGlzLnBjLnNpZ25hbGluZ1N0YXRlID09PSAnc3RhYmxlJykge1xuICAgICAgICAgIGF3YWl0IHRoaXMuY3JlYXRlQW5kU2VuZE9mZmVyKGZhbHNlKTtcbiAgICAgICAgfVxuICAgICAgfVxuXG4gICAgICB0aGlzLnN0YXR1c1RleHQgPSB0aGlzLmNvbm5lY3RlZCA/ICdWb2ljZSBMaXZlJyA6ICdDb25uZWN0aW5nLi4uJztcbiAgICAgIHRoaXMuY2FsbGJhY2tzLnNlbmRTaWduYWwoeyBraW5kOiAnc3RhdGUnLCBtaWNPbjogdHJ1ZSwgc3BlYWtpbmc6IGZhbHNlIH0pO1xuICAgICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgICAgIHJldHVybiB0cnVlO1xuICAgIH0gY2F0Y2ggKGVycikge1xuICAgICAgdGhpcy5taWNPbiA9IGZhbHNlO1xuICAgICAgY29uc3QgZXJyTmFtZSA9IGVyciBpbnN0YW5jZW9mIERPTUV4Y2VwdGlvbiA/IGVyci5uYW1lIDogJyc7XG4gICAgICBsZXQgbXNnID0gJ01pY3JvcGhvbmUgcGVybWlzc2lvbiBkZW5pZWQgb3IgdW5hdmFpbGFibGUuJztcbiAgICAgIGlmIChlcnJOYW1lID09PSAnTm90QWxsb3dlZEVycm9yJyB8fCBlcnJOYW1lID09PSAnUGVybWlzc2lvbkRlbmllZEVycm9yJykge1xuICAgICAgICBtc2cgPSAnTWljcm9waG9uZSBwZXJtaXNzaW9uIGRlbmllZC4gQWxsb3cgbWljIGFjY2VzcyBpbiBicm93c2VyIHNldHRpbmdzLic7XG4gICAgICAgIHRoaXMuc3RhdHVzVGV4dCA9ICdNaWMgRGVuaWVkJztcbiAgICAgIH0gZWxzZSBpZiAoZXJyTmFtZSA9PT0gJ05vdEZvdW5kRXJyb3InIHx8IGVyck5hbWUgPT09ICdEZXZpY2VzTm90Rm91bmRFcnJvcicpIHtcbiAgICAgICAgbXNnID0gJ05vIG1pY3JvcGhvbmUgZGV0ZWN0ZWQgb24gdGhpcyBkZXZpY2UuJztcbiAgICAgICAgdGhpcy5zdGF0dXNUZXh0ID0gJ05vIE1pYyc7XG4gICAgICB9IGVsc2UgaWYgKGVyck5hbWUgPT09ICdOb3RSZWFkYWJsZUVycm9yJyB8fCBlcnJOYW1lID09PSAnVHJhY2tTdGFydEVycm9yJykge1xuICAgICAgICBtc2cgPSAnTWljcm9waG9uZSBpcyBjdXJyZW50bHkgaW4gdXNlIGJ5IGFub3RoZXIgYXBwLic7XG4gICAgICAgIHRoaXMuc3RhdHVzVGV4dCA9ICdNaWMgQnVzeSc7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLnN0YXR1c1RleHQgPSAnTWljIEVycm9yJztcbiAgICAgIH1cbiAgICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gICAgICB0aGlzLmNhbGxiYWNrcy5vblRvYXN0Py4obXNnLCB0cnVlKTtcbiAgICAgIHJldHVybiBmYWxzZTtcbiAgICB9XG4gIH1cblxuICAvKiogSGFuZGxlIGluY29taW5nIFdlYlJUQyBzaWduYWwgZnJvbSBDYXJyb21OZXR3b3JrQ2xpZW50IHVzaW5nIFBlcmZlY3QgTmVnb3RpYXRpb24gKi9cbiAgcHVibGljIGFzeW5jIGhhbmRsZVNpZ25hbChwYXlsb2FkOiBWb2ljZVNpZ25hbFBheWxvYWQpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICBpZiAoIXRoaXMuYWN0aXZlIHx8ICFwYXlsb2FkKSByZXR1cm47XG5cbiAgICBpZiAocGF5bG9hZC5raW5kID09PSAnc3RhdGUnKSB7XG4gICAgICBpZiAodHlwZW9mIHBheWxvYWQubWljT24gPT09ICdib29sZWFuJykgdGhpcy5yZW1vdGVNaWNPbiA9IHBheWxvYWQubWljT247XG4gICAgICBpZiAodHlwZW9mIHBheWxvYWQuc3BlYWtpbmcgPT09ICdib29sZWFuJykgdGhpcy5yZW1vdGVTcGVha2luZyA9IHBheWxvYWQuc3BlYWtpbmc7XG4gICAgICBpZiAoIXRoaXMucmVtb3RlTWljT24pIHRoaXMucmVtb3RlU3BlYWtpbmcgPSBmYWxzZTtcbiAgICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gICAgICByZXR1cm47XG4gICAgfVxuXG4gICAgaWYgKHR5cGVvZiBSVENQZWVyQ29ubmVjdGlvbiA9PT0gJ3VuZGVmaW5lZCcpIHJldHVybjtcblxuICAgIHRyeSB7XG4gICAgICB0aGlzLmVuc3VyZVBlZXJDb25uZWN0aW9uKCk7XG4gICAgICBpZiAoIXRoaXMucGMpIHJldHVybjtcblxuICAgICAgY29uc3QgcG9saXRlID0gIXRoaXMuaXNJbml0aWF0b3I7XG5cbiAgICAgIGlmIChwYXlsb2FkLmtpbmQgPT09ICdvZmZlcicgJiYgcGF5bG9hZC5zZHApIHtcbiAgICAgICAgY29uc3Qgb2ZmZXJDb2xsaXNpb24gPVxuICAgICAgICAgIHRoaXMubWFraW5nT2ZmZXIgfHwgdGhpcy5wYy5zaWduYWxpbmdTdGF0ZSAhPT0gJ3N0YWJsZSc7XG4gICAgICAgIHRoaXMuaWdub3JlT2ZmZXIgPSAhcG9saXRlICYmIG9mZmVyQ29sbGlzaW9uO1xuICAgICAgICBpZiAodGhpcy5pZ25vcmVPZmZlcikge1xuICAgICAgICAgIHJldHVybjtcbiAgICAgICAgfVxuXG4gICAgICAgIGlmIChvZmZlckNvbGxpc2lvbiAmJiB0aGlzLnBjLnNpZ25hbGluZ1N0YXRlICE9PSAnc3RhYmxlJykge1xuICAgICAgICAgIGF3YWl0IHRoaXMucGMuc2V0TG9jYWxEZXNjcmlwdGlvbih7IHR5cGU6ICdyb2xsYmFjaycgfSk7XG4gICAgICAgIH1cblxuICAgICAgICBhd2FpdCB0aGlzLnBjLnNldFJlbW90ZURlc2NyaXB0aW9uKG5ldyBSVENTZXNzaW9uRGVzY3JpcHRpb24ocGF5bG9hZC5zZHApKTtcbiAgICAgICAgYXdhaXQgdGhpcy5mbHVzaFBlbmRpbmdDYW5kaWRhdGVzKCk7XG5cbiAgICAgICAgLy8gSWYgd2UgYWxyZWFkeSBoYXZlIGxvY2FsIG1pYyB0cmFja3Mgbm90IHlldCBhZGRlZCwgYXR0YWNoIHRoZW0gYmVmb3JlIGFuc3dlcmluZ1xuICAgICAgICBpZiAodGhpcy5sb2NhbFN0cmVhbSkge1xuICAgICAgICAgIGNvbnN0IHNlbmRlcnMgPSB0aGlzLnBjLmdldFNlbmRlcnMoKTtcbiAgICAgICAgICBmb3IgKGNvbnN0IHRyYWNrIG9mIHRoaXMubG9jYWxTdHJlYW0uZ2V0QXVkaW9UcmFja3MoKSkge1xuICAgICAgICAgICAgaWYgKCFzZW5kZXJzLnNvbWUoKHMpID0+IHMudHJhY2sgPT09IHRyYWNrKSkge1xuICAgICAgICAgICAgICB0aGlzLnBjLmFkZFRyYWNrKHRyYWNrLCB0aGlzLmxvY2FsU3RyZWFtKTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICB9XG4gICAgICAgIH1cblxuICAgICAgICBjb25zdCBhbnN3ZXIgPSBhd2FpdCB0aGlzLnBjLmNyZWF0ZUFuc3dlcigpO1xuICAgICAgICBhd2FpdCB0aGlzLnBjLnNldExvY2FsRGVzY3JpcHRpb24oYW5zd2VyKTtcbiAgICAgICAgdGhpcy5jYWxsYmFja3Muc2VuZFNpZ25hbCh7XG4gICAgICAgICAga2luZDogJ2Fuc3dlcicsXG4gICAgICAgICAgc2RwOiB0aGlzLnBjLmxvY2FsRGVzY3JpcHRpb24/LnRvSlNPTigpIHx8IGFuc3dlcixcbiAgICAgICAgfSk7XG4gICAgICB9IGVsc2UgaWYgKHBheWxvYWQua2luZCA9PT0gJ2Fuc3dlcicgJiYgcGF5bG9hZC5zZHApIHtcbiAgICAgICAgaWYgKHRoaXMucGMuc2lnbmFsaW5nU3RhdGUgPT09ICdoYXZlLWxvY2FsLW9mZmVyJykge1xuICAgICAgICAgIGF3YWl0IHRoaXMucGMuc2V0UmVtb3RlRGVzY3JpcHRpb24obmV3IFJUQ1Nlc3Npb25EZXNjcmlwdGlvbihwYXlsb2FkLnNkcCkpO1xuICAgICAgICAgIGF3YWl0IHRoaXMuZmx1c2hQZW5kaW5nQ2FuZGlkYXRlcygpO1xuICAgICAgICB9XG4gICAgICB9IGVsc2UgaWYgKHBheWxvYWQua2luZCA9PT0gJ2ljZScgJiYgcGF5bG9hZC5jYW5kaWRhdGUpIHtcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICBpZiAodGhpcy5wYy5yZW1vdGVEZXNjcmlwdGlvbiAmJiB0aGlzLnBjLnJlbW90ZURlc2NyaXB0aW9uLnR5cGUpIHtcbiAgICAgICAgICAgIGF3YWl0IHRoaXMucGMuYWRkSWNlQ2FuZGlkYXRlKG5ldyBSVENJY2VDYW5kaWRhdGUocGF5bG9hZC5jYW5kaWRhdGUpKTtcbiAgICAgICAgICB9IGVsc2Uge1xuICAgICAgICAgICAgdGhpcy5wZW5kaW5nQ2FuZGlkYXRlcy5wdXNoKHBheWxvYWQuY2FuZGlkYXRlKTtcbiAgICAgICAgICB9XG4gICAgICAgIH0gY2F0Y2gge1xuICAgICAgICAgIGlmICghdGhpcy5pZ25vcmVPZmZlcikge1xuICAgICAgICAgICAgLy8gaWdub3JlIHRyYW5zaWVudCBjYW5kaWRhdGUgcmFjZVxuICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgICAgfVxuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gSWdub3JlIHRyYW5zaWVudCBzaWduYWxpbmcgZXJyb3JzIGNsZWFubHlcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIGVuc3VyZVBlZXJDb25uZWN0aW9uKCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnBjIHx8IHR5cGVvZiBSVENQZWVyQ29ubmVjdGlvbiA9PT0gJ3VuZGVmaW5lZCcpIHJldHVybjtcblxuICAgIGNvbnN0IHBjID0gbmV3IFJUQ1BlZXJDb25uZWN0aW9uKGdldFJ0Y0NvbmZpZygpKTtcbiAgICB0aGlzLnBjID0gcGM7XG5cbiAgICBwYy5vbm5lZ290aWF0aW9ubmVlZGVkID0gYXN5bmMgKCkgPT4ge1xuICAgICAgaWYgKCF0aGlzLmFjdGl2ZSB8fCAhdGhpcy5wYyB8fCB0aGlzLm1ha2luZ09mZmVyKSByZXR1cm47XG4gICAgICBhd2FpdCB0aGlzLmNyZWF0ZUFuZFNlbmRPZmZlcihmYWxzZSk7XG4gICAgfTtcblxuICAgIHBjLm9uaWNlY2FuZGlkYXRlID0gKGV2KSA9PiB7XG4gICAgICBpZiAoZXYuY2FuZGlkYXRlKSB7XG4gICAgICAgIHRoaXMuY2FsbGJhY2tzLnNlbmRTaWduYWwoe1xuICAgICAgICAgIGtpbmQ6ICdpY2UnLFxuICAgICAgICAgIGNhbmRpZGF0ZTogZXYuY2FuZGlkYXRlLnRvSlNPTigpLFxuICAgICAgICB9KTtcbiAgICAgIH1cbiAgICB9O1xuXG4gICAgcGMub25pY2Vjb25uZWN0aW9uc3RhdGVjaGFuZ2UgPSAoKSA9PiB7XG4gICAgICBjb25zdCBpY2VTdGF0ZSA9IHBjLmljZUNvbm5lY3Rpb25TdGF0ZTtcbiAgICAgIGlmIChpY2VTdGF0ZSA9PT0gJ2Nvbm5lY3RlZCcgfHwgaWNlU3RhdGUgPT09ICdjb21wbGV0ZWQnKSB7XG4gICAgICAgIHRoaXMuY29ubmVjdGVkID0gdHJ1ZTtcbiAgICAgICAgdGhpcy5pY2VSZXN0YXJ0QXR0ZW1wdGVkID0gZmFsc2U7XG4gICAgICAgIHRoaXMuc3RhdHVzVGV4dCA9IHRoaXMubWljT24gPyAnVm9pY2UgTGl2ZScgOiAnTGlzdGVuaW5nJztcbiAgICAgICAgdGhpcy5lbWl0U3RhdGUoKTtcbiAgICAgIH0gZWxzZSBpZiAoaWNlU3RhdGUgPT09ICdmYWlsZWQnICYmIHRoaXMuYWN0aXZlICYmICF0aGlzLmljZVJlc3RhcnRBdHRlbXB0ZWQpIHtcbiAgICAgICAgdGhpcy5pY2VSZXN0YXJ0QXR0ZW1wdGVkID0gdHJ1ZTtcbiAgICAgICAgdGhpcy5zdGF0dXNUZXh0ID0gJ1JlY29ubmVjdGluZy4uLic7XG4gICAgICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gICAgICAgIGlmICh0aGlzLmlzSW5pdGlhdG9yKSB7XG4gICAgICAgICAgdGhpcy5jcmVhdGVBbmRTZW5kT2ZmZXIodHJ1ZSkuY2F0Y2goKCkgPT4ge30pO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfTtcblxuICAgIHBjLm9uY29ubmVjdGlvbnN0YXRlY2hhbmdlID0gKCkgPT4ge1xuICAgICAgY29uc3Qgc3QgPSBwYy5jb25uZWN0aW9uU3RhdGU7XG4gICAgICB0aGlzLmNvbm5lY3RlZCA9IHN0ID09PSAnY29ubmVjdGVkJztcbiAgICAgIGlmIChzdCA9PT0gJ2Nvbm5lY3RlZCcpIHtcbiAgICAgICAgdGhpcy5zdGF0dXNUZXh0ID0gdGhpcy5taWNPbiA/ICdWb2ljZSBMaXZlJyA6ICdMaXN0ZW5pbmcnO1xuICAgICAgICB0aGlzLnRyeVJlc3VtZVJlbW90ZVBsYXliYWNrKCk7XG4gICAgICB9IGVsc2UgaWYgKHN0ID09PSAnY29ubmVjdGluZycpIHtcbiAgICAgICAgdGhpcy5zdGF0dXNUZXh0ID0gJ0Nvbm5lY3RpbmcuLi4nO1xuICAgICAgfSBlbHNlIGlmIChzdCA9PT0gJ2ZhaWxlZCcpIHtcbiAgICAgICAgdGhpcy5jb25uZWN0ZWQgPSBmYWxzZTtcbiAgICAgICAgdGhpcy5yZW1vdGVTcGVha2luZyA9IGZhbHNlO1xuICAgICAgICBpZiAoIXRoaXMuaWNlUmVzdGFydEF0dGVtcHRlZCAmJiB0aGlzLmlzSW5pdGlhdG9yICYmIHRoaXMuYWN0aXZlKSB7XG4gICAgICAgICAgdGhpcy5pY2VSZXN0YXJ0QXR0ZW1wdGVkID0gdHJ1ZTtcbiAgICAgICAgICB0aGlzLnN0YXR1c1RleHQgPSAnUmVjb25uZWN0aW5nLi4uJztcbiAgICAgICAgICB0aGlzLmNyZWF0ZUFuZFNlbmRPZmZlcih0cnVlKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgdGhpcy5zdGF0dXNUZXh0ID0gJ1ZvaWNlIEZhaWxlZCc7XG4gICAgICAgIH1cbiAgICAgIH0gZWxzZSBpZiAoc3QgPT09ICdkaXNjb25uZWN0ZWQnIHx8IHN0ID09PSAnY2xvc2VkJykge1xuICAgICAgICB0aGlzLmNvbm5lY3RlZCA9IGZhbHNlO1xuICAgICAgICB0aGlzLnJlbW90ZVNwZWFraW5nID0gZmFsc2U7XG4gICAgICAgIHRoaXMuc3RhdHVzVGV4dCA9IHRoaXMubWljT24gPyAnTWljIE9uJyA6ICdWb2ljZSBSZWFkeSc7XG4gICAgICB9XG4gICAgICB0aGlzLmVtaXRTdGF0ZSgpO1xuICAgIH07XG5cbiAgICBwYy5vbnRyYWNrID0gKGV2KSA9PiB7XG4gICAgICBjb25zdCBzdHJlYW0gPSBldi5zdHJlYW1zWzBdIHx8IG5ldyBNZWRpYVN0cmVhbShbZXYudHJhY2tdKTtcbiAgICAgIHRoaXMucmVtb3RlU3RyZWFtID0gc3RyZWFtO1xuICAgICAgdGhpcy5hdHRhY2hSZW1vdGVBdWRpbyhzdHJlYW0pO1xuICAgICAgdGhpcy5zZXR1cFJlbW90ZUFuYWx5c2VyKHN0cmVhbSk7XG4gICAgICB0aGlzLnJlbW90ZU1pY09uID0gdHJ1ZTtcbiAgICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gICAgfTtcblxuICAgIHRoaXMuc3RhcnRWYWRMb29wKCk7XG4gIH1cblxuICBwcml2YXRlIGFzeW5jIGNyZWF0ZUFuZFNlbmRPZmZlcihpY2VSZXN0YXJ0ID0gZmFsc2UpOiBQcm9taXNlPHZvaWQ+IHtcbiAgICBpZiAoIXRoaXMucGMgfHwgIXRoaXMuYWN0aXZlKSByZXR1cm47XG4gICAgdHJ5IHtcbiAgICAgIHRoaXMubWFraW5nT2ZmZXIgPSB0cnVlO1xuICAgICAgY29uc3Qgb2ZmZXIgPSBhd2FpdCB0aGlzLnBjLmNyZWF0ZU9mZmVyKHtcbiAgICAgICAgb2ZmZXJUb1JlY2VpdmVBdWRpbzogdHJ1ZSxcbiAgICAgICAgaWNlUmVzdGFydCxcbiAgICAgIH0pO1xuICAgICAgaWYgKHRoaXMucGMuc2lnbmFsaW5nU3RhdGUgIT09ICdzdGFibGUnKSByZXR1cm47XG4gICAgICBhd2FpdCB0aGlzLnBjLnNldExvY2FsRGVzY3JpcHRpb24ob2ZmZXIpO1xuICAgICAgdGhpcy5jYWxsYmFja3Muc2VuZFNpZ25hbCh7XG4gICAgICAgIGtpbmQ6ICdvZmZlcicsXG4gICAgICAgIHNkcDogdGhpcy5wYy5sb2NhbERlc2NyaXB0aW9uPy50b0pTT04oKSB8fCBvZmZlcixcbiAgICAgIH0pO1xuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gaWdub3JlXG4gICAgfSBmaW5hbGx5IHtcbiAgICAgIHRoaXMubWFraW5nT2ZmZXIgPSBmYWxzZTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIGFzeW5jIGZsdXNoUGVuZGluZ0NhbmRpZGF0ZXMoKTogUHJvbWlzZTx2b2lkPiB7XG4gICAgaWYgKCF0aGlzLnBjIHx8ICF0aGlzLnBjLnJlbW90ZURlc2NyaXB0aW9uKSByZXR1cm47XG4gICAgY29uc3QgcXVldWVkID0gdGhpcy5wZW5kaW5nQ2FuZGlkYXRlcy5zcGxpY2UoMCk7XG4gICAgZm9yIChjb25zdCBjIG9mIHF1ZXVlZCkge1xuICAgICAgdHJ5IHtcbiAgICAgICAgYXdhaXQgdGhpcy5wYy5hZGRJY2VDYW5kaWRhdGUobmV3IFJUQ0ljZUNhbmRpZGF0ZShjKSk7XG4gICAgICB9IGNhdGNoIHtcbiAgICAgICAgLy8gaWdub3JlIHN0YWxlIElDRSBjYW5kaWRhdGVcbiAgICAgIH1cbiAgICB9XG4gIH1cblxuICBwcml2YXRlIGF0dGFjaFJlbW90ZUF1ZGlvKHN0cmVhbTogTWVkaWFTdHJlYW0pOiB2b2lkIHtcbiAgICBpZiAoIXRoaXMucmVtb3RlQXVkaW9FbCkge1xuICAgICAgY29uc3QgYXVkaW8gPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdhdWRpbycpO1xuICAgICAgYXVkaW8uYXV0b3BsYXkgPSB0cnVlO1xuICAgICAgYXVkaW8uc2V0QXR0cmlidXRlKCdwbGF5c2lubGluZScsICd0cnVlJyk7XG4gICAgICBhdWRpby5zZXRBdHRyaWJ1dGUoJ3dlYmtpdC1wbGF5c2lubGluZScsICd0cnVlJyk7XG4gICAgICBhdWRpby52b2x1bWUgPSAxLjA7XG4gICAgICBhdWRpby5zdHlsZS5kaXNwbGF5ID0gJ25vbmUnO1xuICAgICAgZG9jdW1lbnQuYm9keS5hcHBlbmRDaGlsZChhdWRpbyk7XG4gICAgICB0aGlzLnJlbW90ZUF1ZGlvRWwgPSBhdWRpbztcbiAgICB9XG4gICAgdGhpcy5yZW1vdGVBdWRpb0VsLnNyY09iamVjdCA9IHN0cmVhbTtcbiAgICB0aGlzLnJlbW90ZUF1ZGlvRWwucGxheSgpLmNhdGNoKCgpID0+IHtcbiAgICAgIHRoaXMubmVlZHNQbGF5YmFja1VubG9jayA9IHRydWU7XG4gICAgICB0aGlzLmJpbmRQbGF5YmFja1VubG9jaygpO1xuICAgICAgdGhpcy5jYWxsYmFja3Mub25Ub2FzdD8uKFwiVGFwIGFueXdoZXJlIHRvIGhlYXIgeW91ciBmcmllbmQncyB2b2ljZSFcIik7XG4gICAgfSk7XG4gIH1cblxuICBwcml2YXRlIGJpbmRQbGF5YmFja1VubG9jaygpOiB2b2lkIHtcbiAgICBpZiAodGhpcy51bmxvY2tCb3VuZCkgcmV0dXJuO1xuICAgIHRoaXMudW5sb2NrQm91bmQgPSAoKSA9PiB7XG4gICAgICB0aGlzLnRyeVJlc3VtZVJlbW90ZVBsYXliYWNrKCk7XG4gICAgfTtcbiAgICBkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCdwb2ludGVyZG93bicsIHRoaXMudW5sb2NrQm91bmQsIHsgcGFzc2l2ZTogdHJ1ZSB9KTtcbiAgICBkb2N1bWVudC5hZGRFdmVudExpc3RlbmVyKCd0b3VjaHN0YXJ0JywgdGhpcy51bmxvY2tCb3VuZCwgeyBwYXNzaXZlOiB0cnVlIH0pO1xuICAgIGRvY3VtZW50LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgdGhpcy51bmxvY2tCb3VuZCwgeyBwYXNzaXZlOiB0cnVlIH0pO1xuICB9XG5cbiAgcHJpdmF0ZSB1bmJpbmRQbGF5YmFja1VubG9jaygpOiB2b2lkIHtcbiAgICBpZiAoIXRoaXMudW5sb2NrQm91bmQpIHJldHVybjtcbiAgICBkb2N1bWVudC5yZW1vdmVFdmVudExpc3RlbmVyKCdwb2ludGVyZG93bicsIHRoaXMudW5sb2NrQm91bmQpO1xuICAgIGRvY3VtZW50LnJlbW92ZUV2ZW50TGlzdGVuZXIoJ3RvdWNoc3RhcnQnLCB0aGlzLnVubG9ja0JvdW5kKTtcbiAgICBkb2N1bWVudC5yZW1vdmVFdmVudExpc3RlbmVyKCdjbGljaycsIHRoaXMudW5sb2NrQm91bmQpO1xuICAgIHRoaXMudW5sb2NrQm91bmQgPSBudWxsO1xuICB9XG5cbiAgcHJpdmF0ZSB0cnlSZXN1bWVSZW1vdGVQbGF5YmFjaygpOiB2b2lkIHtcbiAgICBpZiAodGhpcy5hdWRpb0N0eCAmJiB0aGlzLmF1ZGlvQ3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgdGhpcy5hdWRpb0N0eC5yZXN1bWUoKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgfVxuICAgIGlmICh0aGlzLnJlbW90ZUF1ZGlvRWwgJiYgdGhpcy5yZW1vdGVBdWRpb0VsLnNyY09iamVjdCkge1xuICAgICAgdGhpcy5yZW1vdGVBdWRpb0VsXG4gICAgICAgIC5wbGF5KClcbiAgICAgICAgLnRoZW4oKCkgPT4ge1xuICAgICAgICAgIHRoaXMubmVlZHNQbGF5YmFja1VubG9jayA9IGZhbHNlO1xuICAgICAgICAgIHRoaXMudW5iaW5kUGxheWJhY2tVbmxvY2soKTtcbiAgICAgICAgfSlcbiAgICAgICAgLmNhdGNoKCgpID0+IHtcbiAgICAgICAgICB0aGlzLm5lZWRzUGxheWJhY2tVbmxvY2sgPSB0cnVlO1xuICAgICAgICB9KTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIGVuc3VyZUF1ZGlvQ3R4KCk6IEF1ZGlvQ29udGV4dCB8IG51bGwge1xuICAgIGlmICh0eXBlb2Ygd2luZG93ID09PSAndW5kZWZpbmVkJykgcmV0dXJuIG51bGw7XG4gICAgY29uc3QgQ3RvciA9XG4gICAgICB3aW5kb3cuQXVkaW9Db250ZXh0IHx8XG4gICAgICAod2luZG93IGFzIHVua25vd24gYXMgeyB3ZWJraXRBdWRpb0NvbnRleHQ/OiB0eXBlb2YgQXVkaW9Db250ZXh0IH0pLndlYmtpdEF1ZGlvQ29udGV4dDtcbiAgICBpZiAoIUN0b3IpIHJldHVybiBudWxsO1xuICAgIGlmICghdGhpcy5hdWRpb0N0eCkge1xuICAgICAgdHJ5IHtcbiAgICAgICAgdGhpcy5hdWRpb0N0eCA9IG5ldyBDdG9yKCk7XG4gICAgICB9IGNhdGNoIHtcbiAgICAgICAgcmV0dXJuIG51bGw7XG4gICAgICB9XG4gICAgfVxuICAgIGlmICh0aGlzLmF1ZGlvQ3R4LnN0YXRlID09PSAnc3VzcGVuZGVkJykge1xuICAgICAgdGhpcy5hdWRpb0N0eC5yZXN1bWUoKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgfVxuICAgIHJldHVybiB0aGlzLmF1ZGlvQ3R4O1xuICB9XG5cbiAgcHJpdmF0ZSBzZXR1cExvY2FsQW5hbHlzZXIoc3RyZWFtOiBNZWRpYVN0cmVhbSk6IHZvaWQge1xuICAgIGNvbnN0IGN0eCA9IHRoaXMuZW5zdXJlQXVkaW9DdHgoKTtcbiAgICBpZiAoIWN0eCkgcmV0dXJuO1xuICAgIHRyeSB7XG4gICAgICBjb25zdCBzcmMgPSBjdHguY3JlYXRlTWVkaWFTdHJlYW1Tb3VyY2Uoc3RyZWFtKTtcbiAgICAgIGNvbnN0IGFuYWx5c2VyID0gY3R4LmNyZWF0ZUFuYWx5c2VyKCk7XG4gICAgICBhbmFseXNlci5mZnRTaXplID0gMjU2O1xuICAgICAgc3JjLmNvbm5lY3QoYW5hbHlzZXIpO1xuICAgICAgdGhpcy5sb2NhbEFuYWx5c2VyID0gYW5hbHlzZXI7XG4gICAgfSBjYXRjaCB7XG4gICAgICB0aGlzLmxvY2FsQW5hbHlzZXIgPSBudWxsO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgc2V0dXBSZW1vdGVBbmFseXNlcihzdHJlYW06IE1lZGlhU3RyZWFtKTogdm9pZCB7XG4gICAgY29uc3QgY3R4ID0gdGhpcy5lbnN1cmVBdWRpb0N0eCgpO1xuICAgIGlmICghY3R4KSByZXR1cm47XG4gICAgdHJ5IHtcbiAgICAgIGNvbnN0IHNyYyA9IGN0eC5jcmVhdGVNZWRpYVN0cmVhbVNvdXJjZShzdHJlYW0pO1xuICAgICAgY29uc3QgYW5hbHlzZXIgPSBjdHguY3JlYXRlQW5hbHlzZXIoKTtcbiAgICAgIGFuYWx5c2VyLmZmdFNpemUgPSAyNTY7XG4gICAgICBzcmMuY29ubmVjdChhbmFseXNlcik7XG4gICAgICB0aGlzLnJlbW90ZUFuYWx5c2VyID0gYW5hbHlzZXI7XG4gICAgfSBjYXRjaCB7XG4gICAgICB0aGlzLnJlbW90ZUFuYWx5c2VyID0gbnVsbDtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIG1lYXN1cmVSbXMoYW5hbHlzZXI6IEFuYWx5c2VyTm9kZSB8IG51bGwpOiBudW1iZXIge1xuICAgIGlmICghYW5hbHlzZXIpIHJldHVybiAwO1xuICAgIGNvbnN0IGRhdGEgPSBuZXcgVWludDhBcnJheShhbmFseXNlci5mcmVxdWVuY3lCaW5Db3VudCk7XG4gICAgYW5hbHlzZXIuZ2V0Qnl0ZVRpbWVEb21haW5EYXRhKGRhdGEpO1xuICAgIGxldCBzdW0gPSAwO1xuICAgIGZvciAobGV0IGkgPSAwOyBpIDwgZGF0YS5sZW5ndGg7IGkrKykge1xuICAgICAgY29uc3QgdiA9IChkYXRhW2ldIC0gMTI4KSAvIDEyODtcbiAgICAgIHN1bSArPSB2ICogdjtcbiAgICB9XG4gICAgcmV0dXJuIE1hdGguc3FydChzdW0gLyBkYXRhLmxlbmd0aCk7XG4gIH1cblxuICBwcml2YXRlIHN0YXJ0VmFkTG9vcCgpOiB2b2lkIHtcbiAgICBpZiAodGhpcy52YWRJbnRlcnZhbCAhPT0gbnVsbCkgcmV0dXJuO1xuICAgIHRoaXMudmFkSW50ZXJ2YWwgPSB3aW5kb3cuc2V0SW50ZXJ2YWwoKCkgPT4ge1xuICAgICAgaWYgKCF0aGlzLmFjdGl2ZSkgcmV0dXJuO1xuICAgICAgaWYgKHRoaXMubmVlZHNQbGF5YmFja1VubG9jayAmJiB0aGlzLnJlbW90ZUF1ZGlvRWwgJiYgIXRoaXMucmVtb3RlQXVkaW9FbC5wYXVzZWQpIHtcbiAgICAgICAgdGhpcy5uZWVkc1BsYXliYWNrVW5sb2NrID0gZmFsc2U7XG4gICAgICAgIHRoaXMudW5iaW5kUGxheWJhY2tVbmxvY2soKTtcbiAgICAgIH1cbiAgICAgIGNvbnN0IG5leHRMb2NhbCA9IHRoaXMubWljT24gJiYgdGhpcy5tZWFzdXJlUm1zKHRoaXMubG9jYWxBbmFseXNlcikgPiAwLjAzO1xuICAgICAgY29uc3QgbmV4dFJlbW90ZSA9IHRoaXMucmVtb3RlQW5hbHlzZXJcbiAgICAgICAgPyB0aGlzLm1lYXN1cmVSbXModGhpcy5yZW1vdGVBbmFseXNlcikgPiAwLjAyMlxuICAgICAgICA6IHRoaXMucmVtb3RlU3BlYWtpbmc7XG5cbiAgICAgIGlmIChuZXh0TG9jYWwgIT09IHRoaXMubG9jYWxTcGVha2luZyB8fCBuZXh0UmVtb3RlICE9PSB0aGlzLnJlbW90ZVNwZWFraW5nKSB7XG4gICAgICAgIGNvbnN0IGxvY2FsQ2hhbmdlZCA9IG5leHRMb2NhbCAhPT0gdGhpcy5sb2NhbFNwZWFraW5nO1xuICAgICAgICB0aGlzLmxvY2FsU3BlYWtpbmcgPSBuZXh0TG9jYWw7XG4gICAgICAgIHRoaXMucmVtb3RlU3BlYWtpbmcgPSBuZXh0UmVtb3RlO1xuICAgICAgICBpZiAobG9jYWxDaGFuZ2VkKSB7XG4gICAgICAgICAgdGhpcy5jYWxsYmFja3Muc2VuZFNpZ25hbCh7XG4gICAgICAgICAgICBraW5kOiAnc3RhdGUnLFxuICAgICAgICAgICAgbWljT246IHRoaXMubWljT24sXG4gICAgICAgICAgICBzcGVha2luZzogdGhpcy5sb2NhbFNwZWFraW5nLFxuICAgICAgICAgIH0pO1xuICAgICAgICB9XG4gICAgICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gICAgICB9XG4gICAgfSwgMTQwKTtcbiAgfVxuXG4gIC8qKiBDbGVhbmx5IGNsb3NlIFdlYlJUQywgcmVsZWFzZSBtaWMgdHJhY2tzLCBhbmQgcmVzZXQgc3RhdGUgKi9cbiAgcHVibGljIHN0b3AoKTogdm9pZCB7XG4gICAgdGhpcy5hY3RpdmUgPSBmYWxzZTtcbiAgICB0aGlzLmNvbm5lY3RlZCA9IGZhbHNlO1xuICAgIHRoaXMubWljT24gPSBmYWxzZTtcbiAgICB0aGlzLmxvY2FsU3BlYWtpbmcgPSBmYWxzZTtcbiAgICB0aGlzLnJlbW90ZU1pY09uID0gZmFsc2U7XG4gICAgdGhpcy5yZW1vdGVTcGVha2luZyA9IGZhbHNlO1xuICAgIHRoaXMuc3RhdHVzVGV4dCA9ICdWb2ljZSBPZmYnO1xuICAgIHRoaXMucGVuZGluZ0NhbmRpZGF0ZXMgPSBbXTtcbiAgICB0aGlzLm1ha2luZ09mZmVyID0gZmFsc2U7XG4gICAgdGhpcy5pZ25vcmVPZmZlciA9IGZhbHNlO1xuICAgIHRoaXMuaWNlUmVzdGFydEF0dGVtcHRlZCA9IGZhbHNlO1xuICAgIHRoaXMubmVlZHNQbGF5YmFja1VubG9jayA9IGZhbHNlO1xuICAgIHRoaXMudW5iaW5kUGxheWJhY2tVbmxvY2soKTtcblxuICAgIGlmICh0aGlzLnZhZEludGVydmFsICE9PSBudWxsKSB7XG4gICAgICB3aW5kb3cuY2xlYXJJbnRlcnZhbCh0aGlzLnZhZEludGVydmFsKTtcbiAgICAgIHRoaXMudmFkSW50ZXJ2YWwgPSBudWxsO1xuICAgIH1cblxuICAgIGlmICh0aGlzLmxvY2FsU3RyZWFtKSB7XG4gICAgICBmb3IgKGNvbnN0IHQgb2YgdGhpcy5sb2NhbFN0cmVhbS5nZXRUcmFja3MoKSkge1xuICAgICAgICB0cnkge1xuICAgICAgICAgIHQuc3RvcCgpO1xuICAgICAgICB9IGNhdGNoIHtcbiAgICAgICAgICAvLyBpZ25vcmVcbiAgICAgICAgfVxuICAgICAgfVxuICAgICAgdGhpcy5sb2NhbFN0cmVhbSA9IG51bGw7XG4gICAgfVxuXG4gICAgaWYgKHRoaXMucmVtb3RlU3RyZWFtKSB7XG4gICAgICBmb3IgKGNvbnN0IHQgb2YgdGhpcy5yZW1vdGVTdHJlYW0uZ2V0VHJhY2tzKCkpIHtcbiAgICAgICAgdHJ5IHtcbiAgICAgICAgICB0LnN0b3AoKTtcbiAgICAgICAgfSBjYXRjaCB7XG4gICAgICAgICAgLy8gaWdub3JlXG4gICAgICAgIH1cbiAgICAgIH1cbiAgICAgIHRoaXMucmVtb3RlU3RyZWFtID0gbnVsbDtcbiAgICB9XG5cbiAgICBpZiAodGhpcy5yZW1vdGVBdWRpb0VsKSB7XG4gICAgICB0aGlzLnJlbW90ZUF1ZGlvRWwucGF1c2UoKTtcbiAgICAgIHRoaXMucmVtb3RlQXVkaW9FbC5zcmNPYmplY3QgPSBudWxsO1xuICAgICAgdGhpcy5yZW1vdGVBdWRpb0VsLnJlbW92ZSgpO1xuICAgICAgdGhpcy5yZW1vdGVBdWRpb0VsID0gbnVsbDtcbiAgICB9XG5cbiAgICBpZiAodGhpcy5wYykge1xuICAgICAgdHJ5IHtcbiAgICAgICAgdGhpcy5wYy5vbm5lZ290aWF0aW9ubmVlZGVkID0gbnVsbDtcbiAgICAgICAgdGhpcy5wYy5vbnRyYWNrID0gbnVsbDtcbiAgICAgICAgdGhpcy5wYy5vbmljZWNhbmRpZGF0ZSA9IG51bGw7XG4gICAgICAgIHRoaXMucGMub25pY2Vjb25uZWN0aW9uc3RhdGVjaGFuZ2UgPSBudWxsO1xuICAgICAgICB0aGlzLnBjLm9uY29ubmVjdGlvbnN0YXRlY2hhbmdlID0gbnVsbDtcbiAgICAgICAgdGhpcy5wYy5jbG9zZSgpO1xuICAgICAgfSBjYXRjaCB7XG4gICAgICAgIC8vIGlnbm9yZVxuICAgICAgfVxuICAgICAgdGhpcy5wYyA9IG51bGw7XG4gICAgfVxuXG4gICAgdGhpcy5sb2NhbEFuYWx5c2VyID0gbnVsbDtcbiAgICB0aGlzLnJlbW90ZUFuYWx5c2VyID0gbnVsbDtcbiAgICBpZiAodGhpcy5hdWRpb0N0eCkge1xuICAgICAgdGhpcy5hdWRpb0N0eC5jbG9zZSgpLmNhdGNoKCgpID0+IHt9KTtcbiAgICAgIHRoaXMuYXVkaW9DdHggPSBudWxsO1xuICAgIH1cblxuICAgIHRoaXMuZW1pdFN0YXRlKCk7XG4gIH1cbn1cbiIsICJpbXBvcnQgeyBsb2FkU3RhdGUsIHJlZ2lzdGVyQXV0b1NhdmUsIHNhdmVTdGF0ZSB9IGZyb20gJ0BwaWxsb3dmb3J0L3dlYi1raXQvcGxhdGZvcm0nO1xuaW1wb3J0IHsgY29tcHV0ZUFpU2hvdCwgQWlTaG90UGxhbiB9IGZyb20gJy4vYWknO1xuaW1wb3J0IHsgQ2Fycm9tQXVkaW8gfSBmcm9tICcuL2F1ZGlvJztcbmltcG9ydCB7XG4gIENPSU5fU0VUX0NBVEFMT0csXG4gIFNUUklLRVJfQ0FUQUxPRyxcbiAgZ2V0Q29pblNldERlZixcbiAgZ2V0U3RyaWtlckRlZixcbn0gZnJvbSAnLi9jb3NtZXRpY3MnO1xuaW1wb3J0IHtcbiAgY3JlYXRlRnJlc2hQcm9maWxlLFxuICBlc2NhcGVIdG1sLFxuICBnZW5lcmF0ZVVuaXF1ZUFjY291bnRJZCxcbiAgZ2VuZXJhdGVVbmlxdWVUYWcsXG4gIGdldEZyaWVuZFRhZyxcbiAgc29ydEZyaWVuZHNCeVN0YXR1cyxcbn0gZnJvbSAnLi9mcmllbmRzJztcbmltcG9ydCB7IENhcnJvbU5ldHdvcmtDbGllbnQsIFNob3RQYWNrZXQsIFN0YXRlU3luY1BhY2tldCwgVXNlclNlYXJjaFJlc3VsdCB9IGZyb20gJy4vbmV0d29yayc7XG5pbXBvcnQge1xuICBDYXJyb21QaHlzaWNzV29ybGQsXG4gIERFRkFVTFRfUEhZU0lDU19DT05GSUcsXG4gIGFyZVBpZWNlc01vdmluZyxcbiAgZmluZExlZ2FsU3RyaWtlclgsXG4gIGlzU3RyaWtlclBsYWNlbWVudFZhbGlkLFxufSBmcm9tICcuL3BoeXNpY3MnO1xuaW1wb3J0IHsgQ2Fycm9tUmVuZGVyZXIgfSBmcm9tICcuL3JlbmRlcmVyJztcbmltcG9ydCB7IGNyZWF0ZUluaXRpYWxSdWxlc1N0YXRlLCBldmFsdWF0ZVNob3QgfSBmcm9tICcuL3J1bGVzJztcbmltcG9ydCB7XG4gIEFpbVN0YXRlLFxuICBDb2luU2V0SWQsXG4gIEZyaWVuZEVudHJ5LFxuICBGcmllbmRSZXF1ZXN0LFxuICBHYW1lTW9kZSxcbiAgR2FtZVNjcmVlbixcbiAgTWF0Y2hJbnZpdGUsXG4gIE1hdGNoVHlwZSxcbiAgT3Bwb25lbnRJbmZvLFxuICBQaWVjZUtpbmQsXG4gIFBsYXllcklkLFxuICBQbGF5ZXJQcm9maWxlLFxuICBSdWxlc1N0YXRlLFxuICBTYXZlZFNldHRpbmdzLFxuICBTdHJpa2VyU2tpbixcbiAgVWlTY3JlZW4sXG59IGZyb20gJy4vdHlwZXMnO1xuaW1wb3J0IHsgQ2Fycm9tVm9pY2VDaGF0LCBWb2ljZVN0YXRlU25hcHNob3QgfSBmcm9tICcuL3ZvaWNlJztcblxuY29uc3QgU1RPUkFHRV9LRVkgPSAnY2Fycm9tX2R1b192Myc7XG5cbmZ1bmN0aW9uIGNyZWF0ZURlZmF1bHRTZXR0aW5ncygpOiBTYXZlZFNldHRpbmdzIHtcbiAgcmV0dXJuIHtcbiAgICBhaW1HdWlkZTogdHJ1ZSxcbiAgICBzZnhNdXRlZDogZmFsc2UsXG4gICAgbXVzaWNFbmFibGVkOiB0cnVlLFxuICAgIG11c2ljVm9sdW1lOiAwLjY1LFxuICAgIGxhc3RNb2RlOiAnY2xhc3NpYycsXG4gICAgcDFXaW5zOiAwLFxuICAgIHAyV2luczogMCxcbiAgICBiZXN0RnJlZXN0eWxlOiAwLFxuICAgIHdzU2VydmVyVXJsOiAnJyxcbiAgICBwcm9maWxlOiBjcmVhdGVGcmVzaFByb2ZpbGUoKSxcbiAgICBmcmllbmRzOiBbXSxcbiAgICBmcmllbmRSZXF1ZXN0czogW10sXG4gIH07XG59XG5cbmZ1bmN0aW9uIGdldExlYWd1ZU5hbWUodHJvcGhpZXM6IG51bWJlcik6IHN0cmluZyB7XG4gIGlmICh0cm9waGllcyA+PSAyMjAwKSByZXR1cm4gJ1NBS1VSQSBNQVNURVInO1xuICBpZiAodHJvcGhpZXMgPj0gMTcwMCkgcmV0dXJuICdHUkFORCBMRUFHVUUgSSc7XG4gIGlmICh0cm9waGllcyA+PSAxMjAwKSByZXR1cm4gJ1BSTyBMRUFHVUUgSUlJJztcbiAgaWYgKHRyb3BoaWVzID49IDYwMCkgcmV0dXJuICdTSUxWRVIgTEVBR1VFIElJJztcbiAgaWYgKHRyb3BoaWVzID49IDIwMCkgcmV0dXJuICdCUk9OWkUgTEVBR1VFIEknO1xuICByZXR1cm4gJ1JPT0tJRSBMRUFHVUUnO1xufVxuXG5mdW5jdGlvbiBnZXRNYXRjaFN0YWtlKG1hdGNoVHlwZTogTWF0Y2hUeXBlKTogbnVtYmVyIHtcbiAgaWYgKG1hdGNoVHlwZSA9PT0gJ29ubGluZScpIHJldHVybiA1MDA7XG4gIGlmIChtYXRjaFR5cGUgPT09ICdmcmllbmRzJykgcmV0dXJuIDUwMDtcbiAgaWYgKG1hdGNoVHlwZSA9PT0gJ2FpJykgcmV0dXJuIDI1MDtcbiAgcmV0dXJuIDA7XG59XG5cbmZ1bmN0aW9uIGZvcm1hdE51bShuOiBudW1iZXIpOiBzdHJpbmcge1xuICByZXR1cm4gbi50b0xvY2FsZVN0cmluZygnZW4tVVMnKTtcbn1cblxuY2xhc3MgQ2Fycm9tRHVvR2FtZSB7XG4gIHByaXZhdGUgd29ybGQ6IENhcnJvbVBoeXNpY3NXb3JsZDtcbiAgcHJpdmF0ZSBwcmV2aWV3V29ybGQ6IENhcnJvbVBoeXNpY3NXb3JsZDtcbiAgcHJpdmF0ZSByZW5kZXJlcjogQ2Fycm9tUmVuZGVyZXI7XG4gIHByaXZhdGUgcHJldmlld1JlbmRlcmVyOiBDYXJyb21SZW5kZXJlcjtcbiAgcHJpdmF0ZSBhdWRpbzogQ2Fycm9tQXVkaW87XG4gIHByaXZhdGUgbmV0OiBDYXJyb21OZXR3b3JrQ2xpZW50O1xuICBwcml2YXRlIHZvaWNlOiBDYXJyb21Wb2ljZUNoYXQ7XG4gIHByaXZhdGUgcnVsZXM6IFJ1bGVzU3RhdGU7XG4gIHByaXZhdGUgc2V0dGluZ3M6IFNhdmVkU2V0dGluZ3MgPSBjcmVhdGVEZWZhdWx0U2V0dGluZ3MoKTtcblxuICBwcml2YXRlIHVpU2NyZWVuOiBVaVNjcmVlbiA9ICd0aXRsZSc7XG4gIHByaXZhdGUgc2VsZWN0ZWRNb2RlOiBHYW1lTW9kZSA9ICdjbGFzc2ljJztcbiAgcHJpdmF0ZSBtYXRjaFR5cGU6IE1hdGNoVHlwZSA9ICdsb2NhbCc7XG4gIHByaXZhdGUgcGhhc2U6ICdhaW1pbmcnIHwgJ21vdmluZycgfCAnc2V0dGxpbmcnID0gJ2FpbWluZyc7XG4gIHByaXZhdGUgcGF1c2VkID0gZmFsc2U7XG5cbiAgLy8gU2hvcCBVSSBzdGF0ZVxuICBwcml2YXRlIHNob3BUYWI6ICdzdHJpa2VycycgfCAnY29pbnMnID0gJ3N0cmlrZXJzJztcbiAgcHJpdmF0ZSBzaG9wUHJldmlld1N0cmlrZXI6IFN0cmlrZXJTa2luID0gJ3Nha3VyYS1wZWFybCc7XG4gIHByaXZhdGUgc2hvcFByZXZpZXdDb2luU2V0OiBDb2luU2V0SWQgPSAnc2FrdXJhLWJsb3Nzb20nO1xuICBwcml2YXRlIHNob3BGZWVkYmFjazogeyB0ZXh0OiBzdHJpbmc7IHRvbmU6ICcnIHwgJ29rJyB8ICdlcnInIH0gPSB7IHRleHQ6ICcnLCB0b25lOiAnJyB9O1xuXG4gIC8vIEZyaWVuZHMgTGlzdCBVSSBzdGF0ZSAocmVhbCB1c2VycyBvbmx5KVxuICBwcml2YXRlIGZyaWVuZHNUYWI6ICdmcmllbmRzJyB8ICdyZXF1ZXN0cycgfCAnYWRkJyA9ICdmcmllbmRzJztcbiAgcHJpdmF0ZSBmcmllbmRzU2VhcmNoUXVlcnkgPSAnJztcbiAgcHJpdmF0ZSB1c2VyU2VhcmNoUXVlcnkgPSAnJztcbiAgcHJpdmF0ZSB1c2VyU2VhcmNoUmVzdWx0czogVXNlclNlYXJjaFJlc3VsdFtdID0gW107XG4gIHByaXZhdGUgZnJpZW5kc0ZlZWRiYWNrOiB7IHRleHQ6IHN0cmluZzsgdG9uZTogJycgfCAnb2snIHwgJ2VycicgfSA9IHsgdGV4dDogJycsIHRvbmU6ICcnIH07XG5cbiAgcHJpdmF0ZSBhY2N1bXVsYXRvciA9IDA7XG4gIHByaXZhdGUgc2V0dGxlVGltZXIgPSAwO1xuICBwcml2YXRlIGxhc3RSYWZUaW1lID0gMDtcbiAgcHJpdmF0ZSBwb2NrZXRlZFRoaXNTaG90OiBQaWVjZUtpbmRbXSA9IFtdO1xuICBwcml2YXRlIHR1cm5TZXEgPSAwO1xuXG4gIC8vIE9ubGluZSAvIEFJIHR1cm4gdGltZXIgJiBBSSBzdGF0ZVxuICBwcml2YXRlIHR1cm5UaW1lciA9IDE1O1xuICBwcml2YXRlIHJlYWRvbmx5IHR1cm5EdXJhdGlvbiA9IDE1O1xuICBwcml2YXRlIGFpUGVuZGluZ1BsYW46IEFpU2hvdFBsYW4gfCBudWxsID0gbnVsbDtcbiAgcHJpdmF0ZSBhaVRoaW5rVGltZXIgPSAwO1xuICBwcml2YXRlIGFpU2xpZGVTdGFydFggPSAwLjU7XG4gIHByaXZhdGUgYWlTbGlkZVByb2dyZXNzID0gMDtcbiAgcHJpdmF0ZSBtbUNvdW50ZG93biA9IDA7XG4gIHByaXZhdGUgbW1Gb3VuZFBlbmRpbmcgPSBmYWxzZTtcbiAgcHJpdmF0ZSBvcHBvbmVudEluZm86IE9wcG9uZW50SW5mbyA9IHtcbiAgICBuYW1lOiAnUExBWUVSIDInLFxuICAgIGF2YXRhcjogJ2Fzc2V0cy9hdmF0YXJfZ2lybC5wbmcnLFxuICAgIGxldmVsOiAyMixcbiAgICBpc0JvdDogZmFsc2UsXG4gIH07XG5cbiAgLy8gRGlyZWN0IHN0cmlrZXIgdG91Y2gtYW5kLWRyYWcgc3RhdGUgKG5vIGJvdHRvbSBzbGlkZXIhKVxuICBwcml2YXRlIGFpbTogQWltU3RhdGUgPSB7XG4gICAgZHJhZ2dpbmc6IGZhbHNlLFxuICAgIHB1bGxYOiAwLjUsXG4gICAgcHVsbFk6IDAuODI4LFxuICAgIGFuZ2xlOiAtTWF0aC5QSSAvIDIsXG4gICAgcG93ZXI6IDAsXG4gICAgdmFsaWQ6IGZhbHNlLFxuICB9O1xuICBwcml2YXRlIGRyYWdNb2RlOiAnbm9uZScgfCAncGVuZGluZycgfCAnYWltJyB8ICdzbGlkZScgPSAnbm9uZSc7XG4gIHByaXZhdGUgZHJhZ1N0YXJ0Qm9hcmQgPSB7IHg6IDAsIHk6IDAgfTtcbiAgcHJpdmF0ZSBhY3RpdmVQb2ludGVySWQ6IG51bWJlciB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIGxhc3RTdHJpa2VyU2VuZE1zID0gMDtcblxuICBwcml2YXRlIGJhbm5lclRpbWVvdXQ6IG51bWJlciB8IG51bGwgPSBudWxsO1xuICBwcml2YXRlIGNoYXRUaW1lb3V0czogUmVjb3JkPFBsYXllcklkLCBudW1iZXIgfCBudWxsPiA9IHsgMTogbnVsbCwgMjogbnVsbCB9O1xuXG4gIC8vIERPTSBFbGVtZW50c1xuICBwcml2YXRlIGNhbnZhczogSFRNTENhbnZhc0VsZW1lbnQ7XG4gIHByaXZhdGUgcHJldmlld0NhbnZhczogSFRNTENhbnZhc0VsZW1lbnQ7XG4gIHByaXZhdGUgc3RhZ2U6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGhvbWVTY3JlZW46IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIG1tU2NyZWVuOiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSBmcmllbmRzU2NyZWVuOiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSBmcmllbmRzTGlzdFNjcmVlbjogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgZ2FtZW92ZXJTY3JlZW46IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGV2ZW50QmFubmVyOiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSBwcmFjdGljZUJhcjogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgY2hhdERyYXdlcjogSFRNTEVsZW1lbnQ7XG4gIHByaXZhdGUgaW5mb01vZGFsOiBIVE1MRWxlbWVudDtcbiAgcHJpdmF0ZSBtb2RhbENhcmQ6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIGxlYXZlTW9kYWw6IEhUTUxFbGVtZW50O1xuICBwcml2YXRlIHBvd2VyRmlsbDogSFRNTEVsZW1lbnQ7XG5cbiAgY29uc3RydWN0b3IoKSB7XG4gICAgdGhpcy5jYW52YXMgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZ2FtZS1jYW52YXMnKSBhcyBIVE1MQ2FudmFzRWxlbWVudDtcbiAgICB0aGlzLnByZXZpZXdDYW52YXMgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncHJldmlldy1jYW52YXMnKSBhcyBIVE1MQ2FudmFzRWxlbWVudDtcbiAgICB0aGlzLnN0YWdlID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2JvYXJkLXN0YWdlJykgYXMgSFRNTEVsZW1lbnQ7XG4gICAgdGhpcy5ob21lU2NyZWVuID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2hvbWUtc2NyZWVuJykgYXMgSFRNTEVsZW1lbnQ7XG4gICAgdGhpcy5tbVNjcmVlbiA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdtYXRjaG1ha2luZy1zY3JlZW4nKSBhcyBIVE1MRWxlbWVudDtcbiAgICB0aGlzLmZyaWVuZHNTY3JlZW4gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZnJpZW5kcy1zY3JlZW4nKSBhcyBIVE1MRWxlbWVudDtcbiAgICB0aGlzLmZyaWVuZHNMaXN0U2NyZWVuID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZyaWVuZHMtbGlzdC1zY3JlZW4nKSBhcyBIVE1MRWxlbWVudDtcbiAgICB0aGlzLmdhbWVvdmVyU2NyZWVuID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2dhbWVvdmVyLXNjcmVlbicpIGFzIEhUTUxFbGVtZW50O1xuICAgIHRoaXMuZXZlbnRCYW5uZXIgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZXZlbnQtYmFubmVyJykgYXMgSFRNTEVsZW1lbnQ7XG4gICAgdGhpcy5wcmFjdGljZUJhciA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdwcmFjdGljZS1iYXInKSBhcyBIVE1MRWxlbWVudDtcbiAgICB0aGlzLmNoYXREcmF3ZXIgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnY2hhdC1kcmF3ZXInKSBhcyBIVE1MRWxlbWVudDtcbiAgICB0aGlzLmluZm9Nb2RhbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdpbmZvLW1vZGFsJykgYXMgSFRNTEVsZW1lbnQ7XG4gICAgdGhpcy5tb2RhbENhcmQgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbW9kYWwtY2FyZCcpIGFzIEhUTUxFbGVtZW50O1xuICAgIHRoaXMubGVhdmVNb2RhbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdsZWF2ZS1tYXRjaC1tb2RhbCcpIGFzIEhUTUxFbGVtZW50O1xuICAgIHRoaXMucG93ZXJGaWxsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3Bvd2VyLWZpbGwnKSBhcyBIVE1MRWxlbWVudDtcblxuICAgIHRoaXMud29ybGQgPSBuZXcgQ2Fycm9tUGh5c2ljc1dvcmxkKERFRkFVTFRfUEhZU0lDU19DT05GSUcpO1xuICAgIHRoaXMucHJldmlld1dvcmxkID0gbmV3IENhcnJvbVBoeXNpY3NXb3JsZChERUZBVUxUX1BIWVNJQ1NfQ09ORklHKTtcbiAgICB0aGlzLnJlbmRlcmVyID0gbmV3IENhcnJvbVJlbmRlcmVyKHRoaXMuY2FudmFzKTtcbiAgICB0aGlzLnByZXZpZXdSZW5kZXJlciA9IG5ldyBDYXJyb21SZW5kZXJlcih0aGlzLnByZXZpZXdDYW52YXMpO1xuICAgIHRoaXMuYXVkaW8gPSBuZXcgQ2Fycm9tQXVkaW8oe1xuICAgICAgc2Z4TXV0ZWQ6IHRoaXMuc2V0dGluZ3Muc2Z4TXV0ZWQsXG4gICAgICBtdXNpY0VuYWJsZWQ6IHRoaXMuc2V0dGluZ3MubXVzaWNFbmFibGVkLFxuICAgICAgbXVzaWNWb2x1bWU6IHRoaXMuc2V0dGluZ3MubXVzaWNWb2x1bWUsXG4gICAgfSk7XG4gICAgdGhpcy5ydWxlcyA9IGNyZWF0ZUluaXRpYWxSdWxlc1N0YXRlKCdjbGFzc2ljJyk7XG5cbiAgICB0aGlzLndvcmxkLnJlc2V0UmFjaygpO1xuICAgIHRoaXMucHJldmlld1dvcmxkLnJlc2V0UmFjaygpO1xuXG4gICAgdGhpcy52b2ljZSA9IG5ldyBDYXJyb21Wb2ljZUNoYXQoe1xuICAgICAgc2VuZFNpZ25hbDogKHBheWxvYWQpID0+IHtcbiAgICAgICAgdGhpcy5uZXQuc2VuZFZvaWNlU2lnbmFsKHBheWxvYWQpO1xuICAgICAgfSxcbiAgICAgIG9uU3RhdGVDaGFuZ2U6IChzbmFwKSA9PiB7XG4gICAgICAgIHRoaXMudXBkYXRlVm9pY2VVSShzbmFwKTtcbiAgICAgIH0sXG4gICAgICBvblRvYXN0OiAobXNnLCBpc0VycikgPT4ge1xuICAgICAgICBpZiAodGhpcy51aVNjcmVlbiA9PT0gJ3BsYXlpbmcnKSB7XG4gICAgICAgICAgdGhpcy5zaG93QmFubmVyKG1zZywgaXNFcnIgPyAnZm91bCcgOiAnaW5mbycpO1xuICAgICAgICB9IGVsc2UgaWYgKHRoaXMudWlTY3JlZW4gPT09ICdmcmllbmRzJykge1xuICAgICAgICAgIHRoaXMuc2V0VGV4dCgnZnItc3RhdHVzJywgbXNnKTtcbiAgICAgICAgfSBlbHNlIHtcbiAgICAgICAgICB0aGlzLnNob3dTb2NpYWxUb2FzdChpc0VyciA/ICdWb2ljZSBOb3RpY2UnIDogJ1ZvaWNlIENoYXQnLCBtc2cpO1xuICAgICAgICB9XG4gICAgICB9LFxuICAgIH0pO1xuXG4gICAgdGhpcy5uZXQgPSBuZXcgQ2Fycm9tTmV0d29ya0NsaWVudCh7XG4gICAgICBvblN0YXR1czogKG1zZykgPT4ge1xuICAgICAgICB0aGlzLnNldFRleHQoJ21tLXN0YXR1cycsIG1zZyk7XG4gICAgICAgIHRoaXMuc2V0VGV4dCgnZnItc3RhdHVzJywgbXNnKTtcbiAgICAgIH0sXG4gICAgICBvbkNvbm5lY3Rpb25DaGFuZ2U6IChtb2RlKSA9PiB7XG4gICAgICAgIHRoaXMudXBkYXRlQ29ubmVjdGlvblBpbGxzKG1vZGUpO1xuICAgICAgfSxcbiAgICAgIG9uUm9vbUNyZWF0ZWQ6IChjb2RlKSA9PiB7XG4gICAgICAgIHRoaXMuc2V0VGV4dCgnZnItcm9vbS1jb2RlJywgY29kZSk7XG4gICAgICAgIHRoaXMudXBkYXRlRnJpZW5kc0xvYmJ5VUkoKTtcbiAgICAgIH0sXG4gICAgICBvblJvb21Kb2luZWQ6IChjb2RlLCBsb2NhbFBsYXllciwgb3BwKSA9PiB7XG4gICAgICAgIHRoaXMub3Bwb25lbnRJbmZvID0gb3BwO1xuICAgICAgICB0aGlzLnNldFRleHQoJ2ZyLXJvb20tY29kZScsIGNvZGUpO1xuICAgICAgICB0aGlzLnNldFRleHQoJ2ZyLXN0YXR1cycsIGAke29wcC5uYW1lfSBqb2luZWQhIEJvdGggdGFwIFJFQURZIHRvIHN0YXJ0LmApO1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDaGF0UG9wKCk7XG4gICAgICAgIHRoaXMudm9pY2Uuc2V0U2Vzc2lvbkFjdGl2ZSh0cnVlLCBsb2NhbFBsYXllciA9PT0gMSk7XG4gICAgICAgIHRoaXMudXBkYXRlRnJpZW5kc0xvYmJ5VUkoKTtcbiAgICAgIH0sXG4gICAgICBvblJvb21FcnJvcjogKG1zZykgPT4ge1xuICAgICAgICB0aGlzLnNldFRleHQoJ2ZyLXN0YXR1cycsIG1zZyk7XG4gICAgICAgIHRoaXMudXBkYXRlRnJpZW5kc0xvYmJ5VUkoKTtcbiAgICAgIH0sXG4gICAgICBvbk9wcG9uZW50UmVhZHk6IChyZWFkeSkgPT4ge1xuICAgICAgICB0aGlzLnNldFRleHQoJ2ZyLXAyLXJlYWR5JywgcmVhZHkgPyAnUkVBRFkhJyA6ICdOT1QgUkVBRFknKTtcbiAgICAgIH0sXG4gICAgICBvbk1hdGNoRm91bmQ6IChsb2NhbFBsYXllciwgb3BwLCBtb2RlLCBpc0JvdCkgPT4ge1xuICAgICAgICB0aGlzLm9wcG9uZW50SW5mbyA9IG9wcDtcbiAgICAgICAgdGhpcy5zZWxlY3RlZE1vZGUgPSBtb2RlO1xuICAgICAgICB0aGlzLm1tRm91bmRQZW5kaW5nID0gdHJ1ZTtcbiAgICAgICAgdGhpcy5tbUNvdW50ZG93biA9IDAuMjtcbiAgICAgICAgdGhpcy5hdWRpby5wbGF5Q2hhdFBvcCgpO1xuICAgICAgICBpZiAoIWlzQm90KSB7XG4gICAgICAgICAgdGhpcy52b2ljZS5zZXRTZXNzaW9uQWN0aXZlKHRydWUsIGxvY2FsUGxheWVyID09PSAxKTtcbiAgICAgICAgfSBlbHNlIHtcbiAgICAgICAgICB0aGlzLnZvaWNlLnN0b3AoKTtcbiAgICAgICAgfVxuICAgICAgICB0aGlzLnJlbmRlck1hdGNobWFraW5nRm91bmQob3BwLCBpc0JvdCk7XG4gICAgICB9LFxuICAgICAgb25SZW1vdGVTdHJpa2VyTW92ZTogKHgpID0+IHtcbiAgICAgICAgaWYgKHRoaXMudWlTY3JlZW4gPT09ICdwbGF5aW5nJyAmJiB0aGlzLnBoYXNlID09PSAnYWltaW5nJyAmJiAhdGhpcy5jYW5Mb2NhbFBsYXllckFjdCgpKSB7XG4gICAgICAgICAgdGhpcy5zZXRTdHJpa2VyUG9zaXRpb24oeCwgZmFsc2UpO1xuICAgICAgICB9XG4gICAgICB9LFxuICAgICAgb25SZW1vdGVTaG90OiAoc2hvdCkgPT4ge1xuICAgICAgICB0aGlzLmFwcGx5UmVtb3RlU2hvdChzaG90KTtcbiAgICAgIH0sXG4gICAgICBvblN0YXRlU3luYzogKHN5bmMpID0+IHtcbiAgICAgICAgdGhpcy5hcHBseVN0YXRlU3luYyhzeW5jKTtcbiAgICAgIH0sXG4gICAgICBvbkNoYXQ6IChzZW5kZXIsIHRleHQpID0+IHtcbiAgICAgICAgaWYgKHRoaXMubmV0Lm9wcG9uZW50SXNCb3QpIHJldHVybjtcbiAgICAgICAgdGhpcy5zaG93Q2hhdEJ1YmJsZShzZW5kZXIsIHRleHQpO1xuICAgICAgfSxcbiAgICAgIG9uVm9pY2VTaWduYWw6IChwYXlsb2FkKSA9PiB7XG4gICAgICAgIHRoaXMudm9pY2UuaGFuZGxlU2lnbmFsKHBheWxvYWQpO1xuICAgICAgfSxcbiAgICAgIG9uUmVtYXRjaFJlcXVlc3Q6ICgpID0+IHtcbiAgICAgICAgdGhpcy5zaG93QmFubmVyKGAke3RoaXMub3Bwb25lbnRJbmZvLm5hbWV9IHdhbnRzIGEgUmVtYXRjaCFgLCAnZ29sZCcpO1xuICAgICAgICBjb25zdCBidG4gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXJlbWF0Y2gnKTtcbiAgICAgICAgaWYgKGJ0bikgYnRuLnRleHRDb250ZW50ID0gJ1x1MjcxMyBBQ0NFUFQgUkVNQVRDSCc7XG4gICAgICB9LFxuICAgICAgb25SZW1hdGNoU3RhcnQ6ICgpID0+IHtcbiAgICAgICAgdGhpcy5zdGFydE1hdGNoKHRoaXMuc2VsZWN0ZWRNb2RlLCB0aGlzLm1hdGNoVHlwZSk7XG4gICAgICB9LFxuICAgICAgb25PcHBvbmVudExlZnQ6ICgpID0+IHtcbiAgICAgICAgdGhpcy52b2ljZS5zdG9wKCk7XG4gICAgICAgIGlmICh0aGlzLnVpU2NyZWVuID09PSAncGxheWluZycpIHtcbiAgICAgICAgICB0aGlzLnNob3dCYW5uZXIoJ09wcG9uZW50IGRpc2Nvbm5lY3RlZCBcdTIwMTQgY29udGludWluZyB2cyBBSSEnLCAnZm91bCcpO1xuICAgICAgICAgIHRoaXMubmV0Lm9wcG9uZW50SXNCb3QgPSB0cnVlO1xuICAgICAgICAgIHRoaXMub3Bwb25lbnRJbmZvLmlzQm90ID0gdHJ1ZTtcbiAgICAgICAgICB0aGlzLnVwZGF0ZVZvaWNlVUkodGhpcy52b2ljZS5nZXRTbmFwc2hvdCgpKTtcbiAgICAgICAgICB0aGlzLnNjaGVkdWxlQWlJZk5lZWRlZCgpO1xuICAgICAgICB9IGVsc2UgaWYgKHRoaXMudWlTY3JlZW4gPT09ICdmcmllbmRzJykge1xuICAgICAgICAgIHRoaXMuc2V0VGV4dCgnZnItc3RhdHVzJywgJ0ZyaWVuZCBsZWZ0IHRoZSByb29tLicpO1xuICAgICAgICAgIHRoaXMudXBkYXRlRnJpZW5kc0xvYmJ5VUkoKTtcbiAgICAgICAgfVxuICAgICAgfSxcbiAgICAgIC8vIFJlYWwtdGltZSBzb2NpYWwgc3luYyAmIG5vdGlmaWNhdGlvbnNcbiAgICAgIG9uU29jaWFsU3luYzogKGZyaWVuZHMsIHJlcXVlc3RzKSA9PiB7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MuZnJpZW5kcyA9IGZyaWVuZHM7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MuZnJpZW5kUmVxdWVzdHMgPSByZXF1ZXN0cztcbiAgICAgICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICAgICAgdGhpcy51cGRhdGVGcmllbmRzQmFkZ2UoKTtcbiAgICAgICAgaWYgKHRoaXMudWlTY3JlZW4gPT09ICdmcmllbmRzLWxpc3QnKSB7XG4gICAgICAgICAgdGhpcy5yZW5kZXJGcmllbmRzTGlzdFNjcmVlbigpO1xuICAgICAgICB9XG4gICAgICB9LFxuICAgICAgb25QcmVzZW5jZVVwZGF0ZTogKGZyaWVuZCkgPT4ge1xuICAgICAgICBjb25zdCBpZHggPSB0aGlzLnNldHRpbmdzLmZyaWVuZHMuZmluZEluZGV4KChmKSA9PiBmLmlkID09PSBmcmllbmQuaWQpO1xuICAgICAgICBpZiAoaWR4ID49IDApIHtcbiAgICAgICAgICB0aGlzLnNldHRpbmdzLmZyaWVuZHNbaWR4XSA9IHsgLi4udGhpcy5zZXR0aW5ncy5mcmllbmRzW2lkeF0sIC4uLmZyaWVuZCB9O1xuICAgICAgICAgIGlmICh0aGlzLnVpU2NyZWVuID09PSAnZnJpZW5kcy1saXN0JyAmJiB0aGlzLmZyaWVuZHNUYWIgPT09ICdmcmllbmRzJykge1xuICAgICAgICAgICAgdGhpcy5yZW5kZXJGcmllbmRzTGlzdFNjcmVlbigpO1xuICAgICAgICAgIH1cbiAgICAgICAgfVxuICAgICAgfSxcbiAgICAgIG9uU2VhcmNoUmVzdWx0czogKHF1ZXJ5LCB1c2VycykgPT4ge1xuICAgICAgICB0aGlzLnVzZXJTZWFyY2hRdWVyeSA9IHF1ZXJ5O1xuICAgICAgICB0aGlzLnVzZXJTZWFyY2hSZXN1bHRzID0gdXNlcnM7XG4gICAgICAgIGlmICh1c2Vycy5sZW5ndGggPT09IDAgJiYgcXVlcnkubGVuZ3RoID49IDIpIHtcbiAgICAgICAgICB0aGlzLmZyaWVuZHNGZWVkYmFjayA9IHtcbiAgICAgICAgICAgIHRleHQ6IGBObyByZWFsIHBsYXllcnMgZm91bmQgZm9yIFwiJHtxdWVyeX1cIi4gQXNrIHlvdXIgZnJpZW5kIGZvciB0aGVpciBleGFjdCBOYW1lI1RhZyFgLFxuICAgICAgICAgICAgdG9uZTogJycsXG4gICAgICAgICAgfTtcbiAgICAgICAgfSBlbHNlIHtcbiAgICAgICAgICB0aGlzLmZyaWVuZHNGZWVkYmFjayA9IHsgdGV4dDogJycsIHRvbmU6ICcnIH07XG4gICAgICAgIH1cbiAgICAgICAgaWYgKHRoaXMudWlTY3JlZW4gPT09ICdmcmllbmRzLWxpc3QnICYmIHRoaXMuZnJpZW5kc1RhYiA9PT0gJ2FkZCcpIHtcbiAgICAgICAgICB0aGlzLnJlbmRlckZyaWVuZHNMaXN0U2NyZWVuKCk7XG4gICAgICAgIH1cbiAgICAgIH0sXG4gICAgICBvbkZyaWVuZFJlcXVlc3RSZWNlaXZlZDogKHJlcSkgPT4ge1xuICAgICAgICBjb25zdCBleGlzdHMgPSB0aGlzLnNldHRpbmdzLmZyaWVuZFJlcXVlc3RzLnNvbWUoXG4gICAgICAgICAgKHIpID0+IHIuZnJvbUlkID09PSByZXEuZnJvbUlkIHx8IHIuaWQgPT09IHJlcS5pZFxuICAgICAgICApO1xuICAgICAgICBpZiAoIWV4aXN0cykge1xuICAgICAgICAgIHRoaXMuc2V0dGluZ3MuZnJpZW5kUmVxdWVzdHMudW5zaGlmdChyZXEpO1xuICAgICAgICAgIHRoaXMucGVyc2lzdFNldHRpbmdzKCk7XG4gICAgICAgIH1cbiAgICAgICAgdGhpcy5hdWRpby5wbGF5Q2hhdFBvcCgpO1xuICAgICAgICB0aGlzLnVwZGF0ZUZyaWVuZHNCYWRnZSgpO1xuICAgICAgICBpZiAodGhpcy51aVNjcmVlbiA9PT0gJ2ZyaWVuZHMtbGlzdCcpIHtcbiAgICAgICAgICB0aGlzLnJlbmRlckZyaWVuZHNMaXN0U2NyZWVuKCk7XG4gICAgICAgIH1cbiAgICAgICAgdGhpcy5zaG93U29jaWFsVG9hc3QoXG4gICAgICAgICAgJ05ldyBGcmllbmQgUmVxdWVzdCEnLFxuICAgICAgICAgIGAke3JlcS5uYW1lfSB3YW50cyB0byBiZSBmcmllbmRzLmAsXG4gICAgICAgICAgW1xuICAgICAgICAgICAge1xuICAgICAgICAgICAgICBsYWJlbDogJ1ZJRVcnLFxuICAgICAgICAgICAgICBwcmltYXJ5OiB0cnVlLFxuICAgICAgICAgICAgICBvbkNsaWNrOiAoKSA9PiB7XG4gICAgICAgICAgICAgICAgdGhpcy5mcmllbmRzVGFiID0gJ3JlcXVlc3RzJztcbiAgICAgICAgICAgICAgICB0aGlzLnNob3dTY3JlZW4oJ2ZyaWVuZHMtbGlzdCcpO1xuICAgICAgICAgICAgICAgIHRoaXMucmVuZGVyRnJpZW5kc0xpc3RTY3JlZW4oKTtcbiAgICAgICAgICAgICAgfSxcbiAgICAgICAgICAgIH0sXG4gICAgICAgICAgXVxuICAgICAgICApO1xuICAgICAgfSxcbiAgICAgIG9uRnJpZW5kUmVxdWVzdFNlbnQ6ICh0YXJnZXROYW1lLCBhdXRvQWNjZXB0ZWQpID0+IHtcbiAgICAgICAgdGhpcy5hdWRpby5wbGF5VmljdG9yeSgpO1xuICAgICAgICB0aGlzLmZyaWVuZHNGZWVkYmFjayA9IHtcbiAgICAgICAgICB0ZXh0OiBhdXRvQWNjZXB0ZWRcbiAgICAgICAgICAgID8gYCR7dGFyZ2V0TmFtZX0gaXMgbm93IHlvdXIgZnJpZW5kIWBcbiAgICAgICAgICAgIDogYEZyaWVuZCByZXF1ZXN0IHNlbnQgdG8gJHt0YXJnZXROYW1lfSFgLFxuICAgICAgICAgIHRvbmU6ICdvaycsXG4gICAgICAgIH07XG4gICAgICAgIGlmICh0aGlzLnVpU2NyZWVuID09PSAnZnJpZW5kcy1saXN0Jykge1xuICAgICAgICAgIHRoaXMucmVuZGVyRnJpZW5kc0xpc3RTY3JlZW4oKTtcbiAgICAgICAgfVxuICAgICAgfSxcbiAgICAgIG9uRnJpZW5kUmVxdWVzdEFjY2VwdGVkOiAoZnJpZW5kKSA9PiB7XG4gICAgICAgIGlmICghdGhpcy5zZXR0aW5ncy5mcmllbmRzLnNvbWUoKGYpID0+IGYuaWQgPT09IGZyaWVuZC5pZCkpIHtcbiAgICAgICAgICB0aGlzLnNldHRpbmdzLmZyaWVuZHMucHVzaChmcmllbmQpO1xuICAgICAgICAgIHRoaXMucGVyc2lzdFNldHRpbmdzKCk7XG4gICAgICAgIH1cbiAgICAgICAgdGhpcy5hdWRpby5wbGF5VmljdG9yeSgpO1xuICAgICAgICB0aGlzLnVwZGF0ZUZyaWVuZHNCYWRnZSgpO1xuICAgICAgICBpZiAodGhpcy51aVNjcmVlbiA9PT0gJ2ZyaWVuZHMtbGlzdCcpIHtcbiAgICAgICAgICB0aGlzLnJlbmRlckZyaWVuZHNMaXN0U2NyZWVuKCk7XG4gICAgICAgIH1cbiAgICAgICAgdGhpcy5zaG93U29jaWFsVG9hc3QoJ0ZyaWVuZCBSZXF1ZXN0IEFjY2VwdGVkIScsIGAke2ZyaWVuZC5uYW1lfSBpcyBub3cgaW4geW91ciBGcmllbmRzIGxpc3QuYCk7XG4gICAgICB9LFxuICAgICAgb25GcmllbmRFcnJvcjogKG1zZykgPT4ge1xuICAgICAgICB0aGlzLmZyaWVuZHNGZWVkYmFjayA9IHsgdGV4dDogbXNnLCB0b25lOiAnZXJyJyB9O1xuICAgICAgICBpZiAodGhpcy51aVNjcmVlbiA9PT0gJ2ZyaWVuZHMtbGlzdCcpIHtcbiAgICAgICAgICB0aGlzLnJlbmRlckZyaWVuZHNMaXN0U2NyZWVuKCk7XG4gICAgICAgIH1cbiAgICAgIH0sXG4gICAgICBvbkZyaWVuZEludml0ZVJlY2VpdmVkOiAoaW52aXRlKSA9PiB7XG4gICAgICAgIHRoaXMuaGFuZGxlSW5jb21pbmdNYXRjaEludml0ZShpbnZpdGUpO1xuICAgICAgfSxcbiAgICB9KTtcblxuICAgIHRoaXMuYmluZFVJKCk7XG4gICAgdGhpcy5iaW5kQ2FudmFzSW5wdXQoKTtcbiAgICB0aGlzLmhhbmRsZVJlc2l6ZSgpO1xuICAgIHdpbmRvdy5hZGRFdmVudExpc3RlbmVyKCdyZXNpemUnLCAoKSA9PiB0aGlzLmhhbmRsZVJlc2l6ZSgpKTtcbiAgICB3aW5kb3cuYWRkRXZlbnRMaXN0ZW5lcignYmVmb3JldW5sb2FkJywgKCkgPT4gdGhpcy52b2ljZS5zdG9wKCkpO1xuXG4gICAgdGhpcy51cGRhdGVQcm9maWxlVUkoKTtcbiAgICB0aGlzLnVwZGF0ZUZyaWVuZHNCYWRnZSgpO1xuICAgIHRoaXMudXBkYXRlQ29ubmVjdGlvblBpbGxzKHRoaXMubmV0LmdldENvbm5lY3Rpb25Nb2RlKCkpO1xuICAgIHRoaXMudXBkYXRlVm9pY2VVSSh0aGlzLnZvaWNlLmdldFNuYXBzaG90KCkpO1xuICAgIHRoaXMucmVnaXN0ZXJXaW5kb3dIYW5kbGUoKTtcbiAgICB0aGlzLmluaXRBc3luYygpO1xuXG4gICAgdGhpcy5sYXN0UmFmVGltZSA9IHBlcmZvcm1hbmNlLm5vdygpO1xuICAgIHJlcXVlc3RBbmltYXRpb25GcmFtZSgodCkgPT4gdGhpcy5sb29wKHQpKTtcbiAgfVxuXG4gIHByaXZhdGUgc2V0VGV4dChpZDogc3RyaW5nLCB2YWw6IHN0cmluZyk6IHZvaWQge1xuICAgIGNvbnN0IGVsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoaWQpO1xuICAgIGlmIChlbCkgZWwudGV4dENvbnRlbnQgPSB2YWw7XG4gIH1cblxuICBwcml2YXRlIHVwZGF0ZUNvbm5lY3Rpb25QaWxscyhtb2RlOiAnc2VydmVyJyB8ICdjb25uZWN0aW5nJyB8ICdsb2NhbC10YWInKTogdm9pZCB7XG4gICAgY29uc3QgbGFiZWwgPVxuICAgICAgbW9kZSA9PT0gJ3NlcnZlcidcbiAgICAgICAgPyAnXHVEODNEXHVERkUyIExpdmUgU2VydmVyIENvbm5lY3RlZCdcbiAgICAgICAgOiBtb2RlID09PSAnY29ubmVjdGluZydcbiAgICAgICAgICA/ICdcdUQ4M0RcdURGRTEgQ29ubmVjdGluZyB0byBTZXJ2ZXIuLi4nXG4gICAgICAgICAgOiAnXHVEODNEXHVERkUzIExvY2FsIFRhYiBSZWxheSBcdTIwMjIgVGFwIGZvciBTZXJ2ZXInO1xuICAgIGZvciAoY29uc3QgaWQgb2YgWydmci1jb25uLXBpbGwnLCAnZmwtY29ubi1waWxsJ10pIHtcbiAgICAgIGNvbnN0IGVsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoaWQpO1xuICAgICAgaWYgKCFlbCkgY29udGludWU7XG4gICAgICBlbC50ZXh0Q29udGVudCA9IGxhYmVsO1xuICAgICAgZWwuY2xhc3NOYW1lID0gYGNvbm4tcGlsbCAke21vZGUgPT09ICdzZXJ2ZXInID8gJ3NlcnZlcicgOiBtb2RlID09PSAnY29ubmVjdGluZycgPyAnY29ubmVjdGluZycgOiAnJ31gO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgc2hvd1NvY2lhbFRvYXN0KFxuICAgIHRpdGxlOiBzdHJpbmcsXG4gICAgbWVzc2FnZTogc3RyaW5nLFxuICAgIGFjdGlvbnM6IEFycmF5PHsgbGFiZWw6IHN0cmluZzsgcHJpbWFyeT86IGJvb2xlYW47IG9uQ2xpY2s6ICgpID0+IHZvaWQgfT4gPSBbXVxuICApOiB2b2lkIHtcbiAgICBjb25zdCBjb250YWluZXIgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnc29jaWFsLXRvYXN0LWxheWVyJyk7XG4gICAgaWYgKCFjb250YWluZXIpIHJldHVybjtcblxuICAgIGNvbnN0IHRvYXN0ID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7XG4gICAgdG9hc3QuY2xhc3NOYW1lID0gJ3NvY2lhbC10b2FzdCc7XG4gICAgdG9hc3QuaW5uZXJIVE1MID0gYFxuICAgICAgPGRpdiBjbGFzcz1cInNvY2lhbC10b2FzdC1jb3B5XCI+XG4gICAgICAgIDxzdHJvbmc+JHtlc2NhcGVIdG1sKHRpdGxlKX08L3N0cm9uZz5cbiAgICAgICAgPHNwYW4+JHtlc2NhcGVIdG1sKG1lc3NhZ2UpfTwvc3Bhbj5cbiAgICAgIDwvZGl2PlxuICAgICAgPGRpdiBjbGFzcz1cInNvY2lhbC10b2FzdC1hY3Rpb25zXCI+PC9kaXY+XG4gICAgYDtcbiAgICBjb25zdCBhY3Rpb25zRWwgPSB0b2FzdC5xdWVyeVNlbGVjdG9yKCcuc29jaWFsLXRvYXN0LWFjdGlvbnMnKSE7XG4gICAgY29uc3QgZGlzbWlzcyA9ICgpID0+IHtcbiAgICAgIHRvYXN0LnJlbW92ZSgpO1xuICAgIH07XG5cbiAgICBmb3IgKGNvbnN0IGFjdCBvZiBhY3Rpb25zKSB7XG4gICAgICBjb25zdCBidG4gPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTtcbiAgICAgIGJ0bi5jbGFzc05hbWUgPSBhY3QucHJpbWFyeSA/ICdhY2NlcHQtcmVxLWJ0bicgOiAnZ2hvc3QtaWNvbi1idG4nO1xuICAgICAgYnRuLnRleHRDb250ZW50ID0gYWN0LmxhYmVsO1xuICAgICAgYnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICBkaXNtaXNzKCk7XG4gICAgICAgIGFjdC5vbkNsaWNrKCk7XG4gICAgICB9KTtcbiAgICAgIGFjdGlvbnNFbC5hcHBlbmRDaGlsZChidG4pO1xuICAgIH1cblxuICAgIGNvbnN0IGNsb3NlQnRuID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnYnV0dG9uJyk7XG4gICAgY2xvc2VCdG4uY2xhc3NOYW1lID0gJ2dob3N0LWljb24tYnRuJztcbiAgICBjbG9zZUJ0bi50ZXh0Q29udGVudCA9ICdcdTI3MTUnO1xuICAgIGNsb3NlQnRuLnNldEF0dHJpYnV0ZSgnYXJpYS1sYWJlbCcsICdEaXNtaXNzJyk7XG4gICAgY2xvc2VCdG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBkaXNtaXNzKTtcbiAgICBhY3Rpb25zRWwuYXBwZW5kQ2hpbGQoY2xvc2VCdG4pO1xuXG4gICAgY29udGFpbmVyLmFwcGVuZENoaWxkKHRvYXN0KTtcbiAgICB3aW5kb3cuc2V0VGltZW91dCgoKSA9PiB7XG4gICAgICBpZiAodG9hc3QuaXNDb25uZWN0ZWQpIHRvYXN0LnJlbW92ZSgpO1xuICAgIH0sIDg1MDApO1xuICB9XG5cbiAgcHJpdmF0ZSBoYW5kbGVJbmNvbWluZ01hdGNoSW52aXRlKGludml0ZTogTWF0Y2hJbnZpdGUpOiB2b2lkIHtcbiAgICB0aGlzLmF1ZGlvLnBsYXlDaGF0UG9wKCk7XG4gICAgdGhpcy5zaG93U29jaWFsVG9hc3QoXG4gICAgICBgTWF0Y2ggSW52aXRlIGZyb20gJHtpbnZpdGUuZnJvbU5hbWV9YCxcbiAgICAgIGAke2ludml0ZS5tb2RlLnRvVXBwZXJDYXNlKCl9IFx1MjAyMiBSb29tICR7aW52aXRlLnJvb21Db2RlfWAsXG4gICAgICBbXG4gICAgICAgIHtcbiAgICAgICAgICBsYWJlbDogJ0pPSU4nLFxuICAgICAgICAgIHByaW1hcnk6IHRydWUsXG4gICAgICAgICAgb25DbGljazogKCkgPT4ge1xuICAgICAgICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgICAgICAgdGhpcy5tYXRjaFR5cGUgPSAnZnJpZW5kcyc7XG4gICAgICAgICAgICB0aGlzLnNlbGVjdGVkTW9kZSA9IGludml0ZS5tb2RlO1xuICAgICAgICAgICAgdGhpcy5zaG93U2NyZWVuKCdmcmllbmRzJyk7XG4gICAgICAgICAgICBjb25zdCBpbnAgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZnItam9pbi1pbnB1dCcpIGFzIEhUTUxJbnB1dEVsZW1lbnQgfCBudWxsO1xuICAgICAgICAgICAgaWYgKGlucCkgaW5wLnZhbHVlID0gaW52aXRlLnJvb21Db2RlO1xuICAgICAgICAgICAgdGhpcy5uZXQuam9pblJvb20oaW52aXRlLnJvb21Db2RlLCB0aGlzLnNldHRpbmdzLnByb2ZpbGUpO1xuICAgICAgICAgIH0sXG4gICAgICAgIH0sXG4gICAgICBdXG4gICAgKTtcbiAgfVxuXG4gIHByaXZhdGUgbWlncmF0ZVN0cmlrZXJJZChyYXc6IHVua25vd24pOiBTdHJpa2VyU2tpbiB7XG4gICAgaWYgKHJhdyA9PT0gJ3Jvc2UtZ29sZCcpIHJldHVybiAncm9zZS1xdWFydHonO1xuICAgIGlmIChyYXcgPT09ICdsYXZlbmRlci1zdGFyJykgcmV0dXJuICdjZWxlc3RpYWwtcGVhcmwnO1xuICAgIGNvbnN0IHZhbGlkID0gU1RSSUtFUl9DQVRBTE9HLmZpbmQoKHMpID0+IHMuaWQgPT09IHJhdyk7XG4gICAgcmV0dXJuIHZhbGlkID8gdmFsaWQuaWQgOiAnc2FrdXJhLXBlYXJsJztcbiAgfVxuXG4gIHByaXZhdGUgbWlncmF0ZUNvaW5TZXRJZChyYXc6IHVua25vd24pOiBDb2luU2V0SWQge1xuICAgIGNvbnN0IHZhbGlkID0gQ09JTl9TRVRfQ0FUQUxPRy5maW5kKChjKSA9PiBjLmlkID09PSByYXcpO1xuICAgIHJldHVybiB2YWxpZCA/IHZhbGlkLmlkIDogJ3Nha3VyYS1ibG9zc29tJztcbiAgfVxuXG4gIHByaXZhdGUgYXN5bmMgaW5pdEFzeW5jKCk6IFByb21pc2U8dm9pZD4ge1xuICAgIGF3YWl0IHRoaXMuYXVkaW8ucHJlbG9hZCgpO1xuICAgIHRyeSB7XG4gICAgICBjb25zdCBsb2FkZWQgPSBhd2FpdCBsb2FkU3RhdGU8UGFydGlhbDxTYXZlZFNldHRpbmdzPiB8IG51bGw+KFNUT1JBR0VfS0VZLCBudWxsKTtcbiAgICAgIGNvbnN0IGRlZmF1bHRzID0gY3JlYXRlRGVmYXVsdFNldHRpbmdzKCk7XG5cbiAgICAgIGlmICghbG9hZGVkIHx8IHR5cGVvZiBsb2FkZWQgIT09ICdvYmplY3QnIHx8ICFsb2FkZWQucHJvZmlsZSB8fCAhbG9hZGVkLnByb2ZpbGUuaWQpIHtcbiAgICAgICAgLy8gQnJhbmQtbmV3IHBsYXllci9kZXZpY2U6IHN0YXJ0IGZyZXNoIGF0IExldmVsIDEgd2l0aCB1bmlxdWUgSUQgJiB0YWchXG4gICAgICAgIHRoaXMuc2V0dGluZ3MgPSBkZWZhdWx0cztcbiAgICAgICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICAgIH0gZWxzZSB7XG4gICAgICAgIGNvbnN0IHJhd1Byb2Y6IFBhcnRpYWw8UGxheWVyUHJvZmlsZT4gPSBsb2FkZWQucHJvZmlsZTtcbiAgICAgICAgY29uc3QgZnJlc2hGYWxsYmFjayA9IGNyZWF0ZUZyZXNoUHJvZmlsZSgpO1xuICAgICAgICBjb25zdCBzdHJpa2VyU2tpbiA9IHRoaXMubWlncmF0ZVN0cmlrZXJJZChyYXdQcm9mLnN0cmlrZXJTa2luKTtcbiAgICAgICAgY29uc3QgY29pblNldCA9IHRoaXMubWlncmF0ZUNvaW5TZXRJZChyYXdQcm9mLmNvaW5TZXQpO1xuXG4gICAgICAgIGNvbnN0IHJhd1N0cmlrZXJzID0gQXJyYXkuaXNBcnJheShyYXdQcm9mLnVubG9ja2VkU3RyaWtlcnMpXG4gICAgICAgICAgPyByYXdQcm9mLnVubG9ja2VkU3RyaWtlcnMubWFwKChpZCkgPT4gdGhpcy5taWdyYXRlU3RyaWtlcklkKGlkKSlcbiAgICAgICAgICA6IFtdO1xuICAgICAgICBjb25zdCB1bmxvY2tlZFN0cmlrZXJzID0gQXJyYXkuZnJvbShcbiAgICAgICAgICBuZXcgU2V0PFN0cmlrZXJTa2luPihbJ3Nha3VyYS1wZWFybCcsIHN0cmlrZXJTa2luLCAuLi5yYXdTdHJpa2Vyc10pXG4gICAgICAgICk7XG5cbiAgICAgICAgY29uc3QgcmF3Q29pblNldHMgPSBBcnJheS5pc0FycmF5KHJhd1Byb2YudW5sb2NrZWRDb2luU2V0cylcbiAgICAgICAgICA/IHJhd1Byb2YudW5sb2NrZWRDb2luU2V0cy5tYXAoKGlkKSA9PiB0aGlzLm1pZ3JhdGVDb2luU2V0SWQoaWQpKVxuICAgICAgICAgIDogW107XG4gICAgICAgIGNvbnN0IHVubG9ja2VkQ29pblNldHMgPSBBcnJheS5mcm9tKFxuICAgICAgICAgIG5ldyBTZXQ8Q29pblNldElkPihbJ3Nha3VyYS1ibG9zc29tJywgY29pblNldCwgLi4ucmF3Q29pblNldHNdKVxuICAgICAgICApO1xuXG4gICAgICAgIGNvbnN0IGxlZ2FjeU11dGVkID0gdHlwZW9mIGxvYWRlZC5tdXRlZCA9PT0gJ2Jvb2xlYW4nID8gbG9hZGVkLm11dGVkIDogZmFsc2U7XG4gICAgICAgIGNvbnN0IHNmeE11dGVkID0gdHlwZW9mIGxvYWRlZC5zZnhNdXRlZCA9PT0gJ2Jvb2xlYW4nID8gbG9hZGVkLnNmeE11dGVkIDogbGVnYWN5TXV0ZWQ7XG4gICAgICAgIGNvbnN0IG11c2ljRW5hYmxlZCA9XG4gICAgICAgICAgdHlwZW9mIGxvYWRlZC5tdXNpY0VuYWJsZWQgPT09ICdib29sZWFuJyA/IGxvYWRlZC5tdXNpY0VuYWJsZWQgOiAhbGVnYWN5TXV0ZWQ7XG4gICAgICAgIGNvbnN0IG11c2ljVm9sdW1lID1cbiAgICAgICAgICB0eXBlb2YgbG9hZGVkLm11c2ljVm9sdW1lID09PSAnbnVtYmVyJyAmJiBOdW1iZXIuaXNGaW5pdGUobG9hZGVkLm11c2ljVm9sdW1lKVxuICAgICAgICAgICAgPyBNYXRoLm1pbigxLCBNYXRoLm1heCgwLCBsb2FkZWQubXVzaWNWb2x1bWUpKVxuICAgICAgICAgICAgOiBkZWZhdWx0cy5tdXNpY1ZvbHVtZTtcblxuICAgICAgICBjb25zdCBsb2FkZWRGcmllbmRzID0gQXJyYXkuaXNBcnJheShsb2FkZWQuZnJpZW5kcylcbiAgICAgICAgICA/IGxvYWRlZC5mcmllbmRzLmZpbHRlcigoZik6IGYgaXMgRnJpZW5kRW50cnkgPT4gQm9vbGVhbihmICYmIHR5cGVvZiBmLmlkID09PSAnc3RyaW5nJyAmJiB0eXBlb2YgZi5uYW1lID09PSAnc3RyaW5nJykpXG4gICAgICAgICAgOiBbXTtcbiAgICAgICAgY29uc3QgbG9hZGVkUmVxdWVzdHMgPSBBcnJheS5pc0FycmF5KGxvYWRlZC5mcmllbmRSZXF1ZXN0cylcbiAgICAgICAgICA/IGxvYWRlZC5mcmllbmRSZXF1ZXN0cy5maWx0ZXIoKHIpOiByIGlzIEZyaWVuZFJlcXVlc3QgPT4gQm9vbGVhbihyICYmIHR5cGVvZiByLmlkID09PSAnc3RyaW5nJyAmJiB0eXBlb2Ygci5uYW1lID09PSAnc3RyaW5nJykpXG4gICAgICAgICAgOiBbXTtcblxuICAgICAgICBjb25zdCB0YWcgPVxuICAgICAgICAgIHR5cGVvZiByYXdQcm9mLnRhZyA9PT0gJ3N0cmluZycgJiYgL15bMC05XXs0fSQvLnRlc3QocmF3UHJvZi50YWcpXG4gICAgICAgICAgICA/IHJhd1Byb2YudGFnXG4gICAgICAgICAgICA6IGdlbmVyYXRlVW5pcXVlVGFnKCk7XG4gICAgICAgIGNvbnN0IGlkID1cbiAgICAgICAgICB0eXBlb2YgcmF3UHJvZi5pZCA9PT0gJ3N0cmluZycgJiYgcmF3UHJvZi5pZC5sZW5ndGggPj0gNlxuICAgICAgICAgICAgPyByYXdQcm9mLmlkXG4gICAgICAgICAgICA6IGdlbmVyYXRlVW5pcXVlQWNjb3VudElkKCk7XG5cbiAgICAgICAgdGhpcy5zZXR0aW5ncyA9IHtcbiAgICAgICAgICAuLi5kZWZhdWx0cyxcbiAgICAgICAgICAuLi5sb2FkZWQsXG4gICAgICAgICAgc2Z4TXV0ZWQsXG4gICAgICAgICAgbXVzaWNFbmFibGVkLFxuICAgICAgICAgIG11c2ljVm9sdW1lLFxuICAgICAgICAgIHdzU2VydmVyVXJsOiB0eXBlb2YgbG9hZGVkLndzU2VydmVyVXJsID09PSAnc3RyaW5nJyA/IGxvYWRlZC53c1NlcnZlclVybCA6ICcnLFxuICAgICAgICAgIGZyaWVuZHM6IGxvYWRlZEZyaWVuZHMsXG4gICAgICAgICAgZnJpZW5kUmVxdWVzdHM6IGxvYWRlZFJlcXVlc3RzLFxuICAgICAgICAgIHByb2ZpbGU6IHtcbiAgICAgICAgICAgIC4uLmZyZXNoRmFsbGJhY2ssXG4gICAgICAgICAgICAuLi5yYXdQcm9mLFxuICAgICAgICAgICAgaWQsXG4gICAgICAgICAgICB0YWcsXG4gICAgICAgICAgICBuYW1lOlxuICAgICAgICAgICAgICB0eXBlb2YgcmF3UHJvZi5uYW1lID09PSAnc3RyaW5nJyAmJiByYXdQcm9mLm5hbWUudHJpbSgpLmxlbmd0aCA+IDBcbiAgICAgICAgICAgICAgICA/IHJhd1Byb2YubmFtZS50cmltKCkudG9VcHBlckNhc2UoKS5zbGljZSgwLCAxMilcbiAgICAgICAgICAgICAgICA6IGBQTEFZRVJfJHt0YWd9YCxcbiAgICAgICAgICAgIGxldmVsOiBOdW1iZXIuaXNGaW5pdGUocmF3UHJvZi5sZXZlbCkgPyBNYXRoLm1heCgxLCBNYXRoLmZsb29yKE51bWJlcihyYXdQcm9mLmxldmVsKSkpIDogMSxcbiAgICAgICAgICAgIHhwOiBOdW1iZXIuaXNGaW5pdGUocmF3UHJvZi54cCkgPyBNYXRoLm1heCgwLCBNYXRoLmZsb29yKE51bWJlcihyYXdQcm9mLnhwKSkpIDogMCxcbiAgICAgICAgICAgIHhwVG9OZXh0OiBOdW1iZXIuaXNGaW5pdGUocmF3UHJvZi54cFRvTmV4dCkgJiYgTnVtYmVyKHJhd1Byb2YueHBUb05leHQpID4gMCA/IE1hdGguZmxvb3IoTnVtYmVyKHJhd1Byb2YueHBUb05leHQpKSA6IDUwMCxcbiAgICAgICAgICAgIGNvaW5zOiBOdW1iZXIuaXNGaW5pdGUocmF3UHJvZi5jb2lucykgPyBNYXRoLm1heCgwLCBNYXRoLmZsb29yKE51bWJlcihyYXdQcm9mLmNvaW5zKSkpIDogZnJlc2hGYWxsYmFjay5jb2lucyxcbiAgICAgICAgICAgIGdlbXM6IE51bWJlci5pc0Zpbml0ZShyYXdQcm9mLmdlbXMpID8gTWF0aC5tYXgoMCwgTWF0aC5mbG9vcihOdW1iZXIocmF3UHJvZi5nZW1zKSkpIDogZnJlc2hGYWxsYmFjay5nZW1zLFxuICAgICAgICAgICAgdHJvcGhpZXM6IE51bWJlci5pc0Zpbml0ZShyYXdQcm9mLnRyb3BoaWVzKSA/IE1hdGgubWF4KDAsIE1hdGguZmxvb3IoTnVtYmVyKHJhd1Byb2YudHJvcGhpZXMpKSkgOiAwLFxuICAgICAgICAgICAgc3RyaWtlclNraW4sXG4gICAgICAgICAgICBjb2luU2V0LFxuICAgICAgICAgICAgdW5sb2NrZWRTdHJpa2VycyxcbiAgICAgICAgICAgIHVubG9ja2VkQ29pblNldHMsXG4gICAgICAgICAgfSxcbiAgICAgICAgfTtcbiAgICAgIH1cblxuICAgICAgdGhpcy5zaG9wUHJldmlld1N0cmlrZXIgPSB0aGlzLnNldHRpbmdzLnByb2ZpbGUuc3RyaWtlclNraW47XG4gICAgICB0aGlzLnNob3BQcmV2aWV3Q29pblNldCA9IHRoaXMuc2V0dGluZ3MucHJvZmlsZS5jb2luU2V0O1xuICAgICAgdGhpcy5zZWxlY3RlZE1vZGUgPSB0aGlzLnNldHRpbmdzLmxhc3RNb2RlIHx8ICdjbGFzc2ljJztcbiAgICAgIHRoaXMuYXVkaW8uYXBwbHlTZXR0aW5ncyh7XG4gICAgICAgIHNmeE11dGVkOiB0aGlzLnNldHRpbmdzLnNmeE11dGVkLFxuICAgICAgICBtdXNpY0VuYWJsZWQ6IHRoaXMuc2V0dGluZ3MubXVzaWNFbmFibGVkLFxuICAgICAgICBtdXNpY1ZvbHVtZTogdGhpcy5zZXR0aW5ncy5tdXNpY1ZvbHVtZSxcbiAgICAgIH0pO1xuXG4gICAgICBpZiAodGhpcy5zZXR0aW5ncy53c1NlcnZlclVybCAmJiAhdGhpcy5uZXQuZ2V0QWN0aXZlU2VydmVyVXJsKCkpIHtcbiAgICAgICAgdGhpcy5uZXQuc2V0Q3VzdG9tU2VydmVyVXJsKHRoaXMuc2V0dGluZ3Mud3NTZXJ2ZXJVcmwpO1xuICAgICAgfVxuICAgICAgdGhpcy5uZXQucmVnaXN0ZXJQcm9maWxlKHRoaXMuc2V0dGluZ3MucHJvZmlsZSwgJ29ubGluZScpO1xuXG4gICAgICByZWdpc3RlckF1dG9TYXZlKCgpID0+IHRoaXMuc2V0dGluZ3MsIHsga2V5OiBTVE9SQUdFX0tFWSwgaW50ZXJ2YWxNczogMTUwMDAgfSk7XG5cbiAgICAgIHRoaXMudXBkYXRlUHJvZmlsZVVJKCk7XG4gICAgICB0aGlzLnVwZGF0ZVRvZ2dsZUxhYmVscygpO1xuICAgICAgdGhpcy51cGRhdGVGcmllbmRzQmFkZ2UoKTtcbiAgICB9IGNhdGNoIHtcbiAgICAgIHRoaXMubmV0LnJlZ2lzdGVyUHJvZmlsZSh0aGlzLnNldHRpbmdzLnByb2ZpbGUsICdvbmxpbmUnKTtcbiAgICB9XG4gIH1cblxuICBwcml2YXRlIHBlcnNpc3RTZXR0aW5ncygpOiB2b2lkIHtcbiAgICBzYXZlU3RhdGUoU1RPUkFHRV9LRVksIHRoaXMuc2V0dGluZ3MpLmNhdGNoKCgpID0+IHt9KTtcbiAgfVxuXG4gIHByaXZhdGUgaGFuZGxlUmVzaXplKCk6IHZvaWQge1xuICAgIGNvbnN0IHJlY3QgPSB0aGlzLnN0YWdlLmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpO1xuICAgIGlmIChyZWN0LndpZHRoID4gMCAmJiByZWN0LmhlaWdodCA+IDApIHtcbiAgICAgIHRoaXMucmVuZGVyZXIucmVzaXplKHJlY3Qud2lkdGgsIHJlY3QuaGVpZ2h0KTtcbiAgICB9XG4gICAgY29uc3QgcHJlUmVjdCA9IHRoaXMucHJldmlld0NhbnZhcy5wYXJlbnRFbGVtZW50Py5nZXRCb3VuZGluZ0NsaWVudFJlY3QoKTtcbiAgICBpZiAocHJlUmVjdCAmJiBwcmVSZWN0LndpZHRoID4gMCAmJiBwcmVSZWN0LmhlaWdodCA+IDApIHtcbiAgICAgIHRoaXMucHJldmlld1JlbmRlcmVyLnJlc2l6ZShwcmVSZWN0LndpZHRoLCBwcmVSZWN0LmhlaWdodCk7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBjbGVhckNoYXRCdWJibGVzKCk6IHZvaWQge1xuICAgIGZvciAoY29uc3QgcGlkIG9mIFsxLCAyXSBhcyBQbGF5ZXJJZFtdKSB7XG4gICAgICBjb25zdCBlbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKHBpZCA9PT0gMSA/ICdjaGF0LWJ1YmJsZS1wMScgOiAnY2hhdC1idWJibGUtcDInKTtcbiAgICAgIGVsPy5jbGFzc0xpc3QucmVtb3ZlKCdzaG93Jyk7XG4gICAgICBpZiAodGhpcy5jaGF0VGltZW91dHNbcGlkXSAhPT0gbnVsbCkge1xuICAgICAgICB3aW5kb3cuY2xlYXJUaW1lb3V0KHRoaXMuY2hhdFRpbWVvdXRzW3BpZF0hKTtcbiAgICAgICAgdGhpcy5jaGF0VGltZW91dHNbcGlkXSA9IG51bGw7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBzaG93U2NyZWVuKG5leHQ6IFVpU2NyZWVuKTogdm9pZCB7XG4gICAgdGhpcy51aVNjcmVlbiA9IG5leHQ7XG4gICAgY29uc3QgaXNQbGF5aW5nID0gbmV4dCA9PT0gJ3BsYXlpbmcnO1xuICAgIGRvY3VtZW50LmJvZHkuY2xhc3NMaXN0LnRvZ2dsZSgnb24tbWVudScsICFpc1BsYXlpbmcpO1xuICAgIHRoaXMuaG9tZVNjcmVlbi5jbGFzc0xpc3QudG9nZ2xlKCdoaWRkZW4nLCBuZXh0ICE9PSAndGl0bGUnKTtcbiAgICB0aGlzLm1tU2NyZWVuLmNsYXNzTGlzdC50b2dnbGUoJ2hpZGRlbicsIG5leHQgIT09ICdtYXRjaG1ha2luZycpO1xuICAgIHRoaXMuZnJpZW5kc1NjcmVlbi5jbGFzc0xpc3QudG9nZ2xlKCdoaWRkZW4nLCBuZXh0ICE9PSAnZnJpZW5kcycpO1xuICAgIHRoaXMuZnJpZW5kc0xpc3RTY3JlZW4uY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgbmV4dCAhPT0gJ2ZyaWVuZHMtbGlzdCcpO1xuICAgIHRoaXMuZ2FtZW92ZXJTY3JlZW4uY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgbmV4dCAhPT0gJ2dhbWVvdmVyJyk7XG4gICAgdGhpcy5jaGF0RHJhd2VyLmNsYXNzTGlzdC5hZGQoJ2hpZGRlbicpO1xuICAgIHRoaXMubGVhdmVNb2RhbC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICBpZiAoIWlzUGxheWluZykge1xuICAgICAgdGhpcy5jbGVhckNoYXRCdWJibGVzKCk7XG4gICAgfVxuICAgIHRoaXMudXBkYXRlVm9pY2VVSSh0aGlzLnZvaWNlLmdldFNuYXBzaG90KCkpO1xuICAgIHRoaXMuaGFuZGxlUmVzaXplKCk7XG4gIH1cblxuICBwcml2YXRlIGlzTGVhdmVNb2RhbE9wZW4oKTogYm9vbGVhbiB7XG4gICAgcmV0dXJuICF0aGlzLmxlYXZlTW9kYWwuY2xhc3NMaXN0LmNvbnRhaW5zKCdoaWRkZW4nKTtcbiAgfVxuXG4gIHByaXZhdGUgb3BlbkxlYXZlTWF0Y2hNb2RhbCgpOiB2b2lkIHtcbiAgICB0aGlzLmNoYXREcmF3ZXIuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgLy8gQ2FuY2VsIGFueSBhY3RpdmUgYWltL3NsaWRlIGRyYWcgY2xlYW5seSBzbyB0aGUgc3RyaWtlciBkb2Vzbid0IHN0aWNrXG4gICAgdGhpcy5haW0uZHJhZ2dpbmcgPSBmYWxzZTtcbiAgICB0aGlzLmFpbS52YWxpZCA9IGZhbHNlO1xuICAgIHRoaXMuYWltLnBvd2VyID0gMDtcbiAgICB0aGlzLmRyYWdNb2RlID0gJ25vbmUnO1xuICAgIHRoaXMuYWN0aXZlUG9pbnRlcklkID0gbnVsbDtcbiAgICB0aGlzLnBvd2VyRmlsbC5zdHlsZS5oZWlnaHQgPSAnMCUnO1xuXG4gICAgbGV0IG1zZyA9ICdMZWF2aW5nIG5vdyB3aWxsIGVuZCB5b3VyIGN1cnJlbnQgbWF0Y2ggYW5kIGxvc2UgeW91ciBwcm9ncmVzcy4nO1xuICAgIGlmICh0aGlzLm1hdGNoVHlwZSA9PT0gJ29ubGluZScgfHwgdGhpcy5tYXRjaFR5cGUgPT09ICdmcmllbmRzJykge1xuICAgICAgaWYgKHRoaXMubmV0LmNvbm5lY3RlZCAmJiAhdGhpcy5uZXQub3Bwb25lbnRJc0JvdCkge1xuICAgICAgICBtc2cgPSAnTGVhdmluZyBhbiBhY3RpdmUgb25saW5lIG1hdGNoIHdpbGwgZGlzY29ubmVjdCB5b3UgZnJvbSB5b3VyIG9wcG9uZW50IGFuZCBmb3JmZWl0IHRoZSBtYXRjaC4nO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgbXNnID0gJ0xlYXZpbmcgbm93IHdpbGwgZm9yZmVpdCB5b3VyIGN1cnJlbnQgbWF0Y2ggYW5kIGxvc2UgeW91ciBwcm9ncmVzcy4nO1xuICAgICAgfVxuICAgIH0gZWxzZSBpZiAodGhpcy5tYXRjaFR5cGUgPT09ICdhaScpIHtcbiAgICAgIG1zZyA9ICdMZWF2aW5nIG5vdyB3aWxsIGZvcmZlaXQgeW91ciBtYXRjaCBhZ2FpbnN0IFNha3VyYSBCb3QgYW5kIGxvc2UgeW91ciBwcm9ncmVzcy4nO1xuICAgIH0gZWxzZSBpZiAodGhpcy5tYXRjaFR5cGUgPT09ICdsb2NhbCcpIHtcbiAgICAgIG1zZyA9ICdMZWF2aW5nIG5vdyB3aWxsIGVuZCB0aGlzIFBhc3MgJiBQbGF5IG1hdGNoIGFuZCBsb3NlIHlvdXIgY3VycmVudCBib2FyZCBwcm9ncmVzcy4nO1xuICAgIH1cblxuICAgIHRoaXMuc2V0VGV4dCgnbGVhdmUtbW9kYWwtbXNnJywgbXNnKTtcbiAgICB0aGlzLmxlYXZlTW9kYWwuY2xhc3NMaXN0LnJlbW92ZSgnaGlkZGVuJyk7XG4gIH1cblxuICBwcml2YXRlIGNsb3NlTGVhdmVNYXRjaE1vZGFsKCk6IHZvaWQge1xuICAgIHRoaXMubGVhdmVNb2RhbC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgfVxuXG4gIHByaXZhdGUgZXhpdE1hdGNoVG9Ib21lKCk6IHZvaWQge1xuICAgIHRoaXMuY2xvc2VMZWF2ZU1hdGNoTW9kYWwoKTtcbiAgICB0aGlzLmFpbS5kcmFnZ2luZyA9IGZhbHNlO1xuICAgIHRoaXMuYWltLnZhbGlkID0gZmFsc2U7XG4gICAgdGhpcy5haW0ucG93ZXIgPSAwO1xuICAgIHRoaXMuZHJhZ01vZGUgPSAnbm9uZSc7XG4gICAgdGhpcy5hY3RpdmVQb2ludGVySWQgPSBudWxsO1xuICAgIHRoaXMucG93ZXJGaWxsLnN0eWxlLmhlaWdodCA9ICcwJSc7XG4gICAgdGhpcy52b2ljZS5zdG9wKCk7XG4gICAgdGhpcy5uZXQuY2FuY2VsKCk7XG4gICAgdGhpcy5uZXQudXBkYXRlUHJlc2VuY2UoJ29ubGluZScsIHRoaXMuc2V0dGluZ3MucHJvZmlsZSk7XG4gICAgdGhpcy5zaG93U2NyZWVuKCd0aXRsZScpO1xuICB9XG5cbiAgcHJpdmF0ZSBiaW5kVUkoKTogdm9pZCB7XG4gICAgLy8gMS4gSE9NRSBTQ1JFRU4gTU9ERSBCVVRUT05TXG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1wbGF5LW9ubGluZScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLm9wZW5NYXRjaG1ha2luZygpO1xuICAgIH0pO1xuXG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1wbGF5LWZyaWVuZHMnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy5vcGVuRnJpZW5kc1Jvb20oKTtcbiAgICB9KTtcblxuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tcGxheS1haScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLnZvaWNlLnN0b3AoKTtcbiAgICAgIHRoaXMubmV0LmNhbmNlbCgpO1xuICAgICAgdGhpcy5vcHBvbmVudEluZm8gPSB7XG4gICAgICAgIG5hbWU6ICdTQUtVUkEgQk9UJyxcbiAgICAgICAgYXZhdGFyOiAnYXNzZXRzL2F2YXRhcl9ib3QucG5nJyxcbiAgICAgICAgbGV2ZWw6IE1hdGgubWF4KDEwLCB0aGlzLnNldHRpbmdzLnByb2ZpbGUubGV2ZWwgKyAyKSxcbiAgICAgICAgaXNCb3Q6IHRydWUsXG4gICAgICB9O1xuICAgICAgdGhpcy5zdGFydE1hdGNoKHRoaXMuc2VsZWN0ZWRNb2RlID09PSAncHJhY3RpY2UnID8gJ2NsYXNzaWMnIDogdGhpcy5zZWxlY3RlZE1vZGUsICdhaScpO1xuICAgIH0pO1xuXG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1wYXNzLXBsYXknKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy52b2ljZS5zdG9wKCk7XG4gICAgICB0aGlzLm5ldC5jYW5jZWwoKTtcbiAgICAgIHRoaXMub3Bwb25lbnRJbmZvID0ge1xuICAgICAgICBuYW1lOiAnUExBWUVSIDInLFxuICAgICAgICBhdmF0YXI6ICdhc3NldHMvYXZhdGFyX2dpcmwucG5nJyxcbiAgICAgICAgbGV2ZWw6IHRoaXMuc2V0dGluZ3MucHJvZmlsZS5sZXZlbCxcbiAgICAgICAgaXNCb3Q6IGZhbHNlLFxuICAgICAgfTtcbiAgICAgIHRoaXMuc3RhcnRNYXRjaCh0aGlzLnNlbGVjdGVkTW9kZSA9PT0gJ3ByYWN0aWNlJyA/ICdjbGFzc2ljJyA6IHRoaXMuc2VsZWN0ZWRNb2RlLCAnbG9jYWwnKTtcbiAgICB9KTtcblxuICAgIC8vIERhaWx5IFJld2FyZHMgQ2xhaW1cbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWNsYWltLWRhaWx5Jyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgdGhpcy5hdWRpby5wbGF5VmljdG9yeSgpO1xuICAgICAgY29uc3QgdG9kYXkgPSBuZXcgRGF0ZSgpLnRvSVNPU3RyaW5nKCkuc2xpY2UoMCwgMTApO1xuICAgICAgaWYgKHRoaXMuc2V0dGluZ3MucHJvZmlsZS5kYWlseUNsYWltZWREYXRlID09PSB0b2RheSkgcmV0dXJuO1xuICAgICAgdGhpcy5zZXR0aW5ncy5wcm9maWxlLmRhaWx5Q2xhaW1lZERhdGUgPSB0b2RheTtcbiAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5jb2lucyArPSAyNTAwO1xuICAgICAgdGhpcy5zZXR0aW5ncy5wcm9maWxlLmdlbXMgKz0gMjU7XG4gICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgICAgdGhpcy51cGRhdGVQcm9maWxlVUkoKTtcbiAgICB9KTtcblxuICAgIC8vIFRvcCBTZXR0aW5ncywgV2FsbGV0IC0+IFNob3AsICYgUHJvZmlsZVxuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tc2V0dGluZ3MnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy5vcGVuTW9kYWwoJ3NldHRpbmdzJyk7XG4gICAgfSk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1ob21lLWNvaW5zJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMub3Blbk1vZGFsKCdzaG9wJyk7XG4gICAgfSk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1ob21lLWdlbXMnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy5vcGVuTW9kYWwoJ3Nob3AnKTtcbiAgICB9KTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLW9wZW4tcHJvZmlsZScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLm9wZW5Nb2RhbCgncHJvZmlsZScpO1xuICAgIH0pO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tY2xvc2UtbW9kYWwnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy5pbmZvTW9kYWwuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgfSk7XG4gICAgdGhpcy5pbmZvTW9kYWwuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoZSkgPT4ge1xuICAgICAgaWYgKGUudGFyZ2V0ID09PSB0aGlzLmluZm9Nb2RhbCkgdGhpcy5pbmZvTW9kYWwuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgfSk7XG5cbiAgICAvLyBCb3R0b20gSG9tZSBOYXZpZ2F0aW9uIFRhYnNcbiAgICBkb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsPEhUTUxCdXR0b25FbGVtZW50PignLm5hdi10YWInKS5mb3JFYWNoKCh0YWIpID0+IHtcbiAgICAgIHRhYi5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgICBjb25zdCBuYW1lID0gdGFiLmRhdGFzZXQudGFiO1xuICAgICAgICBpZiAoIW5hbWUgfHwgbmFtZSA9PT0gJ2hvbWUnKSB7XG4gICAgICAgICAgdGhpcy5pbmZvTW9kYWwuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgICAgICAgcmV0dXJuO1xuICAgICAgICB9XG4gICAgICAgIGlmIChuYW1lID09PSAnZnJpZW5kcycpIHtcbiAgICAgICAgICB0aGlzLmluZm9Nb2RhbC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICAgICAgICB0aGlzLm9wZW5GcmllbmRzTGlzdFNjcmVlbigpO1xuICAgICAgICAgIHJldHVybjtcbiAgICAgICAgfVxuICAgICAgICBpZiAobmFtZSA9PT0gJ21vZGVzJyB8fCBuYW1lID09PSAnc2hvcCcgfHwgbmFtZSA9PT0gJ3JhbmtpbmcnIHx8IG5hbWUgPT09ICdwcm9maWxlJykge1xuICAgICAgICAgIHRoaXMub3Blbk1vZGFsKG5hbWUpO1xuICAgICAgICB9XG4gICAgICB9KTtcbiAgICB9KTtcblxuICAgIC8vIDJDLiBGUklFTkRTIExJU1QgU0NSRUVOIENPTlRST0xTXG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1mbC1iYWNrJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMuc2hvd1NjcmVlbigndGl0bGUnKTtcbiAgICB9KTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWZsLXJvb20nKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy5vcGVuRnJpZW5kc1Jvb20oKTtcbiAgICB9KTtcbiAgICBkb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsPEhUTUxCdXR0b25FbGVtZW50PignLmZyaWVuZHMtdGFiLWJ0bicpLmZvckVhY2goKGJ0bikgPT4ge1xuICAgICAgYnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgICBjb25zdCB0YWIgPSBidG4uZGF0YXNldC5mdGFiIGFzICdmcmllbmRzJyB8ICdyZXF1ZXN0cycgfCAnYWRkJyB8IHVuZGVmaW5lZDtcbiAgICAgICAgaWYgKCF0YWIpIHJldHVybjtcbiAgICAgICAgdGhpcy5mcmllbmRzVGFiID0gdGFiO1xuICAgICAgICB0aGlzLmZyaWVuZHNGZWVkYmFjayA9IHsgdGV4dDogJycsIHRvbmU6ICcnIH07XG4gICAgICAgIHRoaXMucmVuZGVyRnJpZW5kc0xpc3RTY3JlZW4oKTtcbiAgICAgIH0pO1xuICAgIH0pO1xuICAgIGNvbnN0IGZsU2VhcmNoID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZsLXNlYXJjaC1pbnB1dCcpIGFzIEhUTUxJbnB1dEVsZW1lbnQgfCBudWxsO1xuICAgIGZsU2VhcmNoPy5hZGRFdmVudExpc3RlbmVyKCdpbnB1dCcsICgpID0+IHtcbiAgICAgIHRoaXMuZnJpZW5kc1NlYXJjaFF1ZXJ5ID0gZmxTZWFyY2gudmFsdWU7XG4gICAgICB0aGlzLnJlbmRlckZyaWVuZHNMaXN0U2NyZWVuKCk7XG4gICAgfSk7XG5cbiAgICAvLyAyQS4gTUFUQ0hNQUtJTkcgU0NSRUVOIENPTlRST0xTXG4gICAgY29uc3QgY2FuY2VsTW0gPSAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy5tbUZvdW5kUGVuZGluZyA9IGZhbHNlO1xuICAgICAgdGhpcy52b2ljZS5zdG9wKCk7XG4gICAgICB0aGlzLm5ldC5jYW5jZWwoKTtcbiAgICAgIHRoaXMuc2hvd1NjcmVlbigndGl0bGUnKTtcbiAgICB9O1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tbW0tYmFjaycpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIGNhbmNlbE1tKTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLW1tLWNhbmNlbCcpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIGNhbmNlbE1tKTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLW1tLXRvZ2dsZS1tb2RlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMuc2VsZWN0ZWRNb2RlID0gdGhpcy5zZWxlY3RlZE1vZGUgPT09ICdjbGFzc2ljJyA/ICdmcmVlc3R5bGUnIDogJ2NsYXNzaWMnO1xuICAgICAgdGhpcy5zZXR0aW5ncy5sYXN0TW9kZSA9IHRoaXMuc2VsZWN0ZWRNb2RlO1xuICAgICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICAgIHRoaXMub3Blbk1hdGNobWFraW5nKCk7XG4gICAgfSk7XG5cbiAgICAvLyAyQi4gRlJJRU5EUyBST09NIENPREVTIENPTlRST0xTXG4gICAgY29uc3QgY2xvc2VGcmllbmRzID0gKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMudm9pY2Uuc3RvcCgpO1xuICAgICAgdGhpcy5uZXQuY2FuY2VsKCk7XG4gICAgICB0aGlzLnNob3dTY3JlZW4oJ3RpdGxlJyk7XG4gICAgfTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWZyLWJhY2snKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBjbG9zZUZyaWVuZHMpO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZnItY2FuY2VsJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgY2xvc2VGcmllbmRzKTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWZyLXZvaWNlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIGlmICghdGhpcy5uZXQuY29ubmVjdGVkIHx8IHRoaXMubmV0Lm9wcG9uZW50SXNCb3QpIHtcbiAgICAgICAgdGhpcy5zZXRUZXh0KCdmci1zdGF0dXMnLCAnQ29ubmVjdCB3aXRoIGEgZnJpZW5kIGluIHRoZSByb29tIGZpcnN0IHRvIHN0YXJ0IHZvaWNlIGNoYXQhJyk7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICAgIHRoaXMudm9pY2UudG9nZ2xlTWljKCk7XG4gICAgfSk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1jcmVhdGUtcm9vbScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLnZvaWNlLnN0b3AoKTtcbiAgICAgIHRoaXMubmV0LmNyZWF0ZVJvb20odGhpcy5zZWxlY3RlZE1vZGUgPT09ICdwcmFjdGljZScgPyAnY2xhc3NpYycgOiB0aGlzLnNlbGVjdGVkTW9kZSwgdGhpcy5zZXR0aW5ncy5wcm9maWxlKTtcbiAgICB9KTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWNvcHktY29kZScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICBpZiAodGhpcy5uZXQucm9vbUNvZGUgJiYgbmF2aWdhdG9yLmNsaXBib2FyZCkge1xuICAgICAgICBuYXZpZ2F0b3IuY2xpcGJvYXJkLndyaXRlVGV4dCh0aGlzLm5ldC5yb29tQ29kZSkuY2F0Y2goKCkgPT4ge30pO1xuICAgICAgICB0aGlzLnNldFRleHQoJ2ZyLXN0YXR1cycsIGBDb3BpZWQgY29kZSAke3RoaXMubmV0LnJvb21Db2RlfSEgU2hhcmUgaXQgd2l0aCB5b3VyIGZyaWVuZC5gKTtcbiAgICAgIH1cbiAgICB9KTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWpvaW4tcm9vbScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLnZvaWNlLnN0b3AoKTtcbiAgICAgIGNvbnN0IGlucHV0ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZyLWpvaW4taW5wdXQnKSBhcyBIVE1MSW5wdXRFbGVtZW50O1xuICAgICAgaWYgKGlucHV0KSB7XG4gICAgICAgIHRoaXMubmV0LmpvaW5Sb29tKGlucHV0LnZhbHVlLCB0aGlzLnNldHRpbmdzLnByb2ZpbGUpO1xuICAgICAgfVxuICAgIH0pO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZnItcmVhZHknKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgY29uc3QgbmV4dCA9ICF0aGlzLm5ldC5sb2NhbFJlYWR5O1xuICAgICAgdGhpcy5uZXQuc2V0UmVhZHkobmV4dCk7XG4gICAgICB0aGlzLnNldFRleHQoJ2ZyLXAxLXJlYWR5JywgbmV4dCA/ICdSRUFEWSEnIDogJ05PVCBSRUFEWScpO1xuICAgICAgY29uc3QgYnRuID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1mci1yZWFkeScpO1xuICAgICAgaWYgKGJ0bikgYnRuLnRleHRDb250ZW50ID0gbmV4dCA/ICdXQUlUSU5HLi4uJyA6ICdSRUFEWSEnO1xuICAgIH0pO1xuXG4gICAgLy8gMy4gR0FNRVBMQVkgQ09OVFJPTFNcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWdhbWUtbWVudScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICBjb25zdCBpc01hdGNoSW5Qcm9ncmVzcyA9XG4gICAgICAgIHRoaXMudWlTY3JlZW4gPT09ICdwbGF5aW5nJyAmJlxuICAgICAgICAhdGhpcy5ydWxlcy53aW5uZXIgJiZcbiAgICAgICAgdGhpcy5ydWxlcy5tb2RlICE9PSAncHJhY3RpY2UnICYmXG4gICAgICAgIHRoaXMubWF0Y2hUeXBlICE9PSAncHJhY3RpY2UnO1xuICAgICAgaWYgKGlzTWF0Y2hJblByb2dyZXNzKSB7XG4gICAgICAgIHRoaXMub3BlbkxlYXZlTWF0Y2hNb2RhbCgpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy5leGl0TWF0Y2hUb0hvbWUoKTtcbiAgICAgIH1cbiAgICB9KTtcbiAgICBjb25zdCBzdGF5SW5NYXRjaCA9ICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLmNsb3NlTGVhdmVNYXRjaE1vZGFsKCk7XG4gICAgfTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWxlYXZlLXN0YXknKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCBzdGF5SW5NYXRjaCk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1sZWF2ZS1jbG9zZScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIHN0YXlJbk1hdGNoKTtcbiAgICB0aGlzLmxlYXZlTW9kYWwuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoZSkgPT4ge1xuICAgICAgaWYgKGUudGFyZ2V0ID09PSB0aGlzLmxlYXZlTW9kYWwpIHN0YXlJbk1hdGNoKCk7XG4gICAgfSk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1sZWF2ZS1jb25maXJtJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMuZXhpdE1hdGNoVG9Ib21lKCk7XG4gICAgfSk7XG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1nYW1lLWd1aWRlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMuc2V0dGluZ3MuYWltR3VpZGUgPSAhdGhpcy5zZXR0aW5ncy5haW1HdWlkZTtcbiAgICAgIHRoaXMudXBkYXRlVG9nZ2xlTGFiZWxzKCk7XG4gICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgIH0pO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZ2FtZS1tdXRlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgdGhpcy5zZXR0aW5ncy5zZnhNdXRlZCA9IHRoaXMuYXVkaW8udG9nZ2xlU2Z4TXV0ZSgpO1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMudXBkYXRlVG9nZ2xlTGFiZWxzKCk7XG4gICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgIH0pO1xuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZ2FtZS1tdXNpYycpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLnNldHRpbmdzLm11c2ljRW5hYmxlZCA9IHRoaXMuYXVkaW8udG9nZ2xlTXVzaWMoKTtcbiAgICAgIGlmICh0aGlzLnNldHRpbmdzLm11c2ljRW5hYmxlZCAmJiB0aGlzLnNldHRpbmdzLm11c2ljVm9sdW1lIDw9IDApIHtcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5tdXNpY1ZvbHVtZSA9IDAuNjU7XG4gICAgICAgIHRoaXMuYXVkaW8uc2V0TXVzaWNWb2x1bWUodGhpcy5zZXR0aW5ncy5tdXNpY1ZvbHVtZSk7XG4gICAgICB9XG4gICAgICB0aGlzLnVwZGF0ZVRvZ2dsZUxhYmVscygpO1xuICAgICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICB9KTtcblxuICAgIC8vIENvbm5lY3Rpb24gc3RhdHVzIHBpbGxzIG9wZW4gU2V0dGluZ3Mgc28gcGxheWVycyBjYW4gY29ubmVjdCB0byBhIGxpdmUgc2VydmVyXG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZyLWNvbm4tcGlsbCcpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLm9wZW5Nb2RhbCgnc2V0dGluZ3MnKTtcbiAgICB9KTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZmwtY29ubi1waWxsJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMub3Blbk1vZGFsKCdzZXR0aW5ncycpO1xuICAgIH0pO1xuXG4gICAgLy8gR2FtZXBsYXkgVm9pY2UgQ2hhdCBNaWMgVG9nZ2xlXG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi12b2ljZS1taWMnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy52b2ljZS50b2dnbGVNaWMoKTtcbiAgICB9KTtcblxuICAgIC8vIFF1aWNrIENoYXQgRHJhd2VyICYgQnV0dG9ucyAoc3RyaWN0bHkgaHVtYW4tdHJpZ2dlcmVkKVxuICAgIGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tcXVpY2stY2hhdCcpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLmNoYXREcmF3ZXIuY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJyk7XG4gICAgfSk7XG4gICAgdGhpcy5jaGF0RHJhd2VyLnF1ZXJ5U2VsZWN0b3JBbGw8SFRNTEJ1dHRvbkVsZW1lbnQ+KCdbZGF0YS1jaGF0XScpLmZvckVhY2goKGJ0bikgPT4ge1xuICAgICAgYnRuLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICBjb25zdCB0ZXh0ID0gYnRuLmRhdGFzZXQuY2hhdDtcbiAgICAgICAgaWYgKCF0ZXh0KSByZXR1cm47XG4gICAgICAgIHRoaXMuY2hhdERyYXdlci5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICAgICAgY29uc3Qgc2VuZGVyID1cbiAgICAgICAgICB0aGlzLm1hdGNoVHlwZSA9PT0gJ2ZyaWVuZHMnIHx8IHRoaXMubWF0Y2hUeXBlID09PSAnb25saW5lJ1xuICAgICAgICAgICAgPyB0aGlzLm5ldC5sb2NhbFBsYXllclxuICAgICAgICAgICAgOiB0aGlzLm1hdGNoVHlwZSA9PT0gJ2FpJ1xuICAgICAgICAgICAgICA/IDFcbiAgICAgICAgICAgICAgOiB0aGlzLnJ1bGVzLmFjdGl2ZVBsYXllcjtcbiAgICAgICAgdGhpcy5zaG93Q2hhdEJ1YmJsZShzZW5kZXIsIHRleHQpO1xuICAgICAgICB0aGlzLm5ldC5zZW5kQ2hhdCh0ZXh0KTtcbiAgICAgIH0pO1xuICAgIH0pO1xuXG4gICAgLy8gUHJhY3RpY2UgU2NlbmFyaW9zXG4gICAgZG9jdW1lbnQucXVlcnlTZWxlY3RvckFsbDxIVE1MQnV0dG9uRWxlbWVudD4oJyNwcmFjdGljZS1iYXIgLmNoaXAtYnRuJykuZm9yRWFjaCgoYnRuKSA9PiB7XG4gICAgICBidG4uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgICAgY29uc3Qgc2MgPSBidG4uZGF0YXNldC5zY2VuYXJpbyBhcyAnZGlyZWN0JyB8ICdnbGFuY2luZycgfCAnYnJlYWsnIHwgJ2JhbmsnIHwgJ2dyYXplJztcbiAgICAgICAgaWYgKHNjKSB0aGlzLmxvYWRUZXN0U2NlbmFyaW8oc2MpO1xuICAgICAgfSk7XG4gICAgfSk7XG5cbiAgICAvLyA0LiBWSUNUT1JZIC8gR0FNRSBPVkVSIENPTlRST0xTXG4gICAgZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2J0bi1nby1ob21lJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMudm9pY2Uuc3RvcCgpO1xuICAgICAgdGhpcy5uZXQuY2FuY2VsKCk7XG4gICAgICB0aGlzLm5ldC51cGRhdGVQcmVzZW5jZSgnb25saW5lJywgdGhpcy5zZXR0aW5ncy5wcm9maWxlKTtcbiAgICAgIHRoaXMuc2hvd1NjcmVlbigndGl0bGUnKTtcbiAgICB9KTtcbiAgICBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXJlbWF0Y2gnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgaWYgKCh0aGlzLm1hdGNoVHlwZSA9PT0gJ2ZyaWVuZHMnIHx8IHRoaXMubWF0Y2hUeXBlID09PSAnb25saW5lJykgJiYgdGhpcy5uZXQuY29ubmVjdGVkICYmICF0aGlzLm5ldC5vcHBvbmVudElzQm90KSB7XG4gICAgICAgIGNvbnN0IGJ0biA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tcmVtYXRjaCcpO1xuICAgICAgICBpZiAoYnRuICYmIGJ0bi50ZXh0Q29udGVudD8uaW5jbHVkZXMoJ0FDQ0VQVCcpKSB7XG4gICAgICAgICAgdGhpcy5uZXQuc2VuZFJlbWF0Y2hBY2NlcHQoKTtcbiAgICAgICAgICB0aGlzLnN0YXJ0TWF0Y2godGhpcy5zZWxlY3RlZE1vZGUsIHRoaXMubWF0Y2hUeXBlKTtcbiAgICAgICAgfSBlbHNlIHtcbiAgICAgICAgICB0aGlzLm5ldC5zZW5kUmVtYXRjaFJlcXVlc3QoKTtcbiAgICAgICAgICBpZiAoYnRuKSBidG4udGV4dENvbnRlbnQgPSAnSU5WSVRFIFNFTlQuLi4nO1xuICAgICAgICB9XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLnN0YXJ0TWF0Y2godGhpcy5ydWxlcy5tb2RlLCB0aGlzLm1hdGNoVHlwZSk7XG4gICAgICB9XG4gICAgfSk7XG4gIH1cblxuICBwcml2YXRlIG9wZW5Nb2RhbChraW5kOiAnc2V0dGluZ3MnIHwgJ21vZGVzJyB8ICdzaG9wJyB8ICdyYW5raW5nJyB8ICdwcm9maWxlJyk6IHZvaWQge1xuICAgIGNvbnN0IHRpdGxlID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21vZGFsLXRpdGxlJykhO1xuICAgIGNvbnN0IGJvZHkgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnbW9kYWwtYm9keScpITtcbiAgICBib2R5LmlubmVySFRNTCA9ICcnO1xuICAgIHRoaXMubW9kYWxDYXJkLmNsYXNzTGlzdC50b2dnbGUoJ3Nob3AtbW9kYWwnLCBraW5kID09PSAnc2hvcCcpO1xuXG4gICAgaWYgKGtpbmQgPT09ICdzZXR0aW5ncycpIHtcbiAgICAgIHRpdGxlLnRleHRDb250ZW50ID0gJ1NFVFRJTkdTJztcbiAgICAgIGNvbnN0IG11c2ljT24gPSB0aGlzLmF1ZGlvLmlzTXVzaWNFbmFibGVkKCk7XG4gICAgICBjb25zdCBtdXNpY1BjdCA9IE1hdGgucm91bmQodGhpcy5hdWRpby5nZXRNdXNpY1ZvbHVtZSgpICogMTAwKTtcbiAgICAgIGNvbnN0IHNmeE11dGVkID0gdGhpcy5hdWRpby5pc1NmeE11dGVkKCk7XG4gICAgICBjb25zdCBjdXJyZW50V3MgPSB0aGlzLnNldHRpbmdzLndzU2VydmVyVXJsIHx8IHRoaXMubmV0LmdldEFjdGl2ZVNlcnZlclVybCgpO1xuICAgICAgY29uc3QgY29ubk1vZGUgPSB0aGlzLm5ldC5nZXRDb25uZWN0aW9uTW9kZSgpO1xuICAgICAgY29uc3QgY29ublRleHQgPVxuICAgICAgICBjb25uTW9kZSA9PT0gJ3NlcnZlcidcbiAgICAgICAgICA/ICdDb25uZWN0ZWQgdG8gTGl2ZSBTZXJ2ZXInXG4gICAgICAgICAgOiBjb25uTW9kZSA9PT0gJ2Nvbm5lY3RpbmcnXG4gICAgICAgICAgICA/ICdDb25uZWN0aW5nLi4uJ1xuICAgICAgICAgICAgOiAnTG9jYWwgVGFiIFJlbGF5IChTZXQgVVJMIGZvciBDcm9zcy1EZXZpY2UpJztcblxuICAgICAgYm9keS5pbm5lckhUTUwgPSBgXG4gICAgICAgIDxkaXYgY2xhc3M9XCJzZXR0aW5nLXJvdy1zdGFja1wiPlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJzZXR0aW5nLXJvdy10b3BcIj5cbiAgICAgICAgICAgIDxzcGFuPkxvdW5nZSBNdXNpYzwvc3Bhbj5cbiAgICAgICAgICAgIDxidXR0b24gY2xhc3M9XCJzbWFsbC1waWxsLWJ0biAke211c2ljT24gPyAnJyA6ICdvZmYnfVwiIGlkPVwibS10b2dnbGUtbXVzaWNcIj4ke211c2ljT24gPyAnT04nIDogJ09GRid9PC9idXR0b24+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cInNldHRpbmctc2xpZGVyLXJvd1wiPlxuICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJzZXR0aW5nLXNsaWRlci1sYWJlbFwiPlZvbHVtZTwvc3Bhbj5cbiAgICAgICAgICAgIDxpbnB1dFxuICAgICAgICAgICAgICB0eXBlPVwicmFuZ2VcIlxuICAgICAgICAgICAgICBjbGFzcz1cInNha3VyYS1yYW5nZVwiXG4gICAgICAgICAgICAgIGlkPVwibS1tdXNpYy12b2xcIlxuICAgICAgICAgICAgICBtaW49XCIwXCJcbiAgICAgICAgICAgICAgbWF4PVwiMTAwXCJcbiAgICAgICAgICAgICAgc3RlcD1cIjVcIlxuICAgICAgICAgICAgICB2YWx1ZT1cIiR7bXVzaWNQY3R9XCJcbiAgICAgICAgICAgICAgJHttdXNpY09uID8gJycgOiAnZGlzYWJsZWQnfVxuICAgICAgICAgICAgICBhcmlhLWxhYmVsPVwiTG91bmdlIE11c2ljIFZvbHVtZVwiXG4gICAgICAgICAgICA+XG4gICAgICAgICAgICA8c3BhbiBjbGFzcz1cInNldHRpbmctc2xpZGVyLXZhbFwiIGlkPVwibS1tdXNpYy12b2wtdmFsXCI+JHttdXNpY1BjdH0lPC9zcGFuPlxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICA8L2Rpdj5cbiAgICAgICAgPGRpdiBjbGFzcz1cInNldHRpbmctcm93XCI+XG4gICAgICAgICAgPHNwYW4+U291bmQgRWZmZWN0cyAoU0ZYKTwvc3Bhbj5cbiAgICAgICAgICA8YnV0dG9uIGNsYXNzPVwic21hbGwtcGlsbC1idG4gJHtzZnhNdXRlZCA/ICdvZmYnIDogJyd9XCIgaWQ9XCJtLXRvZ2dsZS1zZnhcIj4ke3NmeE11dGVkID8gJ01VVEVEJyA6ICdPTid9PC9idXR0b24+XG4gICAgICAgIDwvZGl2PlxuICAgICAgICA8ZGl2IGNsYXNzPVwic2V0dGluZy1yb3dcIj5cbiAgICAgICAgICA8c3Bhbj5BaW0gR3VpZGUgVHJhamVjdG9yeTwvc3Bhbj5cbiAgICAgICAgICA8YnV0dG9uIGNsYXNzPVwic21hbGwtcGlsbC1idG4gJHt0aGlzLnNldHRpbmdzLmFpbUd1aWRlID8gJycgOiAnb2ZmJ31cIiBpZD1cIm0tdG9nZ2xlLWd1aWRlXCI+JHt0aGlzLnNldHRpbmdzLmFpbUd1aWRlID8gJ09OJyA6ICdPRkYnfTwvYnV0dG9uPlxuICAgICAgICA8L2Rpdj5cbiAgICAgICAgPGRpdiBjbGFzcz1cInNldHRpbmctcm93XCI+XG4gICAgICAgICAgPHNwYW4+UnVsZSBTZXQ8L3NwYW4+XG4gICAgICAgICAgPGJ1dHRvbiBjbGFzcz1cInNtYWxsLXBpbGwtYnRuXCIgaWQ9XCJtLXRvZ2dsZS1tb2RlXCI+JHt0aGlzLnNlbGVjdGVkTW9kZS50b1VwcGVyQ2FzZSgpfTwvYnV0dG9uPlxuICAgICAgICA8L2Rpdj5cbiAgICAgICAgPGRpdiBjbGFzcz1cInNldHRpbmctcm93LXN0YWNrXCI+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cInNldHRpbmctcm93LXRvcFwiPlxuICAgICAgICAgICAgPHNwYW4+TXVsdGlwbGF5ZXIgU2VydmVyPC9zcGFuPlxuICAgICAgICAgICAgPHNwYW4gc3R5bGU9XCJmb250LXNpemU6MTFweDsgY29sb3I6dmFyKC0taW5rLW11dGVkKTtcIiBpZD1cIm0td3Mtc3RhdHVzXCI+JHtjb25uVGV4dH08L3NwYW4+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgPGRpdiBzdHlsZT1cImRpc3BsYXk6ZmxleDsgZ2FwOjZweDtcIj5cbiAgICAgICAgICAgIDxpbnB1dCBpZD1cIm0td3MtdXJsXCIgY2xhc3M9XCJmcmllbmRzLXNlYXJjaC1pbnB1dFwiIHN0eWxlPVwibWluLWhlaWdodDozNnB4OyBmb250LXNpemU6MTJweDsgcGFkZGluZzo2cHggMTBweDtcIiBwbGFjZWhvbGRlcj1cIndzczovL3lvdXItc2VydmVyLWhvc3RcIiB2YWx1ZT1cIiR7ZXNjYXBlSHRtbChjdXJyZW50V3MpfVwiIGFyaWEtbGFiZWw9XCJNdWx0aXBsYXllciBXZWJTb2NrZXQgU2VydmVyIFVSTFwiPlxuICAgICAgICAgICAgPGJ1dHRvbiBjbGFzcz1cInNtYWxsLXBpbGwtYnRuXCIgaWQ9XCJtLXdzLXNhdmVcIj5DT05ORUNUPC9idXR0b24+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgIDwvZGl2PlxuICAgICAgYDtcblxuICAgICAgY29uc3QgbXVzaWNUb2dnbGVCdG4gPSBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNtLXRvZ2dsZS1tdXNpYycpIGFzIEhUTUxCdXR0b25FbGVtZW50IHwgbnVsbDtcbiAgICAgIGNvbnN0IG11c2ljU2xpZGVyID0gYm9keS5xdWVyeVNlbGVjdG9yKCcjbS1tdXNpYy12b2wnKSBhcyBIVE1MSW5wdXRFbGVtZW50IHwgbnVsbDtcbiAgICAgIGNvbnN0IG11c2ljVm9sVmFsID0gYm9keS5xdWVyeVNlbGVjdG9yKCcjbS1tdXNpYy12b2wtdmFsJykgYXMgSFRNTEVsZW1lbnQgfCBudWxsO1xuXG4gICAgICBtdXNpY1RvZ2dsZUJ0bj8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgICAgY29uc3QgZW5hYmxlZCA9IHRoaXMuYXVkaW8udG9nZ2xlTXVzaWMoKTtcbiAgICAgICAgaWYgKGVuYWJsZWQgJiYgdGhpcy5hdWRpby5nZXRNdXNpY1ZvbHVtZSgpIDw9IDApIHtcbiAgICAgICAgICB0aGlzLmF1ZGlvLnNldE11c2ljVm9sdW1lKDAuNjUpO1xuICAgICAgICB9XG4gICAgICAgIHRoaXMuc2V0dGluZ3MubXVzaWNFbmFibGVkID0gZW5hYmxlZDtcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5tdXNpY1ZvbHVtZSA9IHRoaXMuYXVkaW8uZ2V0TXVzaWNWb2x1bWUoKTtcbiAgICAgICAgY29uc3QgcGN0ID0gTWF0aC5yb3VuZCh0aGlzLnNldHRpbmdzLm11c2ljVm9sdW1lICogMTAwKTtcbiAgICAgICAgbXVzaWNUb2dnbGVCdG4udGV4dENvbnRlbnQgPSBlbmFibGVkID8gJ09OJyA6ICdPRkYnO1xuICAgICAgICBtdXNpY1RvZ2dsZUJ0bi5jbGFzc0xpc3QudG9nZ2xlKCdvZmYnLCAhZW5hYmxlZCk7XG4gICAgICAgIGlmIChtdXNpY1NsaWRlcikge1xuICAgICAgICAgIG11c2ljU2xpZGVyLmRpc2FibGVkID0gIWVuYWJsZWQ7XG4gICAgICAgICAgbXVzaWNTbGlkZXIudmFsdWUgPSBTdHJpbmcocGN0KTtcbiAgICAgICAgfVxuICAgICAgICBpZiAobXVzaWNWb2xWYWwpIG11c2ljVm9sVmFsLnRleHRDb250ZW50ID0gYCR7cGN0fSVgO1xuICAgICAgICB0aGlzLnVwZGF0ZVRvZ2dsZUxhYmVscygpO1xuICAgICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgICAgfSk7XG5cbiAgICAgIG11c2ljU2xpZGVyPy5hZGRFdmVudExpc3RlbmVyKCdpbnB1dCcsICgpID0+IHtcbiAgICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgICBjb25zdCBwY3QgPSBNYXRoLm1heCgwLCBNYXRoLm1pbigxMDAsIE51bWJlcihtdXNpY1NsaWRlci52YWx1ZSkgfHwgMCkpO1xuICAgICAgICBjb25zdCB2b2wgPSBwY3QgLyAxMDA7XG4gICAgICAgIHRoaXMuYXVkaW8uc2V0TXVzaWNWb2x1bWUodm9sKTtcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5tdXNpY1ZvbHVtZSA9IHZvbDtcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5tdXNpY0VuYWJsZWQgPSB0aGlzLmF1ZGlvLmlzTXVzaWNFbmFibGVkKCk7XG4gICAgICAgIGlmIChtdXNpY1ZvbFZhbCkgbXVzaWNWb2xWYWwudGV4dENvbnRlbnQgPSBgJHtwY3R9JWA7XG4gICAgICAgIGlmIChtdXNpY1RvZ2dsZUJ0bikge1xuICAgICAgICAgIGNvbnN0IG9uID0gdGhpcy5zZXR0aW5ncy5tdXNpY0VuYWJsZWQgJiYgcGN0ID4gMDtcbiAgICAgICAgICBtdXNpY1RvZ2dsZUJ0bi50ZXh0Q29udGVudCA9IG9uID8gJ09OJyA6ICdPRkYnO1xuICAgICAgICAgIG11c2ljVG9nZ2xlQnRuLmNsYXNzTGlzdC50b2dnbGUoJ29mZicsICFvbik7XG4gICAgICAgIH1cbiAgICAgICAgdGhpcy51cGRhdGVUb2dnbGVMYWJlbHMoKTtcbiAgICAgIH0pO1xuXG4gICAgICBtdXNpY1NsaWRlcj8uYWRkRXZlbnRMaXN0ZW5lcignY2hhbmdlJywgKCkgPT4ge1xuICAgICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgICAgfSk7XG5cbiAgICAgIGJvZHkucXVlcnlTZWxlY3RvcignI20tdG9nZ2xlLXNmeCcpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIChlKSA9PiB7XG4gICAgICAgIGNvbnN0IGJ0biA9IGUuY3VycmVudFRhcmdldCBhcyBIVE1MRWxlbWVudDtcbiAgICAgICAgY29uc3QgbXV0ZWQgPSB0aGlzLmF1ZGlvLnRvZ2dsZVNmeE11dGUoKTtcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5zZnhNdXRlZCA9IG11dGVkO1xuICAgICAgICBidG4udGV4dENvbnRlbnQgPSBtdXRlZCA/ICdNVVRFRCcgOiAnT04nO1xuICAgICAgICBidG4uY2xhc3NMaXN0LnRvZ2dsZSgnb2ZmJywgbXV0ZWQpO1xuICAgICAgICBpZiAoIW11dGVkKSB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgICB0aGlzLnVwZGF0ZVRvZ2dsZUxhYmVscygpO1xuICAgICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgICAgfSk7XG5cbiAgICAgIGJvZHkucXVlcnlTZWxlY3RvcignI20tdG9nZ2xlLWd1aWRlJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKGUpID0+IHtcbiAgICAgICAgY29uc3QgYnRuID0gZS5jdXJyZW50VGFyZ2V0IGFzIEhUTUxFbGVtZW50O1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgICB0aGlzLnNldHRpbmdzLmFpbUd1aWRlID0gIXRoaXMuc2V0dGluZ3MuYWltR3VpZGU7XG4gICAgICAgIGJ0bi50ZXh0Q29udGVudCA9IHRoaXMuc2V0dGluZ3MuYWltR3VpZGUgPyAnT04nIDogJ09GRic7XG4gICAgICAgIGJ0bi5jbGFzc0xpc3QudG9nZ2xlKCdvZmYnLCAhdGhpcy5zZXR0aW5ncy5haW1HdWlkZSk7XG4gICAgICAgIHRoaXMudXBkYXRlVG9nZ2xlTGFiZWxzKCk7XG4gICAgICAgIHRoaXMucGVyc2lzdFNldHRpbmdzKCk7XG4gICAgICB9KTtcblxuICAgICAgYm9keS5xdWVyeVNlbGVjdG9yKCcjbS10b2dnbGUtbW9kZScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsIChlKSA9PiB7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICAgIHRoaXMuc2VsZWN0ZWRNb2RlID0gdGhpcy5zZWxlY3RlZE1vZGUgPT09ICdjbGFzc2ljJyA/ICdmcmVlc3R5bGUnIDogJ2NsYXNzaWMnO1xuICAgICAgICB0aGlzLnNldHRpbmdzLmxhc3RNb2RlID0gdGhpcy5zZWxlY3RlZE1vZGU7XG4gICAgICAgIChlLmN1cnJlbnRUYXJnZXQgYXMgSFRNTEVsZW1lbnQpLnRleHRDb250ZW50ID0gdGhpcy5zZWxlY3RlZE1vZGUudG9VcHBlckNhc2UoKTtcbiAgICAgICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICAgIH0pO1xuXG4gICAgICBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNtLXdzLXNhdmUnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICAgIGNvbnN0IGlucCA9IGJvZHkucXVlcnlTZWxlY3RvcignI20td3MtdXJsJykgYXMgSFRNTElucHV0RWxlbWVudCB8IG51bGw7XG4gICAgICAgIGNvbnN0IHVybCA9IChpbnA/LnZhbHVlIHx8ICcnKS50cmltKCk7XG4gICAgICAgIHRoaXMuc2V0dGluZ3Mud3NTZXJ2ZXJVcmwgPSB1cmw7XG4gICAgICAgIHRoaXMucGVyc2lzdFNldHRpbmdzKCk7XG4gICAgICAgIHRoaXMubmV0LnNldEN1c3RvbVNlcnZlclVybCh1cmwpO1xuICAgICAgICBjb25zdCBzdEVsID0gYm9keS5xdWVyeVNlbGVjdG9yKCcjbS13cy1zdGF0dXMnKTtcbiAgICAgICAgaWYgKHN0RWwpIHtcbiAgICAgICAgICBzdEVsLnRleHRDb250ZW50ID0gdXJsID8gJ0Nvbm5lY3RpbmcuLi4nIDogJ1N3aXRjaGVkIHRvIExvY2FsIFRhYiBSZWxheSc7XG4gICAgICAgIH1cbiAgICAgIH0pO1xuICAgIH0gZWxzZSBpZiAoa2luZCA9PT0gJ21vZGVzJykge1xuICAgICAgdGl0bGUudGV4dENvbnRlbnQgPSAnR0FNRSBNT0RFUyc7XG4gICAgICBib2R5LmlubmVySFRNTCA9IGBcbiAgICAgICAgPGJ1dHRvbiBjbGFzcz1cIm1lbnUtcGlsbC1idG4gdG9uZS1nb2xkXCIgaWQ9XCJtLW1vZGUtY2xhc3NpY1wiPlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJwaWxsLWljb24tYm94XCI+XHUyNkFBPC9kaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cInBpbGwtY29weVwiPjxzdHJvbmc+Q0xBU1NJQyBSVUxFUzwvc3Ryb25nPjxzcGFuPldoaXRlIHZzIENvY29hICsgQ292ZXIgUXVlZW48L3NwYW4+PC9kaXY+XG4gICAgICAgIDwvYnV0dG9uPlxuICAgICAgICA8YnV0dG9uIGNsYXNzPVwibWVudS1waWxsLWJ0biB0b25lLXBpbmtcIiBpZD1cIm0tbW9kZS1mcmVlXCI+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cInBpbGwtaWNvbi1ib3hcIj5cdTJCNTA8L2Rpdj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwicGlsbC1jb3B5XCI+PHN0cm9uZz5GUkVFU1RZTEUgMTIwPC9zdHJvbmc+PHNwYW4+QW55IGNvaW4gZm9yIHBvaW50cywgZmlyc3QgdG8gMTIwITwvc3Bhbj48L2Rpdj5cbiAgICAgICAgPC9idXR0b24+XG4gICAgICAgIDxidXR0b24gY2xhc3M9XCJtZW51LXBpbGwtYnRuIHRvbmUtbGF2ZW5kZXJcIiBpZD1cIm0tbW9kZS1wcmFjXCI+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cInBpbGwtaWNvbi1ib3hcIj5cdUQ4M0VcdURERUE8L2Rpdj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwicGlsbC1jb3B5XCI+PHN0cm9uZz5TT0xPIFBSQUNUSUNFPC9zdHJvbmc+PHNwYW4+RnJlZSBib2FyZCArIFBoeXNpY3MgdGVzdCBzaG90czwvc3Bhbj48L2Rpdj5cbiAgICAgICAgPC9idXR0b24+XG4gICAgICBgO1xuICAgICAgYm9keS5xdWVyeVNlbGVjdG9yKCcjbS1tb2RlLWNsYXNzaWMnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICAgIHRoaXMuc2VsZWN0ZWRNb2RlID0gJ2NsYXNzaWMnO1xuICAgICAgICB0aGlzLnNldHRpbmdzLmxhc3RNb2RlID0gJ2NsYXNzaWMnO1xuICAgICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgICAgICB0aGlzLmluZm9Nb2RhbC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICAgIH0pO1xuICAgICAgYm9keS5xdWVyeVNlbGVjdG9yKCcjbS1tb2RlLWZyZWUnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICAgIHRoaXMuc2VsZWN0ZWRNb2RlID0gJ2ZyZWVzdHlsZSc7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MubGFzdE1vZGUgPSAnZnJlZXN0eWxlJztcbiAgICAgICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICAgICAgdGhpcy5pbmZvTW9kYWwuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgICB9KTtcbiAgICAgIGJvZHkucXVlcnlTZWxlY3RvcignI20tbW9kZS1wcmFjJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgICB0aGlzLmluZm9Nb2RhbC5jbGFzc0xpc3QuYWRkKCdoaWRkZW4nKTtcbiAgICAgICAgdGhpcy5zdGFydE1hdGNoKCdwcmFjdGljZScsICdwcmFjdGljZScpO1xuICAgICAgfSk7XG4gICAgfSBlbHNlIGlmIChraW5kID09PSAnc2hvcCcpIHtcbiAgICAgIHRpdGxlLnRleHRDb250ZW50ID0gJ1NIT1AgJiBJTlZFTlRPUlknO1xuICAgICAgdGhpcy5zaG9wUHJldmlld1N0cmlrZXIgPSB0aGlzLnNldHRpbmdzLnByb2ZpbGUuc3RyaWtlclNraW47XG4gICAgICB0aGlzLnNob3BQcmV2aWV3Q29pblNldCA9IHRoaXMuc2V0dGluZ3MucHJvZmlsZS5jb2luU2V0O1xuICAgICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6ICcnLCB0b25lOiAnJyB9O1xuICAgICAgdGhpcy5yZW5kZXJTaG9wTW9kYWxCb2R5KGJvZHkpO1xuICAgIH0gZWxzZSBpZiAoa2luZCA9PT0gJ3JhbmtpbmcnKSB7XG4gICAgICB0aXRsZS50ZXh0Q29udGVudCA9ICdSQU5LSU5HJztcbiAgICAgIGNvbnN0IHAgPSB0aGlzLnNldHRpbmdzLnByb2ZpbGU7XG4gICAgICBib2R5LmlubmVySFRNTCA9IGBcbiAgICAgICAgPGRpdiBjbGFzcz1cInNldHRpbmctcm93XCI+PHNwYW4+Q3VycmVudCBMZWFndWU8L3NwYW4+PHN0cm9uZz4ke2dldExlYWd1ZU5hbWUocC50cm9waGllcyl9PC9zdHJvbmc+PC9kaXY+XG4gICAgICAgIDxkaXYgY2xhc3M9XCJzZXR0aW5nLXJvd1wiPjxzcGFuPlJhbmsgVHJvcGhpZXM8L3NwYW4+PHN0cm9uZz5cdUQ4M0NcdURGQzYgJHtmb3JtYXROdW0ocC50cm9waGllcyl9PC9zdHJvbmc+PC9kaXY+XG4gICAgICAgIDxkaXYgY2xhc3M9XCJzZXR0aW5nLXJvd1wiPjxzcGFuPk1hdGNoZXMgV29uPC9zcGFuPjxzdHJvbmc+JHt0aGlzLnNldHRpbmdzLnAxV2luc308L3N0cm9uZz48L2Rpdj5cbiAgICAgICAgPGRpdiBjbGFzcz1cInNldHRpbmctcm93XCI+PHNwYW4+QmVzdCBGcmVlc3R5bGU8L3NwYW4+PHN0cm9uZz4ke3RoaXMuc2V0dGluZ3MuYmVzdEZyZWVzdHlsZX0gcHRzPC9zdHJvbmc+PC9kaXY+XG4gICAgICBgO1xuICAgIH0gZWxzZSBpZiAoa2luZCA9PT0gJ3Byb2ZpbGUnKSB7XG4gICAgICB0aXRsZS50ZXh0Q29udGVudCA9ICdQTEFZRVIgUFJPRklMRSc7XG4gICAgICBjb25zdCBwID0gdGhpcy5zZXR0aW5ncy5wcm9maWxlO1xuICAgICAgY29uc3QgbXlUYWcgPSBnZXRGcmllbmRUYWcocC5uYW1lLCBwLnRhZyk7XG4gICAgICBib2R5LmlubmVySFRNTCA9IGBcbiAgICAgICAgPGRpdiBjbGFzcz1cInNldHRpbmctcm93XCI+XG4gICAgICAgICAgPHNwYW4+RnJpZW5kIFRhZzwvc3Bhbj5cbiAgICAgICAgICA8ZGl2IHN0eWxlPVwiZGlzcGxheTpmbGV4OyBhbGlnbi1pdGVtczpjZW50ZXI7IGdhcDo2cHg7XCI+XG4gICAgICAgICAgICA8c3Ryb25nIHN0eWxlPVwiZm9udC1mYW1pbHk6J0NhcnJvbURpc3BsYXknOyBjb2xvcjp2YXIoLS1pbmstcGx1bSk7XCI+JHtlc2NhcGVIdG1sKG15VGFnKX08L3N0cm9uZz5cbiAgICAgICAgICAgIDxidXR0b24gY2xhc3M9XCJzbWFsbC1waWxsLWJ0blwiIGlkPVwibS1jb3B5LXRhZ1wiPkNPUFk8L2J1dHRvbj5cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgPC9kaXY+XG4gICAgICAgIDxkaXYgY2xhc3M9XCJzZXR0aW5nLXJvd1wiPlxuICAgICAgICAgIDxzcGFuPkFjY291bnQgSUQ8L3NwYW4+XG4gICAgICAgICAgPHNwYW4gc3R5bGU9XCJmb250LXNpemU6MTFweDsgY29sb3I6dmFyKC0taW5rLW11dGVkKTsgZm9udC1mYW1pbHk6bW9ub3NwYWNlO1wiPiR7ZXNjYXBlSHRtbChwLmlkKX08L3NwYW4+XG4gICAgICAgIDwvZGl2PlxuICAgICAgICA8ZGl2IGNsYXNzPVwic2V0dGluZy1yb3dcIj5cbiAgICAgICAgICA8c3Bhbj5EaXNwbGF5IE5hbWU8L3NwYW4+XG4gICAgICAgICAgPGlucHV0IGlkPVwibS1uYW1lLWlucHV0XCIgY2xhc3M9XCJyb29tLWlucHV0XCIgc3R5bGU9XCJtYXgtd2lkdGg6MTcwcHg7IGZvbnQtc2l6ZToxNHB4OyBsZXR0ZXItc3BhY2luZzowLjVweDtcIiBtYXhsZW5ndGg9XCIxMlwiIHZhbHVlPVwiJHtlc2NhcGVIdG1sKHAubmFtZSl9XCI+XG4gICAgICAgIDwvZGl2PlxuICAgICAgICA8ZGl2IGNsYXNzPVwic2V0dGluZy1yb3dcIj5cbiAgICAgICAgICA8c3Bhbj5BdmF0YXI8L3NwYW4+XG4gICAgICAgICAgPGRpdiBzdHlsZT1cImRpc3BsYXk6ZmxleDsgZ2FwOjhweDtcIj5cbiAgICAgICAgICAgIDxidXR0b24gY2xhc3M9XCJzbWFsbC1waWxsLWJ0blwiIGlkPVwibS1hdi1ib3lcIj5Cb3k8L2J1dHRvbj5cbiAgICAgICAgICAgIDxidXR0b24gY2xhc3M9XCJzbWFsbC1waWxsLWJ0blwiIGlkPVwibS1hdi1naXJsXCI+R2lybDwvYnV0dG9uPlxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICA8L2Rpdj5cbiAgICAgICAgPGJ1dHRvbiBjbGFzcz1cImNvcmFsLWN0YS1idG5cIiBpZD1cIm0tc2F2ZS1wcm9maWxlXCIgc3R5bGU9XCJ3aWR0aDoxMDAlO1wiPlNBVkUgUFJPRklMRTwvYnV0dG9uPlxuICAgICAgYDtcbiAgICAgIGJvZHkucXVlcnlTZWxlY3RvcignI20tY29weS10YWcnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICAgIGlmIChuYXZpZ2F0b3IuY2xpcGJvYXJkKSB7XG4gICAgICAgICAgbmF2aWdhdG9yLmNsaXBib2FyZC53cml0ZVRleHQobXlUYWcpLmNhdGNoKCgpID0+IHt9KTtcbiAgICAgICAgfVxuICAgICAgICBjb25zdCBidG4gPSBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNtLWNvcHktdGFnJyk7XG4gICAgICAgIGlmIChidG4pIGJ0bi50ZXh0Q29udGVudCA9ICdDT1BJRUQhJztcbiAgICAgIH0pO1xuICAgICAgYm9keS5xdWVyeVNlbGVjdG9yKCcjbS1hdi1ib3knKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5hdmF0YXIgPSAnYXNzZXRzL2F2YXRhcl9ib3kucG5nJztcbiAgICAgICAgdGhpcy51cGRhdGVQcm9maWxlVUkoKTtcbiAgICAgIH0pO1xuICAgICAgYm9keS5xdWVyeVNlbGVjdG9yKCcjbS1hdi1naXJsJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUuYXZhdGFyID0gJ2Fzc2V0cy9hdmF0YXJfZ2lybC5wbmcnO1xuICAgICAgICB0aGlzLnVwZGF0ZVByb2ZpbGVVSSgpO1xuICAgICAgfSk7XG4gICAgICBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNtLXNhdmUtcHJvZmlsZScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgICAgY29uc3QgaW5wID0gYm9keS5xdWVyeVNlbGVjdG9yKCcjbS1uYW1lLWlucHV0JykgYXMgSFRNTElucHV0RWxlbWVudDtcbiAgICAgICAgaWYgKGlucCAmJiBpbnAudmFsdWUudHJpbSgpKSB7XG4gICAgICAgICAgY29uc3QgY2xlYW5OYW1lID0gaW5wLnZhbHVlXG4gICAgICAgICAgICAudHJpbSgpXG4gICAgICAgICAgICAudG9VcHBlckNhc2UoKVxuICAgICAgICAgICAgLnJlcGxhY2UoL1teQS1aMC05XyAtXS9nLCAnJylcbiAgICAgICAgICAgIC5yZXBsYWNlKC9cXHMrL2csICdfJylcbiAgICAgICAgICAgIC5zbGljZSgwLCAxMik7XG4gICAgICAgICAgaWYgKGNsZWFuTmFtZS5sZW5ndGggPj0gMikge1xuICAgICAgICAgICAgdGhpcy5zZXR0aW5ncy5wcm9maWxlLm5hbWUgPSBjbGVhbk5hbWU7XG4gICAgICAgICAgfVxuICAgICAgICB9XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5pbml0aWFsaXplZCA9IHRydWU7XG4gICAgICAgIHRoaXMucGVyc2lzdFNldHRpbmdzKCk7XG4gICAgICAgIHRoaXMudXBkYXRlUHJvZmlsZVVJKCk7XG4gICAgICAgIHRoaXMubmV0LnJlZ2lzdGVyUHJvZmlsZSh0aGlzLnNldHRpbmdzLnByb2ZpbGUsICdvbmxpbmUnKTtcbiAgICAgICAgdGhpcy5pbmZvTW9kYWwuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG4gICAgICB9KTtcbiAgICB9XG5cbiAgICB0aGlzLmluZm9Nb2RhbC5jbGFzc0xpc3QucmVtb3ZlKCdoaWRkZW4nKTtcbiAgfVxuXG4gIHByaXZhdGUgcmVuZGVyU2hvcE1vZGFsQm9keShib2R5OiBIVE1MRWxlbWVudCk6IHZvaWQge1xuICAgIGNvbnN0IHAgPSB0aGlzLnNldHRpbmdzLnByb2ZpbGU7XG4gICAgY29uc3QgaXNTdHJpa2VycyA9IHRoaXMuc2hvcFRhYiA9PT0gJ3N0cmlrZXJzJztcbiAgICBjb25zdCBzdHJpa2VyRGVmID0gZ2V0U3RyaWtlckRlZih0aGlzLnNob3BQcmV2aWV3U3RyaWtlcik7XG4gICAgY29uc3QgY29pbkRlZiA9IGdldENvaW5TZXREZWYodGhpcy5zaG9wUHJldmlld0NvaW5TZXQpO1xuXG4gICAgY29uc3Qgb3duZWQgPSBpc1N0cmlrZXJzXG4gICAgICA/IHAudW5sb2NrZWRTdHJpa2Vycy5pbmNsdWRlcyhzdHJpa2VyRGVmLmlkKVxuICAgICAgOiBwLnVubG9ja2VkQ29pblNldHMuaW5jbHVkZXMoY29pbkRlZi5pZCk7XG4gICAgY29uc3QgZXF1aXBwZWQgPSBpc1N0cmlrZXJzXG4gICAgICA/IHAuc3RyaWtlclNraW4gPT09IHN0cmlrZXJEZWYuaWRcbiAgICAgIDogcC5jb2luU2V0ID09PSBjb2luRGVmLmlkO1xuICAgIGNvbnN0IGFjdGl2ZUl0ZW0gPSBpc1N0cmlrZXJzID8gc3RyaWtlckRlZiA6IGNvaW5EZWY7XG5cbiAgICBjb25zdCByZW5kZXJQaXBzID0gKHZhbDogbnVtYmVyKSA9PlxuICAgICAgQXJyYXkuZnJvbSh7IGxlbmd0aDogNSB9LCAoXywgaSkgPT4gYDxzcGFuIGNsYXNzPVwic3RhdC1waXAgJHtpIDwgdmFsID8gJ2ZpbGxlZCcgOiAnJ31cIj48L3NwYW4+YCkuam9pbignJyk7XG5cbiAgICBjb25zdCBhY3Rpb25MYWJlbCA9IGVxdWlwcGVkXG4gICAgICA/ICdcdTI3MTMgRVFVSVBQRUQnXG4gICAgICA6IG93bmVkXG4gICAgICAgID8gJ0VRVUlQJ1xuICAgICAgICA6IGBCVVkgJHthY3RpdmVJdGVtLmN1cnJlbmN5ID09PSAnZ2VtcycgPyAnXHUyNjY2JyA6ICdcdTI2MDUnfSAke2Zvcm1hdE51bShhY3RpdmVJdGVtLnByaWNlKX1gO1xuXG4gICAgYm9keS5pbm5lckhUTUwgPSBgXG4gICAgICA8ZGl2IGNsYXNzPVwic2hvcC1oZWFkZXItd2FsbGV0XCI+XG4gICAgICAgIDxzcGFuIGNsYXNzPVwiY3VycmVuY3ktcGlsbFwiPjxzcGFuIGNsYXNzPVwiY29pbi1pY29uXCI+XHUyNjA1PC9zcGFuPjxzcGFuPiR7Zm9ybWF0TnVtKHAuY29pbnMpfTwvc3Bhbj48L3NwYW4+XG4gICAgICAgIDxzcGFuIGNsYXNzPVwiY3VycmVuY3ktcGlsbFwiPjxzcGFuIGNsYXNzPVwiZ2VtLWljb25cIj5cdTI2NjY8L3NwYW4+PHNwYW4+JHtmb3JtYXROdW0ocC5nZW1zKX08L3NwYW4+PC9zcGFuPlxuICAgICAgPC9kaXY+XG5cbiAgICAgIDxkaXYgY2xhc3M9XCJzaG9wLXRhYnNcIj5cbiAgICAgICAgPGJ1dHRvbiBjbGFzcz1cInNob3AtdGFiLWJ0biAke2lzU3RyaWtlcnMgPyAnYWN0aXZlJyA6ICcnfVwiIGlkPVwic2hvcC10YWItc3RyaWtlcnNcIj5cdTI2QTEgU1RSSUtFUlMgKCR7U1RSSUtFUl9DQVRBTE9HLmxlbmd0aH0pPC9idXR0b24+XG4gICAgICAgIDxidXR0b24gY2xhc3M9XCJzaG9wLXRhYi1idG4gJHshaXNTdHJpa2VycyA/ICdhY3RpdmUnIDogJyd9XCIgaWQ9XCJzaG9wLXRhYi1jb2luc1wiPlx1RDgzRVx1REU5OSBDT0lOIFNFVFMgKCR7Q09JTl9TRVRfQ0FUQUxPRy5sZW5ndGh9KTwvYnV0dG9uPlxuICAgICAgPC9kaXY+XG5cbiAgICAgIDxkaXYgY2xhc3M9XCJzaG9wLXByZXZpZXctY2FyZFwiPlxuICAgICAgICA8ZGl2IGNsYXNzPVwic2hvcC1wcmV2aWV3LXRvcFwiPlxuICAgICAgICAgIDxjYW52YXMgaWQ9XCJzaG9wLXByZXZpZXctY2FudmFzXCI+PC9jYW52YXM+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cInNob3AtcHJldmlldy1pbmZvXCI+XG4gICAgICAgICAgICA8ZGl2IGNsYXNzPVwic2hvcC1wcmV2aWV3LXRpdGxlLXJvd1wiPlxuICAgICAgICAgICAgICA8c3BhbiBjbGFzcz1cInNob3AtcHJldmlldy1uYW1lXCI+JHthY3RpdmVJdGVtLm5hbWV9PC9zcGFuPlxuICAgICAgICAgICAgICA8c3BhbiBjbGFzcz1cInJhcml0eS1waWxsIHJhcml0eS0ke2FjdGl2ZUl0ZW0ucmFyaXR5fVwiPiR7YWN0aXZlSXRlbS5yYXJpdHl9PC9zcGFuPlxuICAgICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgICA8c3BhbiBjbGFzcz1cInNob3AtcHJldmlldy10aGVtZVwiPiR7YWN0aXZlSXRlbS50aGVtZX08L3NwYW4+XG4gICAgICAgICAgICAke1xuICAgICAgICAgICAgICBpc1N0cmlrZXJzXG4gICAgICAgICAgICAgICAgPyBgPHNwYW4gY2xhc3M9XCJzaG9wLXBlcmstYmFkZ2VcIj5cdTI3MjggJHtzdHJpa2VyRGVmLnBlcmtMYWJlbH08L3NwYW4+YFxuICAgICAgICAgICAgICAgIDogYDxzcGFuIGNsYXNzPVwic2hvcC1wZXJrLWJhZGdlXCI+XHVEODNDXHVERkE4IEZ1bGwgQm9hcmQgU2V0OiBMaWdodCBcdTIwMjIgRGFyayBcdTIwMjIgUXVlZW48L3NwYW4+YFxuICAgICAgICAgICAgfVxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICA8L2Rpdj5cblxuICAgICAgICAke1xuICAgICAgICAgIGlzU3RyaWtlcnNcbiAgICAgICAgICAgID8gYDxkaXYgY2xhc3M9XCJzaG9wLXN0YXRzLXJvd1wiPlxuICAgICAgICAgICAgICAgIDxkaXYgY2xhc3M9XCJzaG9wLXN0YXQtaXRlbVwiPjxzcGFuPlBPV0VSPC9zcGFuPjxkaXYgY2xhc3M9XCJzdGF0LXBpcHNcIj4ke3JlbmRlclBpcHMoc3RyaWtlckRlZi5zdGF0cy5wb3dlcil9PC9kaXY+PC9kaXY+XG4gICAgICAgICAgICAgICAgPGRpdiBjbGFzcz1cInNob3Atc3RhdC1pdGVtXCI+PHNwYW4+QUlNPC9zcGFuPjxkaXYgY2xhc3M9XCJzdGF0LXBpcHNcIj4ke3JlbmRlclBpcHMoc3RyaWtlckRlZi5zdGF0cy5haW0pfTwvZGl2PjwvZGl2PlxuICAgICAgICAgICAgICAgIDxkaXYgY2xhc3M9XCJzaG9wLXN0YXQtaXRlbVwiPjxzcGFuPlNQSU48L3NwYW4+PGRpdiBjbGFzcz1cInN0YXQtcGlwc1wiPiR7cmVuZGVyUGlwcyhzdHJpa2VyRGVmLnN0YXRzLnNwaW4pfTwvZGl2PjwvZGl2PlxuICAgICAgICAgICAgICA8L2Rpdj5gXG4gICAgICAgICAgICA6ICcnXG4gICAgICAgIH1cblxuICAgICAgICA8ZGl2IGNsYXNzPVwic2hvcC1wcmV2aWV3LWFjdGlvbnNcIj5cbiAgICAgICAgICA8c3BhbiBjbGFzcz1cInNob3Atc3RhdHVzLW1zZyAke3RoaXMuc2hvcEZlZWRiYWNrLnRvbmV9XCI+JHtcbiAgICAgICAgICAgIHRoaXMuc2hvcEZlZWRiYWNrLnRleHQgfHxcbiAgICAgICAgICAgIChlcXVpcHBlZFxuICAgICAgICAgICAgICA/ICdBY3RpdmUgb24geW91ciBjYXJyb20gYm9hcmQhJ1xuICAgICAgICAgICAgICA6IG93bmVkXG4gICAgICAgICAgICAgICAgPyAnVW5sb2NrZWQgaW4geW91ciBjb2xsZWN0aW9uLidcbiAgICAgICAgICAgICAgICA6ICdFYXJuIENvaW5zICYgR2VtcyBieSBwbGF5aW5nIG1hdGNoZXMhJylcbiAgICAgICAgICB9PC9zcGFuPlxuICAgICAgICAgIDxidXR0b24gY2xhc3M9XCJzbWFsbC1waWxsLWJ0blwiIGlkPVwic2hvcC1wcmltYXJ5LWFjdGlvblwiICR7ZXF1aXBwZWQgPyAnZGlzYWJsZWQgc3R5bGU9XCJvcGFjaXR5OjAuNzU7IGN1cnNvcjpkZWZhdWx0O1wiJyA6ICcnfT4ke2FjdGlvbkxhYmVsfTwvYnV0dG9uPlxuICAgICAgICA8L2Rpdj5cbiAgICAgIDwvZGl2PlxuXG4gICAgICA8ZGl2IGNsYXNzPVwic2hvcC1pdGVtcy1ncmlkXCIgaWQ9XCJzaG9wLWl0ZW1zLWdyaWRcIj48L2Rpdj5cbiAgICBgO1xuXG4gICAgLy8gRHJhdyBsaXZlIGhpZ2gtRFBJIHByZXZpZXcgY2FudmFzXG4gICAgY29uc3QgcHJldkNhbnZhcyA9IGJvZHkucXVlcnlTZWxlY3RvcignI3Nob3AtcHJldmlldy1jYW52YXMnKSBhcyBIVE1MQ2FudmFzRWxlbWVudCB8IG51bGw7XG4gICAgaWYgKHByZXZDYW52YXMpIHtcbiAgICAgIHJlcXVlc3RBbmltYXRpb25GcmFtZSgoKSA9PiB7XG4gICAgICAgIHRoaXMucHJldmlld1JlbmRlcmVyLnJlbmRlckNvc21ldGljUHJldmlldyhcbiAgICAgICAgICBwcmV2Q2FudmFzLFxuICAgICAgICAgIHRoaXMuc2hvcFByZXZpZXdTdHJpa2VyLFxuICAgICAgICAgIHRoaXMuc2hvcFByZXZpZXdDb2luU2V0LFxuICAgICAgICAgIGlzU3RyaWtlcnMgPyAnc3RyaWtlcicgOiAnY29pbnMnXG4gICAgICAgICk7XG4gICAgICB9KTtcbiAgICB9XG5cbiAgICAvLyBUYWJzXG4gICAgYm9keS5xdWVyeVNlbGVjdG9yKCcjc2hvcC10YWItc3RyaWtlcnMnKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgdGhpcy5zaG9wVGFiID0gJ3N0cmlrZXJzJztcbiAgICAgIHRoaXMuc2hvcEZlZWRiYWNrID0geyB0ZXh0OiAnJywgdG9uZTogJycgfTtcbiAgICAgIHRoaXMucmVuZGVyU2hvcE1vZGFsQm9keShib2R5KTtcbiAgICB9KTtcbiAgICBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNzaG9wLXRhYi1jb2lucycpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICB0aGlzLnNob3BUYWIgPSAnY29pbnMnO1xuICAgICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6ICcnLCB0b25lOiAnJyB9O1xuICAgICAgdGhpcy5yZW5kZXJTaG9wTW9kYWxCb2R5KGJvZHkpO1xuICAgIH0pO1xuXG4gICAgLy8gUHJpbWFyeSBCdXkgLyBFcXVpcCBidXR0b25cbiAgICBib2R5LnF1ZXJ5U2VsZWN0b3IoJyNzaG9wLXByaW1hcnktYWN0aW9uJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgaWYgKGlzU3RyaWtlcnMpIHtcbiAgICAgICAgdGhpcy5oYW5kbGVTdHJpa2VyQWN0aW9uKHN0cmlrZXJEZWYuaWQsIGJvZHkpO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy5oYW5kbGVDb2luU2V0QWN0aW9uKGNvaW5EZWYuaWQsIGJvZHkpO1xuICAgICAgfVxuICAgIH0pO1xuXG4gICAgLy8gUG9wdWxhdGUgaXRlbSBncmlkXG4gICAgY29uc3QgZ3JpZCA9IGJvZHkucXVlcnlTZWxlY3RvcignI3Nob3AtaXRlbXMtZ3JpZCcpITtcbiAgICBpZiAoaXNTdHJpa2Vycykge1xuICAgICAgZm9yIChjb25zdCBzIG9mIFNUUklLRVJfQ0FUQUxPRykge1xuICAgICAgICBjb25zdCBpc093bmVkID0gcC51bmxvY2tlZFN0cmlrZXJzLmluY2x1ZGVzKHMuaWQpO1xuICAgICAgICBjb25zdCBpc0VxID0gcC5zdHJpa2VyU2tpbiA9PT0gcy5pZDtcbiAgICAgICAgY29uc3QgaXNQcmV2ID0gdGhpcy5zaG9wUHJldmlld1N0cmlrZXIgPT09IHMuaWQ7XG4gICAgICAgIGNvbnN0IGNhcmQgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdidXR0b24nKTtcbiAgICAgICAgY2FyZC5jbGFzc05hbWUgPSBgc2hvcC1jYXJkICR7aXNQcmV2ID8gJ3ByZXZpZXdpbmcnIDogJyd9ICR7aXNFcSA/ICdlcXVpcHBlZCcgOiAnJ31gO1xuICAgICAgICBjb25zdCB0YWdDbGFzcyA9IGlzRXEgPyAnZXF1aXBwZWQnIDogaXNPd25lZCA/ICdvd25lZCcgOiBzLmN1cnJlbmN5ID09PSAnZ2VtcycgPyAnZ2VtcycgOiAnJztcbiAgICAgICAgY29uc3QgdGFnVGV4dCA9IGlzRXFcbiAgICAgICAgICA/ICdFUVVJUFBFRCdcbiAgICAgICAgICA6IGlzT3duZWRcbiAgICAgICAgICAgID8gJ09XTkVEJ1xuICAgICAgICAgICAgOiBgJHtzLmN1cnJlbmN5ID09PSAnZ2VtcycgPyAnXHUyNjY2JyA6ICdcdTI2MDUnfSAke2Zvcm1hdE51bShzLnByaWNlKX1gO1xuICAgICAgICBjYXJkLmlubmVySFRNTCA9IGBcbiAgICAgICAgICA8ZGl2IGNsYXNzPVwic2hvcC1zd2F0Y2gtcm93XCI+XG4gICAgICAgICAgICA8c3BhbiBjbGFzcz1cInNob3AtbWluaS1jaXJjbGUgbGdcIiBzdHlsZT1cImJhY2tncm91bmQ6cmFkaWFsLWdyYWRpZW50KGNpcmNsZSBhdCAzNSUgMzUlLCAke3MucGFsZXR0ZS5jMH0sICR7cy5wYWxldHRlLmMxfSA2MiUsICR7cy5wYWxldHRlLmMyfSk7IGJvcmRlci1jb2xvcjoke3MucGFsZXR0ZS5yaW19O1wiPjwvc3Bhbj5cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICA8c3BhbiBjbGFzcz1cInNob3AtY2FyZC1uYW1lXCI+JHtzLm5hbWV9PC9zcGFuPlxuICAgICAgICAgIDxzcGFuIGNsYXNzPVwic2hvcC1wcmljZS10YWcgJHt0YWdDbGFzc31cIj4ke3RhZ1RleHR9PC9zcGFuPlxuICAgICAgICBgO1xuICAgICAgICBjYXJkLmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgICAgICAgdGhpcy5zaG9wUHJldmlld1N0cmlrZXIgPSBzLmlkO1xuICAgICAgICAgIHRoaXMuc2hvcEZlZWRiYWNrID0geyB0ZXh0OiAnJywgdG9uZTogJycgfTtcbiAgICAgICAgICB0aGlzLnJlbmRlclNob3BNb2RhbEJvZHkoYm9keSk7XG4gICAgICAgIH0pO1xuICAgICAgICBncmlkLmFwcGVuZENoaWxkKGNhcmQpO1xuICAgICAgfVxuICAgIH0gZWxzZSB7XG4gICAgICBmb3IgKGNvbnN0IGMgb2YgQ09JTl9TRVRfQ0FUQUxPRykge1xuICAgICAgICBjb25zdCBpc093bmVkID0gcC51bmxvY2tlZENvaW5TZXRzLmluY2x1ZGVzKGMuaWQpO1xuICAgICAgICBjb25zdCBpc0VxID0gcC5jb2luU2V0ID09PSBjLmlkO1xuICAgICAgICBjb25zdCBpc1ByZXYgPSB0aGlzLnNob3BQcmV2aWV3Q29pblNldCA9PT0gYy5pZDtcbiAgICAgICAgY29uc3QgY2FyZCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2J1dHRvbicpO1xuICAgICAgICBjYXJkLmNsYXNzTmFtZSA9IGBzaG9wLWNhcmQgJHtpc1ByZXYgPyAncHJldmlld2luZycgOiAnJ30gJHtpc0VxID8gJ2VxdWlwcGVkJyA6ICcnfWA7XG4gICAgICAgIGNvbnN0IHRhZ0NsYXNzID0gaXNFcSA/ICdlcXVpcHBlZCcgOiBpc093bmVkID8gJ293bmVkJyA6IGMuY3VycmVuY3kgPT09ICdnZW1zJyA/ICdnZW1zJyA6ICcnO1xuICAgICAgICBjb25zdCB0YWdUZXh0ID0gaXNFcVxuICAgICAgICAgID8gJ0VRVUlQUEVEJ1xuICAgICAgICAgIDogaXNPd25lZFxuICAgICAgICAgICAgPyAnT1dORUQnXG4gICAgICAgICAgICA6IGAke2MuY3VycmVuY3kgPT09ICdnZW1zJyA/ICdcdTI2NjYnIDogJ1x1MjYwNSd9ICR7Zm9ybWF0TnVtKGMucHJpY2UpfWA7XG4gICAgICAgIGNhcmQuaW5uZXJIVE1MID0gYFxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJzaG9wLXN3YXRjaC1yb3dcIj5cbiAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwic2hvcC1taW5pLWNpcmNsZVwiIHN0eWxlPVwiYmFja2dyb3VuZDpyYWRpYWwtZ3JhZGllbnQoY2lyY2xlIGF0IDM1JSAzNSUsICR7Yy5saWdodC5jMH0sICR7Yy5saWdodC5jMX0gNjglLCAke2MubGlnaHQuYzJ9KTsgYm9yZGVyLWNvbG9yOiR7Yy5saWdodC5yaW19O1wiPjwvc3Bhbj5cbiAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwic2hvcC1taW5pLWNpcmNsZVwiIHN0eWxlPVwiYmFja2dyb3VuZDpyYWRpYWwtZ3JhZGllbnQoY2lyY2xlIGF0IDM1JSAzNSUsICR7Yy5xdWVlbi5jMH0sICR7Yy5xdWVlbi5jMX0gNjglLCAke2MucXVlZW4uYzJ9KTsgYm9yZGVyLWNvbG9yOiR7Yy5xdWVlbi5yaW19O1wiPjwvc3Bhbj5cbiAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwic2hvcC1taW5pLWNpcmNsZVwiIHN0eWxlPVwiYmFja2dyb3VuZDpyYWRpYWwtZ3JhZGllbnQoY2lyY2xlIGF0IDM1JSAzNSUsICR7Yy5kYXJrLmMwfSwgJHtjLmRhcmsuYzF9IDY4JSwgJHtjLmRhcmsuYzJ9KTsgYm9yZGVyLWNvbG9yOiR7Yy5kYXJrLnJpbX07XCI+PC9zcGFuPlxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICAgIDxzcGFuIGNsYXNzPVwic2hvcC1jYXJkLW5hbWVcIj4ke2MubmFtZX08L3NwYW4+XG4gICAgICAgICAgPHNwYW4gY2xhc3M9XCJzaG9wLXByaWNlLXRhZyAke3RhZ0NsYXNzfVwiPiR7dGFnVGV4dH08L3NwYW4+XG4gICAgICAgIGA7XG4gICAgICAgIGNhcmQuYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgICAgICB0aGlzLnNob3BQcmV2aWV3Q29pblNldCA9IGMuaWQ7XG4gICAgICAgICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6ICcnLCB0b25lOiAnJyB9O1xuICAgICAgICAgIHRoaXMucmVuZGVyU2hvcE1vZGFsQm9keShib2R5KTtcbiAgICAgICAgfSk7XG4gICAgICAgIGdyaWQuYXBwZW5kQ2hpbGQoY2FyZCk7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBoYW5kbGVTdHJpa2VyQWN0aW9uKGlkOiBTdHJpa2VyU2tpbiwgYm9keTogSFRNTEVsZW1lbnQpOiB2b2lkIHtcbiAgICBjb25zdCBwID0gdGhpcy5zZXR0aW5ncy5wcm9maWxlO1xuICAgIGNvbnN0IGRlZiA9IGdldFN0cmlrZXJEZWYoaWQpO1xuICAgIGlmIChwLnVubG9ja2VkU3RyaWtlcnMuaW5jbHVkZXMoaWQpKSB7XG4gICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgcC5zdHJpa2VyU2tpbiA9IGlkO1xuICAgICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6IGAke2RlZi5uYW1lfSBlcXVpcHBlZCFgLCB0b25lOiAnb2snIH07XG4gICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgICAgdGhpcy51cGRhdGVQcm9maWxlVUkoKTtcbiAgICAgIHRoaXMucmVuZGVyU2hvcE1vZGFsQm9keShib2R5KTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBpZiAoZGVmLmN1cnJlbmN5ID09PSAnZ2VtcycpIHtcbiAgICAgIGlmIChwLmdlbXMgPCBkZWYucHJpY2UpIHtcbiAgICAgICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6IGBOZWVkICR7Zm9ybWF0TnVtKGRlZi5wcmljZSAtIHAuZ2Vtcyl9IG1vcmUgXHUyNjY2IEdlbXMhYCwgdG9uZTogJ2VycicgfTtcbiAgICAgICAgdGhpcy5yZW5kZXJTaG9wTW9kYWxCb2R5KGJvZHkpO1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG4gICAgICBwLmdlbXMgLT0gZGVmLnByaWNlO1xuICAgIH0gZWxzZSB7XG4gICAgICBpZiAocC5jb2lucyA8IGRlZi5wcmljZSkge1xuICAgICAgICB0aGlzLnNob3BGZWVkYmFjayA9IHsgdGV4dDogYE5lZWQgJHtmb3JtYXROdW0oZGVmLnByaWNlIC0gcC5jb2lucyl9IG1vcmUgXHUyNjA1IENvaW5zIWAsIHRvbmU6ICdlcnInIH07XG4gICAgICAgIHRoaXMucmVuZGVyU2hvcE1vZGFsQm9keShib2R5KTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgcC5jb2lucyAtPSBkZWYucHJpY2U7XG4gICAgfVxuXG4gICAgcC51bmxvY2tlZFN0cmlrZXJzLnB1c2goaWQpO1xuICAgIHAuc3RyaWtlclNraW4gPSBpZDtcbiAgICB0aGlzLmF1ZGlvLnBsYXlWaWN0b3J5KCk7XG4gICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6IGBVbmxvY2tlZCAmIGVxdWlwcGVkICR7ZGVmLm5hbWV9IWAsIHRvbmU6ICdvaycgfTtcbiAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgIHRoaXMudXBkYXRlUHJvZmlsZVVJKCk7XG4gICAgdGhpcy5yZW5kZXJTaG9wTW9kYWxCb2R5KGJvZHkpO1xuICB9XG5cbiAgcHJpdmF0ZSBoYW5kbGVDb2luU2V0QWN0aW9uKGlkOiBDb2luU2V0SWQsIGJvZHk6IEhUTUxFbGVtZW50KTogdm9pZCB7XG4gICAgY29uc3QgcCA9IHRoaXMuc2V0dGluZ3MucHJvZmlsZTtcbiAgICBjb25zdCBkZWYgPSBnZXRDb2luU2V0RGVmKGlkKTtcbiAgICBpZiAocC51bmxvY2tlZENvaW5TZXRzLmluY2x1ZGVzKGlkKSkge1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHAuY29pblNldCA9IGlkO1xuICAgICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6IGAke2RlZi5uYW1lfSBjb2luIHNldCBlcXVpcHBlZCFgLCB0b25lOiAnb2snIH07XG4gICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgICAgdGhpcy51cGRhdGVQcm9maWxlVUkoKTtcbiAgICAgIHRoaXMucmVuZGVyU2hvcE1vZGFsQm9keShib2R5KTtcbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBpZiAoZGVmLmN1cnJlbmN5ID09PSAnZ2VtcycpIHtcbiAgICAgIGlmIChwLmdlbXMgPCBkZWYucHJpY2UpIHtcbiAgICAgICAgdGhpcy5zaG9wRmVlZGJhY2sgPSB7IHRleHQ6IGBOZWVkICR7Zm9ybWF0TnVtKGRlZi5wcmljZSAtIHAuZ2Vtcyl9IG1vcmUgXHUyNjY2IEdlbXMhYCwgdG9uZTogJ2VycicgfTtcbiAgICAgICAgdGhpcy5yZW5kZXJTaG9wTW9kYWxCb2R5KGJvZHkpO1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG4gICAgICBwLmdlbXMgLT0gZGVmLnByaWNlO1xuICAgIH0gZWxzZSB7XG4gICAgICBpZiAocC5jb2lucyA8IGRlZi5wcmljZSkge1xuICAgICAgICB0aGlzLnNob3BGZWVkYmFjayA9IHsgdGV4dDogYE5lZWQgJHtmb3JtYXROdW0oZGVmLnByaWNlIC0gcC5jb2lucyl9IG1vcmUgXHUyNjA1IENvaW5zIWAsIHRvbmU6ICdlcnInIH07XG4gICAgICAgIHRoaXMucmVuZGVyU2hvcE1vZGFsQm9keShib2R5KTtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuICAgICAgcC5jb2lucyAtPSBkZWYucHJpY2U7XG4gICAgfVxuXG4gICAgcC51bmxvY2tlZENvaW5TZXRzLnB1c2goaWQpO1xuICAgIHAuY29pblNldCA9IGlkO1xuICAgIHRoaXMuYXVkaW8ucGxheVZpY3RvcnkoKTtcbiAgICB0aGlzLnNob3BGZWVkYmFjayA9IHsgdGV4dDogYFVubG9ja2VkICYgZXF1aXBwZWQgJHtkZWYubmFtZX0hYCwgdG9uZTogJ29rJyB9O1xuICAgIHRoaXMucGVyc2lzdFNldHRpbmdzKCk7XG4gICAgdGhpcy51cGRhdGVQcm9maWxlVUkoKTtcbiAgICB0aGlzLnJlbmRlclNob3BNb2RhbEJvZHkoYm9keSk7XG4gIH1cblxuICBwcml2YXRlIHVwZGF0ZVZvaWNlVUkoc25hcDogVm9pY2VTdGF0ZVNuYXBzaG90KTogdm9pZCB7XG4gICAgY29uc3QgaXNIdW1hbk1wID1cbiAgICAgICh0aGlzLm1hdGNoVHlwZSA9PT0gJ29ubGluZScgfHwgdGhpcy5tYXRjaFR5cGUgPT09ICdmcmllbmRzJykgJiZcbiAgICAgIHRoaXMubmV0LmNvbm5lY3RlZCAmJlxuICAgICAgIXRoaXMubmV0Lm9wcG9uZW50SXNCb3Q7XG5cbiAgICAvLyBHYW1lcGxheSBIVUQgTWljIGJ1dHRvblxuICAgIGNvbnN0IGh1ZE1pYyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tdm9pY2UtbWljJyk7XG4gICAgaWYgKGh1ZE1pYykge1xuICAgICAgY29uc3Qgc2hvd0h1ZE1pYyA9IHRoaXMudWlTY3JlZW4gPT09ICdwbGF5aW5nJyAmJiBpc0h1bWFuTXA7XG4gICAgICBodWRNaWMuY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgIXNob3dIdWRNaWMpO1xuICAgICAgaHVkTWljLmNsYXNzTGlzdC50b2dnbGUoJ21pYy1saXZlJywgc25hcC5taWNPbik7XG4gICAgICBodWRNaWMuY2xhc3NMaXN0LnRvZ2dsZSgnc3BlYWtpbmcnLCBzbmFwLmxvY2FsU3BlYWtpbmcpO1xuICAgICAgaHVkTWljLnRleHRDb250ZW50ID0gc25hcC5taWNPbiA/ICdcdUQ4M0NcdURGOTlcdUZFMEYnIDogJ1x1RDgzRFx1REQwNyc7XG4gICAgICBodWRNaWMudGl0bGUgPSBgVm9pY2UgQ2hhdDogJHtzbmFwLnN0YXR1c1RleHR9YDtcbiAgICB9XG5cbiAgICAvLyBGcmllbmRzIExvYmJ5IE1pYyBidXR0b25cbiAgICBjb25zdCBmck1pYyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZnItdm9pY2UnKTtcbiAgICBjb25zdCBmckxhYmVsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZyLXZvaWNlLWxhYmVsJyk7XG4gICAgaWYgKGZyTWljKSB7XG4gICAgICBmck1pYy5jbGFzc0xpc3QudG9nZ2xlKCdtaWMtbGl2ZScsIHNuYXAubWljT24pO1xuICAgICAgZnJNaWMuY2xhc3NMaXN0LnRvZ2dsZSgnc3BlYWtpbmcnLCBzbmFwLmxvY2FsU3BlYWtpbmcpO1xuICAgIH1cbiAgICBpZiAoZnJMYWJlbCkge1xuICAgICAgZnJMYWJlbC50ZXh0Q29udGVudCA9IHNuYXAubWljT24gPyAoc25hcC5jb25uZWN0ZWQgPyAnVm9pY2UgTGl2ZScgOiAnTWljIE9uJykgOiAnTWljIE9mZic7XG4gICAgfVxuXG4gICAgLy8gUGxheWVyIEF2YXRhciBWb2ljZSAvIFNwZWFraW5nIEluZGljYXRvcnNcbiAgICBjb25zdCB2MSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCd2b2ljZS1wMScpO1xuICAgIGNvbnN0IHYyID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3ZvaWNlLXAyJyk7XG4gICAgY29uc3QgaXNQMUxvY2FsID0gdGhpcy5uZXQubG9jYWxQbGF5ZXIgPT09IDE7XG4gICAgY29uc3QgbG9jYWxCYWRnZSA9IGlzUDFMb2NhbCA/IHYxIDogdjI7XG4gICAgY29uc3QgcmVtb3RlQmFkZ2UgPSBpc1AxTG9jYWwgPyB2MiA6IHYxO1xuXG4gICAgaWYgKGxvY2FsQmFkZ2UpIHtcbiAgICAgIGNvbnN0IHNob3dMb2NhbCA9IHRoaXMudWlTY3JlZW4gPT09ICdwbGF5aW5nJyAmJiBpc0h1bWFuTXAgJiYgc25hcC5taWNPbjtcbiAgICAgIGxvY2FsQmFkZ2UuY2xhc3NMaXN0LnRvZ2dsZSgndmlzaWJsZScsIHNob3dMb2NhbCk7XG4gICAgICBsb2NhbEJhZGdlLmNsYXNzTGlzdC50b2dnbGUoJ3NwZWFraW5nJywgc2hvd0xvY2FsICYmIHNuYXAubG9jYWxTcGVha2luZyk7XG4gICAgICBsb2NhbEJhZGdlLnRleHRDb250ZW50ID0gJ1x1RDgzQ1x1REY5OSc7XG4gICAgfVxuICAgIGlmIChyZW1vdGVCYWRnZSkge1xuICAgICAgY29uc3Qgc2hvd1JlbW90ZSA9IHRoaXMudWlTY3JlZW4gPT09ICdwbGF5aW5nJyAmJiBpc0h1bWFuTXAgJiYgKHNuYXAucmVtb3RlTWljT24gfHwgc25hcC5yZW1vdGVTcGVha2luZyk7XG4gICAgICByZW1vdGVCYWRnZS5jbGFzc0xpc3QudG9nZ2xlKCd2aXNpYmxlJywgc2hvd1JlbW90ZSk7XG4gICAgICByZW1vdGVCYWRnZS5jbGFzc0xpc3QudG9nZ2xlKCdzcGVha2luZycsIHNob3dSZW1vdGUgJiYgc25hcC5yZW1vdGVTcGVha2luZyk7XG4gICAgICByZW1vdGVCYWRnZS50ZXh0Q29udGVudCA9ICdcdUQ4M0RcdUREMEEnO1xuICAgIH1cblxuICAgIC8vIEdlbnRseSBkdWNrIGxvdW5nZSBtdXNpYyB3aGVuZXZlciBXZWJSVEMgdm9pY2UgY2hhdCBpcyBsaXZlIG9yIHNwZWFraW5nXG4gICAgY29uc3Qgdm9pY2VBY3RpdmUgPVxuICAgICAgaXNIdW1hbk1wICYmIChzbmFwLm1pY09uIHx8IHNuYXAuY29ubmVjdGVkIHx8IHNuYXAubG9jYWxTcGVha2luZyB8fCBzbmFwLnJlbW90ZVNwZWFraW5nKTtcbiAgICB0aGlzLmF1ZGlvLnNldFZvaWNlRHVja2luZyh2b2ljZUFjdGl2ZSk7XG4gIH1cblxuICBwcml2YXRlIG9wZW5NYXRjaG1ha2luZygpOiB2b2lkIHtcbiAgICBjb25zdCBtb2RlID0gdGhpcy5zZWxlY3RlZE1vZGUgPT09ICdwcmFjdGljZScgPyAnY2xhc3NpYycgOiB0aGlzLnNlbGVjdGVkTW9kZTtcbiAgICB0aGlzLnNlbGVjdGVkTW9kZSA9IG1vZGU7XG4gICAgdGhpcy5tYXRjaFR5cGUgPSAnb25saW5lJztcbiAgICB0aGlzLm1tRm91bmRQZW5kaW5nID0gZmFsc2U7XG4gICAgdGhpcy5tbUNvdW50ZG93biA9IDA7XG5cbiAgICB0aGlzLnNldFRleHQoJ21tLW1vZGUtdGl0bGUnLCBtb2RlID09PSAnY2xhc3NpYycgPyAnQ0xBU1NJQyBNQVRDSCcgOiAnRlJFRVNUWUxFIE1BVENIJyk7XG4gICAgdGhpcy5zZXRUZXh0KCdtbS1ydWxlcy1waWxsJywgbW9kZSA9PT0gJ2NsYXNzaWMnID8gJ1x1RDgzQ1x1REZBRiBDTEFTU0lDIFJVTEVTJyA6ICdcdTJCNTAgRlJFRVNUWUxFIDEyMCcpO1xuICAgIHRoaXMuc2V0VGV4dCgnbW0tcDEtbmFtZScsIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5uYW1lKTtcbiAgICB0aGlzLnNldFRleHQoJ21tLXAxLWx2bCcsIFN0cmluZyh0aGlzLnNldHRpbmdzLnByb2ZpbGUubGV2ZWwpKTtcbiAgICBjb25zdCBwMUltZyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdtbS1wMS1hdmF0YXInKSBhcyBIVE1MSW1hZ2VFbGVtZW50O1xuICAgIGlmIChwMUltZykgcDFJbWcuc3JjID0gdGhpcy5zZXR0aW5ncy5wcm9maWxlLmF2YXRhcjtcblxuICAgIGNvbnN0IHAyQm94ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21tLXAyLWJveCcpITtcbiAgICBwMkJveC5jbGFzc05hbWUgPSAndnMtYXZhdGFyLWJveCBteXN0ZXJ5JztcbiAgICBwMkJveC5pbm5lckhUTUwgPSAnPyc7XG4gICAgdGhpcy5zZXRUZXh0KCdtbS1wMi1uYW1lJywgJ0ZJTkRJTkcuLi4nKTtcbiAgICB0aGlzLnNldFRleHQoJ21tLXAyLXRhZycsICdPTkxJTkUnKTtcbiAgICB0aGlzLnNldFRleHQoJ21tLXJpbmctbGFiZWwnLCAnU0VBUkNISU5HLi4uJyk7XG4gICAgdGhpcy5zZXRUZXh0KCdtbS1zdGF0dXMnLCAnQ29ubmVjdGluZyB0byB0aGUgYmVzdCBtYXRjaCBmb3IgeW91ciByYW5rLi4uJyk7XG5cbiAgICB0aGlzLnNob3dTY3JlZW4oJ21hdGNobWFraW5nJyk7XG4gICAgdGhpcy5uZXQuc3RhcnRNYXRjaG1ha2luZyhtb2RlLCB0aGlzLnNldHRpbmdzLnByb2ZpbGUpO1xuICB9XG5cbiAgcHJpdmF0ZSByZW5kZXJNYXRjaG1ha2luZ0ZvdW5kKG9wcDogT3Bwb25lbnRJbmZvLCBfaXNCb3Q6IGJvb2xlYW4pOiB2b2lkIHtcbiAgICBjb25zdCBwMkJveCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdtbS1wMi1ib3gnKSE7XG4gICAgcDJCb3guY2xhc3NOYW1lID0gJ3ZzLWF2YXRhci1ib3gnO1xuICAgIHAyQm94LmlubmVySFRNTCA9IGA8aW1nIHNyYz1cIiR7b3BwLmF2YXRhcn1cIiBhbHQ9XCIke29wcC5uYW1lfVwiPjxzcGFuIGNsYXNzPVwibHZsLXN0YXJcIj4ke29wcC5sZXZlbH08L3NwYW4+YDtcbiAgICB0aGlzLnNldFRleHQoJ21tLXAyLW5hbWUnLCBvcHAubmFtZSk7XG4gICAgdGhpcy5zZXRUZXh0KCdtbS1wMi10YWcnLCAnTUFUQ0hFRCEnKTtcbiAgICB0aGlzLnNldFRleHQoJ21tLXJpbmctbGFiZWwnLCAnRk9VTkQhJyk7XG4gICAgdGhpcy5zZXRUZXh0KCdtbS1zdGF0dXMnLCBgTWF0Y2hlZCB3aXRoICR7b3BwLm5hbWV9ISBTdGFydGluZyBnYW1lLi4uYCk7XG4gIH1cblxuICBwcml2YXRlIG9wZW5GcmllbmRzUm9vbSgpOiB2b2lkIHtcbiAgICB0aGlzLm1hdGNoVHlwZSA9ICdmcmllbmRzJztcbiAgICBjb25zdCBtb2RlID0gdGhpcy5zZWxlY3RlZE1vZGUgPT09ICdwcmFjdGljZScgPyAnY2xhc3NpYycgOiB0aGlzLnNlbGVjdGVkTW9kZTtcbiAgICB0aGlzLnNob3dTY3JlZW4oJ2ZyaWVuZHMnKTtcbiAgICB0aGlzLm5ldC5jcmVhdGVSb29tKG1vZGUsIHRoaXMuc2V0dGluZ3MucHJvZmlsZSk7XG4gICAgdGhpcy51cGRhdGVGcmllbmRzTG9iYnlVSSgpO1xuICB9XG5cbiAgcHJpdmF0ZSBvcGVuRnJpZW5kc0xpc3RTY3JlZW4oKTogdm9pZCB7XG4gICAgdGhpcy5mcmllbmRzVGFiID0gJ2ZyaWVuZHMnO1xuICAgIHRoaXMuZnJpZW5kc1NlYXJjaFF1ZXJ5ID0gJyc7XG4gICAgdGhpcy5mcmllbmRzRmVlZGJhY2sgPSB7IHRleHQ6ICcnLCB0b25lOiAnJyB9O1xuICAgIGNvbnN0IHNlYXJjaEVsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZsLXNlYXJjaC1pbnB1dCcpIGFzIEhUTUxJbnB1dEVsZW1lbnQgfCBudWxsO1xuICAgIGlmIChzZWFyY2hFbCkgc2VhcmNoRWwudmFsdWUgPSAnJztcbiAgICB0aGlzLnNob3dTY3JlZW4oJ2ZyaWVuZHMtbGlzdCcpO1xuICAgIHRoaXMucmVuZGVyRnJpZW5kc0xpc3RTY3JlZW4oKTtcbiAgfVxuXG4gIHByaXZhdGUgdXBkYXRlRnJpZW5kc0JhZGdlKCk6IHZvaWQge1xuICAgIGNvbnN0IHJlcUNvdW50ID0gdGhpcy5zZXR0aW5ncy5mcmllbmRSZXF1ZXN0cy5sZW5ndGg7XG4gICAgY29uc3QgaG9tZUJhZGdlID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2hvbWUtZnJpZW5kcy1iYWRnZScpO1xuICAgIGlmIChob21lQmFkZ2UpIHtcbiAgICAgIGhvbWVCYWRnZS50ZXh0Q29udGVudCA9IFN0cmluZyhyZXFDb3VudCk7XG4gICAgICBob21lQmFkZ2UuY2xhc3NMaXN0LnRvZ2dsZSgnaGlkZGVuJywgcmVxQ291bnQgPT09IDApO1xuICAgIH1cbiAgICBjb25zdCB0YWJSZXEgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZmwtY291bnQtcmVxdWVzdHMnKTtcbiAgICBpZiAodGFiUmVxKSB7XG4gICAgICB0YWJSZXEudGV4dENvbnRlbnQgPSBTdHJpbmcocmVxQ291bnQpO1xuICAgICAgdGFiUmVxLmNsYXNzTGlzdC50b2dnbGUoJ2FsZXJ0JywgcmVxQ291bnQgPiAwKTtcbiAgICB9XG4gICAgY29uc3QgdGFiRnJpZW5kcyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmbC1jb3VudC1mcmllbmRzJyk7XG4gICAgaWYgKHRhYkZyaWVuZHMpIHtcbiAgICAgIHRhYkZyaWVuZHMudGV4dENvbnRlbnQgPSBTdHJpbmcodGhpcy5zZXR0aW5ncy5mcmllbmRzLmxlbmd0aCk7XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBpbnZpdGVGcmllbmRUb1BsYXkoZnJpZW5kOiBGcmllbmRFbnRyeSk6IHZvaWQge1xuICAgIHRoaXMuYXVkaW8udW5sb2NrQW5kU3RhcnRCZ20oKTtcbiAgICB0aGlzLmF1ZGlvLnBsYXlDaGF0UG9wKCk7XG4gICAgdGhpcy5tYXRjaFR5cGUgPSAnZnJpZW5kcyc7XG4gICAgY29uc3QgbW9kZSA9IHRoaXMuc2VsZWN0ZWRNb2RlID09PSAncHJhY3RpY2UnID8gJ2NsYXNzaWMnIDogdGhpcy5zZWxlY3RlZE1vZGU7XG4gICAgdGhpcy5zaG93U2NyZWVuKCdmcmllbmRzJyk7XG4gICAgY29uc3QgY29kZSA9IHRoaXMubmV0LmNyZWF0ZVJvb20obW9kZSwgdGhpcy5zZXR0aW5ncy5wcm9maWxlKTtcbiAgICB0aGlzLm5ldC5zZW5kRnJpZW5kSW52aXRlKGZyaWVuZC5pZCwgbW9kZSwgdGhpcy5zZXR0aW5ncy5wcm9maWxlKTtcbiAgICBpZiAobmF2aWdhdG9yLmNsaXBib2FyZCkge1xuICAgICAgbmF2aWdhdG9yLmNsaXBib2FyZC53cml0ZVRleHQoY29kZSkuY2F0Y2goKCkgPT4ge30pO1xuICAgIH1cbiAgICB0aGlzLnNldFRleHQoXG4gICAgICAnZnItc3RhdHVzJyxcbiAgICAgIGBMaXZlIGludml0ZSBzZW50IHRvICR7ZnJpZW5kLm5hbWV9ISBSb29tIGNvZGUgJHtjb2RlfSBjb3BpZWQgXHUyMDE0IHdhaXRpbmcgZm9yIHRoZW0gdG8gam9pbi5gXG4gICAgKTtcbiAgICB0aGlzLnVwZGF0ZUZyaWVuZHNMb2JieVVJKCk7XG4gIH1cblxuICBwcml2YXRlIHNlYXJjaFJlYWxQbGF5ZXJzKHJhd1F1ZXJ5OiBzdHJpbmcpOiB2b2lkIHtcbiAgICBjb25zdCBxID0gcmF3UXVlcnkudHJpbSgpLnRvVXBwZXJDYXNlKCk7XG4gICAgdGhpcy51c2VyU2VhcmNoUXVlcnkgPSBxO1xuICAgIGlmIChxLmxlbmd0aCA8IDIpIHtcbiAgICAgIHRoaXMudXNlclNlYXJjaFJlc3VsdHMgPSBbXTtcbiAgICAgIHRoaXMuZnJpZW5kc0ZlZWRiYWNrID0geyB0ZXh0OiAnRW50ZXIgYXQgbGVhc3QgMiBjaGFyYWN0ZXJzIChuYW1lIG9yIE5hbWUjVGFnKS4nLCB0b25lOiAnZXJyJyB9O1xuICAgICAgdGhpcy5yZW5kZXJGcmllbmRzTGlzdFNjcmVlbigpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICB0aGlzLmZyaWVuZHNGZWVkYmFjayA9IHsgdGV4dDogYFNlYXJjaGluZyByZWFsIHBsYXllcnMgZm9yIFwiJHtxfVwiLi4uYCwgdG9uZTogJycgfTtcbiAgICB0aGlzLnJlbmRlckZyaWVuZHNMaXN0U2NyZWVuKCk7XG4gICAgdGhpcy5uZXQuc2VhcmNoVXNlcnMocSk7XG4gIH1cblxuICBwcml2YXRlIHNlbmRSZWFsRnJpZW5kUmVxdWVzdEJ5UXVlcnkocmF3UXVlcnk6IHN0cmluZyk6IHZvaWQge1xuICAgIGNvbnN0IHEgPSByYXdRdWVyeS50cmltKCkudG9VcHBlckNhc2UoKTtcbiAgICBpZiAocS5sZW5ndGggPCAyKSB7XG4gICAgICB0aGlzLmZyaWVuZHNGZWVkYmFjayA9IHsgdGV4dDogJ0VudGVyIGEgcmVhbCBwbGF5ZXIgTmFtZSBvciBOYW1lI1RhZy4nLCB0b25lOiAnZXJyJyB9O1xuICAgICAgdGhpcy5yZW5kZXJGcmllbmRzTGlzdFNjcmVlbigpO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBjb25zdCBteVRhZyA9IGdldEZyaWVuZFRhZyh0aGlzLnNldHRpbmdzLnByb2ZpbGUubmFtZSwgdGhpcy5zZXR0aW5ncy5wcm9maWxlLnRhZykudG9VcHBlckNhc2UoKTtcbiAgICBpZiAocSA9PT0gbXlUYWcgfHwgcSA9PT0gdGhpcy5zZXR0aW5ncy5wcm9maWxlLm5hbWUudG9VcHBlckNhc2UoKSkge1xuICAgICAgdGhpcy5mcmllbmRzRmVlZGJhY2sgPSB7IHRleHQ6IFwiVGhhdCdzIHlvdXIgb3duIEZyaWVuZCBUYWchXCIsIHRvbmU6ICdlcnInIH07XG4gICAgICB0aGlzLnJlbmRlckZyaWVuZHNMaXN0U2NyZWVuKCk7XG4gICAgICByZXR1cm47XG4gICAgfVxuICAgIHRoaXMubmV0LnNlbmRGcmllbmRSZXF1ZXN0KHsgdGFyZ2V0UXVlcnk6IHEgfSk7XG4gIH1cblxuICBwcml2YXRlIGFjY2VwdEZyaWVuZFJlcXVlc3QocmVxSWQ6IHN0cmluZyk6IHZvaWQge1xuICAgIGNvbnN0IGlkeCA9IHRoaXMuc2V0dGluZ3MuZnJpZW5kUmVxdWVzdHMuZmluZEluZGV4KChyKSA9PiByLmlkID09PSByZXFJZCk7XG4gICAgaWYgKGlkeCA9PT0gLTEpIHJldHVybjtcbiAgICBjb25zdCByZXEgPSB0aGlzLnNldHRpbmdzLmZyaWVuZFJlcXVlc3RzW2lkeF07XG4gICAgdGhpcy5zZXR0aW5ncy5mcmllbmRSZXF1ZXN0cy5zcGxpY2UoaWR4LCAxKTtcblxuICAgIGlmICghdGhpcy5zZXR0aW5ncy5mcmllbmRzLnNvbWUoKGYpID0+IGYuaWQgPT09IHJlcS5mcm9tSWQpKSB7XG4gICAgICB0aGlzLnNldHRpbmdzLmZyaWVuZHMucHVzaCh7XG4gICAgICAgIGlkOiByZXEuZnJvbUlkIHx8IHJlcS5pZCxcbiAgICAgICAgdGFnOiByZXEudGFnLFxuICAgICAgICBuYW1lOiByZXEubmFtZSxcbiAgICAgICAgYXZhdGFyOiByZXEuYXZhdGFyLFxuICAgICAgICBsZXZlbDogcmVxLmxldmVsLFxuICAgICAgICB0cm9waGllczogcmVxLnRyb3BoaWVzLFxuICAgICAgICBzdGF0dXM6ICdvbmxpbmUnLFxuICAgICAgICBzdGF0dXNEZXRhaWw6ICdPbmxpbmUgTm93JyxcbiAgICAgIH0pO1xuICAgIH1cblxuICAgIHRoaXMubmV0LmFjY2VwdEZyaWVuZFJlcXVlc3QocmVxKTtcbiAgICB0aGlzLmF1ZGlvLnBsYXlWaWN0b3J5KCk7XG4gICAgdGhpcy5mcmllbmRzRmVlZGJhY2sgPSB7IHRleHQ6IGBBY2NlcHRlZCAke3JlcS5uYW1lfSEgWW91IGNhbiBub3cgaW52aXRlIHRoZW0gdG8gcGxheS5gLCB0b25lOiAnb2snIH07XG4gICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICB0aGlzLnVwZGF0ZUZyaWVuZHNCYWRnZSgpO1xuICAgIHRoaXMucmVuZGVyRnJpZW5kc0xpc3RTY3JlZW4oKTtcbiAgfVxuXG4gIHByaXZhdGUgZGVjbGluZUZyaWVuZFJlcXVlc3QocmVxSWQ6IHN0cmluZyk6IHZvaWQge1xuICAgIGNvbnN0IGlkeCA9IHRoaXMuc2V0dGluZ3MuZnJpZW5kUmVxdWVzdHMuZmluZEluZGV4KChyKSA9PiByLmlkID09PSByZXFJZCk7XG4gICAgaWYgKGlkeCA9PT0gLTEpIHJldHVybjtcbiAgICBjb25zdCByZXEgPSB0aGlzLnNldHRpbmdzLmZyaWVuZFJlcXVlc3RzW2lkeF07XG4gICAgdGhpcy5zZXR0aW5ncy5mcmllbmRSZXF1ZXN0cy5zcGxpY2UoaWR4LCAxKTtcbiAgICB0aGlzLm5ldC5kZWNsaW5lRnJpZW5kUmVxdWVzdChyZXEpO1xuICAgIHRoaXMuYXVkaW8ucGxheUNsaWNrKCk7XG4gICAgdGhpcy5mcmllbmRzRmVlZGJhY2sgPSB7IHRleHQ6IGBEZWNsaW5lZCBmcmllbmQgcmVxdWVzdCBmcm9tICR7cmVxLm5hbWV9LmAsIHRvbmU6ICcnIH07XG4gICAgdGhpcy5wZXJzaXN0U2V0dGluZ3MoKTtcbiAgICB0aGlzLnVwZGF0ZUZyaWVuZHNCYWRnZSgpO1xuICAgIHRoaXMucmVuZGVyRnJpZW5kc0xpc3RTY3JlZW4oKTtcbiAgfVxuXG4gIHByaXZhdGUgcmVtb3ZlRnJpZW5kKGZyaWVuZElkOiBzdHJpbmcpOiB2b2lkIHtcbiAgICBjb25zdCBpZHggPSB0aGlzLnNldHRpbmdzLmZyaWVuZHMuZmluZEluZGV4KChmKSA9PiBmLmlkID09PSBmcmllbmRJZCk7XG4gICAgaWYgKGlkeCA9PT0gLTEpIHJldHVybjtcbiAgICBjb25zdCByZW1vdmVkID0gdGhpcy5zZXR0aW5ncy5mcmllbmRzW2lkeF07XG4gICAgdGhpcy5zZXR0aW5ncy5mcmllbmRzLnNwbGljZShpZHgsIDEpO1xuICAgIHRoaXMubmV0LnJlbW92ZUZyaWVuZChmcmllbmRJZCk7XG4gICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICB0aGlzLmZyaWVuZHNGZWVkYmFjayA9IHsgdGV4dDogYFJlbW92ZWQgJHtyZW1vdmVkLm5hbWV9IGZyb20gRnJpZW5kcy5gLCB0b25lOiAnJyB9O1xuICAgIHRoaXMucGVyc2lzdFNldHRpbmdzKCk7XG4gICAgdGhpcy51cGRhdGVGcmllbmRzQmFkZ2UoKTtcbiAgICB0aGlzLnJlbmRlckZyaWVuZHNMaXN0U2NyZWVuKCk7XG4gIH1cblxuICBwcml2YXRlIHJlbmRlckZyaWVuZHNMaXN0U2NyZWVuKCk6IHZvaWQge1xuICAgIHRoaXMudXBkYXRlRnJpZW5kc0JhZGdlKCk7XG4gICAgdGhpcy51cGRhdGVDb25uZWN0aW9uUGlsbHModGhpcy5uZXQuZ2V0Q29ubmVjdGlvbk1vZGUoKSk7XG5cbiAgICBkb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsPEhUTUxCdXR0b25FbGVtZW50PignLmZyaWVuZHMtdGFiLWJ0bicpLmZvckVhY2goKGJ0bikgPT4ge1xuICAgICAgYnRuLmNsYXNzTGlzdC50b2dnbGUoJ2FjdGl2ZScsIGJ0bi5kYXRhc2V0LmZ0YWIgPT09IHRoaXMuZnJpZW5kc1RhYik7XG4gICAgfSk7XG5cbiAgICBjb25zdCB0b29sYmFyID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZsLXRvb2xiYXInKTtcbiAgICBpZiAodG9vbGJhcikge1xuICAgICAgdG9vbGJhci5zdHlsZS5kaXNwbGF5ID0gdGhpcy5mcmllbmRzVGFiID09PSAnZnJpZW5kcycgPyAnZmxleCcgOiAnbm9uZSc7XG4gICAgfVxuXG4gICAgY29uc3QgZmIgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZmwtZmVlZGJhY2snKTtcbiAgICBpZiAoZmIpIHtcbiAgICAgIGZiLnRleHRDb250ZW50ID0gdGhpcy5mcmllbmRzRmVlZGJhY2sudGV4dDtcbiAgICAgIGZiLmNsYXNzTmFtZSA9IGBmcmllbmRzLWZlZWRiYWNrICR7dGhpcy5mcmllbmRzRmVlZGJhY2sudG9uZX1gO1xuICAgIH1cblxuICAgIGNvbnN0IGxpc3RFbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmbC1saXN0LWNvbnRhaW5lcicpO1xuICAgIGlmICghbGlzdEVsKSByZXR1cm47XG4gICAgbGlzdEVsLmlubmVySFRNTCA9ICcnO1xuXG4gICAgaWYgKHRoaXMuZnJpZW5kc1RhYiA9PT0gJ2ZyaWVuZHMnKSB7XG4gICAgICBjb25zdCBzb3J0ZWQgPSBzb3J0RnJpZW5kc0J5U3RhdHVzKHRoaXMuc2V0dGluZ3MuZnJpZW5kcyk7XG4gICAgICBjb25zdCBvbmxpbmVDb3VudCA9IHNvcnRlZC5maWx0ZXIoKGYpID0+IGYuc3RhdHVzID09PSAnb25saW5lJykubGVuZ3RoO1xuICAgICAgY29uc3QgaW5NYXRjaENvdW50ID0gc29ydGVkLmZpbHRlcigoZikgPT4gZi5zdGF0dXMgPT09ICdpbi1tYXRjaCcpLmxlbmd0aDtcbiAgICAgIGNvbnN0IG9mZmxpbmVDb3VudCA9IHNvcnRlZC5maWx0ZXIoKGYpID0+IGYuc3RhdHVzID09PSAnb2ZmbGluZScpLmxlbmd0aDtcblxuICAgICAgY29uc3Qgc3VtbWFyeSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdmbC1zdGF0dXMtc3VtbWFyeScpO1xuICAgICAgaWYgKHN1bW1hcnkpIHtcbiAgICAgICAgc3VtbWFyeS5pbm5lckhUTUwgPSBgXG4gICAgICAgICAgPHNwYW4gY2xhc3M9XCJzdGF0dXMtc3VtbWFyeS1pdGVtXCI+PHNwYW4gY2xhc3M9XCJzdGF0dXMtZG90IG9ubGluZVwiPjwvc3Bhbj4ke29ubGluZUNvdW50fSBPbmxpbmU8L3NwYW4+XG4gICAgICAgICAgPHNwYW4gY2xhc3M9XCJzdGF0dXMtc3VtbWFyeS1pdGVtXCI+PHNwYW4gY2xhc3M9XCJzdGF0dXMtZG90IGluLW1hdGNoXCI+PC9zcGFuPiR7aW5NYXRjaENvdW50fSBJbi1NYXRjaDwvc3Bhbj5cbiAgICAgICAgICA8c3BhbiBjbGFzcz1cInN0YXR1cy1zdW1tYXJ5LWl0ZW1cIj48c3BhbiBjbGFzcz1cInN0YXR1cy1kb3Qgb2ZmbGluZVwiPjwvc3Bhbj4ke29mZmxpbmVDb3VudH0gT2ZmbGluZTwvc3Bhbj5cbiAgICAgICAgYDtcbiAgICAgIH1cblxuICAgICAgY29uc3QgcSA9IHRoaXMuZnJpZW5kc1NlYXJjaFF1ZXJ5LnRyaW0oKS50b0xvd2VyQ2FzZSgpO1xuICAgICAgY29uc3QgZmlsdGVyZWQgPSBxXG4gICAgICAgID8gc29ydGVkLmZpbHRlcigoZikgPT4gZi5uYW1lLnRvTG93ZXJDYXNlKCkuaW5jbHVkZXMocSkpXG4gICAgICAgIDogc29ydGVkO1xuXG4gICAgICBpZiAoZmlsdGVyZWQubGVuZ3RoID09PSAwKSB7XG4gICAgICAgIGxpc3RFbC5pbm5lckhUTUwgPSBgXG4gICAgICAgICAgPGRpdiBjbGFzcz1cImZyaWVuZHMtZW1wdHktc3RhdGVcIj5cbiAgICAgICAgICAgICR7cSA/IGBObyBmcmllbmRzIG1hdGNoIFwiJHtlc2NhcGVIdG1sKHRoaXMuZnJpZW5kc1NlYXJjaFF1ZXJ5LnRyaW0oKSl9XCIuYCA6ICdObyBmcmllbmRzIGFkZGVkIHlldC4gT3BlbiBcIisgQWRkXCIgdG8gc2VhcmNoIHJlYWwgcGxheWVycyBieSBOYW1lI1RhZyEnfVxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICBgO1xuICAgICAgICByZXR1cm47XG4gICAgICB9XG5cbiAgICAgIGZvciAoY29uc3QgZnJpZW5kIG9mIGZpbHRlcmVkKSB7XG4gICAgICAgIGNvbnN0IGNhcmQgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtcbiAgICAgICAgY2FyZC5jbGFzc05hbWUgPSBgZnJpZW5kLWNhcmQgc3RhdHVzLSR7ZnJpZW5kLnN0YXR1c31gO1xuICAgICAgICBjb25zdCBzdGF0dXNMYWJlbCA9XG4gICAgICAgICAgZnJpZW5kLnN0YXR1cyA9PT0gJ29ubGluZSdcbiAgICAgICAgICAgID8gJ09ubGluZSdcbiAgICAgICAgICAgIDogZnJpZW5kLnN0YXR1cyA9PT0gJ2luLW1hdGNoJ1xuICAgICAgICAgICAgICA/ICdJbi1NYXRjaCdcbiAgICAgICAgICAgICAgOiAnT2ZmbGluZSc7XG4gICAgICAgIGNvbnN0IGRldGFpbCA9IGZyaWVuZC5zdGF0dXNEZXRhaWwgPyBgIFx1MjAyMiAke2VzY2FwZUh0bWwoZnJpZW5kLnN0YXR1c0RldGFpbCl9YCA6ICcnO1xuICAgICAgICBjb25zdCB0YWdTdWZmaXggPSBmcmllbmQudGFnID8gYCMke2VzY2FwZUh0bWwoZnJpZW5kLnRhZyl9YCA6ICcnO1xuXG4gICAgICAgIGNhcmQuaW5uZXJIVE1MID0gYFxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJmcmllbmQtYXZhdGFyLXdyYXBcIj5cbiAgICAgICAgICAgIDxpbWcgc3JjPVwiJHtmcmllbmQuYXZhdGFyfVwiIGFsdD1cIiR7ZXNjYXBlSHRtbChmcmllbmQubmFtZSl9XCI+XG4gICAgICAgICAgICA8c3BhbiBjbGFzcz1cImZyaWVuZC1zdGF0dXMtcmluZyAke2ZyaWVuZC5zdGF0dXN9XCIgdGl0bGU9XCIke3N0YXR1c0xhYmVsfVwiPjwvc3Bhbj5cbiAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwibHZsLXN0YXJcIj4ke2ZyaWVuZC5sZXZlbH08L3NwYW4+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cImZyaWVuZC1tZXRhXCI+XG4gICAgICAgICAgICA8ZGl2IGNsYXNzPVwiZnJpZW5kLW5hbWUtcm93XCI+XG4gICAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwiZnJpZW5kLW5hbWVcIj4ke2VzY2FwZUh0bWwoZnJpZW5kLm5hbWUpfSR7dGFnU3VmZml4fTwvc3Bhbj5cbiAgICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJmcmllbmQtc3RhdHVzLXBpbGwgJHtmcmllbmQuc3RhdHVzfVwiPlxuICAgICAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwic3RhdHVzLWRvdCAke2ZyaWVuZC5zdGF0dXN9XCI+PC9zcGFuPiR7c3RhdHVzTGFiZWx9XG4gICAgICAgICAgICAgIDwvc3Bhbj5cbiAgICAgICAgICAgIDwvZGl2PlxuICAgICAgICAgICAgPGRpdiBjbGFzcz1cImZyaWVuZC1zdWJcIj5cdUQ4M0NcdURGQzYgJHtmb3JtYXROdW0oZnJpZW5kLnRyb3BoaWVzKX0ke2RldGFpbH08L2Rpdj5cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwiZnJpZW5kLWFjdGlvbnNcIj5cbiAgICAgICAgICAgICR7XG4gICAgICAgICAgICAgIGZyaWVuZC5zdGF0dXMgPT09ICdvbmxpbmUnXG4gICAgICAgICAgICAgICAgPyBgPGJ1dHRvbiBjbGFzcz1cImludml0ZS1wbGF5LWJ0blwiIGRhdGEtaW52aXRlPVwiJHtmcmllbmQuaWR9XCI+SW52aXRlPC9idXR0b24+YFxuICAgICAgICAgICAgICAgIDogJydcbiAgICAgICAgICAgIH1cbiAgICAgICAgICAgIDxidXR0b24gY2xhc3M9XCJnaG9zdC1pY29uLWJ0blwiIGRhdGEtcmVtb3ZlPVwiJHtmcmllbmQuaWR9XCIgdGl0bGU9XCJSZW1vdmUgRnJpZW5kXCIgYXJpYS1sYWJlbD1cIlJlbW92ZSAke2VzY2FwZUh0bWwoZnJpZW5kLm5hbWUpfVwiPlx1MjcxNTwvYnV0dG9uPlxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICBgO1xuXG4gICAgICAgIGNhcmQucXVlcnlTZWxlY3RvcignW2RhdGEtaW52aXRlXScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgICAgICB0aGlzLmludml0ZUZyaWVuZFRvUGxheShmcmllbmQpO1xuICAgICAgICB9KTtcbiAgICAgICAgY2FyZC5xdWVyeVNlbGVjdG9yKCdbZGF0YS1yZW1vdmVdJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICAgIHRoaXMucmVtb3ZlRnJpZW5kKGZyaWVuZC5pZCk7XG4gICAgICAgIH0pO1xuXG4gICAgICAgIGxpc3RFbC5hcHBlbmRDaGlsZChjYXJkKTtcbiAgICAgIH1cbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICBpZiAodGhpcy5mcmllbmRzVGFiID09PSAncmVxdWVzdHMnKSB7XG4gICAgICBpZiAodGhpcy5zZXR0aW5ncy5mcmllbmRSZXF1ZXN0cy5sZW5ndGggPT09IDApIHtcbiAgICAgICAgbGlzdEVsLmlubmVySFRNTCA9IGBcbiAgICAgICAgICA8ZGl2IGNsYXNzPVwiZnJpZW5kcy1lbXB0eS1zdGF0ZVwiPlxuICAgICAgICAgICAgTm8gaW5jb21pbmcgZnJpZW5kIHJlcXVlc3RzIHJpZ2h0IG5vdy4gU2hhcmUgeW91ciBGcmllbmQgVGFnIGZyb20gXCIrIEFkZFwiIHNvIHJlYWwgZnJpZW5kcyBjYW4gYWRkIHlvdSFcbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgYDtcbiAgICAgICAgcmV0dXJuO1xuICAgICAgfVxuXG4gICAgICBmb3IgKGNvbnN0IHJlcSBvZiB0aGlzLnNldHRpbmdzLmZyaWVuZFJlcXVlc3RzKSB7XG4gICAgICAgIGNvbnN0IGNhcmQgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtcbiAgICAgICAgY2FyZC5jbGFzc05hbWUgPSAnZnJpZW5kLWNhcmQnO1xuICAgICAgICBjb25zdCB0YWdTdWZmaXggPSByZXEudGFnID8gYCMke2VzY2FwZUh0bWwocmVxLnRhZyl9YCA6ICcnO1xuICAgICAgICBjYXJkLmlubmVySFRNTCA9IGBcbiAgICAgICAgICA8ZGl2IGNsYXNzPVwiZnJpZW5kLWF2YXRhci13cmFwXCI+XG4gICAgICAgICAgICA8aW1nIHNyYz1cIiR7cmVxLmF2YXRhcn1cIiBhbHQ9XCIke2VzY2FwZUh0bWwocmVxLm5hbWUpfVwiPlxuICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJsdmwtc3RhclwiPiR7cmVxLmxldmVsfTwvc3Bhbj5cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwiZnJpZW5kLW1ldGFcIj5cbiAgICAgICAgICAgIDxkaXYgY2xhc3M9XCJmcmllbmQtbmFtZS1yb3dcIj5cbiAgICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJmcmllbmQtbmFtZVwiPiR7ZXNjYXBlSHRtbChyZXEubmFtZSl9JHt0YWdTdWZmaXh9PC9zcGFuPlxuICAgICAgICAgICAgICA8c3BhbiBjbGFzcz1cImZyaWVuZC1zdGF0dXMtcGlsbCBvbmxpbmVcIj5SZXF1ZXN0PC9zcGFuPlxuICAgICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgICA8ZGl2IGNsYXNzPVwiZnJpZW5kLXN1YlwiPlx1RDgzQ1x1REZDNiAke2Zvcm1hdE51bShyZXEudHJvcGhpZXMpfSR7cmVxLm5vdGUgPyBgIFx1MjAyMiBcIiR7ZXNjYXBlSHRtbChyZXEubm90ZSl9XCJgIDogJyd9PC9kaXY+XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgICAgPGRpdiBjbGFzcz1cImZyaWVuZC1hY3Rpb25zXCI+XG4gICAgICAgICAgICA8YnV0dG9uIGNsYXNzPVwiYWNjZXB0LXJlcS1idG5cIiBkYXRhLWFjY2VwdD1cIiR7cmVxLmlkfVwiPkFjY2VwdDwvYnV0dG9uPlxuICAgICAgICAgICAgPGJ1dHRvbiBjbGFzcz1cImdob3N0LWljb24tYnRuXCIgZGF0YS1kZWNsaW5lPVwiJHtyZXEuaWR9XCIgdGl0bGU9XCJEZWNsaW5lIFJlcXVlc3RcIiBhcmlhLWxhYmVsPVwiRGVjbGluZSAke2VzY2FwZUh0bWwocmVxLm5hbWUpfVwiPlx1MjcxNTwvYnV0dG9uPlxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICBgO1xuICAgICAgICBjYXJkLnF1ZXJ5U2VsZWN0b3IoJ1tkYXRhLWFjY2VwdF0nKT8uYWRkRXZlbnRMaXN0ZW5lcignY2xpY2snLCAoKSA9PiB7XG4gICAgICAgICAgdGhpcy5hY2NlcHRGcmllbmRSZXF1ZXN0KHJlcS5pZCk7XG4gICAgICAgIH0pO1xuICAgICAgICBjYXJkLnF1ZXJ5U2VsZWN0b3IoJ1tkYXRhLWRlY2xpbmVdJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgICAgIHRoaXMuZGVjbGluZUZyaWVuZFJlcXVlc3QocmVxLmlkKTtcbiAgICAgICAgfSk7XG4gICAgICAgIGxpc3RFbC5hcHBlbmRDaGlsZChjYXJkKTtcbiAgICAgIH1cbiAgICAgIHJldHVybjtcbiAgICB9XG5cbiAgICAvLyBcIisgQWRkXCIgVGFiOiBPd24gVW5pcXVlIEZyaWVuZCBUYWcgKyBSZWFsIFBsYXllciBTZWFyY2ggJiBGcmllbmQgUmVxdWVzdFxuICAgIGNvbnN0IG15VGFnID0gZ2V0RnJpZW5kVGFnKHRoaXMuc2V0dGluZ3MucHJvZmlsZS5uYW1lLCB0aGlzLnNldHRpbmdzLnByb2ZpbGUudGFnKTtcbiAgICBjb25zdCB0YWdDYXJkID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7XG4gICAgdGFnQ2FyZC5jbGFzc05hbWUgPSAnZnJpZW5kLXRhZy1jYXJkJztcbiAgICB0YWdDYXJkLmlubmVySFRNTCA9IGBcbiAgICAgIDxkaXY+XG4gICAgICAgIDxkaXYgc3R5bGU9XCJmb250LXNpemU6MTFweDsgZm9udC13ZWlnaHQ6NzAwOyBjb2xvcjp2YXIoLS1pbmstbXV0ZWQpO1wiPllPVVIgVU5JUVVFIEZSSUVORCBUQUc8L2Rpdj5cbiAgICAgICAgPGRpdiBzdHlsZT1cImZvbnQtZmFtaWx5OidDYXJyb21EaXNwbGF5JzsgZm9udC1zaXplOjE4cHg7IGNvbG9yOnZhcigtLWluay1wbHVtKTsgbGV0dGVyLXNwYWNpbmc6MC42cHg7XCI+JHtlc2NhcGVIdG1sKG15VGFnKX08L2Rpdj5cbiAgICAgIDwvZGl2PlxuICAgICAgPGJ1dHRvbiBjbGFzcz1cInNtYWxsLXBpbGwtYnRuXCIgaWQ9XCJidG4tY29weS1teS10YWdcIj5DT1BZIFRBRzwvYnV0dG9uPlxuICAgIGA7XG4gICAgdGFnQ2FyZC5xdWVyeVNlbGVjdG9yKCcjYnRuLWNvcHktbXktdGFnJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIGlmIChuYXZpZ2F0b3IuY2xpcGJvYXJkKSB7XG4gICAgICAgIG5hdmlnYXRvci5jbGlwYm9hcmQud3JpdGVUZXh0KG15VGFnKS5jYXRjaCgoKSA9PiB7fSk7XG4gICAgICB9XG4gICAgICB0aGlzLmZyaWVuZHNGZWVkYmFjayA9IHsgdGV4dDogYENvcGllZCB5b3VyIEZyaWVuZCBUYWc6ICR7bXlUYWd9YCwgdG9uZTogJ29rJyB9O1xuICAgICAgdGhpcy5yZW5kZXJGcmllbmRzTGlzdFNjcmVlbigpO1xuICAgIH0pO1xuICAgIGxpc3RFbC5hcHBlbmRDaGlsZCh0YWdDYXJkKTtcblxuICAgIGNvbnN0IGFkZEJveCA9IGRvY3VtZW50LmNyZWF0ZUVsZW1lbnQoJ2RpdicpO1xuICAgIGFkZEJveC5jbGFzc05hbWUgPSAncm9vbS1wYW5lbCc7XG4gICAgYWRkQm94LmlubmVySFRNTCA9IGBcbiAgICAgIDxzdHJvbmcgc3R5bGU9XCJmb250LWZhbWlseTonQ2Fycm9tRGlzcGxheSc7IGZvbnQtc2l6ZToxNXB4OyBjb2xvcjp2YXIoLS1pbmstcGx1bSk7XCI+RklORCBSRUFMIFBMQVlFUlM8L3N0cm9uZz5cbiAgICAgIDxkaXYgY2xhc3M9XCJmcmllbmRzLXNlYXJjaC1yb3dcIj5cbiAgICAgICAgPGlucHV0XG4gICAgICAgICAgY2xhc3M9XCJmcmllbmRzLXNlYXJjaC1pbnB1dFwiXG4gICAgICAgICAgaWQ9XCJmbC1hZGQtaW5wdXRcIlxuICAgICAgICAgIHR5cGU9XCJ0ZXh0XCJcbiAgICAgICAgICBtYXhsZW5ndGg9XCIyNFwiXG4gICAgICAgICAgdmFsdWU9XCIke2VzY2FwZUh0bWwodGhpcy51c2VyU2VhcmNoUXVlcnkpfVwiXG4gICAgICAgICAgcGxhY2Vob2xkZXI9XCJFbnRlciBOYW1lIG9yIE5hbWUjVGFnLi4uXCJcbiAgICAgICAgICBhcmlhLWxhYmVsPVwiU2VhcmNoIHJlYWwgcGxheWVyc1wiXG4gICAgICAgID5cbiAgICAgICAgPGJ1dHRvbiBjbGFzcz1cInNtYWxsLXBpbGwtYnRuXCIgaWQ9XCJidG4tZmwtc2VhcmNoLXJlYWxcIj5TRUFSQ0g8L2J1dHRvbj5cbiAgICAgICAgPGJ1dHRvbiBjbGFzcz1cInNtYWxsLXBpbGwtYnRuXCIgaWQ9XCJidG4tZmwtYWRkLXN1Ym1pdFwiPlJFUVVFU1Q8L2J1dHRvbj5cbiAgICAgIDwvZGl2PlxuICAgIGA7XG4gICAgY29uc3QgYWRkSW5wdXQgPSBhZGRCb3gucXVlcnlTZWxlY3RvcignI2ZsLWFkZC1pbnB1dCcpIGFzIEhUTUxJbnB1dEVsZW1lbnQgfCBudWxsO1xuICAgIGFkZEJveC5xdWVyeVNlbGVjdG9yKCcjYnRuLWZsLXNlYXJjaC1yZWFsJyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMuc2VhcmNoUmVhbFBsYXllcnMoYWRkSW5wdXQ/LnZhbHVlIHx8ICcnKTtcbiAgICB9KTtcbiAgICBhZGRCb3gucXVlcnlTZWxlY3RvcignI2J0bi1mbC1hZGQtc3VibWl0Jyk/LmFkZEV2ZW50TGlzdGVuZXIoJ2NsaWNrJywgKCkgPT4ge1xuICAgICAgdGhpcy5hdWRpby5wbGF5Q2xpY2soKTtcbiAgICAgIHRoaXMuc2VuZFJlYWxGcmllbmRSZXF1ZXN0QnlRdWVyeShhZGRJbnB1dD8udmFsdWUgfHwgJycpO1xuICAgIH0pO1xuICAgIGFkZElucHV0Py5hZGRFdmVudExpc3RlbmVyKCdrZXlkb3duJywgKGUpID0+IHtcbiAgICAgIGlmIChlLmtleSA9PT0gJ0VudGVyJykge1xuICAgICAgICB0aGlzLnNlYXJjaFJlYWxQbGF5ZXJzKGFkZElucHV0LnZhbHVlKTtcbiAgICAgIH1cbiAgICB9KTtcbiAgICBsaXN0RWwuYXBwZW5kQ2hpbGQoYWRkQm94KTtcblxuICAgIGlmICh0aGlzLnVzZXJTZWFyY2hSZXN1bHRzLmxlbmd0aCA+IDApIHtcbiAgICAgIGNvbnN0IGhlYWRpbmcgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtcbiAgICAgIGhlYWRpbmcuc3R5bGUuY3NzVGV4dCA9XG4gICAgICAgIFwiZm9udC1mYW1pbHk6J0NhcnJvbURpc3BsYXknOyBmb250LXNpemU6MTNweDsgY29sb3I6dmFyKC0taW5rLW11dGVkKTsgbGV0dGVyLXNwYWNpbmc6MC42cHg7IHBhZGRpbmc6NHB4IDRweCAwO1wiO1xuICAgICAgaGVhZGluZy50ZXh0Q29udGVudCA9ICdSRUFMIFBMQVlFUlMgRk9VTkQnO1xuICAgICAgbGlzdEVsLmFwcGVuZENoaWxkKGhlYWRpbmcpO1xuXG4gICAgICBmb3IgKGNvbnN0IHBsYXllciBvZiB0aGlzLnVzZXJTZWFyY2hSZXN1bHRzKSB7XG4gICAgICAgIGNvbnN0IGNhcmQgPSBkb2N1bWVudC5jcmVhdGVFbGVtZW50KCdkaXYnKTtcbiAgICAgICAgY2FyZC5jbGFzc05hbWUgPSBgZnJpZW5kLWNhcmQgc3RhdHVzLSR7cGxheWVyLnN0YXR1c31gO1xuICAgICAgICBjb25zdCBzdGF0dXNMYWJlbCA9XG4gICAgICAgICAgcGxheWVyLnN0YXR1cyA9PT0gJ29ubGluZSdcbiAgICAgICAgICAgID8gJ09ubGluZSdcbiAgICAgICAgICAgIDogcGxheWVyLnN0YXR1cyA9PT0gJ2luLW1hdGNoJ1xuICAgICAgICAgICAgICA/ICdJbi1NYXRjaCdcbiAgICAgICAgICAgICAgOiAnT2ZmbGluZSc7XG4gICAgICAgIGNvbnN0IGlzQWxyZWFkeUZyaWVuZCA9XG4gICAgICAgICAgcGxheWVyLmFscmVhZHlGcmllbmQgfHwgdGhpcy5zZXR0aW5ncy5mcmllbmRzLnNvbWUoKGYpID0+IGYuaWQgPT09IHBsYXllci5pZCk7XG5cbiAgICAgICAgY2FyZC5pbm5lckhUTUwgPSBgXG4gICAgICAgICAgPGRpdiBjbGFzcz1cImZyaWVuZC1hdmF0YXItd3JhcFwiPlxuICAgICAgICAgICAgPGltZyBzcmM9XCIke3BsYXllci5hdmF0YXJ9XCIgYWx0PVwiJHtlc2NhcGVIdG1sKHBsYXllci5uYW1lKX1cIj5cbiAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwiZnJpZW5kLXN0YXR1cy1yaW5nICR7cGxheWVyLnN0YXR1c31cIj48L3NwYW4+XG4gICAgICAgICAgICA8c3BhbiBjbGFzcz1cImx2bC1zdGFyXCI+JHtwbGF5ZXIubGV2ZWx9PC9zcGFuPlxuICAgICAgICAgIDwvZGl2PlxuICAgICAgICAgIDxkaXYgY2xhc3M9XCJmcmllbmQtbWV0YVwiPlxuICAgICAgICAgICAgPGRpdiBjbGFzcz1cImZyaWVuZC1uYW1lLXJvd1wiPlxuICAgICAgICAgICAgICA8c3BhbiBjbGFzcz1cImZyaWVuZC1uYW1lXCI+JHtlc2NhcGVIdG1sKHBsYXllci5uYW1lKX0jJHtlc2NhcGVIdG1sKHBsYXllci50YWcpfTwvc3Bhbj5cbiAgICAgICAgICAgICAgPHNwYW4gY2xhc3M9XCJmcmllbmQtc3RhdHVzLXBpbGwgJHtwbGF5ZXIuc3RhdHVzfVwiPlxuICAgICAgICAgICAgICAgIDxzcGFuIGNsYXNzPVwic3RhdHVzLWRvdCAke3BsYXllci5zdGF0dXN9XCI+PC9zcGFuPiR7c3RhdHVzTGFiZWx9XG4gICAgICAgICAgICAgIDwvc3Bhbj5cbiAgICAgICAgICAgIDwvZGl2PlxuICAgICAgICAgICAgPGRpdiBjbGFzcz1cImZyaWVuZC1zdWJcIj5cdUQ4M0NcdURGQzYgJHtmb3JtYXROdW0ocGxheWVyLnRyb3BoaWVzKX08L2Rpdj5cbiAgICAgICAgICA8L2Rpdj5cbiAgICAgICAgICA8ZGl2IGNsYXNzPVwiZnJpZW5kLWFjdGlvbnNcIj5cbiAgICAgICAgICAgICR7XG4gICAgICAgICAgICAgIGlzQWxyZWFkeUZyaWVuZFxuICAgICAgICAgICAgICAgID8gYDxzcGFuIGNsYXNzPVwiZnJpZW5kLXN0YXR1cy1waWxsIG9ubGluZVwiPkZyaWVuZHM8L3NwYW4+YFxuICAgICAgICAgICAgICAgIDogcGxheWVyLnJlcXVlc3RQZW5kaW5nXG4gICAgICAgICAgICAgICAgICA/IGA8c3BhbiBjbGFzcz1cImZyaWVuZC1zdGF0dXMtcGlsbCBpbi1tYXRjaFwiPlNlbnQ8L3NwYW4+YFxuICAgICAgICAgICAgICAgICAgOiBgPGJ1dHRvbiBjbGFzcz1cInNtYWxsLXBpbGwtYnRuXCIgZGF0YS1yZXEtaWQ9XCIke2VzY2FwZUh0bWwocGxheWVyLmlkKX1cIj5TZW5kIFJlcXVlc3Q8L2J1dHRvbj5gXG4gICAgICAgICAgICB9XG4gICAgICAgICAgPC9kaXY+XG4gICAgICAgIGA7XG4gICAgICAgIGNhcmQucXVlcnlTZWxlY3RvcignW2RhdGEtcmVxLWlkXScpPy5hZGRFdmVudExpc3RlbmVyKCdjbGljaycsICgpID0+IHtcbiAgICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgICAgIHRoaXMubmV0LnNlbmRGcmllbmRSZXF1ZXN0KHsgdGFyZ2V0SWQ6IHBsYXllci5pZCB9KTtcbiAgICAgICAgfSk7XG4gICAgICAgIGxpc3RFbC5hcHBlbmRDaGlsZChjYXJkKTtcbiAgICAgIH1cbiAgICB9IGVsc2Uge1xuICAgICAgY29uc3QgdGlwID0gZG9jdW1lbnQuY3JlYXRlRWxlbWVudCgnZGl2Jyk7XG4gICAgICB0aXAuY2xhc3NOYW1lID0gJ2ZyaWVuZHMtZW1wdHktc3RhdGUnO1xuICAgICAgdGlwLnRleHRDb250ZW50ID1cbiAgICAgICAgdGhpcy5uZXQuZ2V0Q29ubmVjdGlvbk1vZGUoKSA9PT0gJ3NlcnZlcidcbiAgICAgICAgICA/ICdPbmx5IHJlYWwgcmVnaXN0ZXJlZCBwbGF5ZXJzIGFwcGVhciBoZXJlLiBTZWFyY2ggYnkgeW91ciBmcmllbmRcdTIwMTlzIE5hbWUgb3IgTmFtZSNUYWcgdG8gc2VuZCBhIGxpdmUgZnJpZW5kIHJlcXVlc3QuJ1xuICAgICAgICAgIDogJ09ubHkgcmVhbCBwbGF5ZXJzIGFwcGVhciBoZXJlLiBDb25uZWN0IGJvdGggZGV2aWNlcyB0byB0aGUgTXVsdGlwbGF5ZXIgU2VydmVyICh0YXAgdGhlIHN0YXR1cyBwaWxsIGFib3ZlKSBvciBvcGVuIGEgc2Vjb25kIHRhYiB0byBzZWFyY2ggYW5kIGFkZCByZWFsIGZyaWVuZHMuJztcbiAgICAgIGxpc3RFbC5hcHBlbmRDaGlsZCh0aXApO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgdXBkYXRlRnJpZW5kc0xvYmJ5VUkoKTogdm9pZCB7XG4gICAgdGhpcy5zZXRUZXh0KCdmci1wMS1uYW1lJywgdGhpcy5zZXR0aW5ncy5wcm9maWxlLm5hbWUpO1xuICAgIHRoaXMuc2V0VGV4dCgnZnItcDEtbHZsJywgU3RyaW5nKHRoaXMuc2V0dGluZ3MucHJvZmlsZS5sZXZlbCkpO1xuICAgIGNvbnN0IHAxSW1nID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2ZyLXAxLWF2YXRhcicpIGFzIEhUTUxJbWFnZUVsZW1lbnQ7XG4gICAgaWYgKHAxSW1nKSBwMUltZy5zcmMgPSB0aGlzLnNldHRpbmdzLnByb2ZpbGUuYXZhdGFyO1xuXG4gICAgY29uc3QgcmVhZHlCdG4gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWZyLXJlYWR5JykgYXMgSFRNTEJ1dHRvbkVsZW1lbnQ7XG4gICAgY29uc3QgcDJCb3ggPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnZnItcDItYm94JykhO1xuXG4gICAgaWYgKHRoaXMubmV0LmNvbm5lY3RlZCAmJiB0aGlzLm5ldC5vcHBvbmVudCkge1xuICAgICAgcDJCb3guY2xhc3NOYW1lID0gJ3ZzLWF2YXRhci1ib3gnO1xuICAgICAgcDJCb3guaW5uZXJIVE1MID0gYDxpbWcgc3JjPVwiJHt0aGlzLm5ldC5vcHBvbmVudC5hdmF0YXJ9XCIgYWx0PVwiJHt0aGlzLm5ldC5vcHBvbmVudC5uYW1lfVwiPjxzcGFuIGNsYXNzPVwibHZsLXN0YXJcIj4ke3RoaXMubmV0Lm9wcG9uZW50LmxldmVsfTwvc3Bhbj5gO1xuICAgICAgdGhpcy5zZXRUZXh0KCdmci1wMi1uYW1lJywgdGhpcy5uZXQub3Bwb25lbnQubmFtZSk7XG4gICAgICB0aGlzLnNldFRleHQoJ2ZyLXAyLXJlYWR5JywgdGhpcy5uZXQub3Bwb25lbnRSZWFkeSA/ICdSRUFEWSEnIDogJ0pPSU5FRCcpO1xuICAgICAgaWYgKHJlYWR5QnRuKSB7XG4gICAgICAgIHJlYWR5QnRuLmRpc2FibGVkID0gZmFsc2U7XG4gICAgICAgIHJlYWR5QnRuLnRleHRDb250ZW50ID0gdGhpcy5uZXQubG9jYWxSZWFkeSA/ICdXQUlUSU5HLi4uJyA6ICdSRUFEWSEnO1xuICAgICAgfVxuICAgIH0gZWxzZSB7XG4gICAgICBwMkJveC5jbGFzc05hbWUgPSAndnMtYXZhdGFyLWJveCBteXN0ZXJ5JztcbiAgICAgIHAyQm94LmlubmVySFRNTCA9ICc/JztcbiAgICAgIHRoaXMuc2V0VGV4dCgnZnItcDItbmFtZScsICdXQUlUSU5HLi4uJyk7XG4gICAgICB0aGlzLnNldFRleHQoJ2ZyLXAyLXJlYWR5JywgJ0lOVklURSBGUklFTkQnKTtcbiAgICAgIGlmIChyZWFkeUJ0bikge1xuICAgICAgICByZWFkeUJ0bi5kaXNhYmxlZCA9IHRydWU7XG4gICAgICAgIHJlYWR5QnRuLnRleHRDb250ZW50ID0gJ1JFQURZISc7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSBjYW5Mb2NhbFBsYXllckFjdCgpOiBib29sZWFuIHtcbiAgICBpZiAodGhpcy51aVNjcmVlbiAhPT0gJ3BsYXlpbmcnIHx8IHRoaXMucGhhc2UgIT09ICdhaW1pbmcnKSByZXR1cm4gZmFsc2U7XG4gICAgaWYgKHRoaXMuaXNMZWF2ZU1vZGFsT3BlbigpKSByZXR1cm4gZmFsc2U7XG4gICAgaWYgKHRoaXMubWF0Y2hUeXBlID09PSAnbG9jYWwnIHx8IHRoaXMubWF0Y2hUeXBlID09PSAncHJhY3RpY2UnKSByZXR1cm4gdHJ1ZTtcbiAgICBpZiAodGhpcy5tYXRjaFR5cGUgPT09ICdhaScpIHJldHVybiB0aGlzLnJ1bGVzLmFjdGl2ZVBsYXllciA9PT0gMTtcbiAgICAvLyBPbmxpbmUgLyBGcmllbmRzOiBvbmx5IGFjdCB3aGVuIGFjdGl2ZVBsYXllciBtYXRjaGVzIGxvY2FsUGxheWVyXG4gICAgcmV0dXJuIHRoaXMucnVsZXMuYWN0aXZlUGxheWVyID09PSB0aGlzLm5ldC5sb2NhbFBsYXllcjtcbiAgfVxuXG4gIC8qKlxuICAgKiBEaXJlY3QgVG91Y2gtYW5kLURyYWcgU3RyaWtlciBQb3NpdGlvbmluZyAmIFB1bGwtQmFjayBBaW1pbmcgKE5PIGJvdHRvbSBzbGlkZXIhKS5cbiAgICogLSBUb3VjaC9kcmFnIHN0cmlrZXIgaG9yaXpvbnRhbGx5IGFsb25nIGJhc2VsaW5lIC0+IHNtb290aGx5IHNsaWRlcyBzdHJpa2VyLlxuICAgKiAtIFB1bGwgYXdheSBmcm9tIHN0cmlrZXIgLT4gc2VhbWxlc3NseSBhaW1zICYgZmxpY2tzIG9uIHJlbGVhc2UuXG4gICAqIC0gVGFwL2RyYWcgYW55d2hlcmUgZWxzZSBvbiBhY3RpdmUgYmFzZWxpbmUgLT4ganVtcHMvc2xpZGVzIHN0cmlrZXIgdGhlcmUuXG4gICAqL1xuICBwcml2YXRlIGJpbmRDYW52YXNJbnB1dCgpOiB2b2lkIHtcbiAgICB0aGlzLmNhbnZhcy5hZGRFdmVudExpc3RlbmVyKCdwb2ludGVyZG93bicsIChlKSA9PiB7XG4gICAgICBpZiAoIXRoaXMuY2FuTG9jYWxQbGF5ZXJBY3QoKSkgcmV0dXJuO1xuICAgICAgaWYgKHRoaXMuYWN0aXZlUG9pbnRlcklkICE9PSBudWxsKSByZXR1cm47XG4gICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICB0aGlzLmNoYXREcmF3ZXIuY2xhc3NMaXN0LmFkZCgnaGlkZGVuJyk7XG5cbiAgICAgIGNvbnN0IHB0ID0gdGhpcy5yZW5kZXJlci5jbGllbnRUb0JvYXJkKGUuY2xpZW50WCwgZS5jbGllbnRZKTtcbiAgICAgIGNvbnN0IHN0cmlrZXIgPSB0aGlzLndvcmxkLmdldFN0cmlrZXIoKTtcbiAgICAgIGlmICghc3RyaWtlciB8fCAhc3RyaWtlci5hY3RpdmUpIHJldHVybjtcblxuICAgICAgY29uc3QgZGlzdFRvU3RyaWtlciA9IE1hdGguaHlwb3QocHQueCAtIHN0cmlrZXIueCwgcHQueSAtIHN0cmlrZXIueSk7XG4gICAgICBjb25zdCBiYXNlWSA9IHRoaXMuZ2V0QWN0aXZlQmFzZWxpbmVZKCk7XG5cbiAgICAgIGlmIChkaXN0VG9TdHJpa2VyIDw9IHN0cmlrZXIucmFkaXVzICogMi42KSB7XG4gICAgICAgIC8vIFRvdWNoaW5nIHRoZSBzdHJpa2VyIGl0c2VsZjogZGVjaWRlIHNsaWRlIHZzIGFpbSBkeW5hbWljYWxseSBvbiBtb3ZlbWVudCFcbiAgICAgICAgdGhpcy5hY3RpdmVQb2ludGVySWQgPSBlLnBvaW50ZXJJZDtcbiAgICAgICAgdGhpcy5kcmFnU3RhcnRCb2FyZCA9IHsgeDogcHQueCwgeTogcHQueSB9O1xuICAgICAgICB0aGlzLmRyYWdNb2RlID0gJ3BlbmRpbmcnO1xuICAgICAgICB0aGlzLmNhbnZhcy5zZXRQb2ludGVyQ2FwdHVyZShlLnBvaW50ZXJJZCk7XG4gICAgICB9IGVsc2UgaWYgKFxuICAgICAgICBNYXRoLmFicyhwdC55IC0gYmFzZVkpIDw9IDAuMDg1ICYmXG4gICAgICAgIHB0LnggPj0gdGhpcy53b3JsZC5jZmcuYmFzZWxpbmVNaW5YIC0gMC4wNyAmJlxuICAgICAgICBwdC54IDw9IHRoaXMud29ybGQuY2ZnLmJhc2VsaW5lTWF4WCArIDAuMDdcbiAgICAgICkge1xuICAgICAgICAvLyBEaXJlY3QgdG91Y2gvZHJhZyBhbnl3aGVyZSBhbG9uZyB0aGUgYWN0aXZlIGJhc2VsaW5lIHRvIHBvc2l0aW9uIHN0cmlrZXJcbiAgICAgICAgdGhpcy5hY3RpdmVQb2ludGVySWQgPSBlLnBvaW50ZXJJZDtcbiAgICAgICAgdGhpcy5kcmFnTW9kZSA9ICdzbGlkZSc7XG4gICAgICAgIHRoaXMuY2FudmFzLnNldFBvaW50ZXJDYXB0dXJlKGUucG9pbnRlcklkKTtcbiAgICAgICAgdGhpcy5zZXRTdHJpa2VyUG9zaXRpb24ocHQueCwgdHJ1ZSk7XG4gICAgICB9XG4gICAgfSk7XG5cbiAgICB0aGlzLmNhbnZhcy5hZGRFdmVudExpc3RlbmVyKCdwb2ludGVybW92ZScsIChlKSA9PiB7XG4gICAgICBpZiAoZS5wb2ludGVySWQgIT09IHRoaXMuYWN0aXZlUG9pbnRlcklkKSByZXR1cm47XG4gICAgICBjb25zdCBwdCA9IHRoaXMucmVuZGVyZXIuY2xpZW50VG9Cb2FyZChlLmNsaWVudFgsIGUuY2xpZW50WSk7XG4gICAgICBjb25zdCBzdHJpa2VyID0gdGhpcy53b3JsZC5nZXRTdHJpa2VyKCk7XG4gICAgICBpZiAoIXN0cmlrZXIpIHJldHVybjtcblxuICAgICAgaWYgKHRoaXMuZHJhZ01vZGUgPT09ICdwZW5kaW5nJykge1xuICAgICAgICBjb25zdCBkeCA9IHB0LnggLSB0aGlzLmRyYWdTdGFydEJvYXJkLng7XG4gICAgICAgIGNvbnN0IGR5ID0gcHQueSAtIHRoaXMuZHJhZ1N0YXJ0Qm9hcmQueTtcbiAgICAgICAgY29uc3QgZGlzdCA9IE1hdGguaHlwb3QoZHgsIGR5KTtcbiAgICAgICAgaWYgKGRpc3QgPCAwLjAxMSkgcmV0dXJuO1xuXG4gICAgICAgIGNvbnN0IHBsYWNlbWVudE9rID0gaXNTdHJpa2VyUGxhY2VtZW50VmFsaWQoXG4gICAgICAgICAgdGhpcy53b3JsZC5waWVjZXMsXG4gICAgICAgICAgc3RyaWtlci54LFxuICAgICAgICAgIHN0cmlrZXIueSxcbiAgICAgICAgICB0aGlzLndvcmxkLmNmZ1xuICAgICAgICApO1xuXG4gICAgICAgIC8vIElmIG1vdmluZyBwcmVkb21pbmFudGx5IGhvcml6b250YWxseSBhbG9uZyB0aGUgYmFzZWxpbmUgKG9yIHN0cmlrZXIgaXMgYmxvY2tlZCksIGVudGVyIFNMSURFIG1vZGUhXG4gICAgICAgIGlmICghcGxhY2VtZW50T2sgfHwgKE1hdGguYWJzKGR5KSA8IDAuMDMyICYmIE1hdGguYWJzKGR4KSA+IE1hdGguYWJzKGR5KSAqIDEuMTgpKSB7XG4gICAgICAgICAgdGhpcy5kcmFnTW9kZSA9ICdzbGlkZSc7XG4gICAgICAgICAgdGhpcy5zZXRTdHJpa2VyUG9zaXRpb24ocHQueCwgdHJ1ZSk7XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgdGhpcy5kcmFnTW9kZSA9ICdhaW0nO1xuICAgICAgICAgIHRoaXMudXBkYXRlQWltRnJvbVBvaW50KHB0LngsIHB0LnkpO1xuICAgICAgICB9XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cblxuICAgICAgaWYgKHRoaXMuZHJhZ01vZGUgPT09ICdzbGlkZScpIHtcbiAgICAgICAgdGhpcy5zZXRTdHJpa2VyUG9zaXRpb24ocHQueCwgdHJ1ZSk7XG4gICAgICB9IGVsc2UgaWYgKHRoaXMuZHJhZ01vZGUgPT09ICdhaW0nKSB7XG4gICAgICAgIHRoaXMudXBkYXRlQWltRnJvbVBvaW50KHB0LngsIHB0LnkpO1xuICAgICAgfVxuICAgIH0pO1xuXG4gICAgY29uc3QgZW5kRHJhZyA9IChlOiBQb2ludGVyRXZlbnQpID0+IHtcbiAgICAgIGlmIChlLnBvaW50ZXJJZCAhPT0gdGhpcy5hY3RpdmVQb2ludGVySWQpIHJldHVybjtcbiAgICAgIGlmICh0aGlzLmRyYWdNb2RlID09PSAnYWltJykge1xuICAgICAgICBpZiAodGhpcy5haW0udmFsaWQpIHtcbiAgICAgICAgICB0aGlzLmZpcmVTdHJpa2VyKHRoaXMuYWltLmFuZ2xlLCB0aGlzLmFpbS5wb3dlciwgdHJ1ZSk7XG4gICAgICAgIH1cbiAgICAgICAgdGhpcy5haW0uZHJhZ2dpbmcgPSBmYWxzZTtcbiAgICAgICAgdGhpcy5haW0udmFsaWQgPSBmYWxzZTtcbiAgICAgICAgdGhpcy5haW0ucG93ZXIgPSAwO1xuICAgICAgICB0aGlzLnBvd2VyRmlsbC5zdHlsZS5oZWlnaHQgPSAnMCUnO1xuICAgICAgfVxuICAgICAgdGhpcy5kcmFnTW9kZSA9ICdub25lJztcbiAgICAgIHRoaXMuYWN0aXZlUG9pbnRlcklkID0gbnVsbDtcbiAgICAgIHRyeSB7XG4gICAgICAgIHRoaXMuY2FudmFzLnJlbGVhc2VQb2ludGVyQ2FwdHVyZShlLnBvaW50ZXJJZCk7XG4gICAgICB9IGNhdGNoIHtcbiAgICAgICAgLy8gaWdub3JlXG4gICAgICB9XG4gICAgfTtcblxuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJ1cCcsIGVuZERyYWcpO1xuICAgIHRoaXMuY2FudmFzLmFkZEV2ZW50TGlzdGVuZXIoJ3BvaW50ZXJjYW5jZWwnLCBlbmREcmFnKTtcblxuICAgIC8vIE9wdGlvbmFsIGRlc2t0b3Aga2V5Ym9hcmQgYWNjZXNzaWJpbGl0eSAoTGVmdC9SaWdodC9BL0QgdG8gcG9zaXRpb24gc3RyaWtlciwgU3BhY2UgdG8gZmxpY2spXG4gICAgd2luZG93LmFkZEV2ZW50TGlzdGVuZXIoJ2tleWRvd24nLCAoZSkgPT4ge1xuICAgICAgaWYgKGUua2V5ID09PSAnRXNjYXBlJyAmJiB0aGlzLmlzTGVhdmVNb2RhbE9wZW4oKSkge1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDbGljaygpO1xuICAgICAgICB0aGlzLmNsb3NlTGVhdmVNYXRjaE1vZGFsKCk7XG4gICAgICAgIHJldHVybjtcbiAgICAgIH1cbiAgICAgIGlmICghdGhpcy5jYW5Mb2NhbFBsYXllckFjdCgpKSByZXR1cm47XG4gICAgICBpZiAoKGUudGFyZ2V0IGFzIEhUTUxFbGVtZW50KT8udGFnTmFtZSA9PT0gJ0lOUFVUJykgcmV0dXJuO1xuICAgICAgY29uc3Qgc3RyaWtlciA9IHRoaXMud29ybGQuZ2V0U3RyaWtlcigpO1xuICAgICAgaWYgKCFzdHJpa2VyIHx8ICFzdHJpa2VyLmFjdGl2ZSkgcmV0dXJuO1xuXG4gICAgICBpZiAoZS5rZXkgPT09ICdBcnJvd0xlZnQnIHx8IGUua2V5ID09PSAnYScgfHwgZS5rZXkgPT09ICdBJykge1xuICAgICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICAgIHRoaXMuc2V0U3RyaWtlclBvc2l0aW9uKHN0cmlrZXIueCAtIDAuMDM1LCB0cnVlKTtcbiAgICAgIH0gZWxzZSBpZiAoZS5rZXkgPT09ICdBcnJvd1JpZ2h0JyB8fCBlLmtleSA9PT0gJ2QnIHx8IGUua2V5ID09PSAnRCcpIHtcbiAgICAgICAgdGhpcy5hdWRpby51bmxvY2tBbmRTdGFydEJnbSgpO1xuICAgICAgICB0aGlzLnNldFN0cmlrZXJQb3NpdGlvbihzdHJpa2VyLnggKyAwLjAzNSwgdHJ1ZSk7XG4gICAgICB9IGVsc2UgaWYgKGUua2V5ID09PSAnICcgfHwgZS5rZXkgPT09ICdFbnRlcicpIHtcbiAgICAgICAgZS5wcmV2ZW50RGVmYXVsdCgpO1xuICAgICAgICB0aGlzLmF1ZGlvLnVubG9ja0FuZFN0YXJ0QmdtKCk7XG4gICAgICAgIGNvbnN0IGRpciA9IHRoaXMucnVsZXMuYWN0aXZlUGxheWVyID09PSAxID8gLU1hdGguUEkgLyAyIDogTWF0aC5QSSAvIDI7XG4gICAgICAgIHRoaXMuZmlyZVN0cmlrZXIoZGlyLCAwLjc4LCB0cnVlKTtcbiAgICAgIH1cbiAgICB9KTtcbiAgfVxuXG4gIHByaXZhdGUgZ2V0QWN0aXZlQmFzZWxpbmVZKCk6IG51bWJlciB7XG4gICAgcmV0dXJuIHRoaXMucnVsZXMuYWN0aXZlUGxheWVyID09PSAxXG4gICAgICA/IHRoaXMud29ybGQuY2ZnLmJhc2VsaW5lWTFcbiAgICAgIDogdGhpcy53b3JsZC5jZmcuYmFzZWxpbmVZMjtcbiAgfVxuXG4gIHByaXZhdGUgc2V0U3RyaWtlclBvc2l0aW9uKHJhd1g6IG51bWJlciwgYnJvYWRjYXN0ID0gZmFsc2UpOiB2b2lkIHtcbiAgICBjb25zdCBzdHJpa2VyID0gdGhpcy53b3JsZC5nZXRTdHJpa2VyKCk7XG4gICAgaWYgKCFzdHJpa2VyKSByZXR1cm47XG4gICAgY29uc3QgY2ZnID0gdGhpcy53b3JsZC5jZmc7XG4gICAgY29uc3QgeCA9IE1hdGgubWF4KGNmZy5iYXNlbGluZU1pblgsIE1hdGgubWluKGNmZy5iYXNlbGluZU1heFgsIHJhd1gpKTtcbiAgICBzdHJpa2VyLnggPSB4O1xuICAgIHN0cmlrZXIueSA9IHRoaXMuZ2V0QWN0aXZlQmFzZWxpbmVZKCk7XG4gICAgc3RyaWtlci52eCA9IDA7XG4gICAgc3RyaWtlci52eSA9IDA7XG4gICAgc3RyaWtlci5hY3RpdmUgPSB0cnVlO1xuICAgIHN0cmlrZXIucG9ja2V0aW5nID0gbnVsbDtcblxuICAgIGlmIChicm9hZGNhc3QpIHtcbiAgICAgIGNvbnN0IG5vdyA9IHBlcmZvcm1hbmNlLm5vdygpO1xuICAgICAgaWYgKG5vdyAtIHRoaXMubGFzdFN0cmlrZXJTZW5kTXMgPiA0NSkge1xuICAgICAgICB0aGlzLmxhc3RTdHJpa2VyU2VuZE1zID0gbm93O1xuICAgICAgICB0aGlzLm5ldC5zZW5kU3RyaWtlck1vdmUoeCk7XG4gICAgICB9XG4gICAgfVxuICB9XG5cbiAgcHJpdmF0ZSB1cGRhdGVBaW1Gcm9tUG9pbnQocHg6IG51bWJlciwgcHk6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IHN0cmlrZXIgPSB0aGlzLndvcmxkLmdldFN0cmlrZXIoKTtcbiAgICBpZiAoIXN0cmlrZXIpIHJldHVybjtcbiAgICBjb25zdCBkeCA9IHN0cmlrZXIueCAtIHB4O1xuICAgIGNvbnN0IGR5ID0gc3RyaWtlci55IC0gcHk7XG4gICAgY29uc3QgZGlzdCA9IE1hdGguaHlwb3QoZHgsIGR5KTtcbiAgICBjb25zdCBtYXhQdWxsID0gdGhpcy53b3JsZC5jZmcubWF4UHVsbERpc3Q7XG4gICAgY29uc3QgY2xhbXBlZERpc3QgPSBNYXRoLm1pbihkaXN0LCBtYXhQdWxsKTtcblxuICAgIGNvbnN0IGFuZ2xlID0gZGlzdCA+IDFlLTUgPyBNYXRoLmF0YW4yKGR5LCBkeCkgOiAtTWF0aC5QSSAvIDI7XG4gICAgY29uc3QgcG93ZXIgPSBNYXRoLm1pbigxLCBjbGFtcGVkRGlzdCAvIG1heFB1bGwpO1xuICAgIGNvbnN0IHZhbGlkID0gZGlzdCA+PSB0aGlzLndvcmxkLmNmZy5taW5QdWxsRGlzdDtcblxuICAgIHRoaXMuYWltID0ge1xuICAgICAgZHJhZ2dpbmc6IHRydWUsXG4gICAgICBwdWxsWDogc3RyaWtlci54IC0gTWF0aC5jb3MoYW5nbGUpICogY2xhbXBlZERpc3QsXG4gICAgICBwdWxsWTogc3RyaWtlci55IC0gTWF0aC5zaW4oYW5nbGUpICogY2xhbXBlZERpc3QsXG4gICAgICBhbmdsZSxcbiAgICAgIHBvd2VyLFxuICAgICAgdmFsaWQsXG4gICAgfTtcbiAgICB0aGlzLnBvd2VyRmlsbC5zdHlsZS5oZWlnaHQgPSBgJHtNYXRoLnJvdW5kKCh2YWxpZCA/IHBvd2VyIDogMCkgKiAxMDApfSVgO1xuICB9XG5cbiAgcHVibGljIGZpcmVTdHJpa2VyKGFuZ2xlUmFkOiBudW1iZXIsIHBvd2VyMDE6IG51bWJlciwgYnJvYWRjYXN0ID0gZmFsc2UpOiBib29sZWFuIHtcbiAgICBpZiAodGhpcy51aVNjcmVlbiAhPT0gJ3BsYXlpbmcnIHx8IHRoaXMucGhhc2UgIT09ICdhaW1pbmcnKSByZXR1cm4gZmFsc2U7XG4gICAgY29uc3Qgc3RyaWtlciA9IHRoaXMud29ybGQuZ2V0U3RyaWtlcigpO1xuICAgIGlmICghc3RyaWtlciB8fCAhc3RyaWtlci5hY3RpdmUpIHJldHVybiBmYWxzZTtcbiAgICBpZiAoIWlzU3RyaWtlclBsYWNlbWVudFZhbGlkKHRoaXMud29ybGQucGllY2VzLCBzdHJpa2VyLngsIHN0cmlrZXIueSwgdGhpcy53b3JsZC5jZmcpKSB7XG4gICAgICByZXR1cm4gZmFsc2U7XG4gICAgfVxuXG4gICAgY29uc3Qgc3RyaWtlckRlZiA9IGdldFN0cmlrZXJEZWYodGhpcy5zZXR0aW5ncy5wcm9maWxlLnN0cmlrZXJTa2luKTtcbiAgICBjb25zdCBwID0gTWF0aC5tYXgoMC4wOCwgTWF0aC5taW4oMSwgcG93ZXIwMSkpO1xuICAgIGNvbnN0IHNwZWVkID1cbiAgICAgIHRoaXMud29ybGQuY2ZnLm1heFN0cmlrZXJTcGVlZCAqXG4gICAgICBzdHJpa2VyRGVmLnBvd2VyTXVsdCAqXG4gICAgICAoMC4xNCArIDAuODYgKiBNYXRoLnBvdyhwLCAxLjE4KSk7XG4gICAgc3RyaWtlci52eCA9IE1hdGguY29zKGFuZ2xlUmFkKSAqIHNwZWVkO1xuICAgIHN0cmlrZXIudnkgPSBNYXRoLnNpbihhbmdsZVJhZCkgKiBzcGVlZDtcbiAgICBzdHJpa2VyLmFuZ1ZlbCA9IChNYXRoLnJhbmRvbSgpIC0gMC41KSAqIDQgKiBwICogc3RyaWtlckRlZi5zcGluTXVsdDtcblxuICAgIHRoaXMucG9ja2V0ZWRUaGlzU2hvdCA9IFtdO1xuICAgIHRoaXMucGhhc2UgPSAnbW92aW5nJztcbiAgICB0aGlzLnNldHRsZVRpbWVyID0gMDtcbiAgICB0aGlzLnBvd2VyRmlsbC5zdHlsZS5oZWlnaHQgPSAnMCUnO1xuICAgIHRoaXMudHVyblNlcSsrO1xuXG4gICAgaWYgKGJyb2FkY2FzdCAmJiAodGhpcy5tYXRjaFR5cGUgPT09ICdvbmxpbmUnIHx8IHRoaXMubWF0Y2hUeXBlID09PSAnZnJpZW5kcycpKSB7XG4gICAgICB0aGlzLm5ldC5zZW5kU2hvdCh7XG4gICAgICAgIHN0cmlrZXJYOiBzdHJpa2VyLngsXG4gICAgICAgIGFuZ2xlOiBhbmdsZVJhZCxcbiAgICAgICAgcG93ZXI6IHAsXG4gICAgICAgIHR1cm5TZXE6IHRoaXMudHVyblNlcSxcbiAgICAgICAgc2VuZGVyOiB0aGlzLnJ1bGVzLmFjdGl2ZVBsYXllcixcbiAgICAgIH0pO1xuICAgIH1cblxuICAgIHRoaXMuYXVkaW8ucGxheUZsaWNrKHApO1xuICAgIHRoaXMucmVuZGVyZXIuc3Bhd25Db2xsaXNpb25QYXJ0aWNsZXMoc3RyaWtlci54LCBzdHJpa2VyLnksIHNwZWVkICogMC40NSwgJ2N1c2hpb24nKTtcbiAgICB0aGlzLnVwZGF0ZUhVRCgpO1xuICAgIHJldHVybiB0cnVlO1xuICB9XG5cbiAgcHJpdmF0ZSBhcHBseVJlbW90ZVNob3Qoc2hvdDogU2hvdFBhY2tldCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnVpU2NyZWVuICE9PSAncGxheWluZycgfHwgdGhpcy5waGFzZSAhPT0gJ2FpbWluZycpIHJldHVybjtcbiAgICB0aGlzLnNldFN0cmlrZXJQb3NpdGlvbihzaG90LnN0cmlrZXJYLCBmYWxzZSk7XG4gICAgdGhpcy5maXJlU3RyaWtlcihzaG90LmFuZ2xlLCBzaG90LnBvd2VyLCBmYWxzZSk7XG4gIH1cblxuICBwcml2YXRlIGFwcGx5U3RhdGVTeW5jKHN5bmM6IFN0YXRlU3luY1BhY2tldCk6IHZvaWQge1xuICAgIGlmICh0aGlzLnVpU2NyZWVuICE9PSAncGxheWluZycpIHJldHVybjtcbiAgICAvLyBSZWNvbmNpbGUgcGllY2UgcG9zaXRpb25zICYgcnVsZXMgYWZ0ZXIgcmVtb3RlIHR1cm4gc2V0dGxlc1xuICAgIGZvciAoY29uc3Qgc3Agb2Ygc3luYy5waWVjZXMpIHtcbiAgICAgIGNvbnN0IGxvY2FsID0gdGhpcy53b3JsZC5waWVjZXMuZmluZCgocCkgPT4gcC5pZCA9PT0gc3AuaWQpO1xuICAgICAgaWYgKGxvY2FsKSB7XG4gICAgICAgIGxvY2FsLnggPSBzcC54O1xuICAgICAgICBsb2NhbC55ID0gc3AueTtcbiAgICAgICAgbG9jYWwudnggPSAwO1xuICAgICAgICBsb2NhbC52eSA9IDA7XG4gICAgICAgIGxvY2FsLmFjdGl2ZSA9IHNwLmFjdGl2ZTtcbiAgICAgICAgbG9jYWwucG9ja2V0aW5nID0gbnVsbDtcbiAgICAgIH1cbiAgICB9XG4gICAgdGhpcy5ydWxlcyA9IHsgLi4uc3luYy5ydWxlcyB9O1xuICAgIHRoaXMudXBkYXRlSFVEKCk7XG4gIH1cblxuICBwdWJsaWMgc3RhcnRNYXRjaChtb2RlOiBHYW1lTW9kZSwgbWF0Y2hUeXBlOiBNYXRjaFR5cGUgPSB0aGlzLm1hdGNoVHlwZSk6IHZvaWQge1xuICAgIHRoaXMuc2VsZWN0ZWRNb2RlID0gbW9kZTtcbiAgICB0aGlzLm1hdGNoVHlwZSA9IG1hdGNoVHlwZTtcbiAgICB0aGlzLnJ1bGVzID0gY3JlYXRlSW5pdGlhbFJ1bGVzU3RhdGUobW9kZSk7XG4gICAgdGhpcy53b3JsZC5yZXNldFJhY2soKTtcbiAgICB0aGlzLnBoYXNlID0gJ2FpbWluZyc7XG4gICAgdGhpcy5wb2NrZXRlZFRoaXNTaG90ID0gW107XG4gICAgdGhpcy5hY2N1bXVsYXRvciA9IDA7XG4gICAgdGhpcy5zZXR0bGVUaW1lciA9IDA7XG4gICAgdGhpcy50dXJuU2VxID0gMDtcbiAgICB0aGlzLnR1cm5UaW1lciA9IHRoaXMudHVybkR1cmF0aW9uO1xuICAgIHRoaXMuYWlQZW5kaW5nUGxhbiA9IG51bGw7XG4gICAgdGhpcy5wb3dlckZpbGwuc3R5bGUuaGVpZ2h0ID0gJzAlJztcbiAgICB0aGlzLmNsZWFyQ2hhdEJ1YmJsZXMoKTtcblxuICAgIC8vIEFjdGl2YXRlIFdlYlJUQyB2b2ljZSBzZXNzaW9uIG9ubHkgZm9yIGxpdmUgaHVtYW4gbXVsdGlwbGF5ZXJcbiAgICBjb25zdCBpc0h1bWFuTXAgPVxuICAgICAgKG1hdGNoVHlwZSA9PT0gJ29ubGluZScgfHwgbWF0Y2hUeXBlID09PSAnZnJpZW5kcycpICYmXG4gICAgICB0aGlzLm5ldC5jb25uZWN0ZWQgJiZcbiAgICAgICF0aGlzLm5ldC5vcHBvbmVudElzQm90O1xuICAgIGlmIChpc0h1bWFuTXApIHtcbiAgICAgIHRoaXMudm9pY2Uuc2V0U2Vzc2lvbkFjdGl2ZSh0cnVlLCB0aGlzLm5ldC5sb2NhbFBsYXllciA9PT0gMSk7XG4gICAgfSBlbHNlIHtcbiAgICAgIHRoaXMudm9pY2Uuc3RvcCgpO1xuICAgIH1cblxuICAgIGNvbnN0IHJlbWF0Y2hCdG4gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLXJlbWF0Y2gnKTtcbiAgICBpZiAocmVtYXRjaEJ0bikgcmVtYXRjaEJ0bi50ZXh0Q29udGVudCA9ICdcdTIxQkIgUkVNQVRDSCEnO1xuXG4gICAgdGhpcy5wcmFjdGljZUJhci5jbGFzc0xpc3QudG9nZ2xlKCd2aXNpYmxlJywgbW9kZSA9PT0gJ3ByYWN0aWNlJyk7XG4gICAgdGhpcy5uZXQudXBkYXRlUHJlc2VuY2UoJ2luLW1hdGNoJywgdGhpcy5zZXR0aW5ncy5wcm9maWxlKTtcbiAgICB0aGlzLnNob3dTY3JlZW4oJ3BsYXlpbmcnKTtcbiAgICB0aGlzLnJlc2V0U3RyaWtlckZvckFjdGl2ZVBsYXllcigpO1xuICAgIHRoaXMudXBkYXRlSFVEKCk7XG4gICAgdGhpcy5zaG93QmFubmVyKHRoaXMucnVsZXMubGFzdEJhbm5lciwgdGhpcy5ydWxlcy5sYXN0QmFubmVyVG9uZSk7XG4gICAgdGhpcy5zY2hlZHVsZUFpSWZOZWVkZWQoKTtcbiAgfVxuXG4gIHB1YmxpYyBsb2FkVGVzdFNjZW5hcmlvKG5hbWU6ICdkaXJlY3QnIHwgJ2dsYW5jaW5nJyB8ICdicmVhaycgfCAnYmFuaycgfCAnZ3JhemUnKTogdm9pZCB7XG4gICAgaWYgKHRoaXMudWlTY3JlZW4gIT09ICdwbGF5aW5nJykge1xuICAgICAgdGhpcy5zdGFydE1hdGNoKCdwcmFjdGljZScsICdwcmFjdGljZScpO1xuICAgIH1cbiAgICB0aGlzLndvcmxkLmxvYWRUZXN0U2NlbmFyaW8obmFtZSk7XG4gICAgdGhpcy5waGFzZSA9ICdhaW1pbmcnO1xuICAgIHRoaXMucG9ja2V0ZWRUaGlzU2hvdCA9IFtdO1xuICAgIHRoaXMucmVzZXRTdHJpa2VyRm9yQWN0aXZlUGxheWVyKCk7XG4gICAgdGhpcy51cGRhdGVIVUQoKTtcbiAgICBjb25zdCBsYWJlbHM6IFJlY29yZDx0eXBlb2YgbmFtZSwgc3RyaW5nPiA9IHtcbiAgICAgIGJyZWFrOiAnTG9hZGVkOiBUcmFkaXRpb25hbCAxOS1Db2luIFJhY2snLFxuICAgICAgZGlyZWN0OiAnVGVzdDogRGlyZWN0IEhlYWQtT24gTW9tZW50dW0gVHJhbnNmZXInLFxuICAgICAgZ2xhbmNpbmc6ICdUZXN0OiAzNVx1MDBCMCBHbGFuY2luZyBDdXQgU2hvdCcsXG4gICAgICBiYW5rOiAnVGVzdDogQ3VzaGlvbiBSZWJvdW5kIEJhbmsgU2hvdCcsXG4gICAgICBncmF6ZTogJ1Rlc3Q6IFBvY2tldCBFZGdlIHZzIENsZWFuIENhcHR1cmUnLFxuICAgIH07XG4gICAgdGhpcy5zaG93QmFubmVyKGxhYmVsc1tuYW1lXSwgJ2luZm8nKTtcbiAgfVxuXG4gIHByaXZhdGUgcmVzZXRTdHJpa2VyRm9yQWN0aXZlUGxheWVyKCk6IHZvaWQge1xuICAgIGNvbnN0IGJhc2VZID0gdGhpcy5nZXRBY3RpdmVCYXNlbGluZVkoKTtcbiAgICBjb25zdCBsZWdhbFggPSBmaW5kTGVnYWxTdHJpa2VyWCh0aGlzLndvcmxkLnBpZWNlcywgYmFzZVksIDAuNSwgdGhpcy53b3JsZC5jZmcpO1xuICAgIHRoaXMuc2V0U3RyaWtlclBvc2l0aW9uKGxlZ2FsWCwgZmFsc2UpO1xuICAgIHRoaXMudHVyblRpbWVyID0gdGhpcy50dXJuRHVyYXRpb247XG4gIH1cblxuICBwcml2YXRlIGlzQWlUdXJuKCk6IGJvb2xlYW4ge1xuICAgIGlmICh0aGlzLnVpU2NyZWVuICE9PSAncGxheWluZycgfHwgdGhpcy5waGFzZSAhPT0gJ2FpbWluZycpIHJldHVybiBmYWxzZTtcbiAgICBpZiAodGhpcy5tYXRjaFR5cGUgPT09ICdhaScgJiYgdGhpcy5ydWxlcy5hY3RpdmVQbGF5ZXIgPT09IDIpIHJldHVybiB0cnVlO1xuICAgIGlmICh0aGlzLm1hdGNoVHlwZSA9PT0gJ29ubGluZScgJiYgdGhpcy5uZXQub3Bwb25lbnRJc0JvdCAmJiB0aGlzLnJ1bGVzLmFjdGl2ZVBsYXllciA9PT0gMikge1xuICAgICAgcmV0dXJuIHRydWU7XG4gICAgfVxuICAgIHJldHVybiBmYWxzZTtcbiAgfVxuXG4gIHByaXZhdGUgc2NoZWR1bGVBaUlmTmVlZGVkKCk6IHZvaWQge1xuICAgIGlmICghdGhpcy5pc0FpVHVybigpKSB7XG4gICAgICB0aGlzLmFpUGVuZGluZ1BsYW4gPSBudWxsO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBjb25zdCBzdHJpa2VyID0gdGhpcy53b3JsZC5nZXRTdHJpa2VyKCk7XG4gICAgdGhpcy5haVNsaWRlU3RhcnRYID0gc3RyaWtlcj8ueCA/PyAwLjU7XG4gICAgdGhpcy5haVNsaWRlUHJvZ3Jlc3MgPSAwO1xuICAgIHRoaXMuYWlUaGlua1RpbWVyID0gMC43NSArIE1hdGgucmFuZG9tKCkgKiAwLjU1O1xuICAgIHRoaXMuYWlQZW5kaW5nUGxhbiA9IGNvbXB1dGVBaVNob3QoXG4gICAgICB0aGlzLndvcmxkLFxuICAgICAgdGhpcy5ydWxlcyxcbiAgICAgIHRoaXMucnVsZXMuYWN0aXZlUGxheWVyLFxuICAgICAgdGhpcy5tYXRjaFR5cGUgPT09ICdvbmxpbmUnID8gMC44IDogMC43NFxuICAgICk7XG4gIH1cblxuICBwcml2YXRlIHN0ZXBTaW11bGF0aW9uKGR0OiBudW1iZXIpOiB2b2lkIHtcbiAgICAvLyBEcml2ZSBtYXRjaG1ha2luZyBmb3VuZCBjb3VudGRvd24gZGV0ZXJtaW5pc3RpY2FsbHlcbiAgICBpZiAodGhpcy51aVNjcmVlbiA9PT0gJ21hdGNobWFraW5nJyAmJiB0aGlzLm1tRm91bmRQZW5kaW5nKSB7XG4gICAgICB0aGlzLm1tQ291bnRkb3duIC09IGR0O1xuICAgICAgaWYgKHRoaXMubW1Db3VudGRvd24gPD0gMCkge1xuICAgICAgICB0aGlzLm1tRm91bmRQZW5kaW5nID0gZmFsc2U7XG4gICAgICAgIHRoaXMuc3RhcnRNYXRjaCh0aGlzLnNlbGVjdGVkTW9kZSwgJ29ubGluZScpO1xuICAgICAgfVxuICAgICAgcmV0dXJuO1xuICAgIH1cblxuICAgIGNvbnN0IHBhdXNlT2ZmbGluZVRpbWVycyA9XG4gICAgICB0aGlzLmlzTGVhdmVNb2RhbE9wZW4oKSAmJlxuICAgICAgKHRoaXMubWF0Y2hUeXBlID09PSAnYWknIHx8IHRoaXMubWF0Y2hUeXBlID09PSAnbG9jYWwnIHx8IHRoaXMubmV0Lm9wcG9uZW50SXNCb3QpO1xuXG4gICAgLy8gVHVybiB0aW1lciBpbiBPbmxpbmUgLyBGcmllbmRzIC8gQUkgbW9kZXNcbiAgICBpZiAoXG4gICAgICAhcGF1c2VPZmZsaW5lVGltZXJzICYmXG4gICAgICB0aGlzLnVpU2NyZWVuID09PSAncGxheWluZycgJiZcbiAgICAgIHRoaXMucGhhc2UgPT09ICdhaW1pbmcnICYmXG4gICAgICAodGhpcy5tYXRjaFR5cGUgPT09ICdvbmxpbmUnIHx8IHRoaXMubWF0Y2hUeXBlID09PSAnZnJpZW5kcycgfHwgdGhpcy5tYXRjaFR5cGUgPT09ICdhaScpXG4gICAgKSB7XG4gICAgICB0aGlzLnR1cm5UaW1lciA9IE1hdGgubWF4KDAsIHRoaXMudHVyblRpbWVyIC0gZHQpO1xuICAgICAgdGhpcy51cGRhdGVUaW1lclVJKCk7XG4gICAgICBpZiAodGhpcy50dXJuVGltZXIgPD0gMCAmJiB0aGlzLmNhbkxvY2FsUGxheWVyQWN0KCkpIHtcbiAgICAgICAgLy8gQXV0by1zd2l0Y2ggdHVybiBvbiB0aW1lb3V0XG4gICAgICAgIHRoaXMucnVsZXMuYWN0aXZlUGxheWVyID0gdGhpcy5ydWxlcy5hY3RpdmVQbGF5ZXIgPT09IDEgPyAyIDogMTtcbiAgICAgICAgdGhpcy5yZXNldFN0cmlrZXJGb3JBY3RpdmVQbGF5ZXIoKTtcbiAgICAgICAgdGhpcy5zaG93QmFubmVyKCdUaW1lIHVwISBUdXJuIHN3aXRjaGVkLicsICdmb3VsJyk7XG4gICAgICAgIHRoaXMudXBkYXRlSFVEKCk7XG4gICAgICAgIHRoaXMuc2NoZWR1bGVBaUlmTmVlZGVkKCk7XG4gICAgICB9XG4gICAgfVxuXG4gICAgLy8gQUkgc21vb3RoIHN0cmlrZXIgc2xpZGUgJiBzaG90IGV4ZWN1dGlvblxuICAgIGlmICghcGF1c2VPZmZsaW5lVGltZXJzICYmIHRoaXMuaXNBaVR1cm4oKSAmJiB0aGlzLmFpUGVuZGluZ1BsYW4pIHtcbiAgICAgIHRoaXMuYWlTbGlkZVByb2dyZXNzID0gTWF0aC5taW4oMSwgdGhpcy5haVNsaWRlUHJvZ3Jlc3MgKyBkdCAqIDEuOSk7XG4gICAgICBjb25zdCBlYXNlID0gMSAtIE1hdGgucG93KDEgLSB0aGlzLmFpU2xpZGVQcm9ncmVzcywgMyk7XG4gICAgICBjb25zdCBjdXJYID0gdGhpcy5haVNsaWRlU3RhcnRYICsgKHRoaXMuYWlQZW5kaW5nUGxhbi5zdHJpa2VyWCAtIHRoaXMuYWlTbGlkZVN0YXJ0WCkgKiBlYXNlO1xuICAgICAgdGhpcy5zZXRTdHJpa2VyUG9zaXRpb24oY3VyWCwgZmFsc2UpO1xuXG4gICAgICB0aGlzLmFpVGhpbmtUaW1lciAtPSBkdDtcbiAgICAgIGlmICh0aGlzLmFpVGhpbmtUaW1lciA8PSAwICYmIHRoaXMuYWlTbGlkZVByb2dyZXNzID49IDEpIHtcbiAgICAgICAgY29uc3QgcGxhbiA9IHRoaXMuYWlQZW5kaW5nUGxhbjtcbiAgICAgICAgdGhpcy5haVBlbmRpbmdQbGFuID0gbnVsbDtcbiAgICAgICAgdGhpcy5maXJlU3RyaWtlcihwbGFuLmFuZ2xlLCBwbGFuLnBvd2VyLCBmYWxzZSk7XG4gICAgICB9XG4gICAgfVxuXG4gICAgY29uc3QgZml4ZWREdCA9IHRoaXMud29ybGQuY2ZnLmZpeGVkRHQ7XG4gICAgdGhpcy5hY2N1bXVsYXRvciA9IE1hdGgubWluKHRoaXMuYWNjdW11bGF0b3IgKyBkdCwgMC4xKTtcblxuICAgIHdoaWxlICh0aGlzLmFjY3VtdWxhdG9yID49IGZpeGVkRHQpIHtcbiAgICAgIHRoaXMuYWNjdW11bGF0b3IgLT0gZml4ZWREdDtcblxuICAgICAgaWYgKHRoaXMudWlTY3JlZW4gPT09ICdwbGF5aW5nJyAmJiAodGhpcy5waGFzZSA9PT0gJ21vdmluZycgfHwgdGhpcy5waGFzZSA9PT0gJ3NldHRsaW5nJykpIHtcbiAgICAgICAgY29uc3QgZXZlbnRzID0gdGhpcy53b3JsZC5zdGVwRml4ZWQoKTtcbiAgICAgICAgZm9yIChjb25zdCBldiBvZiBldmVudHMpIHtcbiAgICAgICAgICBpZiAoZXYudHlwZSA9PT0gJ3BvY2tldCcpIHtcbiAgICAgICAgICAgIHRoaXMucG9ja2V0ZWRUaGlzU2hvdC5wdXNoKGV2LmtpbmRBKTtcbiAgICAgICAgICAgIHRoaXMuYXVkaW8ucGxheVBvY2tldChldi5raW5kQSk7XG4gICAgICAgICAgICB0aGlzLnJlbmRlcmVyLnNwYXduUG9ja2V0Q2VsZWJyYXRpb24oXG4gICAgICAgICAgICAgIGV2LngsXG4gICAgICAgICAgICAgIGV2LnksXG4gICAgICAgICAgICAgIGV2LmtpbmRBID09PSAncXVlZW4nLFxuICAgICAgICAgICAgICBldi5raW5kQSA9PT0gJ3N0cmlrZXInXG4gICAgICAgICAgICApO1xuICAgICAgICAgIH0gZWxzZSBpZiAoZXYudHlwZSA9PT0gJ2NvaW4tY29pbicgfHwgZXYudHlwZSA9PT0gJ3N0cmlrZXItY29pbicpIHtcbiAgICAgICAgICAgIHRoaXMuYXVkaW8ucGxheUNvaW5IaXQoZXYuc3BlZWQsIGV2LnR5cGUgPT09ICdzdHJpa2VyLWNvaW4nKTtcbiAgICAgICAgICAgIHRoaXMucmVuZGVyZXIuc3Bhd25Db2xsaXNpb25QYXJ0aWNsZXMoZXYueCwgZXYueSwgZXYuc3BlZWQsIGV2LnR5cGUpO1xuICAgICAgICAgIH0gZWxzZSBpZiAoZXYudHlwZSA9PT0gJ2N1c2hpb24nKSB7XG4gICAgICAgICAgICB0aGlzLmF1ZGlvLnBsYXlDdXNoaW9uSGl0KGV2LnNwZWVkKTtcbiAgICAgICAgICAgIGlmIChldi5zcGVlZCA+IDAuMjUpIHtcbiAgICAgICAgICAgICAgdGhpcy5yZW5kZXJlci5zcGF3bkNvbGxpc2lvblBhcnRpY2xlcyhldi54LCBldi55LCBldi5zcGVlZCwgJ2N1c2hpb24nKTtcbiAgICAgICAgICAgIH1cbiAgICAgICAgICB9XG4gICAgICAgIH1cblxuICAgICAgICBjb25zdCBzdHJpa2VyID0gdGhpcy53b3JsZC5nZXRTdHJpa2VyKCk7XG4gICAgICAgIGlmIChzdHJpa2VyICYmIHN0cmlrZXIuYWN0aXZlKSB7XG4gICAgICAgICAgY29uc3Qgc3BkID0gTWF0aC5oeXBvdChzdHJpa2VyLnZ4LCBzdHJpa2VyLnZ5KTtcbiAgICAgICAgICB0aGlzLnJlbmRlcmVyLmVtaXRTdHJpa2VyVHJhaWwoXG4gICAgICAgICAgICBzdHJpa2VyLngsXG4gICAgICAgICAgICBzdHJpa2VyLnksXG4gICAgICAgICAgICBzcGQsXG4gICAgICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUuc3RyaWtlclNraW4sXG4gICAgICAgICAgICBmaXhlZER0XG4gICAgICAgICAgKTtcbiAgICAgICAgfVxuXG4gICAgICAgIGNvbnN0IG1vdmluZyA9IGFyZVBpZWNlc01vdmluZyh0aGlzLndvcmxkLnBpZWNlcywgdGhpcy53b3JsZC5jZmcpO1xuICAgICAgICBpZiAoIW1vdmluZykge1xuICAgICAgICAgIHRoaXMucGhhc2UgPSAnc2V0dGxpbmcnO1xuICAgICAgICAgIHRoaXMuc2V0dGxlVGltZXIgKz0gZml4ZWREdDtcbiAgICAgICAgICBpZiAodGhpcy5zZXR0bGVUaW1lciA+PSAwLjI4KSB7XG4gICAgICAgICAgICB0aGlzLmZpbmlzaFR1cm4oKTtcbiAgICAgICAgICB9XG4gICAgICAgIH0gZWxzZSB7XG4gICAgICAgICAgdGhpcy5waGFzZSA9ICdtb3ZpbmcnO1xuICAgICAgICAgIHRoaXMuc2V0dGxlVGltZXIgPSAwO1xuICAgICAgICB9XG4gICAgICB9XG4gICAgfVxuXG4gICAgdGhpcy5yZW5kZXJlci51cGRhdGVQYXJ0aWNsZXMoZHQpO1xuICB9XG5cbiAgcHJpdmF0ZSBmaW5pc2hUdXJuKCk6IHZvaWQge1xuICAgIGNvbnN0IHByZXZQbGF5ZXIgPSB0aGlzLnJ1bGVzLmFjdGl2ZVBsYXllcjtcbiAgICBjb25zdCByZXMgPSBldmFsdWF0ZVNob3QoXG4gICAgICB0aGlzLnJ1bGVzLFxuICAgICAgdGhpcy53b3JsZC5waWVjZXMsXG4gICAgICB0aGlzLnBvY2tldGVkVGhpc1Nob3QsXG4gICAgICB0aGlzLndvcmxkLmNmZ1xuICAgICk7XG4gICAgdGhpcy5wb2NrZXRlZFRoaXNTaG90ID0gW107XG5cbiAgICAvLyBCcm9hZGNhc3QgYXV0aG9yaXRhdGl2ZSBzZXR0bGVkIGJvYXJkIHNuYXBzaG90IGlmIHdlIHRvb2sgdGhlIHNob3QgaW4gb25saW5lL2ZyaWVuZHMgbW9kZVxuICAgIGlmIChcbiAgICAgICh0aGlzLm1hdGNoVHlwZSA9PT0gJ29ubGluZScgfHwgdGhpcy5tYXRjaFR5cGUgPT09ICdmcmllbmRzJykgJiZcbiAgICAgICF0aGlzLm5ldC5vcHBvbmVudElzQm90ICYmXG4gICAgICBwcmV2UGxheWVyID09PSB0aGlzLm5ldC5sb2NhbFBsYXllclxuICAgICkge1xuICAgICAgdGhpcy5uZXQuc2VuZFN0YXRlU3luYyh7XG4gICAgICAgIHR1cm5TZXE6IHRoaXMudHVyblNlcSxcbiAgICAgICAgcGllY2VzOiB0aGlzLndvcmxkLnBpZWNlcy5tYXAoKHApID0+ICh7XG4gICAgICAgICAgaWQ6IHAuaWQsXG4gICAgICAgICAga2luZDogcC5raW5kLFxuICAgICAgICAgIHg6IHAueCxcbiAgICAgICAgICB5OiBwLnksXG4gICAgICAgICAgYWN0aXZlOiBwLmFjdGl2ZSxcbiAgICAgICAgfSkpLFxuICAgICAgICBydWxlczogeyAuLi50aGlzLnJ1bGVzIH0sXG4gICAgICB9KTtcbiAgICB9XG5cbiAgICBpZiAodGhpcy5ydWxlcy53aW5uZXIpIHtcbiAgICAgIHRoaXMucGhhc2UgPSAnYWltaW5nJztcbiAgICAgIGNvbnN0IGxvY2FsUGxheWVySWQ6IFBsYXllcklkID1cbiAgICAgICAgdGhpcy5tYXRjaFR5cGUgPT09ICdvbmxpbmUnIHx8IHRoaXMubWF0Y2hUeXBlID09PSAnZnJpZW5kcycgPyB0aGlzLm5ldC5sb2NhbFBsYXllciA6IDE7XG4gICAgICBjb25zdCBsb2NhbFdvbiA9XG4gICAgICAgIHRoaXMubWF0Y2hUeXBlID09PSAnbG9jYWwnXG4gICAgICAgICAgPyB0aGlzLnJ1bGVzLndpbm5lciA9PT0gMVxuICAgICAgICAgIDogdGhpcy5ydWxlcy53aW5uZXIgPT09IGxvY2FsUGxheWVySWQ7XG5cbiAgICAgIGlmIChsb2NhbFdvbikge1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlWaWN0b3J5KCk7XG4gICAgICB9IGVsc2Uge1xuICAgICAgICB0aGlzLmF1ZGlvLnBsYXlEZWZlYXQoKTtcbiAgICAgIH1cblxuICAgICAgY29uc3QgcXVlZW5Db3ZlcmVkQnlMb2NhbCA9XG4gICAgICAgIChsb2NhbFBsYXllcklkID09PSAxICYmIHRoaXMucnVsZXMucXVlZW5TdGF0ZSA9PT0gJ2NvdmVyZWQtcDEnKSB8fFxuICAgICAgICAobG9jYWxQbGF5ZXJJZCA9PT0gMiAmJiB0aGlzLnJ1bGVzLnF1ZWVuU3RhdGUgPT09ICdjb3ZlcmVkLXAyJyk7XG5cbiAgICAgIGNvbnN0IHN0YWtlID0gZ2V0TWF0Y2hTdGFrZSh0aGlzLm1hdGNoVHlwZSk7XG4gICAgICBsZXQgY29pbnNEZWx0YSA9IDA7XG4gICAgICBsZXQgZ2Vtc0Vhcm5lZCA9IDA7XG4gICAgICBsZXQgdHJvcGhpZXNEZWx0YSA9IDA7XG4gICAgICBsZXQgeHBHYWluID0gMDtcblxuICAgICAgaWYgKGxvY2FsV29uKSB7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucDFXaW5zKys7XG4gICAgICAgIGNvaW5zRGVsdGEgPSBzdGFrZSA+IDAgPyBzdGFrZSAqIDIgOiAyMDA7XG4gICAgICAgIGdlbXNFYXJuZWQgPSBxdWVlbkNvdmVyZWRCeUxvY2FsID8gNDAgOiAyNTtcbiAgICAgICAgdHJvcGhpZXNEZWx0YSA9IHRoaXMubWF0Y2hUeXBlID09PSAnb25saW5lJyA/IDM1IDogdGhpcy5tYXRjaFR5cGUgPT09ICdmcmllbmRzJyA/IDIwIDogMTA7XG4gICAgICAgIHhwR2FpbiA9IDMwMDtcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5wcm9maWxlLmNvaW5zICs9IGNvaW5zRGVsdGE7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5nZW1zICs9IGdlbXNFYXJuZWQ7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS50cm9waGllcyArPSB0cm9waGllc0RlbHRhO1xuICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUueHAgKz0geHBHYWluO1xuICAgICAgfSBlbHNlIHtcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5wMldpbnMrKztcbiAgICAgICAgY29uc3QgY29pbnNEZWR1Y3RlZCA9IE1hdGgubWluKHRoaXMuc2V0dGluZ3MucHJvZmlsZS5jb2lucywgc3Rha2UpO1xuICAgICAgICBjb2luc0RlbHRhID0gLWNvaW5zRGVkdWN0ZWQ7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5jb2lucyA9IE1hdGgubWF4KDAsIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5jb2lucyAtIGNvaW5zRGVkdWN0ZWQpO1xuICAgICAgICB0cm9waGllc0RlbHRhID1cbiAgICAgICAgICB0aGlzLm1hdGNoVHlwZSA9PT0gJ29ubGluZScgPyAtTWF0aC5taW4odGhpcy5zZXR0aW5ncy5wcm9maWxlLnRyb3BoaWVzLCAxNSkgOiAwO1xuICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUudHJvcGhpZXMgPSBNYXRoLm1heCgwLCB0aGlzLnNldHRpbmdzLnByb2ZpbGUudHJvcGhpZXMgKyB0cm9waGllc0RlbHRhKTtcbiAgICAgICAgeHBHYWluID0gODA7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS54cCArPSB4cEdhaW47XG4gICAgICB9XG5cbiAgICAgIHdoaWxlICh0aGlzLnNldHRpbmdzLnByb2ZpbGUueHAgPj0gdGhpcy5zZXR0aW5ncy5wcm9maWxlLnhwVG9OZXh0KSB7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS54cCAtPSB0aGlzLnNldHRpbmdzLnByb2ZpbGUueHBUb05leHQ7XG4gICAgICAgIHRoaXMuc2V0dGluZ3MucHJvZmlsZS5sZXZlbCsrO1xuICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUueHBUb05leHQgPSBNYXRoLnJvdW5kKHRoaXMuc2V0dGluZ3MucHJvZmlsZS54cFRvTmV4dCAqIDEuMTgpO1xuICAgICAgfVxuXG4gICAgICBpZiAodGhpcy5ydWxlcy5tb2RlID09PSAnZnJlZXN0eWxlJykge1xuICAgICAgICB0aGlzLnNldHRpbmdzLmJlc3RGcmVlc3R5bGUgPSBNYXRoLm1heChcbiAgICAgICAgICB0aGlzLnNldHRpbmdzLmJlc3RGcmVlc3R5bGUsXG4gICAgICAgICAgdGhpcy5ydWxlcy5wMVNjb3JlLFxuICAgICAgICAgIHRoaXMucnVsZXMucDJTY29yZVxuICAgICAgICApO1xuICAgICAgfVxuXG4gICAgICB0aGlzLnBlcnNpc3RTZXR0aW5ncygpO1xuICAgICAgdGhpcy5uZXQudXBkYXRlUHJlc2VuY2UoJ29ubGluZScsIHRoaXMuc2V0dGluZ3MucHJvZmlsZSk7XG4gICAgICB0aGlzLnVwZGF0ZVByb2ZpbGVVSSgpO1xuICAgICAgdGhpcy5zaG93R2FtZU92ZXIobG9jYWxXb24sIGNvaW5zRGVsdGEsIGdlbXNFYXJuZWQsIHRyb3BoaWVzRGVsdGEsIHhwR2Fpbik7XG4gICAgfSBlbHNlIHtcbiAgICAgIHRoaXMucGhhc2UgPSAnYWltaW5nJztcbiAgICAgIHRoaXMucmVzZXRTdHJpa2VyRm9yQWN0aXZlUGxheWVyKCk7XG4gICAgICBpZiAodGhpcy5ydWxlcy5hY3RpdmVQbGF5ZXIgIT09IHByZXZQbGF5ZXIpIHtcbiAgICAgICAgdGhpcy5hdWRpby5wbGF5VHVyblN3aXRjaCgpO1xuICAgICAgfVxuICAgICAgdGhpcy5zaG93QmFubmVyKHJlcy5iYW5uZXIsIHJlcy5iYW5uZXJUb25lKTtcbiAgICAgIHRoaXMuc2NoZWR1bGVBaUlmTmVlZGVkKCk7XG4gICAgfVxuXG4gICAgdGhpcy51cGRhdGVIVUQoKTtcbiAgfVxuXG4gIHByaXZhdGUgc2hvd0dhbWVPdmVyKFxuICAgIGxvY2FsV29uOiBib29sZWFuLFxuICAgIGNvaW5zRGVsdGEgPSAxMDAwLFxuICAgIGdlbXNFYXJuZWQgPSAyNSxcbiAgICB0cm9waGllc0RlbHRhID0gMzUsXG4gICAgeHBHYWluID0gMzAwXG4gICk6IHZvaWQge1xuICAgIC8vIENsZWFubHkgdGVhciBkb3duIHZvaWNlIGNoYXQgJiByZWxlYXNlIG1pY3JvcGhvbmUgd2hlbiBtYXRjaCBmaW5pc2hlc1xuICAgIHRoaXMudm9pY2Uuc3RvcCgpO1xuXG4gICAgY29uc3QgcCA9IHRoaXMuc2V0dGluZ3MucHJvZmlsZTtcbiAgICB0aGlzLmdhbWVvdmVyU2NyZWVuLmNsYXNzTGlzdC50b2dnbGUoJ2RlZmVhdCcsICFsb2NhbFdvbik7XG4gICAgdGhpcy5zZXRUZXh0KCdnby1yZXN1bHQtaWNvbicsIGxvY2FsV29uID8gJ1x1RDgzRFx1REM1MScgOiAnXHVEODNEXHVEQzk0Jyk7XG4gICAgdGhpcy5zZXRUZXh0KCd3aW5uZXItdGl0bGUnLCBsb2NhbFdvbiA/ICdZT1UgV09OIScgOiAnWU9VIExPU1QhJyk7XG4gICAgdGhpcy5zZXRUZXh0KFxuICAgICAgJ3dpbm5lci1yZWFzb24nLFxuICAgICAgbG9jYWxXb24gPyBgTUFUQ0ggV09OIFx1MjAyMiAke3RoaXMucnVsZXMud2luUmVhc29ufWAgOiBgREVGRUFUIFx1MjAyMiAke3RoaXMucnVsZXMud2luUmVhc29ufWBcbiAgICApO1xuICAgIHRoaXMuc2V0VGV4dCgnZ28tbXZwLXRhZycsIGxvY2FsV29uID8gJ01WUCEnIDogJ0JFVFRFUiBMVUNLIE5FWFQgVElNRScpO1xuXG4gICAgY29uc3QgaXNQMUxvY2FsID1cbiAgICAgIHRoaXMubWF0Y2hUeXBlICE9PSAnZnJpZW5kcycgJiYgdGhpcy5tYXRjaFR5cGUgIT09ICdvbmxpbmUnID8gdHJ1ZSA6IHRoaXMubmV0LmxvY2FsUGxheWVyID09PSAxO1xuICAgIGNvbnN0IHAxUHJvZmlsZSA9IGlzUDFMb2NhbCA/IHAgOiB0aGlzLm9wcG9uZW50SW5mbztcbiAgICBjb25zdCBwMlByb2ZpbGUgPSBpc1AxTG9jYWwgPyB0aGlzLm9wcG9uZW50SW5mbyA6IHA7XG5cbiAgICBjb25zdCBwMUltZyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdnby1wMS1hdmF0YXInKSBhcyBIVE1MSW1hZ2VFbGVtZW50O1xuICAgIGNvbnN0IHAySW1nID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ2dvLXAyLWF2YXRhcicpIGFzIEhUTUxJbWFnZUVsZW1lbnQ7XG4gICAgaWYgKHAxSW1nKSBwMUltZy5zcmMgPSBwMVByb2ZpbGUuYXZhdGFyO1xuICAgIGlmIChwMkltZykgcDJJbWcuc3JjID0gcDJQcm9maWxlLmF2YXRhcjtcblxuICAgIHRoaXMuc2V0VGV4dCgnZ28tcDEtbmFtZScsIHAxUHJvZmlsZS5uYW1lKTtcbiAgICB0aGlzLnNldFRleHQoJ2dvLXAyLW5hbWUnLCBwMlByb2ZpbGUubmFtZSk7XG4gICAgdGhpcy5zZXRUZXh0KCdnby1wMS1sdmwnLCBTdHJpbmcocDFQcm9maWxlLmxldmVsKSk7XG4gICAgdGhpcy5zZXRUZXh0KCdnby1wMi1sdmwnLCBTdHJpbmcocDJQcm9maWxlLmxldmVsKSk7XG4gICAgdGhpcy5zZXRUZXh0KCdmaW5hbC1wMScsIFN0cmluZyh0aGlzLnJ1bGVzLnAxU2NvcmUpKTtcbiAgICB0aGlzLnNldFRleHQoJ2ZpbmFsLXAyJywgU3RyaW5nKHRoaXMucnVsZXMucDJTY29yZSkpO1xuXG4gICAgdGhpcy5zZXRUZXh0KCdyZXdhcmQtY29pbnMtbGFiZWwnLCBsb2NhbFdvbiA/ICdDT0lOUyAmIEdFTVMnIDogJ01BVENIIFNUQUtFIExPU1QnKTtcbiAgICBjb25zdCBjb2luc0VsID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3Jld2FyZC1jb2lucycpO1xuICAgIGlmIChjb2luc0VsKSB7XG4gICAgICBjb2luc0VsLnRleHRDb250ZW50ID1cbiAgICAgICAgY29pbnNEZWx0YSA+IDBcbiAgICAgICAgICA/IGArJHtmb3JtYXROdW0oY29pbnNEZWx0YSl9IFx1MjYwNWBcbiAgICAgICAgICA6IGNvaW5zRGVsdGEgPCAwXG4gICAgICAgICAgICA/IGAtJHtmb3JtYXROdW0oTWF0aC5hYnMoY29pbnNEZWx0YSkpfSBcdTI2MDVgXG4gICAgICAgICAgICA6ICcwIFx1MjYwNSc7XG4gICAgICBjb2luc0VsLmNsYXNzTGlzdC50b2dnbGUoJ2xvc3MnLCBjb2luc0RlbHRhIDwgMCk7XG4gICAgfVxuICAgIHRoaXMuc2V0VGV4dChcbiAgICAgICdyZXdhcmQtZ2VtcycsXG4gICAgICBsb2NhbFdvbiA/IGArJHtnZW1zRWFybmVkfSBcdTI2NjYgR2VtcyBFYXJuZWRgIDogYEJhbGFuY2U6ICR7Zm9ybWF0TnVtKHAuY29pbnMpfSBcdTI2MDVgXG4gICAgKTtcblxuICAgIGNvbnN0IHRyb3BoaWVzRWwgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgncmV3YXJkLXRyb3BoaWVzJyk7XG4gICAgaWYgKHRyb3BoaWVzRWwpIHtcbiAgICAgIHRyb3BoaWVzRWwudGV4dENvbnRlbnQgPVxuICAgICAgICB0cm9waGllc0RlbHRhID4gMCA/IGArJHt0cm9waGllc0RlbHRhfWAgOiB0cm9waGllc0RlbHRhIDwgMCA/IGAke3Ryb3BoaWVzRGVsdGF9YCA6ICcwJztcbiAgICAgIHRyb3BoaWVzRWwuY2xhc3NMaXN0LnRvZ2dsZSgnbG9zcycsIHRyb3BoaWVzRGVsdGEgPCAwKTtcbiAgICB9XG4gICAgdGhpcy5zZXRUZXh0KCdyZXdhcmQtcmFuay1zdWInLCBnZXRMZWFndWVOYW1lKHAudHJvcGhpZXMpKTtcblxuICAgIGNvbnN0IHBjdCA9IE1hdGgubWluKDEwMCwgTWF0aC5yb3VuZCgocC54cCAvIHAueHBUb05leHQpICogMTAwKSk7XG4gICAgdGhpcy5zZXRUZXh0KCdnby14cC1sdmwnLCBTdHJpbmcocC5sZXZlbCkpO1xuICAgIHRoaXMuc2V0VGV4dCgnZ28teHAtcGN0JywgYCR7cGN0fSVgKTtcbiAgICB0aGlzLnNldFRleHQoJ2dvLXhwLXRleHQnLCBgJHtmb3JtYXROdW0ocC54cCl9IC8gJHtmb3JtYXROdW0ocC54cFRvTmV4dCl9IFhQICgrJHt4cEdhaW59IFhQKWApO1xuICAgIGNvbnN0IHhwRmlsbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdnby14cC1maWxsJyk7XG4gICAgaWYgKHhwRmlsbCkgeHBGaWxsLnN0eWxlLndpZHRoID0gYCR7cGN0fSVgO1xuXG4gICAgdGhpcy5zaG93U2NyZWVuKCdnYW1lb3ZlcicpO1xuICB9XG5cbiAgcHJpdmF0ZSBzaG93Q2hhdEJ1YmJsZShzZW5kZXI6IFBsYXllcklkLCB0ZXh0OiBzdHJpbmcpOiB2b2lkIHtcbiAgICBjb25zdCBlbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKHNlbmRlciA9PT0gMSA/ICdjaGF0LWJ1YmJsZS1wMScgOiAnY2hhdC1idWJibGUtcDInKTtcbiAgICBpZiAoIWVsKSByZXR1cm47XG4gICAgZWwudGV4dENvbnRlbnQgPSB0ZXh0O1xuICAgIGVsLmNsYXNzTGlzdC5hZGQoJ3Nob3cnKTtcbiAgICB0aGlzLmF1ZGlvLnBsYXlDaGF0UG9wKCk7XG5cbiAgICBpZiAodGhpcy5jaGF0VGltZW91dHNbc2VuZGVyXSAhPT0gbnVsbCkge1xuICAgICAgd2luZG93LmNsZWFyVGltZW91dCh0aGlzLmNoYXRUaW1lb3V0c1tzZW5kZXJdISk7XG4gICAgfVxuICAgIHRoaXMuY2hhdFRpbWVvdXRzW3NlbmRlcl0gPSB3aW5kb3cuc2V0VGltZW91dCgoKSA9PiB7XG4gICAgICBlbC5jbGFzc0xpc3QucmVtb3ZlKCdzaG93Jyk7XG4gICAgfSwgMjYwMCk7XG4gIH1cblxuICBwcml2YXRlIHNob3dCYW5uZXIobXNnOiBzdHJpbmcsIHRvbmU6ICdpbmZvJyB8ICdnb2xkJyB8ICdmb3VsJyB8ICdxdWVlbicpOiB2b2lkIHtcbiAgICB0aGlzLmV2ZW50QmFubmVyLnRleHRDb250ZW50ID0gbXNnO1xuICAgIHRoaXMuZXZlbnRCYW5uZXIuY2xhc3NOYW1lID0gYHNob3cgdG9uZS0ke3RvbmV9YDtcbiAgICBpZiAodGhpcy5iYW5uZXJUaW1lb3V0ICE9PSBudWxsKSB7XG4gICAgICB3aW5kb3cuY2xlYXJUaW1lb3V0KHRoaXMuYmFubmVyVGltZW91dCk7XG4gICAgfVxuICAgIHRoaXMuYmFubmVyVGltZW91dCA9IHdpbmRvdy5zZXRUaW1lb3V0KCgpID0+IHtcbiAgICAgIHRoaXMuZXZlbnRCYW5uZXIuY2xhc3NMaXN0LnJlbW92ZSgnc2hvdycpO1xuICAgIH0sIDI0MDApO1xuICB9XG5cbiAgcHJpdmF0ZSB1cGRhdGVQcm9maWxlVUkoKTogdm9pZCB7XG4gICAgY29uc3QgcCA9IHRoaXMuc2V0dGluZ3MucHJvZmlsZTtcbiAgICB0aGlzLnNldFRleHQoJ2hvbWUtbmFtZScsIHAubmFtZSk7XG4gICAgdGhpcy5zZXRUZXh0KCdob21lLWx2bCcsIFN0cmluZyhwLmxldmVsKSk7XG4gICAgdGhpcy5zZXRUZXh0KCdob21lLWxlYWd1ZScsIGBcdUQ4M0RcdURDNTEgJHtnZXRMZWFndWVOYW1lKHAudHJvcGhpZXMpfWApO1xuICAgIHRoaXMuc2V0VGV4dCgnaG9tZS1jb2lucycsIGZvcm1hdE51bShwLmNvaW5zKSk7XG4gICAgdGhpcy5zZXRUZXh0KCdob21lLWdlbXMnLCBmb3JtYXROdW0ocC5nZW1zKSk7XG4gICAgdGhpcy5zZXRUZXh0KCdtbS1jb2lucycsIGZvcm1hdE51bShwLmNvaW5zKSk7XG4gICAgdGhpcy5zZXRUZXh0KCdtbS1nZW1zJywgZm9ybWF0TnVtKHAuZ2VtcykpO1xuICAgIHRoaXMuc2V0VGV4dCgnZ2FtZS1jb2lucycsIGZvcm1hdE51bShwLmNvaW5zKSk7XG5cbiAgICBjb25zdCBob21lQXYgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnaG9tZS1hdmF0YXInKSBhcyBIVE1MSW1hZ2VFbGVtZW50O1xuICAgIGlmIChob21lQXYpIGhvbWVBdi5zcmMgPSBwLmF2YXRhcjtcblxuICAgIC8vIFN5bmMgYm90dG9tIEhVRCBtaW5pLWRpc2NzIHRvIGVxdWlwcGVkIENvaW4gU2V0IHBhbGV0dGVcbiAgICBjb25zdCBjRGVmID0gZ2V0Q29pblNldERlZihwLmNvaW5TZXQpO1xuICAgIGNvbnN0IG13ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21pbmktZGlzYy13aGl0ZScpO1xuICAgIGNvbnN0IG1iID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21pbmktZGlzYy1ibGFjaycpO1xuICAgIGNvbnN0IG1xID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ21pbmktZGlzYy1xdWVlbicpO1xuICAgIGlmIChtdykge1xuICAgICAgbXcuc3R5bGUuYmFja2dyb3VuZCA9IGByYWRpYWwtZ3JhZGllbnQoY2lyY2xlIGF0IDM1JSAzMCUsICR7Y0RlZi5saWdodC5jMH0sICR7Y0RlZi5saWdodC5jMX0gNzAlLCAke2NEZWYubGlnaHQuYzJ9KWA7XG4gICAgICBtdy5zdHlsZS5ib3JkZXJDb2xvciA9IGNEZWYubGlnaHQucmltO1xuICAgIH1cbiAgICBpZiAobWIpIHtcbiAgICAgIG1iLnN0eWxlLmJhY2tncm91bmQgPSBgcmFkaWFsLWdyYWRpZW50KGNpcmNsZSBhdCAzNSUgMzAlLCAke2NEZWYuZGFyay5jMH0sICR7Y0RlZi5kYXJrLmMxfSA3MCUsICR7Y0RlZi5kYXJrLmMyfSlgO1xuICAgICAgbWIuc3R5bGUuYm9yZGVyQ29sb3IgPSBjRGVmLmRhcmsucmltO1xuICAgIH1cbiAgICBpZiAobXEpIHtcbiAgICAgIG1xLnN0eWxlLmJhY2tncm91bmQgPSBgcmFkaWFsLWdyYWRpZW50KGNpcmNsZSBhdCAzNSUgMzAlLCAke2NEZWYucXVlZW4uYzB9LCAke2NEZWYucXVlZW4uYzF9IDcwJSwgJHtjRGVmLnF1ZWVuLmMyfSlgO1xuICAgICAgbXEuc3R5bGUuYm9yZGVyQ29sb3IgPSBjRGVmLnF1ZWVuLnJpbTtcbiAgICB9XG5cbiAgICBjb25zdCB0b2RheSA9IG5ldyBEYXRlKCkudG9JU09TdHJpbmcoKS5zbGljZSgwLCAxMCk7XG4gICAgY29uc3QgY2xhaW1lZCA9IHAuZGFpbHlDbGFpbWVkRGF0ZSA9PT0gdG9kYXk7XG4gICAgY29uc3QgY2xhaW1CdG4gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWNsYWltLWRhaWx5JykgYXMgSFRNTEJ1dHRvbkVsZW1lbnQ7XG4gICAgaWYgKGNsYWltQnRuKSB7XG4gICAgICBjbGFpbUJ0bi5kaXNhYmxlZCA9IGNsYWltZWQ7XG4gICAgICBjbGFpbUJ0bi50ZXh0Q29udGVudCA9IGNsYWltZWQgPyAnQ0xBSU1FRCcgOiAnQ0xBSU0nO1xuICAgIH1cbiAgICB0aGlzLnNldFRleHQoJ2RhaWx5LXN1YicsIGNsYWltZWQgPyAnQ29tZSBiYWNrIHRvbW9ycm93IScgOiAnTHVja3kgQm9udXMgQXZhaWxhYmxlIScpO1xuICB9XG5cbiAgcHJpdmF0ZSB1cGRhdGVUb2dnbGVMYWJlbHMoKTogdm9pZCB7XG4gICAgY29uc3QgZyA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZ2FtZS1ndWlkZScpO1xuICAgIGNvbnN0IG0gPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnYnRuLWdhbWUtbXV0ZScpO1xuICAgIGNvbnN0IGJnbSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdidG4tZ2FtZS1tdXNpYycpO1xuICAgIGlmIChnKSB7XG4gICAgICBnLmNsYXNzTGlzdC50b2dnbGUoJ29uJywgdGhpcy5zZXR0aW5ncy5haW1HdWlkZSk7XG4gICAgICBnLnRleHRDb250ZW50ID0gdGhpcy5zZXR0aW5ncy5haW1HdWlkZSA/ICdBaW06IE9OJyA6ICdBaW06IE9GRic7XG4gICAgfVxuICAgIGNvbnN0IHNmeE11dGVkID0gdGhpcy5hdWRpby5pc1NmeE11dGVkKCk7XG4gICAgaWYgKG0pIHtcbiAgICAgIG0uY2xhc3NMaXN0LnRvZ2dsZSgnb24nLCAhc2Z4TXV0ZWQpO1xuICAgICAgbS50ZXh0Q29udGVudCA9IHNmeE11dGVkID8gJ1NGWDogT0ZGJyA6ICdTRlg6IE9OJztcbiAgICB9XG4gICAgY29uc3QgbXVzaWNPbiA9IHRoaXMuYXVkaW8uaXNNdXNpY0VuYWJsZWQoKSAmJiB0aGlzLmF1ZGlvLmdldE11c2ljVm9sdW1lKCkgPiAwO1xuICAgIGlmIChiZ20pIHtcbiAgICAgIGJnbS5jbGFzc0xpc3QudG9nZ2xlKCdvbicsIG11c2ljT24pO1xuICAgICAgYmdtLnRleHRDb250ZW50ID0gbXVzaWNPbiA/ICdcdTI2NkEgT04nIDogJ1x1MjY2QSBPRkYnO1xuICAgIH1cbiAgfVxuXG4gIHByaXZhdGUgdXBkYXRlVGltZXJVSSgpOiB2b2lkIHtcbiAgICBjb25zdCByaW5nID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3RpbWVyLXJpbmcnKTtcbiAgICBjb25zdCB0ZXh0ID0gZG9jdW1lbnQuZ2V0RWxlbWVudEJ5SWQoJ3RpbWVyLXRleHQnKTtcbiAgICBpZiAoIXJpbmcgfHwgIXRleHQpIHJldHVybjtcbiAgICBjb25zdCBpc1RpbWVkID0gdGhpcy5tYXRjaFR5cGUgPT09ICdvbmxpbmUnIHx8IHRoaXMubWF0Y2hUeXBlID09PSAnZnJpZW5kcycgfHwgdGhpcy5tYXRjaFR5cGUgPT09ICdhaSc7XG4gICAgaWYgKCFpc1RpbWVkKSB7XG4gICAgICByaW5nLnN0eWxlLnNldFByb3BlcnR5KCctLXRpbWVyLWRlZycsICczNjBkZWcnKTtcbiAgICAgIHRleHQudGV4dENvbnRlbnQgPSAnVlMnO1xuICAgICAgcmV0dXJuO1xuICAgIH1cbiAgICBjb25zdCBzZWNzID0gTWF0aC5jZWlsKHRoaXMudHVyblRpbWVyKTtcbiAgICBjb25zdCBkZWcgPSBNYXRoLnJvdW5kKCh0aGlzLnR1cm5UaW1lciAvIHRoaXMudHVybkR1cmF0aW9uKSAqIDM2MCk7XG4gICAgcmluZy5zdHlsZS5zZXRQcm9wZXJ0eSgnLS10aW1lci1kZWcnLCBgJHtkZWd9ZGVnYCk7XG4gICAgdGV4dC50ZXh0Q29udGVudCA9IGAke1N0cmluZyhzZWNzKS5wYWRTdGFydCgyLCAnMCcpfXNgO1xuICB9XG5cbiAgcHJpdmF0ZSB1cGRhdGVIVUQoKTogdm9pZCB7XG4gICAgY29uc3QgY2FyZDEgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnY2FyZC1wMScpITtcbiAgICBjb25zdCBjYXJkMiA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdjYXJkLXAyJykhO1xuICAgIGNvbnN0IHAxQXYgPSBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgnaHVkLXAxLWF2YXRhcicpIGFzIEhUTUxJbWFnZUVsZW1lbnQ7XG4gICAgY29uc3QgcDJBdiA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdodWQtcDItYXZhdGFyJykgYXMgSFRNTEltYWdlRWxlbWVudDtcbiAgICBjb25zdCBxMSA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdxdWVlbi1wMScpITtcbiAgICBjb25zdCBxMiA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdxdWVlbi1wMicpITtcbiAgICBjb25zdCByb29tUGlsbCA9IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCdnYW1lLXJvb20tcGlsbCcpITtcblxuICAgIGNvbnN0IGlzUHJhY3RpY2UgPSB0aGlzLnJ1bGVzLm1vZGUgPT09ICdwcmFjdGljZSc7XG4gICAgY29uc3QgaXNQMUxvY2FsID0gdGhpcy5tYXRjaFR5cGUgIT09ICdmcmllbmRzJyAmJiB0aGlzLm1hdGNoVHlwZSAhPT0gJ29ubGluZScgPyB0cnVlIDogdGhpcy5uZXQubG9jYWxQbGF5ZXIgPT09IDE7XG5cbiAgICBjYXJkMS5jbGFzc0xpc3QudG9nZ2xlKCdhY3RpdmUnLCB0aGlzLnJ1bGVzLmFjdGl2ZVBsYXllciA9PT0gMSk7XG4gICAgY2FyZDEuY2xhc3NMaXN0LnRvZ2dsZSgnZGltbWVkJywgdGhpcy5ydWxlcy5hY3RpdmVQbGF5ZXIgIT09IDEpO1xuICAgIGNhcmQyLmNsYXNzTGlzdC50b2dnbGUoJ2FjdGl2ZScsICFpc1ByYWN0aWNlICYmIHRoaXMucnVsZXMuYWN0aXZlUGxheWVyID09PSAyKTtcbiAgICBjYXJkMi5jbGFzc0xpc3QudG9nZ2xlKCdkaW1tZWQnLCBpc1ByYWN0aWNlIHx8IHRoaXMucnVsZXMuYWN0aXZlUGxheWVyICE9PSAyKTtcblxuICAgIGNvbnN0IHAxUHJvZmlsZSA9IGlzUDFMb2NhbCA/IHRoaXMuc2V0dGluZ3MucHJvZmlsZSA6IHRoaXMub3Bwb25lbnRJbmZvO1xuICAgIGNvbnN0IHAyUHJvZmlsZSA9IGlzUDFMb2NhbCA/IHRoaXMub3Bwb25lbnRJbmZvIDogdGhpcy5zZXR0aW5ncy5wcm9maWxlO1xuXG4gICAgaWYgKHAxQXYpIHAxQXYuc3JjID0gcDFQcm9maWxlLmF2YXRhcjtcbiAgICBpZiAocDJBdikgcDJBdi5zcmMgPSBwMlByb2ZpbGUuYXZhdGFyO1xuICAgIHRoaXMuc2V0VGV4dCgnbmFtZS1wMScsIGlzUHJhY3RpY2UgPyAnUFJBQ1RJQ0UnIDogcDFQcm9maWxlLm5hbWUpO1xuICAgIHRoaXMuc2V0VGV4dCgnbmFtZS1wMicsIGlzUHJhY3RpY2UgPyAnQk9BUkQnIDogcDJQcm9maWxlLm5hbWUpO1xuICAgIHRoaXMuc2V0VGV4dCgnaHVkLXAxLWx2bCcsIFN0cmluZyhwMVByb2ZpbGUubGV2ZWwpKTtcbiAgICB0aGlzLnNldFRleHQoJ2h1ZC1wMi1sdmwnLCBTdHJpbmcocDJQcm9maWxlLmxldmVsKSk7XG5cbiAgICB0aGlzLnNldFRleHQoJ3Njb3JlLXAxJywgU3RyaW5nKHRoaXMucnVsZXMucDFTY29yZSkpO1xuICAgIHRoaXMuc2V0VGV4dCgnc2NvcmUtcDInLCBTdHJpbmcodGhpcy5ydWxlcy5wMlNjb3JlKSk7XG5cbiAgICBxMS5jbGFzc0xpc3QudG9nZ2xlKFxuICAgICAgJ3Zpc2libGUnLFxuICAgICAgdGhpcy5ydWxlcy5xdWVlblN0YXRlID09PSAnY292ZXJlZC1wMScgfHwgdGhpcy5ydWxlcy5xdWVlblN0YXRlID09PSAncGVuZGluZy1wMSdcbiAgICApO1xuICAgIHExLnRleHRDb250ZW50ID0gdGhpcy5ydWxlcy5xdWVlblN0YXRlID09PSAncGVuZGluZy1wMScgPyAnQ09WRVIhJyA6ICdRVUVFTic7XG5cbiAgICBxMi5jbGFzc0xpc3QudG9nZ2xlKFxuICAgICAgJ3Zpc2libGUnLFxuICAgICAgdGhpcy5ydWxlcy5xdWVlblN0YXRlID09PSAnY292ZXJlZC1wMicgfHwgdGhpcy5ydWxlcy5xdWVlblN0YXRlID09PSAncGVuZGluZy1wMidcbiAgICApO1xuICAgIHEyLnRleHRDb250ZW50ID0gdGhpcy5ydWxlcy5xdWVlblN0YXRlID09PSAncGVuZGluZy1wMicgPyAnQ09WRVIhJyA6ICdRVUVFTic7XG5cbiAgICAvLyBNb2RlIHJpYmJvbiAmIHJvb20gYmFkZ2VcbiAgICBjb25zdCBtb2RlTGFiZWwgPVxuICAgICAgdGhpcy5ydWxlcy5tb2RlID09PSAncHJhY3RpY2UnXG4gICAgICAgID8gJ1NPTE8gUFJBQ1RJQ0UnXG4gICAgICAgIDogdGhpcy5tYXRjaFR5cGUgPT09ICdvbmxpbmUnXG4gICAgICAgICAgPyAnT05MSU5FIDF2MSdcbiAgICAgICAgICA6IHRoaXMubWF0Y2hUeXBlID09PSAnZnJpZW5kcydcbiAgICAgICAgICAgID8gJ1BSSVZBVEUgUk9PTSdcbiAgICAgICAgICAgIDogdGhpcy5tYXRjaFR5cGUgPT09ICdhaSdcbiAgICAgICAgICAgICAgPyAnVlMgQ09NUFVURVInXG4gICAgICAgICAgICAgIDogYCR7dGhpcy5ydWxlcy5tb2RlLnRvVXBwZXJDYXNlKCl9IDJQYDtcbiAgICB0aGlzLnNldFRleHQoJ21vZGUtcmliYm9uJywgbW9kZUxhYmVsKTtcblxuICAgIGlmICh0aGlzLm1hdGNoVHlwZSA9PT0gJ2ZyaWVuZHMnICYmIHRoaXMubmV0LnJvb21Db2RlKSB7XG4gICAgICByb29tUGlsbC5zdHlsZS5kaXNwbGF5ID0gJ2lubGluZS1mbGV4JztcbiAgICAgIHJvb21QaWxsLnRleHRDb250ZW50ID0gYFJPT006ICR7dGhpcy5uZXQucm9vbUNvZGV9YDtcbiAgICB9IGVsc2Uge1xuICAgICAgcm9vbVBpbGwuc3R5bGUuZGlzcGxheSA9ICdub25lJztcbiAgICB9XG5cbiAgICAvLyBCb3R0b20gcG9ja2V0ZWQgY29pbiBjb3VudGVyc1xuICAgIGNvbnN0IHdoaXRlUG9ja2V0ZWQgPSA5IC0gdGhpcy5ydWxlcy5wMUNvaW5zTGVmdDtcbiAgICBjb25zdCBibGFja1BvY2tldGVkID0gOSAtIHRoaXMucnVsZXMucDJDb2luc0xlZnQ7XG4gICAgY29uc3QgcXVlZW5Qb2NrZXRlZCA9IHRoaXMucnVsZXMucXVlZW5TdGF0ZSA9PT0gJ29uLWJvYXJkJyA/IDAgOiAxO1xuICAgIHRoaXMuc2V0VGV4dCgnY291bnQtd2hpdGUnLCBgJHt3aGl0ZVBvY2tldGVkfS85YCk7XG4gICAgdGhpcy5zZXRUZXh0KCdjb3VudC1ibGFjaycsIGAke2JsYWNrUG9ja2V0ZWR9LzlgKTtcbiAgICB0aGlzLnNldFRleHQoJ2NvdW50LXF1ZWVuJywgYCR7cXVlZW5Qb2NrZXRlZH0vMWApO1xuXG4gICAgaWYgKHRoaXMucGhhc2UgIT09ICdhaW1pbmcnKSB7XG4gICAgICB0aGlzLnNldFRleHQoJ3R1cm4tcHJvbXB0JywgJ1BpZWNlcyBpbiBtb3Rpb25cdTIwMjYnKTtcbiAgICB9IGVsc2UgaWYgKCF0aGlzLmNhbkxvY2FsUGxheWVyQWN0KCkpIHtcbiAgICAgIGNvbnN0IG9wcE5hbWUgPSB0aGlzLnJ1bGVzLmFjdGl2ZVBsYXllciA9PT0gMSA/IHAxUHJvZmlsZS5uYW1lIDogcDJQcm9maWxlLm5hbWU7XG4gICAgICB0aGlzLnNldFRleHQoJ3R1cm4tcHJvbXB0JywgYCR7b3BwTmFtZX0gaXMgYWltaW5nXHUyMDI2YCk7XG4gICAgfSBlbHNlIHtcbiAgICAgIHRoaXMuc2V0VGV4dCgndHVybi1wcm9tcHQnLCAnRHJhZyBzdHJpa2VyIHRvIHBvc2l0aW9uIFx1MjAyMiBQdWxsIGJhY2sgdG8gZmxpY2snKTtcbiAgICB9XG5cbiAgICB0aGlzLnVwZGF0ZVRpbWVyVUkoKTtcbiAgfVxuXG4gIHByaXZhdGUgbG9vcChub3c6IG51bWJlcik6IHZvaWQge1xuICAgIGNvbnN0IGR0ID0gTWF0aC5taW4oMC4wNSwgTWF0aC5tYXgoMCwgKG5vdyAtIHRoaXMubGFzdFJhZlRpbWUpIC8gMTAwMCkpO1xuICAgIHRoaXMubGFzdFJhZlRpbWUgPSBub3c7XG5cbiAgICBpZiAoIXRoaXMucGF1c2VkKSB7XG4gICAgICB0aGlzLnN0ZXBTaW11bGF0aW9uKGR0KTtcbiAgICB9XG5cbiAgICBpZiAodGhpcy51aVNjcmVlbiA9PT0gJ3RpdGxlJykge1xuICAgICAgLy8gS2VlcCB0aGUgaG9tZSBzY3JlZW4gbWluaSBjYXJyb20gYm9hcmQgcHJldmlldyBjcmlzcCAmIGFsaXZlIHdpdGggZXF1aXBwZWQgc2tpbnNcbiAgICAgIHRoaXMucHJldmlld1JlbmRlcmVyLnVwZGF0ZVBhcnRpY2xlcyhkdCk7XG4gICAgICB0aGlzLnByZXZpZXdSZW5kZXJlci5yZW5kZXIoXG4gICAgICAgIHRoaXMucHJldmlld1dvcmxkLFxuICAgICAgICAxLFxuICAgICAgICAnYWltaW5nJyxcbiAgICAgICAgdHJ1ZSxcbiAgICAgICAgeyBkcmFnZ2luZzogZmFsc2UsIHB1bGxYOiAwLjUsIHB1bGxZOiAwLjgyOCwgYW5nbGU6IC1NYXRoLlBJIC8gMiwgcG93ZXI6IDAsIHZhbGlkOiBmYWxzZSB9LFxuICAgICAgICBmYWxzZSxcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5wcm9maWxlLnN0cmlrZXJTa2luLFxuICAgICAgICBmYWxzZSxcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5wcm9maWxlLmNvaW5TZXRcbiAgICAgICk7XG4gICAgfSBlbHNlIGlmICh0aGlzLnVpU2NyZWVuID09PSAncGxheWluZycpIHtcbiAgICAgIGNvbnN0IHN0cmlrZXIgPSB0aGlzLndvcmxkLmdldFN0cmlrZXIoKTtcbiAgICAgIGNvbnN0IHZhbGlkID1cbiAgICAgICAgc3RyaWtlciAmJiBzdHJpa2VyLmFjdGl2ZVxuICAgICAgICAgID8gaXNTdHJpa2VyUGxhY2VtZW50VmFsaWQodGhpcy53b3JsZC5waWVjZXMsIHN0cmlrZXIueCwgc3RyaWtlci55LCB0aGlzLndvcmxkLmNmZylcbiAgICAgICAgICA6IHRydWU7XG5cbiAgICAgIHRoaXMucmVuZGVyZXIucmVuZGVyKFxuICAgICAgICB0aGlzLndvcmxkLFxuICAgICAgICB0aGlzLnJ1bGVzLmFjdGl2ZVBsYXllcixcbiAgICAgICAgdGhpcy5waGFzZSxcbiAgICAgICAgdmFsaWQsXG4gICAgICAgIHRoaXMuYWltLFxuICAgICAgICB0aGlzLnNldHRpbmdzLmFpbUd1aWRlLFxuICAgICAgICB0aGlzLnNldHRpbmdzLnByb2ZpbGUuc3RyaWtlclNraW4sXG4gICAgICAgIHRoaXMuY2FuTG9jYWxQbGF5ZXJBY3QoKSxcbiAgICAgICAgdGhpcy5zZXR0aW5ncy5wcm9maWxlLmNvaW5TZXRcbiAgICAgICk7XG4gICAgfVxuXG4gICAgcmVxdWVzdEFuaW1hdGlvbkZyYW1lKCh0KSA9PiB0aGlzLmxvb3AodCkpO1xuICB9XG5cbiAgcHJpdmF0ZSByZWdpc3RlcldpbmRvd0hhbmRsZSgpOiB2b2lkIHtcbiAgICBjb25zdCBzZWxmID0gdGhpcztcbiAgICB3aW5kb3cuZ2FtZSA9IHtcbiAgICAgIGdldCBzdGF0ZSgpIHtcbiAgICAgICAgY29uc3QgcyA9IHNlbGYud29ybGQuZ2V0U3RyaWtlcigpO1xuICAgICAgICBjb25zdCBjYW5vbmljYWxTY3JlZW46IEdhbWVTY3JlZW4gPVxuICAgICAgICAgIHNlbGYudWlTY3JlZW4gPT09ICdwbGF5aW5nJ1xuICAgICAgICAgICAgPyAncGxheWluZydcbiAgICAgICAgICAgIDogc2VsZi51aVNjcmVlbiA9PT0gJ2dhbWVvdmVyJ1xuICAgICAgICAgICAgICA/ICdnYW1lb3ZlcidcbiAgICAgICAgICAgICAgOiAndGl0bGUnO1xuICAgICAgICByZXR1cm4ge1xuICAgICAgICAgIHNjcmVlbjogY2Fub25pY2FsU2NyZWVuLFxuICAgICAgICAgIHVpU2NyZWVuOiBzZWxmLnVpU2NyZWVuLFxuICAgICAgICAgIG1vZGU6IHNlbGYucnVsZXMubW9kZSxcbiAgICAgICAgICBtYXRjaFR5cGU6IHNlbGYubWF0Y2hUeXBlLFxuICAgICAgICAgIHNjb3JlOiBzZWxmLnJ1bGVzLnAxU2NvcmUgKyBzZWxmLnJ1bGVzLnAyU2NvcmUsXG4gICAgICAgICAgcDFTY29yZTogc2VsZi5ydWxlcy5wMVNjb3JlLFxuICAgICAgICAgIHAyU2NvcmU6IHNlbGYucnVsZXMucDJTY29yZSxcbiAgICAgICAgICBhY3RpdmVQbGF5ZXI6IHNlbGYucnVsZXMuYWN0aXZlUGxheWVyLFxuICAgICAgICAgIHBoYXNlOiBzZWxmLnBoYXNlLFxuICAgICAgICAgIHF1ZWVuU3RhdGU6IHNlbGYucnVsZXMucXVlZW5TdGF0ZSxcbiAgICAgICAgICB3aW5uZXI6IHNlbGYucnVsZXMud2lubmVyLFxuICAgICAgICAgIGFjdGl2ZVBpZWNlQ291bnQ6IHNlbGYud29ybGQucGllY2VzLmZpbHRlcigocCkgPT4gcC5hY3RpdmUpLmxlbmd0aCxcbiAgICAgICAgICBwbGF5ZXI6IHsgeDogcz8ueCA/PyAwLjUsIHk6IHM/LnkgPz8gMC44MjggfSxcbiAgICAgICAgICBsaXZlczogMSxcbiAgICAgICAgICByb29tQ29kZTogc2VsZi5uZXQucm9vbUNvZGUsXG4gICAgICAgIH07XG4gICAgICB9LFxuICAgICAgc2ltKHNlY29uZHM6IG51bWJlcikge1xuICAgICAgICBjb25zdCBzdGVwcyA9IE1hdGgubWF4KDEsIE1hdGgucm91bmQoc2Vjb25kcyAqIDYwKSk7XG4gICAgICAgIGNvbnN0IGR0ID0gc2Vjb25kcyAvIHN0ZXBzO1xuICAgICAgICBmb3IgKGxldCBpID0gMDsgaSA8IHN0ZXBzOyBpKyspIHtcbiAgICAgICAgICBzZWxmLnN0ZXBTaW11bGF0aW9uKGR0KTtcbiAgICAgICAgfVxuICAgICAgICBjb25zdCBzdHJpa2VyID0gc2VsZi53b3JsZC5nZXRTdHJpa2VyKCk7XG4gICAgICAgIGNvbnN0IHZhbGlkID1cbiAgICAgICAgICBzdHJpa2VyICYmIHN0cmlrZXIuYWN0aXZlXG4gICAgICAgICAgICA/IGlzU3RyaWtlclBsYWNlbWVudFZhbGlkKHNlbGYud29ybGQucGllY2VzLCBzdHJpa2VyLngsIHN0cmlrZXIueSwgc2VsZi53b3JsZC5jZmcpXG4gICAgICAgICAgICA6IHRydWU7XG4gICAgICAgIHNlbGYucmVuZGVyZXIucmVuZGVyKFxuICAgICAgICAgIHNlbGYud29ybGQsXG4gICAgICAgICAgc2VsZi5ydWxlcy5hY3RpdmVQbGF5ZXIsXG4gICAgICAgICAgc2VsZi5waGFzZSxcbiAgICAgICAgICB2YWxpZCxcbiAgICAgICAgICBzZWxmLmFpbSxcbiAgICAgICAgICBzZWxmLnNldHRpbmdzLmFpbUd1aWRlLFxuICAgICAgICAgIHNlbGYuc2V0dGluZ3MucHJvZmlsZS5zdHJpa2VyU2tpbixcbiAgICAgICAgICBzZWxmLmNhbkxvY2FsUGxheWVyQWN0KCksXG4gICAgICAgICAgc2VsZi5zZXR0aW5ncy5wcm9maWxlLmNvaW5TZXRcbiAgICAgICAgKTtcbiAgICAgIH0sXG4gICAgICBwYXVzZSgpIHtcbiAgICAgICAgc2VsZi5wYXVzZWQgPSB0cnVlO1xuICAgICAgfSxcbiAgICAgIHJlc3VtZSgpIHtcbiAgICAgICAgc2VsZi5wYXVzZWQgPSBmYWxzZTtcbiAgICAgIH0sXG4gICAgICBzdGFydE1vZGUobW9kZTogR2FtZU1vZGUpIHtcbiAgICAgICAgc2VsZi5zdGFydE1hdGNoKG1vZGUsIG1vZGUgPT09ICdwcmFjdGljZScgPyAncHJhY3RpY2UnIDogJ2xvY2FsJyk7XG4gICAgICB9LFxuICAgICAgc2hvb3QoYW5nbGVSYWQ6IG51bWJlciwgcG93ZXIwMTogbnVtYmVyKSB7XG4gICAgICAgIHJldHVybiBzZWxmLmZpcmVTdHJpa2VyKGFuZ2xlUmFkLCBwb3dlcjAxLCBmYWxzZSk7XG4gICAgICB9LFxuICAgICAgc2V0U3RyaWtlclgoeDogbnVtYmVyKSB7XG4gICAgICAgIHNlbGYuc2V0U3RyaWtlclBvc2l0aW9uKHgsIGZhbHNlKTtcbiAgICAgIH0sXG4gICAgICBsb2FkVGVzdFNjZW5hcmlvKG5hbWUpIHtcbiAgICAgICAgc2VsZi5sb2FkVGVzdFNjZW5hcmlvKG5hbWUpO1xuICAgICAgfSxcbiAgICAgIHBoeXNpY3NDb25maWc6IHNlbGYud29ybGQuY2ZnLFxuICAgIH07XG4gIH1cbn1cblxuYXN5bmMgZnVuY3Rpb24gYm9vdCgpOiBQcm9taXNlPHZvaWQ+IHtcbiAgaWYgKGRvY3VtZW50LmZvbnRzICYmIGRvY3VtZW50LmZvbnRzLnJlYWR5KSB7XG4gICAgdHJ5IHtcbiAgICAgIGF3YWl0IGRvY3VtZW50LmZvbnRzLnJlYWR5O1xuICAgIH0gY2F0Y2gge1xuICAgICAgLy8gY29udGludWVcbiAgICB9XG4gIH1cbiAgbmV3IENhcnJvbUR1b0dhbWUoKTtcbn1cblxuYm9vdCgpO1xuIl0sCiAgIm1hcHBpbmdzIjogIjs7QUE0REEsTUFBTSwwQkFBMEI7QUFHaEMsTUFBTSxtQkFBbUIsb0JBQUksUUFBMkI7QUFFeEQsV0FBUyxnQkFBOEM7QUFDckQsV0FBUSxXQUErQztBQUFBLEVBQ3pEO0FBRUEsV0FBUyxnQkFDUCxTQUNBLElBQ1k7QUFDWixRQUFJLGlCQUFpQixJQUFJLE9BQU8sR0FBRztBQUNqQyxhQUFPLFFBQVEsT0FBTyxJQUFJLE1BQU0sd0JBQXdCLENBQUM7QUFBQSxJQUMzRDtBQUNBLFdBQU8sSUFBSSxRQUFXLENBQUMsU0FBUyxXQUFXO0FBQ3pDLFVBQUksVUFBVTtBQUNkLFlBQU0sUUFBUSxXQUFXLE1BQU07QUFDN0IsWUFBSSxRQUFTO0FBQ2Isa0JBQVU7QUFDVix5QkFBaUIsSUFBSSxPQUFPO0FBQzVCLGdCQUFRO0FBQUEsVUFDTjtBQUFBLFFBQ0Y7QUFDQSxlQUFPLElBQUksTUFBTSx3QkFBd0IsQ0FBQztBQUFBLE1BQzVDLEdBQUcsdUJBQXVCO0FBRTFCLGNBQVEsUUFBUSxFQUNiLEtBQUssRUFBRSxFQUNQO0FBQUEsUUFDQyxDQUFDLFVBQVU7QUFDVCx1QkFBYSxLQUFLO0FBQ2xCLGNBQUksQ0FBQyxTQUFTO0FBQ1osc0JBQVU7QUFDVixvQkFBUSxLQUFLO0FBQUEsVUFDZjtBQUFBLFFBQ0Y7QUFBQSxRQUNBLENBQUMsUUFBUTtBQUNQLHVCQUFhLEtBQUs7QUFDbEIsY0FBSSxDQUFDLFNBQVM7QUFDWixzQkFBVTtBQUNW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QUNYLE9BQU87QUFBQSxNQUNQLFNBQVM7QUFBQSxRQUNQLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLEtBQUs7QUFBQSxRQUNMLFFBQVE7QUFBQSxRQUNSLEtBQUs7QUFBQSxRQUNMLE1BQU07QUFBQSxRQUNOLE9BQU8sQ0FBQyxXQUFXLFdBQVcsU0FBUztBQUFBLE1BQ3pDO0FBQUEsSUFDRjtBQUFBLElBQ0E7QUFBQSxNQUNFLElBQUk7QUFBQSxNQUNKLE1BQU07QUFBQSxNQUNOLE9BQU87QUFBQSxNQUNQLFFBQVE7QUFBQSxNQUNSLFVBQVU7QUFBQSxNQUNWLE9BQU87QUFBQSxNQUNQLE9BQU8sRUFBRSxPQUFPLEdBQUcsS0FBSyxHQUFHLE1BQU0sRUFBRTtBQUFBLE1BQ25DLFdBQVc7QUFBQSxNQUNYLFNBQVM7QUFBQSxNQUNULFVBQVU7QUFBQSxNQUNWLFdBQVc7QUFBQSxNQUNYLE9BQU87QUFBQSxNQUNQLFNBQVM7QUFBQSxRQUNQLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLEtBQUs7QUFBQSxRQUNMLFFBQVE7QUFBQSxRQUNSLEtBQUs7QUFBQSxRQUNMLE1BQU07QUFBQSxRQUNOLE9BQU8sQ0FBQyxXQUFXLFdBQVcsU0FBUztBQUFBLE1BQ3pDO0FBQUEsSUFDRjtBQUFBLElBQ0E7QUFBQSxNQUNFLElBQUk7QUFBQSxNQUNKLE1BQU07QUFBQSxNQUNOLE9BQU87QUFBQSxNQUNQLFFBQVE7QUFBQSxNQUNSLFVBQVU7QUFBQSxNQUNWLE9BQU87QUFBQSxNQUNQLE9BQU8sRUFBRSxPQUFPLEdBQUcsS0FBSyxHQUFHLE1BQU0sRUFBRTtBQUFBLE1BQ25DLFdBQVc7QUFBQSxNQUNYLFNBQVM7QUFBQSxNQUNULFVBQVU7QUFBQSxNQUNWLFdBQVc7QUFBQSxNQUNYLE9BQU87QUFBQSxNQUNQLFNBQVM7QUFBQSxRQUNQLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLEtBQUs7QUFBQSxRQUNMLFFBQVE7QUFBQSxRQUNSLEtBQUs7QUFBQSxRQUNMLE1BQU07QUFBQSxRQUNOLE9BQU8sQ0FBQyxXQUFXLFdBQVcsU0FBUztBQUFBLE1BQ3pDO0FBQUEsSUFDRjtBQUFBLElBQ0E7QUFBQSxNQUNFLElBQUk7QUFBQSxNQUNKLE1BQU07QUFBQSxNQUNOLE9BQU87QUFBQSxNQUNQLFFBQVE7QUFBQSxNQUNSLFVBQVU7QUFBQSxNQUNWLE9BQU87QUFBQSxNQUNQLE9BQU8sRUFBRSxPQUFPLEdBQUcsS0FBSyxHQUFHLE1BQU0sRUFBRTtBQUFBLE1BQ25DLFdBQVc7QUFBQSxNQUNYLFNBQVM7QUFBQSxNQUNULFVBQVU7QUFBQSxNQUNWLFdBQVc7QUFBQSxNQUNYLE9BQU87QUFBQSxNQUNQLFNBQVM7QUFBQSxRQUNQLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLEtBQUs7QUFBQSxRQUNMLFFBQVE7QUFBQSxRQUNSLEtBQUs7QUFBQSxRQUNMLE1BQU07QUFBQSxRQUNOLE9BQU8sQ0FBQyxXQUFXLFdBQVcsU0FBUztBQUFBLE1BQ3pDO0FBQUEsSUFDRjtBQUFBLElBQ0E7QUFBQSxNQUNFLElBQUk7QUFBQSxNQUNKLE1BQU07QUFBQSxNQUNOLE9BQU87QUFBQSxNQUNQLFFBQVE7QUFBQSxNQUNSLFVBQVU7QUFBQSxNQUNWLE9BQU87QUFBQSxNQUNQLE9BQU8sRUFBRSxPQUFPLEdBQUcsS0FBSyxHQUFHLE1BQU0sRUFBRTtBQUFBLE1BQ25DLFdBQVc7QUFBQSxNQUNYLFNBQVM7QUFBQSxNQUNULFVBQVU7QUFBQSxNQUNWLFdBQVc7QUFBQSxNQUNYLE9BQU87QUFBQSxNQUNQLFNBQVM7QUFBQSxRQUNQLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLEtBQUs7QUFBQSxRQUNMLFFBQVE7QUFBQSxRQUNSLEtBQUs7QUFBQSxRQUNMLE1BQU07QUFBQSxRQUNOLE9BQU8sQ0FBQyxXQUFXLFdBQVcsU0FBUztBQUFBLE1BQ3pDO0FBQUEsSUFDRjtBQUFBLElBQ0E7QUFBQSxNQUNFLElBQUk7QUFBQSxNQUNKLE1BQU07QUFBQSxNQUNOLE9BQU87QUFBQSxNQUNQLFFBQVE7QUFBQSxNQUNSLFVBQVU7QUFBQSxNQUNWLE9BQU87QUFBQSxNQUNQLE9BQU8sRUFBRSxPQUFPLEdBQUcsS0FBSyxHQUFHLE1BQU0sRUFBRTtBQUFBLE1BQ25DLFdBQVc7QUFBQSxNQUNYLFNBQVM7QUFBQSxNQUNULFVBQVU7QUFBQSxNQUNWLFdBQVc7QUFBQSxNQUNYLE9BQU87QUFBQSxNQUNQLFNBQVM7QUFBQSxRQUNQLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLEtBQUs7QUFBQSxRQUNMLFFBQVE7QUFBQSxRQUNSLEtBQUs7QUFBQSxRQUNMLE1BQU07QUFBQSxRQUNOLE9BQU8sQ0FBQyxXQUFXLFdBQVcsU0FBUztBQUFBLE1BQ3pDO0FBQUEsSUFDRjtBQUFBLEVBQ0Y7QUFFTyxNQUFNLG1CQUF3QztBQUFBLElBQ25EO0FBQUEsTUFDRSxJQUFJO0FBQUEsTUFDSixNQUFNO0FBQUEsTUFDTixPQUFPO0FBQUEsTUFDUCxRQUFRO0FBQUEsTUFDUixVQUFVO0FBQUEsTUFDVixPQUFPO0FBQUEsTUFDUCxPQUFPO0FBQUEsTUFDUCxPQUFPO0FBQUEsUUFDTCxJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixLQUFLO0FBQUEsUUFDTCxRQUFRO0FBQUEsUUFDUixRQUFRO0FBQUEsUUFDUixVQUFVO0FBQUEsTUFDWjtBQUFBLE1BQ0EsTUFBTTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osS0FBSztBQUFBLFFBQ0wsVUFBVTtBQUFBLFFBQ1YsV0FBVztBQUFBLFFBQ1gsVUFBVTtBQUFBLE1BQ1o7QUFBQSxNQUNBLE9BQU87QUFBQSxRQUNMLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLEtBQUs7QUFBQSxRQUNMLE1BQU07QUFBQSxRQUNOLFdBQVc7QUFBQSxRQUNYLFdBQVc7QUFBQSxRQUNYLFdBQVc7QUFBQSxRQUNYLGNBQWM7QUFBQSxNQUNoQjtBQUFBLElBQ0Y7QUFBQSxJQUNBO0FBQUEsTUFDRSxJQUFJO0FBQUEsTUFDSixNQUFNO0FBQUEsTUFDTixPQUFPO0FBQUEsTUFDUCxRQUFRO0FBQUEsTUFDUixVQUFVO0FBQUEsTUFDVixPQUFPO0FBQUEsTUFDUCxPQUFPO0FBQUEsTUFDUCxPQUFPO0FBQUEsUUFDTCxJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixLQUFLO0FBQUEsUUFDTCxRQUFRO0FBQUEsUUFDUixRQUFRO0FBQUEsUUFDUixVQUFVO0FBQUEsTUFDWjtBQUFBLE1BQ0EsTUFBTTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osS0FBSztBQUFBLFFBQ0wsVUFBVTtBQUFBLFFBQ1YsV0FBVztBQUFBLFFBQ1gsVUFBVTtBQUFBLE1BQ1o7QUFBQSxNQUNBLE9BQU87QUFBQSxRQUNMLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLEtBQUs7QUFBQSxRQUNMLE1BQU07QUFBQSxRQUNOLFdBQVc7QUFBQSxRQUNYLFdBQVc7QUFBQSxRQUNYLFdBQVc7QUFBQSxRQUNYLGNBQWM7QUFBQSxNQUNoQjtBQUFBLElBQ0Y7QUFBQSxJQUNBO0FBQUEsTUFDRSxJQUFJO0FBQUEsTUFDSixNQUFNO0FBQUEsTUFDTixPQUFPO0FBQUEsTUFDUCxRQUFRO0FBQUEsTUFDUixVQUFVO0FBQUEsTUFDVixPQUFPO0FBQUEsTUFDUCxPQUFPO0FBQUEsTUFDUCxPQUFPO0FBQUEsUUFDTCxJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixLQUFLO0FBQUEsUUFDTCxRQUFRO0FBQUEsUUFDUixRQUFRO0FBQUEsUUFDUixVQUFVO0FBQUEsTUFDWjtBQUFBLE1BQ0EsTUFBTTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osS0FBSztBQUFBLFFBQ0wsVUFBVTtBQUFBLFFBQ1YsV0FBVztBQUFBLFFBQ1gsVUFBVTtBQUFBLE1BQ1o7QUFBQSxNQUNBLE9BQU87QUFBQSxRQUNMLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLEtBQUs7QUFBQSxRQUNMLE1BQU07QUFBQSxRQUNOLFdBQVc7QUFBQSxRQUNYLFdBQVc7QUFBQSxRQUNYLFdBQVc7QUFBQSxRQUNYLGNBQWM7QUFBQSxNQUNoQjtBQUFBLElBQ0Y7QUFBQSxJQUNBO0FBQUEsTUFDRSxJQUFJO0FBQUEsTUFDSixNQUFNO0FBQUEsTUFDTixPQUFPO0FBQUEsTUFDUCxRQUFRO0FBQUEsTUFDUixVQUFVO0FBQUEsTUFDVixPQUFPO0FBQUEsTUFDUCxPQUFPO0FBQUEsTUFDUCxPQUFPO0FBQUEsUUFDTCxJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixLQUFLO0FBQUEsUUFDTCxRQUFRO0FBQUEsUUFDUixRQUFRO0FBQUEsUUFDUixVQUFVO0FBQUEsTUFDWjtBQUFBLE1BQ0EsTUFBTTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osS0FBSztBQUFBLFFBQ0wsVUFBVTtBQUFBLFFBQ1YsV0FBVztBQUFBLFFBQ1gsVUFBVTtBQUFBLE1BQ1o7QUFBQSxNQUNBLE9BQU87QUFBQSxRQUNMLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLEtBQUs7QUFBQSxRQUNMLE1BQU07QUFBQSxRQUNOLFdBQVc7QUFBQSxRQUNYLFdBQVc7QUFBQSxRQUNYLFdBQVc7QUFBQSxRQUNYLGNBQWM7QUFBQSxNQUNoQjtBQUFBLElBQ0Y7QUFBQSxJQUNBO0FBQUEsTUFDRSxJQUFJO0FBQUEsTUFDSixNQUFNO0FBQUEsTUFDTixPQUFPO0FBQUEsTUFDUCxRQUFRO0FBQUEsTUFDUixVQUFVO0FBQUEsTUFDVixPQUFPO0FBQUEsTUFDUCxPQUFPO0FBQUEsTUFDUCxPQUFPO0FBQUEsUUFDTCxJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixLQUFLO0FBQUEsUUFDTCxRQUFRO0FBQUEsUUFDUixRQUFRO0FBQUEsUUFDUixVQUFVO0FBQUEsTUFDWjtBQUFBLE1BQ0EsTUFBTTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osSUFBSTtBQUFBLFFBQ0osS0FBSztBQUFBLFFBQ0wsVUFBVTtBQUFBLFFBQ1YsV0FBVztBQUFBLFFBQ1gsVUFBVTtBQUFBLE1BQ1o7QUFBQSxNQUNBLE9BQU87QUFBQSxRQUNMLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLElBQUk7QUFBQSxRQUNKLEtBQUs7QUFBQSxRQUNMLE1BQU07QUFBQSxRQUNOLFdBQVc7QUFBQSxRQUNYLFdBQVc7QUFBQSxRQUNYLFdBQVc7QUFBQSxRQUNYLGNBQWM7QUFBQSxNQUNoQjtBQUFBLElBQ0Y7QUFBQSxJQUNBO0FBQUEsTUFDRSxJQUFJO0FBQUEsTUFDSixNQUFNO0FBQUEsTUFDTixPQUFPO0FBQUEsTUFDUCxRQUFRO0FBQUEsTUFDUixVQUFVO0FBQUEsTUFDVixPQUFPO0FBQUEsTUFDUCxPQUFPO0FBQUEsTUFDUCxPQUFPO0FBQUEsUUFDTCxJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixJQUFJO0FBQUEsUUFDSixLQUFLO0FBQUEsUUFDTCxRQUFRO0FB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QSxRQUNBLElBQUksU0FBaUI7QUFDbkIsZ0JBQU0sUUFBUSxLQUFLLElBQUksR0FBRyxLQUFLLE1BQU0sVUFBVSxFQUFFLENBQUM7QUFDbEQsZ0JBQU0sS0FBSyxVQUFVO0FBQ3JCLG1CQUFTLElBQUksR0FBRyxJQUFJLE9BQU8sS0FBSztBQUM5QixpQkFBSyxlQUFlLEVBQUU7QUFBQSxVQUN4QjtBQUNBLGdCQUFNLFVBQVUsS0FBSyxNQUFNLFdBQVc7QUFDdEMsZ0JBQU0sUUFDSixXQUFXLFFBQVEsU0FDZix3QkFBd0IsS0FBSyxNQUFNLFFBQVEsUUFBUSxHQUFHLFFBQVEsR0FBRyxLQUFLLE1BQU0sR0FBRyxJQUMvRTtBQUNOLGVBQUssU0FBUztBQUFBLFlBQ1osS0FBSztBQUFBLFlBQ0wsS0FBSyxNQUFNO0FBQUEsWUFDWCxLQUFLO0FBQUEsWUFDTDtBQUFBLFlBQ0EsS0FBSztBQUFBLFlBQ0wsS0FBSyxTQUFTO0FBQUEsWUFDZCxLQUFLLFNBQVMsUUFBUTtBQUFBLFlBQ3RCLEtBQUssa0JBQWtCO0FBQUEsWUFDdkIsS0FBSyxTQUFTLFFBQVE7QUFBQSxVQUN4QjtBQUFBLFFBQ0Y7QUFBQSxRQUNBLFFBQVE7QUFDTixlQUFLLFNBQVM7QUFBQSxRQUNoQjtBQUFBLFFBQ0EsU0FBUztBQUNQLGVBQUssU0FBUztBQUFBLFFBQ2hCO0FBQUEsUUFDQSxVQUFVLE1BQWdCO0FBQ3hCLGVBQUssV0FBVyxNQUFNLFNBQVMsYUFBYSxhQUFhLE9BQU87QUFBQSxRQUNsRTtBQUFBLFFBQ0EsTUFBTSxVQUFrQixTQUFpQjtBQUN2QyxpQkFBTyxLQUFLLFlBQVksVUFBVSxTQUFTLEtBQUs7QUFBQSxRQUNsRDtBQUFBLFFBQ0EsWUFBWSxHQUFXO0FBQ3JCLGVBQUssbUJBQW1CLEdBQUcsS0FBSztBQUFBLFFBQ2xDO0FBQUEsUUFDQSxpQkFBaUIsTUFBTTtBQUNyQixlQUFLLGlCQUFpQixJQUFJO0FBQUEsUUFDNUI7QUFBQSxRQUNBLGVBQWUsS0FBSyxNQUFNO0FBQUEsTUFDNUI7QUFBQSxJQUNGO0FBQUEsRUFDRjtBQUVBLGlCQUFlLE9BQXNCO0FBQ25DLFFBQUksU0FBUyxTQUFTLFNBQVMsTUFBTSxPQUFPO0FBQzFDLFVBQUk7QUFDRixjQUFNLFNBQVMsTUFBTTtBQUFBLE1BQ3ZCLFFBQVE7QUFBQSxNQUVSO0FBQUEsSUFDRjtBQUNBLFFBQUksY0FBYztBQUFBLEVBQ3BCO0FBRUEsT0FBSzsiLAogICJuYW1lcyI6IFsiY3kiLCAiYmFubmVyIiwgImJhbm5lclRvbmUiLCAid2FzUGVuZGluZ093blF1ZWVuIiwgImtlZXBUdXJuIiwgInF1ZWVuQ292ZXJlZCIsICJxdWVlblJldHVybmVkIiwgImlkIl0KfQo=
