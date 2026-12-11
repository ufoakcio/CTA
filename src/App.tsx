import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Car,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Heart,
  Keyboard,
  LogOut,
  Menu,
  MessageSquare,
  Play,
  RotateCw,
  Send,
  Smartphone,
  Trophy,
  UserCog,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import {
  CAR_INTERACT_DISTANCE,
  CHARACTER_STYLES,
  DEFAULT_ROOM_ID,
  MAX_STAMINA,
  PLAYER_COLORS,
  PLAYER_MAX_HP,
  WEAPONS,
  WEAPON_LIST,
  distanceToVehicleHull,
} from './shared/gameTypes.ts';
import type {
  CharacterStyle,
  ChatMessage,
  ClientToServerMessage,
  GameEventNotice,
  RoomSnapshot,
  ServerToClientMessage,
  WeaponId,
  WorldDefinition,
} from './shared/gameTypes.ts';
import { MAP_PRESETS } from './shared/mapPresets.ts';
import { LobbyScreen } from './components/LobbyScreen.tsx';
import { LoadingScreen } from './components/LoadingScreen.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { CityCanvas3D } from './components/CityCanvas3D.tsx';
import { FitViewportBox } from './components/FitViewportBox.tsx';
import { TouchControlsOverlay } from './components/TouchControlsOverlay.tsx';
import type { VirtualControlState } from './components/TouchControlsOverlay.tsx';
import { useControlMode } from './utils/deviceDetection.ts';
import { soundFx } from './utils/soundFx.ts';
import {
  deleteUserCustomWorld,
  loadUserCustomWorlds,
  loadUserProfile,
  logoutAccount,
  saveUserCustomization,
  saveUserCustomWorld,
  subscribeAuth,
  syncLiveScoreStats,
} from './firebase.ts';
import type { UserProfileData } from './firebase.ts';

type ScreenState = 'LOADING' | 'AUTH' | 'TITLE_MENU' | 'IN_GAME';

function getInitialRoomFromUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const r = params.get('room');
    if (r && r.trim().length >= 2) {
      return r.trim().toUpperCase().slice(0, 12);
    }
  } catch {
    // ignore URL errors
  }
  return DEFAULT_ROOM_ID;
}

function getSavedProfile(): {
  username: string;
  color: string;
  style: CharacterStyle;
} {
  try {
    const username = localStorage.getItem('szikra_username') || '';
    const color = localStorage.getItem('szikra_color') || PLAYER_COLORS[0].hex;
    const styleRaw = localStorage.getItem('szikra_style') as CharacterStyle | null;
    const style =
      styleRaw && CHARACTER_STYLES.some((s) => s.id === styleRaw) ? styleRaw : 'jacket';
    return { username, color, style };
  } catch {
    return { username: '', color: PLAYER_COLORS[0].hex, style: 'jacket' };
  }
}

export default function App() {
  const initialProfile = useMemo(() => getSavedProfile(), []);
  const initialRoom = useMemo(() => getInitialRoomFromUrl(), []);

  const [screen, setScreen] = useState<ScreenState>('LOADING');
  const [sceneReady, setSceneReady] = useState(false);
  const [loadingDone, setLoadingDone] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [accountProfile, setAccountProfile] = useState<UserProfileData | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [myPlayerId, setMyPlayerId] = useState<string>('');
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [activeWorld, setActiveWorld] = useState<WorldDefinition | null>(null);
  const [previewWorld, setPreviewWorld] = useState<WorldDefinition>(MAP_PRESETS.budapest);
  const [customWorlds, setCustomWorlds] = useState<WorldDefinition[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');

  const [profile, setProfile] = useState<{
    username: string;
    color: string;
    style: CharacterStyle;
    roomId: string;
  }>({
    username: initialProfile.username,
    color: initialProfile.color,
    style: initialProfile.style,
    roomId: initialRoom,
  });

  const [editingProfile, setEditingProfile] = useState(false);
  const [editUsername, setEditUsername] = useState('');
  const [editColor, setEditColor] = useState(PLAYER_COLORS[0].hex);
  const [editStyle, setEditStyle] = useState<CharacterStyle>('jacket');

  const [inGameMenuOpen, setInGameMenuOpen] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [activeDrawer, setActiveDrawer] = useState<'none' | 'leaderboard' | 'chat'>('none');
  const [copiedLink, setCopiedLink] = useState(false);
  const [muted, setMuted] = useState(() => soundFx.isMuted());
  const [hitMarkerActive, setHitMarkerActive] = useState(false);
  const [elimNotice, setElimNotice] = useState<string | null>(null);

  const { controlMode, isAutoDetected, toggleControlMode } = useControlMode();
  const canvasHostRef = useRef<HTMLDivElement | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const manualLeaveRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const hitMarkerTimerRef = useRef<number | null>(null);
  const elimNoticeTimerRef = useRef<number | null>(null);
  const eventsQueueRef = useRef<GameEventNotice[]>([]);
  const virtualInputRef = useRef<VirtualControlState>({
    moveX: 0,
    moveZ: 0,
    forward: 0,
    turn: 0,
    handbrake: false,
    sprint: false,
    firing: false,
  });
  const chatBottomRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const myIdRef = useRef<string>('');
  myIdRef.current = myPlayerId;
  const accountProfileRef = useRef<UserProfileData | null>(null);
  accountProfileRef.current = accountProfile;
  const sessionStatsRef = useRef<{
    lastObservedScore: number;
    unflushedGain: number;
    peakScore: number;
    gameCounted: boolean;
    lastFlushedAt: number;
  }>({
    lastObservedScore: 0,
    unflushedGain: 0,
    peakScore: 0,
    gameCounted: false,
    lastFlushedAt: 0,
  });

  const flushSessionStats = useCallback(async () => {
    const currentAccount = accountProfileRef.current;
    if (!currentAccount) return;
    const st = sessionStatsRef.current;
    const deltaGain = st.unflushedGain;
    const peak = st.peakScore;
    const addGames = st.gameCounted ? 0 : 1;
    if (deltaGain <= 0 && peak <= currentAccount.bestScore && addGames === 0) {
      return;
    }
    st.unflushedGain = 0;
    st.gameCounted = true;
    st.lastFlushedAt = Date.now();
    try {
      const updated = await syncLiveScoreStats(
        currentAccount.uid,
        deltaGain,
        peak,
        addGames,
        currentAccount
      );
      setAccountProfile(updated);
    } catch {
      st.unflushedGain += deltaGain;
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeAuth((user) => {
      if (!user) {
        setAccountProfile(null);
        setCustomWorlds([]);
        setAuthReady(true);
        return;
      }
      void Promise.all([loadUserProfile(user.uid), loadUserCustomWorlds(user.uid)])
        .then(([loaded, worlds]) => {
          if (loaded) {
            setAccountProfile(loaded);
            setProfile((prev) => ({
              ...prev,
              username: loaded.displayName,
              color: loaded.color,
              style: loaded.style,
            }));
          }
          setCustomWorlds(worlds);
        })
        .catch(() => {
          // ignore transient initial load error; user can retry via AuthScreen
        })
        .finally(() => {
          setAuthReady(true);
        });
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (screen === 'LOADING' && loadingDone && authReady) {
      setScreen(accountProfile ? 'TITLE_MENU' : 'AUTH');
    }
  }, [screen, loadingDone, authReady, accountProfile]);

  const sendWs = useCallback((msg: ClientToServerMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const connectAndJoin = useCallback(
    (params: {
      action: 'create' | 'join';
      username: string;
      color: string;
      style: CharacterStyle;
      roomId: string;
      roomName?: string;
      maxPlayers?: number;
      mapId?: string;
      customWorld?: WorldDefinition;
    }) => {
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        manualLeaveRef.current = true;
        wsRef.current.close();
        wsRef.current = null;
      }

      manualLeaveRef.current = false;
      let joinedSuccessfully = false;
      setIsConnecting(true);
      setConnectionError(null);
      setProfile({
        username: params.username,
        color: params.color,
        style: params.style,
        roomId: params.roomId,
      });

      try {
        localStorage.setItem('szikra_username', params.username);
        localStorage.setItem('szikra_color', params.color);
        localStorage.setItem('szikra_style', params.style);
      } catch {
        // ignore storage errors
      }

      const url = new URL(window.location.href);
      url.searchParams.set('room', params.roomId);
      window.history.replaceState({}, '', url.toString());

      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${wsProtocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'room:join',
            payload: params,
          } satisfies ClientToServerMessage)
        );
      };

      ws.onmessage = (event) => {
        let msg: ServerToClientMessage;
        try {
          msg = JSON.parse(event.data as string) as ServerToClientMessage;
        } catch {
          return;
        }

        if (msg.type === 'room:joined') {
          joinedSuccessfully = true;
          sessionStatsRef.current = {
            lastObservedScore: 0,
            unflushedGain: 0,
            peakScore: 0,
            gameCounted: false,
            lastFlushedAt: Date.now(),
          };
          setMyPlayerId(msg.payload.playerId);
          setActiveWorld(msg.payload.world);
          setSnapshot(msg.payload.snapshot);
          setChatMessages(msg.payload.chatHistory);
          setInGameMenuOpen(false);
          setIsConnecting(false);
          setScreen('IN_GAME');
        } else if (msg.type === 'room:state') {
          const nextSnap = msg.payload.snapshot;
          const myEntry = nextSnap.players.find((p) => p.id === myIdRef.current);
          if (myEntry) {
            const st = sessionStatsRef.current;
            if (myEntry.score > st.lastObservedScore) {
              st.unflushedGain += myEntry.score - st.lastObservedScore;
            }
            st.lastObservedScore = myEntry.score;
            if (myEntry.score > st.peakScore) {
              st.peakScore = myEntry.score;
            }
            if (Date.now() - st.lastFlushedAt >= 12_000 && st.unflushedGain > 0) {
              void flushSessionStats();
            }
          }

          const shotPlayedThisTick = new Set<string>();
          for (const ev of msg.payload.events) {
            eventsQueueRef.current.push(ev);
            if (ev.kind === 'pickup' && ev.playerId === myIdRef.current) {
              soundFx.playPickup(ev.pickupKind);
            } else if (ev.kind === 'dash' && ev.playerId === myIdRef.current) {
              soundFx.playDash();
            } else if (ev.kind === 'vehicle' && ev.playerId === myIdRef.current) {
              soundFx.playVehicle(ev.action);
            } else if (
              ev.kind === 'hit' &&
              (ev.attackerId === myIdRef.current || ev.victimId === myIdRef.current)
            ) {
              soundFx.playHit();
            } else if (ev.kind === 'shot') {
              const dedupeKey = `${ev.shooterId}:${ev.weapon}`;
              if (!shotPlayedThisTick.has(dedupeKey)) {
                shotPlayedThisTick.add(dedupeKey);
                if (ev.shooterId === myIdRef.current) {
                  soundFx.playShot(ev.weapon, 1.0);
                } else if (myEntry) {
                  const dist = Math.hypot(ev.fromX - myEntry.x, ev.fromZ - myEntry.z);
                  if (dist < 68) {
                    soundFx.playShot(ev.weapon, Math.max(0.14, (1 - dist / 68) * 0.65));
                  }
                }
              }
              if (ev.shooterId === myIdRef.current && ev.hitType === 'player') {
                soundFx.playHitmarker();
              } else if (ev.targetId === myIdRef.current) {
                soundFx.playHit();
              }
            } else if (ev.kind === 'elim') {
              const wLabel = WEAPONS[ev.weapon]?.shortLabel || 'Fegyver';
              setElimNotice(`${ev.killerName} → ${ev.victimName} · ${wLabel} (+$${ev.bounty})`);
              if (elimNoticeTimerRef.current) {
                window.clearTimeout(elimNoticeTimerRef.current);
              }
              elimNoticeTimerRef.current = window.setTimeout(() => {
                setElimNotice(null);
              }, 3200);
              if (ev.killerId === myIdRef.current) {
                soundFx.playElim();
              } else if (ev.victimId === myIdRef.current) {
                soundFx.playHit();
              }
            }
          }
          setSnapshot(nextSnap);
        } else if (msg.type === 'chat:message') {
          setChatMessages((prev) => {
            if (prev.some((m) => m.id === msg.payload.id)) return prev;
            const next = [...prev, msg.payload];
            return next.length > 50 ? next.slice(next.length - 50) : next;
          });
        } else if (msg.type === 'room:error') {
          setConnectionError(msg.payload.message);
          setIsConnecting(false);
          if (!joinedSuccessfully) {
            manualLeaveRef.current = true;
            ws.close();
          }
        }
      };

      ws.onerror = () => {
        setConnectionError('Nem sikerült csatlakozni a játékszerverhez.');
        setIsConnecting(false);
      };

      ws.onclose = () => {
        if (!manualLeaveRef.current && joinedSuccessfully) {
          setIsConnecting(false);
          reconnectTimerRef.current = window.setTimeout(() => {
            connectAndJoin({ ...params, action: 'join' });
          }, 2000);
        }
      };
    },
    []
  );

  useEffect(() => {
    return () => {
      manualLeaveRef.current = true;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (hitMarkerTimerRef.current) {
        window.clearTimeout(hitMarkerTimerRef.current);
      }
      if (elimNoticeTimerRef.current) {
        window.clearTimeout(elimNoticeTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, []);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    if (activeDrawer === 'chat') {
      const timer = window.setTimeout(() => {
        chatInputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [chatMessages.length, activeDrawer]);

  const handleLeaveRoom = () => {
    void flushSessionStats();
    manualLeaveRef.current = true;
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setSnapshot(null);
    setActiveWorld(null);
    setChatMessages([]);
    setInGameMenuOpen(false);
    setEditingProfile(false);
    setActiveDrawer('none');
    setElimNotice(null);
    setHitMarkerActive(false);
    virtualInputRef.current = {
      moveX: 0,
      moveZ: 0,
      forward: 0,
      turn: 0,
      handbrake: false,
      sprint: false,
      firing: false,
    };
    setScreen('TITLE_MENU');
  };

  const handleSendInput = useCallback(
    (input: {
      moveX: number;
      moveZ: number;
      forward: number;
      turn: number;
      handbrake: boolean;
      sprint: boolean;
    }) => {
      sendWs({
        type: 'player:input',
        payload: input,
      });
    },
    [sendWs]
  );

  const handleJump = useCallback(() => {
    soundFx.playJump();
    sendWs({ type: 'player:jump' });
  }, [sendWs]);

  const handleOpenChat = useCallback(() => {
    setInGameMenuOpen(false);
    setEditingProfile(false);
    setActiveDrawer('chat');
  }, []);

  const handleToggleVehicle = useCallback(() => {
    virtualInputRef.current = {
      moveX: 0,
      moveZ: 0,
      forward: 0,
      turn: 0,
      handbrake: false,
      sprint: false,
      firing: false,
    };
    sendWs({ type: 'player:toggle_vehicle' });
  }, [sendWs]);

  const handleSelectWeapon = useCallback(
    (weapon: WeaponId) => {
      sendWs({ type: 'player:weapon', payload: { weapon } });
    },
    [sendWs]
  );

  const handleShoot = useCallback(
    (dir: { dirX: number; dirY: number; dirZ: number }) => {
      sendWs({ type: 'player:shoot', payload: dir });
    },
    [sendWs]
  );

  const handleReload = useCallback(() => {
    soundFx.playReload();
    sendWs({ type: 'player:reload' });
  }, [sendWs]);

  const handleHitFeedback = useCallback(() => {
    setHitMarkerActive(true);
    if (hitMarkerTimerRef.current) {
      window.clearTimeout(hitMarkerTimerRef.current);
    }
    hitMarkerTimerRef.current = window.setTimeout(() => {
      setHitMarkerActive(false);
    }, 180);
  }, []);

  const handleSendChat = (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed) return;
    sendWs({
      type: 'chat:send',
      payload: { text: trimmed },
    });
  };

  const handleCopyInvite = async () => {
    const shareUrl = `${window.location.origin}/?room=${encodeURIComponent(
      snapshot?.roomId || profile.roomId
    )}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleToggleMute = () => {
    const next = !muted;
    soundFx.setMuted(next);
    setMuted(next);
  };

  const openProfileEditor = () => {
    const me = snapshot?.players.find((p) => p.id === myPlayerId);
    setEditUsername(me?.username || profile.username);
    setEditColor(me?.color || profile.color);
    setEditStyle(me?.style || profile.style);
    setEditingProfile(true);
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = editUsername.trim().slice(0, 16);
    if (cleaned.length < 2) return;
    sendWs({
      type: 'player:profile',
      payload: {
        username: cleaned,
        color: editColor,
        style: editStyle,
      },
    });
    setProfile((prev) => ({
      ...prev,
      username: cleaned,
      color: editColor,
      style: editStyle,
    }));
    try {
      localStorage.setItem('szikra_username', cleaned);
      localStorage.setItem('szikra_color', editColor);
      localStorage.setItem('szikra_style', editStyle);
    } catch {
      // ignore
    }
    if (accountProfileRef.current) {
      void saveUserCustomization(accountProfileRef.current.uid, {
        displayName: cleaned,
        color: editColor,
        style: editStyle,
      })
        .then((saved) => {
          setAccountProfile((prev) =>
            prev
              ? {
                  ...prev,
                  displayName: saved.displayName,
                  color: saved.color,
                  style: saved.style,
                }
              : prev
          );
        })
        .catch(() => {
          // ignore transient sync failure during live match
        });
    }
    setEditingProfile(false);
  };

  const me = snapshot?.players.find((p) => p.id === myPlayerId) || null;
  const myCar =
    me?.vehicleId && snapshot
      ? snapshot.vehicles.find((v) => v.id === me.vehicleId) || null
      : null;

  const nearestEmptyCar =
    me && !me.vehicleId && snapshot
      ? snapshot.vehicles.some(
          (v) =>
            v.driverId === null &&
            distanceToVehicleHull(me.x, me.z, v.x, v.z, v.yaw, v.model) < CAR_INTERACT_DISTANCE
        )
      : false;

  const staminaVal = me?.stamina ?? MAX_STAMINA;
  const maxStaminaVal = me?.maxStamina || MAX_STAMINA;
  const staminaRatio = Math.max(0, Math.min(1, staminaVal / maxStaminaVal));
  const staminaPct = Math.round(staminaRatio * 100);
  const speedKmh = myCar ? Math.round(Math.abs(myCar.speed) * 3.6) : 0;

  const handleSceneReady = useCallback(() => {
    setSceneReady(true);
  }, []);

  const handleLoadingComplete = useCallback(() => {
    setLoadingDone(true);
  }, []);

  const requestDesktopCameraLock = useCallback(() => {
    if (controlMode !== 'desktop') return;
    const canvas = canvasHostRef.current?.querySelector('canvas');
    if (!canvas || document.pointerLockElement === canvas || !canvas.requestPointerLock) {
      return;
    }
    try {
      const maybePromise = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          // ignore pointer lock refusal; canvas click or drag still works
        });
      }
    } catch {
      // ignore
    }
  }, [controlMode]);

  const handleResumeGame = useCallback(() => {
    setInGameMenuOpen(false);
    requestDesktopCameraLock();
  }, [requestDesktopCameraLock]);

  const handleEscapeToggle = useCallback(() => {
    if (editingProfile) {
      setEditingProfile(false);
      return;
    }
    if (activeDrawer !== 'none') {
      setActiveDrawer('none');
      return;
    }
    setInGameMenuOpen((prev) => !prev);
  }, [editingProfile, activeDrawer]);

  const handleOpenMenuFromUnlock = useCallback(() => {
    if (!editingProfile && activeDrawer === 'none') {
      setInGameMenuOpen(true);
    }
  }, [editingProfile, activeDrawer]);

  const handleAuthenticated = useCallback((loadedProfile: UserProfileData) => {
    setAccountProfile(loadedProfile);
    setProfile((prev) => ({
      ...prev,
      username: loadedProfile.displayName,
      color: loadedProfile.color,
      style: loadedProfile.style,
    }));
    try {
      localStorage.setItem('szikra_username', loadedProfile.displayName);
      localStorage.setItem('szikra_color', loadedProfile.color);
      localStorage.setItem('szikra_style', loadedProfile.style);
    } catch {
      // ignore
    }
    void loadUserCustomWorlds(loadedProfile.uid)
      .then((worlds) => setCustomWorlds(worlds))
      .catch(() => {
        // fallback cache handled in firebase helper
      });
    setScreen('TITLE_MENU');
  }, []);

  const handleSaveCustomWorld = useCallback(async (world: WorldDefinition) => {
    const current = accountProfileRef.current;
    if (!current) return world;
    const saved = await saveUserCustomWorld(current.uid, world);
    setCustomWorlds((prev) => [saved, ...prev.filter((w) => w.id !== saved.id)].slice(0, 25));
    return saved;
  }, []);

  const handleDeleteCustomWorld = useCallback(async (worldId: string) => {
    const current = accountProfileRef.current;
    if (!current) return;
    await deleteUserCustomWorld(current.uid, worldId);
    setCustomWorlds((prev) => prev.filter((w) => w.id !== worldId));
  }, []);

  const handleSaveAccountProfile = useCallback(
    async (updates: { displayName: string; color: string; style: CharacterStyle }) => {
      const current = accountProfileRef.current;
      if (!current) return;
      const saved = await saveUserCustomization(current.uid, updates);
      setAccountProfile((prev) =>
        prev
          ? {
              ...prev,
              displayName: saved.displayName,
              color: saved.color,
              style: saved.style,
            }
          : prev
      );
      setProfile((prev) => ({
        ...prev,
        username: saved.displayName,
        color: saved.color,
        style: saved.style,
      }));
      try {
        localStorage.setItem('szikra_username', saved.displayName);
        localStorage.setItem('szikra_color', saved.color);
        localStorage.setItem('szikra_style', saved.style);
      } catch {
        // ignore
      }
    },
    []
  );

  const handleLogout = useCallback(async () => {
    manualLeaveRef.current = true;
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setSnapshot(null);
    setActiveWorld(null);
    setChatMessages([]);
    setInGameMenuOpen(false);
    setEditingProfile(false);
    setActiveDrawer('none');
    setConnectionError(null);
    virtualInputRef.current = {
      moveX: 0,
      moveZ: 0,
      forward: 0,
      turn: 0,
      handbrake: false,
      sprint: false,
      firing: false,
    };
    await logoutAccount();
    setAccountProfile(null);
    setCustomWorlds([]);
    setScreen('AUTH');
  }, []);

  const anyInGameOverlayOpen = inGameMenuOpen || editingProfile || activeDrawer !== 'none';
  const renderedWorld = screen === 'IN_GAME' && activeWorld ? activeWorld : previewWorld;

  const myWeapon: WeaponId = me?.weapon || 'pistol';
  const myAmmo = me?.ammo ?? WEAPONS[myWeapon].magSize;
  const myMaxAmmo = me?.maxAmmo ?? WEAPONS[myWeapon].magSize;
  const myReloading = Boolean(me && me.reloadingRemainingMs > 0);
  const myHp = Math.round(me?.hp ?? PLAYER_MAX_HP);
  const myMaxHp = me?.maxHp || PLAYER_MAX_HP;
  const myHpPct = Math.max(0, Math.min(100, (myHp / myMaxHp) * 100));

  const handleCycleWeapon = useCallback(() => {
    const idx = WEAPON_LIST.findIndex((w) => w.id === myWeapon);
    const nextSpec = WEAPON_LIST[(idx + 1) % WEAPON_LIST.length];
    handleSelectWeapon(nextSpec.id);
  }, [myWeapon, handleSelectWeapon]);

  return (
    <div className="relative w-full h-dvh overflow-hidden bg-[#0B1120] text-slate-100">
      {/* Persistent Full-Viewport 3D City Scene (rotates like Minecraft in menu mode) */}
      <div ref={canvasHostRef} className="fixed inset-0 w-full h-full">
        <CityCanvas3D
          mode={screen === 'IN_GAME' ? 'game' : 'menu'}
          world={renderedWorld}
          controlMode={controlMode}
          menuOpen={screen === 'IN_GAME' && anyInGameOverlayOpen}
          snapshot={snapshot}
          myPlayerId={myPlayerId}
          eventsQueueRef={eventsQueueRef}
          virtualInputRef={virtualInputRef}
          onSendInput={handleSendInput}
          onJump={handleJump}
          onOpenChat={handleOpenChat}
          onToggleVehicle={handleToggleVehicle}
          onShoot={handleShoot}
          onSelectWeapon={handleSelectWeapon}
          onReload={handleReload}
          onHitFeedback={handleHitFeedback}
          onEscapeToggle={handleEscapeToggle}
          onOpenMenuFromUnlock={handleOpenMenuFromUnlock}
          onSceneReady={handleSceneReady}
        />
      </div>

      {/* Initial Loading Screen (only place showing game title) */}
      {screen === 'LOADING' && (
        <LoadingScreen
          sceneReady={sceneReady && authReady}
          onComplete={handleLoadingComplete}
        />
      )}

      {/* Account Login / Registration Gate */}
      {screen === 'AUTH' && <AuthScreen onAuthenticated={handleAuthenticated} />}

      {/* Startup Popup Menu */}
      {screen === 'TITLE_MENU' && accountProfile && (
        <LobbyScreen
          accountProfile={accountProfile}
          initialRoomId={profile.roomId}
          controlMode={controlMode}
          isAutoDetected={isAutoDetected}
          onToggleControlMode={toggleControlMode}
          connectionError={connectionError}
          isConnecting={isConnecting}
          customWorlds={customWorlds}
          onSaveCustomWorld={handleSaveCustomWorld}
          onDeleteCustomWorld={handleDeleteCustomWorld}
          onPreviewWorldChange={setPreviewWorld}
          onSaveAccountProfile={handleSaveAccountProfile}
          onLogout={handleLogout}
          onJoin={connectAndJoin}
        />
      )}

      {/* In-Game Minimal HUD (Zero Center Occlusion, No backdrop-blur over WebGL) */}
      {screen === 'IN_GAME' && snapshot && (
        <>
          {/* Top Status & Utility Strip */}
          <div
            className="fixed top-2.5 left-2.5 right-2.5 sm:top-4 sm:left-4 sm:right-4 z-10 pointer-events-none flex items-center justify-between gap-2"
            style={{ paddingTop: 'env(safe-area-inset-top)' }}
          >
            <div className="pointer-events-auto bg-[#0B1120]/88 border border-white/12 rounded-xl px-3 sm:px-4 py-2 flex items-center gap-2 sm:gap-3.5 shadow-lg min-w-0">
              <span className="text-xs sm:text-sm font-semibold text-white truncate max-w-[130px] hidden sm:inline">
                {snapshot.roomName}
              </span>
              <span aria-hidden="true" className="text-slate-600 hidden md:inline">
                ·
              </span>
              <span className="text-xs font-medium text-amber-300 truncate max-w-[110px] hidden md:inline">
                {snapshot.mapName}
              </span>
              <span aria-hidden="true" className="text-slate-600 hidden sm:inline">
                ·
              </span>
              <span className="font-mono-tabular text-xs text-slate-300 truncate max-w-[70px] sm:max-w-none">
                {snapshot.roomId}
              </span>
              <span aria-hidden="true" className="text-slate-600 hidden sm:inline">
                ·
              </span>
              <span className="font-mono-tabular text-xs text-slate-300 hidden sm:inline whitespace-nowrap">
                {snapshot.players.length}/{snapshot.maxPlayers} fő
              </span>
              {me && (
                <>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <Heart
                      className={`w-3.5 h-3.5 shrink-0 ${
                        myHpPct > 50
                          ? 'text-emerald-400'
                          : myHpPct > 25
                            ? 'text-amber-400'
                            : 'text-rose-500'
                      }`}
                    />
                    <div className="w-14 sm:w-16 h-2 rounded-full bg-slate-800 overflow-hidden border border-white/10">
                      <div
                        className={`h-full transition-all duration-150 ${
                          myHpPct > 50
                            ? 'bg-emerald-400'
                            : myHpPct > 25
                              ? 'bg-amber-400'
                              : 'bg-rose-500'
                        }`}
                        style={{ width: `${myHpPct}%` }}
                      />
                    </div>
                    <span className="font-mono-tabular text-xs font-bold text-slate-200">
                      {myHp}
                    </span>
                  </div>
                  <span aria-hidden="true" className="text-slate-600 hidden sm:inline">
                    ·
                  </span>
                  <div
                    className="hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap"
                    title="Sprint energia (Shift)"
                  >
                    <Zap
                      className={`w-3.5 h-3.5 shrink-0 ${
                        me.isSprinting
                          ? 'text-amber-300'
                          : staminaPct < 20
                            ? 'text-rose-400'
                            : 'text-sky-400'
                      }`}
                    />
                    <div className="w-14 sm:w-16 h-2 rounded-full bg-slate-800 overflow-hidden border border-white/10">
                      <div
                        className={`h-full transition-all duration-75 ${
                          me.isSprinting
                            ? 'bg-amber-400'
                            : staminaPct < 20
                              ? 'bg-rose-400'
                              : 'bg-sky-400'
                        }`}
                        style={{ width: `${staminaPct}%` }}
                      />
                    </div>
                  </div>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="font-mono-tabular text-xs sm:text-sm font-bold text-emerald-400 whitespace-nowrap">
                    ${me.score}
                  </span>
                </>
              )}
            </div>

            {/* Top-Right Compact Utility Actions (Touch Targets >= 44px on mobile) */}
            <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 shrink-0">
              {controlMode === 'touch' && (
                <>
                  <button
                    type="button"
                    aria-label="Ranglista"
                    onClick={() =>
                      setActiveDrawer((d) => (d === 'leaderboard' ? 'none' : 'leaderboard'))
                    }
                    className={`min-h-[44px] min-w-[44px] sm:h-10 sm:px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      activeDrawer === 'leaderboard'
                        ? 'bg-amber-400 text-[#0B1120] border-amber-400'
                        : 'bg-[#0B1120]/88 text-slate-200 border-white/12'
                    }`}
                  >
                    <Trophy className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    aria-label="Chat"
                    onClick={() => setActiveDrawer((d) => (d === 'chat' ? 'none' : 'chat'))}
                    className={`min-h-[44px] min-w-[44px] sm:h-10 sm:px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      activeDrawer === 'chat'
                        ? 'bg-amber-400 text-[#0B1120] border-amber-400'
                        : 'bg-[#0B1120]/88 text-slate-200 border-white/12'
                    }`}
                  >
                    <MessageSquare className="w-4 h-4" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={toggleControlMode}
                title={
                  controlMode === 'touch'
                    ? 'Váltás billentyűzetre'
                    : 'Váltás érintővezérlésre'
                }
                aria-label="Vezérlési mód váltása"
                className="min-h-[44px] min-w-[44px] sm:h-10 sm:px-3 rounded-xl bg-[#0B1120]/88 hover:bg-[#131C31] border border-white/12 text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                {controlMode === 'touch' ? (
                  <Smartphone className="w-4 h-4 text-amber-400" />
                ) : (
                  <Keyboard className="w-4 h-4 text-sky-400" />
                )}
                <span className="hidden lg:inline">
                  {controlMode === 'touch' ? 'Érintő' : 'Billentyűzet'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleCopyInvite}
                aria-label="Meghívó link másolása"
                className="min-h-[44px] min-w-[44px] sm:h-10 sm:px-3 rounded-xl bg-[#0B1120]/88 hover:bg-[#131C31] border border-white/12 text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-400" />
                    <span className="hidden sm:inline">Másolva</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-slate-400" />
                    <span className="hidden sm:inline">Meghívó</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={openProfileEditor}
                aria-label="Profil"
                className="min-h-[44px] min-w-[44px] sm:h-10 sm:px-3 rounded-xl bg-[#0B1120]/88 hover:bg-[#131C31] border border-white/12 text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <UserCog className="w-4 h-4 text-slate-400" />
                <span className="hidden sm:inline">Profil</span>
              </button>

              <button
                type="button"
                onClick={handleToggleMute}
                aria-label={muted ? 'Hang bekapcsolása' : 'Hang némítása'}
                className="min-h-[44px] min-w-[44px] sm:h-10 sm:w-10 rounded-xl bg-[#0B1120]/88 hover:bg-[#131C31] border border-white/12 text-slate-200 inline-flex items-center justify-center transition-colors cursor-pointer"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={handleLeaveRoom}
                aria-label="Kilépés"
                className="min-h-[44px] min-w-[44px] sm:h-10 sm:px-3 rounded-xl bg-[#0B1120]/88 hover:bg-rose-950/90 border border-white/12 hover:border-rose-500/40 text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">Kilépés</span>
              </button>

              <button
                type="button"
                onClick={() => setInGameMenuOpen((v) => !v)}
                aria-label="Menü megnyitása"
                title="Menü (Esc)"
                className={`min-h-[44px] min-w-[44px] sm:h-10 sm:px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  inGameMenuOpen
                    ? 'bg-amber-400 text-[#0B1120] border-amber-400 font-semibold'
                    : 'bg-[#0B1120]/88 hover:bg-[#131C31] text-slate-200 border-white/12'
                }`}
              >
                <Menu className="w-4 h-4" />
                <span className="hidden lg:inline">Menü</span>
              </button>
            </div>
          </div>

          {/* Collapsible Drawer Popovers */}
          {activeDrawer !== 'none' && (
            <div
              className={`fixed left-1/2 -translate-x-1/2 z-30 w-[min(460px,92vw)] max-h-[calc(100dvh-7.5rem)] overflow-y-auto arena-scroll bg-[#0B1120]/94 border border-white/15 rounded-2xl p-4 shadow-2xl ${
                controlMode === 'touch' ? 'top-16' : 'bottom-24'
              }`}
            >
              {activeDrawer === 'leaderboard' ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <h2 className="font-display text-sm font-bold text-white">
                      {snapshot.roomName} · Ranglista ({snapshot.players.length}/{snapshot.maxPlayers})
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveDrawer('none')}
                      className="text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      Bezárás
                    </button>
                  </div>
                  <div className="max-h-56 overflow-y-auto arena-scroll divide-y divide-white/8">
                    {snapshot.players.map((p, idx) => {
                      const isMe = p.id === myPlayerId;
                      return (
                        <div
                          key={p.id}
                          className={`py-2 px-2 rounded-lg flex items-center justify-between gap-3 ${
                            isMe ? 'bg-white/8' : ''
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="font-mono-tabular text-xs text-slate-400 w-5">
                              {idx + 1}.
                            </span>
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: p.color }}
                            />
                            <span
                              className={`text-sm truncate ${
                                isMe ? 'font-semibold text-amber-300' : 'text-slate-200'
                              }`}
                            >
                              {p.username}
                            </span>
                            {p.vehicleId && (
                              <Car className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                            )}
                          </div>
                          <span className="font-mono-tabular text-sm font-bold text-emerald-400 shrink-0">
                            ${p.score}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <h2 className="font-display text-sm font-bold text-white">
                      Szoba chat · {snapshot.roomId}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveDrawer('none')}
                      className="text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                      Bezárás
                    </button>
                  </div>
                  <div className="max-h-44 overflow-y-auto arena-scroll space-y-1.5 pr-1">
                    {chatMessages.length === 0 ? (
                      <p className="text-xs text-slate-500 py-2">Még nincs üzenet.</p>
                    ) : (
                      chatMessages.map((m) => (
                        <div key={m.id} className="text-xs sm:text-sm leading-snug break-words">
                          {m.isSystem ? (
                            <span className="text-slate-400">{m.text}</span>
                          ) : (
                            <>
                              <span className="font-semibold mr-1.5" style={{ color: m.color }}>
                                {m.username}:
                              </span>
                              <span className="text-slate-200">{m.text}</span>
                            </>
                          )}
                        </div>
                      ))
                    )}
                    <div ref={chatBottomRef} />
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {['Szép!', 'Vigyázz!', 'Verseny?', 'GG!'].map((phrase) => (
                      <button
                        key={phrase}
                        type="button"
                        onClick={() => handleSendChat(phrase)}
                        className="py-1 px-2 rounded-md bg-[#131C31] hover:bg-white/10 border border-white/10 text-xs text-slate-200 cursor-pointer"
                      >
                        {phrase}
                      </button>
                    ))}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSendChat(chatInput);
                      setChatInput('');
                    }}
                    className="flex items-center gap-2"
                  >
                    <input
                      ref={chatInputRef}
                      type="text"
                      maxLength={120}
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Üzenet a többieknek..."
                      className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-[#131C31] border border-white/15 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="submit"
                      aria-label="Küldés"
                      className="h-9 w-9 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#0B1120] inline-flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}

          {/* Center Aim Crosshair + Hitmarker when on foot */}
          {!myCar && !anyInGameOverlayOpen && (
            <div className="fixed inset-0 z-10 pointer-events-none flex items-center justify-center">
              <div className="relative w-7 h-7 flex items-center justify-center">
                <span
                  className={`absolute top-0 w-0.5 h-2 rounded-full transition-colors ${
                    hitMarkerActive ? 'bg-rose-400' : 'bg-white/85'
                  }`}
                />
                <span
                  className={`absolute bottom-0 w-0.5 h-2 rounded-full transition-colors ${
                    hitMarkerActive ? 'bg-rose-400' : 'bg-white/85'
                  }`}
                />
                <span
                  className={`absolute left-0 h-0.5 w-2 rounded-full transition-colors ${
                    hitMarkerActive ? 'bg-rose-400' : 'bg-white/85'
                  }`}
                />
                <span
                  className={`absolute right-0 h-0.5 w-2 rounded-full transition-colors ${
                    hitMarkerActive ? 'bg-rose-400' : 'bg-white/85'
                  }`}
                />
                <span
                  className={`w-1 h-1 rounded-full ${
                    hitMarkerActive ? 'bg-amber-300 scale-150' : 'bg-amber-400/90'
                  }`}
                />
              </div>
            </div>
          )}

          {/* Compact Elimination Feed Banner */}
          {elimNotice && (
            <div className="fixed top-16 left-1/2 -translate-x-1/2 z-20 pointer-events-none px-3.5 py-1.5 rounded-xl bg-[#0B1120]/90 border border-rose-400/40 text-xs font-semibold text-white shadow-xl whitespace-nowrap">
              {elimNotice}
            </div>
          )}

          {/* Device-Adaptive Controls: Touch Joystick/Pedals vs Desktop Bottom Dock */}
          {controlMode === 'touch' ? (
            <TouchControlsOverlay
              inCar={Boolean(myCar)}
              nearEmptyCar={nearestEmptyCar}
              staminaRatio={staminaRatio}
              speedKmh={speedKmh}
              weapon={myWeapon}
              ammo={myAmmo}
              maxAmmo={myMaxAmmo}
              reloading={myReloading}
              virtualInputRef={virtualInputRef}
              onJump={handleJump}
              onToggleVehicle={handleToggleVehicle}
              onCycleWeapon={handleCycleWeapon}
              onReload={handleReload}
            />
          ) : (
            <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center gap-1.5 max-w-[96vw]">
              <button
                type="button"
                onClick={() => setDockCollapsed((v) => !v)}
                className="px-3 py-1 rounded-t-lg bg-[#0B1120]/88 border border-b-0 border-white/12 text-xs text-slate-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                {dockCollapsed ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>Kezelőpult</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Elrejtés</span>
                  </>
                )}
              </button>

              {!dockCollapsed && (
                <div className="bg-[#0B1120]/90 border border-white/14 rounded-2xl px-3.5 py-2 shadow-2xl flex flex-wrap items-center justify-center gap-2.5">
                  {myCar ? (
                    <div className="flex items-center gap-3 pr-2 border-r border-white/12">
                      <span className="font-mono-tabular text-base font-bold text-amber-400 min-w-[4.8rem]">
                        {speedKmh} km/h
                      </span>
                      <button
                        type="button"
                        onClick={handleToggleVehicle}
                        className="h-9 px-3 rounded-lg bg-[#131C31] hover:bg-white/10 border border-white/12 text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <Car className="w-3.5 h-3.5 text-sky-400" />
                        <span>Kiszállás (F)</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-1 pr-2 border-r border-white/12">
                        {WEAPON_LIST.map((w) => {
                          const active = myWeapon === w.id;
                          return (
                            <button
                              key={w.id}
                              type="button"
                              onClick={() => handleSelectWeapon(w.id)}
                              title={`${w.label} (${w.key})`}
                              className={`h-9 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                                active
                                  ? 'bg-amber-400 text-[#0B1120] border-amber-300'
                                  : 'bg-[#131C31] text-slate-300 border-white/10 hover:bg-white/10 hover:text-white'
                              }`}
                            >
                              <span
                                className={`font-mono-tabular text-[10px] ${
                                  active ? 'text-[#0B1120]/75' : 'text-slate-500'
                                }`}
                              >
                                {w.key}
                              </span>
                              <span>{w.shortLabel}</span>
                            </button>
                          );
                        })}
                      </div>

                      {myMaxAmmo > 0 && (
                        <div className="flex items-center gap-2 pr-2 border-r border-white/12">
                          <span
                            className={`font-mono-tabular text-xs font-bold whitespace-nowrap ${
                              myReloading
                                ? 'text-sky-300'
                                : myAmmo === 0
                                  ? 'text-rose-400'
                                  : 'text-amber-300'
                            }`}
                          >
                            {myReloading ? 'Töltés...' : `${myAmmo} / ${myMaxAmmo}`}
                          </span>
                          <button
                            type="button"
                            onClick={handleReload}
                            disabled={myReloading || myAmmo >= myMaxAmmo}
                            title="Újratöltés (R)"
                            className="h-8 px-2 rounded-lg bg-[#131C31] hover:bg-white/10 disabled:opacity-40 border border-white/12 text-xs text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCw className={`w-3.5 h-3.5 ${myReloading ? 'animate-spin' : ''}`} />
                            <span>R</span>
                          </button>
                        </div>
                      )}

                      <div className="flex items-center gap-2 pr-2 border-r border-white/12">
                        <div
                          className="h-9 px-2.5 rounded-lg bg-[#131C31] border border-white/12 inline-flex items-center gap-2"
                          title="Sprint tartása: Shift"
                        >
                          <Zap
                            className={`w-3.5 h-3.5 ${
                              me?.isSprinting
                                ? 'text-amber-300'
                                : staminaPct < 20
                                  ? 'text-rose-400'
                                  : 'text-sky-400'
                            }`}
                          />
                          <div className="w-16 h-2 rounded-full bg-slate-800 overflow-hidden border border-white/10">
                            <div
                              className={`h-full transition-all duration-75 ${
                                me?.isSprinting
                                  ? 'bg-amber-400'
                                  : staminaPct < 20
                                    ? 'bg-rose-400'
                                    : 'bg-sky-400'
                              }`}
                              style={{ width: `${staminaPct}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-semibold text-slate-300">Shift</span>
                        </div>

                        <button
                          type="button"
                          onClick={handleJump}
                          title="Ugrás (Szóköz)"
                          className="h-9 px-2.5 rounded-lg bg-[#131C31] hover:bg-white/10 border border-white/12 text-slate-200 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5 text-sky-400" />
                          <span>Ugrás</span>
                        </button>
                      </div>
                    </>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setActiveDrawer((d) => (d === 'leaderboard' ? 'none' : 'leaderboard'))
                      }
                      className={`h-9 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                        activeDrawer === 'leaderboard'
                          ? 'bg-amber-400 text-[#0B1120] border-amber-400 font-semibold'
                          : 'bg-[#131C31] text-slate-200 border-white/12 hover:bg-white/10'
                      }`}
                    >
                      <Trophy className="w-3.5 h-3.5" />
                      <span>Ranglista</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveDrawer((d) => (d === 'chat' ? 'none' : 'chat'))}
                      title="Chat megnyitása (T)"
                      className={`h-9 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                        activeDrawer === 'chat'
                          ? 'bg-amber-400 text-[#0B1120] border-amber-400 font-semibold'
                          : 'bg-[#131C31] text-slate-200 border-white/12 hover:bg-white/10'
                      }`}
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Chat (T)</span>
                    </button>
                  </div>

                  <span className="hidden xl:inline text-xs text-slate-400 pl-2 border-l border-white/12 whitespace-nowrap">
                    WASD: mozgás · Shift: sprint · Szóköz: ugrás · T: chat · 1-6: fegyver · F: autó · Esc: menü
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Frameless In-Game Esc Menu */}
          {inGameMenuOpen && !editingProfile && (
            <div
              className="fixed inset-0 z-40 flex items-center justify-start p-3 sm:p-5 sm:pl-8 overflow-hidden"
              onClick={handleResumeGame}
            >
              <FitViewportBox
                align="left"
                paddingX={24}
                paddingY={16}
                onClick={(e) => e.stopPropagation()}
                className="w-[min(420px,calc(100vw-1.5rem))] drop-shadow-[0_1px_4px_rgba(0,0,0,0.88)]"
              >
                <div className="px-3 pt-1 pb-1.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="font-display text-lg font-extrabold text-white tracking-tight leading-none">
                      Menü
                    </h2>
                    <div className="mt-1 text-[11px] text-slate-200 truncate">
                      {snapshot.roomName} · {snapshot.mapName} · {snapshot.roomId} · {snapshot.players.length}/
                      {snapshot.maxPlayers} fő
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Folytatás"
                    onClick={handleResumeGame}
                    className="w-8 h-8 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 text-slate-200 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="px-3 py-1.5 space-y-2">
                  <button
                    type="button"
                    onClick={handleResumeGame}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-[#0B1120] font-extrabold text-sm flex items-center justify-between gap-3 transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Play className="w-4 h-4 fill-current" />
                      Folytatás
                    </span>
                    <span className="text-xs font-bold opacity-80">Esc</span>
                  </button>

                  <button
                    type="button"
                    onClick={openProfileEditor}
                    className="w-full min-h-[40px] px-3.5 py-2 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 hover:border-sky-400/50 text-white flex items-center justify-between gap-3 transition-colors cursor-pointer text-left"
                  >
                    <span className="inline-flex items-center gap-2 text-sm font-bold">
                      <UserCog className="w-4 h-4 text-sky-400 shrink-0" />
                      Játékos szerkesztése
                    </span>
                    <span className="text-xs text-slate-400">Megjelenés</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setInGameMenuOpen(false);
                        setActiveDrawer('leaderboard');
                      }}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 text-xs font-bold text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Trophy className="w-3.5 h-3.5 text-amber-400" />
                      Ranglista
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setInGameMenuOpen(false);
                        setActiveDrawer('chat');
                      }}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 text-xs font-bold text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-sky-400" />
                      Szoba chat
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className="w-full min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 text-xs font-bold text-slate-200 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      {copiedLink ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-slate-400" />
                      )}
                      {copiedLink ? 'Meghívó link másolva' : 'Meghívó link másolása'}
                    </span>
                    <span className="font-mono-tabular text-slate-400">{snapshot.roomId}</span>
                  </button>

                  <div className="pt-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-slate-100">Vezérlés</span>
                      <button
                        type="button"
                        onClick={toggleControlMode}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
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

                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-slate-100">Hanghatások</span>
                      <button
                        type="button"
                        onClick={handleToggleMute}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {muted ? (
                          <>
                            <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                            <span>Némítva</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Bekapcsolva</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={handleLeaveRoom}
                      className="w-full min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#141D33]/95 hover:bg-rose-950/80 border border-white/12 hover:border-rose-500/40 text-xs font-bold text-slate-200 hover:text-rose-200 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Kilépés a főmenübe</span>
                    </button>
                  </div>

                  <div className="pt-0.5 text-center text-[11px] text-slate-200 leading-tight">
                    {controlMode === 'touch'
                      ? 'Joystick · Sprint és ugrás · Lövés és fegyverváltás · Ujjhúzás kamera'
                      : 'WASD: mozgás · Shift: sprint · Szóköz: ugrás · T: chat · Bal klikk: lövés · Görgő: belső nézet'}
                  </div>
                </div>
              </FitViewportBox>
            </div>
          )}
        </>
      )}

      {/* Frameless Live Profile Edit Menu */}
      {editingProfile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-start p-3 sm:p-5 sm:pl-8 overflow-hidden"
          onClick={() => setEditingProfile(false)}
        >
          <FitViewportBox
            align="left"
            paddingX={24}
            paddingY={16}
            onClick={(e) => e.stopPropagation()}
            className="w-[min(420px,calc(100vw-1.5rem))] drop-shadow-[0_1px_4px_rgba(0,0,0,0.88)]"
          >
            <form onSubmit={handleSaveProfile} className="p-3 space-y-3">
            <div className="flex items-center justify-between pb-0.5">
              <h2 className="font-display text-lg font-extrabold text-white">Profil módosítása</h2>
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="px-2.5 py-1 rounded-md bg-[#141D33]/95 border border-white/15 text-xs font-semibold text-slate-200 hover:text-white cursor-pointer"
              >
                Mégse
              </button>
            </div>

            <div className="space-y-1">
              <label htmlFor="edit-username" className="block text-xs font-semibold text-slate-200">
                Felhasználónév
              </label>
              <input
                id="edit-username"
                type="text"
                maxLength={16}
                autoFocus
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#131C31] border border-white/15 text-white text-sm focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="space-y-1">
              <span className="block text-xs font-semibold text-slate-200">Szín</span>
              <div className="grid grid-cols-6 gap-1.5">
                {PLAYER_COLORS.map((c) => {
                  const active = editColor.toLowerCase() === c.hex.toLowerCase();
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-label={c.label}
                      onClick={() => setEditColor(c.hex)}
                      className={`h-8 rounded-lg border cursor-pointer flex items-center justify-center ${
                        active ? 'border-white ring-2 ring-white/30' : 'border-white/10'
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
              <span className="block text-xs font-semibold text-slate-200">Öltözet</span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {CHARACTER_STYLES.map((s) => {
                  const active = editStyle === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setEditStyle(s.id)}
                      className={`py-2 px-2 rounded-lg border text-xs font-medium cursor-pointer truncate ${
                        active
                          ? 'bg-white/12 border-amber-400/70 text-white'
                          : 'bg-[#131C31] border-white/10 text-slate-400'
                      }`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="h-9 px-3.5 rounded-lg bg-[#141D33]/95 hover:bg-[#1C2845] border border-white/15 text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
              >
                Mégse
              </button>
              <button
                type="submit"
                disabled={editUsername.trim().length < 2}
                className="h-9 px-4 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-[#0B1120] text-xs font-semibold cursor-pointer"
              >
                Mentés
              </button>
            </div>
          </form>
          </FitViewportBox>
        </div>
      )}
    </div>
  );
}
