/** Keeps the latest results only. For every frame of a long clip they would not fit in memory. */
export function remember<T>(make: (i: number) => T, most: number): (i: number) => T {
  const known = new Map<number, T>();
  return (i) => {
    const value = known.get(i) ?? make(i);
    known.delete(i);
    known.set(i, value);
    if (known.size > most) known.delete(known.keys().next().value!);
    return value;
  };
}
