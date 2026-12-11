import { useEffect, useState } from 'react';

interface LoadingScreenProps {
  sceneReady: boolean;
  onComplete: () => void;
}

export function LoadingScreen({ sceneReady, onComplete }: LoadingScreenProps) {
  const [progress, setProgress] = useState(0);
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const startTime = performance.now();
    const minDurationMs = prefersReduced ? 600 : 1700;
    const maxWaitMs = 3800;

    let rafId = 0;
    let doneTimeout: number | undefined;
    let fadeStarted = false;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const canFinish = (sceneReady && elapsed >= minDurationMs) || elapsed >= maxWaitMs;

      if (canFinish) {
        setProgress(100);
        if (!fadeStarted) {
          fadeStarted = true;
          doneTimeout = window.setTimeout(() => {
            setFadingOut(true);
            doneTimeout = window.setTimeout(() => {
              onComplete();
            }, prefersReduced ? 80 : 360);
          }, prefersReduced ? 120 : 260);
        }
        return;
      }

      // Smoothly ease up to 88% while waiting for minimum splash + WebGL first frame
      const t = Math.min(1, elapsed / minDurationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const cap = sceneReady ? 96 : 86;
      setProgress(Math.round(eased * cap));
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(rafId);
      if (doneTimeout !== undefined) {
        window.clearTimeout(doneTimeout);
      }
    };
  }, [sceneReady, onComplete]);

  const statusText =
    progress < 40
      ? 'Város modelljeinek betöltése'
      : progress < 85
        ? 'Utcák és járművek előkészítése'
        : 'Csatlakozás kész';

  return (
    <div
      className={`fixed inset-0 z-30 flex flex-col items-center justify-center px-6 bg-[#0B1120] transition-opacity duration-350 select-none ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      style={{
        backgroundImage:
          'radial-gradient(ellipse 70% 55% at 50% 45%, rgba(245, 158, 11, 0.14) 0%, rgba(15, 23, 42, 0.4) 55%, rgba(11, 17, 32, 1) 100%)',
      }}
    >
      <div className="w-full max-w-lg flex flex-col items-center text-center">
        {/* Monogram Emblem */}
        <div className="mb-5 px-3.5 py-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 font-mono-tabular text-sm font-bold tracking-[0.25em] text-amber-400">
          CTA
        </div>

        {/* Game Title (Shown ONLY on the Loading Screen) */}
        <h1
          className="font-display font-extrabold text-white tracking-tight leading-[1.05]"
          style={{
            fontSize: 'clamp(2.25rem, 6vw, 4rem)',
            textWrap: 'balance',
          }}
        >
          Cacao Theft Auto
        </h1>

        <p className="mt-3 text-sm text-slate-400 tracking-wide">
          Nyílt 3D város · Valós idejű multiplayer
        </p>

        {/* Progress Bar */}
        <div className="mt-10 w-full max-w-sm">
          <div className="h-1.5 w-full rounded-sm bg-white/10 overflow-hidden">
            <div
              className="h-full w-full bg-amber-400 origin-left transition-transform duration-150 ease-out"
              style={{ transform: `scaleX(${progress / 100})` }}
            />
          </div>

          <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
            <span>{statusText}</span>
            <span className="font-mono-tabular text-amber-400 font-semibold">
              {progress}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
