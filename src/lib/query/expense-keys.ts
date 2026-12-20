export interface ExpenseListQueryKeyParams {
  activeGroupId: string;
  cycle: string;
  selectedCategory: string;
  ownershipFilter: string;
  statusFilter: string;
  trimmedSearch: string;
  sortBy: string;
  currentPage: number;
  pageSize: number;
}

export const expenseKeys = {
  all: ["expenses"] as const,
  lists: () => [...expenseKeys.all, "list"] as const,
  list: (params: ExpenseListQueryKeyParams) =>
    [
      ...expenseKeys.lists(),
      params.activeGroupId,
      params.cycle,
      params.selectedCategory,
      params.ownershipFilter,
      params.statusFilter,
      params.trimmedSearch,
      params.sortBy,
      params.currentPage,
      params.pageSize,
    ] as const,
  inspectMeta: (expenseId: string | null, groupId: string | null) =>
    [...expenseKeys.all, "inspect-meta", expenseId, groupId] as const,
};
