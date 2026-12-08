import { createTransformer } from "@/lib/transform";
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

export interface SearchGroupMatchOutput {
  id: string;
  name: string;
  slug: string;
  baseCurrency: string;
  status: GroupStatus;
}

export interface SearchExpenseMatchOutput {
  id: string;
  groupId: string;
  groupName: string;
  description: string;
  category: string;
  amountCents: number;
  currency: string;
  expenseDate: string;
  cycleSlug: string;
}

export interface SearchOutput {
  groups: SearchGroupMatchOutput[];
  expenses: SearchExpenseMatchOutput[];
}

export interface SearchGroupMatchResource {
  id: Uuid;
  name: string;
  slug: string;
  baseCurrency: CurrencyCode;
  status: GroupStatus;
}

export const SearchGroupMatchResource = createTransformer<
  SearchGroupMatchOutput,
  SearchGroupMatchResource
>("SearchGroupMatchResource", {
  id: "id",
  name: "name",
  slug: "slug",
  baseCurrency: "baseCurrency",
  status: "status",
});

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

export const SearchExpenseMatchResource = createTransformer<
  SearchExpenseMatchOutput,
  SearchExpenseMatchResource
>("SearchExpenseMatchResource", {
  id: "id",
  groupId: "groupId",
  groupName: "groupName",
  description: "description",
  category: "category",
  amountCents: "amountCents",
  currency: "currency",
  expenseDate: "expenseDate",
  cycleSlug: "cycleSlug",
});

export interface SearchResource {
  groups: SearchGroupMatchResource[];
  expenses: SearchExpenseMatchResource[];
}

export const SearchResource = createTransformer<
  SearchOutput,
  SearchResource
>("SearchResource", {
  groups: (src) => SearchGroupMatchResource.fromMany(src.groups),
  expenses: (src) => SearchExpenseMatchResource.fromMany(src.expenses),
});

export type SearchResponse = ApiResponse<SearchResource>;
