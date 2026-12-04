// Every section of MyFin in one list, used by the Mac sidebar, the Home shortcuts and the More screen.
const I = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const ICONS = {
  bills: I('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>'),
  props: I('<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/>'),
  vehicles: I('<path d="M4 16v-4l2-5h12l2 5v4"/><path d="M3 16h18v2H3z"/><circle cx="7.5" cy="18.5" r="1.5"/><circle cx="16.5" cy="18.5" r="1.5"/>'),
  edu: I('<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/>'),
  claims: I('<path d="M4 7h16v12H4z"/><path d="M9 7V5h6v2M4 12h16"/>'),
  zakat: I('<circle cx="12" cy="12" r="8"/><path d="M12 7v10M9.5 9.5h4a1.8 1.8 0 0 1 0 3.5h-3a1.8 1.8 0 0 0 0 3.5h4"/>'),
  family: I('<circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.4"/><path d="M3 19c0-3 2.2-5 5-5s5 2 5 5M14 19c0-2.4 1.4-4 3.5-4S21 16.6 21 19"/>'),
  plan: I('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>'),
  reports: I('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  import: I('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>'),
  inbox: I('<path d="M3 13h5l2 3h4l2-3h5"/><path d="M5 5h14l2 8v6H3v-6z"/>'),
  categories: I('<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>'),
  services: I('<path d="M7 18a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.5A3.8 3.8 0 0 1 17.5 18z"/>'),
  calendar: I('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>'),
  health: I('<path d="M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6z"/><path d="m9 12 2 2 4-4"/>'),
  security: I('<rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
  settings: I('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>'),
};
export const SECTIONS = [
  ['Life', [['bills', 'Bills & subscriptions', 'Due dates, renewals, what you pay every month'], ['props', 'Property', 'Homes, rent, deposits, construction'], ['vehicles', 'Vehicles', 'Fuel, running costs, renewals'], ['edu', 'Education', 'Children, schools, fees'], ['claims', 'Company claims', 'Expenses to be reimbursed'], ['zakat', 'Zakat', 'Calculate, pay and keep a record'], ['family', 'Family companion', 'Expenses recorded by family on their phone']]],
  ['Money', [['plan', 'Budgets & goals', 'Monthly limits and savings targets'], ['reports', 'Reports', 'Income, spending, categories, countries, export'], ['import', 'Import statement', 'Bank or card CSV, with duplicate check and reconciliation'], ['inbox', 'Financial inbox', 'Bills and receipts found in Gmail'], ['categories', 'Categories', 'Add, rename or hide categories']]],
  ['App', [['services', 'Connected services', 'What is connected, what it can see, what it costs'], ['calendar', 'Calendar reminders', "Due dates in your phone's Calendar"], ['health', 'Security & cost check', 'What to review, what MyFin costs'], ['security', 'Security', 'Lock, PIN, recovery key, backups'], ['settings', 'Settings', 'Currencies, number format, theme']]],
];
export const ALL = SECTIONS.flatMap(([, items]) => items);
export const SHORT = { bills: 'Bills', props: 'Property', vehicles: 'Vehicles', edu: 'Education', claims: 'Claims', zakat: 'Zakat', family: 'Family', plan: 'Budgets', reports: 'Reports', import: 'Import', inbox: 'Inbox', categories: 'Categories', services: 'Services', calendar: 'Calendar', health: 'Check', security: 'Security', settings: 'Settings' };
export const DEFAULT_SHORTCUTS = ['bills', 'zakat', 'family', 'plan', 'reports', 'import', 'edu'];
// Detail screens highlight their section in the sidebar.
export const PARENT = { bill: 'bills', prop: 'props', vehicle: 'vehicles', child: 'edu', zrec: 'zakat', imported: 'import' };
