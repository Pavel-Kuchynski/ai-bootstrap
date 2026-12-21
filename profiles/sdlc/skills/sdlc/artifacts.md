# SDLC artifacts

All artifacts of a ticket live in `.sdlc/<TICKET>/`, where `<TICKET>` is the GitHub issue number (for example, `.sdlc/42/`).

```
.sdlc/<TICKET>/
  discovery/issue.md               # stage 1: the issue text
  discovery/code.md                # stage 2: code discovery and baseline state
  plan.md                          # stages 3-4: the plan, status: draft | approved
  tasks/task1.md, task2.md, ...    # stages 5-6: subtasks, status: todo | in-progress | done
  verification/preflight.md        # stage 7: check that the tasks are done
  verification/final-report-N.md   # stage 8: review reports, N = 1, 2, ...
  ledger.jsonl                     # stage 6: real test runs from run.mjs, including records imported from parallel worktrees
  verification/post-deploy.md      # stage 10: check in the real environment after rollout
.sdlc/_repo/map.md                 # the code map, shared by all tickets (see "Code map")
```

- Every file has frontmatter with the `ticket` and `status` fields. The orchestrator (the `sdlc` skill) uses the statuses to decide which stage to continue from. After task creation, only `sdlc-stage` running `sdlc-implement` changes task status. The implementer records Result and Test runs and returns control for verification.
- Write in English, briefly and to the point. Give code references as `path/to/file.ext:line` and name the function or symbol next to them: line numbers go stale as soon as the code changes.
- Preserve the artifacts of completed stages. The verifier and `sdlc-postdeploy` update the acceptance-criteria checkboxes in `plan.md`. The stage worker records dated working constraints and process notes. At stage 9 the main session records side-finding decisions in "Process notes". If the plan changes after approval, add a "Plan changes" section with the date and reason. Keep the original "Changes" section as the approved list of edits.
- Artifacts belong to whoever creates them (see the matrix below). The main session writes only the stage 9 entries allowed for `sdlc-ship`. For incorrect results in `preflight.md` or `final-report-N.md`, relaunch the responsible subagent.

## Shared specialist rules

These rules apply to `sdlc-explorer`, `sdlc-implementer`, `sdlc-verifier` and `sdlc-reviewer`. For `<settings>`, use the directory containing the installed `skills/` folder (`.agents` for Codex, `.claude` for Claude Code or `.github` for Copilot).

- Do not switch branches or change git state. This includes checkout, switch, reset, stash and commit. If the working copy is on the wrong branch, stop and report it.
- Write only the artifacts assigned to your role in [the ownership table](#who-works-with-which-artifacts). Only the implementer changes project code. For implementation, preflight and review, follow the plan's "Working constraints" as part of your brief.
- Record [Side findings](#side-findings) in your artifact and follow [Handoffs](#handoffs) when returning your result.

### File-specific rules

For the implementer and reviewer, file-specific rules are mandatory. Run `node "$(git rev-parse --show-cdup).ai-bootstrap/rules.mjs" <file> [<file>...]` with paths relative to your current directory. The script path works from any subfolder. Read the entire output and follow it. Continue if it says "No file-specific rules apply". If the script is missing or fails, stop and report it. The reviewer can use the full output provided by the launch hook.

## Handoffs

In Claude Code, before drafting a handoff, the explorer runs `node .ai-bootstrap/hooks/validate.mjs discovery <TICKET>` and the verifier runs `node .ai-bootstrap/hooks/validate.mjs preflight <TICKET>` from the repository root. Exit code 0 means the artifact is consistent, 1 means it needs corrections and 2 means the command could not run. Fix all reported discrepancies together against the evidence, using Edit for discovery, then rerun. Report unresolved blockers. Validation leaves files and retry counts unchanged. The submission hook repeats the checks and verifies freshness against the agent's start time.

Keep the full evidence in the artifact. For routine success, aim for at most 1,000 characters in the message. Identify the ticket and task or stage, outcome, evidence path and section, skipped or failed checks (why and any retry outcome, or "none"), and next action. Leave file lists, command logs and rule lists in the artifact.

Always include the information needed to decide or act, even beyond the target. For questions, blockers, review findings and authorization requests, preserve the relevant evidence, impact, options and exact decision needed. Flag missing evidence explicitly. Never report blocked or incomplete work as successful.

## Environment

- **`.sdlc/` is not committed.** The folder must be ignored. Check with `git check-ignore -q .sdlc/probe` (a path inside the folder: `.sdlc/` in `.gitignore` matches only an existing directory). If the folder is not ignored, add `.sdlc/` to `.gitignore` (if the developer agrees) or to `.git/info/exclude` (local only, does not travel with the clone) and say so. Repeat this check on a fresh clone.
- **`gh`.** Skills call `gh` as is. In Claude Code the session-start hook finds it, says whether it is authenticated, and adds its folder to PATH for Bash when it is only at the Windows install path. If `gh` is not found in the current shell, do not give up: try another shell (PowerShell instead of Bash) and the full path (on Windows usually `C:\Program Files\GitHub CLI\gh.exe`). If that fails, ask the developer to paste the data you need.
- **Branch.** Work happens on the ticket branch. If the branch changed without your knowledge, find the cause before continuing: look at `git reflog` and at hooks in the assistant settings (`.claude/settings*.json`). Do not launch subagents until the cause is clear.
- **Line endings (Windows).** With `core.autocrlf=true` the working copy stores CRLF, while git and CI see LF. This has two effects: formatters and linters that check line endings are red locally on files that are green in CI; and `git status` shows files as modified although `git diff` is empty. How to tell the difference:
  - `git config core.autocrlf` and `.gitattributes` (`eol`, `text`): record them in `discovery/code.md`;
  - an empty `git diff --stat` with a non-empty `git status` is line-ending noise, not real edits;
  - check against the same state as CI: `git -c core.autocrlf=false worktree add <tmp> HEAD` (without `-c`, `git archive` and `worktree` produce CRLF again when `autocrlf=true`), run in `<tmp>`, then `git worktree remove <tmp>`.
  For a project that uses Prettier, first try the local check with `--end-of-line auto`: it ignores line endings, so it is green on a CRLF working copy where the plain check is red. CI's plain `format:check` stays the real gate, so use the LF worktree only when a result is in doubt.
  Take the "how many files are red" numbers in the plan and tasks from a run on the LF copy. If the noise gets in the way, a `.gitattributes` with `eol=lf` is a separate decision for the developer; it is not made silently.
- **Pre-existing changes.** `code.md` records `git status --short` from before the ticket ("Baseline state"). Subagents treat the files listed there as pre-existing: they do not count them as extra changes and do not name them in reports; one line "N pre-existing changes, untouched" is enough. A file from that list that the ticket did change is reported as usual.
- **Hooks (Claude Code).** `.ai-bootstrap/hooks/sdlc-hook.mjs` enforces the mechanical rules in this file and the skills: who writes which artifact, no git state changes in specialist subagents and no delegated stage 9 publication, no tasks before approval, no commit, push or PR before preflight and review pass, no `git add -A`, a public-exposure check of commit, PR and issue texts, and the code map (only the explorer writes its entries, only `repomap.mjs` its stamps, and the explorer is sent back when a place to change is not in a verified area), and the test records: every suite of the "Test suites" map that covers a changed file has a run on the current content before a task is done and before the verifier starts. A denied call names the rule: fix the cause the message gives, and never work around it (writing the file through the shell, another tool). If the rule is wrong for the situation, tell the developer: they can turn off one check with `SDLC_HOOKS_SKIP=<check>` (the denial names it) or all hooks with `SDLC_HOOKS=off`. Other assistants have no hooks: the text rules apply as written.
- **Paths in temporary files.** On Windows, `/tmp` in Bash and in Python or Node are different folders. For temporary files use a path inside the repository that is ignored (for example `.sdlc/<TICKET>/tmp/`) or an absolute Windows path.

## Code map

`.sdlc/_repo/map.md` keeps what earlier tickets learned about the code, so the explorer does not read it again. It lives on this machine, is never committed, and belongs to no ticket. Only `sdlc-explorer` writes it, and only for the code it explored for its ticket: it is never a survey of the whole repository, it grows with the tickets.

```markdown
# Code map

### <area>
- paths: `src/api/**`, `tests/api/**`
Entry: what the area does, its entry points (a file and a symbol, no line numbers), where its tests are and how they run, conventions and traps that apply.
```

- An area name is lowercase letters, digits and `-`. `paths` are globs: `dir/**` is a folder and everything below it, `*` stays inside one folder, a file is its path. Areas may overlap. Test suites go in the entry in the same one-line format as in `code.md`.
- An area `project` holds the repository-wide facts: stack, build and test commands, the "Test suites" lines, the convention files. Its `paths` are the manifests and docs those facts come from.
- An entry holds only what stays true while the area's files do not change. Nothing that belongs to one ticket (places to change, risks, test results): that is `code.md`.
- `node <settings>/skills/sdlc-discovery/repomap.mjs status` says which areas are `valid` (no file of the area changed since its entry was verified), `stale` (and which files changed) or not verified. `repomap.mjs stamp <area>...` records an area as verified on the current content; run it only after you checked the entry against the code, because a stamp makes the next ticket trust it. Only `repomap.mjs` writes `_repo/stamps.json`.
- Use a valid entry as given. The places the plan relies on are still read at `path:line`: the map says where to look, it does not replace looking.

## Side findings

Record actionable problems you notice outside the task, such as vulnerable dependencies, unused packages, outdated documentation or gaps in checks. Use the "Side findings" section of `code.md`, `tasks/task<N>.md`, `preflight.md` or `final-report-N.md`. List at most 5 new items per artifact, one line each. Use "none" for an empty list. Leave out findings from earlier artifacts, tool noise, points the plan already accepts, task summaries and confirmations such as "no defect found" or "pre-existing changes untouched".

Keep operational details in Result. A legacy `[info]` prefix marks a non-actionable note only. Never use it for a risk. At stage 9, `status.mjs --findings` groups similar wording for display and lists unresolved statements by ID. Exact repeats share an ID. Confirm that paraphrases describe the same problem before presenting one decision for them. Record each covered ID in its own Process notes row, e.g. `F-0123456789ab | reject | none`. Use `fix here`, `issue` or `reject`. Wait for direct shipping approval before opening issues. Update the same row with the verified issue number.

Check conditional rules in the installed index using `node .ai-bootstrap/rules.mjs --names <file>` and read matching text with `node .ai-bootstrap/rules.mjs <file>`. A rule with `contains` has no standalone Claude Markdown file. If the index is missing, report that lookup is unavailable before judging a rule absent.

## Public repository

The repository may be public, and the commit and PR text is visible to everyone. Commits, PRs, and issue comments must not contain: infrastructure identifiers (IDs of cloud resources and accounts, internal addresses), ready-made commands that include them, secrets, and tokens. All of this can be kept in `.sdlc/`. In a PR, write what needs to be done without concrete IDs: "attach the authorizer to the route, the commands are with the developer".

## Who works with which artifacts

R reads, C creates, M modifies. Paths are relative to `.sdlc/<TICKET>/`. Each skill and subagent modifies only the artifacts marked with C and M for it.

| Skill / subagent | `discovery/issue.md` | `discovery/code.md` | `plan.md` | `tasks/task<N>.md` | `verification/preflight.md` | `verification/final-report-N.md` | `verification/post-deploy.md` |
|---|---|---|---|---|---|---|---|
| `sdlc-stage` (on behalf of orchestrator) | R | R | R, M ("Working constraints", "Process notes", "Plan changes" sections) | R | R | R | R |
| `sdlc-issue` | C | | | | | | |
| `sdlc-discovery` | R, M ("Ambiguities" section) | C via `sdlc-explorer` | | | | | |
| `sdlc-explorer` | R | C (and `_repo/map.md`, see "Code map") | | | | | |
| `sdlc-plan` | R | R | C | | | | |
| `sdlc-plan-review` | R | R | R, M | | | | |
| `sdlc-tasks` | | R | R, M ("Process notes") | C | | | |
| `sdlc-implement` | | R | R | R, C (fixes), M (`status`) | R (when fixing) | R (when fixing) | |
| `sdlc-implementer` | | R | R | R, M ("Result" and "Side findings" sections) | R (when fixing) | R (when fixing) | |
| `sdlc-preflight` | | | R, M (criteria checkboxes, via `sdlc-verifier`) | R | C via `sdlc-verifier` | | |
| `sdlc-verifier` | R | R | R, M (criteria checkboxes only) | R | R (previous), C | | |
| `sdlc-review` | | | R | | R | C via `sdlc-reviewer`, M ("rejected" marks) | |
| `sdlc-reviewer` | R | | R | R | | R (previous), C | |
| `sdlc-ship` (main session) | R | R | R, M ("Process notes") | R | R | R (latest) | |
| `sdlc-postdeploy` | R | | R, M ("Process notes" section, post-deploy checkboxes) | | R | | C |
