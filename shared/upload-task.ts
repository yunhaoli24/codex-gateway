import { z } from "zod";

export const uploadTaskSchema = z.object({
  id: z.uuid(),
  hostId: z.number(),
  hostName: z.string(),
  scope: z.string(),
  kind: z.enum(["workspace", "attachment"]),
  destination: z.string(),
  phase: z.enum(["saving", "retrying", "complete", "failed"]),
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
      error: z.enum(["remoteFileAlreadyExists", "remoteFileUploadFailed"]).nullable(),
    }),
  ),
});
export type UploadTask = z.infer<typeof uploadTaskSchema>;
