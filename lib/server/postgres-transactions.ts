import type { PoolClient } from "pg";
import { fields, pageSize, type FieldValues, type Transaction } from "../transactions";
import { postgres } from "./connections";
import { searchText } from "./validation";

const table = "sales_sync.transactions";

export const sqlFields = fields.map(([key, , kind]) => ({
  key,
  name: key.toLowerCase(),
  type: { text: "text", integer: "integer", decimal: "numeric", date: "date", time: "time" }[kind],
}));

const projection = "transaction_id, placement, revision, jsonb_build_object(" +
  sqlFields.map(({ key, name, type }) => {
    const value = type === "date" ? "to_char(" + name + ", 'YYYY-MM-DD')" : name + "::text";
    return "'" + key + "', " + value;
  }).join(", ") + ") AS values";

type SqlRow = {
  transaction_id: string;
  placement: "postgres" | "shared";
  revision: number;
  values: FieldValues;
};

function fromSql(row: SqlRow): Transaction {
  return { id: row.transaction_id, placement: row.placement, revision: row.revision, values: row.values };
}

export async function searchPostgres(query: string, after: string) {
  const db = postgres();
  const match = " WHERE ($1 = '' OR strpos(search_text, $1) > 0)";
  const [results, count] = await Promise.all([
    db.query<SqlRow>("SELECT " + projection + " FROM " + table + match +
      " AND transaction_id > $2 ORDER BY transaction_id LIMIT $3", [query, after, pageSize + 1]),
    db.query<{ total: number }>("SELECT count(*)::int AS total FROM " + table + match, [query]),
  ]);
  return { items: results.rows.map(fromSql), total: count.rows[0].total };
}

export async function postgresRecord(id: string, client?: PoolClient, lock = false) {
  const { rows } = await (client ?? postgres()).query<SqlRow>(
    "SELECT " + projection + " FROM " + table + " WHERE transaction_id = $1" + (lock ? " FOR UPDATE" : ""),
    [id],
  );
  return rows[0] ? fromSql(rows[0]) : null;
}

export async function writePostgres(client: PoolClient, record: Transaction) {
  const setFields = sqlFields.map(({ name }, index) => name + " = $" + (index + 4));
  await client.query("UPDATE " + table + " SET revision = $2, search_text = $3, " +
    setFields.join(", ") + " WHERE transaction_id = $1", [
    record.id, record.revision, searchText(record.id, record.values),
    ...sqlFields.map(({ key }) => record.values[key] ?? null),
  ]);
  if (record.placement === "shared") {
    await client.query(
      `INSERT INTO sales_sync.replication_outbox (transaction_id, revision)
       VALUES ($1, $2)
       ON CONFLICT (transaction_id) DO UPDATE
       SET revision = EXCLUDED.revision, attempts = 0, next_attempt_at = now(), delivered_at = NULL`,
      [record.id, record.revision],
    );
  }
}

export async function postgresSummary() {
  const { rows } = await postgres().query<{
    postgresOnly: number; shared: number; pending: number; lastReplicatedAt: Date | null;
  }>(`SELECT
    (SELECT count(*)::int FROM sales_sync.transactions WHERE placement = 'postgres') AS "postgresOnly",
    (SELECT count(*)::int FROM sales_sync.transactions WHERE placement = 'shared') AS shared,
    count(*) FILTER (WHERE delivered_at IS NULL)::int AS pending,
    max(delivered_at) AS "lastReplicatedAt"
    FROM sales_sync.replication_outbox`);
  return { ...rows[0], lastReplicatedAt: rows[0].lastReplicatedAt?.toISOString() ?? null };
}
