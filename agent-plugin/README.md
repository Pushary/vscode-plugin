# Pushary plugin for GitHub Copilot

Let GitHub Copilot reach you on your phone while it works without you. Start a long Copilot CLI task, step away, and Copilot can:

- ask before an irreversible step, such as dropping a table or publishing a release, and wait for your yes or no;
- offer a choice between options when two paths are reasonable and the wrong one wastes the run;
- keep a question open for hours and pick the answer up later in the same run;
- send one summary when the task finishes or fails.

The skill activates only when you ask to be notified, say you are stepping away, or run Copilot unattended. It does not replace Copilot's own permission prompts, and it does not ask about steps you already approved.

## Example

```bash
copilot -p "Upgrade every service to Node 22 and fix the tests. Ask me before force-pushing anything, and ping me when it's done." --allow-tool 'pushary'
```

Copilot works, asks on your phone before the force-push, and sends a summary of what passed and what still fails. `--allow-tool 'pushary'` lets the run call the Pushary tools; without it a non-interactive run denies them.

Sign in to the `pushary` MCP server once in an interactive `copilot` session (OAuth); after that, non-interactive runs can use it.

## What it installs

- `mcp.json`: the `pushary` MCP server at `https://pushary.com/api/mcp/mcp`. Copilot signs in with OAuth the first time a tool is called.
- `skills/pushary-copilot/SKILL.md`: when to reach the user, and the four workflows above with example tool calls.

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
