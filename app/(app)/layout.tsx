import { AppShell } from "@/components/app/app-shell";
import { SessionGuard } from "@/components/app/session-guard";

// Every page here sits behind SessionGuard, which reads the session on the
// client, so none can be prerendered into a static shell. Opt the whole group
// out of instant-navigation validation (Cache Components); it keeps blocking on
// the server. See node_modules/next/dist/docs/.../authentication-with-cache-components.md
export const instant = false;

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <SessionGuard>
      <AppShell>{children}</AppShell>
    </SessionGuard>
  );
}
