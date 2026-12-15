// The Markdown library, loaded when a description is shown (D-212): see markdown.tsx for the rules.
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export function MarkdownRender({ text, plain }: { text: string; plain: boolean }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      components={{
        a: ({ node: _n, ...props }) =>
          plain ? <span>{props.children}</span> : <a {...props} target="_blank" rel="noreferrer noopener" />,
        img: ({ src, alt }) => {
          const label = `Image${alt ? ` : ${alt}` : ''}`;
          return plain || typeof src !== 'string' ? (
            <span>{label}</span>
          ) : (
            <a href={src} target="_blank" rel="noreferrer noopener">
              {label}
            </a>
          );
        },
      }}
    >
      {text}
    </ReactMarkdown>
  );
}
