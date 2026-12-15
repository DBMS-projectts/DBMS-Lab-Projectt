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

/* True while the user has text highlighted. Click handlers on containers
   (book cards, dialog backdrops) must check this: a drag-select ends with
   a click event on mouse-up, and acting on it (opening the book detail,
   closing the dialog) destroys the selection the user just made. */
export function hasTextSelection() {
  const selection = window.getSelection?.();
  return Boolean(selection && !selection.isCollapsed && selection.toString());
}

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
  if (!form || form.dataset.busy === "true") return undefined;
  form.dataset.busy = "true";
  form.setAttribute("aria-busy", "true");
  const buttons = [...form.querySelectorAll('button[type="submit"]')];
  const wasDisabled = buttons.map(button => button.disabled);
  buttons.forEach(button => { button.disabled = true; });
  try { return await action(); }
  finally {
    buttons.forEach((button, i) => { button.disabled = wasDisabled[i]; });
    delete form.dataset.busy;
    form.removeAttribute("aria-busy");
  }
}

/* Same guard for a standalone action button (desk approve/return/pay,
   resend-code links): disables the button and its row/form siblings for
   the duration, so a double click cannot submit the action twice. */
export async function withBusyButton(button, action) {
  if (!button || button.disabled) return undefined;
  const group = button.closest("td, form, .confirm-actions") || button.parentElement;
  const buttons = group ? [...group.querySelectorAll("button")] : [button];
  const wasDisabled = buttons.map(b => b.disabled);
  buttons.forEach(b => { b.disabled = true; });
  button.setAttribute("aria-busy", "true");
  try { return await action(); }
  finally {
    buttons.forEach((b, i) => { b.disabled = wasDisabled[i]; });
    button.removeAttribute("aria-busy");
  }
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

/* Native <dialog> helpers. Some environments (older browsers, jsdom) lack
   showModal/close, so fall back to toggling the open attribute. */
export function openDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.showModal === "function") { if (!dialog.open) dialog.showModal(); }
  else { dialog.setAttribute("open", ""); dialog.open = true; }
}

export function closeDialog(dialog) {
  if (!dialog) return;
  if (typeof dialog.close === "function") { if (dialog.open) dialog.close(); }
  else { dialog.removeAttribute("open"); dialog.open = false; }
}

/* Transient success feedback. Errors stay inline next to their form; only
   successes become toasts. */
export function showToast(message) {
  const region = $("toast-region");
  if (!region) return;
  const toast = el("div", "toast", message);
  region.append(toast);
  setTimeout(() => toast.remove(), 4500);
}

/* Styled replacement for window.confirm(): resolves true/false. */
let confirmResolver = null;
let confirmWired = false;

export function confirmAction(message, variant = "danger") {
  const dialog = $("confirm-dialog");
  if (!dialog) return Promise.resolve(window.confirm(message));
  setText($("confirm-message"), message);
  // Positive confirmations (e.g. Approve) get the primary/emerald style;
  // destructive ones keep the red danger style.
  $("confirm-yes")?.classList.toggle("btn-danger-solid", variant !== "primary");
  if (!confirmWired) {
    confirmWired = true;
    const settle = value => {
      closeDialog(dialog);
      if (confirmResolver) { confirmResolver(value); confirmResolver = null; }
    };
    $("confirm-yes").addEventListener("click", () => settle(true));
    $("confirm-no").addEventListener("click", () => settle(false));
    dialog.addEventListener("cancel", () => settle(false));
  }
  return new Promise(resolve => {
    confirmResolver = resolve;
    openDialog(dialog);
    /* Safe default: focus Cancel, so Enter/Space right after the dialog
       opens can never trigger the destructive Yes. */
    $("confirm-no")?.focus();
  });
}

/* Prominent popup when moderation auto-rejects a submission for
   abusive/violent language. A toast/banner is too easy to miss: the
   sender must clearly see that the message violated the Community
   Guidelines and that it was saved as automatically rejected. */
let autoRejectWired = false;
export function showAutoRejectPopup(message, tracking) {
  const dialog = $("auto-reject-dialog");
  if (!dialog) return;
  setText($("auto-reject-message"), message
    || "Your message was automatically rejected because it contains "
      + "abusive or violent language, which violates the library "
      + "Community Guidelines. Please submit a new message in polite language.");
  setText($("auto-reject-tracking"), tracking || "");
  if (!autoRejectWired) {
    autoRejectWired = true;
    $("auto-reject-ok")?.addEventListener("click", () => closeDialog(dialog));
    // Native <dialog> Escape fires "cancel" and closes; nothing to undo.
  }
  openDialog(dialog);
  $("auto-reject-ok")?.focus();
}

export function downloadBlob(blob, filename) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}
