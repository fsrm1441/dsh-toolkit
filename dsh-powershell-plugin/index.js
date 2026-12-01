/**
 * Host half of the PowerShell console bundle.
 *
 * Two callers share one runner:
 * - the `run_powershell` agent tool, registered on `ctx.tools`;
 * - the Settings page in `client.js`, which posts commands to `RUN_PATH`
 *   through an authenticated exact Fetch route on `ctx.connection`.
 *
 * The runner starts a fresh, non-interactive PowerShell process per call. It
 * deliberately does not pass through the session's sandbox policy or approval
 * flow, because the page is a direct user action on the host; the tool
 * description says so.
 *
 * @module @local/dsh-powershell
 */

import { spawn } from 'node:child_process'

export const name = 'powershell-console'

/**
 * The tool only needs the tool registry. The Fetch route needs the browser
 * connection, which a headless host does not mount, so it is injected
 * separately and the tool keeps working without it.
 */
export const inject = ['tools']

/** Exact Fetch route the Settings page posts a command to. */
export const RUN_PATH = '/api/pwsh.run'

const DEFAULT_TIMEOUT_MS = 30_000
const MAX_TIMEOUT_MS = 300_000

/** Bytes of each stream kept before the oldest output is dropped. */
const OUTPUT_LIMIT_BYTES = 96 * 1024

/**
 * Best-effort UTF-8 console encoding. It is guarded because a host without an
 * attached console may reject the assignment; `pwsh` already writes UTF-8.
 */
const ENCODING_PREAMBLE = 'try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}'

/**
 * Clamp a caller-supplied timeout into the supported range.
 * @param value - the requested timeout in milliseconds.
 * @returns a positive timeout, never above {@link MAX_TIMEOUT_MS}.
 */
function resolveTimeout(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return DEFAULT_TIMEOUT_MS
  return Math.min(Math.round(value), MAX_TIMEOUT_MS)
}

/**
 * Compose the script handed to `-Command`. The argument travels as one argv
 * entry, so no shell re-quotes it. `-EncodedCommand` is avoided on purpose:
 * Windows PowerShell 5.1 answers a redirected stderr with CLIXML under it,
 * while `-Command` keeps human-readable error text.
 * @param command - the PowerShell source to run.
 * @returns the script text.
 */
function composeScript(command) {
  return `${ENCODING_PREAMBLE}\n${command}`
}

/**
 * Keep the tail of a stream within the output budget.
 * @param state - mutable buffer and truncation flag.
 * @param chunk - the freshly received bytes.
 */
function appendChunk(state, chunk) {
  state.buffer = state.buffer.length === 0 ? chunk : Buffer.concat([state.buffer, chunk])
  if (state.buffer.length <= OUTPUT_LIMIT_BYTES) return
  state.buffer = state.buffer.subarray(state.buffer.length - OUTPUT_LIMIT_BYTES)
  state.truncated = true
}

/**
 * Run one PowerShell process and settle when it closes, fails to start, is
 * killed on timeout, or is aborted.
 * @param executable - `pwsh` or `powershell.exe`.
 * @param args - the process arguments.
 * @param options - working directory, timeout, and cancellation signal.
 * @returns the collected outcome.
 */
function spawnPowerShell(executable, args, options) {
  return new Promise((resolve) => {
    const stdout = { buffer: Buffer.alloc(0), truncated: false }
    const stderr = { buffer: Buffer.alloc(0), truncated: false }
    let settled = false
    let timedOut = false
    let aborted = false
    let timer

    const finish = (outcome) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      options.signal?.removeEventListener?.('abort', onAbort)
      resolve({
        stdout: stdout.buffer.toString('utf8'),
        stderr: stderr.buffer.toString('utf8'),
        truncated: stdout.truncated || stderr.truncated,
        timedOut,
        aborted,
        ...outcome,
      })
    }
    const onAbort = () => {
      aborted = true
      child.kill()
    }

    let child
    try {
      child = spawn(executable, args, {
        ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (error) {
      finish({ spawnError: error })
      return
    }

    child.stdout?.on('data', (chunk) => { appendChunk(stdout, chunk) })
    child.stderr?.on('data', (chunk) => { appendChunk(stderr, chunk) })
    child.on('error', (error) => { finish({ spawnError: error }) })
    child.on('close', (exitCode, signal) => { finish({ exitCode, signal }) })

    timer = setTimeout(() => {
      timedOut = true
      child.kill()
    }, options.timeoutMs)
    if (options.signal?.aborted === true) onAbort()
    else options.signal?.addEventListener?.('abort', onAbort, { once: true })
  })
}

/**
 * Remove the internal encoding line that Windows PowerShell repeats as error
 * context. In `-Command` mode it echoes the preceding source line when it
 * formats an error, which would otherwise show this plugin's setup statement
 * in the user's output.
 * @param stderr - the captured standard error.
 * @returns the text without that leading echo.
 */
function stripPreambleEcho(stderr) {
  for (const prefix of [`${ENCODING_PREAMBLE}\r\n`, `${ENCODING_PREAMBLE}\n`, ENCODING_PREAMBLE]) {
    if (stderr.startsWith(prefix)) return stderr.slice(prefix.length)
  }
  return stderr
}

/**
 * Run a PowerShell command on this host.
 *
 * `pwsh` (PowerShell 7+) is preferred; a host that only has Windows PowerShell
 * falls back to `powershell.exe`.
 * @param command - the PowerShell source to run.
 * @param options - optional working directory, timeout, and cancellation signal.
 * @returns the collected result, including the shell that ran it.
 * @throws when neither executable can be started.
 */
export async function runPowerShell(command, options = {}) {
  const timeoutMs = resolveTimeout(options.timeoutMs)
  const workdir = typeof options.workdir === 'string' && options.workdir.trim() !== '' ? options.workdir.trim() : undefined
  const script = composeScript(command)
  const startedAt = Date.now()

  const runWith = (executable, args) => spawnPowerShell(executable, args, { cwd: workdir, timeoutMs, signal: options.signal })
  let shell = 'pwsh'
  let outcome = await runWith('pwsh', ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', script])
  if (outcome.spawnError?.code === 'ENOENT') {
    shell = 'powershell'
    outcome = await runWith('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script])
  }
  if (outcome.spawnError) {
    throw new Error(`${shell} could not start: ${outcome.spawnError.message}`)
  }

  return {
    shell,
    exitCode: outcome.exitCode ?? null,
    signal: outcome.signal ?? '',
    timedOut: outcome.timedOut,
    aborted: outcome.aborted,
    truncated: outcome.truncated,
    stdout: outcome.stdout,
    stderr: stripPreambleEcho(outcome.stderr),
    durationMs: Date.now() - startedAt,
    timeoutMs,
  }
}

/**
 * Build the compact value the agent tool returns.
 * @param result - the full run result.
 * @returns the tool output value.
 */
function toToolValue(result) {
  return {
    shell: result.shell,
    exitCode: result.exitCode === null ? -1 : result.exitCode,
    signal: result.signal,
    timedOut: result.timedOut,
    truncated: result.truncated,
    stdout: result.stdout,
    stderr: result.stderr,
    durationMs: result.durationMs,
  }
}

/** Model-facing tool definition; the runner above does the work. */
const TOOL = {
  name: 'run_powershell',
  description: 'Run a PowerShell command on the host and return its stdout, stderr, and exit code. '
    + 'The command runs in a fresh, non-interactive PowerShell process outside the session file sandbox, '
    + 'so it can change anything the host user can. Shared state such as `cd` does not persist between calls; '
    + 'pass `workdir` instead. Output beyond 96 KiB is truncated to its tail.',
  // Raw JSON Schema: this bundle registers the definition directly, so the
  // parameter map is the projected form `defineTool` would have produced.
  parameters: {
    type: 'object',
    properties: {
      command: {
        type: 'string',
        description: 'The PowerShell script to run; separate statements with newlines or semicolons.',
      },
      timeoutMs: {
        type: 'integer',
        description: 'Kill the command after this many milliseconds. Defaults to 30000; larger values are capped at 300000.',
      },
      workdir: {
        type: 'string',
        description: 'Absolute host directory to run in. Defaults to the host process directory.',
      },
    },
    required: ['command'],
  },
  output: {
    schema: {
      type: 'object',
      properties: {
        shell: { type: 'string' },
        exitCode: { type: 'integer' },
        signal: { type: 'string' },
        timedOut: { type: 'boolean' },
        truncated: { type: 'boolean' },
        stdout: { type: 'string' },
        stderr: { type: 'string' },
        durationMs: { type: 'integer' },
      },
      required: ['shell', 'exitCode', 'signal', 'timedOut', 'truncated', 'stdout', 'stderr', 'durationMs'],
      additionalProperties: false,
    },
    render: (_args, value) => {
      const status = value.timedOut
        ? 'was stopped at its timeout'
        : value.signal !== ''
          ? `was terminated by ${value.signal}`
          : `finished with exit code ${value.exitCode}`
      const parts = [`PowerShell (${value.shell}) ${status} after ${value.durationMs} ms.`]
      if (value.stdout !== '') parts.push(`stdout:\n${value.stdout}`)
      if (value.stderr !== '') parts.push(`stderr:\n${value.stderr}`)
      if (value.truncated) parts.push('Output was longer than 96 KiB and only its tail is shown.')
      return [{ type: 'text', text: parts.join('\n\n') }]
    },
  },
  async execute(args, exec) {
    const command = typeof args?.command === 'string' ? args.command : ''
    if (command.trim() === '') throw new Error('command must be a non-empty string')
    const result = await runPowerShell(command, {
      timeoutMs: args?.timeoutMs,
      workdir: args?.workdir,
      signal: exec.signal,
    })
    return toToolValue(result)
  },
}

/**
 * Answer one Settings page submission.
 * @param request - the buffered POST request.
 * @returns JSON with the run result, or a diagnostic status.
 */
async function handleRun(request) {
  let body
  try {
    body = await request.json()
  } catch {
    return new Response('Request body must be JSON.', { status: 400 })
  }
  const command = typeof body?.command === 'string' ? body.command : ''
  if (command.trim() === '') return new Response('Command must be a non-empty string.', { status: 400 })
  const workdir = typeof body?.workdir === 'string' && body.workdir.trim() !== '' ? body.workdir.trim() : undefined
  const timeoutMs = typeof body?.timeoutMs === 'number' ? body.timeoutMs : undefined

  let result
  try {
    result = await runPowerShell(command, { timeoutMs, workdir, signal: request.signal })
  } catch (error) {
    return new Response(error instanceof Error ? error.message : String(error), { status: 500 })
  }
  return Response.json(result, { headers: { 'cache-control': 'no-store' } })
}

/**
 * Register the tool and the Fetch route for this host's lifetime.
 * @param ctx - the plugin context.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.tools.register(TOOL), 'powershell-console: tool')
  ctx.inject(['connection'], (scope) => {
    scope.effect(() => scope.connection.fetch.register({
      path: RUN_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handleRun,
    }), 'powershell-console: route')
  })
}
