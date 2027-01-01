# How Golden Hour works

## The parts

```mermaid
flowchart LR
  city["Byte City<br/>Test Runner or Evaluator"]
  subgraph service["One server: Node.js and Fastify"]
    events["Event API<br/>save first, answer 200, then work"]
    desk["Case desk<br/>one worker for each message"]
    door["AI client<br/>hides phones in text, checks answers, counts cost"]
    portal["Portal API<br/>sign-in and who may see what"]
  end
  db[("Postgres<br/>events, cases, steps, freezes, AI calls")]
  ai["Gemini<br/>backups: Claude Haiku, gpt-oss on Groq"]
  site["Website: React<br/>admin panel and bank portal"]

  city -- "events" --> events
  events --> db
  events --> desk
  desk -- "look up, ask, freeze, close" --> city
  desk --> door --> ai
  desk --> db
  db --> portal --> site
```

## One reported theft

```mermaid
flowchart TD
  a["AI reads the message and files,<br/>in Bangla, Banglish or English"] --> b["Code follows the money<br/>from account to account"]
  b --> c["Code writes numbered facts<br/>from the bank records"]
  c --> d["AI judges each account<br/>and must cite fact numbers"]
  d --> e{"Code: does every<br/>cited fact exist?"}
  e -- "no: send back the mistakes" --> d
  e -- "yes" --> f["Code applies the bank's own rule,<br/>which the AI read from its documents"]
  f --> g["Bank freezes the money"]
  g -- "money moved or new proof" --> b
  g --> h["Case closed: a message to the customer<br/>and a report to the bank"]
```

## Why it is built this way

| Choice | Why | What we did not choose |
| --- | --- | --- |
| AI reads and judges. Code counts, follows money and checks | AI understands people but makes mistakes with sums and ids | AI that acts by itself |
| The AI must cite numbered facts | An officer can check every decision, and an invented fact is refused | A score without reasons |
| Bank rules become a "rule card", read by AI from the documents | A rule that changes during a run needs no new code | Rules written into the code |
| A small, fast model | It answers in 2 to 3 seconds, and stolen money moves in minutes | A bigger model that took 20 to 45 seconds |
| Events and actions are saved before we act | After a crash we continue, and the same money is not frozen twice | Keeping work only in memory |
| One server for the API and the website | One address to deploy, and a simple, safe sign-in cookie | Two separate services |
| The page asks for news every 3 seconds | It recovers from a restart by itself, and permission is checked every time | A permanent connection |

## When something fails

| What fails | What happens |
| --- | --- |
| The same event comes twice | It is saved once |
| The server stops in the middle of a run | It continues unfinished work and fetches the events it missed |
| A bank does not answer a freeze request | We read the bank's own list first, then decide whether to ask again |
| An AI model is slow, full or wrong | The next key or model is tried. A wrong answer goes back with its mistakes |
| No AI answers at all | Nothing new is frozen or released, and the case is marked for a person |
| A decision was wrong | An officer corrects it. Later, similar cases get the correction as advice, and show that it was used |

Who may see what is in [access-rules.md](access-rules.md).
