"use client";

import {
  Button,
  Card,
  HelperText,
  Label,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Progress,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeadCell,
  TableRow,
  TextInput,
  Toast,
  ToastToggle,
  ToggleSwitch,
  Tooltip,
} from "flowbite-react";
import TablePaginationFooter from "@/components/TablePaginationFooter";
import DeleteConfirmationButton from "@/components/DeleteConfirmationButton";
import DeleteConfirmationDetails from "@/components/DeleteConfirmationDetails";
import {
  addToBlacklist,
  createUser,
  deleteUser,
  fetchUsers,
  fetchUsersCount,
  updateUser,
  fetchRoles,
} from "@/app/actions/system";
import {
  grantSuperadmin,
  hasMaxSuperadmins,
  fetchSuperadminCandidates,
  manageSuperadminAccount,
} from "@/app/actions/superadmin";
import { fetchUserRole } from "@/app/actions/user";
import { FaPlus, FaSortDown, FaSortUp, FaUserSlash } from "react-icons/fa6";
import { HiCheck, HiExclamation, HiX, HiSearch, HiTrash } from "react-icons/hi";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { filterAlphanumericUnderscore, filterEmail } from "@/utils/validation";
import { useMsal } from "@azure/msal-react";
import { useSession } from "@/app/providers";

interface User {
  user_id: string;
  username: string;
  email: string;
  role_name: string;
  is_blacklisted: boolean;
}

interface SuperadminCandidate {
  user_id: string;
  username: string | null;
  email: string;
  role_name: string | null;
  is_blacklisted: boolean | null;
}

interface Roles {
  role_id: string;
  role_name: string;
}

interface RoleSearchDropdownProps {
  id: string;
  roles: Roles[];
  value: string;
  currentRoleName: string;
  onChange: (roleName: string) => void;
}

function normalizeRoleName(roleName: string | undefined) {
  return roleName?.trim().toLowerCase() ?? "";
}

function RoleSearchDropdown({
  id,
  roles,
  value,
  currentRoleName,
  onChange,
}: RoleSearchDropdownProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const availableRoles = roles.filter((role) => {
    const roleName = normalizeRoleName(role.role_name);
    if (roleName === "superadmin") return false;
    return (
      roleName !== "superuser" ||
      currentRoleName === "superuser" ||
      currentRoleName === "superadmin"
    );
  });
  const filteredRoles = availableRoles.filter((role) =>
    role.role_name.toLowerCase().includes(searchTerm.trim().toLowerCase()),
  );

  useEffect(() => {
    if (!isOpen) {
      setMenuPosition(null);
      return;
    }

    function updateMenuPosition() {
      const input = inputRef.current;
      if (!input) return;

      const bounds = input.getBoundingClientRect();
      const spaceBelow = window.innerHeight - bounds.bottom - 8;
      const spaceAbove = bounds.top - 8;
      const openAbove = spaceBelow < 192 && spaceAbove > spaceBelow;
      const availableSpace = Math.max(0, openAbove ? spaceAbove : spaceBelow);

      setMenuPosition({
        left: bounds.left,
        top: openAbove ? undefined : bounds.bottom + 4,
        bottom: openAbove ? window.innerHeight - bounds.top + 4 : undefined,
        width: bounds.width,
        maxHeight: Math.min(192, availableSpace),
      });
    }

    updateMenuPosition();
    window.addEventListener("resize", updateMenuPosition);
    window.addEventListener("scroll", updateMenuPosition, true);

    return () => {
      window.removeEventListener("resize", updateMenuPosition);
      window.removeEventListener("scroll", updateMenuPosition, true);
    };
  }, [isOpen, filteredRoles.length]);

  return (
    <div>
      <div className="relative">
        <HiSearch className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-gray-500 dark:text-gray-400" />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={`${id}-options`}
          autoComplete="off"
          placeholder="Search roles..."
          value={isOpen ? searchTerm : value}
          onFocus={() => {
            setSearchTerm("");
            setIsOpen(true);
          }}
          onBlur={() => setIsOpen(false)}
          onChange={(event) => {
            setSearchTerm(event.target.value);
            setIsOpen(true);
            onChange("");
          }}
          className="w-full rounded-lg border border-gray-300 bg-gray-50 p-2.5 pr-3 pl-9 text-sm text-gray-900 focus:border-cyan-500 focus:ring-cyan-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400"
        />
      </div>
      {isOpen &&
        menuPosition &&
        typeof document !== "undefined" &&
        createPortal(
          <ul
            id={`${id}-options`}
            role="listbox"
            style={{
              position: "fixed",
              left: menuPosition.left,
              top: menuPosition.top,
              bottom: menuPosition.bottom,
              width: menuPosition.width,
              maxHeight: menuPosition.maxHeight,
            }}
            className="z-[60] overflow-y-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg dark:border-gray-600 dark:bg-gray-700"
          >
            {filteredRoles.length > 0 ? (
              filteredRoles.map((role) => (
                <li
                  key={role.role_id}
                  role="option"
                  aria-selected={value === role.role_name}
                >
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      onChange(role.role_name);
                      setSearchTerm("");
                      setIsOpen(false);
                    }}
                    className="w-full px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-100 dark:text-white dark:hover:bg-gray-600"
                  >
                    {role.role_name}
                  </button>
                </li>
              ))
            ) : (
              <li className="px-3 py-2 text-sm text-gray-500 dark:text-gray-400">
                {availableRoles.length
                  ? "No matching roles"
                  : "No roles available"}
              </li>
            )}
          </ul>,
          document.body,
        )}
    </div>
  );
}

export default function UsersManagement() {
  const { instance, accounts } = useMsal();
  const { sessionEmail } = useSession();
  const activeAccount = instance.getActiveAccount() || accounts[0];
  const username = activeAccount?.username || sessionEmail || undefined;
  const [currentRoleName, setCurrentRoleName] = useState("");
  const [isLoading, setLoading] = useState(true);

  // --- Table Constants --- //
  const [users, setUsers] = useState<User[]>([]);
  const [usersCount, setUsersCount] = useState(0);
  const [sortUsersBy, setSortUsersBy] = useState("username");
  const [sortUsersDir, setSortUsersDir] = useState("ASC");
  const [searchTerm, setSearchTerm] = useState("");

  // --- Modal Constants --- //
  const [openAddUserModal, setOpenAddUserModal] = useState(false);
  const [openEditUserModal, setOpenEditUserModal] = useState(false);
  const [openBlacklistModal, setOpenBlacklistModal] = useState(false);
  const [openDeleteUserModal, setOpenDeleteUserModal] = useState(false);
  const [openManageSuperadminModal, setOpenManageSuperadminModal] =
    useState(false);
  const [openGrantSuperadminModal, setOpenGrantSuperadminModal] =
    useState(false);
  const [managedSuperadminId, setManagedSuperadminId] = useState("");
  const [grantTargetId, setGrantTargetId] = useState("");
  const [successorUserId, setSuccessorUserId] = useState("");
  const [successorSearch, setSuccessorSearch] = useState("");
  const [successorCandidates, setSuccessorCandidates] = useState<
    SuperadminCandidate[]
  >([]);
  const [isLoadingSuccessors, setIsLoadingSuccessors] = useState(false);
  const [superadminManagementMode, setSuperadminManagementMode] = useState<
    "transfer" | "demote"
  >("transfer");
  const [outgoingRole, setOutgoingRole] = useState<"superuser" | "viewer">(
    "viewer",
  );
  const [outgoingAccountAction, setOutgoingAccountAction] = useState<
    "viewer" | "blacklist"
  >("viewer");
  const [transferCountdown, setTransferCountdown] = useState(3);
  const [isManagingSuperadmin, setIsManagingSuperadmin] =
    useState(false);
  const [isGrantingSuperadmin, setIsGrantingSuperadmin] = useState(false);
  const [isCheckingSuperadminLimit, setIsCheckingSuperadminLimit] =
    useState(false);

  // --- Toggle Switch States for Edit Mode --- //
  const [isEditUsernameEnabled, setIsEditUsernameEnabled] = useState(false);

  // --- User Form states --- //
  const [rowID, setRowID] = useState("");
  const [usernameError, setUsernameError] = useState("");
  const [emailError, setEmailError] = useState("");
  const [roles, setRoles] = useState<Roles[]>([]);

  // Add State
  const [inputUsername, setInputUsername] = useState("");
  const [inputEmail, setInputEmail] = useState("");
  const [inputRoleName, setInputRoleName] = useState("viewer");

  // Update State
  const [newUsername, editUsername] = useState("");
  const [newEmail, editEmail] = useState("");
  const [newRoleName, editRoleName] = useState("viewer");

  // Baseline Comparison State
  const [baseUsername, setBaseUsername] = useState("");
  const [baseEmail, setBaseEmail] = useState("");
  const [baseRoleName, setBaseRoleName] = useState("viewer");
  const selectedUser = users.find((item) => item.user_id === rowID);
  const managedSuperadmin = users.find(
    (item) => item.user_id === managedSuperadminId,
  );
  const grantTarget = users.find((item) => item.user_id === grantTargetId);
  const successor = successorCandidates.find(
    (item) => item.user_id === successorUserId,
  );

  // --- Pagination Constants --- //
  const maxRowUser = 10;
  const [currentUserPage, setCurrentUserPage] = useState(1);
  const [pageChangingUsers, setPageChangingUsers] = useState(false);

  // --- Toast Constants --- //
  const [showToast, setShowToast] = useState(false);
  const [toastType, setToastType] = useState("");
  const [toastMessage, setToastMessage] = useState("");
  const [showToastTimer, setShowToastTimer] = useState(false);
  const [progress, setProgress] = useState(0);

  /**************
   *  FUNCTIONS *
   **************/

  /** --- Table Related Functions --- **/
  function handleUserSorting(sortBy: string) {
    const newDir =
      sortBy === sortUsersBy && sortUsersDir === "ASC" ? "DESC" : "ASC";
    setSortUsersBy(sortBy);
    setSortUsersDir(newDir);
    setUsers([]);
    setCurrentUserPage(1);
    getUsers(searchTerm, sortBy, newDir, maxRowUser, 1);
  }

  function onPageChangeUsers(page: number) {
    if (pageChangingUsers) return;

    setPageChangingUsers(true);
    setUsers([]);

    getUsers(searchTerm, sortUsersBy, sortUsersDir, maxRowUser, page);

    setPageChangingUsers(false);
    setCurrentUserPage(page);
  }

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setSearchTerm(value);
    setCurrentUserPage(1);
  };

  const handleClearSearch = () => {
    setSearchTerm("");
    setCurrentUserPage(1);
  };

  /** --- Form Related Functions --- **/
  function loadEditData(row_id: string) {
    setRowID(row_id);
    setOpenEditUserModal(true);

    const selectedUser = users.find((item) => item.user_id === row_id);

    if (selectedUser) {
      // Baseline state
      setBaseUsername(selectedUser.username ?? "");
      setBaseEmail(selectedUser.email ?? "");
      setBaseRoleName(selectedUser.role_name ?? "viewer");

      // Form state
      editUsername(selectedUser.username ?? "");
      editEmail(selectedUser.email ?? "");
      editRoleName(selectedUser.role_name ?? "viewer");
    }

    setIsEditUsernameEnabled(false);
  }

  // --- Toggle Handlers with Auto-Reset --- //
  const handleToggleUsernameEdit = (checked: boolean) => {
    setIsEditUsernameEnabled(checked);
    if (!checked) {
      editUsername(baseUsername); // Reset back to original when toggled off
    }
  };

  // --- Create Handlers --- //
  const handleUsernameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = filterAlphanumericUnderscore(e.target.value);
    setInputUsername(val);
  };

  const handleEmailChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = filterEmail(e.target.value);
    setInputEmail(val);
    if (!val.trim()) {
      setEmailError("Email is required.");
    } else if (!val.toLowerCase().endsWith("@alabang.sti.edu.ph")) {
      setEmailError("Email must end with @alabang.sti.edu.ph");
    } else {
      setEmailError("");
    }
  };

  // --- Update Handlers --- //
  const handleNewUsernameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = filterAlphanumericUnderscore(e.target.value);
    editUsername(val);
  };

  const handleCloseUserModals = () => {
    setRowID("");
    setUsernameError("");
    setEmailError("");
    setOpenAddUserModal(false);
    setOpenEditUserModal(false);
    setOpenBlacklistModal(false);
    setOpenDeleteUserModal(false);

    setIsEditUsernameEnabled(false);

    // reset add
    setInputUsername("");
    setInputEmail("");
    setInputRoleName("viewer");

    // reset update
    editUsername("");
    editEmail("");
    editRoleName("viewer");
  };

  /** --- CRUD Related --- **/
  async function getUserCount(search?: string | null) {
    const response = await fetchUsersCount(search);

    if (response.success) {
      setUsersCount(response.count);
    } else {
      setToastMessage(
        response?.error ?? "[fetchUsersCount]: An unexpected error occurred",
      );
      setToastType("error");
      setShowToast(true);
      setUsersCount(0);
    }
  }

  async function handleUserSubmit() {
    if (!inputRoleName) return;

    if (!inputEmail.trim()) {
      setEmailError("Email is required.");
      return;
    }

    if (!inputEmail.toLowerCase().endsWith("@alabang.sti.edu.ph")) {
      setEmailError("Email must end with @alabang.sti.edu.ph");
      return;
    }

    const response = await createUser(
      username ?? "system",
      inputEmail.trim(),
      inputUsername.trim() || undefined,
      inputRoleName,
    );

    if (response.success) {
      setToastMessage("User added successfully");
      setToastType("success");
      toastTimer();
    } else {
      setToastMessage(
        response?.error ?? "[AddUser]: An unexpected error occurred",
      );
      setToastType("error");
      setShowToast(true);
    }

    handleCloseUserModals();
    getUsers(
      searchTerm,
      sortUsersBy,
      sortUsersDir,
      maxRowUser,
      currentUserPage,
    );
  }

  async function getUsers(
    search: string | null = searchTerm,
    sortby: string = sortUsersBy,
    sortdir: string = sortUsersDir,
    limit: number = maxRowUser,
    page: number = currentUserPage,
  ) {
    setLoading(true);

    const response = await fetchUsers(search, sortby, sortdir, limit, page);

    if (response.success && response.data) {
      setUsers(response.data);
      setLoading(false);
    } else {
      setToastMessage(
        response?.error ?? "[fetchUsers]: An unexpected error occurred",
      );
      setToastType("error");
      setShowToast(true);
      setUsers([]);
      setLoading(false);
    }

    await getUserCount(search);
  }

  async function handleUserUpdate() {
    const response = await updateUser(
      username ?? "system",
      rowID,
      newUsername.trim(),
      newRoleName,
    );

    if (response.success) {
      setToastMessage("User updated successfully");
      setToastType("success");
      setShowToast(true);
      toastTimer();
    } else {
      setToastMessage(
        response?.error ?? "[UpdateUser]: An unexpected error occurred",
      );
      setToastType("error");
      setShowToast(true);
    }

    handleCloseUserModals();
    getUsers(
      searchTerm,
      sortUsersBy,
      sortUsersDir,
      maxRowUser,
      currentUserPage,
    );
  }

  async function handleUserBlacklist() {
    const response = await addToBlacklist(username ?? "system", rowID);

    if (response.success) {
      setToastMessage("User blacklisted successfully");
      setToastType("success");
      toastTimer();
    } else {
      setToastMessage(
        response?.error ?? "[BlacklistUser]: An unexpected error occurred",
      );
      setToastType("error");
      setShowToast(true);
    }

    handleCloseUserModals();
    getUsers(
      searchTerm,
      sortUsersBy,
      sortUsersDir,
      maxRowUser,
      currentUserPage,
    );
  }

  function showSuperadminError(message: string) {
    setToastMessage(message);
    setToastType("error");
    setShowToast(true);
  }

  function openManageSuperadmin(user: User) {
    if (
      currentRoleName !== "superadmin" ||
      normalizeRoleName(user.role_name) !== "superadmin" ||
      user.email.trim().toLowerCase() === username?.trim().toLowerCase() ||
      isManagingSuperadmin
    ) {
      return;
    }

    setManagedSuperadminId(user.user_id);
    setSuccessorUserId("");
    setSuccessorSearch("");
    setSuperadminManagementMode("transfer");
    setOutgoingRole("viewer");
    setOutgoingAccountAction("viewer");
    setTransferCountdown(3);
    setOpenManageSuperadminModal(true);
  }

  async function openGrantSuperadmin(user: User) {
    if (
      currentRoleName !== "superadmin" ||
      normalizeRoleName(user.role_name) === "superadmin" ||
      user.is_blacklisted ||
      user.email.trim().toLowerCase() === username?.trim().toLowerCase() ||
      isCheckingSuperadminLimit
    ) {
      return;
    }

    setGrantTargetId(user.user_id);
    setIsCheckingSuperadminLimit(true);
    try {
      const response = await hasMaxSuperadmins();
      if (!response.success) {
        setGrantTargetId("");
        showSuperadminError(
          response.error ?? "Could not check the Superadmin limit.",
        );
        return;
      }

      if (response.hasMaxSuperadmins) {
        setGrantTargetId("");
        showSuperadminError(
          "The Superadmin limit has been reached. Select another Superadmin in the Superadmin Management column to transfer or demote their access.",
        );
        return;
      }

      setTransferCountdown(3);
      setOpenGrantSuperadminModal(true);
    } catch {
      setGrantTargetId("");
      showSuperadminError(
        "Could not check the Superadmin limit. Please try again.",
      );
    } finally {
      setIsCheckingSuperadminLimit(false);
    }
  }

  function closeSuperadminModals() {
    if (isManagingSuperadmin || isGrantingSuperadmin) return;
    setOpenManageSuperadminModal(false);
    setOpenGrantSuperadminModal(false);
    setManagedSuperadminId("");
    setGrantTargetId("");
    setSuccessorUserId("");
    setSuccessorSearch("");
    setOutgoingRole("viewer");
    setTransferCountdown(3);
  }

  async function handleSuperadminManagement() {
    if (
      !managedSuperadmin ||
      (superadminManagementMode === "transfer" && !successor) ||
      transferCountdown > 0 ||
      isManagingSuperadmin
    ) {
      return;
    }

    setIsManagingSuperadmin(true);
    try {
      const isTransfer = superadminManagementMode === "transfer";
      const response = await manageSuperadminAccount(
        managedSuperadmin.user_id,
        managedSuperadmin.email,
        isTransfer ? successor?.user_id ?? null : null,
        isTransfer ? successor?.email ?? null : null,
        outgoingRole,
        outgoingAccountAction,
      );

      if (response.success) {
        const accountName =
          managedSuperadmin.username || managedSuperadmin.email;
        const outgoingRoleLabel =
          outgoingRole === "superuser" ? "Admin" : "Viewer";
        const successMessage = isTransfer
          ? `Superadmin access transferred from ${accountName} to ${successor?.email}. ${accountName}'s role is now ${outgoingRoleLabel}.${outgoingAccountAction === "blacklist" ? ` ${accountName} was also blacklisted.` : ""}`
          : `${accountName}'s role is now ${outgoingRoleLabel}${outgoingAccountAction === "blacklist" ? " and the account was blacklisted" : ""}.`;
        setToastMessage(successMessage);
        setToastType("success");
        toastTimer();
        setOpenManageSuperadminModal(false);
        setManagedSuperadminId("");
        setSuccessorUserId("");
        void getUsers(
          searchTerm,
          sortUsersBy,
          sortUsersDir,
          maxRowUser,
          currentUserPage,
        );
      } else {
        showSuperadminError(
          response.error ?? "Failed to update Superadmin access.",
        );
      }
    } catch {
      showSuperadminError(
        "Superadmin access could not be updated. Please try again.",
      );
    } finally {
      setIsManagingSuperadmin(false);
    }
  }

  async function handleSuperadminGrant() {
    if (!grantTarget || transferCountdown > 0 || isGrantingSuperadmin) {
      return;
    }

    setIsGrantingSuperadmin(true);
    try {
      const response = await grantSuperadmin(
        grantTarget.user_id,
        grantTarget.email,
      );

      if (response.success) {
        setToastMessage(
          `Superadmin access granted to ${grantTarget.email}. Your role was not changed.`,
        );
        setToastType("success");
        toastTimer();
        setOpenGrantSuperadminModal(false);
        setGrantTargetId("");
        void getUsers(
          searchTerm,
          sortUsersBy,
          sortUsersDir,
          maxRowUser,
          currentUserPage,
        );
      } else {
        showSuperadminError(
          response.error ?? "Failed to grant Superadmin access.",
        );
      }
    } catch {
      showSuperadminError(
        "Superadmin access could not be granted. Please try again.",
      );
    } finally {
      setIsGrantingSuperadmin(false);
    }
  }

  async function handleUserDelete() {
    if (!canDeleteUser(selectedUser)) return;

    const response = await deleteUser(username ?? "system", rowID);

    if (response.success) {
      setToastMessage("User deleted successfully");
      setToastType("success");
      toastTimer();
    } else {
      setToastMessage(
        response?.error ?? "[DeleteUser]: An unexpected error occurred",
      );
      setToastType("error");
      setShowToast(true);
    }

    handleCloseUserModals();
    getUsers(
      searchTerm,
      sortUsersBy,
      sortUsersDir,
      maxRowUser,
      currentUserPage,
    );
  }

  function canEditUser(user: User) {
    const targetRoleName = normalizeRoleName(user.role_name);

    if (targetRoleName === "superadmin") return false;
    if (targetRoleName === "superuser") {
      return currentRoleName === "superadmin" || currentRoleName === "superuser";
    }

    return true;
  }

  function canDeleteUser(user: User | undefined) {
    if (!user) return false;

    const targetRoleName = normalizeRoleName(user.role_name);
    const isSelf =
      user.email.trim().toLowerCase() === username?.trim().toLowerCase();

    if (currentRoleName === "superadmin" && isSelf) return false;
    if (targetRoleName === "superadmin") return false;
    if (targetRoleName === "superuser") {
      return currentRoleName === "superuser" && !isSelf;
    }

    return !(currentRoleName === "superadmin" && isSelf);
  }

  /** --- Toast Related Functions --- **/
  function toastTimer() {
    setShowToastTimer(true);
    setShowToast(true);
    setProgress(0);

    const duration = 5000;
    const intervalTime = 50;
    const step = 100 / (duration / intervalTime);

    const timer = setInterval(() => {
      setProgress((prev) => {
        if (prev + step >= 100) {
          clearInterval(timer);
          closeToast();
          return 100;
        }
        return prev + step;
      });
    }, intervalTime);

    return () => clearInterval(timer);
  }

  function closeToast() {
    setShowToast(false);
    setToastType("");
    setToastMessage("");
    setShowToastTimer(false);
  }

  /** --- UseEffects --- **/
  useEffect(() => {
    async function getCurrentRole() {
      if (!username) {
        setCurrentRoleName("");
        return;
      }

      const response = await fetchUserRole(username);
      setCurrentRoleName(
        response.success && response.data
          ? normalizeRoleName(response.data.role_name)
          : "",
      );
    }

    void getCurrentRole();
  }, [username]);

  useEffect(() => {
    if (
      !openManageSuperadminModal ||
      superadminManagementMode !== "transfer"
    ) {
      setSuccessorCandidates([]);
      return;
    }

    let isCurrentRequest = true;
    setIsLoadingSuccessors(true);
    const searchTimer = setTimeout(() => {
      void fetchSuperadminCandidates(successorSearch)
        .then((response) => {
          if (!isCurrentRequest) return;

          if (response.success) {
            setSuccessorCandidates(response.data ?? []);
          } else {
            setSuccessorCandidates([]);
            setToastMessage(
              response.error ?? "Could not load eligible successor accounts.",
            );
            setToastType("error");
            setShowToast(true);
          }
        })
        .catch(() => {
          if (!isCurrentRequest) return;
          setSuccessorCandidates([]);
          setToastMessage("Could not load eligible successor accounts.");
          setToastType("error");
          setShowToast(true);
        })
        .finally(() => {
          if (isCurrentRequest) setIsLoadingSuccessors(false);
        });
    }, 250);

    return () => {
      isCurrentRequest = false;
      clearTimeout(searchTimer);
    };
  }, [openManageSuperadminModal, successorSearch, superadminManagementMode]);

  useEffect(() => {
    if (
      (!openManageSuperadminModal && !openGrantSuperadminModal) ||
      transferCountdown <= 0
    ) {
      return;
    }

    const countdownTimer = setTimeout(() => {
      setTransferCountdown((remaining) => Math.max(0, remaining - 1));
    }, 1000);

    return () => clearTimeout(countdownTimer);
  }, [openGrantSuperadminModal, openManageSuperadminModal, transferCountdown]);

  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      void getUsers(
        searchTerm,
        sortUsersBy,
        sortUsersDir,
        maxRowUser,
        currentUserPage,
      );
    }, 1500);

    return () => clearTimeout(delayDebounceFn);
  }, [searchTerm]);

  useEffect(() => {
    async function getRoles() {
      const response = await fetchRoles(null, "role_name", "ASC", 0);

      if (response.success && response.data) {
        setRoles(response.data);
      } else {
        setToastMessage(
          response?.error ?? "[fetchRoles]: An unexpected error occurred",
        );
        setToastType("error");
        setShowToast(true);
        setRoles([]);
      }
    }

    void getRoles();
  }, []);

  return (
    <>
      {/* --- Toast --- */}
      {showToast && (
        <div className="fixed right-5 bottom-5 z-50 rounded-lg border border-gray-500/30">
          <Toast>
            <div
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                toastType === "success"
                  ? "bg-green-100 text-green-500 dark:bg-green-800 dark:text-green-200"
                  : toastType === "warning"
                    ? "bg-yellow-100 text-yellow-500 dark:bg-yellow-800 dark:text-yellow-200"
                    : "bg-red-100 text-red-500 dark:bg-red-800 dark:text-red-200"
              }`}
            >
              {toastType === "success" && <HiCheck className="h-5 w-5" />}
              {toastType === "warning" && <HiExclamation className="h-5 w-5" />}
              {toastType === "error" && <HiX className="h-5 w-5" />}
            </div>
            <div className="ml-3 text-sm font-normal">{toastMessage}</div>
            <ToastToggle onDismiss={() => closeToast()} />
          </Toast>
          <Progress
            progress={Math.min(Math.round(progress), 100)}
            size="sm"
            className={`${showToastTimer ? "" : "hidden"} ease-linear`}
          />
        </div>
      )}

      {/* --- Header Section --- */}
      <div className="mb-4 space-y-4">
        <div>
          <h2 className="mb-1 text-lg font-bold">User Management</h2>
          <p className="text-gray-500">
            Manage system users, assigned roles, and account access permissions.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:w-64">
            <TextInput
              id="search-users"
              type="text"
              placeholder="Search email, username, role..."
              value={searchTerm}
              onChange={handleSearchChange}
              icon={HiSearch}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-white"
              >
                <HiX className="h-4 w-4" />
              </button>
            )}
          </div>

          <Button
            className="ml-auto w-full whitespace-nowrap sm:w-auto"
            onClick={() => setOpenAddUserModal(true)}
          >
            <FaPlus className="mr-2" />
            Add User
          </Button>
        </div>
      </div>

      <Card className="overflow-x-auto">
        <Table hoverable>
          <TableHead>
            <TableRow>
              <TableHeadCell onClick={() => handleUserSorting("username")}>
                <div className="flex cursor-pointer text-blue-500 hover:text-blue-700 hover:underline dark:hover:text-blue-300">
                  Username
                  {sortUsersBy === "username" &&
                    (sortUsersDir === "ASC" ? (
                      <FaSortUp className="ml-1" />
                    ) : (
                      <FaSortDown className="ml-1" />
                    ))}
                </div>
              </TableHeadCell>

              <TableHeadCell onClick={() => handleUserSorting("email")}>
                <div className="flex cursor-pointer text-blue-500 hover:text-blue-700 hover:underline dark:hover:text-blue-300">
                  Email
                  {sortUsersBy === "email" &&
                    (sortUsersDir === "ASC" ? (
                      <FaSortUp className="ml-1" />
                    ) : (
                      <FaSortDown className="ml-1" />
                    ))}
                </div>
              </TableHeadCell>

              <TableHeadCell onClick={() => handleUserSorting("role_name")}>
                <div className="flex cursor-pointer text-blue-500 hover:text-blue-700 hover:underline dark:hover:text-blue-300">
                  Role
                  {sortUsersBy === "role_name" &&
                    (sortUsersDir === "ASC" ? (
                      <FaSortUp className="ml-1" />
                    ) : (
                      <FaSortDown className="ml-1" />
                    ))}
                </div>
              </TableHeadCell>

              {currentRoleName === "superadmin" && (
                <TableHeadCell className="whitespace-nowrap">
                  Superadmin Management
                </TableHeadCell>
              )}

              <TableHeadCell>
                <span className="sr-only">Edit</span>
              </TableHeadCell>
            </TableRow>
          </TableHead>
          <TableBody className="divide-y">
            {users.length > 0 ? (
              users.map((item) => (
                <TableRow
                  key={item.user_id}
                  className={`${item.is_blacklisted && "text-red-500"} bg-white dark:border-gray-700 dark:bg-gray-800`}
                >
                  <TableCell className="font-medium whitespace-nowrap">
                    {item.is_blacklisted ? (
                      <Tooltip content={"Blacklisted"}>
                        <span className="flex items-center">
                          <FaUserSlash className="mr-2" />
                          {item.username || "—"}
                        </span>
                      </Tooltip>
                    ) : (
                      item.username || "—"
                    )}
                  </TableCell>
                  <TableCell>{item.email}</TableCell>
                  <TableCell className="capitalize">{item.role_name}</TableCell>
                  {currentRoleName === "superadmin" && (
                    <TableCell className="min-w-40">
                      {normalizeRoleName(item.role_name) === "superadmin" ? (
                        item.email.trim().toLowerCase() ===
                        username?.trim().toLowerCase() ? (
                          <span className="text-sm text-gray-500 dark:text-gray-400">
                            Current account
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={isManagingSuperadmin}
                            onClick={() => openManageSuperadmin(item)}
                            className="text-primary-600 dark:text-primary-500 cursor-pointer text-left font-medium hover:underline disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            Manage Superadmin
                          </button>
                        )
                      ) : !item.is_blacklisted &&
                        item.email.trim().toLowerCase() !==
                          username?.trim().toLowerCase() ? (
                        <button
                          type="button"
                          disabled={isCheckingSuperadminLimit}
                          onClick={() => void openGrantSuperadmin(item)}
                          className="text-primary-600 dark:text-primary-500 cursor-pointer text-left font-medium hover:underline disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {isCheckingSuperadminLimit
                            ? "Checking limit..."
                            : "Grant Superadmin"}
                        </button>
                      ) : null}
                    </TableCell>
                  )}
                  <TableCell>
                    {canEditUser(item) && !item.is_blacklisted && (
                      <button
                        type="button"
                        onClick={() => loadEditData(item.user_id)}
                        className="text-primary-600 dark:text-primary-500 cursor-pointer font-medium hover:underline"
                      >
                        Edit
                      </button>
                    )}
                  </TableCell>
                </TableRow>
              ))
            ) : isLoading ? (
              <TableRow className="bg-white dark:border-gray-700 dark:bg-gray-800">
                <TableCell
                  colSpan={currentRoleName === "superadmin" ? 5 : 4}
                  className="py-6 text-center text-sm text-gray-500 italic dark:text-gray-400"
                >
                  <div className="flex items-center justify-center">
                    <Spinner />
                    <span className="ml-4">fetching data...</span>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              <TableRow className="bg-white dark:border-gray-700 dark:bg-gray-800">
                <TableCell
                  colSpan={currentRoleName === "superadmin" ? 5 : 4}
                  className="py-6 text-center text-sm text-gray-500 italic dark:text-gray-400"
                >
                  {searchTerm
                    ? `No users matching "${searchTerm}" found.`
                    : "No user entries found yet."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </Card>

      {/* Pagination */}
      <TablePaginationFooter
        className="mt-4"
        currentPage={currentUserPage || 1}
        pageSize={maxRowUser}
        totalCount={usersCount}
        onPageChange={onPageChangeUsers}
        isLoading={isLoading}
      />

      {/* --- Add User Modal --- */}
      <Modal show={openAddUserModal} onClose={handleCloseUserModals}>
        <ModalHeader>Add User</ModalHeader>
        <ModalBody>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => e.preventDefault()}
          >
            {/* Email Field */}
            <div>
              <div className="mb-2 block">
                <Label htmlFor="email">Email Address *</Label>
              </div>
              <TextInput
                id="email"
                type="email"
                placeholder="e.g. instructor@alabang.sti.edu.ph"
                value={inputEmail}
                onChange={handleEmailChange}
                color={emailError ? "failure" : "gray"}
                maxLength={100}
              />
              <div className="mt-1 flex items-center justify-between">
                {emailError ? (
                  <HelperText color="failure">{emailError}</HelperText>
                ) : (
                  <span />
                )}
                <span className="text-xs text-gray-400 dark:text-gray-500">
                  {inputEmail.length}/100
                </span>
              </div>
            </div>

            {/* Username Field */}
            <div>
              <div className="mb-2 block">
                <Label htmlFor="username">Username (Optional)</Label>
              </div>
              <TextInput
                id="username"
                placeholder="e.g. jdoe"
                value={inputUsername}
                onChange={handleUsernameChange}
              />
            </div>

            {/* Role Field */}
            <div>
              <div className="mb-2 block">
                <Label htmlFor="role_name">Assigned Role</Label>
              </div>
              <RoleSearchDropdown
                id="role_name"
                roles={roles}
                value={inputRoleName}
                currentRoleName={currentRoleName}
                onChange={setInputRoleName}
              />
            </div>
          </form>
        </ModalBody>
        <ModalFooter>
          <Button
            onClick={handleUserSubmit}
            disabled={
              !inputRoleName ||
              !inputEmail.trim() ||
              !inputEmail.toLowerCase().endsWith("@alabang.sti.edu.ph")
            }
          >
            Save
          </Button>
          <Button color="alternative" onClick={handleCloseUserModals}>
            Cancel
          </Button>
        </ModalFooter>
      </Modal>

      {/* --- Edit User Modal --- */}
      <Modal show={openEditUserModal} onClose={handleCloseUserModals}>
        <ModalHeader>Edit User Account</ModalHeader>
        <ModalBody>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => e.preventDefault()}
          >
            {/* Read-Only Email Display */}
            <div>
              <span className="text-xs font-semibold text-gray-500 uppercase dark:text-gray-400">
                Email Address
              </span>
              <p className="mt-1 text-sm font-medium text-gray-900 dark:text-white">
                {newEmail || "N/A"}
              </p>
            </div>

            {/* Read-Only Username Display */}
            <div>
              <span className="text-xs font-semibold text-gray-500 uppercase dark:text-gray-400">
                Username
              </span>
              <p className="mt-1 text-sm font-medium text-gray-900 dark:text-white">
                {newUsername || "N/A"}
              </p>
            </div>

            {/* Role Field */}
            <div>
              <div className="mb-2 block">
                <Label htmlFor="edit_role_name">Assigned Role</Label>
              </div>
              <RoleSearchDropdown
                id="edit_role_name"
                roles={roles}
                value={newRoleName}
                currentRoleName={currentRoleName}
                onChange={editRoleName}
              />
            </div>
          </form>
        </ModalBody>
        <ModalFooter className="flex w-full justify-between">
          <div className="flex gap-3">
            <Button
              onClick={handleUserUpdate}
              disabled={!newRoleName || baseRoleName === newRoleName}
            >
              Save
            </Button>
            <Button color="alternative" onClick={handleCloseUserModals}>
              Cancel
            </Button>
          </div>

          <div className="flex gap-2">
            {/* Blacklist Button (FaUserSlash) */}
            <Tooltip content="Blacklist User">
              <Button
                color="yellow"
                onClick={() => setOpenBlacklistModal(true)}
              >
                <FaUserSlash className="h-4 w-4" />
              </Button>
            </Tooltip>

            {/* Delete Button (HiTrash) */}
            <Tooltip
              content={
                canDeleteUser(selectedUser)
                  ? "Delete User"
                  : "You cannot delete this user"
              }
            >
              <Button
                color="red"
                disabled={!canDeleteUser(selectedUser)}
                onClick={() => {
                  if (canDeleteUser(selectedUser)) {
                    setOpenDeleteUserModal(true);
                  }
                }}
              >
                <HiTrash className="h-4 w-4" />
              </Button>
            </Tooltip>
          </div>
        </ModalFooter>
      </Modal>

      {/* --- Blacklist Modal --- */}
      <Modal
        show={openBlacklistModal}
        size="md"
        onClose={() => setOpenBlacklistModal(false)}
        popup
      >
        <ModalHeader />
        <ModalBody>
          <div className="text-center">
            <FaUserSlash className="mx-auto mb-4 h-14 w-14 text-yellow-500 dark:text-yellow-400" />
            <h3 className="mb-5 text-lg font-normal text-gray-500 dark:text-gray-400">
              Are you sure you want to blacklist this user?
            </h3>
            <div className="flex justify-center gap-4">
              <Button color="yellow" onClick={handleUserBlacklist}>
                Yes, I&#39;m sure
              </Button>
              <Button
                color="alternative"
                onClick={() => setOpenBlacklistModal(false)}
              >
                No, cancel
              </Button>
            </div>
          </div>
        </ModalBody>
      </Modal>

      {/* --- Delete Confirmation Modal --- */}
      <Modal
        show={openDeleteUserModal}
        size="md"
        onClose={() => setOpenDeleteUserModal(false)}
        popup
      >
        <ModalHeader />
        <ModalBody className="max-h-[70vh] overflow-y-auto">
          <div className="text-center">
            <HiTrash className="mx-auto mb-4 h-14 w-14 text-red-500 dark:text-red-400" />
            <h3 className="mx-auto mb-5 max-w-prose break-words text-sm leading-6 font-normal text-gray-700 dark:text-gray-300 sm:text-base [overflow-wrap:anywhere]">
              Permanently delete this user account?
            </h3>
            <DeleteConfirmationDetails
              items={[
                { label: "Username", value: selectedUser?.username },
                { label: "Email", value: selectedUser?.email },
                { label: "Assigned role", value: selectedUser?.role_name },
                { label: "User ID", value: selectedUser?.user_id || rowID },
              ]}
            />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-center">
              <DeleteConfirmationButton
                isOpen={openDeleteUserModal}
                onConfirm={handleUserDelete}
                disabled={!canDeleteUser(selectedUser)}
                className="w-full sm:w-auto"
              >
                Yes, I&#39;m sure
              </DeleteConfirmationButton>
              <Button
                className="w-full sm:w-auto"
                color="alternative"
                onClick={() => setOpenDeleteUserModal(false)}
              >
                No, cancel
              </Button>
            </div>
          </div>
        </ModalBody>
      </Modal>

      {/* --- Superadmin Management Modal --- */}
      <Modal
        show={openManageSuperadminModal}
        size="lg"
        onClose={closeSuperadminModals}
      >
        <ModalHeader className="px-4 py-4 sm:p-5">
          Manage Superadmin Account
        </ModalHeader>
        <ModalBody className="min-h-0 max-h-[calc(90dvh-11rem)] overflow-y-auto p-4 sm:max-h-[calc(90dvh-12rem)] sm:p-6">
          <div className="space-y-4">
            <div
              role="alert"
              className="flex gap-3 rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-200"
            >
              <HiExclamation className="mt-0.5 h-5 w-5 shrink-0" />
              <p>
                This changes another Superadmin account. The selected account
                can be managed even if its owner is unavailable to sign in.
                Review the account and action before confirming.
              </p>
            </div>

            <section className="min-w-0 rounded-lg border border-gray-200 p-4 dark:border-gray-700">
              <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">
                Selected Superadmin
              </h3>
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Name
                  </dt>
                  <dd className="break-words font-medium text-gray-900 dark:text-white">
                    {managedSuperadmin?.username ||
                      managedSuperadmin?.email.split("@")[0] ||
                      "—"}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Email
                  </dt>
                  <dd className="break-words font-medium text-gray-900 dark:text-white">
                    {managedSuperadmin?.email || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Current role
                  </dt>
                  <dd className="capitalize font-medium text-gray-900 dark:text-white">
                    {managedSuperadmin?.role_name || "—"}
                  </dd>
                </div>
              </dl>
              {managedSuperadmin?.is_blacklisted && (
                <p className="mt-3 text-sm font-medium text-red-600 dark:text-red-400">
                  This account is currently blacklisted.
                </p>
              )}
            </section>

            <fieldset className="space-y-3">
              <legend className="mb-2 text-sm font-semibold text-gray-900 dark:text-white">
                Choose an action
              </legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${
                    superadminManagementMode === "transfer"
                      ? "border-cyan-500 bg-cyan-50 dark:border-cyan-500 dark:bg-cyan-900/20"
                      : "border-gray-200 dark:border-gray-700"
                  }`}
                >
                  <input
                    type="radio"
                    name="superadmin-management-mode"
                    value="transfer"
                    checked={superadminManagementMode === "transfer"}
                    onChange={() => {
                      setSuperadminManagementMode("transfer");
                      setTransferCountdown(3);
                    }}
                    className="mt-1"
                  />
                  <span>
                    <span className="block text-sm font-medium text-gray-900 dark:text-white">
                      Transfer this Superadmin role
                    </span>
                    <span className="mt-1 block text-sm text-gray-600 dark:text-gray-300">
                      Promote an eligible user and choose the role for this
                      account.
                    </span>
                  </span>
                </label>
                <label
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${
                    superadminManagementMode === "demote"
                      ? "border-cyan-500 bg-cyan-50 dark:border-cyan-500 dark:bg-cyan-900/20"
                      : "border-gray-200 dark:border-gray-700"
                  }`}
                >
                  <input
                    type="radio"
                    name="superadmin-management-mode"
                    value="demote"
                    checked={superadminManagementMode === "demote"}
                    onChange={() => {
                      setSuperadminManagementMode("demote");
                      setSuccessorUserId("");
                      setTransferCountdown(3);
                    }}
                    className="mt-1"
                  />
                  <span>
                    <span className="block text-sm font-medium text-gray-900 dark:text-white">
                      Demote this Superadmin
                    </span>
                    <span className="mt-1 block text-sm text-gray-600 dark:text-gray-300">
                      Remove Superadmin access and choose the resulting role.
                    </span>
                  </span>
                </label>
              </div>
            </fieldset>

            {superadminManagementMode === "transfer" && (
              <div className="space-y-3">
                <div>
                  <Label htmlFor="successor-search">
                    Search eligible successor accounts
                  </Label>
                  <TextInput
                    id="successor-search"
                    type="search"
                    icon={HiSearch}
                    placeholder="Search name, email, or role..."
                    value={successorSearch}
                    onChange={(event) => {
                      setSuccessorSearch(event.target.value);
                      setSuccessorUserId("");
                      setTransferCountdown(3);
                    }}
                  />
                </div>
                <div
                  role="listbox"
                  aria-label="Eligible successor accounts"
                  aria-busy={isLoadingSuccessors}
                  className="max-h-56 overflow-y-auto rounded-lg border border-gray-200 dark:border-gray-700"
                >
                  {isLoadingSuccessors ? (
                    <div className="flex items-center justify-center gap-2 p-4 text-sm text-gray-500 dark:text-gray-400">
                      <Spinner size="sm" />
                      Searching eligible accounts...
                    </div>
                  ) : successorCandidates.length > 0 ? (
                    <ul className="divide-y divide-gray-200 dark:divide-gray-700">
                      {successorCandidates.map((candidate) => {
                        const isSelected =
                          successorUserId === candidate.user_id;

                        return (
                          <li key={candidate.user_id}>
                            <button
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              onClick={() => {
                                if (successorUserId !== candidate.user_id) {
                                  setSuccessorUserId(candidate.user_id);
                                  setTransferCountdown(3);
                                }
                              }}
                              className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors ${
                                isSelected
                                  ? "bg-cyan-50 dark:bg-cyan-900/30"
                                  : "bg-white hover:bg-gray-50 dark:bg-gray-800 dark:hover:bg-gray-700"
                              }`}
                            >
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-medium text-gray-900 dark:text-white">
                                  {candidate.username ||
                                    candidate.email.split("@")[0]}
                                </span>
                                <span className="block break-all text-xs text-gray-500 dark:text-gray-400">
                                  {candidate.email}
                                </span>
                              </span>
                              <span className="flex shrink-0 items-center gap-2">
                                <span className="rounded-full bg-gray-100 px-2 py-1 text-xs capitalize text-gray-700 dark:bg-gray-700 dark:text-gray-200">
                                  {candidate.role_name || "No role"}
                                </span>
                                {isSelected && (
                                  <HiCheck
                                    aria-hidden="true"
                                    className="h-4 w-4 text-cyan-700 dark:text-cyan-300"
                                  />
                                )}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="p-4 text-sm text-gray-500 dark:text-gray-400">
                      No eligible accounts found. Try another search or choose
                      demotion.
                    </p>
                  )}
                </div>
                {successor && (
                  <div className="rounded-lg bg-cyan-50 p-3 text-sm text-cyan-900 dark:bg-cyan-900/20 dark:text-cyan-100">
                    Successor: {successor.username || successor.email} ·{" "}
                    {successor.email} · Current role: {successor.role_name || "No role"}
                  </div>
                )}
              </div>
            )}

            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-gray-900 dark:text-white">
                Role after Superadmin access is removed
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {([
                  {
                    value: "viewer",
                    label: "Viewer",
                    description: "Basic access (recommended).",
                  },
                  {
                    value: "superuser",
                    label: "Admin",
                    description: "Retains Admin access to user management.",
                  },
                ] as const).map((role) => (
                  <label
                    key={role.value}
                    className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 ${
                      outgoingRole === role.value
                        ? "border-cyan-500 bg-cyan-50 dark:border-cyan-500 dark:bg-cyan-900/20"
                        : "border-gray-200 dark:border-gray-700"
                    }`}
                  >
                    <input
                      type="radio"
                      name="superadmin-outgoing-role"
                      value={role.value}
                      checked={outgoingRole === role.value}
                      onChange={() => {
                        setOutgoingRole(role.value);
                        setTransferCountdown(3);
                      }}
                      className="mt-1"
                    />
                    <span>
                      <span className="block text-sm font-medium text-gray-900 dark:text-white">
                        {role.label}
                      </span>
                      <span className="mt-0.5 block text-xs text-gray-600 dark:text-gray-300">
                        {role.description}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="rounded-lg border border-gray-200 p-4 dark:border-gray-700">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                    Blacklist the selected account
                  </h3>
                  <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
                    {outgoingAccountAction === "blacklist"
                      ? `The selected account will be assigned ${outgoingRole === "superuser" ? "Admin" : "Viewer"} and blacklisted.`
                      : `Off by default. The account will be assigned ${outgoingRole === "superuser" ? "Admin" : "Viewer"} and remain active.`}
                  </p>
                </div>
                <ToggleSwitch
                  checked={outgoingAccountAction === "blacklist"}
                  label="Blacklist selected account"
                  onChange={(checked) => {
                    setOutgoingAccountAction(checked ? "blacklist" : "viewer");
                    setTransferCountdown(3);
                  }}
                />
              </div>
            </div>

            <p
              aria-live="polite"
              className="text-center text-sm text-gray-600 dark:text-gray-300"
            >
              {transferCountdown > 0
                ? `Review the details. Confirmation will be available in ${transferCountdown} second${transferCountdown === 1 ? "" : "s"}.`
                : "Review complete. You may now confirm this change."}
            </p>
          </div>
        </ModalBody>
        <ModalFooter className="flex flex-col-reverse items-stretch gap-2 p-4 sm:flex-row sm:items-center sm:justify-end sm:p-6">
          <Button
            className="w-full sm:w-auto"
            color="alternative"
            disabled={isManagingSuperadmin}
            onClick={closeSuperadminModals}
          >
            Cancel
          </Button>
          <Button
            className="w-full !bg-red-700 !text-white hover:!bg-red-800 focus:ring-4 focus:ring-red-300 disabled:!bg-gray-500 disabled:!text-white disabled:opacity-100 sm:w-auto"
            color="failure"
            disabled={
              !managedSuperadmin ||
              (superadminManagementMode === "transfer" && !successor) ||
              transferCountdown > 0 ||
              isManagingSuperadmin
            }
            onClick={handleSuperadminManagement}
          >
            {isManagingSuperadmin ? (
              <span className="flex items-center gap-2">
                <Spinner size="sm" /> Updating...
              </span>
            ) : transferCountdown > 0 ? (
              `Wait ${transferCountdown}s`
            ) : superadminManagementMode === "transfer" ? (
              "Confirm transfer"
            ) : outgoingAccountAction === "blacklist" ? (
              "Confirm demotion and blacklist"
            ) : (
              "Confirm demotion"
            )}
          </Button>
        </ModalFooter>
      </Modal>

      {/* --- Grant Superadmin Modal --- */}
      <Modal
        show={openGrantSuperadminModal}
        size="lg"
        onClose={closeSuperadminModals}
      >
        <ModalHeader>Grant Superadmin Access</ModalHeader>
        <ModalBody className="max-h-[75vh] overflow-y-auto">
          <div className="space-y-5">
            <div
              role="alert"
              className="flex gap-3 rounded-lg border border-yellow-300 bg-yellow-50 p-4 text-sm text-yellow-900 dark:border-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-200"
            >
              <HiExclamation className="mt-0.5 h-5 w-5 shrink-0" />
              <p>
                Are you sure you want to grant this account Superadmin access?
                Your own role will remain unchanged. Review the account details
                before confirming.
              </p>
            </div>

            <section className="min-w-0 rounded-lg border border-gray-200 p-4 dark:border-gray-700">
              <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-white">
                New Superadmin
              </h3>
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Name
                  </dt>
                  <dd className="break-words font-medium text-gray-900 dark:text-white">
                    {grantTarget?.username ||
                      grantTarget?.email.split("@")[0] ||
                      "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Email
                  </dt>
                  <dd className="break-all font-medium text-gray-900 dark:text-white">
                    {grantTarget?.email || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">
                    Current role
                  </dt>
                  <dd className="capitalize font-medium text-gray-900 dark:text-white">
                    {grantTarget?.role_name || "—"}
                  </dd>
                </div>
              </dl>
            </section>

            <p
              aria-live="polite"
              className="text-center text-sm text-gray-600 dark:text-gray-300"
            >
              {transferCountdown > 0
                ? `Review the details. Confirmation will be available in ${transferCountdown} second${transferCountdown === 1 ? "" : "s"}.`
                : "Review complete. You may now confirm the grant."}
            </p>
          </div>
        </ModalBody>
        <ModalFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            className="w-full sm:w-auto"
            color="alternative"
            disabled={isGrantingSuperadmin}
            onClick={closeSuperadminModals}
          >
            Cancel
          </Button>
          <Button
            className="w-full sm:w-auto"
            color="failure"
            disabled={
              !grantTarget || transferCountdown > 0 || isGrantingSuperadmin
            }
            onClick={handleSuperadminGrant}
          >
            {isGrantingSuperadmin ? (
              <span className="flex items-center gap-2">
                <Spinner size="sm" /> Granting...
              </span>
            ) : transferCountdown > 0 ? (
              `Wait ${transferCountdown}s`
            ) : (
              "Yes, grant Superadmin"
            )}
          </Button>
        </ModalFooter>
      </Modal>
    </>
  );
}
