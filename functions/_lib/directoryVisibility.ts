/** The existing native directory RLS is authoritative for signed-out reads.
 * Never use service-role credentials for public venue or organisation rows.
 */
export const isDirectoryTable = (table: string): table is 'venues' | 'organizations' =>
  table === 'venues' || table === 'organizations';

/** These public routes can contain directory data or links. A cached positive
 * response is no longer safe when an evidence decision changes underneath it.
 */
export const isDirectorySensitivePath = (path: string): boolean =>
  /^\/(?:venues?|organizations|spots|city|villages?|tags?|spaces)(?:\/|$)/.test(path);

export class DirectoryUnavailable extends Error {
  constructor() {
    super('Public directory temporarily unavailable');
    this.name = 'DirectoryUnavailable';
  }
}

export function directoryUnavailableResponse(): Response {
  return new Response('Public directory temporarily unavailable. Please try again.', {
    status: 503,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'Retry-After': '60',
    },
  });
}
