---
name: architect-plan
description: Design a code-grounded implementation plan and ordered work items for the architect workflow's planning stage.
---

# Implementation plan

Use the requirements, discovery evidence, and agreed decisions. Explain the proposed approach and why it fits the existing code. Identify affected components, interfaces, and relevant compatibility, migration, or rollout concerns. Link the changes to observable acceptance criteria that cover the agreed requirements. Describe how to verify each outcome using the project's tests or concrete checks.

Split work into independently verifiable outcomes and keep tightly coupled changes together. Assign the plan a unique, stable reference (for example a UUID). Preserve that reference and existing item IDs across revisions and retries. Each work item has a short identifier, scope, relevant code references, acceptance criteria, and prerequisite work items. Order prerequisites before dependent work. For each unanswered decision or missing source or code fact that affects scope, design or acceptance criteria, list the affected IDs and what would resolve it. Mark those items pending and propagate the hold to all dependents. Keep prerequisite IDs separate from the reasons for holds. Return explicit ready and pending ID lists. Recompute them when evidence or decisions change.

Save the plan at the requested or established project planning location when applicable. Otherwise, return the complete plan in the handoff for the orchestrator to deliver.
