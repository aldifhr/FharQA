import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import type { Doc, Id } from "@convex/_generated/dataModel";
import { api } from "@convex/_generated/api";
import {
  Button,
  Card,
  Field,
  Modal,
  PriorityPill,
  StatusPill,
  TextInput,
  cardHeadClassName,
  formClassName,
  formGridClassName,
  loadingClassName,
  modalActionsClassName,
  selectClassName,
  tableClassName,
  tableWrapClassName,
  tagClassName,
  tagsClassName,
  tdClassName,
  textareaClassName,
  thClassName,
} from "../components/ui";
import { cn } from "../lib/utils";
import {
  STEP_ACTIONS,
  WEB_TEST_TYPE_LABELS,
  type StepAction,
  type WebTestType,
} from "../lib/web";

type WorkspaceData = NonNullable<FunctionReturnType<typeof api.webTests.getTest>>;
type WebCase = Doc<"webCases">;
type WebStep = WebCase["steps"][number];

const PRIORITIES = ["low", "medium", "high", "critical"] as const;

const ACTION_HINTS: Partial<Record<StepAction, string>> = {
  goto: "target = URL",
  fill: "target = selector, value = text",
  click: "target = selector",
  press: "target = selector, value = key",
  select: "target = selector, value = option",
  wait: "target = selector or value = ms",
  expect_visible: "target = selector",
  expect_not_visible: "target = selector",
  expect_text: "target = selector (optional), value = text",
  expect_url: "value = URL fragment",
  expect_title: "value = title fragment",
  expect_attribute: "target = selector, value = attribute",
  expect_status: "value = HTTP status",
};

export function CasesTab({
  data,
  reviewer,
}: {
  data: WorkspaceData;
  reviewer: string;
}) {
  const generateCases = useAction(api.webGenerate.generateCases);
  const setApproval = useMutation(api.webTests.setCaseApproval);
  const bulkApprove = useMutation(api.webTests.bulkApprove);
  const deleteCase = useMutation(api.webTests.deleteCase);

  const [editing, setEditing] = useState<WebCase | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const cases = data.cases;
  const explorationsReady = data.latestExploration?.status === "completed";
  const drafts = cases.filter((item) => item.approvalStatus === "draft").length;

  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function generate() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await generateCases({
        testId: data.test._id,
        replaceDrafts: true,
      });
      setNotice(
        `${result.count} case(s) generated from ${result.source === "ai" ? "the AI model" : "the observation map"}. ${result.notice}`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3.5">
      <Card>
        <div className={cardHeadClassName}>
          <div>
            <h2 className="text-[15px] font-semibold">Test case review</h2>
            <p className="mt-0.5 max-w-[90ch] text-[12.5px] text-faint">
              Generated cases stay in draft until a human approves them. Only
              approved cases execute. Cases without an{" "}
              <code className="text-[11.5px]">expect_*</code> step are reported as
              blocked, never passed.
            </p>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="primary"
              disabled={busy || !explorationsReady}
              onClick={() => void generate()}
              title={
                explorationsReady
                  ? undefined
                  : "Run a completed exploration before generating cases."
              }
            >
              {busy ? "Working…" : "Generate cases with AI"}
            </Button>
            <Button
              disabled={cases.length === 0 || busy}
              onClick={() => void run(() => bulkApprove({ testId: data.test._id, approvalStatus: "approved" }))}
            >
              Approve all
            </Button>
            <Button onClick={() => setEditing("new")}>Add case manually</Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px] text-faint">
          <span>{cases.length} total</span>
          <span>·</span>
          <span>{data.caseCounts.approved} approved</span>
          <span>·</span>
          <span>{drafts} draft</span>
          <span>·</span>
          <span>{data.caseCounts.rejected} rejected</span>
          {data.latestExploration ? (
            <span className={cn("ml-auto", explorationsReady ? "" : "text-warn")}>
              Exploration: {data.latestExploration.status}
            </span>
          ) : (
            <span className="ml-auto text-warn">No exploration yet</span>
          )}
        </div>

        {!explorationsReady ? (
          <p className="mt-2 rounded-lg border border-warn/30 bg-warn/5 px-3 py-2 text-[12.5px] text-warn">
            Run a completed exploration first. Generation and execution require a
            verified observation map.
          </p>
        ) : null}
        {error ? (
          <p className="mt-2 rounded-lg border border-down/25 bg-down/5 px-3 py-2 text-[12.5px] text-down">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="mt-2 rounded-lg border border-line bg-soft px-3 py-2 text-[12.5px]">
            {notice}
          </p>
        ) : null}
      </Card>

      {cases.length === 0 ? (
        <Card>
          <p className={loadingClassName}>
            No test cases yet. Generate them from the exploration or add one
            manually.
          </p>
        </Card>
      ) : (
        <Card className="p-0">
          <div className={tableWrapClassName}>
            <table className={tableClassName}>
              <thead>
                <tr>
                  <th className={thClassName}>Case</th>
                  <th className={thClassName}>Type</th>
                  <th className={thClassName}>Priority</th>
                  <th className={thClassName}>Source</th>
                  <th className={thClassName}>Review</th>
                  <th className={thClassName} />
                </tr>
              </thead>
              <tbody>
                {cases.map((item) => {
                  const verified = item.steps.some((step) =>
                    step.action.startsWith("expect_"),
                  );
                  return (
                    <tr key={item._id}>
                      <td className={tdClassName}>
                        <div className="font-medium">
                          <span className="mr-1.5 font-mono text-[11px] text-faint">
                            {item.code}
                          </span>
                          {item.scenario}
                        </div>
                        <div className="text-[11px] text-faint">
                          {item.steps.length} step(s)
                          {verified ? "" : " · no explicit verification"}
                        </div>
                        {item.observations.length > 0 ? (
                          <div className={tagsClassName}>
                            {item.observations.slice(0, 2).map((url) => (
                              <span key={url} className={tagClassName}>
                                {url}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </td>
                      <td className={tdClassName}>
                        {WEB_TEST_TYPE_LABELS[item.testType as WebTestType] ??
                          item.testType}
                      </td>
                      <td className={tdClassName}>
                        <PriorityPill priority={item.priority} />
                      </td>
                      <td className={tdClassName}>{item.source}</td>
                      <td className={tdClassName}>
                        <StatusPill status={item.approvalStatus} />
                      </td>
                      <td className={tdClassName + " text-right whitespace-nowrap"}>
                        <div className="flex justify-end gap-1">
                          <Button size="sm" onClick={() => setEditing(item)}>
                            Edit
                          </Button>
                          {item.approvalStatus !== "approved" ? (
                            <Button
                              size="sm"
                              variant="success"
                              disabled={busy}
                              onClick={() =>
                                void run(() =>
                                  setApproval({
                                    caseId: item._id,
                                    approvalStatus: "approved",
                                  }),
                                )
                              }
                            >
                              Approve
                            </Button>
                          ) : null}
                          {item.approvalStatus !== "rejected" ? (
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={busy}
                              onClick={() =>
                                void run(() =>
                                  setApproval({
                                    caseId: item._id,
                                    approvalStatus: "rejected",
                                  }),
                                )
                              }
                            >
                              Reject
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => {
                              if (
                                window.confirm(
                                  `Delete ${item.code}? This cannot be undone.`,
                                )
                              ) {
                                void run(() => deleteCase({ caseId: item._id }));
                              }
                            }}
                          >
                            Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {editing ? (
        <CaseEditor
          testId={data.test._id}
          initial={editing === "new" ? undefined : editing}
          reviewer={reviewer}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function CaseEditor({
  testId,
  initial,
  reviewer,
  onClose,
}: {
  testId: Id<"webTests">;
  initial?: WebCase;
  reviewer: string;
  onClose: () => void;
}) {
  const createCase = useMutation(api.webTests.createCase);
  const updateCase = useMutation(api.webTests.updateCase);
  const [steps, setSteps] = useState<WebStep[]>(
    initial?.steps.map((step) => ({ ...step })) ?? [
      { action: "goto", target: "" },
      { action: "expect_visible", target: "" },
    ],
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [meta, setMeta] = useState({
    scenario: initial?.scenario ?? "",
    description: initial?.description ?? "",
    preconditions: initial?.preconditions ?? "",
    testData: initial?.testData ?? "",
    expectedResult: initial?.expectedResult ?? "",
    priority: initial?.priority ?? "medium",
    testType: initial?.testType ?? "functional",
  });

  function patchStep(index: number, patch: Partial<WebStep>) {
    setSteps((current) =>
      current.map((step, at) => (at === index ? { ...step, ...patch } : step)),
    );
  }

  async function save() {
    setBusy(true);
    setError(null);
    const cleanSteps = steps.map((step) => ({
      action: step.action,
      ...(step.target?.trim() ? { target: step.target.trim() } : {}),
      ...(step.value?.trim() ? { value: step.value.trim() } : {}),
      ...(step.expected?.trim() ? { expected: step.expected.trim() } : {}),
      ...(step.description?.trim()
        ? { description: step.description.trim() }
        : {}),
    }));
    try {
      if (initial) {
        await updateCase({
          caseId: initial._id,
          scenario: meta.scenario,
          description: meta.description,
          preconditions: meta.preconditions,
          steps: cleanSteps,
          testData: meta.testData,
          expectedResult: meta.expectedResult,
          priority: meta.priority as (typeof PRIORITIES)[number],
          testType: meta.testType as WebTestType,
        });
      } else {
        await createCase({
          testId,
          scenario: meta.scenario,
          description: meta.description,
          preconditions: meta.preconditions,
          steps: cleanSteps,
          testData: meta.testData,
          expectedResult: meta.expectedResult,
          priority: meta.priority as (typeof PRIORITIES)[number],
          testType: meta.testType as WebTestType,
          approvalStatus: "draft",
        });
      }
      void reviewer;
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  const hasVerification = steps.some((step) => step.action.startsWith("expect_"));

  return (
    <Modal
      title={initial ? `Edit ${initial.code}` : "New test case"}
      onClose={onClose}
      wide
    >
      <div className={formClassName}>
        {error ? (
          <p className="rounded-lg border border-down/25 bg-down/5 px-3 py-2 text-[12.5px] text-down">
            {error}
          </p>
        ) : null}
        <Field label="Scenario">
          <TextInput
            value={meta.scenario}
            onChange={(event) =>
              setMeta({ ...meta, scenario: event.target.value })
            }
            placeholder="Submit the contact form with a valid email"
          />
        </Field>
        <div className={formGridClassName}>
          <Field label="Test type">
            <select
              className={selectClassName}
              value={meta.testType}
              onChange={(event) =>
                setMeta({ ...meta, testType: event.target.value as WebTestType })
              }
            >
              {Object.entries(WEB_TEST_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Priority">
            <select
              className={selectClassName}
              value={meta.priority}
              onChange={(event) =>
                setMeta({
                  ...meta,
                  priority: event.target.value as (typeof PRIORITIES)[number],
                })
              }
            >
              {PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className={formGridClassName}>
          <Field label="Preconditions">
            <TextInput
              value={meta.preconditions}
              onChange={(event) =>
                setMeta({ ...meta, preconditions: event.target.value })
              }
            />
          </Field>
          <Field label="Test data" hint="Never store real credentials.">
            <TextInput
              value={meta.testData}
              onChange={(event) =>
                setMeta({ ...meta, testData: event.target.value })
              }
            />
          </Field>
        </div>
        <Field label="Description">
          <textarea
            className={textareaClassName}
            rows={2}
            value={meta.description}
            onChange={(event) =>
              setMeta({ ...meta, description: event.target.value })
            }
          />
        </Field>
        <Field label="Expected result">
          <textarea
            className={textareaClassName}
            rows={2}
            value={meta.expectedResult}
            onChange={(event) =>
              setMeta({ ...meta, expectedResult: event.target.value })
            }
            placeholder="What a human should observe when the case passes"
          />
        </Field>

        <div className="rounded-xl border border-line p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[12.5px] font-medium text-ink-2">Steps</span>
            <Button
              size="sm"
              onClick={() =>
                setSteps((current) => [...current, { action: "expect_visible" }])
              }
            >
              Add step
            </Button>
          </div>
          <div className="flex flex-col gap-2">
            {steps.map((step, index) => (
              <div
                key={index}
                className="grid grid-cols-[130px_minmax(0,1fr)_minmax(0,1fr)_28px] items-start gap-1.5 max-[760px]:grid-cols-1"
              >
                <select
                  className={selectClassName}
                  value={step.action}
                  onChange={(event) =>
                    patchStep(index, {
                      action: event.target.value as StepAction,
                    })
                  }
                >
                  {STEP_ACTIONS.map((action) => (
                    <option key={action} value={action}>
                      {action}
                    </option>
                  ))}
                </select>
                <TextInput
                  value={step.target ?? ""}
                  onChange={(event) => patchStep(index, { target: event.target.value })}
                  placeholder={ACTION_HINTS[step.action as StepAction] ?? "target"}
                />
                <TextInput
                  value={step.value ?? ""}
                  onChange={(event) => patchStep(index, { value: event.target.value })}
                  placeholder="value"
                />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove step ${index + 1}`}
                  onClick={() =>
                    setSteps((current) => current.filter((_, at) => at !== index))
                  }
                >
                  ✕
                </Button>
              </div>
            ))}
          </div>
          <p className={cn("mt-2 text-[11.5px]", hasVerification ? "text-faint" : "text-warn")}>
            {hasVerification
              ? "This case contains explicit verification. It can pass only when that verification succeeds."
              : "No expect_* step. The runner will report this case as blocked, not passed."}
          </p>
        </div>

        <div className={modalActionsClassName}>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy} onClick={() => void save()}>
            {busy ? "Saving…" : initial ? "Save changes" : "Create case"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
