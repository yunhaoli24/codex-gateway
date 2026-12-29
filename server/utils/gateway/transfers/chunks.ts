import { batchIdSchema } from "../http/validation/uploads";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createError, type H3Event } from "h3";
import { z } from "zod";
import { MAX_UPLOAD_FILES, UPLOAD_CHUNK_BYTES } from "~~/shared/transfer-task";
import { currentGatewayUserId } from "../state/memory";
import {
  maxUploadFileBytes,
  streamMultipartUploads,
  type ParsedUploadFile,
} from "../http/multipart-uploads";

export const chunkQuery = z.object({
  batch: batchIdSchema,
  index: z.coerce.number().int().min(0).lt(MAX_UPLOAD_FILES),
  offset: z.coerce.number().int().nonnegative(),
  size: z.coerce.number().int().nonnegative(),
});
interface Batch {
  userId: number;
  tempDir: Promise<string>;
  parts: ParsedUploadFile[];
  busy: boolean;
  remaining: number;
  expiry?: NodeJS.Timeout;
}
const batches = new Map<string, Batch>();
function discard(id: string, batch: Batch) {
  batches.delete(id);
  void batch.tempDir
    .then((dir) => rm(dir, { recursive: true, force: true }))
    .catch((error) => console.error("[uploads]", error));
}
function conflict() {
  return createError({ statusCode: 409, statusMessage: "Invalid upload chunk sequence" });
}

// Chunks are sequential and short-lived. Only the final authenticated upload
// request selects a destination; an incomplete batch never starts an SSH write.
export async function appendChunk(
  event: H3Event,
  { batch: id, index, offset, size }: z.infer<typeof chunkQuery>,
) {
  const userId = currentGatewayUserId();
  if (userId === null) throw createError({ statusCode: 401 });
  let batch = batches.get(id);
  if (!batch) {
    if (index !== 0 || offset !== 0) throw conflict();
    if ([...batches.values()].filter((b) => b.userId === userId).length >= 8)
      throw createError({ statusCode: 429, statusMessage: "Too many unfinished uploads" });
    batch = {
      userId,
      tempDir: mkdtemp(join(tmpdir(), "codex-gateway-upload-")),
      parts: [],
      busy: false,
      remaining: 0,
    };
    batches.set(id, batch);
  }
  if (batch.busy || batch.userId !== userId) throw conflict();
  batch.busy = true;
  clearTimeout(batch.expiry);
  try {
    const dir = await batch.tempDir;
    if (size > maxUploadFileBytes)
      throw createError({ statusCode: 413, statusMessage: "File exceeds upload limit" });
    const previous = batch.parts[index];
    if (
      batch.remaining === 0
        ? index !== batch.parts.length || offset !== 0
        : index !== batch.parts.length - 1 ||
          previous?.size !== offset ||
          size - offset !== batch.remaining
    )
      throw conflict();
    const [part] = await streamMultipartUploads(event, dir, { previous });
    if (!part || part.size !== Math.min(size - offset, UPLOAD_CHUNK_BYTES)) throw conflict();
    if (previous) {
      if (part.originalName !== previous.originalName || part.mimeType !== previous.mimeType)
        throw conflict();
      previous.size += part.size;
    } else batch.parts.push(part);
    batch.remaining = size - offset - part.size;
    batch.busy = false;
    const staged = batch;
    batch.expiry = setTimeout(() => discard(id, staged), 15 * 60_000);
    batch.expiry.unref();
  } catch (error) {
    discard(id, batch);
    throw error;
  }
}

export async function takeBatch(id: string) {
  const batch = batches.get(id);
  if (!batch || batch.busy || batch.remaining !== 0 || batch.userId !== currentGatewayUserId())
    throw conflict();
  batches.delete(id);
  clearTimeout(batch.expiry);
  return { tempDir: await batch.tempDir, parts: batch.parts };
}
