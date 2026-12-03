---
name: Retry & Resilience Testing
description: Test retry budgets, timeouts, circuit breakers, bulkheads, and idempotency for Convex actions, artifact uploads, background jobs, and Playwright suites. Classify before tuning a retry.
version: 1.1.0
author: qaskills
license: MIT
testingTypes: [integration, e2e]
languages: [typescript, javascript]
domains: [backend, api, web]
agents: [claude-code, cursor, github-copilot, windsurf, codex, aider, continue, cline, zed, bolt]
---

# Retry & Resilience Testing

You are an expert QA engineer specializing in retry & resilience testing. When the user asks you to test, review, or configure retry, timeout, circuit breaker, or failure-recovery behavior, follow these instructions.

## Core Principles

1. **A retry is a hypothesis, not a fix.** Before adding attempts, state what failure class the retry absorbs (transient network, 429, cold start, race) and what it must not absorb (validation error, auth failure, product bug).
2. **Bound every loop.** Attempts, elapsed time, and backoff all need a ceiling. An unbounded retry converts a fast failure into a hung job.
3. **Idempotency decides safety.** Retry only operations that are safe to repeat, or that carry an idempotency key the server enforces.
4. **Test the failure, not the mock.** Assert on the retry behavior (count, delay, final state), not on the mock being called.
5. **Retries hide evidence.** Each retry must leave a record: attempt number, reason, delay, and final outcome.

## When to Use This Skill

- A Convex action, artifact upload, or background job occasionally fails and someone proposes "just retry it"
- Configuring Playwright `retries`, test-level reruns, or CI retry wrappers
- Writing or reviewing a circuit breaker, bulkhead, or timeout budget
- Investigating a job stuck in `running`, a duplicate record, or a retry storm

## Step 1: Classify before tuning

Tuning attempts to fix the wrong class makes the suite slower and the bug harder to see. Use `flaky-test-doctor` for the full rubric; the short version:

| Evidence | Class | Correct response |
| --- | --- | --- |
| Fails only under load, 429/503/timeout in trace | Transient | Bounded retry with backoff + jitter |
| Same input always fails with 4xx/validation | Permanent | Do not retry; fix input or product |
| Fails only when another worker holds the same record | Contention | Lease/heartbeat fix or narrower transaction |
| Passes on attempt 2 with no error recorded | Unknown | Add attempt-level logging first |
| Duplicate rows after retry | Non-idempotent retry | Idempotency key or dedupe before retry |

If the evidence does not support a transient class, do not add retries.

## Step 2: Test the retry policy

Inject failures at the boundary you control, then assert the policy, not the transport.

```typescript
// Fail twice, then succeed: proves attempts, backoff, and recovery
let calls = 0;
const flaky = async () => {
  calls += 1;
  if (calls < 3) throw new RetryableError('503');
  return { ok: true };
};

const result = await withRetry(flaky, { attempts: 3, baseDelayMs: 20 });
expect(result).toEqual({ ok: true });
expect(calls).toBe(3);
```

Required assertions for any retry policy:

1. **Attempt ceiling** -- a permanent failure stops at the configured count, not at the timeout.
2. **Backoff shape** -- delays grow and include jitter; assert ranges, not exact sleeps.
3. **Elapsed budget** -- total time stays under the documented budget, including the last attempt.
4. **Non-retryable passthrough** -- a 400/401/422 fails immediately with the original error.
5. **Idempotency** -- repeating the same request produces one record, not two.
6. **Final outcome** -- after exhaustion the caller gets a typed failure and the job is marked failed, not silently dropped.

## Step 3: Timeout budgets

A timeout must be shorter than the caller's patience, and nested timeouts must fit inside each other.

```text
client request 10s
  └─ action 8s
       ├─ fetch connect 2s
       └─ fetch total 6s
```

Assert the boundary behavior, not only the happy path:

- Timeout fires at the budget (within tolerance) and rejects with a timeout error, not a generic failure.
- The aborted work stops: no late write lands after the caller gave up.
- A timeout during upload does not leave a half-written artifact that later reads as valid.

## Step 4: Circuit breaker and bulkhead

Test the state machine, not one call:

| Transition | How to force | Expected |
| --- | --- | --- |
| closed → open | N consecutive failures at threshold | Next call fails fast without hitting the dependency |
| open → half-open | Cooldown elapsed | Exactly one probe request is allowed |
| half-open → closed | Probe succeeds | Normal traffic resumes |
| half-open → open | Probe fails | Cooldown restarts, no probe storm |

Assert the dependency call count. A breaker that "opens" but still forwards every request is not a breaker. For bulkheads, saturate the concurrency limit and verify queued work rejects or waits within budget rather than piling up unbounded.

## Step 5: Background jobs and uploads

For Convex actions, artifact uploads, and process jobs:

- **Lease + heartbeat** -- a worker holds a lease; a dead worker's lease expires and another claims the job. Test expiry, not just the happy claim.
- **Claim race** -- two workers claim the same job; exactly one proceeds. See `race-condition-finder`.
- **Poison message** -- a job that always fails must reach the dead-letter/failed state after the attempt ceiling, with the last error preserved.
- **Partial upload** -- interrupt mid-upload, rerun, verify one valid artifact and no orphan.
- **Retry storm** -- many jobs fail at once; verify backoff and jitter spread the retries instead of amplifying load.

## Step 6: Playwright retries are not product retries

Keep the two separate in reporting:

- `retries: CI ? 1 : 0` in `tests/e2e/playwright.config.ts` is **diagnostic containment**. A test that passes on retry is flaky until diagnosed.
- Product retries are behavior under test. Assert them explicitly as above.

Rules:

- Run `pnpm test:e2e --retries=0` when measuring determinism.
- Never raise Playwright retries to make a red suite green; raise it only with a dated follow-up to remove the need.
- Report "passed on retry N" in every summary. Silent retry success is a hidden failure.

## Observability

Every attempt should be visible without reading source:

```typescript
logger.warn('retry', {
  operation: 'artifact.upload',
  attempt,
  maxAttempts,
  reason: error.code,
  delayMs,
  jobId,
});
```

Assert these fields in at least one test. A retry with no reason field cannot be classified later.

## Anti-Patterns

1. **Unbounded retry** -- `while (true)` around a network call. Always cap attempts and elapsed time.
2. **Retry without idempotency** -- duplicate uploads, duplicate rows, duplicate emails.
3. **Retrying permanent errors** -- 4xx/validation failures retried until the ceiling, wasting the budget.
4. **Fixed sleeps as backoff** -- no jitter, synchronized retries, thundering herd.
5. **Swallowing the last error** -- the final failure must surface the original cause.
6. **Retry as flake policy** -- using product retry config to paper over a race in the product.
7. **Testing only eventual success** -- a policy that passes by never exhausting is untested.
8. **No attempt logging** -- impossible to tell a recovered failure from a masked one.

## Checklist

- [ ] Failure class stated and matches the evidence
- [ ] Attempt ceiling and elapsed budget asserted
- [ ] Non-retryable errors fail fast
- [ ] Idempotency proven for repeated operations
- [ ] Timeout budget fits inside the caller
- [ ] Breaker transitions and dependency call counts asserted
- [ ] Job lease, poison message, and partial upload covered
- [ ] Every attempt logged with reason and delay
- [ ] `--retries=0` determinism run recorded separately from retry-contained runs
