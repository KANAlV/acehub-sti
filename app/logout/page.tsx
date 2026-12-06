"use client";

import { useEffect } from "react";
import { useMsal } from "@azure/msal-react";

export default function AutoLogoutPage() {
  const { instance, accounts } = useMsal();

  useEffect(() => {
    const handleLogout = async () => {
      try {
        // Clear httpOnly session cookie
        await fetch("/api/logout", { method: "POST" });
      } catch (error) {
        console.error("Failed to clear app session:", error);
      }

      try {
        // Logout from MSAL and redirect back to the login page
        await instance.logoutRedirect({
          account: instance.getActiveAccount() || accounts[0],
          postLogoutRedirectUri: `${window.location.origin}/login`,
        });
      } catch (error) {
        console.error("Logout failed:", error);
        try {
          await instance.clearCache();
        } catch (cacheError) {
          console.error("Failed to clear MSAL cache:", cacheError);
        }
        instance.setActiveAccount(null);
        window.location.replace("/login");
      }
    };

    handleLogout();
  }, [instance, accounts]);

  return null; // Render nothing since logout handles immediate redirection
}
