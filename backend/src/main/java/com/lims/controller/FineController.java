package com.lims.controller;

import com.lims.service.FineService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/fines")
@CrossOrigin(origins = {"http://localhost:5500", "http://127.0.0.1:5500"})
public class FineController {
    private final JdbcTemplate jdbc;
    private final FineService fineService;

    public FineController(JdbcTemplate jdbc, FineService fineService) {
        this.jdbc = jdbc;
        this.fineService = fineService;
    }

    public record PaymentRequest(
        @NotNull @DecimalMin("0.01") BigDecimal amount,
        @NotBlank String method
    ) {}

    public record WaiveRequest(
        @DecimalMin("0.01") BigDecimal amount,
        @Size(max = 255) String reason
    ) {}

    @GetMapping
    public List<Map<String, Object>> getFineBalances() {
        return jdbc.queryForList("SELECT * FROM vw_fine_balances ORDER BY fine_id DESC");
    }

    @PostMapping("/{id}/payments")
    public Map<String, String> recordPayment(@PathVariable @Positive Long id, @Valid @RequestBody PaymentRequest request,
                                             Authentication authentication) {
        if (request.amount() == null || request.method() == null || request.method().isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Amount and payment method are required");
        }
        if ("WAIVER".equalsIgnoreCase(request.method().trim())) {
            // A waiver is not money received; it has its own endpoint so the
            // reason and the staff member are recorded with it.
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                "Waivers are recorded from the waive action, not as a payment method");
        }
        jdbc.update("CALL sp_record_fine_payment(?, ?, ?, ?)",
            id, request.amount(), request.method(), currentUserId(authentication));
        return Map.of("message", "Payment recorded");
    }

    @PostMapping("/{id}/waive")
    public Map<String, Object> waiveFine(@PathVariable @Positive Long id, @Valid @RequestBody(required = false) WaiveRequest request,
                                         Authentication authentication) {
        BigDecimal amount = request == null ? null : request.amount();
        String reason = request == null ? null : request.reason();
        return fineService.waiveFine(id, amount, reason, currentUserId(authentication));
    }

    /** The staff member recording this money movement, for the audit trail. */
    private Long currentUserId(Authentication authentication) {
        if (authentication == null || authentication.getName() == null) {
            return null;
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
            "SELECT user_id FROM users WHERE email = ?", authentication.getName());
        if (rows.isEmpty()) {
            return null;
        }
        Object id = rows.get(0).get("user_id");
        return id == null ? null : ((Number) id).longValue();
    }

    @GetMapping("/{id}/payments")
    public List<Map<String, Object>> getPayments(@PathVariable @Positive Long id) {
        return fineService.payments(id);
    }

    @GetMapping("/member/{memberId}")
    public Map<String, Object> getMemberFines(@PathVariable @Positive Long memberId) {
        return fineService.finesForMember(memberId);
    }
}
