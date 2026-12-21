import { icons, viewState } from "./state.js";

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
  const { iconFamily, iconCategory, searchText = "", matchWholeWord } = viewState;
  const category = iconCategory.toLowerCase();
  const query = sanitize(searchText);
  const wholeWord = matchWholeWord && searchText.trim().length > 0;

  const matches = entries.filter((entry) =>
    (iconFamily === "all" || iconFamily === entry.family) &&
    (iconCategory === "all" || entry.categories.includes(category)) &&
    (wholeWord ? query === entry.name || query === entry.label : entry.haystack.some((text) => text.includes(query)))
  );

  return sort(matches).map((entry) => entry.icon);
};
