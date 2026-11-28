import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ConsoleMe, SessionEvent } from "../api/session";
import { AppRoutes } from "../App";
import { authCopy } from "../copy/auth";
import { reviewCopy } from "../copy/review";
import { fakeApi, renderAt, staff } from "./helpers";

afterEach(cleanup);

// The sign-in state machine, driven through the router from a deep link.
it.each([
  ["no session", null, true, authCopy.login.title],
  ["aal1 with a verified factor", staff("reviewer", { aal: "aal1" }), true, authCopy.mfa.title],
  ["aal1 without a factor", staff("reviewer", { aal: "aal1" }), false, authCopy.enroll.title],
  ["deactivated, before 2FA", staff("admin", { aal: "aal1", active: false }), false, authCopy.deactivated.title],
  ["aal2, active", staff("reviewer"), true, reviewCopy.queueTitle],
] as const)("%s", async (_, me, totp, heading) => {
  const enrollTotp = vi.fn(async () => ({ factorId: "f1", secret: "ABCD", qr: null }));
  renderAt("/review", fakeApi(me, { hasVerifiedTotp: async () => totp, enrollTotp }), <AppRoutes />);
  expect(await screen.findByRole("heading", { name: heading })).toBeTruthy();
  // Only the enrol screen may create a TOTP factor.
  expect(enrollTotp).toHaveBeenCalledTimes(heading === authCopy.enroll.title ? 1 : 0);
});

it("an app (non-staff) account is signed out and refused, never asked to enrol 2FA", async () => {
  const signOut = vi.fn(async () => {});
  const enrollTotp = vi.fn();
  renderAt("/review", fakeApi(staff(null, { aal: "aal1" }), { signOut, enrollTotp }), <AppRoutes />);
  expect(await screen.findByRole("alert")).toHaveProperty("textContent", authCopy.errors.not_staff);
  expect(signOut).toHaveBeenCalled();
  expect(enrollTotp).not.toHaveBeenCalled();
});

it("a sign-out event wins over a refresh still in flight", async () => {
  let emit: (e: SessionEvent) => void = () => {};
  const pending: Array<(me: ConsoleMe) => void> = [];
  const api = fakeApi(staff("reviewer"), {
    me: () => new Promise<ConsoleMe>((resolve) => pending.push(resolve)),
    subscribe: (cb) => {
      emit = cb;
      return () => {};
    },
  });
  renderAt("/review", api, <AppRoutes />);
  await act(async () => emit("signed_out"));
  expect(await screen.findByRole("heading", { name: authCopy.login.title })).toBeTruthy();
  // The stale "ready" result arrives after the sign-out and must be dropped.
  await act(async () => pending.forEach((resolve) => resolve(staff("reviewer"))));
  expect(screen.queryByRole("heading", { name: reviewCopy.queueTitle })).toBeNull();
  expect(screen.getByRole("heading", { name: authCopy.login.title })).toBeTruthy();
});

it("a thrown verify shows the network error and frees the form", async () => {
  const api = fakeApi(staff("reviewer", { aal: "aal1" }), { verifyTotp: () => Promise.reject(new Error("offline")) });
  renderAt("/login/mfa", api, <AppRoutes />);
  const input = await screen.findByLabelText(authCopy.mfa.codeLabel);
  fireEvent.change(input, { target: { value: "123456" } });
  fireEvent.click(screen.getByRole("button", { name: authCopy.mfa.submit }));
  expect((await screen.findByRole("alert")).textContent).toBe(authCopy.errors.network);
  fireEvent.change(input, { target: { value: "654321" } });
  expect(screen.getByRole("button", { name: authCopy.mfa.submit })).toHaveProperty("disabled", false);
});

it("invite link: a 12+ character password typed twice, then updateUser, then 2FA enrolment", async () => {
  const setPassword = vi.fn(async () => null);
  const api = fakeApi(staff("senior_admin", { aal: "aal1" }), { hasVerifiedTotp: async () => false, setPassword });
  renderAt("/login/set-password", api, <AppRoutes />);
  const c = authCopy.setPassword;
  const pw = await screen.findByLabelText(c.password);
  const again = screen.getByLabelText(c.confirm);
  const submit = screen.getByRole("button", { name: c.submit });
  for (const [a, b] of [["short-pass1", "short-pass1"], ["long-enough-pass", "long-enough-pasS"]]) {
    fireEvent.change(pw, { target: { value: a } });
    fireEvent.change(again, { target: { value: b } });
    fireEvent.submit(submit);
    expect(submit).toHaveProperty("disabled", true);
  }
  expect(screen.getByText(c.mismatch)).toBeTruthy();
  expect(setPassword).not.toHaveBeenCalled();
  fireEvent.change(again, { target: { value: "long-enough-pass" } });
  fireEvent.click(submit);
  expect(await screen.findByRole("heading", { name: authCopy.enroll.title })).toBeTruthy();
  expect(setPassword).toHaveBeenCalledWith("long-enough-pass");
});

it("an expired invite link shows the ask-for-a-new-invite card", async () => {
  renderAt("/login/set-password", fakeApi(null, { linkSession: async () => "invalid_link" }), <AppRoutes />);
  expect(await screen.findByRole("heading", { name: authCopy.invalidLink.title })).toBeTruthy();
});
