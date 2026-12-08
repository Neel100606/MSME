from datetime import date, timedelta

from fastapi.testclient import TestClient

from app import config
from app.main import app
from app.models import anomaly, delay, forecast
from app.schemas import (
    AnomalyRequest, CustomerFeatures, DatedAmount, ExpenseRow, ForecastRequest,
)

AS_OF = date(2026, 6, 30)
TOKEN = "test_service_token_0123456789"


def fc(**kw):
    base = dict(opening_balance=10000, as_of=AS_OF, horizon_days=7,
                expected_collections=[], scheduled_payments=[], daily_expense_run_rate=0,
                daily_sales_run_rate=0, daily_sales_stdev=0, history_days=90)
    base.update(kw)
    return ForecastRequest(**base)


# ---------- forecast ----------

def test_committed_balance_applies_collections_payments_and_run_rate_on_the_right_days():
    req = fc(
        expected_collections=[DatedAmount(id="inv1", day=AS_OF + timedelta(days=3), amount=5000)],
        scheduled_payments=[DatedAmount(id="bill1", day=AS_OF + timedelta(days=2), amount=8000)],
        daily_expense_run_rate=100,
    )
    res = forecast.forecast(req, safe_threshold=0)
    by_day = {p.day: p for p in res.points}
    assert len(res.points) == 7
    assert by_day[AS_OF + timedelta(days=1)].committed_balance == 9900
    assert by_day[AS_OF + timedelta(days=2)].committed_balance == 1800      # 9900-100-8000
    assert by_day[AS_OF + timedelta(days=3)].committed_balance == 6700      # 1800-100+5000


def test_committed_view_does_not_assume_future_sales():
    req = fc(daily_sales_run_rate=500, horizon_days=7)
    res = forecast.forecast(req, safe_threshold=0)
    assert res.points[-1].committed_balance == 10000          # unchanged: no sales assumed
    assert res.points[-1].run_rate_balance == 10000 + 500 * 7  # run-rate adds them


def test_shortage_is_the_first_day_committed_balance_goes_below_threshold():
    req = fc(
        opening_balance=1000,
        scheduled_payments=[DatedAmount(id="b", day=AS_OF + timedelta(days=4), amount=1500)],
    )
    res = forecast.forecast(req, safe_threshold=0)
    assert res.shortage is not None
    assert res.shortage.days_from_now == 4
    assert res.shortage.projected_balance == -500
    assert res.shortage.suggested_actions


def test_no_shortage_when_cash_stays_above_threshold():
    res = forecast.forecast(fc(opening_balance=50000), safe_threshold=1000)
    assert res.shortage is None


def test_short_history_adds_a_low_confidence_caveat():
    res = forecast.forecast(fc(history_days=10), safe_threshold=0)
    assert any("low confidence" in c for c in res.caveats)


# ---------- delay risk ----------

def test_customer_who_always_pays_late_scores_high_with_reasons():
    c = CustomerFeatures(customer_id="1", name="Slow Ltd", paid_invoice_count=5, avg_days_late=25,
                         late_payment_count=5, overdue_invoice_count=3, overdue_amount=9000,
                         outstanding_amount=10000)
    r = delay.score_customer(c)
    assert r.risk_level == "High"
    assert any("25 days after due" in x for x in r.reasons)
    assert any("3 invoice(s) currently overdue" in x for x in r.reasons)


def test_prompt_payer_scores_low():
    c = CustomerFeatures(customer_id="2", name="Good Co", paid_invoice_count=8, avg_days_late=0,
                         late_payment_count=0, overdue_invoice_count=0, outstanding_amount=2000)
    r = delay.score_customer(c)
    assert r.risk_level == "Low"
    assert r.reasons == ["No late-payment pattern found."]


def test_new_customer_is_flagged_as_having_no_history():
    c = CustomerFeatures(customer_id="3", name="New", paid_invoice_count=0, outstanding_amount=0)
    r = delay.score_customer(c)
    assert any("No payment history" in x for x in r.reasons)


def test_risk_list_is_sorted_highest_first():
    lo = CustomerFeatures(customer_id="a", name="a", paid_invoice_count=4, late_payment_count=0, avg_days_late=0)
    hi = CustomerFeatures(customer_id="b", name="b", paid_invoice_count=4, late_payment_count=4, avg_days_late=40,
                          overdue_invoice_count=4, overdue_amount=500, outstanding_amount=500)
    out = delay.score_all([lo, hi])
    assert [r.customer_id for r in out] == ["b", "a"]


# ---------- anomalies ----------

def exp(i, cat, amount, day, vendor=None):
    return ExpenseRow(id=str(i), category=cat, amount=amount, day=day, vendor=vendor)


def test_rule_flags_a_transport_bill_far_above_its_category_median():
    base = AS_OF - timedelta(days=60)
    rows = [exp(i, "Transport", 20000 + i * 100, base + timedelta(days=i)) for i in range(4)]
    rows.append(exp(99, "Transport", 90000, AS_OF))  # the PDF's example: ₹90,000 vs ~₹20,000
    res = anomaly.detect(AnomalyRequest(expenses=rows, today=AS_OF))
    flagged = {f.expense_id: f for f in res.flags}
    assert "99" in flagged
    assert any("4.5×" in r for r in flagged["99"].reasons)
    assert "category_median_rule_v1" in res.methods


def test_isolation_forest_is_used_once_a_category_has_enough_history():
    base = AS_OF - timedelta(days=200)
    rows = [exp(i, "Power", 4000 + (i % 5) * 50, base + timedelta(days=i * 5)) for i in range(20)]
    rows.append(exp(500, "Power", 60000, AS_OF))
    res = anomaly.detect(AnomalyRequest(expenses=rows, today=AS_OF))
    assert "isolation_forest_v1" in res.methods
    assert "500" in {f.expense_id for f in res.flags}


def test_duplicate_same_vendor_same_amount_within_three_days_is_high_severity():
    rows = [
        exp(1, "Rent", 15000, AS_OF - timedelta(days=5), vendor="Landlord"),
        exp(2, "Rent", 15000, AS_OF - timedelta(days=4), vendor="landlord"),  # case-insensitive
        exp(3, "Rent", 15000, AS_OF - timedelta(days=60), vendor="Landlord"),  # too far apart
    ]
    res = anomaly.detect(AnomalyRequest(expenses=rows, today=AS_OF))
    flags = {f.expense_id: f for f in res.flags}
    assert flags["1"].severity == "high" and flags["2"].severity == "high"
    assert "3" not in flags
    assert any("Possible duplicate" in r for r in flags["1"].reasons)


def test_category_spike_when_this_month_doubles_the_prior_average():
    prior = AS_OF - timedelta(days=45)
    rows = [exp(1, "Fuel", 1000, prior), exp(2, "Fuel", 1000, prior - timedelta(days=30)),
            exp(3, "Fuel", 1000, prior - timedelta(days=60)), exp(4, "Fuel", 5000, AS_OF)]
    res = anomaly.detect(AnomalyRequest(expenses=rows, today=AS_OF))
    assert res.category_spikes and res.category_spikes[0].category == "Fuel"
    assert res.category_spikes[0].ratio >= 2


def test_anomaly_output_never_claims_fraud():
    rows = [exp(i, "X", 100, AS_OF) for i in range(3)] + [exp(9, "X", 10000, AS_OF)]
    res = anomaly.detect(AnomalyRequest(expenses=rows, today=AS_OF))
    text = " ".join(r for f in res.flags for r in f.reasons).lower()
    assert "fraud" not in text


# ---------- HTTP contract and security ----------

client = TestClient(app)


def test_health_is_public_but_model_endpoints_need_the_service_token(monkeypatch):
    monkeypatch.setattr(config, "SERVICE_TOKEN", TOKEN)
    assert client.get("/health").status_code == 200
    body = {"opening_balance": 1, "as_of": "2026-06-30", "horizon_days": 7}
    assert client.post("/v1/forecast", json=body).status_code == 401
    assert client.post("/v1/forecast", json=body, headers={"X-Service-Token": "wrong"}).status_code == 401
    ok = client.post("/v1/forecast", json=body, headers={"X-Service-Token": TOKEN})
    assert ok.status_code == 200
    assert len(ok.json()["points"]) == 7


def test_service_refuses_to_run_without_a_configured_token(monkeypatch):
    monkeypatch.setattr(config, "SERVICE_TOKEN", "")
    r = client.post("/v1/delay-risk", json={"customers": []}, headers={"X-Service-Token": ""})
    assert r.status_code == 503


def test_rejects_invalid_horizon_and_negative_amounts(monkeypatch):
    monkeypatch.setattr(config, "SERVICE_TOKEN", TOKEN)
    h = {"X-Service-Token": TOKEN}
    assert client.post("/v1/forecast", json={"opening_balance": 1, "as_of": "2026-06-30", "horizon_days": 15}, headers=h).status_code == 422
    bad = {"opening_balance": 1, "as_of": "2026-06-30", "horizon_days": 7,
           "scheduled_payments": [{"id": "x", "day": "2026-07-02", "amount": -5}]}
    assert client.post("/v1/forecast", json=bad, headers=h).status_code == 422
