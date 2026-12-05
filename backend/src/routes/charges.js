// backend/src/routes/charges.js
import express from 'express';
import pool from '../db.js';
import { requireAuth, requireAdmin } from '../jwt.js';

const router = express.Router();

// Помощна функция за закръгляне до 2 знака
const round2 = (num) => Math.round(num * 100) / 100;

// Помощна функция за изчисляване на сумите за един апартамент
function calculateCharges(ap, rates, residentsCount, elevatorPayersCount) {
  // Ако е свободен (0 живущи), асансьорният ток и общият ток са 0.
  if (residentsCount === 0) {
    const elevatorFee = (ap.floor >= 3) ? rates.elevator_fee_rate : 0;
    return {
      elevator_fee: elevatorFee,
      elevator_power: 0,
      general_power: 0,
      fund_ro: rates.fund_ro_rate,
      intercom: rates.intercom_rate,
      manager_fee: rates.manager_fee_rate,
      total_amount: round2(elevatorFee + rates.fund_ro_rate + rates.intercom_rate + rates.manager_fee_rate)
    };
  }

  // Изчисляване за апартаменти с живущи
  const elevator_fee = round2(elevatorPayersCount * rates.elevator_fee_rate);
  const elevator_power = round2(elevatorPayersCount * rates.elevator_power_rate);
  const general_power = round2(residentsCount * rates.general_power_rate);
  const fund_ro = rates.fund_ro_rate;
  const intercom = rates.intercom_rate;
  const manager_fee = rates.manager_fee_rate;

  return {
    elevator_fee,
    elevator_power,
    general_power,
    fund_ro,
    intercom,
    manager_fee,
    total_amount: round2(elevator_fee + elevator_power + general_power + fund_ro + intercom + manager_fee)
  };
}

// GET /api/charges?month=YYYY-MM
router.get('/', requireAuth, requireAdmin, async (req, res) => {
  const { month } = req.query;

  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    return res.status(400).json({ error: 'Невалиден месец. Формат: YYYY-MM' });
  }
  // Проверка дали месецът е преди start_month
  const startRes = await pool.query('SELECT value FROM block_params WHERE name = $1', ['start_month']);
  const startMonth = startRes.rows[0]?.value;

  if (startMonth && month < startMonth) {
    return res.json([]); // Връщаме празен масив, без да генерираме
  }

  // НОВО: Проверка дали месецът е повече от 3 месеца напред
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  let maxYear = currentYear;
  let maxMonth = currentMonth + 3;
  if (maxMonth > 12) {
    maxMonth -= 12;
    maxYear += 1;
  }
  const maxMonthStr = `${maxYear}-${String(maxMonth).padStart(2, '0')}`;

  if (month > maxMonthStr) {
    return res.json([]); // Не генерираме такси за твърде далечно бъдеще
  }

  try {
    // 1. Вземаме текущите настройки (цени)
    const paramsRes = await pool.query('SELECT name, value FROM block_params WHERE name LIKE \'%_rate\'');
    const rates = {};
    paramsRes.rows.forEach(row => {
      rates[row.name] = parseFloat(row.value);
    });

    // Ако някои липсват, слагаме default (за сигурност)
    const defaultRates = {
      elevator_fee_rate: 1.10, elevator_power_rate: 0.85, general_power_rate: 0.65,
      fund_ro_rate: 3.00, intercom_rate: 1.00, manager_fee_rate: 3.00
    };
    Object.assign(rates, { ...defaultRates, ...rates });
    // 2. Проверяваме дали има записи за този месец
    const checkRes = await pool.query('SELECT COUNT(*) FROM monthly_charges WHERE month = $1', [month]);

    if (parseInt(checkRes.rows[0].count) === 0) {
      // Ако няма, генерираме за всички апартаменти
      // Вземаме последния съществуващ месец (преди текущия)
      const prevMonthRes = await pool.query(
        'SELECT MAX(month) as prev_month FROM monthly_charges WHERE month < $1',
        [month]
      );
      const prevMonth = prevMonthRes.rows[0]?.prev_month;

      const apsRes = await pool.query('SELECT * FROM apartments ORDER BY number');

      let prevChargesMap = {};
      if (prevMonth) {
        const prevChargesRes = await pool.query(
          'SELECT ap_id, residents_count, elevator_payers_count FROM monthly_charges WHERE month = $1',
          [prevMonth]
        );
        prevChargesRes.rows.forEach(row => {
          prevChargesMap[row.ap_id] = {
            residents: row.residents_count,
            elevatorPayers: row.elevator_payers_count
          };
        });
      }

      const insertPromises = apsRes.rows.map(ap => {
        let residentsCount = ap.residents;
        let elevatorPayers = ap.residents;

        // Ако има предишен месец, взимаме неговите стойности
        if (prevMonth && prevChargesMap[ap.id]) {
          residentsCount = prevChargesMap[ap.id].residents;
          elevatorPayers = prevChargesMap[ap.id].elevatorPayers;
        } else {
          // Ако няма предишен месец (първи месец), взимаме от apartments
          if (ap.is_vacant) elevatorPayers = 0;
        }

        if (ap.floor <= 2 && !ap.default_pays_elevator) {
          elevatorPayers = 0;
        }

        const calc = calculateCharges(ap, rates, residentsCount, elevatorPayers);

        return pool.query(`
          INSERT INTO monthly_charges (
            ap_id, month, residents_count, elevator_payers_count,
            elevator_fee, elevator_power, general_power,
            fund_ro, intercom, manager_fee, total_amount, status
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'unpaid')
        `, [
          ap.id, month, residentsCount, elevatorPayers,
          calc.elevator_fee, calc.elevator_power, calc.general_power,
          calc.fund_ro, calc.intercom, calc.manager_fee, calc.total_amount
        ]);
      });

      await Promise.all(insertPromises);
    }

    // 3. Връщаме данните за месеца (свързани с апартаментите)
    const result = await pool.query(`
      SELECT 
        m.id as charge_id, m.ap_id, m.month, m.residents_count, m.elevator_payers_count,
        m.elevator_fee::float, m.elevator_power::float, m.general_power::float,
        m.fund_ro::float, m.intercom::float, m.manager_fee::float, m.total_amount::float, 
        m.status, m.paid_at,
        a.number as ap_number, a.floor, a.owner_name, a.is_vacant, a.phone, a.notes
      FROM monthly_charges m
      JOIN apartments a ON m.ap_id = a.id
      WHERE m.month = $1
      ORDER BY a.number
    `, [month]);

    res.json(result.rows);
  } catch (error) {
    console.error('Грешка при зареждане на такси:', error);
    res.status(500).json({ error: 'Вътрешна грешка при зареждане на таксите' });
  }
});

// PUT /api/charges/:id (Инлайн редакция)
router.put('/:id', requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { residents_count, elevator_payers_count, is_vacant, owner_name, status, elevator_fee, elevator_power, fund_ro, intercom, manager_fee, general_power } = req.body;

  try {
    // 1. Вземаме текущите цени
    const paramsRes = await pool.query('SELECT name, value FROM block_params WHERE name LIKE \'%_rate\'');
    const rates = {};
    paramsRes.rows.forEach(row => {
      rates[row.name] = parseFloat(row.value);
    });

    const defaultRates = {
      elevator_fee_rate: 1.10, elevator_power_rate: 0.85, general_power_rate: 0.65,
      fund_ro_rate: 3.00, intercom_rate: 1.00, manager_fee_rate: 3.00
    };
    Object.assign(rates, { ...defaultRates, ...rates });

    // 2. Вземаме данните за апартамента и текущия запис
    const chargeRes = await pool.query(`
      SELECT m.*, a.is_vacant as ap_is_vacant, a.default_pays_elevator, a.floor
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
      'elevator_payers_count',
      'is_vacant',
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
      'elevator_payers_count',
      'is_vacant',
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
        return res.json(charge);
      }

      const paidAt = status === 'paid' ? new Date() : null;

      const statusRes = await pool.query(`
    UPDATE monthly_charges
    SET status = $1, paid_at = $2
    WHERE id = $3
    RETURNING *
  `, [status, paidAt, id]);

      return res.json(statusRes.rows[0]);
    }
    // Промяна само на името на собственика
    if (owner_name !== undefined && Object.keys(req.body).length === 1) {
      await pool.query(
        'UPDATE apartments SET owner_name = $1 WHERE id = $2',
        [owner_name, charge.ap_id]
      );

      return res.json({
        ...charge,
        owner_name
      });
    }
    // 3. Определяме новите стойности
    const newResidents = residents_count !== undefined ? parseInt(residents_count) : charge.residents_count;

    // Ако потребителят е променил живущите, но не е пипал плащащите асансьор,
    // автоматично изравняваме плащащите с новия брой живущи.
    let newElevatorPayers = charge.elevator_payers_count;
    if (elevator_payers_count !== undefined) {
      newElevatorPayers = parseInt(elevator_payers_count);
    } else if (residents_count !== undefined) {
      newElevatorPayers = newResidents;
    }

    // Ако е маркиран като свободен, принудително нулираме живущите
    const isVacant = is_vacant !== undefined ? is_vacant : charge.ap_is_vacant;
    const finalResidents = isVacant ? 0 : newResidents;
    let finalElevatorPayers = isVacant ? 0 : newElevatorPayers;
    if (finalResidents === 0) {
      finalElevatorPayers = 0;
    }

    // 4. Преизчисляваме сумите
    const fakeAp = { is_vacant: isVacant, floor: charge.floor };
    const calc = calculateCharges(fakeAp, rates, finalResidents, finalElevatorPayers);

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
        finalGeneralPower = calc.general_power;
      } else {
        finalGeneralPower = parseFloat(charge.general_power || 0);
      }
    }
    // ⭐ Преизчисляваме total_amount, като се уверяваме, че всичко е число
    const finalTotalAmount = Math.round(
      (finalElevatorFee + finalElevatorPower + finalGeneralPower + finalFundRo + finalIntercom + finalManagerFee) * 100
    ) / 100;


    // 5. Обновяваме записа
    const updateRes = await pool.query(`
      UPDATE monthly_charges SET
        residents_count = $1,
        elevator_payers_count = $2,
        elevator_fee = $3,
        elevator_power = $4,
        general_power = $5,
        fund_ro = $6,
        intercom = $7,
        manager_fee = $8,
        total_amount = $9
      WHERE id = $10 AND status = 'unpaid'
      RETURNING *
    `, [
      finalResidents, finalElevatorPayers,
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
    // Ако сме променили is_vacant на ниво апартамент (може да не е нужно, но за сигурност)
    if (is_vacant !== undefined) {
      await pool.query('UPDATE apartments SET is_vacant = $1 WHERE id = $2', [isVacant, charge.ap_id]);
    }
    // Определяме текущия месец според часовата зона в България
    const currentMonth = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Sofia',
      year: 'numeric',
      month: '2-digit'
    }).format(new Date());

    // Обновяваме основния брой живущи само за текущия месец
    if (residents_count !== undefined && charge.month === currentMonth) {
      await pool.query(
        'UPDATE apartments SET residents = $1 WHERE id = $2',
        [finalResidents, charge.ap_id]
      );
    }
    // Ако е подадено ново име, обновяваме и apartments таблицата
    if (owner_name !== undefined) {
      await pool.query('UPDATE apartments SET owner_name = $1 WHERE id = $2', [owner_name, charge.ap_id]);
    }

    res.json(updateRes.rows[0]);
  } catch (error) {
    console.error('Грешка при обновяване на такса:', error);
    res.status(500).json({ error: 'Вътрешна грешка при обновяване' });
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
        id, month, residents_count, elevator_payers_count,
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
        id, month, residents_count, elevator_payers_count,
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
// POST /api/charges/recalculate-unpaid – преизчислява неплатените такси за подадения и следващите месеци
router.post('/recalculate-unpaid', requireAuth, requireAdmin, async (req, res) => {
  const { rates, month } = req.body;

  if (!rates || !month) {
    return res.status(400).json({ error: 'Липсват rates или month' });
  }

  try {
    const unpaidRes = await pool.query(`
      SELECT m.id, m.ap_id, m.residents_count, m.elevator_payers_count, a.is_vacant
      FROM monthly_charges m
      JOIN apartments a ON m.ap_id = a.id
      WHERE m.month >= $1 AND m.status = 'unpaid'
    `, [month]);

    // Преизчисляваме всяка неплатена такса
    for (const charge of unpaidRes.rows) {
      let elevatorPayers = charge.elevator_payers_count;
      if (charge.is_vacant) elevatorPayers = 0;

      const elevator_fee = Math.round(elevatorPayers * rates.elevator_fee_rate * 100) / 100;
      const elevator_power = Math.round(elevatorPayers * rates.elevator_power_rate * 100) / 100;
      const general_power = Math.round(charge.residents_count * rates.general_power_rate * 100) / 100;
      const fund_ro = rates.fund_ro_rate;
      const intercom = rates.intercom_rate;
      const manager_fee = rates.manager_fee_rate;
      const total_amount = Math.round((elevator_fee + elevator_power + general_power + fund_ro + intercom + manager_fee) * 100) / 100;

      await pool.query(`
        UPDATE monthly_charges SET
          elevator_fee = $1, elevator_power = $2, general_power = $3,
          fund_ro = $4, intercom = $5, manager_fee = $6, total_amount = $7
        WHERE id = $8 AND status = 'unpaid'
      `, [elevator_fee, elevator_power, general_power, fund_ro, intercom, manager_fee, total_amount, charge.id]);
    }

    res.json({ message: `Преизчислени ${unpaidRes.rowCount} неплатени такси.` });
  } catch (error) {
    console.error('Грешка при преизчисляване:', error);
    res.status(500).json({ error: 'Грешка при преизчисляване' });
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