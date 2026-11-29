# 🏢 Домоуправител – Техническа документация

Уеб приложение за управление на плащания и разходи в блок „Зора“, Силистра (15 етажа, 90 апартамента).

**Стек:** React 19 + Vite (frontend) · Node.js + Express 5 (backend) · PostgreSQL (Neon)

**Актуализирано:** 29.11.2026 г.

---

## 📋 Съдържание

1. [Архитектура](#архитектура)
2. [Инсталация (локално)](#инсталация-локално)
3. [Environment променливи](#environment-променливи)
4. [База данни](#база-данни)
5. [Backend API](#backend-api)
6. [Frontend структура](#frontend-структура)
7. [Seed данни](#seed-данни)
8. [Скриптове](#скриптове)
9. [Деплой](#деплой)
10. [Известни особености](#известни-особености)

---

## Архитектура

```text
Frontend (Vercel) ──► Backend (Render) ──► PostgreSQL (Neon)
React + Vite          Express + Node.js    Cloud DB
```

- **Frontend** – React 19, Vite, Axios, React Router, react-hot-toast, react-markdown и чист CSS.
- **Backend** – Express 5 (ESM), pg, jsonwebtoken, cors, dotenv.
- **База данни** – PostgreSQL в Neon (cloud).
- **Роли** – домоуправител (`admin`) и живущ (`resident`).
- **Автентикация** – JWT с валидност 30 дни; Bearer token в HTTP заглавката.

### Версии (според предоставените package.json)

| Frontend | Версия | Backend | Версия |
|---|---|---|---|
| react / react-dom | ^19.2.8 | express | ^5.2.1 |
| vite | ^8.3.0 | pg | ^8.23.0 |
| react-router-dom | ^7.18.4 | jsonwebtoken | ^9.0.3 |
| axios | ^1.20.0 | dotenv | ^18.0.1 |
| react-hot-toast | ^2.6.1 | cors | ^2.8.6 |
| react-markdown | ^10.1.0 | nodemon (dev) | ^3.1.14 |
| eslint | ^10.10.0 | | |

Това са декларираните диапазони, а не проверени инсталирани версии.

---

## Инсталация (локално)

### Изисквания

- Актуална LTS версия на Node.js, съвместима с Vite 8 и ESLint 10 (препоръчително Node.js 24 LTS; старото изискване Node.js 18+ не е достатъчно).
- npm.
- PostgreSQL / Neon акаунт.
- VS Code, Git; по желание pgAdmin и Postman.

### 1. Клонирай проекта

```bash
git clone <repo-url>
cd domoupravitel
```

### 2. Backend

```bash
cd backend
npm install
```

Създай `.env` (виж следващия раздел). Преди стартиране провери към коя база сочи `DATABASE_URL`.

```bash
npm run dev
```

Сървърът слуша на `http://localhost:10000`. Проверка: `http://localhost:10000/api/health`.

### 3. Frontend

В отделен терминал, от корена на проекта:

```bash
cd frontend
npm install
```

Създай `.env` с `VITE_API_URL=http://localhost:10000/api`.

```bash
npm run dev
```

Frontend-ът слуша на `http://localhost:5173`.

**Внимание:** localhost не означава отделна база. Ако локалният backend използва същия Neon connection string като Render, работи с реалните данни. За тестове с промени е препоръчителна отделна тестова база/branch. Не стартирай seed и не преизчислявай реални такси за тест.

---

## Environment променливи

### backend/.env

```env
DATABASE_URL=postgresql://user:password@host/db?sslmode=require
JWT_SECRET=your_secret_here
PORT=10000
FRONTEND_URL=http://localhost:5173
NODE_ENV=development
```

- `DATABASE_URL` – connection string към PostgreSQL (Neon).
- `JWT_SECRET` – таен ключ за JWT.
- `PORT` – порт на сървъра.
- `FRONTEND_URL` – разрешени CORS origins; няколко адреса могат да се разделят със запетая (без интервали).
- `NODE_ENV` – development или production. Информационните логове, обвити в проверката, се потискат в production; грешките продължават да се записват.

### frontend/.env

```env
VITE_API_URL=http://localhost:10000/api
```

**Внимание:** Axios `baseURL` вече съдържа `/api`. Заявките са например `api.get('/payments')`, а не `api.get('/api/payments')`.

Не публикувай действителните `.env` файлове, пароли и ключове в GitHub. Променливите с префикс `VITE_` са достъпни в браузъра и не трябва да съдържат тайни.

---

## База данни

### Таблици (7)

#### block_params

Параметри на блока (key-value).

- `name` (VARCHAR(50), PRIMARY KEY)
- `value` (VARCHAR(100), NOT NULL)

Основни записи: `elevator_fee_rate`, `elevator_power_rate`, `general_power_rate`, `fund_ro_rate`, `intercom_rate`, `manager_fee_rate`, `start_month`, `opening_balance_k1`, `opening_balance_k2`.

#### apartments

90 апартамента (6 на етаж).

- `id` (SERIAL PRIMARY KEY), `number` (INTEGER UNIQUE), `floor` (INTEGER)
- `residents` (INTEGER), `is_vacant`, `default_pays_elevator` (BOOLEAN)
- `owner_name`, `phone`, `email`, `notes`
- `password` (VARCHAR(50), открит текст – текущо решение)
- `password_changed_at`, `must_change_password`, `created_at`

#### monthly_charges

Месечни такси (6 пера).

- `id`, `ap_id` (FK → apartments), `month` (CHAR(7), YYYY-MM)
- `residents_count`, `elevator_payers_count` (INTEGER)
- `elevator_fee`, `elevator_power`, `general_power`, `fund_ro`, `intercom`, `manager_fee`
- `total_amount`, `status` (`unpaid` / `paid`), `paid_at`, `created_at`
- Уникално ограничение: `(ap_id, month)`.

#### payments

Допълнителни такси (тип `other`).

- `id`, `ap_id` (FK → apartments), `month`, `amount`, `type`, `description`, `status`, `confirmed_at`, `created_at`.
- Частичен уникален индекс `(ap_id, month, type)` за `type != 'other'`; допуска няколко допълнителни такси за един месец.

#### expenses

Разходи, разделени на Каса 1 и Каса 2.

- `id`, `date` (DATE), `amount`, `type`, `description`, `cash_box` (`K1` / `K2`), `category`, `created_at`.

#### manual_incomes

Ръчни приходи (наеми и други).

- `id`, `month`, `amount`, `category` (`rent` / `other`), `description`, `created_at`.

#### admins

Администратор.

- `id`, `username` (UNIQUE), `password`, `apartment_id` (FK), `security_question`, `security_answer`, `created_at`.

Паричните полета в таблиците са `NUMERIC(10,2)`. При изтриване на апартамент свързаните `monthly_charges` и `payments` са с `ON DELETE CASCADE` – не изтривай апартаменти за тест.

### Инициализация

`database.js` създава липсващите таблици и индекси при стартиране и добавя липсващи начални цени и салда с `ON CONFLICT DO NOTHING`. Не презаписва съществуващите стойности. Това не е система за миграции на вече съществуващи таблици.

`db.js` използва `pg.Pool`, SSL с `rejectUnauthorized: false` (текуща конфигурация) и връща PostgreSQL DATE (OID 1082) като низ, за да избегне изместване на датата при преобразуване на часовата зона.

---

## Backend API

Всички пътища по-долу са относителни към съответния префикс. Защитените заявки използват `Authorization: Bearer <token>`.

### Auth (/api/auth)

- `POST /login` – вход (admin / resident).
- `GET /me` – информация за логнатия потребител.
- `POST /change-password` – смяна на парола.
- `POST /change-username` – смяна на потребителско име (admin).
- `POST /reset-password/:number` – нулиране на парола на живущ (admin).
- `POST /set-security-question` – задаване на таен въпрос (admin).
- `POST /get-security-question` – връща въпроса по username (публичен).
- `POST /reset-with-answer` – проверява отговора и връща старата парола (публичен).
- `GET /my-security-question` – текущ въпрос и отговор (admin).

### Apartments (/api/apartments)

- `GET /` – всички (admin).
- `GET /:number` – един апартамент (admin).
- `PUT /:number` – редакция (admin).

### Charges (/api/charges)

- `GET /?month=YYYY-MM` – такси за месец; генерира записи, когато няма нито един запис за месеца (admin).
- `PUT /:id` – редакция на такса/статус (admin).
- `GET /history/:ap_id` – история за апартамент (admin).
- `GET /history/me` – история за логнатия потребител.
- `POST /recalculate-unpaid` – преизчисляване на неплатени такси (admin).
- `POST /bulk-mark-paid` – масово маркиране като платени (admin).

### Payments (/api/payments)

- `GET /` – списък с филтри (admin).
- `GET /me` – моите плащания (логнат потребител).
- `POST /` – нова допълнителна такса (admin).
- `POST /bulk` – много плащания в транзакция (admin).
- `PUT /:id` – редакция (admin).
- `DELETE /:id` – изтриване (admin).
- `GET /other-unpaid` – апартаменти с неплатени допълнителни такси (admin).

### Expenses (/api/expenses)

- `GET /` – списък с филтри (admin).
- `POST /` – нов разход (admin).
- `PUT /:id` – редакция (admin).
- `DELETE /:id` – изтриване (admin).

### Manual Incomes (/api/manual-incomes)

- `GET /` – списък с филтри (admin).
- `POST /` – нов приход (admin).
- `PUT /:id` – редакция (admin).
- `DELETE /:id` – изтриване (admin).

### Settings (/api/settings)

- `GET /` – параметри от `block_params` (логнат потребител).
- `PUT /` – обновява шестте цени или начално салдо. Предназначен за admin, но в предоставения код има само `requireAuth`, без `requireAdmin` – точка B01 от работния регистър.

### Reports (/api/reports)

- `GET /apartment/:number` – индивидуална справка (admin).
- `GET /monthly?month=YYYY-MM` – месечен отчет с К1 и К2 (admin).

### Health

- `GET /api/health` – проверява дали HTTP сървърът отговаря; не е самостоятелен тест на връзката към базата.

---

## Frontend структура

```text
frontend/src/
├── api.js
├── App.jsx
├── authContext.js
├── AuthProvider.jsx
├── global.css
├── main.jsx
├── useAuth.js
├── assets/
│   ├── domo.png
│   ├── oko1.png
│   ├── oko2.png
│   └── README.md
├── components/
│   ├── AllOtherChargesModal.css
│   ├── AllOtherChargesModal.jsx
│   ├── BulkPaymentModal.css
│   ├── BulkPaymentModal.jsx
│   ├── ChangePasswordModal.css
│   ├── ChangePasswordModal.jsx
│   ├── ChargeDetailsModal.css
│   ├── ChargeDetailsModal.jsx
│   ├── ConfirmModal.css
│   ├── ConfirmModal.jsx
│   ├── EditableCell.jsx
│   ├── ExpensesModal.css
│   ├── ExpensesModal.jsx
│   ├── ForgotPasswordModal.css
│   ├── ForgotPasswordModal.jsx
│   ├── HelpModal.css
│   ├── HelpModal.jsx
│   ├── ManualIncomesModal.css
│   ├── ManualIncomesModal.jsx
│   ├── PrintMonthlyReport.css
│   ├── PrintMonthlyReport.jsx
│   ├── PrintReceipt.css
│   ├── PrintReceipt.jsx
│   ├── ProfileModal.css
│   ├── ProfileModal.jsx
│   ├── ProtectedRoute.jsx
│   ├── SetupQuestionModal.css
│   ├── SetupQuestionModal.jsx
│   ├── Spinner.css
│   ├── Spinner.jsx
│   └── i18n/
│       ├── bg.js
│       └── translate.js
├── hooks/
│   ├── useFocusTrap.js
│   └── useScrollLock.js
├── pages/
│   ├── AdminDashboard.css
│   ├── AdminDashboard.jsx
│   ├── Dashboard.css
│   ├── Login.css
│   ├── Login.jsx
│   ├── ResidentView.css
│   └── ResidentView.jsx
└── utils/
    └── monthUtils.js
```

- `api.js` – Axios, Bearer token и обработка на 401 (изчистване на сесията и пренасочване към вход).
- `authContext.js`, `AuthProvider.jsx`, `useAuth.js` – автентикация и състояние на потребителя.
- `ProtectedRoute.jsx` – защитени страници.
- `EditableCell.jsx` – инлайн редактиране.
- `useFocusTrap.js`, `useScrollLock.js` – управление на фокуса и скрола в модалите.
- `i18n/` – български преводи и форматиране на месеците.
- `utils/monthUtils.js` – допълване на липсващи месеци за визуализация.
- `assets/README.md` – потребителско ръководство, показвано от HelpModal.

### Backend структура

```text
backend/src/
├── database.js
├── db.js
├── index.js
├── jwt.js
├── seed.js
├── routes/
│   ├── apartments.js
│   ├── auth.js
│   ├── charges.js
│   ├── expenses.js
│   ├── manualIncomes.js
│   ├── payments.js
│   ├── reports.js
│   └── settings.js
└── utils/
    └── passwords.js
```

---

## Seed данни

`backend/src/seed.js` дефинира и експортира функция `seed()`:

- Проверява броя на администраторите; при наличен администратор пропуска seed.
- Добавя `start_month` (2026-01) и два наследени параметъра (`monthly_fee`, `manager_fee`).
- Създава 90 апартамента със случайни пароли и `must_change_password = TRUE`.
- Изключва асансьора по подразбиране за етажи 1 и 2.
- Създава първоначален администратор `admin`.

**Важно:** `index.js` не извиква `seed()`, а само `createTables()`. В предоставения `seed.js` няма директно извикване на функцията и няма npm seed скрипт. Първоначалното зареждане на празна тестова база изисква отделно изрично извикване след инициализация. Не изпълнявай seed върху работната база. Началната парола не се преписва в документацията.

---

## Скриптове

### Backend (backend/package.json)

```json
"scripts": {
  "start": "node src/index.js",
  "dev": "nodemon src/index.js"
}
```

### Frontend (frontend/package.json)

```json
"scripts": {
  "dev": "vite",
  "build": "vite build",
  "preview": "vite preview",
  "lint": "eslint ."
}
```

---

## Деплой

### Backend → Render

Работен адрес: https://domoupravitel-backend.onrender.com

1. Web Service, свързан с GitHub repository.
2. Root Directory: `backend`.
3. Build Command: `npm install`.
4. Start Command: `npm start`.
5. Environment Variables: `DATABASE_URL`, `JWT_SECRET`, `PORT=10000`, `FRONTEND_URL=https://blokdom.vercel.app`, `NODE_ENV=production`.

**Забележка:** При заспиване на безплатната услуга първата заявка може да се забави (cold start).

### Frontend → Vercel

Работен адрес: https://blokdom.vercel.app

1. Project, свързан с GitHub repository.
2. Root Directory: `frontend`.
3. Framework Preset: Vite.
4. Build Command: `npm run build`.
5. Output Directory: `dist`.
6. Environment Variable: `VITE_API_URL=https://domoupravitel-backend.onrender.com/api`.

### Актуализиране

Промените се правят локално, тестват се, след което се изпращат в GitHub чрез Source Control във VS Code (commit и push). Render и Vercel са свързани с repository-то. След деплой провери състоянието на двете услуги и визуализацията, без да променяш реални плащания за тест.

---

## Известни особености

### Две каси (К1 и К2)

- **К1 (Поддръжка):** асансьорна такса, асансьорен ток, общ ток, домофон, хонорар. Разходи за поддръжка.
- **К2 (Ремонти):** фонд Р.О., платени допълнителни такси и ръчни приходи (наеми и други). Разходи за ремонти.
- Месечният отчет изчислява начално салдо, приходи, разходи и остатък за всяка каса. В предоставения `reports.js` приходите от такси са по месеца на задължението и статус `paid`, а не по датата на плащане. Това е особеност за обсъждане (B08).
- Началните стойности при създаване са К1 = 350.00 €, К2 = 0.00 €; действителните салда се четат от базата и може да са променени.

### Месечни такси и исторически цени

| Перо | Януари–април 2026 | От май 2026 (базови цени) |
|---|---:|---:|
| Асансьорна такса | 1.13 € | 1.10 € |
| Асансьорен ток | 0.82 € | 0.85 € |
| Общ ток | 0.67 € | 0.65 € |
| Фонд Р.О. | 1.53 € | 3.00 € |
| Дом. сис. | 0.00 € | 1.00 € |
| Хонорар | 0.51 € | 3.00 € |

Използва се една и съща таблица за всички месеци, включително януари–април. За стария период „Дом. сис.“ е 0.00 €. Общ ток и Хонорар са отделни колони. Старите ставки присъстват в `AdminDashboard.jsx` като `oldRates` за предложения при редактиране. Това не означава, че backend автоматично генерира историческите такси с тези цени (B04).

При стандартното автоматично изчисляване трите пера за асансьор и общ ток зависят от съответния брой платци/живущи; фонд, домофон и хонорар са фиксирани на апартамент. Индивидуални изключения се въвеждат ръчно; за историческия хонорар не се приема автоматично същото правило като за текущия. Вече записаните исторически суми не трябва да се преизчисляват по настоящите ставки.

- Етажи 1 и 2 по подразбиране не плащат асансьор, с индивидуални изключения.
- При 0 живущи `calculateCharges()` задава нулев общ и асансьорен ток, но начислява една асансьорна такса на етажи 3–15, плюс фиксираните пера. Съпоставката с преизчисляването остава за проверка (B07).
- Промяната на базовите цени през заглавията на колоните е премахната от интерфейса. Не променяй цените или историческите записи без проверка на последствията.

### Генериране на месеци

- `start_month` е 2026-01 според последното уточнение.
- `GET /charges?month=...` създава таксите, когато за месеца няма записи; взима броя живущи и платци за асансьор от последния наличен предходен месец, когато има такъв.
- Backend не генерира месеци преди `start_month` или повече от 3 месеца напред.
- Частично генерирани месеци и допустимите месеци в интерфейса остават за проверка (B05, F04).
- `fillMissingMonths()` попълва липсващите месеци за визуализация; тези редове не са автоматично реални записи в базата.

### Забрана за минали месеци

В `AdminDashboard.jsx` проверката `isPastMonth` е временно закоментирана, докато домоуправителката въвежда старите данни. След приключване ще възстановим ограничението и ще проверим обхвата му. Не е активирано към датата на документацията.

### Модални прозорци и responsive

Административният интерфейс е предназначен предимно за компютър. При тесен прозорец целта е един външен хоризонтален скрол, без отрязване на съдържанието и без разместване на бутона ×.

Последните тествани от разработчика промени (след предоставения архив):

- `ExpensesModal.css` – `min-width: 750px` за модала.
- `AllOtherChargesModal.css` – `min-width: 780px` за модала.
- `ChargeDetailsModal.jsx` – отделен клас `charge-details-modal` върху `.modal-content`, без предишния inline maxWidth.
- `ChargeDetailsModal.css`:

```css
.charge-details-modal {
  min-width: 780px;
  max-width: 825px;
}

.charge-details-modal .payments-table {
  min-width: 0;
  width: 100%;
}
```

Старият responsive блок за таблиците в този модал е заменен. Общите стилове на останалите модали се запазват. При нормална ширина таблиците се побират в секциите си; при тесен прозорец модалът запазва минималната си ширина.

### История и печат

- Оранжевата рамка в историята на месечните такси отбелязва избрания в основния панел месец, а не статуса на плащането.
- `PrintMonthlyReport` – отчет за К1/К2, оптимизиран за А4.
- `PrintReceipt` – индивидуална разписка.
- `useFocusTrap` не управлява отделния прозорец за print preview на браузъра.

### react-hot-toast close button

Във v2.6.1 няма `closeButton` prop. Използва се `ToastBar` с render функция и `toast.dismiss(t.id)`, със стил `.toast-close-btn` в `global.css`.

### Пароли и достъп

В настоящата реализация паролите са в открит текст и има функция за показване/възстановяване. Това е съзнателно решение за текущия проект, но представлява риск за личните и финансовите данни; не е равностойно на сигурно хеширане. Не е променяно при актуализацията на документацията.

### Работен регистър и безопасно тестване

Предварителните констатации се водят отделно в `domoupravitel-register.md` (B01–B10, F01–F11, D01–D05). Не всички са потвърдени бъгове. F11 (двоен скрол при разходите) е решен според последния тест; потребителският README и настоящият технически README са актуализирани. Останалите точки ще се обсъждат поотделно.

- Преди промени в SQL, финансовата логика или seed – проверка на средата и резервно копие.
- Не използвай работната база за тестови записи. Дори GET на липсващ месец и стартирането на backend могат да пишат в базата.
- Малки промени, 2–3 стъпки, тест и обратна връзка; без излишно преструктуриране.

**Обхват:** Документацията е възстановена от стария технически README, предоставените архиви и package.json, и последните уточнения от разработчика. Не е проверена работещата база, актуалният деплой или окончателният локален код след CSS промените.

---

## 📞 Контакти

За въпроси – geomail@abv.bg.

Приятна работа! 🏢
