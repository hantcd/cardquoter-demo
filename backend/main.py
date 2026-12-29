import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

# Load environment variables from .env file
load_dotenv()

# PocketBase connects via its REST API — no SDK required at startup.
# All PocketBase interactions use httpx to call the PocketBase REST endpoints.
# See: https://pocketbase.io/docs/ for collection and auth endpoints.

from routers import upload, extract, quotes

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(
    title="CardQuoter",
    description="Payments consulting quote generator for merchant card machine statements",
    version="0.1.0",
)

# CORS — open during development, lock down to specific origins in production
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(upload.router)
app.include_router(extract.router)
app.include_router(quotes.router)


@app.on_event("startup")
async def startup_event():
    logger.info("CardQuoter backend starting...")


@app.get("/health")
def health_check():
    return {"status": "ok", "app": "CardQuoter", "version": "0.1.0"}
