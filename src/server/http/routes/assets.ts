import { z } from 'zod';
import {
  assetExportSchema,
  assetLinkSchema,
  assetPageSchema,
  assetQuerySchema,
  assetSchema,
  assetSummarySchema,
  auditPageSchema,
  bulkAssetsSchema,
  copiesSchema,
  createAssetSchema,
  importedSchema,
  importReportSchema,
  importSchema,
  linkInputSchema,
  moveAssetSchema,
  notCopiesSchema,
  pageQuerySchema,
  setStockSchema,
  similarQuerySchema,
  updateAssetSchema,
  valuationInputSchema,
} from '../../../shared/schemas.ts';
import {
  changeAssets,
  createAsset,
  deleteForGood,
  emptyTrash,
  exportAssets,
  getAsset,
  listAssets,
  moveAsset,
  setStock,
  updateAsset,
} from '../../services/assets.ts';
import { listAudit } from '../../services/audit.ts';
import { findCopies, findSimilar, keepApart } from '../../services/copies.ts';
import { checkImport, importAssets } from '../../services/import.ts';
import { addLink, deleteLink, listLinks } from '../../services/links.ts';
import { addValuation, deleteValuation } from '../../services/values.ts';
import { currentHousehold, currentSession } from '../access.ts';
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
const tags = ['Assets'];

export function assetRoutes(api: Api, { db }: AppDeps): void {
  const assetParams = params.extend({ assetId: idParam });

  api.get(
    `${base}/assets`,
    {
      config: read,
      schema: {
        tags,
        summary: 'Search and filter. Use `none` as a location, category or owner to find gaps.',
        params,
        querystring: assetQuerySchema,
        response: { 200: assetPageSchema },
      },
    },
    (request) => listAssets(db, currentHousehold(request).householdId, request.query),
  );

  api.post(
    `${base}/assets`,
    {
      config: write,
      schema: { tags, params, body: createAssetSchema, response: { 201: assetSchema } },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const created = createAsset(db, currentSession(request).user, householdId, request.body);
      return reply.status(201).send(created);
    },
  );

  api.post(
    `${base}/assets/bulk`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Make the same change to many assets, or to none of them if one is refused',
        params,
        body: bulkAssetsSchema,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const { ids, change } = request.body;
      changeAssets(db, currentSession(request).user, householdId, ids, change);
      return reply.status(204).send(null);
    },
  );

  api.get(
    `${base}/assets/export`,
    {
      config: read,
      schema: {
        tags,
        summary: 'The same as the search, with everything about each asset',
        params,
        querystring: assetQuerySchema,
        response: { 200: assetExportSchema },
      },
    },
    (request) => exportAssets(db, currentHousehold(request).householdId, request.query),
  );

  // Thousands of rows take more room than any other request.
  const bodyLimit = 32 * 1024 * 1024;
  api.post(
    `${base}/assets/import/check`,
    {
      config: write,
      bodyLimit,
      schema: {
        tags,
        summary: 'What an import would add, row by row. Changes nothing.',
        params,
        body: importSchema,
        response: { 200: importReportSchema },
      },
    },
    (request) => checkImport(db, currentHousehold(request).householdId, request.body),
  );

  api.post(
    `${base}/assets/import`,
    {
      config: write,
      bodyLimit,
      schema: {
        tags,
        summary: 'Add many assets at once, from the rows of a spreadsheet',
        params,
        body: importSchema,
        response: { 200: importedSchema },
      },
    },
    (request) => {
      const { householdId } = currentHousehold(request);
      return importAssets(db, currentSession(request).user, householdId, request.body);
    },
  );

  api.get(
    `${base}/assets/copies`,
    {
      config: read,
      schema: {
        tags,
        summary: 'Groups of assets that may be the same thing, added more than once',
        params,
        response: { 200: copiesSchema },
      },
    },
    (request) => findCopies(db, currentHousehold(request).householdId),
  );

  api.post(
    `${base}/assets/copies/different`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Say that assets are different things, however much they look the same',
        params,
        body: notCopiesSchema,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      keepApart(db, currentHousehold(request).householdId, request.body.ids);
      return reply.status(204).send(null);
    },
  );

  api.get(
    `${base}/assets/similar`,
    {
      config: read,
      schema: {
        tags,
        summary: 'What is there already and looks like something that is about to be added',
        params,
        querystring: similarQuerySchema,
        response: { 200: z.array(assetSummarySchema) },
      },
    },
    (request) => findSimilar(db, currentHousehold(request).householdId, request.query),
  );

  api.get(
    `${base}/assets/:assetId`,
    { config: read, schema: { tags, params: assetParams, response: { 200: assetSchema } } },
    (request) => getAsset(db, currentHousehold(request).householdId, request.params.assetId),
  );

  api.put(
    `${base}/assets/:assetId`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Replace the details of an asset. Moving it is a separate request.',
        params: assetParams,
        body: updateAssetSchema,
        response: { 200: assetSchema },
      },
    },
    (request) =>
      updateAsset(
        db,
        currentSession(request).user,
        currentHousehold(request).householdId,
        request.params.assetId,
        request.body,
      ),
  );

  api.delete(
    `${base}/assets/:assetId`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Put an asset in the trash, where it stays for 30 days',
        params: assetParams,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const { user } = currentSession(request);
      changeAssets(db, user, householdId, [request.params.assetId], { action: 'trash' });
      return reply.status(204).send(null);
    },
  );

  api.delete(
    `${base}/trash`,
    {
      config: { access: { household: 'trash.empty' } },
      schema: {
        tags,
        summary: 'Delete everything in the trash for good',
        params,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      emptyTrash(db, currentSession(request).user, currentHousehold(request).householdId);
      return reply.status(204).send(null);
    },
  );

  api.delete(
    `${base}/trash/:assetId`,
    {
      config: { access: { household: 'trash.empty' } },
      schema: {
        tags,
        summary: 'Delete an asset that is in the trash for good',
        params: assetParams,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      deleteForGood(db, currentSession(request).user, householdId, request.params.assetId);
      return reply.status(204).send(null);
    },
  );

  api.post(
    `${base}/assets/:assetId/move`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Move an asset, or part of a quantity, to another location',
        params: assetParams,
        body: moveAssetSchema,
        response: { 200: assetSchema },
      },
    },
    (request) =>
      moveAsset(
        db,
        currentSession(request).user,
        currentHousehold(request).householdId,
        request.params.assetId,
        request.body,
      ),
  );

  api.put(
    `${base}/assets/:assetId/stock`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Say how many of a quantity there are in each location',
        params: assetParams,
        body: setStockSchema,
        response: { 200: assetSchema },
      },
    },
    (request) =>
      setStock(
        db,
        currentSession(request).user,
        currentHousehold(request).householdId,
        request.params.assetId,
        request.body,
      ),
  );

  api.get(
    `${base}/assets/:assetId/history`,
    {
      config: read,
      schema: {
        tags,
        params: assetParams,
        querystring: pageQuerySchema,
        response: { 200: auditPageSchema },
      },
    },
    (request) => {
      const { householdId } = currentHousehold(request);
      const { id } = getAsset(db, householdId, request.params.assetId);
      return listAudit(db, householdId, request.query, id);
    },
  );

  api.post(
    `${base}/assets/:assetId/valuations`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Say what an asset is or was worth. Replaces a value of the same day.',
        params: assetParams,
        body: valuationInputSchema,
        response: { 200: assetSchema },
      },
    },
    (request) => {
      const { householdId } = currentHousehold(request);
      const { assetId } = request.params;
      addValuation(db, currentSession(request).user, householdId, assetId, request.body);
      return getAsset(db, householdId, assetId);
    },
  );

  api.delete(
    `${base}/assets/:assetId/valuations/:valuationId`,
    {
      config: write,
      schema: {
        tags,
        params: assetParams.extend({ valuationId: idParam }),
        response: { 200: assetSchema },
      },
    },
    (request) => {
      const { householdId } = currentHousehold(request);
      const { assetId, valuationId } = request.params;
      deleteValuation(db, currentSession(request).user, householdId, assetId, valuationId);
      return getAsset(db, householdId, assetId);
    },
  );

  api.get(
    `${base}/assets/:assetId/links`,
    {
      config: read,
      schema: {
        tags,
        summary: 'Its parts, accessories, spare parts and so on, and what it is one of itself',
        params: assetParams,
        response: { 200: z.array(assetLinkSchema) },
      },
    },
    (request) => listLinks(db, currentHousehold(request).householdId, request.params.assetId),
  );

  api.post(
    `${base}/assets/:assetId/links`,
    {
      config: write,
      schema: {
        tags,
        params: assetParams,
        body: linkInputSchema,
        response: { 200: z.array(assetLinkSchema) },
      },
    },
    (request) => {
      const { householdId } = currentHousehold(request);
      const { assetId } = request.params;
      addLink(db, currentSession(request).user, householdId, assetId, request.body);
      return listLinks(db, householdId, assetId);
    },
  );

  api.delete(
    `${base}/links/:linkId`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Take two assets apart. Both of them stay.',
        params: params.extend({ linkId: idParam }),
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      deleteLink(db, currentSession(request).user, householdId, request.params.linkId);
      return reply.status(204).send(null);
    },
  );
}
