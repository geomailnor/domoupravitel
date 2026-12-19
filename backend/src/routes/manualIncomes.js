// backend/src/routes/manualIncomes.js
import express from 'express';
import pool from '../db.js';
import { requireAuth, requireAdmin } from '../jwt.js';
import { isValidAmount } from '../utils/validation.js';

const router = express.Router();

// Помощна функция за проверка на месеца (същата като в payments.js)
// Помощна функция за проверка на месеца
async function isMonthInvalid(month) {
  // 1. Взимаме start_month от базата
  const res = await pool.query("SELECT value FROM block_params WHERE name = 'start_month'");
  const startMonth = res.rows[0]?.value;
  if (!startMonth) {
    throw new Error('Липсва стартов месец в настройките');
  }

  // 2. Забраняваме месеци преди стартовия
  if (month < startMonth) {
    return 'Не може да се добавят приходи за месец преди стартовия месец на системата.';
  }

  // 3. Забраняваме месеци повече от 3 месеца напред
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
    return 'Не може да се добавят приходи за повече от 3 месеца напред.';
  }

  return null;
}

// GET /api/manual-incomes – списък с ръчни приходи (само админ)
// Филтри: ?month=YYYY-MM  ?category=rent|other
router.get('/', requireAuth, requireAdmin, async (req, res) => {
  const { month, category } = req.query;

  try {
    const conditions = [];
    const values = [];
    let paramIndex = 1;

    if (month) {
      if (!/^\d{4}-\d{2}$/.test(month)) {
        return res.status(400).json({ error: 'Невалиден формат за месец. Трябва да е YYYY-MM' });
      }
      conditions.push(`month = $${paramIndex}`);
      values.push(month);
      paramIndex++;
    }

    if (category) {
      const allowed = ['rent', 'other'];
      if (!allowed.includes(category)) {
        return res.status(400).json({ error: `Невалидна категория. Позволени: ${allowed.join(', ')}` });
      }
      conditions.push(`category = $${paramIndex}`);
      values.push(category);
      paramIndex++;
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(`
      SELECT id, month, date, amount, category, description, created_at
      FROM manual_incomes
      ${whereClause}
      ORDER BY month DESC, date DESC NULLS LAST, created_at DESC
    `, values);

    res.json(result.rows);
  } catch (error) {
    console.error('Грешка при зареждане на ръчни приходи:', error);
    res.status(500).json({ error: 'Сървърна грешка' });
  }
});

// POST /api/manual-incomes – създава нов ръчен приход (само админ)
router.post('/', requireAuth, requireAdmin, async (req, res) => {
  const { date, amount, category, description } = req.body;

  if (!date || amount == null || !category) {
    return res.status(400).json({
      error: 'Липсват задължителни полета: дата, сума, категория'
    });
  }

  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ error: 'Невалиден формат на датата' });
  }

  const parsedDate = new Date(date);

  if (
    isNaN(parsedDate.getTime()) ||
    parsedDate.toISOString().slice(0, 10) !== date
  ) {
    return res.status(400).json({ error: 'Невалидна дата' });
  }

  const month = date.slice(0, 7);

  const amountNum = Number(amount);
  if (!isValidAmount(amount, 99999.99) || amountNum <= 0) {
    return res.status(400).json({
      error: 'Въведете сума от 0.01 до 99999.99 € с до два десетични знака.'
    });
  }

  const allowedCategories = ['rent', 'other'];
  if (!allowedCategories.includes(category)) {
    return res.status(400).json({ error: `Невалидна категория. Позволени: ${allowedCategories.join(', ')}` });
  }

  if (
    category === 'other' &&
    (typeof description !== 'string' || !description.trim())
  ) {
    return res.status(400).json({
      error: 'Въведете описание на прихода'
    });
  }

  try {
    // НОВО: Проверка за минал месец или твърде далечно бъдеще
    const monthError = await isMonthInvalid(month);
    if (monthError) {
      return res.status(400).json({ error: monthError });
    }
    const result = await pool.query(`
      INSERT INTO manual_incomes (month, date, amount, category, description)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING id, month, date, amount, category, description, created_at
`, [month, date, amountNum, category, description || null]);

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Грешка при създаване на ръчен приход:', error);
    res.status(500).json({ error: 'Сървърна грешка' });
  }
});

// PUT /api/manual-incomes/:id – обновява ръчен приход (само админ)
router.put('/:id', requireAuth, requireAdmin, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) {
    return res.status(400).json({ error: 'Невалиден id' });
  }

  const { date, amount, category, description } = req.body;

  if (req.body.month !== undefined && date === undefined) {
    return res.status(400).json({
      error: 'За промяна на месеца въведете точна дата'
    });
  }

  if (date === undefined && amount === undefined &&
    category === undefined && description === undefined) {
    return res.status(400).json({
      error: 'Нищо не сте попълнили!'
    });
  }

  let month;

  if (date !== undefined) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'Невалиден формат на датата' });
    }

    const parsedDate = new Date(date);

    if (
      isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date
    ) {
      return res.status(400).json({ error: 'Невалидна дата' });
    }

    month = date.slice(0, 7);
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

  if (category !== undefined) {
    const allowedCategories = ['rent', 'other'];
    if (!allowedCategories.includes(category)) {
      return res.status(400).json({ error: `Невалидна категория. Позволени: ${allowedCategories.join(', ')}` });
    }
  }

  try {
    if (date !== undefined) {
      const monthError = await isMonthInvalid(month);

      if (monthError) {
        return res.status(400).json({ error: monthError });
      }
    }
    const exists = await pool.query(
      'SELECT id, category, description FROM manual_incomes WHERE id = $1',
      [id]
    );
    if (!exists.rows[0]) {
      return res.status(404).json({ error: 'Такъв приход не е намерен' });
    }
    const current = exists.rows[0];

    const finalCategory =
      category !== undefined ? category : current.category;

    const finalDescription =
      description !== undefined ? description : current.description;

    if (
      finalCategory === 'other' &&
      (typeof finalDescription !== 'string' || !finalDescription.trim())
    ) {
      return res.status(400).json({
        error: 'Въведете описание на прихода'
      });
    }
    const updates = [];
    const values = [];
    let paramIndex = 1;

    if (date !== undefined) {
      updates.push(`date = $${paramIndex}`);
      values.push(date);
      paramIndex++;

      updates.push(`month = $${paramIndex}`);
      values.push(month);
      paramIndex++;
    }
    if (amount !== undefined) { updates.push(`amount = $${paramIndex}`); values.push(amountNum); paramIndex++; }
    if (category !== undefined) { updates.push(`category = $${paramIndex}`); values.push(category); paramIndex++; }
    if (description !== undefined) { updates.push(`description = $${paramIndex}`); values.push(description || null); paramIndex++; }

    values.push(id);

    const result = await pool.query(`
      UPDATE manual_incomes
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex}
      RETURNING id, month, date, amount, category, description, created_at
    `, values);

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Грешка при обновяване на ръчен приход:', error);
    res.status(500).json({ error: 'Сървърна грешка' });
  }
});

// DELETE /api/manual-incomes/:id – изтрива ръчен приход (само админ)
router.delete('/:id', requireAuth, requireAdmin, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) {
    return res.status(400).json({ error: 'Невалиден id' });
  }

  try {
    const result = await pool.query(
      'DELETE FROM manual_incomes WHERE id = $1 RETURNING id, month, amount, category',
      [id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Такъв приход не е намерен. Нищо не е изтрито!' });
    }

    res.json({ message: 'Приходът е изтрит', deleted: result.rows[0] });
  } catch (error) {
    console.error('Грешка при изтриване на ръчен приход:', error);
    res.status(500).json({ error: 'Сървърна грешка' });
  }
});

export default router;