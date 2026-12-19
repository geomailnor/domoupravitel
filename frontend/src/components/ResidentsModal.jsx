import { useState, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import api from '../api.js';
import { monthLabel } from './i18n/translate.js';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import { useScrollLock } from '../hooks/useScrollLock.js';
import './ResidentsModal.css';

const feeFields = [
  { key: 'elevator_fee', label: 'Асансьорна такса' },
  { key: 'elevator_power', label: 'Асансьорен ток' },
  { key: 'general_power', label: 'Общ ток' }
];

const round2 = (value) => Math.round(value * 100) / 100;

export default function ResidentsModal({
  charge,
  rates,
  onClose,
  onSaved
}) {
  const modalRef = useRef(null);

  const [newResidents, setNewResidents] = useState(
    String(charge.residents_count)
  );

  const [selectedFees, setSelectedFees] = useState(
    feeFields.map(fee => fee.key)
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

  const count = Number(newResidents);

  const validCount =
    /^\d+$/.test(newResidents) &&
    Number.isSafeInteger(count) &&
    count >= 0 &&
    count <= 9;

  // Стандартен брой плащащи асансьор
  const elevatorPayers = charge.default_pays_elevator
    ? count
    : 0;

  // Предварително изчисляване на стандартните такси
  const calculatedFees = {
    elevator_fee: count === 0
      ? (charge.floor >= 3
        ? Number(rates.elevator_fee_rate)
        : 0)
      : round2(elevatorPayers * rates.elevator_fee_rate),

    elevator_power: count === 0
      ? 0
      : round2(elevatorPayers * rates.elevator_power_rate),

    general_power: round2(count * rates.general_power_rate)
  };

  // Таксите без отметка запазват старите си стойности
  const previewFees = feeFields.map(fee => ({
    ...fee,
    oldAmount: Number(charge[fee.key]),
    newAmount: selectedFees.includes(fee.key)
      ? calculatedFees[fee.key]
      : Number(charge[fee.key])
  }));

  // Изчисляване на новото общо задължение
  const newTotal = round2(
    previewFees.reduce((sum, fee) => sum + fee.newAmount, 0) +
    Number(charge.fund_ro) +
    Number(charge.intercom) +
    Number(charge.manager_fee)
  );

  const validAmounts = [
    ...previewFees.map(fee => fee.newAmount),
    newTotal
  ].every(amount =>
    Number.isFinite(amount) &&
    amount >= 0 &&
    amount <= 99999999.99
  );

  const canSave =
    !saving &&
    validCount &&
    validAmounts &&
    count !== Number(charge.residents_count);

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
        `/charges/${charge.charge_id}`,
        {
          residents_count: count,
          recalculate_fees: selectedFees
        }
      );

      onSaved(res.data);
      onClose();
      toast.success('Броят на живущите е обновен!');
    } catch (err) {
      setError(
        err.response?.data?.error ||
        'Грешка при запазване на промените!'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-overlay">
      <div
        className="modal-content residents-modal"
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="residents-modal-title"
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
          <h2 id="residents-modal-title">
            Промяна на броя живущи
          </h2>
          <div className="residents-apartment-info">
            <strong>Апартамент №{charge.ap_number}</strong>
            <span>{monthLabel(charge.month)}</span>
          </div>

          <form onSubmit={handleSave}>
            <div className="residents-count-row">
              <div>
                <span>Досегашен брой</span>
                <strong>{charge.residents_count}</strong>
              </div>

              <div>
                <label htmlFor="new-residents">
                  Нов брой живущи
                </label>

                <input
                  id="new-residents"
                  type="text"
                  inputMode="numeric"
                  value={newResidents}
                  disabled={saving}
                  autoFocus
                  title="Допустим брой живущи: от 0 до 9"
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => {
                    if (/^[0-9]?$/.test(e.target.value)) {
                      setNewResidents(e.target.value);
                    }
                  }}
                />
              </div>
            </div>

            <h4>Кои такси да се преизчислят?</h4>

            <table className="residents-fees-table">
              <thead>
                <tr>
                  <th>Вид такса</th>
                  <th>Стара (€)</th>
                  <th>Нова (€)</th>
                </tr>
              </thead>

              <tbody>
                {previewFees.map(fee => (
                  <tr key={fee.key}>
                    <td>
                      <label>
                        <input
                          type="checkbox"
                          checked={selectedFees.includes(fee.key)}
                          onChange={() => toggleFee(fee.key)}
                          disabled={saving}
                        />
                        {fee.label}
                      </label>
                    </td>

                    <td>{fee.oldAmount.toFixed(2)}</td>

                    <td
                      className={
                        validCount &&
                          fee.newAmount !== fee.oldAmount
                          ? 'residents-changed-amount'
                          : ''
                      }
                    >
                      {validCount
                        ? fee.newAmount.toFixed(2)
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <p className="residents-hint">
              Таксите без отметка запазват досегашната си
              стойност.
            </p>

            <div className="residents-totals">
              <div>
                <span>Старо задължение</span>
                <strong>
                  {Number(charge.total_amount).toFixed(2)} €
                </strong>
              </div>

              <div>
                <span>Ново задължение</span>
                <strong
                  className={
                    validCount &&
                      newTotal !== Number(charge.total_amount)
                      ? 'residents-changed-amount'
                      : ''
                  }
                >
                  {validCount && validAmounts
                    ? `${newTotal.toFixed(2)} €`
                    : '—'}
                </strong>
              </div>
            </div>

            <p className="residents-info">
              Промените в начисленията се отнасят само
              за избрания месец.
            </p>

            {error && (
              <p className="residents-error" role="alert">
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