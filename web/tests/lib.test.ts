import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { formatMga } from '../src/lib/format';
import { fill, fr, packLabel } from '../src/lib/i18n/fr';
import { api } from '../src/lib/api/client';
import { matches } from '../src/components/GamesExplorer';
import { askedFieldLabels, countdown, fieldErrors, fieldLabel, isPlayerId, payTarget } from '../src/lib/order';
import type { GameSummary } from '../src/lib/api/types';

const script = fileURLToPath(new URL('../scripts/build-tokens.mjs', import.meta.url));

describe('formatMga', () => {
  it('formats whole Ariary with no-break spaces and no decimals', () => {
    expect(formatMga(12500)).toBe(`12\u00a0500\u00a0Ar`);
    expect(formatMga(1000000)).toBe(`1\u00a0000\u00a0000\u00a0Ar`);
    expect(formatMga(0)).toBe(`0\u00a0Ar`);
  });

  it('drops decimals and shows a dash for a non-finite amount', () => {
    expect(formatMga(12.5)).toBe(`12\u00a0Ar`);
    expect(formatMga(Number.NaN)).toBe('—');
  });
});

describe('fill', () => {
  it('replaces the placeholders and leaves an unknown one visible', () => {
    expect(fill(fr.games.empty, { query: 'Ligue' })).toContain('« Ligue »');
    expect(fill('{a} {b}', { a: 1 })).toBe('1 {b}');
  });
});

describe('matches', () => {
  const game = { id: '1', code: 'x', name: 'Mobile Legends: Bang Bang', description: null, imageUrl: null, regionNote: null, productCount: 1, minPriceMga: 1 } satisfies GameSummary;

  it('is case and accent insensitive', () => {
    expect(matches(game, '')).toBe(true);
    expect(matches(game, '  legends ')).toBe(true);
    expect(matches(game, 'LÉGENDS')).toBe(true);
    expect(matches(game, 'pubg')).toBe(false);
  });
});

describe('packLabel', () => {
  it('keeps the singular for one pack and counts the others', () => {
    expect(packLabel(1)).toBe('1 pack');
    expect(packLabel(12)).toBe('12 packs');
  });
});

describe('api', () => {
  const withFetch = async (response: Response, run: () => Promise<void>) => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => response) as typeof fetch;
    try {
      await run();
    } finally {
      globalThis.fetch = original;
    }
  };

  it('reads the code, the request id and Retry-After from the envelope', async () => {
    await withFetch(
      new Response('{"error":{"code":"RATE_LIMITED","message":"Slow down","requestId":"req_1"}}', {
        status: 429,
        headers: { 'content-type': 'application/json', 'retry-after': '60' },
      }),
      async () => {
        const result = await api('/v1/games');
        expect(result.ok).toBe(false);
        if (result.ok) return;
        expect(result.error.code).toBe('RATE_LIMITED');
        expect(result.error.requestId).toBe('req_1');
        expect(result.error.retryAfter).toBe(60);
      },
    );
  });

  it('never throws on an error body that is not our envelope', async () => {
    await withFetch(new Response('{"message":"bad gateway"}', { status: 502 }), async () => {
      const result = await api('/v1/games');
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.code).toBe('UNKNOWN');
      expect(result.error.status).toBe(502);
      expect(result.error.requestId).toBeNull();
    });
  });
});

describe('tokens', () => {
  it('src/styles/tokens.css is what DESIGN.md produces', () => {
    expect(() => execFileSync(process.execPath, [script, '--check'], { stdio: 'pipe' })).not.toThrow();
  });
});

describe('order helpers', () => {
  it('accepts the player IDs the API accepts and refuses the rest', () => {
    expect(isPlayerId('123456789')).toBe(true);
    expect(isPlayerId('player:123#4 @mg')).toBe(false);
    expect(isPlayerId('a'.repeat(65))).toBe(false);
    expect(isPlayerId('   ')).toBe(false);
  });

  it('dials the shop number when no USSD template is set, the code when one is', () => {
    const input = { number: '037 75 198 33', amount: 2500, reference: 'ST-ABC123' };
    expect(payTarget(null, input)).toBe('tel:0377519833');
    expect(payTarget('#144*{number}*{amount}*{reference}#', input)).toBe(`tel:${encodeURIComponent('#144*0377519833*2500*ST-ABC123#')}`);
    expect(payTarget(null, { ...input, number: null })).toBeNull();
  });

  it('counts down to zero and never below', () => {
    expect(countdown(75_400)).toBe('01:16');
    expect(countdown(-5_000)).toBe('00:00');
    expect(countdown(Number.POSITIVE_INFINITY)).toBe('--:--');
  });

  it('maps validation details by field name and ignores anything else', () => {
    expect(fieldErrors([{ path: 'requirements.server', message: 'Required' }, { path: 'code', message: 'Six digits' }, 'junk', 7])).toEqual({ server: 'Required', code: 'Six digits' });
    expect(fieldErrors(undefined)).toEqual({});
    expect(fieldLabel('server')).toBe('Serveur');
    expect(fieldLabel('anything_else')).toBe('anything_else');
    expect(askedFieldLabels([{ fieldName: 'player_id' }, { fieldName: 'server' }, 'junk'])).toBe('Identifiant, Serveur');
  });
});
