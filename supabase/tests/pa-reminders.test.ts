import { randomUUID } from "node:crypto";
import { afterAll, expect, it } from "vitest";
import { asSuperuser, closePool } from "./setup";

afterAll(closePool);

it("requires scheduler configuration, deduplicates enqueues, and claims only due reminders for the authorized account and chat", async () => {
  await asSuperuser(async (client) => {
    await client.query("begin");
    try {
      const owner = randomUUID();
      await client.query("insert into auth.users(id) values ($1)", [owner]);
      const enqueue = () =>
        client.query(
          `select finance.enqueue_pa_reminder($1,'-123','321',42,'collect the glasses',now() + interval '1 hour') result`,
          [owner],
        );
      const claim = (chat: string, user = "321") =>
        client.query("select * from finance.claim_pa_reminder($1,$2,$3)", [
          owner,
          chat,
          user,
        ]);
      await client.query("set local role service_role");
      expect((await enqueue()).rows[0].result).toBe("unavailable");
      await client.query("reset role");
      await client.query(
        `select vault.create_secret('https://atlas.test/api/cron/pa-reminders','atlas_pa_reminder_url'), vault.create_secret('test-fixture','atlas_pa_reminder_cron_secret')`,
      );
      await client.query("set local role service_role");
      expect((await enqueue()).rows[0].result).toBe("unavailable");
      await client.query("reset role");
      // Exercise the retained queue functions with a test-only scheduler enable.
      await client.query(
        "select cron.alter_job(job_id := jobid, active := true) from cron.job where jobname = 'atlas-pa-reminders'",
      );
      await client.query("set local role service_role");
      expect((await enqueue()).rows[0].result).toBe("scheduled");
      expect((await enqueue()).rows[0].result).toBe("duplicate");
      expect((await claim("-123")).rowCount).toBe(0);
      await client.query("reset role");
      await client.query(
        "update finance.personal_assistant_reminders set due_at = now() - interval '1 second' where user_id = $1",
        [owner],
      );
      await client.query("set local role service_role");
      expect((await claim("-456")).rowCount).toBe(0);
      expect((await claim("-123", "322")).rowCount).toBe(0);
      expect((await claim("-123")).rows).toEqual([
        { id: expect.any(String), message: "collect the glasses" },
      ]);
      expect((await claim("-123")).rowCount).toBe(0);
      await client.query("reset role");
      for (const role of ["anon", "authenticated"]) {
        const { rows } = await client.query(
          `select
          has_table_privilege($1,'finance.personal_assistant_reminders','select') as can_read,
          has_function_privilege($1,'finance.enqueue_pa_reminder(uuid,text,text,bigint,text,timestamptz)','execute') as can_enqueue,
          has_function_privilege($1,'finance.claim_pa_reminder(uuid,text,text)','execute') as can_claim`,
          [role],
        );
        expect(rows[0]).toEqual({
          can_read: false,
          can_enqueue: false,
          can_claim: false,
        });
      }
    } finally {
      await client.query("rollback");
    }
  });
});
