import { writeFile } from "node:fs/promises";

const raw = process.env.LIMS_API_BASE?.trim();
if (!raw) throw new Error("LIMS_API_BASE is required (example: https://your-api.onrender.com/api)");
const apiUrl = new URL(raw);
if (apiUrl.protocol !== "https:") throw new Error("Production LIMS_API_BASE must use HTTPS");
if (!apiUrl.pathname.replace(/\/$/, "").endsWith("/api")) throw new Error("LIMS_API_BASE must end with /api");
apiUrl.hash = "";
apiUrl.search = "";
const value = apiUrl.toString().replace(/\/$/, "");
await writeFile(
  new URL("../js/runtime-config.js", import.meta.url),
  `window.LIMS_API_BASE = ${JSON.stringify(value)};\n`,
  "utf8"
);
console.log("Generated runtime API config for", apiUrl.origin);
