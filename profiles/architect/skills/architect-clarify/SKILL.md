---
name: architect-clarify
description: Consolidate unresolved design decisions and user answers for the architect workflow's clarification stage.
---

# Clarify decisions

Keep all operations read-only. If a missing code fact could settle a question, ask the orchestrator to send it back to discovery.

Compare the intake and discovery handoffs against any answers already supplied. Resolve questions where the source or code gives a clear answer. Group the remaining questions that materially affect scope, behavior, architecture, or verification. For each, provide the orchestrator with the question, relevant finding, feasible options, recommendation, and trade-off. Identify which requirements depend on each answer and which work can proceed independently.

When the orchestrator forwards answers, return the resulting decisions, remaining questions and any requests for further discovery. Keep undecided points distinct from reversible assumptions and note any earlier findings that need to be revisited.
