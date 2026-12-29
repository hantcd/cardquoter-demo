import os
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Header, HTTPException, UploadFile, File

from services.pocketbase import validate_token, create_record

router = APIRouter(prefix="/upload", tags=["upload"])

ALLOWED_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png"}
MAX_SIZE_BYTES = 20 * 1024 * 1024  # 20 MB

# backend/uploads/ — two levels up from this file (routers/ → backend/)
UPLOAD_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "uploads")


@router.post("/statement")
async def upload_statement(
    file: UploadFile = File(...),
    authorization: str = Header(...),
):
    """
    Accept a PDF or image statement file from the mobile app.

    Steps:
      1. Validate Bearer token → get consultant_id
      2. Validate file extension (pdf, jpg, png only)
      3. Read content and validate size (max 20 MB)
      4. Save to backend/uploads/<uuid>_<original_filename>
      5. Create statement_files record with local path
      6. Create statements record with status "uploaded"
      7. Update statement_files with new statement_id
      8. Return file_id, statement_id, file_name, status
    """
    consultant_id = await validate_token(authorization)
    token = authorization.split(" ", 1)[1]

    # -- File type validation ------------------------------------------------
    original_name = file.filename or "upload"
    ext = os.path.splitext(original_name)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Allowed: pdf, jpg, png",
        )

    # Normalise jpeg → jpg for the file_type field
    file_type = ext.lstrip(".")
    if file_type == "jpeg":
        file_type = "jpg"

    # -- Size validation -----------------------------------------------------
    content = await file.read()
    if len(content) > MAX_SIZE_BYTES:
        raise HTTPException(
            status_code=400,
            detail=f"File exceeds 20 MB limit ({len(content) // (1024*1024)} MB uploaded)",
        )

    # -- Save to disk --------------------------------------------------------
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    unique_name = f"{uuid.uuid4()}_{original_name}"
    local_path = os.path.join(UPLOAD_DIR, unique_name)

    with open(local_path, "wb") as fh:
        fh.write(content)

    # -- PocketBase: create statements record --------------------------------
    now = datetime.now(timezone.utc)
    expires_at = (now + timedelta(days=30)).strftime("%Y-%m-%d %H:%M:%S.000Z")

    statement_record = await create_record("statements", {
        "consultant_id": consultant_id,
        "file_name": original_name,
        "file_type": file_type,
        "status": "uploaded",
        "expires_at": expires_at,
    }, token=token)
    statement_id = statement_record["id"]

    # -- PocketBase: create statement_files record with real statement_id -----
    file_record = await create_record("statement_files", {
        "statement_id": statement_id,
        "file_path": local_path,
    }, token=token)
    file_id = file_record["id"]

    return {
        "file_id": file_id,
        "statement_id": statement_id,
        "file_name": original_name,
        "status": "uploaded",
    }
