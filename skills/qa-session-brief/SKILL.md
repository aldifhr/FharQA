---
name: QA Session Brief
description: Write a scoped brief for an exploratory or agent-driven QA session. Covers target, goal, credentials, allowed data, prohibited actions, coverage, pass criteria, and effort level. Use before starting a bug bash, preview test, or manual QA pass.
version: 1.0.0
author: fharQA
license: MIT
testingTypes: [exploratory, e2e]
languages: [markdown]
domains: [web, mobile]
agents: [claude-code, cursor, codex, opencode]
---

# QA Session Brief

A brief is the contract for a QA session. It tells the tester what to hit, what not to touch, and what "done" means. Adapted from the brief and effort model in `momentic-ai/skills`.

Without a brief, an exploratory run becomes "click around and report vibes". With one, findings are in scope, reproductions are repeatable, and a session that stops early still has a usable coverage statement.

## Template

```text
Target: https://preview.example.com/checkout?variant=express
Goal: Keep the selected shipping method after returning from payment.
Sign in: staging QA buyer account (label only, never the password).
Test data: create test carts only; prefix names with qa-<date>.
Do not: submit payment, send email, delete data, change the shared catalog.
Coverage: express and standard checkout. Skip subscriptions and gift cards.
Pass criteria: shipping stays selected, total is unchanged, standard checkout still works.
Stop when: the two checkout variants are covered or 45 minutes pass.
```

Every field is load-bearing:

- **Target** -- exact URL/build, including variant flags. Not "staging".
- **Goal** -- the behavior under test, one sentence.
- **Sign in** -- account *label*, role, and how to reach it. Passwords stay out of the brief.
- **Test data** -- what may be created, with a prefix that makes cleanup and traceability possible.
- **Do not** -- irreversible or shared-state actions. Be explicit; "be careful" is not a constraint.
- **Coverage** -- included flows *and* exclusions.
- **Pass criteria** -- observable outcomes, not "looks good".
- **Stop when** -- time box or coverage boundary, so the run ends with a statement instead of trailing off.

## Effort

Pick a level and state the time box. Do not leave it implicit.

| Level | Budget | Use for |
| --- | --- | --- |
| `low` | ~15 min | one flow, one regression check |
| `medium` | ~30 min | one feature with happy path + one failure path |
| `high` | ~60 min | a broad bug bash across a feature area |
| `max` | ~120 min | a whole app or a release candidate sweep |

If the user did not choose, ask and wait. Do not silently default to the largest budget.

## Scope Rules

1. **Preserve the user's constraints.** If they said "don't submit payment", that survives every rewrite of the brief.
2. **Do not over-prescribe steps.** Listing every click lowers the value of an exploratory run. Keep the goal and the constraints; let the tester choose the path.
3. **Ask about anything that changes the run:** missing access, unknown account, unclear data policy, an environment that cannot be reset.
4. **Segregate destructive coverage.** Payment, email, deletion, and shared-catalog edits get their own brief with explicit approval.
5. **State what is out of scope.** An unstated exclusion gets tested and reported as a bug.

## For FharQA Runs

- Target a preview/staging URL or the local dev server (`pnpm dev`, web at `http://127.0.0.1:5173`), never production, unless the brief says production read-only.
- Credentials come from the project's Convex **Environments** record (`QA_USERNAME`/`QA_PASSWORD`, `QA_BASIC_*`, `QA_AUTH_HEADERS`), not from the brief and not from chat. Note which environment is default for the project.
- The runner must be up with a fresh heartbeat (`runnerStatus.lastSeen`) and the artifact server reachable at `http://localhost:4318`; a dead runner reads as "nothing happened" rather than a finding.
- Seed demo data with `pnpm seed` (`convex run seed:seedDemo`). For data-mutating target runs, use a disposable target, not a shared staging database other sessions depend on.
- The realtime dashboard is part of the product: a run that never has two clients or a live subscription cannot cover Convex update ordering. Say so if that coverage is out of scope.

## During the Session

- Report findings with: title, steps, expected, actual, evidence (trace/video/screenshot), and severity.
- Reproduce before reporting. A one-off glitch is a lead, not a finding.
- Keep the target and shared data stable while reproductions run. Do not redeploy mid-session.
- Stop at the budget or the coverage boundary, then state what was and was not covered.

## Handoff

If another skill owns the work, hand off with the brief attached:

- Flaky or failing suite -> `flaky-test-doctor`
- A confirmed bug that needs a regression test -> `spec-first-testing`
- A fix that needs rechecking -> `bug-fix-verification`
- Race, realtime, or loading behavior -> `race-condition-finder`, `websocket-bug-finder`, `loading-state-tester`

## Report

```markdown
## QA Session: <target>
Effort: medium (~30 min) | Coverage: express + standard checkout
Result: 2 findings, 1 blocked area

Covered: ...
Not covered: ... (reason)
Findings: <id, severity, status>
Evidence: <run/session link, artifact paths>
Blockers: <access, data, environment>
```

An empty findings list with no coverage statement is not a pass.
