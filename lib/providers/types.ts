export interface GenerateArgs {
  prompt: string;
  imageDataUrl: string;
  size: string;
  /** 3:4 / 4:5 / 9:16 / 1:1 / 4:3 / 16:9，网关按它映射像素尺寸 */
  aspectRatio?: string;
  styleId: string;
  index: number;
}

export interface GenerateOutput {
  url: string;
  model: string;
}

export class UpstreamError extends Error {
  code: string;
  status: number;
  constructor(message: string, code = "UPSTREAM_FAILED", status = 502) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
