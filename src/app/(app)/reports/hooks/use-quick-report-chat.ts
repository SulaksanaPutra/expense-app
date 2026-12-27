"use client";

import * as React from "react";
import type {
  AiQuickChatDataResource,
  AiQuickChatRequest,
} from "@/dto/ai-reports";
import type {
  CreateReportTemplateRequest,
  ReportSpecRequest,
} from "@/dto/report-templates";
import {
  AI_REPORT_CLIENT_LIMITS,
  AI_REPORT_CLIENT_MESSAGES,
  type AiReportContextHandshakeEntry,
  type AiReportFallbackReason,
  type QuickReportChatTurn,
} from "@/utils/ai-report-ui-types";
import {
  extractApiErrorMessage,
  fetchResponse,
  parseJsonSafe,
} from "@/utils/http";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import {
  createDefaultReportSpec,
  isAbortError,
  MAX_CHAT_HISTORY_TURNS,
  toReportSpecRequest,
} from "@/app/(app)/reports/utils/ai-report-builder-helpers";
import {
  probeReportLiveAi,
  quickChatCooldownState,
  REPORT_RESPONSE_SOURCE,
  sendQuickReportChatMessage,
} from "@/app/(app)/reports/utils/ai-report-client";

export type { QuickReportChatTurn };

const QUICK_REPORT_CHAT_TIMEOUT_MS = 45_000;
const getNullSnapshot = (): null => null;
const getZeroSnapshot = (): number => 0;

export function useQuickReportChat({
  groupId,
  cycleSlug,
  groups,
  availablePayers,
  onSavedTemplate,
}: {
  groupId?: string;
  cycleSlug?: string;
  groups?: AiQuickChatRequest["groups"];
  availablePayers?: Array<{ id: string; label: string }>;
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
  const probeControllerRef = React.useRef<AbortController | null>(null);
  const submittingRef = React.useRef(false);
  const pendingRequestRef = React.useRef<{
    userTurnId: string;
    draftText: string;
  } | null>(null);
  const savingTurnRef = React.useRef<string | null>(null);
  const currentSpecRef = React.useRef<ReportSpecRequest>(currentSpec);
  const handshakeEntriesRef =
    React.useRef<AiReportContextHandshakeEntry[]>(handshakeEntries);
  const knownPayersRef = React.useRef<Map<string, string>>(new Map());

  const subscribeAbortCleanup = React.useCallback(() => {
    return (): void => {
      activeControllerRef.current?.abort();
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
      setFallbackReason(null);
      setReconnectFeedback(null);
    };
    const handleOffline = () => {
      setFallbackReason("OFFLINE");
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

  const nextTurnId = React.useCallback((prefix: string): string => {
    turnCounterRef.current += 1;
    return `${prefix}-${turnCounterRef.current}`;
  }, []);

  const recordHandshakeEntry = React.useCallback(
    (
      source: AiReportContextHandshakeEntry["source"],
      summary: string,
    ): void => {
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
    async (rawText: string): Promise<void> => {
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
        snapshot: {
          currentSpec: currentSpecRef.current,
          handshakeEntries: handshakeEntriesRef.current,
        },
      };
      const updatedHistory: AiQuickChatRequest["messages"] = [
        ...turns.map((t): AiQuickChatRequest["messages"][number] => ({
          role: t.role,
          content: t.content,
        })),
        { role: "user" as const, content: trimmed },
      ].slice(-MAX_CHAT_HISTORY_TURNS);

      setTurns((prev) => [...prev, userTurn]);
      pendingRequestRef.current = {
        userTurnId: userTurn.id,
        draftText: trimmed,
      };
      setInputValue("");
      setBanner(null);
      setReconnectFeedback(null);

      submittingRef.current = true;
      setIsSubmitting(true);

      let didTimeout = false;
      const timeoutTimer = setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, QUICK_REPORT_CHAT_TIMEOUT_MS);

      try {
        const mergedPayers = new Map<string, string>(knownPayersRef.current);
        for (const p of availablePayers ?? []) {
          if (p.id && p.label) {
            mergedPayers.set(p.id, p.label);
          }
        }
        const resolvedAvailablePayers = Array.from(
          mergedPayers.entries(),
          ([id, label]) => ({ id, label }),
        );

        const result = await sendQuickReportChatMessage({
          messages: updatedHistory,
          currentSpec: currentSpecRef.current,
          activeGroupId:
            groupId && groupId !== ALL_GROUPS_VALUE ? groupId : undefined,
          anchorCycleSlug: cycleSlug || undefined,
          groups,
          availablePayers: resolvedAvailablePayers,
          handshakeEntries: handshakeEntriesRef.current,
          cooldownState: quickChatCooldownState,
          timeoutMs: QUICK_REPORT_CHAT_TIMEOUT_MS,
          signal: controller.signal,
        });

        if (epoch !== sessionEpochRef.current) {
          return;
        }
        if (controller.signal.aborted) {
          if (didTimeout) {
            setTurns((prev) => prev.filter((item) => item.id !== userTurn.id));
            setInputValue((prev) => (prev.trim().length === 0 ? trimmed : prev));
            setBanner({
              tone: "error",
              title: "Request timed out",
              description:
                "The assistant took too long to respond. Please try again.",
            });
          }
          return;
        }

        if (!result.ok) {
          setTurns((prev) => prev.filter((item) => item.id !== userTurn.id));
          setInputValue((prev) => (prev.trim().length === 0 ? trimmed : prev));
          setBanner({
            tone: result.tone,
            title: result.title,
            description: result.description,
          });
          return;
        }

        for (const entity of result.data.entities ?? []) {
          if (entity.entityType === "USER" && entity.id && entity.label) {
            knownPayersRef.current.set(entity.id, entity.label);
          }
        }

        if (result.fallbackReason) {
          setFallbackReason(result.fallbackReason);
        } else {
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
            ...(result.quickChips?.length
              ? { quickChips: result.quickChips }
              : {}),
          },
        ]);
      } catch (err: unknown) {
        if (epoch !== sessionEpochRef.current) {
          return;
        }
        if (controller.signal.aborted && !didTimeout) {
          return;
        }
        setTurns((prev) => prev.filter((item) => item.id !== userTurn.id));
        setInputValue((prev) => (prev.trim().length === 0 ? trimmed : prev));
        if (didTimeout || isAbortError(err)) {
          setBanner({
            tone: "error",
            title: "Request timed out",
            description:
              "The assistant took too long to respond. Please try again.",
          });
          return;
        }
        const isNetworkFailure =
          err instanceof TypeError ||
          (typeof navigator !== "undefined" && navigator.onLine === false);
        setBanner({
          tone: "error",
          title: isNetworkFailure ? "Network error" : "Server error",
          description: isNetworkFailure
            ? "Could not reach the server. Please check your connection and try again."
            : "An unexpected error occurred while processing your request. Please try again.",
        });
      } finally {
        clearTimeout(timeoutTimer);
        if (pendingRequestRef.current?.userTurnId === userTurn.id) {
          pendingRequestRef.current = null;
        }
        if (epoch === sessionEpochRef.current) {
          submittingRef.current = false;
          setIsSubmitting(false);
        }
      }
    },
    [
      availablePayers,
      cycleSlug,
      groupId,
      groups,
      isSubmitting,
      nextTurnId,
      recordHandshakeEntry,
      turns,
    ],
  );

  const handleReconnect = React.useCallback(async (): Promise<void> => {
    if (isReconnecting) return;
    probeControllerRef.current?.abort();
    const controller = new AbortController();
    probeControllerRef.current = controller;
    setIsReconnecting(true);
    setReconnectFeedback(null);

    try {
      const probe = await probeReportLiveAi({
        anchorCycleSlug: cycleSlug || undefined,
        groupId:
          groupId && groupId !== ALL_GROUPS_VALUE ? groupId : undefined,
        currentSpec: currentSpecRef.current,
        cooldownState: quickChatCooldownState,
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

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
    } catch (err: unknown) {
      if (controller.signal.aborted || isAbortError(err)) return;
      throw err;
    } finally {
      if (probeControllerRef.current === controller) {
        setIsReconnecting(false);
      }
    }
  }, [cycleSlug, groupId, isReconnecting]);

  const saveAsTemplate = React.useCallback(
    async (turnId: string, data: AiQuickChatDataResource): Promise<void> => {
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
        const payload = await parseJsonSafe<unknown>(res);
        if (epoch !== sessionEpochRef.current) return;

        if (res.status === 409) {
          setBanner({
            tone: "warning",
            title: "Template limit reached (50/50)",
            description: extractApiErrorMessage(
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
            description: extractApiErrorMessage(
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

  const cancelRequest = React.useCallback((): void => {
    const pending = pendingRequestRef.current;
    sessionEpochRef.current += 1;
    activeControllerRef.current?.abort();
    activeControllerRef.current = null;
    pendingRequestRef.current = null;
    submittingRef.current = false;
    setIsSubmitting(false);
    setBanner(null);
    if (pending) {
      setTurns((prev) => prev.filter((item) => item.id !== pending.userTurnId));
      setInputValue((prev) =>
        prev.trim().length === 0 ? pending.draftText : prev,
      );
    }
  }, []);

  const cancelClarify = React.useCallback((turnId: string): void => {
    setTurns((prev) =>
      prev.map((item) =>
        item.id === turnId && item.data?.status === "CLARIFY"
          ? {
              ...item,
              quickChips: undefined,
              data: {
                ...item.data,
                clarificationCandidates: [],
              },
            }
          : item,
      ),
    );
  }, []);

  const revertToTurn = React.useCallback(
    (turnId: string): void => {
      const idx = turns.findIndex(
        (item) => item.id === turnId && item.role === "user",
      );
      if (idx < 0) return;
      const target = turns[idx];
      if (!target) return;

      sessionEpochRef.current += 1;
      activeControllerRef.current?.abort();
      activeControllerRef.current = null;
      pendingRequestRef.current = null;
      submittingRef.current = false;
      setIsSubmitting(false);
      setBanner(null);

      const restoredSpec =
        target.snapshot?.currentSpec ?? createDefaultReportSpec();
      const restoredHandshake = target.snapshot?.handshakeEntries ?? [];
      currentSpecRef.current = restoredSpec;
      handshakeEntriesRef.current = restoredHandshake;
      setCurrentSpec(restoredSpec);
      setHandshakeEntries(restoredHandshake);
      setTurns(turns.slice(0, idx));
      setInputValue(target.content);
    },
    [turns],
  );

  const clearChat = React.useCallback((): void => {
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
    setHandshakeEntries([]);
    setFallbackReason(null);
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
    fallbackReason,
    isReconnecting,
    reconnectFeedback,
    handshakeEntries,
    sendMessage,
    cancelRequest,
    cancelClarify,
    revertToTurn,
    handleReconnect,
    saveAsTemplate,
    clearChat,
  };
}
