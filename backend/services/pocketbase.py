"""
PocketBase REST client for CardQuoter.
All external PocketBase calls go through this module.
"""
import os
import httpx
from fastapi import HTTPException

PB_URL = os.getenv("POCKETBASE_URL", "http://127.0.0.1:8090")


async def validate_token(authorization: str) -> str:
    """
    Validate a PocketBase auth token from the Authorization header.
    Returns consultant_id on success. Raises HTTP 401 on failure.
    """
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or malformed Authorization header")

    token = authorization.split(" ", 1)[1]

    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post(
            f"{PB_URL}/api/collections/users/auth-refresh",
            headers={"Authorization": f"Bearer {token}"},
        )

    if resp.status_code != 200:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    data = resp.json()
    consultant_id = data.get("record", {}).get("id")
    if not consultant_id:
        raise HTTPException(status_code=401, detail="Could not extract user id from token")

    return consultant_id


async def get_record(collection: str, record_id: str, token: str | None = None) -> dict:
    """Fetch a single record by id. Raises 404 if not found."""
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(
            f"{PB_URL}/api/collections/{collection}/records/{record_id}",
            headers=headers,
        )

    if resp.status_code == 404:
        raise HTTPException(
            status_code=404,
            detail=f"{collection} record {record_id} not found"
        )
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"PocketBase error: {resp.text}")

    return resp.json()


async def create_record(collection: str, data: dict, token: str | None = None) -> dict:
    """Create a new record. Returns the created record dict."""
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.post(
            f"{PB_URL}/api/collections/{collection}/records",
            json=data,
            headers=headers,
        )

    if resp.status_code not in (200, 201):
        raise HTTPException(
            status_code=502,
            detail=f"PocketBase create failed: {resp.text}"
        )

    return resp.json()


async def update_record(collection: str, record_id: str, data: dict, token: str | None = None) -> dict:
    """Patch an existing record. Returns the updated record dict."""
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.patch(
            f"{PB_URL}/api/collections/{collection}/records/{record_id}",
            json=data,
            headers=headers,
        )

    if resp.status_code != 200:
        raise HTTPException(
            status_code=502,
            detail=f"PocketBase update failed: {resp.text}"
        )

    return resp.json()


async def get_first_record(collection: str, filter_str: str, token: str | None = None) -> dict | None:
    """
    Fetch the first record matching a filter expression.
    Returns None if no match. Example: 'statement_id="abc123"'
    """
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(
            f"{PB_URL}/api/collections/{collection}/records",
            params={"filter": filter_str, "perPage": 1},
            headers=headers,
        )

    if resp.status_code != 200:
        raise HTTPException(
            status_code=502,
            detail=f"PocketBase query failed: {resp.text}"
        )

    items = resp.json().get("items", [])
    return items[0] if items else None
