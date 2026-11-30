/**
 * SLA deadlines skip Shabbat / Yom Tov pauses (plan §3.6, §10 q7). The SQL
 * moderation.sla_due must agree with slaDue in visibility-policy on every case.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { slaDue, slaState } from "@safeplace/visibility-policy";
import { createTestDb, type TestDb } from "../harness";

let db: TestDb;
const T = Date.parse("2026-12-04T14:00:00.000Z");
const at = (min: number) => new Date(T + min * 60_000);

// Overlapping, touching, nested and past windows, plus a long Yom Tov.
const PAUSES: [number, number][] = [
  [-500, -400],
  [60, 120],
  [100, 200], // overlaps the previous
  [300, 310],
  [310, 400], // touches the previous
  [320, 330], // nested
  [1000, 1500],
  [1490, 2600], // overlaps, ends later
];
const pauses = PAUSES.map(([s, e]) => ({ start: at(s), end: at(e) }));

const CASES: [createdMin: number, minutes: number][] = [
  [0, 30], // before any pause
  [0, 60], // lands exactly on a pause start
  [0, 61], // one minute past the start
  [70, 10], // created inside a pause
  [150, 10], // inside the overlapping pair
  [60, 5], // created at a pause start
  [200, 100], // created at a pause end, crosses the touching pair
  [250, 60], // crosses touching + nested windows
  [299, 1],
  [0, 2000], // crosses every window
  [-450, 10], // inside a past pause
  [-600, 300], // starts before the past pause
  [1500, 0], // zero minutes inside a pause
  [3000, 240], // after every pause
];

beforeAll(async () => {
  db = await createTestDb();
  for (const p of pauses) {
    await db.raw.query(`insert into moderation.sla_pauses (starts_at, ends_at, label) values ($1, $2, 'test')`, [
      p.start.toISOString(),
      p.end.toISOString(),
    ]);
  }
});
afterAll(async () => {
  await db.close();
});

const sqlDue = async (created: Date, minutes: number): Promise<number> => {
  const { rows } = await db.asService((q) =>
    q.query<{ due: string | Date }>(`select moderation.sla_due($1::timestamptz, $2) as due`, [created.toISOString(), minutes])
  );
  return new Date(rows[0]!.due).getTime();
};

// The dashboard's at-risk / late counts (8b) use the SQL mirror of slaState.
describe("moderation.sla_state matches slaState", () => {
  it.each(CASES.filter(([, m]) => m > 0))("created %im, %i minutes, sampled across the window", async (c, m) => {
    const created = at(c);
    const due = slaDue(created, m, pauses);
    for (const k of [0, 0.5, 0.74, 0.75, 0.9, 1, 1.5]) {
      const now = new Date(created.getTime() + k * (due.getTime() - created.getTime()));
      const { rows } = await db.raw.query<{ s: string }>(
        `select moderation.sla_state($1::timestamptz, $2::timestamptz, $3::timestamptz, 0.75) as s`,
        [created.toISOString(), due.toISOString(), now.toISOString()]
      );
      expect([k, rows[0]!.s]).toEqual([k, slaState(created, due, now, pauses, 0.75)]);
    }
  });
});

describe("moderation.sla_due matches slaDue", () => {
  for (const [c, m] of CASES) {
    it(`created ${c}m, ${m} minutes`, async () => {
      expect(await sqlDue(at(c), m)).toBe(slaDue(at(c), m, pauses).getTime());
    });
  }

  it("a pause pushes the deadline: 0m + 61 minutes ends after the merged window", async () => {
    expect(await sqlDue(at(0), 61)).toBe(at(201).getTime());
  });

  it("with no pauses it is plain addition", async () => {
    await db.raw.query(`delete from moderation.sla_pauses`);
    expect(await sqlDue(at(0), 90)).toBe(at(90).getTime());
    expect(slaDue(at(0), 90, []).getTime()).toBe(at(90).getTime());
  });

  it("rejects a window that ends before it starts", async () => {
    await expect(
      db.raw.query(`insert into moderation.sla_pauses (starts_at, ends_at) values (now(), now() - interval '1 hour')`)
    ).rejects.toThrow(/check/i);
  });
});
