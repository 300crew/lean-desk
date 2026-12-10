# Desktop distribution

Get test installers from **Artifacts** in a successful [Lean Desk build](https://github.com/300crew/lean-desk/actions/workflows/build-desktop.yml), or from [Releases](https://github.com/300crew/lean-desk/releases) for tagged builds. Download the `arm64.dmg` for Apple Silicon, the `x64.dmg` for Intel Macs, or the `x64.exe` for Windows x64. Do not use the Lean AI installers for Lean Desk.

Mac test builds are ad-hoc signed but not Developer ID-signed or notarized; Windows test installers are unsigned. Managed Windows/macOS machines may block them. Sign and notarize before broad distribution. Do not turn off OS protections globally. Install only artifacts you trust. The [standalone CLI archives](CLI_DISTRIBUTION.md) are separate from these desktop installers.

Packaged workspaces live under `~/Library/Application Support/Lean Desk` on macOS, `%APPDATA%\Lean Desk` on Windows, and the Electron user config directory on Linux. A source run uses `data/` by default. `LEAN_DESK_DATA_DIR` allows the browser source run and CLI to share an explicit location. A packaged profile contains `workspace-data/`; optional environment settings go in `lean-desk.env` adjacent to it. Replacing the app should not require replacing its data directory. The repository and builds never include a populated workspace or credentials.

The application supports private workspace transfer for your own data; exports can contain plaintext history and an encryption key. Transfer only to a machine you control using an encrypted channel or drive. Never upload that folder to GitHub or give it to a new user. For a new user, start clean and enter separate keys in **Connections**.

## Local privacy scanner

Since v0.2.0, the desktop installers include the Python interpreter, Presidio, spaCy, and the `en_core_web_sm` English model. No administrator setup, system Python, or first-run download is required by the scanner. Lean Desk uses its packaged runtime even if an old source interpreter path appears in a transferred environment file. Open **Settings → Super User setup → Local privacy detector → Check local scanner** to verify it with fictional text. The check does not call a provider.

If the packaged scanner is missing or fails, frontier requests and scanned web searches remain blocked. Reinstall from a trusted Lean Desk installer if the scanner reports a problem. Ordinary on-device chat remains available. The exact outbound preview still requires review: the English scanner can miss sensitive text.

## Building from source

Install Node.js 24 and [uv](https://docs.astral.sh/uv/getting-started/installation/) **0.10.9** on each native build host, then run `npm ci`. Run `npm run build:mac:arm64` on Apple Silicon, `npm run build:mac:x64` on Intel Mac, or `npm run build:win:installer` on Windows x64. `npm run build:win` also creates the portable EXE. Installers go in the ignored `release/` directory. Every build fetches and checks the pinned dependencies, then runs the scanner again from the packaged resources before producing an installer.

GitHub Actions builds the three architectures in separate jobs. A manual run normally produces workflow artifacts. If Actions storage is full, run on the branch with **draft_only** enabled and enter the version label (for example, `v0.2.0`). This stages the installers for maintainers in an unpublished draft, without pushing a tag. A normal matching `v*` tag build publishes only after all platform jobs succeed. See the [downloads-only repo](https://github.com/300crew/lean-desk-downloads/releases) for direct installer downloads.

For development and the CLI only, install Python 3.11 and run `npm run privacy:setup`. To try the larger English model in a source run, use `npm run privacy:setup -- en_core_web_lg` and set `LEAN_DESK_PRIVACY_MODEL=en_core_web_lg`. Validate it against fictional fixtures before assuming it detects more.
