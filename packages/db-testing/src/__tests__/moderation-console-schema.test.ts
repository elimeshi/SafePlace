/**
 * Migration 20261122100300_moderation_console (plan §4.3): the rule
 * catalogue, the config defaults, the media-decision shape, lane and SLA on
 * pipeline-filed tasks, the removed-media purge with its legal hold, and the
 * absence of any client grant on the new objects.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../harness";
import { insertPublicPost, seedFixtures, USER } from "../seed";
import { STAFF, seedStaff } from "../staff-seed";

let db: TestDb;
const author = USER.author;
const hx = (s: string): string => `00000000-0000-0000-0000-${s.padStart(12, "0")}`;

beforeAll(async () => {
  db = await createTestDb();
  await seedFixtures(db.raw);
  await seedStaff(db.raw);
});
afterAll(async () => {
  await db.close();
});

describe("moderation.rules", () => {
  it("seeds the 11 rules with Eli's Hebrew names", async () => {
    const { rows } = await db.raw.query<{ key: string; track: string; name_he: string }>(
      `select key, track, name_he from moderation.rules order by key`
    );
    expect(Object.fromEntries(rows.map((r) => [r.key, [r.track, r.name_he]]))).toEqual({
      prohibited_media: ["ladder", "תוכן אסור"],
      harassment: ["ladder", "הטרדה"],
      spam: ["ladder", "ספאם / פרסומי"],
      misinformation: ["ladder", "מידע שגוי"],
      false_reporting: ["ladder", "דיווח כוזב"],
      classifier_evasion: ["ladder", "עקיפת המסווג"],
      other_inappropriate: ["ladder", "התנהגות לא הולמת אחרת"],
      severe_harassment: ["direct", "הטרדה חמורה"],
      physical_threat: ["direct", "איומים פיזיים"],
      minors_risk: ["direct", "סיכון לקטינים"],
      dangerous_misinformation: ["direct", "מידע שגוי מסוכן"],
    });
  });

  it("moderation_actions.rule_key must name a rule", async () => {
    await expect(
      db.raw.query(
        `insert into public.moderation_actions (target_user_id, decided_by_moderator_id, reason, rule_violated, penalty_type, rule_key)
         values ($1, $2, 'r', 'x', 'warning', 'no_such_rule')`,
        [author.id, STAFF.admin]
      )
    ).rejects.toThrow(/foreign key/i);
  });
});

describe("moderation_config", () => {
  it("has one row with the plan's defaults", async () => {
    const { rows } = await db.asService((q) => q.query<Record<string, unknown>>(`select * from moderation.get_moderation_config()`));
    expect(rows[0]).toMatchObject({
      ai_answer_mode: "blind_then_feedback",
      claim_minutes: 10,
      case_lock_minutes: 30,
      sla_urgent_minutes: 60,
      sla_images_minutes: 240,
      sla_standard_minutes: 1440,
      sla_appeals_minutes: 4320,
      strike_days: 90,
      ladder: ["warning", "suspension_24h", "suspension_7d", "permanent_ban"],
      removed_media_hold_days: 90,
      audit_retention_days: 730,
      price_per_1k: {},
    });
    expect(Number(rows[0]!.sla_at_risk_ratio)).toBe(0.75);
    await expect(db.raw.query(`insert into moderation.moderation_config (id) values (false)`)).rejects.toThrow(/check/i);
  });

  it("sla_minutes_for reads the lane's minutes", async () => {
    const { rows } = await db.asService((q) =>
      q.query<{ u: number; i: number; s: number; a: number }>(
        `select moderation.sla_minutes_for('urgent') as u, moderation.sla_minutes_for('images') as i,
                moderation.sla_minutes_for('standard') as s, moderation.sla_minutes_for('appeals') as a`
      )
    );
    expect(rows[0]).toEqual({ u: 60, i: 240, s: 1440, a: 4320 });
  });
});

describe("media_decisions", () => {
  const insert = (levels: string | null, group: string | null) =>
    db.asService((q) =>
      q.query(
        `insert into moderation.media_decisions (media_item_id, reviewer_id, levels, prohibited_group)
         values ($1, $2, $3::jsonb, $4)`,
        [hx("d01"), STAFF.reviewer, levels, group]
      )
    );
  it("takes levels or a prohibited group, exactly one", async () => {
    await expect(insert(null, null)).rejects.toThrow(/check/i);
    await expect(insert('{"sex":1}', "sex")).rejects.toThrow(/check/i);
    await expect(insert(null, "addictions")).rejects.toThrow(/check/i);
    await insert('{"sex":1,"violence":0,"religion":0,"addictions":0}', null);
    await insert(null, "violence");
  });
});

describe("lane and SLA on pipeline-filed tasks", () => {
  let seq = 0;
  async function newMedia(): Promise<string> {
    seq += 1;
    const postId = hx(`8a${seq}`);
    const mediaId = hx(`8b${seq}`);
    await insertPublicPost(db.raw, postId, author.id, "q");
    await db.raw.query(
      `insert into public.media_items (id, post_id, uploader_id, storage_path) values ($1, $2, $3, $4)`,
      [mediaId, postId, author.id, `${author.id}/${mediaId}`]
    );
    await db.asService((q) => q.query(`select * from moderation.claim_classification_jobs(200, 'w')`));
    return mediaId;
  }
  const task = async (mediaId: string, reason: string) =>
    (
      await db.asService((q) =>
        q.query<{ lane: string; sla_min: number; claimed_by: string | null; skip_count: number; stuck: boolean }>(
          `select lane, round(extract(epoch from sla_due_at - created_at) / 60)::int as sla_min,
                  claimed_by, skip_count, stuck
             from moderation.review_queue where media_item_id = $1 and reason = $2`,
          [mediaId, reason]
        )
      )
    ).rows[0];
  const complete = (mediaId: string, reason: string) =>
    db.asService((q) =>
      q.query(
        `select moderation.complete_classification_job($1, 'pending_review', 's', 'm', 'v', 0.5, 0.5, null, $2::moderation.review_reason)`,
        [mediaId, reason]
      )
    );

  it("medium band → images, 4h", async () => {
    const m = await newMedia();
    await complete(m, "ai_medium_confidence");
    expect(await task(m, "ai_medium_confidence")).toEqual({ lane: "images", sla_min: 240, claimed_by: null, skip_count: 0, stuck: false });
  });

  it("prohibited and refusal → urgent, 1h", async () => {
    for (const reason of ["ai_prohibited_content", "ai_refusal"]) {
      const m = await newMedia();
      await complete(m, reason);
      expect(await task(m, reason)).toMatchObject({ lane: "urgent", sla_min: 60 });
    }
  });

  it("terminal failure → images", async () => {
    const m = await newMedia();
    await db.asService((q) => q.query(`update moderation.classification_jobs set attempts = 4 where media_item_id = $1`, [m]));
    await db.asService((q) => q.query(`select moderation.fail_classification_job($1, 'boom')`, [m]));
    expect(await task(m, "classification_failed")).toMatchObject({ lane: "images", sla_min: 240 });
  });

  it("classification appeal → images", async () => {
    const m = await newMedia();
    await complete(m, "ai_medium_confidence");
    await db.asUser(author.id, (q) => q.query(`select public.appeal_classification($1, 'please')`, [m]));
    expect(await task(m, "ai_classification_appeal")).toMatchObject({ lane: "images", sla_min: 240 });
  });

  it("an explicit lane is kept; stuck follows skip_count", async () => {
    const m = await newMedia();
    await db.asService((q) =>
      q.query(`insert into moderation.review_queue (reason, media_item_id, lane) values ('admin_request', $1, 'urgent')`, [m])
    );
    expect(await task(m, "admin_request")).toMatchObject({ lane: "urgent", sla_min: 60 });
    await db.asService((q) =>
      q.query(`update moderation.review_queue set skip_count = 2 where media_item_id = $1 and reason = 'admin_request'`, [m])
    );
    expect((await task(m, "admin_request"))!.stuck).toBe(true);
  });

  it("the assigned_to column is gone", async () => {
    const { rows } = await db.raw.query(
      `select 1 from information_schema.columns where table_schema = 'moderation' and table_name = 'review_queue' and column_name = 'assigned_to'`
    );
    expect(rows).toHaveLength(0);
  });
});

describe("purge_removed_media()", () => {
  const M = {
    old: hx("9b01"),
    fresh: hx("9b02"),
    recentDecision: hx("9b03"),
    held: hx("9b04"),
    released: hx("9b05"),
    heldByPost: hx("9b06"),
    oldGeneral: hx("9b07"),
  };
  const POST = hx("9a01");
  const HELD_POST = hx("9a02");

  beforeAll(async () => {
    await insertPublicPost(db.raw, POST, author.id, "p");
    await insertPublicPost(db.raw, HELD_POST, author.id, "p");
    const add = (id: string, post: string, cls: string, days: number) =>
      db.raw.query(
        `insert into public.media_items (id, post_id, uploader_id, storage_path, classification, classified_at,
                                         sex_level, violence_level, religion_level, addictions_level)
         values ($1, $2, $3, $4, $5::media_classification, now() - make_interval(days => $6),
                 0, 0, 0, 0)`,
        [id, post, author.id, `media/${id}`, cls, days]
      );
    await add(M.old, POST, "removed", 100);
    await add(M.fresh, POST, "removed", 10);
    await add(M.recentDecision, POST, "removed", 100);
    await add(M.held, POST, "removed", 100);
    await add(M.released, POST, "removed", 100);
    await add(M.heldByPost, HELD_POST, "removed", 100);
    await add(M.oldGeneral, POST, "general", 100);
    await db.raw.query(
      `insert into moderation.media_decisions (media_item_id, reviewer_id, prohibited_group, created_at)
       values ($1, $2, 'sex', now() - interval '5 days')`,
      [M.recentDecision, STAFF.reviewer]
    );
    await db.raw.query(`insert into moderation.legal_holds (media_item_id, reason, set_by) values ($1, 'minors', $2)`, [
      M.held,
      STAFF.admin,
    ]);
    await db.raw.query(
      `insert into moderation.legal_holds (media_item_id, reason, set_by, released_by, released_at) values ($1, 'x', $2, $3, now())`,
      [M.released, STAFF.admin, STAFF.senior]
    );
    await db.raw.query(`insert into moderation.legal_holds (post_id, reason, set_by) values ($1, 'minors', $2)`, [
      HELD_POST,
      STAFF.admin,
    ]);
  });

  it("deletes only removed media past the hold and not under a legal hold", async () => {
    const { rows } = await db.asService((q) => q.query<{ n: number }>(`select moderation.purge_removed_media() as n`));
    expect(rows[0]!.n).toBe(2);
    const { rows: left } = await db.raw.query<{ id: string }>(`select id from public.media_items where id = any($1::uuid[])`, [
      Object.values(M),
    ]);
    expect(new Set(left.map((r) => r.id))).toEqual(new Set([M.fresh, M.recentDecision, M.held, M.heldByPost, M.oldGeneral]));
  });

  it("queues the purged objects for storage deletion", async () => {
    const { rows } = await db.raw.query<{ storage_path: string }>(
      `select storage_path from moderation.orphaned_objects where storage_path = any($1)`,
      [[`media/${M.old}`, `media/${M.released}`]]
    );
    expect(rows).toHaveLength(2);
  });

  it("a legal hold names exactly one target", async () => {
    await expect(
      db.raw.query(`insert into moderation.legal_holds (post_id, user_id, reason, set_by) values ($1, $2, 'x', $3)`, [
        POST,
        author.id,
        STAFF.admin,
      ])
    ).rejects.toThrow(/check/i);
    await expect(db.raw.query(`insert into moderation.legal_holds (reason, set_by) values ('x', $1)`, [STAFF.admin])).rejects.toThrow(
      /check/i
    );
  });
});

describe("no client grants", () => {
  const tables = [
    "review_skips",
    "media_decisions",
    "conduct_cases",
    "rules",
    "legal_holds",
    "authority_reports",
    "audit_log",
    "moderation_config",
    "sla_pauses",
  ];
  const functions = [
    "moderation.audit(uuid, text, text, text, text, jsonb, text)",
    "moderation.get_moderation_config()",
    "moderation.sla_due(timestamptz, integer)",
    "moderation.sla_minutes_for(moderation.lane)",
    "moderation.purge_removed_media()",
    "moderation.purge_audit_log()",
    "moderation.enqueue_report_for_review()",
  ];

  for (const role of ["anon", "authenticated"]) {
    it(`${role} has no privilege on any new table`, async () => {
      for (const t of tables) {
        for (const priv of ["select", "insert", "update", "delete"]) {
          const { rows } = await db.raw.query<{ ok: boolean }>(`select has_table_privilege($1, $2, $3) as ok`, [
            role,
            `moderation.${t}`,
            priv,
          ]);
          expect(rows[0]!.ok, `${role} ${priv} ${t}`).toBe(false);
        }
      }
    });
    it(`${role} cannot execute any new function`, async () => {
      for (const f of functions) {
        const { rows } = await db.raw.query<{ ok: boolean }>(`select has_function_privilege($1, $2, 'execute') as ok`, [role, f]);
        expect(rows[0]!.ok, `${role} ${f}`).toBe(false);
      }
    });
  }

  it("authenticated cannot read the conduct cases", async () => {
    await expect(db.asUser(author.id, (q) => q.query(`select * from moderation.conduct_cases`))).rejects.toThrow(/permission denied/i);
  });
});
