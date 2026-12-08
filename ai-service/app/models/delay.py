"""
Customer payment-delay risk.

A transparent weighted score, squashed to 0..1 with a logistic function.
It is deliberately not a learned model: a new business has too few paid invoices to train one
reliably. Weights are documented here and can be replaced by a fitted classifier once enough
labelled history exists. Each result includes the factors that drove it.
"""
import math

from app.schemas import CustomerFeatures, CustomerRisk

W = {
    "bias": -1.6,
    "avg_days_late": 0.06,      # per day of average lateness, capped
    "late_share": 1.2,          # share of paid invoices that were late
    "overdue_count": 0.45,      # per open invoice past due, capped at 5
    "overdue_share": 1.0,       # overdue amount as share of outstanding
}


def _sigmoid(x: float) -> float:
    return 1 / (1 + math.exp(-x))


def score_customer(c: CustomerFeatures) -> CustomerRisk:
    reasons: list[str] = []
    late_share = (c.late_payment_count / c.paid_invoice_count) if c.paid_invoice_count else 0.0
    avg_late = max(0.0, c.avg_days_late or 0.0)
    overdue_share = (c.overdue_amount / c.outstanding_amount) if c.outstanding_amount > 0 else 0.0

    x = (
        W["bias"]
        + W["avg_days_late"] * min(avg_late, 60)
        + W["late_share"] * late_share
        + W["overdue_count"] * min(c.overdue_invoice_count, 5)
        + W["overdue_share"] * overdue_share
    )
    score = round(_sigmoid(x), 3)
    level = "Low" if score < 0.33 else "Medium" if score < 0.66 else "High"

    if c.paid_invoice_count == 0:
        reasons.append("No payment history yet: scored on current overdue invoices only.")
    else:
        if avg_late >= 10:
            reasons.append(f"Pays on average {round(avg_late)} days after due date.")
        if late_share >= 0.5 and c.paid_invoice_count >= 2:
            reasons.append(f"{c.late_payment_count} of {c.paid_invoice_count} paid invoices were late.")
    if c.overdue_invoice_count:
        reasons.append(f"{c.overdue_invoice_count} invoice(s) currently overdue.")
    if not reasons:
        reasons.append("No late-payment pattern found.")

    return CustomerRisk(
        customer_id=c.customer_id,
        name=c.name,
        risk_level=level,
        score=score,
        reasons=reasons,
        method="weighted_logistic_v1",
    )


def score_all(customers: list[CustomerFeatures]) -> list[CustomerRisk]:
    return sorted((score_customer(c) for c in customers), key=lambda r: -r.score)
