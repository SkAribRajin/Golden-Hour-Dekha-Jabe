# Who may see what

One case can cross several banks. Each of them needs enough to act, but a customer's words and an account's history are private.
The server applies these rules before it sends anything, in [`visibility.ts`](../backend/src/portal/visibility.ts) and
[`case-view.ts`](../backend/src/portal/case-view.ts). The page never receives what it may not show.

## When a bank is involved in a case

A bank is involved when a customer wrote through it, when the stolen money left or reached an account there, or when it holds a freeze.
For any other bank the case does not exist: the answer is 404, the same as for a wrong number.

## What each bank sees

| Information | Who sees it | Why |
| --- | --- | --- |
| What was decided and why, amounts, times, every step, AI cost | Every involved bank | They must act on the same story |
| The customer's name, message, answers and our replies | Only the bank the customer wrote through | It is that bank's customer |
| An account's full number, facts and the reason for its role | Only the bank that holds the account | They come from that bank's private records |
| An account at another bank | Bank name, last two digits, and the stolen amount that passed | Enough to follow the money, not to identify a person |
| A freeze | Every involved bank. The full account number only at the bank that holds it | Everyone must know what is already safe |
| A linked case | A link if the bank is involved in it too, otherwise only that a link exists | Another case can be private |
| An officer's correction | Every involved bank. The officer's name only at their own bank | Other banks need the reason, not the person |
| A bank's own documents | That bank. City Banking Office documents: every bank | |
| Everything above, for all banks | Our admin | They run the service |

Nobody sees phone numbers. They are hidden in all text before we save it, log it or send it to an AI.

## When access stops

An officer who is waiting, refused or suspended gets nothing from any data address. We read their status from the database on every
request, so a suspension also works for someone who is signed in. It closes only the portal: the AI keeps handling that bank's cases.

## Limits we know

- Names and account numbers are masked inside sentences that the AI wrote, but the meaning of the sentence stays. It can describe another
  bank's account in words.
- A customer's name is masked when that customer wrote to us. A person who is only mentioned in a message is not recognised as a name.
- A file from a customer, such as a scanned police report, goes to the AI as it is, because only the AI can read it. A phone number printed
  in the file is not hidden from the AI. We hide it in the text that comes back.
