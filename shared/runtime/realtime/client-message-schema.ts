import { z } from "zod";
import { modelProviderOperationSchema } from "../../model-providers/protocol";
import { turnEnvironmentParamsSchema } from "../../environments";
import type { RealtimeClientMessage } from "../../types";
import { agentProviderIdSchema } from "../../agent/providers";
import { reasoningSummarySchema } from "../../reasoning-summary";
import { approvalsReviewerSchema, sandboxModeSchema } from "../../permissions";
import { uploadedFileSchema } from "../uploaded-file";
import { webPushEndpointSchema, webPushSubscriptionSchema } from "../../notifications/web-push";
import {
  nonEmptyString,
  nonNegativeId,
  nullableString,
  positiveId,
  requestIdField,
  threadScopeFields,
} from "./common";

const approvalPolicy = z.enum(["untrusted", "on-request", "never"]).nullable().optional();
const imageInput = z
  .object({
    path: z.string().optional(),
    url: z.string().optional(),
    detail: z.enum(["low", "high", "auto", "original"]).optional(),
  })
  .strict();
const collaborationMode = z
  .object({
    mode: z.enum(["default", "plan"]),
    settings: z
      .object({
        model: z.string(),
        reasoningEffort: nullableString,
        developerInstructions: nullableString,
      })
      .strict(),
  })
  .strict()
  .nullable()
  .optional();

// Every browser-controlled field is validated at the WebSocket trust boundary. Do not replace
// this union with a type-only assertion: malformed terminal/browser/attachment fields would then
// enter handlers as trusted values and fail far from the peer that supplied them.
export const realtimeClientMessageSchema: z.ZodType<RealtimeClientMessage> = z.discriminatedUnion(
  "type",
  [
    z
      .object({
        type: z.literal("modelProvider.request"),
        ...requestIdField,
        hostId: positiveId,
        operation: modelProviderOperationSchema,
      })
      .strict(),
    z
      .object({
        type: z.literal("thread.fork"),
        ...requestIdField,
        ...threadScopeFields,
        boundary: z.enum(["before", "after"]),
        turnId: nonEmptyString,
      })
      .strict(),
    z
      .object({
        type: z.literal("thread.items.list"),
        ...requestIdField,
        ...threadScopeFields,
        turnId: nonEmptyString,
        cursor: nullableString,
        limit: z.number().int().min(1).max(100).optional(),
      })
      .strict(),
    z
      .object({ type: z.literal("thread.archive"), ...requestIdField, ...threadScopeFields })
      .strict(),
    z
      .object({ type: z.literal("thread.delete"), ...requestIdField, ...threadScopeFields })
      .strict(),
    z.object({ type: z.literal("notification.webPush.configure"), ...requestIdField }).strict(),
    z
      .object({
        type: z.literal("notification.webPush.subscribe"),
        ...requestIdField,
        subscription: webPushSubscriptionSchema,
      })
      .strict(),
    z
      .object({
        type: z.literal("notification.webPush.unsubscribe"),
        ...requestIdField,
        endpoint: webPushEndpointSchema,
      })
      .strict(),
    z.object({ type: z.literal("auth.authenticate"), token: nonEmptyString }).strict(),
    z.object({ type: z.literal("host.lifecycle.subscribe") }).strict(),
    z.object({ type: z.literal("host.lifecycle.unsubscribe") }).strict(),
    z.object({ type: z.literal("host.upgrades.read"), ...requestIdField }).strict(),
    z
      .object({ type: z.literal("host.daemon.restart"), ...requestIdField, hostId: positiveId })
      .strict(),
    z
      .object({ type: z.literal("host.metrics.subscribe"), ...requestIdField, hostId: positiveId })
      .strict(),
    z.object({ type: z.literal("host.metrics.unsubscribe"), hostId: positiveId }).strict(),
    z.object({ type: z.literal("host.mfa.connect"), hostId: positiveId }).strict(),
    z.object({ type: z.literal("host.mfa.submit"), hostId: positiveId, code: z.string() }).strict(),
    z.object({ type: z.literal("host.mfa.cancel"), hostId: positiveId }).strict(),
    z
      .object({
        type: z.literal("project.defaults.read"),
        ...requestIdField,
        hostId: positiveId,
        cwd: nonEmptyString,
        provider: agentProviderIdSchema.optional(),
      })
      .strict(),
    z
      .object({ type: z.literal("tmux.sessions.subscribe"), ...requestIdField, hostId: positiveId })
      .strict(),
    z
      .object({ type: z.literal("tmux.sessions.refresh"), ...requestIdField, hostId: positiveId })
      .strict(),
    z.object({ type: z.literal("tmux.sessions.unsubscribe"), hostId: positiveId }).strict(),
    z
      .object({
        type: z.literal("thread.activate"),
        ...requestIdField,
        ...threadScopeFields,
        limit: positiveId.optional(),
        retryWriter: z.boolean().optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal("thread.subscribe"),
        ...threadScopeFields,
        afterId: nonNegativeId.optional(),
        afterEpoch: nonEmptyString.optional(),
      })
      .strict(),
    z.object({ type: z.literal("thread.unsubscribe"), ...threadScopeFields }).strict(),
    z
      .object({
        type: z.literal("thread.settings.read"),
        ...requestIdField,
        ...threadScopeFields,
      })
      .strict(),
    z
      .object({
        type: z.literal("thread.timeline.load"),
        ...requestIdField,
        ...threadScopeFields,
        cursor: nullableString,
        limit: positiveId.optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal("thread.items.read"),
        ...requestIdField,
        ...threadScopeFields,
        turnId: nonEmptyString,
        itemIds: z.array(nonEmptyString).min(1).max(100),
        outputEnd: z.number().int().nonnegative().optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal("thread.attachments.list"),
        ...requestIdField,
        ...threadScopeFields,
        cursor: nullableString,
        limit: positiveId.optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal("thread.attachment.add"),
        ...requestIdField,
        ...threadScopeFields,
        attachmentType: nonEmptyString,
        identityKey: nonEmptyString,
        payload: z.unknown(),
      })
      .strict(),
    z
      .object({
        type: z.literal("thread.attachment.remove"),
        ...requestIdField,
        ...threadScopeFields,
        attachmentType: nonEmptyString,
        identityKey: nonEmptyString,
      })
      .strict(),
    z
      .object({
        type: z.literal("thread.start"),
        ...requestIdField,
        hostId: positiveId,
        cwd: nullableString,
        provider: agentProviderIdSchema.optional(),
        model: nullableString,
        effort: nullableString,
        summary: reasoningSummarySchema.nullable().optional(),
        approvalPolicy,
        approvalsReviewer: approvalsReviewerSchema.optional(),
        sandbox: sandboxModeSchema.optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal("turn.start"),
        ...requestIdField,
        ...threadScopeFields,
        text: z.string(),
        clientUserMessageId: nullableString,
        cwd: nullableString,
        model: nullableString,
        effort: nullableString,
        summary: reasoningSummarySchema.nullable().optional(),
        approvalPolicy,
        collaborationMode,
        images: z.array(imageInput).optional(),
        files: z.array(uploadedFileSchema).optional(),
        references: z
          .array(
            z
              .object({
                type: z.literal("file"),
                path: nonEmptyString,
                name: nonEmptyString,
              })
              .strict(),
          )
          .max(10)
          .optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal("turn.steer"),
        ...requestIdField,
        ...threadScopeFields,
        expectedTurnId: nonEmptyString,
        text: z.string(),
        clientUserMessageId: nullableString,
        images: z.array(imageInput).optional(),
        files: z.array(uploadedFileSchema).optional(),
        references: z
          .array(
            z
              .object({
                type: z.literal("file"),
                path: nonEmptyString,
                name: nonEmptyString,
              })
              .strict(),
          )
          .max(10)
          .optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal("thread.compact.start"),
        ...requestIdField,
        ...threadScopeFields,
      })
      .strict(),
    z
      .object({
        type: z.literal("turn.interrupt"),
        ...requestIdField,
        ...threadScopeFields,
        turnId: nonEmptyString,
      })
      .strict(),
    z
      .object({
        type: z.literal("turn.settings.update"),
        ...requestIdField,
        ...threadScopeFields,
        turnId: nonEmptyString,
        model: nullableString,
        effort: nullableString,
        summary: reasoningSummarySchema.nullable().optional(),
        environments: z.array(turnEnvironmentParamsSchema).nullable().optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal("mcp.status.list"),
        ...requestIdField,
        ...threadScopeFields,
      })
      .strict(),
    z
      .object({
        type: z.literal("mcp.event.stream.start"),
        ...requestIdField,
        ...threadScopeFields,
        server: nonEmptyString,
        subscriptionId: nonEmptyString,
        name: nonEmptyString,
        arguments: z.unknown(),
        meta: z.unknown().optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal("mcp.event.stream.stop"),
        ...requestIdField,
        ...threadScopeFields,
        subscriptionId: nonEmptyString,
      })
      .strict(),
    z
      .object({
        type: z.literal("thread.goal.set"),
        ...requestIdField,
        ...threadScopeFields,
        objective: nullableString,
        status: z
          .enum(["active", "paused", "blocked", "usageLimited", "budgetLimited", "complete"])
          .nullable()
          .optional(),
        tokenBudget: z.number().int().positive().nullable().optional(),
      })
      .strict(),
    z
      .object({ type: z.literal("thread.goal.clear"), ...requestIdField, ...threadScopeFields })
      .strict(),
    z
      .object({ type: z.literal("thread.goal.get"), ...requestIdField, ...threadScopeFields })
      .strict(),
    z
      .object({
        type: z.literal("serverRequest.respond"),
        ...requestIdField,
        ...threadScopeFields,
        serverRequestId: z.union([z.string(), z.number()]),
        result: z.unknown().optional(),
        error: z
          .object({ code: z.number(), message: z.string(), data: z.unknown().optional() })
          .strict()
          .optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal("terminal.open"),
        ...requestIdField,
        hostId: positiveId,
        threadId: nullableString,
        cwd: nullableString,
        title: nullableString,
        scope: z.enum(["host", "project", "thread"]),
        cols: positiveId,
        rows: positiveId,
      })
      .strict(),
    z.object({ type: z.literal("terminal.list"), ...requestIdField }).strict(),
    z
      .object({ type: z.literal("terminal.input"), sessionId: nonEmptyString, data: z.string() })
      .strict(),
    z
      .object({
        type: z.literal("terminal.resize"),
        sessionId: nonEmptyString,
        cols: positiveId,
        rows: positiveId,
      })
      .strict(),
    z
      .object({ type: z.literal("terminal.close"), ...requestIdField, sessionId: nonEmptyString })
      .strict(),
    z
      .object({
        type: z.literal("browser.open"),
        ...requestIdField,
        hostId: positiveId,
        cwd: nullableString,
        threadId: nullableString,
        panelId: nonEmptyString,
        targetUrl: nonEmptyString,
        allowInsecureTls: z.boolean().optional(),
      })
      .strict(),
    z
      .object({ type: z.literal("browser.close"), ...requestIdField, sessionId: nonEmptyString })
      .strict(),
    z
      .object({
        type: z.literal("browser.allowInsecureTls"),
        ...requestIdField,
        sessionId: nonEmptyString,
        allowInsecureTls: z.boolean(),
      })
      .strict(),
    z
      .object({
        type: z.literal("file.search"),
        ...requestIdField,
        hostId: positiveId,
        cwd: nonEmptyString,
        query: z.string().max(500),
        cancellationToken: nonEmptyString,
      })
      .strict(),
    z
      .object({
        type: z.literal("file.watch.subscribe"),
        ...requestIdField,
        ...threadScopeFields,
        cwd: nonEmptyString,
        paths: z.array(nonEmptyString).min(1).max(256),
      })
      .strict(),
    z
      .object({
        type: z.literal("file.watch.unsubscribe"),
        ...threadScopeFields,
        cwd: nonEmptyString,
        subscriptionId: nonEmptyString,
      })
      .strict(),
    z
      .object({
        type: z.literal("file.git.compare"),
        ...requestIdField,
        hostId: positiveId,
        cwd: nonEmptyString,
        path: nonEmptyString,
      })
      .strict(),
    z
      .object({
        type: z.literal("file.git.workspace.inspect"),
        ...requestIdField,
        hostId: positiveId,
        cwd: nonEmptyString,
        rootPath: nonEmptyString,
      })
      .strict(),
    z.object({ type: z.literal("ping"), nonce: z.string().optional() }).strict(),
  ],
);
