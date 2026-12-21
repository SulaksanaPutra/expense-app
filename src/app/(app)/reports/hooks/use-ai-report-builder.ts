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
  ReportSpecResource,
  ReportTemplateResource,
} from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import {
  AI_REPORT_CLIENT_LIMITS,
  AI_REPORT_CLIENT_MESSAGES,
  AI_REPORT_FALLBACK_REASON,
  AI_REPORT_RESPONSE_SOURCE,
  type AiReportContextHandshakeEntry,
  type AiReportFallbackReason,
  type AiReportInspectedTarget,
  type AiReportResponseSource,
  type DeterministicOptionGroupKey,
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
  probeReportLiveAi,
  resetReportLiveCooldown,
  sendReportBuilderMessage,
} from "@/app/(app)/reports/utils/ai-report-client";
import {
  applyDeterministicOptionChange,
  buildDeterministicOptionCatalog,
} from "@/app/(app)/reports/utils/ai-report-deterministic-catalog";

const getNullSnapshot = () => null;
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
    if (mode === "edit" && initialTemplate) {
      return toReportSpecRequest(initialTemplate.spec);
    }
    return initialSpec ?? createDefaultReportSpec();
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
      responseSource?: AiReportResponseSource;
      interpretedSpec?: ReportSpecResource | null;
      resolvedEntities?: AiBuilderChatDataResource["resolvedEntities"];
      clarificationCandidates?: AiBuilderChatDataResource["clarificationCandidates"];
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
  const previewSeqRef = React.useRef(0);
  const savingRef = React.useRef(false);

  const subscribeAbortCleanup = React.useCallback(() => {
    return () => {
      activeControllerRef.current?.abort();
      chatControllerRef.current?.abort();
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
      resetReportLiveCooldown();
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

  const availablePayers = React.useMemo(() => {
    const entities = preview?.data.entities ?? [];
    if (!Array.isArray(entities)) return [];
    return entities
      .filter((entity) => entity.entityType === "USER")
      .map((entity) => ({ id: entity.id, label: entity.label }));
  }, [preview?.data.entities]);

  const optionCatalog = React.useMemo(
    () => buildDeterministicOptionCatalog(spec, { availablePayers }),
    [availablePayers, spec],
  );

  const handleSendMessage = React.useCallback(
    async (overridePrompt?: string) => {
      const text = (overridePrompt ?? chatInput).trim();
      if (!text || chatLoading) return;

      const userMessageId = `user-${Date.now()}-${messages.length}`;
      const nextMessages = [
        ...messages,
        { id: userMessageId, role: "user" as const, content: text },
      ];
      setMessages(nextMessages);
      if (!overridePrompt) setChatInput("");
      setChatLoading(true);
      setAiError(null);

      chatControllerRef.current?.abort();
      const controller = new AbortController();
      chatControllerRef.current = controller;

      try {
        const recentTurns = nextMessages
          .slice(-MAX_CHAT_HISTORY_TURNS)
          .map(({ role, content }) => ({ role, content }));
        const result = await sendReportBuilderMessage({
          messages: recentTurns,
          currentSpec: spec,
          anchorCycleSlug: cycle,
          groupId: activeGroupId,
          groups,
          handshakeEntries,
          selectedTarget,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;

        if (!result.ok) {
          setMessages((prev) =>
            prev.filter((item) => item.id !== userMessageId),
          );
          setAiError({
            title: result.title,
            message: result.description,
          });
          return;
        }

        setResponseSource(result.responseSource);
        setFallbackReason(result.fallbackReason);
        if (result.fallbackReason === null) {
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
          setSpec(toReportSpecRequest(result.data.spec));
        }
        if (
          result.data.suggestedName &&
          (!title.trim() || title === "Untitled Report")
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
            interpretedSpec: result.data.spec,
            resolvedEntities: result.data.resolvedEntities,
            clarificationCandidates: result.data.clarificationCandidates,
          },
        ]);
        if (result.data.status === "READY") {
          setPreview(
            toPreviewExecution(
              { data: result.data, meta: result.meta },
              cycle,
            ),
          );
          setPage(1);
        }
      } catch (err: unknown) {
        if (controller.signal.aborted || isAbortError(err)) return;
        setMessages((prev) => prev.filter((item) => item.id !== userMessageId));
        setAiError({
          title: "AI assistant unavailable",
          message:
            err instanceof Error
              ? err.message
              : "AI assistant unavailable. You can still edit filters and save manually.",
        });
      } finally {
        if (chatControllerRef.current === controller) {
          setChatLoading(false);
        }
      }
    },
    [
      activeGroupId,
      chatInput,
      chatLoading,
      cycle,
      groups,
      handshakeEntries,
      messages,
      selectedTarget,
      spec,
      title,
    ],
  );

  const handleReconnect = React.useCallback(async () => {
    if (isReconnecting) return;
    setIsReconnecting(true);
    setReconnectFeedback(null);
    resetReportLiveCooldown();
    try {
      const probe = await probeReportLiveAi({
        anchorCycleSlug: cycle,
        groupId: activeGroupId,
        currentSpec: spec,
      });
      if (probe.ok) {
        setFallbackReason(null);
        setReconnectFeedback(null);
      } else {
        setFallbackReason(probe.reason);
        setReconnectFeedback(AI_REPORT_CLIENT_MESSAGES.STILL_OFFLINE_LABEL);
      }
    } finally {
      setIsReconnecting(false);
    }
  }, [activeGroupId, cycle, isReconnecting, spec]);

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

  const handleDeterministicOptionSelect = React.useCallback(
    (
      key: DeterministicOptionGroupKey,
      value: string | string[] | boolean | null,
    ) => {
      const { spec: nextSpec, changeSummary } = applyDeterministicOptionChange(
        spec,
        key,
        value,
      );
      applySpecChange(nextSpec);
      setHandshakeEntries((prev) =>
        appendHandshakeEntry(prev, "USER_SELECTION", changeSummary),
      );
    },
    [applySpecChange, spec],
  );

  const handleStartInspect = React.useCallback(() => {
    setIsInspecting(true);
  }, []);

  const handleCancelInspect = React.useCallback(() => {
    setIsInspecting(false);
  }, []);

  const handleSelectInspectTarget = React.useCallback(
    (target: AiReportInspectedTarget) => {
      setSelectedTarget(target);
      setIsInspecting(false);
      const summary = target.textSnippet
        ? `Selected ${target.label}: "${target.textSnippet.slice(0, 80)}"`
        : `Selected ${target.label}`;
      setHandshakeEntries((prev) =>
        appendHandshakeEntry(prev, "INSPECT_TARGET", summary),
      );
    },
    [],
  );

  const handleClearSelectedTarget = React.useCallback(() => {
    setSelectedTarget(null);
  }, []);

  const updateFilters = React.useCallback(
    (patch: Partial<ReportSpecRequest["filters"]>) => {
      applySpecChange({ ...spec, filters: { ...spec.filters, ...patch } });
    },
    [applySpecChange, spec],
  );

  const handleSortChange = React.useCallback(
    (field: string) => {
      const sameField = spec.sort.field.toLowerCase() === field.toLowerCase();
      applySpecChange({
        ...spec,
        sort: {
          field: field as ReportSpecRequest["sort"]["field"],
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
    optionCatalog,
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
    handleDeterministicOptionSelect,
    handleStartInspect,
    handleCancelInspect,
    handleSelectInspectTarget,
    handleClearSelectedTarget,
    handleReconnect,
    handleTestLiveData,
    handleToggleLiveData,
    handleSave,
    updateFilters,
    handleSortChange,
    handleResetFilters,
  };
}
