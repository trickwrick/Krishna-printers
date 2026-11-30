import React, { useState, useEffect, useMemo } from 'react';
import { Trash2, RefreshCw, Undo2, Search, RotateCcw, ShieldAlert } from 'lucide-react';
import { API_BASE_URL } from './utils/apiBase';
import { hasPermission } from './utils/permissions';

const RecycleBin = () => {
  const canView = hasPermission('recycleBin', 'view');
  const canRestore = hasPermission('recycleBin', 'edit') || hasPermission('recycleBin', 'create') || hasPermission('recycleBin', 'delete');
  const [deletedJobs, setDeletedJobs] = useState([]);
  const [deletedInvoices, setDeletedInvoices] = useState([]);
  const [deletedChallans, setDeletedChallans] = useState([]);
  const [deletedStocks, setDeletedStocks] = useState([]);
  const [loadingDeleted, setLoadingDeleted] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [activeFilter, setActiveFilter] = useState('All');

  useEffect(() => {
    fetchDeletedItems();
  }, []);

  const fetchDeletedItems = async () => {
    setLoadingDeleted(true);
    try {
      const [jobsRes, invRes, challanRes, stockRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/jobcard/deleted/all`),
        fetch(`${API_BASE_URL}/api/invoice/deleted/all`),
        fetch(`${API_BASE_URL}/api/challan/deleted/all`),
        fetch(`${API_BASE_URL}/api/paper-stock/deleted/all`)
      ]);
      if (jobsRes.ok) {
        setDeletedJobs(await jobsRes.json());
      }
      if (invRes.ok) {
        setDeletedInvoices(await invRes.json());
      }
      if (challanRes.ok) {
        setDeletedChallans(await challanRes.json());
      }
      if (stockRes.ok) {
        setDeletedStocks(await stockRes.json());
      }
    } catch (e) {
      console.error("Failed to fetch deleted items:", e);
    }
    setLoadingDeleted(false);
  };

  const handleRestore = async (item) => {
    if (!canRestore) {
      alert("You do not have permission to restore items.");
      return;
    }
    if (!window.confirm(`Restore this ${item.type} (${item.name})?`)) return;
    try {
      let endpoint = '';
      if (item.rawType === 'job') endpoint = `${API_BASE_URL}/api/jobcard/${item.id}/restore`;
      else if (item.rawType === 'invoice') endpoint = `${API_BASE_URL}/api/invoice/${item.id}/restore`;
      else if (item.rawType === 'challan') endpoint = `${API_BASE_URL}/api/challan/${item.id}/restore`;
      else if (item.rawType === 'stock') endpoint = `${API_BASE_URL}/api/paper-stock/${item.id}/restore`;

      if (endpoint) {
        await fetch(endpoint, { method: 'PUT' });
        fetchDeletedItems();
      }
    } catch (e) {
      console.error(e);
    }
  };

  // Combine all deleted items into a single list sorted by deletion date descending
  const allDeletedItems = useMemo(() => {
    const list = [];

    // Job Cards
    deletedJobs.forEach((job) => {
      list.push({
        id: job._id,
        rawType: 'job',
        type: 'Job Card',
        name: job.jobNumber ? `#${job.jobNumber}` : 'Job Card',
        extra: job.partyName || job.jobName || '',
        deletedAt: job.deletedAt || job.updatedAt || job.createdAt,
      });
    });

    // Invoices
    deletedInvoices.forEach((inv) => {
      list.push({
        id: inv._id,
        rawType: 'invoice',
        type: 'Invoice',
        name: inv.invoiceNo ? `${inv.invoiceNo}` : 'Invoice',
        extra: inv.buyerName || inv.partyName || '',
        deletedAt: inv.deletedAt || inv.updatedAt || inv.createdAt,
      });
    });

    // Challans
    deletedChallans.forEach((ch) => {
      list.push({
        id: ch._id,
        rawType: 'challan',
        type: 'Challan',
        name: ch.challanNo ? `${ch.challanNo}` : 'Challan',
        extra: ch.partyName || '',
        deletedAt: ch.deletedAt || ch.updatedAt || ch.createdAt,
      });
    });

    // Paper Stock
    deletedStocks.forEach((st) => {
      const party = st.coverPartyName || st.innerPartyName || '';
      list.push({
        id: st._id,
        rawType: 'stock',
        type: 'Paper Stock',
        name: st.name || 'Paper Stock',
        extra: party ? `${party} · Qty: ${st.coverQuantity || st.quantity || 0}` : `Qty: ${st.coverQuantity || st.quantity || 0}`,
        deletedAt: st.deletedAt || st.updatedAt || st.createdAt,
      });
    });

    // Sort by deletedAt desc
    list.sort((a, b) => new Date(b.deletedAt || 0) - new Date(a.deletedAt || 0));
    return list;
  }, [deletedJobs, deletedInvoices, deletedChallans, deletedStocks]);

  // Filter by search & type tab
  const filteredItems = useMemo(() => {
    return allDeletedItems.filter((item) => {
      const matchType = activeFilter === 'All' || item.type === activeFilter;
      const q = searchTerm.trim().toLowerCase();
      if (!q) return matchType;
      const matchSearch =
        item.name.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q) ||
        (item.extra && item.extra.toLowerCase().includes(q));
      return matchType && matchSearch;
    });
  }, [allDeletedItems, activeFilter, searchTerm]);

  const formatDate = (val) => {
    if (!val) return '-';
    const d = new Date(val);
    if (isNaN(d.getTime())) return '-';
    const day = String(d.getDate()).padStart(2, '0');
    const mon = String(d.getMonth() + 1).padStart(2, '0');
    const yr = d.getFullYear();
    const hrs = String(d.getHours()).padStart(2, '0');
    const mins = String(d.getMinutes()).padStart(2, '0');
    const secs = String(d.getSeconds()).padStart(2, '0');
    return `${day}/${mon}/${yr}, ${hrs}:${mins}:${secs}`;
  };

  const typesCount = useMemo(() => {
    return {
      All: allDeletedItems.length,
      'Job Card': deletedJobs.length,
      Invoice: deletedInvoices.length,
      Challan: deletedChallans.length,
      'Paper Stock': deletedStocks.length,
    };
  }, [allDeletedItems, deletedJobs, deletedInvoices, deletedChallans, deletedStocks]);

  if (!canView) {
    return (
      <div className="w-full px-4 sm:px-6 lg:px-8 mt-12 max-w-xl mx-auto text-center">
        <div className="bg-white p-8 rounded-2xl shadow-sm border border-gray-100 flex flex-col items-center">
          <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mb-4">
            <ShieldAlert size={28} />
          </div>
          <h2 className="text-xl font-bold text-gray-800 mb-2">Access Denied</h2>
          <p className="text-sm text-gray-500">
            You do not have permission to access the Recycle Bin. Please contact your administrator.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full px-4 sm:px-6 lg:px-8 mt-6 pb-16 max-w-7xl mx-auto">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-black text-gray-900 flex items-center gap-2 tracking-tight">
            <span className="w-1.5 h-6 rounded-full bg-rose-600 inline-block" />
            Recently Deleted
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 mt-1 italic font-medium">
            View and restore recently deleted items.
          </p>
        </div>
        <div className="text-xs font-semibold text-gray-400">
          Settings &gt; <span className="text-gray-700 font-bold">Recently Deleted</span>
        </div>
      </div>

      {/* Main Card */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        {/* Card Header with Title and Search Input */}
        <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-white">
          <div className="flex items-center gap-2">
            <Trash2 size={18} className="text-rose-500" />
            <h2 className="text-base sm:text-lg font-bold text-gray-800">Deleted Items</h2>
            <span className="ml-2 bg-gray-100 text-gray-600 text-xs font-bold px-2 py-0.5 rounded-full">
              {allDeletedItems.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
            {/* Filter Pills */}
            <div className="flex items-center gap-1 bg-gray-50 p-1 rounded-xl border border-gray-100 text-xs overflow-x-auto max-w-full">
              {['All', 'Paper Stock', 'Job Card', 'Invoice', 'Challan'].map((filter) => (
                <button
                  key={filter}
                  onClick={() => setActiveFilter(filter)}
                  className={`px-2.5 py-1 rounded-lg font-bold transition-all whitespace-nowrap ${
                    activeFilter === filter
                      ? 'bg-white text-blue-600 shadow-xs border border-gray-200'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  {filter} ({typesCount[filter] || 0})
                </button>
              ))}
            </div>

            {/* Search Box */}
            <div className="relative flex-1 sm:w-64">
              <input
                type="text"
                placeholder="Search by name or type..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full h-9 pl-3.5 pr-8 border border-gray-200 rounded-xl text-xs font-medium text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
              />
              <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            </div>

            {/* Refresh Button */}
            <button
              onClick={fetchDeletedItems}
              disabled={loadingDeleted}
              className="p-2 border border-gray-200 rounded-xl text-gray-500 hover:text-blue-600 hover:bg-gray-50 transition-colors shrink-0"
              title="Refresh"
            >
              <RefreshCw size={15} className={loadingDeleted ? 'animate-spin text-blue-500' : ''} />
            </button>
          </div>
        </div>

        {/* Data Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-gray-100 text-[11px] font-black uppercase tracking-wider text-gray-400 bg-gray-50/50">
                <th className="py-3 px-4 sm:px-6 w-16 text-center">S.NO.</th>
                <th className="py-3 px-4 sm:px-6">NAME / REF</th>
                <th className="py-3 px-4 sm:px-6">TYPE</th>
                <th className="py-3 px-4 sm:px-6">DELETED AT</th>
                <th className="py-3 px-4 sm:px-6 w-24 text-right">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50 text-xs sm:text-sm">
              {loadingDeleted ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-gray-400 font-medium">
                    <RefreshCw size={20} className="animate-spin text-blue-500 mx-auto mb-2" />
                    Loading deleted items...
                  </td>
                </tr>
              ) : filteredItems.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-gray-400 font-medium">
                    {searchTerm ? 'No matching deleted items found.' : 'No deleted items in Recycle Bin.'}
                  </td>
                </tr>
              ) : (
                filteredItems.map((item, index) => (
                  <tr
                    key={`${item.rawType}-${item.id}`}
                    className="hover:bg-gray-50/80 transition-colors group"
                  >
                    <td className="py-3.5 px-4 sm:px-6 text-center text-gray-500 font-medium text-xs">
                      {index + 1}
                    </td>
                    <td className="py-3.5 px-4 sm:px-6">
                      <div className="flex flex-col">
                        <span className="font-bold text-gray-900 group-hover:text-blue-600 transition-colors">
                          {item.name}
                        </span>
                        {item.extra && (
                          <span className="text-[11px] text-gray-500 mt-0.5 font-medium">
                            {item.extra}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 sm:px-6">
                      <span
                        className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-md ${
                          item.rawType === 'stock'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                            : item.rawType === 'job'
                            ? 'bg-blue-50 text-blue-700 border border-blue-100'
                            : item.rawType === 'invoice'
                            ? 'bg-purple-50 text-purple-700 border border-purple-100'
                            : 'bg-amber-50 text-amber-700 border border-amber-100'
                        }`}
                      >
                        {item.type}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 sm:px-6 text-gray-600 font-medium text-xs">
                      {formatDate(item.deletedAt)}
                    </td>
                    <td className="py-3.5 px-4 sm:px-6 text-right">
                      <button
                        onClick={() => handleRestore(item)}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-full text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 transition-all border border-transparent hover:border-emerald-200"
                        title={`Restore ${item.type}`}
                      >
                        <RotateCcw size={16} strokeWidth={2.2} />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default RecycleBin;
