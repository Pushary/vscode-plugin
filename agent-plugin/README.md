# Pushary plugin for GitHub Copilot

Let GitHub Copilot reach you on your phone while it works without you. Start a long Copilot CLI task, step away, and Copilot can:

- ask before an irreversible step, such as dropping a table or publishing a release, and wait for your yes or no;
- offer a choice between options when two paths are reasonable and the wrong one wastes the run;
- keep a question open for hours and pick the answer up later in the same run;
- send one summary when the task finishes or fails.

The skill activates only when you ask to be notified, say you are stepping away, or run Copilot unattended. It does not ask about steps you already approved.

## Copilot's permission prompts on your phone

The plugin also adds a Copilot CLI `preToolUse` hook. When Copilot is about to run a command or change a file that your Pushary rules say needs a person, the question goes to your phone instead of waiting at the terminal. Tap allow and Copilot runs it; tap deny and Copilot is told not to, with the reason. Rules you set in Pushary, such as always allowing `git status` or never allowing a force-push, apply the same way they do in Claude Code, Codex and VS Code.

The hook needs a Pushary API key on the machine, which the OAuth sign-in above does not create. Run this once:

```bash
npx -y pushary@latest setup
```

It saves a key to `~/.pushary/config.json`, or you can set `PUSHARY_API_KEY`. Without a key, when Pushary has no rule for the call or cannot be reached, or when Node.js is missing, the hook steps aside and Copilot's own permission flow decides, as if it were not installed.

When your phone was asked and no answer came in time, the hook does not let the call through. It hands it back to Copilot's prompt in an interactive session, and in `-p` and autopilot runs, where there is no prompt, Copilot denies it. An unanswered approval is never treated as a yes, even when Copilot was started with `--allow-all-tools`. Copilot's own calls to the Pushary tools are never sent back to your phone.

## Example

```bash
copilot -p "Upgrade every service to Node 22 and fix the tests. Ask me before force-pushing anything, and ping me when it's done." --allow-tool 'pushary'
```

Copilot works, asks on your phone before the force-push, and sends a summary of what passed and what still fails. `--allow-tool 'pushary'` lets the run call the Pushary tools; without it a non-interactive run denies them.

Sign in to the `pushary` MCP server once in an interactive `copilot` session (OAuth); after that, non-interactive runs can use it.

## What it installs

- `mcp.json`: the `pushary` MCP server at `https://pushary.com/api/mcp/mcp`. Copilot signs in with OAuth the first time a tool is called.
- `skills/pushary-copilot/SKILL.md`: when to reach the user, and the four workflows above with example tool calls.
- `com.github.copilot/hooks/hooks.json`: the `preToolUse` hook, which runs `scripts/pushary-gate.mjs` with Node.js. It is the same gate the Pushary VS Code plugin runs, generated from it, with no dependencies.

The OAuth connection offers these tools:

| Tool | Purpose |
| --- | --- |
| `ask_user` | Ask a yes/no, multiple-choice or free-text question |
| `wait_for_answer` | Keep waiting on a pending question by its `correlationId` |
| `cancel_question` | Withdraw a question that is no longer needed |
| `list_questions` | Find recent questions and their answers, for example after a restart |
| `send_notification` | Send one update, such as a finished or failed task |
| `schedule_reminder` | Set a one-time reminder |
| `propose_scope` | Record a run boundary for you to agree to |

A question asked through this connection closes 10 minutes after it is sent, unless Copilot passes `openForMinutes` (up to 1440). An unanswered question is never treated as approval.

Pushary is a hosted service with paid plans; you need an account (pushary.com). Questions reach a phone only when the Pushary app or web push is set up for the account.

## Install

GitHub Copilot CLI:

```bash
copilot plugin install Pushary/vscode-plugin:agent-plugin
```

## Links

- Source: https://github.com/Pushary/vscode-plugin
- Security: https://github.com/Pushary/vscode-plugin/blob/main/SECURITY.md

## License

MIT
