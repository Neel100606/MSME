"""
Cash-flow forecast.

Two views are returned, and they are never merged:
  * committed: opening balance + receivables on their predicted pay date
    - open supplier bills on due date - the expense run-rate. Future sales are NOT assumed.
  * run_rate: the committed view plus the business's own average daily sales cash,
    with a band of one standard deviation scaled by sqrt(days).

Shortage = first day the committed balance falls below the safe threshold.
"""
import math
from datetime import timedelta

from app.schemas import ForecastRequest, ForecastResponse, ForecastPoint, ShortageAlert


def _suggest_actions(shortfall_day_index: int, expected_collections, scheduled):
    actions = []
    if expected_collections:
        actions.append("Chase overdue and near-due customer invoices before the shortfall date.")
    if scheduled:
        actions.append("Ask suppliers whether bills due before that date can be paid after a collection.")
    actions.append("Defer non-essential purchases until the balance recovers.")
    return actions


def forecast(req: ForecastRequest, safe_threshold: float) -> ForecastResponse:
    collections_by_day = {}
    for c in req.expected_collections:
        collections_by_day[c.day] = collections_by_day.get(c.day, 0.0) + c.amount
    payments_by_day = {}
    for p in req.scheduled_payments:
        payments_by_day[p.day] = payments_by_day.get(p.day, 0.0) + p.amount

    committed = req.opening_balance
    points: list[ForecastPoint] = []
    shortage = None
    for n in range(1, req.horizon_days + 1):
        day = req.as_of + timedelta(days=n)
        committed += collections_by_day.get(day, 0.0)
        committed -= payments_by_day.get(day, 0.0)
        committed -= req.daily_expense_run_rate

        run_rate = committed + req.daily_sales_run_rate * n
        band = 1.28 * req.daily_sales_stdev * math.sqrt(n)  # ~80% band
        points.append(ForecastPoint(
            day=day,
            committed_balance=round(committed, 2),
            run_rate_balance=round(run_rate, 2),
            run_rate_low=round(run_rate - band, 2),
            run_rate_high=round(run_rate + band, 2),
        ))
        if shortage is None and committed < safe_threshold:
            shortage = ShortageAlert(
                first_day=day,
                projected_balance=round(committed, 2),
                days_from_now=n,
                suggested_actions=_suggest_actions(n, req.expected_collections, req.scheduled_payments),
            )

    caveats = [
        "Committed view excludes sales not yet invoiced.",
        "Run-rate view assumes the last-period average daily sales cash continues.",
    ]
    if req.history_days < 60:
        caveats.append(f"Only {req.history_days} days of history: the run-rate view is low confidence.")

    return ForecastResponse(
        method="committed_plus_run_rate_v1",
        horizon_days=req.horizon_days,
        points=points,
        shortage=shortage,
        caveats=caveats,
    )
