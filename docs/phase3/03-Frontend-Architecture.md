# 4. Frontend Architecture (React)

Builds on the existing prototype (`src/` already has `components/ui`, `components/layout`, `config`, `context`, `data/mock`, `features/dashboard`, `lib`, `pages`, `routes`, `services`, `types`). Phase 4 reorganizes it incrementally; nothing is discarded until its replacement works.

## 4.1 Folder structure (target)

```
src/
├─ app/
│  ├─ App.tsx                    # providers composition
│  ├─ providers.tsx              # QueryClient, Auth, Toast, Router
│  └─ router.tsx                 # route tree, lazy pages, guards
├─ layouts/
│  ├─ AppLayout.tsx              # sidebar + topbar + <Outlet/>
│  ├─ AuthLayout.tsx             # login/reset shell
│  └─ parts/ Sidebar, Topbar, GlobalSearch, NotificationsMenu, ProfileMenu, QuickAdd, Banners
├─ pages/                        # thin route components (compose features)
│  ├─ auth/ Login, ForgotPassword, ResetPassword
│  ├─ dashboard/ DashboardPage
│  ├─ clients/ ClientsPage, ClientProfilePage
│  ├─ policies/ PoliciesPage, PolicyDetailPage
│  ├─ greetings/ BirthdaysPage
│  ├─ lapses/ LapsesPage
│  ├─ reviews/ ReviewsPage
│  ├─ deliveries/ DeliveriesPage
│  ├─ after-sales/ AfterSalesPage
│  ├─ new-business/ NewBusinessPage
│  ├─ pipeline/ PipelinePage
│  ├─ tasks/ TasksPage
│  ├─ email/ EmailCenterPage, ComposePage, TemplateEditorPage
│  ├─ reports/ ReportsPage
│  ├─ settings/ SettingsPage (+ section components), ImportWizardPage
│  └─ system/ NotFound, Forbidden
├─ features/                     # domain logic per module (UI + hooks + schemas)
│  └─ <module>/
│     ├─ components/             # module-specific components
│     ├─ hooks/                  # useClients, useCreateClient, … (TanStack Query)
│     ├─ schemas.ts              # Zod schemas (mirror API validation)
│     ├─ api.ts                  # calls to the API client (typed)
│     ├─ constants.ts            # enums, labels, status → badge maps
│     └─ mappers.ts              # API ↔ view-model transforms
│  (modules: dashboard, clients, policies, greetings, lapses, reviews, deliveries,
│   after-sales, prospects, opportunities, tasks, email, automation, reports, imports, settings, auth)
├─ components/
│  ├─ ui/                        # primitives: Button, Input, Select, Textarea, Checkbox, Switch, Badge,
│  │                             #   Card, Modal, Drawer, Tabs, Tooltip, Dropdown, Toast, Skeleton, EmptyState, Avatar
│  ├─ data/                      # DataTable, Pagination, FilterBar, BulkActionBar, StatCard, StatusBadge, MoneyText, DateText
│  ├─ forms/                     # Field, FormSection, PhoneInput, MoneyInput, DateInput, TagInput, RepeaterField
│  ├─ charts/                    # ChartCard, ChartTooltip, Legend, AreaTrend, BarCompare, Donut, StackedBars
│  ├─ kanban/                    # Board, Column, Card (dnd-kit)
│  ├─ calendar/                  # MonthGrid, DayPanel
│  ├─ feedback/                  # ConfirmDialog, TypedConfirmDialog, ErrorBoundary, ErrorState
│  └─ rich-text/                 # EmailEditor, MergeFieldPicker, SafePreview (sandboxed iframe)
├─ hooks/                        # shared: useDebounce, useClickOutside, useHotkeys, useUnsavedChanges,
│                                #   useDisclosure, useMediaQuery, usePagination, useUrlFilters
├─ context/                      # AuthContext, ToastContext, UiContext (sidebar, quick add)
├─ services/
│  ├─ http/ client.ts            # fetch wrapper: base URL, CSRF, credentials, error normalization, retry on 419
│  ├─ http/ errors.ts            # ApiError, mapValidationErrors → RHF setError
│  ├─ adapters/ live/*.ts, mock/*.ts   # per-resource implementations (selected by VITE_API_MODE)
│  └─ index.ts                   # exports `api.clients.list()` etc. (single seam)
├─ data/mock/                    # mock fixtures + in-memory store used by mock adapters
├─ types/                        # api.ts (generated from OpenAPI), domain.ts, enums.ts
├─ lib/                          # utils.ts (cn, money, dates/Manila), validation primitives, constants, query-keys.ts
├─ config/                       # navigation.ts, chartTheme.ts, env.ts, permissions.ts
├─ styles/                       # index.css (tokens via @theme), print.css
├─ tests/                        # setup, msw handlers, test utils
└─ main.tsx
```

## 4.2 Layers and dependency rule
```
pages  →  features  →  components (ui/data/forms/…)   →  lib/types
              │
              └──→ services (api seam)  →  http client | mock adapters
```
- Pages only compose; features own logic; `components/` is domain-agnostic; only `services/` knows about HTTP. Lower layers never import upper layers (enforced with ESLint `import/no-restricted-paths`).
- Components never import mock data; they call hooks → `api.*` → adapter.

## 4.3 Routing
React Router (data-router `createBrowserRouter`), lazy-loaded pages, route guards:

| Concern | Design |
|---|---|
| Public routes | `/login`, `/forgot-password`, `/reset-password/:token` (redirect to `/dashboard` if authenticated) |
| Protected routes | wrapped by `RequireAuth` (calls `GET /auth/me` once, via query; 401 → `/login?next=…`) |
| Layout routes | `AuthLayout` for public, `AppLayout` for protected |
| Route table | per §2.6 of the UI doc; settings and email use nested routes (`/settings/:section`) |
| Filters in URL | list pages sync `q, status, page, sort` to the query string (`useUrlFilters`) so views are shareable and back-button safe |
| Error handling | route-level `errorElement`, `ErrorBoundary`, 404 route |
| Code splitting | per-route `lazy()`; charts, dnd-kit, rich-text loaded only on their pages |
| Prefetch | hover/focus prefetch of detail queries from list rows |

## 4.4 State management
| State kind | Tool | Notes |
|---|---|---|
| **Server state** (all API data) | **TanStack Query** (proposed, ADR-10) | Query keys per resource from `lib/query-keys.ts`; stale time 30 s lists / 5 min settings; mutation → targeted invalidation; optimistic updates for task complete and Kanban moves with rollback |
| Auth/session | `AuthContext` (wraps `me` query) | user, permissions, login/logout |
| UI state | `UiContext` + local `useState` | sidebar collapsed, quick-add modal, mobile nav |
| Form state | React Hook Form | per form; unsaved-changes guard |
| URL state | `useUrlFilters` | filters, pagination, tabs |
| Persisted preferences | `localStorage` wrapped in try/catch | sidebar, table density, last-used report |
The prototype's `CrmStore` context (local CRUD on mock arrays) is **retired** once the first live module is wired; its logic moves to mock adapters and the Laravel services.

## 4.5 API service layer
```ts
// services/index.ts  (illustrative interface, not implementation)
export const api = {
  auth:        { login, logout, me, … },
  clients:     { list(params), get(id), create(body), update(id, body), archive(id), restore(id), checkDuplicates(body), merge(id, sourceId), timeline(id, cursor), addNote, logContact, bulk, export },
  policies:    { list, get, create, update, changeStatus, installments, recordPayment, … },
  prospects:   { … }, opportunities: { list, board, move, won, lost, … },
  tasks:       { list, calendar, create, update, complete, reopen, bulk, … },
  greetings:   { list, prepare, bulkPrepare, markGreeted, skip, snooze },
  lapses:      { list, summary, contact, dismiss, reminder },
  reviews, deliveries, afterSales, activities, notifications, search,
  email:       { templates, messages, drafts, approve, approveBulk, … },
  automation:  { rules, update, dryRun, run, logs, pause },
  reports:     { production, pipeline, … , export },
  imports:     { upload, preview, commit, rollback, … },
  settings:    { get, update, … },
};
```
- `VITE_API_MODE=mock` → in-memory adapters (prototype data, includes simulated latency and validation errors); `live` → HTTP adapters. Both implement the same TypeScript interface, so the UI cannot tell the difference.
- `http/client.ts`: base URL from env, `credentials: 'include'`, auto CSRF cookie fetch, JSON parsing, normalizes errors to `ApiError {status, code, message, errors}`, handles `401` (redirect to login), `419` (refresh CSRF + retry once), `429` (toast with retry-after), network errors (offline banner).
- Types: generated from `openapi.yaml` (`types/api.ts`); mapping (`snake_case` API ↔ `camelCase` view models) isolated in `mappers.ts`.

## 4.6 Forms and validation
- React Hook Form + Zod resolver; schemas in `features/<module>/schemas.ts` mirror server rules (PH mobile regex, past-date checks, 3–120 title, centavo money parsing, beneficiary 100% refinement).
- Server validation errors (`422 errors{}`) are mapped onto fields via `setError(path, {message})`; non-field errors appear in a form-level alert.
- Shared field components (`Field`, `PhoneInput`, `MoneyInput`, `DateInput`) render label, hint, error with `aria-describedby`.
- Dangerous actions use `TypedConfirmDialog` (button disabled until the exact phrase is typed).
- Money: UI works in pesos strings; `lib/money.ts` converts to/from centavos; no floating-point arithmetic on money.
- Dates: business dates are strings `YYYY-MM-DD`; `lib/manila.ts` provides `todayManila()`, `daysFromToday()`, `formatDate()`; never `new Date('YYYY-MM-DD')` (UTC pitfall).

## 4.7 Custom hooks (initial set)
| Hook | Purpose |
|---|---|
| `useAuth` | current user, login/logout, permissions |
| `use<Resource>List(filters)` | query + pagination + URL sync (`useClients`, `usePolicies`, …) |
| `use<Resource>(id)` / mutations (`useCreateClient`, `useCompleteTask`, `useMoveOpportunity` …) | with invalidation and toasts |
| `useDebounce`, `useClickOutside`, `useHotkeys`, `useMediaQuery`, `useDisclosure` | UI helpers |
| `useUnsavedChanges` | blocks navigation with dirty forms |
| `useBulkSelection` | selection model for tables |
| `useOptimisticTask` | task toggle with rollback |
| `useAutomationPaused` | drives the global banner |
| `usePendingApprovals` | sidebar badge + dashboard strip (polls every 60 s) |

## 4.8 Component specifications (key reusable pieces)
| Component | Props (summary) | Notes |
|---|---|---|
| `DataTable<T>` | `columns, data, loading, selection, onSort, sort, emptyState, rowActions, mobileCard` | sticky header, keyboard row focus, card mode < 640 |
| `FilterBar` | `search, filters[], onChange, onClear, savedViews` | URL-synced |
| `StatusBadge` | `kind, status` | maps enum → tone + icon + label from `constants.ts` |
| `StatCard` | `label, value, delta, goodWhen, icon, href` | already prototyped |
| `Drawer` / `Modal` | `open, onClose, title, size, footer` | focus trap, Esc, portal |
| `ConfirmDialog` / `TypedConfirmDialog` | `title, consequences[], confirmLabel, phrase?` | |
| `Kanban` | `columns, items, onMove, renderCard, renderOverlay` | dnd-kit core + sortable; keyboard sensor; Move menu fallback |
| `MonthGrid` | `month, itemsByDate, onSelectDate` | tasks, greetings, reviews |
| `ChartCard` | `title, legend, chart, table, loading` | chart/table toggle (prototyped) |
| `EmailEditor` | `value, onChange, mergeFields` | sanitized output; preview via sandboxed iframe |
| `ImportWizard` | steps 1–4 | polling progress |

## 4.9 Testing and quality (frontend)
Vitest + React Testing Library for components/hooks; MSW for API tests against the OpenAPI contract; Playwright for critical flows (login → add client → register policy → record payment clears flag → approve email; Kanban keyboard move); `eslint` + `typescript strict`; `axe` checks in CI for key pages.

## 4.10 Performance
Route-level code splitting; Recharts/dnd-kit lazy; virtualized lists only if > 500 rows rendered (server pagination makes this rare); image-free UI; font preloaded; query de-duplication; debounced search (300 ms); memoized table rows.

## 4.11 Migration plan from the prototype
1. Keep prototype running in `mock` mode as the default adapter.
2. Extract `services/adapters/mock/*` from `data/mock/dashboard.ts` and `CrmStore`.
3. Introduce TanStack Query + `api` seam while pages still show mock data.
4. Per module (vertical slice): build live adapter + Laravel endpoints + switch the module to `live`.
5. Remove prototype-only code (`CrmStore`, placeholder pages) when the last module is live.
