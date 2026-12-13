import { useEffect, useRef } from 'react';
import { MenuIcon } from './icons/menu-icon';
import { fr } from '../lib/i18n/fr';
import s from './NavBar.module.css';

/** The one control that opens the site menu; the `<dialog>` lives in the layout. */
export function MenuOpen() {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = document.getElementById('site-menu');
    if (dialog instanceof HTMLDialogElement) ref.current = dialog;
  }, []);

  return (
    <button
      type="button"
      className={s.iconButton}
      aria-label={fr.nav.openMenu}
      aria-haspopup="dialog"
      onClick={() => ref.current?.showModal()}
    >
      <MenuIcon size={22} strokeWidth={1.5} trigger="click" />
    </button>
  );
}
