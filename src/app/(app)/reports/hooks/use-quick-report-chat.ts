"use client";

import { fetchResponse } from "@/utils/http";
import * as React from "react";
import type {
  AiQuickChatDataResource,
  AiQuickChatRequest,
} from "@/dto/ai-reports";
import type { CreateReportTemplateRequest } from "@/dto/report-templates";
import type { ReportExecutionResponse } from "@/dto/reports";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import {
  isAbortError,
  MAX_CHAT_HISTORY_TURNS,
  toReportSpecRequest,
} from "@/app/(app)/reports/utils/ai-report-builder-helpers";
import { extractErrorMessage, parseJsonResponse } from "@/app/(app)/reports/utils/reports-gallery-api";

export const QUICK_CHAT_TIMEOUT_MS = 45_000;

function extractTurnMeta(
  payload: unknown,
): Partial<NonNullable<ReportExecutionResponse["meta"]>> | null {
  if (!payload || typeof payload !== "object" || !("meta" in payload)) {
    return null;
  }
  const rawMeta = payload.meta;
  if (!rawMeta || typeof rawMeta !== "object") return null;
  const record = rawMeta as Record<string, unknown>;
  return {
    truncated: typeof record.truncated === "boolean" ? record.truncated : undefined,
    totalCount: typeof record.totalCount === "number" ? record.totalCount : undefined,
    cycleSlug: typeof record.cycleSlug === "string" ? record.cycleSlug : undefined,
    lastSyncedAt:
      typeof record.lastSyncedAt === "string" || record.lastSyncedAt === null
        ? record.lastSyncedAt
        : undefined,
  };
}

const getNullSnapshot = () => null;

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
  const [turns, setTurns] = React.useState<
    Array<{
      id: string;
      role: AiQuickChatRequest["messages"][number]["role"];
      content: string;
      data?: AiQuickChatDataResource | null;
      meta?: Partial<NonNullable<ReportExecutionResponse["meta"]>> | null;
      isSaved?: boolean;
    }>
  >([]);
  const [inputValue, setInputValue] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [savingTurnId, setSavingTurnId] = React.useState<string | null>(null);
  const [banner, setBanner] = React.useState<{
    tone: "error" | "warning" | "success" | "info";
    title: string;
    description?: string;
  } | null>(null);

  const turnCounterRef = React.useRef(0);
  const sessionEpochRef = React.useRef(0);
  const activeControllerRef = React.useRef<AbortController | null>(null);
  const submittingRef = React.useRef(false);
  const savingTurnRef = React.useRef<string | null>(null);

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

  const sendMessage = React.useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || isSubmitting || submittingRef.current) return;

      const epoch = sessionEpochRef.current;
      activeControllerRef.current?.abort();
      const controller = new AbortController();
      activeControllerRef.current = controller;

      const userTurn = {
        id: nextTurnId("user"),
        role: "user" as const,
        content: trimmed,
      };
      const rollbackUserTurn = () => {
        setTurns((prev) => prev.filter((item) => item.id !== userTurn.id));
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
      submittingRef.current = true;
      setIsSubmitting(true);

      let timedOut = false;
      const timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, QUICK_CHAT_TIMEOUT_MS);

      try {
        const res = await fetchResponse("/api/ai/reports/quick-chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: updatedHistory,
            activeGroupId:
              groupId && groupId !== ALL_GROUPS_VALUE ? groupId : undefined,
            anchorCycleSlug: cycleSlug || undefined,
            ...(groups ? { groups } : {}),
          }),
          signal: controller.signal,
        });
        if (controller.signal.aborted || epoch !== sessionEpochRef.current) {
          if (timedOut && epoch === sessionEpochRef.current) {
            rollbackUserTurn();
            setBanner({
              tone: "error",
              title: "Request timed out",
              description: "The AI request timed out. Please try again.",
            });
          }
          return;
        }
        const payload = await parseJsonResponse(res);
        if (controller.signal.aborted || epoch !== sessionEpochRef.current) {
          if (timedOut && epoch === sessionEpochRef.current) {
            rollbackUserTurn();
            setBanner({
              tone: "error",
              title: "Request timed out",
              description: "The AI request timed out. Please try again.",
            });
          }
          return;
        }

        if (res.status === 429) {
          rollbackUserTurn();
          setBanner({
            tone: "warning",
            title: "AI rate limit reached",
            description: extractErrorMessage(
              payload,
              "Too many AI requests right now. Please wait a bit before trying again.",
            ),
          });
          return;
        }
        if (res.status === 503) {
          rollbackUserTurn();
          setBanner({
            tone: "warning",
            title: "AI assistant temporarily unavailable",
            description: extractErrorMessage(
              payload,
              "Quick Report Chat is currently unavailable. Your saved templates and manual report filters still work normally.",
            ),
          });
          return;
        }
        if (res.status >= 500) {
          rollbackUserTurn();
          setBanner({
            tone: "error",
            title: "Server error",
            description: extractErrorMessage(
              payload,
              "The server encountered an error while running Quick Report Chat. Please try again.",
            ),
          });
          return;
        }
        if (!res.ok) {
          rollbackUserTurn();
          setBanner({
            tone: "error",
            title: "Unable to run Quick Report Chat",
            description: extractErrorMessage(
              payload,
              "Please try rephrasing your question.",
            ),
          });
          return;
        }

        const data =
          payload && typeof payload === "object" && "data" in payload
            ? (payload.data as AiQuickChatDataResource | null)
            : null;
        if (!data) {
          rollbackUserTurn();
          setBanner({
            tone: "error",
            title: "Invalid response",
            description: "Received an empty response from Quick Report Chat.",
          });
          return;
        }

        const meta = extractTurnMeta(payload);
        setTurns((prev) => [
          ...prev,
          {
            id: nextTurnId("assistant"),
            role: "assistant" as const,
            content: data.assistantMessage,
            data,
            meta,
            isSaved: false,
          },
        ]);
      } catch (err: unknown) {
        if (epoch !== sessionEpochRef.current) return;
        if (timedOut) {
          rollbackUserTurn();
          setBanner({
            tone: "error",
            title: "Request timed out",
            description: "The AI request timed out. Please try again.",
          });
          return;
        }
        if (controller.signal.aborted || isAbortError(err)) {
          return;
        }
        rollbackUserTurn();
        setBanner({
          tone: "error",
          title: "Network error",
          description: "Could not reach the server. Please try again.",
        });
      } finally {
        clearTimeout(timeoutId);
        if (epoch === sessionEpochRef.current) {
          submittingRef.current = false;
          setIsSubmitting(false);
        }
      }
    },
    [cycleSlug, groupId, groups, isSubmitting, nextTurnId, turns],
  );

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
    sessionEpochRef.current += 1;
    activeControllerRef.current?.abort();
    activeControllerRef.current = null;
    submittingRef.current = false;
    setIsSubmitting(false);
    setTurns([]);
    setInputValue("");
    setBanner(null);
  }, []);

  return {
    turns,
    inputValue,
    setInputValue,
    isSubmitting,
    savingTurnId,
    banner,
    setBanner,
    sendMessage,
    saveAsTemplate,
    clearChat,
  };
}
