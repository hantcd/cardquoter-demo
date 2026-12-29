"""
Strips merchant identity from statement text before any external call.

Two layers:
  1. Patterns, for anything with a recognisable shape (IBAN, email, terminal ID).
  2. The header block, where names and addresses live. It fails closed: a line
     is kept only if it is a priced fee row or made entirely of known statement
     words. Everything else is removed, and any name found there is then
     removed from the rest of the document too.

An earlier version kept any header line containing a fee word as a substring.
"The Coffee House" contains "fee", so the name got through. That case is now a
regression test.
"""

import re

_LABEL_END = r"\s*(?:no\.?|number|id|code)?\s*[:#]?\s*"

_PATTERNS: list[tuple[str, re.Pattern, str]] = [
    # Labelled identifiers first: the label tells us what a bare number is.
    ("terminal_id", re.compile(r"\b(?:TID|Terminal\s+ID)\b\s*[:#]?\s*[A-Z0-9-]{4,}", re.I), "[TERMINAL_ID]"),
    ("merchant_id", re.compile(r"\b(?:MID|Merchant\s+(?:ID|number|no\.?))\s*[:#]?\s*[A-Z0-9-]*\d[A-Z0-9-]*", re.I), "[MERCHANT_ID]"),
    ("bic",         re.compile(r"\b(?:BIC|SWIFT)(?:\s*/\s*(?:BIC|SWIFT))?" + _LABEL_END + r"[A-Z0-9]{8,11}\b", re.I), "[BIC]"),
    ("account",     re.compile(r"\baccount" + _LABEL_END + r"\d[\d\s-]{5,}\d\b", re.I), "[ACCOUNT]"),
    ("iban",        re.compile(r"\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b"), "[IBAN]"),
    ("merchant_id", re.compile(r"\bIE\d{13}\b"), "[MERCHANT_ID]"),
    ("vat_id",      re.compile(r"\bIE\d{7}[A-Z]{1,2}\b"), "[VAT_ID]"),
    ("vat_id",      re.compile(r"\bGB\d{9}\b"), "[VAT_ID]"),
    ("email",       re.compile(r"\b[\w.%+-]+@[\w.-]+\.[A-Za-z]{2,}\b"), "[EMAIL]"),
    ("phone",       re.compile(r"(?<![\w.,])(?:\+(?:353|44)[\s-]?(?:\(0\))?|0|1800[\s-]?)\d{1,3}[\s-]?\d{3}[\s-]?\d{3,4}\b"), "[PHONE]"),
    ("sort_code",   re.compile(r"\b\d{2}-\d{2}-\d{2}\b"), "[SORT_CODE]"),
    # Irish Eircode (D02 X285 style) and UK postcode
    ("postcode",    re.compile(r"\b[A-Z]\d[0-9W]\s?[A-Z0-9]{4}\b"), "[POSTCODE]"),
    ("postcode",    re.compile(r"\b[A-Z]{1,2}\d[0-9A-Z]?\s?\d[A-Z]{2}\b"), "[POSTCODE]"),
    # Any other long bare number is a reference of some kind, never an amount.
    ("reference",   re.compile(r"(?<![\d.,])\d{7,}(?![\d.,]\d|\d)"), "[REFERENCE]"),
]

_VOCAB = set("""
    a and by for from in of on per the to
    merchant card cards payment payments statement invoice summary services service
    acquiring processing monthly month annual period billing activity
    page section date number reference account details description
    fee fees charge charges rate rates amount amounts volume count items transactions
    transaction total subtotal net gross vat eur gbp
    visa mastercard maestro amex american express debit credit commercial business
    corporate consumer domestic international non-eea eea premium scheme
    terminal rental pos authorisation authorisations pci compliance gateway
    january february march april may june july august september october november december
    northbank harbour
    id mid tid bic iban email phone tel telephone address
    terminal_id merchant_id ref_number sort_code postcode vat_id
""".split())

# Real acquirer names would go in _VOCAB. "harbour" and "northbank" are the two
# invented ones. A single vocabulary word is never treated as a merchant name.

_MONEY = re.compile(r"(?<!\d)\d{1,3}(?:[ ,.]?\d{3})*[.,]\d{2}(?!\d)")
_WORD = re.compile(r"[^\W\d_][\w'&-]*")
_TOKEN = re.compile(r"\[[A-Z_]+\]")
_NAME_LABEL = re.compile(r"^\s*(doing business as|dba(?: name)?|trading as|trading name|merchant name|merchant|account name|contact)\s*:\s*(.+)$", re.I)
_COMPANY_SUFFIX = re.compile(r"\s+(limited|ltd\.?|dac|plc|llc|llp)\s*$", re.I)
_PAGE_BREAK = "--- PAGE BREAK ---"
_HEADER_MAX_LINES = 50


def _is_statement_vocabulary(line: str) -> bool:
    words = _WORD.findall(_TOKEN.sub(" ", line))
    return all(w.lower() in _VOCAB for w in words)


def _header_end(lines: list[str]) -> int:
    for i, line in enumerate(lines[:_HEADER_MAX_LINES]):
        if _PAGE_BREAK in line:
            return i
    return min(len(lines), _HEADER_MAX_LINES)


def _redact(raw_text: str) -> tuple[str, dict]:
    counts: dict[str, int] = {}

    def sub(pattern: re.Pattern, token: str, label: str, text: str) -> str:
        text, n = pattern.subn(token, text)
        if n:
            counts[label] = counts.get(label, 0) + n
        return text

    text = raw_text
    for label, pattern, token in _PATTERNS:
        text = sub(pattern, token, label, text)

    lines = text.splitlines()
    end = _header_end(lines)
    names: set[str] = set()

    for i in range(end):
        line = lines[i]
        labelled = _NAME_LABEL.match(line)
        if labelled and not _is_statement_vocabulary(labelled.group(2)):
            names.add(labelled.group(2).strip())
            lines[i] = f"{labelled.group(1)}: [NAME]"
        elif not line.strip() or _MONEY.search(line) or _is_statement_vocabulary(line):
            continue
        else:
            # A line with no digits could be a name or a town, so remember it.
            if not re.search(r"\d", line) and not _TOKEN.search(line):
                names.add(line.strip())
            lines[i] = "[REMOVED]"
        counts["header_lines"] = counts.get("header_lines", 0) + 1

    text = "\n".join(lines)

    # Remove the same names wherever they repeat, with or without "Ltd".
    names |= {_COMPANY_SUFFIX.sub("", n) for n in names}
    for name in sorted(names, key=len, reverse=True):
        if len(name) >= 4 and name.lower() not in _VOCAB:
            pattern = re.compile(r"(?<!\w)" + r"\s+".join(map(re.escape, name.split())) + r"(?!\w)", re.I)
            text = sub(pattern, "[NAME]", "repeated_names", text)

    return text, counts


def redact_statement_text(raw_text: str) -> str:
    """Return the text with identity removed. Only this output may leave the server."""
    return _redact(raw_text)[0]


def audit_redaction(raw_text: str) -> dict:
    """Counts of what was removed. Never contains the removed values."""
    counts = _redact(raw_text)[1]
    return {**counts, "total": sum(counts.values())}
