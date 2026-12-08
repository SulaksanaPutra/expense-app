import type { NextRequest } from "next/server";
import { app } from "@/routes";

export const dynamic = "force-dynamic";

async function handleRequest(request: NextRequest): Promise<Response> {
  return app.fetch(request);
}

export const GET = handleRequest;
export const POST = handleRequest;
export const PUT = handleRequest;
export const PATCH = handleRequest;
export const DELETE = handleRequest;
