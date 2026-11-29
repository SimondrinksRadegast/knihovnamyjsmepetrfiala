import type { Book } from '../types';
import { editionIsbn } from './isbn';

export function nextBookCode(books: Book[], prefix = 'LIB-AUTO'): string {
  const used = new Set(books.map(book => book.code.trim().toUpperCase()));
  let number = 1;
  while (used.has(`${prefix}-${String(number).padStart(3, '0')}`.toUpperCase())) number++;
  return `${prefix}-${String(number).padStart(3, '0')}`;
}

export function sameWork(book: Book, other: Book): boolean {
  return book.title.trim().toLowerCase() === other.title.trim().toLowerCase()
    && book.author.trim().toLowerCase() === other.author.trim().toLowerCase();
}

export function countEditions(book: Book, books: Book[]): number {
  const editions = books.filter(other => sameWork(book, other)).map(other => {
    if (other.isbn && other.isbn.toLowerCase() !== 'bez isbn') return editionIsbn(other.isbn);
    return JSON.stringify([(other.edition || '1. vydání').trim().toLowerCase(), other.year, other.publisher.trim().toLowerCase()]);
  });
  return new Set(editions).size;
}

export function comparePublicationYears(a: Book, b: Book, ascending: boolean): number {
  // Undated records follow the dated ones in either direction.
  if (!a.year) return b.year ? 1 : 0;
  if (!b.year) return -1;
  return ascending ? a.year - b.year : b.year - a.year;
}
