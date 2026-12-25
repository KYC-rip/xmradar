/** Media URLs come from page DOM, so don't let a page point the extension at local or private hosts. */
export function assertFetchableImageUrl(raw: string, kind?: 'video'): void {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error('Invalid image URL');
  }
  if (u.protocol === 'data:') {
    const ok = kind === 'video' ? /^data:(?:image|video)\//.test(raw) : /^data:image\//.test(raw);
    if (!ok) throw new Error(kind === 'video' ? 'Not a media data URL' : 'Not an image data URL');
    return;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error(`Refusing to fetch ${u.protocol} URL`);
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
  if (
    (!host.includes('.') && !host.includes(':')) ||
    host === 'localhost' ||
    /\.(local|localhost|internal|lan|home\.arpa)$/.test(host) ||
    /^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(host) ||
    /^(::1?$|::ffff:|f[cd][0-9a-f]{0,2}:|fe[89ab][0-9a-f]?:|fec0:)/.test(host)
  ) {
    throw new Error('Refusing to fetch an image from a local/private address');
  }
}
