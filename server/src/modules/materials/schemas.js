const { z } = require('zod');

const fields = {
  name: z.string().trim().min(1).max(200),
  unit: z.string().trim().min(1).max(30),
};
const createSchema = z.object(fields);
const updateSchema = z.object(fields).partial().refine((v) => Object.keys(v).length > 0, 'At least one field is required');

module.exports = { createSchema, updateSchema };
