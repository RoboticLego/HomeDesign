import { pool } from './db';
import { migrate } from './migrate';

migrate()
  .then(() => pool.end())
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
