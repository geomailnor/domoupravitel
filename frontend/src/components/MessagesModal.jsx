import { useRef, useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../api.js';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import { useScrollLock } from '../hooks/useScrollLock.js';
import ConfirmModal from './ConfirmModal.jsx';
import './MessagesModal.css';

export default function MessagesModal({ onClose, apartment = null }) {
  const modalRef = useRef(null);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [activeTab, setActiveTab] = useState('new');
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [historyError, setHistoryError] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [recipientDetails, setRecipientDetails] = useState(null);

  useFocusTrap(modalRef, !deleteConfirm);
  useScrollLock();

  // ESC
  useEffect(() => {
    const handleKey = (e) => {
      if (
        e.key === 'Escape' &&
        !sending &&
        !deleteConfirm &&
        deletingId === null
      ) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose, sending, deleteConfirm, deletingId]);

  const canSend =
    !sending &&
    title.trim().length > 0 &&
    body.trim().length > 0;

  // Изпращане на съобщение
  const handleSend = async (e) => {
    e.preventDefault();

    if (!canSend) return;

    setSending(true);

    try {
      const data = {
        title: title.trim(),
        body: body.trim(),
        recipient: apartment ? 'apartment' : 'all'
      };

      if (apartment) {
        data.ap_id = apartment.id;
      }

      const response = await api.post('/messages', data);

      toast.success(response.data.message);

      setTitle('');
      setBody('');

    } catch (error) {
      toast.error(
        error.response?.data?.error || 'Грешка при изпращане'
      );
    } finally {
      setSending(false);
    }
  };
  // Зареждане на изпратените съобщения
  const loadMessages = async () => {
    setActiveTab('history');
    setLoadingMessages(true);
    setHistoryError(false);

    try {
      const response = await api.get('/messages');
      setMessages(response.data);
    } catch {
      setHistoryError(true);
      toast.error('Грешка при зареждане на съобщенията');
    } finally {
      setLoadingMessages(false);
    }
  };

  // Изтриване на съобщение
  const handleDelete = async () => {
    if (!deleteConfirm || deletingId !== null) return;

    const messageId = deleteConfirm;

    setDeletingId(messageId);
    setDeleteConfirm(null);

    try {
      const response = await api.delete(`/messages/${messageId}`);

      setMessages(prev => prev.filter(message => message.id !== messageId));

      toast.success(response.data.message);

    } catch (error) {
      toast.error(
        error.response?.data?.error || 'Грешка при изтриване'
      );
    } finally {
      setDeletingId(null);
    }
  };

  // Зареждане на получателите
  const toggleRecipients = async (messageId) => {
    if (recipientDetails?.messageId === messageId) {
      setRecipientDetails(null);
      return;
    }

    const request = {
      messageId,
      loading: true,
      rows: [],
      error: false
    };

    setRecipientDetails(request);

    try {
      const response = await api.get(`/messages/${messageId}/recipients`);

      setRecipientDetails(prev =>
        prev === request
          ? { ...request, loading: false, rows: response.data }
          : prev
      );

      setMessages(prev => prev.map(message =>
        message.id === messageId
          ? {
            ...message,
            read_count: response.data.filter(r => r.read_at !== null).length
          }
          : message
      ));

    } catch {
      setRecipientDetails(prev =>
        prev === request
          ? { ...request, loading: false, error: true }
          : prev
      );

      toast.error('Грешка при зареждане на получателите');
    }
  };
  return (
    <div className="modal-overlay">
      <div
        className="modal-content messages-modal"
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="messages-modal-title"
      >
        <div className="modal-close-anchor">
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            disabled={sending}
            aria-label="Затвори"
          >
            ×
          </button>
        </div>

        <div className="modal-header">
          <h2 id="messages-modal-title">Съобщения</h2>
        </div>

        <div className="modal-body">
          <div className="messages-tabs">
            <button
              type="button"
              className={`messages-tab ${activeTab === 'new' ? 'active' : ''}`}
              onClick={() => setActiveTab('new')}
              disabled={sending}
            >
              Ново съобщение
            </button>

            <button
              type="button"
              className={`messages-tab ${activeTab === 'history' ? 'active' : ''}`}
              onClick={loadMessages}
              disabled={sending || loadingMessages || deletingId !== null}
            >
              Изпратени съобщения
            </button>
          </div>
          {activeTab === 'new' && (
            <form className="messages-form" onSubmit={handleSend}>

              <p className="message-recipient">
                До: <strong>
                  {apartment
                    ? `Апартамент №${apartment.number}`
                    : 'Всички апартаменти'}
                </strong>
              </p>

              <div className="form-row">
                <label htmlFor="message-title">Заглавие:</label>
                <input
                  id="message-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={30}
                  disabled={sending}
                  required
                />
              </div>

              <div className="form-row">
                <label htmlFor="message-body">Съобщение:</label>
                <textarea
                  id="message-body"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  rows={7}
                  maxLength={5000}
                  disabled={sending}
                  required
                />
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="cancel-btn"
                  onClick={onClose}
                  disabled={sending}
                >
                  Затвори
                </button>

                <button
                  type="submit"
                  className="save-btn"
                  disabled={!canSend}
                >
                  {sending ? 'Изпращане...' : 'Изпрати'}
                </button>
              </div>

            </form>
          )}
          {activeTab === 'history' && (
            <div className="messages-history">

              {loadingMessages && <p>Зареждане...</p>}

              {!loadingMessages && historyError && (
                <p>Съобщенията не можаха да бъдат заредени.</p>
              )}

              {!loadingMessages && !historyError && messages.length === 0 && (
                <p>Няма изпратени съобщения.</p>
              )}

              {!loadingMessages && !historyError && messages.map((message) => (
                <div className="message-item" key={message.id}>

                  <div className="message-item-header">
                    <strong className="message-item-title">
                      {message.title}
                    </strong>

                    <span className="message-date">
                      {new Date(message.created_at).toLocaleString('bg-BG', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                        timeZone: 'Europe/Sofia'
                      })}
                    </span>
                    <button
                      type="button"
                      className="delete-message-btn"
                      onClick={() => setDeleteConfirm(message.id)}
                      title="Изтрий съобщението"
                      aria-label="Изтрий съобщението"
                      disabled={deletingId !== null}
                    >
                      🗑️
                    </button>
                  </div>

                  <p className="message-item-recipient">
                    До: {message.recipient_count === 1
                      ? `Апартамент №${message.first_apartment_number}`
                      : `${message.recipient_count} апартамента`}
                  </p>

                  <div className="message-item-body">
                    {message.body}
                  </div>

                  <div className="message-read-status">
                    <button
                      type="button"
                      className="message-recipients-btn"
                      onClick={() => toggleRecipients(message.id)}
                      aria-expanded={recipientDetails?.messageId === message.id}
                      title="Покажи или скрий получателите"
                    >
                      Прочели: {message.read_count} от {message.recipient_count}
                      <span>
                        {recipientDetails?.messageId === message.id ? '▴' : '▾'}
                      </span>
                    </button>
                  </div>

                  {recipientDetails?.messageId === message.id && (
                    <div className="message-recipients-wrapper">

                      {recipientDetails.loading && <p>Зареждане...</p>}

                      {recipientDetails.error && (
                        <p>Получателите не можаха да бъдат заредени.</p>
                      )}

                      {!recipientDetails.loading && !recipientDetails.error && (
                        <table className="message-recipients-table">
                          <thead>
                            <tr>
                              <th>Ап. №</th>
                              <th>Собственик</th>
                              <th>Прочетено на</th>
                            </tr>
                          </thead>

                          <tbody>
                            {recipientDetails.rows.map(recipient => (
                              <tr key={recipient.ap_id}>
                                <td>{recipient.number}</td>
                                <td>{recipient.owner_name}</td>
                                <td className={recipient.read_at ? 'read' : 'unread'}>
                                  {recipient.read_at
                                    ? new Date(recipient.read_at).toLocaleString('bg-BG', {
                                      dateStyle: 'short',
                                      timeStyle: 'short',
                                      timeZone: 'Europe/Sofia'
                                    })
                                    : 'Непрочетено'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}

                    </div>
                  )}

                </div>
              ))}

              <div className="modal-actions">
                <button
                  type="button"
                  className="cancel-btn"
                  onClick={onClose}
                >
                  Затвори
                </button>
              </div>

            </div>
          )}
        </div>
        {deleteConfirm && (
          <ConfirmModal
            title="Изтриване на съобщение"
            message="Съобщението ще бъде изтрито и от панелите на всички негови получатели. Сигурни ли сте?"
            confirmText="Да, изтрий"
            cancelText="Отказ"
            confirmColor="danger"
            onConfirm={handleDelete}
            onCancel={() => setDeleteConfirm(null)}
          />
        )}
      </div>
    </div>
  );
}