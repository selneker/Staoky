import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import s from './Field.module.css';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'id'> {
  label: string;
  /** Shown under the input; replaced by `error` when there is one. */
  hint?: ReactNode;
  error?: ReactNode;
  icon?: ReactNode;
}

/** A visible label, a 44 px hit area and the error text bound to the input. */
export function Field({ label, hint, error, icon, ...input }: Props) {
  const id = useId();
  const messageId = `${id}-message`;
  const invalid = error !== undefined && error !== null && error !== '';
  const [touched, setTouched] = useState(false);

  return (
    <div className={s.field}>
      <label className={s.label} htmlFor={id}>
        {label}
      </label>
      <div className={s.wrap}>
        {icon && <span className={s.icon}>{icon}</span>}
        <input
          id={id}
          className={[s.input, icon && s.withIcon, touched && invalid && s.invalid].filter(Boolean).join(' ')}
          aria-invalid={touched && invalid ? true : undefined}
          aria-describedby={touched && invalid ? messageId : undefined}
          onBlur={() => setTouched(true)}
          {...input}
        />
      </div>
      {touched && invalid ? (
        <p id={messageId} className={[s.message, s.error, 'ts-body-sm'].join(' ')} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className={[s.message, 'ts-body-sm'].join(' ')}>{hint}</p>
      ) : null}
    </div>
  );
}
