import { arkConfigured, arkGenerate, refineModel as arkRefineModel } from "./ark";
import {
  gatewayConfigured,
  gatewayGenerate,
  gatewayModel,
} from "./gateway";
import { mockGenerate } from "./mock";
import { UpstreamError, type GenerateArgs, type GenerateOutput } from "./types";

export type ProviderName = "gateway" | "ark" | "mock";

export function providerName(): ProviderName {
  const forced = (process.env.IMAGE_PROVIDER || process.env.PROVIDER || "").trim().toLowerCase();
  if (forced === "gateway" || forced === "openai") return "gateway";
  if (forced === "ark") return "ark";
  if (forced === "mock") return "mock";
  if (gatewayConfigured()) return "gateway";
  return arkConfigured() ? "ark" : "mock";
}

export function primaryModel(): string {
  if (providerName() === "gateway") return gatewayModel();
  return process.env.ARK_MODEL_PRIMARY || "doubao-seedream-5-5-261028";
}

export function refineModel(): string | null {
  if (providerName() === "gateway") {
    return process.env.IMAGE_REFINE_MODEL?.trim() || null;
  }
  return arkRefineModel();
}

export async function generateOne(args: GenerateArgs): Promise<GenerateOutput> {
  const provider = providerName();
  if (provider === "mock") return mockGenerate(args);
  if (provider === "gateway") return gatewayGenerate(args);
  return arkGenerate(args);
}

export async function refineOne(args: GenerateArgs): Promise<GenerateOutput | null> {
  const model = refineModel();
  const provider = providerName();
  if (!model || provider === "mock") return null;
  if (provider === "gateway") return gatewayGenerate(args, model);
  return arkGenerate(args, model);
}

export { UpstreamError };
export type { GenerateArgs, GenerateOutput };
