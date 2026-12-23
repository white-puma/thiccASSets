import { z } from 'zod';
import {
  assetStatusSchema,
  categoryInputSchema,
  categorySchema,
  locationInputSchema,
  locationSchema,
  statusInputSchema,
  tagSchema,
  updateCategorySchema,
  updateLocationSchema,
  updateStatusSchema,
} from '../../../shared/schemas.ts';
import {
  createCategory,
  createStatus,
  deleteCategory,
  deleteStatus,
  listCategories,
  listStatuses,
  listTags,
  updateCategory,
  updateStatus,
} from '../../services/lists.ts';
import {
  createLocation,
  deleteLocation,
  listLocations,
  updateLocation,
} from '../../services/locations.ts';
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

/** Where assets are, and the lists they choose from. */
export function locationRoutes(api: Api, { db }: AppDeps): void {
  api.get(
    `${base}/locations`,
    {
      config: read,
      schema: {
        tags: ['Locations'],
        summary: 'Every location. `parentId` says which one it is inside.',
        params,
        response: { 200: z.array(locationSchema) },
      },
    },
    (request) => listLocations(db, currentHousehold(request).householdId),
  );

  api.post(
    `${base}/locations`,
    {
      config: write,
      schema: {
        tags: ['Locations'],
        params,
        body: locationInputSchema,
        response: { 201: locationSchema },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const created = createLocation(db, currentSession(request).user, householdId, request.body);
      return reply.status(201).send(created);
    },
  );

  const locationParams = params.extend({ locationId: idParam });
  api.put(
    `${base}/locations/:locationId`,
    {
      config: write,
      schema: {
        tags: ['Locations'],
        summary: 'Change a location. A different `parentId` moves it with everything inside.',
        params: locationParams,
        body: updateLocationSchema,
        response: { 200: locationSchema },
      },
    },
    (request) =>
      updateLocation(
        db,
        currentSession(request).user,
        currentHousehold(request).householdId,
        request.params.locationId,
        request.body,
      ),
  );

  api.delete(
    `${base}/locations/:locationId`,
    {
      config: write,
      schema: {
        tags: ['Locations'],
        summary: 'Delete a location. Everything inside moves up one level.',
        params: locationParams,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const { locationId } = request.params;
      deleteLocation(db, currentSession(request).user, householdId, locationId);
      return reply.status(204).send(null);
    },
  );

  // Categories

  api.get(
    `${base}/categories`,
    {
      config: read,
      schema: { tags: ['Categories'], params, response: { 200: z.array(categorySchema) } },
    },
    (request) => listCategories(db, currentHousehold(request).householdId),
  );

  api.post(
    `${base}/categories`,
    {
      config: write,
      schema: {
        tags: ['Categories'],
        params,
        body: categoryInputSchema,
        response: { 201: categorySchema },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const created = createCategory(db, currentSession(request).user, householdId, request.body);
      return reply.status(201).send(created);
    },
  );

  const categoryParams = params.extend({ categoryId: idParam });
  api.put(
    `${base}/categories/:categoryId`,
    {
      config: write,
      schema: {
        tags: ['Categories'],
        params: categoryParams,
        body: updateCategorySchema,
        response: { 200: categorySchema },
      },
    },
    (request) =>
      updateCategory(
        db,
        currentSession(request).user,
        currentHousehold(request).householdId,
        request.params.categoryId,
        request.body,
      ),
  );

  api.delete(
    `${base}/categories/:categoryId`,
    {
      config: write,
      schema: {
        tags: ['Categories'],
        summary: 'Delete a category. Its assets go to the category above it, if there is one.',
        params: categoryParams,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const { categoryId } = request.params;
      deleteCategory(db, currentSession(request).user, householdId, categoryId);
      return reply.status(204).send(null);
    },
  );

  // Statuses

  api.get(
    `${base}/statuses`,
    {
      config: read,
      schema: {
        tags: ['Statuses'],
        summary: 'Every status. New assets get the first one.',
        params,
        response: { 200: z.array(assetStatusSchema) },
      },
    },
    (request) => listStatuses(db, currentHousehold(request).householdId),
  );

  api.post(
    `${base}/statuses`,
    {
      config: write,
      schema: {
        tags: ['Statuses'],
        params,
        body: statusInputSchema,
        response: { 201: assetStatusSchema },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const created = createStatus(db, currentSession(request).user, householdId, request.body);
      return reply.status(201).send(created);
    },
  );

  const statusParams = params.extend({ statusId: idParam });
  api.put(
    `${base}/statuses/:statusId`,
    {
      config: write,
      schema: {
        tags: ['Statuses'],
        params: statusParams,
        body: updateStatusSchema,
        response: { 200: assetStatusSchema },
      },
    },
    (request) =>
      updateStatus(
        db,
        currentSession(request).user,
        currentHousehold(request).householdId,
        request.params.statusId,
        request.body,
      ),
  );

  api.delete(
    `${base}/statuses/:statusId`,
    {
      config: write,
      schema: {
        tags: ['Statuses'],
        summary: 'Delete a status. Its assets get `replaceWith`, or else the first one left.',
        params: statusParams,
        querystring: z.object({ replaceWith: idParam.optional() }),
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const { statusId } = request.params;
      const { replaceWith } = request.query;
      deleteStatus(db, currentSession(request).user, householdId, statusId, replaceWith);
      return reply.status(204).send(null);
    },
  );

  // Tags

  api.get(
    `${base}/tags`,
    {
      config: read,
      schema: { tags: ['Tags'], params, response: { 200: z.array(tagSchema) } },
    },
    (request) => listTags(db, currentHousehold(request).householdId),
  );
}
