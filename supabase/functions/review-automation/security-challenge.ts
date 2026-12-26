/** A bot check answers 200 with a readable page. It says nothing about the subject, so it is a failed fetch, not evidence. */
export class SourceChallengeError extends Error {
  constructor() { super('Source returned a security challenge') }
}
// Wording of the check itself. "Protected by reCAPTCHA" under a contact form is an ordinary page.
const CHALLENGE = /crowdsec (?:challenge|security)|security check powered by crowdsec|powered by crowdsec|browser is being verified|checking (?:if the site connection is secure|your browser before)|making sure you(?:'|’)?re not a bot|verif(?:y|ying) (?:that )?you are (?:a )?human|enable javascript and cookies to continue|attention required! \| cloudflare|ddos protection by|pardon our interruption|unusual traffic from your computer/i
const OPENING = /^\s*(?:just a moment\s*(?:\.\.\.|…|$)|one moment, please|client challenge\b|access denied\b.{0,200}(?:permission|reference #|blocked))/i

/** Only short pages qualify: an article about such a check is long. */
export function isSecurityChallenge(text: string): boolean {
  return text.length < 1500 && (OPENING.test(text) || CHALLENGE.test(text))
}
