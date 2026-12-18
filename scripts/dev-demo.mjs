import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

function readEnvLocalValues() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), ".env.local"),
    path.resolve(scriptDir, "..", ".env.local"),
  ];

  const values = {};
  for (const envPath of candidates) {
    if (!existsSync(envPath)) continue;
    const raw = readFileSync(envPath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && !(key in values)) {
        values[key] = val;
      }
    }
    break;
  }

  return values;
}

function hasSupabaseCredentials() {
  const fileEnv = readEnvLocalValues();
  const supabaseUrl = (
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    fileEnv.NEXT_PUBLIC_SUPABASE_URL ||
    ""
  ).trim();
  const serviceRoleKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    fileEnv.SUPABASE_SERVICE_ROLE_KEY ||
    ""
  ).trim();

  return Boolean(supabaseUrl && serviceRoleKey);
}

const explicitMock =
  process.env.E2E_MOCK_SUPABASE === "true" ||
  process.env.E2E_USE_REAL_SITE === "0";
const useMockMode = explicitMock || !hasSupabaseCredentials();

if (useMockMode) {
  console.log(
    "Demo mode starting with in-memory mock Supabase (skipping scripts/seed-demo.mjs).",
  );
} else {
  const extraArgs = process.argv.includes("--reset") ? ["--reset"] : [];

  const seedResult = spawnSync(
    process.execPath,
    ["scripts/seed-demo.mjs", ...extraArgs],
    {
      stdio: "inherit",
      env: process.env,
    },
  );

  if (seedResult.status !== 0) {
    process.exit(seedResult.status ?? 1);
  }
}

console.log("");
console.log("============================================================");
console.log("  LedgerSplit Demo Mode");
console.log("  Demo User : Jordan Doe (demo@ledgersplit.test)");
console.log(
  `  Backend   : ${useMockMode ? "In-Memory Mock Supabase" : "Supabase"}`,
);
console.log("  One-Click : http://localhost:3000/api/dev/demo-login");
console.log("  Reset Data: npm run dev:demo -- --reset");
console.log("============================================================");
console.log("");

const nextArgs = [
  path.resolve(process.cwd(), "node_modules/next/dist/bin/next"),
  "dev",
];

if (process.env.PORT) {
  nextArgs.push("--port", process.env.PORT);
}

if (explicitMock || process.env.CI === "true") {
  nextArgs.push("--hostname", "127.0.0.1");
}

const devChild = spawn(process.execPath, nextArgs, {
  stdio: "inherit",
  env: {
    ...process.env,
    LEDGERSPLIT_DEMO_MODE: "true",
    ...(useMockMode ? { E2E_MOCK_SUPABASE: "true" } : {}),
  },
});

function forwardSignal(signal) {
  if (!devChild.killed) {
    devChild.kill(signal);
  }
}

process.on("SIGINT", () => forwardSignal("SIGINT"));
process.on("SIGTERM", () => forwardSignal("SIGTERM"));

devChild.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
