import { WORLD_HALF_EXTENT } from './gameTypes.ts';
import type {
  BuildingKind,
  CityBuilding,
  MapThemeId,
  VehicleModel,
  WorldDefinition,
  WorldProp,
  WorldPropKind,
  WorldVehicleSpawn,
} from './gameTypes.ts';

const STANDARD_STREETLIGHTS: { x: number; z: number }[] = (() => {
  const spots: { x: number; z: number }[] = [];
  for (const offset of [-9.5, 9.5]) {
    for (let z = -88; z <= 88; z += 22) {
      if (Math.abs(z) < 12 || Math.abs(Math.abs(z) - 56) < 12) continue;
      spots.push({ x: offset, z });
    }
  }
  return spots;
})();

const BUDAPEST_STREETLIGHTS: { x: number; z: number }[] = [
  ...STANDARD_STREETLIGHTS,
  { x: 14.5, z: -24 },
  { x: 14.5, z: 24 },
  { x: 41.5, z: -24 },
  { x: 41.5, z: 24 },
];

export const DEFAULT_VEHICLE_SPAWNS: WorldVehicleSpawn[] = [
  { model: 'coupe', color: '#EF4444', x: -6, z: -18, yaw: 0 },
  { model: 'muscle', color: '#F59E0B', x: 6, z: 18, yaw: Math.PI },
  { model: 'taxi', color: '#FACC15', x: -24, z: 4, yaw: Math.PI / 2 },
  { model: 'cruiser', color: '#10B981', x: 4, z: -34, yaw: 0 },
  { model: 'coupe', color: '#38BDF8', x: -52, z: -20, yaw: 0 },
  { model: 'muscle', color: '#A78BFA', x: 52, z: 22, yaw: Math.PI },
  { model: 'taxi', color: '#FACC15', x: -22, z: -52, yaw: Math.PI / 2 },
  { model: 'cruiser', color: '#E2E8F0', x: 56, z: -26, yaw: 0 },
  { model: 'coupe', color: '#FB7185', x: 60, z: -56, yaw: 0 },
  { model: 'muscle', color: '#22D3EE', x: -60, z: 56, yaw: Math.PI },
];

export const MAP_PRESETS: Record<MapThemeId, WorldDefinition> = {
  budapest: {
    id: 'budapest',
    name: 'Budapest',
    subtitle: 'Duna-part, Lánchíd, Országház és pesti körutak',
    theme: 'budapest',
    plaza: { x: 0, z: 0, radius: 6.2 },
    river: {
      xMin: 16,
      xMax: 40,
      bridgeCentersZ: [-56, 0, 56],
      bridgeHalfWidth: 8.5,
    },
    streetlights: BUDAPEST_STREETLIGHTS,
    buildings: [
      // Pest / Országház & Rakpart (East of Danube x > 48)
      { id: 'bp-parl', x: 80, z: -24, width: 22, depth: 34, height: 28, bodyColor: '#E7DEC8', accentColor: '#14B8A6', kind: 'dome' },
      { id: 'bp-pest-1', x: 80, z: 26, width: 20, depth: 26, height: 20, bodyColor: '#D6B88C', accentColor: '#D97706', kind: 'historic' },
      { id: 'bp-pest-2', x: 80, z: -78, width: 22, depth: 20, height: 18, bodyColor: '#C99A73', accentColor: '#F59E0B', kind: 'historic' },
      { id: 'bp-pest-3', x: 80, z: 78, width: 22, depth: 20, height: 22, bodyColor: '#DDD0B8', accentColor: '#0D9488', kind: 'historic' },

      // Buda / Várnegyed & Bazilika (West of Danube)
      { id: 'bp-bazilika', x: -30, z: -30, width: 20, depth: 20, height: 26, bodyColor: '#E2D4BA', accentColor: '#14B8A6', kind: 'dome' },
      { id: 'bp-buda-1', x: -16, z: -18, width: 11, depth: 12, height: 16, bodyColor: '#C99E76', accentColor: '#F59E0B', kind: 'historic' },
      { id: 'bp-buda-2', x: -32, z: 28, width: 20, depth: 18, height: 19, bodyColor: '#D4B48C', accentColor: '#B45309', kind: 'historic' },
      { id: 'bp-buda-3', x: -16, z: 18, width: 10, depth: 12, height: 15, bodyColor: '#C48A69', accentColor: '#F59E0B', kind: 'historic' },
      { id: 'bp-buda-4', x: -30, z: -78, width: 24, depth: 18, height: 21, bodyColor: '#DFD2BA', accentColor: '#0D9488', kind: 'historic' },
      { id: 'bp-buda-5', x: -30, z: 78, width: 22, depth: 18, height: 18, bodyColor: '#C8A27A', accentColor: '#D97706', kind: 'historic' },
      { id: 'bp-var-1', x: -80, z: -26, width: 18, depth: 24, height: 24, bodyColor: '#E5D8C1', accentColor: '#14B8A6', kind: 'dome' },
      { id: 'bp-var-2', x: -80, z: 26, width: 18, depth: 22, height: 18, bodyColor: '#C7936B', accentColor: '#F59E0B', kind: 'historic' },
      { id: 'bp-out-1', x: -80, z: -78, width: 18, depth: 18, height: 17, bodyColor: '#D2BC9A', accentColor: '#B45309', kind: 'historic' },
      { id: 'bp-out-2', x: -80, z: 78, width: 18, depth: 18, height: 19, bodyColor: '#C89F79', accentColor: '#0D9488', kind: 'historic' },
    ],
    props: [
      { id: 'bp-t1', kind: 'tree', x: -12, z: -38, radius: 0.65 },
      { id: 'bp-t2', kind: 'tree', x: -42, z: -14, radius: 0.65 },
      { id: 'bp-t3', kind: 'tree', x: -12, z: 38, radius: 0.65 },
      { id: 'bp-t4', kind: 'tree', x: -42, z: 14, radius: 0.65 },
      { id: 'bp-t5', kind: 'tree', x: 12, z: -38, radius: 0.65 },
      { id: 'bp-t6', kind: 'tree', x: 12, z: -16, radius: 0.65 },
      { id: 'bp-t7', kind: 'tree', x: 12, z: 16, radius: 0.65 },
      { id: 'bp-t8', kind: 'tree', x: 12, z: 38, radius: 0.65 },
      { id: 'bp-t9', kind: 'tree', x: 44, z: -34, radius: 0.65 },
      { id: 'bp-t10', kind: 'tree', x: 44, z: -14, radius: 0.65 },
      { id: 'bp-t11', kind: 'tree', x: 44, z: 14, radius: 0.65 },
      { id: 'bp-t12', kind: 'tree', x: 44, z: 34, radius: 0.65 },
      { id: 'bp-t13', kind: 'tree', x: 68, z: -14, radius: 0.65 },
      { id: 'bp-t14', kind: 'tree', x: 68, z: 14, radius: 0.65 },
    ],
    vehicleSpawns: [
      { model: 'taxi', color: '#FACC15', x: -4, z: -20, yaw: 0 },
      { model: 'coupe', color: '#EF4444', x: 4, z: 20, yaw: Math.PI },
      { model: 'muscle', color: '#F59E0B', x: -24, z: 4, yaw: Math.PI / 2 },
      { model: 'cruiser', color: '#14B8A6', x: 56, z: -18, yaw: 0 },
      { model: 'taxi', color: '#FACC15', x: 56, z: 22, yaw: Math.PI },
      { model: 'coupe', color: '#38BDF8', x: -56, z: -22, yaw: 0 },
      { model: 'muscle', color: '#FB7185', x: -56, z: 24, yaw: Math.PI },
      { model: 'cruiser', color: '#E2E8F0', x: -22, z: -56, yaw: Math.PI / 2 },
      { model: 'coupe', color: '#10B981', x: 28, z: -4, yaw: Math.PI / 2 },
      { model: 'taxi', color: '#FACC15', x: 28, z: 56, yaw: -Math.PI / 2 },
    ],
  },

  downtown: {
    id: 'downtown',
    name: 'Belváros',
    subtitle: 'Üveg felhőkarcolók, helikopter-leszállók és sugárutak',
    theme: 'downtown',
    plaza: { x: 0, z: 0, radius: 6.2 },
    river: null,
    streetlights: STANDARD_STREETLIGHTS,
    buildings: [
      { id: 'dt-nw1', x: -34, z: -34, width: 16, depth: 16, height: 36, bodyColor: '#232D3F', accentColor: '#F59E0B', kind: 'modern', hasHelipad: true },
      { id: 'dt-nw2', x: -18, z: -34, width: 12, depth: 14, height: 21, bodyColor: '#2C374B', accentColor: '#38BDF8', kind: 'modern' },
      { id: 'dt-nw3', x: -32, z: -18, width: 18, depth: 12, height: 16, bodyColor: '#1E293B', accentColor: '#10B981', kind: 'modern' },
      { id: 'dt-ne1', x: 32, z: -32, width: 18, depth: 18, height: 44, bodyColor: '#1F2937', accentColor: '#38BDF8', kind: 'modern', hasHelipad: true },
      { id: 'dt-ne2', x: 18, z: -20, width: 11, depth: 14, height: 19, bodyColor: '#334155', accentColor: '#F43F5E', kind: 'modern' },
      { id: 'dt-ne3', x: 35, z: -17, width: 12, depth: 10, height: 14, bodyColor: '#283347', accentColor: '#F59E0B', kind: 'modern' },
      { id: 'dt-sw1', x: -33, z: 32, width: 17, depth: 17, height: 29, bodyColor: '#293548', accentColor: '#F43F5E', kind: 'modern' },
      { id: 'dt-sw2', x: -18, z: 20, width: 11, depth: 12, height: 15, bodyColor: '#1E293B', accentColor: '#F59E0B', kind: 'modern' },
      { id: 'dt-sw3', x: -18, z: 35, width: 11, depth: 12, height: 23, bodyColor: '#313E54', accentColor: '#A78BFA', kind: 'modern' },
      { id: 'dt-se1', x: 32, z: 33, width: 18, depth: 16, height: 34, bodyColor: '#243044', accentColor: '#10B981', kind: 'modern', hasHelipad: true },
      { id: 'dt-se2', x: 18, z: 32, width: 11, depth: 16, height: 20, bodyColor: '#2C384E', accentColor: '#F59E0B', kind: 'modern' },
      { id: 'dt-se3', x: 30, z: 18, width: 16, depth: 10, height: 15, bodyColor: '#1E293B', accentColor: '#38BDF8', kind: 'modern' },
      { id: 'dt-on1', x: -28, z: -80, width: 22, depth: 16, height: 27, bodyColor: '#222C3C', accentColor: '#38BDF8', kind: 'modern' },
      { id: 'dt-on2', x: 28, z: -80, width: 24, depth: 16, height: 38, bodyColor: '#2A3548', accentColor: '#F59E0B', kind: 'modern' },
      { id: 'dt-os1', x: -28, z: 80, width: 22, depth: 16, height: 25, bodyColor: '#253145', accentColor: '#F43F5E', kind: 'modern' },
      { id: 'dt-os2', x: 28, z: 80, width: 20, depth: 16, height: 31, bodyColor: '#1F2A3C', accentColor: '#10B981', kind: 'modern' },
      { id: 'dt-ow1', x: -80, z: -28, width: 16, depth: 22, height: 29, bodyColor: '#283448', accentColor: '#A78BFA', kind: 'modern' },
      { id: 'dt-ow2', x: -80, z: 28, width: 16, depth: 22, height: 22, bodyColor: '#202B3D', accentColor: '#F59E0B', kind: 'modern' },
      { id: 'dt-oe1', x: 80, z: -28, width: 16, depth: 24, height: 32, bodyColor: '#2B364A', accentColor: '#38BDF8', kind: 'modern' },
      { id: 'dt-oe2', x: 80, z: 28, width: 16, depth: 20, height: 26, bodyColor: '#222D40', accentColor: '#F43F5E', kind: 'modern' },
    ],
    props: [
      { id: 'dt-t1', kind: 'tree', x: -12, z: -12, radius: 0.6 },
      { id: 'dt-t2', kind: 'tree', x: 12, z: -12, radius: 0.6 },
      { id: 'dt-t3', kind: 'tree', x: -12, z: 12, radius: 0.6 },
      { id: 'dt-t4', kind: 'tree', x: 12, z: 12, radius: 0.6 },
      { id: 'dt-t5', kind: 'tree', x: -44, z: -44, radius: 0.6 },
      { id: 'dt-t6', kind: 'tree', x: 44, z: -44, radius: 0.6 },
      { id: 'dt-t7', kind: 'tree', x: -44, z: 44, radius: 0.6 },
      { id: 'dt-t8', kind: 'tree', x: 44, z: 44, radius: 0.6 },
    ],
    vehicleSpawns: DEFAULT_VEHICLE_SPAWNS,
  },

  coast: {
    id: 'coast',
    name: 'Tengerpart',
    subtitle: 'Aranyhomokos sétány, pálmafák és pasztell szállodák',
    theme: 'coast',
    plaza: { x: 0, z: 0, radius: 5.8 },
    river: null,
    streetlights: STANDARD_STREETLIGHTS,
    buildings: [
      { id: 'co-1', x: -32, z: -32, width: 18, depth: 16, height: 24, bodyColor: '#FDE68A', accentColor: '#F43F5E', kind: 'hotel', hasHelipad: true },
      { id: 'co-2', x: 32, z: -32, width: 18, depth: 16, height: 26, bodyColor: '#BAE6FD', accentColor: '#0EA5E9', kind: 'hotel' },
      { id: 'co-3', x: -32, z: 32, width: 18, depth: 16, height: 22, bodyColor: '#FBCFE8', accentColor: '#EC4899', kind: 'hotel' },
      { id: 'co-4', x: 32, z: 32, width: 18, depth: 16, height: 25, bodyColor: '#A7F3D0', accentColor: '#10B981', kind: 'hotel', hasHelipad: true },
      { id: 'co-5', x: -16, z: -18, width: 11, depth: 11, height: 12, bodyColor: '#FEF3C7', accentColor: '#F59E0B', kind: 'hotel' },
      { id: 'co-6', x: 16, z: 18, width: 11, depth: 11, height: 13, bodyColor: '#E0F2FE', accentColor: '#0284C7', kind: 'hotel' },
      { id: 'co-7', x: -28, z: -80, width: 22, depth: 14, height: 18, bodyColor: '#FECDD3', accentColor: '#FB7185', kind: 'hotel' },
      { id: 'co-8', x: 28, z: -80, width: 22, depth: 14, height: 20, bodyColor: '#DDD6FE', accentColor: '#8B5CF6', kind: 'hotel' },
      { id: 'co-9', x: -28, z: 80, width: 22, depth: 14, height: 16, bodyColor: '#FEF08A', accentColor: '#EAB308', kind: 'hotel' },
      { id: 'co-10', x: 28, z: 80, width: 22, depth: 14, height: 19, bodyColor: '#BAE6FD', accentColor: '#38BDF8', kind: 'hotel' },
      { id: 'co-11', x: -80, z: -26, width: 14, depth: 22, height: 18, bodyColor: '#FDE68A', accentColor: '#F97316', kind: 'hotel' },
      { id: 'co-12', x: 80, z: 26, width: 14, depth: 22, height: 21, bodyColor: '#A7F3D0', accentColor: '#059669', kind: 'hotel' },
    ],
    props: [
      { id: 'co-p1', kind: 'palm', x: -13, z: 15, radius: 0.48 },
      { id: 'co-p2', kind: 'palm', x: -18, z: 36, radius: 0.48 },
      { id: 'co-p3', kind: 'palm', x: 14, z: -16, radius: 0.48 },
      { id: 'co-p4', kind: 'palm', x: 22, z: -42, radius: 0.48 },
      { id: 'co-p5', kind: 'palm', x: -42, z: -15, radius: 0.48 },
      { id: 'co-p6', kind: 'palm', x: 42, z: 15, radius: 0.48 },
      { id: 'co-p7', kind: 'palm', x: -80, z: 24, radius: 0.48 },
      { id: 'co-p8', kind: 'palm', x: -86, z: 36, radius: 0.48 },
      { id: 'co-p9', kind: 'palm', x: 80, z: -24, radius: 0.48 },
      { id: 'co-p10', kind: 'palm', x: 86, z: -36, radius: 0.48 },
      { id: 'co-p11', kind: 'palm', x: -96, z: -92, radius: 0.48 },
      { id: 'co-p12', kind: 'palm', x: 96, z: -92, radius: 0.48 },
      { id: 'co-p13', kind: 'palm', x: -96, z: 92, radius: 0.48 },
      { id: 'co-p14', kind: 'palm', x: 96, z: 92, radius: 0.48 },
      { id: 'co-p15', kind: 'palm', x: 0, z: -94, radius: 0.48 },
      { id: 'co-p16', kind: 'palm', x: 0, z: 94, radius: 0.48 },
    ],
    vehicleSpawns: [
      { model: 'coupe', color: '#F43F5E', x: -6, z: -18, yaw: 0 },
      { model: 'muscle', color: '#FACC15', x: 6, z: 18, yaw: Math.PI },
      { model: 'coupe', color: '#38BDF8', x: -24, z: 4, yaw: Math.PI / 2 },
      { model: 'taxi', color: '#F59E0B', x: 24, z: -4, yaw: -Math.PI / 2 },
      { model: 'muscle', color: '#34D399', x: -52, z: -20, yaw: 0 },
      { model: 'coupe', color: '#F472B6', x: 52, z: 22, yaw: Math.PI },
      { model: 'cruiser', color: '#F8FAFC', x: -22, z: -52, yaw: Math.PI / 2 },
      { model: 'coupe', color: '#22D3EE', x: 22, z: 52, yaw: -Math.PI / 2 },
    ],
  },

  harbor: {
    id: 'harbor',
    name: 'Kikötő',
    subtitle: 'Konténerterminál, raktárcsarnokok és rakodódaruk',
    theme: 'harbor',
    plaza: { x: 0, z: 0, radius: 5.2 },
    river: null,
    streetlights: STANDARD_STREETLIGHTS,
    buildings: [
      { id: 'hb-1', x: -30, z: -30, width: 22, depth: 16, height: 13, bodyColor: '#475569', accentColor: '#F59E0B', kind: 'warehouse' },
      { id: 'hb-2', x: 30, z: -30, width: 22, depth: 16, height: 14, bodyColor: '#334155', accentColor: '#38BDF8', kind: 'warehouse' },
      { id: 'hb-3', x: -30, z: 30, width: 20, depth: 18, height: 12, bodyColor: '#3F4A59', accentColor: '#EF4444', kind: 'warehouse' },
      { id: 'hb-4', x: 30, z: 30, width: 20, depth: 16, height: 15, bodyColor: '#2E3A4B', accentColor: '#10B981', kind: 'warehouse' },
      { id: 'hb-5', x: -80, z: -28, width: 16, depth: 26, height: 14, bodyColor: '#3B4252', accentColor: '#F59E0B', kind: 'warehouse' },
      { id: 'hb-6', x: 80, z: -28, width: 16, depth: 26, height: 14, bodyColor: '#434C5E', accentColor: '#38BDF8', kind: 'warehouse' },
      { id: 'hb-7', x: -80, z: 28, width: 16, depth: 24, height: 13, bodyColor: '#2E3440', accentColor: '#F43F5E', kind: 'warehouse' },
      { id: 'hb-8', x: 80, z: 28, width: 16, depth: 24, height: 13, bodyColor: '#334155', accentColor: '#10B981', kind: 'warehouse' },
      { id: 'hb-9', x: -28, z: -80, width: 24, depth: 14, height: 12, bodyColor: '#475569', accentColor: '#F59E0B', kind: 'warehouse' },
      { id: 'hb-10', x: 28, z: 80, width: 24, depth: 14, height: 12, bodyColor: '#334155', accentColor: '#38BDF8', kind: 'warehouse' },
    ],
    props: [
      { id: 'hb-c1', kind: 'container', x: -16, z: -15, radius: 2.2, color: '#DC2626', rotation: 0 },
      { id: 'hb-c2', kind: 'container', x: -22, z: -15, radius: 2.2, color: '#2563EB', rotation: 0 },
      { id: 'hb-c3', kind: 'container', x: 16, z: -15, radius: 2.2, color: '#D97706', rotation: Math.PI / 2 },
      { id: 'hb-c4', kind: 'container', x: 24, z: -15, radius: 2.2, color: '#059669', rotation: 0 },
      { id: 'hb-c5', kind: 'container', x: -16, z: 16, radius: 2.2, color: '#0284C7', rotation: Math.PI / 2 },
      { id: 'hb-c6', kind: 'container', x: 16, z: 16, radius: 2.2, color: '#EA580C', rotation: 0 },
      { id: 'hb-c7', kind: 'container', x: 28, z: -80, radius: 2.2, color: '#DC2626', rotation: 0 },
      { id: 'hb-c8', kind: 'container', x: 36, z: -80, radius: 2.2, color: '#F59E0B', rotation: 0 },
      { id: 'hb-c9', kind: 'container', x: -28, z: 80, radius: 2.2, color: '#0D9488', rotation: 0 },
      { id: 'hb-c10', kind: 'container', x: -36, z: 80, radius: 2.2, color: '#2563EB', rotation: 0 },
    ],
    vehicleSpawns: [
      { model: 'muscle', color: '#F59E0B', x: -6, z: -18, yaw: 0 },
      { model: 'cruiser', color: '#38BDF8', x: 6, z: 18, yaw: Math.PI },
      { model: 'muscle', color: '#EF4444', x: -24, z: 4, yaw: Math.PI / 2 },
      { model: 'cruiser', color: '#10B981', x: 24, z: -4, yaw: -Math.PI / 2 },
      { model: 'coupe', color: '#FACC15', x: -52, z: -20, yaw: 0 },
      { model: 'muscle', color: '#E2E8F0', x: 52, z: 22, yaw: Math.PI },
      { model: 'cruiser', color: '#FB7185', x: -22, z: -52, yaw: Math.PI / 2 },
      { model: 'coupe', color: '#22D3EE', x: 22, z: 52, yaw: -Math.PI / 2 },
    ],
  },
};

export const MAP_PRESET_LIST: WorldDefinition[] = [
  MAP_PRESETS.budapest,
  MAP_PRESETS.downtown,
  MAP_PRESETS.coast,
  MAP_PRESETS.harbor,
];

const VALID_THEMES: MapThemeId[] = ['budapest', 'downtown', 'coast', 'harbor'];
const VALID_BUILDING_KINDS: BuildingKind[] = ['modern', 'historic', 'dome', 'hotel', 'warehouse'];
const VALID_PROP_KINDS: WorldPropKind[] = ['tree', 'palm', 'container', 'fountain', 'obelisk'];
const VALID_VEHICLES: VehicleModel[] = ['coupe', 'muscle', 'taxi', 'cruiser'];
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function sanitizeHex(raw: unknown, fallback: string): string {
  if (typeof raw === 'string' && HEX_COLOR_RE.test(raw)) return raw;
  return fallback;
}

export function sanitizeWorldDefinition(
  raw: unknown,
  fallbackTheme: MapThemeId = 'budapest'
): WorldDefinition {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<WorldDefinition>;
  const theme: MapThemeId = VALID_THEMES.includes(obj.theme as MapThemeId)
    ? (obj.theme as MapThemeId)
    : fallbackTheme;
  const presetBase = MAP_PRESETS[theme];

  const cleanName =
    typeof obj.name === 'string'
      ? obj.name.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 28)
      : '';
  const name = cleanName.length >= 2 ? cleanName : 'Egyedi Világ';

  const cleanId =
    typeof obj.id === 'string'
      ? obj.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)
      : '';

  const limit = WORLD_HALF_EXTENT - 10;

  const buildings: CityBuilding[] = Array.isArray(obj.buildings)
    ? obj.buildings.slice(0, 36).map((b, idx) => {
        const w = Math.max(8, Math.min(28, Number(b?.width) || 14));
        const d = Math.max(8, Math.min(28, Number(b?.depth) || 14));
        const h = Math.max(8, Math.min(48, Number(b?.height) || 20));
        const x = Math.max(-limit, Math.min(limit, Number(b?.x) || 0));
        const z = Math.max(-limit, Math.min(limit, Number(b?.z) || 0));
        const kind: BuildingKind = VALID_BUILDING_KINDS.includes(b?.kind as BuildingKind)
          ? (b.kind as BuildingKind)
          : theme === 'budapest'
            ? 'historic'
            : theme === 'coast'
              ? 'hotel'
              : theme === 'harbor'
                ? 'warehouse'
                : 'modern';
        return {
          id: typeof b?.id === 'string' ? b.id.slice(0, 24) : `cb_${idx}`,
          x: Math.round(x * 10) / 10,
          z: Math.round(z * 10) / 10,
          width: Math.round(w * 10) / 10,
          depth: Math.round(d * 10) / 10,
          height: Math.round(h * 10) / 10,
          bodyColor: sanitizeHex(b?.bodyColor, presetBase.buildings[0]?.bodyColor || '#232D3F'),
          accentColor: sanitizeHex(b?.accentColor, '#F59E0B'),
          kind,
          hasHelipad: Boolean(b?.hasHelipad),
        };
      })
    : [];

  const props: WorldProp[] = Array.isArray(obj.props)
    ? obj.props.slice(0, 64).map((p, idx) => {
        const kind: WorldPropKind = VALID_PROP_KINDS.includes(p?.kind as WorldPropKind)
          ? (p.kind as WorldPropKind)
          : 'tree';
        const defaultRadius =
          kind === 'container' ? 2.2 : kind === 'fountain' || kind === 'obelisk' ? 4.2 : 0.6;
        const radius = Math.max(0.35, Math.min(5.0, Number(p?.radius) || defaultRadius));
        const x = Math.max(-limit, Math.min(limit, Number(p?.x) || 0));
        const z = Math.max(-limit, Math.min(limit, Number(p?.z) || 0));
        return {
          id: typeof p?.id === 'string' ? p.id.slice(0, 24) : `cp_${idx}`,
          kind,
          x: Math.round(x * 10) / 10,
          z: Math.round(z * 10) / 10,
          radius: Math.round(radius * 100) / 100,
          color: p?.color ? sanitizeHex(p.color, '#F59E0B') : undefined,
          rotation: Number.isFinite(Number(p?.rotation)) ? Number(p.rotation) : 0,
        };
      })
    : [];

  let plaza: { x: number; z: number; radius: number } | null = null;
  if (obj.plaza && typeof obj.plaza === 'object') {
    plaza = {
      x: Math.max(-limit, Math.min(limit, Number(obj.plaza.x) || 0)),
      z: Math.max(-limit, Math.min(limit, Number(obj.plaza.z) || 0)),
      radius: Math.max(3.5, Math.min(8.5, Number(obj.plaza.radius) || 6.0)),
    };
  }

  const river =
    obj.river && typeof obj.river === 'object'
      ? {
          xMin: 16,
          xMax: 40,
          bridgeCentersZ: [-56, 0, 56],
          bridgeHalfWidth: 8.5,
        }
      : theme === 'budapest' && obj.river !== null
        ? presetBase.river ?? null
        : null;

  const rawSpawns = Array.isArray(obj.vehicleSpawns) ? obj.vehicleSpawns.slice(0, 12) : [];
  const vehicleSpawns: WorldVehicleSpawn[] =
    rawSpawns.length >= 2
      ? rawSpawns.map((s, idx) => ({
          model: VALID_VEHICLES.includes(s?.model as VehicleModel)
            ? (s.model as VehicleModel)
            : DEFAULT_VEHICLE_SPAWNS[idx % DEFAULT_VEHICLE_SPAWNS.length].model,
          color: sanitizeHex(s?.color, '#F59E0B'),
          x: Math.max(-limit, Math.min(limit, Number(s?.x) || 0)),
          z: Math.max(-limit, Math.min(limit, Number(s?.z) || 0)),
          yaw: Number.isFinite(Number(s?.yaw)) ? Number(s.yaw) : 0,
        }))
      : presetBase.vehicleSpawns;

  return {
    id: cleanId || `custom_${Date.now()}`,
    name,
    subtitle:
      typeof obj.subtitle === 'string' && obj.subtitle.trim().length > 0
        ? obj.subtitle.trim().slice(0, 48)
        : `Egyedi ${presetBase.name} világ`,
    theme,
    isCustom: true,
    buildings,
    props,
    plaza,
    river,
    streetlights: river ? BUDAPEST_STREETLIGHTS : STANDARD_STREETLIGHTS,
    vehicleSpawns,
  };
}
