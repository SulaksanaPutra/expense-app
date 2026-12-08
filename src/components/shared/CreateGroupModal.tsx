"use client";

import * as React from "react";
import {
  Coffee,
  Home,
  MoreHorizontal,
  Plus,
  Send,
  X,
  Zap,
} from "lucide-react";
import {
  AlertBanner,
  Avatar,
  Button,
  Dialog,
  Input,
  SegmentedControl,
  Select,
  useModalInstanceKey,
} from "@/components/ui";
import type { SegmentedOption, SelectOption } from "@/components/ui";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import {
  ModalGuideReplayButton,
  ModalSpotlightOverlay,
} from "@/components/onboarding";
import type { ShellGroupSummary } from "@/components/shell/types";
import { cn } from "@/utils/cn";
import type { GroupResource } from "@/dto/groups";
import { SUPPORTED_CURRENCIES } from "@/utils/money";

type SplitGroupDetail = GroupResource;
type GroupCategory = NonNullable<GroupResource["category"]>;
type SplitMode = GroupResource["defaultSplitMode"];

function resolveGroupCategory(
  group: Pick<GroupResource, "category" | "groupType">,
): GroupCategory {
  if (group.category) return group.category;
  if (group.groupType === "TRIP") return "TRIP";
  if (group.groupType === "RESIDENTIAL") return "HOME";
  return "OTHER";
}

function toShellGroupSummary(group: GroupResource): ShellGroupSummary {
  return {
    id: group.id,
    name: group.name,
    slug: group.slug,
    status: group.status,
    groupType: group.groupType,
    category: group.category,
    baseCurrency: group.baseCurrency,
    defaultSplitMode: group.defaultSplitMode,
    allowAnyMemberAddExpense: group.allowAnyMemberAddExpense,
    requireReceiptOver100: group.requireReceiptOver100,
    currentUserRole: group.currentUserRole,
    currentUserStatus:
      group.members.find((m) => m.isCurrentUser)?.status ?? null,
    activeSplitCount: group.members.filter((m) => m.status === "ACTIVE").length,
    members: group.members.map((m) => ({
      id: m.userId,
      name: m.name,
      sharePercentage: m.sharePercentage,
      shareUnits: m.shareUnits,
    })),
  };
}

const CATEGORY_OPTIONS: Array<{
  value: GroupCategory;
  label: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}> = [
  { value: "HOME", label: "Home", icon: Home },
  { value: "TRIP", label: "Trip", icon: Send },
  { value: "DINING", label: "Dining", icon: Coffee },
  { value: "UTILITIES", label: "Utilities", icon: Zap },
  { value: "OTHER", label: "Other", icon: MoreHorizontal },
];

type ModalSplitMethod = "EQUAL" | "PERCENTAGE" | "SHARES" | "CUSTOM";

const SPLIT_METHOD_OPTIONS: Array<SegmentedOption<ModalSplitMethod>> = [
  { value: "EQUAL", label: "Equal" },
  { value: "PERCENTAGE", label: "Percent" },
  { value: "SHARES", label: "Shares" },
  { value: "CUSTOM", label: "Exact" },
];

const CURRENCY_OPTIONS: SelectOption[] = SUPPORTED_CURRENCIES.map((c) => ({
  value: c.code,
  label: c.label,
}));

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function generateIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}-${Math.random().toString(36).slice(2, 11)}`;
}

function normalizeSplitMethod(mode?: SplitMode): ModalSplitMethod {
  if (mode === "PERCENTAGE") return "PERCENTAGE";
  if (mode === "SHARES") return "SHARES";
  if (mode === "CUSTOM" || mode === "CUSTOM_RATIOS") {
    return "CUSTOM";
  }
  return "EQUAL";
}

export interface CreateGroupModalProps {
  open: boolean;
  mode?: "create" | "edit";
  group?: SplitGroupDetail | null;
  currentUserName?: string;
  currentUserEmail?: string;
  onClose: () => void;
  defaultCurrency?: string;
  onCreated?: (result: {
    group: SplitGroupDetail;
    shellGroup: ShellGroupSummary;
  }) => void;
  onUpdated?: (result: {
    group: SplitGroupDetail;
    shellGroup: ShellGroupSummary;
    invitedEmails: string[];
    removedMemberIds: string[];
  }) => void;
}

interface FieldErrors {
  name?: string;
  memberEmail?: string;
}

export function CreateGroupModal(props: CreateGroupModalProps) {
  const isEdit = props.mode === "edit" && Boolean(props.group);
  const activeKey = isEdit && props.group ? `edit-${props.group.id}` : "create";
  const modalKey = useModalInstanceKey(props.open, activeKey);
  return <CreateGroupModalInner key={modalKey} {...props} />;
}

function CreateGroupModalInner({
  open,
  mode = "create",
  group = null,
  currentUserName = "You",
  currentUserEmail = "",
  onClose,
  defaultCurrency = "USD",
  onCreated,
  onUpdated,
}: CreateGroupModalProps) {
  const formId = React.useId();
  const [guideReplayEpoch, setGuideReplayEpoch] = React.useState(0);
  const isEdit = mode === "edit" && Boolean(group);

  const [name, setName] = React.useState(() =>
    isEdit && group ? group.name : "",
  );
  const [category, setCategory] = React.useState<GroupCategory>(() =>
    isEdit && group ? resolveGroupCategory(group) : "HOME",
  );
  const [splitMethod, setSplitMethod] = React.useState<ModalSplitMethod>(() =>
    isEdit && group ? normalizeSplitMethod(group.defaultSplitMode) : "EQUAL",
  );
  const [baseCurrency, setBaseCurrency] = React.useState(() =>
    isEdit && group ? group.baseCurrency : defaultCurrency,
  );
  const [memberEmailInput, setMemberEmailInput] = React.useState("");
  const [addedEmails, setAddedEmails] = React.useState<string[]>([]);
  const [guestNameInput, setGuestNameInput] = React.useState("");
  const [addedGuests, setAddedGuests] = React.useState<string[]>([]);
  const [removedMemberIds, setRemovedMemberIds] = React.useState<string[]>([]);

  const [touched, setTouched] = React.useState<Record<string, boolean>>({});
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const idempotencyKeyRef = React.useRef<string>(generateIdempotencyKey());

  const nameInputRef = React.useRef<HTMLInputElement>(null);

  const handleClose = () => {
    if (isSubmitting || submittingRef.current) return;
    onClose();
  };

  const existingActiveMembers = React.useMemo(() => {
    if (!isEdit || !group) return [];
    const removedSet = new Set(removedMemberIds);
    return group.members.filter(
      (m) => m.status === "ACTIVE" && !removedSet.has(m.userId),
    );
  }, [group, isEdit, removedMemberIds]);

  const visibleMemberCount = isEdit
    ? existingActiveMembers.length + addedEmails.length
    : 1 + addedEmails.length + addedGuests.length;

  const validateName = React.useCallback((rawName: string): string | undefined => {
    const trimmed = rawName.trim();
    if (!trimmed) {
      return "Please enter a group name.";
    }
    if (trimmed.length < 2) {
      return "Group name must be at least 2 characters.";
    }
    if (trimmed.length > 80) {
      return "Group name must be 80 characters or fewer.";
    }
    return undefined;
  }, []);

  const handleAddMemberEmail = () => {
    const normalized = memberEmailInput.trim().toLowerCase();
    if (!normalized) {
      setErrors((prev) => ({
        ...prev,
        memberEmail: "Enter an email address to invite.",
      }));
      return;
    }
    if (!EMAIL_REGEX.test(normalized)) {
      setErrors((prev) => ({
        ...prev,
        memberEmail: "Enter a valid email address.",
      }));
      return;
    }

    const existingEmails = new Set<string>(
      [
        currentUserEmail.trim().toLowerCase(),
        ...existingActiveMembers.map((m) => m.email.trim().toLowerCase()),
        ...addedEmails,
      ].filter(Boolean),
    );

    if (existingEmails.has(normalized)) {
      setErrors((prev) => ({
        ...prev,
        memberEmail: "That member is already in this group.",
      }));
      return;
    }

    setAddedEmails((prev) => [...prev, normalized]);
    setMemberEmailInput("");
    setErrors((prev) => ({ ...prev, memberEmail: undefined }));
  };

  const handleRemoveAddedEmail = (email: string) => {
    setAddedEmails((prev) => prev.filter((item) => item !== email));
  };

  const handleAddGuestName = () => {
    const clean = guestNameInput.trim();
    if (!clean) return;
    if (clean.length > 80) {
      setErrors((prev) => ({
        ...prev,
        memberEmail: "Guest name must be 80 characters or fewer.",
      }));
      return;
    }
    if (!addedGuests.some((g) => g.toLowerCase() === clean.toLowerCase())) {
      setAddedGuests((prev) => [...prev, clean]);
    }
    setGuestNameInput("");
  };

  const handleRemoveGuestName = (guestName: string) => {
    setAddedGuests((prev) => prev.filter((g) => g !== guestName));
  };

  const handleRemoveExistingMember = (userId: string) => {
    setRemovedMemberIds((prev) =>
      prev.includes(userId) ? prev : [...prev, userId],
    );
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting || submittingRef.current) return;

    setServerError(null);

    const nameError = validateName(name);
    if (nameError) {
      setTouched({ name: true });
      setErrors((prev) => ({ ...prev, name: nameError }));
      nameInputRef.current?.focus();
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      if (isEdit && group) {
        const response = await fetch(
          `/api/groups/${encodeURIComponent(group.id)}`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: name.trim(),
              category,
              defaultSplitMode: splitMethod,
              baseCurrency,
              addMemberEmails: addedEmails,
              removeMemberIds: removedMemberIds,
            }),
          },
        );

        const payload = (await response.json()) as {
          error?: string;
          data?: SplitGroupDetail;
          meta?: {
            shellGroup?: ShellGroupSummary;
            invitedEmails?: string[];
            removedMemberIds?: string[];
          };
        };

        if (!response.ok || !payload.data) {
          setServerError(
            payload.error || "Could not update split group. Please try again.",
          );
          return;
        }

        const shellGroup =
          payload.meta?.shellGroup ?? toShellGroupSummary(payload.data);

        onUpdated?.({
          group: payload.data,
          shellGroup,
          invitedEmails: payload.meta?.invitedEmails ?? addedEmails,
          removedMemberIds: payload.meta?.removedMemberIds ?? removedMemberIds,
        });
        onClose();
        return;
      }

      const response = await fetch("/api/groups", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          name: name.trim(),
          category,
          defaultSplitMode: splitMethod,
          baseCurrency,
          operationalBudgetCents: null,
          billingCycleAnchorDay: 1,
          memberEmails: addedEmails,
          ...(addedGuests.length > 0 ? { guestNames: addedGuests } : {}),
        }),
      });

      const payload = (await response.json()) as {
        error?: string;
        data?: SplitGroupDetail;
        meta?: {
          shellGroup?: ShellGroupSummary;
        };
      };

      if (!response.ok || !payload.data) {
        setServerError(
          payload.error || "Could not create split group. Please try again.",
        );
        return;
      }

      const shellGroup =
        payload.meta?.shellGroup ?? toShellGroupSummary(payload.data);

      idempotencyKeyRef.current = generateIdempotencyKey();
      onCreated?.({
        group: payload.data,
        shellGroup,
      });
      onClose();
    } catch {
      setServerError(
        isEdit
          ? "Network error while updating group. Please try again."
          : "Network error while creating group. Please try again.",
      );
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const modalTitle =
    isEdit && group ? `Edit Group · ${group.name}` : "Create Group";

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      title={modalTitle}
      description="Configure group name, category, default split method, and members."
      size="md"
      closeOnBackdropClick={!isSubmitting}
      closeOnEscape={!isSubmitting}
      headerActions={
        <ModalGuideReplayButton onClick={() => setGuideReplayEpoch((n) => n + 1)} />
      }
      overlay={
        <ModalSpotlightOverlay
          scope="create-group"
          open={open}
          replayEpoch={guideReplayEpoch}
        />
      }
      footer={
        <>
          <Button
            id="create-group-cancel-btn"
            type="button"
            variant="secondary"
            onClick={handleClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            id="create-group-submit-btn"
            type="submit"
            form={formId}
            variant="primary"
            loading={isSubmitting}
          >
            {isEdit ? "Save Group" : "Create Group"}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        onSubmit={handleSubmit}
        className="flex flex-col gap-5"
      >
        {serverError && (
          <AlertBanner
            tone="error"
            title={isEdit ? "Unable to update group" : "Unable to create group"}
            description={serverError}
          />
        )}

        <div data-modal-tour="basics" className="flex flex-col gap-5">
        <Input
          id="create-group-name-input"
          ref={nameInputRef}
          label="Group Name"
          name="name"
          required
          autoFocus
          data-autofocus="true"
          placeholder="e.g. Apartment 4B Shared"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (errors.name) {
              setErrors((prev) => ({ ...prev, name: undefined }));
            }
          }}
          onBlur={() => {
            setTouched((prev) => ({ ...prev, name: true }));
            setErrors((prev) => ({ ...prev, name: validateName(name) }));
          }}
          error={touched.name ? errors.name : undefined}
        />

        <div className="flex flex-col gap-2">
          <span className="text-body-sm font-medium text-on-surface">
            Category
          </span>
          <div
            role="radiogroup"
            aria-label="Category"
            className="flex flex-wrap gap-1.5"
          >
            {CATEGORY_OPTIONS.map((option, index) => {
              const Icon = option.icon;
              const isActive = category === option.value;
              return (
                <Button
                  key={option.value}
                  id={`create-group-category-${option.value.toLowerCase()}`}
                  type="button"
                  role="radio"
                  aria-checked={isActive}
                  tabIndex={isActive ? 0 : -1}
                  variant={isActive ? "primary" : "secondary"}
                  size="sm"
                  leftIcon={<Icon className="h-3.5 w-3.5" aria-hidden={true} />}
                  onClick={() => setCategory(option.value)}
                  onKeyDown={(e) => {
                    let nextIndex: number | null = null;
                    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                      nextIndex = (index + 1) % CATEGORY_OPTIONS.length;
                    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                      nextIndex =
                        (index - 1 + CATEGORY_OPTIONS.length) %
                        CATEGORY_OPTIONS.length;
                    }
                    if (nextIndex !== null) {
                      e.preventDefault();
                      const nextOption = CATEGORY_OPTIONS[nextIndex];
                      setCategory(nextOption.value);
                      const radios =
                        e.currentTarget.parentElement?.querySelectorAll<HTMLElement>(
                          '[role="radio"]',
                        );
                      radios?.[nextIndex]?.focus();
                    }
                  }}
                  className={cn(
                    "px-2.5 text-xs motion-transition-interactive motion-press-pill",
                    isActive
                      ? "motion-pill-pop"
                      : "border-outline-variant/60 bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high",
                  )}
                >
                  {option.label}
                </Button>
              );
            })}
          </div>
        </div>
        </div>

        <div data-modal-tour="rules" className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="inline-flex items-center gap-1.5">
              <span className="text-body-sm font-medium text-on-surface">
                Default Split Method
              </span>
              <InfoTooltip
                label="About Default Split Rule"
                content="Pre-selects the split method for new expenses in this group. You can still override it on any individual expense."
              />
            </span>
            <SegmentedControl
              id="create-group-split-method"
              role="radiogroup"
              ariaLabel="Default Split Method"
              variant="pill-tabs"
              fullWidth
              options={SPLIT_METHOD_OPTIONS}
              value={splitMethod}
              onChange={setSplitMethod}
              className="h-11"
            />
          </div>

          <Select
            id="create-group-currency-select"
            label="Currency"
            options={CURRENCY_OPTIONS}
            value={baseCurrency}
            onChange={setBaseCurrency}
          />
        </div>

        <div data-modal-tour="members" className="flex flex-col gap-2">
          <span className="text-body-sm font-medium text-on-surface tabular-nums">
            Members ({visibleMemberCount})
          </span>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
            <div className="w-full min-w-0 sm:flex-1">
              <Input
                id="create-group-member-email-input"
                type="email"
                name="member_email"
                aria-label="Add member by email"
                placeholder="Add member by email..."
                value={memberEmailInput}
                onChange={(e) => {
                  setMemberEmailInput(e.target.value);
                  if (errors.memberEmail) {
                    setErrors((prev) => ({ ...prev, memberEmail: undefined }));
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddMemberEmail();
                  }
                }}
                error={errors.memberEmail}
              />
            </div>
            <Button
              id="create-group-add-member-btn"
              type="button"
              variant="secondary"
              size="lg"
              leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={handleAddMemberEmail}
              className="w-full shrink-0 bg-surface-container-low sm:w-auto"
            >
              Add
            </Button>
          </div>

          {!isEdit && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
              <div className="w-full min-w-0 sm:flex-1">
                <Input
                  id="create-group-guest-name-input"
                  type="text"
                  name="guest_name"
                  aria-label="Add friend by name (no account needed)"
                  placeholder="Or add friend by name (e.g., Budi)..."
                  value={guestNameInput}
                  onChange={(e) => setGuestNameInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddGuestName();
                    }
                  }}
                />
              </div>
              <Button
                id="create-group-add-guest-btn"
                type="button"
                variant="secondary"
                size="lg"
                leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={handleAddGuestName}
                className="w-full shrink-0 bg-surface-container-low sm:w-auto"
              >
                Add Guest
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {isEdit ? (
              existingActiveMembers.map((member) => {
                const isOwner = member.role === "ADMIN" || member.isCurrentUser;
                return (
                  <div
                    key={member.userId}
                    className="inline-flex items-center gap-1.5 rounded-pill border border-outline-variant/60 bg-surface-container-low py-1 pr-2.5 pl-1.5 text-xs text-on-surface"
                  >
                    <Avatar name={member.name} size="sm" className="h-5 w-5 text-label-sm" />
                    <span className="max-w-35 truncate">{member.name}</span>
                    {!isOwner && (
                      <Button
                        id={`create-group-remove-member-${member.userId}`}
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove ${member.name}`}
                        onClick={() => handleRemoveExistingMember(member.userId)}
                        className="h-5 w-5 rounded-full p-0 text-outline hover:bg-surface-container-high hover:text-on-surface"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="inline-flex items-center gap-1.5 rounded-pill border border-outline-variant/60 bg-surface-container-low py-1 pr-3 pl-1.5 text-xs text-on-surface">
                <Avatar name={currentUserName} size="sm" className="h-5 w-5 text-label-sm" />
                <span className="max-w-35 truncate">{currentUserName}</span>
              </div>
            )}

            {addedGuests.map((guestName) => (
              <div
                key={`guest-${guestName}`}
                className="inline-flex items-center gap-1.5 rounded-pill border border-outline-variant/60 bg-surface-container-low py-1 pr-2 pl-1.5 text-xs text-on-surface"
              >
                <Avatar name={guestName} size="sm" className="h-5 w-5 text-label-sm" />
                <span className="max-w-36 truncate">{guestName}</span>
                <span className="rounded-pill bg-surface-pearl px-1.5 py-0.5 text-label-sm font-semibold text-outline">
                  Guest
                </span>
                <Button
                  id={`create-group-remove-guest-${guestName.toLowerCase().replace(/[^a-z0-9_-]/g, "-")}`}
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove guest ${guestName}`}
                  onClick={() => handleRemoveGuestName(guestName)}
                  className="h-5 w-5 rounded-full p-0 text-outline hover:bg-surface-container-high hover:text-on-surface"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </Button>
              </div>
            ))}

            {addedEmails.map((email) => (
              <div
                key={email}
                className="inline-flex items-center gap-1.5 rounded-pill border border-outline-variant/60 bg-surface-container-low py-1 pr-2 pl-1.5 text-xs text-on-surface"
              >
                <Avatar name={email} size="sm" className="h-5 w-5 text-label-sm" />
                <span className="max-w-45 truncate">{email}</span>
                <Button
                  id={`create-group-remove-email-${email.replace(/[^a-zA-Z0-9_-]/g, "-")}`}
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${email}`}
                  onClick={() => handleRemoveAddedEmail(email)}
                  className="h-5 w-5 rounded-full p-0 text-outline hover:bg-surface-container-high hover:text-on-surface"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      </form>
    </Dialog>
  );
}

export const CreateEditGroupModal = CreateGroupModal;
