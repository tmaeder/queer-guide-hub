import { parse } from 'parse5';

const CONTACT_PATH = /\b(?:contact|about|impressum|kontakt|contacto|adresse|sobre)(?:[\s/_-]|$)/i;
const types = new Set(['Event', 'Place', 'Organization', 'LocalBusiness', 'NGO', 'PostalAddress']);
const socialHosts = {
  'facebook.com': 'facebook', 'instagram.com': 'instagram', 'twitter.com': 'x', 'x.com': 'x',
  'linkedin.com': 'linkedin', 'youtube.com': 'youtube', 'tiktok.com': 'tiktok',
  't.me': 'telegram', 'bsky.app': 'bluesky', 'mastodon.social': 'mastodon', 'mstdn.social': 'mastodon',
};

function text(node) {
  const pending = [node];
  const chunks = [];
  while (pending.length) {
    const item = pending.pop();
    if (item.nodeName === '#text') chunks.push(item.value);
    else if (item.tagName === 'br') chunks.push('\n');
    else pending.push(...(item.childNodes ?? []).slice().reverse());
  }
  return chunks.join('');
}

function clean(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
}

export function siteHost(url) {
  return url.hostname.toLowerCase().replace(/^www\./, '');
}

function safeLink(href, base) {
  try {
    const link = new URL(href, base);
    if (!/^https?:$/.test(link.protocol) || link.username || link.password || link.port) return null;
    link.hash = '';
    return link;
  } catch {
    return null;
  }
}

function socialProfile(url, allowRelMe) {
  const host = siteHost(url);
  const parts = url.pathname.split('/').filter(Boolean);
  const platform = socialHosts[host] ?? (allowRelMe && /^\/@[^/]+\/?$/.test(url.pathname) ? 'mastodon' : null);
  if (!platform || !parts.length ||
      parts.some(part => /^(?:share|sharer|intent|plugins?|embed|stories|watch|p|reel)(?:\.php)?$/i.test(part))) return null;
  if (platform === 'linkedin' && parts[0] !== 'company') return null;
  if (platform === 'bluesky' && (parts[0] !== 'profile' || parts.length !== 2)) return null;
  if (platform === 'youtube' && !/^(?:@|c$|channel$|user$)/i.test(parts[0])) return null;
  if (platform === 'mastodon' && !/^@/.test(parts[0])) return null;
  if (platform === 'facebook' && /^(?:profile\.php|groups|events)$/i.test(parts[0])) return null;
  url.search = '';
  return { platform, url: url.href };
}

function decodeLinkValue(value) {
  try { return decodeURIComponent(value.split('?')[0]); } catch { return ''; }
}

export function extractWebsite(html, from) {
  const base = new URL(from);
  const contacts = new Set();
  const suggestions = new Map();
  const offer = (field, value, method, confidence) => {
    if (!value || (typeof value === 'string' && value.length > 250)) return;
    const key = JSON.stringify([field, value]);
    if (!suggestions.has(key) || suggestions.get(key).confidence < confidence) {
      suggestions.set(key, { field, value, method, confidence, source_url: base.href });
    }
  };
  const email = (value, method) => {
    const candidate = clean(value).toLowerCase();
    if (/^[\w.!#$%&'*+\-/=?^_`{|}~]+@[\w-]+(?:\.[\w-]+)+$/i.test(candidate)) offer('email', candidate, method, method === 'mailto' ? 0.95 : 0.65);
  };
  const phone = (value, method) => {
    const candidate = clean(value).replace(/[^+0-9]/g, '');
    if (/^\+?\d{7,15}$/.test(candidate)) offer('phone', candidate, method, method === 'tel' ? 0.95 : 0.7);
  };
  const address = (value, method) => {
    if (!value || typeof value !== 'object') return;
    const street = clean(value.streetAddress);
    const city = clean(value.addressLocality);
    const country = clean(typeof value.addressCountry === 'string' ? value.addressCountry : value.addressCountry?.name);
    if (street) offer('address', street, method, 0.9);
    if (city) offer('city', { city, country }, method, 0.9);
  };
  const scanJsonLd = (raw) => {
    let queue;
    try { queue = [JSON.parse(raw)]; } catch { return; }
    while (queue.length) {
      const entry = queue.pop();
      if (Array.isArray(entry)) { queue.push(...entry); continue; }
      if (!entry || typeof entry !== 'object') continue;
      if (entry['@graph']) queue.push(entry['@graph']);
      if (![entry['@type']].flat().some(type => types.has(String(type).split('/').at(-1)))) continue;
      if ([entry['@type']].flat().some(type => String(type).endsWith('PostalAddress'))) address(entry, 'json_ld');
      if (Array.isArray(entry.address)) entry.address.forEach(value => address(value, 'json_ld'));
      else address(entry.address, 'json_ld');
      if (entry.location && typeof entry.location === 'object') queue.push(entry.location);
      email(entry.email?.replace?.(/^mailto:/i, ''), 'json_ld');
      phone(entry.telephone, 'json_ld');
      for (const href of [entry.sameAs].flat().filter(value => typeof value === 'string')) {
        const candidate = safeLink(href, base);
        if (candidate) offer('social', socialProfile(candidate, false), 'json_ld', 0.9);
      }
    }
  };

  const pending = [parse(html)];
  while (pending.length) {
    const node = pending.pop();
    const attrs = Object.fromEntries((node.attrs ?? []).map(attr => [attr.name, attr.value]));
    if (node.tagName === 'script') {
      if (attrs.type?.toLowerCase() === 'application/ld+json') scanJsonLd(text(node));
      continue;
    }
    if (node.tagName === 'style' || node.tagName === 'template') continue;

    if (node.tagName === 'a' && attrs.href) {
      if (/^mailto:/i.test(attrs.href)) email(decodeLinkValue(attrs.href.slice(7)), 'mailto');
      else if (/^tel:/i.test(attrs.href)) phone(decodeLinkValue(attrs.href.slice(4)), 'tel');
      else {
        const link = safeLink(attrs.href, base);
        if (link) {
          offer('social', socialProfile(link, (attrs.rel ?? '').split(/\s+/).includes('me')), 'link', 0.8);
          if (siteHost(link) === siteHost(base) &&
              (CONTACT_PATH.test(link.pathname) || CONTACT_PATH.test(clean(text(node))))) contacts.add(link.href);
        }
      }
    }

    if (node.tagName === 'address' || node.tagName === 'footer') {
      const footer = text(node);
      for (const match of footer.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) email(match[0], 'footer');
      for (const match of footer.matchAll(/\b(?:tel(?:ephone|efon)?|phone|telefono)\s*:?\s*(\+?[\d][\d .()-]{6,20})/gi)) phone(match[1], 'footer');
      for (const line of footer.split('\n').map(clean)) {
        if (/\b(?:street|strasse|straße|road|rue|avenue|calle|via|platz)\b/i.test(line) &&
            /\d/.test(line) && !line.includes('@')) offer('address', line, 'footer', 0.55);
      }
    }
    pending.push(...(node.childNodes ?? []).slice().reverse());
  }
  return { suggestions: [...suggestions.values()].sort((a,b) => b.confidence-a.confidence).slice(0,24), contacts: [...contacts] };
}
