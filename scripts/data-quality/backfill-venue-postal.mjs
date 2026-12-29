#!/usr/bin/env node
/**
 * Retired legacy direct postal queue writer.
 * The old operator script sent queued points without rechecking current venue
 * privacy or centroid/snap provenance, then filled postcode/state/country
 * independently of current coordinates. The native geo_address_drain job is
 * the supported queue worker and now owns the guarded venue snapshot contract.
 * This command makes NO network/database calls, even with former flags.
 */
console.error('The direct postal backfill is retired. Use the existing geo_address_drain job in the admin backend; it preserves the queue and checks venue privacy and precise point evidence. No requests or writes were made.');
process.exitCode = process.argv.includes('--dry-run') ? 0 : 1;
