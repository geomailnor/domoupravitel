// backend/src/routes/charges.js
import express from 'express';
import pool from '../db.js';
import { requireAuth, requireAdmin } from '../jwt.js';
import { getRatesForMonth } from '../utils/rates.js';
import { calculateCharges, round2 } from '../utils/calculateCharges.js';
import { isValidAmount, isValidResidentsCount } from '../utils/validation.js';

const router = express.Router();

// GET /api/charges?month=YYYY-MM
router.get('/', requireAuth, requireAdmin, async (req, res) => {
  const { month } = req.query;

  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return res.status(400).json({
      error: 'Невалиден месец. Формат: YYYY-MM'
    });
  }

  let client;

  try {
    client = await pool.connect();

    // Проверка дали месецът е преди start_month
    const startRes = await client.query(
      'SELECT value FROM block_params WHERE name = $1',
      ['start_month']
    );

    const startMonth = startRes.rows[0]?.value;

    if (startMonth && month < startMonth) {
      return res.json([]);
    }

    // Определяме текущия месец според часовата зона в България
    const currentMonth = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Sofia',
      year: 'numeric',
      month: '2-digit'
    }).format(new Date());

    const [year, monthNumber] = currentMonth.split('-').map(Number);

    const maxDate = new Date(Date.UTC(year, monthNumber - 1 + 3, 1));
    const maxMonthStr = maxDate.toISOString().slice(0, 7);

    if (month > maxMonthStr) {
      return res.json([]);
    }

    // Стартираме транзакцията
    await client.query('BEGIN');

    // Заключваме таблиците в същия ред като POST /api/rates
    await client.query(`
      LOCK TABLE monthly_rates
      IN SHARE MODE
    `);

    await client.query(`
      LOCK TABLE monthly_charges
      IN SHARE ROW EXCLUSIVE MODE
    `);

    // Проверяваме дали вече има записи за месеца
    const checkRes = await client.query(
      'SELECT COUNT(*) FROM monthly_charges WHERE month = $1',
      [month]
    );

    if (parseInt(checkRes.rows[0].count) === 0) {

      // Вземаме тарифите в рамките на същата транзакция
      const rates = await getRatesForMonth(month, client);

      // Вземаме последния съществуващ предходен месец
      const prevMonthRes = await client.query(
        'SELECT MAX(month) AS prev_month FROM monthly_charges WHERE month < $1',
        [month]
      );

      const prevMonth = prevMonthRes.rows[0]?.prev_month;

      const apsRes = await client.query(
        'SELECT * FROM apartments ORDER BY number'
      );

      const prevChargesMap = {};

      if (prevMonth) {
        const prevChargesRes = await client.query(
          'SELECT ap_id, residents_count FROM monthly_charges WHERE month = $1',
          [prevMonth]
        );

        prevChargesRes.rows.forEach(row => {
          prevChargesMap[row.ap_id] = {
            residents: row.residents_count
          };
        });
      }
      // Генерираме задълженията последователно
      // в рамките на една транзакция
      for (const ap of apsRes.rows) {

        let residentsCount = ap.residents;

        if (prevMonth && prevChargesMap[ap.id]) {
          residentsCount = prevChargesMap[ap.id].residents;
        }

        const elevatorPayers = ap.default_pays_elevator
          ? residentsCount
          : 0;

        const calc = calculateCharges(
          ap,
          rates,
          residentsCount,
          elevatorPayers
        );

        await client.query(`
          INSERT INTO monthly_charges (
            ap_id, month, residents_count,
            elevator_fee, elevator_power, general_power,
            fund_ro, intercom, manager_fee, total_amount, status
          ) VALUES (
            $1, $2, $3, $4, $5, $6,
            $7, $8, $9, $10, 'unpaid'
          )
        `, [
          ap.id,
          month,
          residentsCount,
          calc.elevator_fee,
          calc.elevator_power,
          calc.general_power,
          calc.fund_ro,
          calc.intercom,
          calc.manager_fee,
          calc.total_amount
        ]);
      }
    }

    // Връщаме данните за месеца
    const result = await client.query(`
      SELECT
        m.id AS charge_id, m.ap_id, m.month, m.residents_count,
        m.elevator_fee::float,
        m.elevator_power::float,
        m.general_power::float,
        m.fund_ro::float,
        m.intercom::float,
        m.manager_fee::float,
        m.total_amount::float,
        m.status, m.paid_at,
        a.number AS ap_number,
        a.floor, a.owner_name, a.phone, a.notes
      FROM monthly_charges m
      JOIN apartments a ON m.ap_id = a.id
      WHERE m.month = $1
      ORDER BY a.number
    `, [month]);

    // Потвърждаваме транзакцията
    await client.query('COMMIT');

    res.json(result.rows);

  } catch (error) {

    if (client) {
      await client.query('ROLLBACK').catch(rollbackError => {
        console.error('Грешка при ROLLBACK:', rollbackError);
      });
    }

    console.error('Грешка при зареждане на такси:', error);

    res.status(500).json({
      error: 'Вътрешна грешка при зареждане на таксите'
    });

  } finally {
    if (client) {
      client.release();
    }
  }
});

// PUT /api/charges/:id (Инлайн редакция)
router.put('/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { residents_count, owner_name, status, elevator_fee, elevator_power, fund_ro, intercom, manager_fee, general_power } = req.body;
  let client;
  let transactionFinished = false;

  try {
    client = await pool.connect();

    await client.query('BEGIN');

    // Заключваме таблиците в същия ред като GET и POST /api/rates
    await client.query(`
      LOCK TABLE monthly_rates
      IN SHARE MODE
    `);

    await client.query(`
      LOCK TABLE monthly_charges
      IN SHARE ROW EXCLUSIVE MODE
    `);

    // 2. Вземаме данните за апартамента и текущия запис
    const chargeRes = await client.query(`
      SELECT m.*, a.default_pays_elevator, a.floor
      FROM monthly_charges m
      JOIN apartments a ON m.ap_id = a.id
      WHERE m.id = $1
    `, [id]);

    if (chargeRes.rows.length === 0) {
      return res.status(404).json({ error: 'Записът не е намерен' });
    }
    const charge = chargeRes.rows[0];
    // Проверка на подадените полета
    const allowedFields = [
      'residents_count',
      'owner_name',
      'status',
      'elevator_fee',
      'elevator_power',
      'general_power',
      'fund_ro',
      'intercom',
      'manager_fee'
    ];

    const bodyKeys = Object.keys(req.body);

    if (bodyKeys.length === 0) {
      return res.status(400).json({
        error: 'Нищо не сте попълнили!'
      });
    }

    if (bodyKeys.some(field => !allowedFields.includes(field))) {
      return res.status(400).json({
        error: 'Подадено е недопустимо поле!'
      });
    }

    // Името на собственика се редактира отделно
    if (owner_name !== undefined && bodyKeys.length !== 1) {
      return res.status(400).json({
        error: 'Името на собственика трябва да се променя отделно!'
      });
    }
    // Защита на платените задължения от редактиране
    const protectedFields = [
      'residents_count',
      'elevator_fee',
      'elevator_power',
      'general_power',
      'fund_ro',
      'intercom',
      'manager_fee',
      'total_amount'
    ];

    const hasProtectedChanges = protectedFields.some(
      field => Object.prototype.hasOwnProperty.call(req.body, field)
    );

    if (charge.status === 'paid' && hasProtectedChanges) {
      return res.status(409).json({
        error: 'Не може да редактирате платено задължение!'
      });
    }
    // Статусът трябва да се променя чрез самостоятелна заявка
    if (status !== undefined && Object.keys(req.body).length !== 1) {
      return res.status(400).json({
        error: 'Статусът трябва да се променя отделно!'
      });
    }
    // Промяна само на статуса, без преизчисляване на таксите
    if (status !== undefined && Object.keys(req.body).length === 1) {
      if (!['paid', 'unpaid'].includes(status)) {
        return res.status(400).json({
          error: 'Невалиден статус на задължението'
        });
      }

      // Ако статусът е същият, запазваме и датата на плащане
      if (status === charge.status) {
        await client.query('COMMIT');
        transactionFinished = true;

        return res.json(charge);
      }

      const paidAt = status === 'paid' ? new Date() : null;

      const statusRes = await client.query(`
    UPDATE monthly_charges
    SET status = $1, paid_at = $2
    WHERE id = $3
    RETURNING *
  `, [status, paidAt, id]);

      await client.query('COMMIT');
      transactionFinished = true;

      return res.json(statusRes.rows[0]);
    }
    // Промяна само на името на собственика
    if (owner_name !== undefined && Object.keys(req.body).length === 1) {
      await client.query(
        'UPDATE apartments SET owner_name = $1 WHERE id = $2',
        [owner_name, charge.ap_id]
      );

      await client.query('COMMIT');
      transactionFinished = true;

      return res.json({
        ...charge,
        owner_name
      });
    }

    // Валидация на броя живущи
    if (
      residents_count !== undefined &&
      !isValidResidentsCount(residents_count)
    ) {
      return res.status(400).json({
        error: 'Броят на живущите трябва да бъде цяло неотрицателно число!'
      });
    }

    // Валидация на подадените суми
    const amountFields = [
      'elevator_fee',
      'elevator_power',
      'general_power',
      'fund_ro',
      'intercom',
      'manager_fee'
    ];

    for (const field of amountFields) {
      if (
        req.body[field] !== undefined &&
        !isValidAmount(req.body[field])
      ) {
        return res.status(400).json({
          error: 'Невалидна сума! Въведете неотрицателно число с до два десетични знака.'
        });
      }
    }
    // Вземаме тарифите, валидни за редактирания месец
    const rates = await getRatesForMonth(charge.month, client);

    // 3. Определяме броя живущи за избрания месец
    const finalResidents = residents_count !== undefined
      ? parseInt(residents_count)
      : charge.residents_count;

    // 4. Изчисляваме стандартната стойност на общия ток
    const calculatedGeneralPower = finalResidents === 0
      ? 0
      : round2(finalResidents * rates.general_power_rate);

    // ⭐ Взимаме старите стойности и ги правим на числа
    let finalElevatorFee = (elevator_fee !== undefined)
      ? parseFloat(elevator_fee)
      : parseFloat(charge.elevator_fee || 0);

    let finalElevatorPower = (elevator_power !== undefined)
      ? parseFloat(elevator_power)
      : parseFloat(charge.elevator_power || 0);

    // Ако са подадени директно fund_ro, intercom или manager_fee, ги използваме
    let finalFundRo = (fund_ro !== undefined) ? parseFloat(fund_ro) : parseFloat(charge.fund_ro || 0);
    let finalIntercom = (intercom !== undefined) ? parseFloat(intercom) : parseFloat(charge.intercom || 0);
    let finalManagerFee = (manager_fee !== undefined) ? parseFloat(manager_fee) : parseFloat(charge.manager_fee || 0);

    // НОВО:    Ако месецът е преди май 2026, не пипаме general_power и fund_ro, освен ако не са подадени изрично
    let finalGeneralPower;
    if (charge.month < '2026-05') {
      // За стари месеци взимаме стойността от базата, освен ако не е подадена изрично
      finalGeneralPower = (general_power !== undefined) ? parseFloat(general_power) : parseFloat(charge.general_power || 0);
      // Същото важи и за fund_ro (ако не е подаден, взимаме стария)
      if (fund_ro === undefined) {
        finalFundRo = parseFloat(charge.fund_ro || 0);
      }
    } else {
      // Преизчисляваме общия ток само при промяна на броя живущи
      if (general_power !== undefined) {
        finalGeneralPower = parseFloat(general_power);
      } else if (residents_count !== undefined) {
        finalGeneralPower = calculatedGeneralPower;
      } else {
        finalGeneralPower = parseFloat(charge.general_power || 0);
      }
    }
    // ⭐ Преизчисляваме total_amount, като се уверяваме, че всичко е число
    const finalTotalAmount = Math.round(
      (finalElevatorFee + finalElevatorPower + finalGeneralPower + finalFundRo + finalIntercom + finalManagerFee) * 100
    ) / 100;

    // Последна проверка на изчислените суми преди запис
    const finalAmounts = [
      finalElevatorFee,
      finalElevatorPower,
      finalGeneralPower,
      finalFundRo,
      finalIntercom,
      finalManagerFee,
      finalTotalAmount
    ];

    if (finalAmounts.some(amount =>
      !Number.isFinite(amount) ||
      amount < 0 ||
      amount > 99999999.99
    )) {
      return res.status(400).json({
        error: 'Установена е невалидна стойност в начисленията!'
      });
    }
    // 5. Обновяваме записа
    const updateRes = await client.query(`
  UPDATE monthly_charges SET
    residents_count = $1,
    elevator_fee = $2,
    elevator_power = $3,
    general_power = $4,
    fund_ro = $5,
    intercom = $6,
    manager_fee = $7,
    total_amount = $8
  WHERE id = $9 AND status = 'unpaid'
  RETURNING *
  `, [
      finalResidents,
      finalElevatorFee, finalElevatorPower, finalGeneralPower,
      finalFundRo, finalIntercom, finalManagerFee, finalTotalAmount,
      id
    ]);
    // Проверяваме дали задължението все още позволява редакция
    if (updateRes.rowCount === 0) {
      return res.status(409).json({
        error: 'Задължението вече не може да бъде редактирано!'
      });
    }

    // Определяме текущия месец според часовата зона в България
    const currentMonth = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Sofia',
      year: 'numeric',
      month: '2-digit'
    }).format(new Date());

    // Обновяваме основния брой живущи само за текущия месец
    if (residents_count !== undefined && charge.month === currentMonth) {
      await client.query(
        'UPDATE apartments SET residents = $1 WHERE id = $2',
        [finalResidents, charge.ap_id]
      );
    }
    // Ако е подадено ново име, обновяваме и apartments таблицата
    if (owner_name !== undefined) {
      await client.query('UPDATE apartments SET owner_name = $1 WHERE id = $2', [owner_name, charge.ap_id]);
    }

    await client.query('COMMIT');
    transactionFinished = true;

    res.json(updateRes.rows[0]);
  } catch (error) {

    console.error('Грешка при обновяване на такса:', error);

    res.status(500).json({
      error: 'Вътрешна грешка при обновяване'
    });

  } finally {

    if (client) {

      try {
        if (!transactionFinished) {
          await client.query('ROLLBACK');
        }
      } catch (rollbackError) {
        console.error('Грешка при ROLLBACK:', rollbackError);
        client.release(rollbackError);
        client = null;
      } finally {
        if (client) {
          client.release();
        }
      }

    }

  }
});
// GET /api/charges/history/me – история за текущия логнат живущ
router.get('/history/me', requireAuth, async (req, res) => {
  try {
    // Вземаме номера на апартамента от токена (user.number)
    const apNumber = req.user.number;
    if (!apNumber) {
      return res.status(400).json({ error: 'Липсва номер на апартамент' });
    }

    // Намираме ID-то на апартамента
    const aptRes = await pool.query('SELECT id FROM apartments WHERE number = $1', [apNumber]);
    if (aptRes.rows.length === 0) {
      return res.status(404).json({ error: 'Апартаментът не е намерен' });
    }
    const apId = aptRes.rows[0].id;

    // Вземаме месечните такси
    const monthlyRes = await pool.query(`
      SELECT 
        id, month, residents_count,
        elevator_fee::float, elevator_power::float, general_power::float,
        fund_ro::float, intercom::float, manager_fee::float, total_amount::float,
        status, paid_at
      FROM monthly_charges
      WHERE ap_id = $1
      ORDER BY month DESC
    `, [apId]);

    // Вземаме other разходите
    const otherRes = await pool.query(`
      SELECT id, month, amount::float, type, description, status
      FROM payments
      WHERE ap_id = $1 AND type = 'other'
      ORDER BY month DESC
    `, [apId]);

    res.json({
      monthly: monthlyRes.rows,
      other: otherRes.rows,
    });
  } catch (error) {
    console.error('Грешка при зареждане на историята:', error);
    res.status(500).json({ error: 'Вътрешна грешка' });
  }
});
// GET /api/charges/history/:ap_id – история на таксите и другите разходи
router.get('/history/:ap_id', requireAuth, requireAdmin, async (req, res) => {
  const { ap_id } = req.params;

  try {
    // 1. Вземаме месечните такси
    const monthlyRes = await pool.query(`
      SELECT 
        id, month, residents_count,
        elevator_fee::float, elevator_power::float, general_power::float,
        fund_ro::float, intercom::float, manager_fee::float, total_amount::float,
        status, paid_at
      FROM monthly_charges
      WHERE ap_id = $1
      ORDER BY month DESC
    `, [ap_id]);

    // 2. Вземаме other разходите от старата таблица payments
    const otherRes = await pool.query(`
      SELECT id, month, amount::float, type, description, status
      FROM payments
      WHERE ap_id = $1 AND type = 'other'
      ORDER BY month DESC
    `, [ap_id]);

    res.json({
      monthly: monthlyRes.rows,
      other: otherRes.rows,
    });
  } catch (error) {
    console.error('Грешка при зареждане на историята:', error);
    res.status(500).json({ error: 'Вътрешна грешка при зареждане на историята' });
  }
});
// POST /api/charges/bulk-mark-paid – маркира много такси като платени
router.post('/bulk-mark-paid', requireAuth, requireAdmin, async (req, res) => {
  const { apartment_numbers, month } = req.body;

  if (!Array.isArray(apartment_numbers) || apartment_numbers.length === 0 || !month) {
    return res.status(400).json({
      error: 'Изберете поне един апартамент и месец!'
    });
  }

  try {
    // Вземаме ID-тата на апартаментите по номерата
    const placeholders = apartment_numbers.map((_, i) => `$${i + 1}`).join(',');
    const apsRes = await pool.query(
      `SELECT id FROM apartments WHERE number IN (${placeholders})`,
      apartment_numbers
    );
    const apIds = apsRes.rows.map(r => r.id);

    if (apIds.length === 0) {
      return res.status(404).json({ error: 'Няма намерени апартаменти' });
    }

    // Обновяваме статуса на всички такси за тези апартаменти за дадения месец
    const updatePlaceholders = apIds.map((_, i) => `$${i + 2}`).join(',');
    const result = await pool.query(
      `UPDATE monthly_charges 
       SET status = 'paid', paid_at = NOW()
       WHERE month = $1 AND ap_id IN (${updatePlaceholders}) AND status = 'unpaid'`,
      [month, ...apIds]
    );

    res.json({
      message: `Маркирани ${result.rowCount} такси като платени.`,
      updated: result.rowCount
    });
  } catch (error) {
    console.error('Грешка при масово маркиране:', error);
    res.status(500).json({ error: 'Вътрешна грешка' });
  }
});
export default router;