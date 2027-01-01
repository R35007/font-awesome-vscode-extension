/** A shuffled copy of the list that, when possible, differs from the order given. Used by both views. */
export const shuffled = (previous) => {
  const next = [...previous];
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  if (next.length > 1 && next.every((item, index) => item === previous[index])) next.push(next.shift());
  return next;
};
