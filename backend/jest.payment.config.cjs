// Offline integrity suite: intentionally excludes application test setup and live databases.
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/payment-integrity.test.js'],
  transform: {},
};
