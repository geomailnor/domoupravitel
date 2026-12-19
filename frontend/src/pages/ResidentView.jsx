import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import api from '../api.js';
import { useAuth } from '../useAuth.js';
import Spinner from '../components/Spinner.jsx';
import { monthLabel } from '../components/i18n/translate.js';
import '../components/ChargeDetailsModal.css';
import ChangePasswordModal from '../components/ChangePasswordModal.jsx';
import { fillMissingMonths } from '../utils/monthUtils.js';
import ResidentMessagesModal from '../components/ResidentMessagesModal.jsx';
import './Dashboard.css';
import './ResidentView.css';

export default function ResidentView() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [history, setHistory] = useState({ monthly: [], other: [] });
  const [loading, setLoading] = useState(true);
  const [startMonth, setStartMonth] = useState('');
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [messages, setMessages] = useState([]);
  const [showMessages, setShowMessages] = useState(false);

  const unreadCount = messages.filter(m => m.read_at === null).length;

  // Зареждане на историята и
  // Зареждане на start_month
  useEffect(() => {
    const loadData = async () => {
      try {
        const [historyRes, settingsRes] = await Promise.all([
          api.get('/charges/history/me'),
          api.get('/settings')
        ]);
        const startM = settingsRes.data.start_month;
        setStartMonth(startM);
        const filledMonthly = fillMissingMonths(historyRes.data.monthly, startM);
        setHistory({ monthly: filledMonthly, other: historyRes.data.other });
      } catch {
        toast.error('Грешка при зареждане');
      } finally {
        setLoading(false);
      }
    };
    loadData();
  }, []);
  // Зареждане на съобщенията
  useEffect(() => {
    const loadMessages = async () => {
      try {
        const response = await api.get('/messages/me');
        setMessages(response.data);
      } catch {
        toast.error('Грешка при зареждане на съобщенията');
      }
    };

    loadMessages();
  }, []);
  // Изчисляване на дълга
  const unpaidStats = useMemo(() => {
    const currentMonth = new Date().toISOString().slice(0, 7);

    const unpaidMonthly = history.monthly.filter(m =>
      (m.status === 'unpaid' || m.status === 'partial') &&
      m.month <= currentMonth
    );
    const unpaidCount = unpaidMonthly.length;
    const unpaidDue = unpaidMonthly.reduce((sum, m) => {
      if (m.status === 'partial') {
        return sum + Number(m.remaining_amount);
      }

      return sum + Number(m.total_amount);
    }, 0);

    const unpaidOther = history.other.filter(o => o.status === 'unpaid');
    const otherCount = unpaidOther.length;
    const otherDue = unpaidOther.reduce((sum, o) => sum + o.amount, 0);

    const totalDue = unpaidDue + otherDue;

    return { unpaidCount, unpaidDue, otherCount, otherDue, totalDue };
  }, [history]);

  const handleLogout = () => {
    logout();
    toast.success('Излязохте успешно');
    navigate('/login');
  };

  return (
    <div className="dashboard resident-dashboard">
      <header>
        <h1>Апартамент {user?.number}</h1>
        <div>
          <div className="resident-owner-group">
            {user?.owner_name && <span>{user.owner_name}</span>}
            <button
              type="button"
              onClick={() => setShowMessages(true)}
              className="resident-messages-btn"
              title={`Съобщения (${unreadCount} непрочетени)`}
              aria-label={`Съобщения (${unreadCount} непрочетени)`}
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

              {unreadCount > 0 && (
                <small className="unread-messages-badge">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </small>
              )}
            </button>
          </div>
          <button
            className="change-password-btn"
            onClick={() => setShowChangePassword(true)}
            title="Сменете паролата"
          >
            Смяна на парола
          </button>
          <button onClick={handleLogout} className="logout-btn" title="Излизане от системата">Изход</button>
        </div>
      </header>

      <main>
        <div className="main-header">
          <h2>Моите плащания</h2>
          {startMonth && (
            <div className="start-month-info">
              Следим от: <strong>{monthLabel(startMonth)}</strong>
            </div>
          )}
        </div>

        {/* Карта с дълга */}
        {!loading && (
          <div className={`stat-unpaid-card ${unpaidStats.totalDue === 0 ? 'stat-unpaid-ok'
            : unpaidStats.unpaidCount + unpaidStats.otherCount <= 2 ? 'stat-unpaid-warning'
              : 'stat-unpaid-danger'
            }`}>
            {unpaidStats.totalDue === 0 ? (
              <div className="stat-unpaid-label">Всичко е платено ✓</div>
            ) : (
              <div className="debt-summary">
                {unpaidStats.unpaidCount > 0 && (
                  <div className="debt-row">
                    <span className="debt-label">
                      {unpaidStats.unpaidCount} {unpaidStats.unpaidCount === 1 ? 'месец със задължения' : 'месеца със задължения'}
                    </span>
                    <span className="debt-amount">{unpaidStats.unpaidDue.toFixed(2)} €</span>
                  </div>
                )}
                {unpaidStats.otherCount > 0 && (
                  <div className="debt-row">
                    <span className="debt-label">
                      {unpaidStats.otherCount} {unpaidStats.otherCount === 1 ? 'неплатен доп. разход' : 'неплатени доп. разходи'}
                    </span>
                    <span className="debt-amount">{unpaidStats.otherDue.toFixed(2)} €</span>
                  </div>
                )}
                <div className="debt-total-row">
                  <span>Общо дължимо:</span>
                  <span className="debt-total-amount">{unpaidStats.totalDue.toFixed(2)} €</span>
                </div>
              </div>
            )}
          </div>
        )}

        {loading ? (
          <Spinner />
        ) : (
          <>
            <div className="modal-section">
              <h3 className="modal-section-title">Месечни такси</h3>
              {history.monthly.length === 0 ? (
                <p className="no-payments">Няма записани месечни такси</p>
              ) : (
                <div className="table-wrapper">
                  <table className="resident-payments-table">
                    <thead>
                      <tr>
                        <th>Месец</th>
                        <th>Асанс.<br />такса</th>
                        <th>Асанс.<br />ток</th>
                        <th>Общ<br />ток</th>
                        <th>Фонд<br />Р.О.</th>
                        <th>Дом.<br />сис.</th>
                        <th>Хоно-<br />рар</th>
                        <th>Всич-<br />ко</th>
                        <th>Ста-<br />тус</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.monthly
                        .filter(m => {
                          const now = new Date();
                          // 1. Изчисляваме края на периода (текущ + 3 месеца)
                          const currentYear = now.getFullYear();
                          const currentMonthNum = now.getMonth() + 1;
                          let endYear = currentYear;
                          let endMonthNum = currentMonthNum + 3;
                          if (endMonthNum > 12) {
                            endMonthNum -= 12;
                            endYear += 1;
                          }
                          const endMonth = `${endYear}-${String(endMonthNum).padStart(2, '0')}`;

                          // 2. Изчисляваме началото на периода (преди 12 месеца)
                          let startYear = currentYear;
                          let startMonthNum = currentMonthNum - 11;
                          if (startMonthNum <= 0) {
                            startMonthNum += 12;
                            startYear -= 1;
                          }
                          const startMonthStr = `${startYear}-${String(startMonthNum).padStart(2, '0')}`;

                          // 3. Връщаме само месеците в диапазона [startMonthStr, endMonth]
                          return m.month >= startMonthStr && m.month <= endMonth;
                        })
                        .sort((a, b) => a.month.localeCompare(b.month))
                        .map((m) => (
                          <tr key={m.id}>
                            <td>{monthLabel(m.month)}</td>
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
                                  m.partial_payments?.some(p => p.fee_type === field)
                                  ? 'resident-paid-fee'
                                  : ''
                                  }`}
                              >
                                {Number(m[field]).toFixed(2)}
                              </td>
                            ))}
                            <td className="text-right font-bold">
                              {Number(m.total_amount).toFixed(2)}
                              {m.status === 'partial' && (
                                <span className="resident-partial-balance">
                                  Ост. {Number(m.remaining_amount).toFixed(2)}
                                </span>
                              )}
                            </td>
                            <td className={`status-${m.status}`}>
                              {m.status === 'paid'
                                ? 'Плат.'
                                : m.status === 'partial'
                                  ? 'Част.'
                                  : 'Непл.'}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Други разходи */}
            <div className="modal-section">
              <h3 className="modal-section-title" >Други разходи</h3>
              {history.other.length === 0 ? (
                <p className="no-payments">Няма други разходи</p>
              ) : (
                <div className="table-wrapper">
                  <table className="resident-payments-table other-table">
                    <thead>
                      <tr>
                        <th>Месец</th>
                        <th>Сума</th>
                        <th>Описание</th>
                        <th>Статус</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.other
                        .slice()
                        .sort((a, b) => a.month.localeCompare(b.month))
                        .map((o) => (
                          <tr key={o.id}>
                            <td>{monthLabel(o.month)}</td>
                            <td>{o.amount.toFixed(2)} €</td>
                            <td>{o.description || '—'}</td>
                            <td className={`status-${o.status}`}>
                              {o.status === 'paid' ? 'Плат.' : 'Непл.'}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {showChangePassword && (
          <ChangePasswordModal onClose={() => setShowChangePassword(false)} />
        )}
        {showMessages && (
          <ResidentMessagesModal
            onClose={() => setShowMessages(false)}
            messages={messages}
            setMessages={setMessages}
          />
        )}
      </main>
    </div>
  );
}