# Desktop distribution

Use `npm ci` on the intended build host. `npm run build:mac:arm64` builds for Apple Silicon; `npm run build:mac:x64` builds for Intel. `npm run build:win` builds the Windows x64 installer and portable app. Outputs go in `release/`, outside tracked source. GitHub Actions can build artifacts manually or from a matching `v*` tag. Do not use the Lean AI installers for Lean Desk.

The prototype build configuration does not sign or notarize releases. Managed Windows/macOS machines may block unsigned software; sign and notarize before broad distribution. Do not turn off OS protections globally. Install only artifacts you trust. The CLI is currently a Node command from source (`npm run cli` or `npm link`).

Packaged workspaces live under `~/Library/Application Support/Lean Desk` on macOS, `%APPDATA%\Lean Desk` on Windows, and the Electron user config directory on Linux. A source run uses `data/` by default. `LEAN_DESK_DATA_DIR` allows the browser source run and CLI to share an explicit location. A packaged profile contains `workspace-data/`; optional environment settings go in `lean-desk.env` adjacent to it. Replacing the app should not require replacing its data directory. The repository and builds never include a populated workspace or credentials.

The application supports private workspace transfer for your own data; exports can contain plaintext history and an encryption key. Transfer only to a machine you control using an encrypted channel or drive. Never upload that folder to GitHub or give it to a new user. For a new user, start clean and enter separate keys in **Connections**.
