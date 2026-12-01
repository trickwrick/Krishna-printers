import React, { useState, useEffect, useRef, useMemo, useCallback, useDeferredValue } from 'react';
import { useNavigate } from 'react-router-dom';
import { PlusSquare, Trash2, Printer, X, Download, Pencil, RefreshCw, Filter, Search, Check, Share2, Loader2, Building2, Hash, Calendar, Layers, FileText, Globe, MapPin, FileDigit, Eye, EyeOff, ImagePlus, Image as ImageIcon, Settings, Clock, CheckCircle2, PlayCircle } from 'lucide-react';
import { getJobAttachments } from './utils/jobAttachments';
import { printElement } from './utils/printDocument';
import DeleteConfirmationModal from './components/DeleteConfirmationModal';
import { syncPlateUsageFromCards } from './utils/plateUsage';
import { SELLER, TaxFieldsTable, fmtTaxDate, CompanyBrandName, formatPrintingQtyDisplay, getFinishingProcessRows, getPaperStockRows } from './utils/taxDocumentPrint';
import { API_BASE_URL } from './utils/apiBase';
import { deleteLocalJobCard, mergeWithLocalJobCards, migrateLocalJobNumbers, updateLocalJobCardField } from './utils/localJobCards';
import { hasPermission } from './utils/permissions';

const WORKFLOW_STEPS = [
  { title: 'Design & Proof', desc: 'Artwork, design & client approval', owner: 'Super Admin 1' },
  { title: 'Printing', desc: 'Plate making & print production', owner: 'Super Admin 2' },
  { title: 'Binding & Finish', desc: 'Cutting, folding & binding', owner: 'Admin 1' },
  { title: 'QC & Delivery', desc: 'Quality check, packing & dispatch', owner: 'Admin 2' },
];

const readWorkflowProgress = () => {
  try {
    return JSON.parse(localStorage.getItem('krishnaJobWorkflowProgress') || '{}');
  } catch {
    return {};
  }
};

const getCardKey = (card) => card?._id || card?.jobNumber || '';

const getPaperTotalUnits = (card) => {
  if (!card) return 0;
  return parseInt(card.coverPaperCount || card.paperCount || card.jobQty, 10) || 0;
};

const getTimeLeft = (card) => {
  const completionDays = Number(card.completionDays) || 0;
  if (!completionDays) return null;

  const start = new Date(card.createdAt || card.jobDate || Date.now());
  const due = new Date(start);
  due.setDate(start.getDate() + completionDays);

  const diffMs = due.getTime() - Date.now();
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return {
    days: Math.max(0, days),
    overdue: days < 0,
  };
};

const compressImageToDataUrl = (file, maxDim = 1400, quality = 0.78) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = (event) => {
      const rawDataUrl = event.target.result;
      if (!file.type || !file.type.startsWith('image/')) {
        return resolve(rawDataUrl);
      }
      const img = new Image();
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', quality);
          resolve(compressed.length < rawDataUrl.length ? compressed : rawDataUrl);
        } catch {
          resolve(rawDataUrl);
        }
      };
      img.onerror = () => resolve(rawDataUrl);
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });

const getLocalQCImages = (cardKey) => {
  try {
    const raw = localStorage.getItem(`krishnaJobQCImage_${cardKey}`);
    if (!raw) return [];
    const parsed = raw.startsWith('[') ? JSON.parse(raw) : [raw];
    return Array.isArray(parsed)
      ? parsed.map((item, idx) =>
        typeof item === 'string'
          ? { name: `Challan Proof ${idx + 1}`, dataUrl: item, uploadedBy: 'Local', localOnly: true }
          : item
      )
      : [];
  } catch {
    return [];
  }
};

export default function JobCardListing() {
  const navigate = useNavigate();
  const [jobCards, setJobCards] = useState([]);
  const [workflowProgress, setWorkflowProgress] = useState(() => readWorkflowProgress());
  const [stepConfirm, setStepConfirm] = useState(null);
  const [imageBlockAlert, setImageBlockAlert] = useState(false);
  const [uploadingQCKey, setUploadingQCKey] = useState(null);
  const [qcModalCard, setQcModalCard] = useState(null);
  const [qcModalImages, setQcModalImages] = useState([]);
  const [qcModalLoading, setQcModalLoading] = useState(false);
  const [paperUsageModalCard, setPaperUsageModalCard] = useState(null);
  const [paperUsageInput, setPaperUsageInput] = useState('');
  const [paperBlockAlert, setPaperBlockAlert] = useState(false);
  const [expandedRows, setExpandedRows] = useState({});
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all', 'pending', 'completed'
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const filterRef = useRef(null);
  const [highlightedCardId, setHighlightedCardId] = useState(() => {
    return sessionStorage.getItem('lastEditedJobCardId') || null;
  });
  const [columnVisibility, setColumnVisibility] = useState(() => {
    const saved = localStorage.getItem('jobCardColumnVisibility');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        console.error("Error parsing saved visibility:", e);
      }
    }
    return {
      partyName: true,
      jobNumber: true,
      jobDate: true,
      jobQty: true,
      jobName: true,
      pageSize: true,
      pageCount: false,
      printingType: true,
      paper: true,
      paperGSM: true,
      innerPaperGSM: false,
      lamination: true,
      binding: true,
      createdAt: true,
      createdBy: true
    };
  });

  useEffect(() => {
    localStorage.setItem('jobCardColumnVisibility', JSON.stringify(columnVisibility));
  }, [columnVisibility]);

  const getCardPaperUsage = (card) => {
    if (!card) return [];
    if (Array.isArray(card.paperUsageLog) && card.paperUsageLog.length > 0) {
      return card.paperUsageLog;
    }
    const cardKey = getCardKey(card);
    try {
      return JSON.parse(localStorage.getItem(`krishnaJobPaperUsage_${cardKey}`) || '[]');
    } catch {
      return [];
    }
  };

  const getCardQCImageCount = (card) => {
    if (!card) return 0;
    const serverCount = Number(card.qcProofCount) || (Array.isArray(card.qcProofImages) ? card.qcProofImages.length : 0);
    if (serverCount > 0) return serverCount;
    const cardKey = getCardKey(card);
    return getLocalQCImages(cardKey).length;
  };

  const handleAddPaperUsage = async () => {
    if (!paperUsageModalCard || !paperUsageInput) return;
    const cardKey = getCardKey(paperUsageModalCard);
    const qty = parseInt(paperUsageInput, 10);
    if (isNaN(qty) || qty <= 0) return;

    const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{"name": "Admin"}');

    // Validate: qty cannot exceed remaining units
    const totalUnits = getPaperTotalUnits(paperUsageModalCard);
    const existingData = [...getCardPaperUsage(paperUsageModalCard)];
    const usedSoFar = existingData.reduce((acc, r) => acc + (Number(r.qty) || 0), 0);
    const remaining = Math.max(0, totalUnits - usedSoFar);

    if (totalUnits > 0 && qty > remaining) {
      alert(`Only ${remaining.toLocaleString()} units remaining. Cannot add ${qty.toLocaleString()} units.`);
      return;
    }

    const paperName = (paperUsageModalCard.paper || '').trim();
    const isCustomPaper = !paperName || paperName.toLowerCase() === 'custom' || paperName.toLowerCase() === 'none';

    if (!isCustomPaper) {
      try {
        const response = await fetch(`${API_BASE_URL}/api/paper-stock/usage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jobCardId: paperUsageModalCard._id || undefined,
            jobNumber: paperUsageModalCard.jobNumber,
            paperName: paperUsageModalCard.paper,
            paperSource: paperUsageModalCard.paperSource || 'Company paper',
            quantity: qty,
            userName: currentUser.name
          })
        });

        if (!response.ok) {
          const data = await response.json();
          alert(data.error || 'Failed to update paper stock.');
          return;
        }
      } catch (err) {
        console.error(err);
        alert('Network error connecting to paper stock.');
        return;
      }
    }

    const newEntry = {
      qty,
      userName: currentUser.name,
      timestamp: new Date().toISOString()
    };
    const updatedLog = [...existingData, newEntry];
    try {
      localStorage.setItem(`krishnaJobPaperUsage_${cardKey}`, JSON.stringify(updatedLog));
    } catch { /* ignore storage quota errors */ }
    setPaperUsageInput('');

    // Persist to MongoDB so all Admin & Staff devices see Paper Done
    let finalLog = updatedLog;
    if (!paperUsageModalCard.localOnly) {
      try {
        const res = await fetch(`${API_BASE_URL}/api/jobcard/${cardKey}/paper-usage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ qty, userName: currentUser.name })
        });
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.paperUsageLog)) {
            finalLog = data.paperUsageLog;
          }
        }
      } catch (err) {
        console.warn('Could not sync paper usage to server:', err);
      }
    }

    setJobCards(prev =>
      prev.map(c => (getCardKey(c) === cardKey ? { ...c, paperUsageLog: finalLog } : c))
    );

    const newUsedSoFar = usedSoFar + qty;
    const newRemaining = Math.max(0, totalUnits - newUsedSoFar);

    if (totalUnits > 0 && newRemaining === 0) {
      setPaperUsageModalCard(null); // Auto close only when 0 units remaining
    } else {
      setPaperUsageModalCard(prev => (prev ? { ...prev, paperUsageLog: finalLog } : null));
    }
  };



  const loadData = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/jobcard?light=1`);
      const data = response.ok ? await response.json() : [];
      const mergedData = mergeWithLocalJobCards(data);
      syncPlateUsageFromCards(mergedData);

      // Sort job cards by numerical job number descending
      mergedData.sort((a, b) => {
        const numA = parseInt((a.jobNumber || '').replace(/[^0-9]/g, '') || '0', 10);
        const numB = parseInt((b.jobNumber || '').replace(/[^0-9]/g, '') || '0', 10);
        return numB - numA;
      });

      setJobCards(mergedData);

      // ── Sync workflowProgress from server (workflowStep field) ──
      // Server is the single source of truth for all server cards so every user
      // (admin & staff) sees the exact same Pending / Processing / Completed counts.
      const localProgress = readWorkflowProgress();
      const serverKeys = new Set(data.map(card => card._id || card.jobNumber).filter(Boolean));
      const merged = {};
      // Keep localProgress ONLY for offline/local-only cards not on server
      Object.keys(localProgress).forEach(k => {
        if (!serverKeys.has(k)) {
          merged[k] = localProgress[k];
        }
      });
      // For all server cards, strictly trust server's workflowStep (0 = pending, 1-3 = processing, 4 = completed)
      mergedData.forEach(card => {
        const key = card._id || card.jobNumber;
        if (key && serverKeys.has(key)) {
          const step = Number(card.workflowStep) || 0;
          if (step > 0) {
            merged[key] = step;
          }
        }
      });
      setWorkflowProgress(merged);
      localStorage.setItem('krishnaJobWorkflowProgress', JSON.stringify(merged));

      // Auto-scroll to last edited job card if present
      const lastEditedId = sessionStorage.getItem('lastEditedJobCardId');
      const savedScrollY = sessionStorage.getItem('lastJobCardScrollY');
      if (lastEditedId) {
        setHighlightedCardId(lastEditedId);
        setTimeout(() => {
          const el = document.getElementById(`jobcard-row-${lastEditedId}`);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          } else if (savedScrollY) {
            window.scrollTo({ top: parseInt(savedScrollY, 10), behavior: 'smooth' });
          }
          // Keep highlight visible for 8 seconds, then fade out
          setTimeout(() => {
            setHighlightedCardId(null);
            sessionStorage.removeItem('lastEditedJobCardId');
            sessionStorage.removeItem('lastJobCardScrollY');
          }, 8000);
        }, 150);
      } else if (savedScrollY) {
        setTimeout(() => {
          window.scrollTo({ top: parseInt(savedScrollY, 10), behavior: 'smooth' });
          sessionStorage.removeItem('lastJobCardScrollY');
        }, 150);
      }
    } catch (error) {
      console.error("Error loading job cards:", error);
      setJobCards(mergeWithLocalJobCards([]));
    }
  }, []);

  const lastFetchTimeRef = useRef(0);

  useEffect(() => {
    migrateLocalJobNumbers(); // rename any existing LOCAL-XXXXXX cards to JOBKP-XXXX
    lastFetchTimeRef.current = Date.now();
    const timer = setTimeout(() => {
      loadData();
    }, 0);

    // Close filter dropdown on click outside
    const handleClickOutside = (event) => {
      if (filterRef.current && !filterRef.current.contains(event.target)) {
        setIsFilterOpen(false);
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastFetchTimeRef.current > 15000) {
        lastFetchTimeRef.current = Date.now();
        loadData();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [loadData]);

  const refreshData = () => {
    lastFetchTimeRef.current = Date.now();
    setWorkflowProgress(readWorkflowProgress());
    loadData();
  };

  const handleImageUpload = async (e, card) => {
    const files = Array.from(e.target.files || []);
    e.target.value = ''; // Allow re-selecting same file
    if (!files.length || !card) return;

    const cardKey = getCardKey(card);
    const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{"name": "Admin"}');
    setUploadingQCKey(cardKey);

    try {
      const compressedList = await Promise.all(
        files.map(async (file) => ({
          name: file.name || 'Challan Proof',
          dataUrl: await compressImageToDataUrl(file),
        }))
      );

      if (!card.localOnly) {
        const res = await fetch(`${API_BASE_URL}/api/jobcard/${cardKey}/qc-images`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            images: compressedList,
            userName: currentUser.name || 'Admin',
          }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          alert(err.error || 'Challan proof image upload failed. Please try again.');
          return;
        }

        const data = await res.json();
        const newCount = data.qcProofCount ?? compressedList.length;
        setJobCards(prev =>
          prev.map(c => (getCardKey(c) === cardKey ? { ...c, qcProofCount: newCount } : c))
        );
        if (qcModalCard && getCardKey(qcModalCard) === cardKey && Array.isArray(data.qcProofImages)) {
          setQcModalImages(data.qcProofImages);
        }
        return;
      }

      // Offline / local-only card fallback
      const existing = getLocalQCImages(cardKey).map(i => i.dataUrl);
      compressedList.forEach(item => existing.push(item.dataUrl));
      try {
        localStorage.setItem(`krishnaJobQCImage_${cardKey}`, JSON.stringify(existing));
      } catch {
        alert('Browser local storage is full. Please upload smaller images.');
        return;
      }
      setJobCards(prev => [...prev]);
    } catch (err) {
      console.error('Challan proof upload error:', err);
      alert('Error uploading challan proof image. Please check connection and try again.');
    } finally {
      setUploadingQCKey(null);
    }
  };

  const handleViewImage = async (card) => {
    if (!card) return;
    const cardKey = getCardKey(card);
    setQcModalCard(card);
    setQcModalImages([]);
    setQcModalLoading(true);

    try {
      let serverImages = [];
      if (!card.localOnly) {
        const res = await fetch(`${API_BASE_URL}/api/jobcard/${cardKey}/qc-images`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.qcProofImages)) {
            serverImages = data.qcProofImages;
          }
        }
      }
      const localImages = getLocalQCImages(cardKey);
      // Show server images (shared across all users); include legacy local images if server has none
      setQcModalImages(serverImages.length > 0 ? serverImages : localImages);
    } catch (err) {
      console.error('Error loading challan proof images:', err);
      setQcModalImages(getLocalQCImages(cardKey));
    } finally {
      setQcModalLoading(false);
    }
  };

  const handleDeleteQCImage = async (card, imgIndex, isLocalOnly) => {
    if (!card) return;
    if (!window.confirm('Delete this challan proof image?')) return;
    const cardKey = getCardKey(card);

    if (isLocalOnly) {
      const localList = getLocalQCImages(cardKey).map(i => i.dataUrl);
      localList.splice(imgIndex, 1);
      if (localList.length > 0) {
        localStorage.setItem(`krishnaJobQCImage_${cardKey}`, JSON.stringify(localList));
      } else {
        localStorage.removeItem(`krishnaJobQCImage_${cardKey}`);
      }
      setQcModalImages(getLocalQCImages(cardKey));
      setJobCards(prev => [...prev]);
      return;
    }

    try {
      const res = await fetch(`${API_BASE_URL}/api/jobcard/${cardKey}/qc-images/${imgIndex}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        alert('Could not delete image.');
        return;
      }
      const data = await res.json();
      setQcModalImages(Array.isArray(data.qcProofImages) ? data.qcProofImages : []);
      setJobCards(prev =>
        prev.map(c => (getCardKey(c) === cardKey ? { ...c, qcProofCount: data.qcProofCount || 0 } : c))
      );
    } catch (err) {
      console.error('Delete QC image error:', err);
      alert('Network error while deleting image.');
    }
  };

  const promptStepClick = (cardKey, stepNo) => {
    const current = workflowProgress[cardKey] || 0;
    const isTryingToMarkDone = current < stepNo;
    const card = jobCards.find(c => getCardKey(c) === cardKey);

    // Step 3 (Binding & Finish) requires Paper Status to be complete (shared from DB or local)
    if (stepNo === 3 && isTryingToMarkDone) {
      const totalUnits = getPaperTotalUnits(card);
      const data = getCardPaperUsage(card);
      const usedUnits = data.reduce((acc, curr) => acc + (Number(curr.qty) || 0), 0);
      const isPaperComplete = totalUnits > 0 && usedUnits >= totalUnits;

      if (!isPaperComplete) {
        setPaperBlockAlert(true);
        return;
      }
    }

    // Step 4 (QC & Delivery) requires at least one Challan Proof image uploaded (shared from DB or local)
    if (stepNo === 4 && isTryingToMarkDone) {
      const imgCount = getCardQCImageCount(card);
      if (imgCount <= 0) {
        setImageBlockAlert(true);
        return;
      }
    }
    setStepConfirm({ cardKey, stepNo });
  };

  const executeStepClick = () => {
    if (!stepConfirm) return;
    const { cardKey, stepNo } = stepConfirm;

    const current = workflowProgress[cardKey] || 0;
    const newVal = current === stepNo ? stepNo - 1 : stepNo;
    const newProgress = { ...workflowProgress };
    if (newVal > 0) {
      newProgress[cardKey] = newVal;
    } else {
      delete newProgress[cardKey];
    }

    setWorkflowProgress(newProgress);
    localStorage.setItem('krishnaJobWorkflowProgress', JSON.stringify(newProgress));

    // Also log to history
    const action = newVal > current ? 'Completed' : 'Reverted';
    const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{"name": "Admin"}');
    const history = JSON.parse(localStorage.getItem('krishnaJobWorkflowHistory') || '{}');
    if (!history[cardKey]) history[cardKey] = [];

    history[cardKey].push({
      stepNo,
      action,
      timestamp: new Date().toISOString(),
      user: currentUser.name
    });
    localStorage.setItem('krishnaJobWorkflowHistory', JSON.stringify(history));

    // ── Auto-update job card status based on workflow step ──
    const autoStatus = newVal >= 4 ? 'completed' : (newVal > 0 ? 'in-progress' : 'pending');

    // Update local state immediately
    setJobCards(prevCards =>
      prevCards.map(c => {
        const key = c._id || c.jobNumber;
        if (key === cardKey) return { ...c, status: autoStatus, workflowStep: newVal };
        return c;
      })
    );

    // Persist to localJobCards (for local-only cards)
    updateLocalJobCardField(cardKey, { status: autoStatus, workflowStep: newVal });

    // ── Save workflowStep to server so ALL users see the same progress ──
    fetch(`${API_BASE_URL}/api/jobcard/${cardKey}/workflow-step`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ step: newVal, userName: currentUser.name }),
    }).catch(() => { /* server unavailable – local already updated */ });

    setStepConfirm(null);
  };

  const cancelStepClick = () => {
    setStepConfirm(null);
  };

  const getBindingText = (card) => {
    if (card.finishingBinding) {
      return [card.finishingBinding];
    }
    const bindings = [
      { key: 'bindingCenterPin', label: 'Center Pin' },
      { key: 'bindingSilai', label: 'Silai' },
      { key: 'bindingSidePin', label: 'Side Pin' },
      { key: 'bindingFolding', label: 'Folding' },
      { key: 'bindingPerforation', label: 'Perforation' },
      { key: 'bindingNumbring', label: 'Numbring' },
      { key: 'bindingRegister', label: 'Register' },
      { key: 'bindingGlue', label: 'Glue Binding' },
      { key: 'bindingKachhi', label: 'Kechhi Binding' },
      { key: 'bindingPukki', label: 'Pukki Binding' }
    ].filter(b => card[b.key]).map(b => b.label);
    return bindings.length > 0 ? bindings : null;
  };

  const formatShortDate = (value) =>
    new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: '2-digit' });

  const formatShortDateTime = (value) => {
    const d = new Date(value);
    return {
      date: d.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: '2-digit' }),
      time: d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
    };
  };

  const exportToCSV = () => {
    const visibleData = jobCards.map(card => {
      const exportRow = {};
      if (columnVisibility.partyName) exportRow['Party Name'] = card.partyName;
      if (columnVisibility.jobNumber) exportRow['Job Number'] = card.jobNumber;
      if (columnVisibility.jobDate) exportRow['Job Date'] = new Date(card.jobDate).toLocaleDateString();
      if (columnVisibility.jobQty) exportRow['Job Qty'] = card.jobQty || 0;
      if (columnVisibility.pageSize) exportRow['Page Size'] = card.pageSize || '-';
      if (columnVisibility.pageCount) exportRow['Page Count'] = card.pageCount || '-';
      if (columnVisibility.printingType) exportRow['Color'] = card.printingType || '-';
      if (columnVisibility.paper) exportRow['Paper'] = card.paper || '-';
      if (columnVisibility.paperGSM) exportRow['Paper GSM'] = card.paperGSM || '-';
      if (columnVisibility.lamination) exportRow['Lamination'] = card.lamination || '-';
      if (columnVisibility.binding) exportRow['Binding'] = (getBindingText(card) || []).join(' • ');
      if (columnVisibility.createdAt) exportRow['Created At'] = new Date(card.createdAt).toLocaleString();
      return exportRow;
    });

    if (visibleData.length === 0) return;

    const headers = Object.keys(visibleData[0]);
    const csvContent = [
      headers.join(','),
      ...visibleData.map(row => headers.map(header => `"${row[header] || ''}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `job_card_listing_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const toggleColumn = (col) => {
    setColumnVisibility(prev => ({ ...prev, [col]: !prev[col] }));
  };

  const getCardStatus = useCallback((card) => {
    const cardKey = getCardKey(card);
    const doneSteps = workflowProgress[cardKey] ?? 0;
    // Done status ONLY when Step 4 (QC & Delivery) is explicitly marked done (doneSteps >= 4)
    if (doneSteps >= 4) {
      return 'completed';
    }
    // In Process ONLY when at least Step 1 is explicitly marked done (process started)
    if (doneSteps > 0) {
      return 'processing';
    }
    return 'pending';
  }, [workflowProgress]);

  const statusCounts = useMemo(() => {
    let completed = 0;
    let processing = 0;
    let pending = 0;
    jobCards.forEach(card => {
      const status = getCardStatus(card);
      if (status === 'completed') {
        completed++;
      } else if (status === 'processing') {
        processing++;
      } else {
        pending++;
      }
    });
    return { all: jobCards.length, pending, processing, completed };
  }, [jobCards, getCardStatus]);

  const deferredSearchTerm = useDeferredValue(searchTerm);

  const filteredCards = useMemo(() => {
    const term = (deferredSearchTerm || '').trim().toLowerCase();
    const words = term ? term.split(/\s+/).filter(Boolean) : [];
    return jobCards.filter(card => {
      if (statusFilter !== 'all') {
        const cardStatus = getCardStatus(card);
        if (cardStatus !== statusFilter) return false;
      }

      if (!words.length) return true;
      const hayStack = [
        card.partyName || '',
        card.jobName || '',
        card.jobNumber || '',
        card.paper || '',
        card.paperGSM || '',
        card.pageSize || '',
        card.coverPaperDetails || ''
      ].join(' ').toLowerCase();

      return words.every(word => hayStack.includes(word));
    });
  }, [jobCards, getCardStatus, statusFilter, deferredSearchTerm]);

  const canPrintJobCard = hasPermission('jobCard', 'print');
  const canEditJobCard = hasPermission('jobCard', 'edit');
  const canDeleteJobCard = hasPermission('jobCard', 'delete');

  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [cardToDelete, setCardToDelete] = useState(null);

  const handleDelete = (id) => {
    setCardToDelete(id);
    setIsDeleteModalOpen(true);
  };

  const confirmDelete = async () => {
    if (cardToDelete) {
      const card = jobCards.find((item) => item._id === cardToDelete || item.jobNumber === cardToDelete);
      const deleteTarget = card?._id || card?.jobNumber || cardToDelete;

      try {
        const response = await fetch(`${API_BASE_URL}/api/jobcard/${deleteTarget}`, {
          method: "DELETE"
        });
        if (response.ok) {
          if (card?.localOnly) {
            deleteLocalJobCard(cardToDelete);
          }
          setJobCards(jobCards.filter(item => item._id !== cardToDelete && item.jobNumber !== cardToDelete));
          setIsDeleteModalOpen(false);
          setCardToDelete(null);
          return;
        }
      } catch (error) {
        console.error("Error deleting job card on server:", error);
      }

      if (card?.localOnly) {
        deleteLocalJobCard(cardToDelete);
        try {
          const payload = { ...card, isDeleted: true, deletedAt: new Date() };
          delete payload._id;
          await fetch(`${API_BASE_URL}/api/jobcard`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
        } catch (e) {
          console.error("Failed to sync soft delete to server:", e);
        }
        setJobCards(jobCards.filter((item) => item._id !== cardToDelete));
        setIsDeleteModalOpen(false);
        setCardToDelete(null);
      }
    }
  };

  const [selectedCard, setSelectedCard] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const openPreview = (card) => {
    setSelectedCard(card);
    setIsModalOpen(true);

    // Fetch attachments asynchronously so the preview is fast
    fetch(`${API_BASE_URL}/api/jobcard/${card._id}/attachments`)
      .then(r => r.json())
      .then(data => {
        setSelectedCard(prev => {
          if (!prev || prev._id !== card._id) return prev;
          return {
            ...prev,
            jobAttachments: data.jobAttachments,
            jobAttachment: data.jobAttachment
          };
        });
      })
      .catch(console.error);
  };

  const handleEditClick = (card) => {
    sessionStorage.setItem('lastEditedJobCardId', card._id || card.jobNumber);
    sessionStorage.setItem('lastJobCardScrollY', window.scrollY.toString());
    navigate('/job-card', { state: { editData: card, needsAttachments: true } });
  };

  const closePreview = () => {
    setIsModalOpen(false);
    setSelectedCard(null);
  };

  const handlePrint = () => {
    window.scrollTo(0, 0);
    const container = document.querySelector('.a4-page-container');
    if (container) container.scrollTop = 0;
    const partyPrefix = (selectedCard?.partyName || 'Party').trim().replace(/[/\\?%*:|"<>]/g, '-');
    printElement('printable-inner', { docTitle: `${partyPrefix}_JobCard_${selectedCard?.jobNumber || 'print'}` });
  };

  return (
    <div className="w-full px-0 mt-8 pb-12 max-w-full">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-8 no-print">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 group flex items-center gap-3">
            <div className="bg-blue-600 w-1.5 h-6 rounded-full" />
            Job Card Listings
          </h1>
          <p className="text-gray-500 mt-1 font-medium text-sm sm:text-base italic">Manage and view all your job cards</p>
        </div>
        {hasPermission('jobCard', 'create') && (
          <button
            onClick={() => navigate('/job-card')}
            className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-xl font-bold transition-all shadow-xl shadow-blue-100 hover:scale-[1.02] active:scale-95 flex items-center justify-center gap-2"
          >
            <PlusSquare size={20} />
            Add New Job Card
          </button>
        )}
      </div>

      {/* Toolbar */}
      <div className="bg-white p-4 rounded-t-2xl border-x border-t border-gray-100 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 no-print">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full sm:w-auto">
          {/* Status Tabs: All, Pending, Processing, Completed */}
          <div className="inline-flex p-1 bg-gray-100/90 rounded-xl border border-gray-200/70 shadow-inner self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${statusFilter === 'all'
                  ? 'bg-white text-gray-900 shadow-sm'
                  : 'text-gray-600 hover:text-gray-900 hover:bg-white/50'
                }`}
            >
              <span>All</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${statusFilter === 'all' ? 'bg-gray-200 text-gray-800' : 'bg-gray-200/70 text-gray-600'}`}>
                {statusCounts.all}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('pending')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${statusFilter === 'pending'
                  ? 'bg-amber-500 text-white shadow-sm'
                  : 'text-amber-700 hover:bg-white/50'
                }`}
            >
              <Clock size={12} />
              <span>Pending</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${statusFilter === 'pending' ? 'bg-amber-600 text-white' : 'bg-amber-100 text-amber-800'}`}>
                {statusCounts.pending}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('processing')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${statusFilter === 'processing'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-blue-700 hover:bg-white/50'
                }`}
            >
              <PlayCircle size={12} />
              <span>Processing</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${statusFilter === 'processing' ? 'bg-blue-700 text-white' : 'bg-blue-100 text-blue-800'}`}>
                {statusCounts.processing}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('completed')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${statusFilter === 'completed'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-emerald-700 hover:bg-white/50'
                }`}
            >
              <CheckCircle2 size={12} />
              <span>Completed</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${statusFilter === 'completed' ? 'bg-emerald-700 text-white' : 'bg-emerald-100 text-emerald-800'}`}>
                {statusCounts.completed}
              </span>
            </button>
          </div>

          <div className="relative w-full sm:w-60 md:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
            <input
              type="text"
              placeholder="Search keyword..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-4 py-1.5 bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-xs sm:text-sm transition-all"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          <button
            onClick={refreshData}
            className="p-2.5 text-gray-600 hover:bg-gray-100 rounded-xl transition-all border border-gray-200 group shrink-0"
            title="Refresh Data"
          >
            <RefreshCw size={18} className="group-active:rotate-180 transition-transform duration-500" />
          </button>
          <button
            onClick={exportToCSV}
            className="p-2.5 text-gray-600 hover:bg-gray-100 rounded-xl transition-all border border-gray-200 flex items-center gap-2 text-sm font-semibold shrink-0"
            title="Export CSV"
          >
            <Download size={18} /> <span className="hidden xs:inline">Export</span>
          </button>

          <div className="relative" ref={filterRef}>
            <button
              onClick={() => setIsFilterOpen(!isFilterOpen)}
              className={`p-2.5 rounded-xl transition-all border flex items-center gap-2 text-sm font-semibold ${isFilterOpen ? 'bg-blue-50 border-blue-200 text-blue-600' : 'text-gray-600 border-gray-200 hover:bg-gray-100'}`}
            >
              <Filter size={18} /> <span className="hidden xs:inline">Filter</span>
            </button>

            {isFilterOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-white rounded-2xl shadow-2xl border border-gray-100 z-50 p-4 animate-in fade-in zoom-in-95 duration-200">
                <h3 className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3 px-1">Column Display</h3>
                <div className="space-y-1 max-h-64 overflow-y-auto pr-1 scrollbar-thin scrollbar-thumb-gray-200 scrollbar-track-transparent">
                  {[
                    { id: 'partyName', label: 'Party Name' },
                    { id: 'jobNumber', label: 'Job Number' },
                    { id: 'jobDate', label: 'Job Date' },
                    { id: 'jobName', label: 'Item Name' },
                    { id: 'pageSize', label: 'Item Size' },
                    { id: 'pageCount', label: 'Page Count' },
                    { id: 'printingType', label: 'Color' },
                    { id: 'paper', label: 'Paper' },
                    { id: 'paperGSM', label: 'Cover GSM' },
                    { id: 'innerPaperGSM', label: 'Inner GSM' },
                    { id: 'lamination', label: 'Lamination' },
                    { id: 'binding', label: 'Binding' },
                    { id: 'createdAt', label: 'Created At' },
                    { id: 'createdBy', label: 'Created By' }
                  ].map((col) => (
                    <label key={col.id} className="flex items-center justify-between p-2 hover:bg-gray-50 rounded-lg cursor-pointer transition-colors group">
                      <span className="text-sm font-medium text-gray-700">{col.label}</span>
                      <div
                        onClick={(e) => { e.preventDefault(); toggleColumn(col.id); }}
                        className={`w-5 h-5 rounded-md border flex items-center justify-center transition-all ${columnVisibility[col.id] ? 'bg-blue-600 border-blue-600' : 'border-gray-300 bg-white group-hover:border-blue-400'}`}
                      >
                        {columnVisibility[col.id] && <Check size={12} className="text-white" strokeWidth={4} />}
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden no-print max-w-full">
        <div className="w-full overflow-x-auto job-card-list-table-wrap">
          <table className="w-full table-fixed text-xs text-left min-w-180">
            <colgroup>
              <col style={{ width: '28px' }} />
              {columnVisibility.partyName && <col style={{ width: '13%' }} />}
              {columnVisibility.jobNumber && <col style={{ width: '9%' }} />}
              {columnVisibility.jobDate && <col style={{ width: '7%' }} />}
              {columnVisibility.jobName && <col style={{ width: '14%' }} />}
              {columnVisibility.pageSize && <col style={{ width: '7%' }} />}
              {columnVisibility.pageCount && <col style={{ width: '5%' }} />}
              {columnVisibility.printingType && <col style={{ width: '7%' }} />}
              {columnVisibility.paper && <col style={{ width: '7%' }} />}
              {columnVisibility.paperGSM && <col style={{ width: '5%' }} />}
              {columnVisibility.innerPaperGSM && <col style={{ width: '5%' }} />}
              {columnVisibility.lamination && <col style={{ width: '7%' }} />}
              {columnVisibility.binding && <col style={{ width: '8%' }} />}
              {columnVisibility.createdAt && <col style={{ width: '9%' }} />}
              {columnVisibility.createdBy && <col style={{ width: '8%' }} />}
              <col style={{ width: '56px' }} />
            </colgroup>
            <thead>
              <tr className="bg-gray-50 text-gray-500 font-semibold border-b border-gray-100 uppercase tracking-wide text-[10px]">
                <th className="py-2 px-0.5 text-center normal-case tracking-normal">#</th>
                {columnVisibility.partyName && <th className="py-2 px-1.5 wrap-break-word whitespace-normal leading-tight">Party Name</th>}
                {columnVisibility.jobNumber && <th className="py-2 px-1.5 whitespace-normal leading-tight">Job No.</th>}
                {columnVisibility.jobDate && <th className="py-2 px-1.5 leading-tight">Date</th>}
                {columnVisibility.jobName && <th className="py-2 px-1.5 wrap-break-word whitespace-normal leading-tight">Item Name</th>}
                {columnVisibility.pageSize && <th className="py-2 px-1.5 wrap-break-word whitespace-normal leading-tight">Size</th>}
                {columnVisibility.pageCount && <th className="py-2 px-1.5 leading-tight">Pages</th>}
                {columnVisibility.printingType && <th className="py-2 px-1.5 wrap-break-word whitespace-normal leading-tight">Color</th>}
                {columnVisibility.paper && <th className="py-2 px-1.5 wrap-break-word whitespace-normal leading-tight">Paper</th>}
                {columnVisibility.paperGSM && <th className="py-2 px-1.5 leading-tight">C.GSM</th>}
                {columnVisibility.innerPaperGSM && <th className="py-2 px-1.5 leading-tight">I.GSM</th>}
                {columnVisibility.lamination && <th className="py-2 px-1.5 wrap-break-word whitespace-normal leading-tight">Lam.</th>}
                {columnVisibility.binding && <th className="py-2 px-1.5 wrap-break-word whitespace-normal leading-tight">Binding</th>}
                {columnVisibility.createdAt && <th className="py-2 px-1.5 wrap-break-word whitespace-normal leading-tight">Created</th>}
                {columnVisibility.createdBy && <th className="py-2 px-1.5 wrap-break-word whitespace-normal leading-tight">By</th>}
                <th className="py-2 px-1 text-center leading-tight">Action</th>
              </tr>
            </thead>
            <tbody className="text-gray-700">
              {filteredCards.length === 0 ? (
                <tr>
                  <td colSpan="20" className="py-8 text-center text-gray-500 text-sm">
                    No job cards found.
                  </td>
                </tr>
              ) : (
                filteredCards.map((card, index) => {
                  const cardKey = getCardKey(card);
                  const doneSteps = workflowProgress[cardKey] || 0;
                  const isExpanded = !!expandedRows[cardKey];
                  const timeLeft = isExpanded ? getTimeLeft(card) : null;
                  const cardStatus = getCardStatus(card);
                  const isCompleted = cardStatus === 'completed';
                  const isProcessing = cardStatus === 'processing';
                  const createdDT = columnVisibility.createdAt ? formatShortDateTime(card.createdAt) : null;

                  const isLastEdited = highlightedCardId && (
                    (card._id && highlightedCardId === card._id) ||
                    (card.jobNumber && highlightedCardId === card.jobNumber)
                  );

                  // Distinct green styling if completed, blue accent if processing, or highlighted blue row
                  const rowBg = isLastEdited
                    ? 'bg-blue-100/90 text-blue-950 font-medium border-y-2 border-y-blue-500 border-l-4 border-l-blue-600 shadow-sm'
                    : isCompleted
                      ? 'bg-emerald-50/90 text-emerald-950 font-medium border-l-4 border-l-emerald-500'
                      : isProcessing
                        ? 'bg-blue-50/50 text-gray-900 border-l-4 border-l-blue-500'
                        : (index % 2 === 0 ? 'bg-white border-l-4 border-l-transparent' : 'bg-gray-50/40 border-l-4 border-l-transparent');

                  const rowHoverBg = isLastEdited
                    ? 'hover:bg-blue-200/80'
                    : isCompleted
                      ? 'hover:bg-emerald-100/90'
                      : isProcessing
                        ? 'hover:bg-blue-100/60'
                        : (index % 2 === 0 ? 'hover:bg-gray-50' : 'hover:bg-gray-100/70');

                  return (
                    <React.Fragment key={cardKey || index}>
                      <tr
                        id={`jobcard-row-${card._id || card.jobNumber}`}
                        className={`border-b border-gray-100 transition-colors duration-150 ${rowBg} ${rowHoverBg}`}
                      >
                        <td className="py-2 px-0.5 text-gray-500 align-top text-center text-[11px]">
                          <span>{index + 1}</span>
                        </td>
                        {columnVisibility.partyName && (
                          <td className="py-2 px-1.5 font-medium text-gray-900 align-top wrap-break-word whitespace-normal leading-snug">
                            <div className="flex items-center gap-1.5">
                              <span>{card.partyName}</span>
                              {isCompleted && (
                                <span className="bg-emerald-100 text-emerald-800 border border-emerald-300 text-[9px] font-black uppercase px-1 py-0.2 rounded shrink-0">
                                  Done
                                </span>
                              )}
                              {isProcessing && (
                                <span className="bg-blue-100 text-blue-800 border border-blue-300 text-[9px] font-black uppercase px-1 py-0.2 rounded shrink-0">
                                  In Process
                                </span>
                              )}
                            </div>
                          </td>
                        )}
                        {columnVisibility.jobNumber && (
                          <td className="py-2 px-1.5 align-top wrap-break-word whitespace-normal leading-snug">
                            <span className="bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded text-[10px] font-semibold inline-block break-all">
                              {card.jobNumber}
                            </span>
                          </td>
                        )}
                        {columnVisibility.jobDate && (
                          <td className="py-2 px-1.5 text-gray-500 align-top whitespace-normal leading-snug">
                            {formatShortDate(card.jobDate)}
                          </td>
                        )}
                        {columnVisibility.jobName && (
                          <td className="py-2 px-1.5 text-gray-900 align-top wrap-break-word whitespace-normal leading-snug">{card.jobName || '-'}</td>
                        )}
                        {columnVisibility.pageSize && (
                          <td className="py-2 px-1.5 text-gray-700 align-top wrap-break-word whitespace-normal leading-snug">{card.pageSize || '-'}</td>
                        )}
                        {columnVisibility.pageCount && (
                          <td className="py-2 px-1.5 text-gray-700 align-top">{card.pageCount || '-'}</td>
                        )}
                        {columnVisibility.printingType && (
                          <td className="py-2 px-1.5 align-top wrap-break-word whitespace-normal leading-snug">
                            {card.printingType ? (
                              <span className="bg-purple-50 text-purple-700 px-1.5 py-0.5 rounded text-[10px] font-medium inline-block">{card.printingType}</span>
                            ) : '-'}
                          </td>
                        )}
                        {columnVisibility.paper && (
                          <td className="py-2 px-1.5 text-gray-700 align-top wrap-break-word whitespace-normal leading-snug">{card.paper || '-'}</td>
                        )}
                        {columnVisibility.paperGSM && <td className="py-2 px-1.5 text-gray-700 align-top">{card.paperGSM || '-'}</td>}
                        {columnVisibility.innerPaperGSM && <td className="py-2 px-1.5 text-gray-700 align-top">{card.innerPaperGSM || '-'}</td>}
                        {columnVisibility.lamination && (
                          <td className="py-2 px-1.5 align-top wrap-break-word whitespace-normal leading-snug">
                            {card.lamination ? (
                              <span className="bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded text-[10px] font-medium inline-block">{card.lamination}</span>
                            ) : <span className="text-gray-400">-</span>}
                          </td>
                        )}
                        {columnVisibility.binding && (
                          <td className="py-2 px-1.5 align-top wrap-break-word whitespace-normal leading-snug">
                            {(() => {
                              const chips = getBindingText(card);
                              return chips ? (
                                <div className="flex flex-wrap gap-0.5">
                                  {chips.map((b, i) => (
                                    <span key={i} className="bg-amber-50 text-amber-700 border border-amber-100 px-1 py-0.5 rounded text-[9px] font-semibold">{b}</span>
                                  ))}
                                </div>
                              ) : <span className="text-gray-400">-</span>;
                            })()}
                          </td>
                        )}
                        {columnVisibility.createdAt && createdDT && (
                          <td className="py-2 px-1.5 text-gray-500 align-top wrap-break-word whitespace-normal leading-tight">
                            <span className="block">{createdDT.date}</span>
                            <span className="block text-[10px] text-gray-400">{createdDT.time}</span>
                          </td>
                        )}
                        {columnVisibility.createdBy && (
                          <td className="py-2 px-1.5 align-top wrap-break-word whitespace-normal leading-snug">
                            <span className="bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded text-[10px] font-medium inline-block">
                              {card.createdBy || 'Admin'}
                            </span>
                          </td>
                        )}
                        <td className="py-2 px-0.5 align-top">
                          <div className="flex items-center justify-center gap-0.5">
                            <button
                              onClick={() => setExpandedRows(prev => ({ ...prev, [cardKey]: !prev[cardKey] }))}
                              className="text-amber-500 hover:text-amber-700 hover:bg-amber-50 p-0.5 rounded transition-colors focus:outline-none"
                              title="Toggle Workflow Timeline"
                            >
                              {isExpanded ? <EyeOff size={13} /> : <Eye size={13} />}
                            </button>
                            {canPrintJobCard && (
                              <button
                                onClick={() => openPreview(card)}
                                className="text-blue-500 hover:text-blue-700 hover:bg-blue-50 p-1 rounded transition-colors focus:outline-none"
                                title="Print Preview"
                              >
                                <Printer size={15} />
                              </button>
                            )}
                            {canEditJobCard && (
                              <button
                                onClick={() => handleEditClick(card)}
                                className="text-teal-500 hover:text-teal-700 hover:bg-teal-50 p-0.5 rounded transition-colors focus:outline-none"
                                title="Edit"
                              >
                                <Pencil size={13} />
                              </button>
                            )}
                            {canDeleteJobCard && (
                              <button
                                onClick={() => handleDelete(card._id)}
                                className="text-red-500 hover:text-red-700 hover:bg-red-50 p-0.5 rounded transition-colors focus:outline-none"
                                title="Delete"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className={`border-b border-gray-100 ${rowBg}`}>
                          <td colSpan="20" className="p-0 border-0">
                            <div className="px-12 pb-4 pt-1 flex items-center gap-4">
                              <div className="flex-1 min-w-155">
                                <div className="relative grid grid-cols-4 gap-4">
                                  <div className="absolute left-[12%] right-[12%] top-4 h-px bg-gray-200" />

                                  {/* New Icon between Step 2 (Printing) and Step 3 (Binding) */}
                                  <div className="absolute left-[50%] top-4 -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center">
                                    <div className="bg-white rounded-full p-1 border border-gray-200 shadow-sm flex items-center gap-1">
                                      <button
                                        onClick={() => setPaperUsageModalCard(card)}
                                        className="p-1 hover:bg-gray-100 rounded-full transition-colors text-blue-500 hover:text-blue-700 relative"
                                        title="Paper Usage Status"
                                      >
                                        <Settings size={14} />
                                      </button>
                                    </div>
                                    {(() => {
                                      const totalUnits = getPaperTotalUnits(card);
                                      const data = getCardPaperUsage(card);
                                      const usedUnits = data.reduce((acc, curr) => acc + (Number(curr.qty) || 0), 0);
                                      return totalUnits > 0 && usedUnits >= totalUnits;
                                    })() ? (
                                      <span
                                        onClick={() => setPaperUsageModalCard(card)}
                                        className="text-[8px] font-bold text-emerald-600 mt-1 uppercase tracking-wide bg-emerald-50 px-1 border border-emerald-200 rounded cursor-pointer"
                                      >
                                        Paper Done
                                      </span>
                                    ) : (
                                      <span className="text-[8px] font-bold text-gray-400 mt-1 uppercase tracking-wide bg-white px-1">Paper</span>
                                    )}
                                  </div>

                                  {/* Upload Image Button between Step 3 (Binding) and Step 4 (QC) */}
                                  <div className="absolute left-[75%] top-4 -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center">
                                    <div className="bg-white rounded-full p-1 border border-gray-200 shadow-sm flex items-center gap-1">
                                      <label
                                        className={`p-1 hover:bg-gray-100 rounded-full transition-colors ${uploadingQCKey === cardKey ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}`}
                                        title="Upload Challan Proof Image"
                                      >
                                        <input
                                          type="file"
                                          accept="image/*"
                                          multiple
                                          className="hidden"
                                          disabled={uploadingQCKey === cardKey}
                                          onChange={(e) => handleImageUpload(e, card)}
                                        />
                                        {uploadingQCKey === cardKey ? (
                                          <Loader2 size={14} className="text-blue-600 animate-spin" />
                                        ) : (
                                          <ImagePlus size={14} className="text-gray-500 hover:text-blue-600" />
                                        )}
                                      </label>
                                      {(() => {
                                        const count = getCardQCImageCount(card);
                                        if (count <= 0) return null;
                                        return (
                                          <button
                                            onClick={() => handleViewImage(card)}
                                            className="p-1 hover:bg-gray-100 rounded-full transition-colors text-emerald-600 hover:text-emerald-700 relative"
                                            title="View Challan Proof Images"
                                          >
                                            <ImageIcon size={14} />
                                            <span className="absolute -top-1.5 -right-1.5 bg-emerald-600 text-white text-[9px] font-bold rounded-full min-w-3.5 h-3.5 flex items-center justify-center px-0.5">
                                              {count}
                                            </span>
                                          </button>
                                        );
                                      })()}
                                    </div>
                                    {getCardQCImageCount(card) > 0 ? (
                                      <span
                                        onClick={() => handleViewImage(card)}
                                        className="text-[8px] font-bold text-emerald-600 mt-1 uppercase tracking-wide bg-emerald-50 px-1 border border-emerald-200 rounded cursor-pointer"
                                      >
                                        Proof Done
                                      </span>
                                    ) : (
                                      <span className="text-[8px] font-bold text-gray-400 mt-1 uppercase tracking-wide bg-white px-1">Challan Proof</span>
                                    )}
                                  </div>

                                  {(() => {
                                    const historyStr = localStorage.getItem('krishnaJobWorkflowHistory');
                                    let cardHistory = [];
                                    try {
                                      if (historyStr) cardHistory = JSON.parse(historyStr)[cardKey] || [];
                                    } catch (error) { console.error(error); }

                                    return WORKFLOW_STEPS.map((step, stepIndex) => {
                                      const stepNo = stepIndex + 1;
                                      const done = doneSteps >= stepNo;
                                      const active = doneSteps + 1 === stepNo;
                                      const current = doneSteps;

                                      let completedBy = null;
                                      if (done) {
                                        const lastCompletion = cardHistory.slice().reverse().find(h => h.stepNo === stepNo && h.action === 'Completed');
                                        if (lastCompletion && lastCompletion.user) {
                                          completedBy = lastCompletion.user;
                                        } else if (stepNo === doneSteps && card.workflowStepUpdatedBy) {
                                          completedBy = card.workflowStepUpdatedBy;
                                        }
                                      }

                                      return (
                                        <div key={step.title} className="relative z-10 text-center flex flex-col items-center">
                                          <div
                                            onClick={() => promptStepClick(cardKey, stepNo)}
                                            className={`mx-auto w-8 h-8 rounded-full border-4 flex items-center justify-center text-[11px] font-black shadow-sm cursor-pointer hover:scale-110 transition-transform ${done ? 'bg-emerald-500 border-emerald-100 text-white' : active ? 'bg-blue-600 border-blue-100 text-white' : 'bg-gray-100 border-white text-gray-500 hover:border-gray-200'
                                              }`}
                                            title={`Mark Step ${stepNo} as ${current === stepNo ? 'pending' : 'done'}`}
                                          >
                                            {done ? <Check size={14} strokeWidth={4} /> : stepNo}
                                          </div>
                                          <p className="mt-2 text-[11px] font-black text-gray-900">{step.title}</p>
                                          <p className="mt-0.5 text-[9px] text-gray-400">{step.desc}</p>
                                          {done && completedBy && (
                                            <span
                                              className="mt-1 inline-flex rounded-full px-2 py-0.5 text-[8px] font-black uppercase bg-blue-50 text-blue-700"
                                              title={`Completed by ${completedBy}`}
                                            >
                                              {completedBy}
                                            </span>
                                          )}
                                          <button
                                            onClick={() => promptStepClick(cardKey, stepNo)}
                                            className={`mt-1.5 px-2.5 py-0.5 rounded-full text-[9px] font-bold uppercase transition-colors flex items-center justify-center gap-1 border ${done ? 'bg-emerald-50 text-emerald-600 border-emerald-200 hover:bg-emerald-100' : active ? 'bg-blue-50 text-blue-600 border-blue-200 hover:bg-blue-100' : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100'
                                              }`}
                                          >
                                            {done ? 'Undo' : 'Mark Done'}
                                          </button>
                                        </div>
                                      );
                                    });
                                  })()}
                                </div>
                              </div>
                              {timeLeft && (
                                <div className={`w-24 rounded-xl border p-3 text-center shrink-0 ${timeLeft.overdue ? 'bg-red-50 border-red-100 text-red-600' : 'bg-rose-50 border-rose-100 text-rose-600'}`}>
                                  <p className="text-[9px] font-black uppercase">Time Left</p>
                                  <p className="text-2xl font-black leading-none mt-1">{timeLeft.days}</p>
                                  <p className="text-[10px] font-bold mt-0.5">days</p>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Print Preview Modal */}
      {isModalOpen && selectedCard && (
        <div className="print-modal-overlay fixed inset-0 z-100 flex items-stretch sm:items-center justify-center p-0 sm:p-4 overflow-y-auto print:static print:overflow-visible print:bg-white print:p-0 bg-black/60">
          <div className="print-modal-shell job-card-modal-shell bg-white border border-gray-300 w-full max-w-4xl sm:max-w-4xl relative h-dvh sm:h-auto max-h-dvh sm:max-h-[95vh] flex flex-col shadow-none print:max-h-none print:overflow-visible print:border-0 print:shadow-none print:h-auto">
            <div className="modal-header print-modal-header no-print p-3 sm:p-4 border-b bg-white">
              <div className="print-modal-title-row flex items-center justify-between gap-2">
                <h2 className="text-lg sm:text-xl font-bold text-gray-800">Job Card Preview</h2>
                <button
                  onClick={closePreview}
                  className="p-2 hover:bg-gray-200 rounded-full transition-colors shrink-0"
                  aria-label="Close preview"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <p className="print-preview-hint no-print px-3 py-2 text-[11px] font-semibold text-blue-700 bg-blue-50 border-b border-blue-100 sm:hidden">
              Swipe left/right to view the full job card before printing.
            </p>

            {/* Modal Body - Printable Content */}
            <div className="p-2 overflow-y-auto overflow-x-auto grow a4-page-container print:overflow-visible print:max-h-none print:h-auto print:p-0 print:grow-0" id="printable-content">
              <div
                id="printable-inner"
                className="bg-white w-full shadow-none tax-invoice-print-page"
              >
                <table className="tax-invoice job-card-print-table w-full border-collapse text-black" style={{ fontSize: '14px', fontFamily: 'Arial, Helvetica, sans-serif' }}>
                  <colgroup>
                    <col style={{ width: '8.33%' }} />
                    <col style={{ width: '8.33%' }} />
                    <col style={{ width: '8.33%' }} />
                    <col style={{ width: '8.33%' }} />
                    <col style={{ width: '8.33%' }} />
                    <col style={{ width: '8.33%' }} />
                    <col style={{ width: '8.33%' }} />
                    <col style={{ width: '8.33%' }} />
                    <col style={{ width: '8.33%' }} />
                    <col style={{ width: '8.33%' }} />
                    <col style={{ width: '8.33%' }} />
                    <col style={{ width: '8.33%' }} />
                  </colgroup>
                  <tbody>
                    <tr>
                      <td colSpan={12} className="tax-cell align-top p-0 job-card-top-header">
                        <div className="flex justify-between items-start gap-4 p-2">
                          <div className="job-card-company-header flex-1 min-w-0">
                            <CompanyBrandName className="text-left job-card-brand leading-none mb-1" large />
                            {SELLER.address ? (
                              <p className="tax-header-line text-left whitespace-pre-wrap leading-tight max-w-sm my-1">{SELLER.address}</p>
                            ) : (
                              <>
                                <p className="tax-header-line text-left">Office: {SELLER.office}</p>
                                <p className="tax-header-line text-left">Factory: {SELLER.factory}</p>
                              </>
                            )}
                            {(SELLER.tel || SELLER.email) && (
                              <p className="tax-header-line text-left">
                                {[SELLER.tel, SELLER.email].filter(Boolean).join(', ')}
                              </p>
                            )}
                            <p className="tax-header-line text-left">
                              <span className="tax-field-label">GSTIN :</span> {SELLER.gstin}
                              <span className="ml-4 tax-field-label">PAN :</span> {SELLER.pan}
                            </p>
                            <div className="border-t-2 border-gray-500 my-1.5 w-80 max-w-full" />
                            <p className="job-card-header-party-name text-left mt-1 text-black font-black uppercase" style={{ margin: '2px 0 0 0', lineHeight: 1.3 }}>
                              <span style={{ fontWeight: 900, color: '#000000', fontSize: '14px', textTransform: 'uppercase' }}>PARTY NAME : </span>
                              <span className="party-name-value" style={{ fontWeight: 900, color: '#000000', fontSize: '16px', textTransform: 'uppercase', letterSpacing: '0.02em' }}>
                                <b>{selectedCard.partyName || '-'}</b>
                              </span>
                            </p>
                          </div>
                          <div className="flex flex-col items-end justify-between h-full pt-1 shrink-0">
                            <div className="job-card-doc-badge bg-blue-600 text-white px-5 py-1 rounded-md text-[13px] font-black uppercase tracking-widest">
                              JOB CARD
                            </div>
                            <div className="mt-3 bg-white border border-gray-300 rounded px-2.5 py-1 text-right shadow-xs">
                              <span className="text-[10px] font-bold text-gray-700 mr-1.5 uppercase tracking-wider">Job Date:</span>
                              <span className="text-[12px] font-black text-black">{fmtTaxDate(selectedCard.jobDate)}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                    </tr>

                    <tr>
                      <td colSpan={12} className="tax-cell align-top p-0">
                        <div className="tax-blue job-card-section-title text-center py-1 px-2">Job Details</div>
                        <div className="job-card-section-body p-1.5">
                          <table className="w-full border-collapse" style={{ tableLayout: 'fixed' }}>
                            <colgroup>
                              <col style={{ width: '18%' }} />
                              <col style={{ width: '2%' }} />
                              <col style={{ width: '30%' }} />
                              <col style={{ width: '18%' }} />
                              <col style={{ width: '2%' }} />
                              <col style={{ width: '30%' }} />
                            </colgroup>
                            <tbody>
                              <tr>
                                <td className="align-top tax-field-label whitespace-nowrap p-0">Job Number</td>
                                <td className="align-top tax-field-colon text-center p-0">:</td>
                                <td className="align-top tax-field-value pr-2 p-0 font-bold">{selectedCard.jobNumber}</td>
                                <td className="align-top tax-field-label whitespace-nowrap pl-2 p-0">Item Size</td>
                                <td className="align-top tax-field-colon text-center p-0">:</td>
                                <td className="align-top tax-field-value p-0 font-bold">{selectedCard.pageSize || '-'}</td>
                              </tr>
                              <tr>
                                <td className="align-top tax-field-label whitespace-nowrap p-0">Item Name</td>
                                <td className="align-top tax-field-colon text-center p-0">:</td>
                                <td className="align-top tax-field-value pr-2 p-0 font-bold">{selectedCard.jobName || '-'}</td>
                                <td className="align-top tax-field-label whitespace-nowrap pl-2 p-0">Color Detail</td>
                                <td className="align-top tax-field-colon text-center p-0">:</td>
                                <td className="align-top tax-field-value p-0 font-bold">{selectedCard.printingType || '-'}</td>
                              </tr>
                              <tr>
                                <td className="align-top tax-field-label whitespace-nowrap p-0">Printing Qty</td>
                                <td className="align-top tax-field-colon text-center p-0">:</td>
                                <td colSpan={4} className="align-top tax-field-value p-0 font-bold">
                                  {formatPrintingQtyDisplay(selectedCard)}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </td>
                    </tr>

                    <tr>
                      <td colSpan={6} className="tax-cell align-top p-0">
                        <div className="tax-blue job-card-section-title text-center py-1 px-2">Computer Details</div>
                        <div className="job-card-section-body p-1.5">
                          <TaxFieldsTable rows={[
                            ['Compose', selectedCard.compose || 'No'],
                            ['Design', selectedCard.design || 'No'],
                            ['Digital Printout', selectedCard.digitalPrintout || 'No'],
                            ['Printout Remark', selectedCard.digitalPrintoutRemark || '-'],
                            ['Paper Source', selectedCard.paperSource || 'Company paper'],
                            ['Paper Type', selectedCard.paper || '-'],
                          ]} />
                        </div>
                      </td>
                      <td colSpan={6} className="tax-cell align-top p-0">
                        <div className="tax-blue job-card-section-title text-center py-1 px-2">Plate Details</div>
                        <div className="job-card-section-body p-1.5">
                          <TaxFieldsTable rows={[
                            ['Plate Type', selectedCard.plateType || 'New'],
                            ['Plate Size', (() => {
                              if (selectedCard.plateDetails) {
                                try {
                                  const details = JSON.parse(selectedCard.plateDetails);
                                  if (Array.isArray(details)) {
                                    return (
                                      <div className="flex flex-col gap-1">
                                        {details.map((d, idx) => (
                                          <span key={idx}>
                                            <span className="font-semibold">{d.size}</span>
                                            <span className="text-[10px] text-gray-500 ml-1">(Type: {d.type}, Set: {d.qty}, {d.color})</span>
                                          </span>
                                        ))}
                                      </div>
                                    );
                                  }
                                  const sizes = selectedCard.plateSize.split(',').map(s => s.trim()).filter(Boolean);
                                  return (
                                    <div className="flex flex-col gap-1">
                                      {sizes.map((size, idx) => {
                                        const d = details[size];
                                        if (!d) return <span key={`${size}-${idx}`}>{size}</span>;
                                        const typeStr = d.type ? `Type: ${d.type}, ` : '';
                                        return (
                                          <span key={`${size}-${idx}`}>
                                            <span className="font-semibold">{size}</span>
                                            <span className="text-[10px] text-gray-500 ml-1">({typeStr}Set: {d.qty}, {d.color})</span>
                                          </span>
                                        );
                                      })}
                                    </div>
                                  );
                                } catch (error) { console.error(error); }
                              }
                              return selectedCard.plateSize || '-';
                            })()],
                            ...(selectedCard.plateType === 'Old' || selectedCard.plateType === 'Both' || selectedCard.plateType === 'Old Plate'
                              ? [['Plate Used', selectedCard.plateUseCount || '-']]
                              : []),
                            ['Plate Qty', selectedCard.plateQty ?? 0],
                            ['Print Side', selectedCard.printSheet || 'Single Side'],
                          ]} />
                        </div>
                      </td>
                    </tr>

                    <tr>
                      <td colSpan={12} className="tax-cell align-top p-0">
                        <div className="tax-blue job-card-section-title text-center py-1 px-2">Paper &amp; Stock</div>
                        <div className="job-card-section-body p-1.5">
                          <TaxFieldsTable rows={getPaperStockRows(selectedCard)} />
                        </div>
                      </td>
                    </tr>

                    {(() => {
                      const finishingRows = getFinishingProcessRows(selectedCard);
                      if (!finishingRows.length) return null;
                      return (
                        <tr className="avoid-break">
                          <td colSpan={12} className="tax-cell align-top p-0">
                            <div className="tax-blue job-card-section-title text-center py-1 px-2">Finishing Processes</div>
                            <div className="job-card-section-body p-1.5">
                              <TaxFieldsTable rows={finishingRows} />
                            </div>
                          </td>
                        </tr>
                      );
                    })()}
                    <tr className="avoid-break">
                      <td colSpan={12} className="tax-cell align-top p-0">
                        <div className="tax-blue job-card-section-title text-center py-1 px-2">Work Instructions</div>
                        <div className="job-card-section-body job-card-work-instructions p-1.5" style={{ minHeight: '30px' }}>
                          <p className="job-card-work-instructions-text leading-relaxed m-0 text-[13px]">
                            {selectedCard.notes?.trim()
                              ? selectedCard.notes
                              : 'Handle with care. Ensure high quality print and accurate alignment.'}
                          </p>
                        </div>
                      </td>
                    </tr>
                    <tr className="avoid-break">
                      <td colSpan={12} className="tax-cell align-top p-0">
                        <div className="tax-blue job-card-section-title text-center py-1 px-2">Attached Files</div>
                        <div className="job-card-section-body p-1.5" style={{ minHeight: '40px' }}>
                          {(() => {
                            const attachments = getJobAttachments(selectedCard);
                            if (!attachments.length) {
                              return <span className="text-[9px] text-gray-400">-</span>;
                            }
                            return (
                              <div className="grid grid-cols-2 gap-2 w-full">
                                {attachments.map((attachment, index) => (
                                  <div key={`${attachment.name}-${index}`} className="border border-gray-200 p-1 flex flex-col items-center justify-center min-h-22.5">
                                    {attachment.type?.startsWith('image/') ? (
                                      <img
                                        src={attachment.dataUrl}
                                        alt={attachment.name}
                                        style={{ width: '100%', maxHeight: '90px', objectFit: 'contain' }}
                                      />
                                    ) : (
                                      <div className="text-center">
                                        <FileText size={20} className="mx-auto text-gray-400 mb-1" />
                                        <p className="text-[8px] text-gray-600 truncate px-1" style={{ maxWidth: '100%' }}>{attachment.name}</p>
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            );
                          })()}
                        </div>
                      </td>
                    </tr>

                    <tr>
                      <td colSpan={6} className="tax-cell align-bottom text-center" style={{ height: '72px' }}>
                        <div className="pt-10">
                          <div className="border-t border-black mx-8 pt-1">
                            <span className="text-[12px] font-bold uppercase">Office Signature</span>
                          </div>
                        </div>
                      </td>
                      <td colSpan={6} className="tax-cell align-bottom text-center" style={{ height: '72px' }}>
                        <div className="pt-10">
                          <div className="border-t border-black mx-8 pt-1">
                            <span className="text-[12px] font-bold uppercase">Press Signature</span>
                          </div>
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-3 sm:p-4 border-t bg-white flex flex-col sm:flex-row justify-end gap-2 sm:gap-3 modal-footer no-print sticky bottom-0 z-10 shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
              <button
                onClick={closePreview}
                className="w-full sm:w-auto px-4 py-3 sm:py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 transition-colors rounded-lg"
              >
                Cancel
              </button>
              <button
                onClick={handlePrint}
                className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-3 sm:py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 transition-colors rounded-lg shadow-md"
              >
                <Printer size={16} /> Print
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Delete Confirmation Modal */}
      <DeleteConfirmationModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={confirmDelete}
        title="Are you sure?"
        message="Are you sure you want to move to trash?"
      />

      {/* Step Confirmation Modal */}
      {stepConfirm && (
        <div className="fixed inset-0 z-100 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px] animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm animate-zoom-in overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="p-5">
              <div className="flex justify-between items-start mb-3">
                <h3 className="text-lg font-bold text-gray-900">Confirm Action</h3>
                <button onClick={cancelStepClick} className="p-1 hover:bg-gray-100 rounded-full transition-colors text-gray-400">
                  <X size={18} />
                </button>
              </div>
              <p className="text-gray-600 mb-6 text-sm">
                Are you sure you want to change the status of this workflow step?
              </p>
              <div className="flex justify-end gap-3">
                <button onClick={cancelStepClick} className="px-5 py-2 text-sm font-semibold text-gray-700 bg-gray-50 border border-gray-200 rounded-xl hover:bg-gray-100 transition-all active:scale-95">
                  Cancel
                </button>
                <button onClick={executeStepClick} className="px-6 py-2 text-sm font-semibold text-white bg-blue-600 rounded-xl hover:bg-blue-700 shadow-md shadow-blue-100 transition-all duration-200 active:scale-95 flex items-center gap-1.5">
                  <Check size={16} /> Yes, Confirm
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Image Required Alert Modal */}
      {imageBlockAlert && (
        <div className="fixed inset-0 z-110 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="bg-amber-50 px-5 pt-5 pb-3 border-b border-amber-100 flex items-start gap-3">
              <div className="mt-0.5 w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
                <span className="text-amber-600 text-lg font-black">!</span>
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900">Image Required</h3>
                <p className="text-sm text-amber-700 mt-1">Please upload a proof image before marking <strong>QC &amp; Delivery</strong> as done.</p>
              </div>
            </div>
            <div className="p-4 flex justify-end">
              <button
                onClick={() => setImageBlockAlert(false)}
                className="px-6 py-2 text-sm font-semibold text-white bg-amber-500 rounded-xl hover:bg-amber-600 transition-all active:scale-95"
              >
                OK, Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Paper Incomplete Alert Modal */}
      {paperBlockAlert && (
        <div className="fixed inset-0 z-110 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="bg-amber-50 px-5 pt-5 pb-3 border-b border-amber-100 flex items-start gap-3">
              <div className="mt-0.5 w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
                <span className="text-amber-600 text-lg font-black">!</span>
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900">Paper Usage Incomplete</h3>
                <p className="text-sm text-amber-700 mt-1">Please mark <strong>Paper Usage</strong> as complete before moving to <strong>Binding &amp; Finish</strong>.</p>
              </div>
            </div>
            <div className="p-4 flex justify-end">
              <button
                onClick={() => setPaperBlockAlert(false)}
                className="px-6 py-2 text-sm font-semibold text-white bg-amber-500 rounded-xl hover:bg-amber-600 transition-all active:scale-95"
              >
                OK, Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Paper Usage Modal */}
      {paperUsageModalCard && (
        <div className="fixed inset-0 z-110 flex items-center justify-center p-4 bg-black/40 backdrop-blur-[2px]">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-gray-50">
              <h3 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                <FileText size={20} className="text-blue-600" />
                Paper Usage Status
              </h3>
              <button
                onClick={() => setPaperUsageModalCard(null)}
                className="p-2 hover:bg-gray-200 rounded-full transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 overflow-y-auto grow">
              {(() => {
                const totalUnits = getPaperTotalUnits(paperUsageModalCard);
                const data = getCardPaperUsage(paperUsageModalCard);
                const usedUnits = data.reduce((acc, curr) => acc + (Number(curr.qty) || 0), 0);
                const remainingUnits = Math.max(0, totalUnits - usedUnits);
                const isComplete = totalUnits > 0 && usedUnits >= totalUnits;

                return (
                  <>
                    <div className="grid grid-cols-3 gap-2 mb-6">
                      <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 text-center shadow-inner">
                        <p className="text-[10px] font-bold text-blue-600 uppercase tracking-wide">Total Units</p>
                        <p className="text-xl font-black text-gray-900 mt-1">{totalUnits.toLocaleString()}</p>
                      </div>
                      <div className="bg-rose-50 border border-rose-100 rounded-xl p-3 text-center shadow-inner">
                        <p className="text-[10px] font-bold text-rose-600 uppercase tracking-wide">Used</p>
                        <p className="text-xl font-black text-gray-900 mt-1">{usedUnits.toLocaleString()}</p>
                      </div>
                      <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-3 text-center shadow-inner">
                        <p className="text-[10px] font-bold text-emerald-600 uppercase tracking-wide">Remaining</p>
                        <p className="text-xl font-black text-gray-900 mt-1">{remainingUnits.toLocaleString()}</p>
                      </div>
                    </div>

                    <div className="mb-6 flex gap-2">
                      <input
                        type="number"
                        placeholder="Qty Used..."
                        value={paperUsageInput}
                        onChange={(e) => setPaperUsageInput(e.target.value)}
                        disabled={isComplete}
                        className={`flex-1 px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-sm ${isComplete ? 'bg-gray-100 cursor-not-allowed' : ''}`}
                      />
                      <button
                        onClick={handleAddPaperUsage}
                        disabled={isComplete}
                        className={`px-4 py-2 rounded-xl text-sm font-bold transition-all flex items-center gap-2 shrink-0 ${isComplete ? 'bg-gray-400 cursor-not-allowed text-white shadow-none opacity-60' : 'bg-blue-600 hover:bg-blue-700 text-white hover:scale-105 active:scale-95 shadow-md shadow-blue-100'}`}
                      >
                        <Pencil size={14} /> Update
                      </button>
                    </div>

                    <h4 className="text-sm font-bold text-gray-900 mb-3 flex items-center gap-2">
                      <Calendar size={16} className="text-gray-400" />
                      Usage History
                    </h4>
                    <div className="space-y-2 mb-6">
                      {data.length === 0 ? (
                        <p className="text-sm text-gray-500 italic text-center py-4 bg-gray-50 rounded-xl border border-gray-100">No usage recorded yet.</p>
                      ) : (
                        [...data].reverse().map((entry, idx) => (
                          <div key={idx} className="flex justify-between items-center p-3 bg-white border border-gray-100 rounded-xl shadow-sm hover:border-gray-200 transition-colors">
                            <div>
                              <span className="font-black text-rose-600 text-sm block">-{entry.qty.toLocaleString()} units</span>
                              {entry.userName && (
                                <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mt-1">
                                  By {entry.userName}
                                </span>
                              )}
                            </div>
                            <span className="text-xs text-gray-500 font-medium bg-gray-50 px-2 py-1 rounded-md">{new Date(entry.timestamp).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="border-t border-gray-100 pt-4 text-center">
                      <p className="text-xs text-gray-500 font-medium">
                        Status is automatically marked complete when used quantity meets or exceeds total units.
                      </p>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Challan Proof / QC Image Gallery Modal */}
      {qcModalCard && (
        <div
          className="fixed inset-0 z-110 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
          onClick={() => setQcModalCard(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-gray-50">
              <div>
                <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                  <ImageIcon size={18} className="text-emerald-600" />
                  Challan Proof Images — {qcModalCard.jobNumber}
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">{qcModalCard.partyName} · {qcModalCard.jobName}</p>
              </div>
              <div className="flex items-center gap-2">
                <label className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition-colors ${uploadingQCKey === getCardKey(qcModalCard) ? 'opacity-60 pointer-events-none' : 'cursor-pointer'}`}>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    disabled={uploadingQCKey === getCardKey(qcModalCard)}
                    onChange={(e) => handleImageUpload(e, qcModalCard)}
                  />
                  {uploadingQCKey === getCardKey(qcModalCard) ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <ImagePlus size={14} />
                  )}
                  <span>Add Photo</span>
                </label>
                <button
                  onClick={() => setQcModalCard(null)}
                  className="p-2 hover:bg-gray-200 rounded-full transition-colors"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="p-4 overflow-y-auto grow bg-gray-50/50">
              {qcModalLoading ? (
                <div className="py-12 flex flex-col items-center justify-center text-gray-500 gap-2">
                  <Loader2 size={28} className="animate-spin text-blue-600" />
                  <p className="text-xs font-semibold">Loading challan proof images...</p>
                </div>
              ) : qcModalImages.length === 0 ? (
                <div className="py-12 text-center text-gray-400">
                  <ImageIcon size={36} className="mx-auto mb-2 opacity-40" />
                  <p className="text-sm font-semibold">No challan proof images uploaded yet.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {qcModalImages.map((img, idx) => (
                    <div key={img._id || idx} className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-xs flex flex-col">
                      <a
                        href={img.dataUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="bg-gray-900 flex items-center justify-center h-64 overflow-hidden"
                        title="Click to open full size"
                      >
                        <img
                          src={img.dataUrl}
                          alt={img.name || `Challan Proof ${idx + 1}`}
                          className="max-h-64 w-full object-contain hover:scale-105 transition-transform duration-200"
                        />
                      </a>
                      <div className="p-2.5 flex items-center justify-between gap-2 bg-white border-t border-gray-100">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-gray-800 truncate">{img.name || `Challan Proof ${idx + 1}`}</p>
                          <p className="text-[10px] text-gray-500">
                            By {img.uploadedBy || 'Admin'}
                            {img.uploadedAt ? ` · ${new Date(img.uploadedAt).toLocaleString('en-IN', { dateStyle: 'short', timeStyle: 'short' })}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <a
                            href={img.dataUrl}
                            download={`${qcModalCard.jobNumber || 'Challan'}_Proof_${idx + 1}.jpg`}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                            title="Download Image"
                          >
                            <Download size={14} />
                          </a>
                          <button
                            onClick={() => handleDeleteQCImage(qcModalCard, idx, !!img.localOnly)}
                            className="p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                            title="Delete Image"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
