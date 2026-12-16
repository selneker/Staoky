/**
 * The supplier names its editions after provider paperwork ("Direct Topup
 * Indonesia", "EU Direct Topup"); the site shows the region alone when the
 * mapping is certain, and the supplier label unchanged when it is not — a gift
 * card or a UID flow is not a region and keeps its own name.
 *
 * Display only: the supplier category id never moves, and an unknown name never
 * loses a word of what the supplier calls it.
 */
const REGION_LABELS: Record<string, string> = {
  'direct topup indonesia': 'Indonesia',
  'eu direct topup': 'Europe',
  'direct topup brazil': 'Brazil',
  'cis direct topup': 'CIS',
  'direct topup bangladesh': 'Bangladesh',
  'mena direct topup': 'MENA',
  'direct topup mena': 'MENA',
  'sg direct topup': 'Singapore',
  'direct topup singapore': 'Singapore',
  'direct topup singapore & malaysia': 'Singapore & Malaysia',
  'direct topup philippines': 'Philippines',
  'direct topup malaysia': 'Malaysia',
  'direct topup cambodia': 'Cambodia',
  'direct topup vietnam': 'Vietnam',
  'direct topup taiwan': 'Taiwan',
  'direct topup pakistan': 'Pakistan',
  'direct topup latam': 'LATAM',
  'direct topup russia': 'Russia',
  'direct topup global': 'Global',
};

/** Case and double spaces are provider noise, not a different edition. */
function key(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function regionLabel(name: string): string {
  return REGION_LABELS[key(name)] ?? name;
}