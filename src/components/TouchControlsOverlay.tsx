import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Gauge,
  LogOut,
  RotateCw,
  Zap,
} from 'lucide-react';
import { WEAPONS } from '../shared/gameTypes.ts';
import type { WeaponId } from '../shared/gameTypes.ts';

export interface VirtualControlState {
  moveX: number; // -1..1 screen-right
  moveZ: number; // -1..1 screen-forward (positive = up on joystick)
  forward: number; // -1..1 for vehicle gas/reverse
  turn: number; // -1..1 for vehicle steering (+1 = left, -1 = right)
  handbrake: boolean;
  sprint: boolean;
  firing: boolean;
}

interface TouchControlsOverlayProps {
  inCar: boolean;
  nearEmptyCar: boolean;
  staminaRatio: number;
  speedKmh: number;
  weapon: WeaponId;
  ammo: number;
  maxAmmo: number;
  reloading: boolean;
  virtualInputRef: React.MutableRefObject<VirtualControlState>;
  onJump: () => void;
  onToggleVehicle: () => void;
  onCycleWeapon: () => void;
  onReload: () => void;
}

function SteeringWheelIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
      <path d="M3.5 11.2h6.3M14.2 11.2h6.3M12 14.2V21" />
    </svg>
  );
}

function GasPedalIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.1}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="7" y="3" width="10" height="18" rx="2.5" />
      <path d="M9.5 7.5h5M9.5 11.5h5M9.5 15.5h5" />
    </svg>
  );
}

function BrakePedalIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.1}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="4" y="6" width="16" height="12" rx="2.5" />
      <path d="M8 10v4M12 10v4M16 10v4" />
    </svg>
  );
}

export function TouchControlsOverlay({
  inCar,
  nearEmptyCar,
  staminaRatio,
  speedKmh,
  weapon,
  ammo,
  maxAmmo,
  reloading,
  virtualInputRef,
  onJump,
  onToggleVehicle,
  onCycleWeapon,
  onReload,
}: TouchControlsOverlayProps) {
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyPointerIdRef = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const [steerLeft, setSteerLeft] = useState(false);
  const [steerRight, setSteerRight] = useState(false);
  const [gasPressed, setGasPressed] = useState(false);
  const [brakePressed, setBrakePressed] = useState(false);
  const [firingPressed, setFiringPressed] = useState(false);
  const [sprintPressed, setSprintPressed] = useState(false);

  useEffect(() => {
    if (inCar) {
      setFiringPressed(false);
      setSprintPressed(false);
      virtualInputRef.current.firing = false;
      virtualInputRef.current.sprint = false;
    }
  }, [inCar, virtualInputRef]);

  useEffect(() => {
    const vRef = virtualInputRef;
    return () => {
      vRef.current.firing = false;
      vRef.current.sprint = false;
    };
  }, [virtualInputRef]);

  const updateJoystick = (clientX: number, clientY: number) => {
    const el = joyBaseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.36;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }

    setKnobOffset({ x: dx, y: dy });
    virtualInputRef.current.moveX = Math.max(-1, Math.min(1, dx / maxR));
    virtualInputRef.current.moveZ = Math.max(-1, Math.min(1, -dy / maxR));
  };

  const resetJoystick = () => {
    joyPointerIdRef.current = null;
    setKnobOffset({ x: 0, y: 0 });
    virtualInputRef.current.moveX = 0;
    virtualInputRef.current.moveZ = 0;
  };

  const syncCarTurn = (left: boolean, right: boolean) => {
    virtualInputRef.current.turn = (left ? 1 : 0) + (right ? -1 : 0);
  };

  const syncCarForward = (gas: boolean, brake: boolean) => {
    virtualInputRef.current.forward = (gas ? 1 : 0) + (brake ? -1 : 0);
  };

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-20 pointer-events-none px-4 pb-5 flex items-end justify-between select-none"
      style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
    >
      {/* Left Thumb Zone */}
      <div className="pointer-events-auto touch-none">
        {inCar ? (
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Kormányzás balra"
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                setSteerLeft(true);
                syncCarTurn(true, steerRight);
              }}
              onPointerUp={() => {
                setSteerLeft(false);
                syncCarTurn(false, steerRight);
              }}
              onPointerCancel={() => {
                setSteerLeft(false);
                syncCarTurn(false, steerRight);
              }}
              className={`w-16 h-16 rounded-2xl border flex items-center justify-center transition-colors ${
                steerLeft
                  ? 'bg-amber-400 text-[#0B1120] border-amber-300'
                  : 'bg-[#0B1120]/85 text-white border-white/15'
              }`}
            >
              <ChevronLeft className="w-8 h-8" />
            </button>

            <button
              type="button"
              aria-label="Kormányzás jobbra"
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                setSteerRight(true);
                syncCarTurn(steerLeft, true);
              }}
              onPointerUp={() => {
                setSteerRight(false);
                syncCarTurn(steerLeft, false);
              }}
              onPointerCancel={() => {
                setSteerRight(false);
                syncCarTurn(steerLeft, false);
              }}
              className={`w-16 h-16 rounded-2xl border flex items-center justify-center transition-colors ${
                steerRight
                  ? 'bg-amber-400 text-[#0B1120] border-amber-300'
                  : 'bg-[#0B1120]/85 text-white border-white/15'
              }`}
            >
              <ChevronRight className="w-8 h-8" />
            </button>
          </div>
        ) : (
          <div
            ref={joyBaseRef}
            onPointerDown={(e) => {
              e.preventDefault();
              if (joyPointerIdRef.current !== null) return;
              joyPointerIdRef.current = e.pointerId;
              e.currentTarget.setPointerCapture(e.pointerId);
              updateJoystick(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (joyPointerIdRef.current !== e.pointerId) return;
              updateJoystick(e.clientX, e.clientY);
            }}
            onPointerUp={(e) => {
              if (joyPointerIdRef.current === e.pointerId) {
                resetJoystick();
              }
            }}
            onPointerCancel={(e) => {
              if (joyPointerIdRef.current === e.pointerId) {
                resetJoystick();
              }
            }}
            className="relative w-32 h-32 rounded-full bg-[#0B1120]/75 border border-white/18 flex items-center justify-center shadow-xl"
          >
            <div className="w-16 h-16 rounded-full border border-white/10 pointer-events-none" />
            <div
              className="absolute w-12 h-12 rounded-full bg-amber-400 border-2 border-white shadow-lg pointer-events-none"
              style={{
                transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
              }}
            />
          </div>
        )}
      </div>

      {/* Right Thumb Zone */}
      <div className="pointer-events-auto touch-none flex flex-col items-end gap-3">
        {inCar ? (
          <>
            <div className="flex items-center gap-2.5">
              <div
                aria-label={`${speedKmh} km/h`}
                className="min-h-[44px] px-3 rounded-xl bg-[#0B1120]/88 border border-white/12 inline-flex items-center gap-1.5"
              >
                <Gauge className="w-4 h-4 text-amber-400" />
                <span className="font-mono-tabular text-sm font-bold text-amber-400">
                  {speedKmh}
                </span>
              </div>

              <button
                type="button"
                aria-label="Kiszállás az autóból"
                title="Kiszállás"
                onClick={onToggleVehicle}
                className="w-11 h-11 rounded-xl bg-[#0B1120]/88 border border-white/15 text-sky-400 inline-flex items-center justify-center active:scale-95"
              >
                <LogOut className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                aria-label="Fék és hátramenet"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setBrakePressed(true);
                  syncCarForward(gasPressed, true);
                }}
                onPointerUp={() => {
                  setBrakePressed(false);
                  syncCarForward(gasPressed, false);
                }}
                onPointerCancel={() => {
                  setBrakePressed(false);
                  syncCarForward(gasPressed, false);
                }}
                className={`w-16 h-16 rounded-2xl border flex items-center justify-center transition-colors ${
                  brakePressed
                    ? 'bg-rose-500 text-white border-rose-300'
                    : 'bg-[#0B1120]/85 text-rose-300 border-white/15'
                }`}
              >
                <BrakePedalIcon className="w-8 h-8" />
              </button>

              <button
                type="button"
                aria-label="Gázpedál"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setGasPressed(true);
                  syncCarForward(true, brakePressed);
                }}
                onPointerUp={() => {
                  setGasPressed(false);
                  syncCarForward(false, brakePressed);
                }}
                onPointerCancel={() => {
                  setGasPressed(false);
                  syncCarForward(false, brakePressed);
                }}
                className={`w-16 h-20 rounded-2xl border flex items-center justify-center transition-colors ${
                  gasPressed
                    ? 'bg-emerald-400 text-[#0B1120] border-emerald-200'
                    : 'bg-emerald-500/90 text-[#0B1120] border-emerald-300/40'
                }`}
              >
                <GasPedalIcon className="w-9 h-9" />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Fegyver váltása"
                onClick={onCycleWeapon}
                className="min-h-[44px] px-3 rounded-xl bg-[#0B1120]/88 border border-white/15 text-xs font-bold text-white inline-flex items-center gap-2 active:scale-95"
              >
                <span className="text-amber-300">{WEAPONS[weapon].shortLabel}</span>
                {maxAmmo > 0 && (
                  <span className="font-mono-tabular text-[11px] text-slate-300">
                    {reloading ? 'Tölt...' : `${ammo}/${maxAmmo}`}
                  </span>
                )}
              </button>

              {maxAmmo > 0 && (
                <button
                  type="button"
                  aria-label="Újratöltés"
                  onClick={onReload}
                  disabled={reloading || ammo >= maxAmmo}
                  className="w-11 h-11 rounded-xl bg-[#0B1120]/88 border border-white/15 disabled:opacity-45 text-sky-300 inline-flex items-center justify-center active:scale-95"
                >
                  <RotateCw className={`w-5 h-5 ${reloading ? 'animate-spin' : ''}`} />
                </button>
              )}
            </div>

            <div className="flex items-end gap-2.5">
              {nearEmptyCar && (
                <button
                  type="button"
                  aria-label="Beszállás az autóba"
                  onClick={onToggleVehicle}
                  className="w-14 h-14 rounded-2xl bg-sky-500 active:bg-sky-400 text-[#0B1120] border border-sky-200/50 flex items-center justify-center shadow-xl active:scale-95"
                >
                  <SteeringWheelIcon className="w-7 h-7" />
                </button>
              )}

              <button
                type="button"
                aria-label="Ugrás"
                onPointerDown={(e) => {
                  e.preventDefault();
                  onJump();
                }}
                className="w-14 h-14 rounded-full bg-[#0B1120]/88 active:bg-sky-400 text-sky-300 active:text-[#0B1120] border-2 border-sky-400/50 flex items-center justify-center shadow-xl active:scale-95"
              >
                <ArrowUp className="w-6 h-6" />
              </button>

              <button
                type="button"
                aria-label="Sprint"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setSprintPressed(true);
                  virtualInputRef.current.sprint = true;
                }}
                onPointerUp={() => {
                  setSprintPressed(false);
                  virtualInputRef.current.sprint = false;
                }}
                onPointerCancel={() => {
                  setSprintPressed(false);
                  virtualInputRef.current.sprint = false;
                }}
                className={`relative w-14 h-14 rounded-full border-2 flex flex-col items-center justify-center shadow-xl transition-colors overflow-hidden ${
                  sprintPressed && staminaRatio > 0.02
                    ? 'bg-amber-300 text-[#0B1120] border-white scale-95'
                    : staminaRatio > 0.05
                      ? 'bg-amber-400/95 text-[#0B1120] border-white/40'
                      : 'bg-slate-700 text-slate-400 border-white/15'
                }`}
              >
                <Zap className="w-5 h-5" />
                <div className="w-8 h-1 rounded-full bg-black/35 mt-0.5 overflow-hidden">
                  <div
                    className="h-full bg-[#0B1120]"
                    style={{ width: `${Math.round(staminaRatio * 100)}%` }}
                  />
                </div>
              </button>

              <button
                type="button"
                aria-label="Lövés"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setFiringPressed(true);
                  virtualInputRef.current.firing = true;
                }}
                onPointerUp={() => {
                  setFiringPressed(false);
                  virtualInputRef.current.firing = false;
                }}
                onPointerCancel={() => {
                  setFiringPressed(false);
                  virtualInputRef.current.firing = false;
                }}
                className={`w-20 h-20 rounded-full border-2 flex items-center justify-center shadow-2xl transition-colors ${
                  firingPressed
                    ? 'bg-rose-400 text-[#0B1120] border-white scale-95'
                    : 'bg-rose-500/95 text-white border-rose-200/70'
                }`}
              >
                <Crosshair className="w-9 h-9" />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
