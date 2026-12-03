/* Small DOM helpers shared by every page module. Data is always written with
   textContent, never innerHTML. */
export const $ = (id) => document.getElementById(id);

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

export function orDash(value) { return value == null || value === "" ? "–" : value; }

export function setText(node, text) { node.textContent = text; }

export function debounce(fn, ms = 300) {
  let timer = null;
  return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); };
}

export function prefersReducedMotion() {
  return typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
export function scrollToNode(node) {
  node.scrollIntoView?.({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
}

export function actionButton(label, onClick) {
  const button = el("button", "btn btn-secondary btn-sm", label);
  button.type = "button";
  button.addEventListener("click", onClick);
  return button;
}

/* Disable a form's submit buttons while an async action runs, so a double
   click cannot submit twice. */
export async function withBusy(form, action) {
  const buttons = [...form.querySelectorAll('button[type="submit"]')];
  buttons.forEach(button => { button.disabled = true; });
  try { return await action(); }
  finally { buttons.forEach(button => { button.disabled = false; }); }
}

/* Build a <tr> of text cells. */
export function textRow(values) {
  const row = document.createElement("tr");
  values.forEach(value => row.append(el("td", null, String(value))));
  return row;
}

/* Fill a <select>: first option is a placeholder, rest come from `rows`. */
export function fillSelect(select, placeholder, rows, valueOf, labelOf) {
  const current = select.value;
  select.replaceChildren(new Option(placeholder, ""));
  rows.forEach(row => select.add(new Option(labelOf(row), valueOf(row))));
  select.value = current;
}

export function downloadBlob(blob, filename) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}
