import type { RemoteDirectoryResult } from "~~/shared/types";

export interface RemoteDeleteTarget {
  path: string;
  type: "file" | "directory";
}

export interface FileWorkspaceScope {
  hostId: number;
  threadId: string;
  rootPath: string;
  openPaths: string[];
  activePath: string | null;
  expandedPaths: string[];
}

export interface RemoteDirectoryState extends RemoteDirectoryResult {
  loading: boolean;
  loaded: boolean;
  loadedAt: number;
  error: string | null;
  errorCode: string | null;
  stale: boolean;
}

export interface OpenWorkspaceFileInput {
  hostId: number;
  cwd?: string | null;
  threadId: string;
  path: string;
  line?: number | null;
  view?: "source" | "changes";
}
