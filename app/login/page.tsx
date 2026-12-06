"use client";

import { useMsal } from "@azure/msal-react";
import { DarkThemeToggle, Spinner } from "flowbite-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { authorizeAndSyncUser } from "@/app/actions/user";
import {
  seedConfiguration,
  seedDepartments,
  seedRoomTypes,
} from "@/app/actions/system";
import Image from "next/image";

export default function LoginPage() {
  const { instance, accounts, inProgress } = useMsal();
  const router = useRouter();
  const [isSyncing, setIsSyncing] = useState(false);

  useEffect(() => {
    async function handleAuthAndSync() {
      if (inProgress !== "none" || accounts.length === 0) return;

      const activeAccount = instance.getActiveAccount() || accounts[0];
      const userEmail = activeAccount?.username;
      const userName = activeAccount?.name ?? "";

      if (!userEmail) {
        router.push("/restricted_access");
        return;
      }

      try {
        setIsSyncing(true);

        // 1. Delegate domain/student checks, role check, and sync to Server Action
        const result = await authorizeAndSyncUser(userEmail, userName);

        if (result.authorized) {
          // 2. Set httpOnly cookie for session persistence across page reloads
          await fetch("/api/set-user-cookie", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: userEmail }),
          });

          // 3. Seed initial default configurations safely upon first login/sync
          await seedConfiguration();
          await seedRoomTypes();
          await seedDepartments();

          router.push("/dashboard");
        } else {
          router.push("/restricted_access");
        }
      } catch (error) {
        console.error("Failed to sync user before navigation:", error);
        setIsSyncing(false);
      }
    }

    handleAuthAndSync();
  }, [accounts, inProgress, instance, router]);

  const handleLogin = async () => {
    if (inProgress !== "none") return;

    try {
      await instance.loginPopup({
        scopes: ["User.Read"],
        prompt: "login",
      });
    } catch (error) {
      console.error("Login popup failed:", error);
    }
  };

  // Show a full-screen loading spinner while MSAL resolves redirect or syncs the account
  if (inProgress !== "none" || accounts.length > 0 || isSyncing) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="flex flex-col items-center gap-4">
          <Spinner size="xl" aria-label="Authenticating..." />
          <p className="text-sm font-medium text-gray-600 dark:text-gray-300">
            {isSyncing
              ? "Syncing account details & system..."
              : "Authenticating..."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-dvh w-dvw overflow-auto">
      <section className="flex min-h-screen items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="mx-auto flex flex-col items-center justify-center px-6 py-8 md:h-screen lg:py-0">
          <div className="w-full rounded-xl bg-white shadow-lg sm:max-w-md md:mt-0 xl:p-0 dark:border dark:border-gray-700 dark:bg-gray-800">
            <div className="space-y-6 p-8">
              <div className="flex justify-end">
                <DarkThemeToggle />
              </div>

              <div className="text-center">
                <Image
                  src="/acehub-logo.png"
                  alt="Acehub Logo"
                  height={0}
                  width={16}
                  unoptimized={true}
                  className="mx-auto mb-4 h-auto w-16"
                />
                <h1 className="text-2xl font-bold tracking-tight text-gray-900 dark:text-white">
                  Acehub Login Portal
                </h1>
                <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                  Please sign in with your organizational account to manage
                  faculty schedules.
                </p>
              </div>

              <div className="space-y-4">
                <button
                  onClick={handleLogin}
                  disabled={inProgress !== "none"}
                  type="button"
                  className="hover:bg-100 inline-flex w-full items-center justify-center rounded-lg border border-gray-200 bg-white px-5 py-3 text-sm font-medium text-gray-900 transition-colors duration-200 hover:text-blue-700 focus:outline-none disabled:opacity-50"
                >
                  <svg className="mr-3 h-5 w-5" viewBox="0 0 23 23">
                    <path fill="#f35325" d="M1 1h10v10H1z" />
                    <path fill="#81bc06" d="M12 1h10v10H12z" />
                    <path fill="#05a6f0" d="M1 12h10v10H1z" />
                    <path fill="#ffba08" d="M12 12h10v10H12z" />
                  </svg>
                  {inProgress !== "none"
                    ? "Redirecting..."
                    : "Login with Microsoft 365"}
                </button>
              </div>

              <div className="text-center text-xs text-gray-400">
                Use your @alabang.sti.edu.ph account
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
