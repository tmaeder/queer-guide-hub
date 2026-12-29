import {
  createAdultAffirmationCookie,
  privateJson,
  type AdultAffirmationEnv,
} from '../../_lib/adultAffirmation';

export const onRequestPost: PagesFunction<AdultAffirmationEnv> = async ({ request, env }) => {
  if (!env.AGE_AFFIRMATION_SECRET) {
    return privateJson({ error: 'age_affirmation_not_configured' }, 503);
  }
  const requestOrigin = request.headers.get('origin');
  if (requestOrigin !== new URL(request.url).origin) {
    return privateJson({ error: 'same_origin_required' }, 403);
  }
  if (request.headers.get('x-qg-age-affirmation') !== 'confirmed') {
    return privateJson({ error: 'explicit_affirmation_required' }, 400);
  }
  const cookie = await createAdultAffirmationCookie(env.AGE_AFFIRMATION_SECRET);
  return privateJson({ affirmed: true }, 200, { 'set-cookie': cookie });
};
