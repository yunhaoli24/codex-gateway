import type { RealtimeClientMessage } from "~~/shared/types";
import { respondToServerRequestFromRealtime } from "../server-request-response";
import { interruptTurnFromRealtime } from "../turn-interrupt";
import { startTurnFromRealtime } from "../turn-start";
import { steerTurnFromRealtime } from "../turn-steer";
import { sendRealtimePeerMessage, type RealtimePeer } from "../peer-state";
import { requireRecord } from "../../http/validation/common";
import { threadBroker } from "../../runtime/broker";
import { hostStore } from "../../state/hosts";

export async function startTurn(
  peer: RealtimePeer,
  request: Extract<RealtimeClientMessage, { type: "turn.start" }>,
) {
  const result = await startTurnFromRealtime(request);
  sendRealtimePeerMessage(peer, {
    type: "turn.start.accepted",
    requestId: request.requestId,
    hostId: request.hostId,
    threadId: request.threadId,
    turn: result?.turn,
  });
}

export async function steerTurn(
  peer: RealtimePeer,
  request: Extract<RealtimeClientMessage, { type: "turn.steer" }>,
) {
  const result = await steerTurnFromRealtime(request);
  sendRealtimePeerMessage(peer, {
    type: "turn.steer.accepted",
    requestId: request.requestId,
    hostId: request.hostId,
    threadId: request.threadId,
    turnId: result?.turnId,
  });
}

export async function compactThread(
  peer: RealtimePeer,
  request: Extract<RealtimeClientMessage, { type: "thread.compact.start" }>,
) {
  const host = requireRecord(hostStore.getWithSecret(request.hostId), "Host not found");
  await threadBroker.compactThread(host, request.threadId);
  sendRealtimePeerMessage(peer, {
    type: "thread.compact.accepted",
    requestId: request.requestId,
    hostId: request.hostId,
    threadId: request.threadId,
  });
}

export async function interruptTurn(
  peer: RealtimePeer,
  request: Extract<RealtimeClientMessage, { type: "turn.interrupt" }>,
) {
  await interruptTurnFromRealtime(request);
  sendRealtimePeerMessage(peer, {
    type: "turn.interrupt.accepted",
    requestId: request.requestId,
    hostId: request.hostId,
    threadId: request.threadId,
  });
}

export async function updateTurnSettings(
  peer: RealtimePeer,
  request: Extract<RealtimeClientMessage, { type: "turn.settings.update" }>,
) {
  const host = requireRecord(hostStore.getWithSecret(request.hostId), "Host not found");
  const result = await threadBroker.updateTurnSettings(host, request.threadId, request.turnId, {
    model: request.model,
    effort: request.effort,
    summary: request.summary,
    ...(request.environments !== undefined ? { environments: request.environments } : {}),
  });
  sendRealtimePeerMessage(peer, {
    type: "turn.settings.updated",
    requestId: request.requestId,
    hostId: request.hostId,
    threadId: request.threadId,
    turnId: request.turnId,
    status: result.status,
  });
}

export async function respondToServerRequest(
  peer: RealtimePeer,
  request: Extract<RealtimeClientMessage, { type: "serverRequest.respond" }>,
) {
  await respondToServerRequestFromRealtime(request);
  sendRealtimePeerMessage(peer, {
    type: "serverRequest.respond.accepted",
    requestId: request.requestId,
    hostId: request.hostId,
    threadId: request.threadId,
    serverRequestId: request.serverRequestId,
  });
}

export function ping(
  peer: RealtimePeer,
  request: Extract<RealtimeClientMessage, { type: "ping" }>,
) {
  sendRealtimePeerMessage(peer, { type: "pong", nonce: request.nonce });
}
