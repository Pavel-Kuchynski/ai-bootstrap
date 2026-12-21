# ai-bootstrap

A catalog of agents, skills and rules for AI assistants, grouped into profiles.

## Install from GitHub

You need Node.js 20+, npm and Git with read access to [Pavel-Kuchynski/ai-bootstrap](https://github.com/Pavel-Kuchynski/ai-bootstrap). Run this command from the root of the repository where you want to install the profiles.

```bash
npx --allow-git=all github:Pavel-Kuchynski/ai-bootstrap install developer
```

`npx` runs the CLI directly from GitHub. The first install asks which AI tools you use, then installs the `developer` skills for the selected tools. npm 12 requires `--allow-git=all` to allow Git dependencies.

Keep the `github:Pavel-Kuchynski/ai-bootstrap` argument in every `npx` command. Running `npx ai-bootstrap` can download an unrelated package from npm.

### Manage profiles

```bash
# List available profiles
npx --allow-git=all github:Pavel-Kuchynski/ai-bootstrap list

# Preview a Claude Code installation without writing files
npx --allow-git=all github:Pavel-Kuchynski/ai-bootstrap install developer --target claude --dry-run

# Check installed profiles and local changes
npx --allow-git=all github:Pavel-Kuchynski/ai-bootstrap status

# Apply upstream changes to installed profiles
npx --allow-git=all github:Pavel-Kuchynski/ai-bootstrap sync

# Remove a profile or use --all to remove everything
npx --allow-git=all github:Pavel-Kuchynski/ai-bootstrap uninstall developer
```

### Upgrading from the retired `base` profile

If `status` lists `base` explicitly, run `npx --allow-git=all github:Pavel-Kuchynski/ai-bootstrap uninstall base` first. This removes the retired profile and updates any remaining profiles. If you inherited it through another profile, run `sync`. Both paths remove the managed generic reviewer and engineering rules. Use `--dry-run` to preview changes.

## Choosing tools

On the first installation the CLI asks which AI tools are used in the repository and installs files only for them:

```
Which AI tools do you use in this repository?
  1) Claude Code / CodeMie Code (.claude/)
  2) GitHub Copilot (.github/)
  3) AGENTS.md only (rules for Cursor and other agents)
  4) OpenAI Codex (.agents/skills/, .codex/agents/, AGENTS.md)
Enter numbers separated by commas (e.g. 1 or 1,3):
```

The choice is saved in `.ai-bootstrap.lock.json`, and the following `install` and `sync` commands use it. You can change the choice with `--target`, for example `install developer -t claude,copilot`: files for tools that were removed from the list will be deleted. Without a terminal (CI, scripts) `--target` is required.

### Using Codex

Run this in the repository where you want to use the skills.

```bash
npx --allow-git=all github:Pavel-Kuchynski/ai-bootstrap install developer --target codex
```

Start a new Codex session in that repository and try `$debug` with a failing test. The `architect` and `sdlc` profiles also install [custom subagents](https://developers.openai.com/codex/subagents/). Their TOML files point to the corresponding [project skills](https://developers.openai.com/codex/skills/). Codex uses its own model and tool settings. The installer leaves `.codex/config.toml` untouched.

If you previously selected `agents-md` for Codex, rerun `install` with your existing profile and `--target codex`. Include every other target you want to keep, for example `--target claude,codex`. Both `codex` and `agents-md` use the same managed block in `AGENTS.md` when a profile provides rules.

## Where things are installed

| What | `claude` (Claude Code, CodeMie Code) | `copilot` (GitHub Copilot) | `agents-md` (rules only) | `codex` (OpenAI Codex) |
|---|---|---|---|---|
| Agents | `.claude/agents/<name>.md` | `.github/agents/<name>.agent.md` | — | `.codex/agents/<name>.toml` |
| Skills | `.claude/skills/<name>/` | `.github/skills/<name>/` | — | `.agents/skills/<name>/` |
| Rules without `paths` | `.claude/rules/<name>.md` | block in `.github/copilot-instructions.md` | block in `AGENTS.md` | block in `AGENTS.md` |
| Rules with `paths` | `.claude/rules/<name>.md` with `paths:` + hook in `.claude/settings.json` | `.github/instructions/<name>.instructions.md` with `applyTo:` + `.ai-bootstrap/rules.mjs` | `.ai-bootstrap/rules.mjs` + instruction in `AGENTS.md` | `.ai-bootstrap/rules.mjs` + instruction in `AGENTS.md` |
| Profile `hooks` | `.ai-bootstrap/hooks/` + hooks in `.claude/settings.json` | — | — | — |

Target paths are defined in `src/targets.js`. A new target is added there too.

For Copilot, an agent keeps only `name` and `description`: tool and model names differ between Claude Code and Copilot, so `tools`/`model` are not carried over.

If `AGENTS.md` or `copilot-instructions.md` already exist, ai-bootstrap manages only the block between `<!-- ai-bootstrap:begin -->` and `<!-- ai-bootstrap:end -->` and leaves the rest of the file untouched.

## Rules for files the agent edits

A rule can have a `paths` field in its frontmatter: a list of globs. Then it applies only to matching files and takes no context while the agent isn't working with them:

```markdown
---
description: Python conventions
paths:
  - "**/*.py"
  - "**/*.pyi"
---
```

A rule can also have `contains`: a regular expression, best in single quotes so backslashes stay as they are. The rule then applies only to matching files whose content matches it, and to files that do not exist yet. The hook judges an edit by the content on disk plus what the edit writes. Copilot matches only `applyTo` globs, so for Copilot the condition is written at the top of the rule text.

```markdown
---
description: AWS conventions for Python
paths:
  - "**/*.py"
contains: '\b(boto3|botocore)\b'
---
```

The `sdlc` profile ships such rules for TypeScript, JavaScript (including async code that updates the UI), frontend DOM code, CSS and Python, including Python rules for AWS Lambda code (AWS, logging, naming, error handling, SQS, testing, review). The old `globs` field is rejected with an error: rename it to `paths`.

For `python-lambda-sqs`, the script checks candidate files for consumer code. A queue declaration or stack assertion alone does not require the rule. A file that also handles SQS events still gets it. Planning output and preflight facts explain uncertain matches per file. Only required rules appear in `--names` and the preflight comparison.

For such rules, `.ai-bootstrap/rules.mjs` and the index `.ai-bootstrap/rules.json` are installed into the repository:

```bash
node .ai-bootstrap/rules.mjs src/server.ts docs/api.md   # rules for these files
node .ai-bootstrap/rules.mjs --names src/server.ts        # only the rule names, one line per file
node .ai-bootstrap/rules.mjs --list                      # all rules with their files and globs
node .ai-bootstrap/rules.mjs --check                     # rules that match no file of this repository
```

`--check` is information only and exits with 0: a rule for a language the repository does not use (for example TypeScript in a Python project) is expected to match nothing. It needs a git repository, because it reads the file list from `git ls-files`.

`install` and `sync` also warn about a rule whose glob starts with a folder that does not exist in the repository (for example `miniature-ai-guide/backend/**` in a repository whose root is already `miniature-ai-guide`): such a rule can never apply. Globs that start with a wildcard (`**/backend/**`, `*.py`) are never reported. Use `**/<folder>/**` for a folder whose position in the repository may differ.

The examples assume the repository root as the current folder. Both `AGENTS.md` and the [SDLC file-specific rules](profiles/sdlc/skills/sdlc/artifacts.md#file-specific-rules) use `node "$(git rev-parse --show-cdup).ai-bootstrap/rules.mjs" <file>` so the lookup works from any subfolder.

- **Claude Code.** A `PreToolUse` hook on `Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell` is added to `.claude/settings.json`. Before an edit, the hook takes the path from `tool_input.file_path` and passes the matching rules to the agent via `additionalContext`. Each rule is passed once per agent: the main conversation and every subagent get it once (subagents share the session ID, so the hook also keys on `agent_id`). Claude Code shows a hook's context inline only up to 10,000 characters and saves a longer one to a file, so rules above about 9,500 characters are not passed: the hook denies the first edit and names the `rules.mjs <file>` command, whose output arrives in full. When the agent runs `rules.mjs` with files (the hook sees the shell command), those rules count as passed, so an agent that reads them first, as the SDLC agents do, gets them once and is never denied. An error in the hook does not block the edit. A rule with `contains` gets no native `.claude/rules/` file, because Claude would load it for every path match. The rest of `settings.json` is not changed: ai-bootstrap's own hook is found by the `.ai-bootstrap/` path in its command.
- **CodeMie, Codex, etc. (AGENTS.md).** Per-file rules are not inserted into `AGENTS.md`. Instead, it contains an instruction to call the script before editing, plus a list of rules with their globs.
- **Copilot** applies `applyTo` itself. The script is installed too, so agents that look rules up by file path can call it.
- **SDLC agents.** `sdlc-implementer` and `sdlc-reviewer` must run the script for the files they create, change or review and follow its output. They stop and report if the script is missing. The implementer records the `--names` output in the task's "Rules applied"; the verifier compares it with the script through the preflight fact sheet and never reads the rule texts.

The glob is relative to the repository root: `**`, `*`, `?`, `{a,b}`. A glob without `/` is also matched against the file name in any folder, so `*.ts` works like `**/*.ts`. Node.js is required in the agent's environment.

## The `developer` profile

These nine skills run in the current session without delegation or an SDLC ticket. Both `developer` and `architect` install independently. Choose Claude Code, Copilot or Codex for their skills. The rules-only `agents-md` target receives no files from either profile.

| Skill | Example request |
|---|---|
| [commit-message](profiles/developer/skills/commit-message/SKILL.md) | Write a commit message for the staged diff. |
| [debug](profiles/developer/skills/debug/SKILL.md) | Find out why this test fails only in CI. |
| [write-tests](profiles/developer/skills/write-tests/SKILL.md) | Add a regression test for expired sessions. |
| [test-execution](profiles/developer/skills/test-execution/SKILL.md) | Run the affected suites and explain any failures. |
| [review-docs](profiles/developer/skills/review-docs/SKILL.md) | Check the setup guide against the current CLI and report discrepancies. |
| [python-workflow](profiles/developer/skills/python-workflow/SKILL.md) | Review the Python diff, then fix only the timeout handling. |
| [javascript-frontend-engineering](profiles/developer/skills/javascript-frontend-engineering/SKILL.md) | Prevent a late API response from replacing the current view. |
| [github-actions](profiles/developer/skills/github-actions/SKILL.md) | Diagnose the failing test job and check its path filters. |
| [pull-request](profiles/developer/skills/pull-request/SKILL.md) | Draft a PR description from this branch. |

Use `write-tests` for work previously handled by `test-writer`. Run [sync](#manage-profiles) to update an existing installation. It removes the old managed agent from Claude Code and Copilot. A locally edited copy triggers a conflict so you can preserve your changes.

The `sdlc` profile inherits these skills and adds independent ticket review. The `miniature_guide` profile extends `sdlc` with Miniature AI Guide backend, frontend and delivery rules and the [guide-wiki](profiles/miniature_guide/skills/guide-wiki/SKILL.md) skill.

## The `architect` profile

Choose one or more targets for the architect skills and agents.

```bash
npx --allow-git=all github:Pavel-Kuchynski/ai-bootstrap install architect --target claude,copilot,codex
```

Invoke the `architect` skill in the main assistant session with an idea, brief, or issue link. The orchestrator routes work to one specialist per stage and relays their questions and results. You can stop at a plan, request drafts or ask for publication.

Each architect agent loads one stage skill. Edit the stage's `SKILL.md` for specialist instructions, permissions and handoffs. The [architect skill](profiles/architect/skills/architect/SKILL.md) controls stage order and dispatch.

| Stage skill | Sub-agent | Output |
| --- | --- | --- |
| `architect-intake` | `architect-analyst` | Requirements and source references |
| `architect-discovery` | `architect-explorer` | Code evidence, affected components, and tests |
| `architect-clarify` | `architect-facilitator` | Decisions and questions for the user |
| `architect-plan` | `architect-planner` | Implementation plan and ordered work items |
| `architect-issues` | `architect-drafter` | Read-only issue preparation and duplicate checks |
| `architect-publish` | `architect-publisher` | Permission checks, authorized tracker writes and verified results |

## The `sdlc` profile

A draft framework that takes a GitHub issue from reading the ticket to a pull request. It extends `developer`. The [sdlc skill](profiles/sdlc/skills/sdlc/SKILL.md) coordinates the workflow in the main session. It launches [sdlc-stage](profiles/sdlc/skills/sdlc/stage.md) to determine the current stage from `.sdlc/<TICKET>/` and starts a fresh stage session for each step except shipping.

Each SDLC agent declares its name, tools and model and loads one role file from the installed skills. Claude Code uses the agent name to select hooks. Edit the stage steps in `SKILL.md`, the specialist instructions in the linked file alongside it, and shared rules in [artifacts.md](profiles/sdlc/skills/sdlc/artifacts.md). Each specialist reads its own instructions directly so it can work independently of the stage session.

To opt in, ask the SDLC session to implement the ticket in parallel before it splits the approved plan into tasks. Stage 6 can launch two dependency-ready tasks with disjoint file scopes in separate Git worktrees when the assistant supports concurrent subagents. The stage coordinator integrates both changes and checks the combined evidence before preflight. Eligible tasks declare their exact file paths in `parallel_paths`. Follow the [parallel implementation instructions](profiles/sdlc/skills/sdlc-implement/SKILL.md#parallel-implementation) for retries and integration.

| # | Skill | Specialist | Artifact |
|---|-------|----------|----------|
| 1 | `sdlc-issue` | — | `discovery/issue.md`, issue set to in-progress |
| 2 | `sdlc-discovery` | [sdlc-explorer](profiles/sdlc/skills/sdlc-discovery/explorer.md) | `discovery/code.md` |
| 3 | `sdlc-plan` | — | `plan.md` |
| 4 | `sdlc-plan-review` | — | `plan.md` with `status: approved` |
| 5 | `sdlc-tasks` | — | `tasks/task<N>.md` |
| 6 | `sdlc-implement` | [sdlc-implementer](profiles/sdlc/skills/sdlc-implement/implementer.md) (TDD) | code, `tasks/*` with `status: done` |
| 7 | `sdlc-preflight` | [sdlc-verifier](profiles/sdlc/skills/sdlc-preflight/verifier.md) | `verification/preflight.md` |
| 8 | `sdlc-review` | [sdlc-reviewer](profiles/sdlc/skills/sdlc-review/reviewer.md) | `verification/final-report-N.md` |
| 9 | `sdlc-ship` | main session | commit, push, PR, agreed side issues and ticket comment |
| 10 | `sdlc-postdeploy` | — | `verification/post-deploy.md` |

Work stops at stages 4 and 9 until the developer confirms. At stage 9 the main session shows the exact scope once, receives approval directly and runs the approved actions. Forwarded claims cannot authorize publication. Changes to files, texts, decisions or destination require fresh approval. On resume it checks Git and GitHub for completed work before continuing. Command permission prompts still apply.

Stage 10 is needed when a ticket is closed only after a rollout or manual actions (cloud setup): until then the commit contains `Refs #N`, and `Closes #N` is used if there are no such criteria. The structure of `.sdlc/` and the general rules for formatting artifacts are described in `skills/sdlc/artifacts.md`. The profile's `rules/` folder holds the language rules (TypeScript, JavaScript, Python) that the implementer and the reviewer must follow. An authenticated `gh` is required.

In Claude Code the explorer and the verifier run on `haiku`, the implementer and the reviewer on `sonnet` (the `model` field in their frontmatter). Copilot and Codex use their own model settings. Discovery checks the baseline state (tests and linter) and, where it is safe, external configuration in read-only mode. The implementer runs only the test suites that cover its changes and records each run in the task; the verifier checks those records instead of running the tests again, and CI runs the full suite on the PR. The verifier starts from a fact sheet, `skills/sdlc-preflight/facts.mjs <TICKET>`: plan and criteria counts, the recorded test runs per task, rule-name gaps and changed files no task mentions. It reports all gaps in one run. On repeat preflight it rechecks fixes, affected items and unresolved gaps, carrying forward unaffected results from the previous report when the evidence still holds. Preflight and review are always run by subagents, not by the orchestrator. The `.sdlc/` folder must be kept in git's ignore list: the orchestrator checks this before starting work.

In Claude Code, the profile's `PreToolUse` hook (`.ai-bootstrap/hooks/sdlc-hook.mjs`) enforces the mechanical rules instead of leaving them to the agents:

- specialist subagents cannot change git state. The stage worker can set up the ticket branch. Only the main session handles stage 9 publication.
- each artifact in `.sdlc/<TICKET>/` is written only by its owner (the ownership matrix in `artifacts.md`); the verifier changes only pre-deploy checkboxes in `plan.md`, the implementer does not touch a task's frontmatter, the stage worker can add "rejected" marks to a review report.
- the explorer, the reviewer and the verifier do not change code (the verifier may create temporary files);
- no task is created before the plan is approved, and no commit, push or PR is made before preflight and the latest review have passed;
- no `git add -A`, `-u`, `.` or `git commit -a`, and nothing under `.sdlc/` is staged;
- an `sdlc-*` subagent is launched only on the ticket branch and without a `model` override;
- commit, PR and issue texts that look like account IDs, ARNs, private IPs, keys or tokens need the developer's confirmation.

The same script also checks the subagents' output, so the orchestrator does not have to:

- `SubagentStop` sends `sdlc-implementer` back, at most twice per task, while the task in progress has an empty "Result", no recorded test run, no Red or Green run for a task that adds a test, a suite that covers one of its changed files without a run on the current content, or a "Rules applied" line that differs from `rules.mjs --names`;
- `PreToolUse` on `Agent` does not launch `sdlc-verifier` while a task is not `done`, records no run, or a suite that covers a changed file has no run on the current content; `SubagentStart` gives the verifier the `facts.mjs` fact sheet;
- `SubagentStart` gives `sdlc-explorer` the git, line-ending and manifest facts of the baseline and a tool-call budget; `SubagentStop` sends it back, at most twice, for a missing section of `code.md`, a place to change without `path:line`, a "Test suites" map the hooks cannot read, or more than 5 side findings;
- `SubagentStart` gives `sdlc-reviewer` the changed files, the report number to write and the `rules.mjs` output (only the rule names when the texts exceed 9,000 characters);
- `SubagentStop` sends the verifier and the reviewer back, at most twice per run, while their report is missing, left over from an earlier run, lacks a section, or has a status that contradicts its items (`passed` with unchecked items or open major comments, `changes-requested` with only minor ones).

The counters and start times live in `.sdlc/<TICKET>/tmp/hook-state.json`. For the orchestrator, the hook also:

- reports the environment at `SessionStart`, on a ticket branch or with `.sdlc/` present: the branch and ticket, whether `.sdlc/` is ignored, whether `gh` is found and authenticated, `core.autocrlf` and the `.gitattributes` eol rules. When `gh` is only at its Windows install path, its folder is added to PATH for Bash through `CLAUDE_ENV_FILE`;
- adds the ticket's status line to each of the developer's prompts (`UserPromptSubmit`, not on subagent notifications), from `skills/sdlc/status.mjs`;
- checks each actionable side finding against its decision before `git commit`. `status.mjs --findings` lists pending IDs. The shipping helper checks the same list, the latest reports and pending file scope before asking for approval.
- reminds the agent to verify closure and label ownership. `gh issue view <TICKET> --json number,state,labels | node <settings>/skills/sdlc/status.mjs <TICKET> --closure` reports the next check without changing GitHub. The hook also warns about changing the working directory with `cd`.
- says at `SessionStart` whether the hook log is on.

Record each test or lint run with `node <settings>/skills/sdlc-implement/run.mjs <kind> --task <N> [--suite <name>] -- <command>`. The assigned task must be in progress. The wrapper can infer a single active task outside parallel worktrees. Use `--global` for an unrecorded check. The wrapper forwards the output and exit code, writes the task Result and appends evidence to `.sdlc/<TICKET>/ledger.jsonl`. Use `Red --task <N> --reproduction "<reason>"` to preserve a late replay. Setup failures and late replays cannot establish the original Red before Green.

The suite map in `discovery/code.md` identifies inputs. For example, a suite that never consumes its README can use this entry.

```text
- backend: pytest backend - covers `backend/**` - excludes `backend/README.md`
```

Exclusions apply to literal Markdown paths in that suite only. Shared inputs remain covered. The fingerprint includes the suite definition and the changed files it covers. The wrapper flags inputs changed during a run. Parallel integration imports the worker records and checks on the combined checkout can detect stale inputs. Freshness and test success are separate checks.

Claude Code checks task assignment before delegation and saved evidence at handoff, completion and preflight. A stage agent can reopen a task with missing historical evidence for a targeted repair. Keep the original ledger entries. The verifier evaluates the expected failure and retry sequence. When a plan cites `discovery/issue.md:<line>`, the reviewer must cite an issue line and describe a counterexample in the review summary.

The two decisions that belong to the developer go through Claude Code's permission prompt: the hook answers `ask` when the plan is set to `status: approved`, and for `git commit`, `git push` and `gh pr create` on a ticket branch once preflight and review have passed.

`node <settings>/skills/sdlc/status.mjs [<TICKET>] [--findings]` prints the same status line and the side findings for any assistant; the ticket defaults to the one in the branch name. The hook does nothing in a repository without `.sdlc/`; the ticket gates apply only on a ticket branch (`<type>/<TICKET>-<slug>`) whose `.sdlc/<TICKET>/` exists. `SDLC_HOOKS=off` in the environment turns it off; `SDLC_HOOKS_SKIP=<check>[,<check>]` turns off single checks, by the names a denial and the log show (`side-findings`, `verifier-launch`, `ship-gate`, `sdlc-implementer-stop`, ...). An error in the hook never blocks a tool call. For Codex, use `.agents` for `<settings>`. The `codex`, `copilot` and `agents-md` targets rely on written instructions for these checks. The installer registers the SDLC hooks only for Claude Code.

Every artifact keeps a "Side findings" section, and before the commit the orchestrator shows the developer a summary of them. Manual steps from the plan are immediately opened as separate issues. The plan's assumptions about the environment are verified with a command before approval, and `artifacts.md` describes how to tell line-ending noise (`core.autocrlf`) from real edits on Windows. Small tickets are not split into many tasks.

### Running the SDLC with the hook log

The hook log shows what the hooks did during a ticket: which checks denied a call, asked you, sent a subagent back or added context, how long each hook took, and whether a hook failed. A failed hook lets the call through, so without the log a failure goes unnoticed. Use it to pilot the hooks on a real ticket and to tell a real catch from a false positive. It is available in Claude Code only, because the other targets have no hooks.

1. **Install the profile for Claude Code** in the target repository, or `sync` an existing install so the hooks are current:

   ```bash
   npx --allow-git=all github:Pavel-Kuchynski/ai-bootstrap install sdlc --target claude
   ```

2. **Turn the log on** with the environment variable `SDLC_HOOKS_LOG=1`. Either for every session in this repository, in `.claude/settings.local.json` (your personal settings; keep the file out of git):

   ```json
   { "env": { "SDLC_HOOKS_LOG": "1" } }
   ```

   or for one session, when you start Claude Code:

   ```bash
   SDLC_HOOKS_LOG=1 claude                   # Bash
   ```

   ```powershell
   $env:SDLC_HOOKS_LOG = '1'; claude         # PowerShell
   ```

   Start a new session after changing the setting.

3. **Work on the ticket as usual**, for example "pick up issue 42" or `/sdlc 42`. Each call of the SDLC hook and the rules hook appends one JSON line to `.sdlc/hook-log.jsonl`. The log starts once `.sdlc/` exists: stage 1 creates it, so the very first session start of a new ticket is not recorded. The file is under `.sdlc/`, which git ignores; it is shared by all tickets, and each line names its ticket.

4. **Read the summary** at any point, from the repository root:

   ```bash
   node .ai-bootstrap/hooks/log-summary.mjs                    # the whole log
   node .ai-bootstrap/hooks/log-summary.mjs --ticket 42        # one ticket
   node .ai-bootstrap/hooks/log-summary.mjs --since 2026-12-09 --last 30
   ```

   It prints four sections:
   - **Hook calls:** calls per hook, event and tool, with the average and 95th-percentile duration in milliseconds. The duration is the time inside the hook; Node start-up adds about 100–200 ms per call on Windows;
   - **Decisions per check:** for each check (`git-state`, `ownership`, `ship-gate`, `implementer-stop`, `rules`, ...), how often it denied, asked, blocked, added context or let a note through, per agent;
   - **Errors:** hook failures that let the call through;
   - **Latest denials, prompts and blocks:** each with the first line of its message.

   To judge a decision, compare its message with what the agent was doing. A denial the agent could not act on, or a block repeated with the same message, is a false positive worth reporting.

5. **Turn the log off** by removing the variable, and delete `.sdlc/hook-log.jsonl` when you no longer need it.

Each line has `ts`, `hook` (`sdlc` or `rules`), `event`, `tool`, `agent` (`null` for the main conversation), `ticket`, `ms` and `results`: one `{ check, decision, detail }` per check that acted (`deny`, `ask`, `block`, `context`, `note`, or `mark` when the rules hook saw a `rules.mjs` run). A call with no decision has empty `results`. A failure is a line with `error` instead. The details hold the first line of each hook message, which may name files, commands and branch names, so share the log only after you have read it.

## Lock-файл и конфликты

The target repository gets `.ai-bootstrap.lock.json`: the installed profiles, targets, and hashes of all written files. Commit it. It is used to:

- let `sync` and `uninstall` know which files belong to ai-bootstrap, and remove the extra ones;
- avoid overwriting files that were modified by hand or foreign files at the same paths. The command fails and writes nothing until `--force` is passed.

## Repository structure

```
profiles/
  <profile>/
    manifest.json        # profile manifest
    agents/<name>.md     # subagents (frontmatter: name, description, tools, model)
    hooks/               # Claude Code hook scripts (manifest "hooks"), copied with helpers to .ai-bootstrap/hooks/
    agents/scripts/      # scripts for agents; sdlc/agents/scripts/rules.mjs (rule lookup by file path) is copied into the target repository
    skills/<name>/SKILL.md (+ any auxiliary skill files, e.g. sdlc-preflight/facts.mjs, the verifier's fact sheet, sdlc/status.mjs, the ticket status, and sdlc-implement/run.mjs, the test-run recorder)
    rules/<name>.md      # rules (frontmatter: description, paths — optional list of globs, contains — optional content regex)
schemas/manifest.schema.json
src/                     # CLI and installer, no external dependencies
test/
```

### Manifest

```json
{
  "$schema": "../../schemas/manifest.schema.json",
  "name": "developer",
  "description": "Everyday development skills",
  "version": "0.2.0",
  "skills": ["skills/write-tests", "skills/test-execution"]
}
```

- `name` must match the profile folder name.
- Paths are relative to the profile folder.
- `extends`: parent profiles are installed first. An agent, skill, or rule with the same name in a child profile overrides the parent's.
- `hooks`: Claude Code hooks. The profile's whole `hooks/` folder is copied to `.ai-bootstrap/hooks/`, and each entry is registered in `.claude/settings.json` as `node "$CLAUDE_PROJECT_DIR/.ai-bootstrap/<script>" <event>` for `event` (`PreToolUse`, `PostToolUse`, `SubagentStart`, `SubagentStop`, `SessionStart`, `UserPromptSubmit`, `Stop`) and `matcher`. Other targets get no hooks.
- `settings`: top-level keys written into `.claude/settings.json`, for example `{ "subagentPromptCacheTtl": "5m" }`. Other targets get no settings. ai-bootstrap adds a missing key and updates a key it added. It removes a key it added when the profile stops setting it, or on uninstall. A key that already had the same value before the install is left alone and is never removed. A key with another value, or one you changed after ai-bootstrap set it, stops the install with a conflict (use `--force` to overwrite). `hooks` cannot be set here.
- Names (agent or rule file, skill folder) use kebab-case. If `name` is specified in frontmatter, it must match the file or folder name.

### Adding a profile

1. Create `profiles/<name>/manifest.json` and the files.
2. `npm run validate`: checks all profiles and renders them for all targets.
3. `npm test`.

### Test a local checkout

Use `npm link` to run the CLI from your working copy while developing ai-bootstrap. Changes to profiles and code take effect immediately.

```powershell
cd C:\programm\ai-bootstrap
npm link

cd C:\programm\demo_session
ai-bootstrap list
ai-bootstrap install developer
```

Run `npm unlink -g @pavel-kuchynski/ai-bootstrap` to remove the global link.
