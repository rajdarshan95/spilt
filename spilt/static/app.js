"use strict";

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const SCENES = ["coastal", "alpine", "metropolis"];

const PALETTE = [
  { solid: "#e6c27a", grad: "linear-gradient(90deg, #b88635 0%, #f3d697 100%)" }, // champagne gold
  { solid: "#2dd4bf", grad: "linear-gradient(90deg, #0d9488 0%, #5eead4 100%)" }, // electric teal
  { solid: "#93c5fd", grad: "linear-gradient(90deg, #3b82f6 0%, #bfdbfe 100%)" }, // ice sapphire
  { solid: "#d69e6c", grad: "linear-gradient(90deg, #a86432 0%, #f3c192 100%)" }, // rose bronze
  { solid: "#c4b5fd", grad: "linear-gradient(90deg, #7c3aed 0%, #ddd6fe 100%)" }, // soft violet
  { solid: "#fda4af", grad: "linear-gradient(90deg, #e11d48 0%, #fecdd3 100%)" }, // velvet rose
  { solid: "#6ee7b7", grad: "linear-gradient(90deg, #059669 0%, #a7f3d0 100%)" }, // mint emerald
  { solid: "#cbd5e1", grad: "linear-gradient(90deg, #64748b 0%, #e2e8f0 100%)" }, // platinum silver
];

const TOKEN_STORAGE_KEY = "tripsplit_auth_token";

const state = {
  user: null,
  trips: [],
  activeTripId: null,
  detail: null,
  payerMode: "single",
  leaderboardMode: "paid",
  sceneMode: "metropolis", // "coastal" | "alpine" | "metropolis"
  activeTab: "home", // mobile tab: "home" | "settle" | "add" | "history" | "account"
  deferredInstallPrompt: null,
  currentSceneIdx: 2,
  toastTimer: null,
  displayedTotals: {
    total: 0,
    avg: 0,
  },
};

const els = {
  authScreen: document.getElementById("auth-screen"),
  appShell: document.getElementById("app-shell"),
  authError: document.getElementById("auth-error"),
  loginForm: document.getElementById("login-form"),
  loginEmail: document.getElementById("login-email"),
  loginPassword: document.getElementById("login-password"),
  loginSubmit: document.getElementById("login-submit"),
  registerForm: document.getElementById("register-form"),
  registerName: document.getElementById("register-name"),
  registerEmail: document.getElementById("register-email"),
  registerPassword: document.getElementById("register-password"),
  registerConfirm: document.getElementById("register-confirm"),
  registerSubmit: document.getElementById("register-submit"),
  accountBtn: document.getElementById("account-btn"),
  headerUserAvatar: document.getElementById("header-user-avatar"),
  headerUserName: document.getElementById("header-user-name"),
  accountView: document.getElementById("account-view"),
  accountModalBackdrop: document.getElementById("account-modal-backdrop"),
  closeAccountModalBtn: document.getElementById("close-account-modal-btn"),
  profileAvatar: document.getElementById("profile-avatar"),
  profileName: document.getElementById("profile-name"),
  profileEmail: document.getElementById("profile-email"),
  accountNewTripBtn: document.getElementById("account-new-trip-btn"),
  accountExportCsvBtn: document.getElementById("account-export-csv-btn"),
  installPwaBtn: document.getElementById("install-pwa-btn"),
  openChangePwBtn: document.getElementById("open-change-pw-btn"),
  cancelChangePwBtn: document.getElementById("cancel-change-pw-btn"),
  changePasswordPanel: document.getElementById("change-password-panel"),
  changePasswordForm: document.getElementById("change-password-form"),
  currentPassword: document.getElementById("current-password"),
  newPassword: document.getElementById("new-password"),
  logoutBtn: document.getElementById("logout-btn"),
  tripSelect: document.getElementById("trip-select"),
  newTripBtn: document.getElementById("new-trip-btn"),
  exportCsvBtn: document.getElementById("export-csv-btn"),
  createTripPanel: document.getElementById("create-trip-panel"),
  cancelTripBtn: document.getElementById("cancel-trip-btn"),
  createTripForm: document.getElementById("create-trip-form"),
  tripNameInput: document.getElementById("trip-name-input"),
  emptyState: document.getElementById("empty-state"),
  emptyCreateTripForm: document.getElementById("empty-create-trip-form"),
  emptyTripNameInput: document.getElementById("empty-trip-name-input"),
  tripWorkspace: document.getElementById("trip-workspace"),
  onboardingMemberBanner: document.getElementById("onboarding-member-banner"),
  onboardingFocusMemberBtn: document.getElementById("onboarding-focus-member-btn"),
  membersSection: document.getElementById("members-section"),
  membersStepPill: document.getElementById("members-step-pill"),
  prereqAddMemberBtn: document.getElementById("prereq-add-member-btn"),
  activeTripName: document.getElementById("active-trip-name"),
  activeTripMeta: document.getElementById("active-trip-meta"),
  heroCrownPill: document.getElementById("hero-crown-pill"),
  heroCrownText: document.getElementById("hero-crown-text"),
  deleteTripBtn: document.getElementById("delete-trip-btn"),
  statTotal: document.getElementById("stat-total"),
  statMembers: document.getElementById("stat-members"),
  statExpenses: document.getElementById("stat-expenses"),
  statSettlements: document.getElementById("stat-settlements"),
  statAverage: document.getElementById("stat-average"),
  leaderboardEmpty: document.getElementById("leaderboard-empty"),
  leaderboardContent: document.getElementById("leaderboard-content"),
  podiumStage: document.getElementById("podium-stage"),
  donutChart: document.getElementById("donut-chart"),
  leaderboardBars: document.getElementById("leaderboard-bars"),
  kpiHighestName: document.getElementById("kpi-highest-name"),
  kpiHighestVal: document.getElementById("kpi-highest-val"),
  kpiLowestName: document.getElementById("kpi-lowest-name"),
  kpiLowestVal: document.getElementById("kpi-lowest-val"),
  kpiTransfersName: document.getElementById("kpi-transfers-name"),
  kpiTransfersVal: document.getElementById("kpi-transfers-val"),
  pulseMaxDesc: document.getElementById("pulse-max-desc"),
  pulseMaxMeta: document.getElementById("pulse-max-meta"),
  pulseAvgExp: document.getElementById("pulse-avg-exp"),
  pulseActivePayer: document.getElementById("pulse-active-payer"),
  pulseMultiCount: document.getElementById("pulse-multi-count"),
  pulseUnsettled: document.getElementById("pulse-unsettled"),
  calcAmount: document.getElementById("calc-amount"),
  calcPeople: document.getElementById("calc-people"),
  calcResult: document.getElementById("calc-result"),
  memberCountBadge: document.getElementById("member-count-badge"),
  addMemberForm: document.getElementById("add-member-form"),
  memberNameInput: document.getElementById("member-name-input"),
  membersList: document.getElementById("members-list"),
  expensePrereq: document.getElementById("expense-prereq"),
  addExpenseForm: document.getElementById("add-expense-form"),
  expenseDesc: document.getElementById("expense-desc"),
  singlePayerFields: document.getElementById("single-payer-fields"),
  expenseAmount: document.getElementById("expense-amount"),
  expensePayer: document.getElementById("expense-payer"),
  multiPayerFields: document.getElementById("multi-payer-fields"),
  multiTotalAmount: document.getElementById("multi-total-amount"),
  multiSplitEvenBtn: document.getElementById("multi-split-even-btn"),
  multiPayersList: document.getElementById("multi-payers-list"),
  multiPayerStatus: document.getElementById("multi-payer-status"),
  splitCheckboxes: document.getElementById("split-checkboxes"),
  selectAllBtn: document.getElementById("select-all-btn"),
  selectNoneBtn: document.getElementById("select-none-btn"),
  addExpenseSubmit: document.getElementById("add-expense-submit"),
  settlementsList: document.getElementById("settlements-list"),
  balancesBody: document.getElementById("balances-body"),
  expenseCountBadge: document.getElementById("expense-count-badge"),
  expensesList: document.getElementById("expenses-list"),
  toast: document.getElementById("toast"),
};

function formatINR(amount) {
  return inrFormatter.format(Number(amount || 0));
}

function animateCurrency(el, fromVal, toVal, duration = 520) {
  const start = performance.now();
  const delta = toVal - fromVal;
  if (Math.abs(delta) < 0.01) {
    el.textContent = formatINR(toVal);
    return;
  }
  function tick(now) {
    const t = Math.min((now - start) / duration, 1);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = formatINR(fromVal + delta * eased);
    if (t < 1) {
      requestAnimationFrame(tick);
    } else {
      el.textContent = formatINR(toVal);
    }
  }
  requestAnimationFrame(tick);
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text == null ? "" : String(text);
  return div.innerHTML;
}

function getInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getMemberColor(memberId) {
  const idx = Math.abs(Number(memberId || 0)) % PALETTE.length;
  return PALETTE[idx];
}

function formatDate(isoString) {
  if (!isoString) return "";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function showToast(message, type = "success") {
  clearTimeout(state.toastTimer);
  els.toast.textContent = message;
  els.toast.className = `toast ${type}`;
  state.toastTimer = setTimeout(() => {
    els.toast.className = "toast hidden";
  }, 3400);
}

/* =========================================================
   Dynamic Background Scene Controller
   ========================================================= */
function applyScene(sceneName) {
  document.querySelectorAll(".scene-layer").forEach((layer) => {
    layer.classList.toggle("active", layer.getAttribute("data-scene") === sceneName);
  });
}

function setSceneMode(mode) {
  const validMode = SCENES.includes(mode) ? mode : "metropolis";
  state.sceneMode = validMode;
  state.currentSceneIdx = Math.max(0, SCENES.indexOf(validMode));
  document.querySelectorAll("[data-scene-btn]").forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-scene-btn") === validMode);
  });
  applyScene(validMode);
}

/* =========================================================
   Cursor-Reactive Spotlight Glow on Smoked Glass Cards
   ========================================================= */
function bindSpotlights() {
  document.addEventListener("pointermove", (e) => {
    const card = e.target.closest(".spotlight");
    if (!card) return;
    const rect = card.getBoundingClientRect();
    card.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    card.style.setProperty("--my", `${e.clientY - rect.top}px`);
  });
}

/* =========================================================
   API & Auth Helpers
   ========================================================= */
function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function setStoredToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in private mode
  }
}

function showAuthError(msg) {
  if (!msg) {
    els.authError.textContent = "";
    els.authError.classList.add("hidden");
    return;
  }
  els.authError.textContent = msg;
  els.authError.classList.remove("hidden");
}

function setAuthMode(mode) {
  showAuthError("");
  document.querySelectorAll("[data-auth-mode]").forEach((btn) => {
    const active = btn.getAttribute("data-auth-mode") === mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  els.loginForm.classList.toggle("hidden", mode !== "login");
  els.registerForm.classList.toggle("hidden", mode !== "register");
}

function renderUserProfile() {
  const user = state.user;
  if (!user) return;
  const initials = getInitials(user.name || user.email);
  if (els.headerUserAvatar) els.headerUserAvatar.textContent = initials;
  if (els.headerUserName) els.headerUserName.textContent = user.name || user.email;
  if (els.profileAvatar) els.profileAvatar.textContent = initials;
  if (els.profileName) els.profileName.textContent = user.name || "User";
  if (els.profileEmail) els.profileEmail.textContent = user.email || "";
}

function setMobileTab(tab) {
  state.activeTab = tab;
  document.body.setAttribute("data-active-tab", tab);
  document.querySelectorAll("[data-mobile-tab]").forEach((btn) => {
    const active = btn.getAttribute("data-mobile-tab") === tab;
    btn.classList.toggle("active", active);
    if (active) {
      btn.setAttribute("aria-current", "page");
    } else {
      btn.removeAttribute("aria-current");
    }
  });
  window.scrollTo({ top: 0, behavior: "instant" });
}

function openAccountModal() {
  if (!els.accountView || !els.accountModalBackdrop) return;
  els.accountView.classList.add("modal-open");
  els.accountModalBackdrop.classList.remove("hidden");
}

function closeAccountModal() {
  if (!els.accountView || !els.accountModalBackdrop) return;
  els.accountView.classList.remove("modal-open");
  els.accountModalBackdrop.classList.add("hidden");
  setChangePasswordPanelOpen(false);
}

function setChangePasswordPanelOpen(open) {
  if (!els.changePasswordPanel || !els.openChangePwBtn) return;
  els.changePasswordPanel.classList.toggle("hidden", !open);
  els.openChangePwBtn.classList.toggle("hidden", open);
  if (!open) {
    if (els.currentPassword) els.currentPassword.value = "";
    if (els.newPassword) els.newPassword.value = "";
  } else if (els.currentPassword) {
    els.currentPassword.focus();
  }
}

function focusAddMember() {
  if (window.innerWidth <= 768) {
    setMobileTab("home");
  }
  requestAnimationFrame(() => {
    if (els.membersSection) {
      els.membersSection.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    if (els.memberNameInput) {
      els.memberNameInput.focus({ preventScroll: true });
    }
  });
}

function showAuthenticatedApp(user) {
  state.user = user;
  renderUserProfile();
  els.authScreen.classList.add("hidden");
  els.appShell.classList.remove("hidden");
  showAuthError("");
}

function showAuthScreen() {
  state.user = null;
  state.trips = [];
  state.activeTripId = null;
  state.detail = null;
  closeAccountModal();
  els.appShell.classList.add("hidden");
  els.authScreen.classList.remove("hidden");
}

async function apiRequest(url, options = {}) {
  const token = getStoredToken();
  const headers = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const res = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers,
  });

  if (res.status === 204) {
    return null;
  }

  let data = null;
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    data = await res.json();
  }

  if (res.status === 401 && !url.startsWith("/api/auth/login") && !url.startsWith("/api/auth/register")) {
    setStoredToken(null);
    showAuthScreen();
    throw new Error((data && data.detail) || "Please sign in to continue.");
  }

  if (!res.ok) {
    const detail = data && data.detail ? data.detail : `Request failed (${res.status})`;
    throw new Error(detail);
  }
  return data;
}

async function loadTrips(preferredTripId = null) {
  const trips = await apiRequest("/api/trips");
  state.trips = trips;

  if (trips.length === 0) {
    state.activeTripId = null;
    state.detail = null;
    renderTripSelector();
    els.tripWorkspace.classList.add("hidden");
    els.emptyState.classList.remove("hidden");
    els.exportCsvBtn.disabled = true;
    return;
  }

  const targetId =
    preferredTripId && trips.some((t) => t.id === preferredTripId)
      ? preferredTripId
      : state.activeTripId && trips.some((t) => t.id === state.activeTripId)
        ? state.activeTripId
        : trips[0].id;

  state.activeTripId = targetId;
  renderTripSelector();
  els.emptyState.classList.add("hidden");
  els.tripWorkspace.classList.remove("hidden");
  els.exportCsvBtn.disabled = false;

  await loadTripDetail(targetId);
}

async function loadTripDetail(tripId) {
  const detail = await apiRequest(`/api/trips/${tripId}`);
  state.detail = detail;
  renderDetail();
}

function renderTripSelector() {
  if (state.trips.length === 0) {
    els.tripSelect.innerHTML = `<option value="">No trips</option>`;
    els.tripSelect.disabled = true;
    return;
  }

  els.tripSelect.disabled = false;
  els.tripSelect.innerHTML = state.trips
    .map((t) => {
      const selected = t.id === state.activeTripId ? "selected" : "";
      return `<option value="${t.id}" ${selected}>${escapeHtml(t.name)} (${formatINR(t.total_inr)})</option>`;
    })
    .join("");
}

function setPayerMode(mode) {
  state.payerMode = mode;
  document.querySelectorAll("[data-payer-mode]").forEach((btn) => {
    const active = btn.getAttribute("data-payer-mode") === mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  els.singlePayerFields.classList.toggle("hidden", mode !== "single");
  els.multiPayerFields.classList.toggle("hidden", mode !== "multi");
  if (mode === "multi") {
    updateMultiPayerStatus();
  }
}

function getMultiPayerEntries() {
  const entries = [];
  els.multiPayersList.querySelectorAll(".multi-payer-row").forEach((row) => {
    const cb = row.querySelector('input[type="checkbox"]');
    const input = row.querySelector('input[type="number"]');
    if (cb && cb.checked) {
      const val = Number(input.value);
      entries.push({
        member_id: Number(cb.value),
        amount_inr: Number.isFinite(val) ? val : 0,
      });
    }
  });
  return entries;
}

function updateMultiPayerStatus() {
  const entries = getMultiPayerEntries();
  const sumPaise = entries.reduce(
    (acc, e) => acc + Math.round((e.amount_inr > 0 ? e.amount_inr : 0) * 100),
    0
  );
  const sumInr = sumPaise / 100;
  const targetVal = els.multiTotalAmount.value.trim();

  if (entries.length === 0) {
    els.multiPayerStatus.className = "multi-status";
    els.multiPayerStatus.textContent = "Select 2 or more people and enter what each paid.";
    return;
  }

  if (!targetVal) {
    if (sumPaise > 0) {
      els.multiPayerStatus.className = "multi-status ok";
      els.multiPayerStatus.textContent = `${entries.length} payer(s) selected · Auto total: ${formatINR(sumInr)}`;
    } else {
      els.multiPayerStatus.className = "multi-status warn";
      els.multiPayerStatus.textContent = "Enter the ₹ amount paid by each selected person.";
    }
    return;
  }

  const targetPaise = Math.round(Number(targetVal) * 100);
  const diffPaise = targetPaise - sumPaise;
  if (diffPaise === 0 && targetPaise > 0) {
    els.multiPayerStatus.className = "multi-status ok";
    els.multiPayerStatus.textContent = `✓ Matches total ${formatINR(targetPaise / 100)} (${entries.length} payers)`;
  } else if (diffPaise > 0) {
    els.multiPayerStatus.className = "multi-status warn";
    els.multiPayerStatus.textContent = `Paid ${formatINR(sumInr)} of ${formatINR(targetPaise / 100)} · ${formatINR(diffPaise / 100)} remaining`;
  } else {
    els.multiPayerStatus.className = "multi-status warn";
    els.multiPayerStatus.textContent = `Paid ${formatINR(sumInr)} exceeds total by ${formatINR(-diffPaise / 100)}`;
  }
}

/* =========================================================
   Leaderboard: Top-3 Podium Stage + Holographic Donut + Bars
   ========================================================= */
function renderLeaderboard() {
  const { summary, balances } = state.detail;
  const isPaidMode = state.leaderboardMode === "paid";

  const rows = balances
    .map((b) => ({
      member_id: b.member_id,
      name: b.name,
      paise: isPaidMode ? b.paid_paise : b.share_paise,
      inr: isPaidMode ? b.paid_inr : b.share_inr,
      color: getMemberColor(b.member_id),
    }))
    .sort((a, b) => b.paise - a.paise || a.name.localeCompare(b.name));

  const grandTotalPaise = rows.reduce((acc, r) => acc + r.paise, 0);
  const hasData = rows.length > 0 && grandTotalPaise > 0;

  els.leaderboardEmpty.classList.toggle("hidden", hasData);
  els.leaderboardContent.classList.toggle("hidden", !hasData);

  // Hero crown always highlights top actual out-of-pocket spender
  const topPayer = [...balances].sort((a, b) => b.paid_paise - a.paid_paise)[0];
  if (topPayer && topPayer.paid_paise > 0 && summary.total_paise > 0) {
    const sharePct = Math.round((topPayer.paid_paise / summary.total_paise) * 100);
    els.heroCrownPill.classList.remove("hidden");
    els.heroCrownText.textContent = `Top Spender: ${topPayer.name} · ${formatINR(topPayer.paid_inr)} (${sharePct}%)`;
  } else {
    els.heroCrownPill.classList.add("hidden");
  }

  if (!hasData) {
    els.podiumStage.innerHTML = "";
    els.donutChart.innerHTML = "";
    els.leaderboardBars.innerHTML = "";
    return;
  }

  // Leaderboard KPI Strip: Highest Paid, Lowest Paid, Most Transfers
  const paidSorted = [...balances].sort((a, b) => b.paid_paise - a.paid_paise || a.name.localeCompare(b.name));
  const highest = paidSorted[0];
  const lowest = paidSorted[paidSorted.length - 1];

  if (highest) {
    els.kpiHighestName.textContent = highest.name;
    els.kpiHighestVal.textContent = formatINR(highest.paid_inr);
  }
  if (lowest) {
    els.kpiLowestName.textContent = lowest.name;
    els.kpiLowestVal.textContent = formatINR(lowest.paid_inr);
  }

  const { settlements } = state.detail;
  const transferCounts = new Map();
  balances.forEach((b) => transferCounts.set(b.name, { out: 0, in: 0, total: 0 }));
  settlements.forEach((s) => {
    const sender = transferCounts.get(s.from_name) || { out: 0, in: 0, total: 0 };
    sender.out += 1;
    sender.total += 1;
    transferCounts.set(s.from_name, sender);

    const receiver = transferCounts.get(s.to_name) || { out: 0, in: 0, total: 0 };
    receiver.in += 1;
    receiver.total += 1;
    transferCounts.set(s.to_name, receiver);
  });

  const mostTransfers = [...transferCounts.entries()].sort(
    (a, b) => b[1].total - a[1].total || b[1].out - a[1].out || a[0].localeCompare(b[0])
  )[0];

  if (mostTransfers && mostTransfers[1].total > 0) {
    const [tName, tStats] = mostTransfers;
    els.kpiTransfersName.textContent = tName;
    const parts = [];
    if (tStats.out > 0) parts.push(`${tStats.out} send`);
    if (tStats.in > 0) parts.push(`${tStats.in} receive`);
    els.kpiTransfersVal.textContent = `${tStats.total} total (${parts.join(", ")})`;
  } else {
    els.kpiTransfersName.textContent = "All Settled";
    els.kpiTransfersVal.textContent = "0 transfers";
  }

  const maxPaise = Math.max(rows[0].paise, 1);

  // Top-3 Podium Stage (arranged as 2nd - 1st - 3rd)
  const topThree = rows.slice(0, 3);
  const podiumOrder = [];
  if (topThree[1]) podiumOrder.push({ ...topThree[1], rank: 2, targetHeight: 84 });
  if (topThree[0]) podiumOrder.push({ ...topThree[0], rank: 1, targetHeight: 118 });
  if (topThree[2]) podiumOrder.push({ ...topThree[2], rank: 3, targetHeight: 62 });

  els.podiumStage.innerHTML = podiumOrder
    .map((p) => {
      const pct = grandTotalPaise > 0 ? ((p.paise / grandTotalPaise) * 100).toFixed(1) : "0.0";
      const avatarBg =
        p.rank === 1
          ? "linear-gradient(135deg, #f5d896 0%, #c69237 100%)"
          : p.rank === 2
            ? "linear-gradient(135deg, #e2e8f0 0%, #94a3b8 100%)"
            : "linear-gradient(135deg, #f4be91 0%, #ae6c3a 100%)";

      return `
        <div class="podium-slot place-${p.rank}">
          <div class="podium-person">
            ${p.rank === 1 ? `<span class="podium-crown" aria-hidden="true">👑</span>` : ""}
            <span class="podium-avatar" style="background: ${avatarBg}">${escapeHtml(getInitials(p.name))}</span>
            <span class="podium-name">${escapeHtml(p.name)}</span>
            <span class="podium-amount">${formatINR(p.inr)}</span>
            <span class="podium-pct">${pct}%</span>
          </div>
          <div class="podium-pedestal" data-target-height="${p.targetHeight}px" style="height: 16px">
            #${p.rank}
          </div>
        </div>
      `;
    })
    .join("");

  requestAnimationFrame(() => {
    els.podiumStage.querySelectorAll(".podium-pedestal").forEach((ped) => {
      ped.style.height = ped.getAttribute("data-target-height") || "60px";
    });
  });

  // Holographic SVG Donut Ring
  const radius = 82;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const slicesHtml = rows
    .filter((r) => r.paise > 0)
    .map((r) => {
      const frac = r.paise / grandTotalPaise;
      const dashLen = frac * circumference;
      const pct = (frac * 100).toFixed(1);
      const html = `
        <circle
          class="donut-slice"
          cx="112"
          cy="112"
          r="${radius}"
          stroke="${r.color.solid}"
          stroke-dasharray="${dashLen} ${circumference}"
          stroke-dashoffset="${-offset}"
          data-member-name="${escapeHtml(r.name)}"
          data-member-inr="${escapeHtml(formatINR(r.inr))}"
          data-member-pct="${pct}%"
        ></circle>
      `;
      offset += dashLen;
      return html;
    })
    .join("");

  const centerTitle = isPaidMode ? "Total Paid" : "Total Share";
  const centerTotal = formatINR(grandTotalPaise / 100);
  const activeCount = rows.filter((r) => r.paise > 0).length;
  const defaultSub = `${activeCount} active`;

  els.donutChart.innerHTML = `
    <svg class="donut-svg" viewBox="0 0 224 224" aria-label="Trip spending breakdown">
      <circle cx="112" cy="112" r="${radius}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="20"></circle>
      ${slicesHtml}
    </svg>
    <div class="donut-center">
      <span id="donut-center-label" class="donut-center-label">${centerTitle}</span>
      <strong id="donut-center-value" class="donut-center-value">${centerTotal}</strong>
      <span id="donut-center-sub" class="donut-center-sub">${defaultSub}</span>
    </div>
  `;

  const centerLabelEl = document.getElementById("donut-center-label");
  const centerValueEl = document.getElementById("donut-center-value");
  const centerSubEl = document.getElementById("donut-center-sub");

  els.donutChart.querySelectorAll(".donut-slice").forEach((slice) => {
    slice.addEventListener("mouseenter", () => {
      centerLabelEl.textContent = slice.getAttribute("data-member-name");
      centerValueEl.textContent = slice.getAttribute("data-member-inr");
      centerSubEl.textContent = slice.getAttribute("data-member-pct");
    });
    slice.addEventListener("mouseleave", () => {
      centerLabelEl.textContent = centerTitle;
      centerValueEl.textContent = centerTotal;
      centerSubEl.textContent = defaultSub;
    });
  });

  // Ranked Bars Below
  els.leaderboardBars.innerHTML = rows
    .map((r, index) => {
      const rank = index + 1;
      const pctOfTotal = grandTotalPaise > 0 ? ((r.paise / grandTotalPaise) * 100).toFixed(1) : "0.0";
      const barWidth = maxPaise > 0 ? Math.max((r.paise / maxPaise) * 100, r.paise > 0 ? 4 : 0) : 0;
      const medalClass = rank <= 3 ? `medal-${rank}` : "";
      const rankLabel = rank === 1 ? "👑" : String(rank);
      const isLeader = rank === 1 && r.paise > 0;
      const leaderTag = isLeader
        ? `<span class="lb-crown-tag">${isPaidMode ? "Top Spender" : "Highest Share"}</span>`
        : "";

      return `
        <div class="lb-row ${isLeader ? "rank-1" : ""}">
          <div class="lb-row-top">
            <div class="lb-person">
              <span class="lb-rank ${medalClass}">${rankLabel}</span>
              <span class="lb-avatar" style="background: ${r.color.solid}">${escapeHtml(getInitials(r.name))}</span>
              <span class="lb-name">${escapeHtml(r.name)}</span>
              ${leaderTag}
            </div>
            <div class="lb-metrics">
              <span class="lb-amount">${formatINR(r.inr)}</span>
              <span class="lb-pct">${pctOfTotal}%</span>
            </div>
          </div>
          <div class="lb-track">
            <div
              class="lb-fill"
              data-target-width="${barWidth.toFixed(1)}%"
              style="background: ${isLeader ? "linear-gradient(90deg, #c69237 0%, #f5d896 100%)" : r.color.grad}"
            ></div>
          </div>
        </div>
      `;
    })
    .join("");

  requestAnimationFrame(() => {
    els.leaderboardBars.querySelectorAll(".lb-fill").forEach((bar) => {
      bar.style.width = bar.getAttribute("data-target-width") || "0%";
    });
  });
}

function updateQuickCalc() {
  const bill = Number(els.calcAmount.value);
  const people = Math.max(1, Math.floor(Number(els.calcPeople.value) || 1));
  if (!Number.isFinite(bill) || bill <= 0) {
    els.calcResult.textContent = formatINR(0);
    return;
  }
  els.calcResult.textContent = formatINR(bill / people);
}

function renderTripPulse() {
  const { summary, expenses, settlements, members } = state.detail;

  // Keep quick calculator people count sensible when empty/untouched
  if (!els.calcAmount.value.trim() && members.length > 0) {
    els.calcPeople.value = String(members.length);
  }
  updateQuickCalc();

  if (expenses.length === 0) {
    els.pulseMaxDesc.textContent = "—";
    els.pulseMaxMeta.textContent = "No expenses yet";
    els.pulseAvgExp.textContent = formatINR(0);
    els.pulseActivePayer.textContent = "—";
    els.pulseMultiCount.textContent = "0";
    els.pulseUnsettled.textContent = formatINR(0);
    return;
  }

  // Largest single expense
  const largest = [...expenses].sort((a, b) => b.amount_paise - a.amount_paise)[0];
  els.pulseMaxDesc.textContent = largest.description;
  const payerCount = Array.isArray(largest.payers) ? largest.payers.length : 1;
  els.pulseMaxMeta.textContent =
    payerCount > 1
      ? `${formatINR(largest.amount_inr)} · ${payerCount} payers`
      : `${formatINR(largest.amount_inr)} · paid by ${largest.payer_name}`;

  // Average expense
  els.pulseAvgExp.textContent = formatINR(summary.total_inr / expenses.length);

  // Most active payer (by number of bills contributed to)
  const billCounts = new Map();
  let multiCount = 0;
  expenses.forEach((exp) => {
    const payers =
      Array.isArray(exp.payers) && exp.payers.length > 0
        ? exp.payers
        : [{ name: exp.payer_name }];
    if (payers.length > 1) multiCount += 1;
    payers.forEach((p) => {
      billCounts.set(p.name, (billCounts.get(p.name) || 0) + 1);
    });
  });

  const topActive = [...billCounts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0])
  )[0];
  els.pulseActivePayer.textContent = topActive ? `${topActive[0]} (${topActive[1]})` : "—";
  els.pulseMultiCount.textContent = String(multiCount);

  // Total unsettled transfer volume
  const unsettledPaise = settlements.reduce((acc, s) => acc + Number(s.amount_paise || 0), 0);
  els.pulseUnsettled.textContent = formatINR(unsettledPaise / 100);
}

function renderDetail() {
  const { trip, summary, members, expenses, balances, settlements } = state.detail;

  els.activeTripName.textContent = trip.name;
  els.activeTripMeta.textContent = `Created ${formatDate(trip.created_at)}`;

  const avgInr = summary.member_count > 0 ? summary.total_inr / summary.member_count : 0;
  animateCurrency(els.statTotal, state.displayedTotals.total, summary.total_inr);
  animateCurrency(els.statAverage, state.displayedTotals.avg, avgInr);
  state.displayedTotals.total = summary.total_inr;
  state.displayedTotals.avg = avgInr;

  els.statMembers.textContent = String(summary.member_count);
  els.statExpenses.textContent = String(summary.expense_count);
  els.statSettlements.textContent = String(settlements.length);
  els.memberCountBadge.textContent = String(members.length);
  els.expenseCountBadge.textContent = String(expenses.length);

  renderLeaderboard();
  renderTripPulse();

  // Members chips
  if (members.length === 0) {
    els.membersList.innerHTML = `<p class="placeholder-text">No members added yet.</p>`;
  } else {
    els.membersList.innerHTML = members
      .map((m) => {
        const color = getMemberColor(m.id);
        return `
          <span class="member-chip">
            <span class="member-dot" style="background: ${color.solid}">${escapeHtml(getInitials(m.name))}</span>
            <span>${escapeHtml(m.name)}</span>
            <button
              class="icon-delete"
              type="button"
              title="Remove ${escapeHtml(m.name)}"
              data-delete-member="${m.id}"
              aria-label="Remove ${escapeHtml(m.name)}"
            >×</button>
          </span>
        `;
      })
      .join("");
  }

  // Expense form payer & split checkboxes + Step 1 onboarding guidance
  const hasMembers = members.length > 0;
  if (els.onboardingMemberBanner) {
    els.onboardingMemberBanner.classList.toggle("hidden", hasMembers);
  }
  if (els.membersSection) {
    els.membersSection.classList.toggle("needs-members", !hasMembers);
  }
  if (els.membersStepPill) {
    els.membersStepPill.classList.toggle("hidden", hasMembers);
  }
  els.expensePrereq.classList.toggle("hidden", hasMembers);
  els.expenseDesc.disabled = !hasMembers;
  els.expenseAmount.disabled = !hasMembers;
  els.expensePayer.disabled = !hasMembers;
  els.addExpenseSubmit.disabled = !hasMembers;

  if (hasMembers) {
    const previousPayer = Number(els.expensePayer.value);
    els.expensePayer.innerHTML = members
      .map((m) => `<option value="${m.id}">${escapeHtml(m.name)}</option>`)
      .join("");
    if (members.some((m) => m.id === previousPayer)) {
      els.expensePayer.value = String(previousPayer);
    }

    els.multiPayersList.innerHTML = members
      .map(
        (m, idx) => `
          <div class="multi-payer-row ${idx < 2 ? "selected" : ""}">
            <label class="multi-payer-check">
              <input type="checkbox" data-mp-check="${m.id}" value="${m.id}" ${idx < 2 ? "checked" : ""} />
              <span>${escapeHtml(m.name)}</span>
            </label>
            <input
              type="number"
              class="multi-payer-amount"
              data-mp-amount="${m.id}"
              min="0.01"
              step="0.01"
              placeholder="₹ 0.00"
              ${idx < 2 ? "" : "disabled"}
            />
          </div>
        `
      )
      .join("");

    els.splitCheckboxes.innerHTML = members
      .map(
        (m) => `
        <label class="checkbox-pill">
          <input type="checkbox" name="participant" value="${m.id}" checked />
          <span>${escapeHtml(m.name)}</span>
        </label>
      `
      )
      .join("");

    updateMultiPayerStatus();
  } else {
    els.expensePayer.innerHTML = "";
    els.multiPayersList.innerHTML = "";
    els.splitCheckboxes.innerHTML = "";
  }

  // Settlements
  if (expenses.length === 0 || members.length === 0) {
    els.settlementsList.innerHTML = `<p class="placeholder-text">Add expenses to calculate settlements.</p>`;
  } else if (settlements.length === 0) {
    els.settlementsList.innerHTML = `<div class="settled-banner">✦ Everyone is completely settled up!</div>`;
  } else {
    els.settlementsList.innerHTML = settlements
      .map(
        (s) => `
        <div class="settlement-item">
          <div class="settlement-flow">
            <strong>${escapeHtml(s.from_name)}</strong>
            <span class="settlement-arrow">pays</span>
            <strong>${escapeHtml(s.to_name)}</strong>
          </div>
          <span class="settlement-amount">${formatINR(s.amount_inr)}</span>
        </div>
      `
      )
      .join("");
  }

  // Balances table
  if (balances.length === 0) {
    els.balancesBody.innerHTML = `<tr><td colspan="4" class="muted">No members yet.</td></tr>`;
  } else {
    els.balancesBody.innerHTML = balances
      .map((b) => {
        const cls = b.net_paise > 0 ? "net-pos" : b.net_paise < 0 ? "net-neg" : "net-zero";
        const prefix = b.net_paise > 0 ? "+" : "";
        return `
          <tr>
            <td><strong>${escapeHtml(b.name)}</strong></td>
            <td class="num">${formatINR(b.paid_inr)}</td>
            <td class="num">${formatINR(b.share_inr)}</td>
            <td class="num ${cls}">${prefix}${formatINR(b.net_inr)}</td>
          </tr>
        `;
      })
      .join("");
  }

  // Expenses list
  if (expenses.length === 0) {
    els.expensesList.innerHTML = `<p class="placeholder-text">No expenses recorded yet.</p>`;
  } else {
    els.expensesList.innerHTML = expenses
      .map((exp) => {
        const payers =
          Array.isArray(exp.payers) && exp.payers.length > 0
            ? exp.payers
            : [{ member_id: exp.payer_id, name: exp.payer_name, amount_inr: exp.amount_inr }];
        const isMulti = payers.length > 1;
        const splitLabel =
          exp.participant_ids.length === members.length
            ? `All (${members.length})`
            : exp.participant_names.join(", ");

        const payerSummary = isMulti
          ? `<div class="expense-payers-chips">
              ${payers
                .map(
                  (p) =>
                    `<span class="payer-chip">${escapeHtml(p.name)}: ${formatINR(p.amount_inr)}</span>`
                )
                .join("")}
            </div>`
          : "";

        return `
          <div class="expense-item">
            <div class="expense-main">
              <div class="expense-title">
                <span>${escapeHtml(exp.description)}</span>
                ${isMulti ? `<span class="multi-badge">${payers.length} payers</span>` : ""}
              </div>
              <div class="expense-meta">
                ${isMulti ? "Split payment" : `Paid by <strong>${escapeHtml(exp.payer_name)}</strong>`}
                · Split: ${escapeHtml(splitLabel)} · ${escapeHtml(formatDate(exp.created_at))}
              </div>
              ${payerSummary}
            </div>
            <div class="expense-right">
              <span class="expense-amount">${formatINR(exp.amount_inr)}</span>
              <button
                class="icon-delete"
                type="button"
                title="Delete expense"
                data-delete-expense="${exp.id}"
                aria-label="Delete ${escapeHtml(exp.description)}"
              >✕</button>
            </div>
          </div>
        `;
      })
      .join("");
  }
}

async function handleCreateTrip(name) {
  try {
    const trip = await apiRequest("/api/trips", {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    els.createTripPanel.classList.add("hidden");
    els.tripNameInput.value = "";
    els.emptyTripNameInput.value = "";
    await loadTrips(trip.id);
    showToast(`Created trip "${trip.name}"`);
  } catch (err) {
    showToast(err.message, "error");
  }
}

// Scene switcher listeners
document.querySelectorAll("[data-scene-btn]").forEach((btn) => {
  btn.addEventListener("click", () => {
    setSceneMode(btn.getAttribute("data-scene-btn"));
  });
});

// Event bindings
els.tripSelect.addEventListener("change", async (e) => {
  const tripId = Number(e.target.value);
  if (!tripId) return;
  state.activeTripId = tripId;
  await loadTripDetail(tripId);
});

els.newTripBtn.addEventListener("click", () => {
  els.createTripPanel.classList.toggle("hidden");
  if (!els.createTripPanel.classList.contains("hidden")) {
    els.tripNameInput.focus();
  }
});

els.cancelTripBtn.addEventListener("click", () => {
  els.createTripPanel.classList.add("hidden");
});

els.createTripForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = els.tripNameInput.value.trim();
  if (!name) return;
  await handleCreateTrip(name);
});

els.emptyCreateTripForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = els.emptyTripNameInput.value.trim();
  if (!name) return;
  await handleCreateTrip(name);
});

els.deleteTripBtn.addEventListener("click", async () => {
  if (!state.activeTripId || !state.detail) return;
  const confirmed = window.confirm(`Delete trip "${state.detail.trip.name}" and all its data?`);
  if (!confirmed) return;
  try {
    await apiRequest(`/api/trips/${state.activeTripId}`, { method: "DELETE" });
    showToast("Trip deleted");
    await loadTrips();
  } catch (err) {
    showToast(err.message, "error");
  }
});

async function handleExportCsv() {
  if (!state.activeTripId) return;
  try {
    const token = getStoredToken();
    const res = await fetch(`/api/trips/${state.activeTripId}/export.csv`, {
      credentials: "same-origin",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new Error("Failed to export CSV.");
    }
    const blob = await res.blob();
    const cd = res.headers.get("content-disposition") || "";
    const match = cd.match(/filename="?([^"]+)"?/i);
    const filename = match ? match[1] : `tripsplit_${state.activeTripId}.csv`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast("CSV summary exported");
  } catch (err) {
    showToast(err.message, "error");
  }
}

els.exportCsvBtn.addEventListener("click", handleExportCsv);
if (els.accountExportCsvBtn) {
  els.accountExportCsvBtn.addEventListener("click", handleExportCsv);
}

// Leaderboard mode toggle
document.querySelectorAll("[data-lb-mode]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const mode = btn.getAttribute("data-lb-mode");
    if (!mode || mode === state.leaderboardMode) return;
    state.leaderboardMode = mode;
    document.querySelectorAll("[data-lb-mode]").forEach((b) => {
      const active = b === btn;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", String(active));
    });
    if (state.detail) {
      renderLeaderboard();
    }
  });
});

// Payer mode toggle
document.querySelectorAll("[data-payer-mode]").forEach((btn) => {
  btn.addEventListener("click", () => {
    setPayerMode(btn.getAttribute("data-payer-mode"));
  });
});

// Multi-payer row interactions
els.multiPayersList.addEventListener("change", (e) => {
  const cb = e.target.closest("[data-mp-check]");
  if (!cb) return;
  const row = cb.closest(".multi-payer-row");
  const amountInput = row.querySelector("[data-mp-amount]");
  row.classList.toggle("selected", cb.checked);
  amountInput.disabled = !cb.checked;
  if (!cb.checked) {
    amountInput.value = "";
  } else {
    amountInput.focus();
  }
  updateMultiPayerStatus();
});

els.multiPayersList.addEventListener("input", () => {
  updateMultiPayerStatus();
});

els.multiTotalAmount.addEventListener("input", () => {
  updateMultiPayerStatus();
});

els.multiSplitEvenBtn.addEventListener("click", () => {
  const totalVal = Number(els.multiTotalAmount.value);
  if (!Number.isFinite(totalVal) || totalVal <= 0) {
    showToast("Enter a Total Expense amount first to split evenly.", "error");
    els.multiTotalAmount.focus();
    return;
  }
  const checkedRows = Array.from(els.multiPayersList.querySelectorAll(".multi-payer-row")).filter(
    (r) => {
      const cb = r.querySelector("[data-mp-check]");
      return cb && cb.checked;
    }
  );
  if (checkedRows.length === 0) {
    showToast("Select at least one payer first.", "error");
    return;
  }
  const totalPaise = Math.round(totalVal * 100);
  const base = Math.floor(totalPaise / checkedRows.length);
  const rem = totalPaise % checkedRows.length;
  checkedRows.forEach((row, idx) => {
    const sharePaise = base + (idx < rem ? 1 : 0);
    row.querySelector("[data-mp-amount]").value = (sharePaise / 100).toFixed(2);
  });
  updateMultiPayerStatus();
});

els.addMemberForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.activeTripId) return;
  const name = els.memberNameInput.value.trim();
  if (!name) return;

  try {
    await apiRequest(`/api/trips/${state.activeTripId}/members`, {
      method: "POST",
      body: JSON.stringify({ name }),
    });
    els.memberNameInput.value = "";
    await loadTrips(state.activeTripId);
    showToast(`Added ${name}`);
  } catch (err) {
    showToast(err.message, "error");
  }
});

els.membersList.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-delete-member]");
  if (!btn || !state.activeTripId) return;
  const memberId = btn.getAttribute("data-delete-member");
  try {
    await apiRequest(`/api/trips/${state.activeTripId}/members/${memberId}`, {
      method: "DELETE",
    });
    await loadTrips(state.activeTripId);
    showToast("Member removed");
  } catch (err) {
    showToast(err.message, "error");
  }
});

els.selectAllBtn.addEventListener("click", () => {
  els.splitCheckboxes.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.checked = true;
  });
});

els.selectNoneBtn.addEventListener("click", () => {
  els.splitCheckboxes.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
    cb.checked = false;
  });
});

els.addExpenseForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.activeTripId) return;

  const description = els.expenseDesc.value.trim();
  const participantIds = Array.from(
    els.splitCheckboxes.querySelectorAll('input[name="participant"]:checked')
  ).map((cb) => Number(cb.value));

  if (!description) {
    showToast("Enter a description for the expense.", "error");
    return;
  }

  if (participantIds.length === 0) {
    showToast("Select at least one member to split the expense among.", "error");
    return;
  }

  let payload;
  if (state.payerMode === "multi") {
    const entries = getMultiPayerEntries();
    if (entries.length === 0) {
      showToast("Select at least one payer.", "error");
      return;
    }
    if (entries.some((p) => !Number.isFinite(p.amount_inr) || p.amount_inr <= 0)) {
      showToast("Every selected payer must have an amount greater than ₹0.", "error");
      return;
    }
    const targetRaw = els.multiTotalAmount.value.trim();
    payload = {
      description,
      participant_ids: participantIds,
      payers: entries,
    };
    if (targetRaw) {
      const targetAmount = Number(targetRaw);
      if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
        showToast("Total amount must be greater than ₹0.", "error");
        return;
      }
      payload.amount_inr = targetAmount;
    }
  } else {
    const amount = Number(els.expenseAmount.value);
    const payerId = Number(els.expensePayer.value);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast("Enter an amount greater than ₹0.", "error");
      return;
    }
    payload = {
      payer_id: payerId,
      amount_inr: amount,
      description,
      participant_ids: participantIds,
    };
  }

  try {
    await apiRequest(`/api/trips/${state.activeTripId}/expenses`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    els.expenseDesc.value = "";
    els.expenseAmount.value = "";
    els.multiTotalAmount.value = "";
    await loadTrips(state.activeTripId);
    showToast("Expense added — podium updated!");
    if (window.innerWidth <= 768) {
      setMobileTab("home");
    }
  } catch (err) {
    showToast(err.message, "error");
  }
});

els.expensesList.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-delete-expense]");
  if (!btn || !state.activeTripId) return;
  const expenseId = btn.getAttribute("data-delete-expense");
  try {
    await apiRequest(`/api/trips/${state.activeTripId}/expenses/${expenseId}`, {
      method: "DELETE",
    });
    await loadTrips(state.activeTripId);
    showToast("Expense deleted");
  } catch (err) {
    showToast(err.message, "error");
  }
});

// Quick Split Calculator listeners
els.calcAmount.addEventListener("input", updateQuickCalc);
els.calcPeople.addEventListener("input", updateQuickCalc);

// Auth mode toggle
document.querySelectorAll("[data-auth-mode]").forEach((btn) => {
  btn.addEventListener("click", () => {
    setAuthMode(btn.getAttribute("data-auth-mode"));
  });
});

// Show/hide password buttons
document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const targetId = btn.getAttribute("data-toggle-pw");
    const input = document.getElementById(targetId);
    if (!input) return;
    const isHidden = input.type === "password";
    input.type = isHidden ? "text" : "password";
    btn.textContent = isHidden ? "Hide" : "Show";
  });
});

// Login form
els.loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  showAuthError("");
  const email = els.loginEmail.value.trim();
  const password = els.loginPassword.value;
  els.loginSubmit.disabled = true;
  els.loginSubmit.textContent = "Signing in...";
  try {
    const data = await apiRequest("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setStoredToken(data.token);
    els.loginPassword.value = "";
    showAuthenticatedApp(data.user);
    setMobileTab("home");
    await loadTrips();
    if (state.detail && state.detail.members.length === 0) {
      showToast(`Welcome back, ${data.user.name}! Add trip members first to start logging expenses.`);
    } else {
      showToast(`Welcome back, ${data.user.name}!`);
    }
  } catch (err) {
    showAuthError(err.message);
  } finally {
    els.loginSubmit.disabled = false;
    els.loginSubmit.textContent = "Sign In →";
  }
});

// Register form
els.registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  showAuthError("");
  const name = els.registerName.value.trim();
  const email = els.registerEmail.value.trim();
  const password = els.registerPassword.value;
  const confirm = els.registerConfirm.value;

  if (password !== confirm) {
    showAuthError("Passwords do not match.");
    return;
  }

  els.registerSubmit.disabled = true;
  els.registerSubmit.textContent = "Creating account...";
  try {
    const data = await apiRequest("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password }),
    });
    setStoredToken(data.token);
    els.registerPassword.value = "";
    els.registerConfirm.value = "";
    showAuthenticatedApp(data.user);
    setMobileTab("home");
    await loadTrips();
    if (state.detail && state.detail.members.length === 0) {
      showToast(`Welcome, ${data.user.name}! Add trip members first to unlock expenses.`);
    } else {
      showToast(`Account created — welcome, ${data.user.name}!`);
    }
  } catch (err) {
    showAuthError(err.message);
  } finally {
    els.registerSubmit.disabled = false;
    els.registerSubmit.textContent = "Create Account →";
  }
});

// Single "Update Password" button toggle
if (els.openChangePwBtn) {
  els.openChangePwBtn.addEventListener("click", () => setChangePasswordPanelOpen(true));
}
if (els.cancelChangePwBtn) {
  els.cancelChangePwBtn.addEventListener("click", () => setChangePasswordPanelOpen(false));
}

// Onboarding & Add Expense prereq jump-to-member buttons
if (els.onboardingFocusMemberBtn) {
  els.onboardingFocusMemberBtn.addEventListener("click", focusAddMember);
}
if (els.prereqAddMemberBtn) {
  els.prereqAddMemberBtn.addEventListener("click", focusAddMember);
}

// Change password form
els.changePasswordForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const current_password = els.currentPassword.value;
  const new_password = els.newPassword.value;
  try {
    const data = await apiRequest("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password }),
    });
    if (data && data.token) {
      setStoredToken(data.token);
    }
    setChangePasswordPanelOpen(false);
    showToast("Password updated successfully");
  } catch (err) {
    showToast(err.message, "error");
  }
});

// Logout button
els.logoutBtn.addEventListener("click", async () => {
  try {
    await apiRequest("/api/auth/logout", { method: "POST" });
  } catch {
    // Clear local session regardless
  }
  setStoredToken(null);
  showAuthScreen();
  showToast("Signed out");
});

// Mobile Bottom Navigation
document.querySelectorAll("[data-mobile-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.getAttribute("data-mobile-tab");
    if (tab) setMobileTab(tab);
  });
});

// Desktop Account Modal
if (els.accountBtn) {
  els.accountBtn.addEventListener("click", openAccountModal);
}
if (els.closeAccountModalBtn) {
  els.closeAccountModalBtn.addEventListener("click", closeAccountModal);
}
if (els.accountModalBackdrop) {
  els.accountModalBackdrop.addEventListener("click", closeAccountModal);
}
if (els.accountNewTripBtn) {
  els.accountNewTripBtn.addEventListener("click", () => {
    closeAccountModal();
    setMobileTab("home");
    els.createTripPanel.classList.remove("hidden");
    els.tripNameInput.focus();
  });
}

// PWA Install Prompt
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
  if (els.installPwaBtn) {
    els.installPwaBtn.classList.remove("hidden");
  }
});

if (els.installPwaBtn) {
  els.installPwaBtn.addEventListener("click", async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    try {
      await state.deferredInstallPrompt.userChoice;
    } catch {
      // ignore
    }
    state.deferredInstallPrompt = null;
    els.installPwaBtn.classList.add("hidden");
  });
}

window.addEventListener("appinstalled", () => {
  state.deferredInstallPrompt = null;
  if (els.installPwaBtn) {
    els.installPwaBtn.classList.add("hidden");
  }
  showToast("TripSplit installed on your device!");
});

// Service Worker Registration
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Non-fatal in restricted environments
    });
  });
}

// Boot: verify existing session or show login screen
async function bootApp() {
  bindSpotlights();
  setSceneMode("metropolis");
  try {
    const me = await apiRequest("/api/auth/me");
    showAuthenticatedApp(me.user);
    await loadTrips();
  } catch {
    showAuthScreen();
  }
}

bootApp();
