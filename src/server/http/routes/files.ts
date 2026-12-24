import { Readable } from 'node:stream';
import type { FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  assetFileSchema,
  FILE_SIZES,
  updateFileSchema,
  uploadQuerySchema,
} from '../../../shared/schemas.ts';
import { AppError } from '../../errors.ts';
import { addFile, deleteFile, openFile, putFirst, updateFile } from '../../services/files.ts';
import { visibleTo } from '../../services/visibility.ts';
import { currentHousehold, currentSession, currentViewer } from '../access.ts';
import type { AppDeps } from '../app.ts';
import {
  type Api,
  HOUSEHOLD as base,
  idParam,
  noContent,
  householdParams as params,
} from './types.ts';

const read = { access: { household: 'assets.read' } } as const;
const write = { access: { household: 'assets.write' } } as const;
const tags = ['Photos and documents'];

/** One page of a list asks for fifty small pictures. */
export const FILES_LIMIT = { max: 3000, timeWindow: '1 minute' } as const;

/** Shown in the browser. Anything else is saved, so that no upload can act as a page here. */
const SHOWN = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

/** The same for whoever is asking, after somebody else has decided that they may have it. */
export function sendFile(
  reply: FastifyReply,
  file: Awaited<ReturnType<typeof openFile>>,
  download: boolean,
) {
  const shown = SHOWN.includes(file.mediaType) && !download;
  const name = encodeURIComponent(file.name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16)}`,
  );
  return (
    reply
      .type(shown ? file.mediaType : 'application/octet-stream')
      .header('content-length', file.sizeBytes)
      .header('content-disposition', `${shown ? 'inline' : 'attachment'}; filename*=UTF-8''${name}`)
      // What is at this address never changes. "private" keeps it out of shared caches.
      .header('cache-control', 'private, max-age=31536000, immutable')
      .send(file.stream)
  );
}

export function fileRoutes(api: Api, deps: AppDeps): void {
  const { db } = deps;
  const assetParams = params.extend({ assetId: idParam });
  const fileParams = assetParams.extend({ fileId: idParam });

  // The body is the file itself. It goes straight to the disk, so its size takes no memory.
  api.register(async (uploads) => {
    uploads.addContentTypeParser('application/octet-stream', (_request, payload, done) =>
      done(null, payload),
    );
    uploads.withTypeProvider<ZodTypeProvider>().post(
      `${base}/assets/:assetId/files`,
      {
        config: write,
        schema: {
          tags,
          summary: 'Add a photo or document. The body is the file itself.',
          consumes: ['application/octet-stream'],
          params: assetParams,
          querystring: uploadQuerySchema,
          response: { 201: assetFileSchema },
        },
      },
      async (request, reply) => {
        const { body } = request;
        if (!(body instanceof Readable)) {
          throw new AppError('validation', 'Send the file as application/octet-stream.');
        }
        const file = await addFile(
          deps,
          currentSession(request).user,
          currentHousehold(request).householdId,
          request.params.assetId,
          request.query,
          body,
          Number(request.headers['content-length'] ?? 0),
        );
        return reply.status(201).send(file);
      },
    );
  });

  api.put(
    `${base}/assets/:assetId/files/:fileId`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Rename a file, or say what kind it is',
        params: fileParams,
        body: updateFileSchema,
        response: { 200: assetFileSchema },
      },
    },
    (request) => {
      const { householdId } = currentHousehold(request);
      const { assetId, fileId } = request.params;
      const { user } = currentSession(request);
      return updateFile(db, user, householdId, assetId, fileId, request.body);
    },
  );

  api.post(
    `${base}/assets/:assetId/files/:fileId/first`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Make a photo the one that stands for its asset',
        params: fileParams,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { assetId, fileId } = request.params;
      putFirst(db, currentViewer(request), assetId, fileId);
      return reply.status(204).send(null);
    },
  );

  api.delete(
    `${base}/assets/:assetId/files/:fileId`,
    {
      config: write,
      schema: { tags, params: fileParams, response: { 204: noContent } },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const { assetId, fileId } = request.params;
      deleteFile(db, currentSession(request).user, householdId, assetId, fileId);
      return reply.status(204).send(null);
    },
  );

  api.get(
    `${base}/files/:fileId/:size`,
    {
      config: { ...read, rateLimit: FILES_LIMIT },
      schema: {
        tags,
        summary: 'A photo or document: `thumb`, `view` or the `full` file',
        params: params.extend({ fileId: idParam, size: z.enum(FILE_SIZES) }),
        querystring: z.object({ download: z.stringbool().default(false) }),
      },
    },
    async (request, reply) => {
      const { fileId, size } = request.params;
      const file = await openFile(deps, visibleTo(currentViewer(request)), fileId, size);
      return sendFile(reply, file, request.query.download);
    },
  );
}
