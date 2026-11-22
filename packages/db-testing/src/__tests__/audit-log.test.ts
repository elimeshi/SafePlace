/**
 * The staff audit log is append-only (ADR 0024, plan §4.3): rows go in only
 * through moderation.audit(), nobody — not even the table owner — can update
 * or delete one, and the retention purge is the single exception and logs itself.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../harness";
import { seedFixtures, USER } from "../seed";
import { STAFF, seedStaff } from "../staff-seed";

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
  await seedStaff(db.raw);
});
afterAll(async () => {
  await db.close();
});

const audit = (action: string) =>
  db.asService((q) =>
    q.query<{ id: string }>(
      `select moderation.audit($1, 'admin', $2, 'case', 'c-1', '{"k":1}'::jsonb, 'because') as id`,
      [STAFF.admin, action]
    )
  );

describe("moderation.audit()", () => {
  it("appends a row", async () => {
    const { rows } = await audit("case.take");
    const { rows: logged } = await db.raw.query<Record<string, unknown>>(
      `select actor_id, actor_role, action, target_kind, target_id, detail, reason from moderation.audit_log where id = $1`,
      [rows[0]!.id]
    );
    expect(logged[0]).toEqual({
      actor_id: STAFF.admin,
      actor_role: "admin",
      action: "case.take",
      target_kind: "case",
      target_id: "c-1",
      detail: { k: 1 },
      reason: "because",
    });
  });

  it("is not callable by a client", async () => {
    await expect(
      db.asUser(USER.author.id, (q) =>
        q.query(`select moderation.audit(null, 'x', 'x', 'x', 'x', null, null)`)
      )
    ).rejects.toThrow(/permission denied/i);
  });

  it("service_role cannot insert directly", async () => {
    await expect(
      db.asService((q) => q.query(`insert into moderation.audit_log (action) values ('forged')`))
    ).rejects.toThrow(/permission denied/i);
  });
});

describe("append-only", () => {
  const writes = [
    `update moderation.audit_log set reason = 'edited'`,
    `delete from moderation.audit_log`,
  ];

  for (const sql of writes) {
    it(`${sql.split(" ")[0]} raises for authenticated`, async () => {
      await expect(db.asStaff(STAFF.senior, (q) => q.query(sql))).rejects.toThrow(/permission denied/i);
    });
    it(`${sql.split(" ")[0]} raises for service_role`, async () => {
      await expect(db.asService((q) => q.query(sql))).rejects.toThrow(/permission denied/i);
    });
    it(`${sql.split(" ")[0]} raises for the table owner`, async () => {
      await expect(db.raw.query(sql)).rejects.toThrow(/append-only/i);
    });
  }

  it("truncate raises for the table owner", async () => {
    await expect(db.raw.query(`truncate moderation.audit_log`)).rejects.toThrow(/append-only/i);
  });

  it("the purge flag does not open the table to service_role", async () => {
    await expect(
      db.asService(async (q) => {
        await q.query(`select set_config('moderation.purging', 'on', true)`);
        return q.query(`delete from moderation.audit_log`);
      })
    ).rejects.toThrow(/permission denied/i);
  });
});

describe("purge_audit_log()", () => {
  it("deletes rows past retention and logs the purge", async () => {
    // Back-dated rows stand in for entries written two-plus years ago.
    await db.raw.query(
      `insert into moderation.audit_log (at, action) values (now() - interval '800 days', 'old.1'), (now() - interval '731 days', 'old.2'), (now() - interval '700 days', 'recent')`
    );
    const { rows } = await db.asService((q) => q.query<{ n: number }>(`select moderation.purge_audit_log() as n`));
    expect(rows[0]!.n).toBe(2);

    const { rows: left } = await db.raw.query<{ action: string; detail: { deleted: number } | null }>(
      `select action, detail from moderation.audit_log order by id`
    );
    const actions = left.map((r) => r.action);
    expect(actions).not.toContain("old.1");
    expect(actions).not.toContain("old.2");
    expect(actions).toContain("recent");
    expect(actions).toContain("case.take");
    const purge = left.find((r) => r.action === "audit_log.purge");
    expect(purge?.detail?.deleted).toBe(2);
  });

  it("leaves the table append-only afterwards in the same transaction", async () => {
    await expect(
      db.raw.transaction(async (tx) => {
        await tx.query(`select moderation.purge_audit_log()`);
        await tx.query(`delete from moderation.audit_log`);
      })
    ).rejects.toThrow(/append-only/i);
  });

  it("is not callable by a client", async () => {
    await expect(
      db.asStaff(STAFF.senior, (q) => q.query(`select moderation.purge_audit_log()`))
    ).rejects.toThrow(/permission denied/i);
  });
});
