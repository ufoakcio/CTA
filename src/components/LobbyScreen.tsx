import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Car,
  ChevronRight,
  Compass,
  Hammer,
  Keyboard,
  LogOut,
  MapPin,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Smartphone,
  Sparkles,
  Trash2,
  UserCog,
  Users,
  Zap,
} from 'lucide-react';
import {
  CHARACTER_STYLES,
  DEFAULT_MAX_PLAYERS,
  DEFAULT_ROOM_ID,
  MAX_MAX_PLAYERS,
  MIN_MAX_PLAYERS,
  PLAYER_COLORS,
} from '../shared/gameTypes.ts';
import type {
  CharacterStyle,
  MapThemeId,
  RoomListing,
  WorldDefinition,
} from '../shared/gameTypes.ts';
import { MAP_PRESETS, MAP_PRESET_LIST } from '../shared/mapPresets.ts';
import type { ControlMode } from '../utils/deviceDetection.ts';
import type { UserProfileData } from '../firebase.ts';
import { WorldBuilderModal } from './WorldBuilderModal.tsx';
import { FitViewportBox } from './FitViewportBox.tsx';

interface LobbyScreenProps {
  accountProfile: UserProfileData;
  initialRoomId: string;
  controlMode: ControlMode;
  isAutoDetected: boolean;
  onToggleControlMode: () => void;
  connectionError: string | null;
  isConnecting: boolean;
  customWorlds: WorldDefinition[];
  onSaveCustomWorld: (world: WorldDefinition) => Promise<WorldDefinition>;
  onDeleteCustomWorld: (worldId: string) => Promise<void>;
  onPreviewWorldChange: (world: WorldDefinition) => void;
  onSaveAccountProfile: (updates: {
    displayName: string;
    color: string;
    style: CharacterStyle;
  }) => Promise<void>;
  onLogout: () => Promise<void>;
  onJoin: (params: {
    action: 'create' | 'join';
    username: string;
    color: string;
    style: CharacterStyle;
    roomId: string;
    roomName?: string;
    maxPlayers?: number;
    mapId?: string;
    customWorld?: WorldDefinition;
  }) => void;
}

function generateRandomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

const MAX_PLAYER_PRESETS = [4, 8, 12, 16, 24] as const;

const QUICK_MAP_ROOMS: { roomId: string; mapId: MapThemeId; label: string; tag: string }[] = [
  { roomId: 'BUDAPEST', mapId: 'budapest', label: 'Budapest', tag: 'Duna & Lánchíd' },
  { roomId: 'BELVAROS', mapId: 'downtown', label: 'Belváros', tag: 'Felhőkarcolók' },
  { roomId: 'RIVIERA', mapId: 'coast', label: 'Tengerpart', tag: 'Aranyhomok' },
  { roomId: 'KIKOTO', mapId: 'harbor', label: 'Kikötő', tag: 'Konténerek' },
];

export function LobbyScreen({
  accountProfile,
  initialRoomId,
  controlMode,
  isAutoDetected,
  onToggleControlMode,
  connectionError,
  isConnecting,
  customWorlds,
  onSaveCustomWorld,
  onDeleteCustomWorld,
  onPreviewWorldChange,
  onSaveAccountProfile,
  onLogout,
  onJoin,
}: LobbyScreenProps) {
  const [username, setUsername] = useState(accountProfile.displayName);
  const [color, setColor] = useState(accountProfile.color);
  const [style, setStyle] = useState<CharacterStyle>(accountProfile.style);

  useEffect(() => {
    setUsername(accountProfile.displayName);
    setColor(accountProfile.color);
    setStyle(accountProfile.style);
  }, [accountProfile.displayName, accountProfile.color, accountProfile.style]);

  const [view, setView] = useState<'main' | 'player' | 'join' | 'create' | 'worlds'>('main');
  const [savingPlayer, setSavingPlayer] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Join Room state
  const [joinCode, setJoinCode] = useState(initialRoomId || DEFAULT_ROOM_ID);
  const [lookupRoom, setLookupRoom] = useState<RoomListing | null>(null);
  const [lookupStatus, setLookupStatus] = useState<'idle' | 'loading' | 'found' | 'missing'>(
    'idle'
  );

  // Create Room state
  const [createName, setCreateName] = useState('');
  const [createCode, setCreateCode] = useState(() => generateRandomCode());
  const [maxPlayers, setMaxPlayers] = useState<number>(DEFAULT_MAX_PLAYERS);
  const [selectedMapKey, setSelectedMapKey] = useState<string>('budapest');
  const [selectedCustomWorld, setSelectedCustomWorld] = useState<WorldDefinition | null>(null);

  // World Builder modal state
  const [builderOpen, setBuilderOpen] = useState(false);
  const [editingWorld, setEditingWorld] = useState<WorldDefinition | null>(null);

  const [rooms, setRooms] = useState<RoomListing[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [validationError, setValidationError] = useState<string | null>(null);

  const normalizedJoinCode = joinCode
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 12);

  const fetchRooms = useCallback(async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch('/api/rooms');
      if (res.ok) {
        const data = (await res.json()) as { rooms: RoomListing[] };
        setRooms(data.rooms);
      }
    } catch {
      // ignore transient errors
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  const lookupRoomByCode = useCallback(async (code: string) => {
    if (code.length < 2) {
      setLookupRoom(null);
      setLookupStatus('idle');
      return;
    }
    setLookupStatus('loading');
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
      if (res.ok) {
        const data = (await res.json()) as { exists: boolean; room: RoomListing | null };
        if (data.exists && data.room) {
          setLookupRoom(data.room);
          setLookupStatus('found');
          if (!data.room.isCustom && data.room.mapTheme in MAP_PRESETS) {
            onPreviewWorldChange(MAP_PRESETS[data.room.mapTheme]);
          }
        } else {
          setLookupRoom(null);
          setLookupStatus('missing');
        }
      }
    } catch {
      // ignore transient errors
    }
  }, [onPreviewWorldChange]);

  useEffect(() => {
    fetchRooms();
    const id = window.setInterval(fetchRooms, 3000);
    return () => window.clearInterval(id);
  }, [fetchRooms]);

  // Automatically check room capacity whenever joinCode changes or rooms refresh
  useEffect(() => {
    if (view !== 'join') return;
    if (normalizedJoinCode.length < 2) {
      setLookupRoom(null);
      setLookupStatus('idle');
      return;
    }

    const immediateMatch = rooms.find((r) => r.roomId === normalizedJoinCode);
    if (immediateMatch) {
      setLookupRoom(immediateMatch);
      setLookupStatus('found');
      if (!immediateMatch.isCustom && immediateMatch.mapTheme in MAP_PRESETS) {
        onPreviewWorldChange(MAP_PRESETS[immediateMatch.mapTheme]);
      }
    }

    const timer = window.setTimeout(() => {
      lookupRoomByCode(normalizedJoinCode);
    }, immediateMatch ? 0 : 160);

    return () => window.clearTimeout(timer);
  }, [view, normalizedJoinCode, rooms, lookupRoomByCode, onPreviewWorldChange]);

  const openView = (nextView: 'main' | 'player' | 'join' | 'create' | 'worlds') => {
    setValidationError(null);
    setView(nextView);
  };

  const handleSelectPresetForCreate = (preset: WorldDefinition) => {
    setSelectedMapKey(preset.id);
    setSelectedCustomWorld(null);
    onPreviewWorldChange(preset);
  };

  const handleSelectCustomForCreate = (cw: WorldDefinition) => {
    setSelectedMapKey(cw.id);
    setSelectedCustomWorld(cw);
    onPreviewWorldChange(cw);
  };

  const handleSavePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUser = username.trim();
    if (trimmedUser.length < 2) {
      setValidationError('A felhasználónév legalább 2 karakter legyen.');
      return;
    }
    setSavingPlayer(true);
    setValidationError(null);
    try {
      const cleaned = trimmedUser.slice(0, 16);
      await onSaveAccountProfile({
        displayName: cleaned,
        color,
        style,
      });
      setUsername(cleaned);
      openView('main');
    } catch {
      setValidationError('Nem sikerült menteni a profilt a felhőbe. Próbáld újra.');
    } finally {
      setSavingPlayer(false);
    }
  };

  const handleLogoutClick = async () => {
    setLoggingOut(true);
    try {
      await onLogout();
    } finally {
      setLoggingOut(false);
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUser = username.trim();
    if (trimmedUser.length < 2) {
      setValidationError('Előbb állítsd be a felhasználóneved a Játékos szerkesztése menüben!');
      return;
    }
    if (normalizedJoinCode.length < 2) {
      setValidationError('Add meg a szobakódot (legalább 2 karakter).');
      return;
    }
    if (lookupStatus === 'found' && lookupRoom && lookupRoom.playerCount >= lookupRoom.maxPlayers) {
      setValidationError(
        `A(z) ${lookupRoom.roomName} szoba megtelt (${lookupRoom.playerCount}/${lookupRoom.maxPlayers}).`
      );
      return;
    }

    setValidationError(null);
    onJoin({
      action: 'join',
      username: trimmedUser.slice(0, 16),
      color,
      style,
      roomId: normalizedJoinCode,
    });
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedUser = username.trim();
    if (trimmedUser.length < 2) {
      setValidationError('Előbb állítsd be a felhasználóneved a Játékos szerkesztése menüben!');
      return;
    }
    const trimmedRoomName = createName.trim();
    if (trimmedRoomName.length < 2) {
      setValidationError('A szoba neve legalább 2 karakter legyen.');
      return;
    }
    const cleanedCode = createCode
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 12);
    if (cleanedCode.length < 2) {
      setValidationError('A szobakód legalább 2 karakter legyen.');
      return;
    }

    setValidationError(null);
    onJoin({
      action: 'create',
      username: trimmedUser.slice(0, 16),
      color,
      style,
      roomId: cleanedCode,
      roomName: trimmedRoomName.slice(0, 24),
      maxPlayers,
      mapId: selectedCustomWorld ? undefined : selectedMapKey,
      customWorld: selectedCustomWorld || undefined,
    });
  };

  const capacityRatio =
    lookupRoom && lookupRoom.maxPlayers > 0
      ? Math.min(1, lookupRoom.playerCount / lookupRoom.maxPlayers)
      : 0;
  const isRoomFull = Boolean(
    lookupStatus === 'found' && lookupRoom && lookupRoom.playerCount >= lookupRoom.maxPlayers
  );
  const isRoomAlmostFull = Boolean(
    lookupStatus === 'found' && lookupRoom && !isRoomFull && capacityRatio >= 0.75
  );

  const quickRoomIds = new Set(QUICK_MAP_ROOMS.map((qm) => qm.roomId));
  const extraRooms = rooms.filter((r) => !quickRoomIds.has(r.roomId));

  return (
    <>
      <div className="fixed inset-0 z-10 pointer-events-none flex items-center justify-start p-3 sm:p-5 sm:pl-8 overflow-hidden">
        {/* Frameless Physics Mod Style Menu over Rotating 3D City */}
        <FitViewportBox
          align="left"
          paddingX={24}
          paddingY={16}
          className="pointer-events-auto w-[min(420px,calc(100vw-1.5rem))] drop-shadow-[0_1px_4px_rgba(0,0,0,0.88)]"
        >
          {view === 'main' && (
            <>
              {/* Menu Header */}
              <div className="px-3 pt-1 pb-1.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="font-display text-lg font-extrabold text-white tracking-tight leading-tight">
                    Főmenü
                  </h1>
                  <div className="flex items-center gap-2 text-xs text-slate-100 mt-0.5 flex-wrap">
                    <span
                      className="w-2.5 h-2.5 rounded-sm border border-white/40 shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span className="truncate max-w-[180px] font-medium text-white">
                      {username.trim() || 'Név nincs megadva'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-200 font-mono-tabular mt-0.5">
                    Fiók: {accountProfile.loginUsername} · Össz: ${accountProfile.totalScore}
                  </div>
                </div>

                <span className="font-mono-tabular text-xs font-semibold text-amber-300 shrink-0 pt-0.5">
                  {rooms.length} szoba
                </span>
              </div>

              {/* Physics Mod Style Stacked Menu Buttons */}
              <div className="px-3 py-1.5 space-y-2">
                <button
                  type="button"
                  onClick={() => openView('join')}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#0B1120] flex items-center justify-between gap-3 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Users className="w-4 h-4 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold leading-tight">Csatlakozás szobához</div>
                      <div className="text-[11px] font-medium text-[#0B1120]/75 truncate">
                        Budapest, Belváros, Tengerpart, Kikötő és egyedi szobák
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => openView('create')}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 hover:border-amber-400/50 text-white flex items-center justify-between gap-3 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Plus className="w-4 h-4 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-bold leading-tight">Szoba létrehozása</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        Pálya választás, szoba név, kód és férőhely
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => openView('worlds')}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 hover:border-emerald-400/50 text-white flex items-center justify-between gap-3 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Hammer className="w-4 h-4 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-bold leading-tight">Világszerkesztő</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        Saját városok építése ({customWorlds.length} mentett világ)
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => openView('player')}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 hover:border-sky-400/50 text-white flex items-center justify-between gap-3 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <UserCog className="w-4 h-4 text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-bold leading-tight">Játékos szerkesztése</div>
                      <div className="text-[11px] text-slate-400 truncate">
                        Felhasználónév, szín és öltözet
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>

                {/* Physics Mod Style Option Toggle Row */}
                <div className="pt-1 flex items-center justify-between gap-3">
                  <div className="text-xs font-medium text-slate-100">
                    Vezérlés{isAutoDetected ? ' (auto)' : ''}
                  </div>
                  <button
                    type="button"
                    onClick={onToggleControlMode}
                    className="min-h-[36px] px-3 py-1 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 text-xs font-medium text-slate-200 inline-flex items-center gap-2 cursor-pointer"
                  >
                    {controlMode === 'touch' ? (
                      <>
                        <Smartphone className="w-3.5 h-3.5 text-amber-400" />
                        <span>Érintőképernyő</span>
                      </>
                    ) : (
                      <>
                        <Keyboard className="w-3.5 h-3.5 text-sky-400" />
                        <span>Billentyűzet + Egér</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Adaptive Hint Footer */}
                <div className="pt-1 flex items-center justify-between gap-2 text-[11px] text-slate-200">
                  {controlMode === 'touch' ? (
                    <>
                      <span className="inline-flex items-center gap-1 truncate">
                        <Compass className="w-3 h-3 text-amber-400 shrink-0" />
                        Joystick
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 truncate">
                        <Car className="w-3 h-3 text-sky-400 shrink-0" />
                        Ikonos vezetés
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 truncate">
                        <Zap className="w-3 h-3 text-emerald-400 shrink-0" />
                        Ujjhúzás kamera
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="inline-flex items-center gap-1 truncate">
                        <Compass className="w-3 h-3 text-amber-400 shrink-0" />
                        WASD + Egér
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 truncate">
                        <Car className="w-3 h-3 text-sky-400 shrink-0" />
                        Görgő zoom / belső
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 truncate">
                        <Zap className="w-3 h-3 text-emerald-400 shrink-0" />
                        Esc menü
                      </span>
                    </>
                  )}
                </div>

                <div className="pt-0.5">
                  <button
                    type="button"
                    disabled={loggingOut}
                    onClick={handleLogoutClick}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#141D33]/95 hover:bg-rose-950/80 border border-white/12 hover:border-rose-500/40 text-xs font-semibold text-slate-300 hover:text-rose-200 flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-55"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{loggingOut ? 'Kijelentkezés...' : 'Kijelentkezés a fiókból'}</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {view === 'worlds' && (
            <>
              <div className="px-3 pt-1 pb-1.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    aria-label="Vissza"
                    onClick={() => openView('main')}
                    className="w-9 h-9 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="min-w-0">
                    <h1 className="font-display text-base sm:text-lg font-extrabold text-white tracking-tight truncate">
                      Saját világok
                    </h1>
                    <p className="text-[11px] text-slate-200 truncate">
                      Építs egyedi várost és indíts benne szobát
                    </p>
                  </div>
                </div>
              </div>

              <div className="px-3 py-1.5 space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingWorld(null);
                    setBuilderOpen(true);
                  }}
                  className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#0B1120] font-extrabold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Új világ építése</span>
                </button>

                {customWorlds.length === 0 ? (
                  <div className="p-4 rounded-lg bg-[#141D33]/80 border border-white/10 text-center space-y-1">
                    <Sparkles className="w-5 h-5 text-amber-400 mx-auto" />
                    <div className="text-xs font-semibold text-white">Még nincs mentett világod</div>
                    <p className="text-[11px] text-slate-400">
                      Készíts egyedi Budapest, tengerparti vagy kikötői pályát a saját szobáidhoz!
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {customWorlds.map((cw) => (
                      <div
                        key={cw.id}
                        className="p-3 rounded-lg bg-[#141D33] border border-white/12 flex items-center justify-between gap-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => onPreviewWorldChange(cw)}
                          className="min-w-0 text-left flex-1 cursor-pointer"
                        >
                          <div className="text-sm font-bold text-white truncate">{cw.name}</div>
                          <div className="text-[11px] text-slate-400 truncate">
                            {MAP_PRESETS[cw.theme].name} téma · {cw.buildings.length} épület
                            {cw.river ? ' · Duna' : ''}
                          </div>
                        </button>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              handleSelectCustomForCreate(cw);
                              openView('create');
                            }}
                            className="h-8 px-2.5 rounded-md bg-amber-400 hover:bg-amber-300 text-[#0B1120] text-xs font-bold cursor-pointer"
                          >
                            Indítás
                          </button>
                          <button
                            type="button"
                            aria-label="Világ szerkesztése"
                            onClick={() => {
                              setEditingWorld(cw);
                              setBuilderOpen(true);
                            }}
                            className="w-8 h-8 rounded-md bg-[#1C2845] hover:bg-white/15 border border-white/12 text-slate-200 flex items-center justify-center cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Világ törlése"
                            onClick={() => void onDeleteCustomWorld(cw.id)}
                            className="w-8 h-8 rounded-md bg-[#1C2845] hover:bg-rose-900/70 border border-white/12 text-rose-300 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {view === 'player' && (
            <>
              <div className="px-3 pt-1 pb-1.5 flex items-center gap-2.5">
                <button
                  type="button"
                  aria-label="Vissza"
                  onClick={() => openView('main')}
                  className="w-9 h-9 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <h1 className="font-display text-base sm:text-lg font-extrabold text-white tracking-tight truncate">
                    Játékos szerkesztése
                  </h1>
                  <p className="text-[11px] text-slate-200 truncate">
                    Megjelenés és felhasználónév beállítása
                  </p>
                </div>
              </div>

              <form onSubmit={handleSavePlayer} className="px-3 py-1.5 space-y-2.5">
                <div className="space-y-1">
                  <label htmlFor="player-username-input" className="block text-xs font-semibold text-slate-100">
                    Felhasználónév
                  </label>
                  <input
                    id="player-username-input"
                    type="text"
                    maxLength={16}
                    autoFocus
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (validationError) setValidationError(null);
                    }}
                    placeholder="Pl. VillamBence"
                    className="w-full h-9 px-3 rounded-lg bg-[#141D33]/95 border border-white/15 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div className="space-y-1">
                  <span className="block text-xs font-semibold text-slate-100">Karakter szín</span>
                  <div className="grid grid-cols-6 gap-1.5">
                    {PLAYER_COLORS.map((c) => {
                      const active = color.toLowerCase() === c.hex.toLowerCase();
                      return (
                        <button
                          key={c.id}
                          type="button"
                          aria-label={c.label}
                          title={c.label}
                          onClick={() => setColor(c.hex)}
                          className={`h-8 rounded-lg border transition-transform cursor-pointer flex items-center justify-center ${
                            active ? 'border-white scale-105 ring-2 ring-white/30' : 'border-white/15'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        >
                          {active && <span className="w-2 h-2 rounded-full bg-[#0B1120]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="block text-xs font-semibold text-slate-100">Öltözet</span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {CHARACTER_STYLES.map((s) => {
                      const active = style === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => setStyle(s.id)}
                          className={`h-9 px-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap truncate ${
                            active
                              ? 'bg-amber-400/20 border-amber-400 text-amber-300'
                              : 'bg-[#141D33] border-white/15 text-slate-300 hover:text-white'
                          }`}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {validationError && (
                  <div
                    role="alert"
                    className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200"
                  >
                    {validationError}
                  </div>
                )}

                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={savingPlayer}
                    className="w-full min-h-[42px] px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-55 text-[#0B1120] font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>{savingPlayer ? 'Mentés...' : 'Mentés és vissza'}</span>
                  </button>
                </div>
              </form>
            </>
          )}

          {view === 'join' && (
            <>
              <div className="px-3 pt-1 pb-1.5 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    aria-label="Vissza"
                    onClick={() => openView('main')}
                    className="w-9 h-9 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <div className="min-w-0">
                    <h1 className="font-display text-base sm:text-lg font-extrabold text-white tracking-tight truncate">
                      Csatlakozás szobához
                    </h1>
                    <p className="text-[11px] text-slate-200 truncate">
                      Válassz várost vagy add meg a szobakódot
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    fetchRooms();
                    if (normalizedJoinCode.length >= 2) {
                      lookupRoomByCode(normalizedJoinCode);
                    }
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/12 inline-flex items-center gap-1.5 text-xs text-slate-200 shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                  <span>Frissítés</span>
                </button>
              </div>

              <form onSubmit={handleJoinSubmit} className="px-3 py-1.5 space-y-2">
                {/* Quick Featured City Map Rooms */}
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-amber-400" />
                    <span>Választható pályák (nyilvános szobák)</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {QUICK_MAP_ROOMS.map((qm) => {
                      const live = rooms.find((r) => r.roomId === qm.roomId);
                      const selected = normalizedJoinCode === qm.roomId;
                      return (
                        <button
                          key={qm.roomId}
                          type="button"
                          onClick={() => {
                            setJoinCode(qm.roomId);
                            onPreviewWorldChange(MAP_PRESETS[qm.mapId]);
                            if (validationError) setValidationError(null);
                          }}
                          className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                            selected
                              ? 'bg-amber-400/20 border-amber-400 text-white'
                              : 'bg-[#141D33] border-white/12 text-slate-200 hover:border-white/30'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-bold truncate">{qm.label}</span>
                            <span className="text-[10px] font-mono-tabular text-amber-300 shrink-0">
                              {live ? `${live.playerCount}/${live.maxPlayers}` : '16'}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">{qm.tag}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="join-room-input" className="block text-xs font-semibold text-slate-100">
                    Szoba kódja
                  </label>
                  <input
                    id="join-room-input"
                    type="text"
                    maxLength={12}
                    value={joinCode}
                    onChange={(e) => {
                      setJoinCode(e.target.value.toUpperCase());
                      if (validationError) setValidationError(null);
                    }}
                    placeholder={DEFAULT_ROOM_ID}
                    className="w-full h-9 px-3 rounded-lg bg-[#141D33] border border-white/15 text-white font-mono-tabular text-sm uppercase focus:outline-none focus:border-amber-400"
                  />
                </div>

                {/* Automatic Live Fullness Indicator */}
                {normalizedJoinCode.length >= 2 && (
                  <div className="px-3 py-2 rounded-lg bg-[#141D33] border border-white/12 space-y-1.5">
                    {lookupStatus === 'found' && lookupRoom ? (
                      <>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate">
                              {lookupRoom.roomName}
                            </div>
                            <div className="text-xs text-slate-400 font-mono-tabular mt-0.5 truncate">
                              {lookupRoom.roomId} · {lookupRoom.mapName}
                              {lookupRoom.isCustom ? ' (Egyedi)' : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div
                              className={`text-xs font-semibold ${
                                isRoomFull
                                  ? 'text-rose-400'
                                  : isRoomAlmostFull
                                    ? 'text-amber-300'
                                    : 'text-emerald-400'
                              }`}
                            >
                              {isRoomFull
                                ? 'Megtelt'
                                : isRoomAlmostFull
                                  ? 'Majdnem tele'
                                  : 'Elérhető'}
                            </div>
                            <div className="font-mono-tabular text-xs text-slate-200 mt-0.5">
                              {lookupRoom.playerCount} / {lookupRoom.maxPlayers} játékos
                            </div>
                          </div>
                        </div>

                        <div className="h-1.5 w-full rounded-sm bg-white/10 overflow-hidden">
                          <div
                            className={`h-full w-full origin-left transition-transform duration-200 ${
                              isRoomFull
                                ? 'bg-rose-500'
                                : isRoomAlmostFull
                                  ? 'bg-amber-400'
                                  : 'bg-emerald-400'
                            }`}
                            style={{ transform: `scaleX(${capacityRatio})` }}
                          />
                        </div>
                      </>
                    ) : lookupStatus === 'loading' ? (
                      <div className="text-xs text-slate-400">Szoba telítettségének lekérdezése...</div>
                    ) : (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-300">
                          Nem található aktív szoba ezzel a kóddal.
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setCreateCode(normalizedJoinCode);
                            openView('create');
                          }}
                          className="text-amber-400 hover:text-amber-300 font-medium whitespace-nowrap cursor-pointer"
                        >
                          Létrehozás →
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Extra Player-Created Active Rooms */}
                {extraRooms.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-slate-100">
                      Egyéb aktív szobák ({extraRooms.length})
                    </div>
                    <div className="divide-y divide-white/8 rounded-lg border border-white/10 bg-[#141D33]/75">
                      {extraRooms.slice(0, 5).map((r) => {
                        const selected = normalizedJoinCode === r.roomId;
                        const full = r.playerCount >= r.maxPlayers;
                        return (
                          <button
                            key={r.roomId}
                            type="button"
                            onClick={() => {
                              setJoinCode(r.roomId);
                              if (!r.isCustom && r.mapTheme in MAP_PRESETS) {
                                onPreviewWorldChange(MAP_PRESETS[r.mapTheme]);
                              }
                              if (validationError) setValidationError(null);
                            }}
                            className={`w-full py-1.5 px-2.5 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                              selected ? 'bg-white/10' : 'hover:bg-white/5'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate">
                                {r.roomName}
                              </div>
                              <div className="text-[11px] font-mono-tabular text-slate-400 truncate">
                                {r.roomId} · {r.mapName}
                                {r.isCustom ? ' · Egyedi' : ''}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div
                                className={`font-mono-tabular text-xs font-semibold ${
                                  full ? 'text-rose-400' : 'text-amber-400'
                                }`}
                              >
                                {r.playerCount}/{r.maxPlayers}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {full ? 'Tele' : 'Szabad'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {(validationError || connectionError) && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between gap-2"
                  >
                    <span>{validationError || connectionError}</span>
                    {username.trim().length < 2 && (
                      <button
                        type="button"
                        onClick={() => openView('player')}
                        className="text-amber-300 hover:text-amber-200 font-semibold whitespace-nowrap cursor-pointer"
                      >
                        Szerkesztés →
                      </button>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={isConnecting}
                    onClick={() => openView('main')}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-[#141D33] hover:bg-[#1C2845] border border-white/15 text-slate-200 font-semibold text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeft className="w-4 h-4 shrink-0" />
                    <span>Vissza</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isConnecting || isRoomFull}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-55 text-[#0B1120] font-bold text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span className="truncate">
                      {isConnecting
                        ? 'Csatlakozás...'
                        : isRoomFull
                          ? 'A szoba megtelt'
                          : 'Belépés'}
                    </span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                </div>
              </form>
            </>
          )}

          {view === 'create' && (
            <>
              <div className="px-3 pt-1 pb-1.5 flex items-center gap-2.5">
                <button
                  type="button"
                  aria-label="Vissza"
                  onClick={() => openView('main')}
                  className="w-9 h-9 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="min-w-0">
                  <h1 className="font-display text-base sm:text-lg font-extrabold text-white tracking-tight truncate">
                    Szoba létrehozása
                  </h1>
                  <p className="text-[11px] text-slate-200 truncate">
                    Válassz pályát és add meg a szoba adatait
                  </p>
                </div>
              </div>

              <form onSubmit={handleCreateSubmit} className="px-3 py-1.5 space-y-2">
                <div className="space-y-1">
                  <label htmlFor="create-room-name" className="block text-xs font-semibold text-slate-100">
                    Szoba neve
                  </label>
                  <input
                    id="create-room-name"
                    type="text"
                    maxLength={24}
                    autoFocus
                    value={createName}
                    onChange={(e) => {
                      setCreateName(e.target.value);
                      if (validationError) setValidationError(null);
                    }}
                    placeholder="Pl. Éjszakai Budapest"
                    className="w-full h-9 px-3 rounded-lg bg-[#141D33]/95 border border-white/15 text-white placeholder-slate-500 text-sm focus:outline-none focus:border-amber-400"
                  />
                </div>

                {/* Map / Custom World Selector */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-100">Pálya / Világ</span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingWorld(null);
                        setBuilderOpen(true);
                      }}
                      className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Hammer className="w-3 h-3" />
                      <span>+ Új világ</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {MAP_PRESET_LIST.map((preset) => {
                      const active = !selectedCustomWorld && selectedMapKey === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleSelectPresetForCreate(preset)}
                          className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                            active
                              ? 'bg-amber-400/20 border-amber-400 text-white'
                              : 'bg-[#141D33] border-white/12 text-slate-300 hover:border-white/30'
                          }`}
                        >
                          <div className="text-xs font-bold truncate">{preset.name}</div>
                          <div className="text-[10px] text-slate-400 truncate">{preset.subtitle}</div>
                        </button>
                      );
                    })}
                  </div>

                  {customWorlds.length > 0 && (
                    <div className="space-y-1 pt-0.5">
                      <span className="block text-[11px] font-medium text-emerald-300">
                        Saját világok ({customWorlds.length})
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {customWorlds.map((cw) => {
                          const active = selectedCustomWorld?.id === cw.id;
                          return (
                            <button
                              key={cw.id}
                              type="button"
                              onClick={() => handleSelectCustomForCreate(cw)}
                              className={`px-2 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                                active
                                  ? 'bg-emerald-400/20 border-emerald-400 text-white'
                                  : 'bg-[#141D33] border-white/12 text-slate-300 hover:border-white/30'
                              }`}
                            >
                              <div className="text-xs font-bold truncate">{cw.name}</div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {MAP_PRESETS[cw.theme].name} · {cw.buildings.length} épület
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label htmlFor="create-room-code" className="block text-xs font-semibold text-slate-100">
                        Szoba kód
                      </label>
                      <button
                        type="button"
                        onClick={() => setCreateCode(generateRandomCode())}
                        className="text-[11px] font-semibold text-amber-300 hover:text-amber-200 cursor-pointer"
                      >
                        Új kód
                      </button>
                    </div>
                    <input
                      id="create-room-code"
                      type="text"
                      maxLength={12}
                      value={createCode}
                      onChange={(e) => {
                        setCreateCode(e.target.value.toUpperCase());
                        if (validationError) setValidationError(null);
                      }}
                      placeholder="PL. CTA99"
                      className="w-full h-9 px-3 rounded-lg bg-[#141D33]/95 border border-white/15 text-white font-mono-tabular text-sm uppercase focus:outline-none focus:border-amber-400"
                    />
                  </div>

                  <div className="space-y-1">
                    <span className="block text-xs font-semibold text-slate-100 truncate">
                      Max ({MIN_MAX_PLAYERS}–{MAX_MAX_PLAYERS})
                    </span>
                    <div className="h-9 px-1 rounded-lg bg-[#141D33]/95 border border-white/15 flex items-center justify-between">
                      <button
                        type="button"
                        aria-label="Kevesebb játékos"
                        onClick={() => setMaxPlayers((n) => Math.max(MIN_MAX_PLAYERS, n - 1))}
                        className="w-8 h-7 rounded-md hover:bg-white/10 text-slate-200 flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono-tabular text-xs sm:text-sm font-bold text-white">
                        {maxPlayers} fő
                      </span>
                      <button
                        type="button"
                        aria-label="Több játékos"
                        onClick={() => setMaxPlayers((n) => Math.min(MAX_MAX_PLAYERS, n + 1))}
                        className="w-8 h-7 rounded-md hover:bg-white/10 text-slate-200 flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Quick Max Players Presets */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] font-medium text-slate-200 mr-0.5">Gyors limit:</span>
                  {MAX_PLAYER_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setMaxPlayers(preset)}
                      className={`h-7 px-2 rounded-md border font-mono-tabular text-xs font-medium transition-colors cursor-pointer ${
                        maxPlayers === preset
                          ? 'bg-amber-400/20 border-amber-400 text-amber-300'
                          : 'bg-[#141D33] border-white/12 text-slate-400 hover:text-white'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                {(validationError || connectionError) && (
                  <div
                    role="alert"
                    className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between gap-2"
                  >
                    <span>{validationError || connectionError}</span>
                    {username.trim().length < 2 && (
                      <button
                        type="button"
                        onClick={() => openView('player')}
                        className="text-amber-300 hover:text-amber-200 font-semibold whitespace-nowrap cursor-pointer"
                      >
                        Szerkesztés →
                      </button>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={isConnecting}
                    onClick={() => openView('main')}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-[#141D33] hover:bg-[#1C2845] border border-white/15 text-slate-200 font-semibold text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeft className="w-4 h-4 shrink-0" />
                    <span>Vissza</span>
                  </button>

                  <button
                    type="submit"
                    disabled={isConnecting}
                    className="w-full min-h-[40px] px-3 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-55 text-[#0B1120] font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span className="truncate">{isConnecting ? 'Létrehozás...' : 'Létrehozás és belépés'}</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                </div>
              </form>
            </>
          )}
        </FitViewportBox>
      </div>

      {builderOpen && (
        <WorldBuilderModal
          initialWorld={editingWorld}
          onClose={() => setBuilderOpen(false)}
          onPreviewWorldChange={onPreviewWorldChange}
          onSaveWorld={onSaveCustomWorld}
          onLaunchWithWorld={(world) => {
            setBuilderOpen(false);
            handleSelectCustomForCreate(world);
            if (!createName.trim()) {
              setCreateName(world.name.slice(0, 24));
            }
            openView('create');
          }}
        />
      )}
    </>
  );
}
