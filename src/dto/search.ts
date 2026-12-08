import type { GroupStatus } from "@/types";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  Uuid,
} from "./common";

export interface SearchRequest {
  q?: string;
}

export interface SearchGroupMatchResource {
  id: Uuid;
  name: string;
  slug: string;
  baseCurrency: CurrencyCode;
  status: GroupStatus;
}

export interface SearchExpenseMatchResource {
  id: Uuid;
  groupId: Uuid;
  groupName: string;
  description: string;
  category: string;
  amountCents: number;
  currency: CurrencyCode;
  expenseDate: IsoDateString;
  cycleSlug: string;
}

export interface SearchResource {
  groups: SearchGroupMatchResource[];
  expenses: SearchExpenseMatchResource[];
}

export type SearchResponse = ApiResponse<SearchResource>;
