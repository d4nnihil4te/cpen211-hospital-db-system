const { Pool } = require('pg');
require('dotenv').config();

const connectionString = process.env.DATABASE_URL || null;
const useSsl =
  process.env.PGSSLMODE === 'require' ||
  (Boolean(connectionString) && !/(localhost|127\.0\.0\.1)/i.test(connectionString));

const baseConfig = connectionString
  ? {
      connectionString,
      ssl: useSsl ? { rejectUnauthorized: false } : false,
    }
  : {
      host: process.env.PGHOST || 'localhost',
      port: Number(process.env.PGPORT || 5432),
      database: process.env.PGDATABASE || 'hospital_db',
    };

// Primary pool for schema management, benchmarking, backups, and default app access
const adminPool = new Pool(
  connectionString
    ? { ...baseConfig, max: 15 }
    : {
        ...baseConfig,
        user: process.env.PGUSER || 'hospital_admin',
        password: process.env.PGPASSWORD || 'hospital_pass_2026',
        max: 15,
      }
);

// Separate role pools so Task 5 genuinely enforces PostgreSQL RBAC permissions
const roleCredentials = {
  administrator: {
    user: 'administrator',
    password: process.env.ADMIN_ROLE_PASSWORD || 'ChangeMe_Admin!',
  },
  doctor: {
    user: 'doctor',
    password: process.env.DOCTOR_ROLE_PASSWORD || 'ChangeMe_Doctor!',
  },
  receptionist: {
    user: 'receptionist',
    password: process.env.RECEPTIONIST_ROLE_PASSWORD || 'ChangeMe_Reception!',
  },
};

const rolePools = {};

function getRolePool(roleName) {
  if (!roleName || roleName === 'hospital_admin') return adminPool;
  const creds = roleCredentials[roleName];
  if (!creds) {
    throw new Error(`Unknown PostgreSQL role: ${roleName}`);
  }
  if (!rolePools[roleName]) {
    if (connectionString) {
      const parsed = new URL(connectionString);
      parsed.username = creds.user;
      parsed.password = creds.password;
      rolePools[roleName] = new Pool({
        connectionString: parsed.toString(),
        ssl: useSsl ? { rejectUnauthorized: false } : false,
        max: 5,
      });
    } else {
      rolePools[roleName] = new Pool({
        ...baseConfig,
        user: creds.user,
        password: creds.password,
        max: 5,
      });
    }
  }
  return rolePools[roleName];
}

async function runTimedQuery(pool, text, params = []) {
  const start = process.hrtime.bigint();
  const result = await pool.query(text, params);
  const end = process.hrtime.bigint();
  const durationMs = Number(end - start) / 1e6;
  return {
    rows: result.rows,
    rowCount: result.rowCount ?? result.rows.length,
    fields: result.fields ? result.fields.map((f) => f.name) : [],
    durationMs: Number(durationMs.toFixed(3)),
    sql: text.trim(),
    params,
  };
}

module.exports = {
  adminPool,
  baseConfig,
  connectionString,
  useSsl,
  roleCredentials,
  getRolePool,
  runTimedQuery,
};
