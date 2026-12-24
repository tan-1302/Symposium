import { AppProviders } from "@/features/demo/app-providers";
import { AdminArea } from "@/features/admin/components/admin-area";

export const metadata = {
  title: "Administration · Symposium",
};

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AppProviders>
      <AdminArea>{children}</AdminArea>
    </AppProviders>
  );
}
