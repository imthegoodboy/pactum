import type { Hex } from "viem";
import { LIMITS } from "./config";

export interface HashedDocument {
  name: string;
  size: number;
  type: string;
  /** SHA-256 of the file's bytes. */
  hash: Hex;
}

export class DocumentError extends Error {}

/**
 * Fingerprint a file in the browser. The bytes are read locally and never
 * sent anywhere; only this 32-byte hash goes on chain.
 */
export async function hashDocument(file: File): Promise<HashedDocument> {
  if (file.size === 0) throw new DocumentError("This file is empty.");
  if (file.size > LIMITS.maxFileBytes) {
    throw new DocumentError(`This file is ${formatBytes(file.size)}; Pactum fingerprints files up to ${formatBytes(LIMITS.maxFileBytes)}.`);
  }
  if (!globalThis.crypto?.subtle) {
    throw new DocumentError("This browser cannot fingerprint files here. Open Pactum over https.");
  }
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return { name: file.name, size: file.size, type: file.type, hash: `0x${hex}` };
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
