import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { copilot } from '../../api/ledger';
import { errorMessage } from '../../api/client';
import AlertBox from '../../components/AlertBox';
import { formatINR } from '../../lib/format';

const SUGGESTIONS = [
  'Will I have enough cash next month?',
  'Which customer owes me the most?',
  'Which customers should I chase first?',
  'Why did my expenses jump this month?',
  'What was my revenue vs cash received this month?',
  'What is my current cash balance?',
];

function FactBadge({ kind }) {
  const predicted = kind === 'predicted';
  return (
    <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${predicted ? 'bg-violet-100 text-violet-800' : 'bg-slate-200 text-slate-700'}`}>
      {predicted ? 'Predicted' : 'Actual'}
    </span>
  );
}

function formatValue(f) {
  if (f.unit === 'INR') return formatINR(f.value);
  if (f.unit === 'score') return Number(f.value).toFixed(2);
  return String(f.value);
}

export default function CopilotPage() {
  const { businessId } = useParams();
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function ask(q) {
    const text = (q ?? question).trim();
    if (!text) return;
    setError('');
    setBusy(true);
    setHistory((h) => [...h, { role: 'user', text }]);
    setQuestion('');
    try {
      const res = await copilot.ask(businessId, text);
      setHistory((h) => [...h, { role: 'assistant', ...res }]);
    } catch (err) {
      setError(errorMessage(err, 'The Copilot could not answer'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <h1 className="text-xl font-semibold">Business Copilot</h1>
      <p className="text-sm text-slate-600">
        Answers come from your ledger and forecasts only. <span className="rounded bg-slate-200 px-1 text-xs">Actual</span> means
        recorded figures; <span className="rounded bg-violet-100 px-1 text-xs text-violet-800">Predicted</span> means a model estimate.
      </p>

      <div className="flex flex-wrap gap-2">
        {SUGGESTIONS.map((s) => (
          <button key={s} disabled={busy} onClick={() => ask(s)}
            className="rounded-full border bg-white px-3 py-1 text-xs hover:bg-slate-100 disabled:opacity-60">{s}</button>
        ))}
      </div>

      <div className="min-h-[200px] space-y-3 rounded-lg bg-white p-4 shadow" aria-live="polite">
        {history.length === 0 && <p className="text-sm text-slate-500">Ask a question about your business.</p>}
        {history.map((m, i) => (
          m.role === 'user' ? (
            <div key={i} className="ml-auto max-w-[80%] rounded-lg bg-emerald-600 px-3 py-2 text-sm text-white">{m.text}</div>
          ) : (
            <div key={i} className="max-w-[90%] space-y-2 rounded-lg bg-slate-100 px-3 py-2 text-sm">
              <p className="whitespace-pre-line">{m.text}</p>
              {m.facts?.length > 0 && (
                <ul className="space-y-1 border-t pt-2 text-xs text-slate-600">
                  {m.facts.map((f, j) => (
                    <li key={j} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2"><FactBadge kind={f.kind} />{f.label}</span>
                      <strong>{formatValue(f)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        ))}
        {busy && <p className="text-sm text-slate-500">Thinking…</p>}
      </div>

      <AlertBox>{error}</AlertBox>
      <form onSubmit={(e) => { e.preventDefault(); ask(); }} className="flex gap-2">
        <input aria-label="Your question" value={question} maxLength={500}
          onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about cash, customers, expenses…"
          className="flex-1 rounded-md border px-3 py-2" />
        <button disabled={busy || !question.trim()} className="rounded-md bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700 disabled:opacity-60">Ask</button>
      </form>
    </div>
  );
}
