import pg, { type Pool } from 'pg';
import type { User } from '../../../frontend/src/api/types.ts';
import { HttpError } from '../errors.ts';

export interface Account extends User {
  id: string;
  passwordHash: string;
  blocked: boolean;
}

const COLUMNS = `id, username, role, password_hash as "passwordHash", status = 'BLOCKED' as blocked`;
const UNIQUE_VIOLATION = '23505';

export function createUserRepository(pool: Pool) {
  return {
    async create(email: string, username: string, passwordHash: string): Promise<Account> {
      try {
        const { rows } = await pool.query<Account>(
          `insert into users (email, username, password_hash) values ($1, $2, $3) returning ${COLUMNS}`,
          [email, username, passwordHash],
        );
        return rows[0]!;
      } catch (error) {
        // The database decides, so two sign-ups at the same moment cannot both win.
        if (error instanceof pg.DatabaseError && error.code === UNIQUE_VIOLATION) {
          const field = error.constraint === 'users_email_idx' ? 'email' : 'username';
          const message = `This ${field} is already in use.`;
          throw new HttpError(409, message, [{ field, message }]);
        }
        throw error;
      }
    },

    async findByEmail(email: string): Promise<Account | null> {
      const { rows } = await pool.query<Account>(`select ${COLUMNS} from users where lower(email) = lower($1)`, [
        email,
      ]);
      return rows[0] ?? null;
    },

    async findById(id: string): Promise<Account | null> {
      const { rows } = await pool.query<Account>(`select ${COLUMNS} from users where id = $1`, [id]);
      return rows[0] ?? null;
    },

    async makeAdmin(id: string) {
      await pool.query(`update users set role = 'ADMIN' where id = $1`, [id]);
    },

    async unblock(id: string) {
      await pool.query(`update users set status = 'ACTIVE' where id = $1`, [id]);
    },

    /** Also logs the person out everywhere, in case someone else had the old password. */
    async changePassword(id: string, passwordHash: string) {
      await pool.query(
        `with gone as (delete from sessions where sess ->> 'userId' = $1::text)
         update users set password_hash = $2 where id = $1::bigint`,
        [id, passwordHash],
      );
    },
  };
}

export type UserRepository = ReturnType<typeof createUserRepository>;
