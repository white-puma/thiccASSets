import { z } from 'zod';
import {
  auditPageSchema,
  confirmPasswordSchema,
  createdInvitationSchema,
  createInvitationSchema,
  householdSchema,
  invitationSchema,
  memberSchema,
  pageQuerySchema,
  personInputSchema,
  personSchema,
  roleSchema,
  updateHouseholdSchema,
  updatePersonSchema,
} from '../../../shared/schemas.ts';
import { requirePassword } from '../../services/accounts.ts';
import { listAudit } from '../../services/audit.ts';
import { deleteHousehold } from '../../services/deletion.ts';
import {
  changeRole,
  getHousehold,
  leaveHousehold,
  listMembers,
  removeMember,
  updateHousehold,
} from '../../services/households.ts';
import { createInvitation, listInvitations, revokeInvitation } from '../../services/invitations.ts';
import { createPerson, deletePerson, listPeople, updatePerson } from '../../services/people.ts';
import { currentHousehold, currentSession, currentViewer } from '../access.ts';
import type { AppDeps } from '../app.ts';
import {
  type Api,
  HOUSEHOLD as base,
  idParam,
  noContent,
  householdParams as params,
  STRICT_LIMIT,
} from './types.ts';

/** Everything inside one household. The access check has already matched the path to the user. */
export function householdRoutes(api: Api, { auth, db }: AppDeps): void {
  api.get(
    base,
    {
      config: { access: { household: 'household.read' } },
      schema: { tags: ['Households'], params, response: { 200: householdSchema } },
    },
    (request) => getHousehold(db, currentHousehold(request).householdId),
  );

  api.put(
    base,
    {
      config: { access: { household: 'household.manage' } },
      schema: {
        tags: ['Households'],
        params,
        body: updateHouseholdSchema,
        response: { 200: householdSchema },
      },
    },
    (request) =>
      updateHousehold(
        db,
        currentSession(request).user,
        currentHousehold(request).householdId,
        request.body,
      ),
  );

  // Members

  api.get(
    `${base}/members`,
    {
      config: { access: { household: 'members.read' } },
      schema: { tags: ['Members'], params, response: { 200: z.array(memberSchema) } },
    },
    (request) => listMembers(db, currentHousehold(request).householdId),
  );

  api.patch(
    `${base}/members/:memberId`,
    {
      config: { access: { household: 'members.manage' } },
      schema: {
        tags: ['Members'],
        params: params.extend({ memberId: idParam }),
        body: z.object({ role: roleSchema }),
        response: { 200: memberSchema },
      },
    },
    (request) =>
      changeRole(
        db,
        currentSession(request).user,
        currentHousehold(request).householdId,
        request.params.memberId,
        request.body.role,
      ),
  );

  api.delete(
    `${base}/members/:memberId`,
    {
      config: { access: { household: 'members.manage' } },
      schema: {
        tags: ['Members'],
        params: params.extend({ memberId: idParam }),
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      removeMember(db, currentSession(request).user, householdId, request.params.memberId);
      return reply.status(204).send(null);
    },
  );

  api.post(
    `${base}/deletion`,
    {
      config: { access: { household: 'household.manage' }, rateLimit: STRICT_LIMIT },
      schema: {
        tags: ['Households'],
        summary: 'Delete the household for good, with everything in it. Only for its last member',
        params,
        body: confirmPasswordSchema,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { user } = currentSession(request);
      await requirePassword(auth, user.id, request.body.password, 'password');
      deleteHousehold(db, user, currentHousehold(request).householdId);
      return reply.status(204).send(null);
    },
  );

  api.delete(
    `${base}/membership`,
    {
      config: { access: { household: 'household.read' } },
      schema: {
        tags: ['Members'],
        summary: 'Leave this household',
        params,
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      leaveHousehold(db, currentSession(request).user, currentHousehold(request).householdId);
      return reply.status(204).send(null);
    },
  );

  // Invitations

  api.get(
    `${base}/invitations`,
    {
      config: { access: { household: 'members.manage' } },
      schema: { tags: ['Invitations'], params, response: { 200: z.array(invitationSchema) } },
    },
    (request) => listInvitations(db, currentHousehold(request).householdId),
  );

  api.post(
    `${base}/invitations`,
    {
      config: { access: { household: 'members.manage' } },
      schema: {
        tags: ['Invitations'],
        summary: 'Create an invitation. The answer holds its secret, which is never shown again.',
        params,
        body: createInvitationSchema,
        response: { 201: createdInvitationSchema },
      },
    },
    async (request, reply) =>
      reply
        .status(201)
        .send(
          createInvitation(
            db,
            currentSession(request).user,
            currentHousehold(request).householdId,
            request.body,
          ),
        ),
  );

  api.delete(
    `${base}/invitations/:invitationId`,
    {
      config: { access: { household: 'members.manage' } },
      schema: {
        tags: ['Invitations'],
        params: params.extend({ invitationId: idParam }),
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const { invitationId } = request.params;
      revokeInvitation(db, currentSession(request).user, householdId, invitationId);
      return reply.status(204).send(null);
    },
  );

  // People

  api.get(
    `${base}/people`,
    {
      config: { access: { household: 'people.read' } },
      schema: { tags: ['People'], params, response: { 200: z.array(personSchema) } },
    },
    (request) => listPeople(db, currentHousehold(request).householdId),
  );

  api.post(
    `${base}/people`,
    {
      config: { access: { household: 'people.write' } },
      schema: {
        tags: ['People'],
        params,
        body: personInputSchema,
        response: { 201: personSchema },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      const created = createPerson(db, currentSession(request).user, householdId, request.body);
      return reply.status(201).send(created);
    },
  );

  api.put(
    `${base}/people/:personId`,
    {
      config: { access: { household: 'people.write' } },
      schema: {
        tags: ['People'],
        params: params.extend({ personId: idParam }),
        body: updatePersonSchema,
        response: { 200: personSchema },
      },
    },
    (request) =>
      updatePerson(
        db,
        currentSession(request).user,
        currentHousehold(request).householdId,
        request.params.personId,
        request.body,
      ),
  );

  api.delete(
    `${base}/people/:personId`,
    {
      config: { access: { household: 'people.write' } },
      schema: {
        tags: ['People'],
        params: params.extend({ personId: idParam }),
        response: { 204: noContent },
      },
    },
    async (request, reply) => {
      const { householdId } = currentHousehold(request);
      deletePerson(db, currentSession(request).user, householdId, request.params.personId);
      return reply.status(204).send(null);
    },
  );

  // Activity

  api.get(
    `${base}/activity`,
    {
      config: { access: { household: 'audit.read' } },
      schema: {
        tags: ['Households'],
        params,
        querystring: pageQuerySchema,
        response: { 200: auditPageSchema },
      },
    },
    (request) => listAudit(db, currentViewer(request), request.query),
  );
}
