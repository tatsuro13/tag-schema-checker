type PageProbeOutput = {
  url: string;
  dataLayer: {
    present: boolean;
    length: number | null;
    sample: string[];
    hasGtmStart: boolean | null;
    hints: { configIds: string[]; eventNames: string[] };
  };
  globals: { gtag: boolean; ga: boolean };
  resources: {
    available: boolean;
    urls: string[];
  };
};

type PageProbeOptions = {
  sampleLimit?: number;
  maxValueChars?: number;
  maxResourceUrls?: number;
};

export function pageProbe(options?: PageProbeOptions): PageProbeOutput {
  const MAX_SAMPLE = options?.sampleLimit ?? 20;
  const MAX_VALUE_CHARS = options?.maxValueChars ?? 200;
  const MAX_RESOURCE_URLS = options?.maxResourceUrls ?? 2000;

  const maskString = (input: string): string => {
    const text = input.length > MAX_VALUE_CHARS ? `${input.slice(0, MAX_VALUE_CHARS)}…` : input;

    const email = /([a-zA-Z0-9._%+-]{2})[a-zA-Z0-9._%+-]*@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g;
    const phone = /\b(\+?\d[\d\s().-]{8,}\d)\b/g;

    return text
      .replace(email, (_m, p1, domain) => `${p1}***@${domain}`)
      .replace(phone, (m) => {
        const digits = m.replace(/\D/g, "");
        if (digits.length < 9) return m;
        return `${digits.slice(0, 2)}***${digits.slice(-2)}`;
      });
  };

  const safePreview = (value: unknown): string => {
    try {
      if (typeof value === "string") return maskString(value);
      const json = JSON.stringify(
        value,
        (_key, v) => {
          if (typeof v === "bigint") return v.toString();
          if (typeof v === "function") return "[Function]";
          return v;
        },
        0
      );
      return maskString(json);
    } catch {
      try {
        return maskString(String(value));
      } catch {
        return "[Unserializable]";
      }
    }
  };

  const extractDataLayerHints = (dataLayer: unknown): { configIds: string[]; eventNames: string[] } => {
    const configIds = new Set<string>();
    const eventNames = new Set<string>();

    if (!Array.isArray(dataLayer)) return { configIds: [], eventNames: [] };

    for (const item of dataLayer) {
      if (item && typeof item === "object") {
        const anyItem = item as Record<string, unknown>;
        const event = anyItem["event"];
        if (typeof event === "string") eventNames.add(event);

        const gtagTargets = [anyItem["send_to"], anyItem["config"], anyItem["measurement_id"]];
        for (const candidate of gtagTargets) {
          if (typeof candidate === "string") configIds.add(candidate);
          if (Array.isArray(candidate)) {
            for (const v of candidate) if (typeof v === "string") configIds.add(v);
          }
        }
      }
    }

    return {
      configIds: Array.from(configIds).slice(0, 20),
      eventNames: Array.from(eventNames).slice(0, 30)
    };
  };

  const w = window as unknown as Record<string, unknown>;
  const dl = w["dataLayer"];
  const hasDataLayer = Array.isArray(dl);
  const length = hasDataLayer ? (dl as unknown[]).length : null;
  const sample = hasDataLayer ? (dl as unknown[]).slice(0, MAX_SAMPLE).map(safePreview) : [];

  const hasGtmStart =
    hasDataLayer && (dl as unknown[]).some((x) => Boolean(x && typeof x === "object" && "gtm.start" in (x as object)));

  const hints = extractDataLayerHints(dl);

  let resourceUrls: string[] = [];
  let resourcesAvailable = true;
  try {
    const entries = performance.getEntriesByType?.("resource") ?? [];
    resourceUrls = entries
      .map((e) => (e as PerformanceResourceTiming).name)
      .filter((n): n is string => typeof n === "string" && n.length > 0)
      .slice(0, MAX_RESOURCE_URLS);
  } catch {
    resourcesAvailable = false;
  }

  return {
    url: location.href,
    dataLayer: {
      present: hasDataLayer,
      length,
      sample,
      hasGtmStart: hasDataLayer ? hasGtmStart : null,
      hints
    },
    globals: {
      gtag: typeof w["gtag"] === "function",
      ga: typeof w["ga"] === "function"
    },
    resources: {
      available: resourcesAvailable,
      urls: resourceUrls
    }
  };
}
