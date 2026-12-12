package com.lims.service;

import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * IIUC student ID (matric no.) format: [department prefix][admission year
 * 2 digits][semester 1=Spring, 3=Autumn][3-digit roll], e.g. C251040 is
 * CSE, admitted 2025 Spring, roll 040. The prefix must belong to the
 * department the record is filed under - an EEE-format ID (ET...) must not
 * be inserted as a CSE student.
 *
 * Prefixes per department code; variants listed where IIUC uses more than
 * one form. Real EEE records in use carry both ET... and E... IDs (e.g.
 * E251070 filed under EEE), and E is also an ELL prefix, so E is accepted
 * for both departments - rejecting it blocked correct EEE inserts. The
 * same applies to the ELL/ALL/SHIS/EB/CE variants seen in IIUC lists.
 * SIS (Shariah & Islamic Studies) has no confirmed ID prefix, so
 * it is absent from the map and any well-formed ID is accepted for it rather
 * than blocking real students. LAW is the legacy code for LLB.
 */
final class StudentIdValidator {
    private static final Pattern IIUC_ID =
        Pattern.compile("^([A-Z]{1,2})(\\d{2})([13])\\d{3}$");

    private static final Map<String, List<String>> PREFIXES_BY_DEPARTMENT = Map.ofEntries(
        Map.entry("CSE", List.of("C")),
        Map.entry("EEE", List.of("ET", "E")),
        Map.entry("ETE", List.of("T", "TE")),
        Map.entry("CCE", List.of("CC", "M")),
        Map.entry("CE", List.of("CE", "V")),
        Map.entry("PHARM", List.of("P")),
        Map.entry("BBA", List.of("B")),
        Map.entry("FIN", List.of("F")),
        Map.entry("EB", List.of("EB", "K")),
        Map.entry("LIS", List.of("LI")),
        Map.entry("ELL", List.of("E", "EL", "N")),
        Map.entry("ALL", List.of("A", "I")),
        Map.entry("LLB", List.of("L")),
        Map.entry("LAW", List.of("L")),
        Map.entry("QSIS", List.of("Q")),
        Map.entry("DIS", List.of("D")),
        Map.entry("SHIS", List.of("H", "HS"))
        // SIS intentionally absent: prefix unconfirmed, accept any.
    );

    private StudentIdValidator() {
    }

    static String normalize(String studentId) {
        return studentId == null ? null : studentId.trim().toUpperCase();
    }

    /** Admission year encoded in the ID (C251040 -> 2025), or null. */
    static Integer admissionYearFromId(String normalizedStudentId) {
        Matcher m = IIUC_ID.matcher(normalizedStudentId == null ? "" : normalizedStudentId);
        return m.matches() ? 2000 + Integer.parseInt(m.group(2)) : null;
    }

    /** Admission session encoded in the ID (1=Spring, 3=Autumn), or null. */
    static String sessionFromId(String normalizedStudentId) {
        Matcher m = IIUC_ID.matcher(normalizedStudentId == null ? "" : normalizedStudentId);
        return m.matches() ? ("1".equals(m.group(3)) ? "Spring" : "Autumn") : null;
    }

    static boolean isIiucFormat(String normalizedStudentId) {
        return normalizedStudentId != null && IIUC_ID.matcher(normalizedStudentId).matches();
    }

    /**
     * Returns an error message when the (normalized) ID is not a valid IIUC
     * ID for the department, or null when it is acceptable.
     */
    static String validate(String normalizedStudentId, String departmentCode) {
        Matcher matcher = IIUC_ID.matcher(normalizedStudentId == null ? "" : normalizedStudentId);
        if (!matcher.matches()) {
            if (normalizedStudentId != null && normalizedStudentId.matches("\\d+")) {
                return "Student ID must start with the department prefix letters"
                    + " (C for CSE, ET for EEE, B for BBA, EL for ELL, L for LLB), e.g. C251040."
                    + " A number-only ID like " + normalizedStudentId
                    + " could belong to any department.";
            }
            return "Invalid student ID format: " + normalizedStudentId
                + " (expected department prefix + year + semester 1/3 + 3-digit roll, e.g. C251040)";
        }
        return prefixMismatch(normalizedStudentId, matcher.group(1), departmentCode);
    }

    /**
     * Prefix-only check for bulk import, where legacy/demo IDs that are not
     * IIUC-format at all stay allowed, but an IIUC-format ID filed under the
     * wrong department is rejected.
     */
    static String validatePrefixIfIiucFormat(String normalizedStudentId, String departmentCode) {
        Matcher matcher = IIUC_ID.matcher(normalizedStudentId == null ? "" : normalizedStudentId);
        if (!matcher.matches()) {
            return null;
        }
        return prefixMismatch(normalizedStudentId, matcher.group(1), departmentCode);
    }

    private static String prefixMismatch(String studentId, String prefix, String departmentCode) {
        if (departmentCode == null) {
            return null;
        }
        List<String> expected = PREFIXES_BY_DEPARTMENT.get(departmentCode.trim().toUpperCase());
        if (expected == null || expected.contains(prefix)) {
            return null;
        }
        return "Student ID " + studentId + " prefix " + prefix
            + " does not match department " + departmentCode.trim().toUpperCase()
            + " (expected " + String.join(" or ", expected) + "...)";
    }
}
