import { useEffect, useRef, type ReactNode } from 'react';
import { fr } from '../lib/i18n/fr';
import { Button } from './Button';
import s from './Order.module.css';

interface Props {
  open: boolean;
  title: string;
  children?: ReactNode;
  confirmLabel: string;
  busy?: boolean;
  error?: ReactNode;
  onConfirm: () => void;
  onClose: () => void;
}

/** A native `<dialog>`: focus is trapped, Échap and the backdrop close it, focus returns to the opener. */
export function ConfirmDialog({ open, title, children, confirmLabel, busy, error, onConfirm, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={s.dialog}
      aria-labelledby="confirm-title"
      onCancel={onClose}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <form method="dialog">
        <h2 id="confirm-title" className={[s.dialogTitle, 'ts-heading-sm'].join(' ')}>
          {title}
        </h2>
        <div className={[s.dialogText, 'ts-body-sm'].join(' ')}>{children}</div>
        {error ? <div className={s.dialogText}>{error}</div> : null}
        <div className={s.dialogActions}>
          <Button type="submit" onClick={onClose}>
            {fr.order.cancelKeep}
          </Button>
          <Button variant="primary" disabled={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </dialog>
  );
}
