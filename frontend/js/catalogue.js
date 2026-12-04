/* Book catalogue: hero search, category chips, cards, "show more", staff
   delete. Guests read the public catalogue; signed-in users the full one. */
import { api, hasToken } from "./api.js";
import { CATALOGUE_PAGE_SIZE } from "./config.js";
import { state, isStaff } from "./state.js";
import { emit } from "./events.js";
import { $, confirmAction, el, setText, showToast } from "./ui.js";

let books = [];
let shown = 0;
let activeCategory = "All";
let loadSequence = 0;

function filteredBooks() {
  if (activeCategory === "All") return books;
  return books.filter(book => (book.categoryName || "Library book") === activeCategory);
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
  const names = ["All", ...new Set(books.map(book => book.categoryName || "Library book"))];
  if (!names.includes(activeCategory)) activeCategory = "All";
  names.forEach(name => {
    const chip = el("button", "chip" + (name === activeCategory ? " active" : ""), name);
    chip.type = "button";
    chip.setAttribute("aria-pressed", String(name === activeCategory));
    chip.addEventListener("click", () => {
      activeCategory = name;
      shown = Math.min(CATALOGUE_PAGE_SIZE, filteredBooks().length);
      renderChips();
      renderBooks();
    });
    row.append(chip);
  });
}

function renderHeroStats() {
  let text = books.length + (books.length === 1 ? " book" : " books") + " in the catalogue";
  const withCopies = books.filter(book => typeof book.availableCopies === "number");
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
  $("catalogue-empty").hidden = books.length !== 0;
  if (!books.length) { setText($("message"), ""); $("catalogue-more").hidden = true; return; }
  if (!visible.length) {
    setText($("message"), "No books in this category yet. Try another category.");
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

function bookCard(book) {
  const card = el("article", "book");
  if (book.coverImageUrl) {
    const cover = el("img", "cover");
    cover.src = book.coverImageUrl;
    cover.alt = "";
    cover.loading = "lazy";
    cover.addEventListener("error", () => cover.remove());
    card.append(cover);
  }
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
  if (state.me?.memberId && !isStaff()) {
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

export async function loadBooks() {
  const sequence = ++loadSequence;
  const search = $("search-input").value.trim();
  setText($("message"), "Loading catalogue…");
  setText($("result-count"), "…");
  showSkeletons();
  try {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    const query = params.toString();
    const base = hasToken() ? "/books" : "/public/books";
    const result = await api(base + (query ? "?" + query : ""));
    if (sequence !== loadSequence) return; // Ignore responses from older searches.
    if (!Array.isArray(result)) throw new Error("Unexpected API response");
    books = result;
    shown = Math.min(CATALOGUE_PAGE_SIZE, books.length);
    renderChips();
    renderHeroStats();
    renderBooks();
  } catch (error) {
    if (sequence !== loadSequence) return;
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
  $("search-form").addEventListener("submit", event => { event.preventDefault(); loadBooks(); });
  $("catalogue-more").addEventListener("click", () => {
    shown = Math.min(shown + CATALOGUE_PAGE_SIZE, filteredBooks().length);
    renderBooks();
  });
  $("catalogue-clear").addEventListener("click", () => {
    $("search-input").value = "";
    activeCategory = "All";
    loadBooks();
  });
}
