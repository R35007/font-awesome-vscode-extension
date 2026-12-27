export const DEFAULT_VIEW = "compact";

/** Keeps view preferences saved by earlier versions. */
export const normalizeViewType = (value: unknown): string => {
    if (value === "grid") return "compact";
    if (value === "list") return "cheatsheet";
    return typeof value === "string" && ["roomy", "compact", "cheatsheet", "staggered"].includes(value) ? value : DEFAULT_VIEW;
};
