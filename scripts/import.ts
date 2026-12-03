import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { loadEnvConfig } from "@next/env";
import { parse } from "csv-parse/sync";
import { z } from "zod";
import { fields, type FieldValues, type Placement, type Transaction } from "../lib/transactions";
import { closeConnections, mongoDatabase, pgPool } from "../lib/server/connections";
import { mongoTransactions, toDocument } from "../lib/server/mongo-transactions";
import { sqlFields } from "../lib/server/postgres-transactions";
import { parseField, searchText, validId } from "../lib/server/validation";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

const csvRow = z.record(z.string(), z.string());
const csvFields = new Set(["Transaction_ID", ...fields.map(([key]) => key)]);

function readRecords(data: Buffer) {
  const csv: unknown[] = parse(data, {
    bom: true,
    skip_empty_lines: true,
    columns: (header: string[]) => {
      if (header.length !== csvFields.size || new Set(header).size !== csvFields.size ||
          header.some((key) => !csvFields.has(key))) {
        throw new Error("The CSV must contain the 36 transaction columns.");
      }
      return header;
    },
  });
  const unique = new Map<string, { raw: string; values: FieldValues }>();
  for (const [index, rawRow] of csv.entries()) {
    const row = csvRow.parse(rawRow);
    const id = row.Transaction_ID;
    if (!id || !validId(id)) throw new Error("Invalid Transaction_ID on row " + (index + 2) + ".");
    const raw = JSON.stringify(row);
    const existing = unique.get(id);
    if (existing) {
      if (existing.raw !== raw) throw new Error("Conflicting rows for " + id + ".");
      continue;
    }
    const values: FieldValues = {};
    for (const field of fields) values[field[0]] = parseField(field, row[field[0]]);
    unique.set(id, { raw, values });
  }
  if (unique.size < 3) throw new Error("Import at least three unique transactions.");

  const placements: Placement[] = ["postgres", "mongo", "shared"];
  const records = [...unique].sort(([a], [b]) => a < b ? -1 : 1)
    .map(([id, { values }], index): Transaction => ({
      id, values, placement: placements[index % placements.length], revision: 1,
    }));
  return { records, duplicates: csv.length - unique.size };
}

async function main() {
  const { values, positionals } = parseArgs({
    options: { check: { type: "boolean", default: false } },
    allowPositionals: true,
  });
  const [path] = positionals;
  if (!path || positionals.length !== 1) {
    throw new Error("Usage: npm run db:import -- [--check] /path/to/Sales_transactions_2022_2025.csv");
  }
  const source = await readFile(path);
  const { records, duplicates } = readRecords(source);
  const counts = { postgres: 0, mongo: 0, shared: 0 };
  for (const { placement } of records) counts[placement] += 1;
  if (values.check) {
    console.info("Validated", records.length, "transactions.", duplicates, "exact duplicate rows skipped.");
    console.table({ "PostgreSQL only": counts.postgres, "MongoDB only": counts.mongo, "Both databases": counts.shared });
    return;
  }
  const hash = createHash("sha256").update(source).digest("hex");

  const sqlUrl = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  const pool = pgPool(sqlUrl);
  const mongo = mongoTransactions();
  const marker = mongoDatabase().collection<{ _id: string; sourceHash: string }>("dataset_import");
  try {
    await Promise.all([pool.query("SELECT 1"), mongoDatabase().command({ ping: 1 })]);
    const migration = await readFile("db/001-initial.sql", "utf8");
    await pool.query(migration);

    const existingSql = await pool.query<{ source_hash: string }>(
      "SELECT source_hash FROM sales_sync.dataset_import WHERE singleton",
    );
    const existingMongo = await marker.findOne({ _id: "sales-sync" });
    if ((existingSql.rows[0] && existingSql.rows[0].source_hash !== hash) ||
        (existingMongo && existingMongo.sourceHash !== hash)) {
      throw new Error("One of the databases already contains an import from a different CSV.");
    }
    const sqlHash = await pool.query<{ source_hash: string }>(
      `INSERT INTO sales_sync.dataset_import (source_hash) VALUES ($1)
       ON CONFLICT (singleton) DO UPDATE SET source_hash = sales_sync.dataset_import.source_hash
       RETURNING source_hash`,
      [hash],
    );
    const mongoHash = await marker.findOneAndUpdate(
      { _id: "sales-sync" }, { $setOnInsert: { sourceHash: hash } }, { upsert: true, returnDocument: "after" },
    );
    if (sqlHash.rows[0].source_hash !== hash || mongoHash?.sourceHash !== hash) {
      throw new Error("One of the databases already contains an import from a different CSV.");
    }

    await mongo.createIndex({ placement: 1, _id: 1 });

    const columns = ["transaction_id", "placement", "search_text", ...sqlFields.map(({ name }) => name)];
    const defs = ["transaction_id text", "placement text", "search_text text",
      ...sqlFields.map(({ name, type }) => name + " " + type)];
    const statement = "INSERT INTO sales_sync.transactions (" + columns.join(", ") + ") SELECT * " +
      "FROM jsonb_to_recordset($1::jsonb) AS records(" + defs.join(", ") + ") " +
      "ON CONFLICT (transaction_id) DO NOTHING";

    for (let offset = 0; offset < records.length; offset += 500) {
      const batch = records.slice(offset, offset + 500);
      const sqlRows = batch.filter((record) => record.placement !== "mongo").map((record) => ({
        transaction_id: record.id,
        placement: record.placement,
        search_text: searchText(record.id, record.values),
        ...Object.fromEntries(sqlFields.map(({ name, key }) => [name, record.values[key]])),
      }));
      const mongoWrites = batch.filter((record) => record.placement !== "postgres").map((record) => ({
        updateOne: {
          filter: { _id: record.id },
          update: { $setOnInsert: toDocument(record) },
          upsert: true,
        },
      }));
      await Promise.all([pool.query(statement, [JSON.stringify(sqlRows)]), mongo.bulkWrite(mongoWrites)]);
    }

    const [pgRows, mongoRows] = await Promise.all([
      pool.query<{ transaction_id: string; placement: Placement }>(
        "SELECT transaction_id, placement FROM sales_sync.transactions",
      ),
      mongo.find().project<{ _id: string; placement: Placement }>({ _id: 1, placement: 1 }).toArray(),
    ]);
    const pgPlacements = new Map(pgRows.rows.map(({ transaction_id, placement }) => [transaction_id, placement]));
    const mongoPlacements = new Map(mongoRows.map(({ _id, placement }) => [_id, placement]));
    for (const { id, placement } of records) {
      if (pgPlacements.get(id) !== (placement === "mongo" ? undefined : placement) ||
          mongoPlacements.get(id) !== (placement === "postgres" ? undefined : placement)) {
        throw new Error("Transaction placement differs from the CSV allocation for " + id + ".");
      }
    }
    if (pgPlacements.size !== counts.postgres + counts.shared ||
        mongoPlacements.size !== counts.mongo + counts.shared) {
      throw new Error("The database contains transactions outside this import.");
    }
    console.info("Imported or verified", records.length, "transactions.", duplicates, "exact duplicate rows skipped.");
    console.table({ "PostgreSQL only": counts.postgres, "MongoDB only": counts.mongo, "Both databases": counts.shared });
  } finally {
    await Promise.all([pool.end(), closeConnections()]);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
