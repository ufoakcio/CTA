import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Car,
  Check,
  Eraser,
  Landmark,
  Package,
  Palette,
  Play,
  Save,
  Shuffle,
  Trash2,
  Trees,
  Waves,
  X,
} from 'lucide-react';
import {
  ROAD_CENTERS,
  ROAD_WIDTH,
  WORLD_HALF_EXTENT,
} from '../shared/gameTypes.ts';
import type {
  BuildingKind,
  CityBuilding,
  MapThemeId,
  VehicleModel,
  WorldDefinition,
  WorldProp,
  WorldVehicleSpawn,
} from '../shared/gameTypes.ts';
import {
  DEFAULT_VEHICLE_SPAWNS,
  MAP_PRESETS,
  sanitizeWorldDefinition,
} from '../shared/mapPresets.ts';
import { FitViewportBox } from './FitViewportBox.tsx';

interface WorldBuilderModalProps {
  initialWorld?: WorldDefinition | null;
  onClose: () => void;
  onPreviewWorldChange?: (world: WorldDefinition) => void;
  onSaveWorld: (world: WorldDefinition) => Promise<WorldDefinition>;
  onLaunchWithWorld: (world: WorldDefinition) => void;
}

type ToolKind = 'building' | 'dome' | 'foliage' | 'container' | 'plaza' | 'car' | 'erase';

const THEME_OPTIONS: { id: MapThemeId; label: string; badge: string }[] = [
  { id: 'budapest', label: 'Budapest', badge: 'Duna & Paloták' },
  { id: 'downtown', label: 'Belváros', badge: 'Tornyok' },
  { id: 'coast', label: 'Tengerpart', badge: 'Pálmás part' },
  { id: 'harbor', label: 'Kikötő', badge: 'Konténerek' },
];

const THEME_PALETTES: Record<MapThemeId, { bodies: string[]; accents: string[] }> = {
  budapest: {
    bodies: ['#E7DEC8', '#D6B88C', '#C99A73', '#DDD0B8'],
    accents: ['#14B8A6', '#D97706', '#0D9488', '#F59E0B'],
  },
  downtown: {
    bodies: ['#232D3F', '#1F2937', '#2C384E', '#334155'],
    accents: ['#38BDF8', '#F59E0B', '#10B981', '#F43F5E'],
  },
  coast: {
    bodies: ['#FDE68A', '#BAE6FD', '#FBCFE8', '#A7F3D0'],
    accents: ['#F43F5E', '#0EA5E9', '#EC4899', '#10B981'],
  },
  harbor: {
    bodies: ['#475569', '#334155', '#3F4A59', '#2E3A4B'],
    accents: ['#F59E0B', '#38BDF8', '#EF4444', '#10B981'],
  },
};

const CONTAINER_COLORS = ['#DC2626', '#2563EB', '#D97706', '#059669', '#0284C7', '#EA580C'];
const VEHICLE_COLORS = ['#FACC15', '#EF4444', '#38BDF8', '#10B981', '#F59E0B', '#A78BFA'];
const VEHICLE_MODELS: VehicleModel[] = ['coupe', 'muscle', 'taxi', 'cruiser'];

const CANVAS_SIZE = 432;
const SCALE = CANVAS_SIZE / (WORLD_HALF_EXTENT * 2); // 2px = 1m

function worldToCanvas(wx: number, wz: number): [number, number] {
  return [(wx + WORLD_HALF_EXTENT) * SCALE, (wz + WORLD_HALF_EXTENT) * SCALE];
}

function canvasToWorld(cx: number, cz: number, snapStep = 4): { x: number; z: number } {
  const rawX = cx / SCALE - WORLD_HALF_EXTENT;
  const rawZ = cz / SCALE - WORLD_HALF_EXTENT;
  return {
    x: Math.round(rawX / snapStep) * snapStep,
    z: Math.round(rawZ / snapStep) * snapStep,
  };
}

function defaultBuildingKindForTheme(theme: MapThemeId): BuildingKind {
  if (theme === 'budapest') return 'historic';
  if (theme === 'coast') return 'hotel';
  if (theme === 'harbor') return 'warehouse';
  return 'modern';
}

function isInRiverWater(x: number, z: number, pad: number, hasRiver: boolean): boolean {
  if (!hasRiver) return false;
  return x >= 16 - pad && x <= 40 + pad;
}

function isOnRoad(x: number, z: number, pad: number): boolean {
  const halfRoad = ROAD_WIDTH / 2;
  for (const rc of ROAD_CENTERS) {
    if (Math.abs(x - rc) < halfRoad + pad || Math.abs(z - rc) < halfRoad + pad) {
      return true;
    }
  }
  return false;
}

function canPlaceAt(
  world: WorldDefinition,
  tool: ToolKind,
  x: number,
  z: number
): boolean {
  const limit = WORLD_HALF_EXTENT - 10;
  if (Math.abs(x) > limit || Math.abs(z) > limit) return false;
  const hasRiver = Boolean(world.river);

  if (tool === 'car') {
    if (hasRiver && x >= 15 && x <= 41) {
      const onBridge = ROAD_CENTERS.some((bz) => Math.abs(z - bz) < 6.5);
      if (!onBridge) return false;
    }
    for (const b of world.buildings) {
      if (Math.abs(x - b.x) < b.width / 2 + 2.6 && Math.abs(z - b.z) < b.depth / 2 + 2.6) {
        return false;
      }
    }
    if (world.plaza && Math.hypot(x - world.plaza.x, z - world.plaza.z) < world.plaza.radius + 2.5) {
      return false;
    }
    return true;
  }

  if (tool === 'plaza') {
    if (isInRiverWater(x, z, 6.5, hasRiver)) return false;
    for (const b of world.buildings) {
      if (Math.abs(x - b.x) < b.width / 2 + 6 && Math.abs(z - b.z) < b.depth / 2 + 6) {
        return false;
      }
    }
    return true;
  }

  if (tool === 'foliage') {
    if (isInRiverWater(x, z, 1.8, hasRiver)) return false;
    if (isOnRoad(x, z, 0.8)) return false;
    for (const b of world.buildings) {
      if (Math.abs(x - b.x) < b.width / 2 + 1.5 && Math.abs(z - b.z) < b.depth / 2 + 1.5) {
        return false;
      }
    }
    if (world.plaza && Math.hypot(x - world.plaza.x, z - world.plaza.z) < world.plaza.radius + 1.5) {
      return false;
    }
    return true;
  }

  const halfSize = tool === 'dome' ? 9 : tool === 'building' ? 7 : 3;
  if (isInRiverWater(x, z, halfSize + 1.5, hasRiver)) return false;
  if (isOnRoad(x, z, halfSize + 1.2)) return false;

  for (const b of world.buildings) {
    if (
      Math.abs(x - b.x) < b.width / 2 + halfSize + 1.5 &&
      Math.abs(z - b.z) < b.depth / 2 + halfSize + 1.5
    ) {
      return false;
    }
  }
  if (world.plaza && Math.hypot(x - world.plaza.x, z - world.plaza.z) < world.plaza.radius + halfSize + 1) {
    return false;
  }
  return true;
}

function generateProceduralWorld(baseTheme: MapThemeId, currentName: string, id: string): WorldDefinition {
  const palette = THEME_PALETTES[baseTheme];
  const hasRiver = baseTheme === 'budapest';
  const buildings: CityBuilding[] = [];
  const props: WorldProp[] = [];

  const candidateCenters: { x: number; z: number; w: number; d: number }[] = [
    { x: -30, z: -30, w: 18, d: 18 },
    { x: -30, z: 30, w: 18, d: 18 },
    { x: -80, z: -28, w: 18, d: 22 },
    { x: -80, z: 28, w: 18, d: 22 },
    { x: -28, z: -80, w: 20, d: 16 },
    { x: -28, z: 80, w: 20, d: 16 },
    { x: -80, z: -80, w: 18, d: 18 },
    { x: -80, z: 80, w: 18, d: 18 },
    { x: 80, z: -28, w: 18, d: 24 },
    { x: 80, z: 28, w: 18, d: 24 },
    { x: 80, z: -80, w: 18, d: 18 },
    { x: 80, z: 80, w: 18, d: 18 },
    ...(hasRiver
      ? []
      : [
          { x: 30, z: -30, w: 18, d: 18 },
          { x: 30, z: 30, w: 18, d: 18 },
          { x: 28, z: -80, w: 20, d: 16 },
          { x: 28, z: 80, w: 20, d: 16 },
        ]),
  ];

  candidateCenters.forEach((slot, idx) => {
    if (Math.random() < 0.15) return;
    const isDome = baseTheme === 'budapest' && idx % 5 === 0;
    const bodyColor = palette.bodies[idx % palette.bodies.length];
    const accentColor = palette.accents[(idx + 1) % palette.accents.length];
    buildings.push({
      id: `gen_b_${idx}`,
      x: slot.x + (Math.random() - 0.5) * 4,
      z: slot.z + (Math.random() - 0.5) * 4,
      width: Math.round(slot.w - 2 + Math.random() * 4),
      depth: Math.round(slot.d - 2 + Math.random() * 4),
      height:
        baseTheme === 'harbor'
          ? 12 + Math.round(Math.random() * 5)
          : 17 + Math.round(Math.random() * 20),
      bodyColor,
      accentColor,
      kind: isDome ? 'dome' : defaultBuildingKindForTheme(baseTheme),
      hasHelipad: baseTheme === 'downtown' && idx % 4 === 0,
    });
  });

  const foliageSpots = [
    { x: -12, z: -14 },
    { x: 12, z: -14 },
    { x: -12, z: 14 },
    { x: 12, z: 14 },
    { x: -42, z: -14 },
    { x: -42, z: 14 },
    { x: 44, z: -14 },
    { x: 44, z: 14 },
    { x: -14, z: -42 },
    { x: -14, z: 42 },
    { x: 66, z: -14 },
    { x: 66, z: 14 },
  ];
  foliageSpots.forEach((pt, idx) => {
    if (baseTheme === 'harbor' && idx % 2 === 0) {
      props.push({
        id: `gen_c_${idx}`,
        kind: 'container',
        x: pt.x + (pt.x > 0 ? 4 : -4),
        z: pt.z,
        radius: 2.2,
        color: CONTAINER_COLORS[idx % CONTAINER_COLORS.length],
        rotation: idx % 4 === 0 ? Math.PI / 2 : 0,
      });
    } else {
      props.push({
        id: `gen_p_${idx}`,
        kind: baseTheme === 'coast' ? 'palm' : 'tree',
        x: pt.x,
        z: pt.z,
        radius: 0.6,
      });
    }
  });

  return sanitizeWorldDefinition(
    {
      id,
      name: currentName,
      theme: baseTheme,
      isCustom: true,
      plaza: { x: 0, z: 0, radius: 5.8 },
      river: hasRiver ? MAP_PRESETS.budapest.river : null,
      buildings,
      props,
      vehicleSpawns: MAP_PRESETS[baseTheme].vehicleSpawns,
    },
    baseTheme
  );
}

export function WorldBuilderModal({
  initialWorld,
  onClose,
  onPreviewWorldChange,
  onSaveWorld,
  onLaunchWithWorld,
}: WorldBuilderModalProps) {
  const [draft, setDraft] = useState<WorldDefinition>(() => {
    if (initialWorld) {
      return sanitizeWorldDefinition(
        {
          ...initialWorld,
          buildings: initialWorld.buildings.map((b) => ({ ...b })),
          props: initialWorld.props.map((p) => ({ ...p })),
          vehicleSpawns: initialWorld.vehicleSpawns.map((v) => ({ ...v })),
        },
        initialWorld.theme
      );
    }
    const base = MAP_PRESETS.budapest;
    return sanitizeWorldDefinition(
      {
        ...base,
        id: `world_${Date.now().toString(36)}`,
        name: 'Saját Budapest',
        isCustom: true,
      },
      'budapest'
    );
  });

  const [tool, setTool] = useState<ToolKind>('building');
  const [hoverWorld, setHoverWorld] = useState<{ x: number; z: number } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paintingRef = useRef(false);
  const rightEraseRef = useRef(false);

  // Sync live 3D background preview behind modal whenever draft updates
  useEffect(() => {
    onPreviewWorldChange?.(draft);
  }, [draft, onPreviewWorldChange]);

  const handleThemeSwitch = (theme: MapThemeId) => {
    setDraft((prev) => ({
      ...prev,
      theme,
      river: theme === 'budapest' ? MAP_PRESETS.budapest.river : prev.river,
      buildings: prev.buildings.map((b) => ({
        ...b,
        kind: b.kind === 'dome' ? 'dome' : defaultBuildingKindForTheme(theme),
      })),
      props: prev.props.map((p) =>
        p.kind === 'tree' || p.kind === 'palm'
          ? { ...p, kind: theme === 'coast' ? 'palm' : 'tree' }
          : p
      ),
    }));
  };

  const applyToolAt = useCallback(
    (wx: number, wz: number, forceErase = false) => {
      const effectiveTool: ToolKind = forceErase ? 'erase' : tool;

      setDraft((prev) => {
        if (effectiveTool === 'erase') {
          const filteredBuildings = prev.buildings.filter(
            (b) => Math.abs(wx - b.x) > b.width / 2 + 1.5 || Math.abs(wz - b.z) > b.depth / 2 + 1.5
          );
          const filteredProps = prev.props.filter(
            (p) => Math.hypot(wx - p.x, wz - p.z) > Math.max(2.8, p.radius + 1.6)
          );
          const filteredSpawns =
            prev.vehicleSpawns.length > 2
              ? prev.vehicleSpawns.filter((s) => Math.hypot(wx - s.x, wz - s.z) > 4.2)
              : prev.vehicleSpawns;
          const keepPlaza =
            prev.plaza && Math.hypot(wx - prev.plaza.x, wz - prev.plaza.z) <= prev.plaza.radius + 1.5
              ? null
              : prev.plaza;

          return {
            ...prev,
            buildings: filteredBuildings,
            props: filteredProps,
            vehicleSpawns: filteredSpawns,
            plaza: keepPlaza,
          };
        }

        if (!canPlaceAt(prev, effectiveTool, wx, wz)) return prev;

        if (effectiveTool === 'building' || effectiveTool === 'dome') {
          if (prev.buildings.length >= 36) return prev;
          const pal = THEME_PALETTES[prev.theme];
          const idx = prev.buildings.length;
          const isDome = effectiveTool === 'dome';
          const newB: CityBuilding = {
            id: `b_${Date.now().toString(36)}_${idx}`,
            x: wx,
            z: wz,
            width: isDome ? 18 : 14,
            depth: isDome ? 18 : 14,
            height: isDome ? 26 : prev.theme === 'harbor' ? 13 : 20 + (idx % 4) * 4,
            bodyColor: pal.bodies[idx % pal.bodies.length],
            accentColor: pal.accents[idx % pal.accents.length],
            kind: isDome ? 'dome' : defaultBuildingKindForTheme(prev.theme),
            hasHelipad: prev.theme === 'downtown' && idx % 3 === 0,
          };
          return { ...prev, buildings: [...prev.buildings, newB] };
        }

        if (effectiveTool === 'foliage') {
          if (prev.props.length >= 64) return prev;
          if (prev.props.some((p) => Math.hypot(p.x - wx, p.z - wz) < 3.8)) return prev;
          const newP: WorldProp = {
            id: `p_${Date.now().toString(36)}_${prev.props.length}`,
            kind: prev.theme === 'coast' ? 'palm' : 'tree',
            x: wx,
            z: wz,
            radius: 0.6,
          };
          return { ...prev, props: [...prev.props, newP] };
        }

        if (effectiveTool === 'container') {
          if (prev.props.length >= 64) return prev;
          if (prev.props.some((p) => Math.hypot(p.x - wx, p.z - wz) < 5.0)) return prev;
          const idx = prev.props.length;
          const newP: WorldProp = {
            id: `c_${Date.now().toString(36)}_${idx}`,
            kind: 'container',
            x: wx,
            z: wz,
            radius: 2.2,
            color: CONTAINER_COLORS[idx % CONTAINER_COLORS.length],
            rotation: idx % 2 === 0 ? 0 : Math.PI / 2,
          };
          return { ...prev, props: [...prev.props, newP] };
        }

        if (effectiveTool === 'plaza') {
          return { ...prev, plaza: { x: wx, z: wz, radius: 5.8 } };
        }

        if (effectiveTool === 'car') {
          if (prev.vehicleSpawns.length >= 12) return prev;
          if (prev.vehicleSpawns.some((v) => Math.hypot(v.x - wx, v.z - wz) < 5.5)) return prev;
          const idx = prev.vehicleSpawns.length;
          const newCar: WorldVehicleSpawn = {
            model: VEHICLE_MODELS[idx % VEHICLE_MODELS.length],
            color: VEHICLE_COLORS[idx % VEHICLE_COLORS.length],
            x: wx,
            z: wz,
            yaw: Math.abs(wx) > Math.abs(wz) ? Math.PI / 2 : 0,
          };
          return { ...prev, vehicleSpawns: [...prev.vehicleSpawns, newCar] };
        }

        return prev;
      });
    },
    [tool]
  );

  // Render interactive 2D city grid canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const groundBg =
      draft.theme === 'coast'
        ? '#8D7B57'
        : draft.theme === 'harbor'
          ? '#273140'
          : draft.theme === 'budapest'
            ? '#333C4A'
            : '#1C2636';

    ctx.fillStyle = groundBg;
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    // Grid lines (every 12m)
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let m = -WORLD_HALF_EXTENT; m <= WORLD_HALF_EXTENT; m += 12) {
      const p = (m + WORLD_HALF_EXTENT) * SCALE;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, CANVAS_SIZE);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(CANVAS_SIZE, p);
      ctx.stroke();
    }

    // Roads
    ctx.fillStyle = '#141B29';
    ROAD_CENTERS.forEach((rc) => {
      const start = (rc - ROAD_WIDTH / 2 + WORLD_HALF_EXTENT) * SCALE;
      const w = ROAD_WIDTH * SCALE;
      ctx.fillRect(start, 0, w, CANVAS_SIZE);
      ctx.fillRect(0, start, CANVAS_SIZE, w);
    });

    // Danube river channel & 3 bridges
    if (draft.river) {
      const rx1 = (draft.river.xMin + WORLD_HALF_EXTENT) * SCALE;
      const rx2 = (draft.river.xMax + WORLD_HALF_EXTENT) * SCALE;
      ctx.fillStyle = '#0B5A7A';
      ctx.fillRect(rx1, 0, rx2 - rx1, CANVAS_SIZE);

      draft.river.bridgeCentersZ.forEach((bz) => {
        const bz1 = (bz - draft.river!.bridgeHalfWidth + WORLD_HALF_EXTENT) * SCALE;
        const bh = draft.river!.bridgeHalfWidth * 2 * SCALE;
        ctx.fillStyle = bz === 0 ? '#CBD5E1' : '#64748B';
        ctx.fillRect(rx1 - 2, bz1, rx2 - rx1 + 4, bh);
        ctx.fillStyle = '#1E293B';
        ctx.fillRect(rx1 - 2, bz1 + 3, rx2 - rx1 + 4, bh - 6);
      });
    }

    // Road centerlines
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.35)';
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ROAD_CENTERS.forEach((rc) => {
      const p = (rc + WORLD_HALF_EXTENT) * SCALE;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, CANVAS_SIZE);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(CANVAS_SIZE, p);
      ctx.stroke();
    });
    ctx.setLineDash([]);

    // Plaza
    if (draft.plaza) {
      const [px, pz] = worldToCanvas(draft.plaza.x, draft.plaza.z);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, pz, draft.plaza.radius * SCALE, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Buildings
    draft.buildings.forEach((b) => {
      const [bx, bz] = worldToCanvas(b.x, b.z);
      const bw = b.width * SCALE;
      const bd = b.depth * SCALE;
      ctx.fillStyle = b.bodyColor;
      ctx.strokeStyle = b.accentColor;
      ctx.lineWidth = 2;
      ctx.fillRect(bx - bw / 2, bz - bd / 2, bw, bd);
      ctx.strokeRect(bx - bw / 2, bz - bd / 2, bw, bd);

      if (b.kind === 'dome') {
        ctx.fillStyle = b.accentColor;
        ctx.beginPath();
        ctx.arc(bx, bz, Math.min(bw, bd) * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    // Props
    draft.props.forEach((p) => {
      const [px, pz] = worldToCanvas(p.x, p.z);
      if (p.kind === 'container') {
        ctx.save();
        ctx.translate(px, pz);
        ctx.rotate(-(p.rotation || 0));
        ctx.fillStyle = p.color || '#DC2626';
        ctx.fillRect(-5.2 * SCALE * 0.5, -2.4 * SCALE * 0.5, 5.2 * SCALE, 2.4 * SCALE);
        ctx.restore();
      } else {
        ctx.fillStyle = p.kind === 'palm' ? '#22C55E' : '#16A34A';
        ctx.beginPath();
        ctx.arc(px, pz, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    // Vehicle spawns
    draft.vehicleSpawns.forEach((v) => {
      const [vx, vz] = worldToCanvas(v.x, v.z);
      ctx.fillStyle = v.color;
      ctx.strokeStyle = '#0B1120';
      ctx.lineWidth = 1.5;
      ctx.fillRect(vx - 3.5, vz - 3.5, 7, 7);
      ctx.strokeRect(vx - 3.5, vz - 3.5, 7, 7);
    });

    // Hover Cursor Preview
    if (hoverWorld) {
      const [hx, hz] = worldToCanvas(hoverWorld.x, hoverWorld.z);
      const valid = tool === 'erase' || canPlaceAt(draft, tool, hoverWorld.x, hoverWorld.z);
      ctx.strokeStyle = tool === 'erase' ? '#FB7185' : valid ? '#34D399' : '#F43F5E';
      ctx.fillStyle =
        tool === 'erase'
          ? 'rgba(251, 113, 133, 0.2)'
          : valid
            ? 'rgba(52, 211, 153, 0.25)'
            : 'rgba(244, 63, 94, 0.25)';
      ctx.lineWidth = 2;

      if (tool === 'building' || tool === 'dome') {
        const size = (tool === 'dome' ? 18 : 14) * SCALE;
        ctx.fillRect(hx - size / 2, hz - size / 2, size, size);
        ctx.strokeRect(hx - size / 2, hz - size / 2, size, size);
      } else if (tool === 'plaza') {
        ctx.beginPath();
        ctx.arc(hx, hz, 5.8 * SCALE, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (tool === 'container') {
        ctx.fillRect(hx - 5.2, hz - 2.4, 10.4, 4.8);
        ctx.strokeRect(hx - 5.2, hz - 2.4, 10.4, 4.8);
      } else {
        ctx.beginPath();
        ctx.arc(hx, hz, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }, [draft, hoverWorld, tool]);

  const pointerPosToWorld = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * CANVAS_SIZE;
    const cz = ((e.clientY - rect.top) / rect.height) * CANVAS_SIZE;
    return canvasToWorld(cx, cz, tool === 'foliage' || tool === 'car' ? 2 : 4);
  };

  const normalizedDraft = useMemo(
    () =>
      sanitizeWorldDefinition(
        {
          ...draft,
          name: draft.name.trim() || 'Egyedi Világ',
          isCustom: true,
        },
        draft.theme
      ),
    [draft]
  );

  const handleSaveOnly = async () => {
    if (draft.name.trim().length < 2) {
      setErrorMessage('A világ neve legalább 2 karakter legyen.');
      return;
    }
    setIsSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const saved = await onSaveWorld(normalizedDraft);
      setDraft(saved);
      setStatusMessage('Világ elmentve a fiókodba!');
    } catch {
      setErrorMessage('Nem sikerült elmenteni a világot. Próbáld újra!');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAndLaunch = async () => {
    if (draft.name.trim().length < 2) {
      setErrorMessage('A világ neve legalább 2 karakter legyen.');
      return;
    }
    setIsSaving(true);
    setErrorMessage(null);
    try {
      const saved = await onSaveWorld(normalizedDraft);
      onLaunchWithWorld(saved);
    } catch {
      onLaunchWithWorld(normalizedDraft);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-30 bg-[#0B1120]/70 flex items-center justify-center p-2 sm:p-4 overflow-hidden">
      <FitViewportBox
        align="center"
        paddingX={16}
        paddingY={14}
        className="w-[min(860px,calc(100vw-1.25rem))] bg-[#0B1120]/94 border border-white/20 rounded-xl shadow-2xl flex flex-col"
      >
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-white/12 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-extrabold text-white tracking-tight truncate">
              Világszerkesztő
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-400 truncate">
              Kattints vagy húzd a térképen az elemek elhelyezéséhez (jobb klikk: törlés)
            </p>
          </div>
          <button
            type="button"
            aria-label="Bezárás"
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-[#141D33] hover:bg-[#1C2845] border border-white/15 text-slate-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3.5 sm:p-4 grid grid-cols-1 md:grid-cols-[1.04fr_0.96fr] gap-4">
          {/* Left: Interactive 2D City Grid Map */}
          <div className="flex flex-col items-center gap-2">
            <div className="w-full max-w-[390px] aspect-square rounded-xl overflow-hidden border border-white/20 shadow-inner bg-[#0F172A]">
              <canvas
                ref={canvasRef}
                width={CANVAS_SIZE}
                height={CANVAS_SIZE}
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => {
                  const pt = pointerPosToWorld(e);
                  if (!pt) return;
                  paintingRef.current = true;
                  rightEraseRef.current = e.button === 2;
                  setHoverWorld(pt);
                  applyToolAt(pt.x, pt.z, e.button === 2);
                }}
                onPointerMove={(e) => {
                  const pt = pointerPosToWorld(e);
                  if (!pt) return;
                  setHoverWorld(pt);
                  if (paintingRef.current) {
                    applyToolAt(pt.x, pt.z, rightEraseRef.current);
                  }
                }}
                onPointerUp={() => {
                  paintingRef.current = false;
                  rightEraseRef.current = false;
                }}
                onPointerLeave={() => {
                  paintingRef.current = false;
                  rightEraseRef.current = false;
                  setHoverWorld(null);
                }}
                className="w-full h-full cursor-crosshair touch-none block"
              />
            </div>

            <div className="w-full max-w-[390px] flex items-center justify-between text-[11px] text-slate-400 font-mono-tabular px-1">
              <span>Épületek: {draft.buildings.length}/36</span>
              <span>Tárgyak: {draft.props.length}/64</span>
              <span>Autók: {draft.vehicleSpawns.length}/12</span>
            </div>
          </div>

          {/* Right: Settings & Tools */}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="world-name-input" className="block text-xs font-medium text-slate-300">
                Világ neve
              </label>
              <input
                id="world-name-input"
                type="text"
                maxLength={28}
                value={draft.name}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, name: e.target.value }));
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="Pl. Új-Buda Aréna"
                className="w-full h-10 px-3 rounded-lg bg-[#141D33] border border-white/15 text-white text-sm focus:outline-none focus:border-amber-400"
              />
            </div>

            {/* Theme Selection */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300 inline-flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-amber-400" />
                  Hangulat / Téma
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      river: prev.river ? null : MAP_PRESETS.budapest.river,
                    }))
                  }
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    draft.river
                      ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                      : 'bg-[#141D33] border-white/12 text-slate-400 hover:text-white'
                  }`}
                >
                  <Waves className="w-3 h-3" />
                  <span>Duna + Lánchíd {draft.river ? 'BE' : 'KI'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {THEME_OPTIONS.map((t) => {
                  const active = draft.theme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleThemeSwitch(t.id)}
                      className={`px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-amber-400/20 border-amber-400 text-amber-200'
                          : 'bg-[#141D33] border-white/12 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-bold leading-tight">{t.label}</div>
                      <div className="text-[10px] text-slate-400">{t.badge}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Palette Tools */}
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-300">Építő eszköz</span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {[
                  { id: 'building' as const, label: 'Épület', Icon: Building2 },
                  { id: 'dome' as const, label: 'Kupolás palota', Icon: Landmark },
                  {
                    id: 'foliage' as const,
                    label: draft.theme === 'coast' ? 'Pálmafa' : 'Fa',
                    Icon: Trees,
                  },
                  { id: 'container' as const, label: 'Konténer', Icon: Package },
                  { id: 'plaza' as const, label: 'Központi tér', Icon: Check },
                  { id: 'car' as const, label: 'Autó spawn', Icon: Car },
                  { id: 'erase' as const, label: 'Radír', Icon: Eraser },
                ].map(({ id, label, Icon }) => {
                  const active = tool === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTool(id)}
                      className={`h-10 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                        active
                          ? id === 'erase'
                            ? 'bg-rose-500/25 border-rose-400 text-rose-200'
                            : 'bg-amber-400/20 border-amber-400 text-amber-200'
                          : 'bg-[#141D33] border-white/12 text-slate-300 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick Template & Randomize Actions */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...MAP_PRESETS[prev.theme],
                    id: prev.id,
                    name: prev.name,
                    isCustom: true,
                    buildings: MAP_PRESETS[prev.theme].buildings.map((b) => ({ ...b })),
                    props: MAP_PRESETS[prev.theme].props.map((p) => ({ ...p })),
                    vehicleSpawns: MAP_PRESETS[prev.theme].vehicleSpawns.map((v) => ({ ...v })),
                  }))
                }
                className="h-9 px-2 rounded-lg bg-[#141D33] hover:bg-[#1C2845] border border-white/12 text-xs font-semibold text-slate-200 cursor-pointer"
              >
                Sablon
              </button>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => generateProceduralWorld(prev.theme, prev.name, prev.id))
                }
                className="h-9 px-2 rounded-lg bg-[#141D33] hover:bg-[#1C2845] border border-white/12 text-xs font-semibold text-sky-300 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Véletlen</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    buildings: [],
                    props: [],
                    vehicleSpawns: DEFAULT_VEHICLE_SPAWNS.slice(0, 4),
                  }))
                }
                className="h-9 px-2 rounded-lg bg-[#141D33] hover:bg-rose-950/70 border border-white/12 text-xs font-semibold text-rose-300 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Ürítés</span>
              </button>
            </div>

            {errorMessage && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200"
              >
                {errorMessage}
              </div>
            )}

            {statusMessage && (
              <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-200">
                {statusMessage}
              </div>
            )}

            {/* Save & Launch Buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSaveOnly}
                className="min-h-[44px] px-3 py-2.5 rounded-lg bg-[#141D33] hover:bg-[#1C2845] border border-white/15 text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55"
              >
                <Save className="w-4 h-4 text-sky-400" />
                <span>{isSaving ? 'Mentés...' : 'Mentés fiókba'}</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={handleSaveAndLaunch}
                className="min-h-[44px] px-3 py-2.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#0B1120] text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Használat szobához</span>
              </button>
            </div>
          </div>
        </div>
      </FitViewportBox>
    </div>
  );
}
