"""
Expense anomaly detection, for human review.

Three checks:
  1. Statistical model: IsolationForest per category, once a category has enough history.
  2. Rule: amount far above the category's median (used when there is little history).
  3. Duplicates: same vendor and amount within 3 days.
Category spikes compare the current month with the prior monthly average.
Flags describe why an item stood out. They are never labelled as fraud.
"""
import statistics
from collections import defaultdict
from datetime import date, timedelta

import numpy as np
from sklearn.ensemble import IsolationForest

from app.schemas import AnomalyFlag, AnomalyRequest, AnomalyResponse, CategorySpike, ExpenseRow

MIN_FOR_MODEL = 10
MIN_FOR_RULE = 3
RULE_MULTIPLE = 3.0


def _ratio_text(amount: float, median: float) -> str:
    return f"₹{amount:,.0f} is {amount / median:.1f}× the usual ₹{median:,.0f} for this category."


def detect(req: AnomalyRequest) -> AnomalyResponse:
    by_cat: dict[str, list[ExpenseRow]] = defaultdict(list)
    for e in req.expenses:
        by_cat[e.category].append(e)

    reasons: dict[str, list[str]] = defaultdict(list)
    severity: dict[str, str] = {}
    methods_used: set[str] = set()

    for cat, rows in by_cat.items():
        amounts = [r.amount for r in rows]
        median = statistics.median(amounts)

        if len(rows) >= MIN_FOR_MODEL:
            methods_used.add("isolation_forest_v1")
            X = np.log1p(np.array(amounts)).reshape(-1, 1)
            model = IsolationForest(n_estimators=100, contamination=0.05, random_state=7)
            labels = model.fit_predict(X)
            for row, lab in zip(rows, labels):
                if lab == -1 and row.amount > median:
                    reasons[row.id].append(_ratio_text(row.amount, median) + " Unusual against its category history.")
                    severity[row.id] = "review"
        elif len(rows) >= MIN_FOR_RULE:
            methods_used.add("category_median_rule_v1")
            for row in rows:
                if row.amount >= RULE_MULTIPLE * median and row.amount > median:
                    reasons[row.id].append(_ratio_text(row.amount, median))
                    severity[row.id] = "review"

    # Duplicates: same vendor and amount within 3 days.
    methods_used.add("duplicate_rule_v1")
    ordered = sorted(req.expenses, key=lambda e: (e.vendor or "").lower())
    for i, a in enumerate(ordered):
        if not a.vendor:
            continue
        for b in ordered[i + 1:]:
            if (b.vendor or "").lower() != a.vendor.lower():
                break
            if abs(a.amount - b.amount) < 0.01 and abs((a.day - b.day).days) <= 3:
                for x, other in ((a, b), (b, a)):
                    reasons[x.id].append(f"Possible duplicate of expense #{other.id} (same vendor, same amount, within 3 days).")
                    severity[x.id] = "high"

    flags = [
        AnomalyFlag(expense_id=eid, reasons=rs, severity=severity.get(eid, "review"))
        for eid, rs in reasons.items()
    ]
    flags.sort(key=lambda f: (f.severity != "high", f.expense_id))

    # Category spikes: this month vs the average of the previous three months.
    spikes: list[CategorySpike] = []
    month_start = req.today.replace(day=1)
    prior_months = []
    for k in range(1, 4):
        end = month_start - timedelta(days=1) if k == 1 else prior_months[-1][0] - timedelta(days=1)
        start = end.replace(day=1)
        prior_months.append((start, end))
    for cat, rows in by_cat.items():
        current = sum(r.amount for r in rows if r.day >= month_start)
        prior_totals = [sum(r.amount for r in rows if s <= r.day <= e) for s, e in prior_months]
        prior_avg = sum(prior_totals) / 3
        if current > 0 and prior_avg > 0 and current >= 2 * prior_avg:
            spikes.append(CategorySpike(
                category=cat,
                current_month_total=round(current, 2),
                prior_monthly_average=round(prior_avg, 2),
                ratio=round(current / prior_avg, 2),
            ))
    spikes.sort(key=lambda s: -s.ratio)

    return AnomalyResponse(
        flags=flags,
        category_spikes=spikes,
        methods=sorted(methods_used),
    )
