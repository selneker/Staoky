import { useEffect, useState } from 'react';
import { fr } from '../lib/i18n/fr';
import { Icon } from './Icon';
import s from './RefCode.module.css';

/** `ST-XXXXXX` in mono, one tap to copy; the copy is the proof, the label says what it was. */
export function RefCode({ code, label }: { code: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      // Clipboard refused (insecure context, permission): the code stays selectable.
    }
  };

  return (
    <div className={s.wrap}>
      {label ? <span className={[s.label, 'ts-label-mono'].join(' ')}>{label}</span> : null}
      <button type="button" className={s.code} onClick={copy} aria-label={`${fr.order.copy} : ${code}`}>
        <span className="ts-code">{code}</span>
        <Icon name={copied ? 'check' : 'copy'} trigger="manual" />
        <span className="visually-hidden">{copied ? fr.order.copied : fr.order.copy}</span>
      </button>
    </div>
  );
}

export function CopyButton({ value, children }: { value: string; children: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <button
      type="button"
      className={s.copy}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        } catch {
          // Clipboard refused: the number stays visible to copy by hand.
        }
      }}
    >
      <Icon name={copied ? 'check' : 'copy'} trigger="manual" />
      {copied ? fr.order.copied : children}
    </button>
  );
}
