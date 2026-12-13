# SDLC measurement baseline

The ticket 102 reports in `docs/reports.md` are the historical reference. On copies of the main JSONL, its nine subagent files, and the earlier explorer file, `usage-report.mjs` gives the following baseline in estimated units.

| Scope | Estimated units |
|---|---:|
| Main session | 4,146,587 |
| Nine subagents linked to the main session | 3,311,873 |
| Ticket 102 explorer in a separate session at 14:37 UTC | 903,975 |
| Known total | 8,362,435 |
| Known total excluding the main session's disputed post-deploy segment | 6,793,976 |

The 15:08 explorer is still unattributed. The two task 2 stop blocks preceded the first edit of that task's Result. Task 3 addressed exactly the two minor comments from a passing review. During the second review, the first reviewer handed back a success report before writing its file. The parent requested a retry after observing that the file was missing.

## Run the report

In a separate analysis session, copy the main JSONL and all relevant subagent JSONLs. Pass the main copy first and one final copy of each worker transcript. Keep the original `agent-<id>.jsonl` filenames for older logs without an embedded `agentId`.

```sh
node .ai-bootstrap/hooks/usage-report.mjs <main-copy> <subagent-copy>...
```

The report attributes stages using `Skill` calls and the `SDLC skill:` line in briefs. Older logs may show `(start)`. The weights are input 1, output 5, cache read 0.1, 5-minute cache write 1.25, and 1-hour cache write 2. The activity counts do not enter this calculation.

Check **Subagent log coverage** before comparing totals. The report matches successful `Agent` and legacy `Task` launches and incoming sender IDs in the main log against supplied worker logs with assistant usage. Missing IDs, unmatched launches, unreadable files and files without usage make coverage incomplete. Totals and rejections then cover only the available records. A log with no identifiable launches cannot establish that all workers were included.

## Read activity and handoffs

The main and subagent tables count user-side deliveries. Serialized characters use JavaScript `JSON.stringify(value).length` (UTF-16 code units), including JSON quotes and escapes. The surrounding transcript row is excluded.

| Category | Value measured |
|---|---|
| Incoming agent messages | The entire text string beginning with `<agent-message>` or its attributed form, including the optional `Another Claude session sent a message:` prefix, tags, sender and body |
| Task notifications | The entire text string beginning with `<task-notification>`, including tags |
| Tool results | The entire `tool_result` block including type, tool ID, content and any error metadata |

Each standalone string or text block is classified once. A message quoted inside a notification or tool result stays in that category. The report skips repeated row UUIDs and tool result IDs within each transcript. Character counts measure delivered text and metadata. Use token totals to assess savings.

Rejected handoffs include `PreToolUse:SubagentHandback` hook errors and older `SubagentStop` blocking attachments. A repeated tool ID for the same agent counts once across snapshots, with the row UUID as a fallback. A new attempt with the same reason counts again. Without either ID, separate events cannot reliably be deduplicated. Each distinct reason counts once per attempt, so summing the reason rows can overstate the number of retries. Only fixed reason labels appear. Unknown diagnostics use `other hook rejection`. The report uses the launch role when available, then the SDLC stop check, otherwise `unknown`.

## Compare similar tickets

Ticket 103 had 33 linked worker logs, 1,919,925 main units and 4,847,372 subagent units. The main log contained 44 incoming messages (176,731 serialized characters), 59 tool results and two task notifications. Five handoffs were rejected across discovery (2), implementation (2) and verification (1). The explorer's first attempt failed two checks, so the reason rows sum to six.

For the next two or three tickets of similar scope, record the following per ticket. Separate post-deploy follow-up and use the same stages for each comparison.

| Source | Record |
|---|---|
| Usage report | Coverage, main units, incoming message count and characters, turns and units by role, rejected attempts by role and reasons by agent |
| Task and verification history | Fix rounds, counting each cycle of corrections and re-verification once |
| Review reports | Distinct major findings first caught in review, counting a repeated open finding once |

Compare reductions in message volume and retries alongside measured units, fix rounds and major findings. Check that evidence for each acceptance criterion is still present.

### Routine implementation handoffs

For each completed task, pair the implementer's report in the main session with the coordinator's relay to the stage agent. Measure the two deliveries once each. Keep questions, blockers, review findings and approval requests separate. Record which tasks you excluded and why.

1. Run the full report to establish coverage. On a copy containing only the selected incoming reports, use the usage report's main incoming character count. A filtered copy cannot establish coverage or token savings.
2. For relays delivered as plain coordinator text in stage logs, sum `JSON.stringify(text).length` on those deliveries including the wrapper. These are outside the report's incoming agent message category. Avoid counting the corresponding outgoing `SendMessage` calls again.
3. Divide combined characters by the number of paired tasks. Target a 50% reduction against comparable tasks. Check each Result against "Done when", reconcile skips and retries, and track findings missed until review or later. Confirm minor findings reach shipping.

In a replay of ticket 103 tasks 3–5, short example reports and relays replaced the original bodies inside the same wrappers. The relays included example hook digests. Task 1 reported its own status edit, task 2 skipped a local check and tasks 6–8 reported blocked edits, so these were excluded.

| Serialized characters | Original | Replay |
|---|---:|---:|
| Three incoming reports | 12,596 | 4,274 |
| Three delivered relays | 2,759 | 1,157 |
| Combined per task (rounded) | 5,118 | 1,810 |

The replay reduced volume by 64.6%. It retained retry context, the request to check Red evidence, the reminder to preserve existing edits and the documentation finding for shipping. The permission gap first caught in review remains a check on quality. Only a live comparison can measure changes in agent behavior, token usage and missed findings.

## Hook snapshots and ticket 102 context

When `SDLC_HOOKS_LOG=1`, SubagentStop reads `agent_transcript_path` if provided and records a cumulative usage snapshot; `log-summary.mjs` displays only the latest snapshot for each agent id. Missing paths or usage are left unreported, not estimated as zero. Claude Code's hook fields are documented at https://code.claude.com/docs/en/hooks.

The first implementer used 89 turns. Its file reads returned about 150,000 characters, versus 20,000 from test and lint commands. That supports revisiting task size and targeted reads before changing test output. [Ruff's formatter documentation](https://docs.astral.sh/ruff/formatter/#conflicting-lint-rules) advises against enabling `COM812` alongside the formatter.

The benchmark project's local settings disable the inherited Postman plugin, and six project agent descriptions have had their examples removed. The project has no separately configured MCP servers. Use a fresh Claude Code session to measure the new configuration. The intended 20–25% savings, compaction recovery and stage handoffs still need a comparable live ticket run.
