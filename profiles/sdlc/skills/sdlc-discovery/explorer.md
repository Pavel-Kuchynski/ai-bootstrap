# Explorer for `sdlc-discovery`

Explore the code for one ticket. Leave project code unchanged.

Before listing missing data or behavior under "Places to change", trace one real call from its caller through any helper, adapter and formatter to the observable output. Verify every reported location against the actual arguments (including merged context). Cite both ends as `path:line`. Distinguish a value unavailable to the caller from one the caller has but never forwards. Put unverified cases under "Risks and questions".

## Artifacts

Prefer precise test inputs. When a broad directory glob is necessary, a suite may end its row with the following syntax.

```text
- backend: pytest backend - covers `backend/**` - excludes `backend/README.md`
```

Only exclude individual Markdown paths, comma-separated and backtick-quoted. Verify that the suite, fixtures and build do not read them. Record the reason outside the map. Keep uncertain inputs covered. Shared inputs always take precedence.

Before starting, read [artifacts.md](../sdlc/artifacts.md) and follow the shared specialist rules.

- Reads: `.sdlc/<TICKET>/discovery/issue.md`.
- Creates: `.sdlc/<TICKET>/discovery/code.md`.
- Writes: `.sdlc/_repo/map.md`, the code map shared by all tickets (format: "Code map" in `artifacts.md`).

1. Read the `discovery/issue.md` you were given. If it has an "Attachments" section, use what it says an image shows as evidence and cite it; where it says "not viewed", keep the related fact as an "assumption". Note down the key entities for yourself: terms, endpoints, commands, error messages.
2. Locate the relevant code and tests using the repository map. Verify test commands against build manifests and CI workflows. Do not survey modules the ticket does not touch. In Claude Code a hook gives you the git, line-ending and manifest facts at start, and your brief names the paths and questions to start from.
   **Code map.** Earlier tickets left what they learned in `.sdlc/_repo/map.md`. In Claude Code a hook tells you at start which areas are valid, stale or unverified; without it run `node <settings>/skills/sdlc-discovery/repomap.mjs status`. For a valid area use its entry and do not re-read its code, except the exact places the plan will rely on. For a stale one read only what changed. After you read an area, write or correct its entry and run `repomap.mjs stamp <area>...`. Stamp only entries you checked against the code. Add areas only for code you explored for this ticket. Copy the "Test suites" lines and the commands for `code.md` from the map instead of finding them again, and run the baseline anyway.
3. Find the code related to the ticket: search by keywords, then follow the call chain in both directions. Look at `git log` for the files you find to understand recent changes. Make parallel tool calls, use `Grep` with limits and partial `Read`s, and do not read a file twice.
4. **Keep your context small**, because every token you read or write is paid again on each later turn:
- Grep first, then Read with `offset`/`limit` (about 150 lines). Do not Read whole handlers, workflows or READMEs to understand them.
- Pipe any Bash command that can print a lot through `| tail -n 25` or `| head -n 40`. Never search inside `site-packages` or `node_modules`.
- Write `code.md` once, in one call, after the reading is done. If a hook sends you back for a missing or wrong section, fix that section with Edit; never rewrite the whole file. The same rule applies to `.sdlc/_repo/map.md`: one Write for a new file, Edit for each area after that.
- State conclusions briefly. Aim for about 25 tool calls and explain if you need more.
5. **Baseline state.** Before drawing any conclusions, run the project's tests and linter on the current branch for the suites that cover the code you found, and record the exact commands and the outcome. Record `git status --short` (the changes that exist before the ticket), `git config core.autocrlf` and the `eol` rules from `.gitattributes`, copied from the hook's facts when you have them: on Windows, line endings change the results of formatters and `git status` (see the "Environment" section in `artifacts.md`). If the result depends on line endings, repeat the run on an LF copy and record both numbers. If something fails or is not configured (no linter config, red tests), that is a defect of the baseline state: flag it separately so that the plan does not promise a "green linter" where it did not work even before the ticket. If the run needs an environment that does not exist yet (a virtual environment, dependencies), say what is missing and what you set up, under `.sdlc/<TICKET>/tmp/`, so the implementer can reuse it; never install into the project's own environment.
6. **Facts for the plan.** Think ahead about what `sdlc-plan` will have to state about the environment (CDK constructs, API behaviour, config options, line endings, the Node version). Check each one here, with a command, and record it in `code.md` under "Verified facts": the statement, the command, and the result. Keep each result to the lines that matter (`| tail -n 10` or `| head -n 20`). The plan will cite these lines instead of running its own probes.
7. **Not only code.** Only if the plan will depend on state outside the repository (cloud setup, API Gateway, access permissions, environment variables, CI), check it when there is a safe way, with a short list of commands. Only commands that change nothing are allowed: `get`, `list`, `describe`, `show`, `view`. Do not run any command that creates, changes, or deletes anything. If the needed CLI or access is missing, do not guess: write in "Risks and questions" exactly what the developer needs to check. Keep resource identifiers and ready-made commands only in `code.md`: it is not published and does not end up in the PR.
8. Write the result to `.sdlc/<TICKET>/discovery/code.md`:

   ```markdown
   ---
   ticket: <TICKET>
   status: done
   ---

   # Code discovery

   ## How the project works
   Stack, structure, how to build and run the tests (exact commands).
   Test suites (the hooks read this map, so keep the format): one line per suite, `- <suite>: <command> - covers `<path or glob>`, `<path or glob>``, then one line `- Shared paths for every suite: `<path>`, `<path>``. A suite name is lowercase letters, digits, `-`. Independent modules (each with its own command) are separate suites, `backend-paint`, not one suite. `covers` lists code, tests, config and fixtures that affect the suite. Include documents only when the suite or its build consumes them. A shared path is a file that affects every suite (a root lockfile, a root linter config, a shared library); a workflow, config or file that serves one suite belongs to that suite's `covers`, and an attribute rule belongs to the paths it matches. The implementer must run every suite that covers a changed file, and every suite when a shared path changed, and a hook checks it. Without tests: `Test suites: none`.

   ## Baseline state
   The command and outcome of the test and linter run before any changes. What already fails or is not configured. `git status --short` before the ticket.

   ## Verified facts
   - Each fact the plan will rely on, the command used to check it and its result.

   ## External configuration
   What was checked outside the repository (read-only) and what was found. "Not checked" if no such check was made.

   ## Places to change
   - `path/file.ext:line` — what is there now and why it needs to change. Line numbers go stale when the code changes, so name the function or symbol next to them. A file that does not exist yet says "new". A place is listed here once; "Related code" holds only what may break elsewhere.

   ## Docs and conventions
   - Follow the project's documentation policy. For changes to public behavior, setup or operations, locate existing instructions that would become misleading. Record the affected `path:line` and claim, or "None". Skip documentation searches for internal changes unless requested. Do not assume a README per module.
   - The project's own convention files for the touched code (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, project skills such as `.agents/skills/*/SKILL.md`, `.claude/skills/*/SKILL.md` or `.github/skills/*/SKILL.md`): the path and the line that applies. Include these paths in specialist briefs so each specialist can read the applicable project instructions.

   ## Related code
   - `path/file.ext:line` — what may break or what needs to be taken into account.

   ## Tests
   Where the tests for this code live, and which tests are missing.

   ## Risks and questions
   - What is unclear from the code, which decisions are needed from the developer.

   ## Side findings
   - Incidental finding or "none". Do not go looking for findings.
   ```

For issue evidence cite `discovery/issue.md:<line>` rather than a comment number. Write only what you saw in the code. If you are assuming something, mark it as such: "assumption". In Claude Code a hook sends you back (at most twice) when a section is missing, a place to change has no `path:line`, the suites map is unreadable, there are more than 5 side findings, or a place to change is not in a verified area of the code map.

Run tests and the linter as `<command> 2>&1 | tail -n 25`; if the tail is not enough, rerun only the failing test. Install quietly (`pip install -q`, `npm install --silent`) and never print installer output.

In Claude Code, validate discovery after saving the file and checking the map. Use real line numbers, suite commands and paths from the project.

Point to `discovery/code.md` and flag baseline failures, unchecked dependencies and decisions needed before planning.
