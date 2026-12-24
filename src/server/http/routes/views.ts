import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  savedViewInputSchema,
  savedViewSchema,
  updateSavedViewSchema,
} from '../../../shared/schemas.ts';
import { createView, deleteView, listViews, updateView } from '../../services/views.ts';
import { currentHousehold, currentSession } from '../access.ts';
import type { AppDeps } from '../app.ts';
import {
  type Api,
  HOUSEHOLD as base,
  idParam,
  noContent,
  householdParams as params,
} from './types.ts';

// Whoever can look at assets can keep views of them. The service decides about shared ones.
const config = { access: { household: 'assets.read' } } as const;
const tags = ['Saved views'];

const currentMember = (request: FastifyRequest) => ({
  ...currentHousehold(request),
  userId: currentSession(request).user.id,
});

export function viewRoutes(api: Api, { db }: AppDeps): void {
  const viewParams = params.extend({ viewId: idParam });

  api.get(
    `${base}/views`,
    {
      config,
      schema: {
        tags,
        summary: 'Your own saved views, and those that others share with the household',
        params,
        response: { 200: z.array(savedViewSchema) },
      },
    },
    (request) => listViews(db, currentMember(request)),
  );

  api.post(
    `${base}/views`,
    {
      config,
      schema: {
        tags,
        summary: 'Keep a search with its filters under a name',
        params,
        body: savedViewInputSchema,
        response: { 201: savedViewSchema },
      },
    },
    async (request, reply) =>
      reply.status(201).send(createView(db, currentMember(request), request.body)),
  );

  api.put(
    `${base}/views/:viewId`,
    {
      config,
      schema: {
        tags,
        params: viewParams,
        body: updateSavedViewSchema,
        response: { 200: savedViewSchema },
      },
    },
    (request) => updateView(db, currentMember(request), request.params.viewId, request.body),
  );

  api.delete(
    `${base}/views/:viewId`,
    { config, schema: { tags, params: viewParams, response: { 204: noContent } } },
    async (request, reply) => {
      deleteView(db, currentMember(request), request.params.viewId);
      return reply.status(204).send(null);
    },
  );
}
