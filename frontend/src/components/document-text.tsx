/** Documents use two marks from Markdown: # for a heading and ** for bold. */
export function DocumentText({ text }: { text: string }) {
  return (
    <div className="leading-relaxed">
      {text.split('\n').map((line, index) => {
        const heading = /^#+\s+(.*)/.exec(line)?.[1];
        if (heading) return <h3 key={index} className="mt-4 mb-1 text-lg first:mt-0">{heading.replaceAll('**', '')}</h3>;
        return <p key={index} className="min-h-3 whitespace-pre-wrap">{line.split('**').map((part, position) => (position % 2 ? <strong key={position}>{part}</strong> : part))}</p>;
      })}
    </div>
  );
}
