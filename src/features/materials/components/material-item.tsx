import { BookOpen, ExternalLink, Link2, Presentation, Video, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { IconTile } from "@/components/admin/icon-tile";
import { materialHost, type MaterialKind } from "@/domain/materials";
import type { MaterialDto } from "../materials";

const LOOK: Record<MaterialKind, { icon: LucideIcon; tone: string }> = {
  SLIDES: { icon: Presentation, tone: "bg-tone-2" },
  VIDEO: { icon: Video, tone: "bg-tone-4" },
  READING: { icon: BookOpen, tone: "bg-tone-3" },
  OTHER: { icon: Link2, tone: "bg-tone-5" },
};

/** One material: what it is, where the link goes, and the buttons for whoever looks after it. The whole row opens the link. */
export function MaterialItem({ material, actions }: { material: MaterialDto; actions?: ReactNode }) {
  const t = useTranslations("materials");
  const { icon, tone } = LOOK[material.kind];
  return (
    <li
      className="relative flex flex-wrap items-center gap-x-3.5 gap-y-3 rounded-2xl border border-border/60 bg-white/70 p-3.5 transition-colors hover:bg-white sm:flex-nowrap"
      data-testid="material"
    >
      <IconTile icon={icon} tone={tone} />
      <div className="min-w-0 flex-1 space-y-0.5">
        {/* noopener and noreferrer: the other site gets no handle on this page and is not told where the visitor came from. */}
        <a
          href={material.url}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium [overflow-wrap:anywhere] underline-offset-4 outline-none after:absolute after:inset-0 after:rounded-2xl hover:underline focus-visible:after:ring-2 focus-visible:after:ring-ring"
        >
          {material.title}
          <ExternalLink aria-hidden="true" className="ms-1.5 inline size-3.5 align-baseline text-muted-foreground" />
          <span className="sr-only"> {t("newTab")}</span>
        </a>
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {t(`kinds.${material.kind}`)} · {materialHost(material.url)}
        </p>
        {material.note ? <p className="text-sm [overflow-wrap:anywhere]">{material.note}</p> : null}
      </div>
      {actions ? <div className="relative z-10 flex shrink-0 gap-2 max-sm:w-full max-sm:ps-[3.375rem]">{actions}</div> : null}
    </li>
  );
}
