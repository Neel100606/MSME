const http = require('http');

/**
 * Stands in for the Python service. It records every request so tests can check
 * exactly what the Express layer sent to the models.
 */
function startMock(port = 8799) {
  const state = { calls: [], failNext: false, failPaths: [] };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : {};
      state.calls.push({ path: req.url, token: req.headers['x-service-token'], body });
      res.setHeader('content-type', 'application/json');
      if (req.url === '/health') return res.end(JSON.stringify({ status: 'ok' }));
      if (state.failNext) { state.failNext = false; res.statusCode = 500; return res.end('boom'); }
      if (state.failPaths && state.failPaths.includes(req.url)) { res.statusCode = 500; return res.end('boom'); }
      if (req.url === '/v1/forecast') {
        const points = Array.from({ length: body.horizon_days }, (_, i) => ({
          day: new Date(Date.parse(body.as_of) + (i + 1) * 86400000).toISOString().slice(0, 10),
          committed_balance: body.opening_balance, run_rate_balance: body.opening_balance,
          run_rate_low: body.opening_balance, run_rate_high: body.opening_balance,
        }));
        const owed = body.scheduled_payments.reduce((t, p) => t + p.amount, 0);
        const shortage = owed > body.opening_balance ? {
          first_day: body.scheduled_payments[0].day, projected_balance: body.opening_balance - owed,
          days_from_now: 1, suggested_actions: ['Chase overdue invoices first.'],
        } : null;
        return res.end(JSON.stringify({ method: 'mock', horizon_days: body.horizon_days, points, shortage, caveats: [] }));
      }
      if (req.url === '/v1/delay-risk') {
        return res.end(JSON.stringify({ items: body.customers.map((c) => ({
          customer_id: c.customer_id, name: c.name, risk_level: c.overdue_invoice_count ? 'High' : 'Low',
          score: 0.5, reasons: ['mock'], method: 'mock',
        })) }));
      }
      if (req.url === '/v1/anomalies') {
        const flags = body.expenses.filter((e) => e.amount >= 50000)
          .map((e) => ({ expense_id: e.id, reasons: ['mock: large amount'], severity: 'review' }));
        return res.end(JSON.stringify({ flags, category_spikes: [], methods: ['mock'] }));
      }
      if (req.url === '/v1/copilot/intent') {
        const q = body.question.toLowerCase();
        const intent = q.includes('cash') && q.includes('enough') ? 'cash_forecast'
          : q.includes('owes') ? 'top_debtors' : 'help';
        const needs = intent === 'cash_forecast' ? ['forecast'] : [];
        return res.end(JSON.stringify({ intent, params: intent === 'cash_forecast' ? { horizon: 7 } : {}, needs }));
      }
      if (req.url === '/v1/copilot/answer') {
        state.lastAnswerRequest = body;
        return res.end(JSON.stringify({ intent: body.intent, text: 'mock answer', facts: [] }));
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, state })));
}

module.exports = { startMock };
