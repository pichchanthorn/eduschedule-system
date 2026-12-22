import { notFound } from "next/navigation";

/** Catches every address no other page answers, so it gets the translated not-found page (and a 404) instead of Next's bare one. */
export default function UnknownPage() {
  notFound();
}
