"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import {
  AlertBanner,
  Avatar,
  Badge,
  Button,
  Card,
  Input,
  Select,
  Switch,
  ToastContainer,
} from "@/components/ui";
import type { SelectOption, ToastItem } from "@/components/ui";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { useActiveGroup, useIsDesktop } from "@/components/shell";
import type { ExpenseResource } from "@/dto/expenses";
import type { UserGroupBalanceResource as UserGroupBalanceSummary } from "@/dto/group-members";
import { downloadExpensesReport } from "@/utils/export";
import {
  SUPPORTED_CURRENCIES,
  getCurrencyMinorDigits,
  getCurrencySymbol,
  parseCurrencyInputToMinorUnits,
} from "@/utils/money";
import type {
  SecuritySessionsResource as SecuritySessionsData,
  SettlementHandleResource as SettlementHandleItem,
} from "@/dto/settings";
import { PROVIDER_LABELS } from "./constants";
import type { SettingsUserProfile } from "./types";
import { AccountDangerZone } from "./AccountDangerZone";
import { MobileSettingsView } from "./MobileSettingsView";
import { SecuritySessionsCard } from "./SecuritySessionsCard";
import { SettlementHandleModal } from "./SettlementHandleModal";
import { SettlementHandlesCard } from "./SettlementHandlesCard";

export interface SettingsClientProps {
  initialProfile: SettingsUserProfile;
  initialSettlementHandles?: SettlementHandleItem[];
  groupCount?: number;
  balances: UserGroupBalanceSummary[];
  initialSecurity?: SecuritySessionsData;
  loadError?: string | null;
}

const BASE_TIMEZONE_OPTIONS: SelectOption[] = [
  { value: "America/Los_Angeles", label: "America/Los_Angeles (PST)" },
  { value: "America/Denver", label: "America/Denver (MST)" },
  { value: "America/Chicago", label: "America/Chicago (CST)" },
  { value: "America/New_York", label: "America/New_York (EST)" },
  { value: "UTC", label: "UTC (Coordinated Universal Time)" },
  { value: "Europe/London", label: "Europe/London (GMT)" },
  { value: "Europe/Paris", label: "Europe/Paris (CET)" },
  { value: "Asia/Dubai", label: "Asia/Dubai (GST)" },
  { value: "Asia/Singapore", label: "Asia/Singapore (SGT)" },
  { value: "Asia/Makassar", label: "Asia/Makassar (WITA)" },
  { value: "Asia/Tokyo", label: "Asia/Tokyo (JST)" },
  { value: "Australia/Sydney", label: "Australia/Sydney (AEST)" },
];

const CURRENCY_OPTIONS: SelectOption[] = SUPPORTED_CURRENCIES.map((c) => ({
  value: c.code,
  label: c.label,
}));

function formatMinorUnitsForInput(
  cents: number | null | undefined,
  currency: string,
): string {
  if (cents === null || cents === undefined || !Number.isFinite(cents)) {
    return "";
  }
  const digits = getCurrencyMinorDigits(currency);
  return (Math.trunc(cents) / 10 ** digits).toFixed(digits);
}

function formatMemberSinceLabel(isoString: string): string {
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return "Member";
  return `Member since ${new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed)}`;
}

async function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read selected image."));
    reader.onload = () => {
      const dataUrl = String(reader.result ?? "");
      const img = new Image();
      img.onerror = () => reject(new Error("Unsupported image format."));
      img.onload = () => {
        const maxDim = 160;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

function normalizeSavedProfile(raw: unknown): SettingsUserProfile | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Record<string, unknown>;
  const rawPrefs = (candidate.notificationPrefs ?? {}) as Record<
    string,
    unknown
  >;
  return {
    ...(candidate as unknown as SettingsUserProfile),
    notificationPrefs: {
      new_expense_added: Boolean(
        rawPrefs.new_expense_added ?? rawPrefs.newExpenseAdded ?? true,
      ),
      settlement_recorded: Boolean(
        rawPrefs.settlement_recorded ?? rawPrefs.settlementRecorded ?? true,
      ),
      cycle_close_reminder: Boolean(
        rawPrefs.cycle_close_reminder ?? rawPrefs.cycleCloseReminder ?? true,
      ),
      monthly_summary_digest: Boolean(
        rawPrefs.monthly_summary_digest ?? rawPrefs.monthlySummaryDigest ?? true,
      ),
    },
  };
}

export function SettingsClient({
  initialProfile,
  initialSettlementHandles = [],
  groupCount = 0,
  balances,
  initialSecurity,
  loadError = null,
}: SettingsClientProps) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const { updateUserPreferences } = useActiveGroup();

  const [savedSnapshot, setSavedSnapshot] =
    React.useState<SettingsUserProfile>(initialProfile);

  // Profile & Identity state
  const [fullName, setFullName] = React.useState(initialProfile.fullName);
  const [avatarUrl, setAvatarUrl] = React.useState<string | null>(
    initialProfile.avatarUrl,
  );
  const [phoneNumber, setPhoneNumber] = React.useState(
    initialProfile.phoneNumber ?? "",
  );
  const [timezone, setTimezone] = React.useState(
    initialProfile.timezone || "America/Los_Angeles",
  );

  // Display Currency & Personal Budget state
  const [displayCurrency, setDisplayCurrency] = React.useState(
    initialProfile.displayCurrency || "USD",
  );
  const [personalShareCapInput, setPersonalShareCapInput] = React.useState(
    formatMinorUnitsForInput(
      initialProfile.personalShareCapCents,
      initialProfile.displayCurrency || "USD",
    ),
  );
  const [autoIncludeInExpenses, setAutoIncludeInExpenses] = React.useState(
    initialProfile.autoIncludeInExpenses,
  );

  // Notifications state (4 v2 switches)
  const [newExpenseAdded, setNewExpenseAdded] = React.useState(
    initialProfile.notificationPrefs.new_expense_added,
  );
  const [settlementRecorded, setSettlementRecorded] = React.useState(
    initialProfile.notificationPrefs.settlement_recorded,
  );
  const [cycleCloseReminder, setCycleCloseReminder] = React.useState(
    initialProfile.notificationPrefs.cycle_close_reminder,
  );
  const [monthlySummaryDigest, setMonthlySummaryDigest] = React.useState(
    initialProfile.notificationPrefs.monthly_summary_digest,
  );

  // Settlement Handles state
  const [settlementHandles, setSettlementHandles] = React.useState<
    SettlementHandleItem[]
  >(initialSettlementHandles);
  const [busyHandleId, setBusyHandleId] = React.useState<string | null>(null);
  const [handleModal, setHandleModal] = React.useState<{
    open: boolean;
    mode: "add" | "edit";
    handle: SettlementHandleItem | null;
  }>({
    open: false,
    mode: "add",
    handle: null,
  });

  // Form submission & validation state
  const [touched, setTouched] = React.useState<Record<string, boolean>>({});
  const [isSaving, setIsSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const toastCounterRef = React.useRef(0);
  const settingsHeadingRef = React.useRef<HTMLHeadingElement>(null);
  const avatarInputRef = React.useRef<HTMLInputElement>(null);
  const fullNameInputRef = React.useRef<HTMLInputElement>(null);
  const phoneInputRef = React.useRef<HTMLInputElement>(null);
  const personalCapInputRef = React.useRef<HTMLInputElement>(null);
  const isSavingRef = React.useRef(false);
  const isHandleActionBusyRef = React.useRef(false);
  const emailInputId = React.useId();

  const resolvedSecurity = React.useMemo<SecuritySessionsData>(
    () =>
      initialSecurity ?? {
        sso: {
          googleConnected: false,
          email: initialProfile.email,
          providerLabel: "Email & Magic Link",
          statusLabel: "Active",
          twoFactorEnforced: false,
        },
        passkeys: [],
        sessions: [
          {
            id: `session-current-${initialProfile.id.slice(0, 8)}`,
            deviceLabel: "Web Browser · Current Session",
            browser: "Browser",
            os: "Desktop",
            deviceType: "desktop",
            location: "Current session",
            ipAddress: "127.0.0.1",
            createdAt: initialProfile.createdAt,
            lastActiveAt: new Date().toISOString(),
            isCurrent: true,
          },
        ],
      },
    [initialProfile.createdAt, initialProfile.email, initialProfile.id, initialSecurity],
  );

  const pushToast = React.useCallback((toast: Omit<ToastItem, "id">) => {
    toastCounterRef.current += 1;
    setToasts((prev) => [
      ...prev,
      { ...toast, id: `settings-toast-${toastCounterRef.current}` },
    ]);
  }, []);

  const dismissToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const timezoneOptions = React.useMemo<SelectOption[]>(() => {
    if (
      !timezone ||
      BASE_TIMEZONE_OPTIONS.some((opt) => opt.value === timezone)
    ) {
      return BASE_TIMEZONE_OPTIONS;
    }
    return [{ value: timezone, label: timezone }, ...BASE_TIMEZONE_OPTIONS];
  }, [timezone]);

  const trimmedPhone = phoneNumber.trim();

  // Validation
  const nameError =
    touched.fullName && fullName.trim().length < 2
      ? "Enter your full name (at least 2 characters)."
      : touched.fullName && fullName.trim().length > 100
        ? "Full name must be 100 characters or fewer."
        : undefined;

  const phoneError = React.useMemo(() => {
    if (!touched.phoneNumber || !trimmedPhone) return undefined;
    const digits = trimmedPhone.replace(/\D/g, "");
    if (digits.length < 7 || digits.length > 15) {
      return "Enter a valid phone number (7 to 15 digits).";
    }
    return undefined;
  }, [touched.phoneNumber, trimmedPhone]);

  const parsedPersonalShareCap = React.useMemo(() => {
    const trimmed = personalShareCapInput.trim();
    if (!trimmed) return { valid: true, cents: null as number | null };
    const cents = parseCurrencyInputToMinorUnits(trimmed, displayCurrency);
    return {
      valid: cents !== null,
      cents,
    };
  }, [displayCurrency, personalShareCapInput]);

  const capError =
    touched.personalCap && !parsedPersonalShareCap.valid
      ? `Enter a valid non-negative ${displayCurrency} amount (e.g. ${getCurrencyMinorDigits(displayCurrency) === 0 ? "160000" : "1600.00"}).`
      : undefined;

  const isDirty = React.useMemo(() => {
    const savedCapStr = formatMinorUnitsForInput(
      savedSnapshot.personalShareCapCents,
      savedSnapshot.displayCurrency || "USD",
    );
    return (
      fullName !== savedSnapshot.fullName ||
      avatarUrl !== savedSnapshot.avatarUrl ||
      trimmedPhone !== (savedSnapshot.phoneNumber ?? "") ||
      timezone !== savedSnapshot.timezone ||
      displayCurrency !== savedSnapshot.displayCurrency ||
      personalShareCapInput.trim() !== savedCapStr ||
      autoIncludeInExpenses !== savedSnapshot.autoIncludeInExpenses ||
      newExpenseAdded !== savedSnapshot.notificationPrefs.new_expense_added ||
      settlementRecorded !==
        savedSnapshot.notificationPrefs.settlement_recorded ||
      cycleCloseReminder !==
        savedSnapshot.notificationPrefs.cycle_close_reminder ||
      monthlySummaryDigest !==
        savedSnapshot.notificationPrefs.monthly_summary_digest
    );
  }, [
    autoIncludeInExpenses,
    avatarUrl,
    cycleCloseReminder,
    displayCurrency,
    fullName,
    monthlySummaryDigest,
    newExpenseAdded,
    personalShareCapInput,
    savedSnapshot,
    settlementRecorded,
    timezone,
    trimmedPhone,
  ]);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      pushToast({
        tone: "error",
        title: "Invalid image file",
        description: "Select a PNG, JPEG, WebP, or GIF image for your avatar.",
      });
      return;
    }
    try {
      const compressed = await compressAvatarFile(file);
      setAvatarUrl(compressed);
      pushToast({
        tone: "info",
        title: "Photo ready",
        description: "Click Save Changes to apply your new profile photo.",
      });
    } catch {
      pushToast({
        tone: "error",
        title: "Unable to process photo",
        description: "Try choosing a smaller PNG or JPEG image.",
      });
    }
  };

  const handleExport = async (format: "csv" | "json") => {
    try {
      const response = await fetch("/api/settings/report");
      const payload = (await response.json().catch(() => ({}))) as {
        data?: { expenses?: ExpenseResource[] };
        meta?: { truncated?: boolean; totalCount?: number };
        error?: string;
      };

      if (!response.ok || !payload.data?.expenses) {
        pushToast({
          tone: "error",
          title: "Export failed",
          description:
            payload.error ||
            `Unable to export ${format.toUpperCase()} ledger archive.`,
        });
        return;
      }

      downloadExpensesReport({
        scopeLabel: "all-groups",
        cycleSlug: "archive",
        expenses: payload.data.expenses,
        format,
        filename: `ledgersplit-export.${format}`,
      });

      pushToast({
        tone: "success",
        title: `${format.toUpperCase()} export started`,
        description: payload.meta?.truncated
          ? "Downloaded the latest 10,000 ledger entries across all split groups."
          : "Downloading full ledger history across all split groups.",
      });
    } catch {
      pushToast({
        tone: "error",
        title: "Export failed",
        description: "Network error while exporting ledger history.",
      });
    }
  };

  const handleDiscardChanges = () => {
    setSaveError(null);
    setTouched({});
    setFullName(savedSnapshot.fullName);
    setAvatarUrl(savedSnapshot.avatarUrl);
    setPhoneNumber(savedSnapshot.phoneNumber ?? "");
    setTimezone(savedSnapshot.timezone || "America/Los_Angeles");
    setDisplayCurrency(savedSnapshot.displayCurrency || "USD");
    setPersonalShareCapInput(
      formatMinorUnitsForInput(
        savedSnapshot.personalShareCapCents,
        savedSnapshot.displayCurrency || "USD",
      ),
    );
    setAutoIncludeInExpenses(savedSnapshot.autoIncludeInExpenses);
    setNewExpenseAdded(savedSnapshot.notificationPrefs.new_expense_added);
    setSettlementRecorded(savedSnapshot.notificationPrefs.settlement_recorded);
    setCycleCloseReminder(savedSnapshot.notificationPrefs.cycle_close_reminder);
    setMonthlySummaryDigest(
      savedSnapshot.notificationPrefs.monthly_summary_digest,
    );

    settingsHeadingRef.current?.focus();

    pushToast({
      tone: "info",
      title: "Changes discarded",
      description: "Reverted all fields to your last saved settings.",
    });
  };

  const handleSaveChanges = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSavingRef.current) {
      return;
    }
    setSaveError(null);
    setTouched({
      fullName: true,
      phoneNumber: true,
      personalCap: true,
    });

    if (fullName.trim().length < 2) {
      setSaveError("Full name must be at least 2 characters.");
      fullNameInputRef.current?.focus();
      return;
    }

    if (fullName.trim().length > 100) {
      setSaveError("Full name must be 100 characters or fewer.");
      fullNameInputRef.current?.focus();
      return;
    }

    if (trimmedPhone) {
      const digits = trimmedPhone.replace(/\D/g, "");
      if (digits.length < 7 || digits.length > 15) {
        setSaveError("Enter a valid phone number (7 to 15 digits).");
        phoneInputRef.current?.focus();
        return;
      }
    }

    if (!parsedPersonalShareCap.valid) {
      setSaveError(
        `Enter a valid non-negative Personal Monthly Share Cap in ${displayCurrency}.`,
      );
      personalCapInputRef.current?.focus();
      return;
    }

    const requestBody = {
      fullName: fullName.trim(),
      phoneNumber: trimmedPhone || null,
      timezone,
      displayCurrency,
      personalShareCapCents: parsedPersonalShareCap.cents,
      autoIncludeInExpenses,
      avatarUrl,
      notificationPrefs: {
        newExpenseAdded,
        settlementRecorded,
        cycleCloseReminder,
        monthlySummaryDigest,
      },
    };

    isSavingRef.current = true;
    setIsSaving(true);
    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: unknown;
        profile?: unknown;
      };

      const saved = normalizeSavedProfile(payload.data ?? payload.profile);
      if (!response.ok || !saved) {
        setSaveError(
          payload.error || "Unable to save settings. Please try again.",
        );
        setIsSaving(false);
        return;
      }
      setSavedSnapshot(saved);
      setFullName(saved.fullName);
      setAvatarUrl(saved.avatarUrl);
      setPhoneNumber(saved.phoneNumber ?? "");
      setTimezone(saved.timezone);
      setDisplayCurrency(saved.displayCurrency);
      setPersonalShareCapInput(
        formatMinorUnitsForInput(
          saved.personalShareCapCents,
          saved.displayCurrency,
        ),
      );
      setAutoIncludeInExpenses(saved.autoIncludeInExpenses);
      setNewExpenseAdded(saved.notificationPrefs.new_expense_added);
      setSettlementRecorded(saved.notificationPrefs.settlement_recorded);
      setCycleCloseReminder(saved.notificationPrefs.cycle_close_reminder);
      setMonthlySummaryDigest(saved.notificationPrefs.monthly_summary_digest);
      setTouched({});

      updateUserPreferences({
        fullName: saved.fullName,
        avatarUrl: saved.avatarUrl,
        displayCurrency: saved.displayCurrency,
        baseCurrency: saved.displayCurrency,
        personalShareCapCents: saved.personalShareCapCents,
        autoIncludeInExpenses: saved.autoIncludeInExpenses,
      });

      setIsSaving(false);
      settingsHeadingRef.current?.focus();
      pushToast({
        tone: "success",
        title: "Settings saved",
        description:
          "Your profile, currency, budget, and notification preferences have been updated.",
      });
      router.refresh();
    } catch {
      setSaveError("Network error while saving settings. Please try again.");
      setIsSaving(false);
    } finally {
      isSavingRef.current = false;
    }
  };

  const handleOpenAddHandle = () => {
    setHandleModal({ open: true, mode: "add", handle: null });
  };

  const handleOpenEditHandle = (item: SettlementHandleItem) => {
    setHandleModal({ open: true, mode: "edit", handle: item });
  };

  const handleCloseHandleModal = () => {
    setHandleModal((prev) => ({ ...prev, open: false }));
  };

  const handleHandleSaved = (
    nextHandles: SettlementHandleItem[],
    saved: SettlementHandleItem,
    mode: "add" | "edit",
  ) => {
    setSettlementHandles(nextHandles);
    setHandleModal((prev) => ({ ...prev, open: false }));
    pushToast({
      tone: "success",
      title:
        mode === "add" ? "Settlement handle added" : "Settlement handle updated",
      description: `${PROVIDER_LABELS[saved.provider]} (${saved.handle})${saved.isDefault ? " is now your default payout handle." : " has been saved."}`,
    });
    router.refresh();
  };

  const handleHandleDeletedFromModal = (
    nextHandles: SettlementHandleItem[],
  ) => {
    setSettlementHandles(nextHandles);
    setHandleModal((prev) => ({ ...prev, open: false }));
    pushToast({
      tone: "info",
      title: "Settlement handle deleted",
      description: "The payout handle has been removed from your settings.",
    });
    router.refresh();
  };

  const handleSetDefaultHandle = async (item: SettlementHandleItem) => {
    if (item.isDefault || busyHandleId || isHandleActionBusyRef.current) return;
    isHandleActionBusyRef.current = true;
    setBusyHandleId(item.id);
    try {
      const response = await fetch(
        `/api/settings/settlement-handles/${encodeURIComponent(item.id)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isDefault: true }),
        },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        meta?: { handles?: SettlementHandleItem[] };
        handles?: SettlementHandleItem[];
      };
      const updatedHandles = payload.meta?.handles ?? payload.handles;
      if (!response.ok || !Array.isArray(updatedHandles)) {
        pushToast({
          tone: "error",
          title: "Could not update default handle",
          description:
            payload.error || "Unable to set default handle. Please try again.",
        });
        setBusyHandleId(null);
        return;
      }
      setSettlementHandles(updatedHandles);
      setBusyHandleId(null);
      pushToast({
        tone: "success",
        title: "Default handle updated",
        description: `${PROVIDER_LABELS[item.provider]} (${item.handle}) is now your default settlement handle.`,
      });
      router.refresh();
    } catch {
      pushToast({
        tone: "error",
        title: "Network error",
        description: "Unable to update default handle. Please try again.",
      });
      setBusyHandleId(null);
    } finally {
      isHandleActionBusyRef.current = false;
    }
  };

  const handleDeleteHandleFromMenu = async (item: SettlementHandleItem) => {
    if (busyHandleId || isHandleActionBusyRef.current) return;
    isHandleActionBusyRef.current = true;
    setBusyHandleId(item.id);
    try {
      const response = await fetch(
        `/api/settings/settlement-handles/${encodeURIComponent(item.id)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        data?: { handles?: SettlementHandleItem[] };
        handles?: SettlementHandleItem[];
      };
      const updatedHandles = payload.data?.handles ?? payload.handles;
      if (!response.ok || !Array.isArray(updatedHandles)) {
        pushToast({
          tone: "error",
          title: "Could not delete handle",
          description:
            payload.error || "Unable to delete handle. Please try again.",
        });
        setBusyHandleId(null);
        return;
      }
      setSettlementHandles(updatedHandles);
      setBusyHandleId(null);
      pushToast({
        tone: "info",
        title: "Settlement handle deleted",
        description: `Removed ${PROVIDER_LABELS[item.provider]} (${item.handle}).`,
      });
      router.refresh();
    } catch {
      pushToast({
        tone: "error",
        title: "Network error",
        description: "Unable to delete settlement handle. Please try again.",
      });
      setBusyHandleId(null);
    } finally {
      isHandleActionBusyRef.current = false;
    }
  };

  const currencySymbol = getCurrencySymbol(displayCurrency);

  return (
    <>
    <form
      onSubmit={handleSaveChanges}
      noValidate
      className="flex flex-col gap-6 pb-8"
    >
      {!isDesktop ? (
      <MobileSettingsView
        headingRef={settingsHeadingRef}
        savedSnapshot={savedSnapshot}
        fullName={fullName}
        onFullNameChange={setFullName}
        onFullNameBlur={() => setTouched((prev) => ({ ...prev, fullName: true }))}
        nameError={nameError}
        avatarUrl={avatarUrl}
        onChangePhoto={() => avatarInputRef.current?.click()}
        phoneNumber={phoneNumber}
        onPhoneNumberChange={setPhoneNumber}
        onPhoneNumberBlur={() => setTouched((prev) => ({ ...prev, phoneNumber: true }))}
        phoneError={phoneError}
        timezone={timezone}
        onTimezoneChange={setTimezone}
        timezoneOptions={timezoneOptions}
        displayCurrency={displayCurrency}
        onDisplayCurrencyChange={setDisplayCurrency}
        currencyOptions={CURRENCY_OPTIONS}
        currencySymbol={currencySymbol}
        personalShareCapInput={personalShareCapInput}
        onPersonalShareCapInputChange={setPersonalShareCapInput}
        onPersonalShareCapBlur={() => setTouched((prev) => ({ ...prev, personalCap: true }))}
        parsedPersonalShareCap={parsedPersonalShareCap}
        capError={capError}
        autoIncludeInExpenses={autoIncludeInExpenses}
        onAutoIncludeInExpensesChange={setAutoIncludeInExpenses}
        settlementHandles={settlementHandles}
        busyHandleId={busyHandleId}
        onAddHandle={handleOpenAddHandle}
        onEditHandle={handleOpenEditHandle}
        onSetDefaultHandle={handleSetDefaultHandle}
        onDeleteHandle={handleDeleteHandleFromMenu}
        newExpenseAdded={newExpenseAdded}
        onNewExpenseAddedChange={setNewExpenseAdded}
        settlementRecorded={settlementRecorded}
        onSettlementRecordedChange={setSettlementRecorded}
        cycleCloseReminder={cycleCloseReminder}
        onCycleCloseReminderChange={setCycleCloseReminder}
        monthlySummaryDigest={monthlySummaryDigest}
        onMonthlySummaryDigestChange={setMonthlySummaryDigest}
        isDirty={isDirty}
        isSaving={isSaving}
        onDiscardChanges={handleDiscardChanges}
        loadError={loadError}
        saveError={saveError}
        resolvedSecurity={resolvedSecurity}
        balances={balances}
        groupCount={groupCount}
        onExport={handleExport}
        onToast={pushToast}
      />

      ) : (
      <div className="flex flex-col gap-6">
      {loadError && (
        <AlertBanner
          tone="error"
          title="Unable to load full settings"
          description={loadError}
        />
      )}

      {saveError && (
        <AlertBanner
          tone="error"
          title="Could not save settings"
          description={saveError}
        />
      )}

      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 pt-1 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <h1
            ref={settingsHeadingRef}
            tabIndex={-1}
            className="font-display text-3xl font-semibold leading-tight tracking-tight text-on-surface focus:outline-none"
          >
            Settings
          </h1>
          <p className="mt-1 text-sm text-outline">
            Manage your profile, personal currency &amp; budget, settlement
            handles, notifications, and security.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <Button
            id="settings-discard-changes-button"
            type="button"
            variant="secondary"
            size="md"
            disabled={!isDirty || isSaving}
            onClick={handleDiscardChanges}
          >
            Discard Changes
          </Button>
          <Button
            id="settings-save-changes-button"
            type="submit"
            variant="primary"
            size="md"
            disabled={!isDirty || isSaving}
            loading={isSaving}
          >
            Save Changes
          </Button>
        </div>
      </div>

      {/* 12-Column Responsive Grid */}
      <div className="motion-page-reveal grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* LEFT COLUMN (7 cols) */}
        <div className="flex flex-col gap-6 lg:col-span-7">
          {/* Card 1: Profile & Identity */}
          <Card variant="section" padding="md" className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
                Profile &amp; Identity
              </h2>
              <span className="text-xs tabular-nums text-outline">
                {formatMemberSinceLabel(savedSnapshot.createdAt)}
              </span>
            </div>

            {/* Avatar + Identity Sub-Card */}
            <Card
              variant="sub-card"
              padding="sm"
              className="flex flex-col justify-between gap-4 rounded-panel sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 items-center gap-4">
                <Avatar
                  size="lg"
                  name={fullName || savedSnapshot.fullName}
                  src={avatarUrl}
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-base font-semibold text-on-surface">
                      {fullName.trim() || savedSnapshot.fullName}
                    </span>
                    <Badge tone="success" size="sm">
                      Verified User
                    </Badge>
                  </div>
                  <p className="mt-0.5 truncate text-xs text-outline">
                    {savedSnapshot.email}
                    {trimmedPhone ? ` · ${trimmedPhone}` : ""}
                  </p>
                </div>
              </div>

              <div className="shrink-0">
                <input
                  id="settings-avatar-file-input"
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleAvatarChange}
                  className="sr-only"
                  aria-label="Upload profile photo"
                />
                <Button
                  id="settings-change-photo-button"
                  type="button"
                  variant="secondary"
                  size="md"
                  onClick={() => avatarInputRef.current?.click()}
                >
                  Change Photo
                </Button>
              </div>
            </Card>

            {/* 2x2 Form Grid */}
            <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
              <Input
                ref={fullNameInputRef}
                id="settings-full-name-input"
                label="Full Name"
                shape="pill"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                onBlur={() =>
                  setTouched((prev) => ({ ...prev, fullName: true }))
                }
                error={nameError}
                placeholder="Jordan Doe"
                required
              />

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor={emailInputId}
                    className="text-xs font-semibold tracking-wide text-on-surface-variant"
                  >
                    Primary Email
                  </label>
                  <span className="text-label-sm text-outline">
                    {resolvedSecurity.sso.googleConnected
                      ? "Managed via Google SSO"
                      : "Verified account email"}
                  </span>
                </div>
                <Input
                  id={emailInputId}
                  aria-label="Primary Email"
                  type="email"
                  shape="pill"
                  value={savedSnapshot.email}
                  disabled
                  readOnly
                  suffix={
                    <Lock className="h-4 w-4 text-outline" aria-hidden="true" />
                  }
                />
              </div>

              <Input
                ref={phoneInputRef}
                id="settings-phone-number-input"
                label="Phone Number"
                shape="pill"
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                onBlur={() =>
                  setTouched((prev) => ({ ...prev, phoneNumber: true }))
                }
                error={phoneError}
                placeholder="+1 (415) 890-3412"
                className="tabular-nums"
                hint="Used for Zelle settlement identity"
              />

              <div className="flex flex-col gap-1.5">
                <Select
                  id="settings-timezone-select"
                  label="Timezone"
                  searchable
                  searchPlaceholder="Search timezones..."
                  options={timezoneOptions}
                  value={timezone}
                  onChange={setTimezone}
                  aria-describedby="settings-timezone-hint"
                  className="h-11 w-full"
                />
                <p id="settings-timezone-hint" className="text-xs text-outline">
                  Syncs timestamps on shared receipt audits
                </p>
              </div>
            </div>
          </Card>

          {/* Card 2: Display Currency & Personal Budget */}
          <Card
            variant="section"
            padding="md"
            data-tour="settings-currency-cap"
            className="space-y-6"
          >
            <div>
              <h2 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
                Display Currency &amp; Personal Budget
              </h2>
              <p className="mt-0.5 text-xs text-outline">
                Configure your primary conversion currency and individual
                spending alert threshold.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <div className="inline-flex items-center gap-1.5">
                  <label
                    htmlFor="settings-display-currency-select"
                    className="text-xs font-semibold tracking-wide text-on-surface-variant"
                  >
                    Display Currency
                  </label>
                  <InfoTooltip
                    label="About Display Currency"
                    content="Converts dashboard totals into your preferred currency for display only. Original expense currencies remain unchanged."
                  />
                </div>
                <Select
                  id="settings-display-currency-select"
                  aria-label="Display Currency"
                  aria-describedby="settings-display-currency-hint"
                  options={CURRENCY_OPTIONS}
                  value={displayCurrency}
                  onChange={setDisplayCurrency}
                  className="h-11 w-full"
                />
                <p id="settings-display-currency-hint" className="text-xs text-outline">
                  Rollup currency for Dashboard &amp; Expenses totals
                </p>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="inline-flex items-center gap-1.5">
                  <label
                    htmlFor="settings-personal-share-cap-input"
                    className="text-xs font-semibold tracking-wide text-on-surface-variant"
                  >
                    Personal Monthly Share Cap
                  </label>
                  <InfoTooltip
                    label="About Monthly Share Cap"
                    content="Sets a personal alert threshold for your monthly share of expenses. It never blocks you or teammates from logging new expenses."
                  />
                </div>
                <Input
                  ref={personalCapInputRef}
                  id="settings-personal-share-cap-input"
                  aria-label="Personal Monthly Share Cap"
                  shape="pill"
                  inputMode="decimal"
                  value={personalShareCapInput}
                  onChange={(e) => setPersonalShareCapInput(e.target.value)}
                  onBlur={() =>
                    setTouched((prev) => ({ ...prev, personalCap: true }))
                  }
                  prefix={currencySymbol}
                  suffix="/ month"
                  error={capError}
                  placeholder="1600.00"
                  className="tabular-nums"
                  hint="Drives the Monthly Cap meter on Expenses Ledger"
                />
              </div>
            </div>

            <Card
              variant="sub-card"
              padding="sm"
              className="rounded-panel"
            >
              <Switch
                id="settings-auto-include-expenses-switch"
                className="w-full"
                tone="success"
                checked={autoIncludeInExpenses}
                onCheckedChange={setAutoIncludeInExpenses}
                label="Auto-include me in new expenses"
                description="Pre-select yourself as a participant when creating a split."
              />
            </Card>
          </Card>

          {/* Card 3 (Left): Security & Active Sessions */}
          <SecuritySessionsCard
            initialData={resolvedSecurity}
            onToast={pushToast}
          />
        </div>

        {/* RIGHT COLUMN (5 cols) */}
        <div className="flex flex-col gap-6 lg:col-span-5">
          {/* Card 3: Settlement Handles */}
          <div data-tour="settings-handles">
            <SettlementHandlesCard
              handles={settlementHandles}
              busyHandleId={busyHandleId}
              onAddHandle={handleOpenAddHandle}
              onEditHandle={handleOpenEditHandle}
              onSetDefault={handleSetDefaultHandle}
              onDeleteHandle={handleDeleteHandleFromMenu}
            />
          </div>

          {/* Card 4: Notifications */}
          <Card
            variant="section"
            padding="md"
            data-tour="settings-notifications"
            className="space-y-4"
          >
            <div>
              <h2 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
                Notifications
              </h2>
              <p className="mt-0.5 text-xs text-outline">
                Customize in-app notifications and activity alerts.
              </p>
            </div>

            <div className="flex flex-col gap-4 pt-1">
              <Switch
                id="settings-notif-new-expense-switch"
                className="w-full"
                tone="success"
                checked={newExpenseAdded}
                onCheckedChange={setNewExpenseAdded}
                label="New expense added"
                description="In-app alert when someone splits a bill with you"
              />
              <Switch
                id="settings-notif-settlement-recorded-switch"
                className="w-full"
                tone="success"
                checked={settlementRecorded}
                onCheckedChange={setSettlementRecorded}
                label="Settlement recorded"
                description="In-app alert when a peer marks a balance paid"
              />
              <Switch
                id="settings-notif-cycle-close-switch"
                className="w-full"
                tone="success"
                checked={cycleCloseReminder}
                onCheckedChange={setCycleCloseReminder}
                label="Cycle close reminder"
                description="In-app reminder 48h before your monthly cycle resets"
              />
              <Switch
                id="settings-notif-monthly-summary-switch"
                className="w-full"
                tone="success"
                checked={monthlySummaryDigest}
                onCheckedChange={setMonthlySummaryDigest}
                label="Monthly summary digest"
                description="In-app recap on day 1 of each cycle"
              />
            </div>
          </Card>

          {/* Card 4: Data & Account */}
          <Card variant="section" padding="md" className="space-y-5">
            <h2 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
              Data &amp; Account
            </h2>

            <Card
              variant="sub-card"
              padding="sm"
              className="flex flex-col justify-between gap-3 rounded-panel sm:flex-row sm:items-center"
            >
              <div className="min-w-0">
                <div className="text-body-sm font-semibold text-on-surface">
                  Export Ledger Archive
                </div>
                <p className="mt-0.5 text-label-sm text-outline">
                  All groups, expenses, and settlements
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Button
                  id="settings-export-csv-button"
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => handleExport("csv")}
                >
                  CSV
                </Button>
                <Button
                  id="settings-export-json-button"
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => handleExport("json")}
                >
                  JSON
                </Button>
              </div>
            </Card>

            <AccountDangerZone
              embedded
              balances={balances}
              groupCount={groupCount}
            />
          </Card>
        </div>
      </div>
      </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </form>

    <SettlementHandleModal
      open={handleModal.open}
      mode={handleModal.mode}
      initialHandle={handleModal.handle}
      defaultIsDefault={settlementHandles.length === 0}
      onClose={handleCloseHandleModal}
      onSaved={handleHandleSaved}
      onDeleted={handleHandleDeletedFromModal}
    />
    </>
  );
}
