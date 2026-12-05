"""Parse and format explicit monetary amounts in Japanese financial copy. No network or floats."""
from dataclasses import dataclass
from decimal import Decimal
import re
import unicodedata

SCALES = {
    "兆": 10**12, "千億": 10**11, "百億": 10**10, "十億": 10**9, "億": 10**8,
    "千万": 10**7, "百万": 10**6, "十万": 10**5, "万": 10**4,
    "千": 10**3, "百": 10**2, "十": 10,
}
CURRENCIES = {
    "円": "JPY", "日本円": "JPY", "米ドル": "USD", "ドル": "USD",
    "香港ドル": "HKD", "台湾ドル": "TWD", "豪ドル": "AUD", "カナダドル": "CAD",
    "ユーロ": "EUR", "英ポンド": "GBP", "人民元": "CNY",
}
SIGNS = {"マイナス": "-", "プラス": "+", "−": "-", "▲": "-", "△": "-", "-": "-", "+": "+"}
DIGITS = r"[0-9０-９]+(?:[,，][0-9０-９]{3})*(?:[.．][0-9０-９]+)?"
SCALE = "|".join(sorted(SCALES, key=len, reverse=True))
UNIT = "|".join(sorted(CURRENCIES, key=len, reverse=True))
PART = re.compile(f"({DIGITS})({SCALE})?")
NUMBER = f"(?:{DIGITS}(?:{SCALE}))+({DIGITS})?|{DIGITS}"
AMOUNT = re.compile(
    rf"(?<![0-9０-９.,，．])(?P<sign>マイナス|プラス|[+＋−－▲△-])?"
    rf"(?P<quantity>{NUMBER})(?P<currency>{UNIT})"
)

RANGE_START = re.compile(rf"(?<![0-9０-９.,，．])(?P<sign>マイナス|プラス|[+＋−－▲△-])?(?P<quantity>{NUMBER})(?P<separator>[〜～~–→])$")

@dataclass(frozen=True)
class Money:
    start: int
    end: int
    currency: str
    value: Decimal
    plus: bool

def amount_spans(source):
    """Return explicitly denominated amounts as exact base-unit values, with original offsets."""
    for match in AMOUNT.finditer(source):
        quantity = unicodedata.normalize("NFKC", match["quantity"])
        value = sum((Decimal(n.replace(",", "")) * SCALES.get(s, 1) for n, s in PART.findall(quantity)), Decimal(0))
        sign = SIGNS.get(unicodedata.normalize("NFKC", match["sign"] or ""), "")
        if sign == "-":
            value = -value
        currency = CURRENCIES[match["currency"]]
        # A trailing unit applies to both endpoints in ranges such as 30〜40億円.
        left = RANGE_START.search(source, 0, match.start())
        if left:
            pieces = PART.findall(unicodedata.normalize("NFKC", left["quantity"]))
            right = PART.findall(quantity)
            if len(pieces) == 1 and not pieces[0][1] and len(right) == 1:
                pieces = [(pieces[0][0], right[0][1])]
            left_value = sum((Decimal(n.replace(",", "")) * SCALES.get(s, 1) for n, s in pieces), Decimal(0))
            left_sign = SIGNS.get(unicodedata.normalize("NFKC", left["sign"] or ""), "")
            yield Money(left.start(), left.end("quantity"), currency, -left_value if left_sign == "-" else left_value, left_sign == "+")
        yield Money(match.start(), match.end(), currency, value, sign == "+")

def format_amount(amount, locale="en"):
    """Use unambiguous ISO currency codes and locale-specific numeric punctuation."""
    absolute = abs(amount.value)
    digits = format(absolute, ",f")
    whole, point, fraction = digits.partition(".")
    fraction = fraction.rstrip("0")
    if locale in {"es", "pt"}:
        whole = whole.replace(",", ".")
        point = ","
    signed = ("−" if amount.value < 0 else "+" if amount.plus else "") + whole
    if fraction:
        signed += point + fraction
    return amount.currency + " " + signed

def normalize_amounts(source, locale="en"):
    """Expand the currency spans in free text. Leave other quantities, ratios and words alone."""
    result = []
    previous = 0
    for amount in amount_spans(source):
        result.extend((source[previous:amount.start], format_amount(amount, locale)))
        previous = amount.end
    result.append(source[previous:])
    return "".join(result)

if __name__ == "__main__":
    for text, expected in {
        "278→328億円": "JPY 27,800,000,000→JPY 32,800,000,000",
        "−4〜−2百万円": "JPY −4,000,000〜JPY −2,000,000",
        "30〜40億円": "JPY 3,000,000,000〜JPY 4,000,000,000",
        "1,800〜2,000円": "JPY 1,800〜JPY 2,000",
        "16.20億円": "JPY 1,620,000,000",
        "6兆0719億1500万円": "JPY 6,071,915,000,000",
        "営業CFマイナス8.77億円、営業利益率11.28%。": "営業CFJPY −877,000,000、営業利益率11.28%。",
        "2.78億ドル": "USD 278,000,000",
        "2026年は1,800円から2,000円へ": "2026年はJPY 1,800からJPY 2,000へ",
        "前年比＋１７．２百万円": "前年比JPY +17,200,000",
        "△0.46億円": "JPY −46,000,000",
        "EPS320.50円": "EPSJPY 320.5",
        "為替1ドル＝145.25円": "為替USD 1＝JPY 145.25",
    }.items():
        assert normalize_amounts(text) == expected, (text, normalize_amounts(text), expected)
