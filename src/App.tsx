import { useState, useEffect } from 'react';
import type { Book, UserRole, ViewTab, User, SearchField } from './types';
import { Header } from './components/Header';
import { BookCatalog } from './components/BookCatalog';
import { BookScanner } from './components/BookScanner';
import { AdminPanel } from './components/AdminPanel';
import { QRCodeGenerator } from './components/QRCodeGenerator';
import { AuthModal } from './components/AuthModal';
import {
  loadBooks,
  saveBooks,
  isBookStorageEvent,
  loadStoredUser,
  saveStoredUser,
  loadStoredRole,
  saveStoredRole,
} from './services/storage';

import { INITIAL_BOOKS } from './mockData';
import { isValidIsbn } from './services/isbn';

const CURRENT_YEAR = new Date().getFullYear();

export function App() {
  const [books, setBooks] = useState<Book[]>(loadBooks);
  const [activeTab, setActiveTab] = useState<ViewTab>('katalog');
  const [userRole, setUserRole] = useState<UserRole>(loadStoredRole);
  const [currentUser, setCurrentUser] = useState<User | null>(loadStoredUser);
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchField, setSearchField] = useState<SearchField>('all');
  const [selectedBookForQR, setSelectedBookForQR] = useState<Book | null>(null);

  const [pendingIsbn, setPendingIsbn] = useState('');
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (isBookStorageEvent(event)) setBooks(loadBooks());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);

  const persist = (next: Book[]) => {
    try {
      saveBooks(next);
      setBooks(next);
      return true;
    } catch {
      window.alert('Změny se nepodařilo uložit. Zkontrolujte volné místo a povolení úložiště v prohlížeči.');
      return false;
    }
  };

  // Persist current user on change
  useEffect(() => {
    saveStoredUser(currentUser);
  }, [currentUser]);

  // Persist user role on change
  useEffect(() => {
    saveStoredRole(userRole);
  }, [userRole]);

  // Sync current user role if changed from quick toggle bar
  const handleSetRole = (role: UserRole) => {
    setUserRole(role);
    if ((role === 'verejnost' && activeTab === 'sprava') || (role !== 'vedouci' && activeTab === 'qr-generator')) setActiveTab('katalog');
    if (currentUser) {
      setCurrentUser({
        ...currentUser,
        role,
      });
    }
  };

  const handleLogin = (user: User) => {
    setCurrentUser(user);
    setUserRole(user.role);
  };

  const handleLogout = () => {
    setActiveTab('katalog');
    setCurrentUser(null);
    setUserRole('verejnost');
  };

  const handleResetData = () => {
    if (window.confirm('Opravdu chcete obnovit výchozí vzorová data knihovny? Vaše změny budou přepsány.')) {
      persist(INITIAL_BOOKS);
    }
  };

  // Database Mutations
  const saveRecord = (book: Book, existingId?: string, copiedFromId?: string) => {
    const current = loadBooks();
    const existing = current.find(other => other.id === existingId);
    const code = book.code.trim();
    if (!book.title.trim() || !book.author.trim() || !code || code.includes(':')) {
      window.alert('Vyplňte název, autora a interní kód bez dvojtečky.');
      return false;
    }
    if (existingId && !existing) {
      window.alert('Tento záznam byl mezitím odstraněn.');
      return false;
    }
    if (current.some(other => other.id !== existingId && other.code.trim().toLowerCase() === code.toLowerCase())) {
      window.alert('Tento interní kód už má jiný exemplář.');
      return false;
    }
    const source = current.find(other => other.id === copiedFromId);
    // Older catalogue entries may carry an ISBN with a transcription error.
    if (!book.hasNoIsbn && !isValidIsbn(book.isbn) && book.isbn !== existing?.isbn && book.isbn !== source?.isbn) {
      window.alert('Zkontrolujte formát a kontrolní číslici ISBN nebo vyberte možnost Bez ISBN.');
      return false;
    }
    const record = { ...book, code, title: book.title.trim(), author: book.author.trim() };
    return persist(existingId ? current.map(other => other.id === existingId ? record : other) : [record, ...current]);
  };

  const handleAddBook = (data: Omit<Book, 'id' | 'addedDate'>, copiedFromId?: string) => {
    const book: Book = {
      ...data, id: crypto.randomUUID(), addedDate: new Date().toISOString().split('T')[0],
    };
    return saveRecord(book, undefined, copiedFromId) ? book : null;
  };

  const handleEditBook = (book: Book) => saveRecord(book, book.id);

  const handleDeleteBooks = (ids: string[]) => persist(loadBooks().filter(book => !ids.includes(book.id)));

  const handleUpdateBookStatus = (id: string, status: Book['status']) =>
    persist(loadBooks().map(book => book.id === id ? { ...book, status } : book));

  const handleSelectBookForQR = (book: Book) => {
    setSelectedBookForQR(book);
    setActiveTab('qr-generator');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans">
      {/* Top Header & Navigation */}
      <Header
        activeTab={activeTab}
        setActiveTab={tab => { setPendingIsbn(''); setActiveTab(tab); }}
        userRole={userRole}
        setUserRole={handleSetRole}
        currentUser={currentUser}
        onOpenAuth={() => setIsAuthOpen(true)}
        onLogout={handleLogout}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        searchField={searchField}
        setSearchField={setSearchField}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {activeTab === 'katalog' && (
          <BookCatalog
            books={books}
            searchQuery={searchQuery}
            searchField={searchField}
            onSearchQueryChange={setSearchQuery}
            onSearchFieldChange={setSearchField}
            userRole={userRole}
            onEditBook={handleEditBook}
            onAddBook={handleAddBook}
            onDeleteBook={id => handleDeleteBooks([id])}
            onSelectBookForQR={handleSelectBookForQR}
            onQuickToggleStatus={handleUpdateBookStatus}
          />
        )}

        {activeTab === 'rozpoznani' && (
          <BookScanner
            books={books}
            onOpenAuth={() => setIsAuthOpen(true)}
            onUpdateBookStatus={userRole !== 'verejnost' ? handleUpdateBookStatus : undefined}
            onAddBook={userRole !== 'verejnost' ? handleAddBook : undefined}
            onManualEntry={userRole !== 'verejnost' ? isbn => { setPendingIsbn(isbn); setActiveTab('sprava'); } : undefined}
          />
        )}

        {activeTab === 'sprava' && (userRole === 'vedouci' || userRole === 'zamestnanec') && (
          <AdminPanel
            initialIsbn={pendingIsbn}
            books={books}
            userRole={userRole}
            onAddBook={handleAddBook}
            onEditBook={handleEditBook}
            onDeleteBook={handleDeleteBooks}
            onSelectBookForQR={handleSelectBookForQR}
            onResetData={userRole === 'vedouci' ? handleResetData : undefined}
          />
        )}

        {activeTab === 'qr-generator' && userRole === 'vedouci' && (
          <QRCodeGenerator
            books={books}
            selectedBook={selectedBookForQR}
            onSelectBook={setSelectedBookForQR}
          />
        )}
      </main>

      {/* Footer */}
      <footer className="bg-slate-900 text-slate-400 text-xs py-6 border-t border-slate-800 print:hidden">
        <div className="max-w-7xl mx-auto px-4 text-center space-y-2">
          <p className="font-semibold text-slate-300">
            Knihovní Kataloční & Rozpoznávací Systém © {CURRENT_YEAR}
          </p>
          <p className="text-slate-500">
            Aplikace pro správu knih, OCR/rozpoznávání, generování QR štítků a evidenci zaměstnanců • Data se automaticky ukládají
          </p>
        </div>
      </footer>

      {/* Auth Modal */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onLogin={handleLogin}
        currentRole={userRole}
      />
    </div>
  );
}

export default App;
