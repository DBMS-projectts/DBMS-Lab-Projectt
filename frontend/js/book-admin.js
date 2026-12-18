/* Staff-only "Add a book" form: category / publisher selects and the
   searchable multi-select author picker. */
import { api, apiUpload } from "./api.js?v=20261218-refreshswr";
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


/* Direct cover upload: chosen file is previewed locally and uploaded
   after the book is created (the upload endpoint needs the book id).
   The URL field stays as an alternative when no file is chosen. */
let coverFile = null;
const MAX_COVER_BYTES = 2 * 1024 * 1024;

function setCoverFile(file) {
  const preview = $("cover-preview");
  const clear = $("cover-clear");
  if (file && !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    setText($("form-message"), "Cover must be a JPG, PNG or WebP image.");
    return;
  }
  if (file && file.size > MAX_COVER_BYTES) {
    setText($("form-message"), "Cover image must be at most 2 MB.");
    return;
  }
  coverFile = file || null;
  if (coverFile) {
    preview.src = URL.createObjectURL(coverFile);
    preview.hidden = false;
    clear.hidden = false;
    setText($("cover-drop-text"), coverFile.name + " — will upload when the book is saved.");
  } else {
    preview.removeAttribute("src");
    preview.hidden = true;
    clear.hidden = true;
    $("cover-file").value = "";
  }
}

function initCoverUpload() {
  const drop = $("cover-drop");
  $("cover-file").addEventListener("change", event => setCoverFile(event.target.files[0]));
  $("cover-clear").addEventListener("click", () => setCoverFile(null));
  ["dragover", "dragenter"].forEach(name => drop.addEventListener(name, event => {
    event.preventDefault(); drop.classList.add("cover-drop-active");
  }));
  ["dragleave", "drop"].forEach(name => drop.addEventListener(name, event => {
    event.preventDefault(); drop.classList.remove("cover-drop-active");
  }));
  drop.addEventListener("drop", event => setCoverFile(event.dataTransfer.files[0]));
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
      const created = await api("/books", { method: "POST", body: JSON.stringify(payload) });
      /* A book with 0 copies cannot be borrowed or issued: create the
         copies the admin asked for (default 1) right away. */
      let copyNote = "";
      const copyCount = Math.min(100, Math.max(1,
        Number(text("copyCount")) || 1));
      const prefix = (text("accessionPrefix") || payload.isbn)
        .replace(/\s+/g, "-").slice(0, 40);
      const shelfLocation = text("shelfLocation") || null;
      let copiesMade = 0;
      for (let i = 1; i <= copyCount; i++) {
        try {
          await api("/copies", { method: "POST", body: JSON.stringify({
            bookId: created.id,
            accessionNumber: prefix + "-" + i,
            conditionStatus: "GOOD", shelfLocation }) });
          copiesMade++;
        } catch (error) {
          copyNote = " Copy " + i + " failed: " + error.message;
          break;
        }
      }
      if (copiesMade) copyNote = " " + copiesMade
        + (copiesMade === 1 ? " copy" : " copies") + " added." + copyNote;
      let coverNote = "";
      if (coverFile && created && created.id) {
        try {
          const upload = new FormData();
          upload.append("file", coverFile);
          await apiUpload("/books/" + created.id + "/cover", upload);
        } catch (error) { coverNote = " Cover upload failed: " + error.message; }
      }
      form.reset();
      setCoverFile(null);
      selectedAuthorIds.clear();
      $("author-search").value = "";
      renderAuthorList();
      updateAuthorStatus();
      setText($("form-message"), "Book added successfully." + copyNote + coverNote);
      showToast("Book added successfully.");
      emit("catalogue:reload");
    } catch (error) { setText($("form-message"), "Could not save book: " + error.message); }
  });
}

export function initBookAdmin() {
  $("book-form").addEventListener("submit", submitBook);
  $("author-search").addEventListener("input", renderAuthorList);
  initCoverUpload();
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
