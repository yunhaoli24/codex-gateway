import { z } from "zod";

export const uploadQuerySchema = z.object({
  scope: z.string().max(8192),
  hostId: z.coerce.number().int().positive(),
});
