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
  if (!response.ok) throw new Error(data.error || data.detail || `Request failed (${response.status})`);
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
  const time = document.createElement("span");
  time.textContent = "";
  meta.append(author, time);
  const bubble = document.createElement("div");
  bubble.className = "message-content";
  bubble.textContent = content;
  body.append(meta, bubble);

  if (sources.length) {
    const sourceRow = document.createElement("div");
    sourceRow.className = "message-sources";
    const label = document.createElement("span");
    label.className = "source-label";
    label.textContent = "From your library";
    sourceRow.append(label);
    sources.forEach(source => {
      const chip = document.createElement("span");
      chip.className = "source-chip";
      chip.textContent = `[${source.tag || "S"}] ${source.name} · passage ${Number(source.chunk || 0) + 1}`;
      chip.title = chip.textContent;
      sourceRow.append(chip);
    });
    body.append(sourceRow);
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
    if (!data.documents.length) {
      documentList.innerHTML = '<div class="side-empty">No documents added yet.</div>';
      welcomeHint.textContent = "Start by adding a document in your library.";
      return;
    }
    const readyCount = data.documents.filter(doc => doc.status === "ready").length;
    welcomeHint.textContent = `${readyCount} document${readyCount === 1 ? "" : "s"} ready. Ask something specific, or start with one of the prompts above.`;

    data.documents.forEach(doc => {
      const row = document.createElement("div");
      row.className = "document-row";
      const icon = document.createElement("span");
      icon.className = "file-icon";
      icon.textContent = doc.name.split(".").pop().slice(0, 3).toUpperCase();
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
    button.addEventListener("click", () => loadConversation(item.id));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-conversation";
    remove.textContent = "×";
    remove.title = "Delete conversation";
    remove.addEventListener("click", async event => {
      event.stopPropagation();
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
  const data = await api("/api/conversations/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  activeConversationId = data.id;
  activeTitle.textContent = data.title;
  clearChat();
  questionInput.focus();
  await refreshConversations(activeConversationId);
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
  if (!activeConversationId) await createConversation();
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
    serviceLabel.textContent = `Workspace ready · ${data.model} configured`;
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
    } else {
      await createConversation();
    }
  } catch (error) {
    uploadStatus.textContent = error.message;
  }
}

initialize();
