package com.lims.service;

import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class StudentFileParserTest {
    private final StudentFileParser parser = new StudentFileParser();

    @Test
    void parsesQuotedCsvFieldsAndEscapedQuotes() {
        String csv = "Student ID,Full Name,Department\r\n"
            + "L1,\"Rahim, Md.\",LAW\r\n"
            + "L2,\"Say \"\"Hi\"\" Karim\",CSE\n";
        MockMultipartFile file = new MockMultipartFile(
            "file", "students.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));

        StudentFileParser.ParsedFile parsed = parser.parse(file, "CSV");

        assertEquals(List.of("Student ID", "Full Name", "Department"), parsed.headers());
        assertEquals(2, parsed.rows().size());
        assertEquals("Rahim, Md.", parsed.rows().get(0).get(1));
        assertEquals("Say \"Hi\" Karim", parsed.rows().get(1).get(1));
    }

    @Test
    void parsesXlsxWorkbookWithNumericCells() throws Exception {
        byte[] bytes;
        try (XSSFWorkbook workbook = new XSSFWorkbook();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = workbook.createSheet("Students");
            Row header = sheet.createRow(0);
            header.createCell(0).setCellValue("Student ID");
            header.createCell(1).setCellValue("Full Name");
            header.createCell(2).setCellValue("Admission Year");
            Row row = sheet.createRow(1);
            row.createCell(0).setCellValue("L999001");
            row.createCell(1).setCellValue("Ayesha Siddika");
            row.createCell(2).setCellValue(2026);
            workbook.write(out);
            bytes = out.toByteArray();
        }
        MockMultipartFile file = new MockMultipartFile(
            "file", "students.xlsx", "application/octet-stream", bytes);

        StudentFileParser.ParsedFile parsed = parser.parse(file, "XLSX");

        assertEquals(List.of("Student ID", "Full Name", "Admission Year"), parsed.headers());
        assertEquals(1, parsed.rows().size());
        assertEquals("2026", parsed.rows().get(0).get(2));
    }

    @Test
    void parsesAdmissionWorkbookFromStudentsListSheet() throws Exception {
        // Mirrors the layout of docs/sample-data/admission/*.xlsx: a cover
        // sheet first, then "Students List" with six cover rows above the
        // header row (header is file row 7).
        byte[] bytes;
        try (XSSFWorkbook workbook = new XSSFWorkbook();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet cover = workbook.createSheet("Front Page");
            cover.createRow(0).createCell(0).setCellValue("International Islamic University Chittagong");
            cover.createRow(1).createCell(0).setCellValue("Admitted Students List");

            Sheet sheet = workbook.createSheet("Students List");
            for (int r = 0; r < 6; r++) {
                sheet.createRow(r).createCell(0).setCellValue("cover row " + (r + 1));
            }
            Row header = sheet.createRow(6);
            header.createCell(0).setCellValue("SL");
            header.createCell(1).setCellValue("ID No");
            header.createCell(2).setCellValue("Registration No");
            header.createCell(3).setCellValue("Name");
            Row first = sheet.createRow(7);
            first.createCell(0).setCellValue(1);
            first.createCell(1).setCellValue("DEMO-C233001");
            first.createCell(2).setCellValue("0062230008131001");
            first.createCell(3).setCellValue("Ariful Islam");
            Row second = sheet.createRow(8);
            second.createCell(0).setCellValue(2);
            second.createCell(1).setCellValue("DEMO-C233002");
            second.createCell(2).setCellValue("0062230008131002");
            second.createCell(3).setCellValue("Tanvir Ahmed");
            workbook.write(out);
            bytes = out.toByteArray();
        }
        MockMultipartFile file = new MockMultipartFile(
            "file", "Admitted_Students_CSE_Sample.xlsx", "application/octet-stream", bytes);

        StudentFileParser.ParsedFile parsed = parser.parse(file, "XLSX");

        assertEquals(List.of("SL", "ID No", "Registration No", "Name"), parsed.headers());
        assertEquals(2, parsed.rows().size());
        assertEquals("DEMO-C233001", parsed.rows().get(0).get(1));
        assertEquals("Tanvir Ahmed", parsed.rows().get(1).get(3));
    }

    @Test
    void detectsHeaderBelowTitleRowsWithoutStudentsListSheet() throws Exception {
        byte[] bytes;
        try (XSSFWorkbook workbook = new XSSFWorkbook();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            Sheet sheet = workbook.createSheet("Data");
            sheet.createRow(0).createCell(0).setCellValue("Some title");
            sheet.createRow(1).createCell(0).setCellValue("Generated 2026");
            Row header = sheet.createRow(2);
            header.createCell(0).setCellValue("ID No");
            header.createCell(1).setCellValue("Name");
            Row row = sheet.createRow(3);
            row.createCell(0).setCellValue("L999001");
            row.createCell(1).setCellValue("Ayesha Siddika");
            workbook.write(out);
            bytes = out.toByteArray();
        }
        MockMultipartFile file = new MockMultipartFile(
            "file", "students.xlsx", "application/octet-stream", bytes);

        StudentFileParser.ParsedFile parsed = parser.parse(file, "XLSX");

        assertEquals(List.of("ID No", "Name"), parsed.headers());
        assertEquals(1, parsed.rows().size());
        assertEquals("L999001", parsed.rows().get(0).get(0));
    }
}
