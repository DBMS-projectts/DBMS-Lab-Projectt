/* Helpers shared by the patron sub-modules (no imports from sibling modules). */
import { $, setText } from "../ui.js";
import { emit } from "../events.js";

export function showPatronMessage(text) { setText($("patron-message"), text); }

/* Ask index.js to reload parts of the section.
   students: "first" | "page" | false; analytics/departments/history: boolean. */
export function patronChanged(what) { emit("patron:changed", what); }
