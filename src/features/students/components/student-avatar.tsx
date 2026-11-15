import Image from "next/image";
import { initialsOf } from "@/lib/initials";
import { cn } from "@/lib/utils";

const SIZES = { sm: "size-10 text-sm", md: "size-14 text-lg", lg: "size-24 text-3xl" } as const;
const PIXELS = { sm: 40, md: 56, lg: 96 } as const;

/**
 * A student's photo, or their initials when there is none. The picture comes from the signed-in image route (an
 * administrator may see any student's photo, a student only their own). It is decoration next to the name, so it has no
 * text of its own.
 */
export function StudentAvatar({
  studentId,
  name,
  hasPhoto,
  size = "sm",
  className,
}: {
  studentId: string;
  name: string;
  hasPhoto: boolean;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const box = cn("relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-accent font-semibold text-accent-foreground", SIZES[size], className);
  if (hasPhoto) {
    return (
      <span className={box}>
        <Image src={`/api/students/${encodeURIComponent(studentId)}/photo`} alt="" width={PIXELS[size]} height={PIXELS[size]} unoptimized className="size-full object-cover" />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className={box}>
      {initialsOf(name)}
    </span>
  );
}
