package com.lims.repository;

import com.lims.entity.BookCopy;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface BookCopyRepository extends JpaRepository<BookCopy, Long> {

    @Override
    @EntityGraph(attributePaths = "book")
    List<BookCopy> findAll();

    @Override
    @EntityGraph(attributePaths = "book")
    Optional<BookCopy> findById(Long id);

    @EntityGraph(attributePaths = "book")
    List<BookCopy> findByBookId(Long bookId);

    @EntityGraph(attributePaths = "book")
    Optional<BookCopy> findByAccessionNumber(String accessionNumber);

    boolean existsByAccessionNumber(String accessionNumber);

    long countByBookIdAndCopyStatus(Long bookId, String copyStatus);

    long countByBookId(Long bookId);

    /** Batch copy counts: rows of (bookId, copyStatus, conditionStatus, count).
        Condition is included because a DAMAGED-condition copy is never
        lendable, even if its status still says AVAILABLE. */
    @Query("SELECT c.book.id, c.copyStatus, c.conditionStatus, COUNT(c) FROM BookCopy c WHERE c.book.id IN :bookIds GROUP BY c.book.id, c.copyStatus, c.conditionStatus")
    List<Object[]> countGroupedByBookIds(@Param("bookIds") Collection<Long> bookIds);
}
