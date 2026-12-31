# Changelog

## 0.2.47

- The phone now shows how long this rule really waits. After the editor closed the gate by force, a card could look live for up to 10 minutes, even under a 20 second rule.
- Copilot agent plugin 0.2.43 has the same change.

## 0.2.46

- When a policy runs a step because nobody answered, the gate now tells Pushary when that happens. A phone call that would come too late is skipped, and does not count as reaching you.
- Copilot agent plugin 0.2.42 has the same change.

## 0.2.45

- The gate waits up to 10 minutes for your answer instead of 45 seconds, when its hook was registered with the longer limit. The plugin registers it with this update. If Pushary's setup installed your hook, run `npx -y pushary@latest setup` once. Until then it keeps waiting 45 seconds.
- A policy that waits longer than 45 seconds is now followed to its end, including what it does when nobody answers.
- One failed check for your answer no longer stops the step. After 30 seconds without a reply from Pushary the gate stops, unless you had already answered. A rule that approves when nobody answers never approves after a failed check.
- When the editor stops the hook, the gate refuses the step and tries to take the question back, so your phone does not keep asking. If the editor ends the hook by force, the question stays open until it expires.
- With phone calls on, the editor's own prompt waits until a call had time to ring, up to 5 minutes.
- Copilot agent plugin 0.2.41 has the same gate, and still waits 45 seconds.

## 0.2.44

- A question somebody else cancelled as the wait ended no longer runs the command under a rule that approves when nobody answers. The gate stops instead.
- When nobody answered and Pushary cannot confirm that the question reached a phone, such a rule refuses the command instead of approving it.
- Copilot agent plugin 0.2.40 has the same changes.

## 0.2.43

- Approval text hides passwords in more commands written for Windows: `.exe` programs, PowerShell variables and commands split over lines in PowerShell. Copilot agent plugin 0.2.39 has the same change.

## 0.2.42

- `pushary` skill 0.14.6, from 0.14.5: when Pushary says the account has no active plan, the agent passes the message on once and asks in the chat instead of retrying. A question only the approvers can answer stays with them. Setup lists every agent id, and the plan facts now say what the trial, Agent Pro, Team, the student plan and Claude Remote Control include. When you signed in to connect, the agent can keep a question open for up to 24 hours.

## 0.2.41

- In GitHub Copilot CLI, a tool from another connector whose name starts with `pushary-` is asked about like any other. Only Pushary's own tools run without a question. The plugin also leaves approvals to Pushary's own Copilot CLI hooks when they are installed, so you are asked once. Copilot agent plugin 0.2.38 has the same change.

## 0.2.40

- Approval text hides the value after a long credential flag given after a space or `=`, in any command (`--pw hunter2`, `--api-key abc`, `--db-password x`). A bare `--password` with a space stays readable, because `mysql` and `psql` read it as a prompt (#5721). Copilot agent plugin 0.2.37 ships the same redaction.

## 0.2.39

- `pushary` skill 0.14.5, from 0.14.4: the night rule for taking the safe default now says it also needs no reply with `handoffAction: "stop"`, matching the guidance Pushary sends with `personNight`.

## 0.2.38

- `pushary` skill 0.14.4, from 0.14.3: when the agent takes the safe default during the person's night, it first closes the question with `cancel_question`, so the question no longer waits for them in the morning. A reply with `handoffAction: "stop"` means stop. If `cancelledByThisCall` is not true it waits once with `wait_for_answer` and follows the answer, and a question still pending means no default.

## 0.2.37

- `pushary` skill 0.14.3, from 0.14.2: when an `ask_user` reply or a `schedule_reminder` result carries `personNight`, it is night for the person and they are likely asleep. The agent does not try to wake them: it works on something else, takes the safe default and lists it, or stops with a short note, and tells them when their night ends.

## 0.2.36

- `agent-plugin/` adds a Copilot CLI `preToolUse` hook (`com.github.copilot/hooks/hooks.json`) that runs the same gate as the VS Code plugin. When Copilot CLI is about to run a command or change a file that your Pushary policy says needs a person, the question goes to your phone and your answer becomes Copilot's allow or deny.
- When Pushary has no opinion, there is no Pushary API key on the machine, Pushary cannot be reached for a verdict, or Node.js is missing, the hook returns empty output and Copilot's own permission flow decides. When a person was owed an answer and none came (no tap in time, "handle it at the computer", no device, a terminal-only rule), the hook answers "ask": Copilot shows its prompt in an interactive session and denies in `-p` and autopilot runs, so an unanswered approval never runs because Copilot was set to allow everything. A failure after the question was created, or a state the gate cannot verify, denies, as it does in VS Code.
- The gate reads Copilot CLI's `toolName` and `toolArgs` (an object, a JSON string, or `apply_patch`'s raw patch text) and answers with its flat `permissionDecision`. Copilot's own Pushary MCP calls (`pushary-*`) and arguments it cannot read are passed through. Questions are labelled "Copilot CLI"; the server still receives these calls as `source: "vscode"`.
- For `source: "vscode"` only, the server maps Copilot CLI's `view` to Read, `glob` to Glob, `grep` and `rg` to Grep, `create` to Write, `str_replace` and `str_replace_editor` to Edit, and `write_bash` and `write_powershell` to Bash with the typed input as the command. Cursor's tool names are unchanged.

## 0.2.35

- `pushary` skill 0.14.2, from 0.14.1: `ask_user` takes PDFs, recordings and a video uploaded with `prepare_attachment`, and links written as https URLs or [label](https://...) open when tapped.

## 0.2.34

- `agent-plugin/` carries its own skill, `pushary-copilot`, in place of the general `pushary` skill. It covers only the OAuth MCP tools the package installs, activates only when the user asks to be notified, steps away or runs Copilot unattended, and walks through four Copilot workflows: asking before an irreversible step, notifying when a long Copilot CLI task ends, choosing between options, and keeping a question open across a long run. The package README and description lead with those workflows. The VS Code plugin at the repository root is unchanged.

## 0.2.33

- `agent-plugin/` is the same Pushary skill and MCP server packaged in the Agent Plugins 1.0.0 format, with a root `plugin.json` and `mcp.json`, for GitHub Copilot CLI and the awesome-copilot marketplace. Its MCP server signs in with OAuth instead of reading `PUSHARY_API_KEY`. The VS Code plugin at the repository root is unchanged.

## 0.2.32

- `pushary` skill 0.14.1, from 0.14.0: the Mac branch points to Branch 4 for the command line, which Branch 3 became when the Windows app branch was added.

## 0.2.31

- `pushary` skill 0.14.0, from 0.13.7: offers the Pushary Windows app on Windows, sends clients with no shell to their connector, offers setup once when Pushary is missing, and lists the current plans.

## 0.2.30

- `git push origin fix_auth:main`, `docker rmi user_auth:v2`, `kubectl set image` and `cargo test user_auth::login` show what follows the colon.
- `DB_PWD: password: x` hides the password again.

## 0.2.29

- The bundled copy of the redaction rules hides a password glued to `-p` in `docker login -pS3cret`, `podman login` and `mongosh -pS3cret` and the other mongo tools, before an approval leaves the machine.

## 0.2.28

- After a `_PWD` key whose value is a command, every password flag is hidden again, not only the first: `DB_PWD: redis-cli -a pw1 -a pw2` showed both passwords from 0.2.24 to 0.2.26, and `pw2` since 0.2.27.
- The bundled copy of the redaction rules hides the password given to `docker login -p x`, `-p=x` or `--password x`, `podman login`, `mongosh -p x` and the other mongo tools, after `redis-cli AUTH`, and in openssl's `-passin=pass:x`, before an approval leaves the machine.

## 0.2.27

- The bundled copy of the redaction rules hides the password of a command written as a `_PWD` value, such as `DB_PWD: redis-cli -a x`. It used to hide only the command word.

## 0.2.26

- The bundled copy of the redaction rules hides openssl passwords given with two dashes (`--password pass:x`), in quotes or on the next line after `\`, and a curl `--user=` password on the next line.

## 0.2.25

- The bundled copy of the redaction rules hides `_PASS`, `_AUTH` and `SSHPASS` keys in config and JSON form, such as `DB_PASS: x`, and a quoted `pass: 'x'`.

## 0.2.24

- The bundled copy of the redaction rules hides `_PWD` keys in config and JSON form, such as `DB_PWD: x` and `"DB_PWD":"x"`.

## 0.2.23

- The bundled copy of the redaction rules hides an openssl `-password pass:` value, `MYSQL_PWD=` and `SSHPASS=`.

## 0.2.22

- The bundled copy of the redaction rules hides curl, mysql and redis-cli passwords in a command split over lines with a shell `\`.

## 0.2.21

- The bundled copy of the redaction rules hides `mysql -pVALUE` passwords and `redis-cli -a` / `--pass` passwords.

## 0.2.20

- The bundled copy of the command rules is brought up to date: PowerShell rules stop at a lone carriage return, and `git.exe` and `bash.exe` are refused like `git` and `bash`.

## 0.2.19

- The bundled copy of the redaction rules is brought up to date: curl commands hide the password after an email address, an empty user or `--user=`, and in every user flag of a command.

## 0.2.18

- The bundled copy of the redaction rules is brought up to date with the CLI 1.9.328 rules. It hides passwords after `PASS=`, `AUTH=` and `PASSPHRASE=`, keys of 32 to 39 letters and digits, and spots JSON web tokens in linear time on long text.

## 0.2.17

- The bundled copy of the redaction rules is brought up to date with the CLI 1.9.327 rules. Hiding a password inside a URL no longer slows down on long hyphen-joined text.

## 0.2.16

- The bundled copy of the redaction rules is brought up to date with the CLI 1.9.325 rules. It adds the check that spots a hidden token in a command head, which the VS Code gate does not use. What the gate sends is unchanged.

## 0.2.15

- The VS Code gate hides 32-character hex keys and base64url tokens (letters, digits, `-` and `_`) in the command it sends to your phone. Before, a 32-character hex key was sent whole every time and a 43-character base64url token most of the time. Ordinary names, UUIDs and timestamps stay readable.

## 0.2.14

- The VS Code gate uses the configured Pushary key when the shell has a placeholder with characters outside the Pushary key alphabet.

## 0.2.13

- The redaction script the gate uses is regenerated from the shared one. It gains one helper the gate does not call, so what the gate sends and blocks is unchanged.

## 0.2.12

- `pushary` skill 0.13.7, from 0.13.6: every Pushary command it gives is written `npx -y pushary@latest …`, and `npx.cmd -y pushary@latest …` in PowerShell, so npm installs the CLI without stopping to ask "Ok to proceed? (y)".
- With no Pushary key, the gate tells you to run `npx -y pushary@latest setup`.

## 0.2.11

- The gate no longer sends a `PUSHARY_API_KEY`, or a key in `~/.pushary/config.json`, that is not a Pushary key. A Pushary key is `pk_`, letters and digits, a dot, and more letters and digits. Any other value is ignored, as if it were not there: the gate reads the next place it looks for a key, the plugin's `.mcp.json` and then `~/.pushary/config.json`. With no Pushary key in any of them it treats Pushary as not configured, as before: reads still run, other gated tools go to VS Code's own confirmation, and it makes no request. A valid `PUSHARY_API_KEY` still wins.

## 0.2.10

- `pushary` skill 0.13.6, from 0.13.5: a risky step, such as a recursive delete, a force-push or a deploy, is no longer described as deny-only on the phone. The Pushary app approves one from 1.0.66 after Face ID or the phone's passcode. The lock screen, an older app and a workspace that requires the keyboard for risky steps still offer only deny and `defer` ("Handle on your machine"). What an agent passes and how it reads `defer` are unchanged.

## 0.2.9

- `pushary` skill 0.13.5, from 0.13.4: on a `select` question, agents pass `allowOther: true` unless their options cover every answer, so you can type your own reply instead of picking the closest option. The Other box shows on the pushary.com decision page and in the Android app from 1.0.64; the iOS app gets it with 1.0.65. Other places you answer show the options as before.

## 0.2.8

- When Pushary already has as many open questions in the session as it allows, the gate asks once instead of three times. The call then goes to VS Code's own confirmation with the reason ("Pushary has too many open questions in this session, so this was not sent to the phone. Approve it here."), or, under a rule that refuses when nobody answers, is refused with the reason. Before, the gate asked three times and refused every call with "Pushary could not create a verifiable approval".

## 0.2.7

- The bundled Pushary skill is 0.13.4, from 0.13.1. One `ask_user` or `wait_for_answer` call waits at most 48 seconds, the server's real limit; it said 55. A question still pending keeps waiting with the same `correlationId`.
- When you ask the agent to call, phone or ring you if it gets stuck, it asks with `ask_user`. Pushary phones only when the reply includes `phoneCall`, and the agent does not promise a call otherwise. It tells you when the call rings in your own time (`ringsAtLocal`), not the UTC `ringsAt`.
- A computer whose key works but has no phone connected pairs one with `npx pushary@latest pair`, which keeps this computer's key. The agent runs it in the background and shows you the link, the QR code and the fingerprint while it waits up to 15 minutes for your phone.
- The gate uses the computer's id from `~/.pushary/machine-id` when it holds a valid UUID, the id the CLI and the Mac app use, so one computer no longer shows up as two. It only reads that file.
- The gate sends a git worktree's main checkout as the repository too, so a rule saved for a repository, a deny included, also applies in its linked worktrees. A rule saved for one worktree still applies there. On Windows the gate recognises the worktrees Git for Windows creates by default.
- The gate's redaction also hides the credential after `Authorization: Basic`, `Token`, `Negotiate` or `NTLM`, not only the scheme word, so a command that carries one shows `authorization: [redacted]`.

## 0.2.6

- The bundled Pushary skill is 0.13.1. It gives the next step for each `status --json` exit code, lists every agent id setup accepts, and keeps the Mac app in charge of the agents it connected.
- An approval the run cannot continue without is still asked after three pushes, wherever you are, instead of waiting in a chat nobody reads.
- Reminders: a body over 180 characters fails the call, and a reminder reaches you on your phone, or only in the Mac app when no phone is connected.
- The skill tells the agent not to say it notified you when nothing was pushed.
- A Partner customer can answer on a Mac they connected from their phone. The skill used to say they could not.

## 0.2.5

- Carries the skill changes since 0.2.4: personal reminders with `schedule_reminder`, questions that stay open until answered, and the current setup and pairing steps.
- The bundled Pushary skill asks each question once, on one channel: in the chat when you are there, through `ask_user` when you are away. It no longer sends a question inside a notification.
- A reversible choice the agent would make anyway, inside the task, is made and listed in its final message instead of asked. An irreversible step, spending money or a decision outside its authority still gets a question.
- A question that closes unanswered is never approval: the agent does not take the step and asks you in the chat instead.
- Notification bodies are kept under 180 characters, where the phone cuts them.

## 0.2.4

- Stop the gated action when a question is missing after withdrawal, instead of treating it as a timeout that can approve the action.

## 0.2.3

- Approval text never hides part of a command. The value after a credential name is hidden only up to the first space, quote or piece of shell syntax, so `echo "password=" && rm -rf ~` and `eval TOKEN="x; rm -rf ~"` both show the `rm`. A private key block is hidden only when it holds nothing but the key.
- Updates hands an approval back to VS Code promptly. The gate no longer waits for a phone answer that Updates never asks for, and it withdraws the phone question before VS Code asks. An answer that arrives in that moment still counts.
- With no phone or other notification channel connected, VS Code's prompt says "No device connected, approve here." instead of naming a delivery mode.
- Approval questions carry the repository and the tool name the gate judged, so routing and repository rules apply to the question as they did to the gate. A file edit is asked about with its full path, so path rules and routing match it. A path longer than 80 characters falls back to the file type instead of making the question fail.

## 0.2.2

- Classify local reads, searches, diagnostics, and terminal/task output inspection as reads under the shared policy.
- Let known read-only tools proceed when no verdict is available; keep the native prompt for other tools.

## 0.2.0

The gate stopped carrying its own copy of the policy engine, and two defects went
with it.

It matched rules on tool NAME alone, so every argument rule was invisible: a
`Bash(rm:*)` deny you had written did nothing here, and `rm -rf` was auto-approved
by a broad `Bash` allow. The same bug was found and fixed in the Cursor gate in
its 0.1.1; this copy still had it. It also had no safe read-only allowlist, so
`git status` reached your phone.

Its mode fetch read an unreachable server as "not halted", which is not the same
thing as "we could not ask". A remote stop that could not be fetched looked like
a clean bill of health.

The gate now asks the server, which runs the same engine as every other client
over the same state, and which distinguishes state it could not establish from
state that says no.

- Argument rules apply, with the same precedence every other agent uses.
- The destructive ceiling applies: a command the classifier flags can no longer
  be auto-approved through a broad rule.
- A policy change takes effect immediately; the on-disk policy cache is gone.
- An unreachable Pushary hands the command to VS Code's own prompt. Nothing is
  ever denied because we could not reach the server.

## 0.1.0

First release.

- `PreToolUse` permission gate for the VS Code agent, routing risky terminal commands to phone approval through your Pushary policy.
- Self-filtering gate script, because VS Code parses but does not enforce a hook `matcher`. Non-matching tool calls return without touching disk or network.
- MCP server wiring for `send_notification`, `ask_user`, `wait_for_answer`, and `cancel_question`.
- Pushary skill and the `/pushary-test` and `/notify-when-done` commands.
- API key resolution from `PUSHARY_API_KEY`, the plugin `.mcp.json`, or `~/.pushary/config.json`, so the plugin works when VS Code is launched from the Dock without a shell profile.
