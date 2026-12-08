// backend/src/db.js
import pg from 'pg';

// ⚠️ ВАЖНО: Казваме на pg да връща DATE (OID 1082) като низ,
// за да не преобразува през часова зона и да не губи ден
pg.types.setTypeParser(1082, (val) => val);

const { Pool } = pg;
/*
Изваждаме Pool от pg пакета. Pool е набор от връзки към 
базата – вместо да отваряме нова връзка при всяка заявка 
(бавно), pool-ът държи няколко готови връзки и ги преизползва.
*/

const databaseUrl = new URL(process.env.DATABASE_URL);

const isLocalDatabase = ['localhost', '127.0.0.1']
  .includes(databaseUrl.hostname);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isLocalDatabase ? false : { rejectUnauthorized: false }
});

// Лог при създаване на нова връзка в пула
pool.on('connect', () => {
  if (process.env.NODE_ENV !== 'production') {
    console.log(
      isLocalDatabase
        ? '✅ Свързан към ЛОКАЛНАТА тестова база'
        : '✅ Свързан към ОТДАЛЕЧЕНА база'
    );
  }
});
// Лог при грешка
pool.on('error', (err) => {
  console.error('❌ Грешка в базата:', err.message);
});

export default pool;