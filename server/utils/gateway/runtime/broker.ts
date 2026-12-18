import type {
  AgentProviderId,
  HostRecord,
  ThreadGoalStatus,
  ThreadSettingsUpdateInput,
} from "~~/shared/types";
import { INITIAL_TIMELINE_PAGE_LIMIT } from "~~/shared/config";
import type { ServerRequestResponseInput, TurnStartInput, TurnSteerInput } from "./types";
import { ControllerRegistry, type ThreadSubscriptionLease } from "./controller-registry";
import { ThreadOpenService } from "./thread-open-service";
import { ThreadTurnCommandService } from "./turn-commands";
import { ThreadGoalService } from "./thread-goals";
import { ThreadSettingsService } from "./thread-settings";
import { ThreadCatalogService } from "./thread-catalog";
import { ThreadHistoryReader } from "./thread-history-reader";
import { McpRuntimeService } from "./mcp-runtime";
import { AppServerFileService } from "./app-server-files";
import { providerAdapterFor } from "../agent/provider-registry";
import { remoteHosts } from "../state/remote-hosts";
import { ThreadAttachmentService } from "./thread-attachments";

class ThreadBroker {
  private readonly registry = new ControllerRegistry();
  private readonly historyReader = new ThreadHistoryReader(this.registry);
  private readonly openService = new ThreadOpenService(this.registry, this.historyReader);
  private readonly turnCommands = new ThreadTurnCommandService(this.registry, this.openService);
  private readonly goals = new ThreadGoalService(this.registry);
  private readonly settings = new ThreadSettingsService(this.registry);
  private readonly catalog = new ThreadCatalogService(this.registry);
  private readonly mcp = new McpRuntimeService(this.registry);
  private readonly files = new AppServerFileService(this.registry);
  private readonly attachments = new ThreadAttachmentService(this.registry);

  async openThread(
    host: HostRecord,
    threadId: string,
    limit = INITIAL_TIMELINE_PAGE_LIMIT,
    controller?: Awaited<ThreadSubscriptionLease["ready"]>,
    retryWriter = false,
  ) {
    return this.openService.openThread(host, threadId, limit, controller, retryWriter);
  }

  async startThread(
    host: HostRecord,
    params: Record<string, unknown>,
    providerId: AgentProviderId = "codex",
  ) {
    const client = await this.registry.getHostClient(host, providerId);
    // Paginated history is the current App Server storage model that can hydrate indexed Turn
    // pages without replaying an entire rollout JSONL. Keep this policy at the protocol boundary so
    // every Gateway-created thread uses it and browser DTOs do not need to expose storage details.
    const result = await client.request("thread/start", {
      ...params,
      historyMode: "paginated",
      // This official opt-in is fixed at thread creation and cannot be enabled by thread/resume.
      // It exposes exact per-response usage metadata without changing persisted rollout history.
      experimentalRawEvents: true,
    });
    const started = this.openService.startedThreadResult(host, result);
    await this.registry.retainStartedThreadSubscription(host, started.threadId, providerId);
    return started.result;
  }

  async startTurn(host: HostRecord, threadId: string, input: TurnStartInput) {
    return this.turnCommands.startTurn(host, threadId, input);
  }

  async steerTurn(host: HostRecord, threadId: string, input: TurnSteerInput) {
    return this.turnCommands.steerTurn(host, threadId, input);
  }

  async compactThread(host: HostRecord, threadId: string) {
    return this.turnCommands.compactThread(host, threadId);
  }

  async interruptTurn(host: HostRecord, threadId: string, turnId: string) {
    return this.turnCommands.interruptTurn(host, threadId, turnId);
  }

  async respondToServerRequest(
    host: HostRecord,
    threadId: string,
    input: ServerRequestResponseInput,
  ) {
    return this.turnCommands.respondToServerRequest(host, threadId, input);
  }

  async updateThreadSettings(host: HostRecord, threadId: string, input: ThreadSettingsUpdateInput) {
    return this.settings.updateThreadSettings(host, threadId, input);
  }

  async updateTurnSettings(
    host: HostRecord,
    threadId: string,
    turnId: string,
    input: import("~~/shared/types/thread").TurnSettingsUpdateInput,
  ) {
    return this.settings.updateTurnSettings(host, threadId, turnId, input);
  }

  async resolveThreadSettings(host: HostRecord, threadId: string) {
    return this.settings.resolveThreadSettings(host, threadId);
  }

  async readThreadSettings(host: HostRecord, threadId: string) {
    return this.settings.readThreadSettings(host, threadId);
  }

  async setThreadGoal(
    host: HostRecord,
    threadId: string,
    input: {
      objective?: string | null;
      status?: ThreadGoalStatus | null;
      tokenBudget?: number | null;
    },
  ) {
    return this.goals.setThreadGoal(host, threadId, input);
  }

  async getThreadGoal(host: HostRecord, threadId: string) {
    return this.goals.getThreadGoal(host, threadId);
  }

  async clearThreadGoal(host: HostRecord, threadId: string) {
    return this.goals.clearThreadGoal(host, threadId);
  }

  async listThreads(host: HostRecord, params: Record<string, unknown>) {
    return this.catalog.listThreads(host, params);
  }

  async listModels(host: HostRecord, params: Record<string, unknown>) {
    return this.catalog.listModels(host, params);
  }

  async readProjectDefaults(host: HostRecord, cwd: string, providerId: AgentProviderId = "codex") {
    const client = await this.registry.getHostClient(host, providerId);
    return providerAdapterFor(providerId).readProjectDefaults(client, cwd);
  }

  async renameThread(host: HostRecord, threadId: string, name: string) {
    return this.settings.renameThread(host, threadId, name);
  }

  async removeThread(host: HostRecord, threadId: string, mode: "archive" | "delete") {
    const client = await this.registry.getHostClient(host);
    const remoteKey = remoteHosts.key(host.id);
    await client.request(mode === "archive" ? "thread/archive" : "thread/delete", { threadId });
    if (remoteKey === null) this.registry.close(host.id, threadId);
    else remoteHosts.forEachAlias(remoteKey, (hostId) => this.registry.close(hostId, threadId));
    return remoteKey;
  }

  async listThreadTimelinePage(
    host: HostRecord,
    threadId: string,
    cursor: string | null,
    limit?: number,
  ) {
    return this.historyReader.listTimelinePage(host, threadId, cursor, limit);
  }

  async readThreadItems(host: HostRecord, threadId: string, turnId: string, itemIds: string[]) {
    return this.historyReader.readItems(host, threadId, turnId, itemIds);
  }

  async addThreadAttachment(
    host: HostRecord,
    input: {
      threadId: string;
      attachmentType: string;
      identityKey: string;
      payload: unknown;
    },
  ) {
    return this.attachments.add(host, input);
  }

  async listThreadAttachments(
    host: HostRecord,
    input: { threadId: string; cursor?: string | null; limit?: number },
  ) {
    return this.attachments.list(host, input);
  }

  async removeThreadAttachment(
    host: HostRecord,
    input: { threadId: string; attachmentType: string; identityKey: string },
  ) {
    return this.attachments.remove(host, input);
  }

  async getHostClient(host: HostRecord) {
    return this.registry.getHostClient(host);
  }

  async searchProjectFiles(
    host: HostRecord,
    rootPath: string,
    query: string,
    cancellationToken: string,
  ) {
    return this.files.search(host, rootPath, query, cancellationToken);
  }

  async watchProjectFiles(
    host: HostRecord,
    path: string,
    listener: Parameters<AppServerFileService["watch"]>[2],
  ) {
    return this.files.watch(host, path, listener);
  }

  async listMcpStatuses(host: HostRecord, threadId: string) {
    return this.mcp.listStatuses(host, threadId);
  }

  async startMcpEventStream(
    host: HostRecord,
    input: Parameters<McpRuntimeService["startEventStream"]>[1],
  ) {
    return this.mcp.startEventStream(host, input);
  }

  async stopMcpEventStream(host: HostRecord, subscriptionId: string) {
    return this.mcp.stopEventStream(host, subscriptionId);
  }

  controllersForHost(hostId: number) {
    return this.registry.controllersForHost(hostId);
  }

  hasController(hostId: number, threadId: string) {
    return this.registry.hasController(hostId, threadId);
  }

  retainUpstreamSubscription(host: HostRecord, threadId: string, owner: "browser" | "scoped") {
    return this.registry.retainSubscription(host, threadId, owner);
  }

  retainThreadActivation(host: HostRecord, threadId: string) {
    return this.registry.retainActivationController(host, threadId);
  }

  async restoreRetainedSubscriptions(host: HostRecord) {
    await this.registry.restoreRetainedSubscriptions(host);
  }

  close(hostId: number, threadId: string) {
    this.registry.close(hostId, threadId);
  }

  closeHost(hostId: number) {
    this.registry.closeHost(hostId);
  }

  disconnectHostTransport(hostId: number) {
    this.registry.disconnectHostTransport(hostId);
  }

  status() {
    return this.registry.status();
  }

  async refreshThreadState(
    host: HostRecord,
    threadId: string,
    limit = INITIAL_TIMELINE_PAGE_LIMIT,
  ) {
    return this.openService.refreshThreadState(host, threadId, limit);
  }

  async refreshThreadRuntimeStatus(host: HostRecord, threadId: string) {
    return this.openService.refreshThreadRuntimeStatus(host, threadId);
  }
}

export const threadBroker = new ThreadBroker();
