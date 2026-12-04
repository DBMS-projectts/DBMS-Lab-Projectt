/* Floating "Ask Library AI" chat box. Signed-in users post to /ai/chat;
   guests post to /ai/public-chat, which answers catalogue and rules
   questions only. Both only read the database through fixed, read-only
   queries on the server. */
import { api } from "./api.js";
import { isSignedIn } from "./state.js";
import { el } from "./ui.js";

const SUGGESTIONS = ["Do you have books on databases?", "How many loans do I have?", "What is my fine balance?", "Suggest something to read"];

export function initAiChat() {
  const fab = el("button", "ai-fab", "Ask Library AI");
  fab.type = "button";
  fab.setAttribute("aria-expanded", "false");
  fab.setAttribute("aria-controls", "ai-panel");

  const panel = el("div", "ai-panel");
  panel.id = "ai-panel";
  panel.hidden = true;
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", "Library AI Assistant");

  const log = el("div", "ai-log");
  log.setAttribute("role", "log");
  log.setAttribute("aria-live", "polite");
  const chips = el("div", "ai-chips");
  const form = el("form", "ai-form");
  const input = el("input");
  input.placeholder = "Ask about books, loans, fines…";
  input.maxLength = 500;
  input.setAttribute("aria-label", "Your question");
  const send = el("button", null, "Send");
  send.type = "submit";
  form.append(input, send);
  panel.append(el("div", "ai-head", "Library AI Assistant"), log, chips, form);
  document.body.append(fab, panel);

  function add(role, text) {
    const bubble = el("div", "ai-msg " + role, text);
    log.append(bubble);
    log.scrollTop = log.scrollHeight;
    return bubble;
  }

  function setOpen(open) {
    panel.hidden = !open;
    fab.setAttribute("aria-expanded", String(open));
    if (open) input.focus(); else fab.focus();
  }

  SUGGESTIONS.forEach(text => {
    const chip = el("button", null, text);
    chip.type = "button";
    chip.addEventListener("click", () => { input.value = text; form.requestSubmit(); });
    chips.append(chip);
  });

  add("bot", "Hi! Ask me about finding books, your loans and fines, recommendations, or library rules.");

  fab.addEventListener("click", () => setOpen(panel.hidden));
  panel.addEventListener("keydown", event => { if (event.key === "Escape") setOpen(false); });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const question = input.value.trim();
    if (!question) return;
    add("user", question);
    input.value = "";
    const pending = add("bot", "Thinking…");
    send.disabled = true;
    try {
      const endpoint = isSignedIn() ? "/ai/chat" : "/ai/public-chat";
      const result = await api(endpoint, { method: "POST", body: JSON.stringify({ question }) });
      pending.textContent = result.answer;
    } catch (error) {
      pending.textContent = "Sorry, could not answer: " + error.message;
    } finally {
      send.disabled = false;
      log.scrollTop = log.scrollHeight;
    }
  });
}
