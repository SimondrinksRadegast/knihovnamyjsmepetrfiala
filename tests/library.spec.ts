import { test, expect, type Page } from '@playwright/test';
import type { Book } from '../src/types';

const isbn = '978-0-306-40615-7';
const example: Book = {
  id: 'original', title: 'Zkušební kniha', author: 'Marie Malá', code: 'LIB-001',
  isbn, year: 1998, edition: '1. vydání', publisher: 'Test', category: 'Historie',
  description: '', status: 'Vypůjčená', borrowedBy: 'Čtenář', location: 'A2', addedDate: '2020-05-01',
};

const records = (page: Page): Promise<Book[]> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('knihovna_books_v1')!));

async function openLibrary(page: Page, books: Book[] = []) {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
    ? route.continue() : route.abort());
  await page.goto('./');
  await page.evaluate(data => localStorage.setItem('knihovna_books_v1', JSON.stringify(data)), books);
  await page.reload();
}

const scanner = (page: Page) => page.getByRole('button', { name: 'Rozpoznávání & Skener' }).click();
const admin = (page: Page) => page.getByRole('button', { name: /Správa databáze/ }).click();
const selectFilter = (page: Page, value: string) =>
  page.locator('select').filter({ has: page.locator(`option[value="${value}"]`) }).selectOption(value);

test('printed digits on an image, OCR correction and ISBN-10 with X', async ({ page }) => {
  await openLibrary(page, [example]);
  await scanner(page);
  await page.getByRole('button', { name: 'ISBN z textu (OCR)' }).click();
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 160;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'black';
    ctx.font = '60px sans-serif';
    ctx.fillText('978-0-306-40615-7', 50, 105);
    return canvas.toDataURL().split(',')[1];
  });
  await page.locator('input[type=file]').setInputFiles({
    name: 'tiraz.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64'),
  });
  await expect(page.getByText('Čisté číslice: 9780306406157')).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(example.title, { exact: true })).toBeVisible();
  const pasted = page.getByPlaceholder('Sem vložte nebo naskenujte text (např.', { exact: false });
  await pasted.fill('ISBN 978-0-306-40615-8');
  await expect(page.getByText(/Chybný kontrolní součet/)).toBeVisible();
  await expect(page.getByText(example.title, { exact: true })).toHaveCount(0);
  await pasted.fill('ISBN 978-0-306-40615-8; ISBN-10: 0-8044-2957-x');
  await expect(page.getByText('Čisté číslice: 080442957X')).toBeVisible();
});

test('manual ISBN checks and local entry when the catalogue is unavailable', async ({ page }) => {
  await openLibrary(page);
  await scanner(page);
  await page.getByRole('button', { name: 'Ruční zápis ISBN', exact: true }).click();
  const input = page.getByPlaceholder('Např. 978-80-00-06512-0 nebo');
  const manual = page.getByRole('button', { name: 'Zapsat knihu s tímto ISBN ručně' });
  for (const invalid of ['123', '9780306406158', '4006381333931', 'bad9780306406157']) {
    await input.fill(invalid);
    await expect(manual).toHaveCount(0);
  }
  await input.fill(isbn);
  await expect(page.getByText('Údaje o tomto ISBN se nepodařilo načíst.')).toBeVisible();
  await manual.click();
  await expect(page.getByPlaceholder('978-80-7390-348-1', { exact: true })).toHaveValue(isbn);
  await page.getByPlaceholder('Babička', { exact: true }).fill(example.title);
  await page.getByPlaceholder('Božena Němcová', { exact: true }).fill(example.author);
  await page.getByRole('button', { name: 'Přidat do databáze', exact: true }).click();
  await page.reload();
  expect(await records(page)).toMatchObject([{ isbn, title: example.title, author: example.author }]);
});

test('book without ISBN, status changes, combined filters and last deletion', async ({ page }) => {
  await openLibrary(page);
  await scanner(page);
  await page.getByRole('button', { name: 'Zápis knihy bez ISBN', exact: true }).click();
  await page.getByPlaceholder('Např. Staré pověsti').fill('Kronika obce');
  await page.getByPlaceholder('Alois Jirásek').fill('Anna Malá');
  await page.getByRole('button', { name: 'Zaevidovat knihu bez ISBN' }).click();
  await page.getByRole('button', { name: 'Označit jako Vypůjčenou' }).click();
  await expect(page.getByRole('button', { name: 'Provést Vrácení Knihy' })).toBeVisible();
  await page.reload();
  expect(await records(page)).toMatchObject([{ hasNoIsbn: true, isbn: 'Bez ISBN', status: 'Vypůjčená' }]);
  await admin(page);
  await selectFilter(page, 'bez-isbn');
  await selectFilter(page, 'Vypůjčená');
  await expect(page.getByText('Kronika obce', { exact: true })).toBeVisible();
  await selectFilter(page, 'Dostupná');
  await expect(page.getByText('Kronika obce', { exact: true })).toHaveCount(0);
  await selectFilter(page, 'Vypůjčená');
  page.once('dialog', dialog => dialog.accept());
  await page.getByTitle('Odstranit knihu (Pouze Vedoucí)').click();
  await page.reload();
  expect(await records(page)).toEqual([]);
  await expect(page.getByRole('button', { name: 'Detail knihy' })).toHaveCount(0);
});

test('copy keeps its edition, a separate edition can be edited and searched', async ({ page }) => {
  await openLibrary(page, [example]);
  const detail = page.getByRole('button', { name: 'Detail knihy' });
  const save = page.getByRole('button', { name: 'Uložit upravené informace' });
  await detail.click();
  await page.getByRole('button', { name: 'Přidat další exemplář' }).click();
  await save.click();
  const [copy, original] = await records(page);
  expect(original).toEqual(example);
  expect(copy).toMatchObject({ title: example.title, isbn, year: 1998, edition: '1. vydání', status: 'Dostupná' });
  expect(copy.code).not.toBe(original.code);
  expect(copy.id).not.toBe(original.id);
  expect(copy.borrowedBy).toBeUndefined();
  await page.reload();
  await selectFilter(page, 'vice-vydani');
  await expect(detail).toHaveCount(0);
  await selectFilter(page, 'pouze-s-isbn');
  await detail.first().click();
  await page.getByRole('button', { name: 'Nové vydání', exact: true }).click();
  await page.getByPlaceholder('978-80-... nebo Bez ISBN').fill('0-8044-2957-X');
  await save.click();
  await page.getByRole('button', { name: 'Upravit', exact: true }).click();
  await page.getByPlaceholder('978-80-... nebo Bez ISBN').fill('080442957x');
  await save.click();
  await page.reload();
  await selectFilter(page, 'vice-vydani');
  await expect(detail).toHaveCount(3);
  await page.getByPlaceholder('Hledat podle názvu, autora, ISBN...').fill('0-8044-2957-X');
  await expect(detail).toHaveCount(1);
  expect((await records(page))[0]).toMatchObject({ isbn: '080442957x', edition: '2. vydání' });
});

test('camera capture reads printed digits from a video frame', async ({ page }) => {
  await openLibrary(page, [example]);
  await page.evaluate(() => {
    // Only the camera input is synthetic. The scanner, cropping and OCR run in Chromium.
    const canvas = document.createElement('canvas');
    canvas.width = 800;
    canvas.height = 600;
    const ctx = canvas.getContext('2d')!;
    const draw = () => {
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 800, 600);
      ctx.fillStyle = 'black';
      ctx.font = '44px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('978-0-306-40615-7', 400, 315);
    };
    draw();
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = canvas.captureStream(10);
      const timer = setInterval(draw, 100);
      stream.getVideoTracks()[0].addEventListener('ended', () => clearInterval(timer));
      return stream;
    };
  });
  await scanner(page);
  await page.getByRole('button', { name: 'Čtení čísla (OCR)' }).click();
  await page.getByRole('button', { name: 'Spustit Kameru' }).click();
  await page.getByRole('button', { name: 'Přečíst ISBN z kamery (OCR)' }).click();
  await expect(page.getByText('Čisté číslice: 9780306406157')).toBeVisible({ timeout: 20000 });
  await expect(page.getByText(example.title, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Vypnout', exact: true }).click();
});

test('admin editing preserves other copies and filtered bulk delete touches visible rows only', async ({ page }) => {
  await openLibrary(page, [example]);
  await admin(page);
  await page.getByTitle('Duplikovat knihu / Vytvořit jiné vydání').click();
  await page.getByRole('button', { name: 'Uložit nové vydání / duplikát' }).click();
  expect(await records(page)).toHaveLength(2);
  const copy = page.getByRole('row').filter({ hasText: 'LIB-DUP-001' });
  await copy.getByTitle('Upravit záznam').click();
  await page.getByPlaceholder('Babička', { exact: true }).fill('Nový název');
  await page.getByRole('button', { name: 'Uložit změny' }).click();
  await page.getByRole('columnheader').getByRole('checkbox').check();
  await page.getByPlaceholder('Hledat v tabulce...').fill('Nový název');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Smazat vybrané (1)' }).click();
  expect(await records(page)).toEqual([example]);
});

test('a delayed lookup cannot replace a newer ISBN', async ({ page }) => {
  await openLibrary(page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('https://www.knihovny.cz/api/**', async route => {
    const first = route.request().url().includes('9780306406157');
    if (first) await gate;
    await route.fulfill({ json: { records: [{
      title: first ? 'Starý výsledek' : 'Správné vydání', publicationDates: ['2005'],
      primaryAuthors: ['Anna Malá'],
    }] } });
  });
  await scanner(page);
  await page.getByRole('button', { name: 'Ruční zápis ISBN', exact: true }).click();
  const input = page.getByPlaceholder('Např. 978-80-00-06512-0 nebo');
  const firstRequest = page.waitForRequest('**/search?lookfor=9780306406157*');
  await input.fill(isbn);
  await firstRequest;
  await input.fill('0-8044-2957-X');
  await expect(page.getByText('Správné vydání', { exact: true })).toBeVisible();
  const finished = page.waitForResponse('**/search?lookfor=9780306406157*');
  release();
  await finished;
  await page.getByRole('button', { name: 'Přidat do databáze knihovny' }).click();
  expect(await records(page)).toMatchObject([{ title: 'Správné vydání', isbn: '080442957X', year: 2005 }]);
});

test('save errors keep the edited form and original record', async ({ page }) => {
  await openLibrary(page, [example]);
  await admin(page);
  await page.getByTitle('Upravit záznam').click();
  const title = page.getByPlaceholder('Babička', { exact: true });
  await title.fill('Rozpracovaná změna');
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
  });
  const dialog = page.waitForEvent('dialog');
  const click = page.getByRole('button', { name: 'Uložit změny' }).click();
  const error = await dialog;
  expect(error.message()).toContain('nepodařilo uložit');
  await error.accept();
  await click;
  await expect(title).toHaveValue('Rozpracovaná změna');
  expect(await records(page)).toEqual([example]);
});

test('a reader can sign in from a missing book card and add the scanned book once', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openLibrary(page);
  await page.getByTitle('Odhlásit se').click();
  await scanner(page);
  await page.route('https://www.knihovny.cz/api/**', route => route.fulfill({
    json: { records: [{ title: example.title, primaryAuthors: [example.author] }] },
  }));
  await page.getByRole('button', { name: 'ISBN z textu (OCR)' }).click();
  await page.getByPlaceholder('Sem vložte nebo naskenujte text (např.').fill('ISBN ' + isbn);
  await expect(page.getByText('Chybí v databázi – Navrženo k přidání')).toBeVisible();

  const signIn = page.getByRole('button', { name: 'Přihlásit se pro přidání knihy' });
  await expect(signIn).toBeVisible();
  await signIn.click();
  const login = page.locator('form').filter({ has: page.getByPlaceholder('knihovnik@knihovna.cz') });
  await login.getByPlaceholder('knihovnik@knihovna.cz').fill('knihovnik@example.com');
  await login.locator('input[type=password]').fill('test');
  await login.getByRole('button', { name: 'Zaměstnanec' }).click();
  await login.getByRole('button', { name: 'Přihlásit se', exact: true }).click();
  expect(await records(page)).toEqual([]);

  const add = page.getByRole('button', { name: 'Přidat do databáze knihovny' });
  await add.click();
  await expect(page.getByText('Již je v místní databázi')).toBeVisible();
  await expect(add).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Detail knihy' })).toHaveCount(1);
  const saved = await records(page);
  expect(saved).toMatchObject([{ title: example.title, author: example.author, isbn: '9780306406157' }]);
  expect(saved[0].year).toBeUndefined();
  await selectFilter(page, 'do-1950');
  await expect(page.getByRole('button', { name: 'Detail knihy' })).toHaveCount(0);
});

test('ISBN lookup requests and saves detailed fields from the catalogue record', async ({ page }) => {
  await openLibrary(page);
  await page.route('https://www.knihovny.cz/api/**', route => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get('lookfor')).toBe('9788000065120');
    expect(query.get('type')).toBe('ISN');
    const record = {
      id: 'nkp.NKC01-003384075', title: 'Dášeňka, čili, Život štěněte',
      primaryAuthors: ['Karel Čapek, 1890-1938'], publicationDates: ['2021'], publishers: ['Albatros,'],
      edition: '10. vydání v Albatrosu', physicalDescriptions: ['51 stran, 34 nečíslovaných stran obrazových příloh'],
      summary: ['Knížka o malém štěněti.'], generalNotes: ['Oprava označení vydání.'],
      subjects: [['české příběhy']], isbns: ['978-80-00-06512-0'], languages: [],
    };
    // VuFind only returns the requested fields when field[] is supplied.
    const fields = query.getAll('field[]');
    const selected = Object.fromEntries(Object.entries(record).filter(([key]) => fields.includes(key)));
    return route.fulfill({ json: { resultCount: 1, records: [selected] } });
  });
  await scanner(page);
  await page.getByRole('button', { name: 'Ruční zápis ISBN', exact: true }).click();
  await page.getByPlaceholder('Např. 978-80-00-06512-0 nebo').fill('9788000065120');
  await expect(page.getByRole('link', { name: 'Otevřít na Knihovny.cz' }))
    .toHaveAttribute('href', 'https://www.knihovny.cz/Record/nkp.NKC01-003384075');
  await page.getByRole('button', { name: 'Přidat do databáze knihovny' }).click();
  await page.reload();
  expect(await records(page)).toMatchObject([{
    isbn: '9788000065120', title: 'Dášeňka, čili, Život štěněte', author: 'Karel Čapek, 1890-1938',
    publisher: 'Albatros,', year: 2021, edition: '10. vydání v Albatrosu', pageCount: 51,
    description: 'Knížka o malém štěněti.', notes: 'Oprava označení vydání.', category: 'české příběhy',
    sourceUrl: 'https://www.knihovny.cz/Record/nkp.NKC01-003384075',
  }]);
});

test('staff can refresh the bibliographic data for an existing ISBN before saving', async ({ page }) => {
  await openLibrary(page, [example]);
  await page.route('https://www.knihovny.cz/api/**', route => route.fulfill({
    json: { records: [{
      title: 'Název z katalogu', primaryAuthors: ['První autor', 'Druhý autor'],
      publicationDates: ['2004'], publishers: ['Nakladatelství'], edition: '2. vydání',
    }] },
  }));
  await admin(page);
  await page.getByTitle('Upravit záznam').click();
  await page.getByRole('button', { name: 'Načíst vše z Knihovny.cz' }).click();
  await expect(page.getByPlaceholder('Babička', { exact: true })).toHaveValue('Název z katalogu');
  expect(await records(page)).toEqual([example]);
  await page.getByRole('button', { name: 'Uložit změny' }).click();
  expect(await records(page)).toMatchObject([{
    id: example.id, code: example.code, location: example.location, status: example.status,
    title: 'Název z katalogu', author: 'První autor, Druhý autor', year: 2004, edition: '2. vydání',
  }]);
});
