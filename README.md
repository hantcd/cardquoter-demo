# CardQuoter

Reads a business's card payment statement and shows what it would save by
switching provider.

I built this in 2025 while selling card payments in Dublin. Reading a
competitor's statement and working out a quote by hand took 20 to 40 minutes.
CardQuoter cut that to under 2, so I could quote while still sitting with the
owner.

> **This is a demo copy.** Every business, payment company and rate in it is
> invented.

![The app: review fees, see the quote, change the rates](docs/app.png)

## Try it

You need Python 3.10 or newer. No API key or account needed.

```
pip install -r backend/requirements.txt
python demo.py
```

Open `demo_report.html` to see two sample statements: the original text, the
text with identity removed, and the quote.

To have Claude read the fees, set `ANTHROPIC_API_KEY` and add `--live`. Without
it, a simple reader that only knows the two samples stands in for Claude.

## How it works

1. **Read** the text from the PDF, on the server.
2. **Remove** names, addresses and account details, on the server.
3. **Extract** each fee. Claude gets the redacted text and returns a list.
4. **Check** that list. Code drops junk rows, fills known gaps and fixes signs.
5. **Quote** with ordinary arithmetic. Claude never does the sums.

The consultant can then move a fee to another category, or change a rate and see
the total update.

## Two decisions I'd defend

**Claude reads, code calculates.** Statement layouts vary too much for templates,
which suits a language model. A price in front of a customer has to be right and
repeatable, which suits plain code with tests.

**Redaction keeps only what it recognises.** An early version kept any line
containing a fee word. "The Coffee House" contains "fee", so the name slipped
through. Now a first-page line is removed unless it is clearly part of the
statement. [How it works, and its limits](docs/privacy.md).

## Not finished

- Scanned or photographed statements are rejected.
- Uploaded files get a 30-day expiry date, but nothing deletes them yet.
- New statement layouts need checking by a person before a quote is sent.
- Compliance fees on the old statement are assumed to be zero on the new deal.

## Run the whole app

The app is React Native (Expo), the API is FastAPI, and the database is
[PocketBase 0.22](https://github.com/pocketbase/pocketbase/releases/tag/v0.22.20).
Put the PocketBase program in `pocketbase/`, then use three terminals:

```
cd pocketbase && ./pocketbase serve
cd backend && cp .env.example .env && uvicorn main:app --host 0.0.0.0
cd mobile && npm install && npx expo start
```

Create a user in PocketBase, then put your computer's address and that user's
token in `mobile/src/config.js`.

## Tests

```
pip install -r backend/requirements-dev.txt
pytest backend
```

I built the original solo. This demo copy was prepared with Claude.
