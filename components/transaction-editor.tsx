"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Check, CircleAlert, LoaderCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { api } from "@/lib/client-api";
import { fieldGroups, fields, placementLabels, type FieldValues, type Replication, type Scope, type Transaction, type TransactionDetail } from "@/lib/transactions";

type Props = {
  id: string | null;
  scope: Scope;
  onClose: () => void;
  onSave: () => void;
};

export function TransactionEditor({ id, scope, onClose, onSave }: Props) {
  return (
    <Sheet open={id !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <SheetHeader className="gap-1 border-b px-6 py-5">
          <SheetTitle className="pr-10 text-lg">Transaction details</SheetTitle>
          <SheetDescription className="font-mono">{id}</SheetDescription>
        </SheetHeader>
        {id && <EditorForm key={scope + ":" + id} id={id} scope={scope} onSave={onSave} />}
      </SheetContent>
    </Sheet>
  );
}

function ReplicationStatus({ replication }: { replication: Replication }) {
  if (replication.state === "single") return null;
  const label = { synced: "In sync", pending: "Replication pending", unavailable: "Replica check unavailable" };
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/50 p-3" role="status">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">PostgreSQL <ArrowRight className="mx-1 inline size-3.5" /> MongoDB</span>
        <Badge variant={replication.state === "synced" ? "default" : "outline"}>{label[replication.state]}</Badge>
      </div>
      <p className="text-xs text-muted-foreground">
        PostgreSQL revision {replication.postgres ?? "unavailable"} · MongoDB revision {replication.mongo ?? "unavailable"}
      </p>
    </div>
  );
}

function EditorForm({ id, scope, onSave }: { id: string; scope: Scope; onSave: () => void }) {
  const [detail, setDetail] = useState<TransactionDetail | null>(null);
  const [draft, setDraft] = useState<FieldValues>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const endpoint = "/api/transactions/" + encodeURIComponent(id);

  useEffect(() => {
    const request = new AbortController();
    api<TransactionDetail>(endpoint + "?scope=" + scope, { signal: request.signal })
      .then((result) => {
        setDetail(result);
        setDraft(result.transaction.values);
      })
      .catch((cause: Error) => { if (!request.signal.aborted) setError(cause.message); })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [scope, endpoint, reload]);

  const replicationState = detail?.replication.state;
  useEffect(() => {
    if (replicationState !== "pending" && replicationState !== "unavailable") return;

    const controller = new AbortController();
    const timer = window.setInterval(() => {
      api<TransactionDetail>(endpoint + "?scope=postgres", { signal: controller.signal })
        .then(({ replication }) => {
          if (controller.signal.aborted) return;
          setDetail((current) => current && { ...current, replication });
          if (replication.state === "synced" && scope === "mongo") onSave();
        })
        .catch(() => undefined);
    }, 2_500);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [endpoint, replicationState, onSave, scope]);

  const current = detail?.transaction;
  const changes: FieldValues = {};
  if (current) {
    for (const [key] of fields) {
      if (key !== "Order_Year" && draft[key] !== current.values[key]) {
        changes[key] = draft[key] ?? null;
      }
    }
  }
  const dirty = Object.keys(changes).length > 0;
  const lagging = scope === "mongo" && detail?.replication.state !== "single" &&
    detail?.replication.postgres != null && current?.revision !== detail.replication.postgres;

  function refresh() {
    setError("");
    setMessage("");
    setLoading(true);
    setReload((count) => count + 1);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!current || !dirty || saving) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const { transaction } = await api<{ transaction: Transaction }>(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ placement: current.placement, revision: current.revision, changes }),
      });
      setDetail((previous) => ({
        transaction,
        replication: transaction.placement === "shared"
          ? {
              state: "pending",
              postgres: transaction.revision,
              mongo: previous?.replication.state !== "single" ? previous?.replication.mongo ?? null : null,
            }
          : { state: "single" },
      }));
      setDraft(transaction.values);
      setMessage(transaction.placement === "shared" ? "Saved to PostgreSQL." : "Transaction saved.");
      onSave();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The transaction could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
      {detail && !loading && (
        <div className="flex shrink-0 flex-col gap-2 border-b px-6 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant="outline">{placementLabels[detail.transaction.placement]}</Badge>
            <span className="font-mono text-xs text-muted-foreground">Revision {detail.transaction.revision}</span>
          </div>
          <ReplicationStatus replication={detail.replication} />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
        {error && (
          <Alert variant="destructive" role="alert">
            <CircleAlert />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {loading && <p className="text-sm text-muted-foreground" role="status">Loading transaction…</p>}
        {detail && !loading && (
          <>
            {lagging && (
              <Alert>
                <CircleAlert />
                <AlertDescription>Reload once MongoDB reaches the latest revision, or edit the PostgreSQL copy.</AlertDescription>
              </Alert>
            )}
            {fieldGroups.map(({ label, fields }) => (
              <fieldset key={label} className="border-t pt-3" disabled={saving}>
                <legend className="pr-3 text-sm font-semibold">{label}</legend>
                <FieldGroup className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {fields.map(([key, name, kind]) => (
                    <Field key={key} className="gap-1.5">
                      <FieldLabel htmlFor={"edit-" + key}>{name}</FieldLabel>
                      <Input
                        id={"edit-" + key}
                        name={key}
                        value={draft[key] ?? ""}
                        type={kind === "date" || kind === "time" ? kind : "text"}
                        inputMode={kind === "integer" ? "numeric" : kind === "decimal" ? "decimal" : undefined}
                        step={kind === "time" ? 1 : undefined}
                        maxLength={500}
                        readOnly={key === "Order_Year"}
                        onChange={(event) => {
                          const value = event.target.value || null;
                          setDraft((values) => ({
                            ...values, [key]: value,
                            ...(key === "Order_Date" ? { Order_Year: value?.slice(0, 4) ?? null } : {}),
                          }));
                          setMessage("");
                        }}
                      />
                    </Field>
                  ))}
                </FieldGroup>
              </fieldset>
            ))}
          </>
        )}
      </div>
      <SheetFooter className="flex-row flex-wrap items-center justify-end border-t px-6 py-4">
        <p role="status" className="flex basis-full items-center gap-2 text-sm text-muted-foreground empty:hidden sm:basis-auto sm:flex-1">
          {message && <Check className="size-4 text-primary" />}{message}
        </p>
        <Button type="button" variant="outline" disabled={saving || loading} onClick={refresh}>Reload</Button>
        <Button type="submit" disabled={!dirty || saving || loading || lagging}>
          {saving && <LoaderCircle data-icon="inline-start" className="animate-spin" />}
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </SheetFooter>
    </form>
  );
}
