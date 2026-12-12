export type AspectRatio = "3:4" | "1:1" | "9:16";
export type IdentityStrength = "natural" | "standard" | "strict";
export type TaskStatus = "queued" | "running" | "done" | "failed" | "cancelled";
export type TaskStage =
  | "queued"
  | "validating"
  | "generating"
  | "refining"
  | "done"
  | "failed";

export interface SkillParams {
  size: string;
  guidance?: string;
  variations: string[];
  negative?: string;
}

export interface StyleSkill {
  id: string;
  name: string;
  subtitle: string;
  tags: string[];
  cover: string;
  enabled: boolean;
  order: number;
  aspectRatios: AspectRatio[];
  estimatedSeconds: number;
  promptFile: string;
  params: SkillParams;
  promptTemplate: string;
}

export type StyleSummary = Pick<
  StyleSkill,
  "id" | "name" | "subtitle" | "tags" | "cover" | "aspectRatios" | "estimatedSeconds" | "order"
> & { size: string };

export interface GenerationResult {
  index: number;
  url: string;
  width: number;
  height: number;
  likeness: number;
  likenessEstimated: boolean;
  best: boolean;
  model: string;
}

export interface TaskRecord {
  id: string;
  createdAt: number;
  updatedAt: number;
  status: TaskStatus;
  stage: TaskStage;
  progress: number;
  completedCount: number;
  totalCount: number;
  styleId: string;
  aspectRatio: AspectRatio;
  identityStrength: IdentityStrength;
  results: GenerationResult[];
  error?: { code: string; message: string };
  meta?: {
    durationMs: number;
    estimatedCostCny: number;
    provider: string;
    refined: boolean;
  };
  aborted: boolean;
  creditsCharged: number;
}

export interface GenerateInput {
  styleId: string;
  image: string;
  aspectRatio: AspectRatio;
  identityStrength: IdentityStrength;
  keepHairColor: boolean;
  keepGlasses: boolean;
}
