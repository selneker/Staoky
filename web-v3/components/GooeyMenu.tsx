'use client';

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

export interface GooeyMenuProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'onSelect'> {
  /** List of menu item labels */
  options?: string[];
  /** Controlled active/selected item */
  value?: string;
  /** Initial selected option if uncontrolled */
  defaultValue?: string;
  /** Controlled open state */
  open?: boolean;
  /** Initial open state if uncontrolled */
  defaultOpen?: boolean;
  /** Callback fired when open state changes */
  onOpenChange?: (open: boolean) => void;
  /** Callback fired when an option is selected */
  onSelect?: (option: string, index: number) => void;
  /** Pixel width of the dropdown panel (default: 306) */
  width?: number;
  /** Non-interactive content for the trigger button */
  trigger?: React.ReactNode;
  /** Accessible name for the trigger and its options (default: 'Toggle menu') */
  triggerLabel?: string;
  /** Classes for the trigger button */
  triggerClassName?: string;
  /** Inline trigger styles */
  triggerStyle?: React.CSSProperties;
  /** Logical panel alignment relative to the trigger (default: 'start') */
  align?: 'start' | 'center' | 'end';
  /** Additional classes for all options or individual actions */
  optionClassName?: string | ((option: string, index: number) => string | undefined);
  /** Additional container styling */
  className?: string;
}

const DEFAULT_OPTIONS = ['Home', 'About', 'Projects', 'Contact', 'Book a call', 'Follow us'];
const GAP = 10;
const ROW_H = 44;
const PANEL_PAD = 8;
const ROW_SPRING = { type: 'spring', stiffness: 420, damping: 26 } as const;
const PANEL_SPRING = { type: 'spring', stiffness: 240, damping: 20, mass: 0.9 } as const;

const cx = (...parts: Array<string | undefined | false>) => parts.filter(Boolean).join(' ');

type Size = { width: number; height: number; rtl: boolean };

/**
 * GooeyMenu keeps the EasyUI behaviour: a trigger that opens a spring-driven
 * panel of options, rows rising in a stagger, arrow-key navigation, outside
 * click and Escape. The liquid surface is intentionally left out here so the
 * menu can sit in the header with no background of its own.
 */
export const GooeyMenu: React.FC<GooeyMenuProps> = ({
  options = DEFAULT_OPTIONS,
  value,
  defaultValue,
  open: controlledOpen,
  defaultOpen,
  onOpenChange,
  onSelect,
  width = 306,
  trigger,
  triggerLabel,
  triggerClassName,
  triggerStyle,
  align = 'start',
  optionClassName,
  className,
  style,
  onKeyDown,
  ...props
}) => {
  const reducedMotion = useReducedMotion();
  const id = useId().replace(/:/g, '');
  const listId = `gooey-list-${id}`;
  const isControlledOpen = controlledOpen !== undefined;
  const [internalOpen, setInternalOpen] = useState(defaultOpen ?? false);
  const open = isControlledOpen ? controlledOpen : internalOpen;

  const setOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const nextVal = typeof next === 'function' ? next(open) : next;
      if (!isControlledOpen) setInternalOpen(nextVal);
      onOpenChange?.(nextVal);
    },
    [isControlledOpen, open, onOpenChange],
  );

  const [selected, setSelected] = useState(value ?? defaultValue ?? options[0] ?? '');
  const [activeIndex, setActiveIndex] = useState(Math.max(0, options.indexOf(value ?? defaultValue ?? options[0] ?? '')));
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const focusListOnOpen = useRef(false);
  const [size, setSize] = useState<Size>({ width: 0, height: 0, rtl: false });

  useLayoutEffect(() => {
    const button = triggerRef.current;
    if (!button) return;
    const measure = () => {
      const next = {
        width: button.offsetWidth,
        height: button.offsetHeight,
        rtl: getComputedStyle(button).direction === 'rtl',
      };
      if (!next.width || !next.height) return;
      setSize((previous) =>
        previous.width === next.width && previous.height === next.height && previous.rtl === next.rtl ? previous : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(button);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [trigger, triggerClassName, triggerStyle, width]);

  useEffect(() => {
    if (open && focusListOnOpen.current) {
      listRef.current?.focus({ preventScroll: true });
      focusListOnOpen.current = false;
    }
  }, [open]);

  useEffect(() => {
    if (value !== undefined) {
      setSelected(value);
      const index = options.indexOf(value);
      if (index !== -1) setActiveIndex(index);
    }
  }, [value, options]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        if (listRef.current?.contains(document.activeElement)) {
          triggerRef.current?.focus({ preventScroll: true });
        }
        setOpen(false);
      }
    };
    if (open) window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [open, setOpen]);

  const choose = (index: number) => {
    const option = options[index];
    if (option !== undefined) {
      setSelected(option);
      setActiveIndex(index);
      onSelect?.(option, index);
    }
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.defaultPrevented) return;
    if (!open) {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
        event.preventDefault();
        focusListOnOpen.current = true;
        setOpen(true);
      }
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      listRef.current?.focus({ preventScroll: true });
      if (options.length) setActiveIndex((prev) => (prev + 1) % options.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      listRef.current?.focus({ preventScroll: true });
      if (options.length) setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (event.target === triggerRef.current) {
        choose(activeIndex);
        return;
      }
      event.preventDefault();
      choose(activeIndex);
    }
  };

  const panelX = align === 'center' ? (size.width - width) / 2 : (align === 'end') !== size.rtl ? size.width - width : 0;
  const panelY = size.height + GAP;

  return (
    <div
      {...props}
      ref={containerRef}
      onKeyDown={(event) => {
        onKeyDown?.(event);
        handleKeyDown(event);
      }}
      className={cx('gooey', className)}
      style={{ ...style }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={triggerLabel ?? (trigger !== undefined ? 'Toggle menu' : undefined)}
        className={cx('gooey-trigger', triggerClassName)}
        onClick={() => setOpen((state) => !state)}
        style={triggerStyle}
      >
        {trigger ?? (
          <span className="gooey-trigger-default">
            <span className="gooey-label">{selected}</span>
            <svg className="gooey-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </span>
        )}
      </button>

      <motion.ul
        ref={listRef}
        id={listId}
        role="listbox"
        tabIndex={-1}
        aria-label={triggerLabel ?? 'Menu options'}
        aria-hidden={!open}
        inert={!open}
        aria-activedescendant={options.length ? `${listId}-opt-${activeIndex}` : undefined}
        className="gooey-list"
        style={{ left: panelX, top: panelY, width, pointerEvents: open ? 'auto' : 'none' }}
        initial={false}
        animate={open ? 'open' : 'closed'}
        variants={{
          open: { transition: { staggerChildren: reducedMotion ? 0 : 0.035, delayChildren: reducedMotion ? 0 : 0.1 } },
          closed: { transition: { staggerChildren: reducedMotion ? 0 : 0.015, staggerDirection: -1 } },
        }}
      >
        {options.map((option, index) => {
          const isActive = index === activeIndex;
          const isSelected = option === selected;

          return (
            <motion.li
              key={`${index}-${option}`}
              id={`${listId}-opt-${index}`}
              role="option"
              aria-selected={isSelected}
              data-active={isActive || undefined}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(index)}
              variants={{
                open: { opacity: 1, y: 0, transition: reducedMotion ? { duration: 0 } : ROW_SPRING },
                closed: { opacity: 0, y: reducedMotion ? 0 : -8, transition: reducedMotion ? { duration: 0 } : PANEL_SPRING },
              }}
              className={cx(
                'gooey-row',
                typeof optionClassName === 'function' ? optionClassName(option, index) : optionClassName,
              )}
              style={{ height: ROW_H }}
            >
              <span>{option}</span>
              {isSelected ? <span className="gooey-dot" aria-hidden="true" /> : null}
            </motion.li>
          );
        })}
      </motion.ul>
    </div>
  );
};

export default GooeyMenu;