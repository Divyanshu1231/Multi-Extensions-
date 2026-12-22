import React, { useEffect, useState, useCallback } from "react";
import { createRoot } from "react-dom/client";
import {
  Shield, Boxes, Users, Activity, LogOut, Power, RefreshCw,
  UploadCloud, Download, AlertCircle, CheckCircle2
} from "lucide-react";
import "./style.css";

/*
 * IMPORTANT:
 * Production API URL is the fallback. Netlify/Vite environment variables
 * override it at build time when VITE_API_BASE_URL is configured.
 */
const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  "https://central-extension-platform-api.onrender.com"
).trim().replace(/\/+$/, "");

async function apiRequest(path, { token, ...options } = {}) {
  const isFormData = options.body instanceof FormData;
  const headers = new Headers(options.headers || {});
  if (!isFormData && options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) headers.set("Authorization", `Bearer ${token}`);

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      mode: "cors",
      cache: "no-store",
    });
  } catch (error) {
    throw new Error(
      `Cannot connect to API (${API_BASE_URL}). Check that the Render backend is live, the URL is correct, and CORS allows this dashboard domain. Browser detail: ${error?.message || "Network request failed"}`
    );
  }

  const contentType = response.headers.get("content-type") || "";
  let payload;
  if (contentType.includes("application/json")) {
    payload = await response.json().catch(() => ({}));
  } else {
    payload = await response.text().catch(() => "");
  }

  if (!response.ok) {
    const detail =
      typeof payload === "string"
        ? payload
        : payload?.detail || payload?.message;
    throw new Error(detail || `API request failed (${response.status})`);
  }
  return payload;
}

function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem("admin_token") || "");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [dashboard, setDashboard] = useState(null);
  const [extensions, setExtensions] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [page, setPage] = useState("Overview");
  const [selectedExtension, setSelectedExtension] = useState(null);
  const [users, setUsers] = useState([]);
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [logs, setLogs] = useState([]);
  const [zipFile, setZipFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState(null);
  const [updateTarget, setUpdateTarget] = useState("new");
  const [busy, setBusy] = useState(false);

  const clearMessages = () => {
    setError("");
    setNotice("");
  };

  const request = useCallback(
    (path, options = {}) => apiRequest(path, { ...options, token }),
    [token]
  );

  const loadDashboard = useCallback(async () => {
    if (!token) return;
    setError("");
    try {
      const [summary, list] = await Promise.all([
        request("/api/v1/admin/dashboard"),
        request("/api/v1/extensions"),
      ]);
      setDashboard(summary);
      setExtensions(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err.message);
      if (/admin token|required|invalid token|admin disabled|expired/i.test(err.message)) {
        sessionStorage.removeItem("admin_token");
        setToken("");
      }
    }
  }, [request, token]);

  useEffect(() => {
    if (token) loadDashboard();
  }, [token, loadDashboard]);

  async function login(event) {
    event.preventDefault();
    clearMessages();
    setBusy(true);
    try {
      const result = await apiRequest("/api/v1/admin/login", {
        method: "POST",
        body: JSON.stringify({ username: username.trim(), password }),
      });
      sessionStorage.setItem("admin_token", result.access_token);
      setToken(result.access_token);
      setPassword("");
      setNotice("Login successful.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function logout() {
    sessionStorage.removeItem("admin_token");
    setToken("");
    setDashboard(null);
    setExtensions([]);
    setUsers([]);
    setPage("Overview");
    clearMessages();
  }

  async function toggleExtension(extension) {
    clearMessages();
    try {
      await request(`/api/v1/extensions/${extension.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !extension.is_active }),
      });
      await loadDashboard();
      setNotice(`${extension.name} ${extension.is_active ? "disabled" : "enabled"}.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function downloadPackage(extension) {
    clearMessages();
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/v1/extensions/${extension.id}/package`,
        { headers: { Authorization: `Bearer ${token}` }, mode: "cors", cache: "no-store" }
      );
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.detail || `Package download failed (${response.status})`);
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = `${extension.extension_key}-extension.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (err) {
      setError(err.message || "Unable to download package.");
    }
  }

  async function uploadExtension(event) {
    event.preventDefault();
    if (!zipFile || uploading) return;
    clearMessages();
    setUploading(true);
    setUploadResult(null);
    try {
      const form = new FormData();
      form.append("file", zipFile);
      if (updateTarget !== "new") form.append("extension_id", updateTarget);
      const result = await request("/api/v1/extensions/upload", {
        method: "POST",
        body: form,
      });
      setUploadResult(result);
      setZipFile(null);
      setUpdateTarget("new");
      const input = document.getElementById("extension-zip-file");
      if (input) input.value = "";
      await loadDashboard();
      setNotice("Extension ZIP uploaded and integrated successfully.");
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  }

  async function loadUsers(extension) {
    setSelectedExtension(extension);
    setPage("User Management");
    clearMessages();
    try {
      const result = await request(`/api/v1/extensions/${extension.id}/users`);
      setUsers(Array.isArray(result) ? result : []);
    } catch (err) {
      setError(err.message);
    }
  }

  async function createUser(event) {
    event.preventDefault();
    if (!selectedExtension) return;
    clearMessages();
    try {
      await request(`/api/v1/extensions/${selectedExtension.id}/users`, {
        method: "POST",
        body: JSON.stringify({
          username: newUsername.trim(),
          password: newPassword,
        }),
      });
      setNewUsername("");
      setNewPassword("");
      await loadUsers(selectedExtension);
      setNotice("User created successfully.");
    } catch (err) {
      setError(err.message);
    }
  }

  async function changeUserStatus(user) {
    clearMessages();
    try {
      await request(`/api/v1/users/${user.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !user.is_active }),
      });
      await loadUsers(selectedExtension);
    } catch (err) {
      setError(err.message);
    }
  }

  async function resetUserPassword(user) {
    const nextPassword = window.prompt(
      `New password for ${user.username} (minimum 12 characters):`
    );
    if (nextPassword === null) return;
    if (nextPassword.length < 12) {
      setError("Password must contain at least 12 characters.");
      return;
    }
    clearMessages();
    try {
      await request(`/api/v1/users/${user.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ password: nextPassword }),
      });
      setNotice("Password reset. Existing sessions have been revoked.");
    } catch (err) {
      setError(err.message);
    }
  }

  async function revokeUserSessions(user) {
    clearMessages();
    try {
      const result = await request(
        `/api/v1/admin/sessions/revoke?user_id=${encodeURIComponent(user.id)}`,
        { method: "POST" }
      );
      setNotice(`Sessions revoked: ${result.revoked}`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function loadActivity() {
    clearMessages();
    try {
      const result = await request("/api/v1/activity-logs?limit=100");
      setLogs(Array.isArray(result) ? result : []);
    } catch (err) {
      setError(err.message);
    }
  }

  if (!token) {
    return (
      <main className="login">
        <form onSubmit={login}>
          <div className="mark"><Shield /></div>
          <h1>Extension Control Center</h1>
          <p>Super Admin secure sign in</p>
          <label>Username</label>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
          <label>Password</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          <button disabled={busy}>{busy ? "Signing in…" : "Sign in securely"}</button>
          {error && <small className="error">{error}</small>}
          <small className="api-hint">API: {API_BASE_URL}</small>
        </form>
      </main>
    );
  }

  return (
    <div className="shell">
      <aside>
        <div className="brand"><Shield /> Control Center</div>
        <nav>
          <a className={page === "Overview" ? "active" : ""} onClick={() => setPage("Overview")}><Boxes /> Overview</a>
          <a className={page === "Extensions" ? "active" : ""} onClick={() => setPage("Extensions")}><Boxes /> Extensions</a>
          <a className={page === "User Management" ? "active" : ""} onClick={() => extensions[0] && loadUsers(selectedExtension || extensions[0])}><Users /> User Management</a>
          <a className={page === "Activity Logs" ? "active" : ""} onClick={() => { setPage("Activity Logs"); loadActivity(); }}><Activity /> Activity Logs</a>
        </nav>
        <button className="logout" onClick={logout}><LogOut /> Logout</button>
      </aside>

      <main className="content">
        <header>
          <div><span className="eyebrow">CENTRAL ADMINISTRATION</span><h1>{page}</h1></div>
          <button className="refresh" onClick={loadDashboard}><RefreshCw /> Refresh</button>
        </header>

        {error && <div className="errorbox"><AlertCircle /> <span>{error}</span></div>}
        {notice && <div className="noticebox"><CheckCircle2 /> <span>{notice}</span></div>}

        <section className="stats">
          {[
            ["Total Extensions", dashboard?.total_extensions ?? "—"],
            ["Active Extensions", dashboard?.active_extensions ?? "—"],
            ["Total Users", dashboard?.total_users ?? "—"],
            ["Active Sessions", dashboard?.active_sessions ?? "—"],
          ].map(([label, value]) => (
            <article key={label}><span>{label}</span><strong>{value}</strong></article>
          ))}
        </section>

        {(page === "Overview" || page === "Extensions") && <>
          <div className="sectionhead">
            <div><h2>Registered extensions</h2><p>Manage access and availability for each extension.</p></div>
          </div>
          <section className="cards">
            {extensions.map((extension) => (
              <article className="extcard" key={extension.id}>
                <div className="cardtop">
                  <div className="exticon"><Boxes /></div>
                  <span className={extension.is_active ? "pill on" : "pill off"}>{extension.is_active ? "Active" : "Disabled"}</span>
                </div>
                <h3>{extension.name}</h3>
                <code>{extension.extension_key}</code>
                <div className="meta"><span>Version</span><b>{extension.version}</b></div>
                <div className="meta"><span>Assigned users</span><b>{extension.users}</b></div>
                <button className={extension.is_active ? "disable" : "enable"} onClick={() => toggleExtension(extension)}><Power /> {extension.is_active ? "Disable extension" : "Enable extension"}</button>
                <button className="package-download" onClick={() => downloadPackage(extension)}><Download /> Download extension ZIP</button>
                <button className="package-download" onClick={() => loadUsers(extension)}><Users /> Manage users</button>
              </article>
            ))}
            {!extensions.length && <p>No extensions found. Check the backend connection and database.</p>}
          </section>

          <section className="users-area upload-area">
            <h2><UploadCloud /> Add or Update Extension</h2>
            <p>Upload a Chrome Manifest V3 ZIP. Login integration is added automatically.</p>
            <form className="create-user" onSubmit={uploadExtension}>
              <select value={updateTarget} onChange={(e) => setUpdateTarget(e.target.value)}>
                <option value="new">Register as a new extension</option>
                {extensions.map((item) => <option key={item.id} value={item.id}>Update: {item.name} ({item.extension_key})</option>)}
              </select>
              <input id="extension-zip-file" type="file" accept=".zip,application/zip" onChange={(e) => setZipFile(e.target.files?.[0] || null)} required />
              <button disabled={!zipFile || uploading}>{uploading ? "Uploading…" : "Upload & Register Extension"}</button>
            </form>
            {uploadResult && <div className="upload-success">
              <b>Extension processed successfully</b>
              <p>{uploadResult.name} · {uploadResult.extension_key} · v{uploadResult.version}</p>
              <small>SHA-256: {uploadResult.sha256}</small>
              <p>Download the integrated ZIP, extract it, then use Load unpacked in chrome://extensions.</p>
            </div>}
          </section>
        </>}

        {page === "User Management" && <section className="users-area">
          <label>Extension{" "}
            <select value={selectedExtension?.id || ""} onChange={(e) => {
              const found = extensions.find((item) => String(item.id) === e.target.value);
              if (found) loadUsers(found);
            }}>
              {extensions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          {selectedExtension && <>
            <h2>{selectedExtension.name} users</h2>
            <form className="create-user" onSubmit={createUser}>
              <input placeholder="Username" value={newUsername} onChange={(e) => setNewUsername(e.target.value)} required />
              <input type="password" minLength="12" placeholder="Temporary password (12+ chars)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
              <button>Create user</button>
            </form>
            <div className="user-list">
              {users.map((user) => <article className="user-row" key={user.id}>
                <div><b>{user.username}</b><small>{user.is_active ? "Active" : "Disabled"} · ID {user.id}</small></div>
                <div className="user-actions">
                  <button onClick={() => changeUserStatus(user)}>{user.is_active ? "Disable" : "Activate"}</button>
                  <button onClick={() => resetUserPassword(user)}>Reset password</button>
                  <button onClick={() => revokeUserSessions(user)}>Revoke sessions</button>
                </div>
              </article>)}
              {!users.length && <p>No users created for this extension yet.</p>}
            </div>
          </>}
        </section>}

        {page === "Activity Logs" && <section className="users-area">
          <h2>Recent activity</h2>
          <div className="user-list">
            {logs.map((log) => <article className="user-row" key={log.id}>
              <div><b>{log.action}</b><small>{log.actor_type} #{log.actor_id ?? "—"} · Extension #{log.extension_id ?? "—"}</small></div>
              <small>{log.created_at ? new Date(log.created_at).toLocaleString() : "—"}</small>
            </article>)}
            {!logs.length && <p>No activity logs found.</p>}
          </div>
        </section>}
        <footer className="api-hint">Connected API: {API_BASE_URL}</footer>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
