package com.lims.service;

import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.usermodel.Workbook;
import org.apache.poi.ss.usermodel.WorkbookFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.multipart.MultipartFile;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Reads an uploaded student file into a header row plus raw string rows.
 * CSV is parsed with a small RFC-4180 style parser (quoted fields, escaped
 * quotes); Excel files (.xls and .xlsx) go through Apache POI. Cell values
 * are returned exactly as written - validation lives in the import service.
 */
@Component
public class StudentFileParser {

    public record ParsedFile(List<String> headers, List<List<String>> rows) {
    }

    public static class ParseException extends RuntimeException {
        public ParseException(String message) {
            super(message);
        }
    }

    public ParsedFile parse(MultipartFile file, String fileType) {
        try {
            return switch (fileType) {
                case "CSV" -> parseCsv(file);
                case "XLS", "XLSX" -> parseExcel(file);
                default -> throw new ParseException("Unsupported file type: " + fileType);
            };
        } catch (IOException ex) {
            throw new ParseException("Could not read the uploaded file");
        }
    }

    private ParsedFile parseCsv(MultipartFile file) throws IOException {
        String text;
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(file.getInputStream(), StandardCharsets.UTF_8))) {
            StringBuilder builder = new StringBuilder();
            char[] buffer = new char[8192];
            int read;
            while ((read = reader.read(buffer)) != -1) {
                builder.append(buffer, 0, read);
            }
            text = builder.toString();
        }
        List<List<String>> records = parseCsvRecords(text);
        if (records.isEmpty()) {
            return new ParsedFile(List.of(), List.of());
        }
        List<String> headers = trimAll(records.get(0));
        List<List<String>> rows = new ArrayList<>();
        for (int i = 1; i < records.size(); i++) {
            rows.add(normalizeWidth(records.get(i), headers.size()));
        }
        return new ParsedFile(headers, rows);
    }

    /** Splits CSV text into records, honouring double-quoted fields. */
    static List<List<String>> parseCsvRecords(String text) {
        List<List<String>> records = new ArrayList<>();
        List<String> record = new ArrayList<>();
        StringBuilder field = new StringBuilder();
        boolean inQuotes = false;
        boolean recordHasContent = false;
        int i = 0;
        while (i < text.length()) {
            char c = text.charAt(i);
            if (inQuotes) {
                if (c == '"') {
                    if (i + 1 < text.length() && text.charAt(i + 1) == '"') {
                        field.append('"');
                        i++;
                    } else {
                        inQuotes = false;
                    }
                } else {
                    field.append(c);
                }
            } else if (c == '"') {
                inQuotes = true;
                recordHasContent = true;
            } else if (c == ',') {
                record.add(field.toString());
                field.setLength(0);
                recordHasContent = true;
            } else if (c == '\r' || c == '\n') {
                record.add(field.toString());
                field.setLength(0);
                records.add(record);
                record = new ArrayList<>();
                recordHasContent = false;
                if (c == '\r' && i + 1 < text.length() && text.charAt(i + 1) == '\n') {
                    i++;
                }
            } else {
                field.append(c);
                recordHasContent = true;
            }
            i++;
        }
        if (recordHasContent || field.length() > 0 || !record.isEmpty()) {
            record.add(field.toString());
            records.add(record);
        }
        return records;
    }

    private ParsedFile parseExcel(MultipartFile file) throws IOException {
        try (InputStream input = file.getInputStream();
             Workbook workbook = WorkbookFactory.create(input)) {
            Sheet sheet = pickSheet(workbook);
            DataFormatter formatter = new DataFormatter();
            List<List<String>> allRows = new ArrayList<>();
            for (Row row : sheet) {
                List<String> values = new ArrayList<>();
                int width = Math.max(row.getLastCellNum(), 0);
                for (int c = 0; c < width; c++) {
                    values.add(formatter.formatCellValue(row.getCell(c)).trim());
                }
                allRows.add(values);
            }
            int headerIndex = detectHeaderRow(allRows);
            if (headerIndex < 0) {
                return new ParsedFile(List.of(), List.of());
            }
            List<String> headers = allRows.get(headerIndex);
            List<List<String>> rows = new ArrayList<>();
            for (int i = headerIndex + 1; i < allRows.size(); i++) {
                List<String> values = normalizeWidth(allRows.get(i), headers.size());
                if (values.stream().allMatch(String::isBlank)) {
                    continue; // trailing blank lines in real admission sheets
                }
                rows.add(values);
            }
            return new ParsedFile(headers, rows);
        } catch (ParseException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new ParseException("Could not read the uploaded file as an Excel workbook");
        }
    }

    /**
     * Admission workbooks (like the IIUC lists in docs/sample-data) carry a
     * cover sheet first; the students live on the sheet named
     * "Students List". Fall back to the first sheet that has any rows.
     */
    private static Sheet pickSheet(Workbook workbook) {
        Sheet named = workbook.getSheet("Students List");
        if (named != null) {
            return named;
        }
        for (int i = 0; i < workbook.getNumberOfSheets(); i++) {
            Sheet candidate = workbook.getSheetAt(i);
            if (candidate.getPhysicalNumberOfRows() > 0) {
                return candidate;
            }
        }
        return workbook.getSheetAt(0);
    }

    /**
     * Finds the header row by scanning the first 15 rows for a cell that is
     * "ID No" or "Name" (the admission sheets put six cover rows above the
     * header). Falls back to the first row, the previous behaviour, so
     * simple one-sheet files keep working.
     */
    private static int detectHeaderRow(List<List<String>> rows) {
        int limit = Math.min(rows.size(), 15);
        for (int i = 0; i < limit; i++) {
            for (String cell : rows.get(i)) {
                String value = cell == null ? "" : cell.trim().toLowerCase();
                if (value.equals("id no") || value.equals("name")) {
                    return i;
                }
            }
        }
        return rows.isEmpty() ? -1 : 0;
    }

    private static List<String> trimAll(List<String> values) {
        List<String> trimmed = new ArrayList<>(values.size());
        for (String value : values) {
            trimmed.add(value == null ? "" : value.trim());
        }
        return trimmed;
    }

    private static List<String> normalizeWidth(List<String> row, int width) {
        List<String> normalized = new ArrayList<>(width);
        for (int i = 0; i < width; i++) {
            normalized.add(i < row.size() && row.get(i) != null ? row.get(i).trim() : "");
        }
        return normalized;
    }
}
