import { useCallback, useEffect, useRef, useState } from "react";
import type { ScoreEntry } from "./backend.d";
import { useActor } from "./hooks/useActor";
import { useSoundEngine } from "./hooks/useSoundEngine";

// ─── Constants ───────────────────────────────────────────────────────────────
const GRAVITY = 2100;
const BASE_SCROLL_SPEED = 460;
const BOOST_SPEED_BONUS = 150;
const BOOST_DURATION = 3;
const JUMP_IMPULSE_MAX = -1080;
const SEGMENT_W = 120;
const TRACK_BASE_Y_RATIO = 0.58;
const PLATFORM_H = 12;
const MAX_SCROLL_SPEED = 1350;
const LATE_ESCALATION_START_ELAPSED = 465; // Mirror zone
const LATE_ESCALATION_SPEED_BASE = 880;
const SPEED_INTERVAL = 30;
const SPEED_INCREMENT = 40;

const _FAR_MTN_HEIGHTS = [
  0.18, 0.22, 0.28, 0.32, 0.36, 0.42, 0.38, 0.44, 0.5, 0.56, 0.52, 0.46, 0.4,
  0.34, 0.28, 0.22, 0.18, 0.14, 0.2, 0.26, 0.3, 0.35, 0.4, 0.46, 0.52, 0.56,
  0.62, 0.58, 0.54, 0.5, 0.45, 0.38, 0.3, 0.24, 0.18, 0.12, 0.16, 0.22, 0.28,
  0.34, 0.4, 0.48, 0.55, 0.6, 0.65, 0.62, 0.58, 0.52, 0.44, 0.36, 0.28, 0.2,
  0.14, 0.1,
];

const _NEAR_HILL_HEIGHTS = [
  0.08, 0.12, 0.18, 0.24, 0.3, 0.35, 0.32, 0.28, 0.22, 0.16, 0.1, 0.07, 0.1,
  0.16, 0.22, 0.28, 0.34, 0.4, 0.38, 0.34, 0.28, 0.22, 0.16, 0.1, 0.07, 0.12,
  0.18, 0.25, 0.32, 0.38, 0.42, 0.4, 0.35, 0.28, 0.2, 0.14, 0.08,
];

const _CLOSE_LAYER_HEIGHTS = [
  0.03, 0.05, 0.09, 0.13, 0.11, 0.07, 0.04, 0.06, 0.1, 0.12, 0.15, 0.12, 0.08,
  0.05, 0.03, 0.07, 0.11, 0.16, 0.13, 0.09, 0.06, 0.04, 0.08, 0.12, 0.15, 0.12,
  0.09, 0.05, 0.03, 0.07,
];
// ─── Vehicle Configs ──────────────────────────────────────────────────────────
type VehicleType = "motorbike" | "car";

interface VehicleConfig {
  type: VehicleType;
  label: string;
  w: number;
  h: number;
  jumpMultiplier: number;
  baseSpeedBonus: number;
  desc: string;
  stats: { speed: number; jump: number; stability: number };
}

const VEHICLE_CONFIGS: Record<VehicleType, VehicleConfig> = {
  motorbike: {
    type: "motorbike",
    label: "MOTORBIKE",
    w: 34,
    h: 22,
    jumpMultiplier: 1.25,
    baseSpeedBonus: 0,
    desc: "Fast & agile. High jump, narrow frame.",
    stats: { speed: 5, jump: 5, stability: 2 },
  },
  car: {
    type: "car",
    label: "CAR",
    w: 48,
    h: 26,
    jumpMultiplier: 1.0,
    baseSpeedBonus: 0,
    desc: "Solid & stable. Wide frame, reliable landing.",
    stats: { speed: 3, jump: 3, stability: 5 },
  },
};

// ─── Types ────────────────────────────────────────────────────────────────────
type SegmentType = "flat" | "slope-up" | "slope-down" | "gap" | "boost";

interface Segment {
  x: number;
  y: number;
  w: number;
  type: SegmentType;
  icePatch?: boolean;
  phasing?: boolean;
}

interface MovingPlatform {
  x: number;
  y: number;
  w: number;
  h: number;
  vy: number;
  minY: number;
  maxY: number;
}

interface Cloud {
  x: number;
  y: number;
  w: number;
  h: number;
  layer: 1 | 2 | 3;
  opacity: number;
}

interface Bird {
  x: number;
  baseY: number;
  speed: number;
  w: number;
  h: number;
  alive: boolean;
  sineOffset: number;
  nearMissed: boolean;
}

interface Lightning {
  x: number;
  phase: "warning" | "strike" | "done";
  timer: number;
}

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: "warning" | "falling" | "done";
  timer: number;
  warnX: number;
  size: number;
}

interface BossProjectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alive: boolean;
  color: string;
}

interface Vulture {
  x: number;
  baseY: number;
  vx: number;
  phase: number;
  alive: boolean;
  w: number;
  h: number;
}

interface Tornado {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface BlackHole {
  x: number;
  y: number;
  radius: number;
  rotation: number;
}

type PowerUpType = "shield" | "slowmo" | "doublejump";

interface PowerUp {
  x: number;
  baseY: number;
  type: PowerUpType;
  collected: boolean;
  sineOffset: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  glow?: boolean;
  additive?: boolean;
}

interface Coin {
  x: number;
  y: number;
  collected: boolean;
  sineOffset: number;
  flyVx?: number;
  flyVy?: number;
}

interface Upgrades {
  betterTires: number; // 0-5
  engineTune: number; // 0-5
  helmet: boolean;
  coinMagnet: number; // 0-3
  armorPlates: number; // 0-3
  fuelReserve: number; // 0-3
  turboDash: number; // 0-3
}

type ThemeId =
  | "ground"
  | "sky"
  | "desert"
  | "storm"
  | "olympus"
  | "ice"
  | "dreaming"
  | "alien"
  | "mirror"
  | "space"
  | "beyond";

interface GameState {
  status: "start" | "vehicle-select" | "playing" | "dead" | "won";
  paused: boolean;
  score: number;
  bestScore: number;
  scrollSpeed: number;
  boostTimer: number;
  nextSpeedUp: number;
  vehicleX: number;
  vehicleY: number;
  vehicleVY: number;
  onGround: boolean;
  wasOnGround: boolean;
  jumpHeld: boolean;
  jumpHoldStart: number;
  segments: Segment[];
  platforms: MovingPlatform[];
  clouds: Cloud[];
  elapsed: number;
  shakeTimer: number;
  landBounceTimer: number;
  deathAnim: number;
  deathVX: number;
  deathVY: number;
  deathX: number;
  deathY: number;
  vehicleConfig: VehicleConfig;
  coyoteTimer: number;
  doubleJumpUsed: boolean;
  birds: Bird[];
  lightnings: Lightning[];
  powerUps: PowerUp[];
  particles: Particle[];
  shieldActive: boolean;
  slowmoTimer: number;
  onIcePatch: boolean;
  doubleJumpPowerActive: boolean;
  nextBirdSpawn: number;
  nextLightningSpawn: number;
  mountainOffset: number;
  hillOffset: number;
  // Phase 6
  coins: Coin[];
  coinCount: number;
  savedCoins: number;
  upgrades: Upgrades;
  segmentSpawnCount: number;
  comboTimer: number;
  comboMultiplier: number;
  lastCoinTime: number;
  lastComboFlash: number;
  theme: ThemeId;
  themeProgress: number;
  themeBannerTimer: number;
  themeBannerText: string;
  suspensionTimer: number;
  lastAirY: number;
  exhaustTimer: number;
  // Phase 8 environment extras
  rainOffset: number;
  windLineOffset: number;
  lightningFlashTimer: number;
  dustDevilX: number;
  dustDevilPhase: number;
  neonPhase: number;
  sandDriftOffset: number;
  // Phase 9 space zone
  meteors: Meteor[];
  nextMeteorSpawn: number;
  spaceStarOffset: number;
  spaceNebulaOffset: number;
  // Phase 11 boss + new hazards
  bossActive: boolean;
  bossPhase: "incoming" | "fighting" | "retreating" | "done";
  bossTimer: number;
  bossHealth: number;
  bossMaxHealth: number;
  bossType: "cloud-giant" | "sand-worm" | "thunder-eagle" | "alien-ship";
  bossX: number;
  bossY: number;
  bossProjectiles: BossProjectile[];
  bossTriggered: Record<number, boolean>;
  bossAttackTimer: number;
  // New hazards
  vultures: Vulture[];
  tornadoes: Tornado[];
  blackHoles: BlackHole[];
  nextVultureSpawn: number;
  nextTornadoSpawn: number;
  nextBlackHoleSpawn: number;
  // Customization
  paintColor: string;
  decal: string;
  jumpBufferTimer: number;
  hitFlashTimer: number;
  deathFlashTimer: number;
  nearMissPopups: Array<{
    x: number;
    y: number;
    life: number;
    maxLife: number;
  }>;
  finalElapsed: number;
  // Zone card transition
  zoneCardTimer: number;
  zoneCardText: string;
  zoneCardLore: string;
  zoneCameraSurge: number;
  // FIX 5: Alien zone laser beam
  laserBeam: {
    active: boolean;
    y: number;
    phase: "warning" | "active" | "dead";
    timer: number;
    nextSpawn: number;
  };
  // FIX 6: Mirror zone ghost rider
  ghostRiderHistory: Array<{ y: number; t: number }>;
  ghostRiderDead: boolean;
  // Beyond zone mechanics
  runeStarHazards: Array<{
    x: number;
    y: number;
    angle: number;
    orbitRadius: number;
    orbitSpeed: number;
    orbitOffset: number;
    size: number;
  }>;
  cosmicPullZones: Array<{
    x: number;
    y: number;
    radius: number;
    strength: number;
  }>;
  nextRuneStarSpawn: number;
  nextCosmicPullSpawn: number;
  // Beyond zone: reality warp
  beyondWarp: {
    timer: number;
    active: boolean;
    duration: number;
    nextWarp: number;
    warningTimer: number;
  };
  // Beyond zone: ancient entity
  ancientEntity: {
    x: number;
    y: number;
    radius: number;
    opacity: number;
    active: boolean;
    warning: boolean;
    warningTimer: number;
    nextSpawn: number;
  } | null;

  // Phase 24 new hazards
  barrels: Array<{ x: number; y: number; radius: number; vx: number }>;
  nextBarrelSpawn: number;
  windGusts: Array<{
    x: number;
    width: number;
    strength: number;
    duration: number;
    timer: number;
    active: boolean;
  }>;
  nextWindGustSpawn: number;
  iceShards: Array<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    width: number;
    height: number;
  }>;
  nextIceShardSpawn: number;
  alienMissiles: Array<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    width: number;
    warningTimer: number;
    fired: boolean;
  }>;
  nextAlienMissileSpawn: number;
  satellites: Array<{
    x: number;
    y: number;
    vy: number;
    width: number;
    height: number;
    vx: number;
  }>;
  nextSatelliteSpawn: number;
  fallingColumns: Array<{
    x: number;
    y: number;
    vy: number;
    width: number;
    height: number;
    phase: "warning" | "falling";
  }>;
  nextColumnSpawn: number;
  floatingOrbs: Array<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    radius: number;
    hue: number;
    age: number;
    dangerous: boolean;
  }>;
  nextOrbSpawn: number;
  // Hard mode
  isHardMode: boolean;
  // Late-game speed pulses
  speedPulseTimer: number;
  speedPulseActive: boolean;
  nextSpeedPulse: number;
  speedPulseFlash: number;
  // Checkpoint system
  checkpoint: {
    zoneIndex: number;
    passed: boolean;
    used: boolean;
    x: number;
    flagAnimTimer: number;
  } | null;
  checkpointScore: number;
  checkpointElapsed: number;
  checkpointZoneTransitions: number;
  invincibilityTimer: number;
  armorPlatesLives: number;
  turboDashCooldown: number;
  turboDashActive: number;
  turboDashFlash: number;
  zoneTransitionCount: number;
  currentSpeedPulseMult: number;
  currentSlowmoFactor: number;
  powerUpNotif: { text: string; alpha: number } | null;
  lastSpeedMilestone: number;
  zoneFlashTimer: number;
  zoneFlashColor: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function randomBetween(a: number, b: number) {
  return a + Math.random() * (b - a);
}

// Module-level clamp (avoids polluting the global Math namespace)
function clamp01(t: number): number {
  return Math.max(0, Math.min(1, t));
}

function lerpColor(
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
  t: number,
): string {
  const tc = clamp01(t);
  return `rgb(${Math.round(r1 + (r2 - r1) * tc)},${Math.round(g1 + (g2 - g1) * tc)},${Math.round(b1 + (b2 - b1) * tc)})`;
}

function skyColors(elapsed: number): { top: string; bottom: string } {
  // Zone thresholds aligned with getTheme: ground<55, sky<100, desert<145,
  // storm<190, olympus<250, ice<310, dreaming<370, alien<430, mirror<490, space<550
  const zones: Array<{
    start: number;
    tr: number;
    r1: number;
    g1: number;
    b1: number;
    r2: number;
    g2: number;
    b2: number;
  }> = [
    { start: 0, tr: 35, r1: 68, g1: 132, b1: 198, r2: 15, g2: 55, b2: 110 }, // ground - top: sky blue, bottom: deep navy
    { start: 55, tr: 80, r1: 42, g1: 138, b1: 218, r2: 8, g2: 55, b2: 140 }, // sky - top: bright blue, bottom: deep azure
    { start: 100, tr: 125, r1: 158, g1: 112, b1: 68, r2: 55, g2: 28, b2: 5 }, // desert - top: amber, bottom: deep burnt
    { start: 145, tr: 170, r1: 42, g1: 50, b1: 66, r2: 8, g2: 10, b2: 20 }, // storm - top: dark grey, bottom: near-black
    { start: 190, tr: 225, r1: 228, g1: 204, b1: 98, r2: 80, g2: 55, b2: 5 }, // olympus - top: golden, bottom: deep amber
    {
      start: 250,
      tr: 285,
      r1: 162,
      g1: 212,
      b1: 244,
      r2: 40,
      g2: 80,
      b2: 130,
    }, // ice - top: pale blue, bottom: deep glacier
    {
      start: 310,
      tr: 345,
      r1: 190,
      g1: 130,
      b1: 210,
      r2: 55,
      g2: 20,
      b2: 90,
    }, // dreaming - top: purple, bottom: deep violet
    { start: 370, tr: 410, r1: 58, g1: 8, b1: 84, r2: 10, g2: 2, b2: 25 }, // alien - top: deep purple, bottom: void purple
    {
      start: 430,
      tr: 465,
      r1: 192,
      g1: 196,
      b1: 206,
      r2: 30,
      g2: 32,
      b2: 45,
    }, // mirror - top: silver, bottom: dark slate
    { start: 490, tr: 525, r1: 6, g1: 10, b1: 26, r2: 1, g2: 2, b2: 6 }, // space - top: dark blue, bottom: near-black
    { start: 550, tr: 9999, r1: 2, g1: 1, b1: 4, r2: 0, g2: 0, b2: 0 }, // beyond - top: void hint, bottom: absolute black
  ];

  // dreaming: cycle colors with smooth crossfade
  if (elapsed >= 285 && elapsed < 370) {
    const dreamPalettes = [
      { r1: 170, g1: 100, b1: 210, r2: 110, g2: 50, b2: 160 },
      { r1: 140, g1: 100, b1: 200, r2: 90, g2: 55, b2: 155 },
      { r1: 200, g1: 70, b1: 130, r2: 150, g2: 40, b2: 100 },
      { r1: 80, g1: 160, b1: 200, r2: 50, g2: 110, b2: 160 },
      { r1: 220, g1: 170, b1: 50, r2: 170, g2: 120, b2: 20 },
    ];
    const rawCycle = (elapsed - 285) / 15;
    const fromIdx = Math.floor(rawCycle) % dreamPalettes.length;
    const toIdx = (Math.floor(rawCycle) + 1) % dreamPalettes.length;
    const t = rawCycle % 1;
    const from = dreamPalettes[fromIdx];
    const to = dreamPalettes[toIdx];
    const r1 = Math.round(from.r1 + (to.r1 - from.r1) * t);
    const g1 = Math.round(from.g1 + (to.g1 - from.g1) * t);
    const b1 = Math.round(from.b1 + (to.b1 - from.b1) * t);
    const r2 = Math.round(from.r2 + (to.r2 - from.r2) * t);
    const g2 = Math.round(from.g2 + (to.g2 - from.g2) * t);
    const b2 = Math.round(from.b2 + (to.b2 - from.b2) * t);
    return {
      top: `rgb(${r1},${g1},${b1})`,
      bottom: `rgb(${r2},${g2},${b2})`,
    };
  }

  // find current and next zone
  for (let i = 0; i < zones.length - 1; i++) {
    const cur = zones[i];
    const nxt = zones[i + 1];
    if (elapsed >= cur.start && elapsed < nxt.start) {
      if (elapsed >= cur.tr) {
        // transition window
        const t = Math.min(1, (elapsed - cur.tr) / (nxt.start - cur.tr));
        return {
          top: lerpColor(cur.r1, cur.g1, cur.b1, nxt.r1, nxt.g1, nxt.b1, t),
          bottom: lerpColor(cur.r2, cur.g2, cur.b2, nxt.r2, nxt.g2, nxt.b2, t),
        };
      }
      return {
        top: `rgb(${cur.r1},${cur.g1},${cur.b1})`,
        bottom: `rgb(${cur.r2},${cur.g2},${cur.b2})`,
      };
    }
  }
  const last = zones[zones.length - 1];
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * 0.5);
  return {
    top: lerpColor(last.r1, last.g1, last.b1, 15, 0, 35, pulse),
    bottom: lerpColor(last.r2, last.g2, last.b2, 25, 10, 50, pulse),
  };
}

function getTheme(elapsed: number): ThemeId {
  if (elapsed < 55) return "ground";
  if (elapsed < 100) return "sky";
  if (elapsed < 145) return "desert";
  if (elapsed < 190) return "storm";
  if (elapsed < 250) return "olympus";
  if (elapsed < 310) return "ice";
  if (elapsed < 370) return "dreaming";
  if (elapsed < 430) return "alien";
  if (elapsed < 490) return "mirror";
  if (elapsed < 550) return "space";
  return "beyond";
}

function trackColor(
  theme: ThemeId,
  type: SegmentType,
): {
  fill: string;
  border: string;
  top: string;
  outline: string;
  shadow: string;
  stripe: string;
} {
  if (type === "boost")
    return {
      fill: "#00c8e0",
      border: "#80ffff",
      top: "#80ffff",
      outline: "#003850",
      shadow: "rgba(0,0,0,0.7)",
      stripe: "#ffffff",
    };
  if (theme === "desert")
    return {
      fill: "#7a4a18",
      border: "#c08040",
      top: "#c08040",
      outline: "#1a0800",
      shadow: "rgba(0,0,0,0.75)",
      stripe: "#ffe066",
    };
  if (theme === "storm")
    return {
      fill: "#181828",
      border: "#3a4a60",
      top: "#3a4a60",
      outline: "#040408",
      shadow: "rgba(0,0,0,0.85)",
      stripe: "#00e5ff",
    };
  if (theme === "space")
    return {
      fill: "#180d28",
      border: "#5533aa",
      top: "#5533aa",
      outline: "#08000f",
      shadow: "rgba(0,0,0,0.85)",
      stripe: "#e0d0ff",
    };
  if (theme === "ground")
    return {
      fill: "#4a3018",
      border: "#8b5a30",
      top: "#8b5a30",
      outline: "#1a0800",
      shadow: "rgba(0,0,0,0.75)",
      stripe: "#ffcc00",
    };
  if (theme === "olympus")
    return {
      fill: "#c8b060",
      border: "#f0d88a",
      top: "#f0d88a",
      outline: "#503800",
      shadow: "rgba(0,0,0,0.6)",
      stripe: "#ffffff",
    };
  if (theme === "ice")
    return {
      fill: "#a0d0f0",
      border: "#d0eeff",
      top: "#d0eeff",
      outline: "#004080",
      shadow: "rgba(0,0,0,0.5)",
      stripe: "#ffffff",
    };
  if (theme === "dreaming")
    return {
      fill: "#6010a0",
      border: "#c060ff",
      top: "#c060ff",
      outline: "#200040",
      shadow: "rgba(0,0,0,0.7)",
      stripe: "#ff60ff",
    };
  if (theme === "alien")
    return {
      fill: "#103020",
      border: "#20a040",
      top: "#20a040",
      outline: "#010a04",
      shadow: "rgba(0,0,0,0.85)",
      stripe: "#00ff80",
    };
  if (theme === "mirror")
    return {
      fill: "#303540",
      border: "#a0b0c0",
      top: "#a0b0c0",
      outline: "#080a10",
      shadow: "rgba(0,0,0,0.8)",
      stripe: "#e0e8f0",
    };
  if (theme === "beyond")
    return {
      fill: "#0d0520",
      border: "#6030a0",
      top: "#6030a0",
      outline: "#04000f",
      shadow: "rgba(0,0,0,0.9)",
      stripe: "#c0a0ff",
    };
  // Sky: dark rich soil body, bright lime green driveable stripe
  return {
    fill: "#2c4a18",
    border: "#3a7020",
    top: "#3a7020",
    outline: "#050e00",
    shadow: "rgba(0,0,0,0.75)",
    stripe: "#7fff00",
  };
}

function zoneAccentColor(theme: ThemeId): string {
  if (theme === "ground") return "#ffcc44";
  if (theme === "desert") return "#ff9933";
  if (theme === "storm") return "#cc44ff";
  if (theme === "olympus") return "#ffd700";
  if (theme === "ice") return "#88eeff";
  if (theme === "dreaming") return "#ff44ff";
  if (theme === "alien") return "#44ff88";
  if (theme === "mirror") return "#c0c8d0";
  if (theme === "space") return "#7c3aed";
  if (theme === "beyond") return "#a060ff";
  return "#00e8ff";
}

function getSuspensionOffset(timer: number): number {
  if (timer <= 0) return 0;
  const t = 1 - timer / 0.2;
  return Math.sin(t * Math.PI) * 3;
}

function emitFanDust(
  particles: Particle[],
  x: number,
  y: number,
  theme: ThemeId,
) {
  const count = 10;
  const dustColor =
    theme === "desert"
      ? "#c8a060"
      : theme === "storm"
        ? "#8888aa"
        : theme === "space"
          ? "#9966dd"
          : "#a8c8a0";
  for (let i = 0; i < count; i++) {
    const angle = Math.PI + (i / (count - 1)) * Math.PI;
    const speed = randomBetween(30, 100);
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 30,
      life: 0.5,
      maxLife: 0.5,
      color: dustColor,
      size: Math.floor(randomBetween(2, 6)),
    });
  }
}

// ─── Track Generation ─────────────────────────────────────────────────────────
function generateSegment(
  prevSeg: Segment,
  canvasH: number,
  elapsed = 0,
  currentTheme: ThemeId = "sky",
): Segment {
  const baseY = canvasH * TRACK_BASE_Y_RATIO;
  // Ground zone tutorial: first 20s = wide safe platforms only, no gaps
  if (currentTheme === "ground" && elapsed < 22) {
    const w = 160 + Math.random() * 80; // very wide safe platforms
    return { x: prevSeg.x + prevSeg.w, y: baseY, w, type: "flat" };
  }
  // Build type pool with scaled gap probability
  const types: SegmentType[] = [
    "flat",
    "flat",
    "flat",
    "slope-up",
    "slope-down",
    "boost",
  ];
  // Add gaps based on elapsed time, preventing consecutive gaps
  if (prevSeg.type !== "gap") {
    if (elapsed < 120) {
      types.push("gap");
    } else if (elapsed < 310) {
      types.push("gap", "gap");
      // Remove one flat to keep pool size similar
      types.splice(types.indexOf("flat"), 1);
    } else if (elapsed < 490) {
      types.push("gap", "gap", "gap");
      // Remove two flats to keep pool size similar
      types.splice(types.indexOf("flat"), 1);
      types.splice(types.indexOf("flat"), 1);
    } else {
      // Late-game: even more gaps (Mirror zone onward)
      types.push("gap", "gap", "gap", "gap");
      types.splice(types.indexOf("flat"), 1);
      types.splice(types.indexOf("flat"), 1);
      if (types.indexOf("flat") !== -1) types.splice(types.indexOf("flat"), 1);
    }
  }
  const type = types[Math.floor(Math.random() * types.length)];
  // Scale gap max width with elapsed time (continues to scale in late zones)
  const gapMaxW =
    elapsed < 490
      ? Math.min(200, 90 + elapsed * 0.055)
      : Math.min(240, 200 + (elapsed - 490) * 0.02);
  const w = type === "gap" ? randomBetween(80, gapMaxW) : SEGMENT_W;
  const prevY = prevSeg.type === "gap" ? baseY : prevSeg.y;
  let y = prevY;
  if (type === "slope-up")
    y = Math.max(canvasH * 0.15, prevY - randomBetween(25, 150));
  if (type === "slope-down")
    y = Math.min(canvasH * 0.7, prevY + randomBetween(25, 150));
  if (type === "gap") y = prevY; // keep current height through gaps
  if (y < canvasH * 0.15) y = canvasH * 0.17;
  // Ice patch: 30% chance on flat segments in ice zone
  const icePatch =
    currentTheme === "ice" && type === "flat" && Math.random() < 0.3;
  // Phasing platform: 30% chance on flat segments in beyond zone
  const phasing =
    currentTheme === "beyond" && type === "flat" && Math.random() < 0.3;
  return { x: prevSeg.x + prevSeg.w, y, w, type, icePatch, phasing };
}

function initSegments(canvasW: number, canvasH: number): Segment[] {
  const segs: Segment[] = [];
  const baseY = canvasH * TRACK_BASE_Y_RATIO;
  let x = -SEGMENT_W * 2;
  // Guarantee flat start: cover player position (canvasW * 0.25) + big buffer
  const safeFlats = Math.ceil((canvasW * 0.7 + SEGMENT_W * 2) / SEGMENT_W) + 2;
  for (let i = 0; i < safeFlats; i++) {
    segs.push({ x, y: baseY, w: SEGMENT_W, type: "flat" });
    x += SEGMENT_W;
  }
  while (true) {
    const prev = segs[segs.length - 1];
    if (prev.x + prev.w < canvasW + SEGMENT_W * 4) {
      segs.push(generateSegment(prev, canvasH));
    } else break;
  }
  return segs;
}

function generateCloud(
  canvasW: number,
  canvasH: number,
  spawnRight: boolean,
): Cloud {
  const layer = ([1, 2, 3] as const)[Math.floor(Math.random() * 3)];
  const w = randomBetween(80, 200);
  const h = randomBetween(20, 50);
  const x = spawnRight ? canvasW + w : randomBetween(-w, canvasW);
  const y = randomBetween(canvasH * 0.05, canvasH * 0.45);
  const opacity = layer === 1 ? 0.12 : layer === 2 ? 0.2 : 0.3;
  return { x, y, w, h, layer, opacity };
}

function initClouds(canvasW: number, canvasH: number): Cloud[] {
  return Array.from({ length: 24 }, () =>
    generateCloud(canvasW, canvasH, false),
  );
}

function spawnBird(
  canvasW: number,
  canvasH: number,
  scrollSpeed: number,
  theme: ThemeId,
): Bird {
  const speedMult = theme === "storm" ? 1.4 : 1.0;
  return {
    x: canvasW + 20,
    baseY: canvasH * randomBetween(0.15, 0.55),
    speed: scrollSpeed * 0.8 * speedMult,
    w: 16,
    h: 10,
    alive: true,
    sineOffset: Math.random() * Math.PI * 2,
    nearMissed: false,
  };
}

function spawnLightning(canvasW: number): Lightning {
  return {
    x: canvasW * randomBetween(0.4, 0.9),
    phase: "warning",
    timer: 1.0,
  };
}

function spawnPowerUp(x: number, trackY: number): PowerUp {
  const types: PowerUpType[] = ["shield", "slowmo", "doublejump"];
  return {
    x,
    baseY: trackY - 50,
    type: types[Math.floor(Math.random() * types.length)],
    collected: false,
    sineOffset: Math.random() * Math.PI * 2,
  };
}

function spawnCoinCluster(seg: Segment): Coin[] {
  const count = Math.floor(randomBetween(3, 6));
  const coins: Coin[] = [];
  const centerX = seg.x + seg.w / 2;
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const arcX = centerX - seg.w * 0.35 + t * seg.w * 0.7;
    const arcY = seg.y - 40 - Math.sin(t * Math.PI) * 20;
    coins.push({
      x: arcX,
      y: arcY,
      collected: false,
      sineOffset: Math.random() * Math.PI * 2,
    });
  }
  return coins;
}

function emitParticles(
  particles: Particle[],
  x: number,
  y: number,
  count: number,
  color: string,
  speed: number,
  life: number,
  size = 3,
  glow?: boolean,
  additive?: boolean,
) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const spd = randomBetween(speed * 0.3, speed);
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd - randomBetween(0, speed * 0.5),
      life,
      maxLife: life,
      color,
      size,
      glow,
      additive,
    });
  }
}

function loadUpgrades(): Upgrades {
  try {
    const raw = localStorage.getItem("skyRiderUpgrades");
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Upgrades>;
      return {
        betterTires: Math.min(5, Math.max(0, Number(parsed.betterTires ?? 0))),
        engineTune: Math.min(5, Math.max(0, Number(parsed.engineTune ?? 0))),
        helmet: Boolean(parsed.helmet ?? false),
        coinMagnet: Math.min(3, Math.max(0, Number(parsed.coinMagnet ?? 0))),
        armorPlates: Math.min(3, Math.max(0, Number(parsed.armorPlates ?? 0))),
        fuelReserve: Math.min(3, Math.max(0, Number(parsed.fuelReserve ?? 0))),
        turboDash: Math.min(3, Math.max(0, Number(parsed.turboDash ?? 0))),
      };
    }
  } catch {
    /* ignore */
  }
  return {
    betterTires: 0,
    engineTune: 0,
    helmet: false,
    coinMagnet: 0,
    armorPlates: 0,
    fuelReserve: 0,
    turboDash: 0,
  };
}

function saveUpgrades(upgrades: Upgrades) {
  localStorage.setItem("skyRiderUpgrades", JSON.stringify(upgrades));
}

function loadSavedCoins(): number {
  return Number(localStorage.getItem("skyRiderCoins") ?? "0");
}

function saveSavedCoins(coins: number) {
  localStorage.setItem("skyRiderCoins", String(coins));
}

function loadPaintColor(): string {
  return localStorage.getItem("skyRiderPaintColor") ?? "default";
}

function savePaintColor(color: string) {
  localStorage.setItem("skyRiderPaintColor", color);
}

function loadDecal(): string {
  return localStorage.getItem("skyRiderDecal") ?? "none";
}

function saveDecal(decal: string) {
  localStorage.setItem("skyRiderDecal", decal);
}

function loadOwnedColors(): Set<string> {
  try {
    const raw = localStorage.getItem("skyRiderOwnedColors");
    return new Set(raw ? JSON.parse(raw) : ["default"]);
  } catch {
    return new Set(["default"]);
  }
}

function saveOwnedColors(owned: Set<string>) {
  localStorage.setItem("skyRiderOwnedColors", JSON.stringify([...owned]));
}

function loadOwnedDecals(): Set<string> {
  try {
    const raw = localStorage.getItem("skyRiderOwnedDecals");
    return new Set(raw ? JSON.parse(raw) : ["none"]);
  } catch {
    return new Set(["none"]);
  }
}

function saveOwnedDecals(owned: Set<string>) {
  localStorage.setItem("skyRiderOwnedDecals", JSON.stringify([...owned]));
}

function loadBestScore(): number {
  return Number(localStorage.getItem("skyRiderBestScore") ?? "0");
}

function saveBestScore(score: number) {
  localStorage.setItem("skyRiderBestScore", String(score));
}

function initState(
  canvasW: number,
  canvasH: number,
  bestScore: number,
  vehicle: VehicleConfig,
  hardMode = false,
): GameState {
  const baseY = canvasH * TRACK_BASE_Y_RATIO;
  const upgrades = loadUpgrades();
  const savedCoins = loadSavedCoins();

  // Apply upgrade effects
  const jumpImpulse = JUMP_IMPULSE_MAX * (1 + 0.1 * upgrades.betterTires);
  // engineTune reduces SPEED_INCREMENT (stored separately for now; applied in tick)
  const startShield = upgrades.helmet;

  // Store effective values in a way accessible during tick
  // We embed them by mutating constants at runtime via state fields
  return {
    status: "playing",
    score: 0,
    bestScore,
    scrollSpeed: BASE_SCROLL_SPEED + vehicle.baseSpeedBonus,
    boostTimer: 0,
    nextSpeedUp: SPEED_INTERVAL,
    vehicleX: canvasW * 0.25,
    vehicleY: baseY - vehicle.h,
    vehicleVY: 0,
    onGround: true,
    wasOnGround: true,
    jumpHeld: false,
    jumpHoldStart: 0,
    segments: initSegments(canvasW, canvasH),
    platforms: [],
    clouds: initClouds(canvasW, canvasH),
    elapsed: 0,
    shakeTimer: 0,
    landBounceTimer: 0,
    deathAnim: 0,
    deathVX: 0,
    deathVY: 0,
    deathX: 0,
    deathY: 0,
    vehicleConfig: vehicle,
    coyoteTimer: 0,
    doubleJumpUsed: false,
    birds: [],
    lightnings: [],
    powerUps: [],
    particles: [],
    shieldActive: startShield,
    slowmoTimer: 0,
    onIcePatch: false,
    doubleJumpPowerActive: false,
    nextBirdSpawn: 12,
    nextLightningSpawn: 20,
    mountainOffset: 0,
    hillOffset: 0,
    // Phase 6 - initial coins for immediate feedback
    coins: [
      { x: 200, y: baseY - 30, collected: false, sineOffset: 0 },
      { x: 350, y: baseY - 30, collected: false, sineOffset: 1 },
      { x: 500, y: baseY - 30, collected: false, sineOffset: 2 },
    ],
    coinCount: 0,
    savedCoins,
    upgrades,
    segmentSpawnCount: 0,
    comboTimer: 0,
    comboMultiplier: 1.0,
    lastCoinTime: 0,
    lastComboFlash: 0,
    paused: false,
    theme: "ground",
    themeProgress: 0,
    themeBannerTimer: 0,
    themeBannerText: "",
    suspensionTimer: 0,
    lastAirY: 0,
    exhaustTimer: 0,
    // Phase 8 environment extras
    rainOffset: 0,
    windLineOffset: 0,
    lightningFlashTimer: 0,
    dustDevilX: 0,
    dustDevilPhase: 0,
    neonPhase: 0,
    sandDriftOffset: 0,
    // Phase 9 space zone
    meteors: [],
    nextMeteorSpawn: 8,
    spaceStarOffset: 0,
    spaceNebulaOffset: 0,
    // Phase 11
    bossActive: false,
    bossPhase: "done" as const,
    bossTimer: 0,
    bossHealth: 100,
    bossMaxHealth: 100,
    bossType: "cloud-giant" as const,
    bossX: 0,
    bossY: 0,
    bossProjectiles: [],
    bossTriggered: {},
    bossAttackTimer: 0,
    vultures: [],
    tornadoes: [],
    blackHoles: [],
    nextVultureSpawn: 15,
    nextTornadoSpawn: 20,
    nextBlackHoleSpawn: 12,
    paintColor: loadPaintColor(),
    decal: loadDecal(),
    jumpBufferTimer: 0,
    hitFlashTimer: 0,
    deathFlashTimer: 0,
    nearMissPopups: [],
    finalElapsed: 0,
    zoneCardTimer: 0,
    zoneCardText: "",
    zoneCardLore: "",
    zoneCameraSurge: 0,
    // FIX 5
    laserBeam: {
      active: false,
      y: 0,
      phase: "dead" as const,
      timer: 0,
      nextSpawn: 18,
    },
    // FIX 6
    ghostRiderHistory: [],
    ghostRiderDead: false,
    // Beyond zone mechanics
    runeStarHazards: [],
    cosmicPullZones: [],
    nextRuneStarSpawn: 10,
    nextCosmicPullSpawn: 18,
    beyondWarp: {
      timer: 30,
      active: false,
      duration: 0,
      nextWarp: 30,
      warningTimer: 0,
    },
    ancientEntity: null,
    // Phase 24 new hazards
    barrels: [],
    nextBarrelSpawn: 5,
    windGusts: [],
    nextWindGustSpawn: 10,
    iceShards: [],
    nextIceShardSpawn: 8,
    alienMissiles: [],
    nextAlienMissileSpawn: 6,
    satellites: [],
    nextSatelliteSpawn: 8,
    fallingColumns: [],
    nextColumnSpawn: 8,
    floatingOrbs: [],
    nextOrbSpawn: 12,
    // store effective jump impulse for use in input handler
    // (we pass it via a module-level mutable so it's accessible outside React)
    _effectiveJumpImpulse: jumpImpulse,
    // Hard mode
    isHardMode: hardMode,
    // Late-game speed pulses
    speedPulseTimer: 0,
    speedPulseActive: false,
    nextSpeedPulse: 20,
    speedPulseFlash: 0,
    // Checkpoint system
    checkpoint: null,
    checkpointScore: 0,
    checkpointElapsed: 0,
    checkpointZoneTransitions: 0,
    invincibilityTimer: 0,
    zoneTransitionCount: 0,
    currentSpeedPulseMult: 1.0,
    currentSlowmoFactor: 1.0,
    powerUpNotif: null,
    lastSpeedMilestone: 3,
    zoneFlashTimer: 0,
    zoneFlashColor: "#00e8ff",
    armorPlatesLives: upgrades.armorPlates,
    turboDashCooldown: 0,
    turboDashActive: 0,
    turboDashFlash: 0,
  } as GameState & { _effectiveJumpImpulse: number };
}

// Module-level mutable for jump impulse (set from initState, read by input handler)
let _runtimeJumpImpulse = JUMP_IMPULSE_MAX;

// ─── Draw helpers ─────────────────────────────────────────────────────────────
function drawParallaxMountains(
  _ctx: CanvasRenderingContext2D,
  _canvasW: number,
  _canvasH: number,
  _mountainOffset: number,
  _hillOffset: number,
  _theme: ThemeId,
) {
  // Terrain layers removed - pure sky gradient provides visual continuity
}

// ─── Sky Zone Extras ─────────────────────────────────────────────────────────
function drawSkyZoneExtras(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  elapsed: number,
  mountainOffset: number,
) {
  // ── Layer 1: Distant sun with glow and animated rays ──
  const sunX = canvasW * 0.82 + Math.sin(elapsed * 0.12) * 8;
  const sunY = canvasH * 0.1;
  // Outer glow halo (gradient)
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, 90);
  sunGrad.addColorStop(0, "rgba(255,240,160,0.22)");
  sunGrad.addColorStop(0.4, "rgba(255,220,100,0.10)");
  sunGrad.addColorStop(1, "rgba(255,200,60,0)");
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Animated rays
  ctx.save();
  const rayAngles = [-0.9, -0.65, -0.45, -0.25, -0.05, 0.15, 0.35, 0.55, 0.75];
  const rayLengths = [
    canvasH * 1.1,
    canvasH * 1.0,
    canvasH * 1.15,
    canvasH * 1.2,
    canvasH * 1.0,
    canvasH * 1.1,
    canvasH * 0.95,
    canvasH * 0.85,
    canvasH * 0.75,
  ];
  ctx.globalAlpha = 0.045 + 0.018 * Math.sin(elapsed * 0.38);
  ctx.fillStyle = "#ffe8a0";
  for (let i = 0; i < rayAngles.length; i++) {
    const a = rayAngles[i];
    const len = rayLengths[i];
    const spread = 0.075;
    ctx.beginPath();
    ctx.moveTo(sunX, sunY);
    ctx.lineTo(
      sunX + Math.cos(a - spread) * len,
      sunY + Math.sin(a - spread) * len,
    );
    ctx.lineTo(
      sunX + Math.cos(a + spread) * len,
      sunY + Math.sin(a + spread) * len,
    );
    ctx.closePath();
    ctx.fill();
  }
  // Sun disc
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#fff8c0";
  ctx.beginPath();
  ctx.arc(sunX, sunY, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffe880";
  ctx.beginPath();
  ctx.arc(sunX, sunY, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // ── Layer 3: Floating islands with trees ──
  const islandData = [
    { rx: 0.08, ry: 0.6, w: 180, h: 22 },
    { rx: 0.32, ry: 0.65, w: 220, h: 26 },
    { rx: 0.62, ry: 0.58, w: 150, h: 18 },
    { rx: 0.9, ry: 0.63, w: 200, h: 24 },
    { rx: 1.2, ry: 0.61, w: 170, h: 20 },
  ];
  const islandOff =
    (((mountainOffset * 0.38) % (canvasW + 500)) + (canvasW + 500)) %
    (canvasW + 500);
  for (const isl of islandData) {
    const ix =
      ((isl.rx * canvasW - islandOff + canvasW * 2) % (canvasW + 500)) - 250;
    const iy = canvasH * 0.1 + isl.ry * canvasH * 0.2;
    // Island body
    ctx.fillStyle = "#1e3a28";
    ctx.fillRect(Math.round(ix), Math.round(iy + 5), isl.w, isl.h - 5);
    // Dirt sides — tapered trapezoid feel
    ctx.fillStyle = "#3a2818";
    ctx.fillRect(Math.round(ix + 8), Math.round(iy + isl.h - 6), isl.w - 16, 8);
    // Grass top
    ctx.fillStyle = "#2a7a30";
    ctx.fillRect(Math.round(ix), Math.round(iy), isl.w, 7);
    ctx.fillStyle = "#40aa48";
    ctx.fillRect(Math.round(ix + 2), Math.round(iy), isl.w - 4, 3);
    // Tiny grass blades
    ctx.fillStyle = "#50cc58";
    for (
      let gx = Math.round(ix) + 4;
      gx < Math.round(ix) + isl.w - 4;
      gx += 8
    ) {
      ctx.fillRect(gx, Math.round(iy) - 2, 1, 3);
      ctx.fillRect(gx + 4, Math.round(iy) - 1, 1, 2);
    }
    // Trees on island
    const treeCount = Math.floor(isl.w / 30);
    ctx.fillStyle = "#1a4820";
    for (let t = 0; t < treeCount; t++) {
      const tx =
        Math.round(ix) +
        15 +
        t * Math.floor((isl.w - 20) / Math.max(1, treeCount - 1));
      const treeBase = Math.round(iy);
      ctx.fillRect(tx - 1, treeBase - 14, 3, 14); // trunk
      ctx.fillStyle = "#28681e";
      ctx.fillRect(tx - 5, treeBase - 22, 11, 10); // lower foliage
      ctx.fillStyle = "#1a5218";
      ctx.fillRect(tx - 4, treeBase - 28, 9, 8); // mid foliage
      ctx.fillStyle = "#2a8230";
      ctx.fillRect(tx - 2, treeBase - 34, 5, 7); // top
      ctx.fillStyle = "#1a4820";
    }
    // Shadow below island
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.fillRect(Math.round(ix + 8), Math.round(iy + isl.h + 1), isl.w - 16, 5);
  }

  // ── Layer 4: Wispy thin clouds + V-formation birds ──
  // Wispy clouds
  const wispCount = 6;
  ctx.save();
  for (let i = 0; i < wispCount; i++) {
    const wOff =
      ((((mountainOffset * (0.55 + i * 0.07) + i * (canvasW / wispCount)) %
        (canvasW + 300)) +
        canvasW +
        300) %
        (canvasW + 300)) -
      150;
    const wy = canvasH * (0.12 + (i % 3) * 0.09);
    const ww = 80 + ((i * 37) % 60);
    ctx.globalAlpha = 0.14 + (i % 3) * 0.04;
    ctx.strokeStyle = "#c8daf0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let sx = 0; sx < ww; sx += 3) {
      const sy = wy + Math.sin(sx * 0.2 + i) * 3;
      if (sx === 0) ctx.moveTo(Math.round(wOff + sx), Math.round(sy));
      else ctx.lineTo(Math.round(wOff + sx), Math.round(sy));
    }
    ctx.stroke();
    // Second wisp line offset
    ctx.globalAlpha = (0.14 + (i % 3) * 0.04) * 0.5;
    ctx.beginPath();
    for (let sx = 0; sx < ww * 0.7; sx += 3) {
      const sy = wy + 5 + Math.sin(sx * 0.18 + i + 1) * 2;
      if (sx === 0) ctx.moveTo(Math.round(wOff + 15 + sx), Math.round(sy));
      else ctx.lineTo(Math.round(wOff + 15 + sx), Math.round(sy));
    }
    ctx.stroke();
  }
  ctx.restore();

  // V-formation background birds (tiny silhouettes, very distant)
  const flockPhase = elapsed * 0.04;
  const flockX = ((mountainOffset * 0.22) % (canvasW + 100)) - 50;
  const flockY = canvasH * 0.22;
  ctx.save();
  ctx.fillStyle = "#1a2a50";
  ctx.globalAlpha = 0.55;
  const vFormation = [
    { dx: 0, dy: 0 },
    { dx: -14, dy: 8 },
    { dx: 14, dy: 8 },
    { dx: -26, dy: 16 },
    { dx: 26, dy: 16 },
    { dx: -38, dy: 24 },
    { dx: 38, dy: 24 },
  ];
  for (const [fi, bird] of vFormation.entries()) {
    const bx = Math.round(
      flockX + bird.dx + Math.sin(flockPhase + fi * 0.5) * 2,
    );
    const by = Math.round(
      flockY + bird.dy + Math.cos(flockPhase * 0.7 + fi) * 1.5,
    );
    const wing = Math.floor(elapsed * 6 + fi) % 3;
    if (wing === 0) {
      ctx.fillRect(bx - 4, by, 3, 2);
      ctx.fillRect(bx + 2, by, 3, 2);
    } else if (wing === 1) {
      ctx.fillRect(bx - 4, by - 1, 3, 2);
      ctx.fillRect(bx + 2, by - 1, 3, 2);
    } else {
      ctx.fillRect(bx - 4, by + 1, 3, 2);
      ctx.fillRect(bx + 2, by + 1, 3, 2);
    }
    ctx.fillRect(bx - 1, by, 3, 2); // body
  }
  ctx.restore();

  // ── Layer 5: 3 Parallax cloud layers ──
  ctx.save();
  const cloudLayerDefs = [
    { speed: 0.25, y: 0.12, count: 4, w: 100, h: 18, alpha: 0.55 },
    { speed: 0.45, y: 0.23, count: 5, w: 70, h: 14, alpha: 0.4 },
    { speed: 0.7, y: 0.34, count: 6, w: 50, h: 10, alpha: 0.28 },
  ];
  for (const layer of cloudLayerDefs) {
    ctx.globalAlpha = layer.alpha;
    ctx.fillStyle = "#ffffff";
    for (let i = 0; i < layer.count; i++) {
      const tileW2 = canvasW / layer.count;
      const cx2 =
        ((((i * tileW2 + mountainOffset * layer.speed) % (canvasW + layer.w)) +
          canvasW +
          layer.w) %
          (canvasW + layer.w)) -
        layer.w * 0.5;
      const cy2 = canvasH * layer.y + Math.sin(i * 2.1) * 8;
      // Soft rounded cloud blob using multiple arcs
      ctx.beginPath();
      ctx.arc(cx2, cy2, layer.h, 0, Math.PI * 2);
      ctx.arc(
        cx2 + layer.w * 0.25,
        cy2 - layer.h * 0.3,
        layer.h * 0.8,
        0,
        Math.PI * 2,
      );
      ctx.arc(cx2 + layer.w * 0.5, cy2, layer.h * 0.9, 0, Math.PI * 2);
      ctx.arc(
        cx2 + layer.w * 0.75,
        cy2 - layer.h * 0.2,
        layer.h * 0.7,
        0,
        Math.PI * 2,
      );
      ctx.arc(cx2 + layer.w, cy2, layer.h * 0.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // ── Horizon atmospheric haze ──
  const hazeGrad = ctx.createLinearGradient(0, 0, 0, canvasH);
  hazeGrad.addColorStop(0, "rgba(120,160,220,0)");
  hazeGrad.addColorStop(0.7, "rgba(150,190,240,0.04)");
  hazeGrad.addColorStop(1, "rgba(180,210,250,0.10)");
  ctx.fillStyle = hazeGrad;
  ctx.fillRect(0, 0, canvasW, canvasH);
}

// ─── Desert Zone Extras ───────────────────────────────────────────────────────
function drawDesertZoneExtras(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  elapsed: number,
  mountainOffset: number,
  sandDriftOffset: number,
  dustDevilX: number,
  dustDevilPhase: number,
) {
  const trackY = canvasH * TRACK_BASE_Y_RATIO;

  // ── Layer 1: Glowing horizon band ──
  const horizGrad = ctx.createLinearGradient(0, 0, 0, canvasH);
  horizGrad.addColorStop(0, "rgba(255,160,40,0)");
  horizGrad.addColorStop(0.7, "rgba(255,130,20,0.02)");
  horizGrad.addColorStop(1, "rgba(255,100,10,0.06)");
  ctx.fillStyle = horizGrad;
  ctx.fillRect(0, 0, canvasW, canvasH);

  // ── Layer 2: Far mesa / butte silhouettes (3 depth layers) ──
  const mesaLayers = [
    {
      color: "#2a1006",
      hScale: 0.32,
      speedMult: 0.12,
      count: 5,
      topColor: "#3a1a08",
    },
    {
      color: "#4a2010",
      hScale: 0.25,
      speedMult: 0.22,
      count: 7,
      topColor: "#6a3010",
    },
    {
      color: "#6a3818",
      hScale: 0.18,
      speedMult: 0.36,
      count: 9,
      topColor: "#8a5028",
    },
  ];
  for (const layer of mesaLayers) {
    const tileW = Math.ceil(canvasW / layer.count) + 20;
    const tileTotal = tileW * layer.count;
    const off =
      (((mountainOffset * layer.speedMult) % tileTotal) + tileTotal) %
      tileTotal;
    ctx.fillStyle = layer.color;
    for (let col = -1; col <= layer.count + 1; col++) {
      const seed = (col * 137 + 53) % 100;
      const h = 0.14 + (seed / 100) * layer.hScale;
      const topY = canvasH * (1 - 0.22 * h);
      const px = col * tileW - off;
      const mW = tileW * (0.55 + (seed % 28) / 100);
      const mX = px + (tileW - mW) / 2;
      // Mesa with flat top (vertical sides, slight overhang detail)
      ctx.fillRect(
        Math.round(mX),
        Math.round(topY),
        Math.round(mW),
        Math.round(canvasH - topY),
      );
      // Top highlight edge
      ctx.fillStyle = layer.topColor;
      ctx.fillRect(Math.round(mX), Math.round(topY), Math.round(mW), 3);
      // Cliff face vertical streaks
      ctx.fillStyle = "rgba(0,0,0,0.2)";
      for (let sx = 0; sx < Math.round(mW); sx += 12) {
        ctx.fillRect(
          Math.round(mX + sx),
          Math.round(topY + 4),
          2,
          Math.round(canvasH - topY - 4),
        );
      }
      ctx.fillStyle = layer.color;
    }
  }

  // ── Layer 3: Cacti silhouettes ──
  const cactusCount = 8;
  const cactusTileW = Math.ceil(canvasW / cactusCount) + 30;
  const cactusTile = cactusTileW * cactusCount;
  const cactusOff =
    (((mountainOffset * 0.32) % cactusTile) + cactusTile) % cactusTile;
  for (let col = -1; col <= cactusCount + 1; col++) {
    const seed = (col * 89 + 17) % 100;
    if (seed < 28) continue;
    const cx2 = col * cactusTileW - cactusOff + cactusTileW * 0.5;
    const baseY = canvasH * 0.91;
    const trunkH = 28 + (seed % 20);
    const trunkW = 8;
    ctx.fillStyle = "#1e4a14";
    ctx.fillRect(
      Math.round(cx2 - trunkW / 2),
      Math.round(baseY - trunkH),
      trunkW,
      trunkH,
    );
    // Highlight on trunk
    ctx.fillStyle = "#2a6a1c";
    ctx.fillRect(
      Math.round(cx2 - 1),
      Math.round(baseY - trunkH + 3),
      2,
      trunkH - 6,
    );
    // Arms
    const armY = baseY - trunkH * 0.55;
    const armLen = 12 + (seed % 10);
    ctx.fillStyle = "#1e4a14";
    ctx.fillRect(
      Math.round(cx2 - trunkW / 2 - armLen),
      Math.round(armY),
      armLen,
      5,
    );
    ctx.fillRect(
      Math.round(cx2 - trunkW / 2 - armLen),
      Math.round(armY - 8),
      5,
      12,
    );
    ctx.fillRect(Math.round(cx2 + trunkW / 2), Math.round(armY + 4), armLen, 5);
    ctx.fillRect(
      Math.round(cx2 + trunkW / 2 + armLen - 5),
      Math.round(armY - 4),
      5,
      12,
    );
    // Spines (tiny tick marks)
    ctx.fillStyle = "#c8b870";
    for (let sp = 0; sp < 4; sp++) {
      const spY = Math.round(baseY - trunkH * 0.2 - sp * (trunkH * 0.2));
      ctx.fillRect(Math.round(cx2 + trunkW / 2), Math.round(spY), 3, 1);
      ctx.fillRect(Math.round(cx2 - trunkW / 2 - 2), Math.round(spY + 2), 3, 1);
    }
  }

  // ── Layer 4a: Dense blowing sand particles (spread across full canvas) ──
  ctx.save();
  const driftCount = 60;
  for (let i = 0; i < driftCount; i++) {
    const seed2 = (i * 73 + 11) % 100;
    const speedFactor = 0.4 + seed2 / 200;
    const dx =
      ((((sandDriftOffset * speedFactor + seed2 * (canvasW / driftCount)) %
        (canvasW + 24)) +
        canvasW +
        24) %
        (canvasW + 24)) -
      12;
    // Uniformly spread across full canvas height - no clustering at trackY
    const dy = (seed2 / 100) * canvasH * 0.95;
    const dw = 1 + (seed2 % 3);
    const layerT = i % 3;
    const alpha = 0.12 + (seed2 % 30) / 300;
    ctx.globalAlpha = alpha;
    ctx.fillStyle =
      layerT === 0 ? "#d4a060" : layerT === 1 ? "#c89048" : "#b87830";
    ctx.fillRect(Math.round(dx), Math.round(dy), dw, 1);
  }
  ctx.restore();

  // ── Layer 4b: Heat shimmer confined to top and bottom 30% only ──
  ctx.save();
  // Top shimmer bands (atmospheric, near sun)
  for (let row = 0; row < 3; row++) {
    const ry = canvasH * (0.05 + row * 0.09);
    const speed = 40 + row * 12;
    ctx.strokeStyle = `rgba(255,185,70,${0.04 - row * 0.01})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let sx = 0; sx < canvasW; sx += 2) {
      const shimY = ry + Math.sin((sx + elapsed * speed) * 0.06) * 1.5;
      if (sx === 0) ctx.moveTo(sx, shimY);
      else ctx.lineTo(sx, shimY);
    }
    ctx.stroke();
  }
  // Bottom shimmer bands (ground heat)
  for (let row = 0; row < 3; row++) {
    const ry = canvasH * (0.78 + row * 0.07);
    const speed = 55 + row * 10;
    ctx.strokeStyle = `rgba(255,185,70,${0.05 - row * 0.012})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let sx = 0; sx < canvasW; sx += 2) {
      const shimY = ry + Math.sin((sx + elapsed * speed) * 0.06) * 1.5;
      if (sx === 0) ctx.moveTo(sx, shimY);
      else ctx.lineTo(sx, shimY);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Dust devil
  if (dustDevilX > 0 && dustDevilX < canvasW + 80) {
    ctx.save();
    const ddBaseY = trackY;
    const ddH = 110;
    const spiralCount = 22;
    for (let i = 0; i < spiralCount; i++) {
      const t = i / spiralCount;
      const angle = t * Math.PI * 5 + dustDevilPhase * 3.5;
      const radius = (1 - t) * 22 + 2;
      const px2 = dustDevilX + Math.cos(angle) * radius * t;
      const py = ddBaseY - t * ddH;
      const alpha =
        (1 - t) * 0.38 * Math.abs(Math.sin(dustDevilPhase + i * 0.7));
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = t < 0.4 ? "#c8a060" : "#d4b070";
      ctx.fillRect(Math.round(px2 - 1), Math.round(py - 1), 3, 3);
    }
    ctx.restore();
  }

  // ── Atmospheric haze overlay near horizon ──
  const desertHaze = ctx.createLinearGradient(0, 0, 0, canvasH);
  desertHaze.addColorStop(0, "rgba(255,160,60,0)");
  desertHaze.addColorStop(0.75, "rgba(255,150,50,0.03)");
  desertHaze.addColorStop(1, "rgba(255,140,40,0.08)");
  ctx.fillStyle = desertHaze;
  ctx.fillRect(0, 0, canvasW, canvasH);
}

// ─── Storm Zone Extras ────────────────────────────────────────────────────────
function drawStormZoneExtras(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  elapsed: number,
  rainOffset: number,
  windLineOffset: number,
  neonPhase: number,
  lightningFlashTimer: number,
  mountainOffset: number,
) {
  const _trackY = canvasH * TRACK_BASE_Y_RATIO;

  // ── Background flash from distant lightning ──
  if (lightningFlashTimer > 0) {
    ctx.save();
    ctx.globalAlpha = lightningFlashTimer * 0.22;
    ctx.fillStyle = "#d8e8ff";
    ctx.fillRect(0, 0, canvasW, canvasH);
    ctx.restore();
  }

  // ── Layer 2: Storm atmosphere - dark cloud masses across full canvas ──
  // Top atmospheric dark layer (fills top 45% creating heavy storm sky)
  const stormAtmoGrad = ctx.createLinearGradient(0, 0, 0, canvasH * 0.5);
  stormAtmoGrad.addColorStop(0, "rgba(18,12,28,0.92)");
  stormAtmoGrad.addColorStop(0.5, "rgba(22,16,35,0.6)");
  stormAtmoGrad.addColorStop(1, "rgba(22,16,35,0)");
  ctx.fillStyle = stormAtmoGrad;
  ctx.fillRect(0, 0, canvasW, canvasH * 0.5);

  // Rolling cloud banks across the upper portion of canvas
  const cloudLayers = [
    {
      color: "rgba(20,14,32,0.7)",
      hs: 0.18,
      sm: 0.05,
      cnt: 8,
      topColor: "rgba(28,20,42,0.8)",
    },
    {
      color: "rgba(25,18,38,0.55)",
      hs: 0.14,
      sm: 0.1,
      cnt: 11,
      topColor: "rgba(32,24,48,0.65)",
    },
  ];
  for (const cl of cloudLayers) {
    const tileW = Math.ceil(canvasW / cl.cnt) + 30;
    const tileT = tileW * cl.cnt;
    const off = (((mountainOffset * cl.sm) % tileT) + tileT) % tileT;
    for (let col = -1; col <= cl.cnt + 1; col++) {
      const seed = (col * 103 + 47) % 100;
      const h = 0.1 + (seed / 100) * cl.hs;
      // Clouds anchored to TOP of canvas, extending downward
      const cloudBase = canvasH * (0.22 + h * 0.25);
      const px = col * tileW - off;
      const cw = tileW * (0.7 + (seed % 20) / 100);
      const cx2 = px + (tileW - cw) / 2;
      // Cloud mass from top down to cloudBase
      ctx.fillStyle = cl.color;
      ctx.fillRect(Math.round(cx2), 0, Math.round(cw), Math.round(cloudBase));
      // Bumpy bottom edge of cloud
      ctx.fillStyle = cl.topColor;
      for (let bump = 0; bump < 5; bump++) {
        const bx = cx2 + (bump / 4) * (cw - cw * 0.2);
        const bh = 8 + ((col * 7 + bump * 13) % 12);
        ctx.fillRect(
          Math.round(bx),
          Math.round(cloudBase - bh),
          Math.round(cw * 0.22),
          bh,
        );
      }
    }
  }

  // ── Layer 3: City skyline with lit windows & neon signs ──
  const buildingCount = 14;
  const buildW = Math.ceil(canvasW / buildingCount) + 6;
  const buildTile = buildW * buildingCount;
  const buildOff =
    (((mountainOffset * 0.06) % buildTile) + buildTile) % buildTile;
  for (let col = -1; col <= buildingCount + 1; col++) {
    const seed = (col * 107 + 31) % 100;
    const bH = 30 + (seed % 50);
    const bW = buildW * (0.42 + (seed % 32) / 100);
    const bX = col * buildW - buildOff + (buildW - bW) / 2;
    const buildBaseline = canvasH * 0.88;
    const bY = buildBaseline - bH * 0.4;
    // Building silhouette
    ctx.fillStyle = "#080810";
    ctx.fillRect(
      Math.round(bX),
      Math.round(bY),
      Math.round(bW),
      Math.round(canvasH - bY),
    );
    // Building edge highlight (rain-wet gleam)
    ctx.fillStyle = "rgba(100,140,220,0.12)";
    ctx.fillRect(
      Math.round(bX + bW - 2),
      Math.round(bY),
      2,
      Math.round(canvasH - bY),
    );
    // Window grid — yellow lit + blue lit
    const windowRows = Math.floor(bH / 14);
    const windowCols = Math.floor(bW / 10);
    for (let wy = 0; wy < windowRows; wy++) {
      for (let wx2 = 0; wx2 < windowCols; wx2++) {
        const litSeed = (col * 17 + wy * 11 + wx2 * 5 + 3) % 12;
        if (litSeed < 4) {
          const wColor = litSeed < 2 ? "#ffd860" : "#6688ff";
          const flicker =
            litSeed === 0
              ? Math.sin(elapsed * (8 + col * 0.7) + wy) > 0
                ? 1
                : 0.6
              : 1;
          ctx.save();
          ctx.globalAlpha = flicker;
          ctx.fillStyle = wColor;
          ctx.fillRect(
            Math.round(bX + 4 + wx2 * 10),
            Math.round(bY + 8 + wy * 14),
            5,
            6,
          );
          // Glow around lit windows
          ctx.globalAlpha = flicker * 0.15;
          ctx.fillRect(
            Math.round(bX + 3 + wx2 * 10),
            Math.round(bY + 7 + wy * 14),
            7,
            8,
          );
          ctx.restore();
        }
      }
    }
    // Antenna / spire
    ctx.fillStyle = "#181820";
    ctx.fillRect(Math.round(bX + bW / 2 - 2), Math.round(bY - 14), 4, 14);
    ctx.fillRect(Math.round(bX + bW / 2 - 1), Math.round(bY - 18), 2, 4);
    // Red blinking antenna light
    const blink = Math.sin(elapsed * 1.8 + col * 1.1) > 0.3;
    if (blink) {
      ctx.fillStyle = "#ff2222";
      ctx.fillRect(Math.round(bX + bW / 2 - 1), Math.round(bY - 18), 2, 2);
    }
    // Neon sign (colored block with glow)
    const signSeed = (col * 41 + 7) % 5;
    const signColors = ["#ff0088", "#00ffcc", "#ff6600", "#aa00ff", "#00aaff"];
    const neonAlpha = 0.45 + 0.55 * Math.sin(neonPhase + col * 1.3);
    ctx.save();
    ctx.globalAlpha = neonAlpha;
    ctx.fillStyle = signColors[signSeed];
    const signY = bY + bH * 0.12;
    const signW = bW * 0.6;
    const signH = 7;
    ctx.fillRect(
      Math.round(bX + (bW - signW) / 2),
      Math.round(signY),
      Math.round(signW),
      signH,
    );
    ctx.globalAlpha = neonAlpha * 0.25;
    ctx.fillRect(
      Math.round(bX + (bW - signW) / 2 - 3),
      Math.round(signY - 3),
      Math.round(signW + 6),
      signH + 6,
    );
    ctx.restore();
  }

  // ── Layer 4: Dense diagonal rain streaks ──
  ctx.save();
  const rainLineCount = 120;
  for (let i = 0; i < rainLineCount; i++) {
    const seed = (i * 97 + 13) % 100;
    const rx =
      ((seed * (canvasW / 100) + rainOffset * 1.2) % (canvasW + 70)) - 35;
    const ry = ((seed * 31 + rainOffset * 0.85) % (canvasH + 90)) - 45;
    const len = 10 + (seed % 18);
    const alpha = 0.18 + (seed % 40) / 200;
    ctx.strokeStyle = `rgba(160,200,255,${alpha.toFixed(2)})`;
    ctx.lineWidth = seed % 4 === 0 ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(rx), Math.round(ry));
    ctx.lineTo(Math.round(rx + 6), Math.round(ry + len));
    ctx.stroke();
  }
  ctx.restore();

  // ── Wind horizontal streaks ──
  ctx.save();
  const windCount = 28;
  for (let i = 0; i < windCount; i++) {
    const seed = (i * 67 + 29) % 100;
    const wy2 = (seed / 100) * canvasH;
    const wlen = 25 + (seed % 70);
    const wx2 =
      ((((windLineOffset * (0.5 + seed / 200) + seed * 3.2) %
        (canvasW + wlen + 10)) +
        canvasW +
        wlen +
        10) %
        (canvasW + wlen + 10)) -
      wlen -
      5;
    ctx.globalAlpha = 0.07 + (seed % 30) / 250;
    ctx.strokeStyle = "rgba(180,220,255,0.5)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(Math.round(wx2), Math.round(wy2));
    ctx.lineTo(Math.round(wx2 + wlen), Math.round(wy2));
    ctx.stroke();
  }
  ctx.restore();

  // ── Dramatic jagged lightning bolts ──
  if (Math.floor(elapsed * 3) % 7 === 0) {
    ctx.save();
    ctx.strokeStyle = "#d8f0ff";
    ctx.lineWidth = 2;
    ctx.globalAlpha = 0.9;
    const lbx = canvasW * (0.3 + (Math.floor(elapsed * 2) % 3) * 0.25);
    ctx.beginPath();
    ctx.moveTo(lbx, 0);
    ctx.lineTo(lbx - 12, canvasH * 0.15);
    ctx.lineTo(lbx + 8, canvasH * 0.28);
    ctx.lineTo(lbx - 6, canvasH * 0.38);
    ctx.lineTo(lbx + 4, canvasH * 0.48);
    ctx.stroke();
    // Glow
    ctx.strokeStyle = "rgba(200,230,255,0.4)";
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.restore();
  }
  // Second bolt (offset timing)
  if (Math.floor(elapsed * 3 + 3.5) % 7 === 0) {
    ctx.save();
    ctx.strokeStyle = "#c8e8ff";
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = 0.7;
    const lbx2 = canvasW * (0.55 + (Math.floor(elapsed * 1.5) % 2) * 0.2);
    ctx.beginPath();
    ctx.moveTo(lbx2, 0);
    ctx.lineTo(lbx2 + 9, canvasH * 0.12);
    ctx.lineTo(lbx2 - 5, canvasH * 0.22);
    ctx.lineTo(lbx2 + 7, canvasH * 0.32);
    ctx.stroke();
    ctx.restore();
  }

  // ── Dense diagonal rain streaks ──
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = "rgba(180,210,255,0.7)";
  ctx.lineWidth = 1;
  for (let r = 0; r < 35; r++) {
    const rx = ((r * 89 + rainOffset * 1.8) % (canvasW + 60)) - 30;
    const ry = (r * 61 + rainOffset * 1.3) % canvasH;
    ctx.beginPath();
    ctx.moveTo(Math.round(rx), Math.round(ry));
    ctx.lineTo(Math.round(rx + 6), Math.round(ry + 18));
    ctx.stroke();
  }
  ctx.restore();

  // (puddle reflections removed – trackY overlays cause background split)
}

// ─── Draw Checkpoint Flag ────────────────────────────────────────────────────
function drawCheckpointFlag(
  ctx: CanvasRenderingContext2D,
  screenX: number,
  baseY: number,
  animTimer: number,
  passed: boolean,
) {
  const poleH = 40;
  const flagW = 20;
  const flagH = 14;
  // Pole
  ctx.fillStyle = passed ? "#44ff88" : "#ffcc00";
  ctx.fillRect(screenX - 1, baseY - poleH, 3, poleH);
  // Waving flag
  const wave = Math.sin(animTimer * 4) * 3;
  ctx.save();
  ctx.fillStyle = passed ? "#44ff88" : "#ffcc00";
  ctx.beginPath();
  ctx.moveTo(screenX + 2, baseY - poleH);
  ctx.lineTo(screenX + 2 + flagW, baseY - poleH + wave + 4);
  ctx.lineTo(screenX + 2 + flagW * 0.8, baseY - poleH + flagH / 2 + wave);
  ctx.lineTo(screenX + 2, baseY - poleH + flagH);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // Glow
  ctx.save();
  ctx.globalAlpha = 0.4 + 0.2 * Math.sin(animTimer * 3);
  ctx.shadowColor = passed ? "#44ff88" : "#ffcc00";
  ctx.shadowBlur = 10;
  ctx.strokeStyle = passed ? "#44ff88" : "#ffcc00";
  ctx.lineWidth = 1;
  ctx.strokeRect(screenX - 3, baseY - poleH - 3, flagW + 8, poleH + 6);
  ctx.restore();
  // "CHECKPOINT" label
  ctx.save();
  ctx.font = "bold 8px 'JetBrains Mono', monospace";
  ctx.fillStyle = passed ? "#44ff88" : "#ffcc00";
  ctx.globalAlpha = 0.8;
  ctx.fillText("CHKPT", screenX - 12, baseY - poleH - 6);
  ctx.restore();
}

function drawCloud(ctx: CanvasRenderingContext2D, cloud: Cloud) {
  ctx.save();
  ctx.globalAlpha = cloud.opacity;
  ctx.fillStyle = "#c8d8ff";
  ctx.fillRect(
    Math.round(cloud.x + cloud.w * 0.2),
    Math.round(cloud.y + cloud.h * 0.45),
    Math.round(cloud.w * 0.6),
    Math.round(cloud.h * 0.55),
  );
  ctx.fillRect(
    Math.round(cloud.x + cloud.w * 0.1),
    Math.round(cloud.y + cloud.h * 0.2),
    Math.round(cloud.w * 0.5),
    Math.round(cloud.h * 0.6),
  );
  ctx.fillRect(
    Math.round(cloud.x + cloud.w * 0.4),
    Math.round(cloud.y),
    Math.round(cloud.w * 0.5),
    Math.round(cloud.h * 0.7),
  );
  ctx.restore();
}

function drawBird(ctx: CanvasRenderingContext2D, bird: Bird, elapsed: number) {
  const birdY = bird.baseY + Math.sin(elapsed * 2.8 + bird.sineOffset) * 25;
  const bx = Math.round(bird.x);
  const by = Math.round(birdY);
  ctx.save();
  // Scale up 15% from bird center
  const bCx = bx + bird.w / 2;
  const bCy = by + bird.h / 2;
  ctx.translate(bCx, bCy);
  ctx.scale(1.15, 1.15);
  ctx.translate(-bCx, -bCy);
  // 5-frame flap cycle: fold / half-up / full-up / half-down / fold
  const frame = Math.floor(elapsed * 10) % 5;
  // Eye blink: blink for 1 frame every ~2.5 seconds
  const blinkCycle = Math.floor(elapsed * 3.5 + bird.sineOffset * 0.5) % 9;
  const eyeOpen = blinkCycle !== 8;

  // Shadow/depth under bird
  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = "#000033";
  ctx.fillRect(bx, by + 10, 18, 5);
  ctx.restore();

  ctx.fillStyle = "#1a1a3a";
  ctx.fillRect(bx + 4, by + 3, 10, 5); // body
  ctx.fillRect(bx + 11, by + 1, 5, 4); // head
  // Body highlight
  ctx.fillStyle = "#2a2a5a";
  ctx.fillRect(bx + 6, by + 3, 5, 2);

  // Eye
  if (eyeOpen) {
    ctx.fillStyle = "#ff4444";
    ctx.fillRect(bx + 14, by + 1, 2, 2);
    ctx.fillStyle = "#ff8888";
    ctx.fillRect(bx + 14, by + 1, 1, 1);
  } else {
    ctx.fillStyle = "#1a1a3a";
    ctx.fillRect(bx + 14, by + 2, 2, 1);
  }

  ctx.fillStyle = "#ffcc44";
  ctx.fillRect(bx + 16, by + 2, 3, 2); // beak
  ctx.fillStyle = "#ffaa00";
  ctx.fillRect(bx + 17, by + 3, 2, 1); // beak shadow

  ctx.fillStyle = "#1a1a3a";
  if (frame === 0 || frame === 4) {
    // Folded / resting: wings tight
    ctx.fillRect(bx + 1, by + 3, 5, 3);
    ctx.fillRect(bx + 6, by + 3, 5, 3);
  } else if (frame === 1) {
    // Half up
    ctx.fillRect(bx, by + 1, 5, 3);
    ctx.fillRect(bx + 5, by + 2, 4, 3);
    ctx.fillRect(bx + 5, by + 5, 5, 2);
  } else if (frame === 2) {
    // Full up
    ctx.fillRect(bx - 1, by - 1, 6, 3);
    ctx.fillRect(bx + 5, by + 1, 4, 3);
    ctx.fillRect(bx + 5, by + 5, 5, 3);
    // Underwing lighter
    ctx.fillStyle = "#3a3a6a";
    ctx.fillRect(bx, by - 1, 3, 2);
    ctx.fillStyle = "#1a1a3a";
  } else {
    // Half down (frame 3)
    ctx.fillRect(bx, by + 5, 5, 3);
    ctx.fillRect(bx + 5, by + 4, 4, 3);
    ctx.fillRect(bx + 5, by + 1, 5, 2);
  }
  // Wing highlight edge
  ctx.fillStyle = "#3a3a6a";
  const wHY =
    frame === 2 ? by - 1 : frame === 1 ? by + 1 : frame === 3 ? by + 5 : by + 3;
  ctx.fillRect(bx + 1, wHY, 3, 1);

  ctx.fillStyle = "#1a1a3a";
  ctx.fillRect(bx, by + 4, 5, 3); // tail feathers
  ctx.fillRect(bx - 1, by + 5, 3, 2);
  // Tail highlight
  ctx.fillStyle = "#2a2a5a";
  ctx.fillRect(bx + 1, by + 4, 2, 1);
  ctx.restore();

  // Shadow beneath bird
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.ellipse(
    bx + bird.w / 2,
    birdY + bird.h + 16,
    bird.w * 0.7,
    4,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.restore();
}

function drawLightning(
  ctx: CanvasRenderingContext2D,
  bolt: Lightning,
  canvasH: number,
  elapsed: number,
) {
  if (bolt.phase === "warning") {
    if (Math.floor(elapsed * 12) % 2 === 0) {
      ctx.strokeStyle = "#ffff00";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(Math.round(bolt.x), 0);
      ctx.lineTo(Math.round(bolt.x), canvasH);
      ctx.stroke();
      ctx.setLineDash([]);
      // Warning glow
      ctx.save();
      ctx.globalAlpha = 0.08;
      ctx.fillStyle = "#ffff00";
      ctx.fillRect(Math.round(bolt.x) - 20, 0, 44, canvasH);
      ctx.restore();
    }
  } else if (bolt.phase === "strike") {
    ctx.save();
    const lx = Math.round(bolt.x);
    const seed = Math.floor(elapsed * 20);

    // Glow halo
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = "#ffffaa";
    ctx.fillRect(lx - 20, 0, 44, canvasH);
    ctx.globalAlpha = 1;

    // Build jagged path points for main bolt
    const points: [number, number][] = [[lx, 0]];
    const numSeg = 12;
    const forkY = canvasH * 0.65;
    for (let i = 1; i <= numSeg; i++) {
      const y = (canvasH * i) / numSeg;
      // Use a pseudo-random offset based on seed+i for stable appearance per frame
      const jitter = ((seed * 37 + i * 71) % 28) - 14;
      points.push([lx + jitter, y]);
    }

    // Draw outer glow (wide, semi-transparent)
    ctx.strokeStyle = "#ffffa0";
    ctx.lineWidth = 6;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (const [px, py] of points.slice(1)) ctx.lineTo(px, py);
    ctx.stroke();

    // Draw main bolt (white, crisp)
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 3;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (const [px, py] of points.slice(1)) ctx.lineTo(px, py);
    ctx.stroke();

    // Inner core
    ctx.strokeStyle = "#e8e8ff";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (const [px, py] of points.slice(1)) ctx.lineTo(px, py);
    ctx.stroke();

    // Fork branch near the bottom
    const forkIdx = points.findIndex((p) => p[1] >= forkY);
    if (forkIdx > 0) {
      const [fx, fy] = points[forkIdx];
      const forkLen = canvasH * 0.25;
      const forkAngle = 0.5; // radians offset

      ctx.strokeStyle = "#ffffaa";
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      const fJitter1 = ((seed * 53 + 99) % 20) - 10;
      ctx.lineTo(
        fx + forkLen * Math.sin(forkAngle) + fJitter1,
        fy + forkLen * Math.cos(forkAngle),
      );
      ctx.stroke();

      ctx.strokeStyle = "#ffffaa";
      ctx.lineWidth = 1;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      const fJitter2 = ((seed * 29 + 17) % 16) - 8;
      ctx.lineTo(
        fx - forkLen * 0.6 * Math.sin(forkAngle) + fJitter2,
        fy + forkLen * 0.7,
      );
      ctx.stroke();

      // Third small branch mid-bolt
      const midIdx = Math.floor(forkIdx * 0.5);
      if (midIdx > 0 && midIdx < points.length) {
        const [mx, my] = points[midIdx];
        ctx.strokeStyle = "#eeeeff";
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.4;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        const mFork = ((seed * 61 + 43) % 24) - 12;
        ctx.lineTo(mx + forkLen * 0.35 + mFork, my + forkLen * 0.4);
        ctx.stroke();
      }
    }

    // Afterglow: redraw main bolt low opacity
    ctx.globalAlpha = 0.12;
    ctx.strokeStyle = "#ffffaa";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (const [px, py] of points.slice(1)) ctx.lineTo(px, py);
    ctx.stroke();

    ctx.restore();
  }
}

function drawPowerUp(
  ctx: CanvasRenderingContext2D,
  pu: PowerUp,
  elapsed: number,
) {
  const bob = Math.sin(elapsed * 3 + pu.sineOffset) * 6;
  const px = Math.round(pu.x);
  const py = Math.round(pu.baseY + bob);
  const size = 18;
  let bg = "#00ccff";
  let border = "#ffffff";
  let label = "S";
  if (pu.type === "slowmo") {
    bg = "#ffcc00";
    border = "#ffffa0";
    label = "T";
  }
  if (pu.type === "doublejump") {
    bg = "#44ff88";
    border = "#aaffcc";
    label = "J";
  }
  ctx.save();
  ctx.globalAlpha = 0.35 + 0.15 * Math.sin(elapsed * 5 + pu.sineOffset);
  ctx.fillStyle = bg;
  ctx.fillRect(px - 4, py - 4, size + 8, size + 8);
  ctx.restore();
  ctx.fillStyle = bg;
  ctx.fillRect(px, py, size, size);
  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  ctx.strokeRect(px + 1, py + 1, size - 2, size - 2);
  ctx.fillStyle = "#000000";
  ctx.font = "bold 11px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, px + size / 2, py + size / 2);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
}

function drawCoin(ctx: CanvasRenderingContext2D, coin: Coin, elapsed: number) {
  const bob = Math.sin(elapsed * 4 + coin.sineOffset) * 4;
  const cx = Math.round(coin.x);
  const cy = Math.round(coin.y + bob);
  const r = 8;

  // 8-frame perspective spin: width scale varies full→3/4→1/2→1/4→0→1/4→1/2→3/4
  const spinFrame = Math.floor(elapsed * 10 + coin.sineOffset * 0.8) % 8;
  const spinWidths = [1.0, 0.75, 0.5, 0.25, 0.01, 0.25, 0.5, 0.75];
  const scaleX = spinWidths[spinFrame];
  const isBackFace = spinFrame === 4 || scaleX < 0.26;

  // Gold glow halo (always round)
  ctx.save();
  ctx.globalAlpha = 0.22 + 0.12 * Math.sin(elapsed * 5 + coin.sineOffset);
  ctx.fillStyle = "#FFD700";
  ctx.beginPath();
  ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scaleX, 1);

  const faceColor = isBackFace ? "#B8860B" : "#FFD700";
  const shineColor = isBackFace ? "#DAA520" : "#FFF080";
  const edgeColor = isBackFace ? "#5a4008" : "#8B6914";

  // Coin body
  ctx.fillStyle = faceColor;
  ctx.fillRect(-r, -r, r * 2, r * 2);

  // Edge outline
  ctx.strokeStyle = edgeColor;
  ctx.lineWidth = 2 / scaleX;
  ctx.strokeRect(-r + 1, -r + 1, r * 2 - 2, r * 2 - 2);

  if (!isBackFace) {
    // Shine spots
    ctx.fillStyle = shineColor;
    ctx.fillRect(-3, -5, 4, 6);
    ctx.fillRect(2, -3, 2, 3);
    // Shimmer highlight diagonal stripe
    const shimmerPos = (spinFrame % 4) * 3 - 6;
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(shimmerPos, -r + 1, 2, r * 2 - 2);
    ctx.globalAlpha = 1;
    // Center coin mark
    ctx.fillStyle = edgeColor;
    ctx.fillRect(-1, -1, 2, 2);
  }

  ctx.restore();
}

function drawCar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  bounce: number,
  elapsed: number,
  angle = 0,
  cx = 0,
  cy = 0,
  suspY = 0,
) {
  const VW = 48;
  const VH = 26;
  ctx.save();
  if (angle !== 0) {
    ctx.translate(cx + VW / 2, cy + VH / 2);
    ctx.rotate(angle);
    ctx.translate(-(VW / 2), -(VH / 2));
  } else {
    ctx.translate(x, y + bounce);
  }

  // Speed-based underbody glow
  ctx.save();
  const glowPulse = 0.15 + 0.08 * Math.sin(elapsed * 6);
  ctx.globalAlpha = glowPulse;
  ctx.fillStyle = "#ffcc44";
  ctx.fillRect(-2, VH - 4, VW + 4, 6);
  ctx.restore();

  // Shadow beneath
  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = "#000";
  ctx.fillRect(2, VH + 1, VW - 4, 4);
  ctx.restore();

  // Rear bumper
  ctx.fillStyle = "#606060";
  ctx.fillRect(0, 8, 4, VH - 14);
  ctx.fillStyle = "#888";
  ctx.fillRect(1, 9, 2, 1);

  // Exhaust pipe (dual)
  ctx.fillStyle = "#555";
  ctx.fillRect(0, 10, 5, 2);
  ctx.fillRect(0, 13, 5, 2);
  ctx.fillStyle = "#444";
  ctx.fillRect(0, 10, 1, 2);
  ctx.fillRect(0, 13, 1, 2);

  // Main body lower
  ctx.fillStyle = "#e8c04a";
  ctx.fillRect(4, 6, VW - 8, VH - 10);
  // Body shading bottom
  ctx.fillStyle = "#c8a030";
  ctx.fillRect(4, VH - 8, VW - 8, 4);

  // Wheel arches
  ctx.fillStyle = "#b89028";
  ctx.fillRect(5, VH - 10, 12, 4);
  ctx.fillRect(VW - 17, VH - 10, 12, 4);

  // Door panel lines
  ctx.fillStyle = "#c8a030";
  ctx.fillRect(18, 6, 1, VH - 12);
  ctx.fillRect(28, 6, 1, VH - 12);
  // Horizontal door crease
  ctx.fillStyle = "#d4aa38";
  ctx.fillRect(4, 12, VW - 8, 1);

  // Body highlight (top edge)
  ctx.fillStyle = "#f8d870";
  ctx.fillRect(4, 6, VW - 8, 2);

  // Cab / windows area
  ctx.fillStyle = "#2a3a4a";
  ctx.fillRect(10, 0, VW - 22, 10);
  // Window glass — front
  ctx.fillStyle = "#3ab8e0";
  ctx.fillRect(24, 1, VW - 34, 7);
  // Window glass — rear
  ctx.fillStyle = "#3ab8e0";
  ctx.fillRect(11, 1, 11, 7);
  // Window tint overlay
  ctx.fillStyle = "rgba(0,40,80,0.35)";
  ctx.fillRect(11, 1, VW - 23, 7);
  // Window glare highlights
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  ctx.fillRect(12, 1, 4, 2);
  ctx.fillRect(25, 1, 5, 2);
  // Pillar between windows
  ctx.fillStyle = "#2a3a4a";
  ctx.fillRect(22, 1, 2, 7);
  // Roof
  ctx.fillStyle = "#1e2e3e";
  ctx.fillRect(10, -1, VW - 22, 2);
  // Roof antenna
  ctx.fillStyle = "#888";
  ctx.fillRect(20, -5, 1, 4);
  ctx.fillStyle = "#aaa";
  ctx.fillRect(20, -6, 2, 1);

  // Hood
  ctx.fillStyle = "#e0b840";
  ctx.fillRect(VW - 14, 4, 10, 6);
  // Hood crease
  ctx.fillStyle = "#c8a030";
  ctx.fillRect(VW - 13, 5, 8, 1);
  // Hood scoop
  ctx.fillStyle = "#b89028";
  ctx.fillRect(VW - 12, 2, 6, 4);
  ctx.fillStyle = "#1a1a1a";
  ctx.fillRect(VW - 11, 3, 4, 2);

  // Front bumper
  ctx.fillStyle = "#707070";
  ctx.fillRect(VW - 4, 8, 4, VH - 14);
  ctx.fillStyle = "#999";
  ctx.fillRect(VW - 3, 9, 2, 1);

  // Headlight housing
  ctx.fillStyle = "#333";
  ctx.fillRect(VW - 6, 6, 6, 5);
  ctx.fillStyle = "#ffffd0";
  ctx.fillRect(VW - 5, 7, 4, 3);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(VW - 5, 7, 2, 1);

  // Headlight beam (animated cone)
  ctx.save();
  const beamA = 0.22 + 0.06 * Math.sin(elapsed * 4);
  ctx.globalAlpha = beamA;
  ctx.fillStyle = "#ffffcc";
  ctx.beginPath();
  ctx.moveTo(VW, 8);
  ctx.lineTo(VW + 22, 2);
  ctx.lineTo(VW + 22, 16);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Tail lights (glowing red)
  ctx.fillStyle = "#cc0000";
  ctx.fillRect(0, 7, 4, 4);
  ctx.save();
  ctx.globalAlpha = 0.3 + 0.2 * Math.sin(elapsed * 6);
  ctx.fillStyle = "#ff2222";
  ctx.fillRect(-4, 5, 6, 8);
  ctx.restore();

  // Rear spoiler
  ctx.fillStyle = "#b09020";
  ctx.fillRect(3, -4, VW - 22, 2); // blade
  ctx.fillStyle = "#c8a830";
  ctx.fillRect(4, -2, 2, 5); // left strut
  ctx.fillRect(VW - 23, -2, 2, 5); // right strut

  const wf = Math.floor(elapsed * 20) % 2;
  const wheelY = VH - 10 + suspY;

  // Wheel wells (dark inset)
  ctx.fillStyle = "#111";
  ctx.fillRect(4, wheelY, 14, 10);
  ctx.fillRect(VW - 18, wheelY, 14, 10);

  // Wheel rubber
  for (let wi = 0; wi < 2; wi++) {
    const wx = wi === 0 ? 5 : VW - 17;
    const wCenterX = wx + 6;
    const wCenterY = wheelY + 5;
    // Tire
    ctx.fillStyle = "#1a1a1a";
    ctx.fillRect(wx, wheelY, 12, 10);
    // Rim
    ctx.fillStyle = "#888";
    ctx.fillRect(wx + 2, wheelY + 2, 8, 6);
    // Hub
    ctx.fillStyle = "#ccc";
    ctx.fillRect(wx + 4, wheelY + 3, 4, 4);
    ctx.fillStyle = "#aaa";
    ctx.fillRect(wx + 5, wheelY + 4, 2, 2);
    // Spokes (4 animated)
    ctx.fillStyle = "#999";
    const spokeAngle = elapsed * 8;
    for (let s = 0; s < 4; s++) {
      const sa = spokeAngle + (s / 4) * Math.PI * 2;
      const sx1 = wCenterX + Math.cos(sa) * 1;
      const sy1 = wCenterY + Math.sin(sa) * 1;
      const sx2 = wCenterX + Math.cos(sa) * 4;
      const sy2 = wCenterY + Math.sin(sa) * 4;
      ctx.fillRect(Math.round(sx1), Math.round(sy1), 1, 1);
      ctx.fillRect(Math.round(sx2), Math.round(sy2), 1, 1);
    }
    // Tread bumps
    ctx.fillStyle = "#333";
    for (let t = 0; t < 6; t++) {
      const ta = (t / 6) * Math.PI * 2 + elapsed * 8;
      const tx = wCenterX + Math.cos(ta) * 5;
      const ty = wCenterY + Math.sin(ta) * 5;
      ctx.fillRect(Math.round(tx), Math.round(ty), 1, 1);
    }
    // Brake caliper (red)
    ctx.fillStyle = "#cc2222";
    ctx.fillRect(wf === 0 ? wx + 2 : wx + 8, wheelY + 3, 2, 4);
  }

  // Exhaust flames
  ctx.save();
  const fl1 = 0.7 + 0.3 * Math.sin(elapsed * 18);
  ctx.globalAlpha = fl1;
  ctx.fillStyle = "#ff5500";
  ctx.fillRect(-8, 9, 6, 3);
  ctx.fillRect(-8, 12, 6, 3);
  ctx.globalAlpha = fl1 * 0.6;
  ctx.fillStyle = "#ffaa00";
  ctx.fillRect(-11, 10, 5, 2);
  ctx.fillRect(-11, 13, 5, 2);
  ctx.globalAlpha = fl1 * 0.3;
  ctx.fillStyle = "#ffff44";
  ctx.fillRect(-13, 10, 4, 2);
  ctx.fillRect(-13, 13, 4, 2);
  ctx.restore();

  ctx.restore();
}

function drawMotorbike(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  bounce: number,
  elapsed: number,
  angle = 0,
  cx = 0,
  cy = 0,
  suspY = 0,
) {
  const VW = 34;
  const VH = 22;
  ctx.save();
  if (angle !== 0) {
    ctx.translate(cx + VW / 2, cy + VH / 2);
    ctx.rotate(angle);
    ctx.translate(-(VW / 2), -(VH / 2));
  } else {
    ctx.translate(x, y + bounce);
  }

  // Speed glow / shadow underneath
  ctx.save();
  ctx.globalAlpha = 0.12 + 0.06 * Math.sin(elapsed * 5);
  ctx.fillStyle = "#ff6600";
  ctx.fillRect(0, VH + 1, VW, 4);
  ctx.restore();

  // ─── REAR WHEEL ────────────────────────────────────────────────
  const rWX = 1;
  const fWX = VW - 11;
  const wheelY = 12 + suspY;
  const spokeAngle = elapsed * 9;

  for (let wi = 0; wi < 2; wi++) {
    const wx = wi === 0 ? rWX : fWX;
    const wcx = wx + 5;
    const wcy = wheelY + 5;

    // Outer tire
    ctx.fillStyle = "#0e0e0e";
    ctx.fillRect(wx, wheelY, 10, 10);
    // Tire inner arc cutout (fake roundness)
    ctx.fillStyle = "#1a1a1a";
    ctx.fillRect(wx + 1, wheelY + 1, 8, 8);
    // Rim ring
    ctx.fillStyle = "#777";
    ctx.fillRect(wx + 2, wheelY + 2, 6, 6);
    // Hub center
    ctx.fillStyle = "#bbb";
    ctx.fillRect(wx + 3, wheelY + 3, 4, 4);
    ctx.fillStyle = "#999";
    ctx.fillRect(wx + 4, wheelY + 4, 2, 2);
    // 6 spokes (pixel-art)
    ctx.fillStyle = "#aaa";
    for (let s = 0; s < 6; s++) {
      const sa = spokeAngle + (s / 6) * Math.PI * 2;
      for (let r = 1; r <= 2; r++) {
        const sx = wcx + Math.cos(sa) * r;
        const sy = wcy + Math.sin(sa) * r;
        ctx.fillRect(Math.round(sx), Math.round(sy), 1, 1);
      }
    }
    // Tread dots
    ctx.fillStyle = "#444";
    for (let t = 0; t < 8; t++) {
      const ta = (t / 8) * Math.PI * 2 + elapsed * 9;
      const tx = wcx + Math.cos(ta) * 4.5;
      const ty = wcy + Math.sin(ta) * 4.5;
      ctx.fillRect(Math.round(tx), Math.round(ty), 1, 1);
    }
    // Brake disc (silver arc)
    ctx.fillStyle = "#aaa";
    ctx.fillRect(wi === 0 ? wx + 1 : wx + 7, wheelY + 3, 1, 4);
    // Caliper (red)
    ctx.fillStyle = "#cc2222";
    ctx.fillRect(wi === 0 ? wx + 1 : wx + 8, wheelY + 3, 2, 4);
  }

  // ─── CHAIN ─────────────────────────────────────────────────────
  // Animated chain links along bottom of engine
  ctx.fillStyle = "#888";
  const chainOffset = Math.floor(elapsed * 18) % 3;
  for (let ch = rWX + 5; ch < fWX + 2; ch += 3) {
    const co = (ch + chainOffset) % 3;
    ctx.fillStyle = co === 0 ? "#999" : "#666";
    ctx.fillRect(ch, 16, 2, 2);
  }
  // Sprocket (rear)
  ctx.fillStyle = "#888";
  ctx.fillRect(rWX + 5, 14, 4, 4);
  ctx.fillStyle = "#666";
  ctx.fillRect(rWX + 6, 15, 2, 2);

  // ─── EXHAUST PIPE ──────────────────────────────────────────────
  // Chrome pipe
  ctx.fillStyle = "#aaa";
  ctx.fillRect(-4, 12, 8, 3);
  ctx.fillStyle = "#ccc";
  ctx.fillRect(-4, 12, 8, 1);
  ctx.fillStyle = "#777";
  ctx.fillRect(-5, 12, 2, 4);
  // Heat shimmer rings on pipe
  ctx.fillStyle = "#999";
  ctx.fillRect(0, 11, 2, 1);
  ctx.fillRect(3, 11, 2, 1);

  // ─── ENGINE BLOCK ──────────────────────────────────────────────
  // Main engine casing (dark silver)
  ctx.fillStyle = "#4a4a4a";
  ctx.fillRect(12, 8, 10, 8);
  // Engine fins (cooling)
  ctx.fillStyle = "#666";
  for (let ef = 0; ef < 4; ef++) {
    ctx.fillRect(13, 8 + ef * 2, 8, 1);
  }
  // Engine highlight
  ctx.fillStyle = "#888";
  ctx.fillRect(13, 8, 8, 1);
  // Engine bolts
  ctx.fillStyle = "#333";
  ctx.fillRect(13, 9, 2, 2);
  ctx.fillRect(19, 9, 2, 2);
  ctx.fillRect(13, 13, 2, 2);
  ctx.fillRect(19, 13, 2, 2);

  // ─── FRAME ────────────────────────────────────────────────────
  // Main frame tubes (dark red, thick)
  ctx.fillStyle = "#cc1a1a";
  ctx.fillRect(4, 8, 22, 7);
  // Frame top tube (thinner, going from headstock to rear)
  ctx.fillStyle = "#dd2020";
  ctx.fillRect(6, 6, 20, 3);
  // Down tube
  ctx.fillStyle = "#aa1010";
  ctx.fillRect(22, 6, 4, 10);
  // Swing arm
  ctx.fillStyle = "#991010";
  ctx.fillRect(4, 11, 12, 3);
  // Frame highlight
  ctx.fillStyle = "#ff4444";
  ctx.fillRect(6, 6, 20, 1);

  // ─── FUEL TANK / FAIRING ──────────────────────────────────────
  ctx.fillStyle = "#111";
  ctx.fillRect(12, 2, 12, 7);
  // Tank highlight
  ctx.fillStyle = "#333";
  ctx.fillRect(13, 3, 10, 2);
  ctx.fillStyle = "#555";
  ctx.fillRect(14, 3, 6, 1);
  // Tank badge / stripe
  ctx.fillStyle = "#cc1a1a";
  ctx.fillRect(13, 6, 10, 2);
  ctx.fillStyle = "#ff3333";
  ctx.fillRect(13, 6, 10, 1);

  // ─── FRONT FORK / SUSPENSION ──────────────────────────────────
  // Left fork tube
  ctx.fillStyle = "#bbb";
  ctx.fillRect(24, 4, 2, 12);
  ctx.fillStyle = "#ddd";
  ctx.fillRect(24, 4, 1, 12);
  // Right fork tube
  ctx.fillStyle = "#999";
  ctx.fillRect(27, 5, 2, 11);
  // Fork brace
  ctx.fillStyle = "#aaa";
  ctx.fillRect(24, 10, 5, 2);
  // Axle nut
  ctx.fillStyle = "#ccc";
  ctx.fillRect(24, 15, 4, 2);

  // ─── HANDLEBARS ───────────────────────────────────────────────
  ctx.fillStyle = "#888";
  ctx.fillRect(20, 0, 10, 2);
  // Left grip
  ctx.fillStyle = "#222";
  ctx.fillRect(20, -1, 3, 4);
  ctx.fillStyle = "#444";
  ctx.fillRect(21, -1, 1, 4);
  // Right grip
  ctx.fillStyle = "#222";
  ctx.fillRect(27, -1, 3, 4);
  ctx.fillStyle = "#444";
  ctx.fillRect(27, -1, 1, 4);
  // Brake lever
  ctx.fillStyle = "#aaa";
  ctx.fillRect(21, 2, 5, 1);
  ctx.fillStyle = "#888";
  ctx.fillRect(22, 3, 3, 1);
  // Throttle tube
  ctx.fillStyle = "#666";
  ctx.fillRect(27, 0, 3, 2);

  // ─── WINDSHIELD ────────────────────────────────────────────────
  ctx.fillStyle = "#88ccff";
  ctx.fillRect(22, -1, 4, 4);
  ctx.fillStyle = "rgba(180,230,255,0.6)";
  ctx.fillRect(23, -1, 2, 2);
  ctx.fillStyle = "rgba(255,255,255,0.4)";
  ctx.fillRect(23, -1, 1, 1);

  // ─── HEADLIGHT ────────────────────────────────────────────────
  ctx.fillStyle = "#222";
  ctx.fillRect(28, 6, 6, 6);
  ctx.fillStyle = "#ffffd0";
  ctx.fillRect(29, 7, 4, 4);
  ctx.fillStyle = "#fff";
  ctx.fillRect(29, 7, 2, 1);
  // Headlight beam cone
  ctx.save();
  const beamAlpha = 0.18 + 0.07 * Math.sin(elapsed * 3);
  ctx.globalAlpha = beamAlpha;
  ctx.fillStyle = "#ffffcc";
  ctx.beginPath();
  ctx.moveTo(34, 9);
  ctx.lineTo(48, 3);
  ctx.lineTo(48, 16);
  ctx.closePath();
  ctx.fill();
  // Tighter inner beam
  ctx.globalAlpha = beamAlpha * 1.8;
  ctx.beginPath();
  ctx.moveTo(34, 9);
  ctx.lineTo(44, 6);
  ctx.lineTo(44, 13);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // Headlight halo
  ctx.save();
  ctx.globalAlpha = 0.3 + 0.1 * Math.sin(elapsed * 5);
  ctx.fillStyle = "#ffffaa";
  ctx.fillRect(30, 4, 8, 10);
  ctx.restore();

  // Tail light
  ctx.fillStyle = "#cc0000";
  ctx.fillRect(-2, 8, 4, 3);
  ctx.save();
  ctx.globalAlpha = 0.25 + 0.15 * Math.sin(elapsed * 7);
  ctx.fillStyle = "#ff2222";
  ctx.fillRect(-5, 6, 5, 7);
  ctx.restore();

  // ─── EXHAUST FLAMES ────────────────────────────────────────────
  ctx.save();
  const fA = 0.8 + 0.2 * Math.sin(elapsed * 22);
  ctx.globalAlpha = fA;
  ctx.fillStyle = "#ff4400";
  ctx.fillRect(-9, 12, 6, 3);
  ctx.globalAlpha = fA * 0.65;
  ctx.fillStyle = "#ff8800";
  ctx.fillRect(-12, 13, 5, 2);
  ctx.globalAlpha = fA * 0.35;
  ctx.fillStyle = "#ffcc00";
  ctx.fillRect(-14, 13, 4, 2);
  ctx.restore();

  // ─── RIDER ─────────────────────────────────────────────────────
  ctx.save();
  // Legs
  ctx.fillStyle = "#111122";
  ctx.fillRect(9, 6, 4, 6); // rear thigh
  ctx.fillRect(14, 8, 3, 4); // front shin
  ctx.fillStyle = "#1a1a30";
  ctx.fillRect(10, 11, 3, 3); // boot
  ctx.fillRect(14, 11, 3, 2);
  // Knee armor
  ctx.fillStyle = "#cc2020";
  ctx.fillRect(9, 8, 4, 2);
  ctx.fillRect(14, 9, 3, 2);
  // Torso (crouched racing position)
  ctx.fillStyle = "#111122";
  ctx.fillRect(11, -1, 8, 8); // main body
  ctx.fillStyle = "#222244";
  ctx.fillRect(12, -1, 6, 3); // upper back
  // Arm reaching for bars
  ctx.fillStyle = "#111122";
  ctx.fillRect(17, 0, 6, 3); // arm
  ctx.fillRect(22, -1, 3, 4); // glove
  // Shoulder/chest armor
  ctx.fillStyle = "#cc2020";
  ctx.fillRect(11, -1, 8, 2); // shoulder stripe
  ctx.fillRect(11, 4, 8, 2); // waist stripe
  // WHITE helmet (Stig style)
  ctx.fillStyle = "#efefef";
  ctx.fillRect(12, -8, 8, 8);
  // Helmet dome highlight
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(13, -8, 5, 2);
  // Dark visor (full face, mystery)
  ctx.fillStyle = "rgba(0,0,0,0.7)";
  ctx.fillRect(13, -5, 6, 3);
  // Visor glint
  ctx.fillStyle = "rgba(255,255,255,0.4)";
  ctx.fillRect(13, -5, 2, 1);
  // Visor edge chrome
  ctx.fillStyle = "#ccc";
  ctx.fillRect(13, -5, 1, 3);
  ctx.fillRect(18, -5, 1, 3);
  // Helmet chin guard
  ctx.fillStyle = "#ddd";
  ctx.fillRect(13, -3, 6, 2);
  // Helmet air vents
  ctx.fillStyle = "#ccc";
  ctx.fillRect(14, -8, 2, 1);
  ctx.fillRect(17, -8, 2, 1);
  ctx.restore();

  ctx.restore();
}

const PAINT_COLORS: Record<string, string> = {
  default: "transparent",
  blue: "rgba(48,128,232,0.35)",
  green: "rgba(48,200,96,0.35)",
  yellow: "rgba(232,192,48,0.35)",
  purple: "rgba(144,48,232,0.35)",
};

function drawVehicle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  bounce: number,
  vConfig: VehicleConfig,
  elapsed: number,
  angle = 0,
  cx = 0,
  cy = 0,
  suspY = 0,
  paintColor = "default",
  decal = "none",
) {
  if (vConfig.type === "motorbike") {
    drawMotorbike(ctx, x, y, bounce, elapsed, angle, cx, cy, suspY);
  } else {
    drawCar(ctx, x, y, bounce, elapsed, angle, cx, cy, suspY);
  }
  // Apply paint color tint overlay
  if (paintColor !== "default" && PAINT_COLORS[paintColor]) {
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = PAINT_COLORS[paintColor];
    ctx.fillRect(
      Math.round(x),
      Math.round(y + bounce + Math.round(vConfig.h * 0.3)),
      vConfig.w,
      Math.round(vConfig.h * 0.7),
    );
    ctx.restore();
  }
  // Apply decal overlay
  if (decal !== "none") {
    ctx.save();
    ctx.globalAlpha = 0.85;
    const midX = Math.round(x + vConfig.w / 2);
    const midY = Math.round(y + bounce + vConfig.h / 2);
    if (decal === "flames") {
      ctx.fillStyle = "#ff6600";
      // Small flame shapes at front
      for (let i = 0; i < 3; i++) {
        const fx = x + vConfig.w - 6 - i * 6;
        const fy = y + bounce + 2;
        ctx.beginPath();
        ctx.moveTo(Math.round(fx), Math.round(fy + 8));
        ctx.quadraticCurveTo(
          Math.round(fx - 3),
          Math.round(fy + 3),
          Math.round(fx),
          Math.round(fy),
        );
        ctx.quadraticCurveTo(
          Math.round(fx + 3),
          Math.round(fy + 3),
          Math.round(fx + 4),
          Math.round(fy + 8),
        );
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#ffcc00";
        ctx.beginPath();
        ctx.arc(Math.round(fx + 1), Math.round(fy + 4), 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ff6600";
      }
    } else if (decal === "stars") {
      ctx.fillStyle = "#ffff44";
      const starPositions = [
        [midX - 8, midY],
        [midX, midY - 4],
        [midX + 8, midY],
      ];
      for (const [sx, sy] of starPositions) {
        for (let a = 0; a < 5; a++) {
          const ang = (a / 5) * Math.PI * 2 - Math.PI / 2;
          const ang2 = ang + Math.PI / 5;
          ctx.beginPath();
          ctx.moveTo(
            Math.round(sx + Math.cos(ang) * 4),
            Math.round(sy + Math.sin(ang) * 4),
          );
          ctx.lineTo(
            Math.round(sx + Math.cos(ang2) * 2),
            Math.round(sy + Math.sin(ang2) * 2),
          );
        }
        ctx.fillRect(Math.round(sx - 1), Math.round(sy - 1), 3, 3);
      }
    } else if (decal === "stripes") {
      ctx.fillStyle = "rgba(255,255,255,0.5)";
      ctx.fillRect(
        Math.round(x + vConfig.w * 0.3),
        Math.round(y + bounce + 2),
        4,
        vConfig.h - 4,
      );
      ctx.fillRect(
        Math.round(x + vConfig.w * 0.5),
        Math.round(y + bounce + 2),
        4,
        vConfig.h - 4,
      );
      ctx.fillRect(
        Math.round(x + vConfig.w * 0.7),
        Math.round(y + bounce + 2),
        4,
        vConfig.h - 4,
      );
    }
    ctx.restore();
  }
}

// Cloud puff colors per theme for floating effect

function drawTrack(
  ctx: CanvasRenderingContext2D,
  seg: Segment,
  canvasH: number,
  theme: ThemeId,
  elapsed = 0,
) {
  if (seg.type === "gap") return;
  const PLAT_H = 22;
  const trackH = PLAT_H;
  const colors = trackColor(theme, seg.type);

  // ── Elliptical drop shadow beneath the top surface ──
  ctx.save();
  ctx.globalAlpha = 0.45;
  ctx.fillStyle = "#000000";
  ctx.beginPath();
  ctx.ellipse(
    Math.round(seg.x + seg.w / 2),
    Math.round(seg.y + 10),
    Math.round(seg.w * 0.52),
    8,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.restore();

  // ── Solid body fill ──
  ctx.fillStyle = colors.fill;
  ctx.fillRect(
    Math.round(seg.x),
    Math.round(seg.y),
    Math.round(seg.w),
    Math.round(trackH),
  );

  // Platform shadow for floating effect
  const shadowGrad = ctx.createLinearGradient(
    0,
    Math.round(seg.y) + trackH,
    0,
    Math.round(seg.y) + trackH + 18,
  );
  shadowGrad.addColorStop(0, "rgba(0,0,0,0.28)");
  shadowGrad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = shadowGrad;
  ctx.fillRect(
    Math.round(seg.x),
    Math.round(seg.y) + trackH,
    Math.round(seg.w),
    18,
  );

  // ── Thick dark outline on ALL sides ──
  ctx.strokeStyle = colors.outline;
  ctx.lineWidth = 4;
  ctx.strokeRect(
    Math.round(seg.x) + 2,
    Math.round(seg.y) + 2,
    Math.round(seg.w) - 4,
    Math.round(trackH) - 4,
  );

  // ── BRIGHT driveable top stripe (the key visual signal) ──
  if (seg.type !== "boost") {
    // Full-width bright stripe — the unmistakable driveable surface
    ctx.fillStyle = colors.stripe;
    ctx.fillRect(Math.round(seg.x), Math.round(seg.y), Math.round(seg.w), 5);
    // Slightly dimmer second stripe for depth
    ctx.fillStyle = colors.top;
    ctx.fillRect(
      Math.round(seg.x),
      Math.round(seg.y + 5),
      Math.round(seg.w),
      3,
    );
    // ── Top edge glow highlight (floating platform rim light) ──
    ctx.save();
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = colors.stripe;
    ctx.fillRect(
      Math.round(seg.x + 2),
      Math.round(seg.y),
      Math.round(seg.w - 4),
      2,
    );
    ctx.restore();
  }

  // ── Bottom dark edge strip ──
  const bottomEdge =
    theme === "desert"
      ? "#1a0800"
      : theme === "storm"
        ? "#020208"
        : theme === "space"
          ? "#06000e"
          : "#080e00";
  ctx.fillStyle = bottomEdge;
  ctx.fillRect(
    Math.round(seg.x),
    Math.round(seg.y + trackH - 4),
    Math.round(seg.w),
    4,
  );

  // Ice patch overlay
  if (seg.icePatch && seg.type === "flat") {
    ctx.save();
    ctx.globalAlpha = 0.55;
    const iceGrad = ctx.createLinearGradient(
      Math.round(seg.x),
      Math.round(seg.y),
      Math.round(seg.x),
      Math.round(seg.y + 8),
    );
    iceGrad.addColorStop(0, "rgba(200,240,255,0.9)");
    iceGrad.addColorStop(1, "rgba(140,210,255,0.4)");
    ctx.fillStyle = iceGrad;
    // Cover ~60% of the segment width, centered
    const patchW = seg.w * 0.6;
    const patchX = seg.x + seg.w * 0.2;
    ctx.fillRect(Math.round(patchX), Math.round(seg.y), Math.round(patchW), 8);
    // Gloss highlight
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(
      Math.round(patchX + 4),
      Math.round(seg.y + 1),
      Math.round(patchW * 0.4),
      2,
    );
    ctx.restore();
  }

  // Phasing platform flicker overlay
  if (seg.phasing) {
    const cycle = (elapsed % 3) / 3; // 3-second cycle, synced with collision
    const phasedOut = cycle > 0.6; // 40% visible, 60% phased
    const warningFlicker = cycle > 0.5 && cycle <= 0.6; // flicker warning
    if (phasedOut) {
      // Platform is phased out -- draw as ghost outline only
      ctx.save();
      ctx.globalAlpha = 0.15;
      ctx.fillStyle = "#cc88ff";
      ctx.fillRect(
        Math.round(seg.x),
        Math.round(seg.y),
        Math.round(seg.w),
        canvasH - seg.y,
      );
      ctx.strokeStyle = "#cc88ff";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.strokeRect(
        Math.round(seg.x),
        Math.round(seg.y),
        Math.round(seg.w),
        3,
      );
      ctx.setLineDash([]);
      ctx.restore();
    } else if (warningFlicker) {
      // Warning flicker before phase-out
      const flk = Math.sin(elapsed * 12.5);
      ctx.save();
      ctx.globalAlpha = 0.4 + Math.abs(flk) * 0.4;
      ctx.fillStyle = "#ff88ff";
      ctx.fillRect(Math.round(seg.x), Math.round(seg.y), Math.round(seg.w), 6);
      ctx.restore();
    }
    // Purple cosmic edge glow on phasing platforms
    ctx.save();
    ctx.globalAlpha = phasedOut ? 0.15 : 0.45;
    ctx.fillStyle = "#a060ff";
    ctx.fillRect(Math.round(seg.x), Math.round(seg.y), Math.round(seg.w), 3);
    ctx.restore();
  }

  if (seg.type === "boost") {
    ctx.save();
    ctx.globalAlpha = 0.3 + 0.2 * Math.sin(_frameNow / 150);
    ctx.fillStyle = "#00e8ff";
    ctx.fillRect(
      Math.round(seg.x),
      Math.round(seg.y) - 4,
      Math.round(seg.w),
      4,
    );
    ctx.restore();
    ctx.fillStyle = "#ffff00";
    for (let bx = seg.x + 10; bx < seg.x + seg.w - 10; bx += 30) {
      ctx.fillRect(Math.round(bx), Math.round(seg.y + 8), 4, 10);
      ctx.fillRect(Math.round(bx) + 6, Math.round(seg.y + 14), 4, 8);
    }
  }
}

function drawPlatform(
  ctx: CanvasRenderingContext2D,
  p: MovingPlatform,
  theme: ThemeId = "sky",
) {
  // Bob animation: gentle 3px oscillation
  const bob = Math.sin(_frameNow / 2000 + p.x / 80) * 3;

  // Zone-specific platform colors with strong contrast
  type PlatColors = {
    fill: string;
    top: string;
    outline: string;
    shadow: string;
    detail: string;
  };
  const colors: PlatColors = (() => {
    if (theme === "desert")
      return {
        fill: "#6a3a10",
        top: "#ffe066",
        outline: "#1a0800",
        shadow: "rgba(0,0,0,0.7)",
        detail: "#a06030",
      };
    if (theme === "storm")
      return {
        fill: "#28384e",
        top: "#4a6888",
        outline: "#050510",
        shadow: "rgba(0,0,25,0.8)",
        detail: "#1a2a40",
      };
    if (theme === "space")
      return {
        fill: "#2e1a44",
        top: "#8855dd",
        outline: "#0a0018",
        shadow: "rgba(8,0,28,0.8)",
        detail: "#5535aa",
      };
    if (theme === "ice")
      return {
        fill: "#b0d8f0",
        top: "#e0f8ff",
        outline: "#204060",
        shadow: "rgba(0,30,60,0.7)",
        detail: "#7ab8e0",
      };
    if (theme === "alien")
      return {
        fill: "#081c10",
        top: "#00ff80",
        outline: "#001408",
        shadow: "rgba(0,255,100,0.2)",
        detail: "#00cc60",
      };
    if (theme === "mirror")
      return {
        fill: "#2a2e38",
        top: "#c0d0e0",
        outline: "#080c14",
        shadow: "rgba(200,220,255,0.15)",
        detail: "#404858",
      };
    if (theme === "beyond")
      return {
        fill: "#0a0518",
        top: "#9040ff",
        outline: "#04000e",
        shadow: "rgba(100,0,200,0.3)",
        detail: "#200840",
      };
    if (theme === "olympus")
      return {
        fill: "#d0c070",
        top: "#fff8b0",
        outline: "#504000",
        shadow: "rgba(80,60,0,0.7)",
        detail: "#a08040",
      };
    if (theme === "dreaming")
      return {
        fill: "#6020c0",
        top: "#e060ff",
        outline: "#1a0050",
        shadow: "rgba(100,0,200,0.6)",
        detail: "#4010a0",
      };
    // Sky: lush green grass top, brown body
    return {
      fill: "#4e8c30",
      top: "#6ee840",
      outline: "#082000",
      shadow: "rgba(0,18,0,0.7)",
      detail: "#2a6015",
    };
  })();

  const drawY = p.y + bob;

  // ── Clean drop shadow beneath platform (no cloud puffs) ──
  ctx.save();
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = "rgba(0,0,0,1)";
  ctx.beginPath();
  ctx.ellipse(
    Math.round(p.x + p.w / 2),
    Math.round(drawY + p.h + 10),
    Math.round(p.w * 0.52),
    6,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fill();
  ctx.restore();

  // Platform body with gradient (lighter top, darker bottom)
  const platGrad = ctx.createLinearGradient(
    0,
    Math.round(drawY),
    0,
    Math.round(drawY + p.h),
  );
  platGrad.addColorStop(0, colors.fill);
  platGrad.addColorStop(0.4, colors.fill);
  platGrad.addColorStop(1, colors.detail);
  ctx.fillStyle = platGrad;
  ctx.fillRect(
    Math.round(p.x),
    Math.round(drawY),
    Math.round(p.w),
    Math.round(p.h),
  );

  // Strong contrasting outline (3px)
  ctx.strokeStyle = colors.outline;
  ctx.lineWidth = 3;
  ctx.strokeRect(
    Math.round(p.x) + 1,
    Math.round(drawY) + 1,
    Math.round(p.w) - 2,
    Math.round(p.h) - 2,
  );

  // Top highlight strip (bright rim light for floating effect)
  ctx.fillStyle = colors.top;
  ctx.fillRect(Math.round(p.x + 2), Math.round(drawY), Math.round(p.w - 4), 4);
  // Extra glow line on top edge
  ctx.save();
  ctx.globalAlpha = 0.8;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(Math.round(p.x + 4), Math.round(drawY), Math.round(p.w - 8), 1);
  ctx.restore();

  // Bottom dark strip
  ctx.fillStyle = colors.detail;
  ctx.fillRect(
    Math.round(p.x + 1),
    Math.round(drawY + p.h - 3),
    Math.round(p.w - 2),
    3,
  );

  // Zone-specific texture detail
  if (theme === "sky") {
    // Grass blades on top
    ctx.fillStyle = "#8fff50";
    for (let tx = p.x + 4; tx < p.x + p.w - 3; tx += 7) {
      ctx.fillRect(Math.round(tx), Math.round(drawY - 2), 1, 3);
      ctx.fillRect(Math.round(tx + 3), Math.round(drawY - 1), 1, 2);
    }
  } else if (theme === "desert") {
    // Crack lines
    ctx.fillStyle = "#7a4820";
    for (let tx = p.x + 8; tx < p.x + p.w - 6; tx += 18) {
      ctx.fillRect(Math.round(tx), Math.round(drawY + 2), 6, 1);
      ctx.fillRect(Math.round(tx + 3), Math.round(drawY + 2), 1, 3);
    }
  } else if (theme === "storm") {
    // Rivet dots
    ctx.fillStyle = "#6688aa";
    for (let tx = p.x + 6; tx < p.x + p.w - 4; tx += 16) {
      ctx.beginPath();
      ctx.arc(Math.round(tx), Math.round(drawY + p.h / 2), 2, 0, Math.PI * 2);
      ctx.fill();
    }
    // Puddle shimmer
    ctx.fillStyle = "rgba(100,160,220,0.35)";
    ctx.fillRect(
      Math.round(p.x + 4),
      Math.round(drawY + 2),
      Math.round(p.w * 0.4),
      2,
    );
  } else if (theme === "space") {
    // Crater marks
    ctx.fillStyle = "#1a0a2a";
    for (let tx = p.x + 8; tx < p.x + p.w - 6; tx += 20) {
      ctx.beginPath();
      ctx.arc(Math.round(tx), Math.round(drawY + 5), 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(Math.round(tx + 10), Math.round(drawY + 3), 2, 0, Math.PI * 2);
      ctx.fill();
    }
    // Glowing purple edge
    ctx.strokeStyle = "rgba(160,80,255,0.5)";
    ctx.lineWidth = 1;
    ctx.strokeRect(
      Math.round(p.x + 2),
      Math.round(drawY + 1),
      Math.round(p.w - 4),
      Math.round(p.h - 2),
    );
  } else if (theme === "ice") {
    // Cracked ice diagonal lines
    ctx.strokeStyle = "rgba(255,255,255,0.6)";
    ctx.lineWidth = 1;
    for (let tx = p.x + 6; tx < p.x + p.w - 4; tx += 18) {
      ctx.beginPath();
      ctx.moveTo(Math.round(tx), Math.round(drawY + 2));
      ctx.lineTo(Math.round(tx + 8), Math.round(drawY + p.h - 2));
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(Math.round(tx + 5), Math.round(drawY + 2));
      ctx.lineTo(Math.round(tx + 2), Math.round(drawY + p.h - 2));
      ctx.stroke();
    }
    // Ice shimmer on top
    ctx.fillStyle = "rgba(200,240,255,0.4)";
    ctx.fillRect(
      Math.round(p.x + 2),
      Math.round(drawY),
      Math.round(p.w * 0.35),
      2,
    );
  } else if (theme === "beyond") {
    // Cosmic void edge
    ctx.strokeStyle = "rgba(150,60,255,0.7)";
    ctx.lineWidth = 2;
    ctx.strokeRect(
      Math.round(p.x + 1),
      Math.round(drawY + 1),
      Math.round(p.w - 2),
      Math.round(p.h - 2),
    );
    // Void star dots
    ctx.fillStyle = "rgba(200,150,255,0.8)";
    for (let tx = p.x + 10; tx < p.x + p.w - 8; tx += 15) {
      ctx.fillRect(Math.round(tx), Math.round(drawY + p.h / 2), 2, 2);
    }
    // Void crack lines
    ctx.strokeStyle = "rgba(150,0,255,0.4)";
    ctx.lineWidth = 1;
    for (let ci = 0; ci < 3; ci++) {
      const cx = p.x + (p.w / 3) * ci + 8;
      ctx.beginPath();
      ctx.moveTo(Math.round(cx), Math.round(drawY));
      ctx.lineTo(Math.round(cx + 4), Math.round(drawY + 3));
      ctx.lineTo(Math.round(cx + 2), Math.round(drawY + 6));
      ctx.lineTo(Math.round(cx + 6), Math.round(drawY + p.h - 2));
      ctx.stroke();
    }
  } else if (theme === "olympus") {
    // Golden marble tile lines
    ctx.fillStyle = "rgba(255,220,100,0.3)";
    for (let tx = p.x + 4; tx < p.x + p.w - 2; tx += 14) {
      ctx.fillRect(
        Math.round(tx),
        Math.round(drawY + 2),
        1,
        Math.round(p.h - 4),
      );
    }
  } else if (theme === "dreaming") {
    // Glowing rune marks
    ctx.fillStyle = "rgba(255,100,255,0.5)";
    for (let tx = p.x + 6; tx < p.x + p.w - 4; tx += 20) {
      const rx = Math.round(tx);
      const ry = Math.round(drawY + p.h / 2);
      ctx.fillRect(rx - 2, ry, 4, 1);
      ctx.fillRect(rx, ry - 2, 1, 4);
    }
  } else if (theme === "alien") {
    // Circuit trace lines with dots
    ctx.strokeStyle = "rgba(0,255,100,0.4)";
    ctx.lineWidth = 1;
    const lineY1 = Math.round(drawY + p.h / 3);
    const lineY2 = Math.round(drawY + (p.h * 2) / 3);
    ctx.beginPath();
    ctx.moveTo(Math.round(p.x + 2), lineY1);
    ctx.lineTo(Math.round(p.x + p.w - 2), lineY1);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(Math.round(p.x + 2), lineY2);
    ctx.lineTo(Math.round(p.x + p.w - 2), lineY2);
    ctx.stroke();
    ctx.fillStyle = "rgba(0,255,100,0.6)";
    for (let tx = p.x + 6; tx < p.x + p.w - 4; tx += 15) {
      ctx.fillRect(Math.round(tx), lineY1 - 1, 3, 3);
      ctx.fillRect(Math.round(tx + 7), lineY2 - 1, 3, 3);
    }
  } else if (theme === "mirror") {
    // Diagonal reflection shimmer band
    ctx.save();
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = "rgba(255,255,255,1)";
    ctx.beginPath();
    ctx.moveTo(Math.round(p.x), Math.round(drawY));
    ctx.lineTo(Math.round(p.x + p.w * 0.4), Math.round(drawY));
    ctx.lineTo(Math.round(p.x + p.w), Math.round(drawY + p.h));
    ctx.lineTo(Math.round(p.x + p.w * 0.6), Math.round(drawY + p.h));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawParticles(ctx: CanvasRenderingContext2D, particles: Particle[]) {
  for (const p of particles) {
    ctx.save();
    const alpha = Math.max(0, p.life / p.maxLife);
    const size = Math.max(1, p.size * (p.life / p.maxLife));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    if (p.glow) {
      ctx.shadowBlur = 8;
      ctx.shadowColor = p.color;
    }
    if (p.additive) {
      ctx.globalCompositeOperation = "lighter";
    }
    ctx.fillRect(
      Math.round(p.x - size / 2),
      Math.round(p.y - size / 2),
      size,
      size,
    );
    ctx.restore();
  }
  ctx.shadowBlur = 0;
  ctx.globalCompositeOperation = "source-over";
}

function drawHUD(
  ctx: CanvasRenderingContext2D,
  score: number,
  best: number,
  canvasW: number,
  canvasH: number,
  boosting: boolean,
  shieldActive: boolean,
  slowmoTimer: number,
  doubleJumpPowerActive: boolean,
  coinCount: number,
  savedCoins: number,
  comboMultiplier: number,
  lastCoinTime: number,
  comboFlashAlpha: number,
  theme: ThemeId = "sky",
  elapsed = 0,
  comboPulseScale = 1.0,
  gravityMult = 1.0,
  isHardMode = false,
  speedPulseActive = false,
  turboDashCooldown = 0,
  turboDashActive = 0,
) {
  const accent = zoneAccentColor(theme);
  ctx.font = "bold 18px 'JetBrains Mono', monospace";
  ctx.textBaseline = "top";
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fillRect(8, 8, 140, 28);
  ctx.fillStyle = accent;
  const scorePrefix = isHardMode ? "[H] " : "";
  ctx.fillText(`${scorePrefix}${String(score).padStart(5, "0")}`, 14, 13);

  // Survival timer (prominent, with glow)
  const mins = Math.floor(elapsed / 60);
  const secs = Math.floor(elapsed % 60);
  const timeStr = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(8, 42, 100, 26);
  ctx.save();
  ctx.shadowColor = accent;
  ctx.shadowBlur = 8;
  ctx.fillStyle = accent;
  ctx.font = "bold 16px 'JetBrains Mono', monospace";
  ctx.fillText(`⏱ ${timeStr}`, 14, 47);
  ctx.restore();
  ctx.font = "bold 18px 'JetBrains Mono', monospace";

  // Combo badge (30% larger with scale pulse)
  if (comboMultiplier > 1.0) {
    const comboX = 200;
    const comboH = 36;
    ctx.save();
    // Scale from center of combo badge
    const comboCx = comboX + 52;
    const comboCy = 8 + comboH / 2;
    ctx.translate(comboCx, comboCy);
    ctx.scale(comboPulseScale, comboPulseScale);
    ctx.translate(-comboCx, -comboCy);
    ctx.fillStyle = "rgba(0,0,0,0.7)";
    ctx.fillRect(comboX, 8, 104, comboH);
    // Combo bar fill in zone accent
    ctx.fillStyle = accent;
    ctx.globalAlpha = 0.18;
    ctx.fillRect(
      comboX + 1,
      9,
      Math.round(102 * Math.min(1, (comboMultiplier - 1) / 2)),
      comboH - 2,
    );
    ctx.globalAlpha = 1;
    const flashColor =
      comboFlashAlpha > 0
        ? `rgba(255,220,0,${0.5 + comboFlashAlpha * 0.5})`
        : accent;
    ctx.fillStyle = flashColor;
    ctx.font = "bold 21px 'JetBrains Mono', monospace";
    ctx.fillText(`x${comboMultiplier.toFixed(1)}`, comboX + 8, 12);
    // Combo drain bar: depletes over 5 seconds since last coin
    const comboBarW = 102;
    const drainFrac = Math.max(0, 1 - (elapsed - lastCoinTime) / 5);
    ctx.globalAlpha = 0.6;
    ctx.fillStyle = accent;
    ctx.fillRect(
      comboX + 1,
      9 + comboH - 5,
      Math.round(comboBarW * drainFrac),
      4,
    );
    ctx.globalAlpha = 1;
    ctx.restore();
    ctx.font = "bold 18px 'JetBrains Mono', monospace";
  }

  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fillRect(canvasW - 168, 8, 160, 28);
  ctx.fillStyle = "#ffcc00";
  ctx.fillText(`BEST:  ${String(best).padStart(5, "0")}`, canvasW - 162, 13);

  // Hard mode badge
  if (isHardMode) {
    ctx.save();
    ctx.fillStyle = "rgba(180,0,0,0.75)";
    const hmX = Math.round(canvasW / 2 - 40);
    ctx.fillRect(hmX, 8, 80, 26);
    ctx.fillStyle = "#ff4444";
    ctx.font = "bold 12px 'JetBrains Mono', monospace";
    ctx.fillText("⚡ HARD", hmX + 6, 19);
    ctx.restore();
  }
  // Speed pulse indicator - placed below hard mode badge to avoid overlap
  if (speedPulseActive) {
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = "rgba(0,40,80,0.85)";
    const sbX = Math.round(canvasW / 2 - 55);
    const sbY = isHardMode ? 40 : 8;
    ctx.fillRect(sbX, sbY, 110, 22);
    ctx.fillStyle = "#00e8ff";
    ctx.font = "bold 11px 'JetBrains Mono', monospace";
    ctx.fillText("▶▶ SPEED BURST", sbX + 4, sbY + 15);
    ctx.restore();
  }
  // Coins HUD
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  ctx.fillRect(canvasW - 168, 42, 160, 48);
  ctx.fillStyle = "#FFD700";
  ctx.font = "bold 15px 'JetBrains Mono', monospace";
  ctx.fillText(`\uD83E\uDE99 ${coinCount}`, canvasW - 162, 47);
  ctx.fillStyle = "#aaa";
  ctx.font = "12px 'JetBrains Mono', monospace";
  ctx.fillText(`Total: ${savedCoins}`, canvasW - 162, 68);
  ctx.font = "bold 18px 'JetBrains Mono', monospace";

  // Dreaming zone gravity indicator - placed further down to clear power-up icons
  if (theme === "dreaming") {
    const gravBarX = canvasW - 168;
    const gravBarY =
      96 +
      (shieldActive ? 34 : 0) +
      (slowmoTimer > 0 ? 34 : 0) +
      (doubleJumpPowerActive ? 34 : 0) +
      4;
    const gravBarW = 160;
    const gravBarH = 22;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(gravBarX, gravBarY, gravBarW, gravBarH);
    ctx.font = "bold 10px 'JetBrains Mono', monospace";
    ctx.fillStyle = "#cc88ff";
    ctx.fillText("GRAVITY", gravBarX + 4, gravBarY + 4);
    // Bar fill: 0.5=low (blue), 1.0=mid (white), 1.5=high (red)
    const gravT = clamp01((gravityMult - 0.5) / 1.0); // 0..1
    const barFillW = Math.round((gravBarW - 60) * gravT);
    const r = Math.round(gravT * 200);
    const b = Math.round((1 - gravT) * 200);
    ctx.fillStyle = `rgb(${r},100,${b})`;
    ctx.fillRect(gravBarX + 58, gravBarY + 4, barFillW, gravBarH - 8);
    ctx.strokeStyle = "#8844aa";
    ctx.lineWidth = 1;
    ctx.strokeRect(gravBarX + 58, gravBarY + 4, gravBarW - 62, gravBarH - 8);
    ctx.font = "bold 18px 'JetBrains Mono', monospace";
  }

  if (boosting) {
    ctx.save();
    ctx.globalAlpha = 0.8 + 0.2 * Math.sin(_frameNow / 80);
    const boostY = isHardMode ? 40 : speedPulseActive ? 36 : 8;
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(canvasW / 2 - 55, boostY, 110, 24);
    ctx.fillStyle = "#00e8ff";
    ctx.textAlign = "center";
    ctx.fillText("⚡ BOOST ⚡", canvasW / 2, boostY + 5);
    ctx.textAlign = "left";
    ctx.restore();
  }

  // Power-up icons: stacked vertically on RIGHT side, below coins HUD
  const iconSize = 22;
  const SLOWMO_MAX = 5; // seconds, matches pickup value
  const icons = [
    {
      active: shieldActive,
      label: "S",
      color: "#00ccff",
      extra: "SHIELD",
      bar: 0,
    },
    {
      active: slowmoTimer > 0,
      label: "T",
      color: "#ffcc00",
      extra: `${Math.ceil(slowmoTimer)}s`,
      bar: slowmoTimer / SLOWMO_MAX,
    },
    {
      active: doubleJumpPowerActive,
      label: "J",
      color: "#44ff88",
      extra: "2xJUMP",
      bar: 0,
    },
  ];
  const ixRight = canvasW - 168; // align with coins HUD on right
  let iyRight = 96; // start below coins HUD (42+48+6)
  for (const ic of icons) {
    if (!ic.active) continue;
    const slabW = 160;
    ctx.fillStyle = "rgba(0,0,0,0.6)";
    ctx.fillRect(ixRight, iyRight, slabW, iconSize + 4);
    ctx.fillStyle = ic.color;
    ctx.fillRect(ixRight + 2, iyRight + 2, iconSize, iconSize);
    const pulseAlpha = 0.5 + 0.5 * Math.sin(_frameNow / 180);
    ctx.strokeStyle = ic.color;
    ctx.lineWidth = 1.5;
    ctx.globalAlpha = pulseAlpha;
    ctx.strokeRect(ixRight + 1, iyRight + 1, iconSize + 2, iconSize + 2);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#000";
    ctx.font = "bold 11px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(
      ic.label,
      ixRight + 2 + iconSize / 2,
      iyRight + 2 + iconSize / 2,
    );
    ctx.fillStyle = ic.color;
    ctx.font = "bold 10px monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(ic.extra, ixRight + iconSize + 8, iyRight + 2 + iconSize / 2);
    // Drain bar
    if (ic.bar > 0) {
      ctx.fillStyle = "rgba(0,0,0,0.4)";
      ctx.fillRect(ixRight + 2, iyRight + iconSize + 2, slabW - 4, 3);
      ctx.fillStyle = ic.color;
      ctx.fillRect(
        ixRight + 2,
        iyRight + iconSize + 2,
        Math.round((slabW - 4) * ic.bar),
        3,
      );
    }
    iyRight += iconSize + 8;
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  // ===== TURBO DASH DEDICATED HUD =====
  // sentinel: -1 = upgrade not purchased
  if (turboDashCooldown >= 0) {
    const tdX = 14;
    const tdY = Math.max(canvasH - 60, canvasH * 0.88);
    const tdW = 160;
    const tdH = 44;
    const isActive = turboDashActive > 0;
    const isReady = turboDashCooldown <= 0 && !isActive;
    const pulseT = 0.7 + 0.3 * Math.sin(_frameNow / 120);

    ctx.save();
    ctx.globalAlpha = isActive ? 0.95 : 0.82;
    ctx.fillStyle = isActive
      ? "rgba(255,100,0,0.18)"
      : isReady
        ? "rgba(0,220,255,0.12)"
        : "rgba(0,0,0,0.65)";
    ctx.strokeStyle = isActive ? "#ff6600" : isReady ? "#00e8ff" : "#335566";
    ctx.lineWidth = isReady ? 1.5 : 1;
    ctx.fillRect(tdX, tdY, tdW, tdH);
    ctx.strokeRect(tdX, tdY, tdW, tdH);

    if (isReady) {
      ctx.globalAlpha = 0.4 * pulseT;
      ctx.strokeStyle = "#00e8ff";
      ctx.lineWidth = 3;
      ctx.strokeRect(tdX - 2, tdY - 2, tdW + 4, tdH + 4);
    }
    if (isActive) {
      ctx.globalAlpha = 0.6;
      ctx.strokeStyle = "#ff8800";
      ctx.lineWidth = 3;
      ctx.strokeRect(tdX - 2, tdY - 2, tdW + 4, tdH + 4);
    }
    ctx.globalAlpha = 1;

    ctx.font = "bold 10px 'JetBrains Mono', monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = isActive ? "#ff8800" : isReady ? "#00e8ff" : "#5588aa";
    if (isReady) ctx.globalAlpha = pulseT;
    ctx.fillText("⚡ TURBO DASH", tdX + 8, tdY + 6);
    ctx.globalAlpha = 1;

    ctx.font = "bold 9px 'JetBrains Mono', monospace";
    if (isActive) {
      ctx.fillStyle = "#ff6600";
      ctx.fillText("ACTIVE!", tdX + 8, tdY + 19);
    } else if (isReady) {
      ctx.fillStyle = "#00e8ff";
      ctx.globalAlpha = pulseT;
      ctx.fillText("PRESS S / DOWN", tdX + 8, tdY + 19);
      ctx.globalAlpha = 1;
    } else {
      ctx.fillStyle = "#335566";
      ctx.fillText(
        `COOLDOWN: ${Math.ceil(turboDashCooldown)}s`,
        tdX + 8,
        tdY + 19,
      );
    }

    const barX = tdX + 6;
    const barY = tdY + 32;
    const barW = tdW - 12;
    const barH = 6;
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(barX, barY, barW, barH);

    if (isActive) {
      const fill = Math.max(0, turboDashActive / 0.4);
      ctx.fillStyle = "#ff6600";
      ctx.fillRect(barX, barY, Math.round(barW * fill), barH);
    } else if (isReady) {
      ctx.globalAlpha = pulseT;
      ctx.fillStyle = "#00e8ff";
      ctx.fillRect(barX, barY, barW, barH);
      ctx.globalAlpha = 1;
    } else {
      const fill = 1 - Math.max(0, turboDashCooldown / 5);
      const r = Math.round(255 * (1 - fill));
      const g = Math.round(180 * fill);
      ctx.fillStyle = `rgb(${r},${g},255)`;
      ctx.fillRect(barX, barY, Math.round(barW * fill), barH);
    }
    ctx.strokeStyle = isActive ? "#ff6600" : isReady ? "#00e8ff" : "#224433";
    ctx.lineWidth = 1;
    ctx.strokeRect(barX, barY, barW, barH);
    ctx.restore();
  }
}

function drawZoneCard(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  text: string,
  lore: string,
  timer: number,
) {
  // timer goes 2.5 -> 0; fade in first 0.4s, hold, fade out last 0.6s
  const progress = 1 - timer / 2.5; // 0=start, 1=end
  let alpha: number;
  if (progress < 0.16) {
    alpha = progress / 0.16;
  } else if (progress > 0.76) {
    alpha = 1 - (progress - 0.76) / 0.24;
  } else {
    alpha = 1.0;
  }
  alpha = Math.max(0, Math.min(1, alpha));

  ctx.save();
  ctx.globalAlpha = alpha * 0.82;
  ctx.fillStyle = "#000010";
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = alpha;

  // Zone name
  const fontSize = Math.max(32, Math.min(56, W * 0.08));
  ctx.font = `bold ${fontSize}px 'JetBrains Mono', 'Courier New', monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // Glow effect
  ctx.shadowColor = "#00e8ff";
  ctx.shadowBlur = 24;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, W / 2, H / 2 - fontSize * 0.6);
  ctx.shadowBlur = 0;

  // Decorative line
  const lineW = Math.min(W * 0.5, 300);
  ctx.strokeStyle = "#00e8ff88";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(W / 2 - lineW / 2, H / 2 - fontSize * 0.05);
  ctx.lineTo(W / 2 + lineW / 2, H / 2 - fontSize * 0.05);
  ctx.stroke();

  // Lore line
  const loreSize = Math.max(14, Math.min(20, W * 0.028));
  ctx.font = `${loreSize}px 'JetBrains Mono', 'Courier New', monospace`;
  ctx.fillStyle = "#aaddff";
  ctx.shadowColor = "#004488";
  ctx.shadowBlur = 8;
  ctx.fillText(lore, W / 2, H / 2 + fontSize * 0.55);
  ctx.shadowBlur = 0;
  ctx.restore();
}

function drawThemeBanner(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  text: string,
  alpha: number,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const bw = 320;
  const bh = 44;
  const bx = canvasW / 2 - bw / 2;
  const by = canvasH * 0.18;
  ctx.fillStyle = "rgba(0,0,0,0.75)";
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = "#FFD700";
  ctx.lineWidth = 2;
  ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
  ctx.fillStyle = "#FFD700";
  ctx.font = "bold 22px 'JetBrains Mono', monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, canvasW / 2, by + bh / 2);
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.restore();
}

// ─── Space Zone Extras ───────────────────────────────────────────────────────
function drawSpaceZoneExtras(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  elapsed: number,
  starOffset: number,
  nebulaOffset: number,
) {
  const trackY = H * TRACK_BASE_Y_RATIO;

  // ── Layer 1: Dense starfield (3 tiers by brightness) ──
  // Tiny dim far stars
  ctx.fillStyle = "rgba(200,215,255,0.45)";
  for (let i = 0; i < 120; i++) {
    const sx = (((i * 137.5 + starOffset * 0.18) % W) + W) % W;
    const sy = (i * 47.3 + 11) % H;
    ctx.fillRect(Math.round(sx), Math.round(sy), 1, 1);
  }
  // Medium stars
  for (let i = 0; i < 50; i++) {
    const sx = (((i * 223 + starOffset * 0.4) % W) + W) % W;
    const sy = (i * 83 + 29) % H;
    const twinkle = 0.35 + 0.55 * Math.abs(Math.sin(elapsed * 2.8 + i * 0.9));
    ctx.globalAlpha = twinkle * 0.75;
    ctx.fillStyle =
      i % 5 === 0 ? "#aadeff" : i % 3 === 0 ? "#ffccee" : "#ffffff";
    const sz = i % 7 === 0 ? 3 : 2;
    ctx.fillRect(
      Math.round(sx) - Math.floor(sz / 2),
      Math.round(sy) - Math.floor(sz / 2),
      sz,
      sz,
    );
  }
  // Bright twinkling stars with cross sparkle
  ctx.globalAlpha = 1;
  for (let i = 0; i < 18; i++) {
    const sx = (((i * 331 + starOffset * 0.6) % W) + W) % W;
    const sy = (i * 113 + 60) % H;
    const sparkle = 0.5 + 0.5 * Math.sin(elapsed * (3 + i * 0.4) + i);
    ctx.globalAlpha = sparkle;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
    // Cross sparkle arms
    ctx.globalAlpha = sparkle * 0.4;
    ctx.fillStyle = "#ccddff";
    ctx.fillRect(Math.round(sx) - 2, Math.round(sy) + 1, 2, 1);
    ctx.fillRect(Math.round(sx) + 3, Math.round(sy) + 1, 2, 1);
    ctx.fillRect(Math.round(sx) + 1, Math.round(sy) - 2, 1, 2);
    ctx.fillRect(Math.round(sx) + 1, Math.round(sy) + 3, 1, 2);
  }
  ctx.globalAlpha = 1;

  // Shooting stars
  for (let i = 0; i < 3; i++) {
    const cycle = (elapsed * 0.8 + i * 1.7) % 3.5;
    if (cycle < 0.5) {
      const t = cycle / 0.5;
      const alpha = t < 0.1 ? t / 0.1 : (0.5 - t) / 0.4;
      const sx = (i * 311 + starOffset * 0.1 + cycle * 200) % W;
      const sy = (i * 97 + 40) % (H * 0.5);
      const len = 25 + i * 8;
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha) * 0.85;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - len, sy + len * 0.35);
      ctx.stroke();
      ctx.globalAlpha = Math.max(0, alpha) * 0.4;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }
  }

  // ── Layer 2: Nebula clouds ──
  const nebulaData = [
    {
      x: W * 0.22,
      y: H * 0.15,
      r: 140,
      c1: "rgba(70,20,130,0.22)",
      c2: "rgba(70,20,130,0)",
    },
    {
      x: W * 0.68,
      y: H * 0.1,
      r: 100,
      c1: "rgba(20,50,150,0.18)",
      c2: "rgba(20,50,150,0)",
    },
    {
      x: (W * 0.5 + nebulaOffset * 0.15) % W,
      y: H * 0.28,
      r: 120,
      c1: "rgba(110,20,90,0.15)",
      c2: "rgba(110,20,90,0)",
    },
    {
      x: W * 0.85,
      y: H * 0.35,
      r: 80,
      c1: "rgba(0,80,120,0.12)",
      c2: "rgba(0,80,120,0)",
    },
    {
      x: W * 0.4,
      y: H * 0.4,
      r: 90,
      c1: "rgba(40,0,80,0.10)",
      c2: "rgba(40,0,80,0)",
    },
  ];
  for (const nb of nebulaData) {
    const grad = ctx.createRadialGradient(nb.x, nb.y, 0, nb.x, nb.y, nb.r);
    grad.addColorStop(0, nb.c1);
    grad.addColorStop(1, nb.c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  // ── Layer 3: Planet / moon silhouette ──
  const planetX = W * 0.12 + Math.sin(elapsed * 0.03) * 5;
  const planetY = H * 0.18;
  const planetR = 36;
  // Planet body gradient
  const planetGrad = ctx.createRadialGradient(
    planetX - 8,
    planetY - 10,
    2,
    planetX,
    planetY,
    planetR,
  );
  planetGrad.addColorStop(0, "rgba(80,60,120,0.55)");
  planetGrad.addColorStop(0.7, "rgba(40,30,70,0.50)");
  planetGrad.addColorStop(1, "rgba(20,10,40,0.45)");
  ctx.fillStyle = planetGrad;
  ctx.beginPath();
  ctx.arc(planetX, planetY, planetR, 0, Math.PI * 2);
  ctx.fill();
  // Planet surface detail (darker bands/craters)
  ctx.save();
  ctx.globalAlpha = 0.3;
  ctx.fillStyle = "rgba(30,20,60,0.5)";
  ctx.beginPath();
  ctx.arc(planetX + 10, planetY + 5, planetR * 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(planetX - 12, planetY + 10, planetR * 0.2, 0, Math.PI * 2);
  ctx.fill();
  // Rings
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = "rgba(140,120,180,0.6)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(
    planetX,
    planetY,
    planetR * 1.8,
    planetR * 0.25,
    0.3,
    0,
    Math.PI * 2,
  );
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.15;
  ctx.beginPath();
  ctx.ellipse(
    planetX,
    planetY,
    planetR * 2.1,
    planetR * 0.3,
    0.3,
    0,
    Math.PI * 2,
  );
  ctx.stroke();
  ctx.restore();
  // Planet highlight (light rim)
  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = "rgba(180,160,220,0.6)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(planetX - 8, planetY - 10, planetR - 3, Math.PI * 1.1, Math.PI * 1.7);
  ctx.stroke();
  ctx.restore();

  // Small moon (secondary body)
  const moonX = W * 0.75;
  const moonY = H * 0.22;
  const moonR = 16;
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = "#6a6880";
  ctx.beginPath();
  ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
  ctx.fill();
  // Moon craters
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = "#4a4860";
  ctx.beginPath();
  ctx.arc(moonX + 5, moonY + 3, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(moonX - 6, moonY - 5, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#7a7890";
  ctx.globalAlpha = 0.2;
  ctx.beginPath();
  ctx.arc(moonX - 3, moonY + 6, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // ── Layer 4: Comet streaks + asteroid belt ──
  // Comet streak (occasional fast diagonal)
  const cometCycle = elapsed % 8;
  if (cometCycle < 1.2) {
    const cometT = cometCycle / 1.2;
    const cometX = W * 0.95 - cometT * W * 1.1;
    const cometY = H * 0.05 + cometT * H * 0.35;
    ctx.save();
    const cLen = 90 + cometT * 30;
    for (let ci = 0; ci < 8; ci++) {
      const t2 = ci / 8;
      ctx.globalAlpha = (1 - t2) * 0.7 * (1 - Math.abs(cometT - 0.5) * 0.8);
      ctx.fillStyle = ci < 3 ? "#ffffff" : ci < 5 ? "#aaddff" : "#8899cc";
      const csx = cometX + t2 * cLen;
      const csy = cometY + t2 * cLen * 0.45;
      const csz = Math.max(1, 3 - ci);
      ctx.fillRect(Math.round(csx), Math.round(csy), csz, csz);
    }
    ctx.restore();
  }

  // Second comet at different phase
  const cometCycle2 = (elapsed + 4.5) % 11;
  if (cometCycle2 < 0.9) {
    const cometT = cometCycle2 / 0.9;
    const cometX = W * 0.88 - cometT * W * 0.9;
    const cometY = H * 0.08 + cometT * H * 0.28;
    ctx.save();
    for (let ci = 0; ci < 6; ci++) {
      const t2 = ci / 6;
      ctx.globalAlpha = (1 - t2) * 0.55;
      ctx.fillStyle = ci < 2 ? "#eeeeff" : "#aabbdd";
      const csx = cometX + t2 * 70;
      const csy = cometY + t2 * 35;
      ctx.fillRect(Math.round(csx), Math.round(csy), 2, 2);
    }
    ctx.restore();
  }

  // Floating background asteroid silhouettes
  for (let i = 0; i < 7; i++) {
    const ax =
      ((((i * 263 + starOffset * 1.1) % (W + 120)) + W + 120) % (W + 120)) - 60;
    const ay = ((i * 71 + 40) % (trackY * 0.55)) + trackY * 0.12;
    const aSize = 7 + (i % 4) * 7;
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = "#4a3a5a";
    ctx.beginPath();
    ctx.ellipse(
      Math.round(ax),
      Math.round(ay),
      aSize,
      aSize * 0.6,
      i * 0.4,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    // Crater
    ctx.fillStyle = "#3a2a4a";
    ctx.globalAlpha = 0.18;
    ctx.beginPath();
    ctx.arc(
      Math.round(ax - aSize * 0.25),
      Math.round(ay - aSize * 0.15),
      aSize * 0.3,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    // Surface highlight
    ctx.fillStyle = "#6a5a7a";
    ctx.globalAlpha = 0.12;
    ctx.beginPath();
    ctx.arc(
      Math.round(ax - aSize * 0.3),
      Math.round(ay - aSize * 0.3),
      aSize * 0.25,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // ── Earth crescent visible at bottom edge ──
  ctx.save();
  const earthX = W * 0.15;
  const earthY = H + 40;
  const earthR = 100;
  // Earth base (blue/teal)
  const earthGrad = ctx.createRadialGradient(
    earthX - 15,
    earthY - 20,
    5,
    earthX,
    earthY,
    earthR,
  );
  earthGrad.addColorStop(0, "rgba(60,120,200,0.7)");
  earthGrad.addColorStop(0.5, "rgba(30,80,150,0.5)");
  earthGrad.addColorStop(1, "rgba(10,30,80,0.0)");
  ctx.fillStyle = earthGrad;
  ctx.beginPath();
  ctx.arc(earthX, earthY, earthR, -Math.PI * 0.6, 0);
  ctx.fill();
  // Land masses (green patches)
  ctx.fillStyle = "rgba(40,120,60,0.4)";
  ctx.beginPath();
  ctx.ellipse(earthX - 10, earthY - 30, 22, 14, -0.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(50,140,70,0.35)";
  ctx.beginPath();
  ctx.ellipse(earthX + 20, earthY - 50, 15, 10, 0.4, 0, Math.PI * 2);
  ctx.fill();
  // Cloud wisps over earth
  ctx.fillStyle = "rgba(255,255,255,0.25)";
  ctx.beginPath();
  ctx.ellipse(earthX - 5, earthY - 45, 30, 5, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // ── Nebula cloud in background ──
  ctx.save();
  const nebX = W * 0.72 + Math.sin(elapsed * 0.05) * 10;
  const nebY = trackY * 0.3;
  const nebGrad = ctx.createRadialGradient(nebX, nebY, 0, nebX, nebY, W * 0.25);
  nebGrad.addColorStop(0, "rgba(140,60,200,0.12)");
  nebGrad.addColorStop(0.5, "rgba(80,20,140,0.07)");
  nebGrad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = nebGrad;
  ctx.fillRect(0, 0, W, H);
  // Pink nebula accent
  const neb2Grad = ctx.createRadialGradient(
    nebX - 40,
    nebY + 20,
    0,
    nebX - 40,
    nebY + 20,
    W * 0.15,
  );
  neb2Grad.addColorStop(0, "rgba(200,60,120,0.08)");
  neb2Grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = neb2Grad;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // Asteroid belt silhouette near horizon
  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = "#2a2030";
  for (let i = 0; i < 30; i++) {
    const bax = (i * 137 + starOffset * 0.8) % W;
    const bay = trackY * 0.85 + (i % 5) * 4;
    const basz = 3 + (i % 5) * 3;
    ctx.beginPath();
    ctx.ellipse(
      Math.round(bax),
      Math.round(bay),
      basz,
      basz * 0.5,
      i * 0.3,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.restore();
}

function drawGroundZoneExtras(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  elapsed: number,
  mountainOffset: number,
) {
  // Sun high in the sky (top 12%)
  const sunX = W * 0.82;
  const sunY = H * 0.08;
  const sunGrad = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, 80);
  sunGrad.addColorStop(0, "rgba(255,230,100,0.6)");
  sunGrad.addColorStop(0.35, "rgba(255,180,50,0.2)");
  sunGrad.addColorStop(1, "rgba(255,120,20,0)");
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, W, H);
  // Sun disc
  ctx.fillStyle = "#fff8c0";
  ctx.beginPath();
  ctx.arc(sunX, sunY, 16, 0, Math.PI * 2);
  ctx.fill();

  // V-formation birds in upper sky (top 20%)
  const birdPhase = elapsed * 0.4;
  ctx.strokeStyle = "rgba(20,15,8,0.65)";
  ctx.lineWidth = 1.5;
  for (let b = 0; b < 7; b++) {
    const bx = ((W * 0.4 + b * 30 + birdPhase * 40) % (W + 70)) - 35;
    const by = H * (0.1 + (b % 3) * 0.055) + Math.sin(birdPhase + b * 0.5) * 5;
    ctx.beginPath();
    ctx.moveTo(bx - 6, by);
    ctx.quadraticCurveTo(bx, by - 4, bx + 6, by);
    ctx.stroke();
  }

  // Distant floating city silhouette at bottom 15% of canvas
  const cityOff = (mountainOffset * 0.08) % (W + 400);
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = "#0e1a2a";
  const cityBuildings = [
    { rx: 0.05, w: 60, h: 35 },
    { rx: 0.12, w: 40, h: 55 },
    { rx: 0.18, w: 50, h: 40 },
    { rx: 0.24, w: 30, h: 70 },
    { rx: 0.3, w: 45, h: 45 },
    { rx: 0.36, w: 35, h: 60 },
    { rx: 0.42, w: 55, h: 38 },
    { rx: 0.5, w: 42, h: 50 },
    { rx: 0.56, w: 60, h: 65 },
    { rx: 0.63, w: 38, h: 42 },
    { rx: 0.7, w: 50, h: 55 },
    { rx: 0.78, w: 40, h: 48 },
    { rx: 0.85, w: 55, h: 35 },
    { rx: 0.92, w: 35, h: 62 },
  ];
  for (const b of cityBuildings) {
    const bx = ((b.rx * W - cityOff + W * 2) % (W + 400)) - 200;
    const by = H - b.h * 0.7;
    ctx.fillRect(Math.round(bx), Math.round(by), b.w, Math.round(b.h * 0.7));
    // Spire
    ctx.fillRect(Math.round(bx + b.w / 2 - 2), Math.round(by - 10), 4, 10);
    // Tiny lit window
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = "#ffe880";
    ctx.fillRect(Math.round(bx + 8), Math.round(by + 6), 4, 3);
    ctx.fillRect(Math.round(bx + 18), Math.round(by + 12), 4, 3);
    ctx.fillStyle = "#0e1a2a";
    ctx.globalAlpha = 0.55;
  }
  ctx.restore();

  // Atmospheric depth haze at bottom (rising from city)
  const groundHaze = ctx.createLinearGradient(0, H, 0, H * 0.8);
  groundHaze.addColorStop(0, "rgba(68,100,150,0.18)");
  groundHaze.addColorStop(1, "rgba(68,100,150,0)");
  ctx.fillStyle = groundHaze;
  ctx.fillRect(0, H * 0.8, W, H * 0.2);
}

function drawOlympusZoneExtras(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  elapsed: number,
  mountainOffset: number,
) {
  // Golden atmospheric glow from top (divine light from above)
  const divineGrad = ctx.createLinearGradient(0, 0, 0, H * 0.4);
  divineGrad.addColorStop(0, "rgba(255,220,80,0.18)");
  divineGrad.addColorStop(0.5, "rgba(255,200,60,0.06)");
  divineGrad.addColorStop(1, "rgba(255,200,60,0)");
  ctx.fillStyle = divineGrad;
  ctx.fillRect(0, 0, W, H * 0.4);

  // Golden shafts of light from top (God rays)
  ctx.save();
  const shaftCount = 6;
  for (let i = 0; i < shaftCount; i++) {
    const lx = ((i * W * 0.18 + mountainOffset * 0.25) % (W + 60)) - 30;
    const spreadTop = 30 + (i % 3) * 10;
    const spreadBot = 80 + (i % 3) * 30;
    const alpha = 0.06 + 0.04 * Math.sin(elapsed * 0.5 + i * 1.1);
    const grad = ctx.createLinearGradient(0, 0, 0, H * 0.7);
    grad.addColorStop(0, `rgba(255,220,60,${alpha})`);
    grad.addColorStop(0.6, `rgba(255,210,50,${alpha * 0.3})`);
    grad.addColorStop(1, "rgba(255,200,40,0)");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(lx - spreadTop, 0);
    ctx.lineTo(lx + spreadTop, 0);
    ctx.lineTo(lx + spreadBot, H * 0.7);
    ctx.lineTo(lx - spreadBot, H * 0.7);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Pegasus silhouettes soaring in upper sky (top 30%)
  ctx.fillStyle = "rgba(255,248,230,0.38)";
  for (let p = 0; p < 3; p++) {
    const px = ((p * W * 0.4 + elapsed * 22) % (W + 130)) - 65;
    const py = H * (0.06 + p * 0.07) + Math.sin(elapsed * 0.6 + p) * 15;
    ctx.save();
    ctx.translate(px, py);
    ctx.fillRect(-14, -5, 28, 10); // body
    ctx.fillRect(14, -8, 10, 8); // head
    const wingAngle = Math.sin(elapsed * 4 + p) * 0.45;
    ctx.save();
    ctx.rotate(-wingAngle);
    ctx.fillRect(-4, -18, 8, 16);
    ctx.restore();
    ctx.save();
    ctx.rotate(wingAngle);
    ctx.fillRect(-4, 2, 8, 16);
    ctx.restore();
    ctx.restore();
  }

  // Zeus lightning arc from the heavens
  if (Math.sin(elapsed * 0.7) > 0.82) {
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,200,0.85)";
    ctx.lineWidth = 2;
    ctx.shadowColor = "#ffff80";
    ctx.shadowBlur = 12;
    const lx = W * 0.7;
    ctx.beginPath();
    ctx.moveTo(lx, 0);
    ctx.lineTo(lx - 10, H * 0.12);
    ctx.lineTo(lx + 14, H * 0.22);
    ctx.lineTo(lx - 6, H * 0.32);
    ctx.stroke();
    ctx.restore();
  }

  // Temple ruins silhouette at very bottom edge
  ctx.save();
  const templeOff = (mountainOffset * 0.06) % (W + 500);
  const templeFloor = H;
  ctx.fillStyle = "rgba(200,185,140,0.55)";
  const temples = [
    { rx: 0.05, cols: 4, colH: 40, pedH: 8, pedW: 60 },
    { rx: 0.28, cols: 6, colH: 55, pedH: 10, pedW: 90 },
    { rx: 0.52, cols: 3, colH: 35, pedH: 6, pedW: 50 },
    { rx: 0.72, cols: 5, colH: 48, pedH: 9, pedW: 75 },
    { rx: 0.9, cols: 4, colH: 42, pedH: 7, pedW: 62 },
  ];
  for (const t of temples) {
    const tx = ((t.rx * W - templeOff + W * 2) % (W + 500)) - 250;
    // Pedestal
    ctx.fillRect(Math.round(tx), templeFloor - t.pedH, t.pedW, t.pedH);
    // Columns
    const colSpacing = t.pedW / (t.cols + 1);
    for (let c = 0; c < t.cols; c++) {
      const colX = tx + colSpacing * (c + 1) - 3;
      ctx.fillRect(Math.round(colX), templeFloor - t.pedH - t.colH, 6, t.colH);
      // Capital
      ctx.fillRect(
        Math.round(colX - 4),
        templeFloor - t.pedH - t.colH - 5,
        14,
        5,
      );
    }
    // Entablature / frieze
    ctx.fillRect(
      Math.round(tx - 5),
      templeFloor - t.pedH - t.colH - 10,
      t.pedW + 10,
      5,
    );
  }
  ctx.restore();

  // Atmospheric golden haze at bottom (ascending from ruins)
  const templeHaze = ctx.createLinearGradient(0, H, 0, H * 0.82);
  templeHaze.addColorStop(0, "rgba(220,180,60,0.15)");
  templeHaze.addColorStop(1, "rgba(220,180,60,0)");
  ctx.fillStyle = templeHaze;
  ctx.fillRect(0, H * 0.82, W, H * 0.18);

  // Cloud wisps at very bottom (divine mist)
  ctx.save();
  ctx.globalAlpha = 0.18;
  ctx.fillStyle = "rgba(255,248,220,0.8)";
  for (let i = 0; i < 4; i++) {
    const cx = ((i * 260 + mountainOffset * 0.4) % (W + 280)) - 140;
    ctx.beginPath();
    ctx.ellipse(Math.round(cx), H, 130 + i * 20, 22, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawIceZoneExtras(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  elapsed: number,
  mountainOffset: number,
) {
  const trackY = H * TRACK_BASE_Y_RATIO;

  // Aurora borealis curtains at top of canvas
  for (let i = 0; i < 4; i++) {
    const phase = elapsed * (0.3 + i * 0.15) + i * 1.8;
    const ax = (W * (0.15 + i * 0.22) + Math.sin(phase * 0.7) * W * 0.08) % W;
    const aHeight = H * (0.55 + Math.sin(phase * 0.5) * 0.08);
    const aWidth = W * (0.1 + Math.sin(phase * 0.3 + i) * 0.03);
    const hue = i % 2 === 0 ? "0,255,160" : "140,80,255";
    const alpha = 0.06 + Math.sin(phase * 0.8) * 0.04;
    const grad = ctx.createLinearGradient(ax, 0, ax, aHeight);
    grad.addColorStop(0, `rgba(${hue},${alpha.toFixed(3)})`);
    grad.addColorStop(0.6, `rgba(${hue},${(alpha * 0.5).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${hue},0)`);
    ctx.save();
    ctx.fillStyle = grad;
    for (let strip = 0; strip < 8; strip++) {
      const sx2 = ax + (strip - 4) * (aWidth / 6);
      const sw = aWidth / 5;
      const waveShift = Math.sin(phase + strip * 0.5) * 15;
      ctx.fillRect(
        Math.round(sx2 + waveShift),
        0,
        Math.round(sw),
        Math.round(aHeight),
      );
    }
    ctx.restore();
  }

  // Aurora borealis bands
  const auroraColors = [
    "rgba(0,255,150,0.18)",
    "rgba(100,100,255,0.14)",
    "rgba(0,200,255,0.12)",
  ];
  for (let a = 0; a < 3; a++) {
    ctx.fillStyle = auroraColors[a];
    ctx.beginPath();
    const baseY = trackY * (0.1 + a * 0.08);
    ctx.moveTo(0, baseY);
    for (let x = 0; x <= W; x += 20) {
      const wave = Math.sin(x * 0.015 + elapsed * 0.5 + a * 1.2) * 18;
      ctx.lineTo(x, baseY + wave);
    }
    ctx.lineTo(W, baseY + 40);
    ctx.lineTo(0, baseY + 40);
    ctx.closePath();
    ctx.fill();
  }

  // Snow particles
  ctx.fillStyle = "rgba(255,255,255,0.7)";
  for (let s = 0; s < 40; s++) {
    const sx = (s * 137 + elapsed * 18) % W;
    const sy = (s * 53 + elapsed * 22 + s * 12) % trackY;
    ctx.fillRect(Math.round(sx), Math.round(sy), 2, 2);
  }

  // Ice crystals
  ctx.strokeStyle = "rgba(180,230,255,0.5)";
  ctx.lineWidth = 1;
  for (let c = 0; c < 8; c++) {
    const cx = (c * 137 + mountainOffset * 0.1) % W;
    const cy = trackY * (0.2 + (c % 4) * 0.12);
    const size = 6 + (c % 4);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(elapsed * 0.2 + c);
    for (let arm = 0; arm < 6; arm++) {
      ctx.save();
      ctx.rotate((arm * Math.PI) / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -size);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  // Ice dragon silhouettes
  for (let d = 0; d < 2; d++) {
    const dx = ((d * W * 0.6 + elapsed * 30) % (W + 200)) - 100;
    const dy =
      trackY * (0.15 + d * 0.18) + Math.sin(elapsed * 0.4 + d * 2) * 15;
    ctx.fillStyle = "rgba(140,190,230,0.3)";
    ctx.save();
    ctx.translate(dx, dy);
    // Serpentine body
    for (let seg2 = 0; seg2 < 5; seg2++) {
      const sx2 = seg2 * 16;
      const sy2 = Math.sin(elapsed * 2 + seg2 * 0.8) * 6;
      ctx.fillRect(sx2 - 8, sy2 - 4, 18, 8);
    }
    // Wings
    const wingFlap = Math.sin(elapsed * 5 + d) * 0.5;
    ctx.save();
    ctx.translate(20, 0);
    ctx.rotate(-wingFlap - 0.3);
    ctx.fillRect(0, -30, 8, 30);
    ctx.restore();
    ctx.save();
    ctx.translate(20, 0);
    ctx.rotate(wingFlap + 0.3);
    ctx.fillRect(0, 0, 8, 30);
    ctx.restore();
    // Head
    ctx.fillRect(78, -6, 20, 10);
    ctx.restore();
  }

  // ── Ice spikes rising from bottom (larger, more dramatic) ──
  ctx.save();
  for (let i = 0; i < 14; i++) {
    const sx = W * ((i * 0.073 + 0.03) % 1.0);
    const spikeH = 32 + (i % 5) * 22;
    const spikeW = 14 + (i % 4) * 7;
    const iceGrad = ctx.createLinearGradient(sx, H, sx, H - spikeH);
    iceGrad.addColorStop(0, "rgba(180,230,255,0.95)");
    iceGrad.addColorStop(0.6, "rgba(200,240,255,0.55)");
    iceGrad.addColorStop(1, "rgba(220,248,255,0.1)");
    ctx.fillStyle = iceGrad;
    ctx.beginPath();
    ctx.moveTo(sx - spikeW / 2, H);
    ctx.lineTo(sx, H - spikeH);
    ctx.lineTo(sx + spikeW / 2, H);
    ctx.closePath();
    ctx.fill();
    // Highlight edge
    ctx.strokeStyle = "rgba(255,255,255,0.7)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(sx - spikeW / 2, H);
    ctx.lineTo(sx, H - spikeH);
    ctx.stroke();
    // Secondary smaller shard at base
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = "rgba(210,245,255,0.6)";
    ctx.beginPath();
    ctx.moveTo(sx - spikeW * 0.25, H);
    ctx.lineTo(sx + spikeW * 0.15, H - spikeH * 0.45);
    ctx.lineTo(sx + spikeW * 0.55, H);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // ── Ice fog at the bottom ──
  const fogGrad = ctx.createLinearGradient(0, H, 0, H - H * 0.12);
  fogGrad.addColorStop(0, "rgba(200,240,255,0.3)");
  fogGrad.addColorStop(0.5, "rgba(200,240,255,0.08)");
  fogGrad.addColorStop(1, "rgba(200,240,255,0)");
  ctx.fillStyle = fogGrad;
  ctx.fillRect(0, H - H * 0.12, W, H * 0.12);

  // ── Blue-white edge vignette ──
  const vigL = ctx.createLinearGradient(0, 0, W * 0.18, 0);
  vigL.addColorStop(0, "rgba(180,230,255,0.22)");
  vigL.addColorStop(1, "rgba(180,230,255,0)");
  ctx.fillStyle = vigL;
  ctx.fillRect(0, 0, W * 0.18, H);
  const vigR = ctx.createLinearGradient(W, 0, W * 0.82, 0);
  vigR.addColorStop(0, "rgba(180,230,255,0.22)");
  vigR.addColorStop(1, "rgba(180,230,255,0)");
  ctx.fillStyle = vigR;
  ctx.fillRect(W * 0.82, 0, W * 0.18, H);
  const vigT = ctx.createLinearGradient(0, 0, 0, H * 0.12);
  vigT.addColorStop(0, "rgba(180,230,255,0.18)");
  vigT.addColorStop(1, "rgba(180,230,255,0)");
  ctx.fillStyle = vigT;
  ctx.fillRect(0, 0, W, H * 0.12);
}

function drawDreamingZoneExtras(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  elapsed: number,
  _mountainOffset: number,
) {
  // Dreaming: atmospheric color wash at top
  const dreamGrad = ctx.createLinearGradient(0, 0, 0, H * 0.35);
  const dreamHue = (elapsed * 15) % 360;
  const h1 = dreamHue % 360;
  const h2 = (dreamHue + 40) % 360;
  dreamGrad.addColorStop(0, `hsla(${h1},65%,22%,0.25)`);
  dreamGrad.addColorStop(0.5, `hsla(${h2},60%,18%,0.12)`);
  dreamGrad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = dreamGrad;
  ctx.fillRect(0, 0, W, H * 0.35);

  // Floating dream bubbles scattered throughout canvas (not near trackY)
  const bubbleData = [
    { rx: 0.08, ry: 0.08, r: 22, speed: 0.3 },
    { rx: 0.22, ry: 0.18, r: 16, speed: 0.4 },
    { rx: 0.45, ry: 0.06, r: 28, speed: 0.25 },
    { rx: 0.62, ry: 0.14, r: 18, speed: 0.35 },
    { rx: 0.78, ry: 0.22, r: 24, speed: 0.28 },
    { rx: 0.92, ry: 0.08, r: 14, speed: 0.45 },
    { rx: 0.15, ry: 0.82, r: 20, speed: 0.32 },
    { rx: 0.38, ry: 0.88, r: 26, speed: 0.27 },
    { rx: 0.6, ry: 0.78, r: 15, speed: 0.42 },
    { rx: 0.82, ry: 0.85, r: 22, speed: 0.3 },
  ];
  ctx.save();
  for (const b of bubbleData) {
    const bx = W * b.rx + Math.sin(elapsed * b.speed + b.rx * 10) * 18;
    const by = H * b.ry + Math.cos(elapsed * b.speed * 0.7 + b.ry * 8) * 14;
    const hue = (elapsed * 20 + b.rx * 300) % 360;
    const alpha = 0.15 + 0.08 * Math.sin(elapsed * 0.8 + b.rx * 5);
    // Bubble gradient
    const bubGrad = ctx.createRadialGradient(
      bx - b.r * 0.3,
      by - b.r * 0.3,
      1,
      bx,
      by,
      b.r,
    );
    bubGrad.addColorStop(0, `hsla(${hue},80%,85%,${alpha * 0.5})`);
    bubGrad.addColorStop(0.7, `hsla(${hue},70%,60%,${alpha})`);
    bubGrad.addColorStop(1, `hsla(${hue},80%,50%,0)`);
    ctx.fillStyle = bubGrad;
    ctx.beginPath();
    ctx.arc(bx, by, b.r, 0, Math.PI * 2);
    ctx.fill();
    // Bubble rim
    ctx.strokeStyle = `hsla(${hue},90%,75%,${alpha * 1.5})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(bx, by, b.r - 1, 0, Math.PI * 2);
    ctx.stroke();
    // Specular highlight
    ctx.fillStyle = `rgba(255,255,255,${alpha * 0.6})`;
    ctx.beginPath();
    ctx.arc(bx - b.r * 0.3, by - b.r * 0.3, b.r * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const trackY = H * TRACK_BASE_Y_RATIO;

  // Scanlines glitch effect
  if (Math.sin(elapsed * 1.3) > 0.85) {
    ctx.fillStyle = "rgba(255,255,255,0.04)";
    for (let y = 0; y < H; y += 4) {
      if ((y + Math.floor(elapsed * 15)) % 8 < 2) {
        ctx.fillRect(0, y, W, 2);
      }
    }
  }

  // Floating impossible geometry
  const shapes = [
    { x: W * 0.15, y: trackY * 0.2, size: 30, rot: elapsed * 0.3 },
    { x: W * 0.5, y: trackY * 0.35, size: 22, rot: -elapsed * 0.5 },
    { x: W * 0.8, y: trackY * 0.15, size: 28, rot: elapsed * 0.2 },
    { x: W * 0.35, y: trackY * 0.55, size: 20, rot: elapsed * 0.7 },
    { x: W * 0.65, y: trackY * 0.45, size: 25, rot: -elapsed * 0.4 },
  ];
  const cycle = Math.floor(elapsed / 20) % 5;
  const shapeColors = [
    "rgba(255,80,200,0.4)",
    "rgba(80,200,255,0.4)",
    "rgba(200,255,80,0.4)",
    "rgba(255,200,80,0.4)",
    "rgba(180,80,255,0.4)",
  ];
  ctx.strokeStyle = shapeColors[cycle];
  ctx.lineWidth = 2;
  for (const sh of shapes) {
    ctx.save();
    ctx.translate(sh.x, sh.y);
    ctx.rotate(sh.rot);
    // Penrose-like triangle
    ctx.beginPath();
    ctx.moveTo(0, -sh.size);
    ctx.lineTo(sh.size * 0.87, sh.size * 0.5);
    ctx.lineTo(-sh.size * 0.87, sh.size * 0.5);
    ctx.closePath();
    ctx.stroke();
    // Inner rotated square
    ctx.rotate(Math.PI / 4);
    ctx.strokeRect(
      -sh.size * 0.4,
      -sh.size * 0.4,
      sh.size * 0.8,
      sh.size * 0.8,
    );
    ctx.restore();
  }

  // Melting clocks
  ctx.fillStyle = "rgba(200,180,100,0.35)";
  for (let c = 0; c < 3; c++) {
    const cx2 = W * (0.2 + c * 0.3);
    const cy2 = trackY * 0.3 + Math.sin(elapsed * 0.3 + c) * 20;
    // Drooping rectangle
    ctx.beginPath();
    ctx.moveTo(cx2 - 15, cy2 - 10);
    ctx.lineTo(cx2 + 15, cy2 - 10);
    ctx.lineTo(cx2 + 18, cy2 + 20);
    ctx.quadraticCurveTo(cx2, cy2 + 35, cx2 - 18, cy2 + 20);
    ctx.closePath();
    ctx.fill();
  }

  // Gravity shift warning
  const shiftPhase = Math.floor(elapsed / 20);
  if (elapsed % 20 > 18) {
    ctx.fillStyle = "rgba(255,255,100,0.6)";
    ctx.font = "bold 16px monospace";
    ctx.textAlign = "center";
    ctx.fillText("⚠ PHYSICS SHIFT ⚠", W / 2, trackY * 0.1);
    ctx.textAlign = "left";
  }
  // Suppress unused var warning
  void shiftPhase;
}

function drawAlienInvasionExtras(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  elapsed: number,
  _mountainOffset: number,
) {
  const trackY = H * TRACK_BASE_Y_RATIO;

  // Earth curve at bottom
  ctx.fillStyle = "rgba(30,80,160,0.2)";
  ctx.beginPath();
  ctx.arc(W / 2, H + H * 0.8, H * 0.9, Math.PI, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = "rgba(30,140,60,0.12)";
  ctx.beginPath();
  ctx.arc(W / 2 + 60, H + H * 0.8 - 10, H * 0.85, Math.PI, 2 * Math.PI);
  ctx.fill();

  // Alien fleet: flying saucers
  for (let i = 0; i < 5; i++) {
    const sx =
      ((((i * 180 + elapsed * 15 * (i % 2 === 0 ? 1 : -0.7)) % (W + 100)) +
        W +
        100) %
        (W + 100)) -
      50;
    const sy =
      trackY * (0.08 + (i % 3) * 0.1) + Math.sin(elapsed * 0.5 + i) * 8;
    const scale = 0.4 + (i % 3) * 0.2;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(scale, scale);
    // Saucer body
    ctx.fillStyle = "rgba(80,180,80,0.5)";
    ctx.beginPath();
    ctx.ellipse(0, 0, 32, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    // Dome
    ctx.fillStyle = "rgba(120,220,120,0.4)";
    ctx.beginPath();
    ctx.ellipse(0, -8, 16, 12, 0, Math.PI, 2 * Math.PI);
    ctx.fill();
    // Beam downward (some saucers)
    if (i % 2 === 0) {
      const beamGrad = ctx.createLinearGradient(0, 10, 0, 60);
      beamGrad.addColorStop(0, "rgba(100,255,100,0.4)");
      beamGrad.addColorStop(1, "rgba(100,255,100,0)");
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(-12, 10);
      ctx.lineTo(12, 10);
      ctx.lineTo(20, 60);
      ctx.lineTo(-20, 60);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Missile/laser streaks upward
  for (let m = 0; m < 3; m++) {
    const progress = (elapsed * 0.4 + m * 0.33) % 1;
    const mx = W * (0.2 + m * 0.3);
    const my = H - progress * H * 1.2;
    ctx.strokeStyle = "rgba(100,255,80,0.7)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mx, my + 20);
    ctx.lineTo(mx, my);
    ctx.stroke();
    // Glow
    ctx.strokeStyle = "rgba(180,255,100,0.3)";
    ctx.lineWidth = 5;
    ctx.stroke();
  }

  // Mothership silhouette
  ctx.fillStyle = "rgba(20,60,20,0.35)";
  ctx.beginPath();
  ctx.ellipse(W * 0.5, trackY * 0.05, W * 0.35, 25, 0, 0, Math.PI * 2);
  ctx.fill();

  // ── Alien bio-structure spires at the bottom ──
  const spirePositions = [0.05, 0.22, 0.45, 0.68, 0.88];
  for (let sp = 0; sp < spirePositions.length; sp++) {
    const spX = W * spirePositions[sp];
    const spH = H * 0.28 + ((sp * 37) % 60);
    const spBaseY = H;
    const spTopY = H - spH;
    const pulse2 = 0.5 + 0.5 * Math.sin(elapsed * 1.2 + sp * 1.7);
    // Main stalk
    ctx.fillStyle = `rgba(20,90,30,${0.55 + 0.2 * pulse2})`;
    ctx.beginPath();
    ctx.moveTo(spX - 6, spBaseY);
    ctx.lineTo(spX - 3, spTopY);
    ctx.lineTo(spX + 3, spTopY);
    ctx.lineTo(spX + 6, spBaseY);
    ctx.closePath();
    ctx.fill();
    // Branching tendrils
    for (let br = 0; br < 3; br++) {
      const brY = spTopY + spH * (0.2 + br * 0.25);
      const brDir = (br % 2 === 0 ? 1 : -1) * (18 + br * 10);
      ctx.strokeStyle = `rgba(50,200,80,${0.35 * pulse2})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(spX, brY);
      ctx.quadraticCurveTo(spX + brDir * 0.5, brY - 8, spX + brDir, brY - 4);
      ctx.stroke();
    }
    // Glowing tip
    ctx.save();
    ctx.shadowColor = "rgba(80,255,80,0.9)";
    ctx.shadowBlur = 8 + pulse2 * 6;
    ctx.fillStyle = `rgba(100,255,100,${0.7 + 0.3 * pulse2})`;
    ctx.fillRect(spX - 3, spTopY - 3, 6, 6);
    ctx.shadowBlur = 0;
    ctx.restore();
  }
}

function drawMirrorExtras(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  elapsed: number,
  _mountainOffset: number,
) {
  const trackY = H * TRACK_BASE_Y_RATIO;

  // (vignette overlay removed – sky should be seamless)

  // (horizon line removed – sky should be seamless)

  // Shimmering silver particles
  for (let s2 = 0; s2 < 20; s2++) {
    const px2 = (s2 * 193 + elapsed * 12) % W;
    const py2 =
      trackY * (0.05 + (s2 % 7) * 0.1) + Math.sin(elapsed * 1.5 + s2 * 0.7) * 8;
    const alpha = 0.3 + 0.4 * Math.abs(Math.sin(elapsed * 2.5 + s2));
    ctx.fillStyle = `rgba(220,235,255,${alpha})`;
    ctx.fillRect(Math.round(px2), Math.round(py2), 2, 2);
  }

  // ── Kaleidoscope vertical mirror lines ──
  const numMirrorLines = 5;
  for (let ml = 1; ml < numMirrorLines; ml++) {
    const mlx = (W / numMirrorLines) * ml;
    const mlAlpha = 0.08 + 0.06 * Math.sin(elapsed * 0.7 + ml);
    ctx.save();
    ctx.strokeStyle = `rgba(200,220,255,${mlAlpha})`;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 8]);
    ctx.beginPath();
    ctx.moveTo(mlx, 0);
    ctx.lineTo(mlx, H);
    ctx.stroke();
    ctx.setLineDash([]);
    // Subtle inverted color band
    ctx.globalAlpha = 0.03 + 0.02 * Math.sin(elapsed * 1.1 + ml);
    ctx.fillStyle =
      ml % 2 === 0 ? "rgba(200,220,255,1)" : "rgba(180,140,255,1)";
    ctx.fillRect(mlx - 20, 0, 40, H);
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // ── Chromatic aberration hint ──
  ctx.save();
  ctx.globalAlpha = 0.025 + 0.015 * Math.sin(elapsed * 2.3);
  ctx.globalCompositeOperation = "screen";
  ctx.fillStyle = "rgba(255,0,0,1)";
  ctx.fillRect(-3, 0, W, H);
  ctx.fillStyle = "rgba(0,0,255,1)";
  ctx.fillRect(3, 0, W, H);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.restore();

  // Floating mirror shards (14 instead of 8)
  ctx.strokeStyle = "rgba(180,200,220,0.4)";
  ctx.lineWidth = 1.5;
  for (let s = 0; s < 14; s++) {
    const sx = (s * 97 + elapsed * (s % 2 === 0 ? 10 : 7)) % W;
    const sy =
      trackY * (0.08 + (s % 6) * 0.1) + Math.sin(elapsed * 0.3 + s) * 12;
    const size = 10 + (s % 8);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(elapsed * 0.15 + s * 0.45);
    // Diamond shard
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.5, 0);
    ctx.lineTo(0, size);
    ctx.lineTo(-size * 0.5, 0);
    ctx.closePath();
    ctx.stroke();
    // Reflection glint
    ctx.globalAlpha = 0.3 + 0.3 * Math.abs(Math.sin(elapsed * 2 + s));
    ctx.strokeStyle = "rgba(220,240,255,0.6)";
    ctx.beginPath();
    ctx.moveTo(-size * 0.3, -size * 0.3);
    ctx.lineTo(size * 0.3, -size * 0.1);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = "rgba(180,200,220,0.4)";
    ctx.restore();
  }

  // Crystal shard formations at bottom-left and bottom-right edges
  ctx.save();
  for (let side = 0; side < 2; side++) {
    const baseX = side === 0 ? 0 : W;
    const flipDir = side === 0 ? 1 : -1;
    for (let c = 0; c < 5; c++) {
      const shardH = H * (0.08 + c * 0.04);
      const shardX = baseX + flipDir * (c * 28 + 15);
      const shimmer = 0.5 + 0.5 * Math.sin(elapsed * 1.5 + c * 0.9 + side * 3);
      const shardGrad = ctx.createLinearGradient(shardX, H, shardX, H - shardH);
      shardGrad.addColorStop(0, `rgba(180,200,230,${0.6 + 0.2 * shimmer})`);
      shardGrad.addColorStop(0.5, `rgba(200,220,255,${0.35 * shimmer})`);
      shardGrad.addColorStop(1, "rgba(220,235,255,0)");
      ctx.fillStyle = shardGrad;
      ctx.beginPath();
      ctx.moveTo(shardX - 5, H);
      ctx.lineTo(shardX + flipDir * 3, H - shardH);
      ctx.lineTo(shardX + 10, H);
      ctx.closePath();
      ctx.fill();
      // Reflection glint
      ctx.globalAlpha = 0.3 * shimmer;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(Math.round(shardX), Math.round(H - shardH - 2), 2, 4);
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();

  // Ghost rider trail - primary
  const ghostX = W * 0.25 + Math.sin(elapsed * 0.8) * 20;
  const ghostY = trackY - 15;
  ctx.globalAlpha = 0.18 + 0.08 * Math.sin(elapsed * 1.5);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(ghostX - 15, ghostY - 10, 30, 10);
  ctx.beginPath();
  ctx.arc(ghostX - 8, ghostY, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ghostX + 8, ghostY, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Ghost rider trail - secondary faint echo/reflection
  const ghost2X = ghostX + 18 + Math.sin(elapsed * 0.5) * 10;
  const ghost2Y = ghostY + 6;
  ctx.globalAlpha = 0.07 + 0.04 * Math.sin(elapsed * 2.1);
  ctx.fillStyle = "#ccddff";
  ctx.fillRect(ghost2X - 15, ghost2Y - 10, 30, 10);
  ctx.beginPath();
  ctx.arc(ghost2X - 8, ghost2Y, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ghost2X + 8, ghost2Y, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawBeyondExtras(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  elapsed: number,
  _mountainOffset: number,
  beyondWarp?: { active: boolean; timer: number; warningTimer: number },
  ancientEntity?: {
    x: number;
    y: number;
    radius: number;
    opacity: number;
    active: boolean;
    warning: boolean;
    warningTimer: number;
    nextSpawn: number;
  } | null,
) {
  const trackY = H * TRACK_BASE_Y_RATIO;

  // Pulsing cosmic radial light
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * 0.8);
  const cx2 = W * 0.5;
  const cy2 = trackY * 0.4;
  const cosmicGrad = ctx.createRadialGradient(cx2, cy2, 0, cx2, cy2, W * 0.5);
  cosmicGrad.addColorStop(0, `rgba(120,40,200,${0.08 * pulse})`);
  cosmicGrad.addColorStop(0.5, `rgba(60,10,120,${0.05 * pulse})`);
  cosmicGrad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = cosmicGrad;
  ctx.fillRect(0, 0, W, H);

  // Galaxy wisps
  ctx.fillStyle = "rgba(180,140,255,0.06)";
  for (let g = 0; g < 3; g++) {
    const gx = W * (0.1 + g * 0.4);
    const gy = trackY * (0.2 + g * 0.15);
    ctx.beginPath();
    ctx.ellipse(
      gx,
      gy,
      120,
      8,
      Math.sin(elapsed * 0.05 + g) * 0.3,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Rune-star formations
  ctx.strokeStyle = "rgba(160,100,255,0.5)";
  ctx.lineWidth = 1;
  const runestars = [
    { x: W * 0.12, y: trackY * 0.15, size: 20 },
    { x: W * 0.55, y: trackY * 0.08, size: 15 },
    { x: W * 0.78, y: trackY * 0.28, size: 18 },
    { x: W * 0.3, y: trackY * 0.42, size: 12 },
    { x: W * 0.88, y: trackY * 0.12, size: 22 },
  ];
  for (const rs of runestars) {
    ctx.save();
    ctx.translate(rs.x, rs.y);
    ctx.rotate(elapsed * 0.08);
    // 6-pointed star
    for (let arm = 0; arm < 6; arm++) {
      ctx.save();
      ctx.rotate((arm * Math.PI * 2) / 6);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -rs.size);
      ctx.stroke();
      // runic crossbar
      ctx.beginPath();
      ctx.moveTo(-rs.size * 0.2, -rs.size * 0.5);
      ctx.lineTo(rs.size * 0.2, -rs.size * 0.5);
      ctx.stroke();
      ctx.restore();
    }
    // Center glow (more dramatic)
    ctx.globalAlpha = pulse * 0.9;
    ctx.shadowColor = "rgba(200,100,255,1)";
    ctx.shadowBlur = 18 + pulse * 12;
    ctx.fillStyle = "rgba(220,160,255,1)";
    ctx.fillRect(-3, -3, 6, 6);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // Cosmic eye/mandala in deep background
  const eyeX = W * 0.7;
  const eyeY = trackY * 0.2;
  const eyeR = 40 + pulse * 5;
  ctx.strokeStyle = `rgba(100,60,180,${0.25 * pulse})`;
  ctx.lineWidth = 1;
  for (let ring = 1; ring <= 3; ring++) {
    ctx.beginPath();
    ctx.arc(eyeX, eyeY, eyeR * ring * 0.4, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(eyeX, eyeY);
  ctx.rotate(elapsed * 0.1);
  for (let arm = 0; arm < 8; arm++) {
    ctx.save();
    ctx.rotate((arm * Math.PI * 2) / 8);
    ctx.strokeStyle = `rgba(160,80,255,${0.2 * pulse})`;
    ctx.beginPath();
    ctx.moveTo(0, eyeR * 0.3);
    ctx.lineTo(0, eyeR * 1.2);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // Reality tear: occasional vertical glowing crack (every 5s)
  const tearIndex = Math.floor(elapsed / 5) % 4;
  const tearX = W * (0.1 + tearIndex * 0.25);
  const tearPhase = elapsed % 5;
  if (tearPhase < 2) {
    const tearAlpha = tearPhase < 1 ? tearPhase : 2 - tearPhase;
    ctx.save();
    const tearGrad = ctx.createLinearGradient(tearX - 3, 0, tearX + 3, 0);
    tearGrad.addColorStop(0, "rgba(0,0,0,0)");
    tearGrad.addColorStop(0.5, `rgba(180,100,255,${tearAlpha * 0.8})`);
    tearGrad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = tearGrad;
    ctx.fillRect(tearX - 3, 0, 6, H);
    // Glow
    ctx.shadowColor = "rgba(180,80,255,0.9)";
    ctx.shadowBlur = 10;
    ctx.strokeStyle = `rgba(220,180,255,${tearAlpha * 0.6})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tearX, 0);
    ctx.lineTo(tearX + Math.sin(elapsed * 5) * 3, H * 0.4);
    ctx.lineTo(tearX, H);
    ctx.stroke();
    ctx.restore();
  }

  // ── Deep purple/black edge vignette ──
  const bvL = ctx.createLinearGradient(0, 0, W * 0.2, 0);
  bvL.addColorStop(0, "rgba(20,0,40,0.5)");
  bvL.addColorStop(1, "rgba(20,0,40,0)");
  ctx.fillStyle = bvL;
  ctx.fillRect(0, 0, W * 0.2, H);
  const bvR = ctx.createLinearGradient(W, 0, W * 0.8, 0);
  bvR.addColorStop(0, "rgba(20,0,40,0.5)");
  bvR.addColorStop(1, "rgba(20,0,40,0)");
  ctx.fillStyle = bvR;
  ctx.fillRect(W * 0.8, 0, W * 0.2, H);
  const bvT = ctx.createLinearGradient(0, 0, 0, H * 0.5);
  bvT.addColorStop(0, "rgba(20,0,40,0.4)");
  bvT.addColorStop(1, "rgba(20,0,40,0)");
  ctx.fillStyle = bvT;
  ctx.fillRect(0, 0, W, H * 0.15);
  const bvB = ctx.createLinearGradient(0, H, 0, H * 0.5);
  bvB.addColorStop(0, "rgba(20,0,40,0.4)");
  bvB.addColorStop(1, "rgba(20,0,40,0)");
  ctx.fillStyle = bvB;
  ctx.fillRect(0, H * 0.85, W, H * 0.15);

  // Void tendrils rising from the very bottom of canvas
  ctx.save();
  for (let t = 0; t < 8; t++) {
    const tx = W * (0.06 + t * 0.125);
    const tendrilH = H * (0.12 + (t % 3) * 0.06);
    const pulse3 = 0.5 + 0.5 * Math.sin(elapsed * 0.8 + t * 1.5);
    const tendrilGrad = ctx.createLinearGradient(tx, H, tx, H - tendrilH);
    tendrilGrad.addColorStop(0, `rgba(120,20,180,${0.55 + 0.25 * pulse3})`);
    tendrilGrad.addColorStop(0.5, `rgba(80,10,120,${0.3 * pulse3})`);
    tendrilGrad.addColorStop(1, "rgba(40,0,60,0)");
    ctx.fillStyle = tendrilGrad;
    ctx.beginPath();
    const waveOff = Math.sin(elapsed * 0.6 + t) * 5;
    ctx.moveTo(tx - 4 + waveOff, H);
    ctx.quadraticCurveTo(
      tx - 8 + waveOff,
      H - tendrilH * 0.5,
      tx + waveOff,
      H - tendrilH,
    );
    ctx.quadraticCurveTo(
      tx + 8 + waveOff,
      H - tendrilH * 0.5,
      tx + 4 + waveOff,
      H,
    );
    ctx.closePath();
    ctx.fill();
    // Glow tip
    ctx.shadowColor = "rgba(160,40,255,0.8)";
    ctx.shadowBlur = 8 + pulse3 * 6;
    ctx.fillStyle = `rgba(200,100,255,${0.5 + 0.3 * pulse3})`;
    ctx.fillRect(
      Math.round(tx - 1 + waveOff),
      Math.round(H - tendrilH - 4),
      3,
      4,
    );
    ctx.shadowBlur = 0;
  }
  ctx.restore();

  // Spiral galaxy shapes
  for (let gal = 0; gal < 3; gal++) {
    const galX = W * (0.15 + gal * 0.35);
    const galY = trackY * (0.12 + gal * 0.1);
    ctx.save();
    ctx.translate(galX, galY);
    ctx.rotate(elapsed * 0.02 + gal * 1.2);
    // Draw galaxy arms with ellipses
    for (let arm = 0; arm < 3; arm++) {
      ctx.save();
      ctx.rotate((arm * Math.PI * 2) / 3);
      ctx.globalAlpha = 0.07;
      ctx.fillStyle =
        arm === 0
          ? "rgba(180,140,255,1)"
          : arm === 1
            ? "rgba(140,180,255,1)"
            : "rgba(255,160,200,1)";
      ctx.beginPath();
      ctx.ellipse(20, 0, 40, 6, 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Bright core
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = "rgba(255,255,255,1)";
    ctx.beginPath();
    ctx.arc(0, 0, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // Reality Warp overlay
  if (beyondWarp) {
    const pulse2 = 0.5 + 0.5 * Math.sin(elapsed * 3);
    if (beyondWarp.active) {
      const warpGrad = ctx.createRadialGradient(
        W * 0.5,
        H * 0.5,
        0,
        W * 0.5,
        H * 0.5,
        Math.max(W, H),
      );
      warpGrad.addColorStop(0, `rgba(120,0,255,${0.12 * pulse2})`);
      warpGrad.addColorStop(1, "rgba(60,0,120,0.04)");
      ctx.fillStyle = warpGrad;
      ctx.fillRect(0, 0, W, H);
    }
    // Warning text 2s before warp
    if (!beyondWarp.active && beyondWarp.timer <= 2 && beyondWarp.timer > 0) {
      const alpha = Math.min(1, (2 - beyondWarp.timer) * 0.7 + pulse2 * 0.3);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = "bold 28px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.shadowBlur = 20;
      ctx.shadowColor = "rgba(180,0,255,0.9)";
      ctx.fillStyle = "#ffffff";
      ctx.fillText("⚠ REALITY FRACTURES", W * 0.5, H * 0.12);
      ctx.restore();
    }
  }

  // Ancient Entity
  if (
    ancientEntity &&
    (ancientEntity.active ||
      (ancientEntity.warning && ancientEntity.warningTimer > 0))
  ) {
    ctx.save();
    if (ancientEntity.active) {
      // Draw cosmic eye/mandala
      const ae = ancientEntity;
      ctx.globalAlpha = ae.opacity;
      ctx.save();
      ctx.translate(ae.x, ae.y);
      // Soft glow
      ctx.shadowBlur = 30;
      ctx.shadowColor = "rgba(200,0,255,0.8)";
      // Outer ring
      ctx.strokeStyle = "rgba(180,0,255,0.6)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, ae.radius, 0, Math.PI * 2);
      ctx.stroke();
      // 8 rotating arms
      ctx.save();
      ctx.rotate(elapsed * 0.5);
      ctx.strokeStyle = "rgba(255,255,255,0.4)";
      ctx.lineWidth = 1.5;
      for (let arm = 0; arm < 8; arm++) {
        ctx.save();
        ctx.rotate((arm * Math.PI * 2) / 8);
        ctx.beginPath();
        ctx.moveTo(0, ae.radius * 0.4);
        ctx.lineTo(0, ae.radius + (80 / ae.radius) * ae.radius);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();
      // Inner iris
      ctx.fillStyle = "rgba(255,220,50,0.9)";
      ctx.shadowBlur = 15;
      ctx.shadowColor = "rgba(255,200,0,0.7)";
      ctx.beginPath();
      ctx.arc(0, 0, 30, 0, Math.PI * 2);
      ctx.fill();
      // Pupil
      ctx.fillStyle = "#000000";
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.globalAlpha = 1;
    } else if (ancientEntity.warning) {
      // Warning aura on right edge
      const wPulse = 0.5 + 0.5 * Math.sin(elapsed * 4);
      ctx.globalAlpha = wPulse * 0.8;
      const wGrad = ctx.createRadialGradient(
        W - 10,
        H * 0.5,
        0,
        W - 10,
        H * 0.5,
        80,
      );
      wGrad.addColorStop(0, "rgba(200,0,255,0.7)");
      wGrad.addColorStop(1, "rgba(100,0,200,0)");
      ctx.fillStyle = wGrad;
      ctx.beginPath();
      ctx.arc(W - 10, H * 0.5, 80, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }
}

function drawMeteor(
  ctx: CanvasRenderingContext2D,
  meteor: Meteor,
  _canvasH: number,
) {
  if (meteor.phase === "warning") {
    // Red warning triangle
    const wx = meteor.warnX;
    const wy = 30;
    const pulse = 0.6 + 0.4 * Math.sin(_frameNow / 120);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = "#ff3333";
    ctx.beginPath();
    ctx.moveTo(wx, wy - 14);
    ctx.lineTo(wx - 10, wy + 6);
    ctx.lineTo(wx + 10, wy + 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#ffff00";
    ctx.font = "bold 10px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("!", wx, wy);
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    // Trajectory line
    ctx.globalAlpha = pulse * 0.5;
    ctx.strokeStyle = "#ff4444";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(wx, wy + 6);
    ctx.lineTo(wx + 60, wy + 80);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  } else if (meteor.phase === "falling") {
    // Flaming rock
    const mx = Math.round(meteor.x);
    const my = Math.round(meteor.y);
    const sz = meteor.size;

    // Flame trail
    for (let i = 0; i < 5; i++) {
      const trailAlpha = (1 - i / 5) * 0.5;
      ctx.globalAlpha = trailAlpha;
      ctx.fillStyle = i % 2 === 0 ? "#ff6600" : "#ffcc00";
      ctx.beginPath();
      ctx.ellipse(
        mx - meteor.vx * 0.012 * i,
        my - meteor.vy * 0.012 * i,
        sz * (1 - i * 0.12),
        sz * 0.6 * (1 - i * 0.12),
        Math.atan2(meteor.vy, meteor.vx),
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Rock body
    ctx.fillStyle = "#5a4030";
    ctx.beginPath();
    ctx.arc(mx, my, sz, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3a2a20";
    ctx.beginPath();
    ctx.arc(mx - sz * 0.25, my - sz * 0.2, sz * 0.3, 0, Math.PI * 2);
    ctx.fill();
    // Hot glow edge
    ctx.strokeStyle = "#ff8800";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mx, my, sz, 0, Math.PI * 2);
    ctx.stroke();
  }
}

// ─── Zone Details: Supplemental parallax layer ───────────────────────────────
function drawZoneDetails(
  ctx: CanvasRenderingContext2D,
  theme: string,
  elapsed: number,
  _cameraY: number,
  W: number,
  H: number,
  scrollOffset: number,
) {
  const trackY = H * TRACK_BASE_Y_RATIO;
  ctx.save();

  if (theme === "ground") {
    // Medieval building silhouettes far background
    ctx.fillStyle = "rgba(40,30,20,0.4)";
    const buildings = [0.08, 0.28, 0.52, 0.72, 0.88];
    for (const bx of buildings) {
      const rx = ((bx * W + scrollOffset * 0.12) % (W + 80)) - 40;
      const bh = 30 + Math.sin(bx * 13) * 12;
      const bw = 22 + Math.sin(bx * 7) * 8;
      const by = H * 0.35 + Math.sin(bx * 13) * H * 0.1 - bh;
      ctx.fillRect(rx - bw / 2, by, bw, bh);
      // triangle roof
      ctx.beginPath();
      ctx.moveTo(rx - bw / 2 - 4, by);
      ctx.lineTo(rx, by - 14);
      ctx.lineTo(rx + bw / 2 + 4, by);
      ctx.closePath();
      ctx.fill();
      // window
      ctx.fillStyle = "rgba(255,200,80,0.5)";
      ctx.fillRect(rx - 3, by + bh * 0.35, 6, 8);
      ctx.fillStyle = "rgba(40,30,20,0.4)";
    }
    // Distant tree line
    ctx.fillStyle = "rgba(20,60,15,0.5)";
    for (let i = 0; i < 8; i++) {
      const tx = ((i * 130 + 50 + scrollOffset * 0.18) % (W + 60)) - 30;
      const ty = H * 0.42 + Math.sin(i * 1.7) * H * 0.08;
      ctx.beginPath();
      ctx.arc(tx, ty - 10, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(tx - 3, ty, 6, 22);
    }
  } else if (theme === "sky") {
    // Floating islands
    ctx.fillStyle = "rgba(60,90,40,0.55)";
    const islands = [
      { ox: 0.12, oy: 0.25, w: 80, h: 18 },
      { ox: 0.55, oy: 0.15, w: 60, h: 14 },
      { ox: 0.82, oy: 0.35, w: 70, h: 16 },
    ];
    for (const isl of islands) {
      const ix = ((isl.ox * W + scrollOffset * 0.15) % (W + 100)) - 50;
      const iy = trackY * isl.oy + Math.sin(elapsed * 0.3 + isl.ox * 10) * 6;
      ctx.fillStyle = "rgba(50,70,30,0.55)";
      ctx.beginPath();
      ctx.ellipse(ix, iy + isl.h / 2, isl.w / 2, isl.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      // Grass top stripe
      ctx.fillStyle = "rgba(80,160,50,0.7)";
      ctx.fillRect(ix - isl.w / 2 + 4, iy, isl.w - 8, 5);
      // Shadow under island
      ctx.fillStyle = "rgba(0,0,0,0.1)";
      ctx.beginPath();
      ctx.ellipse(ix, iy + isl.h + 8, isl.w / 2 - 5, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (theme === "desert") {
    // Ancient temple/pyramid silhouettes at bottom
    ctx.fillStyle = "rgba(120,80,30,0.45)";
    const temples = [0.1, 0.42, 0.75];
    for (const tx of temples) {
      const rx = ((tx * W + scrollOffset * 0.1) % (W + 100)) - 50;
      const th = 50 + Math.sin(tx * 11) * 15;
      const tw = 70;
      const ty = H * 0.3 + Math.sin(tx * 11) * H * 0.08;
      // stepped pyramid
      ctx.fillRect(rx - tw / 2, ty, tw, th);
      ctx.fillRect(rx - tw / 2 + 8, ty - 15, tw - 16, 15);
      ctx.fillRect(rx - tw / 2 + 16, ty - 26, tw - 32, 11);
    }
    // Heat shimmer bands - upper sky only
    for (let s = 0; s < 3; s++) {
      const sy = H * 0.2 + s * H * 0.05 + Math.sin(elapsed * 2 + s) * 2;
      ctx.fillStyle = `rgba(255,180,80,${0.04 + s * 0.02})`;
      ctx.fillRect(0, sy, W, 3);
    }
  } else if (theme === "storm") {
    // Dark storm cloud masses at top
    ctx.fillStyle = "rgba(20,20,35,0.5)";
    for (let i = 0; i < 5; i++) {
      const cx2 = ((i * 200 + scrollOffset * 0.2) % (W + 150)) - 75;
      const cy2 = trackY * (0.05 + (i % 3) * 0.07);
      ctx.beginPath();
      ctx.ellipse(cx2, cy2, 80 + i * 20, 30 + i * 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Lightning bolts (occasional)
    if (Math.sin(elapsed * 1.8) > 0.75) {
      ctx.strokeStyle = "rgba(230,230,255,0.85)";
      ctx.lineWidth = 2;
      const lx2 = W * (0.2 + Math.sin(elapsed * 0.5) * 0.3);
      ctx.beginPath();
      ctx.moveTo(lx2, 0);
      ctx.lineTo(lx2 - 10, trackY * 0.22);
      ctx.lineTo(lx2 + 15, trackY * 0.38);
      ctx.lineTo(lx2 - 5, trackY * 0.55);
      ctx.lineTo(lx2 + 8, trackY * 0.7);
      ctx.stroke();
      ctx.globalAlpha = 0.25;
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1;
    }
    if (Math.sin(elapsed * 2.3 + 1.5) > 0.8) {
      ctx.strokeStyle = "rgba(200,200,255,0.7)";
      ctx.lineWidth = 1.5;
      const lx3 = W * 0.7;
      ctx.beginPath();
      ctx.moveTo(lx3, 0);
      ctx.lineTo(lx3 + 8, trackY * 0.3);
      ctx.lineTo(lx3 - 12, trackY * 0.5);
      ctx.stroke();
    }
  } else if (theme === "olympus") {
    // Distant golden mountain peak
    ctx.fillStyle = "rgba(200,160,50,0.25)";
    ctx.beginPath();
    ctx.moveTo(W * 0.4, trackY);
    ctx.lineTo(W * 0.6, trackY * 0.05);
    ctx.lineTo(W * 0.8, trackY);
    ctx.closePath();
    ctx.fill();
    // Pegasus silhouette (simple winged horse)
    const px2 = ((elapsed * 22 + 100) % (W + 160)) - 80;
    const py2 = trackY * 0.2 + Math.sin(elapsed * 1.2) * 12;
    ctx.fillStyle = "rgba(255,248,220,0.4)";
    ctx.save();
    ctx.translate(px2, py2);
    ctx.fillRect(-16, -5, 32, 10); // body
    ctx.fillRect(16, -9, 10, 8); // head
    const wf = Math.sin(elapsed * 4) * 0.35;
    ctx.save();
    ctx.rotate(-wf);
    ctx.fillRect(-5, -18, 10, 15);
    ctx.restore();
    ctx.save();
    ctx.rotate(wf);
    ctx.fillRect(-5, 4, 10, 15);
    ctx.restore();
    ctx.restore();
  } else if (theme === "ice") {
    // Aurora borealis bands
    const auroraColors = [
      "rgba(50,220,140,0.08)",
      "rgba(80,200,255,0.07)",
      "rgba(160,80,220,0.06)",
    ];
    for (let a = 0; a < 3; a++) {
      const ay = trackY * (0.08 + a * 0.12) + Math.sin(elapsed * 0.5 + a) * 10;
      const aGrad = ctx.createLinearGradient(0, ay - 20, 0, ay + 20);
      aGrad.addColorStop(0, "rgba(0,0,0,0)");
      aGrad.addColorStop(0.5, auroraColors[a]);
      aGrad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = aGrad;
      ctx.beginPath();
      for (let xi = 0; xi <= W; xi += W / 8) {
        const yi = ay + Math.sin(elapsed * 0.8 + xi * 0.015) * 14;
        xi === 0 ? ctx.moveTo(xi, yi - 20) : ctx.lineTo(xi, yi - 20);
      }
      for (let xi = W; xi >= 0; xi -= W / 8) {
        const yi = ay + Math.sin(elapsed * 0.8 + xi * 0.015) * 14;
        ctx.lineTo(xi, yi + 20);
      }
      ctx.closePath();
      ctx.fill();
    }
    // Ice crystal diamonds
    ctx.strokeStyle = "rgba(180,240,255,0.5)";
    ctx.lineWidth = 1;
    for (let cr = 0; cr < 6; cr++) {
      const crx = ((cr * 167 + scrollOffset * 0.12) % (W + 50)) - 25;
      const cry =
        trackY * (0.08 + (cr % 4) * 0.15) + Math.sin(elapsed * 0.4 + cr) * 8;
      const cs = 8 + (cr % 3) * 4;
      ctx.beginPath();
      ctx.moveTo(crx, cry - cs);
      ctx.lineTo(crx + cs * 0.6, cry);
      ctx.lineTo(crx, cry + cs);
      ctx.lineTo(crx - cs * 0.6, cry);
      ctx.closePath();
      ctx.stroke();
    }
  } else if (theme === "dreaming") {
    // Warped drifting geometric shapes
    const dreamColors = [
      "rgba(120,60,180,0.18)",
      "rgba(80,40,140,0.15)",
      "rgba(160,80,200,0.12)",
    ];
    for (let d = 0; d < 6; d++) {
      const dx = ((d * 143 + scrollOffset * 0.1) % (W + 80)) - 40;
      const dy =
        trackY * (0.06 + (d % 4) * 0.18) + Math.sin(elapsed * 0.25 + d) * 15;
      const dsize = 18 + (d % 4) * 8;
      ctx.fillStyle = dreamColors[d % 3];
      ctx.save();
      ctx.translate(dx, dy);
      ctx.rotate(elapsed * 0.08 + d * 0.7);
      if (d % 3 === 0) {
        ctx.beginPath();
        ctx.arc(0, 0, dsize, 0, Math.PI * 2);
        ctx.fill();
      } else if (d % 3 === 1) {
        ctx.fillRect(-dsize / 2, -dsize / 2, dsize, dsize);
      } else {
        ctx.beginPath();
        ctx.moveTo(0, -dsize);
        ctx.lineTo(dsize * 0.87, dsize * 0.5);
        ctx.lineTo(-dsize * 0.87, dsize * 0.5);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    // Melting-clock drooping rectangle
    const mcx = (W * 0.6 + scrollOffset * 0.05) % W;
    const mcy = trackY * 0.3;
    ctx.strokeStyle = "rgba(100,50,150,0.4)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(mcx - 20, mcy - 15);
    ctx.lineTo(mcx + 20, mcy - 15);
    ctx.lineTo(mcx + 20, mcy + 10);
    ctx.quadraticCurveTo(mcx + 22, mcy + 28, mcx + 15, mcy + 35);
    ctx.lineTo(mcx - 15, mcy + 35);
    ctx.quadraticCurveTo(mcx - 22, mcy + 28, mcx - 20, mcy + 10);
    ctx.closePath();
    ctx.stroke();
  } else if (theme === "alien") {
    // Background scanning beam sweeps
    const beamX = ((elapsed * 60) % (W + 100)) - 50;
    ctx.fillStyle = "rgba(80,255,80,0.04)";
    ctx.fillRect(beamX, 0, 30, trackY);
    const beamX2 = ((elapsed * 40 + W * 0.5) % (W + 100)) - 50;
    ctx.fillStyle = "rgba(120,255,120,0.03)";
    ctx.fillRect(beamX2, 0, 50, trackY);
  } else if (theme === "mirror") {
    // Ghostly echo platforms offset
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = "rgba(200,220,255,1)";
    for (let m2 = 0; m2 < 4; m2++) {
      const mx = ((m2 * W * 0.28 + scrollOffset * 0.08) % (W + 80)) - 40;
      const my = trackY * (0.4 + (m2 % 2) * 0.2);
      ctx.fillRect(mx, my, 90, 10);
    }
    ctx.globalAlpha = 1;
  } else if (theme === "space") {
    // Earth curve at very bottom
    ctx.strokeStyle = "rgba(60,120,200,0.35)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(W / 2, H + H * 0.65, H * 0.75, Math.PI + 0.2, 2 * Math.PI - 0.2);
    ctx.stroke();
    ctx.fillStyle = "rgba(30,80,160,0.1)";
    ctx.fill();
    // Satellite shapes drifting
    ctx.fillStyle = "rgba(180,180,200,0.5)";
    for (let sat = 0; sat < 3; sat++) {
      const sx =
        ((sat * 280 + elapsed * 14 * (sat % 2 === 0 ? 1 : -0.6)) % (W + 80)) -
        40;
      const sy2 = trackY * (0.12 + sat * 0.12);
      ctx.save();
      ctx.translate(sx, sy2);
      ctx.fillRect(-8, -3, 16, 6); // body
      ctx.fillRect(-18, -1, 8, 2); // left solar panel
      ctx.fillRect(10, -1, 8, 2); // right solar panel
      ctx.restore();
    }
    // Star clusters
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    for (let s = 0; s < 30; s++) {
      const sx2 = (s * 97 + scrollOffset * 0.05) % W;
      const sy3 = (s * 73 + 10) % (trackY * 0.85);
      const sr = s % 3 === 0 ? 1.5 : 1;
      ctx.beginPath();
      ctx.arc(sx2, sy3, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (theme === "beyond") {
    // Rune star patterns
    ctx.strokeStyle = "rgba(180,100,255,0.3)";
    ctx.lineWidth = 1;
    for (let rs = 0; rs < 5; rs++) {
      const rsx = ((rs * 200 + scrollOffset * 0.06) % (W + 80)) - 40;
      const rsy = trackY * (0.08 + rs * 0.14);
      const rsz = 10 + rs * 3;
      ctx.save();
      ctx.translate(rsx, rsy);
      ctx.rotate(elapsed * 0.05 + rs);
      // 6-point star
      for (let p = 0; p < 6; p++) {
        const a = (p / 6) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * rsz, Math.sin(a) * rsz);
        ctx.stroke();
      }
      ctx.restore();
    }
    // Void tendrils from edges
    ctx.strokeStyle = "rgba(60,0,80,0.35)";
    ctx.lineWidth = 2;
    for (let v = 0; v < 4; v++) {
      const vx0 = v % 2 === 0 ? 0 : W;
      const vy0 = trackY * (0.1 + v * 0.2);
      const vxEnd =
        vx0 + (v % 2 === 0 ? 80 : -80) + Math.sin(elapsed * 0.5 + v) * 20;
      const vyEnd = vy0 + Math.cos(elapsed * 0.4 + v) * 30;
      ctx.beginPath();
      ctx.moveTo(vx0, vy0);
      ctx.quadraticCurveTo(vxEnd * 0.6, vy0 + 20, vxEnd, vyEnd);
      ctx.stroke();
    }
    // Large ancient geometry (circles and triangles)
    ctx.strokeStyle = "rgba(40,0,60,0.2)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(W * 0.3, trackY * 0.4, 60, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W * 0.75, trackY * 0.25, 40, 0, Math.PI * 2);
    ctx.stroke();
    const tri_cx = W * 0.6;
    const tri_cy = trackY * 0.5;
    ctx.beginPath();
    ctx.moveTo(tri_cx, tri_cy - 50);
    ctx.lineTo(tri_cx + 43, tri_cy + 25);
    ctx.lineTo(tri_cx - 43, tri_cy + 25);
    ctx.closePath();
    ctx.stroke();
  }

  // Full-canvas atmospheric vignette - unifies the sky feel
  const atmoGrad = ctx.createLinearGradient(0, 0, 0, H);
  const zoneAtmo: Record<string, [string, string]> = {
    ground: ["rgba(30,60,120,0.06)", "rgba(20,40,100,0.12)"],
    sky: ["rgba(20,80,160,0.05)", "rgba(10,50,130,0.10)"],
    desert: ["rgba(140,80,20,0.06)", "rgba(120,60,10,0.12)"],
    storm: ["rgba(10,20,50,0.10)", "rgba(5,10,30,0.18)"],
    olympus: ["rgba(200,150,20,0.05)", "rgba(180,120,10,0.10)"],
    ice: ["rgba(100,160,220,0.06)", "rgba(80,140,210,0.12)"],
    dreaming: ["rgba(120,30,180,0.06)", "rgba(80,10,140,0.12)"],
    alien: ["rgba(50,0,80,0.10)", "rgba(20,0,50,0.16)"],
    mirror: ["rgba(150,155,175,0.05)", "rgba(130,135,160,0.10)"],
    space: ["rgba(0,5,20,0.12)", "rgba(0,2,10,0.20)"],
    beyond: ["rgba(0,0,5,0.18)", "rgba(0,0,2,0.30)"],
  };
  const atmoColors = zoneAtmo[theme] || [
    "rgba(0,0,0,0.05)",
    "rgba(0,0,0,0.10)",
  ];
  atmoGrad.addColorStop(0, atmoColors[0]);
  atmoGrad.addColorStop(1, atmoColors[1]);
  ctx.fillStyle = atmoGrad;
  ctx.fillRect(0, 0, W, H);

  ctx.restore();
}

// ─── Boss Draw Functions ──────────────────────────────────────────────────────
function drawCloudGiant(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  timer: number,
) {
  const bob = Math.sin(timer * 2.5) * 8;
  const bx = Math.round(x);
  const by = Math.round(y + bob);
  ctx.save();
  // Main puffy body
  const bodyParts = [
    { dx: 0, dy: 20, r: 45 },
    { dx: -35, dy: 30, r: 30 },
    { dx: 35, dy: 30, r: 32 },
    { dx: -20, dy: 10, r: 28 },
    { dx: 20, dy: 8, r: 26 },
    { dx: 0, dy: 0, r: 35 },
  ];
  for (const p of bodyParts) {
    ctx.fillStyle = "#ddeeff";
    ctx.beginPath();
    ctx.arc(bx + p.dx, by + p.dy, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Shadow underside
  ctx.fillStyle = "rgba(100,130,160,0.3)";
  for (const p of bodyParts) {
    ctx.beginPath();
    ctx.arc(bx + p.dx, by + p.dy + 8, p.r * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }
  // Eyes
  ctx.fillStyle = "#224466";
  ctx.beginPath();
  ctx.arc(bx - 14, by - 2, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(bx + 14, by - 2, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#aaddff";
  ctx.beginPath();
  ctx.arc(bx - 12, by - 4, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(bx + 16, by - 4, 3, 0, Math.PI * 2);
  ctx.fill();
  // Angry brows
  ctx.strokeStyle = "#224466";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(bx - 20, by - 12);
  ctx.lineTo(bx - 8, by - 8);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(bx + 20, by - 12);
  ctx.lineTo(bx + 8, by - 8);
  ctx.stroke();
  // Mouth
  ctx.beginPath();
  ctx.arc(bx, by + 14, 12, 0.3, Math.PI - 0.3);
  ctx.stroke();
  ctx.restore();
}

function drawSandWorm(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  timer: number,
) {
  const bob = Math.sin(timer * 3) * 10;
  const bx = Math.round(x);
  const by = Math.round(y + bob);
  ctx.save();
  // Segments (brown)
  const segments = 6;
  for (let i = segments; i >= 0; i--) {
    const sy = by + i * 22;
    const sr = 28 - i * 2;
    const scolor = i % 2 === 0 ? "#8B5A2B" : "#A0693A";
    ctx.fillStyle = scolor;
    ctx.beginPath();
    ctx.arc(bx + Math.sin(timer * 2 + i * 0.8) * 6, sy, sr, 0, Math.PI * 2);
    ctx.fill();
    // Segment ring detail
    ctx.strokeStyle = "#6B3A1B";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(
      bx + Math.sin(timer * 2 + i * 0.8) * 6,
      sy,
      sr - 4,
      0.2,
      Math.PI - 0.2,
    );
    ctx.stroke();
  }
  // Head
  ctx.fillStyle = "#C47A35";
  ctx.beginPath();
  ctx.arc(bx, by - 20, 34, 0, Math.PI * 2);
  ctx.fill();
  // Eyes (glowing)
  ctx.fillStyle = "#ff6600";
  ctx.beginPath();
  ctx.arc(bx - 14, by - 25, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(bx + 14, by - 25, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffcc00";
  ctx.beginPath();
  ctx.arc(bx - 12, by - 27, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(bx + 16, by - 27, 4, 0, Math.PI * 2);
  ctx.fill();
  // Mandibles
  ctx.fillStyle = "#8B5A2B";
  ctx.beginPath();
  ctx.moveTo(bx - 8, by - 8);
  ctx.lineTo(bx - 22, by + 10);
  ctx.lineTo(bx - 14, by + 10);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(bx + 8, by - 8);
  ctx.lineTo(bx + 22, by + 10);
  ctx.lineTo(bx + 14, by + 10);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawThunderEagle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  timer: number,
) {
  const bob = Math.sin(timer * 4) * 6;
  const wingFlap = Math.sin(timer * 8) * 0.3;
  const bx = Math.round(x);
  const by = Math.round(y + bob);
  ctx.save();
  // Left wing
  ctx.fillStyle = "#3a2855";
  ctx.beginPath();
  ctx.moveTo(bx - 10, by);
  ctx.quadraticCurveTo(
    bx - 60,
    by - 30 + wingFlap * 40,
    bx - 90,
    by + 20 + wingFlap * 60,
  );
  ctx.quadraticCurveTo(bx - 55, by + 30, bx - 10, by + 20);
  ctx.closePath();
  ctx.fill();
  // Right wing
  ctx.beginPath();
  ctx.moveTo(bx + 10, by);
  ctx.quadraticCurveTo(
    bx + 60,
    by - 30 + wingFlap * 40,
    bx + 90,
    by + 20 + wingFlap * 60,
  );
  ctx.quadraticCurveTo(bx + 55, by + 30, bx + 10, by + 20);
  ctx.closePath();
  ctx.fill();
  // Wing lightning highlights
  ctx.strokeStyle = "#8855ff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bx - 15, by + 5);
  ctx.lineTo(bx - 45, by - 10 + wingFlap * 20);
  ctx.lineTo(bx - 38, by - 5 + wingFlap * 25);
  ctx.lineTo(bx - 70, by + 10 + wingFlap * 40);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(bx + 15, by + 5);
  ctx.lineTo(bx + 45, by - 10 + wingFlap * 20);
  ctx.lineTo(bx + 38, by - 5 + wingFlap * 25);
  ctx.lineTo(bx + 70, by + 10 + wingFlap * 40);
  ctx.stroke();
  // Body
  ctx.fillStyle = "#4a3568";
  ctx.beginPath();
  ctx.ellipse(bx, by + 5, 18, 26, 0, 0, Math.PI * 2);
  ctx.fill();
  // Head
  ctx.fillStyle = "#5a4080";
  ctx.beginPath();
  ctx.arc(bx, by - 16, 18, 0, Math.PI * 2);
  ctx.fill();
  // Beak (hooked)
  ctx.fillStyle = "#ffcc00";
  ctx.beginPath();
  ctx.moveTo(bx - 3, by - 12);
  ctx.lineTo(bx + 3, by - 12);
  ctx.lineTo(bx + 14, by - 8);
  ctx.lineTo(bx + 10, by - 4);
  ctx.closePath();
  ctx.fill();
  // Eyes (electric yellow)
  ctx.fillStyle = "#ffff00";
  ctx.beginPath();
  ctx.arc(bx - 8, by - 18, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(bx + 8, by - 18, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.arc(bx - 7, by - 18, 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(bx + 9, by - 18, 2, 0, Math.PI * 2);
  ctx.fill();
  // Crown feathers
  ctx.fillStyle = "#7755aa";
  for (let i = -2; i <= 2; i++) {
    ctx.fillRect(Math.round(bx + i * 6 - 2), by - 34 + Math.abs(i) * 4, 4, 10);
  }
  ctx.restore();
}

function drawAlienShip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  timer: number,
  tractorBeam: boolean,
) {
  const bob = Math.sin(timer * 2) * 5;
  const bx = Math.round(x);
  const by = Math.round(y + bob);
  ctx.save();
  // Glow aura
  const glow = ctx.createRadialGradient(bx, by, 20, bx, by, 80);
  glow.addColorStop(0, "rgba(0,220,180,0.15)");
  glow.addColorStop(1, "rgba(0,220,180,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(bx, by, 80, 0, Math.PI * 2);
  ctx.fill();
  // Saucer body
  ctx.fillStyle = "#5a7a8a";
  ctx.beginPath();
  ctx.ellipse(bx, by + 8, 65, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  // Saucer dome
  ctx.fillStyle = "#3a5565";
  ctx.beginPath();
  ctx.ellipse(bx, by - 4, 38, 22, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  // Dome glass
  ctx.fillStyle = "rgba(0,200,200,0.3)";
  ctx.beginPath();
  ctx.ellipse(bx, by - 5, 32, 18, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(200,255,255,0.15)";
  ctx.beginPath();
  ctx.ellipse(bx - 10, by - 12, 12, 7, -0.3, Math.PI, Math.PI * 2);
  ctx.fill();
  // Lights around rim
  const lightColors = ["#ff4444", "#44ff88", "#4488ff", "#ffcc44", "#ff44ff"];
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + timer * 1.5;
    const lx = bx + Math.cos(angle) * 52;
    const ly = by + 8 + Math.sin(angle) * 12;
    const pulse = 0.6 + 0.4 * Math.sin(timer * 5 + i * 0.8);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = lightColors[i % lightColors.length];
    ctx.beginPath();
    ctx.arc(Math.round(lx), Math.round(ly), 4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // Bottom panel with engine glow
  ctx.fillStyle = "#2a4050";
  ctx.beginPath();
  ctx.ellipse(bx, by + 18, 30, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(0,180,180,0.6)";
  ctx.beginPath();
  ctx.ellipse(bx, by + 18, 20, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  // Tractor beam
  if (tractorBeam) {
    const beamAlpha = 0.15 + 0.1 * Math.sin(timer * 8);
    ctx.globalAlpha = beamAlpha;
    ctx.fillStyle = "#00ffcc";
    ctx.beginPath();
    ctx.moveTo(bx - 20, by + 26);
    ctx.lineTo(bx + 20, by + 26);
    ctx.lineTo(bx + 50, by + 180);
    ctx.lineTo(bx - 50, by + 180);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.4;
    ctx.strokeStyle = "#00ffcc";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(bx - 20, by + 26);
    ctx.lineTo(bx - 50, by + 180);
    ctx.moveTo(bx + 20, by + 26);
    ctx.lineTo(bx + 50, by + 180);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

function drawPauseOverlay(ctx: CanvasRenderingContext2D, W: number, H: number) {
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.textAlign = "center";
  ctx.fillStyle = "#00e8ff";
  ctx.font = "bold 52px 'JetBrains Mono', monospace";
  ctx.shadowColor = "#00e8ff";
  ctx.shadowBlur = 20;
  ctx.fillText("PAUSED", W / 2, H / 2 - 20);
  ctx.shadowBlur = 0;
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ctx.font = "18px 'JetBrains Mono', monospace";
  ctx.fillText("Press P or ESC to resume", W / 2, H / 2 + 28);
  ctx.restore();
}

function drawBossHealthBar(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  health: number,
  maxHealth: number,
  bossType: string,
  timer: number,
) {
  const barW = Math.min(canvasW * 0.5, 400);
  const barH = 18;
  const bx = (canvasW - barW) / 2;
  const by = 46;
  const ratio = Math.max(0, health / maxHealth);
  const pulse = 0.8 + 0.2 * Math.sin(timer * 6);
  // Background
  ctx.fillStyle = "rgba(0,0,0,0.7)";
  ctx.fillRect(
    Math.round(bx - 4),
    Math.round(by - 4),
    Math.round(barW + 8),
    barH + 8 + 16,
  );
  // Boss name
  ctx.font = "bold 11px 'JetBrains Mono', monospace";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#ff4444";
  const bossNames: Record<string, string> = {
    "cloud-giant": "☁ CLOUD GIANT",
    "sand-worm": "🐛 SAND WORM",
    "thunder-eagle": "⚡ THUNDER EAGLE",
    "alien-ship": "🛸 ALIEN SHIP",
  };
  ctx.fillText(
    bossNames[bossType] ?? "BOSS",
    Math.round(bx),
    Math.round(by - 2),
  );
  // Bar bg
  ctx.fillStyle = "#330000";
  ctx.fillRect(Math.round(bx), Math.round(by + 12), Math.round(barW), barH);
  // Bar fill
  const barColor =
    ratio > 0.5 ? "#ff4444" : ratio > 0.25 ? "#ff8800" : "#ffcc00";
  ctx.globalAlpha = pulse;
  ctx.fillStyle = barColor;
  ctx.fillRect(
    Math.round(bx),
    Math.round(by + 12),
    Math.round(barW * ratio),
    barH,
  );
  ctx.globalAlpha = 1;
  // Bar border
  ctx.strokeStyle = "#ff6666";
  ctx.lineWidth = 2;
  ctx.strokeRect(Math.round(bx), Math.round(by + 12), Math.round(barW), barH);
}

function drawBossProjectile(ctx: CanvasRenderingContext2D, p: BossProjectile) {
  ctx.save();
  ctx.fillStyle = p.color;
  ctx.beginPath();
  ctx.arc(Math.round(p.x), Math.round(p.y), p.size, 0, Math.PI * 2);
  ctx.fill();
  // Glow
  ctx.globalAlpha = 0.3;
  ctx.beginPath();
  ctx.arc(Math.round(p.x), Math.round(p.y), p.size + 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ─── New Hazard Draw Functions ────────────────────────────────────────────────
function drawVulture(
  ctx: CanvasRenderingContext2D,
  v: Vulture,
  elapsed: number,
) {
  const vx = Math.round(v.x);
  const vy = Math.round(v.baseY + Math.sin(v.phase) * 40);
  const wingAnim = Math.sin(elapsed * 5 + v.phase) * 0.4;
  ctx.save();
  // Hunched body
  ctx.fillStyle = "#2a1a0a";
  ctx.beginPath();
  ctx.ellipse(vx, vy + 4, 14, 10, 0.2, 0, Math.PI * 2);
  ctx.fill();
  // Left wing (drooping)
  ctx.fillStyle = "#1a1010";
  ctx.beginPath();
  ctx.moveTo(vx - 4, vy);
  ctx.quadraticCurveTo(
    vx - 30,
    vy - 12 + wingAnim * 30,
    vx - 40,
    vy + 16 + wingAnim * 20,
  );
  ctx.quadraticCurveTo(vx - 28, vy + 18, vx - 6, vy + 10);
  ctx.closePath();
  ctx.fill();
  // Right wing
  ctx.beginPath();
  ctx.moveTo(vx + 4, vy);
  ctx.quadraticCurveTo(
    vx + 30,
    vy - 12 + wingAnim * 30,
    vx + 40,
    vy + 16 + wingAnim * 20,
  );
  ctx.quadraticCurveTo(vx + 28, vy + 18, vx + 6, vy + 10);
  ctx.closePath();
  ctx.fill();
  // Neck
  ctx.fillStyle = "#3a2010";
  ctx.beginPath();
  ctx.ellipse(vx, vy - 8, 5, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  // Head
  ctx.fillStyle = "#4a1a0a";
  ctx.beginPath();
  ctx.arc(vx, vy - 18, 8, 0, Math.PI * 2);
  ctx.fill();
  // Hooked beak
  ctx.fillStyle = "#8a7030";
  ctx.beginPath();
  ctx.moveTo(vx - 3, vy - 16);
  ctx.lineTo(vx + 3, vy - 16);
  ctx.lineTo(vx + 12, vy - 12);
  ctx.lineTo(vx + 9, vy - 8);
  ctx.lineTo(vx + 4, vy - 11);
  ctx.closePath();
  ctx.fill();
  // Eye (red)
  ctx.fillStyle = "#cc2200";
  ctx.beginPath();
  ctx.arc(vx + 3, vy - 20, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawTornado(
  ctx: CanvasRenderingContext2D,
  t: Tornado,
  elapsed: number,
) {
  ctx.save();
  const tx = Math.round(t.x);
  const ty = Math.round(t.y);
  const rotation = elapsed * 3;
  // Draw spinning cone (wide bottom, narrow top)
  const steps = 12;
  for (let i = 0; i < steps; i++) {
    const frac = i / steps;
    const yPos = ty + t.h * (1 - frac);
    const halfW = (t.w / 2) * frac + 3;
    const alpha = 0.25 + frac * 0.35;
    const hue = i % 2 === 0 ? "200,220,240" : "180,200,220";
    ctx.globalAlpha = alpha;
    ctx.fillStyle = `rgb(${hue})`;
    ctx.beginPath();
    ctx.ellipse(
      tx + Math.sin(rotation + frac * Math.PI * 4) * 6,
      yPos,
      halfW,
      4,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  // Debris particles around bottom
  ctx.globalAlpha = 0.5;
  for (let i = 0; i < 8; i++) {
    const debAngle = rotation * 1.5 + i * (Math.PI / 4);
    const debR = t.w / 2 + 5;
    const debX = tx + Math.cos(debAngle) * debR;
    const debY = ty + t.h + Math.sin(debAngle * 0.5) * 6;
    ctx.fillStyle = i % 2 === 0 ? "#8a7040" : "#aaa";
    ctx.fillRect(Math.round(debX - 2), Math.round(debY - 2), 4, 4);
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawBlackHole(
  ctx: CanvasRenderingContext2D,
  bh: BlackHole,
  elapsed: number,
) {
  const bx = Math.round(bh.x);
  const by = Math.round(bh.y);
  const r = bh.radius;
  ctx.save();
  // Outer distortion ring glow
  const outerGrad = ctx.createRadialGradient(bx, by, r * 0.6, bx, by, r * 2);
  outerGrad.addColorStop(0, "rgba(120,0,180,0.25)");
  outerGrad.addColorStop(0.5, "rgba(60,0,100,0.12)");
  outerGrad.addColorStop(1, "rgba(20,0,40,0)");
  ctx.fillStyle = outerGrad;
  ctx.beginPath();
  ctx.arc(bx, by, r * 2, 0, Math.PI * 2);
  ctx.fill();
  // Purple accretion ring
  ctx.strokeStyle = "#9922ff";
  ctx.lineWidth = 4;
  ctx.globalAlpha = 0.7 + 0.3 * Math.sin(elapsed * 4);
  ctx.beginPath();
  ctx.ellipse(bx, by, r + 14, (r + 14) * 0.3, elapsed * 0.5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "#cc44ff";
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.4;
  ctx.beginPath();
  ctx.ellipse(
    bx,
    by,
    r + 22,
    (r + 22) * 0.28,
    elapsed * 0.5 + 0.3,
    0,
    Math.PI * 2,
  );
  ctx.stroke();
  ctx.globalAlpha = 1;
  // Dark center
  const innerGrad = ctx.createRadialGradient(bx, by, 0, bx, by, r);
  innerGrad.addColorStop(0, "rgba(0,0,0,1)");
  innerGrad.addColorStop(0.7, "rgba(5,0,15,0.95)");
  innerGrad.addColorStop(1, "rgba(20,0,40,0.8)");
  ctx.fillStyle = innerGrad;
  ctx.beginPath();
  ctx.arc(bx, by, r, 0, Math.PI * 2);
  ctx.fill();
  // Distortion lines radiating out
  ctx.globalAlpha = 0.3;
  ctx.strokeStyle = "#6600aa";
  ctx.lineWidth = 1;
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + elapsed * 0.8;
    ctx.beginPath();
    ctx.moveTo(bx + Math.cos(angle) * r, by + Math.sin(angle) * r * 0.6);
    ctx.lineTo(
      bx + Math.cos(angle) * (r + 25),
      by + Math.sin(angle) * (r + 25) * 0.6,
    );
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.restore();
}

// ─── Vehicle Select Preview Component ────────────────────────────────────────

// ─── Sky Rider Pixel Art Canvas ──────────────────────────────────────────────

function _SkyRiderSVG({ variant }: { variant: "dark-suit" | "white-suit" }) {
  const isDark = variant === "dark-suit";

  // Anime color palette
  const suitBase = isDark ? "#0d0d1f" : "#e8e8f0";
  const suitMid = isDark ? "#1a1a38" : "#c8c8d8";
  const suitLight = isDark ? "#2a2a58" : "#f8f8ff";
  const armorPlate = isDark ? "#1e1e40" : "#d0d0e8";
  const armorEdge = isDark ? "#3a3aff" : "#ffffff";
  const helmetBase = isDark ? "#f0f0e8" : "#0d0d1f";
  const helmetMid = isDark ? "#c8c8c0" : "#1a1a38";
  const helmetEdge = isDark ? "#ffffff" : "#3a3aff";
  const visorCol = "#001428";
  const visorGlow1 = isDark ? "#00ffff" : "#00aaff";
  const visorGlow2 = isDark ? "#0088ff" : "#0044cc";
  const accentLine = isDark ? "#00ffff" : "#ffffff";
  const energyCol = isDark ? "rgba(0,255,255,0.7)" : "rgba(180,220,255,0.8)";
  const bootCol = isDark ? "#06060f" : "#0a0a1e";
  const scarfCol = isDark ? "#cc0022" : "#0044cc";

  // dark-suit faces RIGHT, white-suit faces LEFT (mirror)
  const flip = !isDark ? "scale(-1,1) translate(-120,0)" : undefined;

  return (
    <svg
      role="img"
      aria-label="Sky Rider"
      viewBox="0 0 120 320"
      style={{
        width: "100%",
        height: "100%",
        display: "block",
        imageRendering: "pixelated",
      }}
      preserveAspectRatio="xMidYMax meet"
    >
      <defs>
        <filter
          id={`glow-${variant}`}
          x="-40%"
          y="-40%"
          width="180%"
          height="180%"
        >
          <feGaussianBlur stdDeviation="3" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <linearGradient
          id={`visorGrad-${variant}`}
          x1="0%"
          y1="0%"
          x2="100%"
          y2="100%"
        >
          <stop offset="0%" stopColor={visorGlow1} stopOpacity="0.9" />
          <stop offset="50%" stopColor={visorGlow2} stopOpacity="0.6" />
          <stop offset="100%" stopColor={visorCol} stopOpacity="1" />
        </linearGradient>
        <linearGradient
          id={`suitGrad-${variant}`}
          x1="0%"
          y1="0%"
          x2="100%"
          y2="100%"
        >
          <stop offset="0%" stopColor={suitLight} />
          <stop offset="60%" stopColor={suitMid} />
          <stop offset="100%" stopColor={suitBase} />
        </linearGradient>
        <linearGradient
          id={`helmGrad-${variant}`}
          x1="20%"
          y1="0%"
          x2="80%"
          y2="100%"
        >
          <stop offset="0%" stopColor={helmetEdge} />
          <stop offset="40%" stopColor={helmetBase} />
          <stop offset="100%" stopColor={helmetMid} />
        </linearGradient>
      </defs>

      <g transform={flip}>
        {/* ── ENERGY AURA (behind everything) ── */}
        <ellipse
          cx="60"
          cy="310"
          rx="38"
          ry="8"
          fill={energyCol}
          opacity="0.35"
        />
        {/* Energy speed lines */}
        <line
          x1="8"
          y1="200"
          x2="0"
          y2="195"
          stroke={accentLine}
          strokeWidth="1.5"
          opacity="0.5"
        />
        <line
          x1="8"
          y1="210"
          x2="-5"
          y2="207"
          stroke={accentLine}
          strokeWidth="1"
          opacity="0.35"
        />
        <line
          x1="10"
          y1="220"
          x2="2"
          y2="218"
          stroke={accentLine}
          strokeWidth="0.8"
          opacity="0.25"
        />
        <line
          x1="8"
          y1="240"
          x2="0"
          y2="237"
          stroke={accentLine}
          strokeWidth="1.2"
          opacity="0.4"
        />
        <line
          x1="10"
          y1="260"
          x2="1"
          y2="258"
          stroke={accentLine}
          strokeWidth="1"
          opacity="0.3"
        />

        {/* ── SCARF / FLOWING ELEMENT ── */}
        <path
          d="M72,88 Q95,100 105,120 Q110,140 100,155 Q92,165 85,158"
          fill="none"
          stroke={scarfCol}
          strokeWidth="4"
          opacity="0.9"
        />
        <path
          d="M72,88 Q97,102 108,125 Q114,148 102,162"
          fill="none"
          stroke={scarfCol}
          strokeWidth="2"
          opacity="0.5"
        />

        {/* ── LEGS ── */}
        {/* Right leg (front) */}
        <polygon
          points="60,230 78,230 82,280 76,285 62,285 56,280"
          fill={`url(#suitGrad-${variant})`}
        />
        {/* Right leg armor plate */}
        <polygon
          points="62,235 76,235 79,255 60,255"
          fill={armorPlate}
          opacity="0.8"
        />
        <line
          x1="62"
          y1="235"
          x2="79"
          y2="255"
          stroke={armorEdge}
          strokeWidth="0.8"
          opacity="0.6"
        />
        {/* Left leg (back, slightly darker) */}
        <polygon
          points="44,228 62,228 66,278 60,283 46,283 40,278"
          fill={suitMid}
          opacity="0.85"
        />

        {/* ── BOOTS ── */}
        {/* Right boot */}
        <polygon
          points="56,280 82,280 86,300 84,308 54,308 50,300"
          fill={bootCol}
        />
        <polygon
          points="58,280 80,280 82,293 57,293"
          fill={armorPlate}
          opacity="0.7"
        />
        <line
          x1="58"
          y1="280"
          x2="82"
          y2="280"
          stroke={armorEdge}
          strokeWidth="1.2"
        />
        {/* Boot toe cap */}
        <polygon
          points="50,300 86,300 88,308 48,308"
          fill={isDark ? "#141428" : "#1a1a38"}
        />
        <line
          x1="50"
          y1="300"
          x2="86"
          y2="300"
          stroke={armorEdge}
          strokeWidth="0.8"
          opacity="0.7"
        />
        {/* Left boot */}
        <polygon
          points="40,278 66,278 70,298 68,306 38,306 34,298"
          fill={isDark ? "#06060c" : "#080818"}
        />
        <line
          x1="40"
          y1="278"
          x2="66"
          y2="278"
          stroke={armorEdge}
          strokeWidth="1"
          opacity="0.5"
        />

        {/* ── TORSO ── */}
        <polygon
          points="32,140 88,140 92,230 28,230"
          fill={`url(#suitGrad-${variant})`}
        />
        {/* Chest center panel */}
        <polygon points="46,145 74,145 78,185 42,185" fill={armorPlate} />
        <polygon
          points="48,147 72,147 74,168 46,168"
          fill={suitLight}
          opacity="0.15"
        />
        {/* Chest emblem line */}
        <line
          x1="60"
          y1="147"
          x2="60"
          y2="183"
          stroke={accentLine}
          strokeWidth="1.5"
          opacity="0.8"
        />
        <line
          x1="46"
          y1="165"
          x2="74"
          y2="165"
          stroke={accentLine}
          strokeWidth="1"
          opacity="0.6"
        />
        {/* Anime tech-lines on torso */}
        <line
          x1="32"
          y1="200"
          x2="92"
          y2="200"
          stroke={armorEdge}
          strokeWidth="0.8"
          opacity="0.4"
        />
        <line
          x1="33"
          y1="215"
          x2="91"
          y2="215"
          stroke={armorEdge}
          strokeWidth="0.6"
          opacity="0.3"
        />
        {/* Side armor edges */}
        <line
          x1="32"
          y1="140"
          x2="28"
          y2="230"
          stroke={armorEdge}
          strokeWidth="1.2"
          opacity="0.5"
        />
        <line
          x1="88"
          y1="140"
          x2="92"
          y2="230"
          stroke={armorEdge}
          strokeWidth="1.2"
          opacity="0.5"
        />

        {/* ── SHOULDER PAULDRONS ── */}
        {/* Right shoulder (forward-facing, large) */}
        <polygon
          points="88,140 108,130 118,145 114,168 92,170"
          fill={armorPlate}
        />
        <polygon
          points="90,140 108,131 116,145 113,162 92,162"
          fill={suitLight}
          opacity="0.12"
        />
        <line
          x1="88"
          y1="140"
          x2="108"
          y2="130"
          stroke={armorEdge}
          strokeWidth="1.5"
          opacity="0.9"
        />
        <line
          x1="108"
          y1="130"
          x2="118"
          y2="145"
          stroke={armorEdge}
          strokeWidth="1.2"
          opacity="0.8"
        />
        <line
          x1="92"
          y1="170"
          x2="114"
          y2="168"
          stroke={accentLine}
          strokeWidth="1"
          opacity="0.7"
        />
        {/* Shoulder spike */}
        <polygon
          points="108,130 116,122 120,128 118,145"
          fill={armorPlate}
          opacity="0.9"
        />
        <line
          x1="108"
          y1="130"
          x2="116"
          y2="122"
          stroke={armorEdge}
          strokeWidth="2"
          opacity="0.95"
        />
        {/* Left shoulder (back, smaller) */}
        <polygon
          points="32,140 14,132 8,148 12,168 30,170"
          fill={suitMid}
          opacity="0.8"
        />
        <line
          x1="32"
          y1="140"
          x2="14"
          y2="132"
          stroke={armorEdge}
          strokeWidth="1"
          opacity="0.6"
        />

        {/* ── ARMS ── */}
        {/* Right arm */}
        <polygon points="92,165 114,165 116,210 94,215" fill={suitMid} />
        <polygon
          points="94,167 112,167 113,190 95,192"
          fill={armorPlate}
          opacity="0.7"
        />
        <line
          x1="94"
          y1="167"
          x2="113"
          y2="190"
          stroke={armorEdge}
          strokeWidth="0.8"
          opacity="0.5"
        />
        {/* Left arm */}
        <polygon
          points="28,165 12,168 10,210 26,212"
          fill={suitBase}
          opacity="0.9"
        />

        {/* ── GLOVES ── */}
        {/* Right glove */}
        <polygon points="92,212 118,210 120,228 95,230" fill={bootCol} />
        <line
          x1="92"
          y1="212"
          x2="118"
          y2="210"
          stroke={armorEdge}
          strokeWidth="1.2"
        />
        {/* Fist knuckle lines */}
        <line
          x1="100"
          y1="212"
          x2="100"
          y2="228"
          stroke={armorEdge}
          strokeWidth="0.7"
          opacity="0.5"
        />
        <line
          x1="107"
          y1="211"
          x2="107"
          y2="228"
          stroke={armorEdge}
          strokeWidth="0.7"
          opacity="0.5"
        />
        <line
          x1="113"
          y1="210"
          x2="113"
          y2="228"
          stroke={armorEdge}
          strokeWidth="0.7"
          opacity="0.5"
        />
        {/* Left glove */}
        <polygon
          points="6,208 26,210 26,228 4,226"
          fill={isDark ? "#08080f" : "#0a0a1c"}
          opacity="0.9"
        />

        {/* ── HELMET ── */}
        {/* Main helmet dome — anime angular style */}
        <polygon
          points="42,18 78,18 96,28 108,46 106,72 96,88 78,98 42,98 24,88 14,72 12,46 24,28"
          fill={`url(#helmGrad-${variant})`}
        />
        {/* Helmet shadow side */}
        <polygon
          points="42,18 60,18 52,28 36,46 28,72 30,88 24,88 14,72 12,46 24,28"
          fill={helmetMid}
          opacity="0.5"
        />
        {/* Helmet highlight */}
        <polygon
          points="68,18 96,28 104,46 96,38 82,24 74,20"
          fill={helmetEdge}
          opacity="0.2"
        />

        {/* Anime top-fin / crest */}
        <polygon points="50,8 70,8 74,20 46,20" fill={helmetBase} />
        <polygon
          points="54,0 66,0 70,10 50,10"
          fill={helmetEdge}
          opacity="0.8"
        />
        <line
          x1="54"
          y1="0"
          x2="66"
          y2="0"
          stroke={accentLine}
          strokeWidth="1.5"
          opacity="0.9"
        />
        {/* Side swept fins */}
        <polygon
          points="108,46 120,38 122,52 112,58"
          fill={helmetBase}
          opacity="0.9"
        />
        <line
          x1="108"
          y1="46"
          x2="120"
          y2="38"
          stroke={armorEdge}
          strokeWidth="1.5"
        />

        {/* VISOR — wide angular anime style */}
        <polygon
          points="18,52 102,52 108,72 12,72"
          fill={`url(#visorGrad-${variant})`}
        />
        {/* Visor top bright edge */}
        <polygon
          points="18,52 102,52 104,56 16,56"
          fill={visorGlow1}
          opacity="0.95"
        />
        {/* Visor bottom edge glow */}
        <polygon
          points="12,68 108,68 108,72 12,72"
          fill={visorGlow1}
          opacity="0.6"
        />
        {/* Visor center reflection */}
        <polygon
          points="42,53 72,53 75,58 40,58"
          fill={visorGlow1}
          opacity="0.25"
        />
        {/* Visor scan line */}
        <line
          x1="15"
          y1="62"
          x2="106"
          y2="62"
          stroke={visorGlow1}
          strokeWidth="1"
          opacity="0.4"
        />

        {/* Brow ridge — angular, protruding */}
        <polygon points="14,48 106,48 110,54 10,54" fill={helmetMid} />
        <line
          x1="14"
          y1="48"
          x2="106"
          y2="48"
          stroke={armorEdge}
          strokeWidth="1.5"
        />

        {/* Chin guard */}
        <polygon points="30,88 90,88 96,100 24,100" fill={helmetBase} />
        <polygon
          points="32,90 88,90 92,98 28,98"
          fill={helmetMid}
          opacity="0.5"
        />

        {/* Neck */}
        <rect x="48" y="98" width="24" height="16" fill={suitMid} />
        <line
          x1="48"
          y1="98"
          x2="48"
          y2="114"
          stroke={armorEdge}
          strokeWidth="0.8"
          opacity="0.5"
        />
        <line
          x1="72"
          y1="98"
          x2="72"
          y2="114"
          stroke={armorEdge}
          strokeWidth="0.8"
          opacity="0.5"
        />

        {/* ── VISOR GLOW EFFECT ── */}
        <polygon
          points="18,52 102,52 108,72 12,72"
          fill={visorGlow1}
          opacity="0.08"
          filter={`url(#glow-${variant})`}
        />

        {/* ── COLLAR / NECK ARMOR ── */}
        <polygon points="38,114 82,114 88,140 32,140" fill={armorPlate} />
        <line
          x1="38"
          y1="114"
          x2="82"
          y2="114"
          stroke={armorEdge}
          strokeWidth="1.5"
          opacity="0.8"
        />
        <line
          x1="60"
          y1="114"
          x2="60"
          y2="140"
          stroke={accentLine}
          strokeWidth="1"
          opacity="0.5"
        />

        {/* ── KNEE ARMOR ── */}
        <polygon points="56,255 78,255 82,268 52,268" fill={armorPlate} />
        <line
          x1="56"
          y1="255"
          x2="78"
          y2="255"
          stroke={armorEdge}
          strokeWidth="1.5"
        />
        <polygon
          points="58,255 76,255 78,262 56,262"
          fill={suitLight}
          opacity="0.15"
        />
        {/* Knee spike */}
        <polygon points="64,255 70,255 67,248" fill={armorEdge} opacity="0.8" />
      </g>
    </svg>
  );
}
function VehiclePreviewCanvas({
  vehicle,
  paintColor = "default",
  decal = "none",
}: { vehicle: VehicleConfig; paintColor?: string; decal?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    const W = canvas.width;
    const H = canvas.height;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, "#0a0a1a");
    g.addColorStop(1, "#0f1a2a");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#3a6e4a";
    ctx.fillRect(0, H - 14, W, 14);
    ctx.fillStyle = "#4abe6a";
    ctx.fillRect(0, H - 14, W, 4);
    const vx = W / 2 - vehicle.w / 2;
    const vy = H - 14 - vehicle.h;
    drawVehicle(ctx, vx, vy, 0, vehicle, 0, 0, 0, 0, 0, paintColor, decal);
  }, [vehicle, paintColor, decal]);
  return (
    <canvas
      ref={ref}
      width={100}
      height={60}
      style={{
        imageRendering: "pixelated",
        border: "1px solid rgba(0,232,255,0.2)",
        display: "block",
      }}
    />
  );
}

// ─── Stat Bar Component ───────────────────────────────────────────────────────────
function StatBar({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className="font-mono text-xs w-20"
        style={{ color: "#667788", letterSpacing: "0.05em" }}
      >
        {label}
      </span>
      <div className="flex gap-1">
        {([1, 2, 3, 4, 5] as const).map((dot) => (
          <div
            key={dot}
            style={{
              width: 10,
              height: 10,
              background: dot <= value ? "#00e8ff" : "#1a2a3a",
              border: `1px solid ${dot <= value ? "#00e8ff88" : "#334455"}`,
              boxShadow: dot <= value ? "0 0 4px #00e8ff66" : "none",
            }}
          />
        ))}
      </div>
    </div>
  );
}

// ─── Upgrade Shop Component ───────────────────────────────────────────────────
interface UpgradeShopProps {
  savedCoins: number;
  upgrades: Upgrades;
  onBuy: (
    type:
      | "betterTires"
      | "engineTune"
      | "helmet"
      | "coinMagnet"
      | "armorPlates"
      | "fuelReserve"
      | "turboDash",
  ) => void;
  onContinue: () => void;
}

function UpgradeShop({
  savedCoins,
  upgrades,
  onBuy,
  onContinue,
}: UpgradeShopProps) {
  const shopCategories = [
    {
      label: "⚡ PERFORMANCE",
      items: [
        {
          key: "betterTires" as const,
          label: "BETTER TIRES",
          desc: "Jump height +8% per level",
          cost: 25,
          stacks: upgrades.betterTires,
          maxStacks: 5,
          icon: "🏎️",
        },
        {
          key: "engineTune" as const,
          label: "ENGINE BOOST",
          desc: "Speed ramp +12% per level",
          cost: 35,
          stacks: upgrades.engineTune,
          maxStacks: 5,
          icon: "⚙️",
        },
        {
          key: "turboDash" as const,
          label: "TURBO DASH",
          desc: "Press S / ↓ to burst to 2× speed for 0.4s — great for clearing wide gaps. Cooldown shortens each level.",
          cost: 45,
          stacks: upgrades.turboDash,
          maxStacks: 3,
          icon: "💨",
        },
      ],
    },
    {
      label: "🛡 SURVIVAL",
      items: [
        {
          key: "helmet" as const,
          label: "HELMET",
          desc: "Start each run with a Shield",
          cost: 50,
          stacks: upgrades.helmet ? 1 : 0,
          maxStacks: 1,
          icon: "🪖",
        },
        {
          key: "armorPlates" as const,
          label: "ARMOR PLATES",
          desc: "Absorb one fatal hit per stack before dying",
          cost: 60,
          stacks: upgrades.armorPlates,
          maxStacks: 3,
          icon: "🔩",
        },
      ],
    },
    {
      label: "🔧 UTILITY",
      items: [
        {
          key: "coinMagnet" as const,
          label: "COIN MAGNET",
          desc: "Coin collection radius +30% per level",
          cost: 40,
          stacks: upgrades.coinMagnet,
          maxStacks: 3,
          icon: "🧲",
        },
        {
          key: "fuelReserve" as const,
          label: "FUEL RESERVE",
          desc: "Slowmo power-up lasts 25% longer per level",
          cost: 35,
          stacks: upgrades.fuelReserve,
          maxStacks: 3,
          icon: "⛽",
        },
      ],
    },
  ];

  return (
    <div
      className="absolute inset-0 flex flex-col items-center justify-center z-20"
      style={{ background: "rgba(0,0,0,0.88)" }}
    >
      {/* Scanlines */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,0,0,0.12) 2px, rgba(0,0,0,0.12) 4px)",
        }}
      />
      <div
        className="relative flex flex-col items-center gap-5 w-full max-w-lg mx-4 px-6 py-7"
        style={{
          background: "rgba(4,8,20,0.98)",
          border: "2px solid #FFD700",
          boxShadow:
            "0 0 40px rgba(255,215,0,0.15), inset 0 0 20px rgba(0,0,0,0.5)",
        }}
      >
        {/* Title */}
        <div
          className="font-mono font-bold tracking-[0.3em] text-2xl"
          style={{
            color: "#FFD700",
            textShadow: "0 0 16px #FFD70088, 2px 2px 0 #6B4914",
          }}
        >
          UPGRADE SHOP
        </div>

        {/* Coins */}
        <div
          className="font-mono text-sm"
          style={{
            background: "rgba(255,215,0,0.08)",
            border: "1px solid #FFD70044",
            padding: "6px 20px",
            color: "#FFD700",
          }}
        >
          🪙 {savedCoins} coins available
        </div>

        {/* Items grouped by category */}
        <div
          className="flex flex-col gap-4 w-full overflow-y-auto"
          style={{ maxHeight: "60vh" }}
        >
          {shopCategories.map((cat) => (
            <div key={cat.label}>
              <div
                className="font-mono text-xs tracking-[0.25em] px-2 pb-1 mb-2"
                style={{
                  color: "#ffcc00",
                  borderBottom: "1px solid #ffcc0033",
                  letterSpacing: "0.2em",
                }}
              >
                {cat.label}
              </div>
              <div className="flex flex-col gap-2">
                {cat.items.map((item) => {
                  const maxed = item.stacks >= item.maxStacks;
                  const cantAfford = savedCoins < item.cost;
                  const disabled = maxed || cantAfford;
                  const stackDisplay =
                    item.maxStacks === 1
                      ? item.stacks === 1
                        ? "OWNED"
                        : ""
                      : `${item.stacks}/${item.maxStacks}`;

                  return (
                    <div
                      key={item.key}
                      className="flex items-center gap-3 p-2.5"
                      style={{
                        background: maxed
                          ? "rgba(255,215,0,0.06)"
                          : "rgba(255,255,255,0.03)",
                        border: `1px solid ${maxed ? "#FFD70055" : "#2a3a4a"}`,
                      }}
                    >
                      <div className="text-xl">{item.icon}</div>
                      <div className="flex-1 min-w-0">
                        <div
                          className="font-mono font-bold text-xs tracking-wider flex items-center gap-1.5"
                          style={{ color: maxed ? "#FFD700" : "#aaddee" }}
                        >
                          {item.label}
                          {maxed ? (
                            <span
                              className="px-1.5 py-0.5 text-[9px] font-bold tracking-wider"
                              style={{
                                background: "rgba(255,215,0,0.15)",
                                color: "#FFD700",
                                border: "1px solid #FFD70055",
                              }}
                            >
                              MAX
                            </span>
                          ) : (
                            stackDisplay && (
                              <span
                                style={{
                                  color: "#667788",
                                  fontWeight: "normal",
                                }}
                              >
                                [{stackDisplay}]
                              </span>
                            )
                          )}
                        </div>
                        <div
                          className="font-mono text-[10px] mt-0.5 leading-tight"
                          style={{ color: "#4a6070" }}
                        >
                          {item.desc}
                        </div>
                      </div>
                      <button
                        type="button"
                        data-ocid={`shop.${item.key}.button`}
                        disabled={disabled}
                        onClick={() => onBuy(item.key)}
                        className="font-mono font-bold text-xs px-3 py-1.5 transition-all active:scale-95 flex-shrink-0"
                        style={{
                          background: disabled ? "#0f1a24" : "#22aa44",
                          color: disabled ? "#2a4055" : "#ffffff",
                          border: `2px solid ${disabled ? "#1a2a38" : "#44dd66"}`,
                          cursor: disabled ? "not-allowed" : "pointer",
                          minWidth: 72,
                          boxShadow: disabled
                            ? "none"
                            : "0 0 8px rgba(34,170,68,0.4)",
                          fontSize: "10px",
                        }}
                      >
                        {maxed ? "MAXED" : `${item.cost}🪙`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Continue */}
        <button
          type="button"
          data-ocid="shop.continue.button"
          onClick={onContinue}
          className="font-mono font-bold tracking-widest text-sm px-10 py-3 transition-all active:scale-95 mt-1"
          style={{
            background: "transparent",
            color: "#aaddee",
            border: "2px solid #334455",
            cursor: "pointer",
          }}
        >
          CONTINUE →
        </button>
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────
let _frameNow = 0;

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<GameState | null>(null);
  const rafRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);
  const bestScoreRef = useRef<number>(loadBestScore());
  const { actor } = useActor();

  const [screen, setScreen] = useState<
    "start" | "vehicle-select" | "customize" | "playing" | "dead" | "won"
  >("start");
  const [selectedVehicle, setSelectedVehicle] = useState<VehicleType>(
    () =>
      (localStorage.getItem("skyRiderVehicle") as VehicleType) ?? "motorbike",
  );
  const [finalScore, setFinalScore] = useState(0);
  const [finalBest, setFinalBest] = useState(0);
  const [finalElapsed, setFinalElapsed] = useState(0);
  const [playerName, setPlayerName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [playerRank, setPlayerRank] = useState(0);
  const [leaderboard, setLeaderboard] = useState<ScoreEntry[]>([]);
  const [loadingBoard, setLoadingBoard] = useState(false);
  // Phase 6 shop
  const [shopOpen, setShopOpen] = useState(false);
  const [shopCoins, setShopCoins] = useState(0);
  const [shopUpgrades, setShopUpgrades] = useState<Upgrades>(() =>
    loadUpgrades(),
  );
  const [paintColor, setPaintColor] = useState<string>(loadPaintColor());
  const [decal, setDecal] = useState<string>(loadDecal());
  const [ownedColors, setOwnedColors] = useState<Set<string>>(() =>
    loadOwnedColors(),
  );
  const [ownedDecals, setOwnedDecals] = useState<Set<string>>(() =>
    loadOwnedDecals(),
  );
  const [customizeCoins, setCustomizeCoins] = useState<number>(0);
  const [hardMode, setHardMode] = useState(false);
  const [lbFilter, setLbFilter] = useState<"all" | "normal" | "hard">("all");
  const [showCheckpointOffer, setShowCheckpointOffer] = useState(false);
  const checkpointDataRef = useRef<{
    score: number;
    elapsed: number;
    vehicle: VehicleConfig;
  } | null>(null);
  const comboFlashRef = useRef(0); // 0-1 alpha for combo flash
  const zoneBonusFlashRef = useRef(0); // timer for zone bonus flash
  const sound = useSoundEngine();
  const soundRef = useRef(sound);
  soundRef.current = sound;

  // biome-ignore lint/correctness/useExhaustiveDependencies: actor ref is stable
  const fetchLeaderboard = useCallback(async () => {
    setLoadingBoard(true);
    try {
      if (!actor) {
        setLeaderboard([]);
        return;
      }
      const scores = await actor.getTopScores();
      setLeaderboard(scores);
    } catch {
      setLeaderboard([]);
    } finally {
      setLoadingBoard(false);
    }
  }, []);

  // ── Death animation loop ──────────────────────────────────────────────────
  const deathTick = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const gs = stateRef.current;
    if (!gs || gs.status !== "dead") return;
    ctx.imageSmoothingEnabled = false;
    const W = canvas.width;
    const H = canvas.height;

    gs.elapsed += 0.016;
    gs.deathX += gs.deathVX * 0.016;
    gs.deathY += gs.deathVY * 0.016;
    gs.deathVY += GRAVITY * 0.016;
    gs.deathAnim += 4 * 0.016;

    const sky = skyColors(gs.elapsed);
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, sky.top);
    grad.addColorStop(1, sky.bottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    drawParallaxMountains(
      ctx,
      W,
      H,
      gs.mountainOffset,
      gs.hillOffset,
      gs.theme,
    );
    for (const c of gs.clouds) drawCloud(ctx, c);
    for (const seg of gs.segments) drawTrack(ctx, seg, H, gs.theme, gs.elapsed);
    for (const p of gs.platforms) drawPlatform(ctx, p, gs.theme);
    drawParticles(ctx, gs.particles);
    if (gs.deathY < H + 100) {
      drawVehicle(
        ctx,
        0,
        0,
        0,
        gs.vehicleConfig,
        gs.elapsed,
        gs.deathAnim,
        gs.deathX,
        gs.deathY,
      );
    }
    drawHUD(
      ctx,
      gs.score,
      gs.bestScore,
      W,
      H,
      false,
      false,
      0,
      false,
      gs.coinCount,
      gs.savedCoins,
      gs.comboMultiplier,
      0,
      0,
      gs.theme,
    );
    if (gs.deathY < H + 200) {
      rafRef.current = requestAnimationFrame(deathTick);
    }
  }, []);

  // ── Game loop ──────────────────────────────────────────────────────────────
  const tick = useCallback(
    (timestamp: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const gs = stateRef.current;
      if (!gs || gs.status !== "playing") return;
      ctx.imageSmoothingEnabled = false;
      _frameNow = Date.now();

      const dt = Math.min((timestamp - lastTimeRef.current) / 1000, 0.05);
      lastTimeRef.current = timestamp;
      const W = canvas.width;
      const H = canvas.height;

      // ── Pause check ──────────────────────────────────────────────────────
      if (gs.paused) {
        // Redraw last frame with pause overlay
        const sky = skyColors(gs.elapsed);
        const grad = ctx.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, sky.top);
        grad.addColorStop(1, sky.bottom);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        drawPauseOverlay(ctx, W, H);
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      gs.elapsed += dt;

      // ── Theme transitions ──
      const newTheme = getTheme(gs.elapsed);
      if (newTheme !== gs.theme) {
        gs.theme = newTheme;
        gs.themeBannerTimer = 2.0;
        gs.themeBannerText =
          newTheme === "ground"
            ? "🌍 THE GROUND"
            : newTheme === "sky"
              ? "☁ THE SKY"
              : newTheme === "desert"
                ? "⛰ THE DESERT"
                : newTheme === "storm"
                  ? "⛈ THE STORM"
                  : newTheme === "olympus"
                    ? "⚡ MOUNT OLYMPUS"
                    : newTheme === "ice"
                      ? "❄ THE ICE"
                      : newTheme === "dreaming"
                        ? "💫 THE DREAMING"
                        : newTheme === "alien"
                          ? "👽 ALIEN INVASION"
                          : newTheme === "mirror"
                            ? "🪞 THE MIRROR"
                            : newTheme === "space"
                              ? "🚀 SPACE"
                              : "✨ BEYOND";
        // Zone card cinematic transition
        const zoneNames: Record<string, string> = {
          ground: "THE GROUND",
          sky: "THE SKY",
          desert: "THE DESERT",
          storm: "THE STORM",
          olympus: "MOUNT OLYMPUS",
          ice: "THE ICE",
          dreaming: "THE DREAMING",
          alien: "ALIEN INVASION",
          mirror: "THE MIRROR",
          space: "OUTER SPACE",
          beyond: "THE BEYOND",
        };
        const zoneLore: Record<string, string> = {
          ground: "The journey begins...",
          sky: "Above the clouds",
          desert: "The golden heights",
          storm: "The storm awaits",
          olympus: "Home of the Greek Gods",
          ice: "The frozen peaks",
          dreaming: "Reality bends here",
          alien: "They are watching",
          mirror: "Who is riding beside you?",
          space: "Beyond the atmosphere",
          beyond: "Some riders never land.",
        };
        gs.zoneCardTimer = 2.5;
        gs.zoneCardText = zoneNames[newTheme] || newTheme.toUpperCase();
        gs.zoneCardLore = zoneLore[newTheme] || "";
        gs.zoneFlashTimer = 0.3;
        gs.zoneFlashColor = zoneAccentColor(newTheme);
        gs.zoneCameraSurge = 30;
        // Clear all hazards on zone transition
        gs.birds = [];
        gs.lightnings = [];
        gs.vultures = [];
        gs.tornadoes = [];
        gs.blackHoles = [];
        gs.meteors = [];
        gs.laserBeam.active = false;
        gs.laserBeam.phase = "dead";
        gs.ghostRiderHistory = [];
        gs.ghostRiderDead = false;
        gs.runeStarHazards = [];
        gs.barrels = [];
        gs.windGusts = [];
        gs.iceShards = [];
        gs.alienMissiles = [];
        gs.satellites = [];
        gs.fallingColumns = [];
        gs.floatingOrbs = [];
        gs.bossActive = false;
        gs.bossPhase = "done";
        soundRef.current.playZoneTransition();
        soundRef.current.startMusic(newTheme);
        // Track zone transitions for checkpoint placement
        gs.zoneTransitionCount += 1;
        // Zone entry bonus
        gs.coinCount += 15;
        gs.savedCoins += 15;
        gs.score += 500;
        localStorage.setItem("skyRiderCoins", String(gs.savedCoins));
        emitParticles(
          gs.particles,
          W / 2,
          H / 2,
          12,
          "#ffcc00",
          180,
          0.8,
          5,
          true,
          true,
        );
        zoneBonusFlashRef.current = 1.5;
        // Place checkpoint at every 2nd zone transition
        if (gs.zoneTransitionCount % 2 === 0 && !gs.checkpoint) {
          gs.checkpoint = {
            zoneIndex: gs.zoneTransitionCount,
            passed: false,
            used: false,
            x: gs.vehicleX + 800,
            flagAnimTimer: 0,
          };
        }
      }
      if (gs.themeBannerTimer > 0) gs.themeBannerTimer -= dt;
      if (gs.zoneCardTimer > 0) gs.zoneCardTimer -= dt;
      if (gs.zoneFlashTimer > 0) gs.zoneFlashTimer -= dt;
      const isTransitioning = gs.zoneCardTimer > 0;
      if (gs.zoneCameraSurge > 0) {
        gs.zoneCameraSurge = Math.max(
          0,
          gs.zoneCameraSurge - gs.zoneCameraSurge * dt * 3.5,
        );
      }

      // ── Combo multiplier ──
      gs.comboTimer += dt;
      // Drain combo if no coins collected for 5 seconds
      if (gs.elapsed - gs.lastCoinTime > 5 && gs.comboMultiplier > 1.0) {
        gs.comboTimer = 0;
        gs.comboMultiplier = 1.0;
        comboFlashRef.current = 0.5;
      }
      const prevMultiplier = gs.comboMultiplier;
      gs.comboMultiplier = Math.min(
        3.0,
        1.0 + Math.floor(gs.comboTimer / 5) * 0.5,
      );
      if (gs.comboMultiplier > prevMultiplier) {
        comboFlashRef.current = 1.0;
        soundRef.current.playCombo();
      }
      if (comboFlashRef.current > 0) {
        comboFlashRef.current = Math.max(0, comboFlashRef.current - dt * 2);
      }
      if (zoneBonusFlashRef.current > 0) {
        zoneBonusFlashRef.current = Math.max(0, zoneBonusFlashRef.current - dt);
      }

      // Accumulate score incrementally (avoids score drops when combo resets)
      gs.score += Math.floor(50 * gs.comboMultiplier * dt);
      if (gs.score > gs.bestScore) gs.bestScore = gs.score;

      // Smooth continuous speed ramp (steeper in first 60s)
      const hardModeMult = gs.isHardMode ? 2.0 : 1.0;
      const effectiveSpeedIncrement =
        SPEED_INCREMENT * (1 + 0.15 * gs.upgrades.engineTune) * hardModeMult;
      if (gs.boostTimer <= 0) {
        const earlyRampMult = gs.elapsed < 5 ? 1 + (5 - gs.elapsed) / 5 : 1;
        // Late-game escalation: Mirror zone onward (elapsed >= 1200), speed resumes climbing
        const lateRamp1 =
          gs.elapsed >= LATE_ESCALATION_START_ELAPSED
            ? Math.min(1.0, (gs.elapsed - LATE_ESCALATION_START_ELAPSED) / 600)
            : 0;
        const lateRamp2 =
          gs.elapsed >= 600 ? Math.min(2.5, (gs.elapsed - 600) / 300) : 0;
        const lateRampMult = 1 + lateRamp1 + lateRamp2;
        const dynamicMax =
          gs.elapsed >= LATE_ESCALATION_START_ELAPSED
            ? Math.min(
                MAX_SCROLL_SPEED,
                LATE_ESCALATION_SPEED_BASE +
                  (gs.elapsed - LATE_ESCALATION_START_ELAPSED) * 3.0,
              )
            : LATE_ESCALATION_SPEED_BASE;
        gs.scrollSpeed = Math.min(
          dynamicMax,
          gs.scrollSpeed +
            effectiveSpeedIncrement * 0.012 * earlyRampMult * lateRampMult * dt,
        );
      }
      gs.nextSpeedUp -= dt;
      if (gs.nextSpeedUp <= 0) gs.nextSpeedUp = SPEED_INTERVAL;

      // Speed-up milestone notification
      const curMilestone = Math.floor(gs.scrollSpeed / 100);
      if (
        curMilestone > gs.lastSpeedMilestone &&
        gs.scrollSpeed < MAX_SCROLL_SPEED
      ) {
        gs.lastSpeedMilestone = curMilestone;
        gs.powerUpNotif = { text: "⚡ SPEED UP", alpha: 1.0 };
      }

      if (gs.boostTimer > 0) {
        gs.boostTimer -= dt;
        if (gs.boostTimer <= 0) {
          const boostRecoveryMax =
            gs.elapsed >= LATE_ESCALATION_START_ELAPSED
              ? Math.min(
                  MAX_SCROLL_SPEED,
                  LATE_ESCALATION_SPEED_BASE +
                    (gs.elapsed - LATE_ESCALATION_START_ELAPSED) * 3.0,
                )
              : LATE_ESCALATION_SPEED_BASE;
          gs.scrollSpeed = Math.min(
            boostRecoveryMax,
            BASE_SCROLL_SPEED +
              gs.vehicleConfig.baseSpeedBonus +
              Math.floor(gs.elapsed / SPEED_INTERVAL) * effectiveSpeedIncrement,
          );
        }
      }

      if (gs.slowmoTimer > 0) gs.slowmoTimer -= dt;
      if (gs.turboDashCooldown > 0) gs.turboDashCooldown -= dt;
      if (gs.turboDashActive > 0) gs.turboDashActive -= dt;
      if (gs.turboDashFlash > 0) gs.turboDashFlash -= dt;

      // Late-game speed pulses (Mirror, Space, Beyond zones)
      const isLateZone =
        gs.theme === "mirror" || gs.theme === "space" || gs.theme === "beyond";
      if (isLateZone) {
        if (gs.speedPulseFlash > 0) gs.speedPulseFlash -= dt * 3;
        if (gs.speedPulseActive) {
          gs.speedPulseTimer -= dt;
          if (gs.speedPulseTimer <= 0) {
            gs.speedPulseActive = false;
            gs.nextSpeedPulse = 20;
          }
        } else {
          gs.nextSpeedPulse -= dt;
          if (gs.nextSpeedPulse <= 0 && gs.boostTimer <= 0) {
            gs.speedPulseActive = true;
            gs.speedPulseTimer = 2.0;
            gs.speedPulseFlash = 1.0;
            gs.powerUpNotif = { text: "SPEED BURST", alpha: 1.0 };
          }
        }
      } else {
        gs.speedPulseActive = false;
      }

      const targetSpeedPulseMult = gs.speedPulseActive ? 1.3 : 1.0;
      gs.currentSpeedPulseMult +=
        (targetSpeedPulseMult - gs.currentSpeedPulseMult) * Math.min(1, dt * 3);
      const targetSlowmoFactor = gs.slowmoTimer > 0 ? 0.5 : 1.0;
      gs.currentSlowmoFactor +=
        (targetSlowmoFactor - gs.currentSlowmoFactor) * Math.min(1, dt * 4);
      // Decay powerUpNotif
      if (gs.powerUpNotif) {
        gs.powerUpNotif.alpha -= dt * 0.7;
        if (gs.powerUpNotif.alpha <= 0) gs.powerUpNotif = null;
      }
      const turboDashMult = gs.turboDashActive > 0 ? 2.0 : 1.0;
      const effectiveSpeed =
        (gs.boostTimer > 0
          ? gs.scrollSpeed * gs.currentSpeedPulseMult + BOOST_SPEED_BONUS
          : gs.scrollSpeed * gs.currentSpeedPulseMult) *
        gs.currentSlowmoFactor *
        turboDashMult;

      // Physics (space: low gravity)
      const gravityMult =
        gs.theme === "space" || gs.theme === "beyond"
          ? 0.6
          : gs.theme === "dreaming"
            ? 0.5 + Math.abs(Math.sin(gs.elapsed * 0.3))
            : gs.theme === "alien"
              ? 0.8
              : gs.theme === "olympus"
                ? 0.85
                : 1.0;
      gs.vehicleVY += GRAVITY * gravityMult * dt;
      gs.vehicleY += gs.vehicleVY * dt;
      gs.wasOnGround = gs.onGround;
      gs.onGround = false;
      gs.onIcePatch = false;

      if (gs.coyoteTimer > 0) gs.coyoteTimer -= dt;
      if (gs.jumpBufferTimer > 0) gs.jumpBufferTimer -= dt;
      if (gs.hitFlashTimer > 0) gs.hitFlashTimer -= dt;
      if (gs.deathFlashTimer > 0) gs.deathFlashTimer -= dt;
      // Near-miss popups
      gs.nearMissPopups = gs.nearMissPopups.filter((p) => p.life > 0);
      for (const p of gs.nearMissPopups) p.life -= dt;

      // Parallax
      gs.mountainOffset += effectiveSpeed * 0.05 * dt;
      gs.hillOffset += effectiveSpeed * 0.15 * dt;
      // Zone environment extras
      gs.rainOffset = (gs.rainOffset + effectiveSpeed * 1.8 * dt) % 120;
      gs.windLineOffset = (gs.windLineOffset + effectiveSpeed * 3.0 * dt) % 300;
      gs.neonPhase += dt * 2.1;
      gs.sandDriftOffset =
        (gs.sandDriftOffset + effectiveSpeed * 0.4 * dt) % 200;
      gs.dustDevilPhase += dt * 1.5;
      // Space zone offsets
      gs.spaceStarOffset =
        (gs.spaceStarOffset + effectiveSpeed * 0.8 * dt) % (W + 80);
      gs.spaceNebulaOffset =
        (gs.spaceNebulaOffset + effectiveSpeed * 0.15 * dt) % W;
      if (gs.dustDevilX <= 0 || gs.dustDevilX > W + 80) {
        gs.dustDevilX = W + 40;
      }
      if (gs.theme === "desert") {
        gs.dustDevilX -= effectiveSpeed * 0.12 * dt;
      }
      // Lightning flash decay
      if (gs.lightningFlashTimer > 0) gs.lightningFlashTimer -= dt;

      // Scroll
      for (const seg of gs.segments) seg.x -= effectiveSpeed * dt;
      gs.segments = gs.segments.filter((s) => s.x + s.w > -SEGMENT_W);

      // Coin spawn rate multiplier per theme
      const coinSpawnRate =
        gs.theme === "desert" ? 1 : gs.theme === "storm" ? 0.8 : 0.5;

      while (true) {
        const last = gs.segments[gs.segments.length - 1];
        if (last.x + last.w < W + SEGMENT_W * 4) {
          gs.segments.push(generateSegment(last, H, gs.elapsed, gs.theme));
          const newSeg = gs.segments[gs.segments.length - 1];
          if (newSeg.type === "gap" && Math.random() < 0.6) {
            const platformY = H * TRACK_BASE_Y_RATIO - randomBetween(20, 80);
            gs.platforms.push({
              x: newSeg.x,
              y: platformY,
              w: 80,
              h: PLATFORM_H,
              vy: randomBetween(-60, 60),
              minY: H * 0.25,
              maxY: H * TRACK_BASE_Y_RATIO - 10,
            });
          }
          if (newSeg.type !== "gap" && Math.random() < 0.14) {
            gs.powerUps.push(spawnPowerUp(newSeg.x + newSeg.w / 2, newSeg.y));
          }
          // Coin clusters on non-gap segments
          if (newSeg.type !== "gap" && newSeg.type !== "boost") {
            gs.segmentSpawnCount++;
            if (
              gs.segmentSpawnCount % 3 === 0 &&
              Math.random() < coinSpawnRate
            ) {
              const cluster = spawnCoinCluster(newSeg);
              for (const c of cluster) gs.coins.push(c);
            }
          }
        } else break;
      }

      // Scroll coins
      for (const coin of gs.coins) coin.x -= effectiveSpeed * dt;
      gs.coins = gs.coins.filter((c) => !c.collected && c.x > -30);

      // Coin fly toward player: 80px normally, 250px when slowmo (magnet) is active
      const magnetBaseRadius = 80 * (1 + 0.3 * gs.upgrades.coinMagnet);
      const magnetRadius =
        gs.slowmoTimer > 0
          ? 250 * (1 + 0.2 * gs.upgrades.coinMagnet)
          : magnetBaseRadius;
      for (const coin of gs.coins) {
        if (coin.collected) continue;
        const cvcx = gs.vehicleX + gs.vehicleConfig.w / 2;
        const cvcy = gs.vehicleY + gs.vehicleConfig.h / 2;
        const cdx = cvcx - coin.x;
        const cdy = cvcy - coin.y;
        const cdist = Math.sqrt(cdx * cdx + cdy * cdy);
        if (cdist < magnetRadius) {
          const flySpeed = gs.slowmoTimer > 0 ? 500 : 300;
          coin.flyVx = (cdx / cdist) * flySpeed;
          coin.flyVy = (cdy / cdist) * flySpeed;
        } else {
          coin.flyVx = undefined;
          coin.flyVy = undefined;
        }
        if (coin.flyVx !== undefined) {
          coin.x += coin.flyVx * dt;
          coin.y += (coin.flyVy ?? 0) * dt;
        }
      }

      // Coin collision
      const vcx = gs.vehicleX + gs.vehicleConfig.w / 2;
      const vcy = gs.vehicleY + gs.vehicleConfig.h / 2;
      for (const coin of gs.coins) {
        if (coin.collected) continue;
        const dx = Math.abs(vcx - coin.x);
        const dy = Math.abs(vcy - coin.y);
        if (
          dx < gs.vehicleConfig.w / 2 + 18 &&
          dy < gs.vehicleConfig.h / 2 + 18
        ) {
          coin.collected = true;
          gs.coinCount++;
          gs.savedCoins++;
          gs.lastCoinTime = gs.elapsed;
          soundRef.current.playCoin();
          emitParticles(
            gs.particles,
            coin.x,
            coin.y,
            10,
            "#FFD700",
            120,
            0.4,
            4,
            true,
            true,
          );
          emitParticles(
            gs.particles,
            coin.x,
            coin.y,
            6,
            "#FFFACD",
            60,
            0.25,
            2,
            true,
            true,
          );
        }
      }

      for (const p of gs.platforms) {
        p.x -= effectiveSpeed * dt;
        p.y += p.vy * dt;
        if (p.y <= p.minY || p.y + p.h >= p.maxY) p.vy = -p.vy;
      }
      gs.platforms = gs.platforms.filter((p) => p.x + p.w > -SEGMENT_W);

      const layerSpeed = [0.1, 0.3, 0.6] as const;
      for (const c of gs.clouds)
        c.x -= effectiveSpeed * layerSpeed[c.layer - 1] * dt;
      gs.clouds = gs.clouds.filter((c) => c.x + c.w > -200);
      while (gs.clouds.length < 24) gs.clouds.push(generateCloud(W, H, true));

      // Ground collision
      const vx = gs.vehicleX;
      const vRight = vx + gs.vehicleConfig.w;
      for (const seg of gs.segments) {
        if (seg.type === "gap") continue;
        // Beyond zone phasing: skip collision if phased out
        if (seg.phasing) {
          const cycle = (gs.elapsed % 3) / 3; // use game time not Date.now for determinism
          if (cycle > 0.6) continue; // phased out
        }
        if (seg.x > vRight || seg.x + seg.w < vx) continue;
        if (gs.vehicleY + gs.vehicleConfig.h >= seg.y && gs.vehicleVY >= 0) {
          const prevBottom =
            gs.vehicleY + gs.vehicleConfig.h - gs.vehicleVY * dt;
          if (prevBottom <= seg.y + 4 || gs.vehicleVY < 200) {
            gs.vehicleY = seg.y - gs.vehicleConfig.h;
            gs.vehicleVY = 0;
            gs.onGround = true;
            if (!gs.wasOnGround) {
              gs.landBounceTimer = 0.12;
              gs.suspensionTimer = 0.2;
              gs.doubleJumpUsed = false;
              soundRef.current.playLand();
              // Fan-shaped dust burst
              emitFanDust(
                gs.particles,
                gs.vehicleX + gs.vehicleConfig.w / 2,
                gs.vehicleY + gs.vehicleConfig.h,
                gs.theme,
              );
              // Landing impact burst
              emitParticles(
                gs.particles,
                gs.vehicleX + gs.vehicleConfig.w / 2,
                gs.vehicleY + gs.vehicleConfig.h,
                10,
                zoneAccentColor(gs.theme),
                80,
                0.3,
                3,
                true,
              );
              // Screen shake proportional to fall speed
              const fallSpeedAbs = Math.abs(gs.vehicleVY + GRAVITY * dt);
              if (fallSpeedAbs > 300) {
                gs.shakeTimer = Math.min(0.3, fallSpeedAbs / 2000);
              }
              // Jump buffer: execute buffered jump on landing
              if (gs.jumpBufferTimer > 0) {
                gs.jumpBufferTimer = 0;
                const spaceJumpMult = gs.theme === "space" ? 1.3 : 1.0;
                gs.vehicleVY =
                  _runtimeJumpImpulse *
                  gs.vehicleConfig.jumpMultiplier *
                  spaceJumpMult;
                gs.onGround = false;
                gs.coyoteTimer = 0;
                soundRef.current.playJump();
              }
            }
            // Ice patch friction: sliding effect
            if (seg.icePatch && gs.theme === "ice") {
              // Ice patch: scrollSpeedEff removed (caused fall-through bug)
            }
            if (seg.type === "boost" && gs.boostTimer <= 0) {
              gs.boostTimer = BOOST_DURATION;
              gs.scrollSpeed = effectiveSpeed + BOOST_SPEED_BONUS;
              const boostColor = zoneAccentColor(gs.theme);
              emitParticles(
                gs.particles,
                gs.vehicleX + gs.vehicleConfig.w / 2,
                gs.vehicleY + gs.vehicleConfig.h / 2,
                12,
                boostColor,
                180,
                0.45,
                4,
                true,
              );
            }
            break;
          }
        }
      }

      // Platform collision
      if (!gs.onGround) {
        for (const p of gs.platforms) {
          if (p.x > vRight || p.x + p.w < vx) continue;
          const prevBottom =
            gs.vehicleY + gs.vehicleConfig.h - gs.vehicleVY * dt;
          if (
            gs.vehicleY + gs.vehicleConfig.h >= p.y &&
            prevBottom <= p.y &&
            gs.vehicleVY >= 0
          ) {
            gs.vehicleY = p.y - gs.vehicleConfig.h;
            gs.vehicleVY = 0;
            gs.onGround = true;
            if (!gs.wasOnGround) {
              gs.doubleJumpUsed = false;
              gs.suspensionTimer = 0.2;
              emitFanDust(
                gs.particles,
                gs.vehicleX + gs.vehicleConfig.w / 2,
                gs.vehicleY + gs.vehicleConfig.h,
                gs.theme,
              );
            }
            break;
          }
        }
      }

      // Coyote time: set when leaving ground without jumping
      if (gs.wasOnGround && !gs.onGround && gs.coyoteTimer <= 0) {
        gs.coyoteTimer = 0.15;
        gs.lastAirY = gs.vehicleY; // track where we left from
      }

      if (gs.landBounceTimer > 0) gs.landBounceTimer -= dt;
      const bounce =
        gs.landBounceTimer > 0 ? Math.sin(gs.landBounceTimer * 40) * 4 : 0;
      if (gs.suspensionTimer > 0) gs.suspensionTimer -= dt;
      const suspensionY = getSuspensionOffset(gs.suspensionTimer);

      // Birds (zone-specific: ground, sky, storm, olympus only)
      const hardHazardMult = gs.isHardMode ? 0.6 : 1.0;
      const birdSpawnMin = (gs.theme === "storm" ? 4 : 8) * hardHazardMult;
      const birdSpawnBase = (gs.theme === "storm" ? 7 : 10) * hardHazardMult;
      if (!isTransitioning) gs.nextBirdSpawn -= dt;
      const birdsZone = ["ground", "sky", "storm", "olympus"].includes(
        gs.theme,
      );
      if (
        gs.nextBirdSpawn <= 0 &&
        gs.elapsed > 5 &&
        birdsZone &&
        !isTransitioning
      ) {
        gs.birds.push(spawnBird(W, H, effectiveSpeed, gs.theme));
        gs.nextBirdSpawn = Math.max(
          birdSpawnMin,
          birdSpawnBase - (effectiveSpeed - BASE_SCROLL_SPEED) / 80,
        );
      }
      for (const bird of gs.birds) bird.x -= bird.speed * dt;
      gs.birds = gs.birds.filter((b) => b.x + b.w > -20);

      // Bird collision
      let died = false;
      for (const bird of gs.birds) {
        if (!bird.alive) continue;
        const birdCurrentY =
          bird.baseY + Math.sin(gs.elapsed * 2.8 + bird.sineOffset) * 25;
        const bcx = bird.x + bird.w / 2;
        const bcy = birdCurrentY + bird.h / 2;
        if (
          Math.abs(vcx - bcx) < gs.vehicleConfig.w / 2 + bird.w / 2 - 4 &&
          Math.abs(vcy - bcy) < gs.vehicleConfig.h / 2 + bird.h / 2 - 2
        ) {
          if (gs.shieldActive) {
            gs.shieldActive = false;
            gs.hitFlashTimer = 0.3;
            bird.alive = false;
            emitParticles(gs.particles, bcx, bcy, 12, "#00ccff", 120, 0.5, 3);
          } else {
            died = true;
            break;
          }
        }
      }
      // Near-miss detection for birds
      for (const bird of gs.birds) {
        if (!bird.alive || bird.nearMissed) continue;
        const birdCurrentY2 =
          bird.baseY + Math.sin(gs.elapsed * 2.8 + bird.sineOffset) * 25;
        const bcx2 = bird.x + bird.w / 2;
        const bcy2 = birdCurrentY2 + bird.h / 2;
        const nmDx = Math.abs(vcx - bcx2);
        const nmDy = Math.abs(vcy - bcy2);
        // Passed the player zone without hitting
        if (bird.x + bird.w < gs.vehicleX - 5 && nmDx < 35 && nmDy < 50) {
          bird.nearMissed = true;
          gs.coinCount += 5;
          gs.savedCoins += 5;
          gs.nearMissPopups.push({
            x: gs.vehicleX + gs.vehicleConfig.w / 2,
            y: gs.vehicleY - 10,
            life: 0.6,
            maxLife: 0.6,
          });
        }
      }
      gs.birds = gs.birds.filter((b) => b.alive);

      // Invincibility timer (post-checkpoint respawn)
      if (gs.invincibilityTimer > 0) gs.invincibilityTimer -= dt;

      // Checkpoint: update flag animation and detect passing
      if (gs.checkpoint && !gs.checkpoint.passed) {
        gs.checkpoint.flagAnimTimer += dt;
        // Convert checkpoint world x to screen x
        const firstSegX = gs.segments[0]?.x ?? 0;
        const checkpointScreenX = gs.checkpoint.x - (firstSegX - gs.vehicleX);
        if (checkpointScreenX < gs.vehicleX) {
          gs.checkpoint.passed = true;
          gs.checkpointScore = gs.score;
          gs.checkpointElapsed = gs.elapsed;
          gs.checkpointZoneTransitions = gs.zoneTransitionCount;
        }
      }

      const triggerDeath = (vx2: number, vy2: number) => {
        soundRef.current.playDeath();
        soundRef.current.stopMusic();
        // Reset combo on death
        gs.comboTimer = 0;
        gs.comboMultiplier = 1.0;
        gs.status = "dead";
        gs.shakeTimer = 0.5;
        gs.deathFlashTimer = 0.4;
        gs.finalElapsed = gs.elapsed;
        gs.deathAnim = 0;
        gs.deathVX = vx2;
        gs.deathVY = vy2;
        gs.deathX = gs.vehicleX;
        gs.deathY = gs.vehicleY;
        bestScoreRef.current = gs.bestScore;
        // Persist coins
        saveSavedCoins(gs.savedCoins);
        saveBestScore(gs.bestScore);
        setFinalScore(gs.score);
        setFinalBest(gs.bestScore);
        setFinalElapsed(Math.floor(gs.elapsed));
        setSubmitted(false);
        setPlayerRank(0);
        cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(deathTick);
        // Check if checkpoint is available for respawn offer
        if (gs.checkpoint?.passed && !gs.checkpoint.used) {
          checkpointDataRef.current = {
            score: gs.checkpointScore,
            elapsed: gs.checkpointElapsed,
            vehicle: gs.vehicleConfig,
          };
          setShowCheckpointOffer(true);
        } else {
          // Reset per-run upgrades before showing death screen
          gs.upgrades.armorPlates = 0;
          gs.upgrades.fuelReserve = 0;
          saveUpgrades(gs.upgrades);
          setScreen("dead");
          setShopCoins(gs.savedCoins);
          setShopUpgrades({ ...gs.upgrades });
          fetchLeaderboard();
        }
      };

      // Skip death during invincibility (post-checkpoint respawn)
      if (died && gs.invincibilityTimer <= 0) {
        // Armor plates absorb one death
        if (gs.armorPlatesLives > 0) {
          gs.armorPlatesLives -= 1;
          gs.invincibilityTimer = 2.5;
          gs.shieldActive = false;
          gs.shakeTimer = 0.4;
          gs.powerUpNotif = { text: "🛡 ARMOR ABSORBED HIT!", alpha: 1.0 };
        } else {
          triggerDeath(-effectiveSpeed * 0.5, -200);
          return;
        }
      }

      // ── Boss Encounter Logic ──
      const BOSS_THRESHOLDS: Array<[number, GameState["bossType"]]> = [
        [25, "cloud-giant"],
        [70, "sand-worm"],
        [115, "thunder-eagle"],
        [160, "alien-ship"],
      ];
      if (!gs.bossActive) {
        for (const [t, btype] of BOSS_THRESHOLDS) {
          if (gs.elapsed >= t && !gs.bossTriggered[t]) {
            gs.bossTriggered[t] = true;
            gs.bossActive = true;
            gs.bossPhase = "incoming";
            gs.bossTimer = 12.0;
            gs.bossHealth = 100;
            gs.bossMaxHealth = 100;
            gs.bossType = btype;
            gs.bossX = W * 0.72;
            gs.bossY = H * 0.18;
            gs.bossProjectiles = [];
            gs.bossAttackTimer = 0;
            gs.shakeTimer = 0.3;
            gs.themeBannerTimer = 2.5;
            gs.themeBannerText = "⚠ BOSS APPROACHING!";
            break;
          }
        }
      }

      if (gs.bossActive) {
        gs.bossTimer -= dt;
        // Auto-deplete health over 10s
        gs.bossHealth = Math.max(
          0,
          gs.bossHealth - (gs.bossMaxHealth / 10) * dt,
        );

        if (gs.bossPhase === "incoming") {
          // Move boss into position
          gs.bossX += (W * 0.72 - gs.bossX) * 4 * dt;
          gs.bossY += (H * 0.22 - gs.bossY) * 4 * dt;
          if (gs.bossTimer < 10) gs.bossPhase = "fighting";
        }

        if (gs.bossPhase === "fighting") {
          // Attack pattern: shoot projectiles
          gs.bossAttackTimer -= dt;
          if (gs.bossAttackTimer <= 0) {
            const projColor =
              gs.bossType === "cloud-giant"
                ? "#aaddff"
                : gs.bossType === "sand-worm"
                  ? "#d4a060"
                  : gs.bossType === "thunder-eagle"
                    ? "#8855ff"
                    : "#00ffcc";
            const projSize = gs.bossType === "alien-ship" ? 10 : 8;
            const projSpeed = Math.min(380, 180 + gs.elapsed * 0.4);
            // Fire toward player
            const dx = gs.vehicleX + gs.vehicleConfig.w / 2 - gs.bossX;
            const dy = gs.vehicleY + gs.vehicleConfig.h / 2 - gs.bossY;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            gs.bossProjectiles.push({
              x: gs.bossX,
              y: gs.bossY,
              vx: (dx / dist) * projSpeed,
              vy: (dy / dist) * projSpeed,
              size: projSize,
              alive: true,
              color: projColor,
            });
            if (gs.bossType === "alien-ship") {
              // Extra spread shots
              for (const ang of [-0.4, 0.4]) {
                const cos = Math.cos(ang);
                const sin = Math.sin(ang);
                gs.bossProjectiles.push({
                  x: gs.bossX,
                  y: gs.bossY,
                  vx: ((dx / dist) * cos - (dy / dist) * sin) * projSpeed,
                  vy: ((dx / dist) * sin + (dy / dist) * cos) * projSpeed,
                  size: projSize * 0.8,
                  alive: true,
                  color: projColor,
                });
              }
            }
            gs.bossAttackTimer = gs.bossType === "alien-ship" ? 1.2 : 1.8;
          }
          // Hover movement
          gs.bossY = H * 0.22 + Math.sin(gs.elapsed * 1.5) * 30;
        }

        // Move projectiles
        for (const p of gs.bossProjectiles) {
          if (!p.alive) continue;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          if (p.x < -50 || p.x > W + 50 || p.y < -50 || p.y > H + 50)
            p.alive = false;
          // Collision with vehicle
          const pdx = Math.abs(gs.vehicleX + gs.vehicleConfig.w / 2 - p.x);
          const pdy = Math.abs(gs.vehicleY + gs.vehicleConfig.h / 2 - p.y);
          if (
            pdx < gs.vehicleConfig.w / 2 + p.size &&
            pdy < gs.vehicleConfig.h / 2 + p.size
          ) {
            p.alive = false;
            if (gs.shieldActive) {
              gs.shieldActive = false;
              emitParticles(gs.particles, p.x, p.y, 10, "#00ccff", 140, 0.5, 4);
            } else {
              // Boss hit hurts
              gs.shakeTimer = 0.2;
              if (!gs.upgrades.helmet) {
                triggerDeath(-effectiveSpeed * 0.5, -280);
                return;
              }
            }
          }
        }
        gs.bossProjectiles = gs.bossProjectiles.filter((p) => p.alive);

        if (gs.bossHealth <= 0 || gs.bossTimer <= 0) {
          gs.bossPhase = "retreating";
          gs.bossTimer = 1.5;
          gs.shakeTimer = Math.min(gs.shakeTimer, 0.25); // cap shake, don't extend
          emitParticles(
            gs.particles,
            gs.bossX,
            gs.bossY,
            20,
            "#ffcc44",
            220,
            0.8,
            6,
          );
        }
        if (gs.bossPhase === "retreating") {
          gs.bossX += (W + 200 - gs.bossX) * 5 * dt;
          if (gs.bossTimer <= 0) {
            gs.bossActive = false;
            gs.bossPhase = "done";
            gs.bossProjectiles = [];
            gs.shakeTimer = 0; // stop shake when boss fully gone
          }
        }
      }

      // ── New Hazard Logic ──
      // Vultures (Desert zone)
      if (gs.theme === "desert") {
        if (!isTransitioning) gs.nextVultureSpawn -= dt;
        if (gs.nextVultureSpawn <= 0 && !gs.bossActive && !isTransitioning) {
          const trackY = H * TRACK_BASE_Y_RATIO;
          gs.vultures.push({
            x: W + 50,
            baseY: trackY - randomBetween(60, 140),
            vx: -(effectiveSpeed * 0.6 + randomBetween(40, 80)),
            phase: 0,
            alive: true,
            w: 36,
            h: 28,
          });
          gs.nextVultureSpawn = randomBetween(6, 12);
        }
        for (const v of gs.vultures) {
          v.x += v.vx * dt;
          v.phase += dt * 2.5;
        }
        gs.vultures = gs.vultures.filter((v) => v.alive && v.x + v.w > -60);
        // Vulture collision
        for (const v of gs.vultures) {
          if (!v.alive) continue;
          const vy2 = v.baseY + Math.sin(v.phase) * 40;
          const vcx2 = gs.vehicleX + gs.vehicleConfig.w / 2;
          const vcy2 = gs.vehicleY + gs.vehicleConfig.h / 2;
          if (
            Math.abs(vcx2 - (v.x + v.w / 2)) <
              gs.vehicleConfig.w / 2 + v.w / 2 - 6 &&
            Math.abs(vcy2 - (vy2 + v.h / 2)) <
              gs.vehicleConfig.h / 2 + v.h / 2 - 4
          ) {
            v.alive = false;
            if (gs.shieldActive) {
              gs.shieldActive = false;
              emitParticles(gs.particles, v.x, vy2, 10, "#ffcc44", 140, 0.5, 4);
            } else {
              triggerDeath(-effectiveSpeed * 0.4, -220);
              return;
            }
          }
        }
      } else {
        gs.vultures = [];
        gs.nextVultureSpawn = 15;
      }

      // Tornadoes (Storm zone)
      if (gs.theme === "storm") {
        if (!isTransitioning) gs.nextTornadoSpawn -= dt;
        if (gs.nextTornadoSpawn <= 0 && !gs.bossActive && !isTransitioning) {
          const trackY = H * TRACK_BASE_Y_RATIO;
          gs.tornadoes.push({
            x: W + 30,
            y: trackY,
            w: 40,
            h: randomBetween(120, 200),
          });
          gs.nextTornadoSpawn = randomBetween(9, 11);
        }
        for (const t of gs.tornadoes) {
          t.x -= effectiveSpeed * 0.7 * dt;
          // Push vehicle sideways when close
          const tdist = Math.abs(gs.vehicleX + gs.vehicleConfig.w / 2 - t.x);
          if (tdist < 80) {
            const pushDir =
              gs.vehicleX + gs.vehicleConfig.w / 2 - t.x > 0 ? 1 : -1;
            gs.vehicleX = Math.max(
              10,
              Math.min(
                W * 0.45,
                gs.vehicleX + pushDir * 80 * (1 - tdist / 80) * dt,
              ),
            );
          }
        }
        gs.tornadoes = gs.tornadoes.filter((t) => t.x + t.w > -50);
      } else {
        gs.tornadoes = [];
        gs.nextTornadoSpawn = 20;
      }

      // Black Holes (Space zone)
      if (gs.theme === "space") {
        if (!isTransitioning) gs.nextBlackHoleSpawn -= dt;
        if (gs.nextBlackHoleSpawn <= 0 && !gs.bossActive && !isTransitioning) {
          gs.blackHoles.push({
            x: W + 60,
            y: H * randomBetween(0.15, 0.45),
            radius: randomBetween(22, 35),
            rotation: 0,
          });
          gs.nextBlackHoleSpawn = randomBetween(12, 22);
        }
        for (const bh of gs.blackHoles) {
          bh.x -= effectiveSpeed * 0.5 * dt;
          bh.rotation += dt;
          // Gravity pull
          const bhdx = bh.x - (gs.vehicleX + gs.vehicleConfig.w / 2);
          const bhdy = bh.y - (gs.vehicleY + gs.vehicleConfig.h / 2);
          const bhdist = Math.sqrt(bhdx * bhdx + bhdy * bhdy);
          if (bhdist < 120 && bhdist > bh.radius + 15) {
            const force = 160 * (1 - bhdist / 120);
            gs.vehicleX += (bhdx / bhdist) * force * dt;
            gs.vehicleVY += (bhdy / bhdist) * force * dt;
          }
          // Kill zone (touching)
          if (bhdist < bh.radius + 10) {
            if (gs.shieldActive) {
              gs.shieldActive = false;
              emitParticles(
                gs.particles,
                bh.x,
                bh.y,
                12,
                "#9922ff",
                180,
                0.6,
                5,
              );
            } else {
              triggerDeath(0, -150);
              return;
            }
          }
        }
        gs.blackHoles = gs.blackHoles.filter((bh) => bh.x + bh.radius > -80);
      } else {
        gs.blackHoles = [];
        gs.nextBlackHoleSpawn = 12;
      }

      // ── FIX 5: Alien zone laser beam ───────────────────────────────────────
      if (gs.theme === "alien") {
        const lb = gs.laserBeam;
        if (!isTransitioning) lb.nextSpawn -= dt;
        if (
          !lb.active &&
          lb.phase === "dead" &&
          lb.nextSpawn <= 0 &&
          !isTransitioning
        ) {
          lb.active = true;
          lb.phase = "warning";
          lb.timer = 1.5;
          lb.y = H * randomBetween(0.2, 0.6);
          lb.nextSpawn = randomBetween(15, 25);
        }
        if (lb.active) {
          lb.timer -= dt;
          if (lb.phase === "warning" && lb.timer <= 0) {
            lb.phase = "active";
            lb.timer = 1.2;
          } else if (lb.phase === "active") {
            // Check vehicle collision with beam
            const beamTop = lb.y - 6;
            const beamBot = lb.y + 6;
            const vcTop = gs.vehicleY;
            const vcBot = gs.vehicleY + gs.vehicleConfig.h;
            if (vcBot >= beamTop && vcTop <= beamBot) {
              if (gs.shieldActive) {
                gs.shieldActive = false;
                lb.phase = "dead";
                lb.active = false;
              } else {
                triggerDeath(0, -200);
                return;
              }
            }
            if (lb.timer <= 0) {
              lb.phase = "dead";
              lb.active = false;
            }
          }
        }
      } else {
        gs.laserBeam.phase = "dead";
        gs.laserBeam.active = false;
        gs.laserBeam.nextSpawn = 18;
      }

      // ── FIX 6: Mirror zone ghost rider ─────────────────────────────────────
      if (gs.theme === "mirror") {
        // Store history (every frame)
        gs.ghostRiderHistory.push({ y: gs.vehicleY, t: gs.elapsed });
        // Keep only last 3 seconds of history
        gs.ghostRiderHistory = gs.ghostRiderHistory.filter(
          (e) => gs.elapsed - e.t < 3.0,
        );
        // Find ghost Y = player Y from 2 seconds ago
        const ghostEntry = gs.ghostRiderHistory.find(
          (e) => gs.elapsed - e.t >= 1.8,
        );
        if (ghostEntry) {
          const ghostY = ghostEntry.y;
          const ghostX = gs.vehicleX + 40;
          // Ghost is deadly when Y divergence > 60px AND x-overlap occurs
          const yDivergence = Math.abs(ghostY - gs.vehicleY);
          const xOverlap = Math.abs(ghostX - gs.vehicleX) < 30;
          if (yDivergence > 60 && xOverlap) {
            if (gs.shieldActive) {
              gs.shieldActive = false;
              gs.hitFlashTimer = 0.3;
            } else if (!gs.ghostRiderDead) {
              gs.ghostRiderDead = true;
              triggerDeath(-100, -150);
              return;
            }
          }
        }
      } else {
        gs.ghostRiderHistory = [];
        gs.ghostRiderDead = false;
      }

      // ── Beyond zone mechanics ──────────────────────────────────────────────
      // ── Win condition ────────────────────────────────────────────────────────
      if (gs.theme === "beyond" && gs.elapsed >= 650) {
        gs.status = "won";
        bestScoreRef.current = gs.bestScore;
        saveSavedCoins(gs.savedCoins);
        saveBestScore(gs.bestScore);
        setFinalScore(gs.score);
        setFinalBest(gs.bestScore);
        setFinalElapsed(Math.floor(gs.elapsed));
        setScreen("won");
        cancelAnimationFrame(rafRef.current);
        soundRef.current.stopMusic();
        return;
      }

      if (gs.theme === "beyond") {
        // Rune-star hazards: orbit in arcing paths
        if (!isTransitioning) gs.nextRuneStarSpawn -= dt;
        if (gs.nextRuneStarSpawn <= 0 && !isTransitioning) {
          const orbitCx = W * randomBetween(0.2, 0.8);
          const orbitCy = H * randomBetween(0.15, 0.55);
          gs.runeStarHazards.push({
            x: orbitCx,
            y: orbitCy,
            angle: Math.random() * Math.PI * 2,
            orbitRadius: randomBetween(40, 100),
            orbitSpeed:
              randomBetween(0.8, 2.0) * (Math.random() < 0.5 ? 1 : -1),
            orbitOffset: randomBetween(0, Math.PI * 2),
            size: randomBetween(10, 18),
          });
          gs.nextRuneStarSpawn = randomBetween(8, 14);
        }
        // Update rune stars (scroll left, orbit)
        for (const rs of gs.runeStarHazards) {
          rs.x -= effectiveSpeed * dt;
          rs.angle += rs.orbitSpeed * dt;
        }
        gs.runeStarHazards = gs.runeStarHazards.filter(
          (rs) => rs.x + rs.orbitRadius > -80,
        );
        // Rune-star collision
        for (const rs of gs.runeStarHazards) {
          const starX = rs.x + Math.cos(rs.angle) * rs.orbitRadius;
          const starY = rs.y + Math.sin(rs.angle) * rs.orbitRadius;
          if (
            Math.abs(vcx - starX) < gs.vehicleConfig.w / 2 + rs.size - 2 &&
            Math.abs(vcy - starY) < gs.vehicleConfig.h / 2 + rs.size - 2
          ) {
            if (gs.shieldActive) {
              gs.shieldActive = false;
              emitParticles(
                gs.particles,
                starX,
                starY,
                14,
                "#cc88ff",
                150,
                0.6,
                3,
              );
            } else {
              triggerDeath(-60, -200);
              return;
            }
          }
        }

        // Cosmic pull zones: gravitational hazards
        if (!isTransitioning) gs.nextCosmicPullSpawn -= dt;
        if (gs.nextCosmicPullSpawn <= 0 && !isTransitioning) {
          gs.cosmicPullZones.push({
            x: W + 120,
            y: H * randomBetween(0.2, 0.65),
            radius: randomBetween(60, 100),
            strength: randomBetween(180, 320),
          });
          gs.nextCosmicPullSpawn = randomBetween(15, 22);
        }
        for (const cp of gs.cosmicPullZones) cp.x -= effectiveSpeed * dt;
        gs.cosmicPullZones = gs.cosmicPullZones.filter(
          (cp) => cp.x + cp.radius > -120,
        );
        // Apply cosmic pull to vehicle
        for (const cp of gs.cosmicPullZones) {
          const cpDx = cp.x - vcx;
          const cpDy = cp.y - vcy;
          const cpDist = Math.sqrt(cpDx * cpDx + cpDy * cpDy);
          const pullRange = cp.radius * 2.5;
          if (cpDist < pullRange && cpDist > 0) {
            const pullForce = cp.strength * (1 - cpDist / pullRange);
            gs.vehicleVY += (cpDy / cpDist) * pullForce * dt;
          }
        }

        // ── Reality Warp mechanic ──────────────────────────────────────────
        const bw = gs.beyondWarp;
        if (bw.active) {
          bw.duration -= dt;
          // Partial gravity inversion: strong upward pull
          gs.vehicleVY -= GRAVITY * 1.8 * dt;
          if (bw.duration <= 0) {
            bw.active = false;
            bw.timer = randomBetween(25, 35);
            bw.warningTimer = 0;
          }
        } else {
          bw.timer -= dt;
          if (bw.timer <= 2 && bw.warningTimer === 0) {
            bw.warningTimer = bw.timer; // start warning phase
          }
          if (bw.warningTimer > 0) bw.warningTimer -= dt;
          if (bw.timer <= 0) {
            bw.active = true;
            bw.duration = 4;
            bw.warningTimer = 0;
          }
        }

        // ── Ancient Entity hazard ─────────────────────────────────────────
        if (!gs.ancientEntity) {
          gs.ancientEntity = {
            x: 0,
            y: 0,
            radius: 70,
            opacity: 0,
            active: false,
            warning: true,
            warningTimer: 3,
            nextSpawn: randomBetween(30, 45),
          };
        }
        const ae = gs.ancientEntity;
        if (!ae.active) {
          ae.nextSpawn -= dt;
          if (ae.nextSpawn <= 3 && !ae.warning) {
            ae.warning = true;
            ae.warningTimer = 3;
          }
          if (ae.warning) ae.warningTimer -= dt;
          if (ae.nextSpawn <= 0) {
            ae.active = true;
            ae.warning = false;
            ae.x = W + ae.radius + 20;
            ae.y = H * randomBetween(0.15, 0.75);
            ae.opacity = 0;
          }
        } else {
          ae.x -= 60 * dt;
          ae.opacity = Math.min(1, ae.opacity + dt * 2);
          // Collision check
          const aeDx = ae.x - vcx;
          const aeDy = ae.y - vcy;
          const aeDist = Math.sqrt(aeDx * aeDx + aeDy * aeDy);
          if (aeDist < ae.radius + 20) {
            if (gs.shieldActive) {
              gs.shieldActive = false;
              emitParticles(
                gs.particles,
                ae.x,
                ae.y,
                20,
                "#cc44ff",
                200,
                0.8,
                4,
              );
              ae.active = false;
              ae.nextSpawn = randomBetween(30, 45);
              ae.warning = false;
            } else {
              triggerDeath(-80, -250);
              return;
            }
          }
          if (ae.x < -ae.radius - 20) {
            ae.active = false;
            ae.nextSpawn = randomBetween(30, 45);
            ae.warning = false;
          }
        }
      } else {
        gs.runeStarHazards = [];
        gs.cosmicPullZones = [];
        gs.nextRuneStarSpawn = 10;
        gs.nextCosmicPullSpawn = 18;
        gs.beyondWarp = {
          timer: 30,
          active: false,
          duration: 0,
          nextWarp: 30,
          warningTimer: 0,
        };
        gs.ancientEntity = null;
      }

      // ── Phase 24: New zone-specific hazards ──────────────────────────────

      // Rolling Barrels (ground zone)
      if (gs.theme === "ground") {
        if (!isTransitioning) gs.nextBarrelSpawn -= dt;
        if (gs.nextBarrelSpawn <= 0 && gs.elapsed > 3 && !isTransitioning) {
          const trackY = H * TRACK_BASE_Y_RATIO;
          gs.barrels.push({
            x: W + 30,
            y: trackY - 18,
            radius: 18,
            vx: -(effectiveSpeed * 0.8),
          });
          gs.nextBarrelSpawn = randomBetween(9, 11);
        }
        for (const b of gs.barrels) b.x += b.vx * dt;
        gs.barrels = gs.barrels.filter((b) => b.x + b.radius > -40);
        // Barrel collision
        for (const b of gs.barrels) {
          const bdx = Math.abs(vcx - b.x);
          const bdy = Math.abs(vcy - b.y);
          if (
            bdx < gs.vehicleConfig.w / 2 + b.radius - 6 &&
            bdy < gs.vehicleConfig.h / 2 + b.radius - 6
          ) {
            if (gs.shieldActive) {
              gs.shieldActive = false;
            } else {
              triggerDeath(-effectiveSpeed * 0.5, -220);
              return;
            }
          }
        }
      } else {
        gs.barrels = [];
        gs.nextBarrelSpawn = 5;
      }

      // Wind Gusts (sky zone)
      if (gs.theme === "sky") {
        if (!isTransitioning) gs.nextWindGustSpawn -= dt;
        if (gs.nextWindGustSpawn <= 0 && !isTransitioning) {
          gs.windGusts.push({
            x: 0,
            width: W,
            strength: randomBetween(-120, 120),
            duration: 2,
            timer: 2,
            active: true,
          });
          gs.nextWindGustSpawn = randomBetween(10, 14);
        }
        for (const g of gs.windGusts) {
          if (g.active) {
            g.timer -= dt;
            // Apply wind force horizontally
            const windForce = g.strength * dt * 0.5;
            gs.vehicleX = Math.max(
              20,
              Math.min(W - gs.vehicleConfig.w - 20, gs.vehicleX + windForce),
            );
            if (g.timer <= 0) g.active = false;
          }
        }
        gs.windGusts = gs.windGusts.filter((g) => g.active);
      } else {
        gs.windGusts = [];
        gs.nextWindGustSpawn = 10;
      }

      // Ice Shards (ice zone)
      if (gs.theme === "ice") {
        if (!isTransitioning) gs.nextIceShardSpawn -= dt;
        if (gs.nextIceShardSpawn <= 0 && !isTransitioning) {
          const count = Math.floor(randomBetween(3, 5));
          for (let i = 0; i < count; i++) {
            const fromLeft = Math.random() < 0.5;
            const spawnX = fromLeft ? -20 : W + 20;
            const vxDir = fromLeft ? 1 : -1;
            gs.iceShards.push({
              x: spawnX,
              y: H * randomBetween(0.1, 0.8),
              vx:
                vxDir * randomBetween(400, 600) +
                (fromLeft ? 0 : -effectiveSpeed * 0.3),
              vy: randomBetween(-80, 80),
              width: 8,
              height: 20,
            });
          }
          gs.nextIceShardSpawn = randomBetween(9, 11);
        }
        for (const s of gs.iceShards) {
          s.x += s.vx * dt;
          s.y += s.vy * dt;
        }
        gs.iceShards = gs.iceShards.filter(
          (s) => s.x > -40 && s.x < W + 40 && s.y > -40 && s.y < H + 40,
        );
        for (const s of gs.iceShards) {
          if (
            Math.abs(vcx - (s.x + s.width / 2)) <
              gs.vehicleConfig.w / 2 + s.width / 2 - 2 &&
            Math.abs(vcy - (s.y + s.height / 2)) <
              gs.vehicleConfig.h / 2 + s.height / 2 - 2
          ) {
            if (gs.shieldActive) {
              gs.shieldActive = false;
            } else {
              triggerDeath(-effectiveSpeed * 0.3, -180);
              return;
            }
          }
        }
      } else {
        gs.iceShards = [];
        gs.nextIceShardSpawn = 8;
      }

      // Alien Missiles (alien zone)
      if (gs.theme === "alien") {
        if (!isTransitioning) gs.nextAlienMissileSpawn -= dt;
        if (gs.nextAlienMissileSpawn <= 0 && !isTransitioning) {
          const _targetY = gs.vehicleY + gs.vehicleConfig.h / 2;
          const spawnX = randomBetween(W * 0.2, W * 0.8);
          const speed = randomBetween(350, 500);
          const angle = -Math.PI / 2 + randomBetween(-0.3, 0.3); // mostly upward
          gs.alienMissiles.push({
            x: spawnX,
            y: H + 10,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            width: 6,
            warningTimer: 0.5,
            fired: false,
          });
          gs.nextAlienMissileSpawn = randomBetween(7, 9);
        }
        for (const m of gs.alienMissiles) {
          if (!m.fired) {
            m.warningTimer -= dt;
            if (m.warningTimer <= 0) m.fired = true;
          } else {
            m.x += m.vx * dt;
            m.y += m.vy * dt;
          }
          if (m.fired) {
            if (
              Math.abs(vcx - m.x) < gs.vehicleConfig.w / 2 + m.width - 2 &&
              Math.abs(vcy - m.y) < gs.vehicleConfig.h / 2 + 9
            ) {
              if (gs.shieldActive) {
                gs.shieldActive = false;
              } else {
                triggerDeath(-effectiveSpeed * 0.3, -200);
                return;
              }
            }
          }
        }
        gs.alienMissiles = gs.alienMissiles.filter(
          (m) => m.y > -40 && m.x > -40 && m.x < W + 40,
        );
      } else {
        gs.alienMissiles = [];
        gs.nextAlienMissileSpawn = 6;
      }

      // Satellites (space zone)
      if (gs.theme === "space") {
        if (!isTransitioning) gs.nextSatelliteSpawn -= dt;
        if (gs.nextSatelliteSpawn <= 0 && !isTransitioning) {
          const goingLeft = Math.random() < 0.5;
          gs.satellites.push({
            x: goingLeft ? W + 60 : -60,
            y: H * randomBetween(0.1, 0.5),
            vx: goingLeft ? -randomBetween(500, 700) : randomBetween(500, 700),
            vy: 0,
            width: 60,
            height: 15,
          });
          gs.nextSatelliteSpawn = randomBetween(9, 12);
        }
        for (const sat of gs.satellites) {
          sat.x += sat.vx * dt;
        }
        gs.satellites = gs.satellites.filter(
          (s) => s.x > -120 && s.x < W + 120,
        );
        for (const sat of gs.satellites) {
          const satCx = sat.x + sat.width / 2;
          const satCy = sat.y + sat.height / 2;
          if (
            Math.abs(vcx - satCx) <
              gs.vehicleConfig.w / 2 + sat.width / 2 - 4 &&
            Math.abs(vcy - satCy) < gs.vehicleConfig.h / 2 + sat.height / 2 - 2
          ) {
            if (gs.shieldActive) {
              gs.shieldActive = false;
            } else {
              triggerDeath(-effectiveSpeed * 0.4, -200);
              return;
            }
          }
        }
      } else {
        gs.satellites = [];
        gs.nextSatelliteSpawn = 8;
      }

      // Falling Columns (olympus zone)
      if (gs.theme === "olympus") {
        if (!isTransitioning) gs.nextColumnSpawn -= dt;
        if (gs.nextColumnSpawn <= 0 && !isTransitioning) {
          gs.fallingColumns.push({
            x: randomBetween(W * 0.2, W * 0.8),
            y: -60,
            vy: 0,
            width: 25,
            height: 60,
            phase: "warning",
          });
          gs.nextColumnSpawn = randomBetween(9, 13);
        }
        for (const col of gs.fallingColumns) {
          if (col.phase === "warning") {
            col.vy += dt * 200; // build up
            if (col.vy >= 200) {
              col.phase = "falling";
              col.vy = 600;
            }
          } else {
            col.y += col.vy * dt;
          }
          if (col.phase === "falling") {
            const colCx = col.x + col.width / 2;
            const colCy = col.y + col.height / 2;
            if (
              Math.abs(vcx - colCx) <
                gs.vehicleConfig.w / 2 + col.width / 2 - 2 &&
              Math.abs(vcy - colCy) <
                gs.vehicleConfig.h / 2 + col.height / 2 - 2
            ) {
              if (gs.shieldActive) {
                gs.shieldActive = false;
              } else {
                triggerDeath(-effectiveSpeed * 0.3, -200);
                return;
              }
            }
          }
        }
        gs.fallingColumns = gs.fallingColumns.filter((c) => c.y < H + 80);
      } else {
        gs.fallingColumns = [];
        gs.nextColumnSpawn = 8;
      }

      // Floating Orbs (dreaming zone)
      if (gs.theme === "dreaming") {
        if (!isTransitioning) gs.nextOrbSpawn -= dt;
        if (
          gs.nextOrbSpawn <= 0 &&
          gs.floatingOrbs.length < 3 &&
          !isTransitioning
        ) {
          gs.floatingOrbs.push({
            x: randomBetween(W * 0.3, W),
            y: H * randomBetween(0.1, 0.8),
            vx: randomBetween(-60, -30),
            vy: randomBetween(-40, 40),
            radius: 20,
            hue: randomBetween(280, 320),
            age: 0,
            dangerous: false,
          });
          gs.nextOrbSpawn = randomBetween(12, 15);
        }
        for (const orb of gs.floatingOrbs) {
          orb.age += dt;
          orb.x += orb.vx * dt;
          orb.y += orb.vy * dt;
          // Gently home toward vehicle Y
          const dyToVehicle = vcy - orb.y;
          orb.vy += dyToVehicle * 0.3 * dt;
          orb.vy = Math.max(-80, Math.min(80, orb.vy));
          if (orb.age > 5) orb.dangerous = true;
          if (orb.dangerous) {
            const orbDist = Math.sqrt((vcx - orb.x) ** 2 + (vcy - orb.y) ** 2);
            if (orbDist < gs.vehicleConfig.w / 2 + orb.radius - 4) {
              if (gs.shieldActive) {
                gs.shieldActive = false;
              } else {
                triggerDeath(-80, -200);
                return;
              }
            }
          }
        }
        gs.floatingOrbs = gs.floatingOrbs.filter(
          (o) => o.x > -60 && o.x < W + 60,
        );
      } else {
        gs.floatingOrbs = [];
        gs.nextOrbSpawn = 12;
      }

      // Lightning (only in atmospheric zones)
      // Lightning: only in storm zone (main), olympus (secondary)
      const lightningZones = ["storm", "olympus"];
      const lightningSpawnMin = gs.theme === "storm" ? 5 : 15;
      const lightningSpawnBase = gs.theme === "storm" ? 7 : 20;
      if (!isTransitioning) gs.nextLightningSpawn -= dt;
      if (
        gs.nextLightningSpawn <= 0 &&
        lightningZones.includes(gs.theme) &&
        !isTransitioning
      ) {
        gs.lightnings.push(spawnLightning(W));
        gs.nextLightningSpawn = Math.max(
          lightningSpawnMin,
          lightningSpawnBase - (effectiveSpeed - BASE_SCROLL_SPEED) / 60,
        );
      }
      for (const bolt of gs.lightnings) {
        bolt.timer -= dt;
        if (bolt.phase === "warning" && bolt.timer <= 0) {
          bolt.phase = "strike";
          bolt.timer = 0.3;
          gs.lightningFlashTimer = 0.25; // background flash on strike
        } else if (bolt.phase === "strike" && bolt.timer <= 0) {
          bolt.phase = "done";
        }
        if (bolt.phase === "strike") {
          if (Math.abs(gs.vehicleX + gs.vehicleConfig.w / 2 - bolt.x) < 20) {
            if (gs.shieldActive) {
              gs.shieldActive = false;
              bolt.phase = "done";
              emitParticles(
                gs.particles,
                bolt.x,
                gs.vehicleY,
                14,
                "#ffff80",
                180,
                0.5,
                4,
              );
            } else {
              triggerDeath(-effectiveSpeed * 0.5, -400);
              return;
            }
          }
        }
      }
      gs.lightnings = gs.lightnings.filter((b) => b.phase !== "done");

      // Meteors (space zone only)
      if (gs.theme === "space") {
        if (!isTransitioning) gs.nextMeteorSpawn -= dt;
        if (gs.nextMeteorSpawn <= 0 && !isTransitioning) {
          const mWarnX = W * randomBetween(0.2, 0.85);
          gs.meteors.push({
            x: mWarnX,
            y: -20,
            vx: randomBetween(-60, -20),
            vy: 0,
            phase: "warning",
            timer: 1.0,
            warnX: mWarnX,
            size: randomBetween(8, 14),
          });
          gs.nextMeteorSpawn = Math.max(
            3,
            8 - (effectiveSpeed - BASE_SCROLL_SPEED) / 100,
          );
        }
        for (const m of gs.meteors) {
          m.timer -= dt;
          if (m.phase === "warning" && m.timer <= 0) {
            m.phase = "falling";
            m.timer = 3.0;
            m.vy = randomBetween(300, 500);
          } else if (m.phase === "falling") {
            m.x += m.vx * dt;
            m.y += m.vy * dt;
            // Meteor collision
            const mdx = Math.abs(gs.vehicleX + gs.vehicleConfig.w / 2 - m.x);
            const mdy = Math.abs(gs.vehicleY + gs.vehicleConfig.h / 2 - m.y);
            if (
              mdx < gs.vehicleConfig.w / 2 + m.size &&
              mdy < gs.vehicleConfig.h / 2 + m.size
            ) {
              if (gs.shieldActive) {
                gs.shieldActive = false;
                m.phase = "done";
                emitParticles(
                  gs.particles,
                  m.x,
                  m.y,
                  14,
                  "#ff8800",
                  160,
                  0.5,
                  4,
                );
              } else {
                triggerDeath(-effectiveSpeed * 0.5, -400);
                return;
              }
            }
            if (m.y > H + 30) m.phase = "done";
          }
        }
        gs.meteors = gs.meteors.filter((m) => m.phase !== "done");
        // Scroll meteor x positions
        for (const m of gs.meteors) {
          if (m.phase === "falling") m.x -= 0; // meteors move by vx only
        }
      } else {
        gs.meteors = [];
      }

      // Power-ups
      for (const pu of gs.powerUps) pu.x -= effectiveSpeed * dt;
      gs.powerUps = gs.powerUps.filter(
        (pu) => !pu.collected && pu.x + 18 > -20,
      );
      for (const pu of gs.powerUps) {
        const pudx = Math.abs(vcx - (pu.x + 9));
        const pudy = Math.abs(vcy - (pu.baseY + 9));
        if (pudx < 28 && pudy < 28) {
          pu.collected = true;
          const col =
            pu.type === "shield"
              ? "#00ccff"
              : pu.type === "slowmo"
                ? "#ffcc00"
                : "#44ff88";
          emitParticles(
            gs.particles,
            pu.x + 9,
            pu.baseY + 9,
            14,
            col,
            140,
            0.55,
            4,
          );
          soundRef.current.playPowerUp();
          if (pu.type === "shield") {
            gs.shieldActive = true;
            gs.powerUpNotif = { text: "SHIELD ACTIVE", alpha: 1.0 };
          } else if (pu.type === "slowmo") {
            gs.slowmoTimer = 5 * (1 + 0.25 * gs.upgrades.fuelReserve);
            gs.powerUpNotif = { text: "SLOWMO ACTIVE", alpha: 1.0 };
            // magnet effect: pulls in nearby coins (handled in coin loop)
          } else {
            gs.doubleJumpPowerActive = true;
            gs.powerUpNotif = { text: "DOUBLE JUMP READY", alpha: 1.0 };
          }
        }
      }

      // Car exhaust puffs
      if (gs.vehicleConfig.type === "car" && gs.onGround) {
        gs.exhaustTimer -= dt;
        if (gs.exhaustTimer <= 0) {
          gs.exhaustTimer = 0.08;
          const exhaustX = gs.vehicleX - 3;
          const exhaustY = gs.vehicleY + 10;
          const exhaustAlpha = 0.35 + Math.random() * 0.2;
          gs.particles.push({
            x: exhaustX,
            y: exhaustY,
            vx: -randomBetween(20, 60),
            vy: randomBetween(-15, 5),
            life: 0.4,
            maxLife: 0.4,
            color: `rgba(160,160,160,${exhaustAlpha.toFixed(2)})`,
            size: Math.floor(randomBetween(3, 6)),
          });
        }
      }

      // Speed trail particles
      if (gs.scrollSpeed > 200) {
        const trailColor = zoneAccentColor(gs.theme);
        for (let ti = 0; ti < 2; ti++) {
          gs.particles.push({
            x: gs.vehicleX - 20,
            y: gs.vehicleY + gs.vehicleConfig.h / 2,
            vx: -gs.scrollSpeed * 0.3 + randomBetween(-20, 20),
            vy: randomBetween(-15, 15),
            life: 0.15,
            maxLife: 0.15,
            color: trailColor,
            size: 3,
            additive: true,
          });
        }
      }

      // Particles
      for (const p of gs.particles) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 200 * dt;
        p.life -= dt;
      }
      gs.particles = gs.particles.filter((p) => p.life > 0);

      // Fell off (reset combo)
      if (gs.vehicleY > H + 50) {
        gs.comboTimer = 0;
        gs.comboMultiplier = 1.0;
        triggerDeath(-effectiveSpeed * 0.5, -200);
        return;
      }

      // ── Draw ──
      ctx.save();
      let surgeOffsetY = 0;
      if (gs.shakeTimer > 0) {
        gs.shakeTimer -= dt;
        ctx.translate(randomBetween(-6, 6), randomBetween(-6, 6));
      }
      if (gs.zoneCameraSurge > 0.5) {
        surgeOffsetY = -gs.zoneCameraSurge;
        ctx.translate(0, surgeOffsetY);
      }
      const sky = skyColors(gs.elapsed);
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, sky.top);
      grad.addColorStop(1, sky.bottom);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Zone entry color flash
      if (gs.zoneFlashTimer > 0) {
        const flashAlpha = (gs.zoneFlashTimer / 0.3) * 0.35;
        ctx.save();
        ctx.globalAlpha = flashAlpha;
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = gs.zoneFlashColor;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }

      // Stars in storm
      if (gs.theme === "storm") {
        ctx.fillStyle = "rgba(255,255,255,0.6)";
        for (let i = 0; i < 40; i++) {
          const sx = (i * 137 + 83) % W;
          const sy = (i * 59 + 17) % (H * 0.4);
          ctx.fillRect(sx, sy, 2, 2);
        }
      }

      drawParallaxMountains(
        ctx,
        W,
        H,
        gs.mountainOffset,
        gs.hillOffset,
        gs.theme,
      );

      // Zone-specific environment extras
      if (gs.theme === "ground") {
        drawGroundZoneExtras(ctx, W, H, gs.elapsed, gs.mountainOffset);
      } else if (gs.theme === "sky") {
        drawSkyZoneExtras(ctx, W, H, gs.elapsed, gs.mountainOffset);
      } else if (gs.theme === "desert") {
        drawDesertZoneExtras(
          ctx,
          W,
          H,
          gs.elapsed,
          gs.mountainOffset,
          gs.sandDriftOffset,
          gs.dustDevilX,
          gs.dustDevilPhase,
        );
      } else if (gs.theme === "storm") {
        drawStormZoneExtras(
          ctx,
          W,
          H,
          gs.elapsed,
          gs.rainOffset,
          gs.windLineOffset,
          gs.neonPhase,
          gs.lightningFlashTimer,
          gs.mountainOffset,
        );
      } else if (gs.theme === "olympus") {
        drawOlympusZoneExtras(ctx, W, H, gs.elapsed, gs.mountainOffset);
      } else if (gs.theme === "ice") {
        drawIceZoneExtras(ctx, W, H, gs.elapsed, gs.mountainOffset);
      } else if (gs.theme === "dreaming") {
        drawDreamingZoneExtras(ctx, W, H, gs.elapsed, gs.mountainOffset);
      } else if (gs.theme === "alien") {
        drawAlienInvasionExtras(ctx, W, H, gs.elapsed, gs.mountainOffset);
      } else if (gs.theme === "mirror") {
        drawMirrorExtras(ctx, W, H, gs.elapsed, gs.mountainOffset);
      } else if (gs.theme === "space") {
        drawSpaceZoneExtras(
          ctx,
          W,
          H,
          gs.elapsed,
          gs.spaceStarOffset,
          gs.spaceNebulaOffset,
        );
      } else if (gs.theme === "beyond") {
        drawBeyondExtras(
          ctx,
          W,
          H,
          gs.elapsed,
          gs.mountainOffset,
          gs.beyondWarp,
          gs.ancientEntity,
        );
      }

      // Supplemental parallax zone details
      drawZoneDetails(ctx, gs.theme, gs.elapsed, 0, W, H, gs.mountainOffset);

      for (const c of gs.clouds) drawCloud(ctx, c);
      for (const seg of gs.segments)
        drawTrack(ctx, seg, H, gs.theme, gs.elapsed);
      for (const p of gs.platforms) drawPlatform(ctx, p, gs.theme);

      // Draw checkpoint flag
      if (gs.checkpoint) {
        const firstSeg = gs.segments[0];
        if (firstSeg) {
          const checkpointScreenX =
            gs.checkpoint.x - (firstSeg.x - gs.vehicleX);
          if (checkpointScreenX > -50 && checkpointScreenX < W + 50) {
            const cpBaseY = H * TRACK_BASE_Y_RATIO;
            drawCheckpointFlag(
              ctx,
              checkpointScreenX,
              cpBaseY,
              gs.checkpoint.flagAnimTimer,
              gs.checkpoint.passed,
            );
          }
        }
      }

      // Coins
      for (const coin of gs.coins) {
        if (!coin.collected) drawCoin(ctx, coin, gs.elapsed);
      }

      for (const pu of gs.powerUps) {
        if (!pu.collected) drawPowerUp(ctx, pu, gs.elapsed);
      }
      // Hazard proximity glow (within 200px horizontally)
      const hazardGlowList: Array<{ x: number; y: number; r: number }> = [];
      for (const bird of gs.birds) {
        const birdGlowY =
          bird.baseY + Math.sin(gs.elapsed * 2.8 + bird.sineOffset) * 25;
        if (Math.abs(bird.x + bird.w / 2 - vcx) < 200) {
          hazardGlowList.push({
            x: bird.x + bird.w / 2,
            y: birdGlowY + bird.h / 2,
            r: 24,
          });
        }
      }
      for (const bolt of gs.lightnings) {
        if (bolt.phase === "strike" && Math.abs(bolt.x - vcx) < 200) {
          hazardGlowList.push({ x: bolt.x, y: H / 2, r: 32 });
        }
      }
      for (const m of gs.meteors) {
        if (m.phase === "falling" && Math.abs(m.x - vcx) < 200) {
          hazardGlowList.push({ x: m.x, y: m.y, r: m.size + 10 });
        }
      }
      for (const hg of hazardGlowList) {
        const grad = ctx.createRadialGradient(
          hg.x,
          hg.y,
          0,
          hg.x,
          hg.y,
          hg.r * 2.5,
        );
        grad.addColorStop(0, "rgba(255,40,0,0.28)");
        grad.addColorStop(1, "rgba(255,40,0,0)");
        ctx.save();
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(hg.x, hg.y, hg.r * 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Speed lines
      if (effectiveSpeed > 350) {
        const lineLen = Math.min(80, (effectiveSpeed - 350) / 5);
        const alpha = Math.min(0.5, (effectiveSpeed - 350) / 400);
        ctx.save();
        for (let sl = 0; sl < 5; sl++) {
          const slY = gs.vehicleY + (gs.vehicleConfig.h * (sl + 1)) / 6;
          const slAlpha = alpha * (1 - sl * 0.15);
          ctx.strokeStyle = `rgba(180,240,255,${slAlpha})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(gs.vehicleX - 4, slY);
          ctx.lineTo(gs.vehicleX - 4 - lineLen * (1 - sl * 0.1), slY);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Phase 24 new hazard draws
      // Barrels
      for (const b of gs.barrels) {
        ctx.save();
        ctx.fillStyle = "#8B4513";
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#5C2D0A";
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius * 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#4A1A00";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      // Wind gusts
      for (const g of gs.windGusts) {
        if (!g.active) continue;
        const gustAlpha = (g.timer / g.duration) * 0.4;
        ctx.save();
        ctx.strokeStyle = `rgba(255,255,255,${gustAlpha})`;
        ctx.lineWidth = 1;
        for (let gi = 0; gi < 8; gi++) {
          const gy = (H * (gi + 1)) / 10;
          ctx.beginPath();
          ctx.moveTo(0, gy + gi * 3);
          ctx.lineTo(W, gy + (g.strength > 0 ? -20 : 20));
          ctx.stroke();
        }
        ctx.restore();
      }
      // Ice shards
      for (const s of gs.iceShards) {
        ctx.save();
        ctx.fillStyle = "rgba(180,230,255,0.85)";
        ctx.strokeStyle = "#aaddff";
        ctx.lineWidth = 1;
        ctx.save();
        ctx.translate(s.x + s.width / 2, s.y + s.height / 2);
        ctx.rotate(Math.atan2(s.vy, s.vx));
        ctx.fillRect(-s.width / 2, -s.height / 2, s.width, s.height);
        ctx.strokeRect(-s.width / 2, -s.height / 2, s.width, s.height);
        ctx.restore();
        ctx.restore();
      }
      // Alien missiles
      for (const m of gs.alienMissiles) {
        ctx.save();
        if (!m.fired) {
          // Warning indicator
          ctx.fillStyle = "rgba(100,255,80,0.6)";
          ctx.beginPath();
          ctx.arc(m.x, H - 20, 8, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = "#44ff22";
          ctx.shadowColor = "#44ff22";
          ctx.shadowBlur = 8;
          ctx.save();
          ctx.translate(m.x, m.y);
          ctx.rotate(Math.atan2(m.vy, m.vx));
          ctx.fillRect(-m.width / 2, -9, m.width, 18);
          ctx.restore();
        }
        ctx.restore();
      }
      // Satellites
      for (const sat of gs.satellites) {
        ctx.save();
        // Main body
        ctx.fillStyle = "#aabbcc";
        ctx.fillRect(sat.x, sat.y, sat.width, sat.height);
        // Solar panels
        ctx.fillStyle = "#3366aa";
        ctx.fillRect(sat.x - 18, sat.y + 2, 16, sat.height - 4);
        ctx.fillRect(sat.x + sat.width + 2, sat.y + 2, 16, sat.height - 4);
        ctx.strokeStyle = "#889aaa";
        ctx.lineWidth = 1;
        ctx.strokeRect(sat.x, sat.y, sat.width, sat.height);
        ctx.restore();
      }
      // Falling columns
      for (const col of gs.fallingColumns) {
        ctx.save();
        if (col.phase === "warning") {
          // Shadow on ground
          const trackY2 = H * TRACK_BASE_Y_RATIO;
          ctx.fillStyle = "rgba(200,180,100,0.4)";
          ctx.fillRect(col.x - col.width / 2, trackY2 - 4, col.width, 8);
          // Column silhouette at top
          ctx.fillStyle = "rgba(255,245,200,0.3)";
          ctx.fillRect(col.x - col.width / 2, 0, col.width, 40);
        } else {
          ctx.fillStyle = "#f5eecc";
          ctx.fillRect(col.x - col.width / 2, col.y, col.width, col.height);
          // Column lines for marble look
          ctx.strokeStyle = "#d4c899";
          ctx.lineWidth = 1;
          for (let li = 0; li < 3; li++) {
            ctx.beginPath();
            ctx.moveTo(
              col.x - col.width / 2 + ((li + 1) * col.width) / 4,
              col.y,
            );
            ctx.lineTo(
              col.x - col.width / 2 + ((li + 1) * col.width) / 4,
              col.y + col.height,
            );
            ctx.stroke();
          }
        }
        ctx.restore();
      }
      // Floating orbs
      for (const orb of gs.floatingOrbs) {
        ctx.save();
        const orbHue = orb.dangerous ? 0 : orb.hue;
        const orbGlow = ctx.createRadialGradient(
          orb.x,
          orb.y,
          0,
          orb.x,
          orb.y,
          orb.radius * 2,
        );
        orbGlow.addColorStop(0, `hsla(${orbHue},80%,70%,0.8)`);
        orbGlow.addColorStop(0.5, `hsla(${orbHue},70%,50%,0.4)`);
        orbGlow.addColorStop(1, `hsla(${orbHue},60%,40%,0)`);
        ctx.fillStyle = orbGlow;
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.radius * 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `hsla(${orbHue},90%,80%,0.9)`;
        ctx.beginPath();
        ctx.arc(orb.x, orb.y, orb.radius * 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      for (const bird of gs.birds) drawBird(ctx, bird, gs.elapsed);
      for (const bolt of gs.lightnings) drawLightning(ctx, bolt, H, gs.elapsed);
      for (const m of gs.meteors) drawMeteor(ctx, m, H);
      // Phase 11 new hazards
      for (const v of gs.vultures) drawVulture(ctx, v, gs.elapsed);
      for (const t of gs.tornadoes) drawTornado(ctx, t, gs.elapsed);
      for (const bh of gs.blackHoles) drawBlackHole(ctx, bh, gs.elapsed);

      // Beyond zone: rune-star hazards
      if (gs.theme === "beyond") {
        for (const rs of gs.runeStarHazards) {
          const starX = rs.x + Math.cos(rs.angle) * rs.orbitRadius;
          const starY = rs.y + Math.sin(rs.angle) * rs.orbitRadius;
          ctx.save();
          ctx.translate(starX, starY);
          ctx.rotate(rs.angle * 0.5);
          const glow2 = ctx.createRadialGradient(0, 0, 0, 0, 0, rs.size * 1.8);
          glow2.addColorStop(0, "rgba(220,170,255,0.8)");
          glow2.addColorStop(0.5, "rgba(160,80,255,0.4)");
          glow2.addColorStop(1, "rgba(100,40,180,0)");
          ctx.fillStyle = glow2;
          ctx.beginPath();
          ctx.arc(0, 0, rs.size * 1.8, 0, Math.PI * 2);
          ctx.fill();
          // 6-pointed star shape
          ctx.strokeStyle = "#e0a0ff";
          ctx.lineWidth = 2;
          ctx.shadowColor = "#cc88ff";
          ctx.shadowBlur = 8;
          for (let arm = 0; arm < 6; arm++) {
            ctx.save();
            ctx.rotate((arm * Math.PI * 2) / 6);
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.lineTo(0, -rs.size);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(-rs.size * 0.2, -rs.size * 0.5);
            ctx.lineTo(rs.size * 0.2, -rs.size * 0.5);
            ctx.stroke();
            ctx.restore();
          }
          ctx.shadowBlur = 0;
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(0, 0, 2, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        // Beyond zone: cosmic pull zones
        for (const cp of gs.cosmicPullZones) {
          ctx.save();
          const cpPulse = 0.5 + 0.5 * Math.sin(gs.elapsed * 1.5 + cp.x * 0.01);
          const cpGrad = ctx.createRadialGradient(
            cp.x,
            cp.y,
            0,
            cp.x,
            cp.y,
            cp.radius * 2.5,
          );
          cpGrad.addColorStop(0, `rgba(80,20,160,${0.7 * cpPulse})`);
          cpGrad.addColorStop(0.4, `rgba(60,10,120,${0.4 * cpPulse})`);
          cpGrad.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = cpGrad;
          ctx.beginPath();
          ctx.arc(cp.x, cp.y, cp.radius * 2.5, 0, Math.PI * 2);
          ctx.fill();
          // Spiral lines
          ctx.strokeStyle = `rgba(180,100,255,${0.35 * cpPulse})`;
          ctx.lineWidth = 1;
          for (let s = 0; s < 3; s++) {
            ctx.beginPath();
            const spiralStart = gs.elapsed * 0.8 + (s * Math.PI * 2) / 3;
            for (let a = 0; a < Math.PI * 3; a += 0.15) {
              const r2 = (cp.radius * 0.8 * a) / (Math.PI * 3);
              const sx2 = cp.x + Math.cos(a + spiralStart) * r2;
              const sy2 = cp.y + Math.sin(a + spiralStart) * r2;
              if (a === 0) ctx.moveTo(sx2, sy2);
              else ctx.lineTo(sx2, sy2);
            }
            ctx.stroke();
          }
          // Warning glow ring
          ctx.strokeStyle = `rgba(200,120,255,${0.5 * cpPulse})`;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cp.x, cp.y, cp.radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // FIX 5: Render alien laser beam
      if (gs.theme === "alien" && gs.laserBeam.active) {
        const lb = gs.laserBeam;
        const pulse = 0.5 + 0.5 * Math.sin(gs.elapsed * 12);
        if (lb.phase === "warning") {
          // Thin pulsing red warning line
          ctx.save();
          ctx.globalAlpha = 0.4 + 0.4 * pulse;
          ctx.strokeStyle = "#ff4400";
          ctx.lineWidth = 2;
          ctx.setLineDash([8, 8]);
          ctx.beginPath();
          ctx.moveTo(0, lb.y);
          ctx.lineTo(W, lb.y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.font = "bold 14px 'JetBrains Mono', monospace";
          ctx.fillStyle = `rgba(255,100,0,${0.6 + 0.4 * pulse})`;
          ctx.textAlign = "center";
          ctx.fillText("⚠ LASER WARNING ⚠", W / 2, lb.y - 12);
          ctx.textAlign = "left";
          ctx.restore();
        } else if (lb.phase === "active") {
          // Thick bright laser beam
          ctx.save();
          // Outer glow
          ctx.globalAlpha = 0.35;
          ctx.fillStyle = "#00ff44";
          ctx.fillRect(0, lb.y - 14, W, 28);
          // Core beam
          ctx.globalAlpha = 0.9;
          ctx.fillStyle = "#aaff00";
          ctx.fillRect(0, lb.y - 4, W, 8);
          // Bright center
          ctx.globalAlpha = 1.0;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, lb.y - 1, W, 2);
          ctx.restore();
        }
      }

      // FIX 6: Render ghost rider in mirror zone
      if (gs.theme === "mirror" && gs.ghostRiderHistory.length > 0) {
        const ghostEntry = gs.ghostRiderHistory.find(
          (e) => gs.elapsed - e.t >= 1.8,
        );
        if (ghostEntry) {
          const ghostY = ghostEntry.y;
          const ghostX = gs.vehicleX + 40;
          const divergence = Math.abs(ghostY - gs.vehicleY);
          const isDangerous = divergence > 60;
          ctx.save();
          ctx.globalAlpha = isDangerous ? 0.7 : 0.4;
          ctx.fillStyle = isDangerous ? "#ff4466" : "#aaccff";
          // Ghost vehicle body
          ctx.fillRect(
            Math.round(ghostX - 15),
            Math.round(ghostY - gs.vehicleConfig.h),
            gs.vehicleConfig.w,
            gs.vehicleConfig.h,
          );
          // Ghost wheels
          ctx.beginPath();
          ctx.arc(
            Math.round(ghostX - 8),
            Math.round(ghostY),
            5,
            0,
            Math.PI * 2,
          );
          ctx.fill();
          ctx.beginPath();
          ctx.arc(
            Math.round(ghostX + gs.vehicleConfig.w - 12),
            Math.round(ghostY),
            5,
            0,
            Math.PI * 2,
          );
          ctx.fill();
          if (isDangerous) {
            // Warning label
            ctx.font = "bold 11px 'JetBrains Mono', monospace";
            ctx.fillStyle = "#ff2244";
            ctx.fillText(
              "GHOST",
              Math.round(ghostX - 15),
              Math.round(ghostY - gs.vehicleConfig.h - 6),
            );
          }
          ctx.restore();
        }
      }

      // Boss render
      if (gs.bossActive) {
        for (const p of gs.bossProjectiles) drawBossProjectile(ctx, p);
        if (gs.bossType === "cloud-giant")
          drawCloudGiant(ctx, gs.bossX, gs.bossY, gs.elapsed);
        else if (gs.bossType === "sand-worm")
          drawSandWorm(ctx, gs.bossX, gs.bossY, gs.elapsed);
        else if (gs.bossType === "thunder-eagle")
          drawThunderEagle(ctx, gs.bossX, gs.bossY, gs.elapsed);
        else if (gs.bossType === "alien-ship")
          drawAlienShip(ctx, gs.bossX, gs.bossY, gs.elapsed, true);
      }
      drawParticles(ctx, gs.particles);

      if (gs.shieldActive) {
        ctx.save();
        ctx.globalAlpha = 0.3 + 0.15 * Math.sin(gs.elapsed * 8);
        ctx.strokeStyle = "#00ccff";
        ctx.lineWidth = 3;
        ctx.strokeRect(
          Math.round(gs.vehicleX - 6),
          Math.round(gs.vehicleY - 6),
          gs.vehicleConfig.w + 12,
          gs.vehicleConfig.h + 12,
        );
        ctx.restore();
      }

      // Invincibility blink (post-checkpoint respawn)
      const blinkVisible =
        gs.invincibilityTimer <= 0 || Math.floor(gs.elapsed * 8) % 2 === 0;
      if (blinkVisible) {
        drawVehicle(
          ctx,
          gs.vehicleX,
          gs.vehicleY,
          bounce,
          gs.vehicleConfig,
          gs.elapsed,
          0,
          0,
          0,
          suspensionY,
          gs.paintColor,
          gs.decal,
        );
      }
      // Combo pulse scale: animate on flash
      const comboPulseScale =
        comboFlashRef.current > 0 ? 1.0 + comboFlashRef.current * 0.2 : 1.0;
      const currentGravityMult =
        gs.theme === "dreaming"
          ? 0.5 + Math.abs(Math.sin(gs.elapsed * 0.3))
          : 1.0;
      // Dreaming zone canvas border glow
      if (
        gs.theme === "dreaming" &&
        (currentGravityMult > 1.2 || currentGravityMult < 0.7)
      ) {
        ctx.save();
        const glowColor =
          currentGravityMult > 1.2
            ? "rgba(255,60,60,0.18)"
            : "rgba(60,120,255,0.18)";
        const pulse = 0.5 + 0.5 * Math.sin(gs.elapsed * 6);
        ctx.globalAlpha = pulse;
        ctx.strokeStyle = glowColor;
        ctx.lineWidth = 18;
        ctx.strokeRect(0, 0, W, H);
        ctx.restore();
      }
      drawHUD(
        ctx,
        gs.score,
        gs.bestScore,
        W,
        H,
        gs.boostTimer > 0,
        gs.shieldActive,
        gs.slowmoTimer,
        gs.doubleJumpPowerActive,
        gs.coinCount,
        gs.savedCoins,
        gs.comboMultiplier,
        gs.lastCoinTime,
        comboFlashRef.current,
        gs.theme,
        gs.elapsed,
        comboPulseScale,
        currentGravityMult,
        gs.isHardMode,
        gs.speedPulseActive,
        gs.upgrades.turboDash > 0 ? gs.turboDashCooldown : -1,
        gs.turboDashActive,
      );

      // Turbo Dash screen-edge flash
      if (gs.turboDashFlash > 0) {
        const flashAlpha = Math.min(0.6, gs.turboDashFlash * 1.5);
        ctx.save();
        const grad = ctx.createLinearGradient(0, 0, W * 0.4, 0);
        grad.addColorStop(0, `rgba(0,220,255,${flashAlpha})`);
        grad.addColorStop(1, "rgba(0,220,255,0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        const gradR = ctx.createLinearGradient(W, 0, W * 0.6, 0);
        gradR.addColorStop(0, `rgba(0,220,255,${flashAlpha})`);
        gradR.addColorStop(1, "rgba(0,220,255,0)");
        ctx.fillStyle = gradR;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }

      // Boss health bar
      if (gs.bossActive && gs.bossPhase !== "done") {
        drawBossHealthBar(
          ctx,
          W,
          gs.bossHealth,
          gs.bossMaxHealth,
          gs.bossType,
          gs.elapsed,
        );
      }
      // Cinematic zone card overlay (drawn AFTER world, BEFORE HUD)
      if (gs.zoneCardTimer > 0) {
        drawZoneCard(
          ctx,
          W,
          H,
          gs.zoneCardText,
          gs.zoneCardLore,
          gs.zoneCardTimer,
        );
      }
      // Theme banner (legacy)
      if (gs.themeBannerTimer > 0) {
        const alpha = Math.min(1, gs.themeBannerTimer * 1.5);
        drawThemeBanner(ctx, W, H, gs.themeBannerText, alpha);
      }

      // ── Speed pulse flash overlay ──
      if (gs.speedPulseFlash > 0) {
        ctx.save();
        ctx.globalAlpha = gs.speedPulseFlash * 0.25;
        ctx.fillStyle = "#00e8ff";
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }

      // Speed vignette at high velocity
      const vignetteAlpha = Math.max(0, (gs.scrollSpeed - 850) / 500) * 0.35;
      if (vignetteAlpha > 0.01) {
        const vGrad = ctx.createRadialGradient(
          W / 2,
          H / 2,
          H * 0.3,
          W / 2,
          H / 2,
          H * 0.8,
        );
        vGrad.addColorStop(0, "rgba(0,0,0,0)");
        vGrad.addColorStop(1, `rgba(0,10,30,${vignetteAlpha})`);
        ctx.fillStyle = vGrad;
        ctx.fillRect(0, 0, W, H);
      }

      // ── Zone entry bonus flash ──
      if (zoneBonusFlashRef.current > 0) {
        const zoneFlashAlpha = Math.min(1, zoneBonusFlashRef.current * 2);
        ctx.save();
        ctx.globalAlpha = zoneFlashAlpha * 0.85;
        ctx.fillStyle = "#ffcc00";
        ctx.font = "bold 48px 'JetBrains Mono', monospace";
        ctx.textAlign = "center";
        ctx.shadowColor = "#ffcc00";
        ctx.shadowBlur = 24;
        ctx.fillText("+500", W / 2, H / 2 - 40);
        ctx.font = "bold 22px 'JetBrains Mono', monospace";
        ctx.fillText("ZONE BONUS!", W / 2, H / 2 + 4);
        ctx.restore();
      }

      // ── Power-up notification text ──
      if (gs.powerUpNotif && gs.powerUpNotif.alpha > 0) {
        const pn = gs.powerUpNotif;
        ctx.save();
        ctx.globalAlpha = Math.min(1, pn.alpha);
        ctx.font = "bold 18px 'JetBrains Mono', monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const pnAccent = pn.text.startsWith("⚡ SPEED")
          ? "#ffcc00"
          : zoneAccentColor(gs.theme);
        ctx.shadowColor = pnAccent;
        ctx.shadowBlur = 12;
        ctx.fillStyle = pnAccent;
        ctx.fillText(pn.text, W / 2, H * 0.35);
        ctx.restore();
      }

      // ── Motion lines at high speed ──
      const speedRatio = gs.scrollSpeed / MAX_SCROLL_SPEED;
      const speedPulseLineBoost = gs.speedPulseActive ? 1.8 : 1.0;
      if (speedRatio > 0.45) {
        const lineAlphaMult =
          ((speedRatio - 0.45) / 0.55) * speedPulseLineBoost;
        const zoneCol = zoneAccentColor(gs.theme);
        ctx.save();
        for (let li = 0; li < 10; li++) {
          const lineY =
            H * 0.1 +
            (H * 0.8 * li) / 10 +
            ((gs.elapsed * 80 * (li * 0.3 + 0.5)) % (H * 0.8));
          const lineLen = 30 + li * 12;
          const lineAlpha = (0.08 + (li % 3) * 0.04) * lineAlphaMult;
          ctx.globalAlpha = lineAlpha;
          ctx.strokeStyle = li % 3 === 0 ? "#ffffff" : zoneCol;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(W * 0.05 + li * 8, lineY);
          ctx.lineTo(W * 0.05 + li * 8 + lineLen, lineY);
          ctx.stroke();
        }
        ctx.restore();
      }

      // ── Near-miss popups ──
      for (const popup of gs.nearMissPopups) {
        const popAlpha = popup.life / popup.maxLife;
        const popY = popup.y - (1 - popup.life / popup.maxLife) * 30;
        ctx.save();
        ctx.globalAlpha = popAlpha;
        ctx.font = "bold 14px 'JetBrains Mono', monospace";
        ctx.textAlign = "center";
        ctx.fillStyle = "#ffcc00";
        ctx.shadowColor = "#ff8800";
        ctx.shadowBlur = 6;
        ctx.fillText("CLOSE! +5🪙", popup.x, popY);
        ctx.restore();
      }

      // ── Hit flash overlay ──
      if (gs.hitFlashTimer > 0) {
        const hitAlpha = (gs.hitFlashTimer / 0.3) * 0.45;
        ctx.save();
        ctx.globalAlpha = hitAlpha;
        ctx.fillStyle = "#ff0000";
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }

      // ── Death flash overlay ──
      if (gs.deathFlashTimer > 0) {
        const dflashAlpha = (gs.deathFlashTimer / 0.4) * 0.8;
        ctx.save();
        ctx.globalAlpha = dflashAlpha;
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }

      ctx.restore();
      rafRef.current = requestAnimationFrame(tick);
    },
    [deathTick, fetchLeaderboard],
  );

  const startGame = useCallback(
    (vehicle: VehicleConfig) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = w;
      canvas.height = h;
      const gs = initState(w, h, bestScoreRef.current, vehicle, hardMode);
      // Apply jump impulse
      const gsAny = gs as GameState & { _effectiveJumpImpulse?: number };
      _runtimeJumpImpulse = gsAny._effectiveJumpImpulse ?? JUMP_IMPULSE_MAX;
      stateRef.current = gs;
      lastTimeRef.current = performance.now();
      setScreen("playing");
      cancelAnimationFrame(rafRef.current);
      soundRef.current.startMusic("ground");
      rafRef.current = requestAnimationFrame(tick);
    },
    [tick, hardMode],
  );

  const respawnFromCheckpoint = useCallback(() => {
    const canvas = canvasRef.current;
    const cpData = checkpointDataRef.current;
    if (!canvas || !cpData) return;
    setShowCheckpointOffer(false);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = w;
    canvas.height = h;
    const gs = initState(w, h, bestScoreRef.current, cpData.vehicle, hardMode);
    const gsAny = gs as GameState & { _effectiveJumpImpulse?: number };
    _runtimeJumpImpulse = gsAny._effectiveJumpImpulse ?? JUMP_IMPULSE_MAX;
    // Restore checkpoint state - 50% score penalty
    gs.score = Math.floor(cpData.score * 0.5);
    gs.elapsed = cpData.elapsed;
    gs.scrollSpeed = Math.min(
      MAX_SCROLL_SPEED,
      BASE_SCROLL_SPEED +
        Math.floor(cpData.elapsed / SPEED_INTERVAL) * SPEED_INCREMENT,
    );
    gs.invincibilityTimer = 2.0; // 2 seconds of invincibility
    gs.ghostRiderDead = false; // reset ghost rider immunity on checkpoint respawn
    // Mark checkpoint as used
    gs.checkpoint = {
      zoneIndex: 0,
      passed: true,
      used: true,
      x: gs.vehicleX + 9999,
      flagAnimTimer: 0,
    };
    stateRef.current = gs;
    lastTimeRef.current = performance.now();
    setScreen("playing");
    cancelAnimationFrame(rafRef.current);
    soundRef.current.startMusic("ground");
    rafRef.current = requestAnimationFrame(tick);
    checkpointDataRef.current = null;
  }, [tick, hardMode]);

  // ── Input handling ────────────────────────────────────────────────────────
  const handleJumpStart = useCallback(() => {
    const gs = stateRef.current;
    if (!gs || gs.status !== "playing") return;
    const canJump = gs.onGround || gs.coyoteTimer > 0;
    if (canJump && !gs.jumpHeld) {
      // First jump (from ground or coyote time)
      gs.jumpHeld = true;
      gs.jumpHoldStart = performance.now();
      const spaceJumpMult = gs.theme === "space" ? 1.3 : 1.0;
      const icePatchMult = gs.onIcePatch ? 0.8 : 1.0;
      gs.vehicleVY =
        _runtimeJumpImpulse *
        gs.vehicleConfig.jumpMultiplier *
        spaceJumpMult *
        icePatchMult;
      gs.onGround = false;
      gs.coyoteTimer = 0;
      gs.landBounceTimer = 0;
      soundRef.current.playJump();
    } else if (
      !gs.onGround &&
      gs.coyoteTimer <= 0 &&
      gs.doubleJumpPowerActive &&
      !gs.doubleJumpUsed
    ) {
      // Double jump (only when already in the air AND first jump already used)
      gs.doubleJumpUsed = true;
      gs.doubleJumpPowerActive = false; // consume the power-up on use
      gs.jumpHeld = true;
      gs.jumpHoldStart = performance.now();
      const spaceJumpMult2 = gs.theme === "space" ? 1.3 : 1.0;
      gs.vehicleVY =
        _runtimeJumpImpulse *
        gs.vehicleConfig.jumpMultiplier *
        0.9 *
        spaceJumpMult2;
      soundRef.current.playJump();
      emitParticles(
        gs.particles,
        gs.vehicleX + gs.vehicleConfig.w / 2,
        gs.vehicleY + gs.vehicleConfig.h,
        10,
        "#44ff88",
        120,
        0.45,
        3,
      );
    } else if (!gs.onGround && gs.coyoteTimer <= 0) {
      // Jump buffer: remember the press for up to 100ms
      gs.jumpBufferTimer = 0.1;
    }
  }, []);

  const handleJumpEnd = useCallback(() => {
    const gs = stateRef.current;
    if (!gs || gs.status !== "playing") return;
    gs.jumpHeld = false;
    // Variable jump height: cut upward velocity on early release
    if (gs.vehicleVY < 0) {
      gs.vehicleVY *= 0.5;
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Escape" || e.code === "KeyP") {
        const gs = stateRef.current;
        if (gs && gs.status === "playing") {
          gs.paused = !gs.paused;
        }
        return;
      }
      if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
        if (e.code === "Space" || e.code === "ArrowUp") e.preventDefault();
        handleJumpStart();
      }
      if (e.code === "ArrowDown" || e.code === "KeyS") {
        const gs = stateRef.current;
        if (
          gs &&
          gs.status === "playing" &&
          gs.upgrades.turboDash > 0 &&
          gs.turboDashCooldown <= 0
        ) {
          const cooldown = 5 - gs.upgrades.turboDash;
          gs.turboDashCooldown = cooldown;
          gs.turboDashActive = 0.4;
          gs.turboDashFlash = 0.5;
          gs.powerUpNotif = { text: "⚡ TURBO DASH!", alpha: 1.0 };
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
        if (e.code === "Space" || e.code === "ArrowUp") e.preventDefault();
        handleJumpEnd();
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        const gs = stateRef.current;
        if (gs && gs.status === "playing") {
          gs.paused = true;
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [handleJumpStart, handleJumpEnd]);

  // Cancel any running animation frame on unmount
  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(() => {
    const drawMenuBg = (canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      const W = canvas.width;
      const H = canvas.height;
      // Deep midnight blue - pure sky, no warm tones
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "rgb(1,3,15)");
      g.addColorStop(0.35, "rgb(5,8,30)");
      g.addColorStop(0.7, "rgb(8,12,45)");
      g.addColorStop(1, "rgb(6,10,35)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      // Star field spread across full canvas height
      ctx.fillStyle = "rgba(255,255,255,0.6)";
      const starSeed = 42;
      for (let i = 0; i < 180; i++) {
        const sx = (((starSeed * (i * 7 + 3)) % 1000) / 1000) * W;
        const sy = (((starSeed * (i * 13 + 7)) % 1000) / 1000) * H;
        const sr = i % 3 === 0 ? 1.5 : 0.8;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    const onResize = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      // Don't overwrite canvas during active gameplay
      if (stateRef.current?.status !== "playing") {
        drawMenuBg(canvas);
      }
    };
    window.addEventListener("resize", onResize);
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      drawMenuBg(canvas);
    }
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: actor ref is stable
  const handleSubmitScore = useCallback(async () => {
    if (!playerName.trim()) return;
    setSubmitting(true);
    try {
      if (!actor) return;
      const submittedName = hardMode
        ? `${playerName.trim()} [H]`
        : playerName.trim();
      await actor.submitScore(submittedName, BigInt(finalScore));
      setSubmitted(true);
      const rank =
        leaderboard.findIndex((e) => e.playerName === submittedName) + 1;
      if (rank > 0) setPlayerRank(rank);
      fetchLeaderboard();
    } catch {
      setSubmitError(true);
      setTimeout(() => setSubmitError(false), 4000);
    } finally {
      setSubmitting(false);
    }
  }, [playerName, finalScore, fetchLeaderboard]);

  // ── Shop handlers ─────────────────────────────────────────────────────────
  const handleBuyUpgrade = useCallback(
    (
      type:
        | "betterTires"
        | "engineTune"
        | "helmet"
        | "coinMagnet"
        | "armorPlates"
        | "fuelReserve"
        | "turboDash",
    ) => {
      setShopCoins((prev) => {
        const costs: Record<string, number> = {
          betterTires: 25,
          engineTune: 35,
          helmet: 50,
          coinMagnet: 40,
          armorPlates: 60,
          fuelReserve: 35,
          turboDash: 45,
        };
        const maxStacks: Record<string, number> = {
          betterTires: 5,
          engineTune: 5,
          helmet: 1,
          coinMagnet: 3,
          armorPlates: 3,
          fuelReserve: 3,
          turboDash: 3,
        };
        const cost = costs[type];
        if (prev < cost) return prev;
        setShopUpgrades((prevUp) => {
          let next: Upgrades;
          if (type === "helmet") {
            if (prevUp.helmet) return prevUp;
            next = { ...prevUp, helmet: true };
          } else {
            const cur = prevUp[type as keyof Upgrades] as number;
            const max = maxStacks[type];
            if (cur >= max) return prevUp;
            next = { ...prevUp, [type]: cur + 1 };
          }
          saveUpgrades(next);
          return next;
        });
        const newCoins = prev - cost;
        saveSavedCoins(newCoins);
        return newCoins;
      });
    },
    [],
  );

  const handleShopContinue = useCallback(() => {
    setShopOpen(false);
  }, []);

  const vehicleEntries = Object.values(VEHICLE_CONFIGS);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-black">
      <canvas
        ref={canvasRef}
        data-ocid="game.canvas_target"
        className="absolute inset-0 w-full h-full"
        onPointerDown={handleJumpStart}
        onPointerUp={handleJumpEnd}
        onPointerLeave={handleJumpEnd}
        style={{ imageRendering: "pixelated", touchAction: "none" }}
        onTouchStart={(e) => {
          e.preventDefault();
          handleJumpStart();
        }}
        onTouchEnd={(e) => {
          e.preventDefault();
          handleJumpEnd();
        }}
      />

      {screen === "playing" && (
        <button
          type="button"
          data-ocid="game.jump_button"
          aria-label="Jump"
          style={{
            position: "absolute",
            bottom: 24,
            right: 24,
            width: 72,
            height: 72,
            borderRadius: "50%",
            background: "rgba(0,232,255,0.18)",
            border: "2px solid rgba(0,232,255,0.5)",
            color: "#00e8ff",
            fontSize: 32,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            userSelect: "none",
            WebkitUserSelect: "none",
            touchAction: "none",
            zIndex: 20,
            pointerEvents: "auto",
          }}
          onTouchStart={(e) => {
            e.preventDefault();
            handleJumpStart();
          }}
          onTouchEnd={(e) => {
            e.preventDefault();
            handleJumpEnd();
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            handleJumpStart();
          }}
          onMouseUp={(e) => {
            e.preventDefault();
            handleJumpEnd();
          }}
        >
          ↑
        </button>
      )}

      {screen === "playing" && (
        <button
          type="button"
          data-ocid="game.pause_button"
          onClick={() => {
            const gs = stateRef.current;
            if (gs && gs.status === "playing") gs.paused = !gs.paused;
          }}
          style={{
            position: "absolute",
            top: 10,
            right: 10,
            zIndex: 20,
            background: "rgba(0,0,0,0.55)",
            border: "1px solid rgba(0,232,255,0.35)",
            color: "rgba(0,232,255,0.8)",
            fontFamily: "monospace",
            fontWeight: "bold",
            fontSize: 14,
            padding: "4px 10px",
            cursor: "pointer",
            pointerEvents: "auto",
          }}
        >
          ❚❚
        </button>
      )}
      {screen === "playing" && (
        <button
          type="button"
          data-ocid="hud.toggle"
          onClick={() => sound.setMuted(!sound.isMuted)}
          className="absolute top-3 left-3 z-20 font-mono text-xs px-2 py-1 transition-all active:scale-95"
          style={{
            background: "rgba(0,0,0,0.55)",
            border: "1px solid rgba(255,255,255,0.15)",
            color: sound.isMuted ? "#667788" : "#00e8ff",
            fontSize: "18px",
            lineHeight: 1,
            cursor: "pointer",
          }}
          title={sound.isMuted ? "Unmute" : "Mute"}
        >
          {sound.isMuted ? "🔇" : "🔊"}
        </button>
      )}

      {screen === "start" && (
        <div className="absolute inset-0 z-10 pointer-events-none">
          {/* Scanline overlay */}
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,0,0,0.07) 2px, rgba(0,0,0,0.07) 4px)",
            }}
          />
          {/* Center content */}
          <div className="pointer-events-auto absolute inset-0 flex flex-row items-stretch">
            {/* CENTER — Title, controls, buttons */}
            <div className="flex-1 flex flex-col items-center justify-center gap-5 px-6 py-8 overflow-y-auto">
              {/* Title */}
              <div className="text-center">
                <div
                  className="font-mono font-bold tracking-[0.3em]"
                  style={{
                    fontSize: "clamp(2rem, 5vw, 4.5rem)",
                    color: "#00e8ff",
                    textShadow:
                      "0 0 20px #00e8ff, 0 0 40px #00e8ff88, 4px 4px 0 #005588",
                    letterSpacing: "0.35em",
                  }}
                >
                  SKY RIDERS
                </div>
                <div
                  className="font-mono text-sm tracking-widest mt-2 italic"
                  style={{ color: "#ffcc00", textShadow: "0 0 8px #ffcc0088" }}
                >
                  ✦ SOME RIDERS NEVER LAND ✦
                </div>
              </div>

              {/* Controls */}
              <div
                className="font-mono text-xs text-center px-6 py-3 w-full max-w-xs"
                style={{
                  background: "rgba(0,0,0,0.55)",
                  border: "1px solid rgba(255,200,50,0.25)",
                  color: "#88aacc",
                  lineHeight: "1.7",
                }}
              >
                <div
                  style={{
                    color: "#ffcc00",
                    marginBottom: 6,
                    letterSpacing: "0.2em",
                    fontSize: "11px",
                  }}
                >
                  ◈ CONTROLS ◈
                </div>
                <div
                  className="flex flex-col gap-1 items-center"
                  style={{ color: "#aaccee", fontSize: "10px" }}
                >
                  <div>
                    <span style={{ color: "#00e8ff" }}>SPACE / UP</span> &nbsp;—
                    Jump
                  </div>
                  <div>
                    <span style={{ color: "#00e8ff" }}>DOUBLE TAP</span> &nbsp;—
                    Double jump
                  </div>
                  <div>
                    <span style={{ color: "#00e8ff" }}>TAP SCREEN</span> &nbsp;—
                    Jump (mobile)
                  </div>
                  <div>
                    <span style={{ color: "#ff8800" }}>S / ↓ KEY</span> &nbsp;—
                    ⚡ Turbo Dash
                  </div>
                  <div>
                    <span style={{ color: "#ffcc00" }}>COINS</span> &nbsp;—
                    Collect to upgrade
                  </div>
                  <div>
                    <span style={{ color: "#ff4444" }}>HAZARDS</span> &nbsp;—
                    Dodge to survive
                  </div>
                </div>
              </div>

              {/* Hard Mode Toggle */}
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  data-ocid="start.toggle"
                  onClick={() => setHardMode((v) => !v)}
                  className="font-mono font-bold tracking-wider text-sm px-6 py-2 transition-all duration-150 active:scale-95"
                  style={{
                    background: hardMode
                      ? "rgba(200,20,20,0.15)"
                      : "rgba(255,255,255,0.04)",
                    color: hardMode ? "#ff4444" : "#667788",
                    border: hardMode
                      ? "2px solid #ff4444"
                      : "2px solid #334455",
                    boxShadow: hardMode ? "0 0 14px #ff444466" : "none",
                    clipPath:
                      "polygon(6px 0%, 100% 0%, calc(100% - 6px) 100%, 0% 100%)",
                  }}
                >
                  ⚡ HARD MODE {hardMode ? "ON" : "OFF"}
                </button>
              </div>
              {hardMode && (
                <div
                  className="font-mono text-xs text-center px-4 py-2 max-w-xs"
                  style={{
                    background: "rgba(80,0,0,0.4)",
                    border: "1px solid #ff444444",
                    color: "#ff8888",
                    lineHeight: "1.6",
                  }}
                >
                  2× speed ramp · 40% more hazards
                  <br />
                  <span style={{ color: "#ff4444" }}>[H]</span> score prefix ·
                  separate leaderboard rank
                </div>
              )}

              {/* Play button */}
              <button
                type="button"
                data-ocid="start.primary_button"
                onClick={() => setScreen("vehicle-select")}
                className="font-mono font-bold tracking-widest text-lg px-12 py-4 transition-all duration-150 active:scale-95"
                style={{
                  background: "#00e8ff",
                  color: "#001820",
                  border: "3px solid #ffffff44",
                  boxShadow: "0 0 20px #00e8ff88, 4px 4px 0 #005588",
                  clipPath:
                    "polygon(8px 0%, 100% 0%, calc(100% - 8px) 100%, 0% 100%)",
                }}
              >
                ► PLAY
              </button>
              <button
                type="button"
                data-ocid="start.secondary_button"
                onClick={() => {
                  setCustomizeCoins(loadSavedCoins());
                  setOwnedColors(loadOwnedColors());
                  setOwnedDecals(loadOwnedDecals());
                  setScreen("customize");
                }}
                className="font-mono font-bold tracking-widest text-sm px-8 py-3 transition-all duration-150 active:scale-95"
                style={{
                  background: "transparent",
                  color: "#ffcc00",
                  border: "2px solid #ffcc0066",
                  boxShadow: "0 0 12px #ffcc0044",
                  clipPath:
                    "polygon(6px 0%, 100% 0%, calc(100% - 6px) 100%, 0% 100%)",
                }}
              >
                🎨 CUSTOMIZE
              </button>
            </div>
          </div>
        </div>
      )}

      {screen === "customize" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center z-10">
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,0,0,0.06) 2px, rgba(0,0,0,0.06) 4px)",
            }}
          />
          <div
            className="relative flex flex-col items-center gap-5 w-full max-w-md mx-4 px-6 py-8"
            style={{
              background: "rgba(0,8,20,0.97)",
              border: "2px solid #ffcc0044",
              boxShadow: "0 0 60px rgba(255,204,0,0.1)",
            }}
          >
            <div
              className="font-mono font-bold tracking-[0.25em] text-2xl"
              style={{
                color: "#ffcc00",
                textShadow: "0 0 12px #ffcc0088, 2px 2px 0 #664400",
              }}
            >
              🎨 CUSTOMIZE
            </div>
            {/* Coin balance */}
            <div className="font-mono text-sm" style={{ color: "#ffcc00" }}>
              🪙 {customizeCoins} coins available
            </div>

            {/* Vehicle Preview */}
            <div className="flex flex-col items-center gap-2">
              <div className="font-mono text-xs" style={{ color: "#aaddee" }}>
                PREVIEW
              </div>
              <VehiclePreviewCanvas
                vehicle={VEHICLE_CONFIGS[selectedVehicle]}
                paintColor={paintColor}
                decal={decal}
              />
            </div>

            {/* Paint Colors */}
            <div className="w-full">
              <div
                className="font-mono text-xs mb-2"
                style={{ color: "#aaddee" }}
              >
                PAINT COLOR
              </div>
              <div className="flex gap-2 flex-wrap">
                {(
                  [
                    {
                      id: "default",
                      label: "DEFAULT",
                      color: "#e83030",
                      cost: 0,
                    },
                    { id: "blue", label: "BLUE", color: "#3080e8", cost: 50 },
                    { id: "green", label: "GREEN", color: "#30c860", cost: 50 },
                    {
                      id: "yellow",
                      label: "YELLOW",
                      color: "#e8c030",
                      cost: 50,
                    },
                    {
                      id: "purple",
                      label: "PURPLE",
                      color: "#9030e8",
                      cost: 50,
                    },
                  ] as const
                ).map((pc) => {
                  const owned = pc.cost === 0 || ownedColors.has(pc.id);
                  const isSelected = paintColor === pc.id;
                  return (
                    <button
                      key={pc.id}
                      type="button"
                      data-ocid="customize.paint_color.button"
                      onClick={() => {
                        if (owned) {
                          // Already owned — just select
                          setPaintColor(pc.id);
                          savePaintColor(pc.id);
                        } else if (customizeCoins >= pc.cost) {
                          // Purchase once
                          const newCoins = customizeCoins - pc.cost;
                          saveSavedCoins(newCoins);
                          setCustomizeCoins(newCoins);
                          const newOwned = new Set(ownedColors).add(pc.id);
                          setOwnedColors(newOwned);
                          saveOwnedColors(newOwned);
                          setPaintColor(pc.id);
                          savePaintColor(pc.id);
                        }
                      }}
                      className="flex flex-col items-center gap-1 px-3 py-2 transition-all duration-150"
                      style={{
                        background: isSelected
                          ? "rgba(255,204,0,0.15)"
                          : "rgba(255,255,255,0.04)",
                        border: isSelected
                          ? "2px solid #ffcc00"
                          : "2px solid #334455",
                        cursor:
                          owned || customizeCoins >= pc.cost
                            ? "pointer"
                            : "not-allowed",
                        opacity: owned || customizeCoins >= pc.cost ? 1 : 0.5,
                      }}
                    >
                      <div
                        style={{
                          width: 24,
                          height: 24,
                          background: pc.color,
                          border: "2px solid #ffffff44",
                        }}
                      />
                      <div
                        className="font-mono text-xs"
                        style={{
                          color: isSelected ? "#ffcc00" : "#aaaaaa",
                          fontSize: 9,
                        }}
                      >
                        {pc.cost === 0
                          ? "FREE"
                          : owned
                            ? "OWNED"
                            : `${pc.cost}🪙`}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Decals */}
            <div className="w-full">
              <div
                className="font-mono text-xs mb-2"
                style={{ color: "#aaddee" }}
              >
                DECAL
              </div>
              <div className="flex gap-2 flex-wrap">
                {(
                  [
                    { id: "none", label: "NONE", icon: "✖", cost: 0 },
                    { id: "flames", label: "FLAMES", icon: "🔥", cost: 30 },
                    { id: "stars", label: "STARS", icon: "⭐", cost: 30 },
                    { id: "stripes", label: "STRIPES", icon: "▬", cost: 30 },
                  ] as const
                ).map((d) => {
                  const owned = d.cost === 0 || ownedDecals.has(d.id);
                  const isSelected = decal === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      data-ocid="customize.decal.button"
                      onClick={() => {
                        if (owned) {
                          setDecal(d.id);
                          saveDecal(d.id);
                        } else if (customizeCoins >= d.cost) {
                          const newCoins = customizeCoins - d.cost;
                          saveSavedCoins(newCoins);
                          setCustomizeCoins(newCoins);
                          const newOwned = new Set(ownedDecals).add(d.id);
                          setOwnedDecals(newOwned);
                          saveOwnedDecals(newOwned);
                          setDecal(d.id);
                          saveDecal(d.id);
                        }
                      }}
                      className="flex flex-col items-center gap-1 px-4 py-2 transition-all duration-150"
                      style={{
                        background: isSelected
                          ? "rgba(255,204,0,0.15)"
                          : "rgba(255,255,255,0.04)",
                        border: isSelected
                          ? "2px solid #ffcc00"
                          : "2px solid #334455",
                        cursor:
                          owned || customizeCoins >= d.cost
                            ? "pointer"
                            : "not-allowed",
                        opacity: owned || customizeCoins >= d.cost ? 1 : 0.5,
                      }}
                    >
                      <div className="text-xl">{d.icon}</div>
                      <div
                        className="font-mono text-xs"
                        style={{
                          color: isSelected ? "#ffcc00" : "#aaaaaa",
                          fontSize: 9,
                        }}
                      >
                        {d.label}
                      </div>
                      <div
                        className="font-mono"
                        style={{ color: "#887755", fontSize: 9 }}
                      >
                        {d.cost === 0 ? "FREE" : `${d.cost}🪙`}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              data-ocid="customize.close_button"
              onClick={() => setScreen("start")}
              className="font-mono font-bold tracking-widest text-sm px-8 py-3 mt-2 transition-all duration-150 active:scale-95"
              style={{
                background: "transparent",
                color: "#aaddee",
                border: "2px solid #334455",
                cursor: "pointer",
              }}
            >
              ← BACK
            </button>
          </div>
        </div>
      )}

      {screen === "vehicle-select" && (
        <div className="absolute inset-0 flex flex-col items-center justify-center z-10">
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,0,0,0.06) 2px, rgba(0,0,0,0.06) 4px)",
            }}
          />
          <div
            className="relative flex flex-col items-center gap-6 w-full max-w-lg mx-4 px-6 py-8"
            style={{
              background: "rgba(0,8,20,0.96)",
              border: "2px solid #00e8ff44",
              boxShadow: "0 0 60px rgba(0,232,255,0.1)",
            }}
          >
            <div
              className="font-mono font-bold tracking-[0.25em] text-2xl"
              style={{
                color: "#00e8ff",
                textShadow: "0 0 12px #00e8ff88, 2px 2px 0 #005588",
              }}
            >
              SELECT VEHICLE
            </div>
            <div className="flex flex-col sm:flex-row gap-4 w-full">
              {vehicleEntries.map((vehicle, idx) => {
                const isSelected = selectedVehicle === vehicle.type;
                return (
                  <button
                    key={vehicle.type}
                    type="button"
                    data-ocid={
                      idx === 0
                        ? "vehicle_select.card.1"
                        : "vehicle_select.card.2"
                    }
                    onClick={() => {
                      setSelectedVehicle(vehicle.type);
                      localStorage.setItem("skyRiderVehicle", vehicle.type);
                    }}
                    className="flex-1 flex flex-col items-center gap-3 p-4 transition-all duration-150 active:scale-[0.98]"
                    style={{
                      background: isSelected
                        ? "rgba(0,232,255,0.08)"
                        : "rgba(255,255,255,0.02)",
                      border: isSelected
                        ? "2px solid #00e8ff"
                        : "2px solid #223344",
                      boxShadow: isSelected
                        ? "0 0 20px rgba(0,232,255,0.25), inset 0 0 20px rgba(0,232,255,0.05)"
                        : "none",
                      cursor: "pointer",
                    }}
                  >
                    <VehiclePreviewCanvas vehicle={vehicle} />
                    <div
                      className="font-mono font-bold tracking-widest text-sm"
                      style={{
                        color: isSelected ? "#00e8ff" : "#aaddee",
                        textShadow: isSelected ? "0 0 8px #00e8ff66" : "none",
                      }}
                    >
                      {vehicle.label}
                    </div>
                    <div
                      className="font-mono text-xs text-center px-1"
                      style={{ color: "#556677", lineHeight: 1.6 }}
                    >
                      {vehicle.desc}
                    </div>
                    <div className="flex flex-col gap-1 w-full mt-1">
                      <StatBar label="SPEED" value={vehicle.stats.speed} />
                      <StatBar label="JUMP" value={vehicle.stats.jump} />
                      <StatBar label="STABLE" value={vehicle.stats.stability} />
                    </div>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              data-ocid="vehicle_select.primary_button"
              onClick={() => startGame(VEHICLE_CONFIGS[selectedVehicle])}
              className="font-mono font-bold tracking-widest text-base px-10 py-3 transition-all duration-150 active:scale-95"
              style={{
                background: "#00e8ff",
                color: "#001820",
                border: "2px solid #ffffff44",
                boxShadow: "0 0 16px #00e8ff66, 3px 3px 0 #005588",
              }}
            >
              ► GO
            </button>
            <button
              type="button"
              data-ocid="vehicle_select.secondary_button"
              onClick={() => {
                soundRef.current.stopMusic();
                setScreen("start");
              }}
              className="font-mono text-xs"
              style={{
                color: "#445566",
                background: "none",
                border: "none",
                cursor: "pointer",
              }}
            >
              ← BACK
            </button>
          </div>
        </div>
      )}

      {/* ── Upgrade Shop (shown immediately after death) ── */}
      {screen === "dead" && shopOpen && (
        <UpgradeShop
          savedCoins={shopCoins}
          upgrades={shopUpgrades}
          onBuy={handleBuyUpgrade}
          onContinue={handleShopContinue}
        />
      )}

      {screen === "dead" && !shopOpen && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center z-10"
          onClick={(e) => {
            // Tap anywhere on dead screen to restart (mobile UX)
            if (e.target === e.currentTarget) {
              setShopOpen(false);
              setScreen("vehicle-select");
            }
          }}
          onKeyDown={(e) => {
            if (
              (e.key === "Enter" || e.key === " ") &&
              e.target === e.currentTarget
            ) {
              setShopOpen(false);
              setScreen("vehicle-select");
            }
          }}
        >
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                "repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,0,0,0.06) 2px, rgba(0,0,0,0.06) 4px)",
            }}
          />
          <div
            className="relative flex flex-col items-center gap-4 w-full max-w-md mx-4 px-6 py-8"
            style={{
              background: "rgba(0,4,12,0.97)",
              border: "2px solid #e83030",
              boxShadow: "0 0 40px rgba(232,48,48,0.2)",
            }}
          >
            <div
              className="font-mono font-bold tracking-[0.3em] text-3xl"
              style={{
                color: "#e83030",
                textShadow: "0 0 16px #e8303088, 2px 2px 0 #880000",
              }}
            >
              GAME OVER
            </div>
            <div className="flex justify-center mb-1">
              <div
                className="font-mono text-sm tracking-wider"
                style={{ color: "#aa88ff" }}
              >
                ↑ REACHED:{" "}
                {finalElapsed < 55
                  ? "THE GROUND"
                  : finalElapsed < 100
                    ? "THE SKY"
                    : finalElapsed < 145
                      ? "THE DESERT"
                      : finalElapsed < 190
                        ? "THE STORM"
                        : finalElapsed < 250
                          ? "MOUNT OLYMPUS"
                          : finalElapsed < 310
                            ? "THE ICE REALM"
                            : finalElapsed < 370
                              ? "THE DREAMING"
                              : finalElapsed < 430
                                ? "ALIEN INVASION"
                                : finalElapsed < 490
                                  ? "THE MIRROR"
                                  : finalElapsed < 550
                                    ? "DEEP SPACE"
                                    : "THE BEYOND"}
              </div>
            </div>
            <div className="flex gap-6 flex-wrap justify-center">
              <div className="text-center">
                <div className="font-mono text-xs" style={{ color: "#667788" }}>
                  TIME
                </div>
                <div
                  className="font-mono font-bold text-2xl"
                  style={{ color: "#44ff88" }}
                >
                  {String(Math.floor(finalElapsed / 60)).padStart(2, "0")}:
                  {String(Math.floor(finalElapsed % 60)).padStart(2, "0")}
                </div>
              </div>
              <div className="text-center">
                <div className="font-mono text-xs" style={{ color: "#667788" }}>
                  SCORE
                </div>
                <div
                  className="font-mono font-bold text-2xl"
                  style={{ color: "#00e8ff" }}
                >
                  {String(finalScore).padStart(5, "0")}
                </div>
              </div>
              <div className="text-center">
                <div className="font-mono text-xs" style={{ color: "#667788" }}>
                  BEST
                </div>
                <div
                  className="font-mono font-bold text-2xl"
                  style={{ color: "#ffcc00" }}
                >
                  {String(finalBest).padStart(5, "0")}
                </div>
              </div>
              <div className="text-center">
                <div className="font-mono text-xs" style={{ color: "#667788" }}>
                  COINS
                </div>
                <div
                  className="font-mono font-bold text-2xl"
                  style={{ color: "#FFD700" }}
                >
                  🪙 {shopCoins}
                </div>
              </div>
            </div>

            {!submitted ? (
              <div className="flex flex-col items-center gap-3 w-full">
                <div
                  className="font-mono text-xs tracking-wider"
                  style={{ color: "#667788" }}
                >
                  ENTER NAME FOR LEADERBOARD
                </div>
                <input
                  data-ocid="dead.input"
                  type="text"
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && handleSubmitScore()}
                  maxLength={20}
                  placeholder="YOUR NAME"
                  className="font-mono text-sm w-full text-center py-2 px-4"
                  style={{
                    background: "rgba(0,232,255,0.05)",
                    border: "1px solid #00e8ff44",
                    color: "#00e8ff",
                    outline: "none",
                  }}
                />
                <button
                  type="button"
                  data-ocid="dead.submit_button"
                  onClick={handleSubmitScore}
                  disabled={submitting || !playerName.trim()}
                  className="font-mono font-bold tracking-widest text-sm px-8 py-2 transition-all active:scale-95"
                  style={{
                    background:
                      submitting || !playerName.trim() ? "#1a2a3a" : "#00e8ff",
                    color:
                      submitting || !playerName.trim() ? "#445566" : "#001820",
                    border: "2px solid #00e8ff44",
                    cursor:
                      submitting || !playerName.trim()
                        ? "not-allowed"
                        : "pointer",
                  }}
                >
                  {submitting ? "SUBMITTING..." : "SUBMIT SCORE"}
                </button>
                {submitError && (
                  <div
                    className="font-mono text-xs"
                    style={{ color: "#ff4444" }}
                    data-ocid="dead.submit_error"
                  >
                    ✗ Failed to submit — check your connection and try again.
                  </div>
                )}
              </div>
            ) : (
              <div
                className="flex flex-col items-center gap-2"
                data-ocid="dead.success_state"
              >
                <div className="font-mono text-sm" style={{ color: "#44ff88" }}>
                  ✓ SCORE SUBMITTED!
                </div>
                {playerRank > 0 && (
                  <div
                    className="font-mono text-xs font-bold"
                    style={{ color: "#ffcc00" }}
                  >
                    #{playerRank} ON THE LEADERBOARD
                  </div>
                )}
                <div className="flex items-center gap-2 mt-1">
                  <button
                    type="button"
                    data-ocid="dead.secondary_button"
                    onClick={() => {
                      const zoneLabel =
                        finalElapsed < 55
                          ? "THE GROUND"
                          : finalElapsed < 100
                            ? "THE SKY"
                            : finalElapsed < 145
                              ? "THE DESERT"
                              : finalElapsed < 190
                                ? "THE STORM"
                                : finalElapsed < 250
                                  ? "MOUNT OLYMPUS"
                                  : finalElapsed < 310
                                    ? "THE ICE REALM"
                                    : finalElapsed < 370
                                      ? "THE DREAMING"
                                      : finalElapsed < 430
                                        ? "ALIEN INVASION"
                                        : finalElapsed < 490
                                          ? "THE MIRROR"
                                          : finalElapsed < 550
                                            ? "DEEP SPACE"
                                            : "THE BEYOND";
                      const mins = String(
                        Math.floor(finalElapsed / 60),
                      ).padStart(2, "0");
                      const secs = String(
                        Math.floor(finalElapsed % 60),
                      ).padStart(2, "0");
                      const msg = `I rode to ${zoneLabel} in Sky Riders! Score: ${finalScore} | Time: ${mins}:${secs} | Play at ${window.location.href}`;
                      navigator.clipboard.writeText(msg).then(() => {
                        setShareCopied(true);
                        setTimeout(() => setShareCopied(false), 2500);
                      });
                    }}
                    className="font-mono text-xs px-3 py-1 rounded"
                    style={{
                      background: "#ffcc00",
                      color: "#1a1000",
                      border: "2px solid #ffcc0088",
                      cursor: "pointer",
                    }}
                  >
                    ⬆ SHARE
                  </button>
                  {shareCopied && (
                    <span
                      className="font-mono text-xs"
                      style={{ color: "#44ff88" }}
                    >
                      ✓ COPIED!
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Leaderboard */}
            <div className="w-full">
              <div
                className="font-mono text-xs tracking-wider mb-2"
                style={{ color: "#ffcc00" }}
              >
                ◈ TOP SCORES ◈
              </div>
              {/* Filter tabs: ALL / NORMAL / HARD */}
              <div className="flex gap-1 mb-2">
                {(["all", "normal", "hard"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    data-ocid={`leaderboard.${f}.tab`}
                    onClick={() => setLbFilter(f)}
                    className="font-mono text-xs px-2 py-1 transition-all"
                    style={{
                      background: lbFilter === f ? "#00e8ff22" : "transparent",
                      border:
                        lbFilter === f
                          ? "1px solid #00e8ff"
                          : "1px solid #334455",
                      color: lbFilter === f ? "#00e8ff" : "#667788",
                      cursor: "pointer",
                      letterSpacing: "0.08em",
                    }}
                  >
                    {f.toUpperCase()}
                  </button>
                ))}
              </div>
              {loadingBoard ? (
                <div
                  className="font-mono text-xs"
                  style={{ color: "#445566" }}
                  data-ocid="dead.loading_state"
                >
                  Loading...
                </div>
              ) : leaderboard.length === 0 ? (
                <div
                  className="font-mono text-xs"
                  style={{ color: "#445566" }}
                  data-ocid="leaderboard.empty_state"
                >
                  No scores yet.
                </div>
              ) : (
                <div
                  className="flex flex-col gap-1"
                  data-ocid="leaderboard.list"
                >
                  {leaderboard
                    .filter((entry) => {
                      if (lbFilter === "hard")
                        return entry.playerName.endsWith(" [H]");
                      if (lbFilter === "normal")
                        return !entry.playerName.endsWith(" [H]");
                      return true;
                    })
                    .slice(0, 10)
                    .map((entry, i) => (
                      <div
                        key={`${entry.playerName}-${i}`}
                        data-ocid={`leaderboard.item.${i + 1}`}
                        className="flex justify-between font-mono text-xs py-1"
                        style={{
                          borderBottom: "1px solid rgba(0,232,255,0.08)",
                          color: i === 0 ? "#ffcc00" : "#aaddee",
                        }}
                      >
                        <span>
                          {i + 1}. {entry.playerName}
                        </span>
                        <span>
                          {String(Number(entry.score)).padStart(5, "0")}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                data-ocid="dead.primary_button"
                onClick={() => {
                  setShopOpen(false);
                  setScreen("vehicle-select");
                }}
                className="font-mono font-bold tracking-widest text-sm px-8 py-3 transition-all active:scale-95"
                style={{
                  background: "#00e8ff",
                  color: "#001820",
                  border: "2px solid #ffffff44",
                  boxShadow: "0 0 12px #00e8ff66",
                }}
              >
                ► PLAY AGAIN
              </button>
              <button
                type="button"
                data-ocid="dead.secondary_button"
                onClick={() => {
                  setShopCoins(loadSavedCoins());
                  setShopUpgrades(loadUpgrades());
                  setShopOpen(true);
                }}
                className="font-mono font-bold text-xs px-4 py-3 transition-all active:scale-95"
                style={{
                  background: "rgba(255,215,0,0.1)",
                  color: "#FFD700",
                  border: "2px solid #FFD70044",
                  cursor: "pointer",
                }}
              >
                🛒 SHOP
              </button>
            </div>
            {/* Controls quick-ref */}
            <div
              className="font-mono text-xs mt-2 px-4 py-2 w-full"
              style={{
                background: "rgba(0,0,0,0.4)",
                border: "1px solid rgba(0,232,255,0.12)",
                color: "#446677",
                lineHeight: "1.8",
              }}
            >
              <div
                style={{
                  color: "#334455",
                  marginBottom: 3,
                  fontSize: 9,
                  letterSpacing: "0.15em",
                }}
              >
                CONTROLS
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 justify-center">
                <span>
                  <span style={{ color: "#00e8ff" }}>SPACE/↑</span> Jump
                </span>
                <span>
                  <span style={{ color: "#00e8ff" }}>DOUBLE TAP</span> 2× Jump
                </span>
                <span>
                  <span style={{ color: "#ff8800" }}>S / ↓</span> ⚡ Turbo Dash
                </span>
                <span>
                  <span style={{ color: "#aaaaaa" }}>P / ESC</span> Pause
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── WIN SCREEN ── */}
      {screen === "won" && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center z-10 overflow-hidden"
          style={{
            background:
              "radial-gradient(ellipse at 50% 40%, #1a0040 0%, #08001a 60%, #000000 100%)",
          }}
        >
          {/* Animated cosmic background canvas */}
          <canvas
            ref={(c) => {
              if (!c) return;
              const ctx2 = c.getContext("2d");
              if (!ctx2) return;
              c.width = c.offsetWidth;
              c.height = c.offsetHeight;
              let _wonRaf = 0;
              let wonT = 0;
              const W2 = c.width;
              const H2 = c.height;
              const particles: Array<{
                x: number;
                y: number;
                vx: number;
                vy: number;
                size: number;
                hue: number;
              }> = [];
              for (let p = 0; p < 60; p++) {
                particles.push({
                  x: Math.random() * W2,
                  y: Math.random() * H2,
                  vx: (Math.random() - 0.5) * 0.4,
                  vy: -Math.random() * 0.5 - 0.2,
                  size: Math.random() * 2 + 1,
                  hue: 260 + Math.random() * 80,
                });
              }
              const runes = Array.from({ length: 7 }, (_, i) => ({
                x: W2 * (0.08 + i * 0.14),
                y: H2 * (0.12 + (i % 3) * 0.18),
                size: 14 + (i % 3) * 8,
                rot: 0,
              }));
              function animWon() {
                wonT += 0.016;
                ctx2!.clearRect(0, 0, W2, H2);
                // Particle drift
                for (const pt of particles) {
                  pt.x += pt.vx;
                  pt.y += pt.vy;
                  if (pt.y < -4) {
                    pt.y = H2 + 4;
                    pt.x = Math.random() * W2;
                  }
                  if (pt.x < -4) pt.x = W2 + 4;
                  if (pt.x > W2 + 4) pt.x = -4;
                  const alpha = 0.4 + 0.4 * Math.sin(wonT * 1.5 + pt.hue);
                  ctx2!.fillStyle = `hsla(${pt.hue},100%,80%,${alpha})`;
                  ctx2!.fillRect(
                    Math.round(pt.x),
                    Math.round(pt.y),
                    pt.size,
                    pt.size,
                  );
                }
                // Rune-stars
                for (const rs of runes) {
                  rs.rot += 0.008;
                  const pulse3 = 0.5 + 0.5 * Math.sin(wonT * 1.2 + rs.x);
                  ctx2!.save();
                  ctx2!.translate(rs.x, rs.y);
                  ctx2!.rotate(rs.rot);
                  ctx2!.shadowColor = `rgba(180,80,255,${0.9 * pulse3})`;
                  ctx2!.shadowBlur = 16 + pulse3 * 14;
                  ctx2!.strokeStyle = `rgba(200,130,255,${0.6 * pulse3})`;
                  ctx2!.lineWidth = 1.5;
                  for (let arm2 = 0; arm2 < 6; arm2++) {
                    ctx2!.save();
                    ctx2!.rotate((arm2 * Math.PI * 2) / 6);
                    ctx2!.beginPath();
                    ctx2!.moveTo(0, 0);
                    ctx2!.lineTo(0, -rs.size);
                    ctx2!.stroke();
                    ctx2!.beginPath();
                    ctx2!.moveTo(-rs.size * 0.2, -rs.size * 0.5);
                    ctx2!.lineTo(rs.size * 0.2, -rs.size * 0.5);
                    ctx2!.stroke();
                    ctx2!.restore();
                  }
                  ctx2!.fillStyle = `rgba(230,180,255,${pulse3})`;
                  ctx2!.fillRect(-2, -2, 4, 4);
                  ctx2!.shadowBlur = 0;
                  ctx2!.restore();
                }
                _wonRaf = requestAnimationFrame(animWon);
              }
              animWon();
              // cleanup stored on element
            }}
            className="absolute inset-0 w-full h-full pointer-events-none"
            style={{ opacity: 0.7 }}
          />

          {/* Content */}
          <div
            className="relative z-10 flex flex-col items-center gap-5 w-full max-w-lg mx-4 px-6 py-10"
            style={{
              background: "rgba(5,0,20,0.85)",
              border: "2px solid rgba(180,80,255,0.6)",
              boxShadow:
                "0 0 60px rgba(160,60,255,0.3), 0 0 120px rgba(100,0,200,0.15)",
            }}
          >
            {/* Pulsing mandala icon */}
            <div
              className="text-5xl"
              style={{
                animation: "spin 8s linear infinite",
                filter: "drop-shadow(0 0 12px rgba(200,100,255,0.9))",
              }}
            >
              ✦
            </div>

            <div
              className="font-mono font-bold tracking-[0.25em] text-center"
              style={{
                fontSize: "clamp(1.4rem, 5vw, 2.4rem)",
                color: "#e8c0ff",
                textShadow:
                  "0 0 30px rgba(200,80,255,0.9), 0 0 60px rgba(140,40,220,0.5), 2px 2px 0 #3a0060",
                lineHeight: 1.1,
              }}
            >
              YOU
              <br />
              TRANSCENDED
            </div>

            <div
              className="font-mono tracking-[0.2em] text-center"
              style={{
                color: "rgba(200,160,255,0.7)",
                fontSize: "0.85rem",
                fontStyle: "italic",
              }}
            >
              "Some riders never land."
            </div>

            <div
              className="w-full h-px"
              style={{
                background:
                  "linear-gradient(90deg, transparent, rgba(180,80,255,0.5), transparent)",
              }}
            />

            {/* Stats */}
            <div className="flex gap-6 flex-wrap justify-center">
              <div className="text-center">
                <div
                  className="font-mono text-xs mb-1"
                  style={{ color: "#667788" }}
                >
                  ZONE REACHED
                </div>
                <div
                  className="font-mono font-bold text-sm"
                  style={{ color: "#c080ff" }}
                >
                  THE VOID BEYOND
                </div>
              </div>
              <div className="text-center">
                <div
                  className="font-mono text-xs mb-1"
                  style={{ color: "#667788" }}
                >
                  TIME
                </div>
                <div
                  className="font-mono font-bold text-2xl"
                  style={{ color: "#44ff88" }}
                >
                  {String(Math.floor(finalElapsed / 60)).padStart(2, "0")}:
                  {String(Math.floor(finalElapsed % 60)).padStart(2, "0")}
                </div>
              </div>
              <div className="text-center">
                <div
                  className="font-mono text-xs mb-1"
                  style={{ color: "#667788" }}
                >
                  SCORE
                </div>
                <div
                  className="font-mono font-bold text-2xl"
                  style={{ color: "#00e8ff" }}
                >
                  {String(finalScore).padStart(5, "0")}
                </div>
              </div>
              <div className="text-center">
                <div
                  className="font-mono text-xs mb-1"
                  style={{ color: "#667788" }}
                >
                  BEST
                </div>
                <div
                  className="font-mono font-bold text-2xl"
                  style={{ color: "#ffcc00" }}
                >
                  {String(finalBest).padStart(5, "0")}
                </div>
              </div>
            </div>

            <div
              className="w-full h-px"
              style={{
                background:
                  "linear-gradient(90deg, transparent, rgba(180,80,255,0.5), transparent)",
              }}
            />

            {/* Buttons */}
            <div className="flex gap-4 flex-wrap justify-center">
              <button
                type="button"
                data-ocid="won.primary_button"
                onClick={() => {
                  setSubmitted(false);
                  setScreen("vehicle-select");
                }}
                className="font-mono font-bold tracking-widest text-sm px-8 py-3 transition-all active:scale-95"
                style={{
                  background: "linear-gradient(135deg, #8000cc, #6000aa)",
                  color: "#f0d0ff",
                  border: "2px solid rgba(200,100,255,0.5)",
                  boxShadow: "0 0 20px rgba(160,60,255,0.4)",
                  cursor: "pointer",
                }}
              >
                ► PLAY AGAIN
              </button>
              <button
                type="button"
                data-ocid="won.secondary_button"
                onClick={() => {
                  const mins = String(Math.floor(finalElapsed / 60)).padStart(
                    2,
                    "0",
                  );
                  const secs = String(Math.floor(finalElapsed % 60)).padStart(
                    2,
                    "0",
                  );
                  const msg = `I TRANSCENDED in Sky Riders! Score: ${finalScore} | Time: ${mins}:${secs} | I reached THE VOID BEYOND. Some riders never land. Play at ${window.location.href}`;
                  navigator.clipboard.writeText(msg).then(() => {
                    setShareCopied(true);
                    setTimeout(() => setShareCopied(false), 2500);
                  });
                }}
                className="font-mono font-bold text-xs px-5 py-3 transition-all active:scale-95 flex items-center gap-2"
                style={{
                  background: "rgba(255,200,0,0.1)",
                  color: "#ffcc00",
                  border: "2px solid rgba(255,200,0,0.4)",
                  cursor: "pointer",
                }}
              >
                ⬆ SHARE
              </button>
            </div>
            {shareCopied && (
              <span className="font-mono text-xs" style={{ color: "#44ff88" }}>
                ✓ COPIED TO CLIPBOARD!
              </span>
            )}
          </div>
        </div>
      )}

      {/* ── WIN SCREEN ── */}

      {/* Footer */}
      {/* Checkpoint Respawn Offer */}
      {showCheckpointOffer && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center z-20"
          style={{ background: "rgba(0,0,0,0.75)" }}
        >
          <div
            className="flex flex-col items-center gap-5 px-8 py-8 max-w-sm w-full mx-4"
            style={{
              background: "rgba(0,8,20,0.98)",
              border: "2px solid #44ff88",
              boxShadow: "0 0 40px rgba(68,255,136,0.3)",
            }}
            data-ocid="checkpoint.dialog"
          >
            <div
              className="font-mono font-bold tracking-widest text-2xl"
              style={{ color: "#44ff88", textShadow: "0 0 12px #44ff8888" }}
            >
              🚩 CHECKPOINT!
            </div>
            <div
              className="font-mono text-sm text-center"
              style={{ color: "#aaddee", lineHeight: "1.7" }}
            >
              You reached a checkpoint.
              <br />
              Respawn here with{" "}
              <span style={{ color: "#ffcc00" }}>50% score penalty</span>?
            </div>
            {checkpointDataRef.current && (
              <div className="font-mono text-xs" style={{ color: "#ffcc00" }}>
                Checkpoint score:{" "}
                {String(
                  Math.floor((checkpointDataRef.current?.score ?? 0) * 0.5),
                ).padStart(5, "0")}
              </div>
            )}
            <div className="flex gap-3 mt-2">
              <button
                type="button"
                data-ocid="checkpoint.confirm_button"
                onClick={respawnFromCheckpoint}
                className="font-mono font-bold tracking-wider text-sm px-8 py-3 transition-all active:scale-95"
                style={{
                  background: "#44ff88",
                  color: "#001810",
                  border: "2px solid #44ff8844",
                  boxShadow: "0 0 12px #44ff8866",
                }}
              >
                ► RESPAWN
              </button>
              <button
                type="button"
                data-ocid="checkpoint.cancel_button"
                onClick={() => {
                  setShowCheckpointOffer(false);
                  checkpointDataRef.current = null;
                  setScreen("dead");
                  const gs = stateRef.current;
                  if (gs) {
                    setShopCoins(gs.savedCoins);
                    setShopUpgrades({ ...gs.upgrades });
                  }
                  setShopOpen(true);
                  fetchLeaderboard();
                }}
                className="font-mono font-bold tracking-wider text-sm px-6 py-3 transition-all active:scale-95"
                style={{
                  background: "transparent",
                  color: "#e83030",
                  border: "2px solid #e8303066",
                }}
              >
                ✕ GIVE UP
              </button>
            </div>
          </div>
        </div>
      )}

      {(screen === "start" || screen === "vehicle-select") && (
        <div
          className="absolute bottom-3 left-0 right-0 text-center font-mono text-xs pointer-events-none"
          style={{ color: "#334455" }}
        >
          © {new Date().getFullYear()}. Built with ♥ using{" "}
          <a
            href={`https://caffeine.ai?utm_source=caffeine-footer&utm_medium=referral&utm_content=${encodeURIComponent(window.location.hostname)}`}
            className="pointer-events-auto"
            style={{ color: "#445566" }}
            target="_blank"
            rel="noreferrer"
          >
            caffeine.ai
          </a>
        </div>
      )}
    </div>
  );
}
