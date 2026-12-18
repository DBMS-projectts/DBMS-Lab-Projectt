package com.lims.controller;

import com.lims.dto.CopyConditionRequest;
import com.lims.dto.CopyRequest;
import com.lims.dto.CopyResponse;
import com.lims.dto.CopyStatusRequest;
import com.lims.entity.Book;
import com.lims.entity.BookCopy;
import com.lims.repository.BookCopyRepository;
import com.lims.repository.BookRepository;
import com.lims.service.PublicCatalogCache;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Set;

@RestController
@RequestMapping("/api/copies")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class BookCopyController {
    /** Statuses staff may set directly. BORROWED is only set by the issue procedure. */
    private static final Set<String> STAFF_STATUSES = Set.of("AVAILABLE", "DAMAGED", "LOST", "NOT_FOR_LOAN");
    private static final Set<String> CONDITIONS = Set.of("GOOD", "FAIR", "DAMAGED");

    private final BookCopyRepository copies;
    private final BookRepository books;
    private final JdbcTemplate jdbc;
    private final PublicCatalogCache publicCache;

    public BookCopyController(BookCopyRepository copies, BookRepository books, JdbcTemplate jdbc,
                              PublicCatalogCache publicCache) {
        this.copies = copies;
        this.books = books;
        this.jdbc = jdbc;
        this.publicCache = publicCache;
    }

    @GetMapping
    public List<CopyResponse> getCopies(@RequestParam(required = false) Long bookId) {
        List<BookCopy> result = bookId == null ? copies.findAll() : copies.findByBookId(bookId);
        return result.stream().map(this::toResponse).toList();
    }

    @GetMapping("/{id}")
    public CopyResponse getCopy(@PathVariable Long id) {
        return toResponse(findCopy(id));
    }

    @GetMapping("/by-accession/{accessionNumber}")
    public CopyResponse getByAccession(@PathVariable String accessionNumber) {
        BookCopy copy = copies.findByAccessionNumber(accessionNumber)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Copy not found"));
        return toResponse(copy);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CopyResponse createCopy(@Valid @RequestBody CopyRequest request) {
        Book book = books.findById(request.bookId())
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Book not found"));
        String accession = request.accessionNumber().trim();
        if (copies.existsByAccessionNumber(accession)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Accession number already exists");
        }
        String condition = request.conditionStatus() == null
            ? "GOOD"
            : request.conditionStatus().trim().toUpperCase();
        if (!CONDITIONS.contains(condition)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown condition: " + condition);
        }
        BookCopy copy = new BookCopy();
        copy.setBook(book);
        copy.setAccessionNumber(accession);
        // A copy created in DAMAGED condition must not start life as
        // AVAILABLE: availability counts would promise a copy the issue
        // procedure then refuses (the DAMAGED+AVAILABLE deadlock).
        copy.setCopyStatus("DAMAGED".equals(condition) ? "DAMAGED" : "AVAILABLE");
        copy.setConditionStatus(condition);
        copy.setShelfLocation(request.shelfLocation() == null
            || request.shelfLocation().isBlank()
            ? null : request.shelfLocation().strip());
        CopyResponse created = toResponse(copies.save(copy));
        publicCache.invalidate();
        return created;
    }

    @PutMapping("/{id}/status")
    public CopyResponse updateStatus(@PathVariable Long id, @Valid @RequestBody CopyStatusRequest request) {
        String status = request.status().trim().toUpperCase();
        if ("BORROWED".equals(status)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "BORROWED status is set by the issue flow and cannot be assigned manually");
        }
        if (!STAFF_STATUSES.contains(status)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown copy status: " + status);
        }
        BookCopy copy = findCopy(id);
        Integer onLoan = jdbc.queryForObject("""
            SELECT COUNT(*) FROM borrowings
            WHERE copy_id = ? AND return_date IS NULL
              AND borrowing_status IN ('ACTIVE', 'OVERDUE')
            """, Integer.class, id);
        if (onLoan != null && onLoan > 0) {
            // Flipping a loaned copy to AVAILABLE would let the issue
            // procedure hand it to a second member; LOST/DAMAGED while on
            // loan would corrupt the return flow. The return flow owns the
            // status until the book comes back.
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Copy is currently on loan; its status is managed by the return flow");
        }
        if ("AVAILABLE".equals(status) && "DAMAGED".equals(copy.getConditionStatus())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Copy condition is DAMAGED; repair it by setting the condition "
                    + "to GOOD or FAIR before making it available");
        }
        copy.setCopyStatus(status);
        if ("DAMAGED".equals(status)) copy.setConditionStatus("DAMAGED");
        CopyResponse updated = toResponse(copies.save(copy));
        publicCache.invalidate();
        return updated;
    }

    @PutMapping("/{id}/condition")
    public CopyResponse updateCondition(@PathVariable Long id,
                                        @Valid @RequestBody CopyConditionRequest request) {
        String condition = request.conditionStatus().trim().toUpperCase();
        if (!CONDITIONS.contains(condition)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown condition: " + condition);
        }
        BookCopy copy = findCopy(id);
        copy.setConditionStatus(condition);
        // Keep status and condition in step for the lendable pair, so a
        // copy can never sit at AVAILABLE+DAMAGED (counted as available
        // but refused at issue) or stay DAMAGED after repair. Copies on
        // loan keep BORROWED; the return trigger re-derives the status
        // from the condition when the book comes back.
        if ("DAMAGED".equals(condition) && "AVAILABLE".equals(copy.getCopyStatus())) {
            copy.setCopyStatus("DAMAGED");
        } else if (!"DAMAGED".equals(condition) && "DAMAGED".equals(copy.getCopyStatus())) {
            copy.setCopyStatus("AVAILABLE");
        }
        CopyResponse updated = toResponse(copies.save(copy));
        publicCache.invalidate();
        return updated;
    }

    private BookCopy findCopy(Long id) {
        return copies.findById(id)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Copy not found"));
    }

    private CopyResponse toResponse(BookCopy copy) {
        return new CopyResponse(
            copy.getId(),
            copy.getBook().getId(),
            copy.getBook().getTitle(),
            copy.getAccessionNumber(),
            copy.getCopyStatus(),
            copy.getConditionStatus(),
            copy.getShelfLocation()
        );
    }
}
