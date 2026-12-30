// iOS standalone navigation to an attachment can replace the entire app
// with a system preview that has no Back or Done button (WebKit 236943).
export const standaloneShare =
  import.meta.client && "standalone" in navigator && navigator.standalone === true;
const memoryLimit = 50 * 1024 ** 2;
let memoryReserved = 0;
const prefix = "gateway-share-";
const lifetime = 15 * 60_000;

export class ShareUnavailable extends Error {}

export async function prepareShare(path: string, name: string, size: number, signal: AbortSignal) {
  if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function")
    throw new ShareUnavailable();
  const disk =
    typeof FileSystemFileHandle !== "undefined" &&
    typeof FileSystemFileHandle.prototype.createWritable === "function" &&
    typeof navigator.storage?.getDirectory === "function";

  const root = disk ? await navigator.storage.getDirectory() : undefined;
  const key = root ? prefix + Date.now() + "-" + crypto.randomUUID() : "";
  if (!root) {
    if (memoryReserved + size > memoryLimit) throw new ShareUnavailable();
    memoryReserved += size;
  }
  const dispose = () => {
    if (root) return root.removeEntry(key, { recursive: true }).catch(() => {});
    memoryReserved -= size;
  };
  try {
    let file: File;
    if (root) {
      // Clear orphans left by an iOS process kill without touching another tab's active writes.
      for await (const entry of root.keys()) {
        if (
          entry.startsWith(prefix) &&
          Number(entry.slice(prefix.length).split("-")[0]) < Date.now() - lifetime
        )
          await root.removeEntry(entry, { recursive: true }).catch(() => {});
      }
      signal.throwIfAborted();
      const folder = await root.getDirectoryHandle(key, { create: true });
      const handle = await folder.getFileHandle(name, { create: true });
      const response = await fetch(path, { signal, cache: "no-store" });
      if (!response.ok || !response.body) throw new Error("Download failed");
      await response.body.pipeTo(await handle.createWritable(), { signal });
      file = await handle.getFile();
    } else {
      const response = await fetch(path, { signal, cache: "no-store" });
      if (!response.ok || Number(response.headers.get("content-length")) !== size)
        throw new Error("Invalid download size");
      file = new File([await response.blob()], name);
    }
    signal.throwIfAborted();
    if (file.size !== size) throw new Error("Incomplete download");
    if (!navigator.canShare({ files: [file] })) throw new ShareUnavailable();
    return { file, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}
