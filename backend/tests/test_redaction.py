from pathlib import Path

import pytest

from services.pdf_parser import extract_text_from_pdf
from services.redaction import audit_redaction, redact_statement_text

SAMPLES = Path(__file__).resolve().parents[2] / "samples"


@pytest.mark.parametrize("name", [
    "The Coffee House",        # contains "fee"
    "Page Lane Bakery",        # contains "page"
    "Private Dining Rooms",    # contains "vat"
    "Total Fitness Ballynowhere",
    "Visa Lounge",
    "O'Quillfeather & Sons",
    "CARDIFF CARDS LTD",
    "Café Lúna",
])
def test_business_name_in_header_is_removed(name):
    out = redact_statement_text(f"Merchant statement\n{name}\nBilling period: March 2026")
    assert name not in out
    assert "Merchant statement" in out and "March 2026" in out


def test_name_is_removed_after_the_first_page_too():
    out = redact_statement_text(
        "Merchant statement\nThe Coffee House Ltd\n--- PAGE BREAK ---\nFees for THE COFFEE  HOUSE\nVisa Debit 0.79% 100.00 0.79"
    )
    assert "coffee" not in out.lower()
    assert "Visa Debit 0.79% 100.00 0.79" in out


@pytest.mark.parametrize("secret", [
    "TID 22041187", "Terminal ID: NB440021", "BIC: TESTIE2DXXX", "SWIFT/BIC TESTGB2L",
    "IBAN: IE00 TEST 0000 0000 0000 00", "GB00TEST00000000000000", "Sort code 00-00-00",
    "Account number: 12345678", "Phone 020 910 0123", "+353 1 555 0199", "01 555 0199",
    "owner@shop.example", "MID: 55500011122", "A99 X0X0", "ZZ1 1ZZ", "IE1234567T",
])
def test_identifier_is_removed_anywhere(secret):
    value = secret.split(": ")[-1].split(" ", 1)[-1] if not secret[0].isdigit() and secret[0] != "+" else secret
    out = redact_statement_text("Merchant statement\n--- PAGE BREAK ---\n" + secret)
    assert value not in out


def test_fee_rows_are_untouched():
    rows = ("Visa Debit 0,79% 18 400,00 145,36\nMastercard Credit 1.35% 1,204,100.00 41.85\n"
            "Authorisations 2 380 -119,00\nPOS rental 24,50 0,00")
    assert redact_statement_text("Merchant statement\n" + rows).endswith(rows)


@pytest.mark.parametrize("pdf, secrets", [
    ("northbank_coffee_house.pdf", ["coffee", "fennimore", "lantern", "ballynowhere", "orla", "quillfeather",
                                    "0099001122", "nb440021", "testie", "910 0123", "x0x0"]),
    ("harbour_toy_shop.pdf", ["quillfeather", "toys", "marrow", "ballynowhere", "90210", "55500011122"]),
])
def test_sample_statements_come_out_clean(pdf, secrets):
    raw = extract_text_from_pdf(str(SAMPLES / pdf))["raw_text"]
    out = redact_statement_text(raw).lower()
    for s in secrets:
        assert s in raw.lower(), f"{s} should be in the sample"
        assert s not in out


def test_audit_holds_counts_only():
    audit = audit_redaction("Merchant statement\nThe Coffee House\nowner@shop.example")
    assert audit["total"] >= 2
    assert all(isinstance(v, int) for v in audit.values())
