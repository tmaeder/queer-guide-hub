import { describe, it, expect } from 'vitest';
import {
  CONTRIBUTE_INTENTS,
  ANON_CAPABLE_INTENTS,
  BRANCH_TITLES,
  isContributeIntent,
  isAnonCapable,
  intentFromSearch,
} from '../contributeIntents';

describe('contribute intent vocabulary', () => {
  it('names exactly the four branches the dialog implements', () => {
    expect([...CONTRIBUTE_INTENTS]).toEqual(['feedback', 'correction', 'add', 'scan']);
  });

  it('gives every intent a title, so the dialog header can never be blank', () => {
    for (const intent of CONTRIBUTE_INTENTS) {
      expect(BRANCH_TITLES[intent]?.length ?? 0).toBeGreaterThan(0);
    }
    // Keyed on the same list, so a new intent without a title fails here
    // rather than rendering an empty DialogTitle.
    expect(Object.keys(BRANCH_TITLES).sort()).toEqual([...CONTRIBUTE_INTENTS].sort());
  });
});

describe('anon capability', () => {
  /**
   * THIS IS A DATABASE FACT, NOT A UI PREFERENCE, and that is why it is
   * asserted as an exact set rather than "contains feedback".
   *
   * RLS on `community_submissions` permits an anonymous INSERT only for
   * `content_type IN ('feedback','correction')`. Every other content type
   * requires `submitted_by = auth.uid()`. If this list ever grows to include
   * `add` or `scan`, the dialog starts offering an anonymous reader a form
   * whose write the database will refuse — or, far worse, someone "fixes" that
   * by widening the policy, which opens an unauthenticated write path into
   * `ingestion_staging` and from there into the live directory.
   */
  it('permits exactly feedback and correction', () => {
    expect([...ANON_CAPABLE_INTENTS].sort()).toEqual(['correction', 'feedback']);
  });

  it('refuses the two entity-creating branches', () => {
    expect(isAnonCapable('feedback')).toBe(true);
    expect(isAnonCapable('correction')).toBe(true);
    expect(isAnonCapable('add')).toBe(false);
    expect(isAnonCapable('scan')).toBe(false);
  });

  it('lists only real intents, so a typo cannot silently grant anon access', () => {
    for (const intent of ANON_CAPABLE_INTENTS) {
      expect(CONTRIBUTE_INTENTS).toContain(intent);
    }
  });
});

describe('isContributeIntent', () => {
  it('accepts each real intent', () => {
    for (const intent of CONTRIBUTE_INTENTS) expect(isContributeIntent(intent)).toBe(true);
  });

  it('rejects anything else, including non-strings', () => {
    for (const bad of ['', 'Feedback', 'correction ', 'venue', null, undefined, 3, {}, []]) {
      expect(isContributeIntent(bad)).toBe(false);
    }
  });
});

describe('intentFromSearch', () => {
  it('reads a valid intent', () => {
    expect(intentFromSearch('?intent=feedback')).toBe('feedback');
    expect(intentFromSearch('?foo=1&intent=correction&bar=2')).toBe('correction');
  });

  it('falls back to the chooser rather than erroring on junk', () => {
    // `?intent=` is a user-editable URL. A typo must land on the chooser, not
    // an error screen or a half-open branch.
    expect(intentFromSearch('')).toBeNull();
    expect(intentFromSearch('?intent=')).toBeNull();
    expect(intentFromSearch('?intent=nonsense')).toBeNull();
    expect(intentFromSearch('?intent=FEEDBACK')).toBeNull();
    expect(intentFromSearch('?other=feedback')).toBeNull();
  });

  it('resolves the target /submit/feedback redirects to', () => {
    // The redirect route sends `/submit/feedback` here. If this stops
    // resolving, that URL lands on the chooser instead of the feedback form —
    // not broken, but a silent downgrade of a link people already have.
    expect(intentFromSearch('?intent=feedback')).toBe('feedback');
  });
});
