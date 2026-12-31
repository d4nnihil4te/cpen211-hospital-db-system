const fs = require('fs');
const path = require('path');
const { adminPool } = require('./db');

async function init() {
  const schemaSql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  const securitySql = fs.readFileSync(path.join(__dirname, '..', 'db', 'security_full.sql'), 'utf8');
  await adminPool.query(schemaSql);
  try {
    await adminPool.query(securitySql);
    console.log('Database initialized with schema.sql seed data and Task 5 RBAC roles.');
  } catch (err) {
    console.warn('Database initialized with schema.sql seed data (skipped role creation):', err.message);
  }
  await adminPool.end();
}

init().catch((err) => {
  console.error('Failed to initialize database:', err);
  process.exit(1);
});
