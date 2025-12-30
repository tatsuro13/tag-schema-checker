import { contentProbe } from "./contentProbe";
import { jsonLdRawProbe } from "./jsonLdRawProbe";
import { pageProbe } from "./pageProbe";
import type {
  CmsResult,
  DiagnosticsReport,
  DiagnosticsMode,
  DiagnosticWarning,
  GaResult,
  GtmResult,
  MetaResult,
  OgpResult,
  RunDiagnosticsRequest,
  RunDiagnosticsResponse,
  StructuredDataResult
} from "./shared/types";

const isInjectableUrl = (url: string): boolean => {
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
};

const findResourceLoaded = (urls: string[], needle: string): boolean => urls.some((u) => u.includes(needle));

chrome.runtime.onMessage.addListener((msg: unknown, _sender, sendResponse) => {
  const request = msg as Partial<RunDiagnosticsRequest> & { type?: string };
  if (request?.type !== "RUN_DIAGNOSTICS" && request?.type !== "FETCH_JSONLD_RAW") return;

  if (request.type === "FETCH_JSONLD_RAW") {
    (async () => {
      const tabId = (msg as { tabId?: number }).tabId;
      const start = (msg as { start?: number }).start ?? 0;
      const limit = (msg as { limit?: number }).limit ?? 10;
      if (!tabId) return { ok: false, error: "tabId is required" };

      try {
        const res = await chrome.scripting.executeScript({
          target: { tabId },
          world: "ISOLATED",
          func: jsonLdRawProbe,
          args: [start, limit]
        });
        const data = res?.[0]?.result;
        if (!data) return { ok: false, error: "No result" };
        return { ok: true, data };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : String(e) };
      }
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: String(e) }));

    return true;
  }

  (async (): Promise<RunDiagnosticsResponse> => {
    const warnings: DiagnosticWarning[] = [];
    const mode: DiagnosticsMode = request.mode ?? "standard";

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = tab?.url ?? "";

    if (!url || !isInjectableUrl(url)) {
      warnings.push({
        code: "UNSUPPORTED_URL",
        message: "このページでは拡張スクリプトを注入できません（http/https のページで試してください）"
      });
      return { ok: false, error: "Unsupported page", warnings };
    }

    if (!tab.id) return { ok: false, error: "Active tab not found" };

    try {
      const contentOptions =
        mode === "full"
          ? {
              jsonLdPreviewLimit: 9999,
              jsonLdPreviewMaxChars: null,
              jsonLdTotalMaxChars: 6_000_000,
              jsonLdTopLevelLimit: 5000,
              inlineScriptLimit: 200
            }
          : { jsonLdPreviewLimit: 10, jsonLdPreviewMaxChars: 400, inlineScriptLimit: 30 };

      const pageOptions =
        mode === "full"
          ? { sampleLimit: 200, maxValueChars: 2000, maxResourceUrls: 5000 }
          : { sampleLimit: 20, maxValueChars: 200, maxResourceUrls: 2000 };

      const [contentRes, pageRes] = await Promise.all([
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: "ISOLATED",
          func: contentProbe,
          args: [contentOptions]
        }),
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          world: "MAIN",
          func: pageProbe,
          args: [pageOptions]
        })
      ]);

      const content = contentRes?.[0]?.result;
      const page = pageRes?.[0]?.result;

      if (!content || !page) {
        warnings.push({ code: "INJECTION_FAILED", message: "診断スクリプトの実行に失敗しました" });
        return { ok: false, error: "Injection failed", warnings };
      }

      if (!page.resources.available) {
        warnings.push({
          code: "PERFORMANCE_ENTRIES_UNAVAILABLE",
          message: "resource timing が取得できないため、一部のロード判定は不確実です"
        });
      }

      const gtm: GtmResult = (() => {
        const ids = Array.from(new Set([...content.gtm.ids]));
        const hasGtmScript = content.gtm.hasGtmScript;
        const hasNsIframe = content.gtm.hasNsIframe;
        const hasDataLayer = page.dataLayer.present;
        const dataLayerLength = page.dataLayer.length;
        const hasGtmStart = page.dataLayer.hasGtmStart;
        const resourceLoaded = page.resources.available
          ? findResourceLoaded(page.resources.urls, "googletagmanager.com/gtm.js")
          : null;

        const notes: string[] = [];
        const strongHints = [hasDataLayer, Boolean(hasGtmStart), Boolean(resourceLoaded)].filter(Boolean).length;
        const present = hasGtmScript || hasNsIframe || ids.length > 0;

        let status: "ok" | "ng" | "warning" = "ng";
        if (present && strongHints >= 2) status = "ok";
        else if (present) status = "warning";

        if (!page.resources.available) notes.push("resource 判定なし（環境制約）");
        return {
          status,
          ids,
          hasGtmScript,
          hasNsIframe,
          hasDataLayer,
          dataLayerLength,
          hasGtmStart,
          resourceLoaded,
          dataLayerSample: page.dataLayer.sample,
          notes
        };
      })();

      const ga: GaResult = (() => {
        const ids = {
          ga4: Array.from(new Set(content.ga.ids.ga4)),
          ua: Array.from(new Set(content.ga.ids.ua)),
          aw: Array.from(new Set(content.ga.ids.aw))
        };
        const hasGtagJs = content.ga.hasGtagJs;
        const hasAnalyticsJs = content.ga.hasAnalyticsJs;
        const hasGtagGlobal = page.globals.gtag;
        const hasGaGlobal = page.globals.ga;

        const resourceLoaded = {
          gtag: page.resources.available ? findResourceLoaded(page.resources.urls, "googletagmanager.com/gtag/js") : null,
          analytics: page.resources.available ? findResourceLoaded(page.resources.urls, "google-analytics.com/analytics.js") : null
        };

        const present = hasGtagJs || hasAnalyticsJs || ids.ga4.length + ids.ua.length + ids.aw.length > 0;
        const strongHints = [hasGtagGlobal, hasGaGlobal, Boolean(resourceLoaded.gtag), Boolean(resourceLoaded.analytics)]
          .filter(Boolean)
          .length;

        let status: "ok" | "ng" | "warning" = "ng";
        if (present && strongHints >= 1) status = "ok";
        else if (present) status = "warning";

        const notes: string[] = [];
        if (!page.resources.available) notes.push("resource 判定なし（環境制約）");
        return {
          status,
          ids,
          hasGtagJs,
          hasAnalyticsJs,
          hasGtagGlobal,
          hasGaGlobal,
          resourceLoaded,
          dataLayerHints: page.dataLayer.hints,
          notes
        };
      })();

      const structuredData: StructuredDataResult = (() => {
        const hasAny = content.structuredData.count > 0;
        const hasErrors = content.structuredData.errorCount > 0;
        const status: "ok" | "ng" | "warning" = hasAny ? (hasErrors ? "warning" : "ok") : "ng";
        return { ...content.structuredData, status };
      })();

      const meta: MetaResult = (() => {
        const notes: string[] = [];
        const missing: string[] = [];
        if (!content.meta.title) missing.push("title");
        if (!content.meta.description) missing.push("description");
        if (!content.meta.canonical) missing.push("canonical");
        if (missing.length) notes.push(`不足: ${missing.join(", ")}`);

        const status: "ok" | "ng" | "warning" = content.meta.title && content.meta.description ? "ok" : "warning";
        return { ...content.meta, status, notes };
      })();

      const ogp: OgpResult = (() => {
        const status: "ok" | "ng" | "warning" =
          content.ogp.missingRequiredOg.length === 0 ? "ok" : content.ogp.og["og:title"] ? "warning" : "ng";
        return { ...content.ogp, status };
      })();

      const cms: CmsResult = (() => {
        const status: "ok" | "ng" | "warning" = content.cms.name ? "ok" : "warning";
        return { ...content.cms, status };
      })();

      const report: DiagnosticsReport = {
        url,
        tabId: tab.id,
        checkedAt: new Date().toISOString(),
        warnings,
        gtm,
        ga,
        structuredData,
        meta,
        ogp,
        cms
      };

      return { ok: true, report };
    } catch (e) {
      warnings.push({ code: "UNKNOWN_ERROR", message: e instanceof Error ? e.message : String(e) });
      return { ok: false, error: "Unexpected error", warnings };
    }
  })()
    .then(sendResponse)
    .catch((e) => sendResponse({ ok: false, error: String(e) } satisfies RunDiagnosticsResponse));

  return true;
});
