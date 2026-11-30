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
        // Excel-generated CSV files commonly include a UTF-8 BOM before the first header.
        // Remove it so automatic header matching works for the first column.
        if (!headers.isEmpty() && headers.get(0).startsWith("\uFEFF")) {
            headers.set(0, headers.get(0).substring(1));
        }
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
            Sheet sheet = workbook.getSheetAt(0);
            DataFormatter formatter = new DataFormatter();
            List<String> headers = List.of();
            List<List<String>> rows = new ArrayList<>();
            boolean headerRead = false;
            for (Row row : sheet) {
                List<String> values = new ArrayList<>();
                int width = headerRead ? headers.size() : row.getLastCellNum();
                for (int c = 0; c < width; c++) {
                    values.add(formatter.formatCellValue(row.getCell(c)).trim());
                }
                if (!headerRead) {
                    headers = values;
                    headerRead = true;
                } else {
                    rows.add(values);
                }
            }
            return new ParsedFile(headers, rows);
        } catch (ParseException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new ParseException("Could not read the uploaded file as an Excel workbook");
        }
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
