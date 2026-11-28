import { describe, expect, it } from "vitest";
import { shabbatWindows } from "../shabbat-windows";

// Expected times checked against hebcal.com for Jerusalem (geonameid 281184).
describe("shabbatWindows", () => {
  it.each([
    ["a plain Shabbat", "2027-01-08", "2027-01-08T16:11:00+02:00", "2027-01-09T17:32:00+02:00", "Shabbat"],
    ["Pesach I", "2027-04-21", "2027-04-21T18:31:00+03:00", "2027-04-22T19:51:00+03:00", "Pesach I"],
    // Rosh Hashana on Shabbat and Sunday: one window from Friday to Sunday night.
    [
      "merged Yom Tov and Shabbat",
      "2027-10-01",
      "2027-10-01T17:44:00+03:00",
      "2027-10-03T18:58:00+03:00",
      "Rosh Hashana 5788 + Shabbat + Rosh Hashana II",
    ],
  ])("%s", (_name, day, startsAt, endsAt, label) => {
    const from = new Date(`${day}T00:00:00Z`);
    const [first] = shabbatWindows(from, new Date(from.getTime() + 3 * 86_400_000));
    expect(first).toEqual({ startsAt: new Date(startsAt), endsAt: new Date(endsAt), label });
  });
});
