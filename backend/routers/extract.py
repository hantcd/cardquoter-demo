import os

from fastapi import APIRouter, Header, HTTPException
from fastapi.responses import FileResponse
from typing import Any

from services.pocketbase import validate_token, get_record, update_record, get_first_record
from services import pdf_parser, redaction, fee_extractor

router = APIRouter(prefix="/extract", tags=["extract"])


@router.post("/{file_id}")
async def trigger_extraction(
    file_id: str,
    authorization: str = Header(...),
):
    """
    Run the full extraction pipeline for an uploaded statement file.

    Privacy contract (enforced by call order):
      1. pdf_parser extracts raw text     — local only
      2. redaction strips all PII         — local only
      3. fee_extractor calls Claude API   — receives REDACTED text only
      Raw text never leaves the server.

    Steps:
      1. Validate token → consultant_id
      2. Fetch statement_files record — verify consultant owns the statement
      3. Update statements status → "extracting"
      4. Parse PDF locally (images → 400, OCR not yet implemented)
      5. Redact raw text + run audit
      6. Extract fees via Claude (redacted text only)
      7. Update statements: fee_items, acquirer, redaction_audit, status="analysed"
      8. Return statement_id, acquirer, fee_items, redaction_audit
    """
    consultant_id = await validate_token(authorization)
    token = authorization.split(" ", 1)[1]

    # -- Fetch statement_files record ----------------------------------------
    file_record = await get_record("statement_files", file_id, token=token)

    statement_id = file_record.get("statement_id")
    if not statement_id:
        raise HTTPException(
            status_code=400,
            detail="statement_files record has no statement_id — was this uploaded correctly?",
        )

    # -- Verify ownership via the parent statements record -------------------
    statement = await get_record("statements", statement_id, token=token)
    if statement.get("consultant_id") != consultant_id:
        raise HTTPException(
            status_code=403,
            detail="Not authorised to extract this statement",
        )

    # -- Mark as extracting --------------------------------------------------
    await update_record("statements", statement_id, {"status": "extracting"}, token=token)

    # -- Resolve local file path ---------------------------------------------
    local_path = file_record.get("file_path")
    if not local_path:
        await update_record("statements", statement_id, {"status": "failed"}, token=token)
        raise HTTPException(status_code=400, detail="No file path stored on record")

    file_type = statement.get("file_type", "")

    # -- Route by file type --------------------------------------------------
    if file_type == "pdf":
        parse_result = pdf_parser.extract_text_from_pdf(local_path)

        if not parse_result["success"]:
            await update_record("statements", statement_id, {"status": "failed"}, token=token)
            raise HTTPException(
                status_code=422,
                detail=f"PDF parse failed: {parse_result['error']}",
            )

        if parse_result["is_scanned"]:
            await update_record("statements", statement_id, {"status": "failed"}, token=token)
            raise HTTPException(
                status_code=400,
                detail="Scanned (image-based) PDF detected. OCR is not yet implemented.",
            )

        raw_text = parse_result["raw_text"]
        acquirer = parse_result["acquirer"]

    else:
        # jpg / png
        await update_record("statements", statement_id, {"status": "failed"}, token=token)
        raise HTTPException(
            status_code=400,
            detail="OCR for image files is not yet implemented. Please upload a digital PDF.",
        )

    await update_record("statements", statement_id,
        {"progress": "Reading statement..."}, token=token)

    # -- Redact (privacy-critical — must run before any external call) -------
    redacted_text = redaction.redact_statement_text(raw_text)
    audit = redaction.audit_redaction(raw_text)

    await update_record("statements", statement_id,
        {"progress": "Removing personal data..."}, token=token)

    # -- Extract fees (Claude API receives REDACTED text only) ---------------
    await update_record("statements", statement_id,
        {"progress": "Identifying fees..."}, token=token)

    extraction = fee_extractor.extract_fees(redacted_text, acquirer)

    if not extraction["success"]:
        await update_record("statements", statement_id, {"status": "failed"}, token=token)
        raise HTTPException(
            status_code=422,
            detail=f"Fee extraction failed: {extraction['error']}",
        )

    fee_items = extraction["fees"]

    await update_record("statements", statement_id,
        {"progress": f"Found {len(fee_items)} fees..."}, token=token)

    # -- Persist results to PocketBase ---------------------------------------
    await update_record("statements", statement_id, {
        "fee_items": fee_items,
        "acquirer": acquirer,
        "redaction_audit": audit,
        "status": "analysed",
        "progress": "Complete",
    }, token=token)

    return {
        "statement_id": statement_id,
        "acquirer": acquirer,
        "fee_items": fee_items,
        "redaction_audit": audit,
    }


@router.get("/{statement_id}/status")
async def get_extraction_status(
    statement_id: str,
    authorization: str = Header(...),
):
    """
    Return the current extraction status and progress message for a statement.
    Used by the mobile app to poll progress during extraction.
    """
    consultant_id = await validate_token(authorization)
    token = authorization.split(" ", 1)[1]

    statement = await get_record("statements", statement_id, token=token)
    if statement.get("consultant_id") != consultant_id:
        raise HTTPException(status_code=403, detail="Not authorised")

    return {
        "statement_id": statement_id,
        "status": statement.get("status"),
        "progress": statement.get("progress", "Processing..."),
        "fee_count": len(statement.get("fee_items") or []),
    }


@router.get("/{statement_id}/file")
async def get_statement_file(
    statement_id: str,
    authorization: str = Header(...),
):
    """
    Serve the original uploaded statement file (PDF or image).
    Used by the mobile app to let the consultant verify extracted figures.
    Verifies ownership before serving.
    """
    consultant_id = await validate_token(authorization)
    token = authorization.split(" ", 1)[1]

    statement = await get_record("statements", statement_id, token=token)
    if statement.get("consultant_id") != consultant_id:
        raise HTTPException(status_code=403, detail="Not authorised")

    file_record = await get_first_record(
        "statement_files",
        f'statement_id="{statement_id}"',
        token=token,
    )
    if not file_record:
        raise HTTPException(status_code=404, detail="No file record found for this statement")

    file_path = file_record.get("file_path")
    if not file_path or not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File not found on server")

    file_type = statement.get("file_type", "pdf")
    media_type = "application/pdf" if file_type == "pdf" else "image/jpeg"
    filename = statement.get("file_name", f"statement.{file_type}")

    return FileResponse(file_path, media_type=media_type, filename=filename)


@router.patch("/{statement_id}/fees")
async def update_fee_items(
    statement_id: str,
    body: dict[str, Any],
    authorization: str = Header(...),
):
    """
    Update fee_items on a statement record.
    Used when a consultant recategorises a fee after extraction.
    Verifies ownership before writing.
    """
    consultant_id = await validate_token(authorization)
    token = authorization.split(" ", 1)[1]

    statement = await get_record("statements", statement_id, token=token)
    if statement.get("consultant_id") != consultant_id:
        raise HTTPException(status_code=403, detail="Not authorised")

    fee_items = body.get("fee_items")
    if not fee_items:
        raise HTTPException(status_code=400, detail="fee_items required")

    await update_record("statements", statement_id, {
        "fee_items": fee_items,
    }, token=token)

    return {
        "status": "updated",
        "statement_id": statement_id,
        "fee_count": len(fee_items),
    }
