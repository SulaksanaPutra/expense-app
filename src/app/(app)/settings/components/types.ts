import type { AccountStatusResource } from "@/dto/account";
import type { SecuritySessionsResource } from "@/dto/security-sessions";
import type { SettlementHandleResource } from "@/dto/settlement-handles";
import type {
  NotificationPrefsResource,
  UserSettingResource,
} from "@/dto/user-settings";

export interface SettingsProfileSummary {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  displayCurrency: string;
  personalShareCapCents: number | null;
}

export type {
  AccountStatusResource,
  NotificationPrefsResource,
  SecuritySessionsResource,
  SettlementHandleResource,
  UserSettingResource,
};
