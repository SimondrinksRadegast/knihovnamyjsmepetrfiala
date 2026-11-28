export function normalizeIsbn(value: string): string {
  return value.replace(/[\s\u002d\u2010-\u2014\u2212]/g, '').toUpperCase();
}

export function isValidIsbn10(value: string): boolean {
  const isbn = normalizeIsbn(value);
  if (!/^\d{9}[\dX]$/.test(isbn)) return false;
  const sum = Array.from(isbn).reduce((total, char, i) =>
    total + (char === 'X' ? 10 : Number(char)) * (10 - i), 0);
  return sum % 11 === 0;
}

export function isValidIsbn13(value: string): boolean {
  const isbn = normalizeIsbn(value);
  if (!/^97[89]\d{10}$/.test(isbn)) return false;
  const sum = Array.from(isbn).reduce((total, char, i) =>
    total + Number(char) * (i % 2 === 0 ? 1 : 3), 0);
  return sum % 10 === 0;
}

export function isValidIsbn(value: string): boolean {
  return isValidIsbn10(value) || isValidIsbn13(value);
}

// ISBN-10 and the corresponding 978 ISBN-13 identify the same edition.
export function editionIsbn(value: string): string {
  const isbn = normalizeIsbn(value);
  if (!isValidIsbn10(isbn)) return isbn;
  const base = '978' + isbn.slice(0, 9);
  const sum = Array.from(base).reduce((total, digit, i) =>
    total + Number(digit) * (i % 2 === 0 ? 1 : 3), 0);
  return base + (10 - sum % 10) % 10;
}

export function matchesIsbn(isbn: string, query: string): boolean {
  const normalized = normalizeIsbn(query);
  if (!normalized) return false;
  if (isValidIsbn(normalized)) return editionIsbn(isbn || '') === editionIsbn(normalized);
  return normalizeIsbn(isbn || '').includes(normalized);
}
