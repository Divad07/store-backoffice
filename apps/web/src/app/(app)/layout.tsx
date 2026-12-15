import { AppShell } from "@/components/app-shell";
import { SessionProvider } from "@/components/session-provider";
import { FeedbackProvider } from "@/components/ui/feedback";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <SessionProvider>
      <FeedbackProvider>
        <AppShell>{children}</AppShell>
      </FeedbackProvider>
    </SessionProvider>
  );
}
