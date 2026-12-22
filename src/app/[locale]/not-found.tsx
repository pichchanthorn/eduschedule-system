import { AuthHeader } from "@/components/layout/auth-header";
import { NotFoundPanel } from "@/components/not-found-panel";

/** Any address that leads nowhere, outside the administration (which keeps its own frame: admin/not-found.tsx). */
export default function PageNotFound() {
  return (
    <div className="student-theme student-bg min-h-dvh">
      <AuthHeader />
      <main id="main" className="px-4 py-12 sm:py-20">
        <NotFoundPanel />
      </main>
    </div>
  );
}
