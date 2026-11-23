/**
 * The site's server-side Polymarket account (POLYMARKET_PRIVATE_KEY, R58) belongs to ONE person, not to a role
 * (owner, 2026-11-23: "cada usuário tem a sua própria, não importa o cargo"). Only this account sees and moves it;
 * every other account, owners and admins included, trades with its own browser vault (/carteira).
 */
export const REAL_ACCOUNT_USER_ID = "f1ead688-2185-43aa-95a0-b77c1e4d20f4";
export const holdsRealAccount = (userId: string | null | undefined) => userId === REAL_ACCOUNT_USER_ID;
