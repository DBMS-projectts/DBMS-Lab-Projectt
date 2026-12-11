import { readFile, writeFile } from "node:fs/promises";

const raw = process.env.LIMS_API_BASE?.trim();
if (!raw) throw new Error("LIMS_API_BASE is required (example: https://your-api.onrender.com/api)");
const apiUrl = new URL(raw);
if (apiUrl.protocol !== "https:") throw new Error("Production LIMS_API_BASE must use HTTPS");
if (!apiUrl.pathname.replace(/\/$/, "").endsWith("/api")) throw new Error("LIMS_API_BASE must end with /api");
apiUrl.hash = "";
apiUrl.search = "";
const apiBase = apiUrl.toString().replace(/\/$/, "");

await writeFile(
  new URL("../js/runtime-config.js", import.meta.url),
  `window.LIMS_API_BASE = ${JSON.stringify(apiBase)};\n`,
  "utf8"
);

// Keep CSP connect-src aligned with the configured API host, including
// custom API domains. The API URL must be HTTPS in production.
const indexUrl = new URL("../index.html", import.meta.url);
const html = await readFile(indexUrl, "utf8");
const connectSrc = [
  "'self'",
  "http://localhost:8080",
  "http://127.0.0.1:8080",
  "https://*.onrender.com",
  apiUrl.origin
].join(" ");
const updatedHtml = html.replace(/connect-src\s+[^;"]+/, `connect-src ${connectSrc}`);
if (updatedHtml === html) {
  throw new Error("Could not find connect-src in frontend/index.html Content-Security-Policy");
}
await writeFile(indexUrl, updatedHtml, "utf8");
console.log("Generated runtime API config and CSP for", apiUrl.origin);
