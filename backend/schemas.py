from pydantic import BaseModel, Field


class GenerateQuoteRequest(BaseModel):
    statement_id: str
    rate_card_id: str | None = Field(default=None, description="A saved rate card. Default rates are used if omitted.")
    rate_card_override: dict | None = Field(default=None, description="Inline rates. Takes precedence over rate_card_id.")
    their_terminal_override: float | None = Field(default=None, description="Terminal cost in euro, when it is not on the statement.")
    terminal_count: int = 1
    billing_days: int = 30
    merchant_email: str | None = None
