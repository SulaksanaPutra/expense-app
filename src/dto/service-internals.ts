import type { ReportSpecRequest } from "@/dto/report-templates";
import type {
  AiChatMode,
  AiChatRole,
  LLM_PART_KIND,
  LlmExecutionStrategy,
  LlmProviderId,
  LlmResponseFormat,
  LlmRole,
  LlmSchemaType,
  LlmStreamFinishReason,
  ReportGroupBy,
  ReportMetric,
  ReportSortDirection,
  ReportSortField,
} from "@/types";

export interface InterpretReportPromptRequest {
  mode: AiChatMode;
  messages: Array<{ role: AiChatRole; content: string }>;
  currentSpec?: ReportSpecRequest | null;
  activeGroupId?: string | null;
  anchorCycleSlug?: string;
  timeoutMs?: number;
}

export interface RunExpenseReportQueryRequest {
  groupIds?: string[] | null;
  cycleSlugs?: string[] | null;
  categories?: string[] | null;
  paidByIds?: string[] | null;
  splitMethods?: readonly string[] | null;
  isLocked?: boolean | null;
  description?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
  searchFields?: string[] | null;
  groupBy?: ReportGroupBy[];
  metrics?: ReportMetric[];
  sortField?: ReportSortField;
  sortDirection?: ReportSortDirection;
  page?: number;
  pageSize?: number;
  exportAll?: boolean;
}

export interface RunExpenseReportQueryOutput {
  rows: Array<Record<string, string | number | boolean | null>>;
  totalCount: number;
  truncated: boolean;
  lastSyncedAt: string | null;
}

export interface InviteTokenResource {
  g: string;
  s: string;
  v: number;
  iat: number;
  exp?: number;
}

export type VerifyInviteTokenResponse =
  | {
      ok: true;
      payload: InviteTokenResource;
    }
  | {
      ok: false;
      code:
        | "MISSING_TOKEN"
        | "MALFORMED_TOKEN"
        | "INVALID_SIGNATURE"
        | "MISMATCHED_SLUG"
        | "EXPIRED"
        | "REVOKED";
      message: string;
    };

export interface LlmToolDeclarationRequest {
  name: string;
  description: string;
  parameters: {
    type: LlmSchemaType;
    properties: Record<
      string,
      {
        type: LlmSchemaType;
        description?: string;
        enum?: readonly string[];
      }
    >;
    required?: readonly string[];
  };
}

export interface LlmMessageRequest {
  role: LlmRole;
  parts: Array<
    | {
        kind: typeof LLM_PART_KIND.TEXT;
        text: string;
      }
    | {
        kind: typeof LLM_PART_KIND.TOOL_CALL;
        name: string;
        args: Record<string, unknown>;
        thoughtSignature?: string;
      }
    | {
        kind: typeof LLM_PART_KIND.TOOL_RESULT;
        name: string;
        response: Record<string, unknown>;
      }
  >;
}

export interface LlmProviderConfigRequest {
  provider: LlmProviderId;
  apiKeyEnv?: string;
  defaultModel?: string;
  models?: readonly string[];
  timeoutMs?: number;
}

export interface LlmRoutingOptionsRequest {
  preferredModel?: string;
  maxAttempts?: number;
  allowCoolingDownFallback?: boolean;
  cooldownMs?: number;
}

export interface LlmExecutionOptionsRequest {
  strategy?: LlmExecutionStrategy;
  primaryProvider?: LlmProviderId;
  fallbackProviders?: readonly LlmProviderId[];
  providerConfigs?: Partial<Record<LlmProviderId, LlmProviderConfigRequest>>;
}

export interface LlmGenerateRequest {
  systemInstruction: string;
  messages: LlmMessageRequest[];
  tools?: LlmToolDeclarationRequest[];
  responseFormat?: LlmResponseFormat;
  temperature?: number;
  thinkingBudget?: number;
  timeoutMs?: number;
  maxAttempts?: number;
  allowCoolingDownFallback?: boolean;
  routing?: LlmRoutingOptionsRequest;
  execution?: LlmExecutionOptionsRequest;
  signal?: AbortSignal;
}

export interface LlmGenerateOutput {
  text: string | null;
  toolCalls: Array<{
    name: string;
    args: Record<string, unknown>;
    thoughtSignature?: string;
  }>;
  assistantMessage: LlmMessageRequest | null;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  model?: string;
  provider?: LlmProviderId;
  finishReason?: LlmStreamFinishReason;
  attemptedProviders?: LlmProviderId[];
}

export interface LlmRouterHealthOutput {
  totalModels: number;
  availableModels: number;
  coolingDownModels: number;
  isAnyModelAvailable: boolean;
  nextAvailableInMs: number;
  models: Array<{
    model: string;
    inCooldown: boolean;
    cooldownRemainingMs: number;
  }>;
  providers?: Partial<
    Record<LlmProviderId, { configured: boolean; availableModels: number }>
  >;
}

export type LlmRequest = LlmGenerateRequest;

export interface LlmResponse {
  text: string | null;
  toolCalls: Array<{
    name: string;
    args: Record<string, unknown>;
    thoughtSignature?: string;
  }>;
  assistantMessage: LlmMessageRequest | null;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  model?: string;
  provider?: LlmProviderId;
  finishReason?: LlmStreamFinishReason;
  attemptedProviders?: LlmProviderId[];
}
