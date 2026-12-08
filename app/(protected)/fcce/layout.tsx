import { redirect } from "next/navigation";
import { getSuperadminSession } from "@/lib/superadmin-auth";

export default async function FcceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (await getSuperadminSession()) {
    redirect("/unauthorized_access");
  }

  return children;
}