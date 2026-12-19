const fs=require('fs');
const p='C:/Projects/Medibridge/backend/src/main/java/com/medibridge/report/PdfReportParserService.java';
let s=fs.readFileSync(p,'utf8');
const old = "    private List<ParsedMetric> extractMetricsFromLines(String text, List<String> warnings) {\n        List<ParsedMetric> metrics = new ArrayList<>();\n        String[] lines = text.split(\"\\\\R\");\n        // Conservative line parser: name (letters/spaces) + value + optional unit + explicit range.\n        Pattern linePattern = Pattern.compile(\n                \"^([A-Za-z][A-Za-z0-9\\\\s\\\\-/()%.]{1,50}?)\\\\s+(-?\\\\d+(?:\\\\.\\\\d+)?)\\\\s*([A-Za-z\u00B5%/][A-Za-z0-9\u00B5/%^.*-]{0,20})?\\\\s+(-?\\\\d+(?:\\\\.\\\\d+)?\\\\s*(?:-|\u2013|\u2014|to)\\\\s*-?\\\\d+(?:\\\\.\\\\d+)?)\\\\s*$\",\n                Pattern.CASE_INSENSITIVE\n        );\n        for (String raw : lines) {\n            String line = raw == null ? \"\" : raw.trim();\n            if (line.length() < 5 || line.length() > 160) continue;\n            if (looksLikeHeader(line) || looksLikeNoiseRow(line)) continue;\n            Matcher m = linePattern.matcher(line);\n            if (!m.matches()) continue;\n            String name = clean(m.group(1));\n            String value = normalizeNumberToken(m.group(2));\n            String unit = normalizeUnit(m.group(3));\n            String range = normalizeRange(m.group(4));\n            if (name.isBlank() || value == null || isLikelyNonLabName(name)) continue;\n            // Guard: name must not contain a numeric token (prevents column swallowing).\n            if (NUMBER_PATTERN.matcher(name).find()) continue;\n            String flag = evaluateFlag(value, range);\n            metrics.add(new ParsedMetric(name, value, unit, range, flag, buildMetricNote(name, value, unit, range, flag)));\n        }\n        return metrics;\n    }";
if(!s.includes(old)){ console.log('NOTFOUND'); process.exit(2); }
const neu = `    private List<ParsedMetric> extractMetricsFromLines(String text, List<String> warnings) {
        List<ParsedMetric> metrics = new ArrayList<>();
        String[] lines = text.split("\\\\R");
        // Conservative line parser: name (letters/spaces) + value + optional unit + explicit range.
        Pattern linePattern = Pattern.compile(
                "^([A-Za-z][A-Za-z0-9\\\\s\\\\-/()%.]{1,50}?)\\\\s+(-?\\\\d+(?:\\\\.\\\\d+)?)\\\\s*([A-Za-z\u00B5%/][A-Za-z0-9\u00B5/%^.*-]{0,20})?\\\\s+(-?\\\\d+(?:\\\\.\\\\d+)?\\\\s*(?:-|\u2013|\u2014|to)\\\\s*-?\\\\d+(?:\\\\.\\\\d+)?)\\\\s*$",
                Pattern.CASE_INSENSITIVE
        );
        // Common lab format: "Name: 10.2 g/dL (Ref: 12.0 - 16.0)" or with no range.
        Pattern colonPattern = Pattern.compile(
                "^([A-Za-z][A-Za-z0-9\\\\s\\\\-/()%.]{1,50}?)\\\\s*[:\\\\-]\\\\s*(-?\\\\d+(?:\\\\.\\\\d+)?)\\\\s*([A-Za-z\u00B5%/][A-Za-z0-9\u00B5/%^.*-]{0,20})?\\\\s*(?:\\\\((?:Ref\\\\.?\\\\s*:?\\\\s*)?(-?\\\\d+(?:\\\\.\\\\d+)?\\\\s*(?:-|\u2013|\u2014|to)\\\\s*-?\\\\d+(?:\\\\.\\\\d+)?)\\\\)|\\\\[(-?\\\\d+(?:\\\\.\\\\d+)?\\\\s*(?:-|\u2013|\u2014|to)\\\\s*-?\\\\d+(?:\\\\.\\\\d+)?)\\\\]|(?:Ref\\\\.?\\\\s*:?\\\\s*)?(-?\\\\d+(?:\\\\.\\\\d+)?\\\\s*(?:-|\u2013|\u2014|to)\\\\s*-?\\\\d+(?:\\\\.\\\\d+)?))?\\\\s*$",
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
    }`;
s=s.replace(old, neu);
fs.writeFileSync(p,s);
console.log('ok');
