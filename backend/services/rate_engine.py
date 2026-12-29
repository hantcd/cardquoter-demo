"""
Rate Engine Service
===================
Applies consultant rate cards to extracted fee line items and calculates
merchant savings versus their current rates.

Rate cards are configurable per consultant and stored in PocketBase.
Each rate card includes per-category guardrails (min/max) to prevent:
  - Rates being set below cost (protecting the consultant's margin)
  - Rates being set above a fair cap (protecting merchant trust)

All calculations in this service run entirely locally.
No external API call is made at any point in this service.
"""

# INVENTED rates for the demo. They are not any provider's pricing.
# Keep in step with DEFAULT and RATE_MIN in mobile/src/screens/EditRatesScreen.js.
DEFAULT_RATE_CARD = {
    "debit":             {"rate": 0.45, "min": 0.30, "max": None},
    "credit":            {"rate": 0.95, "min": 0.60, "max": None},
    "commercial_debit":  {"rate": 1.65, "min": 1.25, "max": None},
    "commercial_credit": {"rate": 1.85, "min": 1.45, "max": None},
    "international":     {"rate": 2.20, "min": 1.95, "max": None},
    "amex":              {"rate": 1.75, "min": 1.60, "max": None},
    "auth_fee_cents":    {"rate": 4,    "min": 1,    "max": 8},
    "terminal_monthly":  {"rate": 12.00, "min": None, "max": None},
    "dcc_rebate":        {"rate": 0.50, "min": 0.00, "max": None},
}

# The rebate must leave at least this margin on international cards (invented).
MIN_INTERNATIONAL_MARGIN = 1.25

# Used only to estimate a transaction count when the statement shows none.
ASSUMED_AUTH_FEE = 0.03

WARNING_MESSAGE = "Warning: this rate needs approval before it is quoted."

_CARD_CATEGORIES = frozenset(
    {"debit", "credit", "commercial_debit", "commercial_credit", "international", "amex"}
)


def map_fee_to_rate_category(fee: dict) -> str | None:
    """
    Map a fee line item to a rate card category.

    Checks fee.category for "auth" and "terminal" first, then inspects
    name and raw_label (case-insensitive) for card-type keywords.
    International is checked before debit/credit so non-EEA cards are
    never mis-classified.

    Returns one of: "debit", "credit", "commercial_debit",
    "commercial_credit", "international", "amex", "auth", "terminal",
    or None if the fee cannot be re-rated (compliance, gateway, etc.).
    """
    # The consultant moved this fee by hand, so their choice beats the name.
    if fee.get("category_confirmed"):
        chosen = (fee.get("category") or "").lower()
        return chosen if chosen in _CARD_CATEGORIES | {"auth", "terminal"} else None

    # Fixed monthly charges map to terminal category regardless of
    # how the extractor categorised them (may come in as "acquirer").
    name_lower = (fee.get("name") or "").lower()
    raw_lower  = (fee.get("raw_label") or "").lower()
    combined   = name_lower + " " + raw_lower

    # If the extractor already categorised this as interchange or scheme,
    # it is a premium/scheme surcharge — not a re-rateable card fee.
    fee_cat = (fee.get("category") or "").lower()
    if fee_cat in ("scheme", "interchange"):
        return None

    if any(term in combined for term in [
        "fixed monthly", "minimum monthly", "monthly fixed",
        "monthly service charge", "fixed charge",
    ]):
        return "terminal"

    cat = (fee.get("category") or "").lower()

    if cat == "auth":
        return "auth"
    if cat == "terminal":
        return "terminal"

    name = (fee.get("name") or "").lower()
    raw  = (fee.get("raw_label") or "").lower()
    text = name + " " + raw

    # Amex — unambiguous, check early
    if "american express" in text or "amex" in text:
        return "amex"

    # Domestic/commercial fallbacks — checked BEFORE international so that
    # "domestic debit" etc. are not swallowed by the "international" keyword check.
    if "domestic debit" in text:
        return "debit"
    if "domestic credit" in text:
        return "credit"
    if "commercial debit" in text:
        return "commercial_debit"
    if "commercial credit" in text:
        return "commercial_credit"
    if "international cards" in text:
        return "international"

    # International — use name only (not raw_label) to avoid noise like
    # "Maestro Intl Per" in raw_label misclassifying consolidated bucket fees.
    if (
        "non-eea" in name_lower
        or "non eea" in name_lower
        or "international" in name_lower
        or "inter-regional" in name_lower
        or "intra-regional" in name_lower
        or "intl" in name_lower
        or "int l" in name_lower
        or "maestro non-eea" in name_lower
        or "world" in name_lower
    ):
        return "international"

    # Commercial debit
    if (text.startswith("debit mastercard") or text.startswith("debit mc")):
        if any(w in text for w in ("com", "commercial", "business")):
            return "commercial_debit"
        # else falls through to regular debit matching below
    if (
        "commercial debit" in text
        or "business debit" in text
        or "corporate debit" in text
        or "prepaid" in text
        or "debit mastercard com" in text
        or "debit mastercard commercial" in text
        or "visa debit com" in text
        or "visa debit commercial" in text
        or "mastercard business" in text
        or "mc business" in text
    ):
        return "commercial_debit"

    # Commercial credit
    if (
        "commercial credit" in text
        or "corporate credit" in text
        or "business credit" in text
        or "mastercard corporate" in text
        or "visa corporate" in text
        or "mc corporate" in text
    ):
        return "commercial_credit"

    # "corporate" alone (visa/mc corporate cards) — not already caught above
    if "corporate" in text and "debit" not in text and "credit" not in text:
        return "commercial_credit"

    # Consumer / domestic debit
    if "consumer debit" in text:
        return "debit"
    if "v-pay" in text or "vpay" in text:
        return "debit"
    if "dr mastercard" in text or "visa dr" in text:
        return "debit"
    if "cnp" in text:
        # card not present — treat as international rate
        return "international"
    if "maestro" in text:
        # domestic maestro (non-EEA and intl already caught above)
        return "debit"
    if "visa debit" in text and "business" not in text and "commercial" not in text:
        return "debit"
    if "mastercard debit" in text and "commercial" not in text:
        return "debit"
    if "debit" in text and "domestic" in text and "commercial" not in text:
        return "debit"

    # Consumer / domestic credit
    if "consumer credit" in text:
        return "credit"
    if "signia" in text or "mc cr" in text or "mastercard cr" in text:
        return "credit"
    if "visa credit" in text and "commercial" not in text and "corporate" not in text:
        return "credit"
    if "mastercard credit" in text and "commercial" not in text and "corporate" not in text:
        return "credit"

    return None


def validate_rate_card(rate_card: dict) -> dict:
    """
    Validate consultant rate card against guardrails.

    Returns:
        {
            "valid": bool,
            "warnings": list[str],
            "errors": list[str],
            "rate_card": dict,
        }

    Rules:
    - Card category rates below their minimum → WARNING_MESSAGE
    - auth_fee_cents above its maximum → error (hard block)
    - auth_fee_cents below its minimum → WARNING_MESSAGE
    - terminal_monthly → no guardrail (min/max both None)
    - valid = True when errors list is empty
    """
    warnings: list[str] = []
    errors: list[str] = []

    card_categories = [
        "debit", "credit", "commercial_debit",
        "commercial_credit", "international", "amex",
    ]

    for cat in card_categories:
        if cat not in rate_card:
            continue
        rate = rate_card[cat].get("rate")
        min_rate = DEFAULT_RATE_CARD[cat]["min"]
        if rate is not None and min_rate is not None and rate < min_rate:
            warnings.append(
                f"{WARNING_MESSAGE} ({cat}: {rate}% is below minimum {min_rate}%)"
            )

    if "auth_fee_cents" in rate_card:
        auth_rate = rate_card["auth_fee_cents"].get("rate")
        if auth_rate is not None:
            limits = DEFAULT_RATE_CARD["auth_fee_cents"]
            if auth_rate > limits["max"]:
                errors.append(
                    f"auth_fee_cents {auth_rate}c exceeds hard maximum of {limits['max']}c"
                )
            elif auth_rate < limits["min"]:
                warnings.append(
                    f"{WARNING_MESSAGE} (auth_fee_cents: {auth_rate}c is below minimum {limits['min']}c)"
                )

    # terminal_monthly: no guardrail enforced

    dcc_rebate_rate = rate_card.get("dcc_rebate", {}).get("rate", 0.0)
    international_rate = rate_card.get("international", {}).get("rate", DEFAULT_RATE_CARD["international"]["rate"])
    dcc_max = international_rate - MIN_INTERNATIONAL_MARGIN

    if dcc_rebate_rate < 0:
        errors.append("DCC rebate rate cannot be negative.")
    if dcc_rebate_rate > dcc_max:
        warnings.append(
            f"Warning: DCC rebate rate ({dcc_rebate_rate}%) exceeds "
            f"maximum allowed ({dcc_max:.2f}% = international rate "
            f"{international_rate}% - {MIN_INTERNATIONAL_MARGIN}%). " + WARNING_MESSAGE
        )

    return {
        "valid": len(errors) == 0,
        "warnings": warnings,
        "errors": errors,
        "rate_card": rate_card,
    }


def calculate_their_costs(fee_items: list, billing_days: int = 30) -> dict:
    """
    Calculate what the merchant currently pays from extracted fee line items.

    Returns:
        {
            "card_fees_total": float,
            "auth_fees_total": float,
            "terminal_total": float,
            "compliance_total": float,
            "other_total": float,
            "grand_total": float,
            "transaction_count": int,
            "card_volumes": dict,   # {category: volume_float | None}
            "line_items": list[dict],
        }

    Terminal quirk: if terminal fee amount == 0.0 and fee has a
    "per_month_rate" key, use that value as the real monthly cost.

    Volume back-calculation: volume = amount / (percentage / 100) where
    percentage is available; None otherwise.

    Transaction count: summed from auth fees if a "count"/"transaction_count"
    field is present, otherwise estimated as total_auth_amount / ASSUMED_AUTH_FEE.
    """
    card_fees_total = 0.0
    auth_fees_total = 0.0
    terminal_total  = 0.0
    compliance_total = 0.0
    other_total     = 0.0

    # {category: {"sum": float, "usable": bool}}
    _vol_acc: dict[str, dict] = {}

    transaction_count  = 0
    auth_count_found   = False
    line_items: list[dict] = []

    for fee in fee_items:
        if fee.get("amount", 0) < 0:
            # Include DCC rebates in other_total (they reduce the bill)
            # but skip refunds (category="other" with "refund" in name)
            if "refund" in (fee.get("name") or "").lower():
                continue
            # DCC rebates and other credits: include in other_total
            other_total += fee.get("amount", 0)
            continue
        rate_cat = map_fee_to_rate_category(fee)
        raw_amount  = fee.get("amount", 0.0) or 0.0
        percentage  = fee.get("percentage")
        fee_cat     = (fee.get("category") or "other").lower()

        if rate_cat == "terminal":
            per_month = fee.get("per_month_rate")
            if per_month is not None and per_month > 0:
                amount = float(per_month)
            else:
                amount = raw_amount
            terminal_total += amount

        elif rate_cat == "auth":
            if raw_amount > 0:
                auth_fees_total += raw_amount
            fee_name = (fee.get("name") or "").lower()
            is_declined = fee_name.startswith("declined") or " declined " in fee_name
            if not is_declined:
                item_count = fee.get("item_count")
                txn = item_count if item_count is not None else (
                    fee.get("transaction_count") or fee.get("count")
                )
                if txn is not None:
                    transaction_count += int(txn)
                    auth_count_found = True

        elif rate_cat in _CARD_CATEGORIES:
            card_fees_total += raw_amount
            fee_volume = fee.get("volume")
            if fee_volume is not None and fee_volume > 0:
                volume: float | None = float(fee_volume)
            elif percentage and percentage > 0:
                volume = raw_amount / (percentage / 100)
            else:
                volume = None

            if rate_cat not in _vol_acc:
                _vol_acc[rate_cat] = {"sum": 0.0, "usable": True}
            acc = _vol_acc[rate_cat]
            if volume is not None and acc["usable"]:
                acc["sum"] += volume
            else:
                acc["usable"] = False
                acc["sum"]    = 0.0

        elif fee_cat == "compliance":
            compliance_total += raw_amount

        else:
            other_total += raw_amount

        line_items.append({
            "name":          fee.get("name", ""),
            "category":      fee_cat,
            "rate_category": rate_cat,
            "amount":        raw_amount,
            "percentage":    percentage,
            "currency":      fee.get("currency", "EUR"),
        })

    card_volumes = {
        cat: (round(acc["sum"], 2) if acc["usable"] else None)
        for cat, acc in _vol_acc.items()
    }

    if not auth_count_found and auth_fees_total > 0:
        transaction_count = int(round(auth_fees_total / ASSUMED_AUTH_FEE))

    grand_total = (
        card_fees_total + auth_fees_total
        + terminal_total + compliance_total + other_total
    )

    return {
        "card_fees_total":  round(card_fees_total,  2),
        "auth_fees_total":  round(auth_fees_total,  2),
        "terminal_total":   round(terminal_total,   2),
        "compliance_total": round(compliance_total, 2),
        "other_total":      round(other_total,      2),
        "grand_total":      round(grand_total,      2),
        "transaction_count": transaction_count,
        "card_volumes":     card_volumes,
        "line_items":       line_items,
    }


def calculate_our_costs(
    fee_items: list,
    rate_card: dict,
    terminal_count: int = 1,
    billing_days: int = 30,
) -> dict:
    """
    Calculate what the merchant would pay under the consultant's rate card.

    Returns:
        {
            "card_fees_total": float,
            "auth_fees_total": float,
            "terminal_total":  float,
            "grand_total":     float,
            "breakdown": list[dict],
        }

    Each breakdown item:
        {
            "category":     str,
            "volume":       float | None,
            "their_rate":   float | None,
            "our_rate":     float,
            "their_amount": float,
            "our_amount":   float,
            "saving":       float,
        }

    If volume cannot be back-calculated (percentage missing), our_amount
    falls back to their_amount (cannot re-rate without volume).
    Auth: transaction_count × (auth_fee_cents / 100).
    Terminal: terminal_count × terminal_monthly_rate.
    """
    their_costs       = calculate_their_costs(fee_items, billing_days)
    transaction_count = their_costs["transaction_count"]

    card_fees_total = 0.0
    breakdown: list[dict] = []

    for fee in fee_items:
        # Interchange/premium charges exist in some acquirer models
        # (e.g. a "Premium charges" section). In our pricing
        # model these do not exist — we charge a single blended rate.
        # Skip these for re-rating; they are already counted in their_costs.
        if (fee.get("category") or "").lower() in ("interchange", "scheme"):
            continue

        rate_cat = map_fee_to_rate_category(fee)
        if rate_cat not in _CARD_CATEGORIES:
            continue

        their_amount = fee.get("amount", 0.0) or 0.0
        percentage   = fee.get("percentage")

        fee_volume = fee.get("volume")
        if fee_volume is not None and fee_volume > 0:
            volume: float | None = float(fee_volume)
        elif percentage and percentage > 0:
            volume = their_amount / (percentage / 100)
        else:
            volume = None

        our_rate   = rate_card.get(rate_cat, {}).get("rate", 0.0)
        our_amount = (volume * (our_rate / 100)) if volume is not None else their_amount

        card_fees_total += our_amount

        breakdown.append({
            "category":     rate_cat,
            "volume":       round(volume, 2) if volume is not None else None,
            "their_rate":   percentage,
            "our_rate":     our_rate,
            "their_amount": round(their_amount, 2),
            "our_amount":   round(our_amount,   2),
            "saving":       round(their_amount - our_amount, 2),
        })

    # DCC rebate: a percentage of international card volume is paid back
    # to the merchant, which reduces our cost.
    dcc_rebate_rate = rate_card.get("dcc_rebate", {}).get("rate", 0.0)
    dcc_rebate_amount = 0.0
    international_volume = 0.0

    if dcc_rebate_rate > 0:
        # Sum all international card volumes from the breakdown
        international_volume = sum(
            item["volume"]
            for item in breakdown
            if item["category"] == "international"
            and item["volume"] is not None
        )
        dcc_rebate_amount = round(
            international_volume * (dcc_rebate_rate / 100), 2
        )

    # Subtract DCC rebate from card fees total
    card_fees_total = round(card_fees_total - dcc_rebate_amount, 2)

    auth_fee_cents       = rate_card.get("auth_fee_cents",   {}).get("rate", DEFAULT_RATE_CARD["auth_fee_cents"]["rate"])
    terminal_monthly_rate = rate_card.get("terminal_monthly", {}).get("rate", DEFAULT_RATE_CARD["terminal_monthly"]["rate"])

    our_auth     = transaction_count * (auth_fee_cents / 100)
    our_terminal = terminal_count * terminal_monthly_rate
    grand_total  = card_fees_total + our_auth + our_terminal

    return {
        "card_fees_total":    round(card_fees_total, 2),
        "auth_fees_total":    round(our_auth,         2),
        "terminal_total":     round(our_terminal,     2),
        "grand_total":        round(grand_total,      2),
        "breakdown":          breakdown,
        "dcc_rebate_amount":  dcc_rebate_amount,
        "dcc_rebate_rate":    dcc_rebate_rate,
        "dcc_rebate_volume":  international_volume if dcc_rebate_rate > 0 else 0.0,
    }


def generate_quote(
    fee_items: list,
    rate_card: dict = None,
    terminal_count: int = 1,
    billing_days: int = 30,
    their_terminal_override: float | None = None,
) -> dict:
    """
    Master function — runs the full rate-engine pipeline.

    If rate_card is None, DEFAULT_RATE_CARD is used.

    Returns:
        {
            "their_costs":          dict,
            "our_costs":            dict,
            "monthly_saving":       float,
            "annual_saving":        float,
            "saving_percentage":    float,
            "rate_card_validation": dict,
            "warnings":             list[str],
            "billing_days":         int,
            "terminal_count":       int,
            "rate_card_used":       dict,
        }
    """
    if rate_card is None:
        rate_card = DEFAULT_RATE_CARD

    validation  = validate_rate_card(rate_card)
    their_costs = calculate_their_costs(fee_items, billing_days)

    # Rental billed separately is missing from the statement, so the consultant
    # can type in what the merchant says they pay.
    if their_terminal_override:
        their_costs["grand_total"] = round(
            their_costs["grand_total"] - their_costs["terminal_total"] + their_terminal_override, 2
        )
        their_costs["terminal_total"] = round(their_terminal_override, 2)

    our_costs   = calculate_our_costs(fee_items, rate_card, terminal_count, billing_days)

    their_total = their_costs["grand_total"]
    our_total   = our_costs["grand_total"]

    monthly_saving    = their_total - our_total
    annual_saving     = monthly_saving * 12
    saving_percentage = (monthly_saving / their_total * 100) if their_total > 0 else 0.0

    return {
        "their_costs":          their_costs,
        "our_costs":            our_costs,
        "monthly_saving":       round(monthly_saving,    2),
        "annual_saving":        round(annual_saving,     2),
        "saving_percentage":    round(saving_percentage, 2),
        "rate_card_validation": validation,
        "warnings":             validation["warnings"],
        "billing_days":         billing_days,
        "terminal_count":       terminal_count,
        "rate_card_used":       rate_card,
        "dcc_rebate_amount":    our_costs.get("dcc_rebate_amount", 0.0),
        "dcc_rebate_rate":      our_costs.get("dcc_rebate_rate",   0.0),
        "dcc_rebate_volume":    our_costs.get("dcc_rebate_volume", 0.0),
    }
