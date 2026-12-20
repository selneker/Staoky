export type PaymentMethod = 'orange' | 'mvola' | 'binance';

/**
 * The monochrome payment marks used across the home: Orange and MVola are
 * masked from their brand files and Binance is a `currentColor` glyph, all
 * in ink so they are black on light and white on dark.
 */
export function PaymentLogo({
  method,
  label,
  className,
}: {
  method: PaymentMethod;
  label?: string;
  className?: string;
}) {
  const a11y = label
    ? { role: 'img' as const, 'aria-label': label }
    : { 'aria-hidden': true as const };

  if (method === 'binance') {
    return (
      <svg
        className={className}
        data-payment={method}
        viewBox="0 0 50 50"
        fill="currentColor"
        focusable="false"
        {...a11y}
      >
        <path d="M11.3,25l-5.6,5.6L0,25l5.7-5.7L11.3,25z M25,11.3l9.7,9.7l5.7-5.7L25,0L9.7,15.3l5.7,5.7L25,11.3z M44.3,19.3L38.7,25l5.7,5.7L50,25L44.3,19.3z M25,38.7L15.3,29l-5.7,5.7L25,50l15.3-15.3L34.7,29L25,38.7z M25,30.6l5.7-5.7L25,19.3L19.3,25L25,30.6L25,30.6z" />
      </svg>
    );
  }

  return (
    <span
      className={className}
      data-payment={method}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}
