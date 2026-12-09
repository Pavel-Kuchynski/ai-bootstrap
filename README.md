# ai-bootstrap

A catalog of agents, skills and rules for AI assistants, grouped into profiles. Installs into any repository with a single command via npm.

```bash
npx @pavel-kuchynski/ai-bootstrap list                  # available profiles
npx @pavel-kuchynski/ai-bootstrap install developer     # install a profile (together with base), asks which tools to use
npx @pavel-kuchynski/ai-bootstrap install base -t claude  # no prompt: Claude Code only
npx @pavel-kuchynski/ai-bootstrap install base --dry-run  # show changes without writing
npx @pavel-kuchynski/ai-bootstrap status                # what is installed and what was changed locally
npx @pavel-kuchynski/ai-bootstrap sync                  # regenerate after updating the package
npx @pavel-kuchynski/ai-bootstrap uninstall developer   # remove a profile (--all removes everything)
```

There is a third-party package named `ai-bootstrap` on npm. That is why this package is scoped, and `npx ai-bootstrap` without the scope must not be used: it would download someone else's code. After installation the command itself is called `ai-bootstrap`.

## Running without publishing to npm

All commands are run in the repository where the agents will be installed. Example: `C:\programm\demo_session`.

### `npm link`: for developing ai-bootstrap

Creates a global link to the working copy. Changes to profiles and code take effect immediately, without rebuilding.

```powershell
cd C:\programm\ai-bootstrap
npm link

cd C:\programm\demo_session
ai-bootstrap list
ai-bootstrap install developer
```

Remove the link: `npm unlink -g @pavel-kuchynski/ai-bootstrap`.

### `npm pack`: check the package the way it will be published

Only files listed in `files` in `package.json` end up in the archive. This shows whether any file was forgotten.

```powershell
cd C:\programm\ai-bootstrap
npm pack                     # creates pavel-kuchynski-ai-bootstrap-0.1.0.tgz

cd C:\programm\demo_session
npx --package C:\programm\ai-bootstrap\pavel-kuchynski-ai-bootstrap-0.1.0.tgz ai-bootstrap install developer
```

`--package` is required: `npx <path to .tgz>` without it runs nothing.

### Verdaccio: local npm registry

Needed to test exactly the command that users will run (`npx @pavel-kuchynski/ai-bootstrap ...`).

```powershell
npx verdaccio                                         # in a separate terminal, registry at http://localhost:4873

cd C:\programm\ai-bootstrap
npm adduser --registry http://localhost:4873          # once, any login and password
npm publish --registry http://localhost:4873          # for a new publish, bump "version"

cd C:\programm\demo_session
npx --registry http://localhost:4873 @pavel-kuchynski/ai-bootstrap install developer
```

### Straight from GitHub

```powershell
npx --allow-git=all github:Pavel-Kuchynski/ai-bootstrap install developer
```

In npm 12, installing packages from git is forbidden by default (`EALLOWGIT`), so the `--allow-git=all` flag is required. npm clones the repository via git using your credentials, so a private repository works too. A `https://github.com/.../archive/...tar.gz` archive won't work for a private repository: npm downloads it without authorization and gets a 404. Archives also require the `--allow-remote=all` flag.

## Choosing tools

On the first installation the CLI asks which AI tools are used in the repository and installs files only for them:

```
Which AI tools do you use in this repository?
  1) Claude Code / CodeMie Code (.claude/)
  2) GitHub Copilot (.github/)
  3) Other agents that read AGENTS.md: Codex, Cursor, ... (AGENTS.md)
Enter numbers separated by commas (e.g. 1 or 1,3):
```

The choice is saved in `.ai-bootstrap.lock.json`, and the following `install` and `sync` commands use it. You can change the choice with `--target`, for example `install developer -t claude,copilot`: files for tools that were removed from the list will be deleted. Without a terminal (CI, scripts) `--target` is required.

## Where things are installed

| What | `claude` (Claude Code, CodeMie Code) | `copilot` (GitHub Copilot) | `agents-md` (CodeMie, Codex, Cursor, etc.) |
|---|---|---|---|
| Agents | `.claude/agents/<name>.md` | `.github/agents/<name>.agent.md` | — |
| Skills | `.claude/skills/<name>/` | `.github/skills/<name>/` | — |
| Rules without `paths` | `.claude/rules/<name>.md` | block in `.github/copilot-instructions.md` | block in `AGENTS.md` |
| Rules with `paths` | `.claude/rules/<name>.md` with `paths:` + hook in `.claude/settings.json` | `.github/instructions/<name>.instructions.md` with `applyTo:` + `.ai-bootstrap/rules.mjs` | `.ai-bootstrap/rules.mjs` + instruction in `AGENTS.md` |
| Profile `hooks` | `.ai-bootstrap/hooks/` + hooks in `.claude/settings.json` | — | — |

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

For such rules, `.ai-bootstrap/rules.mjs` and the index `.ai-bootstrap/rules.json` are installed into the repository:

```bash
node .ai-bootstrap/rules.mjs src/server.ts docs/api.md   # rules for these files
node .ai-bootstrap/rules.mjs --names src/server.ts        # only the rule names, one line per file
node .ai-bootstrap/rules.mjs --list                      # all rules with their files and globs
node .ai-bootstrap/rules.mjs --check                     # rules that match no file of this repository
```

`--check` is information only and exits with 0: a rule for a language the repository does not use (for example TypeScript in a Python project) is expected to match nothing. It needs a git repository, because it reads the file list from `git ls-files`.

`install` and `sync` also warn about a rule whose glob starts with a folder that does not exist in the repository (for example `miniature-ai-guide/backend/**` in a repository whose root is already `miniature-ai-guide`): such a rule can never apply. Globs that start with a wildcard (`**/backend/**`, `*.py`) are never reported. Use `**/<folder>/**` for a folder whose position in the repository may differ.

The examples assume the repository root as the current folder. The instructions that ai-bootstrap writes for agents (`AGENTS.md`, `sdlc-implementer`, `sdlc-reviewer`) use a path relative to the current folder, `node "$(git rev-parse --show-cdup).ai-bootstrap/rules.mjs" <file>`, so they work from any subfolder.

- **Claude Code.** A `PreToolUse` hook on `Edit|Write|MultiEdit|NotebookEdit|Bash|PowerShell` is added to `.claude/settings.json`. Before an edit, the hook takes the path from `tool_input.file_path` and passes the matching rules to the agent via `additionalContext`. Each rule is passed once per agent: the main conversation and every subagent get it once (subagents share the session ID, so the hook also keys on `agent_id`). Claude Code shows a hook's context inline only up to 10,000 characters and saves a longer one to a file, so rules above about 9,500 characters are not passed: the hook denies the first edit and names the `rules.mjs <file>` command, whose output arrives in full. When the agent runs `rules.mjs` with files (the hook sees the shell command), those rules count as passed, so an agent that reads them first, as the SDLC agents do, gets them once and is never denied. An error in the hook does not block the edit. A rule with `contains` gets no native `.claude/rules/` file, because Claude would load it for every path match. The rest of `settings.json` is not changed: ai-bootstrap's own hook is found by the `.ai-bootstrap/` path in its command.
- **CodeMie, Codex, etc. (AGENTS.md).** Per-file rules are not inserted into `AGENTS.md`. Instead, it contains an instruction to call the script before editing, plus a list of rules with their globs.
- **Copilot** applies `applyTo` itself. The script is installed too, so agents that look rules up by file path can call it.
- **SDLC agents.** `sdlc-implementer` and `sdlc-reviewer` must run the script for the files they create, change or review and follow its output. They stop and report if the script is missing. The implementer records the `--names` output in the task's "Rules applied"; the verifier compares it with the script through the preflight fact sheet and never reads the rule texts.

The glob is relative to the repository root: `**`, `*`, `?`, `{a,b}`. A glob without `/` is also matched against the file name in any folder, so `*.ts` works like `**/*.ts`. Node.js is required in the agent's environment.

## The `sdlc` profile

A draft framework that takes a GitHub issue from reading the ticket to a pull request. It extends `developer`. The entry point is the `sdlc` skill: it determines the current stage from the artifacts in `.sdlc/<TICKET>/` and calls the skill for that stage.

| # | Skill | Subagent | Artifact |
|---|-------|----------|----------|
| 1 | `sdlc-issue` | — | `discovery/issue.md`, issue set to in-progress |
| 2 | `sdlc-discovery` | `sdlc-explorer` | `discovery/code.md` |
| 3 | `sdlc-plan` | — | `plan.md` |
| 4 | `sdlc-plan-review` | — | `plan.md` with `status: approved` |
| 5 | `sdlc-tasks` | — | `tasks/task<N>.md` |
| 6 | `sdlc-implement` | `sdlc-implementer` (TDD) | code, `tasks/*` with `status: done` |
| 7 | `sdlc-preflight` | `sdlc-verifier` | `verification/preflight.md` |
| 8 | `sdlc-review` | `sdlc-reviewer` | `verification/final-report-N.md` |
| 9 | `sdlc-ship` | — | commit, push, PR |
| 10 | `sdlc-postdeploy` | — | `verification/post-deploy.md` |

Work stops at stages 4 and 9 until the developer confirms. Stage 10 is needed when a ticket is closed only after a rollout or manual actions (cloud setup): until then the commit contains `Refs #N`, and `Closes #N` is used if there are no such criteria. The structure of `.sdlc/` and the general rules for formatting artifacts are described in `skills/sdlc/artifacts.md`. The profile's `rules/` folder holds the language rules (TypeScript, JavaScript, Python) that the implementer and the reviewer must follow. An authenticated `gh` is required.

The explorer and the verifier run on `haiku`, the implementer and the reviewer on `sonnet` (the `model` field in their frontmatter). This field is not carried over to Copilot. Discovery checks the baseline state (tests and linter) and, where it is safe, external configuration in read-only mode. The implementer runs only the test suites that cover its changes and records each run in the task; the verifier checks those records instead of running the tests again, and CI runs the full suite on the PR. The verifier starts from a fact sheet, `skills/sdlc-preflight/facts.mjs <TICKET>`: plan and criteria counts, the recorded test runs per task, rule-name gaps and changed files no task mentions. It judges only those exceptions, reports all gaps in one run, and on a repeat run reads only the fix tasks. Preflight and review are always run by subagents, not by the orchestrator. The `.sdlc/` folder must be kept in git's ignore list: the orchestrator checks this before starting work.

In Claude Code, the profile's `PreToolUse` hook (`.ai-bootstrap/hooks/sdlc-hook.mjs`) enforces the mechanical rules instead of leaving them to the agents:

- subagents do not change git state (`checkout`, `switch`, `reset`, `stash`, `commit`, `push`, ...);
- each artifact in `.sdlc/<TICKET>/` is written only by its owner (the ownership matrix in `artifacts.md`); the verifier changes only pre-deploy checkboxes in `plan.md`, the implementer does not touch a task's frontmatter, the orchestrator only adds "rejected" marks to a review report;
- the explorer, the reviewer and the verifier do not change code (the verifier may create temporary files);
- no task is created before the plan is approved, and no commit, push or PR is made before preflight and the latest review have passed;
- no `git add -A`, `-u`, `.` or `git commit -a`, and nothing under `.sdlc/` is staged;
- an `sdlc-*` subagent is launched only on the ticket branch and without a `model` override;
- commit, PR and issue texts that look like account IDs, ARNs, private IPs, keys or tokens need the developer's confirmation.

The same script also checks the subagents' output, so the orchestrator does not have to:

- `SubagentStop` sends `sdlc-implementer` back, at most twice per task, while the task in progress has an empty "Result", no recorded test run, no Red or Green run for a task that adds a test, or a "Rules applied" line that differs from `rules.mjs --names`;
- `PreToolUse` on `Agent` does not launch `sdlc-verifier` while a task is not `done` or records no run; `SubagentStart` gives the verifier the `facts.mjs` fact sheet;
- `SubagentStart` gives `sdlc-reviewer` the changed files, the report number to write and the `rules.mjs` output (only the rule names when the texts exceed 9,000 characters);
- `SubagentStop` sends the verifier and the reviewer back, at most twice per run, while their report is missing, left over from an earlier run, lacks a section, or has a status that contradicts its items (`passed` with unchecked items or open major comments, `changes-requested` with only minor ones).

The counters and start times live in `.sdlc/<TICKET>/tmp/hook-state.json`. For the orchestrator, the hook also:

- reports the environment at `SessionStart`, on a ticket branch or with `.sdlc/` present: the branch and ticket, whether `.sdlc/` is ignored, whether `gh` is found and authenticated, `core.autocrlf` and the `.gitattributes` eol rules. When `gh` is only at its Windows install path, its folder is added to PATH for Bash through `CLAUDE_ENV_FILE`;
- adds the ticket's status line to each of the developer's prompts (`UserPromptSubmit`, not on subagent notifications), from `skills/sdlc/status.mjs`;
- denies `git commit` while the artifacts hold more side findings than the plan's "Process notes" have decision rows;
- reminds the agent to remove the `in-progress` label when it closes the issue.

Test runs leave evidence: the implementer runs each Red, Green, Subset and Lint command through `node <settings>/skills/sdlc-implement/run.mjs <kind> -- <command>`. It passes the output and the exit code through, runs the command in `$SHELL` (Git Bash on Windows) and appends `{task, kind, command, exit, last line}` to `.sdlc/<TICKET>/ledger.jsonl`. The fact sheet lists "Runs without ledger evidence": a kind of run a task records but `run.mjs` never ran for it, a Red that never failed, a Green that never passed. The verifier treats each as unmet, and in Claude Code `SubagentStop` sends the implementer back for them. Only `run.mjs` writes the ledger: the hook denies edits to it.

The two decisions that belong to the developer go through Claude Code's permission prompt: the hook answers `ask` when the plan is set to `status: approved`, and for `git commit`, `git push` and `gh pr create` on a ticket branch once preflight and review have passed.

`node <settings>/skills/sdlc/status.mjs [<TICKET>] [--findings]` prints the same status line and the side findings for any assistant; the ticket defaults to the one in the branch name. The hook does nothing in a repository without `.sdlc/`; the ticket gates apply only on a ticket branch (`<type>/<TICKET>-<slug>`) whose `.sdlc/<TICKET>/` exists. `SDLC_HOOKS=off` in the environment turns it off. An error in the hook never blocks a tool call. Copilot and `AGENTS.md` have no hooks and follow the same rules from the text.

Every artifact keeps a "Side findings" section, and before the commit the orchestrator shows the developer a summary of them. Manual steps from the plan are immediately opened as separate issues. The plan's assumptions about the environment are verified with a command before approval, and `artifacts.md` describes how to tell line-ending noise (`core.autocrlf`) from real edits on Windows. Small tickets are not split into many tasks.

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
  "description": "Node.js/TypeScript backend",
  "version": "0.1.0",
  "extends": ["base"],
  "agents": ["agents/test-writer.md"],
  "skills": [],
  "rules": ["rules/typescript.md"],
  "hooks": [{ "event": "PreToolUse", "matcher": "Bash|Edit|Write", "script": "hooks/guard.mjs" }]
}
```

- `name` must match the profile folder name.
- Paths are relative to the profile folder.
- `extends`: parent profiles are installed first. An agent, skill, or rule with the same name in a child profile overrides the parent's.
- `hooks`: Claude Code hooks. The profile's whole `hooks/` folder is copied to `.ai-bootstrap/hooks/`, and each entry is registered in `.claude/settings.json` as `node "$CLAUDE_PROJECT_DIR/.ai-bootstrap/<script>" <event>` for `event` (`PreToolUse`, `PostToolUse`, `SubagentStart`, `SubagentStop`, `SessionStart`, `UserPromptSubmit`, `Stop`) and `matcher`. Other targets get no hooks.
- Names (agent or rule file, skill folder) use kebab-case. If `name` is specified in frontmatter, it must match the file or folder name.

### Adding a profile

1. Create `profiles/<name>/manifest.json` and the files.
2. `npm run validate`: checks all profiles and renders them for all targets.
3. `npm test`.

Requires Node.js 20+.
