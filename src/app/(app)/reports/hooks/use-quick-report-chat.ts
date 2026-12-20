"use client";

import * as React from "react";
import type {
  AiQuickChatDataResource,
  AiQuickChatRequest,
} from "@/dto/ai-reports";
import type {
  CreateReportTemplateRequest,
  ReportSpecRequest,
  ReportSpecResource,
} from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import {
  AI_REPORT_CLIENT_LIMITS,
  AI_REPORT_CLIENT_MESSAGES,
  type AiReportContextHandshakeEntry,
  type AiReportFallbackReason,
  type DeterministicOptionGroupKey,
  type DeterministicReportOptionCatalog,
  type QuickReportChatTurn,
} from "@/utils/ai-report-ui-types";
import { fetchResponse, parseJsonSafe } from "@/utils/http";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import {
  buildSamplePreviewExecution,
  createDefaultReportSpec,
  MAX_CHAT_HISTORY_TURNS,
  toReportSpecRequest,
} from "@/app/(app)/reports/utils/ai-report-builder-helpers";
import {
  probeReportLiveAi,
  REPORT_RESPONSE_SOURCE,
  sendQuickReportChatMessage,
} from "@/app/(app)/reports/utils/ai-report-client";
import {
  applyDeterministicOptionChange,
  buildDeterministicOptionCatalog,
} from "@/app/(app)/reports/utils/ai-report-deterministic-catalog";
import {
  extractErrorMessage,
  parseJsonResponse,
} from "@/app/(app)/reports/utils/reports-gallery-api";

export type { QuickReportChatTurn };

const getNullSnapshot = () => null;

function toSpecResource(spec: ReportSpecRequest): ReportSpecResource {
  return {
    schemaVersion: 1,
    dataset: spec.dataset,
    timeWindow: spec.timeWindow,
    groupBy: [...spec.groupBy],
    metrics: [...spec.metrics],
    filterCategories: spec.filters.categories
      ? [...spec.filters.categories]
      : [],
    filterPaidByIds: spec.filters.paidByIds ? [...spec.filters.paidByIds] : [],
    filterSplitMethods: spec.filters.splitMethods
      ? [...spec.filters.splitMethods]
      : [],
    filterIsLocked:
      spec.filters.isLocked !== undefined ? spec.filters.isLocked : null,
    filterSearch: spec.filters.search ?? null,
    sortField: spec.sort.field,
    sortDirection: spec.sort.direction,
    ...(spec.icon ? { icon: spec.icon } : {}),
    ...(spec.iconColor ? { iconColor: spec.iconColor } : {}),
  };
}

function isBrowserOnline(): boolean {
  if (typeof window !== "undefined") {
    const host = window.location?.hostname ?? "";
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
      return true;
    }
  }
  if (typeof navigator !== "undefined" && typeof navigator.onLine === "boolean") {
    return navigator.onLine;
  }
  return true;
}

async function executeQuickSpecPreview(params: {
  spec: ReportSpecRequest;
  groupId?: string;
  cycleSlug?: string;
  groups?: AiQuickChatRequest["groups"];
  signal?: AbortSignal;
}): Promise<ReportExecutionResponse> {
  const effectiveCycleSlug = params.cycleSlug ?? "";
  if (!isBrowserOnline()) {
    return buildSamplePreviewExecution(params.spec, effectiveCycleSlug);
  }

  const hasSpecificGroup =
    Boolean(params.groupId) && params.groupId !== ALL_GROUPS_VALUE;

  try {
    const response = await fetchResponse("/api/reports/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        spec: params.spec,
        ...(hasSpecificGroup
          ? { groupId: params.groupId }
          : params.groups && params.groups.length > 0
            ? { groupIds: params.groups.map((g) => g.id) }
            : {}),
        ...(effectiveCycleSlug ? { cycleSlug: effectiveCycleSlug } : {}),
        page: 1,
        pageSize: 10,
        export: false,
      }),
      signal: params.signal,
    });
    if (!response.ok) {
      return buildSamplePreviewExecution(params.spec, effectiveCycleSlug);
    }
    const payload = await parseJsonSafe<ReportExecutionResponse | null>(
      response,
      null,
      "reports-execute-quick-deterministic",
    );
    if (!payload?.data) {
      return buildSamplePreviewExecution(params.spec, effectiveCycleSlug);
    }
    return payload;
  } catch (err: unknown) {
    if (params.signal?.aborted) {
      throw err;
    }
    return buildSamplePreviewExecution(params.spec, effectiveCycleSlug);
  }
}

export function useQuickReportChat({
  groupId,
  cycleSlug,
  groups,
  onSavedTemplate,
}: {
  groupId?: string;
  cycleSlug?: string;
  groups?: AiQuickChatRequest["groups"];
  onSavedTemplate?: () => void;
}) {
  const [turns, setTurns] = React.useState<QuickReportChatTurn[]>([]);
  const [inputValue, setInputValue] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [savingTurnId, setSavingTurnId] = React.useState<string | null>(null);
  const [banner, setBanner] = React.useState<{
    tone: "error" | "warning" | "success" | "info";
    title: string;
    description?: string;
  } | null>(null);
  const [currentSpec, setCurrentSpec] = React.useState<ReportSpecRequest>(() =>
    createDefaultReportSpec(),
  );
  const [optionCatalog, setOptionCatalog] =
    React.useState<DeterministicReportOptionCatalog>(() =>
      buildDeterministicOptionCatalog(createDefaultReportSpec()),
    );
  const [fallbackReason, setFallbackReason] =
    React.useState<AiReportFallbackReason | null>(null);
  const [isReconnecting, setIsReconnecting] = React.useState(false);
  const [reconnectFeedback, setReconnectFeedback] = React.useState<
    string | null
  >(null);
  const [handshakeEntries, setHandshakeEntries] = React.useState<
    AiReportContextHandshakeEntry[]
  >([]);

  const turnCounterRef = React.useRef(0);
  const sessionEpochRef = React.useRef(0);
  const activeControllerRef = React.useRef<AbortController | null>(null);
  const submittingRef = React.useRef(false);
  const savingTurnRef = React.useRef<string | null>(null);
  const currentSpecRef = React.useRef<ReportSpecRequest>(currentSpec);
  const handshakeEntriesRef =
    React.useRef<AiReportContextHandshakeEntry[]>(handshakeEntries);

  const subscribeAbortCleanup = React.useCallback(() => {
    return () => {
      activeControllerRef.current?.abort();
    };
  }, []);
  React.useSyncExternalStore(
    subscribeAbortCleanup,
    getNullSnapshot,
    getNullSnapshot,
  );

  const nextTurnId = React.useCallback((prefix: string) => {
    turnCounterRef.current += 1;
    return `${prefix}-${turnCounterRef.current}`;
  }, []);

  const recordHandshakeEntry = React.useCallback(
    (
      source: AiReportContextHandshakeEntry["source"],
      summary: string,
    ) => {
      const entry: AiReportContextHandshakeEntry = {
        source,
        summary,
        timestamp: new Date().toISOString(),
      };
      const next = [...handshakeEntriesRef.current, entry].slice(
        -AI_REPORT_CLIENT_LIMITS.MAX_CONTEXT_HANDSHAKE_ENTRIES,
      );
      handshakeEntriesRef.current = next;
      setHandshakeEntries(next);
    },
    [],
  );

  const sendMessage = React.useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || isSubmitting || submittingRef.current) return;

      const epoch = sessionEpochRef.current;
      activeControllerRef.current?.abort();
      const controller = new AbortController();
      activeControllerRef.current = controller;

      const userTurn: QuickReportChatTurn = {
        id: nextTurnId("user"),
        role: "user",
        content: trimmed,
      };
      const updatedHistory: AiQuickChatRequest["messages"] = [
        ...turns.map((t): AiQuickChatRequest["messages"][number] => ({
          role: t.role,
          content: t.content,
        })),
        { role: "user" as const, content: trimmed },
      ].slice(-MAX_CHAT_HISTORY_TURNS);

      setTurns((prev) => [...prev, userTurn]);
      setInputValue("");
      setBanner(null);
      setReconnectFeedback(null);
      submittingRef.current = true;
      setIsSubmitting(true);

      try {
        const result = await sendQuickReportChatMessage({
          messages: updatedHistory,
          currentSpec: currentSpecRef.current,
          activeGroupId:
            groupId && groupId !== ALL_GROUPS_VALUE ? groupId : undefined,
          anchorCycleSlug: cycleSlug || undefined,
          groups,
          handshakeEntries: handshakeEntriesRef.current,
          signal: controller.signal,
        });

        if (controller.signal.aborted || epoch !== sessionEpochRef.current) {
          return;
        }

        if (!result.ok) {
          setBanner({
            tone: result.tone,
            title: result.title,
            description: result.description,
          });
          return;
        }

        if (result.fallbackReason) {
          setFallbackReason(result.fallbackReason);
        } else if (result.responseSource === REPORT_RESPONSE_SOURCE.GEMINI) {
          setFallbackReason(null);
          setReconnectFeedback(null);
        }

        const nextSpec = result.data.spec
          ? toReportSpecRequest(result.data.spec)
          : currentSpecRef.current;
        if (result.data.spec) {
          currentSpecRef.current = nextSpec;
          setCurrentSpec(nextSpec);
        }
        setOptionCatalog(buildDeterministicOptionCatalog(nextSpec));

        if (
          result.responseSource === REPORT_RESPONSE_SOURCE.INTERNAL &&
          result.changeSummary
        ) {
          recordHandshakeEntry("INTERNAL", result.changeSummary);
        }

        setTurns((prev) => [
          ...prev,
          {
            id: nextTurnId("assistant"),
            role: "assistant",
            content: result.data.assistantMessage,
            data: result.data,
            meta: result.meta ?? null,
            isSaved: false,
            responseSource: result.responseSource,
            fallbackReason: result.fallbackReason,
            changeSummary: result.changeSummary ?? null,
            rejectedOffline: Boolean(result.rejectedOffline),
          },
        ]);
      } catch (err: unknown) {
        if (
          controller.signal.aborted ||
          epoch !== sessionEpochRef.current ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setBanner({
          tone: "error",
          title: "Network error",
          description: "Could not reach the server. Please try again.",
        });
      } finally {
        if (epoch === sessionEpochRef.current) {
          submittingRef.current = false;
          setIsSubmitting(false);
        }
      }
    },
    [
      cycleSlug,
      groupId,
      groups,
      isSubmitting,
      nextTurnId,
      recordHandshakeEntry,
      turns,
    ],
  );

  const handleDeterministicOptionSelect = React.useCallback(
    async (
      key: DeterministicOptionGroupKey,
      value: string | string[] | boolean | null,
    ) => {
      const epoch = sessionEpochRef.current;
      activeControllerRef.current?.abort();
      const controller = new AbortController();
      activeControllerRef.current = controller;

      const { spec: nextSpec, changeSummary } = applyDeterministicOptionChange(
        currentSpecRef.current,
        key,
        value,
      );

      currentSpecRef.current = nextSpec;
      setCurrentSpec(nextSpec);
      setOptionCatalog(buildDeterministicOptionCatalog(nextSpec));
      recordHandshakeEntry("USER_SELECTION", changeSummary);
      setBanner(null);

      submittingRef.current = true;
      setIsSubmitting(true);

      try {
        const execution = await executeQuickSpecPreview({
          spec: nextSpec,
          groupId,
          cycleSlug,
          groups,
          signal: controller.signal,
        });

        if (controller.signal.aborted || epoch !== sessionEpochRef.current) {
          return;
        }

        const data: AiQuickChatDataResource = {
          status: "READY",
          assistantMessage: changeSummary,
          suggestedName: null,
          suggestedDescription: null,
          spec: toSpecResource(nextSpec),
          scopeOverride: null,
          resolvedEntities: [],
          clarificationCandidates: [],
          columns: execution.data.columns,
          rows: execution.data.rows,
          filters: execution.data.filters,
          entities: execution.data.entities,
        };

        setTurns((prev) => [
          ...prev,
          {
            id: nextTurnId("assistant"),
            role: "assistant",
            content: changeSummary,
            data,
            meta: execution.meta
              ? {
                  truncated: execution.meta.truncated,
                  totalCount: execution.meta.totalCount,
                  cycleSlug: execution.meta.cycleSlug,
                  lastSyncedAt: execution.meta.lastSyncedAt,
                }
              : null,
            isSaved: false,
            responseSource: REPORT_RESPONSE_SOURCE.INTERNAL,
            fallbackReason,
            changeSummary,
          },
        ]);
      } catch (err: unknown) {
        if (
          controller.signal.aborted ||
          epoch !== sessionEpochRef.current ||
          (err instanceof DOMException && err.name === "AbortError")
        ) {
          return;
        }
        setBanner({
          tone: "error",
          title: "Preview update failed",
          description:
            "Updated your filters, but could not refresh the report preview.",
        });
      } finally {
        if (epoch === sessionEpochRef.current) {
          submittingRef.current = false;
          setIsSubmitting(false);
        }
      }
    },
    [
      cycleSlug,
      fallbackReason,
      groupId,
      groups,
      nextTurnId,
      recordHandshakeEntry,
    ],
  );

  const handleReconnect = React.useCallback(async () => {
    if (isReconnecting) return;
    setIsReconnecting(true);
    setReconnectFeedback(null);

    try {
      const probe = await probeReportLiveAi({
        anchorCycleSlug: cycleSlug || undefined,
        groupId:
          groupId && groupId !== ALL_GROUPS_VALUE ? groupId : undefined,
        currentSpec: currentSpecRef.current,
      });

      if (probe.ok) {
        setFallbackReason(null);
        setReconnectFeedback(null);
        setBanner({
          tone: "success",
          title: "Live AI reconnected",
          description: "You can now ask open-ended questions again.",
        });
      } else {
        setFallbackReason(probe.reason);
        setReconnectFeedback(AI_REPORT_CLIENT_MESSAGES.STILL_OFFLINE_LABEL);
      }
    } finally {
      setIsReconnecting(false);
    }
  }, [cycleSlug, groupId, isReconnecting]);

  const saveAsTemplate = React.useCallback(
    async (turnId: string, data: AiQuickChatDataResource) => {
      if (!data.spec || savingTurnId || savingTurnRef.current) return;
      const epoch = sessionEpochRef.current;
      savingTurnRef.current = turnId;
      setSavingTurnId(turnId);
      setBanner(null);

      const normalizedRequest: CreateReportTemplateRequest = {
        name: data.suggestedName?.trim() || "Quick Chat Report",
        description: data.suggestedDescription?.trim() || null,
        isPinned: false,
        spec: toReportSpecRequest(data.spec),
      };

      try {
        const res = await fetchResponse("/api/report-templates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(normalizedRequest),
        });
        const payload = await parseJsonResponse(res);
        if (epoch !== sessionEpochRef.current) return;

        if (res.status === 409) {
          setBanner({
            tone: "warning",
            title: "Template limit reached (50/50)",
            description: extractErrorMessage(
              payload,
              "You have reached the maximum of 50 saved templates. Delete an existing template before saving a new one.",
            ),
          });
          return;
        }
        if (!res.ok) {
          setBanner({
            tone: "error",
            title: "Unable to save template",
            description: extractErrorMessage(
              payload,
              "Could not save this report as a template.",
            ),
          });
          return;
        }

        setTurns((prev) =>
          prev.map((item) =>
            item.id === turnId ? { ...item, isSaved: true } : item,
          ),
        );
        setBanner({
          tone: "success",
          title: `Saved "${normalizedRequest.name}" to your templates`,
        });
        onSavedTemplate?.();
      } catch {
        if (epoch !== sessionEpochRef.current) return;
        setBanner({
          tone: "error",
          title: "Network error",
          description: "Could not save this report template right now.",
        });
      } finally {
        savingTurnRef.current = null;
        setSavingTurnId(null);
      }
    },
    [onSavedTemplate, savingTurnId],
  );

  const clearChat = React.useCallback(() => {
    const defaultSpec = createDefaultReportSpec();
    sessionEpochRef.current += 1;
    activeControllerRef.current?.abort();
    activeControllerRef.current = null;
    submittingRef.current = false;
    currentSpecRef.current = defaultSpec;
    handshakeEntriesRef.current = [];
    setIsSubmitting(false);
    setTurns([]);
    setInputValue("");
    setBanner(null);
    setCurrentSpec(defaultSpec);
    setOptionCatalog(buildDeterministicOptionCatalog(defaultSpec));
    setHandshakeEntries([]);
    setReconnectFeedback(null);
  }, []);

  return {
    turns,
    inputValue,
    setInputValue,
    isSubmitting,
    savingTurnId,
    banner,
    setBanner,
    currentSpec,
    optionCatalog,
    fallbackReason,
    isReconnecting,
    reconnectFeedback,
    handshakeEntries,
    sendMessage,
    handleDeterministicOptionSelect,
    handleReconnect,
    saveAsTemplate,
    clearChat,
  };
}
