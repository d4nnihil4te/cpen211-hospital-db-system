// Core application state, API client, live SQL logger, and Overview view

const App = {
  currentView: 'overview',
  role: 'hospital_admin',
  sqlLog: [],
  views: {},
  meta: {
    overview: ['Overview', 'Hospital operations, live PostgreSQL counts, and quick access to Tasks 1–5'],
    patients: ['Patients', 'Register new patients and browse records (Task 1 — INSERT / SELECT)'],
    appointments: ['Appointments', 'Schedule patient visits and update appointment statuses'],
    clinical: ['Consultations & Prescriptions', 'Record diagnoses, auto-generate bills, and issue prescriptions'],
    staff: ['Doctors & Departments', 'Manage hospital departments and register medical staff'],
    queries: ['SQL Analytics · Task 2', 'Run all 10 PostgreSQL analytical queries with UI fields mapped to $1, $2 parameters'],
    performance: ['Indexing & Performance · Task 3', 'Generate synthetic load rows and compare EXPLAIN (ANALYZE, BUFFERS) before/after indexing'],
    billing: ['Billing & ACID Transactions · Task 4', 'Execute atomic BEGIN/FOR UPDATE/COMMIT/ROLLBACK payments and simulate concurrent users'],
    security: ['Security & Backup · Task 5', 'Test PostgreSQL role permissions (administrator, doctor, receptionist) and pg_dump backup/restore'],
    schema: ['ER Diagram & SQL Scripts', 'Entity-Relationship diagram, 3NF notes, and PostgreSQL source scripts'],
  },

  escapeHtml(val) {
    if (val === null || val === undefined) return '';
    return String(val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  },

  fmtMoney(val) {
    const n = Number(val || 0);
    return `GH₵${n.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  },

  fmtDate(val) {
    if (!val) return '—';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toISOString().slice(0, 10);
  },

  fmtDateTime(val) {
    if (!val) return '—';
    const d = new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toISOString().replace('T', ' ').slice(0, 16);
  },

  statusBadge(status) {
    const map = {
      Completed: 'badge-ok',
      Paid: 'badge-ok',
      Scheduled: 'badge-info',
      'Partially Paid': 'badge-warn',
      Unpaid: 'badge-danger',
      Cancelled: 'badge-danger',
      'No-Show': 'badge-neutral',
    };
    const cls = map[status] || 'badge-neutral';
    return `<span class="badge ${cls}">${this.escapeHtml(status)}</span>`;
  },

  toast(message, kind = 'ok') {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  },

  logSql({ sql, params = [], durationMs, rowCount, error, role, label }) {
    if (!sql) return;
    this.sqlLog.unshift({
      ts: new Date().toTimeString().slice(0, 8),
      sql,
      params,
      durationMs,
      rowCount,
      error,
      role: role || this.role,
      label: label || '',
    });
    if (this.sqlLog.length > 50) this.sqlLog.pop();
    this.renderSqlLog();
  },

  renderSqlLog() {
    document.getElementById('sql-log-count').textContent = String(this.sqlLog.length);
    const body = document.getElementById('sql-drawer-body');
    if (this.sqlLog.length === 0) {
      body.innerHTML = `<div class="empty-state compact">Run any query or submit a form to inspect the exact PostgreSQL statement and bound parameters here.</div>`;
      return;
    }
    body.innerHTML = this.sqlLog
      .map((entry) => {
        const statusText = entry.error
          ? `<span class="badge badge-danger">ERROR</span>`
          : `<span class="badge badge-ok">${entry.durationMs !== undefined ? `${entry.durationMs} ms` : 'OK'}${entry.rowCount !== undefined ? ` · ${entry.rowCount} rows` : ''}</span>`;
        const paramsHtml = entry.params && entry.params.length
          ? `<div class="sql-params-bar">${entry.params
              .map((p, i) => `<span class="param-chip">$${i + 1} = ${this.escapeHtml(JSON.stringify(p))}</span>`)
              .join('')}</div>`
          : '';
        return `
          <div class="sql-log-entry">
            <div class="sql-log-meta">
              <span>${entry.ts} · role: ${this.escapeHtml(entry.role)}</span>
              ${statusText}
            </div>
            ${entry.label ? `<div style="font-size:11.5px;font-weight:600;margin-bottom:4px;">${this.escapeHtml(entry.label)}</div>` : ''}
            <pre class="sql-block">${this.escapeHtml(entry.sql)}</pre>
            ${paramsHtml}
            ${entry.error ? `<div class="callout danger" style="margin-top:6px;padding:6px 8px;font-size:11.5px;">${this.escapeHtml(entry.error)}</div>` : ''}
          </div>
        `;
      })
      .join('');
  },

  async api(path, opts = {}) {
    const headers = {
      'Content-Type': 'application/json',
      'X-DB-Role': opts.role || this.role,
      ...(opts.headers || {}),
    };
    const res = await fetch(path, {
      ...opts,
      headers,
      body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body,
    });
    const data = await res.json().catch(() => ({}));
    if (data && data.sql) {
      this.logSql({
        sql: data.sql,
        params: data.params || [],
        durationMs: data.durationMs,
        rowCount: data.rowCount,
        error: res.ok ? null : data.error,
        role: data.role || headers['X-DB-Role'],
        label: opts.label || `${opts.method || 'GET'} ${path}`,
      });
    }
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.data = data;
      err.status = res.status;
      throw err;
    }
    return data;
  },

  renderDataTable(rows, preferredCols = null) {
    if (!rows || rows.length === 0) {
      return `<div class="empty-state">No rows returned by PostgreSQL.</div>`;
    }
    const cols = preferredCols || Object.keys(rows[0]);
    const head = cols.map((c) => `<th>${this.escapeHtml(c.replace(/_/g, ' '))}</th>`).join('');
    const body = rows
      .map(
        (r) =>
          `<tr>${cols
            .map((c) => {
              const v = r[c];
              if (v === null || v === undefined) return `<td class="mono" style="color:var(--text-muted)">NULL</td>`;
              if (c === 'status') return `<td>${this.statusBadge(v)}</td>`;
              if (/(amount|balance|fee|total_billed|total_collected|total_outstanding)/.test(c) && !Number.isNaN(Number(v))) {
                return `<td class="mono">${this.fmtMoney(v)}</td>`;
              }
              if (/(scheduled_at|consulted_at|paid_at|created_at)/.test(c)) {
                return `<td class="mono">${this.fmtDateTime(v)}</td>`;
              }
              if (c === 'dob') {
                return `<td class="mono">${this.fmtDate(v)}</td>`;
              }
              if (/(hospital_number|staff_number|reference_code|billing_month)/.test(c)) {
                return `<td class="mono">${this.escapeHtml(v)}</td>`;
              }
              return `<td>${this.escapeHtml(v)}</td>`;
            })
            .join('')}</tr>`
      )
      .join('');
    return `<div class="table-wrap"><table class="data-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  },

  async checkHealth() {
    const ind = document.getElementById('conn-indicator');
    const lbl = document.getElementById('conn-label');
    try {
      const h = await fetch('/api/health').then((r) => r.json());
      if (h.connected) {
        ind.className = 'conn-indicator ok';
        lbl.textContent = `${h.database} · ${h.version.replace('PostgreSQL ', 'PG ')}`;
      } else {
        ind.className = 'conn-indicator err';
        lbl.textContent = 'DB disconnected';
      }
    } catch {
      ind.className = 'conn-indicator err';
      lbl.textContent = 'API offline';
    }
  },

  async navigate(view) {
    if (!this.views[view]) view = 'overview';
    this.currentView = view;
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === view);
    });
    const [title, sub] = this.meta[view] || ['Overview', ''];
    document.getElementById('page-title').textContent = title;
    document.getElementById('page-subtitle').textContent = sub;
    document.getElementById('sidebar').classList.remove('open');

    const container = document.getElementById('main-content');
    container.innerHTML = `<div class="empty-state">Loading ${this.escapeHtml(title)}…</div>`;
    try {
      await this.views[view](container);
    } catch (err) {
      container.innerHTML = `<div class="callout danger"><strong>Error loading view:</strong> ${this.escapeHtml(err.message)}</div>`;
    }
  },

  init() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => this.navigate(btn.dataset.view));
    });

    document.getElementById('global-role-select').addEventListener('change', (e) => {
      this.role = e.target.value;
      this.toast(`Active PostgreSQL role switched to "${this.role}"`, 'ok');
      this.navigate(this.currentView);
    });

    document.getElementById('mobile-menu-btn').addEventListener('click', () => {
      document.getElementById('sidebar').classList.toggle('open');
    });

    const drawer = document.getElementById('sql-drawer');
    document.getElementById('toggle-sql-drawer-btn').addEventListener('click', () => drawer.classList.toggle('open'));
    document.getElementById('close-sql-drawer-btn').addEventListener('click', () => drawer.classList.remove('open'));
    document.getElementById('clear-sql-log-btn').addEventListener('click', () => {
      this.sqlLog = [];
      this.renderSqlLog();
    });

    document.getElementById('reset-db-btn').addEventListener('click', async () => {
      if (!confirm('Reset hospital_db back to the initial Task 1 sample records and roles?')) return;
      try {
        await this.api('/api/db/reset', { method: 'POST', role: 'hospital_admin', label: 'Reset DB' });
        this.toast('Database reset to initial sample records.', 'ok');
        this.checkHealth();
        this.navigate(this.currentView);
      } catch (err) {
        this.toast(err.message, 'danger');
      }
    });

    this.checkHealth();
    this.navigate('overview');
  },
};

// Overview View
App.views.overview = async (el) => {
  const data = await App.api('/api/dashboard', { role: 'hospital_admin' });
  const s = data.stats;
  const maxRev = Math.max(...data.deptRevenue.map((d) => Number(d.total_billed) || 0), 1);

  el.innerHTML = `
    <div class="stack-lg">
      <div class="grid-kpi">
        <div class="kpi-card">
          <div class="kpi-label">Registered Patients</div>
          <div class="kpi-value">${s.total_patients}</div>
          <div class="kpi-meta">Unique hospital numbers enforced</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Pending Appointments</div>
          <div class="kpi-value">${s.pending_appointments}</div>
          <div class="kpi-meta">${s.synthetic_rows > 0 ? `+ ${s.synthetic_rows.toLocaleString()} Task 3 load rows` : `${s.total_doctors} doctors across ${s.total_departments} depts`}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total Collected</div>
          <div class="kpi-value">${App.fmtMoney(s.total_collected)}</div>
          <div class="kpi-meta">Verified payment ledger rows</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Outstanding Balance</div>
          <div class="kpi-value">${App.fmtMoney(s.total_outstanding)}</div>
          <div class="kpi-meta">${data.outstandingBills.length} unpaid / partially paid bill(s)</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Quick Navigation · CPEN 211 Tasks</h2>
            <p class="card-sub">Every form and filter passes UI field values directly into parameterized PostgreSQL queries.</p>
          </div>
        </div>
        <div class="card-body">
          <div class="quick-links">
            <button class="btn btn-primary btn-sm" onclick="App.navigate('patients')">+ Register Patient</button>
            <button class="btn btn-secondary btn-sm" onclick="App.navigate('appointments')">+ Schedule Appointment</button>
            <button class="btn btn-secondary btn-sm" onclick="App.navigate('queries')">Run Task 2 SQL Queries (10)</button>
            <button class="btn btn-secondary btn-sm" onclick="App.navigate('performance')">Task 3 Indexing Benchmark</button>
            <button class="btn btn-secondary btn-sm" onclick="App.navigate('billing')">Task 4 Pay GH₵500 (ACID)</button>
            <button class="btn btn-secondary btn-sm" onclick="App.navigate('security')">Task 5 RBAC &amp; Backup</button>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Revenue by Department</h2>
              <p class="card-sub">Billed vs collected from live bills &amp; consultations</p>
            </div>
            <button class="btn btn-ghost btn-xs" onclick="App.navigate('queries')">Open Query #4</button>
          </div>
          <div class="card-body">
            ${data.deptRevenue
              .map((d) => {
                const billed = Number(d.total_billed || 0);
                const collected = Number(d.total_collected || 0);
                const pct = Math.max(billed > 0 ? (collected / maxRev) * 100 : 0, collected > 0 ? 4 : 0);
                return `
                  <div class="bar-row">
                    <div class="bar-label">${App.escapeHtml(d.dept_name)}</div>
                    <div class="bar-track" title="Collected ${App.fmtMoney(collected)} / Billed ${App.fmtMoney(billed)}">
                      <div class="bar-fill" style="width:${pct}%"></div>
                    </div>
                    <div class="bar-val">${App.fmtMoney(collected)}</div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Outstanding Bills</h2>
              <p class="card-sub">Patients requiring payment settlement</p>
            </div>
            <button class="btn btn-ghost btn-xs" onclick="App.navigate('billing')">Settle Bill</button>
          </div>
          <div class="card-body flush">
            ${data.outstandingBills.length === 0
              ? `<div class="empty-state">All hospital bills are paid in full.</div>`
              : App.renderDataTable(data.outstandingBills, ['bill_id', 'patient_name', 'balance_due', 'status'])}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Recent Appointments</h2>
            <p class="card-sub">Core clinical schedule (synthetic load rows hidden here)</p>
          </div>
          <button class="btn btn-ghost btn-xs" onclick="App.navigate('appointments')">Manage All</button>
        </div>
        <div class="card-body flush">
          ${App.renderDataTable(data.recentAppointments, [
            'appointment_id',
            'hospital_number',
            'patient_name',
            'doctor_name',
            'dept_name',
            'scheduled_at',
            'status',
          ])}
        </div>
      </div>
    </div>
  `;
};

window.addEventListener('DOMContentLoaded', () => App.init());
