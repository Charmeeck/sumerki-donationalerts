const API_BASE = "https://www.donationalerts.com/api/v1";
const OAUTH_TOKEN_URL = "https://www.donationalerts.com/oauth/token";
const OAUTH_AUTHORIZE_URL = "https://www.donationalerts.com/oauth/authorize";
const CENTRIFUGO_URL = "wss://centrifugo.donationalerts.com/connection/websocket";
const REQUIRED_SCOPES = ["oauth-user-show", "oauth-donation-subscribe"];
const SUPPORTED_CURRENCIES = new Set(["RUB", "EUR", "USD", "BYN", "KZT", "UAH", "BRL", "TRY"]);

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function htmlPage(title, message, appBaseUrl, ok = true) {
  const color = ok ? "#91d5a5" : "#ff9d9d";
  const backUrl = (appBaseUrl || "https://charmeeck.github.io/sumerki-donationalerts").replace(/\/$/, "") + "/admin.html";
  return new Response(
    "<!doctype html><html lang=\"ru\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
    "<title>" + escapeHtml(title) + "</title><body style=\"margin:0;background:#0b1220;color:#f4f7fb;font:16px system-ui;display:grid;min-height:100vh;place-items:center\">" +
    "<main style=\"max-width:560px;margin:24px;padding:32px;border:1px solid #33445d;border-radius:18px;background:#111c2d\">" +
    "<h1 style=\"color:" + color + "\">" + escapeHtml(title) + "</h1><p style=\"line-height:1.6\">" + escapeHtml(message) + "</p>" +
    "<a style=\"color:#9bc8ff\" href=\"" + escapeHtml(backUrl) + "\">Вернуться в панель</a>" +
    "</main></body></html>",
    { status: ok ? 200 : 400, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

function corsHeaders(request, env, publicRead = false) {
  const origin = request.headers.get("Origin");
  const headers = { "Vary": "Origin" };
  if (publicRead) {
    headers["Access-Control-Allow-Origin"] = "*";
    headers["Access-Control-Allow-Methods"] = "GET, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Max-Age"] = "600";
  } else if (origin && origin === env.ALLOWED_ORIGIN) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
    headers["Access-Control-Max-Age"] = "600";
  }
  return headers;
}

function withCors(response, request, env, publicRead = false) {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(corsHeaders(request, env, publicRead))) headers.set(key, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function base64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function sha256Hex(value) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function decodeEncryptionKey(env) {
  if (!env.APP_ENCRYPTION_KEY) throw new Error("APP_ENCRYPTION_KEY is not configured");
  const normalized = env.APP_ENCRYPTION_KEY.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const key = fromBase64Url(normalized);
  if (key.length !== 32) throw new Error("APP_ENCRYPTION_KEY must contain 32 random bytes encoded as Base64");
  return key;
}

async function encryptSecret(value, env) {
  const key = await crypto.subtle.importKey("raw", decodeEncryptionKey(env), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return base64Url(iv) + "." + base64Url(new Uint8Array(cipher));
}

async function decryptSecret(value, env) {
  const parts = String(value).split(".");
  if (!parts[0] || !parts[1]) throw new Error("Encrypted credential has an invalid format");
  const key = await crypto.subtle.importKey("raw", decodeEncryptionKey(env), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64Url(parts[0]) }, key, fromBase64Url(parts[1]));
  return new TextDecoder().decode(plain);
}

function safeEqual(a, b) {
  const left = new TextEncoder().encode(String(a || ""));
  const right = new TextEncoder().encode(String(b || ""));
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) diff |= (left[i] || 0) ^ (right[i] || 0);
  return diff === 0;
}

async function requireAdmin(request, env) {
  if (!env.ADMIN_PASSWORD) return json({ ok: false, error: "ADMIN_PASSWORD is not configured" }, 503);
  const header = request.headers.get("Authorization") || "";
  const supplied = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!safeEqual(supplied, env.ADMIN_PASSWORD)) return json({ ok: false, error: "Unauthorized" }, 401);
  return null;
}

function minorUnits(amount) {
  const number = Number(amount);
  if (!Number.isFinite(number) || number < 0 || number > 1000000000) throw new Error("Invalid monetary amount");
  return Math.round(number * 100);
}

async function postForm(url, params) {
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== null) body.set(key, String(value));
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: body.toString(),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = result.error_description || result.message || result.error || "DonationAlerts returned HTTP " + response.status;
    throw new Error(String(message).slice(0, 240));
  }
  return result;
}

async function fetchProfile(accessToken) {
  const response = await fetch(API_BASE + "/user/oauth", {
    headers: { Authorization: "Bearer " + accessToken, Accept: "application/json" },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.data?.id || !result.data?.socket_connection_token) {
    throw new Error("DonationAlerts profile request failed (HTTP " + response.status + ")");
  }
  return result.data;
}

async function getCredentialRow(env) {
  return await env.DB.prepare(
    "SELECT streamer_user_id, streamer_name, access_token_enc, refresh_token_enc, token_expires_at, scopes FROM oauth_credentials WHERE id = 1"
  ).first();
}

async function getValidCredentials(env) {
  const row = await getCredentialRow(env);
  if (!row) throw new Error("DonationAlerts is not connected");
  let accessToken = await decryptSecret(row.access_token_enc, env);
  let refreshToken = await decryptSecret(row.refresh_token_enc, env);
  if (Number(row.token_expires_at) <= Math.floor(Date.now() / 1000) + 300) {
    const refreshed = await postForm(OAUTH_TOKEN_URL, {
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: env.DA_CLIENT_ID,
      client_secret: env.DA_CLIENT_SECRET,
      scope: row.scopes || REQUIRED_SCOPES.join(" "),
    });
    if (!refreshed.access_token || !refreshed.expires_in) throw new Error("DonationAlerts refresh response was incomplete");
    accessToken = refreshed.access_token;
    refreshToken = refreshed.refresh_token || refreshToken;
    await env.DB.prepare(
      "UPDATE oauth_credentials SET access_token_enc = ?, refresh_token_enc = ?, token_expires_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1"
    ).bind(
      await encryptSecret(accessToken, env),
      await encryptSecret(refreshToken, env),
      Math.floor(Date.now() / 1000) + Number(refreshed.expires_in),
    ).run();
  }
  return { row, accessToken };
}

function getStreamStub(env) {
  const id = env.DA_STREAM.idFromName("sumerki-primary-stream");
  return env.DA_STREAM.get(id);
}

async function startOAuth(env) {
  if (!env.DA_CLIENT_ID || !env.DA_CLIENT_SECRET || !env.WORKER_BASE_URL) {
    return json({ ok: false, error: "DonationAlerts OAuth settings are not configured" }, 503);
  }
  const state = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("DELETE FROM oauth_states WHERE expires_at <= ?").bind(now).run();
  await env.DB.prepare("INSERT INTO oauth_states (state_hash, created_at, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256Hex(state), now, now + 600).run();

  const authorize = new URL(OAUTH_AUTHORIZE_URL);
  authorize.searchParams.set("client_id", env.DA_CLIENT_ID);
  authorize.searchParams.set("redirect_uri", env.WORKER_BASE_URL.replace(/\/$/, "") + "/oauth/callback");
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("scope", REQUIRED_SCOPES.join(" "));
  authorize.searchParams.set("state", state);
  return json({ ok: true, url: authorize.toString() });
}

async function oauthCallback(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");
  if (oauthError) return htmlPage("Авторизация не завершена", "DonationAlerts отклонил запрос авторизации.", env.APP_BASE_URL, false);
  if (!code || !state) return htmlPage("Ошибка авторизации", "В callback не поступил code или state.", env.APP_BASE_URL, false);

  const stateHash = await sha256Hex(state);
  const now = Math.floor(Date.now() / 1000);
  const stateRow = await env.DB.prepare("SELECT state_hash FROM oauth_states WHERE state_hash = ? AND expires_at > ?")
    .bind(stateHash, now).first();
  if (!stateRow) return htmlPage("Ошибка безопасности", "Ссылка авторизации устарела или уже использована. Запусти подключение заново.", env.APP_BASE_URL, false);
  await env.DB.prepare("DELETE FROM oauth_states WHERE state_hash = ?").bind(stateHash).run();

  try {
    const redirectUri = env.WORKER_BASE_URL.replace(/\/$/, "") + "/oauth/callback";
    const tokens = await postForm(OAUTH_TOKEN_URL, {
      grant_type: "authorization_code",
      client_id: env.DA_CLIENT_ID,
      client_secret: env.DA_CLIENT_SECRET,
      redirect_uri: redirectUri,
      code,
    });
    if (!tokens.access_token || !tokens.refresh_token || !tokens.expires_in) throw new Error("DonationAlerts token response was incomplete");

    const profile = await fetchProfile(tokens.access_token);
    const accessEnc = await encryptSecret(tokens.access_token, env);
    const refreshEnc = await encryptSecret(tokens.refresh_token, env);
    const scopes = REQUIRED_SCOPES.join(" ");
    await env.DB.prepare(
      "INSERT INTO oauth_credentials (id, streamer_user_id, streamer_name, access_token_enc, refresh_token_enc, token_expires_at, scopes, updated_at) " +
      "VALUES (1, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP) " +
      "ON CONFLICT(id) DO UPDATE SET streamer_user_id=excluded.streamer_user_id, streamer_name=excluded.streamer_name, " +
      "access_token_enc=excluded.access_token_enc, refresh_token_enc=excluded.refresh_token_enc, token_expires_at=excluded.token_expires_at, " +
      "scopes=excluded.scopes, updated_at=CURRENT_TIMESTAMP"
    ).bind(
      String(profile.id),
      String(profile.name || profile.code || "DonationAlerts user"),
      accessEnc,
      refreshEnc,
      now + Number(tokens.expires_in),
      scopes,
    ).run();

    await env.DB.prepare(
      "UPDATE integration_status SET connection_state = 'authorized', connected_at = ?, last_error = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = 1"
    ).bind(now).run();

    let streamStarted = false;
    try {
      const stub = getStreamStub(env);
      const response = await stub.fetch("https://internal/start", { method: "POST" });
      streamStarted = response.ok;
    } catch (error) {
      await env.DB.prepare(
        "UPDATE integration_status SET connection_state = 'authorized', last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1"
      ).bind(String(error.message || error).slice(0, 300)).run();
    }

    const destination = new URL(env.APP_BASE_URL.replace(/\/$/, "") + "/admin.html");
    destination.searchParams.set("connected", "1");
    if (!streamStarted) destination.searchParams.set("stream", "pending");
    return Response.redirect(destination.toString(), 303);
  } catch (error) {
    await env.DB.prepare(
      "UPDATE integration_status SET connection_state = 'error', last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1"
    ).bind(String(error.message || error).slice(0, 300)).run().catch(() => {});
    return htmlPage("Не удалось подключить DonationAlerts", String(error.message || error).slice(0, 300), env.APP_BASE_URL, false);
  }
}

async function adminStatus(env) {
  const [credential, settings, status] = await Promise.all([
    env.DB.prepare("SELECT streamer_user_id, streamer_name, token_expires_at, scopes FROM oauth_credentials WHERE id = 1").first(),
    env.DB.prepare("SELECT currency, current_minor, goal_minor, updated_at FROM app_settings WHERE id = 1").first(),
    env.DB.prepare("SELECT connection_state, connected_at, last_message_at, last_donation_at, last_error FROM integration_status WHERE id = 1").first(),
  ]);
  return {
    ok: true,
    account: credential ? { id: credential.streamer_user_id, name: credential.streamer_name, tokenExpiresAt: credential.token_expires_at } : null,
    settings: settings || { currency: "RUB", current_minor: 0, goal_minor: 0 },
    stream: status || { connection_state: "not_connected", last_error: null },
  };
}

async function handleAdmin(request, env, pathname) {
  const authError = await requireAdmin(request, env);
  if (authError) return authError;

  if (pathname === "/admin/oauth-url" && request.method === "POST") return await startOAuth(env);
  if (pathname === "/admin/status" && request.method === "GET") return json(await adminStatus(env));

  if (pathname === "/admin/settings" && request.method === "POST") {
    const body = await request.json().catch(() => null);
    if (!body) return json({ ok: false, error: "Invalid JSON" }, 400);
    const currency = String(body.currency || "").toUpperCase();
    if (!SUPPORTED_CURRENCIES.has(currency)) return json({ ok: false, error: "Unsupported currency" }, 400);
    let currentMinor, goalMinor;
    try {
      currentMinor = minorUnits(body.current);
      goalMinor = minorUnits(body.goal);
    } catch (error) {
      return json({ ok: false, error: error.message }, 400);
    }
    await env.DB.prepare(
      "UPDATE app_settings SET currency = ?, current_minor = ?, goal_minor = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1"
    ).bind(currency, currentMinor, goalMinor).run();
    return json({ ok: true });
  }

  if (pathname === "/admin/stream/start" && request.method === "POST") {
    try {
      const response = await getStreamStub(env).fetch("https://internal/start", { method: "POST" });
      return json(await response.json().catch(() => ({ ok: response.ok })), response.status);
    } catch (error) {
      return json({ ok: false, error: String(error.message || error).slice(0, 300) }, 500);
    }
  }

  if (pathname === "/admin/stream/stop" && request.method === "POST") {
    try {
      const response = await getStreamStub(env).fetch("https://internal/stop", { method: "POST" });
      return json(await response.json().catch(() => ({ ok: response.ok })), response.status);
    } catch (error) {
      return json({ ok: false, error: String(error.message || error).slice(0, 300) }, 500);
    }
  }

  if (pathname === "/admin/oauth/disconnect" && request.method === "POST") {
    try { await getStreamStub(env).fetch("https://internal/stop", { method: "POST" }); } catch {}
    await env.DB.prepare("DELETE FROM oauth_credentials WHERE id = 1").run();
    await env.DB.prepare(
      "UPDATE integration_status SET connection_state = 'not_connected', connected_at = NULL, last_error = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = 1"
    ).run();
    return json({ ok: true });
  }

  return json({ ok: false, error: "Not found" }, 404);
}

async function publicState(env) {
  const row = await env.DB.prepare("SELECT currency, current_minor, goal_minor, updated_at FROM app_settings WHERE id = 1").first();
  if (!row) return json({ ok: false, error: "Settings not initialized" }, 503);
  const current = Number(row.current_minor) / 100;
  const goal = Number(row.goal_minor) / 100;
  return json({
    ok: true,
    currency: row.currency,
    current,
    goal,
    currentMinor: Number(row.current_minor),
    goalMinor: Number(row.goal_minor),
    progress: goal > 0 ? Math.min(100, Math.max(0, (current / goal) * 100)) : 0,
    updatedAt: row.updated_at,
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname;
    if (request.method === "OPTIONS") {
      const publicRead = pathname === "/api/state";
      const headers = corsHeaders(request, env, publicRead);
      if (!headers["Access-Control-Allow-Origin"]) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers });
    }
    if (pathname === "/health" && request.method === "GET") {
      return withCors(json({ ok: true, service: "Sumerki DonationAlerts Worker", version: "0.1.0" }), request, env);
    }
    if (pathname === "/oauth/callback" && request.method === "GET") return await oauthCallback(request, env);
    if (pathname === "/api/state" && request.method === "GET") return withCors(await publicState(env), request, env, true);
    if (pathname.startsWith("/admin/")) {
      return withCors(await handleAdmin(request, env, pathname), request, env);
    }
    return withCors(json({ ok: false, error: "Not found" }, 404), request, env);
  },
};

export class DonationAlertsStream {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.socket = null;
    this.waiters = [];
    this.connecting = false;
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/start" && request.method === "POST") {
      await this.ctx.storage.put("enabled", true);
      try {
        await this.connect();
        return json({ ok: true, state: "connected" });
      } catch (error) {
        await this.setError(error);
        await this.scheduleReconnect(30000);
        return json({ ok: false, state: "error", error: String(error.message || error).slice(0, 250) }, 502);
      }
    }
    if (path === "/stop" && request.method === "POST") {
      await this.ctx.storage.put("enabled", false);
      await this.ctx.storage.deleteAlarm();
      if (this.socket && this.socket.readyState < WebSocket.CLOSING) {
        try { this.socket.close(1000, "Stream stopped"); } catch {}
      }
      this.socket = null;
      await this.updateStatus("not_connected", null);
      return json({ ok: true, state: "stopped" });
    }
    if (path === "/status" && request.method === "GET") {
      const row = await this.env.DB.prepare("SELECT connection_state, last_error FROM integration_status WHERE id = 1").first();
      return json({ ok: true, state: row?.connection_state || "not_connected", error: row?.last_error || null });
    }
    return json({ ok: false, error: "Not found" }, 404);
  }

  async connect() {
    if (this.connecting) return;
    this.connecting = true;
    try {
      await this.connectInternal();
    } finally {
      this.connecting = false;
    }
  }

  async connectInternal() {
    if (!(await this.ctx.storage.get("enabled"))) return;
    if (this.socket && this.socket.readyState < WebSocket.CLOSING) {
      try { this.socket.close(1000, "Refreshing Centrifugo session"); } catch {}
    }
    this.socket = null;

    const credentials = await getValidCredentials(this.env);
    const profile = await fetchProfile(credentials.accessToken);
    const channel = "$alerts:donation_" + credentials.row.streamer_user_id;
    const socket = new WebSocket(CENTRIFUGO_URL);
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      this.handleSocketMessage(event.data).catch((error) => this.setError(error));
    });
    socket.addEventListener("close", () => {
      if (this.socket === socket) this.socket = null;
      this.scheduleReconnect(10000);
    });
    socket.addEventListener("error", () => {
      this.scheduleReconnect(10000);
    });

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Centrifugo WebSocket connection timed out")), 15000);
      socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      socket.addEventListener("error", () => { clearTimeout(timer); reject(new Error("Centrifugo WebSocket connection failed")); }, { once: true });
    });

    socket.send(JSON.stringify({ params: { token: profile.socket_connection_token }, id: 1 }));
    const hello = await this.waitForMessage((message) => message.id === 1 && message.result?.client);
    const clientId = hello.result.client;

    const subscribeResponse = await fetch(API_BASE + "/centrifuge/subscribe", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + credentials.accessToken,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({ channels: [channel], client: clientId }),
    });
    const subscription = await subscribeResponse.json().catch(() => ({}));
    if (!subscribeResponse.ok) throw new Error("DonationAlerts channel subscription failed (HTTP " + subscribeResponse.status + ")");
    const channelInfo = subscription.channels?.find((item) => item.channel === channel);
    if (!channelInfo?.token) throw new Error("DonationAlerts did not return a channel token");

    socket.send(JSON.stringify({ params: { channel, token: channelInfo.token }, method: 1, id: 2 }));
    await this.waitForMessage((message) => message.result?.type === 1 && message.result?.channel === channel);
    await this.updateStatus("connected", null);
    await this.ctx.storage.setAlarm(Date.now() + 5 * 60 * 1000);
  }

  waitForMessage(predicate, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      const waiter = { predicate, resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        this.waiters = this.waiters.filter((item) => item !== waiter);
        reject(new Error("Timed out waiting for Centrifugo confirmation"));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  async handleSocketMessage(raw) {
    const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
    const frames = text.split(/\\r?\\n/).map((part) => part.trim()).filter(Boolean);
    for (const frame of frames) {
      let message;
      try { message = JSON.parse(frame); } catch { continue; }

      // Centrifugo 2.x uses an empty JSON object as a protocol ping.
      // Reply with an empty command (pong) to keep the subscription alive.
      if (message && Object.keys(message).length === 0) {
        if (this.socket && this.socket.readyState === WebSocket.OPEN) this.socket.send("{}");
        continue;
      }

      for (const waiter of [...this.waiters]) {
        let matched = false;
        try { matched = waiter.predicate(message); } catch {}
        if (matched) {
          clearTimeout(waiter.timer);
          this.waiters = this.waiters.filter((item) => item !== waiter);
          waiter.resolve(message);
        }
      }

      const payload = message.push?.pub?.data || message.push?.data || message.result?.data?.data || message.result?.data || message.data;
      const donation = payload?.donation || payload?.resource || payload;
      if (donation && donation.id !== undefined && donation.amount !== undefined && donation.currency) {
        await this.storeDonation(donation);
      } else if (message.push?.channel || message.result?.channel) {
        await this.env.DB.prepare(
          "UPDATE integration_status SET last_message_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1"
        ).bind(Math.floor(Date.now() / 1000)).run();
      }
    }
  }

  async storeDonation(donation) {
    const id = String(donation.id);
    const currency = String(donation.currency).toUpperCase();
    const settings = await this.env.DB.prepare("SELECT currency FROM app_settings WHERE id = 1").first();
    const accepted = settings && currency === settings.currency ? 1 : 0;
    const amountMinor = minorUnits(donation.amount);
    const receivedAt = Math.floor(Date.now() / 1000);
    const result = await this.env.DB.prepare(
      "INSERT OR IGNORE INTO processed_donations " +
      "(donation_id, amount_minor, currency, accepted, donor_name, source_created_at, received_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(
      id,
      amountMinor,
      currency,
      accepted,
      String(donation.username || donation.name || "").slice(0, 120),
      donation.created_at ? String(donation.created_at).slice(0, 64) : null,
      receivedAt,
    ).run();

    if (Number(result.meta?.changes || 0) > 0) {
      await this.env.DB.prepare(
        "UPDATE integration_status SET last_message_at = ?, last_donation_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1"
      ).bind(receivedAt, receivedAt).run();
    }
  }

  async scheduleReconnect(delayMs) {
    if (await this.ctx.storage.get("enabled")) {
      await this.ctx.storage.setAlarm(Date.now() + delayMs);
    }
  }

  async alarm() {
    if (await this.ctx.storage.get("enabled")) {
      try {
        await this.connect();
      } catch (error) {
        await this.setError(error);
        await this.scheduleReconnect(30000);
      }
    }
  }

  async updateStatus(state, error) {
    await this.env.DB.prepare(
      "UPDATE integration_status SET connection_state = ?, last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1"
    ).bind(state, error ? String(error).slice(0, 300) : null).run();
  }

  async setError(error) {
    await this.updateStatus("error", error?.message || error);
  }
}
