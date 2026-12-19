import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useScrollLock } from '../hooks/useScrollLock.js';
import toast from 'react-hot-toast';
import api from '../api.js';
import { useAuth } from '../useAuth.js';
import Spinner from '../components/Spinner.jsx';
import ChargeDetailsModal from '../components/ChargeDetailsModal.jsx';
import { monthLabel, shortMonthLabel } from '../components/i18n/translate.js';
import BulkPaymentModal from '../components/BulkPaymentModal.jsx';
import ProfileModal from '../components/ProfileModal.jsx';
import HelpModal from '../components/HelpModal.jsx';
import SetupQuestionModal from '../components/SetupQuestionModal.jsx';
import PrintMonthlyReport from '../components/PrintMonthlyReport.jsx';
import ExpensesModal from '../components/ExpensesModal.jsx';
import EditableCell from '../components/EditableCell.jsx';
import AllOtherChargesModal from '../components/AllOtherChargesModal.jsx';
import ManualIncomesModal from '../components/ManualIncomesModal.jsx';
import RatesModal from '../components/RatesModal.jsx';
import ResidentsModal from '../components/ResidentsModal.jsx';
import PartialPaymentModal from '../components/PartialPaymentModal.jsx';
import ConfirmModal from '../components/ConfirmModal.jsx';
import MessagesModal from '../components/MessagesModal.jsx';
import './Dashboard.css';
import './AdminDashboard.css';

export default function AdminDashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [charges, setCharges] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [floorFilter, setFloorFilter] = useState('');
  const [selectedCharge, setSelectedCharge] = useState(null);
  const [selectedResidentsCharge, setSelectedResidentsCharge] = useState(null);
  const [selectedPartialCharge, setSelectedPartialCharge] = useState(null);
  const [returnToDetails, setReturnToDetails] = useState(null);
  const [detailsScrollTop, setDetailsScrollTop] = useState(0);
  const [startMonth, setStartMonth] = useState('');
  const [rates, setRates] = useState(null);
  const [showMessages, setShowMessages] = useState(false);
  const [messageApartment, setMessageApartment] = useState(null);

  const [currentMonth, setCurrentMonth] = useState(() => {
    const now = new Date();
    const year = now.getFullYear();
    // const year = 2028;
    const month = String(now.getMonth() + 1).padStart(2, '0');
    return `${year}-${month}`;
  });
  const [showMonthlyReport, setShowMonthlyReport] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showRatesModal, setShowRatesModal] = useState(false);
  const now = new Date();
  const todayMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const isPastMonth = currentMonth < todayMonth;
  const [unlockedMonth, setUnlockedMonth] = useState(null);
  const [showUnlockConfirm, setShowUnlockConfirm] = useState(false);
  useScrollLock(showUnlockConfirm);
  const isMonthLocked = isPastMonth && unlockedMonth !== currentMonth;
  const monthLockTitle = !isPastMonth
    ? 'Редакцията е разрешена'
    : isMonthLocked
      ? 'Отключи за редактиране на неплатените'
      : 'Заключи редактирането';
  const [unpaidOthers, setUnpaidOthers] = useState([]);
  const [showExpensesModal, setShowExpensesModal] = useState(false);
  const [showAllOther, setShowAllOther] = useState(false);
  const [showManualIncomes, setShowManualIncomes] = useState(false); // <-- НОВО
  const [showSetupQuestion, setShowSetupQuestion] = useState(
    () => localStorage.getItem('domoupravitel_needs_question') === 'true'
  );
  const handleMonthLock = () => {
    if (!isPastMonth) {
      toast(
        'За текущия и бъдещите месеци е разрешена редакцията на сумите и броя живущи при неплатени задължения. Миналите месеци са заключени по подразбиране, но могат временно да бъдат отключени.',
        {
          icon: 'ℹ️',
          duration: 3000,
          removeDelay: 1500,
          id: 'month-lock-info',
          style: {
            alignItems: 'flex-start'
          }
        }
      );

      return;
    }

    if (isMonthLocked) {
      setShowUnlockConfirm(true);
    } else {
      setUnlockedMonth(null);
    }
  };
  // Зареждане на начисленията, настройките и тарифите
  const loadDashboardData = useCallback(async (isActive = () => true) => {
    try {
      setLoading(true);
      setRates(null);

      const [chargesRes, apartmentsRes, settingsRes] =
        await Promise.all([
          api.get(`/charges?month=${currentMonth}`),
          api.get('/apartments'),
          api.get('/settings', {
            params: { month: currentMonth }
          })
        ]);

      if (!isActive()) return;

      // Свързваме начисленията с ID на апартаментите
      const apartmentsMap = {};

      apartmentsRes.data.forEach(apt => {
        apartmentsMap[apt.number] = apt.id;
      });

      const chargesWithApId = chargesRes.data.map(charge => ({
        ...charge,
        ap_id: apartmentsMap[charge.ap_number] || null
      }));

      setCharges(chargesWithApId);
      setStartMonth(settingsRes.data.start_month || '');
      setRates(settingsRes.data);

    } catch (err) {
      if (!isActive()) return;
      throw err;

    } finally {
      if (isActive()) {
        setLoading(false);
      }
    }
  }, [currentMonth]);

  // Зареждане при отваряне и смяна на месеца
  useEffect(() => {
    let active = true;

    const timer = setTimeout(() => {
      loadDashboardData(() => active).catch(err => {
        if (!active) return;

        toast.error(
          err.response?.data?.error || 'Грешка при зареждане'
        );
      });
    }, 0);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [loadDashboardData]);

  // Зареждане на неплатените допълнителни такси
  useEffect(() => {
    const loadUnpaidOthers = async () => {
      try {
        const res = await api.get('/payments/other-unpaid');
        setUnpaidOthers(res.data);
      } catch {
        // Игнорираме грешката, за да не пречи
      }
    };

    loadUnpaidOthers();
  }, [currentMonth]);
  // Генериране на предложения според тарифите за избрания месец
  const getRateSuggestions = (field, multipliers = [1]) => {
    if (!rates || rates[field] == null) {
      return [];
    }

    const rate = Number(rates[field]);

    if (!Number.isFinite(rate)) {
      return [];
    }

    return [...new Set(
      multipliers.map(n => (rate * n).toFixed(2))
    )];
  };
  const handleLogout = () => {
    logout();
    toast.success('Излязохте успешно');
    navigate('/login');
  };

  // Инлайн запазване на промяна
  const handleInlineSave = async (chargeId, field, newValue) => {
    if (isMonthLocked && field !== 'owner_name') {
      toast.error('Месецът е заключен за редактиране!');
      return;
    }

    const oldCharges = [...charges];
    setCharges((prev) =>
      prev.map((c) => (c.charge_id === chargeId ? { ...c, [field]: newValue } : c))
    );

    try {
      const payload = {};
      if (field === 'owner_name') payload.owner_name = newValue; // <-- Ново
      if (field === 'elevator_fee') payload.elevator_fee = newValue;
      if (field === 'elevator_power') payload.elevator_power = newValue;
      if (field === 'fund_ro') payload.fund_ro = newValue;
      if (field === 'general_power') payload.general_power = newValue;
      if (field === 'intercom') payload.intercom = newValue;
      if (field === 'manager_fee') payload.manager_fee = newValue;
      const res = await api.put(`/charges/${chargeId}`, payload);

      setCharges((prev) =>
        prev.map((c) => (c.charge_id === chargeId ? { ...c, ...res.data } : c))
      );
      toast.success('Запазено', { duration: 1000 });
    } catch {
      setCharges(oldCharges);
      toast.error('Грешка при запазване');
    }
  };
  const filteredCharges = charges.filter((charge) => {
    if (floorFilter && charge.floor !== parseInt(floorFilter, 10)) {
      return false;
    }
    const term = searchTerm.toLowerCase().trim();
    if (!term) return true;

    if (/^\d+$/.test(term)) {
      return charge.ap_number === parseInt(term, 10);
    }
    const nameMatch = (charge.owner_name || '').toLowerCase().includes(term);
    return nameMatch;
  });

  const clearFilters = () => {
    setSearchTerm('');
    setFloorFilter('');
  };
  // Проверка дали отделно перо е платено
  const isFeePaid = (charge, field) => {
    if (charge.status === 'paid') return true;

    return charge.partial_payments?.some(
      payment => payment.fee_type === field
    ) ?? false;
  };
  const calculateTotals = () => {
    const totals = {
      elevator_fee: 0,
      elevator_power: 0,
      general_power: 0,
      fund_ro: 0,
      intercom: 0,
      manager_fee: 0,
      total_amount: 0
    };

    filteredCharges.forEach(charge => {
      if (charge.status === 'paid') return;

      Object.keys(totals).forEach(field => {
        if (field === 'total_amount') return;

        if (!isFeePaid(charge, field)) {
          const amount = Number(charge[field] || 0);

          totals[field] += amount;
          totals.total_amount += amount;
        }
      });
    });

    return totals;
  };
  const calculatePaidTotals = () => {
    const totals = {
      elevator_fee: 0,
      elevator_power: 0,
      general_power: 0,
      fund_ro: 0,
      intercom: 0,
      manager_fee: 0,
      total_amount: 0
    };

    filteredCharges.forEach(charge => {
      if (charge.status === 'paid') {
        Object.keys(totals).forEach(field => {
          totals[field] += Number(charge[field] || 0);
        });
      } else if (charge.status === 'partial') {
        charge.partial_payments?.forEach(payment => {
          if (
            payment.fee_type !== 'total_amount' &&
            Object.hasOwn(totals, payment.fee_type)
          ) {
            const amount = Number(payment.amount || 0);

            totals[payment.fee_type] += amount;
            totals.total_amount += amount;
          }
        });
      }
    });

    return totals;
  };
  const unpaidTotals = calculateTotals();
  const paidTotals = calculatePaidTotals();

  return (
    <div className="dashboard admin-dashboard">
      <header>
        <h1>Панел на домоуправителя</h1>
        <span className="hello-admin">Здравей, {user?.username}!</span>
        <div>
          <button
            type="button"
            className="help-btn rates-btn"
            onClick={() => setShowRatesModal(true)}
            title="Промяна на таксите и история"
          >
            Тарифи
          </button>
          <button className="help-btn" onClick={() => setShowHelp(true)} title="Помощ">
            Помощ
          </button>
          <button className="change-username-btn" onClick={() => setShowProfile(true)} title="Профил">
            Профил
          </button>
          <button onClick={handleLogout} title="Изход от системата">
            Изход
          </button>
        </div>
      </header>

      <main>
        <div className='main-header'>
          <h2>Апартаменти</h2>
          {startMonth && (
            <div className="start-month-info">
              <span className="full-text">Следим от: <strong>{monthLabel(startMonth)}</strong></span>
              <span className="short-text">от <strong>{shortMonthLabel(startMonth)}</strong></span>            </div>
          )}
          <div className="header-controls">
            <div className="month-year-selector">
              <select
                value={currentMonth.split('-')[0]}
                onChange={(e) => {
                  const newYear = e.target.value;
                  const currentYear = new Date().getFullYear();
                  // Ако избираме текущата година, запазваме месеца.
                  // Ако избираме друга година, слагаме януари (или текущия месец, ако е същата).
                  const newMonth = (parseInt(newYear) === currentYear)
                    ? currentMonth.split('-')[1]
                    : '01';
                  setUnlockedMonth(null);
                  setCurrentMonth(`${newYear}-${newMonth}`);
                }}
                className="year-selector"
              >
                {(() => {
                  const currentYear = new Date().getFullYear();
                  const startYear = startMonth ? parseInt(startMonth.split('-')[0], 10) : currentYear;
                  const years = [];
                  for (let y = startYear; y <= currentYear + 1; y++) {
                    years.push(y);
                  }
                  return years.map(year => (
                    <option key={year} value={year}>{year}</option>
                  ));
                })()}
              </select>
              <select
                value={currentMonth.split('-')[1]}
                onChange={(e) => {
                  const currentYear = currentMonth.split('-')[0];
                  setUnlockedMonth(null);
                  setCurrentMonth(`${currentYear}-${e.target.value}`);
                }}
                className="month-selector-input"
              >
                <option value="01">Яну.</option>
                <option value="02">Фев.</option>
                <option value="03">Мар.</option>
                <option value="04">Апр.</option>
                <option value="05">Май</option>
                <option value="06">Юни</option>
                <option value="07">Юли</option>
                <option value="08">Авг.</option>
                <option value="09">Сеп.</option>
                <option value="10">Окт.</option>
                <option value="11">Ное.</option>
                <option value="12">Дек.</option>
              </select>
            </div>
            <button
              type="button"
              className="report-btn"
              onClick={() => setShowMonthlyReport(true)}
              title="Месечен отчет"
            >
              📊<span className="btn-text"> Месечен отчет</span>
            </button>
          </div>

        </div>
        <div className="filters-row">
          <input
            type="text"
            placeholder="Търсене по номер или име..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="search-input"
          />

          <select
            value={floorFilter}
            onChange={(e) => setFloorFilter(e.target.value)}
            className="floor-select"
          >
            <option value="">Всички етажи</option>
            {Array.from({ length: 15 }, (_, i) => i + 1).map((f) => (
              <option key={f} value={f}>Етаж {f}</option>
            ))}
          </select>
          {(floorFilter || searchTerm) && (
            <button type="button" onClick={clearFilters} className="clear-filters-btn on-mobile-btn">
              Изчисти филтрите
            </button>
          )}
          <div className="action-buttons-group">
            <button
              type="button"
              onClick={() => setShowBulkModal(true)}
              className="bulk-btn"
              title="Бързо въвеждане на плащания"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="#f39c12">
                <path d="M7 2h9l-2 7h5l-9 13h-1l1.5-9H5l3-11z" />
              </svg>
              Бързо въвеждане
            </button>
            <button
              type="button"
              onClick={() => setShowExpensesModal(true)}
              className="expenses-btn"
              title="Разходи на блока"
            >Разходи</button>
          </div>
        </div>

        {!loading && searchTerm && filteredCharges.length === 0 && (
          <div className="no-results">Няма намерени апартаменти</div>
        )}
        {!loading && (
          <div className="table-title-row">
            <h3 className="current-month-title">
              Таблица за <span className="highlighted-month">
                <strong>{monthLabel(currentMonth)}</strong>
              </span>

              <button
                type="button"
                className={`month-lock-btn ${!isPastMonth
                  ? 'unlocked'
                  : isMonthLocked
                    ? 'locked'
                    : 'temporarily-unlocked'}`}
                title={monthLockTitle}
                aria-label={monthLockTitle}
                onClick={handleMonthLock}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="26"
                  height="26"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="4" y="11" width="16" height="10" rx="2" />
                  <path d={isMonthLocked
                    ? 'M7 11V7a5 5 0 0 1 10 0v4'
                    : 'M7 11V7a5 5 0 0 1 9-3'}
                  />
                  <path d="M12 15v2" />
                </svg>
              </button>
            </h3>
            <div className="title-buttons-group">
              <button
                type="button"
                onClick={() => setShowMessages(true)}
                className="messages-btn"
                title="Съобщение до всички"
                aria-label="Съобщение до всички"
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
              <button
                className="all-other-btn"
                onClick={() => setShowAllOther(true)}
              >
                Покажи доп. такси
              </button>
              <button
                className="incomes-btn"
                onClick={() => setShowManualIncomes(true)}
              >
                Приходи
              </button>
            </div>
          </div>
        )}
        {loading ? (
          <Spinner />
        ) : (

          <div className="table-wrapper">
            <table className={`apartments-table ${isMonthLocked ? 'month-locked' : ''}`}>
              <thead>
                <tr>
                  <th>Ет.</th>
                  <th>Ап.№</th>
                  <th>Собственик</th>
                  <th>Бр.<br />жив.</th>
                  <th>Асанс.<br />такса</th>
                  <th>Асанс.<br />ток</th>
                  <th>Общ<br />ток</th>
                  <th>Фонд<br />Р.О.</th>
                  <th>Дом.<br />сис.</th>
                  <th>Хоно-<br />рар</th>
                  <th>Всичко</th>
                  <th>Още</th>
                  <th>Бележки</th>
                </tr>
              </thead>
              <tbody>
                {filteredCharges.map((charge) => (
                  <tr key={charge.charge_id} data-charge-status={charge.status}>
                    <td>{charge.floor}</td>
                    <td><strong>{charge.ap_number}</strong></td>
                    <td
                      title={charge.owner_name || ''}
                      className={`owner-cell ${charge.status === 'unpaid'
                        ? 'unpaid-name'
                        : charge.status === 'partial'
                          ? 'partial-name'
                          : ''
                        }`}
                      onClick={() => setSelectedCharge(charge)}
                    >
                      {charge.owner_name || '—'}
                    </td>
                    <td className="text-center">
                      <button
                        type="button"
                        className="residents-edit-btn"
                        onClick={() => setSelectedResidentsCharge(charge)}
                        disabled={
                          isMonthLocked ||
                          charge.status === 'paid' ||
                          charge.status === 'partial' ||
                          charge.month < '2026-05' ||
                          charge.month !== currentMonth ||
                          !rates
                        }
                        title={
                          isMonthLocked
                            ? 'Месецът е заключен за редактиране!'
                            : charge.status === 'paid'
                              ? 'Задължението е платено!'
                              : charge.status === 'partial'
                                ? 'Задължението е частично платено!'
                                : charge.month < '2026-05'
                                  ? 'Броят на живущите не може да се редактира за този месец!'
                                  : 'Промяна на броя живущи'
                        }
                      >
                        {charge.residents_count}
                      </button>
                    </td>
                    <td className={`text-right ${isFeePaid(charge, 'elevator_fee') ? 'paid-fee-cell' : ''}`}>
                      <EditableCell
                        value={Number(charge.elevator_fee).toFixed(2)}
                        maxAmount={99.99}
                        onSave={(val) => handleInlineSave(charge.charge_id, 'elevator_fee', val)}
                        disabled={
                          isMonthLocked ||
                          charge.status === 'paid' ||
                          charge.status === 'partial'
                        }
                        isNumeric={true}
                        align="right"
                        suggestions={getRateSuggestions('elevator_fee_rate', [1, 2, 3, 4])}
                      />
                    </td>

                    <td className={`text-right ${isFeePaid(charge, 'elevator_power') ? 'paid-fee-cell' : ''}`}>
                      <EditableCell
                        value={Number(charge.elevator_power).toFixed(2)}
                        maxAmount={99.99}
                        onSave={(val) => handleInlineSave(charge.charge_id, 'elevator_power', val)}
                        disabled={
                          isMonthLocked ||
                          charge.status === 'paid' ||
                          charge.status === 'partial'
                        }
                        isNumeric={true}
                        align="right"
                        suggestions={getRateSuggestions('elevator_power_rate', [1, 2, 3, 4])}
                      />
                    </td>

                    {/* Общ ток */}
                    <td className={`text-right ${isFeePaid(charge, 'general_power') ? 'paid-fee-cell' : ''}`}>
                      <EditableCell
                        value={Number(charge.general_power).toFixed(2)}
                        maxAmount={99.99}
                        onSave={(val) => handleInlineSave(charge.charge_id, 'general_power', val)}
                        disabled={
                          isMonthLocked ||
                          charge.status === 'paid' ||
                          charge.status === 'partial'
                        }
                        isNumeric={true}
                        align="right"
                        requireDoubleClick={true}
                        suggestions={getRateSuggestions('general_power_rate', [1, 2, 3, 4])}
                      />
                    </td>

                    {/* Фонд Р.О. */}
                    <td className={`text-right ${isFeePaid(charge, 'fund_ro') ? 'paid-fee-cell' : ''}`}>
                      <EditableCell
                        value={Number(charge.fund_ro).toFixed(2)}
                        maxAmount={99.99}
                        onSave={(val) => handleInlineSave(charge.charge_id, 'fund_ro', val)}
                        disabled={
                          isMonthLocked ||
                          charge.status === 'paid' ||
                          charge.status === 'partial'
                        }
                        isNumeric={true}
                        align="right"
                        suggestions={getRateSuggestions('fund_ro_rate')}
                      />
                    </td>

                    {/* Дом. сис. */}
                    <td className={`text-right ${isFeePaid(charge, 'intercom') ? 'paid-fee-cell' : ''}`}>
                      <EditableCell
                        value={Number(charge.intercom).toFixed(2)}
                        maxAmount={99.99}
                        onSave={(val) => handleInlineSave(charge.charge_id, 'intercom', val)}
                        disabled={
                          isMonthLocked ||
                          charge.status === 'paid' ||
                          charge.status === 'partial'
                        }
                        isNumeric={true}
                        align="right"
                        suggestions={getRateSuggestions('intercom_rate', [0, 1])}
                      />
                    </td>

                    {/* Хонорар */}
                    <td className={`text-right ${isFeePaid(charge, 'manager_fee') ? 'paid-fee-cell' : ''}`}>
                      <EditableCell
                        value={Number(charge.manager_fee).toFixed(2)}
                        maxAmount={99.99}
                        onSave={(val) => handleInlineSave(charge.charge_id, 'manager_fee', val)}
                        disabled={
                          isMonthLocked ||
                          charge.status === 'paid' ||
                          charge.status === 'partial'
                        }
                        isNumeric={true}
                        align="right"
                        suggestions={getRateSuggestions(
                          'manager_fee_rate',
                          rates?.manager_fee_per_person
                            ? [0, 1, 2, 3, 4]
                            : [0, 1]
                        )}
                      />
                    </td>

                    <td className="text-right font-bold">
                      <button
                        type="button"
                        className="partial-payment-btn"
                        onClick={() => setSelectedPartialCharge(charge)}
                        title="Преглед и управление на плащанията"
                      >
                        {Number(charge.total_amount).toFixed(2)}
                      </button>

                      {charge.status === 'partial' && (
                        <span className="partial-payment-balance">
                          Ост. {Number(charge.remaining_amount).toFixed(2)}
                        </span>
                      )}
                    </td>

                    <td className="text-center">
                      <button
                        className={`details-btn ${unpaidOthers.includes(charge.ap_number) ? 'has-debt' : ''}`}
                        onClick={() => setSelectedCharge(charge)}
                        title="Виж парола и история"
                      >
                        Подр.
                        {unpaidOthers.includes(charge.ap_number) && <span className="debt-indicator">!</span>}
                      </button>
                    </td>

                    <td className="notes-cell" title={charge.notes || ''}>
                      {charge.notes || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="totals-row">
                  <td colSpan="4" className="totals-label">
                    Общо (за плащане):
                  </td>

                  {[
                    'elevator_fee',
                    'elevator_power',
                    'general_power',
                    'fund_ro',
                    'intercom',
                    'manager_fee',
                    'total_amount'
                  ].map(field => {
                    const amount = unpaidTotals[field].toFixed(2);

                    return (
                      <td key={field} className="text-right font-bold">
                        {amount !== '0.00' ? amount : '—'}
                      </td>
                    );
                  })}

                  <td></td>
                  <td></td>
                </tr>

                <tr className="totals-row paid-row">
                  <td colSpan="4" className="totals-label paid-label">
                    Реално платено:
                  </td>

                  {[
                    'elevator_fee',
                    'elevator_power',
                    'general_power',
                    'fund_ro',
                    'intercom',
                    'manager_fee',
                    'total_amount'
                  ].map(field => {
                    const amount = paidTotals[field].toFixed(2);

                    return (
                      <td key={field} className="text-right font-bold paid-amount">
                        {amount !== '0.00' ? amount : '—'}
                      </td>
                    );
                  })}

                  <td></td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {showUnlockConfirm && (
          <ConfirmModal
            title="Отключване за редактиране"
            message={
              <>
                Желаете ли да разрешите редактирането на месечните
                начисления за <strong>{monthLabel(currentMonth)}</strong>?
                <br /><br />
                За въвеждане на плащания не е необходимо
                да отключвате месеца.
              </>
            }
            confirmText="Отключи"
            cancelText="Отказ"
            confirmColor="primary"
            onConfirm={() => {
              setUnlockedMonth(currentMonth);
              setShowUnlockConfirm(false);
            }}
            onCancel={() => setShowUnlockConfirm(false)}
          />
        )}
        {selectedCharge && !showMessages && (
          <ChargeDetailsModal
            apartment={selectedCharge}
            currentMonth={currentMonth}
            initialScrollTop={detailsScrollTop}
            onOpenMessages={(apt, scrollTop) => {
              setDetailsScrollTop(scrollTop);
              setMessageApartment({
                id: apt.id,
                number: apt.number
              });
              setShowMessages(true);
            }}
            onClose={() => {
              setSelectedCharge(null);
              setDetailsScrollTop(0);
            }}
            onOpenPartialPayment={(monthlyCharge, scrollTop) => {
              setDetailsScrollTop(scrollTop);
              setReturnToDetails(selectedCharge);

              setSelectedPartialCharge({
                ...monthlyCharge,
                charge_id: monthlyCharge.id,
                ap_number: selectedCharge.ap_number
              });

              setSelectedCharge(null);
            }}
            onUpdate={async () => {
              // Презареждаме charges
              const res = await api.get(`/charges?month=${currentMonth}`);
              const apartmentsRes = await api.get('/apartments');
              const apartmentsMap = {};
              apartmentsRes.data.forEach(apt => { apartmentsMap[apt.number] = apt.id; });

              const updatedCharges = res.data.map(charge => ({
                ...charge,
                ap_id: apartmentsMap[charge.ap_number] || null
              }));

              setCharges(updatedCharges);

              // ⭐ Обновяваме и selectedCharge с новите данни
              const updatedSelected = updatedCharges.find(c => c.charge_id === selectedCharge.charge_id);
              if (updatedSelected) setSelectedCharge(updatedSelected);

              // ⭐ НОВО: Презареждаме и неплатените other разходи
              const othersRes = await api.get('/payments/other-unpaid');
              setUnpaidOthers(othersRes.data);
            }}
          />
        )}
        {showBulkModal && (
          <BulkPaymentModal
            currentMonth={currentMonth}
            onClose={() => setShowBulkModal(false)}
            onUpdate={async () => {
              // Презареждаме charges
              const res = await api.get(`/charges?month=${currentMonth}`);
              const apartmentsRes = await api.get('/apartments');
              const apartmentsMap = {};
              apartmentsRes.data.forEach(apt => { apartmentsMap[apt.number] = apt.id; });
              const updatedCharges = res.data.map(charge => ({
                ...charge,
                ap_id: apartmentsMap[charge.ap_number] || null
              }));
              setCharges(updatedCharges);

              // Презареждаме и неплатените other
              const othersRes = await api.get('/payments/other-unpaid');
              setUnpaidOthers(othersRes.data);
            }}
          />
        )}
        {showProfile && <ProfileModal onClose={() => setShowProfile(false)} />}
        {showMessages && (
          <MessagesModal
            apartment={messageApartment}
            onClose={() => {
              setShowMessages(false);
              setMessageApartment(null);
            }}
          />
        )}
        {showHelp && <HelpModal onClose={() => setShowHelp(false)} />}
        {showSetupQuestion && (
          <SetupQuestionModal
            onComplete={() => {
              localStorage.removeItem('domoupravitel_needs_question');
              setShowSetupQuestion(false);
            }}
          />
        )}
        {showMonthlyReport && (
          <PrintMonthlyReport
            month={currentMonth > new Date().toISOString().slice(0, 7)
              ? new Date().toISOString().slice(0, 7)
              : currentMonth}
            onClose={() => setShowMonthlyReport(false)}
          />
        )}
        {showAllOther && (
          <AllOtherChargesModal
            currentMonth={currentMonth}
            onClose={() => setShowAllOther(false)}
          />
        )}
        {showExpensesModal && (
          <ExpensesModal onClose={() => setShowExpensesModal(false)} month={currentMonth} />
        )}
        {showManualIncomes && (
          <ManualIncomesModal month={currentMonth} onClose={() => setShowManualIncomes(false)} />
        )}
        {showRatesModal && (
          <RatesModal
            onClose={() => setShowRatesModal(false)}
            onSaved={() => loadDashboardData()}
          />
        )}
        {selectedResidentsCharge && rates && (
          <ResidentsModal
            charge={selectedResidentsCharge}
            rates={rates}
            onClose={() => setSelectedResidentsCharge(null)}
            onSaved={(updatedCharge) => {
              setCharges(prev =>
                prev.map(c =>
                  c.charge_id === selectedResidentsCharge.charge_id
                    ? { ...c, ...updatedCharge }
                    : c
                )
              );
            }}
          />
        )}
        {selectedPartialCharge && (
          <PartialPaymentModal
            charge={selectedPartialCharge}
            onClose={() => {
              setSelectedPartialCharge(null);

              if (returnToDetails) {
                setSelectedCharge(returnToDetails);
                setReturnToDetails(null);
              }
            }}
            onSaved={(updatedCharge) => {
              setCharges(prev =>
                prev.map(c =>
                  c.charge_id === selectedPartialCharge.charge_id
                    ? { ...c, ...updatedCharge }
                    : c
                )
              );
            }}
          />
        )}
      </main>
    </div>
  );
}