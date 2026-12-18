/* Floating "Ask Library AI" chat box. Signed-in users post to /ai/chat;
   guests post to /ai/public-chat, which answers catalogue and rules
   questions only. Both only read the database through fixed, read-only
   queries on the server. */
import { api } from "./api.js?v=20261218-refreshswr";
import { on } from "./events.js";
import { isSignedIn } from "./state.js";
import { el } from "./ui.js";

const MEMBER_SUGGESTIONS = ["Do you have books on databases?", "How many loans do I have?", "What is my fine balance?", "Suggest something to read"];
const GUEST_SUGGESTIONS = ["Do you have books on databases?", "What are the borrowing rules?", "How many books can a student borrow?"];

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

  /* initAiChat runs before the session is restored, so the greeting and
     suggestion chips must follow auth changes, not the signed-out state
     captured at startup. The endpoint choice already checks live. */
  const greeting = add("bot", "");
  function renderSuggestions() {
    chips.replaceChildren();
    (isSignedIn() ? MEMBER_SUGGESTIONS : GUEST_SUGGESTIONS).forEach(text => {
      const chip = el("button", null, text);
      chip.type = "button";
      chip.addEventListener("click", () => { input.value = text; form.requestSubmit(); });
      chips.append(chip);
    });
    greeting.textContent = isSignedIn()
      ? "Hi! Ask me about finding books, your loans and fines, recommendations, or library rules."
      : "Hi! Ask me about finding books or the library rules. Log in to see your loans and fines.";
  }
  renderSuggestions();
  on("auth:changed", renderSuggestions);

  fab.addEventListener("click", () => setOpen(panel.hidden));
  panel.addEventListener("keydown", event => { if (event.key === "Escape") setOpen(false); });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const question = input.value.trim();
    if (!question || send.disabled) return;
    add("user", question);
    input.value = "";
    const pending = add("bot", "Thinking…");
    send.disabled = true;
    input.disabled = true;
    chips.querySelectorAll("button").forEach(chip => { chip.disabled = true; });
    try {
      const endpoint = isSignedIn() ? "/ai/chat" : "/ai/public-chat";
      const result = await api(endpoint, {
        method: "POST",
        body: JSON.stringify({ question }),
        signal: AbortSignal.timeout(45000)
      });
      pending.textContent = result.answer;
    } catch (error) {
      /* Show the server's reason (rate limit, not configured, provider
         down) instead of a generic failure; retrying a 429 only extends it. */
      pending.textContent = "Sorry, the assistant could not answer just now. "
        + (error.message || "");
      if (error.status !== 429) {
        const retry = el("button", "ai-retry", "Try again");
        retry.type = "button";
        retry.addEventListener("click", () => { input.value = question; form.requestSubmit(); });
        pending.append(retry);
      }
    } finally {
      send.disabled = false;
      input.disabled = false;
      chips.querySelectorAll("button").forEach(chip => { chip.disabled = false; });
      input.focus();
      log.scrollTop = log.scrollHeight;
    }
  });
}
