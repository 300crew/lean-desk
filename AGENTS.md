# Lean Desk: build and development guide for agents

Lean Desk is a standalone, local-first chat app. Work in this repository only. A new user starts with an empty workspace and brings their own model endpoints and credentials.

## Run from source

Use Node.js 24, the version used by the desktop workflow, and a fresh checkout of this repository. From the repo root:

```sh
npm ci
npm run desktop
```

For a browser-based run, use `npm start` and open `http://127.0.0.1:4196/`. If the port is occupied, choose a different loopback port via `PORT`; do not expose the listener on the network. Prefer opening the actual app and verifying that the chat UI renders before calling the setup complete. The CLI can be run with `npm run cli -- <command>`.

Model connections are optional for opening the app. Configure an on-device Ollama or LM Studio model, or an approved company inference endpoint, in **Settings → Connections**. Never ask the user to paste API keys into an AI chat. Enter them in the app or a private local environment file, and keep them out of Git.

## Test and package

```sh
npm test
npm run verify:repo
```

Run builds from the source root with the locked dev dependencies and uv 0.10.9 installed. Use native Node for the target architecture. Builds provision a standalone Python runtime, install hash-locked scanner dependencies and the English model, and test them from the packaged application. The local build scripts run the repository safety check and do not publish installers.

| What to build | Command | Output |
| --- | --- | --- |
| Apple Silicon Mac | `npm run build:mac:arm64` | DMG and ZIP in `release/`; build on macOS |
| Intel Mac | `npm run build:mac:x64` | DMG and ZIP in `release/`; build on macOS |
| Windows x64 | `npm run build:win` | NSIS installer EXE and portable EXE in `release/`; prefer a Windows build host |
| Standalone CLI | `npm run build:cli` | Archive in `release/cli/`; build natively for the target, see [CLI distribution](docs/CLI_DISTRIBUTION.md) |
| Unpacked local app | `npm run build:dir` | A temporary output directory printed by the script; no installer |

Confirm the intended artifact really exists before sharing its path. A source commit alone does not produce a download. For CI builds, see [Desktop distribution](docs/DESKTOP_DISTRIBUTION.md) and the [build workflow](.github/workflows/build-desktop.yml): a manual run on the desired branch with the release tag left blank produces downloadable Actions artifacts if it succeeds. Don't create a release tag, publish installers, or change signing settings without explicit authorization. These are test builds; see the distribution guide before sharing them.

## Privacy guardrails

- Keep `.env`, `lean-desk.env`, workspace databases, files, identity maps, encryption keys, and transfer bundles out of commits, logs, screenshots, and installer artifacts. Never seed someone else's install with private data or endpoints.
- Use a fresh temporary workspace and fictional data for integration tests. Use mocked providers unless the user explicitly requests a real call. Do not bypass the one-time approval for a frontier send.
- Preserve the match between preview text and outbound text, the rescan of earlier turns, and local-only restoration. A passing receipt does not guarantee that all sensitive values were detected.
- Document Shield is the name of the privacy techniques. Lean Desk uses a local Presidio + spaCy worker alongside its JavaScript scanner. The separate Document Shield application is not required. Use `npm run privacy:setup` before testing real masking; keep the feature's fail-closed behavior if the local worker is unavailable.

Read [README.md](README.md) for usage, [Privacy and outbound data](docs/PRIVACY.md) for boundaries, and [Document Shield techniques](docs/DOCUMENT_SHIELD.md) for the detector comparison.

If asked to learn or evaluate Presidio and spaCy, use the [standalone PII lab](docs/PRESIDIO_SPACY_LAB.md) in its own Python environment. Do not wire it into the application as part of that exercise.
