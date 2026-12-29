// Real book imposition: odd pages sit on the right, even pages on the left.
// Page 1 sits alone on the right over the inside front cover; an even final
// page sits alone on the left over the inside back cover.

export type Spread = {
  left: number | null;
  right: number | null;
  anchor: number;
};

export function spreadAnchorOf(page: number): number {
  if (page <= 1) return 1;
  return page % 2 === 0 ? page : page - 1;
}

export function spreadOf(page: number, count: number): Spread {
  const anchor = spreadAnchorOf(Math.max(1, Math.min(page, Math.max(1, count))));
  if (anchor === 1) return { left: null, right: 1, anchor: 1 };
  return {
    left: anchor,
    right: anchor + 1 <= count ? anchor + 1 : null,
    anchor,
  };
}

export function nextSpreadAnchor(anchor: number, count: number): number | null {
  const a = spreadAnchorOf(anchor);
  const next = a === 1 ? 2 : a + 2;
  return next <= count ? next : null;
}

export function prevSpreadAnchor(anchor: number): number | null {
  const a = spreadAnchorOf(anchor);
  if (a <= 1) return null;
  return a === 2 ? 1 : a - 2;
}
