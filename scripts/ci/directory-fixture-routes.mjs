import { assertLocalTestEnvironment } from './local-test-backend.mjs';

const routes = Object.freeze({
  '/hotels/hotel-ritual-maspalomas-243907': '/hotels/ci-hotel-01',
  '/venues/scum-and-villainy-cantina': '/venues/ci-venue-rich',
  '/venues/lehighton': '/venues/ci-venue-sparse',
  '/venues/demask': '/venues/ci-venue-dual',
  '/organizations/demask': '/organizations/ci-organization-dual',
  '/venues/queerbooks': '/venues/ci-venue-dual',
  '/organizations/queerbooks-location-f8a52dfd-23ea-4a6d-80dd-32b847f39f40':
    '/organizations/ci-organization-dual',
  '/venues/checkpoint-zuerich': '/venues/ci-venue-ordinary',
  '/venues/le-mistral': '/venues/ci-venue-rich',
  '/organizations/supergayunderwear': '/organizations/ci-organization-dual',
  '/marketplace/merchants/supergayunderwear.com': '/marketplace/merchants/dual.example.invalid',
});
const names = Object.freeze({
  Maspalomas: 'Berlin',
  'Scum & Villainy': 'CI Rich Venue',
  Lehighton: 'CI Sparse Venue',
  DeMask: 'CI Dual Organization',
  Demask: 'CI Dual Venue',
  'demask.com': 'dual.example.invalid',
  'queerbooks.ch': 'dual.example.invalid',
});

function localMode(env) {
  if (env.QG_CI_LOCAL_ONLY === '1') {
    assertLocalTestEnvironment(env, true);
    return true;
  }
  if (env.QG_CI_LOCAL_ONLY) throw new Error('Invalid local fixture marker');
  if (
    [env.E2E_BASE_URL, env.BASE_URL].some((value) =>
      /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/.test(value || ''),
    )
  )
    throw new Error('Local directory fixtures require the explicit marker');
  return false;
}

export function directoryRoute(path, env = process.env) {
  if (!localMode(env)) return path;
  if (!Object.hasOwn(routes, path)) throw new Error('Unknown local directory fixture route');
  return routes[path];
}

export function directoryName(name, env = process.env) {
  if (!localMode(env)) return name;
  if (!Object.hasOwn(names, name)) throw new Error('Unknown local directory fixture name');
  return names[name];
}

export function directoryVenueSlugOverride(env = process.env) {
  const override = env.E2E_VENUE_SLUG;
  if (
    localMode(env) &&
    override &&
    override !== routes['/venues/scum-and-villainy-cantina'].split('/').at(-1)
  )
    throw new Error('Local venue override must identify the rich synthetic fixture');
  return override;
}
