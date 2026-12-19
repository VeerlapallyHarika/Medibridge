package com.medibridge.report;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.pdfbox.text.TextPosition;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Service
public class PdfReportParserService {

    private static final Pattern RANGE_PATTERN = Pattern.compile(
            "(-?\\d+(?:\\.\\d+)?)\\s*(?:-|Ã¢â‚¬â€œ|Ã¢â‚¬â€|to)\\s*(-?\\d+(?:\\.\\d+)?)",
            Pattern.CASE_INSENSITIVE
    );
    private static final Pattern NUMBER_PATTERN = Pattern.compile("-?\\d+(?:\\.\\d+)?");
    private static final Pattern UNIT_PATTERN = Pattern.compile("^[A-Za-zÃ‚Âµ%/][A-Za-z0-9Ã‚Âµ/%^.*-]{0,20}$");

    public record ParsedPdfOutcome(
            String status,
            String summary,
            List<ParsedMetric> metrics,
            List<ReportDtos.ReportFindingExplanationDto> findings,
            List<String> unclearDataWarnings,
            List<String> recommendedQuestions,
            String extractedText
    ) {}

    public record ParsedMetric(
            String parameterName,
            String value,
            String unit,
            String referenceRange,
            String flag,
            String plainLanguageNote
    ) {}

    public ParsedPdfOutcome parsePdf(Path pdfPath, String fileName) {
        List<String> warnings = new ArrayList<>();
        List<ParsedMetric> metrics = new ArrayList<>();
        List<ReportDtos.ReportFindingExplanationDto> findings = new ArrayList<>();

        String extractedText;
        List<PositionedWord> words = new ArrayList<>();
        try (PDDocument document = Loader.loadPDF(pdfPath.toFile())) {
            PDFTextStripper textStripper = new PDFTextStripper();
            textStripper.setSortByPosition(true);
            extractedText = textStripper.getText(document);

            // Second pass: capture positions for table-aware extraction.
            PositionCaptureStripper capture = new PositionCaptureStripper(words);
            capture.setSortByPosition(true);
            capture.getText(document);
        } catch (IOException ex) {
            warnings.add("The PDF file could not be decoded cleanly. Please verify the file is not corrupted or password-protected.");
            return new ParsedPdfOutcome(
                    "FAILED",
                    "Unable to extract readable text from " + fileName + ".",
                    metrics,
                    findings,
                    warnings,
                    List.of("Please bring the original lab copy or upload an unencrypted text-based PDF."),
                    ""
            );
        }

        if (extractedText == null || extractedText.isBlank()) {
            warnings.add("No selectable text was found in this PDF (it may be a scanned image or handwritten form). Values were not fabricated.");
            return new ParsedPdfOutcome(
                    "PARTIAL_EXTRACTION",
                    "Document uploaded successfully, but no machine-readable text layer was detected.",
                    metrics,
                    findings,
                    warnings,
                    List.of("Ask your laboratory for a digital text PDF export or review the scan directly with your clinician."),
                    ""
            );
        }

        String safeText = extractedText.length() > 120000 ? extractedText.substring(0, 120000) : extractedText;
        metrics.addAll(extractMetricsFromPositions(words, warnings));

        // Fallback for non-tabular/simple line formats only when position parsing found nothing.
        if (metrics.isEmpty()) {
            metrics.addAll(extractMetricsFromLines(safeText, warnings));
        }

        if (metrics.isEmpty()) {
            warnings.add("Text was extracted from the PDF, but standard numeric parameter/reference-range rows were not detected automatically.");
        } else {
            long unclearRanges = metrics.stream().filter(m -> "UNCLEAR".equals(m.flag())).count();
            if (unclearRanges > 0) {
                warnings.add(unclearRanges + " extracted parameter(s) did not include an explicit reference range in the PDF.");
            }
        }

        long outOfRangeCount = metrics.stream()
                .filter(m -> "HIGH".equals(m.flag()) || "LOW".equals(m.flag()))
                .count();

        if (outOfRangeCount > 0) {
            List<String> flaggedNames = metrics.stream()
                    .filter(m -> "HIGH".equals(m.flag()) || "LOW".equals(m.flag()))
                    .map(ParsedMetric::parameterName)
                    .toList();
            findings.add(new ReportDtos.ReportFindingExplanationDto(
                    "Parameters Outside Printed Reference Range",
                    flaggedNames.size() + " parameter(s) (" + String.join(", ", flaggedNames)
                            + ") fell outside the laboratory reference intervals printed in the report.",
                    flaggedNames,
                    true
            ));
        }

        if (!metrics.isEmpty()) {
            findings.add(new ReportDtos.ReportFindingExplanationDto(
                    "Structured Extraction Complete",
                    "Extracted " + metrics.size() + " structured parameter(s) from the uploaded report for clinician discussion. "
                            + (warnings.isEmpty() ? "All extracted rows included a parsed reference range." : "Some extracted rows require verification (see unclear-data warnings)."),
                    metrics.stream().map(ParsedMetric::parameterName).limit(5).toList(),
                    false
            ));
        }

        String status = metrics.isEmpty() || !warnings.isEmpty() ? "PARTIAL_EXTRACTION" : "COMPLETED";
        String[] lines = safeText.split("\\R");
        String summary;
        if (metrics.isEmpty()) {
            summary = "Uploaded " + fileName + " (" + lines.length + " text lines scanned). Structured lab parameters could not be matched automatically; review unclear-data warnings.";
        } else if (warnings.isEmpty()) {
            String rangeNote = outOfRangeCount > 0
                    ? outOfRangeCount + " value(s) outside printed reference ranges."
                    : "all parsed values were within printed reference ranges.";
            summary = "Extracted " + metrics.size() + " parameter(s) from " + fileName + "; " + rangeNote;
        } else {
            summary = "Extracted " + metrics.size() + " parameter(s) from " + fileName
                    + " with partial extraction. Some values or reference ranges need verification; out-of-range counts are not shown because not all values/ranges were fully parsed and compared.";
        }

        List<String> questions = List.of(
                "How do these results relate to my current symptoms and medical history?",
                "Do any borderline or out-of-range measurements require repeat testing or follow-up?"
        );

        return new ParsedPdfOutcome(status, summary, metrics, findings, warnings, questions, safeText);
    }

    private List<ParsedMetric> extractMetricsFromPositions(List<PositionedWord> words, List<String> warnings) {
        List<ParsedMetric> out = new ArrayList<>();
        if (words.isEmpty()) return out;

        List<Row> rows = groupRows(words);
        if (rows.isEmpty()) return out;

        int headerIndex = findHeaderRowIndex(rows);
        List<ColumnBand> bands;
        if (headerIndex >= 0) {
            bands = detectBandsFromHeader(rows.get(headerIndex));
        } else {
            bands = detectBandsFromData(rows);
        }
        if (bands.size() < 3) {
            return out; // cannot confidently map columns
        }

        int start = headerIndex >= 0 ? headerIndex + 1 : 0;
        for (int i = start; i < rows.size(); i++) {
            Row row = rows.get(i);
            String rowText = row.text().trim();
            if (rowText.isEmpty()) continue;
            if (looksLikeHeader(rowText) || looksLikeNoiseRow(rowText)) continue;

            Map<Integer, String> cols = assignToBands(row, bands);
            String name = clean(cols.getOrDefault(0, ""));
            String resultRaw = clean(cols.getOrDefault(1, ""));
            String unitRaw = clean(cols.getOrDefault(2, ""));
            String rangeRaw = clean(cols.getOrDefault(3, ""));

            // If only 3 bands, range may be in col2.
            if (bands.size() == 3 && rangeRaw.isBlank() && looksLikeRange(unitRaw)) {
                rangeRaw = unitRaw;
                unitRaw = "";
            }

            // Some layouts put unit with result (e.g. "92 mg/dL").
            if (unitRaw.isBlank()) {
                SplitValueUnit split = splitValueAndUnit(resultRaw);
                if (split.unit() != null) {
                    resultRaw = split.value();
                    unitRaw = split.unit();
                }
            }

            String value = normalizeNumberToken(resultRaw);
            String range = normalizeRange(rangeRaw);

            if (name.isBlank() || value == null) {
                // Try to recover from a merged row when columns weren't cleanly separated.
                ParsedMetric recovered = parseLooseRow(rowText);
                if (recovered != null) {
                    out.add(recovered);
                } else if (!name.isBlank() && hasAnyNumber(rowText)) {
                    warnings.add("Row could not be fully parsed and was marked for verification: \"" + truncate(rowText, 80) + "\".");
                }
                continue;
            }
            if (isLikelyNonLabName(name)) continue;

            String unit = normalizeUnit(unitRaw);
            String flag = evaluateFlag(value, range);
            String note = buildMetricNote(name, value, unit, range, flag);
            out.add(new ParsedMetric(name, value, unit, range, flag, note));
        }

        // Deduplicate exact duplicates from overlapping text runs.
        List<ParsedMetric> deduped = new ArrayList<>();
        for (ParsedMetric m : out) {
            boolean exists = deduped.stream().anyMatch(x ->
                    x.parameterName().equalsIgnoreCase(m.parameterName())
                            && x.value().equals(m.value())
                            && safe(m.unit()).equals(safe(m.unit()))
                            && safe(m.referenceRange()).equals(safe(m.referenceRange())));
            if (!exists) deduped.add(m);
        }
        return deduped;
    }

    private List<ParsedMetric> extractMetricsFromLines(String text, List<String> warnings) {
        List<ParsedMetric> metrics = new ArrayList<>();
        String[] lines = text.split("\\R");
        // Conservative line parser: name (letters/spaces) + value + optional unit + explicit range.
        Pattern linePattern = Pattern.compile(
                "^([A-Za-z][A-Za-z0-9\\s\\-/()%.]{1,50}?)\\s+(-?\\d+(?:\\.\\d+)?)\\s*([A-Za-z\u00B5%/][A-Za-z0-9\u00B5/%^.*-]{0,20})?\\s+(-?\\d+(?:\\.\\d+)?\\s*(?:-|\u2013|\u2014|to)\\s*-?\\d+(?:\\.\\d+)?)\\s*$",
                Pattern.CASE_INSENSITIVE
        );
        // Common lab format: "Name: 10.2 g/dL (Ref: 12.0 - 16.0)" or with no range.
        Pattern colonPattern = Pattern.compile(
                "^([A-Za-z][A-Za-z0-9\\s\\-/()%.]{1,50}?)\\s*[:\\-]\\s*(-?\\d+(?:\\.\\d+)?)\\s*([A-Za-z\u00B5%/][A-Za-z0-9\u00B5/%^.*-]{0,20})?\\s*(?:\\((?:Ref\\.?\\s*:?\\s*)?(-?\\d+(?:\\.\\d+)?\\s*(?:-|\u2013|\u2014|to)\\s*-?\\d+(?:\\.\\d+)?)\\)|\\[(-?\\d+(?:\\.\\d+)?\\s*(?:-|\u2013|\u2014|to)\\s*-?\\d+(?:\\.\\d+)?)\\]|(?:Ref\\.?\\s*:?\\s*)?(-?\\d+(?:\\.\\d+)?\\s*(?:-|\u2013|\u2014|to)\\s*-?\\d+(?:\\.\\d+)?))?\\s*$",
                Pattern.CASE_INSENSITIVE
        );
        for (String raw : lines) {
            String line = raw == null ? "" : raw.trim();
            if (line.length() < 5 || line.length() > 160) continue;
            if (looksLikeHeader(line) || looksLikeNoiseRow(line)) continue;

            Matcher m = linePattern.matcher(line);
            boolean matched = m.matches();
            String name = null;
            String value = null;
            String unit = null;
            String range = null;
            if (matched) {
                name = clean(m.group(1));
                value = normalizeNumberToken(m.group(2));
                unit = normalizeUnit(m.group(3));
                range = normalizeRange(m.group(4));
            } else {
                Matcher c = colonPattern.matcher(line);
                if (c.matches()) {
                    name = clean(c.group(1));
                    value = normalizeNumberToken(c.group(2));
                    unit = normalizeUnit(c.group(3));
                    String r = c.group(4) != null ? c.group(4) : (c.group(5) != null ? c.group(5) : c.group(6));
                    range = normalizeRange(r);
                    matched = true;
                }
            }
            if (!matched) continue;
            if (name == null || name.isBlank() || value == null || isLikelyNonLabName(name)) continue;
            // Guard: name must not contain a numeric token (prevents column swallowing).
            if (NUMBER_PATTERN.matcher(name).find()) continue;
            String finalName = name;
            String finalValue = value;
            boolean exists = metrics.stream().anyMatch(x -> x.parameterName().equalsIgnoreCase(finalName) && x.value().equals(finalValue));
            if (exists) continue;
            String flag = evaluateFlag(value, range);
            metrics.add(new ParsedMetric(name, value, unit, range, flag, buildMetricNote(name, value, unit, range, flag)));
        }
        return metrics;
    }

    private ParsedMetric parseLooseRow(String rowText) {
        // Last-resort recovery for a row that contains a clear range and a value.
        Matcher rangeMatcher = RANGE_PATTERN.matcher(rowText);
        if (!rangeMatcher.find()) return null;
        String range = normalizeRange(rangeMatcher.group(0));
        String before = rowText.substring(0, rangeMatcher.start()).trim();
        // Expect: <name> <value> [unit]
        Matcher m = Pattern.compile("^([A-Za-z][A-Za-z0-9\\s\\-/()%.]{1,50}?)\\s+(-?\\d+(?:\\.\\d+)?)(?:\\s+([A-Za-zÃ‚Âµ%/][A-Za-z0-9Ã‚Âµ/%^.*-]{0,20}))?\\s*$").matcher(before);
        if (!m.matches()) return null;
        String name = clean(m.group(1));
        String value = normalizeNumberToken(m.group(2));
        String unit = normalizeUnit(m.group(3));
        if (name.isBlank() || value == null || NUMBER_PATTERN.matcher(name).find() || isLikelyNonLabName(name)) return null;
        String flag = evaluateFlag(value, range);
        return new ParsedMetric(name, value, unit, range, flag, buildMetricNote(name, value, unit, range, flag));
    }

    private List<Row> groupRows(List<PositionedWord> words) {
        List<PositionedWord> sorted = new ArrayList<>(words);
        sorted.sort(Comparator.comparingDouble(PositionedWord::y).thenComparingDouble(PositionedWord::x));

        List<List<PositionedWord>> grouped = new ArrayList<>();
        for (PositionedWord w : sorted) {
            if (w.text() == null || w.text().isBlank()) continue;
            List<PositionedWord> target = null;
            for (int i = grouped.size() - 1; i >= 0 && i >= grouped.size() - 3; i--) {
                List<PositionedWord> g = grouped.get(i);
                double gy = g.stream().mapToDouble(PositionedWord::y).average().orElse(w.y());
                double tol = Math.max(2.0, Math.max(g.get(0).height(), w.height()) * 0.6);
                if (Math.abs(w.y() - gy) <= tol) { target = g; break; }
            }
            if (target == null) {
                target = new ArrayList<>();
                grouped.add(target);
            }
            target.add(w);
        }

        List<Row> rows = new ArrayList<>();
        for (List<PositionedWord> g : grouped) {
            g.sort(Comparator.comparingDouble(PositionedWord::x));
            rows.add(new Row(g));
        }
        rows.sort(Comparator.comparingDouble(Row::y));
        return rows;
    }

    private int findHeaderRowIndex(List<Row> rows) {
        for (int i = 0; i < Math.min(rows.size(), 40); i++) {
            if (looksLikeHeader(rows.get(i).text())) return i;
        }
        return -1;
    }

    private boolean looksLikeHeader(String text) {
        String t = text.toLowerCase(Locale.ROOT);
        boolean hasName = t.contains("test") || t.contains("parameter") || t.contains("analyte") || t.contains("name");
        boolean hasResult = t.contains("result") || t.contains("value");
        boolean hasRange = t.contains("reference") || t.contains("range") || t.contains("interval");
        return hasName && hasResult && (hasRange || t.contains("unit"));
    }

    private boolean looksLikeNoiseRow(String text) {
        String t = text.toLowerCase(Locale.ROOT);
        if (t.startsWith("page ") || t.contains("printed on") || t.contains("confidential")) return true;
        // skip rows that are just a date or address-like
        return t.matches("^\\d{1,2}[/-]\\d{1,2}[/-]\\d{2,4}.*$");
    }

    private List<ColumnBand> detectBandsFromHeader(Row header) {
        List<List<PositionedWord>> clusters = clusterByGap(header.words(), 18.0);
        // Map clusters to semantic columns by content.
        Integer nameIdx = null, resultIdx = null, unitIdx = null, rangeIdx = null;
        Integer nameEnd = null, rangeEnd = null;
        for (int i = 0; i < clusters.size(); i++) {
            String t = join(clusters.get(i)).toLowerCase(Locale.ROOT);
            if (nameIdx == null && (t.contains("test") || t.contains("parameter") || t.contains("analyte") || t.contains("name"))) {
                nameIdx = i; nameEnd = i;
                // include continuation like "Test Name"
                if (i + 1 < clusters.size()) {
                    String next = join(clusters.get(i + 1)).toLowerCase(Locale.ROOT);
                    if (next.contains("name") || next.contains("parameter")) nameEnd = i + 1;
                }
            } else if (resultIdx == null && (t.contains("result") || t.contains("value"))) {
                resultIdx = i;
            } else if (unitIdx == null && t.contains("unit")) {
                unitIdx = i;
            } else if (rangeIdx == null && (t.contains("reference") || t.contains("range") || t.contains("interval"))) {
                rangeIdx = i; rangeEnd = i;
                if (i + 1 < clusters.size()) {
                    String next = join(clusters.get(i + 1)).toLowerCase(Locale.ROOT);
                    if (next.contains("range") || next.contains("interval") || next.contains("limit")) rangeEnd = i + 1;
                }
            } else if (rangeIdx != null && rangeEnd != null && i == rangeEnd + 1) {
                String t2 = t;
                if (t2.contains("range") || t2.contains("interval") || t2.contains("limit")) rangeEnd = i;
            }
        }
        if (nameIdx == null || resultIdx == null) return List.of();
        List<ColumnBand> ordered = new ArrayList<>();
        ordered.add(bandForSpan(clusters, nameIdx, nameEnd != null ? nameEnd : nameIdx, 0));
        ordered.add(bandFor(clusters, resultIdx, 1));
        if (unitIdx != null) ordered.add(bandFor(clusters, unitIdx, 2));
        // infer missing unit column between result and range when there are enough clusters
        if (unitIdx == null && rangeIdx != null) {
            for (int i = 0; i < clusters.size(); i++) {
                if (i > resultIdx && i < rangeIdx) { ordered.add(bandFor(clusters, i, 2)); break; }
            }
        }
        if (unitIdx == null && rangeIdx == null && clusters.size() >= 4) {
            ordered.add(bandFor(clusters, 2, 2));
            ordered.add(bandFor(clusters, 3, 3));
        }
        if (rangeIdx != null) ordered.add(bandForSpan(clusters, rangeIdx, rangeEnd != null ? rangeEnd : rangeIdx, 3));
        // Fallback if no range header but there are 4 clusters
        if (rangeIdx == null && unitIdx != null && clusters.size() > unitIdx + 1) {
            ordered.add(bandFor(clusters, clusters.size() - 1, 3));
        }
        ordered.sort(Comparator.comparingInt(ColumnBand::semantic));
        return ordered;
    }

    private List<ColumnBand> detectBandsFromData(List<Row> rows) {
        // Heuristic: use first data-like row with >=3 numeric/text clusters.
        for (Row row : rows) {
            String t = row.text();
            if (looksLikeHeader(t) || looksLikeNoiseRow(t)) continue;
            if (!NUMBER_PATTERN.matcher(t).find()) continue;
            List<List<PositionedWord>> clusters = clusterByGap(row.words(), 18.0);
            if (clusters.size() >= 4) {
                List<ColumnBand> bands = new ArrayList<>();
                bands.add(bandFor(clusters, 0, 0));
                bands.add(bandFor(clusters, 1, 1));
                bands.add(bandFor(clusters, 2, 2));
                bands.add(bandFor(clusters, 3, 3));
                return bands;
            }
            if (clusters.size() == 3) {
                List<ColumnBand> bands = new ArrayList<>();
                bands.add(bandFor(clusters, 0, 0));
                bands.add(bandFor(clusters, 1, 1));
                bands.add(bandFor(clusters, 2, 2));
                return bands;
            }
        }
        return List.of();
    }

    private ColumnBand bandFor(List<List<PositionedWord>> clusters, int idx, int semantic) {
        List<PositionedWord> c = clusters.get(Math.max(0, Math.min(idx, clusters.size() - 1)));
        double minX = c.stream().mapToDouble(PositionedWord::x).min().orElse(0);
        double maxX = c.stream().mapToDouble(w -> w.x() + w.width()).max().orElse(minX + 10);
        return new ColumnBand(minX - 5, maxX + 5, semantic);
    }

    private ColumnBand bandForSpan(List<List<PositionedWord>> clusters, int startIdx, int endIdx, int semantic) {
        int s = Math.max(0, Math.min(startIdx, clusters.size() - 1));
        int e = Math.max(s, Math.min(endIdx, clusters.size() - 1));
        double minX = Double.MAX_VALUE;
        double maxX = 0;
        for (int i = s; i <= e; i++) {
            for (PositionedWord w : clusters.get(i)) {
                minX = Math.min(minX, w.x());
                maxX = Math.max(maxX, w.x() + w.width());
            }
        }
        if (minX == Double.MAX_VALUE) { minX = 0; maxX = 10; }
        return new ColumnBand(minX - 5, maxX + 5, semantic);
    }

    private List<List<PositionedWord>> clusterByGap(List<PositionedWord> words, double gapThreshold) {
        List<List<PositionedWord>> clusters = new ArrayList<>();
        if (words.isEmpty()) return clusters;
        List<PositionedWord> sorted = new ArrayList<>(words);
        sorted.sort(Comparator.comparingDouble(PositionedWord::x));
        List<PositionedWord> current = new ArrayList<>();
        current.add(sorted.get(0));
        for (int i = 1; i < sorted.size(); i++) {
            PositionedWord prev = sorted.get(i - 1);
            PositionedWord cur = sorted.get(i);
            double gap = cur.x() - (prev.x() + prev.width());
            double threshold = Math.max(gapThreshold, Math.max(prev.height(), cur.height()) * 1.5);
            if (gap > threshold) {
                clusters.add(current);
                current = new ArrayList<>();
            }
            current.add(cur);
        }
        clusters.add(current);
        return clusters;
    }

    private Map<Integer, String> assignToBands(Row row, List<ColumnBand> bands) {
        Map<Integer, List<PositionedWord>> byBand = new LinkedHashMap<>();
        for (ColumnBand b : bands) byBand.put(b.semantic, new ArrayList<>());
        for (PositionedWord w : row.words()) {
            double center = w.x() + (w.width() / 2.0);
            ColumnBand best = null;
            double bestDist = Double.MAX_VALUE;
            for (ColumnBand b : bands) {
                double dist;
                if (center >= b.minX && center <= b.maxX) dist = 0;
                else dist = Math.min(Math.abs(center - b.minX), Math.abs(center - b.maxX));
                if (dist < bestDist) { bestDist = dist; best = b; }
            }
            if (best != null) {
                // If far outside all bands, append to nearest but only if reasonable.
                byBand.get(best.semantic).add(w);
            }
        }
        Map<Integer, String> out = new LinkedHashMap<>();
        for (Map.Entry<Integer, List<PositionedWord>> e : byBand.entrySet()) {
            e.getValue().sort(Comparator.comparingDouble(PositionedWord::x));
            out.put(e.getKey(), join(e.getValue()).trim());
        }
        return out;
    }

    private String join(List<PositionedWord> words) {
        if (words.isEmpty()) return "";
        StringBuilder sb = new StringBuilder();
        PositionedWord prev = null;
        for (PositionedWord w : words) {
            if (prev != null) {
                double gap = w.x() - (prev.x() + prev.width());
                if (gap > Math.max(1.5, prev.height() * 0.25)) sb.append(' ');
            }
            sb.append(w.text());
            prev = w;
        }
        return sb.toString().trim();
    }

    private SplitValueUnit splitValueAndUnit(String raw) {
        if (raw == null) return new SplitValueUnit(null, null);
        String s = raw.trim();
        Matcher m = Pattern.compile("^(-?\\d+(?:\\.\\d+)?)\\s*([A-Za-zÃ‚Âµ%/][A-Za-z0-9Ã‚Âµ/%^.*-]{0,20})?$").matcher(s);
        if (m.matches()) {
            return new SplitValueUnit(m.group(1), m.group(2));
        }
        return new SplitValueUnit(s, null);
    }

    private String normalizeNumberToken(String raw) {
        if (raw == null) return null;
        String s = raw.trim().replace(",", "");
        if (s.isEmpty()) return null;
        Matcher m = NUMBER_PATTERN.matcher(s);
        if (m.find() && m.start() == 0 && m.end() == s.length()) {
            return s;
        }
        // if the whole token is not a pure number, don't guess
        return null;
    }

    private String normalizeRange(String raw) {
        if (raw == null) return null;
        String s = raw.trim();
        if (s.isEmpty()) return null;
        Matcher m = RANGE_PATTERN.matcher(s);
        if (m.find()) {
            return m.group(1) + " - " + m.group(2);
        }
        return null;
    }

    private boolean looksLikeRange(String raw) {
        return normalizeRange(raw) != null;
    }

    private String normalizeUnit(String raw) {
        if (raw == null) return null;
        String s = raw.trim();
        if (s.isEmpty()) return null;
        if (RANGE_PATTERN.matcher(s).find()) return null;
        if (NUMBER_PATTERN.matcher(s).matches()) return null;
        // basic sanity for units
        if (!s.matches("[A-Za-zÃ‚Âµ%/][A-Za-z0-9Ã‚Âµ/%^.*\\-]{0,20}")) return null;
        return s;
    }

    private boolean hasAnyNumber(String text) {
        return text != null && NUMBER_PATTERN.matcher(text).find();
    }

    private boolean isLikelyNonLabName(String name) {
        return name.matches("(?i).*(page|date|phone|fax|address|sample collected|printed|dob|mrn|patient|age|sex|gender|id)\\b.*");
    }

    private String clean(String s) {
        if (s == null) return "";
        return s.replaceAll("\\s+", " ").trim();
    }

    private String truncate(String value, int max) {
        if (value == null) return "";
        return value.length() <= max ? value : value.substring(0, max) + "...";
    }

    private String safe(String s) { return s == null ? "" : s; }

    private String evaluateFlag(String valueStr, String rangeStr) {
        if (rangeStr == null || rangeStr.isBlank()) {
            return "UNCLEAR";
        }
        try {
            double val = Double.parseDouble(valueStr);
            Matcher m = RANGE_PATTERN.matcher(rangeStr);
            if (!m.find()) {
                return "UNCLEAR";
            }
            double low = Double.parseDouble(m.group(1));
            double high = Double.parseDouble(m.group(2));
            if (val < low) return "LOW";
            if (val > high) return "HIGH";
            return "NORMAL";
        } catch (NumberFormatException ex) {
            return "UNCLEAR";
        }
    }

    private String buildMetricNote(String name, String value, String unit, String range, String flag) {
        String unitText = unit != null ? " " + unit : "";
        return switch (flag) {
            case "LOW" -> name + " (" + value + unitText + ") is below the printed reference range (" + range + ").";
            case "HIGH" -> name + " (" + value + unitText + ") is above the printed reference range (" + range + ").";
            case "NORMAL" -> name + " (" + value + unitText + ") is within the printed reference range (" + range + ").";
            default -> "Reference interval was not clearly matched for " + name + "; verify against the original lab PDF.";
        };
    }

    private record PositionedWord(String text, double x, double y, double width, double height) {}

    private record ColumnBand(double minX, double maxX, int semantic) {}

    private record SplitValueUnit(String value, String unit) {}

    private static final class Row {
        private final List<PositionedWord> words;
        private final double y;
        private final String text;
        Row(List<PositionedWord> words) {
            this.words = words;
            this.y = words.stream().mapToDouble(PositionedWord::y).average().orElse(0);
            StringBuilder sb = new StringBuilder();
            PositionedWord prev = null;
            for (PositionedWord w : words) {
                if (prev != null) {
                    double gap = w.x() - (prev.x() + prev.width());
                    if (gap > Math.max(1.5, prev.height() * 0.25)) sb.append(' ');
                }
                sb.append(w.text());
                prev = w;
            }
            this.text = sb.toString();
        }
        List<PositionedWord> words() { return words; }
        double y() { return y; }
        String text() { return text; }
    }

    private static final class PositionCaptureStripper extends PDFTextStripper {
        private final List<PositionedWord> sink;
        PositionCaptureStripper(List<PositionedWord> sink) throws IOException {
            super();
            this.sink = sink;
        }
        @Override
        protected void writeString(String string, List<TextPosition> textPositions) throws IOException {
            if (string == null || string.isBlank() || textPositions == null || textPositions.isEmpty()) {
                return;
            }
            // Split into word-like tokens but keep their positions.
            StringBuilder current = new StringBuilder();
            double minX = Double.MAX_VALUE, maxX = 0, y = 0, h = 0;
            TextPosition last = null;
            for (int i = 0; i < textPositions.size(); i++) {
                TextPosition tp = textPositions.get(i);
                String u = tp.getUnicode();
                if (u == null) continue;
                for (int c = 0; c < u.length(); c++) {
                    char ch = u.charAt(c);
                    boolean space = Character.isWhitespace(ch);
                    if (space) {
                        if (current.length() > 0) {
                            sink.add(new PositionedWord(current.toString(), minX, y, Math.max(0, maxX - minX), h));
                            current.setLength(0);
                            minX = Double.MAX_VALUE; maxX = 0; y = 0; h = 0; last = null;
                        }
                        continue;
                    }
                    // split on large gaps even without whitespace
                    if (last != null) {
                        double gap = tp.getXDirAdj() - (last.getXDirAdj() + last.getWidthDirAdj());
                        double tol = Math.max(2.0, last.getHeightDir() * 0.6);
                        if (gap > tol && current.length() > 0) {
                            sink.add(new PositionedWord(current.toString(), minX, y, Math.max(0, maxX - minX), h));
                            current.setLength(0);
                            minX = Double.MAX_VALUE; maxX = 0; y = 0; h = 0;
                        }
                    }
                    current.append(ch);
                    minX = Math.min(minX, tp.getXDirAdj());
                    maxX = Math.max(maxX, tp.getXDirAdj() + tp.getWidthDirAdj());
                    y = tp.getYDirAdj();
                    h = Math.max(h, tp.getHeightDir());
                    last = tp;
                }
            }
            if (current.length() > 0) {
                sink.add(new PositionedWord(current.toString(), minX, y, Math.max(0, maxX - minX), h));
            }
        }
    }
}
