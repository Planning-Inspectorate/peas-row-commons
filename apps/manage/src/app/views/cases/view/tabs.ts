export const VIEW_TAB_ID = Object.freeze({
	OVERVIEW: 'overview',
	PROCEDURES: 'procedures',
	TEAM: 'team',
	TIMETABLE: 'timetable',
	CONTACTS: 'contacts',
	INVOICING: 'invoicing',
	HISTORY: 'history',
	CASE_NOTES: 'case-notes',
	OUTCOME: 'outcome'
} as const);

export type ViewTab = {
	id: (typeof VIEW_TAB_ID)[keyof typeof VIEW_TAB_ID];
	displayName: string;
	// Only shown when the case has at least one procedure
	requiresProcedures?: boolean;
	requiresOutcome?: boolean;
};

export const VIEW_TABS: readonly ViewTab[] = [
	{ id: VIEW_TAB_ID.OVERVIEW, displayName: 'Overview' },
	{ id: VIEW_TAB_ID.PROCEDURES, displayName: 'Procedures', requiresProcedures: true },
	{ id: VIEW_TAB_ID.OUTCOME, displayName: 'Outcome', requiresOutcome: true },
	{ id: VIEW_TAB_ID.TEAM, displayName: 'Team' },
	{ id: VIEW_TAB_ID.TIMETABLE, displayName: 'Timetable' },
	{ id: VIEW_TAB_ID.CONTACTS, displayName: 'Contacts' },
	{ id: VIEW_TAB_ID.INVOICING, displayName: 'Invoicing' },
	{ id: VIEW_TAB_ID.HISTORY, displayName: 'History' },
	{ id: VIEW_TAB_ID.CASE_NOTES, displayName: 'Case notes' }
];
