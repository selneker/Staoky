import { useEffect, useState } from 'react';
import { getSession } from '../lib/api/catalogue';
import { fr } from '../lib/i18n/fr';
import { Button } from './Button';

/** Read in the browser only: the session cookie is host-only on the API. */
export function SessionLink() {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let alive = true;
    getSession().then((result) => {
      if (alive && result.ok && result.data.authenticated) setSignedIn(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <Button href={signedIn ? '/account' : '/sign-in'} size="small" variant="primary">
      {signedIn ? fr.nav.account : fr.nav.signIn}
    </Button>
  );
}
