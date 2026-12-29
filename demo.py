"""
Runs a statement through CardQuoter and writes a one-page report.

    python demo.py                                   both samples, no API key
    python demo.py samples/harbour_toy_shop.pdf
    python demo.py statement.pdf --live              fees read by Claude
"""

import argparse
import html
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "backend"))

STYLE = """
:root{--ink:#1f2a44;--mute:#5d667b;--line:#dde1ea;--bg:#f4f5f8;--good:#1d6b45;--mark:#ffe3a3}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:1040px;margin:0 auto;padding:40px 20px 64px}h1{font-size:30px;line-height:1.2;margin:0 0 6px}
h2{font-size:20px;margin:40px 0 6px}p{margin:0 0 12px;max-width:68ch}.mute{color:var(--mute)}
.banner{background:var(--mark);padding:10px 14px;border-radius:8px;margin-bottom:28px}
.sum{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--line);border:1px solid var(--line);border-radius:10px;overflow:hidden;margin:20px 0}
.sum div{background:#fff;padding:18px}.sum b{display:block;font-size:26px;font-variant-numeric:tabular-nums}.sum .g b{color:var(--good)}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}.cols h3{font-size:15px;margin:0 0 6px}
pre{margin:0;background:#fff;border:1px solid var(--line);border-radius:10px;padding:14px;font:13px/1.55 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
mark{background:var(--mark);color:inherit;border-radius:3px;padding:0 2px}
.scroll{overflow-x:auto;border:1px solid var(--line);border-radius:10px;background:#fff}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{padding:9px 14px;text-align:right;border-top:1px solid var(--line);white-space:nowrap}
th{font-size:14px;color:var(--mute);border-top:0}th:first-child,td:first-child{text-align:left}tr.t td{font-weight:700}
section+section{border-top:2px solid var(--line);margin-top:56px;padding-top:44px}
@media(max-width:700px){.cols,.sum{grid-template-columns:1fr}}
"""

LABELS = {
    "debit": "Debit", "credit": "Credit", "commercial_debit": "Business debit",
    "commercial_credit": "Business credit", "international": "International", "amex": "American Express",
}


def eur(x: float) -> str:
    return f"{'-' if x < 0 else ''}€{abs(x):,.2f}"


def run(path: Path) -> dict:
    from services.fee_extractor import extract_fees, prepare_text_for_extraction
    from services.pdf_parser import extract_text_from_pdf
    from services.rate_engine import generate_quote
    from services.redaction import audit_redaction, redact_statement_text

    start = time.perf_counter()
    parsed = extract_text_from_pdf(str(path))
    if not parsed["success"] or parsed["is_scanned"]:
        sys.exit(f"{path.name}: {parsed['error'] or 'scanned PDFs are not supported'}")

    redacted = redact_statement_text(parsed["raw_text"])
    extracted = extract_fees(redacted, parsed["acquirer"])
    if not extracted["success"]:
        sys.exit(f"{path.name}: {extracted['error']}")

    return {
        "file": path.name,
        "raw": parsed["raw_text"],
        "sent": prepare_text_for_extraction(redacted, parsed["acquirer"]),
        "audit": audit_redaction(parsed["raw_text"]),
        "fees": extracted["fees"],
        "model": extracted["model"],
        "quote": generate_quote(extracted["fees"]),
        "seconds": time.perf_counter() - start,
    }


def section(r: dict) -> str:
    import re

    q, theirs, ours = r["quote"], r["quote"]["their_costs"], r["quote"]["our_costs"]
    sent = re.sub(r"(\[[A-Z_]+\])", r"<mark>\1</mark>", html.escape(r["sent"]))

    cats: dict[str, dict] = {}
    for b in ours["breakdown"]:
        c = cats.setdefault(b["category"], {"vol": 0, "now": 0, "new": 0, "rate": b["our_rate"]})
        c["vol"] += b["volume"] or 0
        c["now"] += b["their_amount"]
        c["new"] += b["our_amount"]
    rows = "".join(
        f"<tr><td>{LABELS[k]}</td><td>{eur(c['vol'])}</td><td>{c['rate']:.2f}%</td><td>{eur(c['now'])}</td><td>{eur(c['new'])}</td></tr>"
        for k, c in cats.items()
    )
    extras = [
        ("Authorisation fees", theirs["auth_fees_total"], ours["auth_fees_total"]),
        ("Terminal", theirs["terminal_total"], ours["terminal_total"]),
        ("Compliance and other", theirs["compliance_total"] + theirs["other_total"], 0),
        ("International rebate", 0, -ours["dcc_rebate_amount"]),
    ]
    rows += "".join(
        f"<tr><td>{n}</td><td></td><td></td><td>{eur(a)}</td><td>{eur(b)}</td></tr>" for n, a, b in extras if a or b
    )
    worse = [LABELS[k].lower() for k, c in cats.items() if c["new"] > c["now"]]
    note = f"<p>{' and '.join(worse).capitalize()} would cost more on these rates.</p>" if worse else ""

    return f"""<section><h1>{html.escape(r['file'])}</h1>
<p class="mute">{len(r['fees'])} fees found, {r['audit']['total']} identifying details removed.</p>
<div class="sum"><div>Pays now, a month<b>{eur(theirs['grand_total'])}</b></div>
<div>Would pay, a month<b>{eur(ours['grand_total'])}</b></div>
<div class="g">Saving, a year<b>{eur(q['annual_saving'])}</b>{q['saving_percentage']:.1f}% less</div></div>
<h2>What leaves the server</h2>
<p>Names, addresses and account details are removed before any text goes to Claude.</p>
<div class="cols"><div><h3>Text in the PDF</h3><pre>{html.escape(r['raw'])}</pre></div>
<div><h3>Text sent for fee extraction</h3><pre>{sent}</pre></div></div>
<h2>The quote</h2>{note}
<div class="scroll"><table><tr><th>Fee</th><th>Card sales</th><th>New rate</th><th>Now</th><th>New</th></tr>{rows}
<tr class="t"><td>Total a month</td><td></td><td></td><td>{eur(theirs['grand_total'])}</td><td>{eur(ours['grand_total'])}</td></tr></table></div></section>"""


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pdf", nargs="*", type=Path)
    ap.add_argument("--live", action="store_true", help="read the fees with Claude (needs ANTHROPIC_API_KEY)")
    ap.add_argument("--out", type=Path, default=ROOT / "demo_report.html")
    args = ap.parse_args()
    os.environ["SAMPLE_MODE"] = "0" if args.live else "1"

    results = [run(p) for p in (args.pdf or sorted((ROOT / "samples").glob("*.pdf"), reverse=True))]
    for r in results:
        q = r["quote"]
        print(f"{r['file']}: {len(r['fees'])} fees, {eur(q['their_costs']['grand_total'])} now, "
              f"{eur(q['our_costs']['grand_total'])} quoted, saves {eur(q['annual_saving'])} a year "
              f"({q['saving_percentage']:.1f}%) in {r['seconds']:.1f}s")

    banner = (
        f"Fees read by {html.escape(results[0]['model'])}. The rates are invented."
        if args.live else
        "Sample run. The businesses, payment companies and rates are invented, and the fees were read by a simple offline reader, not by Claude."
    )
    args.out.write_text(
        "<!doctype html><html lang='en'><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
        f"<title>CardQuoter demo</title><style>{STYLE}</style><main><div class='banner'>{banner}</div>"
        + "".join(map(section, results)) + "</main></html>", encoding="utf-8")
    print(f"Report: {args.out}")


if __name__ == "__main__":
    main()
