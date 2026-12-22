import type { AiReportInterpretationOutput } from "@/dto/ai-reports";
import type { InterpretReportPromptRequest } from "@/dto/service-internals";
import { interpretReportPrompt } from "@/lib/api/ai-reports-gemini";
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
  ): Promise<AiReportInterpretationOutput> {
    return interpretReportPrompt({ ...input, mode: AI_CHAT_MODE.BUILDER });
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
  ): Promise<AiReportInterpretationOutput> {
    return interpretReportPrompt({ ...input, mode: AI_CHAT_MODE.QUICK_CHAT });
  },
};
