// What Savi knows about the practice, in one place. The connector serves it, and
// tools/build.mjs writes it into the plugin's reference files, so a client hears
// the same thing whichever way they installed Savi.
//
// Everything here is shipped to the public. Never add a client's name, a deal
// term, or anything taken from another firm's files.

export const SITE = 'https://savich0.github.io/github.io';

export const PRACTICE = {
  attorney: 'Jonathan G. Savich',
  licensed_in: 'Texas only',
  specialization: 'Not certified by the Texas Board of Legal Specialization',
  website: `${SITE}/`,
  inquiry_form: `${SITE}/work-with-me.html`,
  reply_time: 'Jonathan reviews every inquiry personally and usually replies within two business days.',
  how_it_works: [
    'Inquiry: who you are, who else is involved, and what you need, in a few sentences.',
    'Conflict check: before discussing details, Jonathan confirms that there is no conflict.',
    'Consultation: goals, options, timing and cost.',
    'Engagement letter: scope and fees are confirmed in writing before work begins.',
  ],
  fees: 'Fees are not published. Jonathan confirms scope and fees in writing before work begins.',
  outside_texas: 'If another state’s law governs, Jonathan will say so and help where possible, or point to someone who can.',
  no_relationship:
    'Using Savi or sending an inquiry does not create an attorney-client relationship. One begins only after a conflict check and a signed engagement letter.',
  privacy:
    'What someone types into an AI assistant may not be protected by attorney-client privilege, even if they later share it with a lawyer.',
} as const;

export const AREA_IDS = ['corporate', 'constitutional', 'contracts', 'general', 'ai_governance', 'other'] as const;
export type AreaId = (typeof AREA_IDS)[number];

export interface Area {
  label: string;
  covers: string;
  note?: string;
  documents: string[];
  facts: string[];
  time_sensitive: string[];
}

export const AREAS: Record<AreaId, Area> = {
  corporate: {
    label: 'Corporate and startup',
    covers:
      'Forming a company, bylaws and operating agreements, board and owner approvals, SAFEs, convertible notes, priced rounds, cap tables, and commercial agreements for growing companies.',
    note: 'Corporate matters are handled through FalloneSV (Fallone, PLLC), the startup and venture capital law firm where Jonathan practices.',
    documents: [
      'Certificate of formation or incorporation, with every amendment: the exact legal name, state and share classes',
      'Bylaws, or the operating agreement for an LLC',
      'Cap table or owner list, including every SAFE, note, option and warrant',
      'Past board and owner consents, resolutions and minutes',
      'Founder stock agreements and any agreement assigning inventions to the company',
      'Offer letters and contractor agreements for anyone with equity or access to the product',
      'The term sheet or latest draft from the other side, if there is one',
    ],
    facts: [
      'Who owns what today, and anyone who has been promised equity that is not on paper yet',
      'Who can sign for the company',
      'How much money is involved, from whom, and when it is needed',
      'Who built the product, and whether any of them worked somewhere else at the time',
      'Whether investors or lenders have a right to approve what is planned',
    ],
    time_sensitive: [
      'Someone recently received stock that is subject to vesting',
      'Money has already moved or shares have already been issued',
      'A signing or closing date is set',
    ],
  },
  constitutional: {
    label: 'Constitutional law',
    covers:
      'Claims against government action: speech, religion and assembly, due process and equal protection, search and seizure, and challenges to regulation and agency action.',
    documents: [
      'The notice, order, citation, letter or policy the government sent or applied',
      'Any permit, license or application involved, and the agency’s replies',
      'Written complaints, appeals or grievances already filed, and the responses',
      'The law, ordinance or policy itself, or where to find it',
      'Photos, recordings and posts, kept exactly as they are',
    ],
    facts: [
      'Which government body acted, and the names and titles of the officials involved',
      'What happened, in order, with dates and places',
      'Who else saw it',
      'Whether there is an internal appeal or hearing, and its date',
      'What you want changed or stopped',
    ],
    time_sensitive: [
      'A charge, hearing, appeal date or response date',
      'The government action is happening now or is about to happen',
      'Someone is being held',
    ],
  },
  contracts: {
    label: 'Contracts',
    covers: 'Drafting, reviewing and negotiating agreements, and problems under an agreement already signed.',
    documents: [
      'The whole contract, with every exhibit, schedule and amendment, and the signed copy if there is one',
      'Earlier drafts and marked-up versions',
      'Emails or messages where key terms were agreed',
      'Other agreements the contract refers to',
      'Invoices and payment records, if money is in dispute',
    ],
    facts: [
      'Which side you are on',
      'What has been agreed out loud but not written down',
      'What has already been done or paid under it',
      'What worries you most about it',
      'When the other side expects an answer',
    ],
    time_sensitive: [
      'A signature deadline',
      'A notice of breach, default or termination has been sent or received',
      'A renewal or cancellation date is coming up',
    ],
  },
  general: {
    label: 'General practice',
    covers:
      'Everyday legal needs for individuals and small businesses: business and regulatory questions, demand letters and disputes before a lawsuit, compliance questions, and referrals.',
    documents: [
      'Every letter, notice or email received about it, with the date it arrived',
      'Any agreement, receipt, license or permit involved',
      'Photos and messages, kept exactly as they are',
      'Anything you have already sent in reply',
    ],
    facts: [
      'Who is involved, by full name',
      'What happened, in order, with dates',
      'How much money is at stake, if any',
      'What has already been tried',
      'What result you want',
    ],
    time_sensitive: [
      'Court papers of any kind',
      'A letter or notice that asks for a response by a date',
      'A notice about housing, wages, a license or a government benefit',
    ],
  },
  ai_governance: {
    label: 'AI governance for law firms',
    covers:
      'AI use and supervision policies, ethics review, source-grounded drafting workflows, and training for attorneys and staff.',
    documents: [
      'Any current AI, technology or confidentiality policy',
      'The engagement letter form, and anything it says about AI',
      'A list of the AI tools in use, and the terms for each',
      'Client guidelines that mention AI',
      'Questions about AI from a malpractice carrier',
    ],
    facts: [
      'Who uses which tools, and for what work',
      'What client information goes into them',
      'Who checks the output, and how',
      'Where the firm’s lawyers are licensed',
      'What prompted this now',
    ],
    time_sensitive: ['A court, client, carrier or bar authority has already asked about the firm’s use of AI'],
  },
  other: {
    label: 'Something else',
    covers: 'Anything that does not fit the other areas. Jonathan will say whether it is a fit or refer it.',
    documents: ['Every letter, notice, agreement or email about it'],
    facts: ['Who is involved, by full name', 'What happened or what is planned, with dates', 'What result you want'],
    time_sensitive: ['Anything with a date on it, especially court papers or a notice'],
  },
};
