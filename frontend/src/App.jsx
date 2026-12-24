import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Bot,
  CheckCircle2,
  Clock,
  FileText,
  LogOut,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Ticket as TicketIcon,
  Users,
  X,
} from "lucide-react";
import { apiRequest } from "./api";

const DEMO_ACCOUNTS = [
  { label: "Admin", email: "admin@resolvedesk.com", pass: "Admin@123", desc: "Analytics, Audit Logs & RBAC" },
  { label: "IT Agent", email: "agent1@resolvedesk.com", pass: "Agent@123", desc: "Queue, SLA & Internal Notes" },
  { label: "Employee", email: "employee@resolvedesk.com", pass: "Employee@123", desc: "Create & Track My Tickets" },
];

const PRIORITY_STYLES = {
  CRITICAL: "bg-rose-100 text-rose-800 border-rose-200",
  HIGH: "bg-orange-100 text-orange-800 border-orange-200",
  MEDIUM: "bg-amber-100 text-amber-800 border-amber-200",
  LOW: "bg-slate-100 text-slate-700 border-slate-200",
};

const STATUS_STYLES = {
  OPEN: "bg-blue-100 text-blue-800",
  IN_PROGRESS: "bg-indigo-100 text-indigo-800",
  RESOLVED: "bg-emerald-100 text-emerald-800",
  CLOSED: "bg-slate-200 text-slate-700",
};

function formatDate(dt) {
  if (!dt) return "-";
  return new Date(dt).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem("rd_token") || "");
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem("rd_user");
    return saved ? JSON.parse(saved) : null;
  });

  const [authMode, setAuthMode] = useState("login");
  const [authForm, setAuthForm] = useState({ name: "", email: "", password: "", department: "Engineering" });
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);

  const [activeTab, setActiveTab] = useState("tickets");
  const [tickets, setTickets] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [usersList, setUsersList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorBanner, setErrorBanner] = useState("");

  const [filters, setFilters] = useState({ status: "", priority: "", category: "", search: "", sla_breached: "" });

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({ title: "", description: "", category: "", priority: "" });
  const [submitting, setSubmitting] = useState(false);

  const [selectedTicket, setSelectedTicket] = useState(null);
  const [editPatch, setEditPatch] = useState({ status: "", priority: "", assigned_to: "" });
  const [commentText, setCommentText] = useState("");
  const [isInternalNote, setIsInternalNote] = useState(false);

  const isStaff = user && (user.role === "AGENT" || user.role === "ADMIN");
  const isAdmin = user && user.role === "ADMIN";

  const saveSession = (data) => {
    localStorage.setItem("rd_token", data.access_token);
    localStorage.setItem("rd_user", JSON.stringify(data.user));
    setToken(data.access_token);
    setUser(data.user);
    setActiveTab("tickets");
  };

  const logout = () => {
    localStorage.removeItem("rd_token");
    localStorage.removeItem("rd_user");
    setToken("");
    setUser(null);
    setTickets([]);
    setAnalytics(null);
    setSelectedTicket(null);
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError("");
    setAuthLoading(true);
    try {
      const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        authMode === "login"
          ? { email: authForm.email, password: authForm.password }
          : authForm;
      const data = await apiRequest(endpoint, { method: "POST", body: payload });
      saveSession(data);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleDemoLogin = async (email, password) => {
    setAuthError("");
    setAuthLoading(true);
    try {
      const data = await apiRequest("/api/auth/login", { method: "POST", body: { email, password } });
      saveSession(data);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const fetchTickets = async () => {
    if (!token) return;
    setLoading(true);
    setErrorBanner("");
    try {
      const params = new URLSearchParams();
      if (filters.status) params.append("status", filters.status);
      if (filters.priority) params.append("priority", filters.priority);
      if (filters.category) params.append("category", filters.category);
      if (filters.search.trim()) params.append("search", filters.search.trim());
      if (filters.sla_breached) params.append("sla_breached", filters.sla_breached);
      const q = params.toString() ? `?${params.toString()}` : "";
      const data = await apiRequest(`/api/tickets${q}`, { token });
      setTickets(data);
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchStaffData = async () => {
    if (!token || !isStaff) return;
    try {
      const [summaryData, usersData] = await Promise.all([
        apiRequest("/api/analytics/summary", { token }),
        apiRequest("/api/auth/users", { token }),
      ]);
      setAnalytics(summaryData);
      setUsersList(usersData);
      if (isAdmin) {
        const logsData = await apiRequest("/api/analytics/audit-logs?limit=40", { token });
        setAuditLogs(logsData);
      }
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  useEffect(() => {
    if (token) {
      fetchTickets();
      if (isStaff) fetchStaffData();
    }
  }, [token, filters.status, filters.priority, filters.category, filters.sla_breached]);

  const openTicketDetail = async (id) => {
    try {
      const detail = await apiRequest(`/api/tickets/${id}`, { token });
      setSelectedTicket(detail);
      setEditPatch({
        status: detail.status,
        priority: detail.priority,
        assigned_to: detail.assigned_to ? String(detail.assigned_to) : "",
      });
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  const handleCreateTicket = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorBanner("");
    try {
      const payload = {
        title: createForm.title,
        description: createForm.description,
        category: createForm.category || null,
        priority: createForm.priority || null,
      };
      const created = await apiRequest("/api/tickets", { method: "POST", body: payload, token });
      setShowCreateModal(false);
      setCreateForm({ title: "", description: "", category: "", priority: "" });
      await fetchTickets();
      if (isStaff) await fetchStaffData();
      await openTicketDetail(created.id);
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateTicket = async () => {
    if (!selectedTicket) return;
    setSubmitting(true);
    try {
      const payload = {
        status: editPatch.status,
        priority: editPatch.priority,
      };
      if (editPatch.assigned_to) payload.assigned_to = Number(editPatch.assigned_to);
      await apiRequest(`/api/tickets/${selectedTicket.id}`, { method: "PATCH", body: payload, token });
      await openTicketDetail(selectedTicket.id);
      await fetchTickets();
      if (isStaff) await fetchStaffData();
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!commentText.trim() || !selectedTicket) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/tickets/${selectedTicket.id}/comments`, {
        method: "POST",
        body: { message: commentText, is_internal_note: isStaff ? isInternalNote : false },
        token,
      });
      setCommentText("");
      setIsInternalNote(false);
      await openTicketDetail(selectedTicket.id);
    } catch (err) {
      setErrorBanner(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (userId, newRole) => {
    try {
      await apiRequest(`/api/auth/users/${userId}/role`, {
        method: "PATCH",
        body: { role: newRole },
        token,
      });
      await fetchStaffData();
    } catch (err) {
      setErrorBanner(err.message);
    }
  };

  if (!token || !user) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 flex items-center justify-center p-4">
        <div className="w-full max-w-4xl grid md:grid-cols-2 bg-white rounded-2xl shadow-2xl overflow-hidden">
          <div className="bg-slate-900 text-white p-8 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-2 text-indigo-400 font-semibold text-sm uppercase tracking-wider">
                <Shield className="w-5 h-5" /> Enterprise IT Service Desk
              </div>
              <h1 className="text-3xl font-bold mt-3">ResolveDesk AI</h1>
              <p className="text-slate-300 mt-3 text-sm leading-relaxed">
                Role-based incident management with automated AI triage, SLA breach tracking, least-loaded agent routing, and ACID-compliant audit trails.
              </p>
            </div>

            <div className="mt-8">
              <p className="text-xs uppercase tracking-wider text-slate-400 font-semibold mb-3">
                1-Click Instant Demo Access
              </p>
              <div className="space-y-2.5">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    disabled={authLoading}
                    onClick={() => handleDemoLogin(acc.email, acc.pass)}
                    className="w-full text-left p-3 rounded-xl bg-slate-800/80 hover:bg-indigo-600/30 border border-slate-700 hover:border-indigo-400 transition flex items-center justify-between"
                  >
                    <div>
                      <div className="font-semibold text-sm text-white">Demo as {acc.label}</div>
                      <div className="text-xs text-slate-400">{acc.desc}</div>
                    </div>
                    <span className="text-xs font-medium text-indigo-300">Enter -&gt;</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="p-8 flex flex-col justify-center">
            <div className="flex gap-2 mb-6 bg-slate-100 p-1 rounded-lg">
              <button
                onClick={() => setAuthMode("login")}
                className={`flex-1 py-2 text-sm font-semibold rounded-md transition ${
                  authMode === "login" ? "bg-white shadow text-slate-900" : "text-slate-500"
                }`}
              >
                Sign In
              </button>
              <button
                onClick={() => setAuthMode("register")}
                className={`flex-1 py-2 text-sm font-semibold rounded-md transition ${
                  authMode === "register" ? "bg-white shadow text-slate-900" : "text-slate-500"
                }`}
              >
                Register Employee
              </button>
            </div>

            {authError && (
              <div className="mb-4 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm">
                {authError}
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-4">
              {authMode === "register" && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name</label>
                    <input
                      required
                      type="text"
                      value={authForm.name}
                      onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      placeholder="Adil Ansari"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Department</label>
                    <input
                      required
                      type="text"
                      value={authForm.department}
                      onChange={(e) => setAuthForm({ ...authForm, department: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      placeholder="Engineering"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Work Email</label>
                <input
                  required
                  type="email"
                  value={authForm.email}
                  onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  placeholder="name@resolvedesk.com"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Password</label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={authForm.password}
                  onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  placeholder="Minimum 6 characters"
                />
              </div>
              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg text-sm transition disabled:opacity-50"
              >
                {authLoading ? "Authenticating..." : authMode === "login" ? "Sign In" : "Create Account"}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Navbar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2 font-bold text-lg text-slate-900">
              <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center">
                <Shield className="w-5 h-5" />
              </div>
              ResolveDesk AI
            </div>

            <nav className="hidden md:flex items-center gap-1">
              <button
                onClick={() => setActiveTab("tickets")}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 ${
                  activeTab === "tickets" ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                <TicketIcon className="w-4 h-4" />
                {isStaff ? "Ticket Queue" : "My Tickets"}
              </button>

              {isStaff && (
                <button
                  onClick={() => {
                    setActiveTab("analytics");
                    fetchStaffData();
                  }}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 ${
                    activeTab === "analytics" ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <BarChart3 className="w-4 h-4" /> Analytics &amp; SLA
                </button>
              )}

              {isAdmin && (
                <button
                  onClick={() => {
                    setActiveTab("admin");
                    fetchStaffData();
                  }}
                  className={`px-3 py-1.5 rounded-lg text-sm font-medium flex items-center gap-1.5 ${
                    activeTab === "admin" ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <Users className="w-4 h-4" /> Audit &amp; Users
                </button>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowCreateModal(true)}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-semibold flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-4 h-4" /> New Ticket
            </button>

            <div className="hidden sm:flex flex-col items-end">
              <span className="text-sm font-semibold text-slate-800">{user.name}</span>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-100 text-indigo-700">
                {user.role}
              </span>
            </div>

            <button
              onClick={logout}
              title="Sign Out"
              className="p-2 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {errorBanner && (
          <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm flex items-center justify-between">
            <span>{errorBanner}</span>
            <button onClick={() => setErrorBanner("")}>
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* TAB 1: TICKETS */}
        {activeTab === "tickets" && (
          <div>
            <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm mb-5 flex flex-wrap gap-3 items-center justify-between">
              <div className="flex flex-wrap gap-2.5 items-center flex-1">
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search title or description..."
                    value={filters.search}
                    onChange={(e) => setFilters({ ...filters, search: e.target.value })}
                    onKeyDown={(e) => e.key === "Enter" && fetchTickets()}
                    className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg text-sm"
                  />
                </div>

                <select
                  value={filters.status}
                  onChange={(e) => setFilters({ ...filters, status: e.target.value })}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="">All Statuses</option>
                  <option value="OPEN">OPEN</option>
                  <option value="IN_PROGRESS">IN_PROGRESS</option>
                  <option value="RESOLVED">RESOLVED</option>
                  <option value="CLOSED">CLOSED</option>
                </select>

                <select
                  value={filters.priority}
                  onChange={(e) => setFilters({ ...filters, priority: e.target.value })}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="">All Priorities</option>
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>

                <select
                  value={filters.category}
                  onChange={(e) => setFilters({ ...filters, category: e.target.value })}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="">All Categories</option>
                  <option value="Network">Network</option>
                  <option value="Hardware">Hardware</option>
                  <option value="Software">Software</option>
                  <option value="Access">Access</option>
                  <option value="Other">Other</option>
                </select>

                <select
                  value={filters.sla_breached}
                  onChange={(e) => setFilters({ ...filters, sla_breached: e.target.value })}
                  className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                >
                  <option value="">All SLA States</option>
                  <option value="true">SLA Breached</option>
                  <option value="false">Within SLA</option>
                </select>
              </div>

              <button
                onClick={fetchTickets}
                className="px-3 py-1.5 border border-slate-300 hover:bg-slate-50 rounded-lg text-sm flex items-center gap-1.5 text-slate-700"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} /> Refresh
              </button>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-3 px-4">ID</th>
                    <th className="py-3 px-4">Incident</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Priority</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Assignee</th>
                    <th className="py-3 px-4">SLA Target</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {tickets.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400">
                        {loading ? "Loading tickets..." : "No tickets match the current filters."}
                      </td>
                    </tr>
                  ) : (
                    tickets.map((t) => (
                      <tr
                        key={t.id}
                        onClick={() => openTicketDetail(t.id)}
                        className="hover:bg-indigo-50/40 cursor-pointer transition"
                      >
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-500">#{t.id}</td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">{t.title}</div>
                          <div className="text-xs text-slate-500 mt-0.5">By {t.creator_name}</div>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-xs font-medium">
                            {t.category}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className={`px-2 py-0.5 rounded-md border text-xs font-semibold ${PRIORITY_STYLES[t.priority]}`}>
                            {t.priority}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${STATUS_STYLES[t.status]}`}>
                            {t.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-slate-700">{t.assignee_name || "Unassigned"}</td>
                        <td className="py-3.5 px-4">
                          {t.is_sla_breached ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-xs font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5" /> Breached
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium">
                              <Clock className="w-3.5 h-3.5" /> {formatDate(t.sla_due_at)}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: ANALYTICS */}
        {activeTab === "analytics" && analytics && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                <div className="text-xs font-semibold uppercase text-slate-500">Total Tickets</div>
                <div className="text-3xl font-bold text-slate-900 mt-1">{analytics.total_tickets}</div>
              </div>
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                <div className="text-xs font-semibold uppercase text-slate-500">Active Queue</div>
                <div className="text-3xl font-bold text-indigo-600 mt-1">
                  {analytics.open_tickets + analytics.in_progress_tickets}
                </div>
              </div>
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                <div className="text-xs font-semibold uppercase text-slate-500">SLA Compliance</div>
                <div className="text-3xl font-bold text-emerald-600 mt-1">{analytics.sla_compliance_rate}%</div>
                <div className="text-xs text-slate-500 mt-0.5">{analytics.sla_breached_count} breached</div>
              </div>
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                <div className="text-xs font-semibold uppercase text-slate-500">Avg Resolution Time</div>
                <div className="text-3xl font-bold text-slate-900 mt-1">
                  {analytics.avg_resolution_hours !== null ? `${analytics.avg_resolution_hours}h` : "-"}
                </div>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-6">
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                <h3 className="font-bold text-slate-900 mb-4">Tickets by Category</h3>
                <div className="space-y-3">
                  {Object.entries(analytics.by_category).map(([cat, count]) => (
                    <div key={cat}>
                      <div className="flex justify-between text-sm mb-1">
                        <span className="font-medium text-slate-700">{cat}</span>
                        <span className="font-semibold text-slate-900">{count}</span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-indigo-600 rounded-full"
                          style={{ width: `${(count / Math.max(1, analytics.total_tickets)) * 100}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                <h3 className="font-bold text-slate-900 mb-4">Agent Workload</h3>
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="text-xs uppercase text-slate-500 border-b">
                      <th className="pb-2">Agent</th>
                      <th className="pb-2">Department</th>
                      <th className="pb-2 text-right">Active</th>
                      <th className="pb-2 text-right">Resolved</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.agent_workload.map((a) => (
                      <tr key={a.agent_id}>
                        <td className="py-2.5 font-medium text-slate-900">{a.agent_name}</td>
                        <td className="py-2.5 text-slate-500">{a.department}</td>
                        <td className="py-2.5 text-right font-semibold text-indigo-600">{a.active_tickets}</td>
                        <td className="py-2.5 text-right font-semibold text-emerald-600">{a.resolved_tickets}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: ADMIN AUDIT & USERS */}
        {activeTab === "admin" && isAdmin && (
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <h3 className="font-bold text-slate-900 mb-4 flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-600" /> Role-Based Access Control (RBAC)
              </h3>
              <div className="divide-y divide-slate-100">
                {usersList.map((u) => (
                  <div key={u.id} className="py-3 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm text-slate-900">{u.name}</div>
                      <div className="text-xs text-slate-500">{u.email} - {u.department}</div>
                    </div>
                    <select
                      value={u.role}
                      disabled={u.id === user.id}
                      onChange={(e) => handleRoleChange(u.id, e.target.value)}
                      className="px-2.5 py-1 border border-slate-300 rounded-lg text-xs font-semibold bg-white"
                    >
                      <option value="EMPLOYEE">EMPLOYEE</option>
                      <option value="AGENT">AGENT</option>
                      <option value="ADMIN">ADMIN</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
              <h3 className="font-bold text-slate-900 mb-4 flex items-center gap-2">
                <FileText className="w-4 h-4 text-indigo-600" /> ACID Compliance Audit Trail
              </h3>
              <div className="space-y-3 max-h-[480px] overflow-y-auto pr-1">
                {auditLogs.map((log) => (
                  <div key={log.id} className="p-3 rounded-lg bg-slate-50 border border-slate-100 text-xs">
                    <div className="flex justify-between font-semibold text-slate-800">
                      <span>#{log.ticket_id} - {log.action}</span>
                      <span className="text-slate-400 font-normal">{formatDate(log.timestamp)}</span>
                    </div>
                    <div className="text-slate-600 mt-1">
                      By <strong>{log.actor_name}</strong>
                      {log.old_value ? ` (${log.old_value} -> ${log.new_value})` : `: ${log.new_value}`}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* CREATE TICKET MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-slate-900/50 z-40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Bot className="w-5 h-5 text-indigo-600" /> Log New IT Incident
              </h2>
              <button onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-500 bg-indigo-50 border border-indigo-100 p-3 rounded-lg mb-4">
              Leave Category and Priority on <strong>Auto (AI Triage)</strong> to let ResolveDesk AI classify your incident, assign the least-loaded IT agent, set the SLA deadline, and generate a 3-step troubleshooting fix automatically.
            </p>

            <form onSubmit={handleCreateTicket} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Issue Title</label>
                <input
                  required
                  minLength={5}
                  type="text"
                  value={createForm.title}
                  onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })}
                  placeholder="e.g., Corporate VPN disconnects every 5 minutes"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Detailed Description</label>
                <textarea
                  required
                  minLength={10}
                  rows={4}
                  value={createForm.description}
                  onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                  placeholder="Describe the error message, impact, and what you already tried..."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                  <select
                    value={createForm.category}
                    onChange={(e) => setCreateForm({ ...createForm, category: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    <option value="">Auto (AI Triage)</option>
                    <option value="Network">Network</option>
                    <option value="Hardware">Hardware</option>
                    <option value="Software">Software</option>
                    <option value="Access">Access</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                  <select
                    value={createForm.priority}
                    onChange={(e) => setCreateForm({ ...createForm, priority: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm bg-white"
                  >
                    <option value="">Auto (AI Triage)</option>
                    <option value="LOW">LOW</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="HIGH">HIGH</option>
                    <option value="CRITICAL">CRITICAL</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg disabled:opacity-50"
                >
                  {submitting ? "Running AI Triage..." : "Submit Incident"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TICKET DETAIL MODAL */}
      {selectedTicket && (
        <div className="fixed inset-0 bg-slate-900/50 z-40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono text-slate-500">TICKET #{selectedTicket.id}</span>
                  <span className={`px-2 py-0.5 rounded-full font-semibold ${STATUS_STYLES[selectedTicket.status]}`}>
                    {selectedTicket.status}
                  </span>
                  <span className={`px-2 py-0.5 rounded border font-semibold ${PRIORITY_STYLES[selectedTicket.priority]}`}>
                    {selectedTicket.priority}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                    {selectedTicket.category}
                  </span>
                </div>
                <h2 className="text-lg font-bold text-slate-900 mt-1.5">{selectedTicket.title}</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Created by {selectedTicket.creator_name} on {formatDate(selectedTicket.created_at)} | Assigned to{" "}
                  <strong>{selectedTicket.assignee_name || "Unassigned"}</strong>
                </p>
              </div>
              <button onClick={() => setSelectedTicket(null)} className="text-slate-400 hover:text-slate-700">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              <div className="text-sm text-slate-700 whitespace-pre-wrap bg-slate-50 p-4 rounded-xl border border-slate-200">
                {selectedTicket.description}
              </div>

              {/* AI Triage Card */}
              <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200">
                <div className="flex items-center justify-between text-xs font-bold text-indigo-800 mb-1.5">
                  <span className="flex items-center gap-1.5">
                    <Bot className="w-4 h-4" /> AI Auto-Triage Suggested Resolution
                  </span>
                  <span className="px-2 py-0.5 rounded bg-white text-indigo-700 border border-indigo-200">
                    {selectedTicket.ai_source} ({Math.round((selectedTicket.ai_confidence || 0.8) * 100)}%)
                  </span>
                </div>
                <p className="text-sm text-indigo-950 leading-relaxed">{selectedTicket.ai_suggested_fix}</p>
              </div>

              {/* Staff Update Controls */}
              {isStaff && (
                <div className="p-4 rounded-xl border border-slate-200 bg-white">
                  <div className="text-xs font-bold uppercase text-slate-500 mb-3">Agent / Admin Workbench Controls</div>
                  <div className="grid sm:grid-cols-4 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Status</label>
                      <select
                        value={editPatch.status}
                        onChange={(e) => setEditPatch({ ...editPatch, status: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                      >
                        <option value="OPEN">OPEN</option>
                        <option value="IN_PROGRESS">IN_PROGRESS</option>
                        <option value="RESOLVED">RESOLVED</option>
                        <option value="CLOSED">CLOSED</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Priority</label>
                      <select
                        value={editPatch.priority}
                        onChange={(e) => setEditPatch({ ...editPatch, priority: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                      >
                        <option value="LOW">LOW</option>
                        <option value="MEDIUM">MEDIUM</option>
                        <option value="HIGH">HIGH</option>
                        <option value="CRITICAL">CRITICAL</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">Assign Agent</label>
                      <select
                        value={editPatch.assigned_to}
                        onChange={(e) => setEditPatch({ ...editPatch, assigned_to: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-sm bg-white"
                      >
                        <option value="">Unassigned</option>
                        {usersList
                          .filter((u) => u.role === "AGENT" || u.role === "ADMIN")
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    <button
                      onClick={handleUpdateTicket}
                      disabled={submitting}
                      className="py-1.5 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-sm font-semibold flex items-center justify-center gap-1"
                    >
                      <CheckCircle2 className="w-4 h-4" /> Save
                    </button>
                  </div>
                </div>
              )}

              {/* Comments Thread */}
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-1.5">
                  <MessageSquare className="w-4 h-4 text-indigo-600" /> Discussion ({selectedTicket.comments.length})
                </h3>
                <div className="space-y-2.5 mb-3">
                  {selectedTicket.comments.length === 0 ? (
                    <p className="text-xs text-slate-400">No comments yet.</p>
                  ) : (
                    selectedTicket.comments.map((c) => (
                      <div
                        key={c.id}
                        className={`p-3 rounded-xl text-sm border ${
                          c.is_internal_note
                            ? "bg-amber-50 border-amber-200"
                            : "bg-slate-50 border-slate-200"
                        }`}
                      >
                        <div className="flex justify-between text-xs mb-1">
                          <span className="font-semibold text-slate-800">
                            {c.author_name} ({c.author_role})
                            {c.is_internal_note && (
                              <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 text-[10px] font-bold">
                                INTERNAL NOTE
                              </span>
                            )}
                          </span>
                          <span className="text-slate-400">{formatDate(c.created_at)}</span>
                        </div>
                        <p className="text-slate-700">{c.message}</p>
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={handleAddComment} className="space-y-2">
                  <textarea
                    rows={2}
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Add a reply or troubleshooting update..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                  />
                  <div className="flex items-center justify-between">
                    {isStaff ? (
                      <label className="flex items-center gap-2 text-xs text-amber-800 font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isInternalNote}
                          onChange={(e) => setIsInternalNote(e.target.checked)}
                        />
                        Mark as Internal Agent Note (hidden from employee)
                      </label>
                    ) : (
                      <div />
                    )}
                    <button
                      type="submit"
                      disabled={submitting || !commentText.trim()}
                      className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold disabled:opacity-50"
                    >
                      Post Comment
                    </button>
                  </div>
                </form>
              </div>

              {/* Ticket Audit Trail */}
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-2">Ticket Audit History</h3>
                <div className="space-y-1.5">
                  {selectedTicket.audit_logs.map((log) => (
                    <div key={log.id} className="text-xs text-slate-600 flex justify-between bg-slate-50 px-3 py-1.5 rounded-lg">
                      <span>
                        <strong>{log.action}</strong> by {log.actor_name}
                        {log.old_value ? ` (${log.old_value} -> ${log.new_value})` : `: ${log.new_value}`}
                      </span>
                      <span className="text-slate-400">{formatDate(log.timestamp)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}