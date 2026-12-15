---
description: Miniature AI Guide GitHub Actions, CDK deployment and Lambda packaging conventions
paths:
  - "**/.github/workflows/*.yml"
  - "**/.github/workflows/*.yaml"
  - "**/infra/constructs/python_lambda.py"
  - "**/backend/*/requirements*.txt"
---

## Miniature AI Guide delivery

- Read the current workflows and `infra/README.md` before editing. Extend the CDK app for new functions. Check module discovery and test commands in `deploy.yml`, `run_unit_tests.yml` and `infra_ci.yml` where relevant. Keep `lint.yml` checks aligned.
- Preserve the main-branch condition, backend, frontend and infrastructure test gates, `dev` environment and non-cancelling deployment concurrency in `deploy.yml`. Check the placeholder frontend build for synthesis, initial stack deployment, build with stack outputs and final frontend deployment.
- Keep `contents: read` as the workflow default. Scope `id-token: write` to the deploy job and the separate infrastructure diff job in their respective workflows. Preserve the diff job's checks for forked requests and unavailable credentials. Never substitute deployment credentials for the diff role.
- `infra/constructs/python_lambda.py` bundles `handler.lambda_handler` locally during synthesis. Keep the pip target and runtime aligned (currently CPython 3.12, manylinux2014 x86-64, binary wheels). Exclude tests, documentation, requirements files and caches from the asset. Check the construct tests when changing packaging.
- Validate workflow changes locally. Use the project's isolated test and synthesis setup for infrastructure changes. Shared-account operations, including a live diff, require separate authorization.
