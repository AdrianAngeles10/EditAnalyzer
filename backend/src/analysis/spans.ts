/** From the first frame up to, but not including, the end. */
export interface Span {
  start: number;
  end: number;
}

/** Where something stays true for a while. */
export function spansOf<T>(items: T[], isTrue: (item: T, i: number) => boolean): Span[] {
  const spans: Span[] = [];
  items.forEach((item, i) => {
    if (!isTrue(item, i)) return;
    if (spans.at(-1)?.end === i) spans.at(-1)!.end = i + 1;
    else spans.push({ start: i, end: i + 1 });
  });
  return spans;
}

/** Joins spans with only a short gap between them, or with nothing but covered frames. */
export function longRuns(spans: Span[], covered: (i: number) => boolean, gap: number): Span[] {
  const joined: Span[] = [];
  for (const span of spans) {
    const last = joined.at(-1);
    let open = 0;
    for (let i = last?.end ?? 0; i < span.start; i++) if (!covered(i)) open++;
    if (last && open <= gap) last.end = span.end;
    else joined.push({ ...span });
  }
  return joined;
}
