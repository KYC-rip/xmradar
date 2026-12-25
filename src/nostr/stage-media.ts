/**
 * Chunked transfer of locally pasted/picked images and videos from the content script to the background
 * worker. A 50 MB video base64-encoded (~67 MB) exceeds Chrome's 64 MiB runtime.sendMessage IPC limit,
 * so local files are sent in 3 MB chunks and reassembled in the background before hashing and Blossom upload.
 */
import { VIDEO_MAX } from './x-video';

/** Raw bytes per IPC chunk (3 MB raw → 4 MB base64, well below Chrome/Firefox message limits). */
export const STAGE_CHUNK_BYTES = 3 * 1024 * 1024;
const MAX_ACTIVE_STAGES = 4;
const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif']);
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

export function bytesToBase64(bytes: Uint8Array): string {
  // chunked String.fromCharCode avoids call-stack limits on 3 MB buffers
  const step = 0x8000;
  let bin = '';
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, Math.min(i + step, bytes.length)));
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface StageChunkInput {
  sessionId: string;
  uploadId: string;
  chunkIndex: number;
  totalChunks: number;
  data: string;
  mime: string;
  kind?: 'video';
}

interface PendingStage {
  sessionId: string;
  mime: string;
  kind: 'video' | undefined;
  totalChunks: number;
  chunks: Uint8Array[];
  bytes: number;
}

/**
 * Stateful accumulator for chunked local-media uploads in the background worker.
 * Enforces sequential chunks, MIME allowlists, per-kind byte caps (20 MB image / 50 MB video),
 * and a hard cap on concurrent staged uploads.
 */
export function mediaStager(imageMax: number, videoMax = VIDEO_MAX) {
  const pending = new Map<string, PendingStage>();

  function clearSession(sessionId: string) {
    for (const [k, v] of pending) if (v.sessionId === sessionId) pending.delete(k);
  }

  function push(msg: StageChunkInput): { done: false } | { done: true; bytes: ArrayBuffer; mime: string } {
    if (
      typeof msg.uploadId !== 'string' ||
      !msg.uploadId ||
      msg.uploadId.length > 64 ||
      !Number.isInteger(msg.chunkIndex) ||
      !Number.isInteger(msg.totalChunks) ||
      msg.totalChunks < 1 ||
      msg.totalChunks > 64 ||
      msg.chunkIndex < 0 ||
      msg.chunkIndex >= msg.totalChunks
    ) {
      throw new Error('Bad media upload chunk');
    }
    const video = msg.kind === 'video';
    const mime = (msg.mime ?? '').split(';')[0]!.trim().toLowerCase();
    const allowed = video ? ALLOWED_VIDEO_MIMES : ALLOWED_IMAGE_MIMES;
    if (!allowed.has(mime)) throw new Error(`Unsupported ${video ? 'video' : 'image'} type (${mime || 'unknown'})`);

    const max = video ? videoMax : imageMax;
    const what = video ? 'Video' : 'Image';
    const key = `${msg.sessionId}:${msg.uploadId}`;
    let entry = pending.get(key);

    if (msg.chunkIndex === 0) {
      pending.delete(key);
      while (pending.size >= MAX_ACTIVE_STAGES) pending.delete(pending.keys().next().value!);
      entry = { sessionId: msg.sessionId, mime, kind: msg.kind, totalChunks: msg.totalChunks, chunks: [], bytes: 0 };
      pending.set(key, entry);
    } else if (!entry || entry.chunks.length !== msg.chunkIndex || entry.totalChunks !== msg.totalChunks || entry.mime !== mime || entry.kind !== msg.kind) {
      pending.delete(key);
      throw new Error('Media upload out of order');
    }

    let chunk: Uint8Array;
    try {
      chunk = base64ToBytes(msg.data);
    } catch {
      pending.delete(key);
      throw new Error('Malformed media chunk');
    }
    if (entry.bytes + chunk.byteLength > max) {
      pending.delete(key);
      throw new Error(`${what} is larger than ${Math.round(max / (1024 * 1024))} MB`);
    }
    entry.chunks.push(chunk);
    entry.bytes += chunk.byteLength;

    if (entry.chunks.length < entry.totalChunks) return { done: false };
    pending.delete(key);

    const out = new Uint8Array(entry.bytes);
    let offset = 0;
    for (const c of entry.chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return { done: true, bytes: out.buffer, mime: entry.mime };
  }

  return { push, clearSession, size: () => pending.size };
}
