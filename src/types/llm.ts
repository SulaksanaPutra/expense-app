export const LLM_ROLE = {
  SYSTEM: "system",
  USER: "user",
  ASSISTANT: "assistant",
  TOOL: "tool",
} as const;

export type LlmRole = (typeof LLM_ROLE)[keyof typeof LLM_ROLE];

export const LLM_PART_KIND = {
  TEXT: "text",
  TOOL_CALL: "tool_call",
  TOOL_RESULT: "tool_result",
} as const;

export type LlmPartKind = (typeof LLM_PART_KIND)[keyof typeof LLM_PART_KIND];

export const LLM_SCHEMA_TYPE = {
  OBJECT: "object",
  STRING: "string",
  NUMBER: "number",
  INTEGER: "integer",
  BOOLEAN: "boolean",
  ARRAY: "array",
} as const;

export type LlmSchemaType =
  (typeof LLM_SCHEMA_TYPE)[keyof typeof LLM_SCHEMA_TYPE];

export const LLM_RESPONSE_FORMAT = {
  TEXT: "text",
  JSON: "json",
} as const;

export type LlmResponseFormat =
  (typeof LLM_RESPONSE_FORMAT)[keyof typeof LLM_RESPONSE_FORMAT];

export const LLM_ERROR_REASON = {
  MISSING_API_KEY: "MISSING_API_KEY",
  ALL_MODELS_COOLING_DOWN: "ALL_MODELS_COOLING_DOWN",
  TIMEOUT: "TIMEOUT",
  UPSTREAM_ERROR: "UPSTREAM_ERROR",
  RATE_LIMITED: "RATE_LIMITED",
  MAX_TOOL_ROUNDS_EXCEEDED: "MAX_TOOL_ROUNDS_EXCEEDED",
  INVALID_RESPONSE: "INVALID_RESPONSE",
} as const;

export type LlmErrorReason =
  (typeof LLM_ERROR_REASON)[keyof typeof LLM_ERROR_REASON];

export const LLM_PROVIDER_ID = {
  GEMINI: "gemini",
  GROQ: "groq",
} as const;

export type LlmProviderId =
  (typeof LLM_PROVIDER_ID)[keyof typeof LLM_PROVIDER_ID];

export type ProviderName =
  (typeof LLM_PROVIDER_ID)[keyof typeof LLM_PROVIDER_ID];

export const LLM_EXECUTION_STRATEGY = {
  PRIMARY_WITH_FALLBACK: "primary_with_fallback",
  SINGLE_PROVIDER: "single_provider",
} as const;

export type LlmExecutionStrategy =
  (typeof LLM_EXECUTION_STRATEGY)[keyof typeof LLM_EXECUTION_STRATEGY];

export const LLM_STREAM_FINISH_REASON = {
  STOP: "stop",
  TOOL_CALLS: "tool_calls",
  LENGTH: "length",
  ERROR: "error",
} as const;

export type LlmStreamFinishReason =
  (typeof LLM_STREAM_FINISH_REASON)[keyof typeof LLM_STREAM_FINISH_REASON];

export const LLM_RUNTIME_CONFIG = {
  API_KEY_ENV: "GEMINI_API_KEY",
  GROQ_API_KEY_ENV: "GROQ_API_KEY",
  GROQ_MODELS_ENV: "GROQ_MODELS",
  GROQ_MODEL_ENV: "GROQ_MODEL",
  GROQ_DEFAULT_MODEL: "llama-3.3-70b-versatile",
  GROQ_API_URL: "https://api.groq.com/openai/v1/chat/completions",
  PRIMARY_PROVIDER_ENV: "LLM_PRIMARY_PROVIDER",
  PROVIDERS_ENV: "LLM_PROVIDERS",
  DEFAULT_TIMEOUT_MS: 35_000,
  MIN_TIMEOUT_MS: 1_000,
  MAX_TIMEOUT_MS: 120_000,
  DEFAULT_MAX_ATTEMPTS: 3,
  MIN_MAX_ATTEMPTS: 1,
  MAX_MAX_ATTEMPTS: 10,
  MIN_TEMPERATURE: 0,
  MAX_TEMPERATURE: 2,
  MIN_THINKING_BUDGET: 0,
  RETRY_BASE_DELAY_MS: 250,
  RETRY_JITTER_MS: 150,
  THINKING_DISABLED_MODEL_PREFIX: "gemini-2.5-",
  SKIP_THOUGHT_SIGNATURE_VALIDATOR: "skip_thought_signature_validator",
  RESPONSE_MIME_TYPE_JSON: "application/json",
  RESPONSE_MIME_TYPE_TEXT: "text/plain",
} as const;
