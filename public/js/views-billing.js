// Task 4: Billing Ledger, Atomic ACID Payment Transaction, Rollback Demo & 2-User Concurrency Simulator

App.views.billing = async (el) => {
  const [bills, payments, patients, consults] = await Promise.all([
    App.api('/api/records/bills', { role: 'hospital_admin', label: 'Load Bills' }),
    App.api('/api/records/payments', { role: 'hospital_admin', label: 'Load Payments' }),
    App.api('/api/records/patients', { role: 'hospital_admin' }),
    App.api('/api/records/consultations', { role: 'hospital_admin' }),
  ]);

  const defaultBill = bills.rows.find((b) => Number(b.balance_due) > 0) || bills.rows[0];
  const suggestedRef = `PAY-2026-${String(payments.rows.length + 1).padStart(4, '0')}-GH500`;

  const txSqlTemplate = `BEGIN;
SELECT bill_id, balance_due, status FROM bills WHERE bill_id = $1 FOR UPDATE;

INSERT INTO payments (bill_id, amount_paid, method, reference_code)
VALUES ($1, $2, $3, $4);

UPDATE bills
SET amount_paid = amount_paid + $2,
    balance_due = balance_due - $2,
    status = CASE WHEN balance_due - $2 = 0 THEN 'Paid' ELSE 'Partially Paid' END
WHERE bill_id = $1 AND balance_due >= $2;
COMMIT;`;

  el.innerHTML = `
    <div class="stack-lg">
      <div class="grid-2">
        <!-- Atomic Payment Form -->
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Process Payment (ACID Transaction)</h2>
              <p class="card-sub">Executes BEGIN → FOR UPDATE → INSERT → UPDATE → COMMIT / ROLLBACK</p>
            </div>
          </div>
          <div class="card-body stack-md">
            <form id="tx-pay-form" class="form-grid one-col">
              <div class="field">
                <label for="tx-bill">Bill ($1)</label>
                <select id="tx-bill" required>
                  ${bills.rows
                    .map(
                      (b) =>
                        `<option value="${b.bill_id}" ${defaultBill && b.bill_id === defaultBill.bill_id ? 'selected' : ''}>Bill #${b.bill_id} — ${App.escapeHtml(b.patient_name)} (Balance: ${App.fmtMoney(b.balance_due)} · ${b.status})</option>`
                    )
                    .join('')}
                </select>
              </div>
              <div class="form-grid">
                <div class="field">
                  <label for="tx-amount">Amount Paid GH₵ ($2)</label>
                  <input id="tx-amount" type="number" step="0.01" min="0.01" value="${defaultBill && Number(defaultBill.balance_due) > 0 ? Number(defaultBill.balance_due).toFixed(2) : '500.00'}" required />
                </div>
                <div class="field">
                  <label for="tx-method">Method ($3)</label>
                  <select id="tx-method">
                    <option value="Mobile Money">Mobile Money</option>
                    <option value="Cash">Cash</option>
                    <option value="Card">Card</option>
                    <option value="Insurance">Insurance</option>
                  </select>
                </div>
              </div>
              <div class="field">
                <label for="tx-ref">Reference Code ($4, UNIQUE prevents duplicate payment)</label>
                <input id="tx-ref" class="mono-input" value="${App.escapeHtml(suggestedRef)}" required />
              </div>
              <label class="checkbox-row">
                <input type="checkbox" id="tx-sim-fail" />
                <span>Simulate failure before UPDATE bills (demonstrate <strong>ROLLBACK</strong> atomicity)</span>
              </label>
              <div class="form-actions" style="margin-top:4px;">
                <button type="submit" class="btn btn-primary">Execute Transaction</button>
                <button type="button" class="btn btn-secondary btn-sm" id="btn-test-dup-ref">Test Duplicate Ref</button>
              </div>
            </form>
            <div id="tx-log-area"></div>
            <div>
              <div class="inline-sql-label">Exact Transaction SQL</div>
              <pre class="sql-block" style="font-size:11px;">${App.escapeHtml(txSqlTemplate)}</pre>
            </div>
          </div>
        </div>

        <!-- Two-User Concurrency Control Simulator -->
        <div class="stack-md">
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">Concurrency Control Simulator</h2>
                <p class="card-sub">Simulates User A &amp; User B paying the same bill simultaneously using <code>FOR UPDATE</code> row locks</p>
              </div>
            </div>
            <div class="card-body stack-md">
              <div class="form-grid three-col">
                <div class="field">
                  <label for="cc-bill">Target Bill</label>
                  <select id="cc-bill">
                    ${bills.rows
                      .map((b) => `<option value="${b.bill_id}" ${defaultBill && b.bill_id === defaultBill.bill_id ? 'selected' : ''}>#${b.bill_id} (${App.fmtMoney(b.balance_due)})</option>`)
                      .join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="cc-amt-a">User A Pays</label>
                  <input id="cc-amt-a" type="number" step="0.01" value="500.00" />
                </div>
                <div class="field">
                  <label for="cc-amt-b">User B Pays</label>
                  <input id="cc-amt-b" type="number" step="0.01" value="500.00" />
                </div>
              </div>
              <div class="form-actions" style="margin-top:0;">
                <button class="btn btn-primary btn-sm" id="btn-run-concurrency">Simulate 2 Concurrent Users</button>
              </div>
              <div id="cc-result-area">
                <div class="callout info">Tip: On an unpaid bill of GH₵500.00, both users try to pay GH₵500.00 at once. <strong>User A</strong> acquires the <code>FOR UPDATE</code> lock and commits; <strong>User B</strong> waits, then sees GH₵0.00 remaining and cleanly rolls back!</div>
              </div>
            </div>
          </div>

          <!-- Create Manual Bill -->
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Create New Bill</h3>
                <p class="card-sub">Useful for running multiple Task 4 payment &amp; concurrency demos</p>
              </div>
            </div>
            <div class="card-body">
              <form id="new-bill-form" class="form-grid three-col" style="align-items:end;">
                <div class="field">
                  <label for="nb-patient">Patient ($1)</label>
                  <select id="nb-patient">
                    ${patients.rows.map((p) => `<option value="${p.patient_id}">${App.escapeHtml(p.full_name)}</option>`).join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="nb-amount">Amount GH₵ ($3)</label>
                  <input id="nb-amount" type="number" step="0.01" min="1" value="500.00" required />
                </div>
                <div>
                  <button type="submit" class="btn btn-secondary btn-sm" style="width:100%;">+ Create Bill</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Bills (${bills.rows.length})</h2></div>
        <div class="card-body flush">
          ${App.renderDataTable(bills.rows, ['bill_id', 'hospital_number', 'patient_name', 'diagnosis', 'total_amount', 'amount_paid', 'balance_due', 'status'])}
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Payment Ledger (${payments.rows.length})</h2></div>
        <div class="card-body flush">
          ${App.renderDataTable(payments.rows, ['payment_id', 'bill_id', 'patient_name', 'amount_paid', 'method', 'reference_code', 'paid_at'])}
        </div>
      </div>
    </div>
  `;

  function renderTxTimeline(log, outcome) {
    const cls = outcome === 'COMMIT' ? 'ok' : 'danger';
    return `
      <div class="callout ${cls}" style="margin-bottom:10px;">
        <strong>Transaction Outcome: ${App.escapeHtml(outcome)}</strong>
      </div>
      <div class="timeline">
        ${log
          .map(
            (item) => `
          <div class="tl-item ${item.status}">
            <div class="tl-head">
              <span class="tl-step">${App.escapeHtml(item.step)}</span>
            </div>
            <div class="tl-msg">${App.escapeHtml(item.message)}</div>
          </div>
        `
          )
          .join('')}
      </div>
    `;
  }

  document.getElementById('btn-test-dup-ref').addEventListener('click', () => {
    document.getElementById('tx-ref').value = 'PAY-INIT-001';
    App.toast('Loaded existing reference PAY-INIT-001 — click Execute Transaction to verify UNIQUE rollback.', 'warn');
  });

  document.getElementById('tx-pay-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const area = document.getElementById('tx-log-area');
    const body = {
      bill_id: document.getElementById('tx-bill').value,
      amount_paid: document.getElementById('tx-amount').value,
      method: document.getElementById('tx-method').value,
      reference_code: document.getElementById('tx-ref').value,
      simulate_failure: document.getElementById('tx-sim-fail').checked,
    };
    try {
      const res = await fetch('/api/transactions/pay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      area.innerHTML = renderTxTimeline(data.log || [], data.outcome || (res.ok ? 'COMMIT' : 'ROLLBACK'));
      App.logSql({
        sql: txSqlTemplate,
        params: [Number(body.bill_id), Number(body.amount_paid), body.method, body.reference_code],
        error: res.ok ? null : data.error,
        label: `Task 4 Transaction (${data.outcome})`,
      });
      if (res.ok) {
        App.toast(`Committed payment of ${App.fmtMoney(body.amount_paid)}.`, 'ok');
        setTimeout(() => App.views.billing(el), 900);
      } else {
        App.toast(`Rolled back: ${data.error}`, 'danger');
      }
    } catch (err) {
      area.innerHTML = `<div class="callout danger">${App.escapeHtml(err.message)}</div>`;
    }
  });

  document.getElementById('btn-run-concurrency').addEventListener('click', async (e) => {
    e.target.disabled = true;
    e.target.textContent = 'Running 2 connections…';
    const area = document.getElementById('cc-result-area');
    try {
      const res = await fetch('/api/transactions/simulate-concurrency', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bill_id: document.getElementById('cc-bill').value,
          amount_a: document.getElementById('cc-amt-a').value,
          amount_b: document.getElementById('cc-amt-b').value,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Simulation failed');

      area.innerHTML = `
        <div class="callout info" style="margin-bottom:10px;">
          Bill #${data.billId}: Before <strong>${App.fmtMoney(data.beforeBill.balance_due)}</strong> (${data.beforeBill.status})
          → After <strong>${App.fmtMoney(data.afterBill.balance_due)}</strong> (${data.afterBill.status})
          · User A: <strong>${data.userA.outcome}</strong> · User B: <strong>${data.userB.outcome}</strong>
        </div>
        <div class="timeline">
          ${data.events
            .map(
              (ev) => `
            <div class="tl-item ${ev.status}">
              <div class="tl-head">
                <span class="tl-step">${App.escapeHtml(ev.actor)} · ${App.escapeHtml(ev.phase)}</span>
                <span class="mono" style="font-size:11px;color:var(--text-muted);">+${ev.offsetMs} ms</span>
              </div>
              <div class="tl-msg">${App.escapeHtml(ev.detail)}</div>
            </div>
          `
            )
            .join('')}
        </div>
        <div class="form-actions"><button class="btn btn-ghost btn-xs" id="refresh-after-cc">Refresh Bills &amp; Ledger</button></div>
      `;
      document.getElementById('refresh-after-cc').addEventListener('click', () => App.views.billing(el));
      App.toast(`Concurrency test complete: A=${data.userA.outcome}, B=${data.userB.outcome}`, 'ok');
    } catch (err) {
      area.innerHTML = `<div class="callout danger">${App.escapeHtml(err.message)}</div>`;
    } finally {
      e.target.disabled = false;
      e.target.textContent = 'Simulate 2 Concurrent Users';
    }
  });

  document.getElementById('new-bill-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await App.api('/api/bills', {
        method: 'POST',
        role: 'hospital_admin',
        body: {
          patient_id: document.getElementById('nb-patient').value,
          consultation_id: null,
          total_amount: document.getElementById('nb-amount').value,
        },
        label: 'Create Bill',
      });
      App.toast('Created new unpaid bill.', 'ok');
      App.views.billing(el);
    } catch (err) {
      App.toast(err.message, 'danger');
    }
  });
};
