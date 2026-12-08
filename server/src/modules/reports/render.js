const ExcelJS = require('exceljs');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const fmtMoney = (n) => Number(n || 0).toFixed(2);

function toCsv(report) {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    // Neutralise spreadsheet formula injection (cells starting with = + - @).
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const lines = [report.columns.map((c) => esc(c.label)).join(',')];
  for (const r of report.rows) {
    lines.push(report.columns.map((c) => esc(c.type === 'money' ? fmtMoney(r[c.key]) : r[c.key])).join(','));
  }
  if (report.totals) {
    lines.push(report.columns.map((c, i) => (i === 0 ? 'Total' : esc(report.totals[c.key] !== undefined ? fmtMoney(report.totals[c.key]) : ''))).join(','));
  }
  return Buffer.from(`﻿${lines.join('\r\n')}\r\n`, 'utf8'); // BOM so Excel reads the UTF-8 rupee sign
}

async function toXlsx(report) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'MSME Copilot AI';
  const ws = wb.addWorksheet(report.title.slice(0, 31));
  ws.columns = report.columns.map((c) => ({
    header: c.label,
    key: c.key,
    width: Math.max(14, c.label.length + 4),
    style: c.type === 'money' ? { numFmt: '#,##0.00' } : {},
  }));
  ws.getRow(1).font = { bold: true };
  report.rows.forEach((r) => ws.addRow(r));
  if (report.totals) {
    const row = ws.addRow(Object.fromEntries(report.columns.map((c, i) => [c.key, i === 0 ? 'Total' : report.totals[c.key]])));
    row.font = { bold: true };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Paginated A4-landscape table using pdf-lib's standard Helvetica fonts. */
async function toPdf(report, businessName) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 842; const H = 595; const M = 36;
  const colW = (W - 2 * M) / report.columns.length;
  const grey = rgb(0.4, 0.4, 0.4);

  let page = null;
  let y = 0;
  const newPage = () => {
    page = pdf.addPage([W, H]);
    y = H - M;
  };
  const ensure = (need) => { if (y - need < M) newPage(); };
  const line = (text, opts = {}) => {
    ensure(opts.size || 10);
    page.drawText(String(text ?? ''), { x: opts.x ?? M, y: y - (opts.size || 10), size: opts.size || 10,
      font: opts.bold ? bold : font, color: opts.color || rgb(0, 0, 0) });
    y -= (opts.size || 10) + 4;
  };
  const row = (vals, isBold) => {
    ensure(16);
    vals.forEach((v, i) => {
      const col = report.columns[i];
      const text = String(v ?? '');
      const size = 8;
      const f = isBold ? bold : font;
      const w = f.widthOfTextAtSize(text, size);
      const right = col.type === 'money' || col.type === 'number';
      const x = M + i * colW + (right ? colW - 6 - w : 0);
      page.drawText(text, { x, y: y - size, size, font: f, color: rgb(0, 0, 0) });
    });
    y -= 14;
  };

  newPage();
  line(businessName, { size: 14, bold: true });
  line(report.title, { size: 12, bold: true });
  if (report.subtitle) line(report.subtitle, { size: 9, color: grey });
  line(`Generated ${new Date().toISOString().slice(0, 10)}`, { size: 8, color: grey });
  y -= 6;

  row(report.columns.map((c) => c.label), true);
  for (const r of report.rows) {
    row(report.columns.map((c) => (c.type === 'money' ? fmtMoney(r[c.key]) : r[c.key])), false);
  }
  if (report.totals) {
    row(report.columns.map((c, i) => (i === 0 ? 'Total' : report.totals[c.key] !== undefined ? fmtMoney(report.totals[c.key]) : '')), true);
  }
  return Buffer.from(await pdf.save());
}

module.exports = { toCsv, toXlsx, toPdf };
