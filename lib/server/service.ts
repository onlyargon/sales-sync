import { pageSize, type DatabaseSummary, type FieldValues, type Placement, type Replication, type Scope, type SearchResult, type Transaction, type TransactionDetail } from "../transactions";
import { postgres } from "./connections";
import { mongoRecord, mongoSummary, searchMongo, writeMongo } from "./mongo-transactions";
import { postgresRecord, postgresSummary, searchPostgres, writePostgres } from "./postgres-transactions";

export class TransactionNotFound extends Error {}
export class EditConflict extends Error {}

export async function search(scope: Scope, query: string, after: string): Promise<SearchResult> {
  const match = query.trim().normalize("NFC").toLowerCase();
  const searches = [];
  if (scope !== "mongo") searches.push(searchPostgres(match, after));
  if (scope !== "postgres") searches.push(searchMongo(match, after, scope === "all"));

  const results = await Promise.all(searches);
  const items = results.flatMap(({ items }) => items).sort((a, b) => a.id < b.id ? -1 : 1);
  const page = items.slice(0, pageSize);
  return {
    items: page,
    total: results.reduce((sum, { total }) => sum + total, 0),
    next: items.length > pageSize ? page.at(-1)?.id ?? null : null,
  };
}

async function replication(transaction: Transaction, store: "postgres" | "mongo"): Promise<Replication> {
  if (transaction.placement !== "shared") return { state: "single" };
  let pgRevision = store === "postgres" ? transaction.revision : null;
  let mongoRevision = store === "mongo" ? transaction.revision : null;
  try {
    if (store === "postgres") mongoRevision = (await mongoRecord(transaction.id))?.revision ?? null;
    else pgRevision = (await postgresRecord(transaction.id))?.revision ?? null;
  } catch {
    return { state: "unavailable", postgres: pgRevision, mongo: mongoRevision };
  }
  return {
    state: pgRevision === mongoRevision ? "synced" : "pending",
    postgres: pgRevision,
    mongo: mongoRevision,
  };
}

export async function detail(id: string, scope: Scope): Promise<TransactionDetail> {
  if (scope !== "mongo") {
    const transaction = await postgresRecord(id);
    if (transaction) return { transaction, replication: await replication(transaction, "postgres") };
  }
  if (scope !== "postgres") {
    const transaction = await mongoRecord(id);
    if (transaction) return { transaction, replication: await replication(transaction, "mongo") };
  }
  throw new TransactionNotFound("Transaction was not found.");
}

type Edit = { id: string; placement: Placement; revision: number; changes: FieldValues };

export async function edit({ id, placement, revision, changes }: Edit): Promise<Transaction> {
  function revise(transaction: Transaction | null): Transaction {
    if (!transaction || transaction.placement !== placement) {
      throw new TransactionNotFound("Transaction was not found.");
    }
    if (transaction.revision !== revision) {
      throw new EditConflict("A newer revision exists. Reload the transaction and try again.");
    }
    return { ...transaction, revision: revision + 1, values: { ...transaction.values, ...changes } };
  }

  if (placement === "mongo") {
    const updated = revise(await mongoRecord(id));
    if (!await writeMongo(updated)) throw new EditConflict("A newer revision exists. Reload and try again.");
    return updated;
  }

  const client = await postgres().connect();
  try {
    await client.query("BEGIN");
    const updated = revise(await postgresRecord(id, client, true));
    await writePostgres(client, updated);
    await client.query("COMMIT");
    return updated;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function summary(): Promise<DatabaseSummary> {
  const [pg, mongo] = await Promise.allSettled([
    Promise.resolve().then(postgresSummary),
    Promise.resolve().then(mongoSummary),
  ]);
  if (pg.status === "rejected") console.error("PostgreSQL summary:", pg.reason instanceof Error ? pg.reason.message : pg.reason);
  if (mongo.status === "rejected") console.error("MongoDB summary:", mongo.reason instanceof Error ? mongo.reason.message : mongo.reason);
  return {
    ...(pg.status === "fulfilled" ? pg.value : {
      postgresOnly: null, shared: null, pending: null, lastReplicatedAt: null,
    }),
    ...(mongo.status === "fulfilled" ? mongo.value : { mongoOnly: null, mongoShared: null }),
  };
}
