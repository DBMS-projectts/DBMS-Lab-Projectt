/* Helpers shared by the patron sub-modules (no imports from sibling modules). */
import { $, setText } from "../ui.js";
import { emit } from "../events.js";

export function showPatronMessage(text) {
  const node = $("patron-message");
  setText(node, text);
  /* The message sits at the top of the section, far above the student/member
     forms - without scrolling, save errors look like silent failures. */
  if (text) node.scrollIntoView({ behavior: "smooth", block: "center" });
}

/* Ask index.js to reload parts of the section.
   students: "first" | "page" | false; analytics/departments/history: boolean. */
export function patronChanged(what) { emit("patron:changed", what); }
