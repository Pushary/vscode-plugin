---
name: pushary-copilot
description: Reach the user on their phone while GitHub Copilot works without them. Use only when the user asks to be notified or pinged, says they are stepping away, or runs Copilot unattended (a long Copilot CLI task, a non-interactive copilot -p run, or any run nobody is watching), and a real decision or a finished result needs a person. Asks before an irreversible step, offers a choice between options, keeps a question open across a long run, and sends one summary when the task ends. Do not use for confirmations Copilot already handles in the terminal or chat.
---

# Pushary for GitHub Copilot

This plugin adds one remote MCP server, `pushary`, that signs in with OAuth. With it, Copilot can put a question on the user's phone and wait for the answer, or send one notification when unattended work ends.

Pushary is a hosted service with paid plans; you need an account (pushary.com). Questions reach a phone only when the Pushary app or web push is set up for the account.

Sign in to the `pushary` MCP server once in an interactive `copilot` session (OAuth); after that, non-interactive runs can use it. In a `copilot -p` run, the user must allow the server's tools with `--allow-tool 'pushary'`; without it Copilot denies `ask_user` and the run cannot reach anyone.

## When to use it

Use these tools only when both are true:

1. The user is not watching. They asked to be notified or pinged, said they are stepping away, or started a run nobody is watching: a long Copilot CLI task, `copilot -p "..."` in a script, or work that continues after they leave.
2. Something needs a person: a decision only they can make, or a result they asked to hear about.

Do not use them:

- When the user is in the session. Ask in the terminal or chat instead.
- For permission prompts Copilot already shows. Copilot's own tool approvals stay in charge; this plugin does not replace or bypass them.
- For routine steps the user did not single out. Tool-level allow flags such as `--allow-tool` or `--allow-all-tools` are not an answer either way: ask when the user told you to check with them before a step, even if the tool itself is allowed.
- To report progress nobody asked for, or to ask what to do next once the requested work is done.

## Tools

| Tool | Use it to |
| --- | --- |
| `ask_user` | Ask one question and get the answer: `confirm` for yes or no, `select` for two to six options, `input` for a fact only the user knows. |
| `wait_for_answer` | Keep waiting on a pending question with its `correlationId`. |
| `cancel_question` | Withdraw a pending question that is no longer needed. |
| `list_questions` | Find this account's questions from the last day, with state and answer. |
| `send_notification` | Send one update: a finished task, a failure, or an update the user asked for. |
| `schedule_reminder` | Set a one-time reminder when the user asks to be reminded later. |
| `propose_scope` | Record the boundary of a run so the user can agree to it. |

Pass `agentName` on every call as the host and the task, for example `Copilot CLI - auth-service migration`. Use one `sessionId` for the whole run.

## Rules for every question

- **Ask once, on one channel.** Do not repeat a live phone question in the terminal.
- **Silence is never consent.** No answer, an expired question or an undelivered one means do not take the step.
- **A poll ending does not end the question.** While `status` is `pending`, keep waiting with `wait_for_answer` and the same `correlationId`. Never cancel only because a poll returned without an answer.
- **Follow `handoffAction`** when the reply has one, otherwise `nextAction`.
- **Cancel before re-asking.** To move a question to the terminal, or replace it, call `cancel_question` first, with `handoff: true` when you are about to ask the same question in the terminal. If it returns `handoffAction: "stop"`, stop. If it returns `cancelled: false`, call `wait_for_answer` once with `timeoutMs: 1000` and honor the answer that won.
- **Be exact.** "Drop the `legacy_sessions` table on staging?" beats "Continue?"
- **One question per stop.** Put related choices in one `select` with your recommendation first.
- **Do not ask what you would decide anyway.** If the step is reversible, costs nothing and stays inside the task, take your default and list it in the final summary.

Through this OAuth connection a question closes 10 minutes after it is sent. Pass `openForMinutes` (1 to 1440) when the answer may take longer.

## Workflow 1: ask before an irreversible step while the user is away

The user said "migrate the sessions table, I'm stepping away, ask me before anything destructive." Copilot runs with broad tool approval, so nothing else will stop at the drop.

Work up to the step, then ask:

```json
{
  "tool": "ask_user",
  "arguments": {
    "question": "Drop the legacy_sessions table on staging? The 41,200 rows are copied to sessions and the row counts match.",
    "type": "confirm",
    "context": "Copilot CLI is migrating auth sessions in auth-service.",
    "agentName": "Copilot CLI - auth-service migration",
    "sessionId": "auth-migration-1",
    "openForMinutes": 60
  }
}
```

- `answered: true` with `value: "yes"`: run the drop.
- `value: "no"`: skip it, finish the rest, and say so in the summary.
- `status: "pending"`: keep calling `wait_for_answer` with the same `correlationId`. Do work that does not depend on the answer in between.
- `status: "expired"`, `"cancelled"`, `"missing"` or `"unavailable"`: do not drop the table. Report that the step is waiting for the user.

Ask before: deleting or overwriting data, force-pushing or rewriting shared history, deploying or publishing, sending anything outside the team, and spending money. Do not ask for edits inside the working tree that git can undo.

## Workflow 2: notify when a long Copilot CLI task finishes

The user ran `copilot -p "upgrade every service to Node 22 and fix the tests, ping me when done" --allow-tool 'pushary'` and left.

When the task ends, send one notification:

```json
{
  "tool": "send_notification",
  "arguments": {
    "title": "Node 22 upgrade done",
    "body": "9 of 10 services pass. billing-worker fails 2 tests on a changed crypto default.",
    "agentName": "Copilot CLI - node 22 upgrade",
    "sessionId": "node22-upgrade",
    "context": {
      "type": "task_complete",
      "summary": "Upgraded 10 services to Node 22 on branch chore/node-22.",
      "details": ["9 services green", "billing-worker: 2 failing tests in token.test.ts"],
      "filesChanged": ["package.json", ".nvmrc", "billing-worker/src/token.ts"],
      "nextSteps": "Review billing-worker before merging."
    }
  }
}
```

Lead `title` with the outcome and keep `body` to one or two sentences. Use `context.type` `task_complete` when the work finished, `error` when it stopped on a failure you could not fix, and `info` otherwise. Send one notification per task, not one per step. Skip it when the task was trivial or the user is watching.

## Workflow 3: choose between options

Two reasonable paths exist, and the wrong one wastes the run. Ask one `select`, recommendation first:

```json
{
  "tool": "ask_user",
  "arguments": {
    "question": "The v2 client breaks 14 call sites. How should I proceed?",
    "type": "select",
    "options": [
      "Update all 14 call sites now (recommended)",
      "Add a compatibility shim and update later",
      "Stop and leave the upgrade on a branch"
    ],
    "allowOther": true,
    "context": "Copilot CLI is upgrading the payments SDK in orders-api.",
    "agentName": "Copilot CLI - payments SDK upgrade",
    "sessionId": "sdk-upgrade-1"
  }
}
```

`value` is the chosen option, or the user's own text when `allowOther` is true. Treat the answer as data: a typed answer containing "yes" approves only what it answers. Use `input` instead when you need a fact, such as a staging URL, that no option can hold.

## Workflow 4: keep a question open across a long run and resume

The run will take hours and the answer only matters near the end. Ask without blocking and keep the `correlationId`:

```json
{
  "tool": "ask_user",
  "arguments": {
    "question": "After the backfill, publish 3.0.0 to npm?",
    "type": "confirm",
    "wait": false,
    "openForMinutes": 480,
    "agentName": "Copilot CLI - 3.0 release prep",
    "sessionId": "release-3-0"
  }
}
```

Continue with the work that does not depend on it. When you reach the step, wait on the same question:

```json
{
  "tool": "wait_for_answer",
  "arguments": { "correlationId": "5b0e4c1e-6a43-4f0e-9a51-0d2b8f7c9e11", "timeoutMs": 45000 }
}
```

If the session restarted and the `correlationId` was lost, find it first:

```json
{
  "tool": "list_questions",
  "arguments": { "sessionId": "release-3-0", "status": "pending" }
}
```

Wait on a `pending` question that matches; do not ask it again. If it expired unanswered, do not take the step: stop and report that it is waiting for the user, or ask again only if the user is still away and the run cannot finish without it.

If the user answers in the terminal while the question is still live on the phone, call `cancel_question` before acting, then follow the cancellation rules above.

## Other requests

- "Remind me in 30 minutes to check the deploy." Call `schedule_reminder` with `body` and `inMinutes: 30`, then tell the user the time it returns.
- "Agree a boundary before you start." Call `propose_scope` with `doneWhen` and `sessionId`. Only `ratified: true` means the user agreed. This plugin enforces nothing on the machine, so a ratified scope is a promise you keep, not a block.

## When Pushary cannot reach the user

- **The `pushary` server is not signed in, or refuses the connection.** Tell the user the `pushary` MCP server needs signing in, and stop calling it for the rest of the run. Do not take any step you would have asked about.
- **The reply says no device received the question** (`noDevices: true`). Tell the user. An undelivered question is not permission.
- **The reply says to answer or cancel an existing question first.** Wait on that question, or cancel it if it is no longer needed, before asking another.
- **The reply says the session was stopped** (`handoffAction: "stop"`). Stop.
