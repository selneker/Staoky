/** Integer Ariary from the API, shown as `12 500 Ar` with a non-breaking thousands separator. */
export function formatMga(amount: number): string {
  if (!Number.isFinite(amount)) return '—';
  const digits = Math.trunc(Math.abs(amount)).toString();
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  return `${amount < 0 ? '−' : ''}${grouped}\u00a0Ar`;
}

const TZ = 'Indian/Antananarivo';
const dateFormatter = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: TZ });

export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date);
}
