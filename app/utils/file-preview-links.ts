export interface RemoteFileLinkTarget {
  path: string;
  line: number | null;
}

const browserOwnedPath = /^(?:\/$|\/(?:_nuxt|api|favicon\.ico|robots\.txt)(?:\/|$))/;

export function parseRemoteFileLink(
  href: string,
  baseHref: string,
  cwd: string | null,
): RemoteFileLinkTarget | null {
  if (!href || /^[#?]/.test(href)) return null;
  let decodedPath: string;
  try {
    const base = new URL(baseHref);
    if (cwd !== null && cwd.startsWith("/"))
      base.pathname = cwd.split("/").map(encodeURIComponent).join("/").replace(/\/?$/, "/");
    const url = new URL(href, base);
    if (url.origin !== base.origin || url.protocol !== base.protocol) return null;
    decodedPath = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }

  const { path, line } = splitLineSuffix(decodedPath);
  if (browserOwnedPath.test(path)) {
    return null;
  }

  return { path, line };
}

function splitLineSuffix(path: string) {
  const match = /^(.*):(\d+)$/.exec(path);
  if (match?.[1] === undefined || match[1] === "" || match[2] === undefined) {
    return { path, line: null };
  }
  return {
    path: match[1],
    line: Number(match[2]),
  };
}
