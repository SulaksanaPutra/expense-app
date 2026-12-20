export const searchKeys = {
  all: ["global-search"] as const,
  query: (debouncedQuery: string) => [...searchKeys.all, debouncedQuery] as const,
};
