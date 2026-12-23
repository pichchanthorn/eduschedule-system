import * as React from "react";
import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Label } from "@/components/ui/label";

interface FieldProps {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  /** The form cannot be saved without it: the label gets an asterisk, and the control is announced as required. */
  required?: boolean;
  children: React.ReactNode;
}

/** Label + control + hint/error, wired for screen readers via aria-describedby on the control. */
export function Field({ id, label, error, hint, required = false, children }: FieldProps) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} data-required={required ? "" : undefined}>
        {label}
      </Label>
      {required && React.isValidElement<React.AriaAttributes>(children) ? React.cloneElement(children, { "aria-required": true }) : children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-sm text-destructive">
          <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

/** Says what the asterisks mean. Once per form, above its first field. */
export function RequiredHint() {
  const t = useTranslations("common");
  return <p className="text-sm text-muted-foreground">{t("requiredHint")}</p>;
}

/** aria props for a control rendered inside <Field>. */
export function fieldAria(id: string, opts: { error?: string | undefined; hint?: string | undefined }) {
  const describedBy = opts.error ? `${id}-error` : opts.hint ? `${id}-hint` : undefined;
  return {
    id,
    "aria-invalid": opts.error ? true : undefined,
    "aria-describedby": describedBy,
  } as const;
}
