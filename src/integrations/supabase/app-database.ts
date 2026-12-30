import type { Database, Json } from './types';

/** Columns already deployed to marketplace_listings and personalities but absent from the checked-in
 * schema snapshot. Keep this small compatibility layer separate so regenerating
 * types.ts never overwrites unrelated schema work. Verified against generated
 * project types on 2026-11-29; remove it when that snapshot is refreshed.
 */
type PersonalityColumns = {
  image_status: string;
  wikidata_status: string;
  quality_score_version: number;
  quality_dimensions: Json;
  quality_evaluated_at: string | null;
};

export type AppDatabase = Database & {
  public: {
    Tables: {
      marketplace_listings: {
        Row: { overview_eligible: boolean };
        Insert: { overview_eligible?: boolean };
        Update: { overview_eligible?: boolean };
      };
      personalities: {
        Row: PersonalityColumns;
        Insert: Partial<PersonalityColumns>;
        Update: Partial<PersonalityColumns>;
      };
    };
  };
};
