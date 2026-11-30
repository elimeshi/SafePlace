/**
 * The 12 code-drawn avatar presets (phase-5a plan decision 9): non-figurative
 * patterns from the brand palette, ported verbatim from personal-lab.html
 * `PRESETS` / `presetSvg`. App assets, not user media, so no pipeline. The
 * user's initial is drawn on top by PresetAvatar.
 */

type PatternKind =
  | "rings"
  | "stripes"
  | "dots"
  | "waves"
  | "diag"
  | "grid"
  | "arc"
  | "tri"
  | "half"
  | "checker"
  | "sun"
  | "zig";

const PRESETS: ReadonlyArray<readonly [bg: string, fg: string, kind: PatternKind]> = [
  ["#2E3A8C", "#22C3D6", "rings"], ["#22C3D6", "#2E3A8C", "stripes"], ["#5B8C5A", "#DDEBD4", "dots"], ["#1B2352", "#4451A6", "waves"],
  ["#D97706", "#FDE7C4", "diag"], ["#4451A6", "#C4CBEC", "grid"], ["#157C8A", "#9FE3EC", "arc"], ["#7C6A9C", "#E6E0F2", "tri"],
  ["#B08968", "#F1E4D3", "half"], ["#2E3760", "#8A93B5", "checker"], ["#0E7490", "#CFF3F8", "sun"], ["#5B6B85", "#E5E8F7", "zig"],
];

export const PRESET_COUNT = PRESETS.length;

/** A stored preset id is valid only as an integer in [0, 12); anything else renders the initial. */
export function isPresetIndex(i: unknown): i is number {
  return typeof i === "number" && Number.isInteger(i) && i >= 0 && i < PRESET_COUNT;
}

const QUARTERS = [0, 25, 50, 75];

function pattern(kind: PatternKind, bg: string, fg: string): string {
  switch (kind) {
    case "rings":
      return `<circle cx="50" cy="50" r="42" fill="none" stroke="${fg}" stroke-width="7" opacity=".55"/><circle cx="50" cy="50" r="26" fill="none" stroke="${fg}" stroke-width="7" opacity=".55"/>`;
    case "stripes":
      return [0, 1, 2, 3, 4, 5].map((n) => `<rect x="${n * 20 - 10}" y="-10" width="9" height="130" fill="${fg}" opacity=".35" transform="rotate(30 50 50)"/>`).join("");
    case "dots":
      return [15, 38, 61, 84].flatMap((x) => [15, 38, 61, 84].map((y) => `<circle cx="${x}" cy="${y}" r="5" fill="${fg}" opacity=".7"/>`)).join("");
    case "waves":
      return [20, 45, 70, 95].map((y) => `<path d="M-5 ${y} Q 20 ${y - 14} 45 ${y} T 105 ${y}" fill="none" stroke="${fg}" stroke-width="7" opacity=".6"/>`).join("");
    case "diag":
      return `<path d="M0 100 L100 0 L100 100Z" fill="${fg}" opacity=".55"/>`;
    case "grid":
      return [20, 40, 60, 80].map((n) => `<path d="M${n} 0V100M0 ${n}H100" stroke="${fg}" stroke-width="3" opacity=".6"/>`).join("");
    case "arc":
      return `<circle cx="100" cy="100" r="70" fill="${fg}" opacity=".5"/><circle cx="100" cy="100" r="40" fill="${bg}" opacity=".6"/>`;
    case "tri":
      return `<path d="M0 100 L30 45 L60 100Z M40 100 L70 55 L100 100Z" fill="${fg}" opacity=".6"/>`;
    case "half":
      return `<rect x="0" y="50" width="100" height="50" fill="${fg}" opacity=".6"/><circle cx="50" cy="50" r="24" fill="${bg}"/>`;
    case "checker":
      return QUARTERS.flatMap((x) =>
        QUARTERS.filter((y) => (x + y) % 50 === 0).map((y) => `<rect x="${x}" y="${y}" width="25" height="25" fill="${fg}" opacity=".45"/>`)
      ).join("");
    case "sun":
      return (
        [0, 30, 60, 90, 120, 150].map((a) => `<rect x="47" y="2" width="6" height="96" fill="${fg}" opacity=".45" transform="rotate(${a} 50 50)"/>`).join("") +
        `<circle cx="50" cy="50" r="24" fill="${bg}"/>`
      );
    case "zig":
      return [25, 50, 75]
        .map((y) => `<path d="M0 ${y} l12.5 -12 l12.5 12 l12.5 -12 l12.5 12 l12.5 -12 l12.5 12 l12.5 -12 l12.5 12" fill="none" stroke="${fg}" stroke-width="5" opacity=".7"/>`)
        .join("");
  }
}

/** The preset's SVG markup (100×100 viewBox, `slice` like the lab); "" for an invalid index. */
export function presetSvg(index: number): string {
  const preset = PRESETS[index];
  if (!preset) return "";
  const [bg, fg, kind] = preset;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice"><rect width="100" height="100" fill="${bg}"/>${pattern(kind, bg, fg)}</svg>`;
}
