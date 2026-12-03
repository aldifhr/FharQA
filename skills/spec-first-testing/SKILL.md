---
name: Spec-First Testing
description: Write the failing test before implementing a feature or fixing a bug. Proves the expected failure, implements to the spec, then confirms the smallest affected suite. Use for new behavior, changed contracts, and bug fixes that need a regression test.
version: 1.0.0
author: fharQA
license: MIT
testingTypes: [e2e, integration]
frameworks: [playwright, vitest]
languages: [typescript, javascript]
domains: [web, api]
agents: [claude-code, cursor, codex, opencode]
---

# Spec-First Testing

You write tests as specifications. The test states the behavior the product must have, fails for the right reason before the change, and passes only when the behavior exists. Adapted from the spec-driven workflow in `momentic-ai/skills`.

## When to Use This Skill

- A new user flow or endpoint is requested
- An existing contract changes (payload shape, route, permission, copy that carries meaning)
- A bug needs a regression test that would have caught it
- A PR review claims "behavior is covered" without a failing-then-passing proof

Do not use this for refactors that must not change behavior. Those are covered by the existing suite; adding a new spec there invents an expectation.

## Workflow

### 1. Read the request and the nearby tests

Read `AGENTS.md`, `tests/e2e/playwright.config.ts`, the affected spec, and any helpers it imports. Specs live in `tests/e2e/specs/*.spec.ts` (project `e2e`) and API specs in `tests/e2e/api/*.spec.ts` (project `api`). There is no page-object layer yet: specs import `{ expect, test }` directly and use `getByTestId`/`getByRole` with `exact: true`. The new spec must look like the specs already there.

### 2. List the tests to add or change

Before writing code, write down:

```markdown
- Add: checkout persists the selected shipping method after returning from payment
- Change: settings page copy assertion (heading renamed)
- Not affected: login, dashboard -- say why
```

If no test is affected, stop and say why. A feature with no test delta is either already covered or untestable; both are findings.

### 3. Write the expectation first

Write the spec so it fails for the intended reason. Keep one changed contract per focused spec.

```typescript
// tests/e2e/specs/checkout.spec.ts
test.describe('Checkout', () => {
  test('keeps the shipping method after payment returns', async ({ page }) => {
    await page.goto('/checkout?method=express');
    await page.getByRole('button', { name: 'Pay', exact: true }).click();
    await page.getByRole('button', { name: 'Return to merchant' }).click();

    // The contract: the choice survives the round trip.
    await expect(page.getByRole('radio', { name: 'Express' })).toBeChecked();
    await expect(page.getByTestId('order-total')).toHaveText('$42.00');
  });
});
```

Rules for the expectation:

- Assert the user-visible contract, not the implementation. No "the reducer was called".
- One behavior per test. Setup lives in `test.beforeEach` or a helper function; this repo has no page-object layer, so do not invent one for a single spec.
- Use web-first assertions. No `waitForTimeout`, no retry-until-green loops.
- Name the test after the contract so a failure reads as a broken promise.
- Data-dependent specs seed first (`pnpm seed`), and must not depend on records another spec mutated.

### 4. Prove the expected failure

Run the new spec against the current code and confirm it fails **on the assertion you intended**, not on a selector, login, or seed error.

```bash
pnpm test:e2e --project=e2e --grep "keeps the shipping method"
```

Save the failing output as evidence (task comment or a file under `tests/e2e/test-results/`). This is the proof that the spec is real, and it is what makes the later pass meaningful.

A failure on setup is not an expected failure. Fix the setup first. If the environment is blocked (no account, no seed, no service), report the blocker and stop; do not disable the test and call the spec done.

### 5. Implement to the spec

Change the product, not the expectation. If the requirement changes mid-implementation, update the spec first and re-prove the failure. Never edit the assertion to match whatever the code happened to do.

### 6. Enable and verify

Run the smallest affected set, plus the spec's nearest neighbor so shared setup is exercised.

```bash
pnpm test:e2e --project=e2e --grep "shipping|checkout"
```

Then run the repo checks:

```bash
pnpm typecheck
```

Rerun only when the end-to-end outcome can reasonably have changed. Do not chase green by widening timeouts or weakening assertions.

## Choosing Coverage

- Start from the behavior the user named. Expand only where the change demonstrably affects another contract.
- Trace shared components to real impact. A change to a shared button does not automatically affect every page that imports it; it affects the pages whose behavior depends on the changed prop.
- Reuse existing setup and fixtures. Do not build new tooling for one test.
- Seed prerequisites, not the behavior under test. A test that seeds "shipping is selected" cannot prove the selection survives.
- Keep unrelated setup, teardown, data, and assertions intact.

## Disabling a Test

Allowed only when a dependency is genuinely unavailable (feature flag off, service down, environment not provisioned). Then:

```typescript
test.fixme(true, 'Blocked: staging payment sandbox not provisioned (QA-412)');
```

Record what must change to re-enable it, and report it as not run. Missing local credentials are a validation gap, not a reason to disable a valid spec.

## Report

State, in this order:

1. Behavior specified and test paths added or changed
2. The expected failure output (or why it could not be produced)
3. Implementation result and the smallest suite run
4. Tests still disabled, not run, or blocked, with owner
5. Any contract you had to change in the spec, and why the requirement changed

## Guardrails

- Never write the assertion after seeing the implementation output and call it spec-first.
- Never delete or broaden a requested assertion because the product fails it; report the product gap.
- Never mark a spec green by adding retries, longer timeouts, or a skip.
- Never claim a spec proves behavior it does not exercise. If the test only covers the happy path, say so.
