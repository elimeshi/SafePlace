import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { settingsErrorCode, type ConfigSnapshot, type SettingsApi, type StaffMember } from "../api/settings";
import { settingsCopy as s, staffCopy } from "../copy/admin";
import { SettingsProvider, type SettingsPreset } from "../pages/admin/SettingsContext";
import { SettingsPage } from "../pages/admin/SettingsPage";
import { StaffPage } from "../pages/admin/StaffPage";
import { fakeApi, fakeSettings, renderAt, staff } from "./helpers";

afterEach(cleanup);

const snapshot = (can_edit: boolean): ConfigSnapshot => ({
  values: { low_max: 0.2, high_min: 0.8, model_id: "m", escalation_model_id: null, ai_answer_mode: "blind", batch_size: 20 },
  editable: ["low_max", "high_min", "batch_size"],
  can_edit,
  changes: {},
});
const show = (api: SettingsApi, ui: React.ReactNode, role: "admin" | "senior_admin" = "senior_admin", preset?: SettingsPreset) =>
  renderAt("/admin/settings", fakeApi(staff(role)), <SettingsProvider api={api} preset={preset}>{ui}</SettingsProvider>);

it.each([
  ["42501", "you cannot change your own staff account", "self"],
  ["42501", "staff access denied", "forbidden"],
  ["55000", "the last active senior admin cannot be removed", "last_senior"],
  ["22023", "setting region_blur_enabled is locked", "locked"],
  ["22023", "setting claim_minutes is unchanged", "unchanged"],
  ["22023", "a settings change needs a reason", "needs_reason"],
  ["22023", "invalid value for low_max", "invalid"],
])("Postgres %s (%s) maps to %s", (code, message, expected) => {
  expect(settingsErrorCode({ code, message })).toBe(expected);
});

describe("settings", () => {
  it("saves only after a reason, one key at a time, keeping the band ordered", async () => {
    const setConfig = vi.fn(async () => {});
    const config = vi.fn(async () => snapshot(true));
    show(fakeSettings({ config, setConfig }), <SettingsPage />, "senior_admin", { draft: { low_max: 0.85, high_min: 0.9 } });
    fireEvent.click(await screen.findByRole("button", { name: s.saveOpen }));
    expect(screen.getByText("0.800")).toBeTruthy();
    const save = screen.getByRole("button", { name: s.confirm.save }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(s.confirm.reason), { target: { value: "data" } });
    fireEvent.click(save);
    // Raising the band: the upper threshold first, or 0.85 < 0.80 would break it.
    await waitFor(() => expect(setConfig.mock.calls).toEqual([["high_min", 0.9, "data"], ["low_max", 0.85, "data"]]));
    await waitFor(() => expect(config).toHaveBeenCalledTimes(2));
  });

  it("is read-only for a plain admin", async () => {
    show(fakeSettings({ config: async () => snapshot(false) }), <SettingsPage />, "admin", { draft: { batch_size: 30 } });
    expect(((await screen.findByLabelText(s.keys.batch_size![0])) as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: s.saveOpen })).toBeNull();
  });

  const member = (active: boolean): StaffMember => ({
    user_id: "u1",
    display_name: "Dan",
    email: "dan@…",
    role: "reviewer",
    active,
    mfa: true,
    last_sign_in_at: null,
    created_at: "2026-11-01T00:00:00Z",
    deactivated_at: null,
    is_me: false,
  });

  it("admins read the staff list without any action", async () => {
    show(fakeSettings({ staff: async () => [member(true)] }), <StaffPage />, "admin");
    expect(await screen.findByText("Dan")).toBeTruthy();
    expect(screen.queryByRole("button", { name: staffCopy.invite })).toBeNull();
    expect(screen.queryByRole("button", { name: staffCopy.actions.deactivate })).toBeNull();
  });

  it("a senior reactivates a deactivated member only with a reason", async () => {
    const reactivate = vi.fn(async () => {});
    show(fakeSettings({ staff: async () => [member(false)], reactivate }), <StaffPage />);
    fireEvent.click(await screen.findByRole("button", { name: staffCopy.actions.reactivate }));
    const confirm = screen.getAllByRole("button", { name: staffCopy.reactivateDialog.confirm }).at(-1) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(s.confirm.reason), { target: { value: "back from leave" } });
    fireEvent.click(confirm);
    await waitFor(() => expect(reactivate).toHaveBeenCalledWith("u1", "back from leave"));
  });
});
