/** What a paste, drop, or file-picker selection into the composer adds as images or videos (always uploaded to Blossom). */
import { VIDEO_MAX } from '../../nostr/x-video';

export const MAX_PASTED_BYTES = 20 * 1024 * 1024;
export const MAX_PASTED_VIDEO_BYTES = VIDEO_MAX;
export const MAX_PASTED_TOTAL = 100 * 1024 * 1024;
export const MAX_PASTED_IMAGES = 8;

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']);
const VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const EXT_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
};

export const ACCEPT_MEDIA = [...IMAGE_TYPES, ...VIDEO_TYPES, '.mp4', '.webm', '.mov'].join(',');

/** Resolved MIME for a supported image or video file (falls back to extension when OS omits type), or null. */
export function mediaMime(file: Pick<File, 'type' | 'name'>): string | null {
  const raw = (file.type ?? '').split(';')[0]!.trim().toLowerCase();
  if (IMAGE_TYPES.has(raw) || VIDEO_TYPES.has(raw)) return raw;
  if (raw) return null;
  const ext = /\.([a-z0-9]+)$/i.exec(file.name ?? '')?.[1]?.toLowerCase();
  return ext ? (EXT_MIME[ext] ?? null) : null;
}

export const isVideoFile = (file: Pick<File, 'type' | 'name'>): boolean => {
  const mime = mediaMime(file);
  return !!mime && VIDEO_TYPES.has(mime);
};

/** what's still allowed: items and bytes */
export interface Room {
  count: number;
  bytes: number;
}

export interface PastedFiles {
  images: File[];
  /** why a file was left out, for the status line */
  refused: string[];
}

/**
 * The files of a paste or drop: `files` when it has any, else the file `items` (some clipboards fill only one).
 * Never both: when both are filled they hold the same files, and each `getAsFile()` copy carries a new
 * timestamp, so a pasted screenshot would be added twice.
 */
function filesOf(data: DataTransfer): File[] {
  const files = Array.from(data.files ?? []);
  if (files.length) return files;
  return Array.from(data.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter((f): f is File => !!f);
}

/** Validate a list of candidate files (from paste, drop, or file picker) against type, size, and room limits. */
export function mediaFiles(files: Iterable<File>, room: Room): PastedFiles {
  const out: PastedFiles = { images: [], refused: [] };
  let { count, bytes } = room;
  const totalMb = Math.round(MAX_PASTED_TOTAL / (1024 * 1024));
  for (const file of files) {
    const mime = mediaMime(file);
    const video = !!mime && VIDEO_TYPES.has(mime);
    const name = file.name || (video ? 'video' : 'image');
    const maxBytes = video ? MAX_PASTED_VIDEO_BYTES : MAX_PASTED_BYTES;
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    if (!mime) out.refused.push(`${file.name || 'file'} isn't a supported image or video`);
    else if (file.size > maxBytes) out.refused.push(`${name} is larger than ${maxMb} MB`);
    else if (count <= 0) out.refused.push(`${name}: no room for more than ${MAX_PASTED_IMAGES} added files`);
    else if (file.size > bytes) out.refused.push(`${name}: added media can't pass ${totalMb} MB in all`);
    else {
      out.images.push(file);
      count--;
      bytes -= file.size;
    }
  }
  return out;
}

/**
 * The image and video files in a paste or drop. A paste that also carries text (copied from a page or a document,
 * which often brings a rendered picture along) stays a text paste; a drop only takes files.
 */
export function imageFiles(data: DataTransfer | null, kind: 'paste' | 'drop', room: Room): PastedFiles {
  if (!data) return { images: [], refused: [] };
  if (kind === 'paste' && data.getData('text/plain')) return { images: [], refused: [] };
  return mediaFiles(filesOf(data), room);
}

export interface PasteTarget {
  /** a note that isn't publishing: media can be added */
  accepts(): boolean;
  room(): Room;
  add(file: File): void;
  status(text: string, kind: 'info' | 'error'): void;
}

function addedMessage(files: File[]): string {
  if (!files.length) return '';
  if (files.length === 1) return `${isVideoFile(files[0]!) ? 'Video' : 'Image'} added; uploaded to Blossom when you publish.`;
  const allVideos = files.every(isVideoFile);
  const allImages = files.every((f) => !isVideoFile(f));
  const noun = allVideos ? 'videos' : allImages ? 'images' : 'files';
  return `${files.length} ${noun} added; uploaded to Blossom when you publish.`;
}

/** Add files selected from a file input into the composer. */
export function addMediaFiles(files: Iterable<File>, target: PasteTarget): void {
  if (!target.accepts()) {
    target.status('Media can only be added to a note, and not while it is publishing', 'error');
    return;
  }
  const { images, refused } = mediaFiles(files, target.room());
  if (!images.length && !refused.length) return;
  for (const file of images) target.add(file);
  const added = addedMessage(images);
  if (refused.length) target.status(`${added ? `${added} ` : ''}Not added: ${[...new Set(refused)].join('; ')}`, 'error');
  else target.status(added, 'info');
}

/** A paste or drop on the composer: images/videos are added, text pastes go through, a file drop never opens the file. */
export function onPasteOrDrop(e: { preventDefault(): void }, data: DataTransfer | null, kind: 'paste' | 'drop', target: PasteTarget): void {
  // a dropped file the page doesn't take would be opened by the browser, leaving the composer
  const fileDrop = kind === 'drop' && !!data && Array.from(data.types ?? []).includes('Files');
  if (!target.accepts()) {
    if (fileDrop) {
      e.preventDefault();
      target.status('Media can only be added to a note, and not while it is publishing', 'error');
    }
    return;
  }
  const { images, refused } = imageFiles(data, kind, target.room());
  if (!images.length && !refused.length) {
    if (fileDrop) e.preventDefault();
    return;
  }
  e.preventDefault();
  for (const file of images) target.add(file);
  const added = addedMessage(images);
  if (refused.length) target.status(`${added ? `${added} ` : ''}Not added: ${[...new Set(refused)].join('; ')}`, 'error');
  else target.status(added, 'info');
}
