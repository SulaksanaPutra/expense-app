"use client";

import * as React from "react";
import type {
  GroupMemberResource,
  ListGroupMembersResponse,
} from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { ShellMembershipResource } from "@/dto/shell";
import { fetchJsonOrEmptyList } from "@/utils/http";
import {
  EMAIL_REGEX,
  generateIdempotencyKey,
  normalizeSplitMethod,
  resolveGroupCategory,
  submitCreateGroup,
  submitUpdateGroup,
  toShellGroupSummary,
} from "../utils/create-group-helpers";

export function useCreateGroupState({
  open,
  isEdit,
  group,
  providedMembers,
  currentUserEmail,
  defaultCurrency,
  nameInputRef,
  onClose,
  onCreated,
  onUpdated,
}: {
  open: boolean;
  isEdit: boolean;
  group: GroupResource | null;
  providedMembers?: GroupMemberResource[];
  currentUserEmail: string;
  defaultCurrency: string;
  nameInputRef: React.RefObject<HTMLInputElement | null>;
  onClose: () => void;
  onCreated?: (result: {
    group: GroupResource;
    shellGroup: (Pick<
      GroupResource,
      "id" | "name" | "status" | "groupType" | "baseCurrency"
    > &
      Partial<
        Pick<
          GroupResource,
          "slug" | "category" | "splitMode" | "currentUserRole"
        >
      > & {
        currentUserStatus?: ShellMembershipResource["status"] | null;
        activeSplitCount: number;
      }) & {
      members?: Array<{
        id: string;
        fullName: string;
        email?: string;
        avatarUrl?: string | null;
        sharePercentage?: number;
        shareUnits?: number;
      }>;
      allowAnyMemberAddExpense?: boolean;
      requireReceiptOver100?: boolean;
    };
  }) => void;
  onUpdated?: (result: {
    group: GroupResource;
    shellGroup: (Pick<
      GroupResource,
      "id" | "name" | "status" | "groupType" | "baseCurrency"
    > &
      Partial<
        Pick<
          GroupResource,
          "slug" | "category" | "splitMode" | "currentUserRole"
        >
      > & {
        currentUserStatus?: ShellMembershipResource["status"] | null;
        activeSplitCount: number;
      }) & {
      members?: Array<{
        id: string;
        fullName: string;
        email?: string;
        avatarUrl?: string | null;
        sharePercentage?: number;
        shareUnits?: number;
      }>;
      allowAnyMemberAddExpense?: boolean;
      requireReceiptOver100?: boolean;
    };
    invitedEmails: string[];
    removedMemberIds: string[];
  }) => void;
}) {
  const groupId = group?.id ?? null;
  const [fetchedMembersState, setFetchedMembersState] = React.useState<{
    groupId: string | null;
    members: GroupMemberResource[];
  }>({ groupId: null, members: [] });
  const [name, setName] = React.useState(() =>
    isEdit && group ? group.name : "",
  );
  const [category, setCategory] = React.useState<GroupResource["category"]>(
    () => (isEdit && group ? resolveGroupCategory(group) : "HOME"),
  );
  const [splitMethod, setSplitMethod] = React.useState<
    "EQUAL" | "PERCENTAGE" | "SHARES" | "CUSTOM"
  >(() => (isEdit && group ? normalizeSplitMethod(group.splitMode) : "EQUAL"));
  const [baseCurrency, setBaseCurrency] = React.useState(() =>
    isEdit && group ? group.baseCurrency : defaultCurrency,
  );
  const [memberEmailInput, setMemberEmailInput] = React.useState("");
  const [addedEmails, setAddedEmails] = React.useState<string[]>([]);
  const [guestNameInput, setGuestNameInput] = React.useState("");
  const [addedGuests, setAddedGuests] = React.useState<string[]>([]);
  const [removedMemberIds, setRemovedMemberIds] = React.useState<string[]>([]);
  const [touched, setTouched] = React.useState<Record<string, boolean>>({});
  const [errors, setErrors] = React.useState<{
    name?: string;
    memberEmail?: string;
  }>({});
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);
  const idempotencyKeyRef = React.useRef<string>(generateIdempotencyKey());

  React.useEffect(() => {
    if (
      !open ||
      !isEdit ||
      !groupId ||
      providedMembers ||
      typeof fetch !== "function"
    ) {
      return;
    }
    const controller = new AbortController();
    void fetchJsonOrEmptyList<ListGroupMembersResponse>(
      `/api/group-members?groupId=${encodeURIComponent(groupId)}`,
      controller.signal,
    )
      .then((payload) => {
        if (!controller.signal.aborted && Array.isArray(payload?.data)) {
          setFetchedMembersState({ groupId, members: payload.data });
        }
      })
      .catch((err) => {
        if (!(err instanceof DOMException && err.name === "AbortError")) {
          console.error(
            "[create-group-modal] Failed to load group members:",
            err,
          );
        }
      });
    return () => controller.abort();
  }, [groupId, isEdit, open, providedMembers]);

  const fetchedMembers =
    fetchedMembersState.groupId === groupId ? fetchedMembersState.members : [];
  const effectiveMembers = providedMembers ?? fetchedMembers;

  const existingActiveMembers = React.useMemo(() => {
    if (!isEdit) return [];
    const removedSet = new Set(removedMemberIds);
    return effectiveMembers.filter(
      (m) => m.status === "ACTIVE" && !removedSet.has(m.userId),
    );
  }, [effectiveMembers, isEdit, removedMemberIds]);

  const visibleMemberCount = isEdit
    ? existingActiveMembers.length + addedEmails.length
    : 1 + addedEmails.length + addedGuests.length;

  const validateName = React.useCallback(
    (rawName: string): string | undefined => {
      const trimmed = rawName.trim();
      if (!trimmed) return "Please enter a group name.";
      if (trimmed.length < 2)
        return "Group name must be at least 2 characters.";
      if (trimmed.length > 80)
        return "Group name must be 80 characters or fewer.";
      return undefined;
    },
    [],
  );

  const handleClose = () => {
    if (isSubmitting || submittingRef.current) return;
    onClose();
  };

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
        ...existingActiveMembers.map((m) => m.user.email.trim().toLowerCase()),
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
        const result = await submitUpdateGroup({
          groupId: group.id,
          name: name.trim(),
          category,
          splitMode: splitMethod,
          baseCurrency,
          addedEmails,
          removedMemberIds,
        });
        if (!result.ok) {
          setServerError(result.error);
          return;
        }
        onUpdated?.({
          group: result.group,
          shellGroup: toShellGroupSummary(result.group, existingActiveMembers),
          invitedEmails: result.invitedEmails,
          removedMemberIds: result.removedMemberIds,
        });
        onClose();
        return;
      }

      const result = await submitCreateGroup({
        name: name.trim(),
        category,
        splitMode: splitMethod,
        baseCurrency,
        addedEmails,
        addedGuests,
        idempotencyKey: idempotencyKeyRef.current,
      });
      if (!result.ok) {
        setServerError(result.error);
        return;
      }
      idempotencyKeyRef.current = generateIdempotencyKey();
      onCreated?.({
        group: result.group,
        shellGroup: toShellGroupSummary(result.group),
      });
      onClose();
    } catch (err) {
      console.error("[create-group-modal] Submit failed:", err);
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

  return {
    name,
    setName,
    category,
    setCategory,
    splitMethod,
    setSplitMethod,
    baseCurrency,
    setBaseCurrency,
    memberEmailInput,
    setMemberEmailInput,
    addedEmails,
    setAddedEmails,
    guestNameInput,
    setGuestNameInput,
    addedGuests,
    setAddedGuests,
    setRemovedMemberIds,
    touched,
    setTouched,
    errors,
    setErrors,
    serverError,
    isSubmitting,
    existingActiveMembers,
    visibleMemberCount,
    validateName,
    handleClose,
    handleAddMemberEmail,
    handleAddGuestName,
    handleSubmit,
  };
}
