import { useState, useId } from 'react';

export default function EditableCell({
  value,
  onSave,
  type = 'text',
  disabled = false,
  isNumeric = false,
  integerOnly = false,
  align = 'left',
  requireDoubleClick = false,
  suggestions = null
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [localValue, setLocalValue] = useState(value);

  // Генерираме стабилно уникално ID за datalist (React hook)
  const listId = useId();

  if (!isEditing && localValue !== value) {
    setLocalValue(value);
  }

  const numericPattern = integerOnly
    ? /^\d*$/
    : /^\d*(\.\d{0,2})?$/;

  const handleBlur = () => {
    setIsEditing(false);

    if (isNumeric) {
      const rawValue = String(localValue ?? '').trim();
      const numericValue = Number(rawValue);

      if (
        rawValue === '' ||
        !numericPattern.test(rawValue) ||
        !Number.isFinite(numericValue) ||
        (integerOnly && !Number.isSafeInteger(numericValue))
      ) {
        setLocalValue(value);
        return;
      }

      if (numericValue !== Number(value)) {
        onSave(
          integerOnly
            ? String(numericValue)
            : numericValue.toFixed(2)
        );
      }

      return;
    }

    if (localValue !== value) {
      onSave(localValue);
    }
  };

  if (disabled) {
    return (
      <span
        className="disabled-cell-value"
        title="Задължението е платено. За редакция първо го маркирайте като неплатено."
        style={{
          display: 'inline-block',
          width: '100%',
          textAlign: align
        }}
      >
        {value || '—'}
      </span>
    );
  }

  if (!isEditing) {
    return (
      <span
        onClick={() => {
          if (!requireDoubleClick) {
            setIsEditing(true);
          }
        }}
        onDoubleClick={() => {
          if (requireDoubleClick) {
            setIsEditing(true);
          }
        }}
        className="inline-edit-trigger"
        title={requireDoubleClick ? "Кликнете два пъти за редакция" : "Кликнете за редакция"}
        style={{
          textAlign: align,
          display: 'inline-block',
          width: '100%',
          cursor: 'pointer'
        }}
      >
        {value || '—'}
      </span>
    );
  }
  return (
    <>
      <input
        type={type}
        value={localValue}
        list={suggestions ? listId : undefined} // <-- Свързваме с datalist
        onChange={(e) => {
          const val = e.target.value;

          if (!isNumeric || numericPattern.test(val)) {
            setLocalValue(val);
          }
        }}
        onBlur={handleBlur}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.target.blur();
          if (e.key === 'Escape') {
            setLocalValue(value);
            setIsEditing(false);
          }
        }}
        onFocus={(e) => e.target.select()}
        className={`editable-cell-input ${localValue !== value ? 'changed' : ''}`}
        style={{ textAlign: align, display: 'inline-block', width: '100%' }}
        autoFocus
      />
      {suggestions && (
        <datalist id={listId}>
          {suggestions.map((s, idx) => (
            <option key={idx} value={s} />
          ))}
        </datalist>
      )}
    </>
  );
}