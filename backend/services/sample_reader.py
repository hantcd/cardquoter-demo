"""
Reads the invented statements in samples/ without calling Claude.

This is a stand-in so the demo runs with no API key. It only understands the
two sample layouts. Reading layouts it has never seen is Claude's job.
"""

import re

# label | rate% | volume | amount
_CARD_ROW = re.compile(r"^(?P<name>[A-Za-z][A-Za-z -]+?)\s+(?P<rate>\d+[.,]\d+)%\s+(?P<volume>[\d ,.]+[.,]\d{2})\s+(?P<amount>[\d ,.]*\d[.,]\d{2})$")
# label | count | amount
_COUNT_ROW = re.compile(r"^(?P<name>[A-Za-z][A-Za-z -]+?)\s+(?P<count>\d{1,3}(?:[ ,]\d{3})*|\d+)\s+-?(?P<amount>\d+[.,]\d{2})$")
# label | amount
_FLAT_ROW = re.compile(r"^(?P<name>[A-Za-z][A-Za-z -]+?)\s+(?P<amount>\d+[.,]\d{2})$")


def _num(s: str) -> float:
    s = s.strip().replace(" ", "")
    if re.search(r",\d{2,3}$", s) and "." not in s and not re.search(r",\d{3}$", s):
        return float(s.replace(",", "."))      # 1343,50
    return float(s.replace(",", ""))           # 1,343.50


def _category(name: str) -> str:
    n = name.lower()
    if "premium" in n:                       return "scheme"
    if "authorisation" in n:                 return "auth"
    if "pci" in n:                           return "compliance"
    if "terminal" in n or "pos rental" in n: return "terminal"
    if "american express" in n:              return "amex"
    if "non-eea" in n or "international" in n: return "international"
    if "business" in n or "commercial" in n:
        return "commercial_debit" if "debit" in n else "commercial_credit"
    if "corporate" in n:                     return "commercial_credit"
    if "debit" in n:                         return "debit"
    if "credit" in n:                        return "credit"
    return "other"


def read_sample_fees(text: str) -> list[dict]:
    fees = []
    for line in text.splitlines():
        line = line.strip()
        if line.lower().startswith(("total", "subtotal")):
            continue
        for row in (_CARD_ROW, _COUNT_ROW, _FLAT_ROW):
            m = row.match(line)
            if not m:
                continue
            g = m.groupdict()
            fees.append({
                "name": g["name"],
                "amount": _num(g["amount"]),
                "currency": "EUR",
                "percentage": float(g["rate"].replace(",", ".")) if g.get("rate") else None,
                "volume": _num(g["volume"]) if g.get("volume") else None,
                "item_count": int(re.sub(r"\D", "", g["count"])) if g.get("count") else None,
                "per_item_rate": None,
                "per_month_rate": None,
                "category": _category(g["name"]),
                "raw_label": line,
            })
            break
    return fees
