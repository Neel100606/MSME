"""
Predefined SQL templates. Every query takes business_id as a bound parameter,
so it can only ever read the caller's rows. The Copilot never generates SQL.
"""
from datetime import date



def _rows(conn, sql, params):
    with conn.cursor() as cur:
        cur.execute(sql, params)
        cols = [c.name for c in cur.description]
        return [dict(zip(cols, r)) for r in cur.fetchall()]


def _one(conn, sql, params):
    rows = _rows(conn, sql, params)
    return rows[0] if rows else {}


def current_balance(conn, bid):
    r = _one(conn, """
        SELECT b.opening_cash_balance
             + COALESCE((SELECT SUM(amount) FROM payments_received WHERE business_id = b.id), 0)
             - COALESCE((SELECT SUM(amount) FROM payments_made WHERE business_id = b.id), 0)
             - COALESCE((SELECT SUM(amount) FROM expenses WHERE business_id = b.id), 0) AS bal
        FROM businesses b WHERE b.id = %s""", (bid,))
    return float(r.get("bal") or 0)


def receivables_total(conn, bid):
    r = _one(conn, """
        SELECT COALESCE(SUM(i.total_amount), 0) - COALESCE((
            SELECT SUM(a.amount) FROM payment_allocations a
            JOIN sales_invoices x ON x.business_id = a.business_id AND x.id = a.invoice_id
            WHERE a.business_id = %s AND x.status = 'open'), 0) AS v
        FROM sales_invoices i WHERE i.business_id = %s AND i.status = 'open'""", (bid, bid))
    return float(r.get("v") or 0)


def payables_total(conn, bid):
    r = _one(conn, """
        SELECT COALESCE(SUM(b.total_amount), 0) - COALESCE((
            SELECT SUM(a.amount) FROM bill_allocations a
            JOIN purchase_bills x ON x.business_id = a.business_id AND x.id = a.bill_id
            WHERE a.business_id = %s AND x.status = 'open'), 0) AS v
        FROM purchase_bills b WHERE b.business_id = %s AND b.status = 'open'""", (bid, bid))
    return float(r.get("v") or 0)


def top_debtors(conn, bid, limit=5):
    return _rows(conn, """
        SELECT c.name, SUM(i.total_amount - COALESCE(s.settled, 0)) AS outstanding
        FROM sales_invoices i
        JOIN customers c ON c.business_id = i.business_id AND c.id = i.customer_id
        LEFT JOIN (SELECT invoice_id, SUM(amount) AS settled FROM payment_allocations
                   WHERE business_id = %s GROUP BY invoice_id) s ON s.invoice_id = i.id
        WHERE i.business_id = %s AND i.status = 'open'
        GROUP BY c.name
        HAVING SUM(i.total_amount - COALESCE(s.settled, 0)) > 0
        ORDER BY outstanding DESC
        LIMIT %s""", (bid, bid, limit))


def overdue_invoices(conn, bid, as_of: date, limit=5):
    return _rows(conn, """
        SELECT c.name, i.invoice_number, i.due_date,
               (i.total_amount - COALESCE(s.settled, 0)) AS outstanding,
               (%s::date - i.due_date) AS days_overdue
        FROM sales_invoices i
        JOIN customers c ON c.business_id = i.business_id AND c.id = i.customer_id
        LEFT JOIN (SELECT invoice_id, SUM(amount) AS settled FROM payment_allocations
                   WHERE business_id = %s GROUP BY invoice_id) s ON s.invoice_id = i.id
        WHERE i.business_id = %s AND i.status = 'open' AND i.due_date < %s::date
          AND (i.total_amount - COALESCE(s.settled, 0)) > 0
        ORDER BY days_overdue DESC
        LIMIT %s""", (as_of, bid, bid, as_of, limit))


def category_month_totals(conn, bid, this_start: date, prev_start: date):
    return _rows(conn, """
        SELECT c.name,
               COALESCE(SUM(e.amount) FILTER (WHERE e.expense_date >= %s::date), 0) AS this_month,
               COALESCE(SUM(e.amount) FILTER (WHERE e.expense_date >= %s::date AND e.expense_date < %s::date), 0) AS last_month
        FROM expenses e
        JOIN expense_categories c ON c.business_id = e.business_id AND c.id = e.category_id
        WHERE e.business_id = %s AND e.expense_date >= %s::date
        GROUP BY c.name
        ORDER BY (COALESCE(SUM(e.amount) FILTER (WHERE e.expense_date >= %s::date), 0)
                  - COALESCE(SUM(e.amount) FILTER (WHERE e.expense_date >= %s::date AND e.expense_date < %s::date), 0)) DESC""",
        (this_start, prev_start, this_start, bid, prev_start, this_start, prev_start, this_start))


def month_revenue_and_cash(conn, bid, start: date):
    r = _one(conn, """
        SELECT
          COALESCE((SELECT SUM(total_amount) FROM sales_invoices
                    WHERE business_id = %s AND status = 'open' AND invoice_date >= %s), 0) AS revenue,
          COALESCE((SELECT SUM(amount) FROM payments_received
                    WHERE business_id = %s AND received_date >= %s), 0) AS cash_in""",
        (bid, start, bid, start))
    return {"revenue": float(r.get("revenue") or 0), "cash_in": float(r.get("cash_in") or 0)}


def supplier_prices_for(conn, bid, text_lower):
    return _rows(conn, """
        SELECT m.name AS material, s.name AS supplier, sm.unit_price
        FROM supplier_materials sm
        JOIN materials m ON m.business_id = sm.business_id AND m.id = sm.material_id
        JOIN suppliers s ON s.business_id = sm.business_id AND s.id = sm.supplier_id
        WHERE sm.business_id = %s AND POSITION(LOWER(m.name) IN %s) > 0
        ORDER BY m.name, sm.unit_price NULLS LAST""", (bid, text_lower))


def next_bills(conn, bid, as_of: date, limit=3):
    return _rows(conn, """
        SELECT b.bill_number, s.name AS supplier, b.due_date,
               (b.total_amount - COALESCE(x.settled, 0)) AS outstanding
        FROM purchase_bills b
        JOIN suppliers s ON s.business_id = b.business_id AND s.id = b.supplier_id
        LEFT JOIN (SELECT bill_id, SUM(amount) AS settled FROM bill_allocations
                   WHERE business_id = %s GROUP BY bill_id) x ON x.bill_id = b.id
        WHERE b.business_id = %s AND b.status = 'open' AND b.due_date >= %s::date
          AND (b.total_amount - COALESCE(x.settled, 0)) > 0
        ORDER BY b.due_date
        LIMIT %s""", (bid, bid, as_of, limit))
