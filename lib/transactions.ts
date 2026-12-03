export const placementLabels = {
  postgres: "PostgreSQL only",
  mongo: "MongoDB only",
  shared: "Both databases",
};

export type Placement = keyof typeof placementLabels;
export type Store = Exclude<Placement, "shared">;
export type Scope = "all" | Store;

export const fieldGroups = [
  {
    label: "Order",
    fields: [
      ["Order_ID", "Order ID", "text"],
      ["Order_Date", "Order date", "date"],
      ["Order_Time", "Order time", "time"],
      ["Order_Year", "Order year", "integer"],
      ["Order_Status", "Order status", "text"],
      ["Sales_Channel", "Sales channel", "text"],
      ["Payment_Method", "Payment method", "text"],
      ["Sales_Representative", "Sales representative", "text"],
    ],
  },
  {
    label: "Customer",
    fields: [
      ["Customer_ID", "Customer ID", "text"],
      ["Customer_Name", "Customer name", "text"],
      ["Customer_Age", "Customer age", "integer"],
      ["Customer_Gender", "Customer gender", "text"],
      ["Customer_Segment", "Customer segment", "text"],
      ["Customer_Rating", "Customer rating", "decimal"],
    ],
  },
  {
    label: "Product and pricing",
    fields: [
      ["Product_ID", "Product ID", "text"],
      ["Product_Name", "Product name", "text"],
      ["Product_Category", "Product category", "text"],
      ["Product_Subcategory", "Product subcategory", "text"],
      ["Quantity", "Quantity", "integer"],
      ["Unit_Price", "Unit price", "decimal"],
      ["Discount_Percentage", "Discount percentage", "decimal"],
      ["Sales_Amount", "Sales amount", "decimal"],
      ["Cost_Amount", "Cost amount", "decimal"],
      ["Profit", "Profit", "decimal"],
      ["Promotion_Code", "Promotion code", "text"],
      ["Inventory_Level", "Inventory level", "integer"],
    ],
  },
  {
    label: "Store and delivery",
    fields: [
      ["Store_ID", "Store ID", "text"],
      ["Store_Name", "Store name", "text"],
      ["Country", "Country", "text"],
      ["Region", "Region", "text"],
      ["City", "City", "text"],
      ["Shipping_Method", "Shipping method", "text"],
      ["Delivery_Days", "Delivery days", "integer"],
      ["Return_Flag", "Return flag", "text"],
      ["Return_Reason", "Return reason", "text"],
    ],
  },
] as const;

export const fields = fieldGroups.flatMap(({ fields }) => [...fields]);
export type Field = (typeof fields)[number];
export type FieldKey = Field[0];

export type FieldValues = Partial<Record<FieldKey, string | null>>;

export type Transaction = {
  id: string;
  placement: Placement;
  revision: number;
  values: FieldValues;
};

export type SearchResult = {
  items: Transaction[];
  total: number;
  next: string | null;
};

export type Replication =
  | { state: "single" }
  | { state: "synced" | "pending"; postgres: number | null; mongo: number | null }
  | { state: "unavailable"; postgres: number | null; mongo: number | null };

export type TransactionDetail = {
  transaction: Transaction;
  replication: Replication;
};

export type DatabaseSummary = {
  postgresOnly: number | null;
  mongoOnly: number | null;
  shared: number | null;
  mongoShared: number | null;
  pending: number | null;
  lastReplicatedAt: string | null;
};

export const pageSize = 12;
