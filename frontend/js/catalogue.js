/* Book catalogue: hero search, category chips, cards, "show more", staff
   delete. Guests read the public catalogue; signed-in users the full one. */
import { api, hasToken } from "./api.js";
import { CATALOGUE_PAGE_SIZE } from "./config.js";
import { state, isStaff } from "./state.js";
import { emit } from "./events.js";
import { $, closeDialog, confirmAction, el, hasTextSelection, openDialog, setText, showToast } from "./ui.js";

let books = [];
let shown = 0;
let activeCategory = "All";
let activeGroup = "All";
/* Advanced search filters, applied on panel submit and sent as backend
   query params (author/isbn/categoryId/publisherId/availableOnly).
   Sort is applied client-side to the returned list. */
let advanced = null;
let advancedOptionsLoaded = false;
let loadSeq = 0;

/* Two separate collections, mirroring the library menu: the Catalogue
   holds physical books only; e-Resources is its own section (route
   #/eresources, optionally #/eresources/<type>) holding the e-Books,
   e-Journals, e-Magazines, e-Newspapers and e-Thesis categories plus the
   per-department E-Books categories. The two never mix in one list. */
let collection = "physical";
const ERESOURCE_TYPES = ["e-Books", "e-Journals", "e-Magazines", "e-Newspapers", "e-Thesis"];

function isEresource(book) {
  const name = book.categoryName || "";
  return /^e-/i.test(name) || /^E-Books:/i.test(name);
}

function scopeBooks() {
  return collection === "eresources" ? books.filter(isEresource) : books.filter(book => !isEresource(book));
}

function syncCollectionFromHash() {
  const match = window.location.hash.match(/^#\/eresources(?:\/(.+))?/);
  const next = match ? "eresources" : "physical";
  let changed = next !== collection;
  collection = next;
  if (collection === "eresources") {
    const wanted = match[1] ? decodeURIComponent(match[1]) : "All";
    const cat = ["All", ...ERESOURCE_TYPES].includes(wanted) ? wanted : "All";
    if (cat !== activeCategory) { activeCategory = cat; changed = true; }
  } else if (activeCategory !== "All"
      && !scopeBooks().some(book => (book.categoryName || "Library book") === activeCategory)) {
    activeCategory = "All";
    changed = true;
  }
  return changed;
}

function filteredBooks() {
  const inScope = scopeBooks();
  if (activeCategory === "All") return sortScope(inScope);
  return sortScope(inScope.filter(book => {
    const name = book.categoryName || "Library book";
    if (collection === "eresources" && activeCategory === "e-Books") {
      return name === "e-Books" || name.startsWith("E-Books:");
    }
    return name === activeCategory;
  }));
}

/* In the e-Resources section the IIUC-subscribed databases (ISBN
   placeholders IIUC-J###, from the priority seed) always list first;
   everything else keeps its catalogue order. */
function sortScope(list) {
  const sort = advanced?.sort;
  if (sort && collection === "physical") {
    const byTitle = (a, b) => String(a.title || "").localeCompare(String(b.title || ""));
    /* Books with no year sort last in both directions, never as year 0. */
    const byYear = (a, b) => {
      if (!a.publicationYear && !b.publicationYear) return byTitle(a, b);
      if (!a.publicationYear) return 1;
      if (!b.publicationYear) return -1;
      return a.publicationYear - b.publicationYear;
    };
    const sorted = [...list];
    if (sort === "title-asc") sorted.sort(byTitle);
    else if (sort === "title-desc") sorted.sort((a, b) => byTitle(b, a));
    else if (sort === "year-asc") sorted.sort(byYear);
    else if (sort === "year-desc") sorted.sort((a, b) =>
      (!a.publicationYear || !b.publicationYear) ? byYear(a, b)
        : b.publicationYear - a.publicationYear);
    return sorted;
  }
  if (collection !== "eresources") return list;
  const rank = book => (String(book.isbn || "").startsWith("IIUC-") ? 0 : 1);
  return [...list].sort((a, b) => rank(a) - rank(b));
}

/* The catalogue payload carries no copy counts today, so the badge appears
   only when a book object actually carries copy data (availableCopies /
   totalCopies numbers, or a copies array). */
function availabilityOf(book) {
  if (typeof book.availableCopies === "number" && typeof book.totalCopies === "number") {
    return "Available " + book.availableCopies + " of " + book.totalCopies;
  }
  if (Array.isArray(book.copies)) {
    const available = book.copies.filter(copy => copy.status === "AVAILABLE" || copy.available === true).length;
    return "Available " + available + " of " + book.copies.length;
  }
  if (typeof book.totalCopies === "number") {
    return book.totalCopies + (book.totalCopies === 1 ? " copy" : " copies");
  }
  return null;
}

function renderChips() {
  const row = $("category-chips");
  row.replaceChildren();
  const present = new Set(scopeBooks().map(book => book.categoryName || "Library book"));
  const ordered = collection === "eresources"
    ? ERESOURCE_TYPES.filter(type => type === "e-Books"
        ? present.has("e-Books") || [...present].some(name => name.startsWith("E-Books:"))
        : present.has(type))
    : [...present];
  const names = ["All", ...ordered];
  if (!names.includes(activeCategory)) activeCategory = "All";
  names.forEach(name => {
    const chip = el("button", "chip" + (name === activeCategory ? " active" : ""), name);
    chip.type = "button";
    chip.setAttribute("aria-pressed", String(name === activeCategory));
    chip.addEventListener("click", () => {
      /* In e-Resources the hash names the type, and loadBooks re-syncs the
         chip from it - so a chip click must move the hash, or the next
         reload silently reverts the user's choice. */
      if (collection === "eresources") {
        const target = name === "All" ? "#/eresources"
          : "#/eresources/" + encodeURIComponent(name);
        if (window.location.hash !== target) { window.location.hash = target; return; }
      }
      activeCategory = name;
      if (advanced?.categoryId) {
        /* The loaded list was server-filtered to the advanced category;
           clearing it must refetch, or other categories stay missing. */
        advanced = { ...advanced, categoryId: "", categoryName: "" };
        const select = $("adv-category");
        if (select) select.value = "";
        renderAdvancedSummary();
        loadBooks();
        return;
      }
      shown = Math.min(CATALOGUE_PAGE_SIZE, filteredBooks().length);
      renderChips();
      renderBooks();
    });
    row.append(chip);
  });
}

function renderHeroStats() {
  const scoped = scopeBooks();
  let text = collection === "eresources"
    ? scoped.length + (scoped.length === 1 ? " e-resource" : " e-resources")
    : scoped.length + (scoped.length === 1 ? " book" : " books") + " in the catalogue";
  const withCopies = scoped.filter(book => typeof book.availableCopies === "number");
  if (withCopies.length) {
    const available = withCopies.reduce((sum, book) => sum + book.availableCopies, 0);
    text += " · " + available + " copies available now";
  }
  setText($("hero-stats"), text);
}

function renderBooks() {
  const list = $("book-list");
  list.replaceChildren();
  const visible = filteredBooks();
  setText($("result-count"), visible.length + (visible.length === 1 ? " book" : " books"));
  /* Empty state follows what is visible, not the raw payload: a search,
     advanced filter or category with no matches all land here. */
  $("catalogue-empty").hidden = visible.length !== 0;
  if (!visible.length) {
    setText($("message"), "");
    $("catalogue-more").hidden = true;
    return;
  }
  setText($("message"), "");

  visible.slice(0, shown).forEach(book => list.append(bookCard(book)));

  const more = $("catalogue-more");
  more.hidden = shown >= visible.length;
  setText(more, "Show more (" + Math.min(CATALOGUE_PAGE_SIZE, visible.length - shown) + " of "
    + (visible.length - shown) + " remaining)");
}

/* Cover image when the book has one; a titled placeholder otherwise (and
   when the image fails to load), so no card is ever left picture-less. */
function coverNode(book, className) {
  const fallback = () => {
    /* Generated cover: title + author on a category-coloured spine, so a
       book without a real cover still looks like a book, never blank. */
    const node = el("div", (className || "cover") + " cover-fallback");
    node.setAttribute("aria-hidden", "true");
    const seed = (book.categoryName || "") + (book.title || "");
    let hash = 0;
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) % 360;
    node.style.background = `linear-gradient(150deg, hsl(${hash} 55% 32%), hsl(${(hash + 40) % 360} 60% 16%))`;
    node.append(el("span", "cover-fallback-title", book.title || "Book"));
    const author = Array.isArray(book.authors) && book.authors.length
      ? book.authors.map(a => a.name).join(", ") : (book.categoryName || "");
    if (author) node.append(el("span", "cover-fallback-author", author));
    return node;
  };
  if (!book.coverImageUrl) return fallback();
  const cover = el("img", className || "cover");
  cover.src = book.coverImageUrl;
  cover.alt = "";
  cover.loading = "lazy";
  cover.addEventListener("error", () => cover.replaceWith(fallback()));
  return cover;
}

/* Read / Download links for e-resources (e-books, e-journals, e-magazines,
   e-newspapers, e-thesis). Read opens the resource in a new tab; Download
   appears only where a direct file link exists. */
function safeResourceUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch (_) {
    return null;
  }
}

function resourceLinks(book) {
  const row = el("div", "resource-links");
  const recordUrl = safeResourceUrl(book.contentUrl);
  const fileUrl = safeResourceUrl(book.downloadUrl);
  const category = String(book.categoryName || "").toLowerCase();
  const recordLabel = category === "e-thesis" ? "Open thesis record"
    : category === "e-journals" ? "Open journal / article"
    : category === "e-books" || category.startsWith("e-books:") ? "Read online"
    : "Open resource";

  // contentUrl is a bibliographic/record landing page (for example a DOI),
  // not a raw PDF. downloadUrl is the optional direct full-text file.
  if (recordUrl) {
    const record = el("a", "btn btn-secondary", recordLabel);
    record.href = recordUrl;
    record.target = "_blank";
    record.rel = "noopener noreferrer";
    row.append(record);
  }
  if (fileUrl) {
    const download = el("a", "btn btn-secondary", "Download full text");
    download.href = fileUrl;
    download.target = "_blank";
    download.rel = "noopener noreferrer";
    row.append(download);
  }
  return row.children.length ? row : null;
}

/* Book detail dialog: full bibliographic data plus the copy tracker -
   every copy with its accession number and live status. Data comes from
   the public detail endpoint, which guests may also read. */
/* Detail responses cached for the session: reopening a book is instant
   and does not re-hit the (cross-region) database. */
const detailCache = new Map();

function renderBookDetail(body, info, copies) {
  body.replaceChildren(
    coverNode(info, "cover detail-cover"),
    el("span", "tag", info.categoryName || "Library book"),
    el("h3", null, info.title || "Untitled book"));
  if (Array.isArray(info.authors) && info.authors.length) {
    body.append(el("p", null, "By " + info.authors.map(author => author.name).join(", ")));
  }
  body.append(
    el("p", null, "ISBN: " + (info.isbn || "Not available")),
    el("p", null, "Publisher: " + (info.publisherName || "Not specified")),
    el("p", null, "Publication year: " + (info.publicationYear || "Not specified")));
  if (info.edition) body.append(el("p", null, "Edition: " + info.edition));
  if (copies === null) {
    /* Bibliographic data is already in the catalogue list, so show it
       all immediately; only the copy tracker waits for the fetch. */
    if (typeof info.totalCopies === "number") {
      body.append(el("p", "availability",
        "Available " + (info.availableCopies || 0) + " of " + info.totalCopies +
        (info.totalCopies === 1 ? " copy" : " copies")));
    }
    body.append(el("p", null, "Loading copy details…"));
    return;
  }
  const available = copies.filter(copy => copy.copyStatus === "AVAILABLE").length;
  body.append(el("p", "availability",
    copies.length ? "Available " + available + " of " + copies.length + (copies.length === 1 ? " copy" : " copies")
                  : "No copies recorded yet"));
  if (copies.length) {
    const table = el("table", "copy-table");
    const head = document.createElement("tr");
    ["Accession", "Status", "Condition"].forEach(text => head.append(el("th", null, text)));
    table.append(head);
    copies.forEach(copy => {
      const row = document.createElement("tr");
      row.append(
        el("td", null, copy.accessionNumber || "–"),
        el("td", copy.copyStatus === "AVAILABLE" ? "copy-ok" : "copy-busy", copy.copyStatus || "–"),
        el("td", null, copy.conditionStatus || "–"));
      table.append(row);
    });
    body.append(table);
  }
  const links = resourceLinks(info);
  if (links) body.append(links);
  /* Reservations are only for physical books with no copy available
     (the backend rejects the rest), so only offer it then. */
  if (state.me?.memberId && !isStaff() && copies.length && available === 0) {
    const reserve = el("button", "btn btn-secondary", "Reserve this book");
    reserve.type = "button";
    reserve.addEventListener("click", async () => { await reserveBook(info); closeDialog($("book-dialog")); });
    body.append(reserve);
  }
}

async function openBookDetail(book) {
  const dialog = $("book-dialog");
  const body = $("book-detail-body");
  if (!dialog || !body) return;
  const cached = detailCache.get(book.id);
  if (cached) {
    renderBookDetail(body, cached.book || book, cached.copies);
    openDialog(dialog);
    return;
  }
  renderBookDetail(body, book, null);
  openDialog(dialog);
  try {
    const detail = await api("/public/books/" + encodeURIComponent(book.id));
    const copies = Array.isArray(detail.copies) ? detail.copies : [];
    detailCache.set(book.id, { book: detail.book || book, copies });
    renderBookDetail(body, detail.book || book, copies);
  } catch (error) {
    body.append(el("p", null, "Could not load copy details: " + error.message));
  }
}

function bookCard(book) {
  const card = el("article", "book");
  card.append(coverNode(book));
  card.addEventListener("click", event => {
    if (event.target.closest("button, a")) return;
    /* Dragging across the card text to select it ends in a click on
       mouse-up; opening the detail then would cut the selection off. */
    if (hasTextSelection()) return;
    openBookDetail(book);
  });
  card.append(
    el("span", "tag", book.categoryName || "Library book"),
    el("h3", null, book.title || "Untitled book"),
    el("p", null, "ISBN: " + (book.isbn || "Not available")),
    el("p", null, "Publication year: " + (book.publicationYear || "Not specified")));
  if (Array.isArray(book.authors) && book.authors.length) {
    card.append(el("p", null, "By " + book.authors.map(author => author.name).join(", ")));
  }
  const availability = availabilityOf(book);
  if (availability) card.append(el("p", "availability", availability));
  const cardLinks = resourceLinks(book);
  if (cardLinks) card.append(cardLinks);
  if (state.me?.memberId && !isStaff() && !isEresource(book)
      && book.totalCopies > 0 && book.availableCopies === 0) {
    const reserve = el("button", "btn btn-secondary", "Reserve");
    reserve.type = "button";
    reserve.addEventListener("click", () => reserveBook(book));
    card.append(reserve);
  }
  if (isStaff()) {
    const remove = el("button", "btn btn-danger", "Delete");
    remove.type = "button";
    remove.addEventListener("click", () => deleteBook(book));
    card.append(remove);
  }
  return card;
}

function showSkeletons() {
  const list = $("book-list");
  list.replaceChildren();
  for (let i = 0; i < 6; i++) {
    const card = el("div", "book skeleton");
    card.setAttribute("aria-hidden", "true");
    card.append(el("div", "skel-line wide"), el("div", "skel-line"), el("div", "skel-line short"));
    list.append(card);
  }
}

function advancedSummaryText() {
  if (!advanced) return "";
  const parts = [];
  if (advanced.title) parts.push('title "' + advanced.title + '"');
  if (advanced.author) parts.push('author "' + advanced.author + '"');
  if (advanced.isbn) parts.push('ISBN "' + advanced.isbn + '"');
  if (advanced.categoryName) parts.push("category " + advanced.categoryName);
  if (advanced.publisherName) parts.push("publisher " + advanced.publisherName);
  if (advanced.availableOnly) parts.push("available only");
  if (advanced.sort) parts.push("sorted by " + advanced.sort.replace("-", " "));
  return parts.length ? "Advanced filters: " + parts.join(" · ") : "";
}

function renderAdvancedSummary() {
  const node = $("adv-summary");
  if (node) setText(node, advancedSummaryText());
}

function updateAdvancedVisibility() {
  const physical = collection === "physical";
  const toggle = $("advanced-toggle");
  const panel = $("advanced-panel");
  if (toggle) toggle.hidden = !physical;
  if (panel && !physical) {
    panel.hidden = true;
    toggle?.setAttribute("aria-expanded", "false");
  }
}

async function loadAdvancedOptions() {
  if (advancedOptionsLoaded) return;
  const fill = async (path, selectId, idKeys, nameKeys, allLabel) => {
    const select = $(selectId);
    if (!select) return false;
    try {
      const rows = await api(path);
      if (!Array.isArray(rows)) return false;
      const current = select.value;
      select.replaceChildren(new Option(allLabel, ""));
      rows.forEach(row => {
        const id = idKeys.map(key => row[key]).find(value => value != null);
        const name = nameKeys.map(key => row[key]).find(value => value != null);
        const isEresourceCategory = selectId === "adv-category"
          && (/^e-/i.test(name || "") || /^E-Books:/i.test(name || ""));
        if (id != null && name && !isEresourceCategory) select.append(new Option(name, String(id)));
      });
      select.value = current;
      return true;
    } catch (_) { return false; /* stays retryable on the next panel open */ }
  };
  const loaded = await Promise.all([
    fill("/public/categories", "adv-category", ["category_id", "id"], ["category_name", "name"], "All categories"),
    fill("/public/publishers", "adv-publisher", ["publisher_id", "id"], ["publisher_name", "name"], "All publishers")
  ]);
  advancedOptionsLoaded = loaded.every(Boolean);
}

function readAdvancedPanel() {
  const category = $("adv-category");
  const publisher = $("adv-publisher");
  return {
    title: $("adv-title").value.trim(),
    author: $("adv-author").value.trim(),
    isbn: $("adv-isbn").value.trim(),
    categoryId: category.value,
    categoryName: category.value ? category.selectedOptions[0]?.textContent || "" : "",
    publisherId: publisher.value,
    publisherName: publisher.value ? publisher.selectedOptions[0]?.textContent || "" : "",
    availableOnly: $("adv-available").checked,
    sort: $("adv-sort").value
  };
}

function clearAdvanced() {
  advanced = null;
  ["adv-title", "adv-author", "adv-isbn"].forEach(id => { const node = $(id); if (node) node.value = ""; });
  ["adv-category", "adv-publisher", "adv-sort"].forEach(id => { const node = $(id); if (node) node.value = ""; });
  const available = $("adv-available");
  if (available) available.checked = false;
  renderAdvancedSummary();
}

export async function loadBooks() {
  const seq = ++loadSeq;
  const search = $("search-input").value.trim();
  setText($("message"), "Loading catalogue…");
  setText($("result-count"), "…");
  showSkeletons();
  try {
    syncCollectionFromHash();
    updateAdvancedVisibility();
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    if (advanced && collection === "physical") {
      if (advanced.author) params.set("author", advanced.author);
      if (advanced.isbn) params.set("isbn", advanced.isbn);
      if (advanced.categoryId) params.set("categoryId", advanced.categoryId);
      if (advanced.publisherId) params.set("publisherId", advanced.publisherId);
      if (advanced.availableOnly) params.set("availableOnly", "true");
    }
    const query = params.toString();
    const base = hasToken() ? "/books" : "/public/books";
    const result = await api(base + (query ? "?" + query : ""));
    if (seq !== loadSeq) return; /* a newer load superseded this one */
    if (!Array.isArray(result)) throw new Error("Unexpected API response");
    books = result;
    syncCollectionFromHash();
    updateAdvancedVisibility();
    renderAdvancedSummary();
    shown = Math.min(CATALOGUE_PAGE_SIZE, filteredBooks().length);
    renderChips();
    renderHeroStats();
    renderBooks();
  } catch (error) {
    if (seq !== loadSeq) return;
    books = [];
    $("book-list").replaceChildren();
    $("catalogue-more").hidden = true;
    $("catalogue-empty").hidden = true;
    setText($("result-count"), "Unavailable");
    setText($("message"), "Could not load catalogue: " + error.message);
  }
}

async function reserveBook(book) {
  try {
    await api("/reservations", { method: "POST", body: JSON.stringify({ bookId: book.id }) });
    showToast("Reservation placed for \"" + (book.title || "this book") + "\".");
    emit("my-library:reload");
  } catch (error) { setText($("message"), "Reserve failed: " + error.message); }
}

async function deleteBook(book) {
  if (!await confirmAction("Delete \"" + (book.title || "this book")
    + "\"? Books with copies or borrowing history cannot be deleted.")) return;
  try {
    await api("/books/" + encodeURIComponent(book.id), { method: "DELETE" });
    showToast("Book deleted.");
    await loadBooks();
  } catch (error) { setText($("message"), "Delete failed: " + error.message); }
}

export function initCatalogue() {
  $("book-dialog-close")?.addEventListener("click", () => closeDialog($("book-dialog")));
  window.addEventListener("hashchange", () => {
    if (window.location.hash !== ""
        && !/^#\/(catalogue|eresources)(\/|$)/.test(window.location.hash)) return;
    if (syncCollectionFromHash()) {
      updateAdvancedVisibility();
      if (collection === "eresources" && advanced) {
        clearAdvanced();
        loadBooks();
        return;
      }
      if (!books.length) { loadBooks(); return; }
      shown = Math.min(CATALOGUE_PAGE_SIZE, filteredBooks().length);
      renderChips();
      renderHeroStats();
      renderBooks();
    }
  });
  $("search-form").addEventListener("submit", event => {
    event.preventDefault();
    if (advanced) { advanced = { ...advanced, title: $("search-input").value.trim() }; renderAdvancedSummary(); }
    loadBooks();
  });
  $("advanced-toggle")?.addEventListener("click", () => {
    const panel = $("advanced-panel");
    panel.hidden = !panel.hidden;
    $("advanced-toggle").setAttribute("aria-expanded", String(!panel.hidden));
    if (!panel.hidden) {
      $("adv-title").value = $("search-input").value;
      loadAdvancedOptions();
    }
  });
  $("advanced-panel")?.addEventListener("submit", event => {
    event.preventDefault();
    advanced = readAdvancedPanel();
    $("search-input").value = advanced.title;
    if (advanced.categoryName) activeCategory = advanced.categoryName;
    else if (activeCategory !== "All" && collection === "physical") activeCategory = "All";
    renderAdvancedSummary();
    loadBooks();
  });
  $("adv-clear")?.addEventListener("click", () => {
    clearAdvanced();
    $("search-input").value = "";
    activeCategory = "All";
    loadBooks();
  });
  $("catalogue-more").addEventListener("click", () => {
    shown = Math.min(shown + CATALOGUE_PAGE_SIZE, filteredBooks().length);
    renderBooks();
  });
  $("catalogue-clear").addEventListener("click", () => {
    clearAdvanced();
    $("search-input").value = "";
    activeCategory = "All";
    /* A typed e-Resources hash would re-apply its type on reload. */
    if (collection === "eresources" && window.location.hash !== "#/eresources") {
      window.location.hash = "#/eresources";
      return;
    }
    loadBooks();
  });
}
