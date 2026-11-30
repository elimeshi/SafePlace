import { describe, expect, it } from "vitest";
import { isTypedConfirmMatch } from "../confirm";
import { resolveConfirmSheetStyle, resolveStepDotStyle, resolveTypedFieldStyle } from "../Confirm.styles";
import { resolveProfileButtonStyle, resolveProfileTabStyle } from "../Profile.styles";
import { resolveSettingsRowStyle } from "../Settings.styles";
import { PRESET_COUNT, isPresetIndex, presetSvg } from "../../content/presets";
import { resolveActionButtonStyle } from "../../primitives/ActionButton.styles";
import { theme } from "../../theme";

describe("isTypedConfirmMatch (decision 5: exact word enables the confirm)", () => {
  it.each([
    ["מאשר", true],
    [" מאשר ", true], // keyboard-added space around the word
    ["מאשר\n", true],
    ["מאש", false],
    ["מאשרר", false],
    ["מא שר", false],
    ["אשר", false],
    ["", false],
    ["   ", false],
  ])("%j → %s", (input, expected) => {
    expect(isTypedConfirmMatch(input, "מאשר")).toBe(expected);
  });
  it("an empty word never matches", () => {
    expect(isTypedConfirmMatch("", "")).toBe(false);
  });
});

describe("avatar presets", () => {
  it.each([
    [0, true], [11, true], [-1, false], [12, false], [1.5, false], [Number.NaN, false], [null, false], [undefined, false], ["3", false],
  ])("isPresetIndex(%j) → %s", (i, expected) => {
    expect(isPresetIndex(i)).toBe(expected);
  });
  it("draws 12 distinct presets and nothing for an invalid index", () => {
    const svgs = Array.from({ length: PRESET_COUNT }, (_, i) => presetSvg(i));
    expect(PRESET_COUNT).toBe(12);
    expect(new Set(svgs).size).toBe(12);
    expect(svgs.every((s) => s.startsWith("<svg") && s.endsWith("</svg>"))).toBe(true);
    expect(presetSvg(12)).toBe("");
  });
});

describe("settings row branches (lab .lrow.dis / .lrow.danger / .lrow + .lrow)", () => {
  it("a בקרוב row fades its tile and text, not the row (the pill stays crisp)", () => {
    const s = resolveSettingsRowStyle({ disabled: true });
    expect(s.tile.opacity).toBe(0.5);
    expect(s.text.opacity).toBe(0.5);
    expect(s.row.opacity).toBeUndefined();
  });
  it("danger paints title, icon and tile red; divider adds the hairline", () => {
    const s = resolveSettingsRowStyle({ danger: true, divider: true });
    expect([s.title.color, s.iconColor, s.tile.backgroundColor]).toEqual([theme.colors.danger, theme.colors.danger, theme.colors.dangerSoft]);
    expect(s.row.borderTopWidth).toBe(1);
    expect(resolveSettingsRowStyle({}).row.borderTopWidth).toBeUndefined();
  });
});

describe("profile buttons and tabs", () => {
  it.each([
    ["primary", theme.colors.primary, theme.colors.white],
    ["secondary", theme.colors.blue100, theme.colors.primary],
    ["disabled", theme.colors.background, theme.colors.ink400],
  ] as const)("%s → %s ground, %s label", (kind, bg, fg) => {
    const s = resolveProfileButtonStyle(kind, false);
    expect(s.container.backgroundColor).toBe(bg);
    expect(s.label.color).toBe(fg);
  });
  it("narrow buttons size to content; wide ones share the row", () => {
    expect(resolveProfileButtonStyle("secondary", true).container).toMatchObject({ flexGrow: 0, paddingHorizontal: 14 });
    expect(resolveProfileButtonStyle("secondary", false).container.flex).toBe(1);
  });
  it("only the active tab is underlined", () => {
    expect(resolveProfileTabStyle(true).tab.borderBottomColor).toBe(theme.colors.primary);
    expect(resolveProfileTabStyle(false).tab.borderBottomColor).toBe("transparent");
  });
});

describe("confirm sheet", () => {
  it("title sits 4px under a step row / icon, 12px under the bare grab", () => {
    expect(resolveConfirmSheetStyle({ hasLead: true }).title.paddingTop).toBe(4);
    expect(resolveConfirmSheetStyle({ hasLead: false }).title.paddingTop).toBe(12);
  });
  it("the active step dot stretches to 22px", () => {
    expect(resolveStepDotStyle(true)).toMatchObject({ width: 22, backgroundColor: theme.colors.primary });
    expect(resolveStepDotStyle(false)).toMatchObject({ width: 7, backgroundColor: theme.colors.border });
  });
  it("the typed field rings only when active", () => {
    expect(resolveTypedFieldStyle(true).field.borderColor).toBe(theme.colors.primary);
    expect(resolveTypedFieldStyle(false).field.boxShadow).toBeUndefined();
  });
  it("a disabled confirm dims to .4 and drops its shadow; danger is red", () => {
    expect(resolveActionButtonStyle("primary", true).container).toMatchObject({ opacity: 0.4 });
    expect(resolveActionButtonStyle("primary", true).container.boxShadow).toBeUndefined();
    expect(resolveActionButtonStyle("danger").container.backgroundColor).toBe(theme.colors.danger);
  });
});
