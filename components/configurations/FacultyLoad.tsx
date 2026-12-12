"use client"

import {
    Button,
    Card,
    HelperText,
    Label,
    Progress,
    Select,
    TextInput,
    Toast,
    ToastToggle,
} from "flowbite-react";
import {
    fetchFacultyLoadConfig,
    fetchUnitMultipliers,
    resetUnitMultiplierDefaults,
    updateFacultyLoad,
    updateOverloadMax,
    updateUnitMultiplier,
    updatePrepLimits,
    type UnitMultiplierApplyMode,
    type UnitMultiplierRecord,
} from "@/app/actions/system";
import { HiCheck, HiInbox } from "react-icons/hi2";
import { useEffect, useState } from "react";
import { HiExclamation, HiX } from "react-icons/hi";
import { useMsal } from "@azure/msal-react";

type UnitMultiplierDraft = {
    unit_multiplier_id: string;
    shs_lec: string;
    shs_lab: string;
    tertiary_lec: string;
    tertiary_lab: string;
    shs_lec_apply: UnitMultiplierApplyMode;
    shs_lab_apply: UnitMultiplierApplyMode;
    tertiary_lec_apply: UnitMultiplierApplyMode;
    tertiary_lab_apply: UnitMultiplierApplyMode;
};

const unitMultiplierValues = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

function getUnitMultiplierHelperText(value: string) {
    const multiplier = Number(value);
    if (!value || !Number.isFinite(multiplier)) {
        return "Choose a multiplier to see its teaching-time equivalent.";
    }

    const totalMinutes = multiplier * 60;
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    const timeParts = [];

    if (hours > 0) timeParts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
    if (minutes > 0) timeParts.push(`${minutes} ${minutes === 1 ? "minute" : "minutes"}`);

    return `1 unit = ${timeParts.join(" ")}`;
}

const unitMultiplierFields = [
    {
        key: "shs_lec",
        applyKey: "shs_lec_apply",
        label: "SHS Lecture",
        conditionalApply: "If Lab has entry",
    },
    {
        key: "shs_lab",
        applyKey: "shs_lab_apply",
        label: "SHS Laboratory",
        conditionalApply: "If Lec has entry",
    },
    {
        key: "tertiary_lec",
        applyKey: "tertiary_lec_apply",
        label: "Tertiary Lecture",
        conditionalApply: "If Lab has entry",
    },
    {
        key: "tertiary_lab",
        applyKey: "tertiary_lab_apply",
        label: "Tertiary Laboratory",
        conditionalApply: "If Lec has entry",
    },
] as const;

function toUnitMultiplierDraft(record: UnitMultiplierRecord): UnitMultiplierDraft {
    return {
        unit_multiplier_id: record.unit_multiplier_id,
        shs_lec: record.shs_lec === null ? "" : String(record.shs_lec),
        shs_lab: record.shs_lab === null ? "" : String(record.shs_lab),
        tertiary_lec: record.tertiary_lec === null ? "" : String(record.tertiary_lec),
        tertiary_lab: record.tertiary_lab === null ? "" : String(record.tertiary_lab),
        shs_lec_apply: record.shs_lec_apply,
        shs_lab_apply: record.shs_lab_apply,
        tertiary_lec_apply: record.tertiary_lec_apply,
        tertiary_lab_apply: record.tertiary_lab_apply,
    };
}

export default function FacultyLoad() {
    const { instance, accounts } = useMsal();
    const activeAccount = instance.getActiveAccount() || accounts[0];
    const username = activeAccount?.username;
    const [isLoading, setLoading] = useState(true);

    // --- Teaching Load Form States --- //
    const [ftMaxLoad, setFtMaxLoad] = useState<number>(0);
    const [ptflMaxLoad, setPtflMaxLoad] = useState<number>(0);
    const [ptMaxLoad, setPtMaxLoad] = useState<number>(0);
    const [loadError, setLoadError] = useState("");

    // --- Prep Limits Form States --- //
    const [ftMaxSubjects, setFtMaxSubjects] = useState<number>(0);
    const [ptflMaxSubjects, setPtflMaxSubjects] = useState<number>(0);
    const [ptMaxSubjects, setPtMaxSubjects] = useState<number>(0);
    const [prepError, setPrepError] = useState("");

    // --- Overloading Form States --- //
    const [maxOverloadUnits, setMaxOverloadUnits] = useState<number>(0);
    const [overloadError, setOverloadError] = useState("");

    // --- Unit Multiplier Form States --- //
    const [unitMultipliers, setUnitMultipliers] = useState<UnitMultiplierDraft[]>([]);
    const [initialUnitMultipliers, setInitialUnitMultipliers] = useState<UnitMultiplierDraft[]>([]);
    const [unitMultiplierLoading, setUnitMultiplierLoading] = useState(true);
    const [savingUnitMultiplierId, setSavingUnitMultiplierId] = useState<string | null>(null);
    const [isResettingUnitMultipliers, setIsResettingUnitMultipliers] = useState(false);

    // --- Initial Baseline States (For Unchanged Detection) --- //
    const [initialLoad, setInitialLoad] = useState({ ft: 0, ptfl: 0, pt: 0 });
    const [initialPrep, setInitialPrep] = useState({ ft: 0, ptfl: 0, pt: 0 });
    const [initialOverload, setInitialOverload] = useState<number>(0);

    // --- Toast Constants --- //
    const [showToast, setShowToast] = useState(false);
    const [toastType, setToastType] = useState("");
    const [toastMessage, setToastMessage] = useState("");
    const [showToastTimer, setShowToastTimer] = useState(false);
    const [progress, setProgress] = useState(0);

    // --- Computed Change Trackers --- //
    const isLoadUnchanged =
        Number(ftMaxLoad) === initialLoad.ft &&
        Number(ptflMaxLoad) === initialLoad.ptfl &&
        Number(ptMaxLoad) === initialLoad.pt;

    const isPrepUnchanged =
        Number(ftMaxSubjects) === initialPrep.ft &&
        Number(ptflMaxSubjects) === initialPrep.ptfl &&
        Number(ptMaxSubjects) === initialPrep.pt;

    const isOverloadUnchanged = Number(maxOverloadUnits) === initialOverload;

    /**************
     *  FUNCTIONS *
     **************/

    /** --- Validation Handlers --- **/

    const handleLoadChange = (
        rawValue: string,
        setter: (val: number) => void
    ) => {
        // Strip out decimals, negative signs, and any non-digit characters
        const numericVal = rawValue.replace(/[^0-9]/g, "");
        // Strip leading zeros unless it's just '0'
        const cleaned = numericVal.replace(/^0+(?=\d)/, "");
        const num = cleaned === "" ? 0 : Number(cleaned);

        setter(num);
        if (num < 1 || num > 30) {
            setLoadError("Values must be between 1 and 30.");
        } else {
            setLoadError("");
        }
    };

    const handlePrepChange = (
        rawValue: string,
        setter: (val: number) => void
    ) => {
        const numericVal = rawValue.replace(/[^0-9]/g, "");
        const cleaned = numericVal.replace(/^0+(?=\d)/, "");
        const num = cleaned === "" ? 0 : Number(cleaned);

        setter(num);
        if (num < 1 || num > 10) {
            setPrepError("Values must be between 1 and 10.");
        } else {
            setPrepError("");
        }
    };

    const handleOverloadChange = (rawValue: string) => {
        const numericVal = rawValue.replace(/[^0-9]/g, "");
        const cleaned = numericVal.replace(/^0+(?=\d)/, "");
        const num = cleaned === "" ? 0 : Number(cleaned);

        setMaxOverloadUnits(num);
        if (num < 0 || num > 10) {
            setOverloadError("Value must be between 0 and 10.");
        } else {
            setOverloadError("");
        }
    };

    // Prevent typing decimals, minus, or exponential characters
    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if ([".", ",", "e", "E", "-", "+"].includes(e.key)) {
            e.preventDefault();
        }
    };

    /** --- CRUD / Server Actions --- **/

    async function getFacultyLoadConfig() {
        setLoading(true);

        const response = await fetchFacultyLoadConfig();

        if (response.success && response.data && response.data.length > 0) {
            const config = response.data[0];

            const ftL = config.faculty_load?.full_time ?? 0;
            const ptflL = config.faculty_load?.part_time_full_load ?? 0;
            const ptL = config.faculty_load?.part_time ?? 0;

            const ftP = config.prep_limits?.full_time ?? 0;
            const ptflP = config.prep_limits?.part_time_full_load ?? 0;
            const ptP = config.prep_limits?.part_time ?? 0;

            const ov = config.overload_max ?? 0;

            setFtMaxLoad(ftL);
            setPtflMaxLoad(ptflL);
            setPtMaxLoad(ptL);

            setFtMaxSubjects(ftP);
            setPtflMaxSubjects(ptflP);
            setPtMaxSubjects(ptP);

            setMaxOverloadUnits(ov);

            setInitialLoad({ ft: ftL, ptfl: ptflL, pt: ptL });
            setInitialPrep({ ft: ftP, ptfl: ptflP, pt: ptP });
            setInitialOverload(ov);

            setLoading(false);
        } else {
            setToastMessage(
                response?.error ??
                "[fetchFacultyLoadConfig]: An unexpected error occurred",
            );
            setToastType("error");
            setShowToast(true);
            setLoading(false);
        }
    }

    async function getUnitMultipliers() {
        setUnitMultiplierLoading(true);
        const response = await fetchUnitMultipliers();

        if (response.success) {
            const drafts = response.data.map(toUnitMultiplierDraft);
            setUnitMultipliers(drafts);
            setInitialUnitMultipliers(drafts);
        } else {
            setToastMessage(response.error ?? "Failed to fetch unit multipliers.");
            setToastType("error");
            setShowToast(true);
        }

        setUnitMultiplierLoading(false);
    }

    function hasUnitMultiplierChanged(draft: UnitMultiplierDraft) {
        const initial = initialUnitMultipliers.find(
            (item) => item.unit_multiplier_id === draft.unit_multiplier_id,
        );

        return initial
            ? unitMultiplierFields.some(
                  ({ key, applyKey }) =>
                      draft[key] !== initial[key] || draft[applyKey] !== initial[applyKey],
              )
            : false;
    }

    function isValidUnitMultiplierDraft(draft: UnitMultiplierDraft) {
        return unitMultiplierFields.every(({ key }) => {
            const value = draft[key].trim();
            const number = Number(value);
            return (
                value === "" ||
                (Number.isFinite(number) && unitMultiplierValues.includes(number))
            );
        });
    }

    function handleUnitMultiplierChange(
        id: string,
        field: keyof Omit<UnitMultiplierDraft, "unit_multiplier_id">,
        value: string,
    ) {
        setUnitMultipliers((current) =>
            current.map((draft) =>
                draft.unit_multiplier_id === id ? { ...draft, [field]: value } : draft,
            ),
        );
    }

    async function handleSaveUnitMultiplier(draft: UnitMultiplierDraft) {
        if (!isValidUnitMultiplierDraft(draft) || !hasUnitMultiplierChanged(draft)) return;

        const toNullableNumber = (value: string) =>
            value.trim() === "" ? null : Number(value);

        setSavingUnitMultiplierId(draft.unit_multiplier_id);
        const response = await updateUnitMultiplier({
            unitMultiplierId: draft.unit_multiplier_id,
            shsLec: toNullableNumber(draft.shs_lec),
            shsLab: toNullableNumber(draft.shs_lab),
            tertiaryLec: toNullableNumber(draft.tertiary_lec),
            tertiaryLab: toNullableNumber(draft.tertiary_lab),
            shsLecApply: draft.shs_lec_apply,
            shsLabApply: draft.shs_lab_apply,
            tertiaryLecApply: draft.tertiary_lec_apply,
            tertiaryLabApply: draft.tertiary_lab_apply,
        });

        if (response.success) {
            setInitialUnitMultipliers((current) =>
                current.map((item) =>
                    item.unit_multiplier_id === draft.unit_multiplier_id ? draft : item,
                ),
            );
            setToastMessage("Unit multipliers saved successfully.");
            setToastType("success");
            toastTimer();
        } else {
            setToastMessage(response.error ?? "Failed to save unit multipliers.");
            setToastType("error");
            setShowToast(true);
        }

        setSavingUnitMultiplierId(null);
    }

    async function handleResetUnitMultipliers() {
        setIsResettingUnitMultipliers(true);
        const response = await resetUnitMultiplierDefaults();

        if (response.success) {
            const resetDrafts = unitMultipliers.map((draft): UnitMultiplierDraft => ({
                ...draft,
                shs_lec: "1",
                shs_lab: "1",
                tertiary_lec: "1",
                tertiary_lab: "1",
                shs_lec_apply: "Always",
                shs_lab_apply: "Always",
                tertiary_lec_apply: "Always",
                tertiary_lab_apply: "Always",
            }));
            setUnitMultipliers(resetDrafts);
            setInitialUnitMultipliers(resetDrafts);
            setToastMessage("Unit multipliers reset to defaults.");
            setToastType("success");
            toastTimer();
        } else {
            setToastMessage(response.error ?? "Failed to reset unit multipliers.");
            setToastType("error");
            setShowToast(true);
        }

        setIsResettingUnitMultipliers(false);
    }

    async function handleSaveLoadConfig() {
        if (loadError || isLoadUnchanged) return;

        const response = await updateFacultyLoad({
            userEmail: username ?? "",
            fullTime: Number(ftMaxLoad),
            partTimeFullLoad: Number(ptflMaxLoad),
            partTime: Number(ptMaxLoad),
        });

        if (response.success) {
            setInitialLoad({
                ft: Number(ftMaxLoad),
                ptfl: Number(ptflMaxLoad),
                pt: Number(ptMaxLoad),
            });
            setToastMessage("Teaching Load parameters saved successfully");
            setToastType("success");
            toastTimer();
        } else {
            setToastMessage(
                response?.error ?? "[UpdateLoadConfig]: An unexpected error occurred",
            );
            setToastType("error");
            setShowToast(true);
        }
    }

    async function handleSavePrepConfig() {
        if (prepError || isPrepUnchanged) return;

        const response = await updatePrepLimits({
            userEmail: username ?? "",
            fullTime: Number(ftMaxSubjects),
            partTimeFullLoad: Number(ptflMaxSubjects),
            partTime: Number(ptMaxSubjects),
        });

        if (response.success) {
            setInitialPrep({
                ft: Number(ftMaxSubjects),
                ptfl: Number(ptflMaxSubjects),
                pt: Number(ptMaxSubjects),
            });
            setToastMessage("Prep Limits configurations saved successfully");
            setToastType("success");
            toastTimer();
        } else {
            setToastMessage(
                response?.error ?? "[UpdatePrepConfig]: An unexpected error occurred",
            );
            setToastType("error");
            setShowToast(true);
        }
    }

    async function handleSaveOverloadConfig() {
        if (overloadError || isOverloadUnchanged) return;

        const response = await updateOverloadMax({
            userEmail: username ?? "",
            overloadMax: Number(maxOverloadUnits),
        });

        if (response.success) {
            setInitialOverload(Number(maxOverloadUnits));
            setToastMessage("Overloading parameters saved successfully");
            setToastType("success");
            toastTimer();
        } else {
            setToastMessage(
                response?.error ??
                "[UpdateOverloadConfig]: An unexpected error occurred",
            );
            setToastType("error");
            setShowToast(true);
        }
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

    useEffect(() => {
        getFacultyLoadConfig();
        getUnitMultipliers();
    }, []);

    return (
        <>
            {showToast && (
                <div className="fixed right-5 bottom-5 z-50 rounded-lg border border-gray-500/30">
                    <Toast>
                        <div
                            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                                toastType == "success"
                                    ? "bg-green-100 text-green-500 dark:bg-green-800 dark:text-green-200"
                                    : toastType == "warning"
                                        ? "bg-yellow-100 text-yellow-500 dark:bg-yellow-800 dark:text-yellow-200"
                                        : "bg-red-100 text-red-500 dark:bg-red-800 dark:text-red-200"
                            }`}
                        >
                            {toastType == "success" && <HiCheck className="h-5 w-5" />}
                            {toastType == "warning" && (
                                <HiExclamation className="h-5 w-5" />
                            )}
                            {toastType == "error" && <HiX className="h-5 w-5" />}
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

            <Card
                className={`${isLoading ? "pointer-events-none opacity-50" : ""} mb-6 w-full`}
            >
                <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
                    {/* --- Teaching Load Parameters --- */}
                    <div className="min-w-0">
                        <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                            Teaching Load Parameters
                        </h3>
                        <form
                            className="flex flex-col gap-4"
                            onSubmit={(e) => e.preventDefault()}
                        >
                            <div>
                                <div className="mb-2 block">
                                    <Label htmlFor="ft_max_load">
                                        Full-Time (FT) Max Load (Max: 30)
                                    </Label>
                                </div>
                                <TextInput
                                    id="ft_max_load"
                                    type="number"
                                    min={1}
                                    max={30}
                                    value={ftMaxLoad === 0 ? "" : ftMaxLoad}
                                    onChange={(e) => handleLoadChange(e.target.value, setFtMaxLoad)}
                                    onKeyDown={handleKeyDown}
                                    color={loadError ? "failure" : "gray"}
                                    required
                                />
                            </div>

                            <div>
                                <div className="mb-2 block">
                                    <Label htmlFor="ptfl_max_load">
                                        Part-Time Full Load (PTFL) (Max: 30)
                                    </Label>
                                </div>
                                <TextInput
                                    id="ptfl_max_load"
                                    type="number"
                                    min={1}
                                    max={30}
                                    value={ptflMaxLoad === 0 ? "" : ptflMaxLoad}
                                    onChange={(e) => handleLoadChange(e.target.value, setPtflMaxLoad)}
                                    onKeyDown={handleKeyDown}
                                    color={loadError ? "failure" : "gray"}
                                    required
                                />
                            </div>

                            <div>
                                <div className="mb-2 block">
                                    <Label htmlFor="pt_max_load">Part-Time (PT) (Max: 30)</Label>
                                </div>
                                <TextInput
                                    id="pt_max_load"
                                    type="number"
                                    min={1}
                                    max={30}
                                    value={ptMaxLoad === 0 ? "" : ptMaxLoad}
                                    onChange={(e) => handleLoadChange(e.target.value, setPtMaxLoad)}
                                    onKeyDown={handleKeyDown}
                                    color={loadError ? "failure" : "gray"}
                                    required
                                />
                            </div>

                            {loadError && (
                                <p className="text-sm font-medium text-red-600">{loadError}</p>
                            )}

                            <div>
                                <Button
                                    onClick={handleSaveLoadConfig}
                                    disabled={Boolean(loadError) || isLoading || isLoadUnchanged}
                                    className="w-full"
                                >
                                    <HiInbox className="mr-2 h-5 w-5" />
                                    Save Load Configuration
                                </Button>
                            </div>
                        </form>
                    </div>

                    {/* --- Prep Limits --- */}
                    <div className="min-w-0">
                        <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                            Prep Limits (Number of Subjects)
                        </h3>
                        <form
                            className="flex flex-col gap-4"
                            onSubmit={(e) => e.preventDefault()}
                        >
                            <div>
                                <div className="mb-2 block">
                                    <Label htmlFor="ft_max_subjects">
                                        Full-Time (FT) Max Subjects (Max: 10)
                                    </Label>
                                </div>
                                <TextInput
                                    id="ft_max_subjects"
                                    type="number"
                                    min={1}
                                    max={10}
                                    value={ftMaxSubjects === 0 ? "" : ftMaxSubjects}
                                    onChange={(e) => handlePrepChange(e.target.value, setFtMaxSubjects)}
                                    onKeyDown={handleKeyDown}
                                    color={prepError ? "failure" : "gray"}
                                    required
                                />
                            </div>

                            <div>
                                <div className="mb-2 block">
                                    <Label htmlFor="ptfl_max_subjects">
                                        Part-Time Full Load (PTFL) Max Subjects (Max: 10)
                                    </Label>
                                </div>
                                <TextInput
                                    id="ptfl_max_subjects"
                                    type="number"
                                    min={1}
                                    max={10}
                                    value={ptflMaxSubjects === 0 ? "" : ptflMaxSubjects}
                                    onChange={(e) => handlePrepChange(e.target.value, setPtflMaxSubjects)}
                                    onKeyDown={handleKeyDown}
                                    color={prepError ? "failure" : "gray"}
                                    required
                                />
                            </div>

                            <div>
                                <div className="mb-2 block">
                                    <Label htmlFor="pt_max_subjects">
                                        Part-Time (PT) Max Subjects (Max: 10)
                                    </Label>
                                </div>
                                <TextInput
                                    id="pt_max_subjects"
                                    type="number"
                                    min={1}
                                    max={10}
                                    value={ptMaxSubjects === 0 ? "" : ptMaxSubjects}
                                    onChange={(e) => handlePrepChange(e.target.value, setPtMaxSubjects)}
                                    onKeyDown={handleKeyDown}
                                    color={prepError ? "failure" : "gray"}
                                    required
                                />
                            </div>

                            {prepError && (
                                <p className="text-sm font-medium text-red-600">{prepError}</p>
                            )}

                            <div>
                                <Button
                                    onClick={handleSavePrepConfig}
                                    disabled={Boolean(prepError) || isLoading || isPrepUnchanged}
                                    className="w-full"
                                >
                                    <HiInbox className="mr-2 h-5 w-5" />
                                    Save Prep Configuration
                                </Button>
                            </div>
                        </form>
                    </div>

                    {/* --- Overloading Parameters --- */}
                    <div className="min-w-0">
                        <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                            Overloading Parameters
                        </h3>
                        <form
                            className="flex flex-col gap-4"
                            onSubmit={(e) => e.preventDefault()}
                        >
                            <div>
                                <div className="mb-2 block">
                                    <Label htmlFor="max_overload_units">
                                        Maximum Units Above Load Limit (Max: 10)
                                    </Label>
                                </div>
                                <TextInput
                                    id="max_overload_units"
                                    type="number"
                                    min={0}
                                    max={10}
                                    value={maxOverloadUnits === 0 ? "" : maxOverloadUnits}
                                    onChange={(e) => handleOverloadChange(e.target.value)}
                                    onKeyDown={handleKeyDown}
                                    color={overloadError ? "failure" : "gray"}
                                    required
                                />
                                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                                    Maximum additional units a teacher can take beyond their
                                    standard load limit
                                </p>
                            </div>

                            {overloadError && (
                                <p className="text-sm font-medium text-red-600">
                                    {overloadError}
                                </p>
                            )}

                            <div>
                                <Button
                                    onClick={handleSaveOverloadConfig}
                                    disabled={
                                        Boolean(overloadError) || isLoading || isOverloadUnchanged
                                    }
                                    className="w-fit"
                                >
                                    <HiInbox className="mr-2 h-5 w-5" />
                                    Save Overload Configuration
                                </Button>
                            </div>
                        </form>
                    </div>
                </div>
            </Card>

            <Card
                className={`${unitMultiplierLoading ? "pointer-events-none opacity-50" : ""} w-full`}
            >
                <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
                    <div>
                        <h3 className="text-lg font-bold text-gray-900 dark:text-white">
                            Unit Multipliers
                        </h3>
                        <p className="text-sm text-gray-500 dark:text-gray-400">
                            Set how each SHS or tertiary lecture/lab unit converts to teaching time, and when its multiplier applies.
                        </p>
                    </div>
                    <Button
                        color="light"
                        onClick={handleResetUnitMultipliers}
                        disabled={
                            unitMultiplierLoading ||
                            unitMultipliers.length === 0 ||
                            savingUnitMultiplierId !== null ||
                            isResettingUnitMultipliers
                        }
                    >
                        {isResettingUnitMultipliers ? "Resetting..." : "Reset to Defaults"}
                    </Button>
                </div>

                {unitMultiplierLoading ? (
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                        Loading unit multipliers...
                    </p>
                ) : unitMultipliers.length === 0 ? (
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                        No unit multiplier records found.
                    </p>
                ) : (
                    <div className="flex flex-col gap-6">
                        {unitMultipliers.map((draft, index) => {
                            const isValid = isValidUnitMultiplierDraft(draft);
                            const hasChanged = hasUnitMultiplierChanged(draft);
                            const isSaving = savingUnitMultiplierId === draft.unit_multiplier_id;

                            return (
                                <div
                                    key={draft.unit_multiplier_id}
                                    className="rounded-lg border border-gray-200 p-4 dark:border-gray-700"
                                >
                                    <h4 className="mb-4 font-semibold text-gray-900 dark:text-white">
                                        Multiplier Set {index + 1}
                                    </h4>
                                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                                        {unitMultiplierFields.map(
                                            ({ key, applyKey, label, conditionalApply }) => {
                                                const value = draft[key].trim();
                                                const number = Number(value);
                                                const isInvalid =
                                                    value !== "" &&
                                                    (!Number.isFinite(number) ||
                                                        !unitMultiplierValues.includes(number));

                                                return (
                                                    <div key={key}>
                                                        <div className="mb-2 block">
                                                            <Label
                                                                htmlFor={`unit_multiplier_${draft.unit_multiplier_id}_${key}`}
                                                            >
                                                                {label}
                                                            </Label>
                                                        </div>
                                                        <Select
                                                            id={`unit_multiplier_${draft.unit_multiplier_id}_${key}`}
                                                            value={draft[key]}
                                                            onChange={(e) =>
                                                                handleUnitMultiplierChange(
                                                                    draft.unit_multiplier_id,
                                                                    key,
                                                                    e.target.value,
                                                                )
                                                            }
                                                            color={isInvalid ? "failure" : "gray"}
                                                            disabled={
                                                                draft[applyKey] === "Disabled" ||
                                                                savingUnitMultiplierId !== null ||
                                                                isResettingUnitMultipliers
                                                            }
                                                        >
                                                            <option value="">Not set</option>
                                                            {value !== "" && isInvalid && (
                                                                <option value={draft[key]} disabled>
                                                                    {draft[key]} (not an available increment)
                                                                </option>
                                                            )}
                                                            {unitMultiplierValues.map((multiplier) => (
                                                                <option key={multiplier} value={String(multiplier)}>
                                                                    {multiplier}
                                                                </option>
                                                            ))}
                                                        </Select>
                                                        <HelperText className="mt-1">
                                                            {getUnitMultiplierHelperText(draft[key])}
                                                        </HelperText>
                                                        <div className="mt-2">
                                                            <Label
                                                                htmlFor={`unit_multiplier_${draft.unit_multiplier_id}_${applyKey}`}
                                                            >
                                                                Apply multiplier
                                                            </Label>
                                                            <Select
                                                                id={`unit_multiplier_${draft.unit_multiplier_id}_${applyKey}`}
                                                                value={draft[applyKey]}
                                                                onChange={(e) =>
                                                                    handleUnitMultiplierChange(
                                                                        draft.unit_multiplier_id,
                                                                        applyKey,
                                                                        e.target.value as UnitMultiplierApplyMode,
                                                                    )
                                                                }
                                                                disabled={
                                                                    savingUnitMultiplierId !== null ||
                                                                    isResettingUnitMultipliers
                                                                }
                                                            >
                                                                <option value="Always">
                                                                    Always
                                                                </option>
                                                                <option value={conditionalApply}>
                                                                    {conditionalApply}
                                                                </option>
                                                                <option value="Disabled">
                                                                    Disabled
                                                                </option>
                                                            </Select>
                                                        </div>
                                                    </div>
                                                );
                                            },
                                        )}
                                    </div>
                                    {!isValid && (
                                        <p className="mt-3 text-sm font-medium text-red-600">
                                            Choose 0.5 to 2 in 0.25 increments, or leave it unset.
                                        </p>
                                    )}
                                    <div className="mt-4">
                                        <Button
                                            onClick={() => handleSaveUnitMultiplier(draft)}
                                            disabled={
                                                !isValid ||
                                                !hasChanged ||
                                                unitMultiplierLoading ||
                                                savingUnitMultiplierId !== null ||
                                                isResettingUnitMultipliers
                                            }
                                        >
                                            <HiInbox className="mr-2 h-5 w-5" />
                                            {isSaving ? "Saving..." : "Save Multipliers"}
                                        </Button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </Card>
        </>
    );
}