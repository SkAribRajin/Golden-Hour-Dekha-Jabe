import { BANK_NAMES, type BankId } from '../banks.ts';
import type { Database, Row } from '../store/database.ts';
import { hashPassword, hashToken, isPassword, newSessionToken } from './passwords.ts';
import type { BankStatus, Officer, OfficerStatus, Person, PortalLogEntry } from './shapes.ts';

const SESSION_HOURS = 12;

/** Portal accounts, sessions and bank access. */
export class AccountStore {
  private readonly db: Database;
  /** Checked when an email is unknown, so that the answer takes as long as for a wrong password. */
  private readonly dummyHash = hashPassword('nobody has this password');

  constructor(db: Database) {
    this.db = db;
  }

  /** The admin comes from the server's settings. A changed password there takes effect at the next start. */
  async saveAdmin(email: string, password: string): Promise<void> {
    const known = (await this.db.query('SELECT password_hash FROM officers WHERE email = $1', [email.toLowerCase()]))[0];
    if (known && (await isPassword(password, known.password_hash))) return;
    await this.db.query(
      `INSERT INTO officers (name, email, password_hash, role, status) VALUES ('Service admin', $1, $2, 'ADMIN', 'ACTIVE')
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'ADMIN', bank = NULL, status = 'ACTIVE'`,
      [email.toLowerCase(), await hashPassword(password)]);
  }

  /** Returns false when the email is already used. */
  async signUp(name: string, email: string, password: string, bank: BankId): Promise<boolean> {
    const rows = await this.db.query(
      `INSERT INTO officers (name, email, password_hash, role, bank) VALUES ($1, $2, $3, 'OFFICER', $4) ON CONFLICT (email) DO NOTHING RETURNING id`,
      [name, email.toLowerCase(), await hashPassword(password), bank]);
    return rows.length > 0;
  }

  /** Returns a session token, or null when the email or the password is wrong. */
  async signIn(email: string, password: string): Promise<string | null> {
    const row = (await this.db.query('SELECT id, password_hash FROM officers WHERE email = $1', [email.toLowerCase()]))[0];
    const isRight = await isPassword(password, row?.password_hash ?? (await this.dummyHash));
    if (!row || !isRight) return null;
    const token = newSessionToken();
    await this.db.query(`INSERT INTO sessions (token_hash, officer_id, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3))`,
      [hashToken(token), row.id, SESSION_HOURS]);
    return token;
  }

  async signOut(token: string): Promise<void> {
    await this.db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
  }

  /** Read on every request, so an approval or a suspension works at once. */
  async personOf(token: string): Promise<Person | null> {
    const row = (await this.db.query(
      `SELECT o.id, o.name, o.email, o.role, o.bank, o.status, b.status AS bank_status
       FROM sessions s JOIN officers o ON o.id = s.officer_id LEFT JOIN bank_access b ON b.bank = o.bank
       WHERE s.token_hash = $1 AND s.expires_at > now()`, [hashToken(token)]))[0];
    if (!row) return null;
    return { ...toOfficer(row), role: row.role, access: accessOf(row) };
  }

  async officers(): Promise<Officer[]> {
    return (await this.db.query(`SELECT id, name, email, bank, status, created_at FROM officers WHERE role = 'OFFICER' ORDER BY id`)).map(toOfficer);
  }

  async bankStatuses(): Promise<Record<BankId, BankStatus>> {
    const rows = await this.db.query('SELECT bank, status FROM bank_access');
    const waiting = new Set((await this.officers()).filter((officer) => officer.status === 'PENDING').map((officer) => officer.bank));
    return Object.fromEntries(Object.keys(BANK_NAMES).map((bank) => [
      bank, rows.find((row) => row.bank === bank)?.status ?? (waiting.has(bank) ? 'PENDING' : 'NOT_SUBSCRIBED'),
    ])) as Record<BankId, BankStatus>;
  }

  /** Approving a bank's first officer opens the bank's portal. It never lifts a suspension. */
  async decideOfficer(id: number, status: Exclude<OfficerStatus, 'PENDING'>, by: string): Promise<boolean> {
    const row = (await this.db.query(`UPDATE officers SET status = $2 WHERE id = $1 AND role = 'OFFICER' RETURNING email, bank`, [id, status]))[0];
    if (!row) return false;
    if (status === 'ACTIVE') await this.db.query(`INSERT INTO bank_access (bank, status) VALUES ($1, 'ACTIVE') ON CONFLICT DO NOTHING`, [row.bank]);
    await this.log(by, status === 'ACTIVE' ? 'approved officer' : 'refused officer', `${row.email} (${row.bank})`);
    return true;
  }

  /** Only a bank that was approved before can be suspended or restored. */
  async setBankAccess(bank: BankId, status: 'ACTIVE' | 'SUSPENDED', by: string): Promise<boolean> {
    const rows = await this.db.query('UPDATE bank_access SET status = $2 WHERE bank = $1 RETURNING bank', [bank, status]);
    if (rows.length === 0) return false;
    await this.log(by, status === 'ACTIVE' ? 'restored bank' : 'suspended bank', bank);
    return true;
  }

  async log(actor: string, action: string, target: string): Promise<void> {
    await this.db.query('INSERT INTO portal_log (actor, action, target) VALUES ($1, $2, $3)', [actor, action, target]);
  }

  async recentLog(): Promise<PortalLogEntry[]> {
    return (await this.db.query('SELECT actor, action, target, at FROM portal_log ORDER BY id DESC LIMIT 50'))
      .map((row) => ({ actor: row.actor, action: row.action, target: row.target, at: new Date(row.at).toISOString() }));
  }
}

function accessOf(row: Row): Person['access'] {
  if (row.role === 'ADMIN') return 'OPEN';
  if (row.status !== 'ACTIVE') return row.status;
  return row.bank_status === 'ACTIVE' ? 'OPEN' : 'SUSPENDED';
}

function toOfficer(row: Row): Officer {
  return { id: Number(row.id), name: row.name, email: row.email, bank: row.bank, status: row.status };
}
