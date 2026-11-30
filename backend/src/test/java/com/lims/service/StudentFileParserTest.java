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
    void stripsUtf8BomFromFirstCsvHeader() {
        String csv = "\\uFEFFStudent ID,Full Name,Department\\nL1,Rahim Uddin,LAW\\n";
        MockMultipartFile file = new MockMultipartFile(
            "file", "students.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));

        StudentFileParser.ParsedFile parsed = parser.parse(file, "CSV");

        assertEquals(List.of("Student ID", "Full Name", "Department"), parsed.headers());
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
            row.createCell(0).setCellValue("L263001");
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
}
