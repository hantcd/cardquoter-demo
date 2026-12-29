from fastapi import APIRouter, Header, HTTPException

from schemas import GenerateQuoteRequest
from services.pocketbase import validate_token, get_record, create_record
from services.rate_engine import DEFAULT_RATE_CARD, validate_rate_card, generate_quote

router = APIRouter(prefix="/quotes", tags=["quotes"])


@router.post("/generate")
async def generate_quote_endpoint(
    body: GenerateQuoteRequest,
    authorization: str = Header(...),
):
    """
    Generate a savings quote from an analysed statement.

    Steps:
      1. Validate token → consultant_id
      2. Fetch statements record — verify ownership and status=="analysed"
      3. Resolve rate card (provided or DEFAULT_RATE_CARD)
      4. validate_rate_card() — 400 on hard errors, warnings pass through
      5. generate_quote() — full rate-engine pipeline
      6. Create quotes record in PocketBase
      7. Return full quote dict with warnings
    """
    consultant_id = await validate_token(authorization)
    token = authorization.split(" ", 1)[1]

    # -- Fetch and verify statement ------------------------------------------
    statement = await get_record("statements", body.statement_id, token=token)

    if statement.get("consultant_id") != consultant_id:
        raise HTTPException(
            status_code=403,
            detail="Not authorised to access this statement",
        )

    status = statement.get("status")
    if status != "analysed":
        raise HTTPException(
            status_code=400,
            detail=f"Statement status is '{status}' — must be 'analysed' before generating a quote",
        )

    fee_items = statement.get("fee_items") or []
    acquirer = statement.get("acquirer", "unknown")

    # -- Resolve rate card ---------------------------------------------------
    if body.rate_card_override:
        # Inline override from live calculator takes precedence
        rate_card = body.rate_card_override
    elif body.rate_card_id:
        rate_card_record = await get_record("rate_cards", body.rate_card_id, token=token)
        if rate_card_record.get("consultant_id") != consultant_id:
            raise HTTPException(
                status_code=403,
                detail="Not authorised to use this rate card",
            )
        rate_card = rate_card_record.get("rates") or DEFAULT_RATE_CARD
    else:
        rate_card = DEFAULT_RATE_CARD

    # -- Validate rate card — hard errors block; warnings pass through -------
    validation = validate_rate_card(rate_card)
    if not validation["valid"]:
        raise HTTPException(
            status_code=400,
            detail={"errors": validation["errors"]},
        )

    # -- Run rate engine -----------------------------------------------------
    quote_result = generate_quote(
        fee_items=fee_items,
        rate_card=rate_card,
        terminal_count=body.terminal_count,
        billing_days=body.billing_days,
        their_terminal_override=body.their_terminal_override,
    )

    # -- Persist quote to PocketBase -----------------------------------------
    quote_record = await create_record("quotes", {
        "consultant_id": consultant_id,
        "statement_id": body.statement_id,
        "rate_card_id": body.rate_card_id or "",
        "merchant_email": body.merchant_email,
        "current_fees": quote_result["their_costs"],
        "proposed_fees": quote_result["our_costs"],
        "total_current": quote_result["their_costs"]["grand_total"],
        "total_proposed": quote_result["our_costs"]["grand_total"],
        "total_savings": quote_result["monthly_saving"],
        "savings_percentage": quote_result["saving_percentage"],
    }, token=token)

    return {
        "quote_id": quote_record["id"],
        "statement_id": body.statement_id,
        "acquirer": acquirer,
        **quote_result,
    }


@router.get("/{quote_id}")
async def get_quote(
    quote_id: str,
    authorization: str = Header(...),
):
    """
    Retrieve a previously generated quote by ID.
    Enforces consultant ownership — only the owning consultant can read it.
    """
    consultant_id = await validate_token(authorization)
    token = authorization.split(" ", 1)[1]

    quote = await get_record("quotes", quote_id, token=token)

    if quote.get("consultant_id") != consultant_id:
        raise HTTPException(
            status_code=403,
            detail="Not authorised to access this quote",
        )

    return quote
