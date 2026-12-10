import { renderMarkdown } from "./markdown.js";
import { renderLatex } from "./math.js";
import { splitLocalCitationText } from "./citations.js";

const $ = (selector) => document.querySelector(selector);
const state = {
  conversationId: null,
  models: [],
  routeTimer: null,
  routeRequest: 0,
  config: null,
  modelStatus: null,
  editingMessageId: null,
  attachments: [],
  selectedNoteId: null,
  selectedCollectionId: null,
  collectionCatalog: null,
  resourceBindings: [],
  followResponse: true,
  generating: false,
  pendingApproval: null,
  frontierCatalog: { providers: [], models: [] },
  modelBehaviorDrafts: {},
  selectedBehaviorModel: null,
};

const shell = $(".app-shell");
const sidebar = $(".sidebar");
const savedSidebarWidth = Number(localStorage.getItem("sidebarWidth"));
if (savedSidebarWidth >= 210 && savedSidebarWidth <= 420)
  document.documentElement.style.setProperty(
    "--sidebar-width",
    `${savedSidebarWidth}px`,
  );
if (localStorage.getItem("sidebarCollapsed") === "true")
  shell.classList.add("sidebar-collapsed");
const sidebarResizer = document.createElement("div");
sidebarResizer.className = "sidebar-resizer";
sidebarResizer.setAttribute("aria-hidden", "true");
sidebar.append(sidebarResizer);
const sidebarToggle = document.createElement("button");
sidebarToggle.type = "button";
sidebarToggle.className = "sidebar-toggle";
sidebarToggle.setAttribute("aria-controls", sidebar.id);
sidebarToggle.title = "Collapse sidebar";
sidebarToggle.setAttribute("aria-label", "Collapse sidebar");
document.body.append(sidebarToggle);

function updateSidebarToggle() {
  const collapsed = shell.classList.contains("sidebar-collapsed");
  sidebarToggle.textContent = collapsed ? "›" : "‹";
  sidebarToggle.title = collapsed ? "Open sidebar" : "Collapse sidebar";
  sidebarToggle.setAttribute("aria-label", sidebarToggle.title);
  sidebarToggle.setAttribute("aria-expanded", String(!collapsed));
  sidebar.inert = collapsed;
}

updateSidebarToggle();
sidebarToggle.addEventListener("click", () => {
  shell.classList.toggle("sidebar-collapsed");
  localStorage.setItem(
    "sidebarCollapsed",
    String(shell.classList.contains("sidebar-collapsed")),
  );
  updateSidebarToggle();
});

sidebarResizer.addEventListener("pointerdown", (event) => {
  if (shell.classList.contains("sidebar-collapsed")) return;
  sidebarResizer.setPointerCapture(event.pointerId);
  document.body.classList.add("resizing-sidebar");
});
sidebarResizer.addEventListener("pointermove", (event) => {
  if (!sidebarResizer.hasPointerCapture(event.pointerId)) return;
  const width = Math.max(210, Math.min(420, event.clientX));
  document.documentElement.style.setProperty("--sidebar-width", `${width}px`);
  localStorage.setItem("sidebarWidth", String(width));
});
sidebarResizer.addEventListener("pointerup", (event) => {
  if (sidebarResizer.hasPointerCapture(event.pointerId))
    sidebarResizer.releasePointerCapture(event.pointerId);
  document.body.classList.remove("resizing-sidebar");
});

const webSearchControl = document.createElement("select");
webSearchControl.id = "web-search";
webSearchControl.setAttribute("aria-label", "Web search");
webSearchControl.innerHTML = `
  <option value="auto">Web · automatic</option>
  <option value="on">Web · search this time</option>
  <option value="off">Web · stay offline</option>
`;
const deepReadControl = document.createElement("select");
deepReadControl.id = "deep-read";
deepReadControl.setAttribute("aria-label", "Deep Read");
deepReadControl.title = "Read selected public search-result pages";
deepReadControl.innerHTML = `
  <option value="auto">Deep Read · automatic</option>
  <option value="on">Deep Read · this time</option>
  <option value="off">Deep Read · snippets only</option>
`;
for (const [label, select] of [["Web search", webSearchControl], ["Deep Read", deepReadControl]]) {
  const field = document.createElement("label");
  field.append(label, select);
  $("#composer-web-controls").append(field);
}

const toolState = $("#tools-state");
function showToolState() {
  const web = webSearchControl.value;
  const deep = deepReadControl.value;
  const active = [];
  if (web !== "off") {
    active.push(web === "on" ? "Web on" : "Web auto");
    if (deep !== "off") active.push(deep === "on" ? "Deep Read on" : "Deep Read auto");
  }
  if ($("#model").value === "frontier" && !$("#model-field").hidden) active.push("Frontier");
  toolState.textContent = active.join(" · ");
  toolState.hidden = !active.length;
}

const disclosures = [$("#workspace-settings"), $("#composer-tools")];
document.addEventListener("click", (event) => {
  for (const disclosure of disclosures) {
    if (disclosure.open && !disclosure.contains(event.target)) disclosure.open = false;
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const disclosure = disclosures.find((item) => item.open && item.contains(event.target));
  if (disclosure) {
    disclosure.open = false;
    disclosure.querySelector("summary").focus();
  }
});
$("#workspace-settings .settings-menu-panel").addEventListener("click", (event) => {
  if (event.target.closest("button")) $("#workspace-settings").open = false;
});

function showPrivacyLedgerStatus(ledger) {
  const count = Number(ledger?.protectedIdentities || 0);
  const headerButton = $("#header-privacy-ledger");
  headerButton.title = count
    ? `Active · ${count} protected ${count === 1 ? "identity" : "identities"} remembered in this conversation`
    : "The placeholder map stays on this device.";
  headerButton.hidden = !state.conversationId;
  headerButton.textContent = count
    ? `Privacy ledger · ${count}`
    : "Privacy ledger";
}

const webSearchSetting = document.createElement("label");
webSearchSetting.innerHTML = `Default web search
  <select id="setting-web-search" name="webSearchMode">
    <option value="auto">Automatic · search when current information is needed</option>
    <option value="on">On · search for every task</option>
    <option value="off">Off · never search the web</option>
  </select>`;
$("#setting-frontier").closest("label").before(webSearchSetting);
const deepReadSetting = document.createElement("label");
deepReadSetting.innerHTML = `Default Deep Read
  <select id="setting-deep-read" name="deepReadMode">
    <option value="auto">Automatic · read pages for research and page-analysis tasks</option>
    <option value="on">On · deeply read selected search results when eligible</option>
    <option value="off">Off · use search snippets only</option>
  </select>
  <small>Capable models receive deeply read pages. Tiny models receive one compact, locally selected Jina excerpt.</small>`;
webSearchSetting.after(deepReadSetting);

const fileInput = document.createElement("input");
fileInput.type = "file";
fileInput.id = "file-input";
fileInput.multiple = true;
fileInput.hidden = true;
fileInput.accept =
  ".pdf,.docx,.txt,.md,.markdown,.csv,.tsv,.json,.xml,.yaml,.yml,.js,.mjs,.cjs,.ts,.tsx,.jsx,.py,.rb,.go,.rs,.java,.c,.h,.cpp,.hpp,.cs,.php,.sql,.html,.css,.sh,.zsh,.toml,.ini,.log";
$("#composer").prepend(fileInput);
const attachmentTray = document.createElement("div");
attachmentTray.id = "attachment-tray";
attachmentTray.className = "attachment-tray";
attachmentTray.hidden = true;
$(".composer-bar").before(attachmentTray);
const attachButton = $(".attach");
attachButton.disabled = false;
attachButton.title = "Attach PDF, Word, text, data, or code files";
attachButton.setAttribute("aria-label", "Attach files for local analysis");

const composer = $("#composer");
const messageInput = $("#message");
messageInput.rows = 1;
const composerPinButton = document.createElement("button");
composerPinButton.type = "button";
composerPinButton.id = "composer-pin";
composerPinButton.className = "composer-pin";

function applyComposerPin(pinned) {
  composer.classList.toggle("composer-unpinned", !pinned);
  composerPinButton.textContent = pinned ? "Unpin composer" : "Pin composer";
  composerPinButton.title = pinned
    ? "Composer stays visible while you scroll"
    : "Composer scrolls with the conversation";
  composerPinButton.setAttribute("aria-label", composerPinButton.title);
  composerPinButton.setAttribute("aria-pressed", String(pinned));
  localStorage.setItem("composerPinned", String(pinned));
}

applyComposerPin(localStorage.getItem("composerPinned") !== "false");
composerPinButton.addEventListener("click", () =>
  applyComposerPin(composer.classList.contains("composer-unpinned")),
);

function updateComposerRows() {
  const explicitLines = messageInput.value.split("\n").length;
  messageInput.rows = Math.max(1, Math.min(8, explicitLines));
}

new ResizeObserver(([entry]) => {
  document.documentElement.style.setProperty(
    "--composer-offset",
    `${Math.ceil(entry.contentRect.height) + 26}px`,
  );
}).observe(composer);

const resourceButton = document.createElement("button");
resourceButton.type = "button";
resourceButton.id = "resource-button";
resourceButton.className = "resource-button";
resourceButton.textContent = "▤ 0";
resourceButton.title = "Attach notes, files, or collections to this chat";
resourceButton.setAttribute(
  "aria-label",
  "Attach resources to this chat · 0 selected",
);
$(".attach").after(resourceButton);
$("#composer-options").append(composerPinButton);

const contextMeter = document.createElement("div");
contextMeter.id = "context-meter";
contextMeter.className = "context-meter green";
contextMeter.innerHTML =
  "<div><span></span></div><small><strong>Context ready</strong><span>Approximate token count</span></small>";
$("#composer-options").prepend(contextMeter);

const responseBelow = document.createElement("button");
responseBelow.type = "button";
responseBelow.id = "response-below";
responseBelow.className = "response-below";
responseBelow.hidden = true;
responseBelow.textContent = "AI is writing below ↓";
$("#composer").before(responseBelow);

document.body.insertAdjacentHTML(
  "beforeend",
  `
  <dialog id="notes-dialog" class="notes-dialog" aria-labelledby="notes-title">
    <div class="notes-heading">
      <div><p class="eyebrow">Local notes</p><h2 id="notes-title">Notes manager</h2></div>
      <button type="button" id="close-notes" aria-label="Close notes">×</button>
    </div>
    <div class="notes-layout">
      <aside class="notes-list-panel">
        <button type="button" id="new-note">＋ New note</button>
        <div id="notes-list"></div>
      </aside>
      <form id="note-form" class="note-editor">
        <input id="note-title" maxlength="100" aria-label="Note title" placeholder="Note title">
        <textarea id="note-content" maxlength="200000" aria-label="Note content" placeholder="Write a private note…"></textarea>
        <div class="note-actions"><span id="note-status">Saved locally on this device</span><button type="button" id="delete-note">Delete</button><button type="submit">Save note</button></div>
      </form>
    </div>
  </dialog>
  <dialog id="resources-dialog" class="resources-dialog" aria-labelledby="resources-title">
    <div class="notes-heading">
      <div><p class="eyebrow">Chat memory</p><h2 id="resources-title">Attach resources</h2><p>Choose only what this conversation should be allowed to use.</p></div>
      <button type="button" id="close-resources" aria-label="Close resources">×</button>
    </div>
    <div class="resource-body">
      <section><div class="resource-section-title"><strong>Collections</strong><button type="button" id="create-collection">Create from selected items</button></div><div id="resource-collections" class="resource-grid"></div></section>
      <section><div class="resource-section-title"><strong>Notes</strong><span>Private notes saved on this device</span></div><div id="resource-notes" class="resource-grid"></div></section>
      <section><div class="resource-section-title"><strong>Files</strong><span>Documents previously uploaded here</span></div><div id="resource-files" class="resource-grid"></div></section>
    </div>
    <div class="resource-dialog-actions"><span id="resource-status">Resources are retrieved locally.</span><button type="button" id="save-resources">Use selected resources</button></div>
  </dialog>
  <dialog id="collections-dialog" class="notes-dialog collections-dialog" aria-labelledby="collections-title">
    <div class="notes-heading">
      <div><p class="eyebrow">Local library</p><h2 id="collections-title">Collection manager</h2><p>Group notes and files into reusable context for your conversations.</p></div>
      <button type="button" id="close-collections" aria-label="Close collections">×</button>
    </div>
    <div class="collection-layout">
      <aside class="collection-list-panel">
        <button type="button" id="new-collection">＋ New collection</button>
        <div id="collections-list"></div>
      </aside>
      <form id="collection-form" class="collection-editor">
        <label class="collection-name-label">Collection name<input id="collection-name" maxlength="100" required placeholder="For example: Project standards"></label>
        <div class="collection-member-scroll">
          <section><div class="resource-section-title"><strong>Notes</strong><span>Select notes for this collection</span></div><div id="collection-notes" class="collection-member-grid"></div></section>
          <section><div class="resource-section-title"><strong>Files</strong><div><span>Select saved files or</span><button type="button" id="upload-collection-files">＋ Upload to collection</button></div></div><input id="collection-file-input" type="file" multiple hidden><div id="collection-files" class="collection-member-grid"></div></section>
        </div>
        <div class="note-actions collection-actions"><span id="collection-status">Saved locally on this device</span><button type="button" id="delete-collection">Delete</button><button type="submit">Save collection</button></div>
      </form>
    </div>
  </dialog>
`,
);

const collectionFileInput = $("#collection-file-input");
collectionFileInput.accept = fileInput.accept;

const contextWindowSetting = document.createElement("label");
contextWindowSetting.innerHTML = `Context window fallback
  <input id="setting-context-window" name="defaultContextTokens" type="number" min="4096" max="1000000" step="1024">
  <small>Used when LM Studio does not report a model-specific limit.</small>`;
$("#setting-retention").closest("label").before(contextWindowSetting);

async function api(path, options) {
  const response = await fetch(path, {
    headers: { "content-type": "application/json" },
    ...options,
  });
  const payload = await response.json();
  if (!response.ok && response.status !== 202)
    throw new Error(payload.detail || "Request failed");
  return payload;
}

async function streamApi(path, payload, onEvent) {
  const response = await fetch(path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/x-ndjson, application/json",
    },
    body: JSON.stringify({ ...payload, stream: true }),
  });
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const result = await response.json();
    if (!response.ok && response.status !== 202)
      throw new Error(result.detail || "Request failed");
    return result;
  }
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Streaming response is unavailable");
  const decoder = new TextDecoder();
  let buffer = "";
  let completed = null;
  const consume = (line) => {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (event.type === "error")
      throw new Error(event.detail || "Streaming request failed");
    if (event.type === "complete") completed = event.result;
    onEvent(event);
  };
  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) consume(line);
    if (done) break;
  }
  if (buffer) consume(buffer);
  if (!completed) throw new Error("The model stream ended before completion");
  return completed;
}

function escapeText(text) {
  const node = document.createElement("div");
  node.textContent = text;
  return node.innerHTML;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function renderAttachmentTray() {
  attachmentTray.innerHTML = "";
  attachmentTray.hidden = !state.attachments.length;
  state.attachments.forEach((attachment) => {
    const item = document.createElement("span");
    item.className = "attachment-chip";
    item.innerHTML = `<span>▧</span><span><strong>${escapeText(attachment.name)}</strong><small>${formatBytes(attachment.size)}${attachment.truncated ? " · partial text" : ""}</small></span><button type="button" aria-label="Remove ${escapeText(attachment.name)}">×</button>`;
    item.querySelector("button").addEventListener("click", () => {
      state.attachments = state.attachments.filter(
        (candidate) => candidate.id !== attachment.id,
      );
      renderAttachmentTray();
    });
    attachmentTray.append(item);
  });
}

function readAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function uploadFiles(files) {
  const available = Math.max(0, 5 - state.attachments.length);
  const selected = [...files].slice(0, available);
  if (!selected.length) return;
  attachButton.disabled = true;
  attachButton.textContent = "…";
  try {
    for (const file of selected) {
      const attachment = await uploadFile(file);
      state.attachments.push(attachment);
      renderAttachmentTray();
    }
  } catch (error) {
    window.alert(error.message);
  } finally {
    fileInput.value = "";
    attachButton.disabled = false;
    attachButton.textContent = "＋";
  }
}

async function uploadFile(file) {
  const data = await readAsBase64(file);
  const { attachment } = await api("/api/uploads", {
    method: "POST",
    body: JSON.stringify({ name: file.name, mime: file.type, data }),
  });
  return attachment;
}

function appendMessageAttachments(article, attachments) {
  if (!attachments.length) return;
  const list = document.createElement("div");
  list.className = "message-attachments";
  attachments.forEach((attachment) => {
    const item = document.createElement("span");
    item.textContent = `▧ ${attachment.name}`;
    list.append(item);
  });
  article.append(list);
}

function isNearPageBottom() {
  return (
    document.documentElement.scrollHeight -
      window.scrollY -
      window.innerHeight <
    180
  );
}

function scrollToLatestResponse() {
  window.scrollTo({
    top: document.documentElement.scrollHeight,
    behavior: "smooth",
  });
  state.followResponse = true;
  responseBelow.hidden = true;
}

responseBelow.addEventListener("click", scrollToLatestResponse);
window.addEventListener(
  "scroll",
  () => {
    state.followResponse = isNearPageBottom();
    if (state.followResponse) responseBelow.hidden = true;
  },
  { passive: true },
);

function updateStreamingMessage(article, content) {
  article.messageContent = content;
  const container = article.querySelector(".message-content");
  container.innerHTML = content
    ? renderMarkdown(content)
    : '<span class="writing-dots"><i></i><i></i><i></i></span>';
  if (content) renderLatex(container);
  if (state.followResponse)
    window.scrollTo(0, document.documentElement.scrollHeight);
  else {
    responseBelow.textContent = "AI is writing below ↓";
    responseBelow.hidden = false;
  }
}

function decorateLocalCitations(article, localSources) {
  const content = article.querySelector(".message-content");
  if (!content || !localSources.length) return;
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      return node.parentElement?.closest("code, pre, a, button")
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT;
    },
  });
  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);
  textNodes.forEach((textNode) => {
    const value = textNode.nodeValue || "";
    const segments = splitLocalCitationText(value, localSources);
    if (!segments.some((segment) => segment.type === "citation")) return;
    const fragment = document.createDocumentFragment();
    for (const segment of segments) {
      if (segment.type === "text")
        fragment.append(document.createTextNode(segment.value));
      else {
        const { source, sourceIndex } = segment;
        const wrapper = document.createElement("span");
        wrapper.className = "inline-local-citation";
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.localCitation = "";
        button.setAttribute("aria-expanded", "false");
        button.setAttribute(
          "aria-label",
          `Source ${sourceIndex + 1}: ${source.title}, passage ${source.passage}. Preview excerpt.`,
        );
        button.textContent = String(sourceIndex + 1);
        const preview = document.createElement("span");
        preview.className = "inline-citation-preview";
        const previewHeading = document.createElement("strong");
        previewHeading.textContent = `${source.resourceType === "note" ? "Note" : "File"} · ${source.title} · Passage ${source.passage}`;
        const excerpt = document.createElement("span");
        excerpt.textContent = source.excerpt || "No excerpt is available.";
        preview.append(previewHeading, excerpt);
        wrapper.append(button, preview);
        fragment.append(wrapper);
      }
    }
    textNode.replaceWith(fragment);
  });
}

function appendMessageSources(article, sources) {
  const webSources = sources.filter(
    (source) => source?.kind !== "local-resource" && source?.url,
  );
  const localSources = sources.filter(
    (source) => source?.kind === "local-resource",
  );
  if (localSources.length) {
    decorateLocalCitations(article, localSources);
    const section = document.createElement("details");
    section.className = "local-source-list";
    const toggle = document.createElement("summary");
    toggle.className = "local-source-toggle";
    const toggleLabel = document.createElement("strong");
    toggleLabel.textContent = `${localSources.length} local ${localSources.length === 1 ? "reference" : "references"}`;
    const toggleHint = document.createElement("span");
    toggleHint.textContent = "View passages";
    toggle.append(toggleLabel, toggleHint);
    section.append(toggle);
    const body = document.createElement("div");
    body.className = "local-source-body";
    const heading = document.createElement("div");
    heading.className = "local-source-heading";
    heading.innerHTML =
      "<strong>Local references consulted</strong><span>Hover, focus, or press a passage to preview it</span>";
    body.append(heading);
    const grid = document.createElement("div");
    grid.className = "local-source-grid";
    localSources.forEach((source) => {
      const citation = document.createElement("details");
      citation.className = "local-citation";
      const summary = document.createElement("summary");
      const kind = source.resourceType === "note" ? "Note" : "File";
      summary.setAttribute(
        "aria-label",
        `${kind}: ${source.title}, passage ${source.passage}. Preview excerpt.`,
      );
      const icon = document.createElement("span");
      icon.className = "local-citation-icon";
      icon.textContent = source.resourceType === "note" ? "✎" : "▧";
      const label = document.createElement("span");
      label.className = "local-citation-label";
      const title = document.createElement("strong");
      title.textContent = source.title || "Untitled local resource";
      const meta = document.createElement("small");
      meta.textContent = `${kind} · Passage ${source.passage || 1}`;
      label.append(title, meta);
      const indicator = document.createElement("span");
      indicator.className = "local-citation-indicator";
      indicator.textContent = "Preview";
      summary.append(icon, label, indicator);
      const preview = document.createElement("div");
      preview.className = "local-citation-preview";
      const previewLabel = document.createElement("strong");
      previewLabel.textContent = "Cited passage excerpt";
      const excerpt = document.createElement("p");
      excerpt.textContent = source.excerpt || "No excerpt is available.";
      preview.append(previewLabel, excerpt);
      citation.append(summary, preview);
      grid.append(citation);
    });
    body.append(grid);
    section.append(body);
    article.append(section);
  }
  if (webSources.length) {
    const sourceList = document.createElement("div");
    sourceList.className = "source-list";
    sourceList.innerHTML = "<strong>Web sources</strong>";
    webSources.forEach((source, index) => {
      const link = document.createElement("a");
      link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = `${index + 1}. ${source.title}`;
      sourceList.append(link);
    });
    article.append(sourceList);
  }
}

function addMessage(
  role,
  content,
  meta = "",
  sources = [],
  messageId = null,
  attachments = [],
) {
  const article = document.createElement("article");
  article.className = `message ${role}`;
  if (messageId) article.dataset.messageId = messageId;
  article.messageContent = content;
  article.messageAttachments = attachments;
  const messageContent =
    role === "assistant"
      ? `<div class="message-content">${renderMarkdown(content)}</div>`
      : `<div class="message-content">${escapeText(content)}</div>`;
  article.innerHTML = `${messageContent}${meta ? `<small>${escapeText(meta)}</small>` : ""}`;
  if (role === "assistant")
    renderLatex(article.querySelector(".message-content"));
  appendMessageAttachments(article, attachments);
  if (role === "assistant" && sources.length)
    appendMessageSources(article, sources);
  if (role === "assistant") {
    const warning = document.createElement("p");
    warning.className = "ai-warning";
    warning.textContent =
      "AI-generated response. It may contain mistakes or incomplete information. Verify important decisions and cited sources.";
    article.append(warning);
  }
  const actions = document.createElement("div");
  actions.className = "message-actions";
  if (role === "assistant") {
    actions.innerHTML =
      '<button type="button" data-copy-message data-tooltip="Copy response" title="Copy response" aria-label="Copy response">⧉</button>';
  } else if (messageId) {
    actions.innerHTML =
      '<button type="button" data-edit-message data-tooltip="Edit and rerun" title="Edit and rerun" aria-label="Edit and rerun">✎</button>';
  }
  if (actions.childElementCount) article.append(actions);
  $("#messages").append(article);
  $("#welcome").hidden = true;
  $("#starters").hidden = true;
  article.scrollIntoView({ behavior: "smooth", block: "end" });
  return article;
}

function highlightProtectedTokens(container) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const parts = node.textContent.split(
      /(\[(?:[A-Z][A-Z0-9_]*_\d{4}|PARTY_\d{4}_[A-Z][A-Z0-9_]*(?:_\d+)?)\])/g,
    );
    if (parts.length === 1) continue;
    const fragment = document.createDocumentFragment();
    parts.forEach((part) => {
      if (
        /^\[(?:[A-Z][A-Z0-9_]*_\d{4}|PARTY_\d{4}_[A-Z][A-Z0-9_]*(?:_\d+)?)\]$/.test(
          part,
        )
      ) {
        const token = document.createElement("mark");
        token.className = "shield-token";
        token.textContent = part;
        fragment.append(token);
      } else fragment.append(document.createTextNode(part));
    });
    node.replaceWith(fragment);
  }
}

function showShieldResponseVersion(article, protectedView) {
  const content = protectedView
    ? article.protectedContent
    : article.restoredContent;
  article.messageContent = content;
  const container = article.querySelector(".message-content");
  container.innerHTML = renderMarkdown(content);
  renderLatex(container);
  if (protectedView) highlightProtectedTokens(container);
  article.showingProtected = protectedView;
  article.classList.toggle("showing-protected", protectedView);
  const toggle = article.querySelector("[data-toggle-protected]");
  toggle.textContent = protectedView ? "✓ Restored copy" : "[ ] Protected copy";
  toggle.dataset.tooltip = protectedView
    ? "Show the locally restored response"
    : "Show the response returned by external AI";
  toggle.title = toggle.dataset.tooltip;
}

function attachProtectedToggle(article, initiallyProtected = false) {
  article.classList.add("has-protected-copy");
  article.showingProtected = initiallyProtected;
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.dataset.toggleProtected = "";
  article.querySelector(".message-actions").prepend(toggle);
  showShieldResponseVersion(article, initiallyProtected);
}

function addProtectedUserMessage(
  protectedContent,
  restoredContent,
  meta,
  messageId,
  attachments = [],
) {
  const article = addMessage(
    "user",
    restoredContent,
    meta,
    [],
    messageId,
    attachments,
  );
  article.protectedContent = protectedContent;
  article.restoredContent = restoredContent;
  attachProtectedToggle(article, false);
  return article;
}

function addRestoredMessage(
  protectedContent,
  restoredContent,
  meta,
  messageId,
  privacy,
  animateRestore = true,
) {
  const article = addMessage(
    "assistant",
    protectedContent,
    "Protected response received · validating placeholders locally",
    [],
    messageId,
  );
  article.classList.add("shield-return");
  article.protectedContent = protectedContent;
  article.restoredContent = restoredContent;
  article.showingProtected = true;
  highlightProtectedTokens(article.querySelector(".message-content"));
  const validation = privacy?.placeholderValidation || {};
  const repairNote = validation.repairedFormatting
    ? " Placeholder formatting was normalized locally before restoration."
    : "";
  const banner = document.createElement("div");
  banner.className = "shield-return-banner";
  banner.innerHTML = `<div><strong>Lean Desk validated the returned placeholders</strong><span>No identity map crossed the external boundary.${repairNote}</span></div><b>${validation.unknown?.length ? "Blocked" : validation.repairedFormatting ? "Safe · repaired" : "Safe return"}</b>`;
  if (privacy?.receipt) {
    const receiptButton = document.createElement("button");
    receiptButton.type = "button";
    receiptButton.dataset.viewReceipt = privacy.receipt.id;
    receiptButton.title = "Open the external privacy receipt";
    receiptButton.textContent = "View receipt";
    banner.append(receiptButton);
  }
  article.querySelector(".message-content").before(banner);
  attachProtectedToggle(article, true);
  const restore = () => {
    article.classList.add("is-restoring");
    setTimeout(() => {
      showShieldResponseVersion(article, false);
      article.classList.remove("is-restoring");
      article.classList.add("is-restored");
      const metaNode = [...article.children].find(
        (child) => child.tagName === "SMALL",
      );
      if (metaNode) metaNode.textContent = meta;
    }, 380);
  };
  if (animateRestore) setTimeout(restore, 1250);
  else {
    showShieldResponseVersion(article, false);
    article.classList.add("is-restored");
    const metaNode = [...article.children].find(
      (child) => child.tagName === "SMALL",
    );
    if (metaNode) metaNode.textContent = meta;
  }
  return article;
}

function compactTokenCount(tokens) {
  return tokens >= 1000
    ? `${(tokens / 1000).toFixed(tokens >= 10000 ? 0 : 1)}k`
    : String(tokens);
}

function showContextUsage(usage) {
  const composerTools = $("#composer-tools");
  composerTools.dataset.context = ["red", "yellow"].includes(usage?.state) ? usage.state : "";
  $("#context-pressure").hidden = !composerTools.dataset.context;
  if (!usage) {
    contextMeter.className = "context-meter green";
    contextMeter.querySelector("div span").style.width = "0%";
    contextMeter.querySelector("small strong").textContent = "Context ready";
    contextMeter.querySelector("small span").textContent =
      "Approximate token count";
    return;
  }
  contextMeter.className = `context-meter ${usage.state || "green"}`;
  contextMeter.querySelector("div span").style.width =
    `${Math.min(100, usage.percent || 0)}%`;
  contextMeter.querySelector("small strong").textContent =
    `${compactTokenCount(usage.usedTokens)} / ${compactTokenCount(usage.contextWindow)} tokens · ${usage.percent}%`;
  const details = [];
  if (usage.compressedMessages)
    details.push(`${usage.compressedMessages} older messages compressed`);
  if (usage.availableResources)
    details.push(
      `${usage.selectedPassages} passages from ${usage.availableResources} resources`,
    );
  contextMeter.querySelector("small span").textContent =
    details.join(" · ") || "Recent conversation retained verbatim";
}

function updateResourceButton() {
  const count = state.resourceBindings.length;
  resourceButton.textContent = `▤ ${count}`;
  resourceButton.title = `Attach resources to this chat · ${count} selected`;
  resourceButton.setAttribute("aria-label", resourceButton.title);
  resourceButton.classList.toggle("active", state.resourceBindings.length > 0);
}

function resourceCheckbox(resource, checked, memberCount = null) {
  const label = document.createElement("label");
  label.className = "resource-option";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.dataset.resourceType = resource.type;
  checkbox.dataset.resourceId = resource.id;
  checkbox.checked = checked;
  const detail =
    memberCount === null
      ? resource.type === "file" && resource.size
        ? `${resource.scope === "chat" ? `Chat file${resource.conversation_title ? ` · ${resource.conversation_title}` : ""}` : "Reusable file"} · ${formatBytes(resource.size)}`
        : resource.type
      : `${memberCount} item${memberCount === 1 ? "" : "s"}`;
  label.append(checkbox);
  label.insertAdjacentHTML(
    "beforeend",
    `<span><strong>${escapeText(resource.title || resource.name)}</strong><small>${escapeText(detail)}</small></span>`,
  );
  return label;
}

async function loadResourceDialog(preserveSelection = false) {
  const query = state.conversationId
    ? `?conversationId=${encodeURIComponent(state.conversationId)}`
    : "";
  const catalog = await api(`/api/resources${query}`);
  if (state.conversationId && !preserveSelection)
    state.resourceBindings = catalog.bindings;
  const selected = new Set(
    state.resourceBindings.map((binding) => `${binding.type}:${binding.id}`),
  );
  const sections = [
    [
      "#resource-collections",
      catalog.collections,
      (resource) => resource.members.length,
    ],
    ["#resource-notes", catalog.notes, () => null],
    ["#resource-files", catalog.files, () => null],
  ];
  for (const [selector, resources, detail] of sections) {
    const container = $(selector);
    container.innerHTML = "";
    if (!resources.length)
      container.innerHTML = '<p class="resource-empty">Nothing here yet.</p>';
    resources.forEach((resource) =>
      container.append(
        resourceCheckbox(
          resource,
          selected.has(`${resource.type}:${resource.id}`),
          detail(resource),
        ),
      ),
    );
  }
  updateResourceButton();
}

async function openResources() {
  await loadResourceDialog();
  $("#resource-status").textContent = "Resources are retrieved locally.";
  $("#resources-dialog").showModal();
}

function collectionMemberOption(resource, selected) {
  const option = resourceCheckbox(resource, selected);
  option.classList.add("collection-member-option");
  if (resource.type !== "file") return option;
  const row = document.createElement("div");
  row.className = "collection-file-row";
  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "delete-library-file";
  deleteButton.textContent = "×";
  deleteButton.title = "Delete file from the local library";
  deleteButton.setAttribute("aria-label", `Delete ${resource.title}`);
  deleteButton.addEventListener("click", async () => {
    if (
      !window.confirm(
        `Delete “${resource.title}” from every collection and conversation?`,
      )
    )
      return;
    await api(`/api/files/${resource.id}`, { method: "DELETE" });
    await loadCollectionManager(state.selectedCollectionId);
    $("#collection-status").textContent = "File deleted from local library";
  });
  row.append(option, deleteButton);
  return row;
}

function selectedCollectionMembers() {
  return [
    ...document.querySelectorAll(
      "#collections-dialog input[data-resource-type]:checked",
    ),
  ].map((input) => ({
    type: input.dataset.resourceType,
    id: input.dataset.resourceId,
  }));
}

async function saveManagedCollection(name, members) {
  return state.selectedCollectionId
    ? api(`/api/collections/${state.selectedCollectionId}`, {
        method: "PATCH",
        body: JSON.stringify({ name, members }),
      })
    : api("/api/collections", {
        method: "POST",
        body: JSON.stringify({ name, members }),
      });
}

async function uploadFilesToCollection(files) {
  const name = $("#collection-name").value.trim();
  if (!name) {
    $("#collection-status").textContent =
      "Name the collection before uploading files.";
    $("#collection-name").focus();
    return;
  }
  const selected = [...files].slice(0, 20);
  if (!selected.length) return;
  const uploadButton = $("#upload-collection-files");
  uploadButton.disabled = true;
  uploadButton.textContent = "Uploading…";
  try {
    const uploadedMembers = [];
    for (const file of selected) {
      $("#collection-status").textContent = `Reading ${file.name} locally…`;
      const attachment = await uploadFile(file);
      uploadedMembers.push({ type: "file", id: attachment.id });
    }
    const members = [...selectedCollectionMembers(), ...uploadedMembers];
    const result = await saveManagedCollection(name, members);
    state.selectedCollectionId = result.collection.id;
    await loadCollectionManager(result.collection.id);
    $("#collection-status").textContent =
      `${uploadedMembers.length} file${uploadedMembers.length === 1 ? "" : "s"} uploaded to this collection`;
  } catch (error) {
    $("#collection-status").textContent = error.message;
  } finally {
    collectionFileInput.value = "";
    uploadButton.disabled = false;
    uploadButton.textContent = "＋ Upload to collection";
  }
}

function showCollection(collection) {
  state.selectedCollectionId = collection?.id || null;
  $("#collection-name").value = collection?.name || "";
  $("#delete-collection").hidden = !collection;
  const selected = new Set(
    (collection?.members || []).map((member) => `${member.type}:${member.id}`),
  );
  const groups = [
    ["#collection-notes", state.collectionCatalog?.notes || []],
    ["#collection-files", state.collectionCatalog?.files || []],
  ];
  for (const [selector, resources] of groups) {
    const container = $(selector);
    container.innerHTML = "";
    if (!resources.length)
      container.innerHTML =
        '<p class="resource-empty">Nothing here yet. Add a note or upload a file first.</p>';
    resources.forEach((resource) =>
      container.append(
        collectionMemberOption(
          resource,
          selected.has(`${resource.type}:${resource.id}`),
        ),
      ),
    );
  }
  $("#collection-status").textContent = collection
    ? `${collection.members.length} item${collection.members.length === 1 ? "" : "s"} · saved locally`
    : "New collection";
  [...document.querySelectorAll("#collections-list button")].forEach((button) =>
    button.classList.toggle(
      "active",
      button.dataset.collectionId === state.selectedCollectionId,
    ),
  );
}

async function loadCollectionManager(selectId = state.selectedCollectionId) {
  state.collectionCatalog = await api("/api/resources");
  const list = $("#collections-list");
  list.innerHTML = "";
  state.collectionCatalog.collections.forEach((collection) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.collectionId = collection.id;
    button.innerHTML = `<strong>${escapeText(collection.name)}</strong><small>${collection.members.length} item${collection.members.length === 1 ? "" : "s"}</small>`;
    button.addEventListener("click", () => showCollection(collection));
    list.append(button);
  });
  if (!state.collectionCatalog.collections.length)
    list.innerHTML =
      '<p class="resource-empty">No collections yet. Create one to reuse the same source material across chats.</p>';
  const selected =
    state.collectionCatalog.collections.find(
      (collection) => collection.id === selectId,
    ) || state.collectionCatalog.collections[0];
  showCollection(selected || null);
}

async function openCollections() {
  await loadCollectionManager();
  $("#collections-dialog").showModal();
}

const tierLabels = {
  "local-tool": "Local tool",
  "local-image": "Local image",
  "local-fast": "Fast local",
  "local-balanced": "Balanced local",
  "local-specialist": "Specialist local",
  "local-reasoning": "Deep local",
  manual: "Chosen model",
  frontier: "Approval required",
  offline: "Offline",
};

function resetRoute() {
  $("#route").className = "route route-empty";
  $("#route-title").textContent = "Automatic routing is ready";
  $("#route-detail").textContent =
    "Your request will be matched to the lightest capable model or tool.";
  $("#route-state").textContent = "Local first";
  $(".route-icon").textContent = "↝";
}

function showRoute(decision, preview = false) {
  $("#route").className = `route${decision.external ? " route-frontier" : ""}`;
  const showTechnicalModel = state.config?.experienceMode === "superuser";
  const model =
    decision.model && showTechnicalModel ? ` · ${decision.model}` : "";
  const transport =
    decision.transport === "cloudflare"
      ? " · secure Cloudflare route"
      : decision.transport === "direct"
        ? " · private LAN"
        : decision.transport === "on-device"
          ? " · entirely on-device"
          : "";
  const friendlyLabel = decision.nickname
    ? `${decision.nickname} · ${decision.label || "Automatic route"}`
    : decision.label || "Automatic route";
  $("#route-title").textContent =
    `${preview ? "Planned: " : "Used: "}${friendlyLabel}`;
  $("#route-detail").textContent = `${decision.reason}${model}${transport}`;
  const tierLabel =
    tierLabels[decision.tier] || decision.route.replaceAll("-", " ");
  const confidence =
    showTechnicalModel && Number.isFinite(Number(decision.confidence))
      ? ` · ${Math.round(Number(decision.confidence) * 100)}%`
      : "";
  $("#route-state").textContent = `${tierLabel}${confidence}`;
  $("#route-state").title = showTechnicalModel
    ? [decision.classifier, ...(decision.signals || [])]
        .filter(Boolean)
        .join(" · ")
    : "";
  $(".route-icon").textContent = decision.external
    ? "!"
    : decision.tier === "local-tool"
      ? "◇"
      : "↝";
}

async function previewRoute() {
  const text = $("#message").value.trim();
  if (!text) return resetRoute();
  const request = ++state.routeRequest;
  try {
    const result = await api("/api/route", {
      method: "POST",
      body: JSON.stringify({
        text,
        model: $("#model").value,
        webSearchMode: $("#web-search").value,
        deepReadMode: $("#deep-read").value,
        conversationId: state.conversationId,
      }),
    });
    if (request === state.routeRequest) showRoute(result.decision, true);
  } catch {
    if (request === state.routeRequest) resetRoute();
  }
}

function scheduleRoutePreview() {
  clearTimeout(state.routeTimer);
  state.routeTimer = setTimeout(previewRoute, 450);
}

async function refreshModels() {
  const result = await api("/api/models");
  state.modelStatus = result;
  state.models = result.models;
  const select = $("#model");
  [...select.options]
    .filter((option) => option.dataset.local)
    .forEach((option) => option.remove());
  result.models.forEach((item) => {
    const context = item.context_length
      ? ` · ${compactTokenCount(item.context_length)} context`
      : "";
    const size = item.parameter_billions
      ? ` · ${Number(item.parameter_billions).toLocaleString(undefined, { maximumFractionDigits: 2 })}B`
      : "";
    const option = new Option(
      `Local · ${item.display_name || item.id}${size}${context}`,
      item.id,
    );
    option.dataset.local = "true";
    if (item.context_length)
      option.title = `${item.id} · ${item.context_length.toLocaleString()} token context window`;
    select.insertBefore(option, select.lastElementChild);
  });
  renderDeviceStatus();
}

function renderDeviceStatus() {
  const result = state.modelStatus;
  if (!result) return;
  const superUser = (state.config?.experienceMode || "superuser") === "superuser";
  const total = result.discoveredCount ?? result.models.length;
  $("#device-dot").classList.toggle("online", result.online);
  $("#device-status").textContent = superUser ? "Super User" : "Enterprise User";
  if (!result.online) {
    $("#device-detail").textContent = superUser
      ? "Model network unavailable"
      : "AI currently unavailable";
    return;
  }
  $("#device-detail").textContent = superUser
    ? `Ready · ${result.models.length} chat models · ${total} installed · ${result.endpoint} route`
    : "Ready · private AI workspace";
}

function updateBrandPresentation(appearance = "windows-11", theme = "electrify") {
  document.body.dataset.appearance = appearance;
  document.documentElement.dataset.theme = theme;
}

function applyExperience(config) {
  state.config = config;
  const workspaceName = config.workspaceName || "Lean Desk";
  updateBrandPresentation(config.appearance, config.theme);
  $("#welcome-description").textContent =
    `${workspaceName} picks the lightest model or tool that can help and asks before sending your chat to a frontier provider.`;
  document.documentElement.style.setProperty(
    "--workspace-name",
    JSON.stringify(workspaceName),
  );
  document.title = `${workspaceName} — Private Workspace`;
  $("#web-search").value = config.webSearchMode || "off";
  $("#deep-read").value = config.deepReadMode || "off";
  const automatic = config.experienceMode !== "superuser";
  $("#model").hidden = automatic;
  $("#model-field").hidden = automatic;
  $("#automatic-note").hidden = !automatic;
  $("#automatic-note").textContent =
    config.experienceMode === "local-user"
      ? "Automatic · frontier chat disabled"
      : "Automatic · frontier available with approval";
  showToolState();
  renderDeviceStatus();
}

async function loadWorkspaceConfig() {
  const { config } = await api("/api/config");
  applyExperience(config);
}

async function loadHistory() {
  const { conversations } = await api("/api/conversations");
  const orderedConversations = [...conversations].sort((left, right) => {
    if (left.id === state.conversationId) return -1;
    if (right.id === state.conversationId) return 1;
    return 0;
  });
  $("#history").innerHTML = "";
  orderedConversations.forEach((conversation) => {
    const current = conversation.id === state.conversationId;
    const row = document.createElement("div");
    row.className = `history-row${current ? " current" : ""}`;
    if (current) row.setAttribute("aria-current", "page");
    const openButton = document.createElement("button");
    openButton.className = "history-open";
    openButton.textContent = conversation.title;
    openButton.title = conversation.title;
    openButton.addEventListener("click", () =>
      openConversation(conversation.id),
    );
    const renameButton = document.createElement("button");
    renameButton.className = "history-rename";
    renameButton.textContent = "✎";
    renameButton.title = "Rename conversation";
    renameButton.setAttribute("aria-label", `Rename ${conversation.title}`);
    renameButton.addEventListener("click", () => {
      row.classList.add("editing-title");
      row.innerHTML = "";
      const input = document.createElement("input");
      input.value = conversation.title;
      input.maxLength = 80;
      input.setAttribute("aria-label", "Conversation name");
      const saveButton = document.createElement("button");
      saveButton.type = "button";
      saveButton.textContent = "✓";
      saveButton.title = "Save name";
      saveButton.setAttribute("aria-label", "Save conversation name");
      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.textContent = "×";
      deleteButton.title = "Delete conversation";
      deleteButton.setAttribute("aria-label", "Delete conversation");
      const save = async () => {
        const title = input.value.trim();
        if (!title) return input.focus();
        await api(`/api/conversations/${conversation.id}`, {
          method: "PATCH",
          body: JSON.stringify({ title }),
        });
        if (conversation.id === state.conversationId)
          $("#conversation-title").textContent = title;
        await loadHistory();
      };
      saveButton.addEventListener("click", save);
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") save();
        if (event.key === "Escape") loadHistory();
      });
      deleteButton.addEventListener("click", async () => {
        if (
          !window.confirm(
            `Delete “${conversation.title}”? Chat-only uploads will also be deleted; files assigned to collections will be preserved.`,
          )
        )
          return;
        await api(`/api/conversations/${conversation.id}`, {
          method: "DELETE",
        });
        if (conversation.id === state.conversationId) newConversation();
        await loadHistory();
      });
      row.append(input, saveButton, deleteButton);
      input.focus();
      input.select();
    });
    if (current) {
      const currentLabel = document.createElement("span");
      currentLabel.className = "history-current-label";
      currentLabel.textContent = "Current";
      row.append(openButton, currentLabel, renameButton);
    } else row.append(openButton, renameButton);
    $("#history").append(row);
  });
}

async function openConversation(id) {
  const {
    conversation,
    messages,
    resourceBindings,
    contextUsage,
    privacyLedger,
  } = await api(`/api/conversations/${id}`);
  state.conversationId = id;
  await loadHistory();
  state.resourceBindings = resourceBindings || [];
  updateResourceButton();
  showContextUsage(contextUsage);
  showPrivacyLedgerStatus(privacyLedger);
  $("#conversation-title").textContent = conversation.title;
  $("#messages").innerHTML = "";
  messages.forEach((message) => {
    const meta = `${message.route}${message.model ? ` · ${message.model}` : ""} · saved locally`;
    if (message.protectedContent) {
      if (message.role === "assistant")
        addRestoredMessage(
          message.protectedContent,
          message.content,
          meta,
          message.id,
          message.privacy || {},
          false,
        );
      else
        addProtectedUserMessage(
          message.protectedContent,
          message.content,
          "Protected by Lean Desk · saved locally",
          message.id,
          message.attachments || [],
        );
    } else
      addMessage(
        message.role,
        message.content,
        message.protectedContent
          ? "Protected by Lean Desk · saved locally"
          : meta,
        message.sources || [],
        message.id,
        message.attachments || [],
      );
  });
  cancelEdit();
  state.attachments = [];
  renderAttachmentTray();
  $("#message").value = "";
  updateComposerRows();
  state.routeRequest += 1;
  resetRoute();
}

function newConversation() {
  state.conversationId = null;
  document.querySelectorAll("#history .history-row.current").forEach((row) => {
    row.classList.remove("current");
    row.removeAttribute("aria-current");
    row.querySelector(".history-current-label")?.remove();
  });
  state.resourceBindings = [];
  updateResourceButton();
  showContextUsage(null);
  showPrivacyLedgerStatus(null);
  $("#conversation-title").textContent = "New chat";
  $("#messages").innerHTML = "";
  $("#welcome").hidden = false;
  $("#starters").hidden = false;
  $("#message").value = "";
  updateComposerRows();
  cancelEdit();
  state.attachments = [];
  renderAttachmentTray();
  resetRoute();
  $("#message").focus();
}

function receiptHash(value) {
  return `<code title="${escapeText(value)}">${escapeText(value.slice(0, 12))}…</code>`;
}

function renderPrivacyReceipts(receipts, selectedReceiptId = null) {
  $("#privacy-receipt-count").textContent = `${receipts.length} external ${receipts.length === 1 ? "call" : "calls"}`;
  $("#privacy-receipt-list").innerHTML = receipts.length
    ? receipts
        .map(
          (receipt) =>
            `<article id="privacy-receipt-${escapeText(receipt.id)}" class="privacy-receipt${receipt.id === selectedReceiptId ? " selected" : ""}">` +
            `<div class="privacy-receipt-heading"><span>✓ Known values checked</span><time>${escapeText(new Date(receipt.createdAt).toLocaleString())}</time></div>` +
            `<strong>${escapeText(receipt.providerLabel)} · ${escapeText(receipt.model)}</strong>` +
            `<div class="privacy-receipt-checks"><span><b>${receipt.protectedValuesRemaining}</b> known protected values remained</span><span><b>${receipt.outboundPlaceholders}</b> protected placeholders sent</span><span><b>${receipt.historyMessages}</b> prior messages scanned</span><span><b>${receipt.ledgerEntries}</b> ledger entries checked</span></div>` +
            (receipt.allowedValues || receipt.summarizedMessages ? `<p>${receipt.allowedValues ? `${Number(receipt.allowedValues)} values intentionally left visible. ` : ""}${receipt.summarizedMessages ? `${Number(receipt.summarizedMessages)} older messages condensed locally.` : ""}</p>` : "") +
            `<details><summary>Verification fingerprints</summary><dl>` +
            `<dt>Outbound conversation and request text</dt><dd>${receiptHash(receipt.outboundSha256)}</dd>` +
            `<dt>Protected history</dt><dd>${receiptHash(receipt.historySha256)}</dd>` +
            `<dt>Protected request</dt><dd>${receiptHash(receipt.requestSha256)}</dd>` +
            `<dt>Protected return</dt><dd>${receiptHash(receipt.answerSha256)}</dd>` +
            `</dl><small>SHA-256 fingerprints can verify content without revealing or duplicating it. The identity mapping sent flag is <b>${receipt.identityMappingSent ? "YES" : "NO"}</b>.</small></details>` +
            `</article>`,
        )
        .join("")
    : "<p>No receipts were captured for earlier calls. New external calls will appear here.</p>";
}

let ledgerEditor;
const ledgerValueKey = value => String(value).trim().toLowerCase();

function renderLedgerRules() {
  const container = $("#ledger-rule-list");
  container.replaceChildren();
  for (const rule of ledgerEditor.rules) {
    const row = document.createElement("div");
    row.className = "ledger-rule-row";
    const description = document.createElement("span");
    description.textContent = `${rule.action === "protect" ? "Protect" : "Allow"} · ${rule.value}`;
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = "Edit";
    edit.addEventListener("click", () => fillLedgerRule(rule.value, rule.type, rule.action));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove rule";
    remove.addEventListener("click", () => {
      ledgerEditor.rules = ledgerEditor.rules.filter(item => item !== rule);
      $("#ledger-confirm-allow").checked = false;
      renderLedgerRules();
      $("#ledger-rule-status").textContent = "Rule removed from this edit. Save to apply it.";
    });
    row.append(description, edit, remove);
    container.append(row);
  }
  const newException = ledgerEditor.rules.some(rule => rule.action === "allow" && !ledgerEditor.initialAllowed.has(ledgerValueKey(rule.value)));
  $("#ledger-allow-warning").hidden = !newException;
  if (!newException) $("#ledger-confirm-allow").checked = false;
}

function fillLedgerRule(value = "", type = "CONFIDENTIAL", action = "protect") {
  $("#ledger-rule-value").value = value;
  $("#ledger-rule-type").value = type;
  $("#ledger-rule-action").value = action;
  $("#ledger-rule-value").focus();
}

async function openPrivacyLedger(selectedReceiptId = null, saved = false) {
  if (!state.conversationId) return;
  const headerButton = $("#header-privacy-ledger");
  headerButton.disabled = true;
  try {
    const conversationId = state.conversationId;
    const { summary, entries, receipts = [], policy, revision, privacyTypes, templates } = await api(
      `/api/conversations/${conversationId}/privacy-ledger`,
    );
    if (state.conversationId !== conversationId) return;
    ledgerEditor = { conversationId, revision, entries, rules: [...policy.rules],
      initialAllowed: new Set(policy.rules.filter(rule => rule.action === "allow").map(rule => ledgerValueKey(rule.value))) };
    $("#ledger-template").replaceChildren(...templates.map(({ id, name }) => new Option(name, id)));
    $("#ledger-template").value = policy.templateId;
    $("#ledger-rule-type").replaceChildren(...Object.entries(privacyTypes).map(([id, name]) => new Option(name, id)));
    $("#ledger-rule-type").value = "CONFIDENTIAL";
    $("#ledger-rule-action").value = "protect";
    $("#ledger-rule-value").value = "";
    $("#ledger-template-name").value = "";
    $("#ledger-confirm-allow").checked = false;
    $("#ledger-rule-status").textContent = saved ? "Saved for future turns. Earlier receipts are unchanged." : "";
    renderLedgerRules();
    $("#privacy-ledger-summary").innerHTML =
      `<strong>${summary.protectedIdentities}</strong>` +
      `<span>protected ${summary.protectedIdentities === 1 ? "identity" : "identities"}</span>` +
      "<b>Encrypted at rest</b>";
    $("#privacy-ledger-list").innerHTML = entries.length
      ? entries
          .map(
            (entry, index) =>
              `<article><code>${escapeText(entry.token)}</code>` +
              `<div><strong>${escapeText(entry.value)}</strong>` +
              `<small>${escapeText(entry.label)}</small><button type="button" data-ledger-entry="${index}">Set future rule</button></div></article>`,
          )
          .join("")
      : "<p>No protected identities are stored for this conversation.</p>";
    renderPrivacyReceipts(receipts, selectedReceiptId);
    const dialog = $("#privacy-ledger-dialog");
    if (!dialog.open) { dialog.showModal(); dialog.focus({ preventScroll: true }); }
    requestAnimationFrame(() => {
      const selected = selectedReceiptId
        ? document.getElementById(`privacy-receipt-${selectedReceiptId}`)
        : null;
      if (selected) selected.scrollIntoView({ block: "center" });
      else if (!saved) {
        dialog.scrollTop = 0;
        dialog.querySelector(".privacy-ledger-body").scrollTop = 0;
      }
    });
  } catch (error) {
    window.alert(error.message);
  } finally {
    headerButton.disabled = false;
  }
}

$("#privacy-ledger-list").addEventListener("click", event => {
  const button = event.target.closest("[data-ledger-entry]");
  const entry = button && ledgerEditor?.entries[Number(button.dataset.ledgerEntry)];
  if (!entry) return;
  const existing = ledgerEditor.rules.find(rule => ledgerValueKey(rule.value) === ledgerValueKey(entry.value));
  fillLedgerRule(entry.value, existing?.type || entry.type, existing?.action || "protect");
});
$("#ledger-stage-rule").addEventListener("click", () => {
  if (!ledgerEditor) return;
  const value = $("#ledger-rule-value").value.trim();
  if (value.length < 2) { $("#ledger-rule-status").textContent = "Enter at least two characters of exact text."; return; }
  ledgerEditor.rules = [...ledgerEditor.rules.filter(rule => ledgerValueKey(rule.value) !== ledgerValueKey(value)),
    { value, type: $("#ledger-rule-type").value, action: $("#ledger-rule-action").value }];
  $("#ledger-rule-value").value = "";
  $("#ledger-confirm-allow").checked = false;
  renderLedgerRules();
  $("#ledger-rule-status").textContent = "Rule staged. Save to apply it to future turns.";
});
$("#ledger-rule-value").addEventListener("keydown", event => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  $("#ledger-stage-rule").click();
});
$("#ledger-save-rules").addEventListener("click", async event => {
  const button = event.currentTarget;
  const editor = ledgerEditor;
  if (!editor) return;
  if ($("#ledger-rule-value").value.trim()) {
    $("#ledger-rule-status").textContent = "Add or update the draft rule first, then save your changes.";
    return;
  }
  button.disabled = true;
  try {
    await api(`/api/conversations/${editor.conversationId}/privacy-ledger`, {
      method: "PATCH", body: JSON.stringify({ revision: editor.revision, rules: editor.rules,
        templateId: $("#ledger-template").value, confirmAllow: $("#ledger-confirm-allow").checked }),
    });
    if (ledgerEditor === editor) await openPrivacyLedger(null, true);
  } catch (error) { $("#ledger-rule-status").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#ledger-copy-template").addEventListener("click", async event => {
  const button = event.currentTarget;
  const editor = ledgerEditor;
  if (!editor) return;
  const name = $("#ledger-template-name").value.trim();
  if (!name) { $("#ledger-rule-status").textContent = "Enter a name for the new template."; return; }
  if ($("#ledger-rule-value").value.trim()) {
    $("#ledger-rule-status").textContent = "Add or update the draft rule first to include it in the template.";
    return;
  }
  const templateId = $("#ledger-template").value;
  const protect = editor.rules.filter(rule => rule.action === "protect");
  button.disabled = true;
  try {
    const { templates } = await api("/api/privacy/templates");
    const base = templates.find(item => item.id === templateId);
    if (!base) throw new Error("The selected masking template is no longer available.");
    const newValues = new Set(protect.map(rule => ledgerValueKey(rule.value)));
    const rules = [...base.rules.filter(rule => rule.kind !== "literal" || !newValues.has(ledgerValueKey(rule.value))),
      ...protect.map(({ value, type }) => ({ kind: "literal", value, type, required: true }))];
    const { template } = await api("/api/privacy/templates", { method: "POST", body: JSON.stringify({ name, profile: base.profile, rules }) });
    if (ledgerEditor !== editor) return;
    $("#ledger-template").add(new Option(template.name, template.id));
    $("#ledger-template-name").value = "";
    $("#ledger-rule-status").textContent = "Template saved. The current conversation was not changed.";
  } catch (error) { $("#ledger-rule-status").textContent = error.message; }
  finally { button.disabled = false; }
});
$("#privacy-ledger-dialog").addEventListener("close", () => {
  ledgerEditor = null;
  $("#privacy-ledger-list").replaceChildren();
  $("#ledger-rule-list").replaceChildren();
  $("#ledger-rule-value").value = "";
  $("#ledger-template-name").value = "";
});

$("#header-privacy-ledger").addEventListener("click", () =>
  openPrivacyLedger(),
);

function showNote(note) {
  state.selectedNoteId = note?.id || null;
  $("#note-title").value = note?.title || "";
  $("#note-content").value = note?.content || "";
  $("#delete-note").hidden = !note;
  $("#note-status").textContent = note
    ? "Saved locally on this device"
    : "New note";
  [...document.querySelectorAll("#notes-list button")].forEach((button) => {
    button.classList.toggle(
      "active",
      button.dataset.noteId === state.selectedNoteId,
    );
  });
}

async function loadNotes(selectId = state.selectedNoteId) {
  const { notes } = await api("/api/notes");
  $("#notes-list").innerHTML = "";
  notes.forEach((note) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.noteId = note.id;
    button.innerHTML = `<strong>${escapeText(note.title)}</strong><small>${new Date(note.updated_at).toLocaleDateString()}</small>`;
    button.addEventListener("click", () => showNote(note));
    $("#notes-list").append(button);
  });
  const selected = notes.find((note) => note.id === selectId) || notes[0];
  showNote(selected || null);
}

async function openNotes() {
  await loadNotes();
  $("#notes-dialog").showModal();
}

function setComposerAction(action) {
  const button = $(".send");
  const label = { send: "Send", rerun: "Rerun", working: "Working…" }[action];
  button.dataset.action = action;
  button.querySelector(".send-label").textContent = label;
  button.title = label;
}

function cancelEdit() {
  state.editingMessageId = null;
  $("#composer").classList.remove("editing");
  $("#cancel-edit").hidden = true;
  setComposerAction("send");
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.append(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  }
  const previous = button.textContent;
  button.textContent = "✓";
  button.dataset.tooltip = "Copied";
  setTimeout(() => {
    button.textContent = previous;
    button.dataset.tooltip = button.matches("[data-copy-code]")
      ? "Copy code"
      : "Copy response";
  }, 1400);
}

const cancelEditButton = document.createElement("button");
cancelEditButton.type = "button";
cancelEditButton.id = "cancel-edit";
cancelEditButton.className = "cancel-edit";
cancelEditButton.textContent = "Cancel";
cancelEditButton.title = "Cancel editing this message";
cancelEditButton.hidden = true;
$(".composer-bar > div").prepend(cancelEditButton);

function behaviorProfileFor(model) {
  return state.modelBehaviorDrafts[model] || {
    preset: "inherit",
    operatingProfile: "auto",
    reasoning: "inherit",
    maxOutputTokens: 0,
    contextTokens: 0,
    temperature: null,
    topP: null,
    topK: null,
    repeatPenalty: null,
    timeoutSeconds: 0,
    webDetail: "inherit",
    instructions: "",
  };
}

function optionalNumber(selector) {
  const value = $(selector).value.trim();
  return value === "" ? null : Number(value);
}

function saveVisibleModelBehavior() {
  const model = state.selectedBehaviorModel;
  if (!model) return;
  const profile = {
    preset: $("#setting-model-behavior-preset").value,
    operatingProfile: $("#setting-model-operating-profile").value,
    reasoning: $("#setting-model-reasoning").value,
    maxOutputTokens: Number(
      $("#setting-model-behavior-max-tokens").value,
    ),
    contextTokens: Number($("#setting-model-context-tokens").value),
    temperature: optionalNumber("#setting-model-temperature"),
    topP: optionalNumber("#setting-model-top-p"),
    topK: optionalNumber("#setting-model-top-k"),
    repeatPenalty: optionalNumber("#setting-model-repeat-penalty"),
    timeoutSeconds: Number($("#setting-model-timeout").value),
    webDetail: $("#setting-model-web-detail").value,
    instructions: $("#setting-model-behavior-instructions").value.trim(),
  };
  if (
    profile.preset === "inherit" &&
    profile.operatingProfile === "auto" &&
    profile.reasoning === "inherit" &&
    !profile.maxOutputTokens &&
    !profile.contextTokens &&
    profile.temperature === null &&
    profile.topP === null &&
    profile.topK === null &&
    profile.repeatPenalty === null &&
    !profile.timeoutSeconds &&
    profile.webDetail === "inherit" &&
    !profile.instructions
  )
    delete state.modelBehaviorDrafts[model];
  else state.modelBehaviorDrafts[model] = profile;
}

function showModelBehavior(model) {
  state.selectedBehaviorModel = model || null;
  const profile = behaviorProfileFor(model);
  $("#setting-model-operating-profile").value =
    profile.operatingProfile || "auto";
  $("#setting-model-reasoning").value = profile.reasoning || "inherit";
  $("#setting-model-behavior-preset").value = profile.preset || "inherit";
  $("#setting-model-behavior-max-tokens").value = String(
    profile.maxOutputTokens || 0,
  );
  $("#setting-model-context-tokens").value = String(
    profile.contextTokens || 0,
  );
  $("#setting-model-temperature").value =
    profile.temperature === null || profile.temperature === undefined
      ? ""
      : String(profile.temperature);
  $("#setting-model-top-p").value =
    profile.topP === null || profile.topP === undefined
      ? ""
      : String(profile.topP);
  $("#setting-model-top-k").value =
    profile.topK === null || profile.topK === undefined
      ? ""
      : String(profile.topK);
  $("#setting-model-repeat-penalty").value =
    profile.repeatPenalty === null || profile.repeatPenalty === undefined
      ? ""
      : String(profile.repeatPenalty);
  $("#setting-model-timeout").value = String(profile.timeoutSeconds || 0);
  $("#setting-model-web-detail").value = profile.webDetail || "inherit";
  $("#setting-model-behavior-instructions").value =
    profile.instructions || "";
  const metadata = state.models.find((item) => item.id === model);
  const profileLabels = {
    micro: "Micro",
    compact: "Compact",
    efficient: "Efficient",
    standard: "Standard",
    deep: "Deep",
  };
  const size = metadata?.parameter_billions
    ? `${Number(metadata.parameter_billions).toLocaleString(undefined, { maximumFractionDigits: 2 })}B parameters`
    : "Size not reported";
  const context = metadata?.max_context_length || metadata?.context_length;
  const capacity = context
    ? `${Number(context).toLocaleString()} token capacity`
    : "Context capacity not reported";
  const automatic =
    profileLabels[metadata?.automatic_operating_profile] || "Standard";
  const automaticSettings = metadata?.automatic_operating_settings || {};
  const automaticReasoning = automaticSettings.reasoning
    ? `Reasoning ${automaticSettings.reasoning}`
    : "Reasoning follows the profile";
  const automaticContext = automaticSettings.context_tokens
    ? `${Number(automaticSettings.context_tokens).toLocaleString()} working context`
    : "Automatic working context";
  const automaticOutput = automaticSettings.max_output_tokens
    ? `${Number(automaticSettings.max_output_tokens).toLocaleString()} token response`
    : "Automatic response limit";
  const reasoning =
    metadata?.reasoning_control === "native"
      ? "Native reasoning control"
      : "Behavior-policy reasoning control";
  $("#model-runtime-summary").innerHTML = metadata
    ? `<b>Automatic: ${escapeText(automatic)}</b><span>${escapeText(automaticReasoning)}</span><span>${escapeText(automaticContext)}</span><span>${escapeText(automaticOutput)}</span><span>${escapeText(size)}</span><span>${escapeText(capacity)}</span><span>${escapeText(reasoning)}</span>`
    : "Select a detected model to inspect and override its operating envelope.";
  const disabled = !model;
  [
    "#setting-model-operating-profile",
    "#setting-model-reasoning",
    "#setting-model-behavior-preset",
    "#setting-model-behavior-max-tokens",
    "#setting-model-context-tokens",
    "#setting-model-temperature",
    "#setting-model-top-p",
    "#setting-model-top-k",
    "#setting-model-repeat-penalty",
    "#setting-model-timeout",
    "#setting-model-web-detail",
    "#setting-model-behavior-instructions",
  ].forEach((selector) => {
    $(selector).disabled = disabled;
  });
  $("#reset-model-behavior").disabled = disabled;
}

async function openSettings() {
  const { config, secrets, application } = await api("/api/config");
  applyExperience(config);
  $("#setting-experience").value = config.experienceMode;
  $("#setting-appearance").value = config.appearance || "windows-11";
  $("#setting-theme").value = config.theme;
  $("#setting-workspace-name").value =
    config.workspaceName || "Lean Desk";
  $("#setting-connection").value = config.connectionMode;
  $("#setting-url").value = config.lmStudioUrl;
  $("#setting-cloudflare-url").value = config.cloudflareUrl;
  $("#setting-ollama-url").value = config.ollamaUrl;
  $("#setting-routing").value = config.routingMode;
  $("#setting-routing-classifier").value =
    config.routingClassifier || "ambiguous";
  $("#setting-conversation-continuity").value =
    config.conversationContinuity || "sticky-local";
  $("#setting-continuity-minutes").value = String(
    config.continuityMinutes ?? 120,
  );
  $("#setting-frontier").value = config.frontierPolicy;
  $("#setting-web-search").value = config.webSearchMode || "auto";
  $("#setting-deep-read").value = config.deepReadMode || "auto";
  $("#setting-retention").value = String(config.retentionDays);
  $("#setting-context-window").value = String(
    config.defaultContextTokens || 32768,
  );
  $("#setting-pii").checked = config.piiScan;
  $("#setting-behavior-preset").value =
    config.behaviorPreset || "standard";
  $("#setting-behavior-max-tokens").value = String(
    config.behaviorMaxOutputTokens || 0,
  );
  $("#setting-behavior-instructions").value =
    config.behaviorInstructions || "";
  const roleBehaviors = config.roleBehaviors || {};
  $("#setting-fast-behavior").value = roleBehaviors.fast || "lean";
  $("#setting-balanced-behavior").value =
    roleBehaviors.balanced || "inherit";
  $("#setting-coding-behavior").value =
    roleBehaviors.coding || "inherit";
  $("#setting-reasoning-behavior").value =
    roleBehaviors.reasoning || "deliberate";
  state.modelBehaviorDrafts = JSON.parse(
    JSON.stringify(config.modelBehaviors || {}),
  );
  const select = $("#setting-model");
  select.innerHTML = '<option value="auto">Auto · right-sized</option>';
  state.models.forEach((item) =>
    select.add(new Option(item.display_name || item.id, item.id)),
  );
  select.value = [...select.options].some(
    (option) => option.value === config.defaultModel,
  )
    ? config.defaultModel
    : "auto";
  const slotControls = {
    fast: $("#setting-fast-model"),
    balanced: $("#setting-balanced-model"),
    coding: $("#setting-coding-model"),
    reasoning: $("#setting-reasoning-model"),
  };
  for (const [slot, control] of Object.entries(slotControls)) {
    control.innerHTML = '<option value="auto">Automatic best fit</option>';
    state.models.forEach((item) =>
      control.add(new Option(item.display_name || item.id, item.id)),
    );
    const assigned = config.modelSlots?.[slot] || "auto";
    control.value = [...control.options].some(
      (option) => option.value === assigned,
    )
      ? assigned
      : "auto";
  }
  const behaviorModel = $("#setting-behavior-model");
  behaviorModel.innerHTML = state.models.length
    ? ""
    : '<option value="">No local models detected</option>';
  state.models.forEach((item) =>
    behaviorModel.add(new Option(item.display_name || item.id, item.id)),
  );
  const firstOverriddenModel = Object.keys(state.modelBehaviorDrafts).find(
    (model) => state.models.some((item) => item.id === model),
  );
  behaviorModel.value = firstOverriddenModel || state.models[0]?.id || "";
  showModelBehavior(behaviorModel.value);
  $("#application-version").textContent = application?.packaged
    ? `Installed version ${application.version}`
    : `Development build${application?.version && application.version !== "development" ? ` · ${application.version}` : ""}`;
  $("#secret-note").textContent =
    `Cloudflare Access token: ${secrets.cloudflareAccessConfigured ? "configured" : "not configured"}. Serper search: ${secrets.serperConfigured ? "configured" : "not configured"}. Firecrawl Deep Read: ${secrets.firecrawlConfigured ? "configured" : "not configured"}. Jina Reader: ${secrets.jinaConfigured ? "configured" : "anonymous fallback"}. External providers: ${Object.entries(secrets.frontierProviders || {}).filter(([, ready]) => ready).map(([name]) => name).join(", ") || "none configured"}. Secret values are never returned to this screen.`;
  $("#save-status").textContent = "";
  $("#reset-conversation-route").disabled = !state.conversationId;
  await Promise.all([loadRoutingLog(), loadFrontierRegistry()]);
  $("#settings-dialog").showModal();
}

async function loadFrontierRegistry() {
  const catalog = await api("/api/frontier/models");
  state.frontierCatalog = catalog;
  $("#frontier-registry").innerHTML = catalog.providers
    .map((provider) => {
      const models = catalog.models.filter((model) => model.provider === provider.id);
      const roles = [...new Set(models.map((model) => model.role))];
      return `<article><div><strong>${escapeText(provider.label)}</strong><span class="${provider.configured && provider.online ? "ready" : ""}">${provider.configured ? provider.online ? "ready" : "unreachable" : "key needed"}</span></div><small>${models.length} usable model${models.length === 1 ? "" : "s"}${roles.length ? ` · ${roles.map(escapeText).join(" · ")}` : ""}</small></article>`;
    })
    .join("");
}

async function loadRoutingLog() {
  const { logs } = await api("/api/routing/logs?limit=20");
  const container = $("#routing-log");
  if (!logs.length) {
    container.innerHTML = "<p>No routing decisions recorded yet.</p>";
    return;
  }
  container.innerHTML = logs
    .map((log) => {
      const confidence = Math.round(Number(log.confidence || 0) * 100);
      const signals = (log.signals || []).join(" · ") || "No signals recorded";
      return `<article>
        <div><strong>${escapeText(log.tier.replaceAll("-", " "))}</strong><span>${confidence}%</span></div>
        <p>${escapeText(log.request_excerpt)}</p>
        <small>${escapeText(log.model || "Local tool")} · ${escapeText(log.classifier)} · ${escapeText(log.transport || "on-device")} · ${Number(log.duration_ms).toLocaleString()} ms${log.escalated ? " · escalated" : ""}</small>
        <small>${escapeText(signals)}</small>
      </article>`;
    })
    .join("");
}

function removeEditedConversationTail(messageId) {
  if (!messageId) return;
  let current = document.querySelector(
    `.message[data-message-id="${CSS.escape(messageId)}"]`,
  );
  while (current) {
    const next = current.nextElementSibling;
    current.remove();
    current = next;
  }
}

function renderPrivacyReview(review) {
  $("#shield-detector").textContent = review.detector
    ? `Scanned locally with ${review.detector}. Review the findings before sending.`
    : "Detection and identity restoration happen on this device.";
  $("#shield-risk").textContent = review.riskScore || 0;
  $("#shield-template").replaceChildren(...review.templates.map(({ id, name }) => new Option(name, id)));
  $("#shield-template").value = review.template.id;
  $("#shield-source").value = review.sourceText || "";
  $("#paint-value").value = "";
  const typeOptions = Object.entries(review.privacyTypes || {})
    .map(
      ([type, label]) =>
        `<option value="${escapeText(type)}">${escapeText(label)}</option>`,
    )
    .join("");
  $("#paint-type").innerHTML = typeOptions;
  const ledger = review.ledger || {};
  const reviewedAttachments = review.attachments || [];
  const attachmentPanel = $("#shield-attachments");
  attachmentPanel.hidden = !reviewedAttachments.length;
  attachmentPanel.innerHTML = reviewedAttachments.length
    ? `<div><strong>Local attachment extraction</strong><span>Original files stay on this device</span></div>${reviewedAttachments
        .map(
          (attachment) =>
            `<article><b>▧</b><div><strong>${escapeText(attachment.name)}</strong>` +
            `<small>${Number(attachment.characters).toLocaleString()} characters extracted locally${attachment.truncated ? " · context-safe truncation applied" : ""}</small></div>` +
            `<span>Protected text only</span></article>`,
        )
        .join("")}`
    : "";
  $("#finding-count").textContent = `${ledger.newValues || 0} new · ${ledger.reusedValues || 0} reused`;
  const count = review.outbound.historyMessages;
  $("#shield-history-count").textContent = count
    ? review.outbound.summarizedMessages ? `${review.outbound.summarizedMessages} older messages condensed` : `${count} earlier ${count === 1 ? "message" : "messages"} included`
    : "Current request only";
  $("#shield-ledger").textContent = `${ledger.reusedValues || 0} previous masks reused · ${ledger.newValues || 0} newly protected · ${ledger.allowedValues || 0} left visible`;
  const groups = new Map();
  for (const item of review.occurrences) {
    const key = reviewFindingKey(item);
    if (groups.has(key)) groups.get(key).count += 1;
    else groups.set(key, { ...item, count: 1 });
  }
  const grouped = [...groups.values()];
  const renderFinding = item => {
    const locked = item.required || item.remembered || item.allowed;
    const note = item.required ? "Required rule" : item.allowed ? "Allowed by a conversation rule" : item.unchanged ? "Known placeholder" : "Review for this send";
    return `<label class="finding-item${item.active === false ? " inactive" : ""}">
      <input type="checkbox" aria-label="Protect finding" data-finding-id="${item.id}" ${item.active === false ? "" : "checked"} ${locked ? "disabled" : ""}>
      <span><select data-finding-type="${item.id}" aria-label="Placeholder type" ${locked ? "disabled" : ""}>${typeOptions}</select><code>${escapeText(item.value)}</code><small>${note} · ${item.count} occurrence${item.count === 1 ? "" : "s"}</small></span>
      <b>${item.active === false ? "Visible" : escapeText(item.replacement)}</b></label>`;
  };
  const changes = grouped.filter(item => !item.unchanged);
  const reused = grouped.filter(item => item.unchanged);
  $("#findings").innerHTML = (changes.length ? changes.map(renderFinding).join("") :
    '<div class="shield-clear"><b>✓</b><span>No new findings detected<small>Check the current request; the detector can miss sensitive text.</small></span></div>') +
    (reused.length ? `<details><summary>${reused.length} reused mask${reused.length === 1 ? "" : "s"}</summary>${reused.map(renderFinding).join("")}</details>` : "");
  $("#sanitized-request").textContent = review.outbound.request;
  $("#sanitized").textContent = review.outbound.text;
  $("#sanitized").scrollTop = 0;
  $("#shield-system").textContent = review.outbound.system;
  showReviewStatus(review.outbound.blocked
    ? "A known protected value remains in this preview. Protect all its occurrences before sending."
    : "");
  review.occurrences.forEach((item) => {
    const select = document.querySelector(
      `[data-finding-type="${CSS.escape(item.id)}"]`,
    );
    if (select) select.value = item.type;
  });
}

function showReviewStatus(message) {
  const status = $("#shield-review-status");
  status.textContent = message;
  status.hidden = !message;
}

function updateApprovalControls() {
  const pending = state.pendingApproval;
  const reviewing = Boolean(pending?.updating || pending?.sending);
  const choosing = Boolean(pending?.polling || reviewing);
  for (const selector of ["#shield-template", "#paint-type", "#paint-value", "#paint-selection"])
    $(selector).disabled = reviewing;
  $("#findings").inert = reviewing;
  for (const selector of ["#frontier-provider", "#frontier-model", "#refresh-frontier"])
    $(selector).disabled = choosing;
  $("#keep-local").disabled = Boolean(pending?.sending);
  $("#edit-protected-request").disabled = Boolean(pending?.sending);
  const canApprove = pending?.privacy.outbound.approvalId &&
    !pending.privacy.outbound.blocked && !pending.reviewError &&
    !choosing && $("#frontier-model").value;
  const confirm = $("#confirm-send");
  confirm.disabled = !canApprove;
  $("#approve-send").disabled = !canApprove || !confirm.checked;
}

function updateFrontierModelOptions() {
  const provider = $("#frontier-provider").value;
  const modelSelect = $("#frontier-model");
  modelSelect.innerHTML = "";
  state.frontierCatalog.models
    .filter((model) => model.provider === provider)
    .forEach((model) => {
      const option = new Option(
        `${model.nickname} · ${model.role} · ${model.displayName}`,
        model.id,
      );
      option.title = model.description || model.id;
      modelSelect.add(option);
    });
  if (!modelSelect.options.length)
    modelSelect.add(new Option("No available configured models", ""));
}

async function refreshFrontierCatalog() {
  $("#provider-status").textContent = "Polling provider catalogs…";
  state.frontierCatalog = await api("/api/frontier/models");
  const providerSelect = $("#frontier-provider");
  providerSelect.innerHTML = "";
  for (const provider of state.frontierCatalog.providers) {
    const option = new Option(
      `${provider.label} · ${provider.configured ? provider.online ? "ready" : "unreachable" : "key needed"}`,
      provider.id,
    );
    option.disabled = !provider.configured || !provider.online;
    providerSelect.add(option);
  }
  const firstReady = state.frontierCatalog.providers.find(
    (provider) => provider.configured && provider.online,
  );
  if (firstReady) providerSelect.value = firstReady.id;
  updateFrontierModelOptions();
  $("#provider-status").innerHTML = state.frontierCatalog.providers
    .map((provider) => `<span class="${provider.configured && provider.online ? "ready" : ""}">${escapeText(provider.label)} · ${provider.configured ? provider.online ? "ready" : "check connection" : "add key"}</span>`)
    .join("");
}

async function showApproval(result) {
  state.pendingApproval = result;
  $("#full-frontier-preview").open = false;
  renderPrivacyReview(result.privacy);
  $("#confirm-send").checked = false;
  $("#approval-dialog").showModal();
  await pollApprovalModels();
}

$("#composer").addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = $("#message").value.trim();
  if (!message) return;
  $("#composer-tools").open = false;
  const button = $(".send");
  button.disabled = true;
  setComposerAction("working");
  state.generating = true;
  state.followResponse = isNearPageBottom();
  let provisionalUser = null;
  let provisionalAssistant = null;
  let streamedAnswer = "";
  const editMessageId = state.editingMessageId;
  const submittedAttachments = [...state.attachments];
  try {
    const result = await streamApi(
      "/api/chat",
      {
        message,
        model: $("#model").value,
        webSearchMode: $("#web-search").value,
        deepReadMode: $("#deep-read").value,
        conversationId: state.conversationId,
        editMessageId,
        attachmentIds: submittedAttachments.map((attachment) => attachment.id),
        resourceBindings: state.resourceBindings,
      },
      (streamEvent) => {
        if (streamEvent.type === "start") {
          showRoute(streamEvent.decision);
          removeEditedConversationTail(editMessageId);
          provisionalUser = addMessage(
            "user",
            message,
            "",
            [],
            null,
            submittedAttachments,
          );
          provisionalAssistant = addMessage("assistant", "", "AI is writing…");
          provisionalAssistant.classList.add("streaming");
          updateStreamingMessage(provisionalAssistant, "");
        } else if (streamEvent.type === "delta" && provisionalAssistant) {
          streamedAnswer += streamEvent.delta;
          updateStreamingMessage(provisionalAssistant, streamedAnswer);
        } else if (streamEvent.type === "replace" && provisionalAssistant) {
          streamedAnswer = streamEvent.content || streamedAnswer;
          updateStreamingMessage(provisionalAssistant, streamedAnswer);
          if (streamEvent.decision) showRoute(streamEvent.decision);
        }
      },
    );
    if (result.decision) showRoute(result.decision);
    if (result.approvalRequired) {
      showApproval(result);
    } else {
      removeEditedConversationTail(editMessageId);
      provisionalUser?.remove();
      provisionalAssistant?.remove();
      addMessage(
        "user",
        message,
        "",
        [],
        result.userMessageId,
        result.attachments || [],
      );
      const technicalModel =
        state.config?.experienceMode === "superuser" && result.decision.model
          ? ` · ${result.decision.model}`
          : "";
      const webMeta = result.webSearchUsed ? " · searched the web" : "";
      const deepReadMeta = result.deepReadUsed ? " · deep read" : "";
      const lightReadMeta = result.lightReadUsed ? " · light read" : "";
      addMessage(
        "assistant",
        result.answer,
        `${result.decision.nickname || "Lean Desk"}${technicalModel}${webMeta}${deepReadMeta}${lightReadMeta} · saved locally`,
        result.sources || [],
        result.assistantMessageId,
      );
      state.conversationId = result.conversationId;
      $("#header-privacy-ledger").hidden = !state.conversationId;
      state.resourceBindings =
        result.resourceBindings || state.resourceBindings;
      updateResourceButton();
      showContextUsage(result.contextUsage);
      $("#message").value = "";
      updateComposerRows();
      state.attachments = [];
      renderAttachmentTray();
      cancelEdit();
      await loadHistory();
    }
  } catch (error) {
    const errorMessage = `I could not complete that request: ${error.message}`;
    if (provisionalAssistant) {
      provisionalAssistant.classList.remove("streaming");
      updateStreamingMessage(provisionalAssistant, errorMessage);
    } else addMessage("assistant", errorMessage, "Local error");
  } finally {
    state.generating = false;
    responseBelow.hidden = true;
    button.disabled = false;
    setComposerAction(state.editingMessageId ? "rerun" : "send");
  }
});

$("#messages").addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const article = button.closest(".message");
  if (button.matches("[data-local-citation]")) {
    const citation = button.closest(".inline-local-citation");
    const expanded = !citation.classList.contains("expanded");
    article
      .querySelectorAll(".inline-local-citation.expanded")
      .forEach((item) => {
        item.classList.remove("expanded");
        item
          .querySelector("[data-local-citation]")
          ?.setAttribute("aria-expanded", "false");
      });
    citation.classList.toggle("expanded", expanded);
    button.setAttribute("aria-expanded", String(expanded));
  } else if (button.matches("[data-copy-code]")) {
    await copyText(
      button.closest(".code-block").querySelector("code").textContent,
      button,
    );
  } else if (button.matches("[data-toggle-protected]")) {
    showShieldResponseVersion(article, !article.showingProtected);
  } else if (button.matches("[data-view-receipt]")) {
    await openPrivacyLedger(button.dataset.viewReceipt);
  } else if (button.matches("[data-copy-message]")) {
    await copyText(article.messageContent, button);
  } else if (button.matches("[data-edit-message]")) {
    state.editingMessageId = article.dataset.messageId;
    $("#message").value = article.messageContent;
    updateComposerRows();
    state.attachments = [...(article.messageAttachments || [])];
    renderAttachmentTray();
    $("#composer").classList.add("editing");
    $("#cancel-edit").hidden = false;
    setComposerAction("rerun");
    $("#message").focus();
    $("#message").setSelectionRange(
      $("#message").value.length,
      $("#message").value.length,
    );
    $("#composer").scrollIntoView({ behavior: "smooth", block: "center" });
    previewRoute();
  }
});

cancelEditButton.addEventListener("click", () => {
  $("#message").value = "";
  updateComposerRows();
  state.attachments = [];
  renderAttachmentTray();
  cancelEdit();
  resetRoute();
  $("#message").focus();
});

attachButton.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => uploadFiles(fileInput.files));

$("#settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    saveVisibleModelBehavior();
    const config = {
      experienceMode: $("#setting-experience").value,
      appearance: $("#setting-appearance").value,
      theme: $("#setting-theme").value,
      workspaceName: $("#setting-workspace-name").value.trim(),
      modelSlots: {
        fast: $("#setting-fast-model").value,
        balanced: $("#setting-balanced-model").value,
        coding: $("#setting-coding-model").value,
        reasoning: $("#setting-reasoning-model").value,
      },
      connectionMode: $("#setting-connection").value,
      lmStudioUrl: $("#setting-url").value.trim(),
      cloudflareUrl: $("#setting-cloudflare-url").value.trim(),
      ollamaUrl: $("#setting-ollama-url").value.trim(),
      defaultModel: $("#setting-model").value,
      routingMode: $("#setting-routing").value,
      routingClassifier: $("#setting-routing-classifier").value,
      conversationContinuity: $("#setting-conversation-continuity").value,
      continuityMinutes: Number($("#setting-continuity-minutes").value),
      frontierPolicy: $("#setting-frontier").value,
      webSearchMode: $("#setting-web-search").value,
      deepReadMode: $("#setting-deep-read").value,
      retentionDays: Number($("#setting-retention").value),
      defaultContextTokens: Number($("#setting-context-window").value),
      modelContextWindows: state.config?.modelContextWindows || {},
      behaviorPreset: $("#setting-behavior-preset").value,
      behaviorMaxOutputTokens: Number(
        $("#setting-behavior-max-tokens").value,
      ),
      behaviorInstructions: $("#setting-behavior-instructions").value.trim(),
      roleBehaviors: {
        fast: $("#setting-fast-behavior").value,
        balanced: $("#setting-balanced-behavior").value,
        coding: $("#setting-coding-behavior").value,
        reasoning: $("#setting-reasoning-behavior").value,
      },
      modelBehaviors: state.modelBehaviorDrafts,
      piiScan: $("#setting-pii").checked,
    };
    const result = await api("/api/config", {
      method: "POST",
      body: JSON.stringify(config),
    });
    applyExperience(result.config);
    $("#save-status").textContent = "Configuration saved locally.";
    await refreshModels();
    setTimeout(() => $("#settings-dialog").close(), 500);
  } catch (error) {
    $("#save-status").textContent = error.message;
  }
});

$("#setting-behavior-model").addEventListener("change", (event) => {
  saveVisibleModelBehavior();
  showModelBehavior(event.target.value);
});

$("#reset-model-behavior").addEventListener("click", () => {
  if (!state.selectedBehaviorModel) return;
  delete state.modelBehaviorDrafts[state.selectedBehaviorModel];
  showModelBehavior(state.selectedBehaviorModel);
  $("#save-status").textContent =
    "This model will use its automatic or role behavior after you save.";
});

$("#export-behavior-policy").addEventListener("click", async () => {
  try {
    const policy = await api("/api/config/policy");
    const blob = new Blob([`${JSON.stringify(policy, null, 2)}\n`], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "lean-desk-behavior-policy.json";
    link.click();
    URL.revokeObjectURL(url);
    $("#save-status").textContent =
      "Behavior profile exported without secrets or private workspace data.";
  } catch (error) {
    $("#save-status").textContent = error.message;
  }
});

$("#import-behavior-policy").addEventListener("click", () =>
  $("#behavior-policy-file").click(),
);

$("#behavior-policy-file").addEventListener("change", async (event) => {
  const [file] = event.target.files || [];
  if (!file) return;
  try {
    const policy = JSON.parse(await file.text());
    const result = await api("/api/config/policy", {
      method: "POST",
      body: JSON.stringify(policy),
    });
    applyExperience(result.config);
    $("#settings-dialog").close();
    await openSettings();
    $("#save-status").textContent =
      "Behavior profile imported and saved locally.";
  } catch (error) {
    $("#save-status").textContent = error.message;
  } finally {
    event.target.value = "";
  }
});

$("#note-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = {
    title: $("#note-title").value,
    content: $("#note-content").value,
  };
  const result = state.selectedNoteId
    ? await api(`/api/notes/${state.selectedNoteId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      })
    : await api("/api/notes", {
        method: "POST",
        body: JSON.stringify(payload),
      });
  state.selectedNoteId = result.note.id;
  $("#note-status").textContent = "Saved just now";
  await loadNotes(result.note.id);
});

$("#new-note").addEventListener("click", () => {
  showNote(null);
  $("#note-title").focus();
});

$("#delete-note").addEventListener("click", async () => {
  if (!state.selectedNoteId || !window.confirm("Delete this local note?"))
    return;
  await api(`/api/notes/${state.selectedNoteId}`, { method: "DELETE" });
  state.selectedNoteId = null;
  await loadNotes();
});

$("#close-notes").addEventListener("click", () => $("#notes-dialog").close());

$("#collection-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = $("#collection-name").value.trim();
  const members = selectedCollectionMembers();
  try {
    const result = await saveManagedCollection(name, members);
    state.selectedCollectionId = result.collection.id;
    await loadCollectionManager(result.collection.id);
    $("#collection-status").textContent = "Saved just now";
  } catch (error) {
    $("#collection-status").textContent = error.message;
  }
});

$("#new-collection").addEventListener("click", () => {
  showCollection(null);
  $("#collection-name").focus();
});

$("#upload-collection-files").addEventListener("click", () =>
  collectionFileInput.click(),
);
collectionFileInput.addEventListener("change", () =>
  uploadFilesToCollection(collectionFileInput.files),
);

$("#delete-collection").addEventListener("click", async () => {
  if (
    !state.selectedCollectionId ||
    !window.confirm(
      "Delete this collection? Its notes and files will remain available.",
    )
  )
    return;
  await api(`/api/collections/${state.selectedCollectionId}`, {
    method: "DELETE",
  });
  state.resourceBindings = state.resourceBindings.filter(
    (binding) =>
      !(
        binding.type === "collection" &&
        binding.id === state.selectedCollectionId
      ),
  );
  state.selectedCollectionId = null;
  updateResourceButton();
  await loadCollectionManager();
});

$("#close-collections").addEventListener("click", () =>
  $("#collections-dialog").close(),
);

$("#create-collection").addEventListener("click", async () => {
  const members = [
    ...document.querySelectorAll(
      '#resources-dialog input[data-resource-type="note"]:checked, #resources-dialog input[data-resource-type="file"]:checked',
    ),
  ].map((input) => ({
    type: input.dataset.resourceType,
    id: input.dataset.resourceId,
  }));
  if (!members.length) {
    $("#resource-status").textContent =
      "Select at least one note or file first.";
    return;
  }
  const name = window.prompt("Collection name")?.trim();
  if (!name) return;
  const { collection } = await api("/api/collections", {
    method: "POST",
    body: JSON.stringify({ name, members }),
  });
  state.resourceBindings = [
    ...state.resourceBindings.filter(
      (binding) =>
        !members.some(
          (member) => member.type === binding.type && member.id === binding.id,
        ),
    ),
    { type: "collection", id: collection.id },
  ];
  await loadResourceDialog(true);
  $("#resource-status").textContent = `Created “${collection.name}”.`;
});

$("#save-resources").addEventListener("click", async () => {
  const bindings = [
    ...document.querySelectorAll(
      "#resources-dialog input[data-resource-type]:checked",
    ),
  ].map((input) => ({
    type: input.dataset.resourceType,
    id: input.dataset.resourceId,
  }));
  state.resourceBindings = bindings;
  if (state.conversationId) {
    const result = await api(
      `/api/conversations/${state.conversationId}/resources`,
      {
        method: "PUT",
        body: JSON.stringify({ bindings }),
      },
    );
    state.resourceBindings = result.bindings;
  }
  updateResourceButton();
  $("#resources-dialog").close();
});

$("#close-resources").addEventListener("click", () =>
  $("#resources-dialog").close(),
);

function clearApproval() {
  $("#confirm-send").checked = false;
  updateApprovalControls();
}

async function pollApprovalModels() {
  const pending = state.pendingApproval;
  if (!pending || pending.polling) return;
  pending.polling = true;
  clearApproval();
  try {
    await refreshFrontierCatalog();
  } catch (error) {
    $("#provider-status").textContent = error.message;
  } finally {
    pending.polling = false;
    updateApprovalControls();
  }
}

$("#frontier-provider").addEventListener("change", () => {
  updateFrontierModelOptions();
  clearApproval();
});
$("#frontier-model").addEventListener("change", clearApproval);
$("#confirm-send").addEventListener("change", updateApprovalControls);
$("#refresh-frontier").addEventListener("click", pollApprovalModels);
function reviewFindingKey(item) {
  return `${item.type}\0${ledgerValueKey(item.value)}\0${item.required || item.remembered || item.allowed ? "locked" : "editable"}\0${item.active !== false}`;
}

function privacyOverrides(changedId = null, changes = {}) {
  const items = state.pendingApproval.privacy.occurrences;
  const changed = items.find(item => item.id === changedId);
  const group = changed ? reviewFindingKey(changed) : null;
  return state.pendingApproval.privacy.occurrences.map((item) => ({
    id: item.id,
    active:
      group && reviewFindingKey(item) === group && Object.hasOwn(changes, "active")
        ? changes.active
        : item.active !== false,
    type:
      group && reviewFindingKey(item) === group && changes.type ? changes.type : item.type,
  }));
}

async function updatePrivacyReview(payload) {
  const pending = state.pendingApproval;
  if (!pending || pending.updating || pending.sending) return false;
  pending.updating = true;
  clearApproval();
  showReviewStatus("Updating the full preview…");
  try {
    const result = await api(`/api/privacy/reviews/${pending.privacy.id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
    if (state.pendingApproval !== pending) return false;
    pending.privacy = result.review;
    pending.reviewError = false;
    renderPrivacyReview(result.review);
    return true;
  } catch (error) {
    if (state.pendingApproval === pending) {
      pending.reviewError = true;
      renderPrivacyReview(pending.privacy);
      showReviewStatus(`${error.message} Update the preview or reopen it before approving.`);
    }
    return false;
  } finally {
    pending.updating = false;
    updateApprovalControls();
  }
}

$("#shield-template").addEventListener("change", async () => {
  if (!state.pendingApproval) return;
  await updatePrivacyReview({
    templateId: $("#shield-template").value,
    manualFindings: state.pendingApproval.privacy.manualFindings,
  });
});
$("#findings").addEventListener("change", async (event) => {
  if (!state.pendingApproval) return;
  const checkbox = event.target.closest("[data-finding-id]");
  const typeSelect = event.target.closest("[data-finding-type]");
  if (checkbox)
    await updatePrivacyReview({
      overrides: privacyOverrides(checkbox.dataset.findingId, {
        active: checkbox.checked,
      }),
      manualFindings: state.pendingApproval.privacy.manualFindings,
    });
  else if (typeSelect)
    await updatePrivacyReview({
      overrides: privacyOverrides(typeSelect.dataset.findingType, {
        type: typeSelect.value,
      }),
      manualFindings: state.pendingApproval.privacy.manualFindings,
    });
});
$("#paint-selection").addEventListener("click", async () => {
  if (!state.pendingApproval) return;
  const source = $("#shield-source");
  const selected = source.value
    .slice(source.selectionStart, source.selectionEnd)
    .trim();
  const value = selected || $("#paint-value").value.trim();
  if (value.length < 2) {
    $("#paint-status").textContent =
      "Select the exact private text you want to protect first.";
    source.focus();
    return;
  }
  const manualFindings = [
    ...(state.pendingApproval.privacy.manualFindings || []),
    { value, type: $("#paint-type").value },
  ];
  const updated = await updatePrivacyReview({
    overrides: privacyOverrides(),
    manualFindings,
  });
  if (updated) $("#paint-status").textContent = "Check the updated outbound text to confirm the selected value is masked.";
});
$("#shield-source").addEventListener("select", (event) => {
  const source = event.currentTarget;
  const selected = source.value
    .slice(source.selectionStart, source.selectionEnd)
    .trim();
  if (selected) $("#paint-value").value = selected;
});
$("#keep-local").addEventListener("click", () => {
  $("#approval-dialog").close();
  $("#model").value = "auto";
  showToolState();
  previewRoute();
});
$("#edit-protected-request").addEventListener("click", () => {
  $("#approval-dialog").close();
  $("#message").focus();
});
$("#approval-dialog").addEventListener("cancel", (event) => {
  if (state.pendingApproval?.sending) event.preventDefault();
});
$("#approval-dialog").addEventListener("close", () => {
  if (!$("#approval-dialog").open) state.pendingApproval = null;
});
$("#shield-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const pending = state.pendingApproval;
  const button = $("#approve-send");
  if (!pending || button.disabled) return;
  pending.sending = true;
  updateApprovalControls();
  button.textContent = "Sending protected text…";
  try {
    const result = await api("/api/frontier/execute", {
      method: "POST",
      body: JSON.stringify({
        reviewId: pending.privacy.id,
        approvalId: pending.privacy.outbound.approvalId,
        provider: $("#frontier-provider").value,
        model: $("#frontier-model").value,
        approved: true,
      }),
    });
    $("#approval-dialog").close();
    addProtectedUserMessage(
      result.privacy.protectedRequest,
      $("#message").value.trim(),
      "Protected by Lean Desk",
      result.userMessageId,
      result.attachments || [],
    );
    addRestoredMessage(
      result.privacy.protectedAnswer,
      result.answer,
      `${result.decision.nickname} · ${result.decision.providerLabel} · identities restored locally`,
      result.assistantMessageId,
      result.privacy,
    );
    state.conversationId = result.conversationId;
    showPrivacyLedgerStatus(result.privacyLedger);
    state.pendingApproval = null;
    $("#message").value = "";
    updateComposerRows();
    state.attachments = [];
    renderAttachmentTray();
    await loadHistory();
  } catch (error) {
    showReviewStatus(error.message);
    $("#confirm-send").checked = false;
  } finally {
    pending.sending = false;
    updateApprovalControls();
    button.textContent = "Approve protected request";
  }
});

$("#message").addEventListener("input", () => {
  updateComposerRows();
  scheduleRoutePreview();
});
$("#message").addEventListener("keydown", (event) => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey))
    $("#composer").requestSubmit();
});
for (const control of [$("#model"), webSearchControl, deepReadControl]) {
  control.addEventListener("change", () => {
    showToolState();
    previewRoute();
  });
}
function previewAppearance() {
  updateBrandPresentation($("#setting-appearance").value, $("#setting-theme").value);
}
$("#setting-appearance").addEventListener("change", previewAppearance);
$("#setting-theme").addEventListener("change", previewAppearance);
$("#settings-dialog").addEventListener("close", () => {
  updateBrandPresentation(state.config?.appearance, state.config?.theme);
});
$('#settings-dialog button[value="cancel"]').addEventListener(
  "click",
  (event) => {
    event.preventDefault();
    $("#settings-dialog").close();
  },
);
$("#new-chat").addEventListener("click", newConversation);
$("#settings-button").addEventListener("click", openSettings);
$("#check-privacy-detector").addEventListener("click", async event => {
  const button = event.currentTarget;
  const status = $("#privacy-detector-status");
  button.disabled = true;
  status.textContent = "Checking the local scanner with fictional text…";
  try {
    const result = await api("/api/privacy/detector");
    status.textContent = result.ready
      ? `${result.engine} is ready · ${result.model}`
      : result.detail;
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
$("#refresh-routing-log").addEventListener("click", loadRoutingLog);
$("#reset-conversation-route").addEventListener("click", async () => {
  if (!state.conversationId) return;
  await api(`/api/conversations/${state.conversationId}/routing`, {
    method: "DELETE",
  });
  $("#save-status").textContent =
    "This chat will choose the lightest capable model again.";
  previewRoute();
});
$("#notes-button").addEventListener("click", openNotes);
$("#collections-button").addEventListener("click", openCollections);
resourceButton.addEventListener("click", openResources);
$("#refresh-models").addEventListener("click", refreshModels);
document.addEventListener("lean-desk-connections-changed", () => {
  Promise.all([refreshModels(), loadWorkspaceConfig()]).catch(() => {});
});
$("#settings-refresh-frontier").addEventListener("click", () =>
  loadFrontierRegistry().catch((error) => {
    $("#frontier-registry").textContent = error.message;
  }),
);
$("#starters").addEventListener("click", (event) => {
  const starter = event.target.closest("[data-starter]")?.dataset.starter;
  if (!starter) return;
  const prompts = {
    summarize:
      "Summarize the attached document and identify its important decisions.",
    mask:
      "Anonymize sensitive data in this text: Mary Johnson can be reached at mary@example.com.",
    draft:
      "Draft a short, professional email about ",
  };
  $("#message").value = prompts[starter];
  updateComposerRows();
  $("#message").focus();
  $("#message").setSelectionRange($("#message").value.length, $("#message").value.length);
  previewRoute();
});

await Promise.all([refreshModels(), loadHistory(), loadWorkspaceConfig()]);
