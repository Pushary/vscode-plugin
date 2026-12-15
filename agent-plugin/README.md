# Pushary plugin for GitHub Copilot

The official Pushary plugin in the [Agent Plugins](https://agent-plugins.org) format, for GitHub Copilot CLI and VS Code. It is maintained by Pushary.

## What it adds

- `mcp.json`: the Pushary MCP server at `https://pushary.com/api/mcp/mcp`. The client signs in with OAuth the first time a tool is called.
- `skills/pushary/SKILL.md`: when an agent should ask a person and when it should only notify them.

Its tools include:

| Tool | Purpose |
| --- | --- |
| `ask_user` | Ask a yes/no, multiple-choice or free-text question on the person's phone |
| `wait_for_answer` | Wait for the answer to a question |
| `send_notification` | Send a push notification, such as a finished or failed task |
| `cancel_question` | Withdraw a question that is no longer needed |
| `list_questions` | List open and answered questions |

## Requirements

A Pushary account. Questions and notifications arrive in the Pushary app for iOS or Android, the Mac app, or the web dashboard. Phone delivery needs a paid plan.

## Limits

- With an OAuth sign-in, a question closes 10 minutes after it is sent unless the agent passes `openForMinutes` (up to 1440).
- An OAuth session gets the tools listed above. Session lists and screenshots need an API key, which the VS Code plugin below uses.

## Install

GitHub Copilot CLI, from this repository:

```bash
copilot plugin install Pushary/vscode-plugin:agent-plugin
```

## Approval gating in VS Code

This folder has no hooks. The parent repository contains the VS Code plugin, which also routes tool calls through a Pushary approval policy; install it with `npx -y pushary@latest setup --agents vscode`. Install one or the other, not both: each adds an MCP server named `pushary`.

## Links

- Documentation: https://pushary.com/docs/agents/supported-agents
- Source: https://github.com/Pushary/vscode-plugin
- Security: [SECURITY.md](../SECURITY.md)

## License

MIT
