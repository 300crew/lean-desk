const $ = (selector) => document.querySelector(selector);
const connectionForm = $("#connection-form");
const hostnameForm = $("#hostname-form");
const connectionStatus = $("#connection-status");
const hostnameStatus = $("#hostname-status");

async function request(path, method = "GET", body) {
  const reply = await fetch(path, { method, ...(body === undefined ? {} : {
    headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }) });
  const payload = await reply.json();
  if (!reply.ok) throw new Error(payload.detail || "The request could not be completed.");
  return payload;
}

function node(tag, text) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  return element;
}

function renderConnections({ endpoints, keys }) {
  for (const [name, value] of Object.entries(endpoints)) connectionForm.elements.namedItem(name).value = value;
  const container = $("#connection-keys");
  container.replaceChildren();
  const groups = [
    ["Local models and optional Access credentials", keys.slice(0, 4)],
    ["Frontier providers", keys.slice(4, -3)],
    ["Web search and readers (off by default)", keys.slice(-3)],
  ];
  for (const [name, items] of groups) {
    const section = node("details");
    section.className = "connection-group";
    const configured = items.filter(({ configured }) => configured).length;
    const summary = node("summary", `${name} · ${configured} configured`);
    const group = node("fieldset");
    group.setAttribute("aria-label", name);
    for (const key of items) {
      const field = node("div");
      field.className = "connection-field";
      const label = node("label", key.label);
      const input = node("input");
      input.type = "password";
      input.autocomplete = "new-password";
      input.dataset.connectionKey = key.name;
      input.placeholder = key.saved ? "Saved locally" : key.configured ? "From environment" : "Not configured";
      label.append(input);
      field.append(label);
      if (key.saved) {
        const remove = node("button", "Clear saved key");
        remove.type = "button";
        remove.addEventListener("click", () => {
          input.value = "";
          input.dataset.clear = "yes";
          input.placeholder = "Will clear on save";
          remove.disabled = true;
        });
        field.append(remove);
      }
      group.append(field);
    }
    section.append(summary, group);
    container.append(section);
  }
}

function bindDialog(button, dialog, onOpen, status) {
  $(button).addEventListener("click", async () => {
    $(dialog).showModal();
    status.textContent = "Loading…";
    try { await onOpen(); status.textContent = ""; }
    catch (error) { status.textContent = error.message; }
  });
  $(dialog).querySelector("[data-close]").addEventListener("click", () => $(dialog).close());
}

bindDialog("#open-connections", "#connection-dialog", async () => {
  $("#connection-keys").replaceChildren();
  renderConnections(await request("/api/connections"));
}, connectionStatus);

$("#connection-dialog").addEventListener("close", () => {
  $("#connection-keys").replaceChildren();
});

connectionForm.addEventListener("submit", async event => {
  event.preventDefault();
  const keys = {};
  for (const input of connectionForm.querySelectorAll("[data-connection-key]")) {
    if (input.value.trim()) keys[input.dataset.connectionKey] = input.value.trim();
    else if (input.dataset.clear === "yes") keys[input.dataset.connectionKey] = null;
  }
  const values = Object.fromEntries(new FormData(connectionForm));
  event.submitter.disabled = true;
  try {
    renderConnections(await request("/api/connections", "PATCH", { ...values, keys }));
    connectionStatus.textContent = "Saved on this device. Testing model connections does not send a chat.";
    document.dispatchEvent(new Event("lean-desk-connections-changed"));
  } catch (error) { connectionStatus.textContent = error.message; }
  finally { event.submitter.disabled = false; }
});

$("#test-connections").addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  connectionStatus.textContent = "Checking saved model connections…";
  try {
    const { local, external } = await request("/api/connections/test");
    connectionStatus.textContent = [
      local.online ? `Local: ${local.models.length} model(s) via ${local.route}` : "No local model server detected",
      ...external.filter(provider => provider.configured).map(provider => `${provider.label}: ${provider.online ? "catalog reachable" : "connection failed"}`),
      "Web-service keys are not tested here.",
    ].join(" · ");
  } catch (error) { connectionStatus.textContent = error.message; }
  finally { button.disabled = false; }
});

function addHostname({ hostname = "", includeSubdomains = false } = {}) {
  const row = node("div");
  row.className = "hostname-row";
  const label = node("label", "Hostname");
  const input = node("input");
  input.type = "text";
  input.required = true;
  input.autocomplete = "off";
  input.value = hostname;
  input.placeholder = "vpn.example.test";
  label.append(input);
  const include = node("label", " Include subdomains");
  const box = node("input");
  box.type = "checkbox";
  box.checked = includeSubdomains;
  include.prepend(box);
  const remove = node("button", "Remove");
  remove.type = "button";
  remove.addEventListener("click", () => row.remove());
  row.append(label, include, remove);
  $("#hostname-rules").append(row);
  return input;
}

const hostnamePanel = $("#workspace-hostnames");
const templateDialog = $("#template-dialog");
const hostnameAdd = $("#add-hostname");
const hostnameSave = $("#save-hostnames");
let hostnameLoad;

function renderHostnames(rules) {
  $("#hostname-rules").replaceChildren();
  rules.forEach(addHostname);
}

function resetHostnameEditor() {
  hostnameLoad = null;
  hostnamePanel.open = false;
  $("#hostname-rules").replaceChildren();
  hostnameStatus.textContent = "";
  hostnameAdd.disabled = hostnameSave.disabled = true;
}

async function loadHostnames() {
  if (!hostnamePanel.open || !templateDialog.open || hostnameLoad) return;
  const load = request("/api/privacy/hostnames");
  hostnameLoad = load;
  hostnameStatus.textContent = "Loading saved hostname masks…";
  try {
    const { rules } = await load;
    if (hostnameLoad !== load || !templateDialog.open) return;
    renderHostnames(rules);
    hostnameStatus.textContent = rules.length ? "" : "No workspace hostname masks yet.";
    hostnameAdd.disabled = hostnameSave.disabled = false;
  } catch (error) {
    if (hostnameLoad !== load) return;
    hostnameStatus.textContent = error.message;
    hostnameLoad = null;
  }
}

resetHostnameEditor();
hostnamePanel.addEventListener("toggle", loadHostnames);
templateDialog.addEventListener("close", resetHostnameEditor);
$("#add-hostname").addEventListener("click", () => addHostname().focus());
hostnameForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (hostnameSave.disabled) return;
  const loaded = hostnameLoad;
  const rules = [...hostnameForm.querySelectorAll(".hostname-row")].map(row => ({
    hostname: row.querySelector("input[type=text]").value,
    includeSubdomains: row.querySelector("input[type=checkbox]").checked,
  }));
  hostnameSave.disabled = true;
  try {
    const result = await request("/api/privacy/hostnames", "PUT", { rules });
    if (hostnameLoad !== loaded) return;
    renderHostnames(result.rules);
    hostnameStatus.textContent = `${result.rules.length} hostname mask(s) saved for all chats.`;
  } catch (error) { if (hostnameLoad === loaded) hostnameStatus.textContent = error.message; }
  finally { if (hostnameLoad === loaded) hostnameSave.disabled = false; }
});

const templateForm = $("#template-form");
const templateStatus = $("#template-status");
let templateCatalog;

function addTemplateRule(rule = {}) {
  const row = node("div");
  row.className = "template-rule";
  function field(name, input) {
    const label = node("label", name);
    label.append(input);
    row.append(label);
    return input;
  }
  const kind = field("Match", node("select"));
  kind.dataset.rule = "kind";
  kind.add(new Option("Exact text", "literal"));
  kind.add(new Option("Hostname", "hostname"));
  kind.value = rule.kind || "literal";
  const value = field("Text or hostname", node("input"));
  value.dataset.rule = "value";
  value.value = rule.value || "";
  value.required = true;
  value.autocomplete = "off";
  value.maxLength = 500;
  const type = field("Placeholder type", node("select"));
  type.dataset.rule = "type";
  for (const [id, label] of Object.entries(templateCatalog.privacyTypes)) type.add(new Option(label, id));
  type.value = rule.type || "CONFIDENTIAL";
  const options = node("div");
  options.className = "template-rule-options";
  function checkbox(labelText, key) {
    const label = node("label", labelText);
    const input = node("input");
    input.type = "checkbox";
    input.dataset.rule = key;
    input.checked = rule[key] ?? (key === "required");
    label.prepend(input);
    options.append(label);
    return label;
  }
  checkbox("Required mask", "required");
  const subdomains = checkbox("Include subdomains", "includeSubdomains");
  const remove = node("button", "Remove");
  remove.type = "button";
  remove.addEventListener("click", () => row.remove());
  options.append(remove);
  row.append(options);
  function toggleKind() {
    const isHost = kind.value === "hostname";
    subdomains.hidden = isHost === false;
    type.disabled = isHost;
    value.placeholder = isHost ? "vpn.example.test" : "Exact text to mask";
    value.maxLength = isHost ? 253 : 500;
    if (isHost) type.value = "HOSTNAME";
    else if (type.value === "HOSTNAME") type.value = "CONFIDENTIAL";
  }
  kind.addEventListener("change", toggleKind);
  toggleKind();
  $("#template-rules").append(row);
  return value;
}

function renderTemplate() {
  const template = templateCatalog.templates.find(item => item.id === $("#template-select").value);
  $("#template-name").value = template?.builtin ? `${template.name} (copy)` : template?.name || "";
  $("#template-profile").value = template?.profile || "strict";
  $("#template-rules").replaceChildren();
  template?.rules.forEach(addTemplateRule);
  $("#template-delete").disabled = !template || template.builtin;
  $("#template-save").textContent = template?.builtin ? "Save a custom copy" : "Save template";
}

async function loadTemplates(selected = "") {
  const catalog = await request("/api/privacy/templates");
  if (!$("#template-dialog").open) return;
  templateCatalog = catalog;
  const select = $("#template-select");
  select.replaceChildren(new Option("New template", ""));
  for (const template of templateCatalog.templates)
    select.add(new Option(template.builtin ? `${template.name} (built in)` : template.name, template.id));
  const profile = $("#template-profile");
  profile.replaceChildren(...Object.entries(templateCatalog.profiles).map(([id, label]) => new Option(label, id)));
  select.value = selected;
  renderTemplate();
}

bindDialog("#open-templates", "#template-dialog", () => loadTemplates(), templateStatus);
$("#template-select").addEventListener("change", () => { templateStatus.textContent = ""; renderTemplate(); });
$("#template-add-rule").addEventListener("click", () => { if (templateCatalog) addTemplateRule().focus(); });
$("#template-add-hostname").addEventListener("click", () => {
  if (templateCatalog) addTemplateRule({ kind: "hostname" }).focus();
});
$("#template-dialog").addEventListener("close", () => {
  $("#template-rules").replaceChildren();
  templateCatalog = null;
});
templateForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!templateCatalog) return;
  const selected = templateCatalog.templates.find(item => item.id === $("#template-select").value);
  const existing = selected && !selected.builtin;
  const rules = [...$("#template-rules").children].map(row => Object.fromEntries(
    [...row.querySelectorAll("[data-rule]")].map(input => [input.dataset.rule, input.type === "checkbox" ? input.checked : input.value]),
  ));
  const button = $("#template-save");
  button.disabled = true;
  try {
    const { template } = await request(`/api/privacy/templates${existing ? `/${selected.id}` : ""}`, existing ? "PUT" : "POST", {
      name: $("#template-name").value, profile: $("#template-profile").value, rules,
    });
    await loadTemplates(template.id);
    templateStatus.textContent = "Saved. Choose this template in a frontier preview or the conversation ledger.";
  } catch (error) { templateStatus.textContent = error.message; }
  finally { button.disabled = false; }
});
$("#template-delete").addEventListener("click", async () => {
  const id = $("#template-select").value;
  if (!id || !window.confirm("Delete this unused template? This does not change past receipts.")) return;
  try {
    await request(`/api/privacy/templates/${id}`, "DELETE");
    await loadTemplates();
    templateStatus.textContent = "Template deleted.";
  } catch (error) { templateStatus.textContent = error.message; }
});
