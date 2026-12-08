// backend/src/routes/rates.js

import express from 'express';
import pool from '../db.js';
import { requireAuth, requireAdmin } from '../jwt.js';
import { recalculateUnpaidCharges } from '../utils/recalculateCharges.js';

const router = express.Router();
// Полета на тарифите
const rateFields = [
  'elevator_fee_rate',
  'elevator_power_rate',
  'general_power_rate',
  'fund_ro_rate',
  'intercom_rate',
  'manager_fee_rate'
];

// Връща следващия допустим месец
function getAllowedMonths() {
  const currentMonth = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit'
  }).format(new Date());

  const [year, month] = currentMonth.split('-').map(Number);

  return [1].map(offset => {
    const date = new Date(Date.UTC(year, month - 1 + offset, 1));

    return date.toISOString().slice(0, 7);
  });
}

// Проверка на числовите стойности на тарифите
function isValidRate(value) {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 99999999.99 &&
    Math.abs(value * 100 - Math.round(value * 100)) < 0.000001
  );
}
// Проверка дали два комплекта тарифи са еднакви
function areRatesEqual(first, second) {
  if (!first || !second) {
    return false;
  }

  return (
    rateFields.every(field =>
      Number(first[field]) === Number(second[field])
    ) &&
    first.manager_fee_per_person === second.manager_fee_per_person
  );
}
// GET /api/rates – история на тарифите
// Достъпно само за администратор
router.get('/', requireAuth, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        id,
        effective_month,
        elevator_fee_rate::float,
        elevator_power_rate::float,
        general_power_rate::float,
        fund_ro_rate::float,
        intercom_rate::float,
        manager_fee_rate::float,
        manager_fee_per_person,
        created_at,
        updated_at
      FROM monthly_rates
      ORDER BY effective_month DESC
    `);

    res.json(result.rows);

  } catch (error) {
    console.error('Грешка при извличане на историята на тарифите:', error);

    res.status(500).json({
      error: 'Грешка при извличане на историята на тарифите'
    });
  }
});
// POST /api/rates – записване или коригиране на бъдещи тарифи
router.post('/', requireAuth, requireAdmin, async (req, res) => {

  const { effective_month } = req.body;

  // 1. Проверка на началния месец
  if (!getAllowedMonths().includes(effective_month)) {
    return res.status(400).json({
      error: 'Новите тарифи могат да влизат в сила само от следващия месец!'
    });
  }

  // 2. Проверка на тарифите
  for (const field of rateFields) {
    if (!isValidRate(req.body[field])) {
      return res.status(400).json({
        error: `Невалидна стойност за тарифата: ${field}`
      });
    }
  }

  // Проверка за недопустими полета
  const allowedFields = ['effective_month', ...rateFields];

  if (Object.keys(req.body).some(
    field => !allowedFields.includes(field)
  )) {
    return res.status(400).json({
      error: 'Подадено е недопустимо поле!'
    });
  }

  let client;

  try {
    client = await pool.connect();

    // 3. Стартираме транзакцията
    await client.query('BEGIN');

    // Предотвратяваме едновременни тарифни промени
    await client.query(`
      LOCK TABLE monthly_rates
      IN SHARE ROW EXCLUSIVE MODE
    `);

    await client.query(`
      LOCK TABLE monthly_charges
      IN SHARE ROW EXCLUSIVE MODE
    `);

    // Повторна проверка след получаване на заключването
    if (!getAllowedMonths().includes(effective_month)) {
      await client.query('ROLLBACK');

      return res.status(400).json({
        error: 'Избраният начален месец вече не е допустим!'
      });
    }
    // Вземаме тарифите, действащи преди предстоящия период
    const currentResult = await client.query(`
  SELECT *
  FROM monthly_rates
  WHERE effective_month < $1
  ORDER BY effective_month DESC
  LIMIT 1
`, [effective_month]);

    const currentRates = currentResult.rows[0];

    if (!currentRates) {
      throw new Error('Липсват действащи тарифи!');
    }

    // Проверяваме дали вече има предстоящ тарифен период
    const scheduledResult = await client.query(`
  SELECT *
  FROM monthly_rates
  WHERE effective_month = $1
`, [effective_month]);

    const scheduledRates = scheduledResult.rows[0];

    // Комплектът от тарифи, подаден от администратора
    const requestedRates = {
      ...req.body,
      manager_fee_per_person: false
    };

    // Сравняваме новите тарифи с действащите
    if (areRatesEqual(requestedRates, currentRates)) {

      // Ако няма предстоящ период, няма какво да променяме
      if (!scheduledRates) {
        await client.query('COMMIT');

        return res.json({
          message: 'Няма промяна в тарифите.',
          action: 'unchanged',
          rates: currentRates,
          updatedCount: 0
        });
      }

      // Отменяме предстоящия тарифен период
      await client.query(`
    DELETE FROM monthly_rates
    WHERE effective_month = $1
  `, [effective_month]);

      // Възстановяваме начисленията само ако тарифите са били различни
      const recalculated = areRatesEqual(scheduledRates, currentRates)
        ? { updatedCount: 0 }
        : await recalculateUnpaidCharges(client, effective_month);

      await client.query('COMMIT');

      return res.json({
        message: 'Предстоящата промяна на тарифите е отменена успешно!',
        action: 'cancelled',
        rates: currentRates,
        ...recalculated
      });
    }

    // Ако предстоящите тарифи вече са записани със същите стойности
    if (areRatesEqual(requestedRates, scheduledRates)) {
      await client.query('COMMIT');

      return res.json({
        message: 'Няма промяна в тарифите.',
        action: 'unchanged',
        rates: scheduledRates,
        updatedCount: 0
      });
    }
    // 4. Записваме или обновяваме тарифния период
    const result = await client.query(`
      INSERT INTO monthly_rates (
        effective_month,
        elevator_fee_rate,
        elevator_power_rate,
        general_power_rate,
        fund_ro_rate,
        intercom_rate,
        manager_fee_rate,
        manager_fee_per_person
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, false)

      ON CONFLICT (effective_month)
      DO UPDATE SET
        elevator_fee_rate = EXCLUDED.elevator_fee_rate,
        elevator_power_rate = EXCLUDED.elevator_power_rate,
        general_power_rate = EXCLUDED.general_power_rate,
        fund_ro_rate = EXCLUDED.fund_ro_rate,
        intercom_rate = EXCLUDED.intercom_rate,
        manager_fee_rate = EXCLUDED.manager_fee_rate,
        manager_fee_per_person = false,
        updated_at = CURRENT_TIMESTAMP

      RETURNING *
    `, [
      effective_month,
      req.body.elevator_fee_rate,
      req.body.elevator_power_rate,
      req.body.general_power_rate,
      req.body.fund_ro_rate,
      req.body.intercom_rate,
      req.body.manager_fee_rate
    ]);

    // 5. Преизчисляваме засегнатите неплатени задължения
    const recalculated = await recalculateUnpaidCharges(
      client,
      effective_month
    );

    // 6. Потвърждаваме цялата операция
    await client.query('COMMIT');

    res.json({
      message: 'Тарифите са запазени успешно!',
      action: scheduledRates ? 'updated' : 'created',
      rates: result.rows[0],
      ...recalculated
    });

  } catch (error) {

    if (client) {
      await client.query('ROLLBACK').catch(rollbackError => {
        console.error('Грешка при ROLLBACK:', rollbackError);
      });
    }

    console.error('Грешка при записване на тарифи:', error);

    res.status(500).json({
      error: 'Грешка при записване на тарифите и преизчисляване на задълженията!'
    });

  } finally {
    if (client) {
      client.release();
    }
  }
});
export default router;