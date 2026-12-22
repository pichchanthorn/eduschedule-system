import { courseTone } from "@/lib/tone";
import { cn } from "@/lib/utils";

/** A course's code on the course's own soft colour. The code is the information; the colour only helps to spot it again. */
export function CourseCode({ code, className }: { code: string; className?: string }) {
  return <span className={cn("inline-block rounded-lg px-2 font-semibold text-foreground [overflow-wrap:anywhere]", courseTone(code), className)}>{code}</span>;
}
