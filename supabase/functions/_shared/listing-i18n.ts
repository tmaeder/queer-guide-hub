// Atomic writes to marketplace_listings.title_i18n / description_i18n (99991797067018).
//
// marketplace-translate and marketplace-description-enhance used to read the listing, spend up
// to 45s in an LLM call, then write the whole *_i18n object back. translate-i18n-batch writes
// locales into the same columns, so a locale written during that call was erased. The merge now
// happens in one SQL statement, together with the plain column and updated_at, so neither a
// concurrent locale nor a half-written row (marker set, text not) is possible.

// The client is the service-role SupabaseClient; only `.rpc` is used, so a structural type
// keeps this helper free of the SDK import and easy to stub in tests.
export interface RpcClient {
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>
}

export interface ListingI18nWrite {
  id: string
  field: 'title' | 'description'
  /** Keys merged into <field>_i18n; keys not named here are left as they are. */
  patch: Record<string, unknown>
  /** New value for the plain column; omitted or null leaves it unchanged. */
  text?: string | null
  /** Bump updated_at in the same statement. */
  touch?: boolean
}

/**
 * Merge `patch` into the listing's <field>_i18n (and optionally set <field> and updated_at)
 * in one statement. Returns false when the listing no longer exists; throws on a DB error.
 */
export async function mergeListingI18n(client: RpcClient, w: ListingI18nWrite): Promise<boolean> {
  const { data, error } = await client.rpc('merge_listing_i18n', {
    p_id: w.id,
    p_field: w.field,
    p_patch: w.patch,
    p_text: w.text ?? null,
    p_touch: w.touch ?? false,
  })
  if (error) throw new Error(`merge_listing_i18n failed: ${error.message}`)
  return data === 'applied'
}
