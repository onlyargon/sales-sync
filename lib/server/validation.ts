import { fields, type Field, type FieldValues } from "../transactions";

export class InputError extends Error {}

export function validId(id: string) {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id);
}

export function parseField(field: Field, value: string | null): string | null {
  const [, label, kind] = field;
  if (value === null || value === "") return null;

  if (kind === "text" && value.length <= 500 && !value.includes("\0")) return value;
  if (kind === "integer" && /^-?\d+(?:\.0+)?$/.test(value)) {
    const number = Number(value);
    if (number >= -2147483648 && number <= 2147483647) return String(number);
  }
  if (kind === "decimal" && /^-?\d+(?:\.\d+)?$/.test(value) && value.replace(/[.-]/g, "").length <= 34) {
    const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
    const integer = whole.replace(/^0+(?=\d)/, "");
    const decimal = fraction.replace(/0+$/, "");
    const sign = value.startsWith("-") && (integer !== "0" || decimal) ? "-" : "";
    return sign + integer + (decimal ? "." + decimal : "");
  }
  if (kind === "date" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith("0000")) {
    const date = new Date(value + "T00:00:00Z");
    if (Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value) return value;
  }
  if (kind === "time" && /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)) {
    return value.length === 5 ? value + ":00" : value;
  }

  throw new InputError("Enter a valid " + label.toLowerCase() + ".");
}

const editableFields = new Map<string, Field>(
  fields.filter(([key]) => key !== "Order_Year").map((field) => [field[0], field]),
);

export function parseChanges(changes: Record<string, string | null>): FieldValues {
  const result: FieldValues = {};
  for (const [key, value] of Object.entries(changes)) {
    const field = editableFields.get(key);
    if (!field) throw new InputError("Unknown or read-only field " + key + ".");
    result[field[0]] = parseField(field, value);
  }
  if (Object.keys(result).length === 0) throw new InputError("Change at least one field.");
  if ("Order_Date" in result) result.Order_Year = result.Order_Date?.slice(0, 4) ?? null;
  return result;
}

export function searchText(id: string, values: FieldValues) {
  return [id, ...fields.map(([key]) => values[key] ?? "")]
    .join("\u001F")
    .normalize("NFC")
    .toLowerCase();
}
