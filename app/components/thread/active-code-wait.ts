import { z } from "zod";
import type { GatewayEvent, ThreadTimelineItem } from "~~/shared/types";
import { recordFromUnknown } from "~~/shared/utils/records";

const waitArgs = z.object({
  cell_id: z.string().min(1),
  yield_time_ms: z.number().int().nonnegative().default(10_000),
  terminate: z.boolean().optional(),
});

// Code Mode waits are transient: raw call/output pairs are not persisted timeline items.
// Look only in the existing bounded event tail and never add a row per poll to history.
export function activeCodeWait(
  events: GatewayEvent[],
  hostId: number | null,
  threadId: string | null,
  turnId: string,
  now: number,
): (ThreadTimelineItem & { startedAtMs: number; durationMs: number }) | null {
  const finished = new Set<string>();
  for (let i = events.length - 1; i >= 0; i--) {
    const entry = events[i]!;
    if (entry.hostId !== hostId || entry.threadId !== threadId) continue;
    const event = entry.event;
    if (
      event.type !== "notice" ||
      event.source !== "rawResponseItem/completed" ||
      event.params.turnId !== turnId
    )
      continue;
    const item = recordFromUnknown(event.params.item);
    if (!item || typeof item.call_id !== "string") continue;
    if (item.type === "function_call_output") {
      finished.add(item.call_id);
      continue;
    }
    if (
      item.type !== "function_call" ||
      item.name !== "wait" ||
      (item.namespace != null && item.namespace !== "functions") ||
      typeof item.arguments !== "string" ||
      finished.has(item.call_id)
    )
      continue;
    let args: unknown;
    try {
      args = JSON.parse(item.arguments);
    } catch {
      continue;
    }
    const parsed = waitArgs.safeParse(args);
    if (!parsed.success || parsed.data.terminate === true) continue;
    const startedAtMs = Date.parse(entry.createdAt);
    const durationMs = parsed.data.yield_time_ms;
    if (!Number.isFinite(startedAtMs) || startedAtMs + durationMs <= now) continue;
    return {
      type: "sleep",
      id: `wait:${item.call_id}`,
      turnId,
      startedAtMs,
      durationMs,
      status: "inProgress",
    };
  }
  return null;
}
