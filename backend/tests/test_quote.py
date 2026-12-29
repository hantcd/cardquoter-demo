import copy
from pathlib import Path

import pytest

from services.fee_extractor import extract_fees, parse_claude_json
from services.pdf_parser import extract_text_from_pdf
from services.rate_engine import DEFAULT_RATE_CARD, generate_quote, validate_rate_card
from services.redaction import redact_statement_text

SAMPLES = Path(__file__).resolve().parents[2] / "samples"


def fees_from(pdf):
    parsed = extract_text_from_pdf(str(SAMPLES / pdf))
    return extract_fees(redact_statement_text(parsed["raw_text"]), parsed["acquirer"])["fees"]


# Totals worked out by hand from the statements and the invented rate card.
@pytest.mark.parametrize("pdf, count, now, quoted", [
    # cards 221.60 + 98.55 + 24.38 + 20.70 + 74.10, auth 119.00, terminal 24.50, PCI 9.95
    # new: 126.23 + 69.35 + 20.63 + 16.65 + 57.20 - 13.00 rebate + 95.20 auth + 12.00 terminal
    ("northbank_coffee_house.pdf", 10, 592.78, 384.25),
    # cards 177.45 + 129.80 + 45.15 + 45.60 + 42.78, premium 15.60, auth 46.50, terminal 18.00, PCI 7.50
    # new: 122.85 + 112.10 + 39.78 + 33.25 + 31.90 - 7.25 rebate + 62.00 auth + 12.00 terminal
    ("harbour_toy_shop.pdf", 10, 528.38, 406.63),
])
def test_sample_quote(pdf, count, now, quoted):
    fees = fees_from(pdf)
    q = generate_quote(fees)
    assert len(fees) == count
    assert q["their_costs"]["grand_total"] == pytest.approx(now, abs=0.02)
    assert q["our_costs"]["grand_total"] == pytest.approx(quoted, abs=0.02)
    assert q["annual_saving"] == pytest.approx((now - quoted) * 12, abs=0.3)


def test_terminal_cost_can_be_typed_in():
    fees = [f for f in fees_from("harbour_toy_shop.pdf") if f["category"] != "terminal"]
    before, after = generate_quote(fees), generate_quote(fees, their_terminal_override=30)
    assert after["their_costs"]["grand_total"] == pytest.approx(before["their_costs"]["grand_total"] + 30)


def test_moving_a_fee_changes_the_quote():
    fees = fees_from("northbank_coffee_house.pdf")
    before = generate_quote(fees)
    visa_debit = next(f for f in fees if f["name"] == "Visa Debit")
    visa_debit.update(category="credit", category_confirmed=True)
    after = generate_quote(fees)
    # 18,400 of sales moves from 0.45% to 0.95%
    assert after["our_costs"]["grand_total"] == pytest.approx(before["our_costs"]["grand_total"] + 92)
    assert after["their_costs"]["grand_total"] == before["their_costs"]["grand_total"]


def test_each_terminal_is_charged():
    fees = fees_from("northbank_coffee_house.pdf")
    one, three = generate_quote(fees), generate_quote(fees, terminal_count=3)
    assert three["our_costs"]["terminal_total"] == 3 * one["our_costs"]["terminal_total"]


def test_rate_guardrails():
    card = copy.deepcopy(DEFAULT_RATE_CARD)
    assert validate_rate_card(card) == {"valid": True, "warnings": [], "errors": [], "rate_card": card}
    card["debit"]["rate"] = 0.01
    assert validate_rate_card(card)["warnings"]
    card["auth_fee_cents"]["rate"] = 99
    assert not validate_rate_card(card)["valid"]


def test_messy_model_output_still_parses():
    raw = '```json\n[{"name": "Visa Debit", "amount": 1.5,}, // comment\n]\n```'
    assert parse_claude_json(raw) == [{"name": "Visa Debit", "amount": 1.5}]


def test_app_default_rates_match_backend():
    import re
    js = (SAMPLES.parent / "mobile/src/screens/EditRatesScreen.js").read_text(encoding="utf-8")
    for const, field in (("DEFAULT", "rate"), ("RATE_MIN", "min")):
        body = re.search(rf"const {const} = {{(.*?)}};", js, re.S).group(1)
        for key, value in re.findall(r"(\w+):\s+([\d.]+)", body):
            assert DEFAULT_RATE_CARD[key][field] == float(value), (const, key)
