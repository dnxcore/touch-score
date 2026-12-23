/** Finding where a sequence changes from one kind of action to another. */

/** Index of the first step whose type differs from the first step, or null if all match. */
export function firstChange(types: readonly string[]): number | null {
  const index = types.findIndex((type) => type !== types[0]);
  return index === -1 ? null : index;
}

/** Index of the next step after `from` that differs from the step before it, or null. */
export function nextChange(types: readonly string[], from: number): number | null {
  for (let index = Math.max(from + 1, 1); index < types.length; index += 1) {
    if (types[index] !== types[index - 1]) return index;
  }
  return null;
}
