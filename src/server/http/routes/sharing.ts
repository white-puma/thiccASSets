import { z } from 'zod';
import {
  FILE_SIZES,
  privateCountSchema,
  sharedAssetSchema,
  sharedPageSchema,
  sharedQuerySchema,
  shareInputSchema,
  shareSchema,
} from '../../../shared/schemas.ts';
import { openFile } from '../../services/files.ts';
import { countPrivate, deletePrivate } from '../../services/private-items.ts';
import {
  addShare,
  deleteShare,
  getShared,
  listShared,
  listShares,
  sharedFiles,
} from '../../services/shares.ts';
import { currentHousehold, currentSession, currentViewer } from '../access.ts';
import type { AppDeps } from '../app.ts';
import { FILES_LIMIT, sendFile } from './files.ts';
import {
  type Api,
  HOUSEHOLD as base,
  idParam,
  noContent,
  householdParams as params,
} from './types.ts';

const manage = { access: { household: 'guests.share' } } as const;
const read = { access: { household: 'shared.read' } } as const;
const members = { access: { household: 'members.manage' } } as const;
const tags = ['Sharing with guests'];

export function sharingRoutes(api: Api, deps: AppDeps): void {
  const { db } = deps;

  api.get(
    `${base}/shares`,
    {
      config: manage,
      schema: {
        tags,
        summary: 'What each guest may see',
        params,
        response: { 200: z.array(shareSchema) },
      },
    },
    (request) => listShares(db, currentHousehold(request).householdId),
  );

  api.post(
    `${base}/shares`,
    {
      config: manage,
      schema: {
        tags,
        summary: 'Let a guest see an asset, or a location with everything in it',
        params,
        body: shareInputSchema,
        response: { 201: shareSchema },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const added = addShare(db, currentSession(request).user, householdId, request.body);
      return reply.status(201).send(added);
    },
  );

  api.delete(
    `${base}/shares/:shareId`,
    {
      config: manage,
      schema: { tags, params: params.extend({ shareId: idParam }), response: { 204: noContent } },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      deleteShare(db, currentSession(request).user, householdId, request.params.shareId);
      return reply.status(204).send(null);
    },
  );

  // For the guests themselves. No other route tells them anything about assets.

  api.get(
    `${base}/shared`,
    {
      config: read,
      schema: {
        tags,
        summary: 'What is shared with whoever is asking, as a guest',
        params,
        querystring: sharedQuerySchema,
        response: { 200: sharedPageSchema },
      },
    },
    (request) => listShared(db, currentViewer(request), request.query),
  );

  api.get(
    `${base}/shared/assets/:assetId`,
    {
      config: read,
      schema: {
        tags,
        params: params.extend({ assetId: idParam }),
        response: { 200: sharedAssetSchema },
      },
    },
    (request) => getShared(db, currentViewer(request), request.params.assetId),
  );

  api.get(
    `${base}/shared/files/:fileId/:size`,
    {
      config: { ...read, rateLimit: FILES_LIMIT },
      schema: {
        tags,
        summary: 'A photo or manual of something shared: `thumb`, `view` or the `full` file',
        params: params.extend({ fileId: idParam, size: z.enum(FILE_SIZES) }),
        querystring: z.object({ download: z.stringbool().default(false) }),
      },
    },
    async (request, reply) => {
      const { fileId, size } = request.params;
      const allowed = sharedFiles(db, currentViewer(request));
      const file = await openFile(deps, allowed, fileId, size);
      return sendFile(reply, file, request.query.download);
    },
  );

  // Private assets, of which administrators learn only how many there are.

  api.get(
    `${base}/private-items`,
    {
      config: members,
      schema: {
        tags: ['Members'],
        summary: 'How many private assets each person has, and nothing else about them',
        params,
        response: { 200: z.array(privateCountSchema) },
      },
    },
    (request) => countPrivate(db, currentHousehold(request).householdId),
  );

  api.delete(
    `${base}/private-items/:userId`,
    {
      config: members,
      schema: {
        tags: ['Members'],
        summary: 'Delete for good the private assets of somebody who left the household',
        params: params.extend({ userId: idParam }),
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      deletePrivate(db, currentSession(request).user, householdId, request.params.userId);
      return reply.status(204).send(null);
    },
  );
}
