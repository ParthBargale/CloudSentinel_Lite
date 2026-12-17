# CloudSentinel Lite React Dashboard

## Run locally

From this directory, run `npm install` and `npm run dev`. Without `config.json`, the dashboard uses its built-in demo data and simulated incidents.

To use the live dashboard API, provide a `config.json` beside `index.html`:

```json
{
  "apiUrl": "https://your-dashboard-api-url",
  "approvalUrl": "https://your-approval-api-url"
}
```

`approvalUrl` is optional. When configured, approval decisions are sent as JSON with `incident_id` and `decision` (`approve` or `reject`) to that URL. If it is omitted in live mode, the incident detail page explains that live approval is not configured.

Run `npm run build` to build the deployable dashboard. Run `npm run build:singlefile` to also create `dist/cloudsentinel-demo.html`, a standalone demo that falls back to simulated data when opened without a `config.json`.
