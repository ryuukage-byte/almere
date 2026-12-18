/**
 * Utility script to promote an existing user email to Admin in Neon PostgreSQL.
 * Usage: node scripts/set_admin.js emailkamu@gmail.com
 */
require('dotenv').config();
const db = require('../db/index.js');

async function main() {
  const email = (process.argv[2] || '').trim().toLowerCase();
  if (!email) {
    console.error('Usage: node scripts/set_admin.js <email>');
    process.exit(1);
  }
  await db.initDatabase();
  const res = await db.query(
    "UPDATE users SET role = 'admin', updated_at = NOW() WHERE LOWER(email) = $1 RETURNING id, email, name, role",
    [email]
  );
  if (!res.rows.length) {
    console.error(`Email ${email} belum terdaftar. Daftar dulu di website, lalu jalankan script ini lagi.`);
    process.exit(1);
  }
  console.log('✅ Berhasil menjadikan Admin:', res.rows[0]);
  process.exit(0);
}

main().catch(err => {
  console.error('❌ Error:', err.message);
  process.exit(1);
});
