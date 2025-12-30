import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CodeBlock } from "../ui/CodeBlock";
import { BarChart3, Braces, Info, Puzzle, Share2, Tag } from "lucide-react";
import type { DiagnosticsReport, Status } from "../shared/types";

const getParam = (name: string): string | null => {
  try {
    const u = new URL(location.href);
    return u.searchParams.get(name);
  } catch {
    return null;
  }
};

const storageKey = (id: string) => `viewer:report:${id}`;

const badgeStyle = (status: Status) => {
  const base: React.CSSProperties = {
    fontSize: 12,
    padding: "3px 10px",
    borderRadius: 999,
    fontWeight: 800,
    border: "1px solid transparent",
    letterSpacing: 0.2
  };
  if (status === "ok") return { ...base, background: "#E7F8EE", color: "#146C2E", borderColor: "#BFEACD" };
  if (status === "warning") return { ...base, background: "#FFF4E5", color: "#8A4B00", borderColor: "#FFE0B2" };
  return { ...base, background: "#FDECEC", color: "#8B1E1E", borderColor: "#F7BABA" };
};

const iconColor = (status: Status) => {
  if (status === "ok") return "#16A34A";
  if (status === "warning") return "#F59E0B";
  return "#EF4444";
};

const Section: React.FC<{
  title: string;
  status: Status;
  summary: string;
  icon: React.ReactNode;
  bullets: React.ReactNode;
  details?: React.ReactNode;
}> = ({ title, status, summary, icon, bullets, details }) => {
  return (
    <section style={{ background: "#fff", borderRadius: 14, padding: 14, border: "1px solid #E6E6E6" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span
          style={{
            width: 28,
            height: 28,
            borderRadius: 10,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#F3F4F6",
            border: "1px solid #E5E7EB"
          }}
        >
          {icon}
        </span>
        <div style={{ fontWeight: 950, fontSize: 16 }}>{title}</div>
        <span style={badgeStyle(status)}>{status.toUpperCase()}</span>
      </div>
      <div style={{ marginTop: 8, color: "#111827", fontSize: 14, lineHeight: 1.55 }}>{summary}</div>
      <div style={{ marginTop: 10, fontSize: 14, color: "#111827", lineHeight: 1.55 }}>{bullets}</div>
      {details ? (
        <details style={{ marginTop: 10 }}>
          <summary style={{ cursor: "pointer", fontSize: 13, color: "#374151" }}>詳細</summary>
          <div style={{ marginTop: 10 }}>{details}</div>
        </details>
      ) : null}
    </section>
  );
};

const KVList: React.FC<{ items: Array<[string, React.ReactNode]> }> = ({ items }) => (
  <ul style={{ margin: 0, paddingLeft: 18 }}>
    {items.map(([k, v]) => (
      <li key={k}>
        <span style={{ fontWeight: 800 }}>{k}:</span> {v}
      </li>
    ))}
  </ul>
);

const yesNo = (b: boolean) => (b ? "Yes" : "No");
const valOrDash = (v: string | null | undefined) => (v && v.length ? v : "—");
const joinOrDash = (items: string[]) => (items.length ? items.join(", ") : "—");
const tri = (v: boolean | null) => (v === null ? "—" : v ? "Yes" : "No");

type JsonLdRawItem = { index: number; text: string };

export const App: React.FC = () => {
  const [report, setReport] = useState<DiagnosticsReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = useMemo(() => getParam("id"), []);
  const [jsonLdRaw, setJsonLdRaw] = useState<{ total: number | null; items: JsonLdRawItem[] }>({
    total: null,
    items: []
  });
  const [jsonLdRawLoading, setJsonLdRawLoading] = useState(false);
  const [jsonLdRawError, setJsonLdRawError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) {
      setError("Missing id");
      return;
    }
    if (!chrome?.storage?.session) {
      setError("chrome.storage.session is not available in this environment.");
      return;
    }
    const key = storageKey(id);
    const obj = await chrome.storage.session.get(key);
    const item = obj[key] as { report: DiagnosticsReport } | undefined;
    if (!item?.report) {
      setError("Report not found (expired). Please re-run diagnostics and open viewer again.");
      return;
    }
    setReport(item.report);
    setError(null);
  }, [id]);

  const clear = useCallback(async () => {
    if (!id || !chrome?.storage?.session) return;
    await chrome.storage.session.remove(storageKey(id));
  }, [id]);

  const fetchJsonLdRawBatch = useCallback(
    async (start: number, limit: number, withLoading = true) => {
      if (!report) return;
      setJsonLdRawError(null);
      if (withLoading) setJsonLdRawLoading(true);
      try {
        const resp = await new Promise<{ ok: boolean; data?: { total: number; items: JsonLdRawItem[] }; error?: string }>(
          (resolve) => {
            chrome.runtime.sendMessage({ type: "FETCH_JSONLD_RAW", tabId: report.tabId, start, limit }, (r) => resolve(r));
          }
        );
        if (!resp.ok || !resp.data) throw new Error(resp.error ?? "Failed to fetch raw JSON-LD");

        setJsonLdRaw((prev) => {
          const merged = new Map<number, string>();
          for (const it of prev.items) merged.set(it.index, it.text);
          for (const it of resp.data!.items) merged.set(it.index, it.text);
          const items = Array.from(merged.entries())
            .sort((a, b) => a[0] - b[0])
            .map(([index, text]) => ({ index, text }));
          return { total: resp.data!.total, items };
        });
        return { total: resp.data.total, received: resp.data.items.length };
      } catch (e) {
        setJsonLdRawError(e instanceof Error ? e.message : String(e));
        return null;
      } finally {
        if (withLoading) setJsonLdRawLoading(false);
      }
    },
    [report]
  );

  const loadJsonLdRawMore = useCallback(
    async (step = 10) => {
      setJsonLdRawLoading(true);
      const nextStart = jsonLdRaw.items.length;
      await fetchJsonLdRawBatch(nextStart, step, false);
      setJsonLdRawLoading(false);
    },
    [fetchJsonLdRawBatch, jsonLdRaw.items.length]
  );

  const loadJsonLdRawAll = useCallback(async () => {
    if (!report) return;
    setJsonLdRawError(null);
    setJsonLdRawLoading(true);
    try {
      const BATCH = 20;
      let start = jsonLdRaw.items.length;

      // start fresh to ensure we can reach "all"
      if (start === 0) setJsonLdRaw({ total: null, items: [] });

      while (true) {
        const res = await fetchJsonLdRawBatch(start, BATCH, false);
        if (!res) break;
        start += res.received;
        if (start >= res.total) break;
        if (res.received === 0) break;
        await new Promise((r) => setTimeout(r, 0)); // yield
      }
    } catch (e) {
      setJsonLdRawError(e instanceof Error ? e.message : String(e));
    } finally {
      setJsonLdRawLoading(false);
    }
  }, [fetchJsonLdRawBatch, jsonLdRaw.items.length, jsonLdRaw.total, report]);

  const clearJsonLdRaw = useCallback(() => {
    setJsonLdRaw({ total: null, items: [] });
    setJsonLdRawError(null);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setJsonLdRaw({ total: null, items: [] });
    setJsonLdRawError(null);
    setJsonLdRawLoading(false);
  }, [report?.tabId, report?.checkedAt]);

  const title = report ? `${report.url} (${new Date(report.checkedAt).toLocaleString()})` : "Viewer";

  useEffect(() => {
    document.title = `Tag & Schema Checker - ${title}`;
  }, [title]);

  const sections = useMemo(() => {
    if (!report) return null;

    const gtmSummary =
      report.gtm.status === "ok"
        ? "GTM が検出され、dataLayer / resource などのヒントから動作していそうです。"
        : report.gtm.status === "warning"
          ? "GTM は検出されましたが、動作ヒントが弱い/一部不足しています（入っているが動作は不明）。"
          : "GTM は検出できませんでした。";

    const gaSummary =
      report.ga.status === "ok"
        ? "GA/GA4 が検出され、globals / resource などのヒントから動作していそうです。"
        : report.ga.status === "warning"
          ? "GA/GA4 は検出されましたが、動作ヒントが弱い/一部不足しています。"
          : "GA/GA4 は検出できませんでした。";

    const jsonLdSummary =
      report.structuredData.status === "ok"
        ? `JSON-LD が ${report.structuredData.count} 件検出され、すべてパースできました。`
        : report.structuredData.status === "warning"
          ? `JSON-LD が ${report.structuredData.count} 件検出されましたが、パースエラーがあります（${report.structuredData.errorCount} 件）。`
          : "JSON-LD（構造化データ）は検出できませんでした。";

    const metaSummary =
      report.meta.status === "ok"
        ? "基本的な SEO メタ（title/description など）が揃っています。"
        : "SEO メタに不足の可能性があります（title/description/canonical など）。";

    const ogpSummary =
      report.ogp.status === "ok"
        ? "OGP 必須タグが揃っています。"
        : report.ogp.status === "warning"
          ? `OGP 必須タグに不足があります（不足: ${joinOrDash(report.ogp.missingRequiredOg)}）。`
          : "OGP タグがほとんど検出できませんでした。";

    const cmsSummary =
      report.cms.name
        ? `CMS/ビルダーは「${report.cms.name}」の可能性が高いです（confidence ${(report.cms.confidence * 100).toFixed(0)}%）。`
        : "CMS/ビルダーは特定できませんでした（推定は断定ではありません）。";

    return {
      gtmSummary,
      gaSummary,
      jsonLdSummary,
      metaSummary,
      ogpSummary,
      cmsSummary
    };
  }, [report]);

  return (
    <div
      style={{
        padding: 16,
        fontFamily:
          'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial',
        background: "#F7F7F8",
        minHeight: "100vh",
        fontSize: 14
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
        <div>
          <div style={{ fontWeight: 900, fontSize: 18 }}>Tag & Schema Checker - Viewer</div>
          {report ? (
            <div style={{ marginTop: 6, color: "#444", fontSize: 13 }}>
              <div>{report.url}</div>
              <div>Checked: {new Date(report.checkedAt).toLocaleString()}</div>
            </div>
          ) : null}
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={() => void load()}
            style={{
              fontSize: 13,
              padding: "8px 10px",
              borderRadius: 10,
              border: "1px solid #E0E0E0",
              background: "#fff",
              cursor: "pointer"
            }}
          >
            再読み込み
          </button>
          <button
            onClick={() => void clear()}
            style={{
              fontSize: 13,
              padding: "8px 10px",
              borderRadius: 10,
              border: "1px solid #E0E0E0",
              background: "#fff",
              cursor: "pointer"
            }}
            title="このタブ用に保持している結果を破棄します"
          >
            破棄
          </button>
        </div>
      </div>

      {error ? (
        <div
          style={{
            marginTop: 12,
            background: "#fff",
            borderRadius: 12,
            padding: 12,
            border: "1px solid #F7BABA",
            color: "#8B1E1E"
          }}
        >
          {error}
        </div>
      ) : null}

      {report ? (
        <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "1fr", gap: 12 }}>
          {report.warnings.length ? (
            <section
              style={{
                border: "1px solid #FFE0B2",
                background: "#FFF9F0",
                borderRadius: 14,
                padding: 12
              }}
            >
              <div style={{ fontWeight: 950, fontSize: 16, color: "#8A4B00" }}>Warnings</div>
              <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 14, color: "#5A3A00", lineHeight: 1.55 }}>
                {report.warnings.map((w, i) => (
                  <li key={`${w.code}-${i}`}>{w.message}</li>
                ))}
              </ul>
            </section>
          ) : null}

          <Section
            title="Google Tag Manager (GTM)"
            status={report.gtm.status}
            summary={sections?.gtmSummary ?? ""}
            icon={<Tag size={16} color={iconColor(report.gtm.status)} />}
            bullets={
              <KVList
                items={[
                  ["IDs", joinOrDash(report.gtm.ids)],
                  ["gtm.js script", yesNo(report.gtm.hasGtmScript)],
                  ["ns.html iframe", yesNo(report.gtm.hasNsIframe)],
                  ["window.dataLayer", report.gtm.hasDataLayer ? `Yes (${report.gtm.dataLayerLength ?? "—"} items)` : "No"],
                  ["gtm.start", tri(report.gtm.hasGtmStart)],
                  ["resourceLoaded(gtm.js)", tri(report.gtm.resourceLoaded)]
                ]}
              />
            }
            details={
              <>
                {report.gtm.notes.length ? (
                  <div style={{ marginBottom: 10, color: "#374151" }}>notes: {report.gtm.notes.join(" / ")}</div>
                ) : null}
                {report.gtm.dataLayerSample.length ? (
                  <CodeBlock label="dataLayer (masked preview)" text={report.gtm.dataLayerSample.join("\n")} maxHeight={360} />
                ) : (
                  <div style={{ color: "#6B7280" }}>dataLayer preview: —</div>
                )}
              </>
            }
          />

          <Section
            title="Google Analytics (GA / GA4)"
            status={report.ga.status}
            summary={sections?.gaSummary ?? ""}
            icon={<BarChart3 size={16} color={iconColor(report.ga.status)} />}
            bullets={
              <KVList
                items={[
                  ["GA4 IDs", joinOrDash(report.ga.ids.ga4)],
                  ["UA IDs", joinOrDash(report.ga.ids.ua)],
                  ["AW IDs", joinOrDash(report.ga.ids.aw)],
                  ["gtag.js script", yesNo(report.ga.hasGtagJs)],
                  ["analytics.js script", yesNo(report.ga.hasAnalyticsJs)],
                  ["window.gtag", yesNo(report.ga.hasGtagGlobal)],
                  ["window.ga", yesNo(report.ga.hasGaGlobal)],
                  ["resourceLoaded(gtag/js)", tri(report.ga.resourceLoaded.gtag)],
                  ["resourceLoaded(analytics.js)", tri(report.ga.resourceLoaded.analytics)]
                ]}
              />
            }
            details={
              <>
                <div style={{ color: "#374151", fontSize: 14, lineHeight: 1.55 }}>
                  <div>
                    dataLayer config hints: <span style={{ fontWeight: 800 }}>{joinOrDash(report.ga.dataLayerHints.configIds)}</span>
                  </div>
                  <div>
                    dataLayer event hints: <span style={{ fontWeight: 800 }}>{joinOrDash(report.ga.dataLayerHints.eventNames)}</span>
                  </div>
                  {report.ga.notes.length ? <div>notes: {report.ga.notes.join(" / ")}</div> : null}
                </div>
              </>
            }
          />

          <Section
            title="Structured Data (JSON-LD)"
            status={report.structuredData.status}
            summary={sections?.jsonLdSummary ?? ""}
            icon={<Braces size={16} color={iconColor(report.structuredData.status)} />}
            bullets={
              <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 10 }}>
                <div style={{ border: "1px solid #E5E7EB", borderRadius: 12, padding: 10 }}>
                  <KVList
                    items={[
                      ["Detected scripts", report.structuredData.count],
                      ["Top-level entries", report.structuredData.topLevel.length],
                      ["Parsed OK", report.structuredData.parsedCount],
                      ["Parse errors", report.structuredData.errorCount],
                      ["@type", joinOrDash(report.structuredData.types)]
                    ]}
                  />
                </div>

                {report.structuredData.topLevel.length ? (
                  <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: 10 }}>
                    {report.structuredData.topLevel.map((entry) => (
                      <details key={entry.id} style={{ border: "1px solid #E5E7EB", borderRadius: 12, padding: 10 }}>
                        <summary style={{ cursor: "pointer", fontWeight: 900 }}>
                          {entry.label}
                          {entry.types.length ? (
                            <span style={{ marginLeft: 8, color: "#374151", fontWeight: 700 }}>
                              @type: {entry.types.join(", ")}
                            </span>
                          ) : null}
                        </summary>
                        <div style={{ marginTop: 10 }}>
                          <KVList items={entry.pairs.map((p) => [p.key, p.value])} />
                        </div>
                      </details>
                    ))}
                  </div>
                ) : (
                  <div style={{ color: "#6B7280" }}>No parsed JSON-LD entries.</div>
                )}
              </div>
            }
            details={
              <>
                {report.structuredData.errors.length ? (
                  <div style={{ marginBottom: 10 }}>
                    <div style={{ fontWeight: 900, marginBottom: 6 }}>Parse errors (top 10)</div>
                    <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.55 }}>
                      {report.structuredData.errors.slice(0, 10).map((e) => (
                        <li key={e.index}>
                          #{e.index}: {e.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <div style={{ border: "1px solid #E5E7EB", borderRadius: 12, padding: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <div style={{ fontWeight: 900 }}>Raw JSON-LD（全て取得）</div>
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <div style={{ fontSize: 13, color: "#374151" }}>
                        loaded: {jsonLdRaw.items.length}
                        {jsonLdRaw.total !== null ? ` / ${jsonLdRaw.total}` : ""}
                      </div>
                      <button
                        onClick={() => void loadJsonLdRawMore(10)}
                        disabled={jsonLdRawLoading}
                        style={{
                          fontSize: 13,
                          padding: "6px 10px",
                          borderRadius: 10,
                          border: "1px solid #E0E0E0",
                          background: jsonLdRawLoading ? "#F0F0F0" : "#fff",
                          cursor: jsonLdRawLoading ? "not-allowed" : "pointer"
                        }}
                      >
                        追加で読み込み
                      </button>
                      <button
                        onClick={() => void loadJsonLdRawAll()}
                        disabled={jsonLdRawLoading}
                        style={{
                          fontSize: 13,
                          padding: "6px 10px",
                          borderRadius: 10,
                          border: "1px solid #E0E0E0",
                          background: jsonLdRawLoading ? "#F0F0F0" : "#fff",
                          cursor: jsonLdRawLoading ? "not-allowed" : "pointer"
                        }}
                        title="対象ページからJSON-LDを全て取得します（重い場合があります）"
                      >
                        全て読み込み
                      </button>
                      <button
                        onClick={() => clearJsonLdRaw()}
                        disabled={jsonLdRawLoading}
                        style={{
                          fontSize: 13,
                          padding: "6px 10px",
                          borderRadius: 10,
                          border: "1px solid #E0E0E0",
                          background: "#fff",
                          cursor: jsonLdRawLoading ? "not-allowed" : "pointer"
                        }}
                      >
                        クリア
                      </button>
                    </div>
                  </div>

                  {jsonLdRawError ? (
                    <div style={{ marginTop: 10, color: "#8B1E1E" }}>
                      raw 取得に失敗しました: {jsonLdRawError}
                      {report.structuredData.rawPreview.length ? (
                        <div style={{ marginTop: 8 }}>
                          <CodeBlock label="raw JSON-LD (stored preview)" text={report.structuredData.rawPreview.join("\n\n---\n\n")} maxHeight={520} />
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {jsonLdRaw.items.length ? (
                    <div style={{ marginTop: 10, display: "grid", gridTemplateColumns: "1fr", gap: 10 }}>
                      {jsonLdRaw.items.map((it) => (
                        <details key={it.index} style={{ border: "1px solid #E5E7EB", borderRadius: 12, padding: 10 }}>
                          <summary style={{ cursor: "pointer", fontWeight: 900 }}>script #{it.index}</summary>
                          <div style={{ marginTop: 10 }}>
                            <CodeBlock label={`application/ld+json #${it.index}`} text={it.text} maxHeight={720} />
                          </div>
                        </details>
                      ))}
                    </div>
                  ) : (
                    <div style={{ marginTop: 10, color: "#6B7280" }}>
                      ボタンを押すと対象ページから raw JSON-LD を取得して表示します（保存されているプレビューではありません）。
                    </div>
                  )}
                </div>
              </>
            }
          />

          <Section
            title="Meta (SEO)"
            status={report.meta.status}
            summary={sections?.metaSummary ?? ""}
            icon={<Info size={16} color={iconColor(report.meta.status)} />}
            bullets={
              <KVList
                items={[
                  ["title", valOrDash(report.meta.title)],
                  ["description", valOrDash(report.meta.description)],
                  ["robots", valOrDash(report.meta.robots)],
                  ["canonical", valOrDash(report.meta.canonical)],
                  ["viewport", valOrDash(report.meta.viewport)],
                  ["hreflang", report.meta.hreflang.length ? `${report.meta.hreflang.length} entries` : "—"]
                ]}
              />
            }
            details={
              report.meta.hreflang.length ? (
                <div style={{ color: "#374151" }}>
                  <div style={{ fontWeight: 900, marginBottom: 6 }}>hreflang (top 20)</div>
                  <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.55 }}>
                    {report.meta.hreflang.slice(0, 20).map((h, i) => (
                      <li key={`${h.lang}-${h.href}-${i}`}>
                        {h.lang}: {h.href}
                      </li>
                    ))}
                  </ul>
                  {report.meta.notes.length ? <div style={{ marginTop: 10 }}>notes: {report.meta.notes.join(" / ")}</div> : null}
                </div>
              ) : report.meta.notes.length ? (
                <div style={{ color: "#374151" }}>notes: {report.meta.notes.join(" / ")}</div>
              ) : null
            }
          />

          <Section
            title="OGP / SNS"
            status={report.ogp.status}
            summary={sections?.ogpSummary ?? ""}
            icon={<Share2 size={16} color={iconColor(report.ogp.status)} />}
            bullets={
              <KVList
                items={[
                  ["missing required OG", joinOrDash(report.ogp.missingRequiredOg)],
                  ["og:title", valOrDash(report.ogp.og["og:title"])],
                  ["og:description", valOrDash(report.ogp.og["og:description"])],
                  ["og:image", valOrDash(report.ogp.og["og:image"])],
                  ["og:url", valOrDash(report.ogp.og["og:url"])],
                  ["og:type", valOrDash(report.ogp.og["og:type"])],
                  ["twitter:card", valOrDash(report.ogp.twitter["twitter:card"])]
                ]}
              />
            }
            details={
              <CodeBlock text={JSON.stringify({ og: report.ogp.og, twitter: report.ogp.twitter }, null, 2)} label="ogp.json" maxHeight={520} />
            }
          />

          <Section
            title="CMS / Site Builder"
            status={report.cms.status}
            summary={sections?.cmsSummary ?? ""}
            icon={<Puzzle size={16} color={iconColor(report.cms.status)} />}
            bullets={
              <KVList
                items={[
                  ["name", report.cms.name ?? "—"],
                  ["confidence", `${(report.cms.confidence * 100).toFixed(0)}%`],
                  ["evidence count", report.cms.evidence.length]
                ]}
              />
            }
            details={
              report.cms.evidence.length ? (
                <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.55 }}>
                  {report.cms.evidence.map((e, i) => (
                    <li key={`${e}-${i}`}>{e}</li>
                  ))}
                </ul>
              ) : (
                <div style={{ color: "#6B7280" }}>evidence: —</div>
              )
            }
          />

          <details style={{ marginTop: 4 }}>
            <summary style={{ cursor: "pointer", fontSize: 13, color: "#374151" }}>Full Report JSON（必要なときだけ）</summary>
            <div style={{ marginTop: 10 }}>
              <CodeBlock text={JSON.stringify(report, null, 2)} label="report.json" maxHeight={720} />
            </div>
          </details>
        </div>
      ) : null}
    </div>
  );
};
