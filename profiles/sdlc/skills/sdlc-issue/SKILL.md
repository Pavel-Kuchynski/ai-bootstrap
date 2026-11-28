---
name: sdlc-issue
description: SDLC stage 1. Reads a GitHub issue, saves it to .sdlc/<TICKET>/discovery/issue.md and moves the ticket into work. Use at the start of work on a ticket.
---

# SDLC 1: read the issue

## Artifacts

Ticket artifacts live in `.sdlc/<TICKET>/`. The folder structure and general formatting rules are in [artifacts.md](../sdlc/artifacts.md).

- Creates: `.sdlc/<TICKET>/discovery/issue.md`.
- Do not change other artifacts.

1. Read the issue: `gh issue view <TICKET> --json number,title,body,labels,assignees,comments,url`. If `gh` is not found in the current shell, try another one (PowerShell on Windows) and the full path, for example `C:\Program Files\GitHub CLI\gh.exe`. If `gh` is unavailable altogether or you have no access, stop and ask the user to paste the issue text.
2. Save `.sdlc/<TICKET>/discovery/issue.md`:

   ```markdown
   ---
   ticket: <TICKET>
   status: done
   url: <url>
   ---

   # <title>

   ## Issue text
   <body unchanged>

   ## Comments
   <author, date: text, one entry per comment; "none" if there are no comments>

   ## Requirements
   - <requirements extracted from the text in your own words, one per line>

   ## Ambiguities
   - <what is unclear or contradictory; the questions go into the plan discussion>
   ```

   Do not edit the "Issue text" section: it is the source. Write interpretation only in "Requirements" and "Ambiguities".
3. Move the ticket into work:
   - assign yourself: `gh issue edit <TICKET> --add-assignee @me`;
   - add a label: `gh issue edit <TICKET> --add-label in-progress`. If the label does not exist in the repository, create it: `gh label create in-progress`.
   - If the repository uses GitHub Projects with its own status field, do not change it yourself; tell the user instead (Projects support is the next iteration).
4. Create a branch from the up-to-date main branch: `<type>/<TICKET>-<short-slug>`, for example `feat/42-export-csv`. If a branch with the ticket number already exists, switch to it. Before switching, check `git status`: uncommitted changes must not be lost. After switching, make sure `git branch --show-current` shows the ticket branch.
