type MarkProps = { size?: number; className?: string };

export function Mark({ size = 28, className }: MarkProps) {
  return (
    <svg
      className={className ?? 'moth-mark'}
      width={size}
      height={size}
      viewBox="0 0 28 28"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="1" y="1" width="26" height="26" rx="8" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <rect x="7.5" y="8" width="13" height="3.4" rx="1.7" fill="currentColor" />
      <rect x="9.5" y="12.9" width="11" height="3.4" rx="1.7" fill="currentColor" opacity="0.55" />
      <rect x="11.5" y="17.8" width="9" height="3.4" rx="1.7" fill="currentColor" opacity="0.28" />
    </svg>
  );
}
