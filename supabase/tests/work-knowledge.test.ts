import { randomUUID } from "node:crypto";
import { afterAll, expect, it } from "vitest";
import { asSuperuser, closePool } from "./setup";

afterAll(closePool);

it("keeps Work private and protects completed actions against historical imports", async () => {
  await asSuperuser(async (client) => {
    await client.query("begin");
    try {
      const owner = randomUUID();
      const other = randomUUID();
      await client.query("insert into auth.users(id) values ($1),($2)", [
        owner,
        other,
      ]);
      await client.query(
        `insert into work_knowledge.actions(user_id,record_key,title,summary,source_ref,as_of,priority)
        values ($1,'a','Work fixture','First note','test','2026-11-01',2),
        ($2,'other','Work fixture','Other owner’s note','test','2026-11-01',2)`,
        [owner, other],
      );
      await client.query("set local role service_role");
      const read = async () =>
        (
          await client.query(
            "select finance.atlas_work_read($1,'actions',array['fixture']) data",
            [owner],
          )
        ).rows[0].data;
      const update = (key: string, expected: string, patch: object) =>
        client.query(
          "select finance.atlas_work_edit_action($1,$2,$3,$4,'telegram') data",
          [owner, key, expected, JSON.stringify(patch)],
        );
      const before = (await read()).records[0];
      expect((await read()).total).toBe(1);
      expect(
        (await update("other", before.updated_at, { status: "completed" }))
          .rows[0].data.status,
      ).toBe("conflict");
      expect(
        (
          await update("a", before.updated_at, {
            status: "completed",
            priority: 1,
          })
        ).rows[0].data.status,
      ).toBe("saved");
      await client.query(
        "update work_knowledge.actions set status='needs_review',priority=4 where user_id=$1 and record_key='a'",
        [owner],
      );
      const after = (await read()).records[0];
      expect(after).toMatchObject({
        status: "completed",
        priority: 1,
        details: { import_conflict: { status: "needs_review", priority: 4 } },
      });
      await client.query("reset role");
      const audit = await client.query(
        "select source from work_knowledge.change_history where user_id=$1 order by id",
        [owner],
      );
      expect(audit.rows.map((row) => row.source)).toEqual([
        "connector",
        "telegram",
        "connector",
      ]);
      for (const role of ["anon", "authenticated"]) {
        const grants = await client.query(
          `select has_schema_privilege($1,'work_knowledge','usage') direct,
          has_function_privilege($1,'finance.atlas_work_read(uuid,text,text[],integer,integer,text,integer)','execute') rpc`,
          [role],
        );
        expect(grants.rows[0]).toEqual({ direct: false, rpc: false });
      }
    } finally {
      await client.query("rollback");
    }
  });
});
