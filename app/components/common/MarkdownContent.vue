<script setup lang="ts">
import { createMarkdownRenderer } from "@codex-gateway/browser-runtime/markdown";
import { useEventListener } from "@vueuse/core";
import { computed, ref } from "vue";
import { parseRemoteFileLink } from "@/utils/file-preview-links";
import { escapeHtml, highlightCode, normalizeLanguage } from "@/utils/code-highlight";
import { useFilePreviewContext } from "@/composables/files/useFilePreviewContext";
import { useRemoteDownload } from "@/composables/files/useRemoteDownload";
import { useGatewayFileWorkspaceStore } from "@/stores/file-workspace";
import { useStreamRenderScheduler } from "@/composables/rendering/useStreamRenderScheduler";

const props = withDefaults(
  defineProps<{
    content: string;
    compact?: boolean;
    diffLanguage?: string;
    streaming?: boolean;
  }>(),
  {
    compact: false,
    diffLanguage: "",
    streaming: false,
  },
);

const markdown = createMarkdownRenderer();

const root = ref<HTMLElement | null>(null);
const filePreviewContext = useFilePreviewContext();
const { downloadFile } = useRemoteDownload();
const fileWorkspace = useGatewayFileWorkspaceStore();
const markdownScheduler = useStreamRenderScheduler({
  source: () => [props.content || "", props.diffLanguage] as const,
  renderImmediately: ([content]) => renderMarkdownImmediately(content),
  shouldEnhance: ([content]) => markdown.hasCodeFences(content),
  renderEnhanced: ([content, diffLanguage], signal) =>
    renderMarkdownEnhanced(content, diffLanguage, signal),
  streaming: () => props.streaming,
});

const rendered = computed(() => markdownScheduler.output.value || "");

function renderMarkdownImmediately(content: string) {
  return markdown.render(content);
}

async function renderMarkdownEnhanced(content: string, diffLanguage: string, signal: AbortSignal) {
  return await markdown.renderEnhanced(
    content,
    async (fence) => {
      const normalizedLanguage = normalizeLanguage(fence.language);
      if (normalizedLanguage === "diff") {
        return `<pre class="syntax-highlight language-diff"><code class="language-diff">${await renderDiff(fence.content, diffLanguage, signal)}</code></pre>`;
      }
      return `<pre class="shiki-block syntax-highlight language-${normalizeLanguage(normalizedLanguage || "text")}"><code class="language-${normalizeLanguage(normalizedLanguage || "text")}">${await highlightCode(fence.content, normalizedLanguage)}</code></pre>`;
    },
    signal,
  );
}

async function renderDiff(value: string, language: string, signal: AbortSignal) {
  const normalizedLanguage = normalizeLanguage(language);
  const lines: string[] = [];
  // This runs only after the shared streaming scheduler settles. Keep it sequential: launching
  // hundreds of Shiki jobs with Promise.all makes a large completed patch contend with UI layout.
  for (const line of value.split("\n")) {
    signal.throwIfAborted();
    const className = diffLineClass(line);
    lines.push(
      `<span class="${className}">${await renderDiffLine(line, normalizedLanguage)}</span>`,
    );
  }
  return lines.join("");
}

function diffCodeLine(line: string) {
  const marker = line[0];
  return marker === "+" || marker === "-" || marker === " " ? line.slice(1) : line;
}

async function renderDiffLine(line: string, language: string) {
  if (!line) return " ";
  if (
    line.startsWith("@@") ||
    line.startsWith("diff --git") ||
    line.startsWith("index ") ||
    line.startsWith("+++") ||
    line.startsWith("---")
  ) {
    return escapeHtml(line);
  }
  const marker = line[0];
  if (marker !== "+" && marker !== "-" && marker !== " ") {
    return await highlightCode(line, language);
  }
  const code = diffCodeLine(line);
  return `<span class="diff-line-marker">${escapeHtml(marker)}</span>${await highlightCode(code || " ", language)}`;
}

function diffLineClass(line: string) {
  if (line.startsWith("@@")) {
    return "diff-line diff-line-hunk";
  }
  if (
    line.startsWith("diff --git") ||
    line.startsWith("index ") ||
    line.startsWith("+++") ||
    line.startsWith("---")
  ) {
    return "diff-line diff-line-meta";
  }
  if (line.startsWith("+")) {
    return "diff-line diff-line-add";
  }
  if (line.startsWith("-")) {
    return "diff-line diff-line-remove";
  }
  return "diff-line";
}

function handleClick(event: MouseEvent) {
  const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!anchor || !filePreviewContext) {
    return;
  }
  // anchor.href has already resolved relative paths against the web page, not the thread.
  const target = parseRemoteFileLink(
    anchor.getAttribute("href") ?? "",
    window.location.href,
    filePreviewContext.cwd.value,
  );
  if (!target) {
    return;
  }
  const hostId = filePreviewContext.hostId.value;
  const threadId = filePreviewContext.threadId.value;
  if (!hostId || !threadId) {
    return;
  }
  event.preventDefault();
  if (/\.(?:zip|tar|gz|xz|bz2|7z|rar|h5|hdf5)$/i.test(target.path)) {
    void downloadFile(hostId, target.path);
    return;
  }
  void fileWorkspace.openFile({
    hostId,
    cwd: filePreviewContext.cwd.value,
    threadId,
    path: target.path,
    line: target.line,
  });
}

useEventListener(root, "click", handleClick);
</script>

<template>
  <div
    ref="root"
    class="markdown-content"
    :class="{ 'markdown-content-compact': compact }"
    v-html="rendered"
  />
</template>
