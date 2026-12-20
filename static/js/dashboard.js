const fileInput = document.getElementById("file-input");
const uploadZone = document.getElementById("upload-zone");
const uploadStatus = document.getElementById("upload-status");
const documentList = document.getElementById("document-list");
const documentCount = document.getElementById("document-count");
const conversationList = document.getElementById("conversation-list");
const chatForm = document.getElementById("chat-form");
const questionInput = document.getElementById("question-input");
const sendButton = document.getElementById("send-button");
const chatArea = document.getElementById("chat-area");
const topK = document.getElementById("top-k");
const serviceLabel = document.getElementById("service-label");
const serviceDot = document.getElementById("service-dot");
const activeTitle = document.getElementById("active-title");
const welcomeState = document.getElementById("welcome-state");
const welcomeHint = document.getElementById("welcome-hint");
const newChatButton = document.getElementById("new-chat-button");

let activeConversationId = null;
let busy = false;

const workspace = document.getElementById("workspace");
const narrow = matchMedia("(max-width:1000px)");
const all = document.getElementById("all");
const scope = document.getElementById("scope");
const theme = document.getElementById("theme");
const preview = document.getElementById("preview");
const excluded = new Set();
let ready = [];
let returnFocus;

function closeDrawer() {
  workspace.classList.remove("open-library", "open-history");
  document.querySelectorAll("aside, main").forEach(panel => panel.inert = false);
  returnFocus?.focus();
  returnFocus = null;
}

function openPanel(id) {
  if (!narrow.matches) {
    workspace.classList.remove("hide-" + id);
    return;
  }
  if (!workspace.classList.contains("open-" + id)) returnFocus = document.activeElement;
  workspace.classList.add("open-" + id);
  document.querySelectorAll("aside, main").forEach(panel => panel.inert = panel.id !== id);
  document.querySelector("#" + id + " .icon").focus();
}

document.querySelectorAll("[data-toggle]").forEach(button => {
  button.onclick = () => {
    const id = button.dataset.toggle;
    if (narrow.matches) {
      if (button.closest("aside")) closeDrawer();
      else openPanel(id);
    } else {
      workspace.classList.toggle("hide-" + id);
      const parent = workspace.classList.contains("hide-" + id) ? "header" : "#" + id;
      document.querySelector(parent + ' [data-toggle="' + id + '"]').focus();
    }
  };
});
document.getElementById("scrim").onclick = closeDrawer;
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !preview.open) closeDrawer();
});
narrow.addEventListener("change", closeDrawer);
scope.onclick = () => {
  openPanel("library");
  if (!ready.length) fileInput.click();
  else if (!narrow.matches) all.focus();
};
document.getElementById("attach").onclick = () => fileInput.click();

function setTheme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  theme.querySelector("use").setAttribute("href", dark ? "#sun" : "#moon");
  theme.title = dark ? "Use light mode" : "Use dark mode";
}
try { setTheme(localStorage.getItem("folio-theme") === "dark"); } catch {}
theme.onclick = () => {
  const dark = !document.documentElement.classList.contains("dark");
  setTheme(dark);
  try { localStorage.setItem("folio-theme", dark ? "dark" : "light"); } catch {}
};

function updateScope() {
  const count = ready.filter(id => !excluded.has(id)).length;
  all.checked = count > 0 && count === ready.length;
  all.disabled = !ready.length;
  all.indeterminate = count > 0 && !all.checked;
  scope.textContent = !ready.length ? "Add sources" : count + (count === 1 ? " source" : " sources");
  welcomeHint.textContent = !ready.length ? "Add a document to start asking questions." :
    !count ? "Select at least one source to begin." : "Ask a question or try one of these prompts.";
}
all.onchange = () => {
  ready.forEach(id => all.checked ? excluded.delete(id) : excluded.add(id));
  documentList.querySelectorAll("input:enabled").forEach(input => input.checked = all.checked);
  updateScope();
};

async function showPassage(source) {
  const text = document.getElementById("passage-text");
  document.getElementById("passage-label").textContent = "Passage " + (source.chunk + 1);
  document.getElementById("passage-name").textContent = source.name;
  text.textContent = "Opening passage…";
  preview.showModal();
  const key = source.document_id + "/" + source.chunk;
  preview.dataset.key = key;
  try {
    const data = await api("/api/documents/" + encodeURIComponent(source.document_id) +
      "/passages/" + encodeURIComponent(source.chunk) + "/");
    if (preview.dataset.key === key) text.textContent = data.text;
  } catch {
    if (preview.dataset.key === key) text.textContent = "This passage is unavailable. The document may have been removed.";
  }
}

// Only create text nodes and known tags, including for untrusted model output.
function formatAnswer(container, content) {
  for (const token of content.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g)) {
    const bold = token.startsWith("**") && token.endsWith("**") && token.length > 4;
    const code = token.startsWith("`") && token.endsWith("`") && token.length > 2;
    if (!bold && !code) container.append(token);
    else {
      const el = document.createElement(bold ? "strong" : "code");
      el.textContent = bold ? token.slice(2, -2) : token.slice(1, -1);
      container.append(el);
    }
  }
}

function cookieValue(name) {
  const row = document.cookie.split(";").map(part => part.trim()).find(part => part.startsWith(`${name}=`));
  return row ? decodeURIComponent(row.split("=").slice(1).join("=")) : "";
}

async function api(url, options = {}) {
  const headers = new Headers(options.headers || {});
  const method = (options.method || "GET").toUpperCase();
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    headers.set("X-CSRFToken", cookieValue("csrftoken"));
  }
  const response = await fetch(url, { ...options, headers, credentials: "same-origin" });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) {
    window.location.href = "/accounts/login/";
    throw new Error("Your session has expired. Sign in again.");
  }
  if (!response.ok) throw new Error(data.error || data.errors?.join(" · ") || data.detail || `Request failed (${response.status})`);
  return data;
}

function clearChat() {
  chatArea.innerHTML = "";
  welcomeState.hidden = false;
  chatArea.append(welcomeState);
}

function addMessage(role, content, sources = []) {
  welcomeState.hidden = true;
  const row = document.createElement("article");
  row.className = `message-row ${role}`;
  const avatar = document.createElement("div");
  avatar.className = "message-avatar";
  avatar.textContent = role === "user" ? "Y" : "f.";
  const body = document.createElement("div");
  body.className = "message-body";
  const meta = document.createElement("div");
  meta.className = "message-meta";
  const author = document.createElement("strong");
  author.textContent = role === "user" ? "You" : "Folio";
  meta.append(author);
  const bubble = document.createElement("div");
  bubble.className = "message-content";
  if (role === "assistant") formatAnswer(bubble, content);
  else bubble.textContent = content;
  body.append(meta, bubble);

  if (sources.length) {
    const sourceRow = document.createElement("div");
    sourceRow.className = "message-sources";
    sources.forEach(source => {
      const chip = document.createElement(source.document_id ? "button" : "span");
      if (source.document_id) chip.onclick = () => showPassage(source);
      chip.className = "source-chip";
      chip.textContent = `[${source.tag || "S"}] ${source.name} · passage ${Number(source.chunk || 0) + 1}`;
      chip.title = chip.textContent;
      sourceRow.append(chip);
    });
    body.append(sourceRow);
  }
  if (role === "assistant") {
    const copy = document.createElement("button");
    copy.className = "copy";
    copy.textContent = "Copy answer";
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(content);
        copy.textContent = "Copied";
      } catch {
        copy.textContent = "Copy unavailable";
      }
      setTimeout(() => copy.textContent = "Copy answer", 1800);
    };
    body.append(copy);
  }
  row.append(avatar, body);
  chatArea.append(row);
  chatArea.scrollTop = chatArea.scrollHeight;
  return row;
}

function showTyping() {
  welcomeState.hidden = true;
  const row = document.createElement("div");
  row.className = "typing-row";
  row.innerHTML = '<span class="typing-dots"><i></i><i></i><i></i></span><span>Reading the relevant passages...</span>';
  chatArea.append(row);
  chatArea.scrollTop = chatArea.scrollHeight;
  return row;
}

async function refreshDocuments() {
  try {
    const data = await api("/api/documents/");
    documentCount.textContent = data.documents.length;
    documentList.innerHTML = "";
    ready = data.documents.filter(doc => doc.status === "ready").map(doc => doc.id);
    updateScope();
    if (!data.documents.length) {
      documentList.innerHTML = '<div class="side-empty">Your documents will appear here. Select the ones you want Folio to search.</div>';
    }
    data.documents.forEach(doc => {
      const row = document.createElement("div");
      row.className = "document-row";
      const icon = document.createElement("input");
      icon.type = "checkbox";
      icon.setAttribute("aria-label", doc.name);
      icon.disabled = doc.status !== "ready";
      icon.checked = !icon.disabled && !excluded.has(doc.id);
      icon.onchange = () => {
        if (icon.checked) excluded.delete(doc.id);
        else excluded.add(doc.id);
        updateScope();
      };
      const details = document.createElement("span");
      details.className = "document-details";
      const name = document.createElement("strong");
      name.textContent = doc.name;
      name.title = doc.name;
      const meta = document.createElement("small");
      meta.textContent = doc.status === "ready" ? `${doc.chunks} passages` : doc.status === "failed" ? (doc.error || "Could not index") : "Processing";
      details.append(name, meta);
      const remove = document.createElement("button");
      remove.className = "remove-document";
      remove.type = "button";
      remove.textContent = "×";
      remove.title = `Remove ${doc.name}`;
      remove.addEventListener("click", async () => {
        if (!window.confirm(`Remove “${doc.name}” from your library?`)) return;
        remove.disabled = true;
        try {
          await api(`/api/documents/${encodeURIComponent(doc.id)}/`, { method: "DELETE" });
          await refreshDocuments();
          checkHealth();
        } catch (error) {
          uploadStatus.textContent = error.message;
          remove.disabled = false;
        }
      });
      row.append(icon, details, remove);
      documentList.append(row);
    });
  } catch (error) {
    documentList.innerHTML = '<div class="side-empty">Could not load your library.</div>';
  }
}

async function refreshConversations(selectId = null) {
  const data = await api("/api/conversations/");
  conversationList.innerHTML = "";
  if (!data.conversations.length) {
    conversationList.innerHTML = '<div class="side-empty">Your conversations will appear here.</div>';
    return data.conversations;
  }
  data.conversations.forEach(item => {
    const entry = document.createElement("div");
    entry.className = "conversation-entry";
    const button = document.createElement("button");
    button.type = "button";
    button.className = `conversation-item${item.id === (selectId || activeConversationId) ? " active" : ""}`;
    const icon = document.createElement("span");
    icon.className = "conversation-icon";
    icon.textContent = "↳";
    const title = document.createElement("span");
    title.className = "conversation-title";
    title.textContent = item.title;
    button.append(icon, title);
    button.onclick = () => { closeDrawer(); loadConversation(item.id); };
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-conversation";
    remove.textContent = "×";
    remove.title = "Delete conversation";
    remove.addEventListener("click", async event => {
      event.stopPropagation();
      if (busy) return;
      if (!window.confirm(`Delete “${item.title}” and its messages?`)) return;
      try {
        await api(`/api/conversations/${encodeURIComponent(item.id)}/`, { method: "DELETE" });
        const remaining = await refreshConversations();
        if (activeConversationId === item.id) {
          activeConversationId = null;
          if (remaining.length) await loadConversation(remaining[0].id);
          else await createConversation();
        }
      } catch (error) {
        uploadStatus.textContent = error.message;
      }
    });
    entry.append(button, remove);
    conversationList.append(entry);
  });
  return data.conversations;
}

async function createConversation() {
  closeDrawer();
  activeConversationId = null;
  activeTitle.textContent = "New conversation";
  clearChat();
  questionInput.value = "";
  questionInput.focus();
  await refreshConversations();
}

async function loadConversation(id) {
  if (busy) return;
  try {
    const data = await api(`/api/conversations/${encodeURIComponent(id)}/`);
    activeConversationId = data.id;
    activeTitle.textContent = data.title;
    clearChat();
    if (!data.messages.length) {
      welcomeState.hidden = false;
    } else {
      welcomeState.hidden = true;
      data.messages.forEach(message => addMessage(message.role, message.content, message.sources || []));
    }
    await refreshConversations(activeConversationId);
  } catch (error) {
    uploadStatus.textContent = error.message;
  }
}

async function uploadFiles(files) {
  const selected = Array.from(files || []);
  if (!selected.length) return;
  openPanel("library");
  const body = new FormData();
  selected.forEach(file => body.append("files", file));
  uploadStatus.textContent = `Adding ${selected.length} file${selected.length === 1 ? "" : "s"}...`;
  uploadZone.classList.add("uploading");
  try {
    const result = await api("/api/upload/", { method: "POST", body });
    const lines = (result.indexed || []).map(item => `${item.name} added (${item.chunks} passages)`);
    (result.errors || []).forEach(error => lines.push(error));
    uploadStatus.textContent = lines.join(" · ") || "Upload complete.";
    await refreshDocuments();
    await checkHealth();
  } catch (error) {
    uploadStatus.textContent = error.message;
  } finally {
    uploadZone.classList.remove("uploading");
    fileInput.value = "";
  }
}

fileInput.addEventListener("change", event => uploadFiles(event.target.files));
["dragenter", "dragover"].forEach(name => uploadZone.addEventListener(name, event => {
  event.preventDefault();
  uploadZone.classList.add("drag-over");
}));
["dragleave", "drop"].forEach(name => uploadZone.addEventListener(name, event => {
  event.preventDefault();
  uploadZone.classList.remove("drag-over");
}));
uploadZone.addEventListener("drop", event => uploadFiles(event.dataTransfer.files));

chatForm.addEventListener("submit", async event => {
  event.preventDefault();
  const question = questionInput.value.trim();
  if (!question || busy) return;
  const documentIds = ready.filter(id => !excluded.has(id));
  if (!documentIds.length) {
    openPanel("library");
    uploadStatus.textContent = "Add or select a source before sending.";
    return;
  }
  busy = true;
  sendButton.disabled = true;
  questionInput.disabled = true;
  addMessage("user", question);
  questionInput.value = "";
  questionInput.style.height = "auto";
  const typing = showTyping();
  try {
    const result = await api("/api/chat/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        conversation_id: activeConversationId,
        question,
        top_k: Number(topK.value),
        document_ids: documentIds,
      }),
    });
    typing.remove();
    addMessage("assistant", result.answer, result.sources || []);
    activeConversationId = result.conversation_id;
    activeTitle.textContent = result.title;
    await refreshConversations(activeConversationId);
  } catch (error) {
    typing.remove();
    addMessage("assistant", error.message);
    questionInput.value = question;
  } finally {
    busy = false;
    sendButton.disabled = false;
    questionInput.disabled = false;
    questionInput.focus();
  }
});

questionInput.addEventListener("input", () => {
  questionInput.style.height = "auto";
  questionInput.style.height = `${Math.min(questionInput.scrollHeight, 150)}px`;
});
questionInput.addEventListener("keydown", event => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    chatForm.requestSubmit();
  }
});

document.querySelectorAll(".prompt-card").forEach(button => {
  button.addEventListener("click", () => {
    questionInput.value = button.dataset.prompt || "";
    questionInput.focus();
    questionInput.dispatchEvent(new Event("input"));
  });
});

newChatButton.addEventListener("click", async () => {
  if (busy) return;
  try {
    await createConversation();
  } catch (error) {
    uploadStatus.textContent = error.message;
  }
});

async function checkHealth() {
  try {
    const data = await api("/api/health/");
    serviceDot.classList.add("connected");
    serviceLabel.textContent = `${data.model} configured`;
  } catch (error) {
    serviceDot.classList.remove("connected");
    serviceLabel.textContent = "Workspace needs attention";
  }
}

async function initialize() {
  await Promise.all([refreshDocuments(), checkHealth()]);
  try {
    const conversations = await refreshConversations();
    if (conversations.length) {
      await loadConversation(conversations[0].id);
    }
  } catch (error) {
    uploadStatus.textContent = error.message;
  }
}

initialize();
