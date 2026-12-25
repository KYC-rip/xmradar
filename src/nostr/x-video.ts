/**
 * The mp4 behind an X video (PLAN-XVIDEO). The page only has a `blob:` stream, so the file is found through
 * X's public embed endpoint first, then FxTwitter / VxTwitter metadata APIs when X's syndication endpoint
 * blocks or drops a post (403/404). No login or cookies are sent. The highest bitrate under VIDEO_MAX is
 * chosen by HEAD, and only `https://video.twimg.com/.../*.mp4` URLs are ever accepted.
 */

export const VIDEO_MAX = 50 * 1024 * 1024;
const JSON_MAX = 1024 * 1024;
const TIMEOUT_MS = 10_000;
const DIGITS = /^\d{1,20}$/;

/** The `token` X's embed code sends with a tweet id. */
export function syndicationToken(id: string): string {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
}

export const isXVideoUrl = (raw: unknown): raw is string => {
  if (typeof raw !== 'string') return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && u.hostname === 'video.twimg.com' && u.pathname.endsWith('.mp4');
  } catch {
    return false;
  }
};

export type VideoFound = { ok: true; url: string; size?: number; dim?: string; duration?: number } | { ok: false; why: string };

interface Variant {
  content_type?: unknown;
  container?: unknown;
  bitrate?: unknown;
  url?: unknown;
}
interface SyndicationMedia {
  id_str?: unknown;
  media_url_https?: unknown;
  original_info?: { width?: unknown; height?: unknown };
  video_info?: { duration_millis?: unknown; variants?: Variant[] };
}
interface FxMedia {
  id?: unknown;
  type?: unknown;
  url?: unknown;
  thumbnail_url?: unknown;
  width?: unknown;
  height?: unknown;
  duration?: unknown;
  variants?: Variant[];
  formats?: Variant[];
}
interface VxMedia {
  id_str?: unknown;
  type?: unknown;
  url?: unknown;
  thumbnail_url?: unknown;
  size?: { width?: unknown; height?: unknown };
  duration_millis?: unknown;
}

interface Candidate {
  variants: { url: string; bitrate: number }[];
  dim?: string;
  duration?: number;
}

async function readJson(res: Response): Promise<unknown> {
  const stated = Number(res.headers.get('content-length'));
  if (stated > JSON_MAX) throw new Error('too big');
  const text = await res.text();
  if (text.length > JSON_MAX) throw new Error('too big');
  return JSON.parse(text);
}

/** The size HEAD states for an mp4, or null (failed, no length, or moved off video.twimg.com). */
async function headSize(url: string, fetchFn: typeof fetch, timeoutMs = TIMEOUT_MS): Promise<number | null> {
  try {
    const res = await fetchFn(url, { method: 'HEAD', credentials: 'omit', signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok || (res.url && !isXVideoUrl(res.url))) return null;
    const n = Number(res.headers.get('content-length'));
    return Number.isFinite(n) && n > 0 ? n : null;
  } catch {
    return null;
  }
}

const matchesMediaId = (mediaId: string, id: unknown, thumb: unknown, urls: unknown[]): boolean => {
  if (typeof id === 'string' && id === mediaId) return true;
  const re = new RegExp(`/${mediaId}(?:[/.?#]|$)`);
  if (typeof thumb === 'string' && re.test(thumb)) return true;
  return urls.some((u) => typeof u === 'string' && re.test(u));
};

const mp4VariantsOf = (list: unknown, fallbackUrl?: unknown): { url: string; bitrate: number }[] => {
  const seen = new Set<string>();
  const out: { url: string; bitrate: number }[] = [];
  const push = (url: unknown, bitrate: unknown) => {
    if (!isXVideoUrl(url) || seen.has(url)) return;
    seen.add(url);
    out.push({ url, bitrate: typeof bitrate === 'number' && Number.isFinite(bitrate) ? bitrate : 0 });
  };
  if (Array.isArray(list)) {
    for (const v of list as Variant[]) {
      const okType = v?.content_type === 'video/mp4' || v?.container === 'mp4';
      if (okType) push(v.url, v.bitrate);
    }
  }
  if (!out.length) push(fallbackUrl, 0);
  return out.sort((a, b) => b.bitrate - a.bitrate);
};

const dimOf = (w: unknown, h: unknown): string | undefined =>
  typeof w === 'number' && typeof h === 'number' && Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 ? `${w}x${h}` : undefined;

function extractFromSyndication(data: { mediaDetails?: SyndicationMedia[] }, mediaId?: string): Candidate | null {
  const list = Array.isArray(data?.mediaDetails) ? data.mediaDetails : [];
  const videos = list.filter((m) => mp4VariantsOf(m?.video_info?.variants).length > 0);
  const media = mediaId
    ? videos.find((m) => matchesMediaId(mediaId, m.id_str, m.media_url_https, (m.video_info?.variants ?? []).map((v) => v?.url)))
    : videos.length === 1
      ? videos[0]
      : undefined;
  if (!media) return null;
  const variants = mp4VariantsOf(media.video_info?.variants);
  if (!variants.length) return null;
  const ms = media.video_info?.duration_millis;
  return {
    variants,
    dim: dimOf(media.original_info?.width, media.original_info?.height),
    duration: typeof ms === 'number' && ms > 0 ? Math.round(ms / 1000) : undefined,
  };
}

function extractFromFx(data: { tweet?: { media?: { videos?: FxMedia[]; all?: FxMedia[] } } }, mediaId?: string): Candidate | null {
  const raw = Array.isArray(data?.tweet?.media?.videos)
    ? data.tweet!.media!.videos!
    : Array.isArray(data?.tweet?.media?.all)
      ? data.tweet!.media!.all!
      : [];
  const videos = raw.filter((m) => mp4VariantsOf([...(m?.variants ?? []), ...(m?.formats ?? [])], m?.url).length > 0);
  const media = mediaId
    ? videos.find((m) => matchesMediaId(mediaId, m.id, m.thumbnail_url, [m.url, ...(m.variants ?? []).map((v) => v?.url), ...(m.formats ?? []).map((v) => v?.url)]))
    : videos.length === 1
      ? videos[0]
      : undefined;
  if (!media) return null;
  const variants = mp4VariantsOf([...(media.variants ?? []), ...(media.formats ?? [])], media.url);
  if (!variants.length) return null;
  const sec = media.duration;
  return {
    variants,
    dim: dimOf(media.width, media.height),
    duration: typeof sec === 'number' && sec > 0 ? Math.round(sec) : undefined,
  };
}

function extractFromVx(data: { media_extended?: VxMedia[] }, mediaId?: string): Candidate | null {
  const list = Array.isArray(data?.media_extended) ? data.media_extended : [];
  const videos = list.filter((m) => isXVideoUrl(m?.url));
  const media = mediaId
    ? videos.find((m) => matchesMediaId(mediaId, m.id_str, m.thumbnail_url, [m.url]))
    : videos.length === 1
      ? videos[0]
      : undefined;
  if (!media) return null;
  const variants = mp4VariantsOf([], media.url);
  if (!variants.length) return null;
  const ms = media.duration_millis;
  return {
    variants,
    dim: dimOf(media.size?.width, media.size?.height),
    duration: typeof ms === 'number' && ms > 0 ? Math.round(ms / 1000) : undefined,
  };
}

async function fetchJson(url: string, fetchFn: typeof fetch, timeoutMs: number): Promise<{ ok: true; data: unknown } | { ok: false; status?: number }> {
  try {
    const res = await fetchFn(url, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, data: await readJson(res) };
  } catch {
    return { ok: false };
  }
}

/** The whole lookup, the JSON and every HEAD together: past it, the smallest variant is taken, size unknown. */
export const RESOLVE_BUDGET_MS = 20_000;

export async function resolveXVideo(statusId: string, mediaId?: string, fetchFn: typeof fetch = fetch, now: () => number = Date.now): Promise<VideoFound> {
  const deadline = now() + RESOLVE_BUDGET_MS;
  const id = mediaId?.trim() || undefined;
  if (!DIGITS.test(statusId) || (id !== undefined && !DIGITS.test(id))) return { ok: false, why: 'bad id' };

  const sources: { url: string; extract: (data: unknown) => Candidate | null }[] = [
    {
      url: `https://cdn.syndication.twimg.com/tweet-result?id=${statusId}&token=${syndicationToken(statusId)}&lang=en`,
      extract: (d) => extractFromSyndication(d as { mediaDetails?: SyndicationMedia[] }, id),
    },
    {
      url: `https://api.fxtwitter.com/i/status/${statusId}`,
      extract: (d) => extractFromFx(d as { tweet?: { media?: { videos?: FxMedia[]; all?: FxMedia[] } } }, id),
    },
    {
      url: `https://api.vxtwitter.com/i/status/${statusId}`,
      extract: (d) => extractFromVx(d as { media_extended?: VxMedia[] }, id),
    },
  ];

  let candidate: Candidate | null = null;
  let answered = false;
  let lastStatus: number | undefined;

  for (const src of sources) {
    const left = deadline - now();
    if (left <= 0) break;
    const res = await fetchJson(src.url, fetchFn, Math.min(TIMEOUT_MS, Math.max(1000, left)));
    if (!res.ok) {
      if (res.status !== undefined) lastStatus = res.status;
      continue;
    }
    answered = true;
    candidate = src.extract(res.data);
    if (candidate) break;
  }

  if (!candidate) {
    if (answered) return { ok: false, why: 'not found' };
    return { ok: false, why: lastStatus ? `X didn't answer (${lastStatus})` : "X didn't answer" };
  }

  const extra = { ...(candidate.dim ? { dim: candidate.dim } : {}), ...(candidate.duration ? { duration: candidate.duration } : {}) };
  let anySize = false;
  let outOfTime = false;
  for (const v of candidate.variants) {
    const left = deadline - now();
    if (left <= 0) {
      outOfTime = true;
      break;
    }
    const size = await headSize(v.url, fetchFn, Math.min(TIMEOUT_MS, Math.max(1000, left)));
    if (size !== null) anySize = true;
    if (size !== null && size <= VIDEO_MAX) return { ok: true, url: v.url, size, ...extra };
  }
  // every HEAD failed, or no time left to ask: the smallest, size unknown (the background's streamed cap decides)
  if (!anySize || outOfTime) return { ok: true, url: candidate.variants[candidate.variants.length - 1]!.url, ...extra };
  return { ok: false, why: 'too large' };
}
