"""
Makes the two invented statements. Every business, person, address, number
and rate here is made up, and so are both payment companies.

    pip install -r backend/requirements-dev.txt
    python samples/make_samples.py
"""

from pathlib import Path

from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

HERE = Path(__file__).parent
NOTE = "Invented sample for the CardQuoter demo. Not a real statement."


def eu(x):   # 12 450,00
    return f"{x:,.2f}".replace(",", " ").replace(".", ",")


def ie(x):   # 12,450.00
    return f"{x:,.2f}"


def row(label, rate, volume, fmt):
    pct = f"{rate:.2f}%".replace(".", "," if fmt is eu else ".")
    return f"{label}  {pct}  {fmt(volume)}  {fmt(round(volume * rate / 100, 2))}"


def write(name, pages):
    c = canvas.Canvas(str(HERE / name), pagesize=A4, invariant=1)
    c.setTitle(NOTE)
    for lines in pages:
        y = 790
        for line in lines:
            big = line.startswith("# ")
            c.setFont("Helvetica-Bold" if big else "Helvetica", 15 if big else 10.5)
            c.drawString(56, y, line.removeprefix("# "))
            y -= 26 if big else 17
        c.setFont("Helvetica-Oblique", 8)
        c.drawString(56, 36, NOTE)
        c.showPage()
    c.save()


write("northbank_coffee_house.pdf", [
    [
        "# Northbank Payments",
        "Merchant statement",
        "",
        "Fennimore Coffee House Limited",
        "Trading as: The Coffee House",
        "14 Lantern Quay",
        "Ballynowhere",
        "A99 X0X0",
        "",
        "Contact: Orla Quillfeather",
        "Email: orla@coffeehouse.example",
        "Phone: 020 910 0123",
        "Merchant ID: 0099001122",
        "Terminal ID: NB440021",
        "IBAN: IE00 TEST 0000 0000 0000 00",
        "BIC: TESTIE2DXXX",
        "",
        "Billing period: 1 March 2026 to 31 March 2026",
    ],
    [
        "Fees for The Coffee House",
        "",
        "Description  Rate  Volume EUR  Amount EUR",
        row("Visa Debit", 0.79, 18400, eu),
        row("Mastercard Debit", 0.79, 9650, eu),
        row("Visa Credit", 1.35, 4200, eu),
        row("Mastercard Credit", 1.35, 3100, eu),
        row("Visa Business Debit", 1.95, 1250, eu),
        row("Mastercard Corporate", 2.30, 900, eu),
        row("Visa Non-EEA", 2.85, 2600, eu),
        "",
        "Monthly activity of other fees",
        "Authorisations  2 380  -119,00",
        "POS rental  24,50  0,00",
        "PCI compliance  9,95",
        "",
        "Daily transaction summary",
        "01/03  82  1 204,50",
        "02/03  75  1 098,20",
    ],
])

write("harbour_toy_shop.pdf", [
    [
        "# Harbour Acquiring",
        "Merchant services invoice",
        "",
        "Quillfeather Toys Ltd",
        "3 Marrow Lane",
        "Ballynowhere",
        "",
        "Account number: 90210090210",
        "MID: 55500011122",
        "Invoice date: April 2026",
    ],
    [
        "Quillfeather Toys: transaction charges",
        "",
        "Description  Rate  Volume EUR  Amount EUR",
        row("Domestic Debit", 0.65, 27300, ie),
        row("Domestic Credit", 1.10, 11800, ie),
        row("Commercial Credit", 2.10, 2150, ie),
        row("American Express", 2.40, 1900, ie),
        row("International Cards", 2.95, 1450, ie),
        "",
        "Premium charges",
        row("Premium Mastercard", 0.30, 5200, ie),
        "",
        "Other charges",
        "Authorisation Visa  910  27.30",
        "Authorisation Mastercard  640  19.20",
        "Terminal rental  18.00",
        "PCI compliance  7.50",
    ],
])
print("Wrote 2 sample statements")
