type JsonLdRawBatch = { total: number; start: number; limit: number; items: { index: number; text: string }[] };

export function jsonLdRawProbe(start: number, limit: number): JsonLdRawBatch {
  const scripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
  const total = scripts.length;
  const safeStart = Math.max(0, Math.min(start, total));
  const safeLimit = Math.max(0, Math.min(limit, 200));

  const slice = scripts.slice(safeStart, safeStart + safeLimit);
  const items = slice.map((el, i) => ({
    index: safeStart + i,
    text: (el.textContent ?? "").trim()
  }));

  return { total, start: safeStart, limit: safeLimit, items };
}

