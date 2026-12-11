import { htmlToMarkdown } from './html-to-markdown';
import type { ExtractedArticle, ExtractedImage, Extractor } from './types';
import { fullSizeTwimg } from './x';
import {
  ARTICLE_BODY,
  ARTICLE_COVER_IMG,
  ARTICLE_RICH_BODY,
  ARTICLE_RICH_TEXT,
  ARTICLE_TITLE,
  READ_VIEW,
  TWEET,
} from '../dom/selectors';

const STATUS_PATH = /^\/([A-Za-z0-9_]{1,15})\/(?:status|article)\/(\d{1,20})(?:\/|$)/;
const TWITTER_EPOCH = 1288834974657n;

/** Tweet ID → creation time in ms. BigInt: IDs are above 2^53 and `>>` is 32-bit. */
export function snowflakeTime(id: string): number {
  return Number((BigInt(id) >> 22n) + TWITTER_EPOCH);
}

/** Tweet ID from an x.com/twitter.com status URL, or null. */
export function statusIdFromUrl(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !/^(?:www\.|mobile\.)?(?:x|twitter)\.com$/.test(u.hostname)) return null;
    return /^\/[A-Za-z0-9_]{1,15}\/status\/(\d{1,20})$/.exec(u.pathname.replace(/\/$/, ''))?.[1] ?? null;
  } catch {
    return null;
  }
}

function summarize(text: string, max = 300): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max / 2)).trimEnd()}…`;
}

interface ArticleParts {
  title: Element | null;
  body: Element | null;
  cover: Element | null;
}

/** Logged in: Draft.js read view. X nests it in the tweet, which is what the share menu hands over. */
function loggedInParts(target: Element): ArticleParts | null {
  const view = target.closest(READ_VIEW) ?? target.closest(TWEET)?.querySelector(READ_VIEW);
  if (!view) return null;
  const rich = view.querySelector(ARTICLE_RICH_TEXT);
  const body = rich?.querySelector(ARTICLE_RICH_BODY) ?? rich ?? null;
  if (!body) return null;
  const title = view.querySelector(ARTICLE_TITLE);
  // the cover is the photo above the title, outside the body
  const cover =
    [...view.querySelectorAll(ARTICLE_COVER_IMG)].find(
      (img) => !body?.contains(img) && (!title || img.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING),
    ) ?? null;
  return { title, body, cover };
}

/** Logged out: semantic HTML tagged with data-article-part. Matches a click anywhere in the article, title and cover included. */
function loggedOutParts(target: Element, doc: Document): ArticleParts | null {
  // the body the click is in, else the one whose article contains the click (title, cover)
  const body =
    target.closest('[data-article-part="body"]') ??
    [...doc.querySelectorAll('[data-article-part="body"]')].find((b) => {
      let root: Element | null = b.parentElement;
      while (root && !root.querySelector('[data-article-part="title"]')) root = root.parentElement;
      return root?.contains(target);
    });
  if (!body) return null;
  let root: Element | null = body.parentElement;
  while (root && !root.querySelector('[data-article-part="title"]')) root = root.parentElement;
  root ??= body.parentElement;
  if (!root?.contains(target)) return null;
  return {
    title: root.querySelector('[data-article-part="title"]'),
    body,
    cover: root.querySelector('[data-article-part="cover"] img'),
  };
}

/** 2026-12 X Article: semantic HTML inside `<article>` with `.x-article-body`, `<h1>` title, and cover image above `<h1>`. */
function semanticParts(target: Element, doc: Document): ArticleParts | null {
  const art = target.closest(TWEET);
  // When targeting a specific <article> (e.g. a reply below the article), only match if THAT article holds the body.
  const body =
    (art ? art.querySelector(ARTICLE_BODY) : target.closest(ARTICLE_BODY)) ??
    (!art
      ? [...doc.querySelectorAll(ARTICLE_BODY)].find((b) => {
          let r: Element | null = b.parentElement;
          while (r && r !== doc.body && !r.querySelector('h1')) r = r.parentElement;
          return !!r && r !== doc.body && r.contains(target);
        })
      : null);
  if (!body) return null;
  let root: Element | null = body.parentElement;
  const stop = art?.parentElement ?? doc.body;
  while (root && root !== stop && !root.querySelector('h1')) root = root.parentElement;
  if (!root || root === stop) root = art ?? body.parentElement;
  if (!root || !(art ?? root).contains(target)) return null;
  const title = [...root.querySelectorAll('h1')].find((h) => !body.contains(h)) ?? null;
  const cover =
    [...root.querySelectorAll('img')].find(
      (img) =>
        !body.contains(img) &&
        (img.getAttribute('alt') === 'Article cover image' || /pbs\.twimg\.com\/media\//.test(img.getAttribute('src') ?? '')) &&
        (!title || !!(img.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING)),
    ) ?? null;
  return { title, body, cover };
}

export function extractArticle(target: Element, doc: Document): { article: ExtractedArticle; sourceUrl: string } | null {
  const path = STATUS_PATH.exec(doc.location.pathname);
  if (!path) return null; // no stable ID to replace the article by
  const parts = loggedInParts(target) ?? semanticParts(target, doc) ?? loggedOutParts(target, doc);
  if (!parts?.body) return null;
  const title = (parts.title?.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!title) return null;

  const [, handle, id] = path as unknown as [string, string, string];
  const { markdown, images, firstParagraph } = htmlToMarkdown(parts.body, { baseUrl: 'https://x.com/', imageUrl: fullSizeTwimg });
  const coverSrc = parts.cover?.getAttribute('src');
  let cover: ExtractedImage | undefined;
  if (coverSrc) {
    try {
      const alt = parts.cover?.getAttribute('alt')?.trim();
      cover = { url: fullSizeTwimg(new URL(coverSrc, 'https://x.com/').toString()) };
      if (alt && alt !== 'Image' && alt !== 'Article cover image') cover.alt = alt;
    } catch {
      /* no cover */
    }
  }
  return {
    sourceUrl: `https://x.com/${handle}/status/${id}`,
    article: { id, title, markdown, summary: summarize(firstParagraph), cover, images, publishedAt: snowflakeTime(id) },
  };
}

export const xArticleExtractor: Extractor = {
  name: 'x-article',
  matches: (doc) => /(^|\.)(x|twitter)\.com$/.test(doc.location?.hostname ?? ''),
  extract(target, doc) {
    const found = extractArticle(target, doc);
    if (!found) return null;
    const { article, sourceUrl } = found;
    const images = article.cover && !article.images.some((i) => i.url === article.cover!.url) ? [article.cover, ...article.images] : article.images;
    return { site: 'x', text: article.markdown, images, sourceUrl, article };
  },
};
