import { PROCEDURES_ID } from '@pins/peas-row-commons-database/src/seed/static-data/ids/procedures.ts';
import { JourneyResponse, Question } from '@planning-inspectorate/dynamic-forms';
import assert from 'node:assert';
import { describe, it, mock } from 'node:test';
import { buildViewCaseDetails } from './controller.ts';
import { createJourney, JOURNEY_ID } from './journey.ts';
import { VIEW_TAB_ID } from './tabs.ts';

describe('Case view tabs', () => {
	const newMockRes = () => ({
		locals: {},
		render: mock.fn(),
		status: mock.fn(() => ({ send: mock.fn() }))
	});

	const mockNext = mock.fn();

	const mockQuestions = new Proxy(
		{},
		{
			get: (_target, prop) =>
				new Question({
					title: String(prop),
					question: String(prop),
					viewFolder: 'radio',
					fieldName: String(prop),
					url: String(prop)
				})
		}
	);

	const renderTabs = async ({ tab, answers = {} }: { tab?: string; answers?: object }) => {
		const mockReq = { params: { id: 'case-1', tab }, query: {}, session: {}, baseUrl: '/case-1' };
		const response = new JourneyResponse(JOURNEY_ID, 'ref', answers as any);
		const mockRes: any = newMockRes();
		mockRes.locals = {
			journeyResponse: response,
			journey: createJourney(mockQuestions as any, response, mockReq as any)
		};

		await buildViewCaseDetails()(mockReq as any, mockRes, mockNext);

		return mockRes.render.mock.calls[0].arguments[1];
	};

	describe('default tabs', () => {
		it('should show 7 default tabs when the case has no procedures or outcome', async () => {
			const locals = await renderTabs({});

			assert.deepStrictEqual(
				locals.viewTabs.map((tab: any) => tab.id),
				[
					VIEW_TAB_ID.OVERVIEW,
					VIEW_TAB_ID.TEAM,
					VIEW_TAB_ID.TIMETABLE,
					VIEW_TAB_ID.CONTACTS,
					VIEW_TAB_ID.INVOICING,
					VIEW_TAB_ID.HISTORY,
					VIEW_TAB_ID.CASE_NOTES
				]
			);
		});
	});

	describe('extra tabs', () => {
		it('should add the Procedures tab when the case has a procedure', async () => {
			const locals = await renderTabs({
				answers: { procedureDetails: [{ id: 'proc-1', procedureType: PROCEDURES_ID.HEARING }] }
			});
			const ids = locals.viewTabs.map((tab: any) => tab.id);

			assert.ok(ids.includes(VIEW_TAB_ID.PROCEDURES), 'Procedures tab should be shown');
		});

		it('should add the Outcome tab when an outcome decision exists', async () => {
			const locals = await renderTabs({ answers: { outcomeDetails: [{ outcomeId: 'outcome-1' }] } });
			const ids = locals.viewTabs.map((tab: any) => tab.id);

			assert.ok(ids.includes(VIEW_TAB_ID.OUTCOME), 'Outcome tab should be shown');
		});

		it('should not add the Outcome tab when the outcome decision has no outcomeId', async () => {
			const locals = await renderTabs({ answers: { outcomeDetails: [{ outcomeId: '' }] } });
			const ids = locals.viewTabs.map((tab: any) => tab.id);

			assert.ok(!ids.includes(VIEW_TAB_ID.OUTCOME), 'Outcome tab should be hidden');
		});
	});

	describe('current tab', () => {
		it('should set the current tab to the requested tab when it is available', async () => {
			const locals = await renderTabs({ tab: VIEW_TAB_ID.TEAM });

			assert.strictEqual(locals.currentTab, VIEW_TAB_ID.TEAM);
		});

		it('should fall back to Overview when the requested tab is not available', async () => {
			const locals = await renderTabs({ tab: VIEW_TAB_ID.PROCEDURES });

			assert.strictEqual(locals.currentTab, VIEW_TAB_ID.OVERVIEW);
		});
	});
});
