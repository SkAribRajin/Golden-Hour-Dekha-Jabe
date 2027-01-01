import { useQuestions } from '../../api/queries.ts';
import { ClioFace } from '../../components/clio.tsx';
import { SourceLink } from '../../components/links.tsx';
import { Empty, Loaded, PageHead } from '../../components/page.tsx';
import { Tag } from '../../components/tag.tsx';
import { bankName } from '../../lib/banks.ts';
import { dollars, time } from '../../lib/format.ts';

export function QuestionsPage() {
  return (
    <>
      <PageHead title="Questions">Messages that needed no case. Clio answers them from the bank documents and the notices.</PageHead>
      <Loaded query={useQuestions()}>
        {(questions) => (questions.length === 0 ? <Empty title="No questions in this run yet" /> : (
          <ul className="border-t border-line">
            {questions.map((question) => (
              <li key={`${question.run}-${question.id}`} className="grid gap-x-8 gap-y-3 border-b border-line py-5 lg:grid-cols-2">
                <div>
                  <p className="text-sm text-muted">{question.customer}, {bankName(question.bank)}, {time(question.at)}, {question.run}</p>
                  <p className="mt-1 whitespace-pre-wrap">{question.text}</p>
                </div>
                <div className="flex gap-3">
                  <ClioFace />
                  <div>
                    {question.reply ? <p className="whitespace-pre-wrap">{question.reply}</p> : <Tag tone={question.status === 'FAILED' ? 'urgent' : 'clio'}>{question.status === 'FAILED' ? 'Not answered' : 'Writing an answer'}</Tag>}
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-3 text-sm text-muted">
                      {question.sources.length > 0 && <>From {question.sources.map((id) => <SourceLink key={id} id={id} />)}</>}<span>{dollars(question.costUsd)}</span>
                    </p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ))}
      </Loaded>
    </>
  );
}
