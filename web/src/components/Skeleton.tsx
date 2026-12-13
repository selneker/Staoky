import { fr } from '../lib/i18n/fr';
import s from './Skeleton.module.css';

interface Props {
  /** `card` draws a game-card footprint, `text` a paragraph line. */
  variant?: 'card' | 'text';
  className?: string;
}

export function Skeleton({ variant = 'text', className }: Props) {
  return <div className={[s.skel, s[variant], className].filter(Boolean).join(' ')} role="status" aria-label={fr.common.loading} />;
}
