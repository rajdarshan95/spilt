/**
 * TripSplit Cloudflare Worker + D1 Backend
 *
 * Serves the exact same mobile-first PWA (`../spilt/static`) and implements
 * every TripSplit API endpoint (auth, trips, members, single & multi-payer
 * expenses, exact integer-paise balances/settlements, and CSV export) using
 * Cloudflare D1 and Web Crypto (zero external npm dependencies).
 */

const SESSION_COOKIE_NAME = "tripsplit_session";
const SESSION_TTL_DAYS = 30;
const PBKDF2_ITERATIONS = 100000;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function utcNowIso() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function expiryIso(days = SESSION_TTL_DAYS) {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

function errorResponse(detail, status = 400) {
  return jsonResponse({ detail }, status);
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function randomToken(byteLen = 32) {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return btoa(String.fromCharCode(...buf))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function sha256Hex(text) {
  const encoded = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return bytesToHex(new Uint8Array(digest));
}

async function hashPassword(password) {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    key,
    256
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

async function verifyPassword(password, storedHash) {
  const parts = String(storedHash || "").split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 1000) return false;
  const salt = hexToBytes(parts[2]);
  const expectedHex = parts[3];

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    256
  );
  const actualHex = bytesToHex(new Uint8Array(bits));
  if (actualHex.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < actualHex.length; i++) {
    diff |= actualHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return diff === 0;
}

function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    out[key] = decodeURIComponent(val);
  }
  return out;
}

function extractToken(request) {
  const auth = request.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const t = auth.slice(7).trim();
    if (t) return t;
  }
  const cookies = parseCookies(request.headers.get("cookie") || "");
  return cookies[SESSION_COOKIE_NAME] || null;
}

function buildSessionCookie(token, request, clear = false) {
  const url = new URL(request.url);
  const secure = url.protocol === "https:" ? "; Secure" : "";
  if (clear) {
    return `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`;
  }
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_TTL_DAYS * 86400}; HttpOnly; SameSite=Lax${secure}`;
}

function inrToPaise(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error("Amount must be greater than zero.");
  }
  return Math.round(num * 100);
}

function paiseToInr(paise) {
  return Math.round(paise) / 100;
}

function splitAmountPaise(amountPaise, participantIds) {
  const uniqueIds = Array.from(new Set(participantIds.map(Number))).sort((a, b) => a - b);
  if (uniqueIds.length === 0) {
    throw new Error("At least one participant is required to split an expense.");
  }
  const base = Math.floor(amountPaise / uniqueIds.length);
  const rem = amountPaise % uniqueIds.length;
  const shares = {};
  uniqueIds.forEach((id, idx) => {
    shares[id] = base + (idx < rem ? 1 : 0);
  });
  return shares;
}

function calculateBalances(members, expenses) {
  const paid = {};
  const owed = {};
  for (const m of members) {
    paid[m.id] = 0;
    owed[m.id] = 0;
  }

  for (const exp of expenses) {
    const amountPaise = Number(exp.amount_paise);
    const payers = exp.payers || [];
    if (payers.length > 0) {
      for (const p of payers) {
        if (p.member_id in paid) paid[p.member_id] += Number(p.amount_paise);
      }
    } else if (exp.payer_id in paid) {
      paid[exp.payer_id] += amountPaise;
    }

    const shares = splitAmountPaise(amountPaise, exp.participant_ids || []);
    for (const [midStr, share] of Object.entries(shares)) {
      const mid = Number(midStr);
      if (mid in owed) owed[mid] += share;
    }
  }

  return members.map((m) => {
    const p = paid[m.id] || 0;
    const s = owed[m.id] || 0;
    const net = p - s;
    return {
      member_id: m.id,
      name: m.name,
      paid_inr: paiseToInr(p),
      share_inr: paiseToInr(s),
      net_inr: paiseToInr(net),
      paid_paise: p,
      share_paise: s,
      net_paise: net,
    };
  });
}

function calculateSettlements(balances) {
  const debtors = [];
  const creditors = [];
  for (const b of balances) {
    if (b.net_paise < 0) debtors.push([b.member_id, b.name, -b.net_paise]);
    else if (b.net_paise > 0) creditors.push([b.member_id, b.name, b.net_paise]);
  }
  const sortFn = (a, b) => b[2] - a[2] || a[1].toLowerCase().localeCompare(b[1].toLowerCase());
  debtors.sort(sortFn);
  creditors.sort(sortFn);

  const transfers = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const settled = Math.min(debtors[i][2], creditors[j][2]);
    if (settled > 0) {
      transfers.push({
        from_member_id: debtors[i][0],
        from_name: debtors[i][1],
        to_member_id: creditors[j][0],
        to_name: creditors[j][1],
        amount_inr: paiseToInr(settled),
        amount_paise: settled,
      });
    }
    debtors[i][2] -= settled;
    creditors[j][2] -= settled;
    if (debtors[i][2] === 0) i++;
    if (creditors[j][2] === 0) j++;
  }
  return transfers;
}

function formatExpense(exp) {
  const payers = (exp.payers || []).map((p) => ({
    member_id: Number(p.member_id),
    name: String(p.name),
    amount_inr: paiseToInr(Number(p.amount_paise)),
    amount_paise: Number(p.amount_paise),
  }));
  return {
    id: exp.id,
    trip_id: exp.trip_id,
    payer_id: exp.payer_id,
    payer_name: exp.payer_name,
    payers:
      payers.length > 0
        ? payers
        : [
            {
              member_id: exp.payer_id,
              name: exp.payer_name,
              amount_inr: paiseToInr(Number(exp.amount_paise)),
              amount_paise: Number(exp.amount_paise),
            },
          ],
    amount_inr: paiseToInr(Number(exp.amount_paise)),
    amount_paise: Number(exp.amount_paise),
    description: exp.description,
    created_at: exp.created_at,
    participant_ids: exp.participant_ids || [],
    participant_names: exp.participant_names || [],
  };
}

function csvCell(val) {
  const s = String(val ?? "");
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function safeFilename(name) {
  return String(name || "")
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase() || "trip";
}

async function getCurrentUser(request, env) {
  const token = extractToken(request);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await env.DB.prepare(
    `SELECT u.id, u.name, u.email, u.created_at, s.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`
  )
    .bind(tokenHash)
    .first();
  if (!row) return null;
  if (String(row.expires_at) <= utcNowIso()) {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    return null;
  }
  return { id: row.id, name: row.name, email: row.email, created_at: row.created_at };
}

async function listTripExpenses(env, tripId) {
  const { results: expenseRows } = await env.DB.prepare(
    `SELECT e.id, e.trip_id, e.payer_id, m.name AS payer_name,
            e.amount_paise, e.description, e.created_at
     FROM expenses e
     JOIN members m ON m.id = e.payer_id
     WHERE e.trip_id = ?
     ORDER BY e.id DESC`
  )
    .bind(tripId)
    .all();

  if (!expenseRows || expenseRows.length === 0) return [];

  const { results: partRows } = await env.DB.prepare(
    `SELECT ep.expense_id, ep.member_id, m.name
     FROM expense_participants ep
     JOIN expenses e ON e.id = ep.expense_id
     JOIN members m ON m.id = ep.member_id
     WHERE e.trip_id = ?
     ORDER BY ep.member_id ASC`
  )
    .bind(tripId)
    .all();

  const { results: payerRows } = await env.DB.prepare(
    `SELECT ep.expense_id, ep.member_id, m.name, ep.amount_paise
     FROM expense_payers ep
     JOIN expenses e ON e.id = ep.expense_id
     JOIN members m ON m.id = ep.member_id
     WHERE e.trip_id = ?
     ORDER BY ep.amount_paise DESC, ep.member_id ASC`
  )
    .bind(tripId)
    .all();

  const partIds = {};
  const partNames = {};
  for (const r of partRows || []) {
    (partIds[r.expense_id] ||= []).push(Number(r.member_id));
    (partNames[r.expense_id] ||= []).push(String(r.name));
  }

  const payersByExp = {};
  for (const r of payerRows || []) {
    (payersByExp[r.expense_id] ||= []).push({
      member_id: Number(r.member_id),
      name: String(r.name),
      amount_paise: Number(r.amount_paise),
    });
  }

  return expenseRows.map((row) => ({
    ...row,
    participant_ids: partIds[row.id] || [],
    participant_names: partNames[row.id] || [],
    payers: payersByExp[row.id] || [
      { member_id: row.payer_id, name: row.payer_name, amount_paise: Number(row.amount_paise) },
    ],
  }));
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    try {
      // Static assets & SPA root (map /static/* to ../spilt/static/*)
      if (!pathname.startsWith("/api/")) {
        if (pathname === "/sw.js") {
          const assetRes = await env.ASSETS.fetch(new Request(new URL("/sw.js", url.origin)));
          const headers = new Headers(assetRes.headers);
          headers.set("Content-Type", "application/javascript; charset=utf-8");
          headers.set("Cache-Control", "no-cache");
          return new Response(assetRes.body, { status: assetRes.status, headers });
        }
        if (pathname === "/manifest.json") {
          const assetRes = await env.ASSETS.fetch(new Request(new URL("/manifest.json", url.origin)));
          const headers = new Headers(assetRes.headers);
          headers.set("Content-Type", "application/manifest+json");
          return new Response(assetRes.body, { status: assetRes.status, headers });
        }
        if (pathname.startsWith("/static/")) {
          const stripped = pathname.slice("/static".length);
          return env.ASSETS.fetch(new Request(new URL(stripped, url.origin), request));
        }
        return env.ASSETS.fetch(new Request(new URL("/index.html", url.origin), request));
      }

      // Health check
      if (pathname === "/api/health" && method === "GET") {
        return jsonResponse({ status: "ok", runtime: "cloudflare-workers" });
      }

      // Auth: Register
      if (pathname === "/api/auth/register" && method === "POST") {
        const body = await readJson(request);
        const name = String(body?.name || "").trim();
        const email = String(body?.email || "").trim().toLowerCase();
        const password = String(body?.password || "");

        if (!name) return errorResponse("Display name cannot be empty.", 400);
        if (!EMAIL_RE.test(email)) return errorResponse("Enter a valid email address.", 400);
        if (password.length < 6) return errorResponse("Password must be at least 6 characters long.", 400);

        const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
        if (existing) return errorResponse("An account with this email already exists.", 409);

        const createdAt = utcNowIso();
        const pwHash = await hashPassword(password);
        const insert = await env.DB.prepare(
          "INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)"
        )
          .bind(name, email, pwHash, createdAt)
          .run();
        const user = { id: Number(insert.meta.last_row_id), name, email, created_at: createdAt };

        const token = randomToken(32);
        await env.DB.prepare(
          "INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)"
        )
          .bind(user.id, await sha256Hex(token), expiryIso(), createdAt)
          .run();

        return jsonResponse({ user, token }, 201, { "Set-Cookie": buildSessionCookie(token, request) });
      }

      // Auth: Login
      if (pathname === "/api/auth/login" && method === "POST") {
        const body = await readJson(request);
        const email = String(body?.email || "").trim().toLowerCase();
        const password = String(body?.password || "");
        if (!EMAIL_RE.test(email)) return errorResponse("Enter a valid email address.", 400);

        const record = await env.DB.prepare(
          "SELECT id, name, email, password_hash, created_at FROM users WHERE email = ?"
        )
          .bind(email)
          .first();
        if (!record || !(await verifyPassword(password, record.password_hash))) {
          return errorResponse("Invalid email or password.", 401);
        }

        const user = {
          id: record.id,
          name: record.name,
          email: record.email,
          created_at: record.created_at,
        };
        const token = randomToken(32);
        await env.DB.prepare(
          "INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)"
        )
          .bind(user.id, await sha256Hex(token), expiryIso(), utcNowIso())
          .run();

        return jsonResponse({ user, token }, 200, { "Set-Cookie": buildSessionCookie(token, request) });
      }

      // Auth: Logout
      if (pathname === "/api/auth/logout" && method === "POST") {
        const token = extractToken(request);
        if (token) {
          await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
            .bind(await sha256Hex(token))
            .run();
        }
        return new Response(null, {
          status: 204,
          headers: { "Set-Cookie": buildSessionCookie("", request, true) },
        });
      }

      // Require authenticated user for all remaining /api/* routes
      const currentUser = await getCurrentUser(request, env);
      if (!currentUser) {
        return errorResponse("Authentication required. Please sign in.", 401);
      }

      if (pathname === "/api/auth/me" && method === "GET") {
        return jsonResponse({ user: currentUser });
      }

      if (pathname === "/api/auth/change-password" && method === "POST") {
        const body = await readJson(request);
        const currentPw = String(body?.current_password || "");
        const newPw = String(body?.new_password || "");
        if (newPw.length < 6) return errorResponse("Password must be at least 6 characters long.", 400);

        const record = await env.DB.prepare("SELECT password_hash FROM users WHERE id = ?")
          .bind(currentUser.id)
          .first();
        if (!record || !(await verifyPassword(currentPw, record.password_hash))) {
          return errorResponse("Current password is incorrect.", 400);
        }

        await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?")
          .bind(await hashPassword(newPw), currentUser.id)
          .run();
        await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(currentUser.id).run();

        const token = randomToken(32);
        await env.DB.prepare(
          "INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)"
        )
          .bind(currentUser.id, await sha256Hex(token), expiryIso(), utcNowIso())
          .run();

        return jsonResponse({ status: "ok", token }, 200, { "Set-Cookie": buildSessionCookie(token, request) });
      }

      // Trips: list / create
      if (pathname === "/api/trips" && method === "GET") {
        const { results } = await env.DB.prepare(
          `SELECT t.id, t.name, t.created_at,
                  (SELECT COUNT(*) FROM members m WHERE m.trip_id = t.id) AS member_count,
                  (SELECT COUNT(*) FROM expenses e WHERE e.trip_id = t.id) AS expense_count,
                  COALESCE((SELECT SUM(e.amount_paise) FROM expenses e WHERE e.trip_id = t.id), 0) AS total_paise
           FROM trips t
           WHERE t.user_id = ?
           ORDER BY t.id DESC`
        )
          .bind(currentUser.id)
          .all();

        return jsonResponse(
          (results || []).map((t) => ({
            id: t.id,
            name: t.name,
            created_at: t.created_at,
            member_count: Number(t.member_count || 0),
            expense_count: Number(t.expense_count || 0),
            total_inr: paiseToInr(Number(t.total_paise || 0)),
          }))
        );
      }

      if (pathname === "/api/trips" && method === "POST") {
        const body = await readJson(request);
        const name = String(body?.name || "").trim();
        if (!name) return errorResponse("Trip name cannot be empty.", 400);
        const createdAt = utcNowIso();
        const res = await env.DB.prepare(
          "INSERT INTO trips (user_id, name, created_at) VALUES (?, ?, ?)"
        )
          .bind(currentUser.id, name, createdAt)
          .run();
        return jsonResponse(
          {
            id: Number(res.meta.last_row_id),
            name,
            created_at: createdAt,
            member_count: 0,
            expense_count: 0,
            total_inr: 0,
          },
          201
        );
      }

      // Match /api/trips/:tripId routes
      const tripMatch = pathname.match(/^\/api\/trips\/(\d+)(?:\/(.*))?$/);
      if (!tripMatch) return errorResponse("Not found.", 404);

      const tripId = Number(tripMatch[1]);
      const rest = tripMatch[2] || "";

      const trip = await env.DB.prepare(
        "SELECT id, user_id, name, created_at FROM trips WHERE id = ? AND user_id = ?"
      )
        .bind(tripId, currentUser.id)
        .first();
      if (!trip) return errorResponse("Trip not found.", 404);

      // GET /api/trips/:id
      if (rest === "" && method === "GET") {
        const { results: members } = await env.DB.prepare(
          "SELECT id, trip_id, name, created_at FROM members WHERE trip_id = ? ORDER BY id ASC"
        )
          .bind(tripId)
          .all();
        const expenses = await listTripExpenses(env, tripId);
        const balances = calculateBalances(members || [], expenses);
        const settlements = calculateSettlements(balances);
        const totalPaise = expenses.reduce((acc, e) => acc + Number(e.amount_paise), 0);
        return jsonResponse({
          trip,
          summary: {
            member_count: (members || []).length,
            expense_count: expenses.length,
            total_inr: paiseToInr(totalPaise),
            total_paise: totalPaise,
          },
          members: members || [],
          expenses: expenses.map(formatExpense),
          balances,
          settlements,
        });
      }

      // DELETE /api/trips/:id
      if (rest === "" && method === "DELETE") {
        await env.DB.prepare("DELETE FROM trips WHERE id = ? AND user_id = ?")
          .bind(tripId, currentUser.id)
          .run();
        return new Response(null, { status: 204 });
      }

      // POST /api/trips/:id/members
      if (rest === "members" && method === "POST") {
        const body = await readJson(request);
        const name = String(body?.name || "").trim();
        if (!name) return errorResponse("Member name cannot be empty.", 400);
        const dup = await env.DB.prepare(
          "SELECT id FROM members WHERE trip_id = ? AND name = ? COLLATE NOCASE"
        )
          .bind(tripId, name)
          .first();
        if (dup) return errorResponse(`Member '${name}' already exists in this trip.`, 409);

        const createdAt = utcNowIso();
        const res = await env.DB.prepare(
          "INSERT INTO members (trip_id, name, created_at) VALUES (?, ?, ?)"
        )
          .bind(tripId, name, createdAt)
          .run();
        return jsonResponse(
          { id: Number(res.meta.last_row_id), trip_id: tripId, name, created_at: createdAt },
          201
        );
      }

      // DELETE /api/trips/:id/members/:memberId
      const delMemberMatch = rest.match(/^members\/(\d+)$/);
      if (delMemberMatch && method === "DELETE") {
        const memberId = Number(delMemberMatch[1]);
        const existing = await env.DB.prepare(
          "SELECT id FROM members WHERE id = ? AND trip_id = ?"
        )
          .bind(memberId, tripId)
          .first();
        if (!existing) return errorResponse("Member not found.", 404);

        const used = await env.DB.prepare(
          `SELECT 1 FROM expenses WHERE trip_id = ? AND payer_id = ?
           UNION ALL
           SELECT 1 FROM expense_payers ep JOIN expenses e ON e.id = ep.expense_id WHERE e.trip_id = ? AND ep.member_id = ?
           UNION ALL
           SELECT 1 FROM expense_participants ep JOIN expenses e ON e.id = ep.expense_id WHERE e.trip_id = ? AND ep.member_id = ?
           LIMIT 1`
        )
          .bind(tripId, memberId, tripId, memberId, tripId, memberId)
          .first();
        if (used) {
          return errorResponse(
            "Cannot remove a member who is part of existing expenses. Delete those expenses first.",
            409
          );
        }
        await env.DB.prepare("DELETE FROM members WHERE id = ? AND trip_id = ?")
          .bind(memberId, tripId)
          .run();
        return new Response(null, { status: 204 });
      }

      // POST /api/trips/:id/expenses
      if (rest === "expenses" && method === "POST") {
        const body = await readJson(request);
        const description = String(body?.description || "").trim();
        if (!description) return errorResponse("Description cannot be empty.", 400);

        const { results: members } = await env.DB.prepare(
          "SELECT id, name FROM members WHERE trip_id = ?"
        )
          .bind(tripId)
          .all();
        const memberMap = new Map((members || []).map((m) => [Number(m.id), String(m.name)]));

        let normalizedPayers = [];
        let amountPaise = 0;

        if (Array.isArray(body?.payers) && body.payers.length > 0) {
          const merged = new Map();
          for (const p of body.payers) {
            const mid = Number(p.member_id);
            const amt = inrToPaise(p.amount_inr);
            if (!memberMap.has(mid)) {
              return errorResponse("One or more selected payers do not belong to this trip.", 409);
            }
            merged.set(mid, (merged.get(mid) || 0) + amt);
          }
          const sumPaid = Array.from(merged.values()).reduce((a, b) => a + b, 0);
          if (body.amount_inr != null) {
            amountPaise = inrToPaise(body.amount_inr);
            if (sumPaid !== amountPaise) {
              return errorResponse(
                `Payer amounts (₹${paiseToInr(sumPaid).toFixed(2)}) must equal the total expense (₹${paiseToInr(amountPaise).toFixed(2)}).`,
                400
              );
            }
          } else {
            amountPaise = sumPaid;
          }
          normalizedPayers = Array.from(merged.entries()).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
        } else {
          if (!body?.payer_id) return errorResponse("Select at least one payer.", 400);
          if (body?.amount_inr == null) return errorResponse("Enter an expense amount.", 400);
          const pid = Number(body.payer_id);
          if (!memberMap.has(pid)) {
            return errorResponse("Selected payer does not belong to this trip.", 409);
          }
          amountPaise = inrToPaise(body.amount_inr);
          normalizedPayers = [[pid, amountPaise]];
        }

        const rawParticipants = Array.isArray(body?.participant_ids)
          ? body.participant_ids
          : Array.from(memberMap.keys());
        const participantIds = Array.from(new Set(rawParticipants.map(Number))).sort((a, b) => a - b);
        if (participantIds.length === 0) {
          return errorResponse("Select at least one member to split the expense among.", 409);
        }
        if (participantIds.some((id) => !memberMap.has(id))) {
          return errorResponse("One or more selected split participants do not belong to this trip.", 409);
        }

        const primaryPayerId = normalizedPayers[0][0];
        const createdAt = utcNowIso();
        const ins = await env.DB.prepare(
          "INSERT INTO expenses (trip_id, payer_id, amount_paise, description, created_at) VALUES (?, ?, ?, ?, ?)"
        )
          .bind(tripId, primaryPayerId, amountPaise, description, createdAt)
          .run();
        const expenseId = Number(ins.meta.last_row_id);

        const stmts = [
          ...normalizedPayers.map(([mid, amt]) =>
            env.DB.prepare(
              "INSERT INTO expense_payers (expense_id, member_id, amount_paise) VALUES (?, ?, ?)"
            ).bind(expenseId, mid, amt)
          ),
          ...participantIds.map((pid) =>
            env.DB.prepare(
              "INSERT INTO expense_participants (expense_id, member_id) VALUES (?, ?)"
            ).bind(expenseId, pid)
          ),
        ];
        if (stmts.length > 0) await env.DB.batch(stmts);

        return jsonResponse(
          formatExpense({
            id: expenseId,
            trip_id: tripId,
            payer_id: primaryPayerId,
            payer_name: memberMap.get(primaryPayerId),
            amount_paise: amountPaise,
            description,
            created_at: createdAt,
            participant_ids: participantIds,
            participant_names: participantIds.map((id) => memberMap.get(id)),
            payers: normalizedPayers.map(([mid, amt]) => ({
              member_id: mid,
              name: memberMap.get(mid),
              amount_paise: amt,
            })),
          }),
          201
        );
      }

      // DELETE /api/trips/:id/expenses/:expenseId
      const delExpMatch = rest.match(/^expenses\/(\d+)$/);
      if (delExpMatch && method === "DELETE") {
        const expenseId = Number(delExpMatch[1]);
        const res = await env.DB.prepare(
          "DELETE FROM expenses WHERE id = ? AND trip_id = ?"
        )
          .bind(expenseId, tripId)
          .run();
        if (!res.meta.changes) return errorResponse("Expense not found.", 404);
        return new Response(null, { status: 204 });
      }

      // GET /api/trips/:id/export.csv
      if (rest === "export.csv" && method === "GET") {
        const { results: members } = await env.DB.prepare(
          "SELECT id, trip_id, name, created_at FROM members WHERE trip_id = ? ORDER BY id ASC"
        )
          .bind(tripId)
          .all();
        const expenses = await listTripExpenses(env, tripId);
        const balances = calculateBalances(members || [], expenses);
        const settlements = calculateSettlements(balances);
        const totalInr = paiseToInr(expenses.reduce((acc, e) => acc + Number(e.amount_paise), 0));

        const rows = [
          ["Trip Summary"],
          ["Trip Name", trip.name],
          ["Created At (UTC)", trip.created_at],
          ["Members", (members || []).length],
          ["Expenses", expenses.length],
          ["Total Spent (INR)", totalInr.toFixed(2)],
          [],
          ["Net Balances"],
          ["Member", "Paid (INR)", "Share (INR)", "Net Balance (INR)", "Status"],
          ...balances.map((b) => [
            b.name,
            b.paid_inr.toFixed(2),
            b.share_inr.toFixed(2),
            b.net_inr.toFixed(2),
            b.net_paise > 0 ? "Gets back" : b.net_paise < 0 ? "Owes" : "Settled",
          ]),
          [],
          ["Minimal Settlements (Who Pays Whom)"],
          ["From", "To", "Amount (INR)"],
          ...(settlements.length > 0
            ? settlements.map((s) => [s.from_name, s.to_name, s.amount_inr.toFixed(2)])
            : [["Everyone is settled up", "", "0.00"]]),
          [],
          ["Expenses"],
          ["ID", "Date (UTC)", "Description", "Paid By", "Amount (INR)", "Split Among"],
          ...expenses.map((exp) => {
            const payers = exp.payers || [];
            const paidBy =
              payers.length > 1
                ? payers.map((p) => `${p.name} (₹${paiseToInr(Number(p.amount_paise)).toFixed(2)})`).join(", ")
                : exp.payer_name;
            return [
              exp.id,
              exp.created_at,
              exp.description,
              paidBy,
              paiseToInr(Number(exp.amount_paise)).toFixed(2),
              (exp.participant_names || []).join(", "),
            ];
          }),
        ];

        const csv = rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
        const filename = `tripsplit_${safeFilename(trip.name)}.csv`;
        return new Response(csv, {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${filename}"`,
          },
        });
      }

      return errorResponse("Not found.", 404);
    } catch (err) {
      console.error(JSON.stringify({ event: "worker_error", message: String(err?.message || err) }));
      return errorResponse(err?.message || "Internal server error.", 500);
    }
  },
};
