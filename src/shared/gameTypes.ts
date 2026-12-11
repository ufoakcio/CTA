export type CharacterStyle = 'jacket' | 'vest' | 'hoodie' | 'suit';

export interface PlayerColorOption {
  id: string;
  label: string;
  hex: string;
}

export const PLAYER_COLORS: PlayerColorOption[] = [
  { id: 'amber', label: 'Arany', hex: '#F59E0B' },
  { id: 'emerald', label: 'Smaragd', hex: '#10B981' },
  { id: 'sky', label: 'Égkék', hex: '#38BDF8' },
  { id: 'coral', label: 'Korall', hex: '#F43F5E' },
  { id: 'violet', label: 'Lila', hex: '#A78BFA' },
  { id: 'lime', label: 'Lime', hex: '#84CC16' },
];

export const CHARACTER_STYLES: { id: CharacterStyle; label: string }[] = [
  { id: 'jacket', label: 'Dzseki' },
  { id: 'hoodie', label: 'Kapucnis' },
  { id: 'vest', label: 'Mellény' },
  { id: 'suit', label: 'Öltöny' },
];

export const WORLD_HALF_EXTENT = 108;
export const ROAD_CENTERS = [-56, 0, 56] as const;
export const ROAD_WIDTH = 16;
export const CURB_HEIGHT = 0.22;
export const PLAYER_RADIUS = 0.55;
export const PLAYER_HEIGHT = 1.95;
export const MAX_STAMINA = 100;
export const GRAVITY = 24;
export const PLAYER_JUMP_VELOCITY = 9.4;
export const VEHICLE_HEIGHT = 1.5;
export const DASH_COOLDOWN_MS = 2_000;
export const CAR_INTERACT_DISTANCE = 2.6;
export const STREETLIGHT_RADIUS = 0.22;

export function isOnRoadSurface(x: number, z: number): boolean {
  const halfRoad = ROAD_WIDTH / 2;
  for (const c of ROAD_CENTERS) {
    if (Math.abs(x - c) <= halfRoad || Math.abs(z - c) <= halfRoad) {
      return true;
    }
  }
  return false;
}
export const DEFAULT_ROOM_ID = 'BUDAPEST';
export const DEFAULT_ROOM_NAME = 'Budapest Belváros';
export const DEFAULT_MAX_PLAYERS = 16;
export const MIN_MAX_PLAYERS = 2;
export const MAX_MAX_PLAYERS = 24;

export type MapThemeId = 'budapest' | 'downtown' | 'coast' | 'harbor';
export type BuildingKind = 'modern' | 'historic' | 'dome' | 'hotel' | 'warehouse';
export type WorldPropKind = 'tree' | 'palm' | 'container' | 'fountain' | 'obelisk';

export interface CityBuilding {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  bodyColor: string;
  accentColor: string;
  kind?: BuildingKind;
  hasHelipad?: boolean;
}

export interface WorldProp {
  id: string;
  kind: WorldPropKind;
  x: number;
  z: number;
  radius: number;
  color?: string;
  rotation?: number;
}

export interface WorldRiver {
  xMin: number;
  xMax: number;
  bridgeCentersZ: number[];
  bridgeHalfWidth: number;
}

export interface WorldVehicleSpawn {
  model: VehicleModel;
  color: string;
  x: number;
  z: number;
  yaw: number;
}

export interface WorldDefinition {
  id: string;
  name: string;
  subtitle: string;
  theme: MapThemeId;
  isCustom?: boolean;
  buildings: CityBuilding[];
  props: WorldProp[];
  plaza: { x: number; z: number; radius: number } | null;
  river?: WorldRiver | null;
  streetlights: { x: number; z: number }[];
  vehicleSpawns: WorldVehicleSpawn[];
}

export interface WorldRamp {
  id: string;
  x: number;
  z: number;
  width: number;
  length: number;
  height: number;
  yaw: number; // Direction of uphill travel (+Z local = uphill)
}

export function getWorldRamps(world: WorldDefinition): WorldRamp[] {
  const candidates: WorldRamp[] = [
    { id: 'ramp_1', x: -56, z: -28, width: 5.4, length: 9.2, height: 2.8, yaw: 0 },
    { id: 'ramp_2', x: 56, z: 28, width: 5.4, length: 9.2, height: 2.8, yaw: Math.PI },
    { id: 'ramp_3', x: -28, z: 56, width: 5.4, length: 9.2, height: 2.8, yaw: Math.PI / 2 },
    { id: 'ramp_4', x: 28, z: -56, width: 5.4, length: 9.2, height: 2.8, yaw: -Math.PI / 2 },
  ];

  return candidates.filter((ramp) => {
    if (world.river && ramp.x > world.river.xMin - 5 && ramp.x < world.river.xMax + 5) {
      return false;
    }
    if (world.plaza && Math.hypot(ramp.x - world.plaza.x, ramp.z - world.plaza.z) < world.plaza.radius + 7) {
      return false;
    }
    for (const b of world.buildings) {
      if (
        Math.abs(ramp.x - b.x) < b.width / 2 + 5.5 &&
        Math.abs(ramp.z - b.z) < b.depth / 2 + 5.5
      ) {
        return false;
      }
    }
    return true;
  });
}

export type VehicleModel = 'coupe' | 'muscle' | 'taxi' | 'cruiser';

export const VEHICLE_DIMENSIONS: Record<VehicleModel, { halfW: number; halfL: number }> = {
  coupe: { halfW: 0.98, halfL: 2.15 },
  muscle: { halfW: 0.98, halfL: 2.25 },
  taxi: { halfW: 0.98, halfL: 2.25 },
  cruiser: { halfW: 1.05, halfL: 2.3 },
};

export function distanceToVehicleHull(
  px: number,
  pz: number,
  carX: number,
  carZ: number,
  carYaw: number,
  model: VehicleModel
): number {
  const { halfW, halfL } = VEHICLE_DIMENSIONS[model];
  const sinY = Math.sin(carYaw);
  const cosY = Math.cos(carYaw);
  const dx = px - carX;
  const dz = pz - carZ;
  const localRight = dx * cosY - dz * sinY;
  const localForward = dx * sinY + dz * cosY;
  const clampedRight = Math.max(-halfW, Math.min(halfW, localRight));
  const clampedForward = Math.max(-halfL, Math.min(halfL, localForward));
  return Math.hypot(localRight - clampedRight, localForward - clampedForward);
}

export interface VehicleState {
  id: string;
  model: VehicleModel;
  color: string;
  x: number;
  y: number;
  z: number;
  vy: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  steerAngle: number;
  driverId: string | null;
}

export type PickupKind = 'cash' | 'briefcase' | 'crate';

export const PICKUP_RADII: Record<PickupKind, number> = {
  cash: 0.65,
  briefcase: 0.72,
  crate: 1.15,
};

export interface PickupState {
  id: string;
  x: number;
  z: number;
  value: number;
  kind: PickupKind;
}

export type WeaponId = 'fists' | 'pistol' | 'smg' | 'shotgun' | 'rifle' | 'sniper';

export interface WeaponSpec {
  id: WeaponId;
  key: string;
  label: string;
  shortLabel: string;
  damage: number;
  range: number;
  cooldownMs: number;
  pellets: number;
  spread: number;
  magSize: number;
  reloadMs: number;
  automatic: boolean;
  tracerColor: string;
}

export const PLAYER_MAX_HP = 100;

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  fists: {
    id: 'fists',
    key: '1',
    label: 'Ököl',
    shortLabel: 'Ököl',
    damage: 24,
    range: 2.5,
    cooldownMs: 420,
    pellets: 1,
    spread: 0,
    magSize: 0,
    reloadMs: 0,
    automatic: false,
    tracerColor: '#F8FAFC',
  },
  pistol: {
    id: 'pistol',
    key: '2',
    label: '9mm Pisztoly',
    shortLabel: 'Pisztoly',
    damage: 24,
    range: 58,
    cooldownMs: 280,
    pellets: 1,
    spread: 0.015,
    magSize: 12,
    reloadMs: 1150,
    automatic: false,
    tracerColor: '#FDE047',
  },
  smg: {
    id: 'smg',
    key: '3',
    label: 'Géppisztoly',
    shortLabel: 'SMG',
    damage: 14,
    range: 46,
    cooldownMs: 105,
    pellets: 1,
    spread: 0.042,
    magSize: 30,
    reloadMs: 1550,
    automatic: true,
    tracerColor: '#FBBF24',
  },
  shotgun: {
    id: 'shotgun',
    key: '4',
    label: 'Sörétes puska',
    shortLabel: 'Sörétes',
    damage: 14,
    range: 25,
    cooldownMs: 760,
    pellets: 6,
    spread: 0.115,
    magSize: 6,
    reloadMs: 1850,
    automatic: false,
    tracerColor: '#FB923C',
  },
  rifle: {
    id: 'rifle',
    key: '5',
    label: 'Gépkarabély',
    shortLabel: 'Karabély',
    damage: 22,
    range: 76,
    cooldownMs: 140,
    pellets: 1,
    spread: 0.024,
    magSize: 28,
    reloadMs: 1750,
    automatic: true,
    tracerColor: '#38BDF8',
  },
  sniper: {
    id: 'sniper',
    key: '6',
    label: 'Mesterlövész',
    shortLabel: 'Sniper',
    damage: 68,
    range: 125,
    cooldownMs: 1050,
    pellets: 1,
    spread: 0.002,
    magSize: 5,
    reloadMs: 2150,
    automatic: false,
    tracerColor: '#F43F5E',
  },
};

export const WEAPON_LIST: WeaponSpec[] = [
  WEAPONS.fists,
  WEAPONS.pistol,
  WEAPONS.smg,
  WEAPONS.shotgun,
  WEAPONS.rifle,
  WEAPONS.sniper,
];

export interface PlayerState {
  id: string;
  username: string;
  color: string;
  style: CharacterStyle;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  isSprinting: boolean;
  grounded: boolean;
  weapon: WeaponId;
  ammo: number;
  maxAmmo: number;
  reloadingRemainingMs: number;
  score: number;
  pickupsCollected: number;
  hitsLanded: number;
  vehicleId: string | null;
  dashCooldownRemainingMs: number;
  isDashing: boolean;
  shieldRemainingMs: number;
  lastChatText?: string;
  lastChatAt?: number;
}

export interface RoomSnapshot {
  roomId: string;
  roomName: string;
  maxPlayers: number;
  mapId: string;
  mapName: string;
  mapTheme: MapThemeId;
  players: PlayerState[];
  vehicles: VehicleState[];
  pickups: PickupState[];
}

export interface ChatMessage {
  id: string;
  playerId: string;
  username: string;
  color: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

export interface RoomListing {
  roomId: string;
  roomName: string;
  playerCount: number;
  maxPlayers: number;
  mapId: string;
  mapName: string;
  mapTheme: MapThemeId;
  isCustom?: boolean;
}

export type GameEventNotice =
  | { kind: 'pickup'; playerId: string; x: number; z: number; value: number; pickupKind: PickupKind }
  | { kind: 'dash'; playerId: string; x: number; z: number; color: string }
  | { kind: 'hit'; attackerId: string; victimId: string; x: number; z: number; stolen: number }
  | { kind: 'vehicle'; playerId: string; action: 'enter' | 'exit'; x: number; z: number }
  | {
      kind: 'shot';
      shooterId: string;
      weapon: WeaponId;
      fromX: number;
      fromY: number;
      fromZ: number;
      toX: number;
      toY: number;
      toZ: number;
      hitType: 'none' | 'world' | 'player' | 'vehicle';
      targetId?: string;
    }
  | {
      kind: 'elim';
      killerId: string;
      killerName: string;
      victimId: string;
      victimName: string;
      weapon: WeaponId;
      x: number;
      z: number;
      bounty: number;
    };

export type ClientToServerMessage =
  | {
      type: 'room:join';
      payload: {
        action?: 'create' | 'join';
        username: string;
        color: string;
        style: CharacterStyle;
        roomId: string;
        roomName?: string;
        maxPlayers?: number;
        mapId?: string;
        customWorld?: WorldDefinition;
      };
    }
  | {
      type: 'player:input';
      payload: {
        moveX: number;
        moveZ: number;
        forward: number;
        turn: number;
        handbrake: boolean;
        sprint?: boolean;
      };
    }
  | {
      type: 'player:jump';
    }
  | {
      type: 'player:dash';
    }
  | {
      type: 'player:toggle_vehicle';
    }
  | {
      type: 'player:weapon';
      payload: {
        weapon: WeaponId;
      };
    }
  | {
      type: 'player:shoot';
      payload: {
        dirX: number;
        dirY: number;
        dirZ: number;
      };
    }
  | {
      type: 'player:reload';
    }
  | {
      type: 'chat:send';
      payload: {
        text: string;
      };
    }
  | {
      type: 'player:profile';
      payload: {
        username: string;
        color: string;
        style: CharacterStyle;
      };
    };

export type ServerToClientMessage =
  | {
      type: 'room:joined';
      payload: {
        playerId: string;
        roomId: string;
        roomName: string;
        maxPlayers: number;
        world: WorldDefinition;
        snapshot: RoomSnapshot;
        chatHistory: ChatMessage[];
      };
    }
  | {
      type: 'room:state';
      payload: {
        snapshot: RoomSnapshot;
        events: GameEventNotice[];
      };
    }
  | {
      type: 'chat:message';
      payload: ChatMessage;
    }
  | {
      type: 'room:error';
      payload: {
        message: string;
      };
    };
