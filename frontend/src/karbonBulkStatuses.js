// A bulk target must be explicitly available for every selected work type.
// Missing catalogue data never expands the set of permitted choices.
export function commonKarbonStatuses(rows, catalogue) {
  if (!rows.length || !catalogue) return [];
  const options = row => {
    const groups = Object.hasOwn(catalogue, row.work_type) ? catalogue[row.work_type] : null;
    if (!groups) return [];
    return Object.entries(groups).flatMap(([primary, children]) => [
      {value: JSON.stringify([primary, null]), label: primary},
      ...(Array.isArray(children) ? children.map(child => ({value: JSON.stringify([primary, child]), label: `${primary} / ${child}`})) : [])
    ]);
  };
  const remaining = rows.slice(1).map(row => new Set(options(row).map(option => option.value)));
  return options(rows[0]).filter(option => remaining.every(set => set.has(option.value)));
}
