import AdminShell from "@/components/AdminShell";
import { adminRole } from "@/lib/auth";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  // The proxy already keeps an analytics-only login on its one page; this
  // just keeps the rest of the admin out of its menu.
  const role = await adminRole();
  return <AdminShell analyticsOnly={role === "analytics"}>{children}</AdminShell>;
}
