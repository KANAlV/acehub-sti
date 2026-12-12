"use client";

import React, { useState, useRef, useEffect } from "react";
import { fetchUserRole } from "@/app/actions/user";
import { fetchProgramHeadDepartments } from "@/app/actions/system";
import { useSession } from "@/app/providers";
import { Spinner } from "flowbite-react";
import {
    HiBookOpen,
    HiUserGroup,
    HiAcademicCap,
    HiCalendar,
    HiCog,
    HiShieldCheck,
    HiSearch,
    HiChevronRight,
    HiOutlineDesktopComputer,
    HiChartPie,
    HiCollection,
    HiOfficeBuilding,
    HiClipboardList,
    HiBookmark,
    HiX,
    HiDocumentReport,
    HiFolderOpen,
} from "react-icons/hi";

interface DetailedStep {
    stepNumber: number;
    title: string;
    description: string;
    details: string[];
    phase?: string;
    requiredPermissions?: (keyof UserPermissions)[];
}

interface SubTabGuide {
    tabId: string;
    tabName: string;
    summary: string;
    steps: DetailedStep[];
    requiredPermissions?: (keyof UserPermissions)[];
}

interface ModuleGuide {
    id: string;
    title: string;
    route: string;
    icon: React.ElementType;
    description: string;
    roles: string[];
    features: string[];
    tabs?: SubTabGuide[];
    steps?: DetailedStep[];
}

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

export default function HelpPage() {
    const [activeModuleId, setActiveModuleId] = useState<string>("");
    const [activeSubTabId, setActiveSubTabId] = useState<string>("");
    const [searchQuery, setSearchQuery] = useState<string>("");
    const [debouncedSearch, setDebouncedSearch] = useState<string>("");
    const contentScrollRef = useRef<HTMLDivElement>(null);
    const { sessionEmail, sessionLoaded, isSuperadmin } = useSession();
    const [permissions, setPermissions] = useState<UserPermissions | null>(null);
    const [roleName, setRoleName] = useState<string>("");
    const [isProgramHead, setIsProgramHead] = useState(false);
    const [isLoading, setLoading] = useState(true);

    useEffect(() => {
        if (!sessionLoaded) return;
        let isCurrent = true;

        async function fetchRole() {
            setLoading(true);
            try {
                const [res, programHeadResult] = await Promise.all([
                    fetchUserRole(""),
                    sessionEmail && !isSuperadmin
                        ? fetchProgramHeadDepartments(sessionEmail)
                        : Promise.resolve({ success: false, data: [] as string[] }),
                ]);
                if (!isCurrent) return;

                if (res.success && res.data) {
                    const perms = {
                        booking: Boolean(res.data.booking),
                        personal_schedule: Boolean(res.data.personal_schedule),
                        academic_qualification: Boolean(res.data.academic_qualification),
                        schedules: Boolean(res.data.schedules),
                        courses: Boolean(res.data.courses),
                        rooms: Boolean(res.data.rooms),
                        subjects: Boolean(res.data.subjects),
                        teachers: Boolean(res.data.teachers),
                        maq: Boolean(res.data.maq),
                        fcce: Boolean(res.data.fcce),
                        help: Boolean(res.data.help),
                        config: Boolean(res.data.config),
                        superuser: Boolean(res.data.superuser),
                    };
                    setPermissions(perms);
                    const rawRole = (res.data as { role_name?: string }).role_name ?? "";
                    const hasProgramHeadAccess = Boolean(
                        programHeadResult.success && programHeadResult.data.length > 0
                    );
                    setIsProgramHead(hasProgramHeadAccess);
                    setRoleName(rawRole);
                    setActiveModuleId(
                        getDefaultModuleForRole(perms, rawRole, hasProgramHeadAccess)
                    );
                } else {
                    setPermissions(null);
                    setIsProgramHead(false);
                }
            } catch (error) {
                console.error("Failed to load Help permissions:", error);
            } finally {
                if (isCurrent) setLoading(false);
            }
        }
        void fetchRole();

        return () => {
            isCurrent = false;
        };
    }, [isSuperadmin, sessionEmail, sessionLoaded]);

    useEffect(() => {
        const handler = setTimeout(() => {
            setDebouncedSearch(searchQuery);
        }, 1500);
        return () => clearTimeout(handler);
    }, [searchQuery]);

    // Map each permission key to the module IDs that require it
    const permissionToModules: Record<keyof UserPermissions, string[]> = {
        booking: ["room_scheduling"],
        personal_schedule: ["personal_info"],
        academic_qualification: [],
        schedules: ["schedules"],
        courses: ["courses"],
        rooms: ["rooms"],
        subjects: ["subjects"],
        teachers: ["teachers"],
        maq: [],
        fcce: [],
        help: [],
        config: ["configurations"],
        superuser: ["configurations"],
    };

    // Determine which modules the current user can access based on permissions
    function getAccessibleModuleIds(
        perms: UserPermissions,
        rawRole: string,
        hasProgramHeadAccess: boolean,
    ): string[] {
        const accessible = new Set<string>(["dashboard"]);
        const roleLower = rawRole.trim().toLowerCase();
        const isAssignmentAdmin =
            perms.superuser || roleLower === "superuser" || roleLower === "superadmin";
        const setupPermissions: (keyof UserPermissions)[] = [
            "config",
            "rooms",
            "courses",
            "maq",
            "subjects",
            "teachers",
            "academic_qualification",
            "fcce",
            "schedules",
        ];

        if (
            roleLower === "academic head" &&
            setupPermissions.every((permission) => perms[permission])
        ) {
            accessible.add("getting_started");
        }

        // Map permissions to modules
        for (const [perm, moduleIds] of Object.entries(permissionToModules)) {
            if (perms[perm as keyof UserPermissions]) {
                moduleIds.forEach((id) => accessible.add(id));
            }
        }

        if (roleLower === "academic head" && perms.maq) accessible.add("maq");
        if (roleLower === "academic head" && perms.fcce) accessible.add("fcce");
        if (perms.schedules || isAssignmentAdmin) {
            accessible.add("assignment_periods");
        }
        if (perms.schedules || hasProgramHeadAccess || isAssignmentAdmin) {
            accessible.add("teacher_assignment");
        }
        if (roleLower === "superadmin") accessible.add("superadmin_account");

        return [...accessible];
    }

    // Get the default module for a role based on permissions
    function getDefaultModuleForRole(
        perms: UserPermissions,
        rawRole: string,
        hasProgramHeadAccess: boolean,
    ): string {
        const accessible = getAccessibleModuleIds(perms, rawRole, hasProgramHeadAccess);
        const roleLower = rawRole.toLowerCase();

        // Academic Head — start with the full setup guide when available
        if (
            (roleLower.includes("academic") || roleLower.includes("super")) &&
            accessible.includes("getting_started")
        ) {
            return "getting_started";
        }
        if (isSuperadmin && accessible.includes("superadmin_account")) {
            return "superadmin_account";
        }
        if (hasProgramHeadAccess && accessible.includes("teacher_assignment")) {
            return "teacher_assignment";
        }
        // Teacher with personal_schedule — start with their personal schedule
        if (perms.personal_schedule && accessible.includes("personal_info")) {
            return "personal_info";
        }
        // School Registrar — start with Courses
        if (roleLower.includes("registrar") && perms.courses) {
            return "courses";
        }
        // Academic Assistant — start with Room Scheduling if available
        if (roleLower.includes("assistant") && perms.booking) {
            return "room_scheduling";
        }

        if (accessible.includes("configurations")) return "configurations";
        return accessible.find((moduleId) => moduleId !== "dashboard") ?? "dashboard";
    }

    function getRoleDescription(accessibleModuleTitles: string[]): string {
        if (accessibleModuleTitles.length === 0) {
            return "No module guides are available for your current role permissions.";
        }

        return `This guide shows only the modules available to your role: ${accessibleModuleTitles.join(", ")}.`;
    }

    const modules: ModuleGuide[] = [
        {
            id: "getting_started",
            title: "Getting Started — First-Time Setup",
            route: "/configurations",
            icon: HiCog,
            description:
                "Follow these phases in order: configure the system and enter required data, edit and validate what you entered, check readiness, generate a schedule, then review and publish it.",
            roles: ["Academic Head"],
            features: [
                "Phase 1: Configure system settings and enter room, course, subject, and teacher data in order",
                "Each step links to its corresponding module guide for detailed instructions",
                "Separate data review and correction phase before schedule generation",
                "Readiness checklist, schedule generation, and after-schedule review steps",
            ],
            steps: [
                {
                    stepNumber: 1,
                    phase: "PHASE 1 — CONFIGURATION & REQUIRED DATA",
                    title: "Step 1 — Configurations: Set System-Wide Rules",
                    description:
                        "Before adding any rooms, courses, or teachers, configure the foundational rules that govern how the scheduler works.",
                    details: [
                        "Navigate to Configurations from the sidebar — this is the first and most important setup step.",
                        "Class Settings: Set 'Max Students per Section' (1–50). This determines how many sections the scheduler creates when splitting program cohorts.",
                        "Faculty Load: Define maximum teaching units for each employment type — Full-Time (FT), Part-Time Full Load (PTFL), and Part-Time (PT). These limits control how many units the scheduler can assign to each teacher. Note: FT = Full-Time, PTFL = Part-Time Full Load, PT = Part-Time.",
                        "Prep Limits: Set the maximum number of unique subjects each employment type can teach (1–10). This prevents overloading teachers with too many different courses.",
                        "Overloading Parameters: Set the maximum units above the load limit (0–10) that a teacher can be overloaded. This gives the scheduler flexibility when teacher pool is limited.",
                        "Break Periods: Add lunch breaks, assembly times, or other recurring unavailable time slots by day of the week. The scheduler will avoid placing classes during these windows.",
                        "Departments: Register all academic departments (e.g., CS Dept., Business Dept.) so teachers can be assigned to the correct division.",
                        "Room Types: Define facility classifications (e.g., Lecture Room, Computer Lab, Multimedia Lab). These types determine which rooms can host which subjects — lab subjects require matching lab room types.",
                        "After completing these settings, proceed to Step 2. Without proper configurations, the remaining steps will not work correctly.",
                    ],
                },
                {
                    stepNumber: 2,
                    phase: "PHASE 1 — CONFIGURATION & REQUIRED DATA",
                    title: "Step 2 — Rooms: Register Classrooms & Laboratories",
                    description:
                        "Add all physical classrooms and laboratories that the scheduler can assign classes to.",
                    details: [
                        "Navigate to Rooms from the sidebar.",
                        "Click '+ Add Room' to register each classroom or laboratory.",
                        "Enter the Room Name (e.g., 'Lab 301', 'Room A-101'), select the Room Type from the dropdown (the types you configured in Step 1), and select the Floor Level (Floor 1–10).",
                        "Floor level matters for transit-aware scheduling — rooms on the same floor are preferred for back-to-back classes to minimize teacher travel time.",
                        "Add all available rooms before proceeding. The scheduler needs a complete pool of rooms to work with.",
                        "You can also bulk-import rooms via Excel if you have a large facility inventory.",
                        "Tip: Ensure your lab room types match the lab requirements you will define in your Subjects (Step 4). A 'Computer Lab' subject needs a room with the 'Computer Lab' type.",
                    ],
                },
                {
                    stepNumber: 3,
                    phase: "PHASE 1 — CONFIGURATION & REQUIRED DATA",
                    title: "Step 3 — Courses: Define Programs & Student Counts",
                    description:
                        "Register all academic programs (SHS strands and Tertiary degree programs) and input student enrollment counts.",
                    details: [
                        "Navigate to Courses from the sidebar. There are two sub-modules: SHS Courses and Tertiary Courses.",
                        "SHS Courses: Add each Senior High School strand (e.g., STEM, ABM, HUMSS) with student counts for Grade 11 and Grade 12. The scheduler uses these counts along with your Max Students per Section setting to determine how many sections to create.",
                        "Tertiary Courses: Add each tertiary degree program (e.g., BSIT, BSCS, BSHM) with student counts for 1st Year through 4th Year.",
                        "Student counts are critical — the scheduler divides total students by Max Students per Section to calculate the number of sections. Inaccurate counts will result in too few or too many sections.",
                        "After adding all programs and verifying student counts, proceed to Step 4.",
                    ],
                },
                {
                    stepNumber: 4,
                    phase: "PHASE 1 — CONFIGURATION & REQUIRED DATA",
                    title: "Step 4 — MAQ (Matrix of Academic Qualification): Define Academic Qualifications",
                    description:
                        "Create the master list of Academic Qualification (AQ) codes that will be used to match teachers to subjects.",
                    details: [
                        "Navigate to MAQ (Matrix of Academic Qualification) from the sidebar.",
                        "Switch to the 'Matrix of Academic Qualification' tab.",
                        "Click '+ Add Qualification' to register each AQ (Academic Qualification) code (e.g., BSCS, BSIT, MIT, BA English). These are the degree or certification codes that qualify teachers to teach specific subjects.",
                        "Add all AQ codes that your faculty hold or may hold. You can also organize related AQs into MAQ (Matrix of Academic Qualification) Clusters for easier auditing.",
                        "Why this comes before Subjects: Each subject will require one or more AQ codes. The scheduler only assigns teachers who hold the required AQ for a subject. Define your AQs first so they are available when you configure subjects.",
                        "After adding all AQ codes, proceed to Step 5.",
                    ],
                },
                {
                    stepNumber: 5,
                    phase: "PHASE 1 — CONFIGURATION & REQUIRED DATA",
                    title: "Step 5 — Subjects: Add Curriculum & Link AQ (Academic Qualification) Requirements",
                    description:
                        "Register all courses offered by your institution and specify which academic qualifications are required to teach each one.",
                    details: [
                        "Navigate to Subjects from the sidebar.",
                        "In the 'Subject Management' tab, add each subject with its Course Code, Course Name, Program, Year/Term, Lecture Units, and Lab Units.",
                        "If a subject has laboratory components, specify Lab Units and select the required Lab Type (must match a Room Type from Step 1).",
                        "You can bulk-import subjects via Excel template if you have a large curriculum catalog — download the template, fill in the columns, and upload.",
                        "Switch to the 'Subject AQ' tab and assign the required Academic Qualification (AQ) codes to each subject. For example, 'Object-Oriented Programming' might require BSCS or BSIT AQ.",
                        "This is critical: without AQ requirements assigned, the scheduler cannot determine which teachers are qualified for which subjects.",
                        "You can also export the subject catalog to Excel for backup or review.",
                        "After completing all subjects and their AQ mappings, proceed to Step 6.",
                    ],
                },
                {
                    stepNumber: 6,
                    phase: "PHASE 1 — CONFIGURATION & REQUIRED DATA",
                    title: "Step 6 — Teachers: Register Faculty & Assign Qualifications",
                    description:
                        "Add all faculty members, assign their academic qualifications, and manage FCCE (Faculty Competency Certification Exam) records.",
                    details: [
                        "Navigate to Teachers from the sidebar.",
                        "In the Faculty Directory, click '+ Add Teacher' to register each faculty member with their PSCS (Personal Standard Classification System) ID, full name, email, department, and employment type (FT, PTFL, PT, or Proby).",
                        "You can bulk-import teachers via Excel template — download the template, fill in the columns, and upload.",
                        "Teacher AQ: Click on each teacher to open their AQ (Academic Qualification) Inspector Panel, then click '+ Add AQ' to assign their academic qualifications (the AQ codes you created in Step 4). Set the status to Approved for verified credentials.",
                        "The scheduler uses these AQ assignments to determine which teachers can teach which subjects. A teacher without any AQ assigned will not be considered for subject assignments.",
                        "FCCE: Manage Faculty Competency Certification Exam records. Create terms, add exam records, and track teacher results.",
                        "After all teachers are registered with their AQs, your system is ready for the next phase.",
                    ],
                },
                {
                    stepNumber: 7,
                    phase: "PHASE 1 — CONFIGURATION & REQUIRED DATA",
                    title: "Step 7 — Optional: Create an Assignment Period and Pre-assign Teachers",
                    description:
                        "Set the academic period and, when needed, assign specific teachers to subjects before generating the schedule.",
                    details: [
                        "Open Assignment Periods, create a period for the right school year and terms, and select the curricula and year levels it should include.",
                        "Set the period as active, then open it to go to Teachers assignment.",
                        "If a teacher must be assigned to a specific subject, select that teacher and subject in the assignment workspace and review the qualification and workload checks before saving.",
                        "This step is optional. If you do not make pre-assignments, schedule generation can match teachers using the saved qualifications, preferences, and workload settings.",
                    ],
                },
                {
                    stepNumber: 8,
                    phase: "PHASE 2 — EDIT & VALIDATE ENTERED DATA",
                    title: "Step 8 — Review and Correct Your Entries",
                    description:
                        "Check the saved settings and records before scheduling. Return to the relevant module to correct missing or incorrect information.",
                    details: [
                        "Configurations: Confirm maximum students per section, teacher load and preparation limits, allowed overload, break periods, departments, and room types.",
                        "Rooms and Courses: Check that rooms have the right type and floor, and verify student counts for every program, grade, and year level.",
                        "MAQ and Subjects: Confirm the required Academic Qualification (AQ) codes exist, subject codes and terms are correct, lecture and lab units are accurate, and each subject has the right AQ and lab-room requirements.",
                        "Teachers: Check each teacher's department and employment type, and make sure the required qualifications are attached with an Approved status.",
                        "Pre-assignments: If used, confirm each teacher, subject, and section combination is correct and saved.",
                        "If you used Excel import, review the import results and fix any rejected or incomplete rows in the related module. Use each module's guide for its edit steps.",
                    ],
                },
                {
                    stepNumber: 9,
                    phase: "PHASE 3 — BEFORE SCHEDULE GENERATION",
                    title: "Step 9 — Complete the Readiness Check",
                    description:
                        "Use this final checklist to make sure the required configuration and data are ready.",
                    details: [
                        "✓ Configurations: Max students per section, faculty load limits, prep limits, overload parameters, break periods, departments, and room types are all set.",
                        "✓ Rooms: At least one room of each required type is registered with a floor level.",
                        "✓ Courses: All SHS strands and/or Tertiary programs are registered with accurate student counts.",
                        "✓ MAQ (Matrix of Academic Qualification): All Academic Qualification codes used by your faculty are registered.",
                        "✓ Subjects: All courses are registered with lecture/lab units, and each subject has at least one required AQ (Academic Qualification) assigned.",
                        "✓ Teachers: All faculty are registered with employment type, and each teacher has at least one approved AQ assigned.",
                        "✓ (Optional) Pre-assignments: Any locked teacher-to-subject bindings are saved in a template.",
                        "If all items are checked, proceed to Schedules to generate your timetable. If any item is missing, the scheduler may produce incomplete or incorrect results.",
                    ],
                },
                {
                    stepNumber: 10,
                    phase: "PHASE 4 — SCHEDULE GENERATION",
                    title: "Step 10 — Create the Schedule",
                    description:
                        "Choose what to schedule, then run the timetable generator using the data you checked in the earlier phases.",
                    details: [
                        "Open Schedules from the sidebar and start creating a new schedule.",
                        "Enter a unique schedule name, select the programs or curricula to include, and choose the academic term.",
                        "Review the selected data before starting: courses and student counts, subjects and AQ requirements, teachers and approved AQs, rooms, and configuration rules.",
                        "Click the schedule generation action to create sections, match subjects with qualified teachers, and assign rooms and time slots.",
                        "Wait for generation to finish, then open the new schedule's Summary page to review the result.",
                    ],
                },
                {
                    stepNumber: 11,
                    phase: "PHASE 5 — AFTER SCHEDULE GENERATION",
                    title: "Step 11 — Review, Adjust, Activate, and Export",
                    description:
                        "Check the generated timetable, fix issues, and publish or export it when it is ready.",
                    details: [
                        "On the Schedule Summary page, review unassigned entries, teacher and room conflicts, section conflicts, and teacher workload or overloads.",
                        "Open the timetable and make needed changes with the timetable editor. Check the summary again after editing and confirm that the changes are saved.",
                        "Compare the result with any teacher pre-assignments and confirm that the required classes are assigned as intended.",
                        "When the schedule is checked and ready to share, choose 'Set as Active' to show it on the Dashboard and Timetable pages.",
                        "Export the final timetable to Excel for sharing or printing. Keep the schedule inactive while it still needs review.",
                    ],
                },
            ],
        },
        {
            id: "dashboard",
            title: "Dashboard & Analytics",
            route: "/dashboard",
            icon: HiChartPie,
            description:
                "Central overview of the active master schedule, displaying entry counts, active teachers, subject totals, and individual faculty workload capacities.",
            roles: ["Academic Head", "Teacher"],
            features: [
                "KPI (Key Performance Indicator) stat cards for Total Entries, Active Teachers, Subjects, and Total Units",
                "Teacher Workload Summary bar tracking Active, Overloaded, and Average Usage",
                "Color-coded teacher capacity badges (Available, Moderate, Near Capacity, At Max, Overloaded)",
                "Role-dependent links to timetable and teacher details",
            ],
            steps: [
                {
                    stepNumber: 1,
                    title: "Verify Active Master Schedule Banner",
                    description: "Check which schedule configuration is currently set as the active dashboard display.",
                    requiredPermissions: ["schedules"],
                    details: [
                        "Review the schedule title and generation description at the top banner — this tells you which timetable is currently published.",
                        "If no schedule is displayed yet, you will see a prompt to create or activate a schedule. Click 'Go to Schedules' to navigate to the Schedules module.",
                        "Only one schedule can be set as the active dashboard display at a time — the Academic Head controls this setting from the Schedule Summary page.",
                    ],
                },
                {
                    stepNumber: 2,
                    title: "Review Top-Level KPI (Key Performance Indicator) Cards",
                    description: "Inspect the four summary counters directly below the header for a quick system health check.",
                    details: [
                        "Total Entries: Shows the total number of scheduled class sessions across all sections and days. Compare this against expected curriculum hours.",
                        "Active Teachers: Displays the count of faculty members who have at least one class assigned in the current schedule.",
                        "Subjects: Shows the number of unique course codes scheduled in the active timetable.",
                        "Total Units: Represents the sum of all teaching hours assigned across the entire schedule — use this to verify overall institutional workload.",
                    ],
                },
                {
                    stepNumber: 3,
                    title: "Audit Teacher Workload Summary",
                    description: "Monitor department-wide teaching load health in the blue summary panel.",
                    details: [
                        "The Active count shows how many teachers currently have assigned units in the schedule.",
                        "The Overloaded counter highlights faculty who exceed their standard employment unit limit — investigate these cases to rebalance assignments.",
                        "Avg Usage displays the average percentage of teaching capacity used across all faculty — a healthy range is typically 70–90%.",
                        "If Overloaded is high, report it to the staff member who manages teacher assignments and workload settings.",
                    ],
                },
                {
                    stepNumber: 4,
                    title: "Inspect Individual Teacher Cards & Timetable",
                    description: "Drill down into specific faculty assignments or open the full timetable grid.",
                    requiredPermissions: ["teachers", "schedules"],
                    details: [
                        "Each Teacher Card shows the instructor's name, assigned subjects, current units, remaining available units, and subject prep limit.",
                        "The capacity badge on each card is color-coded: green (Available), blue (Moderate), yellow (Near Capacity), orange (At Max), red (Overloaded).",
                        "Click any Teacher Card to expand and view their detailed workload breakdown.",
                        "Click 'View All Teachers' at the end of the grid to open the complete faculty roster with sortable columns.",
                        "Click 'Edit Timetable' (or 'View Timetable' depending on your role permissions) in the top-right header to open the full interactive schedule grid where you can drag-and-drop class entries.",
                    ],
                },
                {
                    stepNumber: 5,
                    title: "Navigate from Dashboard to Related Modules",
                    description: "Use the Dashboard as a launchpad to access other system modules for deeper inspection.",
                    requiredPermissions: ["schedules", "teachers", "subjects"],
                    details: [
                        "Click 'Go to Schedules' to manage schedule generation, activation, and export.",
                        "Click 'View All Teachers' to access the Teachers module for faculty directory and AQ (Academic Qualification) management.",
                        "Use the left sidebar to navigate directly to any module — the Dashboard provides a high-level overview, while individual modules offer detailed CRUD (Create, Read, Update, Delete) operations.",
                        "If you notice differences in KPI (Key Performance Indicator) numbers, check the corresponding module (e.g., Subjects for course count issues, Teachers for faculty count issues).",
                    ],
                },
            ],
        },
        {
            id: "personal_info",
            title: "Personal Info & Schedule",
            route: "/user",
            icon: HiUserGroup,
            description:
                "View your personal teaching schedule, monitor your unit load and workload capacity, and configure your scheduling preferences for rooms, times, years, and subjects.",
            roles: ["Teacher", "Academic Head"],
            features: [
                "Personal schedule overview showing all assigned class entries from the active master schedule",
                "Units analysis with current units, max units, remaining capacity, and load status badge",
                "Preparation usage tracking showing unique subjects taught against your prep limit",
                "Teacher preferences management for preferred rooms, times, year levels, and subjects",
                "Preference collision detection to prevent scheduling conflicts with existing class entries",
                "Direct link to the full timetable view for broader schedule inspection",
            ],
            steps: [
                {
                    stepNumber: 1,
                    title: "Open Your Personal Info Page",
                    description: "Access your individual teaching dashboard from the sidebar.",
                    details: [
                        "Click 'Personal Info' in the left navigation sidebar.",
                        "The page loads your profile data, current schedule entries, and workload metrics based on your logged-in account.",
                        "If no active schedule is set, you will see a notice prompting you to contact the Academic Head to activate a master schedule.",
                    ],
                },
                {
                    stepNumber: 2,
                    title: "Review Your Personal Schedule Entries",
                    description: "Inspect your assigned classes organized by day of the week.",
                    details: [
                        "The schedule table displays each class entry with the Day, Subject Name, Start Time, End Time, Room, Section, Units, and Course Code.",
                        "Times are displayed in 12-hour format (e.g., 7:00 AM – 8:30 AM) for easy reading.",
                        "Each row represents one scheduled class session from the active master timetable.",
                        "Click the 'View Timetable' link to open the full interactive timetable grid for a visual calendar view of your schedule.",
                    ],
                },
                {
                    stepNumber: 3,
                    title: "Monitor Your Units & Workload Analysis",
                    description: "Track your teaching load against your employment-type limits.",
                    details: [
                        "The Units Analysis card shows your Current Units (total hours currently assigned), Max Units (standard limit for your employment type), and Remaining Units (capacity left).",
                        "The Absolute Max field includes any approved overload units above your standard limit.",
                        "Your Load Status badge indicates whether you are Available, Moderate, Near Capacity, At Max, or Overloaded — color-coded for quick assessment.",
                        "Unique Subjects shows how many different courses you are teaching, and Prep Usage displays the percentage of your subject preparation limit that is used.",
                        "Usage Rate shows the overall percentage of your teaching capacity that is currently assigned.",
                    ],
                },
                {
                    stepNumber: 4,
                    title: "Set Your Scheduling Preferences",
                    description: "Configure your preferred rooms, time slots, year levels, and subjects to guide the scheduler.",
                    details: [
                        "Click 'Set Preferences' to open the Preferences modal with four tabs: Rooms, Times, Years, and Subjects.",
                        "In the Rooms tab, search for and add your preferred classroom or laboratory names — these rooms will be prioritized during schedule generation.",
                        "In the Times tab, select a Day of the Week, Start Time, and End Time to define preferred teaching windows. The system checks for collisions with your existing schedule entries and prevents overlapping time ranges.",
                        "In the Years tab, toggle your preferred year levels (e.g., 1st Year, 2nd Year, Grade 11) — the scheduler will favor assigning you to sections in these tiers.",
                        "In the Subjects tab, search for and add your preferred course names — the scheduler will prioritize these subject assignments.",
                        "Click 'Save Preferences' to commit your changes. A success message confirms the update.",
                    ],
                },
                {
                    stepNumber: 5,
                    title: "Remove or Modify Preferences",
                    description: "Update your scheduling preferences as your availability or teaching focus changes.",
                    details: [
                        "Reopen the Preferences modal and navigate to the relevant tab.",
                        "Click the red 'X' or remove button next to any preference tag to delete it.",
                        "For preferred times, remove individual time ranges to free up your availability window.",
                        "For preferred years, toggle the year off to remove it from your preferences.",
                        "After making changes, click 'Save Preferences' to update your profile.",
                    ],
                },
            ],
        },
        {
            id: "courses",
            title: "Courses & Programs",
            route: "/courses",
            icon: HiAcademicCap,
            description:
                "Manage Senior High School (SHS) strands and Tertiary degree programs along with student population counts per grade or year level.",
            roles: ["School Registrar", "Academic Head"],
            features: [
                "Dedicated sub-modules for SHS Strands (/courses/shs) and Tertiary Programs (/courses/tertiary)",
                "Per-level student headcount input (up to 1,000 students per grade/year level)",
                "Automatic total student calculation and searchable, sortable program tables",
                "Direct input feeds into the section generator during schedule creation",
            ],
            tabs: [
                {
                    tabId: "courses-shs",
                    tabName: "SHS (Senior High School) Strands (/courses/shs)",
                    summary:
                        "Configure Senior High School (SHS) academic strands (e.g., STEM, ABM, HUMSS) and input student enrollment counts for Grade 11 and Grade 12.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Open SHS (Senior High School) Strands Management",
                            description: "Access the Senior High School strand registry from the Courses menu.",
                            details: [
                                "Expand 'Courses' in the left navigation sidebar and select 'SHS Courses'.",
                                "Use the search bar to filter existing strands by Strand Code or Strand Name, or click column headers to sort.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Add a New SHS (Senior High School) Strand",
                            description: "Register a new strand code, full name, and batch headcounts.",
                            details: [
                                "Click '+ Add Strand' at the top-right corner of the page.",
                                "Enter the Strand Code (up to 13 characters, e.g., STEM) and Strand Name (up to 100 characters).",
                                "Input the student counts for Grade 11 Students and Grade 12 Students (0 to 1,000 per grade).",
                                "Click 'Save' to record the strand into the database.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Edit Student Counts or Remove a Strand",
                            description: "Update batch enrollment figures before running schedule generation.",
                            details: [
                                "Click 'Edit' on the right side of any strand row.",
                                "Adjust the Strand Name or Grade 11 / Grade 12 student counts and click 'Save'.",
                                "To permanently delete a strand, click the red trash icon inside the Edit modal and confirm deletion.",
                            ],
                        },
                    ],
                },
                {
                    tabId: "courses-tertiary",
                    tabName: "Tertiary Programs (/courses/tertiary)",
                    summary:
                        "Manage tertiary degree programs (e.g., BSIT, BSCPE, BSHM) and maintain student headcounts across 1st Year through 4th Year.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Open Tertiary Programs Management",
                            description: "Access the Tertiary degree program registry from the Courses menu.",
                            details: [
                                "Expand 'Courses' in the left navigation sidebar and select 'Tertiary Courses'.",
                                "Search by Program Code or Program Name, or sort columns ascending/descending.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Register a New Tertiary Program",
                            description: "Create a tertiary program entry with 1st to 4th year student counts.",
                            details: [
                                "Click '+ Add Program' in the upper-right toolbar.",
                                "Enter the Program Code (up to 13 characters, e.g., BSIT) and full Program Name (up to 300 characters).",
                                "Enter enrolled student counts for 1st Year, 2nd Year, 3rd Year, and 4th Year (max 1,000 per year).",
                                "Click 'Save' to add the program.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Update Year-Level Distributions",
                            description: "Keep student counts updated so section splits remain accurate.",
                            details: [
                                "Click 'Edit' on any program row to open the Edit Tertiary Program modal.",
                                "Modify the student population numbers per year level and click 'Save' (button enables once changes are detected).",
                                "Use the red delete button in the modal footer if a program needs to be removed.",
                            ],
                        },
                    ],
                },
            ],
        },
        {
            id: "subjects",
            title: "Subjects & Curriculum",
            route: "/subjects",
            icon: HiCollection,
            description:
                "Manage curriculum versions, institutional course catalogs, lecture/laboratory unit allocations, required room types, and Excel bulk operations.",
            roles: ["Academic Head"],
            features: [
                "Separate Subject Management and Subject Curriculum workspaces",
                "Lecture and Laboratory unit breakdowns with required Lab Room Type mapping",
                "Excel (.xlsx / .csv) template download, bulk subject import, and catalog export",
            ],
            tabs: [
                {
                    tabId: "subject-management",
                    tabName: "Subject Management Tab",
                    summary:
                        "Create, edit, search, and bulk-import curriculum subjects with lecture/lab units, year/term tags, and facility requirements.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Browse & Filter the Subject Catalog",
                            description: "Locate subjects across programs and academic terms.",
                            details: [
                                "Ensure the 'Subject Management' tab is active at the top of the Subjects page.",
                                "Filter by Program or Year/Term, or type a Course Code or Course Name into the search bar.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Add or Edit an Individual Subject",
                            description: "Define credit units and required room classifications.",
                            details: [
                                "Click '+ Add Subject' to open the subject creation modal.",
                                "Enter the Course Code, Course Name, Program Code, and Year/Term (e.g., Grade 11 or 1st Year - Term 1).",
                                "Specify Lecture Units and Lab Units, and select the required Lab Type if laboratory hours are included.",
                                "Click 'Save' to store the subject, or click 'Edit' on an existing row to modify its details.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Bulk Import Subjects via Excel",
                            description: "Upload multiple curriculum subjects at once using a formatted Excel spreadsheet.",
                            details: [
                                "Click the Excel / Bulk Import button on the toolbar and download the official Subject Excel Template.",
                                "Fill in each row in Excel with exact Program Codes, Course Codes, Course Names, Lecture Units, Lab Units, Lab Types, and Year/Term labels—do not rename header columns.",
                                "Upload the saved .xlsx file in the import dialog and review the row-by-row validation preview.",
                                "Fix any flagged formatting or duplicate code warnings, then confirm to commit all valid subjects to the database.",
                            ],
                        },
                        {
                            stepNumber: 4,
                            title: "Export Subject List to Excel",
                            description: "Download a spreadsheet copy of the current curriculum catalog.",
                            details: [
                                "Apply any desired program or term filters first.",
                                "Click the Export button to generate and download an Excel workbook of the filtered subjects.",
                            ],
                        },
                    ],
                },
                {
                    tabId: "subject-curriculum",
                    tabName: "Subject Curriculum Tab",
                    summary:
                        "Create curriculum versions for programs, then open a version to view and manage its linked subjects.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Browse Curriculum Versions",
                            description: "Find a curriculum version before opening or updating its subject list.",
                            details: [
                                "Open the 'Subject Curriculum' tab on the Subjects page.",
                                "Search by curriculum version, sort the list by its columns, and use the page controls to move through results.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Create a Curriculum Version",
                            description: "Add a version linked to an existing course or program.",
                            details: [
                                "Click 'Add New Curriculum', select a Course, and enter the version suffix.",
                                "Check the combined curriculum version shown in the form, then submit and confirm the new record.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Open a Curriculum and Manage Its Subjects",
                            description: "View and maintain the subject records attached to a curriculum version.",
                            details: [
                                "Select a curriculum row or its arrow to open the detail page.",
                                "Use the detail page's subject list and available actions to review or update the subjects linked to that version.",
                            ],
                        },
                    ],
                },
                {
                    tabId: "subject-aq",
                    tabName: "Subject AQ (Academic Qualification) Tab",
                    summary:
                        "Link MAQ (Matrix of Academic Qualification) codes to specific subjects so the scheduler only assigns qualified instructors. Note: AQ = Academic Qualification.",
                    requiredPermissions: ["academic_qualification"],
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Switch to Subject AQ Tab",
                            description: "Open the subject qualification requirement mapping interface.",
                            details: [
                                "Click the 'Subject AQ' tab next to 'Subject Management'.",
                                "Search for a subject by Course Code or Course Name to inspect its current required AQs (Academic Qualifications).",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Assign Required AQs to a Subject",
                            description: "Specify which academic credentials qualify a teacher to handle the course.",
                            details: [
                                "Select a subject row to open its qualification assignment panel or modal.",
                                "Choose one or more valid Academic Qualification (AQ) codes from the available MAQ (Matrix of Academic Qualification) list.",
                                "Save the mapping so the schedule generator and pre-assignment validator recognize these requirements.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Remove Outdated AQ (Academic Qualification) Requirements",
                            description: "Update qualification rules when curriculum standards change.",
                            details: [
                                "Open the target subject's assigned AQs (Academic Qualifications) and remove any qualification tag that is no longer required.",
                                "Confirm the update to immediately reflect the revised eligibility criteria.",
                            ],
                        },
                    ],
                },
            ],
        },
        {
            id: "teachers",
            title: "Teachers & Faculty Management",
            route: "/teachers",
            icon: HiUserGroup,
            description:
                "Maintain the teacher directory, manage employment classifications, and import or export teacher records using Excel.",
            roles: ["Academic Head"],
            features: [
                "Faculty directory with search, sorting, and Employment Status filtering (FT, PTFL, PT, Proby)",
                "Excel (.xlsx) bulk teacher import and roster export workflows with strict PSCS ID validation",
                "Note: FT = Full-Time, PTFL = Part-Time Full Load, PT = Part-Time, PSCS = Personal Standard Classification System",
            ],
            tabs: [
                {
                    tabId: "teachers-directory",
                    tabName: "Faculty Directory & Excel Operations",
                    summary:
                        "Add, update, filter, and bulk-import instructor profiles and employment types into the institutional registry.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Search & Filter Faculty Profiles",
                            description: "Locate instructors across departments and employment classifications.",
                            details: [
                                "Open the Teachers module from the sidebar.",
                                "Type a Name, Teacher Code / PSCS (Personal Standard Classification System) ID, or Email into the search input.",
                                "Filter by Employment Status (Full-Time, Part-Time Full Load, Part-Time, or Probationary) and click column headers to sort.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Register or Edit a Teacher Profile",
                            description: "Create individual faculty records or update employment status and department affiliations.",
                            details: [
                                "Click '+ Add Teacher' to register a new faculty member with their ID, full name, institutional email, department, and employment type.",
                                "To update an existing instructor, click 'Edit' on their row, adjust their status or details, and save changes.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Bulk Import & Export Faculty via Excel",
                            description: "Onboard or update multiple instructors simultaneously using formatted Excel spreadsheets.",
                            details: [
                                "Click the Import / Excel button and download the standard Faculty Excel Template.",
                                "Populate columns for PSCS (Personal Standard Classification System) ID, First Name, Middle Initial, Last Name, Email, Department, and Employment Type using valid system codes.",
                                "Upload the completed .xlsx file, inspect the validation summary for any missing fields or duplicate IDs, and confirm import.",
                                "Use the Export button at any time to download the current faculty directory as an Excel workbook.",
                            ],
                        },
                    ],
                },
                {
                    tabId: "teacher-aqs",
                    tabName: "Teacher AQ (Academic Qualification) Approvals & Inspector",
                    summary:
                        "Assign Academic Qualifications (AQ) to instructors and manage Pending, Approved, and Denied qualification verification statuses.",
                    requiredPermissions: ["academic_qualification"],
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Open the Teacher AQ (Academic Qualification) Inspector Panel",
                            description: "View all qualifications linked to a specific faculty member.",
                            details: [
                                "Click on any teacher row in the directory table to open their dedicated AQ (Academic Qualification) Inspector Panel.",
                                "Review existing qualification badges and their current verification statuses.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Assign a New Academic Qualification (+ Add AQ)",
                            description: "Link a degree or certification code to the selected teacher.",
                            details: [
                                "Click '+ Add AQ (Academic Qualification)' inside the teacher's inspector panel.",
                                "Search for the matching qualification code, lock in your selection, set the initial status, and submit.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Process Pending & Denied AQ (Academic Qualification) Workflows",
                            description: "Approve, deny, or request resubmission for faculty credentials.",
                            details: [
                                "For Pending / Requested items, click the green 'Approve' action to verify the credential or the red 'Deny' action to reject it.",
                                "For Denied items, click 'Request Resubmission' to reopen the qualification for updated documentation.",
                            ],
                        },
                    ],
                },
            ],
        },
        {
            id: "maq",
            title: "Matrix of Academic Qualification (MAQ)",
            route: "/maq",
            icon: HiShieldCheck,
            description:
                "Define master Academic Qualification (AQ) codes and organize them into MAQ (Matrix of Academic Qualification) Clusters to standardize faculty-subject eligibility rules across all academic departments.",
            roles: ["Academic Head"],
            features: [
                "Two structured tabs: MAQ Clusters and Matrix of Academic Qualification",
                "Master AQ code creation and deletion with strict uniqueness validation",
                "Cluster grouping to bundle related qualifications across programs for streamlined auditing",
                "Note: MAQ = Matrix of Academic Qualification, AQ = Academic Qualification",
            ],
            tabs: [
                {
                    tabId: "maq-clusters",
                    tabName: "MAQ (Matrix of Academic Qualification) Clusters Tab",
                    summary:
                        "Group related Academic Qualifications into logical clusters for streamlined curriculum and faculty competency mapping.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "View Existing MAQ (Matrix of Academic Qualification) Clusters",
                            description: "Inspect grouped qualification clusters in the default MAQ view.",
                            details: [
                                "Open the MAQ (Matrix of Academic Qualification) module from the sidebar (defaults to the 'MAQ Clusters' tab').",
                                "Use the search input to filter clusters by cluster name or included AQ (Academic Qualification) codes.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Create or Update a Qualification Cluster",
                            description: "Bundle multiple AQ codes under a unified specialization cluster.",
                            details: [
                                "Click the Add Cluster button to open the cluster creation dialog.",
                                "Provide a descriptive Cluster Name and select the Academic Qualifications (AQ) that belong to the group.",
                                "Save the cluster to make it available for qualification audits and assignments.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Edit or Delete Clusters",
                            description: "Maintain cluster definitions as academic offerings evolve.",
                            details: [
                                "Select an existing cluster to add or remove AQ (Academic Qualification) tags, or use the delete control to remove obsolete clusters.",
                            ],
                        },
                    ],
                },
                {
                    tabId: "maq-master-list",
                    tabName: "Matrix of Academic Qualification Tab",
                    summary:
                        "Manage the master registry of valid Academic Qualification (AQ) codes (e.g., BSCS, BSIT, MIT) used across Subjects and Teachers. Note: MAQ = Matrix of Academic Qualification, AQ = Academic Qualification.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Switch to Matrix of Academic Qualification",
                            description: "Access the master list of AQ (Academic Qualification) codes.",
                            details: [
                                "Click the 'Matrix of Academic Qualification' tab on the MAQ page.",
                                "Search for specific qualifications using the 'Search qualification...' box or click the column header to sort alphabetically.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Add a New Academic Qualification",
                            description: "Register a new AQ code in the master table.",
                            details: [
                                "Click '+ Add Qualification' at the upper right.",
                                "Enter the Academic Qualification (AQ) code (letters and underscores only, e.g., BSCS).",
                                "Click 'Save Qualification' to add it to the system registry.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Delete an Academic Qualification",
                            description: "Remove an unused AQ (Academic Qualification) code from the master registry.",
                            details: [
                                "Click the red trash icon on the right side of the target qualification row.",
                                "Click 'Yes, I'm sure' in the confirmation popup to permanently remove the record.",
                            ],
                        },
                    ],
                },
            ],
        },
        {
            id: "rooms",
            title: "Rooms & Facilities",
            route: "/rooms",
            icon: HiOfficeBuilding,
            description:
                "Manage physical classrooms, laboratories, room type classifications, and building floor levels for transit-aware scheduling.",
            roles: ["Academic Head"],
            features: [
                "Searchable, sortable room inventory with pagination",
                "Room Type classification (Lecture Rooms, Computer Labs, Specialized Labs)",
                "Floor level assignment (Floors 1–10 on creation, Floors 1–15 on edit)",
                "Full create, edit, and permanent deletion controls",
            ],
            steps: [
                {
                    stepNumber: 1,
                    title: "Browse & Search Room Inventory",
                    description: "Locate classrooms and laboratories across building floors.",
                    details: [
                        "Open 'Rooms' from the navigation sidebar.",
                        "Type a room name or number into 'Search rooms...' to filter results as you type.",
                        "Click 'Room Name', 'Room Type', or 'Floor Level' column headers to sort ascending or descending.",
                        "The room list is paginated — use the pagination controls at the bottom to navigate through all rooms.",
                        "Each row shows the Room Name, Room Type (e.g., Lecture Room, Computer Lab), and Floor Level.",
                    ],
                },
                {
                    stepNumber: 2,
                    title: "Add a New Room",
                    description: "Register a classroom or laboratory facility into the database.",
                    details: [
                        "Click '+ Add Room' in the upper-right toolbar.",
                        "Enter the Room Name (up to 50 characters, e.g., 'Lab 301', 'Room A-101').",
                        "Select the Room Type from the dropdown — available types are configured under Configurations > Room Types (e.g., Lecture Room, Computer Lab, Multimedia Lab).",
                        "Select the Floor Level from Floor 1 to Floor 10. Floor level affects transit-aware scheduling — rooms on the same floor are preferred for back-to-back classes.",
                        "Click 'Create Room' to save. A duplicate room name will be rejected.",
                    ],
                },
                {
                    stepNumber: 3,
                    title: "Edit Room Details or Floor Level",
                    description: "Update an existing room's name, facility type, or floor assignment.",
                    details: [
                        "Click 'Edit' on the right side of any room row to open the Edit Room modal.",
                        "Modify the Room Name, Room Type, or Floor Level (Floor 1 to Floor 15 on edit).",
                        "Click 'Save Changes' to commit the update.",
                        "Changing a room's type affects which subjects can be assigned to it during schedule generation — lab subjects require matching lab room types.",
                    ],
                },
                {
                    stepNumber: 4,
                    title: "Delete a Room Record",
                    description: "Remove decommissioned rooms from the scheduling pool.",
                    details: [
                        "Open the Edit Room modal for the target facility and click the red trash icon in the bottom-left footer.",
                        "Confirm by clicking 'Yes, I'm sure' in the deletion prompt.",
                        "Warning: Deleting a room that is currently assigned in an active schedule will leave those class entries without a room — reassign them manually in the timetable editor.",
                    ],
                },
                {
                    stepNumber: 5,
                    title: "Configure Room Types in Configurations",
                    description: "Manage the room type categories that determine which subjects can use which rooms.",
                    details: [
                        "Navigate to Configurations > Room Types to view all configured facility classifications.",
                        "Add new room types (e.g., 'Language Lab', 'Music Room') so they appear in the Room Type dropdown when creating rooms.",
                        "When adding a Subject with Lab Units, select the required Lab Type — the scheduler will only assign rooms of that type to the class.",
                        "Ensure room types in Configurations match the lab requirements defined in your Subject catalog for accurate scheduling.",
                    ],
                },
            ],
        },
        {
            id: "assignment_periods",
            title: "Assignment Periods",
            route: "/teaching-assignment-periods",
            icon: HiCollection,
            description:
                "Create and select the school-year assignment period that controls which curricula and year levels are used for teacher assignments.",
            roles: ["Users with Schedules permission", "Admin", "Superuser", "Superadmin"],
            features: [
                "Search and sort teaching assignment periods",
                "Choose an academic year, Tertiary semester, SHS (Senior High School) term, curricula, and year levels",
                "Set one period as active for the teacher assignment workspace",
            ],
            steps: [
                {
                    stepNumber: 1,
                    title: "Open and Review Assignment Periods",
                    description: "Use the Assignment Periods page to find a period or start a new one.",
                    details: [
                        "Select 'Assignment Periods' from the sidebar. This page is available to users with Schedules permission and Superuser/Superadmin access.",
                        "Search by period name, or select the Period and Date Added column headings to sort the list.",
                        "Select a period row to open its Teachers assignment workspace.",
                    ],
                },
                {
                    stepNumber: 2,
                    title: "Create a Period",
                    description: "Set the academic year and terms that will be used for teacher assignments.",
                    details: [
                        "Select 'Add Period'. Choose the starting school year; the next year is shown for you.",
                        "Choose the Tertiary Term / Semester and the SHS (Senior High School) Term for this period.",
                        "Search for curricula, then add the curricula you need. Use the program list to filter your selections.",
                        "For each selected curriculum, choose the grade or year levels to include. Check the completion marks and make sure each selected curriculum has the levels you intend to use.",
                        "Select 'Save Period'. You need at least one curriculum and at least one selected grade/year level. The period name is created from the selected year and terms.",
                    ],
                },
                {
                    stepNumber: 3,
                    title: "Set the Period Used for Assignments",
                    description: "Only the active period is used by the Teachers assignment workspace.",
                    details: [
                        "On the period row, select 'Set as active'. The row changes to 'Active' and the other period is no longer active.",
                        "Open the active row to manage its teacher assignments.",
                        "If a period is wrong, create or select the correct period and set it active before assigning teachers.",
                    ],
                },
            ],
        },
        {
            id: "teacher_assignment",
            title: "Teachers assignment",
            route: "/teacher_assignment",
            icon: HiClipboardList,
            description:
                "Review teacher workloads and assign eligible subjects within the selected teaching assignment period before generating a timetable.",
            roles: ["Program Head", "Users with Schedules permission", "Admin", "Superuser", "Superadmin"],
            features: [
                "Teacher assignment view filtered by the selected department where applicable",
                "Manual subject assignment with qualification, certification, preparation, and load checks",
                "Optional subject auto-assignment and assignment removal",
                "Assignment constraints and active-period management",
            ],
            steps: [
                {
                    stepNumber: 1,
                    title: "Open the Active Assignment Period",
                    description: "Assignments are saved under a teaching assignment period.",
                    details: [
                        "Open Teachers assignment from the sidebar. If you have Schedules or Admin access, you can select the period through Assignment Periods; the page uses the active period.",
                        "If you are a Program Head without Assignment Periods access, ask an Admin to create and activate the needed period. If the page says there are multiple active periods, ask an Admin to leave only the intended period active.",
                        "Program Heads work with the department linked to their account. Users who can choose a department should check that the correct one is selected.",
                    ],
                },
                {
                    stepNumber: 2,
                    title: "Choose a Teacher and Review Their Workload",
                    description: "Select a teacher before adding or removing subject assignments.",
                    details: [
                        "Use the search, filters, and department selection available on the teacher list to find a teacher.",
                        "Select the teacher row to open their assignment details. Review current subjects, assigned units, preparation count, load limit, and remaining capacity.",
                        "Check the teacher's approved Academic Qualifications (AQ), preferences, and Faculty Competency Certification Exam (FCCE) status when shown.",
                    ],
                },
                {
                    stepNumber: 3,
                    title: "Assign a Subject to the Selected Teacher",
                    description: "Add a subject only after checking that its requirements fit the teacher and period.",
                    details: [
                        "From the unassigned subjects list, select the subject you want to assign. The 'Assign Subject' form shows the selected teacher and subject details.",
                        "Review the teacher's approved AQs, preferred subjects, and FCCE result for the subject; the FCCE result reflects any active record for that course across academic terms.",
                        "Review projected preparation and load before saving. A warning may ask you to confirm when requirements or standard limits are not met; do not continue unless the assignment is approved.",
                        "If the teacher would exceed the allowed maximum overload, choose another teacher or subject instead.",
                    ],
                },
                {
                    stepNumber: 4,
                    title: "Remove an Assignment or Change It",
                    description: "Update an existing assignment when the teacher or subject changes.",
                    details: [
                        "Select the teacher and locate the subject in their assigned-subject list.",
                        "Use the remove control and confirm the removal. The subject can then be assigned to another teacher.",
                        "To change the subject or teacher, remove the old assignment and create the corrected assignment.",
                    ],
                },
                {
                    stepNumber: 5,
                    title: "Use Auto-assign Subjects When Appropriate",
                    description: "The page can suggest and save assignments for subjects that do not yet have a teacher.",
                    details: [
                        "Open the page actions menu and select 'Auto-assign Subjects'. Review the confirmation before starting.",
                        "The matching uses current program counts, active teachers, teacher preferences, approved AQs, passed FCCE records, and workload limits.",
                        "Suitable matches are saved as pre-assignments. Subjects without a suitable teacher remain unassigned. This action does not create timetable entries or room bookings.",
                        "Review the completion counts, then inspect the teacher assignments and resolve any remaining subjects manually.",
                    ],
                },
                {
                    stepNumber: 6,
                    title: "Check Constraints and Prepare for Schedule Generation",
                    description: "Make sure the period includes the right curriculum and that the assignment data is ready.",
                    details: [
                        "Use the constraints control to review the curricula and year levels included in the period. Save any needed changes.",
                        "Confirm teacher assignments, subject requirements, and load/preparation counts before leaving the page.",
                        "When ready, open Schedules to generate a timetable. Review the generated timetable separately; teacher pre-assignments do not guarantee that every class can fit into a valid time and room.",
                        "Users with Schedules permission can open the page actions menu and choose 'Delete Pre-assignment'. Deleting a template permanently removes its assignment period and assignments; confirm only when they are no longer needed.",
                    ],
                },
            ],
        },
        {
            id: "schedules",
            title: "Schedules & Timetable Generator",
            route: "/schedules",
            icon: HiCalendar,
            description:
                "Generate, inspect, export, and activate master class timetables using the 3-stage scheduling engine and interactive timetable editor.",
            roles: ["Academic Head"],
            features: [
                "3-stage generator: Section Generation, Subject Mapping, and 30-min Slot/Room Allocation",
                "Lecture/Lab merging rules (up to 5 hrs) and preferred vacant day balancing per year tier",
                "Schedule Summary Dashboard (/schedules/[schedule_name]) with resource usage and unassigned alerts",
                "Excel (.xlsx) master timetable export and Dashboard Display activation",
            ],
            tabs: [
                {
                    tabId: "schedule-generation",
                    tabName: "Generation Pipeline",
                    summary:
                        "Run the engine to convert student headcounts into sections, map curriculum subjects, and allocate conflict-free rooms and time slots.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Configure New Schedule Generation Parameters",
                            description: "Define the schedule name, target curricula, and academic term.",
                            details: [
                                "Open 'Schedules' from the left sidebar and click to create/generate a new schedule.",
                                "Enter a unique Schedule Name, select the included Curricula/Programs, and choose Term 1 or Term 2.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Section & Subject Resolution",
                            description: "Understand how the engine builds sections and binds subjects.",
                            details: [
                                "Stage 1 (generateProgramSections): Divides student headcounts by the configured Max Students per Section (default 40–50) to generate section codes (e.g., BSIT111, STEM111).",
                                "Stage 2 (assignSubjectsToSections): Matches each section's program, year/grade level, and term to the active subject catalog.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Room & 30-Minute Time Slot Allocation",
                            description: "Execute conflict-free scheduling across Monday–Saturday (7:00 AM – 9:00 PM).",
                            details: [
                                "Stage 3 (generateRoomAndClassSchedules): Allocates 30-minute time blocks while enforcing zero room, section, or course collisions.",
                                "Combined Lecture + Lab subjects (<= 5 hours total) are evaluated for single-session lab room merging, and each section tier is assigned a preferred vacant day.",
                                "If no matching room is free for a slot, the engine places the class as 'Unassigned Room' so it can be resolved manually.",
                            ],
                        },
                    ],
                },
                {
                    tabId: "schedule-summary",
                    tabName: "Schedule Summary",
                    summary:
                        "Review a generated schedule's quality — KPI (Key Performance Indicator) cards, resource usage, conflicts, unassigned entries, and teacher workload analysis — then set it as active, open the timetable, or delete it.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Open Schedule Summary View",
                            description: "Navigate to a specific schedule's summary page to inspect its overall quality.",
                            details: [
                                "Click on any schedule from the Schedules list to open its Summary page.",
                                "The header banner shows the schedule name and creation date at the top-left.",
                                "At the top-right, you will see action buttons: 'Open Timetable' to view the grid, 'Set as Active' to publish it on the Dashboard, and 'Delete' to remove the schedule.",
                                "A 'Back to Schedules' link at the top-left lets you return to the schedule list.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Review Top-Level KPI Cards",
                            description: "Inspect the five summary stat cards for a quick schedule health check.",
                            details: [
                                "Total Entries: Total number of scheduled class sessions across all sections and days. A value of 0 (shown in red) means no classes were placed.",
                                "Active Teachers: Number of unique teachers assigned at least one class. A red exclamation icon appears if there are teacher conflicts (same teacher double-booked).",
                                "Sections Active: Number of unique sections represented in the schedule. Compare this against your expected section count from course student enrollment.",
                                "Subjects: Number of unique subjects scheduled. A red exclamation icon appears if there are section conflicts (same section double-booked).",
                                "Total Units: Sum of all teaching units across all entries. A red exclamation icon shows the total number of all conflicts combined.",
                                "Values shown in red indicate zero entries — check your configuration if these are unexpectedly low.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Inspect Schedule Overview & Assignment Quality",
                            description: "Check resource usage, unassigned entries, performance metrics, and schedule conflicts.",
                            details: [
                                "Resource Utilization: Two progress bars show how many teachers and rooms are used out of the total available. Green means healthy usage, yellow means near capacity (80%+), and red means at or over capacity.",
                                "Unassigned Entries: Shows how many class entries are missing a teacher or a room. 'Entries Lacking Teacher' and 'Entries Lacking Room' are shown in amber if greater than 0, or green if all entries are assigned.",
                                "Performance Metrics: 'Daily Average' shows the average number of class entries per day across the week. 'Avg Class Duration' shows the average length of a class session in minutes.",
                                "Schedule Conflicts: Lists the number of Teacher Conflicts (teacher double-booked), Room Conflicts (room double-booked), and Section Conflicts (section double-booked), plus a Total Conflicts count. Values in red mean conflicts exist; green means zero conflicts.",
                                "If any conflict count is greater than 0, resolve the conflicts in the timetable editor before publishing the schedule.",
                            ],
                        },
                        {
                            stepNumber: 4,
                            title: "Review Teacher Analysis Section",
                            description: "Examine individual teacher workload and capacity to identify overloaded or underutilized faculty.",
                            details: [
                                "Teacher Workload Summary: Four stat cards show Total Teachers (registered in the system), Active in Schedule (assigned at least one class), Overloaded (exceeding their max units — shown in red), and Total Units Assigned (sum of all units in blue).",
                                "Teacher Cards Grid: Each assigned teacher gets a card showing their name, ID number, teacher code, employment status, current units, max units, absolute max (overload limit), available units remaining, and utilization percentage.",
                                "Each card has a progress bar showing the teacher's utilization — click any card to view that teacher's detailed schedule analysis page.",
                                "'View All Teachers' card at the end of the grid takes you to the full teacher list for that schedule.",
                                "Use this section to spot teachers who are overloaded (near or at their max) or underutilized (low percentage) so you can rebalance assignments.",
                            ],
                        },
                        {
                            stepNumber: 5,
                            title: "Set Schedule as Active or Delete It",
                            description: "Publish the schedule to the Dashboard for all users to see, or remove it if it is no longer needed.",
                            details: [
                                "Click 'Set as Active' in the top action bar to make this schedule the active institutional view — it will appear on the Dashboard and Timetable pages for all users.",
                                "Once active, the button changes to 'Already Active'. Click it again to deactivate the schedule.",
                                "Only one schedule can be active at a time — setting a new one replaces the previous active schedule.",
                                "Click 'Delete' to permanently remove the schedule. Confirm in the popup dialog to proceed.",
                                "Warning: If you delete the active schedule, the Dashboard will show 'No Active Schedule Available' until you activate another one.",
                            ],
                        },
                    ],
                },
            ],
        },
        {
            id: "fcce",
            title: "FCCE (Faculty Competency Certification Exam)",
            route: "/fcce",
            icon: HiDocumentReport,
            description:
                "Manage Faculty Competency Certification Exam (FCCE) records across academic terms, including term creation, record management, Excel bulk operations, unmatched record tracking, and archiving workflows.",
            roles: ["Academic Head"],
            features: [
                "Two dedicated workspace tabs: FCCE Term Management and FCCE Management",
                "Academic Year / Semester CRUD (Create, Read, Update, Delete) with auto-generated AY-Semester codes (e.g., 202425T1)",
                "FCCE record creation with teacher PSCS ID lookup, course name suggestions, and pass/fail status",
                "Excel bulk import with drag-and-drop, template download, and strict 4-column header validation",
                "Unmatched records view to isolate records with invalid PSCS IDs or missing teacher data",
                "Archive and unarchive workflows for historical FCCE term records",
                "Search, sort, and paginate across all FCCE records with archive status filtering",
                "Note: FCCE = Faculty Competency Certification Exam, PSCS = Personal Standard Classification System, AY = Academic Year, CRUD = Create, Read, Update, Delete",
            ],
            tabs: [
                {
                    tabId: "fcce-term-management",
                    tabName: "FCCE Term Management Tab",
                    summary:
                        "Create and manage Academic Year / Semester terms, add individual FCCE records, and link certification exam results to specific academic periods.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Browse Existing Academic Years",
                            description: "View all configured academic year and semester combinations.",
                            details: [
                                "Open the FCCE (Faculty Competency Certification Exam) module from the left sidebar — it defaults to the 'FCCE Term Management' tab.",
                                "The table lists all Academic Year / Semester codes (e.g., 202425T1) sorted by most recent.",
                                "Use the search bar to filter by AY-Semester code, or click column headers to sort ascending or descending.",
                                "Each row shows the AY-Semester code and a 'View Records' button to navigate to that term's FCCE detail page.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Create a New Academic Year / Semester",
                            description: "Register a new academic term for FCCE record tracking.",
                            details: [
                                "Click '+ Add Academic Year' at the top-right of the table.",
                                "Select the Start Year from the dropdown (spans a 21-year range centered on the current year).",
                                "Select the Term: 'T1' for First Semester or 'T2' for Second Semester.",
                                "The system auto-generates the AY-Semester code (e.g., selecting 2024 + T1 produces '202425T1'). Note: AY = Academic Year.",
                                "Click 'Save' to create the term. Duplicate AY-Semester codes will be rejected with an error.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Add an Individual FCCE Record",
                            description: "Manually add a faculty certification exam record to the selected academic term.",
                            details: [
                                "Click '+ Add FCCE Record' to open the record creation modal.",
                                "Enter or search the Teacher's PSCS (Personal Standard Classification System) ID — the system validates against the registered teacher roster.",
                                "Enter the Course Name — use the autocomplete suggestions to match existing course names from the catalog.",
                                "Select the Academic Year / Semester from the dropdown of available terms.",
                                "Set the Status toggle to 'Pass' (default) or switch to 'Fail' as appropriate.",
                                "Click 'Save' to commit the record. The system will flag any invalid PSCS ID or missing required fields.",
                            ],
                        },
                        {
                            stepNumber: 4,
                            title: "View FCCE Records for a Specific Term",
                            description: "Navigate to a term's detail page to manage its FCCE records.",
                            details: [
                                "Click the 'View Records' button on any Academic Year row to open the term detail page.",
                                "The detail page shows all Faculty Competency Certification Exam records for that term with search, sort, and pagination controls.",
                                "From here you can add, edit, or delete individual records, or use Excel import/export for bulk operations.",
                                "Click the back arrow to return to the Term Management overview.",
                            ],
                        },
                    ],
                },
                {
                    tabId: "fcce-management",
                    tabName: "FCCE Management Tab",
                    summary:
                        "Central FCCE record workspace with all-records view, unmatched records isolation, Excel bulk import/export, and archive management.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Switch Between All Records and Unmatched Views",
                            description: "Toggle between the complete FCCE record set and records with data issues.",
                            details: [
                                "Open the 'FCCE Management' tab to access the central FCCE workspace.",
                                "Use the view mode toggle buttons at the top: 'ALL' shows every FCCE record, 'UNMATCHED' isolates records where the PSCS ID does not match any registered teacher.",
                                "Note: FCCE = Faculty Competency Certification Exam, PSCS = Personal Standard Classification System.",
                                "The Unmatched count badge shows how many records currently have unresolved teacher data.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Search, Filter, and Sort FCCE Records",
                            description: "Locate specific certification exam records across all academic terms.",
                            details: [
                                "Type a PSCS ID, Course Name, or AY-Semester code into the search bar to filter records as you type.",
                                "Use the Archive Filter dropdown to show only Active records, Archived records, or All records.",
                                "Click column headers (PSCS ID, Course Name, AY-Semester, Status) to sort ascending or descending.",
                                "Navigate through paginated results using the pagination controls at the bottom.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Edit or Delete an FCCE Record",
                            description: "Update evaluation details or remove obsolete records.",
                            details: [
                                "Click 'Edit' on any FCCE record row to open the edit modal.",
                                "Modify the PSCS ID, Course Name, AY-Semester, or Pass/Fail Status as needed.",
                                "Click 'Save Changes' to commit the update, or click the red trash icon to permanently delete the record.",
                                "Confirm deletion in the popup dialog to remove the record from the database.",
                            ],
                        },
                        {
                            stepNumber: 4,
                            title: "Bulk Import FCCE Records via Excel",
                            description: "Upload a large batch of certification exam records using a formatted Excel spreadsheet.",
                            details: [
                                "Click the Excel / Import button on the toolbar to open the Excel operations modal.",
                                "Select the 'Import' tab, then drag and drop or browse for an .xlsx file.",
                                "The file must contain exactly 4 columns: 'PSCS ID', 'Course Name', 'Academic Year / Semester', and 'Status' (Pass/Fail).",
                                "The system validates headers and row data before importing — review any format errors in the log panel.",
                                "Click 'Import' to commit all valid rows. Invalid rows are logged but skipped.",
                            ],
                        },
                        {
                            stepNumber: 5,
                            title: "Export FCCE Records or Download Template",
                            description: "Download current FCCE data or a blank template for offline preparation.",
                            details: [
                                "In the Excel operations modal, switch to the 'Export' tab to download all currently displayed FCCE records as an .xlsx file.",
                                "Switch to the 'Template' tab to download a blank Excel template with the correct column headers and data validation rules.",
                                "The exported file includes all visible columns and respects the current search and archive filter.",
                            ],
                        },
                        {
                            stepNumber: 6,
                            title: "Archive and Unarchive FCCE Records",
                            description: "Move historical FCCE records to archived status to keep the active view clean.",
                            details: [
                                "Click the 'Archive All Active FCCE' button in the toolbar to bulk-archive all currently active records.",
                                "Confirm the archive action in the dialog — archived records remain searchable but are hidden from the default Active filter.",
                                "Switch the Archive Filter to 'Archived' or 'All' to inspect or restore archived records.",
                                "Individual records can also be archived or unarchived from their edit modal.",
                            ],
                        },
                    ],
                },
            ],
        },
        {
            id: "room_scheduling",
            title: "Room Scheduling & Facility Bookings",
            route: "/room_scheduling",
            icon: HiBookmark,
            description:
                "Reserve classrooms and laboratories for special events, makeup classes, examinations, and other activities that fall outside the regular timetable schedule.",
            roles: ["Academic Assistant", "Academic Head"],
            features: [
                "Facility availability lookup across all registered classrooms and laboratories",
                "Automatic conflict detection against active class schedules and configured break periods",
                "Reservation creation with room, date, time range, purpose, and requesting faculty",
                "Reservation status tracking (Pending, Confirmed, Cancelled) with full history",
                "Visual calendar view to inspect existing reservations and identify open slots",
            ],
            steps: [
                {
                    stepNumber: 1,
                    title: "Open Room Scheduling",
                    description: "Access the facility booking workspace from the main navigation.",
                    details: [
                        "Click 'Room Scheduling' in the left navigation sidebar.",
                        "The module displays a summary of upcoming reservations and quick-access buttons for creating new bookings.",
                        "If you do not see the Room Scheduling link, confirm with your administrator that your role has the 'Booking' permission enabled.",
                    ],
                },
                {
                    stepNumber: 2,
                    title: "Check Room Availability",
                    description: "Verify which rooms are free for your desired date and time window before making a reservation.",
                    details: [
                        "Select the target date using the date picker at the top of the reservation page.",
                        "The system displays all rooms and their scheduled class entries for the selected date.",
                        "Rooms with no overlapping class schedule entries during your desired time window are available for reservation.",
                        "Cross-reference with configured Break Periods (under Configurations) to avoid scheduling during institutional breaks.",
                    ],
                },
                {
                    stepNumber: 3,
                    title: "Schedule a Room",
                    description: "Book a specific room for a defined date and time range.",
                    details: [
                        "Click '+ New Reservation' or 'Create Booking' to open the reservation form.",
                        "Select the Room from the dropdown — only rooms matching the required type (if applicable) will appear.",
                        "Set the Date using the calendar picker.",
                        "Specify the Start Time and End Time — the system validates that the range does not overlap with existing class schedules or other reservations.",
                        "Enter the Reservation Purpose (e.g., 'Makeup Class', 'Department Meeting', 'Final Examination').",
                        "Select the Requesting Faculty member if making a reservation on behalf of another instructor.",
                        "Click 'Submit Reservation' to create the reservation. A conflict error will appear if the slot is already occupied.",
                    ],
                },
                {
                    stepNumber: 4,
                    title: "View and Manage Existing Reservations",
                    description: "Inspect, modify, or cancel reservations that have already been created.",
                    details: [
                        "The reservations table lists all bookings with columns for Room, Date, Time Range, Purpose, Status, and Requesting Faculty.",
                        "Use the search bar to filter by room name, purpose, or faculty name.",
                        "Filter by status (Pending, Confirmed, Cancelled) to focus on specific reservation types.",
                        "Click 'Edit' on any reservation to update its time range, purpose, or assigned room.",
                        "Click 'Cancel' to mark a reservation as cancelled — this frees the room slot for other bookings.",
                    ],
                },
                {
                    stepNumber: 5,
                    title: "Resolve Reservation Conflicts",
                    description: "Handle situations where a new reservation overlaps with an existing class or reservation.",
                    details: [
                        "If the system reports a conflict, review the conflicting entry shown in the error message.",
                        "Adjust the Start Time or End Time to avoid the overlap, or select a different room.",
                        "If the conflict is with a regular class schedule, consider scheduling the reservation on a different day or during a break period.",
                        "Contact the Academic Head if you need to override a conflict for a high-priority event.",
                    ],
                },
            ],
        },
        {
            id: "configurations",
            title: "System Configurations",
            route: "/configurations",
            icon: HiCog,
            description:
                "Set scheduling rules and reference data; Admin access also includes user, role, log, and database tools.",
            roles: ["Academic Head", "Admin", "Superuser", "Superadmin"],
            features: [
                "Configuration tabs are limited to the permissions assigned to your role",
                "Settings include academic limits, break periods, departments, and room types",
                "Input validation and change detection on all system parameters",
                "Admin tabs include User Management, Logs, and Database Functions",
            ],
            tabs: [
                {
                    tabId: "config-class-faculty",
                    tabName: "Class Settings & Faculty Load",
                    summary:
                        "Set section student caps, maximum teaching units per employment type, subject prep limits, and overload ceilings.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Configure Class Settings (Max Students per Section)",
                            description: "Set the student threshold used to split program cohorts into sections.",
                            details: [
                                "Open the 'Class Settings' tab inside Configurations.",
                                "Enter a value between 1 and 50 in 'Max Students per Section'.",
                                "Click 'Save Enrollment Configuration' (enabled once a valid change is entered).",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Set Teaching Load Parameters",
                            description: "Define standard maximum teaching units by employment classification.",
                            details: [
                                "Switch to the 'Faculty Load' tab.",
                                "In the 'Teaching Load Parameters' card, set max units (1 to 30) for Full-Time (FT), Part-Time Full Load (PTFL), and Part-Time (PT). Note: FT = Full-Time, PTFL = Part-Time Full Load, PT = Part-Time.",
                                "Click 'Save Load Configuration'.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Configure Prep Limits & Overloading Parameters",
                            description: "Control unique subject preparations and maximum overload units.",
                            details: [
                                "In the 'Prep Limits (Number of Subjects)' card, set max subjects (1 to 10) for FT, PTFL, and PT, then click 'Save Prep Configuration'. Note: FT = Full-Time, PTFL = Part-Time Full Load, PT = Part-Time.",
                                "In the 'Overloading Parameters' card, set 'Maximum Units Above Load Limit' (0 to 10) and click 'Save Overload Configuration'.",
                            ],
                        },
                    ],
                },
                {
                    tabId: "config-breaks",
                    tabName: "Break Periods",
                    summary:
                        "Define recurring daily or weekly break windows that the scheduler respects when placing classes.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Add a Recurring Break Window",
                            description: "Block off lunch or institutional activity periods on specific days.",
                            details: [
                                "Open the 'Break Periods' tab and click '+ Add Break'.",
                                "Enter a Break Description (e.g., Lunch Break, Assembly), select the Day of the Week (Monday–Saturday), and set Start Time and End Time.",
                                "Click 'Save' to enforce the break window during schedule generation.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Edit or Delete a Break Period",
                            description: "Modify existing break times or remove obsolete windows.",
                            details: [
                                "Click 'Edit' on any row in the Break Periods table to update its description, day, or time range.",
                                "Click the red trash button inside the Edit modal and confirm to delete a break period.",
                            ],
                        },
                    ],
                },
                {
                    tabId: "config-departments-rooms",
                    tabName: "Departments & Room Types",
                    summary:
                        "Maintain academic department divisions and facility classification types used across Rooms and Subjects.",
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Manage Academic Departments",
                            description: "Create, rename, or remove institutional departments.",
                            details: [
                                "Open the 'Departments' tab and click '+ Add Department' to register a new division (up to 50 characters).",
                                "Click 'Edit' on an existing department row to rename it or click the red trash icon to delete it.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Manage Room Types",
                            description: "Define room categories (e.g., Lecture Room, Computer Lab) for room-to-subject matching.",
                            details: [
                                "Open the 'Room Types' tab to view all configured facility types.",
                                "Add new room classifications or edit/remove existing ones so Rooms and Subjects map accurately.",
                            ],
                        },
                    ],
                },
                {
                    tabId: "config-security-logs",
                    tabName: "Admin Tools: Users, Roles, Blacklist, Logs & Database Functions",
                    summary:
                        "Manage user accounts and role access, block accounts when needed, review or export logs, and access database maintenance tools.",
                    requiredPermissions: ["superuser"],
                    steps: [
                        {
                            stepNumber: 1,
                            title: "Manage Users and Their Roles",
                            description: "Find user accounts, add or update records, and assign an available role.",
                            details: [
                                "Open Configurations > User Management > Users. Search or sort the list to find an account.",
                                "Use the add action to enter a user's name, email, and role; use the row's edit action to update the account or assigned role.",
                                "Before deleting a user or changing their role, confirm the account and access change are correct. A user's role controls which modules are available.",
                            ],
                        },
                        {
                            stepNumber: 2,
                            title: "Set Role Permissions",
                            description: "Choose which system areas each role is allowed to use.",
                            details: [
                                "Open Configurations > User Management > Roles and add or edit a role.",
                                "Set the role name and check only the permissions it needs: Booking, Personal Schedule, Academic Qualification, Schedules, Courses, Rooms, Subjects, Teachers, MAQ, FCCE, Help, Config, and Admin.",
                                "Save the role, then review the permission list again. A role name by itself does not grant access; the checkboxes control module access.",
                                "Do not remove reserved system roles or grant MAQ/FCCE permissions to roles other than Academic Head.",
                            ],
                        },
                        {
                            stepNumber: 3,
                            title: "Manage the Blacklist",
                            description: "Block access for an account or remove a block when access should be restored.",
                            details: [
                                "Open Configurations > User Management > Blacklist and search for the email or account.",
                                "Use the add-to-blacklist action for an account that should be blocked. Accounts on the list are denied access at sign-in.",
                                "Use the remove action only when the block should be lifted. Confirm before deleting a user record as a separate action.",
                            ],
                        },
                        {
                            stepNumber: 4,
                            title: "Review and Export System Logs",
                            description: "Search for recorded changes and save a text copy when needed.",
                            details: [
                                "Open Configurations > Logs. Review the Timestamp, User, and Action columns; select a column heading to sort.",
                                "Enter a search term in 'Search logs...' and select 'Refresh' to reload the results. Use the page controls to move through records.",
                                "Select 'Export Logs' to download the matching records as a text file.",
                                "'Truncate Logs' clears the log records. Use it only with explicit approval after considering the audit history that will be removed.",
                            ],
                        },
                        {
                            stepNumber: 5,
                            title: "Use Database Functions Only for Approved Maintenance",
                            description: "These actions can clear table data or restore default records and may not be reversible.",
                            requiredPermissions: ["superuser"],
                            details: [
                                "Open Configurations > Database Functions and review the table group and action label before selecting anything.",
                                "Actions can truncate data, restore the default configuration, reset roles, or remove non-Superadmin users. The exact action depends on the selected table.",
                                "Proceed only when the maintenance task is approved and the affected data is understood. Read the confirmation carefully; do not use these controls as a normal way to edit records.",
                            ],
                        },
                    ],
                },
            ],
        },
        {
            id: "superadmin_account",
            title: "Superadmin Account",
            route: "/configurations",
            icon: HiShieldCheck,
            description:
                "Change the username and password for the local Superadmin sign-in account.",
            roles: ["Superadmin"],
            features: [
                "Available only to the local Superadmin account",
                "Username and password must both be supplied because the password hash is tied to the username",
                "Password must contain at least 8 characters and match the confirmation field",
            ],
            steps: [
                {
                    stepNumber: 1,
                    title: "Open the Superadmin Account Tab",
                    description: "Use this tab only when signed in as the local Superadmin account.",
                    details: [
                        "Open Configurations and select 'Superadmin Account'. This tab is not shown to regular Admin or Superuser roles.",
                        "Enter the new username and a new password of at least 8 characters, then enter the same password again in Confirm new password.",
                        "Check that the password match message is shown, then submit and complete the confirmation countdown to save.",
                        "Store the new credentials securely. You will need the updated username and password for the next local Superadmin sign-in.",
                    ],
                },
            ],
        },
    ];

    const accessibleModuleIds = permissions
        ? getAccessibleModuleIds(permissions, roleName, isProgramHead)
        : [];
    const accessibleModules = permissions
        ? modules
            .filter((mod) => accessibleModuleIds.includes(mod.id))
            .map((mod) => ({
                ...mod,
                tabs: mod.tabs?.filter((tab) =>
                    (tab.requiredPermissions ?? []).every((permission) => permissions[permission])
                ),
            }))
        : [];

    const filteredModules = accessibleModules.filter((mod) => {
        const q = debouncedSearch.toLowerCase();
        if (!q) return true;
        return (
            mod.title.toLowerCase().includes(q) ||
            mod.description.toLowerCase().includes(q) ||
            mod.features.some((f) => f.toLowerCase().includes(q)) ||
            (mod.steps &&
                mod.steps.some(
                    (s) =>
                        s.phase?.toLowerCase().includes(q) ||
                        s.title.toLowerCase().includes(q) ||
                        s.description.toLowerCase().includes(q) ||
                        s.details.some((d) => d.toLowerCase().includes(q))
                )) ||
            (mod.tabs &&
                mod.tabs.some(
                    (t) =>
                        t.tabName.toLowerCase().includes(q) ||
                        t.summary.toLowerCase().includes(q) ||
                        t.steps.some(
                            (s) =>
                                s.phase?.toLowerCase().includes(q) ||
                                s.title.toLowerCase().includes(q) ||
                                s.description.toLowerCase().includes(q) ||
                                s.details.some((d) => d.toLowerCase().includes(q))
                        )
                ))
        );
    });

    const currentModule =
        accessibleModules.find((module) => module.id === activeModuleId) ??
        accessibleModules[0] ??
        modules[0];
    const CurrentIcon = currentModule.icon;
    const currentModuleFeatures = [...currentModule.features];
    if (currentModule.id === "subjects" && permissions?.academic_qualification) {
        currentModuleFeatures.push(
            "Subject AQ (Academic Qualification) rules link subjects to qualified teachers."
        );
    }
    if (currentModule.id === "teachers" && permissions?.academic_qualification) {
        currentModuleFeatures.push(
            "Teacher AQ (Academic Qualification) review includes Approved, Pending, and Denied records."
        );
    }
    if (currentModule.id === "teacher_assignment") {
        currentModuleFeatures.push(
            "Teacher assignments are saved under the selected active Assignment Period."
        );
    }
    if (currentModule.id === "configurations" && permissions?.superuser) {
        currentModuleFeatures.push(
            "Superuser access also includes user, role, blacklist, audit-log, and database maintenance tools."
        );
    }

    const handleSelectModule = (moduleId: string) => {
        setActiveModuleId(moduleId);
        const targetMod = accessibleModules.find((module) => module.id === moduleId);
        if (targetMod?.tabs && targetMod.tabs.length > 0) {
            setActiveSubTabId(targetMod.tabs[0].tabId);
        } else {
            setActiveSubTabId("");
        }
        if (contentScrollRef.current) {
            contentScrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
        }
    };

    const currentSubTab =
        currentModule.tabs && currentModule.tabs.length > 0
            ? currentModule.tabs.find((t) => t.tabId === activeSubTabId) ||
            currentModule.tabs[0]
            : null;

    const moduleSteps = currentSubTab ? currentSubTab.steps : currentModule.steps || [];
    const displayedSteps: DetailedStep[] = permissions
        ? moduleSteps.filter((step) =>
            (step.requiredPermissions ?? []).every((permission) => permissions[permission])
        )
        : [];

    const renderStep = (step: DetailedStep) => (
        <div
            key={step.stepNumber}
            className="space-y-3 rounded-2xl border border-gray-200/90 bg-slate-50/90 p-5 transition-colors dark:border-gray-700 dark:bg-gray-900/60"
        >
            <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white shadow-sm dark:bg-blue-500">
                    {step.stepNumber}
                </span>
                <h4 className="text-base font-semibold text-gray-900 dark:text-white">
                    {step.title}
                </h4>
            </div>

            <p className="pl-9 text-sm font-medium leading-relaxed text-gray-700 dark:text-gray-200 sm:pl-11">
                {step.description}
            </p>

            <ul className="space-y-2.5 pt-0.5 pl-9 sm:pl-11">
                {step.details.map((detail, dIdx) => (
                    <li
                        key={dIdx}
                        className="flex items-start gap-2.5 text-sm leading-relaxed text-gray-600 dark:text-gray-300"
                    >
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600 dark:bg-blue-400" />
                        <span>{detail}</span>
                    </li>
                ))}
            </ul>
        </div>
    );

    const stepsByPhase = displayedSteps.reduce<{ phase: string; steps: DetailedStep[] }[]>(
        (groups, step) => {
            const phase = step.phase ?? "Other";
            const existingGroup = groups.find((group) => group.phase === phase);
            if (existingGroup) {
                existingGroup.steps.push(step);
            } else {
                groups.push({ phase, steps: [step] });
            }
            return groups;
        },
        []
    );

    return (
        <div className="flex h-full flex-col overflow-hidden bg-gray-50 p-4 sm:p-6 text-gray-900 dark:bg-gray-900 dark:text-gray-100">
            {isLoading ? (
                <div className="flex h-full items-center justify-center">
                    <div className="text-center space-y-6">
                        <Spinner />
                        <div className="text-sm text-gray-500 dark:text-gray-400">Loading Help Guide...</div>
                    </div>
                </div>
            ) : permissions === null ? (
                <div className="flex h-full items-center justify-center">
                    <div className="max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm dark:border-red-900 dark:bg-gray-800">
                        <h2 className="text-lg font-semibold text-red-700 dark:text-red-300">
                            Unable to load your role access
                        </h2>
                        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
                            Help guides are hidden until your permissions can be confirmed. Refresh the page or contact your administrator.
                        </p>
                    </div>
                </div>
            ) : !permissions.help ? (
                <div className="flex h-full items-center justify-center">
                    <div className="max-w-md rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-sm dark:border-gray-700 dark:bg-gray-800">
                        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                            Help access is not enabled for your role
                        </h2>
                        <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
                            Ask your administrator to enable Help access if you need these guides.
                        </p>
                    </div>
                </div>
            ) : (
                <>
            {/* Fixed Top Header Banner */}
            <div className="mb-5 shrink-0 rounded-2xl bg-gradient-to-r from-blue-700 to-indigo-800 p-5 sm:p-6 text-white shadow-lg">
                <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
                    <div>
                        <div className="flex items-center gap-3 mb-1.5">
                            <HiOutlineDesktopComputer className="h-7 w-7 text-blue-200 shrink-0" />
                            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                                AceHub Help Guide
                            </h1>
                        </div>
                        {roleName && (
                            <div className="flex flex-col gap-1 mb-2">
                                <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/20 text-white text-xs font-semibold backdrop-blur-sm">
                                    <HiShieldCheck className="h-4 w-4" />
                                    {roleName}
                                </span>
                                <p className="text-blue-100 text-xs sm:text-sm max-w-2xl">
                                    {getRoleDescription(accessibleModules.map((module) => module.title))}
                                </p>
                            </div>
                        )}
                        <p className="text-blue-100 text-xs sm:text-sm max-w-2xl">
                            Select an available module for its ordered steps. The first-time system setup guide is grouped into phases.
                        </p>
                    </div>

                    {/* Search Bar */}
                    <div className="relative w-full lg:w-96 shrink-0">
                        <HiSearch className="pointer-events-none absolute left-3.5 top-3 h-5 w-5 text-blue-200" />
                        <input
                            type="text"
                            placeholder="Search modules, tabs, Excel, tasks..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full rounded-xl border border-white/25 bg-white/15 py-2.5 pl-10 pr-9 text-sm text-white placeholder-blue-200 backdrop-blur-md transition focus:border-white/50 focus:outline-none focus:ring-2 focus:ring-white/40"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery("")}
                                aria-label="Clear search"
                                className="absolute right-3 top-3 text-blue-200 hover:text-white"
                            >
                                <HiX className="h-4 w-4" />
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Split Workspace: Perfectly Aligned Columns with Independent Scrolling */}
            <div className="flex min-h-0 flex-1 flex-col items-stretch gap-6 lg:flex-row">
                {/* Left Column: System Modules Navigation */}
                <aside className="flex h-full max-h-64 shrink-0 flex-col rounded-2xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800 lg:max-h-none lg:w-72 xl:w-80">
                    <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-gray-700 shrink-0">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                            System Modules
                        </h3>
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-gray-700 dark:text-gray-300">
                            {filteredModules.length}
                        </span>
                    </div>

                    <nav
                        aria-label="System Modules"
                        className="flex-1 space-y-1.5 overflow-y-auto p-3 scrollbar-thin scrollbar-thumb-gray-300 scrollbar-track-transparent dark:scrollbar-thumb-gray-600"
                    >
                        {filteredModules.length === 0 ? (
                            <p className="py-6 text-center text-xs text-gray-500 dark:text-gray-400">
                                No matching modules found.
                            </p>
                        ) : (
                            filteredModules.map((mod) => {
                                const Icon = mod.icon;
                                const isActive = activeModuleId === mod.id;
                                return (
                                    <button
                                        key={mod.id}
                                        type="button"
                                        onClick={() => handleSelectModule(mod.id)}
                                        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all cursor-pointer ${
                                            isActive
                                                ? "bg-blue-600 text-white shadow-md shadow-blue-500/20"
                                                : "bg-transparent text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700/70"
                                        }`}
                                    >
                                        <div className="flex items-center gap-3 truncate">
                                            <Icon
                                                className={`w-5 h-5 shrink-0 ${
                                                    isActive
                                                        ? "text-white"
                                                        : "text-blue-600 dark:text-blue-400"
                                                }`}
                                            />
                                            <span className="truncate">{mod.title}</span>
                                        </div>
                                        <HiChevronRight
                                            className={`w-4 h-4 shrink-0 transition-transform ${
                                                isActive
                                                    ? "translate-x-0.5 opacity-100"
                                                    : "opacity-40"
                                            }`}
                                        />
                                    </button>
                                );
                            })
                        )}
                    </nav>
                </aside>

                {/* Right Column: Instruction Guide Panel */}
                <section
                    ref={contentScrollRef}
                    className="flex h-full min-h-0 flex-1 flex-col overflow-y-auto rounded-2xl border border-gray-200 bg-white p-5 sm:p-7 shadow-sm dark:border-gray-700 dark:bg-gray-800 space-y-6 scrollbar-thin scrollbar-thumb-gray-300 scrollbar-track-transparent dark:scrollbar-thumb-gray-600"
                >
                    {/* Title & Route Badge */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div>
                            <div className="flex items-center gap-2 mb-2">
                                <span className="px-2.5 py-1 text-xs font-mono font-semibold bg-blue-100 dark:bg-blue-950/80 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 rounded-lg">
                                    Route: {currentModule.route}
                                </span>
                                {currentModule.tabs && (
                                    <span className="px-2.5 py-1 text-xs font-medium bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/60 rounded-lg">
                                        {currentModule.tabs.length} Module Tabs
                                    </span>
                                )}
                            </div>
                            <h2 className="text-2xl font-bold flex items-center gap-2.5 text-gray-900 dark:text-white">
                                <CurrentIcon className="w-7 h-7 text-blue-600 dark:text-blue-400 shrink-0" />
                                {currentModule.title}
                            </h2>
                            <p className="text-sm text-gray-600 dark:text-gray-300 mt-1.5 leading-relaxed">
                                {currentModule.description}
                            </p>
                        </div>
                    </div>

                    <hr className="border-gray-200 dark:border-gray-700" />

                    {/* Role Access */}
                    <div>
                        <h3 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2.5">
                            Your Role Access
                        </h3>
                        <div className="flex flex-wrap gap-2">
                            <span className="rounded-full border border-green-300 bg-green-100 px-3 py-1 text-xs font-medium text-green-800 shadow-sm dark:border-green-700 dark:bg-green-950/60 dark:text-green-300">
                                {roleName || "Assigned role"} (You)
                            </span>
                        </div>
                    </div>

                    {/* Key Features */}
                    <div>
                        <h3 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2.5">
                            Key Features & Capabilities
                        </h3>
                        <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                            {currentModuleFeatures.map((feature, idx) => (
                                <li
                                    key={idx}
                                    className="p-3.5 bg-gray-50 dark:bg-gray-900/50 rounded-xl border border-gray-200 dark:border-gray-700 text-sm text-gray-700 dark:text-gray-200 flex items-start gap-2.5"
                                >
                                    <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-blue-400 mt-2 shrink-0" />
                                    <span>{feature}</span>
                                </li>
                            ))}
                        </ul>
                    </div>

                    <hr className="border-gray-200 dark:border-gray-700" />

                    {/* Sub-Tab Selector (for modules with multiple tabs/views) */}
                    {currentModule.tabs && currentModule.tabs.length > 0 && (
                        <div className="space-y-3">
                            <div className="flex items-center gap-2">
                                <HiFolderOpen className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                                <h3 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                                    Module Tabs & Sub-Views
                                </h3>
                            </div>

                            <div className="flex flex-wrap gap-2">
                                {currentModule.tabs.map((tab) => {
                                    const isTabSelected = currentSubTab?.tabId === tab.tabId;
                                    return (
                                        <button
                                            key={tab.tabId}
                                            type="button"
                                            onClick={() => setActiveSubTabId(tab.tabId)}
                                            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer border ${
                                                isTabSelected
                                                    ? "bg-blue-600 text-white border-blue-600 shadow-sm"
                                                    : "bg-gray-50 dark:bg-gray-900/60 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-700/60"
                                            }`}
                                        >
                                            {tab.tabName}
                                        </button>
                                    );
                                })}
                            </div>

                            {currentSubTab && (
                                <div className="rounded-xl border border-blue-200/80 bg-blue-50/70 p-4 dark:border-blue-800/50 dark:bg-blue-950/30">
                                    <p className="text-sm font-semibold text-blue-900 dark:text-blue-200">
                                        {currentSubTab.tabName}
                                    </p>
                                    <p className="mt-1 text-xs sm:text-sm text-blue-800/90 dark:text-blue-300/90 leading-relaxed">
                                        {currentSubTab.summary}
                                    </p>
                                </div>
                            )}
                        </div>
                    )}

                    {/* Detailed Step-by-Step Operation Guide */}
                    <div>
                        <h3 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-4">
                            {currentSubTab
                                ? `Step-by-Step Guide: ${currentSubTab.tabName}`
                                : "Step-by-Step Operation Guide"}
                        </h3>

                        {currentModule.id === "getting_started" ? (
                            <div className="space-y-3">
                                {stepsByPhase.map(({ phase, steps }) => (
                                    <details
                                        key={phase}
                                        name="getting-started-phase"
                                        className="group rounded-xl border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800"
                                    >
                                        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 font-semibold text-gray-800 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:text-gray-100 dark:hover:bg-gray-700/50">
                                            <span>{phase}</span>
                                            <HiChevronRight className="h-5 w-5 shrink-0 text-blue-600 transition-transform group-open:rotate-90 dark:text-blue-400" />
                                        </summary>
                                        <div className="space-y-4 border-t border-gray-200 p-4 dark:border-gray-700">
                                            {steps.map(renderStep)}
                                        </div>
                                    </details>
                                ))}
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {displayedSteps.map((step, index) => (
                                    <React.Fragment key={step.stepNumber}>
                                        {step.phase &&
                                            (index === 0 || displayedSteps[index - 1]?.phase !== step.phase) && (
                                                <div className="flex items-center gap-3 pt-3 first:pt-0">
                                                    <span className="rounded-full bg-blue-100 px-3 py-1 text-[11px] font-bold tracking-wide text-blue-800 dark:bg-blue-900/50 dark:text-blue-200">
                                                        {step.phase}
                                                    </span>
                                                    <div className="h-px flex-1 bg-gray-200 dark:bg-gray-700" />
                                                </div>
                                            )}
                                        {renderStep(step)}
                                    </React.Fragment>
                                ))}
                            </div>
                        )}
                    </div>
                </section>
            </div>
                </>
            )}
        </div>
    );
}