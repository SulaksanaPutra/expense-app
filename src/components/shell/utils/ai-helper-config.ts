export const AI_HELPER_PAGE_CONFIGS = {
  "/dashboard": {
    pageId: "dashboard",
    pathname: "/dashboard",
    displayName: "Dashboard",
    quickChips: ["Explain this page", "Confirm a settlement"],
  },
  "/expenses": {
    pageId: "expenses",
    pathname: "/expenses",
    displayName: "Expenses",
    quickChips: ["Explain this page", "Add an expense", "Edit an expense"],
  },
  "/split-groups": {
    pageId: "split-groups",
    pathname: "/split-groups",
    displayName: "Split Groups",
    quickChips: ["Explain this page", "Create a split group", "Edit a group"],
  },
  "/settings": {
    pageId: "settings",
    pathname: "/settings",
    displayName: "Settings",
    quickChips: [
      "Explain this page",
      "Add a settlement handle",
      "Edit a handle",
    ],
  },
} as const;

export function resolveAiHelperPageConfig(
  pathname: string | null | undefined,
): (typeof AI_HELPER_PAGE_CONFIGS)[keyof typeof AI_HELPER_PAGE_CONFIGS] | null {
  if (!pathname) return null;
  const normalized =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  if (normalized in AI_HELPER_PAGE_CONFIGS) {
    return AI_HELPER_PAGE_CONFIGS[
      normalized as keyof typeof AI_HELPER_PAGE_CONFIGS
    ];
  }
  return null;
}
