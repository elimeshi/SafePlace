/**
 * Message and message-request visibility parity (visibility audit): for every
 * viewer, what the database returns agrees with canViewMessage /
 * canViewMessageRequest — participants only; removed, kept-after-delete and
 * banned-sender messages hidden from both parties; a banned viewer reads none.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { canViewMessage, canViewMessageRequest, resolveDefaultFilterSettings, type MessageContext } from "@safeplace/visibility-policy";
import { createTestDb, type TestDb } from "../harness";
import { USER, USERS, seedFixtures, type UserFixture } from "../seed";
import { viewerOf } from "../expected";

const hx = (s: string): string => `00000000-0000-0000-0000-${s.padStart(12, "0")}`;
const a = USER.author.id;
const b = USER.maleFiltered.id;
const BANNED = hx("9c0");
const CONV = hx("9c1");
const BANNED_CONV = hx("9c2");

const VIEWERS: UserFixture[] = [
  ...USERS,
  { key: "banned", id: BANNED, gender: "male", filter: resolveDefaultFilterSettings("male"), follows: [], groups: [], familySpaces: [], banned: true } as unknown as UserFixture,
];

const msg = (id: string, conv: string, sender: string, o: Partial<MessageContext> = {}) => ({
  id,
  conv,
  ctx: { senderId: sender, participants: conv === CONV ? [a, b] : [BANNED, b], senderBanned: sender === BANNED, removed: false, deletedByOwner: false, ...o } as MessageContext,
});
const MESSAGES = [
  msg(hx("9d0"), CONV, a),
  msg(hx("9d1"), CONV, a, { removed: true }),
  msg(hx("9d2"), CONV, b, { deletedByOwner: true }),
  msg(hx("9d3"), BANNED_CONV, BANNED),
  msg(hx("9d4"), BANNED_CONV, b),
];
const REQUESTS = [
  { id: hx("9e0"), senderId: a, recipientId: b, senderBanned: false },
  { id: hx("9e1"), senderId: BANNED, recipientId: a, senderBanned: true },
];

let db: TestDb;
beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
  const raw = db.raw;
  await raw.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, 'b@m.test', '{"gender":"male"}')`, [BANNED]);
  await raw.query(`insert into public.conversations (id, participant_a, participant_b) values ($1, $2, $3), ($4, $5, $3)`, [CONV, a, b, BANNED_CONV, BANNED]);
  for (const m of MESSAGES) {
    await raw.query(
      `insert into public.messages (id, conversation_id, sender_id, text, removed_at, deleted_by_owner_at)
       values ($1, $2, $3, 't', case when $4 then now() end, case when $5 then now() end)`,
      [m.id, m.conv, m.ctx.senderId, m.ctx.removed, m.ctx.deletedByOwner]
    );
  }
  for (const r of REQUESTS) {
    await raw.query(`insert into public.message_requests (id, sender_id, recipient_id, text) values ($1, $2, $3, 'hi')`, [r.id, r.senderId, r.recipientId]);
  }
  await raw.query(`update public.profiles set account_status = 'banned' where id = $1`, [BANNED]);
});
afterAll(async () => {
  await db.close();
});

const seen = async (viewer: string, table: string, ids: string[]) =>
  new Set((await db.asUser(viewer, (q) => q.query<{ id: string }>(`select id from public.${table} where id = any($1)`, [ids]))).rows.map((r) => r.id));

describe("messages and requests agree with canViewMessage / canViewMessageRequest", () => {
  for (const u of VIEWERS) {
    it(`viewer=${u.key}`, async () => {
      const v = viewerOf(u);
      const m = await seen(u.id, "messages", MESSAGES.map((x) => x.id));
      for (const x of MESSAGES) expect(m.has(x.id), `${u.key} × message ${x.id}`).toBe(canViewMessage(v, x.ctx));
      const r = await seen(u.id, "message_requests", REQUESTS.map((x) => x.id));
      for (const x of REQUESTS) expect(r.has(x.id), `${u.key} × request ${x.id}`).toBe(canViewMessageRequest(v, x));
    });
  }
});
