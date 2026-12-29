import { Mutex } from "async-mutex";
import { resolveSshConfig } from "../infra/ssh/ssh-config";
import type { HostWithSecret } from "../infra/ssh/ssh-types";

const lanes = new Map<string, Mutex>();
// Share bandwidth, not credentials: even different Gateway and SSH accounts
// targeting this endpoint must take turns. Each keeps its own authenticated client.
export function transferLane(host: HostWithSecret) {
  const resolved = resolveSshConfig(host);
  return JSON.stringify([resolved.hostName.toLowerCase(), host.port ?? resolved.port]);
}
export async function withTransferLane<T>(key: string, run: () => Promise<T>) {
  const mutex = lanes.get(key) ?? new Mutex();
  lanes.set(key, mutex);
  try {
    return await mutex.runExclusive(run);
  } finally {
    if (!mutex.isLocked()) lanes.delete(key);
  }
}
