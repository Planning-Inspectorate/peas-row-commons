import { UNKNOWN_USER } from '@pins/peas-row-commons-database/src/seed/static-data/index.ts';
import { PROCEDURE_CONSTANTS } from '@pins/peas-row-commons-lib/constants/procedures.ts';
import assert from 'node:assert';
import { describe, it } from 'node:test';
import { AUDIT_ACTIONS } from '../actions.ts';
import { buildProcedureAuditInput, resolveProcedureAudits, type ProcedureWithRelations } from './procedure-resolver.ts';

const CASE_ID = 'case-1';
const USER_ID = 'user-performing-action';

const userDisplayNameMap = new Map([
	['entra-1', 'Charlotte Morphet'],
	['entra-2', 'Sophie Coates']
]);

function buildOldProcedure(overrides: Partial<Record<string, unknown>> = {}): ProcedureWithRelations {
	return {
		id: 'proc-1',
		caseId: CASE_ID,
		procedureTypeId: 'hearing',
		procedureStatusId: 'active',
		createdDate: new Date(),
		ProcedureType: { id: 'hearing', displayName: 'Hearing' },
		ProcedureStatus: { id: 'active', displayName: 'Active' },
		Inspector: null,
		HearingFormat: null,
		InquiryFormat: null,
		ConferenceFormat: null,
		PreInquiryMeetingFormat: null,
		InquiryOrConference: null,
		HearingVenue: null,
		InquiryVenue: null,
		ConferenceVenue: null,
		AdminProcedureType: null,
		SiteVisitType: null,
		siteVisitDate: null,
		caseOfficerVerificationDate: null,
		hearingTargetDate: null,
		earliestHearingDate: null,
		confirmedHearingDate: null,
		hearingClosedDate: null,
		hearingDateNotificationDate: null,
		hearingVenueNotificationDate: null,
		partiesNotifiedOfHearingDate: null,
		hearingPreparationTimeDays: null,
		hearingTravelTimeDays: null,
		hearingSittingTimeDays: null,
		hearingReportingTimeDays: null,
		inquiryTargetDate: null,
		earliestInquiryDate: null,
		confirmedInquiryDate: null,
		inquiryClosedDate: null,
		inquiryDateNotificationDate: null,
		inquiryVenueNotificationDate: null,
		partiesNotifiedOfInquiryDate: null,
		inquiryPreparationTimeDays: null,
		inquiryTravelTimeDays: null,
		inquirySittingTimeDays: null,
		inquiryReportingTimeDays: null,
		conferenceDate: null,
		conferenceNoteSentDate: null,
		preInquiryMeetingDate: null,
		preInquiryNoteSentDate: null,
		proofsOfEvidenceReceivedDate: null,
		statementsOfCaseReceivedDate: null,
		inHouseDate: null,
		offerForWrittenRepresentationsDate: null,
		deadlineForConsentDate: null,
		...overrides
	} as unknown as ProcedureWithRelations;
}

describe('buildProcedureAuditInput', () => {
	it('should copy manage-list procedures with a string or null inspector without mutating them', () => {
		const procedures = [
			{ id: 'proc-1', procedureTypeId: 'hearing', inspectorId: 'entra-1' },
			{ id: 'proc-2', procedureTypeId: 'hearing', inspectorId: PROCEDURE_CONSTANTS.NOT_ALLOCATED },
			{ id: 'proc-3', procedureTypeId: 'admin-in-house', adminProcedureType: 'case-officer', inspectorId: null }
		];
		const originalProcedures = structuredClone(procedures);
		const input = buildProcedureAuditInput(procedures, true);
		assert.deepStrictEqual(input, { isManageListEdit: true, newProcedures: procedures });
		assert.notStrictEqual(input.newProcedures[0], procedures[0]);
		assert.deepStrictEqual(procedures, originalProcedures);
	});

	it('should reject manage-list procedures without a string or null inspector', () => {
		for (const procedure of [
			{ id: 'proc-1' },
			{ id: 'proc-1', inspectorId: undefined },
			{ id: 'proc-1', inspectorId: 123 }
		]) {
			assert.throws(() => buildProcedureAuditInput([procedure], true), /must have a string or null inspectorId/);
		}
	});

	it('should allow omitted inspectors for dynamic-section edits', () => {
		const procedures = [{ id: 'proc-1', siteVisitDate: '2027-03-27' }];
		assert.deepStrictEqual(buildProcedureAuditInput(procedures, false), {
			isManageListEdit: false,
			newProcedures: procedures
		});
	});

	it('should reject malformed procedure inputs', () => {
		assert.throws(() => buildProcedureAuditInput({}, true), /must be an array/);
		for (const procedure of [null, 'proc-1', {}, { id: 123 }, { id: '' }]) {
			assert.throws(() => buildProcedureAuditInput([procedure], false), /must include a procedure id/);
		}
	});
});

describe('resolveProcedureAudits', () => {
	describe('additions', () => {
		it('should detect a new procedure being added', () => {
			const oldProcedures: ProcedureWithRelations[] = [];
			const newProcedures = [
				{ id: 'proc-new', procedureTypeId: 'hearing', inspectorId: PROCEDURE_CONSTANTS.NOT_ALLOCATED }
			];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: true,
				newProcedures
			});

			assert.strictEqual(entries.length, 1);
			assert.strictEqual(entries[0].action, AUDIT_ACTIONS.PROCEDURE_ADDED);
			assert.strictEqual(entries[0].metadata?.procedureName, 'Hearing');
		});

		it('should diff additions, deletions and updates by procedure id', () => {
			const oldProcedures = [
				buildOldProcedure(),
				buildOldProcedure({
					id: 'proc-2',
					procedureTypeId: 'inquiry',
					ProcedureType: { id: 'inquiry', displayName: 'Inquiry' }
				})
			];
			const newProcedures = [
				{ id: 'proc-3', procedureTypeId: 'site-visit', inspectorId: PROCEDURE_CONSTANTS.NOT_ALLOCATED },
				{ id: 'proc-1', procedureTypeId: 'inquiry', inspectorId: PROCEDURE_CONSTANTS.NOT_ALLOCATED }
			];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: true,
				newProcedures
			});

			assert.deepStrictEqual(
				entries.map(({ action, metadata }) => ({
					action,
					procedureName: metadata?.procedureName,
					fieldName: metadata?.fieldName
				})),
				[
					{ action: AUDIT_ACTIONS.PROCEDURE_ADDED, procedureName: 'Site visit', fieldName: undefined },
					{ action: AUDIT_ACTIONS.PROCEDURE_DELETED, procedureName: 'Inquiry', fieldName: undefined },
					{ action: AUDIT_ACTIONS.PROCEDURE_UPDATED, procedureName: 'Hearing', fieldName: 'type' }
				]
			);
		});

		it('should not check for creates without existing procedures', () => {
			const oldProcedures: ProcedureWithRelations[] = [];
			const newProcedures = [{ id: 'proc-new', procedureTypeId: 'hearing' }];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			assert.strictEqual(entries.length, 0);
		});
	});

	describe('deletions', () => {
		it('should detect a procedure being removed', () => {
			const oldProcedures = [buildOldProcedure()];
			const newProcedures: { id: string; inspectorId: string }[] = [];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: true,
				newProcedures
			});

			assert.strictEqual(entries.length, 1);
			assert.strictEqual(entries[0].action, AUDIT_ACTIONS.PROCEDURE_DELETED);
			assert.strictEqual(entries[0].metadata?.procedureName, 'Hearing');
		});
		it('should not check for deletes without existing procedures', () => {
			const oldProcedures = [buildOldProcedure()];
			const newProcedures: { id: string }[] = [];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			assert.strictEqual(entries.length, 0);
		});
	});

	describe('updates — type', () => {
		it('should detect a procedure type change', () => {
			const oldProcedures = [buildOldProcedure()];
			const newProcedures = [{ id: 'proc-1', procedureTypeId: 'inquiry' }];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: true,
				newProcedures
			});

			const typeEntry = entries.find((e) => e.metadata?.fieldName === 'type');

			assert.strictEqual(entries.length, 1);
			assert.ok(typeEntry);
			assert.strictEqual(typeEntry?.metadata?.procedureName, 'Hearing');
			assert.strictEqual(typeEntry?.metadata?.procedureStatus, 'Active');
			assert.strictEqual(typeEntry?.action, AUDIT_ACTIONS.PROCEDURE_UPDATED);
			assert.strictEqual(typeEntry?.metadata?.oldValue, 'Hearing');
			assert.strictEqual(typeEntry?.metadata?.newValue, 'Inquiry');
		});
	});

	describe('updates — status', () => {
		it('should detect a procedure status change', () => {
			const oldProcedures = [buildOldProcedure()];
			const newProcedures = [{ id: 'proc-1', procedureStatusId: 'cancelled' }];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: true,
				newProcedures
			});

			const statusEntry = entries.find((e) => e.metadata?.fieldName === 'status');

			assert.strictEqual(entries.length, 1);
			assert.ok(statusEntry);
			assert.strictEqual(statusEntry?.metadata?.procedureName, 'Hearing');
			assert.strictEqual(statusEntry?.metadata?.procedureStatus, 'Active');
			assert.strictEqual(statusEntry?.action, AUDIT_ACTIONS.PROCEDURE_UPDATED);
			assert.strictEqual(statusEntry?.metadata?.oldValue, 'Active');
			assert.strictEqual(statusEntry?.metadata?.newValue, 'Cancelled');
		});
	});

	describe('updates — inspector', () => {
		it('should audit inspector removal for null and not-allocated manage-list values', () => {
			for (const inspectorId of [null, PROCEDURE_CONSTANTS.NOT_ALLOCATED]) {
				const entries = resolveProcedureAudits(
					CASE_ID,
					USER_ID,
					[buildOldProcedure({ Inspector: { idpUserId: 'entra-1' } })],
					userDisplayNameMap,
					{ isManageListEdit: true, newProcedures: [{ id: 'proc-1', inspectorId }] }
				);

				assert.strictEqual(entries.length, 1);
				assert.strictEqual(entries[0].metadata?.fieldName, 'inspector');
				assert.strictEqual(entries[0].metadata?.oldValue, 'Charlotte Morphet');
				assert.strictEqual(entries[0].metadata?.newValue, PROCEDURE_CONSTANTS.NOT_ALLOCATED_DISPLAY);
			}
		});

		it('should detect an inspector change with display names', () => {
			const oldProcedures = [buildOldProcedure({ Inspector: { idpUserId: 'entra-1' } })];
			const newProcedures = [{ id: 'proc-1', inspectorId: 'entra-2' }];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			const inspectorEntry = entries.find((e) => e.metadata?.fieldName === 'inspector');

			assert.strictEqual(entries.length, 1);
			assert.ok(inspectorEntry);
			assert.strictEqual(inspectorEntry?.metadata?.oldValue, 'Charlotte Morphet');
			assert.strictEqual(inspectorEntry?.metadata?.newValue, 'Sophie Coates');
		});

		it('should audit removal of a migrated inspector when saved as not allocated in the manage list', () => {
			for (const inspectorId of [null, '', PROCEDURE_CONSTANTS.NOT_ALLOCATED]) {
				const entries = resolveProcedureAudits(
					CASE_ID,
					USER_ID,
					[buildOldProcedure({ Inspector: { idpUserId: null, legacyId: 'legacy-1' } })],
					userDisplayNameMap,
					{ isManageListEdit: true, newProcedures: [{ id: 'proc-1', inspectorId }] }
				);
				assert.strictEqual(entries.length, 1);
				assert.strictEqual(entries[0].metadata?.fieldName, 'inspector');
				assert.strictEqual(entries[0].metadata?.oldValue, UNKNOWN_USER);
				assert.strictEqual(entries[0].metadata?.newValue, PROCEDURE_CONSTANTS.NOT_ALLOCATED_DISPLAY);
			}
		});

		it('should audit explicit dynamic-section removal of an inspector without an Entra ID', () => {
			for (const inspectorId of [null, PROCEDURE_CONSTANTS.NOT_ALLOCATED]) {
				const entries = resolveProcedureAudits(
					CASE_ID,
					USER_ID,
					[buildOldProcedure({ Inspector: { idpUserId: null } })],
					userDisplayNameMap,
					{ isManageListEdit: false, newProcedures: [{ id: 'proc-1', inspectorId }] }
				);

				assert.strictEqual(entries.length, 1);
				assert.strictEqual(entries[0].metadata?.fieldName, 'inspector');
				assert.strictEqual(entries[0].metadata?.oldValue, UNKNOWN_USER);
				assert.strictEqual(entries[0].metadata?.newValue, PROCEDURE_CONSTANTS.NOT_ALLOCATED_DISPLAY);
			}
		});

		it('should audit migrated inspector and subtype changes when switching to a case officer', () => {
			const entries = resolveProcedureAudits(
				CASE_ID,
				USER_ID,
				[
					buildOldProcedure({
						procedureTypeId: 'admin-in-house',
						ProcedureType: { id: 'admin-in-house', displayName: 'Admin (In house)' },
						adminProcedureType: 'inspector',
						AdminProcedureType: { id: 'inspector', displayName: 'Inspector' },
						Inspector: { idpUserId: null, legacyId: 'legacy-1' }
					})
				],
				userDisplayNameMap,
				{
					isManageListEdit: true,
					newProcedures: [
						{ id: 'proc-1', procedureTypeId: 'admin-in-house', adminProcedureType: 'case-officer', inspectorId: null }
					]
				}
			);

			assert.deepStrictEqual(
				entries.map((entry) => entry.metadata?.fieldName),
				['inspector', 'admin procedure type']
			);
			assert.strictEqual(entries[0].metadata?.oldValue, UNKNOWN_USER);
			assert.strictEqual(entries[0].metadata?.newValue, PROCEDURE_CONSTANTS.NOT_ALLOCATED_DISPLAY);
			assert.strictEqual(entries[1].metadata?.oldValue, 'Inspector');
			assert.strictEqual(entries[1].metadata?.newValue, 'Case officer');
		});

		it('should audit inspector removal when switching an admin procedure to case officer', () => {
			const entries = resolveProcedureAudits(
				CASE_ID,
				USER_ID,
				[
					buildOldProcedure({
						procedureTypeId: 'admin-in-house',
						ProcedureType: { id: 'admin-in-house', displayName: 'Admin' },
						adminProcedureType: 'inspector',
						AdminProcedureType: { id: 'inspector', displayName: 'Inspector' },
						Inspector: { idpUserId: 'entra-1' }
					})
				],
				userDisplayNameMap,
				{
					isManageListEdit: true,
					newProcedures: [
						{ id: 'proc-1', procedureTypeId: 'admin-in-house', adminProcedureType: 'case-officer', inspectorId: null }
					]
				}
			);

			assert.deepStrictEqual(
				entries.map((e) => e.metadata?.fieldName),
				['inspector', 'admin procedure type']
			);
			assert.deepStrictEqual(entries[0], {
				caseId: CASE_ID,
				action: AUDIT_ACTIONS.PROCEDURE_UPDATED,
				userId: USER_ID,
				metadata: {
					procedureName: 'Admin',
					procedureStatus: 'Active',
					fieldName: 'inspector',
					oldValue: 'Charlotte Morphet',
					newValue: PROCEDURE_CONSTANTS.NOT_ALLOCATED_DISPLAY
				}
			});
			assert.strictEqual(entries[1].metadata?.oldValue, 'Inspector');
			assert.strictEqual(entries[1].metadata?.newValue, 'Case officer');
		});

		it('should audit inspector removal when changing procedure type to case officer admin', () => {
			const entries = resolveProcedureAudits(
				CASE_ID,
				USER_ID,
				[buildOldProcedure({ Inspector: { idpUserId: 'entra-1' } })],
				userDisplayNameMap,
				{
					isManageListEdit: true,
					newProcedures: [
						{ id: 'proc-1', procedureTypeId: 'admin-in-house', adminProcedureType: 'case-officer', inspectorId: null }
					]
				}
			);

			assert.deepStrictEqual(
				entries.map((e) => e.metadata?.fieldName),
				['type', 'inspector', 'admin procedure type']
			);
			assert.strictEqual(entries[1].metadata?.oldValue, 'Charlotte Morphet');
			assert.strictEqual(entries[1].metadata?.newValue, PROCEDURE_CONSTANTS.NOT_ALLOCATED_DISPLAY);
		});

		it('should audit replacement of an inspector without an Entra ID', () => {
			const entries = resolveProcedureAudits(
				CASE_ID,
				USER_ID,
				[buildOldProcedure({ Inspector: { idpUserId: null } })],
				userDisplayNameMap,
				{ isManageListEdit: true, newProcedures: [{ id: 'proc-1', inspectorId: 'entra-2' }] }
			);

			assert.strictEqual(entries.length, 1);
			assert.strictEqual(entries[0].metadata?.oldValue, UNKNOWN_USER);
			assert.strictEqual(entries[0].metadata?.newValue, 'Sophie Coates');
		});

		it('should not produce an entry when inspector is NOT_ALLOCATED and DB has null', () => {
			const oldProcedures = [buildOldProcedure({ Inspector: null })];
			const newProcedures = [
				{
					id: 'proc-1',
					procedureTypeId: 'hearing',
					procedureStatusId: 'active',
					inspectorId: PROCEDURE_CONSTANTS.NOT_ALLOCATED
				}
			];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			const inspectorEntry = entries.find((e) => e.metadata?.fieldName === 'inspector');
			assert.strictEqual(inspectorEntry, undefined);
		});

		it('should not produce an entry when inspector is not edited', () => {
			const oldProcedures = [buildOldProcedure({ Inspector: { idpUserId: 'entra-1' } })];
			const newProcedures = [{ id: 'proc-1' }];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			assert.strictEqual(entries.length, 0);
		});
	});

	describe('updates — detail fields (dates)', () => {
		it('should detect a hearing target date being set', () => {
			const oldProcedures = [buildOldProcedure()];
			const newProcedures = [
				{
					id: 'proc-1',
					procedureTypeId: 'hearing',
					procedureStatusId: 'active',
					hearingTargetDate: '2026-04-15'
				}
			];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			const dateEntry = entries.find((e) => e.metadata?.fieldName === 'target hearing date');

			assert.strictEqual(entries.length, 1);
			assert.ok(dateEntry);
			assert.strictEqual(dateEntry?.metadata?.oldValue, '-');
			assert.strictEqual(dateEntry?.metadata?.newValue, '15 April 2026');
		});

		it('should detect a date being changed', () => {
			const oldProcedures = [buildOldProcedure({ proofsOfEvidenceReceivedDate: new Date('2025-01-01') })];
			const newProcedures = [
				{
					id: 'proc-1',
					procedureTypeId: 'hearing',
					procedureStatusId: 'active',
					proofsOfEvidenceReceivedDate: '2025-06-01'
				}
			];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			const dateEntry = entries.find((e) => e.metadata?.fieldName === 'proofs of evidence received');

			assert.ok(dateEntry);
			assert.strictEqual(dateEntry?.metadata?.oldValue, '1 January 2025');
			assert.strictEqual(dateEntry?.metadata?.newValue, '1 June 2025');
		});

		it('should format a confirmed hearing datetime in the audit entry', () => {
			const oldProcedures = [buildOldProcedure()];
			const newProcedures = [
				{
					id: 'proc-1',
					confirmedHearingDate: '2026-04-15T12:00:00.000Z'
				}
			];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			assert.deepStrictEqual(
				entries.map(({ metadata }) => ({
					fieldName: metadata?.fieldName,
					oldValue: metadata?.oldValue,
					newValue: metadata?.newValue
				})),
				[
					{
						fieldName: 'confirmed hearing date',
						oldValue: '-',
						newValue: '15 April 2026 1:00pm'
					}
				]
			);
		});
	});

	describe('updates — detail fields (numbers)', () => {
		it('should detect a numeric field being set', () => {
			const oldProcedures = [buildOldProcedure()];
			const newProcedures = [
				{
					id: 'proc-1',
					procedureTypeId: 'hearing',
					procedureStatusId: 'active',
					hearingTravelTimeDays: 2
				}
			];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			const numEntry = entries.find((e) => e.metadata?.fieldName === 'hearing travel time (days)');

			assert.ok(numEntry);
			assert.strictEqual(numEntry?.metadata?.oldValue, '-');
			assert.strictEqual(numEntry?.metadata?.newValue, '2');
		});
	});

	describe('updates — relation fields', () => {
		for (const [adminType, displayName] of [
			['inspector', 'Inspector'],
			['case-officer', 'Case officer']
		]) {
			it(`should audit clearing the ${adminType} admin procedure type`, () => {
				const entries = resolveProcedureAudits(
					CASE_ID,
					USER_ID,
					[
						buildOldProcedure({
							procedureTypeId: 'admin-in-house',
							ProcedureType: { id: 'admin-in-house', displayName: 'Admin (In house)' },
							adminProcedureType: adminType,
							AdminProcedureType: { id: adminType, displayName }
						})
					],
					userDisplayNameMap,
					{
						isManageListEdit: true,
						newProcedures: [
							{
								id: 'proc-1',
								procedureTypeId: 'hearing',
								adminProcedureType: null,
								inspectorId: PROCEDURE_CONSTANTS.NOT_ALLOCATED
							}
						]
					}
				);

				assert.deepStrictEqual(
					entries.map((entry) => entry.metadata?.fieldName),
					['type', 'admin procedure type']
				);
				assert.deepStrictEqual(entries[1], {
					caseId: CASE_ID,
					action: AUDIT_ACTIONS.PROCEDURE_UPDATED,
					userId: USER_ID,
					metadata: {
						procedureName: 'Admin (In house)',
						procedureStatus: 'Active',
						fieldName: 'admin procedure type',
						oldValue: displayName,
						newValue: '-'
					}
				});
			});
		}

		it('should not audit an already-empty admin procedure type', () => {
			const entries = resolveProcedureAudits(CASE_ID, USER_ID, [buildOldProcedure()], userDisplayNameMap, {
				isManageListEdit: true,
				newProcedures: [{ id: 'proc-1', adminProcedureType: null, inspectorId: PROCEDURE_CONSTANTS.NOT_ALLOCATED }]
			});

			assert.deepStrictEqual(entries, []);
		});

		it('should not audit an omitted admin procedure type in a partial dynamic edit', () => {
			const entries = resolveProcedureAudits(
				CASE_ID,
				USER_ID,
				[
					buildOldProcedure({
						adminProcedureType: 'inspector',
						AdminProcedureType: { id: 'inspector', displayName: 'Inspector' }
					})
				],
				userDisplayNameMap,
				{ isManageListEdit: false, newProcedures: [{ id: 'proc-1', siteVisitDate: '2027-03-27' }] }
			);

			assert.deepStrictEqual(
				entries.map((entry) => entry.metadata?.fieldName),
				['site visit date']
			);
		});

		it('should detect a hearing format being set', () => {
			const oldProcedures = [buildOldProcedure()];
			const newProcedures = [
				{
					id: 'proc-1',
					procedureTypeId: 'hearing',
					procedureStatusId: 'active',
					hearingFormatId: 'face-to-face'
				}
			];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			const formatEntry = entries.find((e) => e.metadata?.fieldName === 'hearing type');

			assert.ok(formatEntry);
			assert.strictEqual(formatEntry?.metadata?.oldValue, '-');
			assert.strictEqual(formatEntry?.action, AUDIT_ACTIONS.PROCEDURE_UPDATED);
			assert.strictEqual(formatEntry?.metadata?.newValue, 'Face to face');
		});

		it('should detect a hearing format being changed', () => {
			const oldProcedures = [
				buildOldProcedure({
					HearingFormat: { id: 'face-to-face', displayName: 'Face to face' }
				})
			];
			const newProcedures = [
				{
					id: 'proc-1',
					procedureTypeId: 'hearing',
					procedureStatusId: 'active',
					hearingFormatId: 'virtual'
				}
			];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			const formatEntry = entries.find((e) => e.metadata?.fieldName === 'hearing type');

			assert.ok(formatEntry);
			assert.strictEqual(formatEntry?.action, AUDIT_ACTIONS.PROCEDURE_UPDATED);
			assert.strictEqual(formatEntry?.metadata?.oldValue, 'Face to face');
			assert.strictEqual(formatEntry?.metadata?.newValue, 'Virtual');
		});
	});

	describe('updates — venue fields', () => {
		it('should detect a hearing venue being set', () => {
			const oldProcedures = [buildOldProcedure()];
			const newProcedures = [
				{
					id: 'proc-1',
					procedureTypeId: 'hearing',
					procedureStatusId: 'active',
					hearingVenue: {
						addressLine1: '10 Downing Street',
						townCity: 'London',
						postcode: 'SW1A 2AA'
					}
				}
			];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			const venueEntry = entries.find((e) => e.metadata?.fieldName === 'hearing venue');

			assert.ok(venueEntry);
			assert.strictEqual(venueEntry?.metadata?.oldValue, '-');
			assert.strictEqual(venueEntry?.metadata?.newValue, '10 Downing Street, London, SW1A 2AA');
		});

		it('should detect a venue address change', () => {
			const oldProcedures = [
				buildOldProcedure({
					HearingVenue: {
						line1: '10 Downing Street',
						townCity: 'London',
						postcode: 'SW1A 2AA'
					}
				})
			];
			const newProcedures = [
				{
					id: 'proc-1',
					procedureTypeId: 'hearing',
					procedureStatusId: 'active',
					hearingVenue: {
						addressLine1: 'Buckingham Palace',
						townCity: 'London',
						postcode: 'SW1A 1AA'
					}
				}
			];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			const venueEntry = entries.find((e) => e.metadata?.fieldName === 'hearing venue');

			assert.ok(venueEntry);
			assert.strictEqual(venueEntry?.metadata?.oldValue, '10 Downing Street, London, SW1A 2AA');
			assert.strictEqual(venueEntry?.metadata?.newValue, 'Buckingham Palace, London, SW1A 1AA');
		});
	});

	describe('no changes', () => {
		it('should return no entries when procedure has not changed', () => {
			const oldProcedures = [buildOldProcedure()];
			const newProcedures = [{ id: 'proc-1', procedureTypeId: 'hearing', procedureStatusId: 'active' }];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			assert.strictEqual(entries.length, 0);
		});

		it('should not audit unchanged populated date, relation or venue fields', () => {
			const oldProcedures = [
				buildOldProcedure({
					hearingTargetDate: new Date('2026-04-15T00:00:00.000Z'),
					HearingFormat: { id: 'face-to-face', displayName: 'Face to face' },
					HearingVenue: {
						line1: '10 Downing Street',
						townCity: 'London',
						postcode: 'SW1A 2AA'
					}
				})
			];
			const newProcedures = [
				{
					id: 'proc-1',
					hearingTargetDate: '2026-04-15',
					hearingFormatId: 'face-to-face',
					hearingVenue: {
						addressLine1: '10 Downing Street',
						townCity: 'London',
						postcode: 'SW1A 2AA'
					}
				}
			];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			assert.deepStrictEqual(entries, []);
		});

		it('should ignore omitted populated fields in a partial dynamic edit', () => {
			const oldProcedures = [
				buildOldProcedure({
					hearingTargetDate: new Date('2026-04-15T00:00:00.000Z'),
					HearingFormat: { id: 'face-to-face', displayName: 'Face to face' },
					HearingVenue: {
						line1: '10 Downing Street',
						townCity: 'London',
						postcode: 'SW1A 2AA'
					}
				})
			];
			const newProcedures = [{ id: 'proc-1', siteVisitDate: '2027-03-27' }];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures
			});

			assert.deepStrictEqual(
				entries.map((entry) => entry.metadata?.fieldName),
				['site visit date']
			);
		});

		it('should return no entries when both lists are empty', () => {
			const entries = resolveProcedureAudits(CASE_ID, USER_ID, [], userDisplayNameMap, {
				isManageListEdit: false,
				newProcedures: []
			});

			assert.strictEqual(entries.length, 0);
		});
	});

	describe('context labels', () => {
		it('should use the old procedure type and status as context in update entries', () => {
			const oldProcedures = [buildOldProcedure()];
			const newProcedures = [{ id: 'proc-1', procedureTypeId: 'inquiry', procedureStatusId: 'active' }];

			const entries = resolveProcedureAudits(CASE_ID, USER_ID, oldProcedures, userDisplayNameMap, {
				isManageListEdit: true,
				newProcedures
			});

			assert.strictEqual(entries[0].metadata?.procedureName, 'Hearing');
			assert.strictEqual(entries[0].metadata?.procedureStatus, 'Active');
		});
	});
});
