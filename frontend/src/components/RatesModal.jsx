import { useRef, useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../api.js';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import { useScrollLock } from '../hooks/useScrollLock.js';
import { monthLabel } from './i18n/translate.js';
import Spinner from './Spinner.jsx';
import './RatesModal.css';

const rateFields = [
  { key: 'elevator_fee_rate', label: 'Асансьорна такса' },
  { key: 'elevator_power_rate', label: 'Асансьорен ток' },
  { key: 'general_power_rate', label: 'Общ ток' },
  { key: 'fund_ro_rate', label: 'Фонд Р.О.' },
  { key: 'intercom_rate', label: 'Дом. сис.' },
  { key: 'manager_fee_rate', label: 'Хонорар' }
];

// Определяме текущия и следващия месец
function getMonths() {
  const currentMonth = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Sofia',
    year: 'numeric',
    month: '2-digit'
  }).format(new Date());

  const [year, month] = currentMonth.split('-').map(Number);

  const nextMonth = new Date(Date.UTC(year, month, 1))
    .toISOString()
    .slice(0, 7);

  return { currentMonth, nextMonth };
}

export default function RatesModal({ onClose, onSaved }) {
  const modalRef = useRef(null);
  const [activeTab, setActiveTab] = useState('change');
  const [currentRates, setCurrentRates] = useState(null);
  const [newRates, setNewRates] = useState({});
  const [initialRates, setInitialRates] = useState({});
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);

  const [{ currentMonth, nextMonth }] = useState(getMonths);
  useFocusTrap(modalRef, true);
  useScrollLock();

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

  useEffect(() => {
    let active = true;

    const loadRates = async () => {
      try {
        const [currentRes, nextRes, historyRes] =
          await Promise.all([
            api.get('/settings', {
              params: { month: currentMonth }
            }),
            api.get('/settings', {
              params: { month: nextMonth }
            }),
            api.get('/rates')
          ]);

        if (!active) return;

        setCurrentRates(currentRes.data);
        setHistory(historyRes.data);

        const values = {};

        rateFields.forEach(({ key }) => {
          values[key] = Number(nextRes.data[key]).toFixed(2);
        });

        setInitialRates({ ...values });
        setNewRates(values);

      } catch {
        if (!active) return;

        setLoadError(true);
        toast.error('Грешка при зареждане на тарифите');

      } finally {
        if (active) setLoading(false);
      }
    };

    loadRates();

    return () => {
      active = false;
    };
  }, [currentMonth, nextMonth]);
  // Проверка за валидност на тарифите
  const isValidRate = (rawValue) => {
    if (typeof rawValue !== 'string' || rawValue.trim() === '') {
      return false;
    }

    const value = Number(rawValue);

    return /^\d*(\.\d{0,2})?$/.test(rawValue) &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= 99.99;
  };

  // Проверка дали всички тарифи са валидни
  const allRatesValid = rateFields.every(({ key }) =>
    isValidRate(newRates[key])
  );

  // Проверка за действителни промени
  const hasChanges = rateFields.some(({ key }) =>
    Number(newRates[key]) !== Number(initialRates[key])
  );

  // Разрешаване на записването
  const canSave =
    !loading &&
    !loadError &&
    !saving &&
    allRatesValid &&
    hasChanges &&
    typeof onSaved === 'function';

  // Записване на новите тарифи
  const handleSaveRates = async () => {
    if (!canSave) return;

    const payload = {
      effective_month: nextMonth
    };

    rateFields.forEach(({ key }) => {
      payload[key] = Number(newRates[key]);
    });

    setSaving(true);

    try {
      const response = await api.post('/rates', payload);

      toast.success(
        response.data.message || 'Тарифите са запазени успешно!'
      );

      try {
        await onSaved();
      } catch {
        toast.error(
          'Тарифите са запазени, но таблицата не е обновена. Опреснете страницата.'
        );
      }

      onClose();

    } catch (err) {
      toast.error(
        err.response?.data?.error ||
        'Грешка при запазване на тарифите'
      );

    } finally {
      setSaving(false);
    }
  };
  // Подреждане на тарифните периоди
  const sortedHistory = [...history].sort((a, b) =>
    b.effective_month.localeCompare(a.effective_month)
  );

  // Действащи тарифи
  const activePeriod = sortedHistory.find(
    period => period.effective_month <= currentMonth
  );

  // Предстоящи тарифи
  const futurePeriods = sortedHistory.filter(
    period => period.effective_month > currentMonth
  );

  // Предишни тарифи
  const previousPeriods = sortedHistory.filter(
    period =>
      period.effective_month < currentMonth &&
      period.id !== activePeriod?.id
  );

  // Окончателна последователност
  const orderedHistory = [
    ...(activePeriod ? [activePeriod] : []),
    ...futurePeriods,
    ...previousPeriods
  ];

  // Определяне на статуса на тарифния период
  const getPeriodStatus = (period) => {
    if (period.id === activePeriod?.id) {
      return {
        label: 'Действащи тарифи',
        className: 'current'
      };
    }

    if (period.effective_month > currentMonth) {
      return {
        label: 'Предстоящи тарифи',
        className: 'future'
      };
    }

    return {
      label: 'Предишни тарифи',
      className: 'previous'
    };
  };

  return (
    <div className="modal-overlay">
      <div
        className="modal-content rates-modal"
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rates-modal-title"
      >
        <div className="modal-close-anchor">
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

        <div className="modal-header">
          <h2 id="rates-modal-title">Управление на тарифите</h2>
        </div>

        <div className="modal-body">

          <div className="rates-tabs">
            <button
              type="button"
              disabled={saving}
              className={activeTab === 'change' ? 'active' : ''}
              onClick={() => setActiveTab('change')}
            >
              Промяна на тарифите
            </button>

            <button
              type="button"
              disabled={saving}
              className={activeTab === 'history' ? 'active' : ''}
              onClick={() => setActiveTab('history')}
            >
              История на тарифите
            </button>
          </div>

          {loading ? (
            <Spinner size="small" />
          ) : loadError ? (
            <p>Тарифите не могат да бъдат заредени.</p>
          ) : activeTab === 'change' ? (
            <div className="rates-change-content">
              <p className="rates-effective-month">
                Ако промените тарифите, те ще влязат в сила от
                {' '}
                <strong>{monthLabel(nextMonth)}</strong>.
              </p>

              <div className="rates-edit-table-wrapper">
                <table className="rates-edit-table">
                  <thead>
                    <tr>
                      <th>Вид такса</th>
                      <th>Действаща (€)</th>
                      <th>Нова (€)</th>
                    </tr>
                  </thead>

                  <tbody>
                    {rateFields.map(({ key, label }) => (
                      <tr key={key}>
                        <td>{label}</td>

                        <td>
                          {Number(currentRates[key]).toFixed(2)}
                        </td>

                        <td>
                          <input
                            type="text"
                            inputMode="decimal"
                            disabled={saving}
                            value={newRates[key] ?? ''}
                            className={
                              newRates[key] === '' ||
                                Number(newRates[key]) !== Number(initialRates[key])
                                ? 'changed'
                                : Number(newRates[key]) !== Number(currentRates[key])
                                  ? 'scheduled'
                                  : ''
                            }
                            onChange={(e) => {
                              const value = e.target.value;

                              if (/^\d*(\.\d{0,2})?$/.test(value)) {
                                setNewRates(prev => ({
                                  ...prev,
                                  [key]: value
                                }));
                              }
                            }}
                            onBlur={(e) => {
                              const rawValue = e.target.value.trim();
                              const value = Number(rawValue);

                              setNewRates(prev => ({
                                ...prev,
                                [key]: rawValue !== '' &&
                                  Number.isFinite(value) &&
                                  value >= 0
                                  ? value.toFixed(2)
                                  : initialRates[key]
                              }));
                            }}
                            onFocus={(e) => e.target.select()}
                            aria-label={`Нова тарифа: ${label}`}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!allRatesValid && (
                <p className="rates-validation-error">
                  Въведете тарифи от 0 до 99.99 €.
                </p>
              )}
              <div className="rates-warning">
                <strong>Внимание!</strong>
                <p>
                  Неплатените задължения за бъдещи месеци ще бъдат
                  преизчислени по новите тарифи. Таксите за апартаментите с
                  изключения и корекции трябва да бъдат въведени ръчно.
                  Платените задължения няма да бъдат променени.
                </p>
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="cancel-btn"
                  onClick={onClose}
                  disabled={saving}
                >
                  Отказ
                </button>

                <button
                  type="button"
                  className="save-btn"
                  onClick={handleSaveRates}
                  disabled={!canSave}
                >
                  {saving ? 'Запазване...' : 'Запази тарифите'}
                </button>
              </div>
            </div>
          ) : (
            <div className="rates-history">

              {orderedHistory.length === 0 && (
                <p>Няма въведени тарифни периоди.</p>
              )}

              {orderedHistory.map(period => {
                const status = getPeriodStatus(period);

                return (
                  <div
                    key={period.id}
                    className="rates-history-period"
                  >
                    <div className="rates-period-header">
                      <span>
                        В сила от: {' '}
                        <strong>
                          {monthLabel(period.effective_month)}
                        </strong>
                      </span>

                      <span
                        className={`rates-period-status ${status.className}`}
                      >
                        {status.label}
                      </span>
                    </div>

                    <table className="rates-history-table">
                      <thead>
                        <tr>
                          <th>Вид такса</th>
                          <th>Тарифа (€)</th>
                        </tr>
                      </thead>

                      <tbody>
                        {rateFields.map(({ key, label }) => (
                          <tr key={key}>
                            <td>{label}</td>
                            <td>{Number(period[key]).toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    <div className="rates-period-note">
                      Хонорар: {' '}
                      <strong>
                        {period.manager_fee_per_person
                          ? 'на живущ'
                          : 'на апартамент'}
                      </strong>
                    </div>
                  </div>
                );
              })}
              <div className="modal-actions">
                <button
                  type="button"
                  className="cancel-btn"
                  onClick={onClose}
                  disabled={saving}
                >
                  Затвори
                </button>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}