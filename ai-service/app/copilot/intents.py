"""
Rule-based intent router. It only decides WHICH predefined question to answer.
It never produces numbers, and the model never writes SQL.
"""
import re

HORIZON_RULES = [
    (r"\b(quarter|90|three months|3 months)\b", 90),
    (r"\b(week|7 days|7-day|seven days|7)\b", 7),
]


def _horizon(q: str) -> int:
    for pattern, days in HORIZON_RULES:
        if re.search(pattern, q):
            return days
    return 30  # "next month" and the default


def classify(question: str) -> dict:
    q = " ".join(question.lower().split())

    if re.search(r"\bwhat if\b|\bwhat-if\b|\bsuppose\b", q):
        return {"intent": "what_if", "params": {}, "needs": []}
    if re.search(r"enough cash|run out|shortage|cash forecast|forecast|will i have|next (week|month|quarter)", q):
        h = _horizon(q)
        return {"intent": "cash_forecast", "params": {"horizon": h}, "needs": ["forecast"]}
    if re.search(r"chase|overdue|late payment|past due|not paid on time", q):
        return {"intent": "overdue", "params": {}, "needs": []}
    if re.search(r"owe me|owes me|who owes|biggest debtor|outstanding from|customer.*owe", q):
        return {"intent": "top_debtors", "params": {}, "needs": []}
    if re.search(r"expense", q) and re.search(r"jump|increase|spike|higher|why|rise|went up", q):
        return {"intent": "expense_change", "params": {}, "needs": []}
    if re.search(r"revenue|sales", q) and re.search(r"cash|received|collect", q):
        return {"intent": "revenue_vs_cash", "params": {}, "needs": []}
    if re.search(r"revenue|sales|turnover", q):
        return {"intent": "revenue_vs_cash", "params": {}, "needs": []}
    if re.search(r"who supplies|which supplier|supplier for|who sells|source", q):
        return {"intent": "supplier_lookup", "params": {"text": q}, "needs": []}
    if re.search(r"owe suppliers|payable|bills? due|what do i owe|supplier bills", q):
        return {"intent": "payables", "params": {}, "needs": []}
    if re.search(r"cash balance|cash in hand|how much cash|current balance|bank balance", q):
        return {"intent": "balance", "params": {}, "needs": []}
    if re.search(r"risk|late payer|delay", q):
        return {"intent": "customer_risk", "params": {}, "needs": ["risk"]}
    return {"intent": "help", "params": {}, "needs": []}
