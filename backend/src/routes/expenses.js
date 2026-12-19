// backend/src/routes/expenses.js
import express from 'express';
import pool from '../db.js';
import { requireAuth, requireAdmin } from '../jwt.js';
import { isValidAmount } from '../utils/validation.js';

const router = express.Router();
async function isMonthInvalid(month) {
  const result = await pool.query(
    'SELECT value FROM block_params WHERE name = $1',
    ['start_month']
  );

  const startMonth = result.rows[0]?.value;

  if (!startMonth || month < startMonth) {
    return true;
  }

  const now = new Date();
  now.setMonth(now.getMonth() + 3, 1);

  const maxMonth =
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  return month > maxMonth;
}
function validateCategory(category, description, cashBox) {
  const allowedCategories = [
    'elevator_maintenance',
    'elevator_power',
    'general_power',
    'manager_fee',
    'intercom',
    'other'
  ];

  if (!allowedCategories.includes(category)) {
    return 'Невалидна категория';
  }

  if (cashBox === 'K2' && category !== 'other') {
    return 'За каса К2 е допустима само категория Друго';
  }

  if (
    category === 'other' &&
    (typeof description !== 'string' || !description.trim())
  ) {
    return 'Въведете описание на разхода';
  }

  return null;
}

// GET /api/expenses – списък с разходи (само админ)
// Филтри: ?month=2025-01  ?type=cleaning  ?cash_box=K1
router.get('/', requireAuth, requireAdmin, async (req, res) => {
  const { month, type, cash_box } = req.query;

  try {
    const conditions = [];
    const values = [];
    let paramIndex = 1;

    if (month) {
      if (!/^\d{4}-\d{2}$/.test(month)) {
        return res.status(400).json({ error: 'Невалиден формат за месец. Трябва да е YYYY-MM' });
      }
      conditions.push(`to_char(date, 'YYYY-MM') = $${paramIndex}`);
      values.push(month);
      paramIndex++;
    }

    if (type) {
      const allowedTypes = ['cleaning', 'elevator', 'water', 'door', 'intercom', 'electricity', 'other'];
      if (!allowedTypes.includes(type)) {
        return res.status(400).json({ error: `Невалиден type. Позволени: ${allowedTypes.join(', ')}` });
      }
      conditions.push(`type = $${paramIndex}`);
      values.push(type);
      paramIndex++;
    }

    if (cash_box) {
      if (!['K1', 'K2'].includes(cash_box)) {
        return res.status(400).json({ error: 'Невалидна каса. Позволени: K1, K2' });
      }
      conditions.push(`cash_box = $${paramIndex}`);
      values.push(cash_box);
      paramIndex++;
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(`
      SELECT id, date, amount, type, description, cash_box, category, created_at
      FROM expenses
      ${whereClause}
      ORDER BY date DESC
    `, values);

    res.json(result.rows);
  } catch (error) {
    console.error('Грешка при зареждане на разходи:', error);
    res.status(500).json({ error: 'Сървърна грешка' });
  }
});

// POST /api/expenses – създава нов разход (само админ)
router.post('/', requireAuth, requireAdmin, async (req, res) => {
  const { date, amount, type, description, cash_box, category } = req.body;

  if (!date || !amount || !type) {
    return res.status(400).json({ error: 'Липсват задължителни полета: date, amount, type' });
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'Невалиден формат за дата. Трябва да е YYYY-MM-DD' });
  }

  const parsedDate = new Date(date);
  if (
    isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date
  ) {
    return res.status(400).json({ error: 'Невалидна дата' });
  }

  const amountNum = Number(amount);
  if (!isValidAmount(amount, 99999.99) || amountNum <= 0) {
    return res.status(400).json({
      error: 'Въведете сума от 0.01 до 99999.99 € с до два десетични знака.'
    });
  }

  const allowedTypes = ['cleaning', 'elevator', 'water', 'door', 'intercom', 'electricity', 'other'];
  if (!allowedTypes.includes(type)) {
    return res.status(400).json({ error: `Невалиден type. Позволени: ${allowedTypes.join(', ')}` });
  }

  // Валидация на cash_box (по подразбиране K1)
  const finalCashBox = cash_box || 'K1';
  if (!['K1', 'K2'].includes(finalCashBox)) {
    return res.status(400).json({ error: 'Невалидна каса. Позволени: K1, K2' });
  }
  const validationError = validateCategory(
    category,
    description,
    finalCashBox
  );

  if (validationError) {
    return res.status(400).json({ error: validationError });
  }
  try {
    if (await isMonthInvalid(date.slice(0, 7))) {
      return res.status(400).json({
        error: 'Датата е извън допустимия период'
      });
    }
    const result = await pool.query(`
      INSERT INTO expenses (date, amount, type, description, cash_box, category)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, date, amount, type, description, cash_box, category, created_at
    `, [date, amountNum, type, description || null, finalCashBox, category || null]);

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Грешка при създаване на разход:', error);
    res.status(500).json({ error: 'Сървърна грешка' });
  }
});

// PUT /api/expenses/:id – обновява разход (само админ)
router.put('/:id', requireAuth, requireAdmin, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) {
    return res.status(400).json({ error: 'Невалиден id' });
  }

  const { date, amount, type, description, cash_box, category } = req.body;

  if (date === undefined && amount === undefined && type === undefined && description === undefined && cash_box === undefined && category === undefined) {
    return res.status(400).json({ error: 'Поне едно поле трябва да е подадено' });
  }

  if (date !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'Невалиден формат за дата. Трябва да е YYYY-MM-DD' });
    }
    const parsedDate = new Date(date);
    if (
      isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date
    ) {
      return res.status(400).json({ error: 'Невалидна дата' });
    }
  }

  let amountNum;
  if (amount !== undefined) {
    amountNum = Number(amount);
    if (!isValidAmount(amount, 99999.99) || amountNum <= 0) {
      return res.status(400).json({
        error: 'Въведете сума от 0.01 до 99999.99 € с до два десетични знака.'
      });
    }
  }

  if (type !== undefined) {
    const allowedTypes = ['cleaning', 'elevator', 'water', 'door', 'intercom', 'electricity', 'other'];
    if (!allowedTypes.includes(type)) {
      return res.status(400).json({ error: `Невалиден type. Позволени: ${allowedTypes.join(', ')}` });
    }
  }

  if (cash_box !== undefined && !['K1', 'K2'].includes(cash_box)) {
    return res.status(400).json({ error: 'Невалидна каса. Позволени: K1, K2' });
  }

  try {
    if (date !== undefined && await isMonthInvalid(date.slice(0, 7))) {
      return res.status(400).json({
        error: 'Датата е извън допустимия период'
      });
    }
    const exists = await pool.query(
      'SELECT id, category, description, cash_box FROM expenses WHERE id = $1',
      [id]
    );
    if (!exists.rows[0]) {
      return res.status(404).json({ error: 'Такъв разход не е намерен' });
    }
    const current = exists.rows[0];

    const validationError = validateCategory(
      category !== undefined ? category : current.category,
      description !== undefined ? description : current.description,
      cash_box !== undefined ? cash_box : current.cash_box
    );

    if (validationError) {
      return res.status(400).json({ error: validationError });
    }
    const updates = [];
    const values = [];
    let paramIndex = 1;

    if (date !== undefined) { updates.push(`date = $${paramIndex}`); values.push(date); paramIndex++; }
    if (amount !== undefined) { updates.push(`amount = $${paramIndex}`); values.push(amountNum); paramIndex++; }
    if (type !== undefined) { updates.push(`type = $${paramIndex}`); values.push(type); paramIndex++; }
    if (description !== undefined) { updates.push(`description = $${paramIndex}`); values.push(description || null); paramIndex++; }
    if (cash_box !== undefined) { updates.push(`cash_box = $${paramIndex}`); values.push(cash_box); paramIndex++; }
    if (category !== undefined) { updates.push(`category = $${paramIndex}`); values.push(category || null); paramIndex++; }

    values.push(id);

    const result = await pool.query(`
      UPDATE expenses
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex}
      RETURNING id, date, amount, type, description, cash_box, category, created_at
    `, values);

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Грешка при обновяване на разход:', error);
    res.status(500).json({ error: 'Сървърна грешка' });
  }
});

// DELETE /api/expenses/:id – изтрива разход (само админ)
router.delete('/:id', requireAuth, requireAdmin, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) {
    return res.status(400).json({ error: 'Невалиден id' });
  }

  try {
    const result = await pool.query(
      'DELETE FROM expenses WHERE id = $1 RETURNING id, date, amount, type',
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Такъв разход не е намерен. Нищо не е изтрито!' });
    }

    res.json({ message: 'Разходът е изтрит', deleted: result.rows[0] });
  } catch (error) {
    console.error('Грешка при изтриване на разхода:', error);
    res.status(500).json({ error: 'Сървърна грешка' });
  }
});

export default router;