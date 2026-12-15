---
name: review-docs
description: Audit documentation against code, correct requested inaccuracies and check links, examples and setup instructions.
---

# Review documentation

A review alone is read-only. Return findings and proposed corrections. When asked to edit, update only the agreed files or behavior. Keep the original language, audience, voice and local formatting conventions.

1. Identify the change or question. Trace the affected feature through its implementation, tests, configuration and public interfaces. Find relevant README sections, help text, guides, examples, docstrings and release notes. Locate the source of generated pages.
2. Compare each claim with evidence. Check prerequisites, command flags, working directories, environment variables, defaults, signatures, inputs, return values, error cases and removed names. Trace renames to links, anchors, indexes and cross-references.
3. Report concrete discrepancies in order of impact. Give a file and line, the conflicting evidence, what a reader would experience and a correction. Flag claims that require unavailable evidence. Distinguish broken instructions from minor wording issues.
4. For requested fixes, make the smallest coherent update. Edit generator inputs and follow the project's regeneration process. Keep examples consistent with the current contract and omit real secrets and identifiers.
5. Recheck affected links and examples, run available local documentation checks and inspect the diff. Avoid running examples that change external state. Report what changed, what was verified and any open questions.

Treat a separate documentation repository or wiki as a separate destination. Reading or editing local docs does not authorize cloning, pulling, committing or publishing elsewhere.
