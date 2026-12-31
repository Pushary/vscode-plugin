# Security

## Reporting a vulnerability

Email **security@pushary.com** with details and reproduction steps. Please do not open a public
issue for security reports. We aim to acknowledge within 72 hours.

## What this plugin sends

Everything goes to `https://pushary.com`. The hooks send your API key with it, read at runtime from
the `PUSHARY_API_KEY` environment variable, the plugin's `.mcp.json` (written by the CLI installer),
or `~/.pushary/config.json` (or the file named in `PUSHARY_CONFIG_FILE`). No key is committed to this
repository. The Copilot agent plugin's MCP connection signs in with OAuth instead of a key. Setting
`PUSHARY_BASE_URL` or `PUSHARY_API_URL` sends the hook traffic, including your key, to that address
instead, so use an `https://` address.

`scripts/pushary-gate.mjs` sends data at three moments.

**Before every tool call.** The gate asks Pushary whether your policy allows the call. This covers
every named tool, including terminal commands, file reads, file edits, patches and MCP calls from
other servers. Only Pushary's own MCP tools are skipped. It sends:

- the tool name and the tool's full input, such as the command or the text of an edit. **Secrets are
  not removed from this request**, because your rules are matched against the real input,
- the full path of the working directory,
- the repository address from the git remote, for example `github.com/acme/app`, without the user name
  or password in it, or the folder name when there is no remote,
- the chat session id.

**When your policy asks a person, or notifies you.** The gate sends a question or a notification to
your phone. It contains the command or the tool input, with secrets it recognises removed first, and
an agent label (`VS Code - <project>` or `Copilot CLI - <project>`). It also carries the session id
and a machine id. A question also carries the repository address and, for a file edit, the file's
full path.

**After session events.** Hooks report each session start, prompt you submit, tool result, context
compaction, subagent start and stop, and finished turn. Each report contains the whole event VS Code
gives the hook, which includes your prompt text and the input and output of tools. Secrets it
recognises are removed first; folder and file paths are not. It also carries the working directory, the repository address and a
machine id. An event larger than 256 KB is not sent. The Copilot agent plugin in `agent-plugin/`
registers only the check before a tool call, so it sends none of these reports.

The machine id is the random id that Pushary's own setup stores in `~/.pushary/machine-id`. Without
that file it is the first 8 hex characters of a SHA-256 of your hostname, never the hostname itself.

Secret removal matches known shapes, such as API keys, bearer tokens and `password=`. It can miss a
secret in a shape it does not know. In activity reports, a plain password in a field of its own, such
as `{"password": "..."}`, is not recognised.

When the agent calls a Pushary MCP tool, such as `ask_user` or `send_notification`, the editor
sends what the agent wrote to `https://pushary.com/api/mcp/mcp`. The plugin does not remove secrets
from it.

The script has no third-party dependencies and writes nothing to disk. The full source is in this
repository, so read it before installing.

## Failure behavior

Unlike the Cursor plugin, VS Code hooks have no `failClosed` option, so the gate cannot ask VS
Code to block a step on its behalf. What it does instead:

- no API key, unreachable network, or no usable verdict: `ask`, which shows VS Code's own approval
  prompt. For tools the script knows only read, such as reading or searching files, Pushary adds no
  prompt. In Copilot CLI the hook steps aside for every tool, and Copilot's own permission settings
  decide. If you started Copilot with all tools allowed, the step runs
- no phone is connected, or Pushary hands the question back because you are at the keyboard: `ask`
- nobody answers in time: a rule that tries the phone first and then the editor gives `ask`. A rule
  that waits only for the phone does what its timeout action says: `ask`, `deny` or approve. If that
  rule's wait is longer than the hook can stay open, the result is `ask`. A rule that approves never
  does so after the connection to Pushary failed during the wait
- the question could not be created, was cancelled, or its state could not be confirmed: `deny`
- too many open questions in the session: `ask`, or `deny` when your policy denies unanswered steps
- kill switch active in your dashboard: `deny`
- hook input that is not valid JSON: the gate steps aside and VS Code decides
- anything that hangs: 10 seconds before the hook's timeout, a guard takes back any open question. It
  uses an answer that already arrived, and otherwise emits `deny`. The timeout is 10 minutes in VS
  Code, and 60 seconds in the Copilot agent plugin and in hooks an older version registered

The one case the gate cannot cover is a catastrophic crash before it produces any output, for
example Node.js missing from PATH. VS Code treats a non-zero exit with no decision as a
non-blocking warning and continues, at which point your normal VS Code approval settings
apply. If you have auto-approve enabled in VS Code, that step would run
without a Pushary approval. Keep VS Code's own approval on if that matters to you. In the Copilot
agent plugin, the hook gives no decision when Node.js is missing, so Copilot's own settings decide.

## Hook execution model

Hooks execute shell commands with the same permissions as your editor. In VS Code this plugin runs
`node scripts/pushary-gate.mjs` before and after every agent tool call and on the session events
above. In Copilot CLI it runs only before a tool call. Review the script before installing, and
treat any plugin that registers hooks the same way.
