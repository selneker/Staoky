'use client';

/**
 * Command button, from DesignBookmark (designbookmark.com/motion, MIT), ported
 * to this project: no Tailwind here, so the classes are the `.cmd-*` block in
 * `app/globals.css`, and the springs are the reference's values untouched.
 *
 * A quiet pill that carries its own shortcut. Click it, or press the keys
 * anywhere on the page, and it stretches open into a search field; Esc, a click
 * outside, or an empty blur folds it back. `onQueryChange` fires on every
 * keystroke so the caller can filter as you type.
 */

import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from 'framer-motion';

// The reference's springs, unchanged.
const PRESS = { stiffness: 520, damping: 34, mass: 0.6 };
const openSpring = (bounce: number) => ({
  type: 'spring' as const,
  stiffness: 300,
  damping: 34 - (Math.min(100, Math.max(0, bounce)) / 100) * 20,
});
const SWAP = { duration: 0.18, ease: [0.23, 1, 0.32, 1] } as const;

type Modifier = 'mod' | 'ctrl' | 'alt' | 'shift';
const MODIFIERS: Modifier[] = ['mod', 'ctrl', 'alt', 'shift'];
const MAC: Record<Modifier, string> = { mod: '⌘', ctrl: '⌃', alt: '⌥', shift: '⇧' };
const PC: Record<Modifier, string> = { mod: 'Ctrl', ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' };

function parse(shortcut: string) {
  const parts = shortcut.toLowerCase().split('+').map((part) => part.trim()).filter(Boolean);
  const modifiers = parts.filter((part): part is Modifier => MODIFIERS.includes(part as Modifier));
  const key = parts.find((part) => !MODIFIERS.includes(part as Modifier)) ?? 'k';
  return { modifiers, key };
}

const isKey = (event: KeyboardEvent, key: string) =>
  event.key.toLowerCase() === key ||
  event.code === `Key${key.toUpperCase()}` ||
  event.code === `Digit${key}`;

const noSubscribe = () => () => {};
function readIsMac() {
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  return /mac|iphone|ipad|ipod/i.test(nav.userAgentData?.platform ?? navigator.platform);
}

function isDown(modifier: Modifier, event: KeyboardEvent, mac: boolean) {
  if (modifier === 'mod') return mac ? event.metaKey : event.ctrlKey;
  if (modifier === 'ctrl') return event.ctrlKey;
  if (modifier === 'alt') return event.altKey;
  return event.shiftKey;
}

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

function Key({ label, on = false }: { label: string; on?: boolean }) {
  return (
    <kbd className="cmd-key" data-on={on || undefined}>
      {label}
    </kbd>
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="cmd-icon"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

type Props = {
  children?: ReactNode;
  /** `+`-joined: `mod` (⌘ on Mac, Ctrl elsewhere), `ctrl`, `alt`, `shift`, one key. */
  shortcut?: string;
  placeholder?: string;
  /** Called with the text when Enter is pressed in the open field. */
  onSearch?: (query: string) => void;
  /** Called on every keystroke, and with "" when the field folds back. */
  onQueryChange?: (query: string) => void;
  /** Width of the open field, in px. */
  width?: number;
  /** How springy the open is, 0 to 100. */
  bounce?: number;
  className?: string;
  style?: CSSProperties;
};

export default function CommandButton({
  children = 'Rechercher',
  shortcut = 'mod+k',
  placeholder = 'Rechercher',
  onSearch,
  onQueryChange,
  width = 320,
  bounce = 30,
  className = '',
  style,
}: Props) {
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const reduce = useReducedMotion();
  const mac = useSyncExternalStore(noSubscribe, readIsMac, () => null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [held, setHeld] = useState<{ mods: Modifier[]; key: boolean }>({ mods: [], key: false });

  const pressTarget = useMotionValue(1);
  const scale = useSpring(pressTarget, PRESS);
  const press = (down: boolean) => pressTarget.set(down && !reduce ? 0.97 : 1);

  const { modifiers, key } = parse(shortcut);
  const live = useRef({ modifiers, key, open });
  useLayoutEffect(() => {
    live.current = { modifiers, key, open };
  });
  const takeFocus = useRef(false);

  const openWith = (trusted: boolean) => {
    takeFocus.current = trusted;
    setOpen(true);
  };
  const setQueryBoth = (value: string) => {
    setQuery(value);
    onQueryChange?.(value);
  };
  const close = () => {
    if (!live.current.open) return;
    setOpen(false);
    setQueryBoth('');
    input.current?.blur();
  };

  useEffect(() => {
    if (mac === null) return;
    const sync = (event: KeyboardEvent, down: boolean) => {
      const { modifiers, key } = live.current;
      const next = { mods: modifiers.filter((modifier) => isDown(modifier, event, mac)), key: down && isKey(event, key) };
      setHeld((current) => (current.key === next.key && current.mods.join() === next.mods.join() ? current : next));
      press(next.key || next.mods.length > 0);
    };
    const onDown = (event: KeyboardEvent) => {
      const { modifiers, key, open } = live.current;
      if (open) return;
      if (!modifiers.some((modifier) => modifier !== 'shift') && typing(event.target)) return;
      sync(event, true);
      if (!event.repeat && modifiers.every((modifier) => isDown(modifier, event, mac)) && isKey(event, key)) {
        event.preventDefault();
        openWith(event.isTrusted);
      }
    };
    const onUp = (event: KeyboardEvent) => sync(event, false);
    const release = () => {
      setHeld({ mods: [], key: false });
      press(false);
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', release);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mac]);

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const labels = mac === false ? PC : MAC;

  return (
    <motion.div
      ref={root}
      layout
      transition={{ layout: reduce ? { duration: 0 } : openSpring(bounce) }}
      style={{ ...style, scale, borderRadius: 999, width: open ? width : 'auto' }}
      onPointerDown={() => {
        if (open) return;
        press(true);
      }}
      onPointerUp={() => press(false)}
      onPointerLeave={() => press(false)}
      className={`cmd-root ${open ? 'cmd-root--open' : ''} ${className}`}
    >
      <AnimatePresence mode="popLayout" initial={false}>
        {open ? (
          <motion.div
            key="field"
            className="cmd-field"
            initial={{ opacity: 0, filter: 'blur(4px)' }}
            animate={{ opacity: 1, filter: 'blur(0px)', transition: { ...SWAP, delay: 0.06 } }}
            exit={{ opacity: 0, filter: 'blur(4px)', transition: SWAP }}
            onAnimationStart={() => takeFocus.current && input.current?.focus({ preventScroll: true })}
          >
            <SearchIcon />
            <input
              ref={input}
              value={query}
              onChange={(event) => setQueryBoth(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') close();
                if (event.key === 'Enter' && query.trim()) onSearch?.(query.trim());
              }}
              onBlur={() => !query && close()}
              placeholder={placeholder}
              aria-label={placeholder}
              className="cmd-input"
            />
            <Key label="Esc" />
          </motion.div>
        ) : (
          <motion.button
            key="button"
            type="button"
            aria-keyshortcuts={[
              ...modifiers.map((modifier) =>
                modifier === 'mod' ? (mac ? 'Meta' : 'Control') : modifier[0]!.toUpperCase() + modifier.slice(1),
              ),
              key.toUpperCase(),
            ].join('+')}
            aria-expanded={false}
            onClick={(event) => openWith(event.isTrusted)}
            className="cmd-trigger"
            initial={{ opacity: 0, filter: 'blur(4px)' }}
            animate={{ opacity: 1, filter: 'blur(0px)', transition: { ...SWAP, delay: 0.06 } }}
            exit={{ opacity: 0, filter: 'blur(4px)', transition: SWAP }}
          >
            <SearchIcon />
            {children}
            <span aria-hidden="true" className={`cmd-keys ${mac === null ? 'cmd-keys--idle' : ''}`}>
              {modifiers.map((modifier) => (
                <Key key={modifier} label={labels[modifier]} on={held.mods.includes(modifier)} />
              ))}
              <Key label={key.length === 1 ? key.toUpperCase() : key} on={held.key} />
            </span>
          </motion.button>
        )}
      </AnimatePresence>
    </motion.div>
  );
}