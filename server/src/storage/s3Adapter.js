/**
 * S3 backend for production. Uses the default AWS credential chain
 * (AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY from .env, or an IAM role).
 * Not exercised by the local test suite: it needs a real bucket.
 */
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const env = require('../config/env');

let client;
const s3 = () => {
  if (!env.S3_BUCKET) throw new Error('S3_BUCKET is not configured');
  if (!client) client = new S3Client({ region: env.S3_REGION });
  return client;
};

async function put(key, buffer, contentType) {
  await s3().send(new PutObjectCommand({
    Bucket: env.S3_BUCKET, Key: key, Body: buffer, ContentType: contentType, ServerSideEncryption: 'AES256',
  }));
}

async function get(key) {
  const res = await s3().send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  return Buffer.from(await res.Body.transformToByteArray());
}

async function remove(key) {
  await s3().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
}

module.exports = { put, get, remove };
