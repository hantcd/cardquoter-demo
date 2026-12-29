# Privacy

A card statement holds a business's name, address, bank details and turnover.
Working out a quote needs none of the first three.

## What happens to a statement

1. The PDF text is read on the server with `pdfplumber`.
2. `redaction.py` removes identity from that text, on the server.
3. Only the redacted text goes to Claude, which returns a list of fees.
4. The quote is worked out on the server.

| Removed | Kept |
|---|---|
| Business, trading and contact names | Fee names, rates and amounts |
| Addresses, postcodes and Eircodes | Card sales by card type |
| Email addresses and phone numbers | Transaction counts |
| IBAN, BIC, account number, sort code | Billing dates |
| Merchant ID, terminal ID, VAT number | Card brands |

## How redaction works

Most details have a shape, so patterns catch them. Names don't. On the first
page, a line is kept only if it is a priced fee row or made entirely of known
statement words. Any name removed there is also removed from later pages.

## Limits

- A name that appears only after the first page can get through.
- A name made entirely of statement words ("Merchant Services") is kept.
- A name on the same line as a price on the first page can get through, unless
  it also appears on a line of its own.
- Card sales figures are kept, because the quote needs them.
- The original PDF stays in `backend/uploads`. Records carry a 30-day expiry
  date, but nothing deletes them yet.
