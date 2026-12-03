import { Decimal128, type Filter } from "mongodb";
import { fields, pageSize, type FieldKey, type FieldValues, type Transaction } from "../transactions";
import { mongoDatabase } from "./connections";
import { searchText } from "./validation";

type StoredValue = string | number | Decimal128 | null;

type SalesDocument = {
  _id: string;
  placement: Transaction["placement"];
  revision: number;
  values: Partial<Record<FieldKey, StoredValue>>;
  searchText: string;
};

export function mongoTransactions() {
  return mongoDatabase().collection<SalesDocument>("transactions");
}

export function toDocument(record: Transaction): SalesDocument {
  const values: SalesDocument["values"] = {};
  for (const [key, , kind] of fields) {
    const value = record.values[key] ?? null;
    values[key] = value === null ? null
      : kind === "decimal" ? Decimal128.fromString(value)
      : kind === "integer" ? Number(value)
      : value;
  }
  return {
    _id: record.id,
    placement: record.placement,
    revision: record.revision,
    values,
    searchText: searchText(record.id, record.values),
  };
}

function decimalText(decimal: Decimal128) {
  const [mantissa, exponent] = decimal.toString().split("E");
  if (!exponent) return mantissa;
  const [integer, fraction = ""] = mantissa.replace(/^-/, "").split(".");
  const position = integer.length + Number(exponent);
  const digits = integer + fraction;
  const magnitude = position <= 0
    ? "0." + "0".repeat(-position) + digits
    : digits.padEnd(position, "0").slice(0, position) +
      (position < digits.length ? "." + digits.slice(position) : "");
  return (mantissa.startsWith("-") ? "-" : "") + magnitude;
}

function fromDocument(document: SalesDocument): Transaction {
  const values: FieldValues = {};
  for (const [key] of fields) {
    const value = document.values[key];
    values[key] = value == null ? null : value instanceof Decimal128 ? decimalText(value) : String(value);
  }
  return { id: document._id, placement: document.placement, revision: document.revision, values };
}

export async function searchMongo(query: string, after: string, onlyExclusive: boolean) {
  const collection = mongoTransactions();
  const filter: Filter<SalesDocument> = onlyExclusive ? { placement: "mongo" } : {};
  if (query) filter.searchText = { $regex: query.replace(/[.*+?^\$\{\}()|[\]\\]/g, "\\$&") };
  const [documents, total] = await Promise.all([
    collection.find({ ...filter, _id: { $gt: after } }, { collation: { locale: "simple" } })
      .sort({ _id: 1 }).limit(pageSize + 1).toArray(),
    collection.countDocuments(filter),
  ]);
  return { items: documents.map(fromDocument), total };
}

export async function mongoRecord(id: string) {
  const document = await mongoTransactions().findOne({ _id: id });
  return document ? fromDocument(document) : null;
}

export async function writeMongo(record: Transaction) {
  const result = await mongoTransactions().replaceOne(
    { _id: record.id, placement: "mongo", revision: record.revision - 1 },
    toDocument(record),
  );
  return result.matchedCount === 1;
}

export async function replicateToMongo(record: Transaction) {
  const replacement = toDocument(record);
  // Match by identity, then compare revisions atomically inside the update.
  await mongoTransactions().updateOne(
    { _id: record.id, placement: "shared" },
    [{ $replaceWith: {
      $cond: [
        { $lt: [{ $ifNull: ["$revision", 0] }, record.revision] },
        { $literal: replacement },
        "$$ROOT",
      ],
    } }],
    { upsert: true },
  );
}

export async function mongoSummary() {
  const collection = mongoTransactions();
  const [mongoOnly, mongoShared] = await Promise.all([
    collection.countDocuments({ placement: "mongo" }),
    collection.countDocuments({ placement: "shared" }),
  ]);
  return { mongoOnly, mongoShared };
}
