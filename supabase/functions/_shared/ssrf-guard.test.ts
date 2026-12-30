import { strictEqual, throws } from 'node:assert/strict'
import { assertPublicHttpUrl } from './ssrf-guard.ts'

Deno.test('SSRF guard accepts qualified public HTTP URLs', () => {
  strictEqual(assertPublicHttpUrl('https://events.example.org/show').hostname, 'events.example.org')
})

Deno.test('SSRF guard rejects credential-prefixed private and local destinations', () => {
  throws(() => assertPublicHttpUrl('https://public.example@127.0.0.1/private'), /credentials/)
  throws(() => assertPublicHttpUrl('https://user:secret@example.org/private'), /credentials/)
  throws(() => assertPublicHttpUrl('http://metadata/latest'), /unqualified/)
  throws(() => assertPublicHttpUrl('http://service.internal/latest'), /local/)
})

Deno.test('SSRF guard rejects private IPv4, IPv6 and mapped IPv6 literals', () => {
  throws(() => assertPublicHttpUrl('http://100.64.0.1/'), /private range/)
  throws(() => assertPublicHttpUrl('http://[::]/'), /ipv6 private/)
  throws(() => assertPublicHttpUrl('http://[::ffff:127.0.0.1]/'), /private range/)
})
