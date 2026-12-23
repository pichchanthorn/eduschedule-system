import { z } from "zod";
import { cleanLine, MATERIAL_KINDS, MATERIAL_NOTE_MAX, MATERIAL_TITLE_MAX, MATERIAL_URL_MAX, readMaterialUrl } from "@/domain/materials";

// Error messages are i18n KEYS under the "validation" namespace, translated in the UI.

/** Something to read, not only spaces and invisible characters. */
const VISIBLE = /[^\p{C}\p{Z}]/u;

export const materialInputSchema = z.object({
  title: z
    .string({ error: "required" })
    .transform(cleanLine)
    .pipe(z.string().regex(VISIBLE, "required").max(MATERIAL_TITLE_MAX, "tooLong")),
  url: z.string({ error: "required" }).transform((text, ctx) => {
    const refuse = (message: string) => {
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    };
    if (text.trim() === "") return refuse("required");
    if (text.length > MATERIAL_URL_MAX) return refuse("tooLong");
    const url = readMaterialUrl(text);
    if (url === null) return refuse("invalidLink");
    // Letters outside English grow when they are written as an address.
    return url.length > MATERIAL_URL_MAX ? refuse("tooLong") : url;
  }),
  note: z
    .string({ error: "tooLong" })
    .nullish()
    .transform((value) => (value && VISIBLE.test(value) ? cleanLine(value) : null))
    .pipe(z.string().max(MATERIAL_NOTE_MAX, "tooLong").nullable()),
  kind: z.enum(MATERIAL_KINDS, { error: "invalidChoice" }).default("OTHER"),
});

/** What a form holds before validation. */
export type MaterialFormInput = z.input<typeof materialInputSchema>;
/** What is stored after validation. */
export type MaterialInput = z.output<typeof materialInputSchema>;
