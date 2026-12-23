import type { DraftNode } from './allocationEditor.ts';

export type AllocationTemplateId = 'three-fund' | 'two-fund' | 'equity-cash' | 'blank';

export interface AllocationTemplate {
  readonly id: AllocationTemplateId;
  readonly name: string;
  readonly badge: string;
  readonly description: string;
  readonly preview: string;
}

export const ALLOCATION_TEMPLATES: readonly AllocationTemplate[] = [
  {
    id: 'three-fund',
    name: '3-Fund Portfolio',
    badge: '80 / 20',
    description: 'Classic broad equity & bond split with US and International ETFs.',
    preview: 'Equity 80% (70% VTI / 30% VXUS) · Bonds 20% (BND)',
  },
  {
    id: 'two-fund',
    name: '2-Fund Global',
    badge: '70 / 30',
    description: 'Simple all-equity global market allocation.',
    preview: 'US Equity 70% (VTI) · International 30% (VXUS)',
  },
  {
    id: 'equity-cash',
    name: 'Equity + Cash Equivalent',
    badge: '90 / 10',
    description: 'Growth-tilted equity mix paired with short-term Treasury bills.',
    preview: 'Equity 90% (70% VTI / 30% VXUS) · Cash Eq. 10% (SGOV)',
  },
  {
    id: 'blank',
    name: 'Blank Portfolio',
    badge: 'Custom',
    description: 'Start from a single empty asset class and build your own tree.',
    preview: 'Asset Class 1 (100%) — add your tickers',
  },
];

let templateIdCounter = 0;

function nextTemplateId(): string {
  templateIdCounter += 1;
  return `tpl-${Date.now().toString(36)}-${templateIdCounter}`;
}

export function createDraftFromTemplate(
  templateId: AllocationTemplateId,
  createId: () => string = nextTemplateId,
): DraftNode[] {
  switch (templateId) {
    case 'three-fund':
      return [
        {
          kind: 'group',
          id: createId(),
          name: 'Equity',
          relativeWeightPct: 80,
          children: [
            {
              kind: 'leaf',
              id: createId(),
              name: 'US Equity',
              relativeWeightPct: 70,
              holdings: ['VTI'],
            },
            {
              kind: 'leaf',
              id: createId(),
              name: 'International Equity',
              relativeWeightPct: 30,
              holdings: ['VXUS'],
            },
          ],
        },
        {
          kind: 'leaf',
          id: createId(),
          name: 'Fixed Income',
          relativeWeightPct: 20,
          holdings: ['BND'],
        },
      ];

    case 'two-fund':
      return [
        {
          kind: 'leaf',
          id: createId(),
          name: 'US Equity',
          relativeWeightPct: 70,
          holdings: ['VTI'],
        },
        {
          kind: 'leaf',
          id: createId(),
          name: 'International Equity',
          relativeWeightPct: 30,
          holdings: ['VXUS'],
        },
      ];

    case 'equity-cash':
      return [
        {
          kind: 'group',
          id: createId(),
          name: 'Equity',
          relativeWeightPct: 90,
          children: [
            {
              kind: 'leaf',
              id: createId(),
              name: 'US Equity',
              relativeWeightPct: 70,
              holdings: ['VTI'],
            },
            {
              kind: 'leaf',
              id: createId(),
              name: 'International Equity',
              relativeWeightPct: 30,
              holdings: ['VXUS'],
            },
          ],
        },
        {
          kind: 'leaf',
          id: createId(),
          name: 'Cash Equivalent',
          relativeWeightPct: 10,
          holdings: ['SGOV'],
        },
      ];

    case 'blank':
      return [
        {
          kind: 'leaf',
          id: createId(),
          name: 'Asset Class 1',
          relativeWeightPct: 100,
          holdings: [],
        },
      ];
  }
}
