"use client";

import { useMsal } from "@azure/msal-react";
import { DarkThemeToggle, Spinner } from "flowbite-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { authorizeAndSyncUser } from "@/app/actions/user";
import {
  authenticateSuperadmin,
  getSuperadminLoginAttemptStatus,
} from "@/app/actions/superadmin";
import {
  seedConfiguration,
  seedDepartments,
  seedRoomTypes,
} from "@/app/actions/system";
import Image from "next/image";
import { useSession } from "@/app/providers";

const ADMIN_LOGIN_LOCKOUT_WARNING =
  "Sign-in is temporarily blocked after 3 failed login attempts.";
const ADMIN_LOGIN_ATTEMPT_WARNING =
  "You have had 3 or more failed login attempts.";

function HRText({ text }: { text: string }) {
  return (
    <div className="flex items-center gap-3 py-1 text-xs text-gray-400">
      <span className="h-px flex-1 bg-gray-200 dark:bg-gray-700" />
      <span>{text}</span>
      <span className="h-px flex-1 bg-gray-200 dark:bg-gray-700" />
    </div>
  );
}

export default function LoginPage() {
  const { instance, accounts, inProgress } = useMsal();
  const { isSuperadmin } = useSession();
  const router = useRouter();
  const [isSyncing, setIsSyncing] = useState(false);
  const [isLoginLoading, setIsLoginLoading] = useState(false);
  const [isLoginCancelled, setIsLoginCancelled] = useState(false);
  const [isAdminLoginOpen, setIsAdminLoginOpen] = useState(false);
  const [adminUsername, setAdminUsername] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [adminLoginError, setAdminLoginError] = useState("");
  const [adminLoginWarning, setAdminLoginWarning] = useState("");
  const [adminRetryAfterSeconds, setAdminRetryAfterSeconds] = useState(0);
  const [adminFailedAttempts, setAdminFailedAttempts] = useState(0);
  const [isAdminStatusLoading, setIsAdminStatusLoading] = useState(false);
  const [isAdminLoginLoading, setIsAdminLoginLoading] = useState(false);
  const isAuthenticating =
    isLoginLoading || (inProgress !== "none" && !isLoginCancelled);

  useEffect(() => {
    if (isSuperadmin) {
      router.replace("/dashboard");
      return;
    }

    async function handleAuthAndSync() {
      if (
        isSuperadmin ||
        isLoginLoading ||
        isLoginCancelled ||
        inProgress !== "none" ||
        accounts.length === 0
      )
        return;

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
  }, [
    accounts,
    inProgress,
    instance,
    isLoginCancelled,
    isLoginLoading,
    isSuperadmin,
    router,
  ]);

  useEffect(() => {
    if (adminRetryAfterSeconds <= 0) return;

    const timer = window.setTimeout(() => {
      setAdminRetryAfterSeconds((seconds) => Math.max(0, seconds - 1));
      if (adminRetryAfterSeconds <= 1) {
        setAdminFailedAttempts(0);
        setAdminLoginWarning("");
        setAdminLoginError("");
      }
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [adminRetryAfterSeconds]);

  useEffect(() => {
    if (!isAdminLoginOpen) return;

    let isCurrent = true;
    setAdminRetryAfterSeconds(0);
    setAdminFailedAttempts(0);
    setIsAdminStatusLoading(true);

    void getSuperadminLoginAttemptStatus()
      .then((status) => {
        if (!isCurrent) return;
        if (!status.success) {
          setAdminLoginError(status.error || "Unable to check sign-in status.");
          return;
        }

        setAdminFailedAttempts(status.failedAttempts);
        setAdminRetryAfterSeconds(status.retryAfterSeconds);
        if (status.retryAfterSeconds > 0) {
          setAdminLoginWarning(ADMIN_LOGIN_LOCKOUT_WARNING);
        }
      })
      .catch(() => {
        if (isCurrent) {
          setAdminLoginError("Unable to check sign-in status.");
        }
      })
      .finally(() => {
        if (isCurrent) setIsAdminStatusLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [isAdminLoginOpen]);

  const handleLogin = async () => {
    if (isSuperadmin) return;
    if (isLoginLoading || (inProgress !== "none" && !isLoginCancelled)) return;

    setIsLoginCancelled(false);
    setIsLoginLoading(true);
    try {
      await instance.loginPopup({
        scopes: ["User.Read"],
        prompt: "login",
      });
    } catch (error) {
      setIsLoginLoading(false);
      setIsLoginCancelled(true);
      setIsSyncing(false);

      const errorCode =
        typeof error === "object" && error !== null && "errorCode" in error
          ? String(error.errorCode).toLowerCase()
          : "";
      const errorMessage =
        error instanceof Error ? error.message.toLowerCase() : "";
      const isPopupCancellation =
        ["user_cancelled", "user_aborted", "popup_window_error"].includes(
          errorCode,
        ) ||
        ["user cancelled", "user canceled", "user aborted"].some((phrase) =>
          errorMessage.includes(phrase),
        );

      if (isPopupCancellation) {
        return;
      }

      console.error("Login popup failed:", error);
    } finally {
      setIsLoginLoading(false);
    }
  };

  const handleAdminLogin = async () => {
    if (
      isAdminLoginLoading ||
      isAdminStatusLoading ||
      adminRetryAfterSeconds > 0
    )
      return;

    setAdminLoginError("");
    setAdminLoginWarning("");
    setIsAdminLoginLoading(true);
    try {
      const result = await authenticateSuperadmin(adminUsername, adminPassword);
      if (!result.success) {
        const failedAttempts = result.failedAttempts ?? adminFailedAttempts;
        const retryAfterSeconds = result.retryAfterSeconds ?? 0;
        setAdminFailedAttempts(failedAttempts);

        if (retryAfterSeconds > 0) {
          setAdminRetryAfterSeconds(retryAfterSeconds);
          setAdminLoginError(result.error || "Unable to sign in.");
          setAdminLoginWarning(ADMIN_LOGIN_LOCKOUT_WARNING);
        } else {
          setAdminLoginError(result.error || "Unable to sign in.");
          if (failedAttempts >= 3) {
            setAdminLoginWarning(ADMIN_LOGIN_ATTEMPT_WARNING);
          }
        }
        return;
      }

      setAdminRetryAfterSeconds(0);
      setAdminFailedAttempts(0);
      window.location.replace("/dashboard");
    } catch (error) {
      console.error("Admin login failed:", error);
      setAdminLoginError("Admin sign-in is unavailable.");
    } finally {
      setIsAdminLoginLoading(false);
    }
  };

  const retryMinutes = Math.floor(adminRetryAfterSeconds / 60);
  const retrySeconds = adminRetryAfterSeconds % 60;

  // Show a full-screen loading spinner while MSAL resolves redirect or syncs the account
  if (
    isAuthenticating ||
    (accounts.length > 0 && !isLoginCancelled) ||
    isSyncing
  ) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-gray-50 dark:bg-gray-900">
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
    <div className="min-h-dvh w-full overflow-x-hidden">
      <section className="flex min-h-dvh items-center justify-center bg-gray-50 dark:bg-gray-900">
        <div className="mx-auto flex w-full flex-col items-center justify-center px-4 py-6 sm:px-6 sm:py-8 md:min-h-dvh lg:py-0">
          <div className="w-full rounded-xl bg-white shadow-lg sm:max-w-md md:mt-0 xl:p-0 dark:border dark:border-gray-700 dark:bg-gray-800">
            <div className="space-y-5 p-5 sm:space-y-6 sm:p-8">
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
                  disabled={isAuthenticating}
                  type="button"
                  className="hover:bg-100 inline-flex w-full items-center justify-center rounded-lg border border-gray-200 bg-white px-5 py-3 text-sm font-medium text-gray-900 transition-colors duration-200 hover:text-blue-700 focus:outline-none disabled:opacity-50"
                >
                  <svg className="mr-3 h-5 w-5" viewBox="0 0 23 23">
                    <path fill="#f35325" d="M1 1h10v10H1z" />
                    <path fill="#81bc06" d="M12 1h10v10H12z" />
                    <path fill="#05a6f0" d="M1 12h10v10H1z" />
                    <path fill="#ffba08" d="M12 12h10v10H12z" />
                  </svg>
                  {isAuthenticating
                    ? "Redirecting..."
                    : "Login with Microsoft 365"}
                </button>

                <div className="text-center text-xs text-gray-400">
                  Use your @alabang.sti.edu.ph account
                </div>

                <HRText text="or" />
                <button
                  onClick={() => {
                    setAdminLoginError("");
                    setAdminLoginWarning("");
                    setIsAdminLoginOpen(true);
                  }}
                  type="button"
                  className="inline-flex w-full items-center justify-center rounded-lg border border-gray-200 bg-white px-5 py-3 text-sm font-medium text-gray-900 transition-colors duration-200 hover:bg-gray-50 hover:text-blue-700 focus:outline-none dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:hover:bg-gray-600"
                >
                  Admin login
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
      {isAdminLoginOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-gray-950/60 px-3 py-4 backdrop-blur-sm sm:items-center sm:px-4 sm:py-8"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setIsAdminLoginOpen(false);
            }
          }}
        >
          <div
            aria-labelledby="admin-login-title"
            aria-describedby="admin-login-instructions"
            aria-modal="true"
            className="my-auto max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl sm:p-8 dark:border-gray-700 dark:bg-gray-800"
            role="dialog"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div
                  aria-hidden="true"
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sm font-bold tracking-wide text-sky-700 dark:bg-sky-900/50 dark:text-sky-300"
                >
                  SA
                </div>
                <div>
                  <p className="mb-1 text-xs font-semibold tracking-[0.16em] text-sky-700 uppercase dark:text-sky-300">
                    Secure administrator access
                  </p>
                  <h2
                    className="text-xl font-bold text-gray-900 dark:text-white"
                    id="admin-login-title"
                  >
                    Superadmin Login
                  </h2>
                </div>
              </div>
              <button
                aria-label="Close admin login"
                className="rounded-lg p-2 text-xl leading-none text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900 focus:ring-2 focus:ring-sky-500 focus:outline-none dark:hover:bg-gray-700 dark:hover:text-white"
                onClick={() => setIsAdminLoginOpen(false)}
                type="button"
              >
                ×
              </button>
            </div>
            <form
              className="space-y-5"
              onSubmit={(event) => {
                event.preventDefault();
                void handleAdminLogin();
              }}
            >
              <div className="relative">
                <input
                  autoComplete="username"
                  autoFocus
                  className="peer block w-full appearance-none rounded-xl border border-gray-300 bg-white px-3 pt-4 pb-2.5 text-sm text-gray-900 transition focus:border-sky-600 focus:ring-2 focus:ring-sky-100 focus:outline-none dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:focus:border-sky-400 dark:focus:ring-sky-900/40"
                  id="admin-user-id"
                  onChange={(event) => setAdminUsername(event.target.value)}
                  placeholder=" "
                  required
                  type="text"
                  value={adminUsername}
                />
                <label
                  className="absolute start-3 top-2 z-10 origin-[0] -translate-y-4 scale-75 transform cursor-text bg-white px-2 text-sm text-gray-500 duration-200 peer-placeholder-shown:top-1/2 peer-placeholder-shown:-translate-y-1/2 peer-placeholder-shown:scale-100 peer-focus:top-2 peer-focus:-translate-y-4 peer-focus:scale-75 peer-focus:text-sky-600 dark:bg-gray-800 dark:text-gray-400 dark:peer-focus:text-sky-400"
                  htmlFor="admin-user-id"
                >
                  User ID
                </label>
              </div>
              <div className="relative">
                <input
                  autoComplete="current-password"
                  className="peer block w-full appearance-none rounded-xl border border-gray-300 bg-white px-3 pt-4 pb-2.5 text-sm text-gray-900 transition focus:border-sky-600 focus:ring-2 focus:ring-sky-100 focus:outline-none dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:focus:border-sky-400 dark:focus:ring-sky-900/40"
                  id="admin-password"
                  onChange={(event) => setAdminPassword(event.target.value)}
                  placeholder=" "
                  required
                  type="password"
                  value={adminPassword}
                />
                <label
                  className="absolute start-3 top-2 z-10 origin-[0] -translate-y-4 scale-75 transform cursor-text bg-white px-2 text-sm text-gray-500 duration-200 peer-placeholder-shown:top-1/2 peer-placeholder-shown:-translate-y-1/2 peer-placeholder-shown:scale-100 peer-focus:top-2 peer-focus:-translate-y-4 peer-focus:scale-75 peer-focus:text-sky-600 dark:bg-gray-800 dark:text-gray-400 dark:peer-focus:text-sky-400"
                  htmlFor="admin-password"
                >
                  Password
                </label>
              </div>
              {isAdminStatusLoading && (
                <p
                  className="text-sm text-gray-600 dark:text-gray-300"
                  role="status"
                >
                  Checking recent sign-in attempts...
                </p>
              )}
              {adminRetryAfterSeconds > 0 ? (
                <p
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
                  role="alert"
                >
                  Too many failed login attempts. Try again in {retryMinutes}{" "}
                  minute
                  {retryMinutes === 1 ? "" : "s"} and {retrySeconds} second
                  {retrySeconds === 1 ? "" : "s"}.
                </p>
              ) : adminLoginError ? (
                <p
                  className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
                  role="alert"
                >
                  {adminLoginError}
                </p>
              ) : null}
              {adminLoginWarning && (
                <p
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300"
                  role="status"
                >
                  {adminLoginWarning}
                </p>
              )}
              {adminFailedAttempts > 0 && (
                <p
                  className="text-sm text-gray-600 dark:text-gray-300"
                  role="status"
                >
                  Recent failed attempts: {adminFailedAttempts}.
                </p>
              )}
              <button
                className="w-full rounded-xl bg-gradient-to-r from-sky-600 to-blue-700 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:from-sky-700 hover:to-blue-800 focus:ring-4 focus:ring-sky-200 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:focus:ring-sky-900/50"
                disabled={
                  isAdminLoginLoading ||
                  isAdminStatusLoading ||
                  adminRetryAfterSeconds > 0
                }
                type="submit"
              >
                {isAdminLoginLoading ? "Signing in..." : "Log in"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
