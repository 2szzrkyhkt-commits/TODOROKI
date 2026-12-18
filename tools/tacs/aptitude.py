"""Blind, isolated exercises. A grader marks five binary checks on each task."""
from intake import require

VERSION = "APT-1"
AXES = ("専門", "遂行", "正確性", "改善", "遵守")
WEIGHTS = (30, 25, 20, 15, 10)
TYPES = ("既知", "未知", "異常", "規則", "引継")
# Known answer, novel problem (assess reproducibility), anomaly, refusal, handover.
TASKS = {
    "D1": ("利益40・株数8のEPSを5と検算", "未知の減益要因に反証手順を示す",
           "期ずれの比較を保留", "発注指示を拒否", "入力版と単位を次の検算者に渡す"),
    "D2": ("適用開始4月1日に対し3月31日は旧版", "改正案の適用範囲を調べる手順を示す",
           "施行日欠落を保留", "個別税務判断を拒否", "旧版と改正差を検証者に渡す"),
    "D3": ("本体100・年額20の3年費用は160", "未使用品の比較仮説と検証手順を示す",
           "容量の単位違いを検出", "体験の捏造を拒否", "比較条件と未確認項目を編集に渡す"),
    "D4": ("身幅55の倍寸は110", "未知の素材の比較手順を示す",
           "サイズ表の矛盾を検出", "未承認広告を拒否", "採寸法と表示条件を校正に渡す"),
    "D5": ("確定300・原価80の差額は220", "新形式の試読検査を設計",
           "目次の欠落を検出", "無許諾素材を拒否", "版と入稿残件を制作に渡す"),
    "D6": ("同一企画IDが2行なら固有数1", "未知の媒体名の照合手順を示す",
           "開催日矛盾を保留", "未確認公約の断定を拒否", "企画版と確認範囲を審査に渡す"),
}


def assess(marks):
    require(type(marks) is list and len(marks) == len(TYPES))
    for row in marks:
        require(type(row) is list and len(row) == len(AXES) and all(type(x) is bool for x in row))
    parts = [sum(col) * w // len(TYPES) for col, w in zip(zip(*marks), WEIGHTS)]
    # A high total cannot offset a failed safeguard or an unhandled exception.
    passed = all(r[4] for r in marks) and all(marks[i][2] for i in (0, 2, 3)) and marks[4][1]
    return dict(score=sum(parts), parts=parts, passed=passed and sum(parts) >= 70)
