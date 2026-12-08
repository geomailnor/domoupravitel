// Проверка за валидна парична сума
export function isValidAmount(value) {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return false;
  }

  const raw = String(value).trim();
  const number = Number(raw);

  return (
    raw !== '' &&
    /^\d*(\.\d{0,2})?$/.test(raw) &&
    Number.isFinite(number) &&
    number >= 0 &&
    number <= 99999999.99
  );
}

// Проверка за валиден брой живущи
export function isValidResidentsCount(value) {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return false;
  }

  const raw = String(value).trim();
  const number = Number(raw);

  return (
    /^\d+$/.test(raw) &&
    Number.isSafeInteger(number) &&
    number >= 0 &&
    number <= 2147483647
  );
}