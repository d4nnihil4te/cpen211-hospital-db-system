// Task 5: RBAC Role Matrix, Live Permission Testing, and pg_dump Backup & Restore

App.views.security = async (el) => {
  const [sec, backupData] = await Promise.all([
    App.api('/api/security/roles', { role: 'hospital_admin', label: 'Load RBAC Roles' }),
    App.api('/api/backup/list', { role: 'hospital_admin' }),
  ]);

  const ops = [
    { id: 'select_patients', label: 'SELECT patients' },
    { id: 'insert_patient', label: 'INSERT patients' },
    { id: 'insert_consultation', label: 'INSERT consultations' },
    { id: 'select_payments', label: 'SELECT payments' },
    { id: 'insert_payment', label: 'INSERT payments (revoked from doc/recep)' },
    { id: 'delete_payment', label: 'DELETE payments (revoked from doc/recep)' },
    { id: 'update_bill', label: 'UPDATE bills' },
  ];

  el.innerHTML = `
    <div class="stack-lg">
      <div class="grid-2">
        <!-- Live Role Permission Tester -->
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Live RBAC Permission Tester</h2>
              <p class="card-sub">Connects directly as the chosen PostgreSQL role and executes SQL inside a rolled-back test transaction</p>
            </div>
          </div>
          <div class="card-body stack-md">
            <div class="form-grid">
              <div class="field">
                <label for="sec-role">PostgreSQL Role</label>
                <select id="sec-role">
                  <option value="receptionist">receptionist</option>
                  <option value="doctor">doctor</option>
                  <option value="administrator">administrator</option>
                </select>
              </div>
              <div class="field">
                <label for="sec-op">SQL Operation to Test</label>
                <select id="sec-op">
                  ${ops.map((o) => `<option value="${o.id}">${App.escapeHtml(o.label)}</option>`).join('')}
                </select>
              </div>
            </div>
            <div class="form-actions" style="margin-top:0;">
              <button class="btn btn-primary btn-sm" id="btn-test-rbac">Test Permission</button>
              <button class="btn btn-secondary btn-sm" id="btn-test-all-rbac">Run Full Matrix Test</button>
              <button class="btn btn-ghost btn-sm" id="btn-reapply-grants">Re-Apply Grants</button>
            </div>
            <div id="rbac-test-result"></div>
          </div>
        </div>

        <!-- Backup & Restore -->
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Database Backup &amp; Restoration</h2>
              <p class="card-sub">Uses real <code>pg_dump</code> and <code>psql</code> against <code>hospital_db</code></p>
            </div>
            <button class="btn btn-primary btn-sm" id="btn-create-backup">Create Backup (pg_dump)</button>
          </div>
          <div class="card-body stack-md">
            <div id="backup-output"></div>
            <div id="backup-list">
              ${backupData.backups.length === 0
                ? `<div class="empty-state compact">No backups created yet. Click <strong>Create Backup</strong> to generate a full SQL dump.</div>`
                : `<div class="table-wrap"><table class="data-table"><thead><tr><th>Backup File</th><th>Size</th><th>Created</th><th>Action</th></tr></thead><tbody>
                  ${backupData.backups
                    .map(
                      (b) => `<tr>
                        <td class="mono" style="font-size:11.5px;">${App.escapeHtml(b.name)}</td>
                        <td class="mono">${(b.sizeBytes / 1024).toFixed(1)} KB</td>
                        <td class="mono">${App.fmtDateTime(b.createdAt)}</td>
                        <td><button class="btn btn-secondary btn-xs btn-restore-bk" data-file="${App.escapeHtml(b.name)}">Restore</button></td>
                      </tr>`
                    )
                    .join('')}
                </tbody></table></div>`}
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">PostgreSQL Role Privileges (Live Catalog)</h2>
            <p class="card-sub">Queried from <code>information_schema.role_table_grants</code></p>
          </div>
        </div>
        <div class="card-body flush">
          ${App.renderDataTable(sec.grants, ['grantee', 'table_name', 'privileges'])}
        </div>
      </div>
    </div>
  `;

  document.getElementById('btn-test-rbac').addEventListener('click', async () => {
    const role = document.getElementById('sec-role').value;
    const operation = document.getElementById('sec-op').value;
    const out = document.getElementById('rbac-test-result');
    try {
      const r = await App.api('/api/security/test', {
        method: 'POST',
        body: { role, operation },
        role: 'hospital_admin',
        label: `RBAC Test: ${role} → ${operation}`,
      });
      out.innerHTML = `<div class="callout ${r.allowed ? 'ok' : 'danger'}"><strong>${App.escapeHtml(r.role)} → ${App.escapeHtml(r.label)}</strong><div style="margin-top:4px;">${App.escapeHtml(r.message)}</div></div>`;
    } catch (err) {
      out.innerHTML = `<div class="callout danger">${App.escapeHtml(err.message)}</div>`;
    }
  });

  document.getElementById('btn-test-all-rbac').addEventListener('click', async () => {
    const role = document.getElementById('sec-role').value;
    const out = document.getElementById('rbac-test-result');
    out.innerHTML = `<div class="callout info">Testing all ${ops.length} operations as <strong>${role}</strong>…</div>`;
    const results = [];
    for (const op of ops) {
      const r = await fetch('/api/security/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role, operation: op.id }),
      }).then((x) => x.json());
      results.push(r);
    }
    out.innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr><th>Operation</th><th>Result</th></tr></thead><tbody>
      ${results
        .map(
          (r) => `<tr>
            <td>${App.escapeHtml(r.label)}</td>
            <td><span class="badge ${r.allowed ? 'badge-ok' : 'badge-danger'}">${r.allowed ? 'ALLOWED' : `DENIED (${r.pgCode || 'ERR'})`}</span></td>
          </tr>`
        )
        .join('')}
    </tbody></table></div>`;
  });

  document.getElementById('btn-reapply-grants').addEventListener('click', async () => {
    try {
      await App.api('/api/security/apply-grants', { method: 'POST', role: 'hospital_admin', label: 'Apply RBAC Grants' });
      App.toast('Re-applied Task 5 RBAC roles and grants.', 'ok');
      App.views.security(el);
    } catch (err) {
      App.toast(err.message, 'danger');
    }
  });

  document.getElementById('btn-create-backup').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      const r = await App.api('/api/backup/create', { method: 'POST', role: 'hospital_admin', label: 'pg_dump Backup' });
      App.toast(`Created backup ${r.fileName} (${(r.sizeBytes / 1024).toFixed(1)} KB)`, 'ok');
      const bkOut = document.getElementById('backup-output');
      bkOut.innerHTML = `<div class="callout ok"><strong>Backup Created:</strong> <code>${App.escapeHtml(r.fileName)}</code></div><pre class="sql-block" style="margin-top:8px;font-size:11px;">${App.escapeHtml(r.command)}\n\n${App.escapeHtml(r.preview)}</pre>`;
      const list = await App.api('/api/backup/list', { role: 'hospital_admin' });
      document.getElementById('backup-list').innerHTML = `<div class="table-wrap"><table class="data-table"><thead><tr><th>Backup File</th><th>Size</th><th>Created</th><th>Action</th></tr></thead><tbody>
        ${list.backups
          .map(
            (b) => `<tr>
              <td class="mono" style="font-size:11.5px;">${App.escapeHtml(b.name)}</td>
              <td class="mono">${(b.sizeBytes / 1024).toFixed(1)} KB</td>
              <td class="mono">${App.fmtDateTime(b.createdAt)}</td>
              <td><button class="btn btn-secondary btn-xs btn-restore-bk" data-file="${App.escapeHtml(b.name)}">Restore</button></td>
            </tr>`
          )
          .join('')}
      </tbody></table></div>`;
      bindRestoreButtons();
    } catch (err) {
      App.toast(err.message, 'danger');
    } finally {
      e.target.disabled = false;
    }
  });

  function bindRestoreButtons() {
    el.querySelectorAll('.btn-restore-bk').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const fileName = btn.dataset.file;
        if (!confirm(`Restore hospital_db from "${fileName}"? This overwrites current tables.`)) return;
        try {
          const r = await App.api('/api/backup/restore', { method: 'POST', body: { fileName }, role: 'hospital_admin', label: 'Restore Backup' });
          App.toast(r.message, 'ok');
          document.getElementById('backup-output').innerHTML = `<div class="callout ok">${App.escapeHtml(r.message)}</div><pre class="sql-block" style="margin-top:6px;font-size:11px;">${App.escapeHtml(r.command)}</pre>`;
        } catch (err) {
          App.toast(err.message, 'danger');
        }
      });
    });
  }
  bindRestoreButtons();
};
