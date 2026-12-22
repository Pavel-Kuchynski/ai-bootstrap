---
name: guide-wiki
description: Find, review or update Miniature AI Guide architecture, decisions and module pages in the project's GitHub wiki.
---

# Miniature AI Guide wiki

The wiki is a separate repository. Use the current project's remote and a verified wiki link or local checkout to identify it. A sibling checkout may exist. Check its remote before using it. For a read request, use the available pages without changing either checkout. Report access or freshness limits.

Start at `Home.md`. Follow its links to architecture, API contracts and per-module pages. Cross-check current behavior against implementation, tests, CDK and workflows. Flag conflicting claims and distinguish proposed design from deployed behavior.

For requested edits, match existing page names and `[[Page Name]]` links. Link new pages from the relevant parent or Home. Check links and examples and report changed pages. Keep local edits separate from publication.

Publish only on a user request covering the wiki. Verify the destination, branch, remote state and exact diff first. Preserve unrelated edits. If the destination is unclear or histories diverge, report the issue before publishing. Confirm the remote result and return the affected page links.
