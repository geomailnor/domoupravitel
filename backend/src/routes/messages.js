import express from 'express';
import pool from '../db.js';
import { requireAuth, requireAdmin } from '../jwt.js';

const router = express.Router();

// Изпращане на съобщение
router.post('/', requireAuth, requireAdmin, async (req, res) => {
  const { title, body, recipient, ap_id } = req.body ?? {};

  // Проверка на заглавието
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 30) {
    return res.status(400).json({
      error: 'Въведете заглавие до 30 символа'
    });
  }

  // Проверка на текста
  if (typeof body !== 'string' || !body.trim() || body.trim().length > 5000) {
    return res.status(400).json({
      error: 'Въведете съобщение до 5000 символа'
    });
  }

  // Проверка на вида получател
  if (recipient !== 'all' && recipient !== 'apartment') {
    return res.status(400).json({
      error: 'Невалиден вид получател'
    });
  }

  // Проверка при индивидуално съобщение
  if (recipient === 'apartment' && (!Number.isInteger(ap_id) || ap_id <= 0)) {
    return res.status(400).json({
      error: 'Невалиден апартамент'
    });
  }

  if (recipient === 'all' && ap_id !== undefined) {
    return res.status(400).json({
      error: 'При общо съобщение не се задава апартамент'
    });
  }

  let client;

  try {
    client = await pool.connect();
    await client.query('BEGIN');

    // Запис на съобщението
    const result = await client.query(
      `INSERT INTO messages (title, body)
       VALUES ($1, $2)
       RETURNING *`,
      [title.trim(), body.trim()]
    );

    const message = result.rows[0];

    // Запис на получателите
    const recipientsResult = await client.query(
      `INSERT INTO message_recipients (message_id, ap_id)
       SELECT $1, id
       FROM apartments
       WHERE $2::integer IS NULL OR id = $2`,
      [message.id, recipient === 'all' ? null : ap_id]
    );

    if (recipientsResult.rowCount === 0) {
      await client.query('ROLLBACK');

      return res.status(404).json({
        error: 'Няма намерени получатели'
      });
    }

    await client.query('COMMIT');

    res.status(201).json({
      message: 'Съобщението е изпратено успешно',
      message_id: message.id,
      recipient_count: recipientsResult.rowCount
    });

  } catch (error) {
    if (client) {
      await client.query('ROLLBACK').catch(console.error);
    }

    console.error('Грешка при изпращане на съобщение:', error.message);

    res.status(500).json({
      error: 'Грешка при изпращане на съобщение'
    });
  } finally {
    client?.release();
  }
});

// История на изпратените съобщения
router.get('/', requireAuth, requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        m.id,
        m.title,
        m.body,
        m.created_at,
        COUNT(mr.ap_id)::integer AS recipient_count,
        COUNT(mr.read_at)::integer AS read_count,
        MIN(a.number) AS first_apartment_number
      FROM messages m
      LEFT JOIN message_recipients mr ON mr.message_id = m.id
      LEFT JOIN apartments a ON a.id = mr.ap_id
      GROUP BY m.id
      ORDER BY m.created_at DESC, m.id DESC
    `);

    res.json(result.rows);

  } catch (error) {
    console.error('Грешка при зареждане на съобщенията:', error.message);

    res.status(500).json({
      error: 'Грешка при зареждане на съобщенията'
    });
  }
});
// Получаване на съобщения от живущ
router.get('/me', requireAuth, async (req, res) => {
  if (req.user.role !== 'resident') {
    return res.status(403).json({
      error: 'Достъп само за живущи'
    });
  }

  try {
    const result = await pool.query(`
      SELECT
        m.id,
        m.title,
        m.body,
        m.created_at,
        mr.read_at
      FROM messages m
      INNER JOIN message_recipients mr ON mr.message_id = m.id
      WHERE mr.ap_id = $1
      ORDER BY m.created_at DESC, m.id DESC
    `, [req.user.id]);

    res.json(result.rows);

  } catch (error) {
    console.error('Грешка при зареждане на съобщенията:', error.message);

    res.status(500).json({
      error: 'Грешка при зареждане на съобщенията'
    });
  }
});

// Отбелязване на съобщение като прочетено
router.put('/:id/read', requireAuth, async (req, res) => {
  if (req.user.role !== 'resident') {
    return res.status(403).json({
      error: 'Достъп само за живущи'
    });
  }

  const messageId = Number(req.params.id);

  if (!Number.isInteger(messageId) || messageId <= 0 || messageId > 2147483647) {
    return res.status(400).json({
      error: 'Невалидно съобщение'
    });
  }

  try {
    const result = await pool.query(`
      UPDATE message_recipients
      SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP)
      WHERE message_id = $1 AND ap_id = $2
      RETURNING read_at
    `, [messageId, req.user.id]);

    if (result.rowCount === 0) {
      return res.status(404).json({
        error: 'Съобщението не е намерено'
      });
    }

    res.json({
      message: 'Съобщението е отбелязано като прочетено',
      read_at: result.rows[0].read_at
    });

  } catch (error) {
    console.error('Грешка при отбелязване на съобщение:', error.message);

    res.status(500).json({
      error: 'Грешка при отбелязване на съобщение'
    });
  }
});

// Получатели на конкретно съобщение
router.get('/:id/recipients', requireAuth, requireAdmin, async (req, res) => {
  const messageId = Number(req.params.id);

  if (!Number.isInteger(messageId) || messageId <= 0 || messageId > 2147483647) {
    return res.status(400).json({
      error: 'Невалидно съобщение'
    });
  }

  try {
    const result = await pool.query(`
      SELECT
        a.id AS ap_id,
        a.number,
        a.owner_name,
        mr.read_at
      FROM message_recipients mr
      INNER JOIN apartments a ON a.id = mr.ap_id
      WHERE mr.message_id = $1
      ORDER BY a.number
    `, [messageId]);

    res.json(result.rows);

  } catch (error) {
    console.error('Грешка при зареждане на получателите:', error.message);

    res.status(500).json({
      error: 'Грешка при зареждане на получателите'
    });
  }
});
// Изтриване на съобщение
router.delete('/:id', requireAuth, requireAdmin, async (req, res) => {
  const messageId = Number(req.params.id);

  if (!Number.isInteger(messageId) || messageId <= 0 || messageId > 2147483647) {
    return res.status(400).json({
      error: 'Невалидно съобщение'
    });
  }

  try {
    const result = await pool.query(
      'DELETE FROM messages WHERE id = $1',
      [messageId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({
        error: 'Съобщението не е намерено'
      });
    }

    res.json({
      message: 'Съобщението е изтрито успешно'
    });

  } catch (error) {
    console.error('Грешка при изтриване на съобщение:', error.message);

    res.status(500).json({
      error: 'Грешка при изтриване на съобщение'
    });
  }
});
export default router;