/**
 * Turns managed reference terms into the definitions the public pages render.
 *
 * Loaded by every glossary page, so it must not import zod or the values of
 * transitIconPaths: together they added 66 KB to /tags/:slug. The field-level
 * validation editors see is in referenceTaxonomyValidation.ts; change both
 * together (referenceTaxonomyParity.test.ts compares them).
 */
import type { PrideFlag, FlagOverlay, FlagStripe } from './flags/prideFlags';
import type { HankyCodeEntry } from './flags/hankyCode';
import type { CategoryDef } from './competitionCategories';
import type { ReferenceTerm } from './referenceTaxonomyStore';

type Metadata = Record<string, unknown>;

/** Thrown by the readers below; `read` turns it into `null`. */
class InvalidMetadata extends Error {}

function check(condition: boolean): asserts condition {
  if (!condition) throw new InvalidMetadata();
}

function read<T>(metadata: unknown, reader: (source: Metadata) => T): T | null {
  try {
    return reader(record(metadata));
  } catch (error) {
    if (error instanceof InvalidMetadata) return null;
    throw error;
  }
}

function record(value: unknown): Metadata {
  check(typeof value === 'object' && value !== null && !Array.isArray(value));
  return value as Metadata;
}

function text(value: unknown): string {
  check(typeof value === 'string');
  return value;
}

function list<T>(value: unknown, item: (entry: unknown) => T, min = 0, max = Infinity): T[] {
  check(Array.isArray(value) && value.length >= min && value.length <= max);
  return value.map(item);
}

function hex(value: unknown): string {
  const color = text(value);
  check(/^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(color));
  return color;
}

/** The named keys that are present, each checked as a string. */
function optionalText<K extends string>(source: Metadata, keys: readonly K[]) {
  const out: Partial<Record<K, string>> = {};
  for (const key of keys) if (source[key] !== undefined) out[key] = text(source[key]);
  return out;
}

function readStripe(value: unknown): FlagStripe {
  const source = record(value);
  const stripe: FlagStripe = {
    hex: hex(source.hex),
    ...optionalText(source, ['meaningKey', 'meaningEn']),
  };
  if (source.weight !== undefined) {
    check(Number.isFinite(source.weight) && (source.weight as number) > 0);
    stripe.weight = source.weight as number;
  }
  return stripe;
}

function readOverlay(value: unknown): FlagOverlay {
  const source = record(value);
  switch (source.kind) {
    case 'chevron':
      return { kind: 'chevron', colors: list(source.colors, hex, 1, 16) };
    case 'circle':
      return { kind: 'circle', ringHex: hex(source.ringHex) };
    case 'triangle':
    case 'heart':
    case 'paw':
      return { kind: source.kind, hex: hex(source.hex) };
    default:
      throw new InvalidMetadata();
  }
}

function readFlag(source: Metadata) {
  const flag: Omit<PrideFlag, 'id' | 'nameEn' | 'nameKey'> & { nameKey?: string } = {
    ...optionalText(source, ['designer', 'nameKey', 'noteKey', 'noteEn', 'flagTagSlug']),
    stripes: list(source.stripes, readStripe, 1, 32),
    identityTagSlugs:
      source.identityTagSlugs === undefined ? [] : list(source.identityTagSlugs, text),
  };
  if (source.overlay !== undefined) flag.overlay = readOverlay(source.overlay);
  if (source.year !== undefined) {
    check(Number.isSafeInteger(source.year));
    flag.year = source.year as number;
  }
  return flag;
}

function readHanky(source: Metadata) {
  const meaningEn = text(source.meaningEn);
  check(meaningEn.length > 0);
  const { tier } = source;
  check(tier === 'classic' || tier === 'extended');
  return {
    hex: hex(source.hex),
    meaningEn,
    tier: tier as HankyCodeEntry['tier'],
    ...optionalText(source, ['meaningKey', 'colorKey']),
  };
}

function readBullet(value: unknown): CategoryDef['bullet'] {
  const source = record(value);
  const letter = text(source.letter);
  check(letter.length >= 1 && letter.length <= 2);
  const track = text(source.track);
  check(['pink', 'blue', 'green', 'yellow'].includes(track));
  return { letter, track: track as CategoryDef['bullet']['track'] };
}

function readCompetition(source: Metadata) {
  if (source.slug !== undefined) check(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(text(source.slug)));
  if (source.hasGrid !== undefined) check(typeof source.hasGrid === 'boolean');
  return {
    blurb: source.blurb === undefined ? '' : text(source.blurb),
    hasGrid: source.hasGrid === true,
    bullet:
      source.bullet === undefined
        ? ({ letter: 'C', track: 'pink' } as const)
        : readBullet(source.bullet),
    // Not checked against the icon set here: the list of names carries every
    // icon drawing. The admin validation rejects unknown names on save.
    icon: (source.icon === undefined ? 'theater' : text(source.icon)) as CategoryDef['icon'],
    ...optionalText(source, ['labelKey', 'blurbKey', 'metaTitle', 'metaDescription']),
  };
}

export function prideFlagDefinition(term: ReferenceTerm, baseline?: PrideFlag): PrideFlag | null {
  const metadata = read(term.metadata, readFlag);
  if (!metadata) return null;
  return {
    ...metadata,
    id: term.value,
    nameEn: term.name,
    nameKey: baseline?.nameEn === term.name ? baseline.nameKey : `managedFlags.${term.value}.name`,
    stripes: metadata.stripes.map((entry, index) => ({
      ...entry,
      meaningKey:
        entry.meaningEn === baseline?.stripes[index]?.meaningEn
          ? entry.meaningKey
          : `managedFlags.${term.value}.stripes.${index}`,
    })),
    noteKey:
      metadata.noteEn === baseline?.noteEn ? metadata.noteKey : `managedFlags.${term.value}.note`,
  };
}
export function hankyDefinition(
  term: ReferenceTerm,
  baseline?: HankyCodeEntry,
): HankyCodeEntry | null {
  const metadata = read(term.metadata, readHanky);
  if (!metadata) return null;
  return {
    ...metadata,
    id: term.value,
    colorEn: term.name,
    colorKey:
      baseline?.colorEn === term.name ? baseline.colorKey : `managedHanky.${term.value}.color`,
    meaningKey:
      baseline?.meaningEn === metadata.meaningEn
        ? baseline.meaningKey
        : `managedHanky.${term.value}.meaning`,
  };
}
export function competitionDefinition(
  term: ReferenceTerm,
  baseline?: CategoryDef,
): CategoryDef | null {
  const metadata = read(term.metadata, readCompetition);
  if (!metadata) return null;
  return {
    ...metadata,
    id: term.value,
    slug: baseline?.slug ?? term.value.replaceAll('_', '-'),
    label: term.name,
    labelKey:
      baseline?.label === term.name ? baseline.labelKey : `managedCompetitions.${term.value}.label`,
    blurbKey:
      baseline?.blurb === metadata.blurb
        ? baseline.blurbKey
        : `managedCompetitions.${term.value}.blurb`,
    metaTitle:
      metadata.metaTitle &&
      (baseline?.label === term.name || metadata.metaTitle !== baseline?.metaTitle)
        ? metadata.metaTitle
        : `${term.name} | Queer Guide`,
    metaDescription: metadata.metaDescription ?? metadata.blurb,
  };
}
