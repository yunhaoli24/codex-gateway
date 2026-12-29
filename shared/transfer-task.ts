import { z } from "zod";

export const transferTaskSchema = z.object({
  id: z.uuid(),
  hostId: z.number(),
  hostName: z.string(),
  scope: z.string(),
  kind: z.enum(["workspace", "attachment", "download", "archive"]),
  destination: z.string(),
  phase: z.enum(["queued", "saving", "retrying", "complete", "failed"]),
  loaded: z.number(),
  total: z.number(),
  speed: z.number(),
  createdAt: z.number(),
  files: z.array(
    z.object({
      name: z.string(),
      path: z.string(),
      size: z.number(),
      mimeType: z.string().nullable(),
      isImage: z.boolean(),
      status: z.enum(["pending", "success", "error"]),
      error: z
        .enum([
          "remoteFileAlreadyExists",
          "remoteFileUploadFailed",
          "downloadFileFailed",
          "downloadFolderZipFailed",
          "downloadTooLarge",
          "downloadCacheFull",
        ])
        .nullable(),
    }),
  ),
});
export type TransferTask = z.infer<typeof transferTaskSchema>;
export const UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;
export const MAX_UPLOAD_FILES = 8;
export const transferProgressSchema = z
  .object({
    type: z.literal("transfers.progress"),
    id: z.uuid(),
    loaded: z.number().optional(),
    speed: z.number().optional(),
  })
  .strict();
export type TransferProgress = z.infer<typeof transferProgressSchema>;
export function isDownload(task: Pick<TransferTask, "kind">) {
  return task.kind === "download" || task.kind === "archive";
}
