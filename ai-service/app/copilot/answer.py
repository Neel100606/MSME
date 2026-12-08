"""
Composes answers from query results and forecast payloads.

Every number carries a label: 'actual' (from the ledger) or 'predicted' (from the forecast).
Nothing is estimated here. If a figure is missing, the answer says so.
"""
from datetime import date, timedelta

from app.copilot import queries as q
from app.config import SAFE_BALANCE
from app.db.readonly import connect


def inr(n) -> str:
    n = float(n or 0)
    sign = "-" if n < 0 else ""
    whole, _, frac = f"{abs(n):.2f}".partition(".")
    # Indian digit grouping: last 3, then groups of 2.
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        whole = ",".join(groups) + "," + tail
    return f"{sign}₹{whole}.{frac}"


def fact(label, value, unit, kind, source):
    return {"label": label, "value": value, "unit": unit, "kind": kind, "source": source}


HELP = (
    "I can answer questions about your ledger and forecasts. Try:\n"
    "• Will I have enough cash next month?\n"
    "• Which customer owes me the most?\n"
    "• Which customers should I chase first?\n"
    "• Why did my expenses jump this month?\n"
    "• What was my revenue vs cash received this month?\n"
    "• Who supplies steel rods?\n"
    "• What is my current cash balance?"
)


def answer(business_id: int, question: str, intent: str, params: dict, forecast=None, risk=None):
    as_of = date.today()
    month_start = as_of.replace(day=1)
    prev_month_start = (month_start - timedelta(days=1)).replace(day=1)
    bid = business_id

    if intent == "help":
        return {"intent": intent, "text": HELP, "facts": []}
    if intent == "what_if":
        return {
            "intent": intent,
            "text": ("What-if scenarios (for example, a customer paying 15 days later) are not supported yet. "
                     "Ask 'Will I have enough cash next month?' to see the committed forecast, which already "
                     "uses each customer's payment history."),
            "facts": [],
        }

    with connect() as conn:
        if intent == "balance":
            bal = q.current_balance(conn, bid)
            return {"intent": intent, "text": f"Your cash balance today is {inr(bal)} (actual, from the ledger).",
                    "facts": [fact("Cash balance", bal, "INR", "actual", "ledger")]}

        if intent == "top_debtors":
            rows = q.top_debtors(conn, bid)
            if not rows:
                return {"intent": intent, "text": "No customer has an outstanding balance.", "facts": []}
            top = rows[0]
            text = f"{top['name']} owes you the most: {inr(top['outstanding'])} (actual)."
            text += " Next: " + "; ".join(f"{r['name']} {inr(r['outstanding'])}" for r in rows[1:4]) + "." if len(rows) > 1 else ""
            facts = [fact(r["name"], float(r["outstanding"]), "INR", "actual", "ledger") for r in rows]
            return {"intent": intent, "text": text, "facts": facts}

        if intent == "overdue":
            rows = q.overdue_invoices(conn, bid, as_of)
            if not rows:
                return {"intent": intent, "text": "Nothing is overdue right now (actual).", "facts": []}
            total = sum(float(r["outstanding"]) for r in rows)
            lines = [f"{r['name']} · {r['invoice_number']}: {inr(r['outstanding'])}, {r['days_overdue']} days overdue"
                     for r in rows]
            text = "Chase these first (actual, most overdue first):\n• " + "\n• ".join(lines)
            facts = [fact(f"{r['name']} {r['invoice_number']}", float(r["outstanding"]), "INR", "actual", "ledger") for r in rows]
            facts.append(fact("Overdue shown", total, "INR", "actual", "ledger"))
            return {"intent": intent, "text": text, "facts": facts}

        if intent == "expense_change":
            rows = q.category_month_totals(conn, bid, month_start, prev_month_start)
            rises = [r for r in rows if float(r["this_month"]) > float(r["last_month"])]
            if not rises:
                return {"intent": intent, "text": "Your expenses did not rise this month compared with last month (actual).", "facts": []}
            lines = [f"{r['name']}: {inr(r['this_month'])} this month vs {inr(r['last_month'])} last month"
                     for r in rises[:3]]
            facts = [fact(f"{r['name']} (this month)", float(r["this_month"]), "INR", "actual", "ledger") for r in rises[:3]]
            facts += [fact(f"{r['name']} (last month)", float(r["last_month"]), "INR", "actual", "ledger") for r in rises[:3]]
            return {"intent": intent, "text": "Largest increases this month (actual):\n• " + "\n• ".join(lines),
                    "facts": facts}

        if intent == "revenue_vs_cash":
            m = q.month_revenue_and_cash(conn, bid, month_start)
            gap = m["revenue"] - m["cash_in"]
            text = (f"This month you invoiced {inr(m['revenue'])} of sales, but received {inr(m['cash_in'])} in cash (both actual). "
                    f"The {inr(abs(gap))} difference is {'not yet collected' if gap >= 0 else 'cash collected for earlier sales'}. "
                    "Revenue and cash are tracked separately, so these are not the same number.")
            facts = [fact("Sales invoiced this month", m["revenue"], "INR", "actual", "ledger"),
                     fact("Cash received this month", m["cash_in"], "INR", "actual", "ledger")]
            return {"intent": intent, "text": text, "facts": facts}

        if intent == "supplier_lookup":
            text_lower = params.get("text", "").lower()
            rows = q.supplier_prices_for(conn, bid, text_lower)
            if not rows:
                return {"intent": intent,
                        "text": "I could not match a material you have recorded. Add it under Materials, then map a supplier to it.",
                        "facts": []}
            by_mat = {}
            for r in rows:
                by_mat.setdefault(r["material"], []).append(r)
            lines, facts = [], []
            for mat, suppliers in by_mat.items():
                parts = [f"{s['supplier']}" + (f" at {inr(s['unit_price'])}" if s["unit_price"] is not None else "") for s in suppliers]
                lines.append(f"{mat}: " + ", ".join(parts))
                for s in suppliers:
                    if s["unit_price"] is not None:
                        facts.append(fact(f"{mat} · {s['supplier']}", float(s["unit_price"]), "INR", "actual", "ledger"))
            return {"intent": intent, "text": "Suppliers on record (actual, cheapest first):\n• " + "\n• ".join(lines), "facts": facts}

        if intent == "payables":
            total = q.payables_total(conn, bid)
            nxt = q.next_bills(conn, bid, as_of)
            text = f"You owe suppliers {inr(total)} in total (actual)."
            if nxt:
                text += " Next due: " + "; ".join(f"{b['supplier']} {inr(b['outstanding'])} on {b['due_date']}" for b in nxt) + "."
            facts = [fact("Payables outstanding", total, "INR", "actual", "ledger")]
            return {"intent": intent, "text": text, "facts": facts}

        if intent == "customer_risk":
            if not risk or not risk.get("items"):
                return {"intent": intent, "text": "No customer risk scores are available yet.", "facts": []}
            top = [r for r in risk["items"] if r["risk_level"] != "Low"][:3]
            if not top:
                return {"intent": intent, "text": "No customer is currently rated Medium or High risk for late payment (predicted).", "facts": []}
            lines = [f"{r['name']} ({r['risk_level']}): {r['reasons'][0]}" for r in top]
            facts = [fact(f"{r['name']} risk score", r["score"], "score", "predicted", "risk model") for r in top]
            return {"intent": intent, "text": "Highest late-payment risk (predicted):\n• " + "\n• ".join(lines), "facts": facts}

        if intent == "cash_forecast":
            if not forecast:
                return {"intent": intent, "text": "The forecast service is unavailable, so I cannot project cash right now.", "facts": []}
            current = q.current_balance(conn, bid)
            h = forecast["horizon_days"]
            end = forecast["points"][-1]
            facts = [
                fact("Cash balance today", current, "INR", "actual", "ledger"),
                fact(f"Committed balance in {h} days", end["committed_balance"], "INR", "predicted", "forecast"),
                fact(f"Run-rate balance in {h} days", end["run_rate_balance"], "INR", "predicted", "forecast"),
            ]
            parts = [
                f"Your cash balance today is {inr(current)} (actual).",
                f"On committed items only, your balance in {h} days is about {inr(end['committed_balance'])} (predicted).",
                f"If sales continue at your recent average, it is about {inr(end['run_rate_balance'])} (predicted, lower confidence).",
            ]
            if forecast.get("shortage"):
                s = forecast["shortage"]
                parts.append(f"Warning: committed cash falls to {inr(s['projected_balance'])} on {s['first_day']} "
                             f"({s['days_from_now']} days from now) (predicted).")
                parts.append("Suggested: " + " ".join(s["suggested_actions"][:2]))
                facts.append(fact("First shortfall day", s["first_day"], "date", "predicted", "forecast"))
            else:
                parts.append(f"No shortfall below {inr(SAFE_BALANCE)} is predicted on committed items (predicted).")
            parts.extend(f"Note: {c}" for c in forecast.get("caveats", [])[:1])
            return {"intent": intent, "text": "\n".join(parts), "facts": facts}

    return {"intent": "help", "text": HELP, "facts": []}
