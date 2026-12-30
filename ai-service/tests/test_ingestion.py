from pathlib import Path

import pymupdf
import pytest

from ai_service.ingestion import (
    DocumentIngestionError,
    IngestionConfig,
    chunk_text,
    clean_extracted_text,
    ingest_pdf,
    ingest_pdf_bytes,
)


def _make_pdf_bytes(
    pages: list[str | None],
    *,
    image_pages: set[int] | None = None,
    metadata: dict[str, str] | None = None,
    encrypt_password: str | None = None,
) -> bytes:
    """Create an in-memory PDF for deterministic unit tests."""
    image_pages = image_pages or set()
    doc = pymupdf.open()
    try:
        if metadata:
            doc.set_metadata(metadata)

        for idx, page_text in enumerate(pages, start=1):
            page = doc.new_page()
            if page_text:
                page.insert_textbox(
                    pymupdf.Rect(50, 50, 550, 750),
                    page_text,
                    fontsize=11,
                )
            if idx in image_pages:
                # Insert a tiny solid RGB pixmap to simulate a scanned image page.
                pixmap = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 20, 20), 0)
                pixmap.clear_with(200)
                page.insert_image(pymupdf.Rect(50, 50, 250, 250), pixmap=pixmap)

        if encrypt_password:
            return doc.tobytes(
                encryption=pymupdf.PDF_ENCRYPT_AES_256,
                owner_pw=encrypt_password,
                user_pw=encrypt_password,
            )
        return doc.tobytes()
    finally:
        doc.close()


def test_extracts_multipage_pdf_and_preserves_metadata(tmp_path):
    pdf_bytes = _make_pdf_bytes(
        [
            "Patient presented with HbA1c 6.8% and BP 130/85 mmHg. No fever reported.",
            "Assessment: Type 2 diabetes mellitus (ICD-10 E11.9). Continue metformin 500 mg BID.",
        ],
        metadata={
            "title": "Diabetes Follow-up Summary",
            "author": "Clinical Research Corpus",
            "subject": "Endocrinology",
            "keywords": "HbA1c, metformin, E11.9",
        },
    )
    pdf_path = tmp_path / "diabetes_guideline.pdf"
    pdf_path.write_bytes(pdf_bytes)

    extra_meta = {"corpus": "biomedical_guidelines", "year": 2025}
    result = ingest_pdf(
        pdf_path,
        source="who_guidelines",
        source_metadata=extra_meta,
    )

    assert result.status == "ok"
    assert result.ocr_performed is False
    assert result.document_name == "diabetes_guideline.pdf"
    assert result.source == "who_guidelines"
    assert result.total_pages == 2
    assert result.extracted_pages == 2
    assert result.empty_pages == ()
    assert result.scanned_pages == ()
    assert result.warnings == ()
    assert len(result.chunks) == 2

    assert result.document_metadata["title"] == "Diabetes Follow-up Summary"
    assert result.document_metadata["author"] == "Clinical Research Corpus"

    first, second = result.chunks
    assert first.page_number == 1
    assert first.chunk_index == 0
    assert first.page_chunk_index == 0
    assert first.total_pages == 2
    assert first.document_name == "diabetes_guideline.pdf"
    assert first.source == "who_guidelines"
    assert "HbA1c 6.8%" in first.text
    assert "130/85 mmHg" in first.text
    assert "No fever" in first.text

    assert second.page_number == 2
    assert second.chunk_index == 1
    assert second.page_chunk_index == 0
    assert "E11.9" in second.text
    assert "metformin 500 mg BID" in second.text

    assert first.metadata["document_name"] == "diabetes_guideline.pdf"
    assert first.metadata["page_number"] == 1
    assert first.metadata["source"] == "who_guidelines"
    assert first.metadata["ocr_performed"] is False
    assert first.metadata["document_metadata"]["subject"] == "Endocrinology"
    assert first.metadata["source_metadata"] == {
        "corpus": "biomedical_guidelines",
        "year": 2025,
    }

    # Mutating caller metadata must not affect stored chunk metadata.
    extra_meta["corpus"] = "mutated"
    assert first.metadata["source_metadata"]["corpus"] == "biomedical_guidelines"

    as_dict = first.to_dict()
    assert as_dict["chunk_id"] == first.chunk_id
    assert as_dict["page_number"] == 1
    assert as_dict["char_count"] == len(first.text)


def test_source_defaults_to_document_name_without_exposing_full_path(tmp_path):
    pdf_path = tmp_path / "cardiology_note.pdf"
    pdf_path.write_bytes(_make_pdf_bytes(["Beta-blocker therapy reduced heart rate to 68 bpm."]))

    result = ingest_pdf(pdf_path)

    assert result.source == "cardiology_note.pdf"
    assert str(tmp_path) not in result.source
    assert result.chunks[0].source == "cardiology_note.pdf"
    assert result.chunks[0].metadata["source"] == "cardiology_note.pdf"


def test_clean_extracted_text_preserves_medical_content():
    raw = (
        "Title:\x00\u200b  Hy\u00ad\npertension   \t  and   in\ufb02ammation\r\n\r\n\r\n"
        "Lab values: pH 7.35–7.45, K+ 3.5–5.0 mEq/L, SpO2 < 92%, eGFR ≥ 60 mL/min/1.73m².\r\n"
        "Markers: IL-6, TNF-α, BRCA1/2, HER2+, \ufb01brosis, dosage 0.5–1.0 µg/kg/day.\n"
        "Negation: NO known drug allergies. Beta-blocker not contraindicated.   \x07\n"
        "ICD-10: I10, E11.9."
    )

    cleaned = clean_extracted_text(raw)

    assert "\x00" not in cleaned
    assert "\x07" not in cleaned
    assert "\u200b" not in cleaned
    assert "\u00ad" not in cleaned
    assert "\n\n\n" not in cleaned
    assert "Hypertension and inflammation" in cleaned
    assert "fibrosis" in cleaned
    assert "pH 7.35–7.45" in cleaned
    assert "K+ 3.5–5.0 mEq/L" in cleaned
    assert "SpO2 < 92%" in cleaned
    assert "eGFR ≥ 60 mL/min/1.73m²" in cleaned
    assert "IL-6, TNF-α, BRCA1/2, HER2+" in cleaned
    assert "0.5–1.0 µg/kg/day" in cleaned
    assert "NO known drug allergies." in cleaned
    assert "Beta-blocker not contraindicated." in cleaned
    assert "ICD-10: I10, E11.9." in cleaned


def test_clean_extracted_text_preserves_unicode_biomedical_symbols():
    raw = (
        "Dose: 250 \u00b5g \u00b1 10 \u00b5g; "
        "thresholds: eGFR \u2265 60 mL/min/1.73m\u00b2, "
        "HbA1c \u2264 7.0%; "
        "count: 4.5 \u00d7 10^9/L; "
        "temp: 37.2 \u00b0C; "
        "cytokines: TNF-\u03b1, IL-1\u03b2."
    )

    cleaned = clean_extracted_text(raw)

    expected_symbols = [
        "\u00b5",  # µ
        "\u00b1",  # ±
        "\u2265",  # ≥
        "\u2264",  # ≤
        "\u00d7",  # ×
        "\u00b0",  # °
        "\u00b2",  # ²
        "\u03b1",  # α
        "\u03b2",  # β
    ]
    for symbol in expected_symbols:
        assert symbol in cleaned

    for mojibake_marker in ("\u00c2", "\u00c3", "\u00e2", "\u00ce"):
        assert mojibake_marker not in cleaned

    assert cleaned == raw


def test_nested_source_metadata_is_isolated_from_mutations(tmp_path):
    pdf_bytes = _make_pdf_bytes(
        [
            "Page one clinical guideline excerpt.",
            "Page two clinical guideline excerpt.",
        ]
    )
    pdf_path = tmp_path / "nested_meta.pdf"
    pdf_path.write_bytes(pdf_bytes)

    source_metadata = {
        "provenance": {"collection": "guidelines", "tags": ["endocrine", "t2dm"]},
        "reviewers": ["team-a"],
    }

    result = ingest_pdf(pdf_path, source_metadata=source_metadata)

    # Mutating caller's nested containers must not alter stored chunk metadata.
    source_metadata["provenance"]["collection"] = "mutated"
    source_metadata["provenance"]["tags"].append("mutated-tag")
    source_metadata["reviewers"].append("mutated-reviewer")

    first, second = result.chunks
    assert first.metadata["source_metadata"] == {
        "provenance": {"collection": "guidelines", "tags": ["endocrine", "t2dm"]},
        "reviewers": ["team-a"],
    }
    assert second.metadata["source_metadata"] == {
        "provenance": {"collection": "guidelines", "tags": ["endocrine", "t2dm"]},
        "reviewers": ["team-a"],
    }

    # Mutating one chunk's nested metadata must not affect another chunk.
    first.metadata["source_metadata"]["provenance"]["tags"].append("chunk0-only")
    assert second.metadata["source_metadata"]["provenance"]["tags"] == [
        "endocrine",
        "t2dm",
    ]

    # Mutating the dict returned by to_dict() must not affect stored chunk metadata.
    serialized = second.to_dict()
    serialized["metadata"]["source_metadata"]["provenance"]["collection"] = "dict-mutated"
    serialized["metadata"]["source_metadata"]["reviewers"].append("dict-reviewer")
    assert second.metadata["source_metadata"]["provenance"]["collection"] == "guidelines"
    assert second.metadata["source_metadata"]["reviewers"] == ["team-a"]


def test_rejects_invalid_source_metadata(tmp_path):
    pdf_bytes = _make_pdf_bytes(["Valid biomedical text."])
    pdf_path = tmp_path / "valid.pdf"
    pdf_path.write_bytes(pdf_bytes)

    with pytest.raises(DocumentIngestionError) as file_meta_err:
        ingest_pdf(pdf_path, source_metadata=["not", "a", "dict"])  # type: ignore[arg-type]
    assert file_meta_err.value.code == "invalid_metadata"

    with pytest.raises(DocumentIngestionError) as bytes_meta_err:
        ingest_pdf_bytes(
            pdf_bytes,
            document_name="valid.pdf",
            source_metadata="not-a-dict",  # type: ignore[arg-type]
        )
    assert bytes_meta_err.value.code == "invalid_metadata"


@pytest.mark.parametrize(
    "bad_separators",
    [
        (),
        [],
        ("",),
        ("", ""),
        "\n\n",
        b"\n",
        None,
        123,
        {"\n"},
        {"sep": "\n"},
        (123, "\n"),
        ["\n", None],
    ],
)
def test_ingestion_config_rejects_invalid_separators(bad_separators):
    with pytest.raises(ValueError):
        IngestionConfig(separators=bad_separators)  # type: ignore[arg-type]


def test_ingestion_config_normalizes_separators_to_immutable_tuple():
    mutable_separators = ["\n\n", ". ", ""]
    config = IngestionConfig(separators=mutable_separators)  # type: ignore[arg-type]
    mutable_separators.append("MUTATED")

    assert isinstance(config.separators, tuple)
    assert config.separators == ("\n\n", ". ", "")


@pytest.mark.parametrize(
    "bad_path",
    [
        None,
        "",
        "   ",
        123,
        b"document.pdf",
        ["document.pdf"],
        "bad\x00path.pdf",
        Path("bad\x00path.pdf"),
    ],
)
def test_ingest_pdf_rejects_invalid_file_path_gracefully(bad_path):
    with pytest.raises(DocumentIngestionError) as exc_info:
        ingest_pdf(bad_path)  # type: ignore[arg-type]
    assert exc_info.value.code == "invalid_path"


def test_chunking_respects_configurable_size_and_overlap():
    paragraph = (
        "Clinical evidence supports structured glycemic monitoring for patients "
        "with poorly controlled type 2 diabetes. "
    ) * 12

    config = IngestionConfig(chunk_size=220, chunk_overlap=40)
    chunks = chunk_text(paragraph, config=config)

    assert len(chunks) > 2
    assert all(len(c) <= 220 for c in chunks)

    # Confirm adjacent chunks share overlapping content.
    overlap_found = any(
        chunks[i][-20:] in chunks[i + 1]
        for i in range(len(chunks) - 1)
    )
    assert overlap_found


@pytest.mark.parametrize(
    ("chunk_size", "chunk_overlap"),
    [
        (0, 0),
        (-100, 0),
        (100, -1),
        (100, 100),
        (100, 150),
        (True, 0),
        (100, False),
    ],
)
def test_ingestion_config_rejects_invalid_values(chunk_size, chunk_overlap):
    with pytest.raises(ValueError):
        IngestionConfig(chunk_size=chunk_size, chunk_overlap=chunk_overlap)


def test_chunk_ids_are_deterministic_and_unique():
    long_text = (
        "Persistent dyspnea warrants evaluation for cardiopulmonary causes. " * 15
    )
    pdf_bytes = _make_pdf_bytes([long_text, "Follow-up spirometry showed mild obstruction."])
    config = IngestionConfig(chunk_size=200, chunk_overlap=30)

    first_run = ingest_pdf_bytes(pdf_bytes, document_name="pulmonary.pdf", config=config)
    second_run = ingest_pdf_bytes(pdf_bytes, document_name="pulmonary.pdf", config=config)

    first_ids = [chunk.chunk_id for chunk in first_run.chunks]
    second_ids = [chunk.chunk_id for chunk in second_run.chunks]

    assert len(first_ids) >= 3
    assert first_ids == second_ids
    assert len(set(first_ids)) == len(first_ids)
    # Chunk IDs must not embed raw filename or extracted clinical text.
    assert all("pulmonary" not in cid and "dyspnea" not in cid for cid in first_ids)


def test_handles_empty_zero_byte_file_and_bytes(tmp_path):
    empty_path = tmp_path / "empty.pdf"
    empty_path.write_bytes(b"")

    file_result = ingest_pdf(empty_path)
    assert file_result.status == "empty"
    assert file_result.chunks == ()
    assert file_result.total_pages == 0
    assert file_result.ocr_performed is False
    assert file_result.warnings

    bytes_result = ingest_pdf_bytes(b"", document_name="empty.pdf")
    assert bytes_result.status == "empty"
    assert bytes_result.chunks == ()
    assert bytes_result.ocr_performed is False


def test_handles_blank_page_pdf():
    pdf_bytes = _make_pdf_bytes([None, "   \n\t  "])

    result = ingest_pdf_bytes(pdf_bytes, document_name="blank.pdf")

    assert result.status == "empty"
    assert result.total_pages == 2
    assert result.extracted_pages == 0
    assert result.empty_pages == (1, 2)
    assert result.scanned_pages == ()
    assert result.chunks == ()
    assert result.ocr_performed is False
    assert result.warnings


def test_handles_scanned_pdf_without_claiming_ocr():
    pdf_bytes = _make_pdf_bytes([None, None], image_pages={1, 2})

    result = ingest_pdf_bytes(pdf_bytes, document_name="scanned_lab_report.pdf")

    assert result.status == "scanned_no_ocr"
    assert result.total_pages == 2
    assert result.extracted_pages == 0
    assert result.scanned_pages == (1, 2)
    assert result.empty_pages == ()
    assert result.chunks == ()
    assert result.ocr_performed is False
    assert any("OCR is not implemented" in warning for warning in result.warnings)


def test_handles_mixed_text_and_scanned_pages():
    pdf_bytes = _make_pdf_bytes(
        [
            "Discharge note: patient afebrile and hemodynamically stable.",
            None,
            "Follow-up recommended in 2 weeks with repeat CBC.",
        ],
        image_pages={2},
    )

    result = ingest_pdf_bytes(pdf_bytes, document_name="mixed_record.pdf")

    assert result.status == "partial"
    assert result.total_pages == 3
    assert result.extracted_pages == 2
    assert result.scanned_pages == (2,)
    assert result.ocr_performed is False
    assert [chunk.page_number for chunk in result.chunks] == [1, 3]
    assert any("OCR is not implemented" in warning for warning in result.warnings)


def test_rejects_corrupt_missing_non_file_and_encrypted_pdfs(tmp_path):
    missing_path = tmp_path / "does_not_exist.pdf"
    with pytest.raises(DocumentIngestionError) as missing_err:
        ingest_pdf(missing_path)
    assert missing_err.value.code == "file_not_found"

    with pytest.raises(DocumentIngestionError) as dir_err:
        ingest_pdf(tmp_path)
    assert dir_err.value.code == "invalid_path"

    corrupt_path = tmp_path / "corrupt.pdf"
    corrupt_path.write_bytes(b"SENSITIVE_PATIENT_TEXT_NOT_A_PDF")
    with pytest.raises(DocumentIngestionError) as corrupt_err:
        ingest_pdf(corrupt_path)
    assert corrupt_err.value.code == "unreadable_pdf"
    assert "SENSITIVE_PATIENT_TEXT" not in str(corrupt_err.value)

    with pytest.raises(DocumentIngestionError) as corrupt_bytes_err:
        ingest_pdf_bytes(b"not valid pdf bytes", document_name="bad.pdf")
    assert corrupt_bytes_err.value.code == "unreadable_pdf"

    encrypted_bytes = _make_pdf_bytes(
        ["Confidential clinical text."],
        encrypt_password="secret-password",
    )
    with pytest.raises(DocumentIngestionError) as encrypted_err:
        ingest_pdf_bytes(encrypted_bytes, document_name="locked.pdf")
    assert encrypted_err.value.code == "encrypted_pdf"
    assert "Confidential" not in str(encrypted_err.value)
    assert "secret-password" not in str(encrypted_err.value)


def test_rejects_invalid_bytes_and_document_name():
    with pytest.raises(DocumentIngestionError) as bad_type_err:
        ingest_pdf_bytes("not bytes", document_name="doc.pdf")  # type: ignore[arg-type]
    assert bad_type_err.value.code == "invalid_input"

    with pytest.raises(DocumentIngestionError) as bad_name_err:
        ingest_pdf_bytes(b"%PDF-1.4", document_name="   ")
    assert bad_name_err.value.code == "invalid_document_name"
