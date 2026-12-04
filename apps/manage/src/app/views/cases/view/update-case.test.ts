import { ACT_SECTIONS } from '@pins/peas-row-commons-database/src/seed/static-data/act-sections.ts';
import { ACT_ID } from '@pins/peas-row-commons-database/src/seed/static-data/ids/act.ts';
import { CASE_STATUS_ID } from '@pins/peas-row-commons-database/src/seed/static-data/ids/status.ts';
import { mockLogger } from '@planning-inspectorate/core/testing';
import assert from 'node:assert';
import { beforeEach, describe, it, mock } from 'node:test';
import { AUDIT_ACTIONS } from '../../../audit/actions.ts';
import type { AuditEntry } from '../../../audit/types.ts';
import { buildUpdateCase, handleAbeyancePeriod, mapCasePayload } from './update-case.ts';

const mockFindUnique = mock.fn();
const mockUpdate = mock.fn();
const mockCaseRelationshipFindMany = mock.fn(() => Promise.resolve([]));
const mockCaseRelationshipDeleteMany = mock.fn();
const mockCaseRelationshipCreate = mock.fn();
const mockCaseRelationshipCreateMany = mock.fn();
const mockCaseFindMany = mock.fn(() =>
	Promise.resolve([
		{ id: 'case-id-1', reference: 'REF-001' },
		{ id: 'case-id-2', reference: 'REF-002' },
		{ id: 'case-id-lead', reference: 'REF-LEAD' },
		{ id: 'case-id-sibling', reference: 'REF-SIBLING' },
		{ id: 'case-123', reference: 'REF-001' }
	])
);

const mockTx = {
	case: {
		findUnique: mockFindUnique,
		update: mockUpdate
	},
	caseRelationship: {
		findMany: mockCaseRelationshipFindMany,
		deleteMany: mockCaseRelationshipDeleteMany,
		create: mockCaseRelationshipCreate,
		createMany: mockCaseRelationshipCreateMany
	}
};

const mockDbTransaction = mock.fn(async (callback) => {
	return callback(mockTx);
});

const mockDb = {
	$transaction: mockDbTransaction,
	case: {
		findMany: mockCaseFindMany
	},
	procedure: {
		findMany: mock.fn()
	}
};

const mockService = {
	db: mockDb as any,
	logger: mockLogger(),
	audit: {
		record: mock.fn((_entry: any) => Promise.resolve()),
		recordMany: mock.fn((_entries: any[]) => Promise.resolve())
	},
	authConfig: {
		groups: {
			applicationAccess: 'mock-group-id'
		}
	},
	entraGroupIds: {
		allUsers: 'mock-group-id',
		caseOfficers: 'mock-group-id',
		inspectors: 'mock-group-id'
	},
	getEntraClient: () => ({
		listAllGroupMembers: async () => [{ id: 'user-123', displayName: 'Test User' }]
	})
};

describe('Update Case Controller', () => {
	beforeEach(() => {
		// Reset mocks before each test
		mockFindUnique.mock.resetCalls();
		mockUpdate.mock.resetCalls();
		mockDbTransaction.mock.resetCalls();
		mockCaseRelationshipFindMany.mock.resetCalls();
		mockCaseRelationshipDeleteMany.mock.resetCalls();
		mockCaseRelationshipCreate.mock.resetCalls();
		mockCaseRelationshipCreateMany.mock.resetCalls();
		mockCaseFindMany.mock.resetCalls();
		mockService.logger.info.mock.resetCalls();
		mockService.audit.record.mock.resetCalls();
		mockService.audit.recordMany.mock.resetCalls();
	});

	describe('buildUpdateCase', () => {
		it('should throw error if id param is missing', async () => {
			const req = { params: {} };
			const handler = buildUpdateCase(mockService as any);

			await assert.rejects(() => handler({ req: req as any, res: {} as any, data: {} }));
		});

		it('should log and return early if there are no answers to save', async () => {
			const req = { params: { id: 'case-123' } };
			const data = { answers: {} };

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockService.logger.info.mock.callCount(), 2);
			assert.strictEqual(mockDbTransaction.mock.callCount(), 0);
		});

		it('should clear answers (set to null) if clearAnswer flag is true', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = { answers: { name: 'Keep Me' } };

			const handler = buildUpdateCase(mockService as any, true);

			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockUpdate.mock.callCount(), 1);
			const updateArgs = mockUpdate.mock.calls[0].arguments[0];

			assert.strictEqual(updateArgs.data.name, null);
		});

		it('should update valid case data correctly', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = { answers: { name: 'New Name' } };

			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockDbTransaction.mock.callCount(), 1);
			assert.strictEqual(mockUpdate.mock.callCount(), 1);

			const updateArgs = mockUpdate.mock.calls[0].arguments[0];
			assert.strictEqual(updateArgs.where.id, 'case-123');
			assert.strictEqual(updateArgs.data.name, 'New Name');
		});

		it('should throw "Case not found" if case does not exist', async () => {
			const req = { params: { id: 'missing-case' } };
			const data = { answers: { name: 'Val' } };

			mockFindUnique.mock.mockImplementationOnce(() => null as any);

			const handler = buildUpdateCase(mockService as any);

			await assert.rejects(() => handler({ req: req as any, res: {} as any, data }), { message: 'Case not found' });

			assert.strictEqual(mockUpdate.mock.callCount(), 0);
		});

		it('should clear answers (set to null) if saved as an empty string when trimmed', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = { answers: { name: ' ' } };

			const handler = buildUpdateCase(mockService as any);
			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockUpdate.mock.callCount(), 1);
			const updateArgs = mockUpdate.mock.calls[0].arguments[0];
			assert.strictEqual(updateArgs.data.name, null);
		});

		it('should make this case the lead (hub) and its submitted rows its children when no row is marked lead', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = {
				answers: {
					linkedCaseDetails: [
						{ linkedCaseId: 'case-id-1', linkedCaseIsLead: 'no' },
						{ linkedCaseId: 'case-id-2', linkedCaseIsLead: 'no' }
					]
				}
			};

			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockCaseRelationshipDeleteMany.mock.callCount(), 2);
			assert.deepStrictEqual(mockCaseRelationshipDeleteMany.mock.calls[0].arguments[0], {
				where: { parentCaseId: { in: ['case-123'] } }
			});
			assert.deepStrictEqual(mockCaseRelationshipDeleteMany.mock.calls[1].arguments[0], {
				where: { childCaseId: { in: ['case-123', 'case-id-1', 'case-id-2'] } }
			});

			assert.strictEqual(mockCaseRelationshipCreateMany.mock.callCount(), 1);
			assert.deepStrictEqual(mockCaseRelationshipCreateMany.mock.calls[0].arguments[0], {
				data: [
					{ parentCaseId: 'case-123', childCaseId: 'case-id-1' },
					{ parentCaseId: 'case-123', childCaseId: 'case-id-2' }
				]
			});
		});

		it('should make this case a child of the lead case, and reparent its siblings to that lead case too', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = {
				answers: {
					linkedCaseDetails: [
						{ linkedCaseId: 'case-id-lead', linkedCaseIsLead: 'yes' },
						{ linkedCaseId: 'case-id-sibling', linkedCaseIsLead: 'no' }
					]
				}
			};

			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockCaseRelationshipDeleteMany.mock.callCount(), 2);
			assert.deepStrictEqual(mockCaseRelationshipDeleteMany.mock.calls[0].arguments[0], {
				where: { parentCaseId: { in: ['case-123', 'case-id-lead'] } }
			});
			assert.deepStrictEqual(mockCaseRelationshipDeleteMany.mock.calls[1].arguments[0], {
				where: { childCaseId: { in: ['case-123', 'case-id-sibling'] } }
			});

			assert.strictEqual(mockCaseRelationshipCreateMany.mock.callCount(), 1);
			assert.deepStrictEqual(mockCaseRelationshipCreateMany.mock.calls[0].arguments[0], {
				data: [
					{ parentCaseId: 'case-id-lead', childCaseId: 'case-123' },
					{ parentCaseId: 'case-id-lead', childCaseId: 'case-id-sibling' }
				]
			});
		});

		it('should clear all linked case relationships when linkedCaseDetails is submitted empty', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = { answers: { linkedCaseDetails: [] } };

			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockCaseRelationshipDeleteMany.mock.callCount(), 2);
			assert.deepStrictEqual(mockCaseRelationshipDeleteMany.mock.calls[0].arguments[0], {
				where: { parentCaseId: { in: ['case-123'] } }
			});
			assert.deepStrictEqual(mockCaseRelationshipDeleteMany.mock.calls[1].arguments[0], {
				where: { childCaseId: { in: ['case-123'] } }
			});

			assert.strictEqual(mockCaseRelationshipCreateMany.mock.callCount(), 0);
		});

		it('should collapse the wipe scope to a single root when the lead is unchanged, so a dropped sibling is wiped along with it', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = {
				answers: {
					linkedCaseDetails: [{ linkedCaseId: 'case-id-lead', linkedCaseIsLead: 'yes' }]
				}
			};

			mockFindUnique.mock.mockImplementationOnce(
				() =>
					({
						id: 'case-123',
						reference: 'REF-001',
						ParentRelationship: {
							id: 'rel-1',
							parentCaseId: 'case-id-lead',
							ParentCase: { id: 'case-id-lead', reference: 'LEAD-REF' }
						}
					}) as any
			);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockCaseRelationshipDeleteMany.mock.callCount(), 2);
			// This wipes every child of 'case-id-lead', including any dropped sibling's row,
			// not just the ones resubmitted.
			assert.deepStrictEqual(mockCaseRelationshipDeleteMany.mock.calls[0].arguments[0], {
				where: { parentCaseId: { in: ['case-id-lead'] } }
			});
			assert.deepStrictEqual(mockCaseRelationshipDeleteMany.mock.calls[1].arguments[0], {
				where: { childCaseId: { in: ['case-123'] } }
			});

			// Any dropped sibling is absent here too: only the resubmitted case is recreated
			// as a child of the lead.
			assert.strictEqual(mockCaseRelationshipCreateMany.mock.callCount(), 1);
			assert.deepStrictEqual(mockCaseRelationshipCreateMany.mock.calls[0].arguments[0], {
				data: [{ parentCaseId: 'case-id-lead', childCaseId: 'case-123' }]
			});
		});

		it('should not touch CaseRelationship when linkedCaseDetails is not submitted', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = { answers: { name: 'New Name' } };

			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockCaseRelationshipDeleteMany.mock.callCount(), 0);
			assert.strictEqual(mockCaseRelationshipCreate.mock.callCount(), 0);
			assert.strictEqual(mockCaseRelationshipCreateMany.mock.callCount(), 0);
		});
	});

	describe('mapCasePayload (Transformation Logic)', () => {
		it('should keep main table fields at root level', () => {
			const input = { name: 'My Case', reference: 'REF001' };
			const result = mapCasePayload(input);

			assert.strictEqual(result.name, 'My Case');
			assert.strictEqual(result.reference, 'REF001');
			assert.strictEqual((result as any).Dates, undefined);
		});

		it('should nest Date fields into "Dates" upsert object', () => {
			const input = { startDate: '2025-01-01', expiryDate: '2025-12-31' };
			const result = mapCasePayload(input);

			const datesUpdate = (result as any).Dates;

			assert.ok(datesUpdate, 'Should have Dates property');
			assert.ok(datesUpdate.upsert, 'Should be an upsert');

			assert.strictEqual(datesUpdate.upsert.create.startDate, '2025-01-01');
			assert.strictEqual(datesUpdate.upsert.create.expiryDate, '2025-12-31');

			assert.strictEqual(datesUpdate.upsert.update.startDate, '2025-01-01');
		});

		it('should handle mixed main and nested fields', () => {
			const input = {
				name: 'Main Field',
				startDate: '2025-01-01'
			};
			const result = mapCasePayload(input);

			assert.strictEqual(result.name, 'Main Field');
			assert.strictEqual((result as any).Dates.upsert.create.startDate, '2025-01-01');
		});

		it('should transform authority fields into Authority connect', () => {
			const input = {
				authorityName: '123'
			};
			const result = mapCasePayload(input);

			const authorityUpdate = (result as any).Authority;
			assert.ok(authorityUpdate, 'Should have Authority property');

			assert.deepStrictEqual(authorityUpdate.connect, {
				id: '123'
			});

			assert.strictEqual((result as any).authorityName, undefined);
		});

		it('should transform siteAddressDetails array into SiteAddresses upsert/deleteMany payload', () => {
			const input = {
				siteAddressDetails: [
					{
						id: 'cta-1',
						siteAddress: {
							addressLine1: '1 High St',
							addressLine2: 'Village',
							townCity: 'London',
							county: 'Greater London',
							postcode: 'SW1 1AA'
						}
					}
				]
			};
			const result = mapCasePayload(input);

			const siteAddressesUpdate = (result as any).SiteAddresses;
			assert.ok(siteAddressesUpdate, 'Should have SiteAddresses property');

			assert.strictEqual(siteAddressesUpdate.upsert[0].where.id, 'cta-1');
			assert.strictEqual(siteAddressesUpdate.upsert[0].create.id, 'cta-1');
			assert.strictEqual(siteAddressesUpdate.upsert[0].create.answerIndex, 0);
			assert.strictEqual(siteAddressesUpdate.upsert[0].update.answerIndex, 0);
			assert.strictEqual(siteAddressesUpdate.upsert[0].create.Address.create.line1, '1 High St');
			assert.strictEqual(siteAddressesUpdate.upsert[0].create.Address.create.townCity, 'London');
			assert.strictEqual(siteAddressesUpdate.upsert[0].create.Address.create.postcode, 'SW1 1AA');
			assert.strictEqual(siteAddressesUpdate.upsert[0].update.Address.update.line1, '1 High St');
			assert.deepStrictEqual(siteAddressesUpdate.deleteMany, { id: { notIn: ['cta-1'] } });

			assert.strictEqual((result as any).siteAddressDetails, undefined);
		});

		it('should assign consecutive plot indices in submitted order', () => {
			const ids = ['cta-3', 'cta-1', 'cta-2'];
			const result = mapCasePayload({
				siteAddressDetails: ids.map((id) => ({
					id,
					answerIndex: 99, // Intentionally ignored
					siteAddress: { addressLine1: `${id} High St`, townCity: 'London', postcode: 'SW1 1AA' }
				}))
			}).SiteAddresses;
			assert.ok(result && 'upsert' in result && Array.isArray(result.upsert));
			assert.deepStrictEqual(
				result.upsert.map((upsert) => ({
					id: upsert.where.id,
					createIndex: upsert.create.answerIndex,
					updateIndex: upsert.update.answerIndex
				})),
				ids.map((id, index) => ({ id, createIndex: index, updateIndex: index }))
			);
			assert.deepStrictEqual(result.deleteMany, { id: { notIn: [...ids] } });
		});

		it('should not leave index gaps when incomplete entries are skipped', () => {
			const result = mapCasePayload({
				siteAddressDetails: [
					{ id: 'incomplete' },
					{ siteAddress: { addressLine1: 'No ID' } },
					{ id: 'complete', siteAddress: { addressLine1: '1 High St' } }
				]
			}).SiteAddresses;
			assert.ok(result && 'upsert' in result && Array.isArray(result.upsert));
			assert.strictEqual(result.upsert.length, 1);
			assert.strictEqual(result.upsert[0].create.answerIndex, 0);
			assert.strictEqual(result.upsert[0].update.answerIndex, 0);
			assert.deepStrictEqual(result.deleteMany, { id: { notIn: ['complete'] } });
		});

		it('should remove all site addresses when siteAddressDetails is submitted as an empty array', () => {
			const input = { siteAddressDetails: [] };
			const result = mapCasePayload(input);

			const siteAddressesUpdate = (result as any).SiteAddresses;
			assert.ok(siteAddressesUpdate, 'Should have SiteAddresses property');
			assert.strictEqual(siteAddressesUpdate.upsert, undefined);
			assert.deepStrictEqual(siteAddressesUpdate.deleteMany, { id: { notIn: [] } });
		});

		it('should skip applicant transformation if fields are incomplete', () => {
			const input = {};

			const result = mapCasePayload(input);

			assert.strictEqual((result as any).Applicant, undefined);
			assert.strictEqual((result as any).applicantName, undefined);
		});

		it('should transform inspectorDetails into Inspectors deleteMany/create payload', () => {
			const input = {
				inspectorDetails: [
					{ inspectorId: '123', inspectorAllocatedDate: '2025-01-01' },
					{ inspectorId: '456', inspectorAllocatedDate: '2025-02-01' }
				]
			};

			const result = mapCasePayload(input);

			const inspectorsUpdate = (result as any).Inspectors;
			assert.ok(inspectorsUpdate, 'Should have Inspectors property');

			assert.deepStrictEqual(inspectorsUpdate.deleteMany, {});
			assert.strictEqual(inspectorsUpdate.create.length, 2);

			assert.strictEqual(inspectorsUpdate.create[0].Inspector.connectOrCreate.create.idpUserId, '123');
			assert.strictEqual(inspectorsUpdate.create[0].inspectorAllocatedDate, '2025-01-01');

			assert.strictEqual((result as any).inspectorDetails, undefined);
		});

		it('should transform relatedCaseDetails into RelatedCases deleteMany/create payload', () => {
			const input = {
				relatedCaseDetails: [{ relatedCaseReference: 'REF-123' }, { relatedCaseReference: 'REF-456' }]
			};

			const result = mapCasePayload(input);

			const relatedCasesUpdate = (result as any).RelatedCases;
			assert.ok(relatedCasesUpdate, 'Should have RelatedCases property');

			assert.deepStrictEqual(relatedCasesUpdate.deleteMany, {});
			assert.strictEqual(relatedCasesUpdate.create.length, 2);

			assert.strictEqual(relatedCasesUpdate.create[0].reference, 'REF-123');
			assert.strictEqual(relatedCasesUpdate.create[1].reference, 'REF-456');

			assert.strictEqual((result as any).relatedCaseDetails, undefined);
		});

		it('should strip linkedCaseDetails from the payload (handled via direct CaseRelationship writes)', () => {
			const input = {
				linkedCaseDetails: [
					{ linkedCaseId: 'case-id-123', linkedCaseIsLead: 'no' },
					{ linkedCaseId: 'case-id-456', linkedCaseIsLead: 'no' }
				]
			};

			const result = mapCasePayload(input);

			assert.strictEqual((result as any).ChildRelationships, undefined);
			assert.strictEqual((result as any).ParentRelationship, undefined);
			assert.strictEqual((result as any).linkedCaseDetails, undefined);
		});

		it('should transform caseOfficerId into CaseOfficer connectOrCreate payload', () => {
			const input = {
				caseOfficerId: 'officer-456'
			};
			const result = mapCasePayload(input);

			const caseOfficerUpdate = (result as any).CaseOfficer;
			assert.ok(caseOfficerUpdate, 'Should have CaseOfficer property');

			const expectedOfficerConnection = {
				connectOrCreate: {
					where: { idpUserId: 'officer-456' },
					create: { idpUserId: 'officer-456' }
				}
			};

			assert.deepStrictEqual(caseOfficerUpdate, expectedOfficerConnection);

			assert.strictEqual((result as any).caseOfficerId, undefined);
		});

		it('should transform outcomeDetails into Outcome upsert payload with Officer decision maker', () => {
			const input = {
				outcomeDetails: [
					{
						id: 'outcome-1',
						decisionMakerTypeId: 'officer',
						decisionMakerOfficerId: 'officer-123',
						outcomeId: 'allowed',
						outcomeDate: '2025-03-15',
						decisionReceivedDate: '2025-03-16'
					}
				]
			};

			const result = mapCasePayload(input);
			const outcomePayload = (result as any).Outcome;

			assert.ok(outcomePayload);

			assert.deepStrictEqual(outcomePayload.upsert.update.CaseDecisions.deleteMany, { id: { notIn: ['outcome-1'] } });

			const createDecision = outcomePayload.upsert.create.CaseDecisions.create[0];
			assert.strictEqual(createDecision.id, 'outcome-1');
			assert.strictEqual(createDecision.DecisionMaker.connectOrCreate.create.idpUserId, 'officer-123');
			assert.strictEqual(createDecision.Outcome.connect.id, 'allowed');
			assert.deepStrictEqual(createDecision.outcomeDate, new Date('2025-03-15'));
			assert.deepStrictEqual(createDecision.decisionReceivedDate, new Date('2025-03-16'));

			const nestedUpsert = outcomePayload.upsert.update.CaseDecisions.upsert[0];
			assert.strictEqual(nestedUpsert.where.id, 'outcome-1');
			assert.strictEqual(nestedUpsert.update.DecisionMaker.connectOrCreate.create.idpUserId, 'officer-123');

			assert.strictEqual((result as any).outcomeDetails, undefined);
		});

		it('should handle Inspector decision maker correctly', () => {
			const input = {
				outcomeDetails: [
					{
						decisionMakerTypeId: 'inspector',
						decisionMakerInspectorId: 'inspector-999',
						outcomeId: 'dismissed'
					}
				]
			};

			const result = mapCasePayload(input);
			const decision = (result as any).Outcome.upsert.create.CaseDecisions.create[0];

			assert.strictEqual(decision.DecisionMaker.connectOrCreate.create.idpUserId, 'inspector-999');
			assert.strictEqual(decision.Outcome.connect.id, 'dismissed');
		});

		it('should map conditional comments correctly', () => {
			const input = {
				outcomeDetails: [
					{
						grantedWithConditionsComment: 'Conditions applied',
						otherComment: 'Specific reasoning here'
					}
				]
			};

			const result = mapCasePayload(input);
			const decision = (result as any).Outcome.upsert.create.CaseDecisions.create[0];

			assert.strictEqual(decision.grantedWithConditionsComment, 'Conditions applied');
			assert.strictEqual(decision.otherComment, 'Specific reasoning here');
		});

		it('should map multiple decisions if array contains multiple items', () => {
			const input = {
				outcomeDetails: [{ outcomeId: 'outcome-1' }, { outcomeId: 'outcome-2' }]
			};

			const result = mapCasePayload(input);
			const decisions = (result as any).Outcome.upsert.create.CaseDecisions.create;

			assert.strictEqual(decisions.length, 2);
			assert.strictEqual(decisions[0].Outcome.connect.id, 'outcome-1');
			assert.strictEqual(decisions[1].Outcome.connect.id, 'outcome-2');
		});

		it('should ignore outcomeDetails if it is not an array', () => {
			const input = {
				outcomeDetails: 'invalid-string'
			};

			const result = mapCasePayload(input);
			assert.strictEqual((result as any).Outcome, undefined);
		});

		it('should handle adding an Act with a Section', () => {
			const actSection = ACT_SECTIONS[0];
			const input = {
				act: actSection.id
			};

			const result = mapCasePayload(input);
			const act = result.Act;
			const section = result.Section;

			assert.strictEqual(section?.connect?.id, actSection.sectionId);
			assert.strictEqual(act?.connect?.id, actSection.actId);
		});

		it('should handle adding an Act without a Section', () => {
			const input = {
				act: ACT_ID.ELECTRICITY_1989
			};

			const result = mapCasePayload(input);
			const act = result.Act;
			const section = result.Section;

			// Create the connection to the act, make sure to wipe any old connection to section.
			assert.strictEqual(act?.connect?.id, ACT_ID.ELECTRICITY_1989);
			assert.strictEqual(section?.disconnect, true);
		});

		it('should set closedDate if status is being set to a closed one', () => {
			const input = {
				statusId: CASE_STATUS_ID.CLOSED
			};

			const result = mapCasePayload(input);

			assert.ok(result.closedDate instanceof Date);

			// Because closedDate will have been set "now" it might be a few ms or secs off,
			// so just check it's roughly correct.
			const now = new Date().getTime();
			const closedTime = result.closedDate.getTime();
			const differenceInSeconds = (now - closedTime) / 1000;

			assert.ok(differenceInSeconds < 5);
		});

		it('should not set closedDate if status is being set to an open one', () => {
			const input = {
				statusId: CASE_STATUS_ID.ARRANGE_EVENT
			};

			const result = mapCasePayload(input);

			assert.strictEqual(result.closedDate, null);
		});

		it('should set closedDate to null if we have passed null', () => {
			const input = {
				statusId: null
			};

			const result = mapCasePayload(input);

			assert.strictEqual(result.closedDate, null);
		});

		it('closedDate should be undefined if we have passed nothing', () => {
			const input = {};

			const result = mapCasePayload(input);

			assert.strictEqual(result.closedDate, undefined);
		});
	});

	describe('buildUpdateCase (audit recording)', () => {
		it('should record FIELD_UPDATED audit event with display name', async () => {
			let recordedAudit: any = null;

			const mockService = {
				db: {
					$transaction: async (callback: any) =>
						callback({
							case: {
								findUnique: () =>
									Promise.resolve({
										id: 'case-1',
										reference: 'REF-001',
										name: 'Old Name'
									}),
								update: () => Promise.resolve({ id: 'case-1', reference: 'REF-001' })
							}
						})
				},
				audit: {
					recordMany: (entries: any[]) => {
						recordedAudit = entries[0] ?? null;
						return Promise.resolve();
					}
				},
				logger: {
					error: () => {},
					info: () => {}
				},
				entraGroupIds: {
					allUsers: 'mock-group-id',
					caseOfficers: 'mock-group-id',
					inspectors: 'mock-group-id'
				},
				getEntraClient: () => ({
					listAllGroupMembers: async () => [{ id: 'user-123', displayName: 'Test User' }]
				})
			};

			const req = {
				params: { id: 'case-1' },
				session: { account: { localAccountId: 'user-123' } }
			};

			const data = { answers: { name: 'Updated Name' } };

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(recordedAudit.caseId, 'case-1');
			assert.strictEqual(recordedAudit.action, 'FIELD_UPDATED');
			assert.strictEqual(recordedAudit.userId, 'user-123');
			assert.strictEqual(recordedAudit.metadata.fieldName, 'Case name');
			assert.strictEqual(recordedAudit.metadata.oldValue, 'Old Name');
			assert.strictEqual(recordedAudit.metadata.newValue, 'Updated Name');
		});
	});

	describe('mapCasePayload (Procedure Details)', () => {
		it('should transform procedureDetails array into Procedures updates payload', () => {
			const input = {
				procedureDetails: [
					{
						id: 'proc-1',
						procedureTypeId: 'hearing',
						procedureStatusId: 'active',
						siteVisitDate: '2025-06-15'
					},
					{
						id: 'proc-2',
						procedureTypeId: 'inquiry',
						procedureStatusId: 'completed'
					}
				]
			};

			const result = mapCasePayload(input);
			const proceduresUpdate = result.Procedures;

			assert.ok(proceduresUpdate);
			assert.strictEqual(proceduresUpdate.update?.length, 2);

			assert.strictEqual(proceduresUpdate.update[0].data.ProcedureType.connect.id, 'hearing');
			assert.strictEqual(proceduresUpdate.update[0].data.ProcedureStatus.connect.id, 'active');
			assert.ok(proceduresUpdate.update[0].data.siteVisitDate instanceof Date);

			assert.strictEqual(proceduresUpdate.update[1].data.ProcedureType.connect.id, 'inquiry');

			assert.strictEqual((result as any).procedureDetails, undefined);
		});

		it('should ignore procedureDetails if it is not an array', () => {
			const input = {
				procedureDetails: 'invalid-string'
			};

			const result = mapCasePayload(input);
			assert.strictEqual((result as any).Procedures, undefined);
		});

		it('should route manage-list changes to create, update and delete', () => {
			const input = {
				procedureDetails: [
					{ id: 'proc-1', procedureTypeId: 'inquiry', procedureStatusId: 'pending', inspectorId: 'not-allocated' },
					{ id: 'proc-new', procedureTypeId: 'hearing', procedureStatusId: 'pending', inspectorId: 'not-allocated' }
				]
			};
			const existing = [
				{
					id: 'proc-1',
					procedureTypeId: 'hearing',
					procedureStatusId: 'pending',
					adminProcedureType: null,
					siteVisitTypeId: null,
					Inspector: null
				},
				{
					id: 'proc-old',
					procedureTypeId: 'hearing',
					procedureStatusId: 'pending',
					adminProcedureType: null,
					siteVisitTypeId: null,
					Inspector: null
				}
			];

			const procedures = mapCasePayload(input, existing).Procedures;
			assert.ok(Array.isArray(procedures?.create));
			assert.ok(Array.isArray(procedures?.update));
			assert.ok(Array.isArray(procedures?.delete));
			assert.deepStrictEqual(
				{
					create: procedures.create.map((procedure) => procedure.id),
					update: procedures.update.map((procedure) => procedure.where.id),
					delete: procedures.delete.map((procedure) => procedure.id)
				},
				{ create: ['proc-new'], update: ['proc-1'], delete: ['proc-old'] }
			);
		});
	});

	describe('buildUpdateCase (procedure updates)', () => {
		const migratedInspector = { id: 'legacy-user', idpUserId: null, legacyId: 'legacy-inspector' };

		const buildExistingProcedure = (overrides: Record<string, unknown> = {}) => ({
			id: 'proc-migrated',
			procedureTypeId: 'hearing',
			procedureStatusId: 'pending',
			Inspector: migratedInspector,
			ProcedureType: { displayName: 'Hearing' },
			ProcedureStatus: { displayName: 'Pending' },
			...overrides
		});

		const toListAnswer = (procedure: Record<string, any>, overrides: Record<string, unknown> = {}) => ({
			id: procedure.id,
			procedureTypeId: procedure.procedureTypeId,
			adminProcedureType: procedure.adminProcedureType,
			procedureStatusId: procedure.procedureStatusId,
			inspectorId: 'not-allocated',
			...overrides
		});

		const mockExistingProcedures = (procedures: unknown[], { isManageList = true } = {}) => {
			if (isManageList) mockDb.procedure.findMany.mock.mockImplementationOnce(() => procedures);
			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', Procedures: procedures }));
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123' }));
		};

		const saveManageList = (procedureDetails: unknown[]) =>
			buildUpdateCase(mockService as any)({
				req: { params: { id: 'case-123' }, session: { account: { localAccountId: 'acting-user' } } } as any,
				data: { answers: { procedureDetails } }
			});

		const removeInspectorViaDynamicSection = (procedureId: string, useRemoveButton: boolean) =>
			buildUpdateCase(
				mockService as any,
				useRemoveButton
			)({
				req: { params: { id: 'case-123' }, session: {} } as any,
				data: { answers: { inspectorId: 'not-allocated' } },
				dynamicSectionId: procedureId,
				dynamicSectionFieldName: 'procedureDetails',
				isDynamicSection: true
			});

		const getAuditEntries = (): AuditEntry[] => mockService.audit.recordMany.mock.calls[0].arguments[0];

		const assertInspectorRemovalAndStatusChangeSaved = (removedInspectorProcedureId: string, procedureId: string) => {
			assert.strictEqual(mockUpdate.mock.callCount(), 1);
			assert.deepStrictEqual(mockUpdate.mock.calls[0].arguments[0].data, {
				Procedures: {
					update: [
						{ where: { id: removedInspectorProcedureId }, data: { Inspector: { disconnect: true } } },
						{ where: { id: procedureId }, data: { ProcedureStatus: { connect: { id: 'active' } } } }
					]
				}
			});
			const entries = getAuditEntries();
			assert.strictEqual(entries.length, 2);
			assert.strictEqual(entries[0].metadata?.fieldName, 'inspector');
			assert.strictEqual(entries[0].metadata?.newValue, 'Not allocated yet');
			assert.strictEqual(entries[1].metadata?.fieldName, 'status');
		};

		const assertInspectorRemovalSaved = (procedureId: string) => {
			assert.deepStrictEqual(mockUpdate.mock.calls[0].arguments[0].data, {
				Procedures: { update: [{ where: { id: procedureId }, data: { Inspector: { disconnect: true } } }] }
			});
			const entries = getAuditEntries();
			assert.strictEqual(entries.length, 1);
			assert.strictEqual(entries[0].metadata?.fieldName, 'inspector');
			assert.strictEqual(entries[0].metadata?.newValue, 'Not allocated yet');
		};

		it('should clear and audit a migrated inspector saved as not allocated in the manage list', async () => {
			const existing = buildExistingProcedure();
			mockExistingProcedures([existing]);

			await saveManageList([toListAnswer(existing)]);

			assertInspectorRemovalSaved(existing.id);
		});

		it('should clear a migrated inspector on an unchanged case-officer procedure when another procedure is edited', async () => {
			const migrated = buildExistingProcedure({
				procedureTypeId: 'admin-in-house',
				adminProcedureType: 'case-officer',
				AdminProcedureType: { id: 'case-officer', displayName: 'Case officer' },
				ProcedureType: { displayName: 'Admin (In house)' }
			});
			const other = buildExistingProcedure({ id: 'proc-other', Inspector: null });
			mockExistingProcedures([migrated, other]);

			await saveManageList([toListAnswer(migrated), toListAnswer(other, { procedureStatusId: 'active' })]);

			assertInspectorRemovalAndStatusChangeSaved(migrated.id, other.id);
		});

		it('should update procedures for dynamic section change', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = {
				answers: {
					hearingClosedDate: '2025-05-01'
				}
			};

			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			const handler = buildUpdateCase(mockService as any);
			await handler({
				req: req as any,
				data,
				dynamicSectionId: 'proc-123',
				dynamicSectionFieldName: 'procedureDetails',
				isDynamicSection: true
			});

			assert.strictEqual(mockUpdate.mock.callCount(), 1);

			const updateArgs = mockUpdate.mock.calls[0].arguments[0];
			const proceduresPayload = updateArgs.data.Procedures;

			assert.ok(proceduresPayload, 'Should have Procedures in update payload');

			// updates only
			assert.strictEqual(proceduresPayload.create, undefined);
			assert.strictEqual(proceduresPayload.delete, undefined);
			assert.strictEqual(proceduresPayload.deleteMany, undefined);

			assert.strictEqual(proceduresPayload.update.length, 1);
			assert.deepStrictEqual(proceduresPayload.update[0], {
				where: { id: 'proc-123' },
				data: { hearingClosedDate: new Date('2025-05-01') }
			});
		});
		it('should sync procedures for manage list change', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = {
				answers: {
					procedureDetails: [
						{
							id: 'proc-123',
							procedureTypeId: 'hearing',
							inspectorId: 'not-allocated',
							procedureStatusId: 'active'
						},
						{
							id: 'proc-new',
							procedureTypeId: 'hearing',
							inspectorId: 'not-allocated',
							procedureStatusId: 'active'
						}
					]
				}
			};

			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockDb.procedure.findMany.mock.mockImplementationOnce(() => [
				{
					id: 'proc-123',
					procedureTypeId: 'hearing-old',
					procedureStatusId: 'active'
				},
				{
					id: 'proc-old',
					procedureTypeId: 'hearing',
					procedureStatusId: 'active'
				}
			]);

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockUpdate.mock.callCount(), 1);

			const updateArgs = mockUpdate.mock.calls[0].arguments[0];
			const proceduresPayload = updateArgs.data.Procedures;

			assert.ok(proceduresPayload, 'Should have Procedures in update payload');

			// other tests cover the detail of the payload
			assert.ok(Array.isArray(proceduresPayload.create));
			assert.strictEqual(proceduresPayload.create.length, 1);
			assert.ok(Array.isArray(proceduresPayload.update));
			assert.strictEqual(proceduresPayload.update.length, 1);
			assert.ok(Array.isArray(proceduresPayload.delete));
			assert.strictEqual(proceduresPayload.delete.length, 1);
		});

		for (const [description, inspector] of [
			['omitted', {}],
			['a stale inspector', { inspectorId: 'user-123' }]
		] as const) {
			it(`should save and audit a new case-officer admin procedure without an inspector when the answer is ${description}`, async () => {
				const req = { params: { id: 'case-123' }, session: {} };
				const data = {
					answers: {
						procedureDetails: [
							{
								id: 'proc-new',
								procedureTypeId: 'admin-in-house',
								adminProcedureType: 'case-officer',
								procedureStatusId: 'pending',
								...inspector
							}
						]
					}
				};
				mockDb.procedure.findMany.mock.mockImplementationOnce(() => []);
				mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', Procedures: [] }) as any);
				mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123' }) as any);

				await buildUpdateCase(mockService as any)({ req: req as any, res: {} as any, data });

				assert.strictEqual(mockUpdate.mock.callCount(), 1);
				const created = mockUpdate.mock.calls[0].arguments[0].data.Procedures.create[0];
				assert.strictEqual(created.Inspector, undefined);
				assert.deepStrictEqual(created.AdminProcedureType, { connect: { id: 'case-officer' } });
				const entries = mockService.audit.recordMany.mock.calls[0].arguments[0];
				assert.deepStrictEqual(
					entries.map((entry) => entry.action),
					[AUDIT_ACTIONS.PROCEDURE_ADDED]
				);
			});
		}

		for (const procedure of [
			{
				description: 'an inspector-led admin procedure',
				procedureTypeId: 'admin-in-house',
				adminProcedureType: 'inspector',
				AdminProcedureType: { id: 'inspector', displayName: 'Inspector' },
				procedureName: 'Admin (In house)',
				expectedFields: ['inspector', 'admin procedure type']
			},
			{
				description: 'a hearing',
				procedureTypeId: 'hearing',
				adminProcedureType: null,
				AdminProcedureType: null,
				procedureName: 'Hearing',
				expectedFields: ['type', 'inspector', 'admin procedure type']
			}
		]) {
			for (const inspector of [
				{
					description: 'assigned',
					relation: { idpUserId: 'user-123', legacyId: null },
					submittedId: 'user-123',
					oldValue: 'Test User'
				},
				{
					description: 'migrated',
					relation: migratedInspector,
					submittedId: 'not-allocated',
					oldValue: 'Unknown user'
				}
			]) {
				it(`should disconnect and audit the ${inspector.description} inspector when ${procedure.description} becomes case-officer-led`, async () => {
					const existing = buildExistingProcedure({
						id: 'proc-123',
						procedureTypeId: procedure.procedureTypeId,
						adminProcedureType: procedure.adminProcedureType,
						AdminProcedureType: procedure.AdminProcedureType,
						Inspector: inspector.relation,
						ProcedureType: { displayName: procedure.procedureName }
					});
					mockExistingProcedures([existing]);

					const submitted = toListAnswer(existing, {
						procedureTypeId: 'admin-in-house',
						adminProcedureType: 'case-officer',
						inspectorId: inspector.submittedId
					});
					const original = { ...submitted };
					await saveManageList([submitted]);

					const updated = mockUpdate.mock.calls[0].arguments[0].data.Procedures.update[0];
					assert.deepStrictEqual(updated, {
						where: { id: 'proc-123' },
						data: {
							...(procedure.procedureTypeId === 'hearing'
								? { ProcedureType: { connect: { id: 'admin-in-house' } } }
								: {}),
							AdminProcedureType: { connect: { id: 'case-officer' } },
							Inspector: { disconnect: true }
						}
					});
					assert.deepStrictEqual(submitted, original);

					const entries = getAuditEntries();
					assert.deepStrictEqual(
						entries.map((entry) => entry.metadata?.fieldName),
						procedure.expectedFields
					);
					const inspectorEntry = entries.find((entry) => entry.metadata?.fieldName === 'inspector');
					assert.ok(inspectorEntry);
					assert.deepStrictEqual(inspectorEntry, {
						caseId: 'case-123',
						action: AUDIT_ACTIONS.PROCEDURE_UPDATED,
						userId: 'acting-user',
						metadata: {
							procedureName: procedure.procedureName,
							procedureStatus: 'Pending',
							fieldName: 'inspector',
							oldValue: inspector.oldValue,
							newValue: 'Not allocated yet'
						}
					});
					const adminEntry = entries.find((entry) => entry.metadata?.fieldName === 'admin procedure type');
					assert.ok(adminEntry);
					assert.strictEqual(adminEntry.metadata?.oldValue, procedure.AdminProcedureType?.displayName ?? '-');
					assert.strictEqual(adminEntry.metadata?.newValue, 'Case officer');
				});
			}
		}

		it('should not disconnect or audit an inspector when a case-officer admin procedure is already unassigned', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const existing = {
				id: 'proc-123',
				procedureTypeId: 'admin-in-house',
				adminProcedureType: 'case-officer',
				procedureStatusId: 'pending',
				Inspector: null,
				ProcedureType: { displayName: 'Admin (In house)' },
				ProcedureStatus: { displayName: 'Pending' },
				AdminProcedureType: { id: 'case-officer', displayName: 'Case officer' }
			};
			mockDb.procedure.findMany.mock.mockImplementationOnce(() => [existing]);
			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', Procedures: [existing] }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123' }) as any);

			await buildUpdateCase(mockService as any)({
				req: req as any,
				res: {} as any,
				data: {
					answers: {
						procedureDetails: [
							{
								id: 'proc-123',
								procedureTypeId: 'admin-in-house',
								adminProcedureType: 'case-officer',
								procedureStatusId: 'active',
								inspectorId: 'user-123'
							}
						]
					}
				}
			});

			const updated = mockUpdate.mock.calls[0].arguments[0].data.Procedures.update[0];
			assert.strictEqual(updated.data.Inspector, undefined);
			const entries = mockService.audit.recordMany.mock.calls[0].arguments[0];
			assert.deepStrictEqual(
				entries.map((entry) => entry.metadata?.fieldName),
				['status']
			);
		});

		for (const { procedure, adminType, retainAdminAnswer } of [
			{
				procedure: { id: 'hearing', displayName: 'Hearing' },
				adminType: { id: 'case-officer', displayName: 'Case officer', inspector: null, inspectorId: 'not-allocated' },
				retainAdminAnswer: true
			},
			{
				procedure: { id: 'inquiry', displayName: 'Inquiry' },
				adminType: {
					id: 'inspector',
					displayName: 'Inspector',
					inspector: { idpUserId: 'user-123' },
					inspectorId: 'user-123'
				},
				retainAdminAnswer: false
			}
		]) {
			const description = retainAdminAnswer ? 'retained' : 'omitted';
			it(`should clear and audit ${adminType.displayName} admin type when switching to ${procedure.id} with a ${description} answer`, async () => {
				const existing = buildExistingProcedure({
					id: 'proc-123',
					procedureTypeId: 'admin-in-house',
					adminProcedureType: adminType.id,
					AdminProcedureType: { id: adminType.id, displayName: adminType.displayName },
					Inspector: adminType.inspector,
					ProcedureType: { displayName: 'Admin (In house)' }
				});
				mockExistingProcedures([existing]);

				const submitted = {
					id: 'proc-123',
					procedureTypeId: procedure.id,
					procedureStatusId: 'pending',
					inspectorId: adminType.inspectorId,
					...(retainAdminAnswer ? { adminProcedureType: adminType.id } : {})
				};
				const original = { ...submitted };
				await saveManageList([submitted]);

				const updated = mockUpdate.mock.calls[0].arguments[0].data.Procedures.update[0];
				assert.deepStrictEqual(updated, {
					where: { id: 'proc-123' },
					data: {
						ProcedureType: { connect: { id: procedure.id } },
						AdminProcedureType: { disconnect: true }
					}
				});
				assert.deepStrictEqual(submitted, original);

				const entries = getAuditEntries();
				assert.deepStrictEqual(
					entries.map((entry) => entry.metadata?.fieldName),
					['type', 'admin procedure type']
				);
				assert.deepStrictEqual(entries[0], {
					caseId: 'case-123',
					action: AUDIT_ACTIONS.PROCEDURE_UPDATED,
					userId: 'acting-user',
					metadata: {
						procedureName: 'Admin (In house)',
						procedureStatus: 'Pending',
						fieldName: 'type',
						oldValue: 'Admin (In house)',
						newValue: procedure.displayName
					}
				});
				assert.deepStrictEqual(entries[1], {
					caseId: 'case-123',
					action: AUDIT_ACTIONS.PROCEDURE_UPDATED,
					userId: 'acting-user',
					metadata: {
						procedureName: 'Admin (In house)',
						procedureStatus: 'Pending',
						fieldName: 'admin procedure type',
						oldValue: adminType.displayName,
						newValue: '-'
					}
				});
			});
		}

		it('should clear and audit a stale admin type on an unchanged non-admin procedure', async () => {
			const existing = buildExistingProcedure({
				id: 'proc-123',
				adminProcedureType: 'case-officer',
				AdminProcedureType: { id: 'case-officer', displayName: 'Case officer' },
				Inspector: null
			});
			mockExistingProcedures([existing]);

			await saveManageList([toListAnswer(existing, { adminProcedureType: undefined })]);

			assert.deepStrictEqual(mockUpdate.mock.calls[0].arguments[0].data.Procedures.update, [
				{ where: { id: 'proc-123' }, data: { AdminProcedureType: { disconnect: true } } }
			]);
			const entries = getAuditEntries();
			assert.deepStrictEqual(
				entries.map((entry) => entry.metadata?.fieldName),
				['admin procedure type']
			);
			assert.strictEqual(entries[0].metadata?.oldValue, 'Case officer');
			assert.strictEqual(entries[0].metadata?.newValue, '-');
		});

		it('should not disconnect or audit an already-empty admin type on a non-admin procedure', async () => {
			const existing = buildExistingProcedure({
				id: 'proc-123',
				adminProcedureType: null,
				AdminProcedureType: null,
				Inspector: null
			});
			mockExistingProcedures([existing]);

			await saveManageList([
				toListAnswer(existing, { adminProcedureType: 'case-officer', procedureStatusId: 'active' })
			]);

			assert.deepStrictEqual(mockUpdate.mock.calls[0].arguments[0].data.Procedures.update, [
				{ where: { id: 'proc-123' }, data: { ProcedureStatus: { connect: { id: 'active' } } } }
			]);
			assert.deepStrictEqual(
				getAuditEntries().map((entry) => entry.metadata?.fieldName),
				['status']
			);
		});

		it('should not save a stale admin procedure type when creating a hearing', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			mockDb.procedure.findMany.mock.mockImplementationOnce(() => []);
			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', Procedures: [] }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123' }) as any);

			await buildUpdateCase(mockService as any)({
				req: req as any,
				res: {} as any,
				data: {
					answers: {
						procedureDetails: [
							{
								id: 'proc-new',
								procedureTypeId: 'hearing',
								adminProcedureType: 'case-officer',
								procedureStatusId: 'pending',
								inspectorId: 'user-123'
							}
						]
					}
				}
			});

			const created = mockUpdate.mock.calls[0].arguments[0].data.Procedures.create[0];
			assert.strictEqual(created.AdminProcedureType, undefined);
			assert.deepStrictEqual(created.Inspector, {
				connectOrCreate: { where: { idpUserId: 'user-123' }, create: { idpUserId: 'user-123' } }
			});
			assert.deepStrictEqual(
				getAuditEntries().map((entry) => entry.action),
				[AUDIT_ACTIONS.PROCEDURE_ADDED]
			);
		});

		it('should retain the inspector when creating an inspector-led admin procedure', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			mockDb.procedure.findMany.mock.mockImplementationOnce(() => []);
			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', Procedures: [] }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123' }) as any);

			await buildUpdateCase(mockService as any)({
				req: req as any,
				res: {} as any,
				data: {
					answers: {
						procedureDetails: [
							{
								id: 'proc-new',
								procedureTypeId: 'admin-in-house',
								adminProcedureType: 'inspector',
								procedureStatusId: 'pending',
								inspectorId: 'user-123'
							}
						]
					}
				}
			});

			const created = mockUpdate.mock.calls[0].arguments[0].data.Procedures.create[0];
			assert.deepStrictEqual(created.Inspector, {
				connectOrCreate: { where: { idpUserId: 'user-123' }, create: { idpUserId: 'user-123' } }
			});
		});

		it('should reject a manage-list procedure without an inspector before saving', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = {
				answers: {
					procedureDetails: [{ id: 'proc-123', procedureTypeId: 'hearing', procedureStatusId: 'active' }]
				}
			};
			mockDb.procedure.findMany.mock.mockImplementationOnce(() => []);

			const handler = buildUpdateCase(mockService as any);
			await assert.rejects(
				handler({ req: req as any, res: {} as any, data }),
				/must include an inspectorId or not-allocated/
			);

			assert.strictEqual(mockUpdate.mock.callCount(), 0);
			assert.strictEqual(mockService.audit.recordMany.mock.callCount(), 0);
		});
	});

	describe('handleAbeyancePeriod', () => {
		it('should map abeyancePeriod to Abeyance upsert', () => {
			const flatData: Record<string, unknown> = {
				abeyancePeriod: {
					start: '2026-11-10T00:00:00.000Z',
					end: '2026-12-10T00:00:00.000Z'
				}
			};
			const prismaPayload: any = {};

			handleAbeyancePeriod(flatData, prismaPayload);

			assert.deepStrictEqual(prismaPayload.Abeyance, {
				upsert: {
					create: {
						abeyanceStartDate: new Date('2026-11-10T00:00:00.000Z'),
						abeyanceEndDate: new Date('2026-12-10T00:00:00.000Z')
					},
					update: {
						abeyanceStartDate: new Date('2026-11-10T00:00:00.000Z'),
						abeyanceEndDate: new Date('2026-12-10T00:00:00.000Z')
					}
				}
			});
			assert.strictEqual(flatData.abeyancePeriod, undefined);
		});

		it('should handle null end date', () => {
			const flatData: Record<string, unknown> = {
				abeyancePeriod: {
					start: '2026-11-10T00:00:00.000Z',
					end: null
				}
			};
			const prismaPayload: any = {};

			handleAbeyancePeriod(flatData, prismaPayload);

			assert.strictEqual(prismaPayload.Abeyance.upsert.create.abeyanceEndDate, null);
			assert.ok(prismaPayload.Abeyance.upsert.create.abeyanceStartDate instanceof Date);
		});

		it('should handle Invalid Date end date', () => {
			const flatData: Record<string, unknown> = {
				abeyancePeriod: {
					start: '2026-11-10T00:00:00.000Z',
					end: new Date('invalid')
				}
			};
			const prismaPayload: any = {};

			handleAbeyancePeriod(flatData, prismaPayload);

			assert.strictEqual(prismaPayload.Abeyance.upsert.create.abeyanceEndDate, null);
		});

		it('should not modify prismaPayload when abeyancePeriod is not present', () => {
			const flatData: Record<string, unknown> = { someOtherField: 'value' };
			const prismaPayload: any = {};

			handleAbeyancePeriod(flatData, prismaPayload);

			assert.strictEqual(prismaPayload.Abeyance, undefined);
		});

		it('should handle null abeyancePeriod', () => {
			const flatData: Record<string, unknown> = { abeyancePeriod: null };
			const prismaPayload: any = {};

			handleAbeyancePeriod(flatData, prismaPayload);

			assert.strictEqual(prismaPayload.Abeyance.upsert.create.abeyanceStartDate, null);
			assert.strictEqual(prismaPayload.Abeyance.upsert.create.abeyanceEndDate, null);
		});
	});

	describe('clearAndUpdateCase - empty submissions', () => {
		it('should clear field to null when undefined (absent from answers)', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = { answers: { description: undefined } };

			const handler = buildUpdateCase(mockService as any, true);
			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockUpdate.mock.callCount(), 1);
			const updateArgs = mockUpdate.mock.calls[0].arguments[0];
			assert.strictEqual(updateArgs.data.description, null);
		});

		it('should clear field to null when null value is submitted', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = { answers: { description: null } };

			const handler = buildUpdateCase(mockService as any, true);
			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockUpdate.mock.callCount(), 1);
			const updateArgs = mockUpdate.mock.calls[0].arguments[0];
			assert.strictEqual(updateArgs.data.description, null);
		});

		it('should clear field to null when empty string is submitted', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = { answers: { description: '' } };

			const handler = buildUpdateCase(mockService as any, true);
			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockUpdate.mock.callCount(), 1);
			const updateArgs = mockUpdate.mock.calls[0].arguments[0];
			assert.strictEqual(updateArgs.data.description, null);
		});

		it('should clear field to null when empty array is submitted', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = { answers: { tags: [] } };

			const handler = buildUpdateCase(mockService as any, true);
			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockUpdate.mock.callCount(), 1);
			const updateArgs = mockUpdate.mock.calls[0].arguments[0];
			assert.strictEqual(updateArgs.data.tags, null);
		});

		it('should clear field to null when array with falsy values is submitted', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = { answers: { tags: [null, undefined, ''] } };

			const handler = buildUpdateCase(mockService as any, true);
			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockUpdate.mock.callCount(), 1);
			const updateArgs = mockUpdate.mock.calls[0].arguments[0];
			assert.strictEqual(updateArgs.data.tags, null);
		});

		it('should clear date field to null when date sub-fields are all empty', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = { answers: { hearingClosedDate: null } };

			const handler = buildUpdateCase(mockService as any, true);
			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockUpdate.mock.callCount(), 1);
			const updateArgs = mockUpdate.mock.calls[0].arguments[0];
			assert.strictEqual(updateArgs.data.hearingClosedDate, null);
		});

		it('should clear whitespace-only strings to null', async () => {
			const req = { params: { id: 'case-123' }, session: {} };
			const data = { answers: { description: '   ' } };

			const handler = buildUpdateCase(mockService as any, true);
			mockFindUnique.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockUpdate.mock.callCount(), 1);
			const updateArgs = mockUpdate.mock.calls[0].arguments[0];
			assert.strictEqual(updateArgs.data.description, null);
		});
	});

	describe('buildUpdateCase (linked case audits)', () => {
		it('should record audit entries for all affected cases when linked cases are updated', async () => {
			const req = { params: { id: 'case-123' }, session: { account: { localAccountId: 'user-123' } } };
			const data = {
				answers: {
					linkedCaseDetails: [
						{ linkedCaseId: 'case-lead', linkedCaseIsLead: 'yes' },
						{ linkedCaseId: 'case-sibling', linkedCaseIsLead: 'no' }
					]
				}
			};

			mockFindUnique.mock.mockImplementationOnce(
				() =>
					({
						id: 'case-123',
						reference: 'REF-001',
						ParentRelationship: {
							id: 'rel-1',
							parentCaseId: 'case-lead',
							ParentCase: {
								id: 'case-lead',
								reference: 'LEAD-REF',
								ChildRelationships: [
									{
										ChildCase: { id: 'case-123', reference: 'REF-001' }
									}
								]
							}
						}
					}) as any
			);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockService.audit.recordMany.mock.callCount(), 1);

			const entries = mockService.audit.recordMany.mock.calls[0].arguments[0] as any[];

			assert.strictEqual(entries.length, 3);
			assert.ok(entries.some((entry: any) => entry.caseId === 'case-123'));
			assert.ok(entries.some((entry: any) => entry.caseId === 'case-lead'));
			assert.ok(entries.some((entry: any) => entry.caseId === 'case-sibling'));
		});

		it('should not record audit entries when linked cases are unchanged', async () => {
			const req = { params: { id: 'case-123' }, session: { account: { localAccountId: 'user-123' } } };
			const data = {
				answers: {
					linkedCaseDetails: [
						{ linkedCaseId: 'case-lead', linkedCaseIsLead: 'yes' },
						{ linkedCaseId: 'case-sibling', linkedCaseIsLead: 'no' }
					]
				}
			};

			mockFindUnique.mock.mockImplementationOnce(
				() =>
					({
						id: 'case-123',
						reference: 'REF-001',
						ParentRelationship: {
							id: 'rel-parent',
							ParentCase: {
								id: 'case-lead',
								reference: 'LEAD-REF',
								ChildRelationships: [
									{
										id: 'rel-1',
										ChildCase: { id: 'case-123', reference: 'REF-001' }
									},
									{
										id: 'rel-2',
										ChildCase: { id: 'case-sibling', reference: 'SIBLING-REF' }
									}
								]
							}
						}
					}) as any
			);

			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			const entries = mockService.audit.recordMany.mock.calls[0].arguments[0];

			assert.strictEqual(entries.length, 0);
		});

		it('should record audit entries when all linked cases are removed', async () => {
			const req = { params: { id: 'case-123' }, session: { account: { localAccountId: 'user-123' } } };
			const data = { answers: { linkedCaseDetails: [] } };

			mockFindUnique.mock.mockImplementationOnce(
				() =>
					({
						id: 'case-123',
						reference: 'REF-001',
						ParentRelationship: {
							id: 'rel-parent',
							parentCaseId: 'case-lead',
							ParentCase: {
								id: 'case-lead',
								reference: 'LEAD-REF',
								ChildRelationships: [
									{
										id: 'rel-1',
										ChildCase: { id: 'case-123', reference: 'REF-001' }
									},
									{
										id: 'rel-2',
										ChildCase: { id: 'case-sibling', reference: 'SIBLING-REF' }
									}
								]
							}
						}
					}) as any
			);

			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-001' }) as any);

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockService.audit.recordMany.mock.callCount(), 1);

			const entries = mockService.audit.recordMany.mock.calls[0].arguments[0] as any[];

			// Unlinking all cases must still be audited - it must not be silently
			// skipped just because the submitted linkedCaseDetails is empty.
			assert.ok(entries.length > 0);
			assert.ok(entries.some((entry: any) => entry.caseId === 'case-123'));
			assert.ok(entries.some((entry: any) => entry.caseId === 'case-lead'));
			assert.ok(entries.some((entry: any) => entry.caseId === 'case-sibling'));
		});

		it('should record audit entries for every case affected when two existing linked-case groups are merged', async () => {
			const req = { params: { id: 'case-123' }, session: { account: { localAccountId: 'user-123' } } };
			// case-123 is the case being edited; its own edit screen shows its existing
			// child case-y in full, and the user keeps it while designating case-1 as
			// the new lead. case-1's own children (case-2, case-3) aren't shown on this
			// screen at all, so they're merged in silently.
			const data = {
				answers: {
					linkedCaseDetails: [
						{ linkedCaseId: 'case-1', linkedCaseIsLead: 'yes' },
						{ linkedCaseId: 'case-y', linkedCaseIsLead: 'no' }
					]
				}
			};

			// case-123 was previously the lead of its own group, with one existing
			// child, case-y.
			mockFindUnique.mock.mockImplementationOnce(
				() =>
					({
						id: 'case-123',
						reference: 'REF-X',
						ParentRelationship: null,
						ChildRelationships: [{ ChildCase: { id: 'case-y', reference: 'REF-Y' } }]
					}) as any
			);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-X' }) as any);

			// case-1 is already the lead of its own separate group, with children
			// case-2 and case-3 - neither of which appear in the submitted answer above.
			mockCaseRelationshipFindMany.mock.mockImplementationOnce(({ where }: any) => {
				const childrenByParent: Record<string, { childCaseId: string }[]> = {
					'case-1': [{ childCaseId: 'case-2' }, { childCaseId: 'case-3' }]
				};

				return Promise.resolve(
					(childrenByParent[where.parentCaseId] ?? []).map((relationship) => ({
						parentCaseId: where.parentCaseId,
						...relationship
					}))
				);
			});

			mockCaseFindMany.mock.mockImplementationOnce(() =>
				Promise.resolve([
					{ id: 'case-123', reference: 'REF-X' },
					{ id: 'case-1', reference: 'REF-1' },
					{ id: 'case-2', reference: 'REF-2' },
					{ id: 'case-3', reference: 'REF-3' },
					{ id: 'case-y', reference: 'REF-Y' }
				])
			);

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockService.audit.recordMany.mock.callCount(), 1);
			const entries = mockService.audit.recordMany.mock.calls[0].arguments[0] as any[];

			// Every case in the merged group must get an entry - including case-2 and
			// case-3, which were silently merged in and never appeared in the submitted
			// answer.
			const auditedCaseIds = entries.map((entry: any) => entry.caseId).sort();
			assert.deepStrictEqual(auditedCaseIds, ['case-1', 'case-123', 'case-2', 'case-3', 'case-y'].sort());

			// All 5 cases are pre-existing group members being merged into one combined
			// group, not brand new additions - every entry must be UPDATED.
			assert.ok(
				entries.every((entry: any) => entry.action === AUDIT_ACTIONS.LINKED_CASE_GROUP_UPDATED),
				`expected every entry to be LINKED_CASE_GROUP_UPDATED, got: ${entries.map((e: any) => `${e.caseId}:${e.action}`).join(', ')}`
			);

			// Every entry shares the same final-group metadata, which must reflect the
			// full, true merged group - not just what was explicitly submitted.
			for (const entry of entries) {
				const newMembers = entry.metadata?.newLinkedCases as Array<{ reference: string; isLead: boolean }>;
				const referencesInGroup = newMembers.map((member) => member.reference).sort();

				assert.deepStrictEqual(referencesInGroup, ['REF-1', 'REF-2', 'REF-3', 'REF-X', 'REF-Y'].sort());
				assert.strictEqual(newMembers.find((member) => member.isLead)?.reference, 'REF-1');
			}

			// case-1/case-2/case-3 came from their own pre-existing group (case-1 lead,
			// case-2/case-3 children) - their oldLinkedCases must reflect that real prior
			// group, not case-123's.
			const mergedInEntries = entries.filter((entry: any) => ['case-1', 'case-2', 'case-3'].includes(entry.caseId));
			assert.strictEqual(mergedInEntries.length, 3);
			for (const entry of mergedInEntries) {
				const oldMembers = entry.metadata?.oldLinkedCases as Array<{ reference: string; isLead: boolean }>;
				assert.deepStrictEqual(oldMembers.map((member) => member.reference).sort(), ['REF-1', 'REF-2', 'REF-3'].sort());
				assert.strictEqual(oldMembers.find((member) => member.isLead)?.reference, 'REF-1');
			}

			// case-123/case-y came from case-123's own prior group.
			const primaryEntries = entries.filter((entry: any) => ['case-123', 'case-y'].includes(entry.caseId));
			assert.strictEqual(primaryEntries.length, 2);
			for (const entry of primaryEntries) {
				const oldMembers = entry.metadata?.oldLinkedCases as Array<{ reference: string; isLead: boolean }>;
				assert.deepStrictEqual(oldMembers.map((member) => member.reference).sort(), ['REF-X', 'REF-Y'].sort());
				assert.strictEqual(oldMembers.find((member) => member.isLead)?.reference, 'REF-X');
			}
		});

		it('should delete a child case (not merge it in) when the user removes it while reassigning the lead to an established group', async () => {
			const req = { params: { id: 'case-123' }, session: { account: { localAccountId: 'user-123' } } };
			// case-123 is the case being edited; its own edit screen showed its existing
			// child case-y in full, but the user removed it before designating case-1 as
			// the new lead - case-y must be deleted, not silently carried over.
			const data = {
				answers: {
					linkedCaseDetails: [{ linkedCaseId: 'case-1', linkedCaseIsLead: 'yes' }]
				}
			};

			// case-123 was previously the lead of its own group, with one existing
			// child, case-y.
			mockFindUnique.mock.mockImplementationOnce(
				() =>
					({
						id: 'case-123',
						reference: 'REF-X',
						ParentRelationship: null,
						ChildRelationships: [{ ChildCase: { id: 'case-y', reference: 'REF-Y' } }]
					}) as any
			);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-123', reference: 'REF-X' }) as any);

			// case-1 is already the lead of its own separate group, with children
			// case-2 and case-3 - neither of which appear in the submitted answer above.
			mockCaseRelationshipFindMany.mock.mockImplementationOnce(({ where }: any) => {
				const childrenByParent: Record<string, { childCaseId: string }[]> = {
					'case-1': [{ childCaseId: 'case-2' }, { childCaseId: 'case-3' }]
				};

				return Promise.resolve(
					(childrenByParent[where.parentCaseId] ?? []).map((relationship) => ({
						parentCaseId: where.parentCaseId,
						...relationship
					}))
				);
			});

			mockCaseFindMany.mock.mockImplementationOnce(() =>
				Promise.resolve([
					{ id: 'case-123', reference: 'REF-X' },
					{ id: 'case-1', reference: 'REF-1' },
					{ id: 'case-2', reference: 'REF-2' },
					{ id: 'case-3', reference: 'REF-3' },
					{ id: 'case-y', reference: 'REF-Y' }
				])
			);

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockService.audit.recordMany.mock.callCount(), 1);
			const entries = mockService.audit.recordMany.mock.calls[0].arguments[0] as any[];

			// case-y must still be an affected case, but as a deletion, not a merge.
			const auditedCaseIds = entries.map((entry: any) => entry.caseId).sort();
			assert.deepStrictEqual(auditedCaseIds, ['case-1', 'case-123', 'case-2', 'case-3', 'case-y'].sort());

			const caseYEntry = entries.find((entry: any) => entry.caseId === 'case-y');
			assert.strictEqual(caseYEntry.action, AUDIT_ACTIONS.LINKED_CASE_GROUP_DELETED);
			const caseYOldMembers = caseYEntry.metadata?.oldLinkedCases as Array<{ reference: string; isLead: boolean }>;
			assert.deepStrictEqual(caseYOldMembers.map((member) => member.reference).sort(), ['REF-X', 'REF-Y'].sort());
			assert.strictEqual(caseYEntry.metadata?.newLinkedCases, undefined);

			// The remaining four cases form the merged group without case-y.
			const mergedEntries = entries.filter((entry: any) => entry.caseId !== 'case-y');
			assert.strictEqual(mergedEntries.length, 4);
			assert.ok(
				mergedEntries.every((entry: any) => entry.action === AUDIT_ACTIONS.LINKED_CASE_GROUP_UPDATED),
				`expected every merged entry to be LINKED_CASE_GROUP_UPDATED, got: ${mergedEntries.map((e: any) => `${e.caseId}:${e.action}`).join(', ')}`
			);
			for (const entry of mergedEntries) {
				const newMembers = entry.metadata?.newLinkedCases as Array<{ reference: string; isLead: boolean }>;
				const referencesInGroup = newMembers.map((member) => member.reference).sort();

				assert.deepStrictEqual(referencesInGroup, ['REF-1', 'REF-2', 'REF-3', 'REF-X'].sort());
				assert.strictEqual(newMembers.find((member) => member.isLead)?.reference, 'REF-1');
			}
		});

		it('should record an add entry (not update) for a case that was not previously linked, when it joins an established group', async () => {
			const req = { params: { id: 'case-solo' }, session: { account: { localAccountId: 'user-123' } } };
			// case-solo was standalone before this edit (no ParentRelationship or
			// ChildRelationships) and designates case-1 (an established lead with
			// existing children case-2/case-3) as its new lead.
			const data = {
				answers: {
					linkedCaseDetails: [{ linkedCaseId: 'case-1', linkedCaseIsLead: 'yes' }]
				}
			};

			mockFindUnique.mock.mockImplementationOnce(
				() =>
					({
						id: 'case-solo',
						reference: 'REF-SOLO',
						ParentRelationship: null,
						ChildRelationships: []
					}) as any
			);
			mockUpdate.mock.mockImplementationOnce(() => ({ id: 'case-solo', reference: 'REF-SOLO' }) as any);

			mockCaseRelationshipFindMany.mock.mockImplementationOnce(({ where }: any) => {
				const childrenByParent: Record<string, { childCaseId: string }[]> = {
					'case-1': [{ childCaseId: 'case-2' }, { childCaseId: 'case-3' }]
				};

				return Promise.resolve(
					(childrenByParent[where.parentCaseId] ?? []).map((relationship) => ({
						parentCaseId: where.parentCaseId,
						...relationship
					}))
				);
			});

			mockCaseFindMany.mock.mockImplementationOnce(() =>
				Promise.resolve([
					{ id: 'case-solo', reference: 'REF-SOLO' },
					{ id: 'case-1', reference: 'REF-1' },
					{ id: 'case-2', reference: 'REF-2' },
					{ id: 'case-3', reference: 'REF-3' }
				])
			);

			const handler = buildUpdateCase(mockService as any);
			await handler({ req: req as any, res: {} as any, data });

			assert.strictEqual(mockService.audit.recordMany.mock.callCount(), 1);
			const entries = mockService.audit.recordMany.mock.calls[0].arguments[0] as any[];

			assert.strictEqual(entries.length, 4);

			const soloEntry = entries.find((entry: any) => entry.caseId === 'case-solo');
			assert.ok(soloEntry);
			assert.strictEqual(soloEntry.action, AUDIT_ACTIONS.LINKED_CASE_GROUP_ADDED);

			const mergedInEntries = entries.filter((entry: any) => ['case-1', 'case-2', 'case-3'].includes(entry.caseId));
			assert.strictEqual(mergedInEntries.length, 3);
			assert.ok(mergedInEntries.every((entry: any) => entry.action === AUDIT_ACTIONS.LINKED_CASE_GROUP_UPDATED));
		});
	});
});
