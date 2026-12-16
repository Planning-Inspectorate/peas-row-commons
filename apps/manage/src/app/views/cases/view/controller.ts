import type { ManageService } from '#service';
import { buildUserDisplayNameMap, getEntraGroupMembers } from '#util/entra-groups.ts';
import type { Prisma } from '@pins/peas-row-commons-database/src/client/client.ts';
import { getOptionalStringParams, getStringParam } from '@pins/peas-row-commons-lib/util/params.ts';
import { escapeHtml } from '@pins/peas-row-commons-lib/util/strings.ts';
import { isDefined } from '@pins/peas-row-commons-lib/util/type-predicate.ts';
import { notFoundHandler } from '@planning-inspectorate/core/middleware';
import type { AsyncRequestHandler, AsyncRequestHandlerWithLocals } from '@planning-inspectorate/core/util';
import { clearSessionData, readSessionData } from '@planning-inspectorate/core/util';
import type { Journey, Section } from '@planning-inspectorate/dynamic-forms';
import { clearDataFromSession, JourneyResponse, list } from '@planning-inspectorate/dynamic-forms';
import type { Request, Response } from 'express';
import type { AuditService } from '../../../audit/index.ts';
import { hasAnyContacts } from '../contacts-download/index.ts';
import { createJourney, JOURNEY_ID } from './journey.ts';
import { getQuestions } from './questions.ts';
import { VIEW_TAB_ID, VIEW_TABS } from './tabs.ts';
import { caseToViewModel } from './view-model.ts';

const caseToViewInclude = {
	SiteAddresses: {
		include: { Address: true },
		orderBy: { answerIndex: 'asc' }
	},
	SubType: true,
	Type: true,
	Dates: true,
	Costs: true,
	Abeyance: true,
	Notes: {
		where: { deletedAt: null },
		take: 4,
		orderBy: { createdAt: 'desc' },
		include: {
			Author: true,
			NoteType: true
		}
	},
	Authority: true,
	Outcome: {
		include: {
			CaseDecisions: {
				orderBy: { createdDate: 'asc' },
				include: {
					DecisionMaker: true,
					DecisionMakerType: true,
					DecisionType: true
				}
			}
		}
	},
	Procedures: {
		orderBy: { createdDate: 'asc' },
		include: {
			HearingVenue: true,
			InquiryVenue: true,
			ConferenceVenue: true,
			Inspector: true
		}
	},
	Inspectors: {
		include: {
			Inspector: true
		}
	},
	Contacts: {
		include: {
			Address: true
		}
	},
	RelatedCases: true,
	ChildRelationships: {
		include: {
			ChildCase: {
				select: { id: true, reference: true }
			}
		}
	},
	ParentRelationship: {
		include: {
			ParentCase: {
				select: {
					id: true,
					reference: true,
					// We also want to display siblings.
					ChildRelationships: {
						include: {
							ChildCase: {
								select: { id: true, reference: true }
							}
						}
					}
				}
			}
		}
	},
	CaseOfficer: true,
	_count: {
		select: {
			Notes: { where: { deletedAt: null } }
		}
	}
} satisfies Prisma.CaseInclude;

type CaseToView = Prisma.CaseGetPayload<{ include: typeof caseToViewInclude }>;
type ViewModel = ReturnType<typeof caseToViewModel> & {
	_count?: { Notes: number };
};
type ViewCaseHandler = AsyncRequestHandlerWithLocals<{
	backLinkUrl: string;
	journey: Journey;
	// ViewModel loses type information as caseToViewModel uses Record<string, any>
	journeyResponse: JourneyResponse<ViewModel & Record<string, unknown>>;
	lastModified?: Awaited<ReturnType<AuditService['getLastModifiedInfo']>>;
}>;

export function buildViewCaseDetails(): ViewCaseHandler {
	return async (req, res) => {
		const reference = res.locals?.journeyResponse?.answers?.reference;
		const caseName = res.locals?.journeyResponse?.answers?.name;
		const caseNotes = res.locals?.journeyResponse?.answers?.caseNotes;
		const allCaseNotesCount = res.locals?.journeyResponse?.answers?._count?.Notes || 0;
		const procedureSectionIndexes = res.locals.journey.sections
			.map((section, index) => (/^procedure-\d+$/.test(section.segment) ? index : -1))
			.filter((index) => index !== -1);

		const id = getStringParam(req.params, 'id');

		const requestedTab = req.params.tab;
		const hasProcedures = procedureSectionIndexes.length > 0;
		const hasOutcome = (res.locals?.journeyResponse?.answers?.outcomeDetails ?? []).some(
			(decision) => decision.outcomeId
		);
		const viewTabs = VIEW_TABS.filter(
			(tab) => (!tab.requiresProcedures || hasProcedures) && (!tab.requiresOutcome || hasOutcome)
		);
		const currentTab = viewTabs.some((tab) => tab.id === requestedTab) ? requestedTab : VIEW_TAB_ID.OVERVIEW;
		const outcomeStart = res.locals.journey.sections.findIndex((section) => section.segment === 'outcome');
		const outcomeEnd = res.locals.journey.sections.findIndex(
			(section) => section.segment === 'additional-resource-locations'
		);
		const outcomeSectionIndexes = res.locals.journey.sections
			.map((_, index) => index)
			.filter((index) => hasOutcome && index >= outcomeStart && index < outcomeEnd);
		const firstVisit = req?.query?.firstVisit;

		const caseUpdated = readSessionData(req, id, 'updated', { section: '', message: '' });

		clearAllSessionData(req, res, id);

		const baseUrl = req.baseUrl;

		const lastModifiedDate = res.locals.lastModified?.updatedDate;

		const matchedSection =
			typeof caseUpdated === 'object' && caseUpdated.section
				? res.locals.journey.sections.find((section: Section) => section.segment === caseUpdated.section)
				: undefined;

		const sectionName = matchedSection?.name || '';
		const customMessage = typeof caseUpdated === 'object' ? caseUpdated.message : '';
		const hasUpdate = !!sectionName || !!customMessage;
		const sectionTabUrl = matchedSection
			? `${baseUrl}/${getSectionTabId(matchedSection, res.locals.journey.sections.indexOf(matchedSection), procedureSectionIndexes, outcomeSectionIndexes)}`
			: undefined;

		const hasContacts = hasAnyContacts(res.locals?.journeyResponse?.answers ?? {});

		await list(req, res, '', {
			caseId: id,
			reference,
			notes: caseNotes || [],
			allCaseNotesCount,
			caseName,
			currentTab,
			viewTabs,
			procedureSectionIndexes,
			outcomeSectionIndexes,
			baseUrl,
			backLinkUrl: res.locals.backLinkUrl || '/cases',
			backLinkText: 'Back to all cases',
			caseUpdatedParams: {
				updated: hasUpdate,
				html: hasUpdate ? buildSuccessHtml(sectionName, customMessage, sectionTabUrl) : ''
			},
			hasContacts,
			lastModifiedDate,
			lastModifiedBy: res.locals.lastModified?.by || null,
			closedDate: res.locals.lastModified?.closedDate || null,
			// If this is the first time visiting the case after creation, we auto expand the section list
			expandSectionList: firstVisit === 'true'
		});
	};
}

export function buildGetJourneyMiddleware(service: ManageService): AsyncRequestHandler {
	const { db, logger, getEntraClient } = service;
	const groupIds = service.entraGroupIds;

	return async (req, res, next) => {
		const id = getStringParam(req.params, 'id');
		const { section, manageListQuestion } = getOptionalStringParams(req.params, ['section', 'manageListQuestion']);

		logger.info({ id }, 'view case');

		const caseToView = await db.case.findUnique({
			where: { id },
			include: caseToViewInclude
		});

		if (caseToView === null) {
			return notFoundHandler(req, res);
		}

		const groupMembers = await getEntraGroupMembers({
			logger,
			initClient: getEntraClient,
			session: req.session,
			groupIds
		});

		const userIds = getCaseUsers(caseToView);

		const userMap = await buildUserDisplayNameMap(groupMembers, userIds, {
			logger,
			initClient: getEntraClient,
			session: req.session
		});

		const lastModified = await service.audit.getLastModifiedInfo(id, userMap);

		const answers = caseToViewModel(caseToView, userMap, logger);

		const removedIds = (req.session.removedListItems || []) as string[];

		const finalAnswers = combineSessionAndDbData(res, answers, removedIds);

		const otherCases = await db.case.findMany({
			where: { id: { not: id } },
			select: {
				id: true,
				reference: true,
				ParentRelationship: { select: { parentCaseId: true } },
				_count: { select: { ChildRelationships: true } }
			},
			orderBy: { reference: 'asc' }
		});

		const questions = getQuestions(groupMembers, answers, userMap, otherCases);

		// put these on locals for the list controller
		res.locals.originalAnswers = { ...answers };
		res.locals.journeyResponse = new JourneyResponse(JOURNEY_ID, 'ref', finalAnswers);
		res.locals.journey = createJourney(questions, res.locals.journeyResponse as JourneyResponse, req, {
			inspectorGroupMembers: groupMembers.inspectors,
			selected: answers.inspectorDetails,
			userDisplayNames: userMap
		});

		// Set backlink to case details page when on a normal question only
		// (not a manage list)
		if (section && !manageListQuestion) {
			res.locals.backLinkUrl = req.baseUrl;
		}

		res.locals.lastModified = lastModified;

		if (next) next();
	};
}

/**
 * Combines session data with Db data.
 * Merges arrays by matching IDs to prevent duplication of updated items.
 *
 * Should only combine if we are dealing with arrays on both ends (i.e. a ManageList),
 * normal data fields should behave as expected and just return the answers from the DB.
 *
 * Example:
 *
 * - You have added 3 inspectors
 * - You want to change inspector 2's name
 * - Previously: doing so will show UI with the original 3 (as it is pulling the data from DB)
 * - Now: it will correctly show 3 inspectors with 2's name changed
 */
export function combineSessionAndDbData(res: Response, answers: Record<string, unknown>, removedIds: string[] = []) {
	const finalAnswers = { ...answers };

	const sessionAnswers = res.locals.journeyResponse?.answers || {};

	Object.keys(answers).forEach((key) => {
		const dbValue = answers[key];
		const sessionValue = sessionAnswers[key];

		if (Array.isArray(dbValue)) {
			finalAnswers[key] = mergeArraysById(dbValue, sessionValue || [], 'id', removedIds);
		} else {
			finalAnswers[key] = sessionValue !== undefined ? sessionValue : dbValue;
		}
	});

	Object.keys(sessionAnswers).forEach((key) => {
		if (!(key in answers)) {
			finalAnswers[key] = sessionAnswers[key];
		}
	});
	return finalAnswers;
}

/**
 * Helper to merge two arrays
 *
 * If a session item has an ID that matches a DB item, it is merged with it to overwrite the different keys.
 *
 * If no match is found, it is appended as a new item.
 *
 * This is needed to avoid edited data being treated as a new piece of data.
 *
 * Without this, the example from combineSessionAndDbData would show 4 inspectors (3 DB inspectors + 1 session inspector),
 * where the session inspector should have replaced one of the 3 inspectors from DB.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO HRP-706 implement answer model
export function mergeArraysById(dbArray: any[], sessionArray: any[], idKey = 'id', removedIds: string[] = []) {
	const merged = dbArray.filter((dbItem) => !removedIds.includes(dbItem[idKey]));

	sessionArray.forEach((sessionItem) => {
		const existingIndex = merged.findIndex(
			(dbItem) => dbItem[idKey] && sessionItem[idKey] && dbItem[idKey] === sessionItem[idKey]
		);

		if (existingIndex !== -1) {
			// If not found (-1) spread the two items together such that the new session data overwrites the key
			merged[existingIndex] = { ...merged[existingIndex], ...sessionItem };
		} else {
			merged.push(sessionItem);
		}
	});

	return merged;
}

/**
 * Clears the session data for the Journey as well
 * as for any specifically added session data like
 * error flags.
 */
function clearAllSessionData(req: Request, res: Response, id: string) {
	// We clear the journey session to avoid ghost data from partially saved answers
	clearDataFromSession({ req, journeyId: JOURNEY_ID });

	// Clear updated flag if present so that we only see it once.
	clearSessionData(req, id, 'updated');

	const errors = readSessionData(req, id, 'updateErrors', [], 'cases');
	if (!(typeof errors === 'boolean') && errors.length > 0) {
		res.locals.errorSummary = errors;
	}
	clearSessionData(req, id, 'updateErrors', 'cases');
}

/**
 * Builds a success banner
 *
 * Takes an optional section name and builds the HTML around it so we can anchor to
 * the correct section after successful update if defined.
 *
 * Replaces spaces with hyphens for consistency in URL
 */
export function buildSuccessHtml(section?: string | undefined, customMessage?: string, tabUrl = '') {
	const message = escapeHtml(customMessage || 'Case has been updated.');

	if (!section) {
		return `
		<p class="govuk-notification-banner__heading">
			${message}
    </p>
	`;
	}
	const safeAnchorId = section.toLowerCase().replace(/\s+/g, '-');

	return `
		<p class="govuk-notification-banner__heading">
			${message}
						<a class="govuk-notification-banner__link" href="${tabUrl}#${safeAnchorId}">Return to section</a>
    </p>
	`;
}

function getCaseUsers(caseToView: CaseToView): string[] {
	const userIds = [
		caseToView.CaseOfficer?.idpUserId,
		...(caseToView.Procedures ?? []).map((procedure) => procedure.Inspector?.idpUserId),
		...(caseToView.Outcome?.CaseDecisions ?? []).map((decision) => decision.DecisionMaker?.idpUserId),
		...(caseToView.Notes ?? []).map((note) => note.Author?.idpUserId)
	];

	return [...new Set(userIds.filter(isDefined))];
}

function getSectionTabId(
	section: Section,
	sectionIndex: number,
	procedureSectionIndexes: number[],
	outcomeSectionIndexes: number[]
): string {
	if (procedureSectionIndexes.includes(sectionIndex)) return VIEW_TAB_ID.PROCEDURES;
	if (outcomeSectionIndexes.includes(sectionIndex)) return VIEW_TAB_ID.OUTCOME;

	const tabIdByHeading: Record<string, string> = {
		Team: VIEW_TAB_ID.TEAM,
		Timetable: VIEW_TAB_ID.TIMETABLE,
		'Key contacts': VIEW_TAB_ID.CONTACTS,
		Invoicing: VIEW_TAB_ID.INVOICING
	};
	return tabIdByHeading[section.name] ?? VIEW_TAB_ID.OVERVIEW;
}
