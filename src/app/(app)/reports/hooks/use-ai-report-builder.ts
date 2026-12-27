"use client";

import { reportKeys } from "@/utils/query-keys";
import * as React from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import type {
  AiBuilderChatDataResource,
  AiBuilderChatRequest,
} from "@/dto/ai-reports";
import type {
  ReportSpecRequest,
  ReportTemplateResource,
} from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import {
  AI_REPORT_CLIENT_LIMITS,
  AI_REPORT_CLIENT_MESSAGES,
  AI_REPORT_FALLBACK_REASON,
  AI_REPORT_PENDING_ACTION,
  AI_REPORT_RESPONSE_SOURCE,
  type AiReportContextHandshakeEntry,
  type AiReportFallbackReason,
  type AiReportInspectedTarget,
  type AiReportPendingAction,
  type AiReportResponseSource,
} from "@/utils/ai-report-ui-types";
import {
  buildSamplePreviewExecution,
  createDefaultReportSpec,
  isAbortError,
  MAX_CHAT_HISTORY_TURNS,
  postLivePreview,
  saveAndRunReportTemplate,
  toPreviewExecution,
  toReportSpecRequest,
} from "@/app/(app)/reports/utils/ai-report-builder-helpers";
import {
  builderCooldownState,
  probeReportLiveAi,
  resetReportLiveCooldown,
  sendReportBuilderMessage,
} from "@/app/(app)/reports/utils/ai-report-client";

const getNullSnapshot = () => null;
const PERMITTED_REPORT_SORT_FIELD_MAP: Record<
  ReportSpecRequest["sort"]["field"],
  true
> = {
  expense_date: true,
  amount_cents: true,
  category: true,
  description: true,
  cycle_slug: true,
  split_method: true,
  is_locked: true,
  currency: true,
  SUM_AMOUNT: true,
  COUNT: true,
  AVG_AMOUNT: true,
  MAX_EXPENSE_DATE: true,
} as const;

function isPermittedSortField(
  field: string,
): field is ReportSpecRequest["sort"]["field"] {
  return Object.prototype.hasOwnProperty.call(
    PERMITTED_REPORT_SORT_FIELD_MAP,
    field,
  );
}

function filterPermittedSortFields(
  fields: readonly string[],
): ReportSpecRequest["sort"]["field"][] {
  return fields.filter(isPermittedSortField);
}
const getZeroSnapshot = () => 0;

function appendHandshakeEntry(
  prev: AiReportContextHandshakeEntry[],
  source: AiReportContextHandshakeEntry["source"],
  summary: string,
): AiReportContextHandshakeEntry[] {
  const entry: AiReportContextHandshakeEntry = {
    source,
    summary,
    timestamp: new Date().toISOString(),
  };
  return [...prev, entry].slice(
    -AI_REPORT_CLIENT_LIMITS.MAX_CONTEXT_HANDSHAKE_ENTRIES,
  );
}

function formatPlainSortRule(
  field: string,
  direction: "ASC" | "DESC",
): string {
  const label = field.replace(/_/g, " ").toLowerCase();
  const order = direction === "ASC" ? "ascending" : "descending";
  return `${label} ${order}`;
}

export function useAiReportBuilder(params: {
  open: boolean;
  mode: "create" | "edit" | "handoff";
  initialTemplate?: ReportTemplateResource | null;
  initialSpec?: ReportSpecRequest | null;
  initialName?: string | null;
  activeGroupId: string;
  groupIds?: string[];
  groups?: AiBuilderChatRequest["groups"];
  cycle: string;
  navHrefForReport: (templateId: string) => string;
  onClose: () => void;
  onSaved?: (template: ReportTemplateResource) => void;
}) {
  const {
    mode,
    initialTemplate = null,
    initialSpec = null,
    initialName = null,
    activeGroupId,
    groupIds,
    groups,
    cycle,
    navHrefForReport,
    onClose,
    onSaved,
  } = params;

  const router = useRouter();
  const queryClient = useQueryClient();

  const resolvedInitialSpec = React.useMemo(() => {
    const base =
      mode === "edit" && initialTemplate
        ? toReportSpecRequest(initialTemplate.spec)
        : (initialSpec ?? createDefaultReportSpec());
    return {
      ...base,
      allowedSortFields:
        base.allowedSortFields !== undefined
          ? filterPermittedSortFields(base.allowedSortFields)
          : [],
    };
  }, [initialSpec, initialTemplate, mode]);

  const resolvedInitialTitle =
    (mode === "edit" ? initialTemplate?.name : initialName) ??
    "Untitled Report";

  const [title, setTitle] = React.useState(resolvedInitialTitle);
  const [description, setDescription] = React.useState<string | null>(
    mode === "edit" ? (initialTemplate?.description ?? null) : null,
  );
  const [spec, setSpec] = React.useState<ReportSpecRequest>(resolvedInitialSpec);
  const [messages, setMessages] = React.useState<
    Array<{
      id: string;
      role: "user" | "assistant";
      content: string;
      previewLabel?: string;
      previewSnippet?: string;
      previewImageDataUrl?: string | null;
      responseSource?: AiReportResponseSource;
      clarificationCandidates?: AiBuilderChatDataResource["clarificationCandidates"];
      snapshot?: {
        spec: ReportSpecRequest;
        title: string;
        description: string | null;
        enabledSortFields: string[];
        selectedTarget: AiReportInspectedTarget | null;
        pendingAction: AiReportPendingAction | null;
        contextualChips: string[];
        defaultBehaviorMode: "menu" | "sort" | "filter" | null;
        handshakeEntries: AiReportContextHandshakeEntry[];
        preview: ReportExecutionResponse | null;
        page: number;
      };
    }>
  >([]);
  const [chatInput, setChatInput] = React.useState("");
  const [chatLoading, setChatLoading] = React.useState(false);
  const [aiError, setAiError] = React.useState<{
    title: string;
    message: string;
  } | null>(null);
  const [responseSource, setResponseSource] =
    React.useState<AiReportResponseSource | null>(null);
  const [fallbackReason, setFallbackReason] =
    React.useState<AiReportFallbackReason | null>(null);
  const [isReconnecting, setIsReconnecting] = React.useState(false);
  const [reconnectFeedback, setReconnectFeedback] = React.useState<
    string | null
  >(null);
  const [isInspecting, setIsInspecting] = React.useState(false);
  const [selectedTarget, setSelectedTarget] =
    React.useState<AiReportInspectedTarget | null>(null);
  const [pendingAction, setPendingAction] =
    React.useState<AiReportPendingAction | null>(null);
  const [contextualChips, setContextualChips] = React.useState<string[]>([]);
  const [enabledSortFields, setEnabledSortFields] = React.useState<string[]>(
    () => resolvedInitialSpec.allowedSortFields ?? [],
  );
  const [defaultBehaviorMode, setDefaultBehaviorMode] = React.useState<
    "menu" | "sort" | "filter" | null
  >(null);
  const [handshakeEntries, setHandshakeEntries] = React.useState<
    AiReportContextHandshakeEntry[]
  >([]);
  const [preview, setPreview] = React.useState<ReportExecutionResponse | null>(
    () => buildSamplePreviewExecution(resolvedInitialSpec, cycle),
  );
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [previewError, setPreviewError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const [mobilePane, setMobilePane] = React.useState<"chat" | "preview">(
    mode === "handoff" ? "preview" : "chat",
  );
  const [page, setPage] = React.useState(1);

  const activeControllerRef = React.useRef<AbortController | null>(null);
  const chatControllerRef = React.useRef<AbortController | null>(null);
  const pendingChatRef = React.useRef<{
    userMessageId: string;
    draftText: string;
  } | null>(null);
  const probeControllerRef = React.useRef<AbortController | null>(null);
  const previewSeqRef = React.useRef(0);
  const savingRef = React.useRef(false);

  const subscribeAbortCleanup = React.useCallback(() => {
    return () => {
      activeControllerRef.current?.abort();
      chatControllerRef.current?.abort();
      probeControllerRef.current?.abort();
    };
  }, []);
  React.useSyncExternalStore(
    subscribeAbortCleanup,
    getNullSnapshot,
    getNullSnapshot,
  );

  const subscribeConnectivity = React.useCallback(() => {
    if (typeof window === "undefined") return () => {};
    const handleOnline = () => {
      resetReportLiveCooldown(builderCooldownState);
      setFallbackReason(null);
      setReconnectFeedback(null);
    };
    const handleOffline = () => {
      setFallbackReason(AI_REPORT_FALLBACK_REASON.OFFLINE);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);
  React.useSyncExternalStore(
    subscribeConnectivity,
    getZeroSnapshot,
    getZeroSnapshot,
  );

  const handleTestLiveData = React.useCallback(
    async (targetPage = 1, overrideSpec?: ReportSpecRequest) => {
      activeControllerRef.current?.abort();
      const controller = new AbortController();
      activeControllerRef.current = controller;
      const seq = ++previewSeqRef.current;

      setPreviewLoading(true);
      setPreviewError(null);
      try {
        const payload = await postLivePreview(
          {
            spec: overrideSpec ?? spec,
            activeGroupId,
            anchorCycleSlug: cycle,
            page: targetPage,
            groups,
          },
          controller.signal,
        );
        if (controller.signal.aborted || seq !== previewSeqRef.current) return;
        setPreview(payload);
        setPage(targetPage);
      } catch (err: unknown) {
        if (
          controller.signal.aborted ||
          seq !== previewSeqRef.current ||
          isAbortError(err)
        ) {
          return;
        }
        setPreviewError(
          err instanceof Error ? err.message : "Failed to load live preview.",
        );
      } finally {
        if (seq === previewSeqRef.current) {
          setPreviewLoading(false);
        }
      }
    },
    [activeGroupId, cycle, groups, spec],
  );

  const handleSendMessage = React.useCallback(
    async (
      overridePrompt?: string,
      targetOverride?: AiReportInspectedTarget | null,
    ) => {
      const text = (overridePrompt ?? chatInput).trim();
      if (!text || chatLoading) return;
      const effectiveTarget =
        targetOverride !== undefined ? targetOverride : selectedTarget;

      const userMessageId = `user-${Date.now()}-${messages.length}`;
      const userSnapshot = {
        spec,
        title,
        description,
        enabledSortFields,
        selectedTarget,
        pendingAction,
        contextualChips,
        defaultBehaviorMode,
        handshakeEntries,
        preview,
        page,
      };
      const nextMessages = [
        ...messages,
        {
          id: userMessageId,
          role: "user" as const,
          content: text,
          snapshot: userSnapshot,
        },
      ];
      setMessages(nextMessages);
      if (!overridePrompt) setChatInput("");
      setAiError(null);

      if (/^default\s+behaviou?r$/i.test(text)) {
        const hasDefaults =
          enabledSortFields.length > 0 ||
          (spec.filters.categories?.length ?? 0) > 0;
        const stamp = Date.now();
        setDefaultBehaviorMode("menu");
        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-${stamp}-${prev.length}`,
            role: "assistant" as const,
            content: hasDefaults
              ? "What default behavior would you like to update?"
              : "Nothing is set yet. What default behavior would you like to configure?",
            responseSource: AI_REPORT_RESPONSE_SOURCE.INTERNAL,
          },
        ]);
        return;
      }

      if (/^default\s+sort(?:\s+by)?$/i.test(text)) {
        const stamp = Date.now();
        if (enabledSortFields.length === 0) {
          setDefaultBehaviorMode(null);
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-${stamp}-${prev.length}`,
              role: "assistant" as const,
              content:
                "No columns have sorting enabled yet. Select a column on the preview and click Allow sort first.",
              responseSource: AI_REPORT_RESPONSE_SOURCE.INTERNAL,
            },
          ]);
          return;
        }
        setDefaultBehaviorMode("sort");
        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-${stamp}-${prev.length}`,
            role: "assistant" as const,
            content: "Choose the default sort field and order.",
            responseSource: AI_REPORT_RESPONSE_SOURCE.INTERNAL,
          },
        ]);
        return;
      }

      if (/^always[-\s]+active\s+filters?$/i.test(text)) {
        setDefaultBehaviorMode("filter");
        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-${Date.now()}-${prev.length}`,
            role: "assistant" as const,
            content: "Select the filters that should always be active.",
            responseSource: AI_REPORT_RESPONSE_SOURCE.INTERNAL,
          },
        ]);
        return;
      }

      if (effectiveTarget && /\ballow\s+sort(?:\s+by\s+it)?\b/i.test(text)) {
        const targetKey = effectiveTarget.targetKey ?? "";
        const stamp = Date.now();
        if (isPermittedSortField(targetKey)) {
          const validExisting = filterPermittedSortFields(enabledSortFields);
          const nextAllowed = validExisting.includes(targetKey)
            ? validExisting
            : [...validExisting, targetKey];
          setEnabledSortFields(nextAllowed);
          setSpec((prev) => ({
            ...prev,
            allowedSortFields: nextAllowed,
          }));
          setSelectedTarget(null);
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-${stamp}-${prev.length}`,
              role: "assistant" as const,
              content: `Enabled sorting on ${effectiveTarget.label}.`,
              responseSource: AI_REPORT_RESPONSE_SOURCE.INTERNAL,
            },
          ]);
        } else {
          setSelectedTarget(null);
          setMessages((prev) => [
            ...prev,
            {
              id: `assistant-${stamp}-${prev.length}`,
              role: "assistant" as const,
              content: `${effectiveTarget.label} does not support sorting.`,
              responseSource: AI_REPORT_RESPONSE_SOURCE.INTERNAL,
            },
          ]);
        }
        return;
      }

      setChatLoading(true);
      pendingChatRef.current = {
        userMessageId,
        draftText: text,
      };

      chatControllerRef.current?.abort();
      const controller = new AbortController();
      chatControllerRef.current = controller;

      try {
        const recentTurns = nextMessages
          .slice(-MAX_CHAT_HISTORY_TURNS)
          .map(({ role, content }) => ({ role, content }));
        const availablePayers = (preview?.data.entities ?? [])
          .filter((e) => e.entityType === "USER" && e.id && e.label)
          .map((e) => ({ id: e.id, label: e.label }));
        const result = await sendReportBuilderMessage({
          messages: recentTurns,
          currentSpec: spec,
          anchorCycleSlug: cycle,
          groupId: activeGroupId,
          groups,
          availablePayers,
          handshakeEntries,
          selectedTarget: effectiveTarget,
          pendingAction,
          cooldownState: builderCooldownState,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;

        if (!result.ok) {
          setMessages((prev) =>
            prev.filter((item) => item.id !== userMessageId),
          );
          if (!overridePrompt) {
            setChatInput((prev) => (prev.trim().length === 0 ? text : prev));
          }
          setAiError({
            title: result.title,
            message: result.description,
          });
          return;
        }

        const clearedFallback =
          result.fallbackReason === null || !result.rejectedOffline;
        setResponseSource(result.responseSource);
        setFallbackReason(clearedFallback ? null : result.fallbackReason);
        if (clearedFallback) {
          setReconnectFeedback(null);
        }

        if (
          result.responseSource === AI_REPORT_RESPONSE_SOURCE.INTERNAL &&
          result.changeSummary
        ) {
          setHandshakeEntries((prev) =>
            appendHandshakeEntry(prev, "INTERNAL", result.changeSummary ?? ""),
          );
        }

        if (result.data.spec) {
          const nextFromAi = toReportSpecRequest(result.data.spec);
          setSpec((prev) => ({
            ...nextFromAi,
            ...(prev.allowedSortFields !== undefined
              ? { allowedSortFields: prev.allowedSortFields }
              : {}),
          }));
        }
        if (
          result.data.suggestedName &&
          (!title.trim() ||
            title === "Untitled Report" ||
            result.changeSummary?.startsWith("Renamed report"))
        ) {
          setTitle(result.data.suggestedName);
        }
        if (result.data.suggestedDescription) {
          setDescription(result.data.suggestedDescription);
        }
        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-${Date.now()}-${prev.length}`,
            role: "assistant" as const,
            content: result.data.assistantMessage,
            responseSource: result.responseSource,
            clarificationCandidates: result.data.clarificationCandidates,
          },
        ]);
        if (result.data.status === "CLARIFY") {
          const nextChips =
            result.quickChips && result.quickChips.length > 0
              ? result.quickChips
              : result.data.clarificationCandidates.map((c) => c.label);
          setContextualChips(nextChips);
          setPendingAction(result.pendingAction ?? null);
        } else {
          setContextualChips([]);
          setPendingAction(null);
        }
        if (result.data.status === "READY") {
          const wasLive = Boolean(preview && !preview.meta?.isMock);
          activeControllerRef.current?.abort();
          previewSeqRef.current += 1;
          if (wasLive && result.data.spec) {
            const nextFromAi = toReportSpecRequest(result.data.spec);
            void handleTestLiveData(1, {
              ...nextFromAi,
              ...(spec.allowedSortFields !== undefined
                ? { allowedSortFields: spec.allowedSortFields }
                : {}),
            });
          } else {
            setPreviewLoading(false);
            setPreview(
              toPreviewExecution(
                { data: result.data, meta: result.meta },
                cycle,
              ),
            );
          }
          setPage(1);
          setSelectedTarget(null);
        }
      } catch (err: unknown) {
        if (controller.signal.aborted || isAbortError(err)) return;
        setMessages((prev) => prev.filter((item) => item.id !== userMessageId));
        if (!overridePrompt) {
          setChatInput((prev) => (prev.trim().length === 0 ? text : prev));
        }
        setAiError({
          title: "AI assistant unavailable",
          message:
            err instanceof Error
              ? err.message
              : "AI assistant unavailable. You can still edit filters and save manually.",
        });
      } finally {
        if (pendingChatRef.current?.userMessageId === userMessageId) {
          pendingChatRef.current = null;
        }
        if (chatControllerRef.current === controller) {
          setChatLoading(false);
        }
      }
    },
    [
      activeGroupId,
      chatInput,
      chatLoading,
      contextualChips,
      cycle,
      defaultBehaviorMode,
      description,
      enabledSortFields,
      groups,
      handleTestLiveData,
      handshakeEntries,
      messages,
      page,
      pendingAction,
      preview,
      selectedTarget,
      spec,
      title,
    ],
  );

  const handleReconnect = React.useCallback(async () => {
    if (isReconnecting) return;
    probeControllerRef.current?.abort();
    const controller = new AbortController();
    probeControllerRef.current = controller;
    setIsReconnecting(true);
    setReconnectFeedback(null);
    resetReportLiveCooldown(builderCooldownState);
    try {
      const probe = await probeReportLiveAi({
        anchorCycleSlug: cycle,
        groupId: activeGroupId,
        currentSpec: spec,
        cooldownState: builderCooldownState,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (probe.ok) {
        setFallbackReason(null);
        setReconnectFeedback(null);
      } else {
        setFallbackReason(probe.reason);
        setReconnectFeedback(AI_REPORT_CLIENT_MESSAGES.STILL_OFFLINE_LABEL);
      }
    } catch (err: unknown) {
      if (controller.signal.aborted || isAbortError(err)) return;
      throw err;
    } finally {
      if (probeControllerRef.current === controller) {
        setIsReconnecting(false);
      }
    }
  }, [activeGroupId, cycle, isReconnecting, spec]);

  const handleToggleLiveData = React.useCallback(async () => {
    const currentlyLive = Boolean(preview && !preview.meta?.isMock);
    if (currentlyLive) {
      activeControllerRef.current?.abort();
      previewSeqRef.current += 1;
      setPreviewLoading(false);
      setPreviewError(null);
      setPage(1);
      setPreview(buildSamplePreviewExecution(spec, cycle));
      return;
    }
    await handleTestLiveData(1);
  }, [cycle, handleTestLiveData, preview, spec]);

  const handleSave = React.useCallback(async () => {
    if (saving || savingRef.current) return;
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setSaveError("Please enter a report title before saving.");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const resolvedGroupIds = groupIds ?? groups?.map((group) => group.id);
      const saved = await saveAndRunReportTemplate({
        templateId: mode === "edit" ? initialTemplate?.id : null,
        name: trimmedTitle,
        description,
        spec,
        activeGroupId,
        groupIds: resolvedGroupIds,
        cycle,
      });
      await queryClient.invalidateQueries({ queryKey: reportKeys.templatesAll });
      onSaved?.(saved.data);
      onClose();
      if (mode === "edit") router.refresh();
      router.push(navHrefForReport(saved.data.id));
    } catch (err: unknown) {
      setSaveError(
        err instanceof Error ? err.message : "Failed to save report template.",
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [
    activeGroupId,
    cycle,
    description,
    groupIds,
    groups,
    initialTemplate,
    mode,
    navHrefForReport,
    onClose,
    onSaved,
    queryClient,
    router,
    saving,
    spec,
    title,
  ]);

  const isLivePreview = Boolean(preview && !preview.meta?.isMock);

  const applySpecChange = React.useCallback(
    (nextSpec: ReportSpecRequest) => {
      setSpec(nextSpec);
      setPage(1);
      if (isLivePreview) {
        void handleTestLiveData(1, nextSpec);
      } else {
        setPreview(buildSamplePreviewExecution(nextSpec, cycle));
      }
    },
    [cycle, handleTestLiveData, isLivePreview],
  );

  const handleStartInspect = React.useCallback(() => {
    setIsInspecting(true);
  }, []);

  const handleCancelInspect = React.useCallback(() => {
    setIsInspecting(false);
  }, []);

  const handleCancelSubflow = React.useCallback(() => {
    setPendingAction(null);
    setContextualChips([]);
    setSelectedTarget(null);
    setIsInspecting(false);
    setDefaultBehaviorMode(null);
  }, []);

  const handleSelectInspectTarget = React.useCallback(
    (target: AiReportInspectedTarget) => {
      setSelectedTarget(target);
      setContextualChips([]);
      setIsInspecting(false);
      setMobilePane("chat");
      const summary = target.textSnippet
        ? `Selected ${target.label}: "${target.textSnippet.slice(0, 80)}"`
        : `Selected ${target.label}`;
      setHandshakeEntries((prev) =>
        appendHandshakeEntry(prev, "INSPECT_TARGET", summary),
      );
      if (pendingAction === AI_REPORT_PENDING_ACTION.ADD_FILTER) {
        setPendingAction(null);
        void handleSendMessage("Add filter by it", target);
        return;
      }
      if (pendingAction === AI_REPORT_PENDING_ACTION.REMOVE_FILTER) {
        setPendingAction(null);
        void handleSendMessage("Remove filter", target);
        return;
      }
      if (pendingAction === AI_REPORT_PENDING_ACTION.REMOVE_COLUMN) {
        setPendingAction(null);
        void handleSendMessage("Remove column", target);
        return;
      }
      const stamp = Date.now();
      const inspectSnapshot = {
        spec,
        title,
        description,
        enabledSortFields,
        selectedTarget,
        pendingAction,
        contextualChips,
        defaultBehaviorMode,
        handshakeEntries,
        preview,
        page,
      };
      setMessages((prev) => [
        ...prev,
        {
          id: `user-${stamp}-${prev.length}`,
          role: "user" as const,
          content: `Selected ${target.label}`,
          previewLabel: target.label,
          previewSnippet: target.textSnippet,
          previewImageDataUrl: target.previewImageDataUrl ?? null,
          snapshot: inspectSnapshot,
        },
        {
          id: `assistant-${stamp}-${prev.length + 1}`,
          role: "assistant" as const,
          content: `You selected ${target.label}, what do you want me to do with it?`,
          responseSource: AI_REPORT_RESPONSE_SOURCE.INTERNAL,
        },
      ]);
    },
    [
      contextualChips,
      defaultBehaviorMode,
      description,
      enabledSortFields,
      handleSendMessage,
      handshakeEntries,
      page,
      pendingAction,
      preview,
      selectedTarget,
      spec,
      title,
    ],
  );

  const handleCancelRequest = React.useCallback(() => {
    const pending = pendingChatRef.current;
    chatControllerRef.current?.abort();
    chatControllerRef.current = null;
    pendingChatRef.current = null;
    setChatLoading(false);
    setAiError(null);
    if (pending) {
      setMessages((prev) =>
        prev.filter((item) => item.id !== pending.userMessageId),
      );
      setChatInput((prev) =>
        prev.trim().length === 0 ? pending.draftText : prev,
      );
    }
  }, []);

  const handleRevertMessage = React.useCallback(
    (messageId: string) => {
      const idx = messages.findIndex(
        (entry) => entry.id === messageId && entry.role === "user",
      );
      if (idx < 0) return;
      const target = messages[idx];
      if (!target) return;
      chatControllerRef.current?.abort();
      chatControllerRef.current = null;
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
      previewSeqRef.current += 1;
      setChatLoading(false);
      setPreviewLoading(false);
      setAiError(null);
      setIsInspecting(false);
      setMessages(messages.slice(0, idx));
      if (target.snapshot) {
        setSpec(target.snapshot.spec);
        setTitle(target.snapshot.title);
        setDescription(target.snapshot.description);
        setEnabledSortFields(target.snapshot.enabledSortFields);
        setSelectedTarget(target.snapshot.selectedTarget);
        setPendingAction(target.snapshot.pendingAction);
        setContextualChips(target.snapshot.contextualChips);
        setDefaultBehaviorMode(target.snapshot.defaultBehaviorMode);
        setHandshakeEntries(target.snapshot.handshakeEntries);
        setPreview(target.snapshot.preview);
        setPage(target.snapshot.page);
      }
      setChatInput(target.content);
    },
    [messages],
  );

  const updateFilters = React.useCallback(
    (patch: Partial<ReportSpecRequest["filters"]>) => {
      applySpecChange({ ...spec, filters: { ...spec.filters, ...patch } });
    },
    [applySpecChange, spec],
  );

  const handleReorderColumns = React.useCallback(
    (nextColumnOrder: string[]) => {
      applySpecChange({ ...spec, columns: nextColumnOrder });
    },
    [applySpecChange, spec],
  );

  const handleSortChange = React.useCallback(
    (field: string) => {
      if (!isPermittedSortField(field)) return;
      const sameField = spec.sort.field.toLowerCase() === field.toLowerCase();
      applySpecChange({
        ...spec,
        sort: {
          field,
          direction: sameField
            ? spec.sort.direction === "ASC"
              ? "DESC"
              : "ASC"
            : "DESC",
        },
      });
    },
    [applySpecChange, spec],
  );

  const handleCancelDefaultBehavior = React.useCallback(() => {
    setDefaultBehaviorMode(null);
    setMessages((prev) => [
      ...prev,
      {
        id: `assistant-${Date.now()}-${prev.length}`,
        role: "assistant" as const,
        content: "Cancelled default behavior setup.",
        responseSource: AI_REPORT_RESPONSE_SOURCE.INTERNAL,
      },
    ]);
  }, []);

  const handleSubmitDefaultSort = React.useCallback(
    (
      rules: Array<{
        field: ReportSpecRequest["sort"]["field"];
        direction: ReportSpecRequest["sort"]["direction"];
      }>,
    ) => {
      setDefaultBehaviorMode(null);
      const validRules = rules.filter((r) => isPermittedSortField(r.field));
      const primary = validRules[0];
      if (!primary) return;
      applySpecChange({
        ...spec,
        sort: { field: primary.field, direction: primary.direction },
        sorts: validRules,
      });
      const summary = `Updated the default sort behavior to set ${validRules
        .map((r) => formatPlainSortRule(r.field, r.direction))
        .join(", ")}.`;
      setHandshakeEntries((prev) =>
        appendHandshakeEntry(prev, "USER_SELECTION", summary),
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}-${prev.length}`,
          role: "assistant" as const,
          content: summary,
          responseSource: AI_REPORT_RESPONSE_SOURCE.INTERNAL,
        },
      ]);
    },
    [applySpecChange, spec],
  );

  const handleSubmitDefaultFilters = React.useCallback(
    (categories: string[]) => {
      setDefaultBehaviorMode(null);
      applySpecChange({
        ...spec,
        filters: {
          ...spec.filters,
          categories: categories.length > 0 ? categories : undefined,
        },
      });
      const summary =
        categories.length > 0
          ? `Updated always-active filters: ${categories.join(", ")}.`
          : "Cleared always-active category filters.";
      setHandshakeEntries((prev) =>
        appendHandshakeEntry(prev, "USER_SELECTION", summary),
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}-${prev.length}`,
          role: "assistant" as const,
          content: summary,
          responseSource: AI_REPORT_RESPONSE_SOURCE.INTERNAL,
        },
      ]);
    },
    [applySpecChange, spec],
  );

  const handleResetFilters = React.useCallback(() => {
    applySpecChange({
      ...spec,
      filters: { ...resolvedInitialSpec.filters },
    });
  }, [applySpecChange, resolvedInitialSpec.filters, spec]);

  return {
    title,
    setTitle,
    spec,
    messages,
    chatInput,
    setChatInput,
    chatLoading,
    aiError,
    setAiError,
    responseSource,
    fallbackReason,
    isReconnecting,
    reconnectFeedback,
    isInspecting,
    selectedTarget,
    pendingAction,
    contextualChips,
    enabledSortFields,
    defaultBehaviorMode,
    handshakeEntries,
    preview,
    previewLoading,
    previewError,
    setPreviewError,
    saving,
    saveError,
    setSaveError,
    mobilePane,
    setMobilePane,
    page,
    setPage,
    handleSendMessage,
    handleCancelRequest,
    handleRevertMessage,
    handleStartInspect,
    handleCancelInspect,
    handleCancelSubflow,
    handleSelectInspectTarget,
    handleCancelDefaultBehavior,
    handleSubmitDefaultSort,
    handleSubmitDefaultFilters,
    handleReconnect,
    handleTestLiveData,
    handleToggleLiveData,
    handleSave,
    updateFilters,
    handleSortChange,
    handleReorderColumns,
    handleResetFilters,
  };
}
