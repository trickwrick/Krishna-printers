import React, { useState, useEffect, useRef } from 'react';
import DatePicker from 'react-datepicker';
import { useNavigate, useLocation } from 'react-router-dom';
import { AlertCircle, Check, ChevronDown, Layers, Search, FileText, Printer, X, ImagePlus, PlusCircle, Plus, Trash2, Loader2, ZoomIn, Eye, Download, ExternalLink, ArrowLeft, CheckCircle2, Clock, History } from 'lucide-react';
import { rememberPlateUsage, resolvePlateUseCount } from './utils/plateUsage';
import { mergePaperSizes } from './utils/paperStockSizes';
import { SELLER, TaxFieldsTable, fmtTaxDate, CompanyBrandName, formatPrintingQtyDisplay, getFinishingProcessRows, getPaperStockRows } from './utils/taxDocumentPrint';
import { API_BASE_URL } from './utils/apiBase';
import { printElement } from './utils/printDocument';
import { downloadAsPDF } from './utils/pdfExport';
import { mergeWithLocalJobCards, saveLocalJobCard } from './utils/localJobCards';
import { getJobAttachments, readFileAsAttachment, MAX_JOB_ATTACHMENTS } from './utils/jobAttachments';

const PLATE_SIZES = ['530x650', '560x670', '700x945', '800x1030', '715x915', '820x1030'];

const FINISHING_COLUMNS = [
  { key: 'lamination', label: 'Lamination' },
  { key: 'dripoff', label: 'Dripoff' },
  { key: 'uv', label: 'U.V.' },
  { key: 'halfCut', label: 'Half Cut' },
  { key: 'die', label: 'Die' },
  { key: 'dieCutting', label: 'Die Cutting' },
  { key: 'cutting', label: 'Cutting' },
  { key: 'creasingFold', label: 'Creasing/Fold' },
];

const emptyCell = () => ({ ticked: null });
const emptyFinishingRow = () => Object.fromEntries(FINISHING_COLUMNS.map((col) => [col.key, emptyCell()]));

const normalizeFinishingRow = (row = {}) =>
  Object.fromEntries(
    FINISHING_COLUMNS.map((col) => {
      const cell = row[col.key];
      if (cell && typeof cell === 'object' && 'ticked' in cell) {
        return [col.key, { ticked: cell.ticked == null ? null : !!cell.ticked }];
      }
      const val = cell != null ? String(cell) : '';
      if (!val.trim()) return [col.key, { ticked: null }];
      return [col.key, { ticked: true }];
    })
  );

const defaultFinishingRows = () => [emptyFinishingRow()];

const parseFinishingRows = (editData) => {
  if (!editData?.bindingNote) return defaultFinishingRows();
  try {
    const parsed = JSON.parse(editData.bindingNote);
    if (Array.isArray(parsed) && parsed.length) {
      return [normalizeFinishingRow(parsed[0])];
    }
  } catch {
    /* keep defaults for old notes */
  }
  return defaultFinishingRows();
};

const fieldClass =
  'h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all w-full';

const buildPartySuggestions = (jobCards = []) => {
  const map = new Map();

  jobCards.forEach((card) => {
    const name = (card.partyName || card.companyName || '').trim();
    if (!name) return;

    const key = name.toLowerCase();
    const cardDate = new Date(card.jobDate || card.createdAt || 0);
    const existing = map.get(key);

    if (!existing || cardDate > existing.date) {
      map.set(key, {
        partyName: name,
        address: card.address || '',
        contactNo: card.contactNo || '',
        emailId: card.emailId || '',
        gstNo: card.gstNo || '',
        jobQty: card.jobQty || '',
        useShipAddress: !!(card.useShipAddress || card.shipAddress || card.shipPartyName),
        shipPartyName: card.shipPartyName || '',
        shipAddress: card.shipAddress || '',
        shipContactNo: card.shipContactNo || '',
        shipEmailId: card.shipEmailId || '',
        shipGstNo: card.shipGstNo || '',
        date: cardDate,
      });
    }
  });

  return Array.from(map.values()).sort((a, b) => a.partyName.localeCompare(b.partyName));
};

export default function JobCardForm() {
  const navigate = useNavigate();
  const location = useLocation();
  const editData = location.state?.editData;
  const formRef = useRef(null);

  const [jobDate, setJobDate] = useState(() => {
    if (editData?.jobDate) {
      const parsed = new Date(editData.jobDate);
      if (!isNaN(parsed.getTime())) return parsed;
    }
    return new Date();
  });
  const [paperStocks, setPaperStocks] = useState([]);
  const [selectedPaper, setSelectedPaper] = useState(editData?.paper || '');
  const [selectedPaperLabel, setSelectedPaperLabel] = useState(editData?.paper || '');
  const [selectedPaperStockId, setSelectedPaperStockId] = useState(editData?.coverPaperLines?.[0]?.stockId || '');
  const [paperGSM, setPaperGSM] = useState(editData?.paperGSM || '');
  const [paperSearchTerm, setPaperSearchTerm] = useState('');
  const [isPaperDropdownOpen, setIsPaperDropdownOpen] = useState(false);
  const [additionalPapers, setAdditionalPapers] = useState(() => {
    if (Array.isArray(editData?.coverPaperLines) && editData.coverPaperLines.length > 1) {
      return editData.coverPaperLines.slice(1).map(p => ({
        stockId: p.stockId || '',
        paperName: p.paperName || '',
        paperLabel: p.paperName || '',
        gsm: p.gsm || '',
        quantity: p.quantity !== undefined && p.quantity !== null && p.quantity !== 0 ? p.quantity : '',
        details: p.paperDetails || ''
      }));
    }
    return [];
  });
  const [openDropdownPaperIdx, setOpenDropdownPaperIdx] = useState(null);
  const [extraPaperSearchTerms, setExtraPaperSearchTerms] = useState({});
  const [selectedInnerPaper, setSelectedInnerPaper] = useState(editData?.innerPaper || '');
  const [selectedInnerPaperLabel, setSelectedInnerPaperLabel] = useState(editData?.innerPaper || '');
  const [innerPaperSearchTerm, setInnerPaperSearchTerm] = useState('');
  const [isInnerPaperDropdownOpen, setIsInnerPaperDropdownOpen] = useState(false);
  const [compose, setCompose] = useState(editData?.compose || 'No');
  const [design, setDesign] = useState(editData?.design || 'No');
  const [coverPaperCount, setCoverPaperCount] = useState(editData?.coverPaperCount !== undefined && editData?.coverPaperCount !== null && editData?.coverPaperCount !== 0 ? editData.coverPaperCount : '');
  const [coverPaperDetails, setCoverPaperDetails] = useState(editData?.coverPaperDetails || '');
  const [innerPaperGSM, setInnerPaperGSM] = useState(editData?.innerPaperGSM || '');
  const [innerPaperCount, setInnerPaperCount] = useState(editData?.innerPaperCount || 0);
  const [innerPaperDetails, setInnerPaperDetails] = useState(editData?.innerPaperDetails || '');
  const [paperSource, setPaperSource] = useState(editData?.paperSource || 'Company paper');
  const [digitalPrintout, setDigitalPrintout] = useState(editData?.digitalPrintout || '');
  const [digitalPrintoutRemark, setDigitalPrintoutRemark] = useState(editData?.digitalPrintoutRemark || '');
  const [activePlateTab, setActivePlateTab] = useState(editData?.plateType || '');
  const [printSide, setPrintSide] = useState(editData?.printSheet === 'Both Side' ? 'Both Side' : 'Single Side');
  const [finishingRows, setFinishingRows] = useState(() => parseFinishingRows(editData));
  const [dripOffPlateType, setDripOffPlateType] = useState(editData?.dripOffPlateType || '');
  const [dripOffJobSize, setDripOffJobSize] = useState(editData?.dripOffJobSize || '');
  const [dripOffQty, setDripOffQty] = useState(editData?.dripOffQty || '');
  const [lamination, setLamination] = useState(editData?.lamination || '');
  const [laminationSide, setLaminationSide] = useState(editData?.laminationSide || '');
  const [laminationSize, setLaminationSize] = useState(editData?.laminationSize || '');
  const [finishingBinding, setFinishingBinding] = useState(editData?.finishingBinding || '');
  const [finishingBindingQty, setFinishingBindingQty] = useState(editData?.finishingBindingQty || '');
  const [finishingDieCutting, setFinishingDieCutting] = useState(editData?.finishingDieCutting || '');
  const [finishingDieCuttingQty, setFinishingDieCuttingQty] = useState(editData?.finishingDieCuttingQty || '');
  const [finishingDripOff, setFinishingDripOff] = useState(editData?.finishingDripOff || '');
  const [finishingDripOffQty, setFinishingDripOffQty] = useState(editData?.finishingDripOffQty || '');
  const [finishingLamination, setFinishingLamination] = useState(editData?.finishingLamination || '');
  const [finishingLaminationQty, setFinishingLaminationQty] = useState(editData?.finishingLaminationQty || '');
  const [remarks, setRemarks] = useState(editData?.notes || '');
  const [formErrors, setFormErrors] = useState([]);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const [isUpdatedSuccess, setIsUpdatedSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [jobTimeline, setJobTimeline] = useState(editData?.timeline || []);
  const [useShipAddress, setUseShipAddress] = useState(
    editData?.useShipAddress || !!(editData?.shipAddress || editData?.shipPartyName)
  );
  const [newPlateSizes, setNewPlateSizes] = useState(() => {
    if (!editData?.plateSize) return [];
    const sizes = Array.isArray(editData.plateSize)
      ? editData.plateSize
      : editData.plateSize.split(',').map((s) => s.trim()).filter(Boolean);
    if (editData.plateType === 'Old' || editData.plateType === 'Old Plate') return [];
    if (editData.plateType === 'Both') {
      try {
        const details = JSON.parse(editData.plateDetails || '{}');
        if (Array.isArray(details)) {
          return details.filter(d => d.type !== 'Old Plate').map(d => d.size);
        }
        return sizes.filter(s => details[s]?.type !== 'Old Plate');
      } catch (e) { return sizes; }
    }
    return sizes;
  });
  const [oldPlateSizes, setOldPlateSizes] = useState(() => {
    if (!editData?.plateSize) return [];
    const sizes = Array.isArray(editData.plateSize)
      ? editData.plateSize
      : editData.plateSize.split(',').map((s) => s.trim()).filter(Boolean);
    if (editData.plateType === 'New' || editData.plateType === 'New Plate') return [];
    if (editData.plateType === 'Both') {
      try {
        const details = JSON.parse(editData.plateDetails || '{}');
        if (Array.isArray(details)) {
          return details.filter(d => d.type === 'Old Plate').map(d => d.size);
        }
        return sizes.filter(s => details[s]?.type === 'Old Plate');
      } catch (e) { return []; }
    }
    return sizes;
  });
  const [plateSizeDetails, setPlateSizeDetails] = useState(() => {
    if (editData?.plateDetails) {
      try {
        const parsed = JSON.parse(editData.plateDetails);
        if (Array.isArray(parsed)) {
          const obj = {};
          parsed.forEach(d => {
            obj[`${d.size}_${d.type}`] = { qty: d.qty, color: d.color };
          });
          return obj;
        } else {
          const obj = {};
          Object.keys(parsed).forEach(size => {
            const d = parsed[size];
            obj[`${size}_${d.type || 'New Plate'}`] = { qty: d.qty, color: d.color };
          });
          return obj;
        }
      } catch (e) {
        return {};
      }
    }
    return {};
  });
  const [jobCards, setJobCards] = useState([]);
  const [partySuggestions, setPartySuggestions] = useState([]);
  const [isPartyDropdownOpen, setIsPartyDropdownOpen] = useState(false);
  const [partyName, setPartyName] = useState(editData?.partyName || '');
  const [address, setAddress] = useState(editData?.address || '');
  const [contactNo, setContactNo] = useState(editData?.contactNo || '');
  const [emailId, setEmailId] = useState(editData?.emailId || '');
  const [gstNo, setGstNo] = useState(editData?.gstNo || '');
  const [jobQty, setJobQty] = useState(editData?.jobQty || '');
  const [printingQty, setPrintingQty] = useState(editData?.printingQty || '');
  const [additionalPrintingQtys, setAdditionalPrintingQtys] = useState(() => {
    if (Array.isArray(editData?.additionalPrintingQtys)) {
      return editData.additionalPrintingQtys.filter(q => q !== undefined && q !== null && String(q).trim() !== '').map(String);
    }
    return [];
  });

  const handleAddPrintingQty = () => {
    setAdditionalPrintingQtys((prev) => [...prev, '']);
  };

  const handleAddPaper = () => {
    setAdditionalPapers(prev => [
      ...prev,
      { stockId: '', paperName: '', paperLabel: '', gsm: '', quantity: '', details: '' }
    ]);
  };

  const handleUpdateAdditionalPaper = (index, field, value) => {
    setAdditionalPapers(prev => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const handleRemoveAdditionalPaper = (index) => {
    setAdditionalPapers(prev => prev.filter((_, i) => i !== index));
  };

  const handleUpdateAdditionalPrintingQty = (index, value) => {
    setAdditionalPrintingQtys((prev) => {
      const next = [...prev];
      next[index] = value;
      return next;
    });
  };

  const handleRemoveAdditionalPrintingQty = (index) => {
    setAdditionalPrintingQtys((prev) => prev.filter((_, i) => i !== index));
  };
  const [jobAttachments, setJobAttachments] = useState(() => getJobAttachments(editData));
  const [attachmentsDirty, setAttachmentsDirty] = useState(false);
  const [previewAttachmentModal, setPreviewAttachmentModal] = useState(null);
  const [shipPartyName, setShipPartyName] = useState(editData?.shipPartyName || '');
  const [shipAddress, setShipAddress] = useState(editData?.shipAddress || '');
  const [shipContactNo, setShipContactNo] = useState(editData?.shipContactNo || '');
  const [shipEmailId, setShipEmailId] = useState(editData?.shipEmailId || '');
  const [shipGstNo, setShipGstNo] = useState(editData?.shipGstNo || '');
  const paperDropdownRef = useRef(null);
  const innerPaperDropdownRef = useRef(null);
  const partyDropdownRef = useRef(null);

  const toggleFinishingTick = (rowIdx, key, ticked) => {
    setFinishingRows((rows) =>
      rows.map((row, idx) => (idx === rowIdx ? { ...row, [key]: { ticked } } : row))
    );
  };

  const buildPreviewData = () => {
    if (!formRef.current) return null;
    const fd = new FormData(formRef.current);
    return {
      partyName: fd.get('partyName'),
      jobName: fd.get('jobName'),
      jobNumber: editData?.jobNumber || 'Auto',
      jobDate,
      jobAttachments,
      jobAttachmentNames: jobAttachments.map((item) => item.name).filter(Boolean).join(', '),
      pageSize: fd.get('pageSize'),
      printingType: fd.get('printingType'),
      compose,
      design,
      paperSource,
      plateQty: fd.get('plateQty'),
      dieCuttingType: fd.get('dieCuttingType'),
      digitalPrintout,
      digitalPrintoutRemark,
      plateType: newPlateSizes.length > 0 && oldPlateSizes.length > 0 ? 'Both' : (oldPlateSizes.length > 0 ? 'Old' : 'New'),
      plateSize: [...newPlateSizes, ...oldPlateSizes].join(', '),
      plateDetails: (() => {
        const arr = [];
        newPlateSizes.forEach(size => {
          const d = plateSizeDetails[`${size}_New Plate`] || { qty: 1, color: 'Single color' };
          arr.push({ size, type: 'New Plate', qty: d.qty, color: d.color });
        });
        oldPlateSizes.forEach(size => {
          const d = plateSizeDetails[`${size}_Old Plate`] || { qty: 1, color: 'Single color' };
          arr.push({ size, type: 'Old Plate', qty: d.qty, color: d.color });
        });
        if (!arr.length) return undefined;
        return JSON.stringify(arr);
      })(),
      plateUseCount: Object.entries(plateUseCount).map(([s, c]) => `${s}: ${c}`).join(', '),
      paper: selectedPaper,
      paperGSM,
      innerPaper: selectedInnerPaper,
      innerPaperGSM,
      jobQty,
      printingQty: fd.get('printingQty') || printingQty,
      additionalPrintingQtys: additionalPrintingQtys.filter(q => q && String(q).trim() !== ''),
      printSheet: printSide,
      bindingNote: JSON.stringify(finishingRows),
      notes: remarks,
      dripOffPlateType,
      dripOffJobSize,
      dripOffQty,
      lamination,
      laminationSide,
      laminationSize,
      finishingBinding: finishingBinding || '',
      finishingBindingQty: finishingBindingQty || '',
      finishingDieCutting: finishingDieCutting || '',
      finishingDieCuttingQty: finishingDieCuttingQty || '',
      finishingDripOff: finishingDripOff || '',
      finishingDripOffQty: finishingDripOffQty || '',
      finishingLamination: finishingLamination || '',
      finishingLaminationQty: finishingLaminationQty || '',
      coverPaperLines: [
        ...(selectedPaper ? [{
          stockId: activeCoverStock?._id || selectedPaperStockId || null,
          paperName: selectedPaper,
          gsm: paperGSM,
          quantity: Number(fd.get('coverPaperCount')) || 0,
          paperDetails: coverPaperDetails
        }] : []),
        ...additionalPapers.filter(p => p.paperName && p.paperName.trim()).map(p => ({
          stockId: p.stockId || null,
          paperName: p.paperName,
          gsm: p.gsm,
          quantity: Number(p.quantity) || 0,
          paperDetails: p.details || ''
        }))
      ],
      innerPaperLines: selectedInnerPaper ? [{ paperName: selectedInnerPaper, gsm: innerPaperGSM, quantity: innerPaperCount || 0 }] : [],
      // Boolean conversion for binding checkboxes
    };
  };

  const handleOpenPrint = () => {
    const preview = buildPreviewData();
    if (!preview) return;
    setPreviewData(preview);
    setShowPrintPreview(true);
  };

  const [isGenerating, setIsGenerating] = useState(false);

  const handlePrint = () => {
    printElement('printable-inner');
  };

  const handleDownloadPDF = async () => {
    const partyPrefix = (previewData?.partyName || 'Party').trim().replace(/[/\\?%*:|"<>]/g, '-');
    await downloadAsPDF(
      'printable-inner',
      `${partyPrefix}_JobCard_${previewData?.jobNumber || 'preview'}`,
      setIsGenerating
    );
  };

  const handleJobAttachmentsChange = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;

    const remainingSlots = MAX_JOB_ATTACHMENTS - jobAttachments.length;
    if (remainingSlots <= 0) {
      alert(`Maximum ${MAX_JOB_ATTACHMENTS} files allowed.`);
      return;
    }

    const selectedFiles = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      alert(`Only ${remainingSlots} more file(s) can be added. Maximum ${MAX_JOB_ATTACHMENTS} files allowed.`);
    }

    try {
      const uploaded = await Promise.all(selectedFiles.map((file) => readFileAsAttachment(file)));
      setJobAttachments((current) => [...current, ...uploaded].slice(0, MAX_JOB_ATTACHMENTS));
      setAttachmentsDirty(true);
    } catch (error) {
      alert(error.message || 'Could not upload file.');
    }
  };

  const removeJobAttachment = (index) => {
    setJobAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setAttachmentsDirty(true);
  };

  const validateForm = (fd) => {
    // No mandatory fields — user can save empty or partial job card
    return [];
  };

  const filteredPartySuggestions = React.useMemo(() => {
    const query = partyName.trim().toLowerCase();
    if (!query) return partySuggestions.slice(0, 8);
    return partySuggestions.filter((party) => party.partyName.toLowerCase().includes(query)).slice(0, 8);
  }, [partySuggestions, partyName]);

  // Extract unique past values for suggestions in each input field
  const fieldSuggestions = React.useMemo(() => {
    const getUnique = (key, customExtractor) => {
      const set = new Set();
      jobCards.forEach(card => {
        const val = customExtractor ? customExtractor(card) : card[key];
        if (val !== undefined && val !== null) {
          const s = String(val).trim();
          if (s && s !== '-' && s !== 'Auto') set.add(s);
        }
      });
      return Array.from(set).slice(0, 50);
    };

    // Filter items specific to the currently selected party
    const targetParty = String(partyName || '').trim().toLowerCase();
    const partyJobCards = targetParty
      ? jobCards.filter(c => String(c.partyName || c.companyName || '').trim().toLowerCase() === targetParty)
      : [];

    const partyJobNames = new Set();
    partyJobCards.forEach(card => {
      const name = String(card.jobName || '').trim();
      if (name && name !== '-' && name !== 'Auto') {
        partyJobNames.add(name);
      }
    });

    return {
      jobName: Array.from(partyJobNames).slice(0, 50),
      pageSize: getUnique('pageSize'),
    };
  }, [jobCards, partyName]);

  const applyPartySuggestion = (party) => {
    setPartyName(party.partyName);
    setAddress(party.address);
    setContactNo(party.contactNo);
    setEmailId(party.emailId);
    setGstNo(party.gstNo);
    setJobQty(party.jobQty || '');

    if (party.useShipAddress) {
      setUseShipAddress(true);
      setShipPartyName(party.shipPartyName || party.partyName);
      setShipAddress(party.shipAddress);
      setShipContactNo(party.shipContactNo);
      setShipEmailId(party.shipEmailId);
      setShipGstNo(party.shipGstNo);
    } else {
      setUseShipAddress(false);
      setShipPartyName('');
      setShipAddress('');
      setShipContactNo('');
      setShipEmailId('');
      setShipGstNo('');
    }

    setIsPartyDropdownOpen(false);
  };

  const plateUseCount = React.useMemo(() => {
    const arr = [...newPlateSizes, ...oldPlateSizes];
    if (!arr.length) return {};
    const countMap = {};
    arr.forEach((size) => {
      countMap[size] = resolvePlateUseCount(size, jobCards, editData, partyName);
    });
    return countMap;
  }, [newPlateSizes, oldPlateSizes, jobCards, editData, partyName]);

  const filteredStocks = React.useMemo(() => {
    const list = paperStocks.filter(stock => {
      const source = stock.paperSource || 'Company paper';
      return source === paperSource;
    });

    if (paperSource === 'Party paper' && partyName) {
      const p = partyName.trim().toLowerCase();
      return [...list].sort((a, b) => {
        const aParty = (a.coverPartyName || a.partyName || '').trim().toLowerCase();
        const bParty = (b.coverPartyName || b.partyName || '').trim().toLowerCase();
        const aMatch = aParty === p ? 2 : (aParty.includes(p) ? 1 : 0);
        const bMatch = bParty === p ? 2 : (bParty.includes(p) ? 1 : 0);
        return bMatch - aMatch;
      });
    }

    return list;
  }, [paperStocks, paperSource, partyName]);

  const getCoverPaperLabel = (stock) => stock.coverName || stock.name || '';
  const getInnerPaperLabel = (stock) => stock.innerName || stock.name || '';

  const formatCoverPaperOption = (stock) => {
    const name = getCoverPaperLabel(stock);
    const gsm = stock.coverGSM || stock.gsm;
    if (!name) return '';
    const partyName = stock.coverPartyName || stock.partyName;
    const partyPrefix = partyName ? `${partyName} - ` : '';
    const gsmText = gsm ? ` (${gsm} GSM)` : '';
    const sizeText = stock.coverPaperSize ? ` · ${stock.coverPaperSize}` : '';
    return `${partyPrefix}${name}${gsmText}${sizeText}`;
  };

  const formatInnerPaperOption = (stock) => {
    const name = getInnerPaperLabel(stock);
    const gsm = stock.innerGSM || stock.gsm;
    if (!name) return '';
    const partyName = stock.innerPartyName || stock.partyName;
    const partyPrefix = partyName ? `${partyName} - ` : '';
    const gsmText = gsm ? ` (${gsm} GSM)` : '';
    const sizeText = stock.innerPaperSize ? ` · ${stock.innerPaperSize}` : '';
    return `${partyPrefix}${name}${gsmText}${sizeText}`;
  };

  const matchesCoverSearch = (stock, term) => {
    const query = (term || '').trim().toLowerCase();
    if (!query) return true;
    const searchString = [
      getCoverPaperLabel(stock),
      stock.coverPartyName || stock.partyName || '',
      stock.coverSupplier || '',
      stock.coverGSM || stock.gsm || '',
      stock.coverPaperSize || '',
      formatCoverPaperOption(stock)
    ].join(' ').toLowerCase();

    // Check if all space-separated terms are present
    const words = query.split(/\s+/).filter(Boolean);
    return words.every(word => searchString.includes(word));
  };

  const matchesInnerSearch = (stock, term) => {
    const query = (term || '').trim().toLowerCase();
    if (!query) return true;
    const searchString = [
      getInnerPaperLabel(stock),
      stock.innerPartyName || stock.partyName || '',
      stock.innerSupplier || '',
      stock.innerGSM || stock.gsm || '',
      stock.innerPaperSize || '',
      formatInnerPaperOption(stock)
    ].join(' ').toLowerCase();

    const words = query.split(/\s+/).filter(Boolean);
    return words.every(word => searchString.includes(word));
  };

  // Find currently selected cover paper stock object & available count
  const activeCoverStock = React.useMemo(() => {
    if (!selectedPaper || selectedPaper === 'Custom' || !paperStocks.length) return null;

    // 1. If explicit stock ID is tracked, match directly
    if (selectedPaperStockId) {
      const match = paperStocks.find((s) => s._id === selectedPaperStockId || String(s._id) === String(selectedPaperStockId));
      if (match) return match;
    }

    // 2. If selectedPaperLabel has full formatting (party, gsm, size), match exact label
    if (selectedPaperLabel && selectedPaperLabel !== selectedPaper) {
      const matchByLabel = paperStocks.find((s) => formatCoverPaperOption(s) === selectedPaperLabel);
      if (matchByLabel) return matchByLabel;
    }

    // 3. Match prioritizing source, partyName (coverPartyName || partyName), name, and GSM
    return paperStocks.find((stock) => {
      if (paperSource && stock.paperSource && stock.paperSource !== paperSource) return false;

      if (paperSource === 'Party paper' && partyName) {
        const stockParty = (stock.coverPartyName || stock.partyName || '').trim().toLowerCase();
        const currentParty = partyName.trim().toLowerCase();
        if (stockParty && currentParty && stockParty !== currentParty) {
          return false;
        }
      }

      const name = getCoverPaperLabel(stock);
      if (!name || name.toLowerCase() !== selectedPaper.toLowerCase()) return false;

      if (paperGSM && (stock.coverGSM || stock.gsm)) {
        if (String(stock.coverGSM || stock.gsm).trim() !== String(paperGSM).trim()) {
          return false;
        }
      }

      return true;
    }) || paperStocks.find((stock) => {
      // Loose fallback matching source and name
      if (paperSource && stock.paperSource && stock.paperSource !== paperSource) return false;
      const name = getCoverPaperLabel(stock);
      return name && name.toLowerCase() === selectedPaper.toLowerCase();
    }) || null;
  }, [selectedPaper, selectedPaperLabel, selectedPaperStockId, paperStocks, paperSource, partyName, paperGSM]);

  const availableCoverStockQty = React.useMemo(() => {
    if (!activeCoverStock) return null;
    const coverQty = activeCoverStock.coverQuantity != null ? Number(activeCoverStock.coverQuantity) : 0;
    const totalQty = activeCoverStock.quantity != null ? Number(activeCoverStock.quantity) : 0;
    const effectiveQty = coverQty > 0 ? coverQty : (totalQty > 0 ? totalQty : coverQty);
    return Math.max(0, effectiveQty);
  }, [activeCoverStock]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (paperDropdownRef.current && !paperDropdownRef.current.contains(event.target)) {
        setIsPaperDropdownOpen(false);
      }
      if (innerPaperDropdownRef.current && !innerPaperDropdownRef.current.contains(event.target)) {
        setIsInnerPaperDropdownOpen(false);
      }
      if (partyDropdownRef.current && !partyDropdownRef.current.contains(event.target)) {
        setIsPartyDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (editData?._id) {
      // Fetch latest job card details to get updated timeline (history of edits)
      fetch(`${API_BASE_URL}/api/jobcard/${editData._id}`)
        .then(r => r.ok ? r.json() : null)
        .then(data => {
          if (data && data.timeline) {
            setJobTimeline(data.timeline);
          }
        })
        .catch(console.error);

      if (location.state?.needsAttachments) {
        fetch(`${API_BASE_URL}/api/jobcard/${editData._id}/attachments`)
          .then(r => r.json())
          .then(data => {
            if (data.jobAttachments?.length || data.jobAttachment) {
              setJobAttachments(getJobAttachments(data));
            }
          })
          .catch(console.error);
      }
    }
  }, [editData?._id, location.state?.needsAttachments]);

  useEffect(() => {
    const fetchJobCards = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/api/jobcard?light=1`);
        const data = res.ok ? await res.json() : [];
        const cards = mergeWithLocalJobCards(data);
        setJobCards(cards);
        setPartySuggestions(buildPartySuggestions(cards));
      } catch (err) {
        console.error('Job card fetch error:', err);
        const cards = mergeWithLocalJobCards([]);
        setJobCards(cards);
        setPartySuggestions(buildPartySuggestions(cards));
      }
    };
    fetchJobCards();
  }, []);

  useEffect(() => {
    if (!isPaperDropdownOpen) {
      setPaperSearchTerm('');
    }
  }, [isPaperDropdownOpen]);

  useEffect(() => {
    if (!isInnerPaperDropdownOpen) {
      setInnerPaperSearchTerm('');
    }
  }, [isInnerPaperDropdownOpen]);

  const [isAddStockModalOpen, setIsAddStockModalOpen] = useState(false);
  const [addingStockLoading, setAddingStockLoading] = useState(false);
  const [newStockForm, setNewStockForm] = useState({
    partyName: '',
    paperName: '',
    paperSupplier: '',
    gsm: '',
    quantity: '',
    paperSize: '',
    lowStockThreshold: 100
  });

  const fetchPaperStocksList = async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/paper-stock`);
      const data = await res.json();
      const merged = mergePaperSizes(data);
      setPaperStocks(merged);
      return merged;
    } catch (err) {
      console.error("Stock fetch error:", err);
      return [];
    }
  };

  const handleQuickAddPaperStock = async (e) => {
    e.preventDefault();
    if (!newStockForm.paperName.trim()) {
      alert("Please enter Paper Name.");
      return;
    }

    setAddingStockLoading(true);
    const resolvedParty = (newStockForm.partyName || partyName || '').trim();
    const resolvedPaperName = newStockForm.paperName.trim();
    const qty = Number(newStockForm.quantity) || 0;
    const gsmVal = newStockForm.gsm ? Number(newStockForm.gsm) : '';

    const payload = {
      name: resolvedPaperName,
      coverPartyName: resolvedParty,
      coverName: resolvedPaperName,
      coverSupplier: newStockForm.paperSupplier.trim(),
      gsm: gsmVal || 0,
      coverGSM: gsmVal || '',
      quantity: qty,
      coverQuantity: qty,
      coverPaperSize: newStockForm.paperSize.trim(),
      paperSource: paperSource || 'Company paper',
      lowStockThreshold: Number(newStockForm.lowStockThreshold) || 100,
      note: `Initial stock added from Job Card${resolvedParty ? ` (${resolvedParty})` : ''}`
    };

    try {
      const res = await fetch(`${API_BASE_URL}/api/paper-stock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      let data = {};
      try {
        data = await res.json();
      } catch (jsonErr) {
        console.warn("Could not parse JSON response:", jsonErr);
      }

      if (res.ok) {
        const updatedStocks = await fetchPaperStocksList();

        // Auto-select this newly created paper in Job Card
        const found = updatedStocks.find(s => s._id === data._id) || data;
        setSelectedPaperStockId(found._id);
        setSelectedPaper(getCoverPaperLabel(found));
        setSelectedPaperLabel(formatCoverPaperOption(found));
        if (gsmVal) setPaperGSM(gsmVal);
        if (newStockForm.paperSize) setCoverPaperDetails(newStockForm.paperSize);

        setIsAddStockModalOpen(false);
        setNewStockForm({
          partyName: '',
          paperName: '',
          paperSupplier: '',
          gsm: '',
          quantity: '',
          paperSize: '',
          lowStockThreshold: 100
        });
        alert("Stock successfully added and selected!");
      } else {
        alert(data?.error || `Error (${res.status}): Failed to add stock.`);
      }
    } catch (err) {
      console.error("Quick add stock error:", err);
      alert(err?.message || "Server error occurred while adding stock.");
    } finally {
      setAddingStockLoading(false);
    }
  };

  useEffect(() => {
    fetchPaperStocksList();
  }, []);

  useEffect(() => {
    if (!paperStocks.length) return;

    if (editData?.coverPaperLines?.[0]?.stockId) {
      const matchById = paperStocks.find(
        (s) => String(s._id) === String(editData.coverPaperLines[0].stockId)
      );
      if (matchById) {
        setSelectedPaperStockId(matchById._id);
        setSelectedPaperLabel(formatCoverPaperOption(matchById));
        return;
      }
    }

    if (editData?.paper) {
      const editParty = (editData.partyName || '').trim().toLowerCase();
      const editSource = editData.paperSource || 'Company paper';
      const editGSM = editData.paperGSM ? String(editData.paperGSM).trim() : '';

      const coverMatch = paperStocks.find((stock) => {
        if (stock.paperSource && editSource && stock.paperSource !== editSource) return false;
        if (editSource === 'Party paper' && editParty) {
          const sParty = (stock.coverPartyName || stock.partyName || '').trim().toLowerCase();
          if (sParty && sParty !== editParty) return false;
        }
        if (getCoverPaperLabel(stock).toLowerCase() !== editData.paper.toLowerCase()) return false;
        if (editGSM && (stock.coverGSM || stock.gsm)) {
          if (String(stock.coverGSM || stock.gsm).trim() !== editGSM) return false;
        }
        return true;
      }) || paperStocks.find((stock) => {
        if (stock.paperSource && editSource && stock.paperSource !== editSource) return false;
        return getCoverPaperLabel(stock).toLowerCase() === editData.paper.toLowerCase();
      });

      if (coverMatch) {
        setSelectedPaperStockId(coverMatch._id);
        setSelectedPaperLabel(formatCoverPaperOption(coverMatch));
      }
    }

    if (editData?.innerPaper) {
      const innerMatch = paperStocks.find(
        (stock) => getInnerPaperLabel(stock).toLowerCase() === editData.innerPaper.toLowerCase()
      );
      if (innerMatch) {
        setSelectedInnerPaperLabel(formatInnerPaperOption(innerMatch));
      }
    }
  }, [paperStocks, editData]);

  const handleNewPlateSizeChange = (e) => {
    const { value, checked } = e.target;
    setNewPlateSizes((prev) => checked ? [...prev, value] : prev.filter((s) => s !== value));
  };

  const handleOldPlateSizeChange = (e) => {
    const { value, checked } = e.target;
    setOldPlateSizes((prev) => checked ? [...prev, value] : prev.filter((s) => s !== value));
  };

  const handlePlateDetailsChange = (size, type, field, value) => {
    const key = `${size}_${type}`;
    setPlateSizeDetails(prev => ({
      ...prev,
      [key]: {
        ...(prev[key] || { qty: 1, color: 'Single color' }),
        [field]: value
      }
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const errors = validateForm(fd);
    if (errors.length) {
      setFormErrors(errors);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setFormErrors([]);

    const currentUser = JSON.parse(localStorage.getItem('currentUser') || '{"name": "Admin"}');

    const jobCard = {
      createdBy: editData?.createdBy || currentUser.name,
      userName: currentUser.name || 'Admin',
      ...Object.fromEntries(fd.entries()),
      jobDate: (jobDate instanceof Date && !isNaN(jobDate.getTime()) ? jobDate : new Date()).toISOString(),
      companyName: fd.get('partyName'), // alias for backward compatibility
      useShipAddress,
      shipPartyName: useShipAddress ? (fd.get('shipPartyName') || '') : '',
      shipAddress: useShipAddress ? (fd.get('shipAddress') || '') : '',
      shipContactNo: useShipAddress ? (fd.get('shipContactNo') || '') : '',
      shipEmailId: useShipAddress ? (fd.get('shipEmailId') || '') : '',
      shipGstNo: useShipAddress ? (fd.get('shipGstNo') || '') : '',
      // Attachments are uploaded in the background to ensure instant saving
      plateSize: [...newPlateSizes, ...oldPlateSizes].length ? [...newPlateSizes, ...oldPlateSizes].join(', ') : undefined,
      plateDetails: (() => {
        const arr = [];
        newPlateSizes.forEach(size => {
          const d = plateSizeDetails[`${size}_New Plate`] || { qty: 1, color: 'Single color' };
          arr.push({ size, type: 'New Plate', qty: d.qty, color: d.color });
        });
        oldPlateSizes.forEach(size => {
          const d = plateSizeDetails[`${size}_Old Plate`] || { qty: 1, color: 'Single color' };
          arr.push({ size, type: 'Old Plate', qty: d.qty, color: d.color });
        });
        if (!arr.length) return undefined;
        return JSON.stringify(arr);
      })(),
      plateUseCount: Object.keys(plateUseCount).length
        ? Object.entries(plateUseCount).map(([s, c]) => `${s}: ${c}`).join(', ')
        : undefined,
      digitalPrintout,
      digitalPrintoutRemark,
      plateType: newPlateSizes.length > 0 && oldPlateSizes.length > 0 ? 'Both' : (oldPlateSizes.length > 0 ? 'Old' : 'New'),
      printSheet: printSide,
      bindingNote: JSON.stringify(finishingRows),
      notes: remarks,
      dripOffPlateType,
      dripOffJobSize,
      dripOffQty,
      lamination,
      laminationSide,
      laminationSize,
      // Boolean conversion for binding checkboxes
      bindingCenterPin: fd.get('bindingCenterPin') === 'on',
      bindingSilai: fd.get('bindingSilai') === 'on',
      bindingSidePin: fd.get('bindingSidePin') === 'on',
      bindingFolding: fd.get('bindingFolding') === 'on',
      bindingPerforation: fd.get('bindingPerforation') === 'on',
      bindingNumbring: fd.get('bindingNumbring') === 'on',
      bindingRegister: fd.get('bindingRegister') === 'on',
      bindingGlue: fd.get('bindingGlue') === 'on',
      bindingKachhi: fd.get('bindingKachhi') === 'on',
      bindingPukki: fd.get('bindingPukki') === 'on',
      coverPaperLines: [
        ...(selectedPaper ? [{
          stockId: activeCoverStock?._id || selectedPaperStockId || null,
          paperName: selectedPaper,
          gsm: paperGSM,
          quantity: Number(fd.get('coverPaperCount')) || 0,
          paperDetails: coverPaperDetails
        }] : []),
        ...additionalPapers.filter(p => p.paperName && p.paperName.trim()).map(p => ({
          stockId: p.stockId || null,
          paperName: p.paperName,
          gsm: p.gsm,
          quantity: Number(p.quantity) || 0,
          paperDetails: p.details || ''
        }))
      ],
      innerPaperLines: selectedInnerPaper ? [{ paperName: selectedInnerPaper, gsm: innerPaperGSM, quantity: innerPaperCount || 0 }] : [],
      printingQty: fd.get('printingQty') || printingQty,
      additionalPrintingQtys: additionalPrintingQtys.filter(q => q && String(q).trim() !== ''),
    };

    const saveAndOpenList = async () => {
      let savedJobId = null;
      let serverTimelineUpdated = false;
      let saveFailedMsg = '';
      setIsSaving(true);
      try {
        const response = await fetch(`${API_BASE_URL}/api/jobcard`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(jobCard)
        });
        if (response.ok) {
          const savedData = await response.json();
          savedJobId = savedData._id;
          rememberPlateUsage(savedData.plateSize || [...newPlateSizes, ...oldPlateSizes].join(', '), savedData.plateUseCount);
          if (savedData && Array.isArray(savedData.timeline)) {
            setJobTimeline(savedData.timeline);
            serverTimelineUpdated = true;
          }

          // Background upload for attachments ONLY if user added/removed files (prevents wiping existing attachments on fast edits)
          const shouldUploadAttachments = attachmentsDirty || (!editData && Array.isArray(jobAttachments) && jobAttachments.length > 0);
          if (savedJobId && shouldUploadAttachments) {
            fetch(`${API_BASE_URL}/api/jobcard/${savedJobId}/attachments`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ jobAttachments, userName: currentUser.name || 'Admin' })
            }).then(r => {
              if (!r.ok) console.error("Background upload returned error", r.status);
              else setAttachmentsDirty(false);
            }).catch(e => console.error("Background attachment upload failed:", e));
          }
        } else {
          const errData = await response.json().catch(() => ({}));
          saveFailedMsg = errData.error || `Server error (${response.status})`;
          console.warn("Backend save failed:", saveFailedMsg);
          if (!editData) {
            saveLocalJobCard(jobCard);
          }
        }
      } catch (err) {
        console.error("Server save error:", err);
        saveFailedMsg = 'Could not connect to server.';
        saveLocalJobCard(jobCard);
      } finally {
        setIsSaving(false);
      }

      if (editData && saveFailedMsg) {
        setFormErrors([`Update failed: ${saveFailedMsg}`]);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      window.dispatchEvent(new Event('jobCardsUpdated'));
      window.dispatchEvent(new Event('fetchNotifications'));

      // If user was editing an existing job card, stay on page and show Back & Print buttons
      if (editData) {
        setIsUpdatedSuccess(true);
        if (!serverTimelineUpdated) {
          const newTimelineEvent = {
            action: 'Job Card Updated',
            details: 'Edited job card details',
            userName: currentUser.name || 'Admin',
            timestamp: new Date().toISOString()
          };
          setJobTimeline(prev => [...(prev || []), newTimelineEvent]);
        }
        const targetId = savedJobId || editData._id || editData.jobNumber;
        if (targetId) {
          sessionStorage.setItem('lastEditedJobCardId', targetId);
        }
        // Scroll smoothly to action buttons
        setTimeout(() => {
          window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
        }, 100);
      } else {
        navigate('/job-card-list');
      }
    };

    await saveAndOpenList();
  };

  const formatHistoryDateTime = (value) => {
    if (!value) return { date: '-', time: '-' };
    const d = new Date(value);
    if (isNaN(d.getTime())) return { date: '-', time: '-' };
    return {
      date: d.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: '2-digit' }),
      time: d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
    };
  };

  const editEvents = React.useMemo(() => {
    if (!Array.isArray(jobTimeline)) return [];
    return jobTimeline.filter(evt => {
      if (!evt) return false;
      const action = (evt.action || '').trim().toLowerCase();
      const userName = (evt.userName || '').trim().toLowerCase();
      // Exclude automated system events, status changes, and image uploads
      if (userName === 'system' || action.includes('status') || action.includes('image') || action.includes('created')) {
        return false;
      }
      return action === 'job card updated' || action === 'job card edited' || action === 'edited';
    });
  }, [jobTimeline]);

  const isNewPlateActive = activePlateTab === 'New Plate' || activePlateTab === 'Both' || activePlateTab === 'New';
  const isOldPlateActive = activePlateTab === 'Old Plate' || activePlateTab === 'Both' || activePlateTab === 'Old';

  const renderPlateSizes = (type) => {
    const isNew = type === 'New Plate';
    const sizes = isNew ? newPlateSizes : oldPlateSizes;
    const handleSizeChange = isNew ? handleNewPlateSizeChange : handleOldPlateSizeChange;

    return (
      <div className="mb-6 border border-gray-100 rounded-xl p-4 sm:p-5 bg-white shadow-sm">
        <label className="text-sm font-semibold text-gray-800 mb-4 block">
          {type} Size <span className="text-xs font-normal text-indigo-500 ml-2">(Multiple select allowed)</span>
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {PLATE_SIZES.map((size) => {
            const isChecked = sizes.includes(size);
            return (
              <label
                key={size}
                className={`flex items-center justify-center gap-2 h-10 border rounded-lg px-3 cursor-pointer text-sm transition-all ${isChecked
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 font-semibold ring-2 ring-indigo-500/20'
                  : 'border-gray-200 hover:border-gray-300 text-gray-700 bg-gray-50 hover:bg-white'
                  }`}
              >
                <input
                  type="checkbox"
                  value={size}
                  checked={isChecked}
                  onChange={handleSizeChange}
                  className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                />
                {size}
              </label>
            );
          })}
        </div>

        {sizes.length > 0 && (
          <div className="mt-5 space-y-3">
            {sizes.map((size) => {
              const dKey = `${size}_${type}`;
              const dVal = plateSizeDetails[dKey] || { qty: 1, color: 'Single color' };
              return (
                <div key={size} className="flex flex-col lg:flex-row lg:items-center gap-4 p-4 bg-gray-50 border border-gray-200 rounded-xl transition-all hover:border-indigo-200">
                  <div className="flex items-center gap-3 min-w-32">
                    <span className="font-semibold text-gray-900">{size}</span>
                    <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${isNew ? 'bg-indigo-100 text-indigo-700' : 'bg-orange-100 text-orange-800'}`}>
                      {type}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 w-full">
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-medium text-gray-600 shrink-0">Sets:</label>
                      <div className="flex items-center border border-gray-300 rounded-lg bg-white overflow-hidden focus-within:ring-2 focus-within:ring-indigo-500/20 focus-within:border-indigo-500">
                        <button
                          type="button"
                          className="px-3 py-1.5 text-gray-600 hover:bg-gray-100 transition-colors font-medium"
                          onClick={() => handlePlateDetailsChange(size, type, 'qty', Math.max(1, (dVal.qty || 1) - 1))}
                        >-</button>
                        <input
                          type="number"
                          className="w-14 text-center text-sm border-x border-gray-300 py-1.5 focus:outline-none font-semibold text-gray-800"
                          value={dVal.qty || 1}
                          onChange={(e) => handlePlateDetailsChange(size, type, 'qty', parseInt(e.target.value) || 1)}
                          min="1"
                        />
                        <button
                          type="button"
                          className="px-3 py-1.5 text-gray-600 hover:bg-gray-100 transition-colors font-medium"
                          onClick={() => handlePlateDetailsChange(size, type, 'qty', (dVal.qty || 1) + 1)}
                        >+</button>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-1 min-w-40">
                      <label className="text-xs font-medium text-gray-600 shrink-0">Color:</label>
                      <select
                        className="text-sm border border-gray-300 rounded-lg py-2 px-3 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 w-full font-medium text-gray-800 bg-white cursor-pointer"
                        value={dVal.color || 'Single color'}
                        onChange={(e) => handlePlateDetailsChange(size, type, 'color', e.target.value)}
                      >
                        <option value="Single color">Single color</option>
                        <option value="Two color">Two color</option>
                        <option value="Three color">Three color</option>
                        <option value="Multi color">Multi color</option>
                        <option value="CMYK">CMYK</option>
                        <option value="Panton">Panton</option>
                        <option value="Black&White">Black&White</option>
                      </select>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <form
        ref={formRef}
        onSubmit={handleSubmit}
        onChange={() => { if (isUpdatedSuccess) setIsUpdatedSuccess(false); }}
        className="mx-auto mt-8 pb-12"
      >
        {editData?._id && <input type="hidden" name="_id" value={editData._id} />}
        {editData?.jobNumber && <input type="hidden" name="jobNumber" value={editData.jobNumber} />}
        <div className="mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 flex items-center gap-3">
              <div className="bg-blue-600 w-1.5 h-6 rounded-full" />
              Manage Job Card
            </h1>
            <p className="text-gray-500 mt-1 text-sm sm:text-base italic">Enter job card details below</p>
          </div>
          <button
            type="button"
            onClick={handleOpenPrint}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-green-600 hover:bg-green-700 text-white text-sm font-semibold rounded-lg transition-colors"
          >
            <Printer size={16} />
            Preview & Print
          </button>
        </div>

        {formErrors.length > 0 && (
          <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl">
            <div className="flex items-start gap-3">
              <AlertCircle className="text-red-500 shrink-0 mt-0.5" size={20} />
              <div>
                <p className="text-sm font-bold text-red-700 mb-2">
                  Job card cannot be saved - please complete the following:
                </p>
                <ul className="text-sm text-red-600 space-y-1 list-disc list-inside">
                  {formErrors.map((err, idx) => (
                    <li key={idx}>{err}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-6 sm:space-y-8">
          {/* Section 1: Basic Details */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 relative pt-10">
            <div className="absolute top-0 left-6 -translate-y-1/2 bg-blue-600 text-white px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold shadow-sm">
              Basic Details
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
              <div className="flex flex-col relative" ref={partyDropdownRef}>
                <label className="text-sm font-medium text-gray-700 mb-1">Party Name</label>
                <input
                  type="text"
                  name="partyName"
                  value={partyName}
                  onChange={(e) => {
                    setPartyName(e.target.value);
                    setIsPartyDropdownOpen(true);
                  }}
                  onFocus={() => setIsPartyDropdownOpen(true)}
                  autoComplete="off"
                  className="h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  placeholder="Enter party name"
                />
                {isPartyDropdownOpen && filteredPartySuggestions.length > 0 && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-100 rounded-xl shadow-xl z-50 py-1 max-h-56 overflow-y-auto">
                    {filteredPartySuggestions.map((party) => (
                      <button
                        key={party.partyName}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => applyPartySuggestion(party)}
                        className="w-full px-4 py-2.5 text-left hover:bg-blue-50 transition-colors"
                      >
                        <p className="text-sm font-bold text-gray-900">{party.partyName}</p>
                        {(party.address || party.contactNo || party.jobQty) && (
                          <p className="text-xs text-gray-500 truncate">
                            {[party.address, party.contactNo, party.jobQty && `Qty: ${party.jobQty}`].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex flex-col">
                <label className="text-sm font-medium text-gray-700 mb-1">Address</label>
                <input
                  type="text"
                  name="address"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  placeholder="Enter address"
                />
              </div>
              <div className="flex flex-col">
                <label className="text-sm font-medium text-gray-700 mb-1">Contact No.</label>
                <input
                  type="text"
                  name="contactNo"
                  value={contactNo}
                  onChange={(e) => setContactNo(e.target.value)}
                  className="h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  placeholder="Enter Phone"
                />
              </div>
              <div className="flex flex-col">
                <label className="text-sm font-medium text-gray-700 mb-1">Gmail ID</label>
                <input
                  type="email"
                  name="emailId"
                  value={emailId}
                  onChange={(e) => setEmailId(e.target.value)}
                  className="h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  placeholder="Enter Gmail ID"
                />
              </div>
              <div className="flex flex-col">
                <label className="text-sm font-medium text-gray-700 mb-1">GST No.</label>
                <input
                  type="text"
                  name="gstNo"
                  value={gstNo}
                  onChange={(e) => setGstNo(e.target.value)}
                  className="h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  placeholder="Enter GST number"
                />
              </div>
              <div className="flex flex-col">
                <label className="text-sm font-medium text-gray-700 mb-1">Date</label>
                <DatePicker
                  selected={jobDate}
                  onChange={(date) => setJobDate(date)}
                  wrapperClassName="w-full"
                  className="w-full h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                />
              </div>
              <div className="flex flex-col">
                <div className="flex items-center justify-between mb-1">
                  <label className="text-sm font-medium text-gray-700">Printing Quantity</label>
                  <button
                    type="button"
                    onClick={handleAddPrintingQty}
                    className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-700 bg-blue-50 hover:bg-blue-100 px-2 py-0.5 rounded-md transition-colors"
                    title="Add another printing quantity"
                  >
                    <Plus size={13} />
                    <span>Add Qty</span>
                  </button>
                </div>
                <div className="flex gap-2 items-center">
                  <input
                    type="text"
                    name="printingQty"
                    value={printingQty}
                    onChange={(e) => setPrintingQty(e.target.value)}
                    className="flex-1 h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                    placeholder="Enter Quantity"
                  />
                  <button
                    type="button"
                    onClick={handleAddPrintingQty}
                    className="h-10 w-10 shrink-0 flex items-center justify-center rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white transition-all border border-blue-200 shadow-sm active:scale-95"
                    title="Add another printing quantity"
                  >
                    <Plus size={18} />
                  </button>
                </div>

                {additionalPrintingQtys.length > 0 && (
                  <div className="space-y-2 mt-2 pt-2 border-t border-dashed border-gray-200">
                    {additionalPrintingQtys.map((qtyVal, idx) => (
                      <div key={idx} className="flex gap-2 items-center animate-in fade-in slide-in-from-top-1 duration-150">
                        <input
                          type="text"
                          value={qtyVal}
                          onChange={(e) => handleUpdateAdditionalPrintingQty(idx, e.target.value)}
                          placeholder={`Extra Qty ${idx + 2}`}
                          className="flex-1 h-9 border border-blue-200 bg-blue-50/20 rounded-lg px-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all font-medium"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveAdditionalPrintingQty(idx)}
                          className="h-9 w-9 shrink-0 flex items-center justify-center rounded-lg bg-rose-50 text-rose-500 hover:bg-rose-500 hover:text-white transition-colors border border-rose-100 active:scale-95"
                          title="Remove quantity"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex flex-col sm:col-span-2">
                <label className="text-sm font-medium text-gray-700 mb-1">PDF / Image Upload (Max {MAX_JOB_ATTACHMENTS})</label>
                <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 p-3">
                  {jobAttachments.length < MAX_JOB_ATTACHMENTS && (
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white shadow-sm hover:bg-blue-700">
                      <ImagePlus size={16} />
                      Add File ({jobAttachments.length}/{MAX_JOB_ATTACHMENTS})
                      <input
                        type="file"
                        accept="application/pdf,image/*"
                        multiple
                        onChange={handleJobAttachmentsChange}
                        className="hidden"
                      />
                    </label>
                  )}
                  <p className="mt-2 text-xs text-gray-500">Up to {MAX_JOB_ATTACHMENTS} PDF/image files, 2MB each. These will appear on print.</p>
                  {jobAttachments.length > 0 && (
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      {jobAttachments.map((attachment, index) => {
                        const isImage = attachment.type?.startsWith('image/') || (attachment.dataUrl && !attachment.dataUrl.startsWith('data:application/pdf'));
                        return (
                          <div key={`${attachment.name}-${index}`} className="group relative rounded-lg border border-blue-100 bg-white p-2 transition-all hover:shadow-md">
                            {isImage ? (
                              <div
                                onClick={() => setPreviewAttachmentModal(attachment)}
                                className="relative cursor-pointer overflow-hidden rounded bg-gray-50 flex items-center justify-center mb-2"
                                title="Click to view large preview"
                              >
                                <img
                                  src={attachment.dataUrl}
                                  alt={attachment.name}
                                  className="h-28 w-full rounded object-contain transition-transform duration-200 group-hover:scale-105"
                                />
                                <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5 text-white font-semibold text-xs backdrop-blur-[1px]">
                                  <ZoomIn size={16} />
                                  <span>View Large</span>
                                </div>
                              </div>
                            ) : (
                              <div
                                onClick={() => {
                                  if (attachment.dataUrl) {
                                    window.open(attachment.dataUrl, '_blank');
                                  }
                                }}
                                className="mb-2 flex h-28 cursor-pointer flex-col items-center justify-center rounded bg-gray-50 hover:bg-gray-100 transition-colors"
                                title="Click to open file"
                              >
                                <FileText size={32} className="text-gray-400 mb-1" />
                                <span className="text-[11px] text-blue-600 font-medium">Open PDF</span>
                              </div>
                            )}
                            <p className="truncate text-xs font-bold text-gray-800" title={attachment.name}>{attachment.name}</p>
                            <div className="mt-2 flex items-center gap-2">
                              {isImage && (
                                <button
                                  type="button"
                                  onClick={() => setPreviewAttachmentModal(attachment)}
                                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-blue-200 bg-blue-50/50 px-2 py-1 text-xs font-bold text-blue-700 hover:bg-blue-100 transition-colors"
                                >
                                  <Eye size={13} />
                                  Preview
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => removeJobAttachment(index)}
                                className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-xs font-bold text-red-600 hover:bg-red-50 transition-colors"
                              >
                                <X size={13} />
                                Remove
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>


          </div>          {/* Section 2: Type Of Work */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 relative pt-10">
            <div className="absolute top-0 left-6 -translate-y-1/2 bg-purple-600 text-white px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold shadow-sm">
              Type Of Work
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
              <div className="flex flex-col">
                <label className="text-sm font-medium text-gray-700 mb-1">Item Name</label>
                <input
                  type="text"
                  name="jobName"
                  list="job-name-suggestions"
                  defaultValue={editData?.jobName}
                  className="h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  placeholder="Enter job/item name"
                />
                <datalist id="job-name-suggestions">
                  {fieldSuggestions.jobName.map((val, idx) => (
                    <option key={idx} value={val} />
                  ))}
                </datalist>
              </div>
              <div className="flex flex-col">
                <label className="text-sm font-medium text-gray-700 mb-1">Item Size</label>
                <input
                  type="text"
                  name="pageSize"
                  list="job-pagesize-suggestions"
                  defaultValue={editData?.pageSize}
                  className="h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                  placeholder="e.g. A4, 1/4"
                />
                <datalist id="job-pagesize-suggestions">
                  {fieldSuggestions.pageSize.map((val, idx) => (
                    <option key={idx} value={val} />
                  ))}
                </datalist>
              </div>
              <div className="flex flex-col">
                <label className="text-sm font-medium text-gray-700 mb-1">Color</label>
                <select name="printingType" defaultValue={editData?.printingType} className="h-10 border border-gray-200 rounded-lg px-4 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all">
                  <option value="">Select Color</option>
                  <option value="Single Color">Single Color</option>
                  <option value="Two Color">Two Color</option>
                  <option value="Three Color">Three Color</option>
                  <option value="Multi Color">Multi Color</option>
                  <option value="CMYK">CMYK</option>
                  <option value="Pantone">Pantone</option>
                  <option value="Black & White">Black & White</option>
                </select>
              </div>
            </div>
          </div>          {/* Section 3: Computer Details */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 relative pt-10">
            <div className="absolute top-0 left-6 -translate-y-1/2 bg-emerald-600 text-white px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold shadow-sm">
              Computer Details
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
              <div className="flex flex-col">
                <label className="text-sm font-medium text-gray-700 mb-2">Compose</label>
                <div className="flex items-center gap-6 h-10">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="compose"
                      value="Yes"
                      checked={compose === 'Yes'}
                      onChange={() => setCompose('Yes')}
                      className="w-4 h-4 text-emerald-600 border-gray-300 focus:ring-emerald-500"
                    />
                    <span className="text-sm text-gray-700">Yes</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="compose"
                      value="No"
                      checked={compose === 'No'}
                      onChange={() => setCompose('No')}
                      className="w-4 h-4 text-emerald-600 border-gray-300 focus:ring-emerald-500"
                    />
                    <span className="text-sm text-gray-700">No</span>
                  </label>
                </div>
              </div>
              <div className="flex flex-col">
                <label className="text-sm font-medium text-gray-700 mb-2">Design</label>
                <div className="flex items-center gap-6 h-10">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="design"
                      value="Yes"
                      checked={design === 'Yes'}
                      onChange={() => setDesign('Yes')}
                      className="w-4 h-4 text-emerald-600 border-gray-300 focus:ring-emerald-500"
                    />
                    <span className="text-sm text-gray-700">Yes</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="design"
                      value="No"
                      checked={design === 'No'}
                      onChange={() => setDesign('No')}
                      className="w-4 h-4 text-emerald-600 border-gray-300 focus:ring-emerald-500"
                    />
                    <span className="text-sm text-gray-700">No</span>
                  </label>
                </div>
              </div>
              <div className="flex flex-col">
                <label className="text-sm font-medium text-gray-700 mb-2">Digital Printout</label>
                <div className="flex items-center gap-6 h-10">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="digitalPrintout"
                      value="Yes"
                      checked={digitalPrintout === 'Yes'}
                      onChange={() => setDigitalPrintout('Yes')}
                      className="w-4 h-4 text-emerald-600 border-gray-300 focus:ring-emerald-500"
                    />
                    <span className="text-sm text-gray-700">Yes</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="digitalPrintout"
                      value="No"
                      checked={digitalPrintout === 'No'}
                      onChange={() => setDigitalPrintout('No')}
                      className="w-4 h-4 text-emerald-600 border-gray-300 focus:ring-emerald-500"
                    />
                    <span className="text-sm text-gray-700">No</span>
                  </label>
                </div>
              </div>
            </div>
            <div className="mt-4">
              <label className="text-sm font-medium text-gray-700 mb-1 block">Digital Printout Remark</label>
              <textarea
                name="digitalPrintoutRemark"
                rows={2}
                value={digitalPrintoutRemark}
                onChange={(e) => setDigitalPrintoutRemark(e.target.value)}
                className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all resize-y"
                placeholder="Enter digital printout remark"
              />
            </div>
          </div>          {/* Section 4: Plate Details */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 relative pt-10">
            <div className="absolute top-0 left-6 -translate-y-1/2 bg-indigo-600 text-white px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold shadow-sm">
              Plate Details
            </div>

            <div className="space-y-6">
              <div>
                <label className="text-sm font-medium text-gray-700 mb-2 block">Plate Type</label>
                <div className="flex items-center gap-6 h-10">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isNewPlateActive}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        if (checked) {
                          setActivePlateTab(isOldPlateActive ? 'Both' : 'New Plate');
                        } else {
                          setActivePlateTab(isOldPlateActive ? 'Old Plate' : '');
                          setNewPlateSizes([]);
                        }
                      }}
                      className="w-4 h-4 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500"
                    />
                    <span className="text-sm text-gray-700">New Plate</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isOldPlateActive}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        if (checked) {
                          setActivePlateTab(isNewPlateActive ? 'Both' : 'Old Plate');
                        } else {
                          setActivePlateTab(isNewPlateActive ? 'New Plate' : '');
                          setOldPlateSizes([]);
                        }
                      }}
                      className="w-4 h-4 text-indigo-600 rounded border-gray-300 focus:ring-indigo-500"
                    />
                    <span className="text-sm text-gray-700">Old Plate</span>
                  </label>
                </div>
              </div>

              {(isNewPlateActive || isOldPlateActive) && (
                <div className="space-y-4">
                  {isNewPlateActive && renderPlateSizes('New Plate')}
                  {isOldPlateActive && renderPlateSizes('Old Plate')}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
                {isOldPlateActive && oldPlateSizes.length > 0 && (
                  <div className="flex flex-col">
                    <label className="text-sm font-medium text-gray-700 mb-1 flex items-center gap-1.5">
                      Plate Used {partyName ? <span className="text-xs text-indigo-600 font-bold truncate">({partyName})</span> : ''}
                    </label>
                    <div className="min-h-10 border border-gray-200 rounded-lg px-4 py-2 bg-gray-50 flex flex-wrap gap-x-4 gap-y-1 items-center">
                      {oldPlateSizes.map((size) => {
                        const count = plateUseCount[size] || 1;
                        return (
                          <span key={size} className="text-sm font-semibold text-gray-800 whitespace-nowrap">
                            <span className="text-xs text-gray-500 font-normal">{size}:</span>{' '}
                            <span className="text-indigo-700 font-black">{count} {count === 1 ? 'time' : 'times'}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="flex flex-col">
                  <label className="text-sm font-medium text-gray-700 mb-1">Quantity Of Plates</label>
                  <input
                    type="text"
                    name="plateQty"
                    defaultValue={editData?.plateQty}
                    className="h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition-all"
                    placeholder="e.g. 4, 8 plates"
                  />
                </div>
                <div className="flex flex-col">
                  <label className="text-sm font-medium text-gray-700 mb-2">Sides</label>
                  <div className="flex items-center gap-6 h-10">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="printSheet"
                        value="Single Side"
                        checked={printSide === 'Single Side'}
                        onChange={() => setPrintSide('Single Side')}
                        className="w-4 h-4 text-purple-600"
                      />
                      <span className="text-sm text-gray-700">Single Side</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="printSheet"
                        value="Both Side"
                        checked={printSide === 'Both Side'}
                        onChange={() => setPrintSide('Both Side')}
                        className="w-4 h-4 text-purple-600"
                      />
                      <span className="text-sm text-gray-700">Both Side</span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="space-y-4">

              </div>
            </div>
          </div>          {/* Section 5: Paper Details */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 relative pt-10">
            <div className="absolute top-0 left-6 -translate-y-1/2 bg-sky-600 text-white px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold shadow-sm flex items-center gap-2">
              <span>Paper details</span>
            </div>
            
            <div className="absolute top-3 right-6">
              <button
                type="button"
                onClick={handleAddPaper}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-all shadow-xs"
              >
                <Plus size={14} className="text-sky-600" />
                <span>+ Add Paper</span>
              </button>
            </div>

            {/* Paper Type (Radio group) */}
            <div className="mb-6 pb-6 border-b border-gray-100">
              <label className="text-sm font-black text-[#1e3a8a] uppercase tracking-wider mb-2.5 block">Paper Type</label>
              <div className="flex items-center gap-6 h-10">
                <label className="flex items-center gap-2 cursor-pointer font-bold text-gray-700">
                  <input
                    type="radio"
                    name="paperSource"
                    value="Party paper"
                    checked={paperSource === 'Party paper'}
                    onChange={() => {
                      setPaperSource('Party paper');
                      setSelectedPaper('');
                      setSelectedPaperLabel('');
                      setSelectedPaperStockId('');
                      setPaperGSM('');
                      setSelectedInnerPaper('');
                      setSelectedInnerPaperLabel('');
                      setInnerPaperGSM('');
                    }}
                    className="w-4 h-4 text-sky-600 border-gray-300 focus:ring-sky-500"
                  />
                  Party paper
                </label>
                <label className="flex items-center gap-2 cursor-pointer font-bold text-gray-700">
                  <input
                    type="radio"
                    name="paperSource"
                    value="Company paper"
                    checked={paperSource === 'Company paper'}
                    onChange={() => {
                      setPaperSource('Company paper');
                      setSelectedPaper('');
                      setSelectedPaperLabel('');
                      setSelectedPaperStockId('');
                      setPaperGSM('');
                      setSelectedInnerPaper('');
                      setSelectedInnerPaperLabel('');
                      setInnerPaperGSM('');
                    }}
                    className="w-4 h-4 text-sky-600 border-gray-300 focus:ring-sky-500"
                  />
                  Company paper
                </label>
              </div>
            </div>

            {/* Cover Paper Section */}
            <div className="mb-6 pb-6 border-b border-gray-100">

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
                <div className="flex flex-col relative" ref={paperDropdownRef}>
                  <label className="text-xs font-bold text-gray-500 mb-1">Select Paper (From Stock)</label>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setIsPaperDropdownOpen(!isPaperDropdownOpen)}
                      className={`w-full h-10 border rounded-lg px-4 bg-white flex items-center justify-between transition-all duration-200 ${isPaperDropdownOpen ? 'ring-2 ring-sky-500 border-transparent' : 'border-gray-200 hover:border-gray-300'}`}
                    >
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <Layers size={16} className={selectedPaper ? 'text-sky-500 shrink-0' : 'text-gray-400 shrink-0'} />
                        <span className={`text-xs truncate block w-full ${selectedPaper ? 'text-gray-900 font-bold' : 'text-gray-400'}`}>
                          {selectedPaperLabel || selectedPaper || 'Choose Paper'}
                        </span>
                      </div>
                      <ChevronDown size={18} className={`text-gray-400 transition-transform duration-200 ${isPaperDropdownOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {isPaperDropdownOpen && (
                      <div className="absolute top-full left-0 min-w-full sm:min-w-95 mt-2 bg-white border border-gray-100 rounded-xl shadow-xl z-50 py-2 max-h-64 overflow-y-auto animate-in fade-in slide-in-from-top-2 duration-200">
                        <div className="px-3 pb-2.5 mb-2 border-b border-gray-100 bg-white sticky top-0 z-20">
                          {/* Highlighted Search Bar */}
                          <div className="relative mb-2">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-sky-500" size={14} />
                            <input
                              type="text"
                              placeholder="🔍 Search paper name, party, GSM..."
                              value={paperSearchTerm}
                              className="w-full bg-sky-50/50 border border-sky-300 rounded-lg py-2 pl-9 pr-3 text-xs font-semibold text-slate-800 placeholder-slate-400 shadow-xs focus:ring-2 focus:ring-sky-400/40 focus:border-sky-500 outline-none transition-all"
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setPaperSearchTerm(e.target.value)}
                            />
                          </div>

                          {/* Action buttons moved to top under search */}
                          <div className="flex items-center gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setIsPaperDropdownOpen(false);
                                setNewStockForm(prev => ({
                                  ...prev,
                                  partyName: partyName || prev.partyName
                                }));
                                setIsAddStockModalOpen(true);
                              }}
                              className="flex-1 px-2.5 py-1.5 text-left text-[11px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-100/80 hover:bg-emerald-200/90 border border-emerald-300/80 rounded-lg transition-all shadow-xs flex items-center justify-center gap-1.5"
                            >
                              <PlusCircle size={13} className="text-emerald-700" />
                              <span>+ Add New Stock</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedPaper('Custom');
                                setSelectedPaperLabel('Custom');
                                setIsPaperDropdownOpen(false);
                              }}
                              className={`flex-1 px-2.5 py-1.5 text-center text-[11px] font-black uppercase tracking-wider rounded-lg border transition-all shadow-xs ${selectedPaper === 'Custom' ? 'text-purple-700 bg-purple-100 border-purple-300' : 'text-slate-600 bg-slate-50 border-slate-200 hover:text-purple-700 hover:bg-purple-50 hover:border-purple-200'}`}
                            >
                              + Use Custom
                            </button>
                          </div>
                        </div>

                        {filteredStocks.filter((s) => matchesCoverSearch(s, paperSearchTerm)).length > 0 ? (
                          filteredStocks
                            .filter((s) => matchesCoverSearch(s, paperSearchTerm))
                            .map(stock => (
                              <button
                                key={stock._id}
                                type="button"
                                onClick={() => {
                                  setSelectedPaperStockId(stock._id);
                                  setSelectedPaper(getCoverPaperLabel(stock));
                                  setSelectedPaperLabel(formatCoverPaperOption(stock));
                                  setPaperGSM(stock.coverGSM || stock.gsm || '');
                                  if (stock.coverPaperSize) {
                                    setCoverPaperDetails(stock.coverPaperSize);
                                  }
                                  setIsPaperDropdownOpen(false);
                                }}
                                className={`w-full px-4 py-2 text-left text-xs flex items-center justify-between hover:bg-sky-50 transition-colors ${selectedPaperLabel === formatCoverPaperOption(stock) ? 'bg-sky-50/50 text-sky-700 font-bold' : 'text-gray-700'}`}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <FileText size={14} className={selectedPaperLabel === formatCoverPaperOption(stock) ? 'text-sky-500' : 'text-gray-300'} />
                                  <span className="truncate">
                                    {(stock.coverPartyName || stock.partyName) && <span className="font-bold mr-1">{(stock.coverPartyName || stock.partyName)} -</span>}
                                    {getCoverPaperLabel(stock)}{' '}
                                    <span className="text-[10px] text-gray-500">
                                      ({stock.coverGSM || stock.gsm} GSM)
                                    </span>
                                    {stock.coverPaperSize && (
                                      <span className="text-[10px] font-bold text-sky-600 ml-1">
                                        · {stock.coverPaperSize}
                                      </span>
                                    )}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0 ml-2">
                                  {(() => {
                                    const stockQty = (Number(stock.coverQuantity) > 0 ? Number(stock.coverQuantity) : Number(stock.quantity)) || 0;
                                    return (
                                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${stockQty > 0
                                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                          : 'bg-red-50 text-red-500 border border-red-200'
                                        }`}>
                                        {stockQty.toLocaleString()} Sheets
                                      </span>
                                    );
                                  })()}
                                  {selectedPaperLabel === formatCoverPaperOption(stock) && <div className="w-1.5 h-1.5 rounded-full bg-sky-500" />}
                                </div>
                              </button>
                            ))
                        ) : (
                          <div className="px-4 py-2 text-xs text-gray-400 italic">No paper stocks found</div>
                        )}
                      </div>
                    )}
                    <input type="hidden" name="paper" value={selectedPaper} />
                  </div>
                </div>

                <div className="flex flex-col">
                  <label className="text-xs font-bold text-gray-500 mb-1">Paper GSM</label>
                  <input
                    type="text"
                    name="paperGSM"
                    value={paperGSM}
                    onChange={(e) => setPaperGSM(e.target.value)}
                    className="h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent transition-all"
                    placeholder="e.g. 350, 250"
                  />
                </div>

                <div className="flex flex-col">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-gray-500">Paper count</label>
                    {availableCoverStockQty !== null && (
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${availableCoverStockQty <= 0
                          ? 'bg-red-50 text-red-600 border border-red-200'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}>
                        Stock: {availableCoverStockQty.toLocaleString()}
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    name="coverPaperCount"
                    value={coverPaperCount === 0 ? '' : coverPaperCount}
                    onChange={(e) => {
                      const raw = e.target.value.replace(/[^0-9]/g, '');
                      if (raw === '') {
                        setCoverPaperCount('');
                        return;
                      }
                      const num = parseInt(raw, 10) || 0;
                      if (availableCoverStockQty !== null && num > availableCoverStockQty) {
                        setCoverPaperCount(availableCoverStockQty);
                      } else {
                        setCoverPaperCount(num);
                      }
                    }}
                    className={`h-10 border rounded-lg px-4 focus:outline-none focus:ring-2 transition-all ${availableCoverStockQty !== null && Number(coverPaperCount) > availableCoverStockQty
                        ? 'border-red-400 focus:ring-red-400'
                        : 'border-gray-200 focus:ring-sky-500'
                      }`}
                    placeholder="Enter paper count..."
                  />
                  {availableCoverStockQty !== null && (
                    <div className="flex items-center justify-between mt-1 text-[11px] font-semibold">
                      <span className="text-gray-400">Remaining:</span>
                      <span className={
                        (availableCoverStockQty - (Number(coverPaperCount) || 0)) <= 0
                          ? 'text-red-500 font-bold'
                          : 'text-sky-600 font-bold'
                      }>
                        {Math.max(0, availableCoverStockQty - (Number(coverPaperCount) || 0)).toLocaleString()} Sheets
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-col">
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold text-gray-500">Paper Details</label>
                    <button
                      type="button"
                      onClick={handleAddPaper}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-600 hover:text-sky-700 bg-sky-50 hover:bg-sky-100 px-2 py-0.5 rounded border border-sky-200 transition-colors"
                      title="Add another paper line"
                    >
                      <Plus size={12} />
                      <span>Add Paper</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    name="coverPaperDetails"
                    value={coverPaperDetails}
                    onChange={(e) => setCoverPaperDetails(e.target.value)}
                    className="h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent transition-all"
                    placeholder="e.g. Size, Type"
                  />
                </div>
              </div>

              {/* Additional Paper Rows */}
              {additionalPapers.map((paperItem, idx) => {
                const stockSearchKey = `paper_${idx}`;
                const searchTerm = extraPaperSearchTerms[stockSearchKey] || '';
                const isDropdownOpen = openDropdownPaperIdx === idx;
                const activeExtraStock = paperStocks.find(s => s._id === paperItem.stockId) || null;
                const extraStockQty = activeExtraStock
                  ? ((Number(activeExtraStock.coverQuantity) > 0 ? Number(activeExtraStock.coverQuantity) : Number(activeExtraStock.quantity)) || 0)
                  : null;

                return (
                  <div key={idx} className="mt-4 pt-4 border-t border-dashed border-gray-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 relative group">
                    <div className="flex flex-col relative">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-gray-500">Paper #{idx + 2} (From Stock)</label>
                      </div>
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setOpenDropdownPaperIdx(isDropdownOpen ? null : idx)}
                          className={`w-full h-10 border rounded-lg px-4 bg-white flex items-center justify-between transition-all duration-200 ${isDropdownOpen ? 'ring-2 ring-sky-500 border-transparent' : 'border-gray-200 hover:border-gray-300'}`}
                        >
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            <Layers size={16} className={paperItem.paperName ? 'text-sky-500 shrink-0' : 'text-gray-400 shrink-0'} />
                            <span className={`text-xs truncate block w-full ${paperItem.paperName ? 'text-gray-900 font-bold' : 'text-gray-400'}`}>
                              {paperItem.paperLabel || paperItem.paperName || 'Choose Paper'}
                            </span>
                          </div>
                          <ChevronDown size={18} className={`text-gray-400 transition-transform duration-200 ${isDropdownOpen ? 'rotate-180' : ''}`} />
                        </button>

                        {isDropdownOpen && (
                          <div className="absolute top-full left-0 min-w-full sm:min-w-95 mt-2 bg-white border border-gray-100 rounded-xl shadow-xl z-50 py-2 max-h-64 overflow-y-auto animate-in fade-in slide-in-from-top-2 duration-200">
                            <div className="px-3 pb-2.5 mb-2 border-b border-gray-100 bg-white sticky top-0 z-20">
                              <div className="relative mb-2">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-sky-500" size={14} />
                                <input
                                  type="text"
                                  placeholder="🔍 Search paper name, party, GSM..."
                                  value={searchTerm}
                                  className="w-full bg-sky-50/50 border border-sky-300 rounded-lg py-2 pl-9 pr-3 text-xs font-semibold text-slate-800 placeholder-slate-400 shadow-xs focus:ring-2 focus:ring-sky-400/40 focus:border-sky-500 outline-none transition-all"
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => setExtraPaperSearchTerms(prev => ({ ...prev, [stockSearchKey]: e.target.value }))}
                                />
                              </div>

                              <div className="flex items-center gap-1.5 pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenDropdownPaperIdx(null);
                                    setNewStockForm(prev => ({
                                      ...prev,
                                      partyName: partyName || prev.partyName
                                    }));
                                    setIsAddStockModalOpen(true);
                                  }}
                                  className="flex-1 px-2.5 py-1.5 text-left text-[11px] font-black uppercase tracking-wider text-emerald-800 bg-emerald-100/80 hover:bg-emerald-200/90 border border-emerald-300/80 rounded-lg transition-all shadow-xs flex items-center justify-center gap-1.5"
                                >
                                  <PlusCircle size={13} className="text-emerald-700" />
                                  <span>+ Add New Stock</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleUpdateAdditionalPaper(idx, 'stockId', '');
                                    handleUpdateAdditionalPaper(idx, 'paperName', 'Custom');
                                    handleUpdateAdditionalPaper(idx, 'paperLabel', 'Custom');
                                    setOpenDropdownPaperIdx(null);
                                  }}
                                  className={`flex-1 px-2.5 py-1.5 text-center text-[11px] font-black uppercase tracking-wider rounded-lg border transition-all shadow-xs ${paperItem.paperName === 'Custom' ? 'text-purple-700 bg-purple-100 border-purple-300' : 'text-slate-600 bg-slate-50 border-slate-200 hover:text-purple-700 hover:bg-purple-50 hover:border-purple-200'}`}
                                >
                                  + Use Custom
                                </button>
                              </div>
                            </div>

                            {filteredStocks.filter((s) => matchesCoverSearch(s, searchTerm)).length > 0 ? (
                              filteredStocks
                                .filter((s) => matchesCoverSearch(s, searchTerm))
                                .map(stock => (
                                  <button
                                    key={stock._id}
                                    type="button"
                                    onClick={() => {
                                      handleUpdateAdditionalPaper(idx, 'stockId', stock._id);
                                      handleUpdateAdditionalPaper(idx, 'paperName', getCoverPaperLabel(stock));
                                      handleUpdateAdditionalPaper(idx, 'paperLabel', formatCoverPaperOption(stock));
                                      handleUpdateAdditionalPaper(idx, 'gsm', stock.coverGSM || stock.gsm || '');
                                      if (stock.coverPaperSize) {
                                        handleUpdateAdditionalPaper(idx, 'details', stock.coverPaperSize);
                                      }
                                      setOpenDropdownPaperIdx(null);
                                    }}
                                    className={`w-full px-4 py-2 text-left text-xs flex items-center justify-between hover:bg-sky-50 transition-colors ${paperItem.paperLabel === formatCoverPaperOption(stock) ? 'bg-sky-50/50 text-sky-700 font-bold' : 'text-gray-700'}`}
                                  >
                                    <div className="flex items-center gap-3 min-w-0">
                                      <FileText size={14} className={paperItem.paperLabel === formatCoverPaperOption(stock) ? 'text-sky-500' : 'text-gray-300'} />
                                      <span className="truncate">
                                        {(stock.coverPartyName || stock.partyName) && <span className="font-bold mr-1">{(stock.coverPartyName || stock.partyName)} -</span>}
                                        {getCoverPaperLabel(stock)}{' '}
                                        <span className="text-[10px] text-gray-500">
                                          ({stock.coverGSM || stock.gsm} GSM)
                                        </span>
                                        {stock.coverPaperSize && (
                                          <span className="text-[10px] font-bold text-sky-600 ml-1">
                                            · {stock.coverPaperSize}
                                          </span>
                                        )}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0 ml-2">
                                      {(() => {
                                        const sQty = (Number(stock.coverQuantity) > 0 ? Number(stock.coverQuantity) : Number(stock.quantity)) || 0;
                                        return (
                                          <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${sQty > 0
                                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                              : 'bg-red-50 text-red-500 border border-red-200'
                                            }`}>
                                            {sQty.toLocaleString()} Sheets
                                          </span>
                                        );
                                      })()}
                                      {paperItem.paperLabel === formatCoverPaperOption(stock) && <div className="w-1.5 h-1.5 rounded-full bg-sky-500" />}
                                    </div>
                                  </button>
                                ))
                            ) : (
                              <div className="px-4 py-2 text-xs text-gray-400 italic">No paper stocks found</div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col">
                      <label className="text-xs font-bold text-gray-500 mb-1">Paper GSM</label>
                      <input
                        type="text"
                        value={paperItem.gsm}
                        onChange={(e) => handleUpdateAdditionalPaper(idx, 'gsm', e.target.value)}
                        className="h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent transition-all"
                        placeholder="e.g. 350, 250"
                      />
                    </div>

                    <div className="flex flex-col">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-gray-500">Paper count</label>
                        {extraStockQty !== null && (
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${extraStockQty <= 0
                              ? 'bg-red-50 text-red-600 border border-red-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            }`}>
                            Stock: {extraStockQty.toLocaleString()}
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={paperItem.quantity === 0 ? '' : paperItem.quantity}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^0-9]/g, '');
                          if (raw === '') {
                            handleUpdateAdditionalPaper(idx, 'quantity', '');
                            return;
                          }
                          const num = parseInt(raw, 10) || 0;
                          if (extraStockQty !== null && num > extraStockQty) {
                            handleUpdateAdditionalPaper(idx, 'quantity', extraStockQty);
                          } else {
                            handleUpdateAdditionalPaper(idx, 'quantity', num);
                          }
                        }}
                        className={`h-10 border rounded-lg px-4 focus:outline-none focus:ring-2 transition-all ${extraStockQty !== null && Number(paperItem.quantity) > extraStockQty
                            ? 'border-red-400 focus:ring-red-400'
                            : 'border-gray-200 focus:ring-sky-500'
                          }`}
                        placeholder="Enter paper count..."
                      />
                      {extraStockQty !== null && (
                        <div className="flex items-center justify-between mt-1 text-[11px] font-semibold">
                          <span className="text-gray-400">Remaining:</span>
                          <span className={
                            (extraStockQty - (Number(paperItem.quantity) || 0)) <= 0
                              ? 'text-red-500 font-bold'
                              : 'text-sky-600 font-bold'
                          }>
                            {Math.max(0, extraStockQty - (Number(paperItem.quantity) || 0)).toLocaleString()} Sheets
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col">
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-gray-500">Paper Details</label>
                        <button
                          type="button"
                          onClick={() => handleRemoveAdditionalPaper(idx)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 px-2 py-0.5 rounded border border-red-200 transition-colors"
                          title="Remove this paper row"
                        >
                          <Trash2 size={12} />
                          <span>Remove</span>
                        </button>
                      </div>
                      <input
                        type="text"
                        value={paperItem.details}
                        onChange={(e) => handleUpdateAdditionalPaper(idx, 'details', e.target.value)}
                        className="h-10 border border-gray-200 rounded-lg px-4 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent transition-all"
                        placeholder="e.g. Size, Type"
                      />
                    </div>
                  </div>
                );
              })}
            </div>

          </div>          {/* Section 6: Finishing Details */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 relative pt-10">
            <div className="absolute top-0 left-6 -translate-y-1/2 bg-amber-600 text-white px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold shadow-sm">
              Finishing Processes
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {/* 1. Binding */}
              <div className="flex flex-col gap-2">
                <div className="flex flex-col">
                  <label className="text-sm font-bold text-gray-800 mb-1">Binding</label>
                  <select
                    name="finishingBinding"
                    value={finishingBinding}
                    onChange={(e) => {
                      setFinishingBinding(e.target.value);
                      if (!e.target.value) setFinishingBindingQty('');
                    }}
                    className="h-10 border border-gray-200 rounded-lg px-4 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent transition-all text-sm"
                  >
                    <option value="">Select Binding</option>
                    <option value="Center pin">Center pin</option>
                    <option value="Pin glu">Pin glu</option>
                    <option value="viro">viro</option>
                    <option value="Spiral">Spiral</option>
                    <option value="Stics glu">Stics glu</option>
                    <option value="Folding">Folding</option>
                  </select>
                </div>
                {finishingBinding && (
                  <div className="flex flex-col animate-in fade-in slide-in-from-top-1 duration-200">
                    <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">Quantity</label>
                    <input
                      type="number"
                      name="finishingBindingQty"
                      value={finishingBindingQty}
                      onChange={(e) => setFinishingBindingQty(e.target.value)}
                      placeholder="e.g. 500"
                      className="h-9 border border-gray-200 rounded-lg px-3 bg-gray-50 focus:outline-none focus:ring-2 focus:ring-amber-500 transition-all text-sm"
                    />
                  </div>
                )}
              </div>

              {/* 2. Die cutting */}
              <div className="flex flex-col gap-2">
                <div className="flex flex-col">
                  <label className="text-sm font-bold text-gray-800 mb-1">Die cutting</label>
                  <select
                    name="finishingDieCutting"
                    value={finishingDieCutting}
                    onChange={(e) => {
                      setFinishingDieCutting(e.target.value);
                      if (!e.target.value) setFinishingDieCuttingQty('');
                    }}
                    className="h-10 border border-gray-200 rounded-lg px-4 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent transition-all text-sm"
                  >
                    <option value="">Select Die cutting</option>
                    <option value="Old Die">Old Die</option>
                    <option value="New Die">New Die</option>
                    <option value="Foil">Foil</option>
                  </select>
                </div>
                {finishingDieCutting && (
                  <div className="flex flex-col animate-in fade-in slide-in-from-top-1 duration-200">
                    <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">Quantity</label>
                    <input
                      type="number"
                      name="finishingDieCuttingQty"
                      value={finishingDieCuttingQty}
                      onChange={(e) => setFinishingDieCuttingQty(e.target.value)}
                      placeholder="e.g. 500"
                      className="h-9 border border-gray-200 rounded-lg px-3 bg-gray-50 focus:outline-none focus:ring-2 focus:ring-amber-500 transition-all text-sm"
                    />
                  </div>
                )}
              </div>

              {/* 3. Drip off / Aqua */}
              <div className="flex flex-col gap-2">
                <div className="flex flex-col">
                  <label className="text-sm font-bold text-gray-800 mb-1">Drip off / Aqua</label>
                  <select
                    name="finishingDripOff"
                    value={finishingDripOff}
                    onChange={(e) => {
                      setFinishingDripOff(e.target.value);
                      if (!e.target.value) setFinishingDripOffQty('');
                    }}
                    className="h-10 border border-gray-200 rounded-lg px-4 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent transition-all text-sm"
                  >
                    <option value="">Select Drip off / Aqua</option>
                    <option value="New FL">New FL</option>
                    <option value="Old FL">Old FL</option>
                    <option value="Full UV">Full UV</option>
                    <option value="Aquas Copy">Aquas Copy</option>
                  </select>
                </div>
                {finishingDripOff && (
                  <div className="flex flex-col animate-in fade-in slide-in-from-top-1 duration-200">
                    <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">Quantity</label>
                    <input
                      type="number"
                      name="finishingDripOffQty"
                      value={finishingDripOffQty}
                      onChange={(e) => setFinishingDripOffQty(e.target.value)}
                      placeholder="e.g. 500"
                      className="h-9 border border-gray-200 rounded-lg px-3 bg-gray-50 focus:outline-none focus:ring-2 focus:ring-amber-500 transition-all text-sm"
                    />
                  </div>
                )}
              </div>

              {/* 4. Lamination */}
              <div className="flex flex-col gap-2">
                <div className="flex flex-col">
                  <label className="text-sm font-bold text-gray-800 mb-1">Lamination</label>
                  <select
                    name="finishingLamination"
                    value={finishingLamination}
                    onChange={(e) => {
                      setFinishingLamination(e.target.value);
                      if (!e.target.value) setFinishingLaminationQty('');
                    }}
                    className="h-10 border border-gray-200 rounded-lg px-4 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500 focus:border-transparent transition-all text-sm"
                  >
                    <option value="">Select Lamination</option>
                    <option value="MATT">MATT</option>
                    <option value="GLOSS">GLOSS</option>
                    <option value="THERMAL MATT">THERMAL MATT</option>
                    <option value="THERMAL GLOSS">THERMAL GLOSS</option>
                    <option value="THERMAL MATT + UV">THERMAL MATT + UV</option>
                    <option value="MATT + UV">MATT + UV</option>
                    <option value="THERMAL MATT">THERMAL MATT + UV</option>
                    <option value="THERMAL MATT">MATT + UV</option>
                    <option value="VELVET">VELVET</option>
                  </select>
                </div>
                {finishingLamination && (
                  <div className="flex flex-col animate-in fade-in slide-in-from-top-1 duration-200">
                    <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1">Quantity</label>
                    <input
                      type="number"
                      name="finishingLaminationQty"
                      value={finishingLaminationQty}
                      onChange={(e) => setFinishingLaminationQty(e.target.value)}
                      placeholder="e.g. 500"
                      className="h-9 border border-gray-200 rounded-lg px-3 bg-gray-50 focus:outline-none focus:ring-2 focus:ring-amber-500 transition-all text-sm"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>          {/* Section 7: Time Period */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 relative pt-10">
            <div className="absolute top-0 left-6 -translate-y-1/2 bg-rose-600 text-white px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold shadow-sm">
              Time Period
            </div>

            <div className="max-w-xs">
              <label className="text-sm font-medium text-gray-700 mb-1 block">
                Expected completion time (in days)
              </label>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  name="completionDays"
                  min="1"
                  defaultValue={editData?.completionDays ?? ''}
                  className={fieldClass}
                  placeholder="e.g. 7"
                />
                <span className="text-sm font-semibold text-gray-600 shrink-0">Days</span>
              </div>
            </div>
          </div>          {/* Section 8: Remarks */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-6 relative pt-10">
            <div className="absolute top-0 left-6 -translate-y-1/2 bg-teal-600 text-white px-4 py-1.5 rounded-full text-xs sm:text-sm font-semibold shadow-sm">
              Remarks
            </div>

            <div className="w-full">
              <label className="text-sm text-gray-700 mb-2 block font-semibold tracking-wide">Remarks</label>
              <textarea
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="w-full h-40 border border-gray-200 rounded-xl px-4 py-4 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent transition-all resize-none shadow-sm text-sm"
                placeholder="Enter any extra instructions or remarks here..."
              ></textarea>
            </div>
          </div>
        </div>

        {/* Edit & Revision History box - displays every edit with date, time, and user */}
        {editData && (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-4 sm:p-5 mt-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-gray-100 pb-3 mb-3">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-blue-50 text-blue-600">
                  <History size={18} />
                </span>
                <div>
                  <h4 className="text-sm font-bold text-gray-800 flex items-center gap-2">
                    Edit History
                    <span className="bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-full text-xs font-semibold">
                      {editEvents.length} {editEvents.length === 1 ? 'Edit' : 'Edits'}
                    </span>
                  </h4>
                  <p className="text-xs text-gray-500">Is job card ko kab kab edit kiya gaya tha uski puri history</p>
                </div>
              </div>
              {editEvents.length > 0 && (
                <span className="self-start sm:self-center text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg flex items-center gap-1.5">
                  <Clock size={13} className="text-emerald-600" />
                  Last Edited: {formatHistoryDateTime(editEvents[editEvents.length - 1].timestamp).date} at {formatHistoryDateTime(editEvents[editEvents.length - 1].timestamp).time}
                </span>
              )}
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {/* Created baseline entry */}
              {editData.createdAt && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs py-2 px-3 bg-gray-50/80 rounded-xl border border-gray-100 gap-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="w-2 h-2 rounded-full bg-gray-400 shrink-0"></span>
                    <span className="font-bold text-gray-700 uppercase tracking-wide text-[10px] bg-gray-200 px-1.5 py-0.5 rounded">
                      Created
                    </span>
                    <span className="text-gray-500 text-[11px]">by</span>
                    <span className="font-semibold text-gray-800 bg-white px-2 py-0.5 rounded border border-gray-200 text-[11px]">
                      {editData.createdBy || 'Admin'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-gray-500 font-mono text-[11px] shrink-0">
                    <Clock size={12} className="text-gray-400" />
                    <span>{formatHistoryDateTime(editData.createdAt).date}, {formatHistoryDateTime(editData.createdAt).time}</span>
                  </div>
                </div>
              )}

              {/* List of edits */}
              {editEvents.length === 0 ? (
                <div className="py-2.5 px-3 text-xs text-gray-400 italic bg-gray-50/40 rounded-xl border border-dashed border-gray-200 text-center">
                  Abhi tak koi edit nahi kiya gaya hai. "Update Job Card" karne par yahan date aur time ki line aa jayegi.
                </div>
              ) : (
                editEvents.map((evt, idx) => {
                  const dt = formatHistoryDateTime(evt.timestamp);
                  const isLatest = idx === editEvents.length - 1;
                  return (
                    <div
                      key={idx}
                      className={`flex flex-col sm:flex-row sm:items-center justify-between text-xs py-2 px-3 rounded-xl border transition-all gap-1.5 ${isLatest
                          ? 'bg-amber-50/80 border-amber-300 text-amber-950 font-medium shadow-xs'
                          : 'bg-white border-gray-200/80 text-gray-700'
                        }`}
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${isLatest ? 'bg-amber-500 ring-2 ring-amber-200' : 'bg-blue-400'
                            }`}
                        ></span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wide ${isLatest
                              ? 'bg-amber-100 text-amber-900 border border-amber-300'
                              : 'bg-blue-100 text-blue-800 border border-blue-200'
                            }`}
                        >
                          Edited #{idx + 1} {isLatest && '(Latest)'}
                        </span>
                        <span className="text-gray-400 text-[11px]">by</span>
                        <span className="font-semibold bg-white px-2 py-0.5 rounded border border-gray-200 text-[11px] text-gray-800">
                          {evt.userName || editData.createdBy || 'Admin'}
                        </span>
                        {evt.details && evt.details !== 'Edited job card details' && (
                          <span className="text-[11px] text-gray-500 italic">({evt.details})</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 font-mono text-[11px] shrink-0 text-gray-600">
                        <Clock size={12} className={isLatest ? 'text-amber-600' : 'text-gray-400'} />
                        <span className="font-semibold">{dt.date}, {dt.time}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        <div className="mt-8 flex flex-col sm:flex-row items-center justify-end gap-3">
          {editData && isUpdatedSuccess ? (
            <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-4 p-4 bg-emerald-50 border border-emerald-200 rounded-2xl shadow-sm">
              <div className="flex items-center gap-2.5 text-emerald-800">
                <CheckCircle2 size={22} className="text-emerald-600 shrink-0" />
                <div>
                  <p className="text-sm font-bold">Job Card Updated Successfully!</p>
                  <p className="text-xs text-emerald-600">Aap yahan se direct print kar sakte hain ya wapas list par ja sakte hain.</p>
                </div>
              </div>

              <div className="flex items-center gap-3 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => navigate('/job-card-list')}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-white hover:bg-gray-100 text-gray-700 font-semibold text-sm rounded-xl border border-gray-300 shadow-sm transition-all focus:outline-none"
                >
                  <ArrowLeft size={16} />
                  Back
                </button>
                <button
                  type="button"
                  onClick={handleOpenPrint}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-green-600 hover:bg-green-700 text-white font-semibold text-sm rounded-xl shadow-md hover:shadow-lg transition-all focus:outline-none"
                >
                  <Printer size={16} />
                  Print
                </button>
              </div>
            </div>
          ) : (
            <button
              type="submit"
              disabled={isSaving}
              className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold px-8 py-3 rounded-xl shadow-md hover:shadow-lg transition-all focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 flex items-center justify-center gap-2"
            >
              {isSaving && <Loader2 size={18} className="animate-spin" />}
              {editData ? 'Update Job Card' : 'Save Job Card'}
            </button>
          )}
        </div>
      </form>

      {showPrintPreview && previewData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 overflow-y-auto print-modal-overlay">
          <div className="bg-white border border-gray-300 w-full max-w-4xl relative max-h-[95vh] flex flex-col shadow-xl print-modal-shell">
            <div className="p-4 border-b flex justify-between items-center bg-white no-print">
              <h2 className="text-lg font-bold text-gray-800">Job Card Print Preview</h2>
              <button type="button" onClick={() => setShowPrintPreview(false)} className="p-1 hover:bg-gray-100 rounded-full">
                <X size={20} />
              </button>
            </div>
            <div className="p-6 overflow-y-auto grow a4-page-container bg-gray-50">
              <div id="printable-inner" className="bg-white w-full shadow-none tax-invoice-print-page">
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
                                <b>{previewData.partyName || '-'}</b>
                              </span>
                            </p>
                          </div>
                          <div className="flex flex-col items-end justify-between h-full pt-1 shrink-0">
                            <div className="job-card-doc-badge bg-blue-600 text-white px-5 py-1 rounded-md text-[13px] font-black uppercase tracking-widest">
                              JOB CARD
                            </div>
                            <div className="mt-3 bg-white border border-gray-300 rounded px-2.5 py-1 text-right shadow-xs">
                              <span className="text-[10px] font-bold text-gray-700 mr-1.5 uppercase tracking-wider">Job Date:</span>
                              <span className="text-[12px] font-black text-black">{fmtTaxDate(previewData.jobDate)}</span>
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
                                <td className="align-top tax-field-value pr-2 p-0 font-bold">{previewData.jobNumber}</td>
                                <td className="align-top tax-field-label whitespace-nowrap pl-2 p-0">Item Size</td>
                                <td className="align-top tax-field-colon text-center p-0">:</td>
                                <td className="align-top tax-field-value p-0 font-bold">{previewData.pageSize || '-'}</td>
                              </tr>
                              <tr>
                                <td className="align-top tax-field-label whitespace-nowrap p-0">Item Name</td>
                                <td className="align-top tax-field-colon text-center p-0">:</td>
                                <td className="align-top tax-field-value pr-2 p-0 font-bold">{previewData.jobName || '-'}</td>
                                <td className="align-top tax-field-label whitespace-nowrap pl-2 p-0">Color Detail</td>
                                <td className="align-top tax-field-colon text-center p-0">:</td>
                                <td className="align-top tax-field-value p-0 font-bold">{previewData.printingType || '-'}</td>
                              </tr>
                              <tr>
                                <td className="align-top tax-field-label whitespace-nowrap p-0">Printing Qty</td>
                                <td className="align-top tax-field-colon text-center p-0">:</td>
                                <td colSpan={4} className="align-top tax-field-value p-0 font-bold">
                                  {formatPrintingQtyDisplay(previewData)}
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
                            ['Compose', previewData.compose || 'No'],
                            ['Design', previewData.design || 'No'],
                            ['Digital Printout', previewData.digitalPrintout || 'No'],
                            ['Printout Remark', previewData.digitalPrintoutRemark || '-'],
                            ['Paper Source', previewData.paperSource || 'Company paper'],
                            ['Paper Type', previewData.paper || '-'],
                          ]} />
                        </div>
                      </td>
                      <td colSpan={6} className="tax-cell align-top p-0">
                        <div className="tax-blue job-card-section-title text-center py-1 px-2">Plate Details</div>
                        <div className="job-card-section-body p-1.5">
                          <TaxFieldsTable rows={[
                            ['Plate Type', previewData.plateType || 'New'],
                            ['Plate Size', (() => {
                              if (previewData.plateDetails) {
                                try {
                                  const details = JSON.parse(previewData.plateDetails);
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
                                  const sizes = previewData.plateSize.split(',').map(s => s.trim()).filter(Boolean);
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
                              return previewData.plateSize || '-';
                            })()],
                            ...(previewData.plateType === 'Old' || previewData.plateType === 'Both' || previewData.plateType === 'Old Plate'
                              ? [['Plate Used', previewData.plateUseCount || '-']]
                              : []),
                            ['Plate Qty', previewData.plateQty ?? 0],
                            ['Print Side', previewData.printSheet || 'Single Side'],
                          ]} />
                        </div>
                      </td>
                    </tr>

                    <tr>
                      <td colSpan={12} className="tax-cell align-top p-0">
                        <div className="tax-blue job-card-section-title text-center py-1 px-2">Paper &amp; Stock</div>
                        <div className="job-card-section-body p-1.5">
                          <TaxFieldsTable rows={getPaperStockRows(previewData)} />
                        </div>
                      </td>
                    </tr>



                    {(() => {
                      const finishingRows = getFinishingProcessRows(previewData);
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
                            {previewData.notes?.trim()
                              ? previewData.notes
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
                            const attachments = previewData.jobAttachments || [];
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
                                        onClick={() => setPreviewAttachmentModal(attachment)}
                                        className="cursor-pointer transition-transform hover:scale-105"
                                        title="Click to view full preview"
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
            <div className="p-4 border-t bg-white flex justify-end gap-3 no-print">
              <button
                type="button"
                onClick={() => setShowPrintPreview(false)}
                className="px-4 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded hover:bg-gray-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded transition-all shadow-md active:scale-95"
              >
                <Printer size={16} />
                Print
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Add Stock Modal */}
      {isAddStockModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-gray-100 animate-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center px-6 py-4 bg-sky-50 border-b border-sky-100">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-sky-600 text-white rounded-lg">
                  <Layers size={18} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-800">Add New Paper Stock</h3>
                  <p className="text-xs font-semibold text-sky-600">
                    Source: <span className="uppercase font-black">{paperSource || 'Company paper'}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAddStockModalOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-white rounded-full transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleQuickAddPaperStock} className="p-6 space-y-4">
              <div>
                <label className="block text-[11px] font-black uppercase text-gray-500 mb-1 tracking-wider">
                  Party Name (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Dhanraj Advertising"
                  value={newStockForm.partyName}
                  onChange={(e) => setNewStockForm({ ...newStockForm, partyName: e.target.value })}
                  className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[11px] font-black uppercase text-gray-500 mb-1 tracking-wider">
                    Paper Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Art Paper, Maflito"
                    value={newStockForm.paperName}
                    onChange={(e) => setNewStockForm({ ...newStockForm, paperName: e.target.value })}
                    className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black uppercase text-gray-500 mb-1 tracking-wider">
                    Paper Supplier
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Jain Brothers"
                    value={newStockForm.paperSupplier}
                    onChange={(e) => setNewStockForm({ ...newStockForm, paperSupplier: e.target.value })}
                    className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] font-black uppercase text-gray-500 mb-1 tracking-wider">
                    GSM
                  </label>
                  <input
                    type="number"
                    placeholder="e.g. 157, 300"
                    value={newStockForm.gsm}
                    onChange={(e) => setNewStockForm({ ...newStockForm, gsm: e.target.value })}
                    className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black uppercase text-gray-500 mb-1 tracking-wider">
                    Initial Sheets
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="e.g. 500, 2000"
                    value={newStockForm.quantity}
                    onChange={(e) => setNewStockForm({ ...newStockForm, quantity: e.target.value })}
                    className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black uppercase text-gray-500 mb-1 tracking-wider">
                    Size
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 23x36, 12x18"
                    value={newStockForm.paperSize}
                    onChange={(e) => setNewStockForm({ ...newStockForm, paperSize: e.target.value })}
                    className="w-full h-10 px-3 border border-gray-200 rounded-lg text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-transparent"
                  />
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsAddStockModalOpen(false)}
                  disabled={addingStockLoading}
                  className="px-4 py-2 text-xs font-bold uppercase text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addingStockLoading}
                  className="px-5 py-2 text-xs font-black uppercase tracking-wider text-white bg-sky-600 hover:bg-sky-700 rounded-lg shadow-sm flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {addingStockLoading ? (
                    <>
                      <Loader2 size={14} className="animate-spin" /> Saving...
                    </>
                  ) : (
                    'Add Stock & Select'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Attachment Image Full Preview Modal */}
      {previewAttachmentModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200"
          onClick={() => setPreviewAttachmentModal(null)}
        >
          <div
            className="relative max-w-4xl max-h-[90vh] w-full bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-100 bg-gray-50/80">
              <div className="flex items-center gap-2 overflow-hidden">
                <span className="p-1.5 rounded-lg bg-blue-100 text-blue-600">
                  <ZoomIn size={18} />
                </span>
                <h3 className="text-sm font-bold text-gray-900 truncate" title={previewAttachmentModal.name}>
                  {previewAttachmentModal.name}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                {previewAttachmentModal.dataUrl && (
                  <a
                    href={previewAttachmentModal.dataUrl}
                    download={previewAttachmentModal.name || 'attachment'}
                    className="p-1.5 rounded-lg text-gray-500 hover:text-blue-600 hover:bg-gray-100 transition-colors"
                    title="Download / Open Full"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Download size={18} />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewAttachmentModal(null)}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
                  title="Close (Esc)"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Modal Body / Image */}
            <div className="p-4 flex items-center justify-center bg-gray-900/5 min-h-75 max-h-[calc(90vh-65px)] overflow-auto">
              {previewAttachmentModal.type?.startsWith('image/') || (previewAttachmentModal.dataUrl && !previewAttachmentModal.dataUrl.startsWith('data:application/pdf')) ? (
                <img
                  src={previewAttachmentModal.dataUrl}
                  alt={previewAttachmentModal.name}
                  className="max-h-[75vh] w-auto max-w-full rounded-lg object-contain shadow-md"
                />
              ) : (
                <div className="p-10 flex flex-col items-center justify-center text-center">
                  <FileText size={64} className="text-gray-400 mb-3" />
                  <p className="text-base font-semibold text-gray-700">{previewAttachmentModal.name}</p>
                  <a
                    href={previewAttachmentModal.dataUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-bold shadow hover:bg-blue-700 transition-colors"
                  >
                    <ExternalLink size={16} /> Open PDF in new tab
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
