import { z } from "zod";
import { reasoningSummarySchema } from "../reasoning-summary";
import { approvalsReviewerSchema, sandboxPolicySchema } from "../permissions";
import { threadEnvironmentSchema } from "../environments";
import type {
  ApprovalPolicy,
  ThreadCollaborationMode,
  ThreadAttachment,
  ThreadAttachmentsPage,
  ThreadGoal,
  ThreadSettingsState,
} from "../types/thread";
import type { RpcEnvelope } from "../types/records";
import type { ThreadHistoryItem, ThreadHistoryTurn } from "../thread-history/types";

const rpcIdSchema = z.union([z.string(), z.number()]);
const rpcErrorSchema = z
  .object({
    code: z.number(),
    message: z.string(),
    data: z.unknown().optional(),
  })
  .strict();
const rpcTraceSchema = z
  .object({
    traceparent: z.string().nullable().optional(),
    tracestate: z.string().nullable().optional(),
  })
  .strict()
  .nullable()
  .optional();

// Codex app-server uses four JSONL envelope shapes: request, notification, success response and
// error response. Keeping their discriminants required rejects `{}` and unrelated objects at the
// transport boundary instead of silently routing them as notifications.
export const rpcEnvelopeSchema = z.union([
  z
    .object({
      id: rpcIdSchema,
      method: z.string().min(1),
      params: z.unknown().optional(),
      trace: rpcTraceSchema,
    })
    .strict(),
  z
    .object({
      method: z.string().min(1),
      params: z.unknown().optional(),
      emittedAtMs: z.number().optional(),
    })
    .strict(),
  z.object({ id: rpcIdSchema, result: z.unknown() }).strict(),
  z.object({ id: rpcIdSchema, error: rpcErrorSchema }).strict(),
]);

export function parseRpcEnvelope(value: unknown): RpcEnvelope {
  return rpcEnvelopeSchema.parse(value);
}

const appServerCollaborationModeSchema = z
  .object({
    mode: z.enum(["default", "plan"]),
    settings: z
      .object({
        model: z.string().min(1),
        reasoning_effort: z.string().nullable().optional(),
        developer_instructions: z.string().nullable().optional(),
      })
      .strict(),
  })
  .strict();

const appServerThreadSettingsSchema = z
  .object({
    model: z.string().min(1),
    effort: z.string().nullable().optional(),
    summary: reasoningSummarySchema.nullable(),
    approvalPolicy: z.unknown(),
    approvalsReviewer: approvalsReviewerSchema,
    sandboxPolicy: sandboxPolicySchema,
    collaborationMode: appServerCollaborationModeSchema,
    environments: z.array(threadEnvironmentSchema).nullable(),
  })
  .loose();

export function threadCollaborationModeFromAppServer(
  value: unknown,
): ThreadCollaborationMode | null {
  const parsed = appServerCollaborationModeSchema.safeParse(value);
  if (!parsed.success) return null;
  return {
    mode: parsed.data.mode,
    settings: {
      model: parsed.data.settings.model,
      reasoningEffort: parsed.data.settings.reasoning_effort ?? null,
      developerInstructions: parsed.data.settings.developer_instructions ?? null,
    },
  };
}

export function threadSettingsFromAppServer(value: unknown): ThreadSettingsState | null {
  const parsed = appServerThreadSettingsSchema.safeParse(value);
  if (!parsed.success) return null;
  return {
    model: parsed.data.model,
    effort: parsed.data.effort ?? null,
    summary: parsed.data.summary,
    approvalPolicy: approvalPolicyFromAppServer(parsed.data.approvalPolicy),
    approvalsReviewer: parsed.data.approvalsReviewer,
    sandboxPolicy: parsed.data.sandboxPolicy,
    collaborationMode: threadCollaborationModeFromAppServer(parsed.data.collaborationMode),
    environments: parsed.data.environments,
  };
}

function approvalPolicyFromAppServer(value: unknown): ApprovalPolicy | null {
  return value === "untrusted" || value === "on-request" || value === "never" ? value : null;
}

const threadItemSchema = z
  .object({
    id: z.string().min(1),
    type: z.string().min(1),
    startedAtMs: z.number().nullable().optional(),
    completedAtMs: z.number().nullable().optional(),
  })
  .loose();

// 0.162.1 explicitly exports an open error union. Preserve unknown wire codes/details here,
// rather than dropping an otherwise valid turn or inventing internal Codex error variants.
const codexErrorInfoSchema = z.union([
  z.enum([
    "contextWindowExceeded",
    "sessionBudgetExceeded",
    "usageLimitExceeded",
    "apiKeySpendLimitExceeded",
    "projectSpendLimitExceeded",
    "organizationSpendLimitExceeded",
    "gatewaySpendLimitExceeded",
    "rateLimitExceeded",
    "flexUnavailable",
    "serverOverloaded",
    "modelNotFound",
    "policyCapacityUnavailable",
    "inferenceHookDenied",
    "cyberPolicy",
    "bioPolicy",
    "misalignmentPolicyViolation",
    "tooManyDenials",
    "internalServerError",
    "unauthorized",
    "badRequest",
    "threadRollbackFailed",
    "sandboxError",
    "other",
  ]),
  z.object({ httpConnectionFailed: z.object({ httpStatusCode: z.number().nullable() }).strict() }),
  z.object({
    responseStreamConnectionFailed: z.object({ httpStatusCode: z.number().nullable() }).strict(),
  }),
  z.object({
    responseStreamDisconnected: z.object({ httpStatusCode: z.number().nullable() }).strict(),
  }),
  z.object({
    responseTooManyFailedAttempts: z.object({ httpStatusCode: z.number().nullable() }).strict(),
  }),
  z.object({
    activeTurnNotSteerable: z.object({ turnKind: z.enum(["review", "compact"]) }).strict(),
  }),
  z.string(),
  z.record(z.string(), z.unknown()),
]);

export const threadTurnSchema = z
  .object({
    id: z.string().min(1),
    clientTurnId: z.string().nullable(),
    rootTurnId: z.string().nullable(),
    items: z.array(threadItemSchema),
    itemsView: z.enum(["notLoaded", "summary", "full"]),
    status: z.enum(["completed", "interrupted", "failed", "inProgress"]),
    error: z
      .object({
        message: z.string(),
        codexErrorInfo: codexErrorInfoSchema.nullable(),
        additionalDetails: z.string().nullable(),
        misalignment: z
          .object({
            errorType: z.string().nullable(),
            detailedExplanation: z.string().nullable(),
            steer: z.object({ message: z.string() }).strict().nullable(),
            reviewTarget: z.string().nullable().optional(),
          })
          .strict()
          .nullable(),
      })
      .loose()
      .nullable(),
    startedAt: z.number().nullable(),
    completedAt: z.number().nullable(),
    durationMs: z.number().nullable(),
  })
  .strict();

export type AppServerTurn = z.infer<typeof threadTurnSchema>;
export type CodexErrorInfo = NonNullable<NonNullable<AppServerTurn["error"]>["codexErrorInfo"]>;
export type MisalignmentErrorDetails = NonNullable<
  NonNullable<AppServerTurn["error"]>["misalignment"]
>;

const threadTimelineEntrySchema = z.discriminatedUnion("type", [
  z
    .object({
      type: z.literal("item"),
      position: z.number(),
      turnId: z.string().min(1),
      item: threadItemSchema,
    })
    .strict(),
  z.object({ type: z.literal("realtime"), position: z.number(), item: z.unknown() }).strict(),
  z
    .object({
      type: z.literal("turnStarted"),
      position: z.number(),
      turnId: z.string().min(1),
      startedAt: z.number().nullable(),
    })
    .strict(),
  z
    .object({
      type: z.literal("turnCompleted"),
      position: z.number(),
      turnId: z.string().min(1),
      status: z.string(),
      error: z.unknown().nullable(),
      startedAt: z.number().nullable(),
      completedAt: z.number().nullable(),
      durationMs: z.number().nullable(),
    })
    .strict(),
]);

export const threadTimelinePageSchema = z
  .object({
    data: z.array(threadTimelineEntrySchema),
    nextCursor: z.string().nullable(),
    activeRealtimeSessionAtPageStart: z.string().nullable(),
  })
  .strict();

export type AppServerTimelinePage = z.infer<typeof threadTimelinePageSchema>;
export type AppServerTimelineEntry = AppServerTimelinePage["data"][number];

export function parseThreadTimelinePage(value: unknown) {
  return threadTimelinePageSchema.parse(value);
}

// Item lookup and timeline paging have different wire contracts. Keep this response separate:
// detail reads return only requested persisted items, never timeline positions or cursors.
export const threadItemsReadResponseSchema = z
  .object({
    data: z.array(
      z
        .object({
          turnId: z.string().min(1),
          item: threadItemSchema,
          startedAtMs: z.number().nullable(),
          completedAtMs: z.number().nullable(),
          outputDeferred: z.boolean().optional(),
        })
        .strict(),
    ),
  })
  .strict();

export type AppServerItemsReadResponse = z.infer<typeof threadItemsReadResponseSchema>;

export const threadItemsListResponseSchema = threadItemsReadResponseSchema.extend({
  nextCursor: z.string().nullable(),
  backwardsCursor: z.string().nullable(),
});

export function parseThreadItemsReadResponse(value: unknown) {
  return threadItemsReadResponseSchema.parse(value);
}

export const appServerThreadStatusSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("notLoaded") }).strict(),
  z.object({ type: z.literal("idle") }).strict(),
  z.object({ type: z.literal("systemError") }).strict(),
  z
    .object({
      type: z.literal("active"),
      activeFlags: z.array(z.enum(["waitingOnApproval", "waitingOnUserInput"])),
    })
    .strict(),
]);

export type AppServerThreadStatus = z.infer<typeof appServerThreadStatusSchema>;

export function appServerThreadStatusFromUnknown(value: unknown) {
  const parsed = appServerThreadStatusSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export const appServerThreadSchema = z
  .object({
    id: z.string().min(1),
    environments: z.array(threadEnvironmentSchema).nullable(),
    extra: z.object({}).strict().nullable(),
    sessionId: z.string().min(1),
    forkedFromId: z.string().nullable(),
    // Attached forks remain distinct from subagents (parentThreadId). Do not classify them
    // as subagents or silently strip this official field at the strict DTO boundary.
    attachedToThreadId: z.string().nullable(),
    parentThreadId: z.string().nullable(),
    preview: z.string(),
    ephemeral: z.boolean(),
    section: z
      .object({
        id: z.string().min(1),
        name: z.string().min(1),
        appearance: z
          .object({
            icon: z.string().nullable(),
            color: z.string().nullable(),
          })
          .strict()
          .nullable(),
      })
      .strict()
      .nullable(),
    sectionEnteredAt: z.number().nullable(),
    projectId: z.string().nullable(),
    // Existing daemons can retain threads created before timeline pagination was enabled. The
    // Gateway never uses their legacy page fields; it normalizes this metadata and always reads
    // history through thread/timeline/list.
    historyMode: z.enum(["legacy", "paginated"]).transform(() => "paginated" as const),
    modelProvider: z.string(),
    model: z.string().nullable(),
    reasoningEffort: z.string().nullable(),
    createdAt: z.number(),
    updatedAt: z.number(),
    recencyAt: z.number().nullable(),
    status: appServerThreadStatusSchema,
    path: z.string().nullable(),
    cwd: z.string(),
    cliVersion: z.string(),
    originator: z.string().nullable(),
    name: z.string().nullable(),
    source: z.union([
      z.enum(["cli", "vscode", "exec", "appServer", "unknown"]),
      z.object({ custom: z.string() }).strict(),
      z
        .object({
          subAgent: z.union([
            z.enum(["review", "compact", "memory_consolidation"]),
            z.object({ other: z.string() }).strict(),
            z
              .object({
                thread_spawn: z
                  .object({
                    parent_thread_id: z.string(),
                    depth: z.number(),
                    agent_path: z.string().nullable(),
                    agent_nickname: z.string().nullable(),
                    agent_role: z.string().nullable(),
                  })
                  .strict(),
              })
              .strict(),
          ]),
        })
        .strict(),
    ]),
    canAcceptDirectInput: z.boolean().nullable(),
    threadSource: z.string().nullable(),
    agentNickname: z.string().nullable(),
    agentRole: z.string().nullable(),
    daybreakEnabled: z.boolean().nullable(),
    // Experimental clients can receive this field even though the public schema omits it.
    daybreakProgramPropagationEnrolled: z.boolean().nullable().optional(),
    gitInfo: z
      .object({
        sha: z.string().nullable(),
        branch: z.string().nullable(),
        originUrl: z.string().nullable(),
      })
      .strict()
      .nullable(),
    turns: z.array(threadTurnSchema),
  })
  .strict();

export type AppServerThread = z.infer<typeof appServerThreadSchema>;
export type AppServerThreadSection = NonNullable<AppServerThread["section"]>;
export type AppServerSessionSource = AppServerThread["source"];
export type AppServerSubAgentSource = Extract<
  AppServerSessionSource,
  { subAgent: unknown }
>["subAgent"];

export const gatewayThreadSchema = appServerThreadSchema.extend({
  hostId: z.number().int().positive(),
  pinned: z.boolean(),
  title: z.string().nullable(),
});

export function parseAppServerThread(value: unknown): AppServerThread {
  return appServerThreadSchema.parse(value);
}

export function appServerThreadFromUnknown(value: unknown): AppServerThread | null {
  const result = appServerThreadSchema.safeParse(value);
  return result.success ? result.data : null;
}

export function isAppServerSubAgentThread(
  thread: Pick<AppServerThread, "parentThreadId" | "source">,
) {
  const parentThreadId = thread.parentThreadId?.trim();
  return (
    (parentThreadId !== undefined && parentThreadId !== "") ||
    (typeof thread.source === "object" && "subAgent" in thread.source)
  );
}

const threadListPageSchema = z
  .object({
    data: z.array(appServerThreadSchema),
    nextCursor: z.string().nullable(),
  })
  .loose();

export interface AppServerThreadListPage {
  data: AppServerThread[];
  nextCursor: string | null;
}

export function parseThreadListPage(value: unknown): AppServerThreadListPage {
  const page = threadListPageSchema.parse(value);
  return { data: page.data, nextCursor: page.nextCursor };
}

export function threadHistoryItemFromUnknown(value: unknown): ThreadHistoryItem | null {
  const result = threadItemSchema.safeParse(value);
  return result.success ? result.data : null;
}

export function threadHistoryTurnFromUnknown(value: unknown): ThreadHistoryTurn | null {
  const result = threadTurnSchema.safeParse(value);
  return result.success ? result.data : null;
}

export const threadGoalSchema = z
  .object({
    threadId: z.string().min(1),
    objective: z.string(),
    status: z.enum(["active", "paused", "blocked", "usageLimited", "budgetLimited", "complete"]),
    tokenBudget: z.number().nullable(),
    tokensUsed: z.number(),
    timeUsedSeconds: z.number(),
    createdAt: z.number(),
    updatedAt: z.number(),
  })
  .loose();

export function parseThreadGoalSetResponse(value: unknown) {
  return z.object({ goal: threadGoalSchema }).loose().parse(value);
}

export function parseThreadGoalGetResponse(value: unknown) {
  return z.object({ goal: threadGoalSchema.nullable() }).loose().parse(value);
}

export function parseThreadGoalClearResponse(value: unknown) {
  return z.object({ cleared: z.boolean() }).loose().parse(value);
}

export function parseTurnStartResponse(value: unknown) {
  return z.object({ turn: threadTurnSchema.optional() }).loose().parse(value);
}

export function parseTurnSteerResponse(value: unknown) {
  return z.object({ turnId: z.string().optional() }).loose().parse(value);
}

export function parseTurnSettingsUpdateResponse(value: unknown) {
  return z
    .object({ status: z.enum(["applied", "targetUnavailable"]) })
    .strict()
    .parse(value);
}

const mcpRuntimeStatusSchema = z.enum([
  "notStarted",
  "starting",
  "connected",
  "authenticationRequired",
  "failed",
  "cancelled",
  "disabled",
]);

export function parseMcpServerStatusPage(value: unknown) {
  return z
    .object({
      data: z.array(
        z
          .object({
            name: z.string().min(1),
            runtimeStatus: mcpRuntimeStatusSchema.nullable(),
            pluginId: z.string().nullable(),
            tools: z.record(z.string(), z.unknown()),
            authStatus: z.enum(["unknown", "unsupported", "notLoggedIn", "bearerToken", "oAuth"]),
          })
          .loose(),
      ),
      nextCursor: z.string().nullable(),
    })
    .loose()
    .parse(value);
}

export function parseEmptyAppServerResponse(value: unknown) {
  return z.object({}).loose().parse(value);
}

export function parseInitializeResponse(value: unknown) {
  return z.object({ userAgent: z.string().optional() }).loose().parse(value);
}

export interface LoadedThreadsPage {
  data: string[];
  nextCursor?: string | null;
}

export function parseLoadedThreadsPage(value: unknown): LoadedThreadsPage {
  return z
    .object({
      data: z.array(z.string()).default([]),
      nextCursor: z.string().nullable().optional(),
    })
    .loose()
    .parse(value);
}

export function threadGoalFromUnknown(value: unknown): ThreadGoal | null {
  const result = threadGoalSchema.safeParse(value);
  return result.success ? result.data : null;
}

export function parseThreadStartResult(value: unknown) {
  const result = z.object({ thread: appServerThreadSchema }).loose().parse(value);
  return { raw: result, thread: result.thread };
}

export function parseThreadReadResult(value: unknown) {
  const result = z.object({ thread: appServerThreadSchema }).loose().parse(value);
  return { raw: result, thread: result.thread };
}

const threadResumeResultSchema = z
  .object({
    thread: appServerThreadSchema,
    model: z.string().min(1),
    reasoningEffort: z.string().nullable(),
    approvalPolicy: z.union([
      z.literal("untrusted"),
      z.literal("on-request"),
      z.literal("never"),
      z
        .object({
          granular: z
            .object({
              sandbox_approval: z.boolean(),
              rules: z.boolean(),
              skill_approval: z.boolean(),
              request_permissions: z.boolean(),
              mcp_elicitations: z.boolean(),
            })
            .strict(),
        })
        .strict(),
    ]),
  })
  .loose();

export function parseThreadResumeResult(value: unknown) {
  return threadResumeResultSchema.parse(value);
}

export const threadAttachmentSchema = z
  .object({
    id: z.string().min(1),
    attachmentType: z.string().min(1),
    identityKey: z.string().min(1),
    payload: z.unknown(),
    createdAt: z.number().int().nonnegative(),
  })
  .strict();

const threadAttachmentsPageSchema = z
  .object({
    data: z.array(threadAttachmentSchema),
    nextCursor: z.string().nullable().optional(),
  })
  .loose();

export function parseThreadAttachment(value: unknown): ThreadAttachment {
  return threadAttachmentSchema.parse(value);
}

export function parseThreadAttachmentsPage(value: unknown): ThreadAttachmentsPage {
  const page = threadAttachmentsPageSchema.parse(value);
  return { data: page.data, nextCursor: page.nextCursor ?? null };
}

export function parseThreadAttachmentAddResponse(value: unknown) {
  return z
    .object({
      outcome: z.enum(["created", "existing"]),
      attachment: threadAttachmentSchema,
    })
    .strict()
    .parse(value);
}

export function parseThreadAttachmentRemoveResponse(value: unknown) {
  return z.object({}).loose().parse(value);
}
