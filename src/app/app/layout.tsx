import type { ReactNode } from "react";

export default function AppLayout({ children }: { children: ReactNode }) {
  return <main className="h-dvh overflow-hidden bg-black">{children}</main>;
}
