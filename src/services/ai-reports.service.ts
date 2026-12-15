import type { AiReportInterpretationOutput } from "@/dto/ai-reports";
import {
  interpretReportPrompt,
  type InterpretReportPromptInput,
} from "@/lib/reports/ai-interpreter";
import { AI_CHAT_MODE } from "@/types";

export const aiReportsService = {
  interpretBuilderPrompt(
    input: Omit<InterpretReportPromptInput, "mode">,
  ): Promise<AiReportInterpretationOutput> {
    return interpretReportPrompt({ ...input, mode: AI_CHAT_MODE.BUILDER });
  },
  interpretQuickChatPrompt(
    input: Omit<InterpretReportPromptInput, "mode">,
  ): Promise<AiReportInterpretationOutput> {
    return interpretReportPrompt({ ...input, mode: AI_CHAT_MODE.QUICK_CHAT });
  },
};
