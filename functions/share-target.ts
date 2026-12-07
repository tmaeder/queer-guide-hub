/**
 * POST /share-target — fallback for the manifest share_target when the
 * service worker is not controlling the page (first launch, SW update gap).
 * public/sw.js normally answers this POST itself and keeps shared files; here
 * files cannot be handed to the page, so only title/text/url survive, as the
 * GET /share-target page expects. GET falls through to the SPA.
 */
export const onRequestPost: PagesFunction = async ({ request }) => {
  const params = new URLSearchParams();
  try {
    const form = await request.formData();
    for (const key of ['title', 'text', 'url']) {
      const value = form.get(key);
      if (typeof value === 'string' && value) params.set(key, value);
    }
  } catch {
    /* malformed body: land on the share page with nothing */
  }
  const qs = params.toString();
  return Response.redirect(
    new URL(`/share-target${qs ? `?${qs}` : ''}`, request.url).toString(),
    303,
  );
};
