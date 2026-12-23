// Unit tests must never inherit a real DB target.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'mysql://fixture:fixture@127.0.0.1:1/m2m_test';
