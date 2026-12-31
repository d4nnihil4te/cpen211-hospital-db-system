// Task 3: Synthetic load generator, index management, and EXPLAIN (ANALYZE, BUFFERS) comparator

const perfState = {
  before: null,
  after: null,
};

App.views.performance = async (el) => {
  const status = await App.api('/api/perf/status', { role: 'hospital_admin', label: 'Load Perf Status' });
  const doctors = await App.api('/api/records/doctors', { role: 'hospital_admin' });
  const patients = await App.api('/api/records/patients', { role: 'hospital_admin' });

  const idxNames = status.indexes.map((i) => i.indexname);
  const allIndexed = idxNames.length === 3;

  function renderComparison() {
    const b = perfState.before;
    const a = perfState.after;
    if (!b && !a) {
      return `<div class="empty-state">Run <strong>EXPLAIN ANALYZE</strong> without indexes (saves "Before"), create indexes, then run again (saves "After") to compare execution plans side by side.</div>`;
    }
    const maxT = Math.max(b?.executionTimeMs || 0, a?.executionTimeMs || 0, 0.01);
    const speedup = b && a && a.executionTimeMs > 0 ? (b.executionTimeMs / a.executionTimeMs).toFixed(1) : null;

    return `
      <div class="stack-md">
        ${speedup ? `<div class="callout ok"><strong>Observed Speedup: ${speedup}× faster</strong> (${b.executionTimeMs} ms → ${a.executionTimeMs} ms) — ${App.escapeHtml(b.nodeTypes.join(' → '))} vs ${App.escapeHtml(a.nodeTypes.join(' → '))}</div>` : ''}

        <div>
          ${b ? `
            <div class="bar-row" style="grid-template-columns:130px 1fr 120px;">
              <div class="bar-label"><strong>Before</strong> (No Index)</div>
              <div class="bar-track"><div class="bar-fill danger" style="width:${Math.max((b.executionTimeMs / maxT) * 100, 3)}%"></div></div>
              <div class="bar-val">${b.executionTimeMs} ms</div>
            </div>` : ''}
          ${a ? `
            <div class="bar-row" style="grid-template-columns:130px 1fr 120px;">
              <div class="bar-label"><strong>After</strong> (Indexed)</div>
              <div class="bar-track"><div class="bar-fill ok" style="width:${Math.max((a.executionTimeMs / maxT) * 100, 3)}%"></div></div>
              <div class="bar-val">${a.executionTimeMs} ms</div>
            </div>` : ''}
        </div>

        <div class="grid-2">
          ${b ? `
            <div>
              <div class="inline-sql-label">Before Plan · ${App.escapeHtml(b.nodeTypes.join(' → '))}</div>
              <pre class="sql-block" style="font-size:11px;">${App.escapeHtml(b.planText)}</pre>
              <div class="query-meta" style="margin-top:6px;">
                <span>Rows: <strong>${b.actualRows}</strong></span>
                <span>Hit blocks: <strong>${b.sharedHitBlocks}</strong></span>
                <span>Read blocks: <strong>${b.sharedReadBlocks}</strong></span>
              </div>
            </div>` : `<div class="empty-state compact">No "Before (No Index)" plan captured yet.</div>`}
          ${a ? `
            <div>
              <div class="inline-sql-label">After Plan · ${App.escapeHtml(a.nodeTypes.join(' → '))}</div>
              <pre class="sql-block" style="font-size:11px;">${App.escapeHtml(a.planText)}</pre>
              <div class="query-meta" style="margin-top:6px;">
                <span>Rows: <strong>${a.actualRows}</strong></span>
                <span>Hit blocks: <strong>${a.sharedHitBlocks}</strong></span>
                <span>Read blocks: <strong>${a.sharedReadBlocks}</strong></span>
              </div>
            </div>` : `<div class="empty-state compact">No "After (Indexed)" plan captured yet.</div>`}
        </div>
      </div>
    `;
  }

  el.innerHTML = `
    <div class="stack-lg">
      <div class="grid-kpi" style="grid-template-columns:repeat(3,minmax(0,1fr));">
        <div class="kpi-card">
          <div class="kpi-label">Total Appointments</div>
          <div class="kpi-value">${status.counts.total_appointments.toLocaleString()}</div>
          <div class="kpi-meta">${status.counts.synthetic_rows.toLocaleString()} synthetic load rows</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Custom Indexes Active</div>
          <div class="kpi-value">${idxNames.length} / 3</div>
          <div class="kpi-meta">${allIndexed ? 'All Task 3 indexes created' : 'Drop/create to compare plans'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Total Bills</div>
          <div class="kpi-value">${status.counts.total_bills.toLocaleString()}</div>
          <div class="kpi-meta">Target table for idx_bills_patient_status</div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Step 1 · Synthetic Load Generator</h2>
              <p class="card-sub">Runs <code>generate_series(1, $1)</code> INSERT into appointments</p>
            </div>
          </div>
          <div class="card-body stack-md">
            <div class="form-grid" style="align-items:end;">
              <div class="field">
                <label for="perf-load-count">Rows to Generate ($1)</label>
                <input id="perf-load-count" type="number" min="1000" max="100000" step="5000" value="50000" />
              </div>
              <div class="form-actions" style="margin-top:0;">
                <button class="btn btn-primary btn-sm" id="btn-gen-load">Generate Rows</button>
                <button class="btn btn-danger btn-sm" id="btn-clear-load" ${status.counts.synthetic_rows === 0 ? 'disabled' : ''}>Clear Synthetic</button>
              </div>
            </div>
            <div id="load-msg"></div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Step 2 · Manage Task 3 Indexes</h2>
              <p class="card-sub">Toggle the three B-Tree composite indexes &amp; run ANALYZE</p>
            </div>
          </div>
          <div class="card-body stack-md">
            <div class="form-actions" style="margin-top:0;">
              <button class="btn btn-primary btn-sm" id="btn-create-idx">Create All 3 Indexes</button>
              <button class="btn btn-danger btn-sm" id="btn-drop-idx" ${idxNames.length === 0 ? 'disabled' : ''}>Drop Indexes</button>
            </div>
            <div style="font-size:12px;">
              ${['idx_appointments_doctor_status', 'idx_appointments_patient_time', 'idx_bills_patient_status']
                .map((name) => {
                  const on = idxNames.includes(name);
                  return `<div style="display:flex;align-items:center;justify-content:space-between;padding:5px 0;border-bottom:1px solid var(--border);">
                    <code style="font-size:11.5px;">${name}</code>
                    <span class="badge ${on ? 'badge-ok' : 'badge-neutral'}">${on ? 'ACTIVE' : 'MISSING'}</span>
                  </div>`;
                })
                .join('')}
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Step 3 · Run EXPLAIN (ANALYZE, BUFFERS)</h2>
            <p class="card-sub">Choose a query and bind parameter values from the UI</p>
          </div>
        </div>
        <div class="card-body stack-md">
          <div class="form-grid three-col">
            <div class="field">
              <label for="perf-qid">Target Query</label>
              <select id="perf-qid">
                <option value="doctor_status">1. Appointments by doctor_id &amp; status (Task 3 default)</option>
                <option value="patient_time">2. Recent appointments by patient_id</option>
                <option value="bills_patient_status">3. Bills by patient_id &amp; status</option>
              </select>
            </div>
            <div class="field" id="perf-param-1-wrap">
              <label for="perf-doctor-id">doctor_id ($1)</label>
              <select id="perf-doctor-id">
                ${doctors.rows.map((d) => `<option value="${d.doctor_id}">${d.doctor_id} — ${App.escapeHtml(d.full_name)}</option>`).join('')}
              </select>
            </div>
            <div class="field" id="perf-param-2-wrap">
              <label for="perf-status">status ($2)</label>
              <select id="perf-status">
                <option value="Completed" selected>Completed</option>
                <option value="Scheduled">Scheduled</option>
              </select>
            </div>
          </div>

          <div class="form-actions" style="margin-top:0;">
            <button class="btn btn-primary" id="btn-run-explain">Run EXPLAIN (ANALYZE, BUFFERS)</button>
            <button class="btn btn-ghost btn-sm" id="btn-auto-bench">Auto-Run Before &amp; After Benchmark</button>
          </div>

          <div id="perf-compare-area">${renderComparison()}</div>
        </div>
      </div>
    </div>
  `;

  // Swap inputs dynamically based on query selection
  const qidSel = document.getElementById('perf-qid');
  qidSel.addEventListener('change', () => {
    const p1 = document.getElementById('perf-param-1-wrap');
    const p2 = document.getElementById('perf-param-2-wrap');
    if (qidSel.value === 'doctor_status') {
      p1.innerHTML = `<label for="perf-doctor-id">doctor_id ($1)</label><select id="perf-doctor-id">${doctors.rows.map((d) => `<option value="${d.doctor_id}">${d.doctor_id} — ${App.escapeHtml(d.full_name)}</option>`).join('')}</select>`;
      p2.innerHTML = `<label for="perf-status">status ($2)</label><select id="perf-status"><option value="Completed">Completed</option><option value="Scheduled">Scheduled</option></select>`;
      p2.style.display = '';
    } else if (qidSel.value === 'patient_time') {
      p1.innerHTML = `<label for="perf-patient-id">patient_id ($1)</label><select id="perf-patient-id">${patients.rows.map((p) => `<option value="${p.patient_id}">${p.patient_id} — ${App.escapeHtml(p.full_name)}</option>`).join('')}</select>`;
      p2.style.display = 'none';
    } else {
      p1.innerHTML = `<label for="perf-patient-id">patient_id ($1)</label><select id="perf-patient-id">${patients.rows.map((p) => `<option value="${p.patient_id}">${p.patient_id} — ${App.escapeHtml(p.full_name)}</option>`).join('')}</select>`;
      p2.innerHTML = `<label for="perf-bill-status">status ($2)</label><select id="perf-bill-status"><option value="Partially Paid">Partially Paid</option><option value="Paid">Paid</option><option value="Unpaid">Unpaid</option></select>`;
      p2.style.display = '';
    }
  });

  function readExplainPayload() {
    return {
      query_id: qidSel.value,
      doctor_id: document.getElementById('perf-doctor-id')?.value || 1,
      status: document.getElementById('perf-status')?.value || 'Completed',
      patient_id: document.getElementById('perf-patient-id')?.value || 1,
      bill_status: document.getElementById('perf-bill-status')?.value || 'Partially Paid',
    };
  }

  document.getElementById('btn-gen-load').addEventListener('click', async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'Generating…';
    try {
      const count = Number(document.getElementById('perf-load-count').value || 50000);
      const r = await App.api('/api/perf/load', { method: 'POST', body: { count }, role: 'hospital_admin', label: 'Generate Synthetic Load' });
      App.toast(`Inserted ${r.inserted.toLocaleString()} rows in ${r.durationMs} ms.`, 'ok');
      App.views.performance(el);
    } catch (err) {
      App.toast(err.message, 'danger');
      e.target.disabled = false;
      e.target.textContent = 'Generate Rows';
    }
  });

  document.getElementById('btn-clear-load').addEventListener('click', async () => {
    try {
      const r = await App.api('/api/perf/load', { method: 'DELETE', role: 'hospital_admin', label: 'Clear Synthetic Load' });
      perfState.before = null;
      perfState.after = null;
      App.toast(`Removed ${r.deleted.toLocaleString()} synthetic rows.`, 'ok');
      App.views.performance(el);
    } catch (err) {
      App.toast(err.message, 'danger');
    }
  });

  document.getElementById('btn-create-idx').addEventListener('click', async () => {
    try {
      const r = await App.api('/api/perf/indexes', { method: 'POST', role: 'hospital_admin', label: 'Create Task 3 Indexes' });
      App.toast(`Created 3 indexes + ANALYZE in ${r.durationMs} ms.`, 'ok');
      App.views.performance(el);
    } catch (err) {
      App.toast(err.message, 'danger');
    }
  });

  document.getElementById('btn-drop-idx').addEventListener('click', async () => {
    try {
      await App.api('/api/perf/indexes', { method: 'DELETE', role: 'hospital_admin', label: 'Drop Task 3 Indexes' });
      App.toast('Dropped all 3 Task 3 indexes.', 'ok');
      App.views.performance(el);
    } catch (err) {
      App.toast(err.message, 'danger');
    }
  });

  document.getElementById('btn-run-explain').addEventListener('click', async () => {
    try {
      const r = await App.api('/api/perf/explain', {
        method: 'POST',
        body: readExplainPayload(),
        role: 'hospital_admin',
        label: 'EXPLAIN ANALYZE',
      });
      if (r.indexPresent) perfState.after = r;
      else perfState.before = r;
      document.getElementById('perf-compare-area').innerHTML = renderComparison();
      App.toast(`EXPLAIN ANALYZE finished in ${r.executionTimeMs} ms (${r.indexPresent ? 'Indexed' : 'No Index'}).`, 'ok');
    } catch (err) {
      App.toast(err.message, 'danger');
    }
  });

  document.getElementById('btn-auto-bench').addEventListener('click', async (e) => {
    e.target.disabled = true;
    const oldText = e.target.textContent;
    e.target.textContent = 'Running benchmark…';
    try {
      const payload = readExplainPayload();
      await App.api('/api/perf/indexes', { method: 'DELETE', role: 'hospital_admin', label: 'Benchmark: Drop Indexes' });
      perfState.before = await App.api('/api/perf/explain', { method: 'POST', body: payload, role: 'hospital_admin', label: 'Benchmark: Before Index' });
      await App.api('/api/perf/indexes', { method: 'POST', role: 'hospital_admin', label: 'Benchmark: Create Indexes' });
      perfState.after = await App.api('/api/perf/explain', { method: 'POST', body: payload, role: 'hospital_admin', label: 'Benchmark: After Index' });
      App.toast(`Benchmark complete: ${perfState.before.executionTimeMs} ms → ${perfState.after.executionTimeMs} ms`, 'ok');
      App.views.performance(el);
    } catch (err) {
      App.toast(err.message, 'danger');
      e.target.disabled = false;
      e.target.textContent = oldText;
    }
  });
};
