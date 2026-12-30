import type { Json } from '@/integrations/supabase/types';

/** Match the JSON representation sent over HTTP, including Date.toJSON,
 * omitted undefined properties and null array holes. Throws for cycles/BigInt,
 * just as the request serializer does, instead of asserting arbitrary objects
 * already satisfy the database's JSON type.
 */
export function jsonValue(value: object | string | number | boolean | null): Json;
export function jsonValue(value: unknown): Json | undefined;
export function jsonValue(value: unknown): Json | undefined {
  const serialized = JSON.stringify(value);
  return serialized === undefined ? undefined : JSON.parse(serialized);
}
