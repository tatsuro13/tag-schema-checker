import React, { useCallback, useState } from "react";

export const CodeBlock: React.FC<{ text: string; label?: string; maxHeight?: number }> = ({
  text,
  label,
  maxHeight = 320
}) => {
  const [copied, setCopied] = useState(false);

  const onCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    }
  }, [text]);

  return (
    <div style={{ border: "1px solid #E5E7EB", borderRadius: 12, overflow: "hidden", background: "#F8FAFC" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "6px 10px",
          borderBottom: "1px solid #E5E7EB",
          background: "#F1F5F9"
        }}
      >
        <div style={{ fontSize: 12, color: "#334155", fontWeight: 700 }}>{label ?? "JSON"}</div>
        <button
          onClick={() => void onCopy()}
          style={{
            fontSize: 12,
            padding: "4px 8px",
            borderRadius: 10,
            border: "1px solid #CBD5E1",
            background: "#fff",
            cursor: "pointer"
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre
        style={{
          margin: 0,
          padding: 10,
          maxHeight,
          overflow: "auto",
          whiteSpace: "pre",
          wordBreak: "normal",
          fontSize: 12,
          lineHeight: 1.5,
          fontFamily:
            'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
          color: "#0F172A"
        }}
      >
        {text}
      </pre>
    </div>
  );
};

