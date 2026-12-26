import type { AiReportInterpretationOutput } from "@/dto/ai-reports";
import type { InterpretReportPromptRequest } from "@/dto/service-internals";
import { interpretReportPrompt } from "@/lib/api/ai-reports-interpreter";
import { complete, stream, type LlmProvider } from "@/lib/llm";
import { AI_CHAT_MODE, type ReportEntityType } from "@/types";

export const aiReportsService = {
  interpretBuilderPrompt(
    input: Omit<InterpretReportPromptRequest, "mode"> & {
      resolveEntities: (input: {
        entityType: ReportEntityType;
        query: string;
      }) => Promise<Array<{ id: string; name: string }>>;
      allowedUserIds?: ReadonlySet<string>;
      signal?: AbortSignal;
    },
    llmProvider: LlmProvider = { complete, stream },
  ): Promise<AiReportInterpretationOutput> {
    return interpretReportPrompt({
      ...input,
      mode: AI_CHAT_MODE.BUILDER,
      llmProvider,
    });
  },
  interpretQuickChatPrompt(
    input: Omit<InterpretReportPromptRequest, "mode"> & {
      resolveEntities: (input: {
        entityType: ReportEntityType;
        query: string;
      }) => Promise<Array<{ id: string; name: string }>>;
      allowedUserIds?: ReadonlySet<string>;
      signal?: AbortSignal;
    },
    llmProvider: LlmProvider = { complete, stream },
  ): Promise<AiReportInterpretationOutput> {
    return interpretReportPrompt({
      ...input,
      mode: AI_CHAT_MODE.QUICK_CHAT,
      llmProvider,
    });
  },
};
