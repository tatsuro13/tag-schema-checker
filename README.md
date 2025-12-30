# Tag & Schema Checker

Chrome extension to quickly inspect:
- Google Tag Manager (GTM)
- Google Analytics (GA / GA4)
- Structured Data (JSON-LD)
- Meta / OGP tags
- CMS & site builder signals

## Features
- Check if tags exist and look correctly installed
- Verify signals that indicate proper runtime behavior
- Detect JSON-LD parse errors and schema types
- Estimate CMS with confidence and evidence

## Build

```bash
npm install
npm run build
```

- `dist/` が生成されます
- Chrome の `chrome://extensions` で「パッケージ化されていない拡張機能を読み込む」から `dist/` を選択してください

## Notes

- `chrome://` / Web Store など拡張スクリプトを注入できないページでは診断できません
- 判定は「動作していそうなヒント」ベースであり、厳密な動作保証ではありません
