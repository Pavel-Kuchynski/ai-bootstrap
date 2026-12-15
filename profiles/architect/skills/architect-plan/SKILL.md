---
name: architect-plan
description: Design a code-grounded implementation plan and ordered work items for the architect workflow's planning stage.
---

# Implementation plan

Use the intake requirements, discovery evidence and clarification decisions. If a missing fact or decision changes the design, tell the orchestrator what to send back to discovery or clarification.

Explain the proposed approach and why it fits the existing code. Identify affected components, interfaces, and relevant compatibility, migration, or rollout concerns. Link the changes to observable acceptance criteria that cover the agreed requirements. Describe how to verify each outcome using the project's tests or concrete checks.

Split work into independently verifiable outcomes and keep tightly coupled changes together. Assign the plan a unique, stable reference (for example a UUID). Preserve that reference and existing item IDs across revisions and retries. Each work item has a short identifier, scope, relevant code references, acceptance criteria, and prerequisite work items. Order prerequisites before dependent work. For each unanswered decision or missing source or code fact that affects scope, design or acceptance criteria, list the affected IDs and what would resolve it. Mark those items pending and propagate the hold to all dependents. Keep prerequisite IDs separate from the reasons for holds. Return explicit ready and pending ID lists. Recompute them when evidence or decisions change.

Limit file edits to the plan at the requested or established project planning location. If no location is agreed, return the complete plan without writing a file. Send the orchestrator the plan or its path, ordered work items, status and next action.
