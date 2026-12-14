import { execRemoteSsh, type RemoteCodexEnv } from "./remote-codex";
import { shellQuote } from "../../../server/utils/gateway/infra/ssh/shell";

// Keep the output size and markers out of the prompt. The real Codex command
// tool still runs the script, including the wait for the second browser.
export async function prepareOutputCommand(
  remote: RemoteCodexEnv,
  kind: "live" | "history",
  marker = "",
) {
  const path = `/tmp/gateway-${kind}-${Date.now()}.sh`;
  const body =
    kind === "live"
      ? `head -c 300000 /dev/zero | tr '\\0' x
printf '\\n%s-tail\\n' ${shellQuote(marker)}
sleep 45`
      : `awk 'BEGIN { for (i=1; i<=6000; i++) printf "output-%05d abcdefghijklmnopqrstuvwxyz\\n", i }'`;
  await execRemoteSsh(remote, `printf '%s\\n' ${shellQuote(body)} > ${shellQuote(path)}`);
  return path;
}
