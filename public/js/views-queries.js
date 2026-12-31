// Task 2: Interactive runner for all 10 user PostgreSQL queries with parameterized UI fields

App.views.queries = async (el) => {
  const catalogData = await App.api('/api/queries', { role: 'hospital_admin', label: 'Load Task 2 Catalog' });
  const queries = catalogData.queries;
  const options = catalogData.options;
  let activeQuery = queries[0];
  let lastRows = [];

  function downloadCsv(rows, filename) {
    if (!rows || !rows.length) return;
    const cols = Object.keys(rows[0]);
    const csv = [
      cols.join(','),
      ...rows.map((r) =>
        cols
          .map((c) => {
            const s = r[c] === null || r[c] === undefined ? '' : String(r[c]);
            return `"${s.replace(/"/g, '""')}"`;
          })
          .join(',')
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function renderParamFields(q) {
    if (!q.params || q.params.length === 0) {
      return `<div class="callout" style="font-size:12px;">This analytical query takes no filter parameters — click <strong>Run Query</strong> to execute directly against PostgreSQL.</div>`;
    }
    return `<div class="form-grid">${q.params
      .map((p) => {
        if (p.type === 'select_or_text') {
          const list = options[p.source] || [];
          return `
            <div class="field">
              <label for="qparam-${p.name}">${App.escapeHtml(p.label)}</label>
              <select id="qparam-${p.name}" data-param="${p.name}">
                ${list.map((o) => `<option value="${App.escapeHtml(o.value)}" ${o.value === p.defaultValue ? 'selected' : ''}>${App.escapeHtml(o.label)}</option>`).join('')}
              </select>
            </div>
          `;
        }
        if (p.type === 'select') {
          return `
            <div class="field">
              <label for="qparam-${p.name}">${App.escapeHtml(p.label)}</label>
              <select id="qparam-${p.name}" data-param="${p.name}">
                ${p.options.map((opt) => `<option value="${App.escapeHtml(opt)}" ${opt === p.defaultValue ? 'selected' : ''}>${App.escapeHtml(opt)}</option>`).join('')}
              </select>
            </div>
          `;
        }
        return `
          <div class="field">
            <label for="qparam-${p.name}">${App.escapeHtml(p.label)}</label>
            <input id="qparam-${p.name}" data-param="${p.name}" type="number" value="${App.escapeHtml(p.defaultValue)}" step="${p.step || '1'}" min="${p.min ?? 0}" />
          </div>
        `;
      })
      .join('')}</div>`;
  }

  function readParams(q) {
    const out = {};
    (q.params || []).forEach((p) => {
      const input = document.getElementById(`qparam-${p.name}`);
      out[p.name] = input ? input.value : p.defaultValue;
    });
    return out;
  }

  function renderActiveSqlAndInputs() {
    const panel = document.getElementById('query-detail-panel');
    panel.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="badge badge-info">Query #${activeQuery.number}</span>
              <span class="badge badge-neutral">${App.escapeHtml(activeQuery.badge)}</span>
            </div>
            <h2 class="card-title" style="margin-top:6px;">${App.escapeHtml(activeQuery.title)}</h2>
            <p class="card-sub">${App.escapeHtml(activeQuery.description)}</p>
          </div>
          <div class="form-actions" style="margin-top:0;">
            <button class="btn btn-primary btn-sm" id="run-active-query-btn">Run Query</button>
            <button class="btn btn-ghost btn-sm" id="export-csv-btn" disabled>Export CSV</button>
          </div>
        </div>
        <div class="card-body stack-md">
          <div id="query-params-area">${renderParamFields(activeQuery)}</div>
          <div>
            <div class="inline-sql-label">Exact Parameterized SQL Statement</div>
            <pre class="sql-block">${App.escapeHtml(activeQuery.sql)}</pre>
            <div class="sql-params-bar" id="live-param-chips"></div>
          </div>
        </div>
      </div>

      <div class="card" style="margin-top:16px;">
        <div class="card-header">
          <div>
            <h3 class="card-title">Query Results</h3>
            <p class="card-sub" id="query-results-meta">Click Run Query to execute against hospital_db</p>
          </div>
        </div>
        <div class="card-body flush" id="query-results-body">
          <div class="empty-state">Waiting to execute Query #${activeQuery.number}…</div>
        </div>
      </div>
    `;

    const updateChips = () => {
      const chips = document.getElementById('live-param-chips');
      const vals = readParams(activeQuery);
      const keys = Object.keys(vals);
      if (!keys.length) {
        chips.innerHTML = `<span style="font-size:11.5px;color:var(--text-muted);">No bound parameters</span>`;
        return;
      }
      chips.innerHTML = keys
        .map((k, i) => `<span class="param-chip">$${i + 1} (${App.escapeHtml(k)}) = ${App.escapeHtml(JSON.stringify(vals[k]))}</span>`)
        .join('');
    };

    updateChips();
    panel.querySelectorAll('[data-param]').forEach((input) => {
      input.addEventListener('change', () => {
        updateChips();
        executeActiveQuery();
      });
      input.addEventListener('input', updateChips);
    });

    document.getElementById('run-active-query-btn').addEventListener('click', executeActiveQuery);
    document.getElementById('export-csv-btn').addEventListener('click', () => {
      downloadCsv(lastRows, `task2_query_${activeQuery.number}_${activeQuery.id}.csv`);
    });

    executeActiveQuery();
  }

  async function executeActiveQuery() {
    const body = document.getElementById('query-results-body');
    const meta = document.getElementById('query-results-meta');
    const exportBtn = document.getElementById('export-csv-btn');
    const payload = readParams(activeQuery);
    meta.textContent = 'Executing query in PostgreSQL…';
    try {
      const res = await App.api(`/api/queries/${activeQuery.id}`, {
        method: 'POST',
        body: payload,
        label: `Task 2 #${activeQuery.number}: ${activeQuery.title}`,
      });
      lastRows = res.rows || [];
      meta.innerHTML = `Returned <strong>${res.rowCount}</strong> row(s) in <strong>${res.durationMs} ms</strong> · role: <code>${App.escapeHtml(res.role)}</code>`;
      body.innerHTML = App.renderDataTable(lastRows);
      exportBtn.disabled = lastRows.length === 0;
    } catch (err) {
      lastRows = [];
      exportBtn.disabled = true;
      meta.textContent = 'Query failed';
      body.innerHTML = `<div style="padding:14px;"><div class="callout danger">${App.escapeHtml(err.message)}</div></div>`;
    }
  }

  el.innerHTML = `
    <div class="grid-queries">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Task 2 Queries</h2>
            <p class="card-sub">Select a query to bind inputs &amp; run</p>
          </div>
        </div>
        <div class="query-list" id="query-list">
          ${queries
            .map(
              (q, i) => `
            <button class="query-list-item ${i === 0 ? 'active' : ''}" data-qid="${q.id}" id="qitem-${q.id}">
              <div class="query-list-top">
                <span class="query-num">Q${q.number}</span>
                <span class="badge badge-neutral" style="font-size:10px;padding:1px 6px;">${App.escapeHtml(q.badge)}</span>
              </div>
              <div class="query-list-title">${App.escapeHtml(q.title)}</div>
            </button>
          `
            )
            .join('')}
        </div>
      </div>

      <div id="query-detail-panel"></div>
    </div>
  `;

  el.querySelectorAll('.query-list-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      el.querySelectorAll('.query-list-item').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeQuery = queries.find((q) => q.id === btn.dataset.qid);
      renderActiveSqlAndInputs();
    });
  });

  renderActiveSqlAndInputs();
};
