import { icons, viewState, iconKey } from "./state.js";
import { sanitize, normalize, sortBySearch, compareLabels } from "./search.js";
import { shuffled } from "./shuffle.js";
export { compareLabels } from "./search.js";

// Search fields are normalized once per icon instead of on every keystroke.
const toEntry = (icon) => ({
  icon,
  family: icon.family,
  categories: (icon.categories ?? []).map((category) => category.toLowerCase()),
  // The first category in label order.
  categoryGroup: (icon.categories ?? []).map((category) => category.toLowerCase()).reduce((first, category) => !first || compareLabels(category, first) < 0 ? category : first, ""),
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
  ].filter(Boolean).map(sanitize).join("\u0000"),
  rank: 0,
  randomRank: 0
});

let entries = [];
// Icons are looked up by key (hover, click, favorites) instead of searching the whole list each time.
let entryByKey = new Map();
export const findIconByKey = (key) => entryByKey.get(key)?.icon;

// The favorites are references; the ones whose icon is not loaded (e.g. a disabled family) are skipped.
const favoriteEntries = () => viewState.favoriteIcons.flatMap((reference) => entryByKey.get(iconKey(reference)) ?? []);
const recentEntries = () => viewState.recentIcons.flatMap((reference) => entryByKey.get(iconKey(reference)) ?? []);
export const collectionCount = () => viewState.showOnlyRecentIcons ? recentEntries().length : viewState.showOnlyFavoriteIcons ? favoriteEntries().length : entries.length;

const MAX_CACHED_RESULTS = 12;
const resultCache = new Map();

// Case-insensitive, number-aware order, matching how the dropdown labels read.

// Both are filled in place by `rebuildIndex`, so the modules that imported them always see the current icons.
export const categoriesByFamily = new Map();
export const allCategories = [];

// The entries in random order. It is only changed by a shuffle or catalog reload, and filtering keeps it, so nothing is sorted.
let randomEntries = [];
export const shuffleEntries = () => {
  randomEntries = shuffled(randomEntries.length === entries.length ? randomEntries : entries);
  randomEntries.forEach((entry, index) => { entry.randomRank = index; });
  resultCache.clear();
};

/** Keeps the list order inside each group; only the group names are sorted. */
const groupBy = (list, keyOf) => {
  const groups = new Map();
  for (const entry of list) {
    const key = keyOf(entry);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  return [...groups.keys()].sort(compareLabels).flatMap((key) => groups.get(key));
};

/** Builds the search data and the categories again from the icons of the page. */
export const rebuildIndex = () => {
  entries = icons.map(toEntry);
  randomEntries = [];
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
  if (viewState.sortByRandom) shuffleEntries();
};
rebuildIndex();

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const rankBy = (list, categories) => {
  for (const entry of list) entry.rank = categories.findIndex((category) => entry.categories.includes(category));
};

const sort = (list) => {
  const { sortByFeature, searchText, iconFamily, iconCategory } = viewState;

  if (viewState.sortByRandom) {
    // Multi-category icons belong to their first alphabetical category when browsing all categories.
    const randomized = viewState.randomizeShuffle === "family" ? groupBy(list, (entry) => entry.family)
      : viewState.randomizeShuffle === "category" && iconCategory === "all" ? groupBy(list, (entry) => entry.categoryGroup)
        : list;
    return searchText?.trim().length ? sortBySearch(randomized, searchText) : randomized;
  }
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
  const cacheKey = trimmedSearchText || showOnlyFavoriteIcons || showOnlyRecentIcons ? "" : `${iconFamily}\u0000${iconCategory}\u0000${viewState.sortByFeature}\u0000${viewState.sortByRandom}\u0000${viewState.randomizeShuffle}`;
  const cached = cacheKey && resultCache.get(cacheKey);
  if (cached) return cached;

  // The favorites are looked up directly, so showing them never loops through the whole icon set.
  const collection = showOnlyRecentIcons ? recentEntries() : showOnlyFavoriteIcons ? favoriteEntries() : null;
  const source = !viewState.sortByRandom ? collection ?? entries
    : collection ? collection.toSorted((a, b) => a.randomRank - b.randomRank) : randomEntries;

  const matches = source.filter((entry) =>
    (iconFamily === "all" || iconFamily === entry.family) &&
    (iconCategory === "all" || entry.categories.includes(category)) &&
    (!hasSearchText ||
      (wholeWord ? query === entry.name || query === entry.label : entry.haystack.includes(query)))
  );

  const result = (showOnlyRecentIcons && !viewState.sortByRandom ? matches : sort(matches)).map((entry) => entry.icon);
  if (cacheKey) {
    if (resultCache.size >= MAX_CACHED_RESULTS) resultCache.delete(resultCache.keys().next().value);
    resultCache.set(cacheKey, result);
  }
  return result;
};
