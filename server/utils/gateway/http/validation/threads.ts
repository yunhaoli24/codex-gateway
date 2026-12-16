import { z } from "zod";
import { turnEnvironmentParamsSchema } from "~~/shared/environments";
import { INITIAL_TIMELINE_PAGE_LIMIT } from "~~/shared/config";
import { agentProviderIdSchema } from "~~/shared/agent/providers";
import { reasoningSummarySchema } from "~~/shared/reasoning-summary";
import {
  approvalsReviewerSchema,
  sandboxModeSchema,
  sandboxPolicySchema,
} from "~~/shared/permissions";
import { uploadedFileSchema } from "~~/shared/runtime/uploaded-file";

export const threadListSchema = z.object({
  hostId: z.coerce.number().int().positive(),
  cwd: z.string().trim().nullable().optional(),
  searchTerm: z.string().trim().nullable().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.string().trim().nullable().optional(),
  useRemoteStateIndexOnly: z.coerce.boolean().optional(),
});

export const threadOpenSchema = z.object({
  hostId: z.coerce.number().int().positive(),
  threadId: z.string().trim().min(1),
  limit: z.coerce.number().int().min(1).max(100).default(INITIAL_TIMELINE_PAGE_LIMIT),
  retryWriter: z.boolean().optional(),
});

export const threadMetadataListSchema = z.object({
  hostId: z.coerce.number().int().positive(),
  threadIds: z
    .string()
    .transform((value) => [...new Set(value.split(",").map((item) => item.trim()))])
    .pipe(z.array(z.string().min(1)).min(1).max(20)),
});

export const threadRenameSchema = z.object({
  hostId: z.coerce.number().int().positive(),
  threadId: z.string().trim().min(1),
  name: z.string().trim().min(1).max(200),
});

export const threadSettingFields = {
  model: z.string().trim().nullable().optional(),
  effort: z.string().trim().min(1).nullable().optional(),
  summary: reasoningSummarySchema.nullable().optional(),
  approvalPolicy: z.enum(["untrusted", "on-request", "never"]).nullable().optional(),
};

const collaborationModeSchema = z
  .object({
    mode: z.enum(["default", "plan"]),
    settings: z.object({
      model: z.string().trim().min(1),
      reasoningEffort: z.string().trim().min(1).nullable().optional(),
      developerInstructions: z.string().nullable().optional(),
    }),
  })
  .nullable()
  .optional();

const imageInputSchema = z
  .object({
    path: z.string().trim().min(1).optional(),
    url: z.string().trim().min(1).optional(),
    detail: z.enum(["low", "high", "auto", "original"]).optional(),
  })
  .refine((image) => image.path !== undefined || image.url !== undefined, {
    message: "Image must include path or url",
  });

const fileReferenceSchema = z
  .object({
    type: z.literal("file"),
    path: z.string().trim().min(1),
    name: z.string().trim().min(1),
  })
  .strict();

export const threadStartSchema = z.object({
  hostId: z.coerce.number().int().positive(),
  cwd: z.string().trim().nullable().optional(),
  provider: agentProviderIdSchema.optional(),
  ...threadSettingFields,
  approvalsReviewer: approvalsReviewerSchema.optional(),
  sandbox: sandboxModeSchema.optional(),
});

export const threadSettingsUpdateSchema = z.object({
  hostId: z.coerce.number().int().positive(),
  threadId: z.string().trim().min(1),
  ...threadSettingFields,
  approvalsReviewer: approvalsReviewerSchema.optional(),
  sandboxPolicy: sandboxPolicySchema.nullable().optional(),
  collaborationMode: collaborationModeSchema,
  environments: z.array(turnEnvironmentParamsSchema).nullable().optional(),
});

export const turnStartSchema = z.object({
  hostId: z.coerce.number().int().positive(),
  threadId: z.string().trim().min(1),
  text: z.string().trim().default(""),
  clientUserMessageId: z.string().trim().nullable().optional(),
  cwd: z.string().trim().nullable().optional(),
  ...threadSettingFields,
  collaborationMode: collaborationModeSchema,
  images: z.array(imageInputSchema).default([]),
  files: z.array(uploadedFileSchema).default([]),
  references: z.array(fileReferenceSchema).max(10).default([]),
});

export const turnSteerSchema = z.object({
  hostId: z.coerce.number().int().positive(),
  threadId: z.string().trim().min(1),
  expectedTurnId: z.string().trim().min(1),
  text: z.string().trim().default(""),
  clientUserMessageId: z.string().trim().nullable().optional(),
  images: z.array(imageInputSchema).default([]),
  files: z.array(uploadedFileSchema).default([]),
  references: z.array(fileReferenceSchema).max(10).default([]),
});

export const turnInterruptSchema = z.object({
  hostId: z.coerce.number().int().positive(),
  threadId: z.string().trim().min(1),
  turnId: z.string().trim().min(1),
});

export const serverRequestResponseSchema = z
  .object({
    hostId: z.coerce.number().int().positive(),
    threadId: z.string().trim().min(1),
    requestId: z.union([z.string().trim().min(1), z.number().int()]),
    result: z.unknown().optional(),
    error: z
      .object({
        code: z.coerce.number().int(),
        message: z.string().trim().min(1),
        data: z.unknown().optional(),
      })
      .optional(),
  })
  .refine((input) => !(input.result !== undefined && input.error), {
    message: "Provide either result or error, not both",
  });
