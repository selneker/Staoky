/**
 * IGDB (Twitch) client, server-side only. The Client ID and Secret are read from
 * the Worker's secrets and never leave this module: no request, no response and no
 * log line ever carries them.
 *
 * IGDB refuses anonymous calls, so a token is fetched from Twitch's client
 * credentials flow and kept in the isolate until shortly before it expires. A 401
 * drops it and retries once; anything else fails as a provider error, never as a
 * missing game.
 */
const TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const GAMES_URL = 'https://api.igdb.com/v4/games';
const TIMEOUT_MS = 8_000;
/** Tokens live ~60 days; stop using one a minute early so a run never starts on a dead one. */
const TOKEN_MARGIN_MS = 60_000;

export interface IgdbConfig {
  clientId: string | undefined;
  clientSecret: string | undefined;
}

export interface IgdbCompany {
  name?: string;
}

export interface IgdbInvolvedCompany {
  developer?: boolean;
  publisher?: boolean;
  company?: IgdbCompany;
}

/** The fields the artwork lookup asks IGDB for, and nothing else. */
export interface IgdbGame {
  id: number;
  name: string;
  cover?: { image_id?: string };
  artworks?: Array<{ image_id?: string }>;
  screenshots?: Array<{ image_id?: string }>;
  involved_companies?: IgdbInvolvedCompany[];
}

export type IgdbImageSize = 't_cover_big' | 't_1080p' | 't_thumb';

let token: { value: string; expiresAt: number } | null = null;

export function igdbReady(config: IgdbConfig): boolean {
  return Boolean(config.clientId && config.clientSecret);
}

/** Tests only: forget the cached token. */
export function resetIgdbToken(): void {
  token = null;
}

async function tokenFor(config: IgdbConfig, fetchImpl: typeof fetch): Promise<string> {
  if (token !== null && token.expiresAt > Date.now()) return token.value;

  const url = new URL(TOKEN_URL);
  url.searchParams.set('client_id', config.clientId ?? '');
  url.searchParams.set('client_secret', config.clientSecret ?? '');
  url.searchParams.set('grant_type', 'client_credentials');

  const response = await fetchImpl(url, { method: 'POST', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`IGDB token refused (HTTP ${response.status})`);

  const body = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error('IGDB token payload has no access_token');

  token = {
    value: body.access_token,
    expiresAt: Date.now() + (body.expires_in ?? 3_600) * 1_000 - TOKEN_MARGIN_MS,
  };
  return token.value;
}

/** The fields every lookup asks for, and nothing else. */
const FIELDS =
  'fields name,cover.image_id,artworks.image_id,screenshots.image_id,' +
  'involved_companies.company.name,involved_companies.developer,involved_companies.publisher;';

function quotable(name: string): string {
  return name.replace(/["\\]/g, ' ').trim();
}

/**
 * Candidate games for a name. `search` is fuzzy by nature — the caller decides
 * whether a candidate is really the game, this function never guesses.
 */
export async function igdbSearch(
  config: IgdbConfig,
  name: string,
  fetchImpl: typeof fetch = fetch,
): Promise<IgdbGame[]> {
  return igdbQuery(config, `search "${quotable(name)}"; ${FIELDS} limit 10;`, fetchImpl);
}

/**
 * The title IGDB stores under exactly this name. Used once a game is known on
 * IGDB under an official alternative name: `search` ranks expansions and DLC
 * above the base game, an equality never does.
 */
export async function igdbByName(
  config: IgdbConfig,
  name: string,
  fetchImpl: typeof fetch = fetch,
): Promise<IgdbGame[]> {
  return igdbQuery(config, `${FIELDS} where name = "${quotable(name)}"; limit 10;`, fetchImpl);
}

/** One record by its IGDB id: the deterministic form, used for a pinned alias. */
export async function igdbById(
  config: IgdbConfig,
  id: number,
  fetchImpl: typeof fetch = fetch,
): Promise<IgdbGame[]> {
  return igdbQuery(config, `${FIELDS} where id = ${Math.trunc(id)}; limit 1;`, fetchImpl);
}

async function igdbQuery(
  config: IgdbConfig,
  body: string,
  fetchImpl: typeof fetch,
): Promise<IgdbGame[]> {

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const access = await tokenFor(config, fetchImpl);
    const response = await fetchImpl(GAMES_URL, {
      method: 'POST',
      headers: {
        'Client-ID': config.clientId ?? '',
        Authorization: `Bearer ${access}`,
        'content-type': 'text/plain',
      },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    // An expired or revoked token is worth exactly one retry.
    if (response.status === 401 && attempt === 0) {
      token = null;
      continue;
    }
    if (!response.ok) throw new Error(`IGDB search failed (HTTP ${response.status})`);
    return (await response.json()) as IgdbGame[];
  }

  throw new Error('IGDB search failed (HTTP 401 after refresh)');
}

/** Stable IGDB CDN URL. No download, no bucket: the registry stores these strings. */
export function igdbImage(imageId: string | undefined, size: IgdbImageSize): string | null {
  return imageId ? `https://images.igdb.com/igdb/image/upload/${size}/${imageId}.jpg` : null;
}

/** Developers and publishers, for the record: IGDB gives them, our catalogue has none. */
export function companiesOf(game: IgdbGame): string[] {
  return (game.involved_companies ?? [])
    .flatMap((entry) => (entry.company?.name ? [entry.company.name] : []))
    .slice(0, 4);
}