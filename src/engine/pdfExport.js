import {
  analyzeExpenseForYou,
  formatDateShort,
  groupExpensesByDate,
} from './ledger.js';
import {
  ENTRY_VERIFICATION,
  getFirstName,
  isExpenseFullySettled,
} from './immutableLedger.js';

function sanitizePdfText(input) {
  return String(input || '')
    .replace(/₹/g, 'Rs. ')
    .replace(/→/g, '->')
    .replace(/•/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapePdfLiteral(str) {
  return sanitizePdfText(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function formatRupeesAscii(paise, { signed = false, rounded = true } = {}) {
  const safe = Number(paise) || 0;
  const abs = Math.abs(safe);
  const val = rounded ? Math.round(abs / 100) : Number((abs / 100).toFixed(2));
  const formatted = val.toLocaleString('en-IN', {
    minimumFractionDigits: !rounded && abs % 100 !== 0 ? 2 : 0,
    maximumFractionDigits: rounded ? 0 : 2,
  });
  const prefix = signed ? (safe > 0 ? '+' : safe < 0 ? '-' : '') : safe < 0 ? '-' : '';
  return `${prefix}Rs. ${formatted}`;
}

function truncateText(text, maxChars) {
  const clean = sanitizePdfText(text);
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 3))}...`;
}

/**
 * Generate a clean single/multi-page A4 PDF containing only homepage-level ledger details:
 * - Balances summary (Spent, Owed, You owe, Net)
 * - Date-grouped entries (Title, Category/Payer/Status, Amount)
 * Returns Uint8Array binary PDF bytes (`%PDF-1.4`).
 */
export function generateHomepageLedgerPDF({
  expenses = [],
  friendsMap = {},
  ledgerSummary = {},
  userName = '',
  exportedDate = new Date().toISOString().slice(0, 10),
}) {
  const pageW = 595;
  const pageH = 842;
  const marginX = 44;
  const contentRight = pageW - marginX;
  const minY = 56;

  const pages = [];
  let cmds = [];
  let y = pageH - 52;

  const pushPage = () => {
    if (cmds.length > 0) {
      pages.push(cmds);
    }
    cmds = [];
    y = pageH - 52;
  };

  const ensureSpace = (neededHeight) => {
    if (y - neededHeight < minY) {
      pushPage();
    }
  };

  const drawText = (text, x, posY, { font = 'F1', size = 10, rgb = '0.12 0.12 0.14' } = {}) => {
    cmds.push(`BT /${font} ${size} Tf ${rgb} rg 1 0 0 1 ${x} ${posY} Tm (${escapePdfLiteral(text)}) Tj ET`);
  };

  const drawRightText = (text, rightX, posY, { font = 'F1', size = 10, rgb = '0.12 0.12 0.14' } = {}) => {
    const clean = sanitizePdfText(text);
    const estWidth = clean.length * size * 0.52;
    const x = Math.max(marginX, Math.round(rightX - estWidth));
    drawText(clean, x, posY, { font, size, rgb });
  };

  const drawRule = (posY, color = '0.88 0.88 0.90') => {
    cmds.push(`q 0.7 w ${color} RG ${marginX} ${posY} m ${contentRight} ${posY} l S Q`);
  };

  // Title Header
  drawText('Outlays Ledger', marginX, y, { font: 'F2', size: 20, rgb: '0.05 0.05 0.07' });
  const subParts = [];
  if (userName) subParts.push(userName);
  subParts.push(`Exported ${formatDateShort(exportedDate)}`);
  drawRightText(subParts.join(' - '), contentRight, y + 4, {
    font: 'F1',
    size: 9.5,
    rgb: '0.45 0.45 0.50',
  });
  y -= 14;
  drawRule(y, '0.20 0.20 0.24');
  y -= 24;

  // Homepage Summary Strip
  const spent = ledgerSummary?.myTrueSpendPaise ?? 0;
  const owed = ledgerSummary?.totalToReceivePaise ?? 0;
  const youOwe = ledgerSummary?.totalToPayPaise ?? 0;
  const net = ledgerSummary?.overallNetPaise ?? 0;

  cmds.push(`q 0.96 0.96 0.97 rg ${marginX} ${y - 34} ${contentRight - marginX} 46 re f Q`);
  const colW = Math.floor((contentRight - marginX) / 4);
  const summaryCols = [
    { label: 'SPENT', value: formatRupeesAscii(spent, { rounded: true }), rgb: '0.10 0.10 0.12' },
    { label: 'OWED', value: `+${formatRupeesAscii(owed, { rounded: true })}`, rgb: '0.08 0.55 0.24' },
    { label: 'YOU OWE', value: `-${formatRupeesAscii(youOwe, { rounded: true })}`, rgb: '0.78 0.16 0.16' },
    {
      label: 'NET BALANCE',
      value: formatRupeesAscii(net, { signed: net !== 0, rounded: true }),
      rgb: net > 0 ? '0.08 0.55 0.24' : net < 0 ? '0.78 0.16 0.16' : '0.10 0.10 0.12',
    },
  ];
  summaryCols.forEach((col, idx) => {
    const cx = marginX + 10 + idx * colW;
    drawText(col.label, cx, y - 4, { font: 'F2', size: 8, rgb: '0.45 0.45 0.50' });
    drawText(col.value, cx, y - 22, { font: 'F2', size: 12, rgb: col.rgb });
  });
  y -= 58;

  // Grouped Homepage Entries
  const groups = groupExpensesByDate(expenses);
  if (groups.length === 0) {
    drawText('No entries in ledger.', marginX, y, { font: 'F1', size: 11, rgb: '0.45 0.45 0.50' });
  } else {
    for (const group of groups) {
      ensureSpace(44);
      drawText(formatDateShort(group.date), marginX, y, {
        font: 'F2',
        size: 11,
        rgb: '0.15 0.15 0.18',
      });
      drawRightText(
        `Spent: ${formatRupeesAscii(group.dayTrueSpendPaise, { rounded: true })}`,
        contentRight,
        y,
        { font: 'F1', size: 9, rgb: '0.45 0.45 0.50' }
      );
      y -= 6;
      drawRule(y);
      y -= 16;

      for (const exp of group.items) {
        ensureSpace(26);
        const analysis = analyzeExpenseForYou(exp);
        const isSettlement = exp.type === 'settlement';
        const isSolo = analysis.kind === 'solo';
        const isPending = exp.verificationStatus === ENTRY_VERIFICATION.PENDING;
        const isSettled = isSettlement || isExpenseFullySettled(exp);

        const payerLabel =
          exp.paidBy === 'you'
            ? 'You'
            : getFirstName(friendsMap[exp.paidBy]?.name, 'Friend');
        const recipientLabel = exp.recipientId
          ? exp.recipientId === 'you'
            ? 'You'
            : getFirstName(friendsMap[exp.recipientId]?.name, 'Friend')
          : '';

        let statusTag = '';
        if (isPending) statusTag = ' [Pending]';
        else if (isSettled) statusTag = ' [Settled]';

        let subtitle = '';
        if (isSettlement) {
          subtitle = `${payerLabel} -> ${recipientLabel}`;
        } else if (isSolo) {
          subtitle = `${exp.category || 'OTHER'} - Solo`;
        } else {
          subtitle = `${exp.category || 'OTHER'} - Paid by ${payerLabel}`;
        }

        let amountStr = formatRupeesAscii(exp.totalPaise, { rounded: true });
        let amountRgb = '0.10 0.10 0.12';
        if (isSettlement) {
          amountStr = formatRupeesAscii(exp.totalPaise, { rounded: true });
          amountRgb = '0.38 0.38 0.42';
        } else if (!isSolo) {
          if (isSettled) {
            amountStr = formatRupeesAscii(Math.abs(analysis.netImpactPaise), { rounded: true });
            amountRgb = '0.38 0.38 0.42';
          } else if (analysis.netImpactPaise > 0) {
            amountStr = `+${formatRupeesAscii(analysis.netImpactPaise, { rounded: true })}`;
            amountRgb = '0.08 0.55 0.24';
          } else if (analysis.netImpactPaise < 0) {
            amountStr = `-${formatRupeesAscii(Math.abs(analysis.netImpactPaise), { rounded: true })}`;
            amountRgb = '0.78 0.16 0.16';
          }
        }

        drawText(truncateText(`${exp.title || 'Entry'}${statusTag}`, 52), marginX + 4, y, {
          font: 'F2',
          size: 10,
          rgb: isSettled ? '0.40 0.40 0.45' : '0.08 0.08 0.10',
        });
        drawRightText(amountStr, contentRight - 4, y, {
          font: 'F2',
          size: 10,
          rgb: amountRgb,
        });
        y -= 12;
        drawText(truncateText(subtitle, 65), marginX + 4, y, {
          font: 'F1',
          size: 8.5,
          rgb: '0.48 0.48 0.53',
        });
        y -= 14;
      }
      y -= 6;
    }
  }

  pushPage();

  // Assemble PDF 1.4 objects
  const objects = [];
  const totalPages = pages.length;
  const fontRegularId = 3;
  const fontBoldId = 4;
  const pageIds = pages.map((_, idx) => 5 + idx * 2);

  // 1: Catalog
  objects.push({ id: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' });
  // 2: Pages
  objects.push({
    id: 2,
    body: `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>`,
  });
  // 3: Helvetica
  objects.push({
    id: fontRegularId,
    body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  });
  // 4: Helvetica-Bold
  objects.push({
    id: fontBoldId,
    body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  });

  pages.forEach((pageCmds, idx) => {
    const pId = pageIds[idx];
    const cId = pId + 1;
    const footer = `BT /F1 8 Tf 0.50 0.50 0.54 rg 1 0 0 1 ${marginX} 30 Tm (Outlays - Page ${idx + 1} of ${totalPages}) Tj ET`;
    const stream = [...pageCmds, footer].join('\n');
    objects.push({
      id: pId,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${cId} 0 R >>`,
    });
    objects.push({
      id: cId,
      body: `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    });
  });

  objects.sort((a, b) => a.id - b.id);

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets[obj.id] = pdf.length;
    pdf += `${obj.id} 0 obj\n${obj.body}\nendobj\n`;
  }
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  const bytes = new Uint8Array(pdf.length);
  for (let i = 0; i < pdf.length; i++) {
    bytes[i] = pdf.charCodeAt(i) & 0xff;
  }
  return bytes;
}
