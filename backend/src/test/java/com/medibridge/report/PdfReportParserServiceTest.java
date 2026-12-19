package com.medibridge.report;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class PdfReportParserServiceTest {

    private final PdfReportParserService parser = new PdfReportParserService();

    @TempDir
    Path tempDir;

    @Test
    void extractsFourColumnLabTableWithoutSwallowingColumns() throws Exception {
        Path pdf = tempDir.resolve("lab.pdf");
        try (PDDocument doc = new PDDocument()) {
            PDPage page = new PDPage(PDRectangle.LETTER);
            doc.addPage(page);
            try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
                PDType1Font font = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
                PDType1Font bold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);

                cs.beginText();
                cs.setFont(bold, 14);
                cs.newLineAtOffset(50, 740);
                cs.showText("Laboratory Report");
                cs.endText();

                float[] xs = {50f, 260f, 340f, 430f}; // Test name, Result, Unit, Reference Interval
                float y = 700f;

                drawRow(cs, bold, 10, xs, y, "Test Name", "Result", "Unit", "Reference Interval");
                y -= 24f;

                drawRow(cs, font, 10, xs, y, "Fasting glucose", "92", "mg/dL", "70 - 99"); y -= 20f;
                drawRow(cs, font, 10, xs, y, "Creatinine", "0.9", "mg/dL", "0.6 - 1.2"); y -= 20f;
                drawRow(cs, font, 10, xs, y, "Sodium", "140", "mmol/L", "135 - 145"); y -= 20f;
                drawRow(cs, font, 10, xs, y, "Potassium", "4.2", "mmol/L", "3.5 - 5.1"); y -= 20f;
            }
            doc.save(pdf.toFile());
        }

        PdfReportParserService.ParsedPdfOutcome out = parser.parsePdf(pdf, "lab.pdf");
        List<PdfReportParserService.ParsedMetric> metrics = out.metrics();

        assertEquals(4, metrics.size(), "Expected 4 extracted metrics: " + names(metrics));

        PdfReportParserService.ParsedMetric glucose = find(metrics, "Fasting glucose");
        assertEquals("92", glucose.value());
        assertEquals("mg/dL", glucose.unit());
        assertEquals("70 - 99", glucose.referenceRange());
        assertEquals("NORMAL", glucose.flag());

        PdfReportParserService.ParsedMetric creatinine = find(metrics, "Creatinine");
        assertEquals("0.9", creatinine.value());
        assertEquals("mg/dL", creatinine.unit());
        assertEquals("0.6 - 1.2", creatinine.referenceRange());
        assertEquals("NORMAL", creatinine.flag());

        PdfReportParserService.ParsedMetric sodium = find(metrics, "Sodium");
        assertEquals("140", sodium.value());
        assertEquals("mmol/L", sodium.unit());
        assertEquals("135 - 145", sodium.referenceRange());
        assertEquals("NORMAL", sodium.flag());

        PdfReportParserService.ParsedMetric potassium = find(metrics, "Potassium");
        assertEquals("4.2", potassium.value());
        assertEquals("mmol/L", potassium.unit());
        assertEquals("3.5 - 5.1", potassium.referenceRange());
        assertEquals("NORMAL", potassium.flag());

        for (PdfReportParserService.ParsedMetric m : metrics) {
            assertFalse(m.parameterName().matches(".*\\d.*"), "Name should not contain digits: " + m.parameterName());
            assertFalse(m.value().contains("-"), "Value should not be a range: " + m.value());
            assertNotNull(m.unit());
            assertNotNull(m.referenceRange());
            assertTrue(m.referenceRange().contains(" - "), "Range should preserve both boundaries: " + m.referenceRange());
        }
    }

    @Test
    void marksIncompleteRowsAsUnclearWhenRangeMissing() throws Exception {
        Path pdf = tempDir.resolve("partial.pdf");
        try (PDDocument doc = new PDDocument()) {
            PDPage page = new PDPage(PDRectangle.LETTER);
            doc.addPage(page);
            try (PDPageContentStream cs = new PDPageContentStream(doc, page)) {
                PDType1Font font = new PDType1Font(Standard14Fonts.FontName.HELVETICA);
                PDType1Font bold = new PDType1Font(Standard14Fonts.FontName.HELVETICA_BOLD);
                float[] xs = {50f, 260f, 340f, 430f};
                float y = 700f;
                drawRow(cs, bold, 10, xs, y, "Test Name", "Result", "Unit", "Reference Interval");
                y -= 24f;
                drawRow(cs, font, 10, xs, y, "Hemoglobin", "13.5", "g/dL", "12.0 - 16.0"); y -= 20f;
                drawRow(cs, font, 10, xs, y, "Vitamin D", "24", "ng/mL", ""); y -= 20f;
            }
            doc.save(pdf.toFile());
        }

        PdfReportParserService.ParsedPdfOutcome out = parser.parsePdf(pdf, "partial.pdf");
        PdfReportParserService.ParsedMetric vitD = find(out.metrics(), "Vitamin D");
        assertEquals("24", vitD.value());
        assertEquals("ng/mL", vitD.unit());
        assertNull(vitD.referenceRange());
        assertEquals("UNCLEAR", vitD.flag());
        assertTrue(out.unclearDataWarnings().stream().anyMatch(w -> w.toLowerCase().contains("reference range") || w.toLowerCase().contains("unclear")),
                "Should warn about unclear/missing reference range: " + out.unclearDataWarnings());
        assertEquals("PARTIAL_EXTRACTION", out.status());
    }

    @Test
    void invalidPdfIsReportedAsFailed() throws Exception {
        Path bad = tempDir.resolve("bad.pdf");
        java.nio.file.Files.writeString(bad, "not a pdf");
        PdfReportParserService.ParsedPdfOutcome out = parser.parsePdf(bad, "bad.pdf");
        assertEquals("FAILED", out.status());
        assertTrue(out.metrics().isEmpty());
        assertFalse(out.unclearDataWarnings().isEmpty());
    }

    private static void drawRow(PDPageContentStream cs, PDType1Font font, int fontSize,
                                float[] xs, float y, String c1, String c2, String c3, String c4) throws Exception {
        String[] cols = {c1, c2, c3, c4};
        for (int i = 0; i < cols.length; i++) {
            if (cols[i] == null || cols[i].isEmpty()) continue;
            cs.beginText();
            cs.setFont(font, fontSize);
            cs.newLineAtOffset(xs[i], y);
            cs.showText(cols[i]);
            cs.endText();
        }
    }

    private static PdfReportParserService.ParsedMetric find(List<PdfReportParserService.ParsedMetric> metrics, String name) {
        return metrics.stream()
                .filter(m -> m.parameterName().equalsIgnoreCase(name))
                .findFirst()
                .orElseThrow(() -> new AssertionError("Missing metric: " + name + " in " + names(metrics)));
    }

    private static List<String> names(List<PdfReportParserService.ParsedMetric> metrics) {
        return metrics.stream().map(PdfReportParserService.ParsedMetric::parameterName).toList();
    }
}
