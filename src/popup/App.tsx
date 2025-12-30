import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, BarChart3, Braces, Info, Puzzle, Share2, Tag } from "lucide-react";
import type { DiagnosticsReport, RunDiagnosticsRequest, RunDiagnosticsResponse, Status } from "./types";

const badgeStyle = (status: Status) => {
  const base: React.CSSProperties = {
    fontSize: 11,
    padding: "2px 8px",
    borderRadius: 999,
    fontWeight: 800,
    border: "1px solid transparent",
    lineHeight: 1.2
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

const Tile: React.FC<{
  title: string;
  status: Status;
  icon: React.ReactNode;
  summary: string;
}> = ({ title, status, icon, summary }) => {
  return (
    <div
      style={{
        padding: "8px 10px",
        background: "#fff",
        border: "1px solid #E6E6E6",
        borderRadius: 12,
        minWidth: 0
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{icon}</span>
          <div style={{ fontWeight: 900, fontSize: 12, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {title}
          </div>
        </div>
        <span style={badgeStyle(status)}>{status.toUpperCase()}</span>
      </div>
      <div
        style={{
          marginTop: 6,
          fontSize: 11,
          color: "#374151",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
        title={summary}
      >
        {summary}
      </div>
    </div>
  );
};

const sendRunDiagnostics = (mode: "standard" | "full"): Promise<RunDiagnosticsResponse> =>
  new Promise((resolve) => {
    if (!("chrome" in globalThis) || !chrome?.runtime?.sendMessage) {
      resolve({ ok: false, error: "This popup must run inside the Chrome extension context." });
      return;
    }
    const req: RunDiagnosticsRequest = { type: "RUN_DIAGNOSTICS", mode };
    chrome.runtime.sendMessage(req, (resp) => resolve(resp as RunDiagnosticsResponse));
  });

export const App: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<DiagnosticsReport | null>(null);
  const [viewerError, setViewerError] = useState<string | null>(null);

  const run = useCallback(async () => {
    setLoading(true);
    setError(null);
    const resp = await sendRunDiagnostics("standard");
    if (resp.ok) {
      setReport(resp.report);
      setLoading(false);
      return;
    }
    setReport(null);
    setError(resp.error);
    setLoading(false);
  }, []);

  useEffect(() => {
    void run();
  }, [run]);

  const header = useMemo(() => {
    if (!report) return null;
    const dt = new Date(report.checkedAt);
    let host = report.url;
    try {
      host = new URL(report.url).host;
    } catch {
      // keep original
    }
    const checkedAt = dt.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
    return { host, checkedAt, warnings: report.warnings.length };
  }, [report]);

  const overallStatus = useMemo<Status | null>(() => {
    if (!report) return null;
    const statuses: Status[] = [
      report.gtm.status,
      report.ga.status,
      report.structuredData.status,
      report.meta.status,
      report.ogp.status,
      report.cms.status
    ];
    if (statuses.includes("ng")) return "ng";
    if (statuses.includes("warning")) return "warning";
    return "ok";
  }, [report]);

  const summaryRows = useMemo(() => {
    if (!report) return null;
    return [
      {
        key: "gtm",
        title: "GTM",
        status: report.gtm.status,
        icon: <Tag size={16} color={iconColor(report.gtm.status)} />,
        summary: `IDs: ${report.gtm.ids.length} / dataLayer: ${report.gtm.dataLayerLength ?? "—"}`
      },
      {
        key: "ga",
        title: "GA / GA4",
        status: report.ga.status,
        icon: <BarChart3 size={16} color={iconColor(report.ga.status)} />,
        summary: `GA4: ${report.ga.ids.ga4.length}, UA: ${report.ga.ids.ua.length}, AW: ${report.ga.ids.aw.length}`
      },
      {
        key: "jsonld",
        title: "JSON-LD",
        status: report.structuredData.status,
        icon: <Braces size={16} color={iconColor(report.structuredData.status)} />,
        summary: `scripts: ${report.structuredData.count}, errors: ${report.structuredData.errorCount}`
      },
      {
        key: "meta",
        title: "Meta",
        status: report.meta.status,
        icon: <Info size={16} color={iconColor(report.meta.status)} />,
        summary: `title: ${report.meta.title ? "Yes" : "No"}, desc: ${report.meta.description ? "Yes" : "No"}`
      },
      {
        key: "ogp",
        title: "OGP",
        status: report.ogp.status,
        icon: <Share2 size={16} color={iconColor(report.ogp.status)} />,
        summary: `missing required: ${report.ogp.missingRequiredOg.length}`
      },
      {
        key: "cms",
        title: "CMS",
        status: report.cms.status,
        icon: <Puzzle size={16} color={iconColor(report.cms.status)} />,
        summary: report.cms.name ? `${report.cms.name} (${(report.cms.confidence * 100).toFixed(0)}%)` : "—"
      }
    ];
  }, [report]);

  const openViewer = useCallback(async () => {
    if (!report) return;
    setViewerError(null);
    if (!chrome?.storage?.session) {
      setViewerError("chrome.storage.session が利用できないため、別タブ表示できません。");
      return;
    }

    let reportForViewer = report;
    try {
      const resp = await sendRunDiagnostics("full");
      if (resp.ok) reportForViewer = resp.report;
    } catch {
      // keep standard report
    }

    const id =
      "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
    const key = `viewer:report:${id}`;
    await chrome.storage.session.set({ [key]: { report: reportForViewer } });
    const url = chrome.runtime.getURL(`viewer/index.html?id=${encodeURIComponent(id)}`);
    await chrome.tabs.create({ url });
  }, [report]);

  return (
    <div
      style={{
        height: "100%",
        boxSizing: "border-box",
        padding: 10,
        display: "flex",
        flexDirection: "column",
        gap: 6,
        fontFamily:
          'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial',
        background: "#F7F7F8"
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <div style={{ fontWeight: 900, letterSpacing: 0.2, fontSize: 13 }}>Tag & Schema Checker</div>
          {overallStatus ? <span style={badgeStyle(overallStatus)}>{overallStatus.toUpperCase()}</span> : null}
          {header?.warnings ? (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                fontSize: 11,
                padding: "2px 8px",
                borderRadius: 999,
                border: "1px solid #FFE0B2",
                background: "#FFF9F0",
                color: "#8A4B00",
                fontWeight: 800
              }}
              title="Warnings"
            >
              <AlertTriangle size={12} />
              {header.warnings}
            </span>
          ) : null}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={() => void openViewer()}
            disabled={loading || !report}
            style={{
              fontSize: 12,
              padding: "6px 8px",
              borderRadius: 10,
              border: "1px solid #E0E0E0",
              background: loading || !report ? "#F0F0F0" : "#fff",
              cursor: loading || !report ? "not-allowed" : "pointer"
            }}
            title={!report ? "診断結果が表示された後に使用できます" : "診断結果を別タブで表示します"}
          >
            別タブ
          </button>
          <button
            onClick={() => void run()}
            disabled={loading}
            style={{
              fontSize: 12,
              padding: "6px 8px",
              borderRadius: 10,
              border: "1px solid #E0E0E0",
              background: loading ? "#F0F0F0" : "#fff",
              cursor: loading ? "not-allowed" : "pointer"
            }}
          >
            再チェック
          </button>
        </div>
      </div>

      {header ? (
        <div style={{ fontSize: 10.5, color: "#444", display: "flex", justifyContent: "space-between", gap: 8 }}>
          <div style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{header.host}</div>
          <div style={{ flex: "0 0 auto" }}>{header.checkedAt}</div>
        </div>
      ) : null}

      {loading ? <div style={{ fontSize: 12, color: "#444" }}>診断中…</div> : null}

      {!loading && error ? (
        <div style={{ fontSize: 12, color: "#8B1E1E", background: "#fff", padding: 10, borderRadius: 12 }}>
          エラー: {error}
        </div>
      ) : null}

      {!loading && viewerError ? (
        <div style={{ fontSize: 12, color: "#8B1E1E", background: "#fff", padding: 10, borderRadius: 12 }}>
          {viewerError}
        </div>
      ) : null}

      {report && summaryRows ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          {summaryRows.map((r) => (
            <Tile key={r.key} title={r.title} status={r.status} icon={r.icon} summary={r.summary} />
          ))}
        </div>
      ) : null}

      <div style={{ marginTop: "auto", fontSize: 10.5, color: "#6B7280" }}>詳細は「別タブ」へ</div>
    </div>
  );
};
