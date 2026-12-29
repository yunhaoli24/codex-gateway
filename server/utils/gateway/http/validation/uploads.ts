import { z } from "zod";

export const batchIdSchema = z.nanoid();
export const uploadQuerySchema = z.object({
  batch: batchIdSchema.optional(),
  scope: z.string().max(8192),
  hostId: z.coerce.number().int().positive(),
});
