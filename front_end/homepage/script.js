"use strict";
const API_BASE = "https://thus-flow-photography-quickly.trycloudflare.com".trim().replace(/\/+$/, "");
const LOGIN_URL = "http://127.0.0.1:5001/front_end/login/login.html";
const ERROR_COLOR = "#c0392b";
const OFFLINE_MESSAGE = "Cannot reach the server or your session has expired. Check API_BASE and log in again.";
const MAX_TOTAL_MB = 50;
const MAX_TOTAL_BYTES = MAX_TOTAL_MB * 1024 * 1024;
const PAGE_TITLES = {
  dashboard: "Dashboard", instagram: "Instagram", whatsapp: "Whatsapp", gmail: "Gmail", youtube: "Youtube", pinterest: "Pinterest", x: "X", threads: "Threads", post: "Post", campaign: "Campaign", settings: "Settings", complaint: "Issue",
};
const SETTINGS_CATEGORIES = [
  { key: "threads", label: "Threads" }, { key: "pinterest", label: "Pinterest" }, { key: "x", label: "X" }, { key: "youtube", label: "Youtube" }, { key: "instagram", label: "Instagram" }, { key: "whatsapp", label: "WhatsApp" }, { key: "gmail", label: "Gmail" }, { key: "drive", label: "Drive" },
];
const ACCOUNT_KEYS = SETTINGS_CATEGORIES.map((c) => c.key);
const POST_TYPES = {
  instagram: [
    { value: "video", label: "Video" },   { value: "photo", label: "Photo" },   { value: "carousel", label: "Carousel" },   { value: "story", label: "Story" },   { value: "reel", label: "Reel" }, ], youtube: [{ value: "short", label: "Short" }], x: [
    { value: "text", label: "Text Post" },   { value: "photo", label: "Photo" },   { value: "video", label: "Video" }, ], pinterest: [
    { value: "image", label: "Image Pin" },   { value: "video", label: "Video Pin" },   { value: "carousel", label: "Carousel Pin" }, ], threads: [
    { value: "text", label: "Text Post" },   { value: "image", label: "Image Post" },   { value: "video", label: "Video Post" },   { value: "carousel", label: "Carousel" }, ],
};
const PLATFORMS = {
  instagram: { label: "Instagram", containerId: "hello_insta", endpoint: "/instagram/posts/", kind: "posts", cardClass: "insta-card" }, gmail: { label: "Gmail", containerId: "hello_gmail", endpoint: "/gmail/messages/", kind: "messages", cardClass: "gmail-card", toField: "from" }, whatsapp: { label: "WhatsApp", containerId: "hello_whatsapp", endpoint: "/whatsapp/sent/", kind: "messages", cardClass: "whatsapp-card", toField: "from" }, x: { label: "X", containerId: "hello_x", endpoint: "/x/posts/", kind: "posts", cardClass: "x-card" }, pinterest: { label: "Pinterest", containerId: "hello_pinterest", endpoint: "/pinterest/pins/", kind: "posts", cardClass: "pinterest-card" }, youtube: { label: "YouTube", containerId: "hello_youtube", endpoint: "/youtube/shorts/", kind: "posts", cardClass: "youtube-card" }, threads: { label: "Threads", containerId: "hello_threads", endpoint: "/threads/posts/", kind: "posts", cardClass: "threads-card" },
};
const LIST_VIEWS = {
  posts: {
    listKey: "posts",   loadingText: "Loading posts…",   emptyText: "No posts found.",   build: (item, cfg) => buildSocialCard(item, cfg), }, messages: {
    listKey: "messages",   loadingText: "Loading messages…",   emptyText: "No sent messages found.",   build: (item, cfg) => buildMessageCard(item, cfg), },
};
/* ───────────── Helpers ───────────── */
const $ = (id) => document.getElementById(id);
const fieldValue = (id) => $(id)?.value.trim() ?? "";
const splitList = (raw) => (raw ? raw.split(",").map((s) => s.trim()).filter(Boolean) : []);
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function showError(container, message) {
  const p = el("p", "", message);
  p.style.color = ERROR_COLOR;
  container.replaceChildren(p);
}
const accountId = (a) => (a && typeof a === "object" ? (a.account_id ?? a.id) : a);
const accountLabel = (a) => (a && typeof a === "object" ? (a.username || a.name || a.id || a.account_id) : a);
const requestId = () =>
  crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
function getSavedUsernames(key) {
  try {
    const list = JSON.parse(localStorage.getItem(`${key}_account`));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  } 
}
function getAccountId(key, username) {
  return username ? localStorage.getItem(`${key}_${username}`) : null;
}
/**
 * Fills every <select class="account-select" data-platform="..."> with the
 * saved accounts of that platform. Option text = username, option value = account_id.
 */
function populateAccountSelects() {
  document.querySelectorAll(".account-select").forEach((select) => {
    const platform = select.dataset.platform;
    if (!platform) return;
    const previous = select.value; // keep the user's choice across refreshes
    const usernames = getSavedUsernames(platform);
    if (!usernames.length) {
      const empty = el("option", "", "No account connected");
      empty.value = "";
      select.replaceChildren(empty);
      return;
    }
    select.replaceChildren(
      ...usernames.map((username) => {
        const option = el("option", "", username);
        option.value = getAccountId(platform, username) ?? "";
        return option;
      })
    );
    if ([...select.options].some((o) => o.value === previous)) select.value = previous;
  });
}
function removeSavedPlatform(key) {
  getSavedUsernames(key).forEach((u) => localStorage.removeItem(`${key}_${u}`));
  localStorage.removeItem(`${key}_account`);
}
function clearSavedAccounts() {
  ACCOUNT_KEYS.forEach(removeSavedPlatform);
}
function redirectToLogin() {
  window.location.href = LOGIN_URL;
  return false;
}
let accountsReady = Promise.resolve();
let refreshPromise = null;
async function apiPost(path, payload = {}, { query, ensure = true } = {}) {
  if (ensure && !(await ensureAuthToken())) return null;
  const headers = { "Request-ID": requestId() };
  let body;
  if (payload instanceof FormData) {
    body = payload;
  } else {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(payload);
  }
  const qs = query ? `?${new URLSearchParams(query)}` : "";
  return fetch(`${API_BASE}${path}${qs}`, { method: "POST", credentials: "include", headers, body });
}
function ensureAuthToken() {
  refreshPromise ??= (async () => {
    try {
      const res = await apiPost("/check", {}, { ensure: false });
      if (res.ok) return true;
      console.error("Refresh failed:", res.status);
    } catch (err) {
      console.error("Refresh request failed (network or CORS):", err);
    }
    return redirectToLogin();
  })().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}
async function postVerify() {
  try {
    const res = await apiPost("/vrify");
    if (!res) return null;
    if (res.status === 401) {
      redirectToLogin();
      return null;
    }
    if (!res.ok) {
      console.error("/vrify failed:", res.status);
      return null;
    }
    return await res.json();
  } catch (err) {
    console.error("Network error calling /vrify:", err);
    return null;
  }
}
function syncAccountIdsToStorage(data) {
  ACCOUNT_KEYS.forEach((key) => {
    removeSavedPlatform(key); // drop stale username keys first
    const usernames = [];
    (Array.isArray(data[key]) ? data[key] : []).forEach((acct) => {
      const id = accountId(acct);
      if (id == null) return;
      const username = String(accountLabel(acct));
      localStorage.setItem(`${key}_${username}`, String(id));
      usernames.push(username);
    });
    if (usernames.length) {
      localStorage.setItem(`${key}_account`, JSON.stringify([...new Set(usernames)]));
    }
  });
}
async function fetchAccounts() {
  const json = await postVerify();
  if (!json?.data) return {}; // keep saved accounts if the request failed
  syncAccountIdsToStorage(json.data);
  populateAccountSelects(); // refresh every dropdown (feeds, post, campaign)
  return json.data;
}
/* ───────────── Connect buttons ───────────── */
async function loginRequest(loginRoute, label = "Account") {
  try {
    const res = await apiPost(loginRoute);
    if (!res) {
      alert(OFFLINE_MESSAGE);
      return;
    }
    if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
    const isJson = (res.headers.get("content-type") || "").includes("application/json");
    const data = isJson ? await res.json() : null;
    const url = data?.redirect_url || data?.auth_url || data?.url;
    if (url) {
      window.location.href = url;
      return;
    }
    console.log(data ?? (await res.text()));
  } catch (err) {
    console.error(`${label} login error:`, err);
    alert(`${label} login failed: ${err.message}`);
  }
}
function buildConnectButton({ label, loginRoute, text, extraClass = "" }) {
  const button = el("button", `connect-btn ${extraClass}`.trim(), text);
  button.type = "button";
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await loginRequest(loginRoute, label);
    } finally {
      button.disabled = false;
    }
  });
  return button;
}
function buildConnectBox(label, loginRoute) {
  const box = el("div", "ig-connect-box");
  box.append(el("p", "", `No ${label} account connected`), buildConnectButton({ label, loginRoute, text: `Connect ${label}` }));
  return box;
}
/* ───────────── Cards ───────────── */
function buildSocialCard(post, { cardClass, onSaved } = {}) {
  const card = el("div", cardClass);
  const src = post.thumbnail_url || post.media_url;
  if (src) {
    const img = document.createElement("img");
    img.src = src;
    img.alt = post.caption ? post.caption.slice(0, 60) : "Post";
    img.loading = "lazy";
    card.appendChild(img);
  }
  const stats = el("div", "stats");
  [["♥", post.like_count], ["💬", post.comments_count]].forEach(([icon, count]) => {
    const stat = el("span");
    stat.append(el("span", "label", icon), ` ${count ?? 0}`);
    stats.appendChild(stat);
  });
  const body = el("div", "body");
  body.append(el("p", "caption", post.caption || ""), stats);
  const wf = el("div", "workflow");
  const hasWorkflow = () => !!(post.workflow && (post.workflow.comment || post.workflow.message));
  function renderView() {
    wf.replaceChildren();
    if (hasWorkflow()) {
      [["Comment", post.workflow.comment], ["Message", post.workflow.message]].forEach(([label, text]) => {
        if (!text) return;
        const row = el("p", "workflow-row");
        row.append(el("span", "label", `${label}: `), text);
        wf.appendChild(row);
      });
    }
    const btn = el("button", "workflow-btn", hasWorkflow() ? "Change workflow" : "Add workflow");
    btn.type = "button";
    btn.addEventListener("click", renderForm);
    wf.appendChild(btn);
  }
  function makeField(labelText, value) {
    const wrap = el("label", "workflow-field");
    const input = document.createElement("input");
    input.type = "text";
    input.maxLength = 200;
    input.placeholder = labelText;
    input.value = value || "";
    wrap.append(el("span", "label", labelText), input);
    return { wrap, input };
  }
  function renderForm() {
    wf.replaceChildren();
    const commentField = makeField("Comment", post.workflow?.comment);
    const messageField = makeField("Message", post.workflow?.message);
    const error = el("p", "workflow-error");
    const done = el("button", "workflow-btn", "Done");
    done.type = "button";
    const cancel = el("button", "workflow-btn secondary", "Cancel");
    cancel.type = "button";
    cancel.addEventListener("click", renderView);
    done.addEventListener("click", async () => {
      const comment = commentField.input.value.trim();
      const message = messageField.input.value.trim();
      if (!comment || !message) {
        error.textContent = "Both comment and message are required.";
        return;
      }
      done.disabled = cancel.disabled = true;
      done.textContent = "Saving...";
      error.textContent = "";
      try {
        const res = await apiPost("/add_workflow", { id: post.id, comment, message });
        if (!res) throw new Error("Please log in again.");
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.status) {
          throw new Error(data.reason || `Request failed (${res.status})`);
        }
        post.workflow = { comment, message };
        if (onSaved) onSaved(post);
        renderView();
      } catch (err) {
        error.textContent = err.message;
        done.disabled = cancel.disabled = false;
        done.textContent = "Done";
      }
    });
    const actions = el("div", "workflow-actions");
    actions.append(done, cancel);
    wf.append(commentField.wrap, messageField.wrap, error, actions);
    commentField.input.focus();
  }
  renderView();
  body.appendChild(wf);
  card.appendChild(body);
  return card;
}
function buildMessageCard(msg, { cardClass, toField = "from" }) {
  const card = el("div", cardClass);
  const header = el("div", "header");
  header.append(
    el("span", "From", `From: ${msg[toField] || "Unknown"}`),   el("span", "date", msg.sent_at ? new Date(msg.sent_at).toLocaleString() : "")
  );
  const bodyText = el("p", msg.subject !== undefined ? "subject" : "body", msg.subject || msg.text || "(no content)");
  const status = el("span");
  status.append(el("span", "label", "Status:"), ` ${msg.status || "Received"}`);
  const stats = el("div", "stats");
  stats.appendChild(status);
  card.append(header, bodyText);
  if (msg.snippet) card.appendChild(el("p", "snippet", msg.snippet));
  card.appendChild(stats);
  return card;
}
/* ───────────── Page loaders ───────────── */
async function renderCards(container, res, cfg) {
  const view = LIST_VIEWS[cfg.kind];
  if (!res.ok) throw new Error(`Request failed: ${res.status}`);
  const items = (await res.json())[view.listKey] || [];
  if (!items.length) {
    container.replaceChildren(el("p", "", view.emptyText));
    return;
  }
  container.replaceChildren(...items.map((item) => view.build(item, cfg)));
}
async function loadPlatform(key) {
  const cfg = PLATFORMS[key];
  const container = $(cfg.containerId);
  if (!container) {
    console.error("Container not found:", cfg.containerId);
    return;
  }
  container.replaceChildren(el("p", "", LIST_VIEWS[cfg.kind].loadingText));
  try {
    await accountsReady;
    // Use the account picked in this platform's dropdown; fall back to the first saved one.
    const select = document.querySelector(`.account-select[data-platform="${key}"]`);
    const account_id = select?.value || getAccountId(key, getSavedUsernames(key)[0]);
    if (!account_id) {
      container.replaceChildren(buildConnectBox(cfg.label, `/${key}/auth/login`));
      return;
    }
    const res = await apiPost(cfg.endpoint, { account_id });
    if (!res) {
      showError(container, OFFLINE_MESSAGE);
      return;
    }
    if (res.status === 401) redirectToLogin();
    await renderCards(container, res, cfg);
  } catch (err) {
    showError(container, `Failed to load: ${err.message}`);
    console.error(`Error loading ${key}:`, err);
  }
}
async function loadSettings() {
  const container = $("settings-accounts");
  if (!container) {
    console.error("Settings container not found");
    return;
  }
  container.replaceChildren(el("p", "", "Loading accounts…"));
  const body = await postVerify();
  if (!body) {
    showError(container, OFFLINE_MESSAGE);
    return;
  }
  if (!body.status) {
    showError(container, `Failed to load accounts: ${body.reason || "unknown error"}`);
    return;
  }
  const data = body.data || {};
  const sections = SETTINGS_CATEGORIES.map(({ key, label }) => {
    const loginRoute = `/${key}/auth/login`;
    const accounts = data[key] || [];
    const section = el("div", "settings-category");
    section.appendChild(el("h3", "", label));
    if (!accounts.length) {
      section.appendChild(buildConnectBox(label, loginRoute));
      return section;
    }
    const list = el("div", "settings-account-list");
    accounts.forEach((acct, i) => {
      const row = el("label", "settings-account-row");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.id = `${key}-${i}`;
      input.name = key;
      input.value = accountId(acct);
      input.checked = true;
      row.append(input, el("span", "", accountLabel(acct)));
      list.appendChild(row);
    });
    list.appendChild(buildConnectButton({ label, loginRoute, text: `+ Add another ${label} account`, extraClass: "add-more" }));
    section.appendChild(list);
    return section;
  });
  container.replaceChildren(...sections);
}
/* ───────────── Upload forms ───────────── */
function buildCampaignFormData(files) {
  const platform = fieldValue("platform-campaign");
  const account = fieldValue("accounts-campaign") || getAccountId(platform, getSavedUsernames(platform)[0]);
  if (!account) {
    alert(`No ${platform || "platform"} account connected`);
    return null;
  }
  const fd = new FormData();
  fd.append("platform", platform);
  fd.append("username", account);
  fd.append("campaign_name", fieldValue("captt-campaign-cname"));
  fd.append("body", fieldValue("captt-campaign-text"));
  fd.append("target", JSON.stringify(splitList(fieldValue("captt-campaign-to"))));
  fd.append("name", JSON.stringify(splitList(fieldValue("captt-campaign-name"))));
  files.forEach((file) => fd.append("file", file));
  return fd;
}
function buildPostFormData(files) {
  const platform = fieldValue("platform-post");
  // The #accounts select's value is the account_id; fall back to the first saved account.
  const account = fieldValue("accounts") || getAccountId(platform, getSavedUsernames(platform)[0]);
  if (!account) {
    alert(`No ${platform || "platform"} account connected`);
    return null;
  }
  const automation = $("automation-toggle")?.checked ?? false;
  const fd = new FormData();
  fd.append("platform", platform);
  fd.append("post_type", fieldValue("postType"));
  fd.append("username", account);
  fd.append("caption", fieldValue("caption1")); // empty string if blank
  fd.append("automation", automation ? "true" : "false");
  // Hidden (automation off) or blank fields are sent as empty strings.
  fd.append("comment", automation ? fieldValue("comment") : "");
  fd.append("message", automation ? fieldValue("message") : "");
  files.forEach((file) => fd.append("file", file));
  return fd;
}
const buildPostEndpoint = () => `/${fieldValue("platform-post")}/upload/${fieldValue("postType")}`;
function initDropzoneUploader({
  dropZoneId, fileInputId, formId, fileListId, textId, platformSelectId, accountSelectId, endpoint, buildFormData, successMessage,
}) {
  const dropZone = $(dropZoneId);
  const fileInput = $(fileInputId);
  const form = $(formId);
  const fileListEl = $(fileListId);
  const textForFile = $(textId);
  if (!dropZone || !fileInput || !form || !fileListEl || !textForFile) {
    console.warn("Uploader init skipped, missing element for:", dropZoneId);
    return;
  }
  // Show the connected accounts (usernames) of the selected platform.
  const platformSelect = $(platformSelectId);
  const accountSelect = $(accountSelectId);
  function syncAccounts() {
    if (!platformSelect || !accountSelect) return;
    accountSelect.classList.add("account-select");
    accountSelect.dataset.platform = platformSelect.value;
    populateAccountSelects(); // reads `${platform}_account` and `${platform}_${username}`
  }
  platformSelect?.addEventListener("change", syncAccounts);
  syncAccounts();
  const submitBtn = form.querySelector('[type="submit"]');
  let selectedFiles = [];
  const totalSize = () => selectedFiles.reduce((sum, f) => sum + f.size, 0);
  function refresh() {
    const dt = new DataTransfer();
    selectedFiles.forEach((f) => dt.items.add(f));
    fileInput.files = dt.files;
    fileListEl.replaceChildren(
      ...selectedFiles.map((file, index) => {
        const li = document.createElement("li");
        const removeBtn = el("button", "", "✕");
        removeBtn.type = "button";
        removeBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          selectedFiles.splice(index, 1);
          refresh();
        });
        li.append(el("span", "", `${index + 1}. ${file.name} (${(file.size / 1024).toFixed(1)} KB)`), removeBtn);
        return li;
      })
    );
    textForFile.textContent = selectedFiles.length
      ? `${selectedFiles.length} file(s) selected (${(totalSize() / 1024 / 1024).toFixed(1)} / ${MAX_TOTAL_MB} MB)`
      : `Drag & drop media for the upload (max ${MAX_TOTAL_MB} MB total)`;
  }
  function addFiles(newFiles) {
    let total = totalSize();
    const rejected = [];
    for (const file of newFiles) {
      if (selectedFiles.some((f) => f.name === file.name && f.size === file.size)) continue;
      if (total + file.size > MAX_TOTAL_BYTES) {
        rejected.push(file.name);
        continue;
      }
      selectedFiles.push(file);
      total += file.size;
    }
    if (rejected.length) {
      alert(`Total file size can't exceed ${MAX_TOTAL_MB} MB. Not added:\n${rejected.join("\n")}`);
    }
    refresh();
  }
  dropZone.addEventListener("click", (e) => {
    // Ignore clicks on the file list and on the input itself.
    if (e.target !== fileInput && !e.target.closest(`#${fileListId}`)) fileInput.click();
  });
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("dragover");
  });
  dropZone.addEventListener("dragleave", () => dropZone.classList.remove("dragover"));
  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("dragover");
    addFiles(e.dataTransfer.files);
  });
  fileInput.addEventListener("change", () => addFiles(fileInput.files));
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (submitBtn?.disabled) return;
    const fd = buildFormData(selectedFiles);
    if (!fd) return;
    if (submitBtn) submitBtn.disabled = true; // prevent double submits
    try {
      const res = await apiPost(typeof endpoint === "function" ? endpoint() : endpoint, fd);
      if (!res) {
        alert(OFFLINE_MESSAGE);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok) alert(`${successMessage}: ${data.count ?? 0} recipient(s) processed`);
      else alert("Error: " + (data.error || "unknown error"));
    } catch (err) {
      alert("Upload failed: " + err.message);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
  refresh();
}
function initNavigation() {
  const navItems = document.querySelectorAll(".nav-item[data-target]");
  const pages = document.querySelectorAll(".page");
  const pageTitle = $("page-title");
  function showPage(target) {
    pages.forEach((page) => page.classList.toggle("active", page.id === `page-${target}`));
    navItems.forEach((item) => item.classList.toggle("active", item.dataset.target === target));
    if (pageTitle && PAGE_TITLES[target]) pageTitle.textContent = PAGE_TITLES[target];
    history.replaceState(null, "", `#${target}`);
  }
  // Show the page right away, then load its data (also used for deep links like #instagram).
  function navigate(target) {
    showPage(target);
    if (target === "settings") loadSettings();
    else if (PLATFORMS[target]) loadPlatform(target);
  }
  navItems.forEach((item) =>
    item.addEventListener("click", (e) => {
      e.preventDefault(); // stops <a href="#"> from resetting the hash
      navigate(item.dataset.target);
    })
  );
  $("relogin-btn")?.addEventListener("click", () => showPage("dashboard"));
  document.querySelector(".support-btn")?.addEventListener("click", () => showPage("complaint"));
  return navigate;
}
function initPostSelectors() {
  const platformSelect = $("platform-post");
  const postTypeSelect = $("postType");
  function update() {
    const platform = platformSelect?.value;
    if (!postTypeSelect) return;
    postTypeSelect.replaceChildren(
      ...(POST_TYPES[platform] || []).map((t) => {
        const o = el("option", "", t.label);
        o.value = t.value;
        return o;
      })
    );
  }
  platformSelect?.addEventListener("change", update);
  update();
}
// Comment + message inputs are only visible while the automation toggle is on.
function initAutomationToggle() {
  const toggle = $("automation-toggle");
  const fields = $("automation-fields");
  if (!toggle || !fields) return;
  const apply = () => {
    fields.style.display = toggle.checked ? "" : "none";
  };
  toggle.addEventListener("change", apply);
  apply();
}
function initAccountSelectChange() {
  // Reload a platform page when the user picks a different account in its dropdown.
  document.addEventListener("change", (e) => {
    const sel = e.target;
    if (!(sel instanceof HTMLSelectElement)) return;
    if (!sel.matches(".account-select[data-platform]")) return;
    if (sel.closest("form")) return; // post/campaign selects don't load a feed
    if (PLATFORMS[sel.dataset.platform]) loadPlatform(sel.dataset.platform);
  });
}
function initLogout() {
  $("logout")?.addEventListener("click", async () => {
    clearSavedAccounts();
    redirectToLogin();
  });
}
function initMultiSelects() {
  document.querySelectorAll(".multi-select").forEach((root) => {
    const optionsBox = root.querySelector(".multi-select-options");
    const label = root.querySelector(".multi-select-label");
    const checkboxes = root.querySelectorAll('input[type="checkbox"]');
    root.querySelector(".multi-select-trigger")?.addEventListener("click", () => optionsBox?.classList.toggle("open"));
    checkboxes.forEach((cb) =>
      cb.addEventListener("change", () => {
        const selected = Array.from(checkboxes).filter((c) => c.checked).map((c) => c.value);
        if (label) label.textContent = selected.length ? selected.join(", ") : "Select metrics";
      })
    );
  });
  document.addEventListener("click", (e) => {
    document.querySelectorAll(".multi-select-options.open").forEach((box) => {
      if (!box.closest(".multi-select")?.contains(e.target)) box.classList.remove("open");
    });
  });
}
function initComplaintForm() {
  const form = $("complaintForm");
  const status = $("complaint-status");
  const bodyEl = $("complaint-body");
  if (!form || !status || !bodyEl) return;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = bodyEl.value.trim();
    if (!text) return;
    status.textContent = "Submitting…";
    try {
      const res = await apiPost("/complaint", { body: text });
      if (!res) throw new Error(OFFLINE_MESSAGE);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Request failed: ${res.status}`);
      status.textContent = "Thanks, your issue has been submitted.";
      bodyEl.value = "";
    } catch (err) {
      status.textContent = "Failed to submit: " + err.message;
      console.error(err);
    }
  });
}
/* ───────────── Bootstrap ───────────── */
document.addEventListener("DOMContentLoaded", () => {
  // 1. Fill dropdowns from the localStorage cache so they show immediately.
  populateAccountSelects();
  // 2. Wire up the UI first, so clicks work even if the server is down.
  const navigate = initNavigation();
  initPostSelectors();
  initAutomationToggle();
  initAccountSelectChange();
  initLogout();
  initMultiSelects();
  initComplaintForm();
  initDropzoneUploader({
    dropZoneId: "dropZone-campaign",   fileInputId: "fileInput-campaign",   formId: "uploadForm-campaign",   fileListId: "fileList-campaign",   textId: "textforfile-campaign",   platformSelectId: "platform-campaign",   accountSelectId: "accounts-campaign",   endpoint: "/campaign",   buildFormData: buildCampaignFormData,   successMessage: "Campaign sent", });
  initDropzoneUploader({
    dropZoneId: "dropZone-post",   fileInputId: "fileInput-post",   formId: "uploadForm-post",   fileListId: "fileList-post",   textId: "textforfile-post",   platformSelectId: "platform-post",   accountSelectId: "accounts",   endpoint: buildPostEndpoint,   buildFormData: buildPostFormData,   successMessage: "Post submitted", });
  // 3. Sync accounts from the server (fetchAccounts also refreshes every dropdown).
  accountsReady = ensureAuthToken()
    .then((ok) => (ok ? fetchAccounts() : {}))
    .catch((err) => console.error("Startup failed:", err));
  const initial = window.location.hash.slice(1);
  if (initial && PAGE_TITLES[initial]) navigate(initial);
});