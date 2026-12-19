// backend/src/database.js
import pool from './db.js';

async function createTables() {
  try {
    // 1. block_params
    await pool.query(`
      CREATE TABLE IF NOT EXISTS block_params (
        name  VARCHAR(50) PRIMARY KEY,
        value VARCHAR(100) NOT NULL
      );
    `);

    // 2. apartments (с новите колони)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS apartments (
        id                    SERIAL PRIMARY KEY,
        number                INTEGER UNIQUE NOT NULL,
        floor                 INTEGER NOT NULL,
        residents             INTEGER DEFAULT 1,
        is_vacant             BOOLEAN DEFAULT FALSE,
        default_pays_elevator BOOLEAN DEFAULT TRUE,
        owner_name            VARCHAR(100),
        phone                 VARCHAR(20),
        email                 VARCHAR(100),
        notes                 VARCHAR(300),
        password              VARCHAR(50) NOT NULL,
        password_changed_at   TIMESTAMPTZ,
        must_change_password  BOOLEAN DEFAULT TRUE,
        created_at            TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 3. monthly_charges
    await pool.query(`
      CREATE TABLE IF NOT EXISTS monthly_charges (
        id                    SERIAL PRIMARY KEY,
        ap_id                 INTEGER NOT NULL REFERENCES apartments(id) ON DELETE CASCADE,
        month                 CHAR(7) NOT NULL,
        residents_count       INTEGER NOT NULL DEFAULT 1,
        elevator_payers_count INTEGER NOT NULL DEFAULT 0,
        elevator_fee          NUMERIC(10,2) NOT NULL DEFAULT 0.00,
        elevator_power        NUMERIC(10,2) NOT NULL DEFAULT 0.00,
        general_power         NUMERIC(10,2) NOT NULL DEFAULT 0.00,
        fund_ro               NUMERIC(10,2) NOT NULL DEFAULT 0.00,
        intercom              NUMERIC(10,2) NOT NULL DEFAULT 0.00,
        manager_fee           NUMERIC(10,2) NOT NULL DEFAULT 0.00,
        total_amount          NUMERIC(10,2) NOT NULL DEFAULT 0.00,
        status                VARCHAR(15) NOT NULL DEFAULT 'unpaid'
                      CONSTRAINT monthly_charges_status_check
                      CHECK (status IN ('unpaid', 'partial', 'paid')),
        paid_at               TIMESTAMPTZ,
        created_at            TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(ap_id, month)
      );
    `);

    // 4. expenses (С НОВИТЕ КОЛОНИ)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS expenses (
        id            SERIAL PRIMARY KEY,
        date          DATE NOT NULL,
        amount        NUMERIC(10,2) NOT NULL,
        type          VARCHAR(30) NOT NULL,
        description   VARCHAR(300),
        cash_box      VARCHAR(5) DEFAULT 'K1',  -- НОВО
        category      VARCHAR(30),              -- НОВО
        created_at    TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 5. payments (за other разходи)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS payments (
        id            SERIAL PRIMARY KEY,
        ap_id         INTEGER NOT NULL REFERENCES apartments(id) ON DELETE CASCADE,
        month         CHAR(7) NOT NULL,
        amount        NUMERIC(10,2) NOT NULL,
        type          VARCHAR(30) NOT NULL,
        description   VARCHAR(300),
        status        VARCHAR(15) NOT NULL DEFAULT 'unpaid',
        confirmed_at  TIMESTAMPTZ,
        created_at    TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 6. admins
    await pool.query(`
      CREATE TABLE IF NOT EXISTS admins (
        id            SERIAL PRIMARY KEY,
        username      VARCHAR(50) UNIQUE NOT NULL,
        password      VARCHAR(50) NOT NULL,
        apartment_id  INTEGER REFERENCES apartments(id),
        security_question  VARCHAR(200),
        security_answer    VARCHAR(200),
        created_at    TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 7. manual_incomes (НОВА ТАБЛИЦА)
    await pool.query(`
  CREATE TABLE IF NOT EXISTS manual_incomes (
    id SERIAL PRIMARY KEY,
    month CHAR(7) NOT NULL,
    date DATE,
    amount NUMERIC(10,2) NOT NULL,
    category VARCHAR(30) NOT NULL,
    description VARCHAR(300),
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
  );
`);
    // 8. monthly_rates (история на тарифите)
    await pool.query(`
  CREATE TABLE IF NOT EXISTS monthly_rates (
    id                   SERIAL PRIMARY KEY,
    effective_month      CHAR(7) UNIQUE NOT NULL
                         CHECK (effective_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    elevator_fee_rate    NUMERIC(10,2) NOT NULL CHECK (elevator_fee_rate >= 0),
    elevator_power_rate  NUMERIC(10,2) NOT NULL CHECK (elevator_power_rate >= 0),
    general_power_rate   NUMERIC(10,2) NOT NULL CHECK (general_power_rate >= 0),
    fund_ro_rate         NUMERIC(10,2) NOT NULL CHECK (fund_ro_rate >= 0),
    intercom_rate        NUMERIC(10,2) NOT NULL CHECK (intercom_rate >= 0),
    manager_fee_rate     NUMERIC(10,2) NOT NULL CHECK (manager_fee_rate >= 0),
    manager_fee_per_person BOOLEAN NOT NULL DEFAULT FALSE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);
    // 9. partial_payments (частични месечни плащания)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS partial_payments (
        id        SERIAL PRIMARY KEY,
        charge_id INTEGER NOT NULL
                  REFERENCES monthly_charges(id) ON DELETE CASCADE,
        fee_type  VARCHAR(30) NOT NULL
                  CHECK (fee_type IN (
                    'elevator_fee',
                    'elevator_power',
                    'general_power',
                    'fund_ro',
                    'intercom',
                    'manager_fee'
                  )),
        amount    NUMERIC(10,2) NOT NULL
                  CHECK (amount > 0 AND amount <= 99999999.99),
        paid_at   TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (charge_id, fee_type)
      );
    `);
    // 10. messages (съобщения от домоуправителя)
    await pool.query(`
  CREATE TABLE IF NOT EXISTS messages (
    id          SERIAL PRIMARY KEY,
    title       VARCHAR(150) NOT NULL,
    body        TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);

    // 11. message_recipients (получатели на съобщения)
    await pool.query(`
  CREATE TABLE IF NOT EXISTS message_recipients (
    message_id  INTEGER NOT NULL
                REFERENCES messages(id) ON DELETE CASCADE,
    ap_id       INTEGER NOT NULL
                REFERENCES apartments(id) ON DELETE CASCADE,
    read_at     TIMESTAMPTZ,
    PRIMARY KEY (message_id, ap_id)
  );
`);
    // Индекси
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_payments_apartment ON payments(ap_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_payments_month ON payments(month);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(date);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_monthly_charges_month ON monthly_charges(month);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_monthly_charges_ap ON monthly_charges(ap_id);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_manual_incomes_month ON manual_incomes(month);`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_message_recipients_ap ON message_recipients(ap_id);`);
    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_unique 
        ON payments (ap_id, month, type)
        WHERE type != 'other';
    `);

    // Начални стойности (цени и салда)
    await pool.query(`
      INSERT INTO block_params (name, value) VALUES 
      ('elevator_fee_rate', '1.10'),
      ('elevator_power_rate', '0.85'),
      ('general_power_rate', '0.65'),
      ('fund_ro_rate', '3.00'),
      ('intercom_rate', '1.00'),
      ('manager_fee_rate', '3.00'),
      ('opening_balance_k1', '350.00'),
      ('opening_balance_k2', '0.00')
      ON CONFLICT (name) DO NOTHING;
    `);

    if (process.env.NODE_ENV !== 'production') {
      console.log('✅ Всички таблици и индекси са налични');
    }
  } catch (error) {
    console.error('❌ Грешка при създаване на таблиците:', error.message);
    throw error;
  }
}

export default createTables;