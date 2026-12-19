// backend/src/routes/settings.js
import express from 'express';
import pool from '../db.js';
import { requireAuth, requireAdmin } from '../jwt.js';
import { getRatesForMonth } from '../utils/rates.js';
import { isValidAmount } from '../utils/validation.js';

const router = express.Router();

// GET /api/settings – връща настройките на блока
// Достъпно за всички логнати (админ и жилец)
router.get('/', requireAuth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT name, value
      FROM block_params
      WHERE RIGHT(name, 5) <> '_rate'
    `);

    const settings = {};

    for (const row of result.rows) {
      if (row.name === 'start_month') {
        settings[row.name] = row.value;
      } else {
        settings[row.name] = parseFloat(row.value);
      }
    }

    // Определяме текущия месец според часовата зона в България
    const currentMonth = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Sofia',
      year: 'numeric',
      month: '2-digit'
    }).format(new Date());

    // Ако е подаден месец, използваме неговите тарифи
    const month = req.query.month ?? currentMonth;

    // Проверка на формата на месеца
    if (
      typeof month !== 'string' ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)
    ) {
      return res.status(400).json({
        error: 'Невалиден формат на месеца'
      });
    }

    // Вземаме тарифите за избрания месец
    const rates = await getRatesForMonth(month);

    res.json({
      ...settings,
      ...rates
    });

  } catch (error) {
    console.error('Грешка при взимане на настройки:', error);
    res.status(500).json({ error: 'Сървърна грешка' });
  }
});
// PUT /api/settings – обновяване на началните салда (само за админ)
router.put('/', requireAuth, requireAdmin, async (req, res) => {
  try {
    const keys = Object.keys(req.body);

    const allowedFields = [
      'opening_balance',
      'opening_balance_k1',
      'opening_balance_k2'
    ];

    // Разрешаваме редактиране само на едно начално салдо
    if (keys.length !== 1 || !allowedFields.includes(keys[0])) {
      return res.status(400).json({
        error: 'Разрешена е промяна само на началното салдо!'
      });
    }

    const field = keys[0];
    const value = req.body[field];
    if (!isValidAmount(value, 99999.99)) {
      return res.status(400).json({
        error: 'Началното салдо трябва да бъде от 0 до 99999.99 €.'
      });
    }

    await pool.query(
      `INSERT INTO block_params (name, value) VALUES ($1, $2)
       ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`,
      [field, String(value)]
    );

    res.json({ message: 'Началното салдо е запазено' });

  } catch (error) {
    console.error('Грешка при запис на настройки:', error);
    res.status(500).json({
      error: 'Сървърна грешка при запис на настройки'
    });
  }
});
export default router;