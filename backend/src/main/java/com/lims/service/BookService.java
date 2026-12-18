package com.lims.service;

import com.lims.dto.BookDetailResponse;
import com.lims.dto.BookRequest;
import com.lims.dto.BookResponse;
import com.lims.entity.Author;
import com.lims.entity.Book;
import com.lims.entity.Category;
import com.lims.entity.Publisher;
import com.lims.repository.AuthorRepository;
import com.lims.repository.BookCopyRepository;
import com.lims.repository.BookRepository;
import com.lims.repository.CategoryRepository;
import com.lims.repository.PublisherRepository;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Service
@Transactional
public class BookService {
    private final BookRepository books;
    private final CategoryRepository categories;
    private final PublisherRepository publishers;
    private final AuthorRepository authors;
    private final BookCopyRepository copies;
    private final JdbcTemplate jdbc;
    private final PublicCatalogCache publicCache;

    public BookService(BookRepository books, CategoryRepository categories,
                       PublisherRepository publishers, AuthorRepository authors,
                       BookCopyRepository copies, JdbcTemplate jdbc,
                       PublicCatalogCache publicCache) {
        this.books = books;
        this.categories = categories;
        this.publishers = publishers;
        this.authors = authors;
        this.copies = copies;
        this.jdbc = jdbc;
        this.publicCache = publicCache;
    }

    @Transactional(readOnly = true)
    public List<BookResponse> findAll(String search) {
        return findAll(search, null, null, null, null, false);
    }

    @Transactional(readOnly = true)
    public List<BookResponse> findAll(String search, String author, String isbn,
                                      Long categoryId, Long publisherId, boolean availableOnly) {
        String searchText = escapeLike(blankToNull(search));
        String authorText = escapeLike(blankToNull(author));
        String isbnText = normalizeIsbn(isbn);
        List<Book> result;
        if (authorText == null && isbnText == null && categoryId == null && publisherId == null && !availableOnly) {
            // Plain list, or title/ISBN/author search (the hero search box
            // promises all three, so it must not stop at title/ISBN).
            result = searchText == null
                ? books.findAll()
                : books.searchBooks(searchText, null, null, null, null);
        } else if (availableOnly) {
            result = books.searchAvailableBooks(searchText, authorText, isbnText, categoryId, publisherId);
        } else {
            result = books.searchBooks(searchText, authorText, isbnText, categoryId, publisherId);
        }
        return toResponses(result);
    }

    /**
     * One page of the catalogue in ONE SQL query: category, publisher,
     * authors (GROUP_CONCAT) and copy counts are joined in, and the total
     * comes from a window count. The old JPA path needed ~6 sequential
     * round trips (page + count + lazy category/publisher/authors +
     * grouped copy counts), which dominated load time when the database
     * is in another region. Filters mirror findAll, plus the catalogue
     * collection split (physical vs e-Resources, by category name) and
     * the category-chip name filter, so the frontend never has to
     * download the whole catalogue to filter it client-side.
     */
    @Transactional(readOnly = true)
    public Page<BookResponse> search(String search, String author, String isbn,
                                     Long categoryId, Long publisherId, boolean availableOnly,
                                     Pageable pageable) {
        return search(search, author, isbn, categoryId, publisherId, availableOnly,
            null, null, null, pageable);
    }

    @Transactional(readOnly = true)
    public Page<BookResponse> search(String search, String author, String isbn,
                                     Long categoryId, Long publisherId, boolean availableOnly,
                                     String collection, String categoryName, String sort,
                                     Pageable pageable) {
        int page = Math.max(0, pageable.getPageNumber());
        int size = Math.min(100, Math.max(1, pageable.getPageSize()));
        StringBuilder where = new StringBuilder(" WHERE 1 = 1");
        List<Object> args = new ArrayList<>();
        String searchText = blankToNull(search);
        if (searchText != null) {
            where.append(" AND (LOWER(b.title) LIKE LOWER(?) ESCAPE '!'"
                + " OR LOWER(b.isbn) LIKE LOWER(?) ESCAPE '!'"
                + " OR EXISTS (SELECT 1 FROM book_authors ba JOIN authors a ON a.author_id = ba.author_id"
                + " WHERE ba.book_id = b.book_id AND LOWER(a.author_name) LIKE LOWER(?) ESCAPE '!'))");
            String like = "%" + escapeLike(searchText) + "%";
            args.add(like); args.add(like); args.add(like);
        }
        String authorText = blankToNull(author);
        if (authorText != null) {
            where.append(" AND EXISTS (SELECT 1 FROM book_authors ba JOIN authors a"
                + " ON a.author_id = ba.author_id WHERE ba.book_id = b.book_id"
                + " AND LOWER(a.author_name) LIKE LOWER(?) ESCAPE '!')");
            args.add("%" + escapeLike(authorText) + "%");
        }
        String isbnText = normalizeIsbn(isbn);
        if (isbnText != null) {
            where.append(" AND REPLACE(REPLACE(b.isbn, '-', ''), ' ', '') = ?");
            args.add(isbnText);
        }
        if (categoryId != null) { where.append(" AND b.category_id = ?"); args.add(categoryId); }
        if (publisherId != null) { where.append(" AND b.publisher_id = ?"); args.add(publisherId); }
        String collectionText = blankToNull(collection);
        if ("eresources".equalsIgnoreCase(collectionText)) {
            where.append(" AND LOWER(c.category_name) LIKE 'e-%'");
        } else if ("physical".equalsIgnoreCase(collectionText)) {
            where.append(" AND LOWER(c.category_name) NOT LIKE 'e-%'");
        }
        String categoryText = blankToNull(categoryName);
        if (categoryText != null) {
            if ("e-Books".equals(categoryText)) {
                // The e-Books chip also covers the per-department
                // "E-Books: <dept>" categories.
                where.append(" AND (c.category_name = 'e-Books'"
                    + " OR c.category_name LIKE 'E-Books:%')");
            } else {
                where.append(" AND c.category_name = ?");
                args.add(categoryText);
            }
        }
        if (availableOnly) where.append(" AND COALESCE(cc.available_copies, 0) > 0");

        String from = " FROM books b JOIN categories c ON c.category_id = b.category_id"
            + " LEFT JOIN publishers p ON p.publisher_id = b.publisher_id"
            + " LEFT JOIN (SELECT book_id, COUNT(*) AS total_copies,"
            + " SUM(copy_status = 'AVAILABLE' AND condition_status <> 'DAMAGED')"
            + " AS available_copies"
            + " FROM book_copies GROUP BY book_id) cc ON cc.book_id = b.book_id";
        String orderBy = switch (sort == null ? "" : sort) {
            case "title-asc" -> "b.title ASC, b.book_id ASC";
            case "title-desc" -> "b.title DESC, b.book_id ASC";
            case "year-asc" -> "(b.publication_year IS NULL), b.publication_year ASC, b.title ASC";
            case "year-desc" -> "(b.publication_year IS NULL), b.publication_year DESC, b.title ASC";
            // e-Resources: IIUC-subscribed databases (IIUC- ISBNs) first.
            case "eresources" -> "(b.isbn NOT LIKE 'IIUC-%'), b.book_id ASC";
            default -> "b.book_id ASC";
        };
        // Two plain queries (count + page) and one author lookup for the
        // page. The previous single query used GROUP_CONCAT with CHAR(30/31)
        // separators and a COUNT(*) OVER () window; on the production
        // MySQL that failed with a database error, so the catalogue showed
        // nothing even though the plain book list worked.
        // Count does not need the copies aggregate (a GROUP BY over every
        // copy) unless filtering by availability.
        String countFrom = availableOnly ? from
            : " FROM books b JOIN categories c ON c.category_id = b.category_id"
            + " LEFT JOIN publishers p ON p.publisher_id = b.publisher_id";
        Long count = jdbc.queryForObject(
            "SELECT COUNT(*) " + countFrom + where, Long.class, args.toArray());
        long total = count == null ? 0 : count;
        String sql = "SELECT b.book_id, b.isbn, b.title, b.edition, b.publication_year,"
            + " b.category_id, c.category_name, b.publisher_id, p.publisher_name,"
            + " b.cover_image_url, b.content_url, b.download_url,"
            + " COALESCE(cc.total_copies, 0) AS total_copies,"
            + " COALESCE(cc.available_copies, 0) AS available_copies"
            + from + where + " ORDER BY " + orderBy + " LIMIT ? OFFSET ?";
        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(size);
        // Long offset: a huge page number must return an empty page,
        // not overflow int and wrap to a negative OFFSET (500).
        pageArgs.add((long) page * size);
        List<BookResponse> rows = jdbc.query(sql, (rs, rowNum) -> mapBookRow(rs), pageArgs.toArray());
        return new PageImpl<>(withAuthors(rows), PageRequest.of(page, size), total);
    }

    /** Fill author summaries for one page of rows in a single query. */
    private List<BookResponse> withAuthors(List<BookResponse> rows) {
        if (rows.isEmpty()) return rows;
        String placeholders = String.join(",", rows.stream().map(r -> "?").toList());
        Map<Long, List<BookResponse.AuthorSummary>> byBook = new HashMap<>();
        jdbc.query(
            "SELECT ba.book_id, a.author_id, a.author_name FROM book_authors ba"
                + " JOIN authors a ON a.author_id = ba.author_id"
                + " WHERE ba.book_id IN (" + placeholders + ") ORDER BY a.author_name",
            rs -> {
                byBook.computeIfAbsent(rs.getLong("book_id"), k -> new ArrayList<>())
                    .add(new BookResponse.AuthorSummary(
                        rs.getLong("author_id"), rs.getString("author_name")));
            },
            rows.stream().map(BookResponse::id).toArray());
        return rows.stream().map(r -> new BookResponse(
            r.id(), r.isbn(), r.title(), r.edition(), r.publicationYear(),
            r.categoryId(), r.categoryName(), r.publisherId(), r.publisherName(),
            byBook.getOrDefault(r.id(), List.of()), r.coverImageUrl(),
            r.totalCopies(), r.availableCopies(), r.contentUrl(), r.downloadUrl())).toList();
    }

    private BookResponse mapBookRow(ResultSet rs) throws SQLException {
        long publisherId = rs.getLong("publisher_id");
        boolean publisherMissing = rs.wasNull();
        Integer year = rs.getObject("publication_year", Integer.class);
        return new BookResponse(
            rs.getLong("book_id"), rs.getString("isbn"), rs.getString("title"),
            rs.getString("edition"), year,
            rs.getLong("category_id"), rs.getString("category_name"),
            publisherMissing ? null : publisherId, rs.getString("publisher_name"),
            List.of(), rs.getString("cover_image_url"),
            rs.getLong("total_copies"), rs.getLong("available_copies"),
            rs.getString("content_url"), rs.getString("download_url"));
    }

    @Transactional(readOnly = true)
    public BookResponse findById(Long id) {
        return toResponse(getBook(id));
    }

    /** One book plus every copy with its live status (the copy tracker). */
    @Transactional(readOnly = true)
    public BookDetailResponse findDetail(Long id) {
        // Two queries total: book+category+publisher+authors (fetch join)
        // and its copies. Copy counts come from the copy list itself, so
        // no grouped-count query and no lazy-load round trips.
        Book book = books.findDetailById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Book not found"));
        List<BookDetailResponse.CopySummary> copyList = copies.findByBookId(id).stream()
            .map(copy -> new BookDetailResponse.CopySummary(
                copy.getId(), copy.getAccessionNumber(), copy.getCopyStatus(), copy.getConditionStatus()))
            .sorted(Comparator.comparing(BookDetailResponse.CopySummary::accessionNumber))
            .toList();
        long available = copyList.stream()
            .filter(copy -> "AVAILABLE".equals(copy.copyStatus())
                && !"DAMAGED".equals(copy.conditionStatus())).count();
        Map<Long, long[]> counts = Map.of(id, new long[]{copyList.size(), available});
        return new BookDetailResponse(toResponse(book, counts), copyList);
    }

    public BookResponse create(BookRequest request) {
        if (books.existsByIsbn(request.isbn().trim())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "ISBN already exists");
        }
        Book book = new Book();
        applyRequest(book, request);
        BookResponse created = toResponse(books.save(book));
        publicCache.invalidate();
        return created;
    }

    public BookResponse update(Long id, BookRequest request) {
        Book book = getBook(id);
        if (books.existsByIsbnAndIdNot(request.isbn().trim(), id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "ISBN already exists");
        }
        applyRequest(book, request);
        BookResponse updated = toResponse(books.save(book));
        publicCache.invalidate();
        return updated;
    }

    /**
     * Delete a book together with its copies and author links.
     *
     * The old implementation deleted only the books row, so the
     * book_copies foreign key rejected every book that had copies -
     * which is nearly every real book, including the Sample Author
     * duplicate (ACC-0001/ACC-0002) staff tried to remove on
     * 2026-12-18. Copies and author links are part of the book and
     * go with it; circulation history is not. A book with borrowing,
     * reservation or borrow-request records is refused with a 409
     * naming the exact blocker counts, so history is never silently
     * destroyed and staff can see why the delete did not happen.
     */
    public void delete(Long id) {
        Book book = getBook(id);
        Map<String, Object> history = jdbc.queryForMap(
            "SELECT"
            + " (SELECT COUNT(*) FROM borrowings br"
            + "   JOIN book_copies bc ON bc.copy_id = br.copy_id"
            + "   WHERE bc.book_id = ?) AS borrowings,"
            + " (SELECT COUNT(*) FROM reservations WHERE book_id = ?)"
            + "   AS reservations,"
            + " (SELECT COUNT(*) FROM borrow_requests WHERE book_id = ?)"
            + "   AS borrow_requests",
            id, id, id);
        long borrowings = countOf(history, "borrowings");
        long reservations = countOf(history, "reservations");
        long borrowRequests = countOf(history, "borrow_requests");
        if (borrowings > 0 || reservations > 0 || borrowRequests > 0) {
            List<String> blockers = new ArrayList<>();
            if (borrowings > 0) blockers.add(borrowings + " borrowing record(s)");
            if (reservations > 0) blockers.add(reservations + " reservation(s)");
            if (borrowRequests > 0) blockers.add(borrowRequests + " borrow request(s)");
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Cannot delete \"" + book.getTitle() + "\" (ISBN " + book.getIsbn()
                + "): it has " + String.join(", ", blockers)
                + ". Books with circulation history cannot be deleted.");
        }
        try {
            jdbc.update("DELETE FROM book_authors WHERE book_id = ?", id);
            jdbc.update("DELETE FROM book_copies WHERE book_id = ?", id);
            jdbc.update("DELETE FROM books WHERE book_id = ?", id);
        } catch (DataIntegrityViolationException ex) {
            // A history row landed between the count and the delete.
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Cannot delete \"" + book.getTitle() + "\" (ISBN " + book.getIsbn()
                + "): it has related circulation records. "
                + "Books with circulation history cannot be deleted.");
        }
        publicCache.invalidate();
    }

    private static long countOf(Map<String, Object> row, String key) {
        Object value = row.get(key);
        return value instanceof Number number ? number.longValue() : 0L;
    }

    private Book getBook(Long id) {
        return books.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Book not found"));
    }

    private void applyRequest(Book book, BookRequest request) {
        book.setIsbn(request.isbn().trim());
        book.setTitle(request.title().trim());
        book.setEdition(request.edition() == null ? null : request.edition().trim());
        book.setPublicationYear(request.publicationYear());
        book.setCoverImageUrl(request.coverImageUrl() == null ? null : request.coverImageUrl().trim());
        book.setContentUrl(request.contentUrl() == null ? null : request.contentUrl().trim());
        book.setDownloadUrl(request.downloadUrl() == null ? null : request.downloadUrl().trim());
        Category category = categories.findById(request.categoryId())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Category not found"));
        book.setCategory(category);
        Publisher publisher = request.publisherId() == null ? null : publishers.findById(request.publisherId())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Publisher not found"));
        book.setPublisher(publisher);
        if (request.authorIds() != null && authors != null) {
            Set<Author> resolved = new LinkedHashSet<>();
            for (Long authorId : request.authorIds()) {
                Author author = authors.findById(authorId)
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "Author not found: " + authorId));
                resolved.add(author);
            }
            book.setAuthors(resolved);
        }
    }

    private List<BookResponse> toResponses(List<Book> result) {
        Map<Long, long[]> counts = countsFor(result);
        return result.stream().map(book -> toResponse(book, counts)).toList();
    }

    /** bookId -> [totalCopies, availableCopies], fetched in one grouped query. */
    private Map<Long, long[]> countsFor(List<Book> result) {
        Map<Long, long[]> counts = new HashMap<>();
        if (result.isEmpty()) return counts;
        List<Long> ids = result.stream().map(Book::getId).toList();
        for (Object[] row : copies.countGroupedByBookIds(ids)) {
            Long bookId = (Long) row[0];
            String status = (String) row[1];
            String condition = (String) row[2];
            long n = (Long) row[3];
            long[] pair = counts.computeIfAbsent(bookId, key -> new long[2]);
            pair[0] += n;
            if ("AVAILABLE".equals(status) && !"DAMAGED".equals(condition)) pair[1] += n;
        }
        return counts;
    }

    private BookResponse toResponse(Book book) {
        return toResponse(book, countsFor(List.of(book)));
    }

    private BookResponse toResponse(Book book, Map<Long, long[]> counts) {
        Category category = book.getCategory();
        Publisher publisher = book.getPublisher();
        List<BookResponse.AuthorSummary> authorSummaries = book.getAuthors() == null
            ? List.of()
            : book.getAuthors().stream()
                .map(author -> new BookResponse.AuthorSummary(author.getId(), author.getName()))
                .sorted(Comparator.comparing(BookResponse.AuthorSummary::name))
                .toList();
        return new BookResponse(
            book.getId(), book.getIsbn(), book.getTitle(), book.getEdition(), book.getPublicationYear(),
            category.getId(), category.getName(),
            publisher == null ? null : publisher.getId(),
            publisher == null ? null : publisher.getName(),
            authorSummaries,
            book.getCoverImageUrl(),
            counts.getOrDefault(book.getId(), new long[2])[0],
            counts.getOrDefault(book.getId(), new long[2])[1],
            book.getContentUrl(),
            book.getDownloadUrl()
        );
    }

    /** Advanced-search ISBNs are typed with hyphens/spaces as often as not;
        the repository compares against the stored ISBN stripped the same way. */
    private static String normalizeIsbn(String value) {
        String text = blankToNull(value);
        return text == null ? null : text.replace("-", "").replace(" ", "");
    }

    /* Escape LIKE wildcards in user input (ESCAPE '!' in the queries), so
       searching for "100%" or "a_b" matches literally instead of acting as
       a pattern that returns the whole catalogue. */
    static String escapeLike(String value) {
        return value == null ? null
            : value.replace("!", "!!").replace("%", "!%").replace("_", "!_");
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
