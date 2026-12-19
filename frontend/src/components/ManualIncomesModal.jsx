import { useState, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import api from '../api.js';
import Spinner from './Spinner.jsx';
import ConfirmModal from './ConfirmModal.jsx';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import { useScrollLock } from '../hooks/useScrollLock.js';
import { monthLabel } from './i18n/translate.js';
// import '../pages/Dashboard.css';
import './ExpensesModal.css';
import './ManualIncomesModal.css';
const getTodayDate = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
};

export default function ManualIncomesModal({ onClose, month }) {
  const [incomes, setIncomes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const modalRef = useRef(null);
  const dateInputRef = useRef(null);

  useFocusTrap(modalRef, !deleteConfirm);
  useScrollLock();

  const getDefaultDate = () => {
    const today = getTodayDate();
    return today.slice(0, 7) === month ? today : '';
  };

  const [year, monthNumber] = month.split('-').map(Number);
  const lastDay = new Date(year, monthNumber, 0).getDate();

  const days = Array.from(
    { length: lastDay },
    (_, i) => String(i + 1).padStart(2, '0')
  );

  const monthName = new Date(year, monthNumber - 1, 1)
    .toLocaleDateString('bg-BG', { month: 'long' });

  const [formData, setFormData] = useState({
    date: getDefaultDate(),
    amount: '',
    category: 'rent',
    description: '',
  });

  // Зареждане на приходите
  useEffect(() => {
    const loadData = async () => {
      try {
        const res = await api.get('/manual-incomes', {
          params: { month }
        });
        setIncomes(res.data);
      } catch {
        toast.error('Грешка при зареждане на приходите');
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [month]);

  const handleEdit = (income) => {
    setEditingId(income.id);

    setFormData({
      date: income.date ? income.date.slice(0, 10) : '',
      amount: parseFloat(income.amount).toFixed(2),
      category: income.category,
      description: income.description || ''
    });

    setShowForm(true);
  };
  const handleCancel = () => {
    setEditingId(null);
    setShowForm(false);

    setFormData({
      date: getDefaultDate(),
      amount: '',
      category: 'rent',
      description: ''
    });
  };
  const handleSave = async () => {
    const originalIncome = incomes.find(inc => inc.id === editingId);

    const requiresDate = editingId === null || Boolean(originalIncome?.date);

    if (requiresDate && !formData.date) {
      toast.error('Въведете валидна дата');
      return;
    }

    if (formData.date && formData.date.slice(0, 7) !== month) {
      toast.error('Датата трябва да бъде в избрания месец');
      return;
    }
    const num = Number(formData.amount);

    if (!Number.isFinite(num) || num <= 0 || num > 99999.99) {
      toast.error('Въведете сума от 0.01 до 99999.99 €');
      return;
    }
    if (formData.category === 'other' && !formData.description.trim()) {
      toast.error('Въведете описание');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        amount: num,
        category: formData.category,
        description: formData.description.trim()
      };

      if (formData.date) {
        payload.date = formData.date;
      }

      if (editingId !== null) {
        await api.put(`/manual-incomes/${editingId}`, payload);
        toast.success('Приходът е редактиран');
      } else {
        await api.post('/manual-incomes', payload);
        toast.success('Приходът е добавен');
      }
      handleCancel();

      // Презареждаме
      const res = await api.get('/manual-incomes', {
        params: { month }
      });
      setIncomes(res.data);
    } catch (err) {
      toast.error(
        err.response?.data?.error ||
        (editingId !== null
          ? 'Грешка при редактиране'
          : 'Грешка при добавяне')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteConfirm) return;
    try {
      await api.delete(`/manual-incomes/${deleteConfirm}`);
      toast.success('Приходът е изтрит');
      setDeleteConfirm(null);
      const res = await api.get('/manual-incomes', {
        params: { month }
      });
      setIncomes(res.data);
    } catch {
      toast.error('Грешка при изтриване');
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content expenses-modal-content" ref={modalRef}>
        <div className="modal-header">
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="modal-body manual-incomes-body">
          <h2 className="expenses-title">
            {editingId !== null
              ? 'Редактиране на приход'
              : showForm
                ? 'Добавяне на приход'
                : 'Приходи (Наеми и други)'} –{' '}
            <span className="manual-incomes-month-badge">
              {monthLabel(month)}
            </span>
          </h2>

          <div className="manual-incomes-main">
            {loading ? (
              <Spinner size="small" />
            ) : (
              <>
                {!showForm && (
                  <>
                    {incomes.length === 0 ? (
                      <p className="no-payments">Няма записани приходи</p>
                    ) : (
                      <table className="manual-incomes-table">
                        <thead>
                          <tr>
                            <th>Дата</th>
                            <th>Сума</th>
                            <th>Категория</th>
                            <th>Описание</th>
                            <th>Редакц.</th>
                            <th>Изтрий</th>
                          </tr>
                        </thead>
                        <tbody>
                          {incomes.map((inc) => (
                            <tr key={inc.id}>
                              <td>
                                {inc.date
                                  ? new Date(`${inc.date}T00:00:00`).toLocaleDateString('bg-BG').replace(/\s*г\.$/, '')
                                  : monthLabel(inc.month)}
                              </td>
                              <td className="text-right expense-row">{parseFloat(inc.amount).toFixed(2)} €</td>
                              <td className="text-center">
                                {inc.category === 'rent' ? 'Наем' : 'Друго'}
                              </td>
                              <td title={inc.description || ''}>{inc.description || '—'}</td>
                              <td className="text-center">
                                <button
                                  className="edit-income-btn"
                                  onClick={() => handleEdit(inc)}
                                  title="Редактирай прихода"
                                >
                                  ✏️
                                </button>
                              </td>

                              <td className="text-center">
                                <button
                                  className="delete-other-btn"
                                  onClick={() => setDeleteConfirm(inc.id)}
                                  title="Изтрий прихода"
                                >
                                  🗑️
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr>
                            <td>Общо:</td>
                            <td>
                              {incomes.reduce(
                                (sum, inc) => sum + Number(inc.amount), 0
                              ).toFixed(2)} €
                            </td>
                            <td colSpan={4}></td>
                          </tr>
                        </tfoot>
                      </table>
                    )}
                  </>
                )}
                {!showForm ? (
                  <button className="add-other-btn" onClick={() => setShowForm(true)}>
                    + Добави приход
                  </button>
                ) : (
                  <div className="expenses-add-form">
                    <div className="expenses-form-row">
                      <label>Дата:</label>
                      <div className="expense-date-fields">
                        <select
                          ref={dateInputRef}
                          value={formData.date ? formData.date.slice(8, 10) : ''}
                          onChange={(e) => setFormData({
                            ...formData,
                            date: e.target.value ? `${month}-${e.target.value}` : ''
                          })}
                        >
                          <option value="">Ден</option>

                          {days.map(day => (
                            <option key={day} value={day}>{day}</option>
                          ))}
                        </select>

                        <select value={monthNumber} disabled>
                          <option value={monthNumber}>{monthName}</option>
                        </select>

                        <select value={year} disabled>
                          <option value={year}>{year}</option>
                        </select>
                      </div>
                    </div>
                    <div className="expenses-form-row">
                      <label>Сума (€):</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={formData.amount}
                        onChange={(e) => {
                          let val = e.target.value.replace(/[^0-9.]/g, '');
                          const parts = val.split('.');
                          if (parts.length > 2) val = parts[0] + '.' + parts.slice(1).join('');
                          if (val === '.') val = '';
                          setFormData({ ...formData, amount: val });
                        }}
                        onBlur={(e) => {
                          const num = parseFloat(e.target.value);
                          if (!isNaN(num)) setFormData({ ...formData, amount: num.toFixed(2) });
                          else setFormData({ ...formData, amount: '' });
                        }}
                        placeholder="0.00"
                      />
                    </div>
                    <div className="expenses-form-row">
                      <label>Категория:</label>
                      <select
                        value={formData.category}
                        onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      >
                        <option value="rent">Наем</option>
                        <option value="other">Друго</option>
                      </select>
                    </div>
                    <div className="expenses-form-row">
                      <label>
                        Описание {formData.category === 'other' ? '(задължително)' : '(по желание)'}:
                      </label>
                      <input
                        type="text"
                        value={formData.description}
                        onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                        placeholder="Въведете описание"
                      />
                    </div>
                    <div className="add-other-actions">
                      <button className="cancel-btn" onClick={handleCancel} disabled={saving}>
                        Отказ
                      </button>
                      <button className="save-btn" onClick={handleSave} disabled={saving}>
                        {saving ? 'Запазване...' : 'Запази'}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {!showForm && (
            <div className="modal-actions manual-incomes-actions">
              <button className="close-btn" onClick={onClose}>Затвори</button>
            </div>
          )}

          {deleteConfirm && (
            <ConfirmModal
              title="Изтриване на приход"
              message="Сигурни ли сте, че искате да изтриете този приход?"
              confirmText="Да, изтрий"
              cancelText="Отказ"
              confirmColor="danger"
              onConfirm={handleDelete}
              onCancel={() => setDeleteConfirm(null)}
            />
          )}
        </div>
      </div>
    </div>
  );
}