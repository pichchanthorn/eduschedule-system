"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, FolderOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { IconTile } from "@/components/admin/icon-tile";
import { Field, fieldAria, RequiredHint } from "@/components/forms/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { MATERIAL_KINDS, MATERIAL_NOTE_MAX, MATERIAL_TITLE_MAX, MATERIAL_URL_MAX, MATERIALS_PER_SECTION } from "@/domain/materials";
import { useRouter } from "@/i18n/navigation";
import { addMaterialAction, removeMaterialAction, updateMaterialAction } from "../actions";
import type { MaterialActionResult } from "../errors";
import type { MaterialDto } from "../materials";
import { materialInputSchema, type MaterialFormInput, type MaterialInput } from "../schemas";
import { MaterialItem } from "./material-item";

type Open = { kind: "add" } | { kind: "edit" | "remove"; material: MaterialDto } | null;
type Done = "added" | "saved" | "removed";

const UNKNOWN: MaterialActionResult = { ok: false, error: { code: "UNKNOWN" } };

/** A section's materials for the people who look after them: its instructor and the administrators. The server decides who that is. */
export function MaterialsManager({ sectionId, materials }: { sectionId: string; materials: MaterialDto[] }) {
  const t = useTranslations("materials");
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const full = materials.length >= MATERIALS_PER_SECTION;

  const show = (next: Open) => {
    setDone(null);
    setOpen(next);
  };
  const finish = (what: Done) => {
    setOpen(null);
    setDone(what);
    router.refresh();
  };

  return (
    <Card className="student-card gap-5 rounded-2xl p-5 sm:p-6" data-testid="materials">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 basis-60 items-start gap-3.5">
          <IconTile icon={FolderOpen} tone="bg-tone-6" />
          <div className="min-w-0 self-center">
            <h2 className="text-base leading-snug font-semibold">{t("title")}</h2>
            <p className="text-sm text-muted-foreground">{t("manageDescription")}</p>
          </div>
        </div>
        <Button type="button" onClick={() => show({ kind: "add" })} disabled={full} data-testid="material-add">
          <Plus aria-hidden="true" />
          {t("add")}
        </Button>
      </div>

      {/* Always in the page, so a screen reader is already listening when the text appears. */}
      <p role="status" className="text-sm font-medium text-success empty:absolute" data-testid="materials-status">
        {done ? t(`done.${done}`) : null}
      </p>
      {full ? <p className="text-sm text-muted-foreground">{t("full", { max: MATERIALS_PER_SECTION })}</p> : null}

      {materials.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border-strong px-4 py-6 text-center text-sm text-balance text-muted-foreground" data-testid="materials-empty">
          {t("manageEmpty")}
        </p>
      ) : (
        <ul className="space-y-2.5">
          {materials.map((material) => (
            <MaterialItem
              key={material.id}
              material={material}
              actions={
                <>
                  <Button type="button" size="sm" variant="outline" onClick={() => show({ kind: "edit", material })}>
                    <Pencil aria-hidden="true" />
                    {t("edit")}
                    <span className="sr-only"> {material.title}</span>
                  </Button>
                  <Button type="button" size="sm" variant="ghost" className="text-destructive hover:bg-red-50" onClick={() => show({ kind: "remove", material })}>
                    <Trash2 aria-hidden="true" />
                    {t("remove")}
                    <span className="sr-only"> {material.title}</span>
                  </Button>
                </>
              }
            />
          ))}
        </ul>
      )}

      <Dialog
        open={open !== null}
        onClose={() => setOpen(null)}
        dismissible={!busy}
        closeLabel={t("close")}
        title={open?.kind === "remove" ? t("removeTitle") : open?.kind === "edit" ? t("editTitle") : t("addTitle")}
        description={open?.kind === "remove" ? t("removeDescription") : undefined}
      >
        {open?.kind === "remove" ? (
          <RemoveMaterial sectionId={sectionId} material={open.material} busy={busy} setBusy={setBusy} onCancel={() => setOpen(null)} onDone={() => finish("removed")} />
        ) : open ? (
          <MaterialForm
            sectionId={sectionId}
            material={open.kind === "edit" ? open.material : undefined}
            setBusy={setBusy}
            onCancel={() => setOpen(null)}
            onDone={() => finish(open.kind === "edit" ? "saved" : "added")}
          />
        ) : null}
      </Dialog>
    </Card>
  );
}

interface DialogBodyProps {
  sectionId: string;
  setBusy: (busy: boolean) => void;
  onCancel: () => void;
  onDone: () => void;
}

function Problem({ children }: { children: string | null }) {
  return children ? (
    <Alert variant="destructive" data-testid="material-error">
      <AlertCircle aria-hidden="true" />
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  ) : null;
}

function MaterialForm({ sectionId, material, setBusy, onCancel, onDone }: DialogBodyProps & { material?: MaterialDto | undefined }) {
  const t = useTranslations("materials");
  const te = useTranslations("errors");
  const tv = useTranslations("validation");
  const [problem, setProblem] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    getValues,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<MaterialFormInput, unknown, MaterialInput>({
    resolver: zodResolver(materialInputSchema),
    defaultValues: { title: material?.title ?? "", url: material?.url ?? "", note: material?.note ?? "", kind: material?.kind ?? "SLIDES" },
  });

  const submit = handleSubmit(async () => {
    setProblem(null);
    setBusy(true);
    const raw = getValues();
    const response = await (material ? updateMaterialAction(sectionId, material.id, raw) : addMaterialAction(sectionId, raw)).catch(() => UNKNOWN);
    setBusy(false);
    if (response.ok) return onDone();
    // The form checks the same rules before it sends, so a field error from the server is rare; it still goes to its field.
    const { code, fieldErrors = {} } = response.error;
    for (const field of ["title", "url", "note", "kind"] as const) if (fieldErrors[field]) setError(field, { message: fieldErrors[field] });
    setProblem(te(code));
  });

  const text = (key?: string) => (key ? tv(key as never) : undefined);
  const titleError = text(errors.title?.message);
  const urlError = text(errors.url?.message);
  const noteError = text(errors.note?.message);
  const kindError = text(errors.kind?.message);

  return (
    <form onSubmit={submit} noValidate className="space-y-4" data-testid="material-form">
      <RequiredHint />
      <Problem>{problem}</Problem>
      <Field id="material-title" required label={t("fields.title")} error={titleError}>
        <Input type="text" autoComplete="off" maxLength={MATERIAL_TITLE_MAX} placeholder={t("fields.titleExample")} {...fieldAria("material-title", { error: titleError })} {...register("title")} />
      </Field>
      <Field id="material-url" required label={t("fields.url")} hint={t("fields.urlHint")} error={urlError}>
        <Input
          type="url"
          inputMode="url"
          autoComplete="off"
          maxLength={MATERIAL_URL_MAX}
          placeholder="https://drive.google.com/…"
          {...fieldAria("material-url", { error: urlError, hint: t("fields.urlHint") })}
          {...register("url")}
        />
      </Field>
      <Field id="material-kind" label={t("fields.kind")} error={kindError}>
        <Select {...fieldAria("material-kind", { error: kindError })} {...register("kind")}>
          {MATERIAL_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {t(`kinds.${kind}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field id="material-note" label={t("fields.note")} error={noteError}>
        <Input type="text" autoComplete="off" maxLength={MATERIAL_NOTE_MAX} {...fieldAria("material-note", { error: noteError })} {...register("note")} />
      </Field>
      <div className="flex flex-wrap justify-end gap-3">
        <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
          {t("cancel")}
        </Button>
        <Button type="submit" disabled={isSubmitting} data-testid="material-save">
          {isSubmitting ? t("working") : t("save")}
        </Button>
      </div>
    </form>
  );
}

function RemoveMaterial({ sectionId, material, busy, setBusy, onCancel, onDone }: DialogBodyProps & { material: MaterialDto; busy: boolean }) {
  const t = useTranslations("materials");
  const te = useTranslations("errors");
  const [problem, setProblem] = useState<string | null>(null);

  async function confirm() {
    setProblem(null);
    setBusy(true);
    const response = await removeMaterialAction(sectionId, material.id).catch(() => UNKNOWN);
    setBusy(false);
    // Somebody else removed it meanwhile: it is gone, which is what was asked for.
    if (response.ok || response.error.code === "NOT_FOUND") return onDone();
    setProblem(te(response.error.code));
  }

  return (
    <div className="space-y-4">
      <Problem>{problem}</Problem>
      <p className="font-medium [overflow-wrap:anywhere]">{material.title}</p>
      <div className="flex flex-wrap justify-end gap-3">
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          {t("cancel")}
        </Button>
        <Button type="button" variant="destructive" onClick={confirm} disabled={busy} data-testid="material-remove-confirm">
          {busy ? t("working") : t("removeConfirm")}
        </Button>
      </div>
    </div>
  );
}
