import type { Reading } from '../investigation/read-message.ts';

type Language = Reading['language'];

/** Fixed texts for moments when speed matters more than wording. They contain no private details. */
const TEXTS = {
  moneyHeld: {
    BANGLA: 'আপনার অভিযোগ অনুযায়ী কিছু টাকা আটকানো হয়েছে। আমরা এখনও কাজ করছি, শেষ হলে বিস্তারিত জানাব। কাউকে কোনো কোড বা পিন দেবেন না।',
    BANGLISH: 'Apnar ovijog onujayi kichu taka atkano hoyeche. Amra ekhono kaj korchi, shesh hole bistarito janabo. Kauke kono code ba PIN deben na.',
    ENGLISH: 'Some of the money you reported has been frozen. We are still working on it and will tell you the result. Do not share any code or PIN.',
  },
  linked: {
    BANGLA: 'আপনার জানানো বিষয়টি আমরা পেয়েছি এবং এটি নিয়ে কাজ চলছে। অ্যাকাউন্টের মালিক নিজের ব্যাংকের মাধ্যমে বিস্তারিত জানতে পারবেন।',
    BANGLISH: 'Apnar janano bishoyti amra peyechi ebong eta niye kaj cholche. Account er malik nijer bank er maddhome bistarito jante parben.',
    ENGLISH: 'We received your report and are working on it. The account owner can get details through their own bank.',
  },
} satisfies Record<string, Record<Language, string>>;

export function shortReply(kind: keyof typeof TEXTS, language: Language): string {
  return TEXTS[kind][language];
}
