/** Reads and writes CSV text (RFC 4180). */
function parseCsv(text) {
  const rows = [[]];
  let cell = '';
  let quoted = false;
  const input = text.replace(/^\uFEFF/, '');
  const first = input.split('\n')[0];
  const comma = !first.includes(',') && first.includes(';') ? ';' : ',';
  for (let i = 0; i < input.length; i += 1) {
    const c = input[i];
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === comma) { rows.at(-1).push(cell.trim()); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell.trim()); cell = ''; rows.push([]); } else if (c !== '\r') cell += c;
  }
  rows.at(-1).push(cell.trim());
  return rows.filter((r) => r.some(Boolean));
}
/** A cell that starts like a formula gets a quote mark, so a spreadsheet shows it as text. */
const safe = (value) => { const s = value === null || value === undefined ? '' : String(value); return /^[=+\-@\t\r]/.test(s) && Number.isNaN(Number(s)) ? `'${s}` : s; };
const toCsv = (rows) => `\uFEFF${rows.map((row) => row.map((v) => { const s = safe(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\r\n')}\r\n`;
module.exports = { parseCsv, toCsv };
