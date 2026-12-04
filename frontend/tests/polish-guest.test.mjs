/* Polish pass: the guest catalogue still renders, the sign-in dialog opens
   with its three panel tabs, and the whole page is English only (including
   the AI assistant's greeting and suggestion chips). */
import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, makeBooks, openSignIn, dialogOpen } from "./harness.mjs";

const BANGLISH = /\b(nai|khujo|koro|dao|bhul|ache|hobe|jabe|amar|koyta|koto|jiggesh|niyom|poro|boi|kono|lagbe)\b/i;

test("polish: guest catalogue renders and the sign-in dialog opens with tabs, English only", async () => {
  const handler = (path) => {
    if (path.startsWith("/public/books")) return { body: makeBooks(2) };
    return { status: 404, body: { detail: "No route " + path } };
  };
  const { document } = setupDom({ handler });
  await import("../js/main.js");

  await waitFor(() => document.getElementById("result-count").textContent === "2 books", "guest catalogue loaded");
  assert.equal(document.querySelectorAll("#book-list .book").length, 2, "book cards render");
  assert.equal(document.getElementById("catalogue-empty").hidden, true, "no catalogue empty state when books exist");

  openSignIn(document, "student");
  assert.equal(dialogOpen(document), true, "sign-in dialog opens");
  const tabs = document.querySelectorAll(".auth-tab");
  assert.equal(tabs.length, 3, "three sign-in panel tabs");
  assert.deepEqual([...tabs].map(tab => tab.textContent), ["Student", "Teacher", "Administrator"]);

  const greeting = document.querySelector(".ai-log .ai-msg").textContent;
  assert.match(greeting, /Ask me about finding books/);
  const chips = [...document.querySelectorAll(".ai-chips button")].map(chip => chip.textContent);
  assert.deepEqual(chips, ["Do you have books on databases?", "How many loans do I have?",
    "What is my fine balance?", "Suggest something to read"]);

  assert.doesNotMatch(document.body.textContent, BANGLISH, "no Banglish text anywhere on the page");
});
