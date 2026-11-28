/**
 * Migration 20261122100600_visibility_audit_fixes, item 1 (invariant #8): the
 * bytes behind a classified media row cannot be swapped by their owner. Item 2
 * (avatar opt-out at storage) is in avatar-visibility.parity.
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../harness";
import { MEDIA, USER, seedFixtures } from "../seed";

let db: TestDb;
const author = USER.author.id;
const classified = MEDIA.find((m) => m.classification === "general" && m.uploaderId === author)!;
const objectCount = async (name: string) =>
  (await db.raw.query(`select 1 from storage.objects where name = $1`, [name])).rows.length;

beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
});
afterAll(async () => {
  await db.close();
});

it.each([
  ["delete the object of a classified row", `delete from storage.objects where name = $1`, [`media/${classified.mediaId}`]],
  ["move it away", `update storage.objects set name = $1 || '.old' where name = $1`, [`media/${classified.mediaId}`]],
  ["upload outside their own folder", `insert into storage.objects (bucket_id, name, owner) values ('media', $1, $2)`, [`media/new.jpg`, author]],
])("an owner cannot %s", async (_, sql, params) => {
  const before = await objectCount(params[0] as string);
  await db.asUser(author, (q) => q.query(sql, params)).catch((e: Error) => {
    if (!/row-level security/.test(e.message)) throw e;
  });
  expect(await objectCount(params[0] as string)).toBe(before);
});

it("the service role (orphan sweep) is not bound", async () => {
  await db.asService((q) => q.query(`delete from storage.objects where name = $1`, [`media/${classified.mediaId}`]));
  expect(await objectCount(`media/${classified.mediaId}`)).toBe(0);
});
