import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { formatKes, formatNairobiDateTime } from './laundry-utils.ts';

export interface OwnerReportPayload {
  periodKey: string;
  periodLabel: string;
  inProgress: boolean;
  startIso: string;
  endIso: string;
  generatedAtIso: string;
  openingBalanceMinor: number;
  workReceived: {
    orderCount: number;
    agreedChargesMinor: number;
    recordedKg: number;
    recordedPieces: number;
    unrecordedKgOrders: number;
    unrecordedPiecesOrders: number;
  };
  moneyReceived: {
    totalNetMinor: number;
    paidOnNewOrdersMinor: number;
    paidOnEarlierOrdersMinor: number;
    cashMinor: number;
    mpesaMinor: number;
    unpaidNewWorkMinor: number;
    earlierWorkUnpaidMinor: number;
    totalOwedAtPeriodEndMinor: number;
  };
  profitAndExpenses: {
    completedWorkHandedOverMinor: number;
    completedHandoverCount: number;
    netExpensesMinor: number;
    estimatedProfitMinor: number;
    netCashMinor: number;
    expensesByCategory: Record<string, number>;
    expensesList: Array<{
      id: string;
      category: string;
      amountMinor: number;
      paidAt: string;
      note: string | null;
      staffName: string;
      reversesId: string | null;
      reason: string | null;
      isReversed: boolean;
    }>;
  };
  whoOwesMoney: Array<{
    customerId: string;
    name: string;
    phone: string;
    totalOwedMinor: number;
    unpaidTickets: Array<{
      orderId: string;
      ticketNo: string;
      balanceMinor: number;
      createdAt: string;
      readyAt: string;
      status: string;
    }>;
  }>;
}

export function exportReportToPdf(
  report: OwnerReportPayload,
  lastSyncIso: string,
  hasPendingOfflineItems: boolean
) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  let y = 44;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(22, 52, 73); // #163449
  doc.text('LAUNDRY DESK - OWNER FINANCIAL REPORT', 40, y);
  y += 22;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(
    `Period: ${report.periodLabel} ${report.inProgress ? '(In Progress)' : '(Closed)'}`,
    40,
    y
  );
  y += 16;
  doc.text(`Last Sync (Nairobi Time): ${formatNairobiDateTime(lastSyncIso)}`, 40, y);
  y += 16;

  if (hasPendingOfflineItems) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(180, 60, 0);
    doc.text('DATA FLAG: Unsynced offline items pending on device', 40, y);
    doc.setTextColor(22, 52, 73);
    y += 20;
  } else {
    y += 6;
  }

  const addSectionHeader = (title: string) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(title, 40, y);
    y += 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
  };

  addSectionHeader('1. Work Received (By Intake Date)');
  doc.text(`Orders received: ${report.workReceived.orderCount}`, 48, y);
  y += 15;
  doc.text(
    `Agreed charges: ${formatKes(report.workReceived.agreedChargesMinor)}`,
    48,
    y
  );
  y += 15;
  doc.text(
    `Total clothes received: ${report.workReceived.recordedPieces} pieces`,
    48,
    y
  );
  y += 22;

  addSectionHeader('2. Money Received & Balances');
  doc.text(
    `Opening balance at period start: ${formatKes(report.openingBalanceMinor)}`,
    48,
    y
  );
  y += 15;
  doc.text(
    `Net payments received in period: ${formatKes(report.moneyReceived.totalNetMinor)} (Cash: ${formatKes(
      report.moneyReceived.cashMinor
    )}, M-Pesa: ${formatKes(report.moneyReceived.mpesaMinor)})`,
    48,
    y
  );
  y += 15;
  doc.text(
    `Paid on new work: ${formatKes(report.moneyReceived.paidOnNewOrdersMinor)} | Paid on earlier orders: ${formatKes(
      report.moneyReceived.paidOnEarlierOrdersMinor
    )}`,
    48,
    y
  );
  y += 15;
  doc.text(
    `Still unpaid on new work: ${formatKes(report.moneyReceived.unpaidNewWorkMinor)}`,
    48,
    y
  );
  y += 15;
  doc.text(
    `Total owed across all orders at period end: ${formatKes(
      report.moneyReceived.totalOwedAtPeriodEndMinor
    )}`,
    48,
    y
  );
  y += 22;

  addSectionHeader('3. Operating Profit vs Net Cash & Expense Categories');
  doc.text(
    `Completed work handed over (${report.profitAndExpenses.completedHandoverCount} bags): ${formatKes(
      report.profitAndExpenses.completedWorkHandedOverMinor
    )}`,
    48,
    y
  );
  y += 15;
  doc.text(
    `Total expenses recorded in period: ${formatKes(
      report.profitAndExpenses.netExpensesMinor
    )}`,
    48,
    y
  );
  y += 15;
  doc.setFont('helvetica', 'bold');
  doc.text(
    `Estimated Operating Profit (Completed Work - Expenses): ${formatKes(
      report.profitAndExpenses.estimatedProfitMinor
    )}`,
    48,
    y
  );
  y += 15;
  doc.text(
    `Net Cash (Net Payments Received - Expenses Paid): ${formatKes(
      report.profitAndExpenses.netCashMinor
    )}`,
    48,
    y
  );
  doc.setFont('helvetica', 'normal');
  y += 18;

  for (const [cat, amt] of Object.entries(
    report.profitAndExpenses.expensesByCategory
  )) {
    doc.text(`  - ${cat}: ${formatKes(amt)}`, 56, y);
    y += 14;
  }
  y += 14;

  addSectionHeader('4. Outstanding Customer Balances & Tickets');
  if (report.whoOwesMoney.length === 0) {
    doc.text('No unpaid tickets at period end.', 48, y);
  } else {
    for (const cust of report.whoOwesMoney) {
      if (y > 750) {
        doc.addPage();
        y = 44;
      }
      const ticketsSummary = cust.unpaidTickets
        .map((t) => `${t.ticketNo} (${formatKes(t.balanceMinor)})`)
        .join(', ');
      doc.text(
        `${cust.name} (${cust.phone}) - Owed: ${formatKes(
          cust.totalOwedMinor
        )} [${ticketsSummary}]`,
        48,
        y
      );
      y += 15;
    }
  }

  doc.save(`Laundry_Desk_Report_${report.periodKey}.pdf`);
}

export function exportReportToExcel(
  report: OwnerReportPayload,
  lastSyncIso: string,
  hasPendingOfflineItems: boolean
) {
  const wb = XLSX.utils.book_new();

  const incompleteFlag = hasPendingOfflineItems
    ? 'INCOMPLETE DATA FLAG: Unsynced offline items pending on device'
    : 'Complete (All synced)';

  const summaryRows = [
    ['Laundry Desk Owner Financial Report'],
    ['Period', report.periodLabel],
    ['Period Status', report.inProgress ? 'In Progress' : 'Closed'],
    ['Last Sync (Nairobi Time)', formatNairobiDateTime(lastSyncIso)],
    ['Data Completeness Flag', incompleteFlag],
    [],
    ['Metric', 'Value (KES / Count)'],
    ['Opening Balance (KES)', report.openingBalanceMinor / 100],
    ['Work Received - Order Count', report.workReceived.orderCount],
    ['Work Received - Agreed Charges (KES)', report.workReceived.agreedChargesMinor / 100],
    ['Work Received - Total Clothes (Pieces)', report.workReceived.recordedPieces],
    ['Money Received - Net Total (KES)', report.moneyReceived.totalNetMinor / 100],
    ['Money Received - Paid on New Orders (KES)', report.moneyReceived.paidOnNewOrdersMinor / 100],
    ['Money Received - Paid on Earlier Orders (KES)', report.moneyReceived.paidOnEarlierOrdersMinor / 100],
    ['Money Received - Cash (KES)', report.moneyReceived.cashMinor / 100],
    ['Money Received - M-Pesa (KES)', report.moneyReceived.mpesaMinor / 100],
    ['Unpaid on New Work (KES)', report.moneyReceived.unpaidNewWorkMinor / 100],
    ['Total Owed Across All Orders at Period End (KES)', report.moneyReceived.totalOwedAtPeriodEndMinor / 100],
    ['Completed Work Handed Over (KES)', report.profitAndExpenses.completedWorkHandedOverMinor / 100],
    ['Expenses Recorded in Period (KES)', report.profitAndExpenses.netExpensesMinor / 100],
    ['Estimated Operating Profit (KES)', report.profitAndExpenses.estimatedProfitMinor / 100],
    ['Net Cash (KES)', report.profitAndExpenses.netCashMinor / 100],
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  const expenseRows = [
    ['Category', 'Net Amount (KES)'],
    ...Object.entries(report.profitAndExpenses.expensesByCategory).map(
      ([cat, amt]) => [cat, amt / 100]
    ),
  ];
  const wsExpenses = XLSX.utils.aoa_to_sheet(expenseRows);
  XLSX.utils.book_append_sheet(wb, wsExpenses, 'Expenses');

  const outstandingRows: Array<Array<string | number>> = [
    ['Customer Name', 'Phone', 'Ticket No', 'Intake Date', 'Status', 'Ticket Balance (KES)', 'Customer Total Owed (KES)'],
  ];
  for (const cust of report.whoOwesMoney) {
    for (const t of cust.unpaidTickets) {
      outstandingRows.push([
        cust.name,
        cust.phone,
        t.ticketNo,
        formatNairobiDateTime(t.createdAt),
        t.status,
        t.balanceMinor / 100,
        cust.totalOwedMinor / 100,
      ]);
    }
  }
  const wsOutstanding = XLSX.utils.aoa_to_sheet(outstandingRows);
  XLSX.utils.book_append_sheet(wb, wsOutstanding, 'Outstanding Tickets');

  XLSX.writeFile(wb, `Laundry_Desk_Report_${report.periodKey}.xlsx`);
}
