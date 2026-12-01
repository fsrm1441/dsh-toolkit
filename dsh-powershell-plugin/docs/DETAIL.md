# PowerShell console

Runs PowerShell on the machine that hosts this DSH profile. One plugin, two callers share the same runner:

- **Agent tool** `run_powershell` — the model passes `command`, optional `workdir`, and optional `timeoutMs`.
- **Settings page** — **Settings → PowerShell** has a command box, an optional working directory, a timeout, and the captured output.

## Behaviour

- Every call starts a fresh, non-interactive PowerShell process. `pwsh` (PowerShell 7+) is used when it exists; otherwise Windows PowerShell (`powershell.exe`).
- The script is passed as one `-Command` argument, so quotes, `$`, newlines, and user-supplied pipelines reach PowerShell unchanged.
- Standard output and standard error are captured separately; the exit code, duration, and the shell that ran are reported.
- Output is capped at 96 KiB per stream: the oldest bytes are dropped and the result says it was truncated.
- The default timeout is 30 s and the maximum is 300 s. A command that reaches its timeout is killed and reported as timed out.
- The HTTP route the Settings page uses is same-origin and authenticated by the browser cookie DSH already set; it is not reachable without that session.

## Limitations

- The runner does **not** apply the session sandbox policy or the approval flow. Anything the host user can do, the command can do — including changes outside the workspace. Only enable this plugin where that is acceptable.
- `cd` and other shell state do not persist between calls; pass a working directory instead.
- Output is not streamed. A long-running command shows nothing until it settles or times out.
- Killing a timed-out command stops the PowerShell process; processes it already started may survive.
- Windows PowerShell 5.1 formats errors as the failing source line plus the message; PowerShell 7 formats them with a file and line reference, so the same script can look different on the two hosts.
- A single command is limited to about 32 000 characters by the Windows command line; put longer scripts in a `.ps1` file and call the file.

## Install

1. **Plugins → Add plugin**, then enter the absolute directory of this package.
2. Turn the bundle on and approve the row `powershell-console` if it is not already on.
3. Open **Settings → PowerShell**, or ask the agent to call `run_powershell`.
