import { useEffect, useState } from 'react';

export type ControlMode = 'touch' | 'desktop';

export function detectInitialControlMode(): ControlMode {
  if (typeof window === 'undefined') return 'desktop';

  const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const noHover = window.matchMedia?.('(hover: none)').matches ?? false;
  const hasTouch = (navigator.maxTouchPoints ?? 0) > 0 || 'ontouchstart' in window;
  const narrowScreen = window.innerWidth <= 900;

  if (coarsePointer || noHover || (hasTouch && narrowScreen)) {
    return 'touch';
  }
  return 'desktop';
}

export function useControlMode() {
  const [controlMode, setControlMode] = useState<ControlMode>(() =>
    detectInitialControlMode()
  );
  const [manualOverride, setManualOverride] = useState<ControlMode | null>(null);

  useEffect(() => {
    if (manualOverride !== null) return;

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        setControlMode('touch');
      } else if (e.pointerType === 'mouse' && window.innerWidth > 900) {
        setControlMode('desktop');
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'KeyW' ||
        e.code === 'KeyA' ||
        e.code === 'KeyS' ||
        e.code === 'KeyD' ||
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight'
      ) {
        setControlMode('desktop');
      }
    };

    const media = window.matchMedia?.('(pointer: coarse)');
    const onMediaChange = () => {
      setControlMode(detectInitialControlMode());
    };

    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('keydown', onKeyDown, { passive: true });
    media?.addEventListener?.('change', onMediaChange);

    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
      media?.removeEventListener?.('change', onMediaChange);
    };
  }, [manualOverride]);

  const effectiveMode = manualOverride ?? controlMode;

  const toggleControlMode = () => {
    const next: ControlMode = effectiveMode === 'touch' ? 'desktop' : 'touch';
    setManualOverride(next);
    setControlMode(next);
  };

  return {
    controlMode: effectiveMode,
    isAutoDetected: manualOverride === null,
    toggleControlMode,
  };
}
