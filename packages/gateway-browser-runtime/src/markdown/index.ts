import { katex } from "@mdit/plugin-katex";
import "katex/dist/katex.min.css";
import MarkdownIt from "markdown-it";

export interface MarkdownCodeFence {
  content: string;
  language: string;
}

export type MarkdownCodeFenceRenderer = (fence: MarkdownCodeFence) => Promise<string | undefined>;

export interface MarkdownRenderer {
  hasCodeFences(content: string): boolean;
  render(content: string): string;
  renderEnhanced(
    content: string,
    renderFence: MarkdownCodeFenceRenderer,
    signal?: AbortSignal,
  ): Promise<string>;
}

export function createMarkdownRenderer(): MarkdownRenderer {
  const highlightedFences = new WeakMap<object, string>();
  const markdown = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: true,
    breaks: false,
  });

  markdown.use(katex, {
    delimiters: "all",
    throwOnError: false,
    // Plugin 1.1.3 owns KaTeX's strict callback through logger; strict:false is overwritten.
    // Keep tolerant rendering for model-authored math via the plugin's documented hook.
    logger: (): "ignore" => "ignore",
    trust: false,
  });

  // Sandbox files live on the SSH host. Use the authenticated file viewer on click,
  // not an <img> request to the Gateway origin or a custom browser protocol.
  const defaultImage = markdown.renderer.rules.image;
  markdown.renderer.rules.image = (tokens, index, options, env, self) => {
    const token = tokens[index];
    const path = sandboxPath(token?.attrGet("src"));
    if (token && path) {
      const escape = markdown.utils.escapeHtml;
      return `<a href="${escape(path)}">${escape(token.content || path)}</a>`;
    }
    return defaultImage?.(tokens, index, options, env, self) ?? "";
  };

  const defaultFenceRenderer = markdown.renderer.rules.fence;
  markdown.renderer.rules.fence = (tokens, index, options, environment, self) => {
    const token = tokens[index];
    const highlightedHtml = token === undefined ? undefined : highlightedFences.get(token);
    if (highlightedHtml !== undefined) {
      return highlightedHtml;
    }
    return defaultFenceRenderer === undefined
      ? self.renderToken(tokens, index, options)
      : defaultFenceRenderer(tokens, index, options, environment, self);
  };

  function parse(content: string) {
    const tokens = markdown.parse(content, {});
    // Only recover an empty destination from an unambiguous, literal filename
    // in this message. Generic labels such as "PDF" cannot identify a file.
    let paths: Set<string> | undefined;
    for (const block of tokens) {
      block.children?.forEach((token, index, children) => {
        if (token.type !== "link_open") return;
        const href = token.attrGet("href");
        const path = sandboxPath(href);
        if (path) token.attrSet("href", path);
        if (href !== "") return;
        paths ??= new Set(
          tokens.flatMap((t) =>
            t.type === "fence" && /^(?:text|plaintext)?$/.test(t.info.trim())
              ? t.content
                  .split("\n")
                  .map((line) => line.trim())
                  .filter((line) => /^\/[^/\\]/.test(line) && !line.includes("\\"))
              : [],
          ),
        );
        const label = children[index + 1]?.content;
        const matches =
          label &&
          label.includes(".") &&
          !label.includes("/") &&
          children[index + 2]?.type === "link_close"
            ? [...paths].filter((candidate) => candidate.endsWith("/" + label))
            : [];
        if (matches.length === 1 && matches[0]) {
          token.attrSet("href", matches[0].split("/").map(encodeURIComponent).join("/"));
        } else {
          token.attrs = null;
        }
      });
    }
    return tokens;
  }

  function renderTokens(tokens: ReturnType<typeof parse>) {
    return markdown.renderer.render(tokens, markdown.options, {});
  }

  return {
    hasCodeFences(content) {
      return parse(content).some((token) => token.type === "fence");
    },
    render(content) {
      return renderTokens(parse(content));
    },
    async renderEnhanced(content, renderFence, signal) {
      signal?.throwIfAborted();
      const tokens = parse(content);
      for (const token of tokens) {
        signal?.throwIfAborted();
        if (token.type !== "fence") {
          continue;
        }
        const highlightedHtml = await renderFence({
          content: token.content,
          language: token.info,
        });
        signal?.throwIfAborted();
        if (highlightedHtml !== undefined) {
          highlightedFences.set(token, highlightedHtml);
        }
      }
      return renderTokens(tokens);
    },
  };
}

function sandboxPath(value: unknown) {
  return typeof value === "string" && /^sandbox:\/[^/\\]/i.test(value) && !value.includes("\\")
    ? value.slice("sandbox:".length)
    : null;
}
