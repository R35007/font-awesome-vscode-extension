import * as fs from "fs";

export interface McpAnimation {
  id: string;
  label: string;
  className: string;
  faClass: string;
  categories: string[];
  keywords: string[];
  css: string;
  previewCss: string;
}

/** Reads the effective animation catalog synchronized by the extension. */
export const readAnimations = async (stateFile: string): Promise<McpAnimation[]> => {
  const state: unknown = JSON.parse(await fs.promises.readFile(stateFile, "utf8"));
  if (!state || typeof state !== "object" || !("animations" in state) || !Array.isArray(state.animations)) {
    throw new Error("The animation catalog is unavailable. Restart the Font Awesome extension to synchronize it.");
  }
  const animations: unknown[] = state.animations;
  const valid = (value: unknown): value is McpAnimation => {
    if (!value || typeof value !== "object") return false;
    const item = value as Record<string, unknown>;
    return ["id", "label", "className", "faClass", "css", "previewCss"].every((key) => typeof item[key] === "string")
      && ["categories", "keywords"].every((key) => Array.isArray(item[key]) && item[key].every((part: unknown) => typeof part === "string"));
  };
  if (!animations.every(valid)) throw new Error("The synchronized animation catalog is invalid.");
  return animations;
};
