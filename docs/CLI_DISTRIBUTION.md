# Lean Desk CLI: standalone test build

Download a [CLI archive](https://github.com/300crew/lean-desk/releases/tag/cli-v0.2.0) for your computer and extract it. Keep the launcher, `app`, `runtime`, and `privacy-runtime` folders together. There is no installer and no need to install Node.js, Python, or an English model separately.

- **Apple Silicon or Intel Mac:** Open Terminal in the extracted folder and run `./lean-desk privacy-check`.
- **Windows x64:** Extract the ZIP, open PowerShell in the extracted folder, and run `.\lean-desk.cmd privacy-check`.

The check uses fictional text entirely on-device. It needs no API key. These packages are not signed or notarized as Lean Desk distributions. Your operating system or company policy may restrict them; ask IT before installing on a managed computer.

## Try it

Run the same commands on Windows by replacing `./lean-desk` with `.\lean-desk.cmd`:

```sh
./lean-desk --help
./lean-desk scan --file ./fictional-contract.txt
./lean-desk chat --preview --file ./fictional-contract.txt
```

`scan` masks text without calling a model. It also accepts piped UTF-8 input. `chat --preview` prints the exact model input and system instructions and sends nothing to a frontier model. A frontier send requires a configured provider, a model, and typing `send` after reviewing the snapshot in an interactive terminal. Model and web connections use your own endpoints and keys. Do not put confidential text or API keys on the command line.

The CLI uses the same workspace location as desktop Lean Desk by default. To try it in a separate workspace without reading desktop settings, pass `--data-dir` with a different folder. The download contains no credentials or private workspace. Replacing the extracted application does not replace its saved workspace.

This is a working example, not a production privacy product. Automated detection can miss sensitive information or mask the wrong text. Start with fictional material and review the exact outbound preview before approving a real send.

## Build from source

On a native Apple Silicon Mac, Intel Mac, or Windows x64 build host, install Node.js 24 and uv 0.10.9. Run `npm run build:cli`. It verifies the official bundled Node archive against a pinned checksum, installs locked dependencies, and extracts and tests the final CLI archive. Outputs go in `release/cli/`. No local build publishes files. The manually dispatched [CLI release workflow](../.github/workflows/build-cli.yml) makes a separate `cli-v*` release and uploads only archives that pass verification.
