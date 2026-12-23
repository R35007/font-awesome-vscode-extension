import { icons, viewState, iconKey } from "./state.js";

const sanitize = (str = "") => `${str}`.replace(/-/g, "").replace(/\s/g, "").toLowerCase();
const normalize = (str = "") => `${str}`.replace(/\s+/g, " ").trim().toLowerCase();

// Search fields are normalized once per icon instead of on every keystroke.
const entries = icons.map((icon) => ({
  icon,
  family: icon.family,
  categories: (icon.categories ?? []).map((category) => category.toLowerCase()),
  name: sanitize(icon.name),
  label: sanitize(icon.label),
  nameText: normalize(icon.name),
  labelText: normalize(icon.label),
  labelLower: icon.label.toLowerCase(),
  haystack: [
    icon.name,
    icon.label,
    icon.objectID,
    icon.unicode,
    icon.ranking,
    icon.family,
    icon.class,
    ...(icon.categories ?? []),
    ...(icon.keywords ?? [])
  ].filter(Boolean).map(sanitize),
  rank: 0
}));

// Icons are looked up by key (hover, click, favorites) instead of searching the whole list each time.
const entryByKey = new Map(entries.map((entry) => [iconKey(entry.icon), entry]));
export const findIconByKey = (key) => entryByKey.get(key)?.icon;

// The favorites are references; the ones whose icon is not loaded (e.g. a disabled family) are skipped.
const favoriteEntries = () => viewState.favoriteIcons.flatMap((reference) => entryByKey.get(iconKey(reference)) ?? []);
const recentEntries = () => viewState.recentIcons.flatMap((reference) => entryByKey.get(iconKey(reference)) ?? []);

const MAX_CACHED_RESULTS = 12;
const resultCache = new Map();

const categoriesOfFamily = new Map();
for (const { family, categories } of entries) {
  const set = categoriesOfFamily.get(family) ?? categoriesOfFamily.set(family, new Set()).get(family);
  categories.forEach((category) => set.add(category));
}

// Case-insensitive, number-aware order, matching how the dropdown labels read.
export const compareLabels = (a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }) || (a < b ? -1 : a > b ? 1 : 0);

export const categoriesByFamily = new Map(
  [...categoriesOfFamily].sort(([a], [b]) => compareLabels(a, b)).map(([family, set]) => [family, [...set].sort(compareLabels)])
);
export const allCategories = [...new Set([...categoriesByFamily.values()].flat())].sort(compareLabels);

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const sortBySearch = (list, searchText) => {
  const text = normalize(searchText);
  return list.toSorted((a, b) => {
    if (a.nameText === text || a.labelText === text) return -1;
    if (b.nameText === text || b.labelText === text) return 1;
    if ((a.nameText.startsWith(text) && !b.nameText.startsWith(text)) || (a.labelText.startsWith(text) && !b.labelText.startsWith(text))) return -1;
    if ((!a.nameText.startsWith(text) && b.nameText.startsWith(text)) || (!a.labelText.startsWith(text) && b.labelText.startsWith(text))) return 1;
    if ((a.nameText.includes(text) && !b.nameText.includes(text)) || (a.labelText.includes(text) && !b.labelText.includes(text))) return -1;
    if ((!a.nameText.includes(text) && b.nameText.includes(text)) || (!a.labelText.includes(text) && b.labelText.includes(text))) return 1;
    return 0;
  });
};

const rankBy = (list, categories) => {
  for (const entry of list) entry.rank = categories.findIndex((category) => entry.categories.includes(category));
};

const sort = (list) => {
  const { sortByFeature, searchText, iconFamily, iconCategory } = viewState;

  if (!sortByFeature) return list.toSorted((a, b) => compare(a.labelLower, b.labelLower));
  if (searchText?.trim().length) return sortBySearch(list, searchText);

  if (iconCategory === "all") {
    if (iconFamily === "all") {
      rankBy(list, allCategories);
      return list.toSorted((a, b) => compare(a.family, b.family) || a.rank - b.rank);
    }
    rankBy(list, categoriesByFamily.get(iconFamily) ?? []);
    return list.toSorted((a, b) => a.rank - b.rank);
  }

  return list;
};

export const filterAndSort = () => {
  const { iconFamily, iconCategory, searchText = "", matchWholeWord, showOnlyFavoriteIcons, showOnlyRecentIcons } = viewState;
  const category = iconCategory.toLowerCase();
  const query = sanitize(searchText);
  const wholeWord = matchWholeWord && searchText.trim().length > 0;

  // Without a search the result only depends on the three filters and the sort, so it is kept for the next switch.
  const cacheKey = searchText.trim() || showOnlyFavoriteIcons || showOnlyRecentIcons ? "" : `${iconFamily}\u0000${iconCategory}\u0000${viewState.sortByFeature}`;
  const cached = cacheKey && resultCache.get(cacheKey);
  if (cached) return cached;

  // The favorites are looked up directly, so showing them never loops through the whole icon set.
  const source = showOnlyRecentIcons ? recentEntries() : showOnlyFavoriteIcons ? favoriteEntries() : entries;

  const matches = source.filter((entry) =>
    (iconFamily === "all" || iconFamily === entry.family) &&
    (iconCategory === "all" || entry.categories.includes(category)) &&
    (wholeWord ? query === entry.name || query === entry.label : entry.haystack.some((text) => text.includes(query)))
  );

  const result = (showOnlyRecentIcons ? matches : sort(matches)).map((entry) => entry.icon);
  if (cacheKey) {
    if (resultCache.size >= MAX_CACHED_RESULTS) resultCache.delete(resultCache.keys().next().value);
    resultCache.set(cacheKey, result);
  }
  return result;
};
