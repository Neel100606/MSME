from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, Field


class DailyFlow(BaseModel):
    day: date
    cash_in: float = 0
    cash_out: float = 0


class DatedAmount(BaseModel):
    id: str
    day: date
    amount: float = Field(gt=0)
    label: str = ""


class ForecastRequest(BaseModel):
    opening_balance: float
    as_of: date
    horizon_days: Literal[7, 30, 90]
    # Scheduled, known items only. Future unbilled sales are not guessed.
    expected_collections: list[DatedAmount] = []   # receivables, on predicted pay date
    scheduled_payments: list[DatedAmount] = []     # open supplier bills, on due date
    # Average daily operating expenses over the lookback window (from the ledger).
    daily_expense_run_rate: float = Field(ge=0, default=0)
    # Average and spread of daily net sales cash, for the run-rate scenario.
    daily_sales_run_rate: float = Field(ge=0, default=0)
    daily_sales_stdev: float = Field(ge=0, default=0)
    history_days: int = Field(ge=0, default=0)


class ForecastPoint(BaseModel):
    day: date
    committed_balance: float
    run_rate_balance: float
    run_rate_low: float
    run_rate_high: float


class ShortageAlert(BaseModel):
    first_day: date
    projected_balance: float
    days_from_now: int
    suggested_actions: list[str]


class ForecastResponse(BaseModel):
    method: str
    horizon_days: int
    points: list[ForecastPoint]
    shortage: Optional[ShortageAlert]
    caveats: list[str]


class CustomerFeatures(BaseModel):
    customer_id: str
    name: str
    paid_invoice_count: int = 0
    avg_days_late: Optional[float] = None   # average (paid_date - due_date) over paid invoices
    late_payment_count: int = 0             # paid more than 0 days after due
    overdue_invoice_count: int = 0          # open and past due today
    overdue_amount: float = 0
    outstanding_amount: float = 0
    avg_invoice_amount: float = 0


class CustomerRisk(BaseModel):
    customer_id: str
    name: str
    risk_level: Literal["Low", "Medium", "High"]
    score: float
    reasons: list[str]
    method: str


class RiskRequest(BaseModel):
    customers: list[CustomerFeatures]


class ExpenseRow(BaseModel):
    id: str
    category: str
    amount: float = Field(gt=0)
    day: date
    vendor: Optional[str] = None


class AnomalyRequest(BaseModel):
    expenses: list[ExpenseRow]
    today: date


class AnomalyFlag(BaseModel):
    expense_id: str
    reasons: list[str]
    severity: Literal["review", "high"]


class CategorySpike(BaseModel):
    category: str
    current_month_total: float
    prior_monthly_average: float
    ratio: float


class AnomalyResponse(BaseModel):
    flags: list[AnomalyFlag]
    category_spikes: list[CategorySpike]
    methods: list[str]
