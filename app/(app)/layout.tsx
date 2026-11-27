import { AppShell } from "@/components/app/app-shell";
import { SessionGuard } from "@/components/app/session-guard";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <SessionGuard>
      <AppShell>{children}</AppShell>
    </SessionGuard>
  );
}
