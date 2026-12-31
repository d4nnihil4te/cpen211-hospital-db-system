// ER Diagram (SVG matching the exact 8 PostgreSQL tables) & raw SQL script viewer

App.views.schema = async (el) => {
  const scripts = [
    { name: 'schema.sql', label: 'Task 1 · Schema & Seed' },
    { name: 'queries.sql', label: 'Task 2 · 10 Queries' },
    { name: 'indexing.sql', label: 'Task 3 · Indexing' },
    { name: 'transaction.sql', label: 'Task 4 · Transaction' },
    { name: 'security.sql', label: 'Task 5 · Security' },
  ];

  const tables = [
    { name: 'departments', x: 20, y: 30, w: 190, cols: ['PK dept_id INT', 'UQ dept_name VARCHAR', '   floor_number INT', '   phone VARCHAR'] },
    { name: 'doctors', x: 260, y: 30, w: 205, cols: ['PK doctor_id INT', 'UQ staff_number VARCHAR', '   full_name VARCHAR', '   specialization VARCHAR', 'UQ email VARCHAR', 'FK dept_id → departments'] },
    { name: 'patients', x: 20, y: 240, w: 205, cols: ['PK patient_id INT', 'UQ hospital_number VARCHAR', '   full_name VARCHAR', '   dob DATE', '   gender VARCHAR', '   phone VARCHAR', 'UQ email VARCHAR'] },
    { name: 'appointments', x: 270, y: 230, w: 205, cols: ['PK appointment_id INT', 'FK patient_id → patients', 'FK doctor_id → doctors', 'FK dept_id → departments', '   scheduled_at TIMESTAMP', '   status VARCHAR', '   reason TEXT'] },
    { name: 'consultations', x: 530, y: 120, w: 215, cols: ['PK consultation_id INT', 'FK,UQ appointment_id → appts', '   notes TEXT', '   diagnosis TEXT', '   fee NUMERIC(10,2)', '   consulted_at TIMESTAMP'] },
    { name: 'prescriptions', x: 800, y: 30, w: 205, cols: ['PK prescription_id INT', 'FK consultation_id → consults', '   medication_name VARCHAR', '   dosage VARCHAR', '   duration VARCHAR', '   instructions TEXT'] },
    { name: 'bills', x: 530, y: 315, w: 215, cols: ['PK bill_id INT', 'FK patient_id → patients', 'FK,UQ consultation_id → consult', '   total_amount NUMERIC', '   amount_paid NUMERIC', '   balance_due NUMERIC', '   status VARCHAR'] },
    { name: 'payments', x: 800, y: 315, w: 205, cols: ['PK payment_id INT', 'FK bill_id → bills', '   amount_paid NUMERIC', '   method VARCHAR', 'UQ reference_code VARCHAR', '   paid_at TIMESTAMP'] },
  ];

  const rowH = 20;
  const headH = 28;
  const tableRect = (t) => ({ ...t, h: headH + t.cols.length * rowH + 8 });

  const svgTables = tables
    .map((raw) => {
      const t = tableRect(raw);
      return `
        <g transform="translate(${t.x}, ${t.y})">
          <rect width="${t.w}" height="${t.h}" rx="7" fill="#ffffff" stroke="#c9d2c8" stroke-width="1.2" />
          <path d="M0 7 Q0 0 7 0 H${t.w - 7} Q${t.w} 0 ${t.w} 7 V${headH} H0 Z" fill="#0f5654" />
          <text x="10" y="18" fill="#ffffff" font-family="Plus Jakarta Sans, sans-serif" font-size="12" font-weight="700">${t.name}</text>
          ${t.cols
            .map((c, i) => {
              const isPk = c.startsWith('PK');
              const isFk = c.startsWith('FK');
              const color = isPk ? '#0f5654' : isFk ? '#1f5484' : '#3d4c4e';
              return `<text x="9" y="${headH + 16 + i * rowH}" fill="${color}" font-family="JetBrains Mono, monospace" font-size="10.2" font-weight="${isPk || isFk ? '600' : '400'}">${App.escapeHtml(c)}</text>`;
            })
            .join('')}
        </g>
      `;
    })
    .join('');

  const links = [
    // departments -> doctors (1:N)
    'M 210 75 L 260 75',
    // departments -> appointments (1:N)
    'M 115 148 L 115 210 L 340 210 L 340 230',
    // doctors -> appointments (1:N)
    'M 365 186 L 365 230',
    // patients -> appointments (1:N)
    'M 225 305 L 270 305',
    // appointments -> consultations (1:1)
    'M 475 270 L 505 270 L 505 185 L 530 185',
    // consultations -> prescriptions (1:N)
    'M 745 160 L 775 160 L 775 95 L 800 95',
    // consultations -> bills (1:1)
    'M 638 276 L 638 315',
    // patients -> bills (1:N)
    'M 122 416 L 122 448 L 530 448 L 530 405',
    // bills -> payments (1:N)
    'M 745 385 L 800 385',
  ];

  el.innerHTML = `
    <div class="stack-lg">
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Entity-Relationship Diagram (3NF Normalized)</h2>
            <p class="card-sub">All 8 PostgreSQL tables with primary keys (PK), foreign keys (FK), unique constraints (UQ), and CHECK validations</p>
          </div>
        </div>
        <div class="card-body">
          <div class="er-canvas">
            <svg viewBox="0 0 1030 495" width="100%" style="min-width:780px;display:block;" role="img" aria-label="Hospital Database ER Diagram">
              <g fill="none" stroke="#8ea09d" stroke-width="1.6">
                ${links.map((d) => `<path d="${d}" />`).join('')}
              </g>
              ${svgTables}
            </svg>
          </div>
          <div class="callout info" style="margin-top:12px;">
            <strong>Normalization (3NF):</strong> Every table has an atomic single-column surrogate identity PK (<code>GENERATED ALWAYS AS IDENTITY</code>), zero repeating groups (1NF), no partial dependencies (2NF), and no transitive dependencies (3NF) — e.g. department floor/phone live solely in <code>departments</code>, doctor profiles in <code>doctors</code>, and consultation diagnoses/fees in <code>consultations</code>.
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">PostgreSQL Source Scripts</h2>
            <p class="card-sub">Stored verbatim in <code>db/</code> and executed by this application</p>
          </div>
        </div>
        <div class="tabs" id="script-tabs">
          ${scripts
            .map(
              (s, i) => `<button class="tab-btn ${i === 0 ? 'active' : ''}" data-script="${s.name}">${App.escapeHtml(s.label)}</button>`
            )
            .join('')}
        </div>
        <div class="card-body">
          <pre class="sql-block" id="script-viewer" style="max-height:460px;overflow:auto;">Loading…</pre>
        </div>
      </div>
    </div>
  `;

  async function loadScript(name) {
    const pre = document.getElementById('script-viewer');
    pre.textContent = 'Loading…';
    const data = await fetch(`/api/scripts/${name}`).then((r) => r.json());
    pre.textContent = data.content || data.error;
  }

  el.querySelectorAll('#script-tabs .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      el.querySelectorAll('#script-tabs .tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      loadScript(btn.dataset.script);
    });
  });

  loadScript('schema.sql');
};
