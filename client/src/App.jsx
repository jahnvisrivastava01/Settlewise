import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  Activity, ArrowLeftRight, ArrowUpRight, Check, ChevronDown,
  LayoutDashboard, LogOut, Moon, Plus, Receipt,
  Sun, Users, Wallet, X, RefreshCw, Trash2, UserPlus, ScanLine,
  Scale, Sparkles, FolderPlus, BarChart3, QrCode, Download, AlertTriangle
} from 'lucide-react';

import {
  loginWithGoogle,
  loginWithEmail,
  registerWithEmail,
  resetPassword,
  logoutFirebase
} from './firebase';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';
const GROUP_EMOJIS = ['✦', '🏠', '✈️', '🎉', '🍕', '🏔️', '🎓', '💼'];
const CHART_COLORS = ['#68803c', '#3b82f6', '#e07a5f', '#8b5cf6', '#eab308', '#14b8a6', '#ec4899'];

const WHY_PILLARS = [
  {
    tag: 'GRAPH ALGORITHM & UPI RAILS',
    title: 'Min-Cash-Flow Simplification + Instant UPI QR Payouts',
    problem: 'Circular IOUs (A → B → C → A) force redundant transfers, and manually typing UPI IDs and amounts causes mistakes.',
    solution: 'Computes net balances and uses a greedy min-cash-flow algorithm to collapse group debts into minimal transfers, paired with scannable UPI QR codes and deep links (upi://pay).'
  },
  {
    tag: 'INTEGER-PAISE PRECISION',
    title: 'Zero-Drift Arithmetic & Proportional GST Splits',
    problem: 'Floating-point math creates ₹0.01 rounding drift, while equal splits overcharge people on shared food orders.',
    solution: 'Converts all currency to integer paise during calculation, allocates GST and delivery fees in exact proportion to item subtotals, and verifies invariants via an automated test suite.'
  },
  {
    tag: 'REAL-TIME SSE & RELIABILITY',
    title: 'Live Multi-Tab Sync, Idempotency Keys & Rate Limiting',
    problem: 'Stale browser tabs, accidental double-clicks, and OCR request spikes cause duplicate bills or server slowdowns.',
    solution: 'Streams live group events over Server-Sent Events (SSE), prevents duplicate mutations with Idempotency-Key headers, and protects OCR/auth routes with sliding-window rate limits.'
  },
  {
    tag: 'OCR, ANALYTICS & AUDIT LEDGER',
    title: 'Receipt Scanning, IQR Outlier Alerts & Immutable Logs',
    problem: 'Manual bill entry is slow, anomalous expenses go unnoticed, and mutable histories allow silent tampering.',
    solution: 'Combines Tesseract.js OCR with IQR statistical outlier detection, one-click CSV statement exports, 3-tier RBAC, and PostgreSQL trigger-enforced append-only audit logs.'
  }
];

const COMPARISON_ROWS = [
  [
    'Debt Settlement & Payouts',
    'Pairwise IOUs requiring manual app switching and typing',
    'Greedy min-cash-flow simplification + one-scan UPI QR & deep links'
  ],
  [
    'Financial Precision',
    'Floating-point rounding drift and unfair equal splits on itemized bills',
    'Integer-paise arithmetic + proportional GST/delivery allocation'
  ],
  [
    'Real-Time & Reliability',
    'Manual page refreshes and duplicate entries on flaky connections',
    'Live Server-Sent Events (SSE) sync + Idempotency-Key deduplication'
  ],
  [
    'Receipt OCR & Auditing',
    'Manual item entry and no anomaly alerts or statement exports',
    'Tesseract.js OCR + IQR spending outlier detection + CSV ledger export'
  ],
  [
    'Security & Accountability',
    'Flat permissions where anyone can alter or erase past records',
    'Isolated Workspaces + Admin/Member/Viewer RBAC + immutable PostgreSQL audit trail'
  ]
];

const money = value =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2
  }).format(Number(value || 0));

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('settlewise-token') || '');
  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem('settlewise-user') || 'null'));
  const [workspaces, setWorkspaces] = useState([]);
  const [workspace, setWorkspace] = useState(null);
  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [groups, setGroups] = useState([]);
  const [group, setGroup] = useState(null);
  const [members, setMembers] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [balances, setBalances] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [settlements, setSettlements] = useState([]);
  const [activity, setActivity] = useState([]);
  const [page, setPage] = useState('Overview');
  const [theme, setTheme] = useState(() => localStorage.getItem('settlewise-theme') || 'light');
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '' });
  const [modal, setModal] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [hoveredSlice, setHoveredSlice] = useState(null);
  const [hoveredMember, setHoveredMember] = useState(null);
  const [memberForm, setMemberForm] = useState({ email: '', role: 'member' });
  const [groupForm, setGroupForm] = useState({ name: '', emoji: '✦' });
  const [workspaceName, setWorkspaceName] = useState('');
  const [upiIdInput, setUpiIdInput] = useState('');
  const [upiModalData, setUpiModalData] = useState(null);
  const [outlierWarning, setOutlierWarning] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [expenseForm, setExpenseForm] = useState({
    title: '',
    merchant: '',
    date: '',
    total: '',
    category: 'Food',
    method: 'equal',
    paidBy: '',
    tax: '0',
    delivery: '0',
    participants: [],
    exact: {},
    percentages: {},
    items: []
  });
  const [settlementForm, setSettlementForm] = useState({ fromUser: '', toUser: '', amount: '' });
  const [editForm, setEditForm] = useState({ id: '', title: '', total: '' });

  const request = useCallback(
    async (path, options = {}) => {
      const headers = {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {})
      };
      const response = await fetch(`${API}${path}`, { ...options, headers });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
      return data;
    },
    [token]
  );

  const flash = message => {
    setNotice(message);
    window.clearTimeout(flash.timer);
    flash.timer = window.setTimeout(() => setNotice(''), 3400);
  };

  const loadGroup = useCallback(
    async selected => {
      if (!selected?.id) return;
      setGroup(selected);
      setSelectedCategory('All');
      try {
        const [m, e, b, s, a] = await Promise.all([
          request(`/groups/${selected.id}/members`),
          request(`/expenses?groupId=${selected.id}`),
          request(`/groups/${selected.id}/upi-balances`),
          request(`/groups/${selected.id}/settlement-records`),
          request(`/groups/${selected.id}/activity`)
        ]);
        setMembers(m);
        setExpenses(e);
        setBalances(b.balances || []);
        setTransfers(b.transfers || []);
        setSettlements(s);
        setActivity(a);
      } catch (error) {
        flash(error.message);
      }
    },
    [request]
  );

  const loadApp = useCallback(
    async (preferredWsId = null) => {
      try {
        const [wData, g, upiProfile] = await Promise.all([
          request('/workspaces/me'),
          request('/groups'),
          request('/users/me/upi').catch(() => ({}))
        ]);
        setUpiIdInput(upiProfile?.upi_id || '');
        const wsList = wData.workspaces || (wData.id ? [wData] : []);
        setWorkspaces(wsList);
        const activeWs =
          wsList.find(x => x.id === (preferredWsId || workspace?.id)) || wData.current || wsList[0] || null;
        setWorkspace(activeWs);

        const wsGroups = activeWs ? g.filter(item => item.workspace_id === activeWs.id) : g;
        setGroups(wsGroups);
        if (wsGroups.length) {
          const current = wsGroups.find(x => x.id === group?.id) || wsGroups[0];
          await loadGroup(current);
        } else {
          setGroup(null);
          setMembers([]);
          setExpenses([]);
          setBalances([]);
          setTransfers([]);
          setSettlements([]);
          setActivity([]);
        }
      } catch (error) {
        flash(error.message);
      }
    },
    [request, loadGroup, group?.id, workspace?.id]
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('settlewise-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (token) loadApp();
  }, [token]);

  // Live Multi-User Updates via Server-Sent Events (SSE)
  useEffect(() => {
    if (!token || !group?.id) return undefined;
    const source = new EventSource(
      `${API}/groups/${group.id}/stream?token=${encodeURIComponent(token)}`
    );
    source.onmessage = event => {
      try {
        const data = JSON.parse(event.data);
        if (data.type && data.type !== 'connected') {
          loadGroup(group);
        }
      } catch {
        // Ignore keepalive frames
      }
    };
    return () => source.close();
  }, [token, group?.id, loadGroup]);

  // Real-time IQR Spending Outlier Check when total changes in Add Expense modal
  useEffect(() => {
    if (modal !== 'expense' || !group?.id || Number(expenseForm.total) <= 0) {
      setOutlierWarning(null);
      return undefined;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await request(`/groups/${group.id}/outlier-check`, {
          method: 'POST',
          body: JSON.stringify({ amount: Number(expenseForm.total) })
        });
        setOutlierWarning(res.isOutlier ? res : null);
      } catch {
        setOutlierWarning(null);
      }
    }, 320);
    return () => window.clearTimeout(timer);
  }, [modal, group?.id, expenseForm.total, request]);

  const signOut = async () => {
    await logoutFirebase().catch(() => {});
    localStorage.removeItem('settlewise-token');
    localStorage.removeItem('settlewise-user');
    setToken('');
    setUser(null);
    setWorkspace(null);
    setWorkspaces([]);
    setGroups([]);
    setGroup(null);
  };

  const completeFirebaseSession = async ({ idToken, name }) => {
    const result = await request('/auth/firebase', {
      method: 'POST',
      body: JSON.stringify({ idToken, name })
    });
    localStorage.setItem('settlewise-token', result.token);
    localStorage.setItem('settlewise-user', JSON.stringify(result.user));
    setUser(result.user);
    setToken(result.token);
  };

  const handleGoogleLogin = async () => {
    setBusy(true);
    try {
      const fb = await loginWithGoogle();
      await completeFirebaseSession(fb);
      flash('Signed in with Google.');
    } catch (error) {
      flash(error.message);
    } finally {
      setBusy(false);
    }
  };

  const submitAuth = async event => {
    event.preventDefault();
    setBusy(true);
    try {
      const fb =
        authMode === 'register'
          ? await registerWithEmail(authForm.name, authForm.email, authForm.password)
          : await loginWithEmail(authForm.email, authForm.password);
      await completeFirebaseSession(fb);
      flash(authMode === 'register' ? 'Account created via Firebase.' : 'Welcome back.');
    } catch (error) {
      flash(error.message);
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!authForm.email) {
      flash('Enter your email address above first.');
      return;
    }
    try {
      await resetPassword(authForm.email);
      flash('Password reset link sent — check your inbox or Spam folder.');
    } catch (error) {
      flash(error.message);
    }
  };

  const saveUpiId = async event => {
    event.preventDefault();
    setBusy(true);
    try {
      const updated = await request('/users/me/upi', {
        method: 'PATCH',
        body: JSON.stringify({ upiId: upiIdInput })
      });
      setUpiIdInput(updated.upi_id || '');
      if (group) await loadGroup(group);
      flash(updated.upi_id ? 'UPI ID saved for P2P payout links.' : 'UPI ID cleared.');
    } catch (error) {
      flash(error.message);
    } finally {
      setBusy(false);
    }
  };

  const openUpiModal = async transfer => {
    const fallbackUpi =
      transfer.toUpi ||
      balances.find(b => b.id === transfer.toUser)?.upi_id ||
      '';
    const upiUri = fallbackUpi
      ? `upi://pay?pa=${encodeURIComponent(fallbackUpi)}&pn=${encodeURIComponent(transfer.toName)}&am=${Number(transfer.amount).toFixed(2)}&cu=INR&tn=${encodeURIComponent(`SettleWise ${group?.name || ''}`)}`
      : '';
    const qrDataUrl = upiUri
      ? await QRCode.toDataURL(upiUri, { width: 190, margin: 1 }).catch(() => '')
      : '';
    setUpiModalData({
      ...transfer,
      toUpi: fallbackUpi,
      upiUri,
      qrDataUrl
    });
    setModal('upi-pay');
  };

  const downloadCsv = async () => {
    if (!group?.id) return;
    try {
      const res = await fetch(`${API}/groups/${group.id}/export.csv`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error('Could not export CSV statement.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${group.name.replace(/\s+/g, '_')}_statement.csv`;
      a.click();
      URL.revokeObjectURL(url);
      flash('CSV statement downloaded.');
    } catch (error) {
      flash(error.message);
    }
  };

  const createSampleDemo = async () => {
    if (!workspace?.id || !user?.id) return;
    setBusy(true);
    try {
      const created = await request('/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Weekend Getaway (Sample)',
          emoji: '✈️',
          workspaceId: workspace.id
        })
      });

      const sampleExpenses = [
        {
          title: 'Boutique Villa Stay',
          merchant: 'Coastal Stays',
          date: new Date().toISOString().slice(0, 10),
          total: 4800,
          category: 'Stay',
          method: 'equal',
          paidBy: user.id,
          participants: [user.id]
        },
        {
          title: 'Seafood Dinner + GST',
          merchant: 'Harbor Kitchen',
          date: new Date().toISOString().slice(0, 10),
          total: 1680,
          category: 'Food',
          method: 'itemized',
          paidBy: user.id,
          tax: 80,
          delivery: 0,
          participants: [user.id],
          items: [
            { name: 'Grilled Platter', quantity: 1, unitPrice: 950, assignedTo: [user.id] },
            { name: 'Woodfire Pizza', quantity: 1, unitPrice: 650, assignedTo: [user.id] }
          ]
        },
        {
          title: 'Airport Cab & Fuel',
          merchant: 'City Cabs',
          date: new Date().toISOString().slice(0, 10),
          total: 920,
          category: 'Transport',
          method: 'equal',
          paidBy: user.id,
          participants: [user.id]
        }
      ];

      for (const exp of sampleExpenses) {
        await request(`/groups/${created.id}/expenses`, {
          method: 'POST',
          body: JSON.stringify(exp)
        });
      }

      setGroups(prev => [created, ...prev]);
      await loadGroup(created);
      flash('Sample group loaded — add friends under Groups to split!');
    } catch (error) {
      flash(error.message);
    } finally {
      setBusy(false);
    }
  };

  const createWorkspace = async event => {
    event.preventDefault();
    if (!workspaceName.trim()) return;
    setBusy(true);
    try {
      const created = await request('/workspaces', {
        method: 'POST',
        body: JSON.stringify({ name: workspaceName.trim() })
      });
      setWorkspaceName('');
      setModal('');
      await loadApp(created.id);
      flash(`Switched to "${created.name}".`);
    } catch (error) {
      flash(error.message);
    } finally {
      setBusy(false);
    }
  };

  const deleteWorkspace = async () => {
    if (!workspace?.id) return;
    if (workspaces.length <= 1) {
      flash('You cannot delete your only remaining workspace.');
      return;
    }
    if (
      !window.confirm(
        `Delete "${workspace.name}"? Groups inside will be archived while audit logs stay preserved.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await request(`/workspaces/${workspace.id}`, { method: 'DELETE' });
      setWsMenuOpen(false);
      await loadApp();
      flash(`Deleted "${workspace.name}".`);
    } catch (error) {
      flash(error.message);
    } finally {
      setBusy(false);
    }
  };

  const createGroup = async event => {
    event.preventDefault();
    if (!groupForm.name.trim() || !workspace?.id) return;
    setBusy(true);
    try {
      const created = await request('/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: groupForm.name.trim(),
          emoji: groupForm.emoji || '✦',
          workspaceId: workspace.id
        })
      });
      setGroupForm({ name: '', emoji: '✦' });
      setModal('');
      setGroups(prev => [created, ...prev]);
      await loadGroup(created);
      flash('Group created.');
    } catch (error) {
      flash(error.message);
    } finally {
      setBusy(false);
    }
  };

  const createMember = async event => {
    event.preventDefault();
    if (!group) return;
    setBusy(true);
    try {
      await request(`/groups/${group.id}/members`, {
        method: 'POST',
        body: JSON.stringify(memberForm)
      });
      setMemberForm({ email: '', role: 'member' });
      setModal('');
      await loadGroup(group);
      flash('Member & role updated.');
    } catch (error) {
      flash(error.message);
    } finally {
      setBusy(false);
    }
  };

  const changeMemberRole = async (member, newRole) => {
    if (!group || member.role === newRole) return;
    try {
      await request(`/groups/${group.id}/members`, {
        method: 'POST',
        body: JSON.stringify({ userId: member.id, role: newRole })
      });
      await loadGroup(group);
      flash(`${member.name} is now ${newRole}.`);
    } catch (error) {
      flash(error.message);
    }
  };

  const openExpense = () => {
    setOutlierWarning(null);
    setIdempotencyKey(
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `exp-${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
    setExpenseForm({
      title: '',
      merchant: '',
      date: new Date().toISOString().slice(0, 10),
      total: '',
      category: 'Food',
      method: 'equal',
      paidBy: user?.id || '',
      tax: '0',
      delivery: '0',
      participants: members.map(m => m.id),
      exact: {},
      percentages: {},
      items: []
    });
    setModal('expense');
  };

  const updateExpenseField = (key, value) =>
    setExpenseForm(current => ({ ...current, [key]: value }));

  const toggleParticipant = id =>
    setExpenseForm(current => ({
      ...current,
      participants: current.participants.includes(id)
        ? current.participants.filter(x => x !== id)
        : [...current.participants, id]
    }));

  const addItem = () =>
    setExpenseForm(current => ({
      ...current,
      items: [
        ...current.items,
        { name: '', quantity: 1, unitPrice: '', assignedTo: [...current.participants] }
      ]
    }));

  const updateItem = (index, key, value) =>
    setExpenseForm(current => ({
      ...current,
      items: current.items.map((item, i) => (i === index ? { ...item, [key]: value } : item))
    }));

  const runOcr = async file => {
    if (!file) return;
    setScanning(true);
    try {
      const body = new FormData();
      body.append('receipt', file);
      const result = await request('/receipts/ocr', { method: 'POST', body });
      const fields = result.fields || {};
      const rawDate = fields.date || '';
      const dateParts = rawDate.includes('/') || rawDate.includes('-') ? rawDate.split(/[/-]/) : [];
      const normalizedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? rawDate
        : dateParts.length === 3
        ? dateParts[2].length === 4
          ? `${dateParts[2]}-${dateParts[1].padStart(2, '0')}-${dateParts[0].padStart(2, '0')}`
          : `${dateParts[2]}-${dateParts[0].padStart(2, '0')}-${dateParts[1].padStart(2, '0')}`
        : '';
      const taxTotal = (fields.taxes || []).reduce((sum, line) => {
        const amounts = String(line).match(/[0-9,]+\.\d{2}/g) || [];
        return sum + amounts.reduce((subtotal, amount) => subtotal + Number(amount.replace(/,/g, '')), 0);
      }, 0);
      setExpenseForm(current => ({
        ...current,
        title: fields.merchant || current.title,
        merchant: fields.merchant || current.merchant,
        date: normalizedDate || current.date,
        total: fields.total ?? current.total,
        tax: taxTotal ? taxTotal.toFixed(2) : current.tax,
        delivery: fields.delivery ? Number(fields.delivery).toFixed(2) : current.delivery,
        method: fields.items?.length ? 'itemized' : current.method,
        items: (fields.items || []).map(item => ({
          name: item.description,
          quantity: item.quantity || 1,
          unitPrice: item.amount,
          assignedTo: [...current.participants]
        }))
      }));
      flash('Receipt scanned — review extracted fields below.');
    } catch (error) {
      flash(error.message);
    } finally {
      setScanning(false);
    }
  };

  const createExpense = async event => {
    event.preventDefault();
    if (!group || busy) return;
    setBusy(true);
    try {
      const payload = {
        ...expenseForm,
        total: Number(expenseForm.total),
        tax: Number(expenseForm.tax || 0),
        delivery: Number(expenseForm.delivery || 0),
        participants: expenseForm.participants,
        exact: Object.fromEntries(
          Object.entries(expenseForm.exact).map(([k, v]) => [k, Number(v || 0)])
        ),
        percentages: Object.fromEntries(
          Object.entries(expenseForm.percentages).map(([k, v]) => [k, Number(v || 0)])
        ),
        items: expenseForm.items.map(item => ({
          ...item,
          quantity: Number(item.quantity || 1),
          unitPrice: Number(item.unitPrice || 0)
        }))
      };
      await request(`/groups/${group.id}/expenses`, {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
        body: JSON.stringify(payload)
      });
      setModal('');
      setOutlierWarning(null);
      await loadGroup(group);
      flash('Expense saved & balances updated.');
    } catch (error) {
      flash(error.message);
    } finally {
      setBusy(false);
    }
  };

  const markSettled = async id => {
    try {
      await request(`/settlements/${id}/settled`, { method: 'PATCH', body: JSON.stringify({}) });
      await loadGroup(group);
      flash('Settlement marked as paid.');
    } catch (error) {
      flash(error.message);
    }
  };

  const beginEdit = expense => {
    setEditForm({ id: expense.id, title: expense.title, total: String(expense.amount) });
    setModal('edit-expense');
  };

  const saveEdit = async event => {
    event.preventDefault();
    setBusy(true);
    try {
      await request(`/expenses/${editForm.id}`, {
        method: 'PUT',
        body: JSON.stringify({ title: editForm.title, total: Number(editForm.total) })
      });
      setModal('');
      await loadGroup(group);
      flash('Expense updated & logged.');
    } catch (error) {
      flash(error.message);
    } finally {
      setBusy(false);
    }
  };

  const deleteExpense = async expense => {
    if (
      !window.confirm(
        `Delete "${expense.title}" (${money(expense.amount)})? This action will be recorded in the audit log.`
      )
    ) {
      return;
    }
    try {
      await request(`/expenses/${expense.id}`, { method: 'DELETE' });
      await loadGroup(group);
      flash('Expense deleted & logged in audit trail.');
    } catch (error) {
      flash(error.message);
    }
  };

  const createSettlement = async event => {
    event.preventDefault();
    if (!group) return;
    setBusy(true);
    try {
      await request(`/groups/${group.id}/settlements`, {
        method: 'POST',
        body: JSON.stringify({ ...settlementForm, amount: Number(settlementForm.amount) })
      });
      setSettlementForm({ fromUser: '', toUser: '', amount: '' });
      setModal('');
      await loadGroup(group);
      flash('Settlement recorded.');
    } catch (error) {
      flash(error.message);
    } finally {
      setBusy(false);
    }
  };

  const deleteGroup = async () => {
    if (!group || !window.confirm(`Archive ${group.name}? Audit logs remain preserved.`)) return;
    try {
      await request(`/groups/${group.id}`, { method: 'DELETE' });
      setGroup(null);
      await loadApp();
      flash('Group archived.');
    } catch (error) {
      flash(error.message);
    }
  };

  const totalSpent = useMemo(
    () => expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0),
    [expenses]
  );

  const myBalance = useMemo(
    () => balances.find(b => b.id === user?.id)?.net || 0,
    [balances, user?.id]
  );

  const categoryStats = useMemo(() => {
    const map = new Map();
    for (const exp of expenses) {
      const cat = exp.category || 'Other';
      map.set(cat, (map.get(cat) || 0) + Number(exp.amount || 0));
    }
    return [...map.entries()]
      .map(([name, amount], idx) => ({
        name,
        amount,
        pct: totalSpent > 0 ? (amount / totalSpent) * 100 : 0,
        color: CHART_COLORS[idx % CHART_COLORS.length]
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [expenses, totalSpent]);

  const filteredExpenses = useMemo(
    () =>
      selectedCategory === 'All'
        ? expenses
        : expenses.filter(e => (e.category || 'Other') === selectedCategory),
    [expenses, selectedCategory]
  );

  const splitDiagnostic = useMemo(() => {
    const target = Number(expenseForm.total || 0);
    if (expenseForm.method === 'exact') {
      const allocated = expenseForm.participants.reduce(
        (acc, id) => acc + Number(expenseForm.exact[id] || 0),
        0
      );
      return {
        label: `Allocated ${money(allocated)} of ${money(target)}`,
        valid: Math.abs(allocated - target) < 0.01
      };
    }
    if (expenseForm.method === 'percentage') {
      const pct = expenseForm.participants.reduce(
        (acc, id) => acc + Number(expenseForm.percentages[id] || 0),
        0
      );
      return {
        label: `Total percentage: ${pct.toFixed(1)}% (target 100%)`,
        valid: Math.abs(pct - 100) < 0.05
      };
    }
    if (expenseForm.method === 'itemized') {
      const itemsSum = expenseForm.items.reduce(
        (acc, it) => acc + Number(it.quantity || 1) * Number(it.unitPrice || 0),
        0
      );
      const calc = itemsSum + Number(expenseForm.tax || 0) + Number(expenseForm.delivery || 0);
      return {
        label: `Items + Tax + Delivery: ${money(calc)} vs Total ${money(target)}`,
        valid: Math.abs(calc - target) <= 0.02
      };
    }
    return null;
  }, [expenseForm]);

  const myRole =
    members.find(member => member.id === user?.id)?.role || group?.my_role || 'admin';
  const canManage = myRole === 'admin';
  const canEdit = myRole !== 'viewer';

  if (!token) {
    return (
      <div className="auth-shell">
        <div className="auth-split">
          <div className="auth-visual-panel">
            <div className="visual-orb orb-1" />
            <div className="visual-orb orb-2" />

            <div className="visual-header">
              <span className="visual-pill">✦ LIVE LEDGER ENGINE</span>
              <h2>Split bills, scan receipts, settle in one tap.</h2>
              <p className="muted">
                Automated itemized GST splits, Tesseract receipt OCR, and minimum-transfer UPI settlements.
              </p>
            </div>

            <div className="visual-stage">
              <div className="demo-card receipt-demo">
                <div className="scan-beam" />
                <div className="demo-card-row">
                  <span className="demo-badge">OCR SCAN</span>
                  <small>GST + Proportional Split</small>
                </div>
                <div className="demo-title">
                  <b>Group Dinner · Weekend Trip</b>
                  <strong>₹2,400.00</strong>
                </div>
                <div className="demo-chips">
                  <span>Item 1 ₹650 → Member A</span>
                  <span>Item 2 ₹850 → Member B</span>
                  <span>GST 5% auto-split</span>
                </div>
              </div>

              <div className="flow-connector">
                <span className="flow-line" />
                <span className="flow-pill">Min-Cash-Flow · 3 debts → 1 transfer</span>
              </div>

              <div className="demo-card settlement-demo">
                <div className="demo-transfer">
                  <div className="demo-avatar">B</div>
                  <div className="demo-transfer-copy">
                    <b>Member B pays Member A</b>
                    <small>Simplified group settlement</small>
                  </div>
                  <strong>₹800.00</strong>
                  <span className="demo-settled-badge">
                    <Check size={12} /> Settled
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="auth-card">
            <div className="auth-card-top">
              <div className="brand">
                <div className="brand-mark">s</div>
                <span>settlewise</span>
              </div>
              <button
                type="button"
                className="icon-button theme-button"
                title="Toggle theme"
                onClick={() => setTheme(t => (t === 'light' ? 'dark' : 'light'))}
              >
                {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
              </button>
            </div>

            <div className="eyebrow">SHARED EXPENSES, SIMPLIFIED</div>
            <h1>{authMode === 'login' ? 'Welcome back.' : 'Create your account.'}</h1>
            <p className="muted">Sign in to manage groups, scan bills, and simplify debts.</p>

            <button
              type="button"
              className="google-btn full-width"
              disabled={busy}
              onClick={handleGoogleLogin}
            >
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
                <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
                <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
                <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
                <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
              </svg>
              Continue with Google
            </button>

            <div className="auth-divider">
              <span>or with email</span>
            </div>

            <form onSubmit={submitAuth} className="form-stack">
              {authMode === 'register' && (
                <label>
                  Your name
                  <input
                    required
                    value={authForm.name}
                    onChange={e => setAuthForm({ ...authForm, name: e.target.value })}
                    placeholder="Enter your full name"
                  />
                </label>
              )}
              <label>
                Email address
                <input
                  type="email"
                  required
                  value={authForm.email}
                  onChange={e => setAuthForm({ ...authForm, email: e.target.value })}
                  placeholder="you@example.com"
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  minLength={8}
                  required
                  value={authForm.password}
                  onChange={e => setAuthForm({ ...authForm, password: e.target.value })}
                  placeholder="At least 8 characters"
                />
              </label>

              {authMode === 'login' && (
                <button
                  type="button"
                  className="forgot-link"
                  disabled={busy}
                  onClick={handleForgotPassword}
                >
                  Forgot password?
                </button>
              )}

              <button className="primary-btn full-width" disabled={busy}>
                {busy ? 'Please wait…' : authMode === 'login' ? 'Sign in' : 'Create account'}
              </button>
            </form>

            <button
              className="link-button"
              onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}
            >
              {authMode === 'login'
                ? 'New to SettleWise? Create an account'
                : 'Already registered? Sign in'}
            </button>
            <small className="auth-foot">Made by Jahnvi Srivastava</small>
          </div>
        </div>
        {notice && <div className="toast">{notice}</div>}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">s</div>
          <span>settlewise</span>
        </div>

        <div className="workspace-switcher">
          <button
            type="button"
            className="workspace-chip"
            onClick={() => setWsMenuOpen(open => !open)}
          >
            <div className="workspace-avatar">
              {(workspace?.name || 'W').slice(0, 1).toUpperCase()}
            </div>
            <div>
              <b>{workspace?.name || 'Workspace'}</b>
              <span>{workspace?.role || 'member'} · switch</span>
            </div>
            <ChevronDown size={15} />
          </button>

          {wsMenuOpen && (
            <div className="workspace-menu">
              {workspaces.map(ws => (
                <button
                  key={ws.id}
                  type="button"
                  className={`workspace-menu-item ${ws.id === workspace?.id ? 'active' : ''}`}
                  onClick={() => {
                    setWsMenuOpen(false);
                    loadApp(ws.id);
                  }}
                >
                  <span>{ws.name}</span>
                  {ws.id === workspace?.id && <Check size={13} />}
                </button>
              ))}
              <button
                type="button"
                className="workspace-menu-item"
                onClick={() => {
                  setWsMenuOpen(false);
                  setModal('workspace');
                }}
              >
                <span>+ New workspace</span>
                <FolderPlus size={13} />
              </button>
              {workspace?.role === 'owner' && workspaces.length > 1 && (
                <button
                  type="button"
                  className="workspace-menu-item"
                  style={{ color: 'var(--danger)' }}
                  onClick={() => {
                    setWsMenuOpen(false);
                    deleteWorkspace();
                  }}
                >
                  <span>Delete current workspace</span>
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="nav-caption">WORKSPACE</div>
        {[
          ['Overview', LayoutDashboard],
          ['Groups', Users],
          ['Expenses', Receipt],
          ['Settlements', ArrowLeftRight],
          ['Activity', Activity],
          ['How It Works', Sparkles]
        ].map(([label, Icon]) => (
          <button
            key={label}
            className={`nav-item ${page === label ? 'active' : ''}`}
            onClick={() => setPage(label)}
          >
            <Icon size={17} />
            {label}
          </button>
        ))}

        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <span>✳</span>
            <b>Min-cash-flow engine</b>
            <p>Greedy graph simplification cuts redundant group transfers.</p>
          </div>
          <div className="profile-row">
            <div className="profile-avatar">
              {(user?.name || 'U')
                .split(' ')
                .map(x => x[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()}
            </div>
            <div className="profile-copy">
              <b>{user?.name}</b>
              <span>{user?.email}</span>
            </div>
            <button className="icon-button" title="Sign out" onClick={signOut}>
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div>
            <span className="muted">{workspace?.name || 'Workspace'}</span>
            <span className="crumb-sep">/</span>
            <b>{page}</b>
          </div>
          <div className="topbar-actions">
            <button className="icon-button" title="Refresh data" onClick={() => loadApp()}>
              <RefreshCw size={16} />
            </button>
            <button
              className="icon-button theme-button"
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
              onClick={() => setTheme(t => (t === 'light' ? 'dark' : 'light'))}
            >
              {theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
            </button>
            <div className="top-user" title={user?.name}>
              {(user?.name || 'U').slice(0, 1).toUpperCase()}
            </div>
          </div>
        </header>

        <div className="page-content">
          <div key={`${page}-${group?.id || 'none'}`} className="view-stage">
            <div className="page-heading">
              <div>
                <div className="eyebrow">
                  {page === 'How It Works'
                    ? 'INTERACTIVE WORKFLOW & ARCHITECTURE'
                    : group
                    ? `${group.emoji || '✦'}  ${group.name} · ${myRole.toUpperCase()}`
                    : 'WELCOME TO SETTLEWISE'}
                </div>
                <h1>
                  {page === 'Overview'
                    ? 'Your overview'
                    : page === 'How It Works'
                    ? 'How SettleWise works'
                    : page}
                </h1>
                <p className="muted">
                  {page === 'Overview'
                    ? 'A real-time ledger of group spending, OCR receipts, and simplified payouts.'
                    : page === 'How It Works'
                    ? 'Interactive walkthrough of OCR receipt parsing, integer-paise splitting, and UPI QR payouts.'
                    : 'Manage shared spending with role-based clarity.'}
                </p>
              </div>
              {page !== 'How It Works' && (
                <div className="heading-actions">
                  {groups.length > 0 && (
                    <select
                      aria-label="Select group"
                      value={group?.id || ''}
                      onChange={e => loadGroup(groups.find(g => g.id === e.target.value))}
                    >
                      {groups.map(g => (
                        <option key={g.id} value={g.id}>
                          {g.emoji || '✦'} {g.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {group && expenses.length > 0 && (
                    <button className="subtle-button" onClick={downloadCsv}>
                      <Download size={15} /> Export CSV
                    </button>
                  )}
                  {canEdit && group && (
                    <button className="primary-btn" onClick={openExpense}>
                      <Plus size={16} /> Add expense
                    </button>
                  )}
                </div>
              )}
            </div>

            {page === 'How It Works' ? (
              <HowItWorksShowcase
                onStartGroup={() => setModal('group')}
                onLoadSample={createSampleDemo}
                busy={busy}
              />
            ) : !groups.length ? (
              page === 'Overview' ? (
                <section className="onboarding-card">
                  <div className="onboarding-top">
                    <div className="empty-icon">
                      <Sparkles size={24} />
                    </div>
                    <div className="eyebrow">QUICK START · 3 SIMPLE STEPS</div>
                    <h2>Welcome to SettleWise! Start your first ledger</h2>
                    <p className="muted">
                      You don’t have any groups in this workspace yet. Create your own group or load a ready-made sample trip to test the charts, OCR, and settlements right away.
                    </p>
                    <div className="inline-actions" style={{ justifyContent: 'center', marginTop: 18 }}>
                      <button className="primary-btn" disabled={busy} onClick={() => setModal('group')}>
                        <Plus size={16} /> Create your first group
                      </button>
                      <button className="subtle-button" disabled={busy} onClick={createSampleDemo}>
                        <BarChart3 size={15} /> {busy ? 'Loading sample…' : 'Load sample trip'}
                      </button>
                    </div>
                  </div>

                  <div className="onboarding-steps">
                    <div className="step-box">
                      <span className="step-num">1</span>
                      <b>Create a Group</b>
                      <small>Set up a trip, flat, or event circle where you are automatically the Admin.</small>
                    </div>
                    <div className="step-box">
                      <span className="step-num">2</span>
                      <b>Invite Members</b>
                      <small>Add friends by email under Groups and assign Admin, Member, or Viewer roles.</small>
                    </div>
                    <div className="step-box">
                      <span className="step-num">3</span>
                      <b>Scan & Simplify</b>
                      <small>Add bills or scan receipts—SettleWise graphs spending and minimizes payouts.</small>
                    </div>
                  </div>
                </section>
              ) : (
                <section className="panel" style={{ textAlign: 'center', padding: '42px 24px' }}>
                  <div className="empty-icon">
                    <Users size={22} />
                  </div>
                  <h2 style={{ margin: '0 0 6px' }}>No group selected in {workspace?.name}</h2>
                  <p className="muted" style={{ margin: '0 0 18px' }}>
                    Create a group to manage {page.toLowerCase()} in this workspace.
                  </p>
                  <button className="primary-btn" onClick={() => setModal('group')}>
                    <Plus size={16} /> Create a group
                  </button>
                </section>
              )
            ) : (
              <>
                {page === 'Overview' && (
                  <>
                    <section className="metric-grid">
                      <Metric icon={<Wallet size={17} />} label="Group spending" value={money(totalSpent)} />
                      <Metric
                        icon={<Scale size={17} />}
                        label="Your net balance"
                        value={`${myBalance >= 0 ? '+' : ''}${money(myBalance)}`}
                        tone={myBalance > 0.01 ? 'positive' : myBalance < -0.01 ? 'negative' : ''}
                      />
                      <Metric icon={<Users size={17} />} label="Group members" value={members.length} />
                      <Metric
                        icon={<ArrowLeftRight size={17} />}
                        label="Simplified transfers"
                        value={transfers.length}
                      />
                    </section>

                    <div className="content-grid" style={{ marginBottom: 16 }}>
                      <CategoryDonutChart
                        stats={categoryStats}
                        total={totalSpent}
                        selected={selectedCategory}
                        hovered={hoveredSlice}
                        onHover={setHoveredSlice}
                        onSelect={cat => setSelectedCategory(prev => (prev === cat ? 'All' : cat))}
                      />

                      <MemberBalanceChart
                        balances={balances}
                        hovered={hoveredMember}
                        onHover={setHoveredMember}
                      />
                    </div>

                    <div className="content-grid">
                      <section className="panel">
                        <div className="panel-heading">
                          <div>
                            <h2>Groups</h2>
                            <p>Isolated workspaces & circles</p>
                          </div>
                          <button className="subtle-button" onClick={() => setModal('group')}>
                            <Plus size={15} /> New group
                          </button>
                        </div>
                        <div className="group-list">
                          {groups.map(g => (
                            <button
                              key={g.id}
                              className={`group-row ${group?.id === g.id ? 'chosen' : ''}`}
                              onClick={() => loadGroup(g)}
                            >
                              <span className="group-symbol">{g.emoji || '✦'}</span>
                              <span className="group-row-copy">
                                <b>{g.name}</b>
                                <small>
                                  {g.id === group?.id
                                    ? `${members.length} members · ${myRole}`
                                    : 'Open group'}
                                </small>
                              </span>
                              <ArrowUpRight size={16} />
                            </button>
                          ))}
                        </div>
                      </section>

                      <section className="panel">
                        <div className="panel-heading">
                          <div>
                            <h2>
                              {selectedCategory === 'All'
                                ? 'Recent expenses'
                                : `${selectedCategory} expenses`}
                            </h2>
                            <p>
                              {selectedCategory === 'All'
                                ? 'Click any chart slice to filter by category'
                                : `Filtered by ${selectedCategory}`}
                            </p>
                          </div>
                          <div className="inline-actions">
                            {selectedCategory !== 'All' && (
                              <button
                                className="subtle-button"
                                onClick={() => setSelectedCategory('All')}
                              >
                                Clear filter
                              </button>
                            )}
                            <button className="subtle-button" onClick={() => setPage('Expenses')}>
                              View all
                            </button>
                          </div>
                        </div>
                        <ExpenseList expenses={filteredExpenses.slice(0, 5)} members={members} />
                      </section>
                    </div>
                  </>
                )}

                {page === 'Groups' && (
                  <div className="content-grid">
                    <section className="panel">
                      <div className="panel-heading">
                        <div>
                          <h2>Group members & RBAC</h2>
                          <p>Admin, Member, and Viewer permissions</p>
                        </div>
                        <div className="inline-actions">
                          {canManage && (
                            <button className="subtle-button" onClick={() => setModal('member')}>
                              <UserPlus size={15} /> Add member
                            </button>
                          )}
                          {canManage && (
                            <button className="danger-button" title="Archive group" onClick={deleteGroup}>
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="member-list">
                        {members.map(member => (
                          <div className="member-row" key={member.id}>
                            <div className="member-avatar">
                              {member.name?.slice(0, 1).toUpperCase()}
                            </div>
                            <div className="member-copy">
                              <b>
                                {member.name}
                                {member.id === user?.id ? ' (you)' : ''}
                              </b>
                              <small>{member.email}</small>
                            </div>
                            {canManage && member.id !== user?.id ? (
                              <select
                                className="role-select-inline"
                                value={member.role}
                                onChange={e => changeMemberRole(member, e.target.value)}
                              >
                                <option value="admin">Admin</option>
                                <option value="member">Member</option>
                                <option value="viewer">Viewer</option>
                              </select>
                            ) : (
                              <span className={`role-pill ${member.role}`}>{member.role}</span>
                            )}
                          </div>
                        ))}
                      </div>
                      {!canManage && (
                        <p className="helper-text">
                          Only group Admins can manage member roles or archive this group.
                        </p>
                      )}
                    </section>

                    <section className="panel">
                      <div className="panel-heading">
                        <div>
                          <h2>Your groups</h2>
                          <p>Switch between shared spaces</p>
                        </div>
                      </div>
                      <div className="group-list">
                        {groups.map(g => (
                          <button
                            key={g.id}
                            className={`group-row ${group?.id === g.id ? 'chosen' : ''}`}
                            onClick={() => loadGroup(g)}
                          >
                            <span className="group-symbol">{g.emoji || '✦'}</span>
                            <span className="group-row-copy">
                              <b>{g.name}</b>
                              <small>
                                {g.id === group?.id ? 'Currently selected' : 'Select this group'}
                              </small>
                            </span>
                            <ArrowUpRight size={16} />
                          </button>
                        ))}
                      </div>
                      <button
                        className="outline-button full-width"
                        onClick={() => setModal('group')}
                      >
                        <Plus size={15} /> Create another group
                      </button>
                    </section>
                  </div>
                )}

                {page === 'Expenses' && (
                  <section className="panel">
                    <div className="panel-heading">
                      <div>
                        <h2>Expenses</h2>
                        <p>
                          {group?.name || 'Selected group'} · {expenses.length} records
                        </p>
                      </div>
                      <div className="inline-actions">
                        {expenses.length > 0 && (
                          <button className="subtle-button" onClick={downloadCsv}>
                            <Download size={15} /> Export CSV
                          </button>
                        )}
                        {canEdit && (
                          <button className="primary-btn" onClick={openExpense}>
                            <Plus size={16} /> Add expense
                          </button>
                        )}
                      </div>
                    </div>
                    <ExpenseList
                      expenses={expenses}
                      members={members}
                      detailed
                      onEdit={canEdit ? beginEdit : null}
                      onDelete={canEdit ? deleteExpense : null}
                      canManage={canManage}
                      currentUserId={user?.id}
                    />
                  </section>
                )}

                {page === 'Settlements' && (
                  <>
                    {/* Member UPI Handle Configuration */}
                    <section className="panel" style={{ marginBottom: 16 }}>
                      <div className="panel-heading" style={{ marginBottom: 10 }}>
                        <div>
                          <h2>Your UPI ID for instant P2P payouts</h2>
                          <p>Save your UPI handle so groupmates can scan a QR code or open GPay/PhonePe with exact amounts pre-filled</p>
                        </div>
                      </div>
                      <form onSubmit={saveUpiId} className="inline-actions" style={{ flexWrap: 'wrap' }}>
                        <input
                          style={{
                            flex: '1 1 240px',
                            border: '1px solid var(--line)',
                            background: 'var(--soft)',
                            color: 'var(--ink)',
                            borderRadius: 9,
                            padding: '9px 13px',
                            fontSize: 13
                          }}
                          value={upiIdInput}
                          onChange={e => setUpiIdInput(e.target.value)}
                          placeholder="e.g. yourname@okaxis or yourname@ybl"
                        />
                        <button className="primary-btn" disabled={busy}>
                          Save UPI ID
                        </button>
                      </form>
                    </section>

                    {balances.length > 0 && (
                      <section className="panel" style={{ marginBottom: 16 }}>
                        <div className="panel-heading">
                          <div>
                            <h2>Net member balances</h2>
                            <p>Total paid minus total owed (adjusted for settled payments)</p>
                          </div>
                        </div>
                        <div className="balance-grid">
                          {balances.map(b => (
                            <div
                              key={b.id}
                              className={`balance-chip ${
                                b.net > 0.01 ? 'pos' : b.net < -0.01 ? 'neg' : ''
                              }`}
                            >
                              <b>{b.name}</b>
                              <strong>
                                {b.net > 0.01
                                  ? `Gets ${money(b.net)}`
                                  : b.net < -0.01
                                  ? `Owes ${money(Math.abs(b.net))}`
                                  : 'Settled up'}
                              </strong>
                              <small>
                                Paid {money(b.total_paid)} · Share {money(b.total_owed)}
                              </small>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}

                    {transfers.length > 0 && <DebtFlowGraph transfers={transfers} />}

                    <div className="content-grid">
                      <section className="panel">
                        <div className="panel-heading">
                          <div>
                            <h2>Minimum-transaction plan</h2>
                            <p>Greedy min-cash-flow simplified transfers</p>
                          </div>
                        </div>
                        {transfers.length ? (
                          transfers.map((transfer, index) => (
                            <div
                              className="transfer-row"
                              key={`${transfer.fromUser}-${transfer.toUser}-${index}`}
                            >
                              <div className="transfer-names">
                                <b>{transfer.fromName}</b>
                                <span>pays</span>
                                <b>{transfer.toName}</b>
                              </div>
                              <strong>{money(transfer.amount)}</strong>
                              <button
                                className="subtle-button"
                                title="Pay via UPI QR or deep link"
                                onClick={() => openUpiModal(transfer)}
                              >
                                <QrCode size={14} /> UPI
                              </button>
                              {canEdit && (
                                <button
                                  className="subtle-button"
                                  onClick={() => {
                                    setSettlementForm({
                                      fromUser: transfer.fromUser,
                                      toUser: transfer.toUser,
                                      amount: String(transfer.amount)
                                    });
                                    setModal('settlement');
                                  }}
                                >
                                  Record
                                </button>
                              )}
                            </div>
                          ))
                        ) : (
                          <EmptyMessage text="Everyone is settled up based on current expenses." />
                        )}
                      </section>

                      <section className="panel">
                        <div className="panel-heading">
                          <div>
                            <h2>Settlement tracking</h2>
                            <p>Recorded payments & verification</p>
                          </div>
                          {canEdit && (
                            <button
                              className="subtle-button"
                              onClick={() => setModal('settlement')}
                            >
                              <Plus size={15} /> Record
                            </button>
                          )}
                        </div>
                        {settlements.length ? (
                          settlements.map(s => (
                            <div className="settlement-row" key={s.id}>
                              <div>
                                <b>
                                  {s.from_name} → {s.to_name}
                                </b>
                                <small>{new Date(s.created_at).toLocaleDateString()}</small>
                              </div>
                              <strong>{money(s.amount)}</strong>
                              <button
                                disabled={s.status === 'settled' || !canEdit}
                                className={`status-pill ${s.status}`}
                                onClick={() => markSettled(s.id)}
                              >
                                {s.status === 'settled' ? (
                                  <>
                                    <Check size={12} /> Settled
                                  </>
                                ) : (
                                  'Mark as Settled'
                                )}
                              </button>
                            </div>
                          ))
                        ) : (
                          <EmptyMessage text="No settlements recorded yet." />
                        )}
                      </section>
                    </div>
                  </>
                )}

                {page === 'Activity' && (
                  <section className="panel">
                    <div className="panel-heading">
                      <div>
                        <h2>Immutable activity audit log</h2>
                        <p>Append-only ledger of edits, deletions, role updates, and settlements in {group?.name}</p>
                      </div>
                    </div>
                    {activity.length ? (
                      activity.map(item => (
                        <div className="activity-row" key={item.id}>
                          <div className="activity-dot">
                            <Activity size={14} />
                          </div>
                          <div>
                            <b>{item.message}</b>
                            <small>
                              {item.actor_name || 'Member'} ·{' '}
                              {new Date(item.created_at).toLocaleString()}
                            </small>
                          </div>
                          <span className="activity-type">
                            {item.action.replaceAll('_', ' ')}
                          </span>
                        </div>
                      ))
                    ) : (
                      <EmptyMessage text="Activity will appear here as your group adds expenses and settlements." />
                    )}
                  </section>
                )}
              </>
            )}
          </div>

          <footer>
            <span>
              Made by <b>Jahnvi Srivastava</b>
            </span>
            <span>SettleWise · Multi-Tenant Expense & Bill Splitter</span>
          </footer>
        </div>
      </main>

      {modal && (
        <div className="modal-backdrop" onMouseDown={() => !busy && !scanning && setModal('')}>
          <div className="modal-card" onMouseDown={e => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <div className="eyebrow">SETTLEWISE</div>
                <h2>
                  {modal === 'workspace'
                    ? 'Create a workspace'
                    : modal === 'group'
                    ? 'Create a group'
                    : modal === 'member'
                    ? 'Add a group member'
                    : modal === 'edit-expense'
                    ? 'Edit expense'
                    : modal === 'settlement'
                    ? 'Record a settlement'
                    : modal === 'upi-pay'
                    ? 'Pay via UPI'
                    : 'Add an expense'}
                </h2>
              </div>
              <button className="icon-button" onClick={() => setModal('')}>
                <X size={18} />
              </button>
            </div>

            {modal === 'upi-pay' && upiModalData && (
              <div className="form-stack" style={{ textAlign: 'center' }}>
                <p className="muted" style={{ margin: 0 }}>
                  <b>{upiModalData.fromName}</b> pays <b>{upiModalData.toName}</b>{' '}
                  <strong>{money(upiModalData.amount)}</strong>
                </p>

                {upiModalData.upiUri ? (
                  <>
                    {upiModalData.qrDataUrl && (
                      <div style={{ margin: '12px auto', background: '#fff', padding: 12, borderRadius: 12, display: 'inline-block' }}>
                        <img src={upiModalData.qrDataUrl} alt="UPI Payment QR Code" width={180} height={180} />
                      </div>
                    )}
                    <small className="muted">UPI ID: <b>{upiModalData.toUpi}</b></small>
                    <a
                      href={upiModalData.upiUri}
                      className="primary-btn full-width"
                      style={{ textDecoration: 'none' }}
                    >
                      Open UPI App ({money(upiModalData.amount)})
                    </a>
                    <p className="helper-text">
                      After completing the transfer in GPay, PhonePe, or Paytm, click <b>Record</b> on the Settlements tab to update balances.
                    </p>
                  </>
                ) : (
                  <div className="empty-message">
                    <b>{upiModalData.toName}</b> hasn’t added their UPI ID yet. Ask them to save it in the <b>Your UPI ID</b> box at the top of the Settlements tab.
                  </div>
                )}
              </div>
            )}

            {modal === 'workspace' && (
              <form onSubmit={createWorkspace} className="form-stack">
                <label>
                  Workspace name
                  <input
                    required
                    autoFocus
                    value={workspaceName}
                    onChange={e => setWorkspaceName(e.target.value)}
                    placeholder="e.g. Mumbai Flatmates, College Fest 2026"
                  />
                </label>
                <button className="primary-btn full-width" disabled={busy}>
                  {busy ? 'Creating…' : 'Create workspace'}
                </button>
              </form>
            )}

            {modal === 'group' && (
              <form onSubmit={createGroup} className="form-stack">
                <label>
                  Group icon
                  <div className="emoji-picker">
                    {GROUP_EMOJIS.map(em => (
                      <button
                        type="button"
                        key={em}
                        className={`emoji-chip ${groupForm.emoji === em ? 'selected' : ''}`}
                        onClick={() => setGroupForm({ ...groupForm, emoji: em })}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                </label>
                <label>
                  Group name
                  <input
                    required
                    autoFocus
                    value={groupForm.name}
                    onChange={e => setGroupForm({ ...groupForm, name: e.target.value })}
                    placeholder="e.g. Weekend Trip, Flatmates, College Fest"
                  />
                </label>
                <button className="primary-btn full-width" disabled={busy}>
                  {busy ? 'Creating…' : 'Create group'}
                </button>
              </form>
            )}

            {modal === 'member' && (
              <form onSubmit={createMember} className="form-stack">
                <label>
                  Member email
                  <input
                    required
                    type="email"
                    value={memberForm.email}
                    onChange={e => setMemberForm({ ...memberForm, email: e.target.value })}
                    placeholder="person@example.com"
                  />
                </label>
                <label>
                  Role
                  <select
                    value={memberForm.role}
                    onChange={e => setMemberForm({ ...memberForm, role: e.target.value })}
                  >
                    <option value="member">Member · add and edit expenses</option>
                    <option value="viewer">Viewer · read-only access</option>
                    <option value="admin">Admin · manage roles & delete group</option>
                  </select>
                </label>
                <p className="helper-text">The person must already have a SettleWise account.</p>
                <button className="primary-btn full-width" disabled={busy}>
                  Add member
                </button>
              </form>
            )}

            {modal === 'edit-expense' && (
              <form onSubmit={saveEdit} className="form-stack">
                <label>
                  Expense name
                  <input
                    required
                    value={editForm.title}
                    onChange={e => setEditForm({ ...editForm, title: e.target.value })}
                  />
                </label>
                <label>
                  Total amount (₹)
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={editForm.total}
                    onChange={e => setEditForm({ ...editForm, total: e.target.value })}
                  />
                </label>
                <p className="helper-text">
                  Existing member shares adjust proportionally and the change is logged in the audit trail.
                </p>
                <button className="primary-btn full-width" disabled={busy}>
                  Save changes
                </button>
              </form>
            )}

            {modal === 'settlement' && (
              <form onSubmit={createSettlement} className="form-stack">
                <label>
                  From
                  <select
                    required
                    value={settlementForm.fromUser}
                    onChange={e =>
                      setSettlementForm({ ...settlementForm, fromUser: e.target.value })
                    }
                  >
                    <option value="">Choose payer</option>
                    {members.map(m => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  To
                  <select
                    required
                    value={settlementForm.toUser}
                    onChange={e =>
                      setSettlementForm({ ...settlementForm, toUser: e.target.value })
                    }
                  >
                    <option value="">Choose receiver</option>
                    {members.map(m => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Amount (₹)
                  <input
                    required
                    min="0.01"
                    step="0.01"
                    type="number"
                    value={settlementForm.amount}
                    onChange={e =>
                      setSettlementForm({ ...settlementForm, amount: e.target.value })
                    }
                  />
                </label>
                <button className="primary-btn full-width" disabled={busy}>
                  Save settlement
                </button>
              </form>
            )}

            {modal === 'expense' && (
              <form onSubmit={createExpense} className="form-stack expense-form">
                <div className={`ocr-upload ${scanning ? 'scanning' : ''}`}>
                  <label className="upload-button">
                    <ScanLine size={16} />
                    {scanning ? 'Scanning receipt…' : 'Scan receipt (OCR)'}
                    <input
                      type="file"
                      accept="image/*"
                      disabled={scanning}
                      onChange={e => runOcr(e.target.files?.[0])}
                    />
                  </label>
                  <small>
                    {scanning
                      ? 'Extracting merchant, items & GST…'
                      : 'Upload bill photo to auto-fill editable fields.'}
                  </small>
                </div>

                <label>
                  Expense name
                  <input
                    required
                    value={expenseForm.title}
                    onChange={e => updateExpenseField('title', e.target.value)}
                    placeholder="Dinner bill, hotel stay, groceries…"
                  />
                </label>

                <div className="two-fields">
                  <label>
                    Merchant
                    <input
                      value={expenseForm.merchant}
                      onChange={e => updateExpenseField('merchant', e.target.value)}
                      placeholder="e.g. Restaurant, Grocery Store"
                    />
                  </label>
                  <label>
                    Date
                    <input
                      type="date"
                      value={expenseForm.date}
                      onChange={e => updateExpenseField('date', e.target.value)}
                    />
                  </label>
                </div>

                <div className="two-fields">
                  <label>
                    Total amount (₹)
                    <input
                      required
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={expenseForm.total}
                      onChange={e => updateExpenseField('total', e.target.value)}
                      placeholder="0.00"
                    />
                  </label>
                  <label>
                    Category
                    <select
                      value={expenseForm.category}
                      onChange={e => updateExpenseField('category', e.target.value)}
                    >
                      {[
                        'Food',
                        'Travel',
                        'Stay',
                        'Groceries',
                        'Shopping',
                        'Transport',
                        'Utilities',
                        'Other'
                      ].map(x => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                </div>

                {outlierWarning && (
                  <div className="split-summary-bar mismatch" style={{ gap: 8 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <AlertTriangle size={14} />
                      Statistical outlier: above group IQR threshold ({money(outlierWarning.threshold)})
                    </span>
                    <strong>Review</strong>
                  </div>
                )}

                <div className="two-fields">
                  <label>
                    Paid by
                    <select
                      value={expenseForm.paidBy}
                      onChange={e => updateExpenseField('paidBy', e.target.value)}
                    >
                      {members.map(m => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Split method
                    <select
                      value={expenseForm.method}
                      onChange={e => updateExpenseField('method', e.target.value)}
                    >
                      <option value="equal">Equal split</option>
                      <option value="exact">Exact amounts</option>
                      <option value="percentage">Percentages (%)</option>
                      <option value="itemized">Itemized + proportional GST</option>
                    </select>
                  </label>
                </div>

                <div className="field-block">
                  <b>Split between</b>
                  <div className="check-grid">
                    {members.map(m => (
                      <label className="check-option" key={m.id}>
                        <input
                          type="checkbox"
                          checked={expenseForm.participants.includes(m.id)}
                          onChange={() => toggleParticipant(m.id)}
                        />
                        {m.name}
                      </label>
                    ))}
                  </div>
                </div>

                {expenseForm.method === 'exact' &&
                  expenseForm.participants.map(id => (
                    <label key={id}>
                      {members.find(m => m.id === id)?.name} share (₹)
                      <input
                        type="number"
                        step="0.01"
                        value={expenseForm.exact[id] || ''}
                        onChange={e =>
                          updateExpenseField('exact', {
                            ...expenseForm.exact,
                            [id]: e.target.value
                          })
                        }
                      />
                    </label>
                  ))}

                {expenseForm.method === 'percentage' &&
                  expenseForm.participants.map(id => (
                    <label key={id}>
                      {members.find(m => m.id === id)?.name} share (%)
                      <input
                        type="number"
                        step="0.01"
                        value={expenseForm.percentages[id] || ''}
                        onChange={e =>
                          updateExpenseField('percentages', {
                            ...expenseForm.percentages,
                            [id]: e.target.value
                          })
                        }
                      />
                    </label>
                  ))}

                {expenseForm.method === 'itemized' && (
                  <>
                    <div className="field-block">
                      <div className="panel-heading">
                        <b>Line items (assign dishes/items to members)</b>
                        <button type="button" className="subtle-button" onClick={addItem}>
                          <Plus size={14} /> Add item
                        </button>
                      </div>
                      {expenseForm.items.map((item, index) => (
                        <div className="item-editor" key={index}>
                          <input
                            placeholder="Dish / item name"
                            value={item.name}
                            onChange={e => updateItem(index, 'name', e.target.value)}
                          />
                          <input
                            type="number"
                            min="1"
                            step="1"
                            placeholder="Qty"
                            value={item.quantity}
                            onChange={e => updateItem(index, 'quantity', e.target.value)}
                          />
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="Unit ₹"
                            value={item.unitPrice}
                            onChange={e => updateItem(index, 'unitPrice', e.target.value)}
                          />
                          <button
                            type="button"
                            className="icon-button"
                            onClick={() =>
                              updateExpenseField(
                                'items',
                                expenseForm.items.filter((_, i) => i !== index)
                              )
                            }
                          >
                            <X size={15} />
                          </button>
                          <div className="item-assignees">
                            {expenseForm.participants.map(id => (
                              <label key={id}>
                                <input
                                  type="checkbox"
                                  checked={(item.assignedTo || []).includes(id)}
                                  onChange={e =>
                                    updateItem(
                                      index,
                                      'assignedTo',
                                      e.target.checked
                                        ? [...(item.assignedTo || []), id]
                                        : (item.assignedTo || []).filter(x => x !== id)
                                    )
                                  }
                                />
                                {members.find(m => m.id === id)?.name}
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="two-fields">
                      <label>
                        GST / Tax (₹ — split proportionally)
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={expenseForm.tax}
                          onChange={e => updateExpenseField('tax', e.target.value)}
                        />
                      </label>
                      <label>
                        Delivery / Fee (₹ — split proportionally)
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={expenseForm.delivery}
                          onChange={e => updateExpenseField('delivery', e.target.value)}
                        />
                      </label>
                    </div>
                  </>
                )}

                {splitDiagnostic && (
                  <div className={`split-summary-bar ${splitDiagnostic.valid ? '' : 'mismatch'}`}>
                    <span>{splitDiagnostic.label}</span>
                    <strong>{splitDiagnostic.valid ? 'Balanced ✓' : 'Check totals'}</strong>
                  </div>
                )}

                <button
                  className="primary-btn full-width"
                  disabled={busy || scanning || !expenseForm.participants.length}
                >
                  {busy ? 'Saving…' : 'Save expense'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {notice && <div className="toast">{notice}</div>}
    </div>
  );
}

function HowItWorksShowcase({ onStartGroup, onLoadSample, busy }) {
  const [activeStep, setActiveStep] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveStep(prev => (prev + 1) % 3);
    }, 3200);
    return () => window.clearInterval(timer);
  }, []);

  const steps = [
    {
      badge: 'STEP 01 · OCR + PROPORTIONAL TAX',
      title: 'Snap a receipt — dishes, GST & delivery split automatically',
      desc: 'Tesseract.js extracts line items and taxes. Assign dishes to members and SettleWise distributes GST & delivery in exact proportion to each person’s item subtotal.'
    },
    {
      badge: 'STEP 02 · INTEGER-PAISE LEDGER',
      title: 'Zero rounding drift across Equal, Exact, % & Itemized modes',
      desc: 'All rupee amounts convert to integer paise during calculation so every split balances to ₹0.00, while an immutable PostgreSQL trigger logs every edit and deletion.'
    },
    {
      badge: 'STEP 03 · GRAPH SIMPLIFICATION + UPI QR',
      title: 'Collapse circular debts into minimal UPI payouts',
      desc: 'A greedy min-cash-flow algorithm eliminates redundant A → B → C transfers and generates scannable UPI QR codes with pre-filled amounts.'
    }
  ];

  return (
    <div className="why-page-stack">
      <section className="panel hiw-hero-panel">
        <div className="hiw-steps-nav">
          {steps.map((s, idx) => (
            <button
              key={s.badge}
              type="button"
              className={`hiw-step-tab ${activeStep === idx ? 'active' : ''}`}
              onClick={() => setActiveStep(idx)}
            >
              <span className="hiw-step-dot">{idx + 1}</span>
              <div>
                <small>{s.badge}</small>
                <b>{s.title}</b>
              </div>
            </button>
          ))}
        </div>

        <div className="hiw-stage">
          {activeStep === 0 && (
            <div className="hiw-anim-card fade-in-stage">
              <div className="scan-beam" />
              <div className="demo-card-row">
                <span className="demo-badge">LIVE OCR EXTRACTION</span>
                <small>Harbor Kitchen · ₹1,680.00</small>
              </div>
              <div className="hiw-split-rows">
                <div className="hiw-pill-row">
                  <span>Grilled Platter (₹950) + 59.4% GST</span>
                  <b>Member A → ₹997.50</b>
                </div>
                <div className="hiw-pill-row">
                  <span>Woodfire Pizza (₹650) + 40.6% GST</span>
                  <b>Member B → ₹682.50</b>
                </div>
              </div>
              <p className="muted" style={{ marginTop: 12, fontSize: 13 }}>{steps[0].desc}</p>
            </div>
          )}

          {activeStep === 1 && (
            <div className="hiw-anim-card fade-in-stage">
              <div className="demo-card-row">
                <span className="demo-badge">INTEGER-PAISE INVARIANT</span>
                <small>Σ Net Balances = ₹0.00</small>
              </div>
              <div className="hiw-split-rows">
                <div className="hiw-pill-row">
                  <span>₹100.00 ÷ 3 Members</span>
                  <b>3334p + 3333p + 3333p = ₹100.00 ✓</b>
                </div>
                <div className="hiw-pill-row">
                  <span>PostgreSQL Audit Trigger</span>
                  <b>Append-Only · Tamper-Proof ✓</b>
                </div>
              </div>
              <p className="muted" style={{ marginTop: 12, fontSize: 13 }}>{steps[1].desc}</p>
            </div>
          )}

          {activeStep === 2 && (
            <div className="hiw-anim-card fade-in-stage">
              <div className="demo-card-row">
                <span className="demo-badge">MIN-CASH-FLOW + UPI RAILS</span>
                <small>3 Circular Debts → 1 Direct Transfer</small>
              </div>
              <div className="demo-transfer" style={{ marginTop: 8 }}>
                <div className="demo-avatar">B</div>
                <div className="demo-transfer-copy">
                  <b>Member B → Member A</b>
                  <small>upi://pay?pa=membera@okaxis&am=800.00</small>
                </div>
                <strong>₹800.00</strong>
                <span className="demo-settled-badge">
                  <QrCode size={12} /> Scan & Pay
                </span>
              </div>
              <p className="muted" style={{ marginTop: 12, fontSize: 13 }}>{steps[2].desc}</p>
            </div>
          )}
        </div>

        <div className="inline-actions" style={{ marginTop: 18 }}>
          <button className="primary-btn" disabled={busy} onClick={onStartGroup}>
            <Plus size={16} /> Create a group
          </button>
          <button className="subtle-button" disabled={busy} onClick={onLoadSample}>
            <BarChart3 size={15} /> {busy ? 'Loading sample…' : 'Try with sample trip'}
          </button>
        </div>
      </section>

      <div className="why-grid">
        {WHY_PILLARS.map((item, idx) => (
          <section className="panel why-card" key={item.title}>
            <div className="why-card-top">
              <span className="why-tag">{item.tag}</span>
              <span className="why-num">0{idx + 1}</span>
            </div>
            <h2>{item.title}</h2>
            <div className="why-block problem">
              <b>The Problem</b>
              <p>{item.problem}</p>
            </div>
            <div className="why-block solution">
              <b>How SettleWise Solves It</b>
              <p>{item.solution}</p>
            </div>
          </section>
        ))}
      </div>

      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>How SettleWise Differs from Standard Split Managers</h2>
            <p>Key architectural, algorithmic, and security upgrades over basic bill trackers</p>
          </div>
        </div>
        <div className="compare-table-wrap">
          <table className="compare-table">
            <thead>
              <tr>
                <th>Capability</th>
                <th>Standard Split Trackers</th>
                <th>SettleWise</th>
              </tr>
            </thead>
            <tbody>
              {COMPARISON_ROWS.map(([cap, std, sw]) => (
                <tr key={cap}>
                  <td><b>{cap}</b></td>
                  <td className="muted">{std}</td>
                  <td className="highlight-cell">{sw}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function CategoryDonutChart({ stats, total, selected, hovered, onHover, onSelect }) {
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;
  const activeItem =
    stats.find(s => s.name === (hovered || (selected !== 'All' ? selected : ''))) || null;

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Spending by category</h2>
          <p>Hover to inspect · click a category to filter expenses</p>
        </div>
      </div>

      {!stats.length ? (
        <EmptyMessage text="Add expenses to see interactive category analytics." />
      ) : (
        <div className="chart-split">
          <div className="donut-wrap">
            <svg viewBox="0 0 150 150" className="donut-svg">
              <circle
                cx="75"
                cy="75"
                r={radius}
                fill="none"
                stroke="var(--line)"
                strokeWidth="18"
              />
              {stats.map(slice => {
                const dash = (slice.pct / 100) * circumference;
                const offset = -cumulative;
                cumulative += dash;
                const isHighlighted =
                  hovered === slice.name || selected === slice.name;
                return (
                  <circle
                    key={slice.name}
                    cx="75"
                    cy="75"
                    r={radius}
                    fill="none"
                    stroke={slice.color}
                    strokeWidth={isHighlighted ? '22' : '18'}
                    strokeDasharray={`${Math.max(dash - 2, 1)} ${circumference}`}
                    strokeDashoffset={offset}
                    transform="rotate(-90 75 75)"
                    className="donut-segment"
                    onMouseEnter={() => onHover(slice.name)}
                    onMouseLeave={() => onHover(null)}
                    onClick={() => onSelect(slice.name)}
                  />
                );
              })}
            </svg>
            <div className="donut-center">
              <small>{activeItem ? activeItem.name : 'Total Spend'}</small>
              <b>{money(activeItem ? activeItem.amount : total)}</b>
              {activeItem && <span>{activeItem.pct.toFixed(0)}%</span>}
            </div>
          </div>

          <div className="chart-legend">
            {stats.map(slice => {
              const isSelected = selected === slice.name;
              return (
                <button
                  type="button"
                  key={slice.name}
                  className={`legend-row ${isSelected ? 'active' : ''}`}
                  onMouseEnter={() => onHover(slice.name)}
                  onMouseLeave={() => onHover(null)}
                  onClick={() => onSelect(slice.name)}
                >
                  <span className="legend-dot" style={{ background: slice.color }} />
                  <span className="legend-name">{slice.name}</span>
                  <div className="legend-bar-track">
                    <div
                      className="legend-bar-fill"
                      style={{ width: `${slice.pct}%`, background: slice.color }}
                    />
                  </div>
                  <b>{money(slice.amount)}</b>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

function MemberBalanceChart({ balances, hovered, onHover }) {
  const maxVal = useMemo(
    () =>
      Math.max(
        1,
        ...balances.flatMap(b => [Number(b.total_paid || 0), Number(b.total_owed || 0)])
      ),
    [balances]
  );

  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Paid vs. fair share</h2>
          <p>Hover over any member to compare contributions against share</p>
        </div>
        <div className="bar-legend-keys">
          <span><i style={{ background: 'var(--accent)' }} /> Paid</span>
          <span><i style={{ background: '#3b82f6' }} /> Share</span>
        </div>
      </div>

      {!balances.length ? (
        <EmptyMessage text="Member contribution bars will appear once expenses are added." />
      ) : (
        <div className="member-bars">
          {balances.map(b => {
            const paidPct = (Number(b.total_paid || 0) / maxVal) * 100;
            const owedPct = (Number(b.total_owed || 0) / maxVal) * 100;
            const isHovered = hovered === b.id;
            return (
              <div
                key={b.id}
                className={`member-bar-group ${isHovered ? 'hovered' : ''}`}
                onMouseEnter={() => onHover(b.id)}
                onMouseLeave={() => onHover(null)}
              >
                <div className="member-bar-head">
                  <b>{b.name}</b>
                  <small>
                    Paid {money(b.total_paid)} · Share {money(b.total_owed)}
                  </small>
                </div>
                <div className="dual-track">
                  <div className="track-bar paid" style={{ width: `${Math.max(paidPct, 2)}%` }} />
                </div>
                <div className="dual-track">
                  <div className="track-bar owed" style={{ width: `${Math.max(owedPct, 2)}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function DebtFlowGraph({ transfers }) {
  const [activeIdx, setActiveIdx] = useState(null);

  return (
    <section className="panel" style={{ marginBottom: 16 }}>
      <div className="panel-heading">
        <div>
          <h2>Interactive settlement flow graph</h2>
          <p>Hover over any transfer edge to inspect simplified payout paths</p>
        </div>
      </div>
      <div className="debt-graph-grid">
        {transfers.map((t, idx) => (
          <div
            key={`${t.fromUser}-${t.toUser}-${idx}`}
            className={`debt-edge-card ${activeIdx === idx ? 'active' : ''}`}
            onMouseEnter={() => setActiveIdx(idx)}
            onMouseLeave={() => setActiveIdx(null)}
          >
            <div className="debt-node payer">
              <span>{t.fromName?.slice(0, 1).toUpperCase()}</span>
              <b>{t.fromName}</b>
            </div>
            <div className="debt-arrow-box">
              <strong>{money(t.amount)}</strong>
              <div className="debt-arrow-line">
                <span className="debt-pulse" />
              </div>
              <small>Direct payout</small>
            </div>
            <div className="debt-node receiver">
              <span>{t.toName?.slice(0, 1).toUpperCase()}</span>
              <b>{t.toName}</b>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Metric({ icon, label, value, tone = '' }) {
  return (
    <div className={`metric-card ${tone}`}>
      <div className="metric-icon">{icon}</div>
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function EmptyMessage({ text }) {
  return <div className="empty-message">{text}</div>;
}

function ExpenseList({
  expenses,
  members,
  detailed = false,
  onEdit,
  onDelete,
  canManage = false,
  currentUserId = ''
}) {
  if (!expenses.length) {
    return <EmptyMessage text="No expenses yet. Add the first one or scan a receipt." />;
  }
  return (
    <div className="expense-list">
      {expenses.map(expense => {
        const canDeleteThis = onDelete && (canManage || expense.paid_by === currentUserId);
        return (
          <div className="expense-row" key={expense.id}>
            <div className="expense-icon">
              <Receipt size={16} />
            </div>
            <div className="expense-copy">
              <b>{expense.title}</b>
              <small>
                {expense.merchant || expense.category || 'Expense'} · Paid by{' '}
                {expense.paid_by_name ||
                  members.find(m => m.id === expense.paid_by)?.name ||
                  'Member'}
              </small>
            </div>
            {detailed && <span className="expense-category">{expense.split_method || 'equal'}</span>}
            <strong>{money(expense.amount)}</strong>
            {onEdit && (
              <button className="subtle-button edit-expense" onClick={() => onEdit(expense)}>
                Edit
              </button>
            )}
            {canDeleteThis && (
              <button
                type="button"
                className="danger-button"
                title="Delete mistaken expense"
                onClick={() => onDelete(expense)}
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}