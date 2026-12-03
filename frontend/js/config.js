/* Runtime configuration. Set window.LIMS_API_BASE / window.LIMS_ENV_LABEL in a
   classic <script> before js/main.js to override (e.g. a config.local.js file).
   Remember to allow the API origin in the CSP <meta> in index.html. */
export const API_BASE = window.LIMS_API_BASE || "http://localhost:8080/api";
export const ENV_LABEL = window.LIMS_ENV_LABEL ?? "Local development";
export const SESSION_KEY = "limsAuth";
export const CATALOGUE_PAGE_SIZE = 24;
