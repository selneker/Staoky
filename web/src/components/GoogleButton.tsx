import { useState } from 'react';
import { fr } from '../lib/i18n/fr';
import { Button } from './Button';
import s from './GoogleButton.module.css';

/** No Google endpoint exists on the API yet: the button says so instead of faking a sign-in. */
export function GoogleButton() {
  const [pending, setPending] = useState(false);

  return (
    <div className={s.wrap}>
      <Button variant="secondary" block aria-expanded={pending} onClick={() => setPending(true)}>
        <svg className={s.g} viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.1h6.5a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2.1 3.5-5.2 3.5-8.6z" />
          <path fill="#34A853" d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3a7.2 7.2 0 0 1-10.8-3.8H1.2v3.1A12 12 0 0 0 12 24z" />
          <path fill="#FBBC05" d="M5.2 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.2a12 12 0 0 0 0 10.8l4-3.1z" />
          <path fill="#EA4335" d="M12 4.7c1.8 0 3.4.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.2 6.6l4 3.1A7.2 7.2 0 0 1 12 4.7z" />
        </svg>
        {fr.home.google}
      </Button>
      {pending ? <p className={[s.note, 'ts-body-sm'].join(' ')}>{fr.home.googlePending}</p> : null}
    </div>
  );
}
