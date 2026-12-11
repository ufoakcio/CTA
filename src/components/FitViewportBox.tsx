import { useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

interface FitViewportBoxProps {
  children: ReactNode;
  align?: 'left' | 'center';
  paddingX?: number;
  paddingY?: number;
  className?: string;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

/**
 * Automatically scales its content down smoothly whenever the natural content
 * exceeds the available viewport dimensions so the entire menu is always 100%
 * visible on screen without scrollbars or clipping.
 */
export function FitViewportBox({
  children,
  align = 'left',
  paddingX = 24,
  paddingY = 20,
  className = '',
  onClick,
}: FitViewportBoxProps) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;

    const recalc = () => {
      const vw = window.visualViewport?.width ?? window.innerWidth;
      const vh = window.visualViewport?.height ?? window.innerHeight;
      const availW = Math.max(180, vw - paddingX * 2);
      const availH = Math.max(180, vh - paddingY * 2);

      // offsetWidth / offsetHeight report untransformed layout dimensions
      const natW = el.offsetWidth;
      const natH = el.offsetHeight;
      if (natW <= 0 || natH <= 0) return;

      const nextScale = Math.min(1, availW / natW, availH / natH);
      const clamped = Math.max(0.35, Math.floor(nextScale * 1000) / 1000);
      setScale((prev) => (Math.abs(prev - clamped) > 0.002 ? clamped : prev));
    };

    recalc();

    const ro = new ResizeObserver(recalc);
    ro.observe(el);
    window.addEventListener('resize', recalc);
    window.visualViewport?.addEventListener('resize', recalc);

    return () => {
      ro.disconnect();
      window.removeEventListener('resize', recalc);
      window.visualViewport?.removeEventListener('resize', recalc);
    };
  }, [paddingX, paddingY]);

  return (
    <div
      ref={contentRef}
      onClick={onClick}
      className={`shrink-0 ${className}`}
      style={{
        transform: scale < 0.999 ? `scale(${scale})` : undefined,
        transformOrigin: align === 'left' ? 'left center' : 'center center',
      }}
    >
      {children}
    </div>
  );
}
