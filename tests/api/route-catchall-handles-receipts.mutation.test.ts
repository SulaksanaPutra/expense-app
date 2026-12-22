import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ctrl } = vi.hoisted(() => ({
  ctrl: {
    settlementHandlesList: vi.fn(),
    settlementHandlesCreate: vi.fn(),
    settlementHandlesUpdate: vi.fn(),
    settlementHandlesRemove: vi.fn(),
    settlementHandlesSetDefault: vi.fn(),
    receiptsGetSignedUrl: vi.fn(),
    receiptsUpload: vi.fn(),
  },
}));

vi.mock("@/controllers/settlement-handles.controller", () => ({
  settlementHandlesController: {
    list: ctrl.settlementHandlesList,
    create: ctrl.settlementHandlesCreate,
    update: ctrl.settlementHandlesUpdate,
    remove: ctrl.settlementHandlesRemove,
    setDefault: ctrl.settlementHandlesSetDefault,
  },
}));
vi.mock("@/controllers/receipts.controller", () => ({
  receiptsController: {
    getSignedUrl: ctrl.receiptsGetSignedUrl,
    upload: ctrl.receiptsUpload,
  },
}));

import { app } from "@/app/api/[[...route]]/route";
import { authSession } from "@/lib/auth/session";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";

describe("route-catchall-handles-receipts", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
    for (const fn of Object.values(ctrl)) {
      fn.mockReset();
    }
    vi.spyOn(authSession, "resolveRateLimitActorKey").mockResolvedValue(
      "anonymous",
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("handles GET /api/receipts JSON vs redirect and POST /api/receipts multipart vs JSON", async () => {
    ctrl.receiptsGetSignedUrl.mockResolvedValueOnce({
      data: { signedUrl: "https://storage.example/r1.png" },
    });
    const jsonRes = await app.request("/api/receipts?path=r1.png");
    expect(jsonRes.status).toBe(200);
    expect(await jsonRes.json()).toEqual({
      data: { signedUrl: "https://storage.example/r1.png" },
    });

    ctrl.receiptsGetSignedUrl.mockResolvedValueOnce({
      data: { signedUrl: "https://storage.example/r1.png" },
    });
    const httpsRedirect = await app.request(
      "/api/receipts?path=r1.png&format=redirect",
    );
    expect(httpsRedirect.status).toBe(302);
    expect(httpsRedirect.headers.get("location")).toBe(
      "https://storage.example/r1.png",
    );

    ctrl.receiptsGetSignedUrl.mockResolvedValueOnce({
      data: { signedUrl: "http://storage.local/r2.png" },
    });
    const httpRedirect = await app.request(
      "/api/receipts?path=r2.png&format=redirect",
    );
    expect(httpRedirect.status).toBe(302);
    expect(httpRedirect.headers.get("location")).toBe(
      "http://storage.local/r2.png",
    );

    ctrl.receiptsGetSignedUrl.mockResolvedValueOnce({
      data: { signedUrl: "javascript:alert(1)" },
    });
    const badProto = await app.request(
      "/api/receipts?path=r3.png&format=redirect",
    );
    expect(badProto.status).toBe(400);
    expect(await badProto.json()).toEqual({
      error: "Validation failed.",
      code: "VALIDATION_ERROR",
      details: { message: "Invalid receipt redirect URL." },
    });

    ctrl.receiptsUpload.mockResolvedValue({ data: { path: "p1" } });

    const form = new FormData();
    form.append("groupId", "  grp-123  ");
    form.append(
      "file",
      new File([new Uint8Array([1, 2, 3])], "bill.png", { type: "image/png" }),
    );
    const multiRes = await app.request("/api/receipts", {
      method: "POST",
      body: form,
    });
    expect(multiRes.status).toBe(201);
    expect(ctrl.receiptsUpload).toHaveBeenCalledWith(
      {
        groupId: "grp-123",
        fileName: "bill.png",
        mimeType: "image/png",
        sizeBytes: 3,
      },
      expect.any(Uint8Array),
    );

    ctrl.receiptsUpload.mockClear();
    const emptyForm = new FormData();
    emptyForm.append("groupId", "   ");
    const emptyMultiRes = await app.request("/api/receipts", {
      method: "POST",
      body: emptyForm,
    });
    expect(emptyMultiRes.status).toBe(201);
    expect(ctrl.receiptsUpload).toHaveBeenCalledWith(
      {
        groupId: undefined,
        fileName: "",
        mimeType: "application/octet-stream",
        sizeBytes: 0,
      },
      undefined,
    );

    ctrl.receiptsUpload.mockClear();
    const jsonUploadRes = await app.request("/api/receipts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ fileName: "a.png", mimeType: "image/png" }),
    });
    expect(jsonUploadRes.status).toBe(201);
    expect(ctrl.receiptsUpload).toHaveBeenCalledWith({
      fileName: "a.png",
      mimeType: "image/png",
    });
  });

  it("handles POST /api/receipts with no content-type header", async () => {
    ctrl.receiptsUpload.mockResolvedValue({ data: { path: "p-no-ct" } });
    const noCtReceipt = await app.request("/api/receipts", { method: "POST" });
    expect(noCtReceipt.status).toBe(201);
  });

  it("wires domain REST endpoints with expected methods, paths, status codes, and origin forwarding", async () => {
    const cases: Array<{
      method: string;
      path: string;
      status: number;
      mock: ReturnType<typeof vi.fn>;
      expectOrigin?: boolean;
    }> = [
      {
        method: "GET",
        path: "/api/settings/handles",
        status: 200,
        mock: ctrl.settlementHandlesList,
      },
      {
        method: "POST",
        path: "/api/settings/handles",
        status: 201,
        mock: ctrl.settlementHandlesCreate,
      },
      {
        method: "PATCH",
        path: "/api/settings/handles/h1",
        status: 200,
        mock: ctrl.settlementHandlesUpdate,
      },
      {
        method: "DELETE",
        path: "/api/settings/handles/h1",
        status: 200,
        mock: ctrl.settlementHandlesRemove,
      },
      {
        method: "POST",
        path: "/api/settings/handles/h1/default",
        status: 200,
        mock: ctrl.settlementHandlesSetDefault,
      },
    ];

    for (const tc of cases) {
      resetInMemoryRateLimitsForTests();
      tc.mock.mockReset();
      tc.mock.mockResolvedValueOnce({ ok: true });
      const res = await app.request(`http://localhost:3000${tc.path}`, {
        method: tc.method,
      });
      expect(res.status, `${tc.method} ${tc.path}`).toBe(tc.status);
      expect(tc.mock).toHaveBeenCalledTimes(1);
      if (tc.expectOrigin) {
        expect(tc.mock).toHaveBeenCalledWith(
          expect.objectContaining({ origin: "http://localhost:3000" }),
        );
      }
    }
  });
});
