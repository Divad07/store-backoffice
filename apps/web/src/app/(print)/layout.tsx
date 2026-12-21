import { SessionProvider } from "@/components/session-provider";

/** Pages made for printing: signed in, but without the back office's bars around them. */
export default function PrintLayout({ children }: { children: React.ReactNode }) {
  return <SessionProvider>{children}</SessionProvider>;
}
