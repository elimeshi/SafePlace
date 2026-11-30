import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONTENT_GROUPS, type ContentGroup } from "@safeplace/visibility-policy";
import { reviewErrorCode, type ReviewApi, type ReviewTask } from "../api/review";
import { LevelPicker, type Levels } from "../components/LevelPicker";
import { reviewCopy as c } from "../copy/review";
import { TaskRoute } from "../pages/review/TaskPage";
import { fakeApi, fakeReview, renderAt, staff } from "./helpers";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/**
 * The claim clock (Date and the page's 1 s tick) under test control; setTimeout stays
 * real so Testing Library's findBy/waitFor still poll. `pass(ms)` moves time and ticks.
 */
function controlClock() {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  return (ms: number) => act(() => void vi.advanceTimersByTime(ms));
}

it.each([
  ["42501", "no active claim on this task", "not_claimed"],
  ["42501", "no claim on this task", "not_claimed"],
  ["42501", "claim expired", "claim_expired"],
  ["42501", "you skipped this task", "forbidden"],
  ["42501", "two pairs of eyes: an appeal goes to a different reviewer", "forbidden"],
  ["P0002", "task not found", "not_found"],
  ["55000", "task already resolved", "resolved"],
  ["22023", "invalid skip reason", "invalid"],
  ["55P03", "task is claimed by someone else", "claimed_by_other"],
  [undefined, "Failed to fetch", "network"],
])("Postgres %s (%s) maps to %s", (code, message, expected) => {
  expect(reviewErrorCode({ code, message })).toBe(expected);
});

describe("level picker keyboard (RTL: left is stricter)", () => {
  it.each<[string, Levels, number | null]>([
    ["2", {}, 2],
    ["0", { violence: 2 }, 0],
    ["ArrowLeft", {}, 0],
    ["ArrowLeft", { violence: 1 }, 2],
    ["ArrowRight", { violence: 1 }, 0],
    ["ArrowLeft", { violence: 2 }, null],
    ["3", {}, null],
  ])("%s on violence %j sets %s", (key, value, expected) => {
    const onChange = vi.fn();
    const onFocus = vi.fn();
    render(<LevelPicker value={value} focus="sex" onFocus={onFocus} onChange={onChange} />);
    const group = screen.getByRole("radiogroup", { name: c.groups.violence.he });
    fireEvent.focus(group);
    fireEvent.keyDown(group, { key });
    expect(onFocus).toHaveBeenCalledWith("violence");
    expect(onChange.mock.calls).toEqual(expected === null ? [] : [["violence", expected]]);
  });
});

const task = (over: Partial<ReviewTask> = {}): ReviewTask => ({
  id: "t1",
  reason: "ai_medium_confidence",
  contextKind: "public",
  text: "post text",
  groupName: null,
  commentOn: null,
  uploaderLabel: "A",
  reporterLabel: null,
  reportCategory: null,
  reporterNote: null,
  uploaderNote: null,
  lane: "images",
  slaDueAt: new Date(Date.now() + 3_600_000).toISOString(),
  claimedUntil: new Date(Date.now() + 600_000).toISOString(),
  isAppeal: false,
  stuck: false,
  media: [{ id: "m1", contentType: "image/jpeg" }],
  siblings: [{ taskId: "t1", mediaId: "m1", position: 1, state: "mine" }],
  ...over,
});

function renderTask(over: Partial<ReviewApi> = {}) {
  const review = fakeReview({ get: async () => task(), ...over });
  renderAt(
    "/review/task/t1",
    fakeApi(staff("reviewer")),
    <Routes>
      <Route path="/review/task/:id" element={<TaskRoute />} />
    </Routes>,
    review
  );
  return review;
}

const button = (label: string) => screen.findByRole("button", { name: new RegExp(label) }) as Promise<HTMLButtonElement>;
const pick = (g: ContentGroup, n: string) =>
  fireEvent.click(within(screen.getByRole("radiogroup", { name: c.groups[g].he })).getByRole("radio", { name: n }));

it.each([
  [{ contextKind: "comment", commentOn: "followers" }, c.commentOn.followers],
  [{ contextKind: "message", text: null }, c.task.ctx.messageTextHidden],
] as const)("context card for %j shows %s", async (over, shown) => {
  renderTask({ get: async () => task(over) });
  expect(await screen.findByText(shown)).toBeTruthy();
});

it("submit stays disabled until all four groups have a level", async () => {
  renderTask();
  const save = await button(c.task.save);
  for (const g of CONTENT_GROUPS) {
    expect(save.disabled).toBe(true);
    pick(g, "1");
  }
  expect(save.disabled).toBe(false);
});

it.each([
  ["reveal", "the button", () => button(c.task.reveal).then((b) => fireEvent.click(b))],
  ["reveal", "the R key", () => button(c.task.reveal).then(() => fireEvent.keyDown(window, { key: "r", code: "KeyR" }))],
  ["colour", "the button", () => button(c.task.colour).then((b) => fireEvent.click(b))],
])("%s by %s is logged with review_log_reveal", async (kind, _, act) => {
  const logReveal = vi.fn(async () => {});
  renderTask({ logReveal });
  await act();
  await waitFor(() => expect(logReveal).toHaveBeenCalledWith("t1", "m1", kind));
  if (kind === "reveal") expect(await screen.findByText(c.task.stamp.gray)).toBeTruthy();
});

it("shows the lock-expired banner when claimed_until passes and disables the decision", async () => {
  const pass = controlClock();
  renderTask({ get: async () => task({ claimedUntil: new Date(Date.now() + 300).toISOString() }) });
  const save = await button(c.task.save);
  expect(screen.queryByText(c.task.lockBanner)).toBeNull();
  pass(1000);
  expect(screen.getByText(c.task.lockBanner)).toBeTruthy();
  for (const g of CONTENT_GROUPS) pick(g, "0");
  expect(save.disabled).toBe(true);
  expect(screen.getByRole("button", { name: c.task.reclaim })).toBeTruthy();
});

it("a lapsed claim drops the image back to blurred: after re-claiming it must be revealed (and logged) again", async () => {
  const pass = controlClock();
  const logReveal = vi.fn(async () => {});
  renderTask({
    logReveal,
    get: async () => task({ claimedUntil: new Date(Date.now() + 1200).toISOString() }),
    claim: async () => new Date(Date.now() + 600_000).toISOString(),
  });
  fireEvent.click(await button(c.task.reveal));
  expect(await screen.findByText(c.task.stamp.gray)).toBeTruthy();
  pass(2000);
  fireEvent.click(screen.getByRole("button", { name: c.task.reclaim }));
  await waitFor(() => expect(screen.queryByRole("button", { name: c.task.reclaim })).toBeNull());
  expect(screen.getByText(c.task.stamp.blurred)).toBeTruthy();
  expect(logReveal).toHaveBeenCalledTimes(1);
});

it("after deciding one image, a claimable sibling is claimed and opened", async () => {
  const siblings: ReviewTask["siblings"] = [
    { taskId: "t1", mediaId: "m1", position: 1, state: "mine" },
    { taskId: "t2", mediaId: "m2", position: 2, state: "claimable" },
  ];
  const claim = vi.fn(async () => new Date(Date.now() + 600_000).toISOString());
  const get = vi.fn(async (id: string) => task({ id, siblings }));
  renderTask({ get, claim, decide: async () => ({ decision_id: "d", copies: 0, ai_levels: null }) });
  const save = await button(c.task.save);
  for (const g of CONTENT_GROUPS) pick(g, "0");
  fireEvent.click(save);
  await waitFor(() => expect(get).toHaveBeenCalledWith("t2"));
  expect(claim).toHaveBeenCalledWith("t2");
});
