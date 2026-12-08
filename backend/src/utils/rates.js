// backend/src/utils/rates.js
import pool from '../db.js';

// Връща действащите тарифи за подадения месец
export async function getRatesForMonth(month, db = pool) {
  if (
    typeof month !== 'string' ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)
  ) {
    throw new Error('Невалиден месец при извличане на тарифите');
  }

  const result = await db.query(`
    SELECT
      effective_month,
      elevator_fee_rate::float,
      elevator_power_rate::float,
      general_power_rate::float,
      fund_ro_rate::float,
      intercom_rate::float,
      manager_fee_rate::float,
      manager_fee_per_person
    FROM monthly_rates
    WHERE effective_month <= $1
    ORDER BY effective_month DESC
    LIMIT 1
  `, [month]);

  if (result.rows.length === 0) {
    throw new Error(`Няма определени тарифи за месец ${month}`);
  }

  return result.rows[0];
}