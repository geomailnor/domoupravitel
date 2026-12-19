import { useState, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import api from '../api.js';
import Spinner from './Spinner.jsx';
import { monthLabel, shortMonthLabel } from './i18n/translate.js';
import oko1 from '../assets/oko1.png';
import oko2 from '../assets/oko2.png';
import ConfirmModal from './ConfirmModal.jsx';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import { useScrollLock } from '../hooks/useScrollLock.js';
import EditableCell from './EditableCell.jsx';
import { fillMissingMonths } from '../utils/monthUtils.js';
import PrintReceipt from './PrintReceipt.jsx';
import '../pages/Dashboard.css';
import './ChargeDetailsModal.css';

export default function ChargeDetailsModal({
  apartment,
  currentMonth,
  onClose,
  onUpdate,
  onOpenPartialPayment,
  onOpenMessages,
  initialScrollTop = 0
}) {
  const [history, setHistory] = useState({ monthly: [], other: [] });
  const [loading, setLoading] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [showResetModal, setShowResetModal] = useState(false);
  const [apartmentData, setApartmentData] = useState(null);
  const [statusConfirm, setStatusConfirm] = useState(null);
  const [showAddOther, setShowAddOther] = useState(false);
  const [monthlyStatusConfirm, setMonthlyStatusConfirm] = useState(null);
  const [startMonth, setStartMonth] = useState('');
  const [deleteOtherConfirm, setDeleteOtherConfirm] = useState(null);
  const [printReceipt, setPrintReceipt] = useState(false);
  const [newOther, setNewOther] = useState({
    month: (() => {
      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      return `${year}-${month}`;
    })(),
    amount: '',
    description: '',
  });
  const [savingOther, setSavingOther] = useState(false);
  const modalRef = useRef(null);
  const monthInputRef = useRef(null); // <-- НОВО

  useFocusTrap(modalRef, !showResetConfirm && !deleteOtherConfirm && !statusConfirm && !monthlyStatusConfirm);
  useScrollLock();
  const handleAddOther = async () => {
    const amount = Number(newOther.amount);

    if (!Number.isFinite(amount) || amount <= 0 || amount > 9999.99) {
      toast.error('Въведете сума от 0.01 до 9999.99 €');
      return;
    }
    if (!newOther.description.trim()) {
      toast.error('Моля, въведете описание');
      return;
    }

    setSavingOther(true);
    try {
      await api.post('/payments', {
        apartment_number: apartment.ap_number,
        month: newOther.month,
        amount: parseFloat(newOther.amount),
        type: 'other',
        description: newOther.description.trim(),
        status: 'unpaid',
      });

      toast.success('Разходът е добавен');
      setShowAddOther(false);
      setNewOther({
        month: (() => {
          const now = new Date();
          const year = now.getFullYear();
          const month = String(now.getMonth() + 1).padStart(2, '0');
          return `${year}-${month}`;
        })(),
        amount: '',
        description: ''
      });

      // Презареждаме историята
      const res = await api.get(`/charges/history/${apartmentData.id}`);
      setHistory({ monthly: res.data.monthly, other: res.data.other });
    } catch (err) {
      toast.error(err.response?.data?.error || 'Грешка при добавяне');
      // Изчистваме полетата и връщаме фокуса към месеца
      setNewOther({
        month: (() => {
          const now = new Date();
          const year = now.getFullYear();
          const month = String(now.getMonth() + 1).padStart(2, '0');
          return `${year}-${month}`;
        })(),
        amount: '',
        description: '',
      });
      setTimeout(() => monthInputRef.current?.focus(), 100);
    } finally {
      setSavingOther(false);
    }
  };

  const handleDeleteOther = (id) => {
    setDeleteOtherConfirm(id);
  };

  const performDeleteOther = async () => {
    if (!deleteOtherConfirm) return;

    try {
      await api.delete(`/payments/${deleteOtherConfirm}`);
      toast.success('Разходът е изтрит');
      setDeleteOtherConfirm(null);

      const res = await api.get(`/charges/history/${apartmentData.id}`);
      setHistory({ monthly: res.data.monthly, other: res.data.other });

      if (onUpdate) onUpdate();
    } catch {
      toast.error('Грешка при изтриване');
    }
  };

  const handleEditOther = async (id, field, newValue) => {
    try {
      const payload = {};
      if (field === 'amount') {
        const num = parseFloat(newValue);
        if (isNaN(num) || num <= 0) {
          toast.error('Въведете валидна сума');
          return;
        }
        payload.amount = num;
      } else if (field === 'description') {
        if (!newValue.trim()) {
          toast.error('Въведете описание');
          return;
        }
        payload.description = newValue.trim();
      }

      await api.put(`/payments/${id}`, payload);
      toast.success('Запазено', { duration: 1000 });

      // Презареждаме историята
      const res = await api.get(`/charges/history/${apartmentData.id}`);
      setHistory({ monthly: res.data.monthly, other: res.data.other });
    } catch {
      toast.error('Грешка при запазване');
    }
  };
  const toggleOtherStatus = (id, currentStatus) => {
    if (currentStatus === 'paid') {
      setStatusConfirm({ id, currentStatus });
    } else {
      performToggleOtherStatus(id, currentStatus);
    }
  };
  const toggleMonthlyStatus = (id, currentStatus) => {
    if (currentStatus === 'paid') {
      setMonthlyStatusConfirm({ id, currentStatus });
    } else {
      performToggleMonthlyStatus(id, currentStatus);
    }
  };

  const performToggleMonthlyStatus = async (id, currentStatus) => {
    const newStatus = currentStatus === 'paid' ? 'unpaid' : 'paid';
    try {
      await api.put(`/charges/${id}`, { status: newStatus });
      toast.success(newStatus === 'paid' ? 'Маркирано като платено' : 'Маркирано като неплатено', { duration: 1000 });

      const res = await api.get(`/charges/history/${apartmentData.id}`);
      const filledMonthly = fillMissingMonths(res.data.monthly, startMonth);
      setHistory({ monthly: filledMonthly, other: res.data.other });

      if (onUpdate) onUpdate();
    } catch {
      toast.error('Грешка при промяна на статуса');
    }
  };
  const performToggleOtherStatus = async (id, currentStatus) => {
    const newStatus = currentStatus === 'paid' ? 'unpaid' : 'paid';
    try {
      await api.put(`/payments/${id}`, { status: newStatus });
      toast.success(newStatus === 'paid' ? 'Маркирано като платено' : 'Маркирано като неплатено', { duration: 1000 });

      const res = await api.get(`/charges/history/${apartmentData.id}`);
      const filledMonthly = fillMissingMonths(res.data.monthly, startMonth);
      setHistory({ monthly: filledMonthly, other: res.data.other });

      if (onUpdate) onUpdate();
    } catch {
      toast.error('Грешка при промяна на статуса');
    }
  };
  // Зареждане на данните и историята
  useEffect(() => {
    const loadData = async () => {
      try {
        // 1. Вземаме настройките (за start_month)
        const settingsRes = await api.get('/settings');
        const startM = settingsRes.data.start_month;
        setStartMonth(startM);
        // 2. Вземаме данните за апартамента
        const aptRes = await api.get(`/apartments/${apartment.ap_number}`);
        setApartmentData(aptRes.data);
        // 3. Вземаме историята
        const res = await api.get(`/charges/history/${aptRes.data.id}`);
        // 4. Допълваме липсващите месеци
        const filledMonthly = fillMissingMonths(res.data.monthly, startM);

        setHistory({ monthly: filledMonthly, other: res.data.other });
      } catch {
        toast.error('Грешка при зареждане на данните');
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, [apartment.ap_number]);

  // Възстановяване на позицията на скролбара
  useEffect(() => {
    if (!loading && initialScrollTop > 0) {
      const frame = requestAnimationFrame(() => {
        if (modalRef.current) {
          modalRef.current.scrollTop = initialScrollTop;
        }
      });

      return () => cancelAnimationFrame(frame);
    }
  }, [loading, initialScrollTop]);
  const handleResetPassword = () => {
    setShowResetConfirm(true);
  };

  const performResetPassword = async () => {
    setShowResetConfirm(false);
    setResetting(true);

    try {
      const response = await api.post(`/auth/reset-password/${apartment.ap_number}`);
      setNewPassword(response.data.new_password);

      // ⭐ Обновяваме apartmentData с новата парола
      setApartmentData(prev => ({ ...prev, password: response.data.new_password }));

      setShowResetModal(true);
      setShowPassword(true);
      toast.success('Паролата е нулирана');
      if (onUpdate) onUpdate();
    } catch {
      toast.error('Грешка при нулиране');
    } finally {
      setResetting(false);
    }
  };
  const hasChanged = (field) => {
    const current = apartmentData?.[field] || '';
    const original = apartment?.[field] || '';
    return current !== original;
  };
  const getMonthlyAmount = () => {
    const m = history.monthly.find(item => item.month === currentMonth);

    if (!m) return null;

    if (m.status === 'paid') {
      return Number(m.total_amount).toFixed(2);
    }

    if (m.status === 'partial') {
      return Number(m.paid_amount).toFixed(2);
    }

    return null;
  };
  if (printReceipt) {
    return (
      <PrintReceipt
        apartment={apartment}
        month={currentMonth}
        amount={getMonthlyAmount()}
        status={history.monthly.find(
          item => item.month === currentMonth
        )?.status}
        onClose={() => setPrintReceipt(false)}
      />
    );
  }
  return (
    <div className="modal-overlay">
      <div className="modal-content charge-details-modal" ref={modalRef}>
        <div className="modal-close-anchor">
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="Затвори"
          >
            ×
          </button>
        </div>

        <div className="modal-header">
          <h2>Апартамент {apartment.ap_number || apartment.number}</h2>

          <button
            type="button"
            onClick={() => onOpenMessages(
              apartmentData,
              modalRef.current?.scrollTop || 0
            )}
            disabled={!apartmentData}
            className="details-messages-btn"
            title="Съобщение до апартамента"
            aria-label="Съобщение до апартамента"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="m3 6 9 7 9-7" />
            </svg>
          </button>
        </div>

        <div className="modal-body">
          <p className="modal-subtitle">Етаж {apartment.floor}</p>

          {/* Информация */}
          {apartmentData && (
            <div className="modal-section">
              <div className="apartment-info">
                <div className="info-row info-row-double">
                  <div className="info-cell">
                    <span className="info-label">Собственик:</span>
                    <input
                      type="text"
                      className={`editable-input ${hasChanged('owner_name') ? 'changed' : ''}`}
                      value={apartmentData.owner_name || ''}
                      onChange={(e) => setApartmentData({ ...apartmentData, owner_name: e.target.value })}
                      onBlur={async () => {
                        if (!hasChanged('owner_name')) return;
                        try {
                          await api.put(`/apartments/${apartment.ap_number}`, {
                            owner_name: apartmentData.owner_name,
                            phone: apartmentData.phone,
                            notes: apartmentData.notes,
                          });
                          toast.success('Запазено', { duration: 1000 });
                          if (onUpdate) onUpdate();
                        } catch {
                          toast.error('Грешка при запазване');
                        }
                      }}
                      placeholder="(няма име)"
                    />
                  </div>
                  <div className="info-cell">
                    <span className="info-label">Парола:</span>
                    <span className="password-row">
                      <input
                        type="text"
                        className="password-value-input"
                        value={showPassword ? (apartmentData.password || '') : '••••••••'}
                        readOnly
                        tabIndex={-1}
                      />
                      <button
                        type="button"
                        className="toggle-password-btn"
                        onClick={() => setShowPassword(!showPassword)}
                        title={showPassword ? 'Скрий паролата' : 'Покажи паролата'}
                      >
                        <img src={showPassword ? oko1 : oko2} alt="" />
                      </button>
                      <button
                        type="button"
                        className="reset-password-btn"
                        onClick={handleResetPassword}
                        disabled={resetting}
                        title="Нулирай паролата"
                      >
                        🔄
                      </button>
                    </span>
                  </div>
                </div>
                <div className="info-row">
                  <span className="info-label">Телефон:</span>
                  <input
                    type="text"
                    className={`editable-input ${hasChanged('phone') ? 'changed' : ''}`}
                    value={apartmentData.phone || ''}
                    onChange={(e) => setApartmentData({ ...apartmentData, phone: e.target.value })}
                    onBlur={async () => {
                      if (!hasChanged('phone')) return;
                      try {
                        await api.put(`/apartments/${apartment.ap_number}`, {
                          owner_name: apartmentData.owner_name,
                          phone: apartmentData.phone,
                          notes: apartmentData.notes,
                        });
                        toast.success('Запазено', { duration: 1000 });
                        if (onUpdate) onUpdate();
                      } catch {
                        toast.error('Грешка при запазване');
                      }
                    }}
                    placeholder="(няма телефон)"
                  />
                </div>
                <div className="info-row">
                  <span className="info-label">Бележки:</span>
                  <input
                    type="text"
                    className={`editable-input ${hasChanged('notes') ? 'changed' : ''}`}
                    value={apartmentData.notes || ''}
                    onChange={(e) => setApartmentData({ ...apartmentData, notes: e.target.value })}
                    onBlur={async () => {
                      if (!hasChanged('notes')) return;
                      try {
                        await api.put(`/apartments/${apartment.ap_number}`, {
                          owner_name: apartmentData.owner_name,
                          phone: apartmentData.phone,
                          notes: apartmentData.notes,
                        });
                        toast.success('Запазено', { duration: 1000 });
                        if (onUpdate) onUpdate();
                      } catch {
                        toast.error('Грешка при запазване');
                      }
                    }}
                    placeholder="(няма бележки)"
                  />
                </div>
              </div>
            </div>
          )}
          {/* Други разходи */}
          <div className="modal-section">
            <h3 className="modal-section-title">Допълнителни такси</h3>
            {history.other.length > 0 ? (
              <table className="payments-table other-table">
                <thead>
                  <tr>
                    <th>Месец</th>
                    <th>Сума</th>
                    <th>Описание</th>
                    <th>Статус</th>
                    <th>Изтрий</th>
                  </tr>
                </thead>
                <tbody>
                  {history.other
                    .slice()
                    .sort((a, b) => a.month.localeCompare(b.month))
                    .map((o) => (
                      <tr key={o.id}>
                        <td>{monthLabel(o.month)}</td>
                        <td className="text-right">
                          <EditableCell
                            value={o.amount.toFixed(2)}
                            onSave={(val) => handleEditOther(o.id, 'amount', val)}
                            isNumeric={true}
                            maxAmount={9999.99}
                            align="right"
                          />
                        </td>
                        <td>
                          <EditableCell
                            value={o.description || ''}
                            onSave={(val) => handleEditOther(o.id, 'description', val)}
                            align="center"
                          />
                        </td>
                        <td>
                          <button
                            className={`status-btn ${o.status === 'paid' ? 'paid' : 'unpaid'}`}
                            onClick={() => toggleOtherStatus(o.id, o.status)}
                          >
                            {o.status === 'paid' ? 'Плат.' : 'Непл.'}
                          </button>
                        </td>
                        <td className="text-center">
                          <button className="delete-other-btn" onClick={() => handleDeleteOther(o.id)}>🗑️</button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            ) : (
              <p className="no-payments">Няма други разходи</p>
            )}
            {!showAddOther ? (
              <button
                type="button"
                className="add-other-btn"
                onClick={() => setShowAddOther(true)}
              >
                + Добави допълнителна такса
              </button>
            ) : (
              <div className="add-other-form">
                <div className="form-row">
                  <label>Месец:</label>
                  <input
                    type="month"
                    ref={monthInputRef}
                    value={newOther.month}
                    onChange={(e) => setNewOther({ ...newOther, month: e.target.value })}
                  />
                </div>
                <div className="form-row">
                  <label>Сума (€):</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={newOther.amount}
                    onChange={(e) => {
                      let val = e.target.value.replace(/[^0-9.]/g, '');
                      const parts = val.split('.');
                      if (parts.length > 2) {
                        val = parts[0] + '.' + parts.slice(1).join('');
                      }
                      // Ако е само точка, я махаме
                      if (val === '.') val = '';
                      setNewOther({ ...newOther, amount: val });
                    }}
                    onBlur={(e) => {
                      const num = parseFloat(e.target.value);
                      if (!isNaN(num)) {
                        setNewOther({ ...newOther, amount: num.toFixed(2) });
                      } else {
                        setNewOther({ ...newOther, amount: '' });
                      }
                    }}
                  />
                </div>
                <div className="form-row">
                  <label>Описание:</label>
                  <input
                    type="text"
                    value={newOther.description}
                    onChange={(e) => setNewOther({ ...newOther, description: e.target.value })}
                    placeholder="Напр. Ремонт на асансьор"
                  />
                </div>
                <div className="add-other-actions">
                  <button type="button" className="cancel-btn" onClick={() => setShowAddOther(false)} disabled={savingOther}>
                    Отказ
                  </button>
                  <button type="button" className="save-btn" onClick={handleAddOther} disabled={savingOther}>
                    {savingOther ? 'Запазване...' : 'Запази'}
                  </button>
                </div>
              </div>
            )}
          </div>
          {/* История на месечните такси */}
          <div className="modal-section">
            <h3 className="modal-section-title">
              История на месечните такси за {apartmentData?.owner_name || `ап. ${apartment.ap_number || apartment.number}`}
            </h3>
            {loading ? (
              <Spinner size="small" />
            ) : history.monthly.length === 0 ? (
              <p className="no-payments">Няма записани месечни такси</p>
            ) : (
              <div className="table-wrapper">
                <table className="payments-table">
                  <thead>
                    <tr>
                      <th>Месец</th>
                      <th>Асанс.<br />такса</th>
                      <th>Асанс.<br />ток</th>
                      <th>Общ<br />ток</th>
                      <th>Фонд<br />Р.О.</th>
                      <th>Дом.<br />сис.</th>
                      <th>Хоно-<br />рар</th>
                      <th>Всичко</th>
                      <th>Статус</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.monthly.map((m) => (
                      <tr key={m.id} className={m.month === currentMonth ? 'current-month-row' : ''} >
                        <td className="history-month-label">
                          {shortMonthLabel(m.month).replace(/^(май|юни|юли) /u, '$1  ')}
                        </td>
                        {[
                          'elevator_fee',
                          'elevator_power',
                          'general_power',
                          'fund_ro',
                          'intercom',
                          'manager_fee'
                        ].map(field => (
                          <td
                            key={field}
                            className={`text-right ${m.status === 'paid' ||
                              m.partial_payments?.some(
                                payment => payment.fee_type === field
                              )
                              ? 'history-paid-fee'
                              : ''
                              }`}
                          >
                            {Number(m[field]).toFixed(2)}
                          </td>
                        ))}
                        <td className="text-right font-bold">
                          <button
                            type="button"
                            className="history-partial-payment-btn"
                            onClick={() => onOpenPartialPayment(
                              m,
                              modalRef.current?.scrollTop || 0
                            )}
                            title="Преглед и управление на плащанията"
                            disabled={!m.id || String(m.id).startsWith('empty-')}
                          >
                            {m.total_amount.toFixed(2)}
                          </button>

                          {m.status === 'partial' && (
                            <span className="history-partial-balance">
                              Ост. {Number(m.remaining_amount).toFixed(2)}
                            </span>
                          )}
                        </td>
                        <td>
                          <button
                            className={`status-btn ${m.status}`}
                            onClick={() => {
                              if (
                                m.status === 'partial' ||
                                m.partial_payments?.length > 0
                              ) {
                                onOpenPartialPayment(
                                  m,
                                  modalRef.current?.scrollTop || 0
                                );
                              } else {
                                toggleMonthlyStatus(m.id, m.status);
                              }
                            }}
                            disabled={!m.id || String(m.id).startsWith('empty-')}
                            title={
                              m.status === 'partial' ||
                                m.partial_payments?.length > 0
                                ? 'Управление на частични плащания'
                                : 'Промяна на статуса'
                            }
                          >
                            {m.status === 'paid'
                              ? 'Плат.'
                              : m.status === 'partial'
                                ? 'Част.'
                                : 'Непл.'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="modal-actions">
            <button className="close-btn" onClick={onClose}>Затвори</button>
            <button
              className="print-btn"
              onClick={() => setPrintReceipt(true)}
            >
              🖨️ Разписка за {monthLabel(currentMonth)}
            </button>
          </div>

          {/* Модал за нова парола */}
          {showResetModal && (
            <div className="reset-password-overlay">
              <div className="reset-password-modal">
                <h3>Паролата е нулирана</h3>
                <p className="reset-password-info">
                  Новата парола на ап. {apartment.ap_number || apartment.number}:
                </p>
                <div className="reset-password-value">{newPassword}</div>
                <p className="reset-password-note">
                  Запишете я и я предайте на живущия.
                </p>
                <div className="reset-password-actions">
                  <button
                    type="button"
                    className="save-btn"
                    onClick={() => setShowResetModal(false)}
                  >
                    Разбрах
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Потвърждение за нулиране */}
          {showResetConfirm && (
            <ConfirmModal
              title="Нулиране на парола"
              message={`Ще генерираме нова парола за ап. ${apartment.ap_number || apartment.number}.`}
              confirmText="Да, нулирай"
              cancelText="Отказ"
              confirmColor="danger"
              onConfirm={performResetPassword}
              onCancel={() => setShowResetConfirm(false)}
            />
          )}
          {deleteOtherConfirm && (
            <ConfirmModal
              title="Изтриване на разход"
              message="Сигурни ли сте, че искате да изтриете този разход?"
              confirmText="Да, изтрий"
              cancelText="Отказ"
              confirmColor="danger"
              onConfirm={performDeleteOther}
              onCancel={() => setDeleteOtherConfirm(null)}
            />
          )}
          {statusConfirm && (
            <ConfirmModal
              title="Връщане на статус"
              message="Сигурни ли сте, че искате да маркирате тази такса като НЕПЛАТЕНО?"
              confirmText="Да, върни"
              cancelText="Отказ"
              confirmColor="danger"
              onConfirm={() => {
                performToggleOtherStatus(statusConfirm.id, statusConfirm.currentStatus);
                setStatusConfirm(null);
              }}
              onCancel={() => setStatusConfirm(null)}
            />
          )}
          {monthlyStatusConfirm && (
            <ConfirmModal
              title="Връщане на статус"
              message="Сигурни ли сте, че искате да маркирате тази месечна такса като НЕПЛАТЕНО?"
              confirmText="Да, върни"
              cancelText="Отказ"
              confirmColor="danger"
              onConfirm={() => {
                performToggleMonthlyStatus(monthlyStatusConfirm.id, monthlyStatusConfirm.currentStatus);
                setMonthlyStatusConfirm(null);
              }}
              onCancel={() => setMonthlyStatusConfirm(null)}
            />
          )}
        </div>
      </div>
    </div>
  );
}