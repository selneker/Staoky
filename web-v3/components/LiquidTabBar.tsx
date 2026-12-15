'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export type LiquidTab = {
  value: string;
  label: string;
  icon: ReactNode;
  activeIcon?: ReactNode;
  badge?: number;
  badgeLabel?: string;
};

export interface LiquidTabBarProps {
  tabs: LiquidTab[];
  value: string;
  onValueChange: (value: string) => void;
  labels?: 'active' | 'always' | 'none';
  label?: string;
  id?: string;
  className?: string;
}

export const liquidTabId = (id: string, value: string) => `${id}-tab-${value}`;
export const liquidPanelId = (id: string, value: string) => `${id}-panel-${value}`;

const MORPH = { type: 'spring', stiffness: 420, damping: 32, mass: 0.9 } as const;
const DRAG = { type: 'spring', stiffness: 900, damping: 60 } as const;

const cx = (...parts: Array<string | undefined | false>) => parts.filter(Boolean).join(' ');

/**
 * Liquid tab bar: a lens that slides and resizes to the selected tab as one
 * shape, with the selected tab redrawn inside it inverted and its label fading
 * in as the lens lands. Panels are optional; in the header the tabs drive routes.
 */
export function LiquidTabBar({
  tabs,
  value,
  onValueChange,
  labels = 'active',
  label = 'Sections',
  id,
  className,
}: LiquidTabBarProps) {
  const reduced = useReducedMotion();
  const uid = useId().replace(/:/g, '');
  const baseId = id ?? `ltb-${uid}`;
  const lensId = `${baseId}-lens`;

  const barRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocus = useRef(false);
  const drag = useRef({ active: false, startX: 0, dx: 0 });

  const [dragDx, setDragDx] = useState(0);
  const [hovered, setHovered] = useState<string | null>(null);

  const activeIndex = Math.max(0, tabs.findIndex((tab) => tab.value === value));
  const hoverIndex = hovered ? tabs.findIndex((tab) => tab.value === hovered) : -1;
  const lean = hoverIndex >= 0 && hoverIndex !== activeIndex ? (hoverIndex > activeIndex ? 5 : -5) : 0;

  const select = useCallback(
    (next: string) => {
      if (next === value) return;
      pendingFocus.current = true;
      onValueChange(next);
    },
    [onValueChange, value],
  );

  useEffect(() => {
    if (!pendingFocus.current) return;
    pendingFocus.current = false;
    tabRefs.current.get(value)?.focus({ preventScroll: true });
  }, [value]);

  const move = (delta: number) => {
    if (!tabs.length) return;
    const index = (activeIndex + delta + tabs.length) % tabs.length;
    select(tabs[index].value);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      move(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      move(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      select(tabs[0].value);
    } else if (event.key === 'End') {
      event.preventDefault();
      select(tabs[tabs.length - 1].value);
    }
  };

  const tabCenter = (tabValue: string) => {
    const bar = barRef.current;
    const el = tabRefs.current.get(tabValue);
    if (!bar || !el) return null;
    const b = bar.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { left: r.left - b.left, center: r.left - b.left + r.width / 2, width: r.width };
  };

  const onPointerDown = (event: React.PointerEvent, tabValue: string) => {
    if (tabValue !== value) return;
    drag.current = { active: true, startX: event.clientX, dx: 0 };
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (!drag.current.active) return;
    drag.current.dx = event.clientX - drag.current.startX;
    setDragDx(drag.current.dx);
  };

  const endDrag = () => {
    if (!drag.current.active) return;
    const dx = drag.current.dx;
    drag.current = { active: false, startX: 0, dx: 0 };
    setDragDx(0);
    if (Math.abs(dx) < 6) return;

    const origin = tabCenter(value);
    if (!origin) return;
    const target = origin.center + dx;
    let best = value;
    let bestDistance = Number.POSITIVE_INFINITY;

    tabs.forEach((tab) => {
      const box = tabCenter(tab.value);
      if (!box) return;
      const distance = Math.abs(box.center - target);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = tab.value;
      }
    });

    // a flick always moves at least one tab
    if (best === value && Math.abs(dx) > 28) {
      const next = Math.min(tabs.length - 1, Math.max(0, activeIndex + (dx > 0 ? 1 : -1)));
      best = tabs[next].value;
    }

    if (best !== value) select(best);
  };

  const renderContent = (tab: LiquidTab, insideLens: boolean) => (
    <>
      <span className="ltb-icon">{insideLens ? (tab.activeIcon ?? tab.icon) : tab.icon}</span>
      <span className="ltb-label">{tab.label}</span>
      {typeof tab.badge === 'number' ? (
        <span className="ltb-badge" aria-hidden="true">
          {tab.badge}
        </span>
      ) : null}
    </>
  );

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    // the lens travels with layout projection; nothing to measure, but keep
    // refs current when tabs reflow
  }, [tabs]);

  return (
    <div
      ref={barRef}
      role="tablist"
      aria-label={label}
      className={cx('ltb', className)}
      data-labels={labels}
      onKeyDown={onKeyDown}
    >
      {tabs.map((tab) => {
        const selected = tab.value === value;
        const badgeLabel = tab.badgeLabel ?? (typeof tab.badge === 'number' ? `${tab.badge}` : undefined);

        return (
          <button
            key={tab.value}
            ref={(el) => {
              if (el) tabRefs.current.set(tab.value, el);
              else tabRefs.current.delete(tab.value);
            }}
            type="button"
            role="tab"
            id={liquidTabId(baseId, tab.value)}
            aria-selected={selected}
            aria-controls={liquidPanelId(baseId, tab.value)}
            tabIndex={selected ? 0 : -1}
            aria-label={badgeLabel ? `${tab.label}, ${badgeLabel}` : tab.label}
            className="ltb-tab"
            onPointerDown={(event) => onPointerDown(event, tab.value)}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onMouseEnter={() => setHovered(tab.value)}
            onMouseLeave={() => setHovered(null)}
            onClick={() => select(tab.value)}
          >
            {selected ? (
              <motion.span
                layoutId={lensId}
                className="ltb-lens"
                aria-hidden="true"
                style={{ x: dragDx + lean }}
                transition={reduced ? { duration: 0 } : drag.current.active ? DRAG : MORPH}
              >
                <span className="ltb-lens-copy">{renderContent(tab, true)}</span>
              </motion.span>
            ) : null}
            <span className="ltb-content">{renderContent(tab, false)}</span>
          </button>
        );
      })}
    </div>
  );
}

export default LiquidTabBar;