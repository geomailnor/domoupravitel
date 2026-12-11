import { useState, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import api from '../api.js';
import { monthLabel } from './i18n/translate.js';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import { useScrollLock } from '../hooks/useScrollLock.js';
import './PartialPaymentModal.css';

const feeFields = [
  { key: 'elevator_fee', label: 'Асансьорна такса' },
  { key: 'elevator_power', label: 'Асансьорен ток' },
  { key: 'general_power', label: 'Общ ток' },
  { key: 'fund_ro', label: 'Фонд Р.О.' },
  { key: 'intercom', label: 'Дом. сис.' },
  { key: 'manager_fee', label: 'Хонорар' }
];

const round2 = (value) => Math.round(value * 100) / 100;

const formatDate = (value) => {
  if (!value) return '—';

  return new Date(value).toLocaleDateString('bg-BG', {
    timeZone: 'Europe/Sofia',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).replace(/\s*г\.$/u, '');
};

export default function PartialPaymentModal({
  charge,
  onClose,
  onSaved
}) {
  const modalRef = useRef(null);

  const existingPayments = charge.partial_payments || [];

  const initialPaidFees = existingPayments.map(
    payment => payment.fee_type
  );

  const [selectedFees, setSelectedFees] = useState(
    initialPaidFees
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useFocusTrap(modalRef, true);
  useScrollLock();

  // Затваряне с Escape
  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKey);

    return () => {
      document.removeEventListener('keydown', handleKey);
    };
  }, [onClose, saving]);

  // Стандартно платените задължения не се редактират тук
  const standardPaid =
    charge.status === 'paid' &&
    existingPayments.length === 0;

  // Подготвяме шестте пера
  const fees = feeFields.map(fee => ({
    ...fee,
    amount: Number(charge[fee.key]),
    payment: existingPayments.find(
      payment => payment.fee_type === fee.key
    )
  }));

  const totalAmount = Number(charge.total_amount);

  // Предварително изчисляване на платената сума
  const paidAmount = standardPaid
    ? totalAmount
    : round2(
      fees.reduce((sum, fee) =>
        sum + (
          selectedFees.includes(fee.key)
            ? fee.amount
            : 0
        ), 0)
    );

  const remainingAmount = round2(
    totalAmount - paidAmount
  );

  // Проверка дали има промяна в отметките
  const hasChanges =
    selectedFees.length !== initialPaidFees.length ||
    selectedFees.some(
      field => !initialPaidFees.includes(field)
    );

  const canSave =
    !saving &&
    !standardPaid &&
    hasChanges;

  const toggleFee = (field) => {
    setSelectedFees(prev =>
      prev.includes(field)
        ? prev.filter(item => item !== field)
        : [...prev, field]
    );
  };

  const handleSave = async (e) => {
    e.preventDefault();

    if (!canSave) return;

    setSaving(true);
    setError('');

    try {
      const res = await api.put(
        `/charges/${charge.charge_id ?? charge.id}/partial-payments`,
        {
          paid_fees: selectedFees
        }
      );

      onSaved(res.data);
      onClose();
      toast.success('Плащанията са обновени!');
    } catch (err) {
      setError(
        err.response?.data?.error ||
        'Грешка при запазване на плащанията!'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div
        className="modal-content partial-payment-modal"
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="partial-payment-modal-title"
      >
        <div className="modal-header">
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            disabled={saving}
            title="Затвори"
            aria-label="Затвори"
          >
            ×
          </button>
        </div>

        <div className="modal-body">
          <h2 id="partial-payment-modal-title">
            Частично плащане
          </h2>

          <div className="partial-payment-apartment-info">
            <strong>
              Апартамент №{charge.ap_number}
            </strong>
            <span>{monthLabel(charge.month)}</span>
          </div>

          <form onSubmit={handleSave}>
            <h4>Отбележете платените такси:</h4>

            <table className="partial-payment-table">
              <thead>
                <tr>
                  <th>Вид такса</th>
                  <th>Сума (€)</th>
                  <th>Дата</th>
                </tr>
              </thead>

              <tbody>
                {fees.map(fee => {
                  const isPaid =
                    fee.amount > 0 &&
                    (
                      standardPaid ||
                      selectedFees.includes(fee.key)
                    );

                  const paymentDate = !isPaid
                    ? '—'
                    : standardPaid
                      ? formatDate(charge.paid_at)
                      : fee.payment
                        ? formatDate(fee.payment.paid_at)
                        : 'При запис';

                  return (
                    <tr
                      key={fee.key}
                      className={
                        isPaid
                          ? 'partial-payment-paid'
                          : ''
                      }
                    >
                      <td>
                        <label>
                          <input
                            type="checkbox"
                            checked={isPaid}
                            onChange={() =>
                              toggleFee(fee.key)
                            }
                            disabled={
                              saving ||
                              standardPaid ||
                              fee.amount <= 0
                            }
                          />
                          {fee.label}
                        </label>
                      </td>

                      <td>{fee.amount.toFixed(2)}</td>

                      <td>{paymentDate}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <p className="partial-payment-hint">
              {standardPaid
                ? 'Преглед на извършеното плащане.'
                : 'Поставете отметка за плащане или я премахнете за отмяна на плащането.'}
            </p>

            <div className="partial-payment-totals">
              <div>
                <span>Общо</span>
                <strong>
                  {totalAmount.toFixed(2)} €
                </strong>
              </div>

              <div>
                <span>Платено</span>
                <strong className="partial-payment-paid">
                  {paidAmount.toFixed(2)} €
                </strong>
              </div>

              <div>
                <span>Остава</span>
                <strong
                  className={
                    remainingAmount > 0
                      ? 'partial-payment-remaining'
                      : 'partial-payment-paid'
                  }
                >
                  {remainingAmount.toFixed(2)} €
                </strong>
              </div>
            </div>

            <p className="partial-payment-info">
              {standardPaid
                ? 'Задължението е платено по стандартния начин.'
                : 'След първото плащане начислените такси и броят живущи не могат да се редактират.'}
            </p>

            {error && (
              <p
                className="partial-payment-error"
                role="alert"
              >
                {error}
              </p>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="cancel-btn"
                onClick={onClose}
                disabled={saving}
              >
                Затвори
              </button>

              <button
                type="submit"
                className="save-btn"
                disabled={!canSave}
              >
                {saving ? 'Запазване...' : 'Запази'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}