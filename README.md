# Lean Desk

Lean Desk is a local-first chat workspace. It tries to use the smallest tool or model that fits the job, keeps the workspace on your device, and gives you an exact model-visible preview before a frontier chat is sent. Desktop and command-line clients use the same routing and privacy code.

This is a standalone project. A fresh checkout starts with no chats, provider credentials, remote model endpoint, or account-specific settings. You supply your own connections. No Lean AI installation or Mac Studio is required.

## Start here

1. Install Node.js 24 LTS and clone this private repository after accepting your invitation.
2. Run `npm ci`, then `npm run desktop` for the desktop window or `npm start` and open [the local browser interface](http://127.0.0.1:4196/). Neither mode needs a public website.
3. Start Ollama or LM Studio on your device and install or load a chat model. In Lean Desk, open **Connections**, confirm the URL, then choose **Test saved model connections**. Use **Refresh models** in the workspace to update the picker.
4. For a frontier provider or a web tool, add your own key under **Connections**. Cloud model tests fetch the catalog without sending a prompt. Web keys show whether they are configured, not whether the provider accepted them.
5. Open **Hostname masks** and add a fictional hostname such as `build.example.test`. In a chat, choose **Frontier**, then check that a prompt mentioning the hostname shows a token like `[HOSTNAME_0001]` in the preview. Cancel the first time if you just want to inspect it.

| Connection | What to enter | What it receives |
| --- | --- | --- |
| Ollama | Default `http://127.0.0.1:11434/v1`; token optional | Chat content and any context used for the model call |
| LM Studio | Default `http://127.0.0.1:1234/v1`; token optional | Chat content and any context used for the model call |
| Optional LM Studio tunnel | Your HTTPS endpoint and, if required, your own Cloudflare Access service token | Model traffic through the configured tunnel; treat this as a network route, not an on-device route |
| OpenAI, Gemini, Grok (xAI), Claude, DeepSeek, Perplexity | A key for each provider you actually use | Model-list requests, then the approved protected text for a frontier chat |
| Serper | API key, then turn on **Web search** for a task | A scanned search query; it does not receive chat history |
| Firecrawl, Jina Reader | API key(s), then select **Deep Read** and **Web search** | Eligible URLs; Firecrawl can supply full excerpts, Jina can also supply compact excerpts for smaller models |

Keys saved in the UI take precedence over environment values. Clearing a saved key reactivates an environment-supplied key for that connection, if there is one. To configure from environment instead, copy `.env.example` locally to `.env` for source runs and fill in only the services you use. Never commit or share a populated environment file. Model context limits and behavioral settings are available in **Super User setup**. That label is a workspace mode, not a separate authenticated administrator account.

## CLI

From the checkout, use `npm run cli -- <command>` or run `npm link` to use `lean-desk` directly. It runs on Node; it is not a separate native binary. The CLI defaults to the packaged desktop profile. To share the source desktop/browser profile, run from the checkout and add `--data-dir ./data` to the commands below. A different data directory starts an independent workspace.

```sh
lean-desk connections
lean-desk setup --ollama http://127.0.0.1:11434/v1
lean-desk setup --set-key OPENAI_API_KEY
lean-desk connections --test
lean-desk models --external
lean-desk mask add example.test --subdomains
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
- The masking workflow is inspired by Document Shield. Lean Desk ships its own JavaScript recognizers, manual masking, and conversation ledger; it does not run or require the standalone Document Shield/Presidio engine.

Run `npm test` for unit and mocked integration checks and `npm run verify:repo` to check staged/tracked source for private files. See [desktop distribution](docs/DESKTOP_DISTRIBUTION.md) for installer builds and [security reporting](SECURITY.md) for responsible disclosure.
