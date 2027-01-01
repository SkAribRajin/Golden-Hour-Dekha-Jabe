import { z } from 'zod';

const eventBase = { run_id: z.string(), n: z.number().int(), at: z.string() };

/** Only the fields needed to receive an event. The full event is stored unchanged. */
export const cityEventSchema = z.discriminatedUnion('kind', [
  z.looseObject({ ...eventBase, kind: z.literal('CONNECTION_CHECK') }),
  z.looseObject({ ...eventBase, kind: z.literal('BANK_JOINED'), bank: z.string(), token: z.string() }),
  z.looseObject({ ...eventBase, kind: z.literal('RUN_STARTED'), ends_at: z.string(), seconds_per_minute: z.number() }),
  z.looseObject({
    ...eventBase,
    kind: z.literal('MESSAGE'),
    id: z.string(),
    bank: z.string(),
    customer: z.object({ id: z.string(), name: z.string(), accounts: z.array(z.string()) }),
    text: z.string(),
    transfer_ref: z.string().nullable(),
    attachments: z.array(z.object({ id: z.string(), name: z.string() })),
  }),
  z.looseObject({ ...eventBase, kind: z.literal('ACTION_RESULT'), action_id: z.string() }),
  z.looseObject({ ...eventBase, kind: z.literal('CALLER_UPDATE'), message_id: z.string() }),
  z.looseObject({ ...eventBase, kind: z.literal('TRANSFER_SEEN'), account_id: z.string() }),
  z.looseObject({ ...eventBase, kind: z.literal('FREEZE_LAPSED'), freeze_id: z.string() }),
  z.looseObject({ ...eventBase, kind: z.literal('RULE_CHANGE'), withdrawn: z.string() }),
  z.looseObject({ ...eventBase, kind: z.literal('RUN_ENDED') }),
]);

export type CityEvent = z.infer<typeof cityEventSchema>;
export type BankJoined = Extract<CityEvent, { kind: 'BANK_JOINED' }>;
export type CustomerMessage = Extract<CityEvent, { kind: 'MESSAGE' }>;
