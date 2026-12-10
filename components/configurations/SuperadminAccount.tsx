"use client";

import { updateCurrentSuperadminCredentials } from "@/app/actions/superadmin";
import { useEffect, useState, type FormEvent } from "react";

export default function SuperadminAccount({
  currentUsername,
}: {
  currentUsername: string;
}) {
  const [username, setUsername] = useState(currentUsername);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [showSaveConfirmation, setShowSaveConfirmation] = useState(false);
  const [confirmationCountdown, setConfirmationCountdown] = useState(3);
  const passwordsMatch = password.length > 0 && password === confirmPassword;

  useEffect(() => {
    setUsername(currentUsername);
  }, [currentUsername]);

  useEffect(() => {
    if (!showSaveConfirmation || confirmationCountdown === 0) {
      return;
    }

    const timer = window.setTimeout(() => {
      setConfirmationCountdown((seconds) => seconds - 1);
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [showSaveConfirmation, confirmationCountdown]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setConfirmationCountdown(3);
    setShowSaveConfirmation(true);
  }

  async function confirmSave() {
    setIsSaving(true);

    try {
      const result = await updateCurrentSuperadminCredentials(
        username,
        password,
      );
      if (!result.success) {
        setError(result.error || "Unable to update credentials.");
        setShowSaveConfirmation(false);
        return;
      }

      setUsername(username.trim().toLowerCase());
      setPassword("");
      setConfirmPassword("");
      setShowSaveConfirmation(false);
      setMessage("Superadmin credentials updated successfully.");
    } catch (submitError) {
      console.error("Failed to update superadmin credentials:", submitError);
      setError("Unable to update credentials. Please try again.");
      setShowSaveConfirmation(false);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="max-w-xl space-y-6 rounded-lg bg-white p-6 dark:bg-gray-800">
      <div>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
          Local Superadmin Account
        </h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
          Update the username and password used for Superadmin login. Both
          values are required because the password hash is tied to the username.
        </p>
      </div>

      <form className="space-y-5" onSubmit={handleSubmit}>
        <div className="space-y-2">
          <label
            className="block text-sm font-medium text-gray-900 dark:text-white"
            htmlFor="superadmin-username"
          >
            Username
          </label>
          <input
            autoComplete="username"
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
            id="superadmin-username"
            maxLength={100}
            onChange={(event) =>
              setUsername(event.target.value.replace(/[^a-zA-Z0-9_-]/g, ""))
            }
            pattern="[A-Za-z0-9_-]+"
            required
            value={username}
          />
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Use letters, numbers, hyphens, and underscores only.
          </p>
        </div>

        <div className="space-y-2">
          <label
            className="block text-sm font-medium text-gray-900 dark:text-white"
            htmlFor="superadmin-password"
          >
            New password
          </label>
          <div className="relative">
            <input
              autoComplete="new-password"
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 pr-10 text-sm text-gray-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
              id="superadmin-password"
              minLength={8}
              onChange={(event) => setPassword(event.target.value)}
              required
              type={showPassword ? "text" : "password"}
              value={password}
            />
            <button
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-sky-700 hover:text-sky-900 dark:text-sky-300 dark:hover:text-sky-100"
              onClick={() => setShowPassword((isVisible) => !isVisible)}
              type="button"
            >
              <svg
                aria-hidden="true"
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                viewBox="0 0 24 24"
              >
                {showPassword ? (
                  <>
                    <path d="M3 3l18 18" />
                    <path d="M10.6 10.6a2 2 0 002.8 2.8" />
                    <path d="M9.9 5.2A10.7 10.7 0 0112 5c5.5 0 9 7 9 7a15.7 15.7 0 01-3 3.8M6.2 6.2C3.9 7.7 3 12 3 12s3.5 7 9 7a10.7 10.7 0 004.1-.8" />
                  </>
                ) : (
                  <>
                    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                    <circle cx="12" cy="12" r="3" />
                  </>
                )}
              </svg>
            </button>
          </div>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Use at least 8 characters.
          </p>
        </div>

        <div className="space-y-2">
          <label
            className="block text-sm font-medium text-gray-900 dark:text-white"
            htmlFor="superadmin-confirm-password"
          >
            Confirm new password
          </label>
          <input
            autoComplete="new-password"
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-200 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
            id="superadmin-confirm-password"
            minLength={8}
            onChange={(event) => setConfirmPassword(event.target.value)}
            required
            type="password"
            value={confirmPassword}
          />
          {confirmPassword && (
            <p
              aria-live="polite"
              className={`text-xs ${passwordsMatch ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
            >
              {passwordsMatch ? "Passwords match." : "Passwords do not match."}
            </p>
          )}
        </div>

        {error && (
          <p
            aria-live="polite"
            className="text-sm text-red-600 dark:text-red-400"
          >
            {error}
          </p>
        )}
        {message && (
          <p
            aria-live="polite"
            className="text-sm text-green-700 dark:text-green-400"
          >
            {message}
          </p>
        )}

        <button
          className="rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isSaving || !passwordsMatch}
          type="submit"
        >
          {isSaving ? "Saving…" : "Save credentials"}
        </button>
      </form>

      {showSaveConfirmation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            aria-labelledby="confirm-save-title"
            aria-modal="true"
            className="w-full max-w-md space-y-5 rounded-lg bg-white p-6 shadow-xl dark:bg-gray-800"
            role="dialog"
          >
            <div className="space-y-2">
              <h3
                className="text-lg font-semibold text-gray-900 dark:text-white"
                id="confirm-save-title"
              >
                Confirm password change
              </h3>
              <p className="text-sm text-gray-600 dark:text-gray-300">
                Saving will immediately change the superadmin login credentials.
                Make sure you have recorded the new password securely.
              </p>
            </div>
            <div className="flex justify-end gap-3">
              <button
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                disabled={isSaving}
                onClick={() => setShowSaveConfirmation(false)}
                type="button"
              >
                Cancel
              </button>
              <button
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={isSaving || confirmationCountdown > 0}
                onClick={confirmSave}
                type="button"
              >
                {isSaving
                  ? "Saving…"
                  : confirmationCountdown > 0
                    ? `Confirm and save (${confirmationCountdown})`
                    : "Confirm and save"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
