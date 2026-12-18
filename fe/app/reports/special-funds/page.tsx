"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeftRight, BanknoteArrowDown, BanknoteArrowUp, Download, RefreshCw, WalletCards } from "lucide-react";
import { Header } from "@/components/header";
import { Breadcrumb } from "@/components/breadcrumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/lib/auth-context";
import { api, type FundPot, type FundSummaryReport, type FundTransaction } from "@/lib/api";
import { dashboardFlowHref } from "@/lib/dashboard-flows";

type Report = {
  organizationName: string; generatedAt: string; generatedBy: string; fromDate: string | null; toDate: string;
  fund: Pick<FundPot, "id" | "name" | "description" | "managerName" | "periodStart" | "periodEnd" | "status">;
  summary: { openingBalance: number; totalReceived: number; totalSpent: number; transfersIn: number; transfersOut: number; netTransferred: number; remainingBalance: number };
  paymentMethods: { name: string; amount: number }[];
  collections: FundTransaction[]; expenses: FundTransaction[]; transfers: FundTransaction[];
};
type Section = "collections" | "expenses" | "transfers";
type PageBlock = { section: Section; rows: FundTransaction[] };

function localDate(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function date(value?: string | null) { return value ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Colombo" }).format(new Date(value)) : "—"; }
function dateTime(value?: string | null) { return value ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Colombo" }).format(new Date(value)) : "—"; }
function money(value: number) { return `LKR ${value.toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
function sectionTitle(section: Section) { return section === "collections" ? "Payments Received (Collections)" : section === "expenses" ? "Expenses" : "Transfers"; }

function printPages(report: Report): PageBlock[][] {
  const pages: PageBlock[][] = [[]];
  let used = 0;
  let limit = 5;
  for (const section of ["collections", "expenses", "transfers"] as const) {
    const rows = report[section];
    let offset = 0;
    while (offset < rows.length || offset === 0) {
      if (used + 2 > limit) { pages.push([]); used = 0; limit = 12; }
      const count = Math.min(rows.length - offset, limit - used - 1);
      pages[pages.length - 1].push({ section, rows: rows.slice(offset, offset + count) });
      used += count + 1;
      offset += count;
      if (rows.length === 0) break;
    }
  }
  return pages;
}

export default function SpecialFundReportPage() { return <Suspense fallback={null}><SpecialFundReportContent /></Suspense>; }

function SpecialFundReportContent() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [funds, setFunds] = useState<FundSummaryReport["rows"]>([]);
  const [fundId, setFundId] = useState(params.get("fundId") ?? "");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState(localDate(new Date()));
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const originalTitle = document.title;
    return () => { document.title = originalTitle; };
  }, []);
  useEffect(() => { if (!authLoading && !user) router.replace("/login"); }, [authLoading, user, router]);
  useEffect(() => { if (user) api<FundSummaryReport>("/accounting/reports/fund-summary").then((data) => setFunds(data.rows)).catch((err) => setError(err instanceof Error ? err.message : "Unable to load funds")); }, [user]);
  useEffect(() => { if (fundId && user) void loadReport(fundId); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [user]);
  async function loadReport(id = fundId) {
    if (!id) return;
    setBusy(true); setError("");
    try { setReport(await api<Report>(`/accounting/reports/special-fund/${id}`, { params: { ...(fromDate ? { fromDate } : {}), toDate } })); }
    catch (err) { setReport(null); setError(err instanceof Error ? err.message : "Unable to generate report"); }
    finally { setBusy(false); }
  }
  function printReport() {
    if (!report) return;
    const downloadedDate = new Intl.DateTimeFormat("en-GB", {
      day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Colombo",
    }).format(new Date()).replaceAll("/", ".");
    document.title = `${report.fund.name} Special Fund Report ${downloadedDate}`;
    window.print();
  }
  const pages = useMemo(() => report ? printPages(report) : [], [report]);
  if (authLoading || !user) return null;
  return <div className="min-h-screen bg-slate-50/60"><Header />
    <main className="mx-auto max-w-[1600px] p-4 md:p-6 print:max-w-none print:p-0">
      <div className="print:hidden">
        <Breadcrumb items={[{ label: "Dashboard", href: dashboardFlowHref("reports") }, { label: "Financial Reports", href: "/finance-reports" }, { label: "Special Fund Report" }]} />
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-xl font-semibold">Special Fund Report</h1><p className="text-sm text-slate-500">A complete financial overview of one special fund.</p></div>
          <div className="flex flex-wrap items-end gap-2"><div className="min-w-52"><Label>Fund</Label><Select value={fundId} onValueChange={(value) => { setFundId(value); setReport(null); }}><SelectTrigger><SelectValue placeholder="Select a fund" /></SelectTrigger><SelectContent>{funds.map((fund) => <SelectItem key={fund.id} value={fund.id}>{fund.name}</SelectItem>)}</SelectContent></Select></div>
            <div><Label>From (optional)</Label><Input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></div><div><Label>To</Label><Input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></div>
            <Button disabled={!fundId || busy} onClick={() => loadReport()}><RefreshCw className="mr-2 h-4 w-4" />{busy ? "Generating..." : "Generate"}</Button>
            <Button variant="outline" disabled={!report} onClick={printReport}><Download className="mr-2 h-4 w-4" />Print / PDF</Button></div></div>
        {error && <p className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </div>
      {report ? <><div className="print:hidden"><ReportPage report={report} blocks={[{ section: "collections", rows: report.collections }, { section: "expenses", rows: report.expenses }, { section: "transfers", rows: report.transfers }]} index={0} total={1} /></div>
        <div className="hidden print:block">{pages.map((blocks, index) => <ReportPage key={index} report={report} blocks={blocks} index={index} total={pages.length} />)}</div></> : !busy && !error ? <p className="rounded-xl border bg-white p-10 text-center text-sm text-slate-500 print:hidden">Select a fund to generate its report.</p> : null}
    </main>
    <style jsx global>{`@media print { @page { size:A4 landscape; margin:10mm; } html,body { background:#fff!important; print-color-adjust:exact; -webkit-print-color-adjust:exact; } .special-fund-sheet { min-height:188mm; break-after:page; page-break-after:always; border:0!important; border-radius:0!important; box-shadow:none!important; padding:0!important; display:flex; flex-direction:column; overflow:visible; font-size:9pt; line-height:1.3; } .special-fund-sheet:last-child { break-after:auto; page-break-after:auto; } .special-fund-sheet > .special-fund-header, .special-fund-sheet > .special-fund-footer { display:flex!important; } .special-fund-header h2 { font-size:17pt!important; line-height:1.1; } .special-fund-header p { font-size:8.5pt!important; } .special-fund-summary-grid { display:grid!important; grid-template-columns:repeat(4,minmax(0,1fr))!important; gap:2.5mm!important; } .special-fund-summary-grid > div { min-width:0; padding:2.5mm!important; } .special-fund-summary-grid p { font-size:13pt!important; line-height:1.15; white-space:nowrap; } .special-fund-summary-grid span { font-size:8pt!important; } .special-fund-sheet .report-table th { font-size:8pt; padding:4pt!important; } .special-fund-sheet .report-table td { font-size:8pt; padding:4pt!important; } .special-fund-footer { margin-top:auto!important; font-size:7.5pt!important; } .special-fund-sheet .report-table tr { break-inside:avoid; page-break-inside:avoid; } }`}</style>
  </div>;
}

function ReportPage({ report, blocks, index, total }: { report: Report; blocks: PageBlock[]; index: number; total: number }) {
  const { fund, summary } = report;
  return <section className="special-fund-sheet space-y-3 rounded-xl border bg-white p-4 text-slate-900 shadow-sm md:p-7">
    <header className="special-fund-header flex items-start justify-between border-b pb-3"><div><p className="text-xs font-semibold uppercase tracking-wider text-teal-700">{report.organizationName}</p><h2 className="text-2xl font-bold">Special Fund Report</h2><p className="font-semibold">{fund.name}</p>{index === 0 && <p className="text-sm text-slate-500">{fund.description || "No description"}</p>}</div><div className="text-right text-xs text-slate-600"><p>Manager: {fund.managerName || "Not assigned"}</p><p>Fund period: {date(fund.periodStart)} – {date(fund.periodEnd)}</p><p>Report period: {report.fromDate ? date(report.fromDate) : "From start"} – {date(report.toDate)}</p><p>Generated: {dateTime(report.generatedAt)}</p><p>Generated by: {report.generatedBy}</p></div></header>
    {index === 0 && <><div className="special-fund-summary-grid grid grid-cols-2 gap-2 md:grid-cols-4"><Tile icon={<BanknoteArrowDown />} label="Total Received" value={summary.totalReceived} tone="text-emerald-700 bg-emerald-50" /><Tile icon={<BanknoteArrowUp />} label="Total Spent" value={summary.totalSpent} tone="text-red-700 bg-red-50" /><Tile icon={<ArrowLeftRight />} label="Net Transferred" value={summary.netTransferred} tone="text-blue-700 bg-blue-50" /><Tile icon={<WalletCards />} label="Remaining Balance" value={summary.remainingBalance} tone="text-white bg-teal-800" /></div>
      <div className="rounded-lg border bg-slate-50 p-2 text-xs"><span className="font-semibold">Reconciliation: </span>Opening {money(summary.openingBalance)} + Received {money(summary.totalReceived)} − Spent {money(summary.totalSpent)} + Transfers in {money(summary.transfersIn)} − Transfers out {money(summary.transfersOut)} = <strong>{money(summary.remainingBalance)}</strong></div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-lg border p-2 text-xs"><strong>Payment methods (net collections)</strong>{report.paymentMethods.length ? report.paymentMethods.map((method) => <span key={method.name}>{method.name}: <strong>{money(method.amount)}</strong></span>) : <span>None</span>}</div></>}
    {blocks.map((block, blockIndex) => <ReportTable key={`${block.section}-${blockIndex}`} section={block.section} rows={block.rows} />)}
    <footer className="special-fund-footer flex justify-between border-t pt-2 text-xs text-slate-500"><span>Special Fund Report</span><span>Powered by Civica</span><span>Page {index + 1} of {total}</span></footer>
  </section>;
}

function Tile({ icon, label, value, tone }: { icon: React.ReactNode; label: string; value: number; tone: string }) { return <div className={`rounded-lg p-3 ${tone}`}><div className="flex items-center gap-2 text-xs font-semibold">{icon}<span>{label}</span></div><p className="mt-1 text-lg font-bold">{money(value)}</p></div>; }

function ReportTable({ section, rows }: { section: Section; rows: FundTransaction[] }) {
  return <div className="min-w-0"><h3 className="mb-1 rounded bg-teal-50 px-2 py-1 text-sm font-semibold text-teal-900">{sectionTitle(section)}</h3><div className="overflow-x-auto"><table className="report-table w-full table-fixed text-left text-xs"><thead className="bg-teal-900 text-white"><tr><th className="w-[12%] p-2">Date / Entered</th><th className="w-[21%] p-2">{section === "collections" ? "Member Details" : section === "expenses" ? "Expense Details" : "Transfer Details"}</th>{section !== "transfers" && <><th className="w-[11%] p-2">{section === "collections" ? "Receipt" : "Voucher"}</th><th className="w-[15%] p-2">Payment Method / Reference</th></>}<th className="w-[15%] p-2">Entered By</th><th className="w-[12%] p-2 text-right">Amount</th>{section !== "transfers" && <th className="w-[14%] p-2">Status / Reversal</th>}</tr></thead><tbody>{rows.length ? rows.map((row) => <tr key={row.id} className="border-b even:bg-slate-50"><td className="p-2 align-top"><strong>{date(row.transactionDate)}</strong><p className="text-slate-500">{dateTime(row.createdAt)}</p></td><td className="break-words p-2 align-top"><strong>{section === "collections" ? row.paidByName || "Unknown payer" : row.description || row.memo || (row.transactionType === "deficit_transfer" ? "Transfer into fund" : "Transfer out of fund")}</strong>{row.memberDetails && <p className="text-slate-500">{row.memberDetails}</p>}{section === "transfers" && row.memo && <p className="text-slate-500">{row.memo}</p>}</td>{section !== "transfers" && <><td className="break-all p-2 align-top">{row.receiptNumber || "—"}</td><td className="break-words p-2 align-top">{row.assetAccount?.name || "—"}<p className="text-slate-500">{row.reference || "—"}</p></td></>}<td className="break-all p-2 align-top">{row.enteredBy || "—"}</td><td className="p-2 text-right align-top font-semibold tabular-nums">{section === "transfers" && row.transactionType === "surplus_transfer" ? "−" : ""}{money(row.amount)}</td>{section !== "transfers" && <td className="break-words p-2 align-top">{row.reversedAt ? <><strong className="text-red-700">Reversed</strong><p>By {row.reversedBy?.email || "—"}</p><p>{dateTime(row.reversedAt)}</p><p>{row.reversalReason || "—"}</p></> : <span className="font-semibold text-emerald-700">Posted</span>}</td>}</tr>) : <tr><td colSpan={section === "transfers" ? 4 : 7} className="p-3 text-center text-slate-500">No transactions in this period.</td></tr>}</tbody></table></div></div>;
}
