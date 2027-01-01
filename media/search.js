// How both views compare text while searching.
export const sanitize = (str = "") => `${str}`.replace(/-/g, "").replace(/\s/g, "").toLowerCase();
export const normalize = (str = "") => `${str}`.replace(/\s+/g, " ").trim().toLowerCase();
// One collator is reused: localeCompare with options is far slower on long lists.
const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
export const compareLabels = (a, b) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);

/** Exact name or label first, then names or labels that start with the text, then the ones that contain it, then the rest. */
const searchRank = ({ nameText, labelText }, text) =>
  nameText === text || labelText === text ? 0 : nameText.startsWith(text) || labelText.startsWith(text) ? 1 : nameText.includes(text) || labelText.includes(text) ? 2 : 3;

// The rank is worked out once per entry; a comparator that looks at both sides at once is not a consistent order. The sort is stable, so equal ranks keep the list order.
export const sortBySearch = (list, searchText) => {
  const text = normalize(searchText);
  return list
    .map((entry) => ({ entry, rank: searchRank(entry, text) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ entry }) => entry);
};
