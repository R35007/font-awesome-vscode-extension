export const DEFAULT_VIEW = "compact";

export const normalizeViewType = (value: unknown): string => {
    return typeof value === "string" && ["roomy", "compact", "cheatsheet", "staggered"].includes(value) ? value : DEFAULT_VIEW;
};
