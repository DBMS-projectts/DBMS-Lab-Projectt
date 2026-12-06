/* Staff-only "Add a book" form: category / publisher selects and the
   searchable multi-select author picker. */
import { api } from "./api.js";
import { isStaff } from "./state.js";
import { $, el, setText, showToast, withBusy } from "./ui.js";
import { emit } from "./events.js";

/* Authors are a multi-select, so they do NOT use a <select>: a fake "No authors"
   option inside the list could be chosen by mistake. Instead there is a searchable
   checkbox list; the selection lives in a Set so filtering never loses chosen
   authors. An empty selection is valid (BookRequest.authorIds is optional). */
let allAuthors = [];
const selectedAuthorIds = new Set();

function updateAuthorStatus() {
  const n = selectedAuthorIds.size;
  setText($("author-status"), n === 0 ? "No author selected" : n === 1 ? "1 author selected" : n + " authors selected");
}

function renderAuthorList() {
  const list = $("author-list");
  const term = $("author-search").value.trim().toLowerCase();
  list.replaceChildren();
  if (!allAuthors.length) {
    list.append(el("p", "author-empty", "No authors yet. Add an author first, then it will appear here."));
    return;
  }
  const visible = allAuthors.filter(author => author.name.toLowerCase().includes(term));
  if (!visible.length) { list.append(el("p", "author-empty", "No authors match your search.")); return; }
  visible.forEach(author => {
    const row = el("label", "author-option");
    const box = el("input");
    box.type = "checkbox";
    box.value = author.id;
    box.checked = selectedAuthorIds.has(author.id);
    box.addEventListener("change", () => {
      if (box.checked) selectedAuthorIds.add(author.id); else selectedAuthorIds.delete(author.id);
      updateAuthorStatus();
    });
    row.append(box, el("span", null, author.name));
    list.append(row);
  });
}

async function loadAuthors() {
  try {
    const rows = await api("/authors");
    allAuthors = (Array.isArray(rows) ? rows : []).slice().sort((a, b) => a.name.localeCompare(b.name));
    selectedAuthorIds.clear();
    $("author-search").value = "";
    renderAuthorList();
    updateAuthorStatus();
  } catch (error) {
    $("author-list").replaceChildren(el("p", "author-empty", "Could not load authors."));
    setText($("form-message"), "Author loading failed: " + error.message);
  }
}

async function loadOptions(path, selectName, emptyLabel) {
  const select = $("book-form").elements[selectName];
  try {
    const rows = await api(path);
    select.replaceChildren(new Option(emptyLabel, ""));
    rows.forEach(row => select.add(new Option(row.name, row.id)));
  } catch (error) {
    select.replaceChildren(new Option("Could not load options", ""));
    setText($("form-message"), "Dropdown loading failed: " + error.message);
  }
}

async function submitBook(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const text = key => String(data.get(key) ?? "").trim();
  const payload = {
    isbn: text("isbn"),
    title: text("title"),
    edition: text("edition") || null,
    publicationYear: text("publicationYear") ? Number(text("publicationYear")) : null,
    categoryId: Number(text("categoryId")),
    publisherId: text("publisherId") ? Number(text("publisherId")) : null,
    authorIds: Array.from(selectedAuthorIds),
    coverImageUrl: text("coverImageUrl") || null,
    contentUrl: text("contentUrl") || null,
    downloadUrl: text("downloadUrl") || null
  };
  setText($("form-message"), "Saving book…");
  await withBusy(form, async () => {
    try {
      await api("/books", { method: "POST", body: JSON.stringify(payload) });
      form.reset();
      selectedAuthorIds.clear();
      $("author-search").value = "";
      renderAuthorList();
      updateAuthorStatus();
      setText($("form-message"), "Book added successfully.");
      showToast("Book added successfully.");
      emit("catalogue:reload");
    } catch (error) { setText($("form-message"), "Could not save book: " + error.message); }
  });
}

export function initBookAdmin() {
  $("book-form").addEventListener("submit", submitBook);
  $("author-search").addEventListener("input", renderAuthorList);
}

export async function refreshBookAdmin() {
  const panel = $("admin-panel");
  panel.hidden = !isStaff();
  if (!isStaff()) return;
  await Promise.allSettled([
    loadOptions("/categories", "categoryId", "Choose category"),
    loadOptions("/publishers", "publisherId", "No publisher"),
    loadAuthors()
  ]);
}
