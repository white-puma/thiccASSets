import { z } from 'zod';
import { policyInputSchema, policySchema, updatePolicySchema } from '../../../shared/schemas.ts';
import {
  createPolicy,
  deletePolicy,
  getPolicy,
  listPolicies,
  updatePolicy,
} from '../../services/insurance.ts';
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
const tags = ['Insurance'];

export function insuranceRoutes(api: Api, { db }: AppDeps): void {
  const policyParams = params.extend({ policyId: idParam });

  api.get(
    `${base}/insurance`,
    {
      config: read,
      schema: {
        tags,
        summary: 'All policies, or only those that cover one asset',
        params,
        querystring: z.object({ assetId: idParam.optional() }),
        response: { 200: z.array(policySchema) },
      },
    },
    (request) => listPolicies(db, currentHousehold(request).householdId, request.query.assetId),
  );

  api.post(
    `${base}/insurance`,
    {
      config: write,
      schema: { tags, params, body: policyInputSchema, response: { 201: policySchema } },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const created = createPolicy(db, currentSession(request).user, householdId, request.body);
      return reply.status(201).send(created);
    },
  );

  api.get(
    `${base}/insurance/:policyId`,
    { config: read, schema: { tags, params: policyParams, response: { 200: policySchema } } },
    (request) => getPolicy(db, currentHousehold(request).householdId, request.params.policyId),
  );

  api.put(
    `${base}/insurance/:policyId`,
    {
      config: write,
      schema: {
        tags,
        params: policyParams,
        body: updatePolicySchema,
        response: { 200: policySchema },
      },
    },
    (request) =>
      updatePolicy(
        db,
        currentSession(request).user,
        currentHousehold(request).householdId,
        request.params.policyId,
        request.body,
      ),
  );

  api.delete(
    `${base}/insurance/:policyId`,
    {
      config: write,
      schema: {
        tags,
        summary: 'Delete a policy. The assets it covers stay.',
        params: policyParams,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      deletePolicy(db, currentSession(request).user, householdId, request.params.policyId);
      return reply.status(204).send(null);
    },
  );
}
