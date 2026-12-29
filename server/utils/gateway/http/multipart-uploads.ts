import Busboy, { type BusboyFileStream } from "@fastify/busboy";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { basename, extname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createError, type H3Event } from "h3";
import ensureError from "ensure-error";

import { MAX_UPLOAD_FILES, UPLOAD_CHUNK_BYTES } from "~~/shared/transfer-task";
const maxUploadFileMiB = Number(process.env.CODEX_GATEWAY_MAX_UPLOAD_FILE_MIB ?? 256);
export const maxUploadFileBytes = maxUploadFileMiB * 1024 * 1024;
if (
  !Number.isInteger(maxUploadFileMiB) ||
  maxUploadFileMiB < 1 ||
  !Number.isSafeInteger(maxUploadFileBytes)
) {
  throw new Error("CODEX_GATEWAY_MAX_UPLOAD_FILE_MIB must be a positive integer in MiB");
}

export interface ParsedUploadFile {
  originalName: string;
  mimeType: string | null;
  localPath: string;
  size: number;
}

export function streamMultipartUploads(
  event: H3Event,
  tempDir: string,
  chunk?: { previous?: ParsedUploadFile },
) {
  const contentType = event.node.req.headers["content-type"];
  if (typeof contentType !== "string" || contentType === "") {
    throw createError({ statusCode: 415, statusMessage: "Expected multipart content type" });
  }
  return new Promise<ParsedUploadFile[]>((resolve, reject) => {
    const parser = new Busboy({
      headers: { ...event.node.req.headers, "content-type": contentType },
      limits: {
        files: chunk ? 1 : MAX_UPLOAD_FILES,
        fileSize: chunk ? Math.min(UPLOAD_CHUNK_BYTES, maxUploadFileBytes) : maxUploadFileBytes,
        fields: 0,
        parts: MAX_UPLOAD_FILES,
      },
    });
    const files: ParsedUploadFile[] = [];
    const writes: Promise<void>[] = [];
    let limitError: Error | null = null;
    // settle() treats only undefined as success. Using null here makes every successful
    // non-image upload reject before SFTP starts, because limitError ?? writeError is null.
    let writeError: Error | undefined;
    let settled = false;

    const settle = (error?: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      event.node.req.off("aborted", handleAbort);
      if (error !== undefined) {
        reject(ensureError(error));
      } else {
        resolve(files);
      }
    };
    const handleAbort = () => {
      const error = createError({ statusCode: 499, statusMessage: "Upload request was aborted" });
      parser.destroy(error);
      settle(error);
    };

    parser.on("file", (fieldName, stream, filename, _encoding, mimeType) => {
      if (fieldName !== "files" || filename === "") {
        stream.resume();
        return;
      }
      const originalName = basename(filename);
      if (originalName === "." || originalName === ".." || originalName.includes("\0")) {
        limitError = createError({ statusCode: 400, statusMessage: "Invalid attachment filename" });
        stream.resume();
        return;
      }
      const safeName = `${randomUUID()}${extname(originalName)}`;
      const localPath = chunk?.previous?.localPath ?? join(tempDir, safeName);
      const file: ParsedUploadFile = {
        originalName,
        mimeType: mimeType === "" ? null : mimeType,
        localPath,
        size: 0,
      };
      stream.on("data", (chunk: Buffer) => {
        file.size += chunk.length;
      });
      stream.once("limit", () => {
        limitError = uploadLimitError(`Upload file exceeds ${maxUploadFileMiB} MiB`);
      });
      writes.push(
        writeUpload(stream, localPath, chunk?.previous !== undefined).catch((error) => {
          writeError ??= ensureError(error);
        }),
      );
      files.push(file);
    });
    parser.once("filesLimit", () => {
      limitError = uploadLimitError(`Upload accepts at most ${MAX_UPLOAD_FILES} files`);
    });
    parser.once("partsLimit", () => {
      limitError ??= uploadLimitError(`Upload accepts at most ${MAX_UPLOAD_FILES} parts`);
    });
    parser.once("error", settle);
    parser.once("finish", () => {
      void Promise.all(writes).then(() => settle(limitError ?? writeError));
    });
    event.node.req.once("aborted", handleAbort);
    event.node.req.pipe(parser);
  });
}

async function writeUpload(stream: BusboyFileStream, localPath: string, append: boolean) {
  await pipeline(stream, createWriteStream(localPath, { mode: 0o600, flags: append ? "a" : "wx" }));
}

function uploadLimitError(message: string) {
  return createError({ statusCode: 413, statusMessage: message });
}
