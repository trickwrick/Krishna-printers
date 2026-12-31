import React, { useState, useEffect } from 'react';
import {
  Search,
  ArrowDownCircle,
  ArrowUpCircle,
  Calendar,
  User,
  Hash,
  Database,
  Printer,
  Download,
} from 'lucide-react';
import { API_BASE_URL } from './utils/apiBase';
import { SELLER } from './utils/taxDocumentPrint';
import { printElement } from './utils/printDocument';
import { downloadAsPDF } from './utils/pdfExport';

const PlateStockStatements = () => {
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState('Company plate');
  const [typeFilter, setTypeFilter] = useState('all');
  const [periodFilter, setPeriodFilter] = useState('all'); // 'all', 'month', 'date', 'range'
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  const loadTransactions = async () => {
    setLoading(true);
    setError('');

    try {
      const txRes = await fetch(`${API_BASE_URL}/api/plate-stock/transactions`);
      if (!txRes.ok) {
        // Server likely hasn't restarted yet — show empty state gracefully
        setTransactions([]);
        if (txRes.status === 404) {
          setError('Plate stock data is not available yet. Please try again later.');
        } else {
          setError(`Server error (${txRes.status}). Please try again later.`);
        }
        return;
      }
      const txData = await txRes.json();
      setTransactions(Array.isArray(txData) ? txData : []);
    } catch (err) {
      console.error('Fetch error:', err);
      setTransactions([]);
      setError('Unable to connect to the server. Please try again later.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTransactions();
  }, []);

  const filteredTransactions = transactions.filter((item) => {
    const matchesTab = (item.plateSource || 'Company plate') === activeTab;
    const matchesType = typeFilter === 'all' || item.transactionType === typeFilter;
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

    const query = searchQuery.toLowerCase();
    const matchesSearch =
      (item.plateName || '').toLowerCase().includes(query) ||
      (item.partyName || '').toLowerCase().includes(query) ||
      (item.jobNumber || '').toLowerCase().includes(query) ||
      (item.note || '').toLowerCase().includes(query);
    return matchesTab && matchesType && matchesSearch;
  });

  const totalAdded = filteredTransactions
    .filter((t) => t.transactionType === 'add')
    .reduce((sum, t) => sum + (t.quantity || 0), 0);
  const totalDeducted = filteredTransactions
    .filter((t) => t.transactionType === 'deduct')
    .reduce((sum, t) => sum + (t.quantity || 0), 0);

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
    const headers = ['Txn Date', 'Plate Name', 'Action', 'Quantity', 'Party / Job', 'Balance After'];
    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const rows = filteredTransactions.map((item) => [
      formatDateTime(item.createdAt),
      item.plateName || '-',
      item.transactionType === 'add' ? 'Stock Added' : 'Stock Deducted',
      item.transactionType === 'add' ? `+${item.quantity || 0}` : `-${item.quantity || 0}`,
      item.partyName || item.jobNumber || '-',
      item.balanceAfter !== undefined ? item.balanceAfter : '-',
    ]);
    const csvContent = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Plate_Stock_Statement_${activeTab.replace(/\s+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="w-full px-4 mt-8 pb-12 text-gray-800 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
        <div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-3 tracking-tight">
            <div className="bg-indigo-600 w-2 h-8 rounded-full" />
            Plate Stock Statements
          </h1>
          <p className="text-sm text-gray-500 mt-1 font-medium italic">
            Complete history of plate stock additions and deductions — including date, time, quantity, and party.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
        <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 flex items-center gap-5">
          <div className="w-14 h-14 bg-emerald-50 rounded-2xl flex items-center justify-center text-emerald-600">
            <ArrowUpCircle size={26} />
          </div>
          <div>
            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Total Plates Added</p>
            <h3 className="text-2xl font-black text-gray-900 tracking-tight">{totalAdded.toLocaleString()} Plates</h3>
          </div>
        </div>
        <div className="bg-white p-6 rounded-3xl shadow-sm border border-gray-100 flex items-center gap-5">
          <div className="w-14 h-14 bg-red-50 rounded-2xl flex items-center justify-center text-red-500">
            <ArrowDownCircle size={26} />
          </div>
          <div>
            <p className="text-[10px] font-black text-gray-400 uppercase tracking-widest mb-1">Total Plates Deducted</p>
            <h3 className="text-2xl font-black text-gray-900 tracking-tight">{totalDeducted.toLocaleString()} Plates</h3>
          </div>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-3 mb-6">
        <div className="flex border-b border-gray-100 bg-white p-2 rounded-2xl shadow-sm gap-2 flex-1">
          {['Company plate', 'Party plate'].map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 py-3 px-4 rounded-xl font-bold uppercase tracking-wider text-xs transition-all ${activeTab === tab ? 'bg-indigo-600 text-white shadow-md' : 'text-gray-500 hover:bg-gray-50'
                }`}
            >
              {tab === 'Company plate' ? '🏢 Company Plate' : '🎉 Party Plate'}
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
          <h2 className="text-lg font-bold text-gray-900">Plate Transaction History</h2>
          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto justify-end">
            <div className="relative w-full sm:w-72">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder="Search plate, party, job..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-100 rounded-xl text-sm outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>
            <button
              type="button"
              onClick={() => printElement('printable-plate-statement', { docTitle: `Plate_Stock_Statement_${activeTab.replace(/\s+/g, '_')}` })}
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

        <div id="printable-plate-statement" className="financial-statement-print bg-white">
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
                    Plate Stock<br />Statements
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
                <p className="text-xs sm:text-sm font-black text-gray-900 mt-0.5">Plate Stock ({activeTab})</p>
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
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-wider">Net Added</p>
                <p className="text-xs sm:text-sm font-black text-indigo-700 mt-0.5">{(totalAdded - totalDeducted).toLocaleString()} Plates</p>
              </div>
              <div className="bg-white border border-gray-200/80 rounded-xl p-3">
                <p className="text-[10px] font-black text-gray-400 uppercase tracking-wider">Generated On</p>
                <p className="text-xs sm:text-sm font-black text-gray-900 mt-0.5">
                  {new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                </p>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto financial-statement-table-wrap min-h-75">
            <table className="w-full text-left whitespace-nowrap no-repeat-thead">
              <thead className="sticky top-0 z-10 bg-indigo-600 text-white">
                <tr className="text-[11px] font-black uppercase tracking-[0.12em] border-b border-indigo-700">
                  <th className="px-6 py-4">Txn Date</th>
                  <th className="px-6 py-4">Plate Name</th>
                  <th className="px-6 py-4 text-center">Action</th>
                  <th className="px-6 py-4 text-right">Quantity</th>
                  <th className="px-6 py-4">Party / Job</th>
                  <th className="px-6 py-4 text-right">Balance After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {loading ? (
                  <tr><td colSpan="6" className="px-6 py-20 text-center text-gray-400 font-bold animate-pulse uppercase">Loading...</td></tr>
                ) : error ? (
                  <tr>
                    <td colSpan="6" className="px-6 py-20 text-center">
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
                    <td colSpan="6" className="px-6 py-20 text-center text-gray-400 italic">
                      No transactions yet. Add or deduct plate stock and the history will appear here.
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
                          <Database size={14} className="text-indigo-500" />
                          <p className="font-black text-gray-900 uppercase text-sm">{item.plateName}</p>
                        </div>
                      </td>
                      <td className="px-6 py-5 text-center">
                        {item.transactionType === 'add' ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-emerald-50 text-emerald-700 rounded-full text-[10px] font-black uppercase ring-1 ring-emerald-100">
                            <ArrowUpCircle size={12} /> Plate Added
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-red-50 text-red-600 rounded-full text-[10px] font-black uppercase ring-1 ring-red-100">
                            <ArrowDownCircle size={12} /> Plate Deducted
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-5 text-right">
                        <p className={`font-black text-sm ${item.transactionType === 'add' ? 'text-emerald-600' : 'text-red-500'}`}>
                          {item.transactionType === 'add' ? '+' : '-'}{item.quantity?.toLocaleString()} Plates
                        </p>
                      </td>
                      <td className="px-6 py-5">
                        {item.transactionType === 'deduct' && item.partyName ? (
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
                            {item.note || 'Plate feed'}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-5 text-right">
                        <p className="font-black text-gray-900 text-sm">{item.balanceAfter?.toLocaleString()} Plates</p>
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
                <p className="text-[10px] font-black text-indigo-600 uppercase tracking-wider">Total Plates Added</p>
                <p className="text-sm font-black text-emerald-700 mt-0.5">{totalAdded.toLocaleString()} Plates</p>
              </div>
              <div>
                <p className="text-[10px] font-black text-indigo-600 uppercase tracking-wider">Total Plates Deducted</p>
                <p className="text-sm font-black text-red-600 mt-0.5">{totalDeducted.toLocaleString()} Plates</p>
              </div>
              <div>
                <p className="text-[10px] font-black text-indigo-600 uppercase tracking-wider">Net Balance</p>
                <p className="text-sm font-black text-gray-900 mt-0.5">{(totalAdded - totalDeducted).toLocaleString()} Plates</p>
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
    </div>
  );
};

export default PlateStockStatements;
