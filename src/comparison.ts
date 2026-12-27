import { Animation, toPreviewCss } from "./animations";
import type { IconSnippet } from "./enum.constants.modal";
import type { SnippetAnimation } from "./iconSnippets";

export interface ComparisonInput {
  svg: string;
  label: string;
  size: number;
  inverted: boolean;
  animationId: string;
  controls: unknown;
  pauseOnHover: boolean;
}

export interface ComparisonSnapshot {
  svg: string;
  label: string;
  size: number;
  inverted: boolean;
  pauseOnHover: boolean;
  previewCss: string;
  previewSpace: number;
  animationLabel: string;
  icon?: IconSnippet;
  snippetAnimation?: SnippetAnimation;
  animationDetails?: {
    id: string;
    label: string;
    className: string;
    faClass: string;
    categories: string[];
    css: string;
  };
}

export const comparisonMarkup = (currentButton: string) => `<div id="preview-group" class="preview-group">
  <div id="comparison-preview" class="comparison-preview" hidden>
    <button type="button" id="comparison-icon" class="comparison-icon"></button>
    <button type="button" id="comparison-close" class="comparison-close" title="Close comparison" aria-label="Close comparison"><svg aria-hidden="true" viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button>
  </div>
  ${currentButton}
</div>`;

export const readComparisonInput = (value: unknown): ComparisonInput => {
  if (!value || typeof value !== "object") throw new Error("Invalid comparison snapshot");
  const input = value as Record<string, unknown>;
  if (typeof input.svg !== "string" || !input.svg || typeof input.label !== "string" ||
      typeof input.size !== "number" || !Number.isInteger(input.size) || input.size < 0 || input.size > 150 ||
      typeof input.inverted !== "boolean" || typeof input.animationId !== "string" ||
      typeof input.pauseOnHover !== "boolean") {
    throw new Error("Invalid comparison snapshot");
  }
  return {
    svg: input.svg,
    label: input.label,
    size: input.size,
    inverted: input.inverted,
    animationId: input.animationId,
    controls: input.controls,
    pauseOnHover: input.pauseOnHover,
  };
};

export const makeComparison = (input: ComparisonInput, animation?: Animation): ComparisonSnapshot => ({
  svg: input.svg,
  label: input.label,
  size: input.size,
  inverted: input.inverted,
  pauseOnHover: input.pauseOnHover,
  animationLabel: animation?.label ?? "No Animation",
  previewSpace: animation?.previewSpace ?? 1.45,
  previewCss: animation ? toPreviewCss(animation, {
    target: "html .comparison-icon > svg",
    keyframePrefix: "comparison-",
    reserveSpace: false,
  }) : "",
});

export const syncComparison = (snapshot: ComparisonSnapshot, value: unknown, animation?: Animation): ComparisonSnapshot => {
  const input = readComparisonInput({
    ...(value && typeof value === "object" ? value : {}),
    svg: snapshot.svg,
    label: snapshot.label,
    pauseOnHover: snapshot.pauseOnHover,
  });
  const preview = makeComparison(input, animation);
  return {
    ...snapshot,
    size: preview.size,
    inverted: preview.inverted,
    animationLabel: preview.animationLabel,
    previewSpace: preview.previewSpace,
    previewCss: preview.previewCss,
  };
};
