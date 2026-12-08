from datetime import date, timedelta

import psycopg
import pytest

from app.copilot import answer as ans
from app.copilot import intents
from app.copilot.answer import inr
from tests.conftest import READONLY_URL

TODAY = date.today()


def seed_business(owner, name, opening=10000):
    uid = owner.execute(
        "INSERT INTO users (email, password_hash, full_name) VALUES (%s, 'x', 'u') RETURNING id",
        (f"{name}@ex.com",),
    ).fetchone()[0]
    bid = owner.execute(
        "INSERT INTO businesses (owner_user_id, name, opening_cash_balance) VALUES (%s, %s, %s) RETURNING id",
        (uid, name, opening),
    ).fetchone()[0]
    return bid


def add_customer(owner, bid, name):
    return owner.execute("INSERT INTO customers (business_id, name) VALUES (%s, %s) RETURNING id", (bid, name)).fetchone()[0]


def add_invoice(owner, bid, cust, number, total, due_offset, issue_offset=None):
    issue = TODAY + timedelta(days=(issue_offset if issue_offset is not None else due_offset - 30))
    due = TODAY + timedelta(days=due_offset)
    return owner.execute("""
        INSERT INTO sales_invoices (business_id, customer_id, invoice_number, invoice_date, due_date, total_amount)
        VALUES (%s,%s,%s,%s,%s,%s) RETURNING id""", (bid, cust, number, issue, due, total)).fetchone()[0]


def test_inr_uses_indian_grouping():
    assert inr(1234567.5) == "₹12,34,567.50"
    assert inr(9500) == "₹9,500.00"
    assert inr(-81500) == "-₹81,500.00"


def test_intents_cover_the_pdf_example_questions():
    cases = {
        "Will I have enough cash next month?": ("cash_forecast", 30),
        "Will I have enough cash next week?": ("cash_forecast", 7),
        "Cash for the next quarter?": ("cash_forecast", 90),
        "Which customer owes me the most?": ("top_debtors", None),
        "Which customers should I chase first?": ("overdue", None),
        "Why did my expenses jump this month?": ("expense_change", None),
        "What was my revenue vs cash received?": ("revenue_vs_cash", None),
        "Who supplies steel rods?": ("supplier_lookup", None),
        "What if Customer A delays their payment by 15 days?": ("what_if", None),
        "tell me a joke": ("help", None),
    }
    for question, (intent, horizon) in cases.items():
        got = intents.classify(question)
        assert got["intent"] == intent, question
        if horizon:
            assert got["params"]["horizon"] == horizon, question


def test_balance_is_the_ledger_figure_and_labelled_actual(owner):
    bid = seed_business(owner, "bal", opening=10000)
    cust = add_customer(owner, bid, "Acme")
    owner.execute("INSERT INTO payments_received (business_id, customer_id, amount, received_date) VALUES (%s,%s,400,%s)", (bid, cust, TODAY))
    res = ans.answer(bid, "cash balance", "balance", {})
    assert "₹10,400.00" in res["text"]
    assert res["facts"][0]["kind"] == "actual"


def test_top_debtors_ranks_by_outstanding_and_nets_payments(owner):
    bid = seed_business(owner, "debt")
    a = add_customer(owner, bid, "Acme")
    b = add_customer(owner, bid, "Beta")
    inv_a = add_invoice(owner, bid, a, "INV-1", 5000, 10)
    add_invoice(owner, bid, b, "INV-2", 3000, 10)
    owner.execute("INSERT INTO payments_received (business_id, customer_id, amount, received_date) VALUES (%s,%s,2000,%s) RETURNING id", (bid, a, TODAY))
    pid = owner.execute("SELECT id FROM payments_received WHERE business_id=%s", (bid,)).fetchone()[0]
    owner.execute("INSERT INTO payment_allocations (business_id, customer_id, payment_id, invoice_id, amount) VALUES (%s,%s,%s,%s,2000)", (bid, a, pid, inv_a))
    res = ans.answer(bid, "who owes me the most", "top_debtors", {})
    assert res["text"].startswith("Acme owes you the most: ₹3,000.00")
    assert res["facts"][0]["value"] == 3000


def test_overdue_lists_only_past_due_open_invoices(owner):
    bid = seed_business(owner, "od")
    c = add_customer(owner, bid, "Late Co")
    add_invoice(owner, bid, c, "INV-OLD", 800, -20)
    add_invoice(owner, bid, c, "INV-FUTURE", 900, 20)
    res = ans.answer(bid, "chase first", "overdue", {})
    assert "INV-OLD" in res["text"]
    assert "INV-FUTURE" not in res["text"]


def test_expense_change_compares_this_month_with_last(owner):
    bid = seed_business(owner, "exp")
    cat = owner.execute("INSERT INTO expense_categories (business_id, name) VALUES (%s,'Transport') RETURNING id", (bid,)).fetchone()[0]
    last_month = (TODAY.replace(day=1) - timedelta(days=5))
    owner.execute("INSERT INTO expenses (business_id, category_id, amount, expense_date) VALUES (%s,%s,20000,%s)", (bid, cat, last_month))
    owner.execute("INSERT INTO expenses (business_id, category_id, amount, expense_date) VALUES (%s,%s,90000,%s)", (bid, cat, TODAY))
    res = ans.answer(bid, "why did expenses jump", "expense_change", {})
    assert "Transport: ₹90,000.00 this month vs ₹20,000.00 last month" in res["text"]


def test_revenue_and_cash_are_reported_separately_with_the_gap(owner):
    bid = seed_business(owner, "rvc")
    c = add_customer(owner, bid, "Acme")
    add_invoice(owner, bid, c, "INV-R", 1000, 10, issue_offset=0)
    owner.execute("INSERT INTO payments_received (business_id, customer_id, amount, received_date) VALUES (%s,%s,400,%s)", (bid, c, TODAY))
    res = ans.answer(bid, "revenue vs cash", "revenue_vs_cash", {})
    assert "₹1,000.00 of sales" in res["text"]
    assert "₹400.00 in cash" in res["text"]
    assert "₹600.00 difference" in res["text"]


def test_supplier_lookup_matches_a_material_named_in_the_question(owner):
    bid = seed_business(owner, "sup")
    mat = owner.execute("INSERT INTO materials (business_id, name, unit) VALUES (%s,'Steel rods','kg') RETURNING id", (bid,)).fetchone()[0]
    s1 = owner.execute("INSERT INTO suppliers (business_id, name) VALUES (%s,'SteelCo') RETURNING id", (bid,)).fetchone()[0]
    s2 = owner.execute("INSERT INTO suppliers (business_id, name) VALUES (%s,'SheetCo') RETURNING id", (bid,)).fetchone()[0]
    owner.execute("INSERT INTO supplier_materials (business_id, supplier_id, material_id, unit_price) VALUES (%s,%s,%s,62.5)", (bid, s1, mat))
    owner.execute("INSERT INTO supplier_materials (business_id, supplier_id, material_id, unit_price) VALUES (%s,%s,%s,58)", (bid, s2, mat))
    res = ans.answer(bid, "who supplies steel rods?", "supplier_lookup", {"text": "who supplies steel rods?"})
    assert "Steel rods: SheetCo at ₹58.00, SteelCo at ₹62.50" in res["text"]


def test_forecast_answer_labels_predicted_and_actual_and_warns_of_shortage(owner):
    bid = seed_business(owner, "fc", opening=5000)
    forecast = {
        "horizon_days": 30,
        "points": [{"day": str(TODAY + timedelta(days=30)), "committed_balance": -2000,
                    "run_rate_balance": 4000, "run_rate_low": 3000, "run_rate_high": 5000}],
        "shortage": {"first_day": str(TODAY + timedelta(days=12)), "projected_balance": -2000,
                     "days_from_now": 12, "suggested_actions": ["Chase overdue invoices first."]},
        "caveats": ["Committed view excludes sales not yet invoiced."],
    }
    res = ans.answer(bid, "will I have enough cash next month?", "cash_forecast", {"horizon": 30}, forecast=forecast)
    assert "₹5,000.00 (actual)" in res["text"]
    assert "(predicted)" in res["text"]
    assert "Warning: committed cash falls to -₹2,000.00" in res["text"]
    kinds = {f["label"]: f["kind"] for f in res["facts"]}
    assert kinds["Cash balance today"] == "actual"
    assert kinds["Committed balance in 30 days"] == "predicted"


def test_what_if_is_declined_honestly_not_guessed(owner):
    bid = seed_business(owner, "wi")
    res = ans.answer(bid, "what if customer A pays late", "what_if", {})
    assert "not supported yet" in res["text"]
    assert res["facts"] == []


def test_answers_never_include_another_businesss_numbers(owner):
    mine = seed_business(owner, "mine", opening=1111)
    theirs = seed_business(owner, "theirs", opening=987654)
    c = add_customer(owner, theirs, "Their Customer")
    add_invoice(owner, theirs, c, "INV-THEIRS", 555555, 5)
    res = ans.answer(mine, "which customer owes me the most", "top_debtors", {})
    assert res["facts"] == []
    assert "555,555" not in res["text"]
    bal = ans.answer(mine, "balance", "balance", {})
    assert "₹1,111.00" in bal["text"]
    assert "987,654" not in bal["text"]


def test_copilot_database_role_cannot_write(owner):
    bid = seed_business(owner, "ro")
    with psycopg.connect(READONLY_URL) as conn:
        with pytest.raises(psycopg.Error):
            conn.execute("INSERT INTO customers (business_id, name) VALUES (%s, 'hack')", (bid,))
            conn.commit()
