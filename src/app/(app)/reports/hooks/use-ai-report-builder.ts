"use client";

import { reportKeys } from "@/lib/query/report-keys";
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
import { downloadDynamicReportCsv } from "@/utils/export";
import {
  BuilderApiError,
  buildSamplePreviewExecution,
  createDefaultReportSpec,
  isAbortError,
  MAX_CHAT_HISTORY_TURNS,
  postBuilderChat,
  postLivePreview,
  saveAndRunReportTemplate,
  toPreviewExecution,
  toReportSpecRequest,
} from "@/app/(app)/reports/utils/ai-report-builder-helpers";

const getNullSnapshot = () => null;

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
  const exportingRef = React.useRef(false);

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
        const payload = await postBuilderChat(
          {
            messages: recentTurns,
            currentSpec: spec,
            anchorCycleSlug: cycle,
            groups,
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (payload.data.spec) setSpec(toReportSpecRequest(payload.data.spec));
        if (
          payload.data.suggestedName &&
          (!title.trim() || title === "Untitled Report")
        ) {
          setTitle(payload.data.suggestedName);
        }
        if (payload.data.suggestedDescription) {
          setDescription(payload.data.suggestedDescription);
        }
        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-${Date.now()}-${prev.length}`,
            role: "assistant" as const,
            content: payload.data.assistantMessage,
            interpretedSpec: payload.data.spec,
            resolvedEntities: payload.data.resolvedEntities,
            clarificationCandidates: payload.data.clarificationCandidates,
          },
        ]);
        if (payload.data.status === "READY") {
          setPreview(toPreviewExecution(payload, cycle));
          setPage(1);
        }
      } catch (err: unknown) {
        if (controller.signal.aborted || isAbortError(err)) return;
        setMessages((prev) => prev.filter((item) => item.id !== userMessageId));
        const isRateLimit = err instanceof BuilderApiError && err.status === 429;
        setAiError({
          title: isRateLimit ? "AI rate limit reached" : "AI assistant unavailable",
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
    [chatInput, chatLoading, cycle, groups, messages, spec, title],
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

  const handleExportCsv = React.useCallback(async () => {
    if (!preview || preview.meta?.isMock || exportingRef.current) return;
    exportingRef.current = true;
    setPreviewError(null);
    try {
      const fullPayload = await postLivePreview({
        spec,
        activeGroupId,
        anchorCycleSlug: cycle,
        page: 1,
        exportAll: true,
        groups,
      });
      if (fullPayload.meta?.isMock) return;
      downloadDynamicReportCsv({
        templateName: title || "report",
        cycleSlug: cycle,
        columns: fullPayload.data.columns,
        rows: fullPayload.data.rows,
        entities: fullPayload.data.entities,
      });
    } catch (err: unknown) {
      setPreviewError(
        err instanceof Error ? err.message : "Failed to export CSV.",
      );
    } finally {
      exportingRef.current = false;
    }
  }, [activeGroupId, cycle, groups, preview, spec, title]);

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
    activeGroupId, cycle, description, groupIds, groups, initialTemplate, mode,
    navHrefForReport, onClose, onSaved, queryClient, router, saving, spec, title,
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
    title, setTitle, spec, messages, chatInput, setChatInput, chatLoading,
    aiError, setAiError, preview, previewLoading, previewError, setPreviewError,
    saving, saveError, setSaveError, mobilePane, setMobilePane, page, setPage,
    handleSendMessage, handleTestLiveData, handleExportCsv, handleSave,
    updateFilters, handleSortChange, handleResetFilters,
  };
}
