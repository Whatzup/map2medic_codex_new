import mysql from 'mysql2/promise';
import { MYSQL_CONFIG } from '../server/config.ts';

let connection;
try {
  connection = await mysql.createConnection({ ...MYSQL_CONFIG, connectTimeout: 5000 });
  await connection.ping();
  console.log('MySQL authentication and ping succeeded.');
} catch (error) {
  const code = error.code || error.errors?.[0]?.code;
  console.error('MySQL connection failed', /^[A-Z0-9_]+$/.test(code) ? code : 'UNKNOWN');
  process.exitCode = 1;
} finally {
  connection?.destroy();
}
