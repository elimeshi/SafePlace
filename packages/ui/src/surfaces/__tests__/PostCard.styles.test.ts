import { describe, expect, it } from "vitest";
import { postCardMediaMode, resolveCardStyle, resolvePostCardParts } from "../PostCard.styles";
import { theme } from "../../theme";

describe("postCardMediaMode", () => {
  it("no media → none", () => {
    expect(postCardMediaMode({ hasMedia: false, filtered: false })).toBe("none");
    expect(postCardMediaMode({ hasMedia: false, filtered: true })).toBe("none");
  });
  it("media, not filtered → image", () => {
    expect(postCardMediaMode({ hasMedia: true, filtered: false })).toBe("image");
  });
  it("media, filtered → the placeholder (UI defense-in-depth)", () => {
    expect(postCardMediaMode({ hasMedia: true, filtered: true })).toBe("filtered");
  });
});

describe("resolveCardStyle (Q6 full width, .pf-flat .card.soft)", () => {
  it("is a white block with no radius and no shadow", () => {
    expect(resolveCardStyle()).toEqual({ backgroundColor: theme.colors.white });
  });
});

describe("resolvePostCardParts", () => {
  it("header: 11px gap, 15/16/10 padding; name Rubik 600 15, time Assistant 13", () => {
    const p = resolvePostCardParts();
    expect(p.header).toMatchObject({ gap: 11, paddingTop: 15, paddingHorizontal: 16, paddingBottom: 10 });
    expect(p.name).toMatchObject({ fontFamily: "Rubik_600SemiBold", fontSize: 15 });
    expect(p.time).toMatchObject({ fontFamily: "Assistant_400Regular", fontSize: 13 });
  });
  it("body is 16px at line-height 1.62", () => {
    const p = resolvePostCardParts();
    expect(p.body.fontSize).toBe(16);
    expect(p.body.lineHeight).toBe(25.90625);
  });
});
