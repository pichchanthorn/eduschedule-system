import Image from "next/image";
import { initialsOf } from "@/lib/initials";
import { cn } from "@/lib/utils";

const SIZES = { xs: "size-8 text-xs", sm: "size-10 text-sm", md: "size-14 text-lg", lg: "size-24 text-3xl" } as const;
const PIXELS = { xs: 32, sm: 40, md: 56, lg: 96 } as const;

/** The address of a profile photo. The file name is a cache key: a new photo has a new name, so a changed photo is always fetched again. */
export function userPhotoSrc(userId: string, photoFile: string): string {
  return `/api/students/${encodeURIComponent(userId)}/photo?v=${encodeURIComponent(photoFile)}`;
}

/**
 * The one avatar used everywhere a person is shown (the top bar, My account, the student pages, the student list, the section
 * roster): their photo, or their initials when there is none. The picture comes from the signed-in photo route (everyone may see
 * their own, an administrator any student's). It is decoration next to the name, so it has no text of its own.
 */
export function UserAvatar({
  userId,
  name,
  photoFile,
  size = "sm",
  className,
}: {
  userId: string;
  name: string;
  /** The photo's file name, or null/undefined when the person has none. */
  photoFile?: string | null | undefined;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const box = cn("relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-accent font-semibold text-accent-foreground", SIZES[size], className);
  if (photoFile) {
    return (
      <span className={box} data-testid="user-avatar" data-has-photo="true">
        <Image src={userPhotoSrc(userId, photoFile)} alt="" width={PIXELS[size]} height={PIXELS[size]} unoptimized className="size-full object-cover" />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className={box} data-testid="user-avatar" data-has-photo="false">
      {initialsOf(name)}
    </span>
  );
}
