import type { Database } from './types';
import { untypedRpc } from './untyped';

type Functions = Database['public']['Functions'];
type NullableArgs<T> = { [K in keyof T]: T[K] | null };

/**
 * PostgreSQL function arguments accept explicit NULL. The generated function
 * signatures only mark defaulted arguments optional, and omit their nullability.
 * Keep NULL distinct from an omitted argument (which invokes the SQL default),
 * while checking the function name, parameter names/types and returned shape.
 */
export function nullableRpc<Name extends keyof Functions>(
  name: Name,
  args: NullableArgs<Functions[Name]['Args']>,
) {
  return untypedRpc<Functions[Name]['Returns']>(name, args);
}
