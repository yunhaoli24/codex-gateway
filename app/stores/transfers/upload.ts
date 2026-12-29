import { UPLOAD_CHUNK_BYTES, MAX_UPLOAD_FILES } from "~~/shared/transfer-task";
import { gatewayUpload } from "@/utils/gateway-api";

export async function uploadFiles(
  batch: string,
  endpoint: string,
  query: URLSearchParams,
  files: File[],
  signal: AbortSignal,
  report: (bytes: number) => void,
) {
  const total = files.reduce((sum, file) => sum + file.size, 0);
  const form = new FormData();
  if (files.length > MAX_UPLOAD_FILES)
    throw new Error(useNuxtApp().$i18n.t("app.uploadFileCountLimit", { limit: MAX_UPLOAD_FILES }));
  if (total <= UPLOAD_CHUNK_BYTES) {
    for (const file of files) form.append("files", file, file.name);
  } else {
    let sent = 0;
    for (const [index, file] of files.entries()) {
      let offset = 0;
      do {
        const part = file.slice(offset, offset + UPLOAD_CHUNK_BYTES, file.type);
        const body = new FormData();
        body.append("files", part, file.name);
        const params = new URLSearchParams({
          batch,
          index: String(index),
          offset: String(offset),
          size: String(file.size),
        });
        await gatewayUpload("/api/uploads/chunk?" + params, {
          body,
          signal,
          onProgress(loaded, length) {
            if (length !== null && length > 0)
              report(sent + Math.floor((part.size * loaded) / length));
          },
        });
        sent += part.size;
        offset += part.size;
        report(sent);
      } while (offset < file.size);
    }
    query.set("batch", batch);
  }
  return gatewayUpload(endpoint + query, {
    body: form,
    signal,
    onProgress(loaded, length) {
      if (total <= UPLOAD_CHUNK_BYTES && length !== null && length > 0)
        report(Math.floor((total * loaded) / length));
    },
  });
}
