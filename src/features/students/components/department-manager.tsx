"use client";

import { AlertCircle, Building2, Pencil, Plus, Power } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { IconTile } from "@/components/admin/icon-tile";
import { EmptyState } from "@/components/empty-state";
import { Field, fieldAria } from "@/components/forms/field";
import { AdminPageHeader } from "@/components/layout/admin-page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toneAt } from "@/lib/tone";
import { useRouter } from "@/i18n/navigation";
import { createDepartmentAction, renameDepartmentAction, setDepartmentActiveAction } from "../actions";
import { NAME_MAX } from "../schemas";
import { useErrorText } from "./use-error-text";

export interface DepartmentRow {
  id: string;
  name: string;
  active: boolean;
  studentCount: number;
}

type Mode = { kind: "create" } | { kind: "rename"; department: DepartmentRow } | { kind: "toggle"; department: DepartmentRow } | null;

/**
 * The department page: its title with the Add button, the search and filter (`children`), and the list with its tools, rename and activate
 * or deactivate. There is no delete: a department is only ever
 * deactivated, so the history of students and changes always keeps its names. An inactive department cannot be chosen
 * for a new student; the students who already have it keep it.
 */
export function DepartmentManager({ departments, children }: { departments: DepartmentRow[]; children: ReactNode }) {
  const t = useTranslations("departments");
  const format = useFormatter();
  const [mode, setMode] = useState<Mode>(null);
  const close = () => setMode(null);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        icon={Building2}
        tone="bg-tone-2"
        title={t("title")}
        count={departments.length > 0 ? format.number(departments.length) : undefined}
        description={t("description")}
        action={
          <Button type="button" onClick={() => setMode({ kind: "create" })} data-testid="add-department">
            <Plus aria-hidden="true" />
            {t("add")}
          </Button>
        }
      />

      {children}

      {departments.length === 0 ? (
        <EmptyState icon={Building2} testId="departments-empty">
          {t("empty")}
        </EmptyState>
      ) : (
        <Table stackOnMobile data-testid="departments-table">
          <TableHeader>
            <TableRow>
              <TableHead>{t("columns.name")}</TableHead>
              <TableHead>{t("columns.students")}</TableHead>
              <TableHead>{t("columns.status")}</TableHead>
              <TableHead>
                <span className="sr-only">{t("columns.actions")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {departments.map((d, index) => (
              <TableRow key={d.id}>
                <TableCell className="font-semibold [overflow-wrap:anywhere]">
                  <span className="flex items-center gap-3.5">
                    <IconTile icon={Building2} tone={d.active ? toneAt(index) : "bg-secondary"} />
                    <span className="min-w-0">{d.name}</span>
                  </span>
                </TableCell>
                <TableCell label={t("columns.students")} className="tabular-nums">{d.studentCount}</TableCell>
                <TableCell label={t("columns.status")}>
                  <Badge variant={d.active ? "success" : "secondary"}>{t(d.active ? "active" : "inactive")}</Badge>
                </TableCell>
                <TableCell className="text-end max-md:pt-2 max-md:text-start">
                  <div className="flex flex-wrap justify-end gap-2 max-md:justify-start">
                    <Button type="button" size="sm" variant="outline" onClick={() => setMode({ kind: "rename", department: d })} data-testid={`rename-${d.id}`}>
                      <Pencil aria-hidden="true" />
                      {t("rename")}
                      <span className="sr-only"> {d.name}</span>
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setMode({ kind: "toggle", department: d })} data-testid={`toggle-${d.id}`}>
                      <Power aria-hidden="true" />
                      {d.active ? t("deactivate") : t("activate")}
                      <span className="sr-only"> {d.name}</span>
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      <NameDialog mode={mode?.kind === "create" ? { kind: "create" } : mode?.kind === "rename" ? { kind: "rename", department: mode.department } : null} onClose={close} />
      <ToggleDialog department={mode?.kind === "toggle" ? mode.department : null} onClose={close} />
    </div>
  );
}

function useRun(onDone: () => void) {
  const errorText = useErrorText();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const run = async (work: () => Promise<{ ok: true } | { ok: false; error: { code: string; fieldErrors?: Record<string, string> } }>) => {
    setBusy(true);
    setError(null);
    setFieldError(null);
    try {
      const result = await work();
      if (result.ok) {
        onDone();
        router.refresh();
      } else if (result.error.code === "DEPARTMENT_NAME_TAKEN" || (result.error.code === "VALIDATION" && result.error.fieldErrors?.name)) {
        setFieldError(result.error.code === "VALIDATION" ? (result.error.fieldErrors?.name ?? "required") : "DEPARTMENT_NAME_TAKEN");
      } else setError(errorText(result.error.code));
    } catch {
      setError(errorText("UNKNOWN"));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, fieldError, run };
}

function NameDialog({ mode, onClose }: { mode: { kind: "create" } | { kind: "rename"; department: DepartmentRow } | null; onClose: () => void }) {
  const t = useTranslations("departments");
  const tc = useTranslations("students.dialog");
  const tv = useTranslations("validation");
  const te = useTranslations("errors");
  const [name, setName] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);
  const { busy, error, fieldError, run } = useRun(onClose);
  const renaming = mode?.kind === "rename";

  // The field starts with the current name each time the dialog opens.
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  const key = mode ? (mode.kind === "rename" ? mode.department.id : "new") : null;
  if (key !== openedFor) {
    setOpenedFor(key);
    setName(mode?.kind === "rename" ? mode.department.name : "");
    setClientError(null);
  }

  const message = clientError ?? (fieldError ? (fieldError === "DEPARTMENT_NAME_TAKEN" ? te("DEPARTMENT_NAME_TAKEN") : tv(fieldError as never)) : undefined);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!mode) return;
    if (!name.trim()) {
      setClientError(tv("required"));
      return;
    }
    setClientError(null);
    void run(() => (mode.kind === "rename" ? renameDepartmentAction(mode.department.id, { name }) : createDepartmentAction({ name })));
  };

  return (
    <Dialog open={mode !== null} onClose={onClose} dismissible={!busy} closeLabel={tc("close")} title={renaming ? t("renameTitle") : t("addTitle")}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {error ? (
          <Alert variant="destructive">
            <AlertCircle aria-hidden="true" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <Field id="department-name" label={t("name")} error={message}>
          <Input value={name} maxLength={NAME_MAX} autoComplete="off" onChange={(e) => setName(e.target.value)} {...fieldAria("department-name", { error: message })} data-testid="department-name" />
        </Field>
        <div className="flex flex-wrap justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={busy} data-testid="department-save">
            {busy ? t("saving") : t("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ToggleDialog({ department, onClose }: { department: DepartmentRow | null; onClose: () => void }) {
  const t = useTranslations("departments");
  const tc = useTranslations("students.dialog");
  const { busy, error, run } = useRun(onClose);
  const deactivating = department?.active ?? false;
  return (
    <Dialog
      open={department !== null}
      onClose={onClose}
      dismissible={!busy}
      closeLabel={tc("close")}
      title={deactivating ? t("deactivateTitle") : t("activateTitle")}
      description={deactivating ? t("deactivateDescription") : t("activateDescription")}
    >
      {department ? (
        <div className="space-y-4">
          {error ? (
            <Alert variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <p className="font-medium [overflow-wrap:anywhere]">{department.name}</p>
          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
              {tc("cancel")}
            </Button>
            <Button type="button" variant={deactivating ? "destructive" : "default"} disabled={busy} onClick={() => void run(() => setDepartmentActiveAction(department.id, !department.active))} data-testid="toggle-confirm">
              {busy ? t("saving") : deactivating ? t("deactivate") : t("activate")}
            </Button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
