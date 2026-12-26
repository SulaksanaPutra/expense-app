import { createTransformer } from "@/lib/transform";
import type {
  GroupStatus,
  HelperActionType,
  HelperChatRole,
  HelperEntityLookupKind,
  HelperHttpMethod,
  HelperOperationalPageId,
  HelperPageId,
  HelperResponseKind,
  HelperResponseSource,
  HelperStatusReason,
  MemberRole,
  SettlementHandleProvider,
  SettlementStatus,
} from "@/types";
import type { ApiResponse } from "./common";

export interface HelperActionProposalResource {
  actionType: HelperActionType;
  title: string;
  targetMethod: HelperHttpMethod;
  targetEndpoint: string;
  confirmLabel: string;
  payloadJson: string;
  previewFields: Array<{ label: string; value: string }>;
}

export interface HelperRedirectProposalResource {
  targetPageId: HelperPageId;
  targetPath: string;
  label: string;
  reason: string;
}

export interface HelperHandoffContextRequest {
  lastInspectedElement?: {
    label: string;
    kind: string;
    sectionTitle?: string;
    textSnippet?: string;
    explanation?: string;
    expenseId?: string;
    groupId?: string;
  } | null;
  activeProposal?: {
    actionType: HelperActionType;
    title: string;
    payloadJson: string;
    previewFields: Array<{ label: string; value: string }>;
    source?: HelperResponseSource;
  } | null;
  lastDeterministicSummary?: string | null;
}

export interface HelperStatusOutput {
  liveAvailable: boolean;
  reason: HelperStatusReason;
}

export interface HelperStatusResource {
  liveAvailable: boolean;
  reason: HelperStatusReason;
}

export const HelperStatusResource = createTransformer<
  HelperStatusOutput,
  HelperStatusResource
>("HelperStatusResource", {
  liveAvailable: "liveAvailable",
  reason: "reason",
});

export type HelperStatusResponse = ApiResponse<HelperStatusResource>;

export interface HelperPageSnapshotRequest {
  pageId: HelperOperationalPageId;
  pathname: string;
  activeGroupId: string | null;
  activeGroupName: string | null;
  activeGroupStatus: GroupStatus | null;
  currentUserRole: MemberRole | null;
  cycleSlug: string | null;
  currency: string | null;
  isCycleLocked: boolean;
  visibleKpis: Array<{ label: string; value: string }>;
  activeFilterSummary: string | null;
  groups?: Array<{ id: string; name: string; status: GroupStatus }>;
  expenses?: Array<{
    id: string;
    groupId?: string;
    description: string;
    amountCents: number;
  }>;
  settlements?: Array<{
    id: string;
    groupId?: string;
    status: SettlementStatus;
    amountCents: number;
  }>;
  settlementHandles?: Array<{
    id: string;
    handle: string;
    provider: SettlementHandleProvider;
  }>;
}

export interface HelperChatTurnRequest {
  role: HelperChatRole;
  content: string;
}

export interface HelperChatRequest {
  message: string;
  pageSnapshot: HelperPageSnapshotRequest;
  history: HelperChatTurnRequest[];
  handoffContext?: HelperHandoffContextRequest;
}

export interface HelperEntityLookupRequest {
  entityKind: HelperEntityLookupKind;
  groupId?: string;
  search?: string;
}

export interface HelperEntityLookupOutput {
  entityKind: HelperEntityLookupKind;
  items: Array<{ id: string; label: string; detail: string }>;
}

export interface HelperGenerateReplyRequest {
  request: HelperChatRequest;
  signal?: AbortSignal;
}

export interface HelperChatOutput {
  kind: HelperResponseKind;
  message: string;
  capabilities: string[];
  followUpChips: string[];
  actionProposal: {
    actionType: HelperActionType;
    title: string;
    targetMethod: HelperHttpMethod;
    targetEndpoint: string;
    confirmLabel: string;
    payloadJson: string;
  } | null;
  actionPreviewFields: Array<{ label: string; value: string }>;
  redirectProposal: {
    targetPageId: HelperPageId;
    targetPath: string;
    label: string;
    reason: string;
  } | null;
  guidedFormHandoff?: { action: string; valuesJson: string } | null;
}

export interface HelperChatResource {
  kind: HelperResponseKind;
  message: string;
  capabilities: string[];
  followUpChips: string[];
  actionProposal: {
    actionType: HelperActionType;
    title: string;
    targetMethod: HelperHttpMethod;
    targetEndpoint: string;
    confirmLabel: string;
    payloadJson: string;
  } | null;
  actionPreviewFields: Array<{ label: string; value: string }>;
  redirectProposal: {
    targetPageId: HelperPageId;
    targetPath: string;
    label: string;
    reason: string;
  } | null;
  guidedFormHandoff?: { action: string; valuesJson: string } | null;
}

export const HelperChatResource = createTransformer<
  HelperChatOutput,
  HelperChatResource
>("HelperChatResource", {
  kind: "kind",
  message: "message",
  capabilities: "capabilities",
  followUpChips: "followUpChips",
  actionProposal: (src) =>
    src.actionProposal
      ? {
          actionType: src.actionProposal.actionType,
          title: src.actionProposal.title,
          targetMethod: src.actionProposal.targetMethod,
          targetEndpoint: src.actionProposal.targetEndpoint,
          confirmLabel: src.actionProposal.confirmLabel,
          payloadJson: src.actionProposal.payloadJson,
        }
      : null,
  actionPreviewFields: (src) =>
    src.actionPreviewFields.map((field) => ({
      label: field.label,
      value: field.value,
    })),
  redirectProposal: (src) =>
    src.redirectProposal
      ? {
          targetPageId: src.redirectProposal.targetPageId,
          targetPath: src.redirectProposal.targetPath,
          label: src.redirectProposal.label,
          reason: src.redirectProposal.reason,
        }
      : null,
  guidedFormHandoff: (src) =>
    src.guidedFormHandoff
      ? {
          action: src.guidedFormHandoff.action,
          valuesJson: src.guidedFormHandoff.valuesJson,
        }
      : null,
});

export type HelperChatResponse = ApiResponse<HelperChatResource>;
