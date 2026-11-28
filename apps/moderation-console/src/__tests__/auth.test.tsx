import { cleanup, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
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
