import { randomBytes, randomUUID } from 'node:crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { afterAll, describe, expect, it } from 'vitest';
import { loadWorkerConfig } from '../config';
import { createS3Client } from './s3-client';

const config = loadWorkerConfig();
const s3 = createS3Client(config);
const Bucket = config.S3_BUCKET;
const prefix = `integration/${randomUUID()}`;
const keys: string[] = [];

function key(name: string): string {
  const value = `${prefix}/${name}`;
  keys.push(value);
  return value;
}

afterAll(async () => {
  await Promise.all(keys.map((Key) => s3.send(new DeleteObjectCommand({ Bucket, Key }))));
  s3.destroy();
});

describe('local S3 storage', () => {
  it('uploads and downloads an object', async () => {
    const Key = key('hello.txt');
    await s3.send(new PutObjectCommand({ Bucket, Key, Body: 'hello', ContentType: 'text/plain' }));

    const object = await s3.send(new GetObjectCommand({ Bucket, Key }));

    expect(await object.Body?.transformToString()).toBe('hello');
  });

  it('serves a presigned download URL', async () => {
    const Key = key('presigned.txt');
    await s3.send(new PutObjectCommand({ Bucket, Key, Body: 'signed' }));

    const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket, Key }), { expiresIn: 60 });
    const response = await fetch(url);

    expect(response.status).toBe(200);
    expect(await response.text()).toBe('signed');
  });

  it('completes a multipart upload', async () => {
    const Key = key('multipart.bin');
    const size = 11 * 1024 * 1024;

    await new Upload({
      client: s3,
      params: { Bucket, Key, Body: randomBytes(size) },
      partSize: 5 * 1024 * 1024,
      queueSize: 2,
    }).done();

    const head = await s3.send(new HeadObjectCommand({ Bucket, Key }));
    expect(head.ContentLength).toBe(size);
  });
});
