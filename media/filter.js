import { icons, viewState, iconKey } from "./state.js";

const sanitize = (str = "") => `${str}`.replace(/-/g, "").replace(/\s/g, "").toLowerCase();
const normalize = (str = "") => `${str}`.replace(/\s+/g, " ").trim().toLowerCase();

// Search fields are normalized once per icon instead of on every keystroke.
const toEntry = (icon) => ({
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
});

let entries = [];
// Icons are looked up by key (hover, click, favorites) instead of searching the whole list each time.
let entryByKey = new Map();
export const findIconByKey = (key) => entryByKey.get(key)?.icon;

// The favorites are references; the ones whose icon is not loaded (e.g. a disabled family) are skipped.
const favoriteEntries = () => viewState.favoriteIcons.flatMap((reference) => entryByKey.get(iconKey(reference)) ?? []);
const recentEntries = () => viewState.recentIcons.flatMap((reference) => entryByKey.get(iconKey(reference)) ?? []);

const MAX_CACHED_RESULTS = 12;
const resultCache = new Map();

// Case-insensitive, number-aware order, matching how the dropdown labels read.
export const compareLabels = (a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }) || (a < b ? -1 : a > b ? 1 : 0);

// Both are filled in place by `rebuildIndex`, so the modules that imported them always see the current icons.
export const categoriesByFamily = new Map();
export const allCategories = [];

/** Builds the search data and the categories again from the icons of the page. */
export const rebuildIndex = () => {
  entries = icons.map(toEntry);
  entryByKey = new Map(entries.map((entry) => [iconKey(entry.icon), entry]));
  resultCache.clear();

  const categoriesOfFamily = new Map();
  for (const { family, categories } of entries) {
    const set = categoriesOfFamily.get(family) ?? categoriesOfFamily.set(family, new Set()).get(family);
    categories.forEach((category) => set.add(category));
  }
  categoriesByFamily.clear();
  for (const [family, set] of [...categoriesOfFamily].sort(([a], [b]) => compareLabels(a, b))) categoriesByFamily.set(family, [...set].sort(compareLabels));
  allCategories.length = 0;
  for (const category of [...new Set([...categoriesByFamily.values()].flat())].sort(compareLabels)) allCategories.push(category);
};
rebuildIndex();

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Exact name or label first, then names or labels that start with the text, then the ones that contain it, then the rest. */
const searchRank = ({ nameText, labelText }, text) =>
  nameText === text || labelText === text ? 0 : nameText.startsWith(text) || labelText.startsWith(text) ? 1 : nameText.includes(text) || labelText.includes(text) ? 2 : 3;

// The rank is worked out once per icon; a comparator that looks at both sides at once is not a consistent order. The sort is stable, so equal ranks keep the list order.
const sortBySearch = (list, searchText) => {
  const text = normalize(searchText);
  return list
    .map((entry) => ({ entry, rank: searchRank(entry, text) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ entry }) => entry);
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
  const trimmedSearchText = searchText.trim();
  const query = sanitize(trimmedSearchText);
  const hasSearchText = trimmedSearchText.length > 0;
  const wholeWord = matchWholeWord && hasSearchText;

  // Without a search the result only depends on the three filters and the sort, so it is kept for the next switch.
  const cacheKey = trimmedSearchText || showOnlyFavoriteIcons || showOnlyRecentIcons ? "" : `${iconFamily}\u0000${iconCategory}\u0000${viewState.sortByFeature}`;
  const cached = cacheKey && resultCache.get(cacheKey);
  if (cached) return cached;

  // The favorites are looked up directly, so showing them never loops through the whole icon set.
  const source = showOnlyRecentIcons ? recentEntries() : showOnlyFavoriteIcons ? favoriteEntries() : entries;

  const matches = source.filter((entry) =>
    (iconFamily === "all" || iconFamily === entry.family) &&
    (iconCategory === "all" || entry.categories.includes(category)) &&
    (!hasSearchText ||
      (wholeWord ? query === entry.name || query === entry.label : entry.haystack.some((text) => text.includes(query))))
  );

  const result = (showOnlyRecentIcons ? matches : sort(matches)).map((entry) => entry.icon);
  if (cacheKey) {
    if (resultCache.size >= MAX_CACHED_RESULTS) resultCache.delete(resultCache.keys().next().value);
    resultCache.set(cacheKey, result);
  }
  return result;
};
