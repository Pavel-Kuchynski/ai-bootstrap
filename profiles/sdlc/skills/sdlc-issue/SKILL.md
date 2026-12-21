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

   ## Attachments
   <one entry per image in the body and comments: the URL and one line on what it shows, or "not viewed"; "none" if there are no images>

   ## Requirements
   - <requirements extracted from the text in your own words, one per line>

   ## Ambiguities
   - <what is unclear or contradictory; the questions go into the plan discussion>
   ```

   Do not edit the "Issue text" section: it is the source. Write interpretation only in "Requirements" and "Ambiguities".
   Images: look for image links in the body and comments (`![...](url)`, `user-attachments`). Try to download each into `.sdlc/<TICKET>/tmp/` and open it. Links in a private repository may need authentication; if an image cannot be fetched or opened, write "not viewed" and add it to "Ambiguities" so the plan discussion asks the developer. Never record layout or colours from an image you have not seen.
3. Move the ticket into work:
   - assign yourself: `gh issue edit <TICKET> --add-assignee @me`;
   - Check existing labels first. If missing, add `in-progress` with `gh issue edit <TICKET> --add-label in-progress`. If the label does not exist in the repository, create it with `gh label create in-progress`. In the frontmatter of `discovery/issue.md` record `workflow_label: added` after confirmed addition, or `workflow_label: pre-existing` if already present. Preserve the original record on resume.
   - GitHub Projects: run `gh issue view <TICKET> --json projectItems`. If the issue is in a project with its own status field, do not change it yourself; name the project and its current status in your stage report and say that the developer moves it (Projects support is the next iteration). An empty list can also mean the token lacks the `read:project` scope (`gh` prints a scope error, or the issue timeline shows project events): say so and suggest `gh auth refresh -s read:project`.
4. Create a branch from the up-to-date main branch: `<type>/<TICKET>-<short-slug>`, for example `feat/42-export-csv`. If a branch with the ticket number already exists, switch to it. Before switching, check `git status`: uncommitted changes must not be lost. After switching, make sure `git branch --show-current` shows the ticket branch.
