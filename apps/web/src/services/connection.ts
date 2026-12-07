export interface PairingTarget {
  credential: string;
  origin?: string;
  fingerprint?: string;
}

export function localOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('Enter a local device address, for example http://192.168.1.20:8787.');
  }

  const octets = url.hostname.split('.').map(Number);
  const privateIpv4 =
    octets.length === 4 &&
    octets.every((octet) => Number.isInteger(octet) && octet >= 0 && octet <= 255) &&
    (octets[0] === 127 ||
      octets[0] === 10 ||
      (octets[0] === 192 && octets[1] === 168) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 169 && octets[1] === 254));

  if (
    !['http:', 'https:'].includes(url.protocol) ||
    (!['localhost', '[::1]'].includes(url.hostname) && !privateIpv4) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/'
  ) {
    throw new Error('Use a local network address without a path, password or query.');
  }

  return url.origin;
}

export function parsePairingTarget(input: string): PairingTarget {
  let value = input.trim();
  let origin: string | undefined;
  let fingerprint: string | undefined;

  if (value.includes('://')) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error('This Dropy invitation is not a valid link.');
    }
    if (url.protocol === 'dropy:' && url.hostname === 'pair' && url.pathname === '') {
      origin = localOrigin(url.searchParams.get('origin') ?? '');
    } else if (['http:', 'https:'].includes(url.protocol)) {
      const base = new URL(url);
      base.hash = '';
      if (base.pathname === '/pair') {
        base.pathname = '/';
      }
      origin = localOrigin(base.href);
    } else {
      throw new Error('Use a Dropy invitation or an eight-digit pairing code.');
    }
    value = new URLSearchParams(url.hash.slice(1)).get('pair') ?? '';
    fingerprint = new URLSearchParams(url.hash.slice(1)).get('pin') ?? undefined;
    if (fingerprint && !/^[a-f0-9]{64}$/.test(fingerprint)) {
      throw new Error('This invitation has an invalid coordinator fingerprint.');
    }
  }

  const credential = value
    .replace(/[۰-۹٠-٩]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .replace(/[\s\u200e\u200f\u202a-\u202e\u2066-\u2069-]/g, '');
  if (!/^(?:\d{8}|[a-f0-9]{64})$/.test(credential)) {
    throw new Error('Enter an eight-digit pairing code or a Dropy invitation link.');
  }
  return { credential, origin, ...(fingerprint ? { fingerprint } : {}) };
}

export function invitationUrl(
  origin: string,
  token: string,
  native: boolean,
  fingerprint?: string,
): string {
  if (!native) {
    return `${origin}/#pair=${token}`;
  }
  const url = new URL('dropy://pair');
  url.searchParams.set('origin', localOrigin(origin));
  url.hash = new URLSearchParams({
    pair: token,
    ...(fingerprint ? { pin: fingerprint } : {}),
  }).toString();
  return url.href;
}

export function shareInvitationUrl(
  origin: string,
  token: string,
  native: boolean,
  fingerprint?: string,
): string {
  return native
    ? `${localOrigin(origin)}/pair#${new URLSearchParams({ pair: token, ...(fingerprint ? { pin: fingerprint } : {}) })}`
    : invitationUrl(origin, token, false);
}
