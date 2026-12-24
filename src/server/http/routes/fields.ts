import { z } from 'zod';
import {
  createFieldSchema,
  customFieldSchema,
  orderSchema,
  templateInputSchema,
  templateSchema,
  updateFieldSchema,
  updateTemplateSchema,
} from '../../../shared/schemas.ts';
import { customField, status } from '../../db/schema.ts';
import { createField, deleteField, listFields, updateField } from '../../services/fields.ts';
import { setOrder } from '../../services/lists.ts';
import {
  createTemplate,
  deleteTemplate,
  listTemplates,
  updateTemplate,
} from '../../services/templates.ts';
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

/** A household's own fields and templates. */
export function fieldRoutes(api: Api, { db }: AppDeps): void {
  const tags = ['Fields and templates'];

  for (const [path, table] of [
    ['fields', customField],
    ['statuses', status],
  ] as const) {
    api.put(
      `${base}/${path}/order`,
      {
        config: write,
        schema: {
          tags: [path === 'fields' ? 'Fields and templates' : 'Statuses'],
          summary: 'Put them in another order',
          params,
          body: orderSchema,
          response: { 204: noContent },
        },
      },
      async (request, reply) => {
        setOrder(db, table, currentHousehold(request).householdId, request.body.ids);
        return reply.status(204).send(null);
      },
    );
  }

  api.get(
    `${base}/fields`,
    {
      config: read,
      schema: {
        tags,
        summary: 'The fields this household has added, in the order they are shown',
        params,
        response: { 200: z.array(customFieldSchema) },
      },
    },
    (request) => listFields(db, currentViewer(request)),
  );

  api.post(
    `${base}/fields`,
    {
      config: write,
      schema: { tags, params, body: createFieldSchema, response: { 201: customFieldSchema } },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const created = createField(db, currentSession(request).user, householdId, request.body);
      return reply.status(201).send(created);
    },
  );

  const fieldParams = params.extend({ fieldId: idParam });
  api.put(
    `${base}/fields/:fieldId`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Change a field. A choice that is left out also disappears from its assets.',
        params: fieldParams,
        body: updateFieldSchema,
        response: { 200: customFieldSchema },
      },
    },
    (request) =>
      updateField(
        db,
        currentSession(request).user,
        currentHousehold(request).householdId,
        request.params.fieldId,
        request.body,
      ),
  );

  api.delete(
    `${base}/fields/:fieldId`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Delete a field, with everything that assets have in it',
        params: fieldParams,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      deleteField(db, currentSession(request).user, householdId, request.params.fieldId);
      return reply.status(204).send(null);
    },
  );

  // Templates

  api.get(
    `${base}/templates`,
    {
      config: read,
      schema: { tags, params, response: { 200: z.array(templateSchema) } },
    },
    (request) => listTemplates(db, currentHousehold(request).householdId),
  );

  api.post(
    `${base}/templates`,
    {
      config: write,
      schema: { tags, params, body: templateInputSchema, response: { 201: templateSchema } },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const created = createTemplate(db, currentSession(request).user, householdId, request.body);
      return reply.status(201).send(created);
    },
  );

  const templateParams = params.extend({ templateId: idParam });
  api.put(
    `${base}/templates/:templateId`,
    {
      config: write,
      schema: {
        tags,
        params: templateParams,
        body: updateTemplateSchema,
        response: { 200: templateSchema },
      },
    },
    (request) =>
      updateTemplate(
        db,
        currentSession(request).user,
        currentHousehold(request).householdId,
        request.params.templateId,
        request.body,
      ),
  );

  api.delete(
    `${base}/templates/:templateId`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Delete a template. Assets made with it stay as they are.',
        params: templateParams,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      deleteTemplate(db, currentSession(request).user, householdId, request.params.templateId);
      return reply.status(204).send(null);
    },
  );
}
