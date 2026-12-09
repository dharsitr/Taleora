/**
 * Safe ZIP Reader for DOCX, EPUB, and ODT archives.
 * Protects against ZIP bombs (entry limit, uncompressed size cap) and path traversal.
 */

import { inflateRawSync } from "zlib";

const MAX_ZIP_ENTRIES = 800;
const MAX_TOTAL_UNCOMPRESSED_BYTES = 120 * 1024 * 1024; // 120 MB

export interface SafeZipArchive {
  entries: Map<string, Uint8Array>;
  getText(path: string): string | null;
  getBytes(path: string): Uint8Array | null;
  findPaths(prefixOrPredicate: string | ((p: string) => boolean)): string[];
}

function normalizeZipPath(name: string): string {
  const normalized = name.replace(/\\/g, "/").replace(/^\/+/, "");
  if (normalized.includes("..")) {
    throw new Error(`Unsafe ZIP entry path rejected: ${name}`);
  }
  return normalized;
}

export function readSafeZip(bytes: Uint8Array): SafeZipArchive {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const totalBytes = buf.length;

  // Locate End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  for (let i = totalBytes - 22; i >= Math.max(0, totalBytes - 65558); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error("Invalid or corrupted ZIP archive (missing EOCD header).");
  }

  const cdCount = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (cdCount > MAX_ZIP_ENTRIES) {
    throw new Error(`Archive exceeds maximum entry limit (${MAX_ZIP_ENTRIES}).`);
  }

  const entries = new Map<string, Uint8Array>();
  let totalUncompressed = 0;
  let offset = cdOffset;

  for (let i = 0; i < cdCount && offset + 46 <= eocdOffset; i++) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) break;

    const method = buf.readUInt16LE(offset + 10);
    const compSize = buf.readUInt32LE(offset + 20);
    const uncompSize = buf.readUInt32LE(offset + 24);
    const fnLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localHeaderOffset = buf.readUInt32LE(offset + 42);

    totalUncompressed += uncompSize;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new Error("Archive rejected: uncompressed size exceeds safety threshold (ZIP bomb guard).");
    }

    const rawName = buf.toString("utf8", offset + 46, offset + 46 + fnLen);
    offset += 46 + fnLen + extraLen + commentLen;

    if (rawName.endsWith("/")) continue;
    const safeName = normalizeZipPath(rawName);

    if (localHeaderOffset + 30 > totalBytes) continue;
    const localFnLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localFnLen + localExtraLen;
    const dataEnd = Math.min(totalBytes, dataStart + compSize);

    const compressedSlice = buf.subarray(dataStart, dataEnd);

    let output: Uint8Array;
    if (method === 0) {
      output = new Uint8Array(compressedSlice);
    } else if (method === 8) {
      const inflated = inflateRawSync(compressedSlice, {
        maxOutputLength: MAX_TOTAL_UNCOMPRESSED_BYTES,
      });
      output = new Uint8Array(inflated);
    } else {
      continue; // Skip unsupported compression method
    }

    entries.set(safeName, output);
  }

  return {
    entries,
    getText(targetPath: string): string | null {
      const exact = entries.get(targetPath);
      if (exact) return Buffer.from(exact).toString("utf8");
      const lower = targetPath.toLowerCase();
      for (const [k, v] of entries.entries()) {
        if (k.toLowerCase() === lower) return Buffer.from(v).toString("utf8");
      }
      return null;
    },
    getBytes(targetPath: string): Uint8Array | null {
      const exact = entries.get(targetPath);
      if (exact) return exact;
      const lower = targetPath.toLowerCase();
      for (const [k, v] of entries.entries()) {
        if (k.toLowerCase() === lower) return v;
      }
      return null;
    },
    findPaths(prefixOrPredicate: string | ((p: string) => boolean)): string[] {
      const keys = Array.from(entries.keys());
      if (typeof prefixOrPredicate === "string") {
        const lower = prefixOrPredicate.toLowerCase();
        return keys.filter((k) => k.toLowerCase().startsWith(lower));
      }
      return keys.filter(prefixOrPredicate);
    },
  };
}
