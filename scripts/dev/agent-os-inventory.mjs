import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export function getGatewayToken(env = process.env) {
  return env.OPENAI_API_KEY;
}

export async function inspectModels(config, token, fetchImpl = fetch) {
  const url = new URL(config.gateway);
  if (
    url.protocol !== "http:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  ) {
    throw new Error("Gateway must be a loopback HTTP root URL.");
  }
  const response = await fetchImpl(new URL("/v1/models", url), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`Catalog request failed (HTTP ${response.status}).`);
  const body = await response.json();
  if (!Array.isArray(body.data) || body.data.some((m) => typeof m?.id !== "string")) {
    throw new Error("Invalid model catalog.");
  }
  const ids = [...new Set(body.data.map((m) => m.id))].sort();
  if (!Array.isArray(config.verifiedFreeModels) || !config.roles) {
    throw new Error("Invalid Agent OS configuration.");
  }
  const roles = {};
  for (const role of ["architect", "coder", "reviewer", "tester"]) {
    const model = config.roles[role];
    roles[role] = {
      model: model ?? null,
      status: !model
        ? "unassigned"
        : !ids.includes(model)
          ? "not-in-catalog"
          : !config.verifiedFreeModels.includes(model)
            ? "free-status-unverified"
            : "catalog-present; live-compatibility-unverified",
    };
  }
  return {
    models: ids,
    roles,
    note: "Catalog presence does not prove free pricing or working tool calls.",
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const config = JSON.parse(
      await readFile(new URL("../../config/agent-os.json", import.meta.url))
    );
    console.log(JSON.stringify(await inspectModels(config, getGatewayToken()), null, 2));
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (!getGatewayToken()) {
      console.error(
        "Model inventory failed: OPENAI_API_KEY is missing. Set it to an OmniRoute API key from Dashboard > API Keys."
      );
    } else if (message.includes("(HTTP 401)")) {
      console.error(
        "Model inventory failed (HTTP 401). Verify OPENAI_API_KEY is an OmniRoute API key from Dashboard > API Keys."
      );
    } else {
      console.error("Model inventory failed. Check the local gateway, authentication and configuration.");
    }
    process.exitCode = 1;
  }
}
