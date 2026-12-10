"use client";

import "@/app/globals.css";
import {
  Avatar,
  Button,
  Dropdown,
  DropdownHeader,
  DropdownItem,
  Navbar,
  NavbarBrand,
  Sidebar,
  SidebarItemGroup,
  SidebarItems,
  Spinner,
  Toast,
  ToastToggle,
  Tooltip,
  useThemeMode,
} from "flowbite-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { HiExclamation, HiLogout } from "react-icons/hi";
import {
  HiBookOpen,
  HiCalendar,
  HiChartPie,
  HiChevronDown,
  HiChevronUp,
  HiClipboardDocument,
  HiMiniClipboardDocumentList,
  HiDocumentCheck,
  HiMiniAcademicCap,
  HiMiniBuildingLibrary,
  HiMiniBuildingOffice,
  HiMiniCog6Tooth,
  HiMoon,
  HiQuestionMarkCircle,
  HiArrowDownOnSquareStack,
  HiSun,
  HiUser,
  HiUsers,
} from "react-icons/hi2";
import {
  TbLayoutSidebarLeftCollapse,
  TbLayoutSidebarLeftExpand,
} from "react-icons/tb";
import Image from "next/image";
import { FaCubes } from "react-icons/fa6";
import { fetchUserRole } from "@/app/actions/user";
import { fetchProgramHeadDepartments } from "@/app/actions/system";
import {
  isUserBlacklisted,
  isUserLoggedOff,
} from "@/utils/verifyBlacklistStatus";
import { MdOutlineEditCalendar } from "react-icons/md";
import { useMsal } from "@azure/msal-react";
import { InteractionRequiredAuthError } from "@azure/msal-browser";
import ProtectedRoute from "@/components/ProtectedRoute";
import PermissionRedirect from "@/utils/PermissionRedirect";
import { useSession } from "@/app/providers";

interface UserPermissions {
  booking: boolean;
  personal_schedule: boolean;
  academic_qualification: boolean;
  schedules: boolean;
  courses: boolean;
  rooms: boolean;
  subjects: boolean;
  teachers: boolean;
  maq: boolean;
  fcce: boolean;
  help: boolean;
  config: boolean;
  superuser: boolean;
}

const SESSION_INACTIVITY_TIMEOUT_MS = 15 * 60 * 1000;

export default function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { instance, accounts } = useMsal();
  const { sessionEmail, sessionName, isSuperadmin } = useSession();
  const msalAccount = instance.getActiveAccount() || accounts[0];

  const account = isSuperadmin
    ? {
        username: sessionEmail || "superadmin",
        name: sessionName || "Superadmin",
      }
    : msalAccount ||
      (sessionEmail
        ? {
            username: sessionEmail,
            name: sessionName || sessionEmail.split("@")[0],
          }
        : null);

  const router = useRouter();
  const pathname = usePathname();
  const isSuperadminAllowedPath = [
    "/timetable",
    "/configurations",
    "/help",
  ].some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const hasFetchedPermissions = useRef<string | null>(null);

  const { mode, toggleMode } = useThemeMode();
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);
  const [showLogoutConfirmation, setShowLogoutConfirmation] = useState(false);

  const [collapsed, setCollapsed] = useState(false);
  const [dropdownCourses, setDropdownCourses] = useState(false);

  const [loading, setLoading] = useState(true);
  const [permissions, setPermissions] = useState<UserPermissions | null>(null);
  const [isProgramHead, setIsProgramHead] = useState(false);
  const [isTeacherAssignmentAdmin, setIsTeacherAssignmentAdmin] =
    useState(false);

  const [showToast, setShowToast] = useState(false);
  const [toastMessage, setToastMessage] = useState("");

  const [checkingPermission, setCheckingPermission] = useState(true);

  useEffect(() => {
    if (!showLogoutConfirmation) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setShowLogoutConfirmation(false);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showLogoutConfirmation]);

  useEffect(() => {
    if (!account?.username) return;

    let lastActivityAt = Date.now();
    let timeoutId: number;
    let isRedirecting = false;

    function redirectOnTimeout() {
      if (isRedirecting) return;
      isRedirecting = true;
      window.location.replace("/logout");
    }

    function scheduleTimeout() {
      window.clearTimeout(timeoutId);
      const remainingTime =
        SESSION_INACTIVITY_TIMEOUT_MS - (Date.now() - lastActivityAt);

      if (remainingTime <= 0) {
        redirectOnTimeout();
        return;
      }

      timeoutId = window.setTimeout(redirectOnTimeout, remainingTime);
    }

    function handleUserActivity() {
      if (Date.now() - lastActivityAt >= SESSION_INACTIVITY_TIMEOUT_MS) {
        redirectOnTimeout();
        return;
      }

      lastActivityAt = Date.now();
      scheduleTimeout();
    }

    const activityEvents: (keyof WindowEventMap)[] = [
      "pointerdown",
      "keydown",
      "scroll",
      "touchstart",
      "mousemove",
    ];

    activityEvents.forEach((eventName) => {
      window.addEventListener(eventName, handleUserActivity, { passive: true });
    });
    scheduleTimeout();

    return () => {
      window.clearTimeout(timeoutId);
      activityEvents.forEach((eventName) => {
        window.removeEventListener(eventName, handleUserActivity);
      });
    };
  }, [account?.username]);

  // Fetch permissions safely ONCE when username changes
  useEffect(() => {
    if (!account?.username) {
      hasFetchedPermissions.current = null;
      setIsProgramHead(false);
      setIsTeacherAssignmentAdmin(false);
      setLoading(false);
      return;
    }

    if (hasFetchedPermissions.current === account.username) return;
    hasFetchedPermissions.current = account.username;
    setIsProgramHead(false);
    setIsTeacherAssignmentAdmin(false);

    if (isSuperadmin) {
      setIsTeacherAssignmentAdmin(true);
      setPermissions({
        booking: true,
        personal_schedule: true,
        academic_qualification: true,
        schedules: true,
        courses: true,
        rooms: true,
        subjects: true,
        teachers: true,
        maq: false,
        fcce: false,
        help: true,
        config: true,
        superuser: true,
      });
      setLoading(false);
      return;
    }

    const username = account.username;

    async function loadPermissions() {
      try {
        const [result, programHeadResult] = await Promise.all([
          fetchUserRole(username),
          fetchProgramHeadDepartments(username),
        ]);
        setIsProgramHead(
          programHeadResult.success && programHeadResult.data.length > 0,
        );
        if (result.success && result.data) {
          const roleName = String(result.data.role_name ?? "")
            .trim()
            .toLowerCase();
          setIsTeacherAssignmentAdmin(
            Boolean(result.data.superuser) ||
              roleName === "superuser" ||
              roleName === "superadmin",
          );
          setPermissions({
            booking: Boolean(result.data.booking),
            personal_schedule: Boolean(result.data.personal_schedule),
            academic_qualification: Boolean(result.data.academic_qualification),
            schedules: Boolean(result.data.schedules),
            courses: Boolean(result.data.courses),
            rooms: Boolean(result.data.rooms),
            subjects: Boolean(result.data.subjects),
            teachers: Boolean(result.data.teachers),
            maq: Boolean(result.data.maq),
            fcce: Boolean(result.data.fcce),
            help: Boolean(result.data.help),
            config: Boolean(result.data.config),
            superuser: Boolean(result.data.superuser),
          });
        } else {
          setToastMessage(result?.error ?? "Failed to fetch permissions");
          setShowToast(true);
        }
      } catch (error) {
        console.error("Permission fetch error:", error);
      } finally {
        setLoading(false);
      }
    }

    void loadPermissions();
  }, [account?.username, isSuperadmin]);

  /* --- Permission Check ---*/
  useEffect(() => {
    async function checkPerm() {
      if (permissions !== null) {
        PermissionRedirect(permissions);
        setCheckingPermission(false);
      }
    }

    void checkPerm();
  }, [permissions]);

  useEffect(() => {
    if (isSuperadmin && !isSuperadminAllowedPath) {
      router.replace("/timetable");
    }
  }, [isSuperadmin, isSuperadminAllowedPath, router]);

  /** --- Logoff Checker --- **/
  useEffect(() => {
    if (!account?.username || isSuperadmin) return;

    let isCancelled = false;
    let isLoggingOut = false;

    async function logOutAndRedirect(destination: string) {
      if (isLoggingOut) return;
      isLoggingOut = true;

      await fetch("/api/logout", { method: "POST" }).catch((error) =>
        console.error("Failed to clear session cookie:", error),
      );

      try {
        await instance.clearCache();
      } catch (error) {
        console.error("Failed to clear MSAL cache:", error);
      }

      instance.setActiveAccount(null);
      window.location.replace(destination);
    }

    async function checkSessionStatus() {
      if (isLoggingOut) return;

      const blacklisted = await isUserBlacklisted(account.username);
      if (blacklisted && !isCancelled) {
        await logOutAndRedirect("/blacklisted");
        return;
      }

      const isLoggedOff = await isUserLoggedOff(account.username);
      if (isLoggedOff && !isCancelled) {
        await logOutAndRedirect("/login");
      }
    }

    void checkSessionStatus();
    const intervalId = window.setInterval(() => {
      void checkSessionStatus();
    }, 30_000);

    return () => {
      isCancelled = true;
      window.clearInterval(intervalId);
    };
  }, [account?.username, instance, isSuperadmin, pathname, router]);

  function closeToast() {
    setShowToast(false);
    setToastMessage("");
  }

  /* --- Navigation Bar Funcs --- */
  useEffect(() => {
    async function fetchProfilePicture() {
      // Skip profile picture fetch if using cookie-only session (no MSAL tokens in memory)
      if (!msalAccount || isSuperadmin) return;

      const request = {
        scopes: ["User.Read"],
        account: msalAccount,
      };

      try {
        const response = await instance.acquireTokenSilent(request);
        const graphResponse = await fetch(
          "https://graph.microsoft.com/v1.0/me/photo/$value",
          {
            headers: {
              Authorization: `Bearer ${response.accessToken}`,
            },
          },
        );

        if (graphResponse.ok) {
          const blob = await graphResponse.blob();
          const imageUrl = URL.createObjectURL(blob);
          setProfilePhoto(imageUrl);
        }
      } catch (error) {
        if (error instanceof InteractionRequiredAuthError) {
          try {
            const response = await instance.acquireTokenPopup(request);
            if (response.accessToken) {
              const graphResponse = await fetch(
                "https://graph.microsoft.com/v1.0/me/photo/$value",
                {
                  headers: {
                    Authorization: `Bearer ${response.accessToken}`,
                  },
                },
              );
              if (graphResponse.ok) {
                const blob = await graphResponse.blob();
                const imageUrl = URL.createObjectURL(blob);
                setProfilePhoto(imageUrl);
              }
            }
          } catch (popupError) {
            console.warn("Popup token refresh failed:", popupError);
          }
        } else {
          console.warn("User profile photo not found or unavailable:", error);
        }
      }
    }

    void fetchProfilePicture();
  }, [isSuperadmin, msalAccount, instance]);

  const userInitials = account?.name
    ? account.name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .substring(0, 2)
    : "U";

  // Set httpOnly cookie when the current account is available (fresh login or page reload)
  useEffect(() => {
    if (account?.username && !isSuperadmin) {
      fetch("/api/set-user-cookie", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: account.username }),
      }).catch((err) => console.warn("Failed to set user_email cookie:", err));
    }
  }, [account?.username, isSuperadmin]);

  function redirectPage(page: string) {
    if (!pathname.toLowerCase().endsWith(page.toLowerCase())) {
      router.push(page);
    }
  }

  function isActive(page: string) {
    return pathname.toLowerCase().endsWith(page.toLowerCase());
  }

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden dark:bg-gray-900 dark:text-white">
      <Navbar fluid className={"shrink-0 dark:bg-gray-800"}>
        {/* Mobile Sidebar Toggle */}
        <div className="md:hidden">
          {collapsed ? (
            <Button
              outline
              color="alternative"
              onClick={() => setCollapsed(false)}
              className="cursor-pointer justify-center p-2 text-gray-500 hover:bg-gray-500/20"
            >
              <TbLayoutSidebarLeftExpand className="h-6 w-6 shrink-0" />
            </Button>
          ) : (
            <Button
              outline
              color="alternative"
              onClick={() => setCollapsed(true)}
              className="cursor-pointer justify-center p-2 text-gray-500 hover:bg-gray-500/20"
            >
              <TbLayoutSidebarLeftCollapse className="h-6 w-6 shrink-0" />
            </Button>
          )}
        </div>

        <NavbarBrand
          onClick={() => {
            router.push("/dashboard");
          }}
          className="cursor-pointer"
        >
          <Image
            src="/acehub-logo.png"
            alt="Acehub Logo"
            width={32}
            height={32}
            className="mr-3 ml-1"
          />
          <span className="self-center text-xl font-semibold whitespace-nowrap dark:text-white">
            AceHub
          </span>
        </NavbarBrand>
        <div className="flex md:order-2">
          <Dropdown
            dismissOnClick={false}
            renderTrigger={() => (
              <button className="flex items-center gap-2 rounded-full bg-gray-500/20 p-1.5 pr-3 text-sm font-medium text-gray-900 hover:bg-gray-500/30 dark:text-white">
                <Avatar
                  img={profilePhoto || undefined}
                  placeholderInitials={!profilePhoto ? userInitials : undefined}
                  rounded
                  size="sm"
                />
                <HiChevronDown className="h-4 w-4 text-gray-500 dark:text-gray-400" />
              </button>
            )}
          >
            <DropdownHeader>
              <span className="block text-sm font-semibold">
                {account?.name || "User"}
              </span>
              {!isSuperadmin && (
                <span className="block truncate text-xs text-gray-500 dark:text-gray-400">
                  {account?.username || "No email"}
                </span>
              )}
            </DropdownHeader>
            <DropdownItem onClick={toggleMode}>
              {mode === "light" ? (
                <HiSun className="mr-2 h-5 w-5 text-gray-500 dark:text-gray-400" />
              ) : (
                <HiMoon className="mr-2 h-5 w-5 text-gray-500 dark:text-gray-400" />
              )}
              Toggle Dark Mode
            </DropdownItem>
            <DropdownItem onClick={() => setShowLogoutConfirmation(true)}>
              <HiLogout className="mr-2 h-5 w-5 shrink-0 text-gray-500 dark:text-gray-400" />
              Sign out
            </DropdownItem>
          </Dropdown>
        </div>
      </Navbar>

      <div className="relative flex min-h-0 w-full flex-1 overflow-hidden">
        {/* --- Loading Spinner --- */}
        <div
          className={`${loading ? "" : "hidden"} absolute inset-0 z-50 flex flex-col items-center justify-center bg-white dark:bg-gray-900`}
        >
          <Spinner className={"mb-2"} /> <span>Loading sidebar items...</span>
        </div>

        {/* --- Toast --- */}
        {showToast && (
          <div className="fixed right-5 bottom-5 z-50 rounded-lg border border-gray-500/30">
            <Toast>
              <div className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-500 dark:bg-red-800 dark:text-red-200">
                <HiExclamation className="h-5 w-5" />
              </div>
              <div className="ml-3 text-sm font-normal">{toastMessage}</div>
              <ToastToggle onDismiss={() => closeToast()} />
            </Toast>
          </div>
        )}

        {/* Mobile Backdrop Overlay */}
        {!collapsed && (
          <div
            className="fixed inset-0 z-20 bg-transparent md:hidden"
            onClick={() => setCollapsed(true)}
          />
        )}

        <Sidebar
          className={`absolute inset-y-0 left-0 z-30 h-full transition-[width] duration-300 ease-in-out md:relative md:translate-x-0 dark:bg-gray-800 dark:text-white [&>div]:flex [&>div]:h-full [&>div]:scrollbar-thin [&>div]:scrollbar-thumb-gray-400 [&>div]:scrollbar-track-transparent [&>div]:flex-col ${
            collapsed ? "md:w-16" : "md:w-64"
          } ${collapsed ? "-translate-x-full md:translate-x-0" : "w-64 translate-x-0 shadow-2xl"}`}
          aria-label="Sidebar"
        >
          {/* Navigation Items (Stretches to fill remaining vertical space) */}
          <SidebarItems className="flex flex-1 flex-col justify-between">
            {isSuperadmin && (
              <SidebarItemGroup>
                {!collapsed ? (
                  <div>
                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage("/timetable")}
                      className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/timetable") ? "bg-gray-500/20" : "cursor-pointer"}`}
                    >
                      <HiCalendar className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      <span className="ml-2">Timetable</span>
                    </Button>
                  </div>
                ) : (
                  <div>
                    <Tooltip content="Timetable" placement="right">
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage("/timetable")}
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/timetable") ? "bg-gray-500/20" : "cursor-pointer"}`}
                      >
                        <HiCalendar className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>
                  </div>
                )}
              </SidebarItemGroup>
            )}

            {/* Main Top Navigation */}
            <SidebarItemGroup className={isSuperadmin ? "hidden" : undefined}>
              {
                /** Extended **/
                !collapsed ? (
                  <div>
                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage("/dashboard")}
                      className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/dashboard") ? "bg-gray-500/20" : "cursor-pointer"}`}
                    >
                      <HiChartPie className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      {!collapsed && <span className="ml-2">Dashboard</span>}
                    </Button>

                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage(`/user`)}
                      className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/user") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.personal_schedule ? "" : "hidden"}`}
                    >
                      <HiUser className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      {!collapsed && (
                        <span className="ml-2">Personal Info</span>
                      )}
                    </Button>

                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage("/schedules")}
                      className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/schedules") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.schedules ? "" : "hidden"}`}
                    >
                      <HiCalendar className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      {!collapsed && <span className="ml-2">Schedules</span>}
                    </Button>

                    <Button //Dropdown Courses
                      outline
                      color="alternative"
                      onClick={() => setDropdownCourses(!dropdownCourses)}
                      className={`w-full justify-start hover:bg-gray-500/20 ${pathname.toLowerCase().startsWith("/courses") ? "bg-gray-500/20" : "cursor-pointer"} ${collapsed && dropdownCourses ? "bg-gray-500/50" : ""} ${permissions?.courses ? "" : "hidden"}`}
                    >
                      <FaCubes className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      {!collapsed && (
                        <div className="ml-2 flex w-full items-center justify-between">
                          <span>Courses</span>
                          {dropdownCourses ? (
                            <HiChevronUp className="h-4 w-4" />
                          ) : (
                            <HiChevronDown className="h-4 w-4" />
                          )}
                        </div>
                      )}
                    </Button>

                    <div // Dropdown Courses Container
                      className={`flex flex-col ${dropdownCourses ? "block" : "hidden"} ${
                        collapsed
                          ? "justify-center border-y border-gray-200 dark:border-gray-700"
                          : "ml-4 justify-start"
                      } `}
                    >
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage("/courses/shs")}
                        className={`w-full hover:bg-gray-500/20 ${isActive("/courses/shs") ? "bg-gray-500/20" : "cursor-pointer"} ${
                          collapsed ? "justify-center p-2" : "justify-start"
                        }`}
                      >
                        <HiMiniAcademicCap className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                        {!collapsed && <span className="ml-2">SHS</span>}
                      </Button>

                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage("/courses/tertiary")}
                        className={`w-full hover:bg-gray-500/20 ${isActive("/courses/tertiary") ? "bg-gray-500/20" : "cursor-pointer"} ${
                          collapsed ? "justify-center p-2" : "justify-start"
                        }`}
                      >
                        <HiMiniBuildingLibrary className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                        {!collapsed && <span className="ml-2">Tertiary</span>}
                      </Button>
                    </div>

                    <Button
                      outline
                      color="alternative"
                      onClick={() =>
                        redirectPage("/teaching-assignment-periods")
                      }
                      className={`w-full justify-start text-left hover:bg-gray-500/20 ${isActive("/teaching-assignment-periods") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.schedules || isTeacherAssignmentAdmin ? "" : "hidden"}`}
                    >
                      <HiArrowDownOnSquareStack className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      {!collapsed && (
                        <span className="ml-2">Assignment Periods</span>
                      )}
                    </Button>

                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage("/teacher_assignment")}
                      className={`w-full justify-start text-left hover:bg-gray-500/20 ${pathname.toLowerCase().startsWith("/teacher_assignment") ? "bg-gray-500/20" : "cursor-pointer"} ${isProgramHead || isTeacherAssignmentAdmin ? "" : "hidden"}`}
                    >
                      <HiMiniClipboardDocumentList className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      {!collapsed && (
                        <span className="ml-2">Teachers assignment</span>
                      )}
                    </Button>

                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage("/rooms")}
                      className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/rooms") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.rooms ? "" : "hidden"}`}
                    >
                      <HiMiniBuildingOffice className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      {!collapsed && <span className="ml-2">Rooms</span>}
                    </Button>

                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage("/maq")}
                      className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/maq") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.maq ? "" : "hidden"}`}
                    >
                      <HiDocumentCheck className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      {!collapsed && <span className="ml-2">MAQ</span>}
                    </Button>

                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage("/subjects")}
                      className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/subjects") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.subjects ? "" : "hidden"}`}
                    >
                      <HiBookOpen className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      {!collapsed && <span className="ml-2">Subjects</span>}
                    </Button>

                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage("/teachers")}
                      className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/teachers") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.teachers ? "" : "hidden"}`}
                    >
                      <HiUsers className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      {!collapsed && <span className="ml-2">Teachers</span>}
                    </Button>

                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage("/fcce")}
                      className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/fcce") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.fcce ? "" : "hidden"}`}
                    >
                      <HiClipboardDocument className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      {!collapsed && <span className="ml-2">FCCE</span>}
                    </Button>

                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage(`/room_scheduling`)}
                      className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/room_scheduling") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.booking ? "" : "hidden"}`}
                    >
                      <MdOutlineEditCalendar className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      {!collapsed && (
                        <span className="ml-2">Room Scheduling</span>
                      )}
                    </Button>
                  </div>
                ) : (
                  /** Collapsed **/
                  <div>
                    <Tooltip content={"Dashboard"} placement={"right"}>
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage("/dashboard")}
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/dashboard") ? "bg-gray-500/20" : "cursor-pointer"}`}
                      >
                        <HiChartPie className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>

                    <Tooltip content={"Personal Info"} placement={"right"}>
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage(`/user`)}
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/user") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.personal_schedule ? "" : "hidden"}`}
                      >
                        <HiUser className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>

                    <Tooltip content={"Schedules"} placement={"right"}>
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage("/schedules")}
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/schedules") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.schedules ? "" : "hidden"}`}
                      >
                        <HiCalendar className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>

                    <Tooltip content={"Courses"} placement={"right"}>
                      <div
                        className={`${!dropdownCourses && "border-b"} border-t border-gray-200 dark:border-gray-700`}
                      >
                        <Button
                          outline
                          color="alternative"
                          onClick={() => setDropdownCourses(!dropdownCourses)}
                          className={`w-full justify-center p-2 hover:bg-gray-500/20 ${pathname.toLowerCase().startsWith("/courses") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.courses ? "" : "hidden"} `}
                        >
                          <FaCubes className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                          {!collapsed && (
                            <div className="ml-2 flex w-full items-center justify-between">
                              <span>Courses</span>
                              {dropdownCourses ? (
                                <HiChevronUp className="h-4 w-4" />
                              ) : (
                                <HiChevronDown className="h-4 w-4" />
                              )}
                            </div>
                          )}
                        </Button>
                      </div>
                    </Tooltip>

                    <div // Dropdown Courses Container
                      className={`flex flex-col ${dropdownCourses ? "block" : "hidden"} ${
                        collapsed
                          ? "justify-center border-b border-gray-200 dark:border-gray-700"
                          : "ml-4 justify-start"
                      } `}
                    >
                      <Tooltip content={"SHS"} placement={"right"}>
                        <Button
                          outline
                          color="alternative"
                          onClick={() => redirectPage("/courses/shs")}
                          className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/courses/shs") ? "bg-gray-500/20" : "cursor-pointer"}`}
                        >
                          <HiMiniAcademicCap className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                          {!collapsed && <span className="ml-2">SHS</span>}
                        </Button>
                      </Tooltip>

                      <Tooltip content={"Tertiary"} placement={"right"}>
                        <Button
                          outline
                          color="alternative"
                          onClick={() => redirectPage("/courses/tertiary")}
                          className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/courses/tertiary") ? "bg-gray-500/20" : "cursor-pointer"}`}
                        >
                          <HiMiniBuildingLibrary className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                        </Button>
                      </Tooltip>
                    </div>

                    <Tooltip content={"Assignment Periods"} placement={"right"}>
                      <Button
                        outline
                        color="alternative"
                        onClick={() =>
                          redirectPage("/teaching-assignment-periods")
                        }
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isTeacherAssignmentAdmin || permissions?.schedules ? "" : "hidden"} ${isActive("/teaching-assignment-periods") ? "bg-gray-500/20" : "cursor-pointer"}`}
                      >
                        <HiArrowDownOnSquareStack className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>

                    <Tooltip
                      content={"Teachers assignment"}
                      placement={"right"}
                    >
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage("/teacher_assignment")}
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${pathname.toLowerCase().startsWith("/teacher_assignment") ? "bg-gray-500/20" : "cursor-pointer"} ${isProgramHead || isTeacherAssignmentAdmin ? "" : "hidden"}`}
                      >
                        <HiMiniClipboardDocumentList className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>

                    <Tooltip content={"Rooms"} placement={"right"}>
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage("/rooms")}
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/rooms") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.rooms ? "" : "hidden"}`}
                      >
                        <HiMiniBuildingOffice className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>

                    <Tooltip content={"MAQ"} placement={"right"}>
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage("/maq")}
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/maq") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.maq ? "" : "hidden"}`}
                      >
                        <HiDocumentCheck className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>

                    <Tooltip content={"Subjects"} placement={"right"}>
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage("/subjects")}
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/subjects") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.subjects ? "" : "hidden"}`}
                      >
                        <HiBookOpen className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>

                    <Tooltip content={"Teachers"} placement={"right"}>
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage("/teachers")}
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/teachers") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.teachers ? "" : "hidden"}`}
                      >
                        <HiUsers className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>

                    <Tooltip content={"FCCE"} placement={"right"}>
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage("/fcce")}
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/fcce") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.fcce ? "" : "hidden"}`}
                      >
                        <HiClipboardDocument className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>

                    <Tooltip content={"Room Scheduling"} placement={"right"}>
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage(`/room_scheduling`)}
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/room_scheduling") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.booking ? "" : "hidden"}`}
                      >
                        <MdOutlineEditCalendar className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>
                  </div>
                )
              }
            </SidebarItemGroup>

            {/* Middle Group */}
            {isSuperadmin && (
              <SidebarItemGroup>
                {!collapsed ? (
                  <div>
                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage("/help")}
                      className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/help") ? "bg-gray-500/20" : "cursor-pointer"}`}
                    >
                      <HiQuestionMarkCircle className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      <span className="ml-2">Help</span>
                    </Button>
                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage("/configurations")}
                      className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/configurations") ? "bg-gray-500/20" : "cursor-pointer"}`}
                    >
                      <HiMiniCog6Tooth className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      <span className="ml-2">Configurations</span>
                    </Button>
                  </div>
                ) : (
                  <div>
                    <Tooltip content="Help" placement="right">
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage("/help")}
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/help") ? "bg-gray-500/20" : "cursor-pointer"}`}
                      >
                        <HiQuestionMarkCircle className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>
                    <Tooltip content="Configurations" placement="right">
                      <Button
                        outline
                        color="alternative"
                        onClick={() => redirectPage("/configurations")}
                        className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/configurations") ? "bg-gray-500/20" : "cursor-pointer"}`}
                      >
                        <HiMiniCog6Tooth className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                      </Button>
                    </Tooltip>
                  </div>
                )}
              </SidebarItemGroup>
            )}
            <SidebarItemGroup className={isSuperadmin ? "hidden" : undefined}>
              {!collapsed ? (
                <>
                  <Button
                    outline
                    color="alternative"
                    onClick={() => redirectPage("/help")}
                    className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/help") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.help ? "" : "hidden"}`}
                  >
                    <HiQuestionMarkCircle className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                    {!collapsed && <span className="ml-2">Help</span>}
                  </Button>

                  <Button
                    outline
                    color="alternative"
                    onClick={() => redirectPage("/configurations")}
                    className={`w-full justify-start hover:bg-gray-500/20 ${isActive("/configurations") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.config || permissions?.superuser ? "" : "hidden"}`}
                  >
                    <HiMiniCog6Tooth className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                    {!collapsed && <span className="ml-2">Configurations</span>}
                  </Button>
                </>
              ) : (
                /** Collapsed View */
                <>
                  <Tooltip content={"Help"} placement={"right"}>
                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage("/help")}
                      className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/help") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.help ? "" : "hidden"}`}
                    >
                      <HiQuestionMarkCircle className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                    </Button>
                  </Tooltip>

                  <Tooltip content={"Configurations"} placement={"right"}>
                    <Button
                      outline
                      color="alternative"
                      onClick={() => redirectPage("/configurations")}
                      className={`w-full justify-center p-2 hover:bg-gray-500/20 ${isActive("/configurations") ? "bg-gray-500/20" : "cursor-pointer"} ${permissions?.config || permissions?.superuser ? "" : "hidden"}`}
                    >
                      <HiMiniCog6Tooth className="h-6 w-6 shrink-0 text-gray-500 dark:text-gray-400" />
                    </Button>
                  </Tooltip>
                </>
              )}
            </SidebarItemGroup>

            {/* Bottom Group */}
            <SidebarItemGroup>
              {/* PC Sidebar Toggle */}
              {!collapsed ? (
                <>
                  <Button
                    outline
                    color="alternative"
                    onClick={() => setCollapsed(!collapsed)}
                    className={`hidden w-full cursor-pointer justify-center text-gray-500 hover:bg-gray-500/20 md:flex`}
                  >
                    {!collapsed ? (
                      <>
                        <TbLayoutSidebarLeftCollapse className="h-6 w-6 shrink-0" />
                        <span className="ml-2">Collapse Sidebar</span>
                      </>
                    ) : (
                      <TbLayoutSidebarLeftExpand className="h-6 w-6 shrink-0" />
                    )}
                  </Button>
                </>
              ) : (
                <>
                  <Tooltip content={"Expand Sidebar"} placement={"right"}>
                    <Button
                      outline
                      color="alternative"
                      onClick={() => setCollapsed(!collapsed)}
                      className={`hidden w-full cursor-pointer justify-center p-2 hover:bg-gray-500/20 md:block`}
                    >
                      <TbLayoutSidebarLeftExpand className="h-6 w-6 shrink-0" />
                    </Button>
                  </Tooltip>
                </>
              )}
            </SidebarItemGroup>
          </SidebarItems>
        </Sidebar>

        <ProtectedRoute>
          <main className="relative flex h-full flex-1 flex-col overflow-auto border-t border-l border-gray-200 shadow-md shadow-gray-400/30 dark:border-gray-700">
            {checkingPermission ||
            (isSuperadmin && !isSuperadminAllowedPath) ? (
              <div className="flex h-full w-full flex-col items-center justify-center bg-white/85 backdrop-blur-xs dark:bg-gray-900/85">
                <Spinner size="xl" />
                <div className="mt-2 text-sm font-medium text-gray-700 dark:text-gray-300">
                  Checking user permission...
                </div>
              </div>
            ) : (
              children
            )}
          </main>
        </ProtectedRoute>
      </div>
      {showLogoutConfirmation && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-gray-950/60 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowLogoutConfirmation(false);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-confirmation-title"
            aria-describedby="logout-confirmation-description"
            className="w-full max-w-sm rounded-xl bg-white p-6 shadow-xl dark:bg-gray-800"
          >
            <h2
              id="logout-confirmation-title"
              className="text-lg font-semibold text-gray-900 dark:text-white"
            >
              Sign out?
            </h2>
            <p
              id="logout-confirmation-description"
              className="mt-2 text-sm text-gray-600 dark:text-gray-300"
            >
              Are you sure you want to sign out of your account?
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                autoFocus
                onClick={() => setShowLogoutConfirmation(false)}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 focus:ring-2 focus:ring-gray-400 focus:outline-none dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => router.push("/logout")}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 focus:ring-2 focus:ring-red-500 focus:ring-offset-2 focus:outline-none dark:focus:ring-offset-gray-800"
              >
                Sign out
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
