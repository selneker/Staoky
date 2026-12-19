/**
 * Freshness check for a webhook timestamp. MacroDroid can send `{system_time}`
 * (Unix seconds) as a header. This bounds how long a captured request stays
 * usable; it does NOT authenticate the caller and does NOT prove a request was
 * never processed. An exact replay is deduped by `external_id`; a modified body
 * gets a new `external_id` and is accepted while the timestamp is fresh. The
 * shared secret is the only authentication.
 */
export function isTimestampFresh(value: string | undefined | null, toleranceSeconds: number, now = Date.now()): boolean {
  if (value === undefined || value === null) return false;
  const trimmed = value.trim();
  if (trimmed === '') return false;
  const seconds = Number(trimmed);
  if (!Number.isFinite(seconds) || seconds <= 0) return false;
  // Both directions: a far-future timestamp must not extend a captured request.
  return Math.abs(now / 1000 - seconds) <= toleranceSeconds;
}
