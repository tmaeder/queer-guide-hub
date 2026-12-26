import test from 'node:test'
import assert from 'node:assert/strict'
import { recoverSources, sourceCandidates } from './research.ts'
import { isSecurityChallenge } from './security-challenge.ts'
import type { Context } from './policy.ts'

// Texts the worker stored as evidence in production before this check existed.
const CROWDSEC = 'momou! Security Check Geit öppis nid?! Gib üs schnell Bscheid! unkompliziert, einfach, sicher Security Check Your browser is being verified Just a moment... Security check powered by CrowdSec'
const event: Context = {
  item: { queue_type: 'dedup-review', title: 'BarOmeter ⇄ Barometer' },
  record: { title: 'BarOmeter', start_date: '2025-06-08T12:00:00+00:00', website: 'https://qfrbern.ch/programm/' },
  proposal: null, research: null, candidates: [], urls: ['https://qfrbern.ch/programm/'], input_hash: 'synthetic',
  related: { publisher_sources: [{ source_url: 'https://360.ch/agenda/barometer-4/' }] },
}
const html = (body: string) => new Response(`<main>${body}</main>`, { headers: { 'content-type': 'text/html' } })

test('bot checks are recognised, ordinary short pages are not', () => {
  for (const text of [CROWDSEC,
    'CrowdSec Challenge Security Check Your browser is being verified Consulting the crowd... Powered by CrowdSec Why am I seeing this?',
    "Making sure you're not a bot! Making sure you're not a bot! Loading... This is a measure against bots",
    'Just a moment... Enable JavaScript and cookies to continue',
    'Access Denied You do not have permission to access this server.']) assert.equal(isSecurityChallenge(text), true, text)
  for (const text of [
    'White Rabbit Books Explore the world of stories Contact Us Drop us a line! Send This site is protected by reCAPTCHA and the Google Privacy Policy',
    'Security check at the door from 22:00. Techno party at the Reitschule, Bern.',
    'Just a moment of joy: queer choir concert',
    'CrowdSec Challenge explained. '.repeat(80)]) assert.equal(isSecurityChallenge(text), false, text.slice(0, 60))
})

test("the event's own page is read before the organiser's programme page", () => {
  assert.deepEqual(sourceCandidates(event), ['https://360.ch/agenda/barometer-4/', 'https://qfrbern.ch/programm/'])
  // Without an occurrence there is nothing to prefer; the given order stands.
  assert.equal(sourceCandidates({ ...event, record: { website: 'https://qfrbern.ch/programm/' } })[0], 'https://qfrbern.ch/programm/')
  assert.equal(sourceCandidates({ ...event, urls: ['https://club.example/', 'https://club.example/x/2025-06-08'] })[0], 'https://club.example/x/2025-06-08')
})

test('a bot check is a fetch error and the next publisher is used', async () => {
  const calls: string[] = []
  const result = await recoverSources({ ...event, urls: ['https://qfrbern.ch/programm/anlass/barometer-44/', 'https://qfrbern.ch/programm/'] }, async url => {
    calls.push(String(url))
    return html(String(url).includes('qfrbern') ? CROWDSEC : 'Barometer, 8 juin 2025, Queer-feministischer Raum, Berne. '.repeat(5))
  })
  // The second page of the challenged host is not requested.
  assert.deepEqual(calls, ['https://qfrbern.ch/programm/anlass/barometer-44/', 'https://360.ch/agenda/barometer-4/'])
  assert.deepEqual(result.evidence.map(page => page.url), ['https://360.ch/agenda/barometer-4/'])
  assert.deepEqual(result.errors, ['Source returned a security challenge'])
})

test('with no other source the case reports a failed fetch, not a missing source', async () => {
  const result = await recoverSources({ ...event, related: {} }, async () => html(CROWDSEC))
  assert.deepEqual(result, { evidence: [], errors: ['Source returned a security challenge'], attempted: 1 })
})
