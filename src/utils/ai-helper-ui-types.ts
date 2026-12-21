import type { HelperChatResource, HelperPageSnapshotRequest } from "@/dto/ai-helper";

export type ActionPreviewStatus =
  | "READY"
  | "EXECUTING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type ChatControllerMode =
  | "STARTER"
  | "CHAT"
  | "GUIDED_FORM"
  | "CONFIRMATION";

export type HelperResponseSource = "GEMINI" | "INTERNAL";

export type HelperFallbackReason =
  | "OFFLINE"
  | "NETWORK_ERROR"
  | "TIMEOUT"
  | "UPSTREAM_UNAVAILABLE";

export interface HelperCooldownState {
  untilMs: number;
  reason: HelperFallbackReason | null;
  consecutiveFailures?: number;
}

export type GuidedInputKind =
  | "text"
  | "number"
  | "amount"
  | "date"
  | "select"
  | "switch"
  | "segmented";

export type EditInputKind = GuidedInputKind;

export type EditFlowAction =
  | "EDIT_EXPENSE"
  | "EDIT_GROUP"
  | "EDIT_SETTLEMENT_HANDLE";

export type GuidedFlowAction =
  | "CREATE_EXPENSE"
  | "CREATE_EXPENSE_ADJUSTMENT"
  | "CREATE_GROUP"
  | "ADD_SETTLEMENT_HANDLE"
  | "UPDATE_USER_SETTINGS"
  | "CONFIRM_SETTLEMENT"
  | "EDIT_EXPENSE"
  | "EDIT_GROUP"
  | "EDIT_SETTLEMENT_HANDLE";

export interface GuidedFlowOption {
  label: string;
  value: string;
}

export type EditFlowOption = GuidedFlowOption;

export interface EditFlowPromptMeta {
  action: EditFlowAction;
  flowTitle: string;
  stepIndex: number;
  totalSteps: number;
  fieldLabel: string;
  inputKind: EditInputKind;
  options?: EditFlowOption[];
  placeholder?: string;
  min?: number;
  max?: number;
  step?: string;
  switchLabel?: string;
  defaultValue?: string;
}

export interface EditFlowSession {
  action: EditFlowAction;
  pageId: string;
  stepIndex: number;
  values: Record<string, string>;
}

export interface EditFlowStepResult {
  reply: HelperChatResource;
  nextSession: EditFlowSession | null;
  promptMeta: EditFlowPromptMeta | null;
}

export interface GuidedFlowPromptMeta {
  action: GuidedFlowAction;
  flowTitle: string;
  stepIndex: number;
  totalSteps: number;
  fieldLabel: string;
  inputKind: GuidedInputKind;
  options?: GuidedFlowOption[];
  placeholder?: string;
  min?: number;
  max?: number;
  step?: string;
  switchLabel?: string;
  defaultValue?: string;
}

export interface GuidedFlowSession {
  action: GuidedFlowAction;
  pageId: string;
  stepIndex: number;
  values: Record<string, string>;
}

export interface GuidedFlowStepResult {
  reply: HelperChatResource;
  nextSession: GuidedFlowSession | null;
  promptMeta: GuidedFlowPromptMeta | null;
}

export interface HelperMutatedEventDetail {
  actionType: string;
  targetEndpoint: string;
  targetMethod: string;
}

export interface SendHelperChatMessageOptions {
  request: import("@/dto/ai-helper").HelperChatRequest;
  guidedSession?: GuidedFlowSession | null;
  forceLive?: boolean;
  timeoutMs?: number;
  cooldownMs?: number;
  cooldownState?: HelperCooldownState;
  now?: () => number;
  isOnline?: () => boolean;
  signal?: AbortSignal;
}

export type HelperChatClientResult =
  | {
      ok: true;
      data: HelperChatResource;
      responseSource: HelperResponseSource;
      fallbackReason: HelperFallbackReason | null;
      nextGuidedSession: GuidedFlowSession | null;
      guidedPromptMeta: GuidedFlowPromptMeta | null;
    }
  | {
      ok: false;
      tone: "warning" | "error";
      title: string;
      description: string;
    };

export type HelperProbeResult =
  | { ok: true }
  | { ok: false; reason: HelperFallbackReason };

export type InspectTargetKind =
  | "menu"
  | "filter"
  | "form"
  | "card"
  | "table"
  | "row"
  | "button"
  | "tab"
  | "section"
  | "badge"
  | "list";

export interface InspectedTargetInfo {
  targetEl: HTMLElement;
  registryId?: string;
  label: string;
  kind: InspectTargetKind;
  testId?: string;
  textSnippet?: string;
  sectionTitle?: string;
  previewImageDataUrl?: string | null;
}

export interface InspectedExplanation {
  title: string;
  body: string;
}

export interface InspectTargetEntry {
  id: string;
  selector: string;
  label: string;
  kind: InspectTargetKind;
  explain: (snapshot: HelperPageSnapshotRequest, el: HTMLElement) => string;
}

export type UserChatEntry = {
  id: string;
  role: "user";
  content: string;
  previewImageDataUrl?: string | null;
  previewLabel?: string;
  previewSnippet?: string;
  snapshot: {
    guidedSession: GuidedFlowSession | null;
    guidedPromptMeta: GuidedFlowPromptMeta | null;
  };
};

export type AssistantChatEntry = {
  id: string;
  role: "assistant";
  resource: HelperChatResource;
  responseSource: HelperResponseSource;
  proposalStatus?: ActionPreviewStatus;
  proposalError?: string | null;
};

export type ChatEntry = UserChatEntry | AssistantChatEntry;
