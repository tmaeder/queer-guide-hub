/**
 * Disclosure of what gets attached to a submission without being typed.
 *
 * `captureContext()` collects the page URL, viewport, user agent, colour
 * scheme and the last 20 console errors / 10 network failures from app-wide
 * ring buffers. That is genuinely useful for diagnosing a bug report and it is
 * also more than a reader would assume, so the surface says so plainly instead
 * of collecting it quietly.
 */
export function ContributeContextNote({ pageUrl }: { pageUrl: string }) {
  return (
    <div className="rounded-element bg-muted p-2.5">
      <p className="text-xs text-muted-foreground">
        Automatically included: current page URL, browser info, recent errors
      </p>
      <p
        className="mt-0.5 overflow-hidden whitespace-nowrap text-2xs text-muted-foreground"
        style={{ fontFamily: 'monospace', textOverflow: 'ellipsis' }}
      >
        {pageUrl}
      </p>
    </div>
  );
}
