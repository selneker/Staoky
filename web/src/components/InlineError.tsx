import type { ReactNode } from 'react';
import { Button } from './Button';
import { Icon } from './Icon';
import { fr } from '../lib/i18n/fr';
import s from './InlineError.module.css';

interface Props {
  message?: ReactNode;
  code?: string;
  requestId?: string | null;
  /** Reloads the page: every read-only page refetches on retry. */
  retry?: boolean;
}

/** Reads `error.code`, shows `error.requestId` in mono: what the player quotes to support. */
export function InlineError({ message, code, requestId, retry }: Props) {
  return (
    <div className={s.error} role="alert">
      <p className={[s.title, 'ts-heading-sm'].join(' ')}>
        <Icon name="alert" />
        <span>{message ?? fr.common.errorTitle}</span>
      </p>
      <p className={[s.meta, 'ts-mono-xs'].join(' ')}>
        {code ? (
          <span>
            {fr.common.errorCode} {code}
          </span>
        ) : null}
        {requestId ? <span>{fr.common.requestId}&nbsp;: {requestId}</span> : null}
      </p>
      {retry ? (
        <div className={s.retry}>
          <Button size="small" onClick={() => window.location.reload()}>
            {fr.common.retry}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
