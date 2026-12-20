"use client";

import { FormEvent, Fragment, useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowLeftRight, Banknote, BanknoteArrowDown, BanknoteArrowUp, CalendarDays, ChevronDown, Landmark, ReceiptText, RotateCcw, Undo2, X } from "lucide-react";
import { Header } from "@/components/header";
import { AbstractBg } from "@/components/abstract-bg";
import { Breadcrumb } from "@/components/breadcrumb";
import { Button } from "@/components/ui/button";
import { MetricTile, type MetricTileIntent } from "@/components/ui/metric-tile";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/lib/auth-context";
import {
  api,
  apiAssetUrl,
  type AccountingAccount,
  type FundCollectionReceipt,
  type FundPot,
  type FundTransaction,
} from "@/lib/api";
import { dashboardFlowHref } from "@/lib/dashboard-flows";
import { toast } from "@/hooks/use-toast";
import {
  PaymentReceiptDialog,
  type PaymentReceiptData,
} from "@/components/payment-receipt-dialog";

type MemberLookup = {
  id: string;
  membershipNo: string;
  phoneNumber?: string | null;
  hod?: { fullName: string; nameWithInitials?: string | null } | null;
};
type TransferMode = "full" | "partial";

const reversalReasons = [
  "Incorrect Amount",
  "Incorrect Account",
  "Duplicate Entry",
  "Incorrect Payment Method",
  "Entered By Mistake",
  "Other",
] as const;

function todayString() {
  return new Date().toISOString().slice(0, 10);
}

function formatRs(n: number) {
  return new Intl.NumberFormat("en-LK", {
    style: "currency",
    currency: "LKR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n).replace("LKR", "Rs.");
}

function txLabel(type: FundTransaction["transactionType"]) {
  switch (type) {
    case "opening":
      return "Opening";
    case "collection":
      return "Collection";
    case "expense":
      return "Expense";
    case "surplus_transfer":
      return "Surplus Transfer";
    case "deficit_transfer":
      return "Deficit Transfer";
  }
}

function dateLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
}

function transactionGroupLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function dateTimeLabel(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatFundPeriod(fund?: FundPot | null) {
  if (!fund?.periodStart && !fund?.periodEnd) return "Recurring fund";
  if (fund.periodStart && fund.periodEnd) return `${dateLabel(fund.periodStart)} - ${dateLabel(fund.periodEnd)}`;
  if (fund.periodStart) return `From ${dateLabel(fund.periodStart)}`;
  return `Until ${dateLabel(fund.periodEnd!)}`;
}

export default function FundDetailPage() {
  const { user, loading, hasPermission } = useAuth();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const fundId = typeof params.id === "string" ? params.id : "";
  const mode = searchParams.get("mode");
  const fundMode = mode === "cash-in" || mode === "cash-out" ? mode : null;
  const canManageFunds = hasPermission("MANAGE_SPECIAL_FUNDS");

  const [fund, setFund] = useState<FundPot | null>(null);
  const [accounts, setAccounts] = useState<AccountingAccount[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [error, setError] = useState("");
  const [collectionOpen, setCollectionOpen] = useState(false);
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [collectionReceipt, setCollectionReceipt] = useState<PaymentReceiptData | null>(null);
  const [reverseTarget, setReverseTarget] = useState<FundTransaction | null>(null);
  const [reverseReason, setReverseReason] = useState<string>(reversalReasons[0]);
  const [submitting, setSubmitting] = useState(false);
  const [collection, setCollection] = useState({
    amount: "",
    transactionDate: todayString(),
    assetAccountId: "",
    paidByName: "",
    paidByPhone: "",
    paidByMembershipId: "",
    reference: "",
    memo: "",
  });
  const [expense, setExpense] = useState({
    amount: "",
    transactionDate: todayString(),
    assetAccountId: "",
    description: "",
    paidToPhone: "",
    paidToMembershipId: "",
    reference: "",
    memo: "",
  });
  const [transfer, setTransfer] = useState({
    mode: "full" as TransferMode,
    amount: "",
    transactionDate: todayString(),
    memo: "",
  });
  const [memberQuery, setMemberQuery] = useState("");
  const [memberOptions, setMemberOptions] = useState<MemberLookup[]>([]);

  const cashBankAccounts = useMemo(
    () => accounts.filter((account) => account.accountType === "asset" && (account.assetSubtype === "cash" || account.assetSubtype === "bank") && account.isActive),
    [accounts],
  );
  const fundClosed = fund?.status === "closed";
  const collections = fund?.transactions?.filter((tx) => tx.transactionType === "opening" || tx.transactionType === "collection") ?? [];
  const expenses = fund?.transactions?.filter((tx) => tx.transactionType === "expense") ?? [];
  const transfers = fund?.transactions?.filter((tx) => tx.transactionType === "surplus_transfer" || tx.transactionType === "deficit_transfer") ?? [];
  const liveBalance = fund?.summary?.activeRemaining ?? 0;
  const transferLimit = Math.abs(liveBalance);
  const transferDirection = liveBalance > 0 ? "surplus out of this special fund" : "deficit into this special fund";
  const transferredFromFundPerspective = -(fund?.summary?.netTransferred ?? 0);
  const backHref = fundMode ? `/${fundMode}` : "/funds";
  const backLabel = fundMode === "cash-in" ? "Back to Cash In" : fundMode === "cash-out" ? "Back to Cash Out" : "Back to fund summary";

  function defaultCashBankAccountId(source = cashBankAccounts) {
    return source.find((account) => account.systemKey === "asset_cash_on_hand")?.id
      ?? source.find((account) => account.name.trim().toLowerCase() === "cash on hand")?.id
      ?? source[0]?.id
      ?? "";
  }

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, router, user]);

  useEffect(() => {
    if (!user || !fundId) return;
    void loadFundDetails();
    void loadAccounts();
  }, [fundId, user]);

  useEffect(() => {
    if (memberQuery.trim().length < 2) {
      setMemberOptions([]);
      return;
    }
    const timer = setTimeout(() => {
      api<MemberLookup[]>("/memberships/lookup", { params: { q: memberQuery.trim() } })
        .then(setMemberOptions)
        .catch(() => setMemberOptions([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [memberQuery]);

  async function loadFundDetails() {
    setLoadingData(true);
    setError("");
    try {
      const data = await api<FundPot>(`/accounting/funds/${fundId}`);
      setFund(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load fund details");
    } finally {
      setLoadingData(false);
    }
  }

  async function loadAccounts() {
    try {
      const data = await api<AccountingAccount[]>("/accounting/accounts", { params: { includeInactive: "true" } });
      setAccounts(data);
      const availableCashBank = data.filter((account) => account.accountType === "asset" && (account.assetSubtype === "cash" || account.assetSubtype === "bank") && account.isActive);
      const defaultAccountId = defaultCashBankAccountId(availableCashBank);
      setCollection((v) => ({ ...v, assetAccountId: v.assetAccountId || defaultAccountId }));
      setExpense((v) => ({ ...v, assetAccountId: v.assetAccountId || defaultAccountId }));
    } catch {
      setAccounts([]);
    }
  }

  async function handleAddCollection(event: FormEvent) {
    event.preventDefault();
    if (!fund) return;
    setSubmitting(true);
    try {
      const transaction = await api<FundTransaction>(`/accounting/funds/${fund.id}/collections`, {
        method: "POST",
        body: JSON.stringify({
          amount: Number(collection.amount),
          transactionDate: collection.transactionDate,
          assetAccountId: collection.assetAccountId,
          paidByName: collection.paidByName,
          paidByPhone: collection.paidByPhone || null,
          paidByMembershipId: collection.paidByMembershipId || null,
          reference: collection.reference || null,
          memo: collection.memo || null,
        }),
      });
      setCollectionOpen(false);
      setCollection({ amount: "", transactionDate: todayString(), assetAccountId: defaultCashBankAccountId(), paidByName: "", paidByPhone: "", paidByMembershipId: "", reference: "", memo: "" });
      setMemberQuery("");
      await loadFundDetails();
      await openCollectionReceipt(transaction.id);
      toast({ title: "Collection added", description: "Restricted fund collection has been recorded." });
    } catch (err) {
      toast({ variant: "destructive", title: "Failed to add collection", description: err instanceof Error ? err.message : "Unable to add collection" });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddExpense(event: FormEvent) {
    event.preventDefault();
    if (!fund) return;
    setSubmitting(true);
    try {
      const transaction = await api<FundTransaction & { receipt?: FundCollectionReceipt }>(`/accounting/funds/${fund.id}/expenses`, {
        method: "POST",
        body: JSON.stringify({
          amount: Number(expense.amount),
          transactionDate: expense.transactionDate,
          assetAccountId: expense.assetAccountId,
          description: expense.description,
          paidByMembershipId: expense.paidToMembershipId || null,
          reference: expense.reference || null,
          memo: [expense.paidToPhone, expense.memo].filter(Boolean).join(" - ") || null,
        }),
      });
      setExpenseOpen(false);
      setExpense({ amount: "", transactionDate: todayString(), assetAccountId: defaultCashBankAccountId(), description: "", paidToPhone: "", paidToMembershipId: "", reference: "", memo: "" });
      if (transaction.receipt) {
        setCollectionReceipt(toFundReceiptData(transaction.receipt));
        setReceiptOpen(true);
      } else {
        await openExpenseVoucher(transaction.id);
      }
      void loadFundDetails();
      toast({ title: "Expense added", description: "Restricted fund expense has been recorded." });
    } catch (err) {
      toast({ variant: "destructive", title: "Failed to add expense", description: err instanceof Error ? err.message : "Unable to add expense" });
    } finally {
      setSubmitting(false);
    }
  }

  async function openCollectionReceipt(transactionId: string) {
    try {
      const receipt = await api<FundCollectionReceipt>(`/accounting/fund-transactions/${transactionId}/receipt`);
      setCollectionReceipt(toFundReceiptData(receipt));
      setReceiptOpen(true);
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Receipt could not be loaded",
        description: err instanceof Error ? err.message : "The collection was saved, but receipt loading failed.",
      });
    }
  }

  async function openExpenseVoucher(transactionId: string) {
    try {
      const voucher = await api<FundCollectionReceipt>(`/accounting/fund-transactions/${transactionId}/voucher`);
      setCollectionReceipt(toFundReceiptData(voucher));
      setReceiptOpen(true);
    } catch (err) {
      toast({ variant: "destructive", title: "Voucher could not be loaded", description: err instanceof Error ? err.message : "The expense was saved, but the voucher could not be loaded." });
    }
  }

  function openReverseFundTransaction(transaction: FundTransaction) {
    setReverseTarget(transaction);
    setReverseReason(reversalReasons[0]);
  }

  async function handleReverseFundTransaction(event: FormEvent) {
    event.preventDefault();
    if (!reverseTarget || !reverseReason) return;
    setSubmitting(true);
    try {
      await api(`/accounting/fund-transactions/${reverseTarget.id}/reverse`, {
        method: "POST",
        body: JSON.stringify({ reason: reverseReason }),
      });
      toast({ title: "Fund transaction reversed", description: reverseTarget.receiptNumber ?? reverseTarget.id });
      setReverseTarget(null);
      await loadFundDetails();
    } catch (err) {
      toast({ variant: "destructive", title: "Failed to reverse fund transaction", description: err instanceof Error ? err.message : "Unable to reverse" });
    } finally {
      setSubmitting(false);
    }
  }

  function handleSelectMember(member: MemberLookup) {
    const memberName = member.hod?.fullName || member.hod?.nameWithInitials || "Member";
    const label = `${member.membershipNo} - ${memberName}`;
    if (expenseOpen) {
      setExpense((v) => ({
        ...v,
        description: memberName,
        paidToPhone: member.phoneNumber || v.paidToPhone,
        paidToMembershipId: member.id,
      }));
    } else {
      setCollection((v) => ({
        ...v,
        paidByName: memberName,
        paidByPhone: member.phoneNumber || v.paidByPhone,
        paidByMembershipId: member.id,
      }));
    }
    setMemberQuery(label);
    setMemberOptions([]);
  }

  async function handleTransferBalance(event: FormEvent) {
    event.preventDefault();
    if (!fund) return;
    const partialAmount = transfer.mode === "partial" ? Number(transfer.amount) : null;
    if (transfer.mode === "partial" && (!partialAmount || partialAmount <= 0 || partialAmount > transferLimit)) {
      toast({
        variant: "destructive",
        title: "Invalid transfer amount",
        description: `Enter an amount greater than 0 and no more than ${formatRs(transferLimit)}.`,
      });
      return;
    }
    setSubmitting(true);
    try {
      await api(`/accounting/funds/${fund.id}/transfer`, {
        method: "POST",
        body: JSON.stringify({
          amount: transfer.mode === "partial" ? partialAmount : null,
          transactionDate: transfer.transactionDate,
          memo: transfer.memo || null,
        }),
      });
      setTransferOpen(false);
      setTransfer({ mode: "full", amount: "", transactionDate: todayString(), memo: "" });
      await loadFundDetails();
      toast({ title: "Balance transferred", description: "The fund balance has been moved to surplus or deficit." });
    } catch (err) {
      toast({ variant: "destructive", title: "Transfer failed", description: err instanceof Error ? err.message : "Unable to transfer balance" });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCloseFund() {
    if (!fund) return;
    if (!window.confirm("Close this fund? Any remaining balance will be transferred first.")) return;
    setSubmitting(true);
    try {
      await api(`/accounting/funds/${fund.id}/close`, { method: "POST", body: JSON.stringify({}) });
      await loadFundDetails();
      toast({ title: "Fund closed", description: "The fund is closed and no further activity can be added." });
    } catch (err) {
      toast({ variant: "destructive", title: "Close failed", description: err instanceof Error ? err.message : "Unable to close fund" });
    } finally {
      setSubmitting(false);
    }
  }

  if (loading || !user) return null;

  return (
    <div className="min-h-screen bg-background relative">
      <AbstractBg />
      <Header />
      <main className="relative z-10 mx-auto max-w-7xl space-y-6 px-3 py-4 sm:p-6">
        <Breadcrumb
          items={[
            { label: "Dashboard", href: dashboardFlowHref(fundMode ?? "funds") },
            { label: fundMode === "cash-in" ? "Cash In" : fundMode === "cash-out" ? "Cash Out" : "Funds Management", href: backHref },
            { label: fund?.name || "Fund Details" },
          ]}
        />

        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div className="space-y-2">
            <Button variant="ghost" className="px-0 text-muted-foreground" onClick={() => router.push(backHref)}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              {backLabel}
            </Button>
            <div>
              <h1 className="text-xl font-semibold text-foreground">{fund?.name || "Fund Details"}</h1>
              <p className="text-sm text-muted-foreground">
                {fund?.description || "Review this fund's collections, expenses, and surplus or deficit transfers."}
              </p>
              {fund ? (
                <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted-foreground">
                  <span className="rounded-full border bg-background px-2 py-1">
                    Manager: {fund.managerName || "Not assigned"}
                  </span>
                  <span className="rounded-full border bg-background px-2 py-1">
                    Period: {formatFundPeriod(fund)}
                  </span>
                </div>
              ) : null}
            </div>
          </div>
          {canManageFunds ? (
            <div className="flex flex-wrap gap-2">
              {fundMode !== "cash-out" ? (
                <Button variant="cashIn" onClick={() => { setMemberQuery(""); setMemberOptions([]); setCollection((value) => ({ ...value, assetAccountId: defaultCashBankAccountId() })); setCollectionOpen(true); }} disabled={fundClosed || submitting || loadingData}>
                  <Banknote className="mr-2 h-4 w-4" />
                  Receive
                </Button>
              ) : null}
              {fundMode !== "cash-in" ? (
                <Button onClick={() => { setMemberQuery(""); setMemberOptions([]); setExpense((value) => ({ ...value, assetAccountId: defaultCashBankAccountId() })); setExpenseOpen(true); }} disabled={fundClosed || submitting || loadingData} variant="cashOut">
                  <BanknoteArrowUp className="mr-2 h-4 w-4" />Pay Expense
                </Button>
              ) : null}
              {!fundMode ? (
                <>
                  <Button onClick={() => { setTransfer((value) => ({ ...value, transactionDate: todayString() })); setTransferOpen(true); }} disabled={fundClosed || submitting || loadingData || transferLimit <= 0} variant="transfer"><ArrowLeftRight className="mr-2 h-4 w-4" />Transfer Balance</Button>
                  <Button onClick={handleCloseFund} disabled={fundClosed || submitting || loadingData} variant="neutralOutline"><X className="mr-2 h-4 w-4" />Close Fund</Button>
                </>
              ) : null}
            </div>
          ) : null}
        </div>

        {error ? <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{error}</p> : null}

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <SummaryCard icon={BanknoteArrowDown} title="Total Collected" value={(fund?.summary?.opening ?? 0) + (fund?.summary?.received ?? 0)} intent="cashIn" />
          <SummaryCard icon={BanknoteArrowUp} title="Total Spent" value={-(fund?.summary?.spent ?? 0)} intent="cashOut" />
          <SummaryCard
            icon={ArrowLeftRight}
            title="Total Transferred"
            value={transferredFromFundPerspective}
            intent="transfer"
          />
          <SummaryCard icon={Banknote} title="Remaining Balance" value={fund?.summary?.activeRemaining ?? 0} intent="credit" />
        </div>

        <Card className="border-0 shadow-none md:border md:shadow-sm">
          <CardHeader className="px-0 md:px-6">
            <CardTitle className="flex items-center gap-2 text-base">
              <Landmark className="h-5 w-5 text-muted-foreground" />
              Fund Activity
              {fundClosed ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">Closed</span> : null}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 md:p-6 md:pt-0">
            <Tabs defaultValue="collections" className="w-full">
              <TabsList className="mb-2 flex h-auto w-full justify-start gap-1 overflow-x-auto">
                <TabsTrigger value="collections">Collections ({collections.length})</TabsTrigger>
                <TabsTrigger value="expenses">Expenses ({expenses.length})</TabsTrigger>
                <TabsTrigger value="transfers">Transfers ({transfers.length})</TabsTrigger>
              </TabsList>
              <TabsContent value="collections"><FundActivityTable title="Collections" rows={collections} onReceiptClick={openCollectionReceipt} onReverse={canManageFunds ? openReverseFundTransaction : undefined} /></TabsContent>
              <TabsContent value="expenses"><FundActivityTable title="Expenses" rows={expenses} onVoucherClick={openExpenseVoucher} onReverse={canManageFunds ? openReverseFundTransaction : undefined} /></TabsContent>
              <TabsContent value="transfers"><FundActivityTable title="Transfers" rows={transfers} /></TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </main>

      <Dialog open={collectionOpen} onOpenChange={setCollectionOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>{fundMode === "cash-in" ? "Record Income" : "Add Collection"}</DialogTitle></DialogHeader>
          <form className="space-y-4" onSubmit={handleAddCollection}>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <Label>Date</Label>
                <Input type="date" value={collection.transactionDate} onChange={(e) => setCollection((v) => ({ ...v, transactionDate: e.target.value }))} required />
              </div>
              <div>
                <Label>Amount</Label>
                <Input type="number" min="0" step="0.01" value={collection.amount} onChange={(e) => setCollection((v) => ({ ...v, amount: e.target.value }))} required />
              </div>
              <div>
                <Label>Received From</Label>
                <Input value={collection.paidByName} onChange={(e) => setCollection((v) => ({ ...v, paidByName: e.target.value, paidByMembershipId: "" }))} required />
              </div>
              <div className="space-y-1.5">
                <Label>Member Search</Label>
                <Input value={memberQuery} onChange={(e) => setMemberQuery(e.target.value)} placeholder="Search by name or membership no" />
                {memberOptions.length > 0 ? (
                  <div className="mt-1 max-h-36 overflow-auto rounded-md border bg-popover p-1">
                    {memberOptions.map((member) => (
                      <button type="button" key={member.id} className="w-full rounded px-2 py-1 text-left text-sm hover:bg-accent" onClick={() => handleSelectMember(member)}>
                        {member.membershipNo} - {member.hod?.fullName || member.hod?.nameWithInitials || "Member"}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <div>
                <Label>Payment Method</Label>
                <Select value={collection.assetAccountId} onValueChange={(value) => setCollection((v) => ({ ...v, assetAccountId: value }))}>
                  <SelectTrigger><SelectValue placeholder="Select cash/bank account" /></SelectTrigger>
                  <SelectContent>{cashBankAccounts.map((account) => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label>Phone Number</Label>
                <Input value={collection.paidByPhone} onChange={(e) => setCollection((v) => ({ ...v, paidByPhone: e.target.value }))} />
              </div>
              <div>
                <Label>Reference</Label>
                <Input value={collection.reference} onChange={(e) => setCollection((v) => ({ ...v, reference: e.target.value }))} />
              </div>
            </div>
            <div>
              <Label>Description</Label>
              <Textarea value={collection.memo} onChange={(e) => setCollection((v) => ({ ...v, memo: e.target.value }))} />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="dangerOutline" onClick={() => setCollectionOpen(false)}>Cancel</Button>
              <Button variant="cashIn" disabled={submitting}><Banknote className="mr-2 h-4 w-4" />{submitting ? "Saving..." : "Receive"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={expenseOpen} onOpenChange={setExpenseOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>{fundMode === "cash-out" ? "Record Expense" : "Add Expense"}</DialogTitle></DialogHeader>
          <form className="space-y-4" onSubmit={handleAddExpense}>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <Label>Date</Label>
                <Input type="date" value={expense.transactionDate} onChange={(e) => setExpense((v) => ({ ...v, transactionDate: e.target.value }))} required />
              </div>
              <div>
                <Label>Amount</Label>
                <Input type="number" min="0" step="0.01" value={expense.amount} onChange={(e) => setExpense((v) => ({ ...v, amount: e.target.value }))} required />
              </div>
              <div>
                <Label>Paid To</Label>
                <Input value={expense.description} onChange={(e) => setExpense((v) => ({ ...v, description: e.target.value, paidToMembershipId: "" }))} required />
              </div>
              <div className="space-y-1.5">
                <Label>Member Search</Label>
                <Input value={memberQuery} onChange={(e) => setMemberQuery(e.target.value)} placeholder="Search by name or membership no" />
                {memberOptions.length > 0 ? (
                  <div className="mt-1 max-h-36 overflow-auto rounded-md border bg-popover p-1">
                    {memberOptions.map((member) => (
                      <button type="button" key={member.id} className="w-full rounded px-2 py-1 text-left text-sm hover:bg-accent" onClick={() => handleSelectMember(member)}>
                        {member.membershipNo} - {member.hod?.fullName || member.hod?.nameWithInitials || "Member"}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <div>
                <Label>Payment Method</Label>
                <Select value={expense.assetAccountId} onValueChange={(value) => setExpense((v) => ({ ...v, assetAccountId: value }))}>
                  <SelectTrigger><SelectValue placeholder="Select cash/bank account" /></SelectTrigger>
                  <SelectContent>{cashBankAccounts.map((account) => <SelectItem key={account.id} value={account.id}>{account.name}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label>Phone Number</Label>
                <Input value={expense.paidToPhone} onChange={(e) => setExpense((v) => ({ ...v, paidToPhone: e.target.value }))} />
              </div>
              <div>
                <Label>Reference</Label>
                <Input value={expense.reference} onChange={(e) => setExpense((v) => ({ ...v, reference: e.target.value }))} />
              </div>
            </div>
            <div>
              <Label>Description</Label>
              <Textarea value={expense.memo} onChange={(e) => setExpense((v) => ({ ...v, memo: e.target.value }))} />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="dangerOutline" onClick={() => setExpenseOpen(false)}>Cancel</Button>
              <Button variant="cashOut" disabled={submitting}><BanknoteArrowUp className="mr-2 h-4 w-4" />{submitting ? "Saving..." : "Pay Expense"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Transfer Balance</DialogTitle></DialogHeader>
          <form className="space-y-4" onSubmit={handleTransferBalance}>
            <div className="rounded-lg border bg-muted/30 p-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="text-muted-foreground">Live fund balance</span>
                <span className={`font-semibold tabular-nums ${liveBalance < 0 ? "text-destructive" : "text-primary"}`}>
                  {formatRs(liveBalance)}
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                This will transfer {transferDirection}. Maximum transfer amount is {formatRs(transferLimit)}.
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="flex cursor-pointer items-center gap-2 rounded-md border p-3 text-sm">
                <input
                  type="radio"
                  name="transferMode"
                  checked={transfer.mode === "full"}
                  onChange={() => setTransfer((v) => ({ ...v, mode: "full", amount: "" }))}
                />
                Full Amount
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-md border p-3 text-sm">
                <input
                  type="radio"
                  name="transferMode"
                  checked={transfer.mode === "partial"}
                  onChange={() => setTransfer((v) => ({ ...v, mode: "partial" }))}
                />
                Partial Amount
              </label>
            </div>
            <div className="space-y-1.5">
              <Label>Transfer Date</Label>
              <Input type="date" value={transfer.transactionDate} onChange={(e) => setTransfer((v) => ({ ...v, transactionDate: e.target.value }))} required />
              <p className="text-xs text-muted-foreground">Use the actual date of the transfer, even when recording it later.</p>
            </div>
            {transfer.mode === "partial" ? (
              <div className="space-y-1.5">
                <Label>Transfer Amount</Label>
                <Input
                  type="number"
                  min="0.01"
                  max={transferLimit || undefined}
                  step="0.01"
                  value={transfer.amount}
                  onChange={(e) => setTransfer((v) => ({ ...v, amount: e.target.value }))}
                  required
                />
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label>Optional Notes</Label>
              <Input value={transfer.memo} onChange={(e) => setTransfer((v) => ({ ...v, memo: e.target.value }))} placeholder="Reason or approval note" />
            </div>
            <Button variant="transfer" className="w-full" disabled={submitting || transferLimit <= 0}>
              <ArrowLeftRight className="mr-2 h-4 w-4" />
              {submitting ? "Transferring..." : "Transfer Balance"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!reverseTarget} onOpenChange={(open) => { if (!open && !submitting) setReverseTarget(null); }}>
        <DialogContent className="max-w-xl">
          <DialogHeader><DialogTitle>Reverse Special Fund {reverseTarget?.transactionType === "expense" ? "Expense" : "Payment"}</DialogTitle></DialogHeader>
          <form className="space-y-5" onSubmit={handleReverseFundTransaction}>
            <div>
              <div className="mb-2 text-sm font-semibold text-foreground">Original Transaction Info</div>
              <div className="grid overflow-hidden rounded-lg border bg-muted/20 sm:grid-cols-3 sm:divide-x">
                <div className="border-b p-3 sm:border-b-0"><div className="text-xs text-muted-foreground">Transaction</div><div className="mt-1 break-words font-medium text-foreground">{reverseTarget?.receiptNumber ?? (reverseTarget ? txLabel(reverseTarget.transactionType) : "—")}</div>{reverseTarget?.receiptNumber && <div className="mt-0.5 text-xs text-muted-foreground">{txLabel(reverseTarget.transactionType)}</div>}</div>
                <div className="border-b p-3 sm:border-b-0"><div className="text-xs text-muted-foreground">Date</div><div className="mt-1 font-medium text-foreground">{reverseTarget ? dateLabel(reverseTarget.transactionDate) : "—"}</div></div>
                <div className="p-3"><div className="text-xs text-muted-foreground">Amount</div><div className="mt-1 font-semibold tabular-nums text-foreground">{reverseTarget ? formatRs(reverseTarget.amount) : "—"}</div></div>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Reason for Reversal <span className="text-destructive">*</span></Label>
              <Select value={reverseReason} onValueChange={setReverseReason}>
                <SelectTrigger><SelectValue placeholder="Select a reason" /></SelectTrigger>
                <SelectContent>{reversalReasons.map((reason) => <SelectItem key={reason} value={reason}>{reason}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="flex justify-end gap-2 border-t pt-4">
              <Button type="button" variant="outline" onClick={() => setReverseTarget(null)} disabled={submitting}>Cancel</Button>
              <Button type="submit" variant="destructive" disabled={submitting || !reverseReason}><Undo2 className="mr-2 h-4 w-4" />{submitting ? "Reversing..." : "Confirm Reversal"}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <PaymentReceiptDialog
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        receipt={collectionReceipt}
      />
    </div>
  );
}

function SummaryCard({
  icon,
  title,
  value,
  intent,
}: {
  icon: typeof ReceiptText;
  title: string;
  value: number;
  intent: MetricTileIntent;
}) {
  return <MetricTile icon={icon} label={title} value={formatRs(value)} intent={intent} />;
}

function toFundReceiptData(receipt: FundCollectionReceipt): PaymentReceiptData {
  const isExpense = receipt.transactionType === "expense";
  return {
    paymentKind: "fund",
    organizationName: receipt.organizationName,
    organizationReceiptLogoUrl: apiAssetUrl(receipt.organizationReceiptLogoUrl),
    membershipNo: receipt.fundName,
    membershipId: "",
    memberName: receipt.paidByName,
    paymentId: receipt.transactionId,
    receiptNumber: receipt.receiptNumber,
    paymentDate: receipt.transactionDate,
    paymentMethod: receipt.receivedInto || "Cash/Bank",
    paidAmount: receipt.amount,
    appliedToDue: 0,
    overpaymentToCredit: 0,
    remainingAfter: 0,
    outstandingAfterPayment: 0,
    creditBalanceAfterPayment: 0,
    note: receipt.note || null,
    collectedBy: receipt.collectedBy || undefined,
    memberQrValue: "",
    receiptTitle: receipt.receiptTitle || (isExpense ? "SPECIAL FUND EXPENSE VOUCHER" : "SPECIAL FUND RECEIPT"),
    primaryLabel: "Fund",
    nameLabel: receipt.counterpartyLabel || (isExpense ? "Paid To" : "Paid By"),
    amountLabel: receipt.amountLabel || (isExpense ? "Paid" : "Collected"),
    showBalanceAfterPayment: false,
    extraRows: receipt.paidByPhone ? [{ label: "Phone", value: receipt.paidByPhone }] : [],
  };
}

function FundActivityTable({
  title,
  rows,
  onReceiptClick,
  onVoucherClick,
  onReverse,
}: {
  title: string;
  rows: FundTransaction[];
  onReceiptClick?: (transactionId: string) => void;
  onVoucherClick?: (transactionId: string) => void;
  onReverse?: (transaction: FundTransaction) => void;
}) {
  const showActionColumn = Boolean(onReverse);
  const isTransfer = title === "Transfers";
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const groups = useMemo(() => {
    const grouped = new Map<string, FundTransaction[]>();
    rows.forEach((row) => {
      const key = row.transactionDate.slice(0, 10);
      grouped.set(key, [...(grouped.get(key) ?? []), row]);
    });
    return Array.from(grouped, ([date, transactions]) => ({ date, transactions }));
  }, [rows]);

  const rowIntent = (row: FundTransaction) => {
    if (row.reversedAt) return "reversed";
    if (row.transactionType === "collection" || row.transactionType === "opening") return "cash-in";
    if (row.transactionType === "expense") return "cash-out";
    return "transfer";
  };

  return (
    <div className="space-y-2 md:rounded-lg md:border md:space-y-0">
      <div className="font-semibold text-slate-800 md:border-b md:bg-muted/40 md:px-3 md:py-2 md:font-medium">{title}</div>

      <div className="space-y-3 md:hidden">
        {groups.map((group) => (
          <section key={group.date} className="overflow-hidden rounded-lg border bg-card">
            <div className="flex items-center justify-between border-b bg-slate-50 px-3 py-2.5 text-[11px]">
              <h3 className="flex min-w-0 items-center gap-2 font-semibold text-slate-700">
                <CalendarDays className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span className="truncate">{transactionGroupLabel(group.date)}</span>
              </h3>
              <span className="shrink-0 text-muted-foreground">
                {group.transactions.length} {group.transactions.length === 1 ? "transaction" : "transactions"}
              </span>
            </div>
            <div className="divide-y">
              {group.transactions.map((row) => {
                const expanded = expandedId === row.id;
                const intent = rowIntent(row);
                const details = row.paidByName || row.description || row.memo || txLabel(row.transactionType);
                return (
                  <div key={row.id}>
                    <button
                      type="button"
                      className="grid w-full grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-3 p-3 text-left"
                      onClick={() => { if (!isTransfer) setExpandedId(expanded ? null : row.id); }}
                      aria-expanded={isTransfer ? undefined : expanded}
                    >
                      <span className={`flex h-9 w-9 items-center justify-center rounded-full text-white shadow-sm ${
                        intent === "reversed"
                          ? "bg-red-500"
                          : intent === "cash-in"
                            ? "bg-emerald-600"
                            : intent === "cash-out" ? "bg-blue-600" : "bg-violet-600"
                      }`}>
                        {intent === "reversed" ? (
                          <RotateCcw className="h-4 w-4" />
                        ) : intent === "cash-in" ? (
                          <BanknoteArrowDown className="h-4 w-4" />
                        ) : intent === "cash-out" ? (
                          <BanknoteArrowUp className="h-4 w-4" />
                        ) : (
                          <ArrowLeftRight className="h-4 w-4" />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-slate-900">{details}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {row.memberDetails || row.reference || row.assetAccount?.name || txLabel(row.transactionType)}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="text-right">
                          <span className={`block whitespace-nowrap text-sm font-semibold tabular-nums ${
                            intent === "reversed"
                              ? "text-red-600"
                              : intent === "cash-in"
                                ? "text-emerald-700"
                                : intent === "cash-out" ? "text-blue-700" : "text-violet-700"
                          }`}>
                            {row.transactionType === "surplus_transfer" ? "−" : ""}{formatRs(row.amount)}
                          </span>
                          <span className={`inline-flex rounded-full px-2 py-0.5 text-[9px] font-semibold ${
                            row.reversedAt ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"
                          }`}>
                            {row.reversedAt ? "Reversed" : "Posted"}
                          </span>
                        </span>
                        {!isTransfer && <ChevronDown className={`h-4 w-4 text-primary transition-transform ${expanded ? "rotate-180" : ""}`} />}
                      </span>
                    </button>

                    {expanded && !isTransfer ? (
                      <div className={`mx-3 mb-3 overflow-hidden rounded-md border-l-2 ${row.reversedAt ? "border-red-400 bg-red-50/30" : "border-emerald-500 bg-emerald-50/25"}`}>
                        <div className="divide-y px-3">
                          <FundActivityDetail label="Transaction" value={txLabel(row.transactionType)} />
                          <FundActivityDetail label="Payment Method" value={row.assetAccount?.name || "—"} />
                          <FundActivityDetail label="Date Entered" value={dateTimeLabel(row.createdAt)} />
                          <FundActivityDetail label="Entered By" value={row.enteredBy || "—"} />
                          <FundActivityDetail label="Receipt No." value={row.receiptNumber || "—"} />
                          <FundActivityDetail label="Reference" value={row.reference || "—"} />
                          {row.memo && <FundActivityDetail label="Notes" value={row.memo} />}
                          {row.reversedAt ? <><div className="border-t pt-2 text-xs font-semibold uppercase text-red-700">Reversal details</div><FundActivityDetail label="Reversed By" value={row.reversedBy?.email || "—"} /><FundActivityDetail label="Reversed Date" value={dateTimeLabel(row.reversedAt)} /><FundActivityDetail label="Reversal Reason" value={row.reversalReason || "—"} /></> : null}
                        </div>
                        <div className="flex flex-wrap gap-2 border-t px-3 py-3">
                          {(row.transactionType === "collection" || row.transactionType === "expense") && row.receiptNumber && onReceiptClick ? (
                            <Button type="button" size="sm" variant="neutralOutline" onClick={() => onReceiptClick(row.id)}>
                              <ReceiptText className="mr-2 h-4 w-4" />{row.transactionType === "expense" ? "Expense Voucher" : "Receipt"}
                            </Button>
                          ) : null}
                          {row.transactionType === "expense" && row.receiptNumber && onVoucherClick ? <Button type="button" size="sm" variant="neutralOutline" onClick={() => onVoucherClick(row.id)}><ReceiptText className="mr-2 h-4 w-4" />Voucher</Button> : null}
                          {!row.reversedAt && (row.transactionType === "collection" || row.transactionType === "expense") && onReverse ? (
                            <Button type="button" size="sm" variant="dangerOutline" onClick={() => onReverse(row)}>
                              <Undo2 className="mr-2 h-4 w-4" />Reverse
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
        {rows.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">No records yet.</p>
        ) : null}
      </div>

      <div className="hidden space-y-3 p-3 md:block">
        {groups.map((group) => <section key={group.date} className="overflow-hidden rounded-lg border">
          <div className="flex justify-between bg-slate-50 px-4 py-2 text-sm font-semibold"><span className="flex items-center gap-2"><CalendarDays className="h-4 w-4" />{transactionGroupLabel(group.date)}</span><span className="font-normal text-muted-foreground">{group.transactions.length} {group.transactions.length === 1 ? "transaction" : "transactions"}</span></div>
          <div className="overflow-x-auto"><table className="w-full min-w-[1000px] table-fixed text-sm"><thead className="border-y bg-muted/30 text-xs text-muted-foreground"><tr><th className="w-14 p-2 text-left"><span className="sr-only">Transaction type</span></th><th className="w-[26%] p-2 text-left">{isTransfer ? "Transfer Details" : title === "Expenses" ? "Expense Details / Paid To" : "Member Details / Received From"}</th>{!isTransfer && <><th className="w-[11%] p-2 text-left">{title === "Expenses" ? "Voucher" : "Receipt"}</th><th className="w-[15%] p-2 text-left">Payment Method</th><th className="w-[12%] p-2 text-left">Reference</th></>}<th className="w-[15%] p-2 text-left">Entered By</th><th className="w-[12%] p-2 text-right">Amount</th>{!isTransfer && <th className="w-[10%] p-2 text-left">Status</th>}<th className="w-8 p-2" /></tr></thead><tbody>
            {group.transactions.map((row) => <Fragment key={row.id}><tr className="border-t hover:bg-slate-50"><td className="p-2"><FundTransactionIcon row={row} /></td><td className="p-3"><div className="font-semibold">{row.paidByName || row.description || row.memo || txLabel(row.transactionType)}</div><div className="text-xs text-muted-foreground">{row.memberDetails || dateLabel(row.transactionDate)}</div></td>{!isTransfer && <><td className="p-3">{row.receiptNumber || "—"}</td><td className="p-3">{row.assetAccount?.name || "—"}</td><td className="break-words p-3">{row.reference || "—"}</td></>}<td className="break-all p-3">{row.enteredBy || "—"}</td><td className={`p-3 text-right font-semibold tabular-nums ${row.reversedAt ? "text-red-600 line-through" : isTransfer ? "text-violet-700" : title === "Expenses" ? "text-blue-700" : "text-emerald-700"}`}>{row.transactionType === "surplus_transfer" ? "−" : ""}{formatRs(row.amount)}</td>{!isTransfer && <td className="p-3">{row.reversedAt ? <span className="rounded-full bg-red-100 px-2 py-1 text-xs font-semibold text-red-700">Reversed</span> : <span className="rounded-full bg-emerald-100 px-2 py-1 text-xs font-semibold text-emerald-700">Posted</span>}</td>}<td>{!isTransfer && <button type="button" aria-label={`Details for ${row.receiptNumber || row.id}`} aria-expanded={expandedId === row.id} onClick={() => setExpandedId(expandedId === row.id ? null : row.id)}><ChevronDown className={`h-4 w-4 text-primary transition-transform ${expandedId === row.id ? "rotate-180" : ""}`} /></button>}</td></tr>
              {!isTransfer && expandedId === row.id && <tr className={row.reversedAt ? "bg-red-50/50" : "bg-emerald-50/40"}><td colSpan={9} className="p-4"><div className="grid gap-3 md:grid-cols-3"><div><small className="text-muted-foreground">Entered By</small><p className="font-medium">{row.enteredBy || "—"}</p></div><div><small className="text-muted-foreground">Date Entered</small><p className="font-medium">{dateTimeLabel(row.createdAt)}</p></div><div><small className="text-muted-foreground">Reference</small><p className="font-medium">{row.reference || "—"}</p></div></div>{row.memo && <p className="mt-2 text-xs">Notes: {row.memo}</p>}{row.reversedAt && <div className="mt-3 border-t border-red-200 pt-3"><h4 className="mb-2 text-xs font-semibold uppercase text-red-700">Reversal details</h4><div className="grid gap-3 md:grid-cols-3"><div><small>Reversed By</small><p>{row.reversedBy?.email || "—"}</p></div><div><small>Reversed Date</small><p>{dateTimeLabel(row.reversedAt)}</p></div><div><small>Reversal Reason</small><p>{row.reversalReason || "—"}</p></div></div></div>}<div className="mt-3 flex gap-2">{row.transactionType === "collection" && row.receiptNumber && onReceiptClick && <Button type="button" size="sm" variant="neutralOutline" onClick={() => onReceiptClick(row.id)}><ReceiptText className="mr-1 h-4 w-4" />Receipt</Button>}{row.transactionType === "expense" && row.receiptNumber && onVoucherClick && <Button type="button" size="sm" variant="neutralOutline" onClick={() => onVoucherClick(row.id)}><ReceiptText className="mr-1 h-4 w-4" />Voucher</Button>}{!row.reversedAt && showActionColumn && <Button type="button" size="sm" variant="dangerOutline" onClick={() => onReverse?.(row)}><Undo2 className="mr-1 h-4 w-4" />Reverse</Button>}</div></td></tr>}
            </Fragment>)}
          </tbody></table></div>
        </section>)}
        {rows.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No records yet.</p>}
      </div>
    </div>
  );
}

function FundActivityDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5 text-xs">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="break-words text-right font-medium text-slate-800">{value}</span>
    </div>
  );
}

function FundTransactionIcon({ row }: { row: FundTransaction }) {
  const reversed = Boolean(row.reversedAt);
  const collection = row.transactionType === "collection" || row.transactionType === "opening";
  const expense = row.transactionType === "expense";
  const Icon = reversed ? RotateCcw : collection ? BanknoteArrowDown : expense ? BanknoteArrowUp : ArrowLeftRight;
  const label = reversed ? "Reversed" : collection ? "Cash in" : expense ? "Cash out" : "Transfer";
  const color = reversed ? "bg-red-500" : collection ? "bg-emerald-600" : expense ? "bg-blue-600" : "bg-violet-600";
  return <span role="img" aria-label={label} className={`flex h-9 w-9 items-center justify-center rounded-full text-white shadow-sm ${color}`}><Icon className="h-4 w-4" aria-hidden="true" /></span>;
}
