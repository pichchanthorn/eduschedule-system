"use client";

import { ChevronDown, UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { LanguageSwitcher } from "./language-switcher";
import { LinkPendingIcon } from "./link-pending-icon";
import { SignOutButton } from "./sign-out-button";

interface ProfileMenuProps {
  name: string;
  email?: string | undefined;
  /** The person's photo or initials, drawn by the server so that a changed photo shows at once. */
  avatar: ReactNode;
  /** Where the person's own page is. */
  profileHref: string;
}

/**
 * The person's corner of the top bar: their photo (and name on a wide screen) opens a small panel with their own page, the language
 * and Sign out. It is a button that shows and hides ordinary links and buttons, not an ARIA menu, so Tab moves through it as usual.
 * Escape, a click elsewhere, moving the focus out, and arriving on another page close it.
 */
export function ProfileMenu({ name, email, avatar, profileHref }: ProfileMenuProps) {
  const t = useTranslations("common");
  const pathname = usePathname();
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [openedOn, setOpenedOn] = useState(pathname);

  // The panel stays open, with its spinner, until the chosen page is there.
  if (openedOn !== pathname) {
    setOpenedOn(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={rootRef}
      className="relative shrink-0"
      onBlur={(event) => {
        // A null target is a click on plain text inside the panel, or another window: neither closes it.
        if (event.relatedTarget && !rootRef.current?.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={t("profileMenu", { name })}
        title={name}
        onClick={() => setOpen(!open)}
        data-testid="topbar-avatar"
        className={cn(
          "flex min-h-11 items-center gap-1 rounded-full border border-border-strong bg-white/80 p-0.5 pe-2 outline-none transition-colors hover:bg-white focus-visible:ring-2 focus-visible:ring-ring lg:gap-2 lg:pe-3",
          open && "bg-white",
        )}
      >
        {avatar}
        <span aria-hidden="true" className="hidden max-w-48 truncate text-sm font-medium lg:block">
          {name}
        </span>
        <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>

      {/* Solid, unlike the bar: glass cannot blur the page from inside another pane of glass. */}
      <div
        id={panelId}
        hidden={!open}
        data-testid="profile-menu"
        className="ui-popover-in absolute end-0 top-[calc(100%+0.75rem)] w-72 max-w-[calc(100vw-1.5rem)] space-y-3 rounded-3xl border border-border bg-white p-4 shadow-[var(--shadow-lift)]"
      >
        <div className="min-w-0 border-b border-border/70 px-1 pb-3">
          <p className="font-semibold [overflow-wrap:anywhere]">{name}</p>
          {email ? <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{email}</p> : null}
        </div>
        <Link
          href={profileHref}
          // The page behind the panel already is this one: nothing will load, so close it here.
          onClick={profileHref === pathname ? () => setOpen(false) : undefined}
          data-testid="profile-menu-profile"
          className="flex min-h-11 items-center gap-3 rounded-2xl bg-secondary px-4 text-sm font-medium transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <LinkPendingIcon>
            <UserRound className="size-5" />
          </LinkPendingIcon>
          {t(profileHref === "/profile" ? "myProfile" : "myAccount")}
        </Link>
        <div className="flex items-center justify-between gap-3 px-1">
          <span aria-hidden="true" className="text-sm font-medium">
            {t("language")}
          </span>
          <LanguageSwitcher full />
        </div>
        <SignOutButton full />
      </div>
    </div>
  );
}
