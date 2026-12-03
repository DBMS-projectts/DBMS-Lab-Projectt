/* The only shared mutable state: who is signed in. */
export const state = { me: null };

const STAFF_ROLES = ["ADMIN", "LIBRARIAN"];
export function roleOf(me) { return String(me?.role ?? "").toUpperCase(); }
export function isStaff() { return STAFF_ROLES.includes(roleOf(state.me)); }
export function isSignedIn() { return state.me !== null; }
