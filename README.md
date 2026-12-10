# Lean Desk

Lean Desk is a local-first chat workspace. It tries to use the smallest tool or model that fits the job, keeps the workspace on your device, and gives you an exact model-visible preview before a frontier chat is sent. Desktop and command-line clients use the same routing and privacy code.

This is a standalone project. A fresh checkout starts with no chats, provider credentials, remote model endpoint, or account-specific settings. Bring your own model connection or connect to a company-managed inference server. No particular computer model is required.

**What is Document Shield?** It's Electrify Solutions' name for a set of privacy techniques: find sensitive text, replace it with stable placeholders, review exactly what would leave the device, and restore the original values locally when appropriate. Lean Desk applies that workflow to chat. The separate Document Shield document app also uses Presidio and spaCy for detection; Lean Desk ships a JavaScript scanner instead. See [how Document Shield works](docs/DOCUMENT_SHIELD.md), or try the [standalone Presidio + spaCy lab](docs/PRESIDIO_SPACY_LAB.md).

Building with an AI coding assistant? Start with [AGENTS.md](AGENTS.md) for local setup, testing, and Mac and Windows packaging.

## Start here

1. Install Node.js 24 LTS and clone this private repository after accepting your invitation.
2. Run `npm ci`, then `npm run desktop` for the desktop window or `npm start` and open [the local browser interface](http://127.0.0.1:4196/). Neither mode needs a public website.
3. Start Ollama or LM Studio on your device and install or load a chat model, or get an endpoint from your company’s inference administrator. In Lean Desk, open **Settings → Connections**, enter the URL and any required token, then choose **Test saved model connections**. **Settings → Refresh models** updates the picker.
4. For a frontier provider or a web tool, add your own key under **Settings → Connections**. Cloud model tests fetch the catalog without sending a prompt. Web keys show whether they are configured, not whether the provider accepted them. In a chat, **Tools** holds the model, web search, and Deep Read controls.
5. Open **Settings → Masking templates** and make a copy of **Contract review**. Add a text mask or a fictional hostname such as `build.example.test` using **Add hostname mask**. In a chat, choose **Tools → Model → Frontier**, pick the template, and check the placeholder in the protected preview. Cancel if you just want to inspect it. In the same template editor, expand **Hostname masks for all chats** for hosts that should always be protected across the workspace.

### Keep a long conversation protected

Once an identity is approved, the same placeholder is reused. The next review shows new findings and text intentionally left visible; previous masks are collapsed. The exact outbound snapshot and system instructions remain available. Each frontier call still needs one-time approval. As threads grow, older messages are shortened locally after masking, and recent turns remain intact. Reattach a document if the review depends on its full text.

Open **Privacy ledger** in a saved conversation to add, edit, or remove future rules or change its template. **Always protect** can match arbitrary exact text; **Allow unmasked** requires acknowledgement and never overrides a required rule. To undo an exception, remove its allow rule. Edits affect future reviews, not past receipts or placeholder IDs.

| Connection | What to enter | What it receives |
| --- | --- | --- |
| Ollama | Default `http://127.0.0.1:11434/v1`; token optional | Chat content and any context used for the model call |
| LM Studio | Default `http://127.0.0.1:1234/v1`; token optional | Chat content and any context used for the model call |
| Optional LM Studio tunnel | Your HTTPS endpoint and, if required, your own Cloudflare Access service token | Model traffic through the configured tunnel; treat this as a network route, not an on-device route |
| OpenAI, Gemini, Grok (xAI), Claude, DeepSeek, Perplexity | A key for each provider you actually use | Model-list requests, then the approved protected text for a frontier chat |
| Serper | API key, then turn on **Web search** for a task | A scanned search query; it does not receive chat history |
| Firecrawl, Jina Reader | API key(s), then select **Deep Read** and **Web search** | Eligible URLs; Firecrawl can supply full excerpts, Jina can also supply compact excerpts for smaller models |

### Company-hosted inference

Some companies run Ollama or LM Studio on a shared inference server. To use it, connect to the approved private network or VPN, then enter the server’s private address, `/v1` API URL, and any required token under **Connections**. For LM Studio, an organization can also supply an authenticated HTTPS tunnel. Use the connection test to confirm that models are discoverable before starting a chat.

Lean Desk itself stays on each user’s device. The inference server receives prompt and context needed to answer; it does not become a shared Lean Desk workspace. Follow your organization’s access, logging, and data-retention rules. An on-device model is the option when the prompt must never leave your computer.

Keys saved in the UI take precedence over environment values. Clearing a saved key reactivates an environment-supplied key for that connection, if there is one. To configure from environment instead, copy `.env.example` locally to `.env` for source runs and fill in only the services you use. Never commit or share a populated environment file. Model context limits and behavioral settings are available in **Super User setup**. That label is a workspace mode, not a separate authenticated administrator account.

Under **Settings → Super User setup → Appearance**, choose **Windows 11**, **macOS**, **GNOME**, or **ChatGPT**. ChatGPT is a conversation-first Lean Desk layout with a flat workspace, centered new-chat screen, and a composer at the bottom of open chats. It does not change your model, connect to OpenAI, or change privacy behavior. Choose any **Color palette** separately, including cobalt and apricot **Fluent Blue** or forest and brass **Heritage**. Palettes do not change the type scale, control sizing, or layout. The desktop app keeps your operating system’s actual window controls regardless of the selected style.

## CLI

From the checkout, use `npm run cli -- <command>` or run `npm link` to use `lean-desk` directly. It runs on Node; it is not a separate native binary. The CLI defaults to the packaged desktop profile. To share the source desktop/browser profile, run from the checkout and add `--data-dir ./data` to the commands below. A different data directory starts an independent workspace.

```sh
lean-desk connections
lean-desk setup --ollama http://127.0.0.1:11434/v1
lean-desk setup --set-key OPENAI_API_KEY
lean-desk connections --test
lean-desk models --external
lean-desk mask add example.test --subdomains
lean-desk templates
lean-desk scan --template builtin-legal --file ./fictional-contract.txt
lean-desk scan 'Notify build.example.test before the maintenance window.'
lean-desk chat 'Draft a one-paragraph maintenance notice.'
lean-desk chat --preview --file ./fictional-contract.txt
lean-desk chat --provider openai --model MODEL_ID --file ./fictional-contract.txt
lean-desk chat --conversation CONVERSATION_UUID 'Make the notice less formal.'
lean-desk receipts CONVERSATION_UUID
```

`setup --set-key` prompts without echoing the key. `--preview` shows the plan without sending a cloud completion. A real frontier completion requires typing `send` at an interactive terminal. For confidential one-off passages, use the desktop selection tool rather than placing sensitive text on a command line. Use `scan` with piped input when you want only protected output, without sending anything to a model.

## How it fits together

- The Node server binds to loopback; the Electron window and browser use that local server. The CLI invokes the same handlers in-process without opening a port.
- A rules-first router can use local text processing, a small local model, or a more capable local model. You can pin a model, configure role defaults, or explicitly select frontier and review the send.
- Local SQLite stores chats, settings, notes, collections, and receipts. Attachments are stored as local files with extracted text. Read [Privacy and outbound data](docs/PRIVACY.md) before moving workspaces or using confidential material.
- Lean Desk's Document Shield–style workflow uses its own JavaScript recognizers, manual masking, and conversation ledger. It does not run or require the separate Python detector. See [the detector and workflow comparison](docs/DOCUMENT_SHIELD.md).

Run `npm test` for unit and mocked integration checks and `npm run verify:repo` to check staged/tracked source for private files. See [desktop distribution](docs/DESKTOP_DISTRIBUTION.md) for installer builds and [security reporting](SECURITY.md) for responsible disclosure.
