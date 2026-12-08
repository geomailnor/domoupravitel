// backend/src/utils/recalculateCharges.js

import { calculateCharges } from './calculateCharges.js';
import { getRatesForMonth } from './rates.js';

// Преизчислява неплатените задължения
// само за засегнатия тарифен период
export async function recalculateUnpaidCharges(client, startMonth) {

  // 1. Вземаме действащите тарифи
  const rates = await getRatesForMonth(startMonth, client);

  // 2. Намираме следващата тарифна промяна
  const nextRateRes = await client.query(`
    SELECT effective_month
    FROM monthly_rates
    WHERE effective_month > $1
    ORDER BY effective_month
    LIMIT 1
  `, [startMonth]);

  const nextMonth = nextRateRes.rows[0]?.effective_month ?? null;

  // 3. Извличаме само засегнатите неплатени задължения
  const unpaidRes = await client.query(`
    SELECT
      m.id,
      m.residents_count,
      a.floor,
      a.default_pays_elevator
    FROM monthly_charges m
    JOIN apartments a ON m.ap_id = a.id
    WHERE m.month >= $1
      AND ($2::text IS NULL OR m.month < $2)
      AND m.status = 'unpaid'
    ORDER BY m.month, m.ap_id
    FOR UPDATE OF m
  `, [startMonth, nextMonth]);

  let updatedCount = 0;

  // 4. Преизчисляваме задълженията
  for (const charge of unpaidRes.rows) {

    const elevatorPayers = charge.default_pays_elevator
      ? charge.residents_count
      : 0;

    const calc = calculateCharges(
      charge,
      rates,
      charge.residents_count,
      elevatorPayers
    );

    const updateRes = await client.query(`
      UPDATE monthly_charges SET
        elevator_fee = $1,
        elevator_power = $2,
        general_power = $3,
        fund_ro = $4,
        intercom = $5,
        manager_fee = $6,
        total_amount = $7
      WHERE id = $8 AND status = 'unpaid'
    `, [
      calc.elevator_fee,
      calc.elevator_power,
      calc.general_power,
      calc.fund_ro,
      calc.intercom,
      calc.manager_fee,
      calc.total_amount,
      charge.id
    ]);

    updatedCount += updateRes.rowCount;
  }

  // 5. Връщаме резултата от операцията
  return {
    startMonth,
    nextMonth,
    updatedCount
  };
}