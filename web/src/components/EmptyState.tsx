import type { ReactNode } from 'react';
import { Button } from './Button';
import s from './EmptyState.module.css';

interface Props {
  title: ReactNode;
  children?: ReactNode;
  /** The one way out: a link, or a button when `onAction` is given. */
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
}

export function EmptyState({ title, children, actionLabel, actionHref, onAction }: Props) {
  return (
    <div className={s.state}>
      <p className={[s.title, 'ts-heading-sm'].join(' ')}>{title}</p>
      {children ? <p className={[s.text, 'ts-body-sm'].join(' ')}>{children}</p> : null}
      {actionLabel ? (
        <div className={s.action}>
          <Button size="small" href={actionHref} onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
