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
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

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

    public BookService(BookRepository books, CategoryRepository categories,
                       PublisherRepository publishers, AuthorRepository authors,
                       BookCopyRepository copies) {
        this.books = books;
        this.categories = categories;
        this.publishers = publishers;
        this.authors = authors;
        this.copies = copies;
    }

    @Transactional(readOnly = true)
    public List<BookResponse> findAll(String search) {
        return findAll(search, null, null, null, null, false);
    }

    @Transactional(readOnly = true)
    public List<BookResponse> findAll(String search, String author, String isbn,
                                      Long categoryId, Long publisherId, boolean availableOnly) {
        String searchText = blankToNull(search);
        String authorText = blankToNull(author);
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

    @Transactional(readOnly = true)
    public Page<BookResponse> search(String search, String author, String isbn,
                                     Long categoryId, Long publisherId, boolean availableOnly,
                                     Pageable pageable) {
        String searchText = blankToNull(search);
        String authorText = blankToNull(author);
        String isbnText = normalizeIsbn(isbn);
        Page<Book> page = availableOnly
            ? books.searchAvailableBooks(searchText, authorText, isbnText, categoryId, publisherId, pageable)
            : books.searchBooks(searchText, authorText, isbnText, categoryId, publisherId, pageable);
        // One grouped count query for the whole page, not one per book.
        Map<Long, long[]> counts = countsFor(page.getContent());
        return page.map(book -> toResponse(book, counts));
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
            .filter(copy -> "AVAILABLE".equals(copy.copyStatus())).count();
        Map<Long, long[]> counts = Map.of(id, new long[]{copyList.size(), available});
        return new BookDetailResponse(toResponse(book, counts), copyList);
    }

    public BookResponse create(BookRequest request) {
        if (books.existsByIsbn(request.isbn().trim())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "ISBN already exists");
        }
        Book book = new Book();
        applyRequest(book, request);
        return toResponse(books.save(book));
    }

    public BookResponse update(Long id, BookRequest request) {
        Book book = getBook(id);
        if (books.existsByIsbnAndIdNot(request.isbn().trim(), id)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "ISBN already exists");
        }
        applyRequest(book, request);
        return toResponse(books.save(book));
    }

    public void delete(Long id) {
        Book book = getBook(id);
        try {
            books.delete(book);
            books.flush();
        } catch (DataIntegrityViolationException ex) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "This book has related copies, reservations or borrowing records and cannot be deleted");
        }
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
            long n = (Long) row[2];
            long[] pair = counts.computeIfAbsent(bookId, key -> new long[2]);
            pair[0] += n;
            if ("AVAILABLE".equals(status)) pair[1] += n;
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

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }
}
