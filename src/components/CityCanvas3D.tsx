import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CAR_INTERACT_DISTANCE,
  WEAPONS,
  WEAPON_LIST,
  distanceToVehicleHull,
} from '../shared/gameTypes.ts';
import type {
  GameEventNotice,
  PickupState,
  PlayerState,
  RoomSnapshot,
  VehicleState,
  WeaponId,
  WorldDefinition,
} from '../shared/gameTypes.ts';
import { MAP_PRESETS } from '../shared/mapPresets.ts';
import {
  buildCityEnvironment,
  createCharacterMesh,
  createPickupMesh,
  createVehicleMesh,
  createWeaponMesh,
} from '../three/models.ts';
import type { CharacterRig, CityEnvironmentHandle, VehicleRig } from '../three/models.ts';
import {
  createEnterCarPromptCanvas,
  createNameplateCanvas,
  drawEnterCarPromptCanvas,
  drawNameplateCanvas,
} from '../three/proceduralTextures.ts';
import type { ControlMode } from '../utils/deviceDetection.ts';

import type { VirtualControlState } from './TouchControlsOverlay.tsx';

interface CityCanvas3DProps {
  mode: 'menu' | 'game';
  world?: WorldDefinition;
  controlMode?: ControlMode;
  menuOpen?: boolean;
  snapshot: RoomSnapshot | null;
  myPlayerId: string;
  eventsQueueRef: React.MutableRefObject<GameEventNotice[]>;
  virtualInputRef: React.MutableRefObject<VirtualControlState>;
  onSendInput: (input: {
    moveX: number;
    moveZ: number;
    forward: number;
    turn: number;
    handbrake: boolean;
    sprint: boolean;
  }) => void;
  onJump: () => void;
  onOpenChat?: () => void;
  onToggleVehicle: () => void;
  onShoot: (dir: { dirX: number; dirY: number; dirZ: number }) => void;
  onSelectWeapon: (weapon: WeaponId) => void;
  onReload: () => void;
  onHitFeedback?: () => void;
  onEscapeToggle?: () => void;
  onOpenMenuFromUnlock?: () => void;
  onSceneReady?: () => void;
}

interface InterpPlayer {
  x: number;
  y: number;
  z: number;
  yaw: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  state: PlayerState;
  rig: CharacterRig;
  nameSprite: THREE.Sprite;
  nameCanvas: HTMLCanvasElement;
  nameTex: THREE.CanvasTexture;
  lastLabelKey: string;
  walkPhase: number;
  muzzleTimer: number;
  recoilTimer: number;
}

interface InterpVehicle {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  targetPitch: number;
  targetRoll: number;
  state: VehicleState;
  rig: VehicleRig;
}

interface BurstEffect {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  expandScale: number;
}

interface TracerEffect {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
}

interface SparkEffect {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

const _camPos = new THREE.Vector3();
const _camLook = new THREE.Vector3();
const _aimDir = new THREE.Vector3();
const _aimTarget = new THREE.Vector3();
const _muzzleOrigin = new THREE.Vector3();
const _tracerVec = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

export function CityCanvas3D({
  mode,
  world = MAP_PRESETS.budapest,
  controlMode = 'desktop',
  menuOpen = false,
  snapshot,
  myPlayerId,
  eventsQueueRef,
  virtualInputRef,
  onSendInput,
  onJump,
  onOpenChat,
  onToggleVehicle,
  onShoot,
  onSelectWeapon,
  onReload,
  onHitFeedback,
  onEscapeToggle,
  onOpenMenuFromUnlock,
  onSceneReady,
}: CityCanvas3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const modeRef = useRef(mode);
  const worldRef = useRef(world);
  const rebuildWorldFnRef = useRef<((w: WorldDefinition) => void) | null>(null);
  const controlModeRef = useRef<ControlMode>(controlMode);
  const menuOpenRef = useRef(menuOpen);
  const snapshotRef = useRef(snapshot);
  const myIdRef = useRef(myPlayerId);
  const onSendInputRef = useRef(onSendInput);
  const onJumpRef = useRef(onJump);
  const onOpenChatRef = useRef(onOpenChat);
  const onToggleVehicleRef = useRef(onToggleVehicle);
  const onShootRef = useRef(onShoot);
  const onSelectWeaponRef = useRef(onSelectWeapon);
  const onReloadRef = useRef(onReload);
  const onHitFeedbackRef = useRef(onHitFeedback);
  const onEscapeToggleRef = useRef(onEscapeToggle);
  const onOpenMenuFromUnlockRef = useRef(onOpenMenuFromUnlock);
  const onSceneReadyRef = useRef(onSceneReady);
  const suppressUnlockMenuUntilRef = useRef(0);

  modeRef.current = mode;
  worldRef.current = world;
  controlModeRef.current = controlMode;
  menuOpenRef.current = menuOpen;
  snapshotRef.current = snapshot;
  myIdRef.current = myPlayerId;
  onSendInputRef.current = onSendInput;
  onJumpRef.current = onJump;
  onOpenChatRef.current = onOpenChat;
  onToggleVehicleRef.current = onToggleVehicle;
  onShootRef.current = onShoot;
  onSelectWeaponRef.current = onSelectWeapon;
  onReloadRef.current = onReload;
  onHitFeedbackRef.current = onHitFeedback;
  onEscapeToggleRef.current = onEscapeToggle;
  onOpenMenuFromUnlockRef.current = onOpenMenuFromUnlock;
  onSceneReadyRef.current = onSceneReady;

  useEffect(() => {
    rebuildWorldFnRef.current?.(world);
  }, [world]);

  const keysRef = useRef<Set<string>>(new Set());
  const cameraYawOffsetRef = useRef(0);
  const cameraPitchRef = useRef(0.36);
  const fpPitchRef = useRef(0);
  const cameraZoomScaleRef = useRef(1.0);
  const dampedZoomRef = useRef(1.0);
  const isFirstPersonRef = useRef(false);
  const prevCarYawRef = useRef<number | null>(null);
  const draggingCamRef = useRef(false);
  const camPointerIdRef = useRef<number | null>(null);
  const lastMouseXRef = useRef(0);
  const lastMouseYRef = useRef(0);
  const pointerLockedRef = useRef(false);
  const lastCamMoveAtRef = useRef(0);
  const lastUnlockAtRef = useRef(0);
  const mouseFiringRef = useRef(false);
  const lastFireTriggerAtRef = useRef(0);
  const fpRecoilRef = useRef(0);
  const fpMuzzleTimerRef = useRef(0);
  const lastSentRef = useRef({
    moveX: 0,
    moveZ: 0,
    forward: 0,
    turn: 0,
    handbrake: false,
    sprint: false,
    ts: 0,
  });

  // Release pointer lock & clear held keys whenever menus open or mode leaves active desktop play
  useEffect(() => {
    if (menuOpen || mode !== 'game' || controlMode !== 'desktop') {
      keysRef.current.clear();
      draggingCamRef.current = false;
      camPointerIdRef.current = null;
      mouseFiringRef.current = false;
      if (document.pointerLockElement) {
        try {
          document.exitPointerLock?.();
        } catch {
          // ignore
        }
      }
      if (mode === 'game' && menuOpen) {
        lastSentRef.current = {
          moveX: 0,
          moveZ: 0,
          forward: 0,
          turn: 0,
          handbrake: false,
          sprint: false,
          ts: performance.now(),
        };
        onSendInputRef.current({
          moveX: 0,
          moveZ: 0,
          forward: 0,
          turn: 0,
          handbrake: false,
          sprint: false,
        });
      }
    }
  }, [menuOpen, mode, controlMode]);

  // Keyboard controls + Esc menu toggle + Shift sprint + Space jump + T chat + Weapon hotkeys
  useEffect(() => {
    const isTyping = () => {
      const el = document.activeElement;
      if (!el) return false;
      const t = el.tagName.toLowerCase();
      return t === 'input' || t === 'textarea';
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (modeRef.current !== 'game') return;
      const code = e.code;

      if (code === 'Escape') {
        if (performance.now() - lastUnlockAtRef.current < 180) {
          e.preventDefault();
          return;
        }
        e.preventDefault();
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        onEscapeToggleRef.current?.();
        return;
      }

      if (menuOpenRef.current || isTyping()) return;

      if (code === 'KeyT') {
        e.preventDefault();
        suppressUnlockMenuUntilRef.current = performance.now() + 350;
        onOpenChatRef.current?.();
        return;
      }

      if (
        code === 'KeyW' ||
        code === 'KeyA' ||
        code === 'KeyS' ||
        code === 'KeyD' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'ShiftLeft' ||
        code === 'ShiftRight' ||
        code === 'Space'
      ) {
        e.preventDefault();
        const wasHeld = keysRef.current.has(code);
        keysRef.current.add(code);
        if (code === 'Space' && !wasHeld) {
          const me = snapshotRef.current?.players.find((p) => p.id === myIdRef.current);
          if (!me?.vehicleId) {
            onJumpRef.current();
          }
        }
      } else if (code === 'KeyF' || code === 'KeyE') {
        e.preventDefault();
        onToggleVehicleRef.current();
      } else if (code === 'KeyR') {
        e.preventDefault();
        onReloadRef.current();
      } else if (code === 'KeyQ') {
        e.preventDefault();
        const me = snapshotRef.current?.players.find((p) => p.id === myIdRef.current);
        const curIdx = me ? WEAPON_LIST.findIndex((w) => w.id === me.weapon) : 0;
        const nextSpec = WEAPON_LIST[(curIdx + 1) % WEAPON_LIST.length];
        onSelectWeaponRef.current(nextSpec.id);
      } else if (
        code === 'Digit1' ||
        code === 'Digit2' ||
        code === 'Digit3' ||
        code === 'Digit4' ||
        code === 'Digit5' ||
        code === 'Digit6'
      ) {
        const idx = Number(code.slice(5)) - 1;
        const spec = WEAPON_LIST[idx];
        if (spec) {
          e.preventDefault();
          onSelectWeaponRef.current(spec.id);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onBlur = () => {
      keysRef.current.clear();
      draggingCamRef.current = false;
      camPointerIdRef.current = null;
      mouseFiringRef.current = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Main WebGL mount (initialized once)
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const skyColor = new THREE.Color(0x162238);
    scene.background = skyColor;
    scene.fog = new THREE.FogExp2(0x162238, 0.0048);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      64,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.14,
      500
    );
    scene.add(camera);

    // First-person weapon viewmodel rig attached to camera
    const fpWeaponRoot = new THREE.Group();
    fpWeaponRoot.position.set(0.25, -0.24, -0.46);
    fpWeaponRoot.visible = false;
    camera.add(fpWeaponRoot);

    const fpWeaponMeshes: Partial<Record<WeaponId, THREE.Group>> = {};
    for (const spec of WEAPON_LIST) {
      if (spec.id === 'fists') continue;
      const wMesh = createWeaponMesh(spec.id);
      wMesh.rotation.y = Math.PI;
      wMesh.scale.setScalar(1.06);
      wMesh.visible = false;
      wMesh.traverse((obj) => {
        obj.frustumCulled = false;
      });
      fpWeaponRoot.add(wMesh);
      fpWeaponMeshes[spec.id] = wMesh;
    }

    // 3-Point Warm Sunset / Cool Sky Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.85);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffedd5, 1.85);
    keyLight.position.set(65, 95, 45);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 10;
    keyLight.shadow.camera.far = 260;
    const d = 95;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    rimLight.position.set(-70, 40, -60);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    let activeEnvHandle: CityEnvironmentHandle = buildCityEnvironment(
      scene,
      maxAniso,
      worldRef.current
    );
    rebuildWorldFnRef.current = (nextWorld: WorldDefinition) => {
      activeEnvHandle.dispose();
      activeEnvHandle = buildCityEnvironment(scene, maxAniso, nextWorld);
    };

    // Static menu showcase cars (shown in Minecraft-style rotating panorama when no room joined yet)
    const demoCars: VehicleRig[] = [
      createVehicleMesh('coupe', '#F59E0B'),
      createVehicleMesh('muscle', '#38BDF8'),
      createVehicleMesh('taxi', '#FACC15'),
    ];
    demoCars[0].group.position.set(-8, 0, -14);
    demoCars[0].group.rotation.y = 0.6;
    demoCars[1].group.position.set(10, 0, -10);
    demoCars[1].group.rotation.y = -0.8;
    demoCars[2].group.position.set(-14, 0, 12);
    demoCars[2].group.rotation.y = 2.1;
    demoCars.forEach((dc) => scene.add(dc.group));

    // Pre-warm shaders on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const playerMap = new Map<string, InterpPlayer>();
    const vehicleMap = new Map<string, InterpVehicle>();
    const pickupMap = new Map<string, { state: PickupState; mesh: THREE.Group }>();
    const bursts: BurstEffect[] = [];
    const tracers: TracerEffect[] = [];
    const sparks: SparkEffect[] = [];

    const sharedTracerGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 6);
    const sharedSparkGeo = new THREE.BoxGeometry(0.085, 0.085, 0.085);

    let lastPromptVariant: 'key' | 'wheel' =
      controlModeRef.current === 'touch' ? 'wheel' : 'key';
    const enterPromptCanvas = createEnterCarPromptCanvas(lastPromptVariant);
    const enterPromptTex = new THREE.CanvasTexture(enterPromptCanvas);
    enterPromptTex.colorSpace = THREE.SRGBColorSpace;
    const enterPromptMat = new THREE.SpriteMaterial({
      map: enterPromptTex,
      depthTest: false,
    });
    const enterPromptSprite = new THREE.Sprite(enterPromptMat);
    enterPromptSprite.scale.set(1.5, 1.5, 1);
    enterPromptSprite.renderOrder = 20;
    enterPromptSprite.visible = false;
    scene.add(enterPromptSprite);

    const fireFromCurrentAim = () => {
      const me = playerMap.get(myIdRef.current);
      if (!me || me.state.vehicleId || menuOpenRef.current || modeRef.current !== 'game') return;
      const spec = WEAPONS[me.state.weapon];
      if (!spec) return;
      const nowMs = performance.now();
      if (nowMs - lastFireTriggerAtRef.current < Math.max(85, spec.cooldownMs * 0.9)) return;
      if (me.state.reloadingRemainingMs > 0) return;

      lastFireTriggerAtRef.current = nowMs;
      camera.getWorldDirection(_aimDir);
      if (!isFirstPersonRef.current) {
        _muzzleOrigin.set(me.x, me.y + 1.42, me.z);
        _aimTarget.copy(camera.position).addScaledVector(_aimDir, Math.min(60, Math.max(18, spec.range * 0.75)));
        _aimDir.copy(_aimTarget).sub(_muzzleOrigin).normalize();
      }
      onShootRef.current({
        dirX: _aimDir.x,
        dirY: _aimDir.y,
        dirZ: _aimDir.z,
      });
    };

    // Pointer Lock + drag fallback + scroll zoom + shooting controls in game mode
    const requestPointerLockSafe = () => {
      const el = renderer.domElement;
      if (
        modeRef.current !== 'game' ||
        menuOpenRef.current ||
        controlModeRef.current !== 'desktop'
      ) {
        return;
      }
      if (document.pointerLockElement === el || !el.requestPointerLock) return;
      try {
        const maybePromise = el.requestPointerLock() as unknown as Promise<void> | undefined;
        if (maybePromise && typeof maybePromise.catch === 'function') {
          maybePromise.catch(() => {
            // Pointer lock may be blocked in restricted iframes; drag fallback remains active
          });
        }
      } catch {
        // Drag fallback remains active
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (modeRef.current !== 'game' || menuOpenRef.current) return;
      if (controlModeRef.current === 'desktop' && e.button === 0) {
        requestPointerLockSafe();
        mouseFiringRef.current = true;
        fireFromCurrentAim();
      }
      if (camPointerIdRef.current !== null) return;
      camPointerIdRef.current = e.pointerId;
      draggingCamRef.current = true;
      lastMouseXRef.current = e.clientX;
      lastMouseYRef.current = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (document.pointerLockElement === renderer.domElement) return;
      if (!draggingCamRef.current || camPointerIdRef.current !== e.pointerId) return;
      if (menuOpenRef.current) return;
      const dx = e.clientX - lastMouseXRef.current;
      const dy = e.clientY - lastMouseYRef.current;
      lastMouseXRef.current = e.clientX;
      lastMouseYRef.current = e.clientY;
      cameraYawOffsetRef.current -= dx * 0.0065;
      if (isFirstPersonRef.current) {
        fpPitchRef.current = THREE.MathUtils.clamp(
          fpPitchRef.current - dy * 0.005,
          -1.52,
          1.52
        );
      } else {
        cameraPitchRef.current = THREE.MathUtils.clamp(
          cameraPitchRef.current + dy * 0.0045,
          -0.42,
          1.48
        );
      }
      lastCamMoveAtRef.current = performance.now();
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button === 0) {
        mouseFiringRef.current = false;
      }
      if (camPointerIdRef.current === e.pointerId) {
        camPointerIdRef.current = null;
        draggingCamRef.current = false;
      }
    };

    const onDocumentMouseMove = (e: MouseEvent) => {
      if (
        document.pointerLockElement !== renderer.domElement ||
        modeRef.current !== 'game' ||
        menuOpenRef.current
      ) {
        return;
      }
      const mx = THREE.MathUtils.clamp(e.movementX, -180, 180);
      const my = THREE.MathUtils.clamp(e.movementY, -180, 180);
      if (mx !== 0 || my !== 0) {
        cameraYawOffsetRef.current -= mx * 0.0028;
        if (isFirstPersonRef.current) {
          fpPitchRef.current = THREE.MathUtils.clamp(
            fpPitchRef.current - my * 0.0024,
            -1.52,
            1.52
          );
        } else {
          cameraPitchRef.current = THREE.MathUtils.clamp(
            cameraPitchRef.current + my * 0.0022,
            -0.42,
            1.48
          );
        }
        lastCamMoveAtRef.current = performance.now();
      }
    };

    const onPointerLockChange = () => {
      const nowLocked = document.pointerLockElement === renderer.domElement;
      const wasLocked = pointerLockedRef.current;
      pointerLockedRef.current = nowLocked;
      if (nowLocked) {
        draggingCamRef.current = false;
        camPointerIdRef.current = null;
      } else if (
        wasLocked &&
        modeRef.current === 'game' &&
        controlModeRef.current === 'desktop' &&
        !menuOpenRef.current &&
        performance.now() > suppressUnlockMenuUntilRef.current
      ) {
        lastUnlockAtRef.current = performance.now();
        onOpenMenuFromUnlockRef.current?.();
      }
    };

    const THIRD_PERSON_MIN_ZOOM = 0.36;
    const FIRST_PERSON_ZOOM = 0.16;

    const onWheel = (e: WheelEvent) => {
      if (modeRef.current !== 'game' || menuOpenRef.current) return;
      e.preventDefault();
      const rawDelta =
        e.deltaMode === 1
          ? e.deltaY * 18
          : e.deltaMode === 2
            ? e.deltaY * 120
            : e.deltaY;
      if (rawDelta === 0) return;
      const clampedDelta = THREE.MathUtils.clamp(rawDelta, -180, 180);

      if (isFirstPersonRef.current) {
        if (clampedDelta > 0) {
          isFirstPersonRef.current = false;
          cameraZoomScaleRef.current = 0.44;
          cameraPitchRef.current = THREE.MathUtils.clamp(
            0.34 - fpPitchRef.current * 0.45,
            0.12,
            0.85
          );
        }
        return;
      }

      const nextScale = cameraZoomScaleRef.current * Math.exp(clampedDelta * 0.0011);
      if (clampedDelta < 0 && nextScale <= THIRD_PERSON_MIN_ZOOM) {
        isFirstPersonRef.current = true;
        cameraZoomScaleRef.current = FIRST_PERSON_ZOOM;
        fpPitchRef.current = THREE.MathUtils.clamp(
          (0.32 - cameraPitchRef.current) * 0.6,
          -0.55,
          0.55
        );
      } else {
        cameraZoomScaleRef.current = THREE.MathUtils.clamp(
          nextScale,
          THIRD_PERSON_MIN_ZOOM,
          2.25
        );
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    document.addEventListener('mousemove', onDocumentMouseMove);
    document.addEventListener('pointerlockchange', onPointerLockChange);

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    const clock = new THREE.Clock();
    let menuPanoramaAngle = 0.4;
    let frameId = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function syncEntities(snap: RoomSnapshot, dt: number, elapsed: number) {
      // Vehicles (3D position + slope pitch/roll)
      const activeVehicleIds = new Set<string>();
      for (const v of snap.vehicles) {
        activeVehicleIds.add(v.id);
        const vy = v.y ?? 0;
        const vPitch = v.pitch ?? 0;
        const vRoll = v.roll ?? 0;
        let entry = vehicleMap.get(v.id);
        if (!entry) {
          const rig = createVehicleMesh(v.model, v.color);
          rig.group.rotation.order = 'YXZ';
          rig.group.position.set(v.x, vy, v.z);
          rig.group.rotation.set(-vPitch, v.yaw, vRoll);
          scene.add(rig.group);
          entry = {
            x: v.x,
            y: vy,
            z: v.z,
            yaw: v.yaw,
            pitch: vPitch,
            roll: vRoll,
            targetX: v.x,
            targetY: vy,
            targetZ: v.z,
            targetYaw: v.yaw,
            targetPitch: vPitch,
            targetRoll: vRoll,
            state: v,
            rig,
          };
          vehicleMap.set(v.id, entry);
        } else {
          entry.targetX = v.x;
          entry.targetY = vy;
          entry.targetZ = v.z;
          entry.targetYaw = v.yaw;
          entry.targetPitch = vPitch;
          entry.targetRoll = vRoll;
          entry.state = v;
        }

        const dampFactor = 1 - Math.exp(-15 * dt);
        entry.x += (entry.targetX - entry.x) * dampFactor;
        entry.y += (entry.targetY - entry.y) * dampFactor;
        entry.z += (entry.targetZ - entry.z) * dampFactor;
        entry.yaw = lerpAngle(entry.yaw, entry.targetYaw, dampFactor);
        entry.pitch += (entry.targetPitch - entry.pitch) * dampFactor;
        entry.roll += (entry.targetRoll - entry.roll) * dampFactor;

        entry.rig.group.position.set(entry.x, entry.y, entry.z);
        entry.rig.group.rotation.order = 'YXZ';
        entry.rig.group.rotation.set(-entry.pitch, entry.yaw, entry.roll);

        // Wheel spin & steering
        const spin = v.speed * dt * 2.1;
        entry.rig.wheels.forEach((w) => {
          w.rotation.x += spin;
        });
        entry.rig.frontLeftPivot.rotation.y = v.steerAngle;
        entry.rig.frontRightPivot.rotation.y = v.steerAngle;

        // First-person cockpit visibility when local player drives this car
        const isMyFpCar = isFirstPersonRef.current && v.driverId === myIdRef.current;
        entry.rig.cabin.visible = !isMyFpCar;
        entry.rig.glass.visible = !isMyFpCar;
        if (entry.rig.roofSign) {
          entry.rig.roofSign.visible = !isMyFpCar;
        }
        entry.rig.cockpitGroup.visible = isMyFpCar;
        entry.rig.steeringWheelPivot.rotation.z = -v.steerAngle * 2.4;
      }

      for (const [id, entry] of vehicleMap.entries()) {
        if (!activeVehicleIds.has(id)) {
          scene.remove(entry.rig.group);
          vehicleMap.delete(id);
        }
      }

      // Players (3D height + jump & sprint animation)
      const activePlayerIds = new Set<string>();
      for (const p of snap.players) {
        activePlayerIds.add(p.id);
        const isMe = p.id === myIdRef.current;
        const py = p.y ?? 0;
        const hpRatio = Math.max(0, Math.min(1, (p.hp ?? 100) / (p.maxHp || 100)));
        const labelKey = `${p.username}|${isMe}|${Math.round(p.hp ?? 100)}|${p.lastChatText || ''}`;
        let entry = playerMap.get(p.id);

        if (!entry) {
          const rig = createCharacterMesh(p.color, p.style);
          const nameCanvas = createNameplateCanvas(p.username, isMe, p.lastChatText, hpRatio);
          const nameTex = new THREE.CanvasTexture(nameCanvas);
          nameTex.colorSpace = THREE.SRGBColorSpace;
          const spriteMat = new THREE.SpriteMaterial({ map: nameTex, depthTest: false });
          const nameSprite = new THREE.Sprite(spriteMat);
          nameSprite.scale.set(4.2, 1.32, 1);
          nameSprite.position.set(0, 2.75, 0);
          rig.group.add(nameSprite);

          rig.group.position.set(p.x, py, p.z);
          rig.group.rotation.y = p.yaw;
          scene.add(rig.group);

          entry = {
            x: p.x,
            y: py,
            z: p.z,
            yaw: p.yaw,
            targetX: p.x,
            targetY: py,
            targetZ: p.z,
            targetYaw: p.yaw,
            state: p,
            rig,
            nameSprite,
            nameCanvas,
            nameTex,
            lastLabelKey: labelKey,
            walkPhase: 0,
            muzzleTimer: 0,
            recoilTimer: 0,
          };
          playerMap.set(p.id, entry);
        } else {
          if (Math.hypot(p.x - entry.x, p.z - entry.z) > 25) {
            entry.x = p.x;
            entry.y = py;
            entry.z = p.z;
          }
          entry.targetX = p.x;
          entry.targetY = py;
          entry.targetZ = p.z;
          entry.targetYaw = p.yaw;
          entry.state = p;

          if (entry.lastLabelKey !== labelKey) {
            entry.lastLabelKey = labelKey;
            drawNameplateCanvas(entry.nameCanvas, p.username, isMe, p.lastChatText, hpRatio);
            entry.nameTex.needsUpdate = true;
          }
          entry.rig.torsoMat.color.set(p.color);
        }

        const dampFactor = 1 - Math.exp(-16 * dt);
        const yDampFactor = 1 - Math.exp(-20 * dt);
        entry.x += (entry.targetX - entry.x) * dampFactor;
        entry.y += (entry.targetY - entry.y) * yDampFactor;
        entry.z += (entry.targetZ - entry.z) * dampFactor;
        entry.yaw = lerpAngle(entry.yaw, entry.targetYaw, dampFactor);
        entry.muzzleTimer = Math.max(0, entry.muzzleTimer - dt);
        entry.recoilTimer = Math.max(0, entry.recoilTimer - dt);

        // Sync 3rd-person equipped weapon mesh & muzzle flash
        const activeWeapon = p.weapon || 'pistol';
        entry.rig.activeWeapon = activeWeapon;
        for (const [wid, wMesh] of Object.entries(entry.rig.weaponMeshes)) {
          if (!wMesh) continue;
          const isEquipped = wid === activeWeapon;
          wMesh.visible = isEquipped;
          if (isEquipped) {
            const mf = wMesh.getObjectByName('muzzleFlash');
            if (mf) mf.visible = entry.muzzleTimer > 0;
          }
        }

        if (isMe && isFirstPersonRef.current) {
          // First-person view: hide own body & nameplate so camera never clips inside self
          entry.rig.group.position.set(entry.x, entry.y, entry.z);
          entry.rig.group.rotation.y = entry.yaw;
          entry.rig.bodyGroup.visible = false;
          entry.nameSprite.visible = false;
          const spd = Math.hypot(p.vx, p.vz);
          if (!p.vehicleId && p.grounded !== false && spd > 0.6) {
            entry.walkPhase += dt * spd * (p.isSprinting ? 1.35 : 1.15);
          }
        } else if (p.vehicleId) {
          // Inside car: hide character body completely, keep only nameplate above car roof
          entry.rig.group.position.set(entry.x, entry.y, entry.z);
          entry.rig.bodyGroup.visible = false;
          entry.nameSprite.visible = true;
          entry.nameSprite.position.set(0, 2.55, 0);
        } else {
          entry.rig.group.position.set(entry.x, entry.y, entry.z);
          entry.rig.group.rotation.y = entry.yaw;
          entry.rig.bodyGroup.visible = true;
          entry.rig.shieldRing.visible = p.shieldRemainingMs > 0;
          entry.nameSprite.visible = true;
          entry.nameSprite.position.set(0, 2.75, 0);

          const spd = Math.hypot(p.vx, p.vz);
          const holdingGun = activeWeapon !== 'fists';
          if (p.grounded === false) {
            // Mid-air jump pose
            entry.rig.leftLeg.rotation.x = 0.42;
            entry.rig.rightLeg.rotation.x = -0.35;
            if (holdingGun) {
              entry.rig.rightArm.rotation.x = -Math.PI * 0.48 - entry.recoilTimer * 1.45;
              entry.rig.leftArm.rotation.x = -0.55;
            } else {
              entry.rig.leftArm.rotation.x = -0.65;
              entry.rig.rightArm.rotation.x = -0.65 - entry.recoilTimer * 4.5;
            }
          } else if (spd > 0.6) {
            entry.walkPhase += dt * spd * (p.isSprinting ? 1.35 : 1.15);
            const swingAmp = p.isSprinting ? 0.85 : 0.65;
            const swing = Math.sin(entry.walkPhase) * swingAmp;
            entry.rig.leftLeg.rotation.x = swing;
            entry.rig.rightLeg.rotation.x = -swing;
            if (holdingGun) {
              entry.rig.rightArm.rotation.x = -Math.PI * 0.48 - entry.recoilTimer * 1.45;
              entry.rig.leftArm.rotation.x = -Math.PI * 0.24 - swing * 0.2;
            } else {
              entry.rig.leftArm.rotation.x = -swing * 0.85;
              entry.rig.rightArm.rotation.x = swing * 0.85 - entry.recoilTimer * 5.2;
            }
          } else {
            entry.rig.leftLeg.rotation.x *= 0.85;
            entry.rig.rightLeg.rotation.x *= 0.85;
            if (holdingGun) {
              entry.rig.rightArm.rotation.x = -Math.PI * 0.48 - entry.recoilTimer * 1.45;
              entry.rig.leftArm.rotation.x = -Math.PI * 0.22;
            } else {
              entry.rig.leftArm.rotation.x *= 0.85;
              entry.rig.rightArm.rotation.x =
                entry.recoilTimer > 0
                  ? -entry.recoilTimer * 6.5
                  : entry.rig.rightArm.rotation.x * 0.85;
            }
          }
        }
      }

      for (const [id, entry] of playerMap.entries()) {
        if (!activePlayerIds.has(id)) {
          scene.remove(entry.rig.group);
          entry.nameTex.dispose();
          playerMap.delete(id);
        }
      }

      // Pickups
      const activePickupIds = new Set<string>();
      for (const pk of snap.pickups) {
        activePickupIds.add(pk.id);
        let item = pickupMap.get(pk.id);
        if (!item) {
          const mesh = createPickupMesh(pk.kind);
          mesh.position.set(pk.x, 0, pk.z);
          scene.add(mesh);
          item = { state: pk, mesh };
          pickupMap.set(pk.id, item);
        }
        item.mesh.rotation.y = elapsed * 2.1;
        item.mesh.position.y = Math.sin(elapsed * 3.0 + pk.x) * 0.14;
      }

      for (const [id, item] of pickupMap.entries()) {
        if (!activePickupIds.has(id)) {
          scene.remove(item.mesh);
          pickupMap.delete(id);
        }
      }

      // Floating [F] / steering-wheel prompt above nearest empty car when player is on foot
      const meEntry = playerMap.get(myIdRef.current);
      if (meEntry && !meEntry.state.vehicleId) {
        let bestCar: InterpVehicle | null = null;
        let bestDist = CAR_INTERACT_DISTANCE;
        for (const car of vehicleMap.values()) {
          if (car.state.driverId !== null) continue;
          if (Math.abs(meEntry.y - car.y) > 2.4) continue;
          const dist = distanceToVehicleHull(
            meEntry.x,
            meEntry.z,
            car.x,
            car.z,
            car.yaw,
            car.state.model
          );
          if (dist < bestDist) {
            bestDist = dist;
            bestCar = car;
          }
        }
        if (bestCar) {
          const desiredVariant: 'key' | 'wheel' =
            controlModeRef.current === 'touch' ? 'wheel' : 'key';
          if (desiredVariant !== lastPromptVariant) {
            lastPromptVariant = desiredVariant;
            drawEnterCarPromptCanvas(enterPromptCanvas, desiredVariant);
            enterPromptTex.needsUpdate = true;
          }
          enterPromptSprite.visible = true;
          enterPromptSprite.position.set(
            bestCar.x,
            bestCar.y + 2.65 + Math.sin(elapsed * 4.5) * 0.14,
            bestCar.z
          );
        } else {
          enterPromptSprite.visible = false;
        }
      } else {
        enterPromptSprite.visible = false;
      }
    }

    function tick() {
      if (disposed) return;

      const dt = Math.min(0.05, clock.getDelta());
      const elapsed = clock.elapsedTime;
      const currentMode = modeRef.current;
      const snap = snapshotRef.current;

      activeEnvHandle.update(elapsed);

      // Demo cars visible only in menu mode
      demoCars.forEach((dc) => {
        dc.group.visible = currentMode === 'menu';
      });

      if (currentMode === 'menu') {
        fpWeaponRoot.visible = false;
        if (playerMap.size > 0 || vehicleMap.size > 0 || pickupMap.size > 0) {
          for (const entry of playerMap.values()) {
            scene.remove(entry.rig.group);
            entry.nameTex.dispose();
          }
          playerMap.clear();
          for (const entry of vehicleMap.values()) {
            scene.remove(entry.rig.group);
          }
          vehicleMap.clear();
          for (const item of pickupMap.values()) {
            scene.remove(item.mesh);
          }
          pickupMap.clear();
          enterPromptSprite.visible = false;
        }
        isFirstPersonRef.current = false;
        prevCarYawRef.current = null;
        cameraZoomScaleRef.current = 1.0;
        dampedZoomRef.current = 1.0;
        cameraPitchRef.current = 0.36;
        fpPitchRef.current = 0;
        // Minecraft-style slow 360 rotating panorama over the 3D city
        menuPanoramaAngle += dt * 0.11;
        const radius = 34;
        camera.fov = THREE.MathUtils.damp(camera.fov, 66, 4, dt);
        camera.updateProjectionMatrix();
        camera.position.set(
          Math.sin(menuPanoramaAngle) * radius,
          17 + Math.sin(elapsed * 0.25) * 1.5,
          Math.cos(menuPanoramaAngle) * radius
        );
        camera.lookAt(
          Math.sin(menuPanoramaAngle + 1.45) * 28,
          10,
          Math.cos(menuPanoramaAngle + 1.45) * 28
        );
      } else if (snap) {
        syncEntities(snap, dt, elapsed);

        // Consume event bursts, gunfire tracers & impact sparks
        const q = eventsQueueRef.current;
        while (q.length > 0) {
          const ev = q.shift()!;
          if (ev.kind === 'shot') {
            const shooter = playerMap.get(ev.shooterId);
            if (shooter) {
              shooter.muzzleTimer = 0.065;
              shooter.recoilTimer = 0.14;
            }
            if (ev.shooterId === myIdRef.current) {
              const kick =
                ev.weapon === 'sniper'
                  ? 1.15
                  : ev.weapon === 'shotgun'
                    ? 0.95
                    : ev.weapon === 'rifle'
                      ? 0.45
                      : 0.35;
              fpRecoilRef.current = Math.min(1.4, fpRecoilRef.current + kick);
              fpMuzzleTimerRef.current = 0.055;
              if (ev.hitType === 'player') {
                onHitFeedbackRef.current?.();
              }
            }

            // Bullet tracer beam
            if (ev.weapon !== 'fists') {
              _tracerVec.set(ev.toX - ev.fromX, ev.toY - ev.fromY, ev.toZ - ev.fromZ);
              const segLen = _tracerVec.length();
              if (segLen > 0.25) {
                const tracerMat = new THREE.MeshBasicMaterial({
                  color: WEAPONS[ev.weapon].tracerColor,
                  transparent: true,
                  opacity: 0.92,
                });
                const tracerMesh = new THREE.Mesh(sharedTracerGeo, tracerMat);
                tracerMesh.position.set(
                  (ev.fromX + ev.toX) * 0.5,
                  (ev.fromY + ev.toY) * 0.5,
                  (ev.fromZ + ev.toZ) * 0.5
                );
                const radiusScale = ev.weapon === 'sniper' ? 1.7 : ev.weapon === 'shotgun' ? 0.85 : 1.0;
                tracerMesh.scale.set(radiusScale, segLen, radiusScale);
                tracerMesh.quaternion.setFromUnitVectors(_upAxis, _tracerVec.normalize());
                scene.add(tracerMesh);
                const maxLife = ev.weapon === 'sniper' ? 0.24 : 0.11;
                tracers.push({ mesh: tracerMesh, life: maxLife, maxLife });
              }
            }

            // Impact sparks
            if (ev.hitType !== 'none') {
              const sparkColor =
                ev.hitType === 'player'
                  ? 0xf43f5e
                  : ev.hitType === 'vehicle'
                    ? 0xfbbf24
                    : 0xe2e8f0;
              const sparkCount = ev.hitType === 'player' ? 6 : 4;
              for (let sIdx = 0; sIdx < sparkCount; sIdx++) {
                const sMat = new THREE.MeshBasicMaterial({
                  color: sparkColor,
                  transparent: true,
                  opacity: 0.95,
                });
                const sMesh = new THREE.Mesh(sharedSparkGeo, sMat);
                sMesh.position.set(ev.toX, ev.toY, ev.toZ);
                scene.add(sMesh);
                sparks.push({
                  mesh: sMesh,
                  vx: (Math.random() - 0.5) * 6.5,
                  vy: 1.5 + Math.random() * 4.2,
                  vz: (Math.random() - 0.5) * 6.5,
                  life: 0.26 + Math.random() * 0.14,
                  maxLife: 0.36,
                });
              }
            }
            continue;
          }

          if (ev.kind === 'elim') {
            const ringGeo = new THREE.RingGeometry(0.5, 1.25, 24);
            ringGeo.rotateX(-Math.PI / 2);
            const ringMat = new THREE.MeshBasicMaterial({
              color: 0xf43f5e,
              transparent: true,
              opacity: 0.92,
              side: THREE.DoubleSide,
            });
            const mesh = new THREE.Mesh(ringGeo, ringMat);
            mesh.position.set(ev.x, 0.2, ev.z);
            scene.add(mesh);
            bursts.push({ mesh, life: 0.65, maxLife: 0.65, expandScale: 6.5 });
            continue;
          }

          const ringGeo = new THREE.RingGeometry(0.4, 0.9, 20);
          ringGeo.rotateX(-Math.PI / 2);
          const color =
            ev.kind === 'hit'
              ? 0xf43f5e
              : ev.kind === 'dash'
                ? 0xf59e0b
                : ev.kind === 'vehicle'
                  ? 0x38bdf8
                  : 0x10b981;
          const ringMat = new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.85,
            side: THREE.DoubleSide,
          });
          const mesh = new THREE.Mesh(ringGeo, ringMat);
          mesh.position.set(ev.x, 0.15, ev.z);
          scene.add(mesh);
          bursts.push({ mesh, life: 0.45, maxLife: 0.45, expandScale: 4.5 });
        }

        for (let i = bursts.length - 1; i >= 0; i--) {
          const b = bursts[i];
          b.life -= dt;
          if (b.life <= 0) {
            scene.remove(b.mesh);
            b.mesh.geometry.dispose();
            (b.mesh.material as THREE.Material).dispose();
            bursts.splice(i, 1);
            continue;
          }
          const prog = 1 - b.life / b.maxLife;
          const s = 1 + prog * b.expandScale;
          b.mesh.scale.set(s, s, s);
          (b.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - prog) * 0.8;
        }

        for (let i = tracers.length - 1; i >= 0; i--) {
          const t = tracers[i];
          t.life -= dt;
          if (t.life <= 0) {
            scene.remove(t.mesh);
            (t.mesh.material as THREE.Material).dispose();
            tracers.splice(i, 1);
            continue;
          }
          (t.mesh.material as THREE.MeshBasicMaterial).opacity = (t.life / t.maxLife) * 0.92;
        }

        for (let i = sparks.length - 1; i >= 0; i--) {
          const sp = sparks[i];
          sp.life -= dt;
          if (sp.life <= 0) {
            scene.remove(sp.mesh);
            (sp.mesh.material as THREE.Material).dispose();
            sparks.splice(i, 1);
            continue;
          }
          sp.vy -= 14 * dt;
          sp.mesh.position.x += sp.vx * dt;
          sp.mesh.position.y = Math.max(0.05, sp.mesh.position.y + sp.vy * dt);
          sp.mesh.position.z += sp.vz * dt;
          const ratio = Math.max(0, sp.life / sp.maxLife);
          sp.mesh.scale.setScalar(0.4 + ratio * 0.8);
          (sp.mesh.material as THREE.MeshBasicMaterial).opacity = ratio;
        }

        // Sample player input & drive GTA 3rd-person chase / 1st-person eye cam
        const me = playerMap.get(myIdRef.current);
        if (me) {
          const keys = keysRef.current;
          const isMenuOpen = menuOpenRef.current;
          const inCar = Boolean(me.state.vehicleId);
          const carEntry = me.state.vehicleId ? vehicleMap.get(me.state.vehicleId) : null;
          const isFP = isFirstPersonRef.current;

          // Compute camera yaw for camera-relative steering & car heading follow
          const recentlyMovedCam = performance.now() - lastCamMoveAtRef.current < 1600;
          if (inCar && carEntry) {
            if (isFP) {
              if (prevCarYawRef.current !== null) {
                let dYaw = carEntry.yaw - prevCarYawRef.current;
                while (dYaw > Math.PI) dYaw -= Math.PI * 2;
                while (dYaw < -Math.PI) dYaw += Math.PI * 2;
                cameraYawOffsetRef.current += dYaw;
              }
              prevCarYawRef.current = carEntry.yaw;
              if (!draggingCamRef.current && !recentlyMovedCam) {
                cameraYawOffsetRef.current = lerpAngle(
                  cameraYawOffsetRef.current,
                  carEntry.yaw + Math.PI,
                  1 - Math.exp(-3.0 * dt)
                );
                fpPitchRef.current = THREE.MathUtils.damp(fpPitchRef.current, -0.04, 3, dt);
              }
            } else {
              prevCarYawRef.current = carEntry.yaw;
              if (!draggingCamRef.current && !recentlyMovedCam) {
                cameraYawOffsetRef.current = lerpAngle(
                  cameraYawOffsetRef.current,
                  carEntry.yaw + Math.PI,
                  1 - Math.exp(-2.8 * dt)
                );
              }
            }
          } else {
            prevCarYawRef.current = null;
          }
          const targetCamYaw = cameraYawOffsetRef.current;

          let moveX = 0;
          let moveZ = 0;
          let forward = 0;
          let turn = 0;
          let handbrake = false;
          let sprint = false;

          if (!isMenuOpen) {
            let rawFwd = 0;
            let rawRight = 0;
            if (keys.has('KeyW') || keys.has('ArrowUp')) rawFwd += 1;
            if (keys.has('KeyS') || keys.has('ArrowDown')) rawFwd -= 1;
            if (keys.has('KeyD') || keys.has('ArrowRight')) rawRight += 1;
            if (keys.has('KeyA') || keys.has('ArrowLeft')) rawRight -= 1;

            const vInput = virtualInputRef.current;
            if (rawFwd === 0 && rawRight === 0) {
              rawFwd = vInput.moveZ;
              rawRight = vInput.moveX;
            }

            // Camera look direction on XZ plane
            const camDirX = -Math.sin(targetCamYaw);
            const camDirZ = -Math.cos(targetCamYaw);
            const camRightX = Math.cos(targetCamYaw);
            const camRightZ = -Math.sin(targetCamYaw);

            moveX = camDirX * rawFwd + camRightX * rawRight;
            moveZ = camDirZ * rawFwd + camRightZ * rawRight;
            const mag = Math.hypot(moveX, moveZ);
            if (mag > 1) {
              moveX /= mag;
              moveZ /= mag;
            }

            handbrake = keys.has('Space') || vInput.handbrake;
            sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') || vInput.sprint;
            const kbForward =
              (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
              (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
            const kbTurn =
              (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) -
              (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);
            forward = kbForward !== 0 ? kbForward : vInput.forward;
            turn = kbTurn !== 0 ? kbTurn : vInput.turn;
          }

          const nowMs = performance.now();
          const prev = lastSentRef.current;
          const changed =
            Math.abs(moveX - prev.moveX) > 0.03 ||
            Math.abs(moveZ - prev.moveZ) > 0.03 ||
            forward !== prev.forward ||
            turn !== prev.turn ||
            handbrake !== prev.handbrake ||
            sprint !== prev.sprint;

          if (changed || nowMs - prev.ts > 90) {
            lastSentRef.current = { moveX, moveZ, forward, turn, handbrake, sprint, ts: nowMs };
            onSendInputRef.current({ moveX, moveZ, forward, turn, handbrake, sprint });
          }

          const speedMag = carEntry
            ? Math.abs(carEntry.state.speed)
            : Math.hypot(me.state.vx, me.state.vz);

          if (isFP) {
            dampedZoomRef.current = THREE.MathUtils.damp(
              dampedZoomRef.current,
              cameraZoomScaleRef.current,
              18,
              dt
            );
            let eyeX = me.x;
            let eyeY = me.y + 1.74;
            let eyeZ = me.z;

            if (inCar && carEntry) {
              eyeX = carEntry.x - Math.sin(carEntry.yaw) * 0.06;
              eyeY = carEntry.y + 1.4;
              eyeZ = carEntry.z - Math.cos(carEntry.yaw) * 0.06;
            } else if (me.state.grounded !== false && speedMag > 0.6) {
              eyeY += Math.sin(me.walkPhase * 2) * (me.state.isSprinting ? 0.048 : 0.032);
            }

            const fpPitch = fpPitchRef.current;
            const cosP = Math.cos(fpPitch);
            _camLook.set(
              eyeX - Math.sin(targetCamYaw) * cosP * 12,
              eyeY + Math.sin(fpPitch) * 12,
              eyeZ - Math.cos(targetCamYaw) * cosP * 12
            );

            camera.position.set(eyeX, eyeY, eyeZ);
            camera.lookAt(_camLook);

            const targetFov = (inCar ? 74 : 72) + Math.min(12, speedMag * 0.35);
            camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
            camera.updateProjectionMatrix();
          } else {
            // Smooth GTA chase camera with unrestricted vertical pitch & 3D elevation follow
            dampedZoomRef.current = THREE.MathUtils.damp(
              dampedZoomRef.current,
              cameraZoomScaleRef.current,
              12,
              dt
            );
            const baseDist = inCar ? 12.5 : 9.2;
            const dist = baseDist * dampedZoomRef.current;
            const baseElev = inCar && carEntry ? carEntry.y : me.y;
            const lookY = baseElev + (inCar ? 1.5 : 1.7);
            const pitch = cameraPitchRef.current;
            const horizDist = Math.cos(pitch) * dist;
            const height = Math.max(0.35, lookY + Math.sin(pitch) * dist);

            _camPos.set(
              me.x + Math.sin(targetCamYaw) * horizDist,
              height,
              me.z + Math.cos(targetCamYaw) * horizDist
            );
            _camLook.set(me.x, lookY, me.z);

            camera.position.x = THREE.MathUtils.damp(camera.position.x, _camPos.x, 10, dt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, _camPos.y, 10, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, _camPos.z, 10, dt);
            camera.lookAt(_camLook);

            const targetFov = 62 + Math.min(14, speedMag * 0.38);
            camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 5, dt);
            camera.updateProjectionMatrix();
          }

          // Continuous firing while holding mouse (automatic weapons) or touch Fire button
          if (!isMenuOpen && !inCar) {
            const spec = WEAPONS[me.state.weapon];
            const wantsContinuousFire =
              virtualInputRef.current.firing ||
              (mouseFiringRef.current && Boolean(spec?.automatic));
            if (wantsContinuousFire && spec) {
              fireFromCurrentAim();
            }
          }

          // First-person weapon viewmodel animation (walk bob, recoil kick, reload dip, muzzle flash)
          fpRecoilRef.current = THREE.MathUtils.damp(fpRecoilRef.current, 0, 14, dt);
          fpMuzzleTimerRef.current = Math.max(0, fpMuzzleTimerRef.current - dt);
          const showFpWeapon = isFP && !inCar && me.state.weapon !== 'fists';
          fpWeaponRoot.visible = showFpWeapon;
          if (showFpWeapon) {
            for (const [wid, wMesh] of Object.entries(fpWeaponMeshes)) {
              if (!wMesh) continue;
              const isActive = wid === me.state.weapon;
              wMesh.visible = isActive;
              if (isActive) {
                const mf = wMesh.getObjectByName('muzzleFlash');
                if (mf) mf.visible = fpMuzzleTimerRef.current > 0;
              }
            }
            const walkAmp = speedMag > 0.6 ? 1 : 0;
            const bobX = Math.cos(me.walkPhase) * 0.014 * walkAmp;
            const bobY = Math.abs(Math.sin(me.walkPhase)) * 0.016 * walkAmp;
            const reloadDip = me.state.reloadingRemainingMs > 0 ? 1 : 0;
            const kick = fpRecoilRef.current;
            fpWeaponRoot.position.set(
              0.25 + bobX,
              -0.24 - bobY - reloadDip * 0.12 + kick * 0.02,
              -0.46 + kick * 0.085
            );
            fpWeaponRoot.rotation.set(
              kick * 0.24 - reloadDip * 0.35,
              0,
              reloadDip * 0.45
            );
          }
        }
      }

      renderer.render(scene, camera);

      if (onSceneReadyRef.current) {
        onSceneReadyRef.current();
        onSceneReadyRef.current = undefined;
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    if (isSoftwareGl) {
      tick();
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      document.removeEventListener('mousemove', onDocumentMouseMove);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('resize', onResize);
      rebuildWorldFnRef.current = null;
      for (const b of bursts) {
        scene.remove(b.mesh);
        b.mesh.geometry.dispose();
        (b.mesh.material as THREE.Material).dispose();
      }
      for (const t of tracers) {
        scene.remove(t.mesh);
        (t.mesh.material as THREE.Material).dispose();
      }
      for (const sp of sparks) {
        scene.remove(sp.mesh);
        (sp.mesh.material as THREE.Material).dispose();
      }
      sharedTracerGeo.dispose();
      sharedSparkGeo.dispose();
      fpWeaponRoot.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });
      activeEnvHandle.dispose();
      enterPromptTex.dispose();
      enterPromptMat.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [eventsQueueRef, virtualInputRef]);

  return (
    <div
      ref={mountRef}
      className={`fixed inset-0 w-full h-full overflow-hidden select-none touch-none bg-[#0B1120] ${
        mode === 'game' && controlMode === 'desktop' && !menuOpen ? 'cursor-crosshair' : ''
      }`}
    />
  );
}
