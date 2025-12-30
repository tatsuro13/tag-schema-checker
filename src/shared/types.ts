export type Status = "ok" | "ng" | "warning";

export type DiagnosticWarning = {
  code:
    | "UNSUPPORTED_URL"
    | "PERFORMANCE_ENTRIES_UNAVAILABLE"
    | "INJECTION_FAILED"
    | "UNKNOWN_ERROR";
  message: string;
};

export type GtmResult = {
  status: Status;
  ids: string[];
  hasGtmScript: boolean;
  hasNsIframe: boolean;
  hasDataLayer: boolean;
  dataLayerLength: number | null;
  hasGtmStart: boolean | null;
  resourceLoaded: boolean | null;
  dataLayerSample: string[];
  notes: string[];
};

export type GaResult = {
  status: Status;
  ids: { ga4: string[]; ua: string[]; aw: string[] };
  hasGtagJs: boolean;
  hasAnalyticsJs: boolean;
  hasGtagGlobal: boolean;
  hasGaGlobal: boolean;
  resourceLoaded: { gtag: boolean | null; analytics: boolean | null };
  dataLayerHints: { configIds: string[]; eventNames: string[] };
  notes: string[];
};

export type StructuredDataResult = {
  status: Status;
  count: number;
  parsedCount: number;
  errorCount: number;
  types: string[];
  errors: { index: number; message: string }[];
  topLevel: {
    id: string;
    label: string;
    pairs: { key: string; value: string }[];
    types: string[];
  }[];
  rawPreview: string[];
};

export type MetaResult = {
  status: Status;
  title: string | null;
  description: string | null;
  robots: string | null;
  canonical: string | null;
  viewport: string | null;
  hreflang: { lang: string; href: string }[];
  notes: string[];
};

export type OgpResult = {
  status: Status;
  og: Record<string, string>;
  twitter: Record<string, string>;
  missingRequiredOg: string[];
};

export type CmsResult = {
  status: Status;
  name: string | null;
  confidence: number;
  evidence: string[];
};

export type DiagnosticsReport = {
  url: string;
  tabId: number;
  checkedAt: string;
  warnings: DiagnosticWarning[];
  gtm: GtmResult;
  ga: GaResult;
  structuredData: StructuredDataResult;
  meta: MetaResult;
  ogp: OgpResult;
  cms: CmsResult;
};

export type RunDiagnosticsRequest = { type: "RUN_DIAGNOSTICS"; mode?: DiagnosticsMode };
export type RunDiagnosticsResponse =
  | { ok: true; report: DiagnosticsReport }
  | { ok: false; error: string; warnings?: DiagnosticWarning[] };

export type DiagnosticsMode = "standard" | "full";
