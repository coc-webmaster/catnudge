import React, { useState, useEffect } from 'react';
import Papa from 'papaparse';
import { 
  Upload, 
  Download, 
  Share2, 
  Check, 
  RefreshCw, 
  Camera, 
  FileText, 
  CheckCircle2, 
  Clock, 
  Sparkles, 
  Search, 
  Eye, 
  FileSpreadsheet,
  X,
  RotateCcw,
  PartyPopper,
  ArrowRight,
  Users,
  Building,
  Trash2,
  Lock,
  LogOut
} from 'lucide-react';

import ExportModal from './components/ExportModal';
import ShareModal from './components/ShareModal';

const CATEGORY_OPTIONS = [
  'Office Supplies',
  'Meals & Entertainment',
  'Travel & Lodging',
  'Software & Subscriptions',
  'Professional Services',
  'Vehicle & Gas',
  'Utilities & Rent',
  'Equipment & Hardware',
  'Personal / Non-Business',
  'Other / Need Advice'
];

export default function App() {
  const [isClientPortal] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return Boolean(params.get('token'));
  });

  const [view, setView] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('token') ? 'client' : 'dashboard';
  });

  const [hasSubmittedFinalBatch, setHasSubmittedFinalBatch] = useState(false);

  const [workspaceKey, setWorkspaceKey] = useState(() =>
    localStorage.getItem('catnudge_workspace_key') || ''
  );
  const [isUnlocked, setIsUnlocked] = useState(() =>
    Boolean(localStorage.getItem('catnudge_workspace_key'))
  );
  const [workspaceInput, setWorkspaceInput] = useState(() =>
    localStorage.getItem('catnudge_workspace_key') || ''
  );

  const getBookkeeperHeaders = (extra = {}) => ({
    ...extra,
    ...(workspaceKey ? { 'X-Workspace-Key': workspaceKey } : {}),
  });

  const [clientName, setClientName] = useState('');
  const [activeBatchToken, setActiveBatchToken] = useState(null);

  const [transactions, setTransactions] = useState([]);
  const [activeClientTxnId, setActiveClientTxnId] = useState(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState(null);

  const [clientBatches, setClientBatches] = useState([]);
  const [showBatchDrawer, setShowBatchDrawer] = useState(false);
  const [activeLightboxUrl, setActiveLightboxUrl] = useState(null);

  const [isParsing, setIsParsing] = useState(false);
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlToken = params.get('token');

    if (urlToken) {
      setActiveBatchToken(urlToken);
      setView('client');
      fetchBatchFromApi(urlToken);
      return;
    }

    const savedToken = localStorage.getItem('catnudge_last_token');
    if (savedToken) {
      setActiveBatchToken(savedToken);
      fetchBatchFromApi(savedToken);
    }
    if (isUnlocked) {
      fetchClientBatches();
    }
  }, [isUnlocked]);

  useEffect(() => {
    if (!isClientPortal && isUnlocked && view === 'dashboard') {
      const interval = setInterval(() => {
        fetchClientBatches();
        if (activeBatchToken) {
          fetchBatchFromApi(activeBatchToken, true);
        }
      }, 10000);
      return () => clearInterval(interval);
    }
  }, [isClientPortal, isUnlocked, view, activeBatchToken]);

  const fetchClientBatches = async (overrideKey = null) => {
    if (isClientPortal) return;
    const keyToUse = overrideKey !== null ? overrideKey : workspaceKey;
    try {
      const res = await fetch(`/api/batches?_t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          ...(keyToUse ? { 'X-Workspace-Key': keyToUse } : {}),
        },
      });
      const data = await res.json();

      if (res.ok && data.batches) {
        setClientBatches(data.batches);
      } else {
        console.warn("API /api/batches returned error:", data.error || res.statusText);
      }
    } catch (err) {
      console.warn("Failed to fetch client batches:", err.message);
    }
  };

  const handleWorkspaceUnlock = (e) => {
    e.preventDefault();
    const cleaned = workspaceInput.trim();
    if (!cleaned) return;
    localStorage.setItem('catnudge_workspace_key', cleaned);
    setWorkspaceKey(cleaned);
    setIsUnlocked(true);
    fetchClientBatches(cleaned);
  };

  const handleWorkspaceLock = () => {
    localStorage.removeItem('catnudge_workspace_key');
    setWorkspaceKey('');
    setWorkspaceInput('');
    setIsUnlocked(false);
    setShowBatchDrawer(false);
    setClientBatches([]);
  };

  const fetchBatchFromApi = async (token, isBackground = false) => {
    try {
      const res = await fetch(`/api/batch?token=${token}&_t=${Date.now()}`, {
        cache: 'no-store'
      });
      if (res.ok) {
        const data = await res.json();
        if (data.transactions) {
          const cleanedTxns = data.transactions.map(t => ({
            ...t,
            amount: Number(t.amount) || 0,
            client_note: t.client_note || '',
            selected_category: t.selected_category || null,
            receipt_url: t.receipt_url || null
          }));

          setTransactions(cleanedTxns);
          if (data.client_name) setClientName(data.client_name);

          if (!isBackground) {
            const firstPending = cleanedTxns.find(t => t.status === 'pending') || cleanedTxns[0];
            if (firstPending) {
              setActiveClientTxnId(firstPending.id);
              setPreviewBlobUrl(firstPending.receipt_url || null);
            }
          }
        }
      }
    } catch (err) {
      if (!isBackground) console.log("Using local transaction state fallback:", err.message);
    }
  };

  const handleSelectBatch = (token) => {
    setHasSubmittedFinalBatch(false);
    setPreviewBlobUrl(null);
    setActiveBatchToken(token);
    localStorage.setItem('catnudge_last_token', token);
    fetchBatchFromApi(token);
    setShowBatchDrawer(false);
  };

  const handleDeleteBatch = async (token, e) => {
    e.stopPropagation();
    if (!confirm("Are you sure you want to delete this client batch?")) return;

    try {
      const res = await fetch(`/api/delete-batch?token=${token}`, {
        method: 'POST',
        headers: getBookkeeperHeaders(),
      });
      if (res.ok) {
        if (activeBatchToken === token) {
          handleNewBatch();
        }
        await fetchClientBatches();
      } else {
        const data = await res.json().catch(() => ({}));
        alert("Unable to delete batch: " + (data.error || res.statusText));
      }
    } catch (err) {
      console.warn("Failed to delete batch:", err.message);
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;

    const defaultName = file.name.replace(/\.csv$/i, '').replace(/[^a-zA-Z0-9 ]/g, ' ').trim();
    const inputName = prompt("Enter Client / Company Name for this batch:", defaultName || clientName);
    if (inputName === null) return;

    const finalClientName = inputName.trim() || defaultName || 'New Client';
    setClientName(finalClientName);
    setHasSubmittedFinalBatch(false);
    setPreviewBlobUrl(null);

    setIsParsing(true);
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        const parsedTxns = results.data.map((row, index) => {
          const rawAmount = row.Amount || row.amount || row.Transaction_Amount || '0';
          const cleanAmount = parseFloat(String(rawAmount).replace(/[^0-9.-]+/g, '')) || 0;
          
          return {
            id: `txn_${Date.now()}_${index}`,
            date: row.Date || row.date || new Date().toISOString().split('T')[0],
            vendor: row.Description || row.vendor || row.Vendor || row.Payee || 'Unknown Vendor',
            amount: Math.abs(cleanAmount),
            suggested_category: 'Uncategorized',
            selected_category: null,
            client_note: '',
            receipt_url: null,
            status: 'pending'
          };
        });

        if (parsedTxns.length === 0) {
          setIsParsing(false);
          alert("No valid transaction rows found in CSV.");
          return;
        }

        setTransactions(parsedTxns);
        setActiveClientTxnId(parsedTxns[0].id);

        try {
          const res = await fetch('/api/batch', {
            method: 'POST',
            headers: getBookkeeperHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              client_name: finalClientName,
              transactions: parsedTxns
            })
          });

          const data = await res.json();
          if (res.ok && data.magicToken) {
            setActiveBatchToken(data.magicToken);
            localStorage.setItem('catnudge_last_token', data.magicToken);
            await fetchClientBatches();
          } else {
            alert("Unable to save batch: " + (data.error || "Unknown server error"));
          }
        } catch (err) {
          alert("Network error saving batch: " + err.message);
        } finally {
          setIsParsing(false);
        }
      },
      error: (err) => {
        console.error("CSV Parse Error:", err);
        alert("Failed to parse CSV file.");
        setIsParsing(false);
      }
    });
  };

  const handleImageCapture = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file || !activeClientTxnId) return;

    const targetTxnId = activeClientTxnId;
    const localBlob = URL.createObjectURL(file);
    setPreviewBlobUrl(localBlob);
    setIsUploadingImage(true);

    setTransactions(prev => prev.map(t => 
      t.id === targetTxnId ? { ...t, receipt_url: localBlob } : t
    ));

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('transaction_id', targetTxnId);

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData
      });

      const data = await res.json();
      if (res.ok && data.receiptUrl) {
        setPreviewBlobUrl(prev => (activeClientTxnId === targetTxnId ? data.receiptUrl : prev));
        setTransactions(prev => prev.map(t => 
          t.id === targetTxnId ? { ...t, receipt_url: data.receiptUrl } : t
        ));
      }
    } catch (err) {
      console.warn("Upload fallback (using local preview):", err.message);
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleSelectCategory = async (category) => {
    if (!activeClientTxnId) return;

    const targetTxn = transactions.find(t => t.id === activeClientTxnId);
    const currentNote = targetTxn?.client_note || '';

    setTransactions(prev => prev.map(t => 
      t.id === activeClientTxnId 
        ? { ...t, selected_category: category, status: 'completed' } 
        : t
    ));

    try {
      await fetch('/api/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transaction_id: activeClientTxnId,
          selected_category: category,
          client_note: currentNote
        })
      });
      if (!isClientPortal && isUnlocked) {
        fetchClientBatches();
      }
    } catch (err) {
      console.warn("Unable to save category:", err.message);
    }
  };

  const handleNoteChange = (noteText) => {
    if (!activeClientTxnId) return;

    setTransactions(prev => prev.map(t => 
      t.id === activeClientTxnId ? { ...t, client_note: noteText } : t
    ));
  };

  const handleNoteBlur = async () => {
    if (!activeClientTxnId) return;
    const targetTxn = transactions.find(t => t.id === activeClientTxnId);
    if (!targetTxn) return;

    try {
      await fetch('/api/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transaction_id: targetTxn.id,
          selected_category: targetTxn.selected_category || '',
          client_note: targetTxn.client_note || ''
        })
      });
    } catch (err) {
      console.warn("Unable to save note:", err.message);
    }
  };

  const handleNextTransaction = async () => {
    await handleNoteBlur();

    const currentIndex = transactions.findIndex(t => t.id === activeClientTxnId);
    const nextPending = transactions.find((t, idx) => idx > currentIndex && t.status === 'pending')
                     || transactions.find(t => t.status === 'pending');

    if (nextPending) {
      setActiveClientTxnId(nextPending.id);
      setPreviewBlobUrl(nextPending.receipt_url || null);
    }
  };

  const handleNewBatch = () => {
    localStorage.removeItem('catnudge_last_token');
    setHasSubmittedFinalBatch(false);
    setActiveBatchToken(null);
    setTransactions([]);
    setActiveClientTxnId(null);
    setPreviewBlobUrl(null);
    setClientName('');
  };

  const completedCount = transactions.filter(t => t.status === 'completed').length;
  const pendingCount = transactions.filter(t => t.status === 'pending').length;
  const activeTxn = transactions.find(t => t.id === activeClientTxnId) || transactions[0];

  const filteredTransactions = transactions.filter(t => {
    const matchesSearch = (t.vendor || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
                          (t.date || '').includes(searchQuery);
    const matchesStatus = statusFilter === 'all' ? true : t.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="min-h-screen bg-slate-100 text-slate-800 font-sans antialiased">
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30 shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-emerald-500 text-slate-950 font-black flex items-center justify-center rounded-xl text-lg shadow-inner">
              🐱
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-black tracking-tight text-lg leading-none">CatNudge</span>
                {!isClientPortal && (
                  <span className="bg-emerald-500/20 text-emerald-400 text-[10px] font-bold px-2 py-0.5 rounded-full border border-emerald-500/30">
                    Beta
                  </span>
                )}
              </div>
              <span className="text-[11px] text-slate-400 block font-medium">
                {isClientPortal ? 'Client Expense Review' : 'Smart Client Categorization'}
              </span>
            </div>
          </div>

          {isClientPortal ? (
            <div className="flex items-center gap-1.5 bg-slate-800 text-emerald-400 text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-700/80">
              <Lock className="w-3.5 h-3.5" />
              <span>Secure Portal</span>
            </div>
          ) : !isUnlocked ? (
            <div className="flex items-center gap-1.5 bg-slate-800 text-slate-300 text-xs font-bold px-3 py-1.5 rounded-xl border border-slate-700/80">
              <Lock className="w-3.5 h-3.5 text-emerald-400" />
              <span>Workspace Gate</span>
            </div>
          ) : (
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="bg-slate-800 p-1 rounded-xl flex items-center border border-slate-700/80">
                <button
                  onClick={() => setView('dashboard')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                    view === 'dashboard'
                      ? 'bg-emerald-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Bookkeeper</span>
                </button>
                <button
                  onClick={() => setView('client')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                    view === 'client'
                      ? 'bg-emerald-500 text-slate-950 shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Preview Portal</span>
                </button>
              </div>

              {view === 'dashboard' && (
                <>
                  <button
                    onClick={() => setShowBatchDrawer(!showBatchDrawer)}
                    className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-emerald-400 font-bold text-xs px-3.5 py-2 rounded-xl border border-slate-700 transition shadow-sm"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">Client Accounts ({clientBatches.length})</span>
                  </button>

                  <button
                    onClick={() => setIsShareOpen(true)}
                    disabled={!activeBatchToken}
                    className="flex items-center gap-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs px-3.5 py-2 rounded-xl transition shadow-sm disabled:opacity-50"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">Share Link</span>
                  </button>

                  <button
                    onClick={() => setIsExportOpen(true)}
                    disabled={transactions.length === 0}
                    className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs px-3.5 py-2 rounded-xl border border-slate-700 transition shadow-sm disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="hidden md:inline">Export CSV</span>
                  </button>

                  <button
                    onClick={handleWorkspaceLock}
                    className="flex items-center gap-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs px-3 py-2 rounded-xl border border-slate-700 transition"
                    title="Lock workspace"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </header>

      {!isClientPortal && !isUnlocked && (
        <main className="max-w-md mx-auto px-4 py-14">
          <form
            onSubmit={handleWorkspaceUnlock}
            className="bg-white rounded-2xl border border-slate-200 shadow-lg p-6 space-y-4"
          >
            <div className="w-11 h-11 bg-slate-900 text-emerald-400 rounded-xl flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg font-black text-slate-900">Bookkeeper Beta Access</h1>
              <p className="text-xs text-slate-500">
                Enter your beta workspace code to view and manage your client batches.
              </p>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Workspace Code
              </label>
              <input
                type="password"
                value={workspaceInput}
                onChange={(e) => setWorkspaceInput(e.target.value)}
                placeholder="Enter beta code"
                className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                required
              />
            </div>
            <button
              type="submit"
              className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs py-3 rounded-xl shadow transition"
            >
              Unlock Workspace
            </button>
          </form>
        </main>
      )}

      {!isClientPortal && isUnlocked && view === 'dashboard' && (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
          {showBatchDrawer && (
            <div className="bg-slate-900 text-white p-5 rounded-2xl shadow-2xl border border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Building className="w-5 h-5 text-emerald-400" />
                  <h3 className="font-bold text-base">Client Accounts & Active Batches</h3>
                </div>
                <button
                  onClick={() => setShowBatchDrawer(false)}
                  className="text-slate-400 hover:text-white p-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {clientBatches.map((b) => {
                  const isSelected = b.batch_token === activeBatchToken;
                  const pct = b.total_count > 0 ? Math.round((b.completed_count / b.total_count) * 100) : 0;

                  return (
                    <div
                      key={b.batch_token}
                      onClick={() => handleSelectBatch(b.batch_token)}
                      className={`p-4 rounded-xl text-left border cursor-pointer transition flex flex-col justify-between space-y-3 ${
                        isSelected 
                          ? 'border-emerald-500 bg-slate-800 ring-2 ring-emerald-500/30' 
                          : 'border-slate-800 bg-slate-900/60 hover:bg-slate-800/80 text-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <span className="font-black text-sm text-white block truncate">
                            {b.client_name || 'Unnamed Client'}
                          </span>
                          <span className="text-[10px] text-slate-500 block font-mono mt-0.5">
                            ID: {(b.batch_token || '').slice(0, 8)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isSelected && (
                            <span className="bg-emerald-500 text-slate-950 text-[10px] font-black px-2 py-0.5 rounded-full">
                              Active
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => handleDeleteBatch(b.batch_token, e)}
                            className="p-1 text-slate-500 hover:text-rose-400 hover:bg-slate-700/50 rounded transition"
                            title="Delete batch"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5 w-full">
                        <div className="flex justify-between text-[11px] font-semibold text-slate-400">
                          <span>{b.completed_count}/{b.total_count} Categorized</span>
                          <span>{pct}%</span>
                        </div>
                        <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
                          <div 
                            className="bg-emerald-500 h-1.5 rounded-full" 
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}

                {clientBatches.length === 0 && (
                  <div className="col-span-full py-6 text-center text-slate-500 text-xs">
                    No client batches yet. Upload a CSV to get started.
                  </div>
                )}
              </div>
            </div>
          )}

          {activeBatchToken && (
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-emerald-50 text-emerald-700 rounded-xl flex items-center justify-center font-bold">
                  <Building className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-lg font-black text-slate-900">{clientName || 'Client Batch'}</h2>
                    <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                      Active Session
                    </span>
                  </div>
                  <span className="text-xs text-slate-400 font-mono">Magic Token: {activeBatchToken}</span>
                </div>
              </div>

              <button
                onClick={() => setShowBatchDrawer(!showBatchDrawer)}
                className="text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 px-3 py-2 rounded-xl transition flex items-center gap-1.5"
              >
                <Users className="w-3.5 h-3.5 text-emerald-600" />
                <span>Switch Client</span>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Total Items</span>
                <span className="text-2xl font-extrabold text-slate-900 mt-0.5 block">{transactions.length}</span>
              </div>
              <div className="p-3 bg-slate-100 text-slate-600 rounded-xl">
                <FileText className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Needs Client Action</span>
                <span className="text-2xl font-extrabold text-amber-600 mt-0.5 block">{pendingCount}</span>
              </div>
              <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
                <Clock className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Categorized</span>
                <span className="text-2xl font-extrabold text-emerald-600 mt-0.5 block">{completedCount}</span>
              </div>
              <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
                <CheckCircle2 className="w-5 h-5" />
              </div>
            </div>
          </div>

          {transactions.length > 0 && (
            <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <div className="flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-500 animate-spin" />
                  <span>Client Categorization Progress</span>
                </div>
                <div className="flex items-center gap-3">
                  <span>{completedCount} of {transactions.length} Completed ({Math.round((completedCount / transactions.length) * 100)}%)</span>
                  <button
                    onClick={() => {
                      if (activeBatchToken) fetchBatchFromApi(activeBatchToken);
                      fetchClientBatches();
                    }}
                    className="bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold px-2.5 py-1 rounded-lg transition"
                  >
                    Sync Now
                  </button>
                </div>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                <div 
                  className="bg-emerald-500 h-2.5 rounded-full transition-all duration-500" 
                  style={{ width: `${(completedCount / transactions.length) * 100}%` }}
                />
              </div>
            </div>
          )}

          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="w-full md:w-auto flex items-center gap-2">
              <label className="flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs px-4 py-2.5 rounded-xl cursor-pointer transition shadow">
                <Upload className="w-4 h-4 text-emerald-400" />
                <span>{isParsing ? 'Uploading Batch...' : 'Upload New Client Bank CSV'}</span>
                <input
                  type="file"
                  accept=".csv"
                  disabled={isParsing}
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>

              {activeBatchToken && (
                <button
                  onClick={handleNewBatch}
                  className="bg-slate-100 hover:bg-slate-200 text-slate-700 p-2.5 rounded-xl transition"
                  title="Clear active view"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-3 w-full md:w-auto">
              <div className="relative flex-1 md:w-64">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search vendor or date..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-xs font-semibold border border-slate-200 rounded-xl px-3 py-2 bg-slate-50 text-slate-700 focus:outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending Client</option>
                <option value="completed">Categorized</option>
              </select>
            </div>
          </div>

          {transactions.length === 0 ? (
            <div className="bg-white rounded-2xl border-2 border-dashed border-slate-200 p-12 text-center space-y-3">
              <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center mx-auto">
                <Upload className="w-6 h-6" />
              </div>
              <h3 className="font-bold text-slate-900 text-base">No active CSV batch loaded</h3>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                Upload a bank statement CSV above to create a new client batch and generate a shareable magic link.
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider">
                      <th className="py-3.5 px-4">Date</th>
                      <th className="py-3.5 px-4">Vendor / Description</th>
                      <th className="py-3.5 px-4 text-right">Amount</th>
                      <th className="py-3.5 px-4">AI Suggestion</th>
                      <th className="py-3.5 px-4">Final Category</th>
                      <th className="py-3.5 px-4">Client Note / Receipt</th>
                      <th className="py-3.5 px-4 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTransactions.map((txn) => (
                      <tr key={txn.id} className="hover:bg-slate-50/80 transition">
                        <td className="py-3 px-4 font-mono text-slate-600 whitespace-nowrap">{txn.date}</td>
                        <td className="py-3 px-4 font-bold text-slate-900">{txn.vendor}</td>
                        <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                          ${Number(txn.amount || 0).toFixed(2)}
                        </td>
                        <td className="py-3 px-4 text-slate-500">
                          <span className="inline-flex items-center gap-1 bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md font-medium">
                            <Sparkles className="w-3 h-3 text-emerald-500" />
                            {txn.suggested_category}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-bold text-emerald-700">
                          {txn.selected_category || '—'}
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          <div className="flex items-center gap-2">
                            <span>{txn.client_note || '—'}</span>
                            {txn.receipt_url && (
                              <button
                                type="button"
                                onClick={() => setActiveLightboxUrl(txn.receipt_url)}
                                className="p-1 bg-emerald-100 text-emerald-800 rounded hover:bg-emerald-200 transition"
                                title="Preview Receipt Photo"
                              >
                                <Camera className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          {txn.status === 'completed' ? (
                            <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 text-[10px] font-extrabold px-2 py-0.5 rounded-full">
                              <Check className="w-3 h-3" /> Categorized
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-800 text-[10px] font-extrabold px-2 py-0.5 rounded-full">
                              <Clock className="w-3 h-3" /> Pending
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredTransactions.length === 0 && (
                      <tr>
                        <td colSpan="7" className="text-center py-8 text-slate-400 font-medium">
                          No transactions match your search filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

        </main>
      )}

      {(isClientPortal || view === 'client') && (
        <main className="max-w-md mx-auto px-4 py-6 space-y-5">
          <div className="bg-slate-900 text-white p-5 rounded-2xl shadow-xl space-y-2">
            <div className="flex items-center justify-between">
              <span className="bg-emerald-500/20 text-emerald-400 text-xs font-bold px-2.5 py-1 rounded-lg border border-emerald-500/30">
                {pendingCount === 0 && transactions.length > 0 && hasSubmittedFinalBatch ? 'All Completed 🎉' : 'Action Required'}
              </span>
              <span className="text-xs font-mono text-slate-400">
                {pendingCount} remaining
              </span>
            </div>
            <h2 className="text-xl font-black">{clientName || 'Client Batch'}</h2>
            <p className="text-xs text-slate-300">
              {pendingCount === 0 && transactions.length > 0 && hasSubmittedFinalBatch
                ? "You've categorized all items for your bookkeeper. Thank you!" 
                : "Select a category and snap a receipt photo for each item below."
              }
            </p>
          </div>

          {transactions.length > 0 && pendingCount === 0 && hasSubmittedFinalBatch ? (
            <div className="bg-emerald-50 border-2 border-emerald-500/30 rounded-2xl p-8 text-center space-y-3 shadow-lg">
              <div className="w-14 h-14 bg-emerald-500 text-slate-950 rounded-2xl flex items-center justify-center mx-auto shadow-inner">
                <PartyPopper className="w-7 h-7" />
              </div>
              <h3 className="font-black text-slate-900 text-lg">All Done!</h3>
              <p className="text-xs text-slate-600 max-w-xs mx-auto">
                Every transaction has been categorized and synced directly to your bookkeeper. You can safely close this page.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block px-1">
                  Items Queue ({completedCount}/{transactions.length} Done)
                </span>
                <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
                  {transactions.map((txn, index) => {
                    const isActive = txn.id === activeClientTxnId;
                    return (
                      <button
                        key={txn.id}
                        onClick={async () => {
                          await handleNoteBlur();
                          setActiveClientTxnId(txn.id);
                          setPreviewBlobUrl(txn.receipt_url || null);
                        }}
                        className={`shrink-0 px-3 py-2 rounded-xl border text-xs font-bold transition flex items-center gap-2 ${
                          isActive
                            ? 'border-emerald-500 bg-emerald-500 text-slate-950 shadow-md ring-2 ring-emerald-500/20'
                            : txn.status === 'completed'
                            ? 'border-slate-200 bg-white text-slate-400'
                            : 'border-slate-300 bg-white text-slate-800 hover:border-slate-400'
                        }`}
                      >
                        <span>#{index + 1}</span>
                        <span className="max-w-[100px] truncate">{txn.vendor}</span>
                        {txn.status === 'completed' && (
                          <CheckCircle2 className={`w-3.5 h-3.5 ${isActive ? 'text-slate-950' : 'text-emerald-500'}`} />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeTxn && (
                <div className="bg-white rounded-2xl border-2 border-emerald-500/30 p-5 shadow-lg space-y-5">
                  <div className="flex items-start justify-between border-b border-slate-100 pb-4">
                    <div>
                      <span className="text-xs text-slate-400 font-mono block">{activeTxn.date}</span>
                      <h3 className="text-lg font-black text-slate-900">{activeTxn.vendor}</h3>
                    </div>
                    <div className="text-right">
                      <span className="text-2xl font-black text-slate-900 font-mono">${Number(activeTxn.amount || 0).toFixed(2)}</span>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2.5">
                      Select Category
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {CATEGORY_OPTIONS.map((cat) => {
                        const isSelected = activeTxn.selected_category === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => handleSelectCategory(cat)}
                            className={`p-2.5 rounded-xl border text-left text-xs font-bold transition flex items-center justify-between ${
                              isSelected
                                ? 'border-emerald-500 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-500/20'
                                : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <span className="truncate">{cat}</span>
                            {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Note for Bookkeeper (Optional)
                    </label>
                    <input
                      key={activeTxn.id}
                      type="text"
                      placeholder="e.g. Client lunch with John"
                      value={activeTxn.client_note || ''}
                      onChange={(e) => handleNoteChange(e.target.value)}
                      onBlur={handleNoteBlur}
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Attach Receipt
                    </label>
                    
                    {activeTxn.receipt_url || previewBlobUrl ? (
                      <div className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-900 h-32 flex items-center justify-center">
                        <img 
                          src={previewBlobUrl || activeTxn.receipt_url} 
                          alt="Receipt Preview" 
                          className="object-cover w-full h-full opacity-90"
                        />
                        <label className="absolute bottom-2 right-2 bg-slate-900/80 hover:bg-slate-900 text-white p-2 rounded-lg text-xs font-bold cursor-pointer backdrop-blur transition flex items-center gap-1">
                          <Camera className="w-3.5 h-3.5 text-emerald-400" />
                          <span>{isUploadingImage ? 'Saving...' : 'Retake'}</span>
                          <input 
                            type="file" 
                            accept="image/*" 
                            capture="environment" 
                            onChange={handleImageCapture} 
                            className="hidden" 
                          />
                        </label>
                      </div>
                    ) : (
                      <label className="flex items-center justify-center gap-2 border-2 border-dashed border-slate-200 hover:border-emerald-500 p-4 rounded-xl cursor-pointer transition text-slate-600 bg-slate-50 hover:bg-emerald-50/50">
                        <Camera className="w-4 h-4 text-emerald-600" />
                        <span className="text-xs font-bold">{isUploadingImage ? 'Uploading Photo...' : 'Take Receipt Photo'}</span>
                        <input 
                          type="file" 
                          accept="image/*" 
                          capture="environment" 
                          onChange={handleImageCapture} 
                          className="hidden" 
                        />
                      </label>
                    )}
                  </div>

                  <div className="pt-2">
                    {pendingCount > 0 ? (
                      <button
                        type="button"
                        onClick={handleNextTransaction}
                        className="w-full bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs py-3.5 px-4 rounded-xl shadow-md transition flex items-center justify-center gap-2"
                      >
                        <span>Next Transaction</span>
                        <ArrowRight className="w-4 h-4 text-emerald-400" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await handleNoteBlur();
                          setHasSubmittedFinalBatch(true);
                        }}
                        className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs py-3.5 px-4 rounded-xl shadow-md transition flex items-center justify-center gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Complete & Submit</span>
                      </button>
                    )}
                  </div>

                </div>
              )}
            </>
          )}

          <footer className="pt-4 text-center text-[11px] text-slate-400 font-medium">
            🔒 Securely powered by <span className="font-bold text-slate-500">CatNudge</span>
          </footer>
        </main>
      )}

      {activeLightboxUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl overflow-hidden shadow-2xl max-w-lg w-full relative">
            <div className="bg-slate-900 text-white p-3 flex items-center justify-between">
              <span className="text-xs font-bold">Receipt Preview</span>
              <button
                onClick={() => setActiveLightboxUrl(null)}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-slate-950 flex items-center justify-center min-h-[300px]">
              <img
                src={activeLightboxUrl}
                alt="Receipt Full View"
                className="max-h-[70vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}

      {!isClientPortal && isUnlocked && (
        <>
          <ExportModal
            isOpen={isExportOpen}
            onClose={() => setIsExportOpen(false)}
            transactions={transactions}
            clientName={clientName}
          />

          <ShareModal
            isOpen={isShareOpen}
            onClose={() => setIsShareOpen(false)}
            magicToken={activeBatchToken}
            clientName={clientName}
            pendingCount={pendingCount}
          />
        </>
      )}
    </div>
  );
}