/**
 * moderation.staff_upsert_member (plan §4.2): service role only, staff auth
 * accounts only, never an app account, and an existing member is kept as is.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../harness";
import { USER, seedFixtures } from "../seed";

const NEW = "00000000-0000-0000-0000-0000000005b0";
const upsert = (id: string, role: string) =>
  `select moderation.staff_upsert_member('${id}', '${role}', 'boot') as r`;

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
  await db.raw.query(
    `insert into auth.users (id, email, raw_app_meta_data) values ($1, 'boot@staff.test', '{"staff":true}')`,
    [NEW]
  );
});
afterAll(async () => {
  await db.close();
});

describe("moderation.staff_upsert_member", () => {
  it("is not callable by an authenticated user", async () => {
    await expect(db.asUser(USER.author.id, (q) => q.query(upsert(NEW, "senior_admin")))).rejects.toThrow(
      /permission denied/
    );
  });

  it("inserts a staff account once and keeps the existing role on a rerun", async () => {
    const first = await db.asService((q) => q.query<{ r: string }>(upsert(NEW, "senior_admin")));
    expect(first.rows[0]!.r).toBe("senior_admin");
    const again = await db.asService((q) => q.query<{ r: string }>(upsert(NEW, "reviewer")));
    expect(again.rows[0]!.r).toBe("senior_admin");
  });

  it("refuses an app account that owns a profile", async () => {
    await db.raw.query(`update auth.users set raw_app_meta_data = '{"staff":true}' where id = $1`, [USER.author.id]);
    await expect(db.asService((q) => q.query(upsert(USER.author.id, "admin")))).rejects.toThrow(
      /app account cannot be staff/
    );
  });
});
