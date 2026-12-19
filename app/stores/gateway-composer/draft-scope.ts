import { selectedThreadKey } from "@/stores/gateway/thread-utils/identity";
import { workspaceDirectoryKey } from "~~/shared/utils/workspace";

export interface ComposerDraftScope {
  hostId: number | null;
  threadId: string | null;
  cwd: string | null;
}

export function composerDraftKey(scope: ComposerDraftScope) {
  if (scope.hostId === null) return null;
  if (scope.threadId !== null) return selectedThreadKey(scope.hostId, scope.threadId);
  if (scope.cwd === null || scope.cwd === "") return null;
  return `project:${workspaceDirectoryKey(scope.hostId, scope.cwd)}`;
}
