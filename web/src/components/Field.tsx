import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import s from './Field.module.css';

interface Props extends Omit<React.SelectHTMLAttributes<HTMLSelectElement> & InputHTMLAttributes<HTMLInputElement>, 'className' | 'id'> {
  label: string;
  /** Shown under the input; replaced by `error` when there is one. */
  hint?: ReactNode;
  error?: ReactNode;
  icon?: ReactNode;
  /** Shows `error` before the input is blurred: a server answer is already a verdict. */
  forceError?: boolean;
  /** Renders a select instead of an input; the options are the children. */
  select?: boolean;
  children?: ReactNode;
}

/** A visible label, a 44 px hit area and the error text bound to the input. */
export function Field({ label, hint, error, icon, forceError = false, select = false, children, ...input }: Props) {
  const Tag = select ? 'select' : 'input';
  const id = useId();
  const messageId = `${id}-message`;
  const invalid = error !== undefined && error !== null && error !== '';
  const [touched, setTouched] = useState(false);
  const showError = touched || forceError;

  return (
    <div className={s.field}>
      <label className={s.label} htmlFor={id}>
        {label}
      </label>
      <div className={s.wrap}>
        {icon && <span className={s.icon}>{icon}</span>}
        <Tag
          id={id}
          className={[s.input, icon && s.withIcon, showError && invalid && s.invalid].filter(Boolean).join(' ')}
          aria-invalid={showError && invalid ? true : undefined}
          aria-describedby={showError && invalid ? messageId : undefined}
          onBlur={() => setTouched(true)}
          {...input}
        >
          {children}
        </Tag>
      </div>
      {showError && invalid ? (
        <p id={messageId} className={[s.message, s.error, 'ts-body-sm'].join(' ')} role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className={[s.message, 'ts-body-sm'].join(' ')}>{hint}</p>
      ) : null}
    </div>
  );
}
