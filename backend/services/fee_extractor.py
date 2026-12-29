"""
fee_extractor.py
================
Sends redacted statement text to Claude API for fee extraction.

PRIVACY ARCHITECTURE (enforced by call order in pipeline):
  1. pdfplumber extracts raw text        — local, no external call
  2. redact_statement_text() strips PII  — local, no external call
  3. prepare_text_for_extraction()       — local, truncates noise
  4. Claude API receives REDACTED text only
  5. validate_and_repair_fees()          — local, deterministic repair

Never pass raw unredacted text to extract_fees().
"""

import os
import re
import json
import logging

import anthropic
from dotenv import load_dotenv

from services.sample_reader import read_sample_fees

load_dotenv()

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# System prompt — tells Claude what it is and what format to return
# ---------------------------------------------------------------------------
_SYSTEM_PROMPT = (
    "You are a payments data extraction engine specialising in merchant card "
    "processing statements from Irish and UK acquirers.\n\n"
    "Rules:\n"
    "- Extract EVERY individual fee line item — never skip any, never merge any\n"
    "- If a fee appears per card type (e.g. Visa Debit, Mastercard Debit as "
    "separate rows), extract each as a separate object — do NOT consolidate\n"
    "- All merchant identity has been redacted — ignore placeholders in square brackets\n"
    "- Return ONLY valid JSON — no explanation, no markdown fences\n"
    "- Do not include settlement/deposit amounts — only fees and charges\n"
    "- Do not include refund line items\n"
    "- Negative amounts (credits/rebates) are valid — include them\n"
    "- For Northbank: always extract POS Rental and Authorisation from "
    "'Monthly activity of other fees' section\n"
    "- If a fee shows per_month_rate and amount=0, include "
    "both fields — the per_month_rate is the billable figure\n"
    "- Extract auth counts per card scheme separately\n"
    "- Include volume (transaction volume in EUR/GBP) when visible"
)


MODEL = os.getenv("CLAUDE_MODEL", "claude-sonnet-5-6")
MAX_CHARS = 12_000


# ---------------------------------------------------------------------------
# prepare_text_for_extraction
# ---------------------------------------------------------------------------
def prepare_text_for_extraction(redacted_text: str, acquirer: str) -> str:
    """Drop Northbank's daily tables (no fees, lots of tokens) and cap the length."""
    text = redacted_text
    if acquirer == "northbank":
        idx = text.lower().find("daily transaction summary")
        if idx != -1:
            text = text[:idx].rstrip()
    if len(text) > MAX_CHARS:
        logger.warning("fee_extractor: text cut from %d to %d chars", len(text), MAX_CHARS)
    return text[:MAX_CHARS]


# ---------------------------------------------------------------------------
# build_extraction_prompt
# ---------------------------------------------------------------------------
def build_extraction_prompt(prepared_text: str) -> str:
    """
    Build the user message sent to Claude for fee extraction.
    prepared_text must be the output of prepare_text_for_extraction().
    """
    return f"""Below is a redacted merchant card processing statement.
All merchant identity information has been removed for privacy.
Extract every individual fee line item exactly as it appears on the statement.

STATEMENT:
{prepared_text}

Return a JSON array. Each object must have these fields:
- "name": string — the fee name as it appears on the statement (e.g. "Visa Credit", "Mastercard Debit", "POS Rental")
- "amount": number — fee amount as float (negative if credit/rebate)
- "currency": string — "EUR" or "GBP"
- "percentage": number or null — percentage rate if shown
- "volume": number or null — transaction volume in EUR/GBP if shown
- "item_count": number or null — transaction count if shown
- "per_item_rate": number or null — per-transaction rate in EUR if shown
- "per_month_rate": number or null — monthly rate if shown separately from billed amount
- "category": string — one of: debit, credit, commercial_debit, commercial_credit, international, amex, scheme, interchange, compliance, terminal, auth, gateway, chargeback, other
- "raw_label": string — original label exactly as it appeared

Category rules:
- debit: domestic consumer debit (Visa Debit, Mastercard Debit, Maestro domestic, V-Pay, Dr Mastercard EEA)
- credit: domestic consumer credit (Visa Credit, Mastercard Credit, Mastercard Signia, Mastercard World)
- commercial_debit: business/commercial debit (Visa Business Debit, Mastercard Business, Debit Mastercard Commercial)
- commercial_credit: business/commercial credit (Visa Corporate, Mastercard Corporate, Visa Commerce, Visa Purchasing)
- international: all non-EEA, inter-regional, international cards (Maestro Intl, Diners, Discover, any card with Int/Intl/Non-EEA/Inter-regional in the name)
- amex: American Express cards
- scheme: Visa/Mastercard/Amex scheme fees, card brand fees, premium surcharges
- interchange: interchange costs, I-Change, base card cost
- compliance: PCI, security, data security, compliance fee
- terminal: terminal rental, POS rental, device fee, fixed monthly charge
- auth: authorisation fee, auth fee, per-transaction authorisation charge
- gateway: gateway fee, online fee, virtual terminal fee
- chargeback: chargeback fee, dispute fee, retrieval fee
- other: anything that does not fit the above

Extraction rules:
- Extract EVERY individual fee line — do NOT merge, sum, or consolidate rows
- If the statement shows "Visa Credit" and "Mastercard Credit" as separate lines, output two separate objects
- If the statement shows "Visa Debit Per", "Dr MasterCard EEA", "Maestro" as separate lines, output three separate objects
- Use the fee name exactly as it appears on the statement, not a generic label
- Do not include settlement/deposit amounts — only fees and charges
- Do not include refund line items
- Negative amounts (credits/rebates) are valid — include them
- International/non-EEA cards must never be categorised as debit or credit

Return ONLY the JSON array — no preamble, no explanation, no markdown."""


# ---------------------------------------------------------------------------
# parse_claude_json
# ---------------------------------------------------------------------------
def _clean_json_string(text: str) -> str:
    """
    Best-effort cleanup of Claude JSON output before parsing.

    Handles the three most common deviations from strict JSON:
      1. Markdown fences (```json ... ```)
      2. // line comments and /* */ block comments
      3. Trailing commas before ] or }
    """
    # Strip markdown fences
    s = text.strip()
    if s.startswith("```"):
        lines = s.split("\n")
        s = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])
        s = s.strip()

    # Remove /* ... */ block comments
    s = re.sub(r'/\*.*?\*/', '', s, flags=re.DOTALL)

    # Remove // line comments (only outside strings — simple heuristic:
    # match // not preceded by a colon+space+quote run, which would be a URL)
    s = re.sub(r'(?<!:)//[^\n]*', '', s)

    # Strip trailing commas before ] or }
    s = re.sub(r',\s*([}\]])', r'\1', s)

    return s.strip()


def parse_claude_json(raw: str) -> list:
    """
    Strip markdown fences and parse JSON array from Claude response.

    Two-pass strategy:
      1. Try json.loads on the raw (fences-stripped) text.
      2. If that fails, apply comment removal and trailing-comma stripping,
         then retry. Raises json.JSONDecodeError if both passes fail.
    """
    # Pass 1: fast path — just strip fences
    s = raw.strip()
    if s.startswith("```"):
        lines = s.split("\n")
        s = "\n".join(lines[1:-1] if lines[-1].strip() == "```" else lines[1:])
    try:
        return json.loads(s)
    except json.JSONDecodeError:
        pass

    # Pass 2: full cleanup, then retry
    cleaned = _clean_json_string(raw)
    return json.loads(cleaned)


# ---------------------------------------------------------------------------
# validate_and_repair_fees
# ---------------------------------------------------------------------------
def validate_and_repair_fees(
    fees: list,
    prepared_text: str,
    acquirer: str,
) -> list:
    """
    Post-processing that makes extraction deterministic.

    Two passes:
      1. CLEAN — remove known junk items by name (not category),
         because Claude miscategorises these non-deterministically.
      2. REPAIR — add missing required fee items by regex-matching
         the prepared text directly.
    """

    # ── PASS 1: CLEAN ────────────────────────────────────────────────────────
    # Remove items by name regardless of what Claude set as category.

    cleaned = []
    for f in fees:
        name = (f.get("name") or "").lower().strip()
        amt = f.get("amount") or 0

        # Rule 1: Refund credits are not fees we re-rate.
        # The model includes them on some runs and not others.
        if name.startswith("refund"):
            continue

        # Rule 2: Large negative acquirer adjustments are internal
        # billing corrections, not real fee lines.
        if amt < -1.00 and f.get("category") == "acquirer":
            continue

        cleaned.append(f)

    fees = cleaned

    # ── PASS 2: REPAIR ───────────────────────────────────────────────────────
    # Add missing required fees by reading the prepared text directly.
    # These run only when the fee type is entirely absent.

    categories_present = {f.get("category") for f in fees}

    if acquirer == "northbank":

        # Repair: POS Rental / terminal fee
        if "terminal" not in categories_present:
            pattern = re.compile(
                r'(?:POS rental|Fixed monthly charge)\s+([\d,\.]+)\s+([\d,\.]+)',
                re.IGNORECASE,
            )
            match = pattern.search(prepared_text)
            if match:
                per_month = float(match.group(1).replace(',', '.'))
                amount = float(match.group(2).replace(',', '.'))
                # Northbank bills terminal separately — per_month_rate is truth
                effective = per_month if per_month > 0 else amount
                label = match.group(0).split()[0].title()
                fees.append({
                    "name": label,
                    "amount": effective,
                    "currency": "EUR",
                    "percentage": None,
                    "volume": None,
                    "item_count": None,
                    "per_item_rate": None,
                    "per_month_rate": per_month if per_month > 0 else None,
                    "category": "terminal",
                    "raw_label": match.group(0).strip(),
                })

        # Repair: Authorisation fee
        # Also re-repair when Claude extracted auth but left amount=0
        # (Northbank page-6 format "Authorisation  26,86  0,00" causes this).
        auth_fees_ok = any(
            (f.get("amount") or 0) > 0
            for f in fees
            if f.get("category") == "auth"
        )
        if "auth" not in categories_present or not auth_fees_ok:
            # Discard any zero-amount auth lines before re-building from text
            fees = [f for f in fees if f.get("category") != "auth"]
            # Page 5 pattern: "Authorisations  1 343  -26,86"
            p5 = re.compile(
                r'Authorisations?\s+([\d\s]+)\s+(-?[\d,\.]+)',
                re.IGNORECASE,
            )
            # Page 6 pattern: "Authorisation  26,86  0,00"
            p6 = re.compile(
                r'Authorisation\s+([\d,\.]+)\s+([\d,\.]+)',
                re.IGNORECASE,
            )
            item_count = None
            per_month = None
            amount = 0.0

            m5 = p5.search(prepared_text)
            if m5:
                try:
                    item_count = int(m5.group(1).replace(' ', '').replace(',', ''))
                except ValueError:
                    pass
                try:
                    amount = abs(float(m5.group(2).replace(',', '.')))
                except ValueError:
                    pass

            m6 = p6.search(prepared_text)
            if m6:
                try:
                    per_month = float(m6.group(1).replace(',', '.'))
                    if per_month > 0:
                        amount = per_month  # page 6 is authoritative
                except ValueError:
                    pass

            if item_count or per_month:
                fees.append({
                    "name": "Authorisation Fee",
                    "amount": amount,
                    "currency": "EUR",
                    "percentage": None,
                    "volume": None,
                    "item_count": item_count,
                    "per_item_rate": None,
                    "per_month_rate": per_month,
                    "category": "auth",
                    "raw_label": "Authorisations",
                })

    return fees


# ---------------------------------------------------------------------------
# normalise_fee_items
# ---------------------------------------------------------------------------
def normalise_fee_items(fees: list) -> list:
    """
    Final normalisation before returning to caller.

    - Auth fees with negative amount: convert to positive
      (Northbank shows auth as deduction from settlement on page 5)
    - Terminal fees with amount=0 and per_month_rate>0: use per_month_rate
    """
    for f in fees:
        cat = (f.get("category") or "").lower()
        amt = f.get("amount") or 0

        if cat == "auth" and amt < 0:
            f["amount"] = abs(amt)

        if cat == "auth" and amt == 0:
            pmr = f.get("per_month_rate")
            if pmr and pmr > 0:
                f["amount"] = pmr

        if cat == "terminal" and amt == 0:
            pmr = f.get("per_month_rate")
            if pmr and pmr > 0:
                f["amount"] = pmr

    return fees


# ---------------------------------------------------------------------------
# extract_fees  (main entry point)
# ---------------------------------------------------------------------------
def extract_fees(redacted_text: str, acquirer: str = "unknown") -> dict:
    """
    Full extraction pipeline:
      prepare → Claude API (or the sample reader) → clean → repair → normalise → return

    PRIVACY RULE: redacted_text must be output of redact_statement_text().
    Never call with raw unredacted text.

    Args:
        redacted_text: PII-stripped statement text
        acquirer: detected acquirer string ("northbank", "harbour", etc.)

    Returns:
        {
            "success": bool,
            "fees": list[dict],
            "raw_response": str,
            "model": str,
            "input_tokens": int,
            "output_tokens": int,
            "error": str | None,
        }
    """
    if os.getenv("SAMPLE_MODE", "1") == "1":
        prepared = prepare_text_for_extraction(redacted_text, acquirer)
        fees = normalise_fee_items(
            validate_and_repair_fees(read_sample_fees(prepared), prepared, acquirer)
        )
        return {
            "success": bool(fees),
            "fees": fees,
            "raw_response": "",
            "model": "sample-mode",
            "input_tokens": 0,
            "output_tokens": 0,
            "error": None if fees else "Sample mode only reads the statements in samples/",
        }

    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key:
        return {
            "success": False,
            "fees": [],
            "raw_response": "",
            "model": "",
            "input_tokens": 0,
            "output_tokens": 0,
            "error": "ANTHROPIC_API_KEY not set",
        }

    try:
        # Step 1: prepare text (truncate noise, inject synthetic markers)
        prepared_text = prepare_text_for_extraction(redacted_text, acquirer)

        # Step 2: call Claude API
        client = anthropic.Anthropic(api_key=api_key, timeout=300.0)
        with client.messages.stream(
            model=MODEL,
            max_tokens=8192,
            system=_SYSTEM_PROMPT,
            messages=[
                {
                    "role": "user",
                    "content": build_extraction_prompt(prepared_text),
                }
            ],
        ) as stream:
            final = stream.get_final_message()

        if final.stop_reason == "max_tokens":
            raise RuntimeError(
                "Statement too large: Claude response truncated at token limit. "
                "Try splitting the statement or contact support."
            )

        raw_response = "".join(b.text for b in final.content if b.type == "text")
        input_tokens = final.usage.input_tokens
        output_tokens = final.usage.output_tokens
        model = final.model

        # Step 3: parse JSON
        fees = parse_claude_json(raw_response)

        # Step 4: drop items missing required fields
        required = {"name", "amount", "category"}
        fees = [f for f in fees if required.issubset(f.keys())]

        # Step 5: clean + repair (deterministic post-processing)
        fees = validate_and_repair_fees(fees, prepared_text, acquirer)

        # Step 6: normalise (fix negative auth, zero terminal)
        fees = normalise_fee_items(fees)

        logger.info(
            "fee_extractor: acquirer=%s model=%s in=%d out=%d fees=%d",
            acquirer,
            model,
            input_tokens,
            output_tokens,
            len(fees),
        )

        return {
            "success": True,
            "fees": fees,
            "raw_response": raw_response,
            "model": model,
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "error": None,
        }

    except Exception as exc:
        logger.error("fee_extractor: extraction failed — %s", exc)
        return {
            "success": False,
            "fees": [],
            "raw_response": "",
            "model": "",
            "input_tokens": 0,
            "output_tokens": 0,
            "error": str(exc),
        }
