import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  CAR_INTERACT_DISTANCE,
  CHARACTER_STYLES,
  CURB_HEIGHT,
  DASH_COOLDOWN_MS,
  DEFAULT_MAX_PLAYERS,
  DEFAULT_ROOM_ID,
  GRAVITY,
  MAX_MAX_PLAYERS,
  MAX_STAMINA,
  MIN_MAX_PLAYERS,
  PICKUP_RADII,
  PLAYER_COLORS,
  PLAYER_HEIGHT,
  PLAYER_JUMP_VELOCITY,
  PLAYER_MAX_HP,
  PLAYER_RADIUS,
  ROAD_CENTERS,
  STREETLIGHT_RADIUS,
  VEHICLE_DIMENSIONS,
  VEHICLE_HEIGHT,
  WEAPONS,
  WORLD_HALF_EXTENT,
  distanceToVehicleHull,
  getWorldRamps,
  isOnRoadSurface,
} from './src/shared/gameTypes.ts';
import type {
  CharacterStyle,
  ChatMessage,
  ClientToServerMessage,
  GameEventNotice,
  MapThemeId,
  PickupKind,
  PickupState,
  PlayerState,
  RoomListing,
  RoomSnapshot,
  ServerToClientMessage,
  VehicleModel,
  VehicleState,
  WeaponId,
  WorldDefinition,
  WorldRamp,
} from './src/shared/gameTypes.ts';
import { MAP_PRESETS, sanitizeWorldDefinition } from './src/shared/mapPresets.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const TICK_RATE = 30;
const TICK_MS = 1000 / TICK_RATE;
const MAX_CHAT_HISTORY = 40;

interface StaticAabbBox {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
  maxY: number;
}

interface ServerPlayer extends PlayerState {
  ws: WebSocket;
  inputMoveX: number;
  inputMoveZ: number;
  inputForward: number;
  inputTurn: number;
  inputHandbrake: boolean;
  inputSprint: boolean;
  staminaExhausted: boolean;
  lastSprintAt: number;
  lastGroundedAt: number;
  jumpQueued: boolean;
  dashTimerMs: number;
  dashDirX: number;
  dashDirZ: number;
  lastChatSentAt: number;
  ammoByWeapon: Record<WeaponId, number>;
  fireCooldownMs: number;
  reloadTimerMs: number;
  reloadingWeapon: WeaponId | null;
  lastDamagedAt: number;
}

interface GameRoom {
  roomId: string;
  roomName: string;
  maxPlayers: number;
  world: WorldDefinition;
  ramps: WorldRamp[];
  riverObstacles: StaticAabbBox[];
  players: Map<string, ServerPlayer>;
  vehicles: Map<string, VehicleState>;
  pickups: Map<string, PickupState>;
  chatHistory: ChatMessage[];
  pendingEvents: GameEventNotice[];
  crateTimerMs: number;
  nextSeq: number;
  emptySince: number | null;
}

const rooms = new Map<string, GameRoom>();
const clientToRoom = new Map<WebSocket, { roomId: string; playerId: string }>();

const PERMANENT_MAP_ROOMS: { roomId: string; roomName: string; mapId: MapThemeId }[] = [
  { roomId: 'BUDAPEST', roomName: 'Budapest Belváros', mapId: 'budapest' },
  { roomId: 'BELVAROS', roomName: 'Metropolis Központ', mapId: 'downtown' },
  { roomId: 'RIVIERA', roomName: 'Napfényes Part', mapId: 'coast' },
  { roomId: 'KIKOTO', roomName: 'Ipari Kikötő', mapId: 'harbor' },
];
const PERMANENT_ROOM_IDS = new Set(PERMANENT_MAP_ROOMS.map((r) => r.roomId));

function buildRiverObstacles(world: WorldDefinition): StaticAabbBox[] {
  const boxes: StaticAabbBox[] = [];
  if (!world.river) return boxes;
  const r = world.river;
  const outer = WORLD_HALF_EXTENT + 4;
  const sortedBridges = [...r.bridgeCentersZ].sort((a, b) => a - b);
  const channelCenterX = (r.xMin + r.xMax) / 2;
  const channelHalfW = (r.xMax - r.xMin) / 2 + 0.45;

  let cur = -outer;
  for (const bz of sortedBridges) {
    const gapMin = bz - r.bridgeHalfWidth;
    const gapMax = bz + r.bridgeHalfWidth;
    if (gapMin > cur) {
      boxes.push({
        x: channelCenterX,
        z: (cur + gapMin) / 2,
        halfW: channelHalfW,
        halfD: (gapMin - cur) / 2,
        maxY: 1.05,
      });
    }
    // Bridge side guardrails (climbable/jumpable above 0.7m, zero vertical ceiling)
    boxes.push({
      x: channelCenterX,
      z: bz - r.bridgeHalfWidth + 0.18,
      halfW: channelHalfW,
      halfD: 0.25,
      maxY: 0.72,
    });
    boxes.push({
      x: channelCenterX,
      z: bz + r.bridgeHalfWidth - 0.18,
      halfW: channelHalfW,
      halfD: 0.25,
      maxY: 0.72,
    });
    cur = gapMax;
  }
  if (cur < outer) {
    boxes.push({
      x: channelCenterX,
      z: (cur + outer) / 2,
      halfW: channelHalfW,
      halfD: (outer - cur) / 2,
      maxY: 1.05,
    });
  }
  return boxes;
}

function normalizeRoomCode(raw: string | undefined): string {
  return (raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 12);
}

function sanitizeRoomName(raw: string | undefined, fallback: string): string {
  const cleaned = (raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 24);
  return cleaned.length >= 2 ? cleaned : fallback;
}

function sanitizeMaxPlayers(raw: unknown): number {
  const num = Math.round(Number(raw));
  if (!Number.isFinite(num)) return DEFAULT_MAX_PLAYERS;
  return Math.max(MIN_MAX_PLAYERS, Math.min(MAX_MAX_PLAYERS, num));
}

function sanitizeUsername(raw: string | undefined): string {
  const cleaned = (raw || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 16);
  return cleaned.length >= 2 ? cleaned : 'Játékos';
}

function sanitizeColor(raw: string | undefined): string {
  const found = PLAYER_COLORS.find((c) => c.hex.toLowerCase() === (raw || '').toLowerCase());
  return found ? found.hex : PLAYER_COLORS[0].hex;
}

function sanitizeStyle(raw: string | undefined): CharacterStyle {
  const found = CHARACTER_STYLES.find((s) => s.id === raw);
  return found ? found.id : 'jacket';
}

function sanitizeWeapon(raw: unknown): WeaponId {
  if (typeof raw === 'string' && raw in WEAPONS) {
    return raw as WeaponId;
  }
  return 'pistol';
}

function createInitialAmmoMap(): Record<WeaponId, number> {
  return {
    fists: 0,
    pistol: WEAPONS.pistol.magSize,
    smg: WEAPONS.smg.magSize,
    shotgun: WEAPONS.shotgun.magSize,
    rifle: WEAPONS.rifle.magSize,
    sniper: WEAPONS.sniper.magSize,
  };
}

function rayVsAabb3D(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  maxDist: number
): number | null {
  let tmin = 0;
  let tmax = maxDist;

  const checkAxis = (o: number, d: number, mn: number, mx: number): boolean => {
    if (Math.abs(d) < 1e-7) {
      return o >= mn && o <= mx;
    }
    let t1 = (mn - o) / d;
    let t2 = (mx - o) / d;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    return tmin <= tmax;
  };

  if (!checkAxis(ox, dx, minX, maxX)) return null;
  if (!checkAxis(oy, dy, minY, maxY)) return null;
  if (!checkAxis(oz, dz, minZ, maxZ)) return null;
  return tmin >= 0 && tmin <= maxDist ? tmin : null;
}

function rayVsObb3D(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cz: number,
  yaw: number,
  halfW: number,
  halfL: number,
  minY: number,
  maxY: number,
  maxDist: number
): number | null {
  const { ux, uz, fx, fz } = getObbAxes(yaw);
  const relX = ox - cx;
  const relZ = oz - cz;
  const locOx = relX * ux + relZ * uz;
  const locOz = relX * fx + relZ * fz;
  const locDx = dx * ux + dz * uz;
  const locDz = dx * fx + dz * fz;
  return rayVsAabb3D(
    locOx,
    oy,
    locOz,
    locDx,
    dy,
    locDz,
    -halfW,
    halfW,
    minY,
    maxY,
    -halfL,
    halfL,
    maxDist
  );
}

function rayVsCylinder3D(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cz: number,
  radius: number,
  minY: number,
  maxY: number,
  maxDist: number
): number | null {
  const rx = ox - cx;
  const rz = oz - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-7) return null;
  const b = 2 * (rx * dx + rz * dz);
  const c = rx * rx + rz * rz - radius * radius;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const t1 = (-b - sqrtD) / (2 * a);
  const t2 = (-b + sqrtD) / (2 * a);
  const t = t1 >= 0 ? t1 : t2 >= 0 ? t2 : -1;
  if (t < 0 || t > maxDist) return null;
  const hitY = oy + dy * t;
  if (hitY < minY || hitY > maxY) return null;
  return t;
}

function startReload(player: ServerPlayer) {
  const spec = WEAPONS[player.weapon];
  if (spec.magSize <= 0 || player.reloadTimerMs > 0) return;
  if (player.ammoByWeapon[player.weapon] >= spec.magSize) return;
  player.reloadTimerMs = spec.reloadMs;
  player.reloadingWeapon = player.weapon;
}

function handlePlayerShoot(
  room: GameRoom,
  player: ServerPlayer,
  rawDirX: number,
  rawDirY: number,
  rawDirZ: number
) {
  if (player.vehicleId) return;
  if (player.fireCooldownMs > 0 || player.reloadTimerMs > 0) return;

  const spec = WEAPONS[player.weapon];
  if (spec.magSize > 0) {
    const curAmmo = player.ammoByWeapon[player.weapon] ?? 0;
    if (curAmmo <= 0) {
      startReload(player);
      return;
    }
    player.ammoByWeapon[player.weapon] = curAmmo - 1;
    player.ammo = player.ammoByWeapon[player.weapon];
  }

  player.fireCooldownMs = spec.cooldownMs;

  const len = Math.hypot(rawDirX, rawDirY, rawDirZ);
  let baseDx = len > 1e-4 ? rawDirX / len : Math.sin(player.yaw);
  let baseDy = len > 1e-4 ? rawDirY / len : 0;
  let baseDz = len > 1e-4 ? rawDirZ / len : Math.cos(player.yaw);
  baseDy = Math.max(-0.995, Math.min(0.995, baseDy));
  const normBase = Math.hypot(baseDx, baseDy, baseDz) || 1;
  baseDx /= normBase;
  baseDy /= normBase;
  baseDz /= normBase;

  // Face aim direction on XZ plane
  if (Math.hypot(baseDx, baseDz) > 0.05) {
    player.yaw = Math.atan2(baseDx, baseDz);
  }

  const fromX = player.x + baseDx * 0.55;
  const fromY = player.y + 1.42;
  const fromZ = player.z + baseDz * 0.55;
  const now = Date.now();

  for (let pellet = 0; pellet < spec.pellets; pellet++) {
    let dx = baseDx;
    let dy = baseDy;
    let dz = baseDz;

    if (spec.spread > 0) {
      const yawJitter = (Math.random() - 0.5) * spec.spread * 2;
      const pitchJitter = (Math.random() - 0.5) * spec.spread * 1.35;
      const cosJ = Math.cos(yawJitter);
      const sinJ = Math.sin(yawJitter);
      const rx = dx * cosJ - dz * sinJ;
      const rz = dx * sinJ + dz * cosJ;
      dx = rx;
      dz = rz;
      dy += pitchJitter;
      const plen = Math.hypot(dx, dy, dz) || 1;
      dx /= plen;
      dy /= plen;
      dz /= plen;
    }

    let bestT = spec.range;
    let hitType: 'none' | 'world' | 'player' | 'vehicle' = 'none';
    let hitPlayer: ServerPlayer | null = null;
    let hitVehicle: VehicleState | null = null;

    // Ground plane intersection
    if (dy < -0.005) {
      const tGround = (0.05 - fromY) / dy;
      if (tGround > 0 && tGround < bestT) {
        bestT = tGround;
        hitType = 'world';
      }
    }

    // Buildings
    for (const b of room.world.buildings) {
      const t = rayVsAabb3D(
        fromX,
        fromY,
        fromZ,
        dx,
        dy,
        dz,
        b.x - b.width / 2,
        b.x + b.width / 2,
        0,
        b.height + 0.72,
        b.z - b.depth / 2,
        b.z + b.depth / 2,
        bestT
      );
      if (t !== null && t < bestT) {
        bestT = t;
        hitType = 'world';
      }
    }

    // Containers & props
    for (const prop of room.world.props) {
      if (prop.kind === 'container') {
        const cBaseY = isOnRoadSurface(prop.x, prop.z) ? 0 : CURB_HEIGHT;
        const t = rayVsObb3D(
          fromX,
          fromY,
          fromZ,
          dx,
          dy,
          dz,
          prop.x,
          prop.z,
          prop.rotation || 0,
          2.6,
          1.2,
          cBaseY,
          cBaseY + 2.65,
          bestT
        );
        if (t !== null && t < bestT) {
          bestT = t;
          hitType = 'world';
        }
      } else {
        const t = rayVsCylinder3D(
          fromX,
          fromY,
          fromZ,
          dx,
          dy,
          dz,
          prop.x,
          prop.z,
          prop.radius,
          0,
          4.5,
          bestT
        );
        if (t !== null && t < bestT) {
          bestT = t;
          hitType = 'world';
        }
      }
    }

    // Vehicles
    for (const car of room.vehicles.values()) {
      const dim = VEHICLE_DIMENSIONS[car.model];
      const t = rayVsObb3D(
        fromX,
        fromY,
        fromZ,
        dx,
        dy,
        dz,
        car.x,
        car.z,
        car.yaw,
        dim.halfW,
        dim.halfL,
        car.y + 0.1,
        car.y + 1.75,
        bestT
      );
      if (t !== null && t < bestT) {
        bestT = t;
        hitType = 'vehicle';
        hitVehicle = car;
        hitPlayer = null;
      }
    }

    // Other players
    for (const other of room.players.values()) {
      if (other.id === player.id) continue;
      if (other.vehicleId) continue;
      const t = rayVsCylinder3D(
        fromX,
        fromY,
        fromZ,
        dx,
        dy,
        dz,
        other.x,
        other.z,
        PLAYER_RADIUS + 0.14,
        other.y,
        other.y + 2.05,
        bestT
      );
      if (t !== null && t < bestT) {
        bestT = t;
        hitType = 'player';
        hitPlayer = other;
        hitVehicle = null;
      }
    }

    const toX = Math.round((fromX + dx * bestT) * 100) / 100;
    const toY = Math.round((fromY + dy * bestT) * 100) / 100;
    const toZ = Math.round((fromZ + dz * bestT) * 100) / 100;

    room.pendingEvents.push({
      kind: 'shot',
      shooterId: player.id,
      weapon: player.weapon,
      fromX: Math.round(fromX * 100) / 100,
      fromY: Math.round(fromY * 100) / 100,
      fromZ: Math.round(fromZ * 100) / 100,
      toX,
      toY,
      toZ,
      hitType,
      targetId: hitPlayer?.id || hitVehicle?.id,
    });

    if (hitPlayer && hitPlayer.shieldRemainingMs <= 0) {
      hitPlayer.hp = Math.max(0, hitPlayer.hp - spec.damage);
      hitPlayer.lastDamagedAt = now;
      hitPlayer.vx += dx * (player.weapon === 'shotgun' ? 6.5 : 4.2);
      hitPlayer.vz += dz * (player.weapon === 'shotgun' ? 6.5 : 4.2);
      player.hitsLanded += 1;

      if (hitPlayer.hp <= 0) {
        const bounty = 250;
        player.score += bounty;
        const spawn = findSafePlayerSpawn(room);
        const elimX = hitPlayer.x;
        const elimZ = hitPlayer.z;
        hitPlayer.hp = PLAYER_MAX_HP;
        hitPlayer.x = spawn.x;
        hitPlayer.y = getBaseTerrainY(room, spawn.x, spawn.z);
        hitPlayer.z = spawn.z;
        hitPlayer.vx = 0;
        hitPlayer.vy = 0;
        hitPlayer.vz = 0;
        hitPlayer.grounded = true;
        hitPlayer.stamina = MAX_STAMINA;
        hitPlayer.staminaExhausted = false;
        hitPlayer.shieldRemainingMs = 2400;
        hitPlayer.ammoByWeapon[hitPlayer.weapon] = WEAPONS[hitPlayer.weapon].magSize;
        hitPlayer.ammo = hitPlayer.ammoByWeapon[hitPlayer.weapon];
        hitPlayer.reloadTimerMs = 0;
        hitPlayer.reloadingWeapon = null;

        room.pendingEvents.push({
          kind: 'elim',
          killerId: player.id,
          killerName: player.username,
          victimId: hitPlayer.id,
          victimName: hitPlayer.username,
          weapon: player.weapon,
          x: Math.round(elimX * 100) / 100,
          z: Math.round(elimZ * 100) / 100,
          bounty,
        });
        addSystemChat(
          room,
          `${player.username} kiiktatta: ${hitPlayer.username} (${spec.shortLabel}) +$${bounty}`
        );
      }
    } else if (hitVehicle && hitVehicle.driverId) {
      // Slightly jolt occupied vehicle on impact
      hitVehicle.speed *= 0.96;
    }
  }

  // Auto-reload if magazine just ran dry
  if (spec.magSize > 0 && player.ammoByWeapon[player.weapon] <= 0) {
    startReload(player);
  }
}

function makeUniqueUsername(room: GameRoom, desired: string, excludePlayerId?: string): string {
  const existing = new Set<string>();
  for (const p of room.players.values()) {
    if (p.id !== excludePlayerId) {
      existing.add(p.username.toLowerCase());
    }
  }
  if (!existing.has(desired.toLowerCase())) {
    return desired;
  }
  let suffix = 2;
  while (existing.has(`${desired}#${suffix}`.toLowerCase())) {
    suffix += 1;
  }
  return `${desired.slice(0, 13)}#${suffix}`;
}

function pushCircleOutOfPoint(
  cx: number,
  cz: number,
  radius: number,
  ox: number,
  oz: number,
  obsRadius: number
): { x: number; z: number; hit: boolean } {
  const minDist = radius + obsRadius;
  const dx = cx - ox;
  const dz = cz - oz;
  const distSq = dx * dx + dz * dz;
  if (distSq >= minDist * minDist) {
    return { x: cx, z: cz, hit: false };
  }
  const dist = Math.sqrt(distSq);
  const nx = dist > 0.0001 ? dx / dist : 1;
  const nz = dist > 0.0001 ? dz / dist : 0;
  return {
    x: ox + nx * minDist,
    z: oz + nz * minDist,
    hit: true,
  };
}

function getBaseTerrainY(room: GameRoom, x: number, z: number): number {
  if (room.world.river && x >= room.world.river.xMin && x <= room.world.river.xMax) {
    return 0;
  }
  return isOnRoadSurface(x, z) ? 0 : CURB_HEIGHT;
}

function getRampSurfaceY(ramp: WorldRamp, x: number, z: number, pad = 0.25): number | null {
  const { ux, uz, fx, fz } = getObbAxes(ramp.yaw);
  const dx = x - ramp.x;
  const dz = z - ramp.z;
  const localR = dx * ux + dz * uz;
  const localF = dx * fx + dz * fz;
  if (Math.abs(localR) > ramp.width / 2 + pad) return null;
  const halfL = ramp.length / 2;
  if (localF < -halfL - pad || localF > halfL + pad) return null;
  const t = Math.max(0, Math.min(1, (localF + halfL) / ramp.length));
  return t * ramp.height;
}

function getSupportSurfaceY(
  room: GameRoom,
  x: number,
  z: number,
  radius: number,
  currentY: number,
  maxStepUp: number,
  ignoreVehicleId?: string
): { y: number; carryingCar?: VehicleState } {
  let bestY = getBaseTerrainY(room, x, z);
  let carryingCar: VehicleState | undefined;

  // 1. Stunt Ramps
  for (const ramp of room.ramps) {
    const ry = getRampSurfaceY(ramp, x, z, radius * 0.55);
    if (ry !== null && ry <= currentY + maxStepUp && ry > bestY) {
      bestY = ry;
    }
  }

  // 2. Central Plaza tiered steps
  if (room.world.plaza) {
    const pl = room.world.plaza;
    const dist = Math.hypot(x - pl.x, z - pl.z);
    if (dist <= pl.radius + radius * 0.35 && 0.45 <= currentY + maxStepUp && 0.45 > bestY) {
      bestY = 0.45;
    }
    if (
      room.world.theme === 'budapest' &&
      dist <= pl.radius * 0.56 + radius * 0.25 &&
      1.07 <= currentY + maxStepUp &&
      1.07 > bestY
    ) {
      bestY = 1.07;
    }
  }

  // 3. Building rooftops (no vertical lock!)
  for (const b of room.world.buildings) {
    if (
      Math.abs(x - b.x) <= b.width / 2 + radius * 0.3 &&
      Math.abs(z - b.z) <= b.depth / 2 + radius * 0.3
    ) {
      const roofY = b.height + 0.72;
      if (roofY <= currentY + maxStepUp && roofY > bestY) {
        bestY = roofY;
      }
    }
  }

  // 4. Shipping containers
  for (const prop of room.world.props) {
    if (prop.kind !== 'container') continue;
    const ax = getObbAxes(prop.rotation || 0);
    const dx = x - prop.x;
    const dz = z - prop.z;
    const localR = dx * ax.ux + dz * ax.uz;
    const localF = dx * ax.fx + dz * ax.fz;
    if (Math.abs(localR) <= 2.6 + radius * 0.4 && Math.abs(localF) <= 1.2 + radius * 0.4) {
      const topY = (isOnRoadSurface(prop.x, prop.z) ? 0 : CURB_HEIGHT) + 2.6;
      if (topY <= currentY + maxStepUp && topY > bestY) {
        bestY = topY;
      }
    }
  }

  // 5. Vehicles (players and other cars can stand/drive on top of cars!)
  for (const car of room.vehicles.values()) {
    if (car.id === ignoreVehicleId) continue;
    if (distanceToVehicleHull(x, z, car.x, car.z, car.yaw, car.model) <= radius * 0.4) {
      const vTopY = car.y + VEHICLE_HEIGHT;
      if (vTopY <= currentY + maxStepUp && vTopY > bestY) {
        bestY = vTopY;
        carryingCar = car;
      }
    }
  }

  return { y: bestY, carryingCar };
}

function resolveCircleStaticObstacles(
  room: GameRoom,
  x: number,
  y: number,
  z: number,
  radius: number,
  stepUp = 0.52
): { x: number; z: number; hit: boolean } {
  let outX = x;
  let outZ = z;
  let hit = false;
  const { world, riverObstacles } = room;

  for (let pass = 0; pass < 2; pass++) {
    // 1. Buildings (AABB) — 3D elevation aware
    for (const b of world.buildings) {
      if (y + stepUp >= b.height + 0.72) continue;
      const halfW = b.width / 2;
      const halfD = b.depth / 2;
      const closestX = Math.max(b.x - halfW, Math.min(outX, b.x + halfW));
      const closestZ = Math.max(b.z - halfD, Math.min(outZ, b.z + halfD));
      const dx = outX - closestX;
      const dz = outZ - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        hit = true;
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          outX += (dx / dist) * push;
          outZ += (dz / dist) * push;
        } else {
          const penLeft = Math.abs(outX - (b.x - halfW));
          const penRight = Math.abs(b.x + halfW - outX);
          const penTop = Math.abs(outZ - (b.z - halfD));
          const penBottom = Math.abs(b.z + halfD - outZ);
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) outX = b.x - halfW - radius;
          else if (minPen === penRight) outX = b.x + halfW + radius;
          else if (minPen === penTop) outZ = b.z - halfD - radius;
          else outZ = b.z + halfD + radius;
        }
      }
    }

    // 2. River Embankments & Bridge Guardrails (3D elevation aware)
    for (const box of riverObstacles) {
      if (y + stepUp >= box.maxY) continue;
      const closestX = Math.max(box.x - box.halfW, Math.min(outX, box.x + box.halfW));
      const closestZ = Math.max(box.z - box.halfD, Math.min(outZ, box.z + box.halfD));
      const dx = outX - closestX;
      const dz = outZ - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        hit = true;
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = radius - dist;
          outX += (dx / dist) * push;
          outZ += (dz / dist) * push;
        } else {
          const penLeft = Math.abs(outX - (box.x - box.halfW));
          const penRight = Math.abs(box.x + box.halfW - outX);
          const penTop = Math.abs(outZ - (box.z - box.halfD));
          const penBottom = Math.abs(box.z + box.halfD - outZ);
          const minPen = Math.min(penLeft, penRight, penTop, penBottom);
          if (minPen === penLeft) outX = box.x - box.halfW - radius;
          else if (minPen === penRight) outX = box.x + box.halfW + radius;
          else if (minPen === penTop) outZ = box.z - box.halfD - radius;
          else outZ = box.z + box.halfD + radius;
        }
      }
    }

    // 3. Central Plaza Monument (walkable outer dais; narrow central column)
    if (world.plaza) {
      if (y + stepUp < 0.45) {
        const plazaRes = pushCircleOutOfPoint(
          outX,
          outZ,
          radius,
          world.plaza.x,
          world.plaza.z,
          world.plaza.radius
        );
        if (plazaRes.hit) {
          outX = plazaRes.x;
          outZ = plazaRes.z;
          hit = true;
        }
      } else if (y + stepUp < 6.4) {
        const colRes = pushCircleOutOfPoint(
          outX,
          outZ,
          radius,
          world.plaza.x,
          world.plaza.z,
          1.05
        );
        if (colRes.hit) {
          outX = colRes.x;
          outZ = colRes.z;
          hit = true;
        }
      }
    }

    // 4. World Props (trees, palms, containers) — 3D elevation aware
    for (const prop of world.props) {
      if (prop.kind === 'container') {
        const topY = (isOnRoadSurface(prop.x, prop.z) ? 0 : CURB_HEIGHT) + 2.6;
        if (y + stepUp >= topY) continue;
        const ax = getObbAxes(prop.rotation || 0);
        const cRes = resolveObbVsCircle(
          prop.x,
          prop.z,
          ax.ux,
          ax.uz,
          ax.fx,
          ax.fz,
          2.6,
          1.2,
          outX,
          outZ,
          radius
        );
        if (cRes.hit) {
          outX -= cRes.x - prop.x;
          outZ -= cRes.z - prop.z;
          hit = true;
        }
      } else {
        if (y + stepUp >= 4.2) continue;
        const propRes = pushCircleOutOfPoint(outX, outZ, radius, prop.x, prop.z, prop.radius);
        if (propRes.hit) {
          outX = propRes.x;
          outZ = propRes.z;
          hit = true;
        }
      }
    }

    // 5. Streetlight Poles (jumpable above 5.4m)
    for (const pole of world.streetlights) {
      if (y + stepUp >= 5.4) continue;
      const poleRes = pushCircleOutOfPoint(outX, outZ, radius, pole.x, pole.z, STREETLIGHT_RADIUS);
      if (poleRes.hit) {
        outX = poleRes.x;
        outZ = poleRes.z;
        hit = true;
      }
    }

    // 6. Island Boundaries
    const limit = WORLD_HALF_EXTENT - radius;
    if (outX < -limit) {
      outX = -limit;
      hit = true;
    } else if (outX > limit) {
      outX = limit;
      hit = true;
    }
    if (outZ < -limit) {
      outZ = -limit;
      hit = true;
    } else if (outZ > limit) {
      outZ = limit;
      hit = true;
    }
  }

  return { x: outX, z: outZ, hit };
}

function getObbAxes(yaw: number): { ux: number; uz: number; fx: number; fz: number } {
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);
  return {
    ux: cosY,
    uz: -sinY,
    fx: sinY,
    fz: cosY,
  };
}

function resolveObbVsAabb(
  cx: number,
  cz: number,
  ux: number,
  uz: number,
  fx: number,
  fz: number,
  halfW: number,
  halfL: number,
  bx: number,
  bz: number,
  bHalfW: number,
  bHalfD: number
): { x: number; z: number; nx: number; nz: number; hit: boolean } {
  const dx = cx - bx;
  const dz = cz - bz;

  // 4 SAT axes: X, Z, OBB-right (u), OBB-forward (f)
  let minOverlap = Infinity;
  let bestNx = 0;
  let bestNz = 0;

  // Axis (1, 0)
  {
    const rObb = Math.abs(ux) * halfW + Math.abs(fx) * halfL;
    const overlap = rObb + bHalfW - Math.abs(dx);
    if (overlap <= 0) return { x: cx, z: cz, nx: 0, nz: 0, hit: false };
    minOverlap = overlap;
    bestNx = dx >= 0 ? 1 : -1;
    bestNz = 0;
  }

  // Axis (0, 1)
  {
    const rObb = Math.abs(uz) * halfW + Math.abs(fz) * halfL;
    const overlap = rObb + bHalfD - Math.abs(dz);
    if (overlap <= 0) return { x: cx, z: cz, nx: 0, nz: 0, hit: false };
    if (overlap < minOverlap) {
      minOverlap = overlap;
      bestNx = 0;
      bestNz = dz >= 0 ? 1 : -1;
    }
  }

  // Axis u = (ux, uz)
  {
    const proj = dx * ux + dz * uz;
    const rAabb = Math.abs(ux) * bHalfW + Math.abs(uz) * bHalfD;
    const overlap = halfW + rAabb - Math.abs(proj);
    if (overlap <= 0) return { x: cx, z: cz, nx: 0, nz: 0, hit: false };
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const sign = proj >= 0 ? 1 : -1;
      bestNx = ux * sign;
      bestNz = uz * sign;
    }
  }

  // Axis f = (fx, fz)
  {
    const proj = dx * fx + dz * fz;
    const rAabb = Math.abs(fx) * bHalfW + Math.abs(fz) * bHalfD;
    const overlap = halfL + rAabb - Math.abs(proj);
    if (overlap <= 0) return { x: cx, z: cz, nx: 0, nz: 0, hit: false };
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const sign = proj >= 0 ? 1 : -1;
      bestNx = fx * sign;
      bestNz = fz * sign;
    }
  }

  return {
    x: cx + bestNx * minOverlap,
    z: cz + bestNz * minOverlap,
    nx: bestNx,
    nz: bestNz,
    hit: true,
  };
}

function resolveObbVsCircle(
  cx: number,
  cz: number,
  ux: number,
  uz: number,
  fx: number,
  fz: number,
  halfW: number,
  halfL: number,
  ox: number,
  oz: number,
  radius: number
): { x: number; z: number; nx: number; nz: number; hit: boolean } {
  const dx = ox - cx;
  const dz = oz - cz;
  const localR = dx * ux + dz * uz;
  const localF = dx * fx + dz * fz;

  const clampedR = Math.max(-halfW, Math.min(halfW, localR));
  const clampedF = Math.max(-halfL, Math.min(halfL, localF));

  const diffR = localR - clampedR;
  const diffF = localF - clampedF;
  const distSq = diffR * diffR + diffF * diffF;

  if (distSq >= radius * radius) {
    return { x: cx, z: cz, nx: 0, nz: 0, hit: false };
  }

  if (distSq > 1e-8) {
    const dist = Math.sqrt(distSq);
    const push = radius - dist;
    const nR = -diffR / dist;
    const nF = -diffF / dist;
    const nx = nR * ux + nF * fx;
    const nz = nR * uz + nF * fz;
    return {
      x: cx + nx * push,
      z: cz + nz * push,
      nx,
      nz,
      hit: true,
    };
  }

  // Circle center is inside the OBB
  const penR = halfW - Math.abs(localR);
  const penF = halfL - Math.abs(localF);
  if (penR < penF) {
    const sign = localR >= 0 ? -1 : 1;
    const push = penR + radius;
    const nx = ux * sign;
    const nz = uz * sign;
    return { x: cx + nx * push, z: cz + nz * push, nx, nz, hit: true };
  }
  const sign = localF >= 0 ? -1 : 1;
  const push = penF + radius;
  const nx = fx * sign;
  const nz = fz * sign;
  return { x: cx + nx * push, z: cz + nz * push, nx, nz, hit: true };
}

function resolveGenericObbVsObb(
  ax: number,
  az: number,
  aYaw: number,
  aHalfW: number,
  aHalfL: number,
  bx: number,
  bz: number,
  bYaw: number,
  bHalfW: number,
  bHalfL: number
): { nx: number; nz: number; overlap: number } | null {
  const aAx = getObbAxes(aYaw);
  const bAx = getObbAxes(bYaw);

  const dx = bx - ax;
  const dz = bz - az;

  const axes = [
    { x: aAx.ux, z: aAx.uz },
    { x: aAx.fx, z: aAx.fz },
    { x: bAx.ux, z: bAx.uz },
    { x: bAx.fx, z: bAx.fz },
  ];

  let minOverlap = Infinity;
  let bestNx = 1;
  let bestNz = 0;

  for (const axis of axes) {
    const proj = dx * axis.x + dz * axis.z;
    const rA =
      Math.abs(aAx.ux * axis.x + aAx.uz * axis.z) * aHalfW +
      Math.abs(aAx.fx * axis.x + aAx.fz * axis.z) * aHalfL;
    const rB =
      Math.abs(bAx.ux * axis.x + bAx.uz * axis.z) * bHalfW +
      Math.abs(bAx.fx * axis.x + bAx.fz * axis.z) * bHalfL;
    const overlap = rA + rB - Math.abs(proj);
    if (overlap <= 0) return null;
    if (overlap < minOverlap) {
      minOverlap = overlap;
      const sign = proj >= 0 ? 1 : -1;
      bestNx = axis.x * sign;
      bestNz = axis.z * sign;
    }
  }

  return { nx: bestNx, nz: bestNz, overlap: minOverlap };
}

function resolveObbVsObb(
  ax: number,
  az: number,
  aYaw: number,
  aModel: VehicleModel,
  bx: number,
  bz: number,
  bYaw: number,
  bModel: VehicleModel
): { nx: number; nz: number; overlap: number } | null {
  const aDim = VEHICLE_DIMENSIONS[aModel];
  const bDim = VEHICLE_DIMENSIONS[bModel];
  return resolveGenericObbVsObb(
    ax,
    az,
    aYaw,
    aDim.halfW,
    aDim.halfL,
    bx,
    bz,
    bYaw,
    bDim.halfW,
    bDim.halfL
  );
}

function resolveVehicleStaticObstacles(
  room: GameRoom,
  car: VehicleState,
  dt = 1 / 30,
  isAccelerating = false
): { hit: boolean; nx: number; nz: number; climbed: boolean } {
  const { halfW, halfL } = VEHICLE_DIMENSIONS[car.model];
  const { ux, uz, fx, fz } = getObbAxes(car.yaw);
  const { world, riverObstacles } = room;
  const stepUp = 0.88;
  let hit = false;
  let hitNx = 0;
  let hitNz = 0;
  let climbed = false;

  for (let pass = 0; pass < 2; pass++) {
    for (const b of world.buildings) {
      if (car.y + stepUp >= b.height + 0.72) continue;
      const res = resolveObbVsAabb(
        car.x,
        car.z,
        ux,
        uz,
        fx,
        fz,
        halfW,
        halfL,
        b.x,
        b.z,
        b.width / 2,
        b.depth / 2
      );
      if (res.hit) {
        car.x = res.x;
        car.z = res.z;
        hit = true;
        hitNx = res.nx;
        hitNz = res.nz;
      }
    }

    for (const box of riverObstacles) {
      if (car.y + stepUp >= box.maxY) continue;
      const res = resolveObbVsAabb(
        car.x,
        car.z,
        ux,
        uz,
        fx,
        fz,
        halfW,
        halfL,
        box.x,
        box.z,
        box.halfW,
        box.halfD
      );
      if (res.hit) {
        car.x = res.x;
        car.z = res.z;
        hit = true;
        hitNx = res.nx;
        hitNz = res.nz;
      }
    }

    // Central Plaza: cars smoothly roll right onto the outer dais (0.45m) and can climb inner dais (1.07m), only colliding with narrow center column
    if (world.plaza) {
      if (world.theme === 'budapest' && car.y + stepUp < 1.07) {
        const innerRes = resolveObbVsCircle(
          car.x,
          car.z,
          ux,
          uz,
          fx,
          fz,
          halfW,
          halfL,
          world.plaza.x,
          world.plaza.z,
          world.plaza.radius * 0.54
        );
        if (innerRes.hit && (isAccelerating || Math.abs(car.speed) > 2.5)) {
          car.y = Math.min(1.1, car.y + 6.5 * dt);
          car.vy = Math.max(car.vy, 2.2);
          climbed = true;
        }
      }
      if (car.y + stepUp < 6.4) {
        const colRes = resolveObbVsCircle(
          car.x,
          car.z,
          ux,
          uz,
          fx,
          fz,
          halfW,
          halfL,
          world.plaza.x,
          world.plaza.z,
          1.1
        );
        if (colRes.hit) {
          car.x = colRes.x;
          car.z = colRes.z;
          hit = true;
          hitNx = colRes.nx;
          hitNz = colRes.nz;
        }
      }
    }

    for (const prop of world.props) {
      if (prop.kind === 'container') {
        const topY = (isOnRoadSurface(prop.x, prop.z) ? 0 : CURB_HEIGHT) + 2.6;
        if (car.y + stepUp >= topY) continue;
        const mtv = resolveGenericObbVsObb(
          car.x,
          car.z,
          car.yaw,
          halfW,
          halfL,
          prop.x,
          prop.z,
          prop.rotation || 0,
          2.6,
          1.2
        );
        if (mtv) {
          // Cars can actively wheel-climb up onto containers when accelerating or carrying momentum
          if (car.y + 3.05 >= topY && (isAccelerating || Math.abs(car.speed) > 3.5)) {
            const climbSpeed = 7.2 + Math.min(4.8, Math.abs(car.speed) * 0.22);
            car.y = Math.min(topY + 0.04, car.y + climbSpeed * dt);
            car.vy = Math.max(car.vy, 3.0);
            car.x -= mtv.nx * mtv.overlap * 0.35;
            car.z -= mtv.nz * mtv.overlap * 0.35;
            car.speed *= Math.pow(0.68, dt);
            climbed = true;
          } else {
            car.x -= mtv.nx * mtv.overlap;
            car.z -= mtv.nz * mtv.overlap;
            hit = true;
            hitNx = -mtv.nx;
            hitNz = -mtv.nz;
          }
        }
      } else {
        if (car.y + stepUp >= 4.2) continue;
        const propRes = resolveObbVsCircle(
          car.x,
          car.z,
          ux,
          uz,
          fx,
          fz,
          halfW,
          halfL,
          prop.x,
          prop.z,
          prop.radius
        );
        if (propRes.hit) {
          car.x = propRes.x;
          car.z = propRes.z;
          hit = true;
          hitNx = propRes.nx;
          hitNz = propRes.nz;
        }
      }
    }

    for (const pole of world.streetlights) {
      if (car.y + stepUp >= 5.4) continue;
      const poleRes = resolveObbVsCircle(
        car.x,
        car.z,
        ux,
        uz,
        fx,
        fz,
        halfW,
        halfL,
        pole.x,
        pole.z,
        STREETLIGHT_RADIUS
      );
      if (poleRes.hit) {
        car.x = poleRes.x;
        car.z = poleRes.z;
        hit = true;
        hitNx = poleRes.nx;
        hitNz = poleRes.nz;
      }
    }

    const extentX = Math.abs(ux) * halfW + Math.abs(fx) * halfL;
    const extentZ = Math.abs(uz) * halfW + Math.abs(fz) * halfL;
    const limitX = WORLD_HALF_EXTENT - extentX;
    const limitZ = WORLD_HALF_EXTENT - extentZ;

    if (car.x < -limitX) {
      car.x = -limitX;
      hit = true;
      hitNx = 1;
      hitNz = 0;
    } else if (car.x > limitX) {
      car.x = limitX;
      hit = true;
      hitNx = -1;
      hitNz = 0;
    }

    if (car.z < -limitZ) {
      car.z = -limitZ;
      hit = true;
      hitNx = 0;
      hitNz = 1;
    } else if (car.z > limitZ) {
      car.z = limitZ;
      hit = true;
      hitNx = 0;
      hitNz = -1;
    }
  }

  return { hit, nx: hitNx, nz: hitNz, climbed };
}

function isObstacleAtPoint(room: GameRoom, x: number, z: number, pad = 2.0): boolean {
  const { world, riverObstacles } = room;
  for (const b of world.buildings) {
    if (
      Math.abs(x - b.x) < b.width / 2 + pad &&
      Math.abs(z - b.z) < b.depth / 2 + pad
    ) {
      return true;
    }
  }
  for (const box of riverObstacles) {
    if (
      Math.abs(x - box.x) < box.halfW + pad &&
      Math.abs(z - box.z) < box.halfD + pad
    ) {
      return true;
    }
  }
  if (world.plaza && Math.hypot(x - world.plaza.x, z - world.plaza.z) < world.plaza.radius + pad) {
    return true;
  }
  for (const prop of world.props) {
    const r = prop.kind === 'container' ? 2.8 : prop.radius;
    if (Math.hypot(x - prop.x, z - prop.z) < r + pad) {
      return true;
    }
  }
  for (const pole of world.streetlights) {
    if (Math.hypot(x - pole.x, z - pole.z) < STREETLIGHT_RADIUS + pad) {
      return true;
    }
  }
  return false;
}

function findSafeRoadPoint(
  room: GameRoom,
  nearX?: number,
  nearZ?: number,
  spread = 0
): { x: number; z: number } {
  for (let i = 0; i < 45; i++) {
    let x: number;
    let z: number;
    if (nearX !== undefined && nearZ !== undefined) {
      x = nearX + (Math.random() - 0.5) * spread;
      z = nearZ + (Math.random() - 0.5) * spread;
    } else if (Math.random() < 0.5) {
      const roadX = ROAD_CENTERS[Math.floor(Math.random() * ROAD_CENTERS.length)];
      x = roadX + (Math.random() - 0.5) * 11;
      z = (Math.random() - 0.5) * 185;
    } else {
      const roadZ = ROAD_CENTERS[Math.floor(Math.random() * ROAD_CENTERS.length)];
      x = (Math.random() - 0.5) * 185;
      z = roadZ + (Math.random() - 0.5) * 11;
    }
    x = Math.max(-WORLD_HALF_EXTENT + 6, Math.min(WORLD_HALF_EXTENT - 6, x));
    z = Math.max(-WORLD_HALF_EXTENT + 6, Math.min(WORLD_HALF_EXTENT - 6, z));
    if (!isObstacleAtPoint(room, x, z, 2.2)) {
      return { x, z };
    }
  }
  return { x: 0, z: 10 };
}

function findSafePlayerSpawn(room: GameRoom): { x: number; z: number } {
  for (let i = 0; i < 25; i++) {
    const pt = findSafeRoadPoint(room, 0, 0, 34);
    let tooClose = false;
    for (const p of room.players.values()) {
      if (Math.hypot(p.x - pt.x, p.z - pt.z) < 5.5) {
        tooClose = true;
        break;
      }
    }
    for (const car of room.vehicles.values()) {
      if (distanceToVehicleHull(pt.x, pt.z, car.x, car.z, car.yaw, car.model) < 1.5) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) return pt;
  }
  return { x: 0, z: 10 };
}

function resetVehicles(room: GameRoom) {
  room.vehicles.clear();
  room.world.vehicleSpawns.forEach((v, idx) => {
    const id = `car_${idx + 1}`;
    room.vehicles.set(id, {
      id,
      model: v.model,
      color: v.color,
      x: v.x,
      y: getBaseTerrainY(room, v.x, v.z),
      z: v.z,
      vy: 0,
      yaw: v.yaw,
      pitch: 0,
      roll: 0,
      speed: 0,
      steerAngle: 0,
      driverId: null,
    });
  });
}

function createRoom(
  roomId: string,
  roomName: string,
  maxPlayers: number,
  world: WorldDefinition
): GameRoom {
  const normalized = normalizeRoomCode(roomId) || DEFAULT_ROOM_ID;
  const room: GameRoom = {
    roomId: normalized,
    roomName: sanitizeRoomName(roomName, normalized),
    maxPlayers: sanitizeMaxPlayers(maxPlayers),
    world,
    ramps: getWorldRamps(world),
    riverObstacles: buildRiverObstacles(world),
    players: new Map(),
    vehicles: new Map(),
    pickups: new Map(),
    chatHistory: [],
    pendingEvents: [],
    crateTimerMs: 12_000,
    nextSeq: 1,
    emptySince: null,
  };
  resetVehicles(room);
  rooms.set(normalized, room);
  return room;
}

function sendToClient(ws: WebSocket, msg: ServerToClientMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(room: GameRoom, msg: ServerToClientMessage) {
  const encoded = JSON.stringify(msg);
  for (const player of room.players.values()) {
    if (player.ws.readyState === WebSocket.OPEN) {
      player.ws.send(encoded);
    }
  }
}

function addSystemChat(room: GameRoom, text: string) {
  const msg: ChatMessage = {
    id: `sys_${room.nextSeq++}`,
    playerId: 'system',
    username: 'Város',
    color: '#94A3B8',
    text,
    timestamp: Date.now(),
    isSystem: true,
  };
  room.chatHistory.push(msg);
  if (room.chatHistory.length > MAX_CHAT_HISTORY) {
    room.chatHistory.shift();
  }
  broadcast(room, { type: 'chat:message', payload: msg });
}

function buildSnapshot(room: GameRoom): RoomSnapshot {
  const now = Date.now();
  const players: PlayerState[] = Array.from(room.players.values())
    .map((p) => ({
      id: p.id,
      username: p.username,
      color: p.color,
      style: p.style,
      x: Math.round(p.x * 100) / 100,
      y: Math.round(p.y * 100) / 100,
      z: Math.round(p.z * 100) / 100,
      vx: Math.round(p.vx * 100) / 100,
      vy: Math.round(p.vy * 100) / 100,
      vz: Math.round(p.vz * 100) / 100,
      yaw: Math.round(p.yaw * 1000) / 1000,
      hp: Math.max(0, Math.round(p.hp)),
      maxHp: PLAYER_MAX_HP,
      stamina: Math.max(0, Math.min(MAX_STAMINA, Math.round(p.stamina * 10) / 10)),
      maxStamina: MAX_STAMINA,
      isSprinting: p.isSprinting,
      grounded: p.grounded,
      weapon: p.weapon,
      ammo: p.ammoByWeapon[p.weapon] ?? 0,
      maxAmmo: WEAPONS[p.weapon].magSize,
      reloadingRemainingMs: Math.max(0, Math.round(p.reloadTimerMs)),
      score: p.score,
      pickupsCollected: p.pickupsCollected,
      hitsLanded: p.hitsLanded,
      vehicleId: p.vehicleId,
      dashCooldownRemainingMs: Math.max(0, Math.round(p.dashCooldownRemainingMs)),
      isDashing: p.dashTimerMs > 0,
      shieldRemainingMs: Math.max(0, Math.round(p.shieldRemainingMs)),
      lastChatText: p.lastChatAt && now - p.lastChatAt < 3500 ? p.lastChatText : undefined,
      lastChatAt: p.lastChatAt,
    }))
    .sort((a, b) => b.score - a.score || a.username.localeCompare(b.username));

  const vehicles: VehicleState[] = Array.from(room.vehicles.values()).map((v) => ({
    ...v,
    x: Math.round(v.x * 100) / 100,
    y: Math.round(v.y * 100) / 100,
    z: Math.round(v.z * 100) / 100,
    vy: Math.round(v.vy * 100) / 100,
    yaw: Math.round(v.yaw * 1000) / 1000,
    pitch: Math.round(v.pitch * 1000) / 1000,
    roll: Math.round(v.roll * 1000) / 1000,
    speed: Math.round(v.speed * 10) / 10,
    steerAngle: Math.round(v.steerAngle * 1000) / 1000,
  }));

  return {
    roomId: room.roomId,
    roomName: room.roomName,
    maxPlayers: room.maxPlayers,
    mapId: room.world.id,
    mapName: room.world.name,
    mapTheme: room.world.theme,
    players,
    vehicles,
    pickups: Array.from(room.pickups.values()),
  };
}

function stepRoomPhysics(room: GameRoom, dtMs: number) {
  const now = Date.now();
  const dt = dtMs / 1000;

  if (room.players.size === 0) {
    if (room.emptySince === null) {
      room.emptySince = now;
    } else if (!PERMANENT_ROOM_IDS.has(room.roomId) && now - room.emptySince > 60_000) {
      rooms.delete(room.roomId);
    }
    return;
  }

  const playerList = Array.from(room.players.values());

  // 1. Update On-Foot Players (3D Jump + Shift Stamina Sprint + No Vertical Lock)
  for (const p of playerList) {
    if (p.dashCooldownRemainingMs > 0) {
      p.dashCooldownRemainingMs = Math.max(0, p.dashCooldownRemainingMs - dtMs);
    }
    if (p.shieldRemainingMs > 0) {
      p.shieldRemainingMs = Math.max(0, p.shieldRemainingMs - dtMs);
    }
    if (p.fireCooldownMs > 0) {
      p.fireCooldownMs = Math.max(0, p.fireCooldownMs - dtMs);
    }
    if (p.reloadTimerMs > 0) {
      p.reloadTimerMs = Math.max(0, p.reloadTimerMs - dtMs);
      if (p.reloadTimerMs === 0 && p.reloadingWeapon) {
        const w = p.reloadingWeapon;
        p.ammoByWeapon[w] = WEAPONS[w].magSize;
        if (p.weapon === w) {
          p.ammo = p.ammoByWeapon[w];
        }
        p.reloadingWeapon = null;
      }
    }
    if (p.hp < PLAYER_MAX_HP && now - p.lastDamagedAt > 6000) {
      p.hp = Math.min(PLAYER_MAX_HP, p.hp + 6 * dt);
    }

    if (p.vehicleId) {
      p.isSprinting = false;
      p.jumpQueued = false;
      if (p.stamina < MAX_STAMINA) {
        p.stamina = Math.min(MAX_STAMINA, p.stamina + 24 * dt);
        if (p.stamina >= 15) p.staminaExhausted = false;
      }
      continue; // Driven by vehicle physics below
    }

    const mag = Math.hypot(p.inputMoveX, p.inputMoveZ);
    const wantsSprint = p.inputSprint && mag > 0.05 && !p.staminaExhausted && p.stamina > 0;
    if (wantsSprint) {
      p.isSprinting = true;
      p.stamina = Math.max(0, p.stamina - 28 * dt);
      p.lastSprintAt = now;
      if (p.stamina <= 0) {
        p.staminaExhausted = true;
        p.isSprinting = false;
      }
    } else {
      p.isSprinting = false;
      if (now - p.lastSprintAt > 420 && p.stamina < MAX_STAMINA) {
        p.stamina = Math.min(MAX_STAMINA, p.stamina + 22 * dt);
        if (p.stamina >= 15) p.staminaExhausted = false;
      }
    }

    if (p.dashTimerMs > 0) {
      p.dashTimerMs = Math.max(0, p.dashTimerMs - dtMs);
      p.vx = p.dashDirX * 26;
      p.vz = p.dashDirZ * 26;
    } else {
      const moveSpeed = p.isSprinting ? 20.5 : 12.2;
      const accelLerp = p.grounded ? Math.min(1, dt * 12) : Math.min(1, dt * 5.5);
      if (mag > 0.05) {
        const nx = p.inputMoveX / Math.max(1, mag);
        const nz = p.inputMoveZ / Math.max(1, mag);
        p.vx += (nx * moveSpeed - p.vx) * accelLerp;
        p.vz += (nz * moveSpeed - p.vz) * accelLerp;
        p.yaw = Math.atan2(nx, nz);
      } else {
        const drag = p.grounded ? Math.pow(0.001, dt) : Math.pow(0.25, dt);
        p.vx *= drag;
        p.vz *= drag;
      }
    }

    // Space Jump (with generous 120ms coyote time)
    if (p.jumpQueued) {
      if (p.grounded || now - p.lastGroundedAt < 120) {
        p.vy = PLAYER_JUMP_VELOCITY;
        p.grounded = false;
      }
      p.jumpQueued = false;
    }

    p.x += p.vx * dt;
    p.z += p.vz * dt;
    const resolved = resolveCircleStaticObstacles(room, p.x, p.y, p.z, PLAYER_RADIUS, 0.54);
    p.x = resolved.x;
    p.z = resolved.z;

    // Vertical gravity & 3D surface landing (curbs, ramps, containers, cars, rooftops — no ceiling!)
    p.vy -= GRAVITY * dt;
    p.y += p.vy * dt;
    const support = getSupportSurfaceY(room, p.x, p.z, PLAYER_RADIUS, p.y, 0.54);
    if (p.y <= support.y && p.vy <= 0) {
      p.y = support.y;
      p.vy = 0;
      p.grounded = true;
      p.lastGroundedAt = now;
      if (support.carryingCar && Math.abs(support.carryingCar.speed) > 0.2) {
        const cDirX = Math.sin(support.carryingCar.yaw);
        const cDirZ = Math.cos(support.carryingCar.yaw);
        p.x += cDirX * support.carryingCar.speed * dt;
        p.z += cDirZ * support.carryingCar.speed * dt;
      }
    } else if (p.y > support.y + 0.08) {
      p.grounded = false;
    }

    // Safety rescue if someone drops into river water between bridges
    if (room.world.river && p.y < 0.08) {
      const r = room.world.river;
      if (p.x > r.xMin + 0.2 && p.x < r.xMax - 0.2) {
        const onBridge = r.bridgeCentersZ.some((bz) => Math.abs(p.z - bz) <= r.bridgeHalfWidth);
        if (!onBridge) {
          p.x = Math.abs(p.x - r.xMin) < Math.abs(p.x - r.xMax) ? r.xMin - 1.4 : r.xMax + 1.4;
          p.y = getBaseTerrainY(room, p.x, p.z);
          p.vy = 0;
          p.grounded = true;
        }
      }
    }
  }

  // 2. Update Vehicles (3D Gravity, Ramps, Curbs, Obstacle Climbing, Pitch & Roll)
  for (const car of room.vehicles.values()) {
    const driver = car.driverId ? room.players.get(car.driverId) : undefined;
    const isAccelerating = Boolean(driver && Math.abs(driver.inputForward) > 0.05);
    const prevY = car.y;

    if (driver) {
      const accel = car.model === 'coupe' ? 12.2 : car.model === 'muscle' ? 11.2 : 10.0;
      const reverseAccel = 8.8;
      const brakeAccel = 22;
      const maxForward = car.model === 'coupe' ? 37 : car.model === 'muscle' ? 35 : 32;
      const maxReverse = -14;

      if (driver.inputForward > 0.05) {
        const rate = car.speed < 0 ? brakeAccel : accel;
        car.speed += rate * driver.inputForward * dt;
      } else if (driver.inputForward < -0.05) {
        const rate = car.speed > 0 ? brakeAccel : reverseAccel;
        car.speed += rate * driver.inputForward * dt;
      } else {
        car.speed *= Math.pow(0.28, dt);
      }

      if (driver.inputHandbrake) {
        car.speed *= Math.pow(0.08, dt);
      }

      car.speed = Math.max(maxReverse, Math.min(maxForward, car.speed));
      car.steerAngle = driver.inputTurn * 0.6;

      const speedFactor = Math.min(1, Math.abs(car.speed) / 4.5);
      const turnDir = car.speed >= -0.1 ? 1 : -1;
      car.yaw += driver.inputTurn * 2.55 * speedFactor * turnDir * dt;
    } else {
      car.speed *= Math.pow(0.08, dt);
      if (Math.abs(car.speed) < 0.1) car.speed = 0;
      car.steerAngle = 0;
    }

    const dirX = Math.sin(car.yaw);
    const dirZ = Math.cos(car.yaw);
    const { ux, uz } = getObbAxes(car.yaw);
    car.x += dirX * car.speed * dt;
    car.z += dirZ * car.speed * dt;

    const resolved = resolveVehicleStaticObstacles(room, car, dt, isAccelerating);
    if (resolved.hit && !resolved.climbed) {
      const align = Math.abs(dirX * resolved.nx + dirZ * resolved.nz);
      const movingIntoWall = (dirX * resolved.nx + dirZ * resolved.nz) * car.speed < 0;
      if (movingIntoWall) {
        if (align < 0.35) {
          car.speed *= 0.92;
        } else {
          car.speed *= -0.22;
        }
      }
    }

    // 3D Vertical Support, Ramp Launch & Axle Pitch/Roll
    const centerSupport = getSupportSurfaceY(room, car.x, car.z, 1.05, car.y, 0.95, car.id).y;
    const frontY = getSupportSurfaceY(
      room,
      car.x + dirX * 1.45,
      car.z + dirZ * 1.45,
      0.55,
      car.y + 0.4,
      1.15,
      car.id
    ).y;
    const rearY = getSupportSurfaceY(
      room,
      car.x - dirX * 1.45,
      car.z - dirZ * 1.45,
      0.55,
      car.y + 0.4,
      1.15,
      car.id
    ).y;
    const rightY = getSupportSurfaceY(
      room,
      car.x + ux * 0.85,
      car.z + uz * 0.85,
      0.4,
      car.y + 0.3,
      0.95,
      car.id
    ).y;
    const leftY = getSupportSurfaceY(
      room,
      car.x - ux * 0.85,
      car.z - uz * 0.85,
      0.4,
      car.y + 0.3,
      0.95,
      car.id
    ).y;

    const wasNearGround = prevY <= centerSupport + 0.25;
    if (centerSupport > car.y && centerSupport <= car.y + 0.95) {
      const riseRate = (centerSupport - prevY) / Math.max(0.01, dt);
      car.y = centerSupport;
      car.vy = Math.max(car.vy, Math.min(18, riseRate));
    } else {
      car.vy -= GRAVITY * dt;
      car.y += car.vy * dt;
      if (car.y <= centerSupport) {
        car.y = centerSupport;
        if (car.vy < 0) car.vy = 0;
      }
    }

    // Rescue vehicle if it drops into river water between bridges
    if (room.world.river && car.y < 0.08) {
      const r = room.world.river;
      if (car.x > r.xMin + 0.2 && car.x < r.xMax - 0.2) {
        const onBridge = r.bridgeCentersZ.some((bz) => Math.abs(car.z - bz) <= r.bridgeHalfWidth);
        if (!onBridge) {
          car.x = Math.abs(car.x - r.xMin) < Math.abs(car.x - r.xMax) ? r.xMin - 2.4 : r.xMax + 2.4;
          car.y = getBaseTerrainY(room, car.x, car.z);
          car.vy = 0;
          car.speed *= 0.2;
        }
      }
    }

    const onGroundNow = car.y <= centerSupport + 0.14;
    let targetPitch = 0;
    let targetRoll = 0;
    if (resolved.climbed) {
      targetPitch = 0.42;
      targetRoll = 0;
    } else if (onGroundNow || wasNearGround) {
      targetPitch = Math.max(-0.58, Math.min(0.58, Math.atan2(frontY - rearY, 2.9)));
      targetRoll = Math.max(-0.42, Math.min(0.42, Math.atan2(rightY - leftY, 1.7)));
    } else {
      targetPitch = Math.max(-0.55, Math.min(0.55, Math.atan2(car.vy, Math.max(10, Math.abs(car.speed)))));
      targetRoll = 0;
    }
    const tiltLerp = Math.min(1, dt * 11);
    car.pitch += (targetPitch - car.pitch) * tiltLerp;
    car.roll += (targetRoll - car.roll) * tiltLerp;

    if (driver) {
      driver.x = car.x;
      driver.y = car.y;
      driver.z = car.z;
      driver.vx = dirX * car.speed;
      driver.vy = car.vy;
      driver.vz = dirZ * car.speed;
      driver.yaw = car.yaw;
      driver.grounded = onGroundNow;
    }
  }

  // 3. Vehicle vs Vehicle 3D OBB collisions (supports driving over & climbing onto other cars!)
  const vehicleList = Array.from(room.vehicles.values());
  for (let i = 0; i < vehicleList.length; i++) {
    for (let j = i + 1; j < vehicleList.length; j++) {
      const a = vehicleList[i];
      const b = vehicleList[j];
      // Skip horizontal collision if one vehicle is clearly above the other
      if (a.y + 0.85 >= b.y + VEHICLE_HEIGHT || b.y + 0.85 >= a.y + VEHICLE_HEIGHT) {
        continue;
      }

      const mtv = resolveObbVsObb(a.x, a.z, a.yaw, a.model, b.x, b.z, b.yaw, b.model);
      if (mtv) {
        const aDriver = a.driverId ? room.players.get(a.driverId) : null;
        const bDriver = b.driverId ? room.players.get(b.driverId) : null;

        // Allow an accelerating vehicle to climb right up onto another vehicle's hood/roof
        const aClimbing =
          Boolean(aDriver && Math.abs(aDriver.inputForward) > 0.05 && Math.abs(a.speed) > 2.2) &&
          a.y >= b.y - 0.55;
        const bClimbing =
          Boolean(bDriver && Math.abs(bDriver.inputForward) > 0.05 && Math.abs(b.speed) > 2.2) &&
          b.y >= a.y - 0.55;

        if (aClimbing && !bClimbing) {
          a.y = Math.min(b.y + VEHICLE_HEIGHT + 0.04, a.y + 6.8 * dt);
          a.vy = Math.max(a.vy, 2.8);
          a.pitch = Math.min(0.45, a.pitch + 2.2 * dt);
          a.x -= mtv.nx * mtv.overlap * 0.25;
          a.z -= mtv.nz * mtv.overlap * 0.25;
          if (aDriver) {
            aDriver.x = a.x;
            aDriver.y = a.y;
            aDriver.z = a.z;
          }
          continue;
        }
        if (bClimbing && !aClimbing) {
          b.y = Math.min(a.y + VEHICLE_HEIGHT + 0.04, b.y + 6.8 * dt);
          b.vy = Math.max(b.vy, 2.8);
          b.pitch = Math.min(0.45, b.pitch + 2.2 * dt);
          b.x += mtv.nx * mtv.overlap * 0.25;
          b.z += mtv.nz * mtv.overlap * 0.25;
          if (bDriver) {
            bDriver.x = b.x;
            bDriver.y = b.y;
            bDriver.z = b.z;
          }
          continue;
        }

        const halfPush = mtv.overlap / 2;
        a.x -= mtv.nx * halfPush;
        a.z -= mtv.nz * halfPush;
        b.x += mtv.nx * halfPush;
        b.z += mtv.nz * halfPush;

        resolveVehicleStaticObstacles(room, a, dt, false);
        resolveVehicleStaticObstacles(room, b, dt, false);

        if (aDriver) {
          aDriver.x = a.x;
          aDriver.z = a.z;
        }
        if (bDriver) {
          bDriver.x = b.x;
          bDriver.z = b.z;
        }

        if (
          aDriver &&
          bDriver &&
          bDriver.shieldRemainingMs <= 0 &&
          Math.abs(a.speed) > Math.abs(b.speed) + 8
        ) {
          const stolen = Math.min(300, Math.floor((bDriver.score * 0.25) / 100) * 100);
          if (stolen > 0) {
            bDriver.score -= stolen;
            aDriver.score += stolen;
          }
          aDriver.hitsLanded += 1;
          bDriver.shieldRemainingMs = 1400;
          room.pendingEvents.push({
            kind: 'hit',
            attackerId: aDriver.id,
            victimId: bDriver.id,
            x: (a.x + b.x) / 2,
            z: (a.z + b.z) / 2,
            stolen,
          });
        } else if (
          bDriver &&
          aDriver &&
          aDriver.shieldRemainingMs <= 0 &&
          Math.abs(b.speed) > Math.abs(a.speed) + 8
        ) {
          const stolen = Math.min(300, Math.floor((aDriver.score * 0.25) / 100) * 100);
          if (stolen > 0) {
            aDriver.score -= stolen;
            bDriver.score += stolen;
          }
          bDriver.hitsLanded += 1;
          aDriver.shieldRemainingMs = 1400;
          room.pendingEvents.push({
            kind: 'hit',
            attackerId: bDriver.id,
            victimId: aDriver.id,
            x: (a.x + b.x) / 2,
            z: (a.z + b.z) / 2,
            stolen,
          });
        }

        a.speed *= 0.45;
        b.speed *= 0.45;
      }
    }
  }

  // 4. Vehicle OBB vs On-Foot Player Circle knockback (3D elevation aware!)
  for (const p of playerList) {
    if (p.vehicleId) continue;

    for (const car of vehicleList) {
      // Skip if player is jumping over / standing on top of car, or car is flying above player
      if (p.y >= car.y + VEHICLE_HEIGHT - 0.32 || p.y + PLAYER_HEIGHT <= car.y + 0.1) {
        continue;
      }

      const { halfW, halfL } = VEHICLE_DIMENSIONS[car.model];
      const { ux, uz, fx, fz } = getObbAxes(car.yaw);
      const dx = p.x - car.x;
      const dz = p.z - car.z;
      const localR = dx * ux + dz * uz;
      const localF = dx * fx + dz * fz;
      const clampedR = Math.max(-halfW, Math.min(halfW, localR));
      const clampedF = Math.max(-halfL, Math.min(halfL, localF));
      const diffR = localR - clampedR;
      const diffF = localF - clampedF;
      const distSq = diffR * diffR + diffF * diffF;

      if (distSq < PLAYER_RADIUS * PLAYER_RADIUS) {
        let nx = 1;
        let nz = 0;
        if (distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const nR = diffR / dist;
          const nF = diffF / dist;
          nx = nR * ux + nF * fx;
          nz = nR * uz + nF * fz;
          const push = PLAYER_RADIUS - dist;
          p.x += nx * push;
          p.z += nz * push;
        } else {
          const penR = halfW - Math.abs(localR);
          const penF = halfL - Math.abs(localF);
          if (penR < penF) {
            const sign = localR >= 0 ? 1 : -1;
            nx = ux * sign;
            nz = uz * sign;
            p.x += nx * (penR + PLAYER_RADIUS);
            p.z += nz * (penR + PLAYER_RADIUS);
          } else {
            const sign = localF >= 0 ? 1 : -1;
            nx = fx * sign;
            nz = fz * sign;
            p.x += nx * (penF + PLAYER_RADIUS);
            p.z += nz * (penF + PLAYER_RADIUS);
          }
        }

        const clampedStatic = resolveCircleStaticObstacles(room, p.x, p.y, p.z, PLAYER_RADIUS);
        p.x = clampedStatic.x;
        p.z = clampedStatic.z;

        const driver = car.driverId ? room.players.get(car.driverId) : null;
        if (driver && Math.abs(car.speed) > 10 && p.shieldRemainingMs <= 0) {
          p.vx = nx * 24;
          p.vz = nz * 24;
          p.vy = Math.max(p.vy, 5.5);
          p.shieldRemainingMs = 1400;
          driver.hitsLanded += 1;
          const stolen = Math.min(300, Math.floor((p.score * 0.25) / 100) * 100);
          if (stolen > 0) {
            p.score -= stolen;
            driver.score += stolen;
          }
          room.pendingEvents.push({
            kind: 'hit',
            attackerId: driver.id,
            victimId: p.id,
            x: p.x,
            z: p.z,
            stolen,
          });
        }
      }
    }
  }

  // On-foot player vs player dash bumps
  for (let i = 0; i < playerList.length; i++) {
    const a = playerList[i];
    if (a.vehicleId) continue;
    for (let j = i + 1; j < playerList.length; j++) {
      const b = playerList[j];
      if (b.vehicleId) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dist = Math.hypot(dx, dz);
      const minDist = PLAYER_RADIUS * 2;
      if (dist < minDist) {
        const nx = dist > 0.001 ? dx / dist : 1;
        const nz = dist > 0.001 ? dz / dist : 0;
        const overlap = (minDist - dist) / 2;
        a.x -= nx * overlap;
        a.z -= nz * overlap;
        b.x += nx * overlap;
        b.z += nz * overlap;

        if (a.dashTimerMs > 0 && b.shieldRemainingMs <= 0) {
          b.vx = nx * 22;
          b.vz = nz * 22;
          b.shieldRemainingMs = 1200;
          a.dashTimerMs = 0;
          a.hitsLanded += 1;
          const stolen = Math.min(200, Math.floor((b.score * 0.2) / 100) * 100);
          if (stolen > 0) {
            b.score -= stolen;
            a.score += stolen;
          }
          room.pendingEvents.push({
            kind: 'hit',
            attackerId: a.id,
            victimId: b.id,
            x: (a.x + b.x) / 2,
            z: (a.z + b.z) / 2,
            stolen,
          });
        } else if (b.dashTimerMs > 0 && a.shieldRemainingMs <= 0) {
          a.vx = -nx * 22;
          a.vz = -nz * 22;
          a.shieldRemainingMs = 1200;
          b.dashTimerMs = 0;
          b.hitsLanded += 1;
          const stolen = Math.min(200, Math.floor((a.score * 0.2) / 100) * 100);
          if (stolen > 0) {
            a.score -= stolen;
            b.score += stolen;
          }
          room.pendingEvents.push({
            kind: 'hit',
            attackerId: b.id,
            victimId: a.id,
            x: (a.x + b.x) / 2,
            z: (a.z + b.z) / 2,
            stolen,
          });
        }
      }
    }
  }

  // 5. Pickup Collection (exact hitbox per pickup kind + vehicle OBB / player circle)
  for (const p of playerList) {
    const car = p.vehicleId ? room.vehicles.get(p.vehicleId) : undefined;
    for (const [pkId, pk] of room.pickups.entries()) {
      const pkRadius = PICKUP_RADII[pk.kind];
      const collected = car
        ? distanceToVehicleHull(pk.x, pk.z, car.x, car.z, car.yaw, car.model) <= pkRadius
        : Math.hypot(p.x - pk.x, p.z - pk.z) <= PLAYER_RADIUS + pkRadius;
      if (collected) {
        room.pickups.delete(pkId);
        p.score += pk.value;
        p.pickupsCollected += 1;
        room.pendingEvents.push({
          kind: 'pickup',
          playerId: p.id,
          x: pk.x,
          z: pk.z,
          value: pk.value,
          pickupKind: pk.kind,
        });
      }
    }
  }

  const snapshot = buildSnapshot(room);
  const events = room.pendingEvents.splice(0, room.pendingEvents.length);
  broadcast(room, {
    type: 'room:state',
    payload: { snapshot, events },
  });
}

function handleDisconnect(ws: WebSocket) {
  const ref = clientToRoom.get(ws);
  if (!ref) return;
  clientToRoom.delete(ws);

  const room = rooms.get(ref.roomId);
  if (!room) return;
  const player = room.players.get(ref.playerId);
  if (player) {
    if (player.vehicleId) {
      const car = room.vehicles.get(player.vehicleId);
      if (car && car.driverId === player.id) {
        car.driverId = null;
      }
    }
    room.players.delete(ref.playerId);
    addSystemChat(room, `${player.username} kilépett a városból.`);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json());

  for (const seed of PERMANENT_MAP_ROOMS) {
    createRoom(seed.roomId, seed.roomName, DEFAULT_MAX_PLAYERS, MAP_PRESETS[seed.mapId]);
  }

  app.get('/api/rooms', (_req, res) => {
    const list: RoomListing[] = Array.from(rooms.values())
      .map((r) => ({
        roomId: r.roomId,
        roomName: r.roomName,
        playerCount: r.players.size,
        maxPlayers: r.maxPlayers,
        mapId: r.world.id,
        mapName: r.world.name,
        mapTheme: r.world.theme,
        isCustom: r.world.isCustom,
      }))
      .sort(
        (a, b) =>
          b.playerCount - a.playerCount ||
          Number(PERMANENT_ROOM_IDS.has(b.roomId)) - Number(PERMANENT_ROOM_IDS.has(a.roomId)) ||
          a.roomId.localeCompare(b.roomId)
      );
    res.json({ rooms: list });
  });

  app.get('/api/rooms/:roomId', (req, res) => {
    const code = normalizeRoomCode(req.params.roomId);
    const room = code.length >= 2 ? rooms.get(code) : undefined;
    if (!room) {
      res.json({ exists: false, room: null });
      return;
    }
    const listing: RoomListing = {
      roomId: room.roomId,
      roomName: room.roomName,
      playerCount: room.players.size,
      maxPlayers: room.maxPlayers,
      mapId: room.world.id,
      mapName: room.world.name,
      mapTheme: room.world.theme,
      isCustom: room.world.isCustom,
    };
    res.json({ exists: true, room: listing });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let parsed: ClientToServerMessage;
      try {
        parsed = JSON.parse(raw.toString()) as ClientToServerMessage;
      } catch {
        sendToClient(ws, { type: 'room:error', payload: { message: 'Érvénytelen üzenet.' } });
        return;
      }

      if (parsed.type === 'room:join') {
        handleDisconnect(ws);

        const action = parsed.payload.action === 'create' ? 'create' : 'join';
        const roomId = normalizeRoomCode(parsed.payload.roomId);
        if (roomId.length < 2) {
          sendToClient(ws, {
            type: 'room:error',
            payload: { message: 'A szobakód legalább 2 karakter legyen.' },
          });
          return;
        }

        let room = rooms.get(roomId);
        if (action === 'create') {
          if (room) {
            sendToClient(ws, {
              type: 'room:error',
              payload: {
                message:
                  'Ezzel a szobakóddal már létezik aktív szoba. Válassz másik kódot vagy csatlakozz hozzá!',
              },
            });
            return;
          }
          const roomName = sanitizeRoomName(parsed.payload.roomName, roomId);
          const maxPlayers = sanitizeMaxPlayers(parsed.payload.maxPlayers);
          let selectedWorld: WorldDefinition;
          if (parsed.payload.customWorld) {
            selectedWorld = sanitizeWorldDefinition(parsed.payload.customWorld, 'budapest');
          } else {
            const requestedMapId = parsed.payload.mapId as MapThemeId | undefined;
            selectedWorld =
              requestedMapId && requestedMapId in MAP_PRESETS
                ? MAP_PRESETS[requestedMapId]
                : MAP_PRESETS.budapest;
          }
          room = createRoom(roomId, roomName, maxPlayers, selectedWorld);
        } else {
          if (!room) {
            sendToClient(ws, {
              type: 'room:error',
              payload: {
                message:
                  'Nem található ilyen szobakód. Ellenőrizd a kódot vagy hozz létre új szobát!',
              },
            });
            return;
          }
          if (room.players.size >= room.maxPlayers) {
            sendToClient(ws, {
              type: 'room:error',
              payload: {
                message: `A szoba megtelt (${room.players.size}/${room.maxPlayers} játékos).`,
              },
            });
            return;
          }
        }

        room.emptySince = null;
        const playerId = `p_${Math.random().toString(36).slice(2, 10)}`;
        const username = makeUniqueUsername(room, sanitizeUsername(parsed.payload.username));
        const color = sanitizeColor(parsed.payload.color);
        const style = sanitizeStyle(parsed.payload.style);
        const spawn = findSafePlayerSpawn(room);

        const initialAmmo = createInitialAmmoMap();
        const spawnY = getBaseTerrainY(room, spawn.x, spawn.z);
        const player: ServerPlayer = {
          id: playerId,
          username,
          color,
          style,
          x: spawn.x,
          y: spawnY,
          z: spawn.z,
          vx: 0,
          vy: 0,
          vz: 0,
          yaw: 0,
          hp: PLAYER_MAX_HP,
          maxHp: PLAYER_MAX_HP,
          stamina: MAX_STAMINA,
          maxStamina: MAX_STAMINA,
          isSprinting: false,
          grounded: true,
          weapon: 'pistol',
          ammo: initialAmmo.pistol,
          maxAmmo: WEAPONS.pistol.magSize,
          reloadingRemainingMs: 0,
          score: 0,
          pickupsCollected: 0,
          hitsLanded: 0,
          vehicleId: null,
          dashCooldownRemainingMs: 0,
          isDashing: false,
          shieldRemainingMs: 2000,
          ws,
          inputMoveX: 0,
          inputMoveZ: 0,
          inputForward: 0,
          inputTurn: 0,
          inputHandbrake: false,
          inputSprint: false,
          staminaExhausted: false,
          lastSprintAt: 0,
          lastGroundedAt: Date.now(),
          jumpQueued: false,
          dashTimerMs: 0,
          dashDirX: 0,
          dashDirZ: 1,
          lastChatSentAt: 0,
          ammoByWeapon: initialAmmo,
          fireCooldownMs: 0,
          reloadTimerMs: 0,
          reloadingWeapon: null,
          lastDamagedAt: 0,
        };

        room.players.set(playerId, player);
        clientToRoom.set(ws, { roomId, playerId });

        sendToClient(ws, {
          type: 'room:joined',
          payload: {
            playerId,
            roomId,
            roomName: room.roomName,
            maxPlayers: room.maxPlayers,
            world: room.world,
            snapshot: buildSnapshot(room),
            chatHistory: room.chatHistory,
          },
        });

        addSystemChat(room, `${username} megérkezett a városba.`);
        return;
      }

      const ref = clientToRoom.get(ws);
      if (!ref) return;
      const room = rooms.get(ref.roomId);
      const player = room?.players.get(ref.playerId);
      if (!room || !player) return;

      if (parsed.type === 'player:input') {
        const mx = Number(parsed.payload.moveX) || 0;
        const mz = Number(parsed.payload.moveZ) || 0;
        player.inputMoveX = Math.max(-1, Math.min(1, mx));
        player.inputMoveZ = Math.max(-1, Math.min(1, mz));
        player.inputForward = Math.max(-1, Math.min(1, Number(parsed.payload.forward) || 0));
        player.inputTurn = Math.max(-1, Math.min(1, Number(parsed.payload.turn) || 0));
        player.inputHandbrake = Boolean(parsed.payload.handbrake);
        player.inputSprint = Boolean(parsed.payload.sprint);
      } else if (parsed.type === 'player:jump') {
        if (!player.vehicleId) {
          player.jumpQueued = true;
        }
      } else if (parsed.type === 'player:dash') {
        if (!player.vehicleId && player.dashCooldownRemainingMs <= 0 && player.dashTimerMs <= 0) {
          let dx = player.inputMoveX;
          let dz = player.inputMoveZ;
          if (Math.hypot(dx, dz) < 0.1) {
            dx = Math.sin(player.yaw);
            dz = Math.cos(player.yaw);
          }
          const mag = Math.hypot(dx, dz) || 1;
          player.dashDirX = dx / mag;
          player.dashDirZ = dz / mag;
          player.yaw = Math.atan2(player.dashDirX, player.dashDirZ);
          player.dashTimerMs = 200;
          player.dashCooldownRemainingMs = DASH_COOLDOWN_MS;
          room.pendingEvents.push({
            kind: 'dash',
            playerId: player.id,
            x: player.x,
            z: player.z,
            color: player.color,
          });
        }
      } else if (parsed.type === 'player:toggle_vehicle') {
        if (player.vehicleId) {
          const car = room.vehicles.get(player.vehicleId);
          player.vehicleId = null;
          if (car) {
            car.driverId = null;
            const { halfW, halfL } = VEHICLE_DIMENSIONS[car.model];
            const { ux, uz, fx, fz } = getObbAxes(car.yaw);
            const sideDist = halfW + PLAYER_RADIUS + 0.65;
            const endDist = halfL + PLAYER_RADIUS + 0.65;
            const candidates = [
              { x: car.x + ux * sideDist, z: car.z + uz * sideDist },
              { x: car.x - ux * sideDist, z: car.z - uz * sideDist },
              { x: car.x - fx * endDist, z: car.z - fz * endDist },
              { x: car.x + fx * endDist, z: car.z + fz * endDist },
            ];
            let chosen = resolveCircleStaticObstacles(
              room,
              candidates[0].x,
              car.y,
              candidates[0].z,
              PLAYER_RADIUS
            );
            for (const cand of candidates) {
              if (!isObstacleAtPoint(room, cand.x, cand.z, PLAYER_RADIUS)) {
                chosen = resolveCircleStaticObstacles(room, cand.x, car.y, cand.z, PLAYER_RADIUS);
                break;
              }
            }
            player.x = chosen.x;
            player.y = Math.max(car.y, getBaseTerrainY(room, chosen.x, chosen.z));
            player.z = chosen.z;
            player.vy = 0;
          }
          room.pendingEvents.push({
            kind: 'vehicle',
            playerId: player.id,
            action: 'exit',
            x: player.x,
            z: player.z,
          });
        } else {
          let bestCar: VehicleState | null = null;
          let bestDist = CAR_INTERACT_DISTANCE;
          for (const car of room.vehicles.values()) {
            if (car.driverId !== null) continue;
            if (Math.abs(player.y - car.y) > 2.4) continue;
            const d = distanceToVehicleHull(
              player.x,
              player.z,
              car.x,
              car.z,
              car.yaw,
              car.model
            );
            if (d < bestDist) {
              bestDist = d;
              bestCar = car;
            }
          }
          if (bestCar) {
            bestCar.driverId = player.id;
            player.vehicleId = bestCar.id;
            player.x = bestCar.x;
            player.y = bestCar.y;
            player.z = bestCar.z;
            player.vy = bestCar.vy;
            player.dashTimerMs = 0;
            room.pendingEvents.push({
              kind: 'vehicle',
              playerId: player.id,
              action: 'enter',
              x: bestCar.x,
              z: bestCar.z,
            });
          }
        }
      } else if (parsed.type === 'player:weapon') {
        const nextWeapon = sanitizeWeapon(parsed.payload.weapon);
        if (nextWeapon !== player.weapon) {
          player.weapon = nextWeapon;
          player.ammo = player.ammoByWeapon[nextWeapon] ?? WEAPONS[nextWeapon].magSize;
          player.maxAmmo = WEAPONS[nextWeapon].magSize;
          player.reloadTimerMs = 0;
          player.reloadingWeapon = null;
        }
      } else if (parsed.type === 'player:reload') {
        startReload(player);
      } else if (parsed.type === 'player:shoot') {
        handlePlayerShoot(
          room,
          player,
          Number(parsed.payload.dirX) || 0,
          Number(parsed.payload.dirY) || 0,
          Number(parsed.payload.dirZ) || 0
        );
      } else if (parsed.type === 'player:profile') {
        const nextName = makeUniqueUsername(room, sanitizeUsername(parsed.payload.username), player.id);
        const oldName = player.username;
        player.username = nextName;
        player.color = sanitizeColor(parsed.payload.color);
        player.style = sanitizeStyle(parsed.payload.style);
        if (oldName !== nextName) {
          addSystemChat(room, `${oldName} új neve: ${nextName}`);
        }
      } else if (parsed.type === 'chat:send') {
        const now = Date.now();
        if (now - player.lastChatSentAt < 450) return;
        const text = (parsed.payload.text || '')
          .replace(/[\u0000-\u001F\u007F]/g, '')
          .trim()
          .slice(0, 120);
        if (!text) return;

        player.lastChatSentAt = now;
        player.lastChatText = text;
        player.lastChatAt = now;

        const msg: ChatMessage = {
          id: `msg_${room.nextSeq++}`,
          playerId: player.id,
          username: player.username,
          color: player.color,
          text,
          timestamp: now,
        };
        room.chatHistory.push(msg);
        if (room.chatHistory.length > MAX_CHAT_HISTORY) {
          room.chatHistory.shift();
        }
        broadcast(room, { type: 'chat:message', payload: msg });
      }
    });

    ws.on('close', () => {
      handleDisconnect(ws);
    });
  });

  let lastTick = Date.now();
  setInterval(() => {
    const now = Date.now();
    const dtMs = Math.min(100, now - lastTick);
    lastTick = now;
    for (const room of rooms.values()) {
      stepRoomPhysics(room, dtMs);
    }
  }, TICK_MS);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Cacao Theft Auto (CTA) server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
