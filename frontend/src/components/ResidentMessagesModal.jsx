import { useRef, useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../api.js';
import { useFocusTrap } from '../hooks/useFocusTrap.js';
import { useScrollLock } from '../hooks/useScrollLock.js';
import './ResidentMessagesModal.css';

export default function ResidentMessagesModal({
  onClose,
  messages,
  setMessages
}) {
  const modalRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [expandedId, setExpandedId] = useState(null);
  const [readingId, setReadingId] = useState(null);

  useFocusTrap(modalRef, true);
  useScrollLock();

  // ESC
  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape' && readingId === null) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose, readingId]);

  // Обновяване на съобщенията при отваряне
  useEffect(() => {
    let active = true;

    const loadMessages = async () => {
      try {
        const response = await api.get('/messages/me');

        if (active) {
          setMessages(response.data);
        }
      } catch {
        if (active) {
          setLoadError(true);
          toast.error('Грешка при зареждане на съобщенията');
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadMessages();

    return () => {
      active = false;
    };
  }, [setMessages]);

  // Отваряне и прочитане на съобщение
  const handleOpenMessage = async (message) => {
    if (readingId !== null) return;

    if (expandedId === message.id) {
      setExpandedId(null);
      return;
    }

    setExpandedId(message.id);

    // Вече прочетено съобщение
    if (message.read_at !== null) return;

    setReadingId(message.id);

    try {
      const response = await api.put(`/messages/${message.id}/read`);

      setMessages(prev => prev.map(m =>
        m.id === message.id
          ? { ...m, read_at: response.data.read_at }
          : m
      ));

    } catch {
      toast.error('Грешка при отбелязване на съобщението');
    } finally {
      setReadingId(null);
    }
  };

  return (
    <div className="modal-overlay">
      <div
        className="modal-content resident-messages-modal"
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="resident-messages-title"
      >
        <div className="modal-close-anchor">
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            disabled={readingId !== null}
            aria-label="Затвори"
          >
            ×
          </button>
        </div>

        <div className="modal-header">
          <h2 id="resident-messages-title">
            Получени съобщения
          </h2>
        </div>

        <div className="modal-body">

          {loading && <p>Зареждане...</p>}

          {!loading && loadError && (
            <p>Съобщенията не можаха да бъдат заредени.</p>
          )}

          {!loading && !loadError && messages.length === 0 && (
            <p className="resident-no-messages">
              Нямате получени съобщения.
            </p>
          )}

          {!loading && !loadError && (
            <div className="resident-messages-list">

              {messages.map(message => (
                <div
                  key={message.id}
                  className={`resident-message-item ${message.read_at === null ? 'unread' : ''
                    }`}
                >
                  <button
                    type="button"
                    className="resident-message-toggle"
                    onClick={() => handleOpenMessage(message)}
                    aria-expanded={expandedId === message.id}
                    disabled={readingId !== null}
                  >
                    <span className="resident-message-heading">

                      <span className="resident-message-title">
                        {message.title}
                      </span>

                      <span className="resident-message-date">
                        {new Date(message.created_at).toLocaleString('bg-BG', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                          timeZone: 'Europe/Sofia'
                        })}
                      </span>

                    </span>

                    {message.read_at === null && (
                      <span
                        className="resident-unread-dot"
                        title="Непрочетено"
                        aria-label="Непрочетено"
                      />
                    )}

                    <span
                      className="resident-message-arrow"
                      aria-hidden="true"
                    >
                      {expandedId === message.id ? '▴' : '▾'}
                    </span>

                  </button>

                  {expandedId === message.id && (
                    <div className="resident-message-body">
                      {message.body}
                    </div>
                  )}

                </div>
              ))}

            </div>
          )}

          <div className="modal-actions">
            <button
              type="button"
              className="cancel-btn"
              onClick={onClose}
              disabled={readingId !== null}
            >
              Затвори
            </button>
          </div>

        </div>
      </div>
    </div>
  );
}