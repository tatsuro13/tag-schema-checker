type JsonLdParseError = { index: number; message: string };

type ContentProbeOutput = {
  url: string;
  gtm: { hasGtmScript: boolean; hasNsIframe: boolean; ids: string[] };
  ga: { hasGtagJs: boolean; hasAnalyticsJs: boolean; ids: { ga4: string[]; ua: string[]; aw: string[] } };
  structuredData: {
    count: number;
    parsedCount: number;
    errorCount: number;
    types: string[];
    errors: JsonLdParseError[];
    topLevel: {
      id: string;
      label: string;
      pairs: { key: string; value: string }[];
      types: string[];
    }[];
    rawPreview: string[];
  };
  meta: {
    title: string | null;
    description: string | null;
    robots: string | null;
    canonical: string | null;
    viewport: string | null;
    hreflang: { lang: string; href: string }[];
  };
  ogp: { og: Record<string, string>; twitter: Record<string, string>; missingRequiredOg: string[] };
  cms: { name: string | null; confidence: number; evidence: string[] };
};

type ContentProbeOptions = {
  jsonLdPreviewLimit?: number;
  jsonLdPreviewMaxChars?: number | null;
  jsonLdTotalMaxChars?: number;
  jsonLdTopLevelLimit?: number;
  inlineScriptLimit?: number;
};

export function contentProbe(options?: ContentProbeOptions): ContentProbeOutput {
  const MAX_RAW_PREVIEW = options?.jsonLdPreviewLimit ?? 10;
  const MAX_RAW_CHARS = options?.jsonLdPreviewMaxChars ?? 400;
  const TOTAL_RAW_MAX = options?.jsonLdTotalMaxChars ?? 250_000;
  const TOP_LEVEL_LIMIT = options?.jsonLdTopLevelLimit ?? 200;
  const INLINE_SCRIPT_LIMIT = options?.inlineScriptLimit ?? 30;

  const uniq = (items: string[]) => Array.from(new Set(items));
  const cap = (s: string, max: number | null) => {
    if (max === null) return s;
    return s.length > max ? `${s.slice(0, max)}…` : s;
  };

  const textOf = (el: Element | null): string | null => {
    if (!el) return null;
    const v = (el as HTMLMetaElement).content ?? (el as HTMLElement).textContent ?? "";
    const t = String(v).trim();
    return t.length ? t : null;
  };

  const meta = (selector: string): string | null => textOf(document.querySelector(selector));

  const scriptEls = Array.from(document.scripts);
  const scriptSrcs = scriptEls.map((s) => s.src).filter(Boolean);
  const inlineTexts = scriptEls
    .filter((s) => !s.src)
    .map((s) => s.textContent ?? "")
    .filter((t) => t.trim().length > 0)
    .slice(0, INLINE_SCRIPT_LIMIT);

  const allCandidates = [...scriptSrcs, ...inlineTexts];

  const extractAll = (re: RegExp): string[] => {
    const out: string[] = [];
    for (const text of allCandidates) {
      const matches = text.matchAll(re);
      for (const m of matches) out.push(m[0]);
    }
    return uniq(out);
  };

  const gtmIds = extractAll(/\bGTM-[A-Z0-9]+\b/g);
  const ga4Ids = extractAll(/\bG-[A-Z0-9]+\b/g);
  const uaIds = extractAll(/\bUA-\d{4,}-\d+\b/g);
  const awIds = extractAll(/\bAW-\d+\b/g);

  const hasGtmScript = scriptSrcs.some((s) => s.includes("googletagmanager.com/gtm.js") || s.includes("/gtm.js"));
  const hasNsIframe = Array.from(document.querySelectorAll("iframe"))
    .map((i) => i.getAttribute("src") ?? "")
    .some((src) => src.includes("googletagmanager.com/ns.html") || src.includes("ns.html?id=GTM-"));

  const hasGtagJs = scriptSrcs.some((s) => s.includes("googletagmanager.com/gtag/js"));
  const hasAnalyticsJs = scriptSrcs.some((s) => s.includes("google-analytics.com/analytics.js"));

  const jsonLdScripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
  const rawPreview: string[] = [];
  const topLevel: {
    id: string;
    label: string;
    pairs: { key: string; value: string }[];
    types: string[];
  }[] = [];
  const errors: JsonLdParseError[] = [];
  const types = new Set<string>();
  let parsedCount = 0;
  let rawTotal = 0;

  const summarizeValue = (v: unknown): string => {
    if (v === null) return "null";
    if (v === undefined) return "undefined";
    if (typeof v === "string") return v.length > 300 ? `${v.slice(0, 300)}…` : v;
    if (typeof v === "number" || typeof v === "boolean") return String(v);
    if (Array.isArray(v)) return `[Array(${v.length})]`;
    if (typeof v === "object") return "[Object]";
    return String(v);
  };

  const extractTypesFromObject = (obj: Record<string, unknown>): string[] => {
    const t = obj["@type"];
    if (typeof t === "string") return [t];
    if (Array.isArray(t)) return t.filter((x): x is string => typeof x === "string");
    return [];
  };

  const orderedKeys = (obj: Record<string, unknown>): string[] => {
    const priority = ["@context", "@type", "@id", "@graph"];
    const keys = Object.keys(obj);
    keys.sort((a, b) => {
      const pa = priority.indexOf(a);
      const pb = priority.indexOf(b);
      if (pa !== -1 || pb !== -1) return (pa === -1 ? 999 : pa) - (pb === -1 ? 999 : pb);
      return a.localeCompare(b);
    });
    return keys;
  };

  const collectTypes = (node: unknown) => {
    if (!node) return;
    if (Array.isArray(node)) {
      for (const x of node) collectTypes(x);
      return;
    }
    if (typeof node !== "object") return;

    const obj = node as Record<string, unknown>;
    const t = obj["@type"];
    if (typeof t === "string") types.add(t);
    if (Array.isArray(t)) for (const x of t) if (typeof x === "string") types.add(x);

    const graph = obj["@graph"];
    if (Array.isArray(graph)) for (const x of graph) collectTypes(x);
  };

  jsonLdScripts.forEach((el, index) => {
    const raw = (el.textContent ?? "").trim();
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      parsedCount += 1;
      collectTypes(parsed);

      const addTopLevelEntry = (label: string, obj: Record<string, unknown>, idSuffix: string) => {
        if (topLevel.length >= TOP_LEVEL_LIMIT) return;
        const pairs = orderedKeys(obj).map((key) => ({ key, value: summarizeValue(obj[key]) }));
        const entryTypes = extractTypesFromObject(obj);
        topLevel.push({
          id: `${index}${idSuffix}`,
          label,
          pairs,
          types: entryTypes
        });
      };

      if (Array.isArray(parsed)) {
        parsed.forEach((item, itemIndex) => {
          if (item && typeof item === "object" && !Array.isArray(item)) {
            addTopLevelEntry(`#${index}[${itemIndex}]`, item as Record<string, unknown>, `:${itemIndex}`);
          }
        });
      } else if (parsed && typeof parsed === "object") {
        addTopLevelEntry(`#${index}`, parsed as Record<string, unknown>, "");
      }

      if (rawPreview.length < MAX_RAW_PREVIEW && rawTotal < TOTAL_RAW_MAX) {
        const capped = cap(raw, MAX_RAW_CHARS);
        const nextTotal = rawTotal + capped.length;
        if (nextTotal <= TOTAL_RAW_MAX) {
          rawPreview.push(capped);
          rawTotal = nextTotal;
        } else if (rawTotal === 0) {
          rawPreview.push(capped.slice(0, TOTAL_RAW_MAX) + "…");
          rawTotal = TOTAL_RAW_MAX;
        }
      }
    } catch (e) {
      errors.push({ index, message: e instanceof Error ? e.message : String(e) });
      if (rawPreview.length < MAX_RAW_PREVIEW && rawTotal < TOTAL_RAW_MAX) {
        const capped = cap(raw, MAX_RAW_CHARS);
        const nextTotal = rawTotal + capped.length;
        if (nextTotal <= TOTAL_RAW_MAX) {
          rawPreview.push(capped);
          rawTotal = nextTotal;
        } else if (rawTotal === 0) {
          rawPreview.push(capped.slice(0, TOTAL_RAW_MAX) + "…");
          rawTotal = TOTAL_RAW_MAX;
        }
      }
    }
  });

  const title = document.title?.trim() || null;
  const description = meta('meta[name="description"]');
  const robots = meta('meta[name="robots"]');
  const viewport = meta('meta[name="viewport"]');
  const canonical = (() => {
    const el = document.querySelector('link[rel="canonical"]');
    const href = el?.getAttribute("href")?.trim() ?? "";
    return href.length ? href : null;
  })();

  const hreflang = Array.from(document.querySelectorAll('link[rel="alternate"][hreflang]'))
    .map((el) => ({
      lang: (el.getAttribute("hreflang") ?? "").trim(),
      href: (el.getAttribute("href") ?? "").trim()
    }))
    .filter((x) => x.lang.length > 0 && x.href.length > 0)
    .slice(0, 50);

  const og: Record<string, string> = {};
  const twitter: Record<string, string> = {};
  Array.from(document.querySelectorAll("meta[property], meta[name]")).forEach((el) => {
    const property = (el.getAttribute("property") ?? "").trim();
    const name = (el.getAttribute("name") ?? "").trim();
    const content = (el.getAttribute("content") ?? "").trim();
    if (!content) return;
    if (property.startsWith("og:")) og[property] = content;
    if (name.startsWith("twitter:")) twitter[name] = content;
  });

  const requiredOg = ["og:title", "og:description", "og:image", "og:url", "og:type"];
  const missingRequiredOg = requiredOg.filter((k) => !og[k]);

  const cms = (() => {
    const evidence: string[] = [];
    const add = (s: string) => {
      if (evidence.length < 20) evidence.push(s);
    };

    const generator = meta('meta[name="generator"]') ?? "";
    const hasAnyUrl = (needle: string) => scriptSrcs.some((s) => s.includes(needle));
    const hasLinkUrl = (needle: string) =>
      Array.from(document.querySelectorAll("link[href]"))
        .map((l) => l.getAttribute("href") ?? "")
        .some((h) => h.includes(needle));

    const candidates = [
      {
        name: "WordPress",
        checks: [
          { label: 'meta generator includes "WordPress"', ok: generator.toLowerCase().includes("wordpress"), weight: 3 },
          { label: "wp-content in asset URLs", ok: hasAnyUrl("wp-content") || hasLinkUrl("wp-content"), weight: 2 },
          { label: "wp-includes in asset URLs", ok: hasAnyUrl("wp-includes") || hasLinkUrl("wp-includes"), weight: 1 }
        ]
      },
      {
        name: "Wix",
        checks: [
          { label: 'meta generator includes "Wix"', ok: generator.toLowerCase().includes("wix"), weight: 3 },
          { label: "wixstatic.com asset", ok: hasAnyUrl("wixstatic.com") || hasLinkUrl("wixstatic.com"), weight: 2 }
        ]
      },
      {
        name: "STUDIO",
        checks: [
          { label: 'meta generator includes "STUDIO"', ok: generator.toLowerCase().includes("studio"), weight: 2 },
          { label: "studio.design asset", ok: hasAnyUrl("studio.design") || hasLinkUrl("studio.design"), weight: 2 }
        ]
      },
      {
        name: "Webflow",
        checks: [
          { label: 'meta generator includes "Webflow"', ok: generator.toLowerCase().includes("webflow"), weight: 3 },
          { label: "webflow asset", ok: hasAnyUrl("webflow") || hasLinkUrl("webflow"), weight: 2 }
        ]
      },
      {
        name: "Shopify",
        checks: [
          { label: 'meta generator includes "Shopify"', ok: generator.toLowerCase().includes("shopify"), weight: 3 },
          { label: "cdn.shopify.com asset", ok: hasAnyUrl("cdn.shopify.com") || hasLinkUrl("cdn.shopify.com"), weight: 2 },
          { label: "shopifycloud asset", ok: hasAnyUrl("shopifycloud") || hasLinkUrl("shopifycloud"), weight: 1 }
        ]
      },
      {
        name: "Squarespace",
        checks: [
          { label: 'meta generator includes "Squarespace"', ok: generator.toLowerCase().includes("squarespace"), weight: 3 },
          { label: "static.squarespace.com asset", ok: hasAnyUrl("static.squarespace.com") || hasLinkUrl("static.squarespace.com"), weight: 2 }
        ]
      }
    ];

    let best: { name: string; score: number; max: number; hits: string[] } | null = null;

    for (const c of candidates) {
      let score = 0;
      let max = 0;
      const hits: string[] = [];
      for (const check of c.checks) {
        max += check.weight;
        if (check.ok) {
          score += check.weight;
          hits.push(`${c.name}: ${check.label}`);
        }
      }
      if (score > 0) {
        if (!best || score > best.score) best = { name: c.name, score, max, hits };
      }
    }

    if (!best) return { name: null, confidence: 0, evidence: [] };
    for (const h of best.hits) add(h);
    const confidence = best.max > 0 ? Math.min(1, best.score / best.max) : 0;
    return { name: best.name, confidence, evidence };
  })();

  return {
    url: location.href,
    gtm: { hasGtmScript, hasNsIframe, ids: gtmIds },
    ga: { hasGtagJs, hasAnalyticsJs, ids: { ga4: ga4Ids, ua: uaIds, aw: awIds } },
    structuredData: {
      count: jsonLdScripts.length,
      parsedCount,
      errorCount: errors.length,
      types: Array.from(types).slice(0, 50),
      errors,
      topLevel,
      rawPreview
    },
    meta: { title, description, robots, canonical, viewport, hreflang },
    ogp: { og, twitter, missingRequiredOg },
    cms
  };
}
