import * as React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  render as rtlRender,
  renderHook as rtlRenderHook,
  type RenderHookOptions,
  type RenderHookResult,
  type RenderOptions,
  type RenderResult,
} from "@testing-library/react";

export function createTestQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

export function TestQueryProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [queryClient] = React.useState(createTestQueryClient);
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function createWrapper(
  CustomWrapper?: React.ComponentType<{ children: React.ReactNode }>,
) {
  return function QueryWrapper({ children }: { children: React.ReactNode }) {
    const content = CustomWrapper ? (
      <CustomWrapper>{children}</CustomWrapper>
    ) : (
      children
    );
    return <TestQueryProvider>{content}</TestQueryProvider>;
  };
}

export function renderWithQuery(
  ui: React.ReactElement,
  options?: RenderOptions,
): RenderResult {
  const { wrapper, ...rest } = options ?? {};
  return rtlRender(ui, {
    wrapper: createWrapper(wrapper),
    ...rest,
  });
}

export function renderHookWithQuery<Result, Props>(
  renderCallback: (initialProps: Props) => Result,
  options?: RenderHookOptions<Props>,
): RenderHookResult<Result, Props> {
  const { wrapper, ...rest } = options ?? {};
  return rtlRenderHook(renderCallback, {
    wrapper: createWrapper(wrapper),
    ...rest,
  });
}
