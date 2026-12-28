export const BEARADISE_GUIDE = 'https://bearadisemx.com/en/bear-week'
export const BEARADISE_IBFF = 'https://bearadisemx.com/en/festivals/ibff'
export const BEARADISE_MEMBERSHIP_POLICY = 'bearadise_ibff_guide:v1'

function exactPage(input: unknown, path: string): boolean {
  if (typeof input !== 'string') return false
  try {
    const url = new URL(input)
    return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      ['bearadisemx.com','www.bearadisemx.com'].includes(url.hostname) &&
      url.pathname.replace(/\/$/,'') === path
  } catch { return false }
}
export const isBearadiseGuide = (input: unknown) => exactPage(input,'/en/bear-week')
export const isBearadiseIbff = (input: unknown) => exactPage(input,'/en/festivals/ibff')

/** Only this known mixed-promoter guide is special. Other festivals retain
 * their existing review and source contracts. Legacy guide captures without
 * a new verified membership receipt remain a human review, never an import. */
export function bearadiseProgrammeHeld(normalized: Record<string,unknown>, raw?: Record<string,unknown>): boolean {
  const meta=(normalized.metadata??{}) as Record<string,unknown>
  const event=(raw?.event??{}) as Record<string,unknown>
  const membership=(meta.programme_membership??{}) as Record<string,unknown>
  const scoped=[event.sourcePage,event.url,meta.url,normalized.website,membership.guide_url].some(isBearadiseGuide)
  if(!scoped)return false
  if(membership.policy!==BEARADISE_MEMBERSHIP_POLICY || membership.status!=='verified')return true
  if(raw) {
    const captured=(raw.membership??{}) as Record<string,unknown>
    if(captured.policy!==BEARADISE_MEMBERSHIP_POLICY || captured.status!=='verified' ||
       captured.intended_festival_id!==membership.intended_festival_id ||
       captured.intended_edition_id!==membership.intended_edition_id ||
       !Array.isArray(event.publisherOrganizers))return true
  }
  return false
}
