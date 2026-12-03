"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  ArrowDownUp, ChevronLeft, ChevronRight, CircleAlert, Database, Layers3, Leaf,
  Pencil, RefreshCw, Search, Workflow,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { TransactionEditor } from "@/components/transaction-editor";
import { api } from "@/lib/client-api";
import { pageSize, placementLabels, type DatabaseSummary, type Placement, type Scope, type SearchResult } from "@/lib/transactions";
import { cn } from "@/lib/utils";

const formatCount = new Intl.NumberFormat("en");
const formatAmount = new Intl.NumberFormat("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const sources = [
  { scope: "all", label: "All databases", icon: Layers3 },
  { scope: "postgres", label: "PostgreSQL", icon: Database },
  { scope: "mongo", label: "MongoDB", icon: Leaf },
] as const;

const placementColors: Record<Placement, string> = {
  postgres: "bg-sql/10 text-sql",
  mongo: "bg-document/10 text-document",
  shared: "bg-shared/10 text-shared",
};

function showCount(value: number | null | undefined) {
  return value == null ? "—" : formatCount.format(value);
}

function Metrics({ summary }: { summary: DatabaseSummary | null }) {
  const total = summary?.postgresOnly != null && summary.mongoOnly != null && summary.shared != null
    ? summary.postgresOnly + summary.mongoOnly + summary.shared : null;
  const metrics = [
    { label: "Unique transactions", count: total, icon: Layers3, color: "bg-primary/10 text-primary", note: "Across both databases" },
    { label: "PostgreSQL only", count: summary?.postgresOnly, icon: Database, color: placementColors.postgres, note: "SQL · relational rows" },
    { label: "MongoDB only", count: summary?.mongoOnly, icon: Leaf, color: placementColors.mongo, note: "NoSQL · documents" },
    { label: "Both databases", count: summary?.shared, icon: Workflow, color: placementColors.shared,
      note: summary?.mongoShared == null ? "MongoDB copy count unavailable" : showCount(summary.mongoShared) + " MongoDB copies" },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
      {metrics.map(({ label, count, icon: Icon, color, note }) => (
        <Card key={label} className="gap-3 py-4">
          <CardHeader className="flex flex-row items-center gap-2 px-4 sm:px-5">
            <div className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg", color)}><Icon className="size-4" /></div>
            <CardTitle className="text-xs font-medium text-muted-foreground sm:text-sm">{label}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-0.5 px-4 sm:px-5">
            <span className="text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{showCount(count)}</span>
            <span className="text-xs text-muted-foreground">{note}</span>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function ReplicationIndicator({ summary }: { summary: DatabaseSummary | null }) {
  const connected = summary?.pending != null && summary.mongoShared != null;
  const count = summary?.pending;
  const healthy = connected && count === 0;
  const value = !summary ? "Checking databases" : !connected ? "Connection unavailable"
    : count === 0 ? "Queue clear" : showCount(count) + " pending";
  return (
    <div className="flex w-fit items-center gap-3 rounded-xl border bg-card px-3.5 py-2.5">
      <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><RefreshCw className="size-4" /></div>
      <div>
        <div className="text-xs font-medium text-muted-foreground">Replication</div>
        <div className="flex items-center gap-1.5 text-sm font-medium" aria-live="polite">
          <span className={cn("size-1.5 rounded-full", healthy ? "bg-document" : "bg-shared")} />
          {value}
        </div>
      </div>
    </div>
  );
}

export function TransactionDashboard() {
  const [scope, setScope] = useState<Scope>("all");
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [cursors, setCursors] = useState([""]);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [summary, setSummary] = useState<DatabaseSummary | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const cursor = cursors.at(-1) ?? "";
  const first = (cursors.length - 1) * pageSize + 1;

  useEffect(() => {
    const request = new AbortController();
    const params = new URLSearchParams({ q: query, scope, after: cursor });
    api<SearchResult>("/api/transactions?" + params, { signal: request.signal })
      .then(setResult)
      .catch((cause: Error) => {
        if (!request.signal.aborted) {
          setResult(null);
          setError(cause.message);
        }
      })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [scope, query, cursor, refresh]);

  useEffect(() => {
    const request = new AbortController();
    const load = () => api<DatabaseSummary>("/api/summary", { signal: request.signal })
      .then(setSummary).catch(() => undefined);

    void load();
    const timer = window.setInterval(load, 5_000);
    return () => {
      request.abort();
      window.clearInterval(timer);
    };
  }, [refresh]);

  const reload = useCallback(() => {
    setError("");
    setLoading(true);
    setRefresh((count) => count + 1);
  }, []);

  function runSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setQuery(input.trim());
    setCursors([""]);
    reload();
  }

  function pickSource(values: readonly unknown[]) {
    const target = sources.find((source) => source.scope === values[0]);
    if (target && target.scope !== scope) {
      setScope(target.scope);
      setCursors([""]);
      reload();
    }
  }

  return (
    <div className="min-h-dvh">
      <header className="bg-brand text-brand-foreground">
        <div className="mx-auto flex h-16 max-w-[90rem] items-center justify-between gap-4 px-4 sm:px-8">
          <div className="flex items-center gap-3">
            <span className="flex size-8 items-center justify-center rounded-lg bg-brand-accent text-brand"><ArrowDownUp className="size-4" /></span>
            <span className="text-base font-semibold tracking-tight">SalesSync</span>
          </div>
          <div className="hidden items-center gap-2 text-xs text-brand-foreground/75 sm:flex">
            <Database className="size-3.5" />
            PostgreSQL + MongoDB
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-[90rem] flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-[2.4rem]">Sales transactions</h1>
            <p className="mt-1 text-sm text-muted-foreground">Search, view, and edit sales records across both databases.</p>
          </div>
          <ReplicationIndicator summary={summary} />
        </div>

        <Metrics summary={summary} />

        <Card className="min-w-0 gap-0 overflow-hidden py-0">
          <CardHeader className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
            <ToggleGroup aria-label="Database scope" value={[scope]} onValueChange={pickSource} size="sm">
              {sources.map(({ scope: value, label, icon: Icon }) => (
                <ToggleGroupItem key={value} value={value} className="data-[pressed]:bg-primary/10 data-[pressed]:text-primary">
                  <Icon data-icon="inline-start" className="hidden sm:inline" />
                  {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <form role="search" onSubmit={runSearch} className="flex w-full items-center gap-2 sm:w-auto">
              <div className="relative min-w-0 flex-1 sm:w-68">
                <label htmlFor="transaction-search" className="sr-only">Search transactions</label>
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="transaction-search" type="search" maxLength={120} value={input} onChange={(event) => setInput(event.target.value)}
                  placeholder="Find a transaction…" className="pl-8" />
              </div>
              <Button type="submit">Search</Button>
              <Button type="button" size="icon" variant="outline" aria-label="Refresh records" onClick={reload}>
                <RefreshCw />
              </Button>
            </form>
          </CardHeader>

          {error ? (
            <div className="p-5">
              <Alert variant="destructive" role="alert">
                <CircleAlert />
                <AlertTitle>Could not load transactions</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            </div>
          ) : (
            <Table aria-label="Sales transactions" aria-busy={loading}>
              <TableHeader>
                <TableRow className="bg-muted/55">
                  <TableHead className="pl-5">Transaction</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead className="hidden sm:table-cell">Product</TableHead>
                  <TableHead className="hidden lg:table-cell">Order date</TableHead>
                  <TableHead className="hidden text-right md:table-cell">Sales amount</TableHead>
                  <TableHead className="hidden sm:table-cell">Storage</TableHead>
                  <TableHead className="pr-5 text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result?.items.map(({ id, placement, values }) => (
                  <TableRow key={id}>
                    <TableCell className="pl-5">
                      <span className="font-mono text-xs font-semibold">{id}</span>
                      <span className="hidden text-xs text-muted-foreground sm:block">{values.Order_ID ?? "—"}</span>
                      <div className="mt-1 sm:hidden">
                        <Badge variant="secondary" className={placementColors[placement]}>{placementLabels[placement]}</Badge>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      <span>{values.Customer_Name ?? "—"}</span>
                      <span className="block text-xs text-muted-foreground sm:hidden">{values.Product_Name ?? "—"}</span>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">{values.Product_Name ?? "—"}</TableCell>
                    <TableCell className="hidden text-muted-foreground tabular-nums lg:table-cell">{values.Order_Date ?? "—"}</TableCell>
                    <TableCell className="hidden text-right font-medium tabular-nums md:table-cell">
                      {values.Sales_Amount == null ? "—" : formatAmount.format(Number(values.Sales_Amount))}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <Badge variant="secondary" className={placementColors[placement]}>{placementLabels[placement]}</Badge>
                    </TableCell>
                    <TableCell className="pr-3 text-right sm:pr-5">
                      <Button type="button" size="sm" variant="ghost" aria-label={"Edit " + id} onClick={() => setSelected(id)} disabled={loading} className="min-h-9 min-w-9">
                        <Pencil data-icon="inline-start" /> <span className="hidden sm:inline">Edit</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {!result?.items.length && (
                  <TableRow>
                    <TableCell colSpan={7} className="h-28 text-center text-muted-foreground">
                      {loading ? "Loading transactions…" : query ? "No transactions match your search." : "No transactions in this view."}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-5">
            <p role="status" className="text-sm text-muted-foreground tabular-nums">
              {loading ? "Loading…" : result?.items.length
                ? showCount(first) + "–" + showCount(first + result.items.length - 1) + " of " + showCount(result.total)
                : result ? showCount(result.total) + " matches" : "Results unavailable"}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={loading || cursors.length < 2}
                onClick={() => { setCursors((pages) => pages.slice(0, -1)); reload(); }}>
                <ChevronLeft data-icon="inline-start" /> Previous
              </Button>
              <Button variant="outline" size="sm" disabled={loading || !result?.next}
                onClick={() => { if (result?.next) { setCursors([...cursors, result.next]); reload(); } }}>
                Next <ChevronRight data-icon="inline-end" />
              </Button>
            </div>
          </div>
        </Card>
      </main>

      <TransactionEditor id={selected} scope={scope} onClose={() => setSelected(null)} onSave={reload} />
    </div>
  );
}
