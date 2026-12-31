#!/usr/bin/env node
// Pushary VS Code hooks: server policy, fenced phone approvals, and lifecycle telemetry.
// Dependency-free for marketplace installs. Regenerate agent-hooks/data after edits.

import { redactSecrets, redactSecretsDeep } from './redaction.mjs'
import { createHash, randomUUID } from 'node:crypto'
import { homedir, hostname } from 'node:os'
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, posix, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE_URL = process.env.PUSHARY_BASE_URL?.trim() || process.env.PUSHARY_API_URL?.trim() || 'https://pushary.com'
const MCP_URL = `${BASE_URL}/api/mcp/mcp`
const HOLD_BUDGET_FLAG = '--hold-budget='
const HOLD_BUDGET_ENV = 'PUSHARY_HOLD_BUDGET_SECONDS'
const HOLD_BUDGET_PATTERN = /^[1-9]\d{0,5}$/
const UNPROVEN_BUDGET_SECONDS = 60
const LONGEST_BUDGET_SECONDS = 600
const ANSWER_GUARD_SECONDS = 15
const EXIT_GUARD_SECONDS = 10

const holdBudgetIn = (text) => HOLD_BUDGET_PATTERN.test(text ?? '') ? Number(text) : undefined

export const provenHoldBudgetSeconds = (args, env) => {
  const flags = args.filter((arg) => arg.startsWith(HOLD_BUDGET_FLAG))
  const registered = flags.length === 1 ? holdBudgetIn(flags[0].slice(HOLD_BUDGET_FLAG.length)) : undefined
  const proofs = [registered, holdBudgetIn(env[HOLD_BUDGET_ENV])].filter((seconds) => seconds !== undefined)
  return proofs.length === 0 ? undefined : Math.min(...proofs)
}

export const waitLimitsFor = (provenSeconds) => {
  const budgetSeconds = Math.min(provenSeconds ?? UNPROVEN_BUDGET_SECONDS, LONGEST_BUDGET_SECONDS)
  return {
    maxBlockMs: Math.max(budgetSeconds - ANSWER_GUARD_SECONDS, 1) * 1_000,
    lastResortMs: Math.max(budgetSeconds - EXIT_GUARD_SECONDS, 1) * 1_000,
  }
}

const HOLD_BUDGET_SECONDS = provenHoldBudgetSeconds(process.argv.slice(2), process.env)
const HOLD_BUDGET_FIELD = HOLD_BUDGET_SECONDS === undefined ? {} : { holdBudgetSeconds: HOLD_BUDGET_SECONDS }
const { maxBlockMs: MAX_BLOCK_MS, lastResortMs: LAST_RESORT_MS } = waitLimitsFor(HOLD_BUDGET_SECONDS)
const LAUNCHER_PID = process.ppid
const POLL_OUTAGE_MS = 30_000
const ASK_IN_FLIGHT_GRACE_MS = 3_000
const INTERRUPTIONS = ['SIGTERM', 'SIGINT', 'SIGHUP']
const WAIT_CHUNK_MS = 20_000 // per wait_for_answer long-poll
const POLL_GAP_MS = 1_500 // pause between polls after a transient error
const NET_TIMEOUT_MS = 27_000 // abort a single MCP request
const WITHDRAW_TIMEOUT_MS = 4_000

// Which commands are worth a phone approval. This is the only place the set is
// defined; edit it here and nowhere else.
// VS Code, Copilot CLI and Claude Code each name the terminal tool differently,
// and the name has changed across VS Code releases. Matching a normalized form
// of every spelling we have seen is what keeps the gate working after an upgrade
// renames the tool; an unknown name falls through to the fast pass-through,
// which is the safe direction (VS Code still shows its own prompt).
const TERMINAL_TOOLS = new Set([
  'runterminalcommand',
  'runinterminal',
  'runcommand',
  'terminalcommand',
  'executecommand',
  'runinterminalcommand',
  'bash',
  'shell',
  'terminal',
  'powershell',
  'writebash',
  'writepowershell',
])

const normalizeToolName = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '')

const READ_ONLY_TOOLS = new Set([
  'readfile', 'viewimage', 'listdir', 'listdirectory', 'filesearch', 'findfiles', 'grepsearch', 'findtextinfiles',
  'semanticsearch', 'searchcodebase', 'searchworkspacesymbols', 'geterrors', 'getchangedfiles', 'readprojectstructure',
  'getnotebooksummary', 'readnotebookcelloutput', 'testsearch', 'findtestfiles', 'testfailure', 'getvscodeapi',
  'getterminaloutput', 'gettaskoutput', 'terminalselection', 'terminallastcommand',
  'view', 'glob', 'grep', 'rg',
])

export const isReadOnlyTool = (toolName) =>
  typeof toolName === 'string' && READ_ONLY_TOOLS.has(normalizeToolName(toolName.replace(/^copilot_/, '')))

// ── VS Code decisions ─────────────────────────────────────────────────────────
const PASS = { continue: true }
const decision = (permissionDecision, permissionDecisionReason) => ({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision,
    ...(permissionDecisionReason ? { permissionDecisionReason } : {}),
  },
})
const ALLOW = decision('allow')
const ask = (reason) => decision('ask', reason)
const deny = (reason) => decision('deny', reason)
const stepAsideOutputs = new WeakSet([PASS])
const stepAside = (output) => {
  stepAsideOutputs.add(output)
  return output
}
const unresolved = (toolName, reason) => stepAside(isReadOnlyTool(toolName) ? PASS : ask(reason))

const COPILOT_CLI_OWN_MCP_PREFIX = 'pushary-'
const COPILOT_CLI_OWN_TOOLS = new Set([
  'ask_user', 'wait_for_answer', 'cancel_question', 'list_questions', 'send_notification', 'schedule_reminder', 'propose_scope',
  'prepare_screenshot', 'prepare_attachment', 'list_sessions', 'bus_sessions', 'bus_send', 'bus_inbox',
])
const COPILOT_CLI_DENY_REASON = 'Pushary denied this tool call.'

export const isCopilotCliPreToolUse = (input) =>
  typeof input?.toolName === 'string' && 'toolArgs' in input
  && input.hook_event_name === undefined && input.hookEventName === undefined

const COPILOT_CLI_RAW_PATCH_TOOL = 'apply_patch'

const isToolInputObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value)

const parsedJsonObject = (text) => {
  try {
    const parsed = JSON.parse(text)
    return isToolInputObject(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

export const copilotCliToolInputOf = (toolName, toolArgs) => {
  if (isToolInputObject(toolArgs)) return toolArgs
  if (typeof toolArgs !== 'string') return undefined
  const parsed = parsedJsonObject(toolArgs)
  if (parsed) return parsed
  return toolName === COPILOT_CLI_RAW_PATCH_TOOL ? { input: toolArgs } : undefined
}

export const isCopilotCliOwnPusharyTool = (toolName) =>
  toolName.startsWith(COPILOT_CLI_OWN_MCP_PREFIX) && COPILOT_CLI_OWN_TOOLS.has(toolName.slice(COPILOT_CLI_OWN_MCP_PREFIX.length))

export const copilotCliOutputOf = (result) => {
  if (stepAsideOutputs.has(result)) return {}
  const verdict = result?.hookSpecificOutput
  if (verdict?.permissionDecision === 'allow') return { permissionDecision: 'allow' }
  if (verdict?.permissionDecision === 'deny') {
    return { permissionDecision: 'deny', permissionDecisionReason: verdict.permissionDecisionReason || COPILOT_CLI_DENY_REASON }
  }
  return {
    permissionDecision: 'ask',
    ...(verdict?.permissionDecisionReason ? { permissionDecisionReason: verdict.permissionDecisionReason } : {}),
  }
}

const asVsCodeOutput = (result) => result
let renderForHost = asVsCodeOutput

let activeQuestion
let askInFlight
let interrupted = false
let done = false
const respond = (result) => {
  if (done) return
  done = true
  process.stdout.write(JSON.stringify(renderForHost(interrupted ? deny(STOP_REASON) : result)))
  process.exit(0)
}

// Always surfaced in VS Code's chat hooks output channel, so a silent
// fall-through to "ask" is explainable instead of a mystery.
const diag = (message) => {
  try {
    process.stderr.write(`[pushary-gate] ${message}\n`)
  } catch {}
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi)

const withRetry = async (fn, attempts, shouldRetry) => {
  let lastError
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn()
    } catch (error) {
      lastError = error
      if (!shouldRetry(error)) break
      if (i < attempts - 1) await sleep(300 * (i + 1))
    }
  }
  throw lastError
}

// A synchronous read of fd 0 survives launcher cases where the async stream
// yields nothing (seen with GUI-spawned hooks on Windows), so try it first and
// only stream as a fallback.
const readStdin = async () => {
  try {
    const sync = readFileSync(0, 'utf-8')
    if (sync && sync.trim()) return sync
  } catch {}
  try {
    let raw = ''
    process.stdin.setEncoding('utf-8')
    for await (const chunk of process.stdin) raw += chunk
    return raw
  } catch {
    return ''
  }
}

const MACHINE_ID_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

const readSharedMachineId = () => {
  try {
    const value = readFileSync(join(homedir(), '.pushary', 'machine-id'), 'utf-8').trim()
    return MACHINE_ID_UUID.test(value) ? value : null
  } catch {
    return null
  }
}

export const getMachineId = () => readSharedMachineId() ?? createHash('sha256').update(hostname()).digest('hex').slice(0, 8)

// Env first. VS Code launched from Finder/Dock does not inherit a shell profile,
// so PUSHARY_API_KEY is frequently absent even when the user set it correctly.
// Fall back to the key the CLI installer embeds in the sibling .mcp.json, then
// to the key `pushary setup` writes to ~/.pushary/config.json.
const KEY_SHAPE = /^pk_[a-f0-9]+\.[a-f0-9]+$/
const isPusharyKeyShaped = (value) => typeof value === 'string' && KEY_SHAPE.test(value)

const resolveApiKey = () => {
  const fromEnv = process.env.PUSHARY_API_KEY?.trim()
  if (isPusharyKeyShaped(fromEnv)) return fromEnv

  try {
    const mcpPath = join(dirname(fileURLToPath(import.meta.url)), '..', '.mcp.json')
    const auth = JSON.parse(readFileSync(mcpPath, 'utf-8'))?.mcpServers?.pushary?.headers?.Authorization ?? ''
    const key = auth.replace(/^Bearer\s+/i, '').trim()
    if (isPusharyKeyShaped(key)) return key
  } catch {}

  try {
    const configPath = process.env.PUSHARY_CONFIG_FILE?.trim() || join(homedir(), '.pushary', 'config.json')
    const saved = JSON.parse(readFileSync(configPath, 'utf-8'))?.apiKey
    const key = typeof saved === 'string' ? saved.trim() : undefined
    if (isPusharyKeyShaped(key)) return key
  } catch {}

  return undefined
}

// ── MCP transport (JSON or SSE) ───────────────────────────────────────────────
const parseMcpBody = (body, contentType) => {
  if (contentType && contentType.includes('text/event-stream')) {
    let last = null
    for (const frame of body.split(/\r?\n\r?\n/)) {
      const data = frame
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n')
        .trim()
      if (!data) continue
      try {
        last = JSON.parse(data)
      } catch {}
    }
    if (!last) throw new Error('empty SSE response')
    return last
  }
  return JSON.parse(body)
}

const TOOL_FAILURE_META_KEY = 'pushary/failure'
const QUESTION_LIMIT_FAILURE = 'question_limit'
const QUESTION_LIMIT_REASON = 'Pushary already has as many open questions in this session as it allows, so nobody was asked about this and it did not run. Wait until the person answers or cancels one before trying it again.'
const QUESTION_LIMIT_PROMPT_REASON = 'Pushary has too many open questions in this session, so this was not sent to the phone. Approve it here.'

const toolFailureCodeOf = (result) => {
  const code = result?._meta?.[TOOL_FAILURE_META_KEY]
  return typeof code === 'string' ? code : null
}

const toolFailureOf = (name, result) =>
  Object.assign(new Error(result?.content?.[0]?.text || `Pushary ${name} failed`), { failure: toolFailureCodeOf(result) })

const isQuestionLimitRefusal = (error) => error?.failure === QUESTION_LIMIT_FAILURE

const retriesUnlessTheQuestionLimitRefused = (error) => !isQuestionLimitRefusal(error)

const callTool = async (apiKey, name, args, timeoutMs = NET_TIMEOUT_MS) => {
  const response = await fetch(MCP_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: { name, arguments: args } }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`Pushary MCP ${response.status}`)
  const rpc = parseMcpBody(text, response.headers.get('content-type'))
  if (rpc.error) throw new Error(rpc.error.message || 'Pushary MCP error')
  if (rpc.result?.isError === true) throw toolFailureOf(name, rpc.result)
  const payload = rpc.result?.content?.[0]?.text
  if (!payload) throw new Error('empty Pushary response')
  return JSON.parse(payload)
}

// ── The verdict ─────────────────────────────────────────────────────────────
// Asked for, not worked out here.
//
// The copy this replaces matched on tool NAME alone: it looked for a rule whose
// `tool` equalled "Bash", so every argument-scoped rule a user had written --
// `Bash(rm:*)`, `Bash(git push)` -- was skipped entirely and the broad rule or
// the default applied instead. A deny written to stop `rm -rf` did nothing here
// while it worked in Claude Code and Cursor, and it never gained
// `isSafeReadOnlyCommand` either, so `git status` reached the phone.
//
// Its mode fetch also read an unreachable server as `kill: false`, which is not
// "you are not halted" but "we could not ask". A remote stop nobody could fetch
// looked like a clean bill of health.
//
// The server now answers with the same `resolveGate` the CLI runs, over the same
// state, and it distinguishes state it could not establish from state that says
// no. This asks it.

const GATE_TIMEOUT_MS = 5000

/**
 * The verdict for one command, or null if we could not get one.
 *
 * Null is not a denial and not an approval: every failure hands the call back to
 * VS Code's own prompt, exactly as if this gate were not installed.
 *
 * Uses the VS Code policy profile and the same repository identity carried
 * by the later question. Tool aliases and targets are canonicalized server-side.
 */
const decide = async (apiKey, command, cwd, sessionId, ident = {}) => {
  try {
    const response = await fetch(`${BASE_URL}/api/agent/gate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        v: 1,
        source: 'vscode',
        ...HOLD_BUDGET_FIELD,
        toolName: ident.toolName ?? 'Bash',
        toolInputs: ident.toolInputs ?? [{ command }],
        ...repositoryScopeFor(cwd),
        cwd,
        sessionId,
      }),
      signal: AbortSignal.timeout(GATE_TIMEOUT_MS),
    })
    if (!response.ok) return null
    const verdict = await response.json()
    return verdict && typeof verdict.kind === 'string' ? verdict : null
  } catch {
    return null
  }
}

const REPO_KEY_MAX_LENGTH = 200
const MAX_PARENT_WALK = 64

const normalizeRepoRemote = (remoteUrl) => {
  const raw = (remoteUrl || '').trim()
  if (!raw) return undefined
  let hostAndPath
  const scp = /^[A-Za-z0-9._-]+@([A-Za-z0-9._-]+):(.+)$/.exec(raw)
  if (scp) {
    hostAndPath = `${scp[1]}/${scp[2]}`
  } else {
    const url = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/(.+)$/.exec(raw)
    if (!url || /^file:/i.test(raw)) return undefined
    hostAndPath = url[1]
  }
  const slash = hostAndPath.indexOf('/')
  if (slash <= 0) return undefined
  const at = hostAndPath.slice(0, slash).lastIndexOf('@')
  // Credentials must never survive: a remote can carry a token and this value is
  // sent to the server and persisted.
  const host = (at === -1 ? hostAndPath.slice(0, slash) : hostAndPath.slice(at + 1, slash)).replace(/:\d+$/, '')
  const path = hostAndPath.slice(slash + 1).split('/').filter(Boolean).join('/')
  if (!host || !path) return undefined
  return `${host}/${path}`.replace(/\.git$/i, '').toLowerCase().slice(0, REPO_KEY_MAX_LENGTH)
}

const findGitDir = (startDir, legacy = false) => {
  let current = startDir
  for (let depth = 0; depth < MAX_PARENT_WALK; depth += 1) {
    const candidate = join(current, '.git')
    try {
      if (existsSync(candidate)) {
        const pointer = readFileSync(candidate, 'utf-8').trim()
        // A directory read throws EISDIR, which is the ordinary-clone case.
        if (pointer.startsWith('gitdir:')) {
          const target = pointer.slice('gitdir:'.length).trim()
          return (legacy ? target.startsWith('/') : isAbsolute(target)) ? target : join(current, target)
        }
      }
    } catch (error) {
      if (error?.code === 'EISDIR') return candidate
    }
    const parent = dirname(current)
    if (parent === current) return undefined
    current = parent
  }
  return undefined
}

const mainGitDirOf = (gitDir) => {
  try {
    const pointer = readFileSync(join(gitDir, 'commondir'), 'utf-8').trim()
    if (!pointer) return gitDir
    return isAbsolute(pointer) ? pointer : resolve(gitDir, pointer)
  } catch {
    return gitDir
  }
}

const projectRootOf = (gitDir, cwd) => {
  const mainGitDir = mainGitDirOf(gitDir)
  if (basename(mainGitDir) === '.git') return dirname(mainGitDir)
  return gitDir.endsWith('.git') ? dirname(gitDir) : cwd
}

const deriveRepoKey = (cwd, legacy = false) => {
  const override = process.env.PUSHARY_REPO_KEY
  if (typeof override === 'string') {
    const trimmed = override.trim()
    if (trimmed.toLowerCase() === 'off') return undefined
    if (trimmed) return trimmed.toLowerCase()
  }
  const dir = cwd || process.cwd()
  try {
    const gitDir = findGitDir(dir, legacy)
    if (gitDir) {
      // A worktree's config lives in the main git directory.
      const oldIndex = gitDir.replace(/\\/g, '/').indexOf('/worktrees/')
      const configPath = legacy
        ? join(oldIndex === -1 ? gitDir : gitDir.slice(0, oldIndex), 'config')
        : join(mainGitDirOf(gitDir), 'config')
      if (existsSync(configPath)) {
        let inOrigin = false
        for (const rawLine of readFileSync(configPath, 'utf-8').split('\n')) {
          const line = rawLine.trim()
          if (line.startsWith('[')) { inOrigin = /^\[remote "origin"\]/.test(line); continue }
          if (!inOrigin) continue
          const url = /^url\s*=\s*(.+)$/.exec(line)
          if (url) {
            const normalized = normalizeRepoRemote(url[1].trim())
            if (normalized) return normalized
          }
        }
      }
      const root = legacy ? (gitDir.endsWith('.git') ? dirname(gitDir) : dir) : projectRootOf(gitDir, dir)
      return `local/${basename(root).toLowerCase()}`.slice(0, REPO_KEY_MAX_LENGTH)
    }
    return `local/${basename(dir).toLowerCase()}`.slice(0, REPO_KEY_MAX_LENGTH)
  } catch {
    return undefined
  }
}

const repositoryScopeFor = (cwd) => {
  const repoKey = deriveRepoKey(cwd, true)
  const sharedRepoKey = deriveRepoKey(cwd)
  return { repoKey, ...(sharedRepoKey && sharedRepoKey !== repoKey ? { sharedRepoKey } : {}) }
}


// ── action body capture + redaction (inlined mirror of describe.ts, since this
// dependency-free hook cannot import the workspace) ───────────────────────────
const ACTION_BODY_MAX = 4000
const ACTION_BODY_TRUNCATION_MARKER = '\n… [truncated]'
// Two tiers, mirroring SECRET_REDACTION_RULES in @pushary/contracts. The precise
// rules only match real credential shapes, so they are safe on a line a human
// reads: a git SHA, a path and prose all survive. The high-entropy catch-all
// over-redacts by design and is therefore only ever applied to a full body dump.
//
// One combined list used to serve both, which meant the only text this gate
// scrubbed was the action body. The question and the notification body carried
// the raw command.
const capActionBody = (text) =>
  text.length <= ACTION_BODY_MAX ? text : `${text.slice(0, ACTION_BODY_MAX - ACTION_BODY_TRUNCATION_MARKER.length)}${ACTION_BODY_TRUNCATION_MARKER}`
const deriveActionBody = (command) => capActionBody(redactSecretsDeep(command))

// VS Code's terminal tool has used more than one field name for the command, and
// a plain `tool_input` object is not guaranteed. Read the known spellings and
// treat anything else as "no command", which fast-passes.
export const extractCommand = (toolInput) => {
  if (!toolInput || typeof toolInput !== 'object') return ''
  for (const field of ['command', 'commandLine', 'command_line', 'cmd', 'script', 'input']) {
    const value = toolInput[field]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

// Every named tool reaches policy, as it does through the native bridge. A local
// allowlist would silently bypass new tools and user-authored standing denials.
export const shouldGate = (toolName, toolInput) => {
  if (typeof toolName !== 'string' || !toolName.trim() || toolName.startsWith('mcp__pushary__') || toolName.startsWith('mcp_pushary_')) return null
  if (TERMINAL_TOOLS.has(normalizeToolName(toolName))) {
    const command = extractCommand(toolInput)
    if (command) return command
  }
  return `${toolName}: ${JSON.stringify(toolInput ?? {})}`
}

// ── network diagnosis ────────────────────────────────────────────────────────
//
// This gate is a dependency-free .mjs, so unlike the CLI it cannot install
// undici's EnvHttpProxyAgent and its fetch ignores HTTP_PROXY entirely. Node
// gained a native equivalent in 24 (NODE_USE_ENV_PROXY), but that is read at
// startup, so a script cannot switch it on for itself.
//
// The gate already fails safe: any error here hands the decision to the editor's
// own prompt. The cost is therefore not a blocked command, it is SILENCE. On a
// corporate network every approval quietly stops reaching the phone and the only
// trace is one stderr line nobody reads. So when a proxy is configured and the
// network call fails, say which of those two it is.
export const PROXY_VARS = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']

export const proxyConfigured = (env = process.env) =>
  PROXY_VARS.some(name => (env[name] ?? '').trim() !== '')

export const describeNetworkFailure = (error, env = process.env) => {
  const detail = error?.message ?? String(error)
  if (!proxyConfigured(env)) return detail
  const enabled = (env.NODE_USE_ENV_PROXY ?? '').trim() !== ''
  if (enabled) return detail
  return `${detail} (a proxy is set in HTTP_PROXY/HTTPS_PROXY and this hook cannot use it; on Node 24+ set NODE_USE_ENV_PROXY=1 in the editor's environment)`
}

// ── ask / wait ────────────────────────────────────────────────────────────────
// Redacted, not raw. This is the text a human reads on a lock screen and in
// Slack, and it used to be the command verbatim: `curl -H "Authorization:
// Bearer ..."` left the machine and landed in the question. The server scrubs
// this field too, but a credential should never travel to be scrubbed on
// arrival, and the notify body below was scrubbed nowhere at all.
// ask_user accepts a target of at most 80 characters (TOOL_TARGET_MAX_LENGTH in
// @pushary/contracts). A longer one fails the whole ask.
const TOOL_TARGET_MAX = 80

// A file change is routed and matched by its path, so the ask carries the path the
// gate judged, resolved against cwd the way the server resolves it. A path too long
// for ask_user is left out and the server's own target is used instead.
const filePathTarget = (path, cwd) => {
  if (typeof path !== 'string' || !path) return undefined
  const full = cwd && !isAbsolute(path) ? resolve(cwd, path) : path
  return full.length <= TOOL_TARGET_MAX ? full : undefined
}

// ask_user takes toolPath as an absolute POSIX path of at most 4096 characters and
// rejects the whole ask for anything else.
const TOOL_PATH_MAX = 4096

// The exact path, so routing and path rules still match a file whose path is too
// long for toolTarget. Sent only when it is an absolute POSIX path: a relative path
// with no absolute cwd, or a Windows path, is left out rather than failing the ask.
const filePathForAsk = (path, cwd) => {
  if (typeof path !== 'string' || !path) return undefined
  if (/^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\')) return undefined
  const full = path.startsWith('/') ? path
    : typeof cwd === 'string' && cwd.startsWith('/') ? posix.resolve(cwd, path) : undefined
  return full && full.length <= TOOL_PATH_MAX ? full : undefined
}

// The canonical tool and target from a gate verdict, taken by name. Anything else a
// server adds to questionContext must never overwrite what this gate asks with.
const canonicalQuestion = (context) => ({
  toolName: typeof context?.toolName === 'string' && context.toolName ? context.toolName : undefined,
  toolTarget: typeof context?.toolTarget === 'string' && context.toolTarget ? context.toolTarget : undefined,
})

// ask_user caps scopePath at SCOPE_PATH_MAX_LENGTH and blocker at
// DECISION_LINE_MAX. The server derives a cwd-relative scope path that can be
// longer than 200, so an over-length value must be DROPPED rather than sent:
// ask_user rejects the whole call, the gate refuses it, and the
// action fails closed. Dropping costs only the widening on approval.
const SCOPE_PATH_MAX = 200
const BLOCKER_MAX = 500

const withinCap = (value, cap) =>
  typeof value === 'string' && value && value.length <= cap ? value : undefined

/** The scope breach behind an ask, when the verdict says the ask exists for one. */
const scopeFromVerdict = (verdict) => ({
  scopePath: withinCap(verdict?.scopePath, SCOPE_PATH_MAX),
  scopeReason: withinCap(verdict?.scopeReason, BLOCKER_MAX),
})

// The tools the server targets by file (FILE_TARGET_TOOLS in @pushary/contracts).
const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit'])

// The same fields the server reads a VS Code file tool's path from.
const extractFilePath = (toolInput) => {
  if (!toolInput || typeof toolInput !== 'object') return undefined
  const path = toolInput.file_path ?? toolInput.filePath ?? toolInput.path
  return typeof path === 'string' && path ? path : undefined
}

const askArgs = (command, project, ident, holdMs) => ({
  question: `Allow this action?\n\n${redactSecrets(command)}`,
  type: 'confirm',
  context: `${ident.hostLabel ?? 'VS Code'} agent wants to run this in ${project}`,
  agentName: ident.agentName,
  sessionId: ident.sessionId,
  machineId: ident.machineId,
  repoKey: ident.repoKey,
  toolName: ident.toolName ?? 'Bash',
  toolTarget: ident.toolTarget,
  ...(ident.toolPath ? { toolPath: ident.toolPath } : {}),
  // Carried from the verdict. Without scopePath the server cannot widen the
  // ratified contract when the user approves, so every further file in the same
  // area asks again; without the blocker the card never says that a boundary the
  // user personally agreed to is the reason for asking.
  ...(ident.scopePath ? { scopePath: ident.scopePath } : {}),
  ...(ident.scopeReason ? { blocker: ident.scopeReason } : {}),
  actionBody: deriveActionBody(command),
  wait: false,
  ...HOLD_BUDGET_FIELD,
  waitEndsAt: new Date(Date.now() + holdMs).toISOString(),
})

const launcherIsGone = () => process.platform !== 'win32' && process.ppid !== LAUNCHER_PID

const pollForAnswer = async (apiKey, correlationId, deadlineMs) => {
  let lastReplyAt = Date.now()
  let connectionLost = false
  while (Date.now() < deadlineMs) {
    if (launcherIsGone()) return STOPPED
    const remaining = clamp(deadlineMs - Date.now(), 1_000, WAIT_CHUNK_MS)
    try {
      const answer = await callTool(apiKey, 'wait_for_answer', { correlationId, timeoutMs: remaining })
      lastReplyAt = Date.now()
      if (answer?.error) return STOPPED
      if (answer?.answered || stopped(answer) || (answer?.status && answer.status !== 'pending')) return stopped(answer) ? answer : { ...answer, connectionLost }
    } catch {
      connectionLost = true
      if (Date.now() - lastReplyAt >= POLL_OUTAGE_MS) return { ...STOPPED, connectionLost }
    }
    await sleep(Math.min(POLL_GAP_MS, Math.max(0, deadlineMs - Date.now())))
  }
  return { answered: false, connectionLost }
}

const UNCONFIRMED_WAIT_REASON = 'Nobody answered, and Pushary could not confirm that this approval was open on a phone for the whole wait. The action was not run. Retry it to ask again.'

const fromTimeoutAction = (action, deniedReason, mayApprove) => {
  switch (action) {
    case 'approve': return mayApprove ? ALLOW : deny(UNCONFIRMED_WAIT_REASON)
    case 'deny': return deny(deniedReason)
    default: return ask()
  }
}

const DENIED = 'The user denied this command via a Pushary push approval. Do not run it. Propose an alternative or ask how to proceed.'

const fromAnswer = (answer) => {
  activeQuestion = undefined
  if (answer.value === 'defer') return ask()
  return answer.value === 'yes' ? ALLOW : deny(DENIED)
}

const stopped = (result) => result?.handoffAction === 'stop'
  || ['cancelled', 'unavailable', 'stopped', 'missing'].includes(result?.status)
const STOPPED = { answered: false, handoffAction: 'stop' }
const STOP_REASON = 'This approval was cancelled or its state could not be verified. Do not run the action; wait for a new user instruction.'

const NOBODY_ANSWERED = { answered: false, nobodyAnswered: true }
const CANCELLED_ELSEWHERE = { answered: false, cancelledElsewhere: true }
const CANCELLED_BY_AN_UNNAMED_CALLER = { answered: false }

const withdrawalOf = (cancelledByThisCall) => {
  switch (cancelledByThisCall) {
    case true: return NOBODY_ANSWERED
    case false: return CANCELLED_ELSEWHERE
    default: return CANCELLED_BY_AN_UNNAMED_CALLER
  }
}

const withdrawQuestion = async (apiKey, correlationId) => {
  try {
    const cancelled = await callTool(apiKey, 'cancel_question', { correlationId }, WITHDRAW_TIMEOUT_MS)
    if (stopped(cancelled)) return STOPPED
    if (cancelled?.cancelled === true) return withdrawalOf(cancelled.cancelledByThisCall)
    const answer = await callTool(apiKey, 'wait_for_answer', { correlationId, timeoutMs: 1_000 }, WITHDRAW_TIMEOUT_MS)
    if (answer?.answered) return answer
    return answer?.status === 'expired' ? NOBODY_ANSWERED : STOPPED
  } catch {
    return STOPPED
  } finally {
    activeQuestion = undefined
  }
}

const withdrawAtTheDeadline = async (apiKey, correlationId) => {
  const withdrawal = await withdrawQuestion(apiKey, correlationId)
  return withdrawal.cancelledElsewhere ? STOPPED : withdrawal
}

const silenceMayApprove = (asked, wait, withdrawal) => asked.overflow !== true && wait.connectionLost === false && withdrawal.nobodyAnswered === true

const answeredDuringTheOutage = (wait, withdrawal) => wait.connectionLost === true && withdrawal.answered === true

const handedOff = (asked) => asked.suppressed || asked.status === 'terminal' || asked.status === 'notified'
  || asked.handoffAction === 'cancel_then_ask_in_current_client'

const handoffMessage = (asked) =>
  asked.suppressed ? 'You are at the keyboard, continue with the agent’s permissions.' : 'Continue with the agent’s permissions.'

const refusesWhenUnanswered = ({ mode, timeoutAction }) => mode === 'push_only' && timeoutAction === 'deny'

const askAndRemember = async (apiKey, args) => {
  const asked = await withRetry(() => callTool(apiKey, 'ask_user', args), 3, retriesUnlessTheQuestionLimitRefused)
  if (asked?.correlationId && !asked.answered && !stopped(asked)) activeQuestion = { apiKey, correlationId: asked.correlationId }
  return asked
}

const askUser = (apiKey, args) => {
  askInFlight = askAndRemember(apiKey, args)
  return askInFlight
}

const questionLimitOutcome = (refusesUnanswered) =>
  refusesUnanswered ? deny(QUESTION_LIMIT_REASON) : ask(QUESTION_LIMIT_PROMPT_REASON)

const ruleWaitMsOf = (timeoutSeconds, timeoutAction) => timeoutAction === 'wait' ? MAX_BLOCK_MS : Math.max(timeoutSeconds, 1) * 1000

const silentRunFieldsOf = (timeoutAction, holdMs) =>
  timeoutAction === 'approve' ? { runsWhenUnanswered: true, callWindowEndsAt: new Date(Date.now() + holdMs).toISOString() } : {}

// push_only: wait up to the policy timeout, then apply the timeout action.
const handlePushOnly = async (apiKey, command, project, ident, timeoutSeconds, timeoutAction) => {
  const realMs = ruleWaitMsOf(timeoutSeconds, timeoutAction)
  const cap = Math.min(realMs, MAX_BLOCK_MS)
  let asked
  const args = { ...askArgs(command, project, ident, cap), requestId: randomUUID(), ...silentRunFieldsOf(timeoutAction, cap) }
  try {
    asked = await askUser(apiKey, args)
  } catch (error) {
    if (isQuestionLimitRefusal(error)) return questionLimitOutcome(refusesWhenUnanswered({ mode: 'push_only', timeoutAction }))
    return deny('Pushary could not create a verifiable approval. Retry the action.')
  }
  if (stopped(asked)) return deny(STOP_REASON)
  if (asked?.answered) return fromAnswer(asked)
  if (!asked?.correlationId) return deny('Pushary did not return a verifiable approval.')

  // No device first. The server checks for a channel before any quiet mode, and
  // that reply carries the same handoffAction as a quiet handoff.
  if (asked.noDevices) {
    const late = await withdrawQuestion(apiKey, asked.correlationId)
    if (stopped(late)) return deny(STOP_REASON)
    if (late.answered) return fromAnswer(late)
    return ask('No device connected, approve here.')
  }
  // Keyboard bypass: the user is at the keyboard, so VS Code's own prompt is the
  // faster channel.
  if (handedOff(asked)) {
    const late = await withdrawQuestion(apiKey, asked.correlationId)
    if (stopped(late)) return deny(STOP_REASON)
    if (late.answered) return fromAnswer(late)
    return ask(handoffMessage(asked))
  }

  const deadline = Date.now() + cap
  const answer = await pollForAnswer(apiKey, asked.correlationId, deadline)
  if (stopped(answer)) {
    const late = await withdrawQuestion(apiKey, asked.correlationId)
    return answeredDuringTheOutage(answer, late) ? fromAnswer(late) : deny(STOP_REASON)
  }
  if (answer.answered) return fromAnswer(answer)

  const late = await withdrawAtTheDeadline(apiKey, asked.correlationId)
  if (stopped(late)) return deny(STOP_REASON)
  if (late.answered) return fromAnswer(late)

  // If VS Code's hook limit cut us off before the configured timeout, hand off to
  // VS Code's own prompt rather than misapplying the policy's timeout action.
  if (cap >= realMs && Date.now() >= deadline) return fromTimeoutAction(timeoutAction, 'No response within the approval timeout; denied per your Pushary policy.', silenceMayApprove(asked, answer, late))
  return ask()
}

// push_first: race the push for a short window, then fall back to VS Code's prompt.
const handlePushFirst = async (apiKey, command, project, ident, pushFirstSeconds) => {
  const cap = Math.min(Math.max(pushFirstSeconds, 1) * 1000, MAX_BLOCK_MS)
  let asked
  const args = { ...askArgs(command, project, ident, cap), requestId: randomUUID() }
  try {
    asked = await askUser(apiKey, args)
  } catch (error) {
    if (isQuestionLimitRefusal(error)) return questionLimitOutcome(refusesWhenUnanswered({ mode: 'push_first' }))
    return deny('Pushary could not create a verifiable approval. Retry the action.')
  }
  if (stopped(asked)) return deny(STOP_REASON)
  if (asked?.answered) return fromAnswer(asked)
  if (!asked?.correlationId) return deny('Pushary did not return a verifiable approval.')

  if (asked.noDevices) {
    const late = await withdrawQuestion(apiKey, asked.correlationId)
    if (stopped(late)) return deny(STOP_REASON)
    if (late.answered) return fromAnswer(late)
    return ask('No device connected, approve here.')
  }
  if (handedOff(asked)) {
    const late = await withdrawQuestion(apiKey, asked.correlationId)
    if (stopped(late)) return deny(STOP_REASON)
    if (late.answered) return fromAnswer(late)
    return ask(handoffMessage(asked))
  }

  const deadline = Date.now() + cap
  const answer = await pollForAnswer(apiKey, asked.correlationId, deadline)
  if (stopped(answer)) {
    const late = await withdrawQuestion(apiKey, asked.correlationId)
    return answeredDuringTheOutage(answer, late) ? fromAnswer(late) : deny(STOP_REASON)
  }
  if (answer.answered) return fromAnswer(answer)

  const late = await withdrawAtTheDeadline(apiKey, asked.correlationId)
  if (stopped(late)) return deny(STOP_REASON)
  if (late.answered) return fromAnswer(late)
  return ask('No answer from your phone in time, so the request was withdrawn there. Approve here.')
}

export { handlePushOnly, handlePushFirst, withdrawQuestion, deriveRepoKey, repositoryScopeFor }

// notify_only: fire an awareness notification, let VS Code's prompt decide.
const handleNotifyOnly = async (apiKey, command, project, ident) => {
  try {
    await callTool(apiKey, 'send_notification', {
      title: 'Agent needs approval',
      body: redactSecrets(command).slice(0, 180),
      agentName: ident.agentName,
      sessionId: ident.sessionId,
      machineId: ident.machineId,
    })
  } catch {}
  return ask()
}

const TELEMETRY_EVENTS = ["PostToolUse", "Stop", "SessionStart", "UserPromptSubmit", "PreCompact", "SubagentStart", "SubagentStop"]

const reportTelemetry = async (input, source) => {
  const apiKey = resolveApiKey()
  if (!apiKey) return
  const sentAt = new Date().toISOString()
  const payload = JSON.stringify(input, (_key, value) => typeof value === 'string' ? redactSecretsDeep(value) : value)
  if (Buffer.byteLength(payload) > 262144) return
  const hash = value => createHash('sha256').update(value).digest('hex')
  const sessionId = input.session_id ?? input.sessionId ?? input.conversation_id ?? ''
  const hookId = hash([source, sessionId, input.hook_event_name, sentAt, hash(payload)].join('|')).slice(0, 32)
  try {
    await fetch(`${BASE_URL}/api/agent/hook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ v: 1, machineId: getMachineId(), app: { platform: 'cli', version: 'editor-plugin' },
        envelopes: [{ wire: 1, hookId, source, event: input.hook_event_name, sentAt,
          cwd: input.cwd, repoKey: deriveRepoKey(input.cwd), payload }] }),
      signal: AbortSignal.timeout(5000),
    })
  } catch { /* Telemetry never blocks an agent. */ }
}

const readJsonRecord = (path) => {
  try {
    const value = JSON.parse(readFileSync(path, 'utf8'))
    return value && typeof value === 'object' ? value : null
  } catch {
    return null
  }
}

const isPusharyHookEntry = (entry) => JSON.stringify(entry ?? null).includes('pushary')

export const pusharyCopilotHooksDecide = (copilotHome = process.env.COPILOT_HOME?.trim() || join(homedir(), '.copilot')) => {
  const document = readJsonRecord(join(copilotHome, 'hooks', 'pushary.json'))
  const entries = document?.hooks?.PreToolUse
  return document?.disableAllHooks !== true && Array.isArray(entries) && entries.some(isPusharyHookEntry)
}

const theAskSettles = () => Promise.race([Promise.resolve(askInFlight).catch(() => undefined), sleep(ASK_IN_FLIGHT_GRACE_MS)])

const withdrawAndStop = async () => {
  interrupted = true
  await theAskSettles()
  if (activeQuestion) await withdrawQuestion(activeQuestion.apiKey, activeQuestion.correlationId)
  respond(deny(STOP_REASON))
}

const main = async () => {
  // Backstop: if anything hangs, return "ask" rather than letting the hook time
  // out and leave the agent with no decision at all. Scheduled here rather than
  // at module scope so importing this file for its helpers arms nothing.
  setTimeout(async () => {
    if (!activeQuestion) return respond(deny('Pushary could not finish approval safely. Retry the action.'))
    const late = await withdrawQuestion(activeQuestion.apiKey, activeQuestion.correlationId)
    respond(late.answered ? fromAnswer(late) : deny('Pushary approval expired or could not be withdrawn safely. Retry the action.'))
  }, LAST_RESORT_MS).unref()

  let input
  try {
    const raw = await readStdin()
    // No stdin at all is normal for a probe/dry run, and it is never a risky
    // command, so pass instead of dragging VS Code into a prompt.
    if (!raw.trim()) return respond(PASS)
    // Some launchers prepend a BOM or encoding prefix, which makes a bare
    // JSON.parse throw. The payload is always a JSON object, so parse from the
    // first "{".
    const jsonStart = raw.indexOf('{')
    input = JSON.parse(jsonStart > 0 ? raw.slice(jsonStart) : raw)
  } catch {
    diag('stdin was not valid JSON. Passing this tool call through to VS Code.')
    return respond(PASS)
  }

  const copilotCli = isCopilotCliPreToolUse(input)
  if (copilotCli) {
    renderForHost = copilotCliOutputOf
    const toolInput = copilotCliToolInputOf(input.toolName, input.toolArgs)
    if (!toolInput || isCopilotCliOwnPusharyTool(input.toolName) || pusharyCopilotHooksDecide()) return respond(PASS)
    input.tool_name = input.toolName
    input.tool_input = toolInput
  }

  input.hook_event_name ??= input.hookEventName
  if (TELEMETRY_EVENTS.includes(input.hook_event_name)) {
    await reportTelemetry(input, 'vscode')
    return respond({})
  }

  for (const signal of INTERRUPTIONS) process.once(signal, withdrawAndStop)

  // Fast path. This runs before every tool the agent uses, so it must stay free
  // of disk and network work.
  const command = shouldGate(input.tool_name, input.tool_input)
  if (!command) return respond(PASS)

  const apiKey = resolveApiKey()
  if (!apiKey) {
    diag('no API key found (PUSHARY_API_KEY, the plugin .mcp.json, or ~/.pushary/config.json). Run: npx -y pushary@latest setup')
    return respond(
      unresolved(input.tool_name, 'Pushary is not configured: run `npx -y pushary@latest setup` (get a key at https://pushary.com) to route this approval to your phone.')
    )
  }

  const project = basename(input.cwd || process.cwd()) || 'workspace'
  const sessionId = typeof (input.session_id ?? input.sessionId) === 'string' ? (input.session_id ?? input.sessionId) : undefined
  const hostLabel = copilotCli ? 'Copilot CLI' : 'VS Code'
  const ident = { hostLabel, agentName: `${hostLabel} - ${project}`, sessionId, machineId: getMachineId(), toolName: input.tool_name, toolInputs: [input.tool_input ?? {}], repoKey: deriveRepoKey(input.cwd) }

  try {
    const verdict = await decide(apiKey, command, input.cwd, sessionId, ident)

    // No verdict, or one that says nothing: VS Code's own prompt decides, exactly
    // as if this gate were not installed. Never a forced denial on an outage.
    if (!verdict || verdict.kind === 'no_opinion') return respond(unresolved(input.tool_name))
    if (verdict.kind === 'kill') return respond(deny(verdict.reason))
    if (verdict.kind === 'allow') return respond(ALLOW)
    if (verdict.kind === 'deny') return respond(deny(verdict.reason))
    if (verdict.kind !== 'ask') return respond(ask())

    // Reuse the server's canonical tool and target so asking resolves the same rules
    // as the gate, taken by name so nothing else in questionContext can overwrite this
    // gate's identity. A file change keeps its own path: the server's target for a
    // file is only its extension, which loses what routing and path rules match on.
    const canonical = canonicalQuestion(verdict.questionContext)
    if (canonical.toolName) ident.toolName = canonical.toolName
    const ownFile = FILE_TOOLS.has(ident.toolName) ? extractFilePath(input.tool_input) : undefined
    ident.toolTarget = filePathTarget(ownFile, input.cwd) ?? canonical.toolTarget
    ident.toolPath = filePathForAsk(ownFile, input.cwd)
    Object.assign(ident, scopeFromVerdict(verdict))
    const tool = verdict.policy

    switch (tool.mode) {
      case 'terminal_only':
        return respond(ask())
      case 'notify_only':
        return respond(await handleNotifyOnly(apiKey, command, project, ident))
      case 'push_only':
        return respond(await handlePushOnly(apiKey, command, project, ident, tool.timeoutSeconds, tool.timeoutAction))
      case 'push_first':
      default:
        return respond(await handlePushFirst(apiKey, command, project, ident, tool.pushFirstSeconds))
    }
  } catch (error) {
    diag(describeNetworkFailure(error))
    return respond(unresolved(input.tool_name))
  }
}

// Importing this file for its testable helpers must not consume stdin or exit.
if (!process.env.PUSHARY_GATE_IMPORT) {
  main().catch((error) => {
    diag(`fatal: ${describeNetworkFailure(error)}`)
    respond(ask())
  })
}
