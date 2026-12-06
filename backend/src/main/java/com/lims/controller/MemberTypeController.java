package com.lims.controller;

import com.lims.repository.MemberTypeRepository;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;
import java.util.List;

/**
 * Reference data: the borrowing rules for each member type. The Patron
 * member form loads its member-type dropdown from this endpoint; it did
 * not exist before, so the form silently fell back to a hard-coded list.
 */
@RestController
@RequestMapping("/api/member-types")
@CrossOrigin(originPatterns = {"http://localhost:*", "http://127.0.0.1:*"})
public class MemberTypeController {
    private final MemberTypeRepository memberTypes;

    public MemberTypeController(MemberTypeRepository memberTypes) {
        this.memberTypes = memberTypes;
    }

    public record MemberTypeResponse(Long id, String typeName, int maxBooks,
                                     int borrowingDays, int borrowingMonths,
                                     BigDecimal finePerDay) {}

    @GetMapping
    public List<MemberTypeResponse> list() {
        return memberTypes.findAll().stream()
            .map(t -> new MemberTypeResponse(t.getId(), t.getTypeName(), t.getMaxBooks(),
                t.getBorrowingDays(), t.getBorrowingMonths(), t.getFinePerDay()))
            .toList();
    }
}
