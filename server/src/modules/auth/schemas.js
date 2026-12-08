const { z } = require('zod');

const password = z.string().min(8, 'Password must be at least 8 characters').max(128);

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  password,
  full_name: z.string().trim().min(1).max(150),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

module.exports = { registerSchema, loginSchema };
