// Task 1 CRUD views: Patients, Appointments, Consultations & Rx, Doctors & Departments

function renderRoleNoticeIfNeeded() {
  if (App.role === 'hospital_admin' || App.role === 'administrator') return '';
  const desc =
    App.role === 'doctor'
      ? 'Active PostgreSQL role: doctor — can SELECT/INSERT/UPDATE consultations & prescriptions; blocked from payments/patients writes.'
      : 'Active PostgreSQL role: receptionist — can SELECT/INSERT/UPDATE patients & appointments; blocked from payments & clinical writes.';
  return `<div class="callout info" style="margin-bottom:14px;">${App.escapeHtml(desc)}</div>`;
}

// ------------------------------------------------------------
// Patients View
// ------------------------------------------------------------
App.views.patients = async (el) => {
  const res = await App.api('/api/records/patients', { label: 'Load Patients' });
  const insertTemplate = `INSERT INTO patients (hospital_number, full_name, dob, gender, phone, email)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;`;

  el.innerHTML = `
    ${renderRoleNoticeIfNeeded()}
    <div class="grid-asymmetric">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Register New Patient</h2>
            <p class="card-sub">Enforces UNIQUE hospital_number/email &amp; CHECK dob/gender</p>
          </div>
        </div>
        <div class="card-body">
          <form id="patient-form" class="form-grid one-col">
            <div class="form-grid">
              <div class="field">
                <label for="p-hosp-no">Hospital Number ($1)</label>
                <input id="p-hosp-no" class="mono-input" placeholder="HOS-1004" required />
              </div>
              <div class="field">
                <label for="p-gender">Gender ($4)</label>
                <select id="p-gender" required>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>
            <div class="field">
              <label for="p-name">Full Name ($2)</label>
              <input id="p-name" placeholder="Kwame Mensah" required />
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="p-dob">Date of Birth ($3)</label>
                <input id="p-dob" type="date" value="1998-05-15" required />
              </div>
              <div class="field">
                <label for="p-phone">Phone ($5)</label>
                <input id="p-phone" placeholder="+233-24-500-0004" required />
              </div>
            </div>
            <div class="field">
              <label for="p-email">Email ($6, optional)</label>
              <input id="p-email" type="email" placeholder="kwame.m@example.org" />
            </div>
            <div id="patient-form-msg"></div>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary">Register Patient</button>
            </div>
          </form>
          <div style="margin-top:14px;">
            <div class="inline-sql-label">Parameterized SQL Query</div>
            <pre class="sql-block">${App.escapeHtml(insertTemplate)}</pre>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Patient Directory (${res.rows.length})</h2>
            <p class="card-sub">Live SELECT from <code>patients</code> · ${res.durationMs} ms</p>
          </div>
        </div>
        <div class="card-body flush">
          ${App.renderDataTable(res.rows, ['patient_id', 'hospital_number', 'full_name', 'dob', 'gender', 'phone', 'email'])}
        </div>
      </div>
    </div>
  `;

  document.getElementById('patient-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = document.getElementById('patient-form-msg');
    msg.innerHTML = '';
    const body = {
      hospital_number: document.getElementById('p-hosp-no').value,
      full_name: document.getElementById('p-name').value,
      dob: document.getElementById('p-dob').value,
      gender: document.getElementById('p-gender').value,
      phone: document.getElementById('p-phone').value,
      email: document.getElementById('p-email').value,
    };
    try {
      await App.api('/api/patients', { method: 'POST', body, label: 'Register Patient' });
      App.toast(`Registered patient ${body.full_name}`, 'ok');
      App.views.patients(el);
    } catch (err) {
      msg.innerHTML = `<div class="callout danger">${App.escapeHtml(err.data?.hint ? `${err.data.hint}: ` : '')}${App.escapeHtml(err.message)}</div>`;
    }
  });
};

// ------------------------------------------------------------
// Appointments View
// ------------------------------------------------------------
App.views.appointments = async (el) => {
  const [appts, patients, doctors, depts] = await Promise.all([
    App.api('/api/records/appointments?limit=100', { label: 'Load Appointments' }),
    App.api('/api/records/patients', { label: 'Load Patients Lookup' }),
    App.api('/api/records/doctors', { label: 'Load Doctors Lookup' }),
    App.api('/api/records/departments', { label: 'Load Departments Lookup' }),
  ]);

  const insertSql = `INSERT INTO appointments (patient_id, doctor_id, dept_id, scheduled_at, status, reason)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;`;

  el.innerHTML = `
    ${renderRoleNoticeIfNeeded()}
    <div class="grid-asymmetric">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Schedule Appointment</h2>
            <p class="card-sub">Binds UI selections to foreign keys &amp; status check</p>
          </div>
        </div>
        <div class="card-body">
          <form id="appt-form" class="form-grid one-col">
            <div class="field">
              <label for="a-patient">Patient ($1)</label>
              <select id="a-patient" required>
                ${patients.rows.map((p) => `<option value="${p.patient_id}">${App.escapeHtml(p.hospital_number)} — ${App.escapeHtml(p.full_name)}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label for="a-doctor">Doctor ($2)</label>
              <select id="a-doctor" required>
                ${doctors.rows.map((d) => `<option value="${d.doctor_id}" data-dept="${d.dept_id}">${App.escapeHtml(d.full_name)} (${App.escapeHtml(d.dept_name)})</option>`).join('')}
              </select>
            </div>
            <div class="form-grid">
              <div class="field">
                <label for="a-dept">Department ($3)</label>
                <select id="a-dept" required>
                  ${depts.rows.map((d) => `<option value="${d.dept_id}">${App.escapeHtml(d.dept_name)}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="a-status">Status ($5)</label>
                <select id="a-status">
                  <option value="Scheduled">Scheduled</option>
                  <option value="Completed">Completed</option>
                  <option value="Cancelled">Cancelled</option>
                  <option value="No-Show">No-Show</option>
                </select>
              </div>
            </div>
            <div class="field">
              <label for="a-time">Scheduled Date &amp; Time ($4)</label>
              <input id="a-time" type="datetime-local" value="2026-12-31T10:00" required />
            </div>
            <div class="field">
              <label for="a-reason">Reason ($6)</label>
              <textarea id="a-reason" placeholder="Describe symptoms or visit purpose"></textarea>
            </div>
            <div id="appt-form-msg"></div>
            <div class="form-actions">
              <button type="submit" class="btn btn-primary">Schedule Appointment</button>
            </div>
          </form>
          <div style="margin-top:14px;">
            <div class="inline-sql-label">Parameterized SQL Query</div>
            <pre class="sql-block">${App.escapeHtml(insertSql)}</pre>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Appointments (${appts.rows.length})</h2>
            <p class="card-sub">Change status inline to run <code>UPDATE appointments SET status = $1 WHERE appointment_id = $2</code></p>
          </div>
        </div>
        <div class="card-body flush">
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>ID</th><th>Patient</th><th>Doctor</th><th>Dept</th><th>Scheduled</th><th>Status</th><th>Update</th>
                </tr>
              </thead>
              <tbody>
                ${appts.rows
                  .map(
                    (a) => `
                  <tr>
                    <td class="mono">${a.appointment_id}</td>
                    <td><strong>${App.escapeHtml(a.patient_name)}</strong><div class="mono" style="font-size:11px;color:var(--text-muted)">${App.escapeHtml(a.hospital_number)}</div></td>
                    <td>${App.escapeHtml(a.doctor_name)}</td>
                    <td>${App.escapeHtml(a.dept_name)}</td>
                    <td class="mono">${App.fmtDateTime(a.scheduled_at)}</td>
                    <td>${App.statusBadge(a.status)}</td>
                    <td>
                      <select class="appt-status-select" data-id="${a.appointment_id}" style="padding:4px 6px;font-size:12px;border:1px solid var(--border-strong);border-radius:4px;">
                        ${['Scheduled', 'Completed', 'Cancelled', 'No-Show']
                          .map((st) => `<option value="${st}" ${st === a.status ? 'selected' : ''}>${st}</option>`)
                          .join('')}
                      </select>
                    </td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;

  // Auto-select doctor's department
  const docSel = document.getElementById('a-doctor');
  const deptSel = document.getElementById('a-dept');
  docSel.addEventListener('change', () => {
    const opt = docSel.selectedOptions[0];
    if (opt?.dataset.dept) deptSel.value = opt.dataset.dept;
  });

  document.getElementById('appt-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = document.getElementById('appt-form-msg');
    msg.innerHTML = '';
    try {
      await App.api('/api/appointments', {
        method: 'POST',
        body: {
          patient_id: document.getElementById('a-patient').value,
          doctor_id: docSel.value,
          dept_id: deptSel.value,
          scheduled_at: document.getElementById('a-time').value.replace('T', ' '),
          status: document.getElementById('a-status').value,
          reason: document.getElementById('a-reason').value,
        },
        label: 'Schedule Appointment',
      });
      App.toast('Appointment scheduled.', 'ok');
      App.views.appointments(el);
    } catch (err) {
      msg.innerHTML = `<div class="callout danger">${App.escapeHtml(err.message)}</div>`;
    }
  });

  el.querySelectorAll('.appt-status-select').forEach((sel) => {
    sel.addEventListener('change', async () => {
      try {
        await App.api(`/api/appointments/${sel.dataset.id}/status`, {
          method: 'PATCH',
          body: { status: sel.value },
          label: `Update Appointment #${sel.dataset.id}`,
        });
        App.toast(`Appointment #${sel.dataset.id} updated to ${sel.value}.`, 'ok');
        App.views.appointments(el);
      } catch (err) {
        App.toast(err.message, 'danger');
        App.views.appointments(el);
      }
    });
  });
};

// ------------------------------------------------------------
// Consultations & Prescriptions View
// ------------------------------------------------------------
App.views.clinical = async (el) => {
  const [appts, consults, rx] = await Promise.all([
    App.api('/api/records/appointments?limit=100', { label: 'Load Appointments' }),
    App.api('/api/records/consultations', { label: 'Load Consultations' }),
    App.api('/api/records/prescriptions', { label: 'Load Prescriptions' }),
  ]);
  const usedApptIds = new Set(consults.rows.map((c) => Number(c.appointment_id)));
  const availableAppts = appts.rows.filter((a) => !usedApptIds.has(Number(a.appointment_id)));

  el.innerHTML = `
    ${renderRoleNoticeIfNeeded()}
    <div class="stack-lg">
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Record Consultation</h2>
              <p class="card-sub">1-to-1 with appointment (UNIQUE appointment_id)</p>
            </div>
          </div>
          <div class="card-body">
            <form id="consult-form" class="form-grid one-col">
              <div class="field">
                <label for="c-appt">Appointment ($1)</label>
                <select id="c-appt" ${availableAppts.length === 0 ? 'disabled' : ''} required>
                  ${availableAppts.length === 0
                    ? `<option value="">All appointments already have consultations</option>`
                    : availableAppts.map((a) => `<option value="${a.appointment_id}">#${a.appointment_id} — ${App.escapeHtml(a.patient_name)} w/ ${App.escapeHtml(a.doctor_name)} (${a.status})</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="c-diag">Diagnosis ($3)</label>
                <input id="c-diag" placeholder="Mild viral pharyngitis" required />
              </div>
              <div class="form-grid">
                <div class="field">
                  <label for="c-fee">Consultation Fee GH₵ ($4)</label>
                  <input id="c-fee" type="number" min="0" step="0.01" value="300.00" required />
                </div>
                <div class="field" style="justify-content:flex-end;">
                  <label class="checkbox-row">
                    <input type="checkbox" id="c-autobill" checked />
                    <span>Also mark Completed &amp; create Unpaid Bill</span>
                  </label>
                </div>
              </div>
              <div class="field">
                <label for="c-notes">Clinical Notes ($2)</label>
                <textarea id="c-notes" placeholder="Vitals stable; advised rest and hydration"></textarea>
              </div>
              <div id="consult-msg"></div>
              <div class="form-actions">
                <button type="submit" class="btn btn-primary" ${availableAppts.length === 0 ? 'disabled' : ''}>Save Consultation</button>
              </div>
            </form>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">Issue Prescription</h2>
              <p class="card-sub">INSERT INTO prescriptions linked to consultation_id</p>
            </div>
          </div>
          <div class="card-body">
            <form id="rx-form" class="form-grid one-col">
              <div class="field">
                <label for="rx-consult">Consultation ($1)</label>
                <select id="rx-consult" required>
                  ${consults.rows.map((c) => `<option value="${c.consultation_id}">#${c.consultation_id} — ${App.escapeHtml(c.patient_name)}: ${App.escapeHtml(c.diagnosis)}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label for="rx-med">Medication Name ($2)</label>
                <input id="rx-med" placeholder="Paracetamol 500mg" required />
              </div>
              <div class="form-grid">
                <div class="field">
                  <label for="rx-dosage">Dosage ($3)</label>
                  <input id="rx-dosage" placeholder="2 tablets every 8 hours" required />
                </div>
                <div class="field">
                  <label for="rx-duration">Duration ($4)</label>
                  <input id="rx-duration" placeholder="5 days" required />
                </div>
              </div>
              <div class="field">
                <label for="rx-inst">Instructions ($5)</label>
                <textarea id="rx-inst" placeholder="Take after meals with water"></textarea>
              </div>
              <div id="rx-msg"></div>
              <div class="form-actions">
                <button type="submit" class="btn btn-primary">Save Prescription</button>
              </div>
            </form>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Consultations (${consults.rows.length})</h2>
        </div>
        <div class="card-body flush">
          ${App.renderDataTable(consults.rows, ['consultation_id', 'appointment_id', 'patient_name', 'doctor_name', 'dept_name', 'diagnosis', 'fee', 'consulted_at'])}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Prescriptions (${rx.rows.length})</h2>
        </div>
        <div class="card-body flush">
          ${App.renderDataTable(rx.rows, ['prescription_id', 'consultation_id', 'patient_name', 'medication_name', 'dosage', 'duration', 'instructions'])}
        </div>
      </div>
    </div>
  `;

  document.getElementById('consult-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = document.getElementById('consult-msg');
    msg.innerHTML = '';
    try {
      await App.api('/api/consultations', {
        method: 'POST',
        body: {
          appointment_id: document.getElementById('c-appt').value,
          notes: document.getElementById('c-notes').value,
          diagnosis: document.getElementById('c-diag').value,
          fee: document.getElementById('c-fee').value,
          auto_bill: document.getElementById('c-autobill').checked,
        },
        label: 'Record Consultation',
      });
      App.toast('Consultation saved.', 'ok');
      App.views.clinical(el);
    } catch (err) {
      msg.innerHTML = `<div class="callout danger">${App.escapeHtml(err.message)}</div>`;
    }
  });

  document.getElementById('rx-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = document.getElementById('rx-msg');
    msg.innerHTML = '';
    try {
      await App.api('/api/prescriptions', {
        method: 'POST',
        body: {
          consultation_id: document.getElementById('rx-consult').value,
          medication_name: document.getElementById('rx-med').value,
          dosage: document.getElementById('rx-dosage').value,
          duration: document.getElementById('rx-duration').value,
          instructions: document.getElementById('rx-inst').value,
        },
        label: 'Create Prescription',
      });
      App.toast('Prescription saved.', 'ok');
      App.views.clinical(el);
    } catch (err) {
      msg.innerHTML = `<div class="callout danger">${App.escapeHtml(err.message)}</div>`;
    }
  });
};

// ------------------------------------------------------------
// Doctors & Departments View
// ------------------------------------------------------------
App.views.staff = async (el) => {
  const [depts, doctors] = await Promise.all([
    App.api('/api/records/departments', { label: 'Load Departments' }),
    App.api('/api/records/doctors', { label: 'Load Doctors' }),
  ]);

  el.innerHTML = `
    ${renderRoleNoticeIfNeeded()}
    <div class="stack-lg">
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Add Department</h2>
          </div>
          <div class="card-body">
            <form id="dept-form" class="form-grid one-col">
              <div class="field">
                <label for="d-name">Department Name ($1)</label>
                <input id="d-name" placeholder="Neurology" required />
              </div>
              <div class="form-grid">
                <div class="field">
                  <label for="d-floor">Floor (0–20) ($2)</label>
                  <input id="d-floor" type="number" min="0" max="20" value="5" required />
                </div>
                <div class="field">
                  <label for="d-phone">Phone ($3)</label>
                  <input id="d-phone" placeholder="+233-30-200-0105" required />
                </div>
              </div>
              <div id="dept-msg"></div>
              <div class="form-actions">
                <button type="submit" class="btn btn-primary">Add Department</button>
              </div>
            </form>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Register Doctor</h2>
          </div>
          <div class="card-body">
            <form id="doc-form" class="form-grid one-col">
              <div class="form-grid">
                <div class="field">
                  <label for="doc-staff">Staff Number ($1)</label>
                  <input id="doc-staff" class="mono-input" placeholder="DOC-004" required />
                </div>
                <div class="field">
                  <label for="doc-dept">Department ($5)</label>
                  <select id="doc-dept" required>
                    ${depts.rows.map((d) => `<option value="${d.dept_id}">${App.escapeHtml(d.dept_name)}</option>`).join('')}
                  </select>
                </div>
              </div>
              <div class="field">
                <label for="doc-name">Full Name ($2)</label>
                <input id="doc-name" placeholder="Dr. Kofi Boateng" required />
              </div>
              <div class="form-grid">
                <div class="field">
                  <label for="doc-spec">Specialization ($3)</label>
                  <input id="doc-spec" placeholder="Gynecology" required />
                </div>
                <div class="field">
                  <label for="doc-email">Email ($4)</label>
                  <input id="doc-email" type="email" placeholder="kboateng@accrahospital.org" required />
                </div>
              </div>
              <div id="doc-msg"></div>
              <div class="form-actions">
                <button type="submit" class="btn btn-primary">Register Doctor</button>
              </div>
            </form>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Doctors (${doctors.rows.length})</h2></div>
        <div class="card-body flush">
          ${App.renderDataTable(doctors.rows, ['doctor_id', 'staff_number', 'full_name', 'specialization', 'dept_name', 'email'])}
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Departments (${depts.rows.length})</h2></div>
        <div class="card-body flush">
          ${App.renderDataTable(depts.rows, ['dept_id', 'dept_name', 'floor_number', 'phone'])}
        </div>
      </div>
    </div>
  `;

  document.getElementById('dept-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = document.getElementById('dept-msg');
    msg.innerHTML = '';
    try {
      await App.api('/api/departments', {
        method: 'POST',
        body: {
          dept_name: document.getElementById('d-name').value,
          floor_number: document.getElementById('d-floor').value,
          phone: document.getElementById('d-phone').value,
        },
        label: 'Add Department',
      });
      App.toast('Department added.', 'ok');
      App.views.staff(el);
    } catch (err) {
      msg.innerHTML = `<div class="callout danger">${App.escapeHtml(err.message)}</div>`;
    }
  });

  document.getElementById('doc-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = document.getElementById('doc-msg');
    msg.innerHTML = '';
    try {
      await App.api('/api/doctors', {
        method: 'POST',
        body: {
          staff_number: document.getElementById('doc-staff').value,
          full_name: document.getElementById('doc-name').value,
          specialization: document.getElementById('doc-spec').value,
          email: document.getElementById('doc-email').value,
          dept_id: document.getElementById('doc-dept').value,
        },
        label: 'Register Doctor',
      });
      App.toast('Doctor registered.', 'ok');
      App.views.staff(el);
    } catch (err) {
      msg.innerHTML = `<div class="callout danger">${App.escapeHtml(err.message)}</div>`;
    }
  });
};
