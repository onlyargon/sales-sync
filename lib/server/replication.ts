import { postgres } from "./connections";
import { replicateToMongo } from "./mongo-transactions";
import { postgresRecord } from "./postgres-transactions";

export async function replicateNext(transactionId: string | null = null) {
  const client = await postgres().connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ transaction_id: string; revision: number; attempts: number }>(
      `SELECT transaction_id, revision, attempts
       FROM sales_sync.replication_outbox
       WHERE delivered_at IS NULL AND next_attempt_at <= now()
         AND ($1::text IS NULL OR transaction_id = $1)
       ORDER BY next_attempt_at, transaction_id
       LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [transactionId],
    );
    const job = rows[0];
    if (!job) {
      await client.query("COMMIT");
      return "idle";
    }

    try {
      const record = await postgresRecord(job.transaction_id, client);
      if (record?.placement !== "shared" || record.revision !== job.revision) {
        throw new Error("The shared transaction revision does not match the outbox entry.");
      }
      await replicateToMongo(record);
    } catch (error) {
      const delay = Math.min(60, 2 ** Math.min(job.attempts + 1, 6));
      await client.query(
        `UPDATE sales_sync.replication_outbox
         SET attempts = attempts + 1, next_attempt_at = now() + $2 * interval '1 second'
         WHERE transaction_id = $1`,
        [job.transaction_id, delay],
      );
      await client.query("COMMIT");
      console.warn("Replication retry for " + job.transaction_id + " in " + delay + "s:", error instanceof Error ? error.message : error);
      return "retry";
    }

    await client.query(
      "UPDATE sales_sync.replication_outbox SET delivered_at = now() WHERE transaction_id = $1",
      [job.transaction_id],
    );
    await client.query("COMMIT");
    return "delivered";
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
