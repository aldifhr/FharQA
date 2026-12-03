---
name: Bug Fix Verification
description: Verify that a fix actually resolves the reported bug by re-running the original reproduction steps against the fixed build. Separates "fix landed" from "fix verified" and keeps the target stable during reproduction.
version: 1.0.0
author: fharQA
license: MIT
testingTypes: [e2e, exploratory]
frameworks: [playwright]
languages: [typescript, javascript]
domains: [web, api]
agents: [claude-code, cursor, codex, opencode]
---

# Bug Fix Verification

A landed fix is not a verified fix. This skill covers the loop from a confirmed bug, through the fix, to a passing recheck of the original steps. Adapted from the remediation and triage loop in `momentic-ai/skills`.

## When to Use This Skill

- A finding was reported and someone says "fixed, please verify"
- A PR claims to close a bug
- A recheck is requested for a previously verified finding
- You are about to change a finding's status to `FIXED`

## The Two States

Keep these separate in every report:

| State | Meaning | Evidence required |
| --- | --- | --- |
| **Fix landed** | Code merged or deployed | PR/commit link (or the diff, when there is no VCS) |
| **Verified** | Original steps re-run and passing | New run with before/after evidence |

`FIXED` without a recheck is a claim. Never let a dashboard, a green CI run on a different test, or a code review substitute for the recheck.

## Workflow

### 1. Capture the baseline

Before touching code, save the evidence that defines the bug:

```bash
PLAYWRIGHT_JSON_OUTPUT_NAME=test-results/baseline.json \
  pnpm test:e2e --project=e2e --grep "<bug spec>" --retries=0
mkdir -p tests/e2e/test-results-baseline
cp -r tests/e2e/test-results/* tests/e2e/test-results-baseline/
```

Record:

- Exact reproduction steps (or the failing spec path and test title)
- Environment: target URL, app build/deployment, account, data seed, runner host
- Expected vs actual
- The artifact that shows it (trace, video, screenshot, log under `tests/e2e/test-results`)

Without a baseline, "it works now" is unverifiable. If the finding lacks reproduction steps, recover them before fixing, or mark the verification blocked.

### 2. Reproduce once more

Run the original steps against the current build. Confirm the bug still exists and fails for the same reason. A bug that no longer reproduces may have been fixed by another change or may be flaky; both change the response.

```bash
pnpm test:e2e --project=e2e --retries=0 --grep "<bug spec>"
```

`--retries=0` matters: a retry that masks the failure hides whether the fix was needed.

### 3. Fix in isolation

Do the fix away from the running target, and keep the pre-fix files for comparison.

```bash
# With version control
git worktree add ../fharQA-fix-<ticket> -b fix/<ticket>

# No VCS (this workspace currently has no .git): snapshot before editing
mkdir -p ../fharQA-baseline-<ticket>
cp -r apps convex tests ../fharQA-baseline-<ticket>/
```

While the original reproduction may still be running, do not hot-reload, restart, redeploy, or mutate shared data on the target. A moving target invalidates both the baseline and the recheck.

Keep the fix minimal and tied to the reported behavior. Unrelated cleanups in the same change make the verification ambiguous.

### 4. Reproduce the fix path

When the bug involves timing, retries, or shared state, verify the failure path itself, not just the happy path:

- The original failing input now succeeds.
- The adjacent failure case still fails correctly (you did not buy a pass by removing validation).
- The regression spec, if one was added, fails against the saved baseline files and passes on the fix.

### 5. Recheck the original steps

Run exactly the baseline steps against the fixed build. Same account, same data seed, same environment assumptions.

```bash
pnpm test:e2e --project=e2e --retries=0 --grep "<bug spec>"
pnpm test:e2e --project=e2e --grep "<nearest neighbor>"
```

Compare against the baseline artifact. A pass on a different test, a different flow, or a green build is not the recheck.

### 6. Assign the verdict

| Baseline | Recheck | Verdict |
| --- | --- | --- |
| reproduced | passes | **Verified fixed** |
| reproduced | still fails | Reopened; the fix did not address the cause |
| not reproduced | passes | Cannot confirm the fix; state why |
| reproduced | blocked | Status unchanged; report the blocker |

Do not close a finding because the recheck could not run. "Blocked" is its own outcome.

## Reporting

```markdown
## Verification: <finding title>

Fix: <PR link, commit, or diff>
Baseline: <run id or artifact path>, reproduced against <build>
Recheck: <run id or artifact path>, passed against <build>
Steps: <the original steps, unchanged>
Adjacent cases: <what else was checked>
Verdict: Verified fixed
Remaining risk: <untested variants, environment differences>
```

Rules:

- Quote the original steps; do not paraphrase them into a shorter happy path.
- Link artifacts, not local paths that only you can open.
- Report the environment difference if the recheck ran somewhere else.
- If the original reproduction was flaky, say how many runs were needed and report the flakiness separately.

## Guardrails

- Never mark verified from code review alone.
- Never verify against a different build than the one the fix shipped in.
- Never weaken the reproduction steps to make the recheck pass.
- Never reopen or dismiss a finding without evidence; leave the status and report the uncertainty.
- Never publish raw recordings or logs without checking them for tokens, customer data, or unrelated activity.
- Keep the target stable until the recheck finishes; a redeploy mid-verification restarts the loop.
