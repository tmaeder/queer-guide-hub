/**
 * The spam honeypot, shared by every anon-capable branch.
 *
 * `community_submissions` accepts anonymous inserts for `feedback` and
 * `correction`, so this field is a real part of the defence rather than
 * decoration. Every attribute here is load-bearing and was verified on
 * production once already (2026-08-03) after a suspicion that browser autofill
 * was marking genuine submissions as spam:
 *
 *   - `name="website"`   — plausible enough that a naive bot fills it
 *   - `autoComplete="off"` + `tabIndex={-1}` + `aria-hidden` — keeps it away
 *     from password managers, keyboard users and screen readers, so a human
 *     cannot fill it by accident
 *   - offscreen rather than `display:none`/`hidden` — some bots skip fields
 *     they can see are unrenderable
 *
 * A filled value is dropped SILENTLY by `useContributeSubmit`. Reporting it
 * would tell a bot which field betrayed it.
 */
export function ContributeHoneypot({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="text"
      name="website"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      style={{ position: 'absolute', left: -9999, opacity: 0, height: 0 }}
      tabIndex={-1}
      autoComplete="off"
      aria-hidden="true"
    />
  );
}
