import { NotFoundPanel } from "@/components/not-found-panel";

/** A missing record or page under /admin. The admin layout still draws the menu around it. */
export default function AdminNotFound() {
  return <NotFoundPanel />;
}
