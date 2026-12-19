import { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../api.js';
import Spinner from './Spinner.jsx';
import ConfirmModal from './ConfirmModal.jsx';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import { useRef } from 'react';
import { useScrollLock } from '../hooks/useScrollLock.js';
import { bg } from './i18n/bg.js';
import { monthLabel } from './i18n/translate.js';
import '../pages/Dashboard.css';
import './ExpensesModal.css';

export default function ExpensesModal({ onClose, month }) {
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [openingBalanceK1, setOpeningBalanceK1] = useState('0.00');
  const [openingBalanceK2, setOpeningBalanceK2] = useState('0.00');
  const [isEditingK1, setIsEditingK1] = useState(false);
  const [isEditingK2, setIsEditingK2] = useState(false);
  const [originalK1, setOriginalK1] = useState('0.00');
  const [originalK2, setOriginalK2] = useState('0.00');
  const [changedK1, setChangedK1] = useState(false);
  const [changedK2, setChangedK2] = useState(false);
  const [showBalances, setShowBalances] = useState(false);
  const [startMonth, setStartMonth] = useState(null);
  const modalRef = useRef(null);

  const balanceK1Ref = useRef(null);
  const balanceK2Ref = useRef(null);

  useEffect(() => {
    if (isEditingK1) {
      balanceK1Ref.current?.focus();
      balanceK1Ref.current?.select();
    }
  }, [isEditingK1]);

  useEffect(() => {
    if (isEditingK2) {
      balanceK2Ref.current?.focus();
      balanceK2Ref.current?.select();
    }
  }, [isEditingK2]);

  useFocusTrap(modalRef, !deleteConfirm);
  useScrollLock();
  const getDefaultDate = () => {
    const now = new Date();
    const year = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const today = `${year}-${m}-${day}`;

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
    description: '',
    cash_box: 'K1',
    category: 'elevator_power'
  });

  // Зареждане на разходите
  useEffect(() => {
    const loadData = async () => {
      try {
        const [expensesRes, settingsRes] = await Promise.all([
          api.get('/expenses', { params: { month } }),
          api.get('/settings')
        ]);
        setExpenses(expensesRes.data);
        setStartMonth(settingsRes.data.start_month);

        const k1 = parseFloat(settingsRes.data.opening_balance_k1 || '0.00').toFixed(2);
        const k2 = parseFloat(settingsRes.data.opening_balance_k2 || '0.00').toFixed(2);
        setOpeningBalanceK1(k1);
        setOpeningBalanceK2(k2);
        setOriginalK1(k1);
        setOriginalK2(k2);
      } catch {
        toast.error('Грешка при зареждане на разходите');
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [month]);

  const handleEdit = (expense) => {
    setEditingId(expense.id);

    setFormData({
      date: expense.date.slice(0, 10),
      amount: parseFloat(expense.amount).toFixed(2),
      description: expense.description || '',
      cash_box: expense.cash_box || 'K1',
      category: expense.category || 'other'
    });

    setShowForm(true);
  };
  const handleCancel = () => {
    setEditingId(null);
    setShowForm(false);

    setFormData({
      date: getDefaultDate(),
      amount: '',
      description: '',
      cash_box: 'K1',
      category: 'elevator_power'
    });
  };
  const handleSave = async () => {
    if (!formData.date) {
      toast.error('Въведете валидна дата');
      return;
    }

    if (formData.date.slice(0, 7) !== month) {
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
        date: formData.date,
        amount: num,
        description: formData.description.trim(),
        cash_box: formData.cash_box,
        category: formData.category
      };

      if (editingId !== null) {
        await api.put(`/expenses/${editingId}`, payload);
        toast.success('Разходът е редактиран');
      } else {
        await api.post('/expenses', {
          ...payload,
          type: 'other'
        });
        toast.success('Разходът е добавен');
      }
      handleCancel();

      // Презареждаме
      const res = await api.get('/expenses', { params: { month } });
      setExpenses(res.data);
    } catch (err) {
      toast.error(
        err.response?.data?.error ||
        (editingId !== null
          ? 'Грешка при редактиране'
          : 'Грешка при добавяне')
      );
    }
    finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteConfirm) return;
    try {
      await api.delete(`/expenses/${deleteConfirm}`);
      toast.success('Разходът е изтрит');
      setDeleteConfirm(null);
      const res = await api.get('/expenses', { params: { month } });
      setExpenses(res.data);
    } catch {
      toast.error('Грешка при изтриване');
    }
  };

  // Помощна функция за запазване на салдо
  const saveBalance = async (field, value, original, setOriginal, setEditing, setChanged, setBalance) => {
    const num = Number(value);

    if (
      String(value).trim() === '' ||
      !/^\d*(\.\d{0,2})?$/.test(String(value).trim()) ||
      !Number.isFinite(num) ||
      num < 0 ||
      num > 99999.99
    ) {
      toast.error('Въведете начално салдо от 0 до 99999.99 €');
      setBalance(original);
      setEditing(false);
      setChanged(false);
      return;
    }
    const formatted = num.toFixed(2);
    setBalance(formatted);

    if (formatted === original) {
      setEditing(false);
      return;
    }

    try {
      await api.put('/settings', { [field]: formatted });
      toast.success('Салдото е запазено');
      setOriginal(formatted);
      setEditing(false);
      setChanged(false);
    } catch {
      toast.error('Грешка при запазване');
    }
  };

  return (
    <div className="modal-overlay">
      <div className="modal-content expenses-modal-content" ref={modalRef}>
        <div className="modal-header">
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <div className="modal-body expenses-body">
          <h2 className="expenses-title">
            {editingId !== null
              ? 'Редактиране на разход'
              : showForm
                ? 'Добавяне на разход'
                : 'Разходи на блока'} –{' '}
            <span className="expenses-month-badge">
              {monthLabel(month)}
            </span>
          </h2>
          <div className="expenses-main">
            {loading ? (
              <Spinner size="small" />
            ) : (
              <>
                {!showForm && (
                  <>
                    {/* Бутон за показване/скриване */}
                    {month === startMonth && (
                      <div className="balances-toggle-container">
                        <button
                          type="button"
                          className="toggle-balances-btn"
                          onClick={() => setShowBalances(!showBalances)}
                        >
                          {showBalances ? 'Скрий салдата' : 'Покажи салдата'}
                        </button>
                      </div>
                    )}

                    {/* Двата блока за салдо - показват се само ако showBalances е true */}
                    {month === startMonth && showBalances && (
                      <>
                        {/* Начално салдо К1 */}
                        <div className="balance-field">
                          <div className="balance-inline-row">
                            <label>Начално салдо К1 (Поддръжка) (€):</label>
                            <input
                              type="text"
                              inputMode="decimal"
                              ref={balanceK1Ref}
                              value={openingBalanceK1}
                              disabled={!isEditingK1}
                              onChange={(e) => {
                                let val = e.target.value.replace(/[^0-9.]/g, '');
                                const parts = val.split('.');
                                if (parts.length > 2) val = parts[0] + '.' + parts.slice(1).join('');
                                if (val === '.') val = '';
                                setOpeningBalanceK1(val);
                                const num = parseFloat(val);
                                if (!isNaN(num)) setChangedK1(num.toFixed(2) !== originalK1);
                                else setChangedK1(val !== '');
                              }}
                              onBlur={() => saveBalance('opening_balance_k1', openingBalanceK1, originalK1, setOriginalK1, setIsEditingK1, setChangedK1, setOpeningBalanceK1)}
                              placeholder="0.00"
                              className={`${isEditingK1 ? 'editable-balance' : 'disabled-balance'} ${changedK1 ? 'changed-balance' : ''}`}
                            />
                            <label className="edit-checkbox-label">
                              <input type="checkbox" checked={isEditingK1} onChange={(e) => setIsEditingK1(e.target.checked)} />
                              Редактирай
                            </label>
                          </div>
                        </div>

                        {/* Начално салдо К2 */}
                        <div className="balance-field">
                          <div className="balance-inline-row">
                            <label>Начално салдо К2 (€):</label>
                            <input
                              type="text"
                              inputMode="decimal"
                              ref={balanceK2Ref}
                              value={openingBalanceK2}
                              disabled={!isEditingK2}
                              onChange={(e) => {
                                let val = e.target.value.replace(/[^0-9.]/g, '');
                                const parts = val.split('.');
                                if (parts.length > 2) val = parts[0] + '.' + parts.slice(1).join('');
                                if (val === '.') val = '';
                                setOpeningBalanceK2(val);
                                const num = parseFloat(val);
                                if (!isNaN(num)) setChangedK2(num.toFixed(2) !== originalK2);
                                else setChangedK2(val !== '');
                              }}
                              onBlur={() => saveBalance('opening_balance_k2', openingBalanceK2, originalK2, setOriginalK2, setIsEditingK2, setChangedK2, setOpeningBalanceK2)}
                              placeholder="0.00"
                              className={`${isEditingK2 ? 'editable-balance' : 'disabled-balance'} ${changedK2 ? 'changed-balance' : ''}`}
                            />
                            <label className="edit-checkbox-label">
                              <input type="checkbox" checked={isEditingK2} onChange={(e) => setIsEditingK2(e.target.checked)} />
                              Редактирай
                            </label>
                          </div>
                        </div>
                      </>
                    )}

                    {expenses.length === 0 ? (
                      <p className="no-payments">Няма записани разходи</p>
                    ) : (
                      <table className="payments-table other-table expenses-table">
                        <thead>
                          <tr>
                            <th>Дата</th>
                            <th>Сума</th>
                            <th>Каса</th>
                            <th>Категор.</th>
                            <th>Описание</th>
                            <th>Редакц.</th>
                            <th>Изтр.</th>
                          </tr>
                        </thead>
                        <tbody>
                          {expenses.map((e) => (
                            <tr key={e.id}>
                              <td>{new Date(e.date).toLocaleDateString('bg-BG').replace(/\s*г\.$/, '')}</td>
                              <td className="text-right expense-row">{parseFloat(e.amount).toFixed(2)} €</td>
                              <td className="text-center">{e.cash_box || 'К1'}</td>
                              <td>{bg.expenseCategories[e.category] || e.category || '—'}</td>
                              <td>{e.description || '—'}</td>
                              <td className="text-center">
                                <button
                                  className="edit-expense-btn"
                                  onClick={() => handleEdit(e)}
                                  title="Редактирай разхода"
                                >
                                  ✏️
                                </button>
                              </td>

                              <td className="text-center">
                                <button
                                  className="delete-other-btn"
                                  onClick={() => setDeleteConfirm(e.id)}
                                  title="Изтрий разхода"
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
                              {expenses.reduce(
                                (sum, e) => sum + Number(e.amount), 0
                              ).toFixed(2)} €
                            </td>
                            <td colSpan={5}></td>
                          </tr>
                        </tfoot>
                      </table>
                    )}
                  </>
                )}
                {!showForm ? (
                  <button className="add-other-btn" onClick={() => setShowForm(true)}>
                    + Добави разход
                  </button>
                ) : (
                  <div className="expenses-add-form">
                    <div className="expenses-form-row">
                      <label>Дата:</label>
                      <div className="expense-date-fields">
                        <select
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
                      <label>Каса:</label>
                      <select
                        value={formData.cash_box}
                        onChange={(e) => {
                          const newCashBox = e.target.value;
                          const newCategory = newCashBox === 'K1' ? 'elevator_power' : 'other';
                          setFormData({ ...formData, cash_box: newCashBox, category: newCategory });
                        }}
                      >
                        <option value="K1">Каса 1 (Поддръжка)</option>
                        <option value="K2">Каса 2</option>
                      </select>
                    </div>
                    <div className="expenses-form-row">
                      <label>Категория:</label>
                      <select
                        value={formData.category}
                        onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                      >
                        {formData.cash_box === 'K1' ? (
                          <>
                            <option value="elevator_power">Ток асансьор</option>
                            <option value="general_power">Общ ток</option>
                            <option value="elevator_maintenance">Такса асансьор</option>
                            <option value="manager_fee">Хонорар</option>
                            <option value="intercom">Дом. сис.</option>
                            <option value="other">Друго</option>
                          </>
                        ) : (
                          <option value="other">Друго (ремонт)</option>
                        )}
                      </select>
                    </div>
                    <div className="expenses-form-row">
                      <label>Описание {formData.category === 'other' ? '(задължително)' : '(по желание)'}:</label>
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
            <div className="modal-actions expenses-actions">
              <button className="close-btn" onClick={onClose}>Затвори</button>
            </div>
          )}

          {deleteConfirm && (
            <ConfirmModal
              title="Изтриване на разход"
              message="Сигурни ли сте, че искате да изтриете този разход?"
              confirmText="Да, изтрий"
              cancelText="Отказ"
              confirmColor="danger"
              onConfirm={handleDelete}
              onCancel={() => setDeleteConfirm(null)}
            />
          )}
        </div>
      </div>
    </div >
  );
}