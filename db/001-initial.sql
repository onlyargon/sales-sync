CREATE SCHEMA IF NOT EXISTS sales_sync;

CREATE TABLE IF NOT EXISTS sales_sync.transactions (
  transaction_id text COLLATE "C" PRIMARY KEY,
  placement text NOT NULL CHECK (placement IN ('postgres', 'shared')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  search_text text NOT NULL,
  order_id text,
  order_date date,
  order_time time(0),
  order_year integer,
  order_status text,
  sales_channel text,
  payment_method text,
  sales_representative text,
  customer_id text,
  customer_name text,
  customer_age integer,
  customer_gender text,
  customer_segment text,
  customer_rating numeric,
  product_id text,
  product_name text,
  product_category text,
  product_subcategory text,
  quantity integer,
  unit_price numeric,
  discount_percentage numeric,
  sales_amount numeric,
  cost_amount numeric,
  profit numeric,
  promotion_code text,
  inventory_level integer,
  store_id text,
  store_name text,
  country text,
  region text,
  city text,
  shipping_method text,
  delivery_days integer,
  return_flag text,
  return_reason text
);

CREATE TABLE IF NOT EXISTS sales_sync.replication_outbox (
  transaction_id text COLLATE "C" PRIMARY KEY REFERENCES sales_sync.transactions (transaction_id),
  revision integer NOT NULL CHECK (revision > 1),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz
);

CREATE INDEX IF NOT EXISTS replication_due
  ON sales_sync.replication_outbox (next_attempt_at, transaction_id)
  WHERE delivered_at IS NULL;

CREATE TABLE IF NOT EXISTS sales_sync.dataset_import (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  source_hash text NOT NULL
);
