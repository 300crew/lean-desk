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
    const group = node("fieldset");
    group.append(node("legend", name));
    for (const key of items) {
      const label = node("label", key.label);
      const input = node("input");
      input.type = "password";
      input.autocomplete = "new-password";
      input.dataset.connectionKey = key.name;
      input.placeholder = key.saved ? "Saved locally" : key.configured ? "From environment" : "Not configured";
      label.append(input);
      if (key.saved) {
        const remove = node("button", "Clear saved key");
        remove.type = "button";
        remove.addEventListener("click", () => {
          input.value = "";
          input.dataset.clear = "yes";
          input.placeholder = "Will clear on save";
          remove.disabled = true;
        });
        label.append(remove);
      }
      group.append(label);
    }
    container.append(group);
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

bindDialog("#open-hostnames", "#hostname-dialog", async () => {
  $("#hostname-rules").replaceChildren();
  for (const rule of (await request("/api/privacy/hostnames")).rules) addHostname(rule);
}, hostnameStatus);
$("#add-hostname").addEventListener("click", () => addHostname().focus());
hostnameForm.addEventListener("submit", async event => {
  event.preventDefault();
  const rules = [...hostnameForm.querySelectorAll(".hostname-row")].map(row => ({
    hostname: row.querySelector("input[type=text]").value,
    includeSubdomains: row.querySelector("input[type=checkbox]").checked,
  }));
  event.submitter.disabled = true;
  try {
    const result = await request("/api/privacy/hostnames", "PUT", { rules });
    $("#hostname-rules").replaceChildren();
    result.rules.forEach(addHostname);
    hostnameStatus.textContent = `${result.rules.length} hostname mask(s) saved.`;
  } catch (error) { hostnameStatus.textContent = error.message; }
  finally { event.submitter.disabled = false; }
});
