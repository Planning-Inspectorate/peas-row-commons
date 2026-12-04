import { SITE_VISITS_ID } from '@pins/peas-row-commons-database/src/seed/static-data/ids/index.ts';
import { PROCEDURE_CONSTANTS } from '@pins/peas-row-commons-lib/constants/procedures.ts';
import assert from 'node:assert';
import { describe, it } from 'node:test';
import {
	handleProcedureDynamicSectionEdits,
	handleProcedureManageListEdits,
	normaliseManageListProcedureEdits
} from './update-procedures.ts';
import { mapProceduresToArray } from './view-model.ts';

/** Build an edit procedure object with sensible defaults, used by the manage list tests */
function buildProcedureEdit(overrides: Record<string, unknown> = {}) {
	return {
		id: 'proc-1',
		procedureTypeId: 'type-1',
		adminProcedureType: 'admin-1',
		siteVisitTypeId: 'site-1',
		inspectorId: 'inspector-1',
		procedureStatusId: 'status-1',
		...overrides
	} as any;
}

/** Build an existing procedure object with sensible defaults, used by the manage list tests */
function buildProcedure(overrides: Record<string, unknown> = {}) {
	const edit = buildProcedureEdit(overrides);
	return {
		...edit,
		Inspector: { idpUserId: edit.inspectorId }
	} as any;
}

describe('update-procedures', () => {
	describe('normaliseManageListProcedureEdits', () => {
		it('should clear a retained inspector for a case-officer admin procedure without mutating the answer', () => {
			const procedures = [
				{ id: 'proc-1', procedureTypeId: 'admin-in-house', adminProcedureType: 'case-officer', inspectorId: 'entra-1' }
			];
			assert.deepStrictEqual(normaliseManageListProcedureEdits(procedures), [{ ...procedures[0], inspectorId: null }]);
			assert.strictEqual(procedures[0].inspectorId, 'entra-1', 'original answer should not be mutated');
		});

		it('should preserve inspectors for inspector-led admin and non-admin procedures', () => {
			for (const procedure of [
				{ id: 'proc-1', procedureTypeId: 'admin-in-house', adminProcedureType: 'inspector', inspectorId: 'entra-1' },
				{ id: 'proc-1', procedureTypeId: 'hearing', inspectorId: 'entra-1' }
			]) {
				const [result] = normaliseManageListProcedureEdits([procedure]);
				assert.strictEqual(result.inspectorId, 'entra-1');
				assert.strictEqual(
					result.adminProcedureType,
					procedure.procedureTypeId === 'admin-in-house' ? 'inspector' : null
				);
			}
		});

		it('should explicitly clear admin procedure types on non-admin procedures without mutating the answer', () => {
			for (const procedureTypeId of ['hearing', 'inquiry', 'written-reps', 'site-visit']) {
				for (const adminAnswer of [
					{ adminProcedureType: 'case-officer' },
					{ adminProcedureType: 'inspector' },
					{ adminProcedureType: undefined },
					{ adminProcedureType: null },
					{}
				]) {
					const procedure = { id: 'proc-1', procedureTypeId, ...adminAnswer, inspectorId: 'entra-1' };
					const original = { ...procedure };
					const [result] = normaliseManageListProcedureEdits([procedure]);
					assert.deepStrictEqual(result, { ...procedure, adminProcedureType: null });
					assert.deepStrictEqual(procedure, original, 'original answer should not be mutated');
				}
			}
		});

		it('should accept not-allocated', () => {
			const procedures = [{ id: 'proc-1', inspectorId: PROCEDURE_CONSTANTS.NOT_ALLOCATED }];
			assert.strictEqual(
				normaliseManageListProcedureEdits(procedures)[0].inspectorId,
				PROCEDURE_CONSTANTS.NOT_ALLOCATED
			);
		});

		it('should normalise empty inspectors for case-officer admin procedures without mutating answers', () => {
			for (const inspector of [
				{},
				{ inspectorId: undefined },
				{ inspectorId: null },
				{ inspectorId: '' },
				{ inspectorId: PROCEDURE_CONSTANTS.NOT_ALLOCATED }
			]) {
				const procedure = {
					id: 'proc-1',
					procedureTypeId: 'admin-in-house',
					adminProcedureType: 'case-officer',
					...inspector
				};
				const original = { ...procedure };
				assert.deepStrictEqual(normaliseManageListProcedureEdits([procedure]), [{ ...procedure, inspectorId: null }]);
				assert.deepStrictEqual(procedure, original);
			}
		});

		it('should require an inspector for other procedure types and admin subtypes', () => {
			for (const procedure of [
				{ id: 'proc-1', procedureTypeId: 'admin-in-house', adminProcedureType: 'inspector' },
				{ id: 'proc-1', procedureTypeId: 'admin-in-house' },
				{ id: 'proc-1', procedureTypeId: 'hearing', adminProcedureType: 'case-officer' }
			]) {
				assert.throws(() => normaliseManageListProcedureEdits([procedure]), /must include an inspectorId/);
			}
		});

		it('should reject missing or invalid inspectors', () => {
			for (const procedure of [
				{ id: 'proc-1' },
				{ id: 'proc-1', inspectorId: undefined },
				{ id: 'proc-1', inspectorId: null },
				{ id: 'proc-1', inspectorId: '' },
				{ id: 'proc-1', inspectorId: 123 }
			]) {
				assert.throws(() => normaliseManageListProcedureEdits([procedure]), /must include an inspectorId/);
			}
		});

		it('should reject malformed procedure inputs', () => {
			assert.throws(() => normaliseManageListProcedureEdits({}), /must be an array/);
			for (const procedure of [null, 'proc-1', {}, { id: 123 }, { id: '' }]) {
				assert.throws(() => normaliseManageListProcedureEdits([procedure]), /must include a procedure id/);
			}
		});
	});

	describe('handleProcedureManageListEdits', () => {
		for (const inspectorId of [null, '', PROCEDURE_CONSTANTS.NOT_ALLOCATED]) {
			it(`should omit an empty inspector on creation (${String(inspectorId)})`, () => {
				const query = handleProcedureManageListEdits([buildProcedureEdit({ inspectorId })], []);
				assert.strictEqual((query.create as any[])[0].Inspector, undefined);
			});

			it(`should disconnect an existing inspector when cleared (${String(inspectorId)})`, () => {
				const query = handleProcedureManageListEdits([buildProcedureEdit({ inspectorId })], [buildProcedure()]);
				assert.deepStrictEqual(query.update, [
					{
						where: { id: 'proc-1' },
						data: { Inspector: { disconnect: true } }
					}
				]);
			});

			it(`should not update an already empty inspector (${String(inspectorId)})`, () => {
				const query = handleProcedureManageListEdits(
					[buildProcedureEdit({ inspectorId })],
					[{ ...buildProcedure(), Inspector: null }]
				);
				assert.deepStrictEqual(query, {});
			});

			it(`should disconnect an existing inspector without an Entra ID when cleared (${String(inspectorId)})`, () => {
				const query = handleProcedureManageListEdits(
					[buildProcedureEdit({ inspectorId })],
					[{ ...buildProcedure(), Inspector: { idpUserId: null } }]
				);
				assert.deepStrictEqual(query, {
					update: [{ where: { id: 'proc-1' }, data: { Inspector: { disconnect: true } } }]
				});
			});
		}

		it('should clear a migrated inspector submitted as not allocated when a different procedure is edited', () => {
			const existing = [
				{
					...buildProcedure({ procedureTypeId: 'hearing', adminProcedureType: undefined }),
					Inspector: { idpUserId: null, legacyId: 'legacy-inspector' }
				},
				buildProcedure({ id: 'proc-2', procedureTypeId: 'hearing', adminProcedureType: undefined })
			];
			const mapped = mapProceduresToArray(existing);
			assert.ok(mapped);
			assert.strictEqual(mapped[0].inspectorId, PROCEDURE_CONSTANTS.NOT_ALLOCATED);
			mapped[1].procedureStatusId = 'status-2';

			const query = handleProcedureManageListEdits(normaliseManageListProcedureEdits(mapped), existing);
			assert.deepStrictEqual(query, {
				update: [
					{ where: { id: 'proc-1' }, data: { Inspector: { disconnect: true } } },
					{ where: { id: 'proc-2' }, data: { ProcedureStatus: { connect: { id: 'status-2' } } } }
				]
			});
		});

		it('should clear a migrated inspector submitted as not allocated when another field on that procedure changes', () => {
			const query = handleProcedureManageListEdits(
				[buildProcedureEdit({ inspectorId: PROCEDURE_CONSTANTS.NOT_ALLOCATED, procedureStatusId: 'status-2' })],
				[{ ...buildProcedure(), Inspector: { idpUserId: null, legacyId: 'legacy-inspector' } }]
			);
			assert.deepStrictEqual(query, {
				update: [
					{
						where: { id: 'proc-1' },
						data: { ProcedureStatus: { connect: { id: 'status-2' } }, Inspector: { disconnect: true } }
					}
				]
			});
		});

		for (const procedure of [
			{ procedureTypeId: 'admin-in-house', adminProcedureType: 'inspector' },
			{ procedureTypeId: 'hearing', adminProcedureType: undefined }
		]) {
			it(`should clear a migrated inspector when switching ${procedure.procedureTypeId} to a case-officer procedure`, () => {
				const edits = normaliseManageListProcedureEdits([
					buildProcedureEdit({
						procedureTypeId: 'admin-in-house',
						adminProcedureType: 'case-officer',
						inspectorId: PROCEDURE_CONSTANTS.NOT_ALLOCATED
					})
				]);
				const query = handleProcedureManageListEdits(edits, [
					{ ...buildProcedure(procedure), Inspector: { idpUserId: null } }
				]);
				assert.ok(Array.isArray(query.update));
				assert.deepStrictEqual(query.update[0].data.Inspector, { disconnect: true });
			});
		}

		it('should clear a migrated inspector on an unchanged case-officer procedure', () => {
			const procedure = {
				procedureTypeId: 'admin-in-house',
				adminProcedureType: 'case-officer',
				inspectorId: PROCEDURE_CONSTANTS.NOT_ALLOCATED
			};
			const query = handleProcedureManageListEdits(normaliseManageListProcedureEdits([buildProcedureEdit(procedure)]), [
				{ ...buildProcedure(procedure), Inspector: { idpUserId: null } }
			]);
			assert.deepStrictEqual(query, {
				update: [{ where: { id: 'proc-1' }, data: { Inspector: { disconnect: true } } }]
			});
		});

		it('should replace an existing inspector without an Entra ID when a new inspector is chosen', () => {
			const query = handleProcedureManageListEdits(
				[buildProcedureEdit({ inspectorId: 'inspector-2' })],
				[{ ...buildProcedure(), Inspector: { idpUserId: null } }]
			);
			assert.deepStrictEqual(query.update, [
				{
					where: { id: 'proc-1' },
					data: {
						Inspector: {
							connectOrCreate: { where: { idpUserId: 'inspector-2' }, create: { idpUserId: 'inspector-2' } }
						}
					}
				}
			]);
		});

		it('should connect a different inspector when changed', () => {
			const query = handleProcedureManageListEdits(
				[buildProcedureEdit({ inspectorId: 'inspector-2' })],
				[buildProcedure()]
			);
			assert.deepStrictEqual(query.update, [
				{
					where: { id: 'proc-1' },
					data: {
						Inspector: {
							connectOrCreate: { where: { idpUserId: 'inspector-2' }, create: { idpUserId: 'inspector-2' } }
						}
					}
				}
			]);
		});

		it('should reject an undefined inspector instead of treating it as cleared', () => {
			assert.throws(
				() =>
					handleProcedureManageListEdits(
						[buildProcedureEdit({ inspectorId: undefined })],
						[{ ...buildProcedure(), Inspector: null }]
					),
				/inspectorId must be a string or null/
			);
		});

		it('should return an empty query when there are no changes', () => {
			const existing = [buildProcedure()];
			const edits = [buildProcedureEdit()];

			const query = handleProcedureManageListEdits(edits, existing);

			assert.deepStrictEqual(query, {});
		});

		it('should not update database-null optional relations omitted by the view model', () => {
			const existing = [
				buildProcedure({ procedureTypeId: 'hearing', adminProcedureType: null, siteVisitTypeId: null })
			];
			const mapped = mapProceduresToArray(existing);
			assert.ok(mapped);
			assert.ok(!('adminProcedureType' in mapped[0]));
			assert.ok(!('siteVisitTypeId' in mapped[0]));

			const query = handleProcedureManageListEdits(normaliseManageListProcedureEdits(mapped), existing);

			assert.deepStrictEqual(query, {});
		});

		it('should only update the changed status when database-null optional relations are omitted', () => {
			const existing = [
				buildProcedure({ procedureTypeId: 'hearing', adminProcedureType: null, siteVisitTypeId: null })
			];
			const mapped = mapProceduresToArray(existing);
			assert.ok(mapped);
			mapped[0].procedureStatusId = 'status-2';

			const query = handleProcedureManageListEdits(normaliseManageListProcedureEdits(mapped), existing);

			assert.deepStrictEqual(query, {
				update: [{ where: { id: 'proc-1' }, data: { ProcedureStatus: { connect: { id: 'status-2' } } } }]
			});
		});

		for (const { key, relation } of [
			{ key: 'adminProcedureType', relation: 'AdminProcedureType' },
			{ key: 'siteVisitTypeId', relation: 'SiteVisitType' }
		]) {
			it(`should disconnect a populated ${key} when cleared`, () => {
				const query = handleProcedureManageListEdits([buildProcedureEdit({ [key]: undefined })], [buildProcedure()]);

				assert.deepStrictEqual(query, {
					update: [{ where: { id: 'proc-1' }, data: { [relation]: { disconnect: true } } }]
				});
			});
		}

		it('should disconnect a retained admin type when a non-admin edit is normalised to null', () => {
			const existing = [buildProcedure({ procedureTypeId: 'admin-in-house', adminProcedureType: 'inspector' })];
			const edits = normaliseManageListProcedureEdits([
				buildProcedureEdit({ procedureTypeId: 'hearing', adminProcedureType: 'inspector' })
			]);

			assert.deepStrictEqual(handleProcedureManageListEdits(edits, existing), {
				update: [
					{
						where: { id: 'proc-1' },
						data: {
							ProcedureType: { connect: { id: 'hearing' } },
							AdminProcedureType: { disconnect: true }
						}
					}
				]
			});
		});

		it('should create procedures which are not in the existing set', () => {
			const existing = [buildProcedure({ id: 'proc-1' })];
			const edits = [buildProcedureEdit({ id: 'proc-1' }), buildProcedureEdit({ id: 'proc-2' })];

			const query = handleProcedureManageListEdits(edits, existing);

			assert.deepStrictEqual(query.create, [
				{
					id: 'proc-2',
					ProcedureType: { connect: { id: 'type-1' } },
					AdminProcedureType: { connect: { id: 'admin-1' } },
					SiteVisitType: { connect: { id: 'site-1' } },
					Inspector: { connectOrCreate: { where: { idpUserId: 'inspector-1' }, create: { idpUserId: 'inspector-1' } } },
					ProcedureStatus: { connect: { id: 'status-1' } }
				}
			]);
			assert.strictEqual(query.update, undefined);
			assert.strictEqual(query.delete, undefined);
		});

		it('should update only the fields which have changed', () => {
			const existing = [buildProcedure({ id: 'proc-1', procedureTypeId: 'type-1', siteVisitTypeId: 'site-1' })];
			const edits = [buildProcedureEdit({ id: 'proc-1', procedureTypeId: 'type-2', siteVisitTypeId: 'site-1' })];

			const query = handleProcedureManageListEdits(edits, existing);

			assert.deepStrictEqual(query.update, [
				{
					where: { id: 'proc-1' },
					data: { ProcedureType: { connect: { id: 'type-2' } } }
				}
			]);
			assert.strictEqual(query.create, undefined);
			assert.strictEqual(query.delete, undefined);
		});

		it('should update the site visit type for an existing procedure', () => {
			const existing = [buildProcedure({ siteVisitTypeId: SITE_VISITS_ID.ARSV })];
			const edits = [buildProcedureEdit({ siteVisitTypeId: SITE_VISITS_ID.ASV })];

			assert.deepStrictEqual(handleProcedureManageListEdits(edits, existing), {
				update: [{ where: { id: 'proc-1' }, data: { SiteVisitType: { connect: { id: SITE_VISITS_ID.ASV } } } }]
			});
		});

		it('should delete procedures which are no longer in the new set', () => {
			const existing = [buildProcedure({ id: 'proc-1' }), buildProcedure({ id: 'proc-2' })];
			const edits = [buildProcedureEdit({ id: 'proc-1' })];

			const query = handleProcedureManageListEdits(edits, existing);

			assert.deepStrictEqual(query.delete, [{ id: 'proc-2' }]);
			assert.strictEqual(query.create, undefined);
			assert.strictEqual(query.update, undefined);
		});

		it('should handle create, update and delete together', () => {
			const existing = [
				buildProcedure({ id: 'proc-keep' }),
				buildProcedure({ id: 'proc-edit', procedureStatusId: 'status-1' }),
				buildProcedure({ id: 'proc-remove' })
			];
			const edits = [
				buildProcedureEdit({ id: 'proc-keep' }),
				buildProcedureEdit({ id: 'proc-edit', procedureStatusId: 'status-2' }),
				buildProcedureEdit({ id: 'proc-add' })
			];

			const query = handleProcedureManageListEdits(edits, existing);

			assert.strictEqual((query.create as any[]).length, 1);
			assert.strictEqual((query.create as any[])[0].id, 'proc-add');
			assert.deepStrictEqual(query.update, [
				{
					where: { id: 'proc-edit' },
					data: { ProcedureStatus: { connect: { id: 'status-2' } } }
				}
			]);
			assert.deepStrictEqual(query.delete, [{ id: 'proc-remove' }]);
		});
	});

	describe('handleProcedureDynamicSectionEdits', () => {
		it('should always include the where clause with the procedure id', () => {
			const updates = handleProcedureDynamicSectionEdits([{ id: 'proc-1' }]);

			assert.strictEqual(updates.length, 1);
			assert.deepStrictEqual(updates[0].where, { id: 'proc-1' });
			assert.deepStrictEqual(updates[0].data, {});
		});

		it('should connect relation fields which are present', () => {
			const updates = handleProcedureDynamicSectionEdits([
				{ id: 'proc-1', procedureTypeId: 'type-1', procedureStatusId: 'status-1' }
			]);

			assert.deepStrictEqual(updates[0].data.ProcedureType, { connect: { id: 'type-1' } });
			assert.deepStrictEqual(updates[0].data.ProcedureStatus, { connect: { id: 'status-1' } });
		});

		for (const { key, relation } of [
			{ key: 'adminProcedureType', relation: 'AdminProcedureType' },
			{ key: 'hearingFormatId', relation: 'HearingFormat' },
			{ key: 'inquiryFormatId', relation: 'InquiryFormat' },
			{ key: 'conferenceFormatId', relation: 'ConferenceFormat' },
			{ key: 'preInquiryMeetingFormatId', relation: 'PreInquiryMeetingFormat' },
			{ key: 'inquiryOrConferenceId', relation: 'InquiryOrConference' }
		] as const) {
			it(`should connect or disconnect ${key}`, () => {
				const connected = handleProcedureDynamicSectionEdits([{ id: 'proc-1', [key]: 'selected' }]);
				const disconnected = handleProcedureDynamicSectionEdits([{ id: 'proc-1', [key]: null }]);

				assert.deepStrictEqual(connected[0].data[relation], { connect: { id: 'selected' } });
				assert.deepStrictEqual(disconnected[0].data[relation], { disconnect: true });
			});
		}

		it('should connect the site visit type for the edited procedure', () => {
			const updates = handleProcedureDynamicSectionEdits([{ id: 'proc-1', siteVisitTypeId: SITE_VISITS_ID.USV }]);

			assert.deepStrictEqual(updates, [
				{ where: { id: 'proc-1' }, data: { SiteVisitType: { connect: { id: SITE_VISITS_ID.USV } } } }
			]);
		});

		it('should leave the site visit type, admin type and inspector unchanged when omitted', () => {
			const updates = handleProcedureDynamicSectionEdits([{ id: 'proc-1', hearingPreparationTimeDays: '2' }]);

			assert.strictEqual(updates[0].data.SiteVisitType, undefined);
			assert.strictEqual(updates[0].data.AdminProcedureType, undefined);
			assert.strictEqual(updates[0].data.Inspector, undefined);
		});

		it('should reject an explicitly undefined inspector in a dynamic edit', () => {
			assert.throws(
				() => handleProcedureDynamicSectionEdits([{ id: 'proc-1', inspectorId: undefined }]),
				/inspectorId must be a string or null/
			);
		});

		it('should map valid date fields to a Date and invalid/empty to null', () => {
			const updates = handleProcedureDynamicSectionEdits([
				{ id: 'proc-1', siteVisitDate: '2026-01-15T00:00:00Z', hearingTargetDate: '' }
			]);

			assert.deepStrictEqual(updates[0].data.siteVisitDate, new Date('2026-01-15T00:00:00Z'));
			assert.strictEqual(updates[0].data.hearingTargetDate, null);
		});

		it('should map hearing, inquiry, admin, conference and written representations dates', () => {
			for (const field of [
				'hearingTargetDate',
				'confirmedHearingDate',
				'hearingClosedDate',
				'inquiryTargetDate',
				'confirmedInquiryDate',
				'inHouseDate',
				'conferenceDate',
				'conferenceNoteSentDate',
				'preInquiryMeetingDate',
				'preInquiryNoteSentDate',
				'offerForWrittenRepresentationsDate'
			] as const) {
				const updates = handleProcedureDynamicSectionEdits([{ id: 'proc-1', [field]: '2025-03-15' }]);
				assert.deepStrictEqual(updates[0].data[field], new Date('2025-03-15'), field);
			}
		});

		it('should map decimal fields, coercing empty strings to null', () => {
			const updates = handleProcedureDynamicSectionEdits([
				{ id: 'proc-1', hearingPreparationTimeDays: '2', hearingTravelTimeDays: '', hearingSittingTimeDays: '' }
			]);

			assert.strictEqual(updates[0].data.hearingPreparationTimeDays, '2');
			assert.strictEqual(updates[0].data.hearingTravelTimeDays, null);
			assert.strictEqual(updates[0].data.hearingSittingTimeDays, null);
		});

		it('should connectOrCreate an inspector when allocated', () => {
			const updates = handleProcedureDynamicSectionEdits([{ id: 'proc-1', inspectorId: 'inspector-1' }]);

			assert.deepStrictEqual(updates[0].data.Inspector, {
				connectOrCreate: {
					where: { idpUserId: 'inspector-1' },
					create: { idpUserId: 'inspector-1' }
				}
			});
		});

		it('should disconnect inspector when not allocated', () => {
			const updates = handleProcedureDynamicSectionEdits([
				{ id: 'proc-1', inspectorId: PROCEDURE_CONSTANTS.NOT_ALLOCATED }
			]);

			assert.deepStrictEqual(updates[0].data.Inspector, { disconnect: true });
		});

		it('should upsert a venue address with a where clause when the address has an id', () => {
			const updates = handleProcedureDynamicSectionEdits([
				{
					id: 'proc-1',
					hearingVenue: {
						id: 'address-1',
						addressLine1: '1 Test Street',
						townCity: 'Testville',
						postcode: 'AB1 2CD'
					}
				}
			]);

			assert.deepStrictEqual(updates[0].data.HearingVenue, {
				upsert: {
					where: { id: 'address-1' },
					create: {
						line1: '1 Test Street',
						line2: '',
						townCity: 'Testville',
						county: '',
						postcode: 'AB1 2CD'
					},
					update: {
						line1: '1 Test Street',
						line2: '',
						townCity: 'Testville',
						county: '',
						postcode: 'AB1 2CD'
					}
				}
			});
		});

		for (const { field, relation } of [
			{ field: 'hearingVenue', relation: 'HearingVenue' },
			{ field: 'inquiryVenue', relation: 'InquiryVenue' },
			{ field: 'conferenceVenue', relation: 'ConferenceVenue' }
		] as const) {
			it(`should map ${field} without a where clause when the address has no id`, () => {
				const updates = handleProcedureDynamicSectionEdits([
					{
						id: 'proc-1',
						[field]: {
							addressLine1: '1 Test Street',
							addressLine2: 'Floor 2',
							townCity: 'Testville',
							county: 'Avon',
							postcode: 'AB1 2CD'
						}
					}
				]);
				const address = {
					line1: '1 Test Street',
					line2: 'Floor 2',
					townCity: 'Testville',
					county: 'Avon',
					postcode: 'AB1 2CD'
				};

				assert.deepStrictEqual(updates[0].data[relation], {
					upsert: { where: undefined, create: address, update: address }
				});
			});
		}

		it('should upsert a venue address with only an address line', () => {
			const updates = handleProcedureDynamicSectionEdits([
				{ id: 'proc-1', inquiryVenue: { addressLine1: '2 Test Street' } }
			]);
			const address = { line1: '2 Test Street', line2: '', townCity: '', county: '', postcode: '' };

			assert.deepStrictEqual(updates[0].data.InquiryVenue, {
				upsert: { where: undefined, create: address, update: address }
			});
		});

		it('should handle multiple procedures', () => {
			const updates = handleProcedureDynamicSectionEdits([
				{ id: 'proc-1', procedureTypeId: 'type-1' },
				{ id: 'proc-2', conferenceDate: '2026-02-01' }
			]);

			assert.strictEqual(updates.length, 2);
			assert.deepStrictEqual(updates[0].where, { id: 'proc-1' });
			assert.deepStrictEqual(updates[1].where, { id: 'proc-2' });
			assert.deepStrictEqual(updates[1].data.conferenceDate, new Date('2026-02-01'));
		});
	});
});
