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

    /** Batch copy counts for a list of books: rows of (bookId, copyStatus, count). */
    @Query("SELECT c.book.id, c.copyStatus, COUNT(c) FROM BookCopy c WHERE c.book.id IN :bookIds GROUP BY c.book.id, c.copyStatus")
    List<Object[]> countGroupedByBookIds(@Param("bookIds") Collection<Long> bookIds);
}
