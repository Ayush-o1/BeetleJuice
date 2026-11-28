'use strict';

// Demo accounts. The shared password is PUBLIC: it is in the README and, when DEMO_MODE=true, on the sign-in page.
// It must never protect anything that matters. These accounts only ever exist in databases whose name ends in
// _dev, _demo or _test (see demo-reset.js and demo.service.js).
const DEMO_PASSWORD = 'BeetleJuice-Demo-2026';
const DEMO_USERS = [
  ['analyst', 'analyst', 'Priya Nair'],
  ['analyst2', 'analyst', 'Rohan Gupta'],
  ['supervisor', 'supervisor', 'Meera Iyer'],
  ['supervisor2', 'supervisor', 'Arjun Rao'],
  ['auditor', 'auditor', 'Kavya Menon'],
];
const DEMO_USERNAMES = new Set(DEMO_USERS.map(([u]) => u));
module.exports = { DEMO_PASSWORD, DEMO_USERS, DEMO_USERNAMES };
