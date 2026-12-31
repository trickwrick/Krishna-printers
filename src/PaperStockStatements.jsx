import React, { useState, useEffect } from 'react';
import {
  Search,
  ArrowDownCircle,
  ArrowUpCircle,
  Calendar,
  User,
  Hash,
  Layers,
  Eye,
  RotateCcw,
  X,
  PackageCheck,
  Printer,
  Download
} from 'lucide-react';
import { buildPaperStockHistory } from './utils/buildPaperStockHistory.js';
import { API_BASE_URL } from './utils/apiBase';
import { SELLER } from './utils/taxDocumentPrint';
import { printElement } from './utils/printDocument';
import { downloadAsPDF } from './utils/pdfExport';

const PaperStockStatements = () => {
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('Company paper');
  const [typeFilter, setTypeFilter] = useState('all');
  const [availabilityFilter, setAvailabilityFilter] = useState('all'); // 'all', 'available', 'completed'
  const [periodFilter, setPeriodFilter] = useState('all'); // 'all', 'month', 'date', 'range'
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  // Modal State for Viewing Data
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [selectedTransaction, setSelectedTransaction] = useState(null);

  // Helper to determine if transaction belongs to the exact same paper stock
  const isSameStock = (t, target) => {
    if (!t || !target) return false;

    // 1. Source must match ('Company paper' vs 'Party paper')
    const tSource = t.paperSource || 'Company paper';
    const targetSource = target.paperSource || 'Company paper';
    if (tSource !== targetSource) return false;

    const getStockId = (item) => {
      if (!item) return '';
      const id = item.paperStockId?._id || item.paperStockId || item.stockId;
      return id ? String(id) : '';
    };

    const tStockId = getStockId(t);
    const targetStockId = getStockId(target);

    // 2. If both have paperStockId, compare them
    if (tStockId && targetStockId) {
      if (tStockId !== targetStockId) return false;

      // If a single stock item has separate cover and inner paper with different names
      if (t.paperType && target.paperType && t.paperType !== target.paperType) {
        const tPName = (t.paperName || t.stockName || '').trim().toLowerCase();
        const targetPName = (target.paperName || target.stockName || '').trim().toLowerCase();
        if (tPName && targetPName && tPName !== targetPName) return false;
      }
      return true;
    }

    // 3. Fallback matching when paperStockId is not present on either:
    const tName = (t.paperName || t.stockName || '').trim().toLowerCase();
    const targetName = (target.paperName || target.stockName || '').trim().toLowerCase();
    if (!tName || !targetName || tName !== targetName) return false;

    // For Party paper, Party Name MUST match!
    if (targetSource === 'Party paper') {
      const tParty = (t.partyName || '').trim().toLowerCase();
      const targetParty = (target.partyName || '').trim().toLowerCase();
      if (tParty && targetParty && tParty !== targetParty) return false;
    }

    // Match GSM if present on both
    if (t.gsm && target.gsm && Number(t.gsm) !== Number(target.gsm)) {
      return false;
    }

    // Match Paper Size if present on both
    if (t.paperSize && target.paperSize && t.paperSize.trim().toLowerCase() !== target.paperSize.trim().toLowerCase()) {
      return false;
    }

    return true;
  };

  // 1. View Function (Eye Icon)
  const handleView = (item) => {
    setSelectedTransaction(item);
    setIsViewModalOpen(true);
  };

  const closeViewModal = () => {
    setIsViewModalOpen(false);
    setSelectedTransaction(null);
  };

  // 2. Revert/Undo Function (RotateCcw Icon)
  const handleRevert = async (item) => {
    // Check if it's a derived transaction
    if (String(item._id).startsWith('add-') || String(item._id).startsWith('deduct-')) {
      if (item.transactionType === 'deduct') {
        alert(`This deduction is automatically calculated from Job Card ${item.jobNumber ? `(#${item.jobNumber})` : ''}. To revert it, please go to Job Cards and update or delete that Job Card.`);
      } else {
        alert('This is an opening stock entry. To change it, please go to the Stock section and edit the stock quantity directly.');
      }
      return;
    }

    // Fallback for actual API transactions (if implemented in future)
    const name = item.stockName || item.paperName || 'this transaction';
    const confirmRevert = window.confirm(`Are you sure you want to revert/undo ${name}?`);

    if (confirmRevert) {
      try {
        if (item._id) {
          const res = await fetch(`${API_BASE_URL}/api/paper-stock/transactions/${item._id}`, { method: 'DELETE' });
          if (res.ok) {
            loadTransactions();
            alert(`${name} has been successfully reverted!`);
            return;
          }
        }

        // Update local state temporarily if no endpoint supports it
        setTransactions(prev => prev.filter(t => t._id !== item._id));
        alert(`${name} has been successfully reverted!`);
      } catch (error) {
        console.error("Error reverting item:", error);
        alert("Failed to revert item. Please try again.");
      }
    }
  };

  const loadTransactions = async (signal) => {
    setLoading(true);
    setError('');
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    // If an external signal (e.g. component unmount) aborts, also abort our controller
    if (signal) {
      signal.addEventListener('abort', () => controller.abort());
    }

    const fetchOptions = { signal: controller.signal };

    try {
      const [txRes, stockRes, jobRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/paper-stock/transactions`, fetchOptions),
        fetch(`${API_BASE_URL}/api/paper-stock`, fetchOptions),
        fetch(`${API_BASE_URL}/api/jobcard`, fetchOptions),
      ]);
      clearTimeout(timeoutId);

      if (!stockRes.ok || !jobRes.ok) {
        throw new Error('Stock ya job card data load nahi ho payi.');
      }

      let data = [];
      const stocksData = await stockRes.json();
      const liveStockSet = new Set((Array.isArray(stocksData) ? stocksData : []).map(s => String(s._id)));

      if (txRes.ok) {
        const txData = await txRes.json();
        const rawTxs = Array.isArray(txData) ? txData : [];
        // Filter out any 'add' transactions whose stock has been deleted
        data = rawTxs.filter(tx => {
          if (tx.transactionType === 'add') {
            const sId = tx.paperStockId?._id ? String(tx.paperStockId._id) : (tx.paperStockId ? String(tx.paperStockId) : null);
            if (!sId || !liveStockSet.has(sId)) {
              return false;
            }
          }
          return true;
        });
      }

      if (data.length === 0) {
        const jobs = await jobRes.json();
        data = buildPaperStockHistory(
          Array.isArray(stocksData) ? stocksData : [],
          Array.isArray(jobs) ? jobs : [],
        );
      }

      setTransactions(data);
    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError' || signal?.aborted) {
        // Aborted due to unmount or timeout
        if (!signal?.aborted) {
          setError('Server response timed out. Please try again later.');
        }
        return;
      }
      console.error('Fetch error:', err);
      setTransactions([]);
      setError(err.message || 'Unable to load transaction history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const abortController = new AbortController();
    loadTransactions(abortController.signal);
    const handleExportCSV = () => {
    const headers = ['Txn Date', 'Paper Name', 'GSM', 'Paper Size', 'Action', 'Quantity', 'Party / Job', 'Challan No', 'Balance After'];
    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filteredTransactions.map((item) => [
      formatDateTime(item.createdAt),
      item.paperName || item.stockName || '-',
      item.gsm || '-',
      item.paperSize || '-',
      item.transactionType === 'add' ? 'Stock Added' : 'Stock Deducted',
      item.transactionType === 'add' ? `+${item.quantity || 0}` : `-${item.quantity || 0}`,
      item.partyName || item.jobNumber || '-',
      item.challanNo || '-',
      item.balanceAfter !== undefined ? item.balanceAfter : '-',
    ]);
    const csvContent = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Paper_Stock_Statement_${activeTab.replace(/\s+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return () => {
      abortController.abort();
    };
  }, []);

  const baseTabTransactions = transactions.filter((item) => {
    const matchesTab = (item.paperSource || 'Company paper') === activeTab;
    const matchesType = typeFilter === 'all' || item.transactionType === typeFilter;
    if (!matchesTab || !matchesType) return false;

    if (periodFilter === 'month' && selectedMonth) {
      const d = item.createdAt ? new Date(item.createdAt) : null;
      if (!d || Number.isNaN(d.getTime())) return false;
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      if (ym !== selectedMonth) return false;
    } else if (periodFilter === 'date' && selectedDate) {
      const d = item.createdAt ? new Date(item.createdAt) : null;
      if (!d || Number.isNaN(d.getTime())) return false;
      const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (ymd !== selectedDate) return false;
    } else if (periodFilter === 'range') {
      const d = item.createdAt ? new Date(item.createdAt) : null;
      if (!d || Number.isNaN(d.getTime())) return false;
      const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (fromDate && ymd < fromDate) return false;
      if (toDate && ymd > toDate) return false;
    }

    return true;
  });

  const availabilityCounts = {
    all: baseTabTransactions.length,
    available: baseTabTransactions.filter(t => (Number(t.balanceAfter) || 0) > 0).length,
    completed: baseTabTransactions.filter(t => (Number(t.balanceAfter) || 0) <= 0).length,
  };

  const filteredTransactions = baseTabTransactions.filter((item) => {
    if (availabilityFilter === 'available' && (Number(item.balanceAfter) || 0) <= 0) return false;
    if (availabilityFilter === 'completed' && (Number(item.balanceAfter) || 0) > 0) return false;

    const query = searchQuery.trim().toLowerCase();
    if (!query) return true;

    const words = query.split(/\s+/).filter(Boolean);
    const hayStack = [
      item.stockName || '',
      item.paperName || '',
      item.partyName || '',
      item.jobNumber || '',
      item.note || '',
      item.challanNo || '',
      item.invoiceNo || '',
      item.gsm ? `${item.gsm}` : '',
      item.paperSize || ''
    ].join(' ').toLowerCase();

    return words.every(word => hayStack.includes(word));
  });

  const totalAdded = filteredTransactions
    .filter((t) => t.transactionType === 'add')
    .reduce((sum, t) => sum + (t.quantity || 0), 0);
  const totalDeducted = filteredTransactions
    .filter((t) => t.transactionType === 'deduct')
    .reduce((sum, t) => sum + (t.quantity || 0), 0);
  const totalRemaining = Math.max(0, totalAdded - totalDeducted);

  const formatDateTime = (value) => {
    const date = new Date(value);
    return date.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  const handleExportCSV = () => {
    const headers = ['Txn Date', 'Paper Name', 'GSM', 'Paper Size', 'Action', 'Quantity', 'Party / Job', 'Challan No', 'Balance After'];
    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filteredTransactions.map((item) => [
      formatDateTime(item.createdAt),
      item.paperName || item.stockName || '-',
      item.gsm || '-',
      item.paperSize || '-',
      item.transactionType === 'add' ? 'Stock Added' : 'Stock Deducted',
      item.transactionType === 'add' ? `+${item.quantity || 0}` : `-${item.quantity || 0}`,
      item.partyName || item.jobNumber || '-',
      item.challanNo || '-',
      item.balanceAfter !== undefined ? item.balanceAfter : '-',
    ]);
    const csvContent = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Paper_Stock_Statement_${activeTab.replace(/\s+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full px-4 mt-8 pb-12 text-gray-800 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
        <div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-3 tracking-tight">
            <div className="bg-indigo-600 w-2 h-8 rounded-full" />
            Paper Stock Statements
          </h1>
          <p className="text-sm text-gray-500 mt-1 font-medium italic">
            Stock add deduct history — date, time, quantity with party.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-8">
        <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 flex items-center gap-5">
          <div className="w-14 h-14 bg-emerald-50 rounded-2xl flex items-center justify-center text-emerald-600">
            <ArrowUpCircle size={26} />
          </div>
          <div>
            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Total Stock Added</p>
            <h3 className="text-2xl font-black text-gray-900 tracking-tight">{totalAdded.toLocaleString()} Sheets</h3>
          </div>
        </div>

        <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 flex items-center gap-5">
          <div className="w-14 h-14 bg-red-50 rounded-2xl flex items-center justify-center text-red-500">
            <ArrowDownCircle size={26} />
          </div>
          <div>
            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Total Stock Deducted</p>
            <h3 className="text-2xl font-black text-gray-900 tracking-tight">{totalDeducted.toLocaleString()} Sheets</h3>
          </div>
        </div>

        <div className="bg-white p-6 rounded-3xl shadow-sm border border-indigo-100 flex items-center gap-5">
          <div className="w-14 h-14 bg-indigo-50 rounded-2xl flex items-center justify-center text-indigo-600">
            <PackageCheck size={26} />
          </div>
          <div>
            <p className="text-[10px] font-black text-indigo-500 uppercase tracking-widest mb-1">Available / Remaining</p>
            <h3 className="text-2xl font-black text-indigo-900 tracking-tight">{totalRemaining.toLocaleString()} Sheets</h3>
          </div>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-3 mb-6">
        <div className="flex border-b border-gray-100 bg-white p-2 rounded-2xl shadow-sm gap-2 flex-1">
          {['Company paper', 'Party paper'].map((tab) => (
            <button
              key={tab}
              onClick={() => {
                setActiveTab(tab);
                setAvailabilityFilter('all');
              }}
              className={`flex-1 py-3 px-4 rounded-xl font-bold uppercase tracking-wider text-xs transition-all ${activeTab === tab ? 'bg-indigo-600 text-white shadow-md' : 'text-gray-500 hover:bg-gray-50'
                }`}
            >
              {tab === 'Company paper' ? '🏢 Company Paper' : '🎉 Party Paper'}
            </button>
          ))}
        </div>
        <div className="flex bg-white p-2 rounded-2xl shadow-sm gap-2">
          {[
            { id: 'all', label: 'All' },
            { id: 'add', label: 'Added' },
            { id: 'deduct', label: 'Deducted' },
          ].map((filter) => (
            <button
              key={filter.id}
              onClick={() => setTypeFilter(filter.id)}
              className={`px-4 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-all ${typeFilter === filter.id ? 'bg-gray-900 text-white' : 'text-gray-500 hover:bg-gray-50'
                }`}
            >
              {filter.label}
            </button>
          ))}
        </div>
      </div>

      {/* Period Filter: ALL / MONTH / DATE / DATE RANGE */}
      <div className="bg-white p-2 rounded-2xl shadow-sm border border-gray-100 mb-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <div className="flex flex-1 gap-2 flex-wrap">
          {[
            { id: 'all', label: 'All' },
            { id: 'month', label: 'Month / Year' },
            { id: 'date', label: 'Date / Day' },
            { id: 'range', label: 'From - To Date' },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPeriodFilter(p.id)}
              className={`flex-1 py-2.5 px-4 rounded-xl font-bold text-xs uppercase tracking-wider transition-all ${periodFilter === p.id
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-gray-500 hover:bg-gray-50'
                }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        {periodFilter === 'month' && (
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        )}
        {periodFilter === 'date' && (
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        )}
        {periodFilter === 'range' && (
          <div className="flex items-center gap-2">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none focus:ring-2 focus:ring-indigo-500/20"
              title="From Date"
            />
            <span className="text-xs font-bold text-gray-400">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 outline-none focus:ring-2 focus:ring-indigo-500/20"
              title="To Date"
            />
          </div>
        )}
      </div>

      <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="p-6 border-b border-gray-50 flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-bold text-gray-900">Stock Transaction History</h2>

            {/* Availability / Stock Status Filter Buttons */}
            <div className="flex bg-gray-100/80 p-1 rounded-2xl gap-1 text-xs font-bold border border-gray-200/50">
              <button
                type="button"
                onClick={() => setAvailabilityFilter('all')}
                className={`px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 ${availabilityFilter === 'all'
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-500 hover:text-gray-900'
                  }`}
              >
                <span>All</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${availabilityFilter === 'all' ? 'bg-gray-900 text-white' : 'bg-gray-200 text-gray-600'
                  }`}>
                  {availabilityCounts.all}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAvailabilityFilter('available')}
                className={`px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 ${availabilityFilter === 'available'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-gray-600 hover:text-emerald-700'
                  }`}
              >
                <span>Available Stock</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${availabilityFilter === 'available' ? 'bg-emerald-800 text-white' : 'bg-emerald-100 text-emerald-800'
                  }`}>
                  {availabilityCounts.available}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setAvailabilityFilter('completed')}
                className={`px-3 py-1.5 rounded-xl transition-all flex items-center gap-1.5 ${availabilityFilter === 'completed'
                  ? 'bg-gray-800 text-white shadow-xs'
                  : 'text-gray-500 hover:text-gray-900'
                  }`}
              >
                <span>Completed / Nil</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${availabilityFilter === 'completed' ? 'bg-gray-950 text-white' : 'bg-gray-200 text-gray-600'
                  }`}>
                  {availabilityCounts.completed}
                </span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto justify-end">
            <div className="relative w-full sm:w-72">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search name, party, job..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-100 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
            <button
              type="button"
              onClick={() => printElement('printable-paper-statement', { docTitle: `Paper_Stock_Statement_${activeTab.replace(/\s+/g, '_')}` })}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-sm font-bold shadow-sm transition-all shrink-0"
            >
              <Printer size={16} />
              <span>Print Statement</span>
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold shadow-sm transition-all shrink-0"
            >
              <Download size={16} />
              <span>Export CSV</span>
            </button>
          </div>
        </div>

        <div id="printable-paper-statement" className="financial-statement-print bg-white">
          {/* Bank Statement Style Header */}
          <div className="p-6 sm:p-8 border-b border-indigo-100 bg-linear-to-r from-slate-50 via-white to-indigo-50/40">
            <div className="flex flex-col md:flex-row justify-between items-start gap-6 mb-6">
              <div>
                <h3 className="text-xl font-black text-gray-900 uppercase tracking-tight">{SELLER.name}</h3>
                <p className="text-xs text-gray-600 font-semibold mt-1 max-w-md">{SELLER.address}</p>
                {(SELLER.tel || SELLER.email) && (
                  <p className="text-xs text-gray-600 font-semibold mt-0.5">{[SELLER.tel, SELLER.email].filter(Boolean).join(', ')}</p>
                )}
                <p className="text-xs text-gray-800 font-bold mt-1">
                  <span className="text-gray-500">GSTIN :</span> {SELLER.gstin}
                  <span className="ml-3 text-gray-500">PAN :</span> {SELLER.pan}
                </p>
              </div>

              <div className="text-left md:text-right flex flex-col md:items-end w-full md:w-auto">
                <div className="financial-statement-doc-title-block border-y-2 border-indigo-800 py-2 px-1 mb-3 w-full md:w-auto">
                  <p className="financial-statement-doc-title-line text-base sm:text-lg font-black text-indigo-950 tracking-widest uppercase" style={{ color: '#1e1b4b' }}>
                    Paper Stock<br />Statements
                  </p>
                </div>
                <p className="text-[10px] font-black text-indigo-700 uppercase tracking-widest mb-1">Bank Details</p>
                <p className="text-xs text-gray-600"><span className="text-gray-400 font-semibold">Account Holder:</span> <span className="font-bold text-gray-900">{SELLER.bank.holder}</span></p>
                {SELLER.bank.name && <p className="text-xs text-gray-600"><span className="text-gray-400 font-semibold">Bank:</span> <span className="font-bold text-gray-900">{SELLER.bank.name}</span></p>}
                {SELLER.bank.account && <p className="text-xs text-gray-600"><span className="text-gray-400 font-semibold">A/c No:</span> <span className="font-bold text-gray-900">{SELLER.bank.account}</span></p>}
                {SELLER.bank.ifsc && <p className="text-xs text-gray-600"><span className="text-gray-400 font-semibold">IFSC:</span> <span className="font-bold text-gray-900">{SELLER.bank.ifsc}</span></p>}
                {SELLER.bank.branch && <p className="text-xs text-gray-600"><span className="text-gray-400 font-semibold">Branch:</span> <span className="font-bold text-gray-900">{SELLER.bank.branch}</span></p>}
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white border border-gray-200/80 rounded-xl p-3">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-wider">Statement Type</p>
                <p className="text-xs sm:text-sm font-black text-gray-900 mt-0.5">Paper Stock ({activeTab})</p>
              </div>
              <div className="bg-white border border-gray-200/80 rounded-xl p-3">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-wider">Statement Period</p>
                <p className="text-xs sm:text-sm font-black text-gray-900 mt-0.5">
                  {periodFilter === 'month' && selectedMonth
                    ? `Month: ${selectedMonth}`
                    : periodFilter === 'date' && selectedDate
                      ? `Date: ${selectedDate}`
                      : periodFilter === 'range'
                        ? `${fromDate || 'Start'} to ${toDate || 'End'}`
                        : 'All Transactions'}
                </p>
              </div>
              <div className="bg-white border border-gray-200/80 rounded-xl p-3">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-wider">Available Balance</p>
                <p className="text-xs sm:text-sm font-black text-indigo-700 mt-0.5">{totalRemaining.toLocaleString()} Sheets</p>
              </div>
              <div className="bg-white border border-gray-200/80 rounded-xl p-3">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-wider">Generated On</p>
                <p className="text-xs sm:text-sm font-black text-gray-900 mt-0.5">
                  {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                </p>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto financial-statement-table-wrap">
            <table className="w-full text-left whitespace-nowrap no-repeat-thead">
              <thead className="sticky top-0 z-10 bg-indigo-600 text-white">
                <tr className="text-[11px] font-black uppercase tracking-[0.12em] border-b border-indigo-700">
                  <th className="px-6 py-4">Txn Date</th>
                  <th className="px-6 py-4">Paper Name</th>
                  <th className="px-6 py-4 text-center">Action</th>
                  <th className="px-6 py-4 text-right">Quantity</th>
                  <th className="px-6 py-4">Party / Job</th>
                  <th className="px-6 py-4 text-right">Balance After</th>
                  <th className="px-6 py-4 text-center no-print">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {loading ? (
                  <tr><td colSpan="7" className="px-6 py-20 text-center text-gray-400 font-bold animate-pulse uppercase">Loading...</td></tr>
                ) : error ? (
                  <tr>
                    <td colSpan="7" className="px-6 py-20 text-center">
                      <p className="text-red-500 font-bold mb-3">{error}</p>
                      <button
                        type="button"
                        onClick={loadTransactions}
                        className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-sm font-bold hover:bg-indigo-700"
                      >
                        Try again
                      </button>
                    </td>
                  </tr>
                ) : filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="px-6 py-20 text-center text-gray-400 italic">
                      No transactions yet. Add new stock or consume paper via Job Cards — history will appear here.
                    </td>
                  </tr>
                ) : (
                  filteredTransactions.map((item) => (
                    <tr key={item._id} className="hover:bg-gray-50/60 transition-colors">
                      <td className="px-6 py-5">
                        <div className="flex items-center gap-2 text-sm font-bold text-gray-700">
                          <Calendar size={14} className="text-indigo-500" />
                          {formatDateTime(item.createdAt)}
                        </div>
                      </td>
                      <td className="px-6 py-5">
                        <div className="flex items-center gap-2">
                          <Layers size={14} className="text-indigo-500" />
                          <div>
                            <p className="font-black text-gray-900 uppercase text-sm">{item.paperName || item.stockName || '-'}</p>
                            {item.gsm && (
                              <span className="inline-block mt-0.5 text-[10px] font-bold text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded">
                                {item.gsm} GSM {item.paperSize ? `• ${item.paperSize}` : ''}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-5 text-center">
                        {item.transactionType === 'add' ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 text-emerald-700 rounded-full text-[10px] font-black uppercase ring-1 ring-emerald-100" style={{ color: '#047857' }}>
                            <ArrowUpCircle size={12} /> Stock Added
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-red-50 text-red-600 rounded-full text-[10px] font-black uppercase ring-1 ring-red-100">
                            <ArrowDownCircle size={12} /> Stock Deducted
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-5 text-right">
                        <p className={`font-black text-sm ${item.transactionType === 'add' ? 'text-emerald-600' : 'text-red-500'}`}>
                          {item.transactionType === 'add' ? '+' : '-'}{item.quantity?.toLocaleString()} Sheets
                        </p>
                      </td>
                      <td className="px-6 py-5">
                        {item.partyName ? (
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 text-sm font-bold text-gray-800">
                              <User size={13} className="text-gray-400" />
                              {item.partyName}
                            </div>
                            {item.jobNumber && (
                              <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-600">
                                <Hash size={12} />
                                {item.jobNumber}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs font-semibold text-gray-400 italic">
                            {item.note || 'Stock feed'}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-5 text-right">
                        <div className="flex flex-col items-end gap-1">
                          <p className="font-black text-gray-900 text-sm">{item.balanceAfter?.toLocaleString()} Sheets</p>
                          {(Number(item.balanceAfter) || 0) > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 text-emerald-700 rounded-full text-[9px] font-black uppercase ring-1 ring-emerald-100">
                              Available
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-gray-100 text-gray-500 rounded-full text-[9px] font-black uppercase ring-1 ring-gray-200">
                              Completed
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-5">
                        <div className="flex items-center justify-center gap-3">
                          <button
                            onClick={() => handleView(item)}
                            title="View Details"
                            className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-50 rounded-lg transition-all focus:outline-none"
                          >
                            <Eye size={16} />
                          </button>
                          <button
                            onClick={() => handleRevert(item)}
                            title="Revert/Undo"
                            className="p-1.5 text-amber-600 hover:text-amber-800 hover:bg-amber-50 rounded-lg transition-all focus:outline-none"
                          >
                            <RotateCcw size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Bank Statement Summary Footer */}
          <div className="p-6 border-t border-indigo-100 bg-slate-50/70">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
              <div>
                <p className="text-[10px] font-black text-indigo-600 uppercase tracking-wider">Total Stock Added</p>
                <p className="text-sm font-black text-emerald-700 mt-0.5">{totalAdded.toLocaleString()} Sheets</p>
              </div>
              <div>
                <p className="text-[10px] font-black text-indigo-600 uppercase tracking-wider">Total Stock Deducted</p>
                <p className="text-sm font-black text-red-600 mt-0.5">{totalDeducted.toLocaleString()} Sheets</p>
              </div>
              <div>
                <p className="text-[10px] font-black text-indigo-600 uppercase tracking-wider">Closing Balance</p>
                <p className="text-sm font-black text-gray-900 mt-0.5">{totalRemaining.toLocaleString()} Sheets</p>
              </div>
              <div>
                <p className="text-[10px] font-black text-indigo-600 uppercase tracking-wider">Entries In Statement</p>
                <p className="text-sm font-black text-indigo-700 mt-0.5">{filteredTransactions.length}</p>
              </div>
            </div>
            <p className="text-center text-[11px] italic font-semibold text-indigo-500 pt-3 border-t border-gray-200/70">
              This is a computer generated statement and does not require signature. | {SELLER.name}
            </p>
          </div>
        </div>
      </div>

      {/* View Modal */}
      {isViewModalOpen && selectedTransaction && (() => {
        const ledgerTransactions = transactions.filter(t => isSameStock(t, selectedTransaction));
        const modalAdded = ledgerTransactions
          .filter(t => t.transactionType === 'add')
          .reduce((sum, t) => sum + (Number(t.quantity) || 0), 0);
        const modalDeducted = ledgerTransactions
          .filter(t => t.transactionType === 'deduct')
          .reduce((sum, t) => sum + (Number(t.quantity) || 0), 0);
        const modalBalance = ledgerTransactions.length > 0
          ? (ledgerTransactions[0].balanceAfter !== undefined
            ? ledgerTransactions[0].balanceAfter
            : Math.max(0, modalAdded - modalDeducted))
          : 0;

        const handleExportCSV = () => {
    const headers = ['Txn Date', 'Paper Name', 'GSM', 'Paper Size', 'Action', 'Quantity', 'Party / Job', 'Challan No', 'Balance After'];
    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filteredTransactions.map((item) => [
      formatDateTime(item.createdAt),
      item.paperName || item.stockName || '-',
      item.gsm || '-',
      item.paperSize || '-',
      item.transactionType === 'add' ? 'Stock Added' : 'Stock Deducted',
      item.transactionType === 'add' ? `+${item.quantity || 0}` : `-${item.quantity || 0}`,
      item.partyName || item.jobNumber || '-',
      item.challanNo || '-',
      item.balanceAfter !== undefined ? item.balanceAfter : '-',
    ]);
    const csvContent = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Paper_Stock_Statement_${activeTab.replace(/\s+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
              {/* Header */}
              <div className="p-5 border-b border-gray-100 flex justify-between items-start bg-white">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-xl sm:text-2xl font-black text-gray-900">Stock Ledger</h3>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${(selectedTransaction.paperSource || 'Company paper') === 'Party paper'
                      ? 'bg-purple-100 text-purple-700'
                      : 'bg-blue-100 text-blue-700'
                      }`}>
                      {(selectedTransaction.paperSource || 'Company paper') === 'Party paper' ? '🎉 Party Paper' : '🏢 Company Paper'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1.5 text-sm">
                    <span className="font-black text-indigo-600 uppercase tracking-wider">
                      {selectedTransaction.paperName || selectedTransaction.stockName || '-'}
                    </span>
                    {selectedTransaction.partyName && (
                      <span className="flex items-center gap-1 font-bold text-gray-700 bg-gray-100 px-2 py-0.5 rounded-md text-xs">
                        <User size={12} className="text-gray-500" />
                        {selectedTransaction.partyName}
                      </span>
                    )}
                    {selectedTransaction.gsm && (
                      <span className="font-bold text-gray-500 bg-gray-50 border border-gray-200 px-2 py-0.5 rounded-md text-xs">
                        {selectedTransaction.gsm} GSM
                      </span>
                    )}
                    {selectedTransaction.paperSize && (
                      <span className="font-bold text-gray-500 bg-gray-50 border border-gray-200 px-2 py-0.5 rounded-md text-xs">
                        Size: {selectedTransaction.paperSize}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  onClick={closeViewModal}
                  className="p-2 hover:bg-gray-100 text-gray-500 rounded-full transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              {/* Quick Stock Summary for this specific paper */}
              <div className="grid grid-cols-3 gap-3 p-4 bg-gray-50 border-b border-gray-100">
                <div className="bg-white p-3 rounded-xl border border-gray-100 shadow-xs">
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-wider">Total Added</p>
                  <p className="text-base sm:text-lg font-black text-emerald-600 mt-0.5">+{modalAdded.toLocaleString()}</p>
                </div>
                <div className="bg-white p-3 rounded-xl border border-gray-100 shadow-xs">
                  <p className="text-[10px] font-black text-gray-400 uppercase tracking-wider">Total Deducted</p>
                  <p className="text-base sm:text-lg font-black text-red-500 mt-0.5">-{modalDeducted.toLocaleString()}</p>
                </div>
                <div className="bg-white p-3 rounded-xl border border-indigo-100 shadow-xs">
                  <p className="text-[10px] font-black text-indigo-400 uppercase tracking-wider">Current Balance</p>
                  <p className="text-base sm:text-lg font-black text-indigo-700 mt-0.5">{modalBalance.toLocaleString()} Sheets</p>
                </div>
              </div>

              {/* Transactions List */}
              <div className="p-4 bg-gray-50/50 overflow-y-auto grow space-y-3">
                {ledgerTransactions.length === 0 ? (
                  <div className="text-center py-12 text-gray-400 italic">
                    Is paper ka koi transaction record nahi mila.
                  </div>
                ) : (
                  ledgerTransactions.map((t, idx) => (
                    <div key={t._id || idx} className="flex flex-col sm:flex-row sm:items-center justify-between p-4 bg-white border border-gray-100 rounded-2xl shadow-sm gap-4">
                      <div className="flex items-start gap-4 flex-1">
                        {/* Left: Action badges and Date */}
                        <div className="flex flex-col gap-2 w-40 shrink-0 border-r border-gray-50 pr-2">
                          <div className="flex items-center gap-1.5">
                            {t.transactionType === 'add' ? (
                              <div className="flex items-center gap-1 px-2 py-0.5 border border-emerald-100 rounded-md bg-white text-emerald-600 text-[9px] font-black tracking-wider uppercase shadow-sm">
                                <ArrowUpCircle size={10} /> ADDED
                              </div>
                            ) : (
                              <div className="flex items-center gap-1 px-2 py-0.5 border border-red-100 rounded-md bg-white text-red-500 text-[9px] font-black tracking-wider uppercase shadow-sm">
                                <ArrowDownCircle size={10} /> DEDUCTED
                              </div>
                            )}
                            {t.gsm && (
                              <span className="px-2 py-0.5 border border-gray-200 rounded-md text-[9px] font-black uppercase tracking-wider text-gray-600 bg-gray-50">
                                {t.gsm} GSM
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] font-bold text-gray-400 mt-1">
                            <Calendar size={12} />
                            {new Date(t.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                          </div>
                        </div>

                        {/* Middle: Name/Job and Details */}
                        <div className="flex flex-col justify-center flex-1 py-1">
                          <p className="text-sm font-black text-indigo-700 flex items-center gap-1.5">
                            {t.partyName ? (
                              <>
                                <span className="text-indigo-400 text-lg leading-none">#</span>
                                Job Card: {t.jobNumber || '-'} {t.partyName ? `(${t.partyName})` : ''}
                              </>
                            ) : (
                              'Stock Addition / Update'
                            )}
                          </p>
                          <p className="text-xs font-semibold text-gray-500 mt-1.5 flex items-center gap-1">
                            <span className="w-3 h-3 rounded-full border border-gray-300 flex items-center justify-center text-[8px]">i</span>
                            {t.note || (t.transactionType === 'add' ? `Stock added` : `Deducted for job card`)}
                          </p>
                        </div>
                      </div>

                      {/* Right: Quantity and Balance */}
                      <div className="text-right flex flex-col justify-center sm:pl-4">
                        <p className={`text-2xl font-black tracking-tight ${t.transactionType === 'add' ? 'text-emerald-600' : 'text-red-500'}`}>
                          {t.transactionType === 'add' ? '+' : '-'}{t.quantity?.toLocaleString()}
                        </p>
                        <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mt-1">
                          BALANCE: <span className="text-gray-700">{t.balanceAfter?.toLocaleString()}</span>
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default PaperStockStatements;
