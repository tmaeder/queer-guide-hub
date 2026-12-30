import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

// Execute the adapter's actual normalize method without starting a Deno server
// or making source/model calls. Imported services remain unused in this path.
const source = readFileSync('supabase/functions/source-ticketmaster/index.ts', 'utf8');
const compiled = ts.transpileModule(source + '\nexports.adapter=ticketmasterAdapter;', {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const exported: Record<string, unknown> = {};
runInNewContext(compiled, {
  exports: exported,
  require: () => ({ withErrorReporting: (_name: string, handler: unknown) => handler }),
  Deno: { serve: () => undefined },
});
const adapter = exported.adapter as {
  normalize(raw: { sourceId: string; data: Record<string, unknown> }): {
    location: Record<string, unknown>;
  };
};

describe('Ticketmaster geographic evidence', () => {
  it('preserves the Hollywood source state, country code, postal code and timezone', () => {
    const result = adapter.normalize({
      sourceId: 'rZ7HnEZ1Afo6Of',
      data: {
        name: 'Queer Roast for the Straight Host',
        _embedded: {
          venues: [
            {
              city: { name: 'Hollywood' },
              state: { name: 'California', stateCode: 'CA' },
              country: { name: 'United States Of America', countryCode: 'US' },
              address: { line1: '8162 Melrose Avenue' },
              postalCode: '90046',
              timezone: 'America/Los_Angeles',
              location: { latitude: '34.0834329', longitude: '-118.367284' },
            },
          ],
        },
      },
    });
    expect(result.location).toMatchObject({
      city: 'Hollywood',
      state: 'California',
      country_code: 'US',
      postal_code: '90046',
      timezone: 'America/Los_Angeles',
      lat: 34.0834329,
      lng: -118.367284,
    });
  });

  it('preserves a region code when the source has no region name', () => {
    expect(
      adapter.normalize({
        sourceId: 'source',
        data: {
          _embedded: { venues: [{ state: { stateCode: 'CA' } }] },
        },
      }).location.state,
    ).toBe('CA');
  });

  it('leaves absent geography empty without inventing a municipality', () => {
    const result = adapter.normalize({ sourceId: 'source', data: {} });
    expect(result.location.city).toBe('');
    expect(result.location.country_code).toBe('');
    expect(result.location.state).toBe('');
  });
});
