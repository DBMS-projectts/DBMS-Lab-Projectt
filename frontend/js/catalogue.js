/* Book catalogue: search, cards, "show more", staff delete. */
import { api, hasToken } from "./api.js";
import { CATALOGUE_PAGE_SIZE } from "./config.js";
import { state, isStaff } from "./state.js";
import { emit } from "./events.js";
import { $, el, setText } from "./ui.js";

let books = [];
let shown = 0;

function renderBooks() {
  const list = $("book-list");
  list.replaceChildren();
  setText($("result-count"), books.length + (books.length === 1 ? " book" : " books"));
  if (!books.length) { setText($("message"), "No books found. Try another search."); return; }
  setText($("message"), "");

  books.slice(0, shown).forEach(book => list.append(bookCard(book)));

  const more = $("catalogue-more");
  more.hidden = shown >= books.length;
  setText(more, "Show more (" + Math.min(CATALOGUE_PAGE_SIZE, books.length - shown) + " of "
    + (books.length - shown) + " remaining)");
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

export async function loadBooks() {
  const search = $("search-input").value.trim();
  setText($("message"), "Loading catalogue…");
  setText($("result-count"), "…");
  try {
    const params = new URLSearchParams();
    if (search) params.set("search", search);
    const query = params.toString();
    const base = hasToken() ? "/books" : "/public/books";
    const result = await api(base + (query ? "?" + query : ""));
    if (!Array.isArray(result)) throw new Error("Unexpected API response");
    books = result;
    shown = Math.min(CATALOGUE_PAGE_SIZE, books.length);
    renderBooks();
  } catch (error) {
    books = [];
    $("book-list").replaceChildren();
    $("catalogue-more").hidden = true;
    setText($("result-count"), "Unavailable");
    setText($("message"), "Could not load catalogue: " + error.message);
  }
}

async function reserveBook(book) {
  try {
    await api("/reservations", { method: "POST", body: JSON.stringify({ bookId: book.id }) });
    setText($("message"), "Reservation placed for \"" + (book.title || "this book") + "\". See My Library below.");
    emit("my-library:reload");
  } catch (error) { setText($("message"), "Reserve failed: " + error.message); }
}

async function deleteBook(book) {
  if (!window.confirm("Delete \"" + (book.title || "this book")
    + "\"? Books with copies or borrowing history cannot be deleted.")) return;
  try {
    await api("/books/" + encodeURIComponent(book.id), { method: "DELETE" });
    await loadBooks();
  } catch (error) { setText($("message"), "Delete failed: " + error.message); }
}

export function initCatalogue() {
  $("search-form").addEventListener("submit", event => { event.preventDefault(); loadBooks(); });
  $("catalogue-more").addEventListener("click", () => {
    shown = Math.min(shown + CATALOGUE_PAGE_SIZE, books.length);
    renderBooks();
  });
}

