// Point the app at the test database before any module reads the env.
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  process.env.JWT_SECRET = 'test_secret_test_secret_test_secret_123456';
}

// The ML tests run against a mock of the Python service on a fixed local port.
process.env.AI_SERVICE_URL = 'http://127.0.0.1:8799';
process.env.AI_SERVICE_TOKEN = 'mock_service_token_0123456789';

// Keep the test suite from tripping rate limits; the limiter has its own dedicated test.
