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
const toolsButton = document.getElementById("chat-tools");
const optionsDialog = document.getElementById("options");
const titleInput = document.getElementById("chat-title");
const toolsError = document.getElementById("tools-error");

toolsButton.onclick = () => {
  toolsError.textContent = "";
  titleInput.value = activeTitle.textContent;
  optionsDialog.showModal();
  titleInput.select();
};
document.getElementById("close-tools").onclick = () => optionsDialog.close();
document.getElementById("rename-form").onsubmit = async event => {
  event.preventDefault();
  const id = activeConversationId;
  try {
    const data = await api("/api/conversations/" + id + "/", {
      method: "PATCH",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({title: titleInput.value.trim()}),
    });
    if (activeConversationId !== id) return;
    activeTitle.textContent = data.title;
    await refreshConversations(id);
    optionsDialog.close();
  } catch (error) {
    toolsError.textContent = error.message;
  }
};

// Keep uploaded names and model text literal in third-party Markdown viewers.
function exportText(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/[\[\]\\]/g, "\\$&");
}

document.getElementById("export-chat").onclick = async () => {
  try {
    const chat = await api("/api/conversations/" + activeConversationId + "/");
    const lines = ["# " + exportText(chat.title)];
    for (const message of chat.messages) {
      lines.push("", message.role === "user" ? "## You" : "## Folio", "", exportText(message.content));
      if (message.sources.length) {
        lines.push("", "### Retrieved passages", "");
        for (const source of message.sources) {
          lines.push("- " + exportText("[" + source.tag + "] " + source.name + " · passage " + (source.chunk + 1)));
        }
      }
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([lines.join("\n") + "\n"], {type:"text/markdown;charset=utf-8"}));
    link.download = "Folio-" + chat.title.replace(/[^a-z0-9_-]+/gi, "-").slice(0, 65) + ".md";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    optionsDialog.close();
  } catch (error) {
    toolsError.textContent = error.message;
  }
};

function offerRetry(row, id) {
  chatArea.querySelector(".regenerate")?.remove();
  if (!id) return;
  const button = document.createElement("button");
  button.className = "regenerate";
  button.textContent = "Regenerate";
  button.onclick = () => {
    if (!busy && window.confirm("Replace this answer using the currently selected sources?")) {
      sendQuestion({row, id});
    }
  };
  row.querySelector(".message-body").append(button);
}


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
  preview.scrollTop = 0;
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

// Parse a small Markdown subset without injecting model-generated HTML.
function formatAnswer(container, content, sources) {
  function inline(parent, value, nested = false) {
    const parts = value.split(/(\x60[^\x60\n]+\x60|\*\*[^*\n]+\*\*|\[S\d+\])/g);
    for (const part of parts) {
      const source = sources.find(item => item.document_id && part === "[" + item.tag + "]");
      if (source) {
        const link = document.createElement("button");
        link.className = "inline-source";
        link.textContent = part;
        link.title = source.name + " · passage " + (source.chunk + 1);
        link.onclick = () => showPassage(source);
        parent.append(link);
      } else if (/^\x60[^\x60]+\x60$/.test(part)) {
        const code = document.createElement("code");
        code.textContent = part.slice(1, -1);
        parent.append(code);
      } else if (!nested && /^\*\*[^*]+\*\*$/.test(part)) {
        const bold = document.createElement("strong");
        inline(bold, part.slice(2, -2), true);
        parent.append(bold);
      } else parent.append(part);
    }
  }

  const lines = content.replace(/\r/g, "").split("\n");
  const cells = line => line.trim().replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());
  let list;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const item = line.match(/^([-*+]|\d+[.)])\s+(.+)/);
    if (item) {
      const tag = /^\d/.test(item[1]) ? "ol" : "ul";
      if (list?.localName !== tag) {
        list = document.createElement(tag);
        container.append(list);
      }
      inline(list.appendChild(document.createElement("li")), item[2]);
      continue;
    }
    list = null;
    if (!line) continue;
    if (/^\x60{3}/.test(line)) {
      const block = [];
      while (++i < lines.length && !/^\s*\x60{3}/.test(lines[i])) block.push(lines[i]);
      const pre = document.createElement("pre");
      pre.textContent = block.join("\n");
      container.append(pre);
    } else if (line.includes("|") && lines[i+1]?.includes("|") &&
               cells(lines[i+1]).every(cell => /^:?-{3,}:?$/.test(cell))) {
      const wrap = document.createElement("div");
      wrap.className = "table-wrap";
      const table = wrap.appendChild(document.createElement("table"));
      const row = (value, tag) => {
        const tr = table.insertRow();
        cells(value).forEach(cell => inline(tr.appendChild(document.createElement(tag)), cell));
      };
      row(line, "th");
      i++;
      while (lines[i+1]?.includes("|")) row(lines[++i], "td");
      container.append(wrap);
    } else {
      const heading = line.match(/^#{1,6}\s+(.+)/);
      inline(container.appendChild(document.createElement(heading ? "h3" : "p")), heading ? heading[1] : line);
    }
  }
}

async function streamChat(payload, signal, output) {
  const response = await fetch("/api/chat/", {
    method: "POST", signal, credentials: "same-origin",
    headers: {"Content-Type": "application/json", "X-CSRFToken": cookieValue("csrftoken")},
    body: JSON.stringify({...payload, stream: true}),
  });
  if (response.status === 401) window.location.assign("/accounts/login/");
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "Request failed (" + response.status + ")");
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  const text = document.createTextNode("");
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) throw new Error("The connection closed before the answer finished.");
      const lines = (pending + value).split("\n");
      pending = lines.pop();
      for (const line of lines) {
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.error) throw new Error(event.error);
        if (event.done) return event;
        if (event.token) {
          const follow = chatArea.scrollHeight - chatArea.scrollTop - chatArea.clientHeight < 80;
          if (!text.parentNode) output.replaceChildren(text);
          text.appendData(event.token);
          if (follow) chatArea.scrollTop = chatArea.scrollHeight;
        }
      }
    }
  } finally {
    reader.releaseLock();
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
  if (role === "assistant") formatAnswer(bubble, content, sources);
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
  toolsButton.hidden = true;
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
    toolsButton.hidden = false;
    clearChat();
    if (!data.messages.length) {
      welcomeState.hidden = false;
    } else {
      welcomeState.hidden = true;
      data.messages.forEach((message, index) => {
        const row = addMessage(message.role, message.content, message.sources || []);
        if (index === data.messages.length - 1 && message.role === "assistant") offerRetry(row, message.id);
      });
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

chatForm.addEventListener("submit", event => {
  event.preventDefault();
  sendQuestion();
});

async function sendQuestion(retry = null) {
  const question = questionInput.value.trim();
  if ((!retry && !question) || busy) return;
  const documentIds = ready.filter(id => !excluded.has(id));
  if (!documentIds.length) {
    openPanel("library");
    uploadStatus.textContent = "Add or select a source before sending.";
    return;
  }
  busy = true;
  toolsButton.disabled = true;
  const controller = new AbortController();
  const stop = document.getElementById("stop-button");
  sendButton.hidden = true;
  stop.hidden = false;
  stop.onclick = () => controller.abort();
  questionInput.disabled = true;
  chatArea.querySelectorAll(".typing-row").forEach(row => row.remove());
  const questionRow = retry ? null : addMessage("user", question);
  if (!retry) {
    questionInput.value = "";
    questionInput.style.height = "auto";
  }
  const typing = showTyping();
  try {
    let result = await streamChat({
      conversation_id: activeConversationId, question: retry ? undefined : question,
      regenerate_id: retry?.id,
      top_k: Number(topK.value), document_ids: documentIds,
    }, controller.signal, typing);
    if (retry) {
      controller.signal.throwIfAborted();
      stop.hidden = true;
      result = await api("/api/conversations/" + activeConversationId + "/", {
        method: "PATCH", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({accept_retry: result.ticket}),
      });
    }
    typing.remove();
    retry?.row.remove();
    const row = addMessage("assistant", result.answer, result.sources || []);
    offerRetry(row, result.message_id);
    toolsButton.hidden = false;
    activeConversationId = result.conversation_id;
    activeTitle.textContent = result.title;
    refreshConversations(activeConversationId).catch(() => {
      uploadStatus.textContent = "Reload to refresh conversation history.";
    });
  } catch (error) {
    questionRow?.remove();
    typing.textContent = controller.signal.aborted ? "Stopped. Edit your question or send it again." : error.message;
    if (retry && controller.signal.aborted) typing.textContent = "Stopped. Your previous answer is still here.";
    if (!retry) questionInput.value = question;
    questionInput.dispatchEvent(new Event("input"));
  } finally {
    busy = false;
    toolsButton.disabled = false;
    stop.onclick = null;
    stop.hidden = true;
    sendButton.hidden = false;
    questionInput.disabled = false;
    questionInput.focus();
  }
}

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
