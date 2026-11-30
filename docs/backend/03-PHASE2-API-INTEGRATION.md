# Phase 2: Frontend ↔ Laravel API integration

The React app now reads and writes real MySQL data through the Laravel API (`/api/v1`). The screens did not change: the live adapters (`src/services/adapters/live/`) implement the same `Api` contract as the mock adapters, and the Laravel services port the mock business rules line by line.

## How to run it

1. Start **MySQL** in the XAMPP Control Panel.
2. Start the API: `cd backend` and then `php artisan serve` (port 8000).
3. Start the app: `npm run dev` (port 5173). It uses `.env.development`, which sets `VITE_API_MODE=live`. Vite forwards `/api` and `/sanctum` to port 8000.
4. Sign in as the advisor email with the password set by `advisor:create`.

Other ways to run it:

- `npm run dev:demo` runs the offline demo with sample data (`.env.demo`, mock mode).
- Tests always run in mock mode.

## Modes

| Mode | When | Data |
|---|---|---|
| live | `npm run dev`, `npm run build` | MySQL, through Laravel (only the signed-in advisor's records) |
| mock | `npm run dev:demo`, `vitest` | In-memory sample data |

## Endpoints (all under `/api/v1`, all private except health / login / forgot / reset)

**Auth**

- `POST auth/login`
- `GET auth/me`
- `POST auth/logout`
- `PUT auth/password`
- `POST auth/forgot-password`
- `POST auth/reset-password`

**Dashboard and app shell**

- `GET dashboard/summary`
- `GET dashboard/panels`
- `GET dashboard/charts`
- `GET system/status`
- `GET search?q=`
- `GET notifications`
- `POST notifications/{id}/read`
- `POST notifications/read-all`
- `DELETE notifications/{id}`

**Clients**

- `GET clients` (paginated)
- `GET clients/all`
- `GET clients/tags`
- `POST clients` (returns 409 `duplicate` with the matches in `data` unless `allowDuplicate` is set)
- `POST clients/quick`
- `POST clients/bulk-tag`
- `GET|PUT clients/{id}`
- `POST clients/{id}/archive|restore|convert`
- `DELETE clients/{id}` (permanent; only archived clients without policies or New Business cases, else 409 `BR-CLI-05`)
- `POST|DELETE clients/{id}/notes`
- `POST|DELETE clients/{id}/dependents`
- `POST|DELETE clients/{id}/documents`

**Tasks and appointments**

- `GET|POST tasks`
- `POST tasks/{id}/complete|reopen|reschedule`
- `DELETE tasks/{id}`
- `POST appointments`

**Policies and payments**

- `GET policies`
- `GET policies/all`
- `GET policies/owners`
- `POST policies`
- `GET|PUT policies/{id}`
- `POST policies/{id}/status`
- `POST|DELETE policies/{id}/documents`
- `GET payments`
- `GET payments/all`
- `GET payments/summary`
- `POST payments/installments/{id}`
- `POST payments/installments/{id}/payments/{pid}/verify`
- `DELETE payments/installments/{id}/payments/{pid}`

**Lapses and greetings**

- `GET lapses`
- `GET|POST lapses/{installmentId}/follow-ups`
- `GET celebrations`
- `POST celebrations/greeting`

**Email Center**

- `GET|POST email/drafts`
- `PUT email/drafts/{id}`
- `POST email/drafts/{id}/approve|reject|cancel|send`
- `POST email/reminders/{installmentId}`
- `GET|POST email/templates`
- `DELETE email/templates/{id}`

**Servicing**

- `GET|POST reviews`
- `POST reviews/{id}/schedule|complete|skip|reopen`
- `GET deliveries`
- `POST deliveries/{id}/schedule|delivered|signed`
- `GET|POST after-sales`
- `POST after-sales/{id}/complete|reopen`
- `DELETE after-sales/{id}`

**Sales**

- `GET|POST new-business`
- `POST new-business/{id}/stage`
- `POST new-business/{id}/requirements/{rid}/toggle`
- `POST new-business/{id}/medical`
- `GET|POST pipeline`
- `POST pipeline/{id}/move`
- `DELETE pipeline/{id}`

**Client updates, reports and settings**

- `GET|POST client-updates`
- `POST client-updates/{id}/send`
- `DELETE client-updates/{id}`
- `GET client-updates/{id}/image` (owner only)
- `GET reports/overview?months=3|6|12`
- `GET settings`
- `PUT settings/profile|automation|target`
- `GET|POST settings/imports`
- `POST settings/imports/preview`
- `GET|POST settings/backups`
- `GET settings/audit`

The API has 111 routes in total.

## Rules enforced on the server

**Data access**

- **Ownership:** every query is scoped to the signed-in advisor. Another advisor's record returns 404, never 403.

**Clients and policies**

- **Clients:** duplicates are detected (BR-CLI-03). A client with active policies can only be archived when you confirm (BR-POL-05). A prospect needs a birth date before conversion. The issue year runs from 2015 to now.
- **Policies:** policy numbers are unique per advisor. Only the allowed status changes are accepted, and some need a reason. A policy is marked Lapsed only when you confirm (BR-SAFE-01); nothing is ever lapsed automatically. Beneficiaries must total 100%.
- **Premiums:** overdue, partial and pending verification are derived from the data and never stored. A verified payment cannot be deleted.

**Email and client updates**

- **Email:** nothing is sent without approval (BR-SAFE-02). Edits are only allowed while a draft is pending. There is one reminder per installment and one greeting per occasion.
- **Client updates:** sending needs `confirmed: true`. The picture must be a real JPG or PNG (the file signature is checked) and at most 5 MB. It is stored in `storage/app/private` and served only to its owner.

**Sales and lapses**

- **New Business:** proof of income is not collected. The medical exam is not needed by default and is switched on per application. Approval needs every needed requirement, and Issued needs Approved first.
- **Lapses:** a policy is flagged once a premium is 5 or more days overdue (configurable). The flag never changes the policy itself.

## Starter data (not dummy data)

- The first time an advisor opens the Email Center, the app creates 8 editable email templates for them: birthday, anniversary, premium reminder and the others.
- One advisor-settings row with the confirmed defaults is created per advisor.
- When a policy becomes In force, a Policy Delivery record ("For delivery") is opened for it.

## Not live yet (labelled in the UI)

| Feature | Current behaviour | Planned |
|---|---|---|
| Email delivery | Approve and Send mark an email as sent. Nothing is delivered. | Mail provider or SMTP (later phase) |
| File uploads (client, policy, receipt, signed delivery) | The file's name, size and type are saved; the file itself is not uploaded | Private file storage (later phase) |
| Reminder scheduler | The rules are saved; reminders are prepared by hand from each page | Scheduled job (later phase) |
| Restore from backup | Only the export (JSON download) is available | Later phase |
| "Automation paused" banner | Always off; nothing pauses yet | Arrives with the scheduler |
| Monthly sales target | Starts at ₱0 for a new advisor, so attainment shows 0% until it is set in Settings | n/a |
