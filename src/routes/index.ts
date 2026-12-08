import { OpenAPIHono } from "@hono/zod-openapi";
import { healthRoutes } from "./health.routes";
import {
  formatApiErrorResponse,
  jsonError,
  zodValidationDefaultHook,
} from "./middleware";

export const app = new OpenAPIHono({
  defaultHook: zodValidationDefaultHook,
}).basePath("/api");

app.onError((err, c) => formatApiErrorResponse(c, err));

app.notFound((c) =>
  jsonError(c, "Route not found.", 404, { code: "NOT_FOUND" }),
);

app.route("/", healthRoutes);

export function getOpenApiSpec(
  targetApp: OpenAPIHono = app,
): ReturnType<OpenAPIHono["getOpenAPIDocument"]> {
  return targetApp.getOpenAPIDocument({
    openapi: "3.1.0",
    info: {
      title: "LedgerSplit API",
      version: "2.0.0",
      description: "LedgerSplit BFF OpenAPI 3.1.0 specification.",
    },
  });
}

export type AppType = typeof app;
