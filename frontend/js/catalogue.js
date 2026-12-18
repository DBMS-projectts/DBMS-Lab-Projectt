/* Book catalogue: hero search, category chips, cards, "show more", staff
   delete. Guests read the public catalogue; signed-in users the full one. */
import { api, hasToken } from "./api.js?v=20261218-refreshswr";
import { state, isStaff } from "./state.js";
import { emit, on } from "./events.js";
import { $, closeDialog, confirmAction, el, hasTextSelection, openDialog, setText, showToast } from "./ui.js";

/* Server-paged catalogue: only the pages the user has scrolled to are
   downloaded (48 at a time), instead of the whole 1,200+ book list
   before first paint. Filters/search/sort/chips are server params. */
const PAGE_SIZE = 48;
let books = [];
let totalBooks = 0;
let nextPage = 0;
let loadingMore = false;
let categoryNames = null;
const statsCache = new Map();
let activeCategory = "All";
let activeGroup = "All";
/* Advanced search filters, applied on panel submit and sent as backend
   query params (author/isbn/categoryId/publisherId/availableOnly).
   Sort is applied client-side to the returned list. */
let advanced = null;
let advancedOptionsLoaded = false;
let loadSeq = 0;
/* Bumped on every auth change: a catalogue load that started under the
   previous session must never render its cards (with staff Delete
   buttons) after sign-out, however slowly the API answers. */
let authEpoch = 0;

/* Cold-start cache: Render's free backend sleeps after ~15 idle minutes
   and can take ~60s to wake. The last successful catalogue page, hero
   stats and category names are kept in localStorage so a returning
   visitor sees real books instantly (marked "updating") instead of an
   endless Loading screen, while fresh data loads behind them.
   E-resource URLs are never cached: guests must not get them, and a
   signed-in link must not linger on a shared browser. */
const CACHE_PREFIX = "lims.catalogueCache.v1.";
function cacheRead(key) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const value = JSON.parse(raw);
    return value && typeof value === "object" ? value : null;
  } catch (_) { return null; }
}
function cacheWrite(key, value) {
  try {
    localStorage.setItem(CACHE_PREFIX + key,
      JSON.stringify({ ...value, savedAt: Date.now() }));
  } catch (_) { /* storage full/blocked: cache is best-effort only */ }
}
function sanitizedBook(book) {
  if (!book || typeof book !== "object") return book;
  const { contentUrl, downloadUrl, ...safe } = book;
  return safe;
}
/* Retry budget for a waking backend: 15s + 2s + 20s + 3s + 20s = 60s,
   then a clear error + Retry button (never infinite Loading).
   Tests shrink this via __LIMS_COLD_START_TIMING__. */
function coldStartTiming() {
  const override = globalThis.__LIMS_COLD_START_TIMING__;
  if (override && Array.isArray(override.timeouts) && override.timeouts.length) {
    return { timeouts: override.timeouts, backoffs: override.backoffs || [] };
  }
  return { timeouts: [15000, 20000, 20000], backoffs: [2000, 3000] };
}
const sleepMs = ms => new Promise(resolve => setTimeout(resolve, ms));

/* Two separate collections, mirroring the library menu: the Catalogue
   holds physical books only; e-Resources is its own section (route
   #/eresources, optionally #/eresources/<type>) holding the e-Books,
   e-Journals, e-Magazines, e-Newspapers and e-Thesis categories plus the
   per-department E-Books categories. The two never mix in one list. */
let collection = "physical";
const ERESOURCE_TYPES = ["e-Books", "e-Journals", "e-Magazines", "e-Newspapers", "e-Thesis"];

/* Sync the active collection (and e-Resources type chip) from the URL
   hash: #/catalogue = physical books, #/eresources[/<type>] = e-Resources.
   Returns true when anything changed, so hashchange can reload. A plain
   #/catalogue hash must not reset a physical category chip the user just
   clicked, so the chip is only reset when the collection itself changes. */
function syncCollectionFromHash() {
  const match = /^#\/eresources(?:\/(.+))?$/.exec(window.location.hash);
  const nextCollection = match ? "eresources" : "physical";
  let changed = false;
  if (nextCollection !== collection) {
    collection = nextCollection;
    activeCategory = "All";
    /* A search typed against one collection must not filter the other:
       switching to e-Resources with a catalogue query still in the box
       opened it at 0 results. Start each collection unfiltered. */
    const searchInput = $("search-input");
    if (searchInput) searchInput.value = "";
    clearAdvanced();
    changed = true;
  }
  if (collection === "eresources") {
    let type = "All";
    if (match && match[1]) {
      try { type = decodeURIComponent(match[1]); } catch (_) { type = "All"; }
      if (!ERESOURCE_TYPES.includes(type)) type = "All";
    }
    if (type !== activeCategory) {
      activeCategory = type;
      changed = true;
    }
  }
  return changed;
}

/* Heading follows the collection immediately on navigation, before the
   async load lands, so #/eresources never sits under a "Book catalogue"
   heading (and vice versa) while data is in flight. */
function syncCollectionHeading() {
  const e = collection === "eresources";
  setText($("catalogue-title"), e ? "e-Resources" : "Book catalogue");
  /* Stats-bar labels follow the collection too, so e-Resources never
     sits under "Books in catalogue / Copies available now". */
  const booksLabel = $("home-stat-books-label");
  if (booksLabel) setText(booksLabel, e ? "e-Resources in catalogue" : "Books in catalogue");
  const copiesLabel = $("home-stat-copies-label");
  if (copiesLabel) setText(copiesLabel, e ? "Available online" : "Copies available now");
  /* Numbers must follow the labels immediately too: relabelling first
     left the physical 1,002 / 2,064 sitting under e-Resource labels
     until the async stats landed. Show this collection's cached
     numbers at once, or a loading placeholder — never the other
     collection's counts under this collection's labels. */
  const cached = statsCache.get(collection) || cacheRead("stats." + collection);
  if (cached) {
    statsCache.set(collection, cached);
    applyHeroStats(collection, cached);
  } else {
    setText($("hero-stats"), "");
    ["home-stat-books", "home-stat-copies"].forEach(id => {
      const node = $(id);
      if (!node) return;
      setText(node, "Loading\u2026");
      node.classList.add("stat-loading");
    });
  }
}

function isEresource(book) {
  const name = book.categoryName || "";
  return /^e-/i.test(name) || /^E-Books:/i.test(name);
}

/* The catalogue payload carries no copy counts today, so the badge appears
   only when a book object actually carries copy data (availableCopies /
   totalCopies numbers, or a copies array). */
function availabilityOf(book) {
  if (typeof book.availableCopies === "number" && typeof book.totalCopies === "number") {
    return book.availableCopies > 0 ? "Available: " + book.availableCopies + " of " + book.totalCopies + " copies" : "Unavailable (0 of " + book.totalCopies + " copies)";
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

function cachedCategoryNames() {
  const cached = cacheRead("categories");
  return Array.isArray(cached?.names) ? cached.names.filter(Boolean) : null;
}

async function loadCategoryNames(timeoutMs) {
  if (categoryNames?.length) return categoryNames;
  try {
    const rows = await api("/public/categories", timeoutMs ? { timeoutMs } : {});
    categoryNames = (Array.isArray(rows) ? rows : [])
      .map(row => row.category_name || row.name).filter(Boolean);
    if (categoryNames.length) cacheWrite("categories", { names: categoryNames });
  } catch (_) {
    /* Do not poison the cache with [] on a cold-start timeout: show the
       saved chips if we have them, and let the next load retry. */
    categoryNames = cachedCategoryNames() || [];
  }
  return categoryNames;
}

/* Popular categories lead the single scrollable chip row; the rest keep
   their catalogue order behind them (all reachable by scrolling or via
   "More categories", which expands the row into a wrapped grid). */
const POPULAR_CATEGORIES = [
  "Computer Science & Engineering (CSE)", "Computer Science",
  "Database Management", "Artificial Intelligence", "Machine Learning",
  "Business Administration (BBA)",
  "Electrical & Electronics Engineering (EEE)",
  "English Language & Literature (ELL)", "Law (LLB)", "Mathematics",
  "Periodicals & Journals",
];

/* Centre the active chip by scrolling the row itself only — never the
   page (scrollIntoView would yank the hero off screen on load). */
function centerActiveChip() {
  const row = $("category-chips");
  const chip = row?.querySelector(".chip.active");
  if (!row || !chip) return;
  row.scrollLeft = chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2;
}

function syncChipBar() {
  const row = $("category-chips");
  const bar = $("chip-bar");
  if (!row || !bar) return;
  const prev = $("chip-scroll-prev"), next = $("chip-scroll-next"), more = $("chip-more");
  const expanded = bar.classList.contains("expanded");
  const overflowing = row.scrollWidth > row.clientWidth + 4;
  if (prev) prev.hidden = expanded || !overflowing || row.scrollLeft <= 4;
  if (next) next.hidden = expanded || !overflowing
    || row.scrollLeft + row.clientWidth >= row.scrollWidth - 4;
  if (more) {
    more.hidden = !expanded && !overflowing;
    more.textContent = expanded ? "Show less" : "More categories";
    more.setAttribute("aria-expanded", String(expanded));
  }
}

function wireChipBar() {
  const row = $("category-chips");
  const bar = $("chip-bar");
  if (!row || !bar || bar.dataset.wired) return;
  bar.dataset.wired = "1";
  const page = dir => row.scrollBy({ left: dir * Math.max(240, row.clientWidth * .8),
                                     behavior: "smooth" });
  $("chip-scroll-prev")?.addEventListener("click", () => page(-1));
  $("chip-scroll-next")?.addEventListener("click", () => page(1));
  $("chip-more")?.addEventListener("click", () => {
    bar.classList.toggle("expanded");
    syncChipBar();
    if (!bar.classList.contains("expanded")) centerActiveChip();
  });
  row.addEventListener("scroll", syncChipBar, { passive: true });
  window.addEventListener("resize", syncChipBar);
}

function renderChips() {
  const row = $("category-chips");
  row.replaceChildren();
  const names = categoryNames || [];
  const physical = names.filter(name => !/^e-/i.test(name));
  const ordered = collection === "eresources"
    ? ERESOURCE_TYPES.filter(type => type === "e-Books"
        ? names.some(name => name === "e-Books" || name.startsWith("E-Books:"))
        : names.includes(type))
    : [...POPULAR_CATEGORIES.filter(name => physical.includes(name)),
       ...physical.filter(name => !POPULAR_CATEGORIES.includes(name))];
  const all = ["All", ...ordered];
  if (!all.includes(activeCategory)) {
    /* Categories may simply not have loaded yet (cold start): keep the
       chosen chip visible instead of silently resetting it to All. */
    if (names.length) activeCategory = "All";
    else all.push(activeCategory);
  }
  all.forEach(name => {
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
      if (name === activeCategory && !advanced?.categoryId) return;
      activeCategory = name;
      if (advanced?.categoryId) {
        advanced = { ...advanced, categoryId: "", categoryName: "" };
        const select = $("adv-category");
        if (select) select.value = "";
        renderAdvancedSummary();
      }
      loadBooks();
    });
    row.append(chip);
  });
  wireChipBar();
  /* Keep the selected chip visible in the one-row scroller. */
  centerActiveChip();
  if (typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(syncChipBar);
  } else syncChipBar();
}

const statsLoading = new Set();
async function renderHeroStats() {
  const wanted = collection;
  /* Instant paint from the last visit, then refresh behind it. */
  let stats = statsCache.get(wanted) || cacheRead("stats." + wanted);
  if (stats) {
    statsCache.set(wanted, stats);
    if (wanted === collection) applyHeroStats(wanted, stats);
  }
  if (statsLoading.has(wanted)) return;
  statsLoading.add(wanted);
  try {
    const { timeouts, backoffs } = coldStartTiming();
    for (let attempt = 0; attempt < timeouts.length; attempt++) {
      try {
        const fresh = await api("/public/catalogue-stats?collection=" + wanted,
          { timeoutMs: timeouts[attempt] });
        statsCache.set(wanted, fresh);
        cacheWrite("stats." + wanted, fresh);
        if (wanted === collection) applyHeroStats(wanted, fresh);
        return;
      } catch (_) {
        if (attempt < timeouts.length - 1) await sleepMs(backoffs[attempt] ?? 2000);
      }
    }
    if (!stats && wanted === collection) {
      /* No saved totals and the server did not wake: say so plainly
         instead of leaving "Loading…" on the stats bar forever. */
      setText($("home-stat-books"), "\u2014");
      setText($("home-stat-copies"), "\u2014");
      $("home-stat-books")?.classList.remove("stat-loading");
      $("home-stat-copies")?.classList.remove("stat-loading");
      setText($("hero-stats"),
        "Catalogue totals are unavailable right now \u2014 the library server may still be waking up.");
    }
  } finally {
    statsLoading.delete(wanted);
  }
}

/* Paint hero + stats-bar numbers for one collection. Called with the
   cached stats the moment the collection switches, and again when the
   fresh stats arrive, so labels and numbers always share a scope. */
function applyHeroStats(wanted, stats) {
  const total = Number(stats.total_books ?? stats.totalBooks ?? 0);
  const available = Number(stats.available_copies ?? stats.availableCopies ?? 0);
  let text = wanted === "eresources"
    ? total + (total === 1 ? " e-resource" : " e-resources") + " in the catalogue"
    : total + (total === 1 ? " book" : " books") + " in the catalogue";
  /* "Copies available" is a physical-collection number; never attach
     it to the e-Resources total. */
  if (available && wanted !== "eresources") text += " \u00b7 " + available + " copies available now";
  setText($("hero-stats"), text);
  setText($("home-stat-books"), total.toLocaleString("en-US"));
  setText($("home-stat-copies"), available.toLocaleString("en-US"));
  $("home-stat-books")?.classList.remove("stat-loading");
  $("home-stat-copies")?.classList.remove("stat-loading");
}

function renderBooks() {
  const list = $("book-list");
  list.replaceChildren();
  const noun = collection === "eresources"
    ? (totalBooks === 1 ? " e-resource" : " e-resources")
    : (totalBooks === 1 ? " book" : " books");
  setText($("result-count"), "Showing " + books.length + " of " + totalBooks + noun);
  setText($("catalogue-title"), (collection === "eresources" ? "e-Resources" : "Book catalogue") + " (" + totalBooks + ")");
  $("catalogue-empty").hidden = totalBooks !== 0;
  const emptyText = $("catalogue-empty-text");
  if (emptyText) setText(emptyText, collection === "eresources"
    ? "No e-resources match your search yet." : "No books match your search yet.");
  if (!totalBooks) {
    setText($("message"), "");
    $("catalogue-more").hidden = true;
    return;
  }
  setText($("message"), "");
  books.forEach(book => list.append(bookCard(book)));
  const more = $("catalogue-more");
  more.hidden = books.length >= totalBooks;
  more.disabled = loadingMore;
  setText(more, loadingMore ? "Loading\u2026"
    : "Show " + Math.min(PAGE_SIZE, totalBooks - books.length) + " more ("
      + (totalBooks - books.length) + " remaining)");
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
  /* Some stored cover URLs answer 200 with a blank/1px image, which
     never fires "error" and leaves a blank panel. Treat a decoded
     image with no real size as missing and show the titled fallback. */
  cover.addEventListener("load", () => {
    if (cover.naturalWidth <= 1 || cover.naturalHeight <= 1) cover.replaceWith(fallback());
  });
  return cover;
}

/* Read / Download links for e-resources (e-books, e-journals, e-magazines,
   e-newspapers, e-thesis). Signed-in users open the resource in a new tab;
   guests only see a sign-in prompt - the backend never sends them the URLs. */
function safeResourceUrl(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch (_) {
    return null;
  }
}

/* Mirror of the backend rule: a Download button must mean a file.
   Publisher/journal portal landing pages (often stored in both URL
   fields) download nothing, so they stay access links only. */
function isDirectDownloadUrl(contentUrl, downloadUrl) {
  if (!downloadUrl) return false;
  const strip = (u) => u.replace(/\/+$/, "").toLowerCase();
  if (contentUrl && strip(contentUrl) === strip(downloadUrl)) return false;
  try {
    const url = new URL(downloadUrl);
    const path = url.pathname.toLowerCase();
    const query = url.search.toLowerCase();
    if (/\.(pdf|epub3?(\.images)?|mobi|azw3|txt|rtf|doc|docx|odt|xls|xlsx|ppt|pptx|csv|zip)$/.test(path)) return true;
    if (/\/(download|downloads|fulltext|full-text|bitstream)\//.test(path)
        || path.includes("/doi/pdf/") || path.includes("/doi/epub/")
        || path.endsWith("/pdf")) return true;
    return /(^|[?&])(download=(1|true)|format=(pdf|epub)|filename=[^&]*\.(pdf|epub|mobi|docx?|zip))(&|$)/.test(query);
  } catch (_) { return false; }
}

function resourceLinks(book) {
  const row = el("div", "resource-links");
  const recordUrl = safeResourceUrl(book.contentUrl);
  const fileUrl = safeResourceUrl(book.downloadUrl);
  /* Guests receive availability flags only - the backend strips the
     URLs from public responses. Reading/downloading needs sign-in. */
  const hasRecord = book.contentAvailable ?? !!recordUrl;
  const hasFile = fileUrl
    ? isDirectDownloadUrl(recordUrl, fileUrl)
    : (book.downloadAvailable ?? false);
  const category = String(book.categoryName || "").toLowerCase();
  const recordLabel = category === "e-thesis" ? "Open thesis record"
    : category === "e-journals" ? "Open journal / article"
    : category === "e-books" || category.startsWith("e-books:") ? "Read online"
    : "Open resource";

  async function openResource(kind, knownUrl, button) {
    if (!hasToken()) {
      showToast("Sign in first to read or download e-resources.");
      $("sign-in-button")?.click();
      return;
    }
    if (knownUrl) { window.open(knownUrl, "_blank", "noopener,noreferrer"); return; }
    /* Detail view data comes from the public endpoint (URLs stripped),
       so fetch the link from the authenticated endpoint on click. */
    const tab = window.open("", "_blank");
    button.disabled = true;
    try {
      const links = await api("/books/" + encodeURIComponent(book.id) + "/resource-links");
      const url = safeResourceUrl(kind === "download" ? links.downloadUrl : links.contentUrl);
      if (!url) throw new Error("This e-resource has no link yet.");
      if (tab) tab.location.href = url;
      else window.open(url, "_blank", "noopener,noreferrer");
    } catch (error) {
      if (tab) tab.close();
      showToast("Could not open e-resource: " + error.message);
    } finally { button.disabled = false; }
  }

  if (hasRecord) {
    const record = el("button", "btn btn-secondary",
      hasToken() ? recordLabel : "Sign in to read");
    record.type = "button";
    record.addEventListener("click", () => openResource("read", recordUrl, record));
    row.append(record);
  }
  if (hasFile) {
    const download = el("button", "btn btn-secondary",
      hasToken() ? "Download full text" : "Sign in to download");
    download.type = "button";
    download.addEventListener("click", () => openResource("download", fileUrl, download));
    row.append(download);
  }
  if (hasRecord && !hasFile && category === "e-journals") {
    row.append(el("span", "resource-unavailable",
      "Publisher access — download from the article page"));
  }
  if (!row.children.length && isEresource(book)) {
    /* No content/download URL in the data for this record: say so
       instead of leaving a blank gap where Read/Download would be. */
    row.append(el("span", "resource-unavailable", "Link not available yet"));
  }
  return row.children.length ? row : null;
}

/* Book detail dialog: full bibliographic data plus the copy tracker -
   every copy with its accession number and live status. Data comes from
   the public detail endpoint, which guests may also read. */
/* Detail responses cached for the session: reopening a book is instant
   and does not re-hit the (cross-region) database. Measured live
   2026-12-18, an uncached detail fetch took ~2.2 s, so cards also
   prefetch on hover/focus - by click time the copies are usually
   already here and no "Loading copy details..." shows at all.
   Cached entries older than the backend's 20 s TTL revalidate in the
   background (stale-while-revalidate): the dialog paints instantly,
   then copy status refreshes in place if it changed. */
const detailCache = new Map();
const detailInflight = new Map();
const DETAIL_TTL_MS = 20000;
let openDetailId = null;

function fetchBookDetail(book) {
  const pending = detailInflight.get(book.id);
  if (pending) return pending;
  const request = api("/public/books/" + encodeURIComponent(book.id))
    .then(detail => {
      const entry = {
        book: detail.book || book,
        copies: Array.isArray(detail.copies) ? detail.copies : [],
        savedAt: Date.now()
      };
      detailCache.set(book.id, entry);
      return entry;
    })
    .finally(() => detailInflight.delete(book.id));
  detailInflight.set(book.id, request);
  return request;
}

function prefetchBookDetail(book) {
  const cached = detailCache.get(book.id);
  if (cached && Date.now() - cached.savedAt < DETAIL_TTL_MS) return;
  /* Best-effort: a failed prefetch just means the click fetches. */
  fetchBookDetail(book).catch(() => {});
}

function renderBookDetail(body, info, copies) {
  body.replaceChildren(
    coverNode(info, "cover detail-cover"),
    el("span", "tag", info.categoryName || "Library book"),
    el("h3", null, info.title || "Untitled book"));
  body.append(el("p", "book-author", "Author: " + (Array.isArray(info.authors) && info.authors.length
    ? info.authors.map(author => author.name).join(", ") : "Not specified")));
  body.append(
    el("p", "book-isbn", "ISBN: " + (info.isbn || "Not available")),
    el("p", null, "Category: " + (info.categoryName || "Not specified")),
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
  if (!isStaff() && copies.length) {
    /* Available copy -> borrow request (staff approve at desk);
       no copy available -> reservation queue only. */
    const action = available > 0
      ? el("button", "btn", "Request to borrow")
      : el("button", "btn btn-secondary", "Reserve this book");
    action.type = "button";
    action.addEventListener("click", async () => {
      const ok = available > 0 ? await requestBorrow(info, action) : await reserveBook(info, action);
      if (ok) closeDialog($("book-dialog"));
    });
    body.append(action);
  }
}

async function openBookDetail(book) {
  const dialog = $("book-dialog");
  const body = $("book-detail-body");
  if (!dialog || !body) return;
  openDetailId = book.id;
  const cached = detailCache.get(book.id);
  if (cached) {
    /* Instant paint from cache/prefetch; revalidate behind it when
       stale so copy status never sits wrong for long. */
    renderBookDetail(body, cached.book || book, cached.copies);
    openDialog(dialog);
    if (Date.now() - cached.savedAt >= DETAIL_TTL_MS) {
      fetchBookDetail(book).then(entry => {
        if (openDetailId === book.id && dialog.hasAttribute("open")) {
          renderBookDetail(body, entry.book, entry.copies);
        }
      }).catch(() => { /* cached copies stay; next open retries */ });
    }
    return;
  }
  renderBookDetail(body, book, null);
  openDialog(dialog);
  try {
    const entry = await fetchBookDetail(book);
    if (openDetailId === book.id) renderBookDetail(body, entry.book, entry.copies);
  } catch (error) {
    if (openDetailId === book.id) {
      body.append(el("p", null, "Could not load copy details: " + error.message));
    }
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
  /* The title is a real button so keyboard users can open Details
     (the whole-card click is mouse-only). */
  /* Prefetch copy details while the pointer/keyboard focus is on the
     card, so the click opens a ready dialog instead of a spinner. */
  card.addEventListener("pointerenter", () => prefetchBookDetail(book));
  card.addEventListener("focusin", () => prefetchBookDetail(book));
  const titleButton = el("button", "book-title-button", book.title || "Untitled book");
  titleButton.type = "button";
  titleButton.setAttribute("aria-label", "Details for " + (book.title || "Untitled book"));
  titleButton.addEventListener("click", () => openBookDetail(book));
  const heading = el("h3");
  heading.append(titleButton);
  card.append(
    el("span", "tag", book.categoryName || "Library book"),
    heading,
    el("p", "book-author", "Author: " + (Array.isArray(book.authors) && book.authors.length
      ? book.authors.map(author => author.name).join(", ") : "Not specified")),
    el("p", "book-isbn", "ISBN: " + (book.isbn || "Not available")),
    el("p", null, "Publication year: " + (book.publicationYear || "Not specified")));
  const availability = availabilityOf(book);
  card.append(el("span", "availability-badge" + (book.availableCopies > 0 ? " is-available" : " is-unavailable"),
    availability || "Availability: check details"));
  const cardLinks = resourceLinks(book);
  if (cardLinks) card.append(cardLinks);
  if (!isStaff() && !isEresource(book) && book.totalCopies > 0) {
    const canBorrow = book.availableCopies > 0;
    const action = el("button", canBorrow ? "btn" : "btn btn-secondary",
      canBorrow ? "Request to borrow" : "Reserve");
    action.type = "button";
    action.addEventListener("click", () => canBorrow ? requestBorrow(book, action) : reserveBook(book, action));
    card.append(action);
  }
  if (isStaff()) {
    const remove = el("button", "btn btn-danger", "Delete");
    remove.type = "button";
    remove.addEventListener("click", () => deleteBook(book, remove));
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
  /* Advanced search stays visible in BOTH collections (Rakib
     2026-12-18: option gayeb). It used to be hidden in e-Resources
     mode, which read as the feature being removed. */
  const toggle = $("advanced-toggle");
  if (toggle) toggle.hidden = false;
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
    } catch (_) {
      /* Visible, retryable failure instead of a silently empty dropdown:
         reopening the panel (or focusing the select) tries again. */
      select.replaceChildren(new Option(allLabel, ""),
        new Option("Failed to load — click to retry", ""));
      select.options[1].disabled = true;
      return false;
    }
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

function catalogueParams(page) {
  const params = new URLSearchParams();
  const search = $("search-input").value.trim();
  if (search) params.set("search", search);
  params.set("collection", collection);
  if (activeCategory !== "All") params.set("categoryName", activeCategory);
  if (advanced) {
    if (advanced.author) params.set("author", advanced.author);
    if (advanced.isbn) params.set("isbn", advanced.isbn);
    /* Category options are physical categories; only apply there. */
    if (advanced.categoryId && collection === "physical") params.set("categoryId", advanced.categoryId);
    if (advanced.publisherId) params.set("publisherId", advanced.publisherId);
    if (advanced.availableOnly) params.set("availableOnly", "true");
    if (advanced.sort) params.set("sort", advanced.sort);
    else if (collection === "eresources") params.set("sort", "eresources");
  } else if (collection === "eresources") {
    params.set("sort", "eresources");
  }
  params.set("page", String(page));
  params.set("size", String(PAGE_SIZE));
  return params;
}

async function fetchPage(page, timeoutMs) {
  const base = hasToken() ? "/books/search" : "/public/books/search";
  const requestOptions = timeoutMs ? { timeoutMs } : {};
  try {
    const result = await api(base + "?" + catalogueParams(page).toString(), requestOptions);
    if (!result || !Array.isArray(result.content)) throw new Error("Unexpected API response");
    return result;
  } catch (error) {
    /* A timeout/network failure means the backend is still waking:
       retrying the heavy full-list fallback would only hang again.
       The fallback is for a real HTTP error (or unexpected payload
       shape) from the search endpoint. */
    if (error.code === "TIMEOUT" || error instanceof TypeError) throw error;
    // Fallback: the plain list endpoint returns an array. Slice the
    // requested page client-side so the catalogue still shows books
    // if the paged search endpoint is failing.
    const params = catalogueParams(page);
    params.delete("page"); params.delete("size");
    params.delete("collection"); params.delete("categoryName"); params.delete("sort");
    const listBase = hasToken() ? "/books" : "/public/books";
    const all = await api(listBase + "?" + params.toString(), requestOptions);
    if (!Array.isArray(all)) throw error;
    const filtered = all.filter(book => {
      const name = (book.categoryName || "").toLowerCase();
      return collection === "eresources" ? name.startsWith("e-") : !name.startsWith("e-");
    }).filter(book => activeCategory === "All" || book.categoryName === activeCategory);
    return {
      content: filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
      totalElements: filtered.length
    };
  }
}

export async function loadBooks() {
  const seq = ++loadSeq;
  const epoch = authEpoch;
  syncCollectionFromHash();
  syncCollectionHeading();
  updateAdvancedVisibility();
  const paramsKey = catalogueParams(0).toString();
  const cacheKey = (hasToken() ? "member." : "guest.") + paramsKey;
  const cached = cacheRead(cacheKey);
  const hasCachedBooks = Array.isArray(cached?.books) && cached.books.length > 0;
  const retryButton = $("catalogue-retry");
  if (retryButton) retryButton.hidden = true;

  if (hasCachedBooks) {
    /* Instant real books from the last visit; fresh data replaces them. */
    books = cached.books.map(sanitizedBook);
    totalBooks = Number(cached.totalBooks ?? books.length);
    nextPage = 1;
    if (!categoryNames?.length) categoryNames = cachedCategoryNames() || [];
    renderAdvancedSummary();
    renderChips();
    renderBooks();
    setText($("message"), "Showing saved catalogue \u2014 updating from the library server\u2026");
    renderHeroStats();
  } else {
    setText($("result-count"), "Waking server\u2026");
    showSkeletons();
    renderHeroStats();
  }

  const startedAt = Date.now();
  const wakingMessage = () => {
    const seconds = Math.floor((Date.now() - startedAt) / 1000);
    return hasCachedBooks
      ? "Showing saved catalogue \u2014 the library server is waking up, retrying automatically\u2026"
      : "The library server is waking up \u2014 this can take up to about 60 seconds"
        + (seconds >= 3 ? " (" + seconds + "s)" : "") + "\u2026";
  };
  if (!hasCachedBooks) setText($("message"), wakingMessage());
  const ticker = setInterval(() => {
    if (seq === loadSeq && epoch === authEpoch) setText($("message"), wakingMessage());
  }, 1000);

  const { timeouts, backoffs } = coldStartTiming();
  try {
    for (let attempt = 0; attempt < timeouts.length; attempt++) {
      try {
        const [result] = await Promise.all([
          fetchPage(0, timeouts[attempt]),
          loadCategoryNames(Math.min(timeouts[attempt], 15000))
        ]);
        if (seq !== loadSeq || epoch !== authEpoch) return; /* superseded, or auth changed mid-load */
        books = result.content;
        totalBooks = Number(result.totalElements ?? books.length);
        nextPage = 1;
        cacheWrite(cacheKey, {
          books: books.map(sanitizedBook), totalBooks
        });
        syncCollectionFromHash();
        syncCollectionHeading();
        updateAdvancedVisibility();
        renderAdvancedSummary();
        renderChips();
        renderHeroStats();
        renderBooks();
        return;
      } catch (error) {
        if (seq !== loadSeq || epoch !== authEpoch) return;
        console.error("Catalogue load attempt " + (attempt + 1) + " failed:", error);
        if (attempt < timeouts.length - 1) {
          setText($("message"), wakingMessage());
          if (!hasCachedBooks) setText($("result-count"), "Waking server\u2026");
          await sleepMs(backoffs[attempt] ?? 2000);
          if (seq !== loadSeq || epoch !== authEpoch) return;
        }
      }
    }
    /* Budget spent (~60s): stop, explain, offer Retry. Saved books, if
       any, stay on screen instead of being wiped to an empty grid. */
    if (hasCachedBooks) {
      renderBooks();
      setText($("message"),
        "Showing saved catalogue \u2014 could not update yet. The library server may still be waking up; please retry in a moment.");
    } else {
      books = [];
      totalBooks = 0;
      $("book-list").replaceChildren();
      $("catalogue-more").hidden = true;
      $("catalogue-empty").hidden = true;
      setText($("result-count"), "Unavailable");
      setText($("message"),
        "Could not load the catalogue after about 60 seconds. The library server may still be waking up \u2014 please retry.");
    }
    if (retryButton) {
      retryButton.hidden = false;
      retryButton.onclick = () => { retryButton.hidden = true; loadBooks(); };
    }
  } finally {
    clearInterval(ticker);
  }
}

async function loadMoreBooks() {
  if (loadingMore || books.length >= totalBooks) return;
  const seq = loadSeq;
  const epoch = authEpoch;
  loadingMore = true;
  renderBooks();
  try {
    const result = await fetchPage(nextPage, 30000);
    if (seq !== loadSeq || epoch !== authEpoch) return;
    const seen = new Set(books.map(book => book.id));
    books = books.concat(result.content.filter(book => !seen.has(book.id)));
    totalBooks = Number(result.totalElements ?? totalBooks);
    nextPage += 1;
  } catch (error) {
    if (seq === loadSeq && epoch === authEpoch) setText($("message"), "Could not load more: " + error.message);
  } finally {
    loadingMore = false;
    if (seq === loadSeq && epoch === authEpoch) renderBooks();
  }
}

/* Guard + busy state so a click never looks dead: guests get a sign-in
   prompt, unlinked accounts a member-link message, and while the API
   wakes (Render free tier can take a minute) the button says Sending…
   Errors toast where the user is looking, not only in #message far up
   the page. Returns true only on success. */
function borrowGuard() {
  if (!hasToken()) {
    /* Guests are view-only: open the sign-in dialog where they are
       looking. A toast alone renders under the modal book dialog and
       is never seen, so close the dialog first (same pattern as the
       e-resource sign-in prompt). */
    showToast("Sign in first to borrow or reserve a book.");
    closeDialog($("book-dialog"));
    $("sign-in-button")?.click();
    return false;
  }
  if (!state.me?.memberId) {
    showToast("Your account has no linked library membership yet — ask the desk to link your member record.");
    return false;
  }
  return true;
}

async function withBusy(button, label, work) {
  const original = button ? button.textContent : null;
  if (button) { button.disabled = true; button.textContent = label; }
  try { return await work(); }
  finally { if (button) { button.disabled = false; button.textContent = original; } }
}

async function requestBorrow(book, button) {
  if (!borrowGuard()) return false;
  if (button?.disabled) return false;
  /* One click used to send the request immediately, so an accidental
     click (or a double click) created a real pending request with no
     chance to back out. Confirm first, then keep the button disabled
     after success so the same book cannot be requested twice. */
  const confirmed = await confirmAction(
    "Request to borrow \"" + (book.title || "this book")
    + "\"? Staff will review it at the desk.", "primary");
  if (!confirmed) return false;
  const sent = await withBusy(button, "Sending request…", async () => {
    try {
      await api("/borrow-requests", { method: "POST", body: JSON.stringify({ bookId: book.id }) });
      showToast("Borrow request sent for \"" + (book.title || "this book") + "\". Staff will approve it at the desk.");
      emit("my-library:reload");
      return true;
    } catch (error) {
      showToast("Borrow request failed: " + error.message);
      setText($("message"), "Borrow request failed: " + error.message);
      return false;
    }
  });
  if (sent && button) { button.disabled = true; button.textContent = "Request sent"; }
  return sent;
}

async function reserveBook(book, button) {
  if (!borrowGuard()) return false;
  return withBusy(button, "Reserving…", async () => {
    try {
      await api("/reservations", { method: "POST", body: JSON.stringify({ bookId: book.id }) });
      showToast("Reservation placed for \"" + (book.title || "this book") + "\".");
      emit("my-library:reload");
      return true;
    } catch (error) {
      showToast("Reserve failed: " + error.message);
      setText($("message"), "Reserve failed: " + error.message);
      return false;
    }
  });
}

async function deleteBook(book, button) {
  const copies = Number(book.totalCopies) || 0;
  if (!await confirmAction("Permanently delete \"" + (book.title || "this book")
    + "\" (ISBN " + (book.isbn || "not available") + ")? "
    + (copies > 0
      ? "Its " + copies + (copies === 1 ? " copy" : " copies")
        + " will also be deleted. "
      : "")
    + "This cannot be undone. Books with borrowing, reservation or "
    + "borrow-request history cannot be deleted.")) return;
  const deleted = await withBusy(button, "Deleting\u2026", async () => {
    try {
      await api("/books/" + encodeURIComponent(book.id), { method: "DELETE" });
      return true;
    } catch (error) {
      /* Toast, not only the page message line: that line sits above
         the catalogue, off-screen from the card staff clicked, so a
         refused delete looked like the button did nothing. */
      showToast("Delete failed: " + error.message);
      setText($("message"), "Delete failed: " + error.message);
      return false;
    }
  });
  if (!deleted) return;
  try {
    showToast("Deleted \"" + (book.title || "book") + "\".");
    /* Drop the card + counts immediately and clear saved catalogue/
       stats, otherwise the deleted book and old totals came back
       from the cold-start cache. */
    books = books.filter(b => b.id !== book.id);
    detailCache.delete(book.id);
    totalBooks = Math.max(0, totalBooks - 1);
    statsCache.clear();
    try {
      Object.keys(localStorage)
        .filter(key => key.startsWith(CACHE_PREFIX))
        .forEach(key => localStorage.removeItem(key));
    } catch (_) { /* cache is best-effort */ }
    renderBooks();
    renderHeroStats();
    await loadBooks();
  } catch (_) { /* card already removed; reload is best-effort */ }
}

/* Logout: don't carry the previous session's search/filter into the next. */
export function resetCatalogueSearch() {
  clearAdvanced();
  if ($("search-input")) $("search-input").value = "";
  activeCategory = "All";
}

export function initCatalogue() {
  $("book-dialog-close")?.addEventListener("click", () => closeDialog($("book-dialog")));
  /* Native <dialog> Escape (cancel) is not reliable in every embed, so
     close explicitly; the dialog is height-capped with its own scroll
     and a sticky head, so Close is always on screen. */
  $("book-dialog")?.addEventListener("keydown", event => {
    if (event.key === "Escape") { event.preventDefault(); closeDialog($("book-dialog")); }
  });
  /* Auth changed: invalidate in-flight loads and, when the new session
     is not staff, strip staff controls from the DOM synchronously —
     before any async reload — so a guest never sees the Add-a-book
     form or Delete buttons left over from an admin session. */
  on("auth:changed", () => {
    authEpoch++;
    if (!isStaff()) {
      const panel = $("admin-panel");
      if (panel) panel.hidden = true;
      document.querySelectorAll("#book-list .btn-danger").forEach(node => node.remove());
    }
  });
  window.addEventListener("hashchange", () => {
    if (window.location.hash !== ""
        && !/^#\/(catalogue|eresources)(\/|$)/.test(window.location.hash)) return;
    if (syncCollectionFromHash()) {
      syncCollectionHeading();
      updateAdvancedVisibility();
      loadBooks();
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
  ["adv-category", "adv-publisher"].forEach(id =>
    $(id)?.addEventListener("focus", () => loadAdvancedOptions()));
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
  $("catalogue-more").addEventListener("click", loadMoreBooks);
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
