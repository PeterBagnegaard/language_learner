import {
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { AppConfig } from '../config.js';

export type StoredObjectMetadata = {
  byteLength: number | null;
  mediaType: string | null;
};

export interface ObjectStorageProvider {
  createUploadUrl(input: {
    objectKey: string;
    mediaType: string;
  }): Promise<{ url: string; expiresAt: Date }>;
  inspectObject(objectKey: string): Promise<StoredObjectMetadata>;
  createPlaybackUrl(input: {
    objectKey: string;
  }): Promise<{ url: string; expiresAt: Date }>;
}

@Injectable()
export class S3ObjectStorageProvider implements ObjectStorageProvider {
  private readonly internalClient: S3Client;
  private readonly publicSigningClient: S3Client;
  private bucketReady: Promise<void> | null = null;

  constructor(private readonly config: AppConfig) {
    const commonConfiguration = {
      region: config.OBJECT_STORAGE_REGION,
      forcePathStyle: true,
      credentials: {
        accessKeyId: config.OBJECT_STORAGE_ACCESS_KEY,
        secretAccessKey: config.OBJECT_STORAGE_SECRET_KEY,
      },
    };
    this.internalClient = new S3Client({
      endpoint: config.OBJECT_STORAGE_ENDPOINT,
      ...commonConfiguration,
    });
    this.publicSigningClient = new S3Client({
      endpoint:
        config.OBJECT_STORAGE_PUBLIC_ENDPOINT ?? config.OBJECT_STORAGE_ENDPOINT,
      ...commonConfiguration,
    });
  }

  async createUploadUrl(input: {
    objectKey: string;
    mediaType: string;
  }): Promise<{ url: string; expiresAt: Date }> {
    await this.ensureBucket();
    const expiresInSeconds = 10 * 60;
    const command = new PutObjectCommand({
      Bucket: this.config.OBJECT_STORAGE_BUCKET,
      Key: input.objectKey,
      ContentType: input.mediaType,
    });
    return {
      url: await getSignedUrl(this.publicSigningClient, command, {
        expiresIn: expiresInSeconds,
        signableHeaders: new Set(['content-type']),
      }),
      expiresAt: new Date(Date.now() + expiresInSeconds * 1_000),
    };
  }

  async createPlaybackUrl(input: {
    objectKey: string;
  }): Promise<{ url: string; expiresAt: Date }> {
    await this.ensureBucket();
    const expiresInSeconds = 10 * 60;
    const command = new GetObjectCommand({
      Bucket: this.config.OBJECT_STORAGE_BUCKET,
      Key: input.objectKey,
      ResponseContentDisposition: 'inline',
    });
    return {
      url: await getSignedUrl(this.publicSigningClient, command, {
        expiresIn: expiresInSeconds,
      }),
      expiresAt: new Date(Date.now() + expiresInSeconds * 1_000),
    };
  }

  async inspectObject(objectKey: string): Promise<StoredObjectMetadata> {
    try {
      const result = await this.internalClient.send(
        new HeadObjectCommand({
          Bucket: this.config.OBJECT_STORAGE_BUCKET,
          Key: objectKey,
        }),
      );
      return {
        byteLength: result.ContentLength ?? null,
        mediaType: result.ContentType ?? null,
      };
    } catch {
      throw new ServiceUnavailableException(
        'Uploaded media object could not be verified',
      );
    }
  }

  private ensureBucket(): Promise<void> {
    this.bucketReady ??= this.prepareBucket();
    return this.bucketReady;
  }

  private async prepareBucket(): Promise<void> {
    try {
      await this.internalClient.send(
        new HeadBucketCommand({ Bucket: this.config.OBJECT_STORAGE_BUCKET }),
      );
    } catch {
      try {
        await this.internalClient.send(
          new CreateBucketCommand({
            Bucket: this.config.OBJECT_STORAGE_BUCKET,
          }),
        );
      } catch (error) {
        this.bucketReady = null;
        throw new ServiceUnavailableException(
          'Object-storage bucket is unavailable',
          { cause: error },
        );
      }
    }
  }
}
