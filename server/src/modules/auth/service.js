const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../../config/db');
const env = require('../../config/env');
const { conflict, unauthorized } = require('../../utils/httpError');

const BCRYPT_ROUNDS = 12;
// A real hash of a random value, so login timing is the same for unknown emails.
const DUMMY_HASH = bcrypt.hashSync(require('crypto').randomBytes(16).toString('hex'), BCRYPT_ROUNDS);

function signToken(userId) {
  return jwt.sign({ sub: String(userId) }, env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.JWT_EXPIRES_IN,
  });
}

function publicUser(u) {
  return { id: String(u.id), email: u.email, full_name: u.full_name };
}

async function register({ email, password, full_name }) {
  const existing = await db('users').where({ email }).first();
  if (existing) throw conflict('An account with this email already exists');
  const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const [user] = await db('users')
    .insert({ email, password_hash, full_name })
    .returning(['id', 'email', 'full_name']);
  return { token: signToken(user.id), user: publicUser(user) };
}

async function login({ email, password }) {
  const user = await db('users').where({ email }).first();
  // Compare even when the user is missing, to avoid a timing-based account probe.
  const hash = user ? user.password_hash : DUMMY_HASH;
  const ok = await bcrypt.compare(password, hash);
  if (!user || !ok) throw unauthorized('Invalid email or password');
  return { token: signToken(user.id), user: publicUser(user) };
}

async function getUser(id) {
  const user = await db('users').where({ id }).first(['id', 'email', 'full_name']);
  if (!user) throw unauthorized();
  return publicUser(user);
}

module.exports = { register, login, getUser };
