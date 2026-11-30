import { describe, expect, it, vi } from "vitest";
import { resignOnce } from "../resignOnce";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("resignOnce", () => {
  it("re-signs once per original uri and applies only a served url", async () => {
    const tried = new Set<string>();
    const apply = vi.fn();
    const resign = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValueOnce("https://fresh")
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error("not visible"));

    resignOnce(tried, "https://a", resign, apply);
    resignOnce(tried, "https://a", resign, apply); // the fresh url failed too: no second try
    await flush();
    expect(resign).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledWith("https://fresh");

    resignOnce(tried, "https://b", resign, apply); // served nothing (now filtered): nothing applied
    resignOnce(tried, "https://c", resign, apply); // not visible (throws): swallowed, nothing applied
    await flush();
    expect(resign).toHaveBeenCalledTimes(3);
    expect(apply).toHaveBeenCalledTimes(1);
  });
});
